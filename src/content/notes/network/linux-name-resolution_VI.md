---
title: "Name resolution trên Linux: NSS, resolv.conf và systemd-resolved"
category: "Network"
tags: ["linux", "dns", "resolver", "nss"]
description: "Theo đường tra cứu từ ứng dụng qua NSS tới DNS, hiểu search domain và split DNS, rồi chẩn đoán khi công cụ cho kết quả khác nhau."
updated: 2026-10-29
translationKey: "network/linux-name-resolution"
---

Khi ứng dụng kết nối tới `api.example.com`, nó thường không tự dựng DNS packet. Ứng dụng gọi `getaddrinfo()`, một API hỏi hệ thống địa chỉ phù hợp với tên và loại socket. Trên Linux, Name Service Switch (NSS) quyết định hệ thống sẽ tìm tên ở đâu và theo thứ tự nào. Kết quả có thể đến từ `/etc/hosts`, DNS, mDNS hoặc một nguồn khác; DNS chỉ là một mắt xích trong quá trình.

## Tách ba việc thường bị gọi chung là “DNS”

1. **Tra tên theo chính sách của máy:** ứng dụng gọi API như `getaddrinfo()`, rồi NSS áp dụng thứ tự nguồn trong `/etc/nsswitch.conf`.
2. **Hỏi một DNS resolver:** resolver nhận câu hỏi như “A record của tên này là gì?” và có thể hỏi tiếp các máy chủ DNS khác.
3. **Kết nối tới địa chỉ trả về:** ứng dụng chọn IPv4/IPv6, mở socket và đi qua route, firewall, proxy cùng các lớp khác.

Ba bước này có thể cho ba kết quả chẩn đoán khác nhau. `dig` hỏi DNS trực tiếp, nên một câu trả lời thành công ở đó không chứng minh NSS, lựa chọn địa chỉ hay kết nối của ứng dụng cũng thành công.

## NSS: hệ điều hành tìm tên ở đâu?

`/etc/nsswitch.conf` có dòng `hosts:` quy định các nguồn và thứ tự tra cứu. Cấu hình thường bắt đầu với `files`, tức `/etc/hosts`, rồi tới một nguồn DNS như `dns` hoặc `resolve`; module mDNS hay nguồn khác chỉ xuất hiện khi được cài và cấu hình. Các điều kiện trong ngoặc vuông có thể dừng hoặc tiếp tục chuỗi tùy kết quả của một nguồn.

```sh
grep '^hosts:' /etc/nsswitch.conf
getent ahosts api.example.com
getent ahostsv4 api.example.com
getent ahostsv6 api.example.com
```

`getent` đi qua NSS nên gần với đường tra cứu của ứng dụng hơn `dig`. `ahosts` hỏi các địa chỉ phù hợp với `getaddrinfo()`; hai lệnh có hậu tố `v4` và `v6` giúp tách lỗi theo họ địa chỉ. `/etc/hosts` có thể cố ý ghi đè kết quả DNS cho một tên.

## DNS record và `/etc/resolv.conf`

Resolver thường hỏi **A** để tìm địa chỉ IPv4 hoặc **AAAA** để tìm địa chỉ IPv6. Một tên có thể trả về nhiều địa chỉ. **PTR** tra chiều ngược từ địa chỉ về tên; bản ghi này không bắt buộc phải tồn tại và tên trả về không phải lúc nào cũng quay lại đúng địa chỉ ban đầu.

`/etc/resolv.conf` có thể chứa nameserver, search domain và một số tùy chọn resolver. Nếu tên không có dấu chấm hoặc chưa được xem là tên đầy đủ, resolver có thể nối search domain để thử các tên như `api.dev.example.com`. Vì thế, tra một tên ngắn có thể tạo nhiều truy vấn và cho kết quả khác với tên đầy đủ có dấu chấm cuối.

Trên nhiều máy, file này là symlink hoặc được NetworkManager/systemd-resolved sinh ra. Nó cũng có thể trỏ tới stub cục bộ, thường là `127.0.0.53`. Sửa file bằng tay có thể bị ghi đè, bỏ qua DNS theo từng interface, hoặc gửi truy vấn VPN sai nơi. Trước khi sửa, kiểm tra file thật và dịch vụ đang sở hữu nó:

```sh
readlink -f /etc/resolv.conf
cat /etc/resolv.conf
```

## systemd-resolved và split DNS

`systemd-resolved` có thể cung cấp stub local, cache, DNSSEC validation tùy cấu hình và DNS routing theo interface. NetworkManager có thể gửi DNS của từng connection tới resolved. Khi VPN hoạt động, DNS công ty có thể chỉ áp dụng cho `corp.example`; các tên khác vẫn đi qua resolver của mạng thường. Đây là **split DNS**.

Search domain và routing domain là hai khái niệm khác nhau. Search domain giúp thử tên ngắn; routing domain chọn link/resolver sẽ nhận truy vấn. Dạng `~corp.example` trong cấu hình resolved là routing-only domain, còn `~.` chỉ định một link là đường mặc định cho truy vấn DNS. Quyết định đó ảnh hưởng nơi tên được gửi, không tự biến DNS thành một kênh bảo mật.

Khi nhiều link cùng có DNS, `systemd-resolved` chọn routing domain khớp cụ thể nhất — tên miền có nhiều nhãn khớp nhất. Query được gửi tới DNS của mọi link có cùng mức khớp tốt nhất; phản hồi thành công đầu tiên được trả về. Chỉ khi không có routing domain nào khớp thì resolver mới xét các link đặt làm default route và DNS toàn cục. Vì vậy, route cụ thể cho VPN thắng `~.` trên mạng thường:

| Link | DNS server | Routing domain | Query được chọn |
| --- | --- | --- | --- |
| `tun0` (VPN) | `10.10.0.53` | `~corp.example` | `api.corp.example` |
| `wlan0` | `192.0.2.53` | `~.` | `www.example.net` khi không có domain cụ thể hơn |

Với cấu hình này, `api.corp.example` đi qua DNS VPN; nếu server VPN không trả lời hoặc báo không tồn tại, `~.` không tự trở thành phương án thử tiếp. Điều đó tránh gửi tên nội bộ sang DNS công cộng nhưng cũng khiến lỗi route/VPN lộ rõ. `~corp.example` chỉ định nơi gửi tên đã có domain, không tự thêm hậu tố cho tên ngắn `api`; muốn tra `api` thành `api.corp.example`, cần cấu hình `corp.example` như search domain. Nếu hai link cùng có routing domain khớp tốt nhất, resolved gửi query tới cả hai cùng lúc.

```sh
resolvectl status
resolvectl query api.corp.example
resolvectl query -4 api.example.com
```

`resolvectl status` cho thấy DNS server, search/routing domain và trạng thái theo link. `resolvectl query` hỏi qua resolved, vì vậy hữu ích để so với đường NSS và với truy vấn DNS trực tiếp.

## Công cụ hỏi trực tiếp DNS

```sh
dig A api.example.com
dig AAAA api.example.com
dig @192.0.2.53 A api.example.com
```

`dig` thường hỏi nameserver theo cấu hình resolver; có thể chỉ định server để tách lỗi giữa stub local và DNS server cụ thể. DNS đa phần dùng UDP, nhưng TCP cũng cần thiết cho một số phản hồi, retry và trao đổi lớn. Chỉ kiểm tra UDP/53 là chưa đủ để kết luận mọi DNS traffic đều thông suốt.

`.local` thường được dành cho mDNS trên link cục bộ khi hệ thống bật hỗ trợ; LLMNR cũng có thể được bật để tìm tên ngắn trong LAN. Đây không phải DNS Internet và không nên dùng kết quả từ mạng không tin cậy để xác thực danh tính máy chủ. Với dịch vụ quan trọng, dùng DNS có thẩm quyền rõ ràng và xác thực kết nối bằng TLS/chứng thư.

## Chẩn đoán từ tên tới kết nối

1. **NSS có trả về địa chỉ không?** Chạy `getent ahosts NAME`; xem `/etc/hosts` và dòng `hosts:` trong `/etc/nsswitch.conf`.
2. **Resolver hệ thống đang dùng gì?** Xem `readlink -f /etc/resolv.conf`, `resolvectl status` và DNS theo interface/VPN.
3. **DNS server trả lời ra sao?** So sánh `resolvectl query NAME` với `dig A NAME`, `dig AAAA NAME` và truy vấn trực tiếp đúng server.
4. **Tên ngắn có bị search suffix làm đổi không?** Thử tên đầy đủ; ghi lại suffix và kết quả từng truy vấn.
5. **Khác biệt nằm ở IPv4 hay IPv6?** Dùng `getent ahostsv4`/`ahostsv6`, `dig A`/`AAAA`, rồi kiểm tra route tới địa chỉ đã nhận.
6. **Ứng dụng vẫn không kết nối được?** Kiểm tra proxy, route, firewall, port/service và chứng thư. Thành công ở bước phân giải chỉ chứng minh đã tìm được địa chỉ.

Cache là một phần bình thường của DNS; TTL quyết định khoảng thời gian một câu trả lời có thể được giữ. Chỉ xóa cache sau khi xác nhận đang kiểm tra một thay đổi DNS mới, vì cache không giải thích được lỗi cấu hình NSS, split DNS hay route.

## Tóm tắt

- Ứng dụng thường hỏi hệ thống qua `getaddrinfo()`; NSS chọn nguồn và thứ tự tra cứu.
- `getent`, `resolvectl` và `dig` kiểm tra các đoạn đường khác nhau.
- A/AAAA trả địa chỉ; PTR là tra cứu ngược và có thể không tồn tại.
- Search domain biến đổi tên ngắn; routing domain chọn resolver/link.
- Tìm tên thành công chưa chứng minh ứng dụng kết nối được tới dịch vụ.

## Tự kiểm tra

**`dig` thành công nhưng ứng dụng báo không tìm thấy tên. Nên xem gì trước?** NSS, `/etc/hosts`, dòng `hosts:` trong `/etc/nsswitch.conf`, họ địa chỉ ứng dụng yêu cầu và cấu hình resolver mà ứng dụng thực sự dùng.

**VPN chỉ cần phân giải `corp.example`; vì sao không đổi nameserver toàn máy?** DNS theo link và routing domain cho phép gửi tên nội bộ qua VPN trong khi truy vấn khác vẫn theo mạng thường.

**Có PTR cho một IP thì chứng minh được gì?** Chỉ chứng minh vùng reverse DNS trả một tên; nó không xác thực danh tính server hay bảo đảm tên đó phân giải ngược lại cùng IP.

**VPN có `~corp.example`, mạng thường có `~.`. `api.corp.example` và `api` được tra thế nào?** Tên đầy đủ đi qua DNS VPN vì domain đó cụ thể hơn `~.`; DNS thường không tự được hỏi tiếp nếu VPN resolver lỗi. Tên `api` không được thêm `corp.example` chỉ nhờ routing-only domain; cần search domain riêng nếu muốn mở rộng tên ngắn.

## Đọc tiếp

Đọc [Network interface và cấu hình mạng trên Linux](../linux-network-interfaces-and-config/) để hiểu link, address và route trước khi điều tra kết nối.

## Tài liệu tham khảo

- Linux man-pages: [`nsswitch.conf(5)`](https://man7.org/linux/man-pages/man5/nsswitch.conf.5.html), [`resolv.conf(5)`](https://man7.org/linux/man-pages/man5/resolv.conf.5.html), [`hosts(5)`](https://man7.org/linux/man-pages/man5/hosts.5.html), [`getent(1)`](https://man7.org/linux/man-pages/man1/getent.1.html)
- systemd: [`systemd-resolved`](https://www.freedesktop.org/software/systemd/man/262/systemd-resolved.html), [`nss-resolve`](https://www.freedesktop.org/software/systemd/man/262/nss-resolve.html), [`resolvectl`](https://www.freedesktop.org/software/systemd/man/262/resolvectl.html), [`systemd.network`](https://www.freedesktop.org/software/systemd/man/262/systemd.network.html)
- NetworkManager: [`nmcli`](https://networkmanager.dev/docs/api/latest/nmcli.html)

---
title: "Firewall Linux: nftables, chain và connection state"
category: "Network"
tags: ["linux", "network", "firewall", "nftables"]
description: "Đọc packet qua hook nftables, phân biệt input/forward/output, áp stateful policy và kiểm tra thay đổi an toàn."
updated: 2026-10-28
translationKey: "network/linux-firewall-nftables"
---

nftables là framework packet filtering và NAT của Linux. Lệnh `nft` gửi ruleset xuống kernel; kernel xử lý packet tại các hook trong đường network. Distro có thể để firewalld, UFW hoặc một công cụ khác quản lý ruleset. Trước khi sửa, xác định đúng công cụ quản lý để không tạo hai nguồn cấu hình cạnh tranh.

## Ruleset gồm table, chain và rule

**Table** nhóm các chain. Một **base chain** gắn với hook và priority để nhận packet tại một điểm trong network stack. **Regular chain** không có hook riêng; rule khác nhảy tới nó để dùng lại một nhóm xử lý. Rule khớp các thuộc tính của packet rồi đưa ra verdict như `accept`, `drop`, `reject`, `jump` hoặc `goto`.

| Hook | Packet đang làm gì? |
| --- | --- |
| `prerouting` | Vừa vào host/router, trước route lookup; thường dùng cho DNAT. |
| `input` | Đã được xác định là packet dành cho chính host. |
| `forward` | Đi xuyên qua host đang định tuyến packet. |
| `output` | Được tạo bởi chính host. |
| `postrouting` | Sắp rời host/router; thường dùng cho SNAT/masquerade. |

`input`, `forward` và `output` thường là filter chains. DNAT/SNAT dùng NAT chain ở hook phù hợp. Khi DNAT đổi đích, route lookup diễn ra trên đích mới; vì vậy packet có thể đi vào `forward` thay vì `input`.

Nhiều base chain có thể gắn cùng hook. Priority xác định thứ tự chúng chạy; `accept` ở một base chain không ngăn một base chain sau đó drop packet, còn `drop` kết thúc xử lý packet. Khi đọc cấu hình, hãy tìm tất cả chain cùng hook chứ đừng chỉ dừng ở rule đầu tiên có chữ `accept`.

## Theo packet qua ba đường chính

- **Input:** traffic tới dịch vụ chạy trên máy firewall, chẳng hạn SSH vào router.
- **Output:** traffic do máy firewall tạo, chẳng hạn truy vấn DNS của chính router.
- **Forward:** traffic được router chuyển tiếp giữa LAN và WAN hoặc giữa hai network namespace/interface.

Ba đường này không thay thế nhau. Cho phép TCP port 443 ở `input` mở dịch vụ trên router; nó không tự cho phép LAN đi Internet. Ngược lại, rule `forward` không mở dịch vụ chạy trên router.

## Stateful policy dựa trên conntrack

Conntrack gắn packet với flow và cho nftables các nhãn `new`, `established`, `related`, `invalid`. Một policy thường drop state không hợp lệ, cho packet phản hồi của flow đã được theo dõi, rồi mở có chọn lọc các flow mới cần thiết. Những state này không xác thực ứng dụng hay nội dung.

`related` có thể bao gồm ICMP error liên quan đến flow, và flow phụ được helper giao thức dự đoán. Helper mở rộng cách conntrack diễn giải traffic; chỉ cấu hình khi thực sự cần, giới hạn theo protocol/service và kiểm tra traffic được kỳ vọng. Không nên xem `related` là lý do để mở mọi dịch vụ phụ.

ICMP/ICMPv6 là một phần của hoạt động IP: lỗi đường đi, packet quá lớn và Neighbor Discovery cần được xử lý theo loại message và vai trò của host/router. Drop toàn bộ ICMP có thể làm hỏng Path MTU Discovery hoặc kết nối IPv6. Chọn type/interface cần thiết theo policy thay vì áp dụng một lệnh chung cho mọi mạng.

## Ví dụ: host policy và NAT IPv4 cho LAN

Đây là khung minh họa cách tách packet tới host, packet đi xuyên router và source NAT. Hãy thay interface, subnet, port quản trị và các loại ICMP theo mạng thực tế. Nó chưa phải cấu hình có thể áp nguyên xi cho mọi máy.

```nft
table inet filter {
  chain input {
    type filter hook input priority filter; policy drop;
    iifname "lo" accept
    ct state invalid drop
    ct state established,related accept
    ip protocol icmp accept
    meta l4proto ipv6-icmp accept
    ip saddr 192.0.2.0/24 tcp dport 22 ct state new accept
  }

  chain forward {
    type filter hook forward priority filter; policy drop;
    ct state invalid drop
    ct state established,related accept
    iifname "lan0" oifname "wan0" ip saddr 10.20.0.0/24 ct state new accept
  }

  chain output {
    type filter hook output priority filter; policy accept;
  }
}

table ip nat {
  chain postrouting {
    type nat hook postrouting priority srcnat; policy accept;
    ip saddr 10.20.0.0/24 oifname "wan0" masquerade
  }
}
```

Table `inet filter` dùng chung family cho rule IPv4/IPv6; rule vẫn có thể giới hạn rõ family bằng `ip` hoặc `ip6`. Table `ip nat` ở đây chỉ dịch IPv4. Chain `forward` quyết định LAN được đi qua router; `postrouting` tạo source mapping khi packet LAN rời `wan0`. Nếu cần publish service trong LAN, cần DNAT ở `prerouting` **và** rule `forward` chỉ cho phép đúng đích, protocol và port. NAT không thay rule lọc.

## NAT thay đổi header và giữ mapping cho flow

Với source NAT, router đổi địa chỉ nguồn (và đôi khi cả source port) trước khi packet rời mạng; với destination NAT, nó đổi địa chỉ đích trước route lookup. Packet đầu tiên tạo mapping trong conntrack, rồi các packet sau và chiều phản hồi được dịch theo mapping đó. Router không tự mở một kết nối ứng dụng riêng thay cho client: NAT là sửa header ở lớp IP/transport, không phải application proxy.

NAT cũng không đồng nghĩa với firewall. Một địa chỉ RFC 1918 không được định tuyến công khai trên Internet, nhưng vẫn có thể được định tuyến trong mạng riêng. Muốn bảo vệ host hay giới hạn LAN-to-WAN, cần filter policy rõ ràng. IPv6 thường định tuyến prefix toàn cục và dùng firewall để kiểm soát traffic; đừng giả định rằng NAT là điều kiện bắt buộc để IPv6 an toàn. Nếu đổi uplink, mapping conntrack cũ có thể không còn đúng đường về.

Ví dụ cho phép ICMP ở trên rộng để dễ thấy vị trí của protocol; môi trường thực tế nên chọn loại ICMP/ICMPv6 và interface dựa trên nhu cầu forwarding, PMTU, chẩn đoán, Neighbor Discovery và Router Advertisement. Policy drop cũng cần rule cho DHCP, DNS, management và dịch vụ mà host thực sự sử dụng.

## Kiểm tra, nạp và truy dấu

```sh
nft list ruleset -a
nft -c -f /etc/nftables.conf
nft -f /etc/nftables.conf
```

`nft list ruleset -a` cho xem cấu hình đã nạp cùng rule handle. `nft -c -f` kiểm tra cú pháp mà chưa áp cấu hình; `nft -f` nạp file. Trên máy từ xa, kiểm tra đường quản trị, chuẩn bị timed rollback hoặc console ngoài băng trước khi nạp policy có default drop. Sau khi đổi, thử một kết nối mới từ từng zone và xem counter tăng đúng rule.

Để tìm lý do packet bị drop, có thể bật `meta nftrace set 1` cho traffic đã giới hạn rồi chạy `nft monitor trace`. Kết hợp trace với `conntrack -L`/`conntrack -E`, packet capture và counter. Tắt rule trace khi đã tìm được lỗi; trace toàn bộ traffic có thể tạo quá nhiều output.

## Lỗi thiết kế thường gặp

- Chỉ xem `input` dù traffic đang đi qua `forward`.
- Cho rằng `accept` trong một chain bảo đảm mọi base chain khác cũng chấp nhận packet.
- Thêm NAT nhưng quên rule firewall cho chiều forward.
- Cho phép IPv4 nhưng bỏ quên IPv6, hoặc làm ngược lại.
- Drop ICMP/ICMPv6 cần cho PMTU, chẩn đoán hoặc neighbor discovery.
- Đổi firewall qua SSH mà không kiểm tra cấu hình và không có rollback.
- Cùng lúc chỉnh bằng frontend của distro và chỉnh ruleset thấp hơn, khiến policy bị ghi đè hoặc khó truy nguồn.

## Tóm tắt

- Table nhóm rule; base chain gắn hook/priority; verdict quyết định packet đi tiếp hay dừng.
- `input`, `output`, `forward` trả lời ba câu hỏi khác nhau theo đích của packet.
- Filter policy dùng conntrack state; NAT chain tạo mapping nhưng không tự cho phép traffic.
- `nft -c -f` kiểm tra trước khi nạp; remote change cần management path và rollback.
- Kiểm tra rule counter, conntrack và trace trên đúng flow; xử lý ICMP/IPv6 có chủ đích.

## Tự kiểm tra

**Client LAN đi ra Internet nhưng rule chỉ có ở `input`. Vậy packet được kiểm tra ở đâu?** Ở `forward`, vì router chuyển packet qua nó thay vì là đích.

**Masquerade có tự cho traffic đi từ LAN tới WAN không?** Không. NAT tạo mapping; filter chain vẫn phải cho phép forward.

**Một base chain trả verdict `accept` thì packet chắc chắn qua firewall?** Chưa chắc. Một base chain khác ở cùng hook với priority sau vẫn có thể drop packet.

**Tại sao không drop hết ICMPv6 cho gọn?** Một số ICMPv6 cần thiết cho Neighbor Discovery và thông tin lỗi/Packet Too Big; lọc theo type và policy thay vì chặn tất cả.

## Đọc tiếp

Đọc [Firewall, NAT và connection tracking](/vi/notes/network/firewalls-nat-conntrack/) để nắm mapping và NAT traversal; đọc [Conntrack, NAT state và timeout của firewall](/vi/notes/network/conntrack-nat-state-timeouts/) để chẩn đoán state table.

## Tài liệu kỹ thuật

- [nftables manual](https://netfilter.org/projects/nftables/manpage.html)
- [Linux kernel: Netfilter conntrack sysctl](https://docs.kernel.org/networking/nf_conntrack-sysctl.html)
- [RFC 1918: Address Allocation for Private Internets](https://www.rfc-editor.org/rfc/rfc1918.html)

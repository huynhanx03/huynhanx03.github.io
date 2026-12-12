---
title: "Policy routing và nhiều uplink trên Linux"
category: "Network"
tags: ["network", "linux", "routing"]
description: "Hiểu RPDB chọn routing table thế nào, dùng source và mark ra sao, rồi chẩn đoán đường đi bất đối xứng khi máy có nhiều uplink."
updated: 2026-10-29
translationKey: "network/linux-policy-routing-and-multiple-uplinks"
---

Một máy chỉ có một đường Internet thường dùng bảng route chính: packet được chọn đường chủ yếu theo địa chỉ đích. Máy có VPN, nhiều NIC, hai ISP hoặc nhiều network namespace có thể cần thêm quy tắc như “traffic mang source này đi qua ISP A” hay “flow được đánh dấu này đi vào VPN”. Linux tách hai quyết định: **routing policy database (RPDB)** chọn bảng nào cần tra; routing table trong bảng đó chọn next hop.

## Từ rule tới next hop

`ip rule` liệt kê RPDB. Rule được xét theo priority số tăng dần, nghĩa là số nhỏ hơn chạy trước. Một rule có thể khớp source, destination, interface vào, TOS hoặc firewall mark rồi yêu cầu tra một bảng. Các rule mặc định thường tra `local`, `main`, rồi `default`; rule riêng có thể được chèn trước hoặc giữa chúng.

Sau khi một rule chọn bảng, kernel tìm route phù hợp trong bảng đó. Route có prefix đích khớp dài nhất được ưu tiên; giữa những route có độ khớp tương đương, metric thấp hơn thường thắng. Nếu bảng được chọn không có route phù hợp và rule cho phép tiếp tục, RPDB có thể xét rule sau. Vì vậy, “metric thấp nhất” không được so sánh trên mọi bảng cùng lúc.

Một bảng cũng có thể chủ động cho biết kết quả tra cứu nên đi tiếp hay phải dừng. Route loại `throw` coi như không có route cho prefix đó trong bảng hiện tại, để RPDB xét rule sau. Ngược lại, `unreachable`, `prohibit` và `blackhole` là kết quả cuối: báo lỗi mạng, báo bị chính sách cấm hoặc âm thầm bỏ packet. Chẳng hạn, nếu table 100 có default qua WAN A và `throw 198.51.100.0/24`, còn `main` có default qua WAN B, đích `198.51.100.20` đi tiếp sang `main`; đích `203.0.113.20` vẫn dùng default WAN A. Thay `throw` bằng `blackhole` sẽ không tạo fallback.

```sh
ip rule show
ip route show table main
ip route show table 100
ip route get 198.51.100.20 from 192.0.2.10
```

`ip route get` mô phỏng một lookup cụ thể. Có thể thêm `mark`, `iif` hoặc `oif` để mô phỏng điều kiện khác khi phiên bản iproute2 hỗ trợ. Lệnh này cho biết kernel chọn gì trong trạng thái hiện tại; nó không bảo đảm interface, gateway hoặc mạng ngoài thật sự hoạt động.

## Chọn đường theo source hoặc mark

**Source policy** hữu ích khi một dịch vụ trả lời từ địa chỉ của một uplink: mọi phản hồi có source `192.0.2.10` có thể được đưa trở lại ISP A. **Mark policy** hữu ích khi phân loại dựa trên ứng dụng, zone, tunnel hoặc tiêu chí firewall thay vì địa chỉ source. Mark trên packet (`fwmark`/`meta mark`) là giá trị kernel dùng trong lookup; connection mark (`ct mark`) lưu trạng thái cho flow trong conntrack. Nếu cần giữ phân loại cho các packet tiếp theo, firewall thường khôi phục connection mark thành packet mark trước khi route lookup.

Một ví dụ rút gọn về route table riêng cho uplink A:

```sh
ip route add 192.0.2.0/24 dev wan-a src 192.0.2.10 table 100
ip route add default via 192.0.2.1 dev wan-a table 100
ip rule add priority 100 from 192.0.2.10/32 table 100
ip route get 198.51.100.20 from 192.0.2.10
```

Các địa chỉ trên thuộc dải dành cho tài liệu; thay chúng và interface bằng thông số thật. Ví dụ chỉ thay runtime, có thể mất sau reboot hoặc bị network manager ghi đè. Cấu hình lâu dài phải nằm ở manager đang sở hữu interface và firewall mark.

## Vì sao hai uplink dễ tạo lỗi?

Giả sử packet request đi ra ISP A nhưng route phản hồi lại được chọn qua ISP B. Một server, NAT hoặc stateful firewall có thể thấy flow xuất hiện trên đường không mong đợi và loại nó. Tình trạng này gọi là đường đi bất đối xứng. TCP có thể trông như timeout dù SYN đã rời máy; capture trên cả hai interface thường cho thấy chiều đi và chiều về khác nhau.

Hai default route không tự tạo cân bằng tải theo ứng dụng. Metric có thể chọn một route ưu tiên; ECMP chọn next hop theo hash, không phải cứ mỗi packet lại luân phiên đường. Tài liệu kernel hiện liệt kê hash policy Layer 3 làm mặc định: các flow cùng cặp IP nguồn/đích có thể chung next hop dù port khác nhau. Có thể cấu hình hash Layer 4 để đưa port vào phân loại; thuật toán hash cụ thể không phải cam kết ổn định qua mọi phiên bản kernel. Vì vậy không nên mặc định các kết nối được chia đều hoặc giữ nguyên đường sau khi đổi kernel. Return path, NAT và phát hiện uplink hỏng vẫn cần được thiết kế riêng. Khi dùng source NAT/masquerade, địa chỉ public và mapping conntrack phải phù hợp uplink đã chọn; đổi đường giữa chừng có thể làm flow hiện tại mất mapping.

## Máy Linux làm router cần những gì?

Policy routing chỉ chọn đường. Để chuyển tiếp packet giữa interface, cần bật forwarding phù hợp (`net.ipv4.ip_forward` và/hoặc `net.ipv6.conf.all.forwarding`) **và** cho phép flow qua firewall hook `forward`. Nếu cần NAT, phải có rule NAT riêng; NAT không bật forwarding và không thay firewall policy. Xem bài [Firewall Linux: nftables, chain và connection state](../linux-firewall-nftables/) để theo dõi filter, conntrack và NAT.

Riêng IPv6, bật forwarding còn làm Linux chuyển sang hành vi router: mặc định hiệu lực, interface không nhận Router Advertisement (RA). Nếu uplink cần học default route hoặc prefix từ RA, cấu hình có chủ đích `net.ipv6.conf.<interface>.accept_ra=2` trên interface đó, rồi xác nhận route/address đã xuất hiện. Giá trị `accept_ra=1` chỉ nhận RA khi forwarding tắt; `2` mới ghi đè hành vi router. Vì vậy forwarding đã bật nhưng `accept_ra` vẫn ở chế độ mặc định có thể khiến máy mất default route IPv6 dù link và gateway vẫn hoạt động. Có thể kiểm tra forwarding, chế độ RA và default route bằng:

```sh
sysctl net.ipv6.conf.all.forwarding net.ipv6.conf.wan-a.accept_ra
ip -6 route show default
```

Thay `wan-a` bằng interface thật. Kiểm tra thêm cấu hình bền vững của network manager đang dùng; kernel sysctl không tự bảo đảm cấu hình còn sau reboot.

Riêng IPv4, reverse-path filtering (`rp_filter`) kiểm tra route ngược tới source có khớp interface nhận hay không. Strict mode có thể loại packet hợp lệ trong multi-homing/asymmetric routing; loose mode chỉ đòi source còn reachable qua một interface, nhưng không phải lựa chọn tự động cho mọi host. Một điểm dễ bỏ sót khi dùng policy theo mark: `src_valid_mark=0` mặc định không đưa `fwmark` vào reverse-path lookup. Nếu cùng một mark điều khiển cả đường đi lẫn đường về, giá trị `1` cho phép phép kiểm tra dùng mark đó; điều này chỉ đúng khi mark được áp dụng nhất quán theo thiết kế. Hãy kiểm tra giá trị hiệu lực — kernel dùng giá trị lớn hơn giữa `all` và interface — rồi quyết định theo topology và yêu cầu chống giả mạo source; đừng tắt kiểm tra tùy tiện chỉ để làm một flow chạy.

```sh
sysctl net.ipv4.conf.all.rp_filter \
  net.ipv4.conf.wan-a.rp_filter \
  net.ipv4.conf.all.src_valid_mark \
  net.ipv4.conf.wan-a.src_valid_mark
```

Thay `wan-a` bằng interface nhận packet; đây là lệnh đọc cấu hình, chưa thay đổi giá trị nào.

## Chẩn đoán theo một flow cụ thể

1. Ghi source, destination, protocol/port, interface vào và mark dự kiến; đừng suy luận từ “máy mất mạng” chung chung.
2. Dùng `ip rule show` và `ip route show table all` để tìm rule đầu tiên khớp cùng bảng được tra.
3. Chạy `ip route get DEST from SOURCE mark MARK` khi flow có mark; đối chiếu interface, gateway và preferred source.
4. Kiểm tra gateway/neighbor, forwarding sysctl, route của uplink và cấu hình của NetworkManager/systemd-networkd.
5. Xem nftables counter/trace và conntrack mapping; capture đồng thời trên interface LAN, WAN A và WAN B để thấy packet tới đâu.
6. Kiểm tra `rp_filter` và đường phản hồi ở peer/router; thử từng uplink riêng trước khi bật đồng thời policy nhiều đường.

Giữ nguyên tuple 5 phần — source/destination IP, source/destination port và protocol — khi đối chiếu capture với conntrack. Một connection mới có thể được phân loại khác connection đã tồn tại; sau khi sửa policy, thử flow mới để tránh nhầm state cũ với lỗi mới.

## Tóm tắt

- RPDB chọn bảng theo rule; route lookup trong bảng chọn next hop.
- Priority rule là thứ tự xét; longest prefix rồi metric quyết định route trong bảng.
- Source policy và mark policy giải quyết các cách phân loại khác nhau.
- Multi-uplink cần return path, stateful firewall, NAT và failure detection nhất quán.
- Routing, forwarding, firewall và NAT là bốn quyết định liên quan nhưng không thay thế nhau.

## Tự kiểm tra

**Hai bảng đều có default route và bảng `main` có metric thấp hơn. Kernel luôn chọn `main`?** Không. RPDB có thể chọn bảng khác trước `main`.

**Table 100 có default qua WAN A và `throw 198.51.100.0/24`; `main` có default qua WAN B. Hai đích `198.51.100.20` và `203.0.113.20` đi đâu?** Đích thứ nhất khớp route `throw`, nên table 100 trả quyền tra tiếp cho RPDB và `main` chọn WAN B. Đích thứ hai không khớp `throw`, nên default trong table 100 chọn WAN A. Nếu route thứ nhất là `blackhole`, packet bị bỏ thay vì tra tiếp.

**Packet đã có route qua WAN thì chắc chắn được router chuyển tiếp?** Không. Forwarding có thể bị tắt hoặc firewall có thể drop packet.

**Sau khi bật IPv6 forwarding, uplink vẫn có link nhưng default route biến mất; kiểm tra gì?** Kiểm tra `accept_ra` trên uplink. Khi forwarding bật, Linux mặc định không nhận RA; nếu thiết kế cần học route từ upstream RA, `accept_ra=2` cho phép nhận dù máy đang forward. Cấu hình thay đổi phải được network manager giữ lại sau reboot.

**Vì sao request đi ISP A nhưng reply về ISP B có thể thất bại?** NAT và firewall state thường gắn với flow/đường đi; peer hoặc router nhận chiều về có thể không có mapping hay state tương ứng.

**Hai kết nối TCP tới cùng IP đích nhưng khác port có chắc đi qua hai next hop ECMP khác nhau không?** Không. Hash Layer 3 mặc định có thể coi chúng như cùng cặp IP; muốn port ảnh hưởng hash phải cấu hình policy Layer 4, và kernel vẫn không bảo đảm mọi flow được chia đều.

**Một flow dùng mark để chọn uplink nhưng reply bị `rp_filter` loại bỏ. Ngoài bảng route, cần kiểm tra gì?** Kiểm tra `rp_filter` và `src_valid_mark` trên `all` lẫn interface nhận. Mặc định phép kiểm tra ngược bỏ qua mark; chỉ bật `src_valid_mark=1` khi policy dùng mark nhất quán cho hai chiều và cấu hình đó phù hợp mục tiêu chống giả mạo source.

## Đọc tiếp

Đọc [Firewall Linux: nftables, chain và connection state](../linux-firewall-nftables/), sau đó xem [Conntrack, NAT state và timeout của firewall](/vi/notes/network/conntrack-nat-state-timeouts/) để hiểu mapping và state của flow.

## Tài liệu tham khảo

- iproute2: [`ip-rule(8)`](https://man7.org/linux/man-pages/man8/ip-rule.8.html), [`ip-route(8)`](https://man7.org/linux/man-pages/man8/ip-route.8.html)
- Linux kernel: [IP sysctl documentation](https://docs.kernel.org/networking/ip-sysctl.html)
- nftables: [manual](https://netfilter.org/projects/nftables/manpage.html) and [conntrack sysctl documentation](https://docs.kernel.org/networking/nf_conntrack-sysctl.html)

---
title: "Conntrack, NAT state và timeout của firewall"
category: "Network"
tags: ["network", "firewall", "nat", "conntrack"]
description: "Đọc tuple hai chiều của conntrack, phân biệt state với TCP state machine và tìm lỗi timeout hoặc cạn bảng."
updated: 2026-10-28
translationKey: "network/conntrack-nat-state-timeouts"
---

Firewall stateful cần nhớ những flow đã đi qua nó. Linux dùng connection tracking, thường gọi là **conntrack**, để giữ quan hệ giữa packet chiều đi và chiều về. NAT dùng cùng thông tin đó để dịch packet trả lời về đúng endpoint. Hiểu conntrack vì vậy giúp ta giải thích các lỗi như “rule cho phép nhưng kết nối vẫn timeout” hoặc “mở nhiều kết nối thì traffic mới bắt đầu rớt”.

## Conntrack nhớ điều gì?

Một flow được nhận diện qua tuple gồm protocol, địa chỉ nguồn/đích và port nguồn/đích nếu protocol có port. Conntrack lưu một tuple cho chiều ban đầu và một tuple phản hồi tương ứng. Khi NAT đổi tuple, bảng còn giữ phép liên hệ giữa dạng trước dịch và sau dịch.

Ví dụ một máy `10.20.0.25:53120` truy cập `198.51.100.40:443`, còn router dịch nguồn sang `203.0.113.8:41007`. Conntrack phải nhận ra rằng phản hồi gửi tới `203.0.113.8:41007` thuộc flow ban đầu và chuyển tiếp nó về `10.20.0.25:53120`. Nếu packet phản hồi đi qua router khác hoặc mapping bị mất trước khi packet tới, đường về có thể thất bại.

Tuple cũng giải thích vì sao hai kết nối từ cùng client tới cùng server vẫn có thể là hai flow khác nhau: source port, destination port, địa chỉ hoặc protocol khác nhau thì tuple khác nhau. Một số môi trường dùng conntrack zone để tách các miền có thể có tuple giống nhau, chẳng hạn nhiều mạng tenant dùng chung không gian địa chỉ.

## Conntrack state không phải TCP state

Trong nftables, `ct state` cho biết packet liên hệ thế nào với bảng conntrack:

| State | Ý nghĩa thực tế |
| --- | --- |
| `new` | Packet đang tạo entry mới hoặc flow chưa được nhận diện là đã trao đổi hai chiều. Không chỉ riêng TCP SYN. |
| `established` | Conntrack đã nhận ra packet thuộc flow có traffic theo cả hai chiều. Đây là trạng thái của bộ theo dõi packet. |
| `related` | Packet thuộc flow có quan hệ với một flow đã biết, ví dụ một số ICMP error hoặc flow được helper dự đoán. |
| `invalid` | Packet không khớp với trạng thái conntrack hợp lệ. Nguyên nhân có thể là lỗi packet, lệch đường đi hoặc trạng thái đã hết hạn. |
| `untracked` | Packet được cấu hình đi ngoài connection tracking; đây là quyết định có chủ đích, không phải cách sửa lỗi state. |

Các tên trên khác với TCP state như `SYN-SENT`, `ESTABLISHED` hay `TIME-WAIT`. Conntrack không phải ứng dụng và không xác minh danh tính peer. Một rule `ct state established accept` có nghĩa “cho packet của flow đã được theo dõi đi tiếp”, không có nghĩa “nội dung flow an toàn”.

UDP không có handshake để báo bắt đầu/kết thúc như TCP. Conntrack vẫn tạo entry theo tuple, đánh dấu khi thấy chiều phản hồi và dọn theo timeout. ICMP query cũng có thể được theo dõi bằng identifier và các trường liên quan. Vì thế, firewall stateful có thể xử lý nhiều protocol khác nhau dù semantics ở tầng transport không giống nhau.

## NAT gắn mapping với flow

Với outbound NAT, packet đầu tiên đi qua NAT rule để chọn mapping. Khi mapping tồn tại, conntrack áp dụng phép dịch tương ứng cho các packet sau và dịch ngược packet trả lời. Thay đổi cấu hình NAT thường không viết lại mapping đang tồn tại; một flow cũ có thể tiếp tục dùng state cũ cho tới khi entry hết hạn hoặc bị xóa.

Đây là lý do cần so sánh tuple trước/sau NAT thay vì chỉ nhìn rule. Một cấu hình có thể đúng cho flow mới nhưng không giải thích được một flow cũ đang giữ mapping. Xóa cả bảng conntrack một cách tùy tiện có thể ngắt hàng loạt kết nối đang chạy; hãy lọc đúng flow nếu cần thao tác, rồi đánh giá tác động.

## Timeout dọn state, nhưng không có một mốc chung

Mỗi protocol và một số TCP state có timeout. UDP entry thường sống theo thời gian nhàn rỗi; nếu ứng dụng im lặng lâu hơn timeout, packet tiếp theo có thể phải tạo state lại. TCP có trạng thái mở, truyền dữ liệu, đóng và timeout cho những flow không kết thúc như mong đợi. ICMP và protocol khác cũng có cách dọn entry riêng.

Giá trị mặc định thay đổi theo kernel, firmware, cấu hình và loại thiết bị. Nên đo timeout đang chạy trên đúng máy thay vì chép một con số từ nơi khác. Kéo dài timeout có thể giúp một ứng dụng giữ flow nhàn rỗi, nhưng làm entry chiếm tài nguyên lâu hơn. Rút ngắn quá mức có thể cắt kết nối hợp lệ hoặc làm một chiều của ứng dụng không nhận được phản hồi.

## Khi bảng đầy hoặc entry biến mất

Bảng conntrack là tài nguyên hữu hạn. Connection churn, scan, UDP flow số lượng lớn, state giữ quá lâu hoặc tải đột biến có thể làm số entry tăng nhanh. Khi đạt giới hạn, packet tạo flow mới có thể không được theo dõi, từ đó bị rule stateful drop hoặc NAT không thể ánh xạ.

Kiểm tra giá trị và counter trước khi tăng giới hạn:

```sh
sysctl net.netfilter.nf_conntrack_count
sysctl net.netfilter.nf_conntrack_max
conntrack -S
```

`nf_conntrack_count` cho biết số entry đang cấp phát, `nf_conntrack_max` là giới hạn cấu hình và `conntrack -S` hiển thị thống kê của conntrack. Kernel cũng cung cấp các biến timeout trong `net.netfilter`; tên và giá trị cần được kiểm tra trên kernel đang chạy. Tăng giới hạn làm tăng nhu cầu bộ nhớ, nên cần kiểm tra ngân sách memory và kích thước hash table cùng lúc.

## Quy trình chẩn đoán một flow

1. Ghi tuple đầy đủ: protocol, source/destination IP và port, interface, thời điểm bắt đầu.
2. Xem `nft list ruleset -a` để biết rule, chain, hook, counter và handle hiện hành.
3. Tìm flow bằng `conntrack -L`; nếu cần theo dõi thay đổi theo thời gian, dùng `conntrack -E`.
4. So original tuple và reply tuple với packet capture ở hai phía firewall. Xác nhận packet có đến router, có rời đúng interface và có quay về cùng đường không.
5. Kiểm tra state/counter, timeout, bảng có gần đầy không, và có nhiều tầng NAT hay không.
6. Chỉ sau khi xác định được nguyên nhân mới đổi timeout, helper, route hoặc giới hạn; thay từng yếu tố và đo lại.

`nft monitor trace` có thể chỉ ra packet đi qua rule nào khi trace được bật cho đúng packet. Giới hạn phạm vi và thời gian trace để tránh tạo quá nhiều dữ liệu. Trên hệ thống đang phục vụ traffic, ưu tiên counter và capture có bộ lọc trước khi bật ghi log rộng.

## Tự kiểm tra

**`ct state established` có nghĩa TCP chắc chắn đang ở state `ESTABLISHED`?** Không. Đó là nhãn conntrack dựa trên flow đã quan sát, còn TCP có state machine riêng.

**UDP không có connection handshake thì có entry conntrack được không?** Có. Conntrack theo tuple và dọn UDP state bằng timeout.

**Vì sao NAT rule mới chưa làm thay đổi kết nối đang tồn tại?** Mapping cũ có thể vẫn nằm trong conntrack; rule NAT thường được xét khi tạo mapping, rồi flow dùng state đó.

**Bảng gần đầy thì chỉ cần tăng `nf_conntrack_max`?** Chưa. Tìm nguồn tạo flow, xem memory còn đủ không và xác định liệu timeout/churn có hợp lý trước.

## Đọc tiếp

Xem [Firewall, NAT và connection tracking](/vi/notes/network/firewalls-nat-conntrack/) để hiểu mapping và filtering; xem [Firewall Linux: nftables, chain và connection state](/vi/notes/network/linux-firewall-nftables/) để áp state vào rule.

## Tài liệu chuẩn

- [Linux kernel: Netfilter conntrack sysctl](https://docs.kernel.org/networking/nf_conntrack-sysctl.html)
- [nftables manual: connection tracking expressions](https://netfilter.org/projects/nftables/manpage.html)

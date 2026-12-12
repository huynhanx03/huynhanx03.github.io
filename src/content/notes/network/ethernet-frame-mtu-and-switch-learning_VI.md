---
title: "Ethernet frame, MTU và học địa chỉ của switch"
category: "Network"
tags: ["network", "ethernet", "switch", "mtu"]
description: "Theo dõi một frame Ethernet trong LAN, cách switch học MAC source và quan hệ giữa MTU, frame và packet IP."
updated: 2026-10-28
sources:
  - title: "IEEE Standard for Ethernet (IEEE 802.3-2022)"
    url: "https://standards.ieee.org/ieee/802/10422/"
translationKey: "network/ethernet-frame-mtu-and-switch-learning"
---

Ethernet chuyển frame trong một link-layer segment. Frame mang địa chỉ MAC nguồn/đích và payload; switch quan sát MAC nguồn để học thiết bị nằm ở port nào, rồi dùng bảng forwarding để chuyển frame unicast.

## Switch học và chuyển frame

Khi frame đi vào port, switch cập nhật bảng MAC theo source MAC và VLAN. Nếu destination đã biết, switch gửi ra port tương ứng; nếu chưa biết, thường flood trong VLAN đó (trừ port vào). Broadcast cũng được flood trong phạm vi broadcast domain. Bảng MAC có thể hết hạn để thích nghi khi thiết bị di chuyển.

Theo một lượt truyền để thấy bảng MAC thay đổi:

| Bước | Frame đi vào | Điều switch học | Cách switch chuyển frame |
| --- | --- | --- | --- |
| 1 | A ở port 1 gửi tới B chưa biết, VLAN 10 | `A → port 1` trong VLAN 10 | Flood trong VLAN 10, trừ port 1 |
| 2 | B ở port 2 trả lời A | `B → port 2` trong VLAN 10 | Đã biết A ở port 1 nên gửi unicast tới port 1 |
| 3 | A gửi tiếp tới B | Không đổi | Đã biết B ở port 2 nên gửi unicast tới port 2 |
| 4 | A chuyển sang port 3 rồi phát frame | Cập nhật `A → port 3` khi switch thấy source MAC tại đây | Frame tiếp theo hướng tới A được gửi tới port 3 |

Bảng MAC được tách theo VLAN: cùng một MAC xuất hiện ở VLAN khác là một entry khác. Switch học từ source của frame vừa nhận; nó không cần biết IP của A hay B để thực hiện các bước này.

MAC table không phải routing table IP. Switch layer 2 chuyển frame trong VLAN; router hoặc switch layer 3 định tuyến packet giữa subnet. Một switch có thể đảm nhiệm cả hai vai trò nhưng logic vẫn khác.

## MTU và kích thước frame

MTU thường chỉ payload tối đa ở một giao diện IP/link; Ethernet frame còn có header và FCS. VLAN tag tăng header frame. Jumbo frame cần cấu hình tương thích trên toàn đường đi; một đoạn có MTU nhỏ hơn có thể tạo black hole nếu Path MTU Discovery không hoạt động.

Ethernet II cơ bản có **destination MAC (6 byte), source MAC (6 byte), EtherType (2 byte), payload và FCS (4 byte)**. EtherType như `0x0800`, `0x86DD`, `0x0806` giúp giao frame payload lên IPv4, IPv6 hoặc ARP. Trong định dạng IEEE 802.3, trường tương ứng có thể biểu thị độ dài; giá trị từ 1501 đến 1535 không dùng cho cả hai cách diễn giải thông thường, còn giá trị từ 1536 trở lên là EtherType. Frame có kích thước tối thiểu 64 byte tính từ địa chỉ đích tới hết FCS; payload ngắn được pad để frame đạt kích thước quy định.

FCS là CRC-32 phát hiện hỏng bit của frame; nó không sửa dữ liệu, xác thực người gửi hay bảo đảm retransmission. Frame cơ bản thường tối đa 1518 byte gồm header 14 byte, IP packet tối đa 1500 byte (gồm IP header) và FCS 4 byte. Một 802.1Q tag thêm 4 byte, nên frame tagged thường tối đa 1522 byte. Preamble, start-frame delimiter và inter-packet gap phục vụ truyền/đồng bộ ở lớp thấp hơn, không được tính vào IP MTU hay con số frame trên theo cách phổ biến.

## CRC tạo FCS như thế nào?

CRC xem chuỗi bit như một đa thức nhị phân. Phép chia dùng modulo 2: trừ hai dãy bit tương đương phép XOR từng bit, không có nhớ hay mượn. Với CRC dài `n` bit, bộ gửi nối `n` số 0 vào cuối message rồi chia cho **generator polynomial** bậc `n`; phần dư là `n` bit dùng để tạo trường kiểm tra. Bit order, giá trị khởi tạo và phép đảo cuối cùng còn phụ thuộc chuẩn cụ thể.

Một ví dụ nhỏ trong sách dùng CRC-4: message `1001111000101111`, polynomial `10011`. Khi tự chia message sau khi nối bốn số 0, phần dư theo phép toán là `1100`; lấy bù một cho ra `0011`. Hình 3-4 trong bản sách lại ghi phần dư `1111` và FCS `0000`, không khớp với chính dãy bit đã nêu. Ở đây ta giữ nguyên input để người đọc tự kiểm tra, nhưng dùng kết quả tính lại. Ethernet dùng CRC-32 với polynomial đầy đủ `100000100110000010001110110110111`; cách viết hex phổ biến `0x04C11DB7` bỏ hệ số `x^32`. Ví dụ CRC-4 này giúp nhìn phép chia, không phải toàn bộ quy tắc triển khai Ethernet.

Receiver tính/kiểm tra FCS theo đúng quy ước của chuẩn và thường loại frame có kết quả không khớp. CRC rất hữu ích để phát hiện lỗi truyền ngẫu nhiên, nhưng không xác thực nguồn, không chống sửa đổi có chủ đích như MAC mật mã, và không yêu cầu Ethernet retransmit frame lỗi.

Khi packet lớn hơn MTU, nguồn IPv4 có thể fragment nếu cho phép hoặc báo lỗi cho ứng dụng. Router không chuyển tiếp được packet IPv4 có DF thì loại packet và gửi ICMP Fragmentation Needed khi quy tắc cho phép; router IPv6 không fragment packet transit mà báo Packet Too Big. Báo lỗi cục bộ cho ứng dụng khác với gửi ICMP về nguồn qua mạng. TCP thường điều chỉnh MSS để segment vừa MTU, nhưng tunnel/VPN thêm overhead và làm effective MTU nhỏ hơn.

## Lần theo vấn đề LAN

`ip link` cho MTU và trạng thái interface; `bridge fdb show` xem forwarding database Linux bridge; switch quản trị có lệnh xem MAC table, VLAN và port counters. Packet capture có thể xác nhận frame/VLAN tag, nhưng capture ở host thường thấy frame sau một số xử lý offload.

## Tự kiểm tra

**Switch layer 2 chọn đường bằng địa chỉ IP?** Không; nó chuyển frame dựa trên MAC trong VLAN.

**Switch thấy frame đầu tiên từ A gửi tới B chưa có trong bảng thì làm gì?** Học port của A từ source MAC, rồi flood frame trong VLAN vì chưa biết port của B.

**MTU gồm Ethernet header?** Thường không; MTU mô tả kích thước payload layer 3 mà interface chuyển được.

**Jumbo frame chỉ cần bật ở hai endpoint?** Không; mọi đoạn liên quan cần hỗ trợ đúng cấu hình.

## Đọc tiếp

Nếu MAC next hop chưa biết, ARP hoặc IPv6 Neighbor Discovery phân giải địa chỉ link-layer.

---
title: "Wi-Fi: association, contention và airtime"
category: "Network"
tags: ["network", "wifi", "802.11", "wireless"]
description: "Theo client từ scan/authentication tới association, hiểu CSMA/CA, retransmission và airtime fairness."
updated: 2026-10-29
sources:
  - title: "IEEE Standard for Wireless LAN MAC and PHY (IEEE 802.11-2024)"
    url: "https://standards.ieee.org/ieee/802.11/10548/"
  - title: "WPA3 and Wi-Fi Enhanced Open (Android Open Source Project)"
    url: "https://source.android.com/docs/core/connect/wifi-wpa3-owe"
  - title: "Wi-Fi Security Guidelines (Wireless Broadband Alliance)"
    url: "https://wballiance.com/wba-wi-fi-security-guidelines/"
  - title: "Mapping Diffserv to IEEE 802.11 (RFC 8325)"
    url: "https://www.rfc-editor.org/rfc/rfc8325.html"
  - title: "Linux Wireless: IEEE 802.11n aggregation"
    url: "https://wireless.docs.kernel.org/en/latest/en/developers/documentation/ieee80211/802.11n.html"
  - title: "Linux kernel: mac80211 aggregation sessions"
    url: "https://www.kernel.org/doc/html/latest/driver-api/80211/mac80211-advanced.html"
translationKey: "network/wifi-association-and-airtime"
---

Wi-Fi client scan beacon, chọn access point/SSID, xác thực rồi association để trao đổi frame. WPA3-Personal/SAE hoặc WPA3-Enterprise qua 802.1X/EAP bảo vệ truy cập theo profile của network; association không có nghĩa client đã nhận IP hay DNS.

Trong infrastructure mode, AP và các station đã association tạo thành một **BSS**; nhiều BSS nối qua distribution system thành **ESS**, thường quảng bá cùng SSID để client di chuyển giữa AP. SSID chỉ là tên mạng, không phải bí mật hay bằng chứng xác thực. Management frame phục vụ scan, beacon, authentication và association; control frame điều phối truyền/ACK; data frame mang dữ liệu lên tầng trên. Header 802.11 có thể có nhiều địa chỉ vì frame có thể đi giữa station, AP và distribution system; nó không chỉ là Ethernet header không dây.

Một **IBSS** là mạng ad hoc mà các station giao tiếp trong cùng BSS không cần AP. Infrastructure BSS và ESS là dạng phổ biến hơn trong mạng có AP; nhiều AP cùng SSID chưa đủ bảo đảm roaming liền mạch vì client, bảo mật và policy chuyển vùng còn tham gia.

## Đọc header 802.11

Frame Control cho biết version, loại/subtype frame và các cờ như `To DS`, `From DS`, `Retry`, `More Fragments`, `Power Management` và `Protected Frame`. Một data MPDU thường có các trường sau; subtype và hướng gửi quyết định trường tùy chọn nào xuất hiện:

| Trường | Kích thước thường gặp | Vai trò |
| --- | --- | --- |
| Frame Control | 2 byte | Loại/subtype và cờ điều khiển frame |
| Duration/ID | 2 byte | Thời gian giữ kênh cho NAV, hoặc ý nghĩa ID trong một số frame |
| Address 1–3 | Mỗi trường 6 byte | Receiver/transmitter, BSSID, source hoặc destination tùy cờ DS |
| Sequence Control | 2 byte | Số sequence và số fragment để phát hiện bản sao, sắp xếp hoặc ghép fragment |
| Address 4 | Thêm 6 byte khi cần | Xuất hiện trong đường chuyển tiếp WDS khi cả `To DS` và `From DS` đều bật |
| QoS Control | Thêm 2 byte trong frame QoS | TID/access category cùng một số điều khiển QoS/ACK |
| HT Control | Thêm 4 byte khi được dùng | Thông tin điều khiển mở rộng cho khả năng tương ứng |
| Frame body và FCS | Thay đổi; FCS 4 byte | Payload MAC và phát hiện frame hỏng |

`Address 1` thường là receiver trên chặng hiện tại; `Address 2` thường là transmitter. `Address 3` có thể là BSSID hoặc địa chỉ nguồn/đích cuối, tùy cờ DS. Khi `To DS=1` và `From DS=1`, `Address 4` giữ địa chỉ endpoint còn lại trong frame được chuyển tiếp giữa các AP/bridge. Vì thế hãy đọc cờ hướng đi trước khi gán ý nghĩa cho từng MAC; không phải địa chỉ đầu tiên luôn là IP destination hay địa chỉ cuối luôn là client.

Sequence Control không thay sequence number của TCP: nó đánh số frame/fragment ở link 802.11. Duration cũng không phải thời lượng payload; receiver dùng thông tin đặt trước kênh để cập nhật NAV. Preamble và PLCP header thuộc phần PHY truyền trên không, không nằm trong MAC header được liệt kê ở trên.

## CSMA/CA

Radio khó phát hiện collision cùng lúc đang gửi như Ethernet wired cổ điển. 802.11 dùng Carrier Sense Multiple Access with Collision Avoidance: station nghe môi trường, chờ khoảng ngẫu nhiên/backoff và xác nhận frame bằng ACK ở link layer. Collision/interference gây retry, tiêu airtime.

Hidden node có thể khiến hai client không nghe nhau nhưng cùng truyền tới AP. RTS/CTS có thể giảm vấn đề ở một số điều kiện nhưng thêm overhead.

Station dùng cả **physical carrier sense** (radio báo channel bận qua CCA) và **virtual carrier sense**: nó đọc Duration trong frame nghe được rồi đặt Network Allocation Vector (NAV), một bộ đếm thời gian nhường kênh. Nếu channel rảnh đủ inter-frame spacing, station chọn backoff ngẫu nhiên theo contention window; bộ đếm chỉ giảm khi môi trường tiếp tục rảnh. Nếu truyền unicast thành công, receiver gửi link ACK sau khoảng SIFS; nếu ACK không tới, sender retry với backoff tăng. Multicast/broadcast thường không có ACK kiểu này, nên reliability của chúng khác unicast.

RTS/CTS tùy chọn giúp các station nghe được sender hoặc receiver biết thời gian dành trước, giảm va chạm do hidden node. Ngược lại, RTS/CTS thêm frame và thời gian chiếm kênh; lợi ích phụ thuộc kích thước frame, mật độ và topology.

Wi-Fi có thể **fragment** frame lớn thành mảnh nhỏ để chỉ retransmit phần lỗi, nhưng mỗi mảnh có header/ACK riêng nên trong môi trường tốt sẽ tốn overhead. **Aggregation** giải quyết một chi phí khác: thay vì trả chi phí tranh kênh và phần mở đầu truyền cho từng packet nhỏ, sender gom nhiều dữ liệu vào một lượt truyền. Có hai cách gộp; chúng khác nhau ở chỗ nào dữ liệu được gộp và phần nào phải gửi lại khi lỗi.

### A-MSDU và A-MPDU khác nhau ở ranh giới lỗi

**A-MSDU** gộp nhiều MSDU thành các subframe bên trong một MPDU. Mỗi subframe mang địa chỉ đích, địa chỉ nguồn, độ dài và payload; MPDU dùng chung một 802.11 MAC header và một Frame Check Sequence (FCS). Vì chỉ có một FCS cho cả MPDU, receiver biết toàn bộ MPDU hợp lệ hay không, nhưng không thể xác nhận độc lập từng subframe. Nếu FCS báo lỗi, phải gửi lại MPDU chứa cả aggregate.

**A-MPDU** gộp nhiều MPDU hoàn chỉnh trong cùng một lượt truyền ở PHY. Mỗi MPDU giữ MAC header và FCS riêng; delimiter phân cách các MPDU, kèm padding khi cần căn biên. Block Ack trả về bitmap cho biết sequence number nào đã được nhận. Sender có thể gửi lại MPDU bị thiếu/lỗi mà không phải truyền lại các MPDU đã được xác nhận.

| So sánh | A-MSDU | A-MPDU |
| --- | --- | --- |
| Gộp ở đâu? | Nhiều MSDU nằm trong một MPDU | Nhiều MPDU nằm trong một lượt truyền |
| Header và FCS | Một MAC header 802.11 và một FCS cho cả aggregate | Mỗi MPDU có header/FCS; mỗi MPDU còn có delimiter và có thể cần padding |
| Đơn vị phải gửi lại khi lỗi | Toàn bộ MPDU, tức tất cả subframe bên trong | MPDU không được Block Ack xác nhận |
| Đánh đổi | Ít header hơn; một lỗi có thể làm gửi lại nhiều payload | Tốn header/delimiter hơn; có thể gửi lại chọn lọc |

#### Tính overhead trong một mô hình nhỏ

Giả sử có bốn payload, mỗi payload 498 byte. Chỉ để so sánh cấu trúc, ta giả định MAC header 802.11 dài 30 byte, header subframe A-MSDU dài 14 byte (địa chỉ đích 6 + nguồn 6 + độ dài 2), FCS dài 4 byte, delimiter A-MPDU dài 4 byte; các đoạn đều đã căn biên nên không có padding. Ta bỏ qua preamble/PLCP, ACK, inter-frame spacing, mã hóa và những phần phụ thuộc PHY.

- A-MSDU: `30 + 4 × (14 + 498) + 4 = 2,082 byte`.
- A-MPDU: `4 × (30 + 498 + 4 + 4) = 2,144 byte`.

Trong mô hình sạch này, A-MSDU tiết kiệm 62 byte vì không lặp lại MAC header đầy đủ cho từng payload. Đây chỉ là so sánh overhead theo các giả định đã nêu; nó không dự đoán thông lượng Wi-Fi thực tế.

Giờ thêm một mô hình lỗi: giả sử mỗi payload độc lập có xác suất 1% bị lỗi trong lần truyền đầu, lỗi ở header và ACK được bỏ qua, và FCS phát hiện mọi lỗi đó. Với A-MSDU, xác suất có ít nhất một payload lỗi là `1 − 0.99⁴ ≈ 3.94%`; nếu lỗi xảy ra thì cả 1,992 byte payload phải truyền lại. Lượng payload truyền lại kỳ vọng sau lượt đầu là `1,992 × 3.94% ≈ 78.5 byte`. Với A-MPDU, Block Ack cho phép truyền lại từng MPDU lỗi, nên lượng payload truyền lại kỳ vọng sau lượt đầu là `4 × 1% × 498 ≈ 19.9 byte`. Kết quả này chỉ đúng trong mô hình lỗi độc lập, không tính lỗi ACK, retry tiếp theo, fading tương quan hay thời gian tranh kênh.

Hai cách gộp cũng có thể lồng nhau nếu thiết bị hỗ trợ: một MPDU trong A-MPDU có thể chứa một A-MSDU. Khi đó Block Ack chỉ khoanh vùng được MPDU đó; nếu nó lỗi, mọi subframe của A-MSDU bên trong vẫn phải gửi lại cùng nhau. Trong Linux `mac80211`, Block Ack session truyền được thiết lập theo station và traffic identifier (TID), và chỉ thành trạng thái hoạt động sau khi peer phản hồi; đường nhận dùng reorder buffer cho session. Phần nào do driver, firmware hay phần cứng đảm nhận tùy thiết bị, nên không suy ra cách cài đặt nội bộ giống nhau từ hành vi chuẩn.

## Tiết kiệm năng lượng và thời gian truy cập

Ở power-save mode, station có thể tắt radio receive trong một phần thời gian. AP ghi nhớ frame gửi tới station đang ngủ, rồi thông báo dữ liệu chờ trong beacon; station thức theo lịch, kiểm tra và lấy frame. Cách này giảm thời gian radio hoạt động nhưng tăng độ trễ và có thể giảm throughput. Time synchronization giữa AP/station giúp client thức đúng beacon; tiết kiệm pin thực tế còn tùy màn hình, CPU, firmware và workload.

802.11 QoS ánh xạ traffic vào access category như background, best effort, video và voice, với contention parameter/TXOP khác nhau. Priority chỉ tạo cơ hội tranh kênh thuận lợi hơn, không bảo đảm độ trễ hay băng thông nếu môi trường nhiễu/tắc nghẽn.

## Airtime quan trọng hơn số byte thô

Client ở tốc độ thấp chiếm airtime lâu hơn cho cùng lượng data. Nhiều client cạnh tranh channel, retry và overhead beacon/management làm throughput aggregate giảm. Channel width lớn có thể tăng tốc nhưng dễ nhiễu hơn và chiếm nhiều spectrum.

PHY rate thay đổi theo modulation/coding, channel width, spatial stream/MIMO, chất lượng tín hiệu và khả năng của cả hai đầu. Modulation bậc cao truyền nhiều bit hơn nhưng nhạy nhiễu; forward error correction đổi một phần throughput thô lấy khả năng sửa lỗi. Channel rộng tăng peak rate nhưng giảm số channel không chồng lấn và có thể tăng nhiễu đồng kênh. Khi quy hoạch mạng, xét regulatory domain, band mà AP/client cùng hỗ trợ, mức nhiễu đo được, retry rate và airtime thực tế; xác nhận lựa chọn channel theo cấu hình thiết bị đang triển khai.

Roaming phụ thuộc client/AP policy, signal và authentication. Một app có thể mất packet/latency spike khi roam; TCP retry có thể che một phần nhưng ảnh hưởng UX.

## Bảo mật và giới hạn lớp link

Với mạng cá nhân, WPA3-Personal dùng SAE để xác thực bằng mật khẩu và bảo vệ phiên truy cập; profile WPA3 yêu cầu Protected Management Frames. Với mạng doanh nghiệp, WPA3-Enterprise dùng 802.1X/EAP để xác thực từng người dùng hoặc thiết bị; cần xác minh chứng thư server và quản lý vòng đời danh tính trước khi cấp quyền truy cập. Mã hóa Wi-Fi bảo vệ chặng station–AP; TLS vẫn cần để xác thực server và bảo vệ dữ liệu đầu-cuối.

Đoạn bảo mật trong *TCP/IP Illustrated* còn nhắc một bài học lịch sử: WEP và WPA dùng TKIP có điểm yếu mật mã; WPA2 với AES cải thiện đáng kể, nhưng chế độ Personal vẫn phụ thuộc vào độ mạnh của passphrase. Nếu kẻ tấn công ghi được một lần bắt tay xác thực phù hợp, họ có thể kiểm tra nhiều dự đoán mật khẩu ngoại tuyến. Vì vậy, giới hạn số lần nhập sai trên access point không ngăn được kiểu dò này; một passphrase yếu vẫn là điểm yếu dù dữ liệu được mã hóa. SAE của WPA3 thay đổi cách xác thực để chống kiểu dò thụ động ngoại tuyến đó tốt hơn. Khi đọc tài liệu cũ, hãy xem WEP/TKIP là cơ chế đã lỗi thời; đừng hiểu nhận định về WPA2 trong sách là khuyến nghị bảo mật hiện tại.

Wi-Fi mesh cho phép node chuyển tiếp traffic thay vì phụ thuộc một AP trung tâm. Nó tăng vùng phủ nhưng thêm hop, tranh airtime, routing và yêu cầu bảo mật. Khi chọn mesh, kiểm tra backhaul có dây hay không dây, channel dùng chung, roaming giữa node, khả năng tương thích của client và cách quản trị/cập nhật firmware.

## Tóm tắt

- Association là link-layer state, khác cấp IP/DNS/application.
- Wi-Fi dùng contention/backoff/ACK để chia sẻ radio.
- Retries/interference tiêu airtime; PHY rate không bằng throughput hữu ích.
- Client chậm có thể ảnh hưởng airtime chung.
- Roaming có thể tạo latency/loss ngắn.

## Tự kiểm tra

**Wi-Fi link rate 600 Mbps nghĩa app đạt 600 Mbps?** Không.

**Association thành công nghĩa DHCP đã xong?** Không.

**Mở channel rộng luôn tốt hơn?** Không; nhiễu và spectrum cạnh tranh có thể làm chất lượng giảm.

**Có bốn payload, nếu chỉ một payload bị lỗi thì hai kiểu aggregation gửi lại những gì?** A-MSDU gửi lại MPDU chứa cả bốn subframe vì chúng dùng chung một FCS. A-MPDU có thể chỉ gửi lại MPDU lỗi nếu Block Ack xác nhận được những MPDU còn lại. Nếu A-MSDU nằm bên trong MPDU của A-MPDU, đơn vị gửi lại vẫn là MPDU chứa A-MSDU đó.

## Đọc tiếp

Khi host đã kết nối link, IP address/prefix và route tiếp tục quyết định luồng.

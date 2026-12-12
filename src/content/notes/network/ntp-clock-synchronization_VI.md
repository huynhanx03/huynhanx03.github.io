---
title: "NTP và đồng bộ đồng hồ trong hệ thống mạng"
category: "Network"
tags: ["network", "ntp", "time"]
description: "Từ phép đo offset đến lọc nguồn thời gian, điều chỉnh clock, leap second, NTS và chẩn đoán lệch giờ."
sources:
  - title: "Network Time Protocol Version 4: Protocol and Algorithms Specification"
    url: "https://www.rfc-editor.org/rfc/rfc5905.html"
  - title: "Network Time Protocol Best Current Practices"
    url: "https://www.rfc-editor.org/rfc/rfc8633.html"
  - title: "Network Time Security for the Network Time Protocol"
    url: "https://www.rfc-editor.org/rfc/rfc8915.html"
updated: 2026-10-29
translationKey: "network/ntp-clock-synchronization"
---

Đồng hồ của máy tính không tự nhiên luôn khớp với UTC. Bộ dao động phần cứng chạy nhanh hoặc chậm một chút; sai số đó tích lũy theo thời gian. NTP giúp máy ước lượng độ lệch bằng cách trao đổi timestamp qua mạng, so sánh nhiều mẫu và điều chỉnh đồng hồ dần dần.

Muốn đọc trạng thái NTP đúng, cần tách ba câu hỏi: đồng hồ đang lệch bao nhiêu, ta tin ước lượng đó tới mức nào, và chương trình đang dùng loại clock nào. “Đã sync” là một trạng thái vận hành; nó không chứng minh giờ tuyệt đối chính xác hay mọi máy có cùng thứ tự sự kiện.

## Trước hết, máy tính có những loại clock nào?

**Wall clock** biểu diễn thời điểm theo lịch, thường được đồng bộ với UTC rồi chuyển sang giờ địa phương khi hiển thị. NTP điều chỉnh clock hệ thống này. Nó có thể được đặt lại khi boot hoặc được daemon time-sync điều chỉnh; tùy chính sách, một sai lệch lớn có thể khiến wall clock nhảy tới hoặc lui.

**Monotonic clock** dùng để đo khoảng thời gian trong một tiến trình. Nó không nhảy lùi hoặc nhảy tới theo một lần sửa wall clock, nên phù hợp hơn để tính timeout và elapsed time. Trên Linux, clock monotonic vẫn có thể được điều chỉnh dần về tần số khi hệ thống đồng bộ; “monotonic” không có nghĩa là một chuẩn UTC độc lập.

Máy còn có RTC, thường là đồng hồ chạy bằng pin và được đọc khi khởi động. RTC, system clock, UTC và timezone là các khái niệm khác nhau:

- RTC giữ thời gian qua trạng thái tắt máy; cách hệ điều hành diễn giải RTC phụ thuộc cấu hình.
- System clock là clock mà kernel cung cấp cho chương trình.
- UTC là thang thời gian tham chiếu; timezone chuyển một thời điểm thành ngày giờ địa phương để hiển thị.
- Đổi timezone không tự sửa instant mà system clock đang biểu diễn.

Khi đo timeout, nên dùng clock đơn điệu. Khi ghi thời điểm sự kiện để đối chiếu giữa máy, cần đồng bộ wall clock và ghi rõ quy ước thời gian.

## Bốn timestamp ước lượng offset ra sao?

Một trao đổi NTP client/server ghi lại bốn thời điểm:

| Timestamp | Ai ghi? | Sự kiện |
| --- | --- | --- |
| T1 | Client | Gửi request |
| T2 | Server | Nhận request |
| T3 | Server | Gửi response |
| T4 | Client | Nhận response |

Quy ước ở đây là **θ = giờ server − giờ client**. Offset và round-trip delay được ước lượng bằng:

~~~text
θ = ((T2 − T1) + (T3 − T4)) / 2
δ = (T4 − T1) − (T3 − T2)
~~~

T4 − T1 đo thời gian cả request lẫn response đi qua mạng cộng với thời gian server xử lý. T3 − T2 là thời gian server xử lý; trừ phần đó đi, δ ước lượng tổng độ trễ đường đi và đường về. Nếu θ dương, server được ước lượng đang đi trước client.

Ví dụ:

~~~text
T1 = 0 ms
T2 = 40 ms
T3 = 41 ms
T4 = 61 ms
~~~

Khi đó θ = ((40 − 0) + (41 − 61)) / 2 = **10 ms**, còn δ = (61 − 0) − (41 − 40) = **60 ms**. Đây là cách tính mẫu; kết quả 10 ms chỉ là một ước lượng dựa trên giả định về đường truyền.

### Độ trễ hai chiều bất đối xứng làm sai offset

Phép tính giả định request và response chịu độ trễ tương đối cân bằng. Độ trễ khứ hồi không cho biết riêng từng chiều. Gọi d₁ là độ trễ client→server, d₂ là server→client; sai số offset do bất đối xứng xấp xỉ (d₁ − d₂)/2.

Giả sử server thật sự đi trước client **12 ms**, request mất **30 ms**, server xử lý trong **1 ms**, còn response mất **70 ms**. Khi đó T2−T1 = 42 ms, T3−T4 = 43−101 = −58 ms, nên NTP tính θ = **−8 ms**. Phép tính làm đúng theo timestamp, nhưng ước lượng sai dấu vì đường về lâu hơn đường đi. Bất đối xứng mạng không thể được loại bỏ chỉ bằng thêm chữ số thập phân.

Queueing cũng làm delay thay đổi theo từng mẫu. Một mẫu delay thấp thường ít bị xếp hàng hơn, nhưng không bảo đảm luôn là mẫu đúng nhất; client còn phải xem dispersion, jitter, nguồn khác và clock của chính nó.

## Stratum nói điều gì, và không nói điều gì?

NTP tạo thành một hệ thống phân cấp:

- **Stratum 1** thường nhận thời gian trực tiếp từ reference clock như GNSS hoặc đồng hồ chuẩn.
- **Stratum 2** đồng bộ từ một hay nhiều nguồn stratum 1.
- Các tầng sau tiếp tục phân phối thời gian xuống các client.
- Giá trị stratum biểu thị khoảng cách logic qua các tầng; một nguồn không đồng bộ được biểu thị riêng, không nên được xem là nguồn thời gian hợp lệ.

Stratum thấp không tự động có nghĩa là chính xác hơn. Một server stratum 1 có thể sai do antenna GNSS hỏng, nguồn reference sai, cấu hình sai hoặc bị tấn công. Ngược lại, một server ở tầng xa hơn vẫn có thể cho ước lượng hữu ích nếu chất lượng nguồn và đường truyền tốt.

NTPv4 không chỉ hỏi “server nào có stratum thấp nhất?”. Với từng peer, nó giữ nhiều mẫu; clock filter chọn mẫu phù hợp để tính offset, delay, dispersion và jitter. Sau đó các thuật toán selection, clustering và combine kiểm tra khoảng thời gian mà các nguồn cho là hợp lý, loại các nguồn không khớp rõ ràng, rồi kết hợp các nguồn còn lại. Đây là lý do một máy nên có nhiều upstream độc lập thay vì chỉ tin một tên server.

Một nguồn duy nhất không thể tự phát hiện mình sai. Hai nguồn bất đồng cũng không cho biết nguồn nào đúng nếu không có thông tin khác. Khuyến nghị vận hành của RFC 8633 là dùng ít nhất bốn nguồn độc lập, đa dạng khi yêu cầu độ chính xác cao; nhiều địa chỉ nhưng cùng một thiết bị, cùng nhà vận hành hay cùng đường truyền không tạo ra mức đa dạng tương đương.

**Root delay** cộng dồn độ trễ round-trip tới nguồn chuẩn; **root dispersion** biểu diễn độ bất định tích lũy và tăng theo thời gian kể từ lần đo. RFC 5905 định nghĩa root synchronization distance là:

~~~text
λ = root dispersion + root delay / 2
~~~

λ là chỉ báo về khoảng sai số tối đa theo mô hình của NTP, không phải giấy chứng nhận rằng đồng hồ chắc chắn nằm trong một khoảng tuyệt đối nếu nguồn hoặc mạng bị xâm phạm. **Jitter** phản ánh độ biến thiên của các ước lượng offset; jitter nhỏ có ích nhưng không chứng minh nguồn đúng.

## NTP message và thang thời gian

NTP thường trao đổi qua UDP cổng **123**. Header cố định chứa các trường như leap indicator, version, mode, stratum, poll interval, precision, root delay, root dispersion, reference ID cùng các timestamp; extension field có thể mang thêm dữ liệu và cơ chế xác thực. Request/reply theo client/server là kiểu phổ biến, nhưng NTP cũng có các mode khác cho cấu hình peer hoặc broadcast trên mạng được quản lý.

Timestamp NTP 64 bit gồm 32 bit giây và 32 bit phần lẻ, tính từ epoch NTP ngày **1/1/1900 UTC**. Trường giây 32 bit sẽ quay vòng vào năm **2036**; implementation phải suy ra era thích hợp từ ngữ cảnh. Timestamp NTP không mang timezone: timezone chỉ tham gia khi máy chuyển instant thành giờ địa phương để hiển thị.

NTP cũng phải xử lý thông báo leap second. **Leap indicator** báo trạng thái leap theo giao thức; cách hệ thống áp dụng điều chỉnh phụ thuộc daemon và chính sách của tổ chức. Một số hệ thống dùng **leap smear**, kéo điều chỉnh một giây thành thay đổi nhỏ trong một khoảng thời gian. Trong lúc smear, giờ có thể lệch UTC gần một giây nhưng các máy cùng chính sách thường gần nhau hơn. Smear không phải một cách biểu diễn UTC tương đương, và client không nên trộn server smeared với server xử lý leap second theo cách chuẩn.

## Từ mẫu đo tới clock đã được điều chỉnh

Mỗi mẫu riêng lẻ chưa đủ để thay đổi giờ hệ thống. NTPv4 xử lý theo một vòng lặp:

1. Nhận và kiểm tra packet; cập nhật reachability của peer.
2. Tính offset/delay từ bốn timestamp, đồng thời cập nhật dispersion và jitter.
3. Lọc chuỗi mẫu của từng nguồn để giảm ảnh hưởng của queueing và sample lỗi.
4. So sánh các peer; loại nguồn không phù hợp với tập đồng thuận và kết hợp các nguồn sống sót.
5. Dùng thuật toán clock discipline để điều chỉnh pha và tần số của system clock.

Điều chỉnh **slew** làm clock chạy nhanh hoặc chậm hơn một chút để bù sai lệch mà không nhảy thời điểm. **Step** đặt lại wall clock trực tiếp, thường chỉ dùng khi offset lớn hoặc lúc khởi động theo chính sách của daemon. Ngưỡng và quyết định cụ thể phụ thuộc implementation/cấu hình; không nên suy từ một quy tắc duy nhất cho mọi Linux host.

Step có thể làm hai lần đọc wall clock đi lùi hoặc khiến thời gian log không tăng đều. Vì vậy timeout nên dựa trên monotonic clock; timestamp sự kiện nên được hiểu cùng sai số đồng bộ. NTP điều chỉnh đồng hồ vật lý của máy, không tạo logical clock, không bảo đảm thứ tự nhân quả và không thay thế version number hay protocol đồng thuận trong distributed system.

## NTS bảo vệ điều gì?

NTP thường qua UDP và bản thân phép tính timestamp không chứng minh response đến từ server đáng tin. Kẻ tấn công trên đường có thể giả mạo hoặc thay đổi packet; ngay cả khi không sửa nội dung, kẻ đó vẫn có thể trì hoãn request/response bất đối xứng để làm lệch phép ước lượng.

**Network Time Security (NTS)** bổ sung xác thực mật mã cho chế độ client/server:

1. Client dùng NTS-KE để mở kết nối TLS tới server key-establishment, thường trên TCP cổng **4460**.
2. Hai bên xác thực theo chứng chỉ, thương lượng thuật toán và client nhận cookie cùng khóa cần thiết.
3. Client gửi request NTP thường trên UDP cổng **123**, kèm NTS extension field; server dùng cookie để kiểm tra request và tạo response đã xác thực.

NTS bảo vệ danh tính server, tính toàn vẹn, chống replay và liên kết response với request theo cơ chế của giao thức. Dữ liệu thời gian cơ bản không nhất thiết được mã hóa. NTS không chứng minh server có thời gian đúng, không ngăn packet bị drop hay trì hoãn, và không sửa sai số do bất đối xứng đường truyền. Nếu NTS negotiation lỗi, tự động hạ xuống NTP không xác thực có thể tạo cơ hội cho NTS-stripping; chính sách fallback phải được thiết kế rõ.

## Chẩn đoán đồng bộ giờ

| Dấu hiệu | Kiểm tra | Cách diễn giải |
| --- | --- | --- |
| Không sync | Trạng thái daemon, nguồn có reachable không, UDP/123, route và DNS | “Cổng mở” chưa chứng minh response hợp lệ hay nguồn đã được chọn |
| Sync nhưng offset cao | Offset, root delay/dispersion, jitter, nguồn đang chọn và vị trí mạng | Một nguồn có delay thấp nhưng sai vẫn có thể cho giờ sai; so sánh nguồn đa dạng |
| Clock nhảy hoặc log khó xếp thứ tự | Daemon có step không, ứng dụng dùng wall hay monotonic clock | Kiểm tra loại clock mà timer, log agent và application API sử dụng |
| Các máy gần nhau nhưng lệch UTC | Kiểm tra upstream, leap-smear policy và cấu hình leap | Các máy cùng smear có thể nhất quán nội bộ nhưng không khớp UTC trong khoảng smear |

Trên Linux, bắt đầu với **timedatectl status** để xem trạng thái đồng bộ hệ thống. Nếu dùng chrony, **chronyc tracking** cho biết trạng thái clock tổng thể và **chronyc sources -v** liệt kê nguồn/đánh giá của daemon. Nếu dùng ntpd, **ntpq -pn** hiển thị các peer đã cấu hình và trạng thái chọn nguồn. Các lệnh khác nhau vì daemon khác nhau; hãy đọc man page của implementation đang chạy thay vì trộn field giữa chúng.

Kiểm tra theo chuỗi: daemon thực sự nào đang quản lý clock, nguồn nào reachable, nguồn nào được chọn, offset và dispersion ra sao, có NTS/authentication không, hai máy có cùng chính sách leap hay không, và ứng dụng dùng wall clock hay monotonic clock. Đồng bộ NTP không tự sửa timezone, timestamp đã ghi sai trước đó hoặc logic ứng dụng giả định clock không bao giờ bị chỉnh.

## Tự kiểm tra

**Offset dương theo quy ước trong bài có nghĩa gì?** Server được ước lượng đi trước client.

**Vì sao round-trip delay thấp không chứng minh offset đúng?** Vì delay hai chiều có thể bất đối xứng và server/reference cũng có thể sai.

**Stratum 1 chắc chắn chính xác hơn stratum 2?** Không. Stratum là khoảng cách logic, không phải chứng nhận chính xác.

**Vì sao NTP chọn nhiều nguồn thay vì tin server có tầng thấp nhất?** Nhiều nguồn cho phép so sánh các khoảng ước lượng và phát hiện một peer bất đồng rõ ràng; một nguồn đơn lẻ không thể tự xác nhận mình đúng.

**NTS có ngăn kẻ tấn công trì hoãn packet không?** Không. NTS xác thực packet nhưng không thể buộc mạng chuyển packet đúng hạn hay cân bằng độ trễ hai chiều.

**Đổi timezone có làm server NTP gửi UTC khác đi không?** Không. Timezone là quy tắc chuyển instant sang giờ hiển thị; nó không phải offset của clock giữa client và server.

## Đọc tiếp

- [NTPv4: Protocol and Algorithms Specification](https://www.rfc-editor.org/rfc/rfc5905.html): công thức packet, clock filter, selection/cluster/combine và clock discipline.
- [NTP Best Current Practices](https://www.rfc-editor.org/rfc/rfc8633.html): đa dạng nguồn, vận hành an toàn và leap-second policy.
- [Network Time Security](https://www.rfc-editor.org/rfc/rfc8915.html): NTS-KE và extension field xác thực cho NTP.

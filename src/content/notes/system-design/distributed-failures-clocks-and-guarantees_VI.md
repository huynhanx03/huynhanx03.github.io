---
title: "Lỗi phân tán, đồng hồ và các bảo đảm của hệ thống"
category: "System Design"
tags: ["system-design", "distributed-systems", "partial-failures", "clocks", "linearizability", "consensus"]
description: "Hiểu vì sao timeout không chứng minh một node đã chết, đồng hồ không thể tự xác lập thứ tự giữa các sự kiện, và fencing cùng consensus bảo vệ hệ thống trước lỗi như thế nào."
updated: 2026-11-28
translationKey: "system-design/distributed-failures-clocks-and-guarantees"
draft: false
---

Một node đang có quyền ghi vào kho hàng. Nó vừa kiểm tra lease còn hiệu lực thì process bị tạm dừng. Trong lúc node không phản hồi, phần còn lại của hệ thống hết kiên nhẫn chờ, cấp lease cho node khác rồi tiếp tục xử lý. Khi node cũ chạy lại, bộ nhớ của nó vẫn ghi rằng mình là leader. Nếu nơi lưu dữ liệu chấp nhận lệnh ghi từ cả hai node, số lượng hàng có thể sai.

Vấn đề không phải các node không biết gọi nhau. Một node chỉ quan sát được những thông điệp đến với nó; nó không thể nhìn thẳng vào trạng thái của máy khác. Một request không có phản hồi có thể đã mất, đã xử lý xong nhưng phản hồi bị mất, vẫn đang trên đường đến, hoặc đến một server đã dừng. Đồng hồ trên các máy khác nhau cũng không tạo ra một sự thật chung hoàn hảo.

Bài này xây dựng cách suy luận về những tình huống đó. Ta đi từ lỗi từng phần và timeout đến đồng hồ, process pause, fencing, linearizability và consensus. Mục tiêu không phải học thuộc tên thuật toán. Ta cần phân biệt điều hệ thống thực sự biết với điều nó chỉ đang nghi ngờ, và xác định bằng chứng nào cần có trước khi một node được phép đổi dữ liệu.

## 1. Hệ thống phân tán có thể hỏng từng phần

Trong một chương trình chạy trên một máy, ta thường xem máy tính như một khối: nó đang chạy hoặc đã hỏng. Cách nhìn này không hoàn toàn chính xác ở tầng phần cứng, nhưng hệ điều hành và phần cứng che đi nhiều chi tiết. Nếu lệnh CPU chạy bình thường, chương trình có thể tiếp tục; khi lỗi nghiêm trọng xảy ra, process hoặc cả máy thường dừng.

Khi chương trình được chia ra nhiều máy, các thành phần không còn chia sẻ cùng một trạng thái. Máy A có thể chạy trong khi máy B mất điện. A có thể gửi request nhưng không bao giờ nhận phản hồi. Kết nối có thể hỏng theo một chiều. Một node vẫn trả lời health check nhưng quá chậm để xử lý công việc. Một process có thể dừng vài giây rồi chạy tiếp như chưa có gì xảy ra.

Đây là **lỗi từng phần** (*partial failure*): một phần của hệ thống hỏng hoặc hoạt động bất thường trong khi phần còn lại vẫn tiếp tục. Từ góc nhìn của một node, chỉ nhìn vào mạng thường không thể phân biệt các khả năng sau:

- Request chưa bao giờ tới đích.
- Request đã tới nhưng đang đợi trong hàng đợi.
- Server đã xử lý request nhưng phản hồi bị mất.
- Server đang bị tạm dừng vì GC, I/O, CPU quá tải hoặc hypervisor.
- Server đã dừng và không thể tiếp tục.

Nếu chỉ thử đường đi thành công, những trạng thái này sẽ bị che khuất. Trong hệ thống thật, một sự kiện hiếm với một request vẫn xảy ra thường xuyên khi số request và số node đủ lớn. Thiết kế chịu lỗi bắt đầu bằng câu hỏi: “Nếu bước này dừng giữa chừng, mỗi bên còn biết được những gì?” Nó không bắt đầu bằng giả định rằng request nào cũng nhận đúng một phản hồi.

Trong kiến trúc **shared-nothing**, mỗi máy có bộ nhớ và đĩa riêng; node khác chỉ truy cập được chúng bằng request qua mạng. Vì vậy, một máy vẫn có thể hoạt động trong khi máy khác hoặc đường mạng tới nó gặp lỗi.

Chấp nhận khả năng lỗi từng phần làm thiết kế khó hơn, nhưng cũng giúp cụm tiếp tục làm việc khi một thành phần hỏng và cho phép nâng cấp lần lượt từng node. Hệ thống phải xử lý được công việc còn dang dở. Nếu chưa xác định và kiểm thử cách xử lý lỗi, một lỗi từng phần có thể làm cụm mắc kẹt hoặc mất dữ liệu. Trả về lỗi rõ ràng thường an toàn hơn giả vờ thao tác đã thành công trong lúc chưa biết cách phục hồi.

## 2. TCP giao dữ liệu, không xác nhận nghiệp vụ đã hoàn tất

TCP phát hiện một số gói tin bị mất, truyền lại chúng, sắp xếp dữ liệu trên một kết nối và báo lỗi khi kết nối không thể tiếp tục. Những bảo đảm ấy hữu ích, nhưng chỉ nằm ở tầng truyền tải.

Khi ứng dụng ghi vào socket, dữ liệu trước hết vào send buffer của hệ điều hành. TCP lấy byte từ buffer, điều chỉnh tốc độ bằng điều khiển tắc nghẽn và điều khiển luồng, rồi gửi chúng qua mạng. TCP phía nhận sắp xếp lại byte, đưa chúng vào receive buffer và gửi xác nhận; sau đó hệ điều hành mới đánh thức ứng dụng để đọc. Vì vậy, xác nhận chỉ cho biết TCP phía nhận đã nhận byte trên kết nối, không phải chương trình đã xử lý chúng. TCP cũng là một luồng byte, không phải hàng đợi message: HTTP và RPC cần quy tắc đóng khung thông điệp, thường có header cho biết độ dài.

Giả sử Checkout gửi lệnh thu tiền qua TCP. Hệ điều hành phía nhận có thể đã đưa các byte vào buffer, trong khi process Payment chết trước khi đọc chúng. Cũng có thể process đã đọc request và commit giao dịch, nhưng phản hồi bị mất trên đường quay về. Khi client hết thời gian chờ, cả hai lịch sử đều phù hợp với điều nó quan sát được:

| Điều có thể đã xảy ra | Client nhìn thấy |
| --- | --- |
| Request bị mất trước khi tới Payment | Không có phản hồi |
| Payment chưa xử lý vì đang chậm | Chưa có phản hồi |
| Payment đã commit thành công nhưng phản hồi bị mất | Không có phản hồi |
| Payment dừng trước khi commit | Không có phản hồi |

**Timeout là giới hạn thời gian client sẵn sàng chờ**, không phải bằng chứng về kết quả nghiệp vụ. Client có thể cần thử lại, nhưng nếu lệnh không có mã định danh ổn định hoặc cơ chế loại trùng, lần thử lại có thể thu tiền hai lần. API cần phân biệt “chưa biết kết quả” với “thao tác bị từ chối”; có thể dùng idempotency key hoặc truy vấn trạng thái để làm rõ kết quả.

TCP acknowledgment cũng chỉ có nghĩa đầu nhận của kết nối đã xác nhận dữ liệu ở tầng TCP. Nó không chứng minh ứng dụng đã đọc, kiểm tra, commit hay hoàn tất công việc. Nếu client cần biết nghiệp vụ có thành công không, server phải trả phản hồi ở tầng ứng dụng sau khi đạt mốc hoàn thành mà hợp đồng API đã hứa.

Truyền lại và loại byte trùng chỉ áp dụng bên trong một kết nối. Nếu kết nối hỏng rồi ứng dụng mở kết nối mới để gửi lại cùng một lệnh, TCP không biết cả hai request là một ý định nghiệp vụ; server có thể thực thi lệnh lần nữa. Vì thế, thao tác có tác dụng phụ thường cần một định danh ổn định hoặc cách truy vấn trạng thái.

## 3. Hàng đợi biến độ trễ thành một phần của lỗi

Mạng gói tin không hứa rằng thông điệp sẽ đến trong một khoảng thời gian tối đa. Gói tin có thể mất hoặc phải chờ trong switch, card mạng, kernel, thread pool, runtime hay hàng đợi đĩa. Khi hệ thống tiến gần giới hạn tải, hàng đợi thường phình ra và độ trễ ở phần đuôi tăng mạnh.

Ta có thể hình dung một mô hình đơn giản hơn: mỗi gói tin hoặc đến trong tối đa `d` giây hoặc bị mất; một node còn hoạt động xử lý request trong tối đa `r` giây. Nếu request và phản hồi đều đến nơi, chúng quay về trong tối đa `2d + r`. Trong mô hình ấy, chờ quá mốc này cho biết request hoặc phản hồi đã mất, hay node đã hỏng. Nhưng mạng thực tế không hứa có một `d` tối đa. Một gói tin rất chậm và một gói bị mất trông giống nhau cho tới khi có phản hồi; hệ thống vì thế phải suy luận từ timeout thay vì biết chắc.

Hàng đợi giải thích vì sao thời gian có thể tăng bất ngờ. Nếu nhiều cổng switch cùng gửi qua một cổng ra, switch xếp gói vào hàng đợi của cổng đó. Khi hàng đợi đầy, gói bị loại; TCP có thể truyền lại, khiến ứng dụng thấy một request chậm đi dù dữ liệu cuối cùng vẫn tới. Tương tự, kernel có thể xếp request trong socket, thread pool có thể chờ CPU, hoặc hypervisor có thể để một VM chờ được cấp lõi xử lý. Khi đo độ trễ, cần nhìn toàn đường đi và hàng đợi, không chỉ thời gian CPU của hàm xử lý.

UDP bỏ cơ chế truyền lại và điều khiển luồng tích hợp của TCP, nên ứng dụng tránh một số độ trễ do TCP chờ hoặc gửi lại dữ liệu. Đổi lại, datagram có thể mất và ứng dụng phải tự quyết định cách xử lý. UDP vẫn đi qua switch, kernel và lịch CPU như các gói khác; hàng đợi vẫn có thể làm datagram đến muộn. Với thoại thời gian thực, một mẩu âm thanh cũ thường ít giá trị hơn mẩu tiếp theo, nên ứng dụng có thể phát im lặng cho phần bị mất thay vì chờ truyền lại. UDP đổi cách xử lý mất gói, chứ không biến mạng thành đường truyền có thời hạn cố định.

Node chậm chưa chắc đã chết. CPU có thể đang bận, một VM khác dùng chung lõi xử lý, I/O đĩa có thể mắc kẹt, GC có thể tạm dừng process, hoặc gói tin đang chờ trên mạng. Ngược lại, node đã chết không thể gửi thông báo “tôi chết rồi”. Timeout giúp hệ thống tiến lên bằng cách **nghi ngờ** node không còn phản hồi; nó không xóa đi sự bất định.

Timeout quá dài làm việc phát hiện lỗi chậm. Timeout quá ngắn tạo **dương tính giả**: node còn sống bị tuyên bố là đã chết. Khi hệ thống chuyển tải ra khỏi một node đang chậm, các node còn lại có thể quá tải, rồi lần lượt bị nghi ngờ và loại khỏi cụm. Đây là một con đường dẫn đến lỗi dây chuyền.

Không có một giá trị timeout đúng cho mọi hệ thống. Ta cần chọn dựa trên phân bố độ trễ quan sát được, mục tiêu của người dùng và cái giá của quyết định sai. Bộ phát hiện có thể học độ trễ và độ dao động thay vì dùng một hằng số, nhưng kết quả vẫn chỉ là nghi ngờ có điều kiện. Khi có thể, hãy chủ động tạo lỗi mạng và process pause để quan sát cách hệ thống phục hồi.

Muốn điều chỉnh timeout, hãy đo thời gian khứ hồi qua nhiều host, đủ lâu và dưới tải thay đổi; mẫu ngắn hoặc một host đang khỏe không đại diện cho độ trễ ở phần đuôi. Timeout ngắn giúp failover nhanh hơn nhưng dễ loại nhầm node chậm; timeout dài giảm nghi ngờ sai nhưng để lỗi tồn tại lâu hơn. Bộ phát hiện **Phi Accrual** điều chỉnh mức nghi ngờ theo phân bố thời gian phản hồi thay vì một ngưỡng sống/chết cố định; chương sách nêu Akka và Cassandra làm ví dụ. TCP cũng điều chỉnh thời gian chờ truyền lại dựa trên phản hồi đã quan sát. Học từ dữ liệu vẫn không tạo ra giới hạn trễ chắc chắn cho mạng không có cận.

Chia sẻ tài nguyên cũng là một đánh đổi giữa mức sử dụng và độ trễ. **Chuyển mạch kênh** dành sẵn băng thông trên cả tuyến và có thể giới hạn độ trễ, nhưng băng thông đã đặt trước sẽ nhàn rỗi khi không dùng. **Chuyển mạch gói** chia sẻ năng lực giữa nhiều luồng, phù hợp với lưu lượng theo đợt và tận dụng tài nguyên tốt hơn, nhưng các luồng phải chờ nhau trong hàng đợi. Ưu tiên gói, admission control hay QoS có thể cải thiện dịch vụ trong hạ tầng được quản lý; chúng không tạo ra một cận trễ chung cho Internet hay cloud đa khách hàng. Timeout cần phản ánh môi trường triển khai thực tế, không phải một con số lý thuyết dùng ở mọi nơi.

ATM và InfiniBand là ví dụ về các mạng có kiểm soát dịch vụ chặt hơn; L4S và Linux Traffic Control cũng hướng tới giảm độ trễ do hàng đợi. Tuy nhiên, Internet và nhiều cloud đa khách hàng không bật bảo đảm độ trễ cứng kiểu này cho mọi ứng dụng. BGP peering hoặc đường truyền riêng giữa các nhà mạng có thể dành năng lực ở cấp kết nối giữa mạng, nhưng không dành băng thông cho từng request ứng dụng hay từng kết nối TCP.

### Quan sát thực tế cho thấy lỗi mạng không phải chuyện hiếm ở quy mô lớn

Chương sách trích một nghiên cứu tại một data center cỡ vừa ghi nhận khoảng 12 lỗi mạng mỗi tháng; gần một nửa làm mất kết nối với một máy, số còn lại ảnh hưởng cả rack. Một nghiên cứu khác thấy thiết bị mạng dự phòng giảm lỗi ít hơn mong đợi vì cấu hình sai và thao tác của con người vẫn gây outage. Đây là quan sát trong các môi trường cụ thể, không phải tần suất mặc định cho mọi data center. Bài học là phần cứng dự phòng không thay thế việc kiểm thử cấu hình và quy trình phục hồi.

Các báo cáo được chương sách dẫn còn ghi nhận thời gian khứ hồi giữa cloud ở hai vùng có thể lên tới vài phút ở các percentile cao; trong một data center, việc đổi cấu hình topology switch sau nâng cấp phần mềm từng làm gói tin trễ hơn một phút. Kết nối cũng có thể bất đối xứng: A tới được B, B tới được C nhưng A không tới được C; card mạng có thể rơi gói vào nhưng vẫn gửi gói ra. Một gián đoạn ngắn có thể để lại hậu quả lâu hơn khi request còn trong hàng đợi, retry tiếp diễn hoặc trạng thái cần phục hồi. Đây là các sự kiện được sách ghi lại, không phải dự báo độ trễ của hệ thống hiện nay.

### Network partition không phải là chia partition dữ liệu

**Network partition**, còn gọi là *netsplit*, là khoảng thời gian một phần mạng bị tách khỏi phần còn lại. Nó khác với sharding hay chia bảng dữ liệu; cùng một từ được dùng cho hai vấn đề khác nhau. Ứng dụng không phải phục vụ bằng mọi giá khi mạng lỗi. Trả về lỗi rõ ràng có thể là chính sách đúng, nhưng hệ thống vẫn cần biết các request chưa hoàn tất sẽ được xử lý hoặc phục hồi thế nào.

### Tín hiệu phát hiện lỗi giúp hệ thống phản ứng nhưng không nhìn thấy toàn bộ sự thật

Load balancer có thể ngừng gửi request tới node không phản hồi; database có thể thử đưa follower lên thay leader khi không liên lạc được với leader. Nếu host vẫn hoạt động nhưng không có process lắng nghe ở port đích, hệ điều hành thường từ chối hoặc đóng kết nối TCP bằng RST/FIN. Nếu hệ điều hành của host còn chạy, một process khác trên máy có thể báo process bị crash sớm hơn việc chờ timeout. Operator có thể hỏi giao diện quản trị switch xem link có hỏng không, miễn là management plane còn truy cập được; cách này không giúp khi kết nối qua Internet hoặc đường tới switch cũng hỏng. Router có thể gửi ICMP Destination Unreachable, nhưng đó cũng không phải bộ phát hiện lỗi hoàn hảo.

Các tín hiệu này hữu ích nhưng phụ thuộc vào đường quan sát còn hoạt động. Không nhận được thông điệp từ router không chứng minh router hay node đích đã hỏng; chính thông điệp lỗi cũng có thể bị mất. Nếu không có tín hiệu đủ mạnh, hệ thống vẫn phải dùng timeout và cân bằng giữa phát hiện chậm với nghi ngờ nhầm node còn sống.

## 4. Chọn loại đồng hồ theo câu hỏi cần trả lời

Máy tính thường cung cấp ít nhất hai loại đồng hồ:

- **Đồng hồ thời gian thực** (*time-of-day* hay *wall clock*) trả về ngày và giờ theo lịch, thường được đồng bộ gần đúng với UTC qua NTP. Dùng nó để ghi “sự kiện xảy ra vào ngày nào?” hoặc lên lịch theo giờ trên lịch.
- **Đồng hồ đơn điệu** (*monotonic clock*) được thiết kế để đo khoảng thời gian trên cùng một máy. Theo hợp đồng của hệ điều hành, nó chỉ tiến về phía trước, nên phù hợp để đo timeout, thời gian đã trôi qua hoặc latency.

Wall clock có thể bị chỉnh lùi hoặc nhảy tới khi NTP sửa độ lệch. Thay đổi giờ mùa hè và cách biểu diễn ngày tháng cũng khiến nó không phù hợp để đo “đã trôi qua bao lâu”. Monotonic clock không lùi, nhưng giá trị tuyệt đối của nó không có ý nghĩa chung giữa các máy. Đừng so sánh timestamp monotonic từ máy A và máy B để quyết định sự kiện nào xảy ra trước.

Một câu hỏi đơn giản giúp tránh nhầm lẫn: ta cần **một thời điểm trên lịch** hay **một khoảng thời gian**? Ghi ngày tạo bài viết cần wall clock. Đo một request mất bao lâu cần monotonic clock. Timestamp wall clock có nhiều chữ số sau dấu phẩy vẫn có thể sai hàng chục mili giây; độ phân giải không đồng nghĩa với độ chính xác.

Ví dụ, `CLOCK_REALTIME` trên Linux và `System.currentTimeMillis()` trong Java trả về thời gian theo lịch. Chúng phù hợp để gắn thời điểm vào log hoặc lưu ngày tạo bản ghi, nhưng có thể bị chỉnh khi đồng bộ và cách biểu diễn còn phụ thuộc múi giờ. Ngược lại, `CLOCK_MONOTONIC` trên Linux và `System.nanoTime()` trong Java dùng để tính hiệu giữa hai lần đọc trên cùng máy; giá trị tuyệt đối không phải ngày giờ và không thể so sánh giữa các host. Linux có thêm `CLOCK_BOOTTIME`, có tính cả thời gian máy bị suspend, khi ứng dụng cần đo thời gian trôi qua kể cả lúc ngủ. Chọn API theo câu hỏi về duration và kiểm tra hợp đồng của nền tảng đang chạy.

Các giá trị wall clock kiểu Unix thường đếm giây hoặc mili giây kể từ epoch, chứ không mã hóa múi giờ vào con số. POSIX cũng không biểu diễn giây nhuận như một giây lịch bổ sung độc lập. Khi đổi số này thành ngày giờ để hiển thị, ứng dụng vẫn phải chọn UTC hoặc múi giờ phù hợp; UTC tránh bước nhảy giờ mùa hè của múi giờ địa phương.

Các phép đo như “request mỗi giây trong năm phút vừa qua” cũng cần hiểu rõ cửa sổ thời gian: ta đang tổng hợp một khoảng, không gắn một sự kiện duy nhất với một thời điểm. Dùng wall clock để đặt ranh giới lịch cho báo cáo; dùng monotonic clock khi cần đo chính xác duration trong một process. Không dùng đồng hồ lịch để trừ thời gian nếu nó có thể được đồng bộ hoặc nhảy giờ trong lúc đo.

## 5. Đồng bộ đồng hồ không tạo ra một “bây giờ” chung

NTP có thể đưa đồng hồ các máy lại gần nhau, nhưng sai số còn lại phụ thuộc vào độ trôi của bộ dao động, thời điểm đồng bộ, điều kiện mạng, cấu hình máy chủ thời gian, VM pause và phần cứng. Nếu máy A gửi thông điệp lúc đồng hồ của nó chỉ 10:00:00.100, máy B có thể nhận và ghi 10:00:00.095 vì đồng hồ B chạy chậm. Điều đó không có nghĩa phản hồi đã đi ngược thời gian.

Phần cứng nhiều socket CPU có thể có bộ đếm thời gian không hoàn toàn đồng bộ. Hệ điều hành cố gắng cung cấp cho chương trình một monotonic clock nhất quán, nhưng điều đó vẫn là hợp đồng cục bộ của hệ điều hành chứ không phải đồng hồ chung giữa các máy. NTP cũng có thể *slew* bằng cách chạy đồng hồ nhanh hoặc chậm dần để thu hẹp sai số; monotonic clock không được lùi lại hoặc nhảy một bước để sửa lệch. Theo ví dụ trong sách, một mức trôi giả định 200 ppm tương đương khoảng 6 ms sau 30 giây hoặc 17 giây trong một ngày. Đây là giả định minh họa độ nhạy theo thời gian khi không đồng bộ, không phải bảo đảm cho mọi loại máy. Nếu mất kết nối tới máy chủ thời gian, sai số có thể tích lũy; nếu lệch quá xa, hệ thống có thể phải đặt lại wall clock thay vì điều chỉnh dần.

Việc *slew* có tốc độ giới hạn: sách nêu mức điều chỉnh mặc định khoảng 0,05% như một ví dụ của NTP. Vì vậy khi wall clock lệch lớn, kéo nó về đúng giờ có thể mất một khoảng đáng kể; trong một số cấu hình, hệ thống có thể chọn bước nhảy thay vì tiếp tục sửa dần.

### Đồng bộ thời gian là một dịch vụ phải vận hành

NTP không thể chính xác hơn thông tin mà mạng và máy chủ thời gian cung cấp. Chương sách dẫn một phép đo qua Internet có sai số tối thiểu khoảng 35 ms; những đợt trễ mạng bất thường có thể đẩy sai số lên khoảng một giây, khiến client bỏ cuộc. Đây là quan sát của một cấu hình cụ thể, không phải giới hạn áp dụng cho mọi mạng. Một NTP server sai hoặc cấu hình nhầm thậm chí có thể báo giờ lệch nhiều giờ. Client thường hỏi nhiều server rồi loại bỏ giá trị ngoại lệ, nhưng vẫn cần vận hành và bảo vệ nguồn thời gian như một dependency quan trọng.

Giây nhuận cũng làm lộ giả định ẩn: một phút có thể được hệ thống biểu diễn dài 59 hoặc 61 giây, trong khi nhiều ứng dụng giả định mọi phút giống hệt nhau. Một số hạ tầng làm lệch đồng hồ thật chậm quanh thời điểm đó (*leap smear*), nhưng cách làm cụ thể khác nhau; hai nguồn thời gian dùng quy ước khác nhau có thể càng khó so khớp. Trong VM, bộ đếm thời gian phần cứng được ảo hóa; VM có thể bị dừng hàng chục mili giây khi hypervisor cấp CPU cho VM khác. Khi chạy tiếp, thời gian nhìn từ ứng dụng có thể nhảy, còn NTP client bên trong VM không nhất thiết biết vì sao vừa có khoảng pause. Máy người dùng hoặc thiết bị nhúng mà ta không kiểm soát cũng có thể được đặt ngày giờ tùy ý, nên không thể lấy đồng hồ đó làm căn cứ duy nhất cho quyền hạn hoặc thứ tự ghi.

Nếu ứng dụng cần thời gian chính xác hơn mức NTP thông thường — chẳng hạn workload giao dịch cần đồng bộ ở mức microsecond — đó là yêu cầu về hạ tầng và vận hành. PTP cùng GPS hoặc đồng hồ nguyên tử có thể thu hẹp sai số, nhưng cần phần cứng, triển khai, giám sát và dự phòng; GPS có thể bị gây nhiễu. Một số cloud cung cấp đồng hồ đồng bộ chính xác hơn cho VM, nhưng firewall, daemon NTP và cấu hình sai vẫn có thể khiến drift tăng nhanh. Hãy theo dõi clock offset/uncertainty giữa các máy, cảnh báo khi sai số vượt ngân sách, và cách ly node có đồng hồ lệch quá mức trước khi timestamp sai âm thầm làm hỏng dữ liệu.

### Một mốc thời gian nên đi kèm độ bất định

Hãy nghĩ kết quả đọc đồng hồ là khoảng **[sớm nhất có thể, muộn nhất có thể]**, không phải một điểm tuyệt đối. Khoảng rộng hay hẹp phụ thuộc vào thời gian từ lần đồng bộ gần nhất, drift của oscillator, độ trễ tới time server, độ chính xác mà server công bố và độ tin cậy của nguồn như GPS. Nếu hai khoảng không giao nhau, sự kiện trong khoảng muộn hơn chắc chắn xảy ra sau sự kiện trong khoảng sớm hơn. Nếu chúng giao nhau, chỉ timestamp chưa đủ để biết thứ tự.

Phần lớn API đồng hồ chỉ trả một con số và không cho biết sai số dự kiến là vài mili giây hay vài năm. TrueTime của Google Spanner và ClockBound công khai khoảng bất định đó: API trả về `earliest` và `latest`, được tính từ độ trôi kể từ lần đồng bộ, sai số của nguồn thời gian và độ trễ mạng. Chương sách cũng nêu YugabyteDB dùng ClockBound trên AWS như một ví dụ; đây là ví dụ về hướng tiếp cận, không phải lời bảo đảm cho mọi phiên bản hay triển khai. Khoảng bất định là hợp đồng bổ sung của hệ thống, không phải thuộc tính tự có của `CLOCK_REALTIME` hay NTP.

### Đồng hồ có khoảng sai số có thể hỗ trợ snapshot toàn cục

MVCC cần transaction ID tăng đơn điệu để xác định một snapshot: transaction bắt đầu ở mốc nào thì phải bỏ qua các ghi xảy ra sau mốc đó. Một database đơn máy có thể cấp ID từ bộ đếm tuần tự. Cụm phân tán cần một thứ tự dùng chung giữa shard và datacenter; cấp một số toàn cục cho mọi transaction có thể đòi coordination và trở thành nút thắt, nhất là khi có nhiều transaction ngắn.

Spanner dùng mốc thời gian kèm khoảng bất định để sắp thứ tự transaction qua nhiều datacenter. Khi hai khoảng không giao nhau, thứ tự đã rõ; khi còn giao nhau, hệ thống chờ cho tới khi mốc commit đủ xa để khoảng của nó không còn chồng lên khoảng trước. Chờ theo độ rộng uncertainty interval giúp snapshot nhất quán mà không cần một bộ đếm toàn cục cho từng giao dịch. Đồng hồ GPS hoặc nguyên tử ở mỗi datacenter giúp khoảng này hẹp lại và giảm thời gian chờ; ý chính là phải biết khoảng sai số, không nhất thiết phải dùng riêng một loại thiết bị cụ thể.

Cũng cần phân biệt “độ trễ ta thường quan sát” với “độ trễ tối đa được bảo đảm”. Hệ thống có p99 thấp vẫn có thể có request chậm hơn rất nhiều. Nếu tính đúng đắn phụ thuộc vào một giới hạn thời gian cứng, hạ tầng và mô hình thời gian phải thật sự cung cấp giới hạn ấy. Hầu hết backend thông thường không có bảo đảm thời gian thực cứng như hệ thống điều khiển an toàn.

## 6. Timestamp không thay thế quan hệ nhân quả

Xét hai lần ghi trên cùng một khóa:

1. Node 1 ghi **x = 1**.
2. Node 3 đọc giá trị đó rồi tăng lên thành **x = 2**.

Theo quan hệ nhân quả, lần ghi thứ hai phải xảy ra sau lần đầu. Nhưng nếu đồng hồ node 3 chạy chậm, timestamp của **x = 2** có thể nhỏ hơn timestamp của **x = 1**. Nếu hệ thống dùng Last Write Wins (LWW) và chọn timestamp lớn nhất, nó có thể giữ **x = 1** rồi làm mất lần tăng, dù hai lần ghi không hề đồng thời theo nghĩa nghiệp vụ.

Hình minh họa trong chương gắn cho lần ghi đầu timestamp `42.004` và cho lần tăng xảy ra sau timestamp `42.003`. Khi replica thứ ba nhận cả hai, LWW chọn `42.004` là “mới nhất” và loại bỏ **x = 2**. Timestamp ghi thời điểm theo đồng hồ của node khởi tạo thao tác; nó không chứng minh thứ tự nhân quả.

Timestamp wall clock cũng có thể bằng nhau, chạy lùi hoặc lệch nhau giữa các vùng. Thêm ID node để phá hòa không khôi phục được quan hệ nhân quả. Muốn biết hai thao tác có thứ tự nhân quả hay thật sự đồng thời, hệ thống cần một cơ chế ghi lại mối quan hệ đó, chẳng hạn version vector; đây là chủ đề sâu hơn về replication.

LWW còn có ba giới hạn cần nhớ:

- Node có đồng hồ chậm có thể không ghi đè được giá trị từ node có đồng hồ nhanh. Lần ghi mới hơn có thể biến mất âm thầm cho tới khi clock skew thay đổi.
- Chính sách này không phân biệt được hai lần ghi xảy ra tuần tự sát nhau với hai lần ghi thật sự đồng thời. Chọn timestamp lớn nhất có thể làm mất thao tác sau theo quan hệ nhân quả.
- Nếu đồng hồ chỉ có độ phân giải mili giây, hai node có thể tạo cùng timestamp. Tie-breaker như ID node tạo ra một thứ tự tùy ý, không phải thứ tự nghiệp vụ.

Một cách đảm bảo timestamp ghi đè luôn lớn hơn timestamp hiện tại là đọc phiên bản cũ trước khi ghi rồi chọn mốc lớn hơn; cái giá là thêm round trip và coordination. Một số hệ thống chọn timestamp từ client để tránh lượt đọc đó, đổi lại phải chấp nhận rủi ro do đồng hồ client lệch. Chương sách lấy Cassandra và ScyllaDB làm ví dụ cho thiết kế dùng timestamp từ client; cần kiểm tra tài liệu phiên bản hiện tại trước khi suy luận về một triển khai cụ thể. NTP không xóa được rủi ro: để bảo đảm thứ tự bằng giờ vật lý, sai số đồng hồ phải nhỏ hơn độ trễ mạng cần phân biệt, điều mà mạng thực tế không thể cam kết. Logical clock dùng bộ đếm để ghi quan hệ thứ tự sự kiện, còn physical clock đo thời gian lịch hoặc duration; hai loại trả lời hai câu hỏi khác nhau.

Quy tắc thực tế: dùng thời gian cho ngày tháng, khoảng thời gian và quan sát. Đừng tự động dùng thời gian để quyết định phiên bản dữ liệu nào “mới hơn” nếu hệ thống phải bảo vệ một bất biến hoặc thứ tự nhân quả.

## 7. Process pause có thể khiến leader cũ tỉnh lại

Quay lại kho hàng chỉ còn một món. Node A giữ lease, kiểm tra còn 10 giây rồi bắt đầu cập nhật. A bị tạm dừng 15 giây. Trong lúc A không phản hồi, hệ thống để lease hết hạn và cấp lease mới cho B. B giữ món hàng cho khách C. Sau khi hết pause, A chạy tiếp đúng dòng lệnh sau bước kiểm tra lease; bộ nhớ của nó vẫn ghi “tôi là leader”.

Lease có thể mang giờ hết hạn do coordinator tính trên máy của nó, rồi node cục bộ so sánh với `currentTimeMillis()`. Nếu hai wall clock lệch nhau, node có thể gia hạn quá sớm hoặc tin rằng lease vẫn còn hiệu lực sau khi coordinator đã cấp lease mới. Chuyển phép đo duration sang monotonic clock cục bộ loại bỏ một phần rủi ro do chỉnh wall clock, nhưng không sửa được vấn đề quan trọng hơn: chương trình có thể bị pause ngay sau khi kiểm tra lease và chạy tiếp sau khi lease hết hạn.

Pause không chỉ là một crash rõ ràng. Thread có thể chờ lock hoặc queue, GC có thể dừng các thread, hypervisor có thể suspend VM hoặc di chuyển VM, laptop có thể ngủ, scheduler có thể không cấp CPU khi máy quá tải, hoặc một thread có thể bị chặn trong synchronous I/O. Page fault và swapping có thể khiến một lần đọc bộ nhớ phải chờ đĩa; khi memory pressure cao, hệ điều hành còn có thể thrash giữa RAM và disk. `SIGSTOP` cũng dừng process ngay tại lệnh đang chạy. Một node phân tán nên giả định process có thể ngừng tiến triển rất lâu rồi bất ngờ chạy tiếp, mà không biết bên ngoài đã chuyển quyền hay chưa.

### Deadline cứng đòi hỏi hợp đồng xuyên suốt cả hệ thống

Trong hệ thống điều khiển máy bay, robot hay thiết bị công nghiệp, câu hỏi có thể là “kết quả có đến trước deadline không?”. Đây là bảo đảm thời gian thực (*real-time guarantee*), khác với việc một web service thường phản hồi nhanh. Để cam kết deadline cứng, toàn bộ đường đi phải có giới hạn thời gian đã biết: hệ điều hành phân bổ trước khoảng CPU, thư viện công bố worst-case execution time, cấp phát bộ nhớ động và GC có thể bị hạn chế, rồi hệ thống được kiểm thử và đo lường kỹ. Một thành phần không có giới hạn đã biết đủ để phá hợp đồng chung.

Các ràng buộc đó tốn kém và có thể giảm thông lượng. Phần lớn backend phục vụ web nên đặt mục tiêu latency và percentile, nhưng không nên gọi mục tiêu thống kê đó là hard real-time guarantee. Nếu deadline là yêu cầu an toàn hoặc hợp đồng bắt buộc, phải chọn runtime, hệ điều hành và phần cứng được thiết kế cho yêu cầu đó.

### Giảm ảnh hưởng của GC pause

GC được tinh chỉnh tốt thường chỉ pause vài mili giây, nhưng các lần dừng vẫn có thể lọt vào tail latency hoặc làm process lỡ nhịp lease. Chương sách nêu các collector Java như CMS, G1, ZGC, Epsilon và Shenandoah, cùng concurrent mark-and-sweep của Go, như những lựa chọn có đặc tính khác nhau; tên collector không tự bảo đảm một mức pause cho mọi workload. Swift dùng ARC; Rust và Mojo gắn vòng đời bộ nhớ với ownership/lifetime thay vì tracing GC, nhưng vẫn cần đo thời gian thực tế của toàn bộ ứng dụng.

Một số cách vận hành có thể giảm tác động tới caller. Nếu workload tạo nhiều object ngắn hạn, có thể dành một node để xử lý nhanh rồi restart node theo vòng, thay vì để heap sống lâu và phân mảnh. Một cách khác là tạm ngừng nhận việc mới, chờ các request đang chạy hoàn tất, rồi mới chạy một đợt GC lớn; như vậy caller ít thấy pause hơn, đổi lại throughput tạm thời giảm. Pooling hoặc off-heap có thể giảm áp lực collector nhưng thêm quản lý vòng đời, nguy cơ giữ bộ nhớ lâu và độ phức tạp. Đây là cách quản lý trade-off, không phải lời hứa rằng process sẽ không bao giờ pause.

### Lease thường bảo vệ điều gì?

Lease/lock thường được dùng để đảm bảo mỗi shard chỉ có một leader, chỉ một client cập nhật một tài nguyên tại một thời điểm, hoặc chỉ một worker xử lý một file. Nếu hai bên cùng nghĩ mình có quyền, hậu quả có thể chỉ là tính toán thừa, nhưng cũng có thể là mất cập nhật hoặc làm hỏng dữ liệu. Vì vậy, “node A nghĩ lease còn hạn” không đủ làm bằng chứng rằng thao tác ghi của A vẫn hợp lệ.

### Fencing token từ chối lệnh ghi bị trễ

Mỗi lần cấp lease, lock service tạo một số tăng dần: A nhận token 33, B nhận token 34. Storage nhớ token lớn nhất nó đã chấp nhận. Mỗi lần ghi phải mang theo token. Sau khi storage nhận token 34, nó từ chối lệnh có token 33, kể cả khi A vừa tỉnh lại và request cũ của nó đã nằm trên mạng.

| Thời điểm | Lease service | Node A | Node B | Storage |
| --- | --- | --- | --- | --- |
| t₀ | Cấp token 33 | Là leader | — | Chấp nhận token 33 |
| t₁ | Lease của A hết hạn | Đang pause | Nhận lease 34 | Chưa biết A có chạy lại hay không |
| t₂ | Token 34 hiện hành | Vẫn pause | Ghi giữ hàng với token 34 | Ghi nhớ token lớn nhất = 34 |
| t₃ | — | Chạy lại, ghi với token 33 | Đang làm việc | Từ chối token 33 |

Fencing chỉ hoạt động nếu **resource được bảo vệ tự kiểm tra token** hoặc áp dụng điều kiện tương đương ngay tại nơi thao tác tạo ra hiệu lực. Đưa token vào log mà storage bỏ qua không phải fencing. Chỉ tắt node cũ sau khi nghi ngờ nó hỏng cũng chưa đủ: request đã gửi vẫn có thể đang trên đường tới storage. Cơ chế STONITH (cố ngắt hoặc tắt node bị nghi ngờ) cũng không thu hồi một request đã rời node; trong một partition, lệnh tắt máy có thể không tới đích hoặc có thể nhắm nhầm node còn khỏe.

Storage chỉ có thể so sánh token với token lớn nhất mà nó đã nhìn thấy. Vì vậy, nếu cần ràng buộc nghiêm ngặt lúc chuyển lease, resource phải cài token mới bằng thao tác nguyên tử trước side effect của chủ mới, rồi từ chối mọi token thấp hơn. Với nhiều resource, mỗi nơi có thể phải thực thi hàng rào tương ứng; token trong một lock service không tự lan sang database, object store và API khác.

Một số giao thức gọi số thế hệ này bằng các tên khác: sequencer trong Chubby, epoch number trong Kafka, ballot number trong Paxos và term trong Raft. Chúng cùng gợi ý một thứ tự thế hệ tăng dần, nhưng không có nghĩa các giao thức hay phạm vi bảo đảm của chúng giống hệt nhau.

Nếu storage hỗ trợ compare-and-swap (CAS), conditional update hoặc điều kiện phiên bản tương tự, client có thể yêu cầu “chỉ ghi nếu phiên bản hiện tại vẫn là phiên bản tôi đã đọc”. Sách nêu các conditional header/precondition của Amazon S3, Azure Blob Storage và Google Cloud Storage làm ví dụ. Khi một storage duy nhất đã bảo vệ đúng điều kiện cập nhật, lock service riêng có thể không cần cho chính thao tác đó; phải xét toàn bộ bất biến trước khi bỏ lock.

Với kho dữ liệu nhân bản dùng Last Write Wins, một thiết kế có thể đặt fencing token vào các bit cao của timestamp để thế hệ mới luôn thắng token cũ; quorum read, repair và anti-entropy sau đó truyền phiên bản được chọn tới replica khác. Hình 9-7 minh họa token 33 tạo timestamp `330000994`, còn token 34 tạo `340000851`. Client cũ có thể tiếp tục gửi ghi sau khi lease hết hạn, nhưng replica so timestamp sẽ giữ thế hệ 34 khi đã thấy nó; replica đang offline phải bắt kịp mà không để giá trị từ thế hệ cũ thắng thế hệ mới. Cách này phụ thuộc vào quy tắc so sánh timestamp, mọi đường ghi đều mang token và cơ chế đồng bộ replica hoạt động đúng. LWW vẫn có thể làm mất hai cập nhật hợp lệ đồng thời; fencing không thay thế mô hình giải quyết xung đột nhân quả.

Lease trả lời “theo coordinator, hiện ai được giữ vai trò này?”. Fencing trả lời “resource có chấp nhận hành động từ một phiên cũ không?”. Đây là hai câu hỏi khác nhau.

## 8. Phân biệt lỗi vô tình với node nói dối

Thuật toán phân tán thường giả định node **có thể chậm, không phản hồi hoặc giữ trạng thái cũ**, nhưng nếu nó trả lời thì vẫn làm theo giao thức. Crash, crash-recovery, mất kết nối một chiều và fail-slow đều có thể làm node trông như đã chết dù nó chưa hỏng hẳn.

**Lỗi Byzantine** mạnh hơn: node có thể tùy ý vi phạm giao thức, gửi dữ liệu sai hoặc đưa ra những câu trả lời mâu thuẫn cho các node khác. Lỗi phần cứng làm hỏng bit trong bộ nhớ là một ví dụ; một thành viên cố ý gian lận trong hệ thống nhiều tổ chức là ví dụ khác. Fencing token chặn node trung thực nhưng đã cũ; nó không ngăn node độc hại giả token mới. Thuật toán chịu lỗi Byzantine vẫn phải đặt giới hạn số node được phép hỏng và có thể hoạt động đúng khi một số node gửi thông tin tùy ý. Nhiều thuật toán BFT cần hơn hai phần ba node hoạt động đúng; trong ví dụ bốn node của sách, tối đa một node được phép sai theo giả định đó. Ngưỡng chính xác phụ thuộc giao thức.

BFT hữu ích khi các bên tham gia không tin một authority chung, như một số mạng ngang hàng, hoặc khi lỗi phần cứng không thể đoán trước có hậu quả rất đắt như điều khiển hàng không. Nó thường quá tốn kém cho các node backend do một tổ chức quản lý. Nhiều tenant không tin nhau trong một datacenter thường được cách ly bằng quyền truy cập, firewall, virtualization và chính sách bảo mật; thiết kế này không đồng nghĩa chạy consensus BFT giữa mọi tenant.

Web server vẫn phải coi browser và input từ người dùng là không đáng tin, nhưng thường xử lý rủi ro đó bằng authentication, authorization, validation, sanitization, giới hạn kích thước, checksum và TLS — không phải bằng cách giả định mọi backend node đang chạy một thuật toán BFT. Một bug chung trong cùng phiên bản phần mềm có thể làm tất cả replica mắc cùng lỗi; đa số phiếu không sửa được một lỗi tương quan như vậy. Nếu kẻ tấn công kiểm soát một máy và phần mềm giống nhau trên mọi node, họ có thể kiểm soát cả cụm. BFT không thay thế bảo mật và kiểm soát truy cập.

### Phòng các dạng lỗi nhẹ hơn

Một số lỗi dữ liệu có thể được phát hiện trước khi cần mô hình Byzantine đầy đủ. Checksum của TCP/UDP bắt được nhiều gói bị hỏng; checksum ở tầng ứng dụng và TLS giúp phát hiện thêm lỗi hoặc sửa đổi trên đường truyền. Parser vẫn cần xác thực input và đặt giới hạn để tránh dữ liệu ngoài phạm vi hay request quá lớn gây cạn bộ nhớ.

Đồng hồ cũng có thể được kiểm tra chéo: NTP client hỏi nhiều server, so sánh khoảng giờ nhận được và loại nguồn lệch khỏi đa số. Một server cấu hình sai vì vậy không nhất thiết kéo cả client đi sai giờ. Đây là cách tăng khả năng chống lỗi nguồn đơn lẻ, không phải bằng chứng rằng các server còn lại không thể cùng sai.

## 9. Mô hình hệ thống nói rõ thuật toán đang hứa điều gì

Chỉ có thể đánh giá thuật toán “đúng” trong phạm vi các giả định đã nêu. Một số mô hình thời gian thường gặp:

| Mô hình | Giả định |
| --- | --- |
| Đồng bộ (*synchronous*) | Có giới hạn tối đa đã biết cho độ trễ mạng, process pause và sai số đồng hồ |
| Đồng bộ một phần (*partially synchronous*) | Trước một thời điểm chưa biết, độ trễ mạng, process pause hoặc clock drift có thể vượt mọi giới hạn; sau đó hệ thống hoạt động trong các giới hạn đã biết đủ lâu để thuật toán tiến triển |
| Bất đồng bộ (*asynchronous*) | Không giả định giới hạn thời gian; thuật toán thậm chí không có đồng hồ |

Với node, hệ thống có thể giả định lỗi crash-stop (node hỏng thì không bao giờ quay lại), crash-recovery (node có thể chạy lại sau một khoảng không biết trước), node chậm hoặc chỉ hoạt động một phần, hay hành vi Byzantine. Backend thông thường thường phải suy luận theo **đồng bộ một phần kết hợp crash-recovery**: mạng hoặc process có thể rất chậm trong một lúc; node cũng có thể khởi động lại với dữ liệu bền vững còn nguyên nhưng mất trạng thái trong bộ nhớ. Đây vẫn là mô hình, không phải mô tả hoàn hảo mọi máy thật.

Một giả định quan trọng khác là dữ liệu đã ghi bền vững sẽ còn sau crash. Trong thực tế, firmware, ổ đĩa, nguồn điện hoặc cấu hình sai có thể làm mất hay hỏng dữ liệu mà thuật toán cho là đã lưu. Quorum dựa vào node nhớ những gì nó đã chấp nhận; nếu ổ đĩa quên vote, epoch hoặc log đã commit, điều kiện của giao thức có thể không còn đúng. Khi chọn system model, hãy nêu rõ hệ thống tin vào loại persistence nào và xử lý ra sao khi storage vi phạm kỳ vọng.

### Quorum quyết định ai có quyền hành động

Một node có thể còn sống nhưng chỉ nhận được thông điệp một chiều: nó nghe được node khác, còn thông điệp gửi đi bị trễ hoặc mất. Những node còn lại hết timeout và đánh dấu nó là không thể liên lạc, dù process chưa hề chết. Một process cũng có thể pause rồi tỉnh lại. Vì mỗi node chỉ quan sát thông điệp mình nhận được, phán đoán “tôi vẫn là leader” của một node không đủ để cấp quyền ghi.

Trong một nhóm cố định gồm `N` thành viên, strict majority là `floor(N/2) + 1`: cần 2 phiếu trong nhóm 3 để tiến triển, và 3 phiếu trong nhóm 5. Hai strict majority của cùng một membership sẽ giao nhau, nên không thể có hai nhóm đa số rời nhau cùng cấp quyền dưới các giả định của giao thức. Nhóm 3 vì thế chịu được một thành viên không phản hồi; nhóm 5 chịu được hai. Đổi membership cần giao thức chuyển cấu hình an toàn; không thể áp dụng phép đếm này tùy tiện qua hai tập thành viên khác nhau.

Quorum không chứng minh node thiểu số đã chết. Nó thu hồi quyền quyết định của node đó cho đến khi nó tham gia lại theo giao thức. Một node đang sống nhưng bị cô lập phải dừng thao tác cần quyền đa số; khi kết nối lại, nó cần đồng bộ trạng thái và dùng epoch/token hiện hành trước khi tiếp tục. Đây là cách giữ một nguồn thẩm quyền duy nhất, không phải cách xác định chính xác trạng thái vật lý của process.

Hai thuộc tính giúp mô tả thuật toán chính xác hơn:

- **Safety**: điều xấu không xảy ra. Ví dụ, trong cùng một epoch không thể có hai node cùng commit rằng mình là leader được phép ghi; token 33 không được ghi đè dữ liệu đã nhận token 34.
- **Liveness**: cuối cùng điều tốt sẽ xảy ra. Ví dụ, request được xử lý khi quorum có thể liên lạc trở lại.

Nếu mạng bị chia cắt mãi mãi hoặc mọi node đều chết, không thể bảo đảm liveness. Thuật toán có thể giữ safety bằng cách dừng tiến triển, thay vì đoán kết quả rồi làm hỏng dữ liệu. Khi một safety property bị vi phạm, ta có thể chỉ ra thời điểm và thao tác gây vi phạm, nhưng không thể quay ngược dữ liệu hay hiệu ứng đã xảy ra. Liveness thường mang nghĩa “cuối cùng”: một request có thể chưa được trả lời lúc này nhưng còn cơ hội hoàn tất sau đó, nếu quorum còn đủ node và mạng cuối cùng hồi phục. Khi ai đó nói “thuật toán chịu được ba lỗi”, hãy hỏi nó giữ safety, tiến triển hay cả hai, trong những giả định nào.

### Trước tiên, hỏi có thật sự cần phân tán không

Nếu một máy có thể giữ dữ liệu và xử lý tải với độ trễ chấp nhận được, giải pháp một máy thường dễ vận hành và suy luận hơn. Ta phân tán khi cần mở rộng dung lượng/thông lượng, giảm độ trễ địa lý hoặc tiếp tục phục vụ khi một phần máy móc hỏng. Mỗi lý do kéo theo một loại phức tạp khác nhau; đừng thêm network, replication và coordination chỉ vì hệ thống được gọi là “backend lớn”.

Không phải mọi giới hạn đều là quy luật tự nhiên. Có thể xây hệ thống hard real-time hoặc dành trước năng lực mạng để có bound, nhưng cái giá là phần cứng đắt và mức dùng tài nguyên thấp hơn. Hầu hết hệ thống không liên quan đến an toàn sinh mạng chấp nhận độ trễ biến động, rồi thiết kế để phát hiện và chịu được lỗi từng phần. Đây là lựa chọn chi phí và bảo đảm, không phải sự khác nhau giữa hệ thống “xịn” và “kém”.

### Mô hình là bản giản lược của máy thật

System model giúp biến một môi trường rối thành các lỗi ta có thể phân tích; nó không làm cho lỗi ngoài mô hình biến mất. Ví dụ, crash-recovery thường giả định đĩa bền vững giữ nguyên dữ liệu, nhưng hỏng phần cứng hoặc firmware có thể làm giả định này sai. Nếu một node quên dữ liệu đã xác nhận, quorum có thể mất cơ sở để tin rằng một phiếu hay bản ghi vẫn tồn tại. Hệ thống production cần quyết định trước cách phát hiện, cách ly, phục hồi hoặc nhờ operator xử lý trường hợp hiếm đó, thay vì để bất biến quan trọng phụ thuộc vào một giả định không được kiểm tra.

## 10. Kiểm tra lỗi bằng mô hình, fault injection và mô phỏng

Sơ đồ giao thức có thể đúng nhưng phần cài đặt vẫn sai với một thứ tự thông điệp, lần retry, thời điểm ghi đĩa hoặc lần crash cụ thể. Không có một phép thử nào duyệt được mọi thực tế; mỗi cách kiểm tra đặt một loại áp lực khác nhau lên giả định của ta.

### Model checker kiểm tra đặc tả, không chạy chương trình production

Ta có thể mô tả thuật toán bằng một mô hình trạng thái và yêu cầu như “hai request không bao giờ nhận cùng fencing token”. Công cụ như TLA+, Gallina hay FizzBee giúp ghi đặc tả ở mức khái niệm; model checker lần lượt khám phá các trạng thái và tìm lịch làm hỏng invariant. Chương sách nêu các hệ thống như CockroachDB, TiDB và Kafka đã dùng đặc tả để tìm lỗi, cũng như một ví dụ TLA+ làm lộ nguy cơ mất dữ liệu trong mô tả thuật toán viewstamped replication còn mơ hồ.

Không gian trạng thái thật thường vô hạn, nên phải giản lược mô hình hoặc đặt giới hạn như số thông điệp/tối đa bước. Lỗi chỉ xuất hiện ở lịch dài hơn giới hạn sẽ không được phát hiện. Quan trọng hơn, model checker chạy mô hình chứ không chạy binary production. Đặc tả và code có thể lệch nhau; muốn kiểm tra chúng tương đương phải instrument phần triển khai và so hành vi với mô hình.

### Fault injection làm hệ thống thật gặp lỗi có chủ đích

Fault injection đưa lỗi vào môi trường đang chạy rồi quan sát hệ thống: làm đứt network, pause hoặc kill process, tắt máy, làm lỗi đĩa, hay tạo độ trễ. Thử nghiệm nên chạy trong môi trường gần production vì cấu hình, runtime và hạ tầng quyết định phản ứng; một số tổ chức còn chạy một phần thử nghiệm trên production nên cần giới hạn phạm vi và cách phục hồi rõ ràng.

Thay vì tự viết từng lệnh, có thể dùng framework như Jepsen để điều phối test trên nhiều hệ điều hành và fault injector. Một coordinator chọn lỗi nào sẽ xảy ra và lúc nào; script cục bộ hoặc từ xa áp dụng lỗi lên node/process, chẳng hạn pause process, unmount disk hoặc đổi firewall rule. Sau đó ta kiểm tra cả trong lúc lỗi diễn ra lẫn khi hệ thống phục hồi. Netflix phổ biến Chaos Monkey; nhóm thử lỗi rộng hơn trong production thường gọi cách làm này là chaos engineering. Injection bắt được phản ứng của hệ thống thật nhưng chỉ với các kịch bản đã chạy, và có thể làm gián đoạn dịch vụ nếu không cô lập tốt.

### Deterministic simulation testing khám phá nhiều lịch và phát lại được lỗi

DST thay network, I/O và clock bằng các phiên bản có thể điều khiển rồi chạy nhiều lịch ngẫu nhiên trên code thật. Simulator quyết định chính xác thứ tự thông điệp, độ trễ, thời điểm crash và clock jump. Khi test lỗi, nó ghi lại lịch và seed để có thể phát lại tình huống. Vì simulator có thể nhảy thẳng qua một timeout thay vì chờ timeout thật, nó thường kiểm tra được nhiều lịch nhanh hơn test thủ công hoặc fault injection thông thường.

Để làm được vậy, hệ thống phải kiểm soát mọi nguồn không tất định, kể cả thread scheduling trong code đa luồng. Có ba điểm đặt deterministic control:

- **Ở tầng ứng dụng:** thiết kế ứng dụng quanh event loop/state machine và các primitive có thể mô phỏng. FoundationDB Flow, TigerBeetle và các thư viện mô phỏng của chúng là ví dụ trong sách. Có thể chạy cùng logic với primitive deterministic trong test.
- **Ở tầng runtime:** thay runtime bất đồng bộ bằng runtime một luồng hoặc bản deterministic để ép coroutine/goroutine chạy theo lịch điều khiển. Sách nêu bản vá Go runtime của FoundationDB và MadSim cho Rust/Tokio cùng một số client thư viện làm ví dụ.
- **Ở tầng máy:** một hypervisor deterministic như Antithesis điều khiển clock, network, storage và các thao tác hệ thống để cả cụm container có thể chạy lại theo đúng lịch.

Các phương pháp này không chỉ giúp tái hiện lỗi. Một simulator có thể rẽ nhánh khi gặp hành vi hiếm, chạy nhanh hơn đồng hồ thật và thử lại ở nhiều thời điểm khác nhau. Determinism cũng có ở event sourcing (phát lại log để tái tạo view), workflow bền vững và state-machine replication.

### Deterministic không có nghĩa là không còn bất định

Ngay cả khi thay network, I/O, clock và random number generator bằng mô phỏng, thứ tự duyệt hash table, lỗi cấp phát bộ nhớ hoặc stack overflow vẫn có thể không dự đoán được. Bởi vậy DST cần biết rõ phần nào đã được kiểm soát; nếu không, một test có thể khó phát lại hoặc bỏ qua đúng lớp lỗi đang cần tìm.

Các phương pháp bổ sung cho nhau: proof/model checking kiểm tra đặc tả trong giới hạn của nó; fault injection xem dịch vụ thật phản ứng với lỗi được chọn; DST khám phá và phát lại nhiều lịch trên code thật. Hãy nêu invariant trước, rồi chọn cách kiểm tra có khả năng làm lộ vi phạm. Với ví dụ leader, invariant có thể là: sau khi storage chấp nhận token 34, lệnh token thấp hơn không thể thay đổi số hàng.

## 11. Linearizability mô tả lịch sử giống như chỉ có một bản dữ liệu

Một service có **linearizability** nếu có thể xem mỗi lần đọc hoặc ghi xảy ra nguyên tử tại một thời điểm nằm giữa lúc request bắt đầu và lúc nó trả lời, đồng thời vẫn tôn trọng thứ tự thời gian quan sát được giữa những thao tác không chồng lấn.

Cuốn sách mở đầu bằng hai cách ứng xử với replication. Với **eventual consistency**, ứng dụng nhìn thấy replicas và phải tự xử lý kết quả cũ hoặc xung đột; việc cho phép người dùng sửa dữ liệu offline thường dẫn đến kiểu hội tụ này. Với cách tiếp cận **strong consistency**, hệ thống cố làm như chỉ có một node để ứng dụng không phải biết chi tiết replication. Cách đó đơn giản hơn cho người dùng, nhưng coordination làm tăng latency và một số lỗi mà eventual consistency chịu được có thể buộc hệ thống strong consistency từ chối thao tác hoặc gây outage. “Strong” vẫn là nhãn rộng; linearizability là một bảo đảm cụ thể hơn để kiểm tra.

### Đọc một lịch sử, không chỉ nhìn giá trị cuối

Figure 10-1 cho thấy hai người cùng xem kết quả một trận đấu. A đọc thấy đội mình thắng rồi báo cho B. Sau đó B bấm tải lại nhưng request đến một replica đang chậm, nên B vẫn thấy trận đấu đang diễn ra. Đây là vi phạm: thao tác đọc của A đã trả về trước khi thao tác của B bắt đầu, vậy B không thể đọc một trạng thái cũ hơn nếu chưa có lần ghi mới thay đổi kết quả.

Một thao tác thường được ký hiệu `Read(x) ⇒ v` nếu client đọc thanh ghi `x` và nhận `v`; `Write(x, v) ⇒ r` nếu client yêu cầu ghi `v` và nhận phản hồi `r`, chẳng hạn `OK` hoặc `Error`. Request có một khoảng từ lúc client gửi đến lúc nhận phản hồi. Vì network delay làm ta không biết chính xác database xử lý request lúc nào, điểm có hiệu lực của thao tác chỉ cần nằm đâu đó trong khoảng đó.

Figure 10-2 cho phép các lần đọc chồng lấn với một lần ghi trả về giá trị cũ hoặc mới. Chừng nào thao tác đọc và ghi còn chồng lấn, ta chưa biết phép ghi đã có hiệu lực tại thời điểm đọc hay chưa. Nhưng Figure 10-3 thêm một ràng buộc quan trọng: ngay khi một lần đọc đã trả về giá trị mới, mọi lần đọc bắt đầu sau đó — trên cùng client hay client khác — đều phải thấy giá trị mới hoặc một giá trị được ghi sau nó. Giá trị không thể “nhảy lùi” chỉ vì lần đọc sau chạm vào replica khác. Điều này vẫn đúng nếu người ghi chưa nhận phản hồi thành công; database có thể đã áp dụng lần ghi trước khi phản hồi đi hết network.

### Xếp các thao tác vào một thứ tự hợp lệ

Figure 10-4 minh họa cách kiểm tra một lịch sử. Ta ghi lúc từng thao tác bắt đầu, lúc nó trả lời và giá trị nó đọc hoặc ghi. Sau đó ta thử đặt một điểm có hiệu lực cho mỗi thao tác bên trong khoảng thời gian của nó. Các điểm ấy phải tạo thành một thứ tự tiến về phía trước; đồng thời, mỗi lần đọc phải trả về giá trị của lần ghi gần nhất trước nó trong thứ tự đó.

Request được gửi trước chưa chắc phải được database xử lý trước nếu hai thao tác chồng lấn. Trong hình, request đọc của B được gửi trước nhưng bị trễ trên network; database vẫn có thể xử lý các lần ghi của D và A trước lần đọc của B, vì các khoảng thời gian của chúng còn chồng lấn. Ngược lại, nếu một thao tác đã trả lời xong trước khi thao tác khác bắt đầu, thứ tự đó không được đảo.

Hình cũng dùng phép **compare-and-swap**: `CAS(x, v_old, v_new) ⇒ r` chỉ đổi `x` thành `v_new` nếu giá trị hiện tại vẫn bằng `v_old`; nếu không, nó để nguyên giá trị và trả lỗi. Ví dụ cuối của hình cho thấy B đọc được `2` sau khi A đã đọc `4`. Nếu không có lần ghi mới đưa giá trị về `2`, không thể đặt điểm đọc của B vào một lịch sử hợp lệ: B bắt đầu sau khi A đã thấy giá trị mới hơn, nhưng lại quan sát giá trị cũ. Kiểm tra một lịch sử đầy đủ theo cách này có thể tốn nhiều tính toán.

Vì vậy, linearizability không đòi mọi request được xử lý theo đúng thứ tự client gửi chúng. Nó đòi một thứ tự tuần tự có thể giải thích mọi kết quả, đặt từng thao tác trong khoảng gọi–trả lời và giữ thứ tự thực tế của các thao tác không chồng lấn.

### Race giữa hai kênh truyền độc lập

Figure 10-1 chỉ trở thành điều người dùng nhận ra vì A còn nói kết quả cho B qua một kênh khác với database. Hệ thống cũng thường có nhiều kênh cùng lúc: request HTTP ghi object vào storage, rồi một message trong queue báo cho worker bắt đầu xử lý object đó.

Figure 10-5 lần theo một video upload. Web server lưu video gốc vào file storage; video có thể nặng nhiều megabyte nên queue chỉ nhận một lệnh nhỏ thay vì cả file — message broker thường được thiết kế cho message nhỏ. Sau khi lần ghi hoàn tất, web server mới đưa lệnh đó vào queue. Transcoder nhận lệnh rồi đọc video từ storage. Nếu replication nội bộ của storage còn chậm, queue có thể giao lệnh trước khi bản video mới tới replica mà transcoder đọc. Worker khi đó đọc thấy file cũ hoặc chưa thấy file; bản đã chuyển mã có thể lệch vĩnh viễn với bản gốc. Một storage có linearizable read/write giữ được thứ tự quan sát cần thiết: khi lần ghi đã hoàn tất, lần đọc sau không được quay về phiên bản cũ.

Cùng race xuất hiện với push notification: notification nói “dữ liệu đã đổi”, ứng dụng mở ra fetch từ replica chưa bắt kịp và không thấy dữ liệu được thông báo. Linearizability là cách đơn giản để lý giải và ngăn việc đọc lùi này. Nếu hệ thống kiểm soát được kênh phụ, sách gợi ý các cách tương tự **read-your-writes**: chẳng hạn consumer đọc từ nơi chắc chắn đã nhận write, hoặc chờ phiên bản cần thiết xuất hiện. Cách đó tăng độ phức tạp và phải giữ đúng mối liên hệ giữa event với dữ liệu mà consumer cần đọc.

## 12. Linearizability khác serializability

Tên hai bảo đảm giống nhau, nhưng chúng bảo vệ các thuộc tính khác nhau:

| Bảo đảm | Xem xét thao tác nào? | Bảo toàn điều gì? |
| --- | --- | --- |
| Linearizability | Đọc và ghi trên một object theo thời gian quan sát được | Nếu thao tác này kết thúc trước khi thao tác kia bắt đầu, thao tác sau thấy trạng thái ít nhất mới bằng |
| Serializability | Transaction đọc và ghi nhiều object | Kết quả tương đương với việc chạy trọn từng transaction theo một thứ tự nào đó, không xen kẽ |

Một transaction serializable trong vài tình huống vẫn có thể đọc trạng thái cũ, miễn toàn bộ lịch sử transaction tương đương với một thứ tự tuần tự hợp lệ. Linearizability tập trung vào độ mới của từng thao tác; tự nó không bảo vệ bất biến trải trên nhiều hàng. Ngược lại, serializability không hứa mọi client lập tức thấy lần ghi đã hoàn tất trước khi request của họ bắt đầu.

Hệ thống cần cả hai thuộc tính có thể cần **strict serializability**, còn gọi là **strong one-copy serializability (strong-1SR)** trong sách: transaction hoạt động như thể chạy lần lượt, và thứ tự ấy cũng tôn trọng thứ tự trước-sau quan sát được bên ngoài. Sách dùng các hệ thống đơn node làm ví dụ thường linearizable; Spanner và FoundationDB làm ví dụ cho strict serializability. Sách cũng mô tả CockroachDB cung cấp serializability cùng một số bảo đảm về độ mới khi đọc, nhưng không strict serializability vì coordination giữa transaction sẽ tốn kém. Đây là ví dụ trong phạm vi phiên bản sách; khi chọn sản phẩm cụ thể cần kiểm tra contract hiện hành của sản phẩm đó.

Consistency và isolation cũng không phải một nút gạt duy nhất. Có thể ghép một isolation level yếu hơn với linearizability, hoặc một consistency model yếu hơn với serializability; hai lựa chọn thường tương đối độc lập. Vì vậy “strong consistency” chưa đủ chính xác: cần hỏi bảo đảm áp dụng cho thao tác nào, object nào và ranh giới thời gian nào.

Linearizability hữu ích khi quyết định phụ thuộc vào giá trị mới nhất: cấp một username hoặc email duy nhất, tạo file mà không trùng đường dẫn, giữ chỗ cuối cùng, không để số dư âm, hay không bán vượt tồn kho. Các quyết định này cần mọi node dựa trên cùng giá trị hiện hành. Bầu leader hoặc cấp lease cũng cần một phép cấp quyền có thứ tự rõ ràng để hai contender không cùng thắng. Một coordination service như ZooKeeper hoặc etcd thường dùng consensus để cung cấp các thao tác linearizable; bảo đảm đó chỉ quyết định trạng thái election của chính service. Nó không tự thu hồi request cũ mà leader đã gửi sang database hay object store. Xem thêm [Chọn owner, gia hạn lease và chặn writer cũ](/vi/notes/system-design/ownership-leases-election-and-fencing/) về ranh giới đó.

Đối với **hard uniqueness** — chẳng hạn username phải được một người duy nhất claim ngay cả khi hai request đến đồng thời — thao tác kiểm tra-và-ghi cần một điểm tuyến tính hóa. Có thể hình dung nó như `CAS(username, empty, user_id)`: chỉ một lời nhận được thành công, lời còn lại phải thất bại. Trong một hệ thống phân tán, đây là lý do một unique constraint kiểu quan hệ thường cần ngữ nghĩa linearizable trên các replica cùng cấp giá trị đó. Sách phân biệt nó với một số constraint như foreign key hoặc điều kiện trên thuộc tính; những constraint ấy có thể được thực thi mà không cần linearizability, tùy cách dữ liệu và phép kiểm tra được phân vùng.

Không phải invariant nào cũng cần coordination mạnh. Ví dụ, nếu hãng bay có thể xử lý ghế bị đặt trùng bằng cách chuyển khách sang chuyến khác và bồi thường, sản phẩm có thể chọn một thiết kế ít coordination hơn. Hãy chọn bảo đảm theo hậu quả của việc vi phạm invariant, thay vì theo mong muốn chung chung rằng hệ thống phải “an toàn”.

## 13. Có replication không đồng nghĩa có linearizability

Câu hỏi quan trọng không phải “database có replication không?” mà là: với đúng thao tác đang xét, node nào có quyền quyết định, node đọc có biết leader còn hợp lệ không, và protocol xử lý failover ra sao?

### Single-leader và consensus

Với **single-leader replication**, mọi lần đọc và ghi đi qua leader hiện tại có thể tạo lịch sử linearizable. Nhưng điều kiện “hiện tại” là phần khó: leader cũ có thể vẫn phục vụ request sau khi đã bị thay thế. Nếu replication bất đồng bộ rồi failover sang follower chưa có write đã commit, dữ liệu có thể lùi; đó vừa là mất durability vừa phá linearizability. Chia database thành các shard, mỗi shard có leader riêng, không tự phá linearizability cho từng object trong shard. Transaction xuyên shard là bài toán khác.

Một số **consensus algorithm** có thể hiểu là single-leader replication với election và failover tự động. Protocol được thiết kế để ngăn split brain và giữ storage an toàn hơn. Tuy vậy, dùng consensus không chứng minh mọi thao tác đều linearizable: nếu một node cho phép đọc mà không xác nhận nó vẫn là leader, lần đọc đó có thể lấy dữ liệu cũ ngay sau khi leader mới được bầu. Phải kiểm tra đường đọc/ghi cụ thể.

### Multi-leader và leaderless

**Multi-leader replication** thường không linearizable toàn cục: nhiều vùng nhận ghi song song, rồi truyền thay đổi bất đồng bộ. Hai lần ghi cùng dữ liệu có thể xung đột và cần được giải quyết sau.

Với **leaderless replication** kiểu Dynamo, điều kiện quorum `w + r > n` chỉ đảm bảo một lần đọc và một lần ghi có ít nhất một replica giao nhau theo phép đếm; nó không tự đảm bảo thứ tự thời gian thực. Figure 10-6 dùng `n = 3`, `w = 3`, `r = 2`, ban đầu `x = 0`. Khi write `x = 1` đang đi tới ba replica, A đọc quorum gồm một bản `1` và một bản `0`, rồi trả `1`. Bắt đầu đọc sau khi A đã trả lời, nhưng quorum khác của B vẫn thấy hai bản `0` và trả `0`. Dù `w + r > n`, B đã đọc lùi sau khi A quan sát giá trị mới: lịch sử không linearizable.

Có thể làm quorum Dynamo-style linearizable cho các lần đọc và ghi bằng cách buộc read repair hoàn tất đồng bộ trước khi trả lời, đồng thời trước mỗi write đọc trạng thái mới nhất của quorum và cấp timestamp lớn hơn timestamp đã thấy. Cách đó tăng độ trễ. Ví dụ sản phẩm trong sách chỉ đúng với semantics của phiên bản và cấu hình được mô tả: Riak không chờ read repair đồng bộ để tránh chi phí hiệu năng; Cassandra có chờ trong quorum read nhưng timestamp theo đồng hồ tường vẫn có thể sai thứ tự do clock skew. Một thao tác **CAS** linearizable không thể chỉ dựa vào cách này; CAS cần consensus để cùng quyết định một giá trị. Vì vậy, an toàn nhất là không suy ra linearizability chỉ từ quorum read/write hay công thức quorum.

## 14. Linearizability phải trả giá bằng coordination và availability

Nếu mọi replica phải thống nhất giá trị mới nhất, chúng cần phối hợp. Vì vậy latency phụ thuộc vào đường mạng và quorum cần thiết. Trong một vùng gần nhau, cái giá này có thể chấp nhận được; giữa các vùng xa nhau, mỗi request cần đọc/ghi linearizable có thể phải chờ coordinator hoặc leader ở vùng khác.

Consensus không phải lúc nào cũng là công cụ phù hợp. Nếu ứng dụng không cần mọi thao tác nhìn thấy một lịch sử mạnh như một bản sao duy nhất, nó có thể chọn consistency yếu hơn để tăng khả năng tiếp tục phục vụ hoặc giảm độ trễ. Multi-leader và leaderless replication thường nằm trong nhóm lựa chọn đó, nhưng cần chấp nhận việc đọc có thể stale hoặc ghi cần giải quyết xung đột. Logical clock giúp biểu diễn thứ tự nhân quả mà node đã quan sát, song tự nó không biến lịch sử phân tán thành linearizable. Hãy chọn mức phối hợp theo invariant của từng thao tác.

### Khi các vùng bị partition

Figure 10-7 đặt hai database ở hai region nối bằng đường replication. Khi kết nối liên vùng đứt, **multi-leader** vẫn cho mỗi region tiếp tục xử lý local; các write được xếp hàng và trao đổi khi mạng hồi phục, nhưng các bản dữ liệu có thể phân kỳ trong lúc đó. Với **single-leader**, mọi write và mọi read cần linearizability phải tới leader. Client chỉ nối được follower region không thể liên lạc leader thì không thể ghi; nó vẫn có thể đọc local nhưng phải chấp nhận dữ liệu stale, tức không linearizable. Nếu sản phẩm yêu cầu những thao tác đó luôn linearizable, phía không liên lạc được leader phải chờ hoặc báo lỗi — theo contract ấy, ứng dụng ở đó tạm thời unavailable.

### CAP nói gì — và không nói gì

Network partition là một kiểu lỗi mạng có thể xảy ra, không phải một lựa chọn mà ta bật/tắt. Khi mạng khỏe, hệ thống có thể vừa trả lời request vừa giữ linearizability. Khi partition tách các replica không thể thống nhất, hệ thống phải chọn cho từng request: chờ/báo lỗi để giữ linearizability, hay trả lời từ mỗi phía và chấp nhận kết quả không còn tuyến tính hóa được trên toàn cục.

Đây là ý hẹp của **CAP theorem**. “Consistency” trong định nghĩa này là linearizability, còn partition là loại lỗi đang được xét. **CP** là shorthand cho giữ tính nhất quán đã định nghĩa bằng cách từ chối hoặc trì hoãn một số request trong partition; **AP** cho phép phục vụ độc lập ở các phía nhưng không hứa linearizability. Partition tolerance không phải yếu tố thứ ba để chọn: nếu hệ thống có nhiều replica nối qua mạng thì lỗi phân vùng thuộc môi trường phải tính đến; chỉ một replica duy nhất mới loại được đường mạng giữa các replica, nhưng đồng thời không còn khả năng sẵn sàng khi node đó hỏng.

Vì vậy câu “chọn hai trong ba: consistency, availability, partition tolerance” gây hiểu nhầm. CAP không nói mọi replica của AP system luôn trả lời được theo nghĩa thông thường của từ availability; định nghĩa formal của availability trong định lý hẹp hơn. Nó chỉ xét linearizability và partition, không bao quát latency, node chết hay các consistency model yếu hơn. Một số thiết kế thực tế còn không khớp gọn vào nhãn CP/AP theo những định nghĩa này. Brewer nêu định lý CAP năm 2000, dù người thiết kế distributed database đã biết trade-off này từ thập niên 1970. Ý tưởng giúp mở rộng thiết kế từ shared storage sang các hệ thống shared-nothing, rồi ảnh hưởng đến làn sóng NoSQL giữa thập niên 2000. Sách cũng dẫn một khảo sát Google trong đó partition chiếm dưới 8% incident của tập dữ liệu được trích; đó là kết quả của khảo sát cụ thể, không phải tỉ lệ chung cho mọi hệ thống. CAP có giá trị lịch sử nhưng phạm vi quá hẹp để làm bảng thiết kế đầy đủ. **PACELC** thêm góc nhìn: nếu có partition (P), chọn giữa availability (A) và consistency (C); nếu không có partition (E), vẫn có thể đánh đổi latency (L) lấy consistency (C). Các nhãn đó cũng không thay thế việc xác định contract của từng thao tác.

### Đánh đổi hiệu năng không đồng nghĩa chịu lỗi

Linearizability và availability có thể được đặt vào cùng một trade-off khi mạng bị partition. Nhưng không phải mọi lần bỏ linearizability đều để chịu lỗi tốt hơn. Máy nhiều lõi cũng có thể không cho một core khác thấy ngay lần ghi vừa xong nếu chương trình không dùng memory barrier/fence: mỗi core có cache và store buffer riêng, còn cập nhật về main memory diễn ra bất đồng bộ. Đây là một lựa chọn hiệu năng và memory ordering bên trong máy, không phải partition tolerance; dùng CAP để giải thích memory model của CPU là lẫn hai bài toán.

Khi thiết kế database, hãy nói rõ invariant nào cần giữ, lần đọc nào được stale, và phía nào được phép tiếp tục trong partition. Catalog có thể dùng dữ liệu cũ để trả lời; giữ chỗ hàng, username duy nhất hay số dư tài khoản có thể cần chờ coordinator hoặc từ chối. Cùng một service có thể chọn cách xử lý khác nhau cho từng thao tác vì hậu quả của dữ liệu cũ khác nhau.

## 15. ID duy nhất, logical clock và consensus trả lời những câu hỏi khác nhau

Một bản ghi cần khóa để những bản ghi khác có thể tham chiếu tới nó. Nhưng chữ “ID” chỉ nói đây là tên của bản ghi; nó chưa nói ID đó phản ánh điều gì về lúc bản ghi được tạo. Bốn yêu cầu thường bị gộp làm một là: không trùng nhau, gần với thời gian trên lịch, tôn trọng quan hệ nhân quả, và tăng theo thứ tự của một lịch sử tuyến tính hóa. Chọn bộ sinh ID cần bắt đầu từ yêu cầu thật sự của ứng dụng.

### ID duy nhất chưa chắc có thứ tự hữu ích

Ở một database một node, bộ đếm autoincrement là lựa chọn đơn giản. Mỗi lần cấp ID tương đương một thao tác `fetch-and-add`: bộ đếm được tăng nguyên tử và giá trị được trả về. Vì mọi lời gọi đi qua cùng một điểm tuần tự hóa, hai thao tác không chồng lấn được xếp đúng thứ tự; nếu thao tác A hoàn tất trước khi B bắt đầu, ID của B lớn hơn ID của A. Hai yêu cầu đồng thời có thể được xếp theo một trong hai thứ tự, miễn là database chọn một điểm tuyến tính hóa hợp lệ.

Thứ tự này đôi khi hữu ích ngoài việc tạo khóa. Ví dụ, một ứng dụng chat có thể hiển thị tin nhắn theo ID tăng dần: câu hỏi của Aaliyah nhận ID trước, lời đáp của Bryce nhận ID sau. Hai tin nhắn được đăng đồng thời có thể nhận ID theo thứ tự bất kỳ; linearizability không đoán ai bấm gửi trước, mà đảm bảo kết quả khớp với thứ tự mà bộ sinh ID đã chấp nhận.

Bộ đếm trong RAM cần được lưu bền vững. Nếu node khởi động lại từ một giá trị cũ, nó có thể cấp lại ID đã tồn tại. Ghi và nhân bản trạng thái cho từng yêu cầu làm tăng chi phí; chỉ giữ một node lại tạo điểm lỗi đơn, thêm độ trễ vùng khi client ở xa, và có thể thành nút thắt khi lưu lượng ghi cao. Bộ đếm 32 bit cũng cạn nhanh hơn giới hạn 64 bit; chọn độ rộng không loại bỏ nhu cầu quản lý trạng thái sau crash.

Các cách phân tán ID giảm một phần chi phí coordination, nhưng đổi lại yếu đi về thứ tự:

- **Chia không gian ID theo shard:** mỗi node dùng một dải riêng, bit chỉ shard, hoặc chỉ số chẵn/lẻ. Các miền không giao nhau giúp tránh trùng trong phạm vi cấu hình đó và cho phép cấp ID tại chỗ. Nhưng ID 16 của shard này có thể được tạo sau ID 17 của shard khác; so sánh ID không cho biết sự kiện nào xảy ra trước.
- **Cấp trước từng block:** một bộ cấp trung tâm dành các khoảng, chẳng hạn 1–1.000 cho A và 1.001–2.000 cho B; mỗi node cấp ID trong block mà không gọi trung tâm cho từng bản ghi. Node có thể cấp ID 1.001 trước rồi cấp ID 17 sau, nên thứ tự toàn cục lại mất. Crash hoặc failover còn có thể để lại khoảng trống; khoảng trống thường an toàn hơn việc tái sử dụng ID.
- **UUID ngẫu nhiên:** UUID v4 có thể được tạo cục bộ mà không cần hỏi node khác và dùng 128 bit. Xác suất hai node chọn trùng cực thấp nhưng không phải bằng không; các ID cũng được xếp gần như ngẫu nhiên, không cho biết ID nào mới hơn.
- **Timestamp ghép với dữ liệu phân biệt node:** đặt thời gian vào các bit cao, rồi thêm shard, số thứ tự theo shard hoặc phần ngẫu nhiên. UUID v7, Snowflake và ULID là các ví dụ cùng họ ý tưởng. Chúng thường sắp xếp gần với thời gian vật lý, nhưng đồng hồ nhanh/chậm, bị chỉnh lùi hoặc nhảy thời gian có thể khiến ID không theo đúng thứ tự sự kiện. NTP giúp đồng hồ gần nhau chứ không biến nhiều máy thành một đồng hồ chính xác chung.

Vì vậy, “ID có thể sort được” không đồng nghĩa với “ID chứng minh thứ tự nhân quả” hay “ID tuyến tính hóa”. Tên gọi của một định dạng cũng không tự bảo đảm điều đó: cần xem cách nó xử lý clock lùi, nhiều node, shard và thời điểm cấp phát.

### Logical clock ghi thứ tự đã quan sát, không phải giờ trên lịch

Đồng hồ vật lý đo thời gian; logical clock là thuật toán đếm sự kiện. Timestamp logic không trả lời “mấy giờ rồi”, mà giúp so sánh sự kiện nào được biết là xảy ra trước. Một logical clock hữu ích thường cần timestamp gọn, duy nhất, so sánh được thành một thứ tự toàn phần và nhất quán với quan hệ nhân quả (*happens-before*).

Lamport clock biểu diễn timestamp bằng cặp `(counter, nodeID)`. Node tăng bộ đếm khi tạo sự kiện. Khi nhận timestamp từ node khác, nó đặt bộ đếm cục bộ thành ít nhất `max(local, received) + 1`; node ID dùng làm tiêu chí phụ khi hai bộ đếm bằng nhau. So sánh hai cặp theo thứ tự từ trái sang phải tạo ra một thứ tự toàn phần. Quan trọng nhất, nếu A xảy ra trước B vì B nhận thông điệp được tạo sau A, timestamp của A sẽ nhỏ hơn timestamp của B.

Chiều ngược lại không đúng: timestamp A nhỏ hơn timestamp B không chứng minh A đã gây ra B. Hai node có thể tạo sự kiện độc lập cùng lúc, chưa hề trao đổi thông tin; Lamport clock vẫn xếp chúng theo bộ đếm, rồi dùng node ID để phá hòa. Trong ví dụ chat, câu hỏi của Aaliyah và lời chào của Caleb là hai sự kiện đồng thời; phản hồi của Bryce đến sau khi nhận câu hỏi nên phải lớn hơn câu hỏi. Lamport clock giữ được ràng buộc nhân quả đó, nhưng không phát hiện mọi cặp đồng thời.

**Hybrid logical clock (HLC)** ghép phần gần với thời gian vật lý và bộ đếm logic. Khi node thấy timestamp lớn hơn từ node khác, nó đẩy giá trị cục bộ lên; mỗi timestamp mới cũng được tăng để đồng hồ không lùi ngay cả khi đồng hồ máy bị NTP chỉnh ngược. Vì có phần thời gian vật lý, HLC gần với thời gian trên lịch hơn Lamport clock và có thể dùng cho ID giao dịch MVCC sao cho snapshot giữ được thứ tự nhân quả. HLC vẫn phụ thuộc vào đồng hồ vật lý được đồng bộ tương đối tốt; nó không phải phép đo tuyệt đối về thời điểm thật. CockroachDB là một ví dụ sử dụng HLC.

Nếu cần nhận biết hai bản ghi có thể được tạo đồng thời, **vector clock** cung cấp thêm thông tin. Mỗi timestamp mang một bộ đếm cho từng node. Khi so sánh hai vector, nếu một vector không nhỏ hơn vector kia ở mọi thành phần mà cũng không lớn hơn ở mọi thành phần, hai sự kiện không nằm trước nhau theo quan hệ nhân quả đã ghi nhận: chúng có thể đồng thời. Cái giá là metadata có thể tăng theo số node. Lamport/HLC tạo thứ tự toàn phần gọn hơn nhưng có thể xếp tùy ý các sự kiện đồng thời; vector clock giữ được bằng chứng về concurrency với chi phí lớn hơn.

### Linearizable ID bảo vệ thứ tự xuyên qua những nơi chưa liên lạc

Lamport và HLC chỉ có thể dựa vào thông tin node đã thấy. Chúng không bảo đảm rằng ID của thao tác B lớn hơn ID của A chỉ vì request A hoàn tất trước khi request B bắt đầu, nếu hai node chưa trao đổi clock state. Đây chính là phần mạnh hơn mà một bộ sinh ID tuyến tính hóa cung cấp: nó sắp mọi lần cấp ID vào một lịch sử chung, kể cả khi các bên không tự truyền thông điệp cho nhau.

Hãy xét hai database: một nơi lưu quyền riêng tư của tài khoản, nơi kia lưu ảnh. Người dùng đổi tài khoản từ công khai sang riêng tư trên laptop, rồi dùng điện thoại tải ảnh lên. Database ảnh không đọc trạng thái tài khoản và chưa nhận timestamp mới; clock cục bộ của nó còn ở 11 nên gán ảnh ID 12, trong khi thay đổi quyền riêng tư ở database tài khoản mang ID 15. Một snapshot ở ID 13 nhìn thấy ảnh (12) nhưng chưa nhìn thấy thay đổi riêng tư (15), nên vẫn coi tài khoản là công khai và có thể cho người lạ xem ảnh. Đọc trạng thái tài khoản trước khi ghi có thể giảm race trong một luồng, nhưng ứng dụng phải làm đúng ở mọi đường đi; lưu timestamp ở một thiết bị cũng không giúp thiết bị khác nếu ngữ cảnh không được truyền qua. Một ID tuyến tính hóa chung buộc thao tác tải ảnh bắt đầu sau cập nhật quyền riêng tư nhận ID lớn hơn.

### Muốn ID tuyến tính hóa thì phải bảo vệ cả trạng thái lẫn tiến trình

Cách trực tiếp là một node cấp ID bằng bộ đếm nguyên tử, lưu bền vững giá trị, rồi nhân bản an toàn bằng replication một leader. Không thể chỉ tăng bộ đếm trong RAM rồi hy vọng replica tự bắt kịp: crash và failover phải không làm bộ đếm quay lùi. Để giảm ghi đĩa và replication cho từng ID, node có thể ghi bền vững và nhân bản một bản ghi dành riêng cả block, sau đó cấp ID của block theo thứ tự. Nếu node dừng giữa block, hệ thống có thể bỏ sót một số ID; không được cấp lại chúng.

Bộ cấp ID này khó chia shard hoặc đặt độc lập ở nhiều region mà vẫn giữ thứ tự tuyến tính hóa: mọi yêu cầu cần đi qua cùng nguồn authority, nên client xa phải trả thêm độ trễ liên vùng. Đổi lại, thao tác của nó rất đơn giản; một node có thể xử lý lưu lượng lớn nếu chỉ phải tăng một bộ đếm và phát giá trị đã được ghi nhận.

Một hướng khác là dùng đồng hồ có **khoảng bất định**. Thay vì trả về một thời điểm giả vờ chính xác, dịch vụ đồng hồ trả khoảng `[sớm nhất, muộn nhất]` chứa thời gian thật theo giả định của hệ thống. Nó chờ đến khi khoảng bất định của timestamp đã trôi qua mới trả kết quả. Nhờ vậy request kế tiếp bắt đầu sau khi request trước hoàn tất sẽ nhận giá trị lớn hơn mà không cần hỏi một node cấp ID ở region khác cho từng lần. Cách này cần phần cứng, phần mềm và mô hình sai số đồng hồ được vận hành chặt chẽ; nếu giả định về khoảng sai số sai, bảo đảm cũng mất. Spanner dùng timestamp oracle dựa trên kiểu đồng hồ này.

Logical clock hoặc ID lớn hơn vẫn chưa đủ để cấp lock hay giữ username duy nhất theo cách chịu lỗi. Nếu nhiều node cùng xin lock, chọn timestamp nhỏ nhất đòi hỏi mỗi node biết timestamp thấp nhất mà mọi node khác có thể đã tạo. Khi một node không trả lời vì crash hoặc partition, hệ thống không thể biết nó đã tạo timestamp thấp hơn hay chưa; chờ đủ thông tin có thể làm toàn cụm dừng lại. Muốn các node quyết định chung mà vẫn xử lý crash, ta cần consensus. Đây là lý do ID, thứ tự nhân quả và sự đồng thuận cần được thiết kế như những bảo đảm riêng.

| Nhu cầu | Cơ chế phù hợp | Bảo đảm cần tự kiểm tra |
| --- | --- | --- |
| Tạo khóa cục bộ, không cần gọi node khác | UUID hoặc không gian ID riêng theo shard | Va chạm có xác suất thấp hoặc tránh được trong cấu hình; không có thứ tự sự kiện toàn cục. |
| Sắp xếp gần theo thời gian trên lịch | Timestamp ID hoặc HLC | Đồng hồ lệch và bị chỉnh có thể làm thứ tự sai; timestamp không tự chứng minh nhân quả. |
| Giữ quan hệ A xảy ra trước B | Lamport clock hoặc HLC | A đứng trước B nếu quan hệ đó đã được truyền; chiều ngược lại không chứng minh quan hệ nhân quả. |
| Nhận biết hai sự kiện đồng thời | Vector clock | Cần mang metadata theo node và so sánh thứ tự bộ phận. |
| Cấp lock/giá trị chung chịu lỗi | Consensus; resource ngoài log còn cần fencing | Khi mất quorum, hệ thống có thể giữ safety bằng cách dừng tiến triển. |

## 16. Consensus biến quyết định cục bộ thành quyết định chung

Consensus không chỉ là các node “nói chuyện cho đến khi đồng ý”. Nó là cơ chế khiến nhiều node cùng chốt một giá trị được đề xuất, dù thông điệp có thể trễ hoặc mất và node có thể crash, khởi động lại hay tạm thời mất kết nối.

### Một bài toán chung đằng sau nhiều tình huống

Một database có thể chạy tuyến tính hóa nếu mọi thao tác đi qua một leader. Khi leader hỏng, hệ thống phải chọn leader mới mà không để hai node cùng nghĩ mình có quyền ghi. Cấp ID tuyến tính hóa cũng đơn giản trên một node nhưng cần cách tiếp tục an toàn sau crash. CAS giúp chọn ai lấy lock hoặc username; một hệ thống đặt chỗ có thể phải quyết định ai nhận chiếc ghế cuối cùng. Mỗi ví dụ nhìn khác nhau, nhưng câu hỏi chung là: nếu nhiều node cùng đề xuất, giá trị nào được cả hệ thống xem là đã quyết định?

Các thuật toán consensus nổi tiếng gồm Viewstamped Replication, Paxos, Raft và Zab. Chúng có ý tưởng chung nhưng không phải cùng một thuật toán. Phần lớn hệ thống thực tế trong phạm vi này dùng mô hình **non-Byzantine**: node có thể chậm, crash hoặc khởi động lại, thông điệp có thể bị trễ hay mất; node còn chạy được giả định là làm theo giao thức, không cố tình nói dối hoặc gửi hai thông điệp mâu thuẫn. Byzantine fault tolerance xử lý loại node vi phạm giao thức như vậy. Nhiều thuật toán BFT giả định số node Byzantine nhỏ hơn một phần ba; đây là một lớp vấn đề riêng, không phải điều các thuật toán Raft/Paxos thông thường tự động cung cấp.

### Bốn thuộc tính tách an toàn khỏi tiến triển

Một lần chạy consensus thường được mô tả bằng bốn thuộc tính:

- **Uniform agreement:** không có hai node nào quyết định hai giá trị khác nhau.
- **Integrity:** một node đã quyết định một giá trị thì không đổi sang giá trị khác.
- **Validity:** giá trị được quyết định phải là giá trị đã được một node đề xuất. Nếu không có quy tắc này, thuật toán có thể luôn quyết định một giá trị cố định như `null` mà không xét đề xuất.
- **Termination:** mọi node không crash cuối cùng đều quyết định một giá trị.

Agreement, integrity và validity là **safety**: không đưa ra quyết định sai hoặc mâu thuẫn. Termination là **liveness**: cuối cùng phải có tiến triển. Nếu muốn quyết định nhiều giá trị, hệ thống có thể chạy một phiên consensus riêng cho từng slot; ví dụ mỗi ghế trong rạp là một quyết định độc lập.

### FLP giới hạn điều ta có thể hứa về việc kết thúc

Nếu không cần chịu lỗi, một node “độc tài” có thể quyết định mọi thứ; khi node đó hỏng, hệ thống không quyết định được nữa. Khó khăn xuất hiện khi vừa muốn node khác tiếp tục sau crash, vừa muốn mọi node giữ cùng một kết quả.

Định lý FLP nói rằng trong mô hình bất đồng bộ thuần túy, một thuật toán tất định không thể đảm bảo **luôn kết thúc** nếu một node có thể crash. Mô hình bất đồng bộ không cho thuật toán biết thông điệp bị mất hay chỉ đang trễ mãi. Kết quả này không nói rằng consensus không thể xảy ra, cũng không nói hệ thống thực tế không dùng được consensus. Nó nói ta không thể bảo đảm termination trong mọi lịch chạy được mô hình cho phép.

Hệ thống thực tế tạo thêm giả định để cuối cùng tiến triển: dùng timeout để nghi ngờ node chậm, dựa vào partial synchrony khi mạng ổn định trở lại, hoặc dùng ngẫu nhiên để phá các lịch bất lợi. Timeout có thể nghi ngờ nhầm; khi ấy thuật toán vẫn phải bảo vệ safety và thử lại. Trong giai đoạn mạng bất ổn, consensus có thể chậm hoặc không chốt được giá trị mới.

Trong mô hình crash-fault với membership cố định, termination thường cần ít nhất một đa số node còn hoạt động và liên lạc được: cụm ba node cần hai, cụm năm node cần ba. Hai đa số trong cùng cấu hình luôn giao nhau; giao điểm là trực giác giúp quyết định mới không bỏ qua mọi node từng giữ trạng thái của quyết định cũ. Chỉ có giao điểm thôi chưa đủ: giao thức còn phải bảo toàn và truyền đúng trạng thái đã chấp nhận. Nếu mất đa số, hệ thống có thể tiếp tục giữ safety bằng cách từ chối quyết định mới, nhưng liveness dừng lại. Đó là hành vi có chủ đích: không đoán một kết quả chỉ để tiếp tục phục vụ.

## 17. CAS, shared log, fetch-and-add và commit có liên quan nhưng giới hạn khác nhau

Các bài toán dưới đây trông khác nhau, nhưng đều có thể quy về một câu hỏi: làm sao nhiều node biến các đề xuất riêng thành một giá trị hoặc một thứ tự chung, kể cả khi có node lỗi?

### Chọn một giá trị: CAS

Compare-and-set (**CAS**) kiểm tra giá trị hiện tại có bằng giá trị mong đợi không; nếu đúng, nó thay giá trị bằng giá trị mới như một thao tác nguyên tử. Giả sử một thanh ghi bắt đầu là `null`. Mỗi node muốn giữ lock thử CAS từ `null` sang tên mình. CAS thành công đầu tiên quyết định người thắng; các node còn lại thấy giá trị đã đổi nên không thể cùng nhận quyền từ trạng thái ban đầu.

Một CAS tuyến tính hóa và chịu lỗi tương đương với consensus cho một giá trị. Ngược lại, consensus có thể triển khai CAS: các node đề xuất giá trị mới cho cùng một lần kiểm tra, consensus quyết định một giá trị, rồi mỗi node cập nhật thanh ghi theo kết quả. Các lời gọi CAS có giá trị mong đợi khác nhau cần được xử lý như những quyết định riêng. Đây là lý do consensus hữu ích cho election, lock, lease và uniqueness: chúng đều cần chọn một đề xuất thắng.

### Ghi một thứ tự chung: shared log

Một log là chuỗi entry chỉ được nối thêm ở cuối. Trong **shared log**, nhiều node có thể yêu cầu thêm entry, nhưng mọi node cuối cùng đọc cùng các entry theo cùng thứ tự. Đây là dạng thực tế của total-order broadcast, còn gọi là atomic broadcast hoặc total-order multicast: gửi một giá trị qua giao thức, rồi khi giao thức giao nó, giá trị trở thành entry kế tiếp trong thứ tự chung.

Để shared log hoạt động như một đối tượng chung, nó cần các bảo đảm sau:

- **Eventual append:** nếu node yêu cầu thêm giá trị và không crash, giá trị đó cuối cùng xuất hiện trong log khi các giả định tiến triển của giao thức được thỏa mãn, thường là quorum còn hoạt động và liên lạc ổn định trở lại.
- **Reliable delivery:** nếu một node đã đọc entry, mọi node không crash cuối cùng cũng đọc được entry đó.
- **Append-only:** entry đã có không bị sửa; entry mới chỉ được nối vào cuối. Node đọc lại sau restart vẫn thấy cùng thứ tự.
- **Agreement:** nếu hai node cùng đọc tới entry `e`, phần log đứng trước `e` của chúng giống hệt nhau.
- **Validity:** giá trị xuất hiện trong entry phải từng được một node yêu cầu thêm.

Consensus có thể tạo log bằng cách quyết định từng vị trí: chạy một phiên cho mỗi slot; node đề xuất giá trị vào slot chưa được chốt; sau khi slot được quyết định và các slot trước nó đã có giá trị, mọi node nối entry đó vào cuối log. Nếu đề xuất của node không được chọn ở slot ấy, node có thể đề xuất lại ở slot sau. Ngược lại, nếu đã có total-order broadcast, giá trị đầu tiên được giao cho mọi node có thể là quyết định consensus.

Database replication là một ứng dụng trực tiếp. Mỗi entry là một lệnh ghi; mọi replica áp dụng cùng lệnh, cùng thứ tự, bằng logic xác định thì cùng đi tới một trạng thái. Đây là **state machine replication**. Event sourcing và stream processing cũng có thể dùng log chung làm lịch sử đầu vào. Nếu mỗi entry là transaction xác định được thực thi như stored procedure trên tất cả replica theo cùng thứ tự, thứ tự đó tạo ra một lịch thực thi serializable. Một leader duy nhất có thể ghi log đơn giản, nhưng nếu leader crash mà không có failover thì hệ thống ngừng giao entry mới và không đạt liveness.

Database phân shard có thể giữ một log riêng cho từng shard. Cách đó cho phép mỗi shard tiến triển độc lập, nhưng thứ tự giữa các log không tự tạo thành một snapshot nhất quán toàn cục; tham chiếu khóa ngoại hay transaction serializable qua nhiều shard cần thêm phối hợp. Có thể thực hiện transaction serializable bằng các stored procedure chạy trên nhiều node theo cùng thứ tự, nhưng chi phí phối hợp liên shard không biến mất chỉ vì từng shard có consensus riêng.

### Fetch-and-add chỉ đủ cho hai bên tranh quyết định

**Fetch-and-add** tăng nguyên tử một bộ đếm rồi trả về giá trị cũ; nhờ vậy các lần gọi lấy được số khác nhau. Nếu đã có CAS, có thể mô phỏng fetch-and-add bằng cách đọc counter, CAS từ giá trị đã đọc sang giá trị cộng một, rồi thử lại nếu CAS thất bại. Nếu đã có consensus, có thể xây dựng CAS rồi xây dựng fetch-and-add từ CAS.

Chiều ngược lại yếu hơn. Nếu nhiều node cùng gọi fetch-and-add trên counter ban đầu là `0`, một node nhận `0`, các node khác nhận số lớn hơn. Node nhận `0` có thể coi mình thắng, nhưng nếu nó crash trước khi báo cho những node còn lại, các node khác không biết giá trị nào đã được quyết định. Không thể chọn node tiếp theo thay thế: node đầu có thể chỉ đang chậm và vẫn có quyền công bố quyết định. Vì vậy fetch-and-add có **consensus number 2**: nó giải được bài toán cho hai proposer trong mô hình phù hợp, nhưng không giải được consensus với số proposer bất kỳ. CAS và shared log có thể giải cho số node tùy ý theo giả định quorum của giao thức.

### Atomic commit có một điều kiện hợp lệ riêng

**Atomic commitment** yêu cầu nhiều database hoặc shard cùng commit hoặc cùng abort một transaction phân tán. Consensus có thể quyết định bất kỳ giá trị nào đã được đề xuất; atomic commit phải tuân theo phiếu của các participant: commit chỉ hợp lệ nếu tất cả đều bỏ phiếu commit. Chỉ cần một nơi bỏ phiếu abort, hoặc hệ thống không thể xác nhận đủ phiếu trong thời hạn, quyết định phải là abort.

Một giao thức atomic commit cần **uniform agreement** (không nơi nào commit trong khi nơi khác abort), **integrity** (đã commit thì không đổi sang abort và ngược lại), **validity** (commit chỉ khi mọi nơi đồng ý), **nontriviality** (nếu mọi nơi đồng ý và liên lạc thành công thì không được abort mãi), và **termination** (mỗi participant còn hoạt động cuối cùng biết commit hay abort). Ba thuộc tính về quyết định gần với các thuộc tính consensus; validity và nontriviality thể hiện ràng buộc nghiệp vụ của transaction.

Two-phase commit (**2PC**) dùng coordinator thu phiếu rồi phát quyết định, nhưng coordinator có thể làm giao thức kẹt ở thời điểm bất lợi. Atomic commitment chịu lỗi có thể được xây trên consensus. Nếu có participant bỏ phiếu `abort`, mọi đề xuất phải là `abort`. Nếu tất cả đã bỏ phiếu `commit` nhưng một số phiếu bị trễ, các node có thể đề xuất khác nhau; consensus chọn một kết quả chung. Transaction chỉ được commit khi mọi participant đã bỏ phiếu yes, còn abort vẫn an toàn nếu giao thức không xác nhận đủ phiếu. Theo chiều ngược lại, mỗi node có thể thử transaction trên quorum để CAS một thanh ghi về giá trị đề xuất: CAS thành công thì vote commit, thất bại thì vote abort; commit quyết định giá trị, còn abort cho phép thử lại. Theo phép quy đổi trong sách, atomic commitment chịu lỗi và consensus tương đương ở mức bài toán. Khi áp dụng cho transaction, quy tắc “chỉ commit khi mọi participant đồng ý” vẫn là điều kiện hợp lệ bắt buộc.

| Cách nhìn | Quyết định chung cần tạo | Giới hạn đáng nhớ |
| --- | --- | --- |
| Single-value consensus / CAS | Chọn một giá trị thắng | Cần một CAS tuyến tính hóa và chịu lỗi để dùng như primitive consensus. |
| Shared log / total-order broadcast | Chọn thứ tự của nhiều giá trị | Mọi replica phải đọc cùng prefix theo cùng thứ tự; entry được áp dụng cần xác định. |
| Fetch-and-add | Cấp số tăng dần cho các proposer | Consensus number là 2; crash của người nhận số đầu có thể làm các node khác mắc kẹt. |
| Atomic commit | Chọn commit hoặc abort cho transaction phân tán | Commit chỉ hợp lệ khi tất cả participant bỏ phiếu commit. |

## 18. Bầu leader và coordination service phải bảo vệ cả log lẫn resource

### Epoch và hai lần bỏ phiếu bảo vệ shared log

Raft gọi epoch là **term**, Paxos dùng **ballot**, còn Viewstamped Replication dùng **view**. Mỗi epoch chỉ có tối đa một leader hợp lệ. Khi timeout khiến node nghi ngờ leader cũ, nó có thể khởi động election với epoch lớn hơn. Node nhận được epoch cao hơn phải ngừng chấp nhận authority cũ; nhờ vậy hai leader ở hai epoch khác nhau không thể cùng được quorum xem là hiện hành.

Election chưa đủ để leader ghi log. Thông thường có hai lần quorum vote: lần đầu chọn leader, lần sau xác nhận entry mà leader muốn nối vào log. Hai quorum phải giao nhau; do đó ít nhất một node tham gia cả election lẫn quyết định ghi và có thể mang thông tin về epoch hiện hành sang lượt vote tiếp theo. Cơ chế này khác 2PC: bất kỳ node nào có thể bắt đầu election và quorum trả lời là đủ; 2PC có coordinator và cần phiếu yes từ mọi participant mới commit.

Leader mới còn phải mang đủ trạng thái để không xóa entry đã được xác nhận. Raft kiểm tra log của candidate phải đủ mới theo quy tắc của protocol; Paxos khôi phục các giá trị đã được accept theo quy tắc ballot và quorum của nó. Chỉ nhìn log local của một candidate không cho biết entry nào đã commit. Entry mới được đề xuất nhưng chưa đủ quorum có thể còn kết quả chưa ngã ngũ; thuật toán quy định cách leader mới xử lý nó. Vì thế, giữ log append-only phụ thuộc cả vote, trạng thái được lưu bền vững và quy tắc khôi phục.

Timeout chỉ kích hoạt election; nó không chứng minh leader cũ đã chết. Nếu leader cũ quay lại với epoch thấp hơn, protocol từ chối proposal cũ trong replicated log. Nhưng request nó đã gửi ra object storage hay service khác vẫn có thể tới sau. Tài nguyên bên ngoài log phải tự kiểm tra fencing token hoặc conditional version. Với lần đọc cần linearizable, hệ thống cũng phải xác nhận leader còn đủ mới, thường qua quorum hoặc một cách kiểm tra authority mà protocol hỗ trợ.

Raft, Viewstamped Replication và Zab cung cấp shared log trực tiếp; Paxos mô tả consensus cho một giá trị, còn Multi-Paxos dùng các ballot liên tiếp để tạo log. Mỗi thuật toán xử lý khác nhau những entry chưa commit, việc thay membership và khôi phục log. Đổi membership cũng phải theo protocol reconfiguration; không thể thêm hoặc bỏ node tùy ý rồi vẫn dựa vào phép tính quorum cũ. Nếu nới điều kiện log phải mới để failover nhanh, như ví dụ unclean leader election trong Kafka mà sách nêu, phía mới có thể phục vụ sớm hơn nhưng nguy cơ mất entry đã xác nhận tăng lên. “Dùng Raft/Paxos” tự nó không chứng minh toàn bộ đường ghi, đọc và phục hồi an toàn.

### Consensus đổi tiến triển lấy chi phí phối hợp

Consensus là single-leader replication có cơ chế failover tự động và quy tắc giữ lại dữ liệu đã commit, nếu protocol và cách dùng nó đều đúng. Trong cụm crash-fault ba node thường chịu được một node mất; năm node thường chịu được hai. Nhưng không phải cứ thêm node là tăng throughput: mỗi lần ghi cần liên lạc với quorum, và replica chậm có thể nằm trên đường quyết định. Khi partition, chỉ nhóm có đa số mới tiếp tục; nhóm thiểu số phải chờ hoặc từ chối thao tác.

Timeout quá dài làm failover chậm; timeout quá ngắn gây bầu leader thừa khi mạng chỉ đang chậm. Một liên kết chập chờn có thể khiến leadership đổi qua đổi lại và tiêu tốn thời gian vào election. Pre-vote trong một số protocol giảm election không cần thiết; các biến thể leaderless như EPaxos chọn cách phối hợp khác, có đánh đổi riêng. Đặc biệt khi các region cách xa nhau, round trip tới quorum làm rõ giá của consistency mạnh. Cần chọn số node, vị trí và chính sách failover theo lỗi muốn chịu và thời gian đáp ứng cần giữ.

### Coordination service cung cấp primitive nhỏ dùng chung

ZooKeeper, etcd và Consul là ví dụ về coordination service. Chúng giữ lượng metadata nhỏ, thường có thể nằm trong bộ nhớ để đọc nhanh nhưng vẫn được ghi bền vững và replicate bằng consensus. Chúng không được thiết kế để lưu hàng nghìn sự kiện nghiệp vụ mỗi giây hay thay database đa dụng. Nếu có hàng nghìn shard hoặc worker, một nhóm điều phối nhỏ — thường ba hoặc năm node — cấp quyền và phân phối metadata cho chúng; không cần chạy consensus trên toàn bộ worker.

Các primitive này ghép nhiều tính năng:

- **Lock và lease:** thao tác atomic như CAS cho phép một trong nhiều client giữ quyền. Lease giải phóng quyền khi không được gia hạn, nhưng timeout không chứng minh client đã dừng.
- **Fencing:** số thứ tự tăng dần gắn với lần cấp quyền, chẳng hạn `zxid` hoặc `cversion` trong ZooKeeper hay revision trong etcd, giúp resource từ chối request thuộc thế hệ cũ. Resource nhận tác động vẫn phải kiểm tra số đó.
- **Session và failure detection:** client gửi heartbeat định kỳ. Nếu heartbeat vắng quá thời hạn, service coi session hết hiệu lực và có thể xóa ephemeral node hay lease. Đây là tín hiệu nghi ngờ để tiếp quản, không phải bằng chứng process đã chết.
- **Change notification:** watch báo khi key, membership hoặc config đổi để client không phải polling liên tục. Phát hiện lỗi và thông báo thay đổi không tự cần consensus; chúng hỗ trợ các primitive atomic/fencing vốn cần consensus.

### Dùng coordination cho cấu hình, chia việc và service discovery

Config có thể lưu dưới dạng key-value để process lấy lúc khởi động rồi watch thay đổi; process có thể nạp config mới hoặc khởi động lại theo chính sách. Phần quản lý config không nhất thiết cần consensus. Nếu hệ thống chưa có coordination service, polling file hay URL có thể đơn giản và ít phụ thuộc hơn.

Khi cần chọn một primary, giao worker, gán shard hoặc chuyển shard sau khi node gia nhập/rời cụm, primitive atomic, ephemeral membership và notification có thể phối hợp việc đó. Các công cụ như Curator xây recipe trên ZooKeeper để tránh tự viết lại các bước giao thức, nhưng thư viện cấp cao không loại bỏ yêu cầu kiểm tra semantics, timeout và fencing tại nơi tác động.

Service discovery thường ưu tiên endpoint mới đủ nhanh và khả năng trả lời hơn là linearizable read cho từng request. Client có thể cache registry, thử endpoint khác nếu lỗi, cập nhật cache và refresh theo TTL; DNS cũng dùng nhiều tầng cache. Observer nhận log nhưng không bỏ phiếu có thể tăng throughput đọc và vẫn phục vụ khi partition, đổi lại dữ liệu có thể cũ. Chỉ chọn observer/cache khi ứng dụng chấp nhận freshness đó; metadata xác định quyền ghi cần đường đọc mạnh hơn.

## 19. Theo một lần pause từ nghi ngờ đến lần ghi an toàn

Giả sử kho hàng chỉ còn đúng một món. A giữ lease và token 33. A kiểm tra lease rồi bị pause. Hệ thống không nhận heartbeat; sau timeout, nó cấp token 34 cho B. B ghi rằng món hàng đã được giữ cho khách C. Khi A chạy lại, nó gửi lệnh giữ hàng với token 33.

Nếu storage tin rằng “A từng là leader”, cả hai lệnh có thể thành công. Nếu storage so token với số lớn nhất nó đã thấy, nó từ chối lệnh 33. Bây giờ đổi một điều kiện: storage không lưu token mà chỉ kiểm tra lease hết hạn bằng đồng hồ cục bộ. Clock skew, process pause và request bị trễ vẫn có thể làm A vượt qua một bước kiểm tra không còn hợp lệ; chỉ có lease là chưa đủ.

Timeout cho các node bắt đầu tiếp quản, nhưng không chứng minh A đã chết. Consensus giúp các node đồng thuận về epoch hoặc leader trong phạm vi giao thức. Fencing khiến đích ghi từ chối hành động cũ. Ba cơ chế trả lời ba câu hỏi khác nhau: “Ta có nên nghi ngờ lỗi không?”, “Ai có quyền trong epoch này?” và “Storage có nên chấp nhận request cụ thể này không?”.

## 20. Tự kiểm tra: suy ra hệ thống có thể hứa điều gì

**1. Payment nhận request thu tiền nhưng client hết timeout. Ta kết luận thao tác thất bại được không?**  
Không. Request có thể chưa tới, vẫn đang xử lý, đã commit nhưng mất phản hồi, hoặc process dừng trước commit. Client cần truy vấn được trạng thái hoặc retry theo cách idempotent.

**2. Hai máy ghi timestamp sự kiện là 12:00:00.010 và 12:00:00.008. Ta kết luận sự kiện thứ hai xảy ra trước được không?**  
Không. Đồng hồ có thể lệch; độ phân giải không bảo đảm độ chính xác, và timestamp wall clock không chứng minh quan hệ nhân quả.

**3. Lease hết hạn có chứng minh node cũ đã dừng không?**  
Không. Node có thể đã pause rồi chạy lại. Resource cần kiểm tra fencing token hoặc áp dụng cơ chế bảo vệ tương đương.

**4. Một request bắt đầu trước request khác nhưng trả lời sau. Linearizability có quy định request nào được xử lý trước không?**  
Không nhất thiết. Nếu hai thao tác chồng lấn, chúng có thể được xếp theo bất kỳ thứ tự hợp lệ nào trong khoảng từ lúc bắt đầu đến lúc kết thúc; thao tác không chồng lấn phải tôn trọng thứ tự quan sát được.

**5. Transaction serializable có tự động linearizable không?**  
Không. Serializability sắp transaction thành một lịch thực thi tương đương; linearizability còn bảo toàn quan hệ thời gian thực giữa thao tác đã hoàn tất và thao tác bắt đầu sau nó.

**6. Quorum read/write luôn linearizable nếu w + r > n phải không?**  
Không. Kết quả còn phụ thuộc giao thức, read repair, thứ tự timestamp, leader và các thao tác đồng thời. Phương trình quorum không chứng minh mọi lịch sử đều hợp lệ.

**7. Hai vùng mất kết nối nhưng cả hai vẫn nhận ghi. Hệ thống có thể đồng thời giữ một thứ tự linearizable toàn cục không?**  
Không thể để hai phía tự nhận ghi mà vẫn tuyên bố chúng cùng quan sát một thứ tự duy nhất. Thiết kế phải chặn hoặc từ chối request ở một phía, hoặc chấp nhận xung đột với bảo đảm yếu hơn.

**8. Lamport timestamp 21 luôn chứng minh sự kiện xảy ra sau timestamp 20 phải không?**  
Nó tạo một thứ tự tổng theo thuật toán và bảo toàn quan hệ happens-before. Nếu hai sự kiện chưa từng trao đổi thông tin, thứ tự của chúng có thể chỉ là tie-break tùy ý; đó không phải thời gian vật lý và không chứng minh quan hệ nhân quả.

**9. Consensus mất đa số thì nên làm gì?**  
Hệ thống có thể dừng tiến triển để giữ agreement và integrity. Nó không được để mỗi nhóm thiểu số tự quyết rồi vẫn tuyên bố safety.

**10. Dùng Raft có bảo đảm mọi lần đọc đều trả dữ liệu mới nhất không?**  
Không nhất thiết. Đường đọc phải xác minh leader hoặc quorum theo bảo đảm cần có; đọc trực tiếp từ follower cục bộ có thể trả dữ liệu cũ.

**11. Vì sao 2PC và consensus là giao thức khác nhau dù cả hai đều có bỏ phiếu?**  
2PC cần mọi participant bỏ phiếu commit trước khi commit và có thể bị kẹt khi coordinator hỏng. Consensus ra quyết định qua quorum theo mô hình lỗi và các thuộc tính agreement, integrity, validity, termination của nó.

**12. Đổi một điều kiện trong ví dụ kho hàng: storage không kiểm tra token, còn A kiểm tra lease ngay trước khi gửi lệnh ghi. Điều gì vẫn có thể xảy ra?**  
A có thể pause ngay sau bước kiểm tra, lease hết hạn, B nhận token mới rồi ghi trước, trong khi request cũ của A bị trễ trên mạng. Kiểm tra trước lúc gửi không bảo vệ được nơi thao tác tạo hiệu lực. Storage phải từ chối token cũ hoặc giao thức cần một bảo đảm mạnh tương đương.

**13. API có p99 dưới 100 ms có nghĩa mọi request chắc chắn hoàn tất trong 100 ms không?**  
Không. p99 mô tả phân bố đã quan sát; 1% request chậm hơn và không có cận trên cứng. Hệ thống thời gian thực cứng cần biết giới hạn của toàn bộ đường thực thi.

**14. Ba trong năm node liên lạc được. Quorum có chứng minh hai node còn lại đã chết không?**  
Không. Ba phiếu tạo thành đa số nghiêm ngặt trong một membership cố định và có thể trao quyền theo giao thức; hai node kia có thể vẫn sống nhưng bị cô lập, nên phải ngừng hành động cần đa số.

**15. Lock service đã cấp token 34. Mọi resource tự biết token 33 đã hết hiệu lực chưa?**  
Không. Mỗi resource phải quan sát và cài token mới một cách nguyên tử, hoặc tham gia một giao thức bàn giao tương đương. Token không tự truyền qua các service và không thể thu hồi request đã nằm trên đường truyền.

**16. Đưa fencing token vào timestamp LWW có giải quyết mọi xung đột không?**  
Không. Token giúp phiên bản thuộc thế hệ mới thắng phiên bản mang token cũ trong LWW nếu mọi đường ghi và replica tuân theo quy tắc đó. LWW vẫn có thể loại bỏ hai cập nhật hợp lệ nhưng đồng thời.

**17. Mọi backend service có cần Byzantine fault tolerance vì web client có thể gửi request độc hại không?**  
Không. Hãy xem input từ client là không đáng tin và bảo vệ bằng xác thực, phân quyền, kiểm tra dữ liệu, làm sạch input, giới hạn tài nguyên và kết nối an toàn. BFT mô tả giả định về các participant của giao thức; nó không phải tên khác của việc kiểm tra input.

**18. Bốn replica chạy cùng một binary có dùng BFT để chịu được cùng một bug trong binary đó không?**  
Không. Bug tương quan có thể làm nhiều hoặc mọi replica hỏng giống nhau và vượt quá giới hạn lỗi của thuật toán. Triển khai độc lập, review, kiểm thử và bảo mật vẫn quan trọng.

**19. Quorum dựa vào trạng thái bền vững. Điều gì xảy ra nếu node khởi động lại nhưng quên phiếu nó đã lưu?**  
Giả định crash-recovery đã bị vi phạm; các participant có thể dựa vào những lịch sử không tương thích. Giao thức cần độ bền lưu trữ đã quy định hoặc cách phát hiện, cô lập và phục hồi node bị mất trạng thái.

**20. Model checker đã duyệt mọi trạng thái trong mô hình hữu hạn. Điều đó chứng minh chương trình production đúng không?**  
Không. Kết quả chỉ áp dụng cho mô hình và giới hạn đã kiểm tra; mô hình có thể thiếu một trường hợp hoặc khác với binary thực tế.

**21. Jepsen và deterministic simulation testing (DST) có làm cùng một việc không?**  
Không. Fault injection như Jepsen tạo lỗi trên hệ thống đang chạy, thường ở mức hạt lớn hơn. DST điều khiển lịch network, clock và I/O ở mức chi tiết để khám phá rồi phát lại đúng một lần chạy, nhưng cần kiểm soát nhiều nguồn bất định hơn.

**22. Vì sao mô phỏng xác định có thể chạy nhanh hơn thời gian thực?**  
Simulator có thể đưa đồng hồ vượt qua deadline hoặc timeout và đổi thứ tự message mà không chờ độ trễ thực tương ứng. Nhờ vậy, trong cùng thời gian chạy có thể khám phá nhiều lịch thực thi hơn.

**23. Dùng model checker rồi có cần kiểm thử code production không?**  
Có. Model checker kiểm tra đặc tả; code có thể hiện thực sai đặc tả hoặc gặp hành vi nằm ngoài mô hình. Fault injection và DST đưa implementation qua các điều kiện khác nhau.

**24. DST ở tầng ứng dụng, runtime và máy khác nhau thế nào?**  
Chúng điều khiển bất định ở các ranh giới khác nhau: primitive/event loop của ứng dụng, async runtime, hoặc toàn bộ tầng system call/clock/network qua hypervisor. Tầng thấp hơn có thể bao quát nhiều hành vi hơn nhưng thường khó thiết kế và triển khai hơn.

**25. Simulator xác định có đảm bảo mọi lần chạy hoàn toàn xác định không?**  
Không, nếu còn nguồn nằm ngoài simulator như thứ tự duyệt hash map hoặc lỗi cấp phát bộ nhớ. Cần nhận diện và kiểm soát các nguồn bất định còn lại.

## Đọc tiếp

- [Quyền sở hữu dữ liệu và database dùng chung](/vi/notes/system-design/service-data-ownership-and-shared-databases/) — phân biệt nguồn dữ liệu có thẩm quyền với bản sao dùng để đọc.
- [Saga, bù trừ và bất biến nghiệp vụ](/vi/notes/system-design/sagas-compensation-and-business-invariants/) — xử lý quy trình đi qua nhiều giao dịch cục bộ.

## Tài liệu tham khảo

- Martin Kleppmann, *Designing Data-Intensive Applications*, tái bản lần thứ hai, Chương 9, “The Trouble with Distributed Systems”, trang PDF vật lý 369–424.
- Martin Kleppmann, *Designing Data-Intensive Applications*, tái bản lần thứ hai, Chương 10, “Consistency and Consensus”, trang PDF vật lý 425–474.
- Sam Newman, *Building Microservices*, Chương 11, “CAP Theorem”, PDF vật lý pp.252–256: partition giữa datacenter, trade-off theo loại thao tác và giới hạn của nhãn AP/CP ở cấp toàn hệ thống; Figure 11-8 dùng inventory hai datacenter để minh họa partition, còn p254 giải thích chi phí coordination/khóa.

Bài này tập trung vào bất định từ mạng, đồng hồ và process pause; linearizability, mô hình lỗi, safety/liveness, logical clock và consensus. Raft/Paxos cùng các thuật toán replication được giải thích ở mức khái niệm; đây không phải tài liệu thay cho đặc tả hay kiểm chứng một bản cài đặt cụ thể.

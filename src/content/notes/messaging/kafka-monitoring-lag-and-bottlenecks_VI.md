---
title: "Monitoring Kafka: lag, tải và điểm nghẽn"
category: "Messaging"
tags: ["kafka", "monitoring", "consumer-lag", "metrics", "slo", "performance"]
description: "Đọc dấu hiệu từ broker, client, hệ điều hành và ứng dụng; phân biệt lag theo số record với độ mới của dữ liệu, rồi lần theo điểm nghẽn."
updated: 2026-11-26
translationKey: "messaging/kafka-monitoring-lag-and-bottlenecks"
draft: false
---

Consumer của dịch vụ thanh toán bắt đầu chậm lại. Dashboard broker vẫn xanh, CPU còn thấp, nhưng số đơn chưa xử lý tăng mỗi phút. Nếu chỉ nhìn một con số, ta có thể thêm broker dù broker không thiếu sức, hoặc tăng consumer dù toàn bộ partition đã có người đọc.

Monitoring có ích khi nối được ba việc: **người dùng đang gặp điều gì, tín hiệu nào chỉ ra nơi có vấn đề, và phép đo tiếp theo nào phân biệt được các nguyên nhân**. Chương này đi từ SLO tới metric, từ broker tới client, rồi dùng lag để tìm đúng ranh giới nghẽn.

## 1. Bắt đầu từ điều người dùng cần

Người dùng Kafka không mua một biểu đồ CPU. Họ cần ghi sự kiện trước thời hạn, đọc được sự kiện để xử lý, và nhận dữ liệu đủ mới, đủ chính xác cho nghiệp vụ của mình. Một broker có thể hoạt động mà consumer bị đứng; topic vẫn nhận record nhưng dashboard kinh doanh đã cũ.

Vì vậy, trước khi chọn metric, hãy hỏi: dịch vụ cam kết điều gì cho client, sự cố nào cần đánh thức người vận hành, và cần giữ dữ liệu bao lâu để tìm nguyên nhân? Câu trả lời quyết định cách thu thập, độ chi tiết và thời gian lưu metric.

Monitoring không thay cho thiết kế đúng. Nó cho ta biết hệ thống đang cư xử ra sao và thu hẹp nguyên nhân khi có khác biệt giữa điều mong đợi với thực tế.

Không có một danh sách metric phù hợp với mọi cluster. Cần đo gì còn phụ thuộc mục tiêu của dịch vụ, người sẽ đọc tín hiệu, công cụ sẵn có và ngân sách để vận hành hệ thống monitoring. Chọn quá ít thì khó tìm nguyên nhân; thu thập mọi thứ liên tục thì tốn tài nguyên mà chưa chắc giúp ra quyết định tốt hơn.

Danh sách metric còn thay đổi theo phiên bản và không thể liệt kê hết trong một chương; một số chỉ hữu ích khi điều tra sâu bên trong Kafka. Hãy xem sách như bản đồ để chọn câu hỏi cần đo, rồi tra metric đúng với phiên bản đang chạy.

## 2. Metric là phép đo có phạm vi, không phải toàn bộ sự thật

Một metric luôn trả lời một câu hỏi có giới hạn. <code>BytesInPerSec</code> nói về tốc độ byte broker nhận; nó không nói payload có đúng nghiệp vụ hay consumer đã xử lý xong. <code>records-lag-max</code> mô tả độ lệch record theo cách client Kafka tính; nó không tự cho biết bản ghi cũ nhất đã chờ bao lâu.

Khi đọc một biểu đồ, hãy ghi rõ: ai phát metric, đối tượng nào được đếm, đơn vị là gì, cửa sổ thời gian nào, và metric cập nhật khi nào. Nếu thiếu một trong các điều đó, hai biểu đồ trông giống nhau có thể đang đo hai thứ khác nhau.

## 3. Dữ liệu monitoring đến từ năm nơi

| Nguồn | Ví dụ | Câu hỏi trả lời tốt |
|---|---|---|
| Metrics của ứng dụng Kafka | Broker metric qua JMX hoặc reporter | Kafka đang xử lý request ra sao? |
| Log | Broker log, audit, sự kiện lỗi | Sự kiện cụ thể nào xảy ra trước khi lỗi xuất hiện? |
| Hạ tầng | Disk, network, load balancer, VM | Tài nguyên trong đường đi có bất thường không? |
| Synthetic client | Producer/consumer kiểm tra độc lập | Người dùng bên ngoài có thật sự ghi và đọc được không? |
| Client metrics | Thời gian xử lý, lỗi nghiệp vụ, queue nội bộ | Ứng dụng đã làm gì sau khi nhận record? |

Trong Bảng 13-1, sách gọi dòng đầu là *Application metrics*: đó là metric Kafka expose qua JMX, không phải chỉ số nghiệp vụ do ứng dụng consumer tự tính. *Client metrics* là một nhóm riêng do Kafka client cung cấp; muốn biết ứng dụng đã xử lý record ra sao, ta vẫn cần tự instrument phần ứng dụng.

Broker metric có độ chi tiết cao nhưng chủ yếu kể góc nhìn của broker. Chẳng hạn, broker có thể báo mọi thứ bình thường trong lúc client bên ngoài không tới được do lỗi mạng; một synthetic client nằm ngoài đường mạng đó có thể phát hiện vấn đề bằng lần ghi và đọc thử. Metric client và ứng dụng vì vậy thường gần trải nghiệm thật hơn. Một hệ thống đầy đủ dùng các nguồn này bổ sung cho nhau, không coi một nguồn là chân lý duy nhất.

## 4. Tách metric để báo động, điều tra và lập kế hoạch

Metric dùng để **báo động** cần chỉ ra vấn đề đang ảnh hưởng người dùng và đòi hành động ngay. Chúng thường bám vào mục tiêu dịch vụ và cửa sổ gần hiện tại. Metric dùng để **điều tra** có thể mang tính nội bộ, chi tiết và chủ quan hơn; ta có thể bật hoặc truy vấn chúng khi cần thay vì liên tục đưa mọi chiều dữ liệu vào luồng alert.

Metric dùng để **điều tra** cần chi tiết hơn: request nào chậm, broker nào là outlier, partition nào lệch, lần rebalance nào trùng thời điểm. Có thể giữ nhiều ngày hoặc vài tuần, nhưng không nhất thiết phải đẩy mọi nhãn chi tiết lên dashboard cảnh báo.

Metric **lịch sử** giúp lập kế hoạch dung lượng qua nhiều tháng hoặc năm: bytes vào/ra, disk growth, network, số broker, partition và thay đổi cấu hình. Hãy lưu cả bối cảnh, như ngày thêm broker hoặc đổi replication factor, nếu không xu hướng sẽ khó giải thích.

## 5. Máy tự động cần chi tiết; người vận hành cần tín hiệu có thứ bậc

Một chương trình xử lý có thể đọc hàng nghìn metric nhỏ để chọn hành động. Người trực sự cố lại dễ bị quá tải nếu mọi metric đều tạo một alert ngang mức. Quá nhiều cảnh báo sai làm người ta ngừng tin cảnh báo đúng.

Hãy tạo vài tín hiệu cấp dịch vụ để quyết định có cần hành động ngay, rồi giữ metric chi tiết làm công cụ drill-down. Nhiều metric theo topic, partition, client ID hoặc broker hữu ích khi điều tra, nhưng nếu tất cả đều thành time series được thu thập vô hạn, chi phí lưu trữ và cardinality tăng nhanh.

Thiết kế nhãn theo mục đích: alert thường cần nhóm ổn định; điều tra có thể bật chiều chi tiết theo yêu cầu hoặc giữ ở một kho phù hợp. Ngưỡng alert cũng cần được xem lại khi tải, SLO hoặc phiên bản dịch vụ thay đổi; nếu không, ngưỡng cũ dễ tạo cảnh báo giả hoặc bỏ sót sự cố mới.

Hãy nghĩ tới đèn báo động cơ trên xe: người lái cần biết có vấn đề và mức khẩn cấp, còn thợ máy cần nhiều phép đo để tìm đúng bộ phận. Dashboard trực cho người vận hành nên đưa ra tín hiệu ưu tiên và hành động rõ; công cụ điều tra có thể mở rộng xuống metric chi tiết.

## 6. Kiểm tra health độc lập với việc metric còn được gửi

Broker không phát metric có thể vì broker chết, agent chết, mạng monitoring hỏng hoặc exporter bị lỗi. Nếu chỉ cảnh báo khi metric vượt ngưỡng, một hệ thống im lặng có thể trông giống như hệ thống hoàn toàn bình thường.

Theo dõi sự sống của process và khả năng tạo request thật. Có thể kiểm tra port hoặc health endpoint, nhưng một kết nối TCP thành công chưa chứng minh produce/consume hoạt động. Gắn cảnh báo “không có mẫu mới” với kiểm tra độc lập để phân biệt broker lỗi và đường thu thập lỗi.

Health check nên phản ánh mức cần thiết cho vai trò của instance. Một broker có thể đang sống nhưng controller, metadata hoặc storage gặp vấn đề; health của process không thay cho health của dịch vụ.

## 7. Phân biệt SLI, SLO, SLA và OLA
- **SLI** là phép đo một khía cạnh dịch vụ mà client cảm nhận, ví dụ tỷ lệ request hợp lệ nhận phản hồi trong giới hạn thời gian.
- **SLO** đặt mục tiêu cho SLI trong một khoảng đo, chẳng hạn 99,9% request nhận byte đầu tiên trong giới hạn đã cam kết trong 7 ngày.
- **SLA** là cam kết với client, thường gồm SLO, cách đo/báo cáo, hỗ trợ và hậu quả khi vi phạm.
- **OLA** là thỏa thuận vận hành giữa các nhóm nội bộ hoặc nhà cung cấp hỗ trợ cùng góp phần thực hiện SLA.

OLA ít được nhắc tới hơn, nhưng giúp các trách nhiệm nội bộ cần cho dịch vụ được tính vào công việc hằng ngày. Nhóm vận hành Kafka thường không ký SLA trực tiếp với người dùng cuối; điều đó không ngăn nhóm đặt và công bố SLO để mọi người hiểu Kafka sẽ phục vụ ra sao. Gọi một SLO nội bộ là SLA dễ tạo kỳ vọng sai, nên hãy nói rõ ai là bên cam kết và ai chịu trách nhiệm cho từng phần.

Một cách xây SLI là lấy **số sự kiện tốt chia cho tổng số sự kiện** trong cửa sổ đã chọn. Ví dụ của sách tính response HTTP 2xx, 3xx và 4xx là phản hồi thành công; mục tiêu minh họa là ít nhất 99% response thuộc các nhóm đó trong 7 ngày. Đây là ví dụ phụ thuộc định nghĩa của dịch vụ: mã 4xx có thể là kết quả hợp lệ với một API nhưng cũng có thể biểu thị lỗi đối với một lời hứa khác.

Sách cũng gọi ngưỡng dịch vụ đặt cho SLI là *service-level threshold* (SLT) khi mô tả cách đo mục tiêu. Dù dùng cách gọi nào, cần nêu rõ sự kiện nào được tính là tốt, mẫu số gồm những request nào, ngưỡng và cửa sổ đo. Hãy ghi đủ phép đo, ngưỡng, cửa sổ thời gian, nguồn dữ liệu và người chịu trách nhiệm.

## 8. SLI nên bám sát trải nghiệm client
Một SLI tốt cho biết người dùng điển hình có nhận được dịch vụ như mong đợi hay không. Vì trải nghiệm đó xảy ra bên ngoài broker, sách khuyên nên đo từ một nguồn ngoài Kafka: metric hạ tầng có ích, synthetic client kiểm tra được đường đi thật, còn metric phía client thường gần trải nghiệm người dùng nhất. Broker metric vẫn quan trọng để chẩn đoán, nhưng không thể một mình chứng minh client đang hài lòng.

Bảng 13-2 nhóm các câu hỏi thường dùng cho SLI:

| Loại SLI | Câu hỏi cần trả lời |
|---|---|
| Khả dụng | Client có gửi request và nhận được response không? |
| Độ trễ | Response trở về nhanh tới mức nào? |
| Chất lượng | Response có chứa kết quả đúng theo hợp đồng không? |
| Bảo mật | Request và response có được bảo vệ, phân quyền hoặc mã hóa phù hợp không? |
| Thông lượng | Client có nhận đủ dữ liệu với tốc độ cần thiết không? |

Người dùng có thể quan tâm dữ liệu đúng và mới đến đâu. Nếu nhóm Kafka không kiểm soát producer, consumer, database hay bước xử lý downstream tạo ra những bảo đảm đó, đừng nhận một SLO mà nhóm không thể thực hiện. Hãy nối người dùng với nhóm sở hữu phần dữ liệu hoặc thống nhất một SLO chung có ranh giới rõ.

SLI thường dễ giải thích hơn khi đếm sự kiện đạt ngưỡng, chẳng hạn số request trả lời trong 100 ms chia cho tổng request. Một percentile như p99 mô tả vị trí trong phân phối nhưng tự nó không nói giá trị nào là tốt. Histogram vẫn hữu ích để nhìn phân phối và chọn ngưỡng hợp lý trước khi biến nó thành SLI.

## 9. Dùng SLO để ưu tiên alert, không chờ tới ngày vi phạm
SLO nên định hướng cảnh báo chính vì chúng mô tả điều khách hàng trải nghiệm; metric nội bộ giúp tìm nguyên nhân. Tuy vậy, SLO thường đo trên cửa sổ dài như một tuần. Nếu đợi tới khi cửa sổ đó vi phạm rồi mới báo, đội có thể biết quá muộn. Hãy theo dõi tốc độ tiêu hao error budget (burn rate) để nhận ra vấn đề đang tiến nhanh về phía vi phạm.

Ví dụ của sách: cluster nhận một triệu request mỗi tuần, và SLO yêu cầu 99,9% request gửi byte đầu tiên trong 10 ms. Error budget là 1.000 request mỗi tuần. Mức bình thường một request chậm mỗi giờ tương đương tiêu 0,1% budget mỗi giờ. Khi burn rate tăng lên 0,4% mỗi giờ vào sáng thứ Ba, mục tiêu tuần vẫn còn khả năng đạt. Nhưng nếu tới 2 giờ chiều thứ Tư tốc độ tăng lên 2% mỗi giờ, xu hướng đó sẽ làm cạn budget trước trưa thứ Sáu. Sau khoảng bốn giờ điều tra, nhóm kéo burn rate về 0,4% mỗi giờ và giữ được mức đó; nhờ xử lý trước khi budget cạn, SLO của tuần vẫn không bị vi phạm. Đây là ví dụ để hiểu cách đọc burn rate, không phải ngưỡng cảnh báo dùng chung cho mọi dịch vụ.

Chọn cửa sổ và mức cảnh báo theo workload cùng hậu quả thật. Một SLI nội bộ dao động nhưng người dùng vẫn nhận dịch vụ bình thường không nhất thiết cần đánh thức người trực.

## 10. Đừng dùng Kafka để tự báo rằng Kafka đang hỏng
Một số hệ thống gửi log và metric vào Kafka rồi dùng một hệ thống monitoring khác để đọc. Cách đó tách ứng dụng khỏi công cụ giám sát, nhưng tạo ra một phụ thuộc nguy hiểm nếu chính Kafka cũng được giám sát qua cùng luồng dữ liệu: Kafka hỏng có thể làm mất cả tín hiệu báo rằng Kafka hỏng.

Sách gọi đây là câu hỏi “ai đang giám sát người giám sát?”. Có thể dùng một hệ thống monitoring riêng không phụ thuộc Kafka, hoặc để các datacenter giám sát chéo lẫn nhau. Dù chọn cách nào, đường alert cho Kafka phải còn hoạt động khi Kafka không thể phát message. Synthetic client từ bên ngoài là một tín hiệu độc lập hữu ích, nhưng bản thân đường gửi cảnh báo cũng phải có đường dự phòng.

## 11. JMX cho nhiều metric, nhưng cổng quản trị cần được bảo vệ

Trong Kafka 4.4, broker dùng hệ metric Yammer còn Java client dùng Kafka Metrics; cả hai có thể xuất metric qua JMX hoặc reporter. Có hai cách thu thập thường gặp: một tiến trình riêng đọc JMX từ bên ngoài, hoặc Java agent chạy trong process rồi xuất metric qua HTTP. Sách nêu jmxtrans, Jolokia và MX4J làm ví dụ của thời điểm xuất bản; hãy xem chúng là bối cảnh lịch sử, không phải mặc định công cụ hiện nay.

JMX remote và xác thực JMX đều tắt mặc định trong Kafka. JMX không phải giao diện chỉ đọc: endpoint từ xa có thể cho phép điều khiển ứng dụng Java, nên hãy xem nó như một ranh giới quản trị và thực thi mã. Cách gọn nhất thường là giữ JMX ở localhost và dùng exporter cục bộ. Nếu buộc phải truy cập từ xa, cần bật xác thực và TLS, giới hạn đường mạng và chỉ cấp cho người vận hành. Không mở JMX như endpoint công khai.

Nếu đội chưa có kinh nghiệm vận hành agent Java, sách gợi ý cân nhắc dịch vụ monitoring quản lý sẵn, thường đi kèm collector, nơi lưu metric, biểu đồ và cảnh báo. Đổi lại, cần đánh giá cách dịch vụ lưu dữ liệu, ai truy cập được và công việc nào vẫn thuộc trách nhiệm của đội mình.

Sách còn mô tả ZooKeeper-era việc tìm JMX port từ znode <code>/brokers/ids/&lt;ID&gt;</code>. Đó là cách khám phá dựa trên ZooKeeper, không áp dụng cho KRaft. Với cấu hình reporter tùy chỉnh trong Kafka 4.4, nếu vẫn cần JMX thì phải khai báo cả <code>JmxReporter</code>. Tên metric và mức chi tiết phụ thuộc phiên bản cùng recording level; hãy khám phá từ đúng bản đang chạy thay vì sao chép MBean từ một ấn bản sách.

## 12. Cardinality quyết định chi phí của metric chi tiết

Mỗi tổ hợp nhãn như <code>topic</code>, <code>partition</code>, <code>client-id</code>, <code>broker</code> và <code>group</code> có thể tạo một time series riêng. Nhân hàng chục nghìn partition với nhiều consumer và cửa sổ metric có thể làm kho dữ liệu nở rất nhanh.

Dùng metric tổng hợp, ít nhãn cho alert cấp dịch vụ; giữ chiều topic hoặc partition để tìm outlier khi cần. Trong OpenTelemetry, thuộc tính trên metric cũng tạo các tổ hợp aggregation; cardinality limit có thể gộp dữ liệu tràn vào điểm overflow và làm truy vấn lọc theo thuộc tính mất độ chi tiết. Giới hạn này bảo vệ tài nguyên, nhưng không thay cho thiết kế nhãn tốt.

## 13. Bắt đầu điều tra bằng cách phân loại phạm vi lỗi
Khi cluster có vấn đề, sách gom triệu chứng vào ba nhóm: **một broker riêng lẻ**, **toàn cluster quá tải**, hoặc **controller/điều phối**. Hãy phân loại trước khi tăng capacity hay đổi cấu hình, vì mỗi nhóm cần phép đo và hành động khác nhau.

Bắt đầu bằng việc so broker tương đương, nhìn xu hướng theo thời gian, kiểm tra OS/hardware và đối chiếu với trải nghiệm client. Metric bất thường là manh mối chứ chưa phải chẩn đoán: lag có thể do consumer, latency có thể do disk, và metadata có thể do controller.

## 14. Phân biệt broker lỗi, cluster quá tải và vấn đề điều phối
**Một broker gặp sự cố.** Thường broker đó hiện thành outlier trong metric cluster. Kiểm tra process availability, disk, network, CPU và OS metrics: disk chậm hoặc tài nguyên bị tiến trình khác chiếm có thể khiến broker trễ dù Kafka chưa báo lỗi rõ. Nếu lỗi OS/hardware không giải thích được, kiểm tra mất cân bằng tải, replica placement và key/partition nóng. Kafka phân bố replica không đảm bảo client traffic hay mức truy cập partition sẽ đồng đều. Sách nhắc tới Cruise Control như một công cụ ngoài cluster để theo dõi và cân bằng partition; đó là thành phần riêng, không phải broker tự sửa mọi dạng mất cân bằng.

Nếu leader lệch khỏi preferred replica sau một broker outage, preferred replica election có thể đưa leader về vị trí dự kiến khi replica đó đã sẵn sàng. Election đổi leader chứ không chép dữ liệu hay đổi replica list; chọn phạm vi và thời điểm phù hợp. Phần thao tác và kiểm tra kết quả được trình bày ở [bài vận hành Kafka](/vi/notes/messaging/kafka-operations-upgrades-and-recovery/).

**Cluster quá tải.** Nếu broker được cân bằng nhưng nhiều node cùng có request latency cao và request-handler idle ratio thấp, cluster có thể chạm giới hạn phục vụ. So request pattern của client và tải theo thời gian; nếu client đột ngột đổi cách gửi request, nhóm ứng dụng có thể giảm tải. Khi đó, lựa chọn còn lại là giảm lượng công việc hoặc tăng số broker sau khi xác nhận đây thật sự là giới hạn của Kafka.

**Controller/điều phối gặp vấn đề.** Nhóm này khó chẩn đoán hơn; dấu hiệu có thể là metadata giữa broker lệch nhau, replica offline dù broker khác trông bình thường, hoặc thao tác tạo topic không hoàn tất. Active-controller count và controller queue size cho chỉ báo tổng quát. Tên và ý nghĩa metric phụ thuộc kiến trúc: hãy dùng chỉ số quorum/controller của đúng bản KRaft đang chạy, không chép nguyên metric thời ZooKeeper.

## 15. Under-replicated partition là tín hiệu cần hiểu, không phải alert duy nhất
Partition under-replicated (URP) nghĩa là một hoặc nhiều follower chưa bắt kịp leader. Table 13-3 trong sách mô tả metric theo từng broker như sau:

| Thuộc tính | Ý nghĩa trong sách |
|---|---|
| JMX MBean | <code>kafka.server:type=ReplicaManager,name=UnderReplicatedPartitions</code> |
| Giá trị | Số nguyên từ 0 trở lên |

Metric này báo replication đang tụt nhưng không tự chỉ ra nguyên nhân. Broker down, disk chậm, mạng lỗi hay thiếu capacity đều có thể làm URP tăng. Tên MBean và cách xuất metric cần được xác minh trên phiên bản Kafka đang chạy.

Sách rút lại khuyến nghị cũ coi URP khác 0 là alert chính: một trạng thái ngắn hoặc vô hại có thể tạo false alert, khiến người trực quen bỏ qua cảnh báo. Dùng SLO để phát hiện tác động người dùng và dùng URP để điều tra, kết hợp với ISR change, offline partition, request latency và metric hạ tầng. Current Kafka còn phân biệt URP với under-min-ISR: follower chậm và partition không còn đạt <code>min.insync.replicas</code> là hai mức rủi ro khác nhau.

## 16. Đọc URP theo hình dạng và vị trí, không chỉ theo tổng
Hãy đọc số URP theo **xu hướng, broker nào báo và partition nào bị ảnh hưởng**. Một số ổn định được nhiều broker báo có thể xuất phát từ một broker bị offline: các broker khác thấy follower của partition mình không bắt kịp, còn broker offline không gửi metric. Tổng số partition bị ảnh hưởng thường tương ứng với replica được gán trên broker mất kết nối; kiểm tra health của broker đó trước.

Nếu URP dao động hoặc đứng yên trong khi không có broker offline, nghĩ tới vấn đề hiệu năng/tải. Trước hết phân biệt sự cố tập trung ở một broker với vấn đề lan toàn cluster. Một broker follower chậm có thể khiến nhiều leader khác nhau báo URP; liệt kê các partition bị ảnh hưởng rồi tìm broker replica chung. Nếu các partition không có broker chung và nhiều node cùng tụt, xem tải, disk, network và replication throughput trên toàn cluster.

Ví dụ trong sách dùng danh sách partition under-replicated có kèm leader, replica và ISR để lần theo broker chung. Broker 2 xuất hiện trong nhiều partition bị ảnh hưởng, nên đó là điểm bắt đầu điều tra replication của broker này; nếu không tìm được broker chung, chuyển giả thuyết sang vấn đề toàn cluster. Danh sách giúp thu hẹp phạm vi, chưa tự chứng minh nguyên nhân: vẫn phải đối chiếu trạng thái broker, disk, network và tải.

Luôn phân biệt leader với follower đang tụt. Một broker có thể báo số URP liên quan đến vai trò leader của nó; cộng các số theo broker không nhất thiết bằng tổng cluster đơn giản. Hãy truy nguyên partition và replica cụ thể thay vì chỉ nhìn một con số tổng.

## 17. Độ cân bằng không chỉ là số partition

So sánh partition count, leader count, messages in, bytes in và bytes out trên các broker. Hai broker có cùng số replica nhưng lưu lượng khác xa nhau vẫn có thể tạo hotspot do leader placement, partition skew hoặc một key nóng.

Table 13-4 minh họa phép so sánh bằng ba broker: broker 1 có 100 partition, 50 leader, 13,130 messages/s và 3,56 MBps bytes-in; broker 2 có 101, 49, 12,842 messages/s và 3,66 MBps; broker 3 có 100, 50, 13,086 messages/s và 3,23 MBps. Những con số gần nhau cho thấy tải trong ví dụ khá cân bằng. Sách còn yêu cầu so bytes-out; hãy xét cả năm metric thay vì dùng riêng partition count làm đại diện cho tải.

Nếu leadership lệch sau sự cố, preferred leader election có thể đưa leader về replica ưu tiên theo cấu hình; nó không thay cho phân tích tải. Công cụ tái cân bằng bên ngoài có thể giúp đề xuất/chạy reassignment, nhưng hãy kiểm tra ràng buộc rack, disk, traffic và replication trước khi di chuyển.

Broker không tự động phân bố lại partition. Sách mô tả việc xem danh sách metric rồi tự chọn replica assignment là công việc dễ sai và tốn công; công cụ như kafka-assigner trong bộ kafka-tools của LinkedIn hoặc tính năng tương đương của một số nền tảng có thể hỗ trợ. Chúng giúp đề xuất/thực hiện reassignment, nhưng không thay việc xem lại tải, ràng buộc placement và tác động của lần di chuyển.

Metric cân bằng là tín hiệu để khoanh vùng. Không cố làm mọi con số bằng nhau bằng mọi giá nếu workload và vai trò node vốn khác nhau.

Tables 13-11 và 13-12 ghi hai MBean: <code>kafka.server:type=ReplicaManager,name=PartitionCount</code> và <code>kafka.server:type=ReplicaManager,name=LeaderCount</code>. PartitionCount gồm mọi replica broker đang giữ, còn LeaderCount chỉ gồm partition broker đó đang lãnh đạo. So sánh LeaderCount/PartitionCount giúp thấy node nào giữ ít/nhiều leader hơn tương ứng với số replica của nó. Với placement đều, RF=2 thường cho mỗi broker khoảng 50% replica làm leader; RF=3 khoảng 33%. Đây là kỳ vọng để phát hiện lệch, không phải con số bắt buộc nếu placement/workload khác nhau. Kafka 4.4 vẫn công bố cả hai metric; nếu leader count lệch, kiểm tra lịch sử election, preferred leader và traffic trước khi đổi cluster.

## 18. Tìm tài nguyên đang bão hòa bằng baseline

Broker có thể chậm vì CPU, disk I/O, network, memory pressure hoặc request queue. Theo dõi baseline trong lúc cluster chạy đúng rồi so với thời điểm sự cố. Một ngưỡng tuyệt đối giống nhau cho mọi broker và mọi workload có thể báo quá sớm hoặc quá muộn.

Dấu hiệu như CPU cao, disk wait tăng, network gần giới hạn, request-handler idle thấp và latency tăng cùng lúc làm giả thuyết mạnh hơn. Nếu chỉ một chỉ số thay đổi, hãy tìm bằng chứng thứ hai trước khi kết luận.

Sách gợi ý theo dõi ở mức hệ điều hành: CPU utilization, network throughput chiều vào và chiều ra, disk average wait time và disk percent utilization. Khi một tài nguyên cạn, URP thường là triệu chứng thấy được trong Kafka vì replica fetcher cũng cần tài nguyên như client khác. Cụm replica chậm có thể đồng thời làm producer và consumer của khách hàng bị ảnh hưởng. Hãy lập baseline lúc cluster khỏe, đặt ngưỡng theo workload, rồi theo dõi xu hướng khi traffic tăng; All Topics Bytes In Rate là một chỉ báo tổng quát về mức sử dụng cluster, không phải phép đo capacity độc lập.

Disk usage percentage đáng theo dõi để biết sắp hết chỗ, nhưng sách nhấn mạnh disk utilization không tự nó là nguyên nhân trực tiếp kiểu CPU saturation; Kafka có thể chạy bình thường rồi hết chỗ đột ngột. Theo dõi cả free bytes, inode và I/O latency.

## 19. Disk, inode và I/O: đo cả dung lượng lẫn thời gian chờ

Kafka phụ thuộc disk để lưu log. Theo dõi dung lượng còn lại, tốc độ tăng dữ liệu, số inode, reads/writes, queue size, average wait và utilization. Thiếu dung lượng hoặc inode có thể làm việc ghi hỏng, dù throughput trước đó vẫn ổn.

Disk chậm có thể làm producer latency tăng và replication follower tụt. Kiểm tra SMART/hardware health, controller cache, RAID/BBU nếu có, kernel log và biến động I/O. Disk có thể lỗi mềm: máy vẫn sống nhưng chậm đủ để kéo cả luồng produce/replication xuống.

Trend dung lượng cần bao phủ retention và tốc độ tăng dự kiến. Một cảnh báo “disk còn 10%” không thay cho ước tính còn bao lâu trước khi đầy.

Sách nhấn mạnh disk hỏng là nguyên nhân phổ biến khiến Kafka giảm hiệu năng: ghi log chậm ảnh hưởng producer, còn replica fetcher chậm làm follower tụt và tăng URP. Vì thế, ngoài dung lượng và I/O của hệ điều hành, cần theo dõi tình trạng thiết bị bằng SMART hoặc giao diện quản lý phần cứng. Với RAID, kiểm tra cả controller và battery backup unit (BBU): nếu pin của write cache lỗi, controller có thể tắt cache ghi và làm disk chậm dù volume vẫn còn hoạt động.

## 20. Host-level lỗi có thể giống lỗi Kafka

Kiểm tra hardware health, kernel log, network interface errors, tốc độ/duplex, packet drop, memory pressure, swap, process khác ăn CPU/disk và cấu hình khác biệt giữa node. Một disk, cable hoặc process lạ trên một broker có thể khiến producer bị backpressure và làm nhiều client khác chậm theo.

Giữ cấu hình host và broker nhất quán bằng quản lý cấu hình. Khi một node là outlier, so với node khỏe: phần cứng, kernel, mount, JVM, NIC, disk controller, agent và thay đổi gần nhất.

Đừng quy mọi vấn đề cho broker code chỉ vì biểu đồ Kafka là nơi đầu tiên thấy bất thường. Chỉ ra component cụ thể bằng metric gần nguồn gây ra nó.

Không phải lỗi phần cứng nào cũng làm máy tắt hẳn. Một DIMM hoặc CPU bị suy giảm có thể khiến hệ thống bỏ qua phần lỗi nhưng tiếp tục chạy với ít tài nguyên hơn; IPMI và các công cụ quản lý phần cứng giúp phát hiện tình trạng đó, còn <code>dmesg</code> cho thấy thông báo kernel. Kiểm tra network cable/connector, speed/duplex ở hai đầu và bộ đếm lỗi của NIC; buffer mạng quá nhỏ hoặc quá nhiều connection cũng có thể gây lỗi ở lớp OS. Nếu phần cứng ổn, tìm process khác đang chiếm CPU/RAM, chẳng hạn bằng <code>top</code>, rồi kiểm tra cấu hình broker và host có lệch khỏi baseline không. Quản lý cấu hình tập trung giúp hạn chế drift giữa các broker.

Một broker disk chậm có thể tác động rộng hơn biểu đồ của riêng node đó: producer kết nối tới nhiều broker giữ leader partition, và một leader phản hồi chậm có thể tạo backpressure cho producer. Khi thấy nhiều client cùng chậm, hãy kiểm tra xem chúng có cùng chạm vào một broker hoặc một tài nguyên dùng chung hay không; đừng chỉ nhìn trung bình toàn cluster.

## 21. Controller metrics phải khớp kiến trúc Kafka đang chạy

Sách mô tả các chỉ số active controller và controller queue theo kiến trúc thời kỳ ZooKeeper. Trong Kafka 4.4 KRaft, theo dõi quorum state/leader, current epoch, high watermark, log end offset, controller event queue/operation timeout và metadata apply/load errors theo tài liệu hiện hành.

Trong ngữ cảnh ZooKeeper của sách, Table 13-5 ghi active-controller MBean là <code>kafka.controller:type=KafkaController,name=ActiveControllerCount</code>, giá trị 0 hoặc 1. Mỗi thời điểm cluster cần đúng một controller: không có controller có thể làm các thay đổi trạng thái như tạo topic/partition ngừng hoạt động; nhiều broker cùng nhận mình là controller có thể cho thấy một controller thread cũ chưa thoát. Đây là cách đọc metric lịch sử, không phải chỉ dẫn restart cho KRaft. Với cluster hiện tại, xác định đúng metadata mode và phiên bản trước khi dùng metric hay quy trình khắc phục.

Table 13-6 chuyển sang **controller queue size**: MBean <code>kafka.controller:type=ControllerEventManager,name=EventQueueSize</code>, giá trị là số nguyên từ 0 trở lên. Queue có thể nhô lên khi broker gửi request hoặc khi có thao tác quản trị; một spike đơn lẻ không đủ để kết luận. Nếu queue cứ tăng hoặc nằm cao mà không giảm, controller có thể không xử lý kịp sự kiện và thao tác metadata sẽ chậm. Kafka 4.4 cũng công bố EventQueueSize cùng EventQueueTimeMs; hãy xem cả kích thước lẫn thời gian chờ, theo metric và cách triển khai của phiên bản đang chạy.

Một cluster có nhiều broker “hoạt động” chưa chắc metadata quorum khỏe. Broker và controller có vai trò khác nhau, một process có thể giữ nhiều vai trò tùy <code>process.roles</code>. Chỉ đọc metric có ý nghĩa trên role của node đó.

Khi thao tác tạo topic hoặc bầu leader bị chậm nhưng client data path vẫn chạy, hãy xem control plane riêng thay vì chỉ nhìn bytes in/out.

## 22. Thread idle và queue cho biết request đang chờ ở đâu

Network thread đọc/ghi socket; request handler xử lý request. <code>RequestHandlerAvgIdlePercent</code> thấp có thể chỉ ra handler bận, còn request queue tăng cho thấy request chờ trước khi được xử lý. Network processor idle và socket/request metrics giúp tìm nghẽn ở lớp mạng.

Table 13-7 ghi MBean <code>kafka.server:type=KafkaRequestHandlerPool,name=RequestHandlerAvgIdlePercent</code>, một số thực từ 0 đến 1. Nó đo phần thời gian request-handler thread không bận: 0,2 nghĩa là pool rảnh khoảng 20% thời gian, không phải 20% request thất bại. Network thread chủ yếu chuyển dữ liệu qua socket; request handler thực hiện công việc request như đọc/ghi message và có thể chịu ảnh hưởng lớn hơn từ tải broker.

Sách xem idle dưới 20% là dấu hiệu cần chú ý và dưới 10% thường đi cùng vấn đề hiệu năng; đây là heuristic của sách, không phải ngưỡng áp dụng cho mọi cluster. Kafka 4.4 nêu mức lý tưởng trên 0,3, nên hãy bắt đầu từ baseline, queue và độ trễ thực tế thay vì chép một threshold. Thread handler bận có thể do pool quá nhỏ hoặc do mỗi request tốn nhiều việc. Sách khuyên số handler xấp xỉ số processor như một điểm xuất phát; đo CPU, disk và request mix trước khi tăng thread. Các request cần chờ điều kiện lâu có thể được Kafka giữ ở purgatory thay vì chiếm handler xuyên suốt thời gian chờ.

Thời gian chờ trong queue khác với thời gian xử lý local và thời gian chờ follower. Một request latency tổng tăng có thể do bất kỳ pha nào trong chuỗi; nhìn từng pha sẽ khoanh vùng được bottleneck.

Không tăng thread count theo phản xạ. Nếu handler đang chờ disk, remote follower hoặc downstream quota, thêm thread không làm tài nguyên đang nghẽn nhanh hơn.

Sách dùng tương thích định dạng message làm ví dụ về công việc dư thừa trong handler. Trong Kafka trước 0.10, broker có thể phải giải nén batch, kiểm tra record, gán offset rồi nén lại; định dạng mới lúc đó cho phép broker tránh một số lần nén lại khi client và broker tương thích. Đây là lịch sử của một lần đổi protocol, không phải hướng dẫn bật cấu hình 0.10 hiện nay. Kafka 4.4 mô tả record batch hiện tại với magic value 2 và có metric chuyển đổi message như <code>MessageConversionsTimeMs</code>, <code>MessageConversionsPerSec</code> cùng temporary memory. Khi nghi conversion đang tốn CPU, hãy đo các metric của phiên bản hiện tại và kiểm tra tương thích client/broker; đừng áp dụng setting đời cũ.

## 23. Byte in, byte out và replication là các luồng khác nhau

Bytes in từ client, replication bytes in, bytes out tới client và replication bytes out nên được hiểu riêng. Bytes out có thể cao hơn bytes in nhiều lần vì có replication và nhiều consumer; một tỷ lệ cao không tự chứng minh bất thường.

Các bảng trong sách đặt tên theo luồng tổng hợp. Table 13-8 dùng <code>kafka.server:type=BrokerTopicMetrics,name=BytesInPerSec</code> cho dữ liệu producer đi vào broker. Table 13-9 dùng <code>...name=BytesOutPerSec</code> và callout nói bytes-out có cả traffic replication. Kafka 4.4 tách rõ hơn: <code>BytesInPerSec</code>/<code>BytesOutPerSec</code> cho client và <code>ReplicationBytesInPerSec</code>/<code>ReplicationBytesOutPerSec</code> cho broker khác. Vì vậy, khi so dashboard hoặc tổng hợp bill, hãy kiểm tra metric đang đếm client traffic, replica traffic hay cả hai.

Broker không nhất thiết đếm được số record đã gửi ra nếu chỉ forward batch mà không mở từng message. Vì vậy, không có metric messages-out tương đương messages-in trong thiết kế của sách; fetch request rate trả lời số request chứ không phải số record.

Ghi rõ metric bao gồm luồng nào trước khi dùng nó làm throughput SLI hoặc tính bill cho tenant. Công thức bytes/record chỉ có ý nghĩa khi cửa sổ và nguồn dữ liệu tương thích.

Table 13-10 bổ sung <code>kafka.server:type=BrokerTopicMetrics,name=MessagesInPerSec</code>: số record được nhận mỗi giây, không phụ thuộc record lớn hay nhỏ. So messages-in với bytes-in trên cùng phạm vi và cửa sổ để ước lượng kích thước record trung bình hoặc tìm broker nhận traffic lệch. Broker không có messages-out tương ứng vì nó có thể forward nguyên batch mà không mở từng record; fetches/s đếm request fetch, không đếm record đã gửi.

## 24. Rate, total và cửa sổ thời gian trả lời câu hỏi khác nhau

Kafka thường xuất cả rate và counter tích lũy. Rate 1 phút phản ứng nhanh với spike; 5–15 phút làm mượt biến động; mean từ lúc process khởi động ổn định hơn nhưng không thích hợp cho mọi alert. Counter total giúp tính mức tăng giữa hai lần lấy mẫu.

Trong các bảng rate của sách, bảy thuộc tính gồm hai nhãn mô tả (<code>EventType</code>, <code>RateUnit</code>), bốn rate (<code>OneMinuteRate</code>, <code>FiveMinuteRate</code>, <code>FifteenMinuteRate</code>, <code>MeanRate</code>) và <code>Count</code>. Các rate đều được biểu diễn theo đơn vị mỗi giây dù khoảng làm mượt lần lượt là 1, 5, 15 phút hoặc từ lúc broker khởi động; <code>Count</code> là tổng tích lũy kể từ khi process bắt đầu. Trong hệ metric Kafka 4.4, rate có metric cumulative tương ứng với hậu tố <code>-total</code>. Đừng lấy một rate 15 phút làm số tức thời hoặc so counter sau khi broker restart mà không tính reset.

Không lấy counter tuyệt đối làm tốc độ. Tính delta theo thời gian, xử lý reset khi process khởi động lại, và thống nhất đơn vị: bytes/s, records/s, requests/s hay milliseconds. Nếu cửa sổ lấy mẫu của dashboard dài hơn spike, alert có thể không nhìn thấy vấn đề.

Một đường trung bình phẳng không chứng minh không có tail latency. Kết hợp rate với histogram/percentile và phân phối theo broker hoặc partition khi chẩn đoán.

Sách còn đưa <code>kafka.server:type=ReplicaManager,name=PartitionCount</code> và <code>...name=LeaderCount</code> vào bộ chỉ số broker. PartitionCount đếm mọi replica được gán trên broker, cả leader lẫn follower; LeaderCount chỉ đếm partition mà broker đang giữ vai trò leader. Do đó hai số trả lời hai câu hỏi khác nhau. Có thể so LeaderCount/PartitionCount giữa các node: nếu replica được phân đều, RF=2 thường có khoảng một nửa replica của mỗi broker là leader, còn RF=3 khoảng một phần ba. Đây là kỳ vọng từ placement cân bằng, không phải invariant cho mọi cluster. Kafka 4.4 vẫn công bố cả hai metric; nếu leader count lệch, kiểm tra lịch sử election, preferred leader và traffic trước khi chạy thao tác cân bằng.

Sách tách **offline partitions count** khỏi URP: URP nghĩa là partition vẫn có leader nhưng follower chưa bắt kịp; offline nghĩa là partition hiện không có leader. Trong Table 13-13, broker đang làm controller là broker duy nhất báo metric này; các broker khác trả 0. Metric có dạng <code>kafka.controller:type=KafkaController,name=OfflinePartitionsCount</code> và giá trị là số nguyên không âm. Kafka 4.4 vẫn công bố <code>OfflinePartitionsCount</code> ở controller.

Sách nêu hai nguyên nhân một partition có thể mất leader: mọi broker đang chứa replica của nó đều down; hoặc không replica nào thuộc ISR đủ điều kiện lên leader vì số message không khớp trong khi unclean leader election bị tắt. Con số này cần được đọc cùng trạng thái broker, replica và chính sách bầu leader, thay vì tự suy ra một nguyên nhân duy nhất.

Trong production, partition không có leader có thể làm producer không ghi được, tạo retry/backpressure hoặc ảnh hưởng dữ liệu tùy cấu hình và yêu cầu delivery. Vì vậy đây thường là sự cố cần xử lý khẩn cấp. Hãy xác định topic-partition bị ảnh hưởng, replica nào còn sống và ISR trước khi quyết định hành động; đừng xem offline count như một biến thể vô hại của URP.

Sách cũng lưu ý metric URP theo từng partition ít hữu ích cho vận hành hằng ngày vì có quá nhiều partition cần theo dõi. Duy trì metric URP ở cấp broker để phát hiện tín hiệu; khi nó tăng, dùng công cụ quản trị để liệt kê partition cụ thể và lần theo replica/broker chung.

## 25. Request latency gồm nhiều chặng bên trong broker

Kafka phát request metric theo từng loại API. Bảng 13-14 trong sách là danh mục theo Kafka 2.5.0; các tên được liệt kê là <code>AddOffsetsToTxn</code>, <code>AddPartitionsToTxn</code>, <code>AlterConfigs</code>, <code>AlterPartitionReassignments</code>, <code>AlterReplicaLogDirs</code>, <code>ApiVersions</code>, <code>ControlledShutdown</code>, <code>CreateAcls</code>, <code>CreateDelegationToken</code>, <code>CreatePartitions</code>, <code>CreateTopics</code>, <code>DeleteAcls</code>, <code>DeleteGroups</code>, <code>DeleteRecords</code>, <code>DeleteTopics</code>, <code>DescribeAcls</code>, <code>DescribeConfigs</code>, <code>DescribeDelegationToken</code>, <code>DescribeGroups</code>, <code>DescribeLogDirs</code>, <code>ElectLeaders</code>, <code>EndTxn</code>, <code>ExpireDelegationToken</code>, <code>Fetch</code>, <code>FetchConsumer</code>, <code>FetchFollower</code>, <code>FindCoordinator</code>, <code>Heartbeat</code>, <code>IncrementalAlterConfigs</code>, <code>InitProducerId</code>, <code>JoinGroup</code>, <code>LeaderAndIsr</code>, <code>LeaveGroup</code>, <code>ListGroups</code>, <code>ListOffsets</code>, <code>ListPartitionReassignments</code>, <code>Metadata</code>, <code>OffsetCommit</code>, <code>OffsetDelete</code>, <code>OffsetFetch</code>, <code>OffsetsForLeaderEpoch</code>, <code>Produce</code>, <code>RenewDelegationToken</code>, <code>SaslAuthenticate</code>, <code>SaslHandshake</code>, <code>StopReplica</code>, <code>SyncGroup</code>, <code>TxnOffsetCommit</code>, <code>UpdateMetadata</code>, and <code>WriteTxnMarkers</code>. Đây là inventory theo thời kỳ xuất bản; hãy lấy danh sách metric thực tế từ đúng phiên bản broker thay vì coi bảng là hợp đồng bất biến.

Với mỗi loại request, sách mô tả tám phép đo. Bảng 13-15 minh họa request Fetch; thay <code>request=Fetch</code> bằng request type cần điều tra:

| Metric | MBean trong sách | Nó đo điều gì? |
|---|---|---|
| <code>TotalTimeMs</code> | <code>kafka.network:type=RequestMetrics,name=TotalTimeMs,request=Fetch</code> | Từ lúc broker nhận request tới lúc gửi response. |
| <code>RequestQueueTimeMs</code> | <code>kafka.network:type=RequestMetrics,name=RequestQueueTimeMs,request=Fetch</code> | Thời gian request chờ trước khi bắt đầu xử lý. |
| <code>LocalTimeMs</code> | <code>kafka.network:type=RequestMetrics,name=LocalTimeMs,request=Fetch</code> | Thời gian leader xử lý, gồm gửi dữ liệu tới disk nhưng không nhất thiết flush xuống disk. |
| <code>RemoteTimeMs</code> | <code>kafka.network:type=RequestMetrics,name=RemoteTimeMs,request=Fetch</code> | Thời gian chờ follower trước khi xử lý có thể hoàn tất. |
| <code>ThrottleTimeMs</code> | <code>kafka.network:type=RequestMetrics,name=ThrottleTimeMs,request=Fetch</code> | Thời gian giữ response để áp dụng quota cho client. |
| <code>ResponseQueueTimeMs</code> | <code>kafka.network:type=RequestMetrics,name=ResponseQueueTimeMs,request=Fetch</code> | Thời gian response đã tạo nhưng còn nằm trong queue. |
| <code>ResponseSendTimeMs</code> | <code>kafka.network:type=RequestMetrics,name=ResponseSendTimeMs,request=Fetch</code> | Thời gian thực sự gửi response về client. |
| <code>RequestsPerSec</code> | <code>kafka.network:type=RequestMetrics,name=RequestsPerSec,request=Fetch</code> | Tần suất broker nhận và xử lý loại request này. |

Đọc total time cùng sáu pha thời gian giúp xác định độ trễ nằm ở queue, xử lý local, follower, quota hay đường trả response. Rate cho biết request type nào đang tạo tải; một số thao tác quản trị hiếm khi xuất hiện, nên mức thấp của chúng không nói nhiều về capacity thường ngày. Kafka 4.4 vẫn có request-rate và phase-time metrics, nhưng danh sách request, tag và cách export có thể khác bảng Kafka 2.5.0 trong sách.

Fetch latency còn phụ thuộc <code>fetch.min.bytes</code>, <code>fetch.max.wait.ms</code> và lượng dữ liệu đang có. Một request có thể chờ có chủ đích khi topic vắng; total time cao khi ấy không tự chứng minh broker chậm. Hãy so loại request, cấu hình client, throughput và các phase trước khi kết luận.

## 26. Percentile cho thấy phần đuôi, không chỉ request điển hình

Trung bình trả lời request thường mất bao lâu; percentile cho biết phần chậm của phân phối. Metric thời gian trong sách có các thuộc tính <code>Count</code>, <code>Min</code>, <code>Max</code>, <code>Mean</code>, <code>StdDev</code> và các mốc <code>50th</code>, <code>75th</code>, <code>95th</code>, <code>98th</code>, <code>99th</code>, <code>999thPercentile</code>. Trong cách đặt tên này, <code>999thPercentile</code> là mốc p99.9, không phải percentile thứ 999. <code>Count</code> là số request kể từ khi process broker khởi động; sách cũng lưu ý các thống kê gắn với thời gian process chạy, nên cần xem uptime và cách phiên bản hiện tại tạo cửa sổ mẫu.

p99 là ngưỡng mà 99% quan sát trong mẫu nằm bằng hoặc thấp hơn; 1% còn lại chậm hơn. p99.9 thu hẹp phần đuôi hơn nữa. Nếu trung bình/p50 ổn định nhưng p99 tăng, một nhóm nhỏ broker, partition hoặc client có thể đang gặp trễ mà mức trung bình che khuất.

Sách khuyên tối thiểu thu **mean**, một percentile cao như p99 hoặc p99.9 của **TotalTime**, và **RequestsPerSec** cho từng loại request. Nếu đủ ngân sách, thu thêm sáu metric thời gian còn lại của từng request type để định vị pha gây chậm. Ngưỡng alert khó đặt cố định: Fetch time chịu ảnh hưởng thời gian client chờ, độ bận topic và tốc độ mạng. Hãy lập baseline; p99.9 của TotalTime đặc biệt hữu ích với Produce, và một cú tăng mạnh có thể báo nhiều dạng vấn đề hiệu năng.

Percentile chỉ có ý nghĩa cùng phạm vi, cửa sổ mẫu và loại request. Histogram hoặc bộ tổng hợp phải giữ đủ phân phối; đừng lấy trung bình p99 của từng broker rồi gọi đó là p99 toàn cluster. Dùng xu hướng percentile như tín hiệu điều tra, không coi nó tự chỉ ra nguyên nhân hay thay thế SLI.

## 27. Metric theo topic và partition dùng để điều tra có mục tiêu

Metric theo topic/partition giúp chuyển từ dấu hiệu chung của broker sang câu hỏi cụ thể: topic nào đột ngột làm tăng traffic, topic nào có lỗi fetch/produce, hay partition nào đang giữ nhiều dữ liệu hơn. Bảng 13-16 dùng tên topic mẫu <code>TOPICNAME</code>; khi truy vấn JMX hãy thay bằng tên topic thật.

| Metric theo topic | MBean trong sách |
|---|---|
| Bytes in rate | <code>kafka.server:type=BrokerTopicMetrics,name=BytesInPerSec,topic=TOPICNAME</code> |
| Bytes out rate | <code>kafka.server:type=BrokerTopicMetrics,name=BytesOutPerSec,topic=TOPICNAME</code> |
| Failed fetch rate | <code>kafka.server:type=BrokerTopicMetrics,name=FailedFetchRequestsPerSec,topic=TOPICNAME</code> |
| Failed produce rate | <code>kafka.server:type=BrokerTopicMetrics,name=FailedProduceRequestsPerSec,topic=TOPICNAME</code> |
| Messages in rate | <code>kafka.server:type=BrokerTopicMetrics,name=MessagesInPerSec,topic=TOPICNAME</code> |
| Fetch request rate | <code>kafka.server:type=BrokerTopicMetrics,name=TotalFetchRequestsPerSec,topic=TOPICNAME</code> |
| Produce request rate | <code>kafka.server:type=BrokerTopicMetrics,name=TotalProduceRequestsPerSec,topic=TOPICNAME</code> |

Đây là inventory JMX theo thời kỳ xuất bản của sách. Với Kafka 4.4, kiểm tra đúng scope và tên metric: byte từ client và byte replication được tách riêng trong monitoring hiện hành, nên không diễn giải bytes-out trong bảng như traffic client thuần.

Metric per-topic thường đủ cho dashboard và điều tra thường trực. Metric per-partition có thể lên tới hàng nghìn series: chúng hữu ích khi đã khoanh vùng vấn đề hoặc cần theo dõi dung lượng/chi phí, nhưng thường không đáng thu ở độ phân giải cao cho mọi partition mọi lúc. Kích thước partition tính bằng byte giúp ước lượng dữ liệu đang giữ trên disk; các partition cùng topic chênh lệch lớn có thể gợi ý key không phân bố đều, nhưng cũng có thể do record size hoặc traffic khác nhau. Đây là manh mối để kiểm tra, không phải bằng chứng duy nhất về lỗi partitioner.

## 28. Log start và log end offset không phải số record chính xác

Table 13-17 trong sách đưa ra bốn metric theo topic-partition; thay <code>TOPICNAME</code> và số partition bằng giá trị cluster thật:

| Metric | MBean trong sách | Ý nghĩa |
|---|---|---|
| Partition size | <code>kafka.log:type=Log,name=Size,topic=TOPICNAME,partition=0</code> | Byte đang được giữ trên disk cho partition. |
| Log segment count | <code>kafka.log:type=Log,name=NumLogSegments,topic=TOPICNAME,partition=0</code> | Số file log segment trên disk. |
| Log end offset | <code>kafka.log:type=Log,name=LogEndOffset,topic=TOPICNAME,partition=0</code> | Offset cao nhất được ghi nhận trong partition. |
| Log start offset | <code>kafka.log:type=Log,name=LogStartOffset,topic=TOPICNAME,partition=0</code> | Offset thấp nhất còn trong partition. |

Kafka 4.4 vẫn có metric cho size, số segment và hai ranh giới offset; hãy xác minh đúng tên, tag và scope của bản đang chạy. Size cùng số segment giúp theo dõi dung lượng và tài nguyên. Nhưng <code>logEndOffset - logStartOffset</code> không phải số record hiện có: compaction có thể xóa record cũ nhưng giữ khoảng trống offset; record đã abort cũng có thể khiến dải offset khác số record consumer trả về.

Offset vẫn hữu ích cho việc định vị tiến độ. Sách nêu trường hợp dùng offset để ánh xạ timestamp chi tiết hơn và đưa consumer quay lại một thời điểm cụ thể; cách này ít cần thiết hơn từ khi Kafka có time-based index ở phiên bản 0.10.1. Hãy dùng size metric cho dung lượng, offset cho vị trí/lag theo đúng semantics, và metric ứng dụng nếu câu hỏi là còn bao nhiêu sự kiện nghiệp vụ phải xử lý.

## 29. Garbage collection của JVM có thể giải thích latency và pause

Broker metric có thể cho thấy request chậm nhưng không nói nguyên nhân ở JVM. Đọc GC count và thời gian GC cùng request latency, throughput, heap pressure và khoảng dừng consumer để biết liệu JVM pause có đi trước sự cố hay không.

Table 13-18 dùng G1 của Oracle JRE 1.8 làm ví dụ: hai collector được đặt tên <code>G1 Old Generation</code> (full GC) và <code>G1 Young Generation</code>. Với mỗi collector, <code>CollectionCount</code> là số chu kỳ và <code>CollectionTime</code> là tổng millisecond kể từ khi JVM khởi động. Đây là counter tích lũy; lấy delta trong cửa sổ để xem tốc độ GC và phần thời gian process dùng cho GC. Tính trung bình thời lượng mỗi chu kỳ có thể hữu ích nhưng thường kém quan trọng hơn tổng thời gian GC trong vận hành.

Bean G1 và các tên thế hệ phụ thuộc runtime/collector, nên đừng hard-code tên JMX trong dashboard dùng nhiều JVM. Java SE 25 vẫn định nghĩa <code>GarbageCollectorMXBean</code> với count/time; JDK-specific extension có thể cung cấp <code>LastGcInfo</code> và notification. Trong ví dụ của sách, <code>LastGcInfo</code> là composite gồm duration, số thread GC, id, startTime và endTime; duration là giá trị dễ dùng nhất. Đây chỉ là lần GC gần nhất nên collector chạy young GC thường xuyên có thể hoàn tất nhiều chu kỳ giữa hai lần scrape. Nếu cần xem từng chu kỳ, dùng cơ chế notification mà collector hỗ trợ thay vì giả định một lần đọc <code>LastGcInfo</code> là lịch sử đầy đủ.

GC pause dài có thể làm request chậm, heartbeat/poll trễ, kích hoạt rebalance và tạo spike lag dù broker CPU thấp. Heap cũng chỉ là một phần bộ nhớ: Kafka còn dựa vào filesystem cache và native memory, vì vậy đừng suy luận áp lực RAM toàn host từ heap chart riêng lẻ.

## 30. File descriptor và metric hệ điều hành hoàn thiện bức tranh

Broker mở file descriptor (FD) cho log segment và kết nối mạng. Sách chỉ ra hai giá trị từ OperatingSystem MXBean: <code>MaxFileDescriptorCount</code> là giới hạn của process, còn <code>OpenFileDescriptorCount</code> là số FD đang mở. Nhiều segment và connection làm số này tăng; lỗi đóng connection có thể khiến broker cạn giới hạn trước khi Kafka có metric dễ thấy. UnixOperatingSystemMXBean của JDK hiện hành vẫn cung cấp hai phép đo này trên hệ được hỗ trợ. Theo dõi cả trị số và tỷ lệ open/max để phát hiện xu hướng tiến tới cạn FD.

JVM không thay thế agent của hệ điều hành. Theo dõi CPU, memory/swap, disk và network ở host; Kafka thường để heap tương đối nhỏ để filesystem cache dùng phần memory còn lại, nhưng cần theo dõi swap để phát hiện host thiếu tài nguyên hoặc tiến trình khác tranh RAM.

Với CPU, load average là số công việc cần chạy hoặc đang chờ tài nguyên, không phải phần trăm CPU. Linux ghi trung bình 1, 5 và 15 phút; load còn tính task ngủ không ngắt được như chờ I/O. So nó với số CPU và đọc riêng các tỷ lệ <code>us</code> (user), <code>sy</code> (kernel), <code>ni</code> (low-priority), <code>id</code> (idle), <code>wa</code> (I/O wait), <code>hi</code>/<code>si</code> (hardware/software interrupt) và <code>st</code> (hypervisor steal). Ví dụ trong sách dùng load 1 trên host một CPU và load khoảng 24 trên host 24 CPU để minh họa mức nhu cầu tương ứng với số CPU. Đây chỉ là mốc so sánh gần đúng: load còn tính task chờ I/O không ngắt được, nên load 24 không tự chứng minh cả 24 CPU đang bận. Hãy đối chiếu thêm idle, I/O wait và mức CPU thực tế.

Disk thường là subsystem quan trọng nhất với broker vì record được lưu bền vững. Theo dõi dung lượng và inode để tránh hết chỗ, nhất là volume chứa partition; với I/O, quan sát read/write operations mỗi giây, queue size trung bình, wait time trung bình và phần trăm utilization. Network vào/ra thường hiển thị bit/giây. Replication làm broker gửi lại dữ liệu; consumer cũng đọc ra từ broker, nên outbound có thể vượt inbound nhiều lần. Phép nhân theo replication factor chỉ là xấp xỉ toàn workload, không thay phép đo traffic thật trên từng broker.

Kết hợp số liệu host với hardware health và kernel log. Metric Kafka không cho biết pin cache của disk controller hỏng, NIC bắt đầu làm rơi frame, hay lỗi kernel đang xuất hiện.

## 31. Log broker cần mức mặc định hữu ích và cửa sổ debug có giới hạn

Log INFO cung cấp baseline về trạng thái broker; nếu để mọi thứ chung một file, đĩa có thể đầy rất nhanh. Sách tách hai logger ở INFO: <code>kafka.controller</code> ghi việc tạo/sửa topic, trạng thái broker và hoạt động cluster như preferred-replica election/partition movement; <code>kafka.server.ClientQuotaManager</code> ghi sự kiện quota produce/consume. Đây là tên theo phiên bản của sách: kiểm tra logger và controller role trên bản Kafka đang chạy.

Log không có metric duy nhất để chứng minh mọi log-compaction thread còn khỏe. Cleaner của một partition có thể dừng âm thầm và ảnh hưởng hoạt động cleaner chung. Sách đề xuất logger <code>kafka.log.LogCleaner</code>, <code>kafka.log.Cleaner</code> và <code>kafka.log.LogCleanerManager</code> ở DEBUG để xem partition, kích thước và số message đang compact; ở workload bình thường, lượng log này có thể chấp nhận được, nhưng hãy xác minh volume trước khi bật.

Khi cần truy dấu từng request, <code>kafka.request.logger</code> ở DEBUG ghi endpoint, timing và summary; TRACE bổ sung topic/partition nhưng không ghi message payload theo mô tả của sách. Logger này có thể tạo lượng log rất lớn, vì vậy chỉ bật trong cửa sổ điều tra có người chịu trách nhiệm tắt, giới hạn quyền đọc và đặt giới hạn disk/retention. Log chứa endpoint và metadata vận hành nên cũng cần được bảo vệ.

Metric cho biết một rate hay latency đã đổi; log giúp tìm sự kiện cụ thể đứng trước thay đổi đó. Audit log quan trọng nên được gửi tới nơi mà người xâm nhập không thể xóa chỉ bằng cách xóa disk broker.

## 32. Producer metric cho thấy lỗi, buffer và thời gian broker phản hồi

Broker chỉ thấy request đã tới server; nó không thấy record còn nằm trong buffer phía ứng dụng. Vì vậy, muốn biết producer có gửi được dữ liệu hay đang chờ ở đâu, phải nhìn metric ngay trên client. Chương này dùng Java client chính thức làm ví dụ; thư viện của ngôn ngữ khác có thể đặt tên và xuất metric khác.

Table 13-19 chia MBean producer thành ba phạm vi. Sách thay giá trị thật bằng placeholder để dễ đọc:

| Phạm vi | MBean theo ví dụ trong sách |
|---|---|
| Toàn producer | <code>kafka.producer:type=producer-metrics,client-id=CLIENTID</code> |
| Theo broker node | <code>kafka.producer:type=producer-node-metrics,client-id=CLIENTID,node-id=node-BROKERID</code> |
| Theo topic | <code>kafka.producer:type=producer-topic-metrics,client-id=CLIENTID,topic=TOPICNAME</code> |

Các MBean mới gom nhiều thuộc tính vào ít bean hơn. Cách này giảm số chuỗi thời gian phải quản lý, nhưng trung bình tổng thể có thể che một broker hoặc topic bất thường. Phiên bản producer Java cũ trong sách có thêm percentile và moving average, nhưng không còn được hỗ trợ; đừng phụ thuộc vào cấu trúc bean của phiên bản đó khi làm dashboard mới.

Trước hết hãy phân biệt bốn câu hỏi khác nhau:

| Metric | Nó đo gì | Cách đọc |
|---|---|---|
| <code>record-error-rate</code> | Tốc độ gửi record kết thúc bằng lỗi | Sách khuyến nghị mong đợi bằng 0. Nếu khác 0, tìm callback/future và nguyên nhân lỗi; trong đường gửi thông thường, lỗi xuất hiện sau khi retry/backoff đã cạn có nghĩa producer không giao được record. |
| <code>record-retry-rate</code> | Tốc độ gửi lại record | Retry là cơ chế hồi phục bình thường nên không phải mọi retry đều là sự cố. Xem xu hướng, lỗi cuối cùng và latency đi kèm. |
| <code>request-latency-avg</code> | Thời gian request đi từ producer tới broker và phản hồi được quan sát ở client | Lập baseline theo workload. Đây là latency request, không phải toàn bộ thời gian từ lúc ứng dụng tạo record đến khi nghiệp vụ hoàn tất. |
| <code>record-queue-time-avg</code> | Thời gian batch nằm trong send buffer trước khi được gửi | Metric tăng có thể phản ánh chờ gom batch hoặc sender bị nghẽn; nó nằm phía client, không phải thời gian xử lý trên broker. |

Producer còn có các rate với đơn vị khác nhau. Trong ví dụ của sách, <code>outgoing-byte-rate</code> biểu diễn byte/giây, <code>record-send-rate</code> là record/giây, còn <code>request-rate</code> là request/giây. Tài liệu Kafka 4.4 đặt <code>outgoing-byte-rate</code> ở phạm vi node và <code>byte-rate</code> ở phạm vi topic. Một request có thể chứa nhiều batch, và mỗi batch chứa record của một topic-partition. Do đó ba đường này không thể thay thế nhau: request rate giảm trong khi record rate giữ nguyên có thể đơn giản là batch hiệu quả hơn.

Các metric kích thước giúp giải thích quan hệ ấy: <code>request-size-avg</code> là kích thước request; <code>batch-size-avg</code> là kích thước trung bình của một batch cho một partition; <code>record-size-avg</code> là kích thước record; <code>records-per-request-avg</code> là số record trung bình trong request. Nếu cần tune throughput hoặc latency, đọc chúng cùng nhau thay vì tối ưu một con số đơn lẻ.

Sau <code>send()</code>, producer thường chờ một trong hai điều kiện để đóng batch hiện tại: batch đạt <code>batch.size</code>, hoặc đã chờ đủ <code>linger.ms</code>. <code>record-queue-time-avg</code> giúp thấy phần chờ này và đánh giá đánh đổi giữa gom batch với latency. Nó không cho biết một record đã được xử lý xong ở downstream.

Metric theo broker hữu ích khi request latency hoặc kết nối chỉ xấu ở một node. Các rate byte/request có thể đổi theo partition leader và trạng thái cluster, vì vậy không có một “giá trị đúng” cố định cho từng broker. Metric theo topic giúp tìm topic đang lỗi hoặc phát sinh traffic, nhưng chỉ đáng thu thường xuyên khi producer làm việc với một số topic vừa phải; một MirrorMaker ghi hàng trăm hay hàng nghìn topic sẽ tạo cardinality và alert khó quản lý. Dùng phạm vi chi tiết để điều tra, còn dashboard thường trực nên bắt đầu bằng tín hiệu tổng producer và các topic quan trọng.

Ở Kafka 4.4, tài liệu hiện hành vẫn phân biệt producer toàn cục, theo node và theo topic; các tín hiệu tương ứng có thể gồm <code>record-error-rate</code>, <code>record-retry-rate</code>, <code>record-queue-time-avg</code>, <code>request-latency-avg</code>, <code>produce-throttle-time-avg</code>, batch size, buffer availability và waiting threads. Tên, phạm vi và cách xuất phụ thuộc client version; hãy kiểm tra chính client đang chạy trước khi tạo alert.

## 33. Consumer metric mô tả fetch, xử lý, commit và thay đổi group

Table 13-20 chia metric consumer thành năm phạm vi. Phạm vi cho biết nơi đo; nó không tự nói rằng metric đó phù hợp làm cảnh báo:

| Phạm vi | MBean theo ví dụ trong sách | Dùng để xem |
|---|---|---|
| Consumer tổng thể | <code>kafka.consumer:type=consumer-metrics,client-id=CLIENTID</code> | Hoạt động client và một số chi tiết network thấp hơn. |
| Fetch manager | <code>kafka.consumer:type=consumer-fetch-manager-metrics,client-id=CLIENTID</code> | Byte, record, request và kích thước fetch của toàn consumer. |
| Theo topic | Cùng fetch-manager MBean, thêm <code>topic=TOPICNAME</code> | Tách traffic của từng topic khi một client consume nhiều topic. |
| Theo broker node | <code>kafka.consumer:type=consumer-node-metrics,client-id=CLIENTID,node-id=node-BROKERID</code> | Khoanh vùng request hoặc kết nối tới một broker. |
| Coordinator | <code>kafka.consumer:type=consumer-coordinator-metrics,client-id=CLIENTID</code> | Theo dõi hoạt động group như commit, heartbeat và đồng bộ/rebalance. |

Với câu hỏi “consumer đang lấy dữ liệu với tốc độ nào?”, fetch manager thường hữu ích hơn bean tổng thể. <code>bytes-consumed-rate</code> cho byte/giây; <code>records-consumed-rate</code> cho record/giây; <code>fetch-rate</code> cho request/giây; <code>fetch-size-avg</code> cho byte trung bình mỗi fetch; <code>records-per-request-avg</code> cho số record trung bình mỗi request. Consumer không có metric <code>record-size-avg</code> tương đương producer; nếu cần kích thước record trung bình, phải suy ra cẩn thận từ các rate/counter cùng cửa sổ hoặc đo sau khi ứng dụng nhận record.

<code>fetch-latency-avg</code> là thời gian request fetch. Đừng tự động coi nó là thời gian broker bị nghẽn: <code>fetch.min.bytes</code> và <code>fetch.max.wait.ms</code> ảnh hưởng thời gian chờ trước khi trả lời fetch từ local log. Trong Kafka 4.4, <code>fetch.max.wait.ms</code> không điều khiển thời gian chờ của remote fetch; cấu hình phía broker <code>remote.fetch.max.wait.ms</code> xử lý phạm vi đó. Với topic đều và nhiều record, metric có thể hữu ích để điều tra; với topic thưa, một lần fetch có thể trả nhanh khi có dữ liệu nhưng lần khác chờ đến giới hạn cấu hình. Hãy so nó với traffic, fetch size, throttle và baseline của chính workload.

Metric <code>records-lag-max</code> trên fetch manager có vẻ tiện nhưng có hai giới hạn: nó phản ánh partition lag lớn nhất trong cửa sổ cho vị trí hiện tại mà client quan sát được, không phải offset đã commit; đồng thời chỉ tồn tại khi consumer còn chạy và cập nhật metric. Nếu client chết hoặc ngừng scrape, số cuối cùng có thể cũ. Dùng nó để debug phía client, nhưng theo dõi lag bên ngoài bằng broker end offset và committed offset nếu cần biết tiến độ group bền vững. Khi chưa có hệ thống ngoài, metric này là phương án dự phòng chứ không phải phép đo đầy đủ.

Không nên đặt cảnh báo “consume rate phải luôn lớn hơn X” nếu chưa biết producer có việc hay không. Kafka tách producer và consumer: producer có thể ngừng gửi hợp lệ, khiến consumer rate về 0 mà không có lỗi. So input rate, consumer rate, committed lag/age, assignment và mục tiêu freshness trước khi kết luận.

Metric theo broker và topic chủ yếu dành cho khoanh vùng. <code>request-latency-avg</code> theo broker có thể giúp phát hiện một kết nối chậm; incoming bytes/request rate cho thấy client đang đọc từ broker nào. Metric topic hữu ích khi client đọc nhiều topic; nếu chỉ đọc một topic, chúng lặp lại fetch-manager signal, còn nếu đọc hàng nghìn topic thì cardinality khiến dashboard và threshold khó duy trì. Khi cần topic-level drill-down, ưu tiên bytes/records consumed và fetch size, rồi chỉ thu thập cho phạm vi có câu hỏi điều tra cụ thể.

Ở Kafka 4.4, bộ Java consumer hiện có các nhóm metric riêng cho poll, fetch, coordinator, per-broker và per-topic; ví dụ gồm <code>time-between-poll-avg</code>, <code>poll-idle-ratio-avg</code>, commit/rebalance timing, <code>fetch-latency-avg</code>, <code>records-consumed-rate</code> và lag theo vị trí hiện tại. Tên cụ thể thay đổi theo phiên bản và group protocol. Hãy xác nhận ngữ nghĩa trước khi ghép các metric thành một cảnh báo.

## 34. Poll, xử lý, commit và rebalance đều có thể làm tiến độ dừng lại

Consumer gọi <code>poll()</code> để nhận record và duy trì tư cách thành viên trong group. Nếu công việc ứng dụng chặn polling thread quá lâu, client có thể trễ nhịp poll hoặc kích hoạt rebalance, tùy group protocol và giới hạn cấu hình. Trong lúc rebalance, consumer có thể tạm dừng xử lý khi partition được chuyển giữa các member.

So sánh thời gian giữa các lần poll, poll idle ratio, thời gian xử lý, heartbeat response time, tần suất/thời lượng sync hoặc rebalance, commit latency và số partition được giao. Rebalance lặp lại có thể khiến consumer trông chậm ngay cả khi từng bước xử lý rất nhanh.

Coordinator theo dõi thành viên group qua join và heartbeat, rồi điều phối việc gán partition. Trong ví dụ của sách, <code>sync-time-avg</code> đo thời gian sync trung bình và <code>sync-rate</code> đếm số sync mỗi giây; với group ổn định, sync rate thường gần 0, còn spike cần được đối chiếu với việc member vào/ra, triển khai hoặc thay đổi assignment. Offset commit cũng đi qua coordinator và được lưu như record trong <code>__consumer_offsets</code>; theo dõi <code>commit-latency-avg</code> theo baseline. <code>assigned-partitions</code> đếm partition của từng consumer instance. So các member với nhau để thấy mất cân bằng, nhưng số partition bằng nhau không chứng minh lượng việc bằng nhau nếu key/traffic bị skew. Tên và chi tiết metric coordinator thay đổi theo group protocol.

Đừng suy ra ứng dụng đã hoàn tất chỉ vì record rời broker. Hãy đo đúng bước nghiệp vụ cần đạt, như database commit hoặc downstream acknowledgement, và giữ offset-commit policy nhất quán với bước đó.

## 35. Quota throttling là trì hoãn có chủ ý, không nhất thiết là lỗi request

Quota Kafka giới hạn lượng traffic hoặc phần request một client/user được dùng. Broker có thể giữ response lại để client nằm trong quota mà không trả một error code thông thường ghi rõ “bị throttle”. Theo dõi <code>produce-throttle-time-avg</code> phía producer và <code>fetch-throttle-time-avg</code> phía consumer.

Nếu throttle time tăng cùng lúc throughput client chững lại, hãy kiểm tra quota hiệu lực và đối tượng quota áp dụng trước khi thêm broker. Quota bảo vệ tài nguyên dùng chung; tăng quota có thể chỉ chuyển nghẽn sang disk, network hoặc tenant khác. Ngược lại, quota thấp ngoài dự kiến có thể khiến broker khỏe trông như consumer chậm.

Bảng 13-21 của sách ánh xạ hai tín hiệu client tới bean cụ thể: consumer <code>fetch-throttle-time-avg</code> nằm trong fetch-manager MBean; producer <code>produce-throttle-time-avg</code> nằm trong producer metrics MBean. Thu metric đó an toàn cả khi quota hiện chưa bật; nó giúp nhận ra policy mới được áp dụng. Trong Kafka hiện hành, mặc định client không bị giới hạn quota, còn quota có thể áp dụng theo user, client ID hoặc cặp user/client ID; ngoài bandwidth, Kafka 4.4 còn có request quota theo phần trăm thời gian xử lý.

Ghi lại client ID/principal và phạm vi quota để người vận hành nối được tín hiệu throttle với policy đã tạo ra nó. Giá trị throttle cho biết client bị trì hoãn, không tự cho biết quota nào hiệu lực hay ai đã đổi policy.

## 36. Consumer lag là chênh lệch offset của một group và một partition

Với partition <code>orders-7</code>, hãy so committed next offset của group với log end offset của partition. Chênh lệch là một phép đo lag theo offset. Cần làm vậy cho từng partition mà group đọc; trung bình theo topic có thể che partition tụt lại xa nhất.

Kafka CLI hiển thị các trường như CURRENT-OFFSET, LOG-END-OFFSET và LAG khi mô tả consumer group. Đây là cách hữu ích để điều tra và để một monitor bên ngoài so trạng thái broker với trạng thái commit của group. Trong Kafka 4.4, consumer dùng consumer group protocol mới cũng có thể làm thay đổi quyền DESCRIBE cần cấp cho công cụ quản trị.

Compaction và khoảng trống offset khiến chênh lệch này không luôn bằng đúng số record còn đọc được. Hãy ghi rõ đơn vị và nguồn đo để mọi người hiểu con số biểu diễn gì.

## 37. Metric lag của consumer không giống lag từ committed offset

Java consumer phát metric <code>records-lag-max</code>, tức lag lớn nhất trên các partition mà client quan sát. Tài liệu Kafka hiện hành nói rõ metric này dựa trên **current position**, không phải committed offset. Nó cũng do consumer tự phát, vì thế có thể ngừng cập nhật nếu client treo hoặc offline.

Current position có thể tiến lên khi record đã được fetch, trước khi ứng dụng xử lý/commit xong. Vì thế client có thể báo lag thấp trong khi committed offset còn cách log end khá xa. Nếu consumer chết, metric cũ cũng không giúp monitor bên ngoài biết process đã dừng.

Dùng metric client để hiểu góc nhìn fetch của client đang chạy; dùng group-offset view bên ngoài khi câu hỏi là “checkpoint đã lưu còn cách log end bao xa?”. Không phép đo nào trong hai phép đo tự đo được độ mới nghiệp vụ.

## 38. Lag count và tuổi record trả lời hai câu hỏi khác nhau

Lag count đo khoảng cách offset. Tuổi hoặc freshness đo thời gian trôi qua từ một mốc sự kiện tới một mốc xử lý được định nghĩa rõ. Mười nghìn record có thể là vài mili giây ở topic bận nhưng là nhiều giờ ở topic ít traffic.

Nêu rõ timestamp nào được dùng: event time từ producer, thời điểm broker nhận/append, thời điểm consumer xử lý hay thời điểm hoàn tất downstream. Đồng hồ producer có thể lệch; event-time có thể được ghi lùi; sự kiện đến muộn vẫn có timestamp nghiệp vụ cũ dù hệ thống xử lý nhanh.

Nếu lời hứa với người dùng là dữ liệu phải mới, hãy đo tuổi tại thời điểm dữ liệu dùng được. Nếu chẩn đoán capacity, lag và rate thường hữu ích hơn. Giữ hai tín hiệu riêng thay vì đổi record count ra phút mà không có mô hình traffic.

## 39. Tốc độ tăng và thời gian bắt kịp cho biết group có hồi phục không

Gọi input rate là <code>λ</code> record/giây và processing rate thành công là <code>μ</code>. Khi <code>λ &gt; μ</code>, lag tăng xấp xỉ <code>λ − μ</code>. Nếu sau đó processing nhanh hơn input và hai rate ổn định, thời gian bắt kịp ước tính là:

<code>backlog ÷ (μ − λ)</code>

Đây là ước tính để lập kế hoạch, không phải thời hạn bảo đảm. Skew giữa partition, kích thước record thay đổi, batch, rebalance, retry, downstream latency, retention và producer burst đều có thể làm phép tính trung bình sai lệch.

Vẽ lag slope cùng input rate, processed/committed rate và record age. Backlog lớn nhưng đang giảm khác với backlog nhỏ nhưng tiếp tục tăng.

## 40. Partition skew có thể làm trung bình của group đánh lừa

Partition là đơn vị song song của consumer. Nếu một key tạo phần lớn record ở một partition, consumer khác có thể nhàn trong khi lag partition đó tăng. Tổng records/giây vẫn ổn nhưng một partition nóng đang tụt lại.

Kiểm tra lag và age từng partition, input/consume rate theo partition nếu có, phân phối key và số partition được giao cho từng member. So sánh partition bận nhất với các partition còn lại. Vấn đề key/routing cần cách xử lý khác với thiếu capacity toàn cluster.

Thêm consumer chỉ có ích khi còn partition chưa được giao và công việc chạy song song được. Trong một consumer group, mỗi partition chỉ được giao cho tối đa một member tại một thời điểm.

## 41. Lag thấp vẫn có thể đi cùng dữ liệu cũ, thiếu hoặc sai

Consumer có thể commit offset trước khi xử lý nghiệp vụ bền vững, bỏ qua một đoạn sau khi operator reset offset, gửi poison record sang dead-letter path, hoặc đọc nhầm topic. Khi đó offset lag thấp không chứng minh mọi sự kiện cần thiết đã đi vào đúng trạng thái nghiệp vụ.

Consumer cũng có thể không nhận được input: lag bằng zero nhưng producer đã âm thầm dừng. Nếu “không có sự kiện mới” cũng là lỗi, hãy theo dõi input activity và synthetic end-to-end check.

Correctness và freshness cần tín hiệu ứng dụng: số lượng từ source tới result, outcome xử lý, tuổi khi hoàn tất, tỷ lệ duplicate/replay và đối soát business state. Theo dõi offset là cần nhưng chưa đủ.

## 42. Monitor lag bên ngoài vẫn nhìn được consumer đã dừng

Một process riêng có thể so committed offset của mỗi group với log end offset phía broker ngay cả khi client consumer không phát metric. Nó cho góc nhìn ổn định trên các partition, nhưng có thể tạo nhiều time series và nhiều request Admin API nếu cluster có hàng nghìn partition.

Sách giới thiệu Burrow như một ví dụ đánh giá tiến độ và báo trạng thái group như khỏe, tụt lại hoặc đứng hẳn. Thay vì chỉ so lag với một ngưỡng cố định, Burrow lấy lịch sử commit của từng partition, đối chiếu với head offset phía broker, rồi xem offset và lag chuyển động thế nào qua một cửa sổ thời gian. Nhờ vậy nó có thể phân biệt consumer vẫn tiến nhưng chậm với consumer không tiến nữa; trạng thái cần đủ lịch sử nên lúc monitor mới khởi động kết quả có thể chưa hoàn chỉnh.

Burrow là công cụ riêng, không phải thành phần tích hợp của Kafka. README hiện hành của dự án vẫn mô tả nó là dịch vụ kiểm tra consumer lag; trước khi triển khai, xác minh release, quyền Kafka cần thiết theo phiên bản và cách cấu hình, tương thích protocol, cùng cách nó xử lý topic/group đã xóa. Ý tưởng bền vững là đánh giá tiến triển theo thời gian trên mỗi partition, không áp một ngưỡng lag toàn cục cho mọi topic có tốc độ khác nhau.

Kafka consumer-group CLI hữu ích cho điều tra tại một thời điểm. Monitoring liên tục cần chu kỳ polling an toàn, quyền truy cập phù hợp, xử lý trạng thái trong lúc rebalance và cách phân biệt group mới/rỗng với group đã chết. Với hàng chục nghìn partition, phép so offset cho từng partition cũng tạo tải API, cardinality và chi phí lưu trữ; đo ở tần suất đủ phát hiện sự cố nhưng không biến monitor thành tải mới lên cluster. Khi công cụ vừa khởi động và chưa có đủ lịch sử, đánh dấu kết quả chưa hoàn chỉnh thay vì lập tức báo consumer stalled.

## 43. Synthetic produce/consume kiểm tra đường đi mà client thực sự dùng

Synthetic monitor có thể định kỳ ghi một canary record nhận diện được rồi xác nhận consumer đọc nó trong thời hạn đặt ra. Nó kiểm tra nhiều chặng hơn health metric của process broker: DNS/listener, authentication, authorization, produce, replication theo cấu hình và consume. Mục tiêu là trả lời hai câu hỏi từ góc nhìn client: có ghi được vào cluster không, và có đọc được dữ liệu ra không? Một broker có thể báo khỏe trong khi client không qua được listener hoặc quyền truy cập.

Không mặc định bơm traffic thử vào mọi topic nghiệp vụ. Một topic canary và consumer group riêng giảm rủi ro, nhưng partition và vị trí broker của chúng phải bao phủ những đường đi cần kiểm tra. Lưu timestamp và thời gian end-to-end để đo freshness.

Sách dùng Xinfra Monitor (trước đây gọi là Kafka Monitor) làm ví dụ: nó liên tục produce rồi consume qua topic được phân bố trên cluster, để đo availability theo broker và latency đầu-cuối. README dự án hiện còn mô tả các số liệu tổng hợp như produce/consume availability, offset-commit availability/latency và message-loss rate. Đây là công cụ độc lập, không phải tính năng Kafka; một canary kiểm tra được tuyến nó đi qua, không chứng minh mọi topic, partition hay xử lý nghiệp vụ đều đúng.

Synthetic monitor nên độc lập với data path của Kafka. Đồng thời tính tới credential, cleanup/retention, kiểm tra trùng và tình huống chính hệ thống monitoring không hoạt động.

## 44. Ví dụ: lag tăng dù CPU broker vẫn thấp

Giả sử topic đơn hàng có sáu partition. Producer ghi khoảng 600 record/giây, phân bố đều. Consumer group có ba member đang hoạt động, mỗi member nhận hai partition. Committed offset lag tăng khoảng 450 record/giây, trong khi broker CPU, network, disk wait và request queue vẫn nằm trong baseline.

Consumer fetch record rồi ghi từng record một vào database downstream. Thời gian phản hồi database tăng từ 4 ms lên 20 ms; tốc độ xử lý của mỗi consumer thấp hơn input được giao. CPU broker vẫn thấp vì điểm chờ nằm sau Kafka, không phải ở phép tính của broker.

So lag/age đã commit theo partition với input và processed rate, partition assignment, poll/processing time, database latency, fetch throttling, commit latency và rebalance. Nếu partition đã được gán và consumer dành thời gian chờ database, thêm broker Kafka không sửa được nút thắt.

## 45. Chỉ đổi một điều kiện rồi dự đoán kết quả

Giờ chỉ đổi một điều kiện trong ví dụ: database hồi phục về thời gian phản hồi 4 ms trước đó; producer rate và số partition giữ nguyên. Mỗi consumer có thể xử lý nhanh hơn input của hai partition mình nhận. Group sẽ bắt đầu giảm backlog; thời gian bắt kịp phụ thuộc phần throughput vượt input, không phụ thuộc CPU broker có tăng hay không.

Nếu ngược lại group đã có một member cho mỗi partition mà từng lần ghi database vẫn chậm, thêm consumer instance không tạo thêm partition assignment. Thử tiếp batching, concurrency hoặc giảm chi phí xử lý downstream, đồng thời giữ đúng yêu cầu ordering và idempotency.

Một thử nghiệm có kiểm soát chỉ đổi một yếu tố theo giả thuyết rồi ghi lại metric nào đáng lẽ phải chuyển động. Nếu consumer throughput tăng nhưng committed lag không giảm, kiểm tra commit, quyền sở hữu offset, rebalance hoặc phạm vi topic/group của metric.

## 46. Trình tự thực tế để tìm đúng điểm nghẽn
1. Xác nhận triệu chứng người dùng và SLI: khả dụng khi produce, request latency, độ mới dữ liệu hay correctness.
2. Kiểm tra đường monitoring còn sống; so synthetic check với telemetry broker/client và hệ thống cảnh báo độc lập. Kiểm tra synthetic theo broker/đường đi cần bảo vệ, nhưng không bơm traffic thử vào mọi topic nghiệp vụ.
3. Phân loại phạm vi: một broker, cluster quá tải, controller/quorum, topic/partition hay consumer group.
4. So lag theo group/partition, offset distance, record age, input rate, processed/committed rate và độ dốc backlog.
5. Kiểm tra client assignment, poll/commit/rebalance và các chặng client: producer queue/error/retry/request latency; consumer fetch rate/size/latency, commit/rebalance và lag đã commit bên ngoài. Nếu throughput chững, so <code>produce-throttle-time-avg</code>/<code>fetch-throttle-time-avg</code> với quota theo principal/client ID trước khi thêm capacity. Nếu nghi cluster, đối chiếu request queue/latency và idle ratio.
6. Khi URP xuất hiện trên nhiều broker, liệt kê partition bị ảnh hưởng và tìm broker replica chung; nếu không có, so resource và traffic toàn cluster.
7. Kiểm tra OS/hardware, disk/network, broker outlier, ISR/URP và controller/quorum metric đúng phiên bản. Nếu có offline partition, xem đó là sự cố khẩn cấp; truy ra topic, replica và ISR trước khi tác động.
8. Với latency, so request rate và tail của TotalTime theo từng request type, rồi lần qua queue/local/remote/throttle/response phases. Đối chiếu GC pause, open/max file descriptor, disk wait và network để xem chậm xảy ra ở JVM, host hay broker. Ở client, tách producer queue time khỏi broker request latency; với consumer, đọc fetch latency cùng fetch size, traffic và cấu hình wait.
9. Dùng metric để khoanh thời điểm; dùng broker/client log trong cửa sổ debug có giới hạn để tìm sự kiện. Tạo giả thuyết phân biệt được, đổi một điều kiện trong phạm vi phù hợp, theo dõi tín hiệu dự kiến rồi giữ đường rollback.

Với một broker có handler idle thấp, tách network I/O thread khỏi request-handler pool, rồi so queue, request latency, disk/network và message-conversion time. Với lệch tải, so bytes-in, bytes-out, messages-in, PartitionCount và LeaderCount trên cùng cửa sổ; ghi rõ bytes-out có tính replication không.

Đi từ tác động người dùng tới phạm vi rồi mới tới thành phần giúp tránh xem dashboard broker như lăng kính duy nhất.

## 47. Tự kiểm tra: CPU broker thấp có đủ để kết luận còn capacity không?

CPU broker vẫn thấp nhưng consumer lag tăng. Có nên thêm broker ngay không?

**Lời giải:** Chưa. CPU broker chỉ đo một tài nguyên và một đoạn của đường đi. Hãy so request latency/queue, disk và network, broker throttle, input/processed rate phía consumer, lag và age theo partition, assigned partitions, poll/commit/rebalance metric và thời gian xử lý downstream. Nếu broker khỏe nhưng consumer hoặc service downstream chậm, thêm broker khó cải thiện tình hình.

Một tình huống khác: nhiều broker báo URP. Trước khi kết luận toàn cluster quá tải, hãy tìm gì trong danh sách partition bị ảnh hưởng?

**Lời giải:** Tìm broker replica xuất hiện lặp lại. Nếu một broker là điểm chung, kiểm tra disk, network, phần cứng và process của nó trước; nếu không có điểm chung, đối chiếu resource, traffic và replication throughput trên nhiều broker để kiểm tra giả thuyết cluster-wide.

Request-handler idle ratio xuống 8%. Có nên lập tức tăng số thread lên gấp đôi?

**Lời giải:** Chưa. Con số thấp báo pool đang bận nhưng chưa chỉ ra vì sao. Tách request queue khỏi thời gian xử lý, kiểm tra network thread, CPU, disk, conversion, tải produce/fetch và các request đang chờ điều kiện. Ngưỡng 20%/10% trong sách và gợi ý CPU-count là heuristics theo thời điểm xuất bản; đo dưới tải thực và thay đổi có kiểm soát trước khi tăng pool.

## 48. Tự kiểm tra: vì sao client lag bằng zero nhưng committed lag còn cao?

Consumer fetch một batch lớn, current position tiến lên nhưng xử lý ứng dụng chậm và chỉ commit offset sau khi xong batch. Hai phép đo có thể cho kết quả nào?

**Lời giải:** Client <code>records-lag-max</code> có thể thấp vì nó dựa trên current position. Góc nhìn group bên ngoài vẫn có thể cho committed-offset lag lớn. Ứng dụng cũng có thể còn nhiều record đã fetch đang chờ trong memory. Hãy so current/committed position với application queue depth, completion rate và record age.

## 49. Câu hỏi vận dụng: consumer chậm hay partition chưa đủ?

So số consumer member đang hoạt động với số partition được giao, không chỉ đếm số pod. Kiểm tra input rate, committed lag và age theo partition, processing time, poll behavior, downstream latency, fetch throttle và rebalance event. Nếu có consumer không nhận partition hoặc một số partition nóng còn phần khác nhàn, assignment/key skew đang giới hạn song song. Nếu mọi partition đã được giao và processing time bị chi phối bởi downstream wait, chỉ tăng partition chưa chắc giúp.

Thêm partition có thể tăng parallelism nhưng cũng đổi cách key ánh xạ sang partition, ảnh hưởng ordering, storage, metadata load và downstream work. Trước khi đổi hình dạng topic, xác minh contract ordering và chiến lược partition.

## 50. Tóm tắt

Monitoring Kafka cần nối trải nghiệm client với broker, client library, hệ điều hành, log và kiểm tra synthetic. SLI/SLO định nghĩa điều gì quan trọng; metric chi tiết giải thích vì sao. URP, request latency, ISR, disk, network, JVM, producer, consumer và quota là tín hiệu để phân loại vấn đề, không phải danh sách alert vô điều kiện.

Consumer lag là khoảng cách offset cho một group/partition; record age đo độ trễ theo thời gian. Client <code>records-lag-max</code> hiện dựa trên current position chứ không phải committed offset, nên hãy dùng external group-offset monitoring khi cần biết checkpoint đã lưu cách log end bao xa. Không metric nào tự chứng minh dữ liệu đúng, mới hoặc đã hoàn tất nghiệp vụ.

Nguồn sách: *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 13, PDF pp.533–595. Đã kiểm tra trực quan các bảng 13-1 đến 13-21; chương này không có hình minh họa. Đối chiếu Kafka 4.4: [Monitoring](https://kafka.apache.org/44/operations/monitoring/), [Message Format](https://kafka.apache.org/44/implementation/message-format/), [Basic Kafka Operations](https://kafka.apache.org/44/operations/basic-kafka-operations/), [Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/), [Producer Configs](https://kafka.apache.org/44/configuration/producer-configs/), [Consumer Configs](https://kafka.apache.org/44/configuration/consumer-configs/), [KRaft Operations](https://kafka.apache.org/44/operations/kraft/), [Security Model](https://kafka.apache.org/44/security/security-model/), cùng [OpenTelemetry Metrics](https://opentelemetry.io/docs/specs/otel/metrics/) và [Metrics SDK](https://opentelemetry.io/docs/specs/otel/metrics/sdk/). Tên metric, cách phát và group protocol phụ thuộc phiên bản. Đối chiếu JVM/OS: [GarbageCollectorMXBean Java SE 25](https://docs.oracle.com/en/java/javase/25/docs/api/java.management/java/lang/management/GarbageCollectorMXBean.html), [JDK GC extension](https://docs.oracle.com/en/java/javase/25/docs/api/jdk.management/com/sun/management/GarbageCollectorMXBean.html), [GC notifications](https://docs.oracle.com/en/java/javase/25/docs/api/jdk.management/com/sun/management/GarbageCollectionNotificationInfo.html), [UnixOperatingSystemMXBean](https://docs.oracle.com/en/java/javase/25/docs/api/jdk.management/com/sun/management/UnixOperatingSystemMXBean.html) và [Linux /proc documentation](https://docs.kernel.org/7.0/filesystems/proc.html). Burrow và Xinfra Monitor: [mã nguồn Burrow](https://github.com/linkedin/Burrow), [mã nguồn Xinfra Monitor](https://github.com/linkedin/kafka-monitor). Các ví dụ CLI và số liệu trong bài chỉ để giải thích; không có cluster Kafka nào được chạy.

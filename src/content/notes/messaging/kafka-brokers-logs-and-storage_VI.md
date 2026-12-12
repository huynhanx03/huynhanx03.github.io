---
title: "Broker, log segment và lưu trữ trong Kafka"
category: "Messaging"
tags: ["kafka", "broker", "storage", "log", "compaction"]
description: "Theo một record qua broker, request, segment và index để hiểu Kafka ghi, đọc, giữ, xóa và nén dữ liệu ra sao."
updated: 2026-11-12
translationKey: "messaging/kafka-brokers-logs-and-storage"
draft: false
---

Ở bài [record, topic, partition và offset](/vi/notes/messaging/kafka-records-topics-partitions-and-offsets/), ta đã xác định vị trí của một record bằng topic, partition và offset. Bài này đi tiếp vào bên trong broker: request được chuyển đến đâu, record được nối vào file nào, index giúp tìm lại nó ra sao, và lúc nào dữ liệu cũ thật sự biến mất.

Ta sẽ dùng một topic giả lập tên **parcel-state** để theo dõi trạng thái giao hàng. Mọi số offset, kích thước file và mốc thời gian trong ví dụ đều là dữ liệu minh họa, không phải output của Kafka đang chạy. Phần giải thích cơ chế dựa trên Kafka: The Definitive Guide, ấn bản thứ hai, chương 6. Các chi tiết phụ thuộc phiên bản được đối chiếu riêng với tài liệu Apache Kafka 4.4.

## 1. Theo một record từ producer tới file log

Một producer gửi record tới broker đang giữ leader của partition. Broker kiểm tra request, nối batch vào log cục bộ, cập nhật metadata cần thiết rồi trả lời theo cấu hình acknowledgement. Consumer sau đó gửi fetch request với partition và vị trí muốn đọc. Broker tìm segment chứa vị trí đó, đọc dữ liệu rồi trả về một lượng dữ liệu được giới hạn trong request.

```text
producer
   │ produce
   ▼
leader broker ── append ──► active segment
   │                           │
   │ fetch(offset)             ├── offset index
   ▼                           └── time index
consumer ◄── records
```

Sơ đồ chỉ mô tả đường đi khái quát. Replication, quyền truy cập, transaction, nén và phiên bản protocol có thể thêm bước hoặc giới hạn. Ta sẽ tách từng phần để thấy điều gì xảy ra trước và sau thao tác ghi.

## 2. Broker giữ một phần công việc của cluster

Một Kafka cluster gồm nhiều broker. Mỗi broker nhận request từ client và lưu các replica của nhiều partition. Vì một partition có thể có replica trên nhiều broker, một broker vừa có thể dẫn đầu một số partition vừa làm follower cho những partition khác.

Broker không phải một “hàng đợi” chung cho toàn cluster. Dữ liệu nằm trong các log riêng theo từng partition replica. Khi client ghi hoặc đọc, metadata cho biết broker nào đang giữ leader của partition liên quan; chi tiết địa chỉ dữ liệu đã được giải thích ở bài [Record, topic, partition và offset](/vi/notes/messaging/kafka-records-topics-partitions-and-offsets/).

## 3. Broker rời cluster không làm mất ngay danh tính của nó

Node membership cho biết broker nào hiện diện. Nó không tự nó chứng minh dữ liệu trên broker còn đầy đủ hoặc replica đã bắt kịp. Những câu hỏi về replica, tiến độ sao chép và lựa chọn leader cần xét thêm trạng thái replication.

Trong mô hình ZooKeeper của sách, broker tạo một ephemeral znode dưới `/brokers/ids` theo session của nó. Broker và controller theo dõi đường dẫn này; nếu process dừng, mạng bị chia cắt hoặc GC pause kéo dài khiến session hết hạn, ZooKeeper xóa node và cluster biết broker đã rời membership. Hai process cùng đăng ký một `broker.id` sẽ gặp xung đột vì node ấy đã tồn tại. Tuy vậy, replica assignment vẫn giữ broker ID. Một broker thay thế dùng lại ID có thể nhận lại các partition đã giao cho ID đó, nhưng membership không tự khôi phục dữ liệu nếu log trên đĩa đã mất.

## 4. Controller điều phối thay đổi của cluster

Trong mô hình được sách trình bày, một broker đóng vai trò controller. Controller theo dõi broker tham gia hoặc rời đi, lưu ý trạng thái replica, rồi quyết định partition nào cần leader mới. Các broker khác nhận cập nhật metadata để biết nơi gửi produce và fetch request.

Epoch của controller giúp broker từ chối thông điệp đến từ controller cũ. Hãy tưởng tượng controller A bị treo lâu, cluster đã bầu controller B, rồi A tỉnh lại và tiếp tục gửi lệnh. Số epoch cho phép các broker nhận ra A không còn là controller hiện hành. Khi broker rời cluster, controller chọn leader mới từ danh sách replica của partition, cập nhật trạng thái rồi gửi thông báo leadership tới các broker liên quan; nhiều partition trên cùng broker có thể được gộp trong request. Broker quay lại đưa replica lên follower trước để bắt kịp. Các bước này mô tả kiến trúc sách trình bày; cơ chế hiện tại dùng KRaft. Epoch ngăn thành phần lỗi thời tiếp tục điều phối.

Trong flow ZooKeeper cụ thể của chương 6, controller broker đầu tiên tạo ephemeral node `/controller`; các broker khác theo dõi node đó. Nếu session controller biến mất, một broker khác tạo node và nhận controller epoch cao hơn. Khi controller phát hiện broker rời cluster, nó ghi trạng thái leader mới vào ZooKeeper rồi gửi `LeaderAndIsr` theo batch tới các broker giữ replica, sau đó gửi `UpdateMetadata` để làm mới cache metadata ở broker. Những tên request và thứ tự này giải thích cách kiến trúc trong sách vận hành; chúng không phải hướng dẫn điều khiển của Kafka KRaft hiện hành.

## 5. KRaft chuyển metadata vào Kafka, không phải vào log nghiệp vụ

Sách mô tả KRaft như một thiết kế mới đang được phát triển. Trong Kafka hiện nay, KRaft là mô hình cluster dùng Raft quorum cho metadata; Kafka 4.0 đã loại bỏ chế độ ZooKeeper. Các chi tiết về quorum controller, metadata log và failover được dành cho bài KRaft riêng trong lộ trình.

Metadata log lưu các thay đổi về cluster như topic, partition, replica và cấu hình. Active controller điều phối metadata; các controller follower sao chép metadata log và làm hot standby. Broker lấy các thay đổi mới hơn theo offset rồi lưu metadata để lần khởi động sau không phải dựng lại mọi thứ từ đầu. Broker offline vẫn có thể còn đăng ký; broker online nhưng metadata quá cũ có thể bị fence để không phục vụ request bằng thông tin leader lỗi thời. Quorum và failover được dành cho W170. Metadata log khác log dữ liệu của topic: một bên ghi lịch sử cấu hình để broker thống nhất cluster state, bên kia chứa record do ứng dụng sản xuất. Cả hai cùng dùng ý tưởng log, nhưng không phải cùng dòng dữ liệu hay replication boundary. [Tài liệu nâng cấp Kafka 4.0](https://kafka.apache.org/40/getting-started/upgrade/) xác nhận Kafka 4.0 chỉ còn KRaft.

## 6. Mỗi partition replica có leader và follower

Một partition có một replica được chỉ định làm leader; các replica còn lại là follower. Producer gửi dữ liệu tới leader để mọi lần ghi của partition có một điểm điều phối. Follower lấy dữ liệu từ leader và duy trì bản sao riêng trên broker của mình. Nếu leader hỏng, một follower đủ điều kiện có thể được chọn làm leader mới; việc có replica không tự bảo đảm nó đã bắt kịp.

Vì vậy, “replication factor bằng ba” có nghĩa một partition có ba replica, không phải ba bản sao cùng nằm trên một broker. Bố trí broker, rack và trạng thái bắt kịp quyết định những replica nào có thể giúp partition tiếp tục hoạt động khi một broker gặp sự cố. Follower thường dùng để sao chép dữ liệu thay vì phục vụ client. KIP-392 bổ sung khả năng đọc từ follower để giảm lưu lượng liên rack: consumer gửi `client.rack`, còn broker dùng `broker.rack` và `replica.selector.class` để chọn replica ưu tiên. Kafka 4.4 mặc định vẫn chọn leader; broker có thể dùng selector khác để chọn follower phù hợp với vị trí client. Xem [KIP-392](https://cwiki.apache.org/confluence/spaces/KAFKA/pages/95653762/KIP-392+Allow+consumers+to+fetch+from+closest+replica), [cấu hình consumer Kafka 4.4](https://kafka.apache.org/44/configuration/consumer-configs/) và [cấu hình broker Kafka 4.4](https://kafka.apache.org/44/configuration/broker-configs/).

Đọc từ follower vẫn chỉ được trả record đã commit. Leader truyền high-water mark trong phản hồi fetch của replica; follower chỉ biết mốc này sau khi nhận phản hồi, nên có thể phục vụ record mới chậm hơn leader. Nếu client hỏi một offset mà follower chưa có hoặc chưa biết là đã commit, nó có thể cần retry hoặc đối chiếu lại với leader. Đọc gần client giảm chi phí mạng nhưng có thể tăng độ trễ; `client.rack` cũng không tự bảo đảm mọi lần đọc đều đi từ một rack cụ thể.

## 7. ISR và high-water mark giới hạn dữ liệu được xem là an toàn

Leader theo dõi tập replica đang bắt kịp, gọi là ISR. Follower gửi fetch request tới leader để lấy phần dữ liệu còn thiếu. Nếu một replica chậm hoặc ngừng liên lạc đủ lâu theo cấu hình, nó có thể rời ISR. Trong mô hình ISR truyền thống của sách, replica ngoài ISR không phải ứng viên leader thông thường; Kafka hiện có thêm tính năng Eligible Leader Replicas, nên việc bầu leader còn phụ thuộc phiên bản và cấu hình. Tài liệu [cấu hình broker Kafka 4.4](https://kafka.apache.org/44/configuration/broker-configs/) cũng ghi riêng tính năng Eligible Leader Replicas. Bài replication sẽ phân biệt các trường hợp này.

Follower gửi fetch theo offset kế tiếp cần lấy; qua chuỗi yêu cầu có thứ tự, leader theo dõi được follower đã tiến tới đâu. Sách dùng ví dụ follower không gửi fetch hoặc chưa bắt kịp leader trong hơn 10 giây thì bị xem là out of sync. Đây là ngưỡng của phiên bản sách, không phải mặc định hiện nay: Kafka 4.4 cấu hình `replica.lag.time.max.ms` với mặc định 30 giây. Ngưỡng này dựa trên thời gian không fetch hoặc chưa tới log end offset của leader, không phải một số record lag cố định. Chi tiết và hệ quả với ISR nằm trong [bài replication](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/).

High-water mark đánh dấu ranh giới record đã được các replica cần thiết xác nhận theo trạng thái hiện hành. Consumer bình thường chỉ đọc tới ranh giới an toàn này, tránh thấy một record mà leader cũ đã trả về nhưng replica được bầu lên sau đó lại không có. Số replica cần xác nhận, ISR và hành vi khi leader lỗi sẽ được phân tích đầy đủ trong bài replication; ở đây ta cần chúng để hiểu vì sao một fetch đôi khi chưa trả record vừa ghi.

## 8. Request đi qua broker theo nhiều tầng

Client và broker trao đổi bằng giao thức nhị phân trên TCP. Mỗi request có API key để xác định loại thao tác, API version để hai phiên bản client/broker hiểu đúng cấu trúc, correlation ID để ghép phản hồi với request và client ID để nhận diện nguồn trong log. Các client Java, Go hay ngôn ngữ khác dùng cùng giao thức này; xem [Kafka 4.4 protocol guide](https://kafka.apache.org/44/design/protocol/).

Broker nhận request trên kết nối TCP. Sách mô tả một đường xử lý gồm thread nhận kết nối, thread mạng, request queue, các I/O thread xử lý nghiệp vụ, response queue và thread mạng gửi kết quả về client. Trên kết nối client được sách mô tả, broker xử lý request theo thứ tự nhận; điều đó không tạo thứ tự toàn cục giữa nhiều client. Response cần chờ điều kiện, như fetch đang chờ thêm dữ liệu hoặc thao tác xóa topic chưa hoàn tất, được giữ trong vùng chờ purgatory thay vì chiếm một I/O thread để chờ. Figure 6-1 trong sách vẽ request queue, response queue và hai nhóm thread trên cùng đường đi.

Tên và cách bố trí thread là chi tiết triển khai có thể thay đổi theo phiên bản. Mô hình cần nhớ là broker tách việc đọc/ghi mạng khỏi xử lý request để có thể quản lý concurrency, hàng đợi và backpressure. Khi đọc metric, hãy xác định nó đo queue hay thread nào thay vì gộp mọi độ trễ thành “Kafka chậm”.

## 9. Client tìm đúng broker bằng metadata

Client gửi metadata request tới một broker bất kỳ; phản hồi cho biết topic, các partition, replica list và broker leader hiện tại. Từ đó client gửi produce/fetch thẳng tới broker giữ leader của partition.

Nếu client dùng địa chỉ cũ sau khi leadership đổi, broker nhận request sai có thể trả lỗi “Not a Leader for Partition” theo cách gọi trong sách. Client refresh metadata rồi thử lại theo chính sách retry. Lỗi định tuyến tạm thời tự nó không chứng minh record đã được ghi một phần; kết quả còn phụ thuộc response, retry và idempotence của producer. Vì vậy lỗi routing tạm thời không đồng nghĩa record đã bị ghi một phần; kết quả ghi phải được xác định từ phản hồi, retry và idempotence theo những bảo đảm riêng của producer.

## 10. Metadata cache cần được làm mới khi cluster thay đổi

Cache giúp tránh gửi metadata request trước mỗi record. Đổi lại, client phải chấp nhận metadata có thể cũ giữa hai lần refresh. Thay broker, di chuyển replica hoặc bầu leader mới làm đường đi thay đổi dù topic và partition ID không đổi.

`metadata.max.age.ms` đặt chu kỳ refresh định kỳ cho metadata trong cache; lỗi routing như not-leader có thể khiến client refresh sớm hơn. Tên lỗi và đường retry cụ thể phụ thuộc phiên bản client/broker. Hình 6-2 trong sách minh họa đường metadata request tới broker bất kỳ, rồi producer request tới broker leader. Tách routing khỏi dữ liệu giúp ta khoanh vùng lỗi: client có gửi tới đúng broker không, rồi broker đó có chấp nhận và lưu record không?

## 11. Produce request được kiểm tra trước khi ghi

Khi leader nhận produce request, nó kiểm tra request hợp lệ và quyền ghi. Sách dùng các giá trị acknowledgement để giải thích lúc broker phản hồi: không chờ xác nhận, chờ leader, hoặc chờ các replica trong ISR theo yêu cầu. Broker còn có thể từ chối ghi nếu số replica trong ISR thấp hơn giới hạn an toàn đã cấu hình.

Trong ví dụ của sách, `acks=0` không đợi broker xác nhận, `acks=1` đợi leader, còn `acks=all` giữ request chờ trong purgatory tới khi leader thấy các replica cần thiết đã bắt kịp. Kafka 4.4 cũng chấp nhận `-1` như bí danh của `all`; “all” nói tới ISR hiện tại, không phải mọi replica đã cấu hình cho partition. Quy tắc producer và broker phối hợp mới quyết định khi nào ứng dụng có thể coi lần ghi thành công. Chỉ nhìn vào việc request đã tới broker chưa là không đủ. Phân tích đầy đủ `acks`, `min.insync.replicas`, retry và các trường hợp leader đổi nằm trong [bài replication](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/).

## 12. Append là thêm vào cuối log, không phải sửa một dòng tại chỗ

Kafka tổ chức log của mỗi partition theo thứ tự append. Khi producer gửi batch, leader gán vị trí thật trong partition và nối batch vào cuối active segment. Những record cũ không bị dời để chèn một record mới vào giữa; muốn tra cứu vị trí cũ, broker dùng offset và index.

Append tuần tự làm cho đường ghi đơn giản và phù hợp với việc ghi nhiều dữ liệu liên tục. Việc sửa state hiện tại của một key được biểu diễn bằng record mới có cùng key, không phải ghi đè byte của record cũ. Log compaction có thể loại bớt phiên bản cũ sau này, nhưng đó là tác vụ dọn nền chứ không phải phép cập nhật ngay tại thời điểm produce.

## 13. Page cache nối đường ghi Kafka với hệ điều hành

Broker ghi qua filesystem; phần dữ liệu mới thường được hệ điều hành giữ trong page cache trước khi được đẩy xuống thiết bị lưu trữ. Vì thế, “broker đã append” và “mọi byte đã được fsync tới thiết bị” là hai mệnh đề khác nhau.

Sách giải thích Kafka dựa nhiều vào replication và cách hệ điều hành flush dữ liệu, thay vì buộc mỗi record phải chờ một thao tác flush riêng. Tài liệu Kafka hiện hành cũng khuyên không đặt chu kỳ flush quá chặt nếu không có yêu cầu cụ thể, vì replication và background flush thường hiệu quả hơn. Bảo đảm khi crash phụ thuộc cấu hình, mô hình lỗi và số replica xác nhận; không suy ra durability chỉ từ page cache hay từ một lần ghi file.

## 14. Fetch request bắt đầu từ một offset

Consumer yêu cầu record của một hoặc nhiều partition từ các offset cụ thể. Broker kiểm tra vị trí đó có còn đọc được hay không, tìm segment tương ứng rồi trả một batch dữ liệu. Consumer gửi các giới hạn kích thước để kiểm soát response, nhưng `max_bytes` không phải lúc nào cũng là trần tuyệt đối: protocol cho phép broker trả batch đầu tiên lớn hơn mức này để consumer không bị kẹt. Khi tính bộ nhớ, cần tính tới ngoại lệ đó.

Nếu offset đã bị retention xóa khỏi log hoặc nằm ngoài phạm vi hiện có — chẳng hạn consumer hỏi một vị trí còn ở tương lai — broker báo lỗi out-of-range. Việc reset về earliest hay latest là quyết định của client/configuration và làm thay đổi dữ liệu ứng dụng sẽ đọc lại; Kafka không tự biết lựa chọn nào phù hợp với nghiệp vụ.

## 15. Fetch có thể chờ dữ liệu thay vì hỏi liên tục

Consumer có thể đặt ngưỡng tối thiểu, giới hạn dữ liệu theo mỗi partition và giới hạn tổng response, cùng thời gian chờ. Nếu topic ít traffic, broker có thể giữ request một lúc để gom đủ dữ liệu; nếu hết thời gian, nó trả phần đang có. Hình 6-3 minh họa request fetch được giữ lại cho tới khi có đủ dữ liệu để trả theo ngưỡng. Cách này giảm những lần gọi mạng nhận về gần như rỗng nhưng có thể tăng độ trễ cho record đầu tiên. Sách dùng 10 KiB làm ví dụ cho ngưỡng tối thiểu, không phải giá trị mặc định hay khuyến nghị chung. Kafka 4.4 đặt `fetch.min.bytes` mặc định là 1 byte và `fetch.max.wait.ms` là 500 ms; các giới hạn byte khác vẫn áp dụng.

Đây là một đánh đổi giữa số request và thời gian chờ, không phải Kafka gom dữ liệu vô hạn. Giới hạn response không phải lúc nào cũng là trần tuyệt đối: nếu batch đầu tiên của partition không rỗng vượt giới hạn, broker vẫn có thể trả batch đó để consumer tiến được. Timeout giúp consumer tiếp tục ngay cả khi traffic thấp. Ý nghĩa của `fetch.min.bytes`, `fetch.max.wait.ms`, `max.partition.fetch.bytes` và `fetch.max.bytes` được mô tả trong [cấu hình consumer Kafka 4.4](https://kafka.apache.org/44/configuration/consumer-configs/).

## 16. Consumer không nhất thiết thấy ngay mọi byte leader vừa nhận

Một record có thể đã được append vào leader nhưng chưa qua ranh giới high-water mark. Khi đó fetch thông thường có thể chưa trả record đó, vì nếu leader lỗi trước lúc replica cần thiết nhận dữ liệu thì một consumer đã nhìn thấy record có thể giữ một lịch sử mà phần còn lại của cluster không còn. Hình 6-4 cho thấy consumer chỉ đọc phần log nằm trước ranh giới này. Fetch do follower gửi để sao chép log vẫn phải đọc được phần leader mới nhận; nếu áp cùng giới hạn hiển thị của consumer cho follower thì replication sẽ không thể bắt kịp.

Chế độ đọc transaction còn có quy tắc visibility riêng. Consumer `read_committed` dừng ở last stable offset khi transaction trước đó chưa kết thúc; `read_uncommitted` có thể thấy record thuộc transaction chưa commit. Những ranh giới này khác với offset commit của consumer. Đọc “đã được append”, “đã replicated đủ”, “đã commit transaction” và “consumer đã xử lý” như một trạng thái duy nhất sẽ dẫn tới thiết kế recovery sai.

## 17. Fetch session và protocol giúp giảm metadata lặp

Consumer đọc nhiều partition có thể gửi lại cùng danh sách partition trong mọi fetch request. Fetch session cho phép broker và client giữ ngữ cảnh để những request sau chỉ truyền phần thay đổi; session có giới hạn và có thể bị từ chối hoặc loại bỏ, khi đó client trở lại cách gửi đầy đủ.

Kafka protocol cũng phát triển theo phiên bản request. Header chứa loại request/API key, phiên bản, correlation ID để ghép response với request và client ID để nhận diện client. `ApiVersions` cho client hỏi broker hỗ trợ dải phiên bản nào của từng API, rồi chọn phiên bản chung phù hợp; điều này giải quyết tương thích cấu trúc request, không tự bảo đảm hai phiên bản có mọi tính năng hay hành vi giống nhau. Hãy kiểm tra khả năng tương thích của cả client, broker và tính năng cụ thể khi nâng cấp.

Sách ghi nhận 61 loại request, trong đó consumer dùng 15 loại, tại thời điểm ấn bản được viết; những con số này thay đổi khi protocol phát triển. Cùng protocol còn mang request nội bộ giữa các broker: ví dụ `LeaderAndIsr` báo cho broker vai trò leader/follower mới, chứ không phải API cho ứng dụng client. Sách cũng mô tả việc chuyển offset consumer khỏi ZooKeeper sang topic nội bộ `__consumer_offsets`, qua các request như `OffsetCommit`, `OffsetFetch` và `ListOffsets`; tạo topic được chuyển từ thao tác ZooKeeper trực tiếp sang `CreateTopics` qua `AdminClient`/broker.

Ví dụ tương thích trong sách dùng các phiên bản cũ của `Metadata` request/response: broker mới có thể trả định dạng cũ cho client cũ, còn broker cũ không hiểu request version mới. Đây là lý do sách khuyên nâng broker trước client ở bối cảnh đó. Giao thức hiện hành có `ApiVersions` để chọn API version được hai bên hỗ trợ, nhưng quy tắc nâng cấp vẫn phải xét phiên bản client, broker và tính năng đang dùng. Xem [Kafka 4.4 Protocol Guide](https://kafka.apache.org/44/design/protocol/) để tra schema theo API và phiên bản.

## 18. Partition replica là đơn vị dữ liệu được lưu trên broker

Mỗi replica của partition có log và các file phụ trợ trên storage của broker. Replica không phải một mảnh file có thể tự do trải lên nhiều broker; việc phân bổ partition lên broker và thư mục lưu trữ ảnh hưởng dung lượng, số file và khả năng di chuyển dữ liệu.

Trong mô hình lưu trữ mà sách phân tích, một replica được đặt trên một mount point; RAID có thể gộp thiết bị thành mount point đó, nhưng Kafka không tự chia một replica qua nhiều broker. Điều này giúp giải thích giới hạn của “một partition lớn”: một node phải phục vụ replica đó. Tăng số partition có thể phân tán công việc hơn, nhưng cũng tạo thêm state, file, index và hoạt động quản trị. `log.dirs` là danh sách thư mục lưu log dữ liệu; đừng nhầm nó với cấu hình log lỗi trong `log4j.properties`. Xem [Kafka 4.4 Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/) để đối chiếu cấu hình hiện hành. Số partition không phải núm tăng tốc miễn phí.

## 19. Log được chia thành các segment

Một partition log có nhiều segment. Segment đang nhận dữ liệu gọi là active; khi chạm ngưỡng dung lượng hoặc thời gian, broker đóng nó và tạo segment mới. Mỗi segment thường có tên gắn với base offset của phần dữ liệu nó chứa, cùng file log và index tương ứng.

Chia log thành file giúp broker xóa dữ liệu cũ theo khối và tìm phạm vi offset dễ hơn. Nó cũng làm retention kém chính xác tới từng record: nếu một segment còn record mới và cũ lẫn nhau, Kafka không cắt giữa file để chỉ xóa vài record cũ theo time policy.

## 20. Đọc tuần tự tận dụng page cache và đường truyền hiệu quả

Consumer thường đọc gần cuối log, nơi hệ điều hành có thể phục vụ nhiều byte từ page cache. Kafka được thiết kế để đọc tuần tự các batch và giảm sao chép dữ liệu trung gian trên đường từ file tới socket khi điều kiện cho phép.

Sách gọi đây là zero-copy: thay vì đọc file vào một buffer do ứng dụng quản lý rồi chép thêm lần nữa, broker tận dụng đường truyền của hệ điều hành. Nén, TLS, hệ điều hành và phiên bản triển khai có thể làm đường đi thực tế khác đi. Hãy hiểu đây là một kỹ thuật giảm chi phí copy, không phải lời hứa mọi lần fetch đều đi qua đúng một syscall hay không dùng CPU.

## 21. Tiered storage tách dữ liệu nóng và lịch sử xa

Cuốn sách kể KIP-405 như một dự án còn đang phát triển và dự kiến cho Kafka 3.0. Ý tưởng xuất phát từ một bài toán vận hành: muốn giữ dữ liệu lâu hơn bằng cách thêm broker thì cluster cũng kéo theo thêm CPU, RAM và chi phí quản lý; khi broker hỏng hoặc cluster cần cân bằng lại, lượng dữ liệu cục bộ lớn làm thời gian sao chép và khôi phục tăng. Tiered storage tách phần cần phục vụ nhanh khỏi phần lịch sử ít đọc.

Partition vẫn là log theo segment. Segment đang hoạt động và dữ liệu gần cuối log nằm ở local tier trên broker, nơi tail reads có thể tận dụng page cache. Khi segment đã đóng, Kafka có thể sao chép nó cùng index sang remote tier như HDFS hoặc S3; truy vấn bù dữ liệu cũ và phục hồi lịch sử có thể đọc từ tầng này. `RemoteLogManager` điều phối vòng đời segment từ xa qua `RemoteStorageManager`, còn `RemoteLogMetadataManager` lưu metadata nhất quán. Local retention và tổng retention là hai mốc khác nhau; bản local chỉ đủ điều kiện xóa sau khi bản remote đã được tải lên thành công.

Trạng thái đã khác thời điểm sách viết: KIP-405 được Apache Kafka đánh dấu production-ready từ Kafka 3.9. Trong Kafka 4.4, broker tắt tiered storage theo mặc định và cần một implementation `RemoteStorageManager` tương thích; Kafka server không đóng gói sẵn implementation cho mọi hệ lưu trữ. Metadata manager mặc định lưu metadata trong một topic nội bộ của Kafka; topic muốn dùng tính năng này cũng cần bật `remote.storage.enable`. Xem [KIP-405](https://cwiki.apache.org/confluence/display/KAFKA/KIP-405%3A+Kafka+Tiered+Storage), [hướng dẫn Tiered Storage của Kafka 4.4](https://kafka.apache.org/44/operations/tiered-storage/) và [các cấu hình liên quan](https://kafka.apache.org/44/configuration/tiered-storage-configs/).

Kafka 4.4 chưa hỗ trợ tiered storage cho compacted topic. Vì thế không thể ghép hai ý tưởng này như những lựa chọn độc lập rồi mặc định chúng cùng chạy trên một topic: nếu bài toán cần lưu trạng thái mới nhất theo key bằng compaction, giới hạn hiện hành của tiered storage phải được tính vào thiết kế.

## 22. Tầng từ xa giúp giảm áp lực lên broker, nhưng thêm một đường đọc khác

Dữ liệu mới thường được đọc ở cuối log nên có thể đi qua local disk và page cache. Dữ liệu cũ dùng cho backfill hoặc khôi phục thường ít đọc hơn; nếu giữ toàn bộ nó ở local tier, các lần đọc lịch sử có thể cạnh tranh I/O với luồng đọc gần cuối log. Remote tier giúp giảm lượng lịch sử phải giữ và sao chép trên broker, nhưng một lần đọc cũ vẫn phụ thuộc mạng và hệ lưu trữ bên ngoài.

Sách trích phép đo KIP-405: với workload throughput cao, p99 của đọc gần cuối log tăng từ 21 ms lên 25 ms trong lúc broker đẩy segment từ xa; p99 của đọc lịch sử là 60 ms khi không có tiered storage và 42 ms khi có. Đây là kết quả của các workload được trích trong sách, không phải cam kết hay benchmark phổ quát cho Kafka hiện tại. Khi thiết kế, hãy đo riêng đường đọc local và remote, rồi tính cả độ trễ, khả năng sẵn sàng và chi phí của storage provider.

## 23. Replica placement cần xét broker và rack

Khi tạo topic, Kafka phải đặt replica của mỗi partition lên broker. Cần dàn bản sao tương đối đều, không đặt hai bản sao của cùng partition trên một broker, và nếu cluster có rack metadata thì phân tán chúng qua các rack để giảm nguy cơ một lỗi chung làm mất nhiều bản sao.

Ví dụ sách đưa ra có 6 broker, 10 partition và replication factor 3: tổng cộng cần đặt 30 replica, trung bình khoảng 5 replica mỗi broker. Mô tả đơn giản trong sách bắt đầu từ một broker ngẫu nhiên, luân phiên broker làm leader cho các partition rồi đặt follower ở các vị trí kế tiếp trong danh sách broker; khi biết rack, danh sách được sắp xen kẽ theo rack trước khi chọn bản sao. Hình 6-5 minh họa replica của một partition nằm trên các rack khác nhau. Đây là cách giải thích thuật toán phân bổ trong sách, không phải cam kết rằng mọi phiên bản Kafka dùng đúng thứ tự đó.

Sách còn phân biệt preferred leader với leader đang hoạt động: replica đầu tiên trong assignment là preferred leader; rebalance có thể đưa leadership về đó khi phù hợp. Preferred leader election đổi broker đang dẫn đầu, không di chuyển replica; replica reassignment mới thay đổi nơi lưu bản sao. Xem thêm [bài vận hành Kafka](/vi/notes/messaging/kafka-operations-upgrades-and-recovery/) để biết cách kiểm tra assignment thực tế.

## 24. Đếm partition không đồng nghĩa với cân bằng dung lượng

Trong ví dụ phân bổ của sách, leader được luân phiên giữa broker; với mỗi partition mới, broker chọn log directory có ít partition nhất. Cách này cân số lượng file, không cân số byte, dung lượng còn trống, tốc độ disk hay lưu lượng đọc ghi. Một disk mới vì vậy có thể nhận nhiều partition mới hơn, nhưng các replica cũ không tự chuyển sang đó.

Hai broker có cùng số partition vẫn có thể lệch tải nghiêm trọng: một bên chứa partition vài megabyte, bên kia chứa partition nhiều terabyte hoặc nhận phần lớn traffic. Khi lập kế hoạch capacity, cần xét kích thước và tốc độ từng partition, replication factor, rack, disk, network và lượng dữ liệu phải chuyển khi reassignment. Số partition chỉ là một tín hiệu.

## 25. Retention xóa theo segment, không chờ consumer đọc

Kafka không giữ record vô hạn và không đợi mọi consumer đọc xong mới xóa. Với policy `delete`, broker loại các segment cũ khi đạt giới hạn thời gian hoặc dung lượng đã đặt. Mỗi consumer group có thể tiến độ khác nhau, nhưng retention là chính sách của log; một consumer chậm không tự ngăn segment hết hạn.

Cấu hình dung lượng được áp dụng theo partition. Nếu một topic có P partition và mỗi partition có giới hạn R byte, tổng dung lượng lý thuyết xấp xỉ P × R trước khi tính overhead và replication. Vì vậy tăng partition cũng làm thay đổi tổng dung lượng giữ nếu chỉ đặt cùng một giới hạn theo partition.

## 26. Segment rolling quyết định độ thô của retention

Kafka đánh giá retention theo segment, nên một record vừa chạm tuổi retention không có nghĩa file chứa nó sẽ biến mất ngay. Segment đang ghi không thể bị xóa như một file đã đóng; broker phải roll log, chạy cleanup rồi mới xóa cả segment theo lịch. Vì thế một file có thể giữ lại một số record cũ hơn mốc retention.

Sách minh họa: nếu retention là một ngày nhưng segment gom dữ liệu của khoảng năm ngày, dữ liệu có thể còn xấp xỉ năm ngày; nếu retention là bảy ngày và mỗi ngày log được roll, có thể cần khoảng bảy segment trước khi segment cũ đủ điều kiện xóa. Đây là ví dụ về độ hạt của file, không phải thời hạn chính xác: thời điểm xóa còn phụ thuộc lần roll, cleanup và giới hạn dung lượng.

`segment.bytes` đặt ngưỡng kích thước, còn `segment.ms` buộc roll theo thời gian ngay cả khi file chưa đầy. Kafka 4.4 ghi mặc định lần lượt là 1 GiB và 7 ngày; giá trị hiệu lực có thể bị override. Segment lớn làm giảm số file nhưng khiến ranh giới retention thô hơn. Xem [Kafka 4.4 Topic Configs](https://kafka.apache.org/44/configuration/topic-configs/).

## 27. Log directory và file handle là tài nguyên vận hành

Broker đặt replica vào các thư mục log đã cấu hình. Khi thêm một thư mục hoặc disk, partition cũ không tự được phân bổ lại theo dung lượng trống; thuật toán chọn thư mục cho partition mới chủ yếu đếm số partition, như mục trước đã nêu.

Broker giữ một file handle cho mỗi segment, kể cả segment không còn active. Vì vậy số partition, replica và segment quyết định số file đang mở; cụm có nhiều segment nhỏ có thể chạm giới hạn file descriptor của hệ điều hành dù tổng số byte vẫn thấp. Khi mật độ file cao, cần tính cả giới hạn handle và chi phí metadata/startup của filesystem, không chỉ dung lượng đĩa.

## 28. File log lưu record theo batch

Kafka ghi và truyền record theo batch có định dạng phiên bản hóa. Từ message format v2 (Kafka 0.11), producer luôn gửi một record batch, kể cả khi batch chỉ chứa một record. Cùng định dạng batch được dùng trên đường truyền và trong log giúp broker xử lý dữ liệu nhất quán; khi điều kiện cho phép, nó có thể chuyển dữ liệu hiệu quả mà không phải giải nén rồi nén lại, đồng thời hỗ trợ đường zero-copy đã nói ở mục 20.

Batch gom metadata dùng chung và cho phép nén nhiều record cùng nhau. Producer tạo batch riêng theo partition, nhưng một Produce request có thể mang nhiều batch. Khung “Message Format Down Conversion” ở trang 254 mô tả rủi ro tương thích của thời Kafka 0.11: consumer cũ có thể không đọc được batch mới, còn broker khi đó phải đổi format để phục vụ nó, tốn CPU và bộ nhớ. Đây là bối cảnh lịch sử của sách. Kafka 4.0 trở đi không còn hỗ trợ down-conversion; trong Kafka 4.4, cấu hình cũ `message.downconversion.enable` là no-op và đã bị deprecated để loại bỏ. Vì vậy hãy nâng cấp client trước khi dựa vào format mới, rồi kiểm thử khả năng tương thích theo ma trận broker–producer–consumer. Kafka 4.4 vẫn tài liệu hóa metric chuyển đổi cho request Produce/Fetch; chúng giúp quan sát conversion còn xảy ra ở đường được hỗ trợ, nhưng không khôi phục đường down-conversion đã bị bỏ. Xem [Kafka 4.4 Message Format](https://kafka.apache.org/44/implementation/message-format/), [Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/) và [metric theo dõi conversion](https://kafka.apache.org/44/operations/monitoring/).

## 29. Batch header giữ thông tin dùng chung

Trong format v2 được sách phân tích, batch header lưu `baseOffset`, kích thước batch, leader epoch, magic/version, checksum, các bit thuộc tính, `lastOffsetDelta`, timestamp đầu/cuối, số record và các trường producer ID/epoch/base sequence phục vụ idempotence hoặc transaction. Mỗi record lưu offset delta và timestamp delta so với batch, tránh lặp lại giá trị đầy đủ. Producer gửi vị trí tạm; leader gán offset thật khi append batch vào partition.

Các bit thuộc tính mô tả codec nén, loại timestamp và trạng thái transaction/control batch; format hiện hành còn có delete horizon. CRC32C bảo vệ phần dữ liệu được định nghĩa trong batch, không thay cho replication hay một cam kết đã ghi bền vững xuống thiết bị. Khi compaction loại record, Kafka vẫn phải giữ các offset/sequence đầu-cuối cần thiết để khôi phục trạng thái producer; vì thế batch rỗng vẫn có thể còn lại. Đây là chi tiết nội bộ có thể đổi theo phiên bản, không nên tự parse format nhị phân trong ứng dụng. Xem [định dạng batch Kafka 4.4](https://kafka.apache.org/44/implementation/message-format/).

## 30. Trường nội bộ của record khác header do ứng dụng đặt

Một record trong batch v2 có length, attributes, timestamp delta, offset delta, key, value và danh sách application headers. Các bit attributes ở cấp record chưa được dùng trong format v2 hiện hành. Header batch mới chứa metadata của Kafka như checksum, codec, transaction và producer sequence; header của record là các cặp key/value do ứng dụng gửi.

Ứng dụng có thể đặt correlation ID, content type hay trace context trong record headers. Header key không được null, value có thể null, và thứ tự header được giữ nguyên khi produce rồi consume. Những header này không thay thế key, offset hay metadata toàn vẹn của batch. Xem [Kafka 4.4 Message Format](https://kafka.apache.org/44/implementation/message-format/).

## 31. Control batch và transaction không phải event nghiệp vụ

Partition log có thể chứa control batch để ghi ranh giới commit hoặc abort của transaction. Theo format hiện hành, mỗi control batch chứa đúng một control record. Type `0` đánh dấu abort, type `1` đánh dấu commit; các type khác được Kafka dùng nội bộ cho KRaft. Consumer client xử lý các marker này để lọc dữ liệu transaction theo isolation level, thay vì đưa chúng lên như record nghiệp vụ thông thường.

Vì vậy khi nhìn offset, không thể luôn giả định mỗi vị trí tương ứng một event mà ứng dụng đã nhận. Một số vị trí có thể gắn với control record hoặc bị bỏ qua sau compaction. Offset là tọa độ trong log, không phải số đếm liên tục của những object mà hàm xử lý đã thấy. Sách gợi ý dùng `DumpLogSegments` để xem nội dung segment; `--deep-iteration` cho phép đi sâu vào record nằm trong batch nén. Đây là công cụ chẩn đoán ở tầng file, nên hãy dùng bản đi kèm đúng phiên bản Kafka và không sửa log thủ công khi chưa hiểu hậu quả.

## 32. Nén batch giảm byte nhưng đổi chi phí CPU

Producer gom record theo từng partition rồi nén cả batch; một Produce request có thể gửi nhiều batch. Batch càng có nhiều record tương tự nhau thì codec thường khai thác được nhiều mẫu lặp hơn. Ngược lại, khi traffic thưa hoặc chia ra quá nhiều partition, mỗi batch nhỏ khiến chi phí header lớn hơn và khả năng nén thường giảm.

Ví dụ `linger.ms=10` trong sách là giá trị minh họa ở thời điểm sách viết, không phải mặc định hiện nay. Kafka 4.4 đặt mặc định `linger.ms=5` ms; mặc định đổi từ 0 lên 5 ở Kafka 4.0. Producer đợi tối đa khoảng đó để gom thêm record, nhưng sẽ gửi sớm hơn khi batch đạt `batch.size`; chờ lâu hơn có thể giảm số request và tăng độ nén nhưng cộng thêm latency khi tải thấp.

Nén đổi CPU ở producer, broker và consumer lấy byte trên network/disk. Hãy chọn codec, `batch.size` và `linger.ms` từ mục tiêu latency cùng phép đo trên payload thật; một giá trị trong sách không tự trở thành cấu hình tốt cho mọi cluster. Xem [Kafka 4.4 Producer Configs](https://kafka.apache.org/44/configuration/producer-configs/).

## 33. Đọc offset cần index thưa rồi quét đoạn ngắn

Offset index ánh xạ offset tới vị trí byte gần đúng trong segment. Nó thường không lưu một mục cho mọi record; broker trước hết chọn segment có thể chứa offset, tìm entry gần nhất trong index rồi đọc tiến trong file tới đúng offset. Kafka 4.4 mặc định thêm entry offset-index xấp xỉ mỗi 4 KiB dữ liệu log qua `log.index.interval.bytes`: index thưa tiết kiệm dung lượng, đổi lại một đoạn ngắn phải được quét sau khi tìm kiếm.

Time index ánh xạ timestamp tới offset để hỗ trợ tra cứu theo thời gian. Offset index và time index đi cùng các segment, nên entry cũ có thể biến mất khi segment bị xóa. Sách lưu ý index không có checksum riêng; nếu index hỏng hoặc thiếu, broker dựng lại nó bằng cách đọc log segment. Xóa index vì vậy không đồng nghĩa xóa record, nhưng có thể kéo dài lúc broker phục hồi và tái tạo vị trí. Index chỉ giúp định vị, không phải bản sao dự phòng của record.

## 34. Delete retention và compaction trả lời hai câu hỏi khác nhau

Policy `delete` hỏi: “Segment nào đã vượt thời gian hoặc dung lượng lưu?” Policy `compact` hỏi: “Với mỗi key, record nào là giá trị mới nhất cần giữ?” Có thể bật cả hai, nhưng hai policy cùng có hiệu lực: compaction giữ bản mới nhất theo key trong lúc record còn thuộc log; retention theo thời gian/dung lượng vẫn có thể xóa cả segment chứa bản mới nhất đó. Đây không phải cách lưu trạng thái vĩnh viễn.

Một log event dùng delete policy thường giữ lịch sử gần đây. Một topic làm changelog hoặc state snapshot có thể cần compaction để giữ trạng thái mới nhất cho mỗi key lâu hơn. Compaction dựa vào key ổn định để xác định những record cùng biểu diễn một thực thể; Kafka 4.4 từ chối record không có key khi ghi vào compacted topic. Đừng nhầm key null với value null: key hợp lệ kèm value null là tombstone, tức tín hiệu xóa của key đó. Ngoài ra, Kafka 4.4 chưa hỗ trợ tiered storage cho compacted topic. Chọn policy sai có thể làm mất lịch sử cần replay, xóa cả trạng thái cuối theo retention, hoặc đặt topic vào cấu hình không được hỗ trợ.

## 35. Compaction dọn bản cũ ở nền, không biến log thành bảng tại chỗ

Compaction xử lý các segment đã đóng, so key của chúng với record mới hơn, rồi ghi dữ liệu còn cần giữ sang segment thay thế. Các segment đang ghi không được compact. Việc dọn diễn ra nền và không chặn các lần đọc log thông thường, nên producer và consumer vẫn tiếp tục; cleaner vẫn phải dùng CPU, bộ nhớ và disk I/O. Có thể cấu hình giới hạn I/O để giảm tranh chấp với đường đọc/ghi.

Offset của record sống sót không bị đánh lại số. Nếu offset 12 và 15 còn nhưng 13–14 bị loại, khoảng trống vẫn tồn tại; điều này giữ tọa độ ổn định cho consumer và replication. Giữa lúc record được ghi và lúc cleaner chạy xong, nhiều phiên bản của cùng key vẫn có thể tồn tại. Compaction hỗ trợ đọc trạng thái cuối theo key khi consumer quét log trong điều kiện thích hợp; nó không bảo đảm tức thời chỉ còn một record vật lý cho mỗi key.

## 36. Clean head, dirty tail và bản đồ key

Hãy hình dung log có phần đã compact (clean) và phần mới phát sinh sau lần dọn gần nhất (dirty). Dirty tail chứa những thay đổi mà cleaner chưa dùng để loại phiên bản cũ; active segment luôn nằm ở phía mới và chưa đủ điều kiện dọn. Cleaner ưu tiên partition có tỷ lệ dirty cao trong số các partition đủ điều kiện. Nó đọc vùng mới hơn để tạo bản đồ key → offset mới nhất, rồi quét các segment cũ: nếu bản đồ cho thấy key đã xuất hiện mới hơn thì bỏ record cũ; nếu chưa, record còn là trạng thái mới nhất và được chép sang segment thay thế. Khi thay thế hoàn tất, segment mới được đưa vào log thay cho vùng cũ.

Hình 6-6 cho thấy compacted log vẫn có khoảng trống offset: cleaner bỏ record cũ nhưng không nén lại dãy số. Hình 6-7 cho một lần biến đổi cụ thể. Gán các vị trí trong hình offset minh họa từ 0 đến 7: `K1→V1, K2→V1, K3→V1, K4→V1, K1→V2, K2→V2, K2→V3, K5→V1`. Sau khi vùng chứa toàn bộ các bản này đã đủ điều kiện và được dọn, các bản còn lại theo thứ tự log là `K3→V1, K4→V1, K1→V2, K2→V3, K5→V1`, tại các offset 2, 3, 4, 6, 7. `K1→V1`, `K2→V1` và `K2→V2` bị bỏ vì có cùng key xuất hiện mới hơn; record giữ lại không đổi offset.

Sách ước lượng một map entry gồm hash key 16 byte và offset 8 byte, khoảng 24 byte cho mỗi key phân biệt. Với segment 1 GiB và record trung bình 1 KiB, ta có xấp xỉ một triệu record; nếu key gần như đều khác nhau thì map thô vào khoảng 24 MB. Đây là phép ước lượng minh họa, chưa tính cấu trúc hash table và overhead cấp phát; key lặp làm số entry cần thiết thấp hơn. Kafka 4.4 đặt tổng bộ nhớ deduplication qua các cleaner thread ở `log.cleaner.dedupe.buffer.size` mặc định 128 MiB. Nếu buffer không đủ cho một segment đầy đủ, Kafka ghi lỗi; người vận hành cần tăng bộ nhớ dedupe hoặc giảm số cleaner thread để mỗi thread có phần map lớn hơn. Nếu chỉ một phần segment vừa buffer, cleaner bắt đầu từ các segment cũ nhất vừa chỗ; phần còn lại vẫn dirty và chờ lượt sau. `log.cleaner.io.max.bytes.per.second` có thể giới hạn tốc độ I/O. Các nút này giúp dự đoán tại sao compaction chưa bắt kịp hoặc tranh chấp với producer, consumer và recovery.

## 37. Tombstone thông báo xóa một key

Trong compacted topic, record có key khác null và value null là tombstone. Nó báo cho consumer rằng trạng thái của key đã bị xóa; record có key null không phải tombstone. Cleaner giữ marker trong khoảng `delete.retention.ms` rồi có thể xóa marker cùng các giá trị cũ của key đó. Kafka 4.4 đặt mặc định khoảng này là một ngày.

Consumer dựng lại snapshot phải đọc đủ nhanh để nhìn thấy tombstone trước khi nó hết hạn. Nếu consumer offline lâu hơn khoảng đó rồi bắt đầu quét từ đầu, nó có thể không thấy marker và không biết cần xóa bản sao của key trong database hoặc cache đích. Tombstone là cơ chế đồng bộ state; tự nó không chứng minh mọi bản sao, backup hay hệ thống ngoài Kafka đã bị xóa.

## 38. Xóa tới offset và tombstone là hai thao tác khác nhau

Admin API `deleteRecords` nhận một offset ranh giới và yêu cầu xóa các record có offset nhỏ hơn ranh giới đó; ví dụ, nếu partition bắt đầu từ offset 0 thì yêu cầu trước offset 20 nhắm tới offset 0–19. Log start offset cho biết điểm sớm nhất còn đọc được sau thao tác. Tombstone xóa theo key thông qua compaction. Một thao tác giới hạn vùng offset còn đọc được của partition; thao tác kia truyền ý nghĩa xóa một entity tới consumer. API này không thể thay thế việc xử lý tombstone của các bản sao dữ liệu bên ngoài Kafka.

High-water mark, log start offset và consumer position cũng không đồng nghĩa: high-water mark liên quan ranh giới replication, log start offset là điểm sớm nhất còn đọc được, còn consumer position là tiến độ của một nhóm đọc. Chúng có thể tiến theo các lý do khác nhau.

## 39. Compaction có lịch, không phải deadline xóa chính xác

`min.compaction.lag.ms` giữ record khỏi đủ điều kiện compact trước khi hết khoảng tuổi tối thiểu. `max.compaction.lag.ms` khiến record cũ nhất trở thành đủ điều kiện sau một khoảng tối đa; nhưng active segment vẫn phải được roll trước. Trong Kafka 4.4, ngưỡng roll theo thời gian của compacted topic là giá trị nhỏ hơn giữa `segment.ms` và `max.compaction.lag.ms`; segment cũng có thể roll khi đạt `segment.bytes`. Sau khi roll, record đủ điều kiện vẫn phải chờ cleaner có thread và tài nguyên để xử lý.

`delete.retention.ms` là khoảng giữ tombstone, không phải thời hạn mọi consumer chắc chắn đã nhận marker. `min.cleanable.dirty.ratio` mặc định 0.5 trong Kafka 4.4 và so tỷ lệ dirty của log với tổng log: ngưỡng cao thường tạo các lượt dọn ít thường xuyên nhưng lớn hơn, giữ record cũ trùng lặp lâu hơn; ngưỡng thấp dọn thường xuyên hơn nhưng tăng công việc cleaner. Sách xem việc để khoảng một nửa dung lượng topic nằm trong dirty records trước khi dọn là một trade-off hợp lý; đây là trực giác để chọn ngưỡng, không phải cam kết dung lượng đĩa luôn được dùng hay thu hồi chính xác 50%. `max.compaction.lag.ms` chỉ giới hạn lúc dữ liệu trở thành eligible, không phải SLA hoàn tất compaction. Thời điểm thực tế còn phụ thuộc lượt roll segment, lượng việc chờ, số cleaner thread và tốc độ I/O. Hãy theo dõi cleaner throughput/lag cùng tiến độ consumer; chúng không thay quy trình xóa dữ liệu ở hệ khác. Sách dùng yêu cầu xóa trong 30 ngày làm ví dụ cho `max.compaction.lag.ms`; đó là mốc để record đủ điều kiện, không phải cam kết compaction sẽ hoàn tất trong 30 ngày. Nếu cần đáp ứng yêu cầu xóa có hạn chót, phải có quy trình riêng và xác minh các bản sao liên quan thay vì dựa vào một cấu hình cleaner.

## 40. Ví dụ: record được append rồi segment hết retention

Giả sử partition 0 của `parcel-state` có hai segment đã đóng:

~~~text
Segment base 100, đã đóng:
100  parcel=O-81  status=created
101  parcel=O-82  status=created
102  parcel=O-81  status=packed

Segment base 103, đang hoạt động:
103  parcel=O-81  status=shipped
104  parcel=O-82  status=delivered
~~~

Producer append record 103 và 104 vào active segment. Khi segment đạt giới hạn kích thước hoặc thời gian, broker roll log và đóng segment 103 để tạo segment mới. Giả sử timestamp lớn nhất trong segment base 100 đã cũ hơn bảy ngày, không có giới hạn khác thay đổi eligibility, và lần roll/cleanup cần thiết đã diễn ra. Khi đó policy delete có thể xóa toàn bộ segment trong một lần dọn phù hợp.

Khi file bị xóa, offset 100–102 không còn được đọc từ partition này. Log start offset tiến tới vùng dữ liệu còn lại; record 103 và 104 vẫn nằm trong segment mới hơn. Kafka không kiểm tra xem mọi consumer đã xử lý 100–102 hay chưa trước khi xóa.

## 41. Thay điều kiện: tăng retention trước khi segment hết hạn

Giữ nguyên các giả định về timestamp của segment, nếu topic được cấu hình retention mười bốn ngày thì ở ngày thứ mười, segment base 100 chưa đủ điều kiện xóa theo retention time. Consumer đang giữ position 101 còn cơ hội đọc lại các record cũ, miễn segment vẫn tồn tại và không có giới hạn khác khiến dữ liệu bị loại.

Kết quả đổi vì policy quyết định vòng đời của segment, không phải vì offset consumer tự khóa file. Retention dài hơn tăng cửa sổ replay nhưng cũng dùng thêm disk hoặc remote storage. Muốn dự đoán replay window, phải so thời gian consumer có thể ngừng hoạt động với retention thực tế và tốc độ segment được roll.

## 42. Tự kiểm tra: consumer đọc chậm có thể mất khả năng replay ở đâu?

Consumer đã lưu position 101 nhưng ngừng chạy mười ngày, trong khi topic chỉ giữ segment bảy ngày. Khi khởi động lại, broker không thể trả record 101 nếu segment chứa nó đã bị xóa; client phải xử lý out-of-range theo cấu hình của mình. Một offset checkpoint cũ không giữ dữ liệu sống mãi.

Nếu yêu cầu nghiệp vụ cần replay sau thời gian dài hơn, cần tăng total retention hoặc có kho lưu trữ/backup phù hợp và kiểm thử đường phục hồi. Tăng retention không tự bảo đảm bản sao đầy đủ ở mọi nơi, nhưng nó thay đổi khoảng thời gian Kafka còn phục vụ được các offset cũ.

## Ghi nhớ và đọc tiếp

Broker nhận request, định tuyến theo metadata, append batch vào active segment và phục vụ fetch từ offset qua index. Retention xóa theo segment; compaction giữ trạng thái mới nhất theo key bằng cách dọn log ở nền. Khi đọc log, luôn hỏi: partition nào, broker nào, segment nào, offset nào còn đọc được, và policy nào đang quản lý vòng đời dữ liệu? Chương này là bản đồ cơ chế; khi cần giải thích hành vi ít gặp hoặc gỡ lỗi sâu, hãy đọc implementation của đúng phiên bản Kafka.

Bài tiếp theo về replication sẽ đi sâu vào leader/follower, ISR, acknowledgement và các điều kiện durability. Phần controller quorum và metadata của KRaft cũng có bài riêng. Để quay lại cấu trúc record trước khi theo log, hãy đọc [Record, topic, partition và offset](/vi/notes/messaging/kafka-records-topics-partitions-and-offsets/).

- Kafka: The Definitive Guide, ấn bản thứ hai, chương 6, physical PDF pp.221–262. Hình 6-1–6-7 và các callout về preferred leader, disk space, message-format conversion đã được kiểm tra trực tiếp.
- [Kafka 4.4: Log implementation](https://kafka.apache.org/44/implementation/log/)
- [Kafka 4.4: Message format](https://kafka.apache.org/44/implementation/message-format/) và [Consumer configs](https://kafka.apache.org/44/configuration/consumer-configs/)
- [Kafka protocol reference](https://kafka.apache.org/protocol.html) — fetch response size and transaction visibility.
- [Kafka 4.4: Topic configurations](https://kafka.apache.org/44/configuration/topic-configs/)
- [Kafka 4.4: Tiered Storage](https://kafka.apache.org/44/operations/tiered-storage/) và [Tiered Storage configs](https://kafka.apache.org/44/configuration/tiered-storage-configs/)
- [Kafka 4.0: Upgrade guide](https://kafka.apache.org/40/getting-started/upgrade/) — ranh giới KRaft-only.
- [Kafka 4.0: Design and log compaction](https://kafka.apache.org/40/design/design/)

- Kafka: The Definitive Guide, ấn bản thứ hai, chương 6, physical PDF pp.221–262. Hình 6-1–6-7 và các callout về preferred leader, disk space, message-format conversion đã được kiểm tra trực tiếp.
- [Kafka 4.4: Log implementation](https://kafka.apache.org/44/implementation/log/)
- [Kafka 4.4: Message format](https://kafka.apache.org/44/implementation/message-format/) và [Consumer configs](https://kafka.apache.org/44/configuration/consumer-configs/)
- [Kafka protocol reference](https://kafka.apache.org/protocol.html) — fetch response size and transaction visibility.
- [Kafka 4.4: Topic configurations](https://kafka.apache.org/44/configuration/topic-configs/)
- [Kafka 4.4: Tiered Storage](https://kafka.apache.org/44/operations/tiered-storage/) và [Tiered Storage configs](https://kafka.apache.org/44/configuration/tiered-storage-configs/)
- [Kafka 4.0: Upgrade guide](https://kafka.apache.org/40/getting-started/upgrade/) — ranh giới KRaft-only.
- [Kafka 4.0: Design and log compaction](https://kafka.apache.org/40/design/design/)

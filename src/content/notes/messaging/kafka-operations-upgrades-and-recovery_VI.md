---
title: "Vận hành Kafka: thay đổi, nâng cấp và phục hồi"
category: "Messaging"
tags: ["kafka", "operations", "reassignment", "upgrades", "recovery", "runbooks"]
description: "Theo dõi một thay đổi Kafka từ điều kiện an toàn đến xác minh và đường quay lại; hiểu reassignment, rolling upgrade, metadata và phục hồi."
updated: 2026-11-26
translationKey: "messaging/kafka-operations-upgrades-and-recovery"
draft: false
---

Một broker cần được thay thế. Nếu ta chỉ thêm broker mới rồi tắt broker cũ, partition vẫn có thể nằm trên máy sắp rời cluster. Nếu ta nâng phần mềm rồi lập tức hạ metadata version khi gặp lỗi, bước khôi phục có thể không được Kafka hỗ trợ.

Vận hành Kafka là quản lý những chuyển đổi trạng thái có thể ảnh hưởng đồng thời đến dữ liệu, leader, replica, client và metadata. Một quy trình tốt ghi rõ trạng thái trước khi bắt đầu, điều kiện để đi tiếp, tín hiệu cần quan sát, thời điểm phải dừng và phương án khôi phục. Các thao tác Admin API căn bản nằm ở [bài Admin API và vòng đời topic](/vi/notes/messaging/kafka-admin-apis-and-topic-lifecycle/); bài này tập trung vào cách thay đổi cluster an toàn.

## 1. Bắt đầu bằng mục tiêu thay đổi

Trước khi chạy lệnh, nói rõ ta muốn gì: đưa replica khỏi broker lỗi, cân bằng tải, thay đĩa, đổi cấu hình hay nâng Kafka. Những mục tiêu trông giống nhau có thể cần thao tác khác nhau. Chuyển leader chỉ đổi nơi nhận request; reassignment chuyển nơi lưu replica; nâng phần mềm thay cách các tiến trình hiểu giao thức và metadata.

Nếu mục tiêu chưa rõ, ta khó chọn đúng phép đo để xác nhận đã xong. “Lệnh trả về thành công” chỉ chứng minh một bước được chấp nhận. Nó chưa chứng minh mọi replica đã bắt kịp, mọi partition đã rời broker cũ hay ứng dụng đã hoạt động bình thường.

Trang sách mở đầu chương nhắc một điểm vận hành dễ bỏ sót: công cụ admin là năng lực thay đổi cluster. Lệnh không tự bảo đảm người gọi đã được xác thực, được cấp đúng quyền hay được ghi audit. Nếu listener hoặc cấu hình authorizer để mặc định rộng, quyền truy cập shell và file client có thể tương đương quyền quản trị. Phải kiểm tra identity, ACL, audit và quyền hệ điều hành trước khi cho phép chạy công cụ.

## 2. Mỗi thao tác có trạng thái trước, trong và sau

Một thay đổi thường đi qua ba pha: chuẩn bị, thực thi, xác minh. Với reassignment, ta đọc assignment hiện tại, tạo assignment đích, yêu cầu controller di chuyển replica, theo dõi tiến độ rồi kiểm tra trạng thái cuối. Với rolling upgrade, ta kiểm tra tương thích, nâng từng broker, quan sát cluster và chỉ sau đó mới hoàn tất feature version nếu phiên bản yêu cầu.

Hãy ghi trạng thái đầu vào và điều kiện đầu ra cho từng pha. Nếu chưa xác định được đầu ra quan sát được, ta chưa có cách biết thao tác đã thành công hay chỉ tạm dừng giữa chừng.

## 3. Runbook bắt đầu trước khi có sự cố

Một runbook dùng được cần nêu mục tiêu, phạm vi, chủ sở hữu, phiên bản Kafka, lệnh hoặc API đã kiểm tra, precondition, dấu hiệu thành công, điều kiện dừng và cách quay lại. Nó cũng cần ghi rõ thao tác nào có thể tăng tải hoặc làm giảm mức dự phòng dữ liệu.

Đừng chép lệnh từ một bài hướng dẫn rồi coi đó là quy trình của cluster mình. Tên option, trạng thái mặc định, topology controller và khả năng rollback đều phụ thuộc phiên bản và cấu hình đang chạy.

Với CLI Kafka, ghi rõ binary và phiên bản đã xác minh, broker được kết nối, principal dùng để gọi, quyền cần thiết, và nguồn cấu hình client. Ví dụ trong sách dùng `--bootstrap-server`; các lệnh ở release khác có thể có option hoặc tác dụng khác, nhất là lệnh thời ZooKeeper. Không lấy lệnh từ bản cũ rồi chạy trên KRaft: kiểm tra help của binary đang triển khai và tài liệu của đúng release trước khi đưa vào runbook.

## 4. Lưu dấu mốc ban đầu

Trước khi thay đổi, lưu danh sách broker, partition, leader, replica, ISR, cấu hình hiệu lực, dung lượng, lag và các cảnh báo đang có. Với reassignment, lưu assignment hiện tại ở một file riêng để có thể xây kế hoạch chuyển ngược nếu cần. Với cấu hình, lưu cả giá trị tĩnh lẫn override động.

Bản chụp trạng thái không tự khôi phục cluster. Nó giúp ta so sánh trước–sau và tạo một thao tác bù có chủ đích nếu kết quả đích không đạt.

## 5. Đặt điều kiện dừng trước khi bắt đầu

Một quy trình nên dừng nếu cluster đang có offline partition, ISR liên tục co lại, quorum controller mất majority, broker đích thiếu disk hoặc replication lag không giảm. Nếu sự cố nền chưa được giải quyết, thêm một thay đổi lớn sẽ làm khó phân biệt nguyên nhân và có thể làm mất thêm replica.

Các ngưỡng dừng phải gắn với mức dự phòng thực tế của cluster. RF=3 với min ISR=2 có ranh giới chịu lỗi khác RF=2; một con số chung cho mọi topic sẽ tạo cảm giác an toàn sai.

## 6. Broker tắt có chủ đích khác broker chết

Khi broker chết đột ngột, cluster phát hiện mất kết nối rồi bầu leader mới từ các replica còn phù hợp. Khi ta chủ động bảo trì, có thể cho broker tắt theo cách có trật tự để đồng bộ log và chuyển leader trước khi tiến trình dừng.

Hai đường có cùng kết quả cuối nếu mọi thứ ổn định, nhưng thời gian gián đoạn và công việc khi khởi động lại có thể khác. Không nên cố ý mô phỏng sự cố cứng khi ta đang làm một thay đổi có kế hoạch.

## 7. Graceful shutdown giúp chuyển leader có trật tự

Tài liệu Kafka mô tả graceful shutdown là đồng bộ log và chuyển leadership của các partition sang replica khác trước khi broker dừng. Khi broker quay lại, quá trình khôi phục log có thể ngắn hơn và client ít phải chờ leader mới hơn.

Trong cấu hình Kafka 4.4, <code>controlled.shutdown.enable</code> mặc định bật và là cấu hình cần restart nếu đổi. Hãy kiểm tra tài liệu đúng phiên bản thay vì chép lại mặc định từ một cuốn sách cũ.

## 8. Kiểm tra điều kiện của controlled shutdown

Controlled shutdown chỉ chuyển leader được nếu mỗi partition trên broker có ít nhất một replica khác đang hoạt động. RF lớn hơn 1 là chưa đủ nếu các replica còn lại cũng offline hoặc không thể nhận leadership.

Trước khi tắt node, kiểm tra partition assignment và trạng thái ISR. Nếu điều kiện không đạt, dừng kế hoạch và phục hồi replica trước; không ép broker tắt rồi hy vọng cluster tự sửa mọi thứ.

## 9. Broker quay lại có thể vẫn là follower

Sau khi broker bị tắt hoặc crash, các partition của nó có thể đã bầu leader ở broker khác. Khi node khởi động lại, nó thường trở thành follower và không tự nhận lại toàn bộ tải client ngay lập tức.

Việc này có thể khiến cluster còn đủ replica nhưng leadership bị lệch. Ta cần phân biệt “broker đã online” với “broker đã có replica theo kế hoạch” và “leadership đã cân bằng”.

## 10. Preferred leader election sửa vị trí leader, không chuyển replica

Trong một replica list như [1, 5, 9], broker 1 là replica ưu tiên. Nếu broker 1 vắng mặt, broker 5 có thể làm leader; khi broker 1 hoạt động lại, preferred election có thể đưa leadership về vị trí ưu tiên nếu replica đó đã theo kịp.

Kafka có thể tự cân bằng leader theo cấu hình, hoặc người vận hành có thể khởi chạy preferred leader election cho phạm vi phù hợp. Election đổi leader; nó không sao chép replica sang broker mới và không thay replica list.

Trong Kafka 4.4, `auto.leader.rebalance.enable` bật mặc định; controller kiểm tra mất cân bằng theo `leader.imbalance.check.interval.seconds`, mặc định 300 giây. Mốc này là chu kỳ kiểm tra cấu hình, không phải thời hạn hoàn tất election: replica ưu tiên vẫn phải đủ điều kiện và metadata cần thời gian hội tụ. Nếu dùng lệnh Admin trực tiếp, hãy xem kết quả từng partition và xác minh lại leader như [bài Admin API](/vi/notes/messaging/kafka-admin-apis-and-topic-lifecycle/) giải thích.


Trong Kafka 4.4, CLI có thể yêu cầu preferred election cho toàn bộ partition:

~~~bash
bin/kafka-leader-election.sh --bootstrap-server broker:9092 \
  --election-type preferred --all-topic-partitions
~~~

Đây là request có phạm vi rộng: Kafka thử đưa từng partition về replica ưu tiên khi replica đó đủ điều kiện. Sau khi chạy, kiểm tra kết quả và đọc lại metadata leader; client cần nhận metadata mới để tiếp tục gửi request. Election không chép log sang broker khác và không đổi danh sách replica. Hãy chọn phạm vi và thời điểm theo tải cluster.

Không phải lúc nào cũng cần chọn toàn cluster. Sách còn mô tả chọn một partition bằng cặp `--topic` và `--partition`, hoặc chọn nhiều partition trong file JSON rồi truyền file bằng `--path-to-json-file`. Ví dụ: `{"partitions":[{"topic":"orders","partition":0},{"topic":"payments","partition":2}]}`. Mỗi lần gọi chỉ chọn một phạm vi: một topic, một file JSON, hoặc `--all-topic-partitions`. Tên và cách dùng cờ có thể thay đổi theo phiên bản, vì vậy hãy kiểm tra `--help` của đúng binary trước khi thao tác.

Loại election cũng quan trọng. `preferred` đưa leader về replica ưu tiên khi replica đó đủ điều kiện. `unclean` là một đường khác: khi không còn leader hoạt động, Kafka có thể chọn replica ngoài ISR nếu cấu hình cho phép; replica đó có thể thiếu record đã được leader trước đây xác nhận, nên dữ liệu có nguy cơ mất. Đừng dùng unclean election chỉ để làm partition hiện trạng thái khả dụng; xem [bài Admin API](/vi/notes/messaging/kafka-admin-apis-and-topic-lifecycle/) để hiểu rõ điều kiện và hệ quả.

## 11. Leader election và reassignment giải quyết hai vấn đề khác nhau

Election chọn replica nào đang phục vụ đọc và ghi. Reassignment đổi tập broker giữ bản sao của partition. Có thể cần cả hai trong cùng một maintenance, nhưng thứ tự và dấu hiệu hoàn tất khác nhau.

Nếu broker vừa khởi động lại mà leader đang lệch, preferred election có thể khôi phục phân bố leadership. Nếu cần loại broker ra khỏi cluster, reassignment phải chuyển dữ liệu trước; election một mình không làm việc đó.

Lệnh election qua Admin API có thể thành công với một số partition và thất bại với số khác; các broker cũng có thể chưa cùng thấy leader mới ngay khi request hoàn tất. Vì thế, hãy xác nhận kết quả per-partition và đọc lại metadata trước khi kết luận maintenance xong. Xem [bài Admin API](/vi/notes/messaging/kafka-admin-apis-and-topic-lifecycle/) để phân biệt phản hồi của request với trạng thái cluster.

## 12. Reassignment là di chuyển dữ liệu

Khi một replica được chuyển từ broker A sang broker B, controller thêm replica đích, replica mới tải dữ liệu từ leader, rồi Kafka loại replica cũ khi đích đã bắt kịp. Trong lúc di chuyển, số replica tồn tại tạm thời có thể cao hơn RF cuối cùng.

Vì vậy, reassignment không chỉ là sửa metadata. Nó đọc và truyền dữ liệu trên disk và network, thay đổi page cache và cạnh tranh tài nguyên với producer, consumer và replication bình thường.

## 13. Tạo kế hoạch trước khi thực thi

Công cụ reassignment có thể tạo một đề xuất từ danh sách topic và broker đích, hoặc người vận hành có thể viết assignment đích khi đã biết chính xác yêu cầu. Đề xuất chỉ là kế hoạch; nó chưa bắt đầu di chuyển dữ liệu.

Với `Admin.alterPartitionReassignments`, request đích khai báo replica list cho từng partition; thứ tự replica cũng xác định replica ưu tiên. Hãy kiểm tra toàn bộ danh sách đích trước khi gửi. Future theo partition cho biết request khởi tạo được controller chấp nhận hay bị từ chối, còn quá trình copy phải được theo dõi riêng. Lệnh `listPartitionReassignments` giúp xem những partition còn đang chuyển.

Với việc gỡ broker, tài liệu Kafka 4.4 yêu cầu người vận hành tự xây assignment cho toàn bộ replica trên broker đó. Hãy kiểm tra từng partition và target trước khi thực thi; thuật toán đề xuất chung không thay cho hiểu biết về workload và failure domains.


Cùng quy trình ấy có thể dùng qua CLI ba bước. `bin/kafka-reassign-partitions.sh` có thể tạo assignment ứng viên từ danh sách topic và broker đích:

~~~bash
bin/kafka-reassign-partitions.sh --bootstrap-server broker:9092 \
  --topics-to-move-json-file topics-to-move.json \
  --broker-list "5,6" --generate
~~~

`--generate` chỉ in assignment hiện tại và đề xuất; nó chưa chuyển dữ liệu. Lưu assignment hiện tại làm phương án quay lại, rồi lưu đề xuất thành file riêng để người vận hành duyệt. Công cụ không tự phân tích kích thước partition, hot key, traffic hay dung lượng để tìm một phân bố tối ưu. Trước khi áp dụng, so từng partition với tải nguồn/đích, replica count, thứ tự leader và rack/zone. Nếu đã biết placement chính xác, có thể tự viết JSON và bỏ qua bước generate; khi đó người viết chịu trách nhiệm kiểm tra toàn bộ target.

Sau khi duyệt, cùng file target đi qua bước khởi chạy và xác minh:

~~~bash
bin/kafka-reassign-partitions.sh --bootstrap-server broker:9092 \
  --reassignment-json-file move.json --execute

bin/kafka-reassign-partitions.sh --bootstrap-server broker:9092 \
  --reassignment-json-file move.json --verify
~~~

Verify báo trạng thái từng partition, chẳng hạn đã hoàn tất, đang chạy hoặc thất bại. Lưu lại đúng file target để truy vấn trạng thái và đối chiếu kết quả; sau khi báo hoàn tất, mô tả topic để kiểm tra replica list, leader và ISR. Cú pháp ví dụ theo tài liệu Kafka 4.4; dùng đúng phiên bản công cụ và xác nhận cluster đích trước thao tác.

## 14. Kiểm tra assignment đích

Với mỗi partition, xác nhận số replica, broker tồn tại, disk còn chỗ, rack/zone phù hợp và leader placement dự kiến. Tránh đặt các replica của cùng partition vào cùng một failure domain nếu mục tiêu là chịu lỗi rack.

Một assignment có đủ số broker vẫn có thể sai nếu dồn nhiều replica nóng vào một node hoặc vi phạm constraint về rack. So sánh tải và dung lượng theo broker, không chỉ đếm số partition.

## 15. Replica mới phải bắt kịp trước khi replica cũ rời đi

Khi bắt đầu chuyển từ [1, 2, 3] sang [1, 3, 4], replica trên broker 4 phải sao chép log hiện có và tiếp tục theo các ghi mới. Chỉ khi replica đích đủ điều kiện, Kafka mới hoàn tất việc loại broker 2 khỏi tập replica.

Bước sao chép này giữ được redundancy trong quá trình thay đổi nếu precondition đúng, nhưng nó cần chỗ cho dữ liệu tạm thời và network để truyền bản sao. Nếu node đích không thể catch up, đừng xóa replica cũ bằng tay để “giải phóng” thao tác.

## 16. Thay đổi RF cũng là một reassignment

Replication factor là số replica được gán cho mỗi partition. Tăng RF thêm replica mới rồi chờ chúng bắt kịp; giảm RF loại replica khỏi tập lưu trữ và làm giảm mức dự phòng. Giá trị default RF của broker chỉ ảnh hưởng topic được tạo sau đó, không tự thay replica list của topic đã tồn tại.

Ví dụ, để tăng RF từ 2 lên 3 cho partition `foo1-1`, assignment đích phải nêu đủ ba broker:

~~~json
{"version":1,"partitions":[{"topic":"foo1","partition":1,"replicas":[5,6,4]}]}
~~~

Gửi assignment bằng `--execute`, đợi replica mới sao chép log rồi bắt kịp các ghi mới; sau đó dùng `--verify` và `kafka-topics.sh --describe` để kiểm tra RF, replica list, leader và ISR. Trước khi tăng, xác nhận broker và rack đích đủ disk/network. Trước khi giảm, tính lại số lỗi broker mà partition cần chịu được và kiểm tra `min.insync.replicas`. RF=3 chỉ nói có ba replica được gán; nó không chứng minh cả ba đang đồng bộ hay tự đặt ngưỡng ISR. Việc đổi con số không tự tạo thêm tài nguyên.


## 17. Chia reassignment thành batch theo khả năng cluster

Di chuyển nhiều partition đồng thời có thể nhanh hơn trên lịch nhưng gây đỉnh đọc disk, ghi network và CPU. Chia batch theo dữ liệu cần chuyển, broker nguồn/đích và mức tải ứng dụng sẽ giúp ta quan sát tác động sớm.

Batch nhỏ hơn mất thời gian thao tác và có thể kéo dài maintenance. Batch quá lớn lại biến một kế hoạch có thể dừng thành một làn sóng khó kiểm soát. Chọn độ rộng theo capacity đo được và khả năng phục hồi nếu một batch thất bại.

## 18. Throttle giới hạn ảnh hưởng và cũng giới hạn tốc độ bắt kịp

Kafka có thể giới hạn replication bandwidth trong reassignment. Throttle cao làm dữ liệu chuyển nhanh hơn nhưng chiếm nhiều network và disk hơn; throttle thấp bảo vệ traffic ứng dụng nhưng có thể khiến replica không đuổi kịp log mới.

Nếu tốc độ ghi vào broker vượt throttle, replication có thể không tiến triển. Theo dõi cả network/IO và lag của replica; đừng chỉ nhìn việc reassignment vẫn còn trạng thái “đang chạy”.

## 19. Theo dõi tiến độ và dọn throttle

Khi replica bắt kịp, lag phải giảm dần. Nếu lag đứng yên, kiểm tra throttle so với tốc độ ghi, network, disk và lỗi follower trước khi tăng giới hạn. Tăng throttle mà không theo dõi latency client có thể đổi một sự cố chậm thành sự cố tải.

Sau khi reassignment hoàn tất, chạy bước verify theo tài liệu của phiên bản. Tài liệu Kafka 4.4 nói công cụ verify sẽ gỡ throttle của reassignment đã hoàn thành; nếu bỏ quên throttle, replication bình thường có thể tiếp tục bị giới hạn.

Admin API cũng có `listPartitionReassignments` để truy vấn các lần di chuyển đang chạy. Danh sách này giúp theo dõi tiến độ, nhưng sau khi nó trống vẫn cần mô tả placement cuối để xác nhận replica nằm đúng broker và thứ tự mong muốn.


CLI có thể gắn giới hạn replication ngay với lần chạy reassignment. `--throttle` tính theo byte mỗi giây giữa broker; `--replica-alter-log-dirs-throttle` giới hạn riêng tốc độ chuyển replica giữa các log directory trên cùng broker. Hai giới hạn này độc lập:

~~~bash
bin/kafka-reassign-partitions.sh --bootstrap-server broker:9092 \
  --execute --reassignment-json-file move.json \
  --throttle 50000000 --replica-alter-log-dirs-throttle 100000000
~~~

Nếu cần điều chỉnh giới hạn khi tác vụ vẫn chạy, Kafka 4.4 cho phép gửi lại cùng assignment với `--additional`. Khi mọi partition đã xong, chạy `--verify` bằng chính file target; công cụ gỡ các throttle mà nó đặt cho lần reassignment đó. Hãy đọc thông báo gỡ throttle và kiểm tra cấu hình còn lại trước khi đóng runbook:

~~~bash
bin/kafka-reassign-partitions.sh --bootstrap-server broker:9092 \
  --additional --execute --reassignment-json-file move.json \
  --throttle 70000000

bin/kafka-reassign-partitions.sh --bootstrap-server broker:9092 \
  --verify --reassignment-json-file move.json
~~~

## 20. Rollback cần một assignment ngược

Lưu trạng thái assignment gốc trước khi chạy. Nếu target mới không ổn, ta có thể lập một reassignment ngược từ trạng thái hiện tại về assignment đã lưu, rồi theo dõi nó như một lần di chuyển khác.

Đó là một thao tác bù, không phải nút hoàn tác tức thời. Nó cũng cần capacity và thời gian sao chép; nếu broker ban đầu đang hỏng, chuyển dữ liệu trở lại có thể đưa lỗi cũ vào cluster lần nữa.

## 21. Hủy thao tác giữa chừng cần đúng phiên bản và mục tiêu

Trong Kafka 4.4, `Admin.alterPartitionReassignments` nhận `Optional.empty()` để hủy reassignment đang chạy của partition đó. Future có thể trả `NoReassignmentInProgressException` nếu không có lần di chuyển đang hoạt động. Đây là yêu cầu dừng lần di chuyển hiện tại; nó không chọn một assignment đích mới.

Sách mô tả cờ `--cancel` của phiên bản công cụ trong sách như một cách đưa replica set về trạng thái trước khi reassignment bắt đầu; thứ tự replica có thể khác. Nếu broker cũ đang hỏng, quá tải hoặc cần rút khỏi cluster, quay về trạng thái đó có thể đặt replica trở lại broker cần rời đi. Xác định placement mong muốn trước khi hủy, đọc lại trạng thái sau khi controller xử lý, rồi gửi một reassignment mới nếu cần. Hủy lệnh và lập assignment thay thế là hai quyết định riêng.


## 22. Loại broker chỉ sau khi mọi replica đã được chuyển

Một quy trình decommission trong Kafka 4.4 bắt đầu bằng việc cordon broker, chuyển toàn bộ replica trên node tới broker còn lại, kiểm tra hoàn tất, rồi mới tắt và unregister broker. Nếu chỉ tắt node trước, partition có thể thành under-replicated và việc di chuyển phải xử lý dưới áp lực sự cố.

Đếm partition và kiểm tra từng assignment sau reassignment. “Không có client đang kết nối” không chứng minh broker không còn replica lưu dữ liệu.


Khi cần rút nhiều partition khỏi cùng một broker, leadership có thể được chuyển trước để dàn lưu lượng sao chép ra các broker còn lại. Kafka có quy trình graceful shutdown để đồng bộ log và chuyển leader khi broker dừng có trật tự; điều kiện là mỗi partition trên broker còn ít nhất một replica sống. Đây vẫn là lần chuyển leader, còn reassignment mới thay đổi nơi lưu replica. Khởi động lại broker không đổi replica list, và automatic leader rebalance có thể đưa leadership về replica ưu tiên sau đó. Nếu tạm đổi cấu hình cân bằng leader để phục vụ đợt di chuyển, ghi lại giá trị cũ và khôi phục sau khi xác minh placement cùng tải.

## 23. Rack awareness là một phần của assignment

Rack-aware placement phân tán replica theo rack hoặc zone để một lỗi hạ tầng không làm mất nhiều replica cùng partition. Reassignment cần tôn trọng constraint đó, trừ khi có một lý do được đánh giá rõ và mức rủi ro được chấp nhận.

Nếu các rack có số broker khác nhau, số replica và dung lượng có thể lệch giữa rack. Capacity plan phải xem cả storage và replication traffic, không chỉ số lượng broker.


Sách nêu `--disable-rack-aware` như một cách ép đề xuất bỏ qua constraint rack. Tài liệu Kafka 4.4 không liệt kê cờ này trong hướng dẫn reassignment hiện hành, nên hãy kiểm tra `--help` của đúng bản tool trước khi dùng. Nếu release còn hỗ trợ, xem đây là override có thể đặt các replica cùng partition vào một failure domain; chỉ cân nhắc khi đã chấp nhận rõ rủi ro và kiểm tra lại assignment.

## 24. Tách leader balancing khỏi replica balancing

Replica distribution ảnh hưởng nơi dữ liệu được lưu. Leader distribution ảnh hưởng broker nhận phần lớn request đọc/ghi. Một assignment cân bằng replica vẫn có thể tạo lệch leaders, nhất là ngay sau khi chuyển broker.

Sau khi di chuyển replica, xem leaders, bytes in/out, request latency và tải theo node. Nếu cần, thực hiện preferred leader election sau khi replica đích khỏe; đừng dùng election trước khi dữ liệu bắt kịp.

## 25. Thay cấu hình theo scope của nó

Chương 12 chia thay đổi động thành bốn loại tài nguyên: topic, broker, user và client. Mỗi loại có những cấu hình riêng; tên key giống nhau không có nghĩa là scope hay tác động cũng giống. `kafka-configs.sh` là công cụ dòng lệnh sách dùng để quản lý các thay đổi này, còn Admin API Java cung cấp giao diện lập trình cho thao tác tương ứng.

Cấu hình Kafka có thể áp dụng cho một broker, mặc định toàn cluster, topic hoặc client. Với broker, hãy xác định giá trị đến từ file tĩnh, override động per-broker, override mặc định động toàn cluster hay mặc định Kafka. Với user/client, xác định danh tính hoặc quota được chọn; với topic, phân biệt override riêng với giá trị broker mặc định.

Các ví dụ broker trong sách cho thấy vì sao phải đọc cả scope lẫn hệ quả. `min.insync.replicas` đặt ngưỡng ISR cho ghi với producer `acks=all`: nếu số replica đồng bộ thấp hơn ngưỡng, ghi bị từ chối. `unclean.leader.election.enable` có thể cho replica ngoài ISR lên làm leader để khôi phục khả dụng, nhưng chấp nhận nguy cơ mất record chưa sao chép. `max.connections` và giới hạn theo IP kiểm soát số kết nối mà broker tiếp nhận. Các lựa chọn này đánh đổi độ bền, khả dụng hoặc tài nguyên kết nối; không nên đổi chỉ vì tên config có vẻ liên quan đến sự cố.

Thay sai scope có thể tạo khác biệt giữa các broker hoặc ảnh hưởng cả cluster khi ta định thử một node. Câu lệnh thay đổi cần đi cùng phép đọc lại để xác nhận giá trị hiệu lực. Sách đề cập file cấu hình cho automation; tùy chọn và định dạng có thể khác theo bản Kafka, nên khớp phiên bản công cụ và đọc help trước khi đưa lệnh vào runbook.

## 26. Cấu hình động có thứ tự ưu tiên

Trong Kafka 4.4, dynamic per-broker config có ưu tiên cao hơn dynamic cluster-wide default; giá trị cluster-wide có ưu tiên hơn file cấu hình tĩnh; cuối cùng mới tới mặc định của Kafka. Xóa override động sẽ làm giá trị quay về lớp cấu hình tiếp theo, chứ không nhất thiết thành giá trị mặc định cuối cùng.

Với mỗi thay đổi, ghi cả giá trị cũ, lớp đang cung cấp giá trị và cách quay lại lớp trước. Nếu hai nơi cùng định nghĩa một key, một “sửa ở file” có thể không đổi hành vi đang chạy.

## 27. Thay mặc định cluster-wide có blast radius lớn

Dynamic cluster default có thể cập nhật cấu hình cho nhiều broker cùng lúc; per-broker config chỉ thay một node. Thử nghiệm một giá trị trên một broker có ích khi muốn đo phản ứng, nhưng nó cũng có thể tạo configuration drift tạm thời.

Ghi rõ thời điểm và điều kiện để đưa giá trị thử về đồng nhất. Đừng để phép thử trở thành trạng thái lâu dài không ai nhớ.

## 28. Cấu hình read-only cần rolling restart

Một số broker config có update mode read-only, nghĩa là thay đổi cần khởi động lại broker. Cấu hình khác có thể update per-broker hoặc cluster-wide. Chỉ tên config chưa đủ để biết nó có cần restart: xem update mode của đúng phiên bản.

Khi cần restart, áp dụng theo từng broker và xác minh cluster sau mỗi lượt. Không khởi động đồng thời nhiều broker hơn mức quorum, ISR và availability budget cho phép.

## 29. Xác nhận cấu hình thực sự có hiệu lực

Sau khi đổi, đọc lại cấu hình động và so với file tĩnh; sau khi restart, xác nhận broker đã khởi động với giá trị mong muốn. Một lệnh alter được chấp nhận không chứng minh broker có thể dùng giá trị đó hoặc mọi node đã nhận cùng trạng thái.

Cần phân biệt `kafka-configs.sh --describe` với Java Admin API. CLI liệt kê override được đặt riêng, không tự ghép chúng với mọi giá trị nền để cho ra cấu hình hiệu lực hoàn chỉnh. `describeConfigs()` của Admin API Kafka 4.4 có thể trả cả giá trị mặc định và nguồn của config, còn giá trị nhạy cảm vẫn bị che. Khi tự động hóa, đối chiếu override với cấu hình tĩnh và nguồn giá trị mặc định được quản lý; đừng xem một danh sách override là bản sao đầy đủ của trạng thái cấu hình. Bài [Admin API và vòng đời topic](/vi/notes/messaging/kafka-admin-apis-and-topic-lifecycle/) giải thích hai cách đọc này.

Nếu validation thất bại, giữ workload ổn định và điều tra từng nguyên nhân. Đừng tiếp tục rollout một key khi chưa biết nó đã được áp dụng ở node nào.

## 30. Nâng Kafka là thay đổi tương thích nhiều phía

Nâng một cluster liên quan broker, client, Connect/Streams nếu có, Java runtime, protocol và định dạng metadata. Có thể phần mềm broker mới khởi chạy nhưng client cũ vẫn gọi API đã bị loại bỏ hoặc cluster cần một bước migration riêng.

Trước khi chọn đích, lập bảng phiên bản hiện tại của mọi thành phần và đọc hướng dẫn nâng cấp cho đường đi chính xác đó. Tài liệu Kafka 4.4 nêu đường nâng server từ 3.3.x đến 4.3.0; đừng suy ra mọi phiên bản cũ đều có cùng lộ trình.

## 31. Đọc thay đổi của release đích trước khi cài binary

Release notes và upgrade guide có thể nêu API/config bị gỡ, thay đổi mặc định, yêu cầu mode mới hoặc ràng buộc format lưu trữ. Chẳng hạn Kafka 4.0 bỏ các API cũ và chỉ hỗ trợ KRaft; Kafka 4.4 yêu cầu broker cùng phiên bản hoặc mới hơn công cụ đã format storage directory.

Một bài học chung là kiểm tra cả mã nguồn lẫn công cụ khởi tạo dữ liệu. Phiên bản executable không phải điều kiện tương thích duy nhất.

## 32. Rolling upgrade giới hạn mỗi lần chỉ một broker

Một rolling upgrade tránh dừng toàn cluster cùng lúc: dừng một broker, thay binary, khởi động lại, chờ broker gia nhập và xác minh cluster rồi mới sang node tiếp theo. Trình tự phải xét broker/controller role, replication factor, ISR và số node còn khả dụng.

Rolling không đồng nghĩa không gián đoạn. Leader chuyển, client retry, request latency và under-replicated partitions vẫn có thể xuất hiện trong lúc node rời cluster.

## 33. Đặt gate giữa mỗi broker

Sau từng node, xác nhận broker đã đăng ký, replica bắt kịp, ISR ổn định, không có offline partition, controller/quorum khỏe và client SLI trở lại baseline. Chỉ tiếp tục khi các điều kiện này đúng trong cửa sổ quan sát đã định.

Nếu gate thất bại, dừng ở node hiện tại. Không nâng broker tiếp theo chỉ vì “đã làm được một nửa”; tiến độ không quan trọng hơn trạng thái an toàn của dữ liệu.

## 34. Binary và feature version là hai bước khác nhau

Trong một số đường nâng cấp KRaft, ta cài binary mới cho broker trước, quan sát cluster, rồi mới finalize feature version hoặc metadata version. Feature version mở khả năng ghi metadata mới mà binary cũ có thể không hiểu.

Chỉ thực hiện bước finalize khi toàn bộ broker và client liên quan đã vượt qua gate tương thích. Trình tự cụ thể phải theo upgrade guide của release đích; lệnh finalize không phải bước dọn dẹp có thể chạy tùy lúc.

## 35. Hạ binary không tự hạ metadata

Binary là chương trình đang chạy; metadata version mô tả khả năng và cấu trúc dữ liệu cluster đã ghi. Cài lại binary cũ không tự xóa metadata mới hoặc biến các bản ghi cluster trở về dạng cũ.

Vì vậy, rollback phần mềm chỉ an toàn nếu binary đích vẫn đọc được metadata và feature đã finalize. Trả lời câu hỏi downgrade cần kiểm tra cả hai trục: phần mềm nào đang chạy và metadata/feature nào đã được ghi.

## 36. Khả năng downgrade tùy metadata change của từng release

Kafka ghi rõ việc hạ metadata không được hỗ trợ ở các release có metadata changes; khả năng downgrade phụ thuộc các phiên bản nằm giữa đích và hiện tại. Không thể suy luận “upgrade xong thì rollback được” chỉ từ việc binary cũ vẫn còn trong thư mục.

Trước bước finalize, xác định cửa sổ rollback còn mở tới đâu. Khi metadata version vượt ranh giới tương thích, phương án khôi phục có thể là forward-fix hoặc restore/cluster migration đã được thiết kế, không phải hạ version một bước.

## 37. ZooKeeper sang KRaft là một migration riêng

Kafka 4.0 trở lên không còn hỗ trợ ZooKeeper mode. Một cluster ZooKeeper không thể chỉ thay binary để chạy như KRaft; cần làm migration theo quy trình riêng, kiểm tra metadata, controller và trạng thái cluster.

Tách migration kiến trúc khỏi rolling upgrade thông thường. Nếu chưa hoàn thành đường chuyển mode được tài liệu hỗ trợ, dừng kế hoạch nâng phiên bản.

## 38. Công cụ format storage cũng có ranh giới tương thích

Kafka 4.4 ghi rõ storage directory do phiên bản kafka-storage mới format không forward-compatible: broker phải cùng phiên bản hoặc mới hơn công cụ đã format directory, bất kể release version được chọn lúc format. Điều này ảnh hưởng cả việc chuẩn bị node mới lẫn suy nghĩ về downgrade.

Đừng chạy công cụ format lên dữ liệu đang có để “sửa” node nếu chưa biết chính xác tác động. Quy trình node mới phải giữ cluster ID, role, directory và phiên bản theo hướng dẫn đúng release.

## 39. Controller quorum có kế hoạch bảo trì riêng

Trong KRaft, controller giữ metadata log và cần majority để tiếp tục một số hoạt động quản trị. Thay đổi broker không tự động thay đổi membership controller; thêm hoặc loại controller cần bước riêng và đúng trạng thái quorum.

Theo dõi controller leader, majority, metadata lag và trạng thái membership trước khi làm việc trên controller. Lịch bảo trì phải tính failure budget của quorum độc lập với replication factor của data partition.

## 40. Phục hồi bắt đầu bằng việc xác định lỗi nào đang xảy ra

Broker không khởi động, partition offline, replica tụt lại, topic delete kẹt và record không đọc được là các triệu chứng khác nhau. Mỗi tình huống có state khác nhau; thao tác đúng cho một tình huống có thể làm hỏng tình huống khác.

Thu thập broker log, controller/quorum state, assignment, ISR, disk và thời điểm sự cố trước khi can thiệp. Nếu cluster đang mất redundancy, ưu tiên bảo toàn replica còn tốt và tránh thao tác phá hủy.

## 41. Log segment giúp điều tra dữ liệu tại disk

`kafka-dump-log.sh` đọc segment theo partition để xem metadata record như offset, kích thước, compression và checksum. Chế độ `--print-data-log` còn in nội dung key/value; cờ `--value-decoder-class` nhận decoder để giải mã message đã serialize. Decoder phải khớp encoding của ứng dụng, và kết quả vẫn cần schema cùng quy ước producer để giải thích ý nghĩa nghiệp vụ.

Dùng tool của đúng release và ưu tiên kiểm tra bản sao dữ liệu khi quy trình cho phép. Đây là công cụ chẩn đoán: tìm thấy record bất thường không phải lý do để xóa record hoặc segment bằng tay.


## 42. Hiển thị payload có thể lộ dữ liệu

Payload có thể chứa thông tin cá nhân, secret hoặc dữ liệu nghiệp vụ. Chỉ bật chế độ in data khi câu hỏi điều tra cần nội dung; giới hạn partition, segment và offset, bảo vệ output, rồi che dữ liệu nhạy cảm trước khi chia sẻ log.

Định dạng Kafka cho biết bytes nào là key/value. Nó không chứng minh ứng dụng đã diễn giải các bytes ấy đúng; nếu cần hiểu payload, kiểm tra decoder, schema và phiên bản producer cùng dữ liệu.


## 43. Kiểm tra index không thay thế phục hồi broker

Sách phân biệt `--index-sanity-check`, kiểm tra index có dùng được không, với `--verify-index-only`, tìm mismatch mà không in mọi entry. Broker cũng có thể kiểm tra index khi khởi động sau một lần dừng không sạch.

Các cờ này khoanh vùng vấn đề; chúng không tạo lại index, sửa segment hay chứng minh replica giống nhau. Đối chiếu log, bản sao replica và tool của đúng release trước khi chọn quy trình phục hồi. Đừng xóa index chỉ vì lệnh kiểm tra báo lỗi.


## 44. Replica verification có thể tạo tải như một lần đọc lớn

Công cụ replica verification trong sách đọc log trên các replica của partition, so sánh record trong vùng dữ liệu còn lưu và báo maximum lag. Nó chạy lặp tới khi bị dừng, có thể bắt đầu từ offset cũ và đọc nhiều replica song song. Đây là một lượt quét dữ liệu có thể tiêu thụ nhiều disk/network, gần với reassignment hơn là health check nhẹ.

Giới hạn broker, topic và thời gian chạy; theo dõi I/O cùng latency ứng dụng. Phép so sánh phát hiện chênh lệch chứ không sửa replica. Follower tiếp tục từ checkpoint, nên nếu segment cũ đã bị xóa trên broker thì replication thông thường không lấp lại khoảng trống. Trong Kafka 4.4, ví dụ sách dùng `--topic-white-list`; cờ này được thay bằng `--topics-include`. Kiểm tra cú pháp theo release trước khi chạy. [Kafka 4.4 Upgrade Guide](https://kafka.apache.org/44/getting-started/upgrade/)


## 45. Ví dụ sửa ZooKeeper trong sách là bối cảnh lịch sử

Sách mô tả việc buộc chuyển controller bằng cách xóa znode `/admin/controller`; cluster ZooKeeper sẽ bầu controller khác theo cơ chế của thời kỳ đó, không chọn trước broker đích. Đây là thao tác trực tiếp lên metadata, không phải runbook vận hành thường ngày.

Với topic deletion bị mắc, sách còn nêu cách xóa yêu cầu đang chờ dưới `/admin/delete_topic/<topic>`; nếu controller đã giữ yêu cầu trong cache, sách đề nghị chuyển controller để nó đọc lại state. Phần xóa topic thủ công yêu cầu dừng toàn bộ broker rồi sửa metadata tại `/brokers/topics/<topic>` và dọn thư mục partition trước khi khởi động lại. Đây là ví dụ của kiến trúc ZooKeeper trong sách, không phải các bước khôi phục có thể chuyển nguyên xi sang Kafka hiện nay.

Kafka 4.4 dùng KRaft; hãy theo hướng dẫn controller quorum của đúng phiên bản thay vì chuyển bước xóa znode thành một lệnh tự nghĩ ra. Nếu không có thao tác được hỗ trợ rõ ràng cho sự cố, thu thập state và dùng quy trình có review.


## 46. Không tự sửa internal topic hoặc metadata của cluster

Kafka 4.4 cảnh báo không tự tăng partition của các internal state topic như <code>__consumer_offsets</code>, <code>__transaction_state</code>, <code>__share_group_state</code> hay <code>__cluster_metadata</code>. Những topic này gắn với cách coordinator và metadata được phân vùng; sửa tay có thể làm state không nhất quán hoặc hỏng dữ liệu.

Quyền truy cập file hoặc API không có nghĩa thao tác ấy an toàn. Hãy để Kafka quản lý internal topics trừ khi hướng dẫn chính thức cho đúng feature nói rõ khác.

## 47. Ví dụ: thay broker 2 bằng broker 4

Cluster có broker 1–4. Topic đơn hàng có RF=3; một partition đang có replica [1, 2, 3]. Ta muốn thay broker 2 bằng broker 4, còn broker 1 và 3 vẫn giữ dữ liệu. Assignment đích là [1, 3, 4], nếu rack và dung lượng của broker 4 phù hợp.

Giả sử tổng dữ liệu cần sao chép là 1 TiB và phần băng thông reassignment có thể dùng ổn định là 40 MiB/s. Trong điều kiện lý tưởng, lần sao chép cần khoảng 7,3 giờ; thời gian thực tế lâu hơn khi có ghi mới, retry, disk wait hoặc nhiều partition cùng tranh tài nguyên. Ta giữ broker 2 cho tới khi mọi partition hoàn tất, kiểm tra lại replica list, ISR, leader, lag và trạng thái client, rồi mới decommission node.

## 48. Chỉ đổi throttle để kiểm tra giả thuyết

Giả sử traffic ghi vào partition nóng khoảng 30 MiB/s nhưng throttle reassignment chỉ cho 20 MiB/s. Replica mới có thể không bao giờ bắt kịp vì dữ liệu mới đến nhanh hơn tốc độ sao chép.

Chỉ đổi một điều kiện: tăng giới hạn lên 40 MiB/s, nếu network và disk còn capacity. Khi đó replication có cơ hội vượt lượng ghi mới và lag có thể giảm; đồng thời tải cluster tăng, nên ta theo dõi producer latency, disk wait và ISR. Nếu lag vẫn không giảm, quay lại tìm bottleneck khác thay vì tăng throttle liên tục.

## 49. Tự kiểm tra: quay lại binary cũ có đủ rollback không?

Ta đã nâng broker binaries và finalize một metadata feature mới. Sau đó phát hiện client cũ gặp lỗi. Có thể chỉ cài lại binary cũ để khôi phục không?

**Lời giải:** Chưa thể kết luận. Binary cũ có thể không đọc được metadata/feature mới; việc cài binary không tự đảo ngược dữ liệu metadata. Hãy kiểm tra release notes và điều kiện downgrade của mọi version nằm giữa. Nếu metadata đã vượt ranh giới hỗ trợ, chọn forward-fix hoặc kế hoạch khôi phục khác đã được chứng minh trước khi thay đổi.

## 50. Tóm tắt

Vận hành Kafka cần đi theo state: ghi nhận baseline, đặt điều kiện an toàn, thay đổi một phần, xác minh và chỉ tiếp tục khi gate đạt. Graceful shutdown giảm gián đoạn dự kiến; preferred election cân bằng leader; reassignment chuyển dữ liệu và cần capacity, throttle, verify cùng phương án ngược.

Rolling upgrade còn phải xét client, broker, protocol, feature/metadata và storage tool. Binary downgrade không tự hạ metadata; ZooKeeper-to-KRaft là migration riêng. Các thao tác trực tiếp lên metadata và internal topic trong phần sách cũ là cảnh báo lịch sử, không phải hướng dẫn phục hồi hiện hành.

Khi cluster lớn dần, các thao tác thủ công trong chương này cũng khó quản lý hơn. Tự động hóa có thể giảm việc lặp lại, nhưng không thay thế monitoring: cần quan sát broker, cluster và client để biết hệ thống còn khỏe không, và thay đổi vừa rồi có đạt kết quả mong muốn không.

Nguồn: *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 5, phần Leader Election và Reassigning Replicas, PDF pp.213–216; chương 12, các phần cấu hình và partition operations, PDF pp.497–504 và 514–532. Các thủ tục Admin API nền được trình bày ở [bài Admin API](/vi/notes/messaging/kafka-admin-apis-and-topic-lifecycle/), cài đặt và phụ lục công cụ được phân loại ở [bài cài đặt và cấu hình Kafka](/vi/notes/messaging/kafka-installation-configuration-and-capacity/). Đối chiếu tài liệu [Kafka 4.4 Admin API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/admin/Admin.html), [Upgrade Guide](https://kafka.apache.org/44/getting-started/upgrade/), [Basic Operations](https://kafka.apache.org/44/operations/basic-kafka-operations/), [Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/), [KRaft Operations](https://kafka.apache.org/44/operations/kraft/), [ZooKeeper-to-KRaft migration](https://kafka.apache.org/44/getting-started/zk2kraft/) và [Monitoring](https://kafka.apache.org/44/operations/monitoring/).

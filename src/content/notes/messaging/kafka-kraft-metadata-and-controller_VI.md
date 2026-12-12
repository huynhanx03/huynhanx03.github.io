---
title: "KRaft, metadata và controller trong Kafka"
category: "Messaging"
tags: ["kafka", "kraft", "metadata", "controller", "distributed-systems"]
description: "Theo dõi cách Kafka đồng bộ metadata bằng KRaft, cách controller ra quyết định và vì sao quorum metadata khác replication của record."
updated: 2026-11-12
translationKey: "messaging/kafka-kraft-metadata-and-controller"
draft: false
---

Khi ta tạo topic mới, Kafka phải chọn broker nào giữ từng partition, replica nào làm leader và cấu hình nào áp dụng. Những quyết định đó không phải record mà producer gửi vào topic. Chúng là thông tin mô tả cách cả cluster được tổ chức. Nếu controller đang đổi leader trong lúc một broker khác vẫn nhận record, hai việc ấy đang diễn ra ở hai đường xử lý khác nhau.

Bài này tách hai đường đó ra rồi nối chúng lại: data plane phục vụ record; control plane quản lý metadata và quyết định cluster. Ta sẽ theo một thay đổi metadata từ lúc được yêu cầu đến lúc được quorum xác nhận, rồi xem controller có thể đổi mà broker vẫn phục vụ partition ra sao.

Ở [record, topic, partition và offset](/vi/notes/messaging/kafka-records-topics-partitions-and-offsets/), ta đã xác định record thuộc log của một partition. [Broker, log segment và lưu trữ](/vi/notes/messaging/kafka-brokers-logs-and-storage/) đi theo record trong broker; [replication, ISR và acknowledgements](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/) giải thích các replica của partition. Ở đây, ta chuyển sang metadata của cluster và controller.

## 1. Một thao tác quản trị cần trạng thái chung của cluster

Giả sử ứng dụng yêu cầu tạo topic `orders-v2` với ba partition. Kafka cần cấp topic ID, xác định partition nào đặt trên broker nào, chọn replica, ghi cấu hình và báo cho các broker biết metadata mới. Nếu mỗi broker tự quyết theo góc nhìn riêng, chúng có thể phân phối replica khác nhau hoặc xử lý một request theo hai trạng thái xung đột.

Cluster vì thế cần một nguồn trạng thái metadata có thứ tự nhất quán và một nơi ra quyết định khi trạng thái thay đổi. Nơi quyết định ấy là active controller. Câu hỏi cần theo dõi không chỉ là “broker nào giữ dữ liệu?” mà còn là “ai được quyền thay đổi bản đồ cluster, và các node biết bản đồ mới bằng cách nào?”.

## 2. Data plane và control plane làm hai việc khác nhau

**Data plane** là đường producer gửi record, broker leader nối record vào log, follower sao chép log và consumer fetch dữ liệu. Nó vận hành theo partition và replica của topic. Đường này là trọng tâm của các note về [broker và storage](/vi/notes/messaging/kafka-brokers-logs-and-storage/) và [replication](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/).

**Control plane** quản lý thành viên broker, topic, partition assignment, cấu hình và các thay đổi leadership. Trong Kafka hiện hành, controller điều phối phần này; KRaft dùng một quorum controller để lưu và đồng bộ metadata. Hai plane liên hệ với nhau vì controller có thể quyết định leader của partition, nhưng chúng không dùng cùng log, cùng quorum hay cùng mục tiêu replication.

## 3. Hình trong sách mô tả thời kỳ Kafka dựa vào ZooKeeper

Hình 2-1 và phần cài đặt ở Chương 2 của *Kafka: The Definitive Guide*, ấn bản thứ hai, mô tả Kafka broker làm việc cùng ZooKeeper. Broker đăng ký vào ZooKeeper; controller dùng thông tin coordination ở đó để theo dõi cluster và phản ánh thay đổi. Trong sơ đồ thời kỳ ấy, ZooKeeper là dịch vụ coordination riêng: Kafka cần biết node nào đang tham gia và trạng thái nào đã được đồng thuận trước khi phản ánh một thay đổi của cluster.

Một ZooKeeper ensemble gồm các server cùng giữ trạng thái. Một server làm leader, các server còn lại theo dõi và sao chép thay đổi; thao tác ghi chỉ được xác nhận khi có majority. Vì vậy ba voter cần hai phiếu và có thể chịu một voter dừng; năm voter cần ba phiếu và có thể chịu hai voter dừng. Thêm server chẵn không tự tăng số lỗi chịu được: ensemble bốn voter vẫn cần ba phiếu, giống ensemble ba voter. Các observer có thể phục vụ một phần tải đọc nhưng không bỏ phiếu và không làm tăng majority. Đây là cách diễn giải mô hình ensemble trong sách; khả năng phục hồi thực tế vẫn phụ thuộc kết nối, trạng thái log và cấu hình.

Các cổng trong cấu hình ZooKeeper cũng phản ánh hai kiểu giao tiếp. Client kết nối qua `clientPort`; các server liên lạc với nhau qua cổng peer và cổng bầu leader, thường được khai báo lần lượt ở hai trường trong `server.X=host:peerPort:leaderPort`. Mỗi tiến trình server cần một `myid` khớp với `X`, còn các node phải phân giải được hostname và truy cập được những cổng liên server. Mở cổng client không thay thế việc mở cổng peer/election giữa các node.

Trong cấu hình Kafka thời kỳ đó, `zookeeper.connect` là danh sách các địa chỉ `host:clientPort` của những server thuộc cùng ensemble; nhiều địa chỉ cho broker thêm điểm kết nối khi một server ZooKeeper không sẵn sàng. Phần `/path` tùy chọn đặt namespace gốc cho các node Kafka trong ZooKeeper, giống một chroot: nhiều ứng dụng có thể dùng chung ensemble mà dữ liệu coordination của Kafka nằm dưới một nhánh riêng. Nó không biến ensemble dùng chung thành một failure domain hay dịch vụ bảo mật tách biệt. Đây là cú pháp lịch sử của Kafka–ZooKeeper; Kafka hiện hành dùng KRaft. Chi tiết lệnh cài và file cấu hình của sách được chuyển sang bài [cài đặt, cấu hình và dung lượng Kafka](/vi/notes/messaging/kafka-installation-configuration-and-capacity/).

Hình 2-1 còn đặt metadata consumer cạnh ZooKeeper. Ở các consumer Kafka cũ, ZooKeeper giữ thông tin thành viên group, các topic group đăng ký và offset của từng partition để member khác có thể tiếp tục sau khi consumer lỗi. Theo phần lịch sử trên p89, từ consumer interface của Kafka 0.9, việc quản lý group và offset chuyển sang broker. Với đường commit ZooKeeper cũ, mỗi consumer ghi offset cho từng partition ở mỗi chu kỳ; chu kỳ ngắn giảm khoảng dữ liệu có thể đọc lặp sau sự cố nhưng tăng số lần ghi. Mốc một phút trong sách là hướng dẫn theo bối cảnh ZooKeeper ấy, không phải mặc định hay khuyến nghị cho Kafka hiện hành.

Các công cụ quản trị cũng chuyển từ kết nối trực tiếp tới ZooKeeper sang kết nối broker bằng `--bootstrap-server`. Kafka 4.0 đã bỏ chế độ ZooKeeper cùng các tùy chọn Admin `--zookeeper`; [compatibility guide Kafka 4.4](https://kafka.apache.org/44/getting-started/compatibility/) ghi rõ thay đổi này. Hiện nay group coordinator ghi offset commit vào topic compacted nội bộ `__consumer_offsets` ([tài liệu theo dõi offset của Kafka 4.4](https://kafka.apache.org/44/implementation/distribution/)); phần [poll và commit offset](/vi/notes/messaging/kafka-consumer-polling-offsets-and-commits/) giải thích checkpoint và khoảng replay chi tiết hơn. Vì vậy, giữ sơ đồ và consumer đời cũ ở đây để hiểu lịch sử kiến trúc, nhưng không áp đường lưu offset trong ZooKeeper sang Kafka mới. Chương 6 giới thiệu KRaft như một thiết kế ở thời điểm xuất bản; ta giữ bài học về membership, quyết định leader và metadata, rồi dùng tài liệu Kafka theo phiên bản để học cơ chế hiện nay.

## 4. Metadata mô tả cluster chứ không chứa record nghiệp vụ

Metadata gồm thông tin như broker hoặc node ID, topic và topic ID, partition, danh sách replica, leader, cấu hình và các phiên bản tính năng đã chốt. Từ trạng thái ấy, broker biết partition nào nó phục vụ, producer tìm đúng leader và admin client có thể yêu cầu thay đổi topology.

Một record như `OrderPaid` thuộc log của partition. Metadata nói partition đó có tên/ID gì, replica đặt ở đâu và leader hiện là ai. Nếu nhầm hai loại dữ liệu, ta có thể cho rằng controller quorum đang sao chép record nghiệp vụ hoặc replication factor của topic quyết định khả năng bầu controller. Đó là hai cơ chế khác nhau.

## 5. Metadata log là lịch sử thay đổi của trạng thái cluster

Trong KRaft, metadata không chỉ là một file cấu hình tĩnh mà các broker phải tự đồng bộ. Kafka ghi các thay đổi cluster thành record theo thứ tự trong metadata log. Từ chuỗi thay đổi đã commit, controller và broker dựng trạng thái metadata hiện tại.

Ví dụ, khi partition được tạo, metadata log cần thể hiện assignment của nó. Khi broker bị loại hoặc leader thay đổi, lại có thay đổi tương ứng. Thứ tự này giúp các node áp dụng cùng các bước theo cùng trình tự. Metadata log là log điều khiển cluster; nó không phải một topic người dùng để consumer ứng dụng subscribe.

## 6. KRaft tự quản lý quorum lưu metadata

KRaft đưa cơ chế Raft vào các Kafka controller. Các controller giữ bản sao của metadata log; một node hiện là leader của quorum và các node còn lại theo dõi log. Active controller đồng thời là nơi xử lý quyết định metadata của cluster.

Khi một thao tác cần thay đổi metadata, leader của quorum có thể ghi record tương ứng vào log metadata và chờ điều kiện quorum commit. Các controller sau đó áp dụng những record đã commit để dựng trạng thái. Kafka không cần một ZooKeeper riêng làm nguồn lưu metadata trong mô hình này; việc giữ metadata và bầu người dẫn đầu quorum nằm trong Kafka.

## 7. Voter, majority và khả năng tiếp tục quyết định

**Voter** là controller tham gia bỏ phiếu bầu leader và xác nhận tiến độ Raft. Với ba voter, quorum là hai; một voter có thể ngừng hoạt động mà đa số còn lại vẫn quyết định. Với năm voter, cần ba để giữ majority và có thể chịu hai voter lỗi độc lập. Để chịu được N voter hỏng đồng thời, quorum cần ít nhất `2N + 1` voter.

Majority chỉ cho biết metadata quorum còn có thể bầu leader và commit trạng thái metadata theo giao thức ([Kafka 4.4 KRaft operations](https://kafka.apache.org/44/operations/kraft/)). Nó không chứng minh mọi partition topic còn đủ replica, cũng không làm mọi API ghi dữ liệu sẵn sàng. Ngược lại, một topic có ba replica khỏe không thể thay cho metadata quorum đã mất majority.

## 8. Raft epoch giúp phân biệt các nhiệm kỳ leader

Quorum bầu một leader metadata theo nhiệm kỳ. Trong Raft, nhiệm kỳ thường được gọi là **term**; Kafka biểu diễn thông tin tương ứng bằng epoch. Khi leader mới được bầu, epoch tăng để node khác nhận ra lệnh hoặc trạng thái thuộc nhiệm kỳ cũ.

Epoch giúp fence một controller cũ có thể vừa mất liên lạc với đa số nhưng chưa biết mình đã mất vai trò. Cách epoch, voter và high watermark phối hợp được mô tả trong [KIP-595](https://cwiki.apache.org/confluence/pages/viewpage.action?pageId=158870126). Nếu node cũ tiếp tục cố thay đổi metadata, quorum và các broker có thể phân biệt nó với leader hiện hành. Nhờ đó, một trạng thái mạng phân mảnh không tạo ra hai nơi cùng được chấp nhận là nguồn quyết định metadata.

## 9. Active controller biến metadata log thành trạng thái dùng được

Metadata log lưu thay đổi; controller còn phải diễn giải chúng thành trạng thái cluster trong bộ nhớ. Sau khi record được commit, active controller áp dụng state machine để cập nhật thông tin broker, topic, assignment và leadership. Các controller dự phòng cũng theo dõi log để có thể tiếp quản trạng thái nếu leader hiện tại lỗi.

Tách log khỏi trạng thái trong bộ nhớ giúp giải thích phục hồi: node mới không cần đoán lại toàn bộ cấu hình từ mỗi broker. Nó đọc metadata log và snapshot phù hợp để tái dựng trạng thái đã commit. Thay đổi chưa commit chưa được xem như trạng thái cluster cuối cùng.

## 10. Broker giữ góc nhìn metadata để xử lý request

Broker cần biết topic nào tồn tại, partition nào nó phục vụ và replica nào đang làm leader. Nó cập nhật góc nhìn nội bộ khi nhận metadata từ controller. Nhờ vậy, request produce/fetch tới broker leader không cần hỏi controller cho từng record.

Metadata trong broker có thể chưa bắt kịp ngay trong lúc thay đổi đang lan truyền. Khi một client có thông tin leader cũ, Kafka có thể trả lỗi điều hướng hoặc client refresh metadata rồi gửi lại. Bài [record, topic, partition và offset](/vi/notes/messaging/kafka-records-topics-partitions-and-offsets/) giải thích client tìm partition; ở đây ta chú ý nguồn cluster-wide đã quyết định địa chỉ ấy.

Chương 6 mô tả broker theo dõi offset metadata cuối cùng đã lấy rồi chỉ xin các thay đổi mới hơn; broker cũng lưu metadata xuống đĩa để khởi động nhanh hơn khi cluster có rất nhiều partition. Sách gọi đường lấy này là `MetadataFetch`. Tên API trong sách thuộc mô tả thiết kế của thời điểm xuất bản; điều cần giữ là broker phải theo kịp metadata đã commit trước khi phục vụ theo vai trò hiện hành. Nếu broker còn dùng metadata cũ, cơ chế fencing sẽ ngăn nó nhận request client như thể nó vẫn đang giữ leadership.

## 11. Một thay đổi metadata đi qua nhiều bước

Một thao tác như tạo topic thường có thể hiểu qua chuỗi sau: admin client gửi request tới broker; broker chuyển yêu cầu tới controller; controller kiểm tra chính sách và chọn metadata cần đổi; controller quorum ghi thay đổi vào metadata log; quorum xác nhận commit; controller và broker áp dụng trạng thái mới; kết quả được trả về qua API.

Chi tiết từng API phụ thuộc phiên bản và request cụ thể, nhưng thứ tự tư duy này hữu ích: yêu cầu nhận được chưa có nghĩa metadata đã commit. Nếu client timeout trong lúc commit, kết quả có thể chưa rõ, cũng như khi một producer mất acknowledgement. Hãy kiểm tra trạng thái cluster sau đó thay vì kết luận request chắc chắn chưa tạo ra topic.

## 12. Broker đăng ký và duy trì session với controller

Controller theo dõi broker membership để biết node nào tham gia cluster. Kafka dùng heartbeat/session để nhận biết broker còn kết nối với controller; khi broker không duy trì session trong giới hạn cấu hình, controller có thể xem nó offline và xử lý các partition liên quan.

Đây là quan hệ control plane. Broker follower cũng có tiến độ replication riêng; một node có session với controller nhưng follower lag quá xa vẫn có thể bị loại khỏi ISR theo chính sách replica. “Broker còn sống”, “broker đã đăng ký” và “replica đang đồng bộ” không phải ba cách nói cùng một trạng thái.

Trong KRaft, “đã đăng ký” và “được phép phục vụ client” còn là hai trạng thái riêng. Broker có thể vẫn nằm trong metadata nhưng đang bị fenced khi mới khởi động hoặc khi mất lease/session với active controller; broker fenced bị bỏ khỏi metadata trả về client và không phục vụ client bằng góc nhìn metadata cũ. Kafka 4.4 còn tách liveness thành session với controller và tiến độ follower so với leader: một broker có thể online ở control plane nhưng replica dữ liệu vẫn tụt khỏi ISR. Đây là hai kiểm tra khác nhau, không phải hai cách đo cùng một heartbeat. [KIP-631](https://cwiki.apache.org/confluence/pages/viewpage.action?pageId=165227242) mô tả các trạng thái đăng ký/fencing; [thiết kế Kafka 4.4](https://kafka.apache.org/44/design/design/) phân biệt session broker với độ trễ replication.

## 13. Controller ra quyết định, broker leader phục vụ partition

Controller theo dõi membership và điều phối thay đổi leadership. Khi broker mất, controller đánh giá partition bị ảnh hưởng và ghi nhận leader mới theo trạng thái replica đủ điều kiện. Broker được chọn làm data leader mới mới là nơi nhận produce cho partition đó.

Active controller không đứng giữa từng byte record. Nó không nhận mọi message rồi chuyển tiếp sang broker; dữ liệu đi tới partition leader. Vì vậy, việc một controller bị bầu lại không tự đồng nghĩa mọi partition phải chuyển leader hoặc mọi producer phải mất kết nối. Mức ảnh hưởng còn tùy broker/partition nào hỏng và thay đổi metadata nào đang diễn ra.

## 14. Metadata quorum và ISR của partition có thành viên khác nhau

**Metadata quorum** là nhóm controller voter sao chép metadata log bằng Raft. **ISR** là các replica dữ liệu của một topic partition đang theo kịp leader đủ để tham gia quyết định replication dữ liệu. Controller voter có thể không giữ replica của topic; broker trong ISR không vì thế trở thành metadata voter.

Mỗi nhóm có leader, progress và high watermark riêng. Raft quorum commit metadata khi log metadata được sao chép tới majority voter. Partition ISR/high watermark phản ánh tiến độ replication của record trong partition. RF=3 không nói controller quorum có ba node, còn ba controller không làm mọi topic tự có RF=3.

## 15. Metadata high watermark khác data high watermark

Raft metadata quorum có high watermark để đánh dấu đến đâu metadata log đã được commit bởi majority voter. Partition dữ liệu cũng có high watermark riêng để đánh dấu ranh giới replica data đã xác nhận cho việc đọc theo giao thức replication.

Hai ranh giới này cùng mang ý nghĩa “đã xác nhận trong một nhóm replication”, nhưng phạm vi và thành viên khác nhau. Metadata HW không phải offset cuối của topic; data HW không chứng minh controller quorum còn majority. Khi đọc công cụ, luôn hỏi high watermark thuộc quorum/log nào.

## 16. Snapshot giúp controller nạp lại metadata mà không phát lại toàn bộ lịch sử

Nếu cluster chỉ giữ một metadata log ngày càng dài và mỗi controller khởi động lại phải phát lại toàn bộ từ đầu, thời gian phục hồi sẽ tăng theo lịch sử. KRaft tạo snapshot trạng thái metadata tại một vị trí log; controller dùng snapshot làm nền rồi phát lại phần log sau snapshot.

Snapshot không thay thế quorum và không phải một bản backup đầy đủ độc lập. Nó là điểm khởi đầu để nạp trạng thái hiện hành cùng phần log cần thiết. Sự khác nhau giữa file log, snapshot, high watermark và trạng thái đã áp dụng rất quan trọng khi kiểm tra metadata directory bằng công cụ debug.

## 17. Controller-only, broker-only và combined server

Trong Kafka KRaft, `process.roles` xác định server làm `broker`, `controller` hoặc cả `broker,controller`. Controller-only tham gia metadata quorum; broker-only phục vụ data plane; combined server làm cả hai vai trò trên cùng tiến trình.

Combined mode đơn giản cho máy phát triển và cụm nhỏ, nhưng tài nguyên của broker và controller cạnh tranh với nhau. Khi tải broker tăng đột biến, controller cùng tiến trình có thể ít được cô lập hơn. [Tài liệu Kafka 4.4](https://kafka.apache.org/44/operations/kraft/) khuyên tránh combined mode trong deployment quan trọng; cụm thật nên quyết định dựa trên yêu cầu cô lập, quy mô và khả năng vận hành.

## 18. Controller listener dùng cho đường điều khiển

Broker và controller cần biết địa chỉ quorum để liên lạc. Kafka 4.4 dùng các cấu hình như `controller.listener.names`, `listeners` và `controller.quorum.bootstrap.servers`; bootstrap list giúp node tìm controller/quorum, không phải một địa chỉ duy nhất mà mọi request phải luôn đi qua.

Controller listener nên được xem như một ranh giới mạng và bảo mật riêng. Cần kiểm tra node nào lắng nghe trên đó, protocol/security map, firewall, certificate/SASL và các broker/controller cần truy cập. Một broker có thể vẫn mở client listener nhưng không liên lạc được controller listener; điều đó làm health check đơn giản theo cổng client chưa đủ để chứng minh control plane khỏe.

## 19. Static và dynamic controller quorum phụ thuộc trạng thái phiên bản

Kafka hỗ trợ static quorum và dynamic quorum. Static quorum liệt kê voter set trong cấu hình node. Dynamic quorum cho phép thay đổi membership controller thông qua metadata/quorum APIs mà không cần sửa đồng bộ toàn bộ danh sách tĩnh theo cách cũ.

Kafka 4.1 bổ sung đường nâng cấp từ static sang dynamic controller configuration; [hướng dẫn KRaft Kafka 4.4](https://kafka.apache.org/44/operations/kraft/) mô tả `kraft.version` để xác định tính năng quorum này. Dynamic không phải một công tắc chỉ cần thêm vào file: trạng thái quorum được tạo khi format cluster và phải được quản lý theo quy trình phiên bản. Trước khi thay đổi controller, hãy xem feature level, membership hiện tại và hướng dẫn đúng release.

## 20. Khởi tạo storage cần giữ đúng cluster identity

Khi tạo cluster KRaft, Kafka tạo cluster ID rồi format storage của broker/controller với ID ấy. Controller metadata log nằm trong `metadata.log.dir`, hoặc theo cấu hình mặc định trong một thư mục log. Các node phải thuộc cùng cluster và voter phải có identity phù hợp.

Format nhầm thư mục hoặc tự động tạo metadata mới có thể che một lỗi nghiêm trọng. [Hướng dẫn Kafka 4.4](https://kafka.apache.org/44/operations/kraft/) yêu cầu format tường minh vì nếu đa số controller khởi động với metadata log rỗng, quorum có thể bầu leader mà không có các thay đổi đã commit trước đó. Trong vận hành, không xóa hay format metadata directory chỉ để “cho node lên lại” trước khi biết cluster ID, bản sao metadata và quy trình phục hồi.

## 21. Tách controller giúp kiểm soát ảnh hưởng của tải

Trong combined deployment, broker và controller dùng chung tiến trình và máy; controller dễ bắt đầu hơn nhưng khó nâng cấp hay scale riêng. Với controller-only nodes, người vận hành có thể dành tài nguyên và failure domain riêng cho metadata quorum.

Tách tiến trình không tự làm cluster an toàn. Nếu ba voter đặt cùng một rack, một sự cố rack vẫn có thể làm mất majority. Thiết kế placement phải xét nguồn điện, vùng, mạng và quy trình restart; số node chỉ có ý nghĩa khi failure domain độc lập tương ứng với mô hình lỗi.

## 22. Ví dụ: controller đổi trong lúc broker tiếp tục phục vụ record

Giả định một cluster có controller C1, C2, C3; C1 là active controller; metadata log đã commit tới offset 120 ở epoch 7. Partition `orders-0` có leader broker B1 và ISR `{B1, B2, B3}`. Producer đã có metadata hợp lệ và B1, B2, B3 vẫn hoạt động. Các con số và tên node trong ví dụ là dữ liệu giả lập.

Mục tiêu là xem điều gì xảy ra nếu C1 dừng nhưng các broker dữ liệu không gặp sự cố. Ta giả định hai controller còn lại có đủ log metadata đã commit để bầu leader mới; không giả định Kafka xử lý mọi kiểu mất mạng giống nhau.

## 23. Quorum bầu active controller mới rồi khôi phục trạng thái

1. C1 ngừng gửi heartbeat và không thể tiếp tục điều phối.
2. C2 và C3 còn kết nối, tạo majority của quorum ba voter.
3. Một node được bầu làm leader metadata ở epoch mới. Trong trace này, C2 thắng.
4. C2 xác nhận log/snapshot mà nó dùng có metadata đã commit tới offset 120; trạng thái mới được dựng từ snapshot và phần log sau đó.
5. Broker nhận biết active controller/epoch mới qua đường điều khiển.

Epoch mới ngăn C1 cũ tiếp tục được xem là leader nếu nó quay lại sau khi bị phân vùng mạng. Nếu metadata log chưa được majority commit, quorum không thể coi thay đổi đó là trạng thái đã chốt chỉ vì C1 từng nhìn thấy nó.

## 24. Broker B1 vẫn có thể nhận request của partition hiện có

Trong giả định ví dụ, B1 vẫn là leader của `orders-0`, ISR và kết nối producer không đổi. Producer gửi record tới B1; B1 tiếp tục xử lý dựa trên metadata và trạng thái data replica mà nó đang có. Việc C1 được thay bằng C2 không tự chuyển dữ liệu của partition sang controller hoặc buộc B1 chờ controller cho từng append.

Trong cùng thời điểm, request cần thay đổi metadata, chẳng hạn tạo topic mới, có thể phải chờ active controller/quorum ổn định. Ví dụ này giải thích vì sao broker có thể còn phục vụ record khi controller chuyển giao, nhưng không cam kết mọi API, partition hay thời điểm failover đều không bị gián đoạn.

## 25. Đổi một điều kiện: quorum chỉ còn một controller

Giữ mọi giả định về B1 và partition, nhưng C1 và C2 đều mất kết nối, chỉ C3 còn hoạt động. Một voter trong quorum ba không tạo thành majority, nên không thể bầu leader metadata hợp lệ hay commit metadata mới.

B1 có thể còn phục vụ một số request vào partition hiện có theo metadata đã nạp, nhưng thao tác cần control-plane decision không có quorum để hoàn tất. Nếu sau đó broker mất session với controller hoặc cần cập nhật leader assignment, ảnh hưởng có thể lan sang data plane. Kết luận đúng là control plane mất khả năng quyết định; không suy ra mọi request đọc/ghi chắc chắn tiếp tục hoặc chắc chắn dừng ngay.

## 26. Controller failover khác data leader election

Controller failover chọn leader mới cho metadata quorum. Data leader election chọn broker replica làm leader của một topic partition. Controller thường điều phối quyết định thứ hai, nhưng hai cuộc bầu chọn có đối tượng và trạng thái khác nhau.

Nếu controller C1 chết nhưng B1 và các replica vẫn khỏe, partition không nhất thiết đổi data leader. Nếu B1 chết trong lúc controller quorum vẫn khỏe, controller có thể chọn replica dữ liệu đủ điều kiện làm leader mới. Nếu cả quorum metadata lẫn data replicas đều hỏng, hai vấn đề cùng xuất hiện nhưng phải chẩn đoán riêng.

## 27. Mất quorum không đồng nghĩa mọi record log mất ngay

Quorum metadata quản lý trạng thái cluster; record log nằm trong replica data của partition. Mất majority controller làm cho Kafka không thể tiến hành các thay đổi cần metadata quorum, nhưng nó không xóa các segment dữ liệu đang ở broker.

Tuy vậy, metadata đã nạp không thể thay thế khả năng cập nhật trạng thái mãi mãi. Khi broker offline, ISR thay đổi, partition cần leader mới hoặc cấu hình cần áp dụng, thiếu controller có thể làm hoạt động cluster suy giảm. Hãy phân biệt “bytes còn trên đĩa”, “broker đang phục vụ”, “record đã replication commit” và “quorum có thể đưa ra quyết định mới”.

## 28. Đọc Chương 2 như tài liệu theo thời điểm, không như cấu hình Kafka hiện tại

Chương 2 sách tập trung nhiều vào cài Java, ZooKeeper, broker, disk, memory, network, CPU, cloud, JVM và OS tuning. Những nội dung cài đặt/capacity này thuộc bài cài đặt và cấu hình Kafka; bài này chỉ dùng các phần giải thích cách ZooKeeper tham gia kiến trúc cluster và lý do KRaft được đề xuất.

Các chi tiết như cài ZooKeeper, `zookeeper.connect`, `broker.id` và các tham số ZooKeeper phải được đặt trong bối cảnh Kafka của sách. [Tài liệu Kafka 4.4 về KRaft/ZooKeeper](https://kafka.apache.org/44/getting-started/zk2kraft/) mô tả kiến trúc điều khiển hiện hành; [upgrade guide](https://kafka.apache.org/44/getting-started/upgrade/) xác nhận Kafka 4.0 đã loại bỏ ZooKeeper mode. Vì thế, không sao chép cấu hình trong sách vào cluster mới mà chưa đối chiếu phiên bản.

## 29. Chương 6 giữ lại bài học về controller, nhưng KRaft đã trưởng thành

Chương 6 của sách giải thích broker registration, vai trò controller và KRaft dựa trên trạng thái công nghệ tại thời điểm viết. Các khái niệm về coordinator, một nơi ra quyết định và replicated metadata log vẫn giúp xây nền. Tuy vậy, phần diễn đạt theo proposal hoặc cấu hình thử nghiệm không đồng nghĩa đặc tả triển khai hiện hành.

[Tài liệu Kafka 4.4 KRaft](https://kafka.apache.org/44/operations/kraft/) là nơi kiểm tra process roles, bootstrap config, voter membership, CLI vận hành và giới hạn version. Ta dùng KIP-500/595 để hiểu động cơ và cơ chế Raft nền tảng, còn Kafka 4.4 docs để nói cấu hình và hành vi đang được hỗ trợ.

Sách nêu bốn lý do chuyển khỏi ZooKeeper: metadata có thể lệch giữa ZooKeeper, controller và broker vì các cập nhật đi qua nhiều thời điểm; controller restart phải nạp và phân phối lại metadata lớn; quyền sở hữu metadata bị chia giữa controller, broker và thao tác trực tiếp lên ZooKeeper; đội vận hành phải học thêm một hệ thống phân tán. KRaft gom metadata vào log có thứ tự do controller quorum quản lý. Broker theo offset để nhận thay đổi mới và lưu metadata cục bộ, còn voter khác giữ log để tiếp quản khi active controller lỗi. Đây là động cơ thiết kế trong sách; chi tiết protocol/version hiện hành cần đối chiếu tài liệu Kafka 4.4 và [KIP-631](https://cwiki.apache.org/confluence/pages/viewpage.action?pageId=165227242).

## 30. Mốc phiên bản giúp tránh trộn ZooKeeper, KRaft và cấu hình quorum

Kafka 2e mô tả nhiều thao tác dựa ZooKeeper và giới thiệu KRaft khi còn ở giai đoạn đầu. KRaft được xem là production-ready từ Kafka 3.3. Kafka 3.9 là bản cuối của nhánh 3.x và là bridge để migration khỏi ZooKeeper; cùng release này giới thiệu dynamic controller quorum. Kafka 4.0 trở đi chỉ hỗ trợ KRaft; Kafka 4.1 thêm đường nâng cấp quorum tĩnh sang dynamic. Các mốc này được xác nhận trong [Kafka 3.9 release announcement](https://kafka.apache.org/blog/2024/11/06/apache-kafka-3.9.0-release-announcement/) và [upgrade guide Kafka 4.4](https://kafka.apache.org/44/getting-started/upgrade/); [KRaft guide 4.4](https://kafka.apache.org/44/operations/kraft/) mô tả cấu hình quorum hiện hành.

Đây là các mốc khái quát, không thay thế compatibility matrix hay upgrade guide. Với migration thật, phải kiểm tra release source/target, metadata version, feature version, client compatibility, đường chuyển ZooKeeper sang KRaft và rollback limits.

## 31. `metadata.version` và `kraft.version` trả lời câu hỏi khác nhau

`metadata.version` xác định mức định dạng/tính năng metadata mà cluster đã chốt để các node phối hợp tương thích. `kraft.version` điều khiển khả năng của KRaft quorum, chẳng hạn dynamic controller membership trong các phiên bản hỗ trợ. Chúng có thể xuất hiện cùng lúc trong output feature-level nhưng không phải một giá trị duy nhất.

Không nên nâng một feature level chỉ vì binary mới hiểu nó. Nâng metadata version có thể làm downgrade bị giới hạn nếu phiên bản mới đã ghi metadata mà phiên bản cũ không hiểu. Trước thao tác, so sánh supported/finalized levels và làm theo upgrade guide cho đúng release.

## 32. Quan sát quorum bằng trạng thái, không chỉ bằng số node online

[Kafka 4.4 KRaft guide](https://kafka.apache.org/44/operations/kraft/) cung cấp `kafka-metadata-quorum.sh describe --status` để xem metadata quorum, trong đó có leader ID, leader epoch, high watermark, lag của follower, voters và observers. `describe --replication` giúp xem tiến độ sao chép metadata khi thêm controller.

Khi đọc kết quả, hỏi: ai leader? epoch nào? high watermark tiến tới đâu? follower nào lag? membership hiện hành có đúng như dự định không? Ba process đang chạy không đảm bảo quorum khỏe nếu chúng không kết nối hoặc không có majority hoạt động.

## 33. Công cụ debug soi metadata log và snapshot

[Kafka 4.4 KRaft guide](https://kafka.apache.org/44/operations/kraft/) cung cấp `kafka-dump-log.sh --cluster-metadata-decoder` để giải mã metadata log/snapshot và `kafka-metadata-shell.sh` để xem trạng thái trong snapshot. Chúng hữu ích khi cần xác định node đã lưu record metadata nào hoặc snapshot chứa trạng thái nào.

Không lấy một snapshot bất kỳ rồi coi đó là trạng thái hiện hành. Cần biết checkpoint thuộc node/cluster nào, tại offset/epoch nào và log sau snapshot đã được áp dụng tới đâu. Đặc biệt, tránh thao tác sửa hoặc format file dữ liệu trực tiếp khi chưa có quy trình phục hồi và bản sao phù hợp.

## 34. Đọc metric metadata và controller theo tín hiệu cần trả lời

[Kafka 4.4 monitoring guide](https://kafka.apache.org/44/operations/monitoring/) nêu raft metrics như leader, epoch, log end offset và high watermark; controller còn có metric lỗi metadata. Hãy ghép trạng thái quorum với log controller, thời gian leader election, commit latency và tình trạng broker heartbeat để xác định node không phản hồi, quorum thiếu majority hay metadata application bị lỗi.

Một metric đơn lẻ không kể hết incident. High watermark đứng yên có thể liên quan leader election, follower lag, kết nối quorum hoặc tải controller. So sánh các node và thời gian, rồi đối chiếu request quản trị và trạng thái partition dữ liệu.

## 35. Câu hỏi vận dụng: quorum metadata khác replication topic ở đâu?

Giả sử cluster có ba controller voter và topic `orders` có RF=3. Khi một record được producer gửi, hai nhóm nào chịu trách nhiệm cho việc ghi record và cho việc quản lý cluster?

**Gợi ý trả lời:** Record đi tới data leader của partition và được replica partition sao chép theo RF/ISR, acknowledgements và high watermark dữ liệu. Metadata quorum gồm controller voter, dùng Raft để commit thay đổi như topic, assignment hoặc leader metadata và có high watermark riêng. Cả hai đều dùng replicated log và có leader/ranh giới commit, nhưng dữ liệu, thành viên, mục tiêu và failure scope khác nhau. Ba voter không có nghĩa record được lưu ba bản; RF=3 cũng không thể bầu lại controller nếu quorum mất majority.

## 36. Tóm tắt mô hình cần giữ trong đầu

KRaft thay ZooKeeper bằng một metadata quorum do Kafka controller quản lý. Active controller ra quyết định; voter quorum sao chép metadata log; broker nạp metadata để phục vụ partition. Mỗi topic partition lại có data leader và replica group riêng.

Khi có lỗi, hãy đặt câu hỏi theo plane: quorum controller có leader và majority không? Metadata thay đổi đã commit chưa? Broker nào phục vụ partition? ISR và data high watermark ra sao? Phân biệt được các câu hỏi này giúp ta dự đoán đúng điều gì có thể tiếp tục, điều gì phải chờ và dữ liệu nào thực sự được bảo vệ.

## Nguồn và phạm vi phiên bản

- *Kafka: The Definitive Guide*, ấn bản thứ hai, Chương 2, physical PDF pp.48–90, và Chương 6, pp.221–262. Đọc thân chương; kiểm tra Hình 2-1, Hình 2-2 và các callout liên quan.
- [Kafka 4.4 KRaft operations](https://kafka.apache.org/44/operations/kraft/) — roles, controller quorum, cấu hình, provisioning, membership, debug.
- [Kafka 4.4 design](https://kafka.apache.org/44/design/design/) — broker liveness, controller, replication và giới hạn của mô hình lỗi.
- [Kafka 4.4 KRaft và ZooKeeper](https://kafka.apache.org/44/getting-started/zk2kraft/) — khác biệt hành vi/cấu hình.
- [Kafka 4.4 upgrade guide](https://kafka.apache.org/44/getting-started/upgrade/) — compatibility và thay đổi theo release.
- [Kafka 4.4 compatibility guide](https://kafka.apache.org/44/getting-started/compatibility/) — tùy chọn Admin `--zookeeper` đã bị bỏ.
- [Kafka 4.4 consumer offset tracking](https://kafka.apache.org/44/implementation/distribution/) — group coordinator và topic `__consumer_offsets`.
- [Kafka 3.9 release announcement](https://kafka.apache.org/blog/2024/11/06/apache-kafka-3.9.0-release-announcement/) — KRaft dynamic quorum và mốc migration từ ZooKeeper.
- [KIP-500](https://cwiki.apache.org/confluence/pages/viewpage.action?pageId=123898922) — động cơ thiết kế metadata quorum tự quản lý.
- [KIP-595](https://cwiki.apache.org/confluence/pages/viewpage.action?pageId=158870126) — Raft protocol, voter, epoch và metadata high watermark.

Các tên node, epoch, offset và dòng sự kiện trong ví dụ là dữ liệu giả lập để lần theo cơ chế; không phải kết quả chạy Kafka. Cấu hình và mốc phiên bản cần được kiểm tra theo release cluster đang vận hành.

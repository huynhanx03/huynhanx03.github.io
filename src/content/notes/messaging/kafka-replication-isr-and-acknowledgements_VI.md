---
title: "Replication, ISR và acknowledgements trong Kafka"
category: "Messaging"
tags: ["kafka", "replication", "isr", "acks", "durability"]
description: "Lần theo một lần ghi qua leader, follower, ISR và cấu hình producer để biết Kafka bảo vệ record tới đâu khi broker gặp lỗi."
updated: 2026-11-12
translationKey: "messaging/kafka-replication-isr-and-acknowledgements"
draft: false
---

Ở bài [broker, log segment và lưu trữ trong Kafka](/vi/notes/messaging/kafka-brokers-logs-and-storage/), ta đã theo record đi vào log của broker. Bài này tập trung vào câu hỏi tiếp theo: khi producer nhận phản hồi thành công, những replica nào đã theo kịp record đó, và cluster có thể chịu được loại sự cố nào?

Câu trả lời không nằm trong một cấu hình đơn lẻ. Nó được hình thành từ replication factor, tập ISR, high watermark, lựa chọn leader, `acks`, `min.insync.replicas`, retry của producer và cách ứng dụng xử lý kết quả chưa rõ. Ta sẽ theo từng ranh giới để biết lời hứa nào được đưa ra và lời hứa nào vẫn phụ thuộc vào giả định.

## 1. “Ghi thành công” phải nói rõ thành công ở đâu

Một ứng dụng có thể gọi `send`, nhận callback thành công, rồi ghi trạng thái nghiệp vụ vào database. Giữa những bước đó có nhiều nơi sự cố có thể xảy ra: record chưa tới broker, leader đã nhận nhưng follower chưa theo kịp, broker đã trả lời nhưng phản hồi bị mất, hoặc consumer đã xử lý nhưng chưa lưu offset.

Vì vậy, chữ “thành công” cần gắn với một mốc cụ thể. Trong bài này, ta xét chủ yếu mốc producer nhận acknowledgement của Kafka. Mốc đó nói về thao tác ghi vào một partition theo chính sách đang cấu hình; nó tự nó chưa xác nhận rằng một dịch vụ khác đã xử lý nghiệp vụ.

## 2. Replication factor là số bản sao được gán cho partition

Khi một partition có replication factor bằng 3, Kafka dự định duy trì ba replica của partition đó trên ba broker. Một replica là leader tại một thời điểm; các replica còn lại là follower. Bản sao thứ ba làm tăng khả năng phục hồi, đồng thời tạo thêm chi phí lưu trữ, mạng và công việc bắt kịp.

Replication factor mô tả số replica được gán, không nói rằng cả ba luôn trực tuyến hoặc luôn đồng bộ. Trạng thái thực tế được nhìn qua tập ISR. Bài [record, topic, partition và offset](/vi/notes/messaging/kafka-records-topics-partitions-and-offsets/) giải thích partition là phạm vi thứ tự; replication bảo vệ các bản sao của chính phạm vi đó. Mỗi bản sao thêm gần một phần dữ liệu cần lưu và follower phải nhận dữ liệu qua mạng. Với luồng ghi 10 MB/s, lượng payload replication giữa broker xấp xỉ `(RF − 1) × 10 MB/s`: RF=2 khoảng 10 MB/s, RF=3 khoảng 20 MB/s, RF=5 khoảng 40 MB/s. Đây là ước lượng để hình dung, chưa tính overhead protocol, batching, compression hay giới hạn mạng. Nhiều replica tăng dư địa phục hồi nhưng cũng có thể tăng lưu lượng và thời gian chờ khi ghi phải đợi toàn bộ ISR hiện tại.

Không nên biến “RF=N có thể chịu N−1 broker lỗi” thành cam kết vô điều kiện. Cần còn một replica đủ dữ liệu trong ISR, election phải chọn được replica đó, và `min.insync.replicas` phải cho phép ghi tiếp; nếu không, Kafka có thể giữ dữ liệu an toàn bằng cách từ chối ghi. Kafka 4.4 đặt `default.replication.factor` mặc định là 1, vì vậy đừng giả định topic tự tạo có RF=3; hãy kiểm tra cấu hình effective và danh sách replica thực tế ([Kafka 4.4 broker configs](https://kafka.apache.org/44/configuration/broker-configs/)).

## 3. Leader nhận ghi, follower sao chép log

Producer gửi record tới leader của partition. Leader kiểm tra request, gán offset và nối batch vào log của mình. Follower lấy dữ liệu từ leader rồi nối vào log replica tương ứng. Do đó, đường ghi bắt đầu ở một leader xác định, còn độ an toàn của nó phụ thuộc vào trạng thái replication sau đó.

Mỗi partition có leader riêng; một broker có thể làm leader cho một số partition và follower cho partition khác. Khi broker lỗi, Kafka có thể bầu leader mới cho từng partition bị ảnh hưởng. Không có một leader toàn cluster nào nhận mọi record nghiệp vụ.

## 4. Follower chủ động lấy dữ liệu từ leader

Trong mô hình Kafka của sách, follower gửi các fetch request tới leader để lấy phần log còn thiếu. Leader không cần đẩy từng record tới từng follower theo kiểu một lần gọi riêng cho mỗi record. Các fetch được gom theo batch, giúp tận dụng mạng và I/O tuần tự.

Cách lấy dữ liệu này cũng giải thích vì sao một follower có thể chậm: nó có thể bị đứt kết nối, thiếu tài nguyên, đang khởi động lại hoặc phải đuổi theo lượng dữ liệu lớn. Fetch request chứa offset kế tiếp follower muốn nhận; vì các request đi theo thứ tự, leader dùng vị trí được yêu cầu gần nhất để theo dõi follower đã bắt kịp tới đâu. Điều này không đồng nghĩa mọi follower đều có cùng tốc độ hoặc đã ghi xong mọi byte xuống thiết bị. “Có replica trên broker khác” chỉ mô tả vị trí bản sao; nó chưa cho biết bản sao đó đã theo kịp tới đâu.

## 5. Log end offset của replica cho biết vị trí tiến độ

Mỗi replica có log end offset (LEO), tức offset tiếp theo mà replica sẽ dùng khi nối record. Nếu LEO của leader là 501 thì record mới tiếp theo có thể nhận offset 501; nếu LEO của follower là 498 thì follower còn thiếu phần log bắt đầu quanh offset 498.

LEO là ranh giới đầu-cuối của log replica, không phải số lượng record đang nằm trong cluster. Khi so sánh tiến độ, cần so các LEO trong cùng partition. Offset của hai partition khác nhau không tạo thành thứ tự toàn cục.

## 6. ISR là những replica đang được xem là đồng bộ

ISR là tập in-sync replicas: replica leader và những follower mà Kafka hiện xem là đủ bắt kịp để tham gia các quyết định về replication. Với replication factor 3, một trạng thái có thể là ISR = {B1, B2, B3}; sau khi B3 tụt lại, ISR có thể còn {B1, B2}.

ISR không phải tên khác của replication factor. RF mô tả cấu hình replica; ISR mô tả thành viên đang đáp ứng điều kiện đồng bộ tại thời điểm đó. Khi đọc log vận hành, hãy nhìn cả số replica được gán, ISR hiện tại và leader đang phục vụ partition.

## 7. “Đồng bộ” là một chính sách có ngưỡng

Broker dùng hoạt động fetch và tiến độ offset để quyết định follower còn đồng bộ hay đã tụt lại. Kafka 4.4 dùng `replica.lag.time.max.ms`: follower bị loại khỏi ISR nếu trong khoảng thời gian cấu hình nó không gửi fetch request hoặc không theo kịp log end offset của leader. Mặc định Kafka 4.4 là 30 giây ([cấu hình broker Kafka 4.4](https://kafka.apache.org/44/configuration/broker-configs/)). Sách mô tả mô hình ZooKeeper cũ: follower cần duy trì session qua heartbeat khoảng 6 giây, đồng thời fetch và bắt kịp dữ liệu mới trong các cửa sổ khoảng 10 giây. Kafka 2.5 từng tăng `zookeeper.session.timeout.ms` mặc định từ 6 lên 18 giây và ngưỡng lag của follower từ 10 lên 30 giây. Kafka 4.4 dùng KRaft làm chế độ metadata mặc định; với broker hiện hành, `replica.lag.time.max.ms` vẫn mặc định 30 giây. Vì vậy, các con số ZooKeeper trong sách giúp giải thích lịch sử của cơ chế ISR, không phải cấu hình hiện hành. Cả hai cách xét đều dựa vào thời gian và tiến độ, không phải một khoảng cách offset cố định.

Điều đó khác với một quy tắc đơn giản kiểu “chậm hơn đúng N record thì bị loại”. Một partition ít traffic cũng có thể cần phân biệt thời gian fetch với lượng dữ liệu đang chờ. Chọn ngưỡng quá ngắn có thể làm ISR co giãn liên tục khi mạng chập chờn; ngưỡng quá dài có thể giữ một follower không còn hữu ích trong ISR lâu hơn.

## 8. ISR co lại khi follower không theo kịp

Khi follower vượt ngưỡng lag, leader và controller cập nhật trạng thái để follower đó không còn được tính trong ISR. Điều này làm giảm số bản sao mà một lần ghi `acks=all` cần chờ. Nếu ISR còn đủ số lượng theo `min.insync.replicas`, producer vẫn có thể ghi thành công theo chính sách đó.

ISR co lại vì follower chậm không đồng nghĩa record đã mất. Nó nói rằng Kafka không còn dựa vào follower ấy như một bản sao đồng bộ cho quyết định hiện tại. Follower có thể sửa lỗi, khởi động lại hoặc phục hồi mạng rồi bắt đầu bắt kịp log.

## 9. Follower trở lại ISR sau khi bắt kịp

Broker vừa trở lại thường cần lấy phần log còn thiếu trước khi được xem là đồng bộ trở lại. Khi follower theo kịp điều kiện của leader, ISR có thể mở rộng. Việc broker đã “online” chưa đủ để kết luận replica đã sẵn sàng tham gia một lần ghi có `acks=all`.

Ta nên quan sát tốc độ ISR shrink/expand cùng thời gian phục hồi. Nếu ISR liên tục co rồi nở, nguyên nhân có thể nằm ở mạng, đĩa, GC, CPU hoặc cấu hình timeout. Tăng timeout có thể che triệu chứng; nó không làm follower xử lý dữ liệu nhanh hơn. Callout trong sách kể rằng request quá lớn cùng JVM heap lớn có thể kéo dài GC pause, làm broker tạm ngắt kết nối ZooKeeper và khiến ISR thay đổi liên tục; tác giả ghi nhận hiện tượng này ít gặp hơn ở các bản Kafka mới thời điểm sách xuất bản. Hãy xem đây là bối cảnh lịch sử để hiểu một failure mode, không phải kết luận rằng cluster hiện nay không thể gặp ISR flapping.

## 10. High watermark đánh dấu phần log đã được xác nhận ở cấp replication

Khi leader phục vụ follower bằng Fetch response, nó cũng truyền high watermark hiện tại để follower biết record nào đã commit. Do mốc này truyền qua một vòng fetch, follower có thể nhìn thấy record mới trễ hơn leader. [KIP-392](https://cwiki.apache.org/confluence/spaces/KAFKA/pages/95653762/KIP-392+Allow+consumers+to+fetch+from+closest+replica) mô tả bảo đảm đọc record đã commit và độ trễ phát sinh khi fetch từ follower. High watermark (HW) là ranh giới mà consumer thông thường có thể đọc tới trong partition. Kafka chỉ đưa phần log đã được replication xác nhận tới ranh giới này ra cho consumer. Khi follower còn tụt lại, LEO của leader có thể đi xa hơn HW.

Offset HW được hiểu như một ranh giới: record có offset nhỏ hơn ranh giới có thể được xem là committed theo replication protocol; offset bằng HW vẫn nằm ngoài phần đã công bố. Đây là một lý do consumer có thể chưa thấy byte mà leader đã nối vào log.

## 11. LEO, high watermark và consumer offset trả lời ba câu hỏi

LEO cho biết một replica đã nối log tới đâu. HW cho biết phần log nào được công bố như dữ liệu đã replication đủ để đọc. Consumer offset cho biết một consumer group dự định tiếp tục từ vị trí nào. Ba số này có thể khác nhau mà không có mâu thuẫn.

Nếu consumer offset đã vượt qua một record thì điều đó nói về tiến độ group, không chứng minh record đã được lưu bền trên mọi replica. Nếu LEO của leader đi trước HW, phần đuôi log vẫn đang chờ replication xác nhận. Khi đọc sự cố, hãy hỏi con số nào đang được đo thay vì gọi tất cả là “offset”.

## 12. Producer acknowledgement và khả năng đọc là hai mốc riêng

Producer nhận response theo chính sách `acks`, còn consumer đọc theo ranh giới replication và trạng thái transaction nếu có. Trong Kafka hiện hành, record chưa trở nên hiển thị cho consumer cho tới khi replica và điều kiện `min.insync.replicas` liên quan đã được đáp ứng; transaction còn có ranh giới LSO riêng.

Vì vậy, producer thành công không nên được hiểu thành “mọi consumer đã nhìn thấy record”. Consumer có thể đang đọc chậm, có thể đọc theo `read_committed`, hoặc đang xử lý offset cũ hơn. Ở đây, “replication-committed” là dữ liệu đã qua ranh giới replication; nó khác trạng thái transaction. Consumer `read_uncommitted` có thể đọc record của transaction đã bị abort nếu record đã qua ranh giới replication, còn `read_committed` dùng last stable offset để không trả record thuộc transaction chưa kết thúc và loại record đã abort. Bài [broker, log segment và lưu trữ](/vi/notes/messaging/kafka-brokers-logs-and-storage/) phân biệt thêm HW, LSO và log start offset.

## 13. Replication giúp chịu lỗi trong một mô hình cụ thể

Replication bảo vệ record trước một số sự cố broker đơn lẻ khi còn replica đủ dữ liệu để tiếp tục. Số bản sao, cách đặt broker, số replica trong ISR và lựa chọn leader cùng quyết định cửa sổ chịu lỗi. Đây là một mô hình lỗi cần được nói thành câu, chẳng hạn “một broker có thể mất nhưng ít nhất một bản sao đồng bộ còn hoạt động”.

Kafka diễn đạt một bảo đảm hẹp hơn: record đã commit sẽ không mất nếu luôn còn ít nhất một replica thuộc ISR sống và có thể được dùng để tiếp tục. Đây không phải bảo đảm trước mọi lỗi đồng thời. Nếu mọi bản sao mất dữ liệu, không còn replica đủ dữ liệu được chính sách election cho phép trở thành leader, có xóa nhầm ở ứng dụng, hoặc mọi replica nằm chung một miền sự cố, số RF trên cấu hình chưa đủ để cam kết an toàn ([Kafka 4.4 Design](https://kafka.apache.org/44/design/design/)). `acks=all` và `min.insync.replicas` cùng định nghĩa producer phải đợi những replica nào; khi thiếu ISR, từ chối ghi có thể là hành vi bảo vệ dữ liệu chứ không phải lỗi cần vô hiệu hóa.

## 14. Đặt replica theo broker và miền lỗi

Kafka có thể phân bố replica qua các broker và dùng `broker.rack` để giảm nguy cơ cùng một partition mất mọi bản sao khi một rack hoặc availability zone gặp sự cố. Khi gán replica, Kafka cố trải chúng qua nhiều rack nhất có thể: một partition dùng tối đa `min(số rack, RF)` rack. Nếu rack có số broker không đều, rack ít broker có thể phải giữ nhiều replica hơn và chịu nhiều dung lượng cùng replication traffic hơn ([Kafka 4.4 rack-aware operations](https://kafka.apache.org/44/operations/basic-kafka-operations/), [broker.rack](https://kafka.apache.org/44/configuration/broker-configs/)).

Khi chọn RF, cần nhìn cả dung lượng đĩa, lưu lượng replication, tail latency và mức lỗi mà tổ chức muốn chịu. Nâng RF làm tăng tài nguyên cần dùng; giảm RF làm giảm dư địa khi broker hỏng. Cấu hình có ý nghĩa khi replica thực sự được đặt trên các miền sự cố mà hệ thống cần vượt qua.

## 15. `acks` định nghĩa producer chờ điều gì

`acks` là chính sách phản hồi của producer. Nó quyết định producer cần leader nhận tới mức nào trước khi coi request đã hoàn tất. Giá trị này ảnh hưởng độ trễ và mức replication được chờ, nhưng không thay thế replication factor hay chính sách bầu leader.

Kafka 4.4 tài liệu hóa các giá trị `0`, `1` và `all`; `-1` là bí danh của `all`. Mặc định hiện hành trong producer config là `all`, nhưng khi triển khai cần kiểm tra client thực dùng phiên bản nào và có cấu hình ghi đè hay không.

## 16. Với `acks=0`, producer không đợi broker xác nhận

Ở `acks=0`, producer đưa dữ liệu vào socket buffer và xem như đã gửi mà không chờ response của broker. Client không biết broker đã nhận hay chưa, nên không thể dựa vào response để retry đúng lỗi; offset trả về cho record là -1 theo tài liệu hiện hành.

Cách này chỉ rút ngắn phần producer chờ acknowledgement; nó không làm record tự động hiển thị sớm cho consumer. Trong Kafka 4.4, consumer vẫn chỉ đọc được record sau khi record đã được replication tới các ISR hiện tại và điều kiện `min.insync.replicas` được đáp ứng. `acks=0` chỉ khiến producer không biết request đã đi tới đâu, nên không thể dựa vào response để kết luận về trạng thái record ([producer config](https://kafka.apache.org/44/configuration/producer-configs/), [topic config](https://kafka.apache.org/44/configuration/topic-configs/)). Cách này chỉ phù hợp khi mất record là hậu quả có thể chấp nhận được hoặc ứng dụng có một đường phục hồi khác.

## 17. Với `acks=1`, leader phản hồi sau khi ghi vào log cục bộ

Ở `acks=1`, leader ghi record vào log của chính nó rồi trả lời mà không đợi toàn bộ ISR xác nhận. Nếu leader hỏng ngay sau response, trước khi follower khác sao chép record, leader mới có thể không có record đó.

Giá trị này có thể giảm thời gian chờ replication, đổi lại ứng dụng chấp nhận cửa sổ rủi ro khi leader là bản duy nhất nhận record. Producer có thể nhận thành công trước khi follower sao chép xong; thành công đó chưa chứng minh record đã qua high watermark hoặc đã hiển thị cho consumer. Trong Kafka 4.4, consumer chờ điều kiện replication và `min.insync.replicas` tương ứng, bất kể producer chọn mức `acks` nào ([producer config](https://kafka.apache.org/44/configuration/producer-configs/), [topic config](https://kafka.apache.org/44/configuration/topic-configs/)). “Ghi vào log cục bộ” cũng chưa đồng nghĩa với việc mọi tầng phần cứng đã buộc dữ liệu xuống môi trường lưu trữ bền; ta sẽ tách hai ý đó ở mục về flush.

## 18. Với `acks=all`, leader chờ toàn bộ ISR hiện tại

`acks=all` yêu cầu leader chờ các replica đang thuộc ISR của partition xác nhận record. Nó không có nghĩa là chờ mọi replica từng được gán bất kể replica đó đang ngoài ISR. Nếu ISR có ba thành viên thì cả ba được chờ; nếu ISR còn hai thành viên thì hai thành viên đó được chờ.

Đây là lựa chọn mạnh hơn cho replication acknowledgement, với điều kiện ISR và mô hình lỗi phù hợp. Nó cũng có thể làm ghi chậm hoặc trả lỗi khi replica không theo kịp. Kafka 4.4 xem `all` và `-1` là tương đương trong producer config.

## 19. “Tất cả ISR” khác “mọi bản sao đã cấu hình”

Giả sử RF=3 nhưng một follower bị loại khỏi ISR vì tụt lại. Khi ấy `acks=all` chờ toàn bộ tập ISR còn lại; nó không đợi follower ngoài ISR bắt kịp xong mới trả response. Điều này cho phép cluster tiếp tục ghi khi một bản sao gặp vấn đề, nếu ngưỡng `min.insync.replicas` vẫn được đáp ứng.

Như vậy, `acks=all` một mình chưa nói được số bản sao tối thiểu được yêu cầu. Ta cần đọc cùng `min.insync.replicas` và ISR thực tế tại thời điểm request. Bỏ qua một trong ba yếu tố sẽ khiến người vận hành hiểu sai mức dư địa của partition.

## 20. `min.insync.replicas` đặt ngưỡng chấp nhận ghi

`min.insync.replicas` xác định số replica tối thiểu trong ISR để ghi dùng `acks=all` được xem là thành công. Ví dụ RF=3, min ISR=2: cluster có thể ghi khi ISR còn hai replica, nhưng sẽ từ chối ghi theo `acks=all` khi ISR tụt xuống còn một.

Min ISR là ngưỡng an toàn/khả dụng, không phải số acknowledgement chính xác trong mọi trường hợp. Khi ISR có ba thành viên và min ISR bằng hai, `acks=all` vẫn chờ cả ba thành viên hiện thuộc ISR. Ngưỡng tối thiểu chỉ quyết định khi nào thiếu replica đến mức không nên nhận thêm ghi. Trong Kafka 4.4, mặc định topic là `min.insync.replicas=1`; vì thế RF=3 tự nó không có nghĩa Kafka luôn đòi ít nhất hai bản sao. Nếu mục tiêu là chỉ nhận ghi khi còn tối thiểu hai ISR, cần đặt min ISR ít nhất bằng 2 và dùng `acks=all`. ELR có thể làm thay đổi một phần ngữ nghĩa của điều kiện này, nên khi bật ELR cần đọc thêm quy tắc theo phiên bản ([Kafka 4.4 topic config](https://kafka.apache.org/44/configuration/topic-configs/)).

## 21. RF=3 và min ISR=2 là ví dụ, không phải công thức phổ quát

Ba replica và ngưỡng hai thường được dùng để minh họa: một bản sao có thể vắng mặt mà ghi vẫn được phép, còn hai bản sao đồng bộ phải tham gia khi ISR có đúng hai thành viên. Cách đặt này cân bằng một mức chịu lỗi với khả năng tiếp tục ghi.

Số đó không tự chứng minh toàn hệ thống có “majority consensus” cho mọi thuộc tính. Nó cũng không cho biết replica nằm ở rack nào, leader có flush tới đĩa chưa hay ứng dụng đã xử lý event chưa. Hãy gắn cấu hình với số lỗi, loại lỗi và thời gian mất khả dụng mà mình chấp nhận.

## 22. Khi ISR nhỏ hơn min ISR, Kafka có thể từ chối ghi

Với `acks=all`, nếu ISR hiện tại ít thành viên hơn min ISR, producer có thể nhận `NotEnoughReplicas` hoặc `NotEnoughReplicasAfterAppend`. Tên lỗi cho ta biết request bị từ chối ở vị trí nào trong đường xử lý, nhưng ứng dụng vẫn cần đọc kết quả theo giao thức và chính sách retry.

Trường hợp “sau append” nhắc ta rằng broker có thể đã nối dữ liệu vào log trước khi xác nhận request thất bại. Lỗi gửi về producer không luôn chứng minh record chưa tồn tại ở bất kỳ replica nào. Sách phân biệt lỗi có thể thử lại như `LEADER_NOT_AVAILABLE` với lỗi như `INVALID_CONFIG`, vốn không được sửa bằng cách gửi lại nguyên trạng; hãy sửa cấu hình thay vì lặp vô hạn cùng một request sai. Khi thử lại lỗi tạm thời, hãy dùng producer idempotence và thiết kế thao tác ứng dụng để chịu được kết quả chưa rõ.

## 23. Timeout tạo ra kết quả chưa rõ, không phải câu trả lời “chắc chắn chưa ghi”

Producer gửi request, broker có thể xử lý xong, nhưng response bị mất trên mạng hoặc đến sau deadline. Producer thấy timeout trong khi cluster có thể đã ghi record. Cũng có thể broker chưa hoàn tất replication hoặc thao tác thất bại thật sự. Từ phía client, các trường hợp này có thể giống nhau.

Vì vậy timeout là một trạng thái không chắc chắn. Producer tự retry lỗi tạm thời trong thời hạn giao record; khi gặp lỗi không thể retry hoặc hết deadline, kết quả được báo cho ứng dụng. Lỗi serialization có thể xảy ra trước khi broker nhận request; lỗi authorization hoặc record quá lớn cần sửa nguyên nhân; còn timeout sau khi gửi có thể để lại kết quả chưa biết. Với request đang bị xử lý, retry ở tầng ứng dụng cần idempotency key hoặc đối soát để tránh lặp tác dụng. Lỗi buffer trước khi `send()` trả về và callback sau khi gửi có giới hạn khác nhau; xem bài [producer batching và callback](/vi/notes/messaging/kafka-producer-batching-partitioning-and-compression/).

## 24. Retry tự động được khống chế bởi deadline giao record

Producer retry các lỗi tạm thời thay vì buộc ứng dụng tự gửi lại ngay từng request lỗi. Trong Kafka 4.4 Java producer, `retries` mặc định là một giá trị rất lớn (`2147483647`), nhưng thời gian thực tế vẫn bị giới hạn bởi `delivery.timeout.ms`; tài liệu khuyến nghị để `retries` không đặt tường minh và dùng deadline để kiểm soát hành vi retry. Deadline này bao trùm thời gian record chờ trước khi gửi, chờ acknowledgement và các lần retry. Lỗi không thể khắc phục, hết retry hoặc deadline của batch có thể làm producer báo lỗi sớm hơn giới hạn đó.

`delivery.timeout.ms` bắt đầu tính sau khi `send()` trả về; thời gian chặn trước khi record được nhận vào buffer thuộc `max.block.ms`. Hai timeout trả lời hai câu hỏi khác nhau. Deadline giao cũng phải ít nhất bằng tổng `request.timeout.ms` và `linger.ms`. Đặt thời hạn theo ngân sách latency của service, rồi xử lý lỗi cuối cùng theo nguyên nhân thay vì giả định một lỗi trả về luôn có nghĩa broker chưa ghi record.

## 25. Idempotent producer khử bản sao do retry của producer

Idempotent producer dùng định danh producer và sequence để broker nhận ra batch được gửi lại trong cùng cơ chế producer. Nó giúp retry sau lỗi mạng không tạo thêm một bản ghi trùng chỉ vì acknowledgement ban đầu bị thất lạc. Trong Kafka 4.4, idempotence mặc định bật khi không có cấu hình xung đột; nó yêu cầu `acks=all`, retry lớn hơn 0 và `max.in.flight.requests.per.connection` không quá 5.

Phạm vi đó nằm trong đường ghi của producer. Nó không biến lời gọi HTTP, cập nhật database, gửi email và consumer side effect thành một giao dịch duy nhất. “Idempotent producer” là một bảo đảm cụ thể ở Kafka client/broker, còn “nghiệp vụ chạy đúng một lần” cần xử lý thêm ở biên ứng dụng.

## 26. Retry có thể làm đổi thứ tự nếu các batch đang bay

Nếu idempotence tắt và producer cho phép nhiều request chưa được xác nhận cùng bay tới một partition, batch sau có thể thành công trước batch trước. Khi batch trước được thử lại, thứ tự xuất hiện trong log có thể khác thứ tự ứng dụng gọi gửi.

Kafka 4.4 giữ thứ tự khi idempotence bật với số request bay trong giới hạn được hỗ trợ. Khi idempotence tắt, phải cân nhắc `max.in.flight.requests.per.connection` và retry. Đây là ràng buộc theo partition; Kafka không tạo một thứ tự toàn cục cho record ở nhiều partition.

## 27. Clean leader election ưu tiên replica đủ dữ liệu

Khi leader hiện tại không còn hoạt động, Kafka chọn leader mới từ những replica đủ điều kiện, thường ưu tiên replica đang thuộc ISR. Nếu một replica ISR còn sống và chứa phần dữ liệu đã replication cần thiết, partition có thể tiếp tục phục vụ từ nó mà không cần lấy một log cũ hơn làm nguồn sự thật.

Trong lúc chưa tìm được leader phù hợp, partition có thể tạm thời không ghi được. Đây là chi phí availability mà hệ thống chấp nhận để giữ dữ liệu theo mô hình replication. Bầu leader là quyết định cho một partition; nhiều partition trên cùng broker có thể trải qua các chuyển đổi khác nhau.

## 28. Unclean leader election đổi khả dụng lấy nguy cơ mất dữ liệu

Nếu tất cả replica trong ISR đều không sẵn sàng, Kafka có thể chờ một replica ISR quay lại hoặc cho phép một replica ngoài ISR làm leader. Lựa chọn thứ hai có thể đưa partition hoạt động trở lại nhanh hơn, nhưng replica được chọn có thể thiếu record đã được producer báo thành công.

Trong Kafka 4.4, `unclean.leader.election.enable` mặc định là `false`; cấu hình này cho phép replica ngoài ISR được bầu như phương án cuối và có thể làm mất dữ liệu ([Kafka 4.4 broker configs](https://kafka.apache.org/44/configuration/broker-configs/)). Hãy hình dung RF=3: leader R2 đã nhận các record offset 100–200, còn R0 chỉ có log tới 99. Nếu R2 hỏng và R0 được bầu unclean, producer có thể ghi tiếp trên một lịch sử khác từ R0; một số consumer đã đọc 100–200 từ lịch sử cũ, số khác có thể đọc dữ liệu mới ở các offset đó. Khi R2 trở lại làm follower, nó phải bỏ phần đuôi không còn khớp leader mới; các record cũ 100–200 sẽ không còn được consumer đọc trong tương lai. Nếu không cho replica ngoài ISR lên leader, partition phải chờ một bản sao đủ dữ liệu quay lại hoặc được xử lý thủ công. Bật unclean election vì vậy là chấp nhận một kiểu mất dữ liệu và lịch sử không nhất quán để lấy khả dụng, không chỉ là đổi một timeout.

## 29. Eligible Leader Replicas thay đổi một phần đường bầu leader hiện đại

Kafka bổ sung Eligible Leader Replicas (ELR) từ 4.0; tài liệu 4.4 nói ELR mặc định bật trên cluster mới từ 4.1. Khi strict min ISR ngăn high watermark tiến lên vì ISR đã xuống dưới ngưỡng, controller có thể ghi nhận một số replica ngoài ISR vẫn đủ điều kiện để được chọn làm leader an toàn.

Khi bầu leader, Kafka ưu tiên ISR còn hợp lệ, sau đó xét ELR chưa bị fence, rồi mới tới leader cuối cùng chưa bị fence. ELR không biến mọi replica tụt hậu thành bản sao an toàn. Đây là thay đổi theo phiên bản và trạng thái controller; khi chẩn đoán Kafka 4.x, cần xem tài liệu ELR thay vì áp nguyên sơ đồ chỉ có ISR của sách.

## 30. Replication acknowledgement và flush xuống đĩa là hai cơ chế

Replica acknowledgement cho biết broker đã xử lý phần ghi/replication theo giao thức; flush điều khiển khi dữ liệu từ bộ nhớ và page cache được yêu cầu ghi xuống thiết bị. Kafka tận dụng page cache để ghi và đọc hiệu quả, nên response của producer không nên được diễn giải như lời hứa rằng mọi thiết bị đã thực hiện fsync vật lý cho từng record.

Có thể điều khiển flush bằng `log.flush.interval.messages` và `log.flush.interval.ms`, nhưng Kafka 4.4 khuyến nghị thường không đặt ép fsync định kỳ; replication kết hợp với cơ chế flush nền của hệ điều hành thường hiệu quả hơn. Chính sách thực tế vẫn phụ thuộc hệ điều hành, thiết bị, controller và cách triển khai ([Kafka 4.4 topic config](https://kafka.apache.org/44/configuration/topic-configs/)). Replication qua nhiều broker bảo vệ trước một số lỗi máy; nó không thay thế việc hiểu cache, mất điện đồng thời hay hỏng dữ liệu trên mọi bản sao.

## 31. Bản sao độc lập phải nằm trong miền lỗi độc lập

Nếu hai replica cùng nằm trên một broker, lỗi broker có thể làm mất cả hai. Nếu chúng ở các broker khác nhau nhưng chung rack, switch hoặc nguồn điện, một sự cố chung vẫn có thể ảnh hưởng nhiều bản sao. RF chỉ đếm số replica; nó không tự nói chúng có độc lập theo miền lỗi hay không.

Kafka có thể dùng rack metadata để phân tán replica của cùng partition qua các rack. Sách minh họa cách sắp broker xen kẽ theo rack rồi chọn follower để tránh đặt bản sao cạnh nhau trong cùng rack (Hình 6-5). Nếu thiếu hoặc cấu hình sai rack metadata, không nên mặc định assignment đã chống được lỗi rack; hãy kiểm tra danh sách broker thực tế của từng partition. W168 giải thích thuật toán phân bổ và sự khác nhau giữa leader election với replica reassignment.

Với dữ liệu quan trọng, hãy xét broker rack, vùng triển khai, nguồn điện, mạng, dung lượng đĩa và quy trình thay broker. Thêm replica làm tăng chi phí, nhưng đặt bản sao mới cùng miền lỗi với bản cũ có thể cho mức bảo vệ thấp hơn con số RF gợi ý.

## 32. Kết quả ghi cần theo dõi từ producer tới ứng dụng

Một producer có thể thấy latency tăng do chờ ISR; lỗi có thể là timeout, thiếu replica hoặc lỗi cấu hình; broker có thể đang co ISR; consumer có thể chậm hoặc offset chưa commit. Mỗi quan sát nằm ở một tầng khác nhau, nên log “send failed” chưa xác định được record có tồn tại hay ứng dụng cần làm gì tiếp theo.

Bài [delivery, ordering và hoàn tất nghiệp vụ](/vi/notes/messaging/message-delivery-ordering-and-processing/) tập trung vào consumer, offset và cửa sổ lỗi khi xử lý. Bài [event contract và schema](/vi/notes/messaging/event-contracts-schemas-and-meaning/) bàn về ý nghĩa payload. Ở đây, ta dùng các liên kết đó để đặt giới hạn cho lời hứa replication.

## 33. Offset commit không làm lần gửi của producer thành giao dịch nghiệp vụ

Consumer có thể xử lý record rồi commit offset. Nếu ứng dụng ghi database xong nhưng chết trước khi commit, record có thể được xử lý lại. Nếu commit offset trước khi lưu kết quả nghiệp vụ rồi service chết, record có thể bị bỏ qua khi consumer quay lại.

Đó là một ranh giới khác với replication của producer. Để cập nhật database và phát event nhất quán, cần một thiết kế như transactional outbox; để side effect consumer chịu được chạy lại, cần idempotency hoặc một giao thức phối hợp phù hợp. Kafka replication không tự ghép hai transaction của hai hệ thống.

## 34. Cấu hình có nhiều tầng và giá trị thực tế có thể bị ghi đè

Một số chính sách ở producer client như `acks` và `enable.idempotence`; một số có thể đặt ở topic như `min.insync.replicas` và `unclean.leader.election.enable`; broker còn có mặc định và ràng buộc vận hành. Giá trị ta thấy trong file cấu hình không nhất thiết là giá trị hiệu lực trên đúng topic và client.

Khi kiểm tra, cần xác định client version, producer config, topic override, broker default, ISR hiện tại và trạng thái replica. Với cluster mới hỗ trợ ELR, còn phải tính đến min ISR ở cluster scope. Một cấu hình được đọc riêng lẻ không đủ để suy ra Kafka đang cho phép request nào.

## 35. Kiểm tra cấu hình trước khi sự cố buộc phải suy đoán

Trước khi phát hành một topic quan trọng, hãy xác nhận RF, cách phân bố replica, min ISR hiệu lực, `acks` của producer, idempotence, timeout và chính sách unclean election. Sau đó kiểm tra ứng dụng thực phản ứng thế nào với timeout và lỗi thiếu replica: ứng dụng có retry, ghi nhận trạng thái chưa rõ hay làm thao tác nghiệp vụ khác?

Có thể bắt đầu bằng bài kiểm tra riêng cho Kafka: `VerifiableProducer` sinh dãy số tăng dần và in JSON cho biết bản ghi nào đã được xác nhận; `VerifiableConsumer` cho biết dữ liệu đã đọc, offset và rebalance. Các công cụ này giúp tách việc kiểm tra cấu hình producer/consumer khỏi business logic. Tiếp đó mới chạy integration test với code ứng dụng thật, vì công cụ kiểm chứng không kiểm tra hộ side effect, idempotency hay chính sách retry của nghiệp vụ. Mã nguồn Apache Kafka hiện có [VerifiableProducer](https://github.com/apache/kafka/blob/trunk/tools/src/main/java/org/apache/kafka/tools/VerifiableProducer.java) và [VerifiableConsumer](https://github.com/apache/kafka/blob/trunk/tools/src/main/java/org/apache/kafka/tools/VerifiableConsumer.java); đây là công cụ kiểm thử, cần đối chiếu phiên bản Kafka mà đội đang dùng.

Mục tiêu không phải chọn mọi giá trị cao nhất. `min.insync.replicas` cao hơn làm giảm cơ hội ghi khi broker lỗi; timeout ngắn hơn báo lỗi sớm hơn nhưng có thể làm tăng trạng thái chưa rõ. Cấu hình tốt khớp với mức mất dữ liệu và thời gian gián đoạn sản phẩm chấp nhận. Bài [delivery và thứ tự xử lý](/vi/notes/messaging/message-delivery-ordering-and-processing/) trình bày ba lớp xác minh: cấu hình, ứng dụng và production.

## 36. Giám sát replica, producer, consumer và luồng đầu-cuối

Kafka 4.4 có metric như `UnderReplicatedPartitions`, `UnderMinIsrPartitionCount`, `AtMinIsrPartitionCount`, `OfflineReplicaCount`, `IsrShrinksPerSec`, `IsrExpandsPerSec` và `FailedIsrUpdatesPerSec`. Chúng giúp phát hiện replica chưa theo kịp, partition dưới hoặc sát ngưỡng ghi, replica offline và ISR biến động. Đặt cảnh báo theo thời gian và ảnh hưởng: một partition co ISR trong chốc lát rồi hồi phục khác với nhiều partition nằm dưới min ISR nhiều phút.

Ở producer, theo dõi `record-error-rate`, `record-retry-rate`, tốc độ gửi và log của client. Trong ví dụ của sách, cảnh báo retry hoặc lỗi xuất hiện ở mức log khác nhau tùy còn retry hay lỗi đã kết thúc; khi producer báo lỗi cuối cùng, giữ lại mã lỗi broker để phân biệt timeout, lỗi có thể retry đã hết hạn và lỗi không thể khắc phục. Tên và cấu trúc metric thay đổi theo client/version; Kafka 4.4 liệt kê các metric producer trong [tài liệu monitoring chính thức](https://kafka.apache.org/44/operations/monitoring/). Tách phản hồi duplicate sequence của một retry đã được nhận khỏi lỗi out-of-sequence cho thấy có thể thiếu một batch. Sách mô tả trường hợp đầu là tín hiệu giao thức mà producer tự xử lý; đừng biến mọi lần tăng metric lỗi thành cảnh báo nghiêm trọng, nhưng cũng đừng bỏ qua khoảng trống sequence. KIP-360 thay đổi cách một số client mới giữ producer state và xử lý batch lỗi; phân loại theo mã lỗi cùng phiên bản client.

Ở consumer, `records-lag-max` đo độ trễ theo **số record** giữa consumer position và đầu log; metric này do client phát và dựa trên current position, không phải committed offset. Lag có thể dao động vì `poll()` trả theo batch rồi ứng dụng cần thời gian xử lý. Hãy nhìn xu hướng: consumer có bắt kịp sau đợt tăng tải không, hay khoảng cách tiếp tục mở rộng? Lag theo số record cũng không đo trực tiếp tuổi dữ liệu; để biết người dùng đã chờ bao lâu, cần đo thời gian đầu-cuối.

Đếm event producer gửi và consumer xử lý theo cùng khóa theo dõi, rồi đối soát số lượng và ID để phát hiện thiếu hoặc lặp. Có thể dùng timestamp record để ước lượng thời gian từ tạo tới xử lý, nhưng phải biết timestamp nói về điều gì: Kafka 4.4 mặc định `message.timestamp.type=CreateTime`, còn topic có thể dùng `LogAppendTime` để broker ghi thời điểm append. Đồng hồ producer lệch, ứng dụng tự đặt timestamp hoặc broker đổi sang log-append time đều có thể làm phép đo sai. Hãy ghi rõ nguồn timestamp và đồng bộ đồng hồ trước khi dùng nó làm SLO.

Ở broker, xem `FailedProduceRequestsPerSec`, `FailedFetchRequestsPerSec` và `ErrorsPerSec` phân loại theo request/error code. Một số lỗi có thể tăng thoáng qua khi leader chuyển broker; mức tăng kéo dài hoặc không giải thích được cần điều tra nguyên nhân. Sách nhắc Burrow cho việc kiểm tra lag và Confluent Control Center như một ví dụ giám sát luồng đầu-cuối thời kỳ xuất bản; đó là ví dụ công cụ, không phải một bảo đảm hay lựa chọn mặc định hiện nay.

## 37. Ví dụ: leader chết sau khi producer đã nhận thành công

Giả sử partition có RF=3 trên B1, B2, B3; B1 là leader; ISR={B1,B2,B3}; `min.insync.replicas=2`; producer dùng `acks=all`. B1 nối record có offset 40. Khi B2 và B3 xác nhận phần log tương ứng, leader trả thành công. Tại thời điểm ấy, cả ba bản sao ISR đều đã tham gia lần ghi này.

Nếu B1 chết sau response và B2 còn hoạt động, Kafka có thể chọn B2 làm leader từ tập replica đủ điều kiện. Record đã được replication tới B2 nên có thể tiếp tục đọc theo trạng thái committed. Kết luận dựa trên giả định broker lỗi đơn lẻ và ít nhất một replica đủ dữ liệu còn sống; nó không bao phủ mất dữ liệu đồng thời trên mọi bản sao.

## 38. Đổi một điều kiện: ISR còn một replica trước khi ghi

Giữ RF=3, `acks=all` và `min.insync.replicas=2`, nhưng B2 và B3 đã bị loại khỏi ISR; ISR hiện chỉ còn B1. Request mới không đủ min ISR để được chấp nhận như một lần ghi `acks=all` thành công. Kafka có thể trả lỗi thiếu replica; tùy thời điểm lỗi, leader có thể đã nối record trước khi phát hiện không thể hoàn tất acknowledgement.

Hệ thống lúc này giảm khả năng ghi để giữ điều kiện replica tối thiểu. Khi B2 hoặc B3 bắt kịp và ISR trở lại ít nhất hai thành viên, đường ghi có thể hoạt động theo chính sách. Câu trả lời cho “có mất dữ liệu không?” phải xét record cụ thể, lỗi nào xảy ra và bản sao nào còn giữ nó.

## 39. Checklist đọc một sự cố replication

Khi producer báo lỗi, lần lượt xác định partition và leader; RF và các broker đang trong ISR; `acks`, timeout và idempotence phía producer; min ISR của topic; rồi xác định lỗi xảy ra trước append, sau append hay chỉ mất response. Kiểm tra xem leader election hoặc thay đổi ISR có trùng thời điểm không. Nhớ rằng timeout có thể để lại kết quả chưa rõ, còn một số lỗi request là hành vi dự kiến trong lúc topology đổi.

Sau đó đối chiếu toàn bộ đường đi: producer định gửi những event ID nào và broker xác nhận những bản ghi nào? Consumer đã đọc tới đâu, offset nào đã commit, và tác dụng bên ngoài nào đã hoàn tất? So số bản ghi đã gửi, xác nhận, tiêu thụ và side effect; kiểm tra retry/error metrics, lag theo partition, broker error code và thời gian từ timestamp nguồn tới xử lý. Các metric này bổ sung cho nhau; không metric đơn lẻ nào chứng minh toàn hệ thống không mất hay lặp nghiệp vụ.

Nếu chưa thử failure mode này, tạo kiểm thử có kỳ vọng rõ ràng: thời gian gián đoạn tối đa, record nào được phép giao lại, ID nào không được mất, và khi nào consumer phải bắt kịp. Dùng công cụ producer/consumer kiểm chứng để cô lập cấu hình rồi chạy ứng dụng thật dưới lỗi. Sổ kiểm tra tổng quát nằm ở [delivery và thứ tự xử lý](/vi/notes/messaging/message-delivery-ordering-and-processing/).

## 40. Tự kiểm tra

Một partition RF=3 có ISR={B1,B2,B3}, min ISR=2 và producer dùng `acks=all`. B1 là leader. Nếu B3 bị loại khỏi ISR trước request, Kafka cần chờ những replica nào? Nếu B2 cũng mất và ISR còn B1, vì sao producer không nên xem lần gửi mới là thành công? Nếu leader trả thành công rồi B1 hỏng, điều kiện nào giúp record còn lại?

**Gợi ý trả lời:** `acks=all` chờ toàn bộ ISR hiện tại, nên khi ISR={B1,B2} thì phải chờ B1 và B2. Khi ISR chỉ có B1, số thành viên thấp hơn min ISR=2 nên ghi bị từ chối theo chính sách; có thể có kết quả chưa rõ nếu record đã append trước lỗi. Sau khi leader hỏng, record còn được bảo vệ nếu một replica đủ dữ liệu còn sống và được chọn làm leader theo chính sách an toàn. Tăng min ISR đổi khả dụng lấy ngưỡng ghi nghiêm hơn; ELR trong Kafka mới có thêm quy tắc bầu leader riêng.

## Nguồn và phạm vi phiên bản

- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 6, physical PDF pp.221–262 và chương 7, pp.263–294. Các hình/callout liên quan replication được đọc cùng thân chương; phần consumer reliability được nối với bài xử lý delivery và offset.
- [Kafka 4.4 Producer Configs](https://kafka.apache.org/44/configuration/producer-configs/) — `acks`, idempotence, retries, request/delivery timeout.
- [Kafka 4.4 Topic Configs](https://kafka.apache.org/44/configuration/topic-configs/) — `min.insync.replicas` và unclean leader election.
- [Kafka 4.4 Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/) — follower lag và flush.
- [Kafka 4.4 Eligible Leader Replicas](https://kafka.apache.org/44/operations/eligible-leader-replicas/) — ELR, thứ tự lựa chọn leader và phạm vi phiên bản.
- [Kafka 4.4 Monitoring](https://kafka.apache.org/44/operations/monitoring/) — metric replica, ISR và partition.

Sách mô tả giao thức và ví dụ theo thời điểm xuất bản; tên mặc định, trạng thái controller và quy tắc bầu leader được đối chiếu riêng với tài liệu Kafka 4.4. Các broker, offset, thời điểm lỗi và response trong hai ví dụ là dữ liệu giả lập để giải thích, không phải kết quả chạy trên cluster.


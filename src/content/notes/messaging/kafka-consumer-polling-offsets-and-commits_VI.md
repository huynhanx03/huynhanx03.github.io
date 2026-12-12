---
title: "Consumer, poll và commit offset"
category: "Messaging"
tags: ["kafka", "consumer", "offsets", "poll", "delivery-semantics"]
description: "Theo dõi vị trí đọc và offset đã commit qua poll, xử lý, crash và restart để hiểu vì sao thứ tự commit quyết định việc lặp hay mất tác dụng."
updated: 2026-11-12
translationKey: "messaging/kafka-consumer-polling-offsets-and-commits"
draft: false
---

Consumer không nhận một message rồi xóa nó khỏi Kafka. Nó đọc các record trong partition log và tự giữ trạng thái cho biết lần sau sẽ đọc từ đâu. Trạng thái ấy có hai phần dễ bị nhầm: vị trí mà consumer đang đọc trong phiên hiện tại và checkpoint đã commit để khôi phục sau khi process dừng.

Ta sẽ theo một record từ lúc `poll()` trả nó về, qua lúc ứng dụng tạo tác dụng bên ngoài, tới lúc offset được lưu. Trên đường đi, ta phân biệt fetch với xử lý, vị trí đọc với checkpoint, commit đồng bộ với bất đồng bộ, rồi xem một lần crash làm thay đổi điều gì.

## 1. Consumer đọc log; ứng dụng quyết định record có ý nghĩa gì

Kafka lưu record theo thứ tự trong từng partition. Consumer kéo dữ liệu từ log; Kafka không mặc định xóa record ngay khi một consumer đã đọc. Một group khác, hoặc chính group này sau khi khôi phục từ checkpoint cũ, vẫn có thể đọc lại record khi dữ liệu còn được giữ.

Consumer vì thế không chỉ là “hàng đợi đã lấy message”. Nó là một tiến trình theo dõi partition, lấy một dãy record, diễn giải chúng rồi quyết định tới đâu có thể đánh dấu đã xử lý. Kafka quản lý log và checkpoint của group; ứng dụng chịu trách nhiệm về tác dụng nghiệp vụ như cập nhật đơn hàng hay ghi database.

## 2. Partition đặt ra ranh giới của vị trí đọc

Mỗi record nằm trong một topic partition và có offset trong partition đó. Offset giúp xác định vị trí của record; nó không phải số thứ tự toàn cục giữa tất cả topic, cũng không phải mã giao dịch nghiệp vụ.

Consumer group có thể chia các partition cho nhiều consumer. Mỗi partition tại một thời điểm thuộc về nhiều nhất một consumer trong cùng group, còn group khác có thể đọc cùng partition độc lập với checkpoint riêng. Cách phân công và điều gì xảy ra khi thành viên gia nhập hoặc rời nhóm được giải thích sâu ở bài [Consumer group, assignment và rebalance](/vi/notes/messaging/kafka-consumer-groups-rebalancing-and-assignment/).

## 3. `subscribe()` và `assign()` chọn hai cách sở hữu partition

Với `subscribe()`, consumer đăng ký các topic và tham gia cơ chế group để Kafka phối hợp phân partition. Cách này phù hợp khi nhiều instance cùng xử lý một luồng dữ liệu và muốn Kafka quản lý việc chia tải.

Với `assign()`, ứng dụng tự chỉ định partition. Consumer không nhờ group tự phân công hoặc tự chuyển partition giữa các thành viên. Đây là lựa chọn hữu ích khi ứng dụng có lý do đặc biệt để sở hữu partition cụ thể, nhưng ứng dụng phải tự giải quyết việc phân công, phục hồi và phối hợp giữa các instance. `assign()` không đồng nghĩa với “không thể dùng offset Kafka”: nếu cấu hình group phù hợp, ứng dụng vẫn có thể commit checkpoint; chỉ có khâu điều phối thành viên và assignment tự động là không được dùng theo cách `subscribe()`.

Java client còn có thể subscribe bằng một danh sách topic hoặc một pattern. Với API `subscribe(Pattern)` của protocol `classic`, client kiểm tra pattern định kỳ trên danh sách topic trong metadata; cluster có rất nhiều topic và partition có thể phải trả chi phí metadata đáng kể, đôi khi lớn hơn lượng record truyền đi. Sách cũng cảnh báo đường này có thể cần quyền `DESCRIBE` rộng để xem metadata của các topic trong cluster, dù ứng dụng chỉ đọc những topic khớp pattern. Tài liệu Kafka 4.4 có API `subscribe(SubscriptionPattern)` riêng cho protocol `consumer`: pattern theo cú pháp RE2/J được đánh giá phía server. Vì vậy cảnh báo trong sách về lọc pattern phía client cần gắn với classic protocol, không áp dụng nguyên xi cho API mới. Dù dùng cách nào, quyền đọc trên topic khớp vẫn phải phù hợp.

## 4. `poll()` vừa trả record vừa duy trì vòng giao tiếp

Ứng dụng gọi `poll(Duration)` để lấy các record mà consumer đã fetch hoặc có thể fetch trong thời gian chờ. Lần gọi đầu có thể khiến client tìm coordinator, tham gia group và nhận assignment; rebalance cùng listener của nó cũng được xử lý trong vòng này. Lỗi từ giao tiếp Kafka hoặc callback vì thế có thể xuất hiện khi ứng dụng gọi `poll`, chứ không chỉ ở đoạn xử lý record.

Bởi vậy, vòng `poll` là nhịp hoạt động của consumer. Thời lượng truyền vào chủ yếu giới hạn thời gian chờ dữ liệu; nó không phải deadline cho hàm xử lý record. Nếu ứng dụng ngừng gọi `poll` quá lâu trong lúc xử lý batch, group có thể không còn thấy consumer tiến triển đúng hạn và giao partition đó cho consumer khác, trong khi worker cũ vẫn còn làm việc. `max.poll.interval.ms` đặt giới hạn giữa các lần poll; heartbeat/session timeout xử lý một loại tín hiệu liveness khác. Bài về [group và rebalance](/vi/notes/messaging/kafka-consumer-groups-rebalancing-and-assignment/) giải thích ranh giới đó.

## 5. Một `KafkaConsumer` không phải đối tượng dùng chung cho nhiều thread

Kafka Java ghi rõ `KafkaConsumer` không thread-safe: không cho nhiều thread đồng thời gọi các thao tác trên cùng một instance. Cách dễ suy luận nhất là để một thread sở hữu consumer, gọi `poll`, điều khiển pause/resume, seek, commit và đóng nó. Ngoại lệ có chủ đích là `wakeup()`: thread khác có thể gọi nó để ngắt một thao tác đang chờ, thường nhằm yêu cầu poll loop dừng; cách đóng đầy đủ nằm ở mục dừng consumer.

Có hai cách thường gặp khi muốn tận dụng nhiều thread. Cách thứ nhất tạo một consumer cho mỗi thread. Nó dễ giữ thứ tự trong từng partition vì thread xử lý record theo đúng thứ tự nhận được, nhưng làm tăng số kết nối và request, giảm mức gom batch, và tổng số consumer hữu ích vẫn bị giới hạn bởi số partition.

Cách thứ hai giữ một poll thread rồi đưa batch vào hàng đợi để worker xử lý. Khi đó consumer vẫn chỉ do poll thread điều khiển, còn hàng đợi phải có giới hạn để worker chậm không làm bộ nhớ tăng mãi. Ứng dụng phải tự giữ thứ tự hoàn tất và checkpoint: worker xong offset 52 không có nghĩa được commit qua offset 51 nếu record 51 còn chạy. Chỉ xác nhận phần liên tục đã hoàn tất của từng partition; nếu không, restart có thể bỏ qua công việc dang dở.

## 6. Batch trả về không phải batch xử lý đã hoàn tất

Một lần `poll()` có thể trả nhiều record từ nhiều partition. Ngay khi client giao các record ấy cho ứng dụng, vị trí đọc nội bộ có thể đã tiến đến cuối batch; điều đó chưa chứng minh hàm xử lý đã cập nhật xong database cho từng record.

Cần giữ ba sự kiện riêng: record đã được fetch, record đã được trả cho ứng dụng, và tác dụng nghiệp vụ đã hoàn tất. Consumer biết hai sự kiện đầu. Chỉ ứng dụng mới biết sự kiện thứ ba. Commit nhầm vị trí của batch là một trong những cách phổ biến khiến restart bỏ qua việc chưa hoàn tất.

## 7. `max.poll.records` giới hạn số record mỗi lần giao

Trong Kafka Java 4.4, `max.poll.records` mặc định là 500. Nó giới hạn số record được trả trong một lần `poll()`, không giới hạn số byte mà broker fetch và không xóa dữ liệu đã nằm trong cache của client.

Giảm số record mỗi lần giao có thể giúp một vòng xử lý hoàn thành nhanh hơn. Nhưng nếu batch nhỏ quá, ứng dụng phải lặp poll thường xuyên hơn và có thể giảm hiệu suất xử lý. Hãy cân nhắc thời gian xử lý xấu nhất, độ trễ mong muốn và `max.poll.interval.ms`; đừng điều chỉnh chỉ dựa trên số record trung bình.

## 8. Fetch gom dữ liệu để đổi độ trễ lấy thông lượng

`fetch.min.bytes` cho broker biết lượng dữ liệu tối thiểu nên gom trước khi trả một fetch; nếu chưa đủ, broker có thể đợi tới giới hạn `fetch.max.wait.ms`. Trong Kafka Java 4.4, mặc định lần lượt là 1 byte và 500 ms. Mặc định nhỏ giúp fetch trả sớm khi có dữ liệu; tăng ngưỡng có thể gom batch lớn hơn nhưng thêm thời gian chờ.

Ví dụ, với ngưỡng 1 MiB và thời gian chờ tối đa 100 ms, broker có thể trả ngay khi đủ 1 MiB hoặc trả phần dữ liệu hiện có khi đã hết 100 ms. Ngưỡng lớn hơn có thể giảm các lượt trao đổi nhỏ và tải xử lý khi topic ít hoạt động hoặc có nhiều consumer, nhưng latency của record mới có thể tăng gần bằng thời gian chờ đó.

Ngưỡng tối thiểu không buộc mọi response đạt đúng số byte ấy. Giới hạn per-partition và giới hạn toàn fetch còn có thể làm response nhỏ hơn. Đây là nút điều chỉnh giữa chi phí request, thông lượng và độ trễ, không phải bảo đảm consumer luôn chờ đủ một batch cố định.

## 9. Giới hạn fetch giúp kiểm soát bộ nhớ nhưng có ngoại lệ tiến triển

`max.partition.fetch.bytes` đặt mức dữ liệu mục tiêu cho mỗi partition trong fetch; `fetch.max.bytes` đặt giới hạn cho toàn request. Kafka Java 4.4 mặc định các giá trị này là 1 MiB mỗi partition và 50 MiB mỗi fetch.

Các giá trị này không phải trần tuyệt đối trong mọi tình huống. Nếu batch đầu tiên của partition không rỗng lớn hơn giới hạn, Kafka vẫn có thể trả batch đó để consumer tiến triển thay vì mắc kẹt mãi trước record không thể đọc. Hơn nữa, consumer có thể fetch từ nhiều partition đồng thời; vì vậy giới hạn của một response không phải ngân sách bộ nhớ tổng của process. Tính bộ nhớ thực tế còn phụ thuộc số partition được gán, fetch song song, batch đã cache và cấu hình broker/topic về kích thước record. `fetch.max.bytes` thường hữu ích hơn khi muốn giới hạn lượng trả về toàn request; hãy kiểm tra cả kích thước record lớn nhất mà hệ thống phải đọc.

## 10. Thời gian xử lý batch phải vừa với nhịp poll

`max.poll.interval.ms` giới hạn khoảng cách giữa các lần gọi poll khi dùng group management. Mặc định Kafka Java 4.4 là 5 phút. Nếu một vòng xử lý mất quá lâu, consumer có thể bị xem là không còn tiến triển; client rời group và partition được phân công lại. Tăng giới hạn cho batch dài có thể tránh bị loại nhầm, nhưng cũng làm chậm việc phát hiện một consumer thực sự bị treo.

Ta có thể ước lượng thô thời gian một batch bằng số record nhân với thời gian xử lý mỗi record, nhưng cần đo cả tail latency, truy vấn chậm, retry gọi service và thời gian GC. Khi công việc dài, hãy giảm batch, chia nhỏ công việc, hoặc dùng worker pool có cơ chế giới hạn tải và checkpoint theo thứ tự. Đừng chỉ tăng timeout để che một vòng xử lý bị treo.

## 11. Heartbeat, session và tiến độ poll không phải cùng một đồng hồ

Heartbeat cho broker biết thành viên còn kết nối; `session.timeout.ms` nói broker chờ heartbeat tối đa bao lâu trước khi coi thành viên đã mất. Với Kafka Java 4.4 và protocol `classic`, các giá trị mặc định là 3 giây giữa heartbeat và 45 giây cho session; heartbeat phải ngắn hơn session và thường không quá một phần ba session. Hạ session giúp phát hiện mất kết nối nhanh hơn nhưng có thể tạo rebalance ngoài ý muốn; nâng session giảm báo nhầm nhưng kéo dài thời gian chờ khi consumer thật sự mất.

Trong Kafka Java 4.4, group protocol mặc định là `classic`; với protocol này, client đặt heartbeat và session timeout. Với protocol `consumer`, broker điều khiển các khoảng thời gian tương ứng, nên hai cấu hình client nói trên không áp dụng. Dù theo protocol nào, process có thể còn gửi heartbeat trong lúc thread xử lý bị kẹt và không gọi `poll`; vì vậy heartbeat chỉ phản ánh liveness của membership, không chứng minh ứng dụng đã hoàn tất record. `max.poll.interval.ms` bổ sung tín hiệu về nhịp poll. Bài W175 tách riêng cách những timeout này tác động tới ownership và rebalance.

## 12. API timeout không thay thế giới hạn poll

`request.timeout.ms` giới hạn thời gian chờ một request mạng; Kafka Java 4.4 mặc định là 30 giây. `default.api.timeout.ms` là thời gian mặc định cho các API client không được truyền timeout riêng; mặc định là 60 giây và có thể bao trùm retry của request. `poll(Duration)` lại dùng thời lượng riêng để giới hạn thời gian chờ record. Cả hai kiểu timeout của lời gọi API đều đo khác với `max.poll.interval.ms`: khoảng ứng dụng có thể không gọi poll trong group management.

Nếu một commit báo timeout, kết quả có thể cần được đối soát theo API và lỗi cụ thể; đừng suy từ “client hết thời gian chờ” rằng broker chắc chắn chưa ghi checkpoint. Giống như timeout của lần gửi ở bài [Producer retry và idempotence](/vi/notes/messaging/kafka-producer-errors-retries-and-idempotence/), client quan sát hết thời gian chờ không đồng nghĩa với một kết luận về tác dụng phía broker.

## 13. Một số cấu hình mô tả danh tính, mạng và assignment

| Cấu hình | Dùng để làm gì | Biên cần nhớ |
| --- | --- | --- |
| `bootstrap.servers` | Cung cấp địa chỉ ban đầu để client tìm cluster | Không cần liệt kê mọi broker; đây không phải danh sách nơi record được lưu cố định |
| `key.deserializer`, `value.deserializer` | Chuyển bytes của key/value thành kiểu dữ liệu ứng dụng | Hai phía phải hiểu cùng định dạng; chi tiết ở mục deserializer |
| `group.id` | Đặt tên group mà consumer tham gia | Nhiều instance dùng cùng ID để chia việc; ID khác tạo tiến độ độc lập |
| `client.id` | Gắn tên ứng dụng vào request để broker nhận diện client trong log, metric và quota | Không phải group ID hay checkpoint |
| `client.rack` | Gửi nhãn vị trí của client để broker có thể chọn replica gần nếu được cấu hình | Chỉ khai báo rack không tự bật đọc từ replica gần; offset và thứ tự partition không đổi |
| `group.instance.id` | Đặt danh tính ổn định cho thành viên khi dùng static membership | Chi tiết phục hồi membership thuộc bài W175 |
| `partition.assignment.strategy` | Chọn cách phân partition khi dùng group management | Chính sách và ảnh hưởng rebalance thuộc bài W175 |
| `receive.buffer.bytes`, `send.buffer.bytes` | Điều chỉnh TCP socket buffer; `-1` yêu cầu dùng mặc định của hệ điều hành | Có thể hữu ích trên đường mạng xa, độ trễ cao; không phải giới hạn batch record trả về từ poll |

Các cấu hình này nằm ở những lớp khác nhau. Gộp chúng thành một “tuning Kafka” duy nhất sẽ làm khó tìm nguyên nhân: nút mạng không sửa được thời gian xử lý, còn tên client không thay thế danh tính group.

Muốn tận dụng replica trong cùng rack, consumer cần gửi `client.rack`, broker cần có `broker.rack`, và broker phải dùng replica selector có nhận biết rack như `RackAwareReplicaSelector`. Kafka 4.4 mặc định chọn leader replica; vì vậy `client.rack` một mình chỉ mô tả vị trí chứ không bảo đảm fetch gần nhất.

## 14. `auto.offset.reset` chỉ chọn điểm bắt đầu khi checkpoint không dùng được

Nếu group chưa có offset hợp lệ, hoặc offset đã lưu nằm ngoài dữ liệu broker còn giữ, `auto.offset.reset` chọn cách bắt đầu: `earliest`, `latest`, `none`, hoặc `by_duration:<duration>`. Kafka Java 4.4 mặc định `latest`.

Cấu hình này không tua lại mọi consumer mỗi khi restart. Nếu checkpoint hiện tại còn hợp lệ, consumer tiếp tục từ checkpoint ấy. `earliest` có thể đọc lại lượng dữ liệu còn được giữ; `latest` bỏ qua dữ liệu cũ trước vị trí cuối; `none` yêu cầu ứng dụng xử lý trường hợp thiếu offset thay vì tự chọn.

## 15. Tăng partition có thể làm `latest` bỏ qua record trong khoảng phát hiện

Khi topic được thêm partition, producer có thể ghi vào partition mới trước khi consumer group phát hiện partition ấy và được gán nó. Nếu partition mới chưa có committed offset và reset là `latest`, client có thể bắt đầu ở cuối log, bỏ qua những record đã được ghi trong khoảng chờ.

Kafka 4.4 bổ sung lựa chọn `by_duration:<duration>` để lùi về một mốc thời gian đủ bao phủ khoảng phát hiện partition, nếu chọn duration phù hợp với giao thức group và thời gian rebalance. Đây không phải một mẹo thay cho checkpoint: nó chỉ được dùng khi offset không có hoặc không còn hợp lệ. Cần chọn khoảng thời gian theo độ trễ phát hiện thực tế và chấp nhận khả năng đọc lại record.

## 16. Offset của group có vòng đời do broker quản lý

Offset commit không tồn tại vô thời hạn trong mọi trường hợp. Kafka 4.4 broker mặc định `offsets.retention.minutes` là 10080 phút, tức 7 ngày; với subscribed consumer, thời gian hết hạn gắn với lúc group trở thành rỗng hoặc group không còn theo dõi topic tương ứng. Xóa group hoặc topic có thể xóa checkpoint liên quan sớm hơn.

Với consumer dùng `assign()` thủ công, broker cũng hết hạn offset sau khoảng retention tính từ lần commit cuối. Vì vậy, “restart tiếp tục đúng chỗ” cần hai điều: dữ liệu cần đọc còn trong log và checkpoint còn được giữ. Nếu checkpoint hết hạn, lựa chọn tiếp theo lại phụ thuộc `auto.offset.reset`. Đừng nhầm retention của offset checkpoint với retention của record trong topic; chúng là hai chính sách khác nhau.

Cách lưu checkpoint đã thay đổi theo lịch sử Kafka. Consumer đời cũ trong sách lưu thành viên group, topic đăng ký và offset partition trong ZooKeeper; từ consumer interface Kafka 0.9, cơ chế này chuyển sang broker. Nếu dùng đường ZooKeeper cũ, mỗi chu kỳ commit ghi offset của từng partition; chu kỳ ngắn thu hẹp khoảng có thể đọc lặp sau lỗi nhưng làm ensemble nhận nhiều lần ghi hơn. Trong Kafka hiện hành, group coordinator ghi offset vào topic compacted `__consumer_offsets` ([cách Kafka theo dõi offset](https://kafka.apache.org/44/implementation/distribution/)). Vì thế, chu kỳ commit vẫn ảnh hưởng khoảng phục hồi và chi phí request, nhưng không tạo tải ghi lên ZooKeeper. Kafka 4.0 đã bỏ ZooKeeper mode; xem phần lịch sử trong [note KRaft](/vi/notes/messaging/kafka-kraft-metadata-and-controller/).

## 17. `position` là tiến độ trong phiên; committed offset là điểm khôi phục

Với mỗi partition, consumer giữ `position`: offset của record tiếp theo nó sẽ trả trong một lần poll sau. Client tăng position khi giao record cho ứng dụng. Consumer cũng có `committed position`: checkpoint đã lưu trên Kafka và sẽ dùng khi khởi động lại hoặc sau một số lần chuyển assignment.

Hai giá trị này thường khác nhau trong khi ứng dụng đang chạy. Ví dụ, poll đã trả offset 41 và 42 nên position có thể đã chuyển qua batch, còn ứng dụng mới xử lý xong 41. Nếu lúc ấy commit position hiện tại, ta có thể đánh dấu 42 đã qua trước khi nó thực sự hoàn tất.

## 18. Commit lưu offset kế tiếp cần đọc, không phải offset vừa đọc

Nếu record offset 41 đã xử lý thành công và ta muốn restart ở record kế tiếp, checkpoint phải biểu diễn vị trí kế tiếp cần đọc. Trong một dãy ví dụ liên tiếp, đó có thể là 42. Offset đã commit không có nghĩa “record mang offset này đã xong”; nó là điểm bắt đầu khi tiếp tục.

Kafka offset không bảo đảm liên tiếp. Compaction hoặc transaction có thể khiến offset kế tiếp của record đã thấy không bằng `record.offset() + 1`. Vì vậy đừng tự tăng số offset bằng 1 cho mọi trường hợp; hãy dùng vị trí kế tiếp do consumer cung cấp hoặc offset của record kế tiếp chưa xử lý.

## 19. Auto commit tiết kiệm mã nhưng không biết việc nghiệp vụ đã xong chưa

Kafka Java 4.4 bật `enable.auto.commit` mặc định và commit định kỳ; `auto.commit.interval.ms` mặc định là 5 giây. Trong client được mô tả ở sách, poll loop kiểm tra xem đã đến nhịp commit chưa. Dù cơ chế nội bộ của client hiện hành được triển khai ra sao, Kafka Java API yêu cầu ứng dụng xử lý hết record trả về từ một lần poll trước lần poll tiếp theo hoặc trước khi đóng consumer. Client chỉ biết record đã được giao; nó không hỏi database xem tác dụng nghiệp vụ đã commit chưa.

Nếu ứng dụng gọi poll tiếp hoặc đóng consumer khi còn record của batch trước chưa được xử lý, checkpoint có thể đi trước tác dụng đã hoàn tất. Sau crash, consumer bắt đầu sau checkpoint ấy và phần việc còn thiếu có thể bị bỏ qua. Nếu crash khi checkpoint vẫn còn phía sau các tác dụng đã chạy, record có thể được đọc lại và tạo tác dụng lặp. `close()` cũng có thể commit offset hiện tại nếu auto commit được bật và commit hoàn tất trong thời gian chờ đóng. Auto commit chỉ phù hợp khi ứng dụng xử lý trọn từng batch đúng nhịp và chấp nhận cửa sổ phục hồi; với side effect cần kiểm soát, hãy tắt nó và chọn checkpoint có chủ đích.

## 20. Commit thủ công nên đi sau điều đã được xác nhận

Với một record cập nhật database, luồng dễ hiểu là: xử lý thành công trong database, rồi commit offset Kafka. Nếu commit thất bại hoặc process chết giữa hai bước, record có thể được đọc lại; ứng dụng cần làm cho lần xử lý lặp an toàn.

Luồng ngược lại — commit trước rồi mới cập nhật database — có thể bỏ qua record khi process chết sau commit mà trước tác dụng. Đây là lý do commit không thể được xem như biên nhận nghiệp vụ chung. Bài [ACID và ranh giới transaction](/vi/notes/database/acid/) giải thích vì sao transaction database chỉ bao phủ những thao tác nằm bên trong cùng transaction database.

Hai hình 4-8 và 4-9 đặt checkpoint cạnh record cuối cùng đã xử lý. Giả sử một partition có offset liên tiếp 0–11 và ứng dụng chỉ xử lý xong tới offset 10:

| Vị trí đã xử lý | Offset kế tiếp đã commit | Điều xảy ra khi restart |
| --- | --- | --- |
| Đã xử lý tới 10 | 7 | Consumer đọc lại từ 7; một số tác dụng có thể lặp, nhưng chưa mất phần việc chưa checkpoint. |
| Mới xử lý tới 5 | 12 | Consumer tiếp tục từ 12; các offset 6–11 bị bỏ qua dù chưa xử lý xong. |

Đây là ví dụ với offset liên tiếp để nhìn rõ hai hướng sai lệch. Kafka không bảo đảm mỗi số offset đều có record. Ví dụ, sau khi xử lý record offset 41, ứng dụng có thể commit vị trí 42 dù record kế tiếp `poll()` trả về mang offset 47; consumer sẽ đi qua các vị trí trống. `record.offset() + 1` là vị trí log sau record hiện tại, không khẳng định record ở đó tồn tại. Với batch xử lý trọn vẹn, Kafka Java 4.4 cung cấp `ConsumerRecords.nextOffsets()` để lấy vị trí kế tiếp theo từng partition cùng leader epoch. Nếu batch mới hoàn tất một phần, chỉ commit vị trí sau phần liên tục đã xong; không commit thẳng tới cuối batch nếu vẫn còn record dang dở.

## 21. `commitSync()` chờ kết quả và báo lỗi cho caller

`commitSync()` chặn thread hiện tại cho tới khi commit thành công, gặp lỗi không thể phục hồi, hoặc hết timeout. Không truyền map thì Kafka Java commit các offset do lần `poll()` gần nhất trả về; overload nhận map cho phép chỉ rõ vị trí theo từng partition. Trong Kafka Java 4.4, no-argument overload dùng `default.api.timeout.ms` làm timeout mặc định; overload có `Duration` cho phép truyền giới hạn riêng.

Mẫu trong sách xử lý hết batch rồi mới gọi `commitSync()`. Nếu tác dụng database đã hoàn tất nhưng commit chưa được lưu, group có thể đọc lại từ checkpoint cũ; nếu commit được gọi trước khi batch hoàn tất, restart có thể bỏ qua record còn dở. Chờ kết quả đặt request commit trên đường xử lý và có thể kéo dài vòng poll; `TimeoutException` vẫn không chứng minh broker chắc chắn chưa lưu checkpoint.

## 22. `commitAsync()` giảm thời gian chờ nhưng lỗi cần có người nhận

`commitAsync()` gửi commit rồi trả về trước khi broker trả kết quả. Callback nhận lỗi nếu được cung cấp; nếu không truyền callback, lỗi có thể bị bỏ qua. Do đó, bất đồng bộ không có nghĩa “đã thành công”; nó chỉ thay đổi lúc ứng dụng biết kết quả.

Hãy xem lần lượt hai checkpoint: ứng dụng gửi vị trí 2000 nhưng không nhận được xác nhận; sau đó xử lý thêm và gửi 3000, broker xác nhận 3000. Nếu callback cũ làm ứng dụng gửi lại 2000 sau đó, checkpoint có thể lùi và một đoạn đã xử lý sẽ bị đọc lặp. Kafka Java 4.4 gửi các async commit và callback theo thứ tự gọi, nhưng logic retry do ứng dụng tự phát vẫn phải bỏ qua yêu cầu cũ khi đã có checkpoint mới hơn. Có thể gắn số thứ tự tăng dần cho mỗi lần commit; chỉ retry nếu yêu cầu lỗi vẫn là yêu cầu mới nhất. Luôn ghi nhận lỗi qua callback hoặc metric.

## 23. Kết hợp async và sync ở ranh giới cần xác nhận

Một vòng xử lý có thể commit bất đồng bộ định kỳ để không chặn sau mỗi batch, rồi dùng `commitSync()` ở ranh giới cần biết kết quả, chẳng hạn trước khi đóng consumer hoặc nhường partition. Trong Kafka Java 4.4, bảo đảm các async commit trước đó hoàn tất trước khi `commitSync()` trả về chỉ áp dụng khi consumer dùng group protocol mới `group.protocol=consumer`.

Hãy kiểm tra điều kiện protocol và API client đang chạy thay vì khái quát cam kết này cho mọi phiên bản hoặc mọi thư viện. Đặt commit cuối ở đúng chỗ của vòng đời; shutdown không tự sửa được một record chưa xử lý hoặc một thứ tự side effect sai.

## 24. Commit offset riêng cho từng partition

Một lần poll có thể chứa record từ nhiều partition và mỗi partition có tiến độ khác nhau. API nhận một map `TopicPartition → OffsetAndMetadata`, cho phép commit điểm tiếp theo riêng cho từng partition thay vì gộp thành một offset chung. Nếu đã xử lý record offset 5000 của `customers-3` và muốn lần sau bắt đầu sau nó, checkpoint cho partition đó là 5001; ứng dụng phải giữ tiến độ riêng cho các partition khác.

Kafka Java 4.4 cung cấp `ConsumerRecords.nextOffsets()` để lấy vị trí kế tiếp theo từng partition mà position đã tiến lên trong lần poll; metadata có thể gồm leader epoch. Nếu đang xử lý batch tuần tự và toàn bộ record đã hoàn tất, map này giúp tránh tự tổng hợp checkpoint. Nếu batch chỉ thành công một phần, hãy commit offset của record kế tiếp chưa xử lý, không commit map cuối batch rồi nhảy qua phần còn dở. Với `subscribe()`, các offset chỉ được commit cho partition hiện đang được gán cho consumer.

## 25. Xử lý song song chỉ commit phần liên tục đã xong

Giả sử partition trả các record 50, 51 và 52 cho ba worker. Worker xử lý 52 xong trước, còn 51 đang retry. Commit vị trí sau 52 lúc này sẽ khiến restart bắt đầu sau phần việc 51 dù database của 51 chưa cập nhật.

Theo dõi kết quả theo partition và chỉ commit qua dãy liên tục đã hoàn tất. Nếu 50 và 51 đã xong nhưng 52 chưa xong, checkpoint có thể tiến đến record kế tiếp sau 51; nếu 51 còn dở, hoàn tất 52 một mình chưa đủ để đi qua nó. Cách này cần thêm bộ đệm trạng thái, kiểm soát worker đang chạy và phối hợp khi partition bị revoke; nếu không cần song song, xử lý tuần tự đơn giản hơn.

## 26. Theo dõi một đơn hàng qua poll và xử lý

Giả sử `orders-0` có ba record minh họa: offset 40 là `OrderCreated`, 41 là `PaymentCaptured`, 42 là `OrderPacked`. Consumer đã commit 41, nghĩa là khi khôi phục nó sẽ bắt đầu từ vị trí 41. Một lần poll giao các record 41 và 42; position trong phiên có thể đã tiến tới vị trí sau batch.

Ứng dụng xử lý `PaymentCaptured` bằng cách ghi trạng thái thanh toán vào database. Tác dụng ấy thành công, nhưng process dừng trước khi commit checkpoint mới. Đây là giả định của trace; các offset trong ví dụ liên tiếp để dễ theo dõi, không khẳng định mọi partition thật có dãy liên tiếp.

## 27. Crash sau side effect nhưng trước commit thường tạo replay

Sau khi process khởi động lại, Kafka đọc checkpoint đã lưu là 41. Record `PaymentCaptured` được giao lại dù database đã lưu tác dụng lần trước. Consumer không tự biết database đã xử lý xong, vì commit Kafka và transaction database là hai ranh giới riêng.

Đây là lựa chọn thường gặp khi commit sau tác dụng: ưu tiên không bỏ qua việc chưa hoàn tất, chấp nhận có thể thực hiện lại. Nếu ghi tiền hoặc tạo shipment, lần xử lý lặp phải được chặn hoặc hợp nhất bằng một quy tắc nghiệp vụ có tính nguyên tử ở nơi lưu tác dụng.

## 28. Đổi thứ tự: commit trước database có thể làm mất tác dụng

Giữ nguyên record 41 nhưng đổi thứ tự: ứng dụng commit offset 42 trước, rồi cập nhật database. Nếu process dừng ngay sau commit, khi restart Kafka bắt đầu từ 42; `PaymentCaptured` không được giao lại trong phạm vi group checkpoint đó, dù database chưa lưu thanh toán.

Vì thế, commit-after-effect đổi rủi ro sang replay/duplicate; commit-before-effect đổi rủi ro sang missing/loss. Không có vị trí commit nào tự tạo exactly-once giữa Kafka và database. Câu trả lời phụ thuộc việc nghiệp vụ chịu được phát lại hay bỏ sót hơn, và cơ chế bổ sung bảo vệ tác dụng là gì.

## 29. Làm cho tác dụng lặp an toàn ở ranh giới nghiệp vụ

Một cách thường dùng là lưu `eventId` vào bảng inbox với unique constraint trong cùng transaction database với cập nhật nghiệp vụ. Khi Kafka giao lại event, transaction thấy ID đã tồn tại và không lặp tác dụng; sau đó consumer có thể commit offset. Nếu database commit xong mà Kafka commit chưa kịp lưu, replay vẫn được khử ở database.

Đây là bảo đảm của thiết kế ứng dụng khi các thao tác cùng nằm trong transaction database và khóa thực sự duy nhất; Kafka offset không tự tham gia transaction đó. Bài [Producer retry và idempotence](/vi/notes/messaging/kafka-producer-errors-retries-and-idempotence/) nói về retry ở phía gửi; bài về Kafka transaction sẽ bàn riêng cách gom các thao tác nằm trong Kafka.

## 30. Restart bắt đầu từ checkpoint còn hợp lệ

Khi process mới tham gia group, nó khôi phục committed offset cho partition được giao nếu checkpoint còn tồn tại và vẫn thuộc phạm vi log. Consumer position trong process mới được thiết lập từ điểm ấy rồi `poll()` tiếp tục kéo dữ liệu.

Nếu committed offset đã hết retention hoặc log đã xóa phần đó, consumer cần reset policy hoặc sẽ báo lỗi theo `auto.offset.reset`. Restart vì vậy không đồng nghĩa “đọc lại từ đầu” cũng không đồng nghĩa “không lặp”: điểm bắt đầu phụ thuộc checkpoint, chính sách reset và dữ liệu còn giữ.

## 31. `seek` đổi vị trí hiện tại; nó không tự commit checkpoint mới

`seek(partition, offset)` đổi **position cục bộ của consumer**: offset nào sẽ được dùng làm điểm bắt đầu cho lần fetch tiếp theo. Nó không sửa log và cũng không tự ghi checkpoint vào Kafka. Ví dụ consumer đang có committed offset 12; sau khi partition đã được gán, ứng dụng gọi `seek(partition, 20)`. Lần poll kế tiếp bắt đầu từ 20, nhưng committed offset vẫn là 12 cho đến khi ứng dụng commit một giá trị mới.

Hai loại vị trí này trả lời hai câu hỏi khác nhau:

| Trạng thái | Câu hỏi được trả lời | Thay đổi bằng |
| --- | --- | --- |
| Position hiện tại | Lần fetch tiếp theo bắt đầu ở đâu? | `seek`, `seekToBeginning`, `seekToEnd`, hoặc các lần poll |
| Committed offset | Sau khi process khởi động lại, consumer khôi phục từ đâu? | `commitSync`, `commitAsync` hoặc auto commit |

Vì vậy, seek lùi về 8 rồi xử lý tiếp có thể phát lại dữ liệu; nếu process chết trước lần commit mới, lần khởi động sau quay về checkpoint 12. Seek tiến tới 20 có thể chủ ý bỏ qua các record trước đó; nếu commit position mới, lần khởi động sau cũng tiếp tục từ đó. Offset không nhất thiết liên tiếp, nên khoảng giữa hai con số không đồng nghĩa với số record bị bỏ qua chính xác.

`seek` yêu cầu partition đang thuộc assignment của consumer. `seekToBeginning()` và `seekToEnd()` áp dụng cùng ý tưởng cho các partition được chỉ định. Hãy dùng chúng khi có mục tiêu replay hoặc kiểm tra rõ ràng, đồng thời xác định checkpoint mới và cách xử lý tác dụng phụ bị phát lại.

## 32. Tìm offset theo thời gian khác với chọn reset policy

Giả sử ta cần phát lại dữ liệu từ 10:00 sau một sự cố. Mỗi partition có chuỗi offset và timestamp riêng; tìm một con số offset chung cho toàn topic sẽ sai vì offset chỉ có ý nghĩa trong partition của nó.

| Partition | Một vài record `(offset, timestamp)` | Kết quả tìm từ 10:00 |
| --- | --- | --- |
| `orders-0` | `(40, 09:58)`, `(44, 10:03)` | offset `44` |
| `orders-1` | `(81, 09:59)`, `(82, 10:04)` | offset `82` |

`offsetsForTimes` tìm riêng từng partition và trả về offset đầu tiên có timestamp bằng hoặc lớn hơn mốc yêu cầu. Nó không hứa trả đúng một record có timestamp chính xác 10:00. Kết quả là metadata, chưa làm consumer chuyển position; sau khi partition được gán, ứng dụng gọi `seek` cho từng kết quả rồi mới poll từ điểm đó. Nếu không có record phù hợp ở một partition, kết quả của partition đó có thể là `null`; ứng dụng phải quyết định bỏ partition ấy, đọc từ đầu/cuối, hay báo rằng dữ liệu cần tìm không còn.

Lệnh tra timestamp là một lời gọi chờ kết quả từ broker. Timestamp cũng là thuộc tính của record, không phải đồng hồ nghiệp vụ tuyệt đối: giá trị phụ thuộc cách producer tạo record và cấu hình timestamp của topic. Nếu cần khôi phục chính xác, hãy lưu timestamp yêu cầu, partition, offset tìm được và quyết định xử lý trường hợp null/timeout.

`auto.offset.reset` làm việc khác: nó chọn điểm bắt đầu khi không có committed offset hợp lệ, chẳng hạn checkpoint chưa từng tồn tại hoặc đã nằm ngoài dữ liệu được giữ. Tra timestamp là quyết định replay tường minh do ứng dụng đưa ra. Cả hai đều không thể khôi phục record đã hết retention.

**Tự kiểm tra.** `offsetsForTimes` trả về offset 44 cho `orders-0`. Điều đó có nghĩa Kafka đã lưu checkpoint 44 chưa?

**Trả lời:** Chưa. Ta mới tra được một điểm bắt đầu ứng viên. Sau khi partition thuộc assignment, `seek` đổi position cục bộ sang 44; chỉ một lệnh commit mới lưu checkpoint để lần chạy sau khôi phục từ đó.

## 33. Rebalance listener là nơi bàn giao partition, không phải nơi đoán tác dụng

`ConsumerRebalanceListener` chạy bên trong lời gọi `poll()` trên thread sở hữu consumer. Khi assignment sắp đổi, nó cho ứng dụng cơ hội chốt checkpoint của phần đã hoàn tất, dọn state cục bộ hoặc đóng tài nguyên trước khi mất partition. Sau khi partition mới được gán, callback tương ứng cho phép nạp state hay chuẩn bị seek trước khi fetch tiếp.

Chỉ commit checkpoint của phần chắc chắn đã xong; một worker cũ có thể còn chạy sau khi quyền sở hữu chuyển đi. Callback phải hoàn tất gọn để thread quay lại poll. Lúc partition bị revoke, ứng dụng có cơ hội bàn giao có trật tự; nếu partition đã bị lost, đừng giả định consumer còn quyền commit. Cần dừng, chờ hoặc fencing side effect theo thiết kế ứng dụng.

Ví dụ trong sách truyền listener vào `subscribe`, rồi commit các offset đã theo dõi trong `onPartitionsRevoked` trước lúc bàn giao. Khi vòng poll kết thúc, `finally` còn thực hiện commit đồng bộ cuối cùng trước khi đóng consumer. Cả hai bước chỉ an toàn nếu bản đồ offset đại diện cho phần xử lý đã hoàn tất; không được lấy position của cả batch nếu worker nào đó vẫn đang chạy. Thứ tự callback và khác biệt eager/cooperative được giải thích đầy đủ ở bài [Consumer group, assignment và rebalance](/vi/notes/messaging/kafka-consumer-groups-rebalancing-and-assignment/).

## 34. Dừng consumer bằng cách đánh thức poll rồi đóng tài nguyên

Consumer thường nằm trong một `poll()` chờ dữ liệu. Nếu thread quản lý ứng dụng chỉ đặt một biến `stopping = true`, consumer có thể chưa nhìn thấy biến đó cho đến khi poll hết timeout. `wakeup()` cho phép thread khác đánh thức poll đang chờ. Đây là ngoại lệ thread-safe duy nhất của `KafkaConsumer`; các thao tác khác vẫn phải do thread sở hữu consumer thực hiện.

Mẫu dưới đây chỉ minh họa ranh giới shutdown; phần khai báo/import và `processAndFinish` được lược bỏ:

```java
AtomicBoolean stopping = new AtomicBoolean(false);

try {
    while (!stopping.get()) {
        ConsumerRecords<String, String> records =
            consumer.poll(Duration.ofMillis(500));
        processAndFinish(records);
    }
} catch (WakeupException e) {
    if (!stopping.get()) throw e; // wakeup ngoài luồng shutdown là lỗi cần xử lý
} finally {
    consumer.close();
}

// Được gọi từ thread shutdown:
stopping.set(true);
consumer.wakeup();
```

Nếu chưa có thread nào đang chờ trong lời gọi có thể bị đánh thức, `wakeup()` khiến lời gọi phù hợp kế tiếp ném `WakeupException`. Vì thế consumer chỉ bỏ qua exception khi cờ shutdown đã được bật; nếu không, lỗi thật sẽ bị che mất. Sau đó, chính thread sở hữu consumer gọi `close()` trong `finally` để giải phóng kết nối và rời group.

Đánh thức poll không tự hủy công việc ứng dụng đang chạy. Nếu một batch được gửi sang worker khác, ứng dụng cần đợi hoặc hủy các worker theo chính sách của mình, chỉ commit phần đã hoàn tất, rồi mới đóng consumer. `close()` cũng không phải bằng chứng rằng side effect nghiệp vụ đã xong. Trong Kafka Java 4.4, `close(CloseOptions)` mặc định chờ tối đa 30 giây; khi bật auto commit, việc đóng có thể commit position hiện tại nếu hoàn tất trong khoảng đó. Với manual commit, hãy lưu checkpoint an toàn trước khi đóng.

## 35. Deserializer chuyển bytes thành kiểu dữ liệu ứng dụng

Broker lưu key và value dưới dạng bytes; nó không biết byte đó là `Customer`, chuỗi JSON hay số nguyên. Producer dùng serializer để đổi từng phần thành bytes; consumer dùng `key.deserializer` và `value.deserializer` để dựng lại giá trị. Hai phía phải hiểu cùng **wire format** — quy ước byte trên đường truyền — chứ không nhất thiết phải dùng cùng ngôn ngữ lập trình hoặc cùng class trong ứng dụng.

```text
Customer của producer
    → serializer
    → bytes trong record Kafka
    → deserializer của consumer
    → giá trị mà logic ứng dụng nhận được
```

Key và value là hai luồng riêng: có thể dùng deserializer khác nhau cho mỗi luồng. Ví dụ producer gửi value bằng JSON UTF-8 nhưng consumer cấu hình Avro deserializer; record vẫn nằm trong Kafka, song consumer không thể diễn giải byte theo format mà nó mong đợi. Đây là lỗi hợp đồng serialization, xảy ra trước khi xử lý database hay quy tắc nghiệp vụ.

Giá trị `null` cũng cần được giữ đúng nghĩa. Kafka Java API khuyến nghị deserializer nhận byte array `null` thì trả về `null`; với topic compacted, value null có thể là tombstone yêu cầu xóa key. Đừng biến `null`, byte array rỗng và payload sai định dạng thành cùng một object mặc định. Sau khi giải mã thành công, ứng dụng vẫn phải kiểm tra quy tắc nghiệp vụ riêng.

## 36. Custom deserializer và Avro cần một contract rõ ràng

Custom deserializer là nơi thực hiện quy ước byte thành từng trường. Chẳng hạn một format minh họa có 4 byte đầu cho `id`, 4 byte tiếp theo cho độ dài tên, rồi đến đúng số byte UTF-8 của `name`. Trước khi tạo object, decoder phải kiểm tra payload có đủ hai số nguyên, độ dài không âm, độ dài khai báo khớp số byte còn lại và mọi version tag mà format có dùng đều được hỗ trợ.

```java
Customer decode(byte[] data) {
    if (data == null) return null;
    if (data.length < 8) {
        throw new SerializationException("Customer payload is truncated");
    }

    ByteBuffer input = ByteBuffer.wrap(data); // format này dùng byte order mặc định
    int id = input.getInt();
    int nameLength = input.getInt();
    if (nameLength < 0 || nameLength != input.remaining()) {
        throw new SerializationException("Invalid customer name length");
    }

    byte[] nameBytes = new byte[nameLength];
    input.get(nameBytes);
    String name = new String(nameBytes, StandardCharsets.UTF_8);
    return new Customer(id, name);
}
```

Đây là phần lõi để học cách kiểm tra biên; imports, model `Customer` dạng dữ liệu thuần và phần đăng ký class bị lược bỏ. Hệ thống thật nên giới hạn kích thước tối đa, quyết định rõ có chấp nhận byte UTF-8 sai hay không, và ném lỗi serialization thay vì trả một khách hàng giả. `new String(..., UTF_8)` thay byte UTF-8 sai bằng ký tự thay thế; nếu format yêu cầu từ chối dữ liệu lỗi, hãy dùng decoder cấu hình chế độ báo lỗi. Các field như `name` sau khi giải mã còn phải qua validation nghiệp vụ ở service/use case.

Một lỗi deserializer có thể khiến consumer không nhận được record để gọi code nghiệp vụ. Nếu cứ khởi động lại rồi đọc lại cùng offset, payload lỗi có thể làm consumer kẹt lặp đi lặp lại. Hãy định nghĩa đường xử lý lỗi — dừng để sửa producer, cách ly record, hoặc bỏ qua có kiểm soát sau khi ghi nhận đủ thông tin — và chỉ tiến checkpoint khi quyết định đó phù hợp với yêu cầu dữ liệu. Không được nuốt lỗi rồi trả object rỗng, vì khi ấy consumer có thể commit như thể đã xử lý thành công.

Deserializer được Kafka Java client tạo theo class cấu hình thường cần constructor không tham số; API còn có `configure` và `close` để quản lý cấu hình và tài nguyên. Sách cảnh báo custom serializer/deserializer khiến producer và consumer bị buộc chặt vào một wire format riêng, rất dễ mong manh khi nhiều ứng dụng cùng đọc ghi. Chỉ tự thiết kế byte layout khi có lý do rõ ràng và có thể quản lý phiên bản; nếu không, ưu tiên format được dùng rộng rãi như JSON, Thrift, Protobuf hoặc Avro cùng chính sách tương thích phù hợp. Chọn format chung không tự giải quyết việc thay đổi schema, nhưng giúp ta tránh phải phát minh lại toàn bộ contract.

Với Avro trong hệ sinh thái Confluent, serializer phía producer đăng ký hoặc tra cứu schema theo cấu hình; consumer dùng `KafkaAvroDeserializer` và địa chỉ Schema Registry tương ứng để giải mã. Payload của Confluent chứa một magic byte, schema ID và phần dữ liệu Avro đã mã hóa; deserializer dựa vào ID để lấy schema, thay vì yêu cầu mỗi message mang toàn bộ schema. Đây là wire format của Confluent, không phải format mà mọi Kafka client tự hiểu.

```java
Properties props = new Properties();
props.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG,
          StringDeserializer.class.getName());
props.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG,
          KafkaAvroDeserializer.class.getName());
props.put("schema.registry.url", "http://localhost:8081");
props.put("specific.avro.reader", true);

KafkaConsumer<String, Customer> consumer = new KafkaConsumer<>(props);
// Sau poll(), record.value() có kiểu Customer đã được sinh từ Avro schema.
```

Đây là phần cấu hình Avro; cấu hình broker, group, subscribe, xử lý lỗi và đóng consumer được lược bỏ. `Customer` cần là lớp được sinh từ schema và triển khai `SpecificRecord`. Khi bật `specific.avro.reader`, deserializer trả về lớp cụ thể đó; nếu không bật, đường đọc mặc định trả về `GenericRecord`. `KafkaAvroDeserializer`, registry URL và tùy chọn này thuộc thư viện Confluent. Chúng ta chỉ cần hiểu đường đi ở phía đọc tại đây; bài [Producer, partitioning, batching và compression](/vi/notes/messaging/kafka-producer-batching-partitioning-and-compression/) giải thích contract schema ở phía ghi và cách schema thay đổi theo thời gian.

## 37. Tự gán partition phù hợp khi ứng dụng kiểm soát quyền sở hữu

Với `subscribe()`, consumer nhờ group quản lý membership và chia partition. Với `assign()`, ứng dụng chỉ định partition cụ thể; hai cách này loại trừ nhau trên cùng consumer. Nếu muốn commit checkpoint vào Kafka, consumer vẫn có thể cấu hình `group.id`; ID này dùng để đặt tên checkpoint, không khiến `assign()` tự tham gia cơ chế phân công của group. Một công cụ quản trị có thể hỏi metadata bằng `partitionsFor(topic)`, tạo danh sách `TopicPartition`, rồi gán danh sách đó trước khi poll:

```java
List<PartitionInfo> metadata = consumer.partitionsFor(topic);
List<TopicPartition> assigned = new ArrayList<>();
for (PartitionInfo partition : metadata) {
    assigned.add(new TopicPartition(topic, partition.partition()));
}
consumer.assign(assigned);

while (running) {
    ConsumerRecords<String, String> records = consumer.poll(Duration.ofMillis(500));
    for (ConsumerRecord<String, String> record : records) {
        handle(record); // ví dụ này xử lý tuần tự
    }
    consumer.commitSync(); // chỉ commit sau khi cả batch đã xử lý thành công
}
```

Đây là phần lõi minh họa; imports, khai báo `topic`/`running`, `handle`, cấu hình và `close` bị lược bỏ. Nếu `handle` ném lỗi, vòng lặp chưa tới `commitSync()`. Vì ví dụ xử lý tuần tự nên commit sau batch có thể theo sát công việc đã xong; nếu xử lý song song, không được commit vị trí cao nhất chỉ vì một record sau đã hoàn thành — hãy theo dõi offset hoàn tất liên tục của từng partition như các phần commit phía trên.

`assign()` không tham gia group protocol để Kafka chia việc, kích hoạt rebalance hoặc tự chuyển partition khi process rời đi. Nếu group có partition mới sau lần truy vấn metadata, consumer không tự nhận nó: ứng dụng phải hỏi lại metadata rồi gọi `assign()` với danh sách mới. Có thể cấu hình `group.id` để commit checkpoint vào Kafka dù assignment vẫn do ứng dụng quyết định; nếu bỏ group ID thì phải lưu tiến độ ở nơi khác. Nhiều instance cần coordinator hoặc cơ chế khóa riêng để không cùng xử lý một partition. Nếu các consumer độc lập cùng commit cho một group và partition, checkpoint của chúng có thể đè lên nhau, nên phải chọn group ID và quyền sở hữu có chủ đích.

Cách này hợp với tác vụ quản trị, đọc một vùng dữ liệu hữu hạn hoặc ứng dụng đã có coordinator riêng. Với consumer service thông thường, `subscribe()` thường phù hợp hơn vì Kafka có thể quản lý membership và assignment; đổi lại, ứng dụng vẫn phải xử lý an toàn các tác dụng đang chạy khi rebalance.

## 38. Tự kiểm tra: commit trước hay sau tác dụng?

Một consumer cập nhật `orders` trong PostgreSQL rồi mới commit offset Kafka. Process chết sau khi PostgreSQL commit nhưng trước khi Kafka lưu checkpoint. Khi chạy lại, điều gì xảy ra và cách nào ngăn cập nhật bị lặp?

**Trả lời:** Kafka có thể giao lại record từ checkpoint cũ vì commit chưa xác nhận được. Nếu chỉ có cập nhật database, thao tác có thể chạy lần hai. Lưu `eventId` và cập nhật nghiệp vụ trong cùng transaction database giúp lần replay nhận ra event đã được xử lý; sau đó consumer commit offset. Nếu đổi thứ tự, commit Kafka trước database, crash ở giữa có thể khiến record bị bỏ qua và tác dụng không bao giờ được ghi.

## 39. Tóm tắt và phạm vi nguồn

`poll()` đưa record cho ứng dụng và duy trì nhịp hoạt động của consumer; position tiến lên không có nghĩa side effect đã xong. Committed offset là checkpoint để khôi phục, biểu diễn record kế tiếp cần đọc. Commit sau tác dụng bảo vệ khỏi bỏ qua việc chưa làm nhưng có thể replay; commit trước tác dụng có thể làm mất việc. Auto commit, xử lý song song, reset policy, retention và rebalance đều làm thay đổi nơi checkpoint an toàn. Deserializer quyết định byte nào thành record và phải từ chối payload sai theo chính sách rõ ràng; Avro của Confluent nối record với schema ID trong Schema Registry. `assign()` cho ứng dụng quyền tự chọn partition, nhưng cũng giao luôn trách nhiệm khám phá partition mới, phối hợp instance và lưu checkpoint.

Phần cơ chế consumer, poll loop, fetch tuning, offset, commit, seek, shutdown, deserialization và standalone assignment được tổng hợp từ Chapter 4, PDF pp.135–188, của *Kafka: The Definitive Guide*, 2nd edition. Các hình 4-1 đến 4-9 đã được đọc cùng các trang liên quan. Chapter 10 của *Building Event-Driven Microservices* chỉ cung cấp bối cảnh về microservice producer/consumer và state ngoài; cơ chế offset, commit và xử lý replay trong bài này dựa trên Chapter 4 cùng tài liệu Kafka chính thức. Các trang Chapter 10 đã được đọc ở work order trước và không được tính lại vào số trang mới của bài này.

Hành vi và defaults hiện hành được kiểm tra riêng theo tài liệu Kafka 4.4: [KafkaConsumer Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaConsumer.html), [ConsumerRecords Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/ConsumerRecords.html), [Deserializer Java API](https://kafka.apache.org/44/javadoc/org/apache/kafka/common/serialization/Deserializer.html), [Consumer Configs](https://kafka.apache.org/44/configuration/consumer-configs/), [Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/), và [Consumer Offset Tracking](https://kafka.apache.org/44/implementation/distribution/). Phần Avro đối chiếu riêng với [tài liệu Confluent Platform 7.9 về Avro serializer/deserializer và Schema Registry](https://docs.confluent.io/platform/7.9/schema-registry/fundamentals/serdes-develop/serdes-avro.html); đây là tài liệu của Confluent, không phải API lõi Apache Kafka. Các defaults được ghi rõ là của Java client hoặc broker Kafka 4.4, không phải quy tắc chung cho mọi client. Trace đơn hàng là ví dụ suy luận, không được chạy trên Kafka cluster.

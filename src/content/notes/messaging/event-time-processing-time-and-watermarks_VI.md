---
title: "Event time, processing time và watermark"
category: "Messaging"
tags: ["messaging", "event-time", "stream-processing", "watermarks", "late-data"]
description: "Phân biệt thời điểm sự kiện xảy ra với thời điểm hệ thống xử lý nó, rồi dùng watermark để quản lý tiến độ, dữ liệu đến muộn và kết quả của cửa sổ."
updated: 2026-11-15
translationKey: "messaging/event-time-processing-time-and-watermarks"
draft: false
---

Một thiết bị mất kết nối lúc 9 giờ sáng, tiếp tục ghi giao dịch vào bộ nhớ và gửi chúng lên máy chủ lúc 11 giờ. Nếu ta xếp giao dịch theo lúc máy chủ nhận được, chúng thuộc về 11 giờ. Nhưng nếu câu hỏi là “đã xảy ra chuyện gì trong khoảng 9–10 giờ?”, ta cần thời điểm giao dịch thực sự diễn ra. Hai chiếc đồng hồ này trả lời hai câu hỏi khác nhau.

Bài này xây dựng cách suy nghĩ về **event time**, **processing time**, dữ liệu đến sai thứ tự và **watermark**. Ta sẽ theo dấu các giao dịch của thiết bị mất mạng, thấy vì sao watermark giúp hệ thống quyết định khi nào có thể phát kết quả, và giới hạn của quyết định ấy. Watermark là ước lượng tiến độ theo hợp đồng của một hệ thống xử lý; nó không phải bằng chứng rằng mọi sự kiện cũ đã tới nơi.

Nếu cần ôn thứ tự trong một partition, xem [thứ tự event, partition key và concurrency](/vi/notes/messaging/event-ordering-partition-keys-and-concurrency/). Quy tắc retry và sự kiện lỗi được trình bày trong [retry, poison message và dead-letter](/vi/notes/messaging/retries-poison-messages-and-dead-letter-flows/); cách chạy lại lịch sử nằm trong [replay, backfill và dựng lại projection](/vi/notes/messaging/replay-backfill-and-projection-rebuilds/).

## 1. Bắt đầu từ chiếc điện thoại mất mạng

Một ứng dụng bán vé ghi ba sự kiện trên điện thoại khi mạng bị ngắt:

| Mã | Thời điểm trên thiết bị | Nội dung | Thời điểm máy chủ nhận |
| --- | --- | --- | --- |
| e-41 | 09:12 | Bán vé A: +100 | 11:03 |
| e-42 | 09:27 | Bán vé B: +80 | 11:03 |
| e-43 | 09:18 | Hoàn vé: -40 | 11:04 |

Nếu sắp xếp theo giờ nhận, e-43 đứng sau e-42. Nhưng theo thời điểm được ghi trên thiết bị, thứ tự là e-41, e-43, e-42. Doanh thu của khoảng 9–10 giờ là `100 - 40 + 80 = 140`; phép cộng này tình cờ không phụ thuộc thứ tự, nhưng một phép tính “trạng thái vé sau mỗi thao tác” thì có thể phụ thuộc.

Trước khi chọn thuật toán, cần nói rõ timestamp nào trả lời câu hỏi nghiệp vụ, đồng hồ nào tạo timestamp đó, và liệu nguồn có thể gửi lại dữ liệu cũ hay không.

## 2. Ba thời điểm thường bị gọi chung là “thời gian”

Một record thường có **offset** và **timestamp**, nhưng hai trường này trả lời hai câu hỏi khác nhau. Offset cho consumer biết vị trí đã đọc trong một partition; timestamp giúp diễn đạt sự việc được cho là xảy ra khi nào. Offset giữa hai partition không thể so sánh để xếp thời gian.

| Mốc thời gian | Ai gắn mốc và mốc nói gì? |
| --- | --- |
| **Event time** | Producer gắn thời điểm sự kiện xảy ra theo đồng hồ cục bộ của nó. |
| **Broker ingestion time** | Broker gắn mốc khi nhận record. Tùy cấu hình, timestamp broker có thể giữ event time hoặc dùng lúc broker nhận; sách nói cấu hình giữ event time phổ biến hơn. Nếu event time từ producer không đáng tin và không sửa được, thời điểm broker nhận có thể là phương án thay thế. |
| **Consumer ingestion time** | Consumer tiếp nhận record vào thời điểm nào. Consumer có thể lấy timestamp trong record broker hoặc dùng wall clock hiện tại. |
| **Processing time** | Thời điểm wall clock mà consumer thực sự xử lý event. |

Ta thường gom chúng thành ba ngữ nghĩa: **event time**, **ingestion time** và **processing time**. Nhưng ingestion có ít nhất hai ranh giới đáng kể: broker nhận và consumer nhận. Ví dụ, một event xảy ra lúc 9:12, broker nhận lúc 9:13, consumer đọc lúc 11:03 sau một backlog rồi xử lý lúc 11:05. Nếu gộp các mốc này thành một chữ “thời gian”, khó phân biệt thời điểm nghiệp vụ với độ trễ của pipeline.

Framework cần biết timestamp trước khi chọn thứ tự xử lý. Timestamp extractor có thể đọc key, value hoặc metadata; khi đã gán event-time cho record, framework dùng giá trị đó trong phần xử lý còn lại. Vì vậy, phải ghi rõ mốc nào được trích xuất và nó có ý nghĩa gì trong schema cùng hợp đồng consumer.

Kafka Streams cụ thể hóa bước này bằng `TimestampExtractor`. Extractor mặc định lấy timestamp đã gắn vào record; nó không tự biết timestamp ấy là lúc nghiệp vụ xảy ra. Cấu hình topic `message.timestamp.type` và broker `log.message.timestamp.type` chọn `CreateTime` (mặc định, thời điểm producer tạo record) hay `LogAppendTime` (thời điểm broker ghi record vào log). Nếu cần event time, hãy kiểm tra cấu hình thực tế và đồng hồ của nguồn; extractor tùy chỉnh có thể lấy mốc từ payload, nhưng schema phải quy định đơn vị và cách xử lý giá trị thiếu hoặc sai.

Timestamp đã trích xuất còn đi theo record qua topology. Trong Kafka Streams 4.4, phép biến đổi stateless giữ timestamp đầu vào; aggregate dùng timestamp lớn nhất trong các record góp vào lần cập nhật; stream–stream join dùng mốc lớn hơn của hai phía; stream–table join giữ timestamp của record stream. Output do Processor API tạo định kỳ dùng thời gian nội bộ hiện tại của task, trừ khi ứng dụng gán mốc khác.

| Phép tính trong Kafka Streams 4.4 | Timestamp của output |
| --- | --- |
| Biến đổi stateless theo từng record | Timestamp đầu vào |
| Aggregate | Timestamp lớn nhất trong các record góp vào lần cập nhật |
| Stream–stream join | Timestamp lớn hơn của hai record khớp |
| Stream–table join | Timestamp của record stream |
| Output từ punctuator | Thời gian hiện tại nội bộ của task; Processor API có thể đặt rõ giá trị khác |

Giả sử aggregate nhận event lúc 09:12 và 09:18 nhưng tới 11:03 mới được xử lý sau một backlog. Timestamp của bản cập nhật aggregate vẫn theo event muộn nhất đã góp vào kết quả, chứ không tự đổi thành 11:03. Vì vậy, downstream window có thể xếp output vào một khoảng thời gian cũ. Đây là quy tắc Kafka Streams 4.4; framework khác có thể truyền timestamp theo cách khác.

## 3. Chọn đồng hồ theo câu hỏi cần trả lời


Nếu dashboard hỏi “máy chủ xử lý được bao nhiêu bản ghi trong phút vừa qua?”, processing time có thể phù hợp. Nếu báo cáo hỏi “có bao nhiêu lượt đi qua cổng trong mỗi phút?”, event time thường gần với ý nghĩa hơn, kể cả khi thiết bị tải dữ liệu lên trễ.

Một báo cáo theo event time có thể thay đổi sau lần hiển thị đầu tiên: sự kiện cũ mới đến sẽ sửa bucket cũ. Một biểu đồ theo processing time thì phản ánh lúc hệ thống nhìn thấy dữ liệu, nên hữu ích để vận hành nhưng có thể đặt sự việc sai vào dòng thời gian nghiệp vụ.

Với batch, timestamp nằm trong event giúp xử lý lại dữ liệu theo lúc sự việc xảy ra; nếu cùng input và cùng phép tính được dùng lại, kết quả có thể tái tạo. Processing time lại phụ thuộc vào lúc job chạy. Ví dụ, một backlog có thể được xử lý dồn sau khi service vừa khởi động lại: biểu đồ theo processing time sẽ tưởng request tăng đột biến, dù tốc độ request thật trong event time không đổi. Giống như xem phim *Star Wars* theo ngày phát hành khác với xem theo thứ tự câu chuyện, “thời gian xử lý” và “thời gian sự việc” là hai trục khác nhau.

Đừng chọn timestamp chỉ vì nó có sẵn. Viết rõ ý nghĩa của nó trong schema và hợp đồng của consumer.

Figure 12-8 trong *Designing Data-Intensive Applications* cho thấy một hệ quả cụ thể: khi processor khôi phục và xử lý dồn backlog, số event trên mỗi giây **processing time** có thể nhảy vọt dù tốc độ phát sinh theo **event time** vẫn đều. Nếu câu hỏi là “người dùng gửi bao nhiêu request mỗi giây?”, hãy nhóm theo lúc request xảy ra; processing-time window đang đo công suất xử lý của pipeline, không phải nhịp sự kiện ngoài đời.

## 4. Timestamp là dữ liệu có nguồn gốc và sai số


Timestamp do thiết bị ghi có thể sai vì đồng hồ chạy nhanh hoặc chậm, pin cạn, cấu hình vùng giờ không đúng hay người dùng đổi giờ. Ta cần giữ đủ thông tin để diễn giải nó: thời gian chuẩn hóa, múi giờ hoặc offset khi cần, nguồn tạo timestamp, và đôi khi thời điểm tiếp nhận để so sánh.

Ví dụ, hai thiết bị ghi cùng một sự kiện nhưng một chiếc nhanh hơn 4 phút. Sắp xếp timestamp tuyệt đối có thể đảo thứ tự. Chuyển về UTC loại bỏ cách biểu diễn vùng giờ khác nhau, nhưng không sửa được đồng hồ sai. Đồng bộ NTP cũng chỉ ước lượng độ lệch và độ bất định; nó không biến đồng hồ phân tán thành một thứ tự nhân quả hoàn hảo.

Nếu quyết định nghiệp vụ cần thứ tự nhân quả chính xác, hãy dùng thông tin thứ tự do giao thức hoặc nguồn tạo ra, chẳng hạn sequence number trong phạm vi thiết bị. Wall-clock timestamp một mình không chứng minh sự kiện A xảy ra trước B.

Một cách xử lý khi đồng hồ thiết bị có thể lệch là ghi ba mốc: lúc event xảy ra theo clock thiết bị, lúc thiết bị gửi event theo chính clock đó, và lúc server nhận theo clock server. Hiệu của “server nhận” với “thiết bị gửi” có thể ước lượng độ lệch clock nếu network delay nhỏ so với độ chính xác cần thiết; sau đó mới điều chỉnh thời điểm xảy ra, với giả định offset không đổi đáng kể trong khoảng từ lúc event phát sinh tới lúc gửi. Đây là ước lượng có điều kiện, không phải phép đồng bộ chính xác.

*Building Event-Driven Microservices* cũng nêu các con số để minh họa giới hạn đồng bộ: sách dẫn mức lệch vài mili giây sau 15 phút trong mạng nội bộ, mức 1 ms hoặc thấp hơn trong kịch bản đồng bộ thường xuyên thuận lợi, và khoảng ±100 ms qua Internet công cộng. Đây là ước lượng được sách trích dẫn, không phải bảo đảm cho hệ thống hiện nay. NTP có thể không đồng bộ được vì mất mạng, cấu hình sai, lỗi tạm thời, máy chủ thời gian không phản hồi hoặc ảnh hưởng đa thuê trên máy ảo. Đồng bộ thường xuyên có thể đủ cho nhiều bài toán nghiệp vụ, nhưng sai lệch nhỏ và event đến sai thứ tự vẫn có thể xảy ra.

Ở phần này, sách nêu các máy chủ đồng hồ nguyên tử và vệ tinh theo vùng của nhà cung cấp cloud như nguồn tham chiếu dự phòng, đồng thời ghi nhận NTP kết hợp GPS đang được cải thiện theo hướng sai số dưới mili giây. Đây là bối cảnh tại thời điểm sách xuất bản; khi triển khai, hãy đo độ bất định của đồng hồ thực tế thay vì xem tên nhà cung cấp hay con số trong sách là cam kết.

## 5. Đến sai thứ tự không đồng nghĩa đến muộn

**Out of order** mô tả thứ tự quan sát: một bản ghi có timestamp nhỏ hơn bản ghi đã thấy trước đó xuất hiện sau. Nó có thể đến chỉ vài mili giây sau vì các partition chạy song song.

**Late** mô tả bản ghi xuất hiện sau ngưỡng mà một operator dùng để quyết định kết quả đã đủ tiến triển. Một bản ghi out of order có thể vẫn nằm trong độ trễ được chấp nhận và chưa bị xem là late. Ngược lại, một bản ghi đến muộn vài phút có thể vẫn được nhận nếu cửa sổ còn mở hoặc hệ thống cho phép sửa kết quả.

Vì vậy, “muộn” luôn phụ thuộc vào chính sách và trạng thái xử lý, không chỉ vào khoảng cách giữa event time và processing time.

*Building Event-Driven Microservices* defines an event as out of order when its timestamp is earlier than the timestamps of events ahead of it in the stream. Figure 6-7 shows that a partition can present times 35 then 30, or 50 then 40, while the consumer still processes that partition by offset order. The log has not violated its ordering rule; the timestamp values simply do not increase with each record.

A bounded batch has an endpoint. If the job waits until the input is available, it can reason over the complete set and produce a more deterministic result, at the cost of waiting—traditional nightly jobs may not finish until the next day. An unbounded stream has no such endpoint. The business must decide how much latency to accept in exchange for handling late and out-of-order data. The book’s one-hour grace period for a bank account is an example of a business choice, not a default for all streams.

## 6. Vì sao stream cần một ước lượng tiến độ

Một batch biết tập đầu vào có điểm kết thúc: đọc hết file thì đã tới cuối file. Một stream không có dấu hiệu “đây là event cuối cùng của mọi nguồn”. Nếu operator chờ chắc chắn tuyệt đối, nó có thể phải chờ vô hạn.

Hệ thống vì thế cần một quy tắc để ước lượng mình đã đi đến đâu theo event time. Quy tắc ấy giúp quyết định khi nào phát kết quả cửa sổ, giữ state thêm bao lâu, hoặc chuyển bản ghi đến sau sang nhánh xử lý late data. Watermark là một cách biểu diễn mốc tiến độ như vậy.

## 7. Watermark phát biểu điều gì

*Building Event-Driven Microservices* giới thiệu watermark như một lời tuyên bố với các node downstream rằng mọi event có event time bằng `t` hoặc sớm hơn đã được xử lý. Trong một engine thực tế, watermark thường được dùng như một mốc tiến độ dựa trên dữ liệu quan sát được và cấu hình: operator dự kiến sẽ không còn nhận record cũ hơn mốc đó. Đây không phải dấu đóng do mọi producer cùng ký, và cũng không chứng minh rằng nguồn đã gửi đủ mọi event.

Nếu nguồn vi phạm giả định và gửi một event cũ hơn watermark, event ấy vẫn có thể tới. Engine có thể xử lý ngay, đánh dấu late, cập nhật cửa sổ nếu còn cho phép, đưa sang output phụ hoặc bỏ qua, tùy API và cấu hình.

Watermark giúp hệ thống tiến lên mà không cần đợi sự chắc chắn tuyệt đối. Đổi lại, kết quả sớm hơn có thể cần sửa hoặc bỏ qua dữ liệu đến quá trễ.

## 8. Tạo mốc tiến độ từ những gì đã quan sát

Một chiến lược đơn giản theo dõi timestamp lớn nhất đã thấy, ký hiệu `maxSeen`. Nó tạo mốc ứng viên bằng:

```text
candidate = maxSeen - allowedLateness
```

`allowedLateness` là lượng trễ mà hệ thống sẵn sàng chờ theo chính sách. Nếu đã thấy event lúc 10:20 và cho phép trễ 5 phút, mốc ứng viên là 10:15. Một event lúc 10:17 vẫn có thể đến mà không nằm sau mốc ứng viên.

Với nguồn chia partition, hãy tính `maxSeen` riêng cho từng partition: timestamp lớn nhất đã thấy là dấu tiến độ của partition đó. Không lấy timestamp nhỏ nhất trong cùng partition làm tiến độ; một event cũ vừa tới có thể kéo mốc tụt mãi về quá khứ. Đây là hai phép gộp khác nhau: `MAX` ghi nhận tiến độ trong từng partition, còn `MIN` hoặc `MAX` có thể được chọn khi gộp nhiều partition ở cấp toàn job.

Công thức này chỉ là một chiến lược phổ biến, không phải định nghĩa duy nhất của watermark. Nó dựa vào giả định rằng độ trễ hiếm khi vượt quá 5 phút. Nếu một thiết bị offline 2 giờ, `maxSeen` ở các nguồn khác không thể chứng minh rằng thiết bị ấy đã gửi xong dữ liệu cũ.

## 9. Mốc tiến độ thường cần đi một chiều

Nếu watermark đã được thông báo là 10:15, rồi lùi về 10:10, downstream operator sẽ phải mở lại những vùng mà nó có thể đã đóng hoặc phát kết quả. Nhiều engine vì thế giữ watermark đơn điệu không giảm.

Điều này làm cho mọi quyết định dựa trên mốc trở thành một ranh giới có ý nghĩa: khi mốc tiến lên, hệ thống có thể phát kết quả hoặc dọn state mà nó sẽ không tự thu hồi. Bản ghi cũ vẫn có thể xuất hiện sau đó, nhưng cách xử lý nó tuân theo chính sách late data thay vì yêu cầu toàn pipeline quay ngược thời gian.

Một cách viết rõ ràng cho bước gộp là:

```text
candidateWatermark = maxSeenForPartition - allowedLateness
outputWatermark = max(inputWatermark, candidateWatermark)
```

Ví dụ, với `allowedLateness = 30 phút`, partition vừa thấy event 10:06 thì candidate là 09:36. Khi dữ liệu đến tiếp theo có timestamp lớn nhất 10:07, candidate lên 09:37; nếu input watermark trước đó là 09:36 thì output watermark mới là `max(09:36, 09:37) = 09:37`. Một hàng 09:20 đã nằm sau mốc cũ nên được xem là late trong bảng ví dụ của sách. Quy tắc `max` bảo đảm output không đi lùi, kể cả khi candidate mới thấp hơn mốc đã phát.

Vì sao cần giữ quy tắc này? Nếu watermark đã lên 10:30, job có thể phát kết quả và xóa state cũ. Nếu lần tính lại tiến độ từ các nguồn dùng `MIN` rồi lùi candidate về 09:00, job sẽ phải mở lại vùng đã coi là hoàn tất. Đó là vòng lặp “đóng rồi mở lại” mà sách cảnh báo. Cần phân biệt **candidate watermark được tính từ input** với **output watermark đã phát**: operator thường giữ output watermark đơn điệu bằng cách không cho nó thấp hơn mốc trước đó. Nếu MIN liên tục bị kéo về quá khứ, candidate có thể không tiến; khi ấy state cũ khó được dọn và lượng state cứ tăng. Quy tắc không giảm áp dụng cho mốc đã phát; chi tiết bảo đảm phụ thuộc engine.

## 10. Nhiều partition làm tiến độ khó hơn


Giả sử operator ghép dữ liệu từ ba partition. Một partition đã thấy event đến 10:30, partition thứ hai đến 10:27, còn partition thứ ba mới đến 10:04. Nếu mỗi partition báo tiến độ riêng, mốc an toàn cho phép ghép thường bị chặn bởi partition chậm nhất: `min(10:30, 10:27, 10:04) = 10:04`.

Dùng minimum giữ lại cơ hội nhận dữ liệu cũ từ mọi input đang hoạt động, nhưng một input chậm có thể giữ state và trì hoãn kết quả của cả operator. Dùng maximum tiến nhanh hơn nhưng có thể đóng vùng thời gian trước khi input chậm gửi dữ liệu tương ứng. Engine cụ thể định nghĩa mốc kết hợp và bảo đảm của nó; không nên tự suy ra một công thức cho mọi sản phẩm.

Đừng nhầm lựa chọn này với phép tính ở mục trước. Trước hết, mỗi partition tự báo tiến độ bằng `MAX(event time đã thấy)`. Sau đó, khi tổng hợp nhiều partition hoặc nhiều nguồn, job có thể dùng `MIN` để đợi input chậm nhất, hoặc `MAX` để theo input nhanh nhất. Với nhiều nguồn, có thể chọn chiến lược riêng ở từng cấp: chẳng hạn lấy `MAX` giữa các partition của một nguồn rồi lấy `MIN` giữa các nguồn. Hình 3-4 trong sách minh họa chính việc trộn hai cấp đó; lựa chọn nhanh hơn giảm thời gian chờ nhưng có thể làm mất cơ hội ghép với dữ liệu đến từ nguồn chậm.

MAX ở cấp nhiều nguồn có thể quá vội nếu độ lệch lớn. Sách xét năm nguồn, trong đó bốn nguồn gặp sự cố mạng và giao dữ liệu trễ hơn nguồn còn lại 40 phút. Nguồn khỏe làm watermark nhảy lên trước; record từ bốn nguồn chậm khi tới nơi đã nằm sau mốc và có thể bị bỏ. Không có một phép gộp giải quyết mọi độ lệch. Cần theo dõi lượng late event và có cách tích hợp lại khi một nguồn tụt xa; phần [xử lý record lỗi và dữ liệu muộn](/vi/notes/messaging/data-errors-duplicates-late-records-and-filtering/) giải thích đường sửa đó.

Một nguồn có thể phát watermark/control marker mang ý nghĩa “từ đây sẽ không còn event nào có timestamp nhỏ hơn t”. Khi có nhiều producer, consumer phải theo dõi mốc riêng của từng producer; thêm hoặc gỡ producer làm việc kết hợp các mốc khó hơn. Mốc do một producer phát không chứng minh các producer khác đã đi qua cùng thời điểm.

Figure 6-4 trong *Building Event-Driven Microservices*, tiếp nối sang p.115, cho thấy vì sao operator nhiều input phải theo dõi từng nhánh. Hai consumer instance đọc partition riêng, còn `groupByKey` đưa event cùng key qua một bước shuffle tới aggregate tương ứng. Source function phát watermark cho partition đã đọc; node phía sau cập nhật event time rồi phát watermark tiếp. Node có nhiều input giữ event time bằng mốc nhỏ nhất trong các input nó theo dõi. Khi watermark từ `groupByKey-1` tăng từ 13 lên 15, hai aggregate node trong ví dụ cũng tiến event time từ 13 lên 15.

Watermark không chọn record kế tiếp cho scheduler. Nó chỉ báo cho node rằng event có timestamp sớm hơn watermark cần được xem là late. Trong ví dụ sách, shuffle của `groupByKey + aggregate` đi qua giao tiếp nội bộ giữa task trong processing cluster, không phát lại các record đó thành message qua broker. Sách dùng Spark, Flink và Beam làm ví dụ cho kiểu framework cần tài nguyên cluster và điều phối giữa task; cách triển khai thực tế vẫn phụ thuộc framework cùng phiên bản.

## 11. Input rảnh và watermark alignment

Một input có thể tạm thời không có bản ghi vì hết dữ liệu, mất kết nối hoặc ít hoạt động. Nếu engine vẫn xem nó là input đang chạy nhưng không có tiến độ mới, mốc minimum có thể đứng yên mãi. Một số hệ thống cho phép đánh dấu input là idle sau một khoảng không hoạt động; các input còn lại khi ấy có thể tiếp tục đẩy tiến độ.

Đánh dấu idle là một đánh đổi. Nếu input chỉ chậm rồi hoạt động lại với event cũ, dữ liệu đó có thể đến sau watermark mới và trở thành late. Hệ thống đã chọn khả năng tiến lên thay vì chờ vô thời hạn.

Watermark alignment giải quyết một vấn đề khác: nếu một input chạy nhanh hơn nhiều, nó có thể buộc operator đệm lượng dữ liệu lớn để chờ input chậm. Một số engine có thể làm chậm nguồn nhanh để giữ tiến độ các nguồn gần nhau. Điều này giảm áp lực buffer nhưng tăng độ trễ và chỉ áp dụng trong phạm vi connector, source và cấu hình được hỗ trợ.

## 12. Clock skew, offline và backlog tạo ra các loại trễ khác nhau


Một event có thể bị trễ vì thiết bị mất mạng, producer retry, backlog ở broker, consumer thiếu tài nguyên, partition lệch tải hoặc đồng hồ nguồn chạy sai. Những nguyên nhân này không có cùng cách sửa.

Tăng `allowedLateness` có thể hấp thụ một phần biến động thông thường, nhưng đồng thời giữ state lâu hơn và làm kết quả cuối chậm hơn. Nó không chữa được đồng hồ sai có hệ thống. Nếu timestamp nguồn lệch 30 phút, mốc watermark dựa trên dữ liệu quan sát có thể hiểu nhầm mọi event mới là dữ liệu cũ.

Đo riêng độ trễ nhận và độ lệch timestamp giúp phân biệt “đường ống chậm” với “timestamp không đáng tin”.

Khi điện thoại offline, timestamp của lần tương tác theo clock thiết bị gần với thời điểm nghiệp vụ nhưng có thể sai; timestamp server nhận đáng tin hơn về lúc dữ liệu vào hệ thống nhưng không nói chính xác người dùng tương tác khi nào. Giữ cả thời điểm xảy ra, thời điểm gửi và thời điểm nhận giúp phân biệt clock skew với thời gian event nằm trong buffer. Phần batch cũng chịu cùng vấn đề timestamp; stream chỉ làm độ trễ và thứ tự đến muộn dễ quan sát hơn.

Chương 6 liệt kê các nguồn cụ thể của thứ tự sai: dữ liệu nguồn vốn đã không theo timestamp, nhiều producer ghi vào nhiều partition, và repartition một stream. Trong ví dụ user ID, hai instance có stream time độc lập; một instance hơi đi trước cũng có thể khiến event thời điểm 90 hoặc 95 tới sau timestamp lớn hơn trên output. Partition lệch kích thước, tốc độ xử lý không đều và backlog làm tình trạng này nặng thêm. Một producer chạy một luồng thường giữ thứ tự nó tự phát, trừ khi chính input đã sai thứ tự. Khi stream time đã tiến qua timestamp lớn hơn, nhiều event bị đảo sau đó có thể bị xem là late; mức ảnh hưởng còn tùy policy của operator.

## 13. Watermark không chứng minh dữ liệu đã đầy đủ

Watermark `10:15` không chứng minh rằng mọi event có thời điểm trước 10:15 đã tồn tại và đã được xử lý. Nó chỉ nói rằng theo chiến lược hiện tại, operator có thể tiến tới mốc đó. Producer chưa gửi, thiết bị offline lâu hoặc log bị cắt có thể khiến một event cũ không bao giờ xuất hiện.

Đây là ranh giới giữa **tiến độ xử lý** và **tính đầy đủ nghiệp vụ**. Muốn biết nguồn đã hoàn tất một ngày kế toán, ta cần thêm hợp đồng nguồn, dấu hoàn tất, đối soát hoặc quy trình đóng sổ. Watermark một mình không thể thay thế chúng.

## 14. Cửa sổ sử dụng mốc để quyết định khi nào phát kết quả

Giả sử ta tính tổng giao dịch theo cửa sổ 9:00–10:00. Một chiến lược dựa trên event time có thể chờ watermark đi qua 10:00 rồi phát kết quả cho cửa sổ. Khi đó, event 09:59 đến trước mốc vẫn có thể được tính vào tổng.

Ranh giới chính xác phụ thuộc cách định nghĩa cửa sổ: cửa sổ thường được mô hình hóa dạng `[09:00, 10:00)`, nghĩa là chứa 09:00 nhưng không chứa đúng 10:00. Cũng cần phân biệt thời điểm cửa sổ kết thúc với thời điểm hệ thống phát kết quả: watermark có thể khiến output xuất hiện muộn hơn giờ kết thúc.

Ví dụ ở Table 3-2 dùng cửa sổ 10 phút và watermark cho phép trễ một giờ. Các mốc dưới đây minh họa vì sao dữ liệu có thể nằm trong state một lúc rồi mới phát:

| Event time vừa nhận | Watermark sau bước này | Cửa sổ còn đệm | Cửa sổ vừa phát |
| --- | --- | --- | --- |
| 03:15 | 02:15 | 03:10–03:20 | — |
| 03:00 | 02:15 | 03:00–03:10, 03:10–03:20 | — |
| 01:50 | 02:15 | Không đổi; event bị xem là quá muộn | — |
| 03:11 | 02:15 | 03:00–03:10, 03:10–03:20 | — |
| 04:31 | 03:31 | 04:30–04:40 | 03:00–03:10, 03:10–03:20 |

Khi event 04:31 đẩy watermark lên 03:31, hai cửa sổ quanh 03:00 mới đủ điều kiện phát. Ghi chú của sách đơn giản hóa ranh giới để dễ theo dõi; Spark có thể làm tròn watermark theo cuối cửa sổ. Trong ứng dụng thật, thời điểm phát còn phụ thuộc output mode và quy tắc window của query.

`withWatermark` không phải cam kết “quá mốc là chắc chắn bị bỏ”. Tài liệu Spark 4.3.0 bảo đảm record nằm trong ngưỡng trễ đã đặt sẽ không bị watermark loại; record trễ hơn ngưỡng có thể được xử lý hoặc bị bỏ. Với window aggregation, Append mode đợi đến khi window được chốt mới ghi kết quả, còn Update mode có thể ghi các thay đổi trong lúc state còn sống. Vì vậy, Table 3-2 là trace của cấu hình trong sách; khi đọc log thật cần tính cả delay threshold, output mode và sink.

## 15. Sự kiện đến sau mốc cần một chính sách tường minh


Khi event 09:18 đến sau watermark 10:00, hệ thống có thể:

- bỏ qua nó để giữ output đã phát ổn định;
- sửa kết quả cũ nếu state và hợp đồng sink cho phép cập nhật;
- phát nó sang output phụ để đối soát hoặc xử lý riêng;
- giữ cửa sổ thêm một khoảng lateness rồi mới chốt;
- yêu cầu backfill nếu ảnh hưởng đủ lớn.

Không có một lựa chọn miễn phí. Chốt sớm cho độ trễ thấp nhưng bỏ sót hoặc sửa kết quả; giữ lâu tăng state và trì hoãn kết quả cuối. Nếu sink chỉ cho phép append, “sửa kết quả” có thể phải là một bản điều chỉnh mới thay vì ghi đè.

Hãy phân biệt **phát hiện late** với **lưu lại late**. Một engine có thể biết event nằm sau watermark và bỏ qua nó mà không cung cấp nơi chứa để xử lý lại. Trong phần sách này, Spark được mô tả là có thể phát hiện và bỏ qua event cũ, còn Flink linh hoạt hơn khi cần capture; đây là so sánh theo API ở thời điểm sách viết, không phải kết luận vĩnh viễn về mọi phiên bản. Với Flink 2.3 DataStream API, có thể cấu hình allowed lateness để cửa sổ nhận late firing trong khoảng đó, rồi gửi event muộn hơn sang side output; cửa sổ giữ state đến khi hết thời hạn. Chọn một lối đi rõ ràng: bỏ có đo đếm, cập nhật kết quả, side output để đối soát, hoặc backfill.

Ví dụ Flink trong sách tách việc phân loại thành các bước: timestamp assigner lấy event time; `ProcessFunction` đọc watermark hiện tại từ timer service; record đã nằm sau mốc được đánh dấu là muộn và phát qua `side output`, còn record khác đi qua output chính. Hai nhánh có thể nối tới sink riêng. Có thể hình dung phần quyết định như sau:

```text
watermark = ctx.timerService().currentWatermark()
if watermark > event.eventTime:
    emit(lateSideOutput, markLate(event))
else:
    emit(mainOutput, event)
```

Đây là pseudocode mô tả nhánh phân loại trong ví dụ, không phải đoạn chương trình hoàn chỉnh. `WatermarkStrategy.forBoundedOutOfOrderness(5 seconds)` ở ví dụ kế tiếp tạo watermark với giả định cho phép đảo thứ tự tối đa năm giây; nó **không** phải thời gian giữ window sau lần phát đầu. Cũng cần tách mẫu `ProcessFunction` này khỏi cấu hình window `allowedLateness`: cấu hình window giữ state để nhận late firing đến hạn cleanup, còn side output dùng để thu record mà window không còn nhận. Trong cả hai trường hợp, lưu bền, retry an toàn và backfill vẫn là trách nhiệm riêng của pipeline.

Với event “straggler” xuất hiện sau khi window đã được công bố, có hai lựa chọn cơ bản. Có thể bỏ event, đếm số lượng bị bỏ và cảnh báo khi tỷ lệ vượt ngưỡng; hoặc tính lại giá trị, phát correction và nếu cần retract kết quả trước đó. Lựa chọn thứ hai đòi hỏi state còn đủ để sửa và sink/consumer hiểu rằng output mới thay thế hoặc điều chỉnh output cũ. Chờ một khoảng im lặng giúp quyết định thực dụng hơn, nhưng không chứng minh rằng event cũ sẽ không bao giờ tới.

## 16. Giới hạn lateness và thời gian giữ state là hai quyết định liên quan

Một hệ thống có thể cho phép late event trong một khoảng sau khi cửa sổ kết thúc, rồi dọn state. Khoảng đó quyết định thời gian sửa kết quả và chi phí bộ nhớ. Cửa sổ nhiều key, lưu lượng lớn hoặc lateness dài có thể làm state phình đáng kể.

Nếu state đã bị xóa, event cũ có thể không còn đủ ngữ cảnh để cập nhật bucket chính xác. Lúc ấy cần output điều chỉnh, kho lịch sử để dựng lại, hoặc chấp nhận bỏ event theo hợp đồng. Thời gian giữ state phải đi cùng với chính sách khôi phục, không nên chọn chỉ theo giới hạn RAM.

Trong ví dụ sách bắt đầu ở trang 133, watermark được dùng làm điều kiện để stateful job thôi tích lũy trạng thái. Phần này nối trực tiếp tiến độ event-time với vòng đời state: nếu mốc không tiến, state có thể tiếp tục tăng; nếu mốc tiến quá sớm, event đến trễ có thể mất cơ hội sửa kết quả. Cần đọc tiếp phần triển khai kế tiếp trước khi suy ra chi tiết cơ chế của job.

## 17. Backfill tĩnh: nhìn lại một khoảng cố định

Sau khi capture được late event, pipeline vẫn cần đọc lại dữ liệu lịch sử để sửa partition bị ảnh hưởng. **Static lookback** làm việc đó bằng một khoảng nhìn lại có độ dài cố định cho mỗi lần chạy. Nếu job chạy cho ngày D và lookback là L ngày, job xử lý partition hiện tại cùng các partition event-time nằm trong khoảng cố định trước D. Lần chạy sau dịch khoảng này theo lịch; nó không tự kéo dài chỉ vì dữ liệu rất cũ vừa đến.

Ví dụ trong sách dùng job hằng ngày. Một luồng chỉ xử lý partition của ngày hiện tại nên bỏ qua late data dù bản ghi vẫn nằm trong thời hạn 15 ngày mà hệ thống cho phép tích hợp. Khi đặt lookback 14 ngày cho lần chạy ngày 2024-12-31, job đọc lại các partition 2024-12-17 đến 2024-12-30 cùng partition hiện tại. Một bản ghi của ngày 2024-12-15 nằm ngoài khoảng và bị bỏ qua. Hai con số trong ví dụ không có nghĩa 14 ngày lookback luôn tương đương với chính sách chấp nhận trễ 15 ngày: phải tính rõ partition đầu và cuối mà truy vấn thật sự đọc.

Lookback giới hạn phần lịch sử được tính lại; nó không chứng minh dữ liệu trong khoảng đó đã đầy đủ. Nếu nguồn vẫn có thể gửi event cũ hơn, cần một đường sửa rộng hơn như backfill có chủ đích hoặc đối soát với nguồn lưu bền. Ngược lại, đặt khoảng quá rộng khiến mỗi lần chạy đọc lại nhiều partition ngay cả khi chúng không đổi.

Partition theo processing time có thể làm luồng đầu đơn giản hơn, nhưng không làm late data biến mất. Sách cho ví dụ partition processing-time lúc 09:00 chứa 80% event time 09:00, 10% event time 08:00 và 10% event time 07:00. Một consumer phía sau cần partition theo event time sẽ nhận dữ liệu của 07:00 và 08:00 muộn. Vấn đề chỉ chuyển xuống consumer đó. Nếu thời điểm nghiệp vụ quan trọng, cần giữ event-time và hợp đồng sửa dữ liệu nhất quán qua các tầng, thay vì dựa vào processing-time partition để che độ trễ.

Lookback tĩnh phù hợp khi độ trễ có một giới hạn vận hành rõ, dữ liệu cũ còn truy vấn được, và chi phí đọc lại một khoảng cố định có thể chấp nhận. Hãy định nghĩa chính xác độ dài, mốc thời gian, cách thay thế hoặc hợp nhất output, và cách xử lý dữ liệu đến sau giới hạn. Phần [late-data và backfill](/vi/notes/messaging/data-errors-duplicates-late-records-and-filtering/) trình bày cách đặt bước tích hợp trong pipeline và lên kế hoạch chạy lại.

## 18. Backfill động: theo dõi tiến độ đã tích hợp

Lookback cố định đọc lại cùng một khoảng mỗi lần chạy, kể cả khi không có partition cũ nào thay đổi. Backfill động thay câu hỏi “lùi lại bao lâu?” bằng “partition nào đã thay đổi kể từ lần xử lý thành công gần nhất?”. Cách này hữu ích khi độ trễ không có một giới hạn cố định, nhưng cần lưu tiến độ theo từng partition.

Một state table tối thiểu có thể giữ thời điểm xử lý gần nhất và thời điểm dữ liệu trong partition được cập nhật gần nhất:

| Partition | Đã xử lý đến | Cập nhật gần nhất | Có cần backfill? |
| --- | --- | --- | --- |
| 2024-12-17 | 2024-12-17 10:20 | 2024-12-17 03:00 | Không |
| 2024-12-18 | 2024-12-18 09:55 | 2024-12-20 10:12 | Có |

Điều kiện chọn thường là `last_update_time > last_processed_time`. Trong ví dụ, dữ liệu của partition ngày 18 được cập nhật sau lần xử lý lúc 09:55 nên ngày đó trở thành ứng viên; partition ngày 17 không có cập nhật mới sau lần xử lý. Đây là so sánh giữa hai mốc của cùng partition, không phải so sánh event time với thời điểm chạy job.

Mốc “cập nhật gần nhất” phải đến từ tín hiệu đáng tin của storage hoặc do pipeline ghi lại. Nó cho biết storage nhận thấy thay đổi, không tự nói event xảy ra lúc nào. Với hệ thống chỉ cung cấp metadata thô, hãy kiểm tra metadata có phản ánh thao tác xóa, ghi đè và cập nhật qua mọi đường ghi hay không. Nếu không có partition theo thời gian hoặc khái niệm thời gian để so sánh, ta không có ranh giới đủ nghĩa để nhận diện late data theo pattern này.

Sau khi tìm partition thay đổi, workflow phải tính lại output rồi chỉ tiến `last_processed_time` sau khi kết quả đã ghi thành công. Một câu query tìm partition chỉ tạo ra danh sách công việc; nó không giữ quyền sở hữu partition. Hai lần chạy đồng thời có thể cùng nhìn thấy một hàng và cùng backfill. Vì vậy, cần phối hợp việc claim/lease, ghi output và cập nhật state; output cũng nên chịu được retry. Pipeline stateful còn có thể phải tính lại các partition sau đó vì event cũ làm đổi state mà chúng phụ thuộc.

Backfill động làm rõ partition nào cần sửa và tránh quét một cửa sổ rỗng, nhưng không xóa chi phí tính lại, yêu cầu đồng bộ hay giới hạn của dữ liệu lịch sử. [Bài về late record và backfill](/vi/notes/messaging/data-errors-duplicates-late-records-and-filtering/) trình bày thêm thứ tự pipeline, bảng tiến độ, metadata theo partition và cách tạo task backfill.

Danh sách partition bẩn chỉ xác định **ứng viên**; nhiều execution vẫn có thể cùng nhìn thấy một ứng viên. Pipeline cần claim trước khi tạo task, chỉ tiến mốc đã xử lý sau khi ghi output thành công, rồi mở lại partition để nhận cập nhật mới. Nếu luồng phụ thuộc state qua nhiều partition, sửa một partition cũ có thể buộc chạy lại cả phần sau: ví dụ trong sách phải dựng lại từ `2024-09-21` đến lần chạy thành công gần nhất `2024-10-20`. [Bài về late record và backfill](/vi/notes/messaging/data-errors-duplicates-late-records-and-filtering/) giải thích cờ claim, task-level `depends_on_past`, cách dùng version của Delta và giới hạn vận hành chi tiết hơn.
## 19. Mỗi engine có mô hình tiến độ riêng

Trong Flink, watermark là tín hiệu event-time để operator suy luận tiến độ; các input phát watermark riêng, còn operator nhiều input kết hợp chúng theo semantics của engine. Watermark thông báo một mốc xử lý, không chọn record tiếp theo cho scheduler. Như phần trước đã giải thích, event có timestamp nằm sau mốc có thể bị xem là late.

*Building Event-Driven Microservices* trình bày cách Kafka Streams giữ **stream time** riêng. Consumer nhận record từ các partition được gán, giữ chúng trong buffer và chọn record tiếp theo theo scheduler. Stream time là timestamp lớn nhất trong các event đã xử lý; nó chỉ tăng khi một event có timestamp lớn hơn đi qua topology và không bao giờ lùi. Figure 6-5 bắt đầu ở stream time 20: consumer chọn event thời điểm 30 từ buffer kế tiếp, xử lý nó rồi nâng stream time lên 30. Event đến sau có timestamp thấp hơn tiến độ hiện tại có thể bị operator xem là late; chính sách xử lý thuộc từng operator.

Trong mô hình được sách mô tả, một event đi hết topology trước khi consumer bắt đầu event tiếp theo. Khi có repartition, topology bị chia thành các subtopology; mỗi subtopology xử lý depth-first và giữ stream time riêng. Các subtopology độc lập có thể chạy song song, còn event trong cùng subtopology không được xử lý đồng thời theo cách mô tả đó. Đây là semantics của Kafka Streams, không phải luật chung cho mọi streaming engine.

Kafka Streams thực hiện repartition bằng cách ghi event vào internal event stream qua broker rồi đọc lại theo partition mới. Nó có chức năng shuffle tương tự giao tiếp nội bộ trong processing cluster, nhưng dùng broker thay cho một cluster tính toán riêng. Figure 6-6 gom key A/B vào partition P1 và X/Z vào P0; thao tác repartition giữ timestamp của event. Gán lại wall-clock time sẽ phá thông tin thời gian ban đầu. Sách cũng nhắc Samza có standalone mode sử dụng watermark thay cho stream time.

Trong Flink 2.3 DataStream windows, allowedLateness mặc định là 0; giá trị lớn hơn có thể cho phép late firing trước khi state bị dọn, còn side output là lựa chọn để giữ event sau hạn. Đây là semantics của DataStream windows, không khái quát sang mọi API Flink.

Spark Structured Streaming 4.3.0 cũng có policy cho watermark nhiều input: mặc định watermark toàn query đi theo input chậm nhất (min); spark.sql.streaming.multipleWatermarkPolicy=max theo input nhanh nhất nhưng có thể loại nhiều dữ liệu từ input chậm. Đây là phép gộp progress nhiều input, khác với MAX event time quan sát được trong từng partition.

Sách nêu Spark, Flink, Samza và Beam như các hệ thống có xử lý watermark, đồng thời giới thiệu *Streaming Systems*, chương 2–3, để đọc sâu hơn. Các hệ thống này không tạo watermark hoặc phối hợp progress theo cùng một cách. Hãy kiểm tra tài liệu đúng phiên bản cho timestamp extractor, cách gộp progress, input idle, event đến muộn, recovery và sink.

## 20. Lần theo giao dịch của thiết bị mất mạng

Giả sử cửa sổ cần tính là `[09:00, 10:00)`, watermark ban đầu là 09:00 và chính sách cho phép trễ 10 phút. Khi dữ liệu đến lúc 11:03, hệ thống thấy event 09:12 và 09:27; event 09:18 đến lúc 11:04. Vì mốc đã qua 10:00, cả ba có thể được phân loại là late theo trạng thái hiện tại, dù chúng được tạo trong cửa sổ cần báo cáo.

Nếu hợp đồng cho phép sửa hoặc output phụ, phép tính vẫn có thể cập nhật bucket thành `100 - 40 + 80 = 140`. Nếu hệ thống đã chốt output và bỏ late event, bucket có thể thiếu giao dịch. Nếu thiết bị tiếp tục offline lâu hơn giới hạn giữ lịch sử, cần backfill hoặc đối soát từ nguồn bền vững.

Figures 6-13–6-15 trong chương 6 cho thấy cùng một vấn đề khi producer mất kết nối với broker. Khi đường truyền bình thường, hai stream A và B lần lượt đưa các event có thời điểm 10/50 và 5/35 tới consumer; tiến độ chung đạt 50. Sau đó producer của B tạo event tại 60 và 65 nhưng chưa gửi được, còn A vẫn tiếp tục tới 75. Consumer không nhìn thấy các event đang nằm phía producer nên có thể đẩy tiến độ lên 75. Khi kết nối trở lại, B gửi 60 rồi 65 theo đúng thứ tự thời gian của chính nó; với luồng live, cả hai đã nằm sau tiến độ mà consumer vượt qua và cần được xử lý như event muộn. Replay từ lịch sử có thể đọc chúng theo thứ tự event time ban đầu, nên không gặp cùng tình huống late của lần xử lý trực tiếp. Chờ một khoảng cố định chỉ giúp nếu outage kết thúc trong khoảng đó; chờ lâu hơn làm tăng độ trễ, còn outage dài hơn vẫn cần policy late-event hoặc đường replay. Nếu producer cuối cùng không thể publish và không còn bản event bền vững để thử lại, event đó đã thất lạc chứ không chỉ đến muộn; cần cơ chế ở nguồn để phát hiện và đối soát phần chưa gửi.

## 21. Thay đổi một điều kiện để kiểm tra hiểu biết

Giữ nguyên ba giao dịch nhưng giả sử đồng hồ điện thoại nhanh 20 phút. Nó ghi event 09:32, 09:47 và 09:38 dù các giao dịch thật sự xảy ra lúc 09:12, 09:27 và 09:18. Watermark dựa trên timestamp nhìn thấy có thể cho rằng nguồn đã tiến xa hơn thực tế.

Tăng lateness từ 10 lên 30 phút chỉ có thể giúp nếu độ lệch thực tế nằm trong giới hạn và nguồn không vượt thêm điều kiện đã giả định. Cách sửa gốc là xác định chất lượng timestamp, hiệu chỉnh hoặc giữ metadata sai số, và dùng quy trình nghiệp vụ để xử lý bản ghi không đáng tin. Một tham số trễ không thể biến timestamp sai thành timestamp đúng.

## 22. Trả lời câu hỏi chuyển giao

**Nếu watermark đã đi qua 10:00, điều đó có chứng minh mọi event trước 10:00 đã tới không?** Không. Watermark là ước lượng hoặc hợp đồng tiến độ của operator dựa trên chiến lược nguồn và cấu hình. Event cũ vẫn có thể tới sau đó; event chưa bao giờ được gửi thì watermark không thể phát hiện. Muốn chứng minh dữ liệu nghiệp vụ đã đầy đủ, cần hợp đồng hoàn tất nguồn hoặc đối soát độc lập.

Khi thiết kế pipeline, hãy hỏi: timestamp đến từ đâu, nguồn nào có thể đứng yên, watermark kết hợp ra sao, state được giữ bao lâu, late event sửa ở đâu và có cách dựng lại kết quả không?

## 23. Tự kiểm tra

Một biểu đồ xử lý cho thấy số event mỗi phút tăng mạnh từ 11:00 đến 11:05. Sau đó hệ thống nhận một lô event có timestamp 09:00–09:30 từ thiết bị vừa kết nối lại. Biểu đồ processing time và báo cáo event time có nên thay đổi giống nhau không?

**Gợi ý trả lời:** Biểu đồ processing time phản ánh lúc hệ thống xử lý lô, nên phần 11:00–11:05 có thể tăng. Báo cáo event time cần cập nhật các bucket 09:00–09:30 nếu chính sách late data còn cho phép. Nếu cửa sổ đã chốt, cần output điều chỉnh, nhánh late-data hoặc backfill. Hai biểu đồ đo những thời điểm khác nhau.

## 24. Tóm lại: watermark giúp tiến lên, không hứa rằng lịch sử đã khép lại

Event time trả lời lúc sự kiện có ý nghĩa; ingestion và processing time cho biết hệ thống nhận và xử lý nó khi nào. Out-of-order mô tả thứ tự quan sát, còn late phụ thuộc vào mốc và chính sách của operator.

Watermark giúp stream quyết định khi nào có thể phát kết quả event-time mà không phải chờ vô hạn. Nó dựa trên giả định về tiến độ, nhiều input và input idle; event cũ vẫn có thể đến sau mốc. Vì thế, thiết kế phải nói rõ độ lệch đồng hồ, giới hạn lateness, vòng đời state, cách sửa output và đường backfill.

## Nguồn và phạm vi

- *Building Event-Driven Microservices*, chương 6, “Deterministic Stream Processing”, PDF pp.107–127: thời gian event và processing, timestamp, tiến độ stream, watermark, out-of-order, late data và hành vi khi input ngắt kết nối; Figures 6-13–6-15 minh họa producer buffer event khi broker mất kết nối, consumer khác vẫn tiến lên, rồi các event cũ đến sau khi reconnect.
- *Data Engineering Design Patterns*, chương 3, PDF tr. 102–184: event lỗi và dead-letter, deduplication, phát hiện dữ liệu muộn, chiến lược tích hợp tĩnh và động, state cùng đồng bộ tác vụ. Dead-letter, dedup và checkpoint chi tiết được dẫn sang các bài chuyên biệt.
- *Designing Data-Intensive Applications*, 2nd edition, chương 12, “Stream Processing”, phần “Reasoning About Time”, PDF tr. 542–548: thời gian trong stream, timestamp, đồng hồ và giới hạn khi suy luận từ thời gian. Bài này tập trung vào event-time progress; join, checkpoint và topology được bàn ở các bài khác.
- Apache Flink 2.3, [Time](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/concepts/time/) và [Generating Watermarks](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/event-time/generating_watermarks/): semantics watermark, tiến độ input, idle input và alignment trong phạm vi Flink.
- Apache Flink 2.3, [Windows](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/windows/): allowed lateness, late firing, thời điểm dọn state và side output cho event đến quá muộn trong DataStream API.
- Apache Flink 2.3, [Process Function](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/process_function/): đọc watermark hiện tại qua timer service, đặt timer và phát dữ liệu qua side output trong DataStream API.
- Apache Flink 2.3, [Side Outputs](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/side_output/): khai báo, phát và đọc nhánh phụ từ DataStream operator.
- Apache Spark Structured Streaming 4.3.0, [Programming Guide](https://spark.apache.org/docs/4.3.0/streaming/apis-on-dataframes-and-datasets.html): watermark nhiều input, chính sách `min`/`max`, late rows và state của windowed operation.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.604–607: event time, log-append time, processing time, `TimestampExtractor` và cách Kafka Streams truyền timestamp sang output. R0604 kiểm tra trực tiếp mốc thời gian, hộp lưu ý time zone và quy tắc timestamp ở các trang này.
- Apache Kafka Streams 4.4, [Core Concepts](https://kafka.apache.org/44/streams/core-concepts/), [Streams configuration](https://kafka.apache.org/44/streams/developer-guide/config-streams/), [Topic Configs](https://kafka.apache.org/44/configuration/topic-configs/) và [ProcessorContext](https://kafka.apache.org/44/javadoc/org/apache/kafka/streams/processor/ProcessorContext.html): extractor mặc định, lựa chọn `CreateTime`/`LogAppendTime`, stream time theo record và timestamp của output. Đây là semantics theo version; không đồng nhất với watermark của Flink.
- RFC 5905, [Network Time Protocol Version 4](https://www.rfc-editor.org/rfc/rfc5905.html): đồng bộ đồng hồ mạng ước lượng offset và độ bất định; wall clock không tự tạo ra thứ tự nhân quả.
- Các con số thời gian và giao dịch trong ví dụ là giả định giảng giải, không phải cam kết của một engine hoặc chính sách kế toán.

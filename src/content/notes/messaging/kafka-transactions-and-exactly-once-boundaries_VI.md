---
title: "Transaction Kafka và phạm vi exactly-once"
category: "Messaging"
tags: ["kafka", "transactions", "exactly-once", "producer", "consumer", "offset"]
description: "Theo dấu một luồng consume–process–produce qua crash, transaction, offset và consumer isolation để biết Kafka bảo đảm exactly-once ở đâu và những ranh giới nào vẫn thuộc ứng dụng."
updated: 2026-11-12
translationKey: "messaging/kafka-transactions-and-exactly-once-boundaries"
draft: false
---

Một consumer đọc một payment event, tính kết quả rồi ghi sang topic khác. Có hai thao tác cần đi cùng nhau: **kết quả phải xuất hiện** và **offset đầu vào phải tiến lên**. Nếu kết quả đã được ghi nhưng offset chưa commit, lần chạy sau có thể xử lý lại. Nếu offset tiến trước còn kết quả chưa ghi, dữ liệu có thể bị bỏ qua.

Kafka transaction được tạo để gom những thay đổi nằm trong Kafka vào một kết quả nguyên tử. Nhưng chữ “exactly-once” chỉ có nghĩa khi ta nói rõ record nào, tác dụng nào, nơi lưu nào và consumer nào đang đọc. Transaction Kafka có thể gắn việc ghi output với offset input; nó không tự hoàn tác một lần trừ tiền, một cập nhật PostgreSQL hay một email đã gửi.

## 1. Exactly-once phải chỉ rõ tác dụng được bảo vệ

“Record được ghi đúng một lần” và “nghiệp vụ được thực hiện đúng một lần” không phải cùng một lời hứa. Producer idempotence có thể loại bản ghi trùng do retry nội bộ của một producer session. Transaction có thể gom output Kafka và offset Kafka vào một kết quả commit hoặc abort. Nhưng một lần gọi HTTP hay một cập nhật database vẫn ở ngoài giao dịch Kafka.

Trước khi dùng từ exactly-once, hãy trả lời bốn câu hỏi:

1. Đối tượng nào có thể bị lặp: một lần gửi, một input record, hay một tác dụng nghiệp vụ?
2. Trạng thái nào phải thay đổi cùng nhau: output topic và input offset, hay cả database?
3. Consumer đọc ở isolation level nào?
4. Điều gì xảy ra nếu server đã làm việc nhưng client hết thời gian chờ trước khi nhận phản hồi?

Câu trả lời của Kafka hẹp hơn một số khẩu hiệu quảng bá. Phạm vi đúng giúp ta dùng transaction ở nơi nó giải quyết được vấn đề và thiết kế riêng cho phần còn lại.

## 2. Exactly-once ghép hai cơ chế khác nhau

Trong Kafka, idempotent producer và transaction liên quan với nhau nhưng giải quyết hai lớp khác nhau.

Idempotence nhận diện lần retry của cùng một lần gửi trong producer session. Broker dùng producer ID, epoch, partition và sequence để phát hiện batch đã nhận trước đó. Nhờ vậy, acknowledgement bị mất rồi client retry không nhất thiết tạo thêm một bản ghi.

Transaction gom nhiều bản ghi có thể nằm ở nhiều partition/topic, cùng offset của consumer group, thành một lần commit hoặc abort. Muốn consumer không nhìn thấy phần bị abort, consumer đó cũng phải dùng <code>read_committed</code>.

| Cơ chế | Giải quyết | Không tự giải quyết |
|---|---|---|
| Producer idempotence | Duplicate do Kafka client retry cùng send | Hai lần send độc lập, hai producer, hay side effect ở ứng dụng |
| Kafka transaction | Nhóm output Kafka và offset Kafka vào cùng kết quả | Transaction của PostgreSQL, API bên ngoài, file hoặc email |
| Consumer <code>read_committed</code> | Ẩn record thuộc transaction chưa commit hoặc đã abort | Bảo đảm consumer xử lý record đúng một lần trong mọi hệ thống |

Exactly-once của một luồng xử lý hình thành khi các mảnh đó được phối hợp đúng, chứ không đến từ một cờ cấu hình đơn lẻ.

## 3. Idempotent producer xử lý retry của chính nó

Idempotence giải quyết đúng tình huống producer không biết batch đã được ghi hay chưa. Giả sử leader đã nhận batch và các follower đã sao chép nó, nhưng phản hồi bị mất trên đường về. Producer vẫn phải retry để không bỏ mất bản ghi. Nếu retry dùng lại danh tính producer và sequence của batch ban đầu, broker nhận ra lần gửi lặp và không append thêm một bản copy.

Điểm quan trọng là producer dùng cơ chế retry bên trong của chính Kafka client. Kafka không đọc payload để suy ra hai record có cùng ý nghĩa. Cùng key, value hay mã đơn hàng không khiến hai lần gửi độc lập tự hợp nhất.

Sách hướng dẫn bật `enable.idempotence=true` tường minh. Với Kafka 3.0 trở lên, idempotence mặc định bật nếu cấu hình không xung đột; Kafka 4.4 yêu cầu `acks=all`, `retries` lớn hơn 0 và `max.in.flight.requests.per.connection` không quá 5. Các mặc định đã thay đổi qua thế hệ Kafka, nên với hệ thống cũ hãy kiểm tra đúng phiên bản client thay vì suy từ tài liệu hiện hành. Cấu hình và cách retry chi tiết nằm trong bài [Producer retry và idempotence](/vi/notes/messaging/kafka-producer-errors-retries-and-idempotence/).

Bảo đảm này xử lý lần gửi lặp do retry của producer. Nó chưa ghép output với offset input và không bảo vệ một thao tác đã được ứng dụng chủ động gửi lại như một lời gọi mới.

## 4. PID và sequence không phải mã định danh nghiệp vụ

Broker nhận diện một batch bằng producer ID, producer epoch, partition đích và sequence number. Producer ID được cấp khi producer khởi tạo; sequence tăng riêng theo từng partition. Vì vậy, thứ tự sequence của partition A không nói gì về thứ tự của partition B.

Mỗi batch mang sequence đầu tiên cùng thông tin producer. Broker giữ trạng thái sequence gần nhất cho producer-partition để phân biệt batch mới với retry đã được nhận. Sách giải thích giới hạn này bằng năm batch gần nhất; đó cũng là lý do cấu hình producer hiện hành giới hạn `max.in.flight.requests.per.connection` ở mức 5 khi bật idempotence. Mức này cho phép nhiều request đang chờ cùng lúc mà vẫn giữ thứ tự trong một partition. Nếu tắt idempotence, nhiều batch đang bay và retry có thể khiến batch sau được ghi trước batch trước.

Một sequence broker đã nhận lại thường là dấu hiệu retry của batch cũ; sách nói broker có thể trả duplicate error nhưng producer xử lý phản hồi này như một lần gửi đã hoàn tất. Lỗi có thể xuất hiện trong log hoặc metric, song riêng nó không chứng minh ứng dụng đã gửi hai tác vụ nghiệp vụ và không nên tự động kích hoạt cảnh báo nghiêm trọng. Nhưng sequence cao hơn mức broker đang chờ là tình huống khác: có thể đã có khoảng trống trong chuỗi gửi. Sách cảnh báo cần kiểm tra cấu hình và khả năng unclean leader election, thay vì coi mọi lỗi sequence là vô hại. KIP-360 đã cải thiện cách client xử lý một số trường hợp producer state không rõ: các batch đang bay phía sau batch lỗi có thể bị fail cùng nhau; với producer idempotent không có transaction, ứng dụng phải chọn dừng hoặc tiếp tục với rủi ro duplicate hay sai thứ tự. Hãy theo phân loại lỗi của đúng client version, không tự bắt mọi exception rồi gửi lại như một lần mới.

Theo sách, bật idempotence cần thêm một lần trao đổi lúc khởi tạo để lấy PID; mỗi batch mang PID và sequence đầu tiên, ước tính thêm 96 bit theo cách trình bày của sách. Đây là metadata trên batch, không phải 96 bit cộng vào từng record. Nếu producer vốn đã dùng `acks=all`, sách xem phần hiệu năng chênh lệch là không đáng kể trong ví dụ của mình; hãy đo lại với client, batch và tải thực tế.

Idempotence không so sánh nội dung. Nếu code gọi `send()` hai lần cho hai record riêng, lần thứ hai nhận sequence mới và được xem là thao tác mới, kể cả payload giống hệt. Hai instance producer cũng có PID riêng, nên cùng đọc một file rồi phát cùng event vẫn có thể tạo hai bản. Với các ranh giới đó, ứng dụng cần event ID hoặc idempotency key nghiệp vụ.

## 5. Producer restart và broker failover có ranh giới riêng

Có hai tình huống khác nhau thường bị gộp chung thành “producer restart”.

**Producer khởi động lại.** Producer idempotent không cấu hình `transactional.id` nhận PID mới khi khởi tạo session mới. Nếu instance mới phát lại một input mà instance cũ đã gửi, broker thấy một PID khác và không thể biết hai record có cùng ý nghĩa nghiệp vụ. Instance cũ bị treo rồi sống lại cũng không tự bị fence chỉ nhờ idempotence. Một `transactional.id` ổn định cho cùng producer logic giúp Kafka nhận diện thế hệ mới, thu hồi quyền ghi của thế hệ cũ và xử lý transaction còn dang dở; các phần này được giải thích ở §§8–11.

**Broker hoặc leader khởi động lại.** Khi leader lỗi, một follower đủ điều kiện có thể trở thành leader. Replica nhận dữ liệu log và cập nhật trạng thái producer trong lúc bắt kịp, nên leader mới có thể tiếp tục kiểm tra sequence. Với broker cũ quay lại, Kafka phục hồi trạng thái producer từ snapshot và đọc metadata producer trong các segment mới hơn để bắt kịp. Snapshot giúp khởi động nhanh; nó không thay thế log. Nếu topic không có record mới trong suốt cửa sổ retention, có thể không còn log gần đây để dựng producer state. Sách mô tả broker khi đó cảnh báo trạng thái chưa có nhưng vẫn nhận batch mới và tạo state từ batch ấy; trong phạm vi log còn giữ, không có batch gần đây để retry rồi nhân đôi. Cửa sổ retention và khả năng producer gửi lại dữ liệu cũ vẫn là điều kiện của lời giải thích này.

Cách lưu giữ producer state và xử lý lỗi đã đổi giữa các phiên bản. KIP-360, được áp dụng từ Kafka 2.5, thay đổi việc giữ cached state và cách xử lý `UNKNOWN_PRODUCER_ID`/sequence lỗi. Do đó, mô tả snapshot trong sách giúp hiểu nguyên lý nhưng không phải chỉ dẫn để sửa state broker bằng tay. Khi vận hành, kiểm tra phiên bản broker/client và đường phục hồi được hỗ trợ.

## 6. Transaction hữu ích nhất khi xử lý có trạng thái

Một phép biến đổi độc lập trên từng record, như đổi định dạng hoặc lọc theo điều kiện, thường ít phụ thuộc vào trạng thái trước đó. Nếu lặp lại phép biến đổi cho cùng input vẫn cho kết quả chấp nhận được, ứng dụng có thể dùng producer idempotence hoặc khử trùng lặp bằng event ID. KIP-98 nêu những pipeline stateless như metrics và auditing là một ứng dụng của idempotent delivery.

Transaction trở nên có giá trị rõ hơn khi kết quả phụ thuộc vào nhiều input hoặc trạng thái đã tích lũy. Ví dụ, phép cộng tổng tiền theo giờ sẽ sai nếu một payment được tính hai lần; bỏ qua payment để né lặp cũng làm sai tổng. Với consume–process–produce, cần đưa cả output và vị trí input đã xử lý vào cùng một quyết định commit/abort để lần phục hồi không giữ một nửa kết quả.

Đây là lý do sách nhấn mạnh aggregation và join. Tuy vậy, “stateless” không tự đồng nghĩa “duplicate vô hại”: nếu mỗi output kích hoạt một lần gửi email hoặc một lần tính phí, lặp record vẫn có thể tạo hai tác dụng. Hãy xét điều mà sink thực sự làm. Kafka transaction bao phủ thay đổi trong Kafka; state hoặc side effect ở hệ thống ngoài vẫn cần cơ chế riêng.

Kafka Streams cung cấp đường xử lý tích hợp cho topology stream processing; dùng Java producer/consumer trực tiếp thì ứng dụng phải quản lý lifecycle transaction, offset, rebalance và lỗi. Mỗi framework có thể phối hợp checkpoint, state và nơi ghi kết quả theo cách khác nhau, nên cần đọc đúng bảo đảm của framework và sink đang dùng. Transaction là cơ chế, còn exactly-once là thuộc tính của toàn flow khi input, state, output và cách phục hồi được phối hợp đúng. Phần này tập trung vào cơ chế native của Kafka; xem [khái niệm Kafka Streams](https://kafka.apache.org/44/streams/core-concepts/) nếu ứng dụng dùng Streams.

## 7. Crash giữa output và offset tạo ra hai loại lỗi

Không dùng transaction, ứng dụng phải ghi output và commit offset thành hai thao tác riêng. Thứ tự của chúng quyết định rủi ro:

| Thứ tự | Điểm crash | Kết quả khi chạy lại |
|---|---|---|
| Ghi output rồi commit offset | Sau output, trước offset | Input được đọc lại; output có thể bị tạo trùng |
| Commit offset rồi ghi output | Sau offset, trước output | Consumer bỏ qua input; output có thể không bao giờ xuất hiện |

Commit sau side effect thường đổi rủi ro thành replay; commit trước side effect có thể đổi nó thành mất tác dụng. Không một vị trí commit thủ công nào làm hai hệ thống thành một transaction chung.

Bài [Consumer, offset và commit](/vi/notes/messaging/kafka-consumer-polling-offsets-and-commits/) theo dõi chính hai cửa sổ crash này khi side effect nằm trong database. Transaction Kafka đóng một phần khoảng trống khi cả output lẫn checkpoint đều có thể được ghi trong Kafka.

## 8. Zombie có thể tiếp tục ghi sau khi mất partition

Consumer A đọc batch rồi mất kết nối hoặc đứng im. Group phát hiện A không còn giữ partition và giao partition cho consumer B. B đọc lại batch, xử lý rồi ghi output. Nhưng A có thể tỉnh dậy trước khi nhận ra mình đã bị loại, tiếp tục ghi cùng output.

Ta gọi A là zombie: tiến trình cũ còn chạy nhưng không còn là chủ sở hữu hợp lệ của công việc. Chỉ chờ rebalance hoặc hy vọng process cũ dừng không ngăn được nó tạo tác dụng trùng. Transactional ID và epoch giúp Kafka từ chối thao tác của producer cũ khi một phiên mới đã chiếm danh tính ấy.

Bảo vệ này áp dụng cho thao tác trong Kafka. Nếu A đã gửi email trước khi bị fence, transaction không thể thu hồi email. Vì vậy, fencing producer và tính idempotent của side effect bên ngoài là hai cơ chế khác nhau.

## 9. Transaction Kafka gom output và offset thành một quyết định

Consumer xử lý input từ topic A, producer ghi kết quả sang topic B, rồi ứng dụng gửi offset input vào cùng transaction producer. Kafka lưu output ở các partition đích và offset group trong <code>__consumer_offsets</code>.

Hình 8-1 minh họa producer ghi output vào các partition đích rồi gửi checkpoint của consumer group trong cùng transaction. Input có thể là record thông thường, không cần được tạo bởi một transaction khác. Điều được gom nguyên tử là output Kafka cùng vị trí tiếp theo cần đọc của group.

Khi transaction commit, consumer group nhận checkpoint mới cùng với output đã commit. Khi transaction abort, output transaction không được xem là đã commit và offset tương ứng cũng không tiến lên. Lần chạy sau có thể đọc lại input rồi tính lại kết quả.

Atomicity ở đây có nghĩa người đọc dùng <code>read_committed</code> không quan sát output bị abort như kết quả hoàn tất, trong khi checkpoint của group cũng chưa được commit cùng giao dịch ấy. Record vật lý vẫn có thể xuất hiện trong log; điều thay đổi là trạng thái giao dịch và khả năng hiển thị của record.

## 10. <code>transactional.id</code> đại diện cho một producer logic

<code>transactional.id</code> là danh tính ổn định của một producer logic qua các lần khởi động lại. Broker liên kết ID này với producer ID nội bộ; khi producer khởi động lại và dùng lại cùng ID, Kafka có thể nhận ra cùng một producer logic nhưng cấp epoch mới để phiên mới fence phiên cũ.

Khi gọi <code>initTransactions()</code> với ID đó, producer mới lấy producer ID/epoch nội bộ và xử lý transaction từ phiên trước: transaction còn mở có thể bị abort; lần commit/abort đã bắt đầu thì producer mới chờ hoàn tất. Epoch mới khiến request tiếp theo từ producer cũ bị từ chối. Đây là cách Kafka nối danh tính logic với fencing trong thực tế; chi tiết nằm trong [KafkaProducer API 4.4](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/KafkaProducer.html) và [KIP-447](https://cwiki.apache.org/confluence/spaces/KAFKA/pages/103093950/KIP-447+Producer+scalability+for+exactly+once+semantics).

Một lựa chọn thường gặp là tạo ID từ danh tính shard hoặc task có phạm vi sở hữu ổn định, chẳng hạn <code>billing-shard-07</code>. Cùng một shard cần tái sử dụng ID đó khi restart; hai instance hoạt động đồng thời không được tùy tiện dùng chung một ID vì instance mới có thể fence instance còn lại.

ID phải đủ ổn định để nhận diện cùng producer qua restart, nhưng đủ riêng để phân biệt những producer logic chạy song song. Nếu tạo ID mới cho từng request, broker phải theo dõi quá nhiều producer state; nếu dùng một ID chung cho toàn bộ replica, các replica có thể liên tục fence nhau.

## 11. Khởi tạo, mở, ghi và kết thúc transaction theo thứ tự

Java transactional producer có một vòng đời dễ theo dõi:

1. Cấu hình <code>transactional.id</code>.
2. Gọi <code>initTransactions()</code> một lần trước khi dùng producer.
3. Với mỗi batch cần xử lý, gọi <code>beginTransaction()</code>.
4. Gửi tất cả output thuộc batch.
5. Thêm offset input bằng <code>sendOffsetsToTransaction(...)</code>.
6. Chỉ sau đó commit, hoặc abort nếu batch chưa thể hoàn thành an toàn.

Kafka 4.4 Java API cho biết <code>initTransactions()</code> hoàn tất các transaction trước đó của cùng ID: transaction cũ đang dở có thể bị abort; một lần commit/abort đã bắt đầu hoàn tất thì producer mới chờ kết thúc. Nhờ vậy, instance mới không chỉ tạo một PID mới mà còn giải quyết trạng thái transaction liên quan đến cùng danh tính.

Mỗi producer chỉ có một transaction mở tại một thời điểm. Khi đã đặt <code>transactional.id</code>, các lần gửi của producer phải nằm trong transaction. Các API transaction là lời gọi chặn; đưa chúng vào HTTP request ngắn hoặc giữ transaction mở trong lúc chờ công việc bên ngoài có thể làm tăng thời gian chờ và khóa tiến độ consumer.

## 12. Offset trong transaction là vị trí tiếp theo cần đọc

Offset commit biểu thị **vị trí sẽ đọc tiếp**, không phải số offset cuối cùng đã xử lý. Nếu ứng dụng xử lý đến record offset 42, giá trị checkpoint cho partition đó thường là 43.

Với API Java hiện nay, <code>ConsumerRecords.nextOffsets()</code> có thể cung cấp các vị trí kế tiếp cùng leader epoch thích hợp. Nếu tự lập map, cần tránh tính sai khi có record bị lọc, xử lý song song hoặc batch kết thúc giữa các partition. Checkpoint chỉ được đưa vào transaction sau khi phần ứng dụng tuyên bố tương ứng đã hoàn thành.

Consumer dùng trong consume–process–produce cần tắt <code>enable.auto.commit</code> và không tự gọi <code>commitSync()</code> hay <code>commitAsync()</code> cho cùng các offset đó. Nếu offset được commit qua một đường riêng, nó không còn chung quyết định với output Kafka.

## 13. Chờ gửi offset chưa có nghĩa offset đã commit

<code>sendOffsetsToTransaction()</code> gửi các offset tới coordinator của consumer group và gắn chúng vào transaction hiện tại. API có thể trả về sau khi coordinator đã nhận yêu cầu, nhưng offset chỉ được coi là committed khi <code>commitTransaction()</code> hoàn thành thành công.

Vì vậy, thứ tự quan trọng là: output trước, offset vào transaction sau, kết thúc transaction cuối cùng. Nếu gửi offset vào transaction nhưng sau đó abort, consumer group không được coi checkpoint ấy là kết quả đã hoàn tất.

Cách nhìn này giúp phân biệt ba việc thường bị gọi chung là “commit”: producer gửi yêu cầu offset; group coordinator xác nhận đã nhận offset trong transaction; transaction coordinator hoàn tất toàn transaction. Chỉ kết quả cuối cùng mới kết hợp output và checkpoint theo đúng ranh giới Kafka cung cấp.

## 14. Timeout lúc commit là kết quả chưa rõ, không phải abort

<code>commitTransaction()</code> chặn cho tới khi transaction được hoàn tất hoặc client hết thời gian chờ. Kafka 4.4 Java API nói timeout có thể xảy ra sau khi request đã tới broker; nó không chứng minh transaction chưa commit.

Khi commit timeout, đừng gọi abort như thể chắc chắn commit chưa chạy. Tài liệu API cho phép retry chính thao tác commit; nếu ứng dụng không retry, hãy đóng producer theo hướng dẫn API rồi phục hồi qua cùng transactional ID và đối soát trạng thái trước khi chạy lại logic nghiệp vụ.

Lỗi trước bước commit, khi ứng dụng biết batch chưa thể hoàn thành, thường dẫn tới abort và đọc lại từ checkpoint còn hiệu lực. Còn lỗi ở ranh giới commit có thể là kết quả mơ hồ. Phân loại thời điểm và loại lỗi trước khi quyết định, vì retry sai có thể tự tạo thêm output hoặc làm bỏ qua input.

## 15. <code>read_committed</code> ẩn kết quả chưa hoàn tất

Transaction ghi control state trong log; record thuộc transaction bị abort vẫn có thể nằm trong log vật lý. Consumer <code>read_uncommitted</code> có thể trả cả record của transaction mở hoặc đã abort. Consumer <code>read_committed</code> chỉ trả record transaction đã commit cùng các record không thuộc transaction.

Hình 8-2 so sánh hai mức cô lập: với mặc định <code>read_uncommitted</code>, consumer có thể đọc record trước khi transaction có kết quả cuối cùng; <code>read_committed</code> giữ record giao dịch đang mở và không trả record đã abort. Kafka mô tả rõ khác biệt hiển thị này trong [thiết kế transaction](https://kafka.apache.org/44/design/design/).

Một transaction producer chỉ bảo đảm phía ghi. Nếu service downstream đọc ở <code>read_uncommitted</code>, nó có thể nhìn thấy output chưa commit mà producer định abort. Cấu hình consumer vì vậy là một phần của cách ứng dụng quan sát kết quả, không phải tùy chọn hiển thị vô hại.

<code>read_committed</code> cũng không biến mỗi lần poll thành một giao dịch đọc trên nhiều topic. Nó lọc record theo trạng thái commit của Kafka, nhưng không cung cấp cho ứng dụng một “bản snapshot” bao trùm mọi partition và mọi topic.

## 16. LSO tạo ra độ trễ khi transaction còn mở

Để đọc record theo thứ tự offset, <code>read_committed</code> không đi qua record đầu tiên của transaction đang mở. Vị trí này tạo nên Last Stable Offset (LSO). Record ở phía sau LSO có thể đã được append và replica, nhưng consumer <code>read_committed</code> vẫn đợi transaction trước hoàn tất.

Ví dụ, partition chứa offset 70 và 71 của một transaction đang mở. Record không transactional ở offset 72 đã ghi xong. <code>read_uncommitted</code> có thể đọc tiếp tới 72; <code>read_committed</code> bị giữ trước ranh giới ổn định cho tới khi transaction commit hoặc abort.

Transaction kéo dài làm tăng độ trễ đầu-cuối và có thể khiến consumer lag trông lớn hơn. Hãy kết thúc transaction theo batch công việc có giới hạn, không mở transaction rồi chờ một service khác xử lý xong mới commit. Độ trễ này là một hệ quả của bảo đảm thứ tự hiển thị.

Hình 8-2 nhấn mạnh rằng record phía sau LSO có thể đã được ghi mà consumer committed vẫn chưa được trả về. Khi transaction chặn đầu tiên commit hoặc abort, ranh giới ổn định mới tiến lên và consumer mới đọc tiếp được.

## 17. Consumer chỉ thấy record, không biết toàn bộ transaction

Một transaction có thể ghi vào nhiều topic. Consumer chỉ subscribe một số topic trong số đó có thể thấy phần record thuộc những topic nó đang đọc. <code>read_committed</code> bảo đảm những record được trả về thuộc transaction đã commit, nhưng không khẳng định consumer đã đọc mọi record của giao dịch đó.

Ứng dụng cũng không nên suy ra ranh giới “transaction bắt đầu ở đây, kết thúc ở đây” từ chuỗi record nhận được. Kafka đảm bảo khả năng hiển thị và trạng thái commit theo protocol; API consumer thông thường không cung cấp đủ ngữ cảnh để một consumer ghép mọi bản ghi từ mọi topic thành một đơn vị nghiệp vụ nguyên vẹn.

Nếu nghiệp vụ cần tổng hợp dữ liệu từ nhiều topic, hãy thiết kế correlation ID, version hoặc quy tắc hoàn tất riêng. <code>read_committed</code> giúp loại bản ghi bị abort khỏi luồng quan sát, không thay thế contract của sự kiện.

## 18. Kafka Streams là đường dùng exactly-once có sẵn

Khi ứng dụng đúng là một topology stream processing, Kafka Streams thường là nơi nên bắt đầu. Thay vì tự phối hợp poll, offsets, transaction ID và fencing, ta có thể chọn <code>processing.guarantee=exactly_once_v2</code> trong Kafka Streams. Kafka Streams tự bật các cấu hình consumer/producer phù hợp, bao gồm đọc committed và idempotent producer.

Trong Kafka 4.4, tên hiện hành là <code>exactly_once_v2</code>; mặc định vẫn là <code>at_least_once</code>. Sách xuất bản trước dùng các tên như <code>exactly_once</code> hoặc <code>exactly_once_beta</code>. Đừng chép tên cấu hình đó vào ứng dụng mới mà không đối chiếu phiên bản.

Exactly-once của Streams vẫn có điều kiện hạ tầng. Kafka khuyến nghị cluster tối thiểu ba broker và replication phù hợp cho transaction state, offsets, internal topics và output topics. Dùng replication quá thấp có thể làm mất khả năng chịu lỗi cần thiết cho bảo đảm mà ta kỳ vọng.

## 19. API Java Kafka 4.4 cần mang metadata của consumer group

Khi viết consumer–producer loop trực tiếp, Kafka 4.4 Java API yêu cầu gắn consumer-group metadata vào offset transaction. <code>KafkaConsumer.groupMetadata()</code> cung cấp metadata cần thiết để broker kiểm tra generation/member hiện tại.

Dạng rút gọn của luồng xử lý:

~~~java
producer.initTransactions();

ConsumerRecords<String, String> records =
    consumer.poll(Duration.ofMillis(500));

if (!records.isEmpty()) {
    producer.beginTransaction();
    for (ConsumerRecord<String, String> record : records) {
        producer.send(transform(record));
    }

    producer.sendOffsetsToTransaction(
        records.nextOffsets(),
        consumer.groupMetadata()
    );
    producer.commitTransaction();
}
~~~

Đây là mảnh minh họa cách ghép output với offset, không phải một chương trình hoàn chỉnh có shutdown, timeout, exception policy và xử lý rebalance. <code>enable.auto.commit</code> phải tắt; mọi xử lý song song còn phải bảo đảm chỉ checkpoint phần liên tục đã hoàn tất trong từng partition.

## 20. Metadata group giúp fence consumer cũ sau rebalance

Trước KIP-447, cách bảo vệ producer transaction cũ dựa nhiều vào việc giữ một ánh xạ ổn định giữa <code>transactional.id</code> và các partition input. Cách đó trở nên cồng kềnh khi consumer group thường xuyên chuyển partition: một producer có thể đang xử lý partition P thì bị treo lâu, mất membership, rồi một consumer khác nhận P và tiếp tục từ offset đã commit. Nếu consumer cũ tỉnh lại sau đó, transaction coordinator chỉ nhìn thấy danh tính producer; nó không biết consumer cũ đã mất generation nào trong group.

KIP-447 đưa metadata của consumer group vào lần gửi offset trong transaction. Metadata gồm group ID cùng generation và member hiện tại; broker có thể so sánh nó với trạng thái group mới nhất. Nếu consumer A bị rebalance khỏi P rồi consumer B nhận P, lần gửi offset transaction muộn của A mang generation cũ và bị coordinator từ chối. Nhờ vậy, A không thể commit checkpoint như thể nó vẫn sở hữu partition. Thiết kế được mô tả trong [KIP-447](https://cwiki.apache.org/confluence/spaces/KAFKA/pages/103093950/KIP-447+Producer+scalability+for+exactly+once+semantics).

Trong Kafka 4.4, lấy metadata bằng <code>consumer.groupMetadata()</code>; đừng tự dựng một đối tượng chỉ có group ID nếu cần fencing đầy đủ. Cách này chỉ bảo vệ ranh giới offset của consumer group khi ứng dụng đưa offset vào Kafka transaction. Nó không dừng vòng lặp nghiệp vụ đang chạy trong process A, không hoàn tác lời gọi API đã gửi, và không giúp nếu checkpoint được lưu ở hệ thống khác. Khi partition bị revoke, ứng dụng vẫn phải dừng hoặc thu hồi công việc đang chạy và chỉ gửi offset của phần đã hoàn tất. W175 giải thích vòng đời group và rebalance; mục này tập trung vào việc generation cũ bị phát hiện ở đâu.

## 21. API <code>sendOffsetsToTransaction</code> đã đổi theo phiên bản

Ví dụ trong sách gọi overload truyền group ID dạng chuỗi. Kafka 4.4 đã bỏ overload <code>sendOffsetsToTransaction(offsets, String)</code>. API hiện hành dùng <code>sendOffsetsToTransaction(offsets, ConsumerGroupMetadata)</code>, thường lấy qua <code>consumer.groupMetadata()</code>.

Thay đổi này có ý nghĩa về cơ chế chứ không chỉ tên hàm: group metadata mang generation, member và thông tin instance cần thiết cho fencing sau thay đổi assignment. Tạo <code>new ConsumerGroupMetadata(groupId)</code> từ riêng chuỗi group ID không tương đương với metadata đầy đủ do consumer đang tham gia group cung cấp.

Do đó, khi chuyển ví dụ sách sang code mới, hãy kiểm tra phiên bản client lẫn broker tương thích. Một đoạn code cũ có thể đúng với phiên bản sách mô tả nhưng không còn biên dịch trên Kafka 4.4.

## 22. Transaction coordinator theo dõi các partition tham gia

Một <em>transaction coordinator</em> theo dõi từng <code>transactional.id</code>. Transaction ID được ánh xạ tới một partition của topic nội bộ <code>__transaction_state</code>; broker đang làm leader cho partition đó quản lý coordinator tương ứng. Khi gọi <code>initTransactions()</code>, producer tìm coordinator, lấy producer ID/epoch hiện hành và xử lý transaction còn dang dở của producer cũ dùng cùng ID trước khi bắt đầu vòng đời mới.

<code>beginTransaction()</code> mở transaction ở phía client. Khi producer lần đầu ghi vào một partition trong transaction đó, broker cần đăng ký partition với coordinator để sau này biết nơi phải gửi quyết định kết thúc. Nếu ứng dụng dùng consume–process–produce, <code>sendOffsetsToTransaction()</code> còn gửi offset tiếp theo cần đọc cùng metadata của consumer group; offset này được xem là đã commit chỉ khi transaction kết thúc thành công.

Danh sách participant quan trọng vì một transaction có thể ghi nhiều topic/partition. Coordinator phải biết chính xác những log nào cần nhận quyết định commit hoặc abort, đồng thời lưu state đủ bền để khôi phục. Vì thế transaction không chỉ là một cờ gắn lên record: nó có danh tính, epoch, tập participant, offset liên quan và trạng thái được coordinator quản lý.

## 23. Marker và transaction log giúp hoàn tất sau crash

Transaction state log là nhật ký bền để coordinator mới biết phải tiếp tục thế nào sau crash. Trình tự khái niệm gồm: coordinator ghi transaction và tập partition tham gia; khi producer yêu cầu kết thúc, coordinator ghi quyết định chuẩn bị commit hoặc abort vào <code>__transaction_state</code>; sau đó gửi transaction marker tới các partition liên quan; cuối cùng ghi trạng thái hoàn tất. Marker nằm trong log partition nhưng không phải record nghiệp vụ mà ứng dụng đọc như dữ liệu bình thường.

Giả sử coordinator đã ghi quyết định commit nhưng chết trước khi mọi partition nhận marker. Coordinator mới đọc state log, thấy quyết định đã được ghi và tiếp tục gửi marker còn thiếu. Nó không đổi nửa transaction thành abort chỉ vì một phản hồi bị mất. Nếu crash xảy ra trước khi quyết định commit được ghi bền, transaction chưa thể được xem là đã commit; producer có thể phải abort hoặc transaction timeout sẽ đưa nó tới đường kết thúc phù hợp. Vì vậy, “client chưa nhận được phản hồi” và “transaction đã abort” là hai kết luận khác nhau.

Consumer <code>read_committed</code> dựa vào marker và Last Stable Offset để không trả record của transaction đang mở hoặc đã abort. Nếu một coordinator chết khiến marker bị chậm, consumer có thể phải đợi ranh giới ổn định tiến lên. Transaction timeout giúp xử lý transaction bị bỏ lại, nhưng timeout không biến API bên ngoài thành participant và cũng không hoàn tác tác dụng ngoài Kafka.

Có thể dùng commit nhiều pha làm phép so sánh để hình dung các lượt ghi, nhưng đừng đồng nhất Kafka transaction với XA. Coordinator chỉ phối hợp state mà Kafka quản lý, gồm partition dữ liệu và offset group; database hay dịch vụ HTTP không tự tham gia quy trình này.

## 24. Kafka 4.0+ tăng cường ranh giới transaction

Chương sách mô tả transaction protocol theo cơ chế tại thời điểm xuất bản, gồm client thông báo partition tham gia và coordinator ghi marker. Tài liệu Kafka 4.4 bổ sung một khác biệt quan trọng: transaction server-side defense từ Kafka 4.0 tăng epoch cho mỗi transaction khi protocol mới được bật, giúp request đến trễ của transaction cũ không bị nhầm vào transaction tiếp theo.

Protocol hiện cũng chuyển một phần việc xác minh/add partition sang phía server trong các phiên bản client phù hợp. Điều này giảm một lượt gọi trong luồng bình thường nhưng có thể làm request produce phải chờ server retry khi marker của transaction trước chưa lan tới xong. Hành vi chính xác phụ thuộc client, broker và transaction feature version đang thương lượng.

Bài học cho người dùng ứng dụng: giữ đúng thứ tự API và xử lý lỗi theo client hiện tại; không lấy sơ đồ protocol từ một thời kỳ làm mô tả bất biến cho mọi release. Tài liệu Transaction Protocol 4.4 và KIP-890 giải thích ranh giới version mới hơn.

## 25. Transaction timeout là giới hạn phục hồi

Kafka broker tự abort transaction đã mở quá lâu. Trong Kafka 4.4, <code>transaction.timeout.ms</code> ở Java producer mặc định 60 giây; đồng hồ bắt đầu khi partition đầu tiên được thêm vào transaction. Producer không thể yêu cầu thời gian vượt <code>transaction.max.timeout.ms</code> của broker; cấu hình broker này có mặc định 900.000 ms, tức 15 phút, và là giới hạn có thể cấu hình chứ không phải giá trị mặc định của producer. Xem [producer configs](https://kafka.apache.org/44/configuration/producer-configs/) và [broker configs](https://kafka.apache.org/44/configuration/broker-configs/) đúng phiên bản.

Sách nêu mặc định 15 phút cho phiên bản nó mô tả. Đây là giá trị phụ thuộc phiên bản, không phải một hằng số của Kafka. Với Kafka Streams 4.4, khi bật exactly-once, <code>transaction.timeout.ms</code> mặc định là 10 giây; đừng lấy mặc định của Java producer hoặc giá trị trong sách áp vào Streams. Tài liệu [cấu hình Kafka Streams](https://kafka.apache.org/44/streams/developer-guide/config-streams/) cũng yêu cầu timeout ít nhất bằng <code>commit.interval.ms</code> và không vượt giới hạn broker.

Timeout dài có thể giúp batch xử lý lâu hoàn tất, nhưng cũng trì hoãn lúc broker fence zombie producer và lúc <code>read_committed</code> consumer vượt qua dữ liệu bị giữ sau LSO. Đừng tăng timeout để che một pipeline treo hoặc một transaction bị bỏ quên.

## 26. Lỗi fatal và lỗi có thể abort cần cách xử lý khác

Các lỗi transaction không cùng một loại. <code>ProducerFencedException</code> báo một producer khác đã chiếm cùng <code>transactional.id</code>; instance cũ đã mất quyền và cần đóng producer rồi dừng hoặc khởi động lại theo đúng quyền sở hữu. <code>OutOfOrderSequenceException</code> và lỗi phân quyền như <code>AuthorizationException</code> cũng là lỗi fatal trong luồng transactional; sửa nguyên nhân hoặc thay producer trước khi tiếp tục.

Riêng <code>InvalidProducerEpochException</code> trong Kafka 4.4 được phân loại là lỗi có thể phục hồi ở cấp ứng dụng: abort transaction đang mở; <code>abortTransaction()</code> sẽ thử khởi tạo lại producer ID bên trong client. Vì vậy không nên xếp lỗi epoch này chung với lỗi fencing fatal. Hãy đọc đúng loại lỗi và hướng dẫn của phiên bản client đang chạy; xem phần transaction của [KafkaProducer API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/KafkaProducer.html) và [danh mục lỗi Kafka 4.4](https://kafka.apache.org/44/javadoc/org/apache/kafka/common/errors/package-summary.html).

Nếu một lỗi có thể abort xảy ra trước khi commit, ứng dụng có thể abort transaction, đưa consumer về checkpoint đã commit, rồi xử lý lại batch. Nhưng cần tách nhánh này khỏi timeout của <code>commitTransaction()</code>: commit timeout có thể là commit đang hoàn tất và API không cho phép đổi sang abort như thể chưa có gì xảy ra.

Không gom mọi <code>KafkaException</code> vào một “retry lại batch” chung. Ghi nhận giai đoạn lỗi, transaction ID, group generation, input offsets và trạng thái của external effect; chỉ retry sau khi biết producer state và business side effect được bảo vệ thế nào.

## 27. Kafka transaction không hoàn tác lời gọi bên ngoài

Ranh giới này không chỉ áp dụng cho thanh toán. Một stream processor gửi email, gọi REST API hay ghi file trong khi transaction Kafka đang mở cũng tạo ra tác dụng mà Kafka không thể thu hồi. Ví dụ, ứng dụng gọi cổng thanh toán để trừ 100.000 đồng rồi ghi <code>PaymentSucceeded</code> vào Kafka. Nếu process chết sau khi cổng đã trừ tiền nhưng trước khi Kafka commit, lần chạy lại có thể gọi thanh toán thêm lần nữa. Kafka abort chỉ thay đổi trạng thái record Kafka, không gửi yêu cầu hoàn tiền.

Nếu thứ tự ngược lại — commit Kafka trước rồi gọi thanh toán — crash giữa hai bước có thể làm sự kiện đã được đánh dấu xong nhưng khoản tiền chưa bị trừ. Thay đổi thứ tự chỉ đổi loại lỗi, không tạo atomicity giữa Kafka và HTTP.

Hãy dùng idempotency key ổn định tại payment provider nếu API hỗ trợ và thiết kế trạng thái nghiệp vụ để đối soát. Nếu cần cập nhật database và phát sự kiện, xem [Dual writes, outbox và ranh giới xuất bản](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/). Pattern inbox/outbox giải quyết một ranh giới ứng dụng khác; nó không phải một transaction Kafka mở rộng sang mọi service.

## 28. Ghi database rồi commit Kafka offset vẫn là hai hệ thống

Consumer có thể ghi database trước rồi commit offset Kafka. Nếu database commit thành công nhưng consumer chết trước offset, record được đọc lại; cần inbox table hoặc unique event ID trong cùng transaction database để lần lặp không lặp tác dụng.

Nếu commit Kafka offset trước database, crash giữa hai bước làm record bị bỏ qua trong khi cập nhật database chưa xảy ra. Kafka transaction không thể đưa lệnh SQL vào cùng coordinator để commit cả hai cùng lúc.

Một cách khác là lưu checkpoint consumer trong database và cập nhật business row cùng offset trong cùng transaction database. Khi đó database quản lý atomicity của hai thay đổi phía database; ứng dụng không thể đồng thời tuyên bố Kafka group offset đã được commit cùng một transaction đó. Chọn nơi lưu checkpoint dựa trên cơ chế phục hồi mà ứng dụng thực sự có thể chứng minh.

## 29. Đọc transaction từ database rồi chuyển qua Kafka không giữ ranh giới tự động

Sách mô tả hai hướng xử lý khi một luồng nghiệp vụ cần ghi database và Kafka. Ở hướng Kafka trước, service ghi ý định vào Kafka; một relay đọc ý định đó rồi cập nhật database. Database update phải idempotent vì relay có thể thử lại. Ở hướng database trước, ứng dụng ghi thay đổi nghiệp vụ và một hàng outbox trong cùng transaction database; relay đọc bảng outbox rồi xuất bản sang Kafka. Hướng thứ hai tận dụng được constraint của RDBMS như uniqueness và foreign key. Hai cách chọn hai nơi khác nhau làm điểm bền vững ban đầu; chúng không phải một transaction xuyên Kafka và database.

Khi một relay đọc transaction từ database, ghi record sang Kafka rồi dùng Kafka transaction để commit output, Kafka vẫn không biết những record nào thuộc cùng một transaction nguồn và không thể atomically commit checkpoint của database. <code>read_committed</code> chỉ lọc record Kafka bị abort; nó không cho relay biết toàn bộ ranh giới transaction nguồn đã đến hay chưa. Nếu relay đang lag ở một topic hoặc chỉ đọc một tập con topic, nó có thể thấy một phần record mà không biết đó là toàn bộ transaction hay chưa.

Khi chuyển dữ liệu bằng CDC, connector hoặc relay cần mang theo đủ metadata nếu downstream phải tái tạo ranh giới nguồn. Chỉ có các record đã đến Kafka không chứng minh toàn bộ transaction database đã được truyền đi.

Với hướng database trước, outbox trong cùng transaction database là cách giữ lại ý định xuất bản sau khi business update commit: cập nhật nghiệp vụ và hàng outbox cùng thành công hoặc cùng thất bại, rồi relay xuất bản sau đó. Hàng outbox có thể được gửi lại; consumer vẫn cần xử lý lặp an toàn. Với hướng Kafka trước, Kafka là log bền của ý định và consumer/relay phải áp dụng nó vào database một cách idempotent. Chọn hướng dựa trên hệ thống nào là nguồn sự thật cho thay đổi nghiệp vụ.

## 30. Copy giữa Kafka cluster không đồng nghĩa giữ nguyên transaction

Sách nêu một đề xuất MirrorMaker 2.0 ở trạng thái draft tại thời điểm xuất bản: mỗi record nguồn có thể được copy đúng một lần. Đây là bảo đảm cho việc chuyển từng record; nó không có nghĩa nhóm record cùng offset của một transaction nguồn vẫn nguyên tử ở cluster đích. Consumer đọc cluster nguồn có thể bị lag ở một topic hoặc chỉ thấy một tập con topic thuộc transaction, nên relay không thể tự suy ra ranh giới hoàn chỉnh chỉ từ những record đã đọc.

Trong Kafka hiện nay, dedicated MirrorMaker 2 hỗ trợ exactly-once cho việc ghi bản sao từ Kafka 3.5 trở đi. Cần bật <code>exactly.once.source.support</code> cho cluster đích và cấu hình giao tiếp nội bộ giữa các instance MirrorMaker theo chế độ triển khai. Điều đó vẫn không tự khẳng định transaction grouping và ranh giới commit của producer nguồn được giữ nguyên ở đích. Hãy kiểm tra đúng chế độ triển khai, phiên bản và guarantee mà [tài liệu geo-replication](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/) mô tả; không suy từ “copy đúng một lần” sang atomicity end-to-end.

Bài này giữ nguyên tắc của chương: giao dịch Kafka bao quanh partition/offset trong Kafka. Cross-cluster replication, failover và data mirroring cần bài vận hành riêng, nơi ta sẽ xác định cụ thể state nào đi theo luồng sao chép.

## 31. <code>read_committed</code> trong pub/sub chưa tự tạo exactly-once

Một publisher có thể gửi một batch trong transaction. Consumer <code>read_committed</code> sẽ không thấy bản ghi của batch bị abort. Đây là lợi ích thực tế ngay cả khi mỗi subscriber tự quản lý offset.

Nhưng hai subscriber có thể xử lý lại cùng một record sau crash tùy cách mỗi group commit offset. Transaction phía producer không biết consumer đã hoàn tất side effect nào. Vì thế pub/sub chỉ có bảo đảm visibility từ producer transaction; exactly-once processing cần checkpoint và output của consumer được phối hợp trong luồng riêng.

Khi một consumer ghi ra external system, hãy dùng idempotency ở ranh giới đó hoặc một cơ chế lưu trạng thái phù hợp. Transaction xuất bản không tự biến mọi subscriber thành một transaction participant.

## 32. Không chờ response khi message đang bị giữ trong transaction

Một mẫu dễ tạo deadlock là: service A mở transaction, publish yêu cầu, rồi đợi service B nhận yêu cầu và trả response trước khi A commit. Nếu B dùng <code>read_committed</code>, B không nhìn thấy yêu cầu cho tới khi A commit. A lại chờ B nên không bao giờ commit.

Luồng an toàn hơn là commit command trước, rồi nhận response ở một bước sau với correlation ID và timeout; hoặc mô hình hóa quy trình thành saga có trạng thái trung gian. Nếu phản hồi có thể đến sau, ứng dụng cần trạng thái “đang chờ” và chính sách retry/timeout.

Đừng dùng một transaction dài như chiếc khóa giữ message vô thời hạn để bắt service khác phản hồi. Nó vừa có thể deadlock luồng nghiệp vụ vừa giữ LSO, làm consumer khác dừng đọc phần log phía sau.

## 33. Số lượng producer ID và vòng đời producer ảnh hưởng broker

Mỗi transactional ID cần state để broker theo dõi producer ID/epoch, transaction đang mở và lần cập nhật gần nhất. Vì vậy, tốc độ tạo ID mới ảnh hưởng đến lượng metadata mà broker phải giữ. Sách minh họa bằng 3 ID mới mỗi giây trong một tuần: <code>3 × 60 × 60 × 24 × 7 = 1.814.400</code>, tức khoảng 1,8 triệu ID, và ước tính khoảng 5 GB bộ nhớ theo hệ thống ở thời điểm sách được viết. Đây là phép tính của sách, không phải sizing mặc định cho cluster Kafka hiện tại.

Thiết kế <code>transactional.id</code> ổn định theo một logical worker hoặc shard để lần khởi động lại có thể nhận diện và fence producer cũ; đồng thời không cho hai producer đang hoạt động cùng dùng một ID. Tạo ID mới cho từng message hoặc từng lần gọi serverless làm cardinality tăng nhanh. Producer dùng transaction thường nên được tái sử dụng trong vòng đời worker, thay vì khởi tạo một producer mới cho mỗi record.

Trong cấu hình Kafka 4.4, <code>transactional.id.expiration.ms</code> có mặc định 7 ngày và không hết hạn khi transaction vẫn đang mở. Cấu hình này khác với <code>producer.id.expiration.ms</code> (mặc định 1 ngày), vốn áp dụng cho producer ID được topic-partition lưu. Hai thời hạn này phục vụ state khác nhau, nên đừng gộp chúng thành một “thời gian giữ producer”. Hãy xem [Broker Configs Kafka 4.4](https://kafka.apache.org/44/configuration/broker-configs/) đúng phiên bản đang chạy; thay đổi một thời hạn cũng cần tính tới worker ngủ lâu rồi quay lại, cleanup và khả năng khởi tạo lại identity.

## 34. Transaction tăng chi phí cố định và có thể kéo dài độ trễ

Một transaction trả giá cho khâu khởi tạo producer, đăng ký từng partition tham gia, ghi marker kết thúc và commit offset nếu có. Một phần call như <code>initTransactions()</code>, gửi offset và kết thúc transaction phải chờ phản hồi broker. Nếu mỗi transaction chỉ có một record, chi phí điều khiển và round trip chiếm phần lớn công việc; nhiều record trong cùng transaction giúp chia sẻ phần chi phí cố định đó.

Batch lớn hơn không miễn phí. Transaction mở lâu hơn sẽ giữ Last Stable Offset ở phía sau lâu hơn; <code>read_committed</code> consumer không lấy được record nằm sau ranh giới đó trên partition liên quan cho tới khi transaction được kết thúc. Nếu xử lý quá lâu hoặc transaction abort, ứng dụng cũng phải xử lý lại nhiều record hơn. Hãy chọn kích thước transaction theo latency mục tiêu, throughput, thời gian xử lý và <code>transaction.timeout.ms</code>, rồi quan sát cả thời gian end-to-end lẫn độ trễ mà consumer thấy.

Đừng bê nguyên số request ở ví dụ sách sang phiên bản mới. Từ Kafka 4.0, transaction protocol phiên bản 2 bổ sung server-side defense và có thể gom việc thêm partition vào một call phía server thay vì request add từ client rồi một lượt verify nữa. Khi partition còn thuộc transaction trước, server thử lại lỗi <code>CONCURRENT_TRANSACTIONS</code>; điều này có thể làm latency của một produce request trông cao hơn, dù tài liệu Kafka 4.4 nói tổng thời gian từ lúc bắt đầu đến commit không tăng chỉ vì thay đổi đó. Xem [Transaction Protocol Kafka 4.4](https://kafka.apache.org/44/operations/transaction-protocol/) khi so sánh phiên bản. Để tìm nút thắt, theo dõi thời gian init/begin/send-offsets/commit/abort, tuổi transaction và consumer lag; Kafka công bố các producer metric như <code>txn-commit-time-ns-total</code> trong [Monitoring](https://kafka.apache.org/44/operations/monitoring/).

## 35. Lần theo một batch qua crash và lần chạy lại

Giả sử consumer group <code>payment-rollup</code> đọc hai record từ <code>payments-raw</code>, partition 0: offset 41 ghi 70.000 đồng và offset 42 ghi 30.000 đồng. Checkpoint đã commit trước đó là 41, tức record tiếp theo cần đọc. Ứng dụng tính tổng 100.000, ghi một kết quả vào <code>hourly-payment-totals</code>, partition 2, rồi đưa checkpoint 43 vào cùng transaction.

| Thời điểm | Output partition 2 | Checkpoint group | Điều consumer <code>read_committed</code> thấy |
|---|---|---|---|
| Trước batch | Không có kết quả mới | 41 | Bắt đầu đọc offset 41 |
| Đang transaction | Có thể đã append batch tổng 100.000 | Chưa commit 43 | Output mới còn bị giữ |
| Transaction abort | Batch bị đánh dấu aborted | Vẫn là 41 | Không thấy tổng đã abort |
| Transaction commit | Batch được commit | Cùng transaction ghi 43 | Thấy kết quả; lần đọc sau bắt đầu từ 43 |

Nếu process chết giữa lúc ghi output và commit, instance mới khởi tạo cùng transactional ID, xử lý trạng thái dở theo protocol rồi đọc lại từ checkpoint còn hiệu lực. Nó tính lại batch và commit một kết quả hoàn chỉnh. Đây là atomicity giữa output Kafka và offset group, không phải chứng minh bất cứ side effect bên ngoài nào đã xảy ra.

## 36. Đổi isolation level làm thay đổi kết quả quan sát

Giữ nguyên input, transaction và crash như phần trước, nhưng đổi consumer output từ <code>read_committed</code> sang <code>read_uncommitted</code>. Nếu transaction bị abort sau khi batch tổng đã append, consumer <code>read_uncommitted</code> có thể trả record 100.000 đó dù transaction không hoàn tất.

Consumer <code>read_committed</code> loại record transaction bị abort khỏi kết quả trả về. Thay đổi duy nhất là isolation level, nhưng thay đổi đó quyết định service downstream có thể nhìn thấy một kết quả mà checkpoint nguồn chưa commit hay không.

Vì vậy, trước khi gọi một pipeline Kafka là exactly-once, hãy kiểm tra từng consumer downstream có đọc ở mức phù hợp không. Cờ producer transaction và cờ consumer isolation cùng tạo ranh giới visibility; chỉ bật một phía thì chưa đủ.

## 37. Tự kiểm tra: payment API có nằm trong transaction không?

Một worker đọc <code>ChargeRequested</code>, mở Kafka transaction, gọi payment API thành công, ghi <code>ChargeCompleted</code> và offset vào transaction. Process chết ngay trước <code>commitTransaction()</code>. Khi chạy lại, payment API có bị gọi thêm lần nữa không?

**Lời giải:** Có thể. Kafka có thể abort output và offset rồi giao lại <code>ChargeRequested</code>, nhưng transaction không thể hoàn tác lần charge đã thành công ở service thanh toán. Dùng một idempotency key ổn định như <code>paymentRequestId</code> tại payment API nếu API hỗ trợ; lưu trạng thái xử lý và đối soát theo cùng ID. Transaction Kafka chỉ gom <code>ChargeCompleted</code> với offset Kafka. Nếu database cũng tham gia, cần inbox/outbox hoặc một workflow phân tán được thiết kế rõ.

## 38. Tóm tắt: exactly-once là một bảo đảm có phạm vi

Idempotent producer nhận ra retry của cùng một batch trong một producer session, bằng producer ID/epoch và sequence theo partition. Nó không deduplicate theo payload, không gộp hai lời gọi `send()` và không thay khóa định danh nghiệp vụ. Một producer mới không có `transactional.id` nhận session mới nên không có bảo đảm khử trùng lặp xuyên restart.

Transaction Kafka mở rộng ranh giới: coordinator ghi state bền, đánh dấu các partition tham gia và có thể commit output cùng offset input để luồng consume–process–produce phục hồi nhất quán. Consumer `read_committed` dùng marker/LSO để quyết định record nào được trả về; transaction còn mở có thể giữ LSO và làm tăng latency phía sau nó. Transaction ID có cardinality và thời hạn lưu giữ, còn transaction dài có chi phí điều khiển và chi phí chờ. Side effect ngoài Kafka vẫn ở ngoài transaction.

Vì vậy, trước khi gọi một pipeline là exactly-once, hãy chỉ rõ input, output, trạng thái được commit cùng nhau, danh tính producer qua restart, isolation của consumer và tác dụng ngoài Kafka. Tên cờ cấu hình thôi chưa chứng minh được các ranh giới đó.


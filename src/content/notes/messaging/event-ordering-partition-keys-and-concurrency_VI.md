---
title: "Thứ tự theo thực thể, partition key và cập nhật đồng thời"
category: "Messaging"
tags: ["messaging", "kafka", "ordering", "partitioning", "concurrency"]
description: "Theo dõi thứ tự của một thực thể qua producer, partition và worker; hiểu giới hạn của key, xử lý cập nhật song song bằng version, và biết khi nào phải chờ sự kiện còn thiếu."
updated: 2026-11-18
translationKey: "messaging/event-ordering-partition-keys-and-concurrency"
draft: false
---

Một đơn hàng vừa được tạo rồi bị hủy. Producer phát `OrderCreated` trước `OrderCanceled`, nhưng consumer lại hoàn tất xử lý `OrderCanceled` trước. Đơn hàng chưa tồn tại trong projection, vậy đây là event sai hay chỉ là event đến trước phần còn lại của lịch sử?

Muốn trả lời, ta cần phân biệt thứ tự trong log, thứ tự nghiệp vụ của từng đơn hàng và thứ tự mà các worker hoàn tất. Kafka có thể giữ một số thứ tự ở ranh giới partition; nó không tự suy ra quan hệ nhân quả trong nghiệp vụ, cũng không ngăn ứng dụng tự đảo thứ tự khi xử lý song song.

## 1. “Đúng thứ tự” cần nói rõ thứ tự nào

Một event có thể mang nhiều thứ tự khác nhau:

- **Thứ tự nghiệp vụ**: quy tắc của domain nói bước nào phải xảy ra trước, chẳng hạn tạo đơn trước khi hủy đơn.
- **Thứ tự ghi vào log**: vị trí các record được append vào một partition.
- **Thứ tự thời gian**: timestamp của event cho biết nó được cho là xảy ra lúc nào.
- **Thứ tự hoàn tất**: thứ tự các worker kết thúc việc xử lý.

Bốn thứ tự này có thể trùng nhau, nhưng không mặc nhiên trùng. Ví dụ, log có `OrderCreated` ở offset 40 và `OrderCanceled` ở offset 41; một worker xử lý offset 41 nhanh hơn worker đang xử lý offset 40. Log vẫn nguyên thứ tự, còn projection có thể nhận hiệu ứng theo thứ tự ngược.

Vì vậy, câu “Kafka giữ thứ tự” chưa đủ để chứng minh rằng một quy tắc nghiệp vụ được giữ đúng. Ta phải chỉ ra thứ tự nào cần bảo toàn và ranh giới nào chịu trách nhiệm bảo toàn nó.

## 2. Một partition có thứ tự; nhiều partition không có thứ tự chung


Trong cùng một Kafka partition, record có offset tăng dần và consumer đọc chúng theo thứ tự offset. Offset có nghĩa trong partition đó; offset 40 của partition P0 không thể đem so với offset 40 của P1 để biết event nào xảy ra trước.

Nếu một chủ đề có nhiều partition, consumer có thể đọc các partition đồng thời. Không có một thứ tự toàn cục do broker cấp giữa mọi record của chủ đề. Muốn ứng dụng xử lý nhiều luồng theo một trục thời gian, ứng dụng cần chọn một timestamp và một lịch xử lý; đây là bài toán riêng với thứ tự log. Chương 6 của *Building Event-Driven Microservices* dùng ví dụ tiền gửi và rút tiền: duyệt luân phiên hai partition có thể áp dụng giao dịch sai trình tự thời gian. Bài W193, “Event time, processing time và watermark”, sẽ giải thích sâu hơn cách chọn thời gian và giới hạn của cách sắp lịch đó.

Thứ tự partition không tự tạo thứ tự giữa hai topic. Trong ví dụ sách về join lịch sử, mỗi stream có thể giữ thứ tự nội bộ nhưng processor vẫn phải chọn thứ tự xen kẽ giữa chúng; nếu lựa chọn đó tùy thuộc lịch chạy, cùng input có thể tạo output khác nhau. Chọn một lịch theo event timestamp giúp đưa ra kết quả nhất quán hơn, nhưng timestamp lệch hoặc đến muộn vẫn làm nó thành một chính sách có giả định, không phải causal order.

## 3. Partition key gom các event liên quan về cùng nơi

Một **partition key** trả lời câu hỏi “những record nào cần được đặt cùng partition để xử lý gần nhau?”. Với event của đơn hàng, key có thể là `order_id`; với số dư tài khoản, có thể là `account_id`.

Trong cách partition mặc định của Kafka, các record có cùng key được gửi tới cùng partition. Consumer của partition đó có thể đọc log theo offset, vì thế key là cách phổ biến để giữ thứ tự log của một thực thể trong cùng một chủ đề. [Tài liệu Kafka](https://kafka.apache.org/intro/) mô tả cả hai phần: key ảnh hưởng việc chọn partition, còn thứ tự được bảo đảm trong một topic-partition.

```mermaid
flowchart LR
    A[Order 8f2: Created v41] --> K[Partition theo order_id]
    B[Order 8f2: Canceled v42] --> K
    K --> P[Partition P2: offset 40 → 41]
    P --> S[Xử lý tuần tự theo order]
    P0[Order khác] --> W[Worker khác có thể chạy song song]
```

Key cần đại diện cho đúng ranh giới của invariant. Nếu quy tắc yêu cầu mọi thay đổi số dư của một tài khoản có cùng thứ tự, key theo `account_id` hợp lý hơn key theo `transaction_id`: mỗi transaction ID khác nhau sẽ tách các cập nhật của cùng tài khoản ra nhiều partition.

Key không tự tạo ra thứ tự nghiệp vụ trước lúc append. Nó chỉ định nơi record được ghi. Nếu hai producer phát event của cùng đơn hàng đồng thời, broker sẽ có một thứ tự append cụ thể, nhưng thứ tự đó có thể không phản ánh quan hệ nhân quả mà domain mong muốn.

## 4. Thứ tự theo một key không phải thứ tự giữa nhiều chủ đề

Cùng một key trong cùng topic thường đi tới cùng partition. Nhưng nếu `OrderCreated` được ghi vào topic A còn `OrderCanceled` ghi vào topic B, mỗi topic có partition và offset riêng. Hai offset đó không tạo thành một đồng hồ chung.

Nếu consumer cần một lịch phối hợp giữa nhiều input, nó phải dùng thông tin bổ sung như event time, số thứ tự do domain cấp hoặc một cơ chế phối hợp khác. Event time hữu ích khi câu hỏi là “event nào được cho là xảy ra trước?”; version hữu ích khi câu hỏi là “thay đổi nào của thực thể đứng trước thay đổi nào?”. Chúng không thể thay thế lẫn nhau trong mọi workflow.

## 5. Partition key tạo đánh đổi giữa thứ tự và độ song song

Khi mọi event của một thực thể vào một partition, consumer có thể xử lý chúng theo một chuỗi ổn định. Nhưng nếu một key quá nóng, các event của key đó vẫn phải đi qua cùng một đường xử lý và có thể trở thành điểm nghẽn.

Tăng số worker không làm một partition được xử lý đồng thời theo cùng thứ tự một cách tự động. Một consumer group thường gán mỗi partition cho một consumer instance tại một thời điểm; số partition và phân bố tải giới hạn mức song song hữu ích. Bên trong một instance, code vẫn có thể đẩy record vào worker pool và làm đảo thứ tự hoàn tất.

Chọn key vì thế là quyết định về **đơn vị cần nhất quán**, không chỉ là cách chia đều bytes. Nếu mọi cập nhật của một cửa hàng phải cùng thứ tự, key theo cửa hàng giữ invariant đó nhưng cũng khiến cửa hàng lớn thành key nóng. Chia nhỏ key giúp tăng song song, đổi lại phải phối hợp khi cập nhật cùng invariant.

Figure 3.11 trong *Microservices Patterns* minh họa cách dùng shard key để thực hiện quyết định này: sender đặt `orderId` trong header, broker định tuyến message vào shard tương ứng, rồi gán shard cho một receiver trong nhóm consumer. Các event của cùng đơn hàng đi cùng shard để consumer đọc theo thứ tự của shard đó. Phạm vi này không phải thứ tự toàn cục; nó còn giả định broker giữ thứ tự trong shard và handler không tự hoàn tất song song theo thứ tự khác.

## 6. Hai producer có thể tranh nhau thứ tự append

Giả sử service A phát `OrderCreated` sau khi commit đơn hàng; service B nhận lệnh hủy từ một quy trình khác và phát `OrderCanceled`. Cả hai cùng dùng `order_id` làm key nên record vào cùng partition, nhưng hai request có thể đi qua mạng với độ trễ khác nhau. Thứ tự partition phản ánh record được append theo thứ tự nào; nó không biết rằng một thao tác phụ thuộc vào thao tác kia trong database hay trong domain.

Nếu thứ tự là quan trọng, hãy giao quyền phát các thay đổi của một thực thể cho một chủ sở hữu có thể tạo sequence đáng tin, hoặc mang theo version/sequence được cấp tại nơi quyết định trạng thái. Đừng dùng đồng hồ của hai producer để tự kết luận quan hệ nhân quả: đồng hồ có thể lệch, bước đồng bộ có thể gián đoạn và NTP chỉ ước lượng độ lệch trong một hệ thống đo lường. [RFC 5905](https://www.rfc-editor.org/rfc/rfc5905.html) mô tả các giá trị offset, delay và error liên quan đến đồng bộ NTP; đồng bộ đồng hồ không biến chúng thành bộ đếm version của domain.

## 7. Worker pool có thể phá thứ tự mà log đã giữ

Một consumer có thể poll theo offset 40, 41, 42 rồi gửi cả ba record cho ba worker. Nếu worker của 41 kết thúc trước worker của 40, downstream nhận hiệu ứng không còn theo thứ tự log. Đây là thay đổi do thiết kế xử lý, không phải do log tự đảo.

Các cách thường dùng để giữ thứ tự đúng phạm vi:

- xử lý tuần tự mỗi partition nếu mọi record trong partition phụ thuộc lẫn nhau;
- dùng một hàng đợi/luồng thực thi tuần tự cho mỗi entity key, nhưng cho các key khác nhau chạy đồng thời;
- mang sequence/version và chỉ áp dụng thay đổi khi sequence hợp lệ;
- nếu xử lý song song, chỉ commit tới tiền tố offset mà mọi record trước đó đã hoàn tất an toàn.

Mỗi cách có chi phí: xử lý tuần tự làm tăng thời gian chờ; một luồng cho mỗi key dùng thêm state và cần quản lý vòng đời; version không tự khôi phục phần dữ liệu còn thiếu. Bài [Delivery, ordering và hoàn tất nghiệp vụ](/vi/notes/messaging/message-delivery-ordering-and-processing/) giải thích checkpoint, rebalance và vì sao commit vượt qua một record chưa hoàn tất có thể làm mất cơ hội xử lý lại.

Kafka Streams cho thấy ranh giới này cụ thể hơn: hệ thống xử lý xong một event đã chọn qua subtopology trước khi chuyển sang event tiếp theo. Repartition có thể chia topology thành nhiều subtopology; mỗi phần xử lý tuần tự theo chiều sâu chuỗi event của mình, còn các subtopology độc lập có thể chạy song song. Đây là thiết kế riêng của engine được sách mô tả, không phải bảo đảm rằng mọi worker pool của consumer đều giữ thứ tự partition.

## 8. Event ID và version trả lời hai câu hỏi khác nhau

**Event ID** giúp nhận ra hai lần giao là cùng một event để tránh áp dụng trùng. **Version của entity** cho biết event thuộc vị trí nào trong chuỗi thay đổi của thực thể. Chúng giải quyết hai vấn đề khác nhau: deduplication không tự sắp đúng thứ tự, còn version không nhất thiết nhận ra cùng một event đã được gửi lặp.

Ví dụ, một projection đang ở version 41 nhận version 42 hai lần. Event ID có thể loại lần giao thứ hai; version cũng cho biết projection đã cập nhật tới đâu. Nếu projection ở version 40 mà nhận version 42, nó biết đang thiếu một bước nếu mỗi event là một chuyển trạng thái cần áp dụng.

Bài [Consumer idempotency, inbox và side effect](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/) tập trung vào identity và tác dụng lặp. Ở đây ta dùng version để làm rõ thứ tự của entity, không thay thế cơ chế idempotency.

## 9. Version tăng dần phải được cấp ở nơi hiểu nghiệp vụ

Một version có ích khi nó phản ánh thứ tự được chủ sở hữu dữ liệu quyết định: ví dụ `entity_version = 42` được cấp cùng lúc đơn hàng chuyển sang trạng thái mới. Nó nên tăng đơn điệu theo từng entity, không phải một bộ đếm toàn hệ thống nếu ta chỉ cần thứ tự trong entity đó.

Timestamp không phải version. Nhiều event có thể cùng thời điểm; đồng hồ có thể lệch; và sự kiện được ghi sau có thể mô tả một thay đổi đã xảy ra trước. Sequence 42 rồi 43 cho biết thứ tự do nguồn quy định, trong khi `occurred_at` giúp phân tích thời điểm nghiệp vụ.

Version cũng phải có phạm vi rõ: entity nào, ai cấp, có thể reset không, và có duy nhất theo entity không. Nếu hai writer cùng cấp `42` độc lập, con số ấy không phân xử được ai mới hơn. Cần một nguồn cấp sequence thống nhất, compare-and-set, hoặc cơ chế phối hợp tương ứng với ranh giới ghi.

## 10. Cập nhật snapshot và event dạng delta cần xử lý version khác nhau

Nếu record là một **snapshot đầy đủ** của trạng thái entity ở version 42, projection có thể áp dụng nó khi `42 > current_version`; snapshot version 41 đến sau có thể bị bỏ qua vì không làm mất thông tin cần có trong trạng thái mới nhất.

Nếu record là một **delta** như “trừ 10 đô”, bỏ qua delta cũ chỉ vì có một version cao hơn có thể làm sai kết quả. Với delta, consumer thường cần áp dụng đủ từng bước đúng một lần theo sequence, hoặc dựng lại state từ nguồn có thẩm quyền. Nếu đang ở version 40 và thấy version 42, consumer nên nhận ra gap, giữ chờ/retry hoặc đọc bù version 41 thay vì giả định rằng 42 đã chứa tác dụng của 41.

Quy tắc “chỉ nhận version lớn hơn” vì thế chỉ đúng khi semantics của payload cho phép thay thế state. Nó không phải quy tắc chung cho mọi event.

## 11. Đừng dùng timestamp để giả làm quan hệ nhân quả

Timestamp trả lời gần đúng “event được gắn với mốc thời gian nào?”. Nó không nhất thiết trả lời “event nào đã gây ra event kia?”. Hai hệ thống đồng bộ NTP vẫn có độ trễ và sai số đo; một producer mất kết nối có thể gửi lại sau những event mới hơn dù timestamp cũ hơn.

Trong Kafka Streams, stream time là thời gian được suy ra từ timestamp của record và tiến theo dữ liệu; các phép tính phụ thuộc thời gian dùng nó theo ngữ nghĩa cấu hình. Tài liệu Kafka 4.4 phân biệt event time, processing time và ingestion time, đồng thời lưu ý rằng stream time chỉ tiến khi record tới. Vì thế, event time hợp với cửa sổ phân tích theo lúc sự việc xảy ra; version hợp với thứ tự cập nhật entity; offset hợp với vị trí đã đọc trong một partition.

DDIA mở rộng ranh giới này: một **total order** là thứ tự của mọi event trong phạm vi được chọn; quyết định nó bằng total-order broadcast tương đương giải bài toán consensus. Các giao thức consensus thường cần một node đủ năng lực nhận và sắp cả luồng, nên throughput bị giới hạn bởi node đó. Chia log thành nhiều shard làm mất thứ tự chung giữa shard; đặt hệ thống ở nhiều vùng thường tạo leader riêng để tránh phối hợp liên vùng trên từng event; các microservice độc lập và client làm việc offline cũng không có một thứ tự chung sẵn có. Vì vậy, total order không phải mục tiêu mặc định: nó có chi phí phối hợp và phạm vi phải nói rõ.

## 12. Khi nhiều input cùng ảnh hưởng một kết quả, cần một lịch xử lý có chủ đích


Chương 6 của *Building Event-Driven Microservices* dùng Figure 6-2 để minh họa: một tài khoản nhận **$10 ở event time 10**, nhận thêm **$20 ở event time 100**, rồi rút **$25 ở event time 120**. Nếu xử lý theo thời gian, hai khoản gửi được áp dụng trước và số dư còn $5. Một bộ xử lý luân phiên partition có thể đọc $10, rồi khoản rút $25, rồi mới đọc khoản gửi $20; số dư tạm xuống −$15 và hệ thống tính phí thấu chi dù thứ tự nghiệp vụ đúng không tạo ra kết quả đó.

Event scheduling chọn record kế tiếp từ nhiều partition input; cách thường gặp là lấy timestamp cũ nhất trong các partition đang được gán. Nhiều stream-processing framework có sẵn scheduler, nhưng consumer đơn giản thường không có. Service cần tự xác định liệu thứ tự event có làm đổi nghiệp vụ hay không; nếu có, scheduler phải nằm rõ trong thiết kế.

Lịch đó cần timestamp có ý nghĩa, và vẫn chỉ cho kết quả tốt nhất có thể khi event đến trễ, partition backlog khác nhau hoặc producer mất kết nối. Một số framework cho phép scheduler tùy chỉnh; ví dụ sách nêu `MessageChooser` của Apache Samza, có thể ưu tiên stream, wall-clock time, event time, metadata hoặc nội dung event. Các lựa chọn dựa vào giờ hiện tại hay dữ liệu ngoài có thể làm replay không tái tạo được kết quả cũ. Những giới hạn của watermark và late event thuộc bài W193; ảnh hưởng của replay thuộc bài W197, “Determinism và tái xử lý”.

Chương 13 của DDIA chuyển câu hỏi từ “có một thứ tự chung không?” sang “hai event có phụ thuộc nhân quả vào nhau không?”. Ví dụ, một người hủy kết bạn rồi mới đăng tin nhắn; người vừa bị xóa không nên nhận thông báo cho tin đó. Nếu trạng thái quan hệ và tin nhắn nằm ở hai hệ thống, consumer có thể thấy `MessageSent` trước `Unfriended` rồi gửi nhầm thông báo. Logical timestamp có thể biểu diễn quan hệ thứ tự mà không cần đồng bộ wall clock, nhưng dữ liệu vẫn có thể được giao sai thứ tự và cần mang thêm metadata. Một cách khác là event mới ghi lại ID của trạng thái hoặc event mà người dùng đã thấy trước khi quyết định; consumer dùng dependency này để biết việc nào phải hoàn tất trước. Merge state có thể giải quyết hai bản cập nhật xung đột, nhưng không thu hồi được email hay thông báo đã gửi. Sách lưu ý không có một lời giải đơn giản phù hợp cho mọi workflow.

Trong một topic, log giữ thứ tự trong từng partition; với các stream khác nhau hoặc shard khác nhau, thường không có một thứ tự tổng thể. Vì vậy, profile update và activity event gần như đồng thời có thể được join với phiên bản profile khác nhau tùy lịch xử lý. Nếu kết quả lịch sử phải xác định, hãy giữ version/thời gian hiệu lực của dimension hoặc ghi giá trị cần dùng vào event; khi đó đổi lại có thể phải giữ các phiên bản cũ thay vì compact chúng. Bài [stream join, enrichment và state](/vi/notes/messaging/stream-joins-enrichment-and-state/) đi sâu vào as-of join và chi phí state.

Chương 13 của DDIA chuyển từ “có thứ tự chung không?” sang câu hỏi cụ thể hơn: hai event có phụ thuộc nhân quả không? Ví dụ, một người hủy kết bạn rồi gửi lời phàn nàn cho bạn bè còn lại; người yêu cũ không nên nhận thông báo vì quan hệ đã bị gỡ trước lúc gửi. Nếu trạng thái kết bạn và message nằm ở hai hệ thống, consumer có thể thấy `MessageSent` trước `Unfriended` và gửi nhầm thông báo. Timestamp logic có thể đặt các event vào một thứ tự mà không cần đồng bộ clock, nhưng consumer vẫn có thể nhận chúng sai thứ tự và phải mang thêm metadata. Một lựa chọn khác là ghi vào event sau định danh của trạng thái/event mà người dùng đã thấy trước khi quyết định; consumer có thể dùng dependency đó để biết điều kiện nào phải hoàn tất. Conflict resolution có thể giúp hợp nhất state bị cập nhật khác thứ tự, nhưng không thể thu hồi một email hoặc notification đã gửi. Sách ghi nhận chưa có lời giải đơn giản áp dụng cho mọi workflow.

## 13. Phân biệt event đến trễ với event sai

Một event đến sau không đồng nghĩa với event vô hiệu. Có thể producer bị ngắt kết nối, một consumer chậm, phân vùng lại tạo chênh lệch thời gian giữa worker, hoặc nguồn vốn đã phát dữ liệu không theo timestamp. “Muộn” luôn phụ thuộc vào consumer và deadline mà nghiệp vụ chấp nhận.

Để xét `OrderCanceled` đến trước `OrderCreated`, kiểm tra ít nhất:

1. `order_id` có đúng là cùng một entity không?
2. Event có `entity_version` hoặc sequence được cấp bởi nguồn có thẩm quyền không?
3. Consumer đã nhận version trước đó chưa, hay có khoảng trống trong sequence?
4. Payload là snapshot có thể thay thế state, hay delta cần áp dụng cùng mọi bước trung gian?
5. Có thể đọc bù/retry, hay quy tắc nghiệp vụ cho phép trạng thái này xuất hiện trước?

Nếu sequence chỉ ra `Created v41` bị thiếu còn `Canceled v42` phụ thuộc vào nó, giữ `v42` để chờ hoặc lấy bù thường an toàn hơn việc đánh dấu dữ liệu sai ngay. Nếu event version cao hơn là snapshot đầy đủ và nguồn cho phép, projection có thể cập nhật theo snapshot rồi bỏ qua snapshot cũ. Câu trả lời đến từ semantics và dữ kiện của nguồn, không chỉ từ thứ tự đến.

Chương 6 của *Building Event-Driven Microservices* làm rõ rằng late là deadline của consumer: một service có thể xem mọi event sai thứ tự là late, service khác vẫn chấp nhận event cũ trong nhiều giờ. Với watermark, operator xét event có timestamp sớm hơn mốc đã phát; với stream time, operator xét timestamp có nằm sau thời điểm tiến độ của task đã vượt qua hay chưa. Hai engine có thể áp dụng chính sách khác nhau, nên “đến sai thứ tự” không tự làm event trở thành dữ liệu vô hiệu.

Broker outage tạo thêm một ranh giới cần phân biệt: producer có thể đã tạo các event theo thời gian tăng dần nhưng chưa publish được vì mất kết nối, trong khi một input khác vẫn giúp consumer tiến lên. Khi gửi lại sau reconnect, thứ tự bên producer vẫn đúng nhưng event có thể đã muộn đối với tiến độ live của consumer. Timeline chi tiết nằm ở bài [event time và watermark](/vi/notes/messaging/event-time-processing-time-and-watermarks/); ở đây điều cần giữ là “thứ tự producer phát” không đồng nghĩa với “event đến trước khi consumer chốt”.

## 14. Đổi key hoặc topology có thể thay đổi ranh giới thứ tự

Nếu code đổi cách tạo key, partitioner, số partition hoặc luồng repartition, cùng một entity có thể đi theo đường xử lý khác. Một luồng cũ có thể còn event đang chờ trong khi luồng mới đã nhận event tiếp theo. Trong giai đoạn chuyển đổi, cần quyết định cách drain/cutover, cách nhận diện epoch/sequence và nơi xử lý record đến muộn.

Không phải mọi thay đổi số partition đều làm hỏng ứng dụng; rủi ro phụ thuộc partitioner, luồng dữ liệu cũ/mới và điều kiện invariant. Bài [Delivery, ordering và hoàn tất nghiệp vụ](/vi/notes/messaging/message-delivery-ordering-and-processing/) đã giải thích chi tiết hơn tác động của đổi key hoặc số partition tới đường đi của entity.

Chương 6 minh họa thêm một nguồn sai thứ tự: khi repartition theo key, các instance có stream time riêng và không đồng bộ với nhau. Trong Figures 6-8/6-9, instance nhanh hơn chỉ một chút nhưng các event thời điểm 90 và 95 vẫn xuất hiện sai thứ tự trên stream sau repartition; partition lệch kích thước, tốc độ xử lý khác nhau và backlog lớn làm chênh lệch nặng hơn. Producer một luồng thường không tự đảo thứ tự nếu nguồn của nó đã có thứ tự. Vì thế, repartition nhóm cùng key lại với nhau nhưng không tạo một clock hoặc thứ tự tổng thể giữa các instance.

## 15. Chọn cơ chế theo invariant cần giữ

| Nhu cầu | Cơ chế có thể phù hợp | Giới hạn cần nhớ |
| --- | --- | --- |
| Giữ thứ tự log của một entity trong một topic | Key ổn định theo entity, cùng partition | Không tạo thứ tự toàn cục và không biết quan hệ nhân quả trước khi append |
| Chạy nhiều entity đồng thời | Tuần tự mỗi key, song song giữa key | Cần quản lý hàng đợi, backpressure và key nóng |
| Bỏ qua bản snapshot cũ | Version tăng dần và điều kiện chỉ ghi version mới hơn | Không phù hợp để bỏ delta hoặc bước chuyển trạng thái bị thiếu |
| Phát hiện event thiếu giữa chuỗi | Sequence liên tục, gap detection, retry/repair | Cần nơi authoritative để lấy lại phần bị thiếu |
| Sắp lịch nhiều input theo thời gian | Event-time scheduler và chính sách late data | Timestamp có sai số; phải đánh đổi latency, state và completeness |
| Chống áp dụng lặp | Event ID, inbox hoặc thao tác idempotent | Không tự sửa thứ tự và không chứng minh đã nhận đủ event |

## 16. Theo dấu một lần hủy đơn đến sớm

Giả sử nguồn đơn hàng cấp sequence liên tục:

| Sequence | Event | Ý nghĩa |
| ---: | --- | --- |
| 41 | `OrderCreated` | Đơn hàng tồn tại ở trạng thái `pending` |
| 42 | `OrderCanceled` | Đơn hàng chuyển từ `pending` sang `canceled` |

Consumer nhận `OrderCanceled v42` nhưng chưa có đơn hàng. Nó không thể kết luận ngay rằng event sai. Version 42 gợi ý rằng một trạng thái hoặc bước trước đang thiếu, còn payload và hợp đồng cho biết có thể áp dụng snapshot hay phải xử lý cả chuỗi.

Nếu `OrderCanceled` là delta phụ thuộc vào `OrderCreated`, consumer giữ record, retry hoặc đọc bù version 41. Khi đủ hai version, nó áp dụng theo thứ tự và commit checkpoint sau khi hoàn tất an toàn. Nếu version 42 là snapshot đầy đủ có trạng thái cuối và nguồn xác nhận semantics đó, projection có thể ghi snapshot 42; khi snapshot 41 đến sau, điều kiện version ngăn nó ghi đè trạng thái mới.

Nếu bỏ `entity_version` và chỉ nhìn timestamp, consumer có thể vẫn đoán event nào cũ hơn, nhưng không biết chắc thứ tự nghiệp vụ hay có event nào bị mất. Đó là lý do version cần đến từ nơi quản lý thay đổi, còn timestamp được giữ cho câu hỏi về thời gian.

## 17. Tự kiểm tra: event đến trước có phải event sai?

Một đơn hàng hiện ở version 12. Consumer nhận `OrderAddressChanged` version 14, rồi version 13 đến muộn. Payload version 14 chỉ chứa địa chỉ mới; payload version 13 chứa một delta cập nhật ghi chú. Có thể bỏ qua version 13 vì nó cũ hơn không?

**Không thể trả lời chỉ bằng cách so số.** Version 14 có thể thay thế snapshot địa chỉ, nhưng version 13 chứa một thay đổi độc lập mà version 14 không bao gồm. Consumer cần biết version là sequence của toàn entity hay chỉ một nhóm trường, payload có bao gồm thay đổi trước đó không, và có thể đọc bù phần thiếu không. Nếu sequence toàn entity liên tục, thấy 14 khi đang ở 12 là gap; consumer nên giữ hoặc sửa gap trước khi xác nhận hoàn tất. Nếu các field có luồng version độc lập, hợp đồng phải nói rõ cách ghép chúng. Version chỉ có ý nghĩa trong phạm vi được định nghĩa.

## 18. Tóm lại: giữ thứ tự ở đúng ranh giới

Partition key giữ event của cùng entity gần nhau và cho phép consumer dựa vào thứ tự offset trong một partition. Nó không tự sắp hai producer theo quan hệ nhân quả, không tạo thứ tự chung cho nhiều topic và không ngăn worker pool hoàn tất ngược.

Muốn cập nhật đúng, hãy định nghĩa invariant, chọn key theo entity chịu invariant, cấp sequence/version tại nguồn có thẩm quyền, giữ song song ở phạm vi không xung đột và xử lý gap theo semantics của payload. Dùng event time cho câu hỏi về thời điểm, offset cho vị trí trong log và version cho thứ tự do domain quy định.

## Nguồn đọc và phạm vi

- *Designing Data-Intensive Applications*, 2nd edition, Chapter 13, “A Philosophy of Streaming Systems,” PDF pp.566–568: limits of total ordering, total-order broadcast and consensus, and causal dependencies across independently stored relationships and messages. The book’s unfriend/message example distinguishes preserving causal dependencies from asking every event to share a global order.
- *Building Event-Driven Microservices*, chương 6, “Deterministic Stream Processing”, PDF tr. 107–127: timestamp, event scheduling qua nhiều input, giới hạn thứ tự partition, out-of-order/late events, repartitioning và lỗi kết nối. Những chi tiết về watermark, window, late-event policy và replay được định tuyến tới các bài chuyên sâu liên kết trong nội dung.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chương 3, mục 3.3.5, PDF pp.124–125, Figure 3.11: competing receivers tăng khả năng xử lý song song; shard key định tuyến event của cùng entity tới một partition và receiver, trong phạm vi thứ tự của partition đó.
- [Apache Kafka: Introduction](https://kafka.apache.org/intro/): key, partition và thứ tự trong topic-partition.
- [Apache Kafka 4.4: Core Concepts](https://kafka.apache.org/44/streams/core-concepts/): event/processing/ingestion time, stream time và windowing.
- [RFC 5905: Network Time Protocol Version 4](https://www.rfc-editor.org/rfc/rfc5905.html): cách NTP ước lượng clock offset, delay và sai số.

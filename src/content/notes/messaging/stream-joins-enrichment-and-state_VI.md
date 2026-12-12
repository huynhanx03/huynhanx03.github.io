---
title: "Stream join, enrichment và state"
category: "Messaging"
tags: ["messaging", "stream-processing", "joins", "enrichment", "state"]
description: "Phân biệt join hai stream với tra cứu bảng trạng thái; chọn khóa, giới hạn thời gian và state để làm giàu dữ liệu mà vẫn kiểm soát độ trễ, độ đúng và chi phí."
updated: 2026-11-29
translationKey: "messaging/stream-joins-enrichment-and-state"
draft: false
---

Một cửa hàng ghi đơn hàng vào một stream, còn kết quả thanh toán đi vào stream khác. Hai event cùng nói về một giao dịch nhưng hiếm khi đến máy xử lý đúng cùng lúc: đơn có thể tới trước vài giây, khoản thanh toán tới sau vài phút, hoặc một nguồn bị mất kết nối rồi gửi bù dữ liệu cũ. Nếu nối theo thứ tự máy nhận, ta có thể bỏ lỡ một cặp vốn khớp theo thời gian nghiệp vụ. Nếu giữ mọi event vô hạn để chờ, bộ nhớ và ổ đĩa sẽ phình ra.

Để thiết kế phép nối (**join**) đúng, cần trả lời ba câu hỏi: hai bản ghi khớp theo khóa nào, thời gian nào khiến chúng có liên quan, và hệ thống giữ state bao lâu để chờ phần còn lại? Câu trả lời khác nhau tùy ta đang nối hai lịch sử event, tra một event vào bảng trạng thái, hay duy trì phép nối giữa hai bảng đang đổi.

Bài này dựa trên [event time và watermark](/vi/notes/messaging/event-time-processing-time-and-watermarks/) và bài [window, aggregation và kết quả đến muộn](/vi/notes/messaging/windows-aggregation-and-late-results/). Hai bài trước giải thích thời gian và cửa sổ; ở đây ta dùng chúng để ghép những sự kiện có liên quan mà không giữ dữ liệu quá mức cần thiết.

## 1. Join là quyết định về ý nghĩa dữ liệu trước khi là một lời gọi API

Giả sử có một `OrderCreated` và một `PaymentCaptured`. Ghép chúng chỉ vì cả hai cùng thuộc về khách hàng `customer-17` là sai nếu khách đó đang có nhiều đơn hàng. Ta cần xác định quan hệ nghiệp vụ thật sự: payment nào thanh toán cho order nào, hay event nào cập nhật hồ sơ của cùng một user.

Join sai khóa có thể chạy rất nhanh nhưng tạo kết quả sai. Join đúng khóa nhưng thiếu quy tắc thời gian có thể ghép một lần thanh toán cũ với đơn mới. Join đúng cả khóa lẫn thời gian nhưng xóa state quá sớm thì bỏ lỡ cặp hợp lệ. Vì vậy, hãy viết hợp đồng dữ liệu trước: định danh của quan hệ, khoảng thời gian chấp nhận, hành vi khi thiếu phía còn lại, và cách biểu diễn kết quả cập nhật.

## 2. Stream giữ lịch sử thay đổi; table cho biết trạng thái hiện tại

Một **stream** thường giữ các event đã xảy ra: user đổi địa chỉ, order được tạo, payment được capture. Một **table** là phép chiếu (**materialized view**) của những thay đổi ấy: với mỗi key, nó giữ giá trị hiện được xem là mới nhất. Bài [stream và event khác nhau thế nào](/vi/notes/messaging/messages-commands-events-and-contracts/) đi sâu hơn vào hợp đồng của từng message.

Trong mô hình khái niệm, event stream không có điểm kết thúc cố định: record mới tiếp tục đến. Các event có thứ tự, nhưng với Kafka thứ tự chắc chắn chỉ nằm trong một partition; hai partition không tạo thành một lịch sử toàn cục. Event bất biến theo ý nghĩa nghiệp vụ: nếu địa chỉ đổi từ A sang B rồi quay lại A, ta ghi các lần đổi chứ không viết lại event cũ. Stream có thể được phát lại để dựng một projection khác, miễn lịch sử còn trong retention hoặc có bản archive. Đây là khả năng replay hữu hạn theo chính sách lưu dữ liệu, không phải lời hứa giữ event vĩnh viễn.

Ta có thể xây table bằng cách lần lượt áp dụng các thay đổi trong stream vào một state store. Chẳng hạn `customer-17 → địa chỉ A`, rồi `customer-17 → địa chỉ B`: stream vẫn kể cả hai lần đổi; table hiện tại chỉ trả địa chỉ B. Một **changelog** ghi lại thay đổi của state store để trạng thái có thể được dựng lại; nó không biến mọi table lookup thành một phép join theo event time.

Đừng dùng **materialized state** và **state store** như hai tên cho cùng một thứ. Materialized state là phần dữ liệu logic đã được chiếu từ event; state store là nơi tiến trình giữ business state và các phép tính trung gian để đọc, cập nhật hoặc tiếp tục join. Một state store có thể chứa materialized view, nhưng một từ nói về nội dung cần có, từ còn lại nói về nơi và cơ chế giữ nội dung đó.

Ta còn phải chọn state được đặt ở đâu. **State cục bộ** giúp processor đọc nhanh vì dữ liệu nằm gần task, nhưng dung lượng bị giới hạn bởi tài nguyên của instance và phải nghĩ tới việc phục hồi khi máy hỏng hoặc task chuyển chỗ. Biến chỉ nằm trong RAM mất khi process dừng; local state store bền hơn có thể còn trên đĩa nhưng vẫn cần cơ chế restore khi mất node. **State bên ngoài** có thể được nhiều instance truy cập và mở rộng riêng, đổi lại mỗi lần đọc cần mạng, phụ thuộc vào độ sẵn sàng của datastore và phải xử lý chuyện dữ liệu stale hoặc cập nhật đồng thời. Cache cục bộ giúp giảm round trip nhưng tạo thêm một bản sao cần đồng bộ. Bài [state store, checkpoint và recovery](/vi/notes/messaging/state-stores-checkpoints-and-recovery/) đi sâu vào việc giữ và dựng lại state.

Ví dụ kho giày giúp thấy rõ stream và table bổ sung cho nhau. Mỗi dòng của stream là một thay đổi; áp dụng lần lượt các dòng sẽ tạo ra bảng tồn kho hiện tại:

| Thay đổi được áp dụng | Giày đỏ | Giày xanh | Giày xanh lá |
| --- | ---: | ---: | ---: |
| Nhập 300 đôi mỗi màu | 300 | 300 | 300 |
| Bán một đôi xanh | 300 | 299 | 300 |
| Bán một đôi đỏ | 299 | 299 | 300 |
| Trả lại một đôi xanh | 299 | 300 | 300 |
| Bán một đôi xanh lá | 299 | 300 | 299 |

Bảng trả lời “hiện còn bao nhiêu đôi mỗi màu?”; stream cho ta biết đã có những lần bán, trả nào và vì sao tồn kho đổi. Muốn biến table thành stream, CDC ghi lại các thao tác insert, update và delete mà database thực hiện. Bản ghi CDC là lịch sử thay đổi trạng thái; nó không mặc nhiên có cùng ý nghĩa với event nghiệp vụ do ứng dụng phát ra.

Phân biệt này dẫn tới ba phép nối có hành vi khác nhau:

| Đầu vào | Câu hỏi | Kết quả thường mang ý nghĩa |
| --- | --- | --- |
| Stream + stream | Hai event trong lịch sử có cùng quan hệ và đủ gần nhau về thời gian không? | Một event kết quả cho từng cặp khớp |
| Stream + table | Khi event này được xử lý, giá trị hiện có cho key của nó là gì? | Event được làm giàu bằng snapshot đang có |
| Table + table | Với state hiện tại của hai phía, kết quả join hiện tại là gì? | Một bảng kết quả tiếp tục phát sinh thay đổi |

Tên API khác nhau theo engine, nhưng câu hỏi dữ liệu phía sau là điều ta cần hiểu trước.

## 3. Chọn grain và join key trước khi chọn thuật toán

**Grain** nói mỗi dòng/event đại diện cho một sự việc nào. Nếu một dòng là một lần thanh toán, key nối đến đơn hàng thường là `order_id`; nếu một dòng là một lần truy cập, key có thể là `user_id` để tra hồ sơ user. Key phải diễn tả quan hệ ta muốn giữ, không chỉ là một trường xuất hiện ở cả hai nơi.

Giả sử `customer-17` có order `o-41` và `o-42`, cùng lúc có payment cho cả hai. Join theo `customer_id` có thể tạo bốn cặp: mỗi order ghép với mỗi payment. Nếu quan hệ đúng là một payment thuộc một order, join theo `order_id` chỉ tạo các cặp cần thiết. Với quan hệ nhiều-nhiều có chủ đích, phải nói rõ vì sao mọi cặp đó đều hợp lệ.

Khi key gồm nhiều phần, hãy tạo biểu diễn chuẩn có cùng quy tắc ở cả hai nguồn, chẳng hạn `(tenant_id, order_id)`. Chuẩn hóa kiểu dữ liệu, khoảng trắng, chữ hoa-thường và cách biểu diễn giá trị thiếu trước khi phân vùng; nếu không, hai key nhìn như nhau với người đọc vẫn có thể khác nhau với máy.

## 4. Phân vùng đồng bộ để hai bản ghi gặp đúng state owner

Trong Kafka Streams, equi-join theo key cần **co-partitioning**: cùng key phải được đưa vào cùng số partition tương ứng và cùng task xử lý. Nếu `order_id=o-41` ở partition 2 của stream order nhưng ở partition 6 của stream payment, task đang giữ order không nhìn thấy payment để ghép.

Co-partitioning thường đòi hỏi cùng số partition và cùng partitioning strategy. Nếu đổi key giữa chừng, framework có thể phải repartition: ghi qua topic trung gian, truyền dữ liệu qua mạng và thêm độ trễ. Repartitioning làm hai phía gặp nhau; nó không sửa một key nghiệp vụ được chọn sai.

Một key cực nóng cũng có thể dồn phần lớn state và công việc vào một partition. Tăng tổng số worker không tự chia được một key đơn lẻ ra nhiều nơi nếu phép tính cần thứ tự hoặc state chung của key đó. Cần cân nhắc shard key, bước tổng hợp thứ hai, hoặc thiết kế quan hệ khác; mỗi lựa chọn có hợp đồng và chi phí riêng.

## 5. Vì sao join hai stream cần giới hạn thời gian?

Sau khi nhận `OrderCreated(o-41)`, hệ thống không biết liệu `PaymentCaptured(o-41)` sẽ tới sau một giây, một ngày hay không bao giờ. Vì hai stream không có điểm kết thúc, nó không thể đợi mãi để khẳng định sẽ không còn đối tác phù hợp.

Với nhiều stream–stream join, miền thời gian hữu hạn là hợp đồng rõ ràng nhất. Một số engine vẫn cho phép regular join không giới hạn; khi đó chúng phải giữ lịch sử cần thiết của hai phía, nên state có thể tăng theo thời gian. Flink SQL mô tả rõ chi phí này và lưu ý TTL có thể làm thay đổi tính đúng của kết quả. Với order tại thời điểm `t_o`, nghiệp vụ có thể quy định payment được tính nếu:

```text
order_id giống nhau
và 0 ≤ payment.event_time - order.event_time ≤ 5 phút
```

Khoảng này vừa nói cặp nào được xem là liên quan, vừa cho engine biết sau mốc nào event cũ không còn có thể khớp với event tương lai theo hợp đồng. Kafka Streams vì lý do đó luôn dùng windowed join cho hai `KStream`; nếu không có biên, join store sẽ tăng mãi. Flink có interval join với khoảng thời gian tương đối quanh timestamp của hai event. Các API không hoàn toàn giống nhau; đừng suy một cấu hình cụ thể từ tên chung “stream join”.

## 6. Time bound là quy tắc nghiệp vụ, không chỉ là giới hạn bộ nhớ

Khoảng năm phút phải đến từ câu trả lời có ý nghĩa: payment hợp lệ có thể xuất hiện muộn tối đa bao lâu sau order? Nếu chọn một phút chỉ vì muốn state nhỏ, hệ thống sẽ bỏ một khoản thanh toán hợp lệ đến ở phút thứ ba. Nếu chọn ba ngày trong khi quy trình luôn hoàn tất trong vài phút, ta giữ state, checkpoint và dữ liệu cũ không cần thiết.

Quan hệ có thể bất đối xứng. Payment có thể tới sau order nhưng không hợp lệ nếu mang event time trước order. Khi đó ta cần khoảng ([t_o, t_o+5m]), không phải chỉ “cách nhau tối đa năm phút”. Một API có thể diễn tả khoảng tương đối bất đối xứng; API khác định nghĩa cửa sổ đối xứng. Luôn kiểm tra biên bao gồm hay loại trừ và dùng timestamp của hai phía theo cách engine quy định.

Time bound cũng không đồng nghĩa với **grace** hoặc thời gian giữ state. Bound xác định hai event có được phép ghép hay không. Grace/lateness quy định engine còn chấp nhận event đến trễ đến đâu sau khi tiến độ event time đã đi qua. Retention xác định dữ liệu vật lý còn được lưu tới khi nào. Chọn chúng cùng nhau để không xóa state trước lúc một cặp hợp lệ còn có thể tới.

## 7. Theo dấu một order và payment qua stream–stream join


Giả sử đơn `o-41` có giá trị 1.200.000 đồng. Quy ước payment hợp lệ có cùng `order_id` và event time từ lúc tạo đơn tới năm phút sau. Dữ liệu minh họa:

| Bản ghi | Key | Event time | Processing time |
| --- | --- | --- | --- |
| `OrderCreated(o-41)` | `o-41` | 10:00:00 | 10:00:01 |
| `PaymentCaptured(o-41)` | `o-41` | 10:03:30 | 10:03:31 |

Khi order đến, join chưa thể phát kết quả; payment chưa xuất hiện. Engine giữ order trong state theo key và timestamp. Khi payment tới, engine tìm các order cùng key nằm trong khoảng hợp lệ rồi phát cặp `(o-41, order, payment)`. Sau đó hai bản ghi có thể được dọn khi không còn event nào được chấp nhận có khả năng khớp với chúng.

Đồng hồ processing time nói payment đến máy lúc 10:03:31. Event time nói nghiệp vụ ghi nhận payment lúc 10:03:30. Nếu payment bị gửi lại sau khi mất kết nối nhưng vẫn có event time hợp lệ, chính sách lateness/grace quyết định nó còn được tham gia phép nối hay không. Chỉ so thứ tự nhận dữ liệu sẽ không trả lời được câu hỏi ấy.

Có thể đo click-through bằng cách giữ riêng stream `Searches` và `Clicks`, rồi ghép theo `session_id` hoặc `user_id` trong khoảng nghiệp vụ cho phép. Figure 14-8 của *Kafka: The Definitive Guide* minh họa cửa sổ năm giây: cùng một key được đưa vào partition tương ứng ở cả hai topic để một task tìm thấy state của hai phía. Năm giây chỉ là ví dụ; cửa sổ thực tế phải phản ánh khoảng thời gian người dùng còn có thể click. Join cũng cần giữ state đủ lâu để xử lý click tới trước search hoặc quyết định rằng một search không có click. Nhét thông tin search vào event click không thể đại diện cho các search chưa từng được click, nên không thay thế join nếu báo cáo cần tính cả những trường hợp đó.
## 8. Một event có thể tạo nhiều cặp nếu mỗi phía có nhiều bản ghi

Join không mặc định là “một order ghép nhiều nhất một payment”. Nếu cùng key và cùng khoảng thời gian có hai payment attempts, mỗi event ở phía này có thể ghép với mọi event phù hợp phía kia. Với `m` order event và `n` payment event cùng key, tối đa có `m × n` cặp nếu mọi timestamp đều nằm trong bound.

Điều đó có thể đúng khi payment attempt, retry hoặc partial capture đều cần được giữ. Nhưng nếu stream payment chứa cả `PaymentAuthorized` lẫn `PaymentCaptured` mà báo cáo chỉ cần capture cuối, hãy lọc hoặc materialize đúng trạng thái trước khi join. Nếu không, output có thể cộng tiền hai lần dù phép join đã làm đúng theo điều kiện key-time.

Hãy định danh kết quả bằng khóa đủ rõ, ví dụ `(order_id, payment_id)`, và quyết định cách xử lý event lặp. “Join thành công” chỉ có nghĩa điều kiện join đã khớp; nó không bảo đảm kết quả duy nhất hoặc nghiệp vụ đã hoàn tất.

## 9. Inner, left và outer trả lời câu hỏi khác nhau

**Inner join** chỉ giữ cặp có cả hai phía. Nếu không có payment trong giới hạn, order không tạo dòng output. Đây phù hợp khi mục tiêu chính là tìm quan hệ đã được xác nhận; nó không phù hợp nếu ta cần một danh sách order đang chờ thanh toán.

**Left join** giữ phía trái kể cả khi chưa tìm thấy phía phải. Trong stream hữu hạn, “chưa tìm thấy” chưa đồng nghĩa “sẽ không bao giờ có”. Engine phải đợi đến khi tiến độ thời gian và grace cho phép kết luận đã hết cơ hội ghép, rồi mới phát `payment = null` theo semantics của API. Nếu phát null ngay, payment hợp lệ tới chậm sau đó có thể tạo một kết quả khác hoặc cần sửa kết quả cũ.

**Outer join** giữ record không khớp từ cả hai phía, nhưng thời điểm phát và cách sửa kết quả vẫn phụ thuộc engine và phiên bản API. Với API Kafka Streams 4.4 mới, left/outer stream join đợi qua grace để tránh phát kết quả unmatched quá sớm; các constructor cũ đã deprecated có thể giữ hành vi eager. Flink DataStream interval join hiện chỉ mô tả inner join. Không được giả định mọi framework dùng cùng loại join, thời điểm phát hoặc cách xử lý event đến muộn.

## 10. Watermark, grace và retention là ba quyết định nối tiếp nhau

Watermark biểu thị tiến độ event time mà engine dùng để suy luận event cũ có thể còn tới hay không. Với join, tiến độ của cả hai input liên quan: một phía chạy nhanh không thể tự kết luận phía kia đã qua vùng thời gian cần ghép nếu input kia còn chậm hoặc tạm im lặng.

Grace/lateness đặt ngân sách nhận dữ liệu đến trễ quanh tiến độ đó. Tăng grace có thể cứu thêm cặp hợp lệ nhưng thường kéo dài thời gian chờ kết quả unmatched và làm state sống lâu hơn. Khi grace hết, event cũ có thể bị loại theo semantics của engine; đó là ranh giới sản phẩm, không phải một sự thật rằng event không quan trọng.

Retention phải đủ để lưu dữ liệu trong toàn vòng đời join mà cấu hình cho phép, gồm bound và phần lateness cần thiết. Nhưng retention dài hơn không tự làm event bị loại bởi grace trở nên hợp lệ. Ngược lại, retention quá ngắn có thể xóa bản ghi trước khi grace kết thúc và khiến phép nối thiếu cặp. Đọc chính xác semantics của engine; Kafka grace dựa trên stream time, còn Flink dùng watermark/event-time theo operator.

## 11. State là bộ nhớ làm việc để tìm counterpart

Một stream–stream join phải nhớ những event chưa thể ghép và thường cả event vừa tới để ghép với nhiều bản ghi đang chờ. Store có thể được tổ chức theo key, timestamp hoặc các cửa sổ; khi event mới tới, engine truy tìm các bản ghi cùng key trong khoảng thời gian phù hợp.

Ước lượng sơ bộ cho một phía là:

```text
state thô ≈ tốc độ event chưa ghép × thời gian chờ × kích thước event
```

Ví dụ, nếu có 500 event chưa khớp mỗi giây, phải giữ 5 phút, và mỗi event chiếm khoảng 1 KB, chỉ payload lý tưởng đã là khoảng 150 MB cho phía đó. Chỉ số, key, serialization, compaction, bản sao và overhead của store làm con số thật lớn hơn; skew có thể khiến một partition lớn hơn trung bình nhiều lần.

Bound rộng hơn làm tăng số event còn sống và khả năng ghép; nó cũng làm tăng disk/memory, checkpoint, thời gian phục hồi và chi phí vận hành. Đo tốc độ unmatched thực tế và phân bố key thay vì chỉ nhân tổng throughput của toàn stream.

## 12. Changelog ghi sự thay đổi của state, không phải lịch sử nghiệp vụ thay thế

Trước hết cần tách ba khái niệm thường bị gọi chung là “state”:

- **Materialized state** là kết quả hiện tại được chiếu ra từ một hay nhiều stream nguồn để có thể tra cứu nhanh. Nó mô tả những gì ứng dụng đã tính đến lúc này, không thay thế lịch sử event đã tạo ra nó.
- **State store** là nơi runtime giữ trạng thái có thể thay đổi mà phép xử lý cần đọc và cập nhật. Nó có thể chứa materialized view, bộ nhớ làm việc của join, hoặc trạng thái trung gian khác.
- **Changelog** là luồng ghi lại các lần state store thay đổi. Nó có thể được giữ bền vững bên ngoài processor để dựng lại bản state cục bộ sau khi instance mới nhận partition.

Figure 7-1 đối chiếu state store bên trong processor với kho bên ngoài. Store nội bộ có thể ở RAM hoặc đĩa; store ngoài thường được truy cập qua mạng. Chọn nơi đặt state phụ thuộc ai sở hữu state, cách dịch vụ được vận hành, kích thước và tốc độ truy cập. “Nội bộ” mô tả quan hệ giữa processor và store, không bảo đảm rằng thiết bị lưu trữ nằm trong cùng máy vật lý.

Figures 7-2 và 7-3 làm rõ vai trò của changelog. Một bảng state có thể hiện giá trị mới nhất cho mỗi key, còn changelog ghi các lần cập nhật key/value; khi compact, log có thể chỉ giữ bản mới nhất của mỗi key nếu mục tiêu là dựng trạng thái hiện tại. Khi task được giao lại, nó khôi phục từng partition state từ phần changelog tương ứng. Vì vậy, changelog là đường phục hồi của materialization, không mặc nhiên là bản lưu mọi phiên bản nghiệp vụ.

Changelog và source stream trả lời hai câu hỏi khác nhau. Source stream giữ event đầu vào theo hợp đồng và retention của nó; changelog phản ánh cách ứng dụng đã cập nhật state. Nếu business logic thay đổi và cần tính lại theo quy tắc mới, phục hồi store cũ từ changelog không tương đương với replay input bằng logic mới.

Kafka Streams có thể tạo và phục hồi changelog cho state store tích hợp; client producer/consumer cơ bản không tự cung cấp state store hay changelog. Nếu tự xây tầng này, ứng dụng phải chịu trách nhiệm ghi thay đổi, xác định tiến độ khôi phục và phối hợp những thứ đó với input.

Broker changelog không phải con đường duy nhất. Database có transaction có thể giữ state bền vững; snapshot định kỳ có thể giúp phục hồi mà không cần giữ mọi biến đổi dưới dạng changelog. Dù chọn cách nào, phải khôi phục được state và vị trí input tương ứng. Một change-data table cũng có thể đưa cập nhật state tới service khác theo kiểu eventual consistency; việc cập nhật state đúng một lần không đồng nghĩa output event được publish đúng một lần.

Bài chuyên về state store, checkpoint và recovery sẽ đi sâu vào khôi phục, ownership và ranh giới giữa input, state, output. Ở đây, chỉ cần nhớ state là phần join phải trả tiền để giữ; changelog là một cách duy trì và dựng lại phần state đó.

## 13. Stream–table join tra snapshot khi stream event tới


Nếu cần gắn tên hạng mục vào mỗi giao dịch, ta có thể giữ bảng sản phẩm mới nhất trong một `KTable` và tra theo `product_id` khi event bán hàng đi tới. Event stream kích hoạt phép join; thay đổi của table cập nhật state dùng cho các lần tra sau.

Điều này khác join hai stream: ta không giữ mỗi event bán hàng để chờ một event hồ sơ cụ thể có timestamp gần nhau. Ta hỏi “state mà table đang có lúc xử lý event là gì?”. Trong Kafka Streams, một stream–table join không cửa sổ dùng key; chỉ bản ghi từ stream kích hoạt output. Bản cập nhật table đơn thuần cập nhật state lookup, không tự phát lại mọi event stream đã xử lý trước đó.

Vì vậy, kết quả thường là một event đã được làm giàu bằng snapshot, không phải một quan hệ bất biến giữa hai dòng lịch sử. Nếu event `Sale(s-9)` được xử lý khi giá là 100.000, rồi bảng đổi giá thành 120.000, output cũ không tự sửa chỉ vì table thay đổi. Nếu yêu cầu là sửa cả output cũ, ta cần một phép nối cập nhật bảng hoặc một quy trình tính lại rõ ràng.

Nếu lookup database qua mạng cho từng event, độ trễ và tải truy vấn có thể làm chậm hoặc gây quá tải chính database. Một lựa chọn là nạp một bản sao dimension vào state store cục bộ — có thể là hash table trong RAM nếu nhỏ — để tra nhanh không cần network round trip. Vì job sống lâu còn bảng reference tiếp tục thay đổi, cần CDC/change stream để cập nhật bản sao đó; khi ấy ta đang kết hợp activity stream với luồng cập nhật profile. Snapshot ban đầu và vị trí change log phải khớp để không bỏ sót cập nhật lúc bootstrap.

Figure 7-5 cho thấy cùng ý tưởng ở cấp partition: `Stream B-P0` được join với state đã materialize của `Stream A-P0`, còn `B-P1` dùng state `A-P1`. Hai phía cần được đặt sao cho mỗi event gặp đúng partition state owner. Khi state ở cạnh task xử lý, phép join tra bản sao cục bộ thay vì gọi kho ngoài cho từng event; đổi lại, hệ thống phải phân vùng, lưu và khôi phục state đó.

*Kafka: The Definitive Guide* minh họa tiếp bằng Figure 14-7: CDC biến thay đổi trong profile database thành topic `Profiles`; processor giữ bản sao cục bộ, nối topic đó với `Clicks`, rồi phát `Enriched clicks`. Như vậy đường xử lý click không gọi database cho từng record. Đổi lại, kết quả dùng bản profile mới nhất mà processor đã nhận từ CDC. Nếu CDC đang trễ, enrichment cũng trễ; snapshot ban đầu phải nối đúng với offset changelog để không tạo khoảng trống khi dựng cache.
## 14. Event-time lookup cần phiên bản lịch sử, không chỉ giá trị mới nhất


Đôi khi câu hỏi không phải “giá hiện tại là bao nhiêu?” mà là “giá nào có hiệu lực lúc order được tạo?”. Table chỉ giữ một giá trị hiện tại không thể trả lời chính xác câu hỏi lịch sử.

Một cách là lưu các phiên bản cùng thời điểm hiệu lực. Slowly changing dimension (SCD) Type 2 giữ mỗi phiên bản thành một dòng trong cùng bảng, với `valid_from`, `valid_to` và có thể thêm `is_current`. Trong Figure 5-1, phiên bản hiện tại có `to_date` để trống; các phiên bản cũ vẫn giữ ngày bắt đầu và kết thúc. Khi truy vấn theo thời điểm, ngoài khóa như `user_id`, ta còn phải chọn đúng dòng có khoảng hiệu lực chứa thời điểm event.

Type 4 tách dữ liệu thành bảng hiện tại và bảng lịch sử. Bảng hiện tại chỉ có phiên bản mới nhất để tra cứu thông tin đang có hiệu lực; bảng lịch sử giữ các phiên bản qua thời gian, gồm cả phiên bản hiện tại trong ví dụ của sách. Vì thế cùng một câu hỏi “hồ sơ hiện tại là gì?” và “hồ sơ nào có hiệu lực lúc đặt hàng?” có thể dùng hai bảng khác nhau. Hãy thống nhất cách biểu diễn mốc kết thúc và bảo đảm mỗi khóa chỉ có một phiên bản hiện hành; nếu các khoảng thời gian chồng lấn, một event có thể khớp nhiều dòng.

| Cách lưu | Bố cục | Truy vấn theo thời điểm |
|---|---|---|
| SCD Type 2 | Một bảng chứa nhiều phiên bản của mỗi thực thể; cột ngày hiệu lực phân biệt bản cũ và bản đang dùng. | Lọc theo khóa và khoảng hiệu lực, ví dụ `user_id = 7 AND valid_from <= order_time AND (valid_to IS NULL OR order_time < valid_to)` nếu `NULL` nghĩa là chưa có ngày kết thúc. |
| SCD Type 4 | Một bảng hiện tại cộng với một bảng lịch sử chứa các phiên bản, kể cả phiên bản hiện hành trong ví dụ Figure 5-1. | Đọc bảng hiện tại cho trạng thái mới nhất; tra bảng lịch sử theo khóa và thời điểm khi cần tái dựng ngữ cảnh cũ. |

Figure 5-1 minh họa đây là hai cách tổ chức lịch sử, không phải hai kiểu join khác nhau. Hợp đồng của dữ liệu vẫn phải chỉ rõ khóa nối, múi giờ/ý nghĩa của timestamp và quy ước biên thời gian, chẳng hạn lấy đầu khoảng nhưng không lấy cuối khoảng, để một event chỉ khớp đúng một phiên bản.

Example 5-1 dùng `start_date` và `end_date` để lưu thời gian hiệu lực; khóa của bảng users gồm cả `id` và `start_date`. Bản ghi hiện tại được gán một ngày kết thúc ở rất xa trong tương lai (`9999-12-31`) thay vì `NULL`. Example 5-2 nối visits với users theo khóa rồi kiểm tra ngày hiệu lực bằng `NOW() BETWEEN start_date AND end_date`. Đây là cách hỏi “hồ sơ nào có hiệu lực lúc truy vấn chạy?”; nếu cần kết quả lặp lại sau backfill, hãy thay `NOW()` bằng một mốc cố định được lưu cùng lần chạy. Nếu câu hỏi nghiệp vụ là hồ sơ tại lúc visit xảy ra, mốc cần dùng là `event_time`.

Ví dụ dùng biên đóng ở hai đầu (`BETWEEN`), trong khi bảng trước dùng quy ước khoảng nửa mở. Cả hai có thể hoạt động nếu toàn bộ dữ liệu theo cùng một quy ước, nhưng hai khoảng liền kề với cùng một timestamp biên có thể cùng khớp khi dùng biên đóng. Chọn một quy tắc, ghi rõ nó trong hợp đồng dữ liệu và xử lý nhất quán cả mốc kết thúc rỗng lẫn giá trị sentinel.

Kafka Streams 4.4 có thể dùng versioned KTable cho timestamped lookup: chọn phiên bản mới nhất có timestamp không lớn hơn timestamp của stream record, trong phạm vi history retention. Có thể cấu hình grace để chờ một cập nhật table đến muộn phù hợp với timestamp của record. Đây là hành vi API/version cụ thể; một KTable không versioned chỉ tra state hiện tại, còn Flink có temporal table join với semantics của nó.

Trong Flink SQL 2.3, event-time temporal join tra một versioned table tại thời điểm của event, tương đương câu hỏi “phiên bản hồ sơ nào có hiệu lực tại `event_time`?”. Join cần đưa primary key của bảng phiên bản vào điều kiện khóa; watermark từ cả hai phía điều khiển thời điểm join và việc giữ/dọn lịch sử. Khác interval join, temporal join không giới hạn hai event phải nằm trong một cửa sổ ngắn: nó tìm phiên bản đúng tại thời điểm truy vấn, kể cả khi phiên bản đó đã cũ. Event phía probe đến sau watermark có thể bị loại. Đây là semantics của Flink 2.3; đừng suy ra rằng mọi engine có cùng cú pháp hay chính sách lateness. Example 5-6 áp dụng temporal lookup cho visit và quảng cáo: với mỗi trang, temporal table function chọn phiên bản có `update_time` mới nhất thỏa `update_time <= event_time`, rồi nối ad với visit theo trang. Sách dùng Java vì Python API trong môi trường ví dụ lúc đó chưa hỗ trợ temporal table join; đó là giới hạn của API tại thời điểm sách viết. Code bị cắt nên note chỉ giữ điều kiện as-of đọc được, không dựng lại chương trình đầy đủ.

Khi dimension có lịch sử, câu hỏi “giá trị hiện tại lúc processor xử lý” khác với “giá trị có hiệu lực lúc event xảy ra”. Ví dụ, hóa đơn cần thuế suất tại ngày bán, không phải thuế suất hiện tại. Nếu các stream được xử lý theo thứ tự không xác định, cùng một event có thể ghép với phiên bản cũ hay mới khác nhau giữa các lần chạy. Lưu từng phiên bản và định danh phiên bản trong event giúp phép join lặp lại được; đổi lại, phải giữ lịch sử nên không thể compact bảng xuống chỉ còn giá trị mới nhất. Cách khác là ghi thông tin tham chiếu cần thiết vào chính event bán hàng.

## 15. Nối hai table tạo một kết quả hiện tại có thể thay đổi


Hai bảng hiện tại có thể nối để tạo một bảng dẫn xuất: `orders_by_id` nối với `customers_by_id` để ra view đơn hàng kèm thông tin khách. Khi một dòng order hoặc customer đổi, kết quả join tương ứng cũng có thể đổi.

Trong Kafka Streams, `KTable-KTable` join là non-windowed. Hai changelog được materialize thành state; output là một KTable mới, tức một changelog của kết quả hiện tại. Đây khác stream–stream join vốn phát event cho các cặp lịch sử khớp trong một bound.

Trong Kafka Streams, equi-join giữa hai KTable là join không cửa sổ theo cùng key. Để một task nhìn thấy cả hai phía của key, hai input cần co-partition: cùng số partition và cùng cách phân phối key. Nếu không, record đúng nghĩa vẫn có thể nằm ở hai state owner khác nhau. Tài liệu [Streams DSL 4.4](https://kafka.apache.org/44/streams/developer-guide/dsl-api/) nêu rõ đây là trách nhiệm của ứng dụng với equi-join.
Delete cũng cần semantics rõ. Với KTable, tombstone biểu thị key bị xóa chứ không phải một record có payload rỗng bình thường. Xóa một phía có thể làm mất dòng kết quả hoặc tạo lại kết quả cho left/outer join. Downstream cần đọc output như một luồng upsert/delete cho view, không cộng mỗi dòng output như một giao dịch mới.

Một ví dụ là cache timeline trang chủ: khi user đăng bài, đưa bài vào timeline của từng follower; khi bài hoặc tài khoản bị xóa, gỡ nội dung khỏi các timeline liên quan; khi follow thì nạp các bài gần đây, còn unfollow thì loại chúng ra. View này tương đương kết quả join giữa bảng `posts` và `follows`, nhưng được duy trì dần khi hai bảng đổi. Mỗi thay đổi phải được áp dụng đúng thứ tự: follow rồi unfollow không tương đương với unfollow rồi follow. Đây là một materialized view có write amplification theo số follower, và cần phân biệt stream thay đổi với snapshot kết quả hiện tại.

## 16. Join theo khóa ngoại có thể làm một thay đổi lan tới nhiều kết quả

Một bảng order có thể chứa `customer_id`, còn bảng customer được key theo `customer_id`. Đây là quan hệ foreign key chứ không phải cùng primary key ở cả hai bên. Engine phải biết dòng bên trái đang tham chiếu key nào ở bên phải.

Nếu nhiều order cùng tham chiếu một customer, đổi địa chỉ customer có thể cập nhật nhiều dòng kết quả; chi phí phụ thuộc fan-out chứ không chỉ số record đầu vào. Trong Kafka Streams 4.4, foreign-key table join lấy khóa tra từ value của dòng trái và framework định tuyến yêu cầu đó; ứng dụng không phải tự co-partition hai bảng như equi-join cùng key. API hỗ trợ inner và left join, không hỗ trợ outer join. Đây là semantics theo phiên bản; không phải mọi thư viện đều có khả năng hay chi phí giống nhau.

Nếu key thay đổi, phải bỏ liên kết cũ và tạo liên kết mới. Nếu key lookup không tồn tại, left join có thể giữ dòng trái với thông tin bên phải thiếu; inner join có thể không có dòng kết quả. Đây là lựa chọn về sản phẩm dữ liệu cần cung cấp cho consumer.

## 17. Static Joiner làm giàu event bằng dimension ít thay đổi

Một event truy cập chứa `device_type = "A12"`, nhưng báo cáo cần tên model và nhóm thiết bị. Nếu danh mục thiết bị khá ổn định, ta có thể materialize dimension thành table rồi tra theo `device_type` khi event tới. Đây là static joiner: dữ liệu tham chiếu ít đổi được ghép vào dữ liệu đang chạy.

“Static” không có nghĩa dữ liệu bất biến mãi mãi. Nó có nghĩa ta chọn cách xử lý sao cho mỗi lần chạy biết rõ đang dùng phiên bản tham chiếu nào. Nếu job chạy khi bảng dimension đang bị ghi dở, một phần input có thể không match hoặc kết quả có thể trộn hai phiên bản. Cần công bố snapshot hoàn chỉnh, dùng bảng có atomic publish, hoặc chờ readiness marker theo hợp đồng của pipeline.

Stream và bảng tham chiếu có vòng đời riêng: job streaming không tự chờ một lần cập nhật bảng batch. Với bảng thiết bị insert-only và hợp đồng chấp nhận event chưa tra được, `LEFT JOIN` có thể giữ event nhưng để trống phần enrichment. Nếu bảng bị ghi đè toàn phần bằng file JSON/CSV không có cơ chế công bố nguyên tử, job có thể đọc lúc bảng đang rỗng hoặc chưa đầy đủ. Trong ví dụ của sách, bảng thiết bị dùng Delta; [tài liệu Delta hiện hành](https://docs.delta.io/concurrency-control/) nói reader tiếp tục nhìn thấy snapshot nhất quán trong khi job cập nhật và chỉ thấy version mới sau commit, với điều kiện storage được hỗ trợ. Đây là bảo đảm của Delta trên cấu hình phù hợp, không phải tính năng tự có của file JSON/CSV hay của mọi table format.

Nếu thông tin được giấu sau API, gọi API cho từng record có thể thêm một lượt mạng, tăng tải và khiến stream phụ thuộc availability của API. Có thể đồng bộ API theo batch vào một table rồi join cục bộ; bulk request cũng giảm số lượt gọi khi phải lấy nhiều key.

Figure 14-6 của sách minh họa một lần tra profile database cho mỗi click; phần văn bản ước lượng thêm 5–15 ms cho lookup và nêu chênh lệch throughput giữa stream processor với database trong workload ví dụ. Hãy xem đó là số liệu minh họa tại thời điểm sách xuất bản, không phải benchmark phổ quát. Materialize dữ liệu tham chiếu gần processor có thể tránh round trip mỗi record, nhưng freshness, bootstrap, update/delete, cache invalidation và hành vi khi datastore mất kết nối trở thành một phần của hợp đồng join. Example 5-4 minh họa writer giữ record trong buffer, đợi ngưỡng 100 rồi gửi một danh sách IP duy nhất để tra hàng loạt. Phần code bị cắt ở mép trang, nên ví dụ này chỉ cho thấy ý tưởng gom request; nó không đủ để kết luận cách retry, xử lý từng lỗi API hay flush record cuối buffer. Chọn cách nào tùy freshness, giới hạn API, độ trễ chấp nhận và khả năng phục hồi.

## 18. Chốt phiên bản tham chiếu để replay cho ra cùng ý nghĩa

Giả sử một lần replay tháng trước lấy trực tiếp hồ sơ hiện tại từ API, còn lần chạy ban đầu đã dùng hồ sơ cũ. Dù event đầu vào không đổi, output có thể khác chỉ vì bảng tham chiếu đã đổi. Replay khi đó không còn tái tạo phép tính ban đầu.

Để có kết quả lặp lại, ta có thể lưu snapshot dimension, phiên bản dataset hoặc khoảng hiệu lực SCD và dùng mốc thời gian cố định. `NOW()` lấy lúc truy vấn không phải mốc cố định cho mỗi lần replay; nếu dùng thời điểm chạy, hãy truyền nó như một input bất biến của lần chạy. Với quy tắc “giá tại lúc đặt hàng”, dùng `order_time` để tra lịch sử, không dùng thời điểm job đang chạy.

Nếu nhà cung cấp không hỗ trợ truy vấn dữ liệu theo thời gian, API không thể tự trả lại hồ sơ đúng như lần chạy cũ. Khi đó, đưa các phiên bản enrichment vào data layer của mình rồi lưu thời gian hiệu lực theo SCD; mỗi lần backfill có thể chọn snapshot hoặc mốc thời gian đã biết thay vì đọc một trạng thái đang đổi. Đây là cơ chế kiểm soát lịch sử, không phải bảo đảm rằng dữ liệu nguồn đã đầy đủ hay đến đúng hạn.

Đây là lý do materialize API/reference data có thể quan trọng hơn việc thêm cache: nó làm dữ liệu lookup có thể kiểm tra và tái sử dụng. Cache chỉ giảm lượt gọi; nếu không quản lý version hoặc refresh, nó vẫn có thể trả dữ liệu cũ mà ta không biết rõ là cũ đến đâu.

## 19. Dynamic Joiner ghép hai nguồn đang chạy với độ trễ khác nhau

Giờ giả sử stream truy cập và stream hồ sơ user đều thay đổi. Sự kiện truy cập có thể tới trước sự kiện cập nhật profile cùng user vài phút. Nếu lookup table ngay khi access event đến, ta có thể lấy profile cũ; nếu yêu cầu hai event phải cùng thuộc một giai đoạn nghiệp vụ, cần dynamic joiner giữa hai stream.

Engine giữ các record chưa khớp ở một hoặc cả hai phía. Khi event đối tác tới, nó tìm cùng key trong khoảng thời gian cho phép rồi phát cặp. Với bound và lateness hữu hạn, buffer đóng vai trò như khoảng đệm để nguồn chậm bắt kịp nguồn nhanh.

Trong Figure 5-3 của *Data Engineering Design Patterns*, stream nhanh giữ các key chưa khớp; khi stream chậm đến, phép nối thử tìm counterpart trong buffer. Nếu watermark dọn record cũ đi trước khi counterpart tới, cặp bị bỏ lỡ. Buffer tăng cơ hội ghép nhưng đổi lấy state và độ trễ; nó không tự bảo đảm đầy đủ mọi cặp.

Trong hình, Stream A chạy nhanh hơn Stream B vài phút. A giữ event chưa khớp; khi B bắt kịp, phép nối tìm counterpart trong dữ liệu vừa đến hoặc trong buffer. Ví dụ của sách giữ visit thêm một giờ nếu user stream thường trễ một giờ. GC watermark dọn event cũ hơn event time sớm nhất đã thấy từ B. Một giờ là giả định của ví dụ, không phải giá trị mặc định; nếu đặt buffer ngắn hơn độ trễ thường gặp, ta giảm state nhưng tăng miss.

Figure 5-3 còn cho một chuỗi khớp cụ thể: buffer của Stream A giữ `Key=1` ở `09:56`, `Key=2` ở `09:57` và `Key=3` ở `09:58`. Stream B đến sau với cùng các key ở `10:00`, `10:01` và `10:02`; kết quả có ba cặp. Các mốc trong hình cho thấy buffer giúp luồng nhanh chờ luồng chậm, còn GC watermark vẫn có thể xóa một record trước khi counterpart xuất hiện.

Động lực của pattern là hai sự thật mong muốn cùng đúng: một thay đổi hồ sơ nên ảnh hưởng đến visit tiếp theo, nhưng hai luồng có thể đến khác thời điểm. Dynamic Joiner dùng khóa và giới hạn thời gian để nói cặp nào còn được chờ. Nếu profile đến sau giới hạn, việc bỏ lỡ hay sửa kết quả phải theo hợp đồng late-data; không thể giữ mọi event vô thời hạn chỉ để hy vọng một ngày nào đó sẽ có counterpart.

Hãy tách hai mốc trong ví dụ visit–ad. Quy tắc nghiệp vụ cho phép ad xuất hiện trong vòng hai phút sau visit; watermark của ví dụ Spark cho mỗi luồng là mười phút để chấp nhận dữ liệu đến trễ và cho state cơ hội tìm counterpart. Hai phút trả lời “cặp nào hợp lệ?”, còn mười phút trả lời “ta còn chờ dữ liệu đến muộn bao lâu?”. Watermark không nới rộng cửa sổ nghiệp vụ và cũng không bảo đảm record trễ hơn ngưỡng sẽ bị bỏ theo cùng một cách ở mọi engine. Example 5-5 còn nối `visit.page = ad.page` và yêu cầu `event_time <= display_time <= event_time + 2 minutes`; nó dùng `LEFT OUTER JOIN`. Khóa trang và khoảng thời gian cùng xác định ad nào liên quan đến visit, còn watermark chỉ cấp thời gian chờ late data.

## 20. Watermark không phải bằng chứng mọi nguồn đã xong

Watermark giúp engine quyết định tiến độ event time và thời điểm state cũ không còn cần thiết theo một policy. Nhưng một thiết bị mất mạng nhiều giờ có thể gửi event rất cũ sau khi watermark đã vượt qua. Khi đó cặp có thể bị loại, dù về nghiệp vụ hai record vẫn liên quan.

Nếu cần nhận dữ liệu rất muộn, hãy quyết định liệu có kéo dài grace, lưu late event riêng, phát correction, hay chạy backfill. Mỗi cách có chi phí khác nhau. Kéo dài grace giữ state lâu hơn; xử lý correction buộc downstream hiểu update; backfill cần xác định phạm vi, snapshot tham chiếu và cách thay output.

Với Spark Structured Streaming 4.3, stream–stream join cần watermarks để giới hạn độ trễ mà engine chấp nhận và một điều kiện event-time để biết khi nào state không còn khớp được với event tương lai. Watermark 10 phút không cam kết rằng event trễ hơn sẽ luôn bị loại hay luôn được xử lý; quá ngưỡng, kết quả có thể phụ thuộc tiến độ và dữ liệu đã quan sát. Với `LEFT OUTER JOIN`, engine còn phải chờ đủ lâu để kết luận không còn counterpart, vì thế một luồng im lặng có thể làm kết quả unmatched phát ra chậm. Đây là hành vi Spark 4.3; khi đổi version, kiểm tra lại output mode và semantics của API.

Đừng dùng watermark như một phép đo “data completeness”. Nó là tiến độ mà runtime suy ra từ input và cấu hình hiện có. Xem [bài event-time và watermark](/vi/notes/messaging/event-time-processing-time-and-watermarks/) để hiểu input chậm có thể giữ hoặc làm sai tiến độ đó như thế nào.

## 21. Global table đổi chi phí locality lấy một bản sao ở mỗi instance

Một bảng dimension nhỏ như mã quốc gia hoặc loại thiết bị có thể được sao chép đầy đủ đến mỗi instance. Khi stream event tới, instance lookup cục bộ, không phải repartition event sang task đang sở hữu một phần table. Kafka Streams gọi kiểu này là `GlobalKTable`; nó phù hợp với dimension nhỏ, thường được dùng để làm giàu.

Đổi lại, mỗi instance giữ toàn bộ dữ liệu và phải nhận các cập nhật. Nếu dimension lớn, chi phí dung lượng và bootstrap tăng theo số instance. Vì GlobalKTable không có đồng bộ event time với stream, lookup phản ánh trạng thái mà instance hiện đã materialize khi stream record được xử lý, không nhất thiết là phiên bản lịch sử đúng tại event time.

Ứng dụng cũng phải nạp bản sao dimension trước khi có thể tra cứu đầy đủ; bảng càng lớn thì thời gian khởi động và lượng dữ liệu phải đồng bộ trên mỗi instance càng tăng. Vì vậy, “lookup cục bộ” không có nghĩa là dữ liệu xuất hiện miễn phí hay mọi instance luôn cập nhật cùng một thời điểm.

Đây là lựa chọn locality: bảng partitioned phân tán state và đòi hỏi co-partitioning; global table trả chi phí nhân bản để lookup linh hoạt hơn. Chọn theo kích thước, tốc độ cập nhật, key skew và yêu cầu về “as of” time.

Global state phù hợp nhất khi dữ liệu tham chiếu nhỏ, dùng chung và ít đổi. Không nên dùng bản sao toàn cục làm nguồn điều khiển logic event-driven: mỗi instance nhận cùng event đầu vào có thể phát output trùng, còn mỗi bản sao có thể nhìn thấy các lần cập nhật theo thời điểm khác nhau. Khi đó kết quả phụ thuộc instance nào xử lý record và state của nó đã cập nhật tới đâu — một nguồn tạo duplicate và nondeterminism, chứ không chỉ là thêm dung lượng.

## 22. External lookup đơn giản cho tới khi mạng hoặc kho dữ liệu chậm

Gọi database/API khi mỗi event tới có ưu điểm là code dễ hình dung và có thể lấy dữ liệu mới nhất. Nhưng mỗi record thêm round trip; database bên ngoài có thể không chịu nổi throughput của stream, gặp giới hạn request hoặc tạm unavailable. Retry cũng làm câu hỏi khó hơn: event đã được ghi output trước khi timeout chưa?

Local materialization qua CDC/changelog có thể bỏ network lookup trên đường xử lý mỗi event. Mỗi service giữ state riêng cho nhu cầu của mình; đổi lại cần hiểu độ trễ đồng bộ, bootstrap, partition ownership, storage và phục hồi. External state store có thể hữu ích khi cần query phong phú hoặc dữ liệu chung theo phạm vi service, nhưng đưa thêm network và consistency boundary vào đường đi.

Một external mutable table được nhiều processor cập nhật không tự có một stream time thống nhất. Instance này có thể tra trước khi instance khác materialize một thay đổi; replay sau đó có thể cho kết quả khác. Nếu join cần quyết định lặp lại được, dùng versioned data, read-after-write guarantee phù hợp hoặc một ranh giới materialization rõ ràng thay vì trông chờ thứ tự ngầm.

Kho ngoài còn mang theo trách nhiệm vận hành: provision, scale, theo dõi sức khỏe và xử lý sự cố. Một nền tảng dùng chung có thể cung cấp database được quản lý, nhưng service vẫn phải hiểu hợp đồng của kho và phụ thuộc vào khả năng vận hành của nền tảng. Gọi kho qua mạng cũng có thể chặn processor khi độ trễ tăng. Cache, concurrency hoặc gọi song song đôi khi giảm thời gian chờ, nhưng đổi lại dùng thêm RAM/CPU và làm thứ tự cập nhật, tính nhất quán khó kiểm soát hơn; không phải workload nào cũng cho phép các cách này.

Một phép tính tổng hợp từ nhiều processor có thể nhìn thấy các partition cập nhật với tốc độ khác nhau. Điều đó làm kết quả tạm thời khó giải thích: một foreign key có thể chưa được materialize khi event cần nó tới, rồi lại tìm thấy khi replay. Vì vậy, “đã đọc được từ database” chưa chứng minh rằng mọi service đã nhìn cùng một ranh giới dữ liệu. Nếu cần read-after-write, hãy xác định chính xác lần ghi nào phải được lần đọc sau nhìn thấy; guarantee này không tự tạo ra thứ tự event-time toàn cục.

Các service có thể dùng chung nền tảng database, nhưng mỗi service nên sở hữu materialization phục vụ nhu cầu đọc của mình thay vì cùng đọc/ghi trực tiếp một bộ state nghiệp vụ đang biến đổi. Mỗi bản sao tốn thêm xử lý và dung lượng, đổi lại service có thể thay đổi cách chiếu dữ liệu mà không buộc service khác phụ thuộc vào schema và thời điểm cập nhật của nó.

## 23. Output của join có thể là event mới hoặc changelog của view

Kết quả stream–stream join thường là event mới cho từng cặp. Khi downstream đọc hai cặp, nó có thể xử lý từng quan hệ đã xuất hiện, miễn là key, event ID và duplicate contract đủ rõ.

Kết quả table–table join lại thường là trạng thái hiện tại có thể thay đổi. Một lần update ở input có thể ghi lại cùng key của output; delete có thể phát tombstone. Consumer lưu vào database nên thường áp dụng upsert/delete. Consumer chỉ ghi append phải giữ revision, sequence, supersedes hoặc một cách xác định giá trị nào mới hơn.

Trước khi xuất bản topic, hãy ghi rõ: mỗi output là một sự kiện hay một snapshot; key nào nhận diện nó; update cũ có thể tới sau không; null/tombstone nghĩa là gì; và consumer có thể dựng lại trạng thái cuối bằng cách nào. Chọn output contract sau khi đã biết loại join, không để người đọc topic đoán.

## 24. Những lỗi thường xuất hiện trước khi phép join chạy

| Dấu hiệu | Nguyên nhân có thể có | Cách kiểm tra |
| --- | --- | --- |
| Cặp đúng ý nghĩa nhưng không xuất hiện | Key khác format, chưa co-partition, timestamp ngoài bound, hoặc late event quá grace | So key/timestamp thật ở hai phía và partition assignment; kiểm tra lateness policy |
| Một order ghép với nhiều payment không mong muốn | Join theo `customer_id`, không theo `order_id`; hoặc input có retry/attempt hợp lệ nhưng chưa lọc | Định nghĩa grain, event ID và quan hệ one-to-many trước khi aggregate |
| Output thiếu thông tin mới nhất | Stream-table lookup đã dùng snapshot cũ; table update không phát lại event cũ | Xác định cần current-at-processing-time hay as-of-event-time; dùng version/history nếu cần |
| Bộ nhớ tăng dần | Join không bounded, unmatched rate cao, key skew hoặc retention dài hơn cần thiết | Đo state theo partition và tuổi event; xác định thời hạn nghiệp vụ cho unmatched |
| Kết quả replay khác lần chạy đầu | Lookup API/table đã thay đổi hoặc dùng `NOW()` động | Lưu dataset/version/as-of time làm input của lần replay |
| Consumer tính tổng bị nhân đôi | KTable changelog bị đọc như event append hoặc một input update tạo nhiều output | Phân biệt upsert/delete với event bất biến; đặt output key/revision |

## 25. Thay đổi một điều kiện để thấy chi phí của join không giới hạn

Trong ví dụ `o-41`, payment hợp lệ tới tối đa năm phút sau order. Giờ bỏ time bound vì ta muốn chờ mọi payment có thể tới. Nếu một order bị hủy trước khi payment xuất hiện, hệ thống không có tiêu chí để kết luận record đó đã unmatched vĩnh viễn. Nó vẫn phải giữ order; payment cũ cũng có thể phải giữ để chờ order tương lai. Đây là lý do Flink SQL regular streaming join có thể cần giữ state của cả hai bảng; đặt TTL thấp hơn làm giảm state nhưng có thể khiến một dòng hợp lệ không còn được join về sau.

Khi stream chạy liên tục, mỗi giây lại thêm record chưa thể kết luận. State vì thế tăng theo thời gian, không còn tỷ lệ với một khoảng chờ hữu hạn. Chỉ tăng máy hoặc đổi RocksDB không sửa được mô hình; nó chỉ trì hoãn lúc chạm giới hạn. Muốn không mất cặp mà vẫn có giới hạn tài nguyên, ta phải đặt một bound có ý nghĩa, định nghĩa late correction/backfill, hoặc chuyển một phía thành state/table với lịch sử và retention được quản lý.

## 26. Chọn loại join từ câu hỏi cần trả lời

| Câu hỏi | Mô hình nên cân nhắc | Điều phải chốt |
| --- | --- | --- |
| Event A và B có cùng nghiệp vụ và xảy ra gần nhau không? | Stream–stream, time/interval join | Key, khoảng event time, lateness, unmatched policy, retention |
| Event mới cần hồ sơ hoặc dimension hiện tại? | Stream–table lookup | Freshness, stream key, snapshot hiện tại, lifecycle của bảng |
| Event cần đúng dimension tại thời điểm nó xảy ra? | Versioned/temporal lookup hoặc SCD history | Validity interval, event timestamp, history retention, late updates |
| Hai view hiện tại cần được kết hợp liên tục? | Table–table join | Primary/foreign key, changelog, update/delete và fan-out |
| Dimension nhỏ cần tra theo key tùy biến? | Global/local replicated table | Dung lượng nhân bản, bootstrap, update frequency, time semantics |

Không có lựa chọn tối ưu cho mọi trường hợp. Ta đang đổi giữa freshness, độ đầy đủ, khả năng replay, độ trễ và state cost. Câu hỏi nghiệp vụ định nghĩa cái nào là lỗi; từ đó mới chọn framework/API.

## 27. Tự kiểm tra bằng dữ liệu của mình

Trước khi triển khai, thử trả lời các câu sau mà không dựa vào tên operator:

1. Mỗi đầu vào là lịch sử event hay trạng thái hiện tại? Dòng output là cặp event, snapshot hay changelog?
2. Key nào biểu diễn đúng quan hệ? Nếu cùng key có 3 record bên trái và 4 record bên phải trong vùng thời gian, output nào hợp lệ?
3. Time bound đến từ nghiệp vụ nào? Nó bất đối xứng không? Timestamp nào quyết định ranh giới?
4. Khi chưa có counterpart, ta chờ, phát null, bỏ record hay đưa vào luồng sửa sau? Khi nào quyết định đó được xem là cuối?
5. State giữ gì trên từng key và từng partition? Tốc độ unmatched, thời gian chờ và payload tạo ra bao nhiêu state?
6. Dimension thay đổi giữa lúc event xảy ra và lúc xử lý: ta muốn current state hay state as-of event time? Replay có dùng cùng phiên bản không?
7. Downstream áp dụng output bằng append, upsert hay delete? Nó nhận diện phiên bản mới hơn bằng cách nào?

Nếu chưa trả lời được những câu này, API join chưa phải phần khó nhất. Hợp đồng về key, thời gian, state và output vẫn chưa được xác định.

## 28. ClickStream ghép hồ sơ và lượt tìm kiếm theo hai quan hệ khác nhau

Ví dụ ClickStream Enrichment có ba nguồn: `Clicks` là stream các lượt xem trang, `Searches` là stream các truy vấn tìm kiếm, còn `Profiles` là table giữ hồ sơ hiện tại theo `userId`. Trước tiên, mỗi click được left join với `Profiles`. Kết quả `UserActivity` có thể mang theo hồ sơ và trang vừa xem; nếu hồ sơ chưa có trong table, click vẫn được giữ lại với phần hồ sơ vắng mặt. Đây là phép tra trạng thái hiện tại tại lúc click được xử lý, không phải ảnh chụp hồ sơ tại thời điểm lịch sử của click.

Sau đó, topology ghép hoạt động click với stream tìm kiếm. Hai event phải cùng `userId` và thỏa quan hệ thời gian có hướng: trong ví dụ, lượt tìm kiếm xảy ra trước click và cách click không quá một giây. Cửa sổ hữu hạn làm cho câu hỏi “lượt tìm kiếm nào liên quan đến click này?” có thể tính được, đồng thời giới hạn thời gian phải giữ event chưa ghép. Một giây là quy tắc minh họa của sách; sản phẩm cần tự chọn khoảng thời gian theo ý nghĩa nghiệp vụ.

Vì cả hai phép nối dựa trên `userId`, các partition tương ứng của `Clicks`, `Searches` và `Profiles` phải được phân phối tương thích để một task có thể thấy đúng dữ liệu. Với Kafka Streams, topic tham gia join cần số partition tương thích và partition theo cùng join key; nếu không, framework có thể cần repartition trước khi join. Ranh giới đó thêm topic trung gian, serialization và network I/O. Stream–table join tra một giá trị hiện tại; stream–stream join giữ event hai phía trong state chờ counterpart và có thể tạo kết quả cho từng cặp khớp. Nếu một user có nhiều lượt tìm kiếm trong cửa sổ, cần quyết định liệu mọi cặp đều là `UserActivity` hợp lệ hay phải chọn một kết quả theo quy tắc riêng. Event đến trễ sau khi cửa sổ và grace đã đóng có thể không còn được ghép; hành vi cụ thể phụ thuộc phiên bản API.

Ví dụ tách hai quyết định thường bị nhập làm một: “click được làm giàu bằng hồ sơ nào?” và “click liên quan đến lượt tìm kiếm nào?”. Quyết định đầu chọn semantics tra table; quyết định sau định nghĩa key, hướng thời gian, độ rộng cửa sổ và lượng state. Cả hai phải được nêu rõ trước khi chọn operator.

## Nguồn

- Apache Kafka Streams 4.4, [Core Concepts](https://kafka.apache.org/44/streams/core-concepts/) và [Architecture](https://kafka.apache.org/44/streams/architecture/): stream-table duality, state store cục bộ và ranh giới giữa view logic với nơi lưu state. Chi tiết recovery vẫn nằm ở bài state store/checkpoint/recovery.
- *Event-Driven Microservices: Leveraging Organizational Data*, chương 7, PDF pp.129–151: materialized state, internal/external/global state store, changelog, state rebuilding/migration và transaction. Figure 7-5 minh họa stream–table join dùng materialized state; phần recovery và effectively-once được dành cho bài state/recovery và correctness chuyên biệt.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.596–657: stream–table, table–table và windowed stream–stream join; co-partitioning, external lookup/CDC, out-of-sequence data và clickstream enrichment. R0596 pp.598–599 bổ sung mô hình event stream trừu tượng: input không có điểm cuối cố định, thứ tự trong từng chuỗi, event bất biến theo ý nghĩa và khả năng replay phụ thuộc retention. Ví dụ Kafka Streams trong sách thuộc thế hệ 2.8. R0604 pp.608–611 bổ sung lựa chọn local/external state, CDC, materialization và Figure 14-1 về tồn kho giày.
- *Data Engineering Design Patterns*, chương 2, PDF p.58: nêu sự khác nhau giữa dữ liệu lưu trữ và luồng thay đổi, cùng trường hợp phép ghép hai nguồn động chỉ tìm được counterpart khi luồng chậm đến sau. Chương 5, PDF pp.259–282, mở rộng thành Data Enrichment, Static Joiner, SCD Type 2/4, dynamic buffering, watermark cleanup, late data và tính lặp lại của enrichment.
- [Kafka Streams 4.4 Core Concepts](https://kafka.apache.org/44/streams/core-concepts/): definition of Kafka Streams as a client library and version-scoped stream/time/state concepts.
- [Kafka Streams 4.4 DSL: Joins](https://kafka.apache.org/44/streams/developer-guide/dsl-api/): join matrix, co-partitioning, stream–stream, stream–table, table–table, versioned table lookup và semantics theo API hiện hành.
- [Kafka Streams 4.4 upgrade guide](https://kafka.apache.org/44/streams/upgrade-guide/): thay đổi API grace và hành vi phát kết quả unmatched; cần chọn API cụ thể thay vì lấy mặc định cũ từ sách.
- [Apache Flink 2.3 DataStream joins](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/joining/): window join và interval join; interval join yêu cầu key chung, giới hạn timestamp, hiện chỉ inner join và hỗ trợ event time.
- [Kafka Streams 4.4 JoinWindows API](https://kafka.apache.org/44/javadoc/org/apache/kafka/streams/kstream/JoinWindows.html): time difference, before/after bounds và grace period của stream–stream joins.
- [Apache Flink 2.3 SQL joins](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/sql/reference/queries/joins/): event-time temporal join với `FOR SYSTEM_TIME AS OF`, khóa chính trong điều kiện join, watermark hai phía và state lịch sử; regular join không giới hạn có thể cần giữ state tăng mãi.
- [Apache Spark Structured Streaming 4.3.0 joins](https://spark.apache.org/docs/4.3.0/streaming/apis-on-dataframes-and-datasets.html): watermark và điều kiện event-time cho stream–stream join, xử lý state, và độ trễ trước khi phát unmatched row của outer join.
- [Delta Lake concurrency control](https://docs.delta.io/concurrency-control/): snapshot reader trong khi job sửa bảng và cách writer validate/commit version; đối chiếu ngày 04/11/2026.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF p.619 (R0612), Figure 14-6: external profile lookup, độ trễ và nguy cơ cache stale. Throughput/latency là minh họa nguồn tại thời điểm xuất bản, không phải benchmark hiện hành.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.620–625, Figures 14-7–14-8: CDC duy trì bản sao profile cục bộ để làm giàu click; table–table equi/foreign-key join; và stream join search/click với cửa sổ năm giây minh họa. Đã đối chiếu DSL Kafka Streams 4.4 về co-partition, định tuyến foreign key và phía kích hoạt stream–table join.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.637–641: ClickStream Enrichment nối click với `Profiles` dạng KTable rồi tương quan với `Searches` trong cửa sổ có hướng một giây theo `userId`; bao gồm output `UserActivity` và yêu cầu phân phối key tương thích. Ví dụ dùng Kafka Streams 2.8-era API.
- [Kafka Streams 4.4 DSL: Joins](https://kafka.apache.org/44/streams/developer-guide/dsl-api/): đối chiếu co-partitioning, điều kiện stream–stream, stateful window join và semantics API hiện hành; không suy rộng mặc định của sách sang phiên bản mới.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF p.646: ClickStream join cần các input topic có partition tương thích và được partition theo cùng join key để task thấy record hai phía. Đã đối chiếu Kafka Streams 4.4 Architecture/DSL; repartition và cost của nó được route thêm tới W189.

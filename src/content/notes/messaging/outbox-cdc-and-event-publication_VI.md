---
title: "CDC và outbox: từ row đến event nghiệp vụ"
category: "Messaging"
tags: ["messaging", "cdc", "outbox", "event-driven", "data-contracts"]
description: "Theo dấu dữ liệu từ database nguồn đến Kafka để phân biệt snapshot, CDC, outbox và event nghiệp vụ; hiểu cách chọn cơ chế, bootstrap, giữ hợp đồng và tránh phơi mô hình nội bộ."
updated: 2026-11-07
translationKey: "messaging/outbox-cdc-and-event-publication"
draft: false
---

Một khách hàng đổi địa chỉ giao hàng. Trong database, đó có thể chỉ là một câu `UPDATE customers`. Nhưng hệ thống kho, chăm sóc khách hàng và báo cáo có thể cần biết **điều gì vừa xảy ra**, khi nào xảy ra và họ được phép dựa vào dữ liệu nào.

Một connector có thể nhìn thấy row đã đổi. Điều đó chưa trả lời được câu hỏi nghiệp vụ: đây là địa chỉ giao hàng mới, một lần sửa lỗi dữ liệu, hay thay đổi của một trường nội bộ mà consumer không nên biết? Bài này theo dấu con đường từ thay đổi database đến event được công bố, rồi phân biệt phần CDC tự làm được với phần chủ sở hữu dữ liệu phải quyết định.

## 1. Một row đổi khác chưa chắc là một event nghiệp vụ

Giả sử row của khách hàng `c-17` đổi từ `District 1` sang `District 5`. **CDC (change-data capture)** có thể ghi nhận bảng `customers` có một row được cập nhật. Nó thường biết thao tác dữ liệu và một số giá trị trước/sau, tùy database, connector và cấu hình.

Nhưng row change tự nó không giải thích vì sao giá trị đổi. Nó có thể đến từ checkout, trang quản trị, script sửa dữ liệu hoặc một lần đồng bộ. Nếu mọi row change được gửi nguyên trạng cho mọi consumer, schema và cách chia bảng của ứng dụng vô tình trở thành API công khai.

Một **event nghiệp vụ** diễn đạt một sự thật mà chủ sở hữu domain muốn công bố, chẳng hạn `CustomerShippingAddressChanged`. Người phát phải chọn tên, trường dữ liệu, thời điểm, định danh và điều kiện phát. CDC có thể vận chuyển thay đổi; nó không tự suy ra ý nghĩa nghiệp vụ còn thiếu.

| Dữ liệu quan sát được | Câu hỏi còn phải trả lời |
| --- | --- |
| `customers.address` đổi | Đây là địa chỉ nào: giao hàng, thanh toán hay liên hệ? |
| Row được cập nhật | Consumer cần biết mọi lần sửa hay chỉ trạng thái mới nhất? |
| Một cột bị xóa hoặc đổi kiểu | Thay đổi database đó có tương thích với hợp đồng event không? |
| Connector phát một record | Record đã được chọn làm dữ liệu công khai và có schema ổn định chưa? |

## 2. Data liberation tháo kết nối point-to-point

Trong một hệ thống hiện hữu, nhiều ứng dụng có thể truy vấn trực tiếp cùng một database. Mỗi kết nối mới làm tăng số nơi phải hiểu schema nội bộ; đổi một bảng có thể kéo theo sửa nhiều consumer. **Data liberation** là đưa những bộ dữ liệu cần chia sẻ ra các luồng có hợp đồng để hệ thống khác có thể nhận dữ liệu mà không truy vấn trực tiếp implementation database.

~~~mermaid
flowchart LR
    DB[Database nguồn / system of record]
    CAP[Snapshot + query, CDC log, hoặc outbox]
    MAP[Chọn ý nghĩa và ánh xạ sang event contract]
    BUS[Event broker / topic]
    CON[Consumer và derived views]
    SINK[Sink về hệ thống đang dùng nếu cần]
    DB --> CAP --> MAP --> BUS --> CON
    BUS --> SINK
~~~

Trong lúc di chuyển, database cũ thường vẫn là **system of record**: nơi người dùng hoặc ứng dụng ghi sự thật ban đầu. Broker trở thành nguồn dữ liệu dùng chung cho những consumer đã đăng ký, nhưng chỉ đáng tin như vậy khi luồng được duy trì đầy đủ, có chủ sở hữu và có hợp đồng rõ ràng. Không nên tuyên bố mọi broker lập tức thay thế database nguồn.

Trong mô hình lý tưởng của chương, ứng dụng công bố thay đổi vào stream trước, rồi chính ứng dụng và các consumer khác dựng trạng thái của mình từ cùng luồng đó. Nếu luồng giữ đủ thay đổi và mọi bên áp dụng chúng theo cùng thứ tự, một bảng được materialize từ stream có thể khớp với nguồn; do độ trễ truyền dữ liệu, sự khớp đó thường là eventual consistency chứ không phải đồng bộ tức thời. Figure 4-3 minh họa publish trước rồi mới materialize; Figure 4-4 cho thấy các ứng dụng dựng bản chiếu từ luồng chung.

Mô hình ấy giả định hệ thống nguồn có thể đọc lại luồng để khôi phục trạng thái. Với hệ thống hiện hữu khó thay đổi, việc này có thể vướng thiếu người hiểu code, chi phí viết lại workflow lớn hoặc rủi ro tác động ngoài dự kiến. Khi ấy, luồng một chiều từ database vẫn là bước chuyển thực tế: database tiếp tục giữ quyền ghi và là system of record; stream là bản sao dùng chung, được duy trì sau nguồn một khoảng trễ và cần có cách đối soát. Việc xuất dữ liệu không tự biến broker thành nguồn có thẩm quyền, cũng không biến ứng dụng nguồn thành event-driven.

## 3. Hãy định nghĩa hợp đồng trước khi chọn connector

Trước khi chọn query, log CDC hay outbox, hãy chốt consumer cần nhận **sự thật nào**. Hợp đồng thường phải giải đáp: ai sở hữu event, event nói về thực thể nào, đây là sự kiện đã xảy ra hay bản ghi trạng thái mới, trường nào được công khai, version/schema được quản lý ra sao và consumer xử lý delete thế nào. Vì stream trở thành giao diện dữ liệu giữa các nhóm, sách khuyến nghị dùng format chung, schema tường minh có thể tiến hóa và bảo đảm chất lượng dữ liệu cơ bản; đừng buộc từng consumer tự đoán cấu trúc hoặc cách kiểm tra. Các nguyên tắc schema đã được giải thích ở bài [message, command và event](/vi/notes/messaging/messages-commands-events-and-contracts/) và bài [event encoding và schema](/vi/notes/messaging/event-contracts-schemas-and-meaning/).

Thời gian cũng có nhiều nghĩa. `occurred_at` có thể là thời điểm nghiệp vụ xảy ra; `captured_at` là lúc cơ chế capture đọc được thay đổi; `published_at` là lúc publisher gửi record. Chúng có thể khác nhau. Nếu dùng thời điểm publish để giả làm thời điểm nghiệp vụ, một connector bị chậm sẽ khiến dữ liệu lịch sử trông như vừa xảy ra.

Với luồng data liberation, sách đề xuất sắp các record theo timestamp của thay đổi và đưa timestamp `updated_at` gần nhất từ row nguồn vào event header, để thời gian trong stream phản ánh lúc thay đổi được ghi nhận thay vì lúc publisher phát chậm hay nhanh. Chỉ dựa vào đó khi ý nghĩa và cách cập nhật timestamp ở nguồn đã được xác nhận; `updated_at` thường là thời điểm row đổi, không phải nhật ký từng hành động nghiệp vụ. Hãy giữ riêng `occurred_at`, `captured_at` và `published_at` nếu chúng trả lời các câu hỏi khác nhau.

Khi nguồn chỉ lưu `updated_at`, hai lần sửa nhanh có thể bị gộp thành trạng thái cuối; một lần sửa kỹ thuật có thể không đáng phát thành event nghiệp vụ. Vì vậy thứ tự theo timestamp của row không mặc nhiên là thứ tự của mọi hành động trong workflow.

## 4. Ba hướng lấy thay đổi giải quyết ba kiểu nguồn khác nhau

Sách tập trung vào ba hướng chính để lấy dữ liệu từ một state store: query, log CDC và outbox. Một số hệ có thêm change-data table do database duy trì; trigger có thể bổ sung cho các hướng đó trong một hệ thống hiện hữu.

| Cách lấy | Nguồn record | Điểm mạnh | Chi phí hoặc điểm mù |
| --- | --- | --- | --- |
| Query-based | Truy vấn snapshot và các row thay đổi | Dùng được với nhiều data store; query có thể lọc hoặc join theo nhu cầu | Polling tải nguồn; hard delete thường biến mất khỏi kết quả; nhiều lần sửa có thể chỉ còn trạng thái cuối |
| Log-based CDC | Transaction/change log của database | Thay đổi đến gần thời điểm commit; có thể thấy insert, update và delete; ít truy vấn quét bảng thường kỳ | Cần database, log và connector phù hợp; dễ phơi schema nội bộ; cần quản lý checkpoint, bootstrap và dung lượng log |
| Outbox / bảng hàng đợi | Ứng dụng ghi các event đã chọn vào hàng đợi trong database | Có thể commit ý định event cùng thay đổi nghiệp vụ và giữ payload theo hợp đồng công khai | Cần tích hợp với code/database; tăng tải ghi/đọc; cách dọn hàng và gửi vẫn cần được thiết kế |
| Change-data table có sẵn | Database ghi các row change vào bảng theo dõi | Connector có thể query thay đổi mà không đọc trực tiếp transaction log | Thường vẫn là row-level data; cần kiểm tra cách giữ delete, retention và tải đọc |
| Trigger | Logic trong database ghi thêm thay đổi vào bảng capture | Có thể ghi cùng transaction với thao tác gây trigger; hữu ích cho một số hệ hiện hữu | Chạy ngay trên đường ghi; nhiều trigger khó đổi và khó scale; lỗi schema có thể chỉ phát hiện sau đó |

Change-data table không đồng nghĩa với outbox dù cả hai đều là bảng. Bảng change-data thường ghi lại row change mà cơ chế capture nhìn thấy; outbox do ứng dụng chủ động ghi event mà domain muốn công bố. Hình dạng lưu trữ giống nhau không tạo ra cùng ý nghĩa.

Chi phí cũng nằm ở các chỗ khác nhau. Query polling tăng lượt đọc vào nguồn; outbox và trigger thêm ghi trên đường xử lý nghiệp vụ; log CDC giảm quét bảng định kỳ nhưng cần đủ chỗ cho log và tài nguyên chạy connector. Vì vậy hãy đo tải đọc/ghi, độ trễ từ lúc commit đến lúc consumer nhận được, và dung lượng log hoặc bảng hàng đợi đang giữ lại. Một con số throughput riêng lẻ không cho biết hệ thống đang chịu chi phí ở đâu.

Riêng outbox có thể hầu như không đáng kể ở database nhỏ, ít tải, nhưng trở nên đắt khi nguồn lớn, có nhiều bảng được capture hoặc request ghi vốn đã nặng. Hãy so chi phí đó với phần vận hành cần thiết để đọc và giải mã log; đây là quyết định theo từng hệ, không phải quy tắc rằng outbox luôn rẻ hơn hay log CDC luôn miễn phí.

Không có một lựa chọn tốt nhất cho mọi hệ. Câu hỏi là nguồn nào có thể cung cấp baseline đáng tin, loại thay đổi cần giữ, độ trễ chấp nhận được, ai kiểm soát schema và đội nào chịu trách nhiệm khi luồng sai.

## 5. Query cần một baseline trước khi có incremental update

Query-based capture thường bắt đầu bằng **bulk load**: lấy tập dữ liệu hiện có để consumer hoặc topic có trạng thái nền. Sau đó cơ chế mới lấy phần thay đổi tiếp theo. Nếu chỉ bật query incremental mà chưa có baseline, consumer có thể nhận một update cho thực thể chưa từng được tạo ở phía nó.

Lấy toàn bộ một tập dữ liệu lớn có thể tốn tài nguyên hoặc quá lâu; hãy đo trên đúng data store và chia snapshot thành phần nếu cần. Khi snapshot đang chạy vẫn có thể phát sinh ghi mới, nên thiết kế phải nêu rõ snapshot đại diện cho thời điểm nào và những thay đổi trong lúc quét sẽ được đưa vào phần incremental nào. Cắt đôi snapshot và CDC mà không có ranh giới chung có thể làm mất hoặc áp dụng lặp thay đổi.

Query cũng có lợi khi cần một tập con có chủ ý: dùng view hoặc materialized view để giấu cột nội bộ, join nhiều bảng thành một hình dạng dễ tiêu thụ, hoặc chỉ xuất các partner đủ điều kiện. Các query khác nhau có thể chạy theo chu kỳ riêng để đáp ứng nhu cầu freshness mà không phải chạy mọi query tốn kém thường xuyên như nhau. Trước khi tạo view công khai, hãy xem các field bị bỏ có thật sự nằm ngoài phạm vi không: boundary rõ không nên âm thầm làm tập dữ liệu chia sẻ trở nên thiếu; nếu mô hình nguồn trộn lẫn các sự thật không liên quan, có thể cần refactor có chủ đích.

Polling thường xuyên hơn có thể giảm độ trễ downstream nhưng làm tăng tải nguồn. Đảm bảo một query đã hoàn tất trước khi lần chạy chồng lấn phát các row cũ đè lên trạng thái mới; full scan chậm có thể cần chu kỳ dài hơn hoặc read replica, với chi phí được nêu rõ. Event stream chỉ đầy đủ và cập nhật ngang với query cùng lịch chạy của nó.

## 6. Cursor theo thời gian hoặc ID cần chứng minh rằng không bỏ sót row

Một cách đơn giản là truy vấn `updated_at > last_seen_time`. Cách này cần nguồn cập nhật timestamp đáng tin. Nếu hai row có cùng timestamp mà chỉ lưu timestamp làm cursor, điều kiện strict `>` có thể bỏ qua row còn lại. Nếu đồng hồ hoặc precision timestamp không đủ, các cập nhật gần nhau cũng dễ va vào cùng mốc.

Cursor kết hợp `(updated_at, primary_key)` xử lý được trường hợp nhiều row có cùng timestamp trong một lần đọc: so thứ tự theo cả hai trường. Nhưng nó không tự sửa được `updated_at` bị đặt sai, một transaction ghi trước nhưng commit sau, hay một lần cập nhật không đổi timestamp. Dùng một khoảng overlap để đọc lại một phần dữ liệu rồi upsert idempotently có thể giảm rủi ro, nhưng đổi lại có duplicate và phải có chính sách xung đột.

Một lựa chọn khác là `id > last_seen_id`. Nó phù hợp hơn với record bất biến hoặc bảng outbox có ID tăng dần. Tuy nhiên, “ID được cấp sau” không phải lúc nào cũng có nghĩa “transaction commit sau”: transaction có thể lấy số ID rồi commit muộn hơn transaction đã lấy số lớn hơn. Nếu con trỏ vượt qua mốc chưa commit, record đó có thể đến trễ phía sau cursor. Cần xác nhận cách cấp ID và commit của nguồn, hoặc chọn log/overlap/checkpoint an toàn hơn.

Query incremental còn có các giới hạn khác: hard delete không xuất hiện trong kết quả; polling chỉ nhìn thấy một số thời điểm nên có thể gộp nhiều lần sửa; query nặng có thể làm chậm database; lần quét chậm chồng lên lần kế tiếp có thể gây cạnh tranh hoặc ghi trạng thái cũ lên trên mới. Nếu không thể thêm cursor đáng tin, query pattern có thể không phù hợp.

Timestamp cursor còn có một tiền đề dễ bị bỏ quên: nguồn phải có cột `updated_at` và mọi đường cập nhật liên quan phải đổi cột đó. Một lần sửa không cập nhật timestamp có thể rơi khỏi lần đọc kế tiếp. Query connector cũng thường sống ngoài ứng dụng sở hữu database; đổi cột hợp lệ ở nguồn vì thế có thể làm mapping hoặc event schema ở ngoài vỡ. Hard delete cần soft-delete, tombstone hoặc cơ chế capture khác nếu consumer phải biết row đã biến mất. Polling cho trạng thái nhìn thấy theo từng đợt, không phải lịch sử đầy đủ của từng lần chuyển trạng thái.

## 7. Log-based CDC cần bootstrap, checkpoint và chỗ chứa log

Transaction log ghi lại thay đổi theo cơ chế của database. Một connector đọc log thường phát các record thay đổi đã commit, lưu vị trí đã xử lý, rồi tiếp tục từ checkpoint sau khi khởi động lại. Vì có thể đọc lại phần cuối sau một sự cố, phía downstream nên giả định có thể nhận lặp và xử lý theo identity ổn định; xem thêm [bài về idempotency của consumer](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/).

Log thường không được giữ từ ngày đầu của database. Vì vậy connector cần ghép **snapshot ban đầu** với điểm bắt đầu trong log sao cho mọi thay đổi trong lúc snapshot được chụp đều nằm về một phía của ranh giới hoặc được phát bù. Cần có overlap/checkpoint xác định; “snapshot xong rồi mới bật CDC” có một khoảng trống mà write có thể rơi vào.

Log CDC có thể phát hiện hard delete và giảm nhu cầu quét nguồn liên tục, nhưng nó nhìn thấy cấu trúc mà database ghi. Nếu consumer nhận nguyên các bảng chuẩn hóa, nó phải hiểu foreign key và join nội bộ. Thay schema database cũng có thể làm hỏng pipeline bên ngoài, dù thay đổi đó hợp lệ với ứng dụng nguồn.

Không phải database nào cũng giữ một log thay đổi đầy đủ hoặc có connector sẵn để đọc nó. Một số hệ cung cấp API thay đổi làm lớp trung gian—chẳng hạn MongoDB Change Streams hoặc giao thức replication nội bộ của Couchbase—nên đừng mặc định chúng giống hệt binlog hay WAL. Theo cách trình bày của sách, Debezium là lựa chọn phổ biến cho các database quan hệ và có thể phát tới Kafka hoặc Pulsar; Maxwell là ví dụ reader cho MySQL và Kafka. Đây là ảnh chụp công cụ trong ấn bản sách, không phải ma trận hỗ trợ hiện hành; hãy kiểm tra phiên bản và connector thực tế trước khi chọn.

Sách mô tả checkpointed log CDC là **at-least-once**: sau crash, connector có thể đọc lại từ vị trí cuối đã lưu. Với luồng dùng để cập nhật trạng thái entity, duplicate thường chấp nhận được nếu consumer upsert idempotently theo khóa ổn định. Điều đó không có nghĩa một business event có thể bị áp dụng lặp an toàn; consumer vẫn cần event ID, deduplication hoặc quy tắc nghiệp vụ tương ứng.

## 8. PostgreSQL logical decoding cho thấy CDC cần nhiều hơn một connector

Trong PostgreSQL, **logical decoding** đọc thay đổi từ WAL qua replication slot và output plugin. WAL là log vật lý phục vụ khôi phục; output plugin diễn giải thay đổi theo định dạng mà consumer có thể đọc. **Logical decoding** là khả năng giải mã thay đổi, còn **logical replication** là một cách dùng nó để đưa dữ liệu từ publisher sang subscriber.

Với snapshot được gắn đúng vào vị trí log, connector có thể lấy trạng thái nền rồi tiếp tục từ vị trí đó. PostgreSQL hỗ trợ exported snapshot cho một replication slot để đọc trạng thái database tại điểm bắt đầu tương ứng với change stream. Điều này giúp tránh khe hở giữa “đã quét bảng” và “bắt đầu đọc WAL”.

Replication slot giữ lại WAL cần thiết cho consumer chậm hoặc tạm dừng. Đó là điều giúp nó tiếp tục từ vị trí đã xác nhận, đồng thời cũng là rủi ro vận hành: slot bỏ quên có thể giữ WAL và tài nguyên catalog lâu hơn dự kiến. Phải theo dõi tiến độ slot, dung lượng đĩa và tình trạng connector; bỏ slot đang cần có thể khiến không còn log để tiếp tục.

Logical decoding mặc định cho biết row mới của INSERT và UPDATE; khả năng có row cũ cho UPDATE/DELETE phụ thuộc `REPLICA IDENTITY`. PostgreSQL 18 cũng không biến DDL thành change event qua logical decoding. Vì vậy một consumer không thể mặc định rằng log sẽ giải thích đầy đủ `ALTER TABLE` hoặc mọi giá trị trước khi xóa.

Debezium PostgreSQL connector dùng logical decoding và replication slot để đọc các thay đổi; tài liệu hiện hành yêu cầu slot và publication riêng cho mỗi connector, đồng thời cảnh báo WAL có thể tăng khi connector không theo kịp. Đây là chi tiết của PostgreSQL/Debezium, không phải thuộc tính giống hệt của mọi database hay mọi connector.

## 9. Outbox cho ứng dụng chọn điều nó muốn công bố

Outbox khác với việc tuyên bố mọi row change là event. Ứng dụng sở hữu domain chọn lúc nào thay đổi đáng kể, tên event nào đúng, trường nào an toàn để công khai, và ghi event đó cùng thay đổi business trong một transaction cục bộ. CDC có thể đọc bảng outbox thay vì phát toàn bộ bảng nội bộ.

### Tách chuyển trạng thái nghiệp vụ khỏi lời gọi broker

Trong *Microservices Patterns*, aggregate biết khi nào trạng thái của nó đổi và có thể trả các domain event tương ứng cho service; `KitchenService` nạp `Ticket`, gọi thao tác `accept()`, rồi mới nhờ publisher phát event. Sách cảnh báo nếu aggregate gọi messaging API trực tiếp thì business model bị buộc vào hạ tầng; service mới là nơi có thể giữ dependency tới publisher. Một biến thể khác cho aggregate root ghi event vào danh sách nội bộ để service lấy ra sau đó. Đó là hai cách cài đặt trong ví dụ Java, không phải yêu cầu phải dùng superclass hay framework cụ thể.

Áp dụng vào Go của repository này, model vẫn là dữ liệu thuần: use case/service kiểm tra transition, cập nhật state và tạo event data khi fact đã đúng; repository ghi state cùng outbox trong local transaction, còn publisher/relay lo việc gửi. Như vậy ta giữ được ranh giới nghiệp vụ–transport mà sách muốn, đồng thời tuân theo quy tắc không đặt business method trong model. Publisher có thể được giới hạn theo aggregate/event type để một service không vô tình phát event thuộc miền khác.

Outbox có thể tách theo từng bảng được capture hoặc dùng một bảng chung. Trong cả hai cách, cập nhật bảng nghiệp vụ và thêm hàng outbox phải commit cùng một transaction; nếu chỉ một phía thành công, trạng thái database và điều được phát sẽ lệch nhau, đôi khi khó phát hiện và sửa. Đây là cách làm có chủ đích nhưng xâm lấn hơn log CDC: ứng dụng hoặc database phải đổi, nên đội sở hữu nguồn cần tham gia. Database giữ hàng outbox bền vững cho tới khi relay chuyển chúng đi; relay thường đọc hàng chờ, publish rồi mới xóa hoặc đánh dấu đã xử lý. Nếu broker đã nhận event nhưng relay chết trước khi checkpoint hoặc dọn hàng, lần chạy sau có thể publish lại. Vì vậy đường relay phổ biến có at-least-once, còn bảo đảm cụ thể phụ thuộc xác nhận của broker, connector và cách dọn hàng.

Một primary key có thể đổi nhiều lần rất nhanh, nên hàng outbox cần định danh thứ tự ổn định. Ghi đè hàng cũ giúp chỉ giữ trạng thái mới nhất nhưng phải tìm và sửa hàng trước, tăng chi phí, đồng thời làm mất các lần đổi không được phát. Sách dùng ID tự tăng, cấp lúc insert, để sắp thứ tự publish; sách cũng khuyên lưu `created_at` để giữ thời điểm record được tạo tại nguồn thay vì thay bằng giờ publisher gửi. Hai trường này phục vụ hai câu hỏi khác nhau: ID cho thứ tự đọc của hàng outbox, còn timestamp giữ mốc thời gian nguồn để scheduler có thể interleave các luồng. Đừng suy ra ID tự tăng tạo ra một thứ tự toàn cục cho mọi transaction hoặc thay thế quy tắc thứ tự theo entity.

Với PostgreSQL và Debezium, Outbox Event Router là một cách biến row outbox thành message: cấu hình mặc định dùng ID event, loại aggregate, aggregate ID và payload để tạo header, topic, key và value. Aggregate ID làm message key có thể giúp các message cùng aggregate vào cùng Kafka partition; nó không tạo thứ tự toàn cục cho mọi aggregate.

Một outbox thường được xem như hàng đợi chỉ ghi INSERT; router của Debezium kỳ vọng các thay đổi outbox là INSERT và lọc DELETE của hàng outbox. Vì vậy xóa hàng sau khi phát không đồng nghĩa với một event nghiệp vụ “đã xóa”; chính sách dọn queue phải tách khỏi ý nghĩa payload mà consumer đọc.

Phần sâu về transaction kép, relay, xác nhận broker và crash window đã có trong [bài dual-write và ranh giới phát message](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/). Ở đây chỉ cần giữ khác biệt cốt lõi: outbox giúp producer ghi **ý định event có chủ đích**; connector chỉ chuyển ý định đó sang broker.

## 10. Eventification che mô hình nội bộ, nhưng cần duy trì phép join

Outbox hoặc log CDC không nhất thiết ánh xạ một-một từ bảng sang topic công khai. Một domain có thể nằm trong các bảng `User`, `Location` và `Employer`; nếu phát từng row cho mọi nhóm, mỗi consumer lại phải dựng lại phép join. Đó là cách làm lộ mô hình nội bộ và đẩy chi phí tái dựng sang nhiều đội.

Có thể giữ các stream row-change ở namespace riêng, dựng trạng thái trung gian rồi **eventify** thành một event `UserChanged` đủ dùng cho consumer công khai. Khi `Location` đổi, pipeline phải tìm những User bị ảnh hưởng và phát bản cập nhật cần thiết. Cách này tạo hợp đồng sạch hơn nhưng cần state, join, xử lý thay đổi đến lệch thứ tự và tài nguyên xử lý.

Lựa chọn khác là ứng dụng ghi payload đã denormalize vào outbox ngay trong transaction. Việc đó làm event gần với ý định domain hơn và tránh join downstream, nhưng tăng logic, dung lượng và chi phí ở đường ghi. Chọn vị trí denormalize dựa vào chủ sở hữu dữ liệu và SLA; đừng để mọi consumer tự suy luận schema database.

## 11. Schema database và schema event là hai lần tiến hóa khác nhau

Một cột mới trong database có thể là thay đổi hợp lệ cho ứng dụng ghi nhưng lại phá consumer đang mong payload có cấu trúc khác. Xóa cột, đổi tên hoặc đổi kiểu dữ liệu là thay đổi DDL; nó không tự động trở thành schema migration tương thích cho event stream.

Có hai nơi hợp lý để serialize và validate event; chúng đặt chi phí lỗi ở hai phía khác nhau của transaction.

**Serialize trước khi ghi outbox commit.** Ứng dụng tạo payload theo public schema, kiểm tra/serialize nó rồi ghi thay đổi business và event đã serialize vào database trong cùng transaction. Nếu validation thất bại, transaction rollback cả hai, nên database không nhận trạng thái nghiệp vụ mà không thể công bố đúng contract. Đây là bảo đảm mạnh nhất cho tính nhất quán giữa business state và payload đã lưu trong outbox; nó chưa bảo đảm broker hay downstream đã nhận event. Cách này còn cho phép một outbox chung chứa key, payload đã serialize và tên output stream để relay định tuyến. Đổi lại, serialization chạy trên đường ghi: CPU và latency tăng, và một lỗi hợp đồng phía event có thể khiến thao tác nghiệp vụ không được commit.

**Serialize sau khi ghi outbox.** Transaction nguồn lưu thay đổi business cùng dữ liệu outbox chưa serialize; publisher đọc record, chọn schema, serialize rồi mới gửi broker. Cách này giảm việc trong transaction và thường dùng outbox riêng cho từng domain model/public schema. Nhưng nếu serialization lỗi, transaction nguồn đã commit nên không thể rollback business state như thể chưa có gì xảy ra. Hàng lỗi cần được sửa hoặc xử lý thủ công; nếu publisher bỏ qua nó, các event hợp lệ phía sau có thể vượt lên trước trong stream. Khi dữ liệu không tương thích tích tụ, việc cứu từng record tốn thời gian và có thể cần dừng luồng để tránh thêm lỗi.

Chọn trước hay sau transaction theo chính sách nghiệp vụ: thao tác có được phép thất bại nếu public event không hợp lệ không, và đội nào có thể sửa dữ liệu đã commit? Nếu serialize trước, hãy tính chi phí ở write path; nếu serialize sau, cần một hàng lỗi, cảnh báo, quyền sửa/redrive và quy tắc giữ thứ tự rõ. Không lựa chọn nào tự biến relay thành một transaction phân tán với broker.

Query connector thường chỉ nhận ra schema mới sau khi bảng đã đổi. CDC log cũng có thể ghi metadata DDL, nhưng connector không phải lúc nào cũng phát hoặc hỗ trợ metadata đó cho downstream. Với PostgreSQL logical decoding, DDL không được xuất như row-change event. Hãy kiểm tra đúng database và connector đang dùng, lập quy trình đổi hợp đồng trước khi đổi nguồn, và test phép ánh xạ giữa schema nguồn–capture–event.

DDL có thể thêm, xóa hoặc đổi tên cột, đổi kiểu dữ liệu, hay thêm/bỏ giá trị mặc định. Một thay đổi hợp lệ trong bảng nội bộ vẫn có thể phá event contract. Ví dụ, nếu xóa cột không-nullable mà không có default, consumer dùng schema cũ vẫn chờ một giá trị nhưng không có dữ liệu thay thế; nếu không thể giữ tương thích, producer và consumer phải thống nhất contract mới trước khi phát thay đổi.

Các kiểu capture phát hiện DDL ở thời điểm khác nhau. Query connector có thể đọc schema hiện tại khi chạy query, suy ra event schema mới rồi kiểm tra compatibility, nhưng lúc ấy DDL đã áp dụng. CDC log có thể ghi DDL vào phần riêng của log để connector suy ra schema, song khả năng đọc và phát các thay đổi đó phụ thuộc database/connector. Chương sách ghi nhận Debezium khi ấy chỉ hỗ trợ thay đổi DDL của MySQL; đây là mô tả theo phiên bản của sách, không nên suy thành bảo đảm cho connector đang triển khai. Với change-data table, thay đổi schema có thể được đưa vào quy trình phát triển: sửa capture table và kiểm tra compatibility với output event schema trước khi phát hành migration nguồn. Đây là quy trình hai bước giúp lỗi bị chặn trước production.

Trước khi đổi tên, xóa hoặc đổi kiểu một cột đang được capture, hãy tìm mọi nơi phụ thuộc vào nó: câu query, schema của change-data table, trigger, connector và consumer. Có thể triển khai trường mới theo cách tương thích trước, cập nhật mapping và consumer, rồi mới gỡ trường cũ. Nếu thay đổi không thể giữ tương thích, cần một kế hoạch cutover riêng—chẳng hạn tạm dừng luồng, tạo phiên bản contract mới hoặc lấy lại baseline—và phải kiểm tra connector cụ thể có thể tiếp tục từ checkpoint nào.

## 12. Trigger hữu ích cho vài hệ thống hiện hữu, nhưng nằm ngay trên đường ghi

Trigger `AFTER INSERT/UPDATE/DELETE` có thể ghi row vào bảng audit/change-data trong transaction của thao tác nguồn. Nếu trigger lỗi, thao tác gây trigger có thể cùng thất bại; tính nguyên tử này hữu ích khi hệ thống hiện hữu không có log/connector thích hợp.

Hình 4-12 minh họa trigger ghi row thay đổi vào bảng capture cùng timestamp và sequence ID để publisher đọc theo tiến trình xác định. Ở Hình 4-13, một consumer khác đọc bảng, validate/serialize rồi mới publish. Nếu validation thất bại, row không thể thành event hợp lệ nếu chưa được xử lý; thường cần người can thiệp theo quy trình nghiệp vụ. Hãy so schema của bảng capture với output event schema trong kiểm thử trước khi deploy.

Trigger có mặt trên phần lớn relational database; với ít bảng, cấu hình và bảo trì có thể đơn giản, còn logic tùy biến cho phép chỉ đưa các trường cần thiết ra downstream. Vì chạy inline, trigger có thể gây tải và latency không chấp nhận được; số trigger cần quản lý tăng theo số tập dữ liệu, thay đổi DDL dễ bị bỏ sót, và lỗi thường chỉ lộ sau khi ghi capture. Một số database cho phép gọi hàm viết bằng ngôn ngữ khác để validate schema ngay trong trigger—sách nêu C, Python và Perl trong bối cảnh PostgreSQL—nhưng hỗ trợ phụ thuộc hệ và việc chạy logic đó vẫn tăng độ phức tạp, chi phí. Trigger phù hợp hơn với nguồn hiện hữu có tải và schema ổn định, số bảng được giới hạn, khi database không có cơ chế capture hiện đại khả dụng. Nếu đã có log/CDC phù hợp, hãy so sánh chi phí trước khi tự thêm trigger, nhất là khi phải quản lý hàng chục hoặc hàng trăm bảng.

## 13. Sink và connector tập trung vẫn cần chủ sở hữu ở hai đầu

Luồng dữ liệu có thể đi từ một hệ thống hiện hữu ra broker, rồi **sink** trở lại database mà ứng dụng đang đọc; sink cũng có thể ghi dữ liệu xuống nền tảng phân tích hoặc kho dữ liệu như HDFS để chạy batch. Sink đọc event từ broker, tự theo dõi tiến trình tiêu thụ rồi ghi sang đích, nên có thể thay kết nối point-to-point mà chưa cần sửa ứng dụng đích. Có thể chạy bằng cấu hình trên framework chung hoặc bằng một microservice do đội sản phẩm tự vận hành.

Một framework tập trung như Kafka Connect giảm việc mỗi đội tự viết toàn bộ tích hợp. Sách cũng nêu Apache Gobblin và Apache NiFi làm ví dụ về framework có thể query nguồn rồi đẩy kết quả vào event stream; tăng số instance có thể tăng năng lực capture. Đây là ví dụ trong sách, không phải khuyến nghị rằng hệ nào cũng cần framework dùng chung. Cách này đặc biệt hữu ích ở tổ chức lớn có nhiều data store và đội tích hợp: đội dùng connector chủ yếu cần chọn cấu hình, còn nhóm nền tảng vận hành runtime chung.

Đổi lại, framework tập trung tạo ranh giới trách nhiệm mới. Đội nền tảng chịu trách nhiệm sức khỏe, scale và connector; đội nguồn có thể đổi schema hoặc logic làm lượng dữ liệu và hành vi connector thay đổi; nhóm consumer chịu trách nhiệm dùng đúng contract. Framework vẫn khỏe nhưng một thay đổi ở nguồn có thể làm connector hỏng, và chỉ đội nền tảng nhìn thấy lỗi trước. Khi số kết nối tăng, phụ thuộc liên đội và việc phối hợp thay đổi cũng tăng, nên phải ghi rõ ai theo dõi, ai báo lỗi và ai sửa ở mỗi đầu.

CDC connector giúp khởi động data liberation; nó không nên mặc nhiên trở thành đích đến của kiến trúc event-driven. Nếu tổ chức chỉ thêm source và sink cho mỗi lần tích hợp, ứng dụng có thể không bao giờ học cách phát và tiêu thụ event theo nghĩa nghiệp vụ. Với sản phẩm phức tạp, đang phát triển và có nhu cầu event lớn, hãy lên kế hoạch để đội sản phẩm sở hữu việc phát event và contract của mình; với sản phẩm ít tài nguyên hoặc chỉ bảo trì, connector dùng chung có thể là lựa chọn kinh tế hơn. Dù chọn hướng nào, các đội cần thỏa thuận rõ schema/data model, ordering, latency, correctness và mức dịch vụ.

## 14. Nhìn luồng event như cơ chế duy trì dữ liệu dẫn xuất

Search index, cache, materialized view và bảng phân tích thường là **derived data**: kết quả được tính từ system of record qua một phép biến đổi. Nếu tất cả thay đổi đi qua một nguồn có thứ tự xác định, các consumer có thể xây lại biểu diễn của mình từ dữ liệu đầu vào mà không cần ghi đồng thời vào nhiều hệ độc lập.

Chương 13 của DDIA nhấn mạnh một nguyên tắc cho các biểu diễn liên quan: hãy để một hệ thống quyết định thứ tự của thay đổi đầu vào, rồi duy trì các view từ chính luồng đó. Nếu ứng dụng ghi riêng database và search index, hai nơi có thể áp các cập nhật xung đột theo hai thứ tự khác nhau. Dùng CDC hay một log event do ứng dụng sở hữu là lựa chọn triển khai; điều cốt yếu là các view có cùng một nguồn thay đổi và quy tắc order trong phạm vi cần giữ. Bài [batch, stream và tích hợp dữ liệu](/vi/notes/messaging/batch-stream-models-and-data-integration/) theo dấu race khi hai write path tự quyết định thứ tự.

Một giao diện truy vấn liên hợp có thể giúp đọc từ nhiều hệ thống như một nơi. Nhưng nó không tự đồng bộ các lần ghi giữa chúng. Luồng log/event giải quyết một phần bài toán khác: truyền thay đổi để những hệ thống lưu trữ chuyên biệt duy trì dữ liệu dẫn xuất. Ghép thêm database và connector có chi phí vận hành; nếu một sản phẩm tích hợp đã đáp ứng workload, tách hệ thống chỉ vì kiến trúc trông hiện đại sẽ tạo thêm việc mà chưa chắc có lợi.

Cách này đổi một số bảo đảm: thay vì mọi nơi cập nhật tức thời như trong một transaction đồng bộ, consumer bất đồng bộ có thể tạm thời đọc trạng thái cũ. Độ trễ đó là vấn đề **timeliness**; mất hoặc áp dụng sai thay đổi là vấn đề **integrity** và có thể tồn tại lâu dài. Consumer lag đo độ mới, không chứng minh mọi thay đổi đã được áp dụng đúng. Hãy nói rõ độ trễ được chấp nhận, đối soát độc lập ở cùng watermark, cách lần dữ liệu về nguồn và ai chịu trách nhiệm sửa sai. Bài [correctness của pipeline và exactly-once](/vi/notes/messaging/stream-delivery-correctness-and-exactly-once/) đi sâu vào kiểm tra đầu-cuối và repair.

Không phải mọi ứng dụng cần một broker và nhiều database. Hệ tích hợp có thể ít vận hành hơn và nhanh hơn cho workload phù hợp. Chỉ nên tách thành nhiều thành phần khi access pattern, quy mô, quyền sở hữu hay khả năng phục hồi thực sự cần chúng. Chi tiết ordering, replay và dựng lại projection nên được học cùng bài tương ứng của Messaging, không suy ra từ việc “đã có CDC”.

## 15. Theo khách hàng c-17 từ row change đến event công khai

Giả sử hệ thống hiện hữu lưu địa chỉ giao hàng trong `customers`. Trước hết, consumer cần baseline để biết c-17 đang ở địa chỉ nào. Sau đó người dùng đổi địa chỉ; ứng dụng commit thay đổi và outbox trong một transaction.

~~~sql
BEGIN;

UPDATE customers
SET shipping_address = 'District 5', updated_at = '2026-11-02T10:05:00Z'
WHERE customer_id = 'c-17';

INSERT INTO outbox_events (event_id, aggregate_id, event_type, payload)
VALUES (
  'evt-c17-42',
  'c-17',
  'CustomerShippingAddressChanged',
  '{"customerId":"c-17","shippingAddress":"District 5","version":42}'
);

COMMIT;
~~~

Trace theo từng ranh giới:

1. Database commit trạng thái mới và event có chủ đích cùng nhau. Nếu transaction rollback, cả hai cùng biến mất.
2. CDC đọc thay đổi đã commit. Connector có thể đọc bảng outbox hoặc một nguồn row-change riêng, tùy thiết kế.
3. Router chuyển event có `event_id` ổn định, aggregate key `c-17`, loại `CustomerShippingAddressChanged` và payload đã chọn sang topic.
4. Kho hàng hoặc dịch vụ giao vận đọc hợp đồng công khai và cập nhật projection riêng; nó không cần truy vấn bảng `customers`.
5. Nếu connector bị dừng rồi đọc lại phần log cuối, consumer cần quy tắc chịu duplicate theo event identity. Nếu connector bỏ lỡ DDL hoặc schema nguồn đổi ngoài quy trình, pipeline có thể hỏng dù trước đó mọi record đều chạy.

Đổi điều kiện: một script nội bộ sửa `customers.segment` để chuẩn hóa dữ liệu. CDC tổng quát vẫn thấy row đổi, nhưng không có lý do tự động phát `CustomerShippingAddressChanged`. Ứng dụng có thể chỉ ghi outbox khi thay đổi có ý nghĩa; hoặc eventification layer lọc và ánh xạ row-change phù hợp. Nếu địa chỉ bị hard delete, query theo `updated_at` có thể không còn row để đọc, trong khi log CDC có thể có delete record; hợp đồng vẫn phải xác định consumer nên nhận một event xóa, một tombstone hay một snapshot trạng thái.

Điểm cần kiểm tra không phải là “connector có chạy không?” mà là: baseline có khớp với điểm bắt đầu log không, đúng nguồn nào được theo dõi, thay đổi nào tạo event, payload có tương thích không và khi phát lại thì consumer làm gì.

## 16. Tự kiểm tra

**1. CDC thấy `customers.address` đổi. Vì sao chưa đủ để đặt tên event là `CustomerAddressChanged`?**

Vì row change không cho biết đó là địa chỉ nào, thay đổi có ý nghĩa gì, hay có phải hoạt động nghiệp vụ cần công bố không. Chủ sở hữu domain phải chọn semantics và payload.

**2. Vì sao CDC thường cần snapshot trước hoặc cùng lúc với việc bắt đầu đọc log?**

Log có thể không chứa lịch sử từ đầu. Snapshot dựng baseline; ranh giới snapshot–log phải được phối hợp để không bỏ các thay đổi xảy ra trong lúc chụp.

**3. Cursor `updated_at > last_seen` có thể bỏ sót gì?**

Nhiều row có timestamp bằng nhau, timestamp không đổi, hard delete, transaction commit muộn hoặc cập nhật đến sau mốc cursor. Cần cursor có thứ tự đúng với nguồn, overlap có dedup, hoặc cơ chế log phù hợp.

**4. Outbox khác bảng CDC của database ở điểm nào?**

Outbox chứa event mà ứng dụng chủ động chọn và ghi cùng thay đổi nghiệp vụ. Bảng CDC có thể chứa biến động dữ liệu do nhiều đường ghi, kể cả thay đổi nội bộ không nên công bố.

**5. Replication slot giúp connector chịu gián đoạn thế nào, và gây rủi ro gì?**

Slot giữ vị trí đọc và WAL cần cho consumer bắt kịp. Nếu connector không tiến lên, database có thể phải giữ thêm WAL và catalog resource; cần monitor và dọn slot thật cẩn thận.

**6. Vì sao đổi kiểu một cột trong bảng không đồng nghĩa schema event đã tương thích?**

Database migration và event contract phục vụ các bên khác nhau. Consumer cũ có thể không hiểu kiểu mới; mapping, validation và cách triển khai producer/consumer cần được kiểm tra riêng.

**7. Nếu c-17 đổi địa chỉ hai lần trong một phút, query polling có thể khác log CDC ra sao?**

Query có thể chỉ đọc trạng thái cuối tùy cursor và tần suất; log CDC có thể giữ từng commit đã ghi nếu database/connector capture chúng. Cần quyết định consumer cần lịch sử hay chỉ trạng thái hiện tại.

**8. CDC có tự bảo đảm consumer biết một thay đổi đã được áp dụng không?**

Không. CDC đưa thay đổi tới pipeline; consumer còn có offset, transaction, retry và trạng thái riêng. Phạm vi xử lý lặp và hiệu ứng cục bộ được giải thích trong [bài consumer idempotency](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/).

## Tài liệu tham khảo

- Adam Bellemare, *Building Event-Driven Microservices*, Chương 4, “Integrating Event-Driven Architectures with Existing Systems”, PDF pp.71–96 (trang in 53–78).
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chương 5, mục 5.3.1–5.3.6, PDF pp.190–198; R0184 và R0192: mục đích, enrichment, tách transition aggregate khỏi messaging, publication/outbox và consumer cập nhật projection do mình sở hữu.
- Martin Kleppmann và Chris Riccomini, *Designing Data-Intensive Applications*, 2nd ed., Chương 13, “A Philosophy of Streaming Systems”, PDF pp.563–608 (trang in 539–584). Bài này dùng phần data integration, unbundling và dataflow; correctness, replay và request/response được mở rộng ở các bài chuyên biệt.
- [PostgreSQL 18: Logical Decoding](https://www.postgresql.org/docs/18/logicaldecoding.html), §§47.2, 47.2.2, 47.2.4–47.2.5; [Logical Replication Architecture](https://www.postgresql.org/docs/18/logical-replication-architecture.html), phần Initial Snapshot. Đối chiếu replication slot, output plugin và snapshot; truy cập 02/11/2026.
- [Debezium stable: PostgreSQL Connector](https://debezium.io/documentation/reference/stable/connectors/postgresql.html), phần snapshots, replication slots và WAL retention; [Outbox Event Router](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html), phần schema outbox, event ID/key, routing và thao tác INSERT/DELETE. Đây là hành vi được tài liệu hóa cho Debezium hiện hành, không phải bảo đảm chung của mọi connector; truy cập 02/11/2026.
- Đọc tiếp: [Dual write và ranh giới phát message](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/) để theo transaction producer, relay và crash window; [Consumer idempotency, inbox và side effect](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/) để xử lý giao lặp.

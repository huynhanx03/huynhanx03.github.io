---
title: "Làm giàu, trang trí và gom sự kiện thành phiên"
category: "Messaging"
tags: ["messaging", "data-pipelines", "enrichment", "sessionization", "ordering"]
description: "Theo dấu dữ liệu từ lúc được bổ sung ngữ cảnh, giữ lại bản gốc, gom thành session đến khi ghi theo đúng thứ tự; hiểu state, event đến muộn và giới hạn của từng cách."
updated: 2026-11-04
translationKey: "messaging/data-enrichment-decoration-and-sessionization"
draft: false
---

Một trang web nhận ba lượt nhấp của cùng một người dùng: mở trang sản phẩm, xem hướng dẫn rồi đặt hàng. Ta muốn thêm tên sản phẩm vào event, giữ lại dữ liệu thô để điều tra lỗi, gom các lượt nhấp gần nhau thành một phiên truy cập, rồi gửi kết quả sang một hệ thống khác theo đúng thứ tự. Mỗi bước làm dữ liệu hữu ích hơn theo một cách khác nhau; nếu trộn các mục tiêu đó vào một phép biến đổi, ta khó biết thông tin nào đến từ nguồn, thông tin nào do pipeline tính ra, và kết quả có thể thay đổi khi nào.

Bài này nối bốn câu hỏi: **thêm thông tin nào**, **đặt thông tin đó ở đâu**, **khi nào các event thuộc cùng một phiên**, và **làm sao giữ thứ tự khi ghi**. Bài [stream join, làm giàu dữ liệu và state](/vi/notes/messaging/stream-joins-enrichment-and-state/) giải thích sâu các kiểu join. Bài [window, aggregation và kết quả đến muộn](/vi/notes/messaging/windows-aggregation-and-late-results/) đi sâu vào window, tổng hợp và session gap. Ở đây ta dùng lại phần nền đó để nối chúng với hai pattern trang trí dữ liệu và hai cách ghi có thứ tự.

## 1. Mỗi phép biến đổi tạo ra một loại giá trị khác nhau

Hãy theo một event truy cập có `user_id`, `product_id`, `event_time` và `page`. Một **enrichment** tra `product_id` trong danh mục để bổ sung tên và nhóm sản phẩm. Một **decoration** giữ lại event gốc nhưng thêm kết quả đã tính hoặc ngữ cảnh lần chạy, chẳng hạn phiên bản mã. Một **aggregation** rút nhiều event thành một con số như số lượt xem. **Sessionization** nhóm các event thành một lượt hoạt động. Sau đó, một bước ghi có thứ tự bảo vệ thứ tự mà consumer sẽ quan sát.

Các bước này không thể thay nhau. Tên sản phẩm là dữ liệu có ý nghĩa với người dùng báo cáo; phiên bản job thường chỉ giúp đội vận hành điều tra; tổng lượt xem không còn chứa từng event ban đầu. Trước khi chọn schema, hãy nêu rõ người đọc cuối cần biết điều gì và dữ liệu nào phải còn để replay hoặc sửa kết quả.

## 2. Enrichment thêm sự thật từ một nguồn khác

Một event `product_id = "p-7"` chưa cho biết tên sản phẩm. Join với bảng sản phẩm có thể bổ sung `product_name = "Bình giữ nhiệt"`. Kết quả hữu ích hơn vì nó kết hợp hai nguồn, nhưng giờ ta phải biết bảng tham chiếu nào đã được dùng, khóa nào nối hai phía và việc thay đổi tên sản phẩm có sửa event cũ hay không.

Nếu dimension ít thay đổi, **Static Joiner** thường materialize dữ liệu tham chiếu rồi tra theo khóa. Nếu hai luồng cùng thay đổi, **Dynamic Joiner** cần quyết định event nào phải chờ, trong bao lâu và điều gì xảy ra khi phía còn lại đến trễ. Những cơ chế đó có state và giới hạn riêng; xem W195 trong bài stream join để theo dõi snapshot, lịch sử theo thời gian và chi phí buffer.

## 3. Decoration giữ bản gốc bên cạnh giá trị đã tính

Enrichment bổ sung một sự thật từ dataset khác. Decoration bổ sung một lớp mô tả hoặc một giá trị được suy ra trong quá trình xử lý. Ví dụ, từ `page` và `referrer`, job tính `referral_key`; từ `connected_since`, job tính `is_connected`; từ execution context, job ghi `job_version`.

Hai loại dữ liệu có thể cùng xuất hiện trong một event nhưng không nhất thiết có cùng người đọc. `referral_key` có thể là thuộc tính nghiệp vụ mà downstream cần dùng. `job_version` có thể chỉ dành cho người trực hệ thống. Sự khác biệt về mục đích này quyết định ta dùng Wrapper hay Metadata Decorator.

## 4. Wrapper tạo một phong bì cho dữ liệu gốc và dữ liệu đã tính

Khi nhiều nhà cung cấp gửi cùng loại event nhưng schema khác nhau, pipeline có thể cần một dạng đầu ra ổn định mà vẫn giữ nguyên đầu vào để debug. Pattern **Wrapper** đặt giá trị gốc trong một phần của record và giá trị đã tính trong phần khác. Các trường tính thêm có thể lấy từ input hoặc execution context, chẳng hạn processing time hay phiên bản job.

Hãy tưởng tượng event đầu vào là một phong bì còn nguyên dấu bưu điện. Pipeline có thể đính kèm phiếu đọc địa chỉ đã chuẩn hóa, nhưng vẫn giữ phong bì gốc để khi phân loại sai ta biết lỗi nằm ở dữ liệu nguồn hay phép chuẩn hóa. Nếu chỉ ghi kết quả đã phân tích, ta mất bằng chứng để điều tra hoặc áp dụng lại logic mới.

## 5. Có bốn cách đặt Wrapper trong dữ liệu dạng bảng

Wrapper có thể dùng với định dạng bản ghi trong luồng như Avro, Protobuf hoặc JSON, cũng như bảng có schema. Dù dữ liệu được tuần tự hóa ra sao, ý tưởng vẫn là giữ phần gốc và phần tính toán trong một hợp đồng có thể nhận biết được. Các cách trong Hình 5-4 của sách khác nhau ở vị trí chứa hai phần đó:

| Cách | Bố cục | Khi nào có thể phù hợp | Điều cần cân nhắc |
| --- | --- | --- | --- |
| 1 | Các trường gốc nằm trong một cột `struct`; các cột tính thêm nằm riêng cùng hàng | Consumer thường cần giữ nguyên object nguồn nhưng vẫn muốn truy vấn các giá trị dẫn xuất | Muốn đọc trường con trong object gốc có thể phải truy cập cấu trúc lồng |
| 2 | Các trường gốc nằm riêng; hàng tính thêm được gom vào một `struct` | Consumer chủ yếu dùng trường nguồn nhưng cần một nhóm kết quả tính toán | Muốn truy vấn riêng từng giá trị dẫn xuất phải truy cập cấu trúc lồng |
| 3 | Trường gốc và trường tính thêm ở cùng cấp | Consumer cần truy vấn linh hoạt theo cột | Tên cột và schema phải làm rõ trường nào là nguồn, trường nào là suy ra |
| 4 | Bảng gốc và bảng kết quả riêng, nối bằng một khóa duy nhất | Cần cô lập hai schema hoặc không thể sửa cấu trúc bảng gốc | Đọc cả hai phần phải join; khóa liên kết phải ổn định |

Hai cách đầu nhóm một phía của dữ liệu vào `struct`; cách thứ ba để tất cả các cột cùng cấp; cách thứ tư tách thành hai bảng. Sách lưu ý các cách đầu có thể đọc nhanh hơn, còn cách tách dữ liệu có thể chậm hơn nhưng giúp cô lập schema hoặc giữ nguyên cấu trúc gốc. Tốc độ thực tế vẫn phụ thuộc storage, projection và kiểu truy vấn; không có một layout nhanh nhất cho mọi workload.

Với dữ liệu dạng bảng, chính row đã là lớp bao bọc. Ta không cần nhét mọi cột vào một cột JSON lồng chỉ để tuyên bố đã “wrap”. Hãy chọn hình dạng theo cách consumer đọc, khả năng project cột, schema evolution và yêu cầu giữ cấu trúc gốc.

Các ví dụ trong sách cho thấy cách biến ý tưởng thành schema. Một event visit có thể giữ giá trị nguồn trong `raw_data` và đặt thông tin lần chạy như `job_version` trong `processing_context`, rồi ghi phong bì đó ra JSON. Một lựa chọn khác tạo `decorated` struct chứa các trường đã suy ra: `is_connected` có thể dựa trên việc `connected_since` có giá trị hay không, còn `page_referral_key` ghép thông tin trang và referral. Trong Spark SQL, `named_struct(name, value, ...)` gắn tên tường minh cho từng trường. Ta cũng có thể đưa các trường đã tính lên cấp cao nhất rồi gom đầu vào gốc vào một struct. Khi để mọi trường cùng cấp, quy ước tên phải giúp người đọc phân biệt nguồn gốc của từng giá trị.

## 6. Giữ bản gốc làm rõ provenance nhưng làm consumer phải hiểu thêm

Wrapper phân biệt phần chưa biến đổi và phần đã biến đổi. Điều đó giúp truy nguồn một giá trị, nhưng consumer cần biết phải đọc ở đâu. Một người dùng tìm `user_name` có thể phải ghép các trường từ hai phần. Vì vậy, Wrapper thường phù hợp với vùng dữ liệu trung gian như Silver layer hơn là schema cuối cùng đưa cho mọi người dùng.

Giá trị tính thêm cũng làm tăng dung lượng record và lưu lượng mạng. Nếu kho dạng cột hỗ trợ projection, truy vấn chỉ lấy các cột cần thiết có thể tránh đọc cả phần không dùng. Bản gốc được “giữ” trong schema không có nghĩa nó được bảo vệ khỏi ghi đè, xóa hay quyền truy cập quá rộng; các bảo đảm đó phải đến từ storage, policy và quy trình lưu trữ riêng.

## 7. Metadata Decorator dành cho ngữ cảnh kỹ thuật không nên lộ ra như dữ liệu nghiệp vụ

Giả sử mỗi record cần `job_version`, `processing_time` và `execution_id` để truy vết, nhưng người phân tích không cần các trường này khi đọc bảng bán hàng. **Metadata Decorator** đặt chúng trong lớp metadata của storage, thay vì làm chúng thành thuộc tính nghiệp vụ hiển thị như `product_name` hay `amount`.

Nếu hệ thống hỗ trợ metadata bản địa, hãy dùng đúng khả năng và đúng grain. Kafka record có thể mang một danh sách header key–value riêng với key và value; [`ProducerRecord` của Kafka 4.1](https://kafka.apache.org/41/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html) nhận danh sách này. Trong [Spark Structured Streaming 4.3.0](https://spark.apache.org/docs/4.3.0/streaming/structured-streaming-kafka-integration.html), schema ghi Kafka có thể chứa cột `headers` dạng array; khi đọc, `includeHeaders=true` đưa header vào row, và tài liệu yêu cầu Kafka client từ 0.11.0.0 trở lên để dùng headers. Ví dụ trong sách dùng option của phiên bản tại thời điểm viết, nên hãy đối chiếu đúng API đang chạy.

Object store có thể gắn metadata vào object/file. [Cloud Storage](https://docs.cloud.google.com/storage/docs/metadata) mô tả metadata key–value tách khỏi bytes của object; metadata ở grain này nói về cả file. Nếu các row trong file có execution context khác nhau, metadata cấp file không thể chỉ ra context riêng của từng row.

Không phải broker nào cũng có vùng header riêng. Schema hiện tại của [Kinesis `PutRecord`](https://docs.aws.amazon.com/kinesis/latest/APIReference/API_PutRecord.html) nhận data blob và partition key cùng các tham số ghi khác, nhưng không định nghĩa thuộc tính header riêng như Kafka. Vì vậy, pattern phải dựa trên khả năng thật của sink, không dựa trên tên “streaming”.

## 8. Khi kho không có metadata bản địa, ta có thể mô phỏng lớp này

Trong relational database hoặc kho không có metadata theo row, ta phải mô phỏng lớp này trong phần dữ liệu nhưng kiểm soát ai được đọc nó. Cách đơn giản là thêm cột `processing_context` vào từng row, rồi cấp cho consumer quyền đọc qua view bỏ cột kỹ thuật hoặc chỉ cấp privilege trên những cột được phép. Bảng 5-1 minh họa một row có `job_version` và `processing_time` trong context; nếu metadata thay đổi theo record thì cột này giữ đúng grain hơn tag cấp file.

Cách khác là chuẩn hóa context thành một bảng riêng. Mỗi lần chạy có một khóa ổn định cùng các giá trị như thời điểm nạp, phiên bản code và số lần thử; các row dữ liệu lưu khóa đó để truy ngược context. Sách minh họa việc ghi context của lần chạy trước rồi gắn khóa vào bảng visits. Cách này không lặp cả context trên mọi row, nhưng muốn tra cứu phải join và khóa liên kết phải còn truy cập được. Bảng kỹ thuật và cột khóa có thể chỉ dành cho nhóm vận hành.

View và column privilege là cơ chế phân quyền của database, không phải nhãn trang trí. PostgreSQL 18 cho phép cấp `SELECT` theo cột; với view, quyền truy cập bảng nền mặc định được kiểm tra theo owner của view, còn `security_invoker` đổi sang quyền của người truy vấn. Vì vậy, nếu người dùng vẫn có quyền đọc trực tiếp bảng gốc, view bỏ cột không che được cột ấy. Hãy kiểm tra quyền hiệu lực trên cả view, bảng nền và cột liên kết; cách triển khai cụ thể tùy database.

Metadata mô tả dữ liệu hoặc cách dữ liệu được tạo. Đừng giấu `shipment_address` hay `invoice_amount` trong lớp metadata chỉ vì một số người dùng không nên xem chúng. Đó là dữ liệu nghiệp vụ nhạy cảm và cần phân quyền theo nghĩa của dữ liệu, không phải đổi tên thành metadata.

## 9. Chọn Wrapper hay Metadata Decorator từ người đọc và grain

| Câu hỏi | Lựa chọn thường hợp lý |
| --- | --- |
| Consumer có cần dùng thuộc tính tính thêm như một phần dữ liệu nghiệp vụ không? | Wrapper hoặc cột nghiệp vụ riêng |
| Giá trị chỉ giúp debug, lineage hay vận hành? | Metadata Decorator |
| Một giá trị áp dụng cho cả file hoặc lần chạy? | Metadata cấp file/execution có thể tránh lặp ở từng row |
| Mỗi row có thể được tạo từ phiên bản hoặc lần chạy khác nhau? | Metadata theo row hoặc bảng ngữ cảnh liên kết từng row |
| Dữ liệu gốc không được đổi schema? | Giữ bảng nguồn và lưu phần tính riêng, liên kết bằng khóa |

Đây là quy tắc định hướng, không phải công thức tự quyết định. Một trường như `source_system` có thể là thuộc tính nghiệp vụ trong hệ này và metadata lineage ở hệ khác. Hãy nêu rõ ai đọc nó, nó áp dụng cho một row hay cả file, và liệu nó có ảnh hưởng quyết định nghiệp vụ.

## 10. Aggregation làm dữ liệu gọn hơn bằng cách bỏ chi tiết

Từ hàng nghìn lượt truy cập, dashboard có thể chỉ cần số lượt xem và thời lượng trung bình theo ngày, thiết bị và khu vực. **Distributed Aggregator** chia việc trên nhiều máy rồi tập hợp kết quả; **Local Aggregator** tính một kết quả bộ phận trên từng worker trước khi gửi qua mạng. Nếu phép tính có thể kết hợp đúng — chẳng hạn tổng và số lượng — local aggregation có thể giảm shuffle.

Không phải mọi thống kê đều có thể gộp bằng một con số trung gian. Trung vị chính xác có thể cần giữ nhiều dữ liệu hơn; key nóng vẫn có thể dồn tải vào một partition. Bài W194 giải thích cách chọn partial aggregate, repartition, window và session output; ở đây điều cần nhớ là aggregation giảm chi tiết, nên phải giữ nguồn hoặc có đường replay nếu sau này cần kết quả ở grain khác.

## 11. Session là một chuỗi hoạt động theo một key và khoảng im lặng

Một **session** (phiên hoạt động) gom event của cùng một key nếu khoảng cách giữa các event liên tiếp không vượt quá **session gap**. Giả sử key là `user_id` và gap là 20 phút. Event lúc 10:00, 10:05 và 10:15 cùng phiên vì hai khoảng lần lượt là 5 và 10 phút. Event lúc 10:45 mở phiên mới vì cách event trước 30 phút.

Gap không phải thời lượng cố định của session. Session có thể kéo dài nhiều giờ nếu người dùng tiếp tục hoạt động trước khi gap hết. Gap tĩnh áp dụng như nhau cho mọi event; một engine có thể hỗ trợ gap động nếu chính sách nghiệp vụ cần thời gian chờ khác nhau theo record. Session luôn hình thành theo key: nếu dùng `device_id` thay vì `user_id`, cùng một người có thể bị tách thành nhiều phiên.

## 12. Event time quyết định thứ tự nghiệp vụ; processing time chỉ nói lúc job xử lý

Event có thể đến ngoài thứ tự. Người dùng mở trang lúc 10:00 nhưng thiết bị mất mạng và chỉ gửi event lúc 10:20. **Event time** là lúc hoạt động xảy ra theo timestamp của event; **processing time** là lúc processor nhận hoặc xử lý nó. Session theo event time cần sắp xếp hoặc giữ state đủ để xử lý sự kiện đến muộn.

Watermark giúp runtime ước lượng tiến độ event time và quyết định khi nào có thể phát kết quả hoặc dọn state. Nó không chứng minh lịch sử đã đầy đủ. Một session gap cũng không tự quyết định hệ thống giữ state bao lâu sau khi phát kết quả; đó là retention/lateness policy riêng, phụ thuộc engine, watermark và yêu cầu sửa output.

## 13. Một event cũ có thể nối hai session đã được nhìn thấy riêng

Với gap 30 phút, lịch sử event-time của user `u-7` ban đầu có hai lượt:

| Event | Event time | Thời điểm hệ thống nhận |
| --- | --- | --- |
| Mở trang A | 09:40 | 09:40 |
| Mở trang C | 10:30 | 10:30 |

Khoảng cách 50 phút lớn hơn gap, nên ta có session A `[09:40]` và session C `[10:30]`. Sau đó một event đến muộn: mở trang B có event time `10:05`, nhưng chỉ được nhận lúc `10:40`. Khi xếp lại theo event time, A→B cách 25 phút và B→C cũng cách 25 phút. Cả ba event giờ thuộc một session.

Đây không phải ba session bị nối theo thời điểm nhận. Engine dùng timestamp nghiệp vụ và key; thời điểm nhận chỉ cho biết B đến muộn đến đâu. Nếu event đến sau khi state đã hết hạn hoặc engine không cho nhận late data, nó có thể bị bỏ, chuyển sang nhánh late-data hoặc cần backfill để dựng lại kết quả.

## 14. Khi ranh giới phiên đổi, output cũ phải được sửa theo hợp đồng

Nếu ta đã công bố `session-A` và `session-C`, rồi event B nối chúng lại, chỉ phát thêm một dòng session mới sẽ để lại hai kết quả cũ sai. Consumer cần một trong các hợp đồng rõ ràng: upsert theo khóa phiên, tombstone/xóa khóa cũ rồi ghi khóa mới, hoặc output có revision và chỉ rõ phiên bản nào thay thế phiên bản nào.

Khóa session cần ổn định với cùng input và cùng logic. Nếu khóa được tạo bằng `processing_time` hoặc thời gian hiện tại, restart có thể tạo ID khác cho cùng phiên. Một lựa chọn là dùng key nghiệp vụ cùng thời điểm event đầu sau khi đã xác định session; nhưng khi event muộn làm đổi thời điểm đầu, ID cũng có thể đổi. Ta phải thiết kế cả cơ chế phát correction, không chỉ công thức tạo ID.

## 15. Incremental Sessionizer tách dữ liệu thô, phiên đã hoàn tất và phiên còn chờ

Sessionization không bắt buộc phải chạy theo thời gian thực. Khi event nằm trong dữ liệu đã lưu và hệ thống chấp nhận công bố kết quả sau từng lần chạy, **Incremental Sessionizer** xử lý tiếp các partition mới cùng pending state. Khi cần kết quả cập nhật nhanh hơn, **Stateful Sessionizer** giữ phiên đang mở trong processor; lựa chọn giữa hai cách bắt đầu từ độ trễ chấp nhận được và nơi cần giữ state.

Pipeline batch có thể đọc partition event-time theo giờ. Trong ví dụ của sách, phiên đóng nếu không có lượt mới trong hai giờ; một lượt truy cập điển hình kéo dài từ vài phút đến ba giờ, nên có thể chạm tối đa ba partition liên tiếp. Nếu xử lý từng partition riêng, phiên có thể bị cắt đôi. **Incremental Sessionizer** nối dữ liệu mới với các phiên đang chờ từ lần chạy trước. Hình 5-6 thể hiện ba vùng lưu trữ:

1. **Input dataset** chứa event thô, thường được partition theo event time.
2. **Pending sessions** giữ những phiên chưa kết thúc để lần chạy tiếp theo nối thêm; đây là state riêng của pipeline, không phải bảng công khai cho consumer.
3. **Completed sessions** chứa output đã hoàn tất và có thể công bố cho người dùng.

Hình 5-6 cho thấy luồng chạy: đọc input mới cùng pending từ lần trước; xử lý từng session; phiên đã hoàn tất đi vào output công khai, phiên chưa hoàn tất quay lại pending để lần sau dùng tiếp. Với từng entity, job phải xét ba trường hợp: chưa có pending nên tạo phiên mới; có pending và có event mới nên khôi phục rồi tích lũy tiếp; có pending nhưng chưa có event mới nên khôi phục và kiểm tra lại điều kiện hết hạn.

Pending và completed có thể có schema khác nhau. Pending có thể cần execution ID hoặc dữ liệu phục hồi; completed cần hợp đồng ổn định cho consumer. Nếu muốn công bố phiên chưa kết thúc, hãy gắn cờ như `is_final = false`; nếu không, consumer có thể tưởng đó là kết quả cuối cùng.

## 16. Mỗi lần chạy phải khôi phục pending state trước khi quyết định kết quả

Với từng key, một batch có thể gặp ba tình huống: tạo session mới; khôi phục session pending rồi thêm event mới; hoặc khôi phục session nhưng không có event mới. Sau khi áp dụng event theo thứ tự, session đã qua điều kiện kết thúc được chuyển sang output completed; session vẫn hoạt động được ghi lại vào pending cho lần sau.

Mỗi entity đi qua ba trạng thái logic. **Khởi tạo** mở session khi gặp event bắt đầu hoặc điều kiện mở phiên; **tích lũy** thêm event mới vào phiên đang sống, có thể giữ danh sách trang theo thứ tự; **kết thúc** đóng phiên khi gặp event kết thúc hoặc khi khoảng im lặng vượt ngưỡng. Cả ba bước dùng key nghiệp vụ và mốc thời gian đã chọn, không chỉ nhìn ngày job chạy.

Điều kiện kết thúc có thể là event nghiệp vụ như `checkout` hoặc một khoảng không hoạt động. Với gap, job phải biết event mới nhất theo event time, không chỉ thời điểm partition kết thúc. SQL window/group-by có thể xử lý phần lớn logic; bước map/state tùy chỉnh cần thiết khi session phải giữ danh sách trang hoặc kết quả trung gian có cấu trúc.

Ví dụ batch trong sách biến ba trạng thái trên thành một lần chạy có thể khởi động lại. Orchestrator dọn riêng dữ liệu `completed` và `pending` thuộc phạm vi cần tính lại, rồi mới tạo lại session. Input mới được đưa vào bảng tạm theo phạm vi lần chạy; nếu truy vấn ghép session thất bại, lần retry có thể dùng lại tập input đã chuẩn bị thay vì nạp lại dữ liệu nguồn. Đây là bước ổn định đầu vào, không tự làm cho các lần ghi sau trở nên idempotent.

Truy vấn ghép input mới với pending trước đó phải đưa hai nguồn về cùng schema rồi mới gom theo key và thời gian. Ví dụ trong sách dùng `COALESCE` để lấy giá trị có sẵn, `LEAST`/`GREATEST` để giữ hai đầu mốc thời gian và `ARRAY_CAT` để nối danh sách trang. Thời điểm hết hạn chỉ cần tính lại khi session có event mới; nếu không có event mới, lần chạy vẫn khôi phục pending để quyết định session đã hết hạn hay còn mở. Kết quả được tách thành hai lần ghi: session còn chờ được giữ trong `pending`, còn session đã hết hạn được chuyển sang `completed`.

Sách dùng ngày chạy `ds` của Airflow để giới hạn dữ liệu cần dọn và gắn một lần chạy với phần dữ liệu của nó. Khi áp dụng, cần chọn đúng loại định danh: `ds` được suy ra từ logical date nên không phải mã duy nhất cho mọi lần chạy; `run_id` nhận diện một DAG run, còn `data_interval_start`/`data_interval_end` mô tả khoảng dữ liệu mà run xử lý. Vì vậy, khóa dùng để retry phải khớp với hợp đồng output: cùng một run retry cần nhận diện lại cùng công việc; các lần backfill có chủ đích phải xác định rõ chúng thay thế partition/kết quả nào. [Tài liệu Airflow giải thích các biến thời gian và phạm vi của chúng](https://airflow.apache.org/docs/apache-airflow/stable/templates-ref.html).

## 17. Backfill session có thể phải chạy lại các partition kế tiếp

Giả sử partition theo giờ và gap là hai giờ. Event cũ trong partition 09 có thể đổi session đi qua partition 10; kết quả partition 10 lại ảnh hưởng đến phần pending đưa sang 11. Sửa riêng một partition đầu vào mà giữ nguyên pending/completed downstream có thể tạo một trạng thái không tương thích: state mới được nối với output cũ.

Khi backfill, cần xác định ba phạm vi riêng: **đầu vào được đọc lại**, **pending/completed bị xóa hoặc thay thế**, và **kết quả được công bố lại**. Một cách đơn giản là xóa output liên quan từ partition mục tiêu trở đi rồi chạy lại tuần tự. Ví dụ 5-20 bắt đầu bằng các task orchestrator riêng để dọn completed và pending sessions trước khi sinh lại; phần SQL cụ thể tiếp tục ở trang sau. Cách chọn lọc theo entity có thể giảm compute, nhưng phải biết chính xác key nào bị ảnh hưởng và session nào cần thu hồi. Dùng execution ID cùng khóa ổn định để retry không tạo thêm phiên trùng.

Thời gian retention của input cũng là giới hạn. Nếu raw event đã bị xóa trước khi phát hiện lỗi, ta không thể dựng lại chính xác session cũ chỉ từ pending state đã hết hạn. Pipeline phải quyết định trước giữ raw bao lâu và khi nào một partition được xem là không còn sửa được.

Rerun mọi partition phía sau điểm backfill thường đơn giản để triển khai nhưng có thể rất tốn kém vì session phụ thuộc xuôi: sửa phiên ở 09:00 có thể đổi phiên 10:00, rồi trạng thái pending truyền sang 11:00. Backfill chọn riêng các entity bị ảnh hưởng có thể giảm lượng xử lý, đổi lại cần phát hiện chính xác entity và thêm một đường chạy phức tạp hơn.

## 18. Stateful Sessionizer giữ session mở trong state store của stream processor

Nếu freshness quan trọng, pipeline streaming có thể giữ state theo session key thay vì đợi batch kế tiếp. Mỗi event tìm state hiện tại; nếu session còn mở thì cập nhật, nếu không thì tạo state mới. Khi timeout xảy ra, processor phát session completed và xóa state. Có thể dùng API session-window có sẵn hoặc stateful operator tùy chỉnh khi gap cần quy tắc riêng.

Hình 5-7 tách state truy cập nhanh khỏi bản sao phục hồi: processor làm việc với state trong bộ nhớ, rồi đồng bộ state sang nơi lưu bền hơn theo chu kỳ. Bản trong bộ nhớ giúp cập nhật event nhanh; bản phục hồi giúp dựng lại tiến độ sau lỗi. Hai lớp này là vai trò trong thiết kế, không có nghĩa mọi engine dùng cùng một kiểu file hay cùng một lịch đồng bộ. Trong Spark Structured Streaming, state gắn với tiến độ truy vấn và checkpoint; API cụ thể của engine quyết định cách phục hồi.

Session window có sẵn thường diễn đạt một key cùng inactivity gap: event mới đến trước hoặc đúng ngưỡng thì kéo dài session hiện tại; khi khoảng cách vượt ngưỡng, session cũ đủ điều kiện kết thúc và event sau mở session khác. Đây là lựa chọn gọn khi API hỗ trợ đúng quy tắc gap và cách gom mà bài toán cần. Nếu logic cập nhật, hoàn tất hay output cần hành vi tùy chỉnh hơn, arbitrary stateful operator linh hoạt hơn nhưng đội ngũ phải tự xác định cách cập nhật state, hạn hết hạn, phát output và xử lý state khi phục hồi. Hãy so quy tắc đó với hợp đồng event đến muộn và output correction trước khi chọn API.

Sách cho thấy một stateful API thường tách rõ hợp đồng vào/ra và logic phiên. Phần khai báo nêu cột event-time làm mốc hết hạn, key gom nhóm, schema của session output, schema của pending state, chế độ phát kết quả và kiểu timeout. Hàm stateful mới quyết định cách tích lũy, hoàn tất rồi phát session. Ví dụ trong sách dùng Spark `applyInPandasWithState`; từ Spark 4.0, `transformWithState` là API thế hệ mới thay thế các API stateful cũ. Ý tưởng stateful mapping còn nguyên, nhưng không nên chép nguyên cú pháp từ sách sang phiên bản Spark hiện tại.

Gap biến thiên không nhất thiết luôn cần viết operator riêng. Spark Structured Streaming hiện cho `session_window` nhận biểu thức gap; một số engine có thể biểu diễn gap theo key ngay trong API window, còn quy tắc state/output phức tạp hơn cần arbitrary stateful processing. Hãy kiểm tra năng lực và semantics của đúng engine/version trước khi chọn giữa API window với hàm tự quản lý state. [Tài liệu Spark 4.3 mô tả session window, watermark và API stateful hiện hành](https://spark.apache.org/docs/4.3.0/streaming/apis-on-dataframes-and-datasets.html).

Checkpoint không được ghi sau mọi event. Trong mô hình của sách, job phục hồi từ checkpoint thành công gần nhất nên có thể đọc lại input chưa nằm trong checkpoint; sách gọi đây là xử lý at-least-once. Vì vậy, một lần ghi output có thể được thực hiện lại khi job khởi động lại. Không tạo session key từ đồng hồ hiện tại: cùng một session có thể nhận key khác sau restart. Dùng identity xác định từ dữ liệu ổn định, rồi vẫn định nghĩa cách thay thế output nếu event đến muộn làm đổi biên session. Bảo đảm checkpoint của engine và idempotency của sink là hai ranh giới riêng; xem thêm [state store, checkpoint và recovery](/vi/notes/messaging/state-stores-checkpoints-and-recovery/) cùng [ranh giới exactly-once của stream](/vi/notes/messaging/stream-delivery-correctness-and-exactly-once/).

## 19. Dùng event-time timeout để tránh đồng hồ máy làm phiên kết thúc sai

Timeout theo processing time dựa vào đồng hồ thực thi. Nếu job bị chậm do retry ghi, timeout vẫn có thể trôi qua trong lúc event chưa được xử lý; session có thể bị đóng sớm so với hoạt động nghiệp vụ. Timeout theo event time gắn với tiến độ timestamp của input, thường dễ diễn giải hơn với dữ liệu đến trễ.

Watermark và event timestamp không phải một công thức timeout duy nhất cho mọi engine. Bảng 5-4 trong sách so sánh deadline của state theo watermark với deadline theo event time:

| Key | Event time | Deadline theo watermark | Deadline theo event time | Watermark mới |
| --- | --- | --- | --- | --- |
| A | 10:00 | 10:10 | 10:10 | 09:59 |
| A | 10:01 | 10:09 | 10:11 | 10:00 |
| A | 10:08 | 10:10 | 10:18 | 10:07 |
| B | 10:15 | 10:17 | 10:25 | 10:14 |

Ở dòng A lúc `10:08`, watermark mới là `10:07`; hai chính sách đặt deadline tại `10:10` và `10:18`. Watermark chưa vượt `10:10` ở thời điểm đó, nên bảng đang so sánh mốc hết hạn chứ không nói timer đã chạy. Nếu watermark sau đó tiến qua deadline sớm hơn, state có thể được dọn trước cách tính dựa trên event time. Ví dụ cũng cho thấy các lựa chọn có thể trùng nhau ở một hàng nhưng khác nhau ở hàng khác. Dùng semantics của API đang chạy; đừng biến công thức minh họa Spark thành luật cho Flink hay Kafka Streams.

Trong Flink 2.3, event-time timer chỉ được gọi khi watermark tiến tới hoặc vượt timestamp đã đăng ký; processing-time timer chạy khi đồng hồ thực thi chạm mốc đó. Do vậy, một watermark đứng yên có thể giữ session mở dù đồng hồ máy vẫn chạy, còn timeout theo processing time có thể đóng phiên trong lúc input đang bị chậm. Quy tắc này là của Flink 2.3; Spark dùng API timeout/timer riêng, nên phải kiểm tra đúng phiên bản. [Flink 2.3 giải thích ProcessFunction và timer theo hai loại thời gian](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/process_function/).

Ví dụ 5-29 của sách đặt session window theo **event time**, dùng inactivity gap 10 phút và `allowedLateness` 15 phút; converter nhận các event trong window rồi tạo cấu trúc output cuối. Hai khoảng thời gian không cộng nghĩa: gap 10 phút quyết định event nào nối thành cùng hoạt động, còn 15 phút cho phép window đã qua mốc kết thúc vẫn giữ state để nhận event trễ. Theo Flink 2.3, event trong khoảng lateness có thể kích hoạt lần phát bổ sung; với session, event đến muộn còn có thể nối hai window chưa merge. Consumer vì vậy phải hiểu output bổ sung là phiên bản cập nhật, rồi upsert/deduplicate hoặc chấp nhận lịch sử điều chỉnh. [Flink 2.3 mô tả session gap, allowed lateness, late firing và window merge](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/windows/).

Trang 339 quay lại Bảng 5-4 để chỉ ra khác biệt bằng thời điểm cụ thể: state A đã hoạt động tám phút; khi event đầu tiên của B làm watermark mới thành `10:14`, chính sách hết hạn theo watermark có thể phát A vì mốc của nó là `10:10`, trong khi deadline event-time `10:18` vẫn ở phía trước watermark. Example 5-28 cho thấy thao tác chính: đọc state cũ, nối lượt truy cập mới, cập nhật timeout rồi lưu state. Đây là minh họa cho cập nhật state; đoạn mã bị cắt nên không suy ra một công thức timeout phổ quát từ nó.

Session gap, allowed lateness và thời gian lưu state là ba điều kiện khác nhau. Gap định nghĩa khoảng kết nối event; lateness quyết định event cũ còn được chấp nhận hay không; retention/state expiration quyết định khi nào processor xóa dữ liệu cần thiết. Kéo dài các mốc này giúp nhận nhiều event trễ hơn nhưng làm tăng state, checkpoint, phục hồi và độ trễ trước khi công bố session cuối. Xem thêm cách window, lateness và retention tương tác trong [bài về aggregation và late results](/vi/notes/messaging/windows-aggregation-and-late-results/).

## 20. Scale stateful job cần chuyển state theo key

Job stateless có thể tăng worker rồi chia batch mới. Với sessionizer, state key phải được chuyển đến worker mới trước khi worker đó tiếp tục xử lý key. Quá trình rebalance có thể làm chậm hoặc tạm ngừng xử lý và tốn thời gian khôi phục; scale vẫn làm được nhưng không miễn phí như thêm worker cho phép map độc lập.

Gap dài hơn cũng làm nhiều session cùng tồn tại lâu hơn, tăng RAM/disk, checkpoint và độ trễ output. Gap ngắn giảm chi phí nhưng có thể chia một lượt hoạt động nghiệp vụ thành nhiều phiên. Chọn gap bằng hành vi sản phẩm cần mô hình hóa; đo cardinality key, số phiên mở và phân phối thời gian giữa event để ước lượng state.

## 21. Có thứ tự trong truy vấn không đồng nghĩa thứ tự được ghi bền

`ORDER BY event_time` trong một truy vấn chỉ sắp xếp các dòng của kết quả truy vấn đó. Nếu pipeline gửi nhiều request đồng thời đến sink, request sau vẫn có thể được xác nhận trước request trước. Muốn giữ thứ tự cho mỗi entity, phải xác định **scope**: thứ tự nào được bảo vệ — theo user, thiết bị, đơn hàng hay toàn bộ stream — và sink bảo vệ nó ở ranh giới nào.

Thường không cần tuần tự hóa mọi entity. Ta có thể xử lý song song giữa key A và key B, nhưng giữ thứ tự giữa các event của cùng một key. Partition key hoặc ordering key của sink phải nhất quán với scope nghiệp vụ; nếu khóa chia nhỏ cùng một entity sang hai luồng, cơ chế ordering không thể tự nối lại trật tự. Ví dụ trong sách là đội xe: nếu vị trí GPS đến ngược thời gian, bản đồ có thể vẽ xe lùi hoặc nhảy qua chướng ngại vật. Thứ tự ở đây là thuộc tính cần giữ cho từng chiếc xe khi downstream dựng lại đường đi.

## 22. Bulk API có partial commit có thể ghi event sau trước event cũ

Giả sử một batch có ba event cùng entity: `10:00`, `10:10`, `10:20`. Sink chấp nhận `10:20` nhưng từ chối hai event trước vì throttle. Nếu ta retry ngay hai event cũ trong lúc batch tiếp theo đã gửi, consumer có thể thấy `10:20` trước `10:00` và `10:10`.

Partial commit khác hoàn toàn với toàn bộ request thành công hoặc thất bại. Một số API trả trạng thái riêng từng record; việc gửi lại cả batch có thể lặp các record đã ghi thành công. Ta cần vừa giữ đúng thứ tự vừa xác định record nào phải retry. Đây là lý do bài toán ordering liên quan đến idempotency, nhưng hai đặc tính vẫn khác nhau.

Bài toán trong sách là đồng bộ lượt truy cập từ các trang được nhúng sang API của từng đối tác. Job gom dữ liệu theo **processing-time window 10 phút**, tính aggregate theo từng phút, rồi xả từng nhóm provider/phút theo **event time**. Đây là hai trục khác nhau: cửa sổ mười phút gom việc để giảm chi phí, nhưng không thay cho hợp đồng thứ tự của từng provider và phút. Nếu chỉ sort toàn bộ request mà không xử lý phản hồi từng dòng, record mới có thể được ghi trước record cũ.

Sách nêu `PutRecords` của Kinesis, `BatchWriteItem` của DynamoDB và bulk API của Elasticsearch làm ví dụ partial commit. Tài liệu hiện hành của DynamoDB nói cả batch không phải một giao dịch atomic: item chưa xử lý được trả về trong `UnprocessedItems`; Elasticsearch trả kết quả theo từng action trong `items[]` và báo có lỗi bằng `errors`. Vì vậy, xem trạng thái từng record rồi retry đúng phần còn lại theo chính sách của sink; HTTP response thành công không đồng nghĩa mọi item đã được ghi. [DynamoDB `BatchWriteItem`](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_BatchWriteItem.html) · [Elasticsearch Bulk API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-bulk).

## 23. Bin Pack Orderer xen kẽ key vào các lô nhưng chỉ một event mỗi key mỗi lô

**Bin Pack Orderer** sắp xếp input theo grouping key rồi event time. Sau đó nó chia thành các delivery bin sao cho mỗi bin có tối đa một event cho mỗi key. Các bin được gửi lần lượt; chưa được phép chuyển sang bin sau khi bin hiện tại còn record chưa được xác nhận.

Với key A có `A1`, `A2` và key B có `B1`, `B2`, bin đầu chứa `A1, B1`; bin sau chứa `A2, B2`. Nếu `B1` thành công nhưng `A1` lỗi, ta retry A1 trong bin hiện tại. B2 chưa được gửi, nên không thể vượt B1; A2 cũng chưa được gửi, nên không thể vượt A1. Trong mỗi bin, các entity khác nhau vẫn có thể ghi song song hoặc theo bulk.

Hình 5-9 cho một trace cụ thể sau khi sort theo key rồi event time:

| Delivery bin | Record được đóng chung |
| --- | --- |
| 1 | `K1@09:04`, `K2@09:04`, `K3@10:15` |
| 2 | `K1@10:00`, `K2@10:00` |
| 3 | `K1@10:04` |

Mỗi bin có nhiều nhất một record của mỗi key; bin sau chỉ được gửi khi bin trước đã hoàn tất. Trace này cũng cho thấy giới hạn quan trọng: K3 lúc `10:15` nằm trong bin 1, trước K1/K2 lúc `10:00` ở bin 2. Bin Pack giữ chronology **riêng từng key**, không tạo thứ tự event-time toàn cục giữa những entity độc lập.

Trong ví dụ Spark của sách, bước chuẩn bị sắp xếp dữ liệu trong từng partition rồi gọi writer cho partition đó. Writer duyệt các row theo thứ tự: khi `visit_id` đổi, nó đặt lại chỉ số bin về 0; mỗi row được thêm vào bin ở vị trí hiện tại, rồi chỉ số tăng lên. Vì vậy, lượt đầu của mỗi visit vào bin đầu, lượt thứ hai vào bin kế tiếp. Bản thân code panel bị cắt nên đây là mô tả theo phần prose và control flow nhìn thấy, không phải bản chép lại mã.

Cách này cần cùng một key có thứ tự nhất quán trong cùng phạm vi xử lý. Local sort không tự tạo thứ tự toàn Spark job; nếu các row của một `visit_id` bị tách sang những partition độc lập, mỗi partition có thể tạo bin riêng và không biết bin còn lại. Cần phân vùng dữ liệu theo key trước bước local sort hoặc dùng một cơ chế khác bảo đảm mọi record của key vào cùng writer. Ví dụ còn giữ danh sách bin trong bộ nhớ của task trước khi giao; partition quá lớn làm tăng memory pressure, nên cần đo kích thước partition và lượng buffered records.

Pattern này giảm số request so với gửi từng record, nhưng cần sort và logic tạo bin. Nó bảo vệ thứ tự trong phạm vi một execution; nó không tự giải quyết việc toàn pipeline chạy lại sau khi vài bin trước đã được công bố. Một lần chạy lại có thể phát lại record cũ sau khi execution mới đã ghi record mới. Nếu retry cả bin cũng có thể duplicate record thành công, nên cần retry theo trạng thái từng record, idempotency theo event ID khi có thể, và chính sách replay ở cấp pipeline.

## 24. FIFO Orderer đơn giản hơn nhưng trả giá bằng request và độ trễ

**FIFO Orderer** gửi từng record theo thứ tự và chờ acknowledgement rồi mới gửi record tiếp theo trong cùng scope. Một bulk API có thể mô phỏng cách này nếu chỉ cho một request in-flight tại một thời điểm và API có semantics commit toàn phần thích hợp. Gửi từng event đơn giản hơn Bin Pack nhưng làm tăng round trip và thường giảm throughput.

Ví dụ trong sách lọc một số visit rồi chuyển chúng sang stream khác theo **processing order** mà job quan sát được. Nó không đệm để gom bulk và cũng không sort theo event time; yêu cầu “đến sớm thì gửi sớm” mới là hợp đồng. Có thể gửi từng record qua API đơn hoặc dùng bulk request với concurrency bằng 1. Trong cả hai trường hợp, writer phải nhận acknowledgement của record/request hiện tại trước khi gửi phần tiếp theo. Bulk chỉ an toàn nếu sink có full-commit semantics hoặc ứng dụng xử lý rõ trạng thái từng item; concurrency bằng 1 không làm một batch partial-commit trở thành atomic.

Hai request cùng in-flight có thể đảo thứ tự: request chứa record mới hoàn tất trước, request cũ thất bại rồi mới được retry. Kafka producer có thể giải quyết bằng cách giới hạn `max.in.flight.requests.per.connection` ở 1, hoặc dùng idempotent producer trong cấu hình được hỗ trợ; chi tiết version/client nằm ở mục sau. Kinesis cần `PutRecord` tuần tự với cùng ordering scope, thay vì giả định `PutRecords` có cùng bảo đảm.

Gửi từng record tạo round trip nhiều hơn một bulk request và làm tăng latency, nhất là khi volume lớn. Có thể chạy nhiều process đồng thời giữa các key, nhưng mỗi process phải sở hữu tập key ổn định và gửi từng key tuần tự. Nếu cùng key được giao cho hai process, FIFO cục bộ của mỗi process không tạo ra một thứ tự chung.

FIFO chỉ nói thứ tự gửi/ghi trong scope đã định; nó không đảm bảo exactly-once. Nếu sink đã nhận event nhưng acknowledgement cho nguồn bị mất, restart có thể gửi event lần nữa: thứ tự có thể vẫn đúng nhưng side effect bị lặp. Cần idempotency key, transaction phù hợp hoặc quy trình reconciliation để xử lý ranh giới đó; xem [delivery semantics và exactly-once](/vi/notes/messaging/stream-delivery-correctness-and-exactly-once/) cùng [idempotency khi cập nhật dữ liệu](/vi/notes/messaging/pipeline-idempotency-updates-and-immutable-data/).

## 25. Cài đặt ordering phụ thuộc semantics của dịch vụ

| Dịch vụ | Cơ chế và phạm vi cần nhớ |
| --- | --- |
| Amazon Kinesis Data Streams | `PutRecords` có thể thành công một phần và không bảo đảm thứ tự. `PutRecord` tuần tự với cùng client và partition key có thể dùng `SequenceNumberForOrdering` (sequence của record trước) để bảo đảm sequence tăng nghiêm ngặt trong scope đó; sequence không tạo total order giữa các shard. Nếu stream bật service-managed distribution (`AUTO`), AWS yêu cầu không gửi `SequenceNumberForOrdering` và không áp dụng ordering theo partition key. |
| Google Cloud Pub/Sub | Dùng cùng `ordering_key`, publish các message của key đó trong cùng region và bật ordering ở subscription. Bảo đảm chỉ áp dụng trong từng key; không có thứ tự chung giữa hai key khác nhau. Redelivery một message có thể kéo theo redelivery các message sau của key đó, nên ordering không loại duplicate. |
| Apache Kafka producer | Tài liệu producer Kafka 4.1 bật idempotence mặc định nếu không có cấu hình mâu thuẫn; yêu cầu `acks=all`, retries lớn hơn 0 và `max.in.flight.requests.per.connection ≤ 5`. Với idempotence, các giá trị in-flight hợp lệ vẫn giữ thứ tự trong partition; khi tắt idempotence, retry với nhiều request đang bay có thể làm batch sau xuất hiện trước. Đây là bảo đảm của producer/broker trong partition, không phải exactly-once cho side effect ngoài Kafka. |

Pub/Sub và Kinesis biểu diễn thứ tự theo hai cách khác nhau. Trong Pub/Sub, `ordering_key` là nhãn nhóm các message liên quan, chẳng hạn `customer-42`; nó không phải sequence number của message trước. Nếu cùng key được publish trong một region và subscription bật ordering, các message của key được giao theo thứ tự publish. Message của `customer-99` có thể xen vào trước hoặc sau chúng vì Pub/Sub không định thứ tự giữa hai key. Khi một message bị redeliver, các message phía sau cùng key cũng có thể được giao lại, nên consumer vẫn cần xử lý duplicate.

Ví dụ Kinesis trong sách nối sequence qua từng lần ghi. Giả sử ta ghi tuần tự bằng cùng client và partition key `customer-42`:

1. Gửi event A bằng `PutRecord`; response trả sequence `sA`.
2. Chờ response đó, rồi gửi event B với `SequenceNumberForOrdering=sA`; response trả `sB`.
3. Gửi event C với `SequenceNumberForOrdering=sB`.

Ứng dụng truyền sequence vừa nhận của record trước vào request kế tiếp. Cách này yêu cầu các lần ghi nối tiếp trong cùng scope; sequence number thuộc về shard và không tạo thứ tự toàn cục giữa các shard. Với phân phối `AUTO`, AWS không áp dụng hợp đồng theo partition key và yêu cầu không gửi `SequenceNumberForOrdering`.

Idempotence của Kafka ngăn producer retry ghi thêm một bản sao message trong stream trong phạm vi cơ chế producer đó. Nó không tự gộp offset nguồn, database đích hay lời gọi API vào cùng một transaction. Với side effect ở nhiều hệ thống, vẫn cần thiết kế transaction hoặc idempotency ở từng ranh giới.

Hai ví dụ Kafka 5-34/5-35 dùng `queue.buffering.max.ms`, tên cấu hình của librdkafka; tài liệu hiện hành ghi `linger.ms` là alias của `queue.buffering.max.ms`. Java producer của Apache Kafka cũng dùng `linger.ms`, nhưng phải đọc cấu hình theo đúng client. Vì vậy, không chép tên cấu hình giữa các client chỉ vì chúng nói về cùng thời gian gom batch. Kafka 4.1 cho phép idempotent producer có tối đa năm request chưa được xác nhận; điều kiện là idempotence bật, `acks=all`, retries lớn hơn 0 và concurrency không quá 5. Nếu bỏ idempotence mà vẫn cho nhiều request in-flight, một batch sau có thể commit trước batch lỗi đang retry.

Ví dụ ở cuối sách tăng thời gian chờ gom batch để buffer có cơ hội đầy hơn trước khi gửi. Đổi lại, event có thể chờ lâu hơn mới được phát. Thời gian gom batch ảnh hưởng độ trễ và kích thước request; `max.in.flight` điều khiển số request đang chờ xác nhận. Hai núm này giải quyết hai phần khác nhau của throughput và thứ tự.

Các API và cấu hình thay đổi theo version. Trước khi triển khai, kiểm tra đúng SDK/client và version đang chạy. Không biến bảo đảm theo key/partition thành “toàn bộ dữ liệu luôn theo thứ tự”.

## 26. Đặt ranh giới của mỗi bảo đảm trước khi chọn pattern

| Nhu cầu | Pattern phù hợp để cân nhắc | Phần vẫn phải tự xử lý |
| --- | --- | --- |
| Bổ sung dimension cho event | Static hoặc Dynamic Joiner | Snapshot, key, thời gian hiệu lực, late data và state join |
| Giữ raw và kết quả tính trong một hợp đồng dữ liệu | Wrapper | Schema evolution, kích thước và cách consumer truy cập hai phần |
| Lưu execution context không dành cho người dùng cuối | Metadata Decorator | Metadata theo row/file, quyền truy cập và khả năng của storage |
| Tạo phiên theo khoảng hoạt động trong batch | Incremental Sessionizer | Pending state, chạy lại partition sau, tính idempotent |
| Tạo phiên liên tục với độ trễ thấp | Stateful Sessionizer | Checkpoint, state expiration, watermark, rebalance và output correction |
| Ghi theo thứ tự với partial bulk success | Bin Pack Orderer | Retry từng record, execution retry và duplicate |
| Ghi theo thứ tự với logic đơn giản | FIFO Orderer | Throughput, acknowledgement bị mất và side effect trùng |

Pattern chỉ đặt một ranh giới bảo vệ. Wrapper không làm schema tự tương thích; watermark không chứng minh nguồn đã gửi đủ; Bin Pack không làm retry toàn pipeline exactly-once; FIFO không thay idempotency của consumer. Mỗi câu khẳng định phải gắn với key, execution, partition, state hay transaction cụ thể.

Nhìn lại Chương 5, các pattern tạo giá trị theo hai hướng. Enrichment và decoration thêm ngữ cảnh hoặc cách biểu diễn nhất quán. Aggregation giảm chi tiết để dữ liệu dễ hiểu hơn, ở môi trường cục bộ hoặc phân tán; sessionization tổng hợp hoạt động bằng pattern phù hợp với batch tăng dần hoặc stream thời gian thực. Ordering là một yêu cầu riêng ở đầu ra: Bin Pack gom record thành các lượt ghi có điều phối, còn FIFO đổi thêm lượt trao đổi mạng lấy cách gửi dễ theo dõi hơn. Các pattern này dựa vào xử lý lỗi và idempotency để vận hành qua retry; Chương 6 chuyển sang câu hỏi kế tiếp là nối và điều phối các bước tạo dữ liệu thành một data flow.

## 27. Tự kiểm tra: event cũ có thể nhập hai session thành một không?

User `u-7` có event lúc `09:40` và `10:30`, gap là 30 phút. Hai event ban đầu tạo hai session. Sau đó event `10:05` đến lúc `10:40`. Hãy cho biết kết quả nếu state còn được giữ và event được chấp nhận; rồi xét trường hợp state đã hết hạn.

**Lời giải.** Khi sắp theo event time, khoảng `09:40 → 10:05` là 25 phút và `10:05 → 10:30` cũng 25 phút. Vì cả hai đều không vượt gap, ba event tạo thành một session. Nếu processor đã dọn state hoặc lateness policy loại event này, lần streaming hiện tại có thể không nhập chúng lại; ta phải đưa event vào late-data path hoặc backfill các partition liên quan, rồi sửa/xóa hai kết quả đã công bố trước. Cùng event vì vậy có thể cho kết quả khác tùy state còn sống hay không — retention là một phần của semantics quan sát được.

## 28. Nguồn và phạm vi

Bài này diễn giải phần liên quan trong Chương 5, “Data Value Design Patterns”, của *Data Engineering Design Patterns*, PDF trang 259–358, gồm phần Summary ở pp.357–358: Static/Dynamic Joiner (được mở rộng ở bài W195), Wrapper, Metadata Decorator, Local/Distributed Aggregator (bài W194), Incremental/Stateful Sessionizer, Bin Pack Orderer, FIFO Orderer, các ví dụ, Hình 5-4, 5-6, 5-8, 5-9 và Bảng 5-1 đến 5-4. Các pattern có nội dung giao nhau nên mỗi cơ chế được giải thích chính ở bài được liên kết thay vì chép lại toàn bộ.

Các hành vi sản phẩm được đối chiếu với tài liệu chính thức truy cập ngày 04/11/2026: [Spark SQL `named_struct`/`struct` 4.3.0](https://spark.apache.org/docs/4.3.0/api/sql/struct-functions/), [Spark Structured Streaming–Kafka 4.3.0](https://spark.apache.org/docs/4.3.0/streaming/structured-streaming-kafka-integration.html), [Spark Structured Streaming state store 4.3.0](https://spark.apache.org/docs/4.3.0/streaming/apis-on-dataframes-and-datasets.html), [Spark `transformWithState` 4.3.0](https://spark.apache.org/docs/4.3.0/streaming/structured-streaming-transform-with-state.html), [Airflow template variables](https://airflow.apache.org/docs/apache-airflow/stable/templates-ref.html), [Kafka 4.1 `ProducerRecord`](https://kafka.apache.org/41/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html), [Kafka producer configuration](https://kafka.apache.org/41/generated/producer_config.html), [Kinesis PutRecord](https://docs.aws.amazon.com/kinesis/latest/APIReference/API_PutRecord.html) và [PutRecords](https://docs.aws.amazon.com/kinesis/latest/APIReference/API_PutRecords.html), [Cloud Storage object metadata](https://docs.cloud.google.com/storage/docs/metadata), [PostgreSQL 18 privileges](https://www.postgresql.org/docs/18/ddl-priv.html) và [`CREATE VIEW`](https://www.postgresql.org/docs/18/sql-createview.html), [Pub/Sub message ordering](https://docs.cloud.google.com/pubsub/docs/ordering) và [Flink 2.3 windows](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/windows/), [Flink 2.3 `ProcessFunction` timers](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/process_function/), [Flink 2.3 stateful stream processing](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/concepts/stateful-stream-processing/) và [checkpointing](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/ops/state/checkpoints/), [DynamoDB `BatchWriteItem`](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_BatchWriteItem.html), [Elasticsearch Bulk API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-bulk), [Kafka 4.1 producer configuration](https://kafka.apache.org/41/configuration/producer-configs/), [librdkafka configuration](https://docs.confluent.io/platform/current/clients/librdkafka/html/md_CONFIGURATION.html), và [Kinesis producer behavior với service-managed distribution](https://docs.aws.amazon.com/streams/latest/dev/service-managed-pk-producing-behavior.html). Pattern trong sách mô tả cách tổ chức pipeline; API cụ thể có thể khác theo version và không tự mang cùng một guarantee.

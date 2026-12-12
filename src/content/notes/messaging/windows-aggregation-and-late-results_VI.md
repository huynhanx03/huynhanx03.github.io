---
title: "Window, aggregation và kết quả đến muộn"
category: "Messaging"
tags: ["messaging", "stream-processing", "windows", "aggregation", "late-data"]
description: "Theo dõi phép tính doanh thu qua tumbling, sliding và session window; phân biệt lúc nhận event, lúc phát kết quả và lúc state hết hạn."
updated: 2026-11-15
translationKey: "messaging/windows-aggregation-and-late-results"
draft: false
---

Một cửa hàng muốn hiển thị doanh thu theo từng phút. Giao dịch có thể được gửi ngay, gửi trễ vì mất mạng, hoặc được điều chỉnh bằng một khoản hoàn tiền. Nếu hệ thống cộng mỗi event vào phút máy chủ nhận nó, báo cáo sẽ trả lời “máy chủ nhận tiền lúc nào?” chứ không trả lời “giao dịch thuộc về phút nào?”. Nếu chờ chắc chắn không còn event cũ, một stream có thể phải chờ vô hạn.

Để giải bài toán, ta cần tách ba quyết định. **Window assignment** là quy tắc gán sự kiện vào cửa sổ thời gian; **trigger** là điều kiện khiến engine tính hoặc phát kết quả; **retention** là thời gian trạng thái xử lý (**state**) còn được giữ. Chúng liên quan nhau nhưng không phải một quyết định.

Bài trước giải thích [event time, processing time và watermark](/vi/notes/messaging/event-time-processing-time-and-watermarks/). Bài này dùng những khái niệm đó để xây window, tính aggregate, xử lý event đến muộn và chọn hợp đồng để consumer (dịch vụ đọc kết quả) hiểu các lần sửa.

## 1. Câu hỏi kinh doanh quyết định cách chia window

Giả sử mỗi bản ghi là một thay đổi doanh thu của cửa hàng: bán hàng cộng tiền, hoàn tiền trừ tiền. Báo cáo hỏi: “Trong mỗi phút theo giờ sự kiện, doanh thu thuần của cửa hàng là bao nhiêu?”

Trước khi chọn API, ta cần biết timestamp nào có ý nghĩa, ranh giới mỗi phút nằm ở đâu, event đến sau lần công bố đầu có được sửa kết quả không, và consumer sẽ nhận một kết quả cuối hay một chuỗi cập nhật. Nếu chưa chốt các câu hỏi này, “window một phút” chưa nói đủ về hành vi hệ thống.

Một ví dụ khác là giá cổ phiếu cập nhật liên tục và ta muốn hiển thị trung bình trượt của năm phút gần nhất. Mỗi báo giá mới có thể làm đổi kết quả; nếu producer mất kết nối rồi gửi bù dữ liệu của hai giờ trước, hệ thống phải biết những báo giá ấy thuộc các cửa sổ cũ nào và có còn được nhận hay không. Ví dụ này nối trực tiếp câu hỏi về **window** với [event time, processing time và watermark](/vi/notes/messaging/event-time-processing-time-and-watermarks/).

Window không chỉ gom số liệu cho aggregate. Khi join hai stream, hệ thống cũng thường chỉ ghép các event nằm trong cùng một lát thời gian. Vì vậy, một cửa sổ còn định nghĩa event nào được xem là có quan hệ với nhau; bài [stream join, enrichment và state](/vi/notes/messaging/stream-joins-enrichment-and-state/) giải thích thêm khóa join và giới hạn thời gian.

## 2. Gán event vào window khác với xử lý event

Cửa sổ thời gian (**window**) là một nhóm hữu hạn được tạo từ dòng sự kiện có thể dài vô hạn. Với event-time window, từng sự kiện (**event**) được xếp theo timestamp sự kiện, không phải thời điểm xử lý. Một window có thể dài một phút dù stream chạy nhiều ngày; nó chỉ gom những event có timestamp thuộc khoảng của nó.

Window assignment trả lời “event này đóng góp vào những nhóm nào?”. Nó chưa nói khi nào nhóm được tính, output ghi ra sao, hay state cũ bị xóa lúc nào.

Nhiều API dùng khoảng nửa mở, chẳng hạn [10:00:00, 10:01:00). Event đúng 10:01:00 thuộc phút kế tiếp. Producer, engine và báo cáo phải thống nhất ranh giới; nếu không, event ở đầu phút có thể bị đếm hai lần hoặc không được đếm.

## 3. Tumbling window tạo các nhóm cố định, không chồng lấn

Một tumbling window dài một phút có các khoảng liên tiếp:

| Cửa sổ | Khoảng event time |
| --- | --- |
| 1 | [10:00, 10:01) |
| 2 | [10:01, 10:02) |
| 3 | [10:02, 10:03) |

Mỗi event thuộc đúng một cửa sổ cho cùng một key. Đây là lựa chọn tự nhiên cho “doanh thu của từng phút” vì mỗi giao dịch chỉ đóng góp vào một bucket.

Tumbling dễ tổng hợp và giải thích, nhưng truy vấn “15 phút vừa qua” có thể phải đọc nhiều bucket rồi cộng lại. Cửa sổ cố định không tự tạo ra báo cáo trượt liên tục.

*Building Event-Driven Microservices* dùng Figure 6-10 để minh họa các cửa sổ liền nhau tại các mốc trừu tượng t, t+1, t+2. Các chấm theo user cho thấy event ở mỗi thời điểm chỉ rơi vào một bucket. Ví dụ nghiệp vụ trong sách là tìm giờ có lượng sử dụng sản phẩm cao nhất.

## 4. Sliding và hopping window tạo các nhóm chồng lấn

Một cửa sổ dài năm phút có thể bắt đầu mỗi phút. Các nhóm chồng lấn: event lúc 10:04 có thể đóng góp vào cửa sổ bắt đầu lúc 10:00, 10:01, 10:02, 10:03 và 10:04, tùy định nghĩa của engine và ranh giới cuối. Một event vì thế có thể cập nhật nhiều aggregate.

Một số hệ thống gọi các cửa sổ cố định có kích thước và bước trượt này là **hopping windows**; khi bước bằng kích thước, chúng trở thành tumbling window. Framework khác dùng **sliding window** cho nhóm chồng lấn. Kafka Streams 4.4 phân biệt hopping TimeWindows với SlidingWindows: cửa sổ sliding của Kafka được xác định theo cặp record cùng key có timestamp nằm trong một khoảng tối đa, không đơn giản là bucket cố định mở mỗi phút. Hãy đọc định nghĩa API thay vì suy từ tên chung.

Cửa sổ chồng lấn hữu ích khi cần cập nhật thường xuyên, như doanh thu của năm phút gần nhất. Đổi lại, event có thể cập nhật nhiều state, làm tăng ghi state và số lần cập nhật output.

Kafka: The Definitive Guide tách rõ hai tham số: **window size** là khoảng dữ liệu được gom, còn **advance interval** (hop) là mức cửa sổ dịch mỗi lần. Ví dụ window năm phút, hop một phút tạo các cửa sổ chồng lấn; khi hop bằng năm phút, cửa sổ trở thành tumbling. Tần suất tính lại kết quả là câu hỏi khác: engine có thể phát sau mỗi event hoặc theo lịch mà không đổi event thuộc cửa sổ nào.

Còn một lựa chọn độc lập là **mốc căn cửa sổ**. Nếu báo cáo căn theo phút của đồng hồ, bucket năm phút bắt đầu ở 00:00; nếu một job căn theo lúc ứng dụng khởi động lúc 03:17, bucket đầu có thể là 03:17–03:22. Những bucket khác nhau khiến hai pipeline không thể so kết quả chỉ bằng nhãn “5 phút”. Kafka Streams 4.4 quy định tumbling TimeWindows căn theo epoch; với API khác, hãy kiểm tra anchor và quy ước biên cụ thể.

Figure 6-11 trong *Building Event-Driven Microservices* đặt một cửa sổ dài cố định rồi dịch điểm bắt đầu theo một bước nhỏ hơn kích thước cửa sổ. Vì hai phạm vi chồng lên nhau, event trong phần giao có thể đóng góp cho cả hai aggregate. Ví dụ sách hỏi có bao nhiêu người đã nhấp sản phẩm trong giờ vừa qua; cửa sổ vẫn phải dịch theo thời gian để trả lời liên tục.

## 5. Session window hình thành quanh khoảng không hoạt động

Session window không có ranh giới lịch cố định. Với mỗi key, engine nối các event gần nhau cho tới khi khoảng im lặng vượt quá session gap. Nếu gap là 20 phút, event của cùng user lúc 10:00 và 10:15 có thể thuộc một session; event lúc 10:40 mở session mới vì cách event trước quá một gap.

Session phù hợp với lượt truy cập, tương tác hay một đợt hoạt động của thiết bị. Nó không phù hợp nếu báo cáo cần bucket cố định theo đồng hồ. Hai session cùng key cũng có thể được nối lại nếu event đến muộn nằm giữa chúng và state còn được giữ.

Gap không bảo đảm session đã kết thúc vĩnh viễn. Engine vẫn cần trigger, tiến độ event time và policy late data để biết khi nào công bố hoặc bỏ state.

Phần giải thích ở p.122 của *Building Event-Driven Microservices* mô tả session window có độ dài thay đổi theo hoạt động: im lặng đủ lâu thì session kết thúc, còn hoạt động sau timeout mở session mới. Ví dụ trong sách nhắc user C có một khoảng ngắt. Hành vi nối lại hai session khi event cũ tới phụ thuộc vào state còn được giữ và policy của engine.

Figure 6-12 trên p.123 vẽ timeline của ba user: event gần nhau hơn session gap nằm trong cùng session, còn khoảng im lặng dài hơn tạo biên ngăn hai session. Ngay cả khi nhìn thấy các event đang có, engine không thể chứng minh rằng mình đã nhận hết lịch sử; nó chỉ có thể chờ một khoảng đã chọn rồi quyết định event nào quá muộn.

## 6. Key xác định nhóm nào được gom riêng

Nếu báo cáo cần doanh thu theo cửa hàng, key (khóa nhóm) là định danh cửa hàng. Aggregate được giữ riêng cho từng tổ hợp key-window. Nếu cần phân biệt tiền tệ hoặc kênh bán, các chiều đó cũng có thể trở thành một phần của key.

Key sai tạo kết quả sai trước khi thuật toán cộng bắt đầu. Gom mọi cửa hàng vào một key tạo con số toàn hệ thống; dùng ID giao dịch làm key thì mỗi giao dịch gần như có aggregate riêng.

Trong hệ phân tán, record cùng key thường cần tới cùng state partition. Nếu input chưa partition theo key cần nhóm, engine có thể phải repartition hoặc shuffle qua mạng. Chi phí tăng, nhưng các phần đóng góp cho cùng aggregate mới gặp nhau.

## 7. Aggregate là state được cập nhật theo event

Phép tổng hợp (**aggregation**) giữ trạng thái theo từng key-window. Với window doanh thu, trạng thái tối thiểu có thể là tổng thuần: event bán 120 làm tổng tăng 120; hoàn 30 làm tổng giảm 30.

| Event | Thay đổi doanh thu | State sau khi áp dụng |
| --- | ---: | ---: |
| bán hàng | +120 | 120 |
| hoàn tiền | -30 | 90 |
| bán hàng | +80 | 170 |

Tính dần giúp tránh giữ toàn bộ giao dịch trong RAM nếu phép tính có thể kết hợp từng bước. Nhưng event gửi lặp vẫn được cộng hai lần. Deduplication và idempotency là hợp đồng riêng; window không tự loại bản sao.

Tổng và số lượng có thể gộp từ các kết quả cục bộ. Một phép tính khác, như trung vị chính xác, có thể phải giữ thêm dữ liệu hoặc dùng cấu trúc xấp xỉ. “Có thể aggregate” chưa nói đủ về chi phí state.

## 8. Gom cục bộ rồi phân tán có thể giảm shuffle

Sách dùng một OLAP cube dựng từ lượt truy cập đã làm sạch để chỉ ra dữ liệu cần giữ lại sau phép gộp: số lượt và thời lượng trung bình theo địa lý người dùng, thiết bị, ngày hoặc tuần. Cube bỏ bớt chi tiết của event gốc nhưng giữ đủ dữ liệu ở grain phục vụ câu hỏi. Nếu toàn bộ input vừa một máy, `group by` rồi `reduce` thường đủ. Khi các row liên quan nằm trên nhiều máy và không máy nào giữ hết input, **Distributed Aggregator** dùng cluster như một đơn vị thực thi.

Trong cách phân tán, **shuffle** đưa các row cùng key đến cùng nơi để tính kết quả chung. Hình 5-5 minh họa mỗi máy ban đầu có nhiều key; sau khi trao đổi, một máy nhận tất cả row của một số key và máy khác nhận những key còn lại. Việc đọc input từ storage lên các máy xử lý cũng có thể đi qua mạng; shuffle là lần trao đổi khác để sắp lại dữ liệu theo key. Cả hai đều có chi phí, nhưng chỉ lần thứ hai xuất phát từ yêu cầu gom nhóm của phép tính.

Distributed Aggregator có hình dạng gần với MapReduce: map biến input thành cặp key/value, shuffle nhóm các cặp cùng key, rồi reduce gộp chúng. Sách nhắc Hadoop MapReduce thiên về ghi trung gian ra đĩa và Spark chuyển nhiều phép xử lý sang mô hình ưu tiên bộ nhớ; dù engine khác nhau, dữ liệu vẫn phải gặp nhau đúng nơi nếu phép reduce cần mọi giá trị của một key.

Không phải lúc nào cũng cần gửi từng row qua shuffle. Với phép đếm, mỗi máy có thể đếm cục bộ trước, rồi chỉ gửi số đếm cho từng key để bước cuối cộng các subtotal. Ví dụ minh họa dưới đây có 2.600 lượt của `shop-7`; nó giải thích lượng dữ liệu trao đổi, không phải benchmark:

| Máy | Lượt `shop-7` đang giữ | Gửi sau khi đếm cục bộ |
| --- | ---: | ---: |
| A | 1.200 | 1.200 |
| B | 900 | 900 |
| C | 500 | 500 |
| Bước reduce cuối | — | 2.600 |

Đây là **partial aggregation**: thay 2.600 event bằng ba kết quả trung gian. Cách rút gọn chỉ đúng nếu trạng thái cục bộ có thể ghép lại mà không đổi nghĩa. Tổng hoặc count có thể cộng tiếp; trung bình cần giữ tổng và số phần tử, không được lấy trung bình đơn giản của các trung bình cục bộ. Phép tính không có trạng thái gộp phù hợp có thể phải chuyển nhiều dữ liệu hơn.

Shuffle cũng làm lộ **data skew**. Nếu `shop-7` có nhiều lượt hơn hẳn các shop khác, partition chứa key đó vừa nhận nhiều dữ liệu vừa xử lý lâu; các task nhẹ phải chờ task nặng. Có thể tạm tách key nóng thành `(shop-7, salt)`, gộp mỗi nhóm nhỏ, rồi bỏ salt và gộp các kết quả theo `shop-7` lần nữa. Ví dụ số dưới đây chỉ minh họa hai tầng gộp:

| Khóa ở bước đầu | Count cục bộ | Khóa ở bước cuối |
| --- | ---: | --- |
| (`shop-7`, 0) | 40 | `shop-7` |
| (`shop-7`, 1) | 35 | `shop-7` |
| (`shop-7`, 2) | 25 | `shop-7` |
| Reduce cuối | 100 | `shop-7` |

Salting thêm một lượt gộp và chỉ an toàn khi các phần kết quả ghép được; nó phân tán công việc chứ không làm biến mất lượng dữ liệu của key. Sách nhắc Spark Adaptive Query Execution (AQE) như một ví dụ về xử lý skew. Trong Spark 4.3, AQE có thể điều chỉnh một số shuffle partition sau khi có thống kê chạy thật và có các tối ưu cho một số skewed join/rebalance; điều đó không bảo đảm mọi phép tổng hợp có key nóng sẽ tự cân bằng.

Shuffle còn có vòng đời tài nguyên. Node tạo map output thường giữ file shuffle để các reduce task đọc lại nếu cần retry; vì thế một executor đã xong việc vẫn có thể chưa được thu hồi trong lúc job còn chạy. External shuffle service tách việc giữ và phục vụ file shuffle khỏi executor, nhờ đó scheduler có thể loại executor mà vẫn giữ output cần cho task khác. Đây là lựa chọn sách nêu; Spark hiện còn có shuffle tracking, decommission và các cơ chế lưu tin cậy khác, nên cần xem đúng runtime thay vì mặc định dịch vụ ngoài luôn bắt buộc.

Ta có thể nhìn dấu vết exchange trong execution plan thay vì đoán từ code. Ví dụ trong sách đọc lượt truy cập từ JSON và thông tin device từ PostgreSQL JDBC, rồi join theo loại và phiên bản thiết bị. `DataFrame.explain()` in logical/physical plan; node `Exchange hashpartitioning` cho thấy Spark phải phân phối dữ liệu theo khóa ở bước đó. Plan mẫu có filter chạy trước Exchange, nên chỉ phần còn lại sau lọc đi tiếp vào bước trao đổi. Tên node giúp đặt câu hỏi; hãy dùng metrics và kích thước partition thực tế để xác định nó có phải nút thắt hay không. Cách đọc từ hai kho vật lý khác nhau là một ví dụ về hợp nhất đường đọc, được giải thích thêm trong bài [Batch, stream và tích hợp dữ liệu](/vi/notes/messaging/batch-stream-models-and-data-integration/).

**Local Aggregator** chỉ đúng khi mọi record thuộc cùng một group đã nằm trong cùng input partition trước lúc consumer bắt đầu tính. Vì vậy producer phải phân record theo đúng grouping key, dùng cách ánh xạ ổn định và giữ số partition không đổi. Khi tăng hoặc giảm partition, các record cũ không tự chuyển sang layout mới. Cùng một key có thể bị tách ra hai nơi; mỗi task khi ấy tạo một subtotal riêng nhưng không biết cần gộp chúng lại, khiến kết quả thiếu hoặc bị nhân đôi tùy output contract.

Đổi layout cần một lần tổ chức lại dữ liệu để tính và ghi lại vị trí của mọi record. Với stream đang chạy, phải ngừng chuyển nguồn sang layout mới cho tới khi dữ liệu còn ở partition cũ đã được xử lý; nếu hai cách phân phối chồng lên nhau mà không có ranh giới rõ, cùng key có thể đồng thời tồn tại ở hai nơi. Đây là lý do Local Aggregator đổi bớt network exchange lấy yêu cầu ổn định và một lần chuyển đổi có thể tốn kém.

Consumer cũng phải nhóm theo đúng key mà producer đã dùng. Trong Kafka Streams 4.4, `groupByKey()` bắt đầu từ key hiện có và chỉ repartition nếu một phép biến đổi trước đó đã đánh dấu stream cần repartition; `groupBy()` luôn repartition vì nó tạo key mới. Do đó `groupByKey()` không tự chứng minh source topic đã đặt record đúng nơi: producer và topic phải dùng cùng contract, và ta cần xem topology nếu key đã bị đổi ở trước đó.

Trong ví dụ Spark của sách, `sortWithinPartitions` sắp từng partition theo `visit_id` rồi `event_time`; `foreachPartition` gọi một writer riêng cho mỗi partition. Writer giữ các page của một visit đang xử lý, rồi phát aggregate khi gặp visit kế tiếp. Cách này chỉ gộp các record có mặt trong partition đó: sort cục bộ không kéo một visit bị đặt ở partition khác về đây. Phải bảo đảm tất cả record của cùng visit đã được colocate từ trước; hai API theo partition không thay thế một shuffle cần thiết. Bài [Tổ chức và biểu diễn dữ liệu](/vi/notes/messaging/data-partitioning-layout-and-representation/) giải thích riêng về bucket và layout.

Sách cũng nêu hai cách đặt dữ liệu của warehouse. Các bucket tương thích có thể giúp engine giữ cách phân phối giữa phép ghi và phép đọc, nếu key, số bucket và kế hoạch thực thi khớp. Redshift `DISTKEY` có thể đặt các giá trị join trùng nhau cùng node; `DISTSTYLE ALL` sao chép bảng tham chiếu sang mọi node, đổi lại thêm dung lượng và công ghi/cập nhật. Đây là cách engine chuẩn bị dữ liệu trước truy vấn, khác với việc producer của một stream giữ nguyên partition key; xem thêm bài [Tổ chức và biểu diễn dữ liệu](/vi/notes/messaging/data-partitioning-layout-and-representation/).

Một layout cố định thường phục vụ tốt một grouping key. Nếu một consumer cần gom theo `user_id`, còn consumer khác gom theo loại thay đổi, một cách phân phối không nhất thiết đặt được record gần đúng cho cả hai. Ta có thể duy trì bản sao cho từng cách đọc nếu chi phí ghi và vận hành chấp nhận được; nếu không, consumer thứ hai dùng Distributed Aggregator và trả chi phí repartition. Ngược lại, khi toàn bộ input vừa một máy, có thể đọc nó vào node rồi aggregate trong bộ nhớ; không cần ràng buộc số partition tĩnh của Local Aggregator.

## 9. State giữ lịch sử vừa đủ cho câu hỏi

Với tumbling window đang mở, engine cần state theo key-window để tiếp tục cập nhật. Số state phụ thuộc số key, số window còn sống, kích thước aggregate và thời gian chờ event muộn. Window ngắn không bảo đảm state nhỏ nếu số key lớn hoặc có nhiều cửa sổ chồng lấn.

Sliding window có thể khiến một event cập nhật nhiều cửa sổ. Session state phụ thuộc số session mở và gap. Giữ state lâu tăng cơ hội sửa kết quả nhưng cũng tăng memory, storage, checkpoint và chi phí recovery.

State có thể ở RAM, local disk store hoặc kho bền do engine quản lý. Dù ở đâu, ta cần biết cách khôi phục sau crash và điều kiện xóa state cũ.

## 10. Trigger quyết định lúc nào tính hoặc phát output


Trigger là điều kiện khiến engine đánh giá state của window và phát kết quả. Trigger theo event time có thể đợi watermark qua mốc kết thúc. Trigger theo processing time có thể phát sau một khoảng đồng hồ; trigger theo số lượng event hoặc trigger tùy chỉnh có thể phát sớm hơn. Mỗi lần phát được gọi là một lần firing.

Window assignment và trigger trả lời hai câu khác nhau. Trigger chạy mỗi 10 giây không chia một window lớn thành nhóm 10 giây; nó có thể phát giá trị hiện tại của cùng window. Trigger sớm làm dashboard mới hơn nhưng output trở thành nhiều phiên bản của aggregate.

Consumer cần biết mỗi kết quả mới thay thế kết quả cũ hay cộng dồn với nó. Engine không thể tự suy ra cách consumer đọc.

Microbatching là một cách thực thi stream thành các lô nhỏ, không phải một loại window độc lập. Trong ví dụ của sách, lô khoảng một giây giảm độ trễ nhưng lô càng nhỏ càng tốn scheduling và coordination; kích thước lô đồng thời tạo một tumbling window theo **processing time**. Phép tính cần cửa sổ dài hơn phải giữ state qua nhiều microbatch. Vì vậy, hãy tách “khi nào gom event” khỏi “engine chia công việc thành lô ra sao”.

## 11. Watermark cho phép engine tiến theo event time

Watermark là mốc tiến độ dùng để suy luận rằng event có timestamp cũ hơn có thể đã tới đủ theo chiến lược nguồn. Khi watermark chạm cuối window, event-time trigger có thể phát kết quả đầu tiên. Bài [event time và watermark](/vi/notes/messaging/event-time-processing-time-and-watermarks/) giải thích vì sao đây không phải bằng chứng mọi nguồn đã gửi xong lịch sử.

Trong pipeline nhiều input, input chậm có thể giữ watermark downstream lại. Nếu watermark dùng để dọn state, partition im lặng, thiết bị mất mạng hoặc đồng hồ sai có thể ảnh hưởng thời điểm công bố. Cần chọn cách xử lý idle input và hiểu engine kết hợp tiến độ như thế nào.

Watermark nói engine tin rằng event time đã đi tới đâu; nó không định nghĩa policy sửa output, thay retention hay chứng minh dữ liệu nghiệp vụ đầy đủ.

## 12. Cho phép event muộn trong một khoảng hữu hạn

Giả sử window [10:00, 10:01) đã phát kết quả khi watermark qua 10:01. Event có timestamp 10:00:55 đến sau đó. Nếu engine vẫn giữ state và policy cho phép event muộn, event có thể cập nhật aggregate và kích hoạt late firing.

Chương 6 phân biệt ba cách chọn thời điểm chốt. **Bỏ qua** event sau khi window đóng: output ổn định và ít state hơn, đổi lại dữ liệu muộn không được tính. **Chờ** một khoảng cố định rồi mới phát kết quả đầu tiên: event đã được tạo có thêm thời gian để tới, nhưng mọi người phải chờ và state được giữ lâu hơn. **Giữ grace period sau lần phát đầu**: phát kết quả khi window hoàn tất, tiếp tục giữ state, rồi phát aggregate đã cập nhật khi event muộn tới; hết grace period thì ngừng nhận. Cách thứ ba cho kết quả sớm hơn chiến lược chờ, nhưng consumer phải hiểu các bản phát sau sửa kết quả trước. Đây là các lựa chọn nghiệp vụ tổng quát trong sách; tên và semantics cụ thể của một engine có thể khác.

Trong Flink 2.3, allowedLateness giữ state sau cuối window tới mốc cleanup mà API tính từ window.maxTimestamp và giá trị lateness. Event tới khi state còn sống có thể tạo late firing; sau cleanup, event có thể bị bỏ hoặc đưa vào side output nếu đã cấu hình. Mặc định allowed lateness không chờ thêm. Hành vi cần gắn với trigger và cấu hình operator, không khái quát thành luật cho mọi engine.

Lateness là ngân sách giới hạn cho độ trễ theo event time, không phải lời hứa rằng mọi event trong khoảng đó chắc chắn được xử lý. Nếu input bị chặn, timestamp sai hoặc event chưa từng được gửi, tăng thời gian chờ không sửa được nguyên nhân.

## 13. Grace của Kafka Streams không đồng nghĩa mọi lateness

Kafka Streams 4.4 dùng grace period trong windowed aggregation và join để xác định event muộn còn được chấp nhận cho window hay không. Sau khi end cộng grace đã qua theo stream time của task, record quá muộn bị loại theo semantics tương ứng. Cách tiến thời gian của Kafka Streams không giống watermark của Flink.

Kafka: The Definitive Guide, ấn bản thứ hai, mô tả API Kafka Streams 2.8. Không sao chép constructor hay mặc định grace từ ví dụ cũ sang Kafka Streams 4.4. Tài liệu 4.4 đã thay đổi hành vi mặc định cũ và yêu cầu chọn grace rõ ràng ở các API liên quan. Khi nâng version, kiểm tra đúng API và ranh giới thời gian, không đoán rằng mặc định vẫn là một ngày.

Allowed lateness và grace có vai trò gần nhau ở chỗ giới hạn việc nhận event muộn, nhưng không phải cùng API hoặc cùng cách kết hợp với state và trigger. Luôn nêu engine, version và đơn vị.

Ở ví dụ trong sách, nếu chấp nhận event trễ tới bốn giờ thì kết quả của khoảng cũ còn có thể được tính lại trong giới hạn ấy; event muộn hơn có thể bị bỏ qua. Bốn giờ không phải giá trị mặc định hay lời khuyên chung. Đây là quyết định về độ đầy đủ người dùng cần so với thời gian giữ state, chi phí correction và thời điểm họ muốn xem kết quả.

## 14. Theo dõi một phút doanh thu qua lần phát và lần sửa

Xét window [10:00, 10:01) của cửa hàng shop-7. Dùng event time; doanh thu thuần ban đầu bằng 0. Số liệu sau chỉ nhằm minh họa.

| Event | Event time | Processing time | Thay đổi |
| --- | --- | --- | ---: |
| e-1 | 10:00:12 | 10:00:13 | +120 |
| e-2 | 10:00:37 | 10:00:38 | -30 |
| e-3 | 10:00:55 | 10:01:08 | +80 |

e-1 và e-2 đến trước khi watermark qua 10:01, nên state lần lượt là 120 rồi 90. Khi watermark đạt 10:01, trigger event-time phát kết quả đầu tiên là 90.

e-3 thuộc cùng window nhưng tới sau lần phát đầu. Giả sử watermark đang là 10:01:08 và state còn trong khoảng lateness 20 giây. Engine có thể cập nhật state thành 170 và phát late result. Event time quyết định bucket; processing time giải thích vì sao record tới sau lần công bố đầu.

Nếu một record khác chỉ tới sau khi watermark qua 10:01:20 và state đã bị dọn, nó không thể cập nhật state đã mất. Hệ thống cần side output, correction, backfill hoặc loại theo hợp đồng.

## 15. Output có thể là snapshot, update hoặc correction


| Hợp đồng output | Consumer nhìn thấy | Điều kiện |
| --- | --- | --- |
| Chỉ phát kết quả cuối | Một giá trị sau khi chờ đủ lâu theo policy | Consumer chấp nhận độ trễ; nguồn có ranh giới hoàn tất phù hợp |
| Phát nhiều snapshot | 90 rồi 170 cho cùng window | Record mới nói rõ thay thế giá trị cũ, không phải phần cộng thêm |
| Upsert theo key | Ghi mới hoặc thay tổng hiện hành theo khóa cửa hàng và thời điểm bắt đầu window | Sink/consumer hỗ trợ thay thế theo khóa |
| Append correction | Kết quả đầu rồi khoản điều chỉnh hoặc revision thay thế | Consumer hiểu supersedes/revision và chống áp dụng lặp |

Trong Kafka Streams, aggregation thường được biểu diễn thành KTable thay đổi theo key-window. Chuyển nó thành stream có thể làm consumer nhìn thấy nhiều update; chúng không tự động là các bản ghi cuối bất biến. Với Flink, sink quyết định dùng upsert, append, retract hay transaction. Engine không thể tự chọn hợp đồng cho hệ thống downstream.

Đây cũng là hai phản ứng với straggler mà sách mô tả: bỏ event nhưng ghi metric và cảnh báo khi lượng bị mất đáng kể; hoặc phát giá trị window đã sửa và retract giá trị trước nếu hợp đồng output yêu cầu. Không có cách nào vừa chốt ngay, vừa giữ mọi state ít, vừa bảo đảm nhận đủ event cũ. Hãy nêu rõ output ban đầu là tạm thời hay cuối cùng.

Trong ví dụ Kafka Streams của *Kafka: The Definitive Guide*, event muộn làm aggregate đổi thì processor ghi giá trị mới cho cùng window key; về mặt logic giá trị đó thay snapshot cũ. Sách nói topic kết quả thường bật compaction để giữ giá trị mới nhất theo key. Compaction là dọn log bất đồng bộ, không xóa bản cũ ngay và cũng không có nghĩa consumer được cộng mọi update. Consumer phải áp dụng record mới như upsert cho window. Hãy kiểm tra cleanup policy và quyết định riêng có cần lưu các revision để audit hay không.
## 16. Khóa output phải định danh đúng một kết quả

Khóa ổn định có thể gồm store_id, window_start và các chiều báo cáo khác. Bản update cho cùng kết quả dùng cùng key để sink upsert giá trị mới. Nếu mỗi lần firing tạo key khác mà consumer không biết cách nhóm, báo cáo có thể cộng 90 và 170 thành 260.

Nếu chỉ append, phải biểu diễn revision hoặc correction rõ ràng: “kết quả mới cho shop-7, phút 10:00, phiên bản 2 thay phiên bản 1”. Consumer cần biết phiên bản mới hơn, có cần deduplicate event ID hay không và xử lý ra sao nếu revision tới sai thứ tự.

Lịch sử output bất biến hữu ích cho audit; bảng upsert hữu ích để đọc trạng thái mới nhất. Có thể phát correction log bất biến rồi materialize thành bảng hiện hành. Đây là hai representation với hợp đồng khác nhau.

## 17. Retention quyết định lúc state bị xóa

**Retention** là thời gian engine hoặc state store giữ dữ liệu window. Nó liên quan tới cửa sổ late event nhưng không phải cùng một đại lượng.

Allowed lateness hoặc grace đặt giới hạn ngữ nghĩa: event trễ tới đâu còn được xem xét. Retention đặt giới hạn lưu state để engine còn có thể thực hiện việc đó. Nếu storage xóa state sớm hơn lateness policy, lời hứa sửa kết quả không thực hiện được. Nếu retention dài hơn, hệ thống tốn thêm tài nguyên nhưng không có nghĩa mọi event muộn sẽ được nhận.

Hãy kiểm tra cùng lúc kích thước window, giới hạn late event và vòng đời thực tế của state store. Một số API yêu cầu retention đủ cho window cộng grace; cách kiểm tra và đơn vị thay đổi theo version. Không đặt TTL riêng mà chưa xem quan hệ của nó với timestamp và stream time.

## 18. Session có thể đổi biên và gộp kết quả

Với gap 20 phút, event của cùng user lúc 10:00 và 10:35 tạo hai session. Event cũ có timestamp 10:18 đến muộn khi state của cả hai còn sống. Event mới có thể nối hai session thành một.

Kết quả khi ấy không chỉ đổi tổng; window_start và window_end cũng đổi. Sink dùng biên window trong key phải biết xóa hoặc thay kết quả session cũ, nếu không consumer có thể giữ cả session cũ lẫn session mới.

Hành vi chính xác phụ thuộc engine và late-data policy. Một sessionizer chạy theo batch cũng cần state session đang mở, quy tắc finalize và cách chạy lại khi event cũ làm đổi partition đã tính. Triển khai sessionization và backfill chi tiết nằm ở bài chuyên biệt trong lộ trình.

## 19. State phải sống qua lỗi và khởi động lại

Nếu tổng chỉ nằm trong RAM, process restart làm mất phần đã tích lũy. Engine stateful thường kết hợp local state với changelog, checkpoint hoặc cơ chế recovery tương đương. Khi phục hồi, nó cần nối lại input position và state theo giao thức nhất quán để không bỏ event hoặc cộng lại ngoài ý muốn.

Điều đó không tự bảo đảm sink nhận đúng một kết quả. Guarantee phụ thuộc cách input position, state transition và output được commit/phục hồi cùng nhau. Khôi phục tổng mà không khôi phục tiến độ input có thể cộng trùng; khôi phục offset mà thiếu state có thể làm mất kết quả.

Bài state store/checkpoint/recovery và bài delivery correctness sẽ đi sâu vào các ranh giới này. Window retention không thay thế chính sách persistence và recovery.

## 20. Số key và window quyết định chi phí state


Ước lượng state không chỉ nhìn vào thời lượng window. Nếu mỗi phút có một triệu key và mỗi aggregate giữ nhiều chiều, state vẫn lớn. Lateness dài giữ nhiều window cũ đồng thời; key nóng có thể làm partition thành nút nghẽn.

Theo dõi số window/state đang mở, bytes state, thời gian checkpoint/restore, phân bố traffic theo key, event bị loại vì quá trễ, số late firing/correction và độ trễ từ event time tới output. Chỉ nhìn số output mỗi giây không cho biết state có tích tụ hay kết quả bị bỏ.

Có thể giảm chiều key, aggregate sớm, chia key nóng có kiểm soát hoặc rút ngắn lateness. Mỗi cách có hệ quả: giảm key đổi ý nghĩa báo cáo; chia key nóng cần merge cuối; lateness ngắn tăng khả năng phải backfill.

Window cố định chỉ cần giữ một counter cho mỗi key-window nếu phép tổng hợp có thể cập nhật dần. Ngược lại, sliding join hoặc stream–stream join có thể phải buffer từng event đang chờ counterpart đến khi window hết hạn; kích thước state tăng theo số key, lưu lượng và thời gian giữ. Window dài hoặc throughput cao có thể đòi hỏi state store trên đĩa thay vì chỉ RAM, nên tính cả chi phí đọc/ghi state khi chọn window.

## 21. Chọn policy theo người dùng và thời điểm cần kết quả

Mức chấp nhận event bị bỏ phải do nghiệp vụ quyết định trước khi chọn cơ chế. Với giao dịch tiền hoặc sự cố hệ thống quan trọng, tổ chức có thể yêu cầu không bỏ event chỉ vì nó nằm sau tiến độ hiện tại. Với một số phép đo cảm biến, việc bỏ một giá trị muộn có thể chấp nhận được. Kỹ thuật có thể đo tỷ lệ mất, giữ state, chờ hoặc phát correction; nó không thể tự quyết định hậu quả nào là chấp nhận được.

Chốt latency mục tiêu cũng là quyết định nghiệp vụ. Hãy hỏi event muộn thường xảy ra đến mức nào, nên giữ window thêm bao lâu, hậu quả của việc bỏ nó là gì, chờ lâu hơn đem lại bao nhiêu lợi ích, và state bổ sung sẽ tốn bao nhiêu RAM/đĩa. So sánh chi phí đó với giá trị của dữ liệu trước khi chọn thời hạn; không có một thời lượng đúng cho mọi nghiệp vụ.

| Ưu tiên | Hướng có thể chọn | Đánh đổi |
| --- | --- | --- |
| Dashboard phản hồi nhanh | Phát sớm, cho phép upsert/correction | Consumer xử lý nhiều version |
| Báo cáo cuối dễ đối chiếu | Chờ thêm hoặc dùng tín hiệu hoàn tất nguồn | Độ trễ cao; watermark không tự chứng minh complete |
| Không mất lịch sử | Giữ nguồn bền vững và có đường backfill | Tốn storage, compute và thời gian dựng lại |
| Sink chỉ append | Phát revision/correction rõ ràng | Consumer phải áp dụng đúng thứ tự hoặc chọn version mới |
| Giới hạn state cứng | Giới hạn lateness và retention | Event quá giới hạn bị loại, chuyển nhánh hoặc đối soát |

Không có policy nào vừa chốt ngay vừa nhận event trễ vô hạn với state hữu hạn. Thiết kế tốt biến đánh đổi thành hợp đồng rõ ràng thay vì giấu nó trong mặc định.

## 22. “Final” chỉ có nghĩa trong một hợp đồng cụ thể

Sau khi watermark vượt end cộng lateness/grace và state bị xóa, engine có thể xem window đã đóng theo policy. “Đóng” không chứng minh producer không còn dữ liệu cũ; nó nói engine đã qua ranh giới xử lý mà hệ thống chọn.

Nếu nguồn có thể báo “đã gửi xong ngày D” hoặc manifest xác nhận partition đầy đủ, tín hiệu hoàn tất giúp đối soát. Nếu không, job có thể dựng lại từ log nguồn còn lưu. Hãy nói rõ consumer nhận kết quả tạm thời, “cuối theo giới hạn 20 giây”, hay đã đối soát từ nguồn.

Guarantee cần nêu phạm vi: key/window nào, nguồn nào, version policy nào và sau khi phát bao lâu vẫn có thể xuất hiện correction.

## 23. Framework có tên gọi và hành vi riêng

Tumbling, hopping, sliding và session là các họ khái niệm để so sánh; API cụ thể có thể định nghĩa chúng khác nhau. Flink DataStream windows, Kafka Streams DSL và engine khác có thể khác về timestamp extraction, watermark/stream-time, trigger mặc định, late firing, state cleanup, output table và recovery.

Kafka: The Definitive Guide 2nd edition mô tả Kafka Streams 2.8. Constructor, default và behavior trong sách giải thích mô hình thời điểm sách được viết; chi tiết chạy hiện tại được đối chiếu với Kafka Streams 4.4. Ví dụ Flink trong bài được giới hạn ở tài liệu 2.3, không khẳng định mọi version có cùng mặc định.

Khi triển khai, chốt version và kiểm tra đúng API: gán window thế nào, trigger fire khi nào, grace/lateness dựa trên mốc nào, state dọn khi nào và sink nhận update ra sao.

## 24. Đổi một điều kiện: sink chỉ nhận bản ghi append

Giữ ví dụ shop-7 nhưng giả sử sink không hỗ trợ upsert. Lần firing đầu append 90; late firing append 170. Nếu consumer cộng mọi record, nó ra 260 — sai, vì 170 là tổng mới chứ không phải phần tăng thêm.

Có thể phát delta correction +80 với revision ID để consumer áp dụng đúng một lần; hoặc phát snapshot có sequence/revision và yêu cầu consumer giữ version mới nhất. Nếu không đổi được contract consumer, pipeline phải chờ tới lúc chốt một bản duy nhất hoặc đưa late correction sang luồng đối soát.

Window assignment không đổi: các event vẫn thuộc [10:00, 10:01). Chỉ hợp đồng biểu diễn kết quả thay đổi.

## 25. Trả lời câu hỏi chuyển giao

**Kết quả đã công bố được sửa theo hợp đồng nào?** Chọn upsert theo khóa kết quả ổn định, hoặc append correction/revision mà consumer biết cách áp dụng và khử trùng. Nếu consumer chỉ hiểu giá trị bất biến, hãy trì hoãn công bố tới ranh giới final theo policy hoặc tạo luồng đối soát riêng.

Sau đó kiểm tra state còn đủ lâu không, event muộn có đổi biên session không, recovery có thể phát trùng không và consumer xử lý revision sai thứ tự ra sao. Không có một output mode tự trả lời tất cả.

## 26. Tự kiểm tra

Window [10:00, 10:01) đã phát tổng 90. Event +80 có event time 10:00:55 tới khi state còn sống; sau đó event +20 có event time 10:00:58 tới khi state đã bị xóa. Sink hỗ trợ upsert theo key.

**Gợi ý trả lời:** +80 có thể cập nhật cùng key thành 170 và thay 90. +20 không thể cập nhật state đã xóa; nó cần side output, correction/backfill từ nguồn còn lưu hoặc bị loại theo policy. Upsert chỉ giải quyết cách thay output đã có, không khôi phục state đã mất.

## 27. Word Count cho thấy key trở thành state như thế nào

Ví dụ Word Count trong Kafka Streams bắt đầu bằng một topic câu văn. Topology chuẩn hóa chữ thường, tách mỗi dòng thành các từ, đặt từ làm key rồi loại từ `the`. Sau bước đổi key, các từ giống nhau phải được đưa về cùng partition; phép nhóm theo key tạo điểm repartition nếu topology cần đổi cách phân phối. Nếu bỏ qua bước này, mỗi task chỉ đếm phần từ nó nhìn thấy và không thể tạo số đếm toàn cục đúng.

`count()` giữ một số đếm tăng dần cho từng từ trong state store. Kết quả là một bảng cập nhật theo key: mỗi lần gặp từ cũ, giá trị hiện tại của từ đó đổi lên. Chuyển bảng thành stream rồi ghi ra output topic phát các lần cập nhật. Vì vậy, consumer phải hiểu record mới là giá trị thay thế cho số đếm cũ của cùng từ; cộng tất cả các bản cập nhật sẽ đếm trùng. Ví dụ của sách chuyển giá trị `Long` thành chuỗi trước khi ghi, nên key và value đều cần SerDe phù hợp ở ranh giới Kafka.

Ví dụ này làm lộ ra ba bước thường bị gộp thành một: chọn key xác định đơn vị aggregate; repartition đặt các event cùng key vào một task; state store giữ kết quả qua nhiều event. Framework có thể thực hiện phần lớn plumbing, nhưng không chọn hộ key nghiệp vụ và không làm mất chi phí shuffle hay state. Đây là ví dụ API của Kafka Streams 2.8-era; dùng nó để hiểu dataflow, còn tên API và hành vi runtime phải đối chiếu phiên bản đang chạy.

## 28. Thống kê cổ phiếu ghép window, key và aggregate

Ví dụ tiếp theo nhận giao dịch cổ phiếu, trong đó mỗi trade có mã ticker, giá ask và kích thước ask. Ask price là giá người bán muốn nhận; ask size là số cổ phiếu họ sẵn sàng bán ở giá đó. Sách bỏ qua bid để đơn giản hóa và giả sử chỉ có mười ticker. Nó tính ba chỉ số cho mỗi ticker: ask thấp nhất, số trade và ask trung bình. Mỗi chỉ số dùng window năm giây, nhưng được cập nhật mỗi giây. Vì bước tiến ngắn hơn độ dài window, các window chồng lấn: một trade có thể góp mặt trong nhiều kết quả thời gian, chứ không chỉ một nhóm năm giây tách rời.

Ví dụ không mang timestamp riêng trong object `Trade`; nó dựa vào event time đã được producer gắn cho Kafka record. Điều đó nhắc ta rằng phép tính theo thời gian chỉ đúng khi timestamp đầu vào mang đúng ý nghĩa mà topology mong đợi. Thời điểm message được tạo hoặc xử lý không tự thay thế event time của giao dịch.

State vì thế được định danh theo cặp ticker–window. Topology gọi `groupByKey()` trước để giữ các event cùng ticker trên cùng lane; trong ví dụ này key đã đúng từ topic vào nên bước đó không cần repartition thêm. Sau đó topology gán event vào các window, cập nhật aggregate trong store tên `trade-aggregates`, chuyển kết quả thành stream và ghi vào topic `stockstats-output`. Windowed key phải giữ cả key nghiệp vụ lẫn thông tin window để hai khoảng thời gian khác nhau không ghi đè lên nhau; consumer muốn giá trị mới nhất của một window cần xử lý đúng key đó. Cửa sổ năm giây, bước một giây và giả định mười ticker là lựa chọn minh họa của sách, không phải cấu hình khuyến nghị chung.

Khi trade mới làm thay đổi aggregate của một ticker-window còn mở, topology có thể phát lại giá trị hiện tại dưới cùng windowed key. Record sau là bản cập nhật của aggregate đó, không mặc nhiên là phần chênh lệch để cộng tiếp. Consumer append-only phải giữ revision hoặc thay thế giá trị cũ; nếu cộng mọi snapshot, tổng sẽ bị đếm lặp.

Khác Word Count dùng chuỗi, trade là object nên ví dụ dùng custom SerDe (sách minh họa bằng Gson) để đọc/ghi kiểu dữ liệu đó. Kết quả có windowed key cũng cần SerDe phù hợp. Khi thiết kế thật, hãy kiểm tra schema evolution, dữ liệu không hợp lệ và tính tương thích giữa producer với consumer; việc serialize thành công ở bản hiện tại chưa đảm bảo record cũ vẫn đọc được sau deploy.

Phần tiếp theo của ví dụ làm rõ cấu trúc `TradeStats`: mỗi trade cập nhật giá thấp nhất, tổng các giá ask và số trade trong window. Giá ask trung bình được tính từ tổng giá chia cho số trade. Đây là trung bình các trade trong ví dụ, không phải trung bình có trọng số theo `askSize`. State store giữ các số liệu gọn đó thay vì giữ toàn bộ trade; output stream tính giá trung bình khi phát kết quả. Windowed SerDe lưu key ticker cùng thời điểm bắt đầu window; kích thước window vẫn cần khi đọc để xác định đầy đủ khoảng thời gian.

## Nguồn và phạm vi

- *Building Event-Driven Microservices*, chương 6, “Deterministic Stream Processing”, PDF pp.121–124: time-sensitive business logic, cửa sổ tumbling/sliding/session, Figures 6-10–6-12 và các lựa chọn bỏ event, chờ trước khi phát, hoặc giữ grace period để phát cập nhật. Nội dung pp.123–124 được kiểm tra trong block R0123.


- *Data Engineering Design Patterns*, chương 5, “Data Value Design Patterns”, PDF tr. 297–306, 307–338: distributed/local aggregation, incremental/stateful sessionizer, state store, session gap, watermark và state expiry. Enrichment, decoration và ordering được chuyển tới bài chuyên biệt trong lộ trình.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, “Stream Processing”, PDF pp.596–657: stream/table, time và state, time windows, local aggregation, repartitioning, late/out-of-sequence events, topology và join patterns. Các block R0596–R0644 đã được audit đến hết p651: R0596 mở đầu stream processing; R0604/R0612 giải thích window và partitioned state; R0620 bổ sung late correction; R0628 thêm Word Count/stock aggregate; R0636 hoàn tất TradeStats; R0644 nhắc state phục hồi từ changelog nhưng recovery horizon không phải window retention. P652 là ranh giới, chưa được tính. Join, recovery, processing guarantees và topology được phân tuyến sang bài chuyên biệt.
- Apache Flink 2.3, [Windows](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/windows/): window assignment, trigger, allowed lateness, late firing và dọn state theo watermark.
- Apache Spark 4.3.0, [`DataFrame.explain`](https://spark.apache.org/docs/4.3.0/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.explain.html), [SQL performance tuning](https://spark.apache.org/docs/4.3.0/sql-performance-tuning.html) và [configuration](https://spark.apache.org/docs/4.3.0/configuration.html): đọc physical plan, AQE, skew và các cách giữ shuffle output cho dynamic allocation.
- Apache Kafka Streams 4.4, [Core Concepts](https://kafka.apache.org/44/streams/core-concepts/), [DSL API](https://kafka.apache.org/44/streams/developer-guide/dsl-api/), [SlidingWindows API](https://kafka.apache.org/44/javadoc/org/apache/kafka/streams/kstream/SlidingWindows.html) và [Upgrade Guide](https://kafka.apache.org/44/streams/upgrade-guide/): khác biệt hopping/sliding, grace period và thay đổi grace mặc định.
- Apache Kafka Streams 4.4, [DSL API](https://kafka.apache.org/44/streams/developer-guide/dsl-api/): điều kiện repartition của `groupByKey()` và `groupBy()`. Apache Spark 4.3.0, [`foreachPartition`](https://spark.apache.org/docs/4.3.0/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.foreachPartition.html), [`sortWithinPartitions`](https://spark.apache.org/docs/4.3.0/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.sortWithinPartitions.html) và [SQL performance tuning](https://spark.apache.org/docs/4.3.0/sql-performance-tuning.html): thao tác theo partition, bucket/layout và điều kiện để optimizer bỏ exchange.
- Thời gian, doanh thu, session gap và giới hạn lateness trong ví dụ là giả định giảng giải, không phải benchmark hay guarantee chung của một engine.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.612–613: size, advance interval, grace, session gap, căn cửa sổ và Figure 14-2. Ví dụ bốn giờ là lựa chọn minh họa. Kafka Streams 4.4 DSL xác nhận tumbling TimeWindows căn theo epoch; các block sau đó được audit riêng tới p635, với p636 là ranh giới kế tiếp.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.626–627: event muộn có thể cập nhật giá trị aggregate trước đó dưới cùng key của cửa sổ; topic kết quả compacted giữ giá trị mới nhất sau khi log được dọn bất đồng bộ. Đã kiểm tra cấu hình topic Kafka 4.4 để xác định phạm vi compaction.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.630–635: Word Count đặt từ làm key và duy trì số đếm tăng dần; ví dụ cổ phiếu tính ask thấp nhất, số trade và ask trung bình trên window năm giây tiến mỗi giây, dùng custom serialization cho trade và windowed output key. Đây là ví dụ dạy học theo Kafka Streams 2.8-era, không phải cấu hình mặc định được khuyến nghị.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.636–637: `TradeStats` giữ minimum, tổng ask và số trade để tính trung bình; state được vật chất hóa bằng tên store, output dùng windowed SerDe và giá trị cuối được dựng khi phát stream. Trung bình trong ví dụ không được cân theo ask size.

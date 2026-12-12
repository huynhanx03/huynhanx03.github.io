---
title: "State store, checkpoint và recovery"
category: "Messaging"
tags: ["messaging", "stream-processing", "state-store", "checkpoint", "recovery"]
description: "Hiểu vì sao trạng thái, vị trí input và output phải được khôi phục từ cùng một ranh giới; theo dõi worker aggregation từ checkpoint đến lúc chuyển partition."
updated: 2026-11-15
translationKey: "messaging/state-stores-checkpoints-and-recovery"
draft: false
---

Một worker nhận các lượt xem trang và cộng số lượt theo từng cửa hàng. Với mỗi event, nó cập nhật tổng `views` trong state cục bộ rồi ghi kết quả sang một kho dữ liệu khác. Worker đang xử lý partition `P2` thì máy chết. Worker mới nhận partition này. Nó phải biết hai điều cùng lúc: tổng đang là bao nhiêu, và nên đọc tiếp từ event nào.

Nếu khôi phục tổng `70` nhưng bắt đầu sau event `+30` chưa được cộng vào, kết quả mất 30 lượt. Nếu khôi phục tổng `100` nhưng đọc lại event `+30`, kết quả thành 130. Bởi vậy, phục hồi một luồng có state không đơn giản là mở lại một file. Hệ thống phải khôi phục state và vị trí input sao cho chúng mô tả cùng một lịch sử đã xử lý.

Bài này đi từ state store tới checkpoint, changelog, phục hồi sau lỗi và chuyển quyền sở hữu partition. Ví dụ dùng số nhỏ để có thể lần từng bước; các con số chỉ nhằm giải thích, không phải kết quả đo của một hệ thống chạy thật.

## 1. Một worker có state đang trả lời câu hỏi về quá khứ

Worker không chỉ biến từng event thành một kết quả độc lập. Nó có thể phải nhớ tổng theo key, các event đang chờ ghép, ID đã thấy để khử trùng lặp, hoặc cửa sổ còn mở. Kết quả ở thời điểm hiện tại phụ thuộc vào những input worker đã xử lý trước đó.

Ta gọi phần thông tin cần giữ qua nhiều event là **state**. Khi worker xử lý event mới, nó đọc state cũ, áp dụng quy tắc nghiệp vụ rồi tạo state mới. Với phép cộng đơn giản:

```text
state mới = state cũ + giá trị event
```

Phép tính chỉ đúng nếu mỗi event được áp dụng đúng số lần và đúng thứ tự mà hợp đồng dữ liệu yêu cầu. Một lần restart có thể lặp input; một lần đổi chủ partition có thể chuyển state sang máy khác; một lần deploy có thể đổi cách diễn giải state. Recovery phải tính đến cả ba việc đó.

## 2. Phân biệt state, input log và output


Ba loại dữ liệu thường bị gọi chung là “dữ liệu của job”, nhưng chúng trả lời những câu hỏi khác nhau.

| Thành phần | Câu hỏi nó trả lời | Ví dụ |
| --- | --- | --- |
| Input log | Những sự kiện nào đã xảy ra, và có thể đọc lại từ đâu? | Kafka topic chứa event `PageViewed` |
| State store | Worker hiện biết gì để tiếp tục tính? | `shop-7 → 70 lượt xem` |
| Output | Kết quả nào đã được công bố cho hệ thống khác? | Bản ghi tổng hợp trong database hoặc output topic |

Input log có thể giữ lịch sử nghiệp vụ. State store thường là một dạng tóm tắt hoặc cấu trúc trung gian để xử lý nhanh. Output là điều hệ thống bên ngoài đã nhìn thấy. Có thể dựng lại state từ input log, nhưng điều đó không đồng nghĩa có thể xóa output đã ghi hoặc tự hoàn tác tác dụng của nó.

Một `state store` là nơi processor đọc và ghi state khi xử lý. Nó có thể nằm trong RAM, trên đĩa cục bộ, hoặc dựa vào một dịch vụ bên ngoài. Vị trí lưu trữ ảnh hưởng đến độ trễ và khả năng phục hồi, nhưng không thay đổi câu hỏi căn bản: state ấy đã phản ánh đến input nào?

Batch fault tolerance có thể chia input hữu hạn thành các task độc lập. Khi một task lỗi, framework chạy lại trên máy khác, bỏ output riêng của lần lỗi và chỉ công bố output khi task hoàn tất; input bất biến giúp retry cho ra cùng kết quả nhìn thấy được. Stream chạy vô hạn không có thời điểm “đã xử lý hết” để chờ công bố như vậy. Trang kế tiếp của sách phát triển các cách xử lý khác nhau; ở đây chỉ cần nhớ rằng recovery của stream phải xác định checkpoint/state/input và ranh giới output thay vì khởi động lại toàn bộ lịch sử.

## 3. State store cục bộ giúp xử lý nhanh, nhưng máy cục bộ không phải bản sao an toàn


State thường được chia theo key hoặc partition. Worker sở hữu `P2` có thể giữ các key của partition này trong RocksDB hoặc một store cục bộ khác. Đọc state trên cùng máy thường nhanh hơn gọi database qua mạng; state cũng có thể lớn hơn heap nếu engine dùng đĩa.

Đây là khác biệt quan trọng giữa store nội bộ và store ngoài.

Figures 14-4 và phần mô tả ngay sau đó trong *Kafka: The Definitive Guide* áp dụng nguyên tắc này cho giá cổ phiếu: partition key bảo đảm mọi event của cùng mã cổ phiếu đến cùng state owner, nơi processor giữ minimum, sum và count để tính thống kê theo ngày. Store cục bộ cần đủ tài nguyên; spill ra đĩa làm tăng độ trễ. Sách dùng embedded RocksDB trên đĩa cục bộ làm ví dụ, rồi ghi state changes vào changelog topic đã bật compaction để task mới dựng lại state trước khi nhận input sau rebalance. Đây là ví dụ triển khai theo thời điểm sách; không phải mọi Kafka Streams state store đều bắt buộc dùng RocksDB. Store nội bộ thuộc vòng đời instance xử lý và có thể ở RAM hoặc đĩa; store ngoài nằm ngoài processor và thường cần network round trip. Locality có thể đổi throughput rất lớn: sách minh họa rằng truy cập ngẫu nhiên trên SSD khoảng 65 microsecond tương ứng tối đa lý thuyết xấp xỉ 15.400 lần đọc/giây cho một luồng thao tác nối tiếp; nếu cùng đường đọc đi qua volume mạng có RTT 1 ms, ví dụ giảm còn khoảng 939 lần/giây. RAM có thể phục vụ hàng triệu lần đọc/giây. Đây là so sánh theo độ trễ và đường truy cập trong ví dụ của sách, không phải benchmark đảm bảo cho mọi thiết bị; concurrency, cache hit, queueing, serialization và kích thước record đều làm throughput thực tế khác đi.

Đĩa “cục bộ” đôi khi vẫn là network-attached volume. Nếu volume được tách khỏi vòng đời máy và gắn sang node mới, dịch vụ có thể tiếp tục từ state còn trên volume thay vì dựng lại toàn bộ từ changelog; điều đó giảm downtime và hỗ trợ node on-demand. Nhưng state nội bộ thường bị giới hạn bởi volume cấu hình lúc runtime. Đổi kích thước hoặc số volume thường cần dừng rồi khởi động lại dịch vụ, và một số nền tảng chỉ cho tăng dung lượng; giảm volume có thể buộc xóa dữ liệu. Với traffic lên xuống theo chu kỳ, phải giữ disk đủ cho đỉnh khiến tài nguyên và tiền bị lãng phí trong giờ thấp điểm.

Đổi lại, đĩa của máy có thể hỏng, container có thể bị thay, hoặc partition có thể được giao cho worker khác. Vì vậy, state cục bộ thường là working copy, không phải nguồn sự thật duy nhất. Một hệ thống cần cơ chế khác để dựng lại nó: checkpoint bền vững, changelog, bản sao standby, hoặc replay từ input log.

Không phải state nào cũng cần cùng cơ chế. Bộ đếm nhỏ có thể tính lại từ log còn đầy đủ. Một state store lớn có thể cần snapshot để tránh đọc lại hàng tháng dữ liệu. State chứa kết quả đã điều chỉnh thủ công có thể cần lưu ở một nơi lâu bền hơn, vì replay input không thể tự tái tạo quyết định ngoài luồng đó.

Có hai hướng tổng quát để bảo vệ state. Giữ state trong một datastore từ xa có replication giúp nhiều worker cùng truy cập, nhưng truy vấn từng message có thể chậm; giữ state cục bộ rồi replicate định kỳ thường giảm round trip nhưng cần thời gian restore. Sách nêu Flink snapshot operator state lên distributed filesystem, Kafka Streams ghi thay đổi vào changelog topic được compact, và VoltDB tính lại cùng input dư thừa trên nhiều node như các ví dụ của thời điểm xuất bản. Nếu state chỉ là aggregate trên một khoảng ngắn, replay input trong khoảng đó có thể rẻ hơn snapshot; một bản sao database duy trì bằng CDC có thể dựng lại từ compacted change stream khi chỉ cần current state. Lựa chọn phụ thuộc độ trễ mạng, băng thông, disk I/O, kích thước state và thời gian phục hồi; không có một kiểu lưu tốt nhất cho mọi workload.

## 4. Changelog ghi sự thay đổi của state, không nhất thiết ghi lịch sử nghiệp vụ

Một **changelog** là log các cập nhật state. Với state theo key, nó có thể ghi rằng `shop-7` đổi từ tổng 70 lên 100. Nếu log được giữ trên broker hoặc storage bền vững, worker mới có thể đọc changelog để dựng lại store cục bộ.

Changelog và input log không thể tự động thay thế cho nhau. Input log có thể chứa từng `PageViewed`; changelog có thể chỉ giữ giá trị mới nhất của tổng theo key. Nếu changelog được compact, những giá trị cũ có thể bị loại bỏ. Điều đó đủ để dựng **trạng thái hiện tại** trong một số store, nhưng không đủ để trả lời mọi câu hỏi lịch sử hay tính lại state bằng một thuật toán mới.

Figures 7-2 và 7-3 minh họa cách khôi phục: bảng state biểu diễn giá trị đang có, changelog ghi các cặp key/value đã cập nhật, rồi task mới đọc phần changelog ứng với partition của mình để tái tạo store. Khi cần chỉ current state, compacted changelog có thể bỏ giá trị cũ và giữ bản mới nhất cho key. Vì thế hãy xác định trước mục tiêu: khôi phục view hiện tại hay giữ lịch sử để tính lại một logic khác. Dùng compacted changelog cho mục tiêu thứ hai có thể làm mất dữ liệu cần thiết.

Tombstone hoặc lệnh xóa cũng là một phần của hợp đồng restore: nếu bỏ qua nó, key đã bị xóa có thể sống lại sau khi khôi phục. Với window store, key thường bao gồm cả thông tin cửa sổ; retention và cleanup vì thế cũng ảnh hưởng đến khả năng dựng lại state còn hiệu lực.

## 5. Checkpoint là ảnh chụp của state cùng vị trí input tương ứng


Một **checkpoint** không chỉ là bản sao state. Nó phải ghép state của các operator với vị trí tương ứng trong từng nguồn input. Khi khôi phục từ checkpoint, worker tiếp tục từ vị trí đó và chỉ replay phần đứng sau ranh giới snapshot.

Hãy hình dung checkpoint `C7` chứa:

```text
partition P2: offset kế tiếp = 105
state của shop-7: views = 70
```

Offset kế tiếp là 105 có nghĩa state 70 đã phản ánh các event đến offset 104. Hai giá trị này tạo thành một cặp. Chỉ lưu `offset=105` không cho ta biết state đã cập nhật đến đâu; chỉ lưu `views=70` không cho ta biết nên đọc lại event nào.

Ở đây `offset=105` là vị trí nguồn nằm trong cùng checkpoint với state; nó không mặc định là một consumer offset được commit riêng lên broker. Nếu offset được commit bằng thao tác tách biệt, crash giữa lần commit offset và lần ghi state sẽ tạo đúng kiểu lệch mà các phần sau phân tích.

Trong một job có nhiều partition và nhiều operator, checkpoint thực tế là một snapshot phân tán: một tập vị trí input và state của các operator tại một ranh giới logic chung. Nó không nhất thiết là một file duy nhất hay một thời điểm đồng hồ mà mọi máy cùng ngừng hoạt động.

Một thiết kế dùng **microbatch** chia stream thành những lô hữu hạn rồi xử lý từng lô như batch nhỏ. Ví dụ trong sách dùng khoảng một giây như điểm cân bằng: lô nhỏ tăng scheduling/coordination overhead, còn lô lớn làm kết quả xuất hiện trễ hơn. Khi xử lý lỗi, hệ thống có thể quay về checkpoint gần nhất đã hoàn tất và bỏ phần output nội bộ sinh sau checkpoint đó. Một cách khác là snapshot định kỳ được đánh dấu bằng barrier chạy trong stream; barrier tạo ranh giới nhất quán mà không buộc ứng dụng dùng một kích thước window cố định. Cả hai cách chỉ bảo vệ output còn nằm trong protocol quản lý của framework; side effect đã thoát sang hệ thống ngoài cần hợp đồng riêng.

## 6. Nhiều input cần một ranh giới nhất quán, không phải vài con số gần nhau

Giả sử một operator nhận event từ hai partition `P2` và `P8`. Nếu snapshot ghi đã đọc qua offset 105 ở `P2` nhưng state còn thiếu event 104, đồng thời ghi vị trí 210 ở `P8` sau khi state đã áp dụng event 210, snapshot không mô tả một lịch sử xử lý hợp lệ.

Trong Flink, checkpoint barrier đi qua đồ thị xử lý để đánh dấu ranh giới. Operator có nhiều input phải căn chỉnh barrier: nó ghi nhận state sau khi đã xử lý phần trước checkpoint từ mỗi input, và không đưa phần sau checkpoint vào cùng snapshot. Đây là cách tạo một **consistent cut** giữa vị trí nguồn và state của operator.

Nếu bỏ căn chỉnh để tiếp tục chạy khi một input chậm, hệ thống có thể cần lưu cả dữ liệu đang nằm trên các kênh mạng trong snapshot. Cách này có thể giảm thời gian chờ barrier nhưng làm checkpoint lớn hơn. Đây là đánh đổi của engine, không phải lý do để tự ghép các offset độc lập rồi gọi đó là snapshot nhất quán.

## 7. Một checkpoint chỉ đáng dùng sau khi hoàn tất

Checkpoint thường đi qua các bước: coordinator khởi tạo lần chụp; nguồn ghi nhận vị trí; barrier đi qua các operator; operator chụp state; state được ghi tới checkpoint storage; các task báo hoàn tất; coordinator đánh dấu checkpoint thành công.

Trong lúc checkpoint đang chạy, một task khác có thể lỗi hoặc thao tác ghi state có thể thất bại. Snapshot dở dang không phải điểm khôi phục an toàn. Recovery dùng checkpoint **đã hoàn tất** gần nhất theo chính sách của engine; những record đã xử lý sau đó sẽ được đọc lại từ nguồn.

State backend có thể ghi snapshot bất đồng bộ để luồng tiếp tục xử lý trong khi dữ liệu được đẩy xuống storage. “Bất đồng bộ” không có nghĩa có thể công bố checkpoint trước khi mọi phần cần thiết bền vững. Hệ thống cần giữ metadata và file state sống đủ lâu để lần restore còn truy cập được chúng.

## 8. Lần theo `P2`: tại sao C7 phải chứa cả offset lẫn tổng

Giả sử trước offset 104, tổng của `shop-7` là 70. Event ở offset 104 đã được cộng vào state. Checkpoint `C7` hoàn tất với `nextOffset=105` và `views=70`.

Sau đó worker đọc offset 105, event có giá trị `+30`, và cập nhật state trong bộ nhớ lên 100. Chưa có checkpoint mới hoàn tất thì máy gặp lỗi. Worker mới khôi phục `C7`: state trở về 70, vị trí đọc trở về 105. Nó đọc lại offset 105 và tính `70 + 30 = 100`. Không mất và không nhân đôi phần state.

Điều quan trọng không phải event đã từng chạy trong tiến trình cũ hay chưa. Điều quan trọng là snapshot được chọn có chứa cả tác động của event và vị trí đã đi qua event đó hay chưa.

## 9. Hai cách ghép sai offset với state tạo ra hai lỗi khác nhau

| State được khôi phục | Vị trí đọc tiếp | Kết quả với event `+30` tại offset 105 |
| --- | --- | --- |
| 70, chưa tính offset 105 | 105 | Đúng: đọc và cộng event, được 100 |
| 70, chưa tính offset 105 | 106 | Mất event: offset 105 bị bỏ qua, tổng vẫn 70 |
| 100, đã tính offset 105 | 105 | Lặp event: tổng thành 130 |
| 100, đã tính offset 105 | 106 | Đúng: event đã nằm trong state, không đọc lại |

Đây là lý do “commit offset định kỳ” và “ghi state định kỳ” phải cùng một giao thức hoặc cùng một transaction boundary. Hai thao tác riêng rẽ có thể để lại một cặp không khớp sau khi tiến trình chết giữa chừng.

## 10. Crash giữa các bước cho biết ranh giới nào đang thiếu

Hãy nhìn một event như một chuỗi: đọc input → cập nhật state → ghi output → lưu checkpoint/offset. Nếu hệ thống không thể làm tất cả cùng nguyên tử, ta cần biết sau mỗi điểm crash phải replay, bỏ qua, hoàn tác hay ghi idempotent.

| Thời điểm lỗi | Recovery hợp lý | Rủi ro cần giải quyết |
| --- | --- | --- |
| Trước khi state thay đổi | Đọc lại event | Thường an toàn nếu chưa có side effect bên ngoài |
| Sau khi state đổi nhưng trước checkpoint hoàn tất | Quay về checkpoint cũ rồi replay | Local state mới phải bị bỏ hoặc dựng lại; không được ghép với offset cũ tùy tiện |
| Sau khi output ngoài đã ghi nhưng trước checkpoint | Có thể ghi output lần nữa khi replay | Sink phải idempotent/transactional, hoặc chấp nhận duplicate và có cơ chế sửa |
| Offset đã tiến nhưng state chưa bền vững | Bỏ qua input cần xử lý | Có thể mất kết quả |
| Checkpoint đang ghi thì máy chết | Dùng checkpoint hoàn tất trước đó | Snapshot chưa hoàn tất không được coi là nguồn restore |

Recovery chính xác phụ thuộc engine, connector và sink. Bảng này là khung để hỏi đúng câu hỏi; nó không thay thế hợp đồng bảo đảm cụ thể của từng hệ thống.

## 11. Checkpointer có thể do framework quản lý hoặc do ứng dụng tự chịu trách nhiệm

Pattern **Checkpointer** giữ tiến độ input cùng state đã tính. Framework như Flink hoặc Spark Structured Streaming thường quản lý chu kỳ checkpoint và metadata của job. Một consumer tự viết có thể tự commit offset, còn thư viện như Kinesis Client Library lưu checkpoint vào dịch vụ bên ngoài.

Sách mô tả hai trục lựa chọn riêng. Trục thứ nhất là **ai quản lý nơi lưu tiến độ**: framework xử lý metadata của job, hoặc ứng dụng dùng SDK của nguồn dữ liệu để lưu checkpoint. Trục thứ hai là **ai quyết định lúc ghi tiến độ**: thư viện tự chụp theo tần suất cấu hình, hoặc code chủ động gọi thao tác commit. Đừng xem “framework so với SDK” và “tự động so với chủ động” là cùng một cặp lựa chọn; chúng trả lời hai câu hỏi khác nhau.

Ví dụ của sách giúp thấy mỗi checkpoint giữ gìn điều gì. Spark Structured Streaming ghi phạm vi offset đã xử lý của từng trigger cùng state đang chạy, như tổng hợp cửa sổ, vào `checkpointLocation` ([tài liệu Spark 4.3.0](https://spark.apache.org/docs/4.3.0/streaming/apis-on-dataframes-and-datasets.html)). Flink chụp vị trí các input cùng state của operator thành snapshot nhất quán, rồi khi lỗi sẽ khôi phục checkpoint hoàn tất gần nhất và đọc lại nguồn từ vị trí tương ứng; nguồn phải hỗ trợ quay lại, còn muốn bảo đảm tới output thì sink cũng phải tham gia giao thức ([Flink 2.3: stateful recovery](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/concepts/stateful-stream-processing/), [bảo đảm của source và sink](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/connectors/datastream/guarantees/)).

Ở cách dùng SDK, Kafka lưu committed offset theo consumer group vào topic compacted `__consumer_offsets`, còn checkpoint của Kinesis Client Library gắn với shard trong bảng lease DynamoDB ([Kafka 4.4: offset tracking](https://kafka.apache.org/44/implementation/distribution/), [KCL: bảng metadata DynamoDB](https://docs.aws.amazon.com/streams/latest/dev/kcl-dynamoDB.html)). Đây là vị trí nguồn và metadata sở hữu shard; chúng không tự lưu mọi state nghiệp vụ của ứng dụng. Cấu trúc bảng KCL có thể thay đổi theo phiên bản, nên kiểm tra tài liệu phiên bản đang chạy.

Nếu ứng dụng tự quản lý, nó phải chọn nơi lưu offset, nơi lưu state, cách phục hồi, cách xử lý assignment mới và thứ tự ghi. Một offset bền vững không tự làm state bền vững; lưu state bền vững cũng không tự cho biết offset nào đã được áp dụng. Cả hai phải cùng biểu diễn một tiến độ xử lý.

Với một consumer chỉ ghi output idempotent, checkpoint sau khi ghi output thường thiên về at-least-once: lỗi trước khi commit offset làm event chạy lại. Commit offset trước khi ghi output thiên về at-most-once: lỗi sau commit có thể làm event mất khỏi kết quả. Chọn thứ tự nào là quyết định về mất dữ liệu hay duplicate, không phải tối ưu nhỏ trong code.

## 12. Checkpoint nội bộ chưa tự bảo vệ được output bên ngoài

Checkpoint có thể khôi phục state nội bộ chính xác mà database bên ngoài vẫn nhận cùng một lệnh ghi hai lần. Ví dụ worker đã gửi `views=100` nhưng chết trước khi checkpoint C8 được công nhận. Khi khởi động từ C7, nó replay event `+30` và lại gửi kết quả 100.

Nếu sink nhận lệnh “cộng thêm 30”, duplicate làm tổng thành 130. Nếu sink nhận upsert “giá trị hiện tại là 100” với revision ổn định, lệnh lặp có thể không đổi kết quả. Nếu sink tham gia cùng giao thức checkpoint/transaction, nó có thể commit output chỉ khi checkpoint tương ứng hoàn tất. Cách nào đúng tùy sink và connector.

Vì vậy, phải trace ranh giới từ source đến state đến sink. “Exactly-once state” nghĩa là tác động lên state được phục hồi như một lần trong mô hình đã chọn; điều đó không có nghĩa hàm user chỉ chạy một lần hay mọi HTTP call bên ngoài chỉ xảy ra một lần. Bài [transaction và ranh giới exactly-once trong Kafka](/vi/notes/messaging/kafka-transactions-and-exactly-once-boundaries/) bàn sâu về transaction, idempotency và hệ thống ngoài.

Một lựa chọn khác là để database giữ cả state nghiệp vụ lẫn vị trí input có thẩm quyền. Consumer đọc từ vị trí đã lưu trong database; trong cùng local transaction, nó cập nhật state và offset. Nếu transaction timeout hoặc thất bại, service bỏ kết quả chưa commit, dừng tiêu thụ cho tới khi database hồi phục rồi tiếp tục từ offset tốt gần nhất. Cách này ghép state với input progress trong boundary của database; nó không làm event publish ra broker bên ngoài transaction trở thành exactly-once.

## 13. Phục hồi là dựng lại đúng tiến độ, không phải chỉ nạp file

Một lần restore đáng tin cậy cần ít nhất các quyết định sau:

1. Chọn snapshot/checkpoint hoàn tất phù hợp với job và phiên bản state.
2. Đọc metadata để biết state nào thuộc operator/key-group/partition nào và vị trí nguồn tương ứng.
3. Khôi phục state từ snapshot, local store còn dùng được, changelog hoặc replay theo khả năng của engine.
4. Gán lại input split/partition cho owner mới và đảm bảo owner cũ không tiếp tục ghi như thể còn quyền sở hữu.
5. Khôi phục transaction/sink boundary nếu connector hỗ trợ; nếu không, để sink tự xử lý replay bằng idempotency hoặc hợp đồng duplicate.
6. Chỉ tiếp tục xử lý sau khi state của task đã bắt kịp vị trí mà assignment yêu cầu.

Nếu bỏ qua bước 2, ta có thể đọc lại sai đoạn input. Bỏ bước 4 có thể khiến hai worker cùng ghi một partition. Bỏ bước 5 có thể tạo output lặp dù state nội bộ phục hồi đúng.

## 14. Chuyển quyền sở hữu partition cần chuyển cả state lẫn quyền ghi

Khi worker A chết, coordinator có thể giao `P2` cho worker B. Worker B thường cần state của `P2` trước khi xử lý tiếp. Với Kafka Streams, task state được phục hồi từ changelog; với Flink, keyed state được ánh xạ từ checkpoint theo key-group; hệ thống khác có thể dùng lease, offset table hoặc snapshot riêng.

Mỗi instance chỉ materialize các partition được giao. Trong consumer-group rebalance, partition cũ bị revoke khỏi worker trước đó; state không còn thuộc assignment của nó có thể được dọn để tránh rò rỉ dung lượng và hai bản sao trông như nguồn sự thật cùng lúc. Worker nhận partition mới phải lấy đúng state tương ứng — thường từ changelog hoặc dựng lại từ input — rồi mới tiếp tục phép tính. Partition assignor có thể dùng ánh xạ partition–instance đã biết để ưu tiên worker đang giữ state nóng.

Nếu B bắt đầu từ state cũ rồi xử lý offset mới, kết quả sai. Nếu A chưa thật sự dừng mà vẫn gửi output, cả A và B có thể cùng ghi. Vì vậy, cơ chế ownership cần fencing, epoch, lease hoặc giao thức tương đương để hệ thống từ chối writer đã mất quyền. Tên cơ chế khác nhau; mục tiêu là đảm bảo một assignment mới không tạo ra hai owner hợp lệ cùng lúc.

Khi số worker đổi, state cũng có thể cần phân phối lại. Điều đó làm ranh giới giữa partition key, key-group, snapshot mapping và output key trở thành một phần của thiết kế, không chỉ là thao tác tăng số máy.

Với state store bên ngoài processor, instance mới đôi khi chỉ cần kết nối lại tới kho bền vững bằng thông tin xác thực thay vì chép local file. Nhưng việc process khởi động lại không tự khôi phục backup, replica hay năng lực scale của database đó. Kho ngoài có vòng đời và kế hoạch phục hồi riêng; vẫn phải xác nhận state mà instance đọc khớp với input position và ownership hiện tại.

## 15. Chọn cách khôi phục: local state, changelog hay replay từ nguồn

| Nguồn phục hồi | Điểm mạnh | Giới hạn |
| --- | --- | --- |
| State local còn nguyên | Có thể khởi động nhanh, tránh tải lại toàn bộ state | Mất khi máy/volume mất; phải xác nhận offset metadata khớp |
| Snapshot/checkpoint bền vững | Khôi phục một consistent cut của operator state và input position | Tạo snapshot tốn I/O và storage; phụ thuộc metadata, serializer và retention |
| Changelog của state store | Dựng lại local materialization từ thay đổi state | Có thể chậm; log compacted không nhất thiết giữ lịch sử nghiệp vụ |
| Replay input log | Tính lại state từ event gốc và có thể áp dụng logic mới | Tốn thời gian, cần input còn giữ và phải cách ly/khử lặp output |
| Snapshot riêng của external store | Khôi phục nhanh theo công cụ của database và giữ state ngoài vòng đời worker | Snapshot không nhất thiết chứa offset stream tương ứng; phải ghép chúng thành một ranh giới nhất quán |
| Dựng lại external store từ input hoặc changelog | Không phụ thuộc bản backup cũ; có thể tạo lại projection | Băng thông mạng, dung lượng đích và thời gian dựng lại có thể vượt SLA phục hồi |

Thường worker dùng nhiều lớp: giữ local state để giảm thời gian restart; dùng changelog hoặc snapshot bền vững cho trường hợp mất máy; giữ input log đủ lâu cho backfill hoặc sửa logic. Không nên gọi chúng thay thế hoàn toàn cho nhau nếu mục tiêu phục hồi khác nhau.

Nếu consumer dùng một bảng deduplication để nhớ event đã áp dụng, bảng ấy cũng là state cần backup. Sau khi mất máy, phải phục hồi hoặc dựng lại các dedupe ID cần thiết trước khi nhận event mới; nếu resume quá sớm, lần giao lại có thể bị xem như event mới và cập nhật nghiệp vụ lần nữa.

Scale lên và phục hồi sau lỗi có cùng yêu cầu ban đầu: instance mới phải materialize state mà topology cần trước khi xử lý event mới, nếu không join hoặc phép tính stateful sẽ chạy trên một view chưa đầy đủ. Khi đã có changelog phù hợp, đọc changelog thường nhanh hơn phát lại toàn bộ event nguồn; nếu changelog không có, input log phải còn đủ lâu và được phát lại theo đúng thứ tự.

Với database bên ngoài, có ba đường phục hồi thường gặp. **Replay nguồn** đặt lại vị trí đọc của mọi input rồi dựng lại state từ đầu; đây thường là cách lâu nhất, nhưng dễ tái tạo nếu event gốc còn đủ. Vì replay có thể phát lại toàn bộ output, hãy ghi vào generation/bảng/topic mới hoặc dùng hợp đồng idempotent, rồi chuyển người đọc sang kết quả mới khi đã sẵn sàng. **Dựng lại từ changelog** tạo store mới và nạp đủ state trước khi cho stream tiếp tục; cách này tránh chạy lại toàn bộ business logic nhưng vẫn có thể tốn mạng và phải đạt thời gian phục hồi yêu cầu. **Khôi phục snapshot native** thường nhanh hơn, song snapshot database và stream offsets phải khớp. Nếu update state có tính idempotent, có thể replay từ offset hơi sớm hơn snapshot để giảm nguy cơ bỏ sót, chấp nhận một số lần áp dụng trùng. Nếu update không idempotent và duplicate không chấp nhận được, lưu offset partition cùng snapshot trong một thao tác nhất quán/atomic, rồi phục hồi cả hai như một cặp.

## 16. Rebuild và migrate giải quyết hai vấn đề khác nhau

**Rebuild** chạy lại dữ liệu nguồn để tính lại state. Cách này phù hợp khi logic cũ sai hoặc ta muốn thay đổi cách suy ra state. Nó đòi hỏi nguồn còn đủ dữ liệu, thời gian chạy lại chấp nhận được, và output được ghi vào generation/bảng/topic riêng hoặc có khóa idempotent để tránh trộn kết quả cũ với kết quả mới.

**Migrate** chuyển state hiện tại từ schema/format cũ sang format mới. Nó có thể tiết kiệm hơn rebuild khi state rất lớn và logic cốt lõi không đổi. Đổi lại, migration phải hiểu đủ mọi dạng state cũ, giá trị thiếu, tombstone và invariant. Nếu state cũ đã chứa kết quả theo logic sai, migrate thường chỉ giữ lỗi đó dưới một hình thức mới.

**Restore** là đưa job về một snapshot/changelog đã lưu để tiếp tục cùng một tiến trình logic. Restore không nhất thiết sửa dữ liệu; migrate không nhất thiết quay lại thời điểm cũ; rebuild có thể thay đổi toàn bộ kết quả. Hãy nói rõ mục tiêu trước khi chọn thao tác.

Khi business logic phải thay đổi, rebuild thường có nghĩa dừng service, đưa mọi input về đầu khoảng dữ liệu cần tính, xóa intermediate state/changelog cũ, rồi tạo state và output mới theo logic mới. Output mới thuộc generation mới; không nên gọi nó là duplicate của output trước nếu ý nghĩa hoặc format đã đổi. Cách này chỉ khả thi khi nguồn còn đủ lâu và thời gian chạy lại đáp ứng SLA. Nếu chỉ thêm một trường nullable vào schema, migration có thể nhanh hơn; nhưng migration phức tạp dễ bỏ sót dạng state cũ hoặc tạo invariant khác với rebuild. Hãy thử migration trên dữ liệu đại diện và so với một lần rebuild trước khi chọn nó.

## 17. Checkpoint tự động và savepoint phục vụ hai kiểu vận hành

Trong Flink, checkpoint định kỳ chủ yếu phục vụ phục hồi lỗi tự động. Savepoint thường do người vận hành chủ động tạo để dừng, nâng phiên bản, đổi topology hoặc rescale. Cả hai đều chứa state snapshot, nhưng vòng đời, cleanup và mục đích vận hành khác nhau.

Savepoint hữu ích khi ta muốn mang state qua một thay đổi có kế hoạch. Nó không đảm bảo job mới tương thích với state cũ: operator identity, serializer, key-group mapping và schema vẫn phải tương thích hoặc có migration. Checkpoint cũng không phải backup lưu mãi nếu policy xóa nó sau khi job dừng.

Đừng dùng “có checkpoint” như cách trả lời cho “có thể rollback deployment không?”. Cần biết snapshot còn tồn tại bao lâu, có thể phục hồi với code nào, output đã commit gì, và việc chạy lại có gây tác dụng phụ hay không.

## 18. State schema và code thay đổi cũng là một phần của recovery

Snapshot chỉ có ích nếu code mới hiểu được state đã ghi. Đổi kiểu dữ liệu, serializer, tên operator, key partitioning hoặc meaning của field có thể khiến restore thất bại hoặc tệ hơn, restore thành công nhưng tính sai.

Trước một thay đổi, phân loại state: format còn tương thích; có migration có thể kiểm chứng; hay phải rebuild. Với Flink, operator UID ổn định giúp ghép state cũ với operator tương ứng; với Kafka Streams, tên store và định dạng changelog/local state có vai trò riêng. Đây là chi tiết theo framework, nên kiểm tra tài liệu đúng phiên bản thay vì suy ra từ cách đặt tên.

Thay đổi business logic nhưng giữ schema không có nghĩa state cũ còn đúng. Ví dụ tổng cũ đã lọc bot bằng quy tắc sai; thêm field `filterVersion=2` không tự loại các lượt bot đã cộng vào. Khi ý nghĩa thay đổi, có thể cần replay nguồn hoặc một migration có đủ dữ liệu để sửa lại.

## 19. Tần suất checkpoint đổi chi phí sự cố và chi phí chạy bình thường

Checkpoint dày hơn thường giảm lượng input phải đọc lại sau crash, nhưng tạo thêm công việc chụp state, ghi storage, metadata và phối hợp giữa task. Nếu checkpoint mới chưa xong trước khi lần sau bắt đầu, hệ thống có thể tích lũy tải hoặc phải bỏ lần chụp.

Checkpoint thưa hơn giảm overhead thường ngày nhưng tăng thời gian replay, tải lên source, và khoảng output có thể phải xử lý lại. Chọn interval theo mục tiêu recovery time, kích thước state, tốc độ input, khả năng replay và cam kết của sink; không chỉ chọn một con số mặc định vì nó “hay dùng”.

Ví dụ 3-26 trong sách cho thấy Spark ghi metadata theo từng micro-batch, rồi đối chiếu với checkpoint Flink theo thời gian. Đây là hai cách kích hoạt checkpoint, không phải bảng xếp hạng bảo đảm giao nhận. Tài liệu Spark hiện hành ghi rõ [`foreachBatch` mặc định chỉ bảo đảm ghi at-least-once](https://spark.apache.org/docs/4.3.0/streaming/apis-on-dataframes-and-datasets.html); có thể dùng `batchId` để chống lặp nếu phép tính xác định và cách ghi ở sink hỗ trợ điều đó. Vì thế, hãy đánh giá cả nguồn có đọc lại được không, state nào được khôi phục, và sink xử lý retry ra sao thay vì suy ra exactly-once chỉ từ lịch checkpoint.

Retention cũng cần chủ ý. Xóa snapshot quá sớm làm mất điểm quay về sau lỗi kéo dài; giữ mọi snapshot mãi làm tăng chi phí storage và gây nhầm lẫn khi vận hành. Hãy lưu đủ các điểm phục hồi phục vụ mục tiêu thực tế và có quy tắc dọn dẹp rõ ràng.

Ví dụ 3-27 đặt checkpoint cách nhau 30 giây, chọn `EXACTLY_ONCE` và giữ checkpoint ngoài hệ thống khi job bị hủy (`RETAIN_ON_CANCELLATION`). Đây là ba quyết định cấu hình riêng: tần suất chụp, chế độ nhất quán của checkpoint và vòng đời snapshot. Trong Flink, chế độ `EXACTLY_ONCE` nói về tính nhất quán của state trong checkpoint; tự nó không bảo đảm một sink bên ngoài chỉ nhận side effect đúng một lần. Theo tài liệu Flink 2.3, tùy chọn này giữ checkpoint khi job bị cancel hoặc fail; nếu job bị cancel, người vận hành phải tự dọn state checkpoint. Vì vậy, hãy đọc đúng vòng đời theo trạng thái dừng và xác định rõ snapshot nào được giữ, ai xóa chúng, cũng như lúc nào có thể xóa an toàn.

Sách cũng nhắc đến asynchronous progress tracking trong Spark 3.4 như một tính năng thử nghiệm tại thời điểm xuất bản; sách ghi rằng bản Spark mã nguồn mở khi đó chưa hỗ trợ state store cho cơ chế này. Tình trạng hỗ trợ thay đổi theo phiên bản và execution mode: tài liệu Spark 4.3.0 giới hạn asynchronous progress tracking của micro-batch ở truy vấn stateless dùng Kafka Sink, đồng thời cảnh báo nó không bảo đảm end-to-end exactly-once vì offset range có thể đổi sau sự cố. Đây là tính năng riêng với Spark Real-time Mode; trong tài liệu 4.3.0, async progress của Real-time Mode cũng chỉ áp dụng cho truy vấn stateless, còn truy vấn có state cập nhật tiến độ đồng bộ. Đừng suy từ chữ “async” hay tốc độ xử lý thành mức bảo đảm giao nhận; hãy kiểm tra đúng mode, sink và phiên bản đang chạy.

## 20. Alignment, backpressure và unaligned checkpoint

Trong checkpoint có căn chỉnh, operator chờ barrier từ các input để snapshot không trộn event trước và sau ranh giới. Nếu một input chậm vì network hoặc backpressure, thời gian alignment có thể tăng. Chờ lâu làm checkpoint chậm; nếu timeout, lần checkpoint có thể thất bại.

Unaligned checkpoint có thể ghi cả buffer/channel state đang trên đường truyền để giảm chờ căn chỉnh khi pipeline bị nghẽn. Đổi lại, snapshot có thể lớn hơn và lúc phục hồi phải phát lại lượng dữ liệu đang bay đó. Nó là một lựa chọn điều chỉnh cho workload cụ thể, không phải cách làm checkpoint “miễn phí” hay luôn nhanh hơn.

Khi checkpoint chậm, trước hết hãy phân biệt thời gian bắt đầu, đồng bộ/alignment, ghi state và hoàn tất. Một con số duration tổng không chỉ ra nút nghẽn. Backpressure, state lớn, storage chậm, checkpoint concurrency và task mất cân bằng đều có thể tạo ra biểu hiện khác nhau.

## 21. Standby và warmup đổi tài nguyên lấy thời gian phục hồi

Một standby replica giữ state gần với owner hiện tại. Khi owner hỏng, worker đã có bản state gần nhất nên ít phải phục hồi từ đầu. Kafka Streams có standby/warmup task và cấu hình acceptable recovery lag để quyết định khi nào instance đủ bắt kịp để nhận active task.

Figure 7-5 minh họa ba instance với mỗi partition state có hai bản: một leader đang được join sử dụng và một hot replica ở instance khác. Replica theo dõi offset riêng để biết mình đã bắt kịp leader đến đâu. Trong hình, instance 0 và 1 xử lý hai partition của stream B; instance 1 giữ bản nóng cho state A-P0, còn instance 2 giữ bản nóng cho A-P1 dù chưa chạy xử lý event khác. Số instance vì thế không nhất thiết bằng số instance đang làm công việc chính: một phần tài nguyên có thể dành cho khả năng takeover.

Khi instance 1 bị dừng như Figure 7-6, nhóm consumer rebalance các partition; partition assignor ưu tiên instance đã có hot replica. Instance 2 có thể tiếp quản xử lý B-P1 bằng state A-P1 đang giữ, thay vì đợi dựng state đó từ đầu. Sau khi xử lý trở lại, các bản nóng bị thiếu cần được tạo lại từ changelog để phục hồi mức replication đã chọn. Replica giảm thời gian chờ nhưng không xóa chi phí: nó cần disk, lưu lượng changelog và công cập nhật liên tục; nếu lag quá lớn, takeover vẫn phải chờ bắt kịp.

Đổi lại, standby cần thêm đĩa, network và công cập nhật state; một standby đầy đủ có thể làm dung lượng local state gần như nhân đôi. Nếu replica bị lag, failover vẫn phải chờ restore phần còn thiếu. Số replica trên cấu hình không tự chứng minh độ sẵn sàng; phải đo lag, phân bố lỗi và thời gian takeover.

Chọn standby theo mục tiêu thời gian khôi phục và chi phí chấp nhận được. Với state nhỏ, replay nhanh có thể đủ. Với state lớn và yêu cầu resume nhanh, warmup/standby đáng cân nhắc hơn; nhưng storage và broker changelog phải chịu tải của chúng.

## 22. “Chạy lại đúng state” không đồng nghĩa “mọi side effect chỉ xảy ra một lần”

Một engine có thể replay các event sau checkpoint. Replay là cơ chế khôi phục bình thường, không nhất thiết là bug. Cam kết cần quan tâm là trạng thái cuối và output quan sát được có đúng theo hợp đồng không.

Nếu sink chỉ hỗ trợ append, replay có thể tạo duplicate. Nếu phép ghi là `set current value` theo khóa và revision, nó có thể idempotent. Nếu output và offset cùng được commit bằng transaction, có thể đóng ranh giới chặt hơn. Hệ thống ngoài như email, gọi HTTP hoặc cập nhật dịch vụ không tham gia transaction vẫn cần idempotency key, deduplication hoặc cách bù trừ.

Vì thế, hãy đọc “exactly-once” như một phạm vi có chủ thể: exactly-once trong state của engine, trong topic được transaction bảo vệ, hay qua cả sink bên ngoài? Nếu không nêu phạm vi, hai đội có thể hiểu cùng một từ nhưng kỳ vọng khác nhau.

## 23. Khi recovery lâu, hãy tìm chỗ đang chờ thay vì chỉ tăng timeout

| Dấu hiệu | Có thể đang xảy ra | Điều cần đối chiếu |
| --- | --- | --- |
| Restore đọc changelog nhiều nhưng state ít thay đổi | Store phải dựng từ xa hoặc replica lag lớn | Số byte/offset restore, changelog throughput, độ lớn local state còn dùng được |
| Checkpoint chạy lâu trước khi ghi xong | Barrier alignment hoặc một task chậm | Alignment duration theo subtask, backpressure, input skew |
| Snapshot ghi chậm | State lớn, storage/IO nghẽn hoặc nhiều checkpoint cạnh tranh | Bytes snapshot, upload duration, storage latency, số checkpoint đồng thời |
| Task nhận partition nhưng chưa xử lý | Đang chờ state catch-up/restore hoặc lease | Recovery lag, restore state, assignment/ownership transitions |
| Output tăng bất thường sau restart | Replay, sink không idempotent hoặc offset/state sai ranh giới | Checkpoint được dùng, source positions, transaction/commit log và output keys |

Thứ cần lưu lại sau sự cố là checkpoint ID, vị trí nguồn, task/partition owner trước và sau, thời gian restore, changelog lag, sink commit status, cùng phiên bản code/serializer. Nếu chỉ ghi “worker restart thành công”, ta chưa biết lần sau có phục hồi đúng hay không.

## 24. Một recovery plan tốt nói rõ thứ tự, phạm vi và giới hạn

Trước khi đưa job vào vận hành, ghi ra câu trả lời cho các câu sau:

1. Nguồn nào replay được, giữ dữ liệu bao lâu, và offset có ý nghĩa “đã xử lý” hay “đọc tiếp”?
2. Checkpoint bao gồm state nào, vị trí nào, channel state nào và sink metadata nào?
3. Chỉ checkpoint hoàn tất nào được dùng? Retention/cleanup có giữ đủ điểm cần thiết không?
4. Nếu partition chuyển máy, state được lấy từ local copy, changelog, snapshot hay replay? Khi nào worker mới được phép chạy?
5. Writer cũ bị fencing ra sao để không ghi sau khi mất ownership?
6. Output có thể replay không? Sink dùng transaction, upsert idempotent hay cơ chế nhận diện duplicate nào?
7. Khi code/state schema thay đổi, ta restore, migrate hay rebuild; trạng thái nào sẽ khiến kế hoạch dừng để xử lý thủ công?
8. Mục tiêu RTO và lượng dữ liệu tối đa được phép replay là bao nhiêu?

Recovery plan chưa trả lời được một câu trong số này thì vẫn còn một ranh giới cần thiết kế. Tên công nghệ hay trạng thái `RUNNING` của job không tự lấp đầy khoảng trống đó.

## 25. Đổi một điều kiện để thấy vì sao output cần hợp đồng riêng

Trong ví dụ `P2`, worker đã cộng offset 105 và state trong RAM là 100, sau đó database nhận lệnh `increment views by 30`. Máy chết trước khi C8 được đánh dấu hoàn tất. Khi restore C7, state quay về 70 và event được đọc lại.

Nếu database nhận cùng lệnh increment lần nữa, tổng ở đó bị cộng hai lần. Nhưng nếu output là `shop-7, revision=105, views=100` và database chỉ chấp nhận revision mới hơn, lần ghi lặp không tạo thêm 30. Hoặc sink có thể giữ một transaction chưa commit cho tới lúc checkpoint tương ứng hoàn tất.

State nội bộ của hai trường hợp có thể giống nhau sau restore; khác biệt nằm ở hợp đồng output. Đó là lý do checkpoint và sink guarantee phải được trace cùng nhau, nhưng không được coi là một cơ chế duy nhất.

## 26. Chọn giữa restore, replay và rebuild

| Mục tiêu | Cách nghĩ ban đầu | Câu hỏi cần trả lời |
| --- | --- | --- |
| Tiếp tục sau worker/process failure | Restore từ checkpoint hoàn tất gần nhất | Snapshot còn truy cập được và tương thích với code không? |
| Khôi phục local state bị mất | Phục hồi từ changelog/standby hoặc replay | Changelog còn đủ; restore lag chịu được không? |
| Sửa logic tính state | Rebuild hoặc migration có chứng minh được | Input lịch sử còn đủ; output cũ được thay thế/đối chiếu thế nào? |
| Chuyển phiên bản hoặc rescale có kế hoạch | Savepoint/migration theo framework | Operator/key mapping và serializer có tương thích không? |
| Sửa output đã gửi sai | Đối soát, correction hoặc generation mới | Consumer có thể nhận revision/retraction không? |

Các thao tác này có thể cùng xuất hiện trong một sự cố, nhưng giải quyết mục tiêu khác nhau. Restore đưa job quay lại tiến độ đã ghi; replay tái áp dụng input; rebuild tính lại một kết quả; correction sửa điều downstream đã quan sát.

## 27. Tự kiểm tra ranh giới recovery của mình

Hãy vẽ một dòng từ source qua processor tới sink, rồi đánh dấu checkpoint và commit. Sau đó trả lời:

1. State `S` trong checkpoint đã phản ánh chính xác đến offset nào của từng input?
2. Nếu chết sau khi output thành công nhưng trước checkpoint, output được replay như thế nào?
3. Nếu checkpoint chỉ hoàn tất một nửa, worker mới chọn snapshot nào?
4. Nếu local disk mất, state dựng lại từ đâu và có thể mất bao lâu?
5. Khi partition đổi owner, làm thế nào chứng minh owner cũ không còn ghi?
6. Changelog có giữ trạng thái hiện tại hay giữ đủ lịch sử để tính lại logic mới?
7. Sau khi đổi serializer hoặc cách tính, state cũ còn đúng về mặt ý nghĩa không?

Nếu không thể trả lời bằng một trace cụ thể, hãy thử chính trace `70 → +30 → 100` và đặt crash sau từng bước. Nó sẽ cho thấy ranh giới bị thiếu rõ hơn một lời hứa chung chung về “checkpointing”.

## 28. Truy vấn state cục bộ không tự tạo ra một view toàn cục mới nhất

Interactive query cho phép ứng dụng đọc materialized view mà processor đang duy trì, chẳng hạn hỏi trạng thái hiện tại của một mặt hàng hoặc danh sách mười cuốn sách bán chạy. Thông thường, người dùng đọc kết quả từ output topic; với bảng current-state, đọc thẳng state store có thể là đường ngắn và nhanh hơn vì không cần dựng thêm một lượt đọc kết quả. Trong Kafka Streams, một thao tác có state có thể tạo state store; nếu đặt tên store phù hợp, ứng dụng có thể tra cứu nó khi đang chạy. Đây là đường đọc vào kết quả đã tính sẵn, không phải chạy lại toàn bộ stream cho mỗi yêu cầu.

Ở Kafka Streams 4.4, `KafkaStreams.store(...)` lấy store cục bộ theo tên và kiểu. Mỗi partition stream có state store tương ứng; API có thể gom các store cục bộ cùng loại để caller tra cứu mà không phải tự biết key thuộc partition cục bộ nào. Truy vấn store qua API này là chỉ đọc: topology và input của nó vẫn là con đường duy nhất cập nhật state. Một ứng dụng instance chỉ trả lời được phần state mà instance đó đang giữ; local query không tự hỏi các instance khác.

Muốn truy vấn toàn bộ state phân tán, ứng dụng cần nối các mảnh lại: khám phá instance đang chạy và partition/store mà mỗi instance sở hữu, rồi gửi yêu cầu qua mạng tới instance phù hợp. Kafka Streams theo dõi metadata của instance và partition; ứng dụng vẫn phải cung cấp lớp RPC, thường là HTTP/REST, định nghĩa endpoint và cách định tuyến hoặc chuyển tiếp yêu cầu. `application.server` công bố endpoint duy nhất của từng instance để discovery hoạt động. Thư viện không tự tạo API nghiệp vụ hay một REST server hoàn chỉnh.

Đây là lý do một kết quả “toàn cục” cần thêm quy tắc. Nếu câu hỏi tổng hợp nhiều partition, lớp gọi phải biết cách ghép các phần và chấp nhận freshness nào; nếu key chuyển owner trong lúc rebalance, yêu cầu có thể cần định tuyến lại hoặc thử lại. Standby có thể chưa bắt kịp active store. Hợp đồng API nên nói rõ khi nào trả dữ liệu local, khi nào forward, có chấp nhận kết quả trễ hay không, và phản hồi ra sao khi state chưa sẵn sàng. Interactive query không mặc định tạo snapshot nguyên tử xuyên partition.

State store cũng không trở thành database dùng chung chỉ vì ta mở endpoint đọc. API truy vấn không cho phép service khác sửa state ngoài topology; nó không tự cung cấp truy vấn tùy ý, transaction xuyên service hay đồng bộ tức thời với một database khác. Nếu người đọc cần lọc linh hoạt hoặc snapshot nhất quán rộng hơn, hãy xuất một projection phù hợp hoặc dùng kho truy vấn được thiết kế cho nhu cầu đó.

## 29. Failover cần khôi phục state trước khi task xử lý tiếp

Trong Kafka Streams, task xử lý một tập partition và có thể giữ aggregate trong state store cục bộ. Khi instance lỗi, Kafka có thể giao task cho thread hoặc instance còn hoạt động. Task tiếp tục từ vị trí input đã commit, nhưng nếu state store chỉ nằm trên ổ đĩa của máy lỗi, nó phải nạp lại state từ changelog topic trước khi xử lý bình thường. Khoảng nạp lại đó làm một phần dữ liệu chưa tiến lên; output hoặc view phục vụ từ partition ấy có thể cũ cho tới khi restore xong.

Thời gian restore phụ thuộc lượng state cần dựng lại và tốc độ đọc changelog. Compaction giúp changelog giữ state mới nhất thay vì mọi thay đổi lịch sử, nhưng log cleaner chỉ xử lý các segment đủ điều kiện; segment đang ghi không được compact như một segment đã đóng. Sách gợi ý giảm `min.compaction.lag.ms` và dùng segment 100 MB thay cho mặc định 1 GB của thời kỳ đó để các segment cũ đủ điều kiện sớm hơn. Đây là tuning mẫu theo phiên bản sách, không phải giá trị nên chép vào production: compaction sớm hơn có thể tăng I/O broker và phải được đối chiếu với workload, retention và cấu hình Kafka hiện hành.

Standby replica giữ bản sao state ở instance khác để task có thể chuyển sang nơi đã restore phần lớn state. Đổi lại, mỗi standby cần dung lượng lưu trữ và tạo thêm traffic changelog. Bản sao chỉ hữu ích nếu theo kịp; “có standby” không tự bảo đảm failover tức thì. Kafka Streams 4.4 còn có ngưỡng `acceptable.recovery.lag` và warmup replicas để quyết định khi nào instance đủ caught up cho active task, và giới hạn tốc độ khởi động các bản sao warmup. Hãy đo thời gian restore và lag thật thay vì chỉ đếm số instance.

Recovery của window state không phải window retention. Changelog khôi phục state mà task cần tiếp tục; retention/lateness quyết định dữ liệu nghiệp vụ nào còn được giữ để xử lý event muộn. Restore xong cũng không tự chứng minh output ngoài Kafka chỉ xảy ra một lần; guarantee đó phụ thuộc hợp đồng commit ở bài delivery correctness.

## Nguồn

- *Designing Data-Intensive Applications*, 2nd edition, chương 12, PDF pp.550–553: fault tolerance trong stream processing, snapshot/checkpoint, replay, state và ranh giới với output.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, PDF pp.607–618, 628, and 649–650: process-local versus durable/external state, Kafka Streams state stores, changelogs, interactive queries, and recovery after failure. R0604 pp.607–609 covers the local/external state distinction; R0628 audits the interactive-query section. The book examples describe Kafka Streams 2.8-era behavior; current API details are checked against Kafka 4.4.
- *Building Event-Driven Microservices: Leveraging Organizational Data*, chương 7, PDF pp.129–151: internal/external state store, changelog, scaling/recovery, rebuild so với migration, và ranh giới transaction. Phần effectively-once được nối với bài riêng về transaction.
- *Data Engineering Design Patterns*, chương 3, PDF pp.174–184: Fault Tolerance và pattern Checkpointer, framework-managed so với data-store-managed checkpoint, trade-off giữa tần suất và replay, checkpoint retention, Spark asynchronous progress tracking và phần tổng kết về giới hạn của xử lý lỗi.
- [Kafka Streams 4.4 Processor API: State Stores](https://kafka.apache.org/44/streams/developer-guide/processor-api/): state store cục bộ, changelog compacted, restore callback và ảnh hưởng của việc tắt changelog.
- [Kafka Streams 4.4 Interactive Queries](https://kafka.apache.org/44/streams/developer-guide/interactive-queries/): truy vấn store local, discovery metadata, endpoint `application.server`, và trách nhiệm bổ sung RPC để truy vấn state phân tán; đối chiếu ngày 15/11/2026.
- [Kafka Streams 4.4 configuration](https://kafka.apache.org/44/streams/developer-guide/config-streams/): standby replicas, warmup tasks và acceptable recovery lag.
- [Apache Flink 2.3 checkpointing](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/fault-tolerance/checkpointing/): điều kiện nguồn replay được, state snapshot, checkpoint storage và cấu hình checkpoint.
- [Apache Flink 2.3 checkpoints](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/ops/state/checkpoints/): khôi phục state cùng stream position, checkpoint storage và retained checkpoints.
- [Apache Flink 2.3 fault-tolerance guarantees](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/connectors/datastream/guarantees/): phân biệt state guarantee với end-to-end guarantee và vai trò của sink.
- [Apache Flink 2.3 checkpointing under backpressure](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/ops/state/checkpointing_under_backpressure/): alignment, backpressure và unaligned checkpoints.
- [Apache Spark Structured Streaming performance tips, Spark 4.3.0](https://spark.apache.org/docs/4.3.0/streaming/performance-tips.html): giới hạn và ngữ nghĩa của asynchronous progress tracking trong micro-batch.
- [Apache Spark Real-time Mode, Spark 4.3.0](https://spark.apache.org/docs/4.3.0/streaming/real-time-mode.html): phân biệt asynchronous progress tracking trong Real-time Mode với micro-batch, bao gồm giới hạn cho truy vấn có state.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.615–617, Figure 14-4 (R0612): partition-key ownership, local aggregate state, memory/disk trade-off, RocksDB example, compacted changelog và restore khi rebalance. Kafka Streams 4.4 Architecture/Running Streams Applications được đối chiếu.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.649–650: task failover tiếp tục từ input position, dựng lại local state từ changelog, restore lag ảnh hưởng độ mới; sách dùng compaction/segment sizing và standby replicas để rút ngắn phục hồi. Các con số tuning là khuyến nghị theo thời kỳ xuất bản.
- [Kafka Streams 4.4 Architecture](https://kafka.apache.org/44/streams/architecture/) và [configuration](https://kafka.apache.org/44/streams/developer-guide/config-streams/): standby state, failover, acceptable recovery lag và warmup; [Kafka 4.4 Topic Configs](https://kafka.apache.org/44/configuration/topic-configs/) đối chiếu min.compaction.lag.ms, segment.bytes và active-segment rolling. Đã kiểm tra 15/11/2026.

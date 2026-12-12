---
title: "Retry, poison message và dead-letter flow"
category: "Messaging"
tags: ["messaging", "retry", "dead-letter", "recovery", "ordering"]
description: "Phân loại lỗi, chọn cách retry có giới hạn, xử lý record độc và phục hồi từ dead-letter queue mà không âm thầm mất dữ liệu hoặc phá thứ tự nghiệp vụ."
updated: 2026-11-07
translationKey: "messaging/retries-poison-messages-and-dead-letter-flows"
draft: false
---

Một consumer đọc các thay đổi của đơn hàng theo thứ tự. Record ở offset 41 bị lỗi schema nên ứng dụng không đọc được; các record ở offset 42 và 43 vẫn hợp lệ. Nếu consumer cứ thử lại offset 41, cả partition có thể đứng yên. Nếu bỏ qua nó rồi đi tiếp, phần chiếu dữ liệu có thể thấy trạng thái đơn hàng ở version 43 mà chưa từng áp dụng version 41. Nếu gửi record lỗi sang một luồng khác, luồng chính chạy tiếp, nhưng thứ tự nghiệp vụ đã đổi.

Đây là bài toán của **retry** và **dead-letter flow**: khi nào thử lại cùng một thao tác, khi nào dừng, và làm sao chuyển một record không xử lý được tới nơi có người chịu trách nhiệm sửa. Mỗi lựa chọn thay đổi vị trí xử lý, thời gian chờ và khả năng quan sát dữ liệu. Ta sẽ theo một partition cụ thể để thấy rõ các đánh đổi đó.

## 1. Retry chỉ có ích khi lần thử tiếp theo có cơ hội khác

Retry nghĩa là thực hiện lại một thao tác sau khi lần trước thất bại hoặc chưa cho biết kết quả. Ví dụ, database tạm thời quá tải có thể chấp nhận cùng thao tác sau vài giây. Nhưng một record có trường bắt buộc sai kiểu sẽ vẫn sai nếu gửi lại cùng byte và cùng code.

Trước khi retry, hãy hỏi hai điều: **lỗi có khả năng tự hết không**, và **lần thử trước đã tạo tác dụng nào chưa**? Câu hỏi đầu giúp phân loại lỗi; câu hỏi sau giúp tránh lặp tác dụng. Timeout không chứng minh thao tác chưa xảy ra. Database có thể đã commit nhưng response bị mất, nên retry một khoản ghi hoặc lời gọi thanh toán vẫn có thể tạo bản ghi thứ hai nếu thao tác không idempotent.

## 2. Phân loại lỗi theo nguyên nhân, không theo tên exception

Một ngoại lệ như `TimeoutException` mô tả điều client quan sát được, chưa chắc mô tả điều đã xảy ra ở server. Ta cần phân loại dựa trên boundary và bằng chứng có thể kiểm tra:

| Tình huống | Khả năng xử lý | Hướng ban đầu |
| --- | --- | --- |
| Database tạm không nhận kết nối | Có thể tự hết | Retry có giới hạn, có thời gian chờ |
| API trả `429` và thời điểm thử lại | Có thể hết khi giảm tốc độ | Tôn trọng thời gian chờ nếu hợp đồng cung cấp |
| Payload không giải mã được với schema đang dùng | Gửi lại nguyên payload thường không đổi kết quả | Cách ly để sửa schema, converter hoặc dữ liệu |
| Quy tắc nghiệp vụ từ chối một đơn | Không phải lỗi hạ tầng | Phát kết quả nghiệp vụ phù hợp, không retry vô hạn |
| Timeout sau một lệnh ghi | Kết quả có thể chưa biết | Tra trạng thái hoặc retry bằng khóa idempotency |

“Transient” và “permanent” là giả thuyết vận hành, không phải nhãn bất biến gắn lên exception. Database quá tải có thể hồi phục, nhưng nếu retry làm tải tăng thêm thì lỗi sẽ kéo dài. Một lỗi schema thường không tự mất, nhưng deployment sửa converter có thể làm record đó xử lý được. Ghi lại nguyên nhân quan sát được và cách phân loại để lần sau có thể điều chỉnh.

## 3. Thử lại một record khác với nhận record lại sau crash

Trong consumer, “retry” có thể chỉ hai việc khác nhau. Một là ứng dụng gọi lại thao tác xử lý ngay khi còn giữ record trong bộ nhớ. Hai là broker giao lại record vì offset chưa được commit hoặc consumer khởi động lại. Cả hai có thể lặp side effect, nhưng nơi giữ trạng thái và thời gian chờ khác nhau.

Nếu ứng dụng đã ghi database rồi mới crash trước khi commit offset, lần chạy sau có thể nhận lại record. Nếu ghi offset trước rồi crash trước khi ghi database, record có thể bị bỏ qua. Bài [Giao nhận, thứ tự và hoàn tất xử lý message](/vi/notes/messaging/message-delivery-ordering-and-processing/) phân tích ranh giới giữa side effect và checkpoint. Retry policy ở đây cần phối hợp với ranh giới đó: không để một “retry thành công” trong log che mất việc record đã hoặc chưa tạo tác dụng nghiệp vụ.

## 4. Đặt giới hạn và thời gian chờ cho retry

Một vòng lặp thử lại không giới hạn có thể giữ worker mãi, chặn partition và tạo tải lớn hơn lên dependency đang hỏng. Retry cần có ngân sách: số lần thử hoặc khoảng thời gian tối đa, thời gian chờ giữa lần thử, và hành động sau khi hết ngân sách.

Nếu nhiều consumer cùng retry theo chu kỳ cố định, chúng có thể đồng loạt gọi dependency ngay sau mỗi lần nó vừa hồi phục. **Backoff** làm khoảng chờ tăng dần; **jitter** thêm độ lệch ngẫu nhiên để các worker không cùng thức dậy một lúc. Đây là lựa chọn thiết kế, không có một công thức phù hợp mọi hệ. Giới hạn phải tính đến deadline nghiệp vụ: một đơn chờ ba phút có thể chấp nhận được, nhưng một quyết định tồn kho trong luồng đồng bộ có thể cần phản hồi sớm hơn.

Phải nói rõ giới hạn thuộc một record, một request, một process hay toàn bộ thời gian xử lý. Nếu mỗi lần restart lại đặt bộ đếm về không, “tối đa năm lần” có thể biến thành thử vô hạn qua nhiều lần restart. Với retry topic, cần mang theo attempt hoặc thời điểm hết hạn trong metadata nếu hệ thống cần giới hạn xuyên qua nhiều lần giao.

## 5. Nhận diện poison message

**Poison message** là record liên tục làm một consumer hoặc một bước xử lý thất bại, thường vì nội dung, schema hay một điều kiện xác định mà lần gửi lại giống hệt không sửa được. “Độc” là đặc tính theo consumer và phiên bản code: record có thể lỗi với converter hiện tại nhưng chạy được sau khi sửa converter.

Một record lặp lại nhiều lần, cùng offset hoặc cùng event ID, cùng loại lỗi và cùng stack location là tín hiệu cần điều tra. Không nên kết luận chỉ từ số lần thử: một lỗi transient dài cũng có thể tích lũy nhiều lần. Hãy lưu loại lỗi, attempt, thời gian đầu/cuối, consumer version và nguồn record; đừng ghi payload nhạy cảm vào log mặc định.

## 6. Chọn nơi đặt lần thử tiếp theo

Có ba đường đi cơ bản. Mỗi đường giữ một loại thứ tự khác nhau:

1. **Retry ngay tại consumer:** giữ record hiện tại và đợi dependency hoặc worker sẵn sàng.
2. **Đưa sang retry topic:** ghi record vào một topic chờ xử lý lại sau đó; consumer chính có thể tiếp tục đọc.
3. **Cách ly vào dead-letter queue/topic (DLQ):** chuyển record đã hết retry hoặc không thể xử lý tự động sang hàng đợi cần quan sát, sửa và quyết định phục hồi.

Đây là các pattern ứng dụng. Kafka không tự biết mọi consumer nên phân loại exception nào, retry bao nhiêu lần, hay record nào được phép bỏ qua. Kafka Connect có error reporting và DLQ cho một phạm vi riêng; phần cuối bài sẽ phân biệt rõ.

## 7. Retry tại chỗ giữ luồng đơn giản nhưng có thể chặn partition

Giả sử partition `orders-3` có offset 41, 42, 43. Consumer xử lý offset 41 và database tạm từ chối kết nối. Nếu consumer đợi rồi thử lại 41, nó chưa xử lý 42 và 43. Cách này giữ thứ tự trong partition vì record mới không vượt qua record cũ.

Đổi lại, mọi record sau 41 đều chờ dù một số record không phụ thuộc vào đơn hàng đó. Nếu lỗi hạ tầng kéo dài, lag và tuổi record cũ nhất tăng. Consumer cũng phải quản lý poll, timeout và rebalance để không bị xem là mất khả năng tiến triển. Retry tại chỗ hợp với lỗi ngắn, khi việc giữ thứ tự quan trọng và thời gian chờ có giới hạn.

## 8. Retry topic tạo đường chờ riêng, nhưng thay đổi thứ tự quan sát

Nếu consumer gửi offset 41 sang `orders-retry` rồi commit tiến độ qua 41, partition chính có thể tiếp tục với 42 và 43. Điều đó tăng khả năng tiến triển, nhưng record 41 không còn được xử lý trước trong cùng luồng. Khi consumer retry topic lấy lại 41 sau đó, hệ thống có thể đã áp dụng trạng thái mới hơn.

Một topic retry có thể dùng thời gian chờ hoặc nhiều mức chờ, nhưng việc đọc record từ đó không tự khôi phục thứ tự ban đầu. Cần correlation metadata như topic/partition/offset gốc, key, event ID, entity version, số attempt và thời hạn xử lý. Giữ cùng key trong topic retry cũng không tạo một thứ tự chung giữa topic gốc và topic retry; mỗi partition log có vị trí riêng.

Nếu nghiệp vụ đòi mọi event của một entity phải đi lần lượt, các lựa chọn gồm chặn partition gốc, tạm dừng riêng key, hoặc để projection kiểm tra version và giữ record sau cho tới khi gap được lấp. Chọn cách nào phải dựa vào mức cô lập và song song cần có; một retry topic chung thường làm thứ tự khó suy luận hơn.

## 9. Theo dõi một record sai schema qua ba offset

Giả sử partition `orders-3` có các record sau. Mỗi event mang version do dịch vụ đơn hàng cấp; các thay đổi là delta, nên phải áp dụng đủ bước theo thứ tự.

| Offset | Event | Kết quả xử lý ban đầu |
| ---: | --- | --- |
| 40 | `OrderCreated`, version 40 | Đã áp dụng |
| 41 | `AddressChanged`, version 41, schema không hợp lệ | Consumer lỗi khi giải mã |
| 42 | `OrderPaid`, version 42 | Chưa được đọc nếu consumer dừng tại 41 |
| 43 | `OrderShipped`, version 43 | Chưa được đọc nếu consumer dừng tại 41 |

Với retry tại chỗ, offset 42 và 43 đợi; thứ tự còn nguyên nhưng partition không tiến cho tới khi xử lý được 41 hoặc có người quyết định cách khác. Nếu 41 được chuyển sang retry topic và offset chính được commit, consumer có thể áp dụng 42 và 43. Nếu sau đó phát lại 41 như delta, projection đã ở version 43; áp dụng nó muộn có thể làm địa chỉ cũ ghi đè địa chỉ mới hoặc tạo trạng thái không hợp lệ.

Vì payload là delta, cách an toàn thường là giữ các bước phụ thuộc cho tới khi 41 được sửa và áp dụng đúng thứ tự, hoặc dựng lại projection từ nguồn có thẩm quyền. Chỉ bỏ qua 41 nếu hợp đồng domain chứng minh phần còn lại không cần tác dụng của nó. Offset cao hơn tự nó không chứng minh event cũ đã được bao hàm.

## 10. DLQ là hàng đợi xử lý, không phải thùng rác

DLQ giúp tách luồng chính khỏi record cần người hoặc một phiên bản code khác xử lý. Nhưng chuyển record sang DLQ chỉ đổi trạng thái vận hành: record chưa tạo ra tác dụng nghiệp vụ ban đầu. Dashboard “consumer lag thấp” cũng không chứng minh mọi đơn đã được cập nhật nếu record lỗi đang nằm ở DLQ.

Chương 5 của *Building Event-Driven Microservices* minh họa đúng ranh giới này bằng một nhánh đưa event lỗi xử lý sang dead-letter stream thay vì loại bỏ âm thầm. Sơ đồ topology chỉ cho biết event được định tuyến tới đâu; nó chưa nói ai theo dõi nhánh đó, cách sửa dữ liệu hay lúc nào replay an toàn.

Một DLQ dùng được cần có chủ sở hữu, cảnh báo khi xuất hiện record, cách xem lý do, retention đủ để điều tra, quy trình sửa và quyết định cuối cùng: replay, chuyển thành event đã hiệu chỉnh, bỏ theo quyết định có ghi nhận, hay yêu cầu nguồn phát lại. Không có người nhận cảnh báo hoặc không có replay path, DLQ chỉ trì hoãn việc mất dữ liệu.

## 11. Lưu đủ bằng chứng để sửa và phát lại

Khi đưa record sang DLQ, giữ những trường cần thiết để tái tạo bối cảnh:

- payload, key và headers gốc nếu chính sách dữ liệu cho phép;
- topic, partition, offset và timestamp gốc;
- event ID, entity ID và version/sequence nếu có;
- consumer hoặc connector, phiên bản xử lý và bước gây lỗi;
- loại lỗi, thông tin đã làm sạch, attempt count và mốc thời gian;
- trạng thái replay để tránh cùng một record bị phát lại lặp ngoài ý muốn.

Không phải lúc nào cũng an toàn khi chép nguyên payload vào log hoặc một topic dùng quyền rộng hơn. Dữ liệu cá nhân, thông tin xác thực và bí mật cần redaction, mã hóa, phân quyền và retention phù hợp. Bản ghi chẩn đoán phải đủ tìm nguồn lỗi nhưng không được vô tình mở rộng người có thể đọc dữ liệu.

## 12. Phục hồi cần sửa nguyên nhân và chọn điểm replay

Trước khi replay, cần xác định lỗi nằm ở record hay ở code/dependency; nếu nguyên nhân còn đó, replay chỉ tạo thêm một vòng lỗi. Sau khi sửa, thử một record đại diện, xác nhận output và side effect, rồi mới replay phần còn lại có giới hạn.

Gửi record trở lại topic gốc tạo offset mới ở cuối log; nó không quay lại vị trí gốc. Các event mới hơn có thể đã được áp dụng. Vì vậy, replay phải có quy tắc thứ tự: dựng lại projection từ snapshot/checkpoint phù hợp, đưa record vào một luồng recovery có version check, hoặc tạm chặn entity liên quan tới khi bắt kịp. Nếu side effect có thể lặp, dùng event ID hoặc idempotency key ổn định; việc “đã replay” không làm thao tác trở nên idempotent.

Ghi lại nguồn và kết quả replay, số record thành công/thất bại, cùng checkpoint của lần chạy. Không xóa bản DLQ ngay sau khi publish lại; giữ dấu vết đủ lâu để đối chiếu và tránh mất bằng chứng nếu bước replay cũng lỗi.

## 13. Ghi vào DLQ cũng là một lần ghi cần được xác nhận

Khi consumer đọc record gốc, ghi nó vào DLQ rồi commit offset nguồn, có hai lần ghi cần phối hợp. Nếu offset được commit trước mà ghi DLQ thất bại, record biến mất khỏi luồng chính nhưng không có bản cách ly. Nếu ghi DLQ thành công rồi crash trước commit offset, record có thể được đưa vào DLQ lần nữa khi đọc lại.

Vì vậy, ghi DLQ cần có một định danh nguồn ổn định để nhận diện bản lặp, và offset chỉ được tiến khi record đã được lưu an toàn theo hợp đồng của hệ thống. Với luồng consume–produce nằm trong Kafka, Kafka transaction có thể phối hợp record đầu ra với offset đầu vào trong phạm vi transaction Kafka được hỗ trợ; điều đó không tự bao trùm database hoặc API bên ngoài. Bài [Transaction Kafka và ranh giới exactly-once](/vi/notes/messaging/kafka-transactions-and-exactly-once-boundaries/) giải thích ranh giới ấy.

## 14. Kafka Connect có error reporting trong một phạm vi cụ thể

Trong Kafka Connect 4.4, cấu hình error reporting áp dụng cho lỗi ở converter, Single Message Transform và sink connector. Mặc định là fail-fast: retry timeout bằng 0, tolerance là `none`, log tắt và không chỉ định DLQ. Nếu muốn toleration và ghi DLQ, phải cấu hình chủ đích; `errors.tolerance=all` cho phép bỏ qua record lỗi trong connector flow, vì vậy cần cân nhắc tác dụng của việc bỏ qua đối với hệ đích.

Ví dụ tối giản sau trích các thiết lập cần hiểu, không phải cấu hình production hoàn chỉnh:

```properties
errors.retry.timeout=600000
errors.retry.delay.max.ms=30000
errors.tolerance=all
errors.log.enable=true
errors.log.include.messages=false
errors.deadletterqueue.topic.name=orders-sink-errors
errors.deadletterqueue.context.headers.enable=true
```

`errors.retry.timeout` giới hạn khoảng thời gian Connect thử lại thao tác lỗi; `errors.retry.delay.max.ms` đặt mức tối đa giữa các lần thử và tài liệu Kafka 4.4 nói delay có jitter sau khi đạt mức này. `errors.deadletterqueue.topic.name` chỉ định DLQ cho record gặp lỗi trong sink connector, transform hoặc converter; nó không biến mọi consumer ứng dụng thành consumer có retry/DLQ tự động. Tắt log payload tránh vô tình ghi key/value/headers nhạy cảm vào log. Tên và hành vi cấu hình phụ thuộc phiên bản; tra tài liệu đúng bản Connect đang chạy.

## 15. Quan sát cả luồng chính lẫn luồng lỗi

Tối thiểu cần theo dõi số lần retry, tỷ lệ record vào DLQ theo loại lỗi và connector/consumer, tuổi record cũ nhất trong DLQ, consumer lag theo partition, thời gian từ phát sinh lỗi tới sửa/replay, tỷ lệ replay thành công và số record bị replay lặp. Một tỷ lệ DLQ bằng không cũng có thể là dấu hiệu lỗi bị nuốt nếu hệ thống không ghi nhận thất bại ở nơi khác.

Đặt ngưỡng theo ảnh hưởng nghiệp vụ. Một record lỗi trong luồng audit tài chính có thể cần cảnh báo ngay; một record telemetry có thể được phép bỏ qua theo chính sách đã thống nhất. Cần có người nhận, thời gian phản hồi và runbook đi cùng metric, nếu không đội ngũ chỉ biết có số liệu mà không biết việc tiếp theo là gì.

## 16. Chọn cách xử lý theo invariant và chi phí chờ

| Điều kiện | Cách thường phù hợp | Rủi ro phải chấp nhận |
| --- | --- | --- |
| Lỗi ngắn, thao tác retry được, thứ tự quan trọng | Retry tại chỗ có giới hạn | Partition bị chặn trong khoảng chờ |
| Lỗi có thể hồi phục nhưng chờ lâu, record sau độc lập | Retry topic theo lịch | Record sau có thể vượt trước; cần quản lý attempt và thứ tự |
| Dữ liệu cần sửa hoặc lỗi lặp không tự hết | DLQ/quarantine có owner | Công việc nghiệp vụ chưa hoàn tất cho tới khi xử lý DLQ |
| Record là delta phụ thuộc version trước | Giữ chờ, repair hoặc replay theo thứ tự | Giảm tiến độ ở entity/partition liên quan |
| Tác dụng bên ngoài có thể đã xảy ra trước timeout | Tra kết quả hoặc retry idempotent | Cần định danh và giao thức phối hợp với hệ nhận |

Đừng chọn DLQ chỉ để dashboard lag đẹp hơn. Hãy nêu rõ: record nào được phép vượt trước, có thể trễ bao lâu, làm sao biết record đã tạo tác dụng hay chưa, ai sửa lỗi, và nguồn có cho phép replay hay không.

## 17. Đổi một điều kiện, kết quả xử lý cũng đổi

Trở lại `AddressChanged v41`. Nếu lỗi do payload dùng trường `postal_code` mà converter cũ không hiểu, retry nguyên record không tạo schema mới; cần sửa converter hoặc chuẩn hóa record rồi replay. Vì đây là delta, giữ các version 42 và 43 chờ là lựa chọn bảo toàn thứ tự.

Đổi điều kiện: giả sử `v43` là **snapshot hoàn chỉnh** của đơn hàng, được nguồn xác nhận chứa trạng thái cuối cùng sau mọi cập nhật tới version 43. Projection có thể áp dụng snapshot 43 rồi bỏ qua snapshot cũ hơn, tùy hợp đồng; không cần chờ delta v41 để biết toàn bộ trạng thái. Nhưng nếu event 41 còn mang một tác dụng độc lập ngoài snapshot — chẳng hạn gửi thông báo bắt buộc — thì snapshot không thay thế nghĩa vụ đó. Cùng một version sequence không đủ quyết định; semantics của payload và side effect mới quyết định cách lấp gap.

## 18. Tự kiểm tra: có thể đưa record retry về cuối topic không?

Partition có `OrderAddressChanged v41`, `OrderPaid v42` và `OrderShipped v43`. Consumer không giải mã được v41 nên đưa nó vào retry topic, commit offset chính rồi xử lý v42, v43. Sau khi sửa converter, đội vận hành publish lại v41 vào cuối topic gốc. Điều gì có thể sai, và cần điều kiện nào để replay an toàn?

**Lời giải:** Record v41 được append với offset mới sau các record khác; consumer không tự quay lại vị trí cũ. Nếu projection đã áp dụng 42 và 43, delta 41 tới sau có thể ghi đè hoặc tạo trạng thái sai. Replay an toàn khi luồng recovery biết version/entity gốc, có cách kiểm tra gap và áp dụng đúng thứ tự, hoặc payload là snapshot đầy đủ có semantics cho phép bỏ snapshot cũ. Cũng cần chống lặp side effect bằng event ID/idempotency key, theo dõi kết quả replay và giữ bản DLQ để đối chiếu. Chỉ publish lại thành công không chứng minh dữ liệu đã đúng.

## Tóm lại: retry, chặn hay cách ly đều là quyết định về tiến độ

Retry phù hợp khi lần thử sau có cơ hội thành công, có giới hạn và biết cách xử lý kết quả chưa rõ. Retry tại chỗ giữ thứ tự trong partition nhưng chặn record phía sau; retry topic giúp luồng chính chạy tiếp nhưng tạo thứ tự xử lý mới; DLQ cách ly lỗi để sửa nhưng chưa hoàn tất tác dụng nghiệp vụ. Muốn phục hồi đúng, hãy lưu đủ nguồn gốc, có owner và runbook, chọn điểm replay theo version/payload semantics, rồi xác nhận output và side effect.

## Nguồn đọc và phạm vi

- *Building Event-Driven Microservices*, chương 5, “Event-Driven Processing Basics”, PDF tr. 97–106. Phần branching and merging ở PDF tr. 99 minh họa việc đưa record lỗi sang dead-letter stream thay vì loại bỏ âm thầm. Chương này không trình bày toàn bộ retry topic, backoff hoặc quy trình DLQ ở trên; các mục đó là tổng hợp thiết kế bổ sung, được ghi rõ theo phạm vi.
- [Apache Kafka 4.4: Kafka Connect User Guide — Error Reporting](https://kafka.apache.org/44/kafka-connect/user-guide/): phạm vi lỗi Connect, mặc định fail-fast và ví dụ retry/log/DLQ.
- [Apache Kafka 4.4: Kafka Connect Configs](https://kafka.apache.org/44/configuration/kafka-connect-configs/): ý nghĩa cấu hình retry timeout, maximum delay, tolerance, logging và DLQ.
- [Giao nhận, thứ tự và hoàn tất xử lý message](/vi/notes/messaging/message-delivery-ordering-and-processing/): delivery, side effect, offset và checkpoint.
- [Transaction Kafka và ranh giới exactly-once](/vi/notes/messaging/kafka-transactions-and-exactly-once-boundaries/): ranh giới Kafka transaction giữa record đầu ra và offset đầu vào.

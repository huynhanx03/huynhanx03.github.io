---
title: "Record lỗi, duplicate, dữ liệu muộn và filtering"
category: "Messaging"
tags: ["messaging", "data-quality", "dead-letter", "deduplication", "late-data"]
description: "Theo một bản ghi từ lúc phát sinh lỗi đến khi được cách ly, sửa, phát lại hoặc loại bỏ; hiểu giới hạn của dedup, watermark, backfill, bộ đếm filter và checkpoint."
updated: 2026-11-04
translationKey: "messaging/data-errors-duplicates-late-records-and-filtering"
draft: false
---

Một pipeline nhận file sự kiện mỗi ngày. Có bản ghi sai định dạng, có sự kiện bị gửi lại sau khi mạng chập chờn, có dữ liệu đến muộn sau khi báo cáo đã chốt, và có một điều kiện lọc vừa được sửa nhưng vô tình loại gần hết dữ liệu hợp lệ. Nếu ta chỉ chọn giữa “dừng cả pipeline” và “bỏ qua mọi lỗi”, cả hai cách đều có thể gây hại: một cách làm dữ liệu mới ngừng chảy, cách kia làm số liệu trông có vẻ bình thường nhưng thiếu dữ liệu.

Chương này đi theo bốn câu hỏi khác nhau: record nào không thể xử lý, hai record có phải cùng một lần phát sinh không, record đến muộn nên đi đâu, và điều kiện nào đã loại nó. Cuối cùng, ta nối những quyết định ấy với checkpoint và recovery. Các pattern không thay thế nhau: dead-letter giữ lại lỗi; dedup giới hạn xử lý lặp; late-data policy quản lý thời gian nghiệp vụ; filter counters giúp nhìn thấy quyết định lọc; checkpoint ghi nhận tiến độ.

Nếu cần xem cơ chế watermark và xử lý event time sâu hơn, đọc [Event time, processing time và watermark](/vi/notes/messaging/event-time-processing-time-and-watermarks/). Phần phục hồi state, changelog và checkpoint được giải thích trong [State store, checkpoint và khôi phục pipeline](/vi/notes/messaging/state-stores-checkpoints-and-recovery/); ranh giới giữa retry, transaction và exactly-once nằm ở [Correctness của pipeline và exactly-once](/vi/notes/messaging/stream-delivery-correctness-and-exactly-once/).

## 1. Một record có thể sai theo nhiều cách

“Lỗi dữ liệu” không phải một loại sự cố duy nhất. Một payload có thể không đọc được vì JSON hỏng; một field có thể có kiểu khác schema; một giá trị có thể parse được nhưng vi phạm nghiệp vụ; một sự kiện có thể hợp lệ nhưng đến sau khi cửa sổ đã đóng; hai lần gửi có thể tạo bản sao; hoặc một filter đúng cú pháp nhưng sai ý nghĩa có thể loại nhầm dữ liệu tốt.

Ta cần phân biệt ba lớp:

| Lớp | Ví dụ | Câu hỏi cần trả lời |
| --- | --- | --- |
| Lỗi kỹ thuật | Database tạm mất kết nối, worker hết bộ nhớ | Có thể retry an toàn không? |
| Record không hợp lệ | Thiếu event ID, số tiền không parse được | Có thể cách ly record và tiếp tục không? |
| Sai nghĩa hoặc sai quy tắc | Filter loại nhầm đơn hàng, record muộn làm thay đổi ngày cũ | Ai quyết định dữ liệu đúng và sửa downstream thế nào? |

Nếu gom cả ba vào một “error handler”, ta có thể retry vô hạn một poison record, bỏ qua lỗi hạ tầng nghiêm trọng, hoặc biến một sai lệch nghiệp vụ thành cảnh báo không ai xử lý.

## 2. Lỗi tạm thời khác poison record

Lỗi tạm thời thường có khả năng tự hết: timeout ngắn, kết nối bị reset, hoặc dịch vụ đích đang quá tải. Retry có giới hạn và backoff có thể giúp, miễn là thao tác retry không tạo side effect lặp.

Lỗi không tạm thời sẽ không tự biến mất nếu gửi lại cùng đầu vào. Ví dụ: JSON thiếu dấu ngoặc, ngày tháng không hợp lệ, hoặc field “amount” chứa chữ trong khi pipeline yêu cầu decimal. Đây thường được gọi là poison record. Retry liên tục chỉ làm pipeline dừng mãi tại cùng record hoặc làm các record sau bị tắc.

Trước khi chọn hành vi, hãy hỏi: lỗi nằm ở hạ tầng hay nội dung; có thể sửa bằng retry hay cần sửa dữ liệu/code; retry có thể lặp side effect không; và hệ thống còn giữ đầu vào để thử lại sau này không?

## 3. Fail-fast và tiếp tục xử lý đều có cái giá

Fail-fast dừng pipeline tại lỗi đầu tiên. Cách này giữ một thuộc tính dễ hiểu: downstream không nhận thêm dữ liệu sau vị trí mà pipeline chưa thể xử lý. Nhưng với job dài hạn, một record xấu có thể làm cả luồng ngừng chạy, khiến backlog tăng và làm sự cố nhỏ thành sự cố vận hành lớn.

Tiếp tục xử lý record tốt giúp luồng không bị chặn bởi một vài đầu vào hỏng. Đổi lại, downstream có thể nhìn thấy trạng thái chưa đầy đủ. Nếu record bị loại là một giao dịch tài chính hoặc một thay đổi quan trọng, “pipeline vẫn xanh” không đồng nghĩa kết quả đúng.

Vì vậy, chọn chế độ theo hợp đồng dữ liệu. Có thể tiếp tục với record cách ly, nhưng cần theo dõi số lượng và tỷ lệ; có thể dừng nếu lỗi vượt ngưỡng; và phải nói rõ báo cáo nào là tạm thời cho đến khi lỗi được xử lý.

## 4. Dead-Letter giữ record không xử lý được ngoài luồng chính

Dead-Letter pattern bắt đầu tại các điểm có thể thất bại: parse, validate, map field, gọi dịch vụ hoặc ghi đích. Khi một record không thể đi tiếp, pipeline gắn thông tin lỗi rồi ghi nó sang một nơi riêng thay vì mất dấu.

Ví dụ trong sách nối một Kafka topic vào object storage. Một poison record làm job dừng; suốt ba ngày, người vận hành khởi động lại job và chỉnh offset trong checkpoint để vượt qua record đó. Cách ấy giúp tiến trình chạy tiếp nhưng có thể loại record khỏi kết quả mà không còn dấu vết để điều tra. Dead-Letter tách hai việc: record hợp lệ tiếp tục tới đích, còn record lỗi được giữ lại để sửa và xử lý lại.

Một dead-letter record hữu ích thường giữ:

- Payload gốc hoặc một bản đã được bảo vệ phù hợp.
- Mã lỗi và bước xử lý phát sinh lỗi.
- Thời điểm nhận, thời điểm phát sinh nếu có, và vị trí nguồn.
- Tên/version pipeline hoặc schema để tái hiện cách xử lý.
- ID record/event để nối lại với luồng chính.
- Metadata về số lần thử và trạng thái replay.

Sách gọi việc gắn ngữ cảnh lỗi cạnh payload là **Metadata Decorator**: giữ record để điều tra rồi bổ sung nơi phát sinh lỗi và lý do bị từ chối. Hãy giữ nguyên dữ liệu gốc cần thiết, nhưng lọc hoặc che trường nhạy cảm trước khi lưu.

Có thể lưu record ở broker hoặc object storage, tùy throughput, retention, chi phí và khả năng truy cập. Mỗi record lỗi tạo thêm một lần ghi, nên DLQ cũng tăng tải I/O và chi phí lưu trữ; cần tính phần tải này khi chọn đích. Nơi lưu lỗi cũng cần độ bền và giám sát. Nếu dead-letter store hỏng cùng lúc với pipeline chính, lỗi sẽ mất đúng vào lúc ta cần giữ nó nhất.

## 5. Cách tách record lỗi phụ thuộc nơi lỗi xuất hiện

Trong code imperative, ta có thể bao quanh bước parse hoặc transform bằng nhánh xử lý lỗi. Trong framework dữ liệu, side output có thể đưa record lỗi sang sink riêng. Trong SQL hoặc API khai báo, hàm “safe” đôi khi biến lỗi thành NULL thay vì ném exception; khi đó ta cần kiểm tra kết quả, chứ không thể chỉ bắt exception.

Điểm quan trọng là bắt lỗi tại đúng ranh giới. Nếu chỉ kiểm tra sau khi đã ghi một phần dữ liệu, ta có thể cách ly một record nhưng vẫn để lại side effect nửa chừng. Nếu bắt mọi exception ở tầng cao nhất rồi tiếp tục, ta có thể nuốt luôn lỗi lập trình như sai invariant hoặc bug nghiêm trọng.

Ví dụ trong sách dùng side output của Apache Flink: hàm map bắt lỗi của từng record, đưa record lỗi sang output riêng rồi ghi output đó vào Kafka topic riêng; record tốt đi tới sink chính. Với SQL trên Spark và Delta Lake, phép `CONCAT` có thể trả NULL khi một đầu vào bị thiếu thay vì ném exception. Query tạo cờ validation, giữ kết quả trung gian bằng `persist()` để không chạy phép biến đổi hai lần, rồi ghi nhánh hợp lệ và không hợp lệ ra hai đích. Cách tự dựng logic kiểu try-catch trong SQL khá dài và khó bảo trì; đây là ví dụ minh họa cho hai kiểu API, không phải cấu hình dùng chung cho mọi phiên bản.

Thông tin lỗi phải đủ để điều tra nhưng không làm lộ bí mật. Không ghi access token, mật khẩu hoặc toàn bộ dữ liệu nhạy cảm vào log hay DLQ chỉ vì đó là cách tiện nhất.

## 6. Dead-letter cần monitoring và một đường xử lý lại

Lưu record lỗi mới chỉ hoàn tất nửa đầu. Hệ thống cần cảnh báo khi DLQ bắt đầu tăng, đo tỷ lệ record lỗi theo nguồn/schema/version, và chỉ rõ ai sở hữu bước phân loại. Một số lỗi lẻ tẻ có thể là dữ liệu bẩn thường gặp; tỷ lệ tăng đột ngột có thể cho thấy producer đổi schema hoặc bản deploy mới làm sai parser.

Quy trình replay nên đi qua bước sửa nguyên nhân: cập nhật dữ liệu, parser hoặc mapping; xác thực record đã sửa; rồi gửi qua một job replay có giới hạn. Đừng ghi thẳng DLQ vào sink chính nếu chưa giữ ID và chưa biết thao tác có idempotent hay không. Cần theo dõi trạng thái “đã nhận vào DLQ”, “đã sửa”, “đã replay”, “đã xác nhận ở đích” riêng biệt.

Để downstream nhận ra một record được phát lại, có thể thêm cờ như `was_dead_lettered`, hoặc lưu metadata đầy đủ hơn gồm tên job, version và thời gian replay. Consumer có thể lọc riêng các record ấy hoặc theo dõi nguồn gốc của chúng; chỉ lọc ra không tự sửa những aggregate đã tính trước đó.

Nếu nghiệp vụ chấp nhận mất phần dữ liệu lỗi, có thể không replay. Khi đó phải ghi nhận rõ phần bị loại, vì “không replay” là một quyết định về completeness chứ không phải trạng thái thành công mặc định.

## 7. Batch và streaming nhìn tập dữ liệu theo cách khác nhau

Stream xử lý từng record trong luồng đang đến; record lỗi thường được ghi riêng khi phát hiện. Batch xử lý một tập dữ liệu nên có thể gom nhiều record lỗi rồi ghi cùng lúc, hoặc thất bại toàn batch nếu tính đúng đắn yêu cầu mọi dòng phải hợp lệ. Hình 3-1 minh họa cùng luồng ở cả hai kiểu: record tốt đi tới dataset chính, record lỗi rẽ sang kho Dead-Letter có giám sát, còn replay là một pipeline tùy chọn để đưa record đã sửa trở lại.

Cách nhìn này ảnh hưởng cả dedup. Batch có thể xác định phạm vi là file hoặc partition của lần chạy hiện tại, nên “đã gặp record này” có thể được tính trong tập đang xử lý. Stream là không giới hạn; hệ thống phải quyết định giữ dấu vết record đã thấy trong bao lâu.

Đừng gọi hai cách đó bằng cùng một cấu hình mà không nói rõ phạm vi. Một job batch chạy lại cả ngày có thể nhìn thấy toàn bộ record cùng ngày; một stream stateful chỉ giữ key trong cửa sổ hữu hạn.

## 8. DLQ không làm pipeline đúng tự động

Nếu job tiếp tục khi có record lỗi, dữ liệu mới vẫn có thể đi xuống consumer. Consumer ấy có thể tạo báo cáo, tổng hợp hoặc feature mà không biết một phần input đang bị giữ ngoài luồng. Khi replay record sau đó, output cũ có thể cần tính lại.

Do đó, cần chọn một trong các hợp đồng: downstream được dùng dữ liệu tạm thời và nhận thông báo backfill; downstream chỉ đọc partition sau khi marker báo đủ dữ liệu; hoặc pipeline dừng công bố partition khi tỷ lệ lỗi vượt ngưỡng. Cơ chế readiness và publication được nói kỹ trong [Đưa dữ liệu vào hệ thống: full load, incremental load và readiness](/vi/notes/messaging/data-ingestion-full-incremental-and-readiness/).

Một DLQ có nhiều record không chỉ là vấn đề của producer. Nó thay đổi mức đầy đủ của dataset và phải hiện diện trong SLA, dashboard và trao đổi với người dùng dữ liệu.

## 9. Replay có thể tạo hiệu ứng backfill dây chuyền

Replay có thể bổ sung record vào một partition mà downstream đã xử lý xong. Giả sử consumer A đã tổng hợp partition ngày 15 và consumer B đọc kết quả đó để cập nhật dashboard. Sau đó DLQ replay thêm một record thuộc ngày 15. Nếu consumer A cập nhật partition đúng cách, B vẫn có thể giữ kết quả cũ. Nếu B cũng cần consistency, nó phải biết partition ngày 15 đã đổi và chạy lại.

Hình 3-2 cho thấy một backfill ở pipeline đầu có thể kích hoạt backfill ở từng consumer phía sau, kể cả các nhánh phụ thuộc gián tiếp. Đây là “snowball backfill”: mỗi lớp cần tính lại phần phụ thuộc đã nhận dữ liệu cũ. Không replay là cách đơn giản nhất nhưng làm mất record đã dead-letter. Replay có thể làm dataset nguồn đầy đủ hơn, nhưng kết quả vẫn không nhất quán nếu consumer phía sau không chạy hoặc không thể backfill. Không có lựa chọn miễn phí.

Hãy lưu origin của record replay — chẳng hạn replay ID, thời gian, pipeline version — để downstream có thể nhận biết và quyết định lọc, merge hay tính lại.

## 10. Record đến muộn còn có thể phá thứ tự

Hãy hình dung cảm biến IoT gửi event mỗi phút, còn consumer kết thúc một session sau năm phút không có hoạt động. Nếu event bị cách ly suốt năm phút liên tiếp, consumer chỉ thấy khoảng lặng và có thể chốt session khi dữ liệu thực tế vẫn còn thiếu. Thứ tự cũng có thể đảo: nếu 10:00 và 10:02 được ghi trước còn 10:01 phải replay sau, sink quan sát 10:00, 10:02, 10:01. Với bảng “giá trị mới nhất”, event cũ có thể ghi đè trạng thái mới; với sessionization, session đã đóng có thể thiếu event.

Nếu dữ liệu có yêu cầu thứ tự, giữ event time, source position hoặc version; đừng giả định thứ tự replay chính là thứ tự nghiệp vụ. Sink có thể cần so sánh sequence/version trước khi cập nhật, hoặc consumer phải áp dụng correction theo khóa.

DLQ giải quyết việc giữ một record hỏng, không tự giải quyết thứ tự, completeness hay consistency của kết quả đã phát.

## 11. Lỗi ẩn trong hàm “safe” cũng cần được nhận diện

Một hàm SQL an toàn có thể không ném lỗi mà trả NULL. Nếu input có giá trị nhưng output thành NULL, đó có thể là lỗi xử lý cần cách ly. Muốn phân biệt, cần giữ input và output hoặc tạo cột trạng thái validation riêng. Hãy kiểm tra quy tắc của từng hàm: có hàm trả NULL vì input vốn đã NULL, nên NULL ở output tự nó chưa chứng minh record sai.

Ví dụ, phép nối chuỗi có thể trả NULL nếu một thành phần bị thiếu. Điều đó có thể mang nghĩa “tên chưa được cung cấp” hoặc “phép biến đổi thất bại”; chỉ ứng dụng mới biết hợp đồng nào đúng. Đừng suy ra lỗi chỉ vì output NULL nếu NULL là giá trị hợp lệ, và cũng đừng coi NULL là hợp lệ nếu nó che một conversion failure.

Các query dùng phép biến đổi an toàn thường phải biểu diễn logic kiểm tra rõ ràng hơn. Nếu việc phân loại trở nên khó đọc, tách bước validation và giữ kết quả trung gian để có thể giải thích vì sao mỗi record đi vào nhánh nào.

## 12. Duplicate là câu hỏi về danh tính, không chỉ payload giống nhau

Hai record giống byte chưa chắc là cùng một sự kiện; hai payload khác nhau chưa chắc là hai sự kiện khác nhau. Dedup cần thuộc tính định danh có ý nghĩa: event ID, source transaction ID, hoặc khóa nghiệp vụ kết hợp version/sequence. Chọn sai key có thể gộp hai sự kiện hợp lệ hoặc giữ lại một retry lặp.

Phân biệt entity key với event ID. Entity key như order_id trả lời “bản ghi trạng thái của đơn nào?”. Event ID trả lời “đây là lần thay đổi nào?”. Một đơn có thể có nhiều sự kiện; dedup theo order_id sẽ vô tình xóa các cập nhật hợp lệ.

Nếu producer retry cùng một lần phát sinh, nó nên gửi ID ổn định qua các lần thử. Nếu mỗi lần retry tạo ID mới, consumer không thể biết chắc hai record là một lần phát sinh hay hai.

## 13. Windowed Deduplicator giới hạn phạm vi tìm duplicate

Sách bắt đầu từ một thực tế vận hành: producer thường retry khi gặp lỗi tạm thời, nên cùng một sự kiện có thể được gửi nhiều lần. Deduplication giúp dữ liệu chỉ tính một occurrence trong phạm vi đã chọn; nó không đổi giao hàng at-least-once thành exactly-once. Trước khi chọn API, cần trả lời hai câu: **khóa nào cho biết hai dòng là cùng một occurrence**, và **từ thời điểm nào đến thời điểm nào ta còn nhớ khóa đã thấy**?

Trong batch, phạm vi thường là toàn bộ dataset của lần chạy hiện tại. Đây là một “cửa sổ toàn cục” ngầm định, không phải time window phải khai báo trong code. Nếu muốn so sánh với các batch cũ, pipeline phải giữ dữ liệu hoặc trạng thái ngoài dataset hiện tại; chi phí tính toán và thời gian tra cứu vì thế tăng lên.

`DISTINCT` loại các dòng giống nhau theo toàn bộ cột. API như Spark `dropDuplicates(subset)` cho phép chọn cột dùng để so sánh; nếu bỏ `subset`, ví dụ trong sách dùng toàn bộ schema. SQL có thể nhóm theo khóa bằng `ROW_NUMBER() OVER (PARTITION BY ...)` rồi giữ dòng có thứ tự 1. Nếu phải chọn phiên bản mới nhất, cần sắp theo version hoặc sequence có quy tắc rõ ràng; chỉ chọn một dòng trùng khóa mà không định nghĩa thứ tự có thể giữ nhầm phiên bản.

Với stream, đầu vào không có điểm kết thúc để hệ thống gom cả dataset rồi so sánh. Vì vậy, deduplicator nhớ các khóa đã thấy trong một khoảng hữu hạn bằng **state store**. Figure 3-3 mô tả một lượt xử lý như sau:

1. Tạo khóa dedup ổn định từ các thuộc tính đã chọn rồi hỏi state store khóa này đã xuất hiện chưa.
2. Nếu đã thấy, đánh dấu duplicate và không đưa dòng đó qua bước xử lý chính.
3. Nếu chưa thấy, cho dòng đi tiếp.
4. Lưu khóa đã xử lý để lần gửi lại tiếp theo trong phạm vi còn hiệu lực có thể bị nhận ra.

Ví dụ, `event_id=E42` đến hai lần trong phạm vi dedup đã cấu hình thì lần sau có thể bị loại. Khi trạng thái của khóa hết hạn, retry đến muộn hơn có thể được xem như lần đầu vì pipeline không còn bằng chứng về lần trước. Thời điểm bắt đầu và kết thúc phạm vi phụ thuộc engine cùng event-time/watermark policy; đừng mặc định mọi hệ thống đều đo window từ lúc nhận record.

Với Spark Structured Streaming, API `dropDuplicates` có thể giữ trạng thái giữa các trigger; nếu không có watermark thì trạng thái có thể cần giữ mọi khóa đã gặp. API `dropDuplicatesWithinWatermark` cho phép dedup theo khóa đã chọn trong giới hạn watermark, nhưng chỉ dùng cho streaming DataFrame có watermark. Ví dụ dưới đây minh họa API hiện hành từ Spark 3.5 trở lên:

```python
deduplicated = (
    events
    .withWatermark("event_time", "2 hours")
    .dropDuplicatesWithinWatermark(["event_id"])
)
```

**Phần cuối của ví dụ Spark trong sách ở trang 126:**

```python
.withWatermark("visit_time", "10 minutes")
.dropDuplicates(["visit_id", "visit_time"])
.drop("visit_time", "visit_id")
```

Ở đây, `visit_time` vừa là event time cho watermark vừa nằm trong khóa dedup cùng `visit_id`. Sau bước này, ví dụ bỏ hai cột khỏi output. Vì cả hai trường cùng tạo khóa so sánh, đừng âm thầm đổi chúng thành một khóa khác nếu ý nghĩa occurrence của dữ liệu không khớp. Giá trị `10 minutes` là cấu hình minh họa của sách, không phải mặc định hay cam kết chung cho mọi phiên bản Spark.

Ví dụ này dùng API của Structured Streaming thông thường; Spark 4.3.0 Real-time Mode hiện chưa hỗ trợ `dropDuplicatesWithinWatermark`.

Trong API này, Spark bảo đảm dedup khi khoảng cách event-time giữa lần xuất hiện sớm nhất và muộn nhất của duplicate nhỏ hơn delay threshold đã cấu hình; bản ghi đã quá watermark có thể bị loại. Vì vậy, watermark vừa giới hạn state cho pattern dedup này, vừa đặt ranh giới tiếp nhận dữ liệu muộn. Phần watermark và chính sách late data được giải thích đầy đủ ở [bài event-time và watermark](/vi/notes/messaging/event-time-processing-time-and-watermarks/); tài liệu Spark hiện hành được ghim theo phiên bản ở cuối bài.

Window ngắn tốn ít state hơn nhưng có thể bỏ sót retry đến trễ; window dài giữ được nhiều retry hơn nhưng tăng dung lượng, I/O và thời gian phục hồi. Chọn giới hạn từ độ trễ retry quan sát được, hợp đồng nghiệp vụ và ngân sách state; sau đó đo số duplicate đến ngoài giới hạn để biết cái giá thực tế.

## 14. Chọn record thắng cũng là một quyết định

Nếu cùng event ID xuất hiện hai lần nhưng payload khác, lấy record đến trước có thể che mất phiên bản sửa; lấy record đến sau có thể cho phép dữ liệu cũ ghi đè dữ liệu mới. Hãy định nghĩa rule: từ chối xung đột, chọn sequence cao nhất, chọn source version mới nhất, hay đưa cả hai vào điều tra.

Trong batch có thể sắp xếp theo source version hoặc ingestion time rồi lấy ứng viên theo quy tắc. Trong stream, nếu bản sau đến ngoài dedup window, cần cơ chế correction/idempotency thay vì kỳ vọng state dedup còn giữ mọi lịch sử.

Dedup không thể tự tạo ra event ID đáng tin cậy. Nếu input chỉ có entity key và timestamp độ phân giải thấp, hai cập nhật hợp lệ có thể trông như duplicate; cần thêm sequence hoặc khóa tổng hợp phù hợp với nguồn.

## 15. State store đổi dung lượng, latency và độ bền

State store phải trả lời nhanh câu “khóa này đã được thấy chưa?” và ghi lại khóa mới. Sách phân biệt ba cách đặt trạng thái; mỗi cách đổi tốc độ truy cập lấy độ bền và chi phí:

| Kiểu state store | Cách hoạt động | Lợi ích và giới hạn |
| --- | --- | --- |
| Local | Giữ state trong bộ nhớ của worker | Tra cứu nhanh nhất; nếu worker hỏng và không có đường khôi phục, lịch sử dedup có thể mất. |
| Local có lưu bền | Truy cập chủ yếu từ bộ nhớ, đồng thời ghi state sang nơi lưu từ xa | Giữ thao tác thường ngày nhanh và có nguồn để phục hồi. Ghi sau mỗi cập nhật tốn thời gian hơn; ghi thưa giảm overhead nhưng state phục hồi có thể cũ hơn. |
| Remote | Đọc và ghi state trực tiếp ở kho từ xa | Có thể giữ state độc lập với worker, nhưng mỗi lần tra cứu phải trả thêm độ trễ mạng và chi phí dịch vụ. |

Nhịp lưu state quyết định có bao nhiêu cập nhật mới nhất đã được bảo vệ khi job dừng đột ngột. Nếu output đã ghi nhưng state chưa được lưu bền, lần chạy lại có thể xử lý occurrence đó lần nữa; cách khôi phục cụ thể tùy framework và ranh giới commit. Vì vậy, state store không tự tạo ra exactly-once effect.

State cũng cần quy tắc hết hạn. Event time phù hợp khi timestamp của nguồn đáng tin và nghiệp vụ quan tâm lúc sự kiện xảy ra; processing time đơn giản hơn nhưng chỉ nói lúc pipeline nhận record. Watermark hoặc TTL giúp dọn khóa cũ, song một duplicate đến sau khi khóa bị dọn có thể được xử lý như mới. Đo kích thước state, tốc độ sinh khóa, lượng state bị dọn, restore time và duplicate đến muộn; throughput đơn thuần không cho thấy độ tin cậy của dedup.

## 16. Dedup không phải exactly-once delivery

Dedup giới hạn việc logic xử lý nhận một occurrence bao nhiêu lần; nó không bảo đảm thông điệp chỉ được giao một lần hay side effect chỉ xảy ra một lần. Sách lưu ý rằng runtime error có thể khiến job khởi động lại và đọc lại record đã xử lý, dù logic dedup đã tồn tại. Nếu output và state dedup không được commit cùng một giao dịch, lần chạy lại có thể lặp side effect hoặc không còn state để nhận ra lần xử lý trước.

Exactly-once processing, exactly-once delivery và exactly-once effect là ba cam kết khác nhau. Retry ở producer/consumer thường vẫn cần thiết để tự phục hồi lỗi tạm thời; đổi lại, downstream phải chịu được việc cùng occurrence xuất hiện lại. Cách thực tế là làm thao tác đích idempotent: cùng event ID được ghi nhiều lần vẫn tạo cùng trạng thái cuối. Với side effect không idempotent, cần transaction chung hoặc inbox/dedup bền vững ở đích.

## 17. Event time và processing time trả lời hai câu hỏi khác nhau

Event time cho biết khi nào sự việc xảy ra theo nguồn. Processing time cho biết khi nào pipeline xử lý nó. Một event xảy ra lúc 10:01 nhưng đến lúc 11:20 có processing time 11:20 và event time 10:01. Gọi nó là “trễ” cần so sánh với tiến độ event time, không phải chỉ nhìn timestamp nhận.

Một nguồn có thể gửi timestamp sai, đồng hồ lệch hoặc timestamp của lần sửa thay vì thời điểm sự kiện. Trước khi áp watermark, xác định ai ghi event time, timezone nào, độ chính xác ra sao và liệu producer có thể phát event cũ hợp lệ không.

Phần chi tiết về timestamp, partition progress, lateness và watermark nằm trong bài event-time đã liên kết ở đầu.

## 18. Late Data Detector cần một mốc tiến độ có giới hạn

Late Data Detector chọn event-time attribute, theo dõi tiến độ của partition, rồi trừ một khoảng allowed lateness để tạo watermark. Watermark biểu thị mốc mà hệ thống tạm tin rằng dữ liệu cũ hơn khó còn đến. Nó không chứng minh không bao giờ có event muộn; nó là quyết định vận hành về thời điểm đóng cửa sổ hoặc dọn state.

Thường có thể lấy MAX(event time đã thấy) trong từng partition để tiến độ partition không lùi. Tiến độ toàn pipeline sau đó có thể là MIN của các partition để theo partition chậm nhất, hoặc MAX để theo partition nhanh nhất. MIN giữ lại nhiều dữ liệu hơn nhưng có thể làm tăng buffering; MAX giảm buffering nhưng tăng rủi ro bỏ record ở nguồn chậm. Watermark thường là mốc tiến độ đã chọn trừ đi allowed lateness. Lựa chọn phù hợp phụ thuộc vào nguồn có thể idle, độ lệch event time và mức mất dữ liệu chấp nhận được.

Hai lỗi đối nghịch cần được để ý. MIN có thể kéo **candidate** watermark lùi khi late record được tích hợp lại; nếu nhầm candidate mới với output watermark đã phát, job có thể phải mở lại state cũ. Nếu candidate cứ mắc kẹt trong quá khứ, state cũng khó được dọn. MAX có thể quá nhanh: sách đưa ví dụ bốn trong năm nguồn chậm hơn nguồn còn lại 40 phút, nên dữ liệu của các nguồn chậm dễ bị xem là late. Không có một chiến lược gộp đúng cho mọi nguồn. Hãy đo lượng late event theo nguồn và duy trì một đường tích hợp lại khi độ lệch lớn; phần cơ chế watermark và các lựa chọn MIN/MAX được trình bày trong [bài event-time và watermark](/vi/notes/messaging/event-time-processing-time-and-watermarks/).

Khi phát hiện late event, có thể bỏ, phát side output, cách ly hoặc tích hợp lại. Hãy giữ riêng “late nhưng hợp lệ” với “record malformed”; đó là hai nguyên nhân và cách sửa khác nhau.

Phát hiện và capture là hai khả năng riêng. Phần sách này mô tả Spark có thể nhận ra rồi bỏ qua event quá muộn, còn Flink cho phép lấy event đó qua side output; đây là mô tả API ở thời điểm sách viết. Với Flink 2.3 DataStream windows, `allowedLateness` có thể giữ state sau lần firing đầu để nhận late firing, còn event vượt quá hạn có thể được chuyển sang side output. Cửa sổ chỉ được dọn state khi watermark đi qua cuối cửa sổ cộng khoảng lateness. Bài [event-time và watermark](/vi/notes/messaging/event-time-processing-time-and-watermarks/) giải thích riêng cách watermark tiến, cách gộp nhiều nguồn và những gì nó không bảo đảm.

## 19. Static Late Data Integrator dùng lookback cố định

Late Data Detector cho biết record nào đã tới muộn và có thể chuyển nó sang một nhánh riêng. Static Late Data Integrator trả lời câu hỏi tiếp theo: mỗi lần job chạy, đọc lại phạm vi partition nào để đưa record hợp lệ đó vào kết quả? Bỏ late data giúp pipeline đơn giản hơn, nhưng nếu nó chiếm phần đáng kể của dữ liệu — chẳng hạn mất một nửa đơn hàng — thì phải capture rồi tích hợp lại. Pattern này hợp với độ trễ có giới hạn cố định. Nó không thay watermark, không chứng minh nguồn đã gửi đủ dữ liệu, và không tự bắt được record nằm ngoài lookback.

Phần [event time và watermark](/vi/notes/messaging/event-time-processing-time-and-watermarks/) giải thích cách chọn thời gian sự kiện và vì sao watermark không chứng minh nguồn đã gửi hết lịch sử. Ở đây ta tập trung vào bước batch đọc lại partition sau khi đã capture dữ liệu muộn.

**Xác định đúng khoảng cần đọc.** Hãy ghi rõ lookback tính theo ngày lịch hay theo thời lượng, dùng event time hay processing time, có tính partition hiện tại không, và biên đầu/cuối có bao gồm hay không. Trong ví dụ của sách, job hằng ngày chấp nhận tích hợp event trễ tối đa 15 ngày nhưng chỉ chạy trên partition hiện tại nên bỏ cả những record cũ hơn một ngày mà vẫn còn trong giới hạn. Static lookback xử lý vấn đề bằng cách chạy lại các partition trước. Ví dụ kế tiếp đặt lookback 14 ngày cho ngày 2024-12-31: đọc lại 2024-12-17 đến 2024-12-30 và ngày hiện tại; record của 2024-12-15 nằm ngoài phạm vi. Đó là ví dụ về một giới hạn cụ thể, không phải công thức chuyển đổi giữa “được phép trễ 15 ngày” và “lookback 14 ngày”.

**Chọn vị trí tích hợp trong pipeline.** Hình 3-6 đưa ra ba cách:

| Cách chạy | Thứ tự | Khi nào hữu ích | Điều cần cân nhắc |
| --- | --- | --- | --- |
| Tuần tự, late data trước | Tích hợp partition cũ, rồi xử lý partition hiện tại | Kết quả hiện tại phụ thuộc lịch sử đã sửa | Dữ liệu mới có thể phải chờ backfill |
| Tuần tự, partition hiện tại trước | Phát hành partition hiện tại, rồi tích hợp partition cũ | Pipeline stateless cần đưa dữ liệu mới ra trước | Kết quả lịch sử được sửa sau, nên consumer cần hiểu trạng thái cập nhật |
| Song song | Xử lý partition hiện tại và late data cùng lúc | Pipeline stateless muốn giảm thời gian chờ | Nếu hai nhánh ghi cùng phạm vi output, cần quy tắc hợp nhất hoặc thay thế rõ ràng |

Hai lưu ý đầu có ngay trong sách: pipeline stateful mà lần chạy sau dựa vào kết quả trước phải tích hợp lịch sử trước để có state hợp lệ; pipeline stateless có thể dùng cả ba cách. Nếu cần giao dữ liệu hiện tại trước, sách gợi ý chạy late data song song hoặc sau lần chạy hiện tại. Pattern sửa được một phần vấn đề chính xác dữ liệu nhưng làm workflow phức tạp hơn. Việc hai nhánh có thể đụng cùng output là hệ quả cần xử lý trong thiết kế cụ thể, không phải bảo đảm của hình.

**Lookback cũng thay đổi cách backfill.** Với cửa sổ bốn ngày, bảng 3-3 liệt kê những partition quá khứ được mỗi lần chạy quét:

| Ngày chạy lại | Các ngày được xử lý lại |
| --- | --- |
| 2024-10-10 | 2024-10-09, 2024-10-08, 2024-10-07, 2024-10-06 |
| 2024-10-11 | 2024-10-10, 2024-10-09, 2024-10-08, 2024-10-07 |
| 2024-10-12 | 2024-10-11, 2024-10-10, 2024-10-09, 2024-10-08 |

Nếu phát lại cả ba lần chạy, nhiều ngày bị đọc và ghi lặp. Trước khi backfill, xác định partition nào cần sửa rồi chọn các execution có lookback bao phủ đúng vùng đó. Phần tiếp nối ngay sau bảng cho biết nếu cần tích hợp dữ liệu trong phạm vi ví dụ này, chỉ cần chạy lại execution ngày 2024-10-12 thay vì replay cả ba ngày. Cách làm này giảm lượt chạy nhưng chỉ đúng khi execution gần nhất thật sự bao phủ partition cần sửa. Với output tạo mới, hãy chọn semantics thay thế/upsert hoặc tính idempotent để lần chạy lặp không cộng dữ liệu hai lần.

**Giữ backfill trong cùng workflow.** Hình 3-7 cảnh báo không nên để mỗi partition cũ tự kích hoạt một pipeline tách rời. Các lần chạy tách biệt có thể chồng lấn và lặp lại đúng vấn đề đã thấy trong bảng 3-3. Hãy để pipeline chính tạo các task backfill như một phần của cùng workflow, để thứ tự và phạm vi công việc được nhìn thấy cùng nhau.

Lookback cố định cũng có thể quét những ngày không có dữ liệu muộn. Có thể đặt một control task trước bước tích hợp để chỉ chạy khi phát hiện late data; nếu muốn chọn chính xác partition nào đã đổi, đó là lúc cân nhắc Dynamic Late Data Integrator ở mục kế tiếp. Pattern này cần một ranh giới thời gian có ý nghĩa: nếu dữ liệu không có partition thời gian hay khái niệm thời gian để đối chiếu, không thể xác định record nào là late theo cách này.

Ví dụ Airflow trong sách dùng **Dynamic Task Mapping** để tạo task lúc chạy: sau khi nạp partition hiện tại, workflow tạo một task cho mỗi ngày trong hai ngày lookback rồi gọi `expand(...)`. Đây vẫn là **lookback tĩnh hai ngày**; chữ “Dynamic” trong tên tính năng Airflow nói rằng số task được mở rộng từ dữ liệu runtime, không có nghĩa hệ thống tự phát hiện partition nào có late data. Tài liệu Airflow hiện hành mô tả việc mở rộng từ list/dict do task upstream trả về; có giới hạn số task được map và giới hạn số bản sao chạy đồng thời. Hãy kiểm tra giới hạn theo phiên bản Airflow đang triển khai ([Dynamic Task Mapping, Airflow 3.3.2](https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/dynamic-task-mapping.html)).
## 20. Dynamic Late Data Integrator chỉ chạy partition thực sự thay đổi

Lookback 15 ngày có thể không còn đáp ứng yêu cầu khi sản phẩm muốn nhận cả record đến muộn hơn. Tăng cửa sổ cố định sẽ quét thêm partition không đổi mà vẫn đặt ra một giới hạn mới. Dynamic Late Data Integrator thay cửa sổ cố định bằng danh sách partition thực sự có thay đổi kể từ lần tích hợp gần nhất.

**Theo dõi từng partition.** Bảng 3-4 lưu `last_processed_time` và `last_update_time`. Trong ví dụ sách, partition `2024-12-17` được xử lý lúc `2024-12-17T10:20` và cập nhật gần nhất lúc `2024-12-17T03:00`, nên không có cập nhật sau lần xử lý. Partition `2024-12-18` được xử lý lúc `2024-12-18T09:55`, nhưng có cập nhật lúc `2024-12-20T10:12`, nên cần backfill. Điều kiện trong ví dụ 3-15 là `last_update_time > last_processed_time`.

**Đặt bước kiểm tra và cập nhật state trong pipeline.** Hình 3-8 đưa bước xử lý partition hiện tại và cập nhật mốc thành công vào workflow, sau đó tạo các task cho partition cũ cần tích hợp; mỗi task cập nhật tiến độ sau khi xử lý thành công. Không cập nhật mốc đã xử lý trước khi output được ghi thành công, nếu không lần chạy sau có thể tin nhầm rằng partition đã được sửa. Query phát hiện partition chỉ tạo danh sách ứng viên; nó chưa claim partition và chưa ngăn hai execution đồng thời cùng backfill.

**Chọn đúng tín hiệu cập nhật.** Sách nêu BigQuery và Apache Iceberg như các hệ thống có metadata theo partition. Tên trường trong tài liệu đã thay đổi theo phiên bản: tài liệu BigQuery hiện hành dùng `last_modified_time` trong `INFORMATION_SCHEMA.PARTITIONS` (sách ghi `last_modified_timestamp`); trường này phản ánh dữ liệu được ghi/sửa trong partition nhưng không phải mọi thao tác xóa record đều được phản ánh, và truy vấn view bị giới hạn 1.000 bảng. Vì vậy, đây là tín hiệu tiện dụng cần hiểu giới hạn, không phải bằng chứng đầy đủ về event time ([BigQuery `INFORMATION_SCHEMA.PARTITIONS`](https://docs.cloud.google.com/bigquery/docs/information-schema-partitions)). Tài liệu Spark của Iceberg hiện hiển thị `last_updated_at` trong metadata table `partitions`; metadata đó mô tả snapshot/storage và delete files, chứ không thay cho timestamp nghiệp vụ ([Apache Iceberg Spark metadata tables](https://iceberg.apache.org/docs/latest/spark-queries/#partitions)). Nếu storage không cung cấp tín hiệu đủ tin cậy, pipeline phải tự ghi nhận thay đổi theo partition.

**Không phải lúc nào cũng cần ghi lại cả partition.** Nếu biết chính xác entity nào bị tác động, có thể ghi đè phần output của các entity đó thay vì toàn bộ partition. Cách này tiết kiệm tài nguyên nhưng khó triển khai hơn vì phải xác định đúng tập entity và bảo đảm các phép tổng hợp liên quan cũng được sửa.

Pattern động tránh quét lại những partition không đổi, nhưng vẫn có chi phí tính toán và cần giữ lịch sử đủ lâu. Nếu nhiều execution chạy đồng thời, chúng có thể cùng chọn một partition và tạo duplicate backfill. **Tìm thấy partition chưa có nghĩa là đã nhận quyền xử lý nó.** Hai lần chạy có thể cùng đọc một hàng bẩn trước khi lần nào kịp cập nhật state.

**Đánh dấu partition trước khi tạo task backfill.** Hình 3-9 và ví dụ 3-16 thêm cờ `is_processed` vào state table. Điều kiện chọn partition cũ có dạng:

```sql
last_update_time > last_processed_time
AND partition < current_partition
AND is_processed = false
```

Tên cột trong đoạn này được chuẩn hóa cho dễ đọc. Trong sách, task đầu pipeline đánh dấu partition hiện tại là đang được xử lý. Task tạo danh sách backfill chọn các partition cũ chưa được đánh dấu, rồi cập nhật cờ của chúng trước khi tạo công việc. Vì vậy, lần chạy tiếp theo không chọn lại những partition đã được nhận. Sau khi ghi output thành công, task cập nhật `last_processed_time` rồi đặt cờ về `false`; nếu storage ghi nhận cập nhật mới về sau, partition lại đủ điều kiện được chọn. Cờ `true` ở đây có nghĩa là đã được dành chỗ/đang xử lý, không có nghĩa output backfill đã hoàn tất.

Chú thích cuối chương gợi ý đặt `last_update_time` ngay tại cấp partition cùng với `last_processed_time`. Cả hai mốc nằm cạnh nhau giúp người đọc và người bảo trì thấy ngay lần thay đổi dữ liệu có vượt lần tích hợp gần nhất hay chưa. Đây là lợi ích về khả năng hiểu và bảo trì state; việc đặt chung hai trường không tự làm cho cập nhật nguyên tử, không khóa partition cho một worker và cũng không chứng minh output đã được ghi thành công. Những bảo đảm đó vẫn phải đến từ thứ tự ghi, cơ chế claim và ranh giới commit của pipeline.

| Tình trạng của một partition | `is_processed` | Điều kiện và bước kế tiếp |
| --- | --- | --- |
| Chưa có thay đổi mới | `false` | `last_update_time <= last_processed_time`; chưa cần backfill. |
| Có thay đổi và chưa ai nhận | `false` | `last_update_time > last_processed_time`; task tạo danh sách có thể claim partition cũ này. |
| Đã được nhận để xử lý | `true` | Các lần tạo danh sách sau bỏ qua partition cho đến khi task xử lý kết thúc. |
| Đã ghi output thành công | `false` | Cập nhật `last_processed_time`; một thay đổi mới sau đó sẽ tạo ứng viên mới. |

Cách này dựa vào việc task tạo danh sách được tuần tự hóa và việc cập nhật state được ghi bền trước khi lần chạy sau đọc nó. Nếu có nhiều bộ điều phối độc lập có thể cùng claim, một truy vấn `SELECT` rồi `UPDATE` riêng lẻ chưa chắc là thao tác nguyên tử. Khi đó, storage cần hỗ trợ claim có điều kiện trong transaction/CAS hoặc lease có chủ sở hữu và hạn dùng; cũng cần cách tìm và xử lý claim hết hạn.

**Tuần tự hóa đúng task cần giữ state.** Ví dụ Airflow đặt `depends_on_past` trên task đánh dấu partition và task tạo danh sách backfill. Tài liệu Airflow mô tả thuộc tính này là yêu cầu task instance của lần chạy trước thành công trước khi task tương ứng ở lần chạy kế tiếp được chạy; lần chạy đầu không có task trước để chờ. Những task không mang dependency này vẫn có thể chạy song song, như các vùng sáng trong Hình 3-10. Có thể tích hợp backfill vào pipeline chính hoặc kích hoạt một pipeline đầy đủ riêng cho từng đợt sửa, nhưng cách tách pipeline không tự giải quyết việc hai execution nhận cùng partition.

Ví dụ 3-20 cho thấy hai cài đặt kiểm soát hai chuyện khác nhau: DAG cho phép tối đa năm lần chạy hoạt động đồng thời (`max_active_runs=5`) và mặc định `depends_on_past=False`, nhưng task đánh dấu partition cùng task tạo danh sách backfill được đặt riêng `depends_on_past=True`. Nhờ vậy workflow vẫn cho phép concurrency ở cấp DAG, còn hai task bảo vệ state được tuần tự hóa theo từng lần chạy. Đây là cấu hình minh họa trong sách; hãy kiểm tra semantics và giới hạn theo phiên bản Airflow đang dùng.

Tuần tự hóa có một chi phí vận hành. Nếu task tạo danh sách partition backfill thất bại, các lần chạy sau của task đó có thể tiếp tục chờ lần trước; pipeline bị kẹt ở trạng thái đang chạy cho đến khi người vận hành kiểm tra và gỡ chặn. Không nên chỉ xóa trạng thái chờ: trước hết phải xác định partition nào đã được claim, output nào đã ghi và mốc tiến độ nào đã cập nhật để lần chạy lại không bỏ sót hoặc nhân đôi công việc.

**Tách danh sách công việc của từng execution.** Ví dụ Delta Lake ở trang 162–164 dùng version của transaction log thay cho thời gian cập nhật: đọc các file thêm/xóa có `dataChange`, gom version mới nhất theo partition rồi so với `last_processed_version`. Một file cấu hình có timestamp riêng cho mỗi execution giúp hai lần chạy không ghi đè danh sách partition của nhau. File riêng chỉ cô lập đầu vào của task mapping; nó không thay cho việc claim partition trong state table, tính đúng của output khi retry hay chính sách xử lý reservation bị bỏ dở.

Đoạn sách dùng lớp Scala `DeltaLog` và mô tả đây là các lớp riêng của Delta Lake, vì vậy nên xem code đó là ví dụ phụ thuộc implementation, không phải API ổn định để sao chép nguyên xi. Tài liệu Delta hiện hành mô tả **Change Data Feed (CDF)** để đọc thay đổi theo hàng khi tính năng đã được bật; CDF chỉ ghi thay đổi từ thời điểm bật và dữ liệu thay đổi vẫn chịu chính sách retention/`VACUUM`. `DESCRIBE HISTORY` cho biết các thao tác và version của bảng, nhưng một mình lịch sử commit không cho biết đầy đủ tập partition bị ảnh hưởng. Hãy chọn API theo phiên bản Delta đang chạy và bảo đảm thời gian lưu log/change data dài hơn khoảng sửa dữ liệu mà hệ thống cam kết ([Delta Change Data Feed](https://docs.delta.io/delta-change-data-feed/), [Delta table history](https://docs.delta.io/delta-utility/)).

Ví dụ Airflow tiếp theo đọc work list riêng của lần chạy và tạo tham số cho các execution lịch sử. Trong phần code còn nhìn được, cấu hình gắn ngày event với `execution_date` và một `trigger_run_id` riêng; đây là cách định tuyến lần backfill tới đúng partition và giữ danh tính execution. Tên tham số, cách trigger DAG và semantics của lịch sử phụ thuộc phiên bản Airflow, nên không nên chép nguyên API của ví dụ vào phiên bản khác mà chưa đối chiếu tài liệu.

Dynamic Task Mapping của Airflow chỉ giúp tạo các task từ danh sách runtime, không tự phát hiện partition thay đổi hay bảo đảm claim độc quyền. Ở Airflow 3.3.2, list/dict upstream được map thành task instances; mặc định `max_map_length` là 1024, còn `max_active_tis_per_dag` giới hạn số task song song qua các DagRun đang hoạt động. Danh sách rỗng không tạo task nào; mapped task được đánh dấu `SKIPPED`. Đây là giới hạn của phiên bản tài liệu hiện hành, không phải thuộc tính của pattern ([Airflow Dynamic Task Mapping](https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/dynamic-task-mapping.html), [Airflow `depends_on_past`](https://airflow.apache.org/docs/apache-airflow/stable/concepts/dags.html)).
## 21. Late backfill có thể cần dựng lại nhiều bước phụ thuộc

Với pipeline stateless, ghi đè partition bị đổi có thể đủ nếu mỗi partition output độc lập. Backfill còn có thể lan qua nhiều pipeline: khi provider sửa các partition, consumer trực tiếp cần quyết định có đọc lại chúng để giữ kết quả nhất quán không. Nếu consumer đó cấp dữ liệu cho consumer khác, yêu cầu tính lại có thể lan tiếp và biến một lần sửa nhỏ thành một đợt tính toán tốn kém.

Sách gọi đây là hiệu ứng **snowball**: dữ liệu muộn khiến provider backfill; các consumer cần nhất quán cũng backfill; consumer phía sau lại có thể tiếp tục backfill. Provider thường không thể biết mọi chính sách downstream. Hãy thông báo rõ partition và execution đã được sửa cho consumer trực tiếp, kèm thời điểm và phạm vi thay đổi; để mỗi consumer quyết định liệu dữ liệu của họ cần phát lại hay không. Điều này không loại bỏ chi phí nhưng giúp tránh âm thầm sửa dữ liệu mà không ai biết.

Nếu pipeline stateful, một partition cũ có thể làm thay đổi state dùng cho các partition sau. Ví dụ session nối qua ngày 10 và 11: sửa event ngày 10 có thể buộc tính lại từ ngày 10 đến trạng thái hiện tại. Chỉ tính lại entity bị ảnh hưởng giúp tiết kiệm tài nguyên khi dependency được xác định chính xác; nếu chưa biết chắc phạm vi ảnh hưởng, hãy backfill rộng hơn rồi kiểm tra consistency. Giới hạn lịch sử cần sửa cũng nên được nói rõ để chi phí replay không tăng vô hạn.

Ví dụ ở trang 161 cho thấy vì sao “chỉ chạy partition đã đổi” chưa đủ với pipeline stateful. Incremental Sessionizer chạy thành công gần nhất ngày `2024-10-20`; lần sau phát hiện dữ liệu muộn thuộc partition `2024-09-21`. Vì state của các phiên sau phụ thuộc vào lịch sử trước đó, pipeline phải dựng lại các execution từ `2024-09-21` đến `2024-10-20` để kết quả cuối nhất quán. Dynamic detector tìm được điểm bắt đầu của vùng cần sửa; nó không chứng minh chỉ partition đó bị ảnh hưởng.

Do đó, hệ thống vẫn cần một giới hạn chấp nhận dữ liệu cũ, kể cả khi danh sách backfill được tạo động. Giới hạn này phải khớp với khả năng truy cập lịch sử, thời gian lưu log/change data, chi phí tính lại và cam kết với consumer. Dữ liệu cũ hơn ngưỡng cần một đường đối soát hoặc sửa thủ công được nêu rõ, thay vì âm thầm bỏ qua hay vô tình tạo một backfill không giới hạn.

## 22. Filter Interceptor đo từng điều kiện đã loại bao nhiêu dòng

Lọc là thao tác thường ngày: giữ lại record phù hợp với mục đích nghiệp vụ. Nhưng một filter viết sai có thể âm thầm làm lộ dữ liệu thiếu hoặc sai cho người dùng. Hãy tưởng tượng trước lần deploy, 15% record bị loại; ngay sau đó con số tăng lên 90%. Đó có thể là thay đổi thật của nguồn dữ liệu hoặc lỗi hồi quy trong predicate. Execution plan vẫn có thể cho biết tổng số dòng bị lọc, nhưng optimizer thường gộp nhiều điều kiện thành một bước nên khó chỉ ra điều kiện nào gây ra cú nhảy.

**Filter Interceptor** ghi nhận kết quả của từng điều kiện có tên. Với API chương trình, thay vì gọi predicate trực tiếp, ta bọc nó bằng logic đo lường: đánh giá điều kiện, tăng bộ đếm tương ứng khi không đạt, rồi quyết định giữ hay loại record. Sau khi job hoàn tất, gom các bộ đếm và so sánh theo run hoặc partition. Ví dụ PySpark trong sách đóng gói tên điều kiện, hàm kiểm tra và Spark accumulator trong `FilterWithAccumulator`; bước `mapInPandas` áp dụng chúng, ghi các record hợp lệ, rồi driver đọc giá trị accumulator sau khi job chạy.

**Một chi tiết quan trọng trong ví dụ sách:** code hiển thị `return False` ngay sau predicate đầu tiên thất bại. Vì vậy mỗi record bị loại được gán cho **lý do đầu tiên gặp phải**, chứ không đếm mọi điều kiện sai của record đó. Nếu muốn thống kê chồng lấn — một dòng có thể đóng góp vào nhiều điều kiện — cần đánh giá hết các predicate trước rồi mới quyết định giữ dòng. Hai cách trả lời hai câu hỏi khác nhau: “lý do nào loại dòng?” và “bao nhiêu dòng vi phạm từng quy tắc?”.

Với SQL, sách đề xuất đưa kết quả kiểm tra thành các cột trong subquery hoặc bảng tạm, chẳng hạn `a_is_not_null` cho `a IS NOT NULL` và `b_is_not_abc` cho `b <> 'abc'`. Khi các cột này còn hiện diện, ta có thể tổng hợp số dòng không đạt từng quy tắc rồi dùng chúng làm predicate để ghi output hợp lệ. Nếu nhiều quy tắc cùng sai trên một dòng, tổng các counter theo quy tắc có thể lớn hơn số dòng bị loại duy nhất; cần báo cáo cả hai đại lượng để người đọc không hiểu nhầm.

Ví dụ SQL 3-24 trong sách hoàn tất ý này bằng một cột `status_flag`: `CASE` đi qua các điều kiện theo thứ tự, gán nhãn cho điều kiện đầu tiên thất bại và để `NULL` nếu dòng đạt hết. Job nhóm các dòng có nhãn để đếm theo lý do, rồi chọn các dòng `status_flag IS NULL` làm dữ liệu hợp lệ. Vì đây là `CASE` theo thứ tự, một dòng vi phạm nhiều điều kiện chỉ được tính vào nhãn xuất hiện trước; đổi thứ tự các nhánh có thể đổi số đếm theo lý do dù tập dòng bị loại không đổi. Đừng nhầm bảng tổng hợp lý do với số dòng bị loại duy nhất.

Ví dụ: trong 1.000 input, 100 dòng fail điều kiện A, 120 dòng fail B, và 30 dòng fail cả hai. Bộ đếm theo điều kiện là A=100, B=120; số dòng bị loại duy nhất chỉ là `100 + 120 - 30 = 190`, nên 810 dòng còn lại. Nếu chỉ nhìn tổng A+B rồi kết luận có 220 dòng bị loại, ta đã đếm trùng 30 dòng. Đây là lý do phải chốt quy ước đếm trước khi đặt ngưỡng cảnh báo.

## 23. Filter metrics giúp phát hiện thay đổi, không tự xác nhận dữ liệu đúng

Counter là tín hiệu quan sát, không phải bằng chứng rằng dữ liệu hay business rule đúng. Nó giúp trả lời “điều kiện nào đang loại nhiều dòng?” nhưng không tự cho biết vì sao điều đó xảy ra. Tỷ lệ tăng có thể do nguồn đổi schema hoặc phân phối dữ liệu, do deploy đổi logic, hoặc do một sự cố upstream. Muốn phân biệt, đặt denominator là tổng input cùng khoảng đo; gắn số liệu với run, partition, thời gian và phiên bản rule/deploy; rồi đối chiếu với schema, source totals, baseline lưu lượng, sampling và thay đổi code. Với input ít, phần trăm có thể dao động mạnh, nên luôn nhìn cả số tuyệt đối.

Chi phí phụ thuộc cách cài đặt. Counter cục bộ trong mỗi task tương đối nhẹ, nhưng bộ đếm phân tán vẫn phải được gom. Hướng dẫn Spark RDD hiện hành cảnh báo accumulator cập nhật bên trong transformation có thể được áp dụng hơn một lần khi task hoặc stage chạy lại; transformation cũng lazy nên chưa có action thì giá trị chưa được cập nhật. Ví dụ trong sách dùng `mapInPandas`, vì vậy khi áp dụng cho DataFrame API cần kiểm tra đúng bảo đảm của phiên bản Spark đang chạy thay vì mặc định số đếm là chính xác tuyệt đối. Vì vậy ví dụ accumulator hữu ích để quan sát xu hướng, nhưng không nên dùng làm control total có tính quyết định nếu retry có thể làm sai lệch số liệu ([Spark RDD Programming Guide](https://spark.apache.org/docs/4.3.0/rdd-programming-guide.html)). Với số liệu kiểm soát chất lượng cần đối soát chính xác, hãy cân nhắc ghi kết quả theo rule và run ID vào bảng metric rồi bảo đảm phép ghi có thể retry an toàn.

Trong SQL, cách biểu diễn điều kiện thành cột dễ hiểu nhưng có thể cần materialize bảng tạm trước khi tổng hợp và lọc; thao tác ghi/đọc trung gian làm tăng I/O và thời gian chạy. Trong stream, muốn biết mỗi rule hoạt động ra sao theo thời gian thì cần gom số liệu theo cửa sổ. Nếu job vốn stateless, đây có thể buộc ta thêm state, thời gian giữ state và cleanup. Chọn cửa sổ processing-time phù hợp với cách đội vận hành xem trend; nếu trộn lịch sử cũ với dữ liệu mới, counter tổng suốt vòng đời job sẽ khó diễn giải.

Không nhất thiết ép mọi thứ vào SQL chỉ vì pipeline đang viết bằng SQL, hoặc đổi sang code chỉ vì pattern này dễ diễn đạt hơn ở API chương trình. Chọn công cụ phù hợp với nhu cầu đo lường, chi phí và khả năng duy trì. Khi filter loại record quan trọng, lưu reason code và cân nhắc quarantine để điều tra; không biến telemetry thành nơi giữ toàn bộ PII.

## 24. Checkpoint lưu tiến độ để khôi phục sau dừng

Một job chạy lâu cần biết lần sau đọc từ đâu và state đã tính đến đâu. Checkpointer lưu input position cùng state liên quan ở nơi bền vững hơn process hiện tại. Có hai quyết định độc lập: **ai sở hữu nơi lưu tiến độ** và **ai kích hoạt lần ghi tiến độ**. Framework có thể quản lý storage và tự chụp checkpoint theo chu kỳ đã cấu hình; consumer dùng SDK có thể lưu offset vào broker hoặc dịch vụ riêng và chủ động commit sau khi xử lý. Kafka lưu committed offset của consumer group trong topic nội bộ `__consumer_offsets`; Kinesis Client Library lưu checkpoint trong DynamoDB. Các ví dụ đó nói về cách lưu vị trí nguồn, không có nghĩa mọi state ứng dụng cũng tự động nằm ở cùng chỗ. W196 giải thích vì sao offset và state phải khôi phục cùng một tiến độ.

Có hai quyết định riêng: checkpoint tần suất nào, và checkpoint xảy ra trước hay sau khi output được ghi. Framework thường nhận cấu hình tần suất rồi tự tạo checkpoint; consumer tự viết thường phải chủ động commit offset sau bước xử lý. Checkpoint thưa giảm overhead nhưng failure có thể làm nhiều record phải chạy lại. Checkpoint quá dày tăng latency và I/O. Nếu checkpoint sau khi output bền vững, failure có thể gây replay và duplicate — đó là hướng at-least-once. Nếu checkpoint trước khi output bền vững, failure có thể làm mất record — đó là hướng at-most-once.

Checkpoint stateful job cần khôi phục state phù hợp với input position. Chỉ lưu offset mà mất window state có thể làm job tiếp tục từ vị trí mới nhưng tính thiếu dữ liệu cũ. Chi tiết về state store, changelog và restore nằm ở [W196](/vi/notes/messaging/state-stores-checkpoints-and-recovery/).

## 25. Checkpoint không tự tạo exactly-once effect

Một checkpoint có thể cho cảm giác job đã xử lý mỗi input đúng một lần, nhưng output side effect vẫn có thể lặp nếu process dừng giữa write và checkpoint. Ngược lại, checkpoint trước write có thể làm record bị bỏ nếu process dừng sau checkpoint.

At-least-once thường ghi output trước checkpoint, nên retry có thể ghi lặp nhưng tránh xác nhận tiến độ trước khi dữ liệu bền vững. At-most-once ghi checkpoint trước output, nên tránh xử lý lại nhưng có thể mất record khi output thất bại. Exactly-once effect cần ranh giới transaction bao phủ cả input progress lẫn output, hoặc thao tác idempotent ở nơi side effect thật sự xảy ra. Nếu sink là database ngoài framework, kiểm tra xem sink write và progress có được commit chung không. Nếu không, dedup/reconciliation vẫn cần thiết.

Đừng nói “checkpointing bật exactly-once” nếu chỉ cấu hình checkpoint. Ghi rõ framework, sink, transaction boundary, retry policy và cách xử lý output đã ghi nhưng checkpoint chưa kịp lưu.

## 26. Ví dụ chính: một file có lỗi, duplicate và correction muộn

File hôm nay có các dòng sau. Event ID định danh một lần phát sinh; order ID định danh trạng thái của đơn hàng.

| Event ID | Order | Amount | Event time | Ghi chú |
| --- | --- | ---: | --- | --- |
| e-101 | O-7 | 100 | 10:00 | Đơn được tạo |
| e-101 | O-7 | 100 | 10:00 | Retry của cùng event |
| e-102 | O-8 | 50 | 10:03 | Đơn khác |
| e-103 | O-9 | “50” | 10:04 | Chuỗi thay vì decimal |
| e-104 | O-7 | 120 | Hôm qua 15:00 | Correction đến muộn |

Pipeline dùng dedup window 10 phút theo event ID, schema yêu cầu amount là decimal, và watermark chấp nhận trễ tối đa 30 phút. Bản đầu e-101 được xử lý; bản retry có cùng event ID trong window bị loại. e-102 được xử lý. e-103 không parse được nên giữ nguyên payload, bước lỗi, source position và pipeline version trong DLQ. e-104 hợp lệ về schema nhưng event time cũ hơn watermark; nó được đưa vào luồng late-data để tích hợp vào partition O-7 sau.

Output tạm thời có O-7=100 và O-8=50, tổng 150; nó chưa đại diện cho lịch sử đã sửa. Sau khi sửa e-103 thành decimal 50 và replay an toàn, pipeline tích hợp e-104 như correction cho O-7; trạng thái cuối là O-7=120, O-8=50, O-9=50, tổng 220. Downstream nhận thông báo rằng partition cũ đã đổi và cần cập nhật projection.

## 27. Đổi một điều kiện: dedup theo order ID

Giữ nguyên file nhưng đổi dedup key từ event ID sang order ID. Khi e-104 đến, O-7 đã xuất hiện ở e-101 nên correction bị xem là duplicate và bỏ mất. Kết quả sau khi sửa e-103 là 200: O-7 vẫn là 100, cộng O-8=50 và O-9=50; trạng thái đúng phải là 220.

Thay đổi này cho thấy key sai nguy hiểm hơn thiếu dedup: pipeline có thể chạy sạch, DLQ không tăng, nhưng dữ liệu đã mất một cập nhật hợp lệ. Dedup phải theo danh tính lần phát sinh; sink projection có thể dùng order ID để upsert trạng thái mới nhất. Hai key phục vụ hai mục tiêu khác nhau.

Nếu retry e-101 tới sau khi dedup state đã hết hạn, bản sao có thể được tính lại. Cần idempotency ở sink hoặc thời gian giữ state đủ với độ trễ retry; không thể suy ra bảo đảm vô hạn từ window 10 phút.

## 28. Tự kiểm tra: record lỗi bị bỏ đi làm tổng sai thế nào?

Giả sử e-103 được loại khỏi DLQ và không bao giờ replay. Dashboard có thể báo tổng 170 sau correction: O-7=120 cộng O-8=50. Nếu O-9 thực sự là một đơn trị giá 50, số liệu thiếu đúng 50 dù job xanh và mọi checkpoint thành công. Filter metrics hoặc dead-letter count có thể cho biết đã có record bị loại; chỉ đối soát với nguồn hoặc replay mới khôi phục completeness.

Lời giải không phải “không được bỏ record bao giờ”. Ta cần ghi rõ khi nào có thể bỏ, ai chấp thuận, tác động lên báo cáo nào, cách theo dõi số thiếu và có thể khôi phục từ nguồn hay không. Nếu thiếu một record làm kết quả không dùng được, dừng công bố partition hoặc cảnh báo consumer trước khi gọi pipeline thành công.

## 29. Tóm lại: chọn cách sửa theo loại sai lệch

Record không parse được cần cách ly và lộ trình sửa; duplicate cần danh tính ổn định và phạm vi dedup; late data cần event-time policy và quyết định backfill; filter cần quan sát lý do loại; checkpoint cần khôi phục đồng thời input position và state. Những cơ chế này phối hợp nhưng không thể thay nhau.

Trước khi đưa pipeline vào vận hành, hãy trả lời: record xấu đi đâu; retry nào an toàn; dedup dựa vào ID nào và giữ state bao lâu; late correction được tích hợp tới ngày nào; ai nhìn thấy filter counters; checkpoint bảo vệ state nào; và output đã ghi nhưng progress chưa commit sẽ được xử lý ra sao?

Phần tổng kết của sách nhắc một giới hạn quan trọng: xử lý lỗi không tự làm dữ liệu trở nên hợp lệ. Retry hoặc backfill vẫn có thể làm thay đổi kết quả, kể cả khi pipeline có checkpoint. Thiết kế phép tính và thao tác ghi theo hướng idempotent giúp chạy lại an toàn hơn, nhưng không thay cho đối soát tính đầy đủ hay chính sách sửa dữ liệu. Xem [bài về delivery và exactly-once](/vi/notes/messaging/stream-delivery-correctness-and-exactly-once/) để phân tích ranh giới side effect và [bài về idempotency của consumer](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/) để thiết kế thao tác lặp an toàn.

## Nguồn và đối chiếu

- *Data Engineering Design Patterns*, Chương 3, PDF pp.102–184: Dead-Letter, Windowed Deduplicator, Late Data Detector, Static Late Data Integrator, Dynamic Late Data Integrator, Filter Interceptor và Checkpointer; đã kiểm tra Figures 3-1–3-10, Tables 3-1–3-4 và các ví dụ kèm theo.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chương 3, mục 3.3.6, PDF p.125: nhận diện và xử lý message được giao trùng.
- [Apache Spark Structured Streaming Programming Guide, Spark 4.3.0](https://spark.apache.org/docs/4.3.0/streaming/apis-on-dataframes-and-datasets.html): deduplication trong stream, state được giữ khi có/không có watermark và cách xử lý dòng đến muộn.
- [PySpark DataFrame API, Spark 4.3.0](https://spark.apache.org/docs/4.3.0/api/python/reference/pyspark.sql/dataframe.html) và [`dropDuplicatesWithinWatermark`](https://spark.apache.org/docs/4.3.0/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.dropDuplicatesWithinWatermark.html): chọn khóa, yêu cầu watermark cho streaming, giới hạn event-time được tài liệu hóa và API có từ Spark 3.5.
- [Spark 4.3.0 Real-time Mode](https://spark.apache.org/docs/4.3.0/streaming/real-time-mode.html): kiểm tra giới hạn hỗ trợ của `dropDuplicatesWithinWatermark` theo execution mode.
- [Apache Flink event time và watermarks](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/event-time/generating_watermarks/): timestamp assigner, watermark generator và bounded out-of-orderness.
- [Apache Flink 2.3 Windows](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/windows/): allowed lateness, late firing, ranh giới dọn state và side output cho event quá muộn trong DataStream API.
- [Apache Flink 2.3 Process Function](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/operators/process_function/) và [Side Outputs](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/side_output/): truy cập watermark hiện tại và tách record sang luồng phụ trong DataStream API.
- Apache Airflow, [DAG concepts: `depends_on_past`](https://airflow.apache.org/docs/apache-airflow/stable/concepts/dags.html): điều kiện task của lần chạy trước thành công trước khi task tương ứng ở lần chạy sau được thực thi.
- Delta Lake, [Change Data Feed](https://docs.delta.io/delta-change-data-feed/) và [table utility commands](https://docs.delta.io/delta-utility/): đọc row-level changes khi CDF được bật, xem lịch sử version, và các giới hạn retention liên quan đến `VACUUM`.
- [Apache Airflow Dynamic Task Mapping](https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/dynamic-task-mapping.html): tạo mapped task theo dữ liệu runtime, giới hạn map và chi phí chuyển danh sách qua scheduler.
- [Spark RDD Programming Guide](https://spark.apache.org/docs/4.3.0/rdd-programming-guide.html): tính lazy của accumulator và ảnh hưởng retry task/stage khi cập nhật trong transformation.
- Các ví dụ Spark, Flink và Airflow trong sách phản ánh phiên bản tại thời điểm xuất bản. Phần đối chiếu Spark ở trên đã kiểm tra theo tài liệu 4.3.0 có ghim phiên bản; trước khi áp dụng cần kiểm tra phiên bản và execution mode của job thực tế. Các số liệu trong trace là giả định để giải thích, không phải kết quả chạy.


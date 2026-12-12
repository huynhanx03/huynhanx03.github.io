---
title: "Determinism và tái xử lý"
category: "Messaging"
tags: ["messaging", "stream-processing", "determinism", "replay", "reprocessing"]
description: "Hiểu vì sao cùng một event log vẫn có thể tạo kết quả khác, và cách giữ ổn định logic, dữ liệu tham chiếu, thứ tự, state cùng side effect khi chạy lại lịch sử."
updated: 2026-11-15
translationKey: "messaging/deterministic-processing-ordering-and-reprocessing"
draft: false
---

Một pipeline nhận giao dịch 100 USD rồi quy đổi sang EUR. Khi giao dịch đến, dịch vụ tỷ giá trả về 0,92, nên pipeline ghi nhận 92 EUR. Một tháng sau, đội ngũ sửa lỗi và chạy lại cùng event log. Nếu pipeline hỏi tỷ giá hiện tại, dịch vụ trả về 0,88 và lần chạy mới tạo ra 88 EUR.

Event log không đổi, nhưng kết quả đã đổi vì phép tính còn phụ thuộc vào dữ liệu bên ngoài. Đây là câu hỏi cốt lõi của bài: muốn replay có thể giải thích và tái lập kết quả, ta cần giữ ổn định những gì ngoài bản thân các event? Câu trả lời gồm phiên bản logic, dữ liệu tham chiếu, cách xác định thứ tự và thời gian, ranh giới state, cùng chính sách cho những tác dụng bên ngoài.

## 1. Determinism là tính chất của cả một phép tính

Một phép biến đổi có tính xác định tạo cùng kết quả khi nhận cùng đầy đủ đầu vào theo cùng quy tắc. Có thể viết gọn:

~~~text
output = Transform(version, ordered inputs, reference data, configuration)
~~~

Trong đó, input không chỉ là payload nằm trong topic. Nó còn có thể gồm timestamp, partition và offset, dữ liệu tra cứu, cấu hình, phiên bản schema, chính sách xử lý event muộn và những kết quả trước đó mà stateful processor đã tạo ra.

Nếu một trong những thành phần đó thay đổi, output đổi có thể là điều đúng. Điều ta cần biết là output đổi vì lịch sử khác, hay vì phép tính được chạy trong một môi trường khác mà không ai ghi nhận.

## 2. Cùng một event log chưa chắc là cùng một đầu vào

Hãy phân biệt **lịch sử event được lưu** với **toàn bộ đầu vào của phép tính**. Topic có thể lưu giao dịch mua hàng nhưng không lưu tỷ giá đã dùng. Nó có thể lưu event nhưng không lưu kết quả truy vấn tồn kho, cấu hình ngưỡng rủi ro hay phiên bản mô hình đã chấm điểm giao dịch.

Khi replay, phần bị thiếu thường được lấp bằng giá trị đang hiện hành: gọi API mới, đọc bảng tham chiếu mới nhất, dùng cấu hình deploy hôm nay hoặc lấy giờ hiện tại. Chương “Deterministic Stream Processing” trong *Building Event-Driven Microservices* dùng các ví dụ về lịch xử lý, lời gọi ra hệ thống ngoài và phát lại dữ liệu để chỉ ra vì sao replay trực tiếp không mặc nhiên tái tạo lần chạy cũ.

Một câu hỏi hữu ích trước khi chạy lại là: “Nếu tắt mọi kết nối ra ngoài và chỉ còn các dữ liệu đã lưu, chương trình có đủ thông tin để tính lại output không?” Nếu chưa, phép tính vẫn còn đầu vào chưa được lưu hoặc chưa được phiên bản hóa.

## 3. Xử lý trực tiếp và replay chạy trong những điều kiện khác nhau

Khi xử lý trực tiếp, event đến theo tốc độ của nguồn. Consumer có thể đợi một partition chậm, nhận event đến muộn, gọi dịch vụ còn sống tại thời điểm đó và phát kết quả với độ trễ thấp.

Replay thường đọc nhanh nhất có thể từ lịch sử đã lưu. Một giờ event có thể được chạy trong vài phút; dịch vụ ngoài đã cập nhật; ứng dụng đã deploy code mới; downstream có thể đang nhận output từ bản cũ. Nếu phép tính dùng thời gian máy, trạng thái hiện tại hoặc lịch gọi API, replay không còn chạy trong cùng bối cảnh của lần live.

Mục tiêu của replay vì thế cần được nói rõ: **tái tạo kết quả của lần chạy trước**, hay **tính lại lịch sử theo quy tắc mới**? Cả hai đều hợp lệ, nhưng cần đặt tên, lưu phiên bản và ghi output riêng để người đọc không nhầm một kết quả mới với bản khôi phục của kết quả cũ.

## 4. Ví dụ tỷ giá: event giống nhau, câu trả lời tra cứu khác

Giả sử event có mã `T-41`, số tiền `100 USD` và thời gian giao dịch `10:00`. Lần xử lý trực tiếp gọi dịch vụ tỷ giá với câu hỏi “giá hiện tại là bao nhiêu?” và nhận 0,92 EUR cho mỗi USD.

| Lần chạy | Event giao dịch | Đầu vào tỷ giá | Kết quả |
| --- | --- | --- | ---: |
| Live ngày giao dịch | `T-41`, 100 USD | Revision `FX-2026-05-10-1000`, 0,92 | 92 EUR |
| Replay một tháng sau | `T-41`, 100 USD | Giá hiện tại, 0,88 | 88 EUR |

Replay ở hàng thứ hai không tính sai theo tỷ giá hiện tại. Nó trả lời một câu hỏi khác. Nếu báo cáo cần phản ánh quyết định lúc giao dịch được chấp nhận, phải dùng đúng revision 0,92. Nếu báo cáo chủ ý quy đổi toàn bộ lịch sử theo tỷ giá mới nhất, 0,88 có thể là kết quả mong muốn. Hợp đồng nghiệp vụ quyết định cái nào đúng.

## 5. Ghi lại dữ liệu tham chiếu để có thể trả lời câu hỏi cũ

Có vài cách bảo toàn đầu vào tham chiếu:

1. **Ghi giá trị đã dùng ngay trong event hoặc kết quả quyết định.** Lưu số tỷ giá, mã tiền, nguồn và thời điểm áp dụng. Điều này dễ kiểm toán nhưng làm event hoặc output lớn hơn và cần định nghĩa rõ giá trị nào có thẩm quyền.
2. **Lưu phiên bản bất biến của bảng tham chiếu.** Event có thể mang `rateRevision`, còn job tra đúng revision đó. Bảng lịch sử phải giữ revision đủ lâu cho thời hạn replay.
3. **Đưa dữ liệu tham chiếu vào một log có thể phát lại.** Khi cần kết hợp giao dịch và tỷ giá, pipeline nhận cả hai luồng với mốc hiệu lực và quy tắc ghép rõ ràng.
4. **Ghi lại response của dịch vụ ngoài như một đầu vào đã kiểm soát.** Một lớp adapter có thể lưu request key, response, revision, thời điểm và trạng thái lỗi để lần chạy sau không lặng lẽ gọi một câu trả lời khác.

Không phải hệ thống nào cũng cần chụp toàn bộ response. Hãy lưu đủ thông tin để tái tạo quyết định nghiệp vụ, đồng thời tránh lưu bí mật hoặc dữ liệu cá nhân không cần thiết.

## 6. “As of thời điểm giao dịch” chỉ có ích khi lịch sử còn tồn tại

Một cách diễn đạt thường gặp là tra “tỷ giá có hiệu lực tại thời điểm 10:00”. Cách này giải quyết ý nghĩa nghiệp vụ của thời gian, nhưng chưa tự đảm bảo có thể replay. Hệ thống tra cứu phải giữ được các phiên bản lịch sử, biết múi giờ và quy tắc biên, đồng thời phân biệt **thời điểm có hiệu lực** với **thời điểm hệ thống nhận được bản ghi**.

Nếu nhà cung cấp sửa hồi tố một tỷ giá cũ, câu hỏi “giá trị nào có hiệu lực lúc 10:00?” có thể có hai đáp án: giá trị mà pipeline đã biết khi chạy live, và giá trị đã được chỉnh sửa sau đó. Muốn tái tạo quyết định cũ, phải lưu revision đã quan sát; muốn tính lại theo dữ liệu đã hiệu chỉnh, phải ghi rõ đây là lần tính lại sau hiệu chỉnh.

## 7. Phiên bản code là một phần của ý nghĩa output

Giả sử code v1 làm tròn từng giao dịch đến cent rồi cộng; code v2 cộng số chính xác trước rồi mới làm tròn. Cùng các giao dịch có thể cho tổng khác nhau. Tương tự, một thay đổi timezone, bộ lọc, schema mapping hay thuật toán khử trùng lặp có thể làm thay đổi kết quả.

Một bản replay có thể được mô tả như:

~~~text
run = (input range, transform version, reference snapshot, config, output generation)
~~~

Ghi lại artifact hoặc commit của transform, phiên bản schema, cấu hình có ảnh hưởng đến output và revision của dữ liệu tham chiếu. Nếu đã đổi logic, đừng gọi output mới là bản khôi phục nguyên trạng; hãy coi đó là một generation được tính lại theo quy tắc mới.

Version hóa không có nghĩa phải giữ mọi container image mãi mãi. Nó có nghĩa ta phải lưu đủ dấu vết để giải thích chính xác quy tắc nào đã tạo ra dữ liệu và tái chạy được trong khoảng thời gian hệ thống cam kết hỗ trợ.

## 8. Thứ tự xử lý cũng là một phần của phép tính

Trong một partition Kafka, offset xác định thứ tự record được append vào partition đó. Nhưng offset không tạo ra thứ tự toàn cục giữa nhiều partition. Hai event của cùng một thực thể thường cần cùng key để được xếp vào cùng partition; khi cần phát hiện mất hoặc đảo bước, sequence/version ở cấp thực thể hữu ích hơn timestamp đơn thuần.

Nếu hai thao tác không giao hoán, đổi thứ tự có thể đổi kết quả. “Đặt số dư thành 100 rồi cộng 10” cho 110; “cộng 10 rồi đặt thành 100” cho 100. Thứ tự timestamp cũng không tự chứng minh quan hệ nhân quả: đồng hồ nguồn có thể lệch, timestamp trùng, event cũ có thể đến muộn.

Bài [thứ tự event, partition key và concurrency](/vi/notes/messaging/event-ordering-partition-keys-and-concurrency/) giải thích phạm vi thứ tự trong log và theo từng thực thể. Ở đây, điều cần nhớ là replay phải dùng lại cùng hợp đồng thứ tự, bao gồm cách xử lý các event có cùng timestamp hoặc cùng version.

## 9. Nhiều partition cần một quy tắc ghép ổn định

Khi một processor đọc nhiều partition, các record từ mỗi partition có thứ tự nội bộ nhưng không có một thứ tự chéo tự nhiên. Scheduler có thể ghép chúng theo event time, theo mức dữ liệu đã tiến của từng input, hoặc theo một chính sách riêng.

Nếu hai event cùng timestamp mà kết quả phụ thuộc thứ tự, cần tie-breaker bền vững như `(event_time, source_id, partition, offset)` hoặc sequence theo thực thể. Chỉ thêm timestamp không đủ khi timestamp trùng. Nếu phép tính thực sự không nhạy thứ tự, hãy chứng minh điều đó thay vì mặc định.

Tăng số worker hoặc thay cách chia partition có thể thay đổi lịch xen kẽ giữa các key. Để kết quả lặp lại, giữ cùng phạm vi thứ tự cần thiết cho nghiệp vụ; không cần áp đặt một thứ tự toàn cục tốn kém nếu các key độc lập.

## 10. Thời gian máy làm replay khó tái lập

`processing time` là lúc tiến trình xử lý record. Live và replay có tốc độ khác nhau nên hai lần chạy sẽ nhìn thấy thời gian xử lý khác nhau. Nếu code gọi đồng hồ hệ thống để chọn tỷ giá, đóng cửa sổ, xác định hạn mức hoặc gắn ngày báo cáo, lịch sử có thể cho output khác.

Khi logic thuộc về thời điểm sự kiện, dùng timestamp đã được ghi trong input cùng chính sách event-time. Kafka Streams cho phép cấu hình timestamp extractor; tài liệu Kafka 4.4 phân biệt timestamp producer `CreateTime` với thời điểm broker nhận `LogAppendTime`, đồng thời mô tả `WallclockTimestampExtractor` dùng đồng hồ máy. Lựa chọn extractor ảnh hưởng ngữ nghĩa, nên phải là một phần của cấu hình được kiểm soát.

Trong phần replay của chương 6, tác giả ưu tiên xử lý theo event time thay vì đóng/mở window theo đồng hồ máy: cùng lịch sử khi chạy lại có thể được xử lý ở tốc độ khác, nên ranh giới dựa trên processing time không nhất thiết tái tạo được kết quả live.

Ngay cả event-time cũng không thay thế mọi thứ tự nghiệp vụ. Hai event có timestamp gần nhau vẫn có thể cần sequence theo tài khoản. Bài [event time, processing time và watermark](/vi/notes/messaging/event-time-processing-time-and-watermarks/) giải thích tiến độ thời gian; bài này dùng chúng để hỏi liệu cùng một event có được lập lịch nhất quán trong lần replay hay không.

## 11. Watermark và chính sách event muộn có thể đổi tập dữ liệu được tính

Một pipeline có thể chờ một khoảng thời gian cho event đến muộn, bỏ event sau grace period, hoặc phát kết quả tạm rồi cập nhật lại. Nếu lần live dừng chờ ở mốc A nhưng replay quét hết log nhanh và dùng một quy tắc khác, tập record được đưa vào aggregate có thể khác.

Watermark là ước lượng tiến độ theo semantics của engine, không phải lời chứng thực rằng mọi producer đã gửi xong. Kết nối bị gián đoạn có thể khiến event cũ chỉ tới broker sau khi live pipeline đã đi qua một mốc. Replay sau đó có thể thấy event ấy trong log, nhưng việc có đưa nó vào kết quả cuối hay không vẫn do chính sách late-data quyết định.

Giữ cố định grace, retention và quy tắc phát bản sửa trong một lần replay. Chi tiết cửa sổ và kết quả sửa nằm ở [windows, aggregation và late results](/vi/notes/messaging/windows-aggregation-and-late-results/).

*Kafka: The Definitive Guide* xem event sai thứ tự là event có event time cũ hơn tiến độ hiện tại. Figure 14-9 minh họa event cũ tới sau và làm thay đổi kết quả đã phát. Ứng dụng cần chọn **horizon hòa giải**: sửa dữ liệu trễ ba giờ nhưng bỏ dữ liệu cũ hơn ba tuần là policy trong sách, không phải ngưỡng mặc định. Ghi correction vào database thường có thể dùng `put` hoặc `update`; email cần hợp đồng đính chính riêng vì thư cũ không tự biến mất. Horizon dài hơn giữ window/state lâu hơn và kéo dài thời gian trước khi output được xem là ổn định.

Với Kafka Streams, window aggregate có thể phát kết quả tạm rồi phát giá trị mới khi event muộn làm đổi cửa sổ. Giữ aggregate trong state lâu hơn giúp nhận thêm event nhưng làm tăng bộ nhớ. Kết quả thường được ghi vào result topic; topic compacted giữ giá trị mới nhất theo key sau khi log được dọn. Consumer phải hiểu bản ghi mới là **giá trị cập nhật** cho cửa sổ, không phải một phép cộng mới vào kết quả cũ.

## 12. Thứ tự cộng số thực có thể làm đổi kết quả

Phép cộng số thực dấu phẩy động không luôn cho cùng bit kết quả khi thứ tự cộng thay đổi, vì mỗi phép cộng có thể làm tròn. Với `0.1 + 0.2`, cách biểu diễn nhị phân hữu hạn không khớp chính xác với thập phân; cộng hàng triệu giá trị theo cây song song khác thứ tự tuần tự có thể làm sai khác vài đơn vị cuối.

Nếu output cần tái lập chính xác, cân nhắc số nguyên theo đơn vị nhỏ nhất, decimal có scale và rounding rule rõ, hoặc thuật toán tổng hợp ổn định. Cũng cần quy định thời điểm làm tròn: từng event, từng nhóm hay lúc phát output. Đây là ví dụ cho thấy cùng bộ payload không đủ; representation và thuật toán cũng thuộc contract.

## 13. Hãy viết manifest cho một lần chạy lại

Trước khi khởi động replay, ghi một manifest đủ để trả lời “job này đã tính bằng cái gì?”:

| Thành phần | Điều cần cố định hoặc ghi lại |
| --- | --- |
| Input | Topic/bảng, partition, offset hoặc mốc snapshot đầu và cuối |
| Thứ tự | Key, sequence, timestamp extractor và tie-breaker |
| Code | Artifact/commit, phiên bản transform và dependency liên quan |
| Dữ liệu tham chiếu | Snapshot, revision, model hoặc response ngoài đã dùng |
| Thời gian | Event-time semantics, timezone, watermark, grace và late policy |
| Cấu hình | Mọi tham số làm thay đổi filter, rounding hoặc nghiệp vụ |
| State | Điểm bắt đầu, state store/changelog và các input stateful cùng tham gia |
| Output | Generation đích, consumer downstream và quy tắc side effect |

Manifest không làm phép tính đúng thay cho code. Nó khiến người vận hành có thể biết lần chạy nào đã tạo ra output và so sánh hai generation có cùng điều kiện hay không.

## 14. Stateful pipeline phải bắt đầu từ một ranh giới nhất quán

Một join giữa giao dịch và tỷ giá giữ state từ cả hai input. Nếu chỉ reset offset giao dịch nhưng giữ state tỷ giá cũ, một số giao dịch có thể ghép với phiên bản tỷ giá không tương ứng. Nếu reset cả hai nhưng không biết chúng bắt đầu ở mốc nào, replay vẫn có thể ghép nhầm.

Hãy xác định toàn bộ input và state ảnh hưởng đến output; chọn một ranh giới khởi đầu có nghĩa cho từng nguồn; sau đó khôi phục hoặc dựng lại state theo cùng ranh giới đó. Nếu pipeline còn state bên ngoài engine, state ấy cũng cần được snapshot, làm mới hoặc cô lập. [State store, checkpoint và recovery](/vi/notes/messaging/state-stores-checkpoints-and-recovery/) tập trung vào việc ghép state với vị trí input tương ứng.

## 15. Không chạy lại trên output đang được người dùng tin là hiện hành

Nếu ghi replay đè trực tiếp projection đang phục vụ, khách có thể đọc một phần kết quả cũ trộn với một phần kết quả mới. Nếu job lỗi giữa chừng, không dễ biết dữ liệu nào đã được thay thế.

Tạo generation riêng, ví dụ `revenue-v3-replay-2026-11-02`, rồi ghi output vào topic hoặc bảng đích riêng. So sánh số lượng, tổng kiểm tra, các key mẫu và watermark; sau khi qua tiêu chí, đổi read path sang generation mới. Giữ generation cũ đủ lâu để điều tra hoặc quay lại.

Sách phân biệt hai lý do chạy lại: triển khai phiên bản xử lý tốt hơn trên cùng lịch sử để so sánh với bản cũ, hoặc tính lại sau khi sửa bug. Trong ví dụ Kafka, phiên bản mới chạy bằng consumer group riêng, đọc lại input còn được lưu từ offset đầu cần thiết và ghi sang result stream riêng; chỉ chuyển client sau khi đã so sánh kết quả. Retention của input phải đủ dài cho lần chạy lại, còn output tách generation để người dùng không đọc lẫn hai lần tính. Trang 627 khuyến nghị chạy phiên bản mới song song khi capacity cho phép; reset app hiện có đòi hỏi dựng lại state từ ranh giới nhất quán và tự xử lý output cũ.

Đây là cách tách “đã chạy lại xong” khỏi “kết quả mới đã được chấp nhận”. Câu trả lời từ job không nên tự động trở thành câu trả lời mà người dùng cuối nhìn thấy.

Kafka Streams 4.4 có Application Reset Tool, nhưng phạm vi reset có giới hạn. Công cụ có thể đưa input offsets về vị trí chọn và xóa internal topics theo lựa chọn; tài liệu yêu cầu dừng các instance trước khi reset. Công cụ **không** xóa output topics mà downstream đang đọc, cũng **không** tự dọn local state trên mọi máy.

## 16. Reset offsets không đồng nghĩa reset toàn bộ hệ thống

Vì thế, nếu output chứa phép cộng hoặc downstream đã gửi thông báo, đưa consumer về đầu topic có thể khiến trạng thái cũ vẫn còn trong khi dữ liệu mới lại được ghi thêm. Cần kiểm kê input, internal state, local state, output, consumer downstream và cách khởi tạo generation mới. Tài liệu [Kafka Streams Application Reset Tool 4.4](https://kafka.apache.org/44/streams/developer-guide/app-reset-tool/) mô tả cụ thể phần nào được reset và phần nào ứng dụng phải tự xử lý.

## 17. Replay không phải là một cách gọi lại side effect

Lịch sử có thể chứa event `OrderPaid`, nhưng phát lại event đó không có nghĩa khách cần bị trừ tiền lần nữa hay email biên nhận cần được gửi lần nữa. Replay thường muốn tái tính state hoặc projection, trong khi side effect là hành động đã tác động ra ngoài.

Tách nhánh tính toán có thể replay khỏi nhánh gửi email/thanh toán. Nếu cùng consumer phải hỗ trợ cả hai chế độ, phải có cờ run mode và quy tắc từ chối side effect trong backfill; tốt hơn nữa, sink kiểm tra một idempotency key ổn định. Không dựa vào việc lần chạy cũ “chắc đã gửi” vì timeout có thể khiến caller không biết remote service đã nhận yêu cầu chưa.

Ví dụ trong chương 6 là thông báo gói hàng: nếu gói đã được gửi đi, replay dữ liệu không nên gửi lại email báo giao hàng như thể việc đó vừa xảy ra lần nữa.

## 18. Exactly-once không làm mọi phụ thuộc trở nên deterministic

Một bảo đảm exactly-once của stream processor nói về ranh giới được engine quản lý. Kafka Streams 4.4 mô tả `exactly_once_v2` cùng transaction cho các thao tác được tích hợp với Kafka; tài liệu cũng cảnh báo các lần ghi thủ công ra hệ thống ngoài là side effect mà runtime không tự quản lý trong guarantee đó.

Ngay cả khi output Kafka và offset input được commit nguyên tử, một lời gọi HTTP lấy tỷ giá vẫn có thể trả kết quả khác trong lần replay. Một lệnh gửi email cũng không tự quay lui khi transaction Kafka abort. Hãy xác định chính xác guarantee bao phủ input, state store, output topic hay sink cụ thể nào; không suy rộng tên exactly-once thành “hàm chạy đúng một lần” hoặc “mọi hệ thống ngoài được cập nhật đúng một lần”.

## 19. Unbounded stream và sự cố khiến determinism có giới hạn

Với luồng không có điểm kết thúc, không thể biết chắc rằng “đã tới event cuối cùng”. Producer có thể tạm mất kết nối, partition có thể tụt lại, timestamp có thể sai, hoặc bản ghi có thể tới sau khoảng chờ đã chọn. Một hệ thống vẫn phải quyết định khi nào phát kết quả và có chấp nhận sửa nó về sau hay không.

Vì vậy, chương sách trình bày determinism trong stream liên tục như một mục tiêu best-effort dưới các điều kiện nguồn và failure cụ thể, chứ không phải cam kết tuyệt đối cho mọi thứ tự có thể xảy ra. Đặt ra giả định về timestamp, thứ tự, khả năng trễ và dữ liệu tham chiếu; đo khi giả định sai; và công bố rõ output có thể được cập nhật hồi tố hay không.

## 20. Trước replay, hãy ước lượng chi phí và tác động vận hành

Replay có thể đọc dữ liệu cũ nhanh hơn tốc độ live, dùng hết quota của API, tranh I/O với state store, làm tăng lag của consumer khác hoặc khiến downstream nhận một đợt output lớn. Nếu nguồn chỉ giữ một phần history, job có thể dừng giữa chừng mà không dựng được trạng thái mong muốn.

Chương 6 đề nghị dự tính dữ liệu và nút thắt trước khi chạy; đặt quota để replay không chiếm hết I/O của broker; báo trước cho downstream nếu output tăng mạnh; và ước lượng thời gian dựng lại cùng khoảng thời gian kết quả downstream có thể còn cũ. Tăng parallelism của consumer có thể rút ngắn replay, nhưng cần giảm lại sau đó để tránh giữ tải cao không cần thiết. Ước lượng lượng input, throughput đọc/ghi, quota, dung lượng state, retention và năng lực downstream; thử trên một khoảng nhỏ, giới hạn tốc độ nếu cần, rồi theo dõi lag, lỗi và output.

Với pipeline stateful, sách khuyến nghị bắt đầu lại từ đầu mọi stream mà consumer đăng ký, đặc biệt các stream entity chứa những sự kiện tạo nên state. Nếu bắt đầu giữa lịch sử mà không có baseline tương ứng, aggregate có thể thiếu dữ kiện nền — chẳng hạn số dư ngân hàng replay từ một khoản chi nhưng bỏ qua các kỳ lương trước đó. Hãy reset vị trí của tất cả input stateful có liên quan cùng nhau; chỉ dùng một mốc ngắn hơn khi đã có baseline/snapshot nhất quán được xác định rõ. Việc chọn baseline snapshot là điều kiện thiết kế bổ sung, không thay thế yêu cầu giữ ranh giới state-input nhất quán.

## 21. Lần theo một replay có manifest

Giả sử giao dịch `T-41` có `100 USD`, timestamp `10:00`, key `account-7`, partition `P3`, offset `8421`. Lần live đã dùng transform `convert-v4` và tỷ giá revision `FX-1000 = 0.92`:

~~~text
T-41: 100 USD × FX-1000 (0.92) = 92 EUR
~~~

Lần replay giữ nguyên input, dùng `convert-v4`, đọc revision `FX-1000` và ghi vào generation `eur-ledger-v4-rebuild`. Kết quả vẫn là 92 EUR. Dù job chạy nhanh hơn live, nó không dùng processing time để chọn giá và không phát lại email thanh toán.

Nếu đội ngũ muốn áp dụng tỷ giá đã sửa `FX-1000R = 0.915`, họ chạy transform theo quy tắc đã duyệt vào generation mới. Output lúc đó là 91,50 EUR. Chênh lệch có lý do và có thể truy về revision mới, thay vì lặng lẽ xuất hiện vì endpoint “current rate” đã trả câu trả lời khác.

## 22. Đổi một điều kiện: revision lịch sử không còn được giữ

Giả sử nhà cung cấp chỉ cho truy vấn tỷ giá mới nhất và không lưu snapshot hay revision cũ. Sau một tháng, lần chạy lại nhận 0,88. Không có kỹ thuật nào suy ra chắc chắn giá 0,92 từ mỗi event giao dịch nếu giá đó chưa từng được ghi lại.

Ta có thể báo cáo kết quả tính lại theo tỷ giá hiện tại, tìm một archive khác, hoặc kết luận không thể tái tạo phép quy đổi lịch sử. Điều không nên làm là gắn output 88 EUR nhãn “đã khôi phục từ lịch sử” như thể nó tương đương kết quả 92 EUR ban đầu.

## 23. Thử dự đoán: cùng history, vì sao một tháng sau khác?

Giả sử event log, code và cấu hình không đổi, nhưng lần replay chạy với nhiều worker hơn. Hai event cùng timestamp nằm ở hai partition khác nhau: một event đặt số dư thành 100, event kia cộng thêm 10. Không có sequence hay tie-breaker giữa chúng. Kết quả có chắc giống lần live không? Hãy tự trả lời trước khi đọc tiếp.

**Giải thích — đọc sau khi đã thử:**

Chỉ từ dữ kiện này thì không thể bảo đảm kết quả giống lần live. Offset giữ thứ tự bên trong từng partition, nhưng không quyết định event nào ở hai partition được áp dụng trước. Hai phép toán không giao hoán: đặt rồi cộng cho 110, còn cộng rồi đặt cho 100. Nếu engine hoặc ứng dụng có quy tắc ghép ổn định, hãy ghi rõ và giữ quy tắc đó khi replay; nếu không có thứ tự nghiệp vụ phù hợp, phép tính phải không phụ thuộc thứ tự. Số worker không nên vô tình trở thành quy tắc nghiệp vụ.

Đây là một lý do khác khiến “cùng event history” chưa chắc là cùng phép tính. Khi so sánh hai lần chạy, hãy ghi rõ mục tiêu là tái tạo kết quả cũ hay tính lại theo quy tắc mới; nếu cố ý thay một thành phần, ghi generation mới và giải thích vì sao output khác.

## 24. Checklist trước khi chạy lại dữ liệu

- Xác định mục tiêu: khôi phục output cũ, sửa lỗi hay tạo projection theo rule mới.
- Chốt input range và ranh giới state cho **mọi** nguồn có ảnh hưởng.
- Cố định hoặc ghi lại code, schema, cấu hình, timestamp semantics và thứ tự/tie-break.
- Xác định external lookup nào ảnh hưởng output; pin revision, snapshot hoặc response cần thiết.
- Chọn late-data, watermark và cửa sổ nhất quán với mục tiêu replay.
- Nếu dựng state từ lịch sử, bắt đầu từ đầu tất cả input stateful liên quan hoặc chứng minh baseline/snapshot cùng offset tạo thành một ranh giới nhất quán.
- Ghi output vào generation cô lập; ngăn email, thanh toán và side effect ngoài phạm vi.
- Ước lượng thời gian replay, độ cũ tạm thời của downstream, quota và tải broker; thông báo/chuẩn bị capacity cho downstream nhận output tăng đột biến.
- Kiểm tra retention, dung lượng, lag, khả năng tiếp tục sau lỗi và kế hoạch giảm parallelism sau khi hoàn tất.
- So sánh output với tiêu chí đã định trước rồi mới chuyển người đọc sang generation mới.

## Tóm lại: muốn replay đáng tin, phải biết phép tính đã nhìn thấy gì

Log cho biết những event nào đã được lưu; nó không nhất thiết ghi lại code, reference data, timestamp policy, thứ tự ghép hay response của hệ thống ngoài. Một lần replay có thể tái tạo kết quả cũ khi những đầu vào và quy tắc đó được giữ ổn định. Khi cố ý thay code hoặc dữ liệu tham chiếu, hãy coi kết quả là một lần tính mới, gắn phiên bản và generation rõ ràng.

## Nguồn đọc và phạm vi

- *Building Event-Driven Microservices: Leveraging Organizational Data*, chương 6, “Deterministic Stream Processing”, PDF pp.107–127. Bài này dùng các phần về mục tiêu determinism, timestamp và scheduler, lời gọi hệ thống ngoài, watermark/stream time, event out-of-order, late data, replay từ lịch sử và side effect. Pp.124–127 nêu cách chọn điểm bắt đầu cho mọi input stateful, ước lượng lượng dữ liệu/quota/năng lực downstream, thời gian replay và ảnh hưởng tới độ mới của output; Figures 6-13–6-15 minh họa chênh lệch giữa live và replay khi producer mất kết nối. PDF p.128 được kiểm tra và trống. Phần semantics chi tiết về timestamp, watermark, window, ordering và recovery được triển khai ở các bài liên quan trong topic.
- *Kafka The Definitive Guide: Real-Time Data and Stream Processing at Scale*, ấn bản thứ hai, chương 14, “Out-of-Sequence Events” và “Reprocessing”, PDF pp.625–627: horizon hòa giải, xử lý event cũ trong stream, cập nhật aggregate, chi phí giữ state, và chạy phiên bản mới trên lịch sử bằng consumer group/result stream riêng.
- [Apache Kafka 4.4: Configuring a Streams Application](https://kafka.apache.org/44/streams/developer-guide/config-streams/): timestamp extractor, processing time, và phạm vi `processing.guarantee`; tài liệu phân biệt các ghi output qua Kafka Streams với side effect ghi thủ công ra hệ thống ngoài.
- [Apache Kafka 4.4: Streams DSL](https://kafka.apache.org/44/streams/developer-guide/dsl-api/): grace period, window state, late event và kết quả aggregate được cập nhật.
- [Apache Kafka 4.4: Topic Configs](https://kafka.apache.org/44/configuration/topic-configs/): chính sách `compact` giữ giá trị mới nhất theo key; thời điểm dọn các record cũ phụ thuộc cơ chế compaction.
- [Apache Kafka 4.4: Processor API](https://kafka.apache.org/44/streams/developer-guide/processor-api/): cách timestamp và stream-time punctuation được điều khiển bởi record hoặc wall-clock, cùng phạm vi state store.
- [Apache Kafka 4.4: Application Reset Tool](https://kafka.apache.org/44/streams/developer-guide/app-reset-tool/): input offsets, internal topics, output topics, local state và yêu cầu dừng các instance khi reset.
- [Thứ tự event, partition key và concurrency](/vi/notes/messaging/event-ordering-partition-keys-and-concurrency/), [event time và watermark](/vi/notes/messaging/event-time-processing-time-and-watermarks/), [windows, aggregation và late results](/vi/notes/messaging/windows-aggregation-and-late-results/), [state store, checkpoint và recovery](/vi/notes/messaging/state-stores-checkpoints-and-recovery/) và [replay, backfill, dựng lại projection](/vi/notes/messaging/replay-backfill-and-projection-rebuilds/) giải thích các cơ chế liên quan sâu hơn.

- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF p.612: grace period minh họa khi event out-of-order còn được phép sửa cửa sổ cũ. R0612 bổ sung ví dụ bốn giờ; thời hạn đó là lựa chọn policy, không phải bảo đảm chung.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.625–627, Figure 14-9: nhận diện event muộn theo event time, đặt horizon hòa giải, cập nhật kết quả ngay trong pipeline và so sánh replay song song (consumer group/generation mới) với reset ứng dụng hiện có. Đã đối chiếu Kafka Streams 4.4 Reset Tool để ghi đúng phạm vi reset.
- Phần 12 về thứ tự cộng số thực là giải thích kỹ thuật bổ trợ cho bài; không gán nội dung này cho các trang sách được liệt kê ở trên.

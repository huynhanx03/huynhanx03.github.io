---
title: "Replay, backfill và dựng lại projection"
category: "Messaging"
tags: ["messaging", "replay", "backfill", "projection", "recovery"]
description: "Theo dõi cách dữ liệu lịch sử tạo projection mới, phối hợp snapshot với stream thay đổi, giữ phiên bản cũ để rollback và ngăn replay gửi lại side effect."
updated: 2026-11-04
translationKey: "messaging/replay-backfill-and-projection-rebuilds"
draft: false
---

Một cửa hàng muốn thay chỉ mục tìm kiếm để hỗ trợ tên sản phẩm, từ đồng nghĩa và xếp hạng mới. Bảng sản phẩm hiện tại chỉ giữ trạng thái mới nhất; luồng thay đổi có thể phát lại nhưng lịch sử có thời hạn lưu. Chỉ mục cũ vẫn đang phục vụ khách, còn ứng dụng mới cần dữ liệu của nhiều năm trước để tính lại các trường mới.

Đây là lúc cần **replay**, **backfill** hoặc **rebuild**. Ba từ này thường được dùng lẫn nhau, nhưng chúng trả lời ba câu hỏi khác nhau: ta chạy lại dữ liệu nào, lấp phần thiếu nào, và tạo lại trạng thái đích từ đâu? Ta sẽ dùng một chỉ mục tìm kiếm để theo dõi cả luồng ghi lẫn luồng đọc, rồi thêm một thay đổi nhỏ để kiểm tra khi nào có thể chuyển sang bản mới.

## 1. Projection là trạng thái được tính từ nguồn khác

Một **projection** là cấu trúc được tạo ra để phục vụ một kiểu đọc: chỉ mục tìm kiếm, cache, bảng tổng hợp hay materialized view. Nguồn chuẩn giữ dữ liệu hoặc sự kiện có thẩm quyền; projection áp dụng một phép biến đổi để tìm kiếm hoặc truy vấn nhanh hơn.

Thay đổi một sản phẩm đi qua **write path**: ứng dụng ghi dữ liệu nguồn, rồi các bước xử lý cập nhật chỉ mục. Khi khách tìm kiếm, truy vấn đi qua **read path**: hệ thống đọc chỉ mục và tạo kết quả trả về. Hình 13-1 trong DDIA dùng search index để chỉ ra hai đường này gặp nhau ở dữ liệu đã suy ra. Chỉ mục đổi mới không thay đổi dữ liệu gốc; nó đổi cách hệ thống chuẩn bị kết quả trước khi khách hỏi.

## 2. Replay, backfill và rebuild có phạm vi khác nhau

Trong bài này, ta dùng ba định nghĩa làm việc:

- **Replay**: đưa một khoảng dữ liệu đã lưu qua lại cùng một pipeline để tiếp tục xử lý hoặc tính lại output.
- **Backfill**: bổ sung dữ liệu còn thiếu cho một projection, khoảng thời gian, tenant hoặc trường mới. Backfill có thể dùng replay, snapshot, truy vấn nguồn hoặc kết hợp các cách đó.
- **Rebuild**: tạo một projection mới từ đầu hoặc từ một snapshot nhất quán, thường để sửa lỗi hoặc đổi mô hình dữ liệu.

Tên gọi giữa các đội có thể khác. Điều quan trọng là ghi rõ input range, output đích, checkpoint bắt đầu/kết thúc và liệu dữ liệu live có tiếp tục đi vào trong khi chạy hay không.

Một ví dụ cho thấy vì sao cần nói rõ quy ước: *Data Engineering Design Patterns* gọi mọi tác vụ xử lý dữ liệu quá khứ là backfill, kể cả khi dữ liệu đó đã được xử lý; tác giả lưu ý reprocessing và backfill vẫn có khác biệt kỹ thuật nhỏ. Trong bài này, các định nghĩa trên là cách dùng làm việc. Khi đọc nguồn khác, hãy xác nhận phạm vi thay vì suy ra chỉ từ tên gọi.

## 3. Lịch sử giúp projection tiến hóa theo yêu cầu mới

DDIA phân biệt stream processing, vốn phản ánh input mới vào derived view với độ trễ thấp, với batch processing, vốn xử lý lại lượng lớn dữ liệu đã tích lũy. Khi có thể chạy lại lịch sử, ta có thể tạo một mô hình dữ liệu khác thay vì chỉ thêm một field tùy chọn vào schema cũ.

Ví dụ, chỉ mục hiện tại lưu `name` và `category`; yêu cầu mới cần `normalized_name`, `search_terms` và `ranking_features`. Một projection mới có thể tính các trường này từ dữ liệu nguồn đã lưu. Nếu không còn dữ liệu cần thiết, code mới không thể tự dựng lại quá khứ.

## 4. Rebuild là một phép biến đổi có đầu vào và phiên bản

Để hiểu một projection, hãy viết nó như một hàm: `Projection = Transform_v(Inputs)`. `v` là phiên bản quy tắc; `Inputs` gồm các event hoặc snapshot, dữ liệu tham chiếu và cấu hình làm thay đổi kết quả.

Nếu cùng input, cùng phiên bản transform và cùng dữ liệu tham chiếu luôn cho cùng output, ta có thể chạy lại để khôi phục hoặc so sánh. Nếu code âm thầm gọi tỷ giá hiện tại, API bên ngoài hoặc đồng hồ hiện tại, hai lần replay có thể cho kết quả khác. Ghi lại những gì ảnh hưởng đến output: phiên bản transform, schema, từ điển, timezone, cấu hình và dữ liệu tham chiếu có phiên bản.

DDIA lưu ý rằng phép tính suy ra từ một log sự kiện có thể được thiết kế theo cách **deterministic** và **idempotent**: cùng lịch sử có thứ tự và cùng quy tắc sẽ cho cùng trạng thái, còn xử lý lại không tạo thêm một hiệu ứng ngoài ý muốn. Điều này dựa vào input và phép biến đổi ổn định; chỉ lưu event vào log không tự làm cho email hay lệnh gọi API bên ngoài an toàn khi chạy lại.

Phiên bản transform cũng là một phần của nghĩa dữ liệu. Khi `Transform_v2` sửa cách chuẩn hóa tên, không ghi đè chỉ mục v1 trong lúc đang tính; tạo output generation mới để biết record nào được tạo bằng quy tắc nào.

## 5. Chọn nguồn lịch sử trước khi chọn lệnh replay

Có hai loại nguồn thường dùng:

1. **Ảnh chụp trạng thái hiện tại**: phù hợp dựng một view của trạng thái bây giờ, nếu snapshot đủ trường.
2. **Log các thay đổi**: cần khi projection phụ thuộc vào thứ tự, lịch sử, thời điểm hoặc các transition đã xảy ra.

Snapshot mới nhất không trả lời mọi câu hỏi về quá khứ. Nếu tính lại số lượng tìm kiếm theo ngày hoặc giá trị tỷ giá tại thời điểm mua, trạng thái hiện tại không chứa đủ lịch sử để suy ra những kết quả đó. Ngược lại, nếu chỉ cần danh sách sản phẩm đang bán, snapshot hiện tại có thể đủ; xử lý từng event cũ là chi phí không cần thiết.

Hãy định nghĩa output cần đúng ở mốc nào: trạng thái hiện tại, trạng thái as-of một thời điểm, hay toàn bộ lịch sử chuyển đổi. Chọn input theo đúng câu hỏi ấy.

## 6. Retention đặt giới hạn cho việc dựng lại

“Replay từ đầu” chỉ có nghĩa nếu nguồn còn giữ dữ liệu đủ lâu. Trong Kafka, topic dùng chính sách `delete` có thể xóa segment cũ theo giới hạn thời gian hoặc dung lượng. Topic dùng `compact` giữ giá trị mới nhất theo key và có thể loại bỏ các trạng thái trung gian. Cấu hình `delete,compact` có thể áp dụng cả hai loại dọn dẹp.

Vì vậy, log đã compact có thể đủ để dựng trạng thái mới nhất cho mỗi sản phẩm nhưng không đủ để tái tạo mọi thay đổi đã xảy ra theo thời gian. Tombstone dùng để biểu thị xóa cũng có retention riêng; consumer đọc snapshot rất lâu có thể không còn thấy tombstone trước khi hoàn tất. Hãy xem retention của từng partition và chính sách tombstone trước khi hứa rằng một backfill có thể chạy lại.

Nếu lịch sử broker không đủ, lựa chọn là lấy snapshot từ nguồn chuẩn, dùng kho lịch sử khác, dựng một trạng thái gần đúng được nghiệp vụ chấp nhận, hoặc dừng và thay đổi yêu cầu. Tăng thời gian retention sau khi sự kiện đã bị xóa không khôi phục được các event cũ.

## 7. Ghép snapshot với stream mà không tạo khe hở

Khi cần trạng thái hiện tại và các thay đổi tiếp tục phát sinh, một snapshot đơn lẻ sẽ cũ ngay sau khi đọc xong. Ta cần một mốc nhất quán `H`: snapshot phản ánh nguồn tại `H`, còn stream thay đổi ghi nhận mọi cập nhật sau `H`.

Một quy trình thường dùng là:

1. Lấy snapshot nguồn cùng watermark/position do cơ chế CDC hoặc nguồn cấp.
2. Xây projection từ snapshot và ghi rõ generation cùng watermark `H`.
3. Đọc thay đổi sau `H` theo thứ tự, áp dụng vào generation đó cho đến khi bắt kịp live.
4. Nếu có vùng overlap, nhận diện event bằng ID/version để không áp dụng cùng thay đổi hai lần.

Nếu snapshot không có watermark đáng tin, bắt đầu đọc log sau một offset đoán có thể làm mất thay đổi; bắt đầu trước có thể giao lại một số event. Cần một quy tắc hợp nhất có thể phát hiện trùng và gap, không chỉ hai job chạy đồng thời.

## 8. Dữ liệu thời gian ngoài projection có thể làm replay khác đi

DDIA đưa ví dụ mua hàng bằng một đồng tiền trong khi giá được tính bằng đồng tiền khác. Luồng xử lý có thể hỏi dịch vụ tỷ giá mỗi lần, hoặc nhận stream cập nhật tỷ giá và giữ trạng thái cục bộ. Nếu replay giao dịch cũ hôm nay rồi lấy **tỷ giá hiện tại**, output khác với giá đã dùng lúc khách mua.

Hai cách đặt lookup này tạo ra hành vi vận hành khác nhau. Gọi dịch vụ tỷ giá đồng bộ trên mỗi giao dịch giúp hỏi giá đang có tại thời điểm đó, nhưng mỗi lần mua phải chờ một lời gọi mạng và phụ thuộc dịch vụ kia đang hoạt động. Nếu đã nhận các thay đổi tỷ giá trước và giữ chúng trong database cục bộ, bước xử lý có thể join purchase event với state tại chỗ thay vì gọi RPC. Đường xử lý thường ngắn hơn và ít bị gián đoạn bởi sự cố của dịch vụ tỷ giá; đổi lại, local state chỉ đúng theo những cập nhật nó đã nhận, nên cần nói rõ độ mới và cách bắt kịp.

Join này phụ thuộc thời gian: tỷ giá hiện tại không nhất thiết là tỷ giá đã áp dụng khi giao dịch xảy ra. Muốn tái dựng kết quả gốc, cần lưu giá trị tỷ giá đã dùng hoặc lưu lịch sử/version đủ để truy vấn theo thời điểm mua. Chuyển lookup sang stream không tự làm phép tính trở nên tái lập được.

Để tái tạo quyết định cũ, cần biết input nào đã được nhìn thấy tại thời điểm đó: tỷ giá, trạng thái tồn kho, cấu hình, model hay kết quả query. Có thể lưu giá trị tham chiếu đã dùng, version/as-of time, hoặc log kết quả query quan trọng. Chỉ lưu event mua hàng là chưa đủ nếu kết quả của nó còn phụ thuộc dữ liệu bên ngoài đã thay đổi.

Đây là lý do replay phải kiểm kê dependencies, không chỉ đọc lại message. Với phép tổng hợp theo thời điểm sự kiện, dùng event time hoặc mốc thời gian đã được ghi nhận; processing time của lần replay không phải thời gian nghiệp vụ của event. Bài [thứ tự theo thực thể và partition key](/vi/notes/messaging/event-ordering-partition-keys-and-concurrency/) phân biệt thêm thứ tự log, version và thời gian.

## 9. Tách projection rebuild khỏi side effect nghiệp vụ

Một event `PurchaseCompleted` có thể vừa cập nhật dashboard vừa kích hoạt gửi email hoặc gọi cổng thanh toán. Khi dựng lại dashboard, ta muốn tính lại projection; ta không muốn gửi lại biên nhận hoặc thu tiền lần nữa.

Tách hai nhiệm vụ thành các handler/output khác nhau: projection handler có thể chạy lại trên lịch sử, còn side-effect handler chỉ nhận công việc live theo trạng thái đã xác nhận. Nếu cùng pipeline cần phục vụ cả hai chế độ, truyền một chế độ replay rõ ràng và từ chối side effect không được phép; đừng dựa vào việc “hy vọng retry không chạm API”. Dùng event ID và idempotency key vẫn hữu ích, nhưng chúng không thay thế việc giới hạn mục tiêu của rebuild. Bài [Inbox, idempotency và side effect của consumer](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/) giải thích sâu hơn về chống lặp.

## 10. Ví dụ: xây chỉ mục sản phẩm v2 bên cạnh v1

Giả sử `catalog` là nguồn chuẩn; CDC ghi thay đổi vào topic `catalog-changes`. Chỉ mục `products-v1` phục vụ truy vấn hiện tại, còn `products-v2` cần thêm `normalized_name` và `search_terms`. Ta muốn v2 phản ánh nguồn tại watermark 8,000 rồi tiếp tục cập nhật tới live.

| Thành phần | Trạng thái ban đầu | Vai trò khi rebuild |
| --- | --- | --- |
| Bảng `catalog` | trạng thái hiện tại có thể đọc nhất quán | snapshot nền nếu lịch sử event không đủ |
| `catalog-changes` | log theo key sản phẩm | bắt các thay đổi sau watermark |
| `products-v1` | đang nhận truy vấn khách hàng | giữ phục vụ và là đường rollback |
| `products-v2` | chưa có hoặc đang ở generation mới | đích riêng cho `Transform_v2` |

`H = 8,000` chỉ là ví dụ minh họa. Trong hệ thống thật, watermark phải đến từ handshake snapshot/CDC hoặc cơ chế tương đương; không được đoán từ thời gian trên hai máy.

## 11. Tạo generation mới thay vì ghi đè chỉ mục đang dùng

Gán cho lần chạy một generation, chẳng hạn `products-v2-run-2026-11-02`. Lưu transform version, schema, nguồn, watermark đầu, thời gian bắt đầu và nơi ghi output. Nếu job lỗi giữa chừng, ta biết phần output nào thuộc lần chạy chưa hoàn tất.

Giữ v1 phục vụ truy vấn trong lúc v2 được tính. Một lỗi ở transform mới khi ghi đè dữ liệu đang phục vụ có thể vừa làm hỏng kết quả hiện tại vừa mất đường quay lại. Generation riêng biến rebuild thành một thay đổi có thể quan sát và kiểm tra.

Hộp ví dụ “Schema Migrations on Railways” trong DDIA dùng đường ray để diễn tả cách chuyển đổi này: khi đổi khổ ray, người ta có thể thêm ray thứ ba để tàu cũ và tàu mới cùng chạy trong thời gian chuyển tiếp; sau khi đoàn tàu đã đổi, ray cũ được tháo. Với dữ liệu, giữ view cũ và view mới cùng tồn tại, chuyển một nhóm nhỏ người đọc trước, theo dõi lỗi rồi tăng dần. Mỗi bước còn có thể quay lại view cũ, nhưng hai generation phải cùng tồn tại và được cập nhật trong một thời gian nên tốn thêm tài nguyên.

## 12. Dựng baseline từ snapshot hoặc từ lịch sử

Nếu `catalog-changes` giữ đủ lịch sử và `Transform_v2` cần từng transition, đọc lịch sử trong phạm vi cần thiết rồi áp dụng tuần tự theo key. Nếu log chỉ còn một phần, lấy snapshot nhất quán ở `H=8,000` để tạo trạng thái nền. Những event trước H chỉ cần phát lại nếu logic projection cần lịch sử chứ không chỉ trạng thái.

Khi một sản phẩm bị xóa, snapshot phải thể hiện nó không còn ở trạng thái hiện tại. Nếu snapshot xuất ra riêng danh sách sản phẩm còn tồn tại mà không có thông tin deletion/tombstone, một chỉ mục mới có thể vô tình giữ lại kết quả từ lần chạy trước. Generation mới giúp tránh trộn output cũ; snapshot và stream vẫn phải cùng mô tả trạng thái nguồn tại một mốc xác định.

## 13. Tiếp nhận live changes trong khi job lịch sử chạy

Sau khi ghi nhận `H`, đọc các thay đổi có vị trí lớn hơn H và lưu tạm hoặc áp dụng vào v2 theo đúng thứ tự. Chỉ mục v2 được xem là bắt kịp khi đã xử lý tới một watermark mới `C`, không chỉ vì job snapshot đã báo hoàn tất.

Nếu cùng một product update vừa nằm trong snapshot vừa được giao từ CDC, version check hoặc event ID giúp bỏ bản áp dụng lặp. Nếu v2 đang xử lý chậm hơn live, hãy đặt ngưỡng lag và giới hạn tốc độ backfill để nó không tranh hết CPU, IO hoặc quota với luồng đang phục vụ khách.

## 14. Backfill theo phạm vi có thể dừng và tiếp tục

Một backfill lớn nên chia theo partition, tenant, khóa hoặc khoảng thời gian. Với mỗi phần, lưu cursor bắt đầu/kết thúc, số record đọc/ghi, lỗi, version transform và trạng thái. Sau crash, tiếp tục từ vị trí đã xác nhận an toàn thay vì đoán job đã đi tới đâu.

Thao tác ghi output cần chịu được chạy lại một phần. Với search index, upsert theo `product_id` và chỉ nhận version mới hơn có thể làm cùng input tạo cùng trạng thái đích. Nếu transform tạo một bản ghi mới mỗi lần chạy, hãy có khóa duy nhất/generation để retry không nhân đôi output.

Checkpoint phải biểu diễn phần việc đã hoàn tất, không phải phần đã được lấy khỏi broker. Nếu ghi output chưa bền mà cursor đã tiến, event có thể bị bỏ qua; nếu output bền mà checkpoint chưa tiến, event có thể chạy lại. Lựa chọn thứ tự nào cũng cần idempotency hoặc transaction phù hợp ở đúng ranh giới.

## 15. Xác nhận projection mới trước khi chuyển người đọc

Một job “đã đọc hết” chưa chứng minh index đúng. So sánh số lượng theo trạng thái và phân vùng, kiểm tra sản phẩm bị xóa, đối chiếu một mẫu key với nguồn chuẩn, chạy các truy vấn quan trọng, kiểm tra version mới nhất và đo khoảng cách watermark của v2 với live. Row count giống nhau không phát hiện được nội dung sai ở từng record.

Sau đó có thể chạy **shadow read**: thực hiện cùng truy vấn trên v1 và v2, nhưng chỉ trả kết quả v1 cho khách; đo chênh lệch để điều tra. Nếu hợp đồng và sai số đã được xác định, chuyển một phần traffic sang v2 rồi tăng dần. Giữ v1 cho tới khi v2 qua tiêu chí ổn định và rollback không còn cần thiết. Bài về correctness của dataflow sẽ đi sâu hơn vào xác minh end-to-end.

## 16. Replay lịch sử bằng cùng engine cần đúng khái niệm thời gian

DDIA mô tả một hướng thống nhất batch và stream: phát lại dữ liệu cũ qua cùng engine xử lý stream đang dùng cho dữ liệu mới. Chương gọi yêu cầu về output là **exactly-once semantics**: sau retry do lỗi, kết quả phải tương đương một lần chạy không gặp lỗi; output dở dang của task thất bại không được làm thành kết quả cuối. Đây là yêu cầu về tính toán và ranh giới output của engine, không phải lời hứa rằng một email hay lệnh ghi vào hệ thống bên ngoài sẽ chỉ xảy ra một lần. Khi làm vậy, stream engine cần đầu vào đủ lịch sử và cửa sổ thời gian phải dựa trên **event time** thay vì thời gian máy đang replay. Nếu dùng processing time, dữ liệu năm ngoái được chạy hôm nay sẽ rơi vào cửa sổ của hôm nay.

Không phải ứng dụng nào cũng cần chung một engine. Điều cần giữ là hai phép tính lịch sử và live có semantics tương thích: cùng logic, hoặc có khác biệt được ghi rõ và kiểm chứng. Nếu khác code, schema hay thời gian, output có thể không còn so sánh được.

## 17. Ví dụ Kafka Streams là công cụ cụ thể, không phải quy tắc chung

Kafka Streams 4.4 có Application Reset Tool để đưa input offsets về vị trí chọn và xóa internal topics theo quy trình reset. Tài liệu yêu cầu dừng mọi instance trước; khuyến nghị chạy `--dry-run` để xem thay đổi. Công cụ này **không** reset output topics downstream và **không** tự xóa local state trên mọi máy.

Vì vậy, reset một application ID không đồng nghĩa mọi output đã sạch để rebuild. Cần biết consumer downstream đang đọc output nào, state local còn ở đâu, và dữ liệu nào sẽ bị xóa hoặc phát lại. Đây là hành vi của Kafka Streams 4.4; các framework khác có cơ chế và ranh giới riêng.

## 18. Đổi một điều kiện, khả năng rebuild cũng đổi

Trong ví dụ sản phẩm, giả sử log `catalog-changes` còn đủ từ trước khi tạo `normalized_name`. Ta có thể phát lại lịch sử qua `Transform_v2`, giữ v1 cho người dùng, rồi so sánh và chuyển dần.

Đổi điều kiện: log đã compact và chỉ còn trạng thái mới nhất theo product key; các đổi tên cũ đã bị dọn. Nếu v2 chỉ cần danh sách sản phẩm hiện tại, snapshot `catalog` vẫn có thể tạo chỉ mục hiện tại. Nhưng nếu `search_terms` phải phản ánh từ đồng nghĩa và cách đặt tên tại thời điểm giao dịch cũ, lịch sử bị mất thì không thể khôi phục kết quả đó từ trạng thái mới nhất. Phải tìm archive/snapshot versioned khác hoặc chấp nhận thay đổi mục tiêu. Retention không phải chi tiết vận hành bên lề; nó quyết định loại câu hỏi nào hệ thống còn trả lời được.

## 19. Tự kiểm tra: replay có gửi lại email không?

Một pipeline nhận `PurchaseCompleted`, cập nhật projection doanh thu và gọi email service để gửi biên nhận. Đội ngũ muốn sửa công thức projection rồi replay ba tháng lịch sử. Làm sao tránh gửi lại email, và điều gì cần kiểm tra trước khi bắt đầu?

**Lời giải:** Tạo một luồng rebuild chỉ cập nhật projection, hoặc dùng chế độ replay chặn email handler; không coi event lịch sử là lệnh gửi email mới. Nếu email được phép phát lại trong một trường hợp nghiệp vụ riêng, cần idempotency key ổn định và quy tắc rõ về người nhận/kết quả trước đó. Trước khi chạy, kiểm tra nguồn có đủ lịch sử và các dữ liệu tham chiếu để cho cùng kết quả; cố định phiên bản transform và watermark; ghi generation/checkpoint; thử output trên một phạm vi nhỏ; và xác nhận nguồn output v2 không làm downstream side effect chạy ngoài ý muốn.

## Tóm lại: tái xử lý là một lần triển khai có dữ liệu lịch sử

Replay chạy lại input đã lưu; backfill lấp một phạm vi thiếu; rebuild tạo lại projection. Muốn kết quả đáng tin, hãy chọn đúng nguồn và mốc snapshot, giữ lịch sử đủ lâu, phiên bản hóa phép biến đổi, ghi nhận mọi input bên ngoài ảnh hưởng output, cô lập side effect, và chạy output mới bên cạnh bản đang phục vụ. Chỉ chuyển read path khi v2 đã bắt kịp, được so sánh với nguồn và có đường rollback rõ.

## Nguồn đọc và phạm vi

- *Designing Data-Intensive Applications*, 2nd edition, chương 13, “A Philosophy of Streaming Systems”, PDF tr. 563–608. W186 tập trung vào cách phép tính từ log có thể deterministic/idempotent khi giữ input và quy tắc ổn định (tr. 565), reprocessing lịch sử để tiến hóa derived views (tr. 569–570), việc dữ liệu suy ra gặp read path (tr. 579–581), và input thời gian phụ thuộc như tỷ giá. Hộp “Schema Migrations on Railways” ở tr. 569 dùng việc đổi khổ đường ray để minh họa quá trình chuyển đổi song song, tăng dần và có thể quay lại. Các phần unbundling/data integration được nối với W183; batch/stream model với W192; API/event integration với W188; correctness và end-to-end guarantees với W198.
- *Data Engineering Design Patterns*, Chương 1, footnote 2, PDF tr. 35: tác giả dùng “backfill” rộng cho mọi tác vụ xử lý dữ liệu quá khứ, dù đã được xử lý trước đó hay chưa; lưu ý có khác biệt kỹ thuật nhỏ với reprocessing.
- [Apache Kafka 4.4: Topic Configs](https://kafka.apache.org/44/configuration/topic-configs/): retention, `cleanup.policy`, log compaction và tombstone retention.
- [Apache Kafka 4.4: Kafka Streams Application Reset Tool](https://kafka.apache.org/44/streams/developer-guide/app-reset-tool/): phạm vi input offsets, internal topics, output topics và local state trong reset.
- [Transaction Kafka và ranh giới exactly-once](/vi/notes/messaging/kafka-transactions-and-exactly-once-boundaries/): ranh giới transaction Kafka; không suy rộng nó ra email, database hoặc API bên ngoài.
- [Outbox, CDC và xuất bản event](/vi/notes/messaging/outbox-cdc-and-event-publication/): nguồn thay đổi và handoff snapshot/CDC.
- [Inbox, idempotency và side effect của consumer](/vi/notes/messaging/consumer-idempotency-inbox-and-side-effects/): nhận diện delivery lặp và bảo vệ tác dụng nghiệp vụ.
- [Thứ tự theo thực thể và partition key](/vi/notes/messaging/event-ordering-partition-keys-and-concurrency/): thứ tự log, key và version khi các event phụ thuộc nhau.

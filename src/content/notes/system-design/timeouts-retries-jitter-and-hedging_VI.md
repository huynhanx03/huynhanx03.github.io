---
title: "Timeout, retry, jitter và hedging: giữ request trong ngân sách"
category: "System Design"
tags: ["system-design", "timeout", "deadline", "retry", "jitter", "hedging", "idempotency"]
description: "Theo một lệnh đặt chỗ qua ba tầng service để hiểu deadline đầu-cuối, retry amplification, idempotency và hedged request."
updated: 2026-11-17
translationKey: "system-design/timeouts-retries-jitter-and-hedging"
draft: false
---

Một khách hàng đặt giữ chiếc vé cuối cùng. API Gateway gọi Checkout, Checkout gọi Inventory, rồi Inventory ghi vào kho dữ liệu. Nếu kho chậm, cả ba tầng có thể chờ. Khi một tầng timeout rồi tự gửi lại, số lời gọi ở phía dưới có thể tăng nhanh hơn người gọi tưởng. Lệnh đầu tiên thậm chí có thể đã ghi thành công dù response bị mất; một lần gửi lại thiếu định danh ổn định có thể giữ vé lần thứ hai.

Ta cần trả lời hai câu khác nhau: người gọi nên chờ đến khi nào, và nếu chưa nhận được kết quả thì có thể gửi lại thao tác hay không? Timeout đặt giới hạn cho việc chờ. Retry tạo thêm một lần thực thi. Hai quyết định này phải cùng nằm trong ngân sách của một request và trong hợp đồng an toàn của thao tác.

## 1. Vì sao request chậm cũng chiếm tài nguyên

Một lời gọi đồng bộ không chỉ tốn CPU lúc service thực thi. Trong khi chờ dependency, request có thể giữ worker, bộ nhớ, connection, slot trong pool và chỗ trong hàng đợi. Nếu một dependency chậm từ 100 ms lên 2 giây, cùng một lượng request đến có thể giữ tài nguyên lâu hơn nhiều. Hàng đợi lớn dần, response chậm thêm, client timeout rồi gửi lại; tải do retry tiếp tục chiếm tài nguyên của dependency đang yếu.

Ở quy mô nhỏ, hiện tượng này trông như vài request lỗi riêng lẻ. Khi mọi request cùng đợi một dependency chậm, các lỗi tạo thành vòng phản hồi: chậm làm giữ nhiều tài nguyên; thiếu tài nguyên lại làm chậm. Chương 11 của *Building Microservices* mô tả một downstream ít quan trọng trả lời chậm làm cạn worker và khiến toàn trang web ngừng phục vụ. Kết nối có timeout vẫn chưa đủ nếu caller có thể chờ vô hạn để lấy worker từ pool.

### Một sự cố chậm biến pool thành điểm nghẽn

Newman mô tả một website rao vặt đang dần thay các ứng dụng cũ. Hình 11-1 vẽ ứng dụng mới nhận request bên ngoài rồi chuyển tiếp tới ba hệ thống cũ. Ở giờ cao điểm, website xử lý khoảng 6.000–7.000 request/giây; phần lớn traffic được reverse proxy cache, nhưng tìm kiếm sản phẩm — phần quan trọng nhất — thường phải đi trọn vòng tới server. Một hệ thống quảng cáo cũ, phục vụ dưới 5% khách hàng và còn ít doanh thu hơn, bắt đầu phản hồi chậm thay vì ngừng hẳn.

Đường lỗi diễn ra theo từng bước:

1. Worker gửi lời gọi HTTP tới hệ thống quảng cáo và bị giữ trong lúc chờ timeout của lời gọi đó.
2. Request mới tiếp tục đến nhưng phải chờ lấy worker từ pool. Thư viện có timeout cho bước chờ này, nhưng mặc định nó bị tắt.
3. Các lời gọi outbound dùng chung một HTTP pool, nên service chậm chiếm worker mà những hệ thống khỏe khác cũng cần. Ứng dụng vẫn tiếp tục gửi traffic tới dependency đã được nhận ra là không khỏe.
4. Theo lời kể trong sách, mức thường thấy khoảng 40 kết nối đồng thời tăng lên gần 800 trong năm phút. CPU các node ứng dụng vọt tới 100% và cả website ngừng phục vụ.

Con số này mô tả sự cố của nhóm tác giả, không phải ngưỡng chung để cấu hình pool. Bài học là phải giới hạn cả thời gian gọi dependency lẫn thời gian chờ lấy tài nguyên; một timeout ở phía sau pool không tự giới hạn hàng chờ ở phía trước nó.

## 2. Timeout nói caller đã ngừng chờ, không nói thao tác đã dừng

Trong mạng bất đồng bộ, client không thể phân biệt chắc chắn các trường hợp sau chỉ bằng việc không nhận được response:

- request chưa tới server;
- request đang nằm trong hàng đợi;
- server đang xử lý;
- server đã commit thay đổi nhưng response bị trễ hoặc thất lạc;
- server đã dừng trước khi xử lý.

DDIA nhấn mạnh rằng khi timeout xảy ra, request vẫn có thể đang trên đường tới server. TCP có thể xác nhận kernel phía nhận đã nhận byte, nhưng điều đó không chứng minh ứng dụng đã xử lý hay commit nghiệp vụ. Muốn biết thao tác đã hoàn thành đến đâu, ta cần phản hồi ở tầng ứng dụng, trạng thái có thể tra cứu hoặc một giao thức phù hợp.

Vì vậy, timeout của lệnh giữ vé thường tạo trạng thái **chưa rõ kết quả**, không tự biến thành **thất bại nghiệp vụ**. Caller có thể quyết định không chờ nữa, nhưng quyết định ấy không thu hồi được công việc đã rời process. Bài [Lỗi, đồng hồ và các bảo đảm trong hệ thống phân tán](/vi/notes/system-design/distributed-failures-clocks-and-guarantees/) đi sâu hơn vào bất định này.

## 3. Phân biệt timeout của một lần gọi với deadline của cả request

Các giới hạn thời gian có phạm vi khác nhau:

| Giới hạn | Bắt đầu và kết thúc ở đâu? | Câu hỏi được trả lời |
| --- | --- | --- |
| Connection timeout | Khi thiết lập kết nối tới một peer | Mất bao lâu để mở kết nối trước khi bỏ cuộc? |
| Attempt timeout | Trong một lần gửi RPC cụ thể | Lần gửi này được chờ tối đa bao lâu? |
| Request deadline | Từ lúc request gốc bắt đầu đến lúc caller cần có kết quả | Toàn bộ request còn bao nhiêu thời gian để hoàn tất? |
| Pool/queue wait limit | Khi chờ worker, connection hoặc slot | Ta có chấp nhận giữ request trong hàng đợi này không? |

Một deadline tổng không nên bị thay thế bằng timeout mới mỗi lần đi qua service. Nếu Checkout dùng 2 giây, rồi Inventory lại đặt timeout mới 2 giây, request gốc có thể tiêu thụ gần 4 giây cộng thêm queueing và xử lý. Retry còn làm thời gian dài thêm nếu mỗi attempt được cấp lại toàn bộ khoảng chờ.

Attempt timeout thường là một giới hạn con: thời gian chờ một lần thử không được vượt quá thời gian còn lại của request. Nếu request còn 120 ms, không có ích khi khởi chạy một attempt được cấu hình chờ 1 giây. Lớp gọi cần xét deadline còn lại trước khi bắt đầu thêm công việc.

## 4. Một deadline chung đi theo cây lời gọi

Đặt deadline ở ranh giới request, rồi truyền thời gian còn lại xuống các dependency. Mỗi service trừ thời gian đã tiêu tốn và dành đủ khoảng cho bước xử lý, dựng response, truyền response về và cleanup. Request con không nên nhận một khoảng thời gian mới dài hơn request cha.

Có thể biểu diễn lựa chọn attempt tiếp theo như sau:

**thời gian chờ attempt = nhỏ hơn giữa giới hạn của attempt và thời gian còn lại của request sau khi trừ phần cần để hoàn tất response.**

Ví dụ request có deadline 800 ms. Gateway đã dùng 90 ms để xác thực; Checkout dùng 140 ms để đọc giỏ hàng. Khi gọi Inventory, chỉ còn 570 ms trước hạn tổng. Nếu Inventory thử một dependency trong 300 ms rồi chờ backoff 100 ms, nó chỉ được phép gửi attempt nữa nếu thời gian còn lại vẫn đủ cho lần gọi và cho Checkout/Gateway trả kết quả. Không cộng thêm 800 ms mới ở Inventory.

Deadline có thể được truyền dưới dạng deadline theo hợp đồng của RPC hoặc thời lượng còn lại, tùy protocol. Không so sánh giá trị monotonic clock giữa hai máy: đồng hồ monotonic dùng để đo thời lượng trên một máy, còn giao thức truyền deadline phải xử lý ranh giới đồng hồ và thời gian trên mạng. [Bài gRPC về deadline và cancellation](/vi/notes/network/grpc-deadlines-cancellation-and-retries/) bàn sâu vào cách áp dụng trong gRPC.

## 5. Chọn timeout từ mục tiêu và phép đo, không lấy một con số cho mọi request

Timeout quá dài giữ worker và connection lâu sau khi request đã hết giá trị với caller. Timeout quá ngắn tạo false timeout: dependency có thể hoàn tất ngay sau đó, nhưng client đã retry; nếu nhiều client cùng làm vậy, số request tăng đúng lúc backend đang chậm.

Một cách bắt đầu là xác định mục tiêu latency và tỷ lệ false timeout người dùng có thể chấp nhận, rồi xem percentile latency của dependency. AWS Builders’ Library mô tả cách chọn percentile tương ứng với mức false timeout mong muốn trong môi trường của họ, đồng thời lưu ý phải cộng đến độ trễ mạng thực tế, các đợt tăng latency nhỏ và khác biệt vùng địa lý. Đây là điểm xuất phát để đo, không phải công thức áp dụng nguyên xi cho mọi hệ thống.

Hãy xác nhận timeout thật sự bao trùm công việc cần giới hạn. Một socket option có thể không bao gồm DNS lookup, TLS handshake hoặc chờ connection pool. Nếu timeout chỉ bắt đầu sau khi kết nối đã được tái sử dụng, các lần khởi động hoặc deploy mới có thể gặp latency khác hẳn. Phân bố latency, traffic mix, kích thước request và mục tiêu người dùng đều có thể làm lựa chọn cần thay đổi.

## 6. Retry là một lần yêu cầu thực thi nữa

Retry hữu ích khi lỗi có khả năng chỉ tạm thời: một packet rơi, một replica vừa được thay thế, một kết nối bị ngắt hoặc một service bị throttle trong thời gian ngắn. Nếu lần đầu thất bại trước khi thao tác có hiệu lực, lần gửi sau có thể thành công.

Nhưng từ phía caller, một timeout không cho biết lần đầu đã thất bại trước khi có side effect hay chưa. Retry có thể gửi lại cùng lệnh trong lúc bản đầu vẫn đang chạy, hoặc sau khi bản đầu commit nhưng response chưa về. Vì thế, hãy tách ba điều:

1. caller có nhận được response đúng hạn không;
2. server có nhận và xử lý attempt không;
3. business effect đã được commit hay chưa.

Một thao tác retry được phải có cả lý do lỗi phù hợp lẫn hợp đồng xử lý lặp an toàn. “Lỗi mạng” tự nó chưa trả lời được hai câu hỏi này.

## 7. Vì sao retry có thể biến chậm thành quá tải

Retry đòi thêm thời gian và công việc từ service được gọi. Khi lỗi do một sự cố ngắn và tải còn dư, lần thử thêm có thể tăng xác suất thành công. Khi backend đang quá tải, retry lại đưa thêm request vào đúng hàng đợi đã quá dài. Backend mất tài nguyên xử lý request sắp timeout, những request đó lại retry, khiến nó càng khó phục hồi.

Một con số đơn giản cho thấy hướng khuếch đại. Giả sử 1.000 request mỗi giây, trong đó 2% timeout. Nếu mỗi timeout retry một lần, backend nhận thêm tối đa 20 attempt mỗi giây cho nhóm ấy. Nếu tải tăng khiến tỷ lệ timeout thành 10%, retry tạo thêm 100 attempt mỗi giây. Nếu request đang quá tải cũng được retry tiếp mà không giới hạn, phần “cố gắng giúp” trở thành một nguồn tải mới.

Retry không tạo thêm capacity. Nó chuyển chi phí và xác suất thành công giữa caller với callee. Quyết định retry phải xét tình trạng tải và chi phí của lần thử, chứ không chỉ nhìn mã lỗi.

## 8. Retry ở nhiều tầng nhân số lời gọi xuống dependency

Giả sử một request đi qua Gateway → Checkout → Inventory → Stock Store. Mỗi tầng cho phép **một retry**, tức tối đa hai attempt cho lời gọi con mỗi khi tầng đó được gọi. Nếu lỗi truyền ngược lên và mỗi tầng đều bắt đầu lại lời gọi con, số attempt tại leaf bị nhân:

**số attempt tối đa ở leaf = tích số attempt của từng tầng.**

Ba tầng, mỗi tầng có 2 attempt, có thể tạo:

| Ranh giới lời gọi | Số attempt tối đa trong một request gốc |
| --- | ---: |
| Gateway → Checkout | 2 |
| Checkout → Inventory | 2 × 2 = 4 |
| Inventory → Stock Store | 2 × 2 × 2 = 8 |

Ta có 8 lần gọi tới Stock Store, dù người dùng chỉ gửi một request. Tính cả các cạnh trong cây lời gọi, ví dụ này có thể tạo 2 + 4 + 8 = 14 RPC nội bộ.

Nếu mỗi tầng cho ba retry ngoài attempt đầu tiên thì mỗi tầng có bốn attempt: database có thể nhận 4³ = 64 attempt cho cùng thao tác gốc. Vì vậy, Google SRE khuyến nghị nhìn retry ở toàn stack và tránh để mọi tầng tự nhân số lần thử. Thường nên chọn một tầng làm nơi quyết định retry, trừ khi mỗi tầng có một lý do rõ ràng và cùng chia sẻ deadline, giới hạn tải và identity của thao tác.

## 9. Theo một lần giữ vé qua ba tầng retry

Giả sử khách gửi POST giữ một vé cho giỏ C-52. Inventory Store ban đầu còn một vé. Request có deadline tổng 2.500 ms. Gateway retry Checkout một lần; mỗi lần Checkout gọi Inventory có thể retry một lần; mỗi lần Inventory gọi Stock Store cũng có thể retry một lần. Mỗi attempt ở Store timeout sau 180 ms và mỗi lần retry chờ 25 ms. Để phép tính dễ kiểm tra, bỏ qua xử lý và network overhead; đây là mô hình thời gian caller quan sát, không phải benchmark.

| Thời điểm | Việc xảy ra |
| ---: | --- |
| 0 ms | Lần gọi đầu tiên tới Store bắt đầu. |
| 180 ms | Caller timeout. Store có thể chưa làm gì, vẫn đang xử lý, hoặc đã ghi giữ vé nhưng response bị mất. |
| 205 ms | Inventory gửi attempt thứ hai. |
| 385 ms | Attempt thứ hai cũng timeout; Inventory trả kết quả chưa rõ lên Checkout. |
| 410 ms | Checkout retry lời gọi Inventory; Store nhận attempt thứ ba. |
| 615 ms | Sau timeout và backoff, Store nhận attempt thứ tư. |
| 795 ms | Lần gọi Inventory thứ hai cũng hết hạn; Checkout trả lỗi lên Gateway. |
| 820 ms | Gateway retry Checkout; Store nhận attempt thứ năm. |
| 1.025 ms | Store nhận attempt thứ sáu sau backoff. |
| 1.205 ms | Inventory invocation này hết hạn; Checkout thử Inventory lần cuối trong invocation Checkout thứ hai. |
| 1.230 ms | Store nhận attempt thứ bảy. |
| 1.435 ms | Store nhận attempt thứ tám. |
| 1.615 ms | Attempt thứ tám timeout; Gateway trả lỗi trước deadline 2.500 ms. |

Có tám attempt hướng tới Store và bảy khoảng nghỉ 25 ms: 8 × 180 + 7 × 25 = 1.615 ms thời gian caller chờ theo giả định. Request gốc vẫn dùng một deadline 2.500 ms; mỗi tầng không được bắt đầu lại đồng hồ 2.500 ms của riêng nó. Nếu latency của attempt tăng hoặc còn queueing, deadline chung có thể từ chối một retry trước khi gửi.

Mốc timeout không khẳng định Store đã dừng làm việc. Attempt đầu có thể vẫn đang chạy khi attempt hai tới. Vì vậy, số công việc thật sự cùng tồn tại có thể cao hơn điều ta suy ra từ bảng thời gian; bảng chỉ đếm request mà caller đã gửi và thời gian caller chờ.

Giờ chỉ đổi một điều kiện: mỗi attempt ở Store mất 400 ms thay vì 180 ms; deadline 2.500 ms và backoff 25 ms giữ nguyên. Nếu chạy đủ cây retry, caller sẽ phải chờ 8 × 400 + 7 × 25 = 3.375 ms. Deadline chung chặn request ở t=2.500 ms: năm attempt đã timeout, attempt thứ sáu bắt đầu ở t=2.125 ms nhưng vẫn còn chạy khi deadline đến. Gateway không bắt đầu attempt thứ bảy. Nó gửi cancellation xuống dưới, nhưng kết quả của attempt thứ sáu vẫn chưa rõ nếu Store không xác nhận đã dừng hoặc trạng thái reservation chưa được tra cứu.

## 10. Side effect cần identity ổn định qua mọi lần thử

Giả sử attempt đầu đã commit việc giữ vé rồi response bị mất ở Store. Nếu attempt hai được xem là lệnh mới, Store có thể trừ tồn kho lần nữa hoặc tạo thêm reservation. Caller không thể sửa sự mơ hồ đó bằng cách đổi timeout.

Một API có thể nhận idempotency key đại diện cho **một ý định nghiệp vụ**, chẳng hạn <code>reserve-cart-C52</code>. Gateway, Checkout và Inventory giữ nguyên key ấy qua tất cả retry. Store lưu key cùng kết quả hoặc trạng thái xử lý; khi nhận lại key đã biết, nó trả kết quả cũ hoặc trạng thái đang xử lý thay vì tạo reservation thứ hai.

Để chống cả hai request đồng thời, nơi thực hiện side effect phải kiểm tra key bằng phép nguyên tử phù hợp. Nếu ghi reservation và ghi dedup key ở hai transaction rời nhau, crash giữa hai lần ghi vẫn tạo cửa sổ duplicate. Cùng một key nhưng payload nghiệp vụ khác nên bị từ chối hoặc đưa vào xử lý xung đột, không âm thầm biến thành lệnh mới.

Idempotency bảo vệ effect mà receiver kiểm soát; nó không tự bảo đảm mọi side effect đều xảy ra đúng một lần. Nếu Store gọi sang payment provider hoặc gửi email rồi crash trước khi ghi kết quả, cần identity và cơ chế đối soát ở ranh giới đó nữa. Không tạo key mới cho mỗi attempt nếu mục tiêu là nhận diện các lần thử thuộc cùng một ý định.

*Building Microservices* minh họa điều này bằng lệnh cộng điểm cho tài khoản. Payload chỉ có `amount=100` không đủ để nhận ra hai lần gửi có phải cùng một ý định hay không: chạy hai lần sẽ cộng 200 điểm. Thêm mã đơn hàng như `forPurchase=4567` giúp points bank ghi nhận tối đa một lần cộng điểm cho đơn đó. Trong xử lý event, nhiều worker có thể nhìn thấy cùng một event hoặc broker giao lại message; định danh cần gắn với thao tác nghiệp vụ cụ thể. Idempotency của thao tác không có nghĩa toàn bộ service hay mọi lần gọi giống hệt nhau: log vẫn có thể ghi từng attempt và response time riêng. HTTP định nghĩa một số method như GET và PUT theo ngữ nghĩa idempotent, nhưng handler phải giữ đúng ngữ nghĩa ấy; dùng method name không tự tạo ra bảo đảm.

## 11. Chỉ retry khi cả lỗi lẫn thao tác cho phép

Trước khi retry, cần trả lời hai câu:

- **Lỗi này có khả năng tự hết không?** Timeout ngắn hoặc throttling có thể tạm thời; request sai cấu trúc hay thiếu quyền thường không tự sửa khi gửi nguyên vẹn lại. Mã HTTP chỉ là tín hiệu theo contract: eventual consistency hoặc API riêng có thể làm quy tắc khác đi.
- **Nếu lệnh đã được thực hiện, gửi lại có an toàn không?** Một lần đọc thường ít rủi ro về state, nhưng vẫn tiêu tốn capacity. Tạo reservation, trừ tiền hay gửi lời mời có side effect và cần idempotency hoặc trạng thái có thể tra cứu.

Một timeout sau khi gửi lệnh ghi nên chuyển thành trạng thái như UNKNOWN/đang xác minh, rồi tra cứu theo business identity hoặc retry với cùng idempotency key theo contract. Không biến “chưa biết” thành “chưa làm” chỉ để UI có câu trả lời gọn hơn. Lỗi nghiệp vụ như “không đủ vé” khác lỗi transport và thường không được retry tự động.

## 12. Backoff và jitter giãn các lần retry theo thời gian

Nếu hàng nghìn client cùng timeout ở một thời điểm, cùng chờ đúng 100 ms rồi cùng retry, server lại nhận một đợt request đồng bộ. **Backoff** tăng khoảng chờ sau mỗi lần thất bại; một dạng exponential backoff dùng:

**delay cơ sở lần n = nhỏ hơn giữa cap và base × 2^(n−1).**

Exponential backoff có cap để thời gian chờ không tăng vô hạn. Nhưng nếu tất cả client cùng chờ đúng thời gian đã cap, chúng vẫn có thể tạo các đợt tải đều đặn. **Jitter** thêm ngẫu nhiên, ví dụ chọn delay trong khoảng từ 0 đến delay cơ sở, giúp các client rải request ra nhiều thời điểm hơn. Đây là một cách triển khai phổ biến, không phải công thức duy nhất.

Jitter giảm tương quan giữa các retry; nó không làm một request an toàn hơn, không giảm tổng số attempt tối đa và không tạo thêm thời gian cho deadline. Nếu server trả thời điểm thử lại theo contract, client nên kết hợp hướng dẫn ấy với giới hạn, jitter phù hợp và deadline còn lại. AWS Builders’ Library và Google SRE giải thích lý do dùng randomized exponential backoff và vì sao retry đồng bộ có thể khuếch đại outage.

## 13. Giới hạn retry ở từng request và trên toàn service

Mỗi request cần số attempt tối đa và deadline. Nhưng khi toàn service gặp lỗi, giới hạn mỗi request vẫn cho phép hàng triệu request cùng dùng hết số retry. Một **retry budget** theo process, tenant hoặc service đặt trần tổng số retry trong một khoảng tải; khi hết token, request mới có thể fail sớm thay vì đổ thêm tải xuống dependency.

Retry budget không thay thế rate limit hay capacity planning; nó giới hạn phần tải do client tự sinh thêm. Đo rõ số logical request và số attempt để nhận ra lúc tỷ lệ retry đang tăng. Giới hạn phải tính attempt đầu hay chỉ tính retry cho nhất quán: “ba lần thử” có nghĩa thường là một lần đầu cộng hai lần retry, nhưng SDK có thể đặt tên khác.

Nếu operation chưa đủ thời gian để có khả năng hoàn tất, đừng retry chỉ vì còn một token. Nếu backend trả dấu hiệu overload, fail fast, giảm tải hoặc degrade có thể hữu ích hơn tiếp tục thử. Circuit breaker và bulkhead xử lý lớp cô lập lỗi khác; chúng được đi sâu ở bài kế tiếp của topic.

## 14. Hedging giảm đuôi latency bằng một request song song có trì hoãn

Retry đợi attempt trước trả lỗi hoặc timeout rồi mới gửi lại. **Hedged request** bắt đầu bằng một replica, sau đó gửi cùng phép đọc tới replica khác nếu replica đầu vượt một ngưỡng latency. Caller dùng kết quả hợp lệ tới trước và gửi cancellation cho các request còn lại. Mục tiêu là tránh để một replica bất thường giữ cả request gốc chờ đến hết deadline.

Dean và Barroso mô tả cách gửi hedge khi request chính vượt percentile latency dự kiến, thay vì gửi bản sao ngay lập tức. Trong benchmark Bigtable của bài báo, việc hedge sau 10 ms cho phép lấy 1.000 key trên 100 máy với p99.9 giảm từ 1.800 ms xuống 74 ms, trong khi số request tăng 2%. Đây là kết quả của benchmark cụ thể, không phải lời hứa cho một dịch vụ bất kỳ. Kết quả còn phụ thuộc việc các replica có độ trễ bất thường độc lập đủ mức và thao tác có thể chạy trên bản sao tương đương.

Hedging tiêu ngân sách cùng request: nó không được mở một deadline mới. Chỉ đặt ngưỡng sau khi hiểu phân bố latency theo loại thao tác và khả năng chịu thêm tải. Nếu hệ thống đang quá tải toàn cục, gửi thêm bản sao có thể làm vấn đề nặng hơn thay vì chữa tail latency.

## 15. Hủy hedge không phải rollback

Khi một replica trả lời trước, caller có thể hủy request còn lại để giảm công việc thừa. Nhưng cancellation là tín hiệu “không cần kết quả này nữa”; nó không chứng minh server đã nhận tín hiệu, đã dừng xử lý hoặc đã rollback side effect. Nếu lệnh đã commit trước khi cancellation tới, effect vẫn tồn tại.

Vì thế hedge phù hợp nhất với phép đọc trên các replica trả kết quả tương đương và có thể hủy công việc thừa. Với write, hai replica có thể cùng áp dụng thay đổi; chỉ cân nhắc khi receiver có idempotency hoặc cơ chế concurrency-safe phù hợp. Cùng một idempotency key là cần thiết nhưng chưa đủ nếu hai request đua nhau và receiver không dedupe nguyên tử.

Bài báo về hedging cũng mô tả tied requests: các server trao đổi trạng thái để một server có thể bỏ hoặc hạ ưu tiên bản sao còn đang xếp hàng. Cách này giảm phần việc trùng tốt hơn cancellation chỉ từ client, nhưng vẫn có khoảng race trước khi thông báo đến. Đừng tính rằng cancellation làm mất chi phí đã phát sinh.

## 16. Chọn retry, hedge hay fail fast theo câu hỏi khác nhau

| Tình huống | Lựa chọn có thể xét | Vì sao |
| --- | --- | --- |
| Lỗi tạm thời, thao tác lặp an toàn, còn deadline | Retry có giới hạn, backoff và jitter | Một lần sau có thể qua lỗi ngắn mà không đẩy tải vô hạn |
| Replica chính chậm ở phần đuôi, có replica tương đương và capacity dự phòng | Hedge sau ngưỡng đã đo | Có thể nhận kết quả sớm hơn, đổi lại gửi thêm request |
| Backend báo overload hoặc request không còn đủ thời gian hữu ích | Fail fast, giảm tải hoặc degrade | Retry/hedge có thể lấy capacity khỏi request khác và kéo dài phục hồi |
| Write có kết quả chưa rõ, không có idempotency | Tra cứu/đối soát; không gửi lệnh mới mù quáng | Không biết lần đầu đã tạo side effect chưa |
| Lỗi do input hoặc quyền không hợp lệ | Trả lỗi theo contract, không retry cùng request | Lặp lại không sửa nguyên nhân |

Các lựa chọn có thể phối hợp trong một request, nhưng phải chia sẻ một budget và giới hạn số bản sao đang chạy. “Có retry” hoặc “có hedging” không phải mục tiêu chất lượng tự thân; mục tiêu là giữ contract nghiệp vụ và latency trong mức tải mà hệ thống chịu được.

## 17. Theo dõi attempt, deadline và công việc còn chạy

Đừng chỉ nhìn tỷ lệ request thành công. Với mỗi operation, theo dõi số logical request, attempts/request, retry rate, hedge rate, timeout theo tầng, thời gian queue, số request bị cắt vì hết deadline, số cancellation gửi và kết quả dedupe. Các metric này cho biết request chậm vì service xử lý, vì đợi tài nguyên hay vì bị nhân lên bởi retry.

Nếu backend trả timeout cho client nhưng vẫn tiếp tục xử lý, hãy quan sát request còn chạy sau deadline và số request đang in-flight. Với operation ghi, theo dõi key dedupe, số lần gặp lại key, trạng thái UNKNOWN và thời gian tới lúc đối soát. Tránh dùng request ID tùy ý làm metric label vì cardinality có thể tăng theo từng call; giữ ID chi tiết trong trace/log có kiểm soát.

Kiểm tra riêng percentile latency theo operation thay vì chỉ nhìn trung bình. Hedging nhắm tới tail, còn retry rate toàn service giúp nhận ra phản hồi tải. Đo cả lúc deploy, cache lạnh, queue tăng và dependency quá tải, vì timeout đúng trong steady state có thể sai khi connection/TLS mới được thiết lập.

## 18. Tự kiểm tra

**1. Client timeout sau POST tạo reservation. Ta có thể kết luận reservation chưa tồn tại không?**  
Không. Server có thể đã commit rồi nhưng response bị mất. Tra cứu trạng thái hoặc dùng cùng idempotency key theo contract.

**2. Ba tầng đều cho một retry. Tối đa có bao nhiêu lần gọi tới leaf nếu không bị deadline hay giới hạn khác dừng lại?**  
Hai attempt mỗi tầng, nên 2 × 2 × 2 = 8 lần gọi leaf. Cộng các cạnh của cây ví dụ là 2 + 4 + 8 = 14 RPC nội bộ.

**3. Mỗi service đặt timeout mới 2 giây. Request gốc có đảm bảo hoàn tất trong 2 giây không?**  
Không. Mỗi tầng có thể bắt đầu thêm 2 giây sau khi tầng trước đã dùng thời gian; phải truyền deadline còn lại của request gốc.

**4. Exponential backoff có jitter đã làm retry an toàn chưa?**  
Chưa. Backoff chỉ điều chỉnh thời điểm gửi; thao tác vẫn có thể tạo duplicate side effect. Cần contract an toàn hoặc identity/dedupe phù hợp.

**5. Hedge một write, response đầu về rồi client hủy bản còn lại. Ta biết chắc chỉ có một write đã commit không?**  
Không. Bản còn lại có thể đã chạy hoặc commit trước khi nhận cancellation. Receiver phải xử lý duplicate đồng thời an toàn.

**6. Dependency overload và còn 70 ms trong deadline, nhưng attempt hữu ích cần khoảng 200 ms. Nên làm gì?**  
Không bắt đầu attempt không thể có kết quả trước hạn. Fail fast hoặc trả trạng thái phù hợp; nếu thao tác có side effect chưa rõ, giữ UNKNOWN và tra cứu sau bằng identity cũ.

**7. Vì sao retry budget toàn service hữu ích dù mỗi request chỉ được retry một lần?**  
Vì hàng triệu request đồng thời vẫn có thể tạo hàng triệu retry. Budget giới hạn tổng tải bổ sung, giúp backend có cơ hội phục hồi.

## Đọc tiếp

- [Lỗi, đồng hồ và các bảo đảm trong hệ thống phân tán](/vi/notes/system-design/distributed-failures-clocks-and-guarantees/) — phân biệt timeout, độ trễ mạng và kết quả nghiệp vụ chưa rõ.
- [Capacity, latency và hàng đợi](/vi/notes/system-design/capacity-latency-and-queueing/) — vì sao thời gian chờ làm tăng request đang giữ tài nguyên.
- [Ranh giới giao tiếp giữa các service](/vi/notes/system-design/service-communication-and-contract-boundaries/) — contract của request/response, event và RPC.
- [Deadline, cancellation và retry trong gRPC](/vi/notes/network/grpc-deadlines-cancellation-and-retries/) — áp dụng các nguyên tắc vào giao thức gRPC.
- [Saga, bù trừ và bất biến nghiệp vụ](/vi/notes/system-design/sagas-compensation-and-business-invariants/) — xử lý kết quả chưa rõ trong quy trình nhiều bước.
- *Building Microservices*, Chương 11, “Microservices at Scale”, PDF vật lý pp.225–264; phần W148 dùng trực tiếp về slow failure/timeouts ở pp.229–232 và idempotency ở pp.235–236.
- *Designing Data-Intensive Applications*, tái bản lần 2, Chương 9, “The Trouble with Distributed Systems”, PDF vật lý pp.369–384; phần W148 dùng trực tiếp về network uncertainty và timeout ở pp.371–379. Các mô hình đồng hồ, process pause và failure detection được khai triển ở bài phân tán phía trên.
- [Google SRE Book, “Addressing Cascading Failures”](https://sre.google/sre-book/addressing-cascading-failures/) — retry amplification, retry budget, deadline propagation và cancellation.
- [Marc Brooker, AWS Builders’ Library, “Timeouts, retries, and backoff with jitter”](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/) — lựa chọn timeout, idempotency, retry và jitter.
- [Jeffrey Dean và Luiz André Barroso, “The Tail at Scale”](https://research.google/pubs/the-tail-at-scale/) — hedged requests, tied requests và ví dụ benchmark về latency đuôi.

Bài này tập trung vào policy ở tầng request: deadline đầu-cuối, retry có giới hạn, identity của side effect và hedge trên replica phù hợp. Nó không tuyên bố cancellation thu hồi công việc đã commit, idempotency tạo “exactly once” cho mọi hệ thống, hay benchmark của Google dự đoán hiệu quả của dịch vụ khác.

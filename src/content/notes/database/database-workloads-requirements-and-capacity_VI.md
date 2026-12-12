---
title: "Database cần phục vụ loại công việc nào?"
category: "Database"
tags: ["database", "workloads", "performance", "reliability"]
description: "Phân biệt workload giao dịch và phân tích, đọc đúng latency/throughput/percentile, rồi biến yêu cầu tải và độ tin cậy thành phép đo."
updated: 2026-10-27
translationKey: "database/database-workloads-requirements-and-capacity"
---

Chọn database trước khi mô tả công việc của nó giống như mua xe chỉ dựa vào màu sơn. Một cửa hàng có thể cần tra một đơn trong vài mili giây, cập nhật hàng nghìn đơn mỗi phút, rồi cuối ngày cộng doanh thu của cả năm. Cùng một tập dữ liệu, nhưng mỗi việc đọc dữ liệu theo cách khác nhau và tạo áp lực khác nhau lên CPU, RAM, đĩa và các transaction đang chạy.

Bài này bắt đầu từ các câu hỏi mà người dùng và người vận hành thực sự quan tâm: database cần đọc/ghi những gì, bao nhiêu request cùng lúc, chậm đến mức nào thì không còn chấp nhận được, và điều gì xảy ra khi một bộ phận hỏng. Khi các câu hỏi đó rõ ràng, ta mới có cơ sở đánh giá capacity và kiến trúc.

Yêu cầu **chức năng** nói database phải làm gì — chẳng hạn lưu đơn và tìm đơn theo mã. Yêu cầu **phi chức năng** đặt điều kiện cho chất lượng của việc đó — ví dụ response time, khả năng tiếp tục phục vụ khi có lỗi, chi phí và khả năng vận hành lâu dài. Những từ như “nhanh” hay “đáng tin” chưa đủ để chọn thiết kế; cần gắn chúng với workload, mức đo và điều kiện cụ thể.

## Cùng bảng đơn hàng, hai kiểu truy cập

Giả sử cửa hàng lưu dữ liệu sau. Trong ví dụ, sold_on là kiểu ngày, total là số tiền cùng một đơn vị tiền tệ, và ta chỉ tính các đơn đã bán trong tháng 10.

| order_id | store_id | sold_on | total |
| ---: | ---: | --- | ---: |
| 8042 | 1 | 2026-10-03 | 680000 |
| 8043 | 1 | 2026-10-03 | 240000 |
| 9010 | 2 | 2026-10-04 | 500000 |

Một request của khách muốn lấy một đơn cụ thể:

~~~sql
SELECT order_id, store_id, total
FROM orders
WHERE order_id = 8042;
~~~

Nếu order_id là khóa chính, database thường có thể tìm một dòng theo khóa thay vì đọc toàn bộ bảng. Đây là **point query**: đầu vào định danh một số ít dòng. Ứng dụng tương tác thường chạy nhiều query ngắn để đọc hoặc cập nhật trạng thái mới nhất — ví dụ tạo đơn, đổi địa chỉ giao hàng, hoặc giảm số lượng tồn. Kiểu tải này thường được gọi là **OLTP** (*online transaction processing*).

Một nhà phân tích lại muốn tính doanh thu tháng theo cửa hàng:

~~~sql
SELECT store_id, SUM(total) AS revenue
FROM orders
WHERE sold_on >= DATE '2026-10-01'
  AND sold_on <  DATE '2026-11-01'
GROUP BY store_id;
~~~

Với đúng ba dòng mẫu, không có hoàn tiền và mọi giá trị cùng đơn vị tiền, kết quả dự kiến là cửa hàng 1 có 920000, cửa hàng 2 có 500000. Đây là query đọc nhiều dòng rồi tính kết quả tổng hợp. Kiểu truy cập này thường được gọi là **OLAP** (*online analytical processing*). SQL có thể diễn tả cả hai việc; khác biệt nằm ở số dòng phải đọc, số giá trị được trả về và tài nguyên query cần dùng, chứ không phải một loại dữ liệu hoàn toàn khác.

Đây là ví dụ SQL minh họa theo kiểu ngày chuẩn; chưa chạy trên một DBMS cụ thể. Quy tắc múi giờ, kiểu DATE/TIMESTAMP, chỉ mục và kế hoạch thực thi cần được kiểm tra theo engine thật. Trong một ứng dụng phân tích, dữ liệu cũng có thể nằm ở warehouse riêng hoặc một engine HTAP; ta không nên giả định mọi hệ thống đều dùng cùng bố cục vật lý.

| Đặc điểm thường gặp | OLTP | OLAP |
| --- | --- | --- |
| Mục tiêu đọc | Lấy một dòng hoặc một nhóm nhỏ theo khóa | Quét nhiều dòng để tính tổng hợp |
| Query | Ngắn, mẫu thường đã biết | Phức tạp hơn, thường khám phá nhiều chiều |
| Tương tác | Nhiều request nhỏ, thường gắn với thao tác ứng dụng | Ít query hơn nhưng mỗi query có thể dùng nhiều CPU/I/O |
| Dữ liệu hữu ích | Trạng thái hiện tại | Lịch sử hoặc nhiều dòng để so sánh |

Đây là hai cực để suy luận, không phải luật phân loại cứng. Một ứng dụng có thể cần cả hai. **HTAP** là tên nhóm hệ thống cố phục vụ truy cập giao dịch lẫn phân tích; bên trong, một số hệ vẫn dùng các đường lưu trữ hoặc execution khác nhau. Nếu một báo cáo liên tục quét dữ liệu lớn làm query đặt hàng chậm đi, ta có thể đo xem việc tách workload hay duy trì kết quả đã tính sẵn có đáng không. Tính sẵn kết quả giúp đọc nhanh hơn nhưng chuyển thêm công việc sang các lần ghi và đòi hỏi quy tắc cập nhật; phần materialized view sẽ giải thích cơ chế đó.

### Một timeline cho thấy materialization đổi nơi trả chi phí

Xét một database có `users`, `posts` và bảng quan hệ `follows`. Để dựng trang timeline cho một người, query phải tìm những người họ theo dõi, lấy bài gần đây của từng người, rồi ghép và sắp xếp kết quả. Đó là một cách tính lúc đọc. Nếu 10 triệu người dùng đang online và mỗi trang được hỏi lại mỗi 5 giây, database nhận khoảng 2 triệu query mỗi giây. Với trung bình 200 người được theo dõi, ví dụ trong sách ước lượng khoảng 400 triệu lượt tra bài viết mỗi giây. Đây là kịch bản tính tải minh họa, không phải số đo của một dịch vụ hiện tại.

Một lựa chọn khác là lưu sẵn tập bài gần đây cho từng người đọc. Với giả định có 5.800 bài mới mỗi giây và mỗi bài được thêm vào timeline của trung bình 200 follower, database phải thực hiện hơn 1,16 triệu lần ghi dẫn xuất mỗi giây. Số lần đọc lặp giảm mạnh, nhưng cùng một bài viết được nhân thành nhiều cập nhật: **materialization đổi công việc đọc thành write amplification**. Nếu các cập nhật dẫn xuất chạy bất đồng bộ, timeline cũng có thể chậm hơn nguồn một khoảng thời gian; hệ thống cần định nghĩa mức trễ đó có chấp nhận được không.

Phân bố không đều làm lựa chọn khó hơn. Một tài khoản có hàng triệu follower có thể khiến một lần đăng bài tạo ra hàng triệu cập nhật cùng lúc. Ta có thể lưu bài của tài khoản rất phổ biến riêng rồi ghép chúng khi đọc timeline: đọc tốn thêm việc, nhưng không phải ghi bản sao vào mọi timeline. Đây là đánh đổi giữa read work, write work, độ mới và hotspot; giải pháp phụ thuộc query thật và mức độ trễ mà sản phẩm chấp nhận. Bài về materialized view sẽ lần theo cách duy trì và sửa các kết quả dẫn xuất; ở đây ta chỉ dùng ví dụ để mô tả workload database, không thiết kế cơ chế gửi notification hay pipeline ứng dụng.

## Ghi rõ workload trước khi mua thêm tài nguyên

Không chỉ tổng số request mỗi giây mới mô tả tải. Với database, ta cần biết các request đọc hay ghi, kích thước mỗi query, số dòng bị tác động, mức đồng thời và cách dữ liệu được phân bố.

- **Tỷ lệ đọc/ghi:** 90% đọc và 10% ghi tạo áp lực khác với workload có cùng tổng request nhưng phần lớn là ghi.
- **Kích thước thao tác:** một lần đọc theo khóa thường khác với quét hàng triệu dòng để tổng hợp.
- **Mức đồng thời và thời điểm cao điểm:** 500 request/giây trải đều không giống 5000 request/giây dồn vào vài giây.
- **Độ lệch (skew):** nếu phần lớn request đụng vào một vài sản phẩm hoặc khách hàng, trung bình theo toàn bảng có thể che một key nóng.
- **Working set:** phần dữ liệu được truy cập thường xuyên. Nếu vùng này vừa bộ nhớ thì nhiều lần đọc có thể được phục vụ từ cache; khi working set lớn hơn bộ nhớ, database có thể phải đọc thêm từ lưu trữ. Cache không xóa nhu cầu lưu bền dữ liệu và cache hit rate tự nó chưa nói query có nhanh hay đúng không.
- **Kích thước và tốc độ tăng:** số dòng, tổng byte, số index và lượng dữ liệu mới mỗi ngày ảnh hưởng tới lưu trữ, backup, thời gian query và chi phí.

Một hệ thống có thể có throughput trung bình thấp nhưng vẫn quá tải ở một giờ cao điểm, hoặc chỉ chậm khi một khách hàng có hàng triệu dòng. Hãy mô tả tải bằng phân bố và các trường hợp cực đoan quan trọng, không chỉ bằng một con số trung bình.

Việc định nghĩa workload cũng ngăn ta tối ưu nhầm. Nếu câu hỏi chính là “đọc một đơn mới nhất theo mã”, benchmark quét toàn bảng không trả lời câu hỏi đó. Ngược lại, thời gian của một point query không cho biết warehouse có thể tổng hợp dữ liệu nhiều năm với chi phí nào.

## Throughput và response time trả lời hai câu khác nhau

**Throughput** là lượng công việc database hoàn thành trong một khoảng thời gian, chẳng hạn query mỗi giây, transaction mỗi giây hoặc byte được ghi mỗi giây. Với cùng cấu hình CPU, RAM, đĩa và mạng, hệ thống có một vùng tải mà nó xử lý được; vượt quá vùng đó, request chờ lâu hơn hoặc bị từ chối.

**Response time** là thời gian client chờ từ lúc gửi request đến khi nhận được phản hồi. Nó bao gồm cả thời gian database xử lý lẫn những khoảng chờ trên đường đi. Trong một query thông thường, ta có thể hình dung:

~~~text
response time = thời gian chờ trong hàng đợi
              + thời gian database xử lý
              + các độ trễ giao tiếp trên đường request/response
~~~

Các phần có thể đan xen nếu hệ thống xử lý song song, nên đây là mô hình giải thích chứ không phải công thức đo đạc cho mọi kiến trúc. **Service time** chỉ khoảng thời gian hệ thống thực sự làm việc trên request. Từ **latency** được dùng không thống nhất giữa các nhóm; theo cách phân biệt trong DDIA, nó nói về thời gian request không được xử lý tích cực, như chờ tài nguyên hoặc đi qua mạng. Nhiều dashboard lại dùng latency như tên khác của response time, nên khi đọc số liệu phải kiểm tra chính xác điểm bắt đầu/kết thúc của phép đo.

Khi tải còn thấp, mỗi request thường bắt đầu sớm. CPU hoặc thiết bị lưu trữ bận lên thì request mới phải chờ; database có thể xếp query trong hàng đợi kết nối, chờ I/O hoặc chờ một transaction giữ tài nguyên. Gần giới hạn xử lý, một lượng tải tăng nhỏ có thể làm thời gian chờ phình ra nhanh:

~~~mermaid
flowchart LR
    A["Tải thấp<br/>ít request phải chờ"] --> B["Tài nguyên bận hơn<br/>hàng đợi bắt đầu dài"]
    B --> C["Gần capacity<br/>response time tăng nhanh"]
    C --> D["Timeout và retry<br/>có thể tạo thêm tải"]
~~~

Nếu client timeout rồi gửi lại ngay, database có thể phải xử lý cả request cũ lẫn request retry. Các lần retry làm hàng đợi dài thêm; hệ thống càng chậm lại càng sinh nhiều request mới. Khi gần bão hòa, cần giới hạn retry, giãn cách retry, áp dụng backpressure hoặc từ chối bớt tải có chủ đích thay vì cứ nhận thêm việc. Chi tiết retry một transaction còn phải phân biệt commit thành công với kết quả chưa biết; đó là chủ đề riêng.

Vì người dùng cảm nhận response time, còn throughput giúp ước lượng lượng tài nguyên cần để phục vụ workload, ta phải đo cả hai. “Database xử lý được 3000 query/giây” không nói query nào, bao nhiêu dữ liệu, mức lỗi ra sao hay client phải chờ bao lâu.

## Vì sao p50 không kể hết câu chuyện?

Mỗi request có thể mất thời gian khác nhau. Giả sử ta đo 1000 lần query trên cùng một workload:

| Số request | Response time |
| ---: | ---: |
| 900 | 50 ms |
| 90 | 200 ms |
| 9 | 400 ms |
| 1 | 1500 ms |

Với quy ước nearest-rank cho bảng minh họa, p50 là 50 ms, p95 là 200 ms, p99 là 200 ms, còn p99.9 là 400 ms. Trung bình là 68.1 ms. Con số trung bình có vẻ thấp nhưng không cho biết người có request chậm nhất đã phải đợi 1.5 giây. Khi tính percentile thật, thư viện có thể dùng cách nội suy khác; cần biết phương pháp trước khi so số liệu.

- **p50** là median: một nửa request nhanh hơn hoặc bằng mốc đó.
- **p95** là mốc mà khoảng 95% request hoàn tất không muộn hơn.
- **p99/p99.9** giúp nhìn phần đuôi chậm, thường gọi là *tail latency*.

Percentile cao hữu ích khi một tỷ lệ nhỏ query rất chậm vẫn gây hại cho người dùng hoặc giữ kết nối và tài nguyên database lâu hơn. Nhưng càng nhìn sát về phía đuôi, số mẫu càng cần đủ lớn; vài request không đủ tạo ước lượng đáng tin. Khi gộp số liệu nhiều instance, không lấy trung bình p99 của từng máy. Cần gộp phân bố tương ứng — ví dụ histogram — rồi tính lại percentile.

Bài này giải thích nên đo response-time distribution và capacity ra sao. Khi một query chậm, p99 tăng hoặc throughput giảm thực sự xảy ra, [bài chẩn đoán database chậm](/vi/notes/database/database-observability-and-performance-diagnosis/) đi tiếp từ triệu chứng đến các phép đo giúp phân biệt lock wait, I/O, query plan và giới hạn connection pool.

Một query phân tán có thể gửi phần việc tới nhiều shard song song rồi chờ đủ kết quả để tổng hợp. Nếu mỗi shard độc lập có xác suất 1% trả lời chậm, query cần cả tám shard có xác suất khoảng 1 − 0.99⁸ = 7.7% gặp ít nhất một shard chậm. Đây là ví dụ minh họa với giả định độc lập; trong hệ thống thật, sự cố có thể tương quan. Ý chính là query tổng thể có thể chậm vì đuôi latency của một nhánh, dù từng nhánh riêng lẻ thường nhanh.

Đặt mục tiêu trước khi tối ưu. Ví dụ, một SLO nội bộ có thể yêu cầu p95 query đặt hàng dưới 200 ms và tỷ lệ lỗi thấp hơn một ngưỡng đã chọn. **SLO** mô tả mục tiêu đo được; **SLA** là thỏa thuận dịch vụ có thể gắn với hệ quả hợp đồng. Bài này quan tâm cách mục tiêu định hướng phép đo; chi tiết hợp đồng không thuộc phạm vi.

## Reliability nói về hoạt động đúng khi có lỗi

Một **fault** là bộ phận nào đó trục trặc: một ổ đĩa không đọc được, một tiến trình crash, một bản triển khai có bug, hoặc một thao tác cấu hình làm database cạn dung lượng. **Failure** là khi toàn hệ thống không còn cung cấp dịch vụ như yêu cầu. Một ổ đĩa hỏng có thể chỉ là fault nếu bản sao và cách phục hồi hoạt động; nếu đó là ổ duy nhất chứa dữ liệu thì nó có thể khiến toàn hệ thống failure.

Một hệ thống **fault-tolerant** tiếp tục cung cấp phần dịch vụ đã yêu cầu trong một số loại fault được xác định. Không hệ thống nào chống được mọi lỗi: phải nói rõ có thể chịu một ổ, một node hay một vùng lỗi nào, và hành vi nào vẫn phải đúng. Thành phần mà hỏng là toàn database ngừng phục vụ được gọi là **single point of failure**.

Ta cần phân biệt **availability** với **correctness** và **durability**. Availability hỏi liệu client có thể dùng database trong thời điểm cần hay không. Correctness hỏi kết quả có tuân thủ quy tắc dữ liệu hay không. Durability hỏi một thay đổi đã được xác nhận có sống sót qua loại sự cố đã cam kết hay không. Database có thể tạm ngừng nhưng dữ liệu vẫn nguyên; cũng có thể trả lời nhanh nhưng nội dung đã sai. Một chỉ số uptime không thể thay thế kiểm tra dữ liệu và khả năng khôi phục.

Lỗi phần cứng và lỗi phần mềm cũng khác nhau. **Redundancy** hiệu quả nhất khi lỗi giữa các bộ phận tương đối độc lập. Hai đĩa ở cùng một rack vẫn có thể cùng mất điện; nhiều node chạy cùng phiên bản có thể cùng gặp một bug; một lệnh xóa hợp lệ nhưng nhầm dữ liệu có thể được sao chép sang tất cả replica. Vì vậy bản sao giúp chịu một số lỗi phần cứng, nhưng không thay thế backup có lịch sử và khả năng phục hồi.

Lỗi phần mềm thường có nguyên nhân chung: bug được kích hoạt đồng thời, một query bất thường tiêu thụ hết connection hoặc memory, hay một dependency chậm làm nhiều request dồn hàng đợi. Đây là các lỗi có thể ảnh hưởng nhiều node cùng lúc. Cần xác định rõ mô hình lỗi muốn chịu và giới hạn của từng lớp bảo vệ.

Một cách kiểm tra khả năng phục hồi là **fault injection**: trong môi trường được kiểm soát, chủ động dừng một node hoặc ngắt một đường kết nối rồi quan sát database có còn giữ đúng cam kết hay không. Thử nghiệm này giúp tìm thiếu sót trong xử lý lỗi, nhưng không chứng minh hệ thống chịu được mọi kiểu sự cố.

Con người là một phần của vận hành database. Công cụ quan sát, quy trình triển khai có thể hoàn tác, tài liệu rõ và thao tác lặp lại được giúp giảm ảnh hưởng của lỗi; sau incident, tìm nguyên nhân trong cả quy trình và thiết kế thường hữu ích hơn là quy mọi chuyện cho một cá nhân. Tự động hóa cũng cần có giới hạn và đường can thiệp khi hệ thống gặp trường hợp hiếm.

## Database cũng cần dễ vận hành và thay đổi

**Operability** là làm cho việc giữ database chạy ổn định trở nên dễ hiểu: có metric để quan sát, tài liệu cho thao tác thường ngày, quy trình lặp lại được và hành vi dự đoán được. Tự động hóa việc thường gặp giúp giảm thao tác tay, nhưng vẫn cần cách xử lý khi một tình huống hiếm vượt ngoài kịch bản tự động.

**Simplicity** giúp người mới hiểu được các bộ phận và lần ra nguyên nhân khi query chậm hoặc dữ liệu lệch. SQL che bớt page, index và concurrency khỏi ứng dụng; abstraction tốt giảm việc phải tự viết lại chúng. Nhưng abstraction không xóa các giới hạn bên dưới, vì vậy cần biết đủ để đặt câu hỏi đúng mà không buộc mọi người vận hành phải đọc source code của engine.

**Evolvability** là khả năng thay đổi khi yêu cầu hoặc môi trường đổi. Database cần có cách nâng schema, thay ứng dụng client và quay lại khi nâng cấp gặp lỗi; một thay đổi không thể đảo ngược làm quyết định rủi ro hơn. Các bài migration sẽ đi sâu vào cách thay đổi schema trong khi ứng dụng vẫn hoạt động.

## Scalability bắt đầu từ một chiều tải cụ thể

**Scalability** không phải nhãn chung cho “database mạnh”. Hãy nói điều gì đang tăng: số request đọc, ghi/giây, kích thước bảng, số client đồng thời, hay lượng dữ liệu mỗi khách hàng. Sau đó hỏi hai câu:

1. Nếu tải tăng mà tài nguyên giữ nguyên, response time và throughput thay đổi thế nào?
2. Nếu muốn giữ response time và tỷ lệ lỗi như cũ, cần thêm bao nhiêu tài nguyên và tốn bao nhiêu?

Nếu gấp đôi tài nguyên xử lý được gấp đôi workload với cùng chất lượng, đó là **linear scalability** cho workload đang đo. Chi phí thực tế có thể tăng nhanh hơn vì coordination, dữ liệu lớn hơn, contention hoặc phần việc không thể chia đều. Không có một kiến trúc mở rộng tự động tốt cho mọi kiểu query.

Ba cách tổ chức giúp ta gọi tên các đánh đổi thường gặp:

| Cách tổ chức | Dữ liệu và compute nằm ở đâu? | Đổi lại |
| --- | --- | --- |
| **Shared-memory** | Nhiều core/thread dùng chung RAM và storage của một máy | Dễ phối hợp hơn nhưng bị giới hạn bởi một máy và giá máy lớn có thể tăng nhanh |
| **Shared-disk** | Nhiều máy có CPU/RAM riêng, cùng truy cập storage | Có thể chia compute nhưng storage dùng chung và coordination/locking thành nút thắt |
| **Shared-nothing** | Mỗi node có CPU, RAM và storage riêng; node trao đổi qua mạng | Có thể mở rộng ngang và chịu một số node lỗi, nhưng cần phân phối dữ liệu và xử lý lỗi phân tán |

Một database đơn máy thường ít thành phần phải phối hợp hơn một cluster có shard và replica. Nếu nó đáp ứng workload và yêu cầu recovery, thêm độ phức tạp phân tán trước khi có số đo thường làm vận hành khó hơn mà chưa giải quyết nút thắt nào. Khi tải thực sự vượt giới hạn, đo bottleneck trước rồi mới chọn scale-up, tách workload, hoặc phân phối dữ liệu.

## Capacity là bài toán về workload, tài nguyên và chi phí

Trước khi ước lượng máy hoặc dịch vụ cần dùng, hãy ghi lại query đại diện, dữ liệu mỗi query đọc/ghi, tải trung bình và đỉnh, kích thước dữ liệu hiện tại, tốc độ tăng, working set và mức skew. Sau đó chạy workload đó trên cấu hình gần với môi trường định triển khai, đo response-time distribution, throughput, lỗi và tài nguyên tiêu thụ. Một bài benchmark chỉ chạy một query ngắn không đại diện cho hỗn hợp query của ứng dụng.

Capacity có giới hạn an toàn, không chỉ là mức tối đa vừa đạt trong vài phút. Nếu database liên tục ở sát CPU/I/O/connections capacity, một query dài hoặc tăng đột biến có thể khiến mọi request còn lại xếp hàng. Cần giữ khoảng trống cho đỉnh tải, bảo trì, recovery và tăng trưởng. Trong dịch vụ cloud, tài nguyên tính theo mức dùng có thể giảm chi phí nhàn rỗi nhưng cũng biến capacity thành chi phí vận hành cần theo dõi; managed service không tự làm workload rẻ hay ổn định.

Để chọn cách thiết kế, hãy viết yêu cầu có thể kiểm tra: “đọc đơn theo khóa p95 dưới 100 ms ở 800 request/giây; ghi không mất sau commit theo cấu hình đã định; báo cáo tháng hoàn tất dưới 20 giây; dữ liệu dự kiến tăng 30% mỗi quý.” Những con số ở đây chỉ là ví dụ. Điều cần học là gắn mục tiêu với workload, percentile, điều kiện dữ liệu và cách đo.

## Tự kiểm tra bằng một tình huống mới

Một cửa hàng thấy p50 của query tra đơn là 40 ms, nhưng p99 tăng lên 900 ms mỗi sáng khi báo cáo doanh thu chạy. Trước khi thêm shard, cần kiểm tra gì?

**Giải thích:** Đầu tiên tách workload theo query: request đặt hàng và báo cáo. Đo response time phía client cùng CPU, I/O, hàng đợi và thời gian query; xác định báo cáo có quét nhiều dòng, tranh chấp tài nguyên nào, và độ lệch tải ra sao. So sánh p50/p95/p99 cùng throughput, thay vì chỉ nhìn trung bình. Sau đó mới thử cách giảm xung đột như lịch chạy, index/plan phù hợp, tài nguyên riêng hoặc kết quả tổng hợp đã duy trì sẵn. Sharding chỉ có lý do khi phép đo cho thấy cần phân phối dữ liệu/tải và ta sẵn sàng xử lý thêm coordination.

Để hiểu database, hãy hỏi “nó đang phục vụ loại truy cập nào, ở mức tải nào, với chất lượng và chi phí nào?” trước khi hỏi “cần thêm bao nhiêu máy?”. Đó là nền để các bài sau giải thích query plan, index, transaction, replication và shard theo đúng vấn đề chúng giải quyết.

## Chọn cách thiết kế từ yêu cầu có thể đo

Trước hết ghi điều database phải làm; sau đó mô tả workload và đặt mục tiêu response time, lỗi, độ bền cùng điều kiện phục hồi. Đo bằng dữ liệu và mức đồng thời gần với thực tế. Khi tải tăng, xác định nó làm CPU, I/O, lock hay dung lượng nào bão hòa trước khi chọn scale-up, tách workload hoặc phân phối dữ liệu. Cuối cùng, tính cả khả năng vận hành và thay đổi schema — một thiết kế chạy nhanh hôm nay nhưng không thể phục hồi hoặc thay đổi an toàn chưa đáp ứng đủ yêu cầu.

## Tài liệu đối chiếu

- Martin Kleppmann và Chris Riccomini, *Designing Data-Intensive Applications*, ấn bản 2, chương 1, PDF pp.27–30: transaction processing và analytics; chương 2, pp.57–60: functional/nonfunctional requirements và workload/materialization của home timeline (chỉ giữ phép tính database, không dạy ứng dụng/pipeline); pp.61–80: performance, reliability, scalability và maintainability; chương 6: working set trên các tầng lưu trữ; chương 7, mục “Skewed Workloads and Relieving Hot Spots”. Các con số timeline được nêu như giả định tính tải của ví dụ sách, không phải số đo hệ thống hiện tại.
- Phần tỷ lệ, latency, percentile và workload trong ví dụ là dữ liệu minh họa do bài tự đặt; không phải benchmark hay cam kết của sản phẩm database.

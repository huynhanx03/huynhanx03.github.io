---
title: "Sharding service, hotspot và scatter/gather"
category: "System Design"
tags: ["system-design", "sharding", "hotspots", "request-routing", "scatter-gather"]
description: "Chia dữ liệu và công việc lên nhiều shard, chọn khóa phù hợp, xử lý tenant nóng và hiểu vì sao fan-out làm tăng tail latency."
updated: 2026-11-28
translationKey: "system-design/sharding-routing-hotspots-and-scatter-gather"
draft: false
---

Một nền tảng bán hàng có hàng triệu cửa hàng nhỏ và một khách hàng lớn tên Acme. Phần lớn cửa hàng chỉ tạo vài đơn mỗi phút; riêng Acme tạo hơn nửa số lượt ghi. Nhóm vận hành thêm máy vào cụm database, nhưng các đơn vẫn được chia theo `tenant_id`. Mọi đơn của Acme tiếp tục rơi vào cùng một shard. Cụm có thêm node mà nút nóng nhất gần như không nhẹ đi.

Cùng lúc đó, dashboard cần tính tổng đơn theo ngày cho toàn bộ khách hàng. Một request không còn biết trước một shard chứa đủ dữ liệu. Nó phải hỏi nhiều shard, nhận các phần kết quả rồi ghép lại. Hai tình huống này đặt ra hai câu hỏi khác nhau: **chia dữ liệu thế nào để tải không dồn vào một nơi**, và **làm gì khi một truy vấn cần nhiều nơi cùng trả lời**.

## 1. Sharding giải quyết bài toán nào?

Nếu một máy không còn chứa nổi dữ liệu hoặc không xử lý kịp lượng ghi, ta có thể chia dataset thành nhiều phần và đặt chúng lên nhiều node. Mỗi phần gọi là **shard**. Một bản ghi thường có một shard sở hữu; bản sao của shard có thể được đặt thêm ở nơi khác để chịu lỗi.

Sharding giúp nhiều máy cùng chứa dữ liệu và xử lý các request độc lập. Nó không phải cách mặc định để tăng mọi loại năng lực. Nếu dữ liệu vẫn vừa một máy nhưng phần lớn request chỉ đọc, read replica hoặc tối ưu access path có thể phù hợp hơn. Database sharded cũng làm query, transaction, backup, routing và di chuyển dữ liệu phức tạp hơn.

Với reads có thể tái sử dụng trong một khoảng freshness chấp nhận được, hãy đo xem cache có giảm tải nguồn trước khi thêm read replica hay không. *Building Microservices* gợi ý thử cache trước vì trong nhiều trường hợp cách này cải thiện hiệu năng nhiều hơn với ít công việc hơn. Đây là gợi ý theo workload, không phải luật: cache không hợp với mọi query hoặc dữ liệu cần freshness tức thời; read replica vẫn hữu ích khi nguồn đọc còn là bottleneck.

Trước khi chia, hãy tìm bottleneck đã đo được: dung lượng, write throughput, một key nóng, hay query đọc phải xem quá nhiều dữ liệu. “Thêm node” chỉ có ích khi chính dữ liệu hoặc công việc cần thiết được phân tán tới node mới.

Sách dùng catalog sản phẩm làm ví dụ cho workload đọc nhiều: item mới được thêm không thường xuyên, còn một lần ghi có thể kéo theo hơn 100 lần đọc. Cache hoặc read replica có thể giảm áp lực lên primary, nhưng chỉ khi freshness và đường đọc hợp với nghiệp vụ. Tỷ lệ 100:1 là ví dụ trong sách, không phải ngưỡng để tự động chọn kiến trúc.

## 2. Replica và shard làm hai việc khác nhau

Với service replicated, nhiều instance giống nhau có thể xử lý cùng một loại request. Load balancer chọn một instance khỏe để nhận request. Với service sharded, mỗi shard chỉ sở hữu một phần key hoặc dữ liệu; router phải chọn shard có thể xử lý đúng request.

| Cách tổ chức | Các instance giữ gì? | Request thường đi đâu? | Mục tiêu chính |
| --- | --- | --- | --- |
| Replicated service | Các bản sao có cùng khả năng phục vụ | Một replica bất kỳ còn khỏe | Tăng khả năng chịu lỗi hoặc thông lượng xử lý request |
| Sharded service | Mỗi shard sở hữu một tập dữ liệu khác | Shard sở hữu key hoặc các shard liên quan | Chia dung lượng và công việc trên dữ liệu |
| Sharded, replicated service | Mỗi shard có nhiều replica của chính shard đó | Một replica khỏe trong shard cần thiết | Kết hợp phân tải dữ liệu với chịu lỗi |

Ba web replica không tự chia dữ liệu. Ba shard cũng không có nghĩa mỗi bản ghi có ba bản sao. Cần phân biệt rõ **chia dữ liệu** với **nhân bản từng phần dữ liệu**. Bài [nhiều replica, load balancing và session](/vi/notes/system-design/replicated-services-load-balancing-and-sessions/) đi sâu vào replica ứng dụng và routing request.

Hình 6-1 trong *Designing Distributed Systems* làm rõ điểm khác nhau ở đường request: một replica của service replicated có thể nhận mọi loại request mà service hỗ trợ; với service sharded, root phải đưa request tới shard sở hữu phần dữ liệu cần thiết. Sách nói replicated service thường hợp với service stateless, còn sharding thường dùng khi state quá lớn để một máy phục vụ. Đó là cách dùng phổ biến, không phải luật tuyệt đối: hệ thống stateful vẫn có thể được replicate, và một phép tính stateless cũng có thể được chia theo partition.

Chương 11 cũng nhấn mạnh rằng chia shard để tăng write không tự tạo bản sao an toàn. Nếu dữ liệu khách hàng A–M chỉ nằm trên instance X, khi X hỏng thì phần dữ liệu đó có thể không truy cập được. Sách nêu Cassandra ring replication như một cách đặt bản sao trên nhiều node; khả năng chịu lỗi vẫn phụ thuộc số replica, failure domain và quy tắc xác nhận/đọc. Nhân bản từng shard là một lớp thiết kế riêng, không phải hệ quả tự có của partitioning.

## 3. Chọn shard key từ request và workload thật

**Partition key** là phần dữ liệu mà thuật toán dùng để chọn shard. Nó có thể là một cột như `tenant_id`, một cặp như `(customer_id, order_id)`, hoặc khóa mà một dịch vụ nhận được từ request.

Một khóa tốt phải trả lời đúng câu hỏi của workload. Nếu hầu hết thao tác tìm mọi đơn của một khách hàng, `customer_id` có thể đưa các đơn đó gần nhau. Nếu cache lưu kết quả theo URL, key cần bao gồm những thuộc tính làm thay đổi response. Băm cả HTTP request một cách máy móc có thể đưa hai request tương đương sang shard khác chỉ vì timestamp hoặc IP khác nhau; ngược lại, bỏ qua ngôn ngữ hay quyền truy cập có thể làm hai response khác nhau dùng chung một mục cache. Ví dụ Chương 6 của *Designing Distributed Systems* bắt đầu bằng request có thời điểm, IP nguồn và path. Nếu thời điểm và IP không làm response đổi, đưa chúng vào key chỉ làm giảm khả năng tái sử dụng. Chỉ dùng path thì lại quá rộng khi nội dung phụ thuộc khu vực hoặc ngôn ngữ; có thể cần key đã chuẩn hóa như `(country, path)` hoặc `(locale, path)`. Chọn theo các thuộc tính thật sự quyết định response, không theo mọi trường có sẵn.

Với HTTP, phần fragment sau dấu `#` chỉ dành cho phía client và không được gửi trong request tới server. Vì vậy proxy không thể dùng fragment để chọn upstream shard; RFC 9110 §7.1 nêu rõ target URI loại trừ fragment ([RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html)).

Liệt kê những request phổ biến, dữ liệu chúng đọc/ghi và các trường thật sự quyết định kết quả. Sau đó hỏi: request có sẵn shard key không, các thao tác cùng giao dịch có thể ở chung shard không, dữ liệu và tần suất của key có lệch không, và query quan trọng nào sẽ phải hỏi nhiều shard?

## 4. Đặt dữ liệu gần nhau đổi lấy phạm vi truy vấn

Nếu các bản ghi thường được đọc hoặc ghi cùng nhau ở một shard, request có thể hoàn tất cục bộ. Ví dụ, đặt hồ sơ khách hàng và các đơn hàng theo `customer_id` có thể giúp trang lịch sử đơn của một khách chỉ cần một shard. Chương 6 dùng một thế giới game nhiều người chơi: shard key dựa trên vị trí để người chơi ở gần nhau, vốn có khả năng tương tác, được đưa tới cùng nhóm server. Cách chia theo locality có ích nếu phần lớn tương tác thật sự nằm trong vùng đó; hoạt động băng qua ranh giới vẫn cần gọi shard khác, còn một khu vực quá đông có thể thành hot shard.

Đổi lại, báo cáo doanh thu toàn hệ thống vẫn phải tổng hợp nhiều khách hàng. Nếu tồn kho lại được phân theo `product_id`, thao tác checkout có thể chạm shard của khách hàng và nhiều shard sản phẩm. Muốn mọi thay đổi cùng commit hoặc cùng rollback, hệ thống cần cơ chế phối hợp liên shard; khóa dữ liệu không làm invariant nghiệp vụ biến mất.

Vì vậy shard key là quyết định về cả vị trí dữ liệu lẫn hình dạng của công việc. Bài Database [sharding và data placement](/vi/notes/database/sharding-routing-and-data-placement/) phân tích sâu cách gắn truy vấn và transaction với partition key; bài [transaction phân tán và partitioning](/vi/notes/database/distributed-transactions-and-partitioning/) đi vào participant và invariant liên shard.

Không phải truy vấn toàn cục nào cũng cần fan-out đồng bộ trên đường request. Nếu kết quả được phép trễ, hệ thống có thể query các shard ở nền, giữ kết quả đã tính để phục vụ lần đọc sau rồi cập nhật theo lịch hoặc khi dữ liệu đổi. *Building Microservices* nêu MongoDB map/reduce làm ví dụ theo thời điểm xuất bản. Đổi lại, nhóm phải chấp nhận độ trễ, vận hành việc tính lại và quy định cách dùng view cũ hoặc thiếu. Đây là precomputation/read view, không phải fan-out tức thời nhất quán.

## 5. Chia theo tenant tạo ranh giới vận hành

SaaS có thể đặt mỗi tenant vào một shard riêng, hoặc gom nhiều tenant nhỏ vào một shard. Cách chia này có thể giới hạn ảnh hưởng khi một tenant dùng nhiều CPU, hỗ trợ khôi phục dữ liệu của một khách hàng riêng và giúp phân vùng dịch vụ thành các **cell** độc lập hơn.

Phân vùng theo tenant cũng có giới hạn. Tenant lớn có thể vượt sức chứa của một node; rất nhiều tenant nhỏ tạo overhead nếu mỗi tenant có shard riêng; truy vấn ghép dữ liệu giữa khách hàng trở nên khó hơn. Đặt dữ liệu theo tenant có thể hỗ trợ yêu cầu data residency hoặc quy trình export/delete, nhưng bản thân cách lưu này không chứng minh hệ thống đã tuân thủ quy định hay kiểm soát truy cập đúng.

Khi tenant lớn lên, ta có thể tách riêng tenant đó hoặc chia tiếp phần dữ liệu có tải cao. Việc này thay đổi ranh giới giao dịch và truy vấn; cần nêu rõ tác vụ nào giữ nguyên một nơi, tác vụ nào sẽ fan-out.

## 6. Key-range giữ thứ tự, nhưng có thể dồn tải

Với **range sharding**, mỗi shard nhận một khoảng key liên tiếp. Nếu keys được sắp thứ tự, tìm một key hoặc quét một khoảng có thể dẫn thẳng tới các shard liên quan. Ranh giới có thể được chọn theo phân bố dữ liệu, không nhất thiết chia đều theo số ký tự hay khoảng số học.

Range có thể nóng khi các ghi mới liên tục rơi vào một đầu của khoảng. Nếu key bắt đầu bằng timestamp, dữ liệu hôm nay có thể dồn vào shard hiện tại trong khi các shard chứa tháng cũ ít nhận ghi. Đổi thứ tự thành `(sensor_id, timestamp)` có thể trải ghi của nhiều sensor và vẫn cho phép quét theo thời gian bên trong một sensor; truy vấn nhiều sensor lại cần nhiều range query.

Range hữu ích khi tính gần nhau của key phục vụ truy vấn. Nó không tự tạo tải cân bằng: ranh giới cần phản ánh cả kích thước dữ liệu, tần suất đọc và tốc độ ghi.

## 7. Hash phân phối key nhưng làm mất thứ tự tự nhiên

Với **hash sharding**, hệ thống băm partition key rồi dùng kết quả để chọn shard hoặc một khoảng hash. Một hash ổn định, phân bố đều giúp các key tương tự không tự động tụ lại cùng nơi. Nhưng thứ tự ban đầu của key thường mất đi; truy vấn theo khoảng key có thể phải tới nhiều shard. Hàm băm cần **deterministic**: cùng một key và cách encode phải cho cùng kết quả ở mọi client, process và lần khởi động. Đầu ra cũng cần gần **uniform** trên miền shard để giảm lệch do cách gán; điều đó không làm tải request đều nếu độ phổ biến hoặc chi phí của key bị lệch. Phép `% N` chỉ đưa hash vào một trong N bucket; nó không sửa được hash kém hoặc workload skew.

Hash phải nhất quán giữa các process và phiên bản client cùng tham gia định tuyến. Một hash built-in có thể cho kết quả khác giữa các process hoặc runtime; nếu mỗi client tính ra shard khác nhau cho cùng key, routing sẽ hỏng. Không nhất thiết cần hash mật mã, nhưng cần quy ước thuật toán và cách encode key ổn định.

Trong hệ thống dữ liệu, range/hash placement, index và rebalancing có nhiều biến thể. Bài Database [đặt dữ liệu và routing](/vi/notes/database/sharding-routing-and-data-placement/) cùng bài [rebalance, hotspot và secondary index](/vi/notes/database/shard-rebalancing-hotspots-and-secondary-indexes/) giữ phần cơ chế chuyên sâu để bài này tập trung vào ảnh hưởng lên service.

## 8. Đừng lấy `hash(key) % số node` làm shard map lâu dài

Giả sử shard được tính bằng `hash(key) % N`. Khi `N` đổi từ 10 lên 11, phần dư của phần lớn key cũng đổi. Nhiều record hoặc cache entry bị gán sang nơi khác; dữ liệu phải chuyển hoặc cache cần được làm nóng lại. Với cache phân mảnh, nhiều request có thể miss cùng lúc; với dữ liệu bền, đây là một lần chuyển owner cần migration và cutover an toàn.

Một cách thực tế là tạo nhiều **logical shard** hơn số node, ví dụ 1.200 logical shard trên 12 node. Key trước hết chọn logical shard; metadata riêng ánh xạ shard đó sang node hiện tại. Khi thêm node, có thể chuyển một số logical shard nguyên vẹn sang node mới mà không đổi phép tính key → logical shard.

Số logical shard cố định vẫn là lựa chọn có giới hạn. Chọn quá ít làm hạn chế số node hoặc độ linh hoạt; chọn quá nhiều tăng metadata và overhead quản lý. Đổi số lượng logical shard sau này vẫn có thể đòi chia lại và chuyển dữ liệu đáng kể.

## 9. Rebalance là quá trình di chuyển dữ liệu có thời gian

Khi shard quá lớn hoặc quá tải, hệ thống có thể chia range, tách shard, gộp các shard nhỏ hoặc chuyển shard nguyên vẹn sang node khác. Bản thân việc đổi sơ đồ trên giấy không chuyển được record.

Một lần di chuyển thường phải xác định owner mới, copy dữ liệu, tiếp tục nhận các write mới trong lúc copy, bắt kịp thay đổi, rồi cập nhật routing và xử lý request còn đang đi tới owner cũ. Có thể cần version của shard map, forwarding hoặc một quy trình cutover cụ thể. Nếu hai phía cùng nhận write mà không có quy tắc, dữ liệu có thể lệch hoặc mất.

Di chuyển tốn disk, CPU và network — đôi khi đúng lúc shard đang chịu tải cao. Cần giới hạn tốc độ, theo dõi độ trễ/catch-up, có điều kiện dừng và biết cách quay lại. “Có thể tự split” không đồng nghĩa thao tác rẻ hoặc không ảnh hưởng request.

Sách đối chiếu các hệ thống cũ thường phải dừng database để rebalance với những hệ thống có thể thêm shard rồi chuyển dữ liệu nền khi cụm vẫn chạy; Cassandra là ví dụ được nêu. “Online” không có nghĩa là miễn phí tài nguyên hay không ảnh hưởng tải: cần thử quy trình trên cụm đại diện và theo dõi hiệu năng, độ bắt kịp, routing cùng khả năng rollback.

## 10. Consistent hashing giảm remap, không tự giải quyết hotspot

Consistent hashing là họ thuật toán nhằm giữ số key phải chuyển ở mức thấp khi membership hoặc số shard thay đổi. Một số cách dùng vòng hash hoặc nhiều token/range; rendezvous hashing và jump consistent hashing là các lựa chọn khác. Chúng không phải cùng một implementation và không liên quan đến “consistency” của transaction hay replica. Trong mô hình cân bằng lý tưởng, thêm node thứ 11 vào 10 node chỉ làm đổi owner của xấp xỉ `K/11` key; sách minh họa mức dưới 10%. Đây là kỳ vọng phụ thuộc cách đặt node/token và phân bố hash, không phải cam kết rằng mọi cụm thực tế sẽ cân bằng đều.

NGINX cũng phân biệt hai chế độ: `hash key` có thể remap phần lớn key khi thêm/bớt server; `hash key consistent` dùng Ketama để chỉ remap một phần nhỏ, giúp cache giữ hit rate tốt hơn ([tài liệu NGINX upstream hash](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#hash)). Đây là thuật toán phân phối key; nó không tự copy dữ liệu, làm nóng cache, hay điều phối chuyển owner.

Ít remap giúp tránh phải chuyển toàn bộ keyspace khi thêm node. Nhưng key vẫn có thể rất nóng, node vẫn có thể khác dung lượng, và metadata owner vẫn phải cập nhật an toàn. Consistent hashing quyết định ánh xạ; nó không copy dữ liệu, bắt kịp write trong migration hay cắt một key nóng thành nhiều phần.

Hãy tách ba câu hỏi: key được gán vào shard nào, shard nằm trên node nào, và việc chuyển owner được thực hiện theo protocol nào. Bài Database về [rebalance và hotspot](/vi/notes/database/shard-rebalancing-hotspots-and-secondary-indexes/) mở rộng chi tiết thuật toán cùng giới hạn.

## 11. Hot shard và hot key không đồng nghĩa

**Skew** là phân bố dữ liệu hoặc tải lệch giữa các shard. Một **hot shard** nhận lượng đọc/ghi lớn hơn hẳn các shard khác. Một **hot key** là một key có lượng truy cập bất thường; nếu key đó chính là partition key thì mọi request cho nó có thể cùng về một shard.

Hash có thể trải hàng triệu tenant đều nhưng vẫn để một tenant lớn hoặc một bài đăng nổi tiếng quá tải node sở hữu key đó. Vì vậy, phân bố số lượng key đều không chứng minh request rate, byte, CPU hay write contention đều. Hình 6-3 trong *Designing Distributed Systems* cho thấy shard A nhận khoảng bốn lần traffic của B hoặc C; hệ thống nhân bản A sang máy thứ hai rồi đặt B và C chung máy để dùng tài nguyên cân bằng hơn. Với cache, replica của shard nóng có thể chia tải đọc và tăng sức chứa phục vụ. Sách không chứng minh việc này làm write throughput tăng tuyến tính: ghi cần quy tắc nhất quán giữa replica. Và nếu một key duy nhất quá nóng, thêm replica cho shard chỉ giúp khi request có thể phân phối an toàn; nó không tự chia key hay loại bỏ điểm nóng logic.

Đo tải theo shard và theo key: request rate, read/write mix, bytes, latency, queueing, lock contention và lỗi. Nếu chỉ nhìn CPU trung bình toàn cụm, một shard nghẽn có thể bị che bởi nhiều node rảnh.

## 12. Thêm node không chia một key còn nguyên

Quay lại Acme: nếu mọi record có partition key `tenant_id=acme`, phép băm đưa cùng giá trị đó tới cùng owner. Thêm node rồi chuyển các shard khác đi có thể làm cụm cân hơn, nhưng không tự chia lượng ghi của Acme.

Có thể tách riêng Acme vào cell/shard chuyên dụng nếu dữ liệu và truy vấn của khách hàng cần ở cùng nơi. Với dữ liệu dạng sự kiện ghi nhiều, có thể thêm bucket hoặc thành phần phụ vào key, chẳng hạn `(tenant_id, month, bucket)`, để trải ghi. Đổi lại, trang tổng hợp toàn bộ đơn của Acme phải đọc nhiều bucket rồi gộp; transaction giữa bucket cũng phức tạp hơn.

Muốn tách một key nóng, trước hết xác định đó là key dữ liệu không thể chia, hay nhóm record có thể chia theo thời gian, vùng hoặc loại thao tác. Chia key mà không điều chỉnh truy vấn chỉ chuyển bottleneck từ ghi sang đọc.

## 13. Salting chia write nhưng thêm việc khi đọc

Nếu một số ít key nóng có thể chia thành nhiều bucket, hệ thống có thể thêm suffix như `bucket=0..31` hoặc một salt có kiểm soát. Ghi cho key đó phân tán; các key bình thường không cần gánh thêm bucket.

Khi cần giá trị tổng, query phải đọc các bucket rồi gộp. Cần metadata cho biết key nào đang được tách và bao nhiêu bucket; việc tách cũng có thể chỉ cần trong một đợt viral rồi phải thu hồi sau đó. Một key nóng vì write contention cần cách khác với một key nóng chủ yếu vì đọc. Cache, replica đọc hoặc bản sao dữ liệu có thể giúp read nhưng không tự làm write đơn nhất trở thành nhiều thao tác độc lập.

Salting không miễn phí và không phải lựa chọn mặc định. Đánh đổi phải được mô tả ở cả hai đường: write phân tán ra sao, read hợp nhất thế nào, và ứng dụng biết bucket nào còn hợp lệ bằng cách nào.

## 14. Tự động rebalance có thể tạo vòng phản hồi xấu

Tự động chia và chuyển shard giảm công việc vận hành thường ngày. Nhưng việc copy dữ liệu, đổi owner và cập nhật routing tạo thêm tải. Nếu node chậm tạm thời bị coi là đã chết, hệ thống có thể dồn thêm traffic sang các node còn lại; những node đó cũng chậm và bị chuyển tiếp. Đây là một đường dẫn tới cascading failure.

Giữa tự động hoàn toàn và thao tác thủ công có thể có chế độ “đề xuất rồi duyệt”. Dù chọn cách nào, controller cần quan sát tải thật, giới hạn tốc độ migration, hysteresis/cooldown để tránh dao động, và một cách dừng khi tải tổng thể xấu đi. Thuật toán phản ứng nhanh với tín hiệu sai có thể làm tình trạng tệ hơn.

## 15. Router phải biết shard owner hiện tại

Sau khi biết partition key, request còn phải tìm node đang sở hữu shard. Có ba cách phổ biến: client gửi tới node bất kỳ rồi node đó forward; một routing tier shard-aware chọn node; hoặc client biết shard map và kết nối trực tiếp. Mỗi cách đặt chi phí khác nhau vào hop mạng, cập nhật metadata, triển khai client và xử lý map cũ.

Một control plane hoặc coordinator thường duy trì shard assignment; data plane xử lý request theo assignment đó. Nếu assignment phải duy nhất ngay cả khi coordinator lỗi, hệ thống cần cơ chế phối hợp có bảo đảm phù hợp, chẳng hạn consensus-backed metadata, thay vì để hai coordinator cùng công bố owner trái ngược. Router cũng cần cập nhật khi shard được chuyển, node mới vào cụm hoặc node bị loại. Tên DNS có thể tìm địa chỉ của router/node nhưng riêng DNS không trả lời key cụ thể đang thuộc shard nào.

Trong lúc cutover, request cũ có thể đang tới node trước đây. Hệ thống phải quyết định forward, chờ, từ chối để retry, hay dùng generation/ownership version để phân biệt map cũ. Cơ chế phối hợp authoritative giúp các router hội tụ về một assignment; gossip có thể truyền thông tin theo cách yếu hơn và cần chấp nhận hoặc giải quyết khả năng hai phía thấy map khác nhau.

## 16. Secondary index có thể biến lookup thành fan-out

Query có shard key thường đi tới đúng shard. Nhưng nếu tìm theo trường phụ như màu xe hoặc email mà index không cho biết record ở đâu, database có thể cần hỏi mọi shard. Local index làm write đơn giản hơn nhưng query toàn cục phải fan-out; global index có thể tìm posting list từ nơi khác nhưng làm write và tính tươi phức tạp hơn.

Đây là lý do “đã có index” chưa đủ để kết luận query chỉ chạm một node. Cần biết index được chia theo record hay theo giá trị tra, query trả ID hay record thật, và kết quả có thể trễ đến mức nào. Bài Database [rebalance, hotspot và secondary index](/vi/notes/database/shard-rebalancing-hotspots-and-secondary-indexes/) phân tích hai cách index và chi phí của chúng.

## 17. Sharded cache cần được đánh giá cùng đường fallback

Cache có thể được nhân bản để mỗi cache instance giữ cùng các mục, hoặc shard để mỗi instance giữ một tập mục riêng. Shard cache tăng phần dataset nằm trong tổng RAM, nhưng mất một shard có thể làm nhiều request miss cùng lúc. Nếu origin chỉ chịu được lưu lượng khi cache hit, cache trở thành một phần của capacity contract dù dữ liệu cache có thể dựng lại.

Một cache shard được replicated có thể chịu lỗi instance trong shard, đổi lại cần thêm tài nguyên và vận hành. Dù cache phân chia theo key nào, key phải đại diện cho mọi thuộc tính làm response khác nhau. Hãy load-test cả lúc cache bình thường và lúc miss tăng; phần chính sách freshness, invalidation và stampede được tách sang bài thiết kế cache chuyên sâu.

Ví dụ Chương 6 của *Designing Distributed Systems* tách hai đại lượng thường bị gộp làm một: số request mỗi cache instance xử lý được và lượng dữ liệu khác nhau mà toàn cụm có thể giữ. Phần tính dung lượng, hit rate, tải origin và đường lỗi nằm ở bài [thiết kế cache](/vi/notes/system-design/cache-design-invalidation-and-stampedes/); không thể suy ra hit rate chỉ từ tổng RAM.

## 18. Scatter/gather chia công việc của một request

Sharding theo key định tuyến request tới một owner hoặc tập shard xác định. **Scatter/gather** giải một bài toán khác: một request được chia thành nhiều phần việc, gửi song song tới nhiều leaf, rồi root thu và ghép các phần để trả lời client.

~~~mermaid
flowchart LR
    C[Client query] --> R[Root / coordinator]
    R --> A[Leaf A]
    R --> B[Leaf B]
    R --> D[Leaf C]
    A --> R
    B --> R
    D --> R
    R --> M[Merge partial results]
    M --> C
~~~

Nó hữu ích khi các phần tính toán tương đối độc lập, chẳng hạn tìm các term trong nhiều index hoặc cộng các phần tổng hợp. Fan-out không tự tạo kết quả đúng: root phải biết mỗi leaf đã làm phần nào, cách khử trùng lặp và phép gộp có giữ đúng ý nghĩa query không.

Trong mô hình root distribution ở Hình 7-1, root chia một request thành nhiều việc nhỏ, gửi tới các leaf rồi ghép các phần trả lời. Nếu một phép tính mất một phút trên một lõi và có 30 phần thật sự độc lập, 30 lõi có thể đưa thời gian tính lý tưởng xuống khoảng hai giây. Đó chỉ là giới hạn lý tưởng: chia request, gửi mạng, đọc dữ liệu và ghép kết quả vẫn tốn thời gian; càng nhiều leaf thì phần overhead ấy càng lớn. Khi một leaf phản hồi chậm vì máy khác đang tranh tài nguyên, root cũng có thể điều phối việc tới những leaf phù hợp hơn. Phân tán computation có thể vượt giới hạn CPU của một máy, nhưng không biến network, memory hay disk thành tài nguyên vô hạn.

## 19. Term-sharded và data-sharded search ghép kết quả khác nhau

Ví dụ trong sách bắt đầu bằng một inverted index: mỗi từ như `cat` ánh xạ tới danh sách tài liệu có từ đó. Root tách truy vấn `cat AND dog` thành hai việc: leaf tra `cat` trả `{doc1, doc2, doc4}`, leaf tra `dog` trả `{doc1, doc3, doc4}`. Root lấy **giao** hai posting list, `{doc1, doc4}`, vì tài liệu phải xuất hiện ở cả hai danh sách mới thỏa điều kiện AND. Đây là chia phần tính toán theo term; ví dụ không quy định một giao thức phân bố hay di chuyển index cụ thể.

Khi toàn bộ tập document quá lớn để một máy giữ, **leaf sharding** chia dữ liệu thành các tập riêng. Root gửi nguyên truy vấn `cat AND dog` tới từng leaf; mỗi leaf tìm trong phần mình giữ. Trong Hình 7-3, ba leaf lần lượt trả `{doc1, doc5}`, `{doc15}` và `{doc22, doc28}`, nên root lấy **hợp** để tạo kết quả toàn cục. Nếu các shard có vùng dữ liệu chồng lấn, root còn phải khử trùng lặp. Fan-out đến mọi shard là cái giá để tìm kết quả khi request không chỉ ra shard đích.

Hai phép gộp khác nhau vì root đang chia những thứ khác nhau: **nhiều posting list của term trong một truy vấn AND** cần giao; **các phần kết quả từ những shard document độc lập** cần hợp. Đừng chọn phép gộp chỉ dựa vào tên “scatter/gather”. Hãy viết rõ mỗi leaf sở hữu term, document, khoảng dữ liệu hay phép tính nào, rồi suy ra phép toán bảo toàn đúng nghĩa truy vấn.

## 20. Fan-out khuếch đại tail latency và lỗi

Nếu root cần mọi leaf mới trả lời được, thời gian của request bị quyết định bởi leaf chậm nhất. Thêm leaf giúp chia nhỏ công việc nhưng cũng thêm network hop, parse, queue và cơ hội xuất hiện một phần đuôi chậm. Overhead nhỏ trên mỗi leaf cuối cùng có thể lớn hơn phần logic ứng dụng được chia nhỏ, nên lợi ích của parallelism không tăng vô hạn.

Sách minh họa bằng một leaf có p99 là 2 giây: xác suất leaf chậm ít nhất ở ngưỡng ấy là 1%. Nếu một request phải chờ cả năm leaf độc lập, xác suất ít nhất một leaf chậm là `1 - 0.99^5 ≈ 4,9%`; vì vậy khoảng đuôi 2 giây có thể xuất hiện gần mức p95 của request tổng hợp. Với 100 leaf, xác suất này là `1 - 0.99^100 ≈ 63,4%`. Đây là phép tính minh họa, dựa trên giả định xác suất của các leaf độc lập và cùng ngưỡng; lỗi tương quan do chung network, database hoặc đợt deploy làm mô hình không còn đúng. Nếu mọi leaf đều bắt buộc thành công, cùng công thức áp dụng cho xác suất có ít nhất một leaf lỗi.

Vì vậy thêm shard không làm request fan-out tự nhanh hơn vô hạn. Phải đo percentile của toàn request, đặt deadline chung, giới hạn số leaf và tối ưu phần công việc root/gather. Lỗi ở một leaf cần được biểu diễn đúng: trả partial có nhãn, retry an toàn trong budget, hoặc báo thất bại — không âm thầm gọi kết quả thiếu là đầy đủ.

## 21. Replicate từng leaf để chịu lỗi, không phải để bỏ fan-out

Một hệ thống scatter/gather có thể nhân bản từng shard leaf. Với mỗi phần dữ liệu cần truy vấn, root gửi subrequest tới một replica khỏe của shard đó thay vì phụ thuộc một tiến trình duy nhất. Một instance hỏng khi còn replica khỏe không nhất thiết làm request thất bại; các replica cũng có thể được nâng cấp lần lượt trong lúc còn tải, hoặc nâng cấp nhiều shard cùng lúc nếu chấp nhận tốc độ rollout tương ứng. Mức chịu lỗi vẫn phụ thuộc replica độc lập đến đâu và mỗi leaf còn phục vụ được hay không.

Chương 6 cũng dùng cách ghép “mỗi shard có nhiều replica” cho cache. Đây là cùng một cấu trúc tổng quát, nhưng ý nghĩa khi mất dữ liệu khác nhau: mất replica cache thường làm giảm khả năng phục vụ cache; mất mọi replica của một search leaf có thể làm thiếu một phần dữ liệu thật của truy vấn. Cache miss và tải fallback được phân tích riêng trong bài [thiết kế cache](/vi/notes/system-design/cache-design-invalidation-and-stampedes/).

Nhân bản leaf không đổi việc query vẫn cần các shard dữ liệu khác nhau. Nếu shard 3 mất hết replica, query cần shard 3 vẫn thiếu phần dữ liệu. Việc chọn replica khỏe cũng không chữa được hotspot nếu mọi replica của cùng shard cùng nhận quá nhiều tải; khi đó cần chia hoặc tách workload và đánh giá ảnh hưởng lên routing/query.

## 22. Thiết kế trước khi thêm shard

Với mỗi query quan trọng, ghi lại partition key, shard đích, số shard bị chạm, dữ liệu nào trả về, phép gộp và deadline. Sau đó kiểm tra tải lệch, failure domain, thao tác ghi liên shard, nhu cầu rebalancing và hành vi khi một phần kết quả không tới.

| Câu hỏi | Điều cần làm rõ |
| --- | --- |
| Vì sao một máy không đủ? | Dung lượng, write throughput, compute, hay một key cụ thể đang nghẽn? |
| Key nào quyết định nơi lưu? | Query thường có key ấy không; key có ổn định và phân bố hợp lý không? |
| Query có thể chạm nhiều shard? | Fan-out bao nhiêu, root ghép ra sao, truy vấn nào không cần đủ mọi shard? |
| Một tenant/key nóng thì sao? | Tách riêng, thêm bucket, đổi key hay chịu thêm read/transaction coordination? |
| Thêm hoặc mất node thì sao? | Logical shards, map, copy/catch-up/cutover và giới hạn tài nguyên là gì? |
| Một leaf lỗi thì sao? | Kết quả partial có ý nghĩa không; API nói rõ độ đầy đủ và có thể retry thế nào? |

Chỉ thêm shard khi phần việc có thể chia thật sự, router biết vị trí hiện tại, và truy vấn quan trọng vẫn đáp ứng contract khi dữ liệu được phân tán. Nếu không, cụm lớn hơn chỉ có nhiều node để phối hợp.

## Tự kiểm tra

### 1. Tăng từ 10 node lên 20 node nhưng mọi request của Acme vẫn dùng `tenant_id=acme`. Vì sao node mới không nhất thiết làm giảm tải Acme?

**Trả lời:** Cùng shard key có thể vẫn ánh xạ tới cùng owner. Cần chia workload của Acme bằng key/bucket phù hợp hoặc tách tenant; chỉ chuyển shard của tenant khác không chia một key nóng.

### 2. Hash phân tenant đều. Một tenant vẫn chiếm 60% write. Hash đã hỏng?

**Trả lời:** Không. Hash phân bố key, không cân bằng lượng request của mỗi key. Phải nhìn skew của workload và hot key.

### 3. Tại sao range key timestamp có thể làm shard hiện tại nóng?

**Trả lời:** Ghi mới đều rơi vào cuối range đang hoạt động. Các shard chứa thời gian cũ nhận ít write cho tới khi ranh giới hoặc key design thay đổi.

### 4. Khi thêm node, tại sao `hash(key) % N` thường làm nhiều key chuyển owner?

**Trả lời:** Thay `N` đổi phần dư của phần lớn hash. Logical shard cố định hoặc consistent hashing giảm lượng remap nhưng vẫn cần chuyển owner và metadata an toàn.

### 5. Salting key nóng chữa write load ra sao, và read phải trả gì?

**Trả lời:** Nó chia write thành nhiều bucket. Truy vấn tổng phải đọc bucket liên quan rồi gộp, đồng thời cần biết key nào đang được chia.

### 6. Một query có local secondary index nhưng không có partition key cần làm gì?

**Trả lời:** Query có thể phải gửi tới mọi shard rồi gộp kết quả. Index tồn tại không có nghĩa nó là global index có thể định tuyến tới một nơi.

### 7. Term-sharded search tìm `cat AND dog` thường giao hay hợp hai posting list?

**Trả lời:** Giao, vì document phải xuất hiện trong cả danh sách `cat` và `dog`.

### 8. Mỗi leaf đã chứa các document khác nhau. Root thường hợp hay giao kết quả của các leaf?

**Trả lời:** Hợp các kết quả cục bộ, vì mỗi leaf tìm trên một phần riêng của toàn bộ dataset.

### 9. Mỗi leaf có p99 là 2 giây. Vì sao p99 của request fan-out không nhất thiết vẫn là 2 giây?

**Trả lời:** Root chờ leaf chậm nhất. Khi phải chờ nhiều leaf, xác suất có ít nhất một leaf ở phần đuôi tăng theo `1 - (1-p)^n` nếu giả sử độc lập.

### 10. Một replica của shard leaf hỏng. Replicate shard giải quyết được gì và chưa giải quyết được gì?

**Trả lời:** Replica khỏe khác của cùng shard có thể nhận subrequest. Nó không thay thế một shard khác chứa phần dữ liệu khác, và không tự chia tải của một hot key.

## Nguồn và phạm vi

- Martin Kleppmann, *Designing Data-Intensive Applications*, ấn bản 2, chương 7, PDF vật lý pp.275–300. Bài này dùng các phần về mục tiêu sharding, shard key, tenant placement, range/hash, rebalance, hot spot, routing và query nhiều shard. Cơ chế database chi tiết về placement, secondary index, migration và transaction được nối sang các bài Database đã nêu ở trên.
- Sam Newman, *Building Microservices*, chương 11 “Microservices at Scale”, PDF vật lý pp.242–244: ví dụ catalog đọc trên 100 lần mỗi write; gợi ý cache trước theo workload; read replica và eventual consistency; sharding, query liên shard có thể tính nền rồi phục vụ kết quả lưu sẵn (sách nêu MongoDB map/reduce), rebalance nền; và vì sao sharding không tự bảo đảm resilience. Tỷ lệ và sản phẩm là ví dụ theo ấn bản.
- Brendan Burns, *Designing Distributed Systems*, chương 6 “Sharded Services”, PDF vật lý pp.74–87 (trang in 59–72), và chương 7 “Scatter/Gather”, pp.88–95. R0074 audit pp.74–81; R0082 audit pp.82–86 và xác nhận p.87 trống; R0088 audit pp.88–95, p.96 mở Chương 8. Bài này tổng hợp sharding dịch vụ, chọn khóa, consistent hashing, replicated shard và hot shard; chính sách cache chuyên sâu thuộc bài cache riêng. Cấu hình NGINX consistent hash được đối chiếu với [tài liệu upstream chính thức](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#hash); quy tắc fragment HTTP theo [RFC 9110 §7.1](https://www.rfc-editor.org/rfc/rfc9110.html).
- Bài tập trung vào cách phân chia dữ liệu/công việc và hợp đồng của query. Nó không chỉ định một database, consistent-hash implementation, hay chính sách partial response phù hợp cho mọi hệ thống; các quyết định đó cần được kiểm tra theo workload và consistency contract thực tế.

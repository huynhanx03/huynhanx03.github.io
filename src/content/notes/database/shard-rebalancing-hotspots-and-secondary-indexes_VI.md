---
title: "Khi dữ liệu và tải không còn chia đều"
category: "Database"
description: "Hiểu vì sao hash vẫn để lại hot key, cách rebalance shard khi hệ đang chạy, và khác biệt giữa local với global secondary index."
updated: 2026-11-05
translationKey: "database/shard-rebalancing-hotspots-and-secondary-indexes"
---

Ở bài trước, ta chọn partition key rồi lần theo đường `key → shard → node`. Bản đồ đó không đứng yên mãi: dữ liệu tăng, node được thêm hoặc tháo, tenant lớn dần, một tháng có nhiều sự kiện hơn tháng khác, và một query mới có thể tìm theo cột chưa được dùng để chia shard. Khi phân bố dữ liệu hoặc request thay đổi, một cụm từng cân bằng có thể trở nên lệch tải.

Giải quyết vấn đề này gồm hai việc khác nhau: **di chuyển shard mà không làm mất hoặc ghi trùng dữ liệu**, và **chọn cấu trúc partition/index phù hợp với workload mới**. Chỉ nhìn số record mỗi shard là chưa đủ; ta còn cần biết request tập trung ở đâu và truy vấn cần chạm những shard nào.

## Nhiều key không đảm bảo nhiều tải được chia đều

Hash partitioning giúp các key khác nhau phân tán đều hơn, nhưng database thường định tuyến mọi bản ghi của cùng một partition key đến cùng một shard. Nếu một tenant có 40% dữ liệu, hoặc một khách hàng nổi tiếng nhận phần lớn lượt xem, shard giữ key đó vẫn có thể nóng. Ta cần phân biệt:

- **Hot shard:** một shard nhận lượng dữ liệu hoặc request lớn hơn nhiều shard khác.
- **Hot key:** một partition key cụ thể nhận quá nhiều request hoặc chứa quá nhiều dữ liệu.
- **Skew:** phân bố dữ liệu hoặc workload không đều giữa các shard.

Consistent hashing giúp hai điều khác: phân bố số key giữa các shard tương đối đều và giảm số key phải chuyển khi số shard thay đổi. Chữ “consistent” ở đây không nói tới consistency của replica hay ACID. Quan trọng hơn, cân bằng **số lượng key** không đồng nghĩa với cân bằng **dung lượng** hoặc **tần suất truy cập**. Một key được gọi bằng hash ổn định vẫn có thể nhận nhiều request gấp hàng nghìn lần key khác.

Ví dụ, bảng `orders` được shard theo `customer_id`. Hash có thể phân đều một triệu khách thành các shard, nhưng một khách hàng cực lớn tạo ra 20 triệu đơn và phần lớn truy vấn. Shard của khách đó vẫn thành điểm nghẽn. Hash không thể tự chia một partition key thành nhiều shard nếu mọi order của khách phải được tìm từ cùng key.

## Cách xử lý hot key phụ thuộc loại tải

Nếu event được xếp theo `created_at`, các record mới liên tục đi vào cuối range hiện tại. Chẳng hạn, khi nhiều thiết bị cùng ghi sự kiện lúc 10:05, shard đang giữ khoảng thời gian mới nhất nhận hầu hết write; split các range cũ không tự làm phần đuôi này hết nóng. Có thể đổi ranh giới shard, dùng hash-range hoặc thêm thành phần có nhiều giá trị như `sensor_id` vào trước timestamp. Khi nhiều sensor hoạt động, write của cùng khoảng giờ được dàn ra; đổi lại, truy vấn cho mọi sensor trong một khoảng giờ có thể phải hỏi nhiều shard.

Nếu chính **một key đơn lẻ** quá nóng, có thể gắn suffix ngẫu nhiên vào key để biến một key thành nhiều bucket. Chẳng hạn, thêm hai chữ số tạo tối đa 100 key con:

`customer:42 → customer:42:00 ... customer:42:99`

Write được rải qua các bucket, nhưng đọc tổng của khách hàng giờ phải hỏi cả 100 bucket rồi cộng/ghép kết quả. Tổng khối lượng đọc không tự giảm; cách này đổi áp lực write tập trung lấy thêm công việc cho read. Nó cũng cần metadata để chỉ đánh dấu những key thực sự nóng và cần bước gộp khi đọc. Không nên thêm suffix cho mọi khách hàng, vì phần lớn key không cần thêm độ phức tạp này.

Một shard riêng cho hot key có thể cô lập ảnh hưởng để key đó không làm chậm các key khác, nhưng một mình shard riêng không chia request của hot key ra nhiều node. Cách làm phù hợp phụ thuộc việc key nóng cho write hay read, mức độ nóng thay đổi theo thời gian, và liệu ứng dụng có chấp nhận fanout/gộp kết quả hay không. Một bài đăng viral có thể nóng vài ngày rồi hết; chiến lược cho một key read-heavy vì thế không nhất thiết giống key write-heavy.

## Rebalance là đổi shard nào nằm trên node nào

Khi node mới được thêm vào, database có thể chia shard lớn thành các shard nhỏ hơn, chuyển một số shard hiện có sang node mới, hoặc cắt một range thành nhiều phần. Khi node bị gỡ, các shard của nó phải được đặt lại trên những node còn lại. Mục tiêu là phân bố lại dữ liệu và tải, nhưng mỗi cách đều phải chuyển dữ liệu và cập nhật nơi nhận request.

Với **range sharding**, shard có thể được split khi vượt ngưỡng kích thước hoặc giữ write throughput cao trong một khoảng thời gian. Một số hệ thống còn đặt giới hạn dung lượng tối đa cho mỗi shard; khi dataset lớn lên, số shard cần quản lý vì thế cũng tăng. Sách đưa ngưỡng 10 GB của HBase làm ví dụ cho phiên bản được mô tả, không phải cấu hình mặc định chung cho mọi database hiện nay. Nếu nhiều dữ liệu bị xóa, các range nhỏ kề nhau đôi khi được merge.

Một shard nóng có thể bị split vì write throughput cao ngay cả khi nó chưa chứa nhiều dữ liệu. Điều đó có thể dàn write mới ra nhiều shard, nhưng không làm phần dữ liệu cũ biến mất: hệ thống phải phân phối lại các record. Việc split tốn I/O vì dữ liệu được ghi sang các file mới, gần giống một lần compaction. Nếu shard đã quá tải, chi phí di chuyển có thể làm tình hình xấu hơn trước khi tải mới được phân tán.

Với **fixed logical shards**, database tạo trước nhiều shard logic hơn số node rồi gán nhiều shard cho mỗi node. Chẳng hạn, cụm 10 node có thể bắt đầu với 1.000 shard logic, khoảng 100 shard mỗi node. Khi thêm node thứ 11, hệ thống đổi owner của một phần shard nguyên vẹn; hash của key vẫn chọn shard logic cũ nên không phải tính lại mapping của mọi key. Số shard có thể được chọn để chia tương đối đều cho nhiều quy mô cụm, không nhất thiết là lũy thừa của hai; nếu node có năng lực khác nhau, node mạnh hơn có thể nhận nhiều shard hơn.

Lựa chọn này đổi một bài toán lấy một bài toán khác. Nếu ban đầu có quá ít shard, ta sẽ không có đủ đơn vị để phân phối tải cho nhiều node; khi số node vượt số shard, không thể cấp cho mỗi node ít nhất một shard. Nếu tạo quá nhiều shard nhỏ, việc quản lý và xử lý metadata tăng lên. Kích thước mỗi shard cũng phụ thuộc tổng lượng dữ liệu: shard quá lớn làm di chuyển và phục hồi sau khi node hỏng tốn thời gian; shard quá nhỏ làm tăng số đơn vị cần theo dõi. Khi dữ liệu lớn hơn dự tính, cần split và ghi lại các shard, thường dùng thêm disk tạm và I/O; một số hệ thống không cho reshard khi vẫn nhận write nên có thể cần cửa sổ dừng ghi. Vì thế, số shard ban đầu cần dựa trên dung lượng, tốc độ tăng, số node dự kiến và khả năng chuyển dữ liệu của engine.

### Theo dõi một range từ trước tới sau khi chuyển

Giả sử node `A` sở hữu key range `H–M`, node `B` sở hữu `N–Z`, và ta muốn chuyển `H–M` sang node mới `C`, rồi tách range đó thành hai phần. Bảng dưới mô tả một protocol trực tuyến ở mức khái niệm; chi tiết cụ thể tùy database:

| Pha | Ownership và routing | Việc database cần bảo đảm |
| --- | --- | --- |
| Trước | `A` là owner của `H–M`; request tới `A` | `A` phục vụ read/write theo protocol hiện hành |
| Đang copy | `A` tiếp tục là owner; `C` nhận snapshot rồi bắt kịp những write mới | Bản copy tại `C` không được coi là authoritative trước khi bắt kịp |
| Chuyển quyền | Cụm xác nhận `C` đã bắt kịp, đổi ownership epoch/map, ngăn owner cũ nhận write mới | Request đang bay tới `A` phải hoàn tất, được chuyển hướng hoặc bị từ chối an toàn |
| Sau | Map chỉ `C` là owner cho phần range mới; router cập nhật | Chỉ xóa bản cũ ở `A` sau khi không còn cần cho phục hồi hoặc replication |

Điểm quan trọng là không được để hai node cùng nhận những write độc lập cho cùng một range rồi hy vọng merge sau sẽ tự đúng. Trong lúc copy, hệ thống cần theo dõi write phát sinh sau snapshot. Khi cutover, mọi request phải biết ownership nào có hiệu lực; request tới node giữ map cũ cần được xử lý theo epoch hoặc cơ chế tương đương. Nếu không, một client có thể ghi vào `A`, client khác ghi vào `C`, còn bản sao cập nhật không đầy đủ sẽ làm mất hoặc nhân đôi kết quả.

Bản đồ owner cũng là metadata phân tán và phải có một cách cập nhật có thẩm quyền. Nếu hai node giữ hai góc nhìn khác nhau rồi cả hai vẫn nhận write, range sẽ có hai owner trên thực tế. Một số hệ thống điều phối assignment bằng dịch vụ nhất quán; cách dùng gossip thì cần tính đến khoảng thời gian các node chưa cùng thấy bản cập nhật. Dù cơ chế cụ thể nào được chọn, epoch, lease, fencing hoặc cơ chế tương đương phải ngăn owner cũ tiếp tục ghi sau khi quyền đã chuyển.

Một hệ thống cũng cần quyết định cách xử lý query đang chạy khi ownership đổi. Nếu router phát kết quả từ cả bản cũ lẫn bản mới, query có thể nhìn thấy record hai lần; nếu bản mới chưa bắt kịp, query có thể bỏ sót update. Thế nên “copy file xong” chưa có nghĩa là chuyển shard xong: data copy, write mới, metadata ownership và request đang bay phải được đưa qua cùng một ranh giới an toàn.

## Tự động rebalance hay để người vận hành quyết định?

**Tự động hoàn toàn** có thể giảm việc cấu hình và thích ứng nhanh khi workload tăng giảm. Nhưng rebalance tốn tài nguyên: vừa chuyển lượng dữ liệu lớn, vừa phải tiếp tục nhận read/write. Nếu cụm đang gần giới hạn throughput, quá trình chuyển có thể kéo dài, làm network và node bận thêm, khiến request thường ngày chậm đi.

Một rủi ro khác xuất hiện khi tự động rebalance đi cùng failure detector. Một node chỉ phản hồi chậm vì quá tải có thể bị kết luận nhầm là đã chết. Nếu hệ thống lập tức chuyển shard khỏi node đó, nó lại tạo thêm tải cho network và các node còn lại. Các node mới quá tải rồi cũng bị nghi ngờ, tạo thành cascading failure. Tự động hóa không làm cho tín hiệu “node hỏng” trở nên chắc chắn hơn.

**Rebalance thủ công** chậm hơn nhưng cho phép người vận hành chọn thời điểm và giới hạn tốc độ chuyển. Nó hữu ích trước một đợt tải đã biết, chẳng hạn đợt mở bán vé, hoặc khi cần dừng để hiểu vì sao shard nóng. Một số hệ thống chọn cách giữa: tự đề xuất assignment mới, nhưng chỉ áp dụng sau khi con người xem và xác nhận. Không có lựa chọn chung tốt nhất; cần cân bằng giữa tốc độ phản ứng, tải nền, khả năng giám sát và nguy cơ chuyển shard theo một nhận định sai.

## Secondary index không nằm gọn trong shard key

Partition key giúp tìm shard chứa bản ghi, nhưng secondary index trả lời câu hỏi khác: “Tìm tất cả bản ghi có giá trị ở cột này.” Nếu bảng được chia theo `listing_id` mà người dùng lọc xe theo `color`, màu xe không cho ta biết listing nằm ở shard nào. Vì thế, database phải chọn secondary index được tổ chức ra sao.

Key-value store thường không có secondary index tích hợp sẵn; cơ sở dữ liệu quan hệ thường có, còn cơ sở dữ liệu document cũng hay hỗ trợ. Full-text search là một ví dụ quen thuộc: từ tìm kiếm không phải khóa partition nhưng phải dẫn tới nhiều bản ghi. Nếu tự dựng index cho key-value store bằng mapping như `color:red → [listing IDs]`, ứng dụng phải giữ mapping đó đồng bộ với dữ liệu chính. Hai lần ghi có thể đua nhau hoặc một lần thành công còn lần kia thất bại; khi ấy index có thể trỏ tới record không còn tồn tại hoặc bỏ sót record mới. Đây là một quan hệ dữ liệu cần tính nhất quán và có thể cần transaction qua nhiều đối tượng, không chỉ là một map phụ vô hại.

### Local index: một index nhỏ trong mỗi shard

Mỗi shard giữ index cho đúng các record của shard đó. Khi thêm xe màu đỏ vào shard `S0`, shard ấy thêm ID xe vào danh sách `color:red` cục bộ. Việc ghi record và index chỉ cần chạm cùng shard, nên cập nhật tương đối gọn.

Trong information retrieval, kiểu này còn được gọi là **document-partitioned index**: shard giữ các term và ID của những document thuộc shard ấy.

| Shard | Local posting list `color:red` |
| --- | --- |
| `S0` | `[listing-12, listing-18]` |
| `S1` | `[listing-44]` |
| `S2` | `[listing-57, listing-62]` |

Nếu client biết `listing_id` hoặc partition key, database có thể tới đúng shard. Nhưng query “tìm tất cả xe màu đỏ” không biết các ID trước. Nó phải gửi yêu cầu tới mọi shard, lấy các posting list rồi ghép. Các shard có thể chạy song song, song query vẫn chờ các phần cần thiết, tốn network và có thể bị chi phối bởi shard chậm nhất. Thêm shard tăng dung lượng dữ liệu nhưng không làm query này rẻ hơn; mỗi shard mới còn phải nhận thêm một request.

Local index phù hợp khi phần lớn query đã có partition key hoặc chỉ cần kết quả từ một shard, và ta muốn giữ write đơn giản. Nếu query phụ theo status/color/tag phải quét hết shard liên tục, cần đo chi phí scatter-gather thay vì mặc định rằng “đã có index” thì lookup chỉ tốn một lần.

### Global index: chia index theo giá trị được tìm

Một global index bao phủ record của mọi primary-data shard. Nhưng đặt toàn bộ index lên một máy sẽ tạo bottleneck mới, nên index cũng được shard — thường theo giá trị đang tra. Ví dụ, index của `color` đặt toàn bộ posting list cho `red` vào shard index sở hữu term `red`, dù các listing thật nằm ở nhiều primary shard.

Vì chia theo giá trị/term cần tìm, global index còn được gọi là **term-partitioned index**. Term có thể là từ trong văn bản hoặc một giá trị cột như `color=red`.

Khi tìm `color=red`, hệ thống hỏi một shard của global index để lấy danh sách ID. Nếu muốn lấy toàn bộ record xe, nó tiếp tục tới các shard đang giữ những ID đó. Nếu query có hai điều kiện như `color=red AND make=Honda`, hai posting list có thể nằm ở hai index shard khác nhau; hệ thống phải lấy và giao hai danh sách ID. Danh sách dài khiến việc truyền và giao posting tốn thời gian.

| Thuộc tính | Local secondary index | Global secondary index |
| --- | --- | --- |
| Index được chia theo | Shard của record gốc | Giá trị/term đang tìm, độc lập với primary shard |
| Read khi không biết partition key | Gửi query tới mọi shard rồi ghép | Thường lấy posting list từ một index shard cho một term |
| Lấy record thật | Đã ở shard chứa local index; có thể cần đọc nhiều shard | Posting list chứa ID; vẫn phải gọi các shard sở hữu record |
| Write một record | Cập nhật record và local index trong shard đó | Có thể cập nhật record shard cùng một hay nhiều index shard |
| Rủi ro chính | Fanout, tail latency và mỗi shard xử lý mọi query | Distributed write/transaction hoặc index bất đồng bộ có thể stale |

Global index giúp một số truy vấn selective tránh broadcast tới mọi shard, nhất là khi lượng đọc lớn và posting list không quá dài. Đổi lại, một lần ghi có thể chạm shard chứa record và shard chứa index term. Database có thể phối hợp transaction để cập nhật cùng nhau, hoặc cập nhật index bất đồng bộ; cách thứ hai giảm phối hợp trên write nhưng một truy vấn có thể chưa thấy record vừa ghi. Cần biết API và consistency contract cụ thể, đừng mặc định global index đồng bộ với primary data.

Chuyển từ local sang global không phải chỉ tạo thêm một bảng index. Hệ thống phải backfill index từ record hiện có, giữ index bắt kịp write trong lúc backfill, chuyển query sang index mới đúng thời điểm, rồi dọn index cũ. Nếu nhiều index term đổi shard khác nhau, một primary write có thể cần cập nhật nhiều nơi. Ngược lại, chuyển về local index có thể bỏ bớt cross-shard write nhưng khiến read phải fanout. Nên chọn cấu trúc theo tỉ lệ read/write, độ chọn lọc, chiều dài posting list và consistency cần thiết.

Để hình dung cách các engine áp dụng, ấn bản DDIA này nêu MongoDB, Riak, Cassandra, Elasticsearch, SolrCloud và VoltDB làm ví dụ về local secondary indexes; CockroachDB, TiDB và YugabyteDB là ví dụ về global indexes. Sách cũng nói DynamoDB hỗ trợ cả hai, nhưng cập nhật global index bất đồng bộ nên read có thể thấy dữ liệu cũ. Đây là ví dụ theo ấn bản sách; chi tiết hành vi phụ thuộc sản phẩm và phiên bản.

## Đổi partition strategy cũng là một lần di chuyển dữ liệu

Workload có thể đổi. Lúc đầu query theo `customer_id` nhiều; sau đó báo cáo theo `created_at` mới thành đường chính. Không có câu lệnh đổi partition key nào khiến dữ liệu cũ tự nằm đúng chỗ mới. Database hoặc đội vận hành phải phân phối lại record, cập nhật index, giữ write mới đồng bộ trong lúc chuyển và thay routing map.

Việc này có thể cần thêm dung lượng tạm thời, gây network/disk load và làm phức tạp rollback. Nếu chỉ thay key nhưng không kiểm tra lại query, ta có thể chữa một truy vấn và khiến nhiều transaction phổ biến khác thành cross-shard. Trước khi đổi, hãy liệt kê truy vấn quan trọng, dữ liệu cần backfill, đường write trong thời gian di chuyển, thời điểm cutover và cách phát hiện record lệch hoặc index thiếu.

## Tự kiểm tra

**Hash đã phân customer ID đều mà một tenant vẫn làm node quá tải. Tại sao?** Hash cân bằng phân bố key, không biết tenant đó có nhiều dữ liệu hay request hơn. Mọi record của cùng partition key vẫn có thể nằm cùng shard.

**Một shard vượt ngưỡng write rate nhưng còn ít dữ liệu; split có chắc làm node nhẹ ngay không?** Không. Split có thể chia write mới, nhưng database vẫn phải ghi lại hoặc di chuyển dữ liệu hiện có. I/O đó tốn tài nguyên đúng lúc shard đang nóng; lợi ích chỉ đến sau khi việc phân chia hoàn tất và tải mới được route tới các shard mới.

**Thêm suffix ngẫu nhiên cho key nóng giải quyết điều gì, và làm read ra sao?** Nó có thể chia write của một key thành nhiều bucket. Để đọc tổng trạng thái, database phải đọc các bucket rồi gộp; tổng read work không tự giảm và cần metadata để biết key nào đang được tách.

**Tại sao global index có thể làm query nhanh hơn nhưng write phức tạp hơn?** Query theo một term có thể lấy posting list từ một index shard, nhưng ghi record phải cập nhật cả primary shard lẫn shard của index; index bất đồng bộ còn có thể chưa thấy write mới.

**Vì sao tự tạo mapping `color → listing IDs` trong ứng dụng có thể sai lệch?** Vì cập nhật record và mapping là nhiều thay đổi riêng. Race hoặc lỗi giữa chừng có thể khiến index thiếu ID hoặc trỏ tới ID không còn hợp lệ; cần một cách phối hợp/khôi phục phù hợp với invariant của dữ liệu.

*Designing Data-Intensive Applications*, ấn bản 2, chương 7, PDF vật lý pp.281–296. Bài này nối từ cách chọn shard sang skew, hotspot, rebalance, ownership cutover và local/global secondary index; cách phối hợp transaction giữa shard sẽ được học ở các bài transaction phân tán.

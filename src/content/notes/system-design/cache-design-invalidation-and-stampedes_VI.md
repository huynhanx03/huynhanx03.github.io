---
title: "Thiết kế cache: độ mới, invalidation và stampede"
category: "System Design"
tags: ["system-design", "cache", "freshness", "invalidation", "stampede", "reliability"]
description: "Theo một bản cache từ lúc được tạo đến khi hết hạn, bị invalidation hoặc gây tải ngược lên nguồn; chọn freshness, coalescing và fallback theo hợp đồng dữ liệu."
updated: 2026-11-28
translationKey: "system-design/cache-design-invalidation-and-stampedes"
draft: false
---

Một trang danh mục có thể được yêu cầu hàng nghìn lần trong một phút dù dữ liệu chỉ đổi vài lần trong ngày. Nếu mỗi request đều truy vấn database, dựng response rồi mới trả về, ta làm lại cùng một công việc và buộc nguồn dữ liệu chịu toàn bộ lưu lượng đó. Cache giữ một kết quả đã tạo để lần sau có thể dùng lại.

Đổi lại, hệ thống có thêm một bản sao. Bản sao có thể cũ, bị xóa, mất kết nối hoặc cùng hết hạn với nhiều bản khác. Thiết kế cache vì thế phải trả lời cả hai câu: khi nào một bản còn được phép dùng, và hệ thống sẽ làm gì nếu nhiều request cùng cần tạo lại nó?

## 1. Cache là bản sao để giảm công việc lặp lại

Hãy tưởng tượng service danh mục nhận request cho sản phẩm 42. Lần đầu, ứng dụng đọc database, dựng representation tiếng Việt rồi giữ kết quả trong cache. Những request sau có thể lấy bản đó thay vì chạy lại truy vấn và phép dựng response.

Cache thường giúp giảm độ trễ, số lần đọc nguồn hoặc chi phí tính toán. Nó không tự làm dữ liệu đúng hơn. Một cache trả về kết quả cũ nhanh hơn vẫn là một lỗi nếu người dùng cần số dư hiện tại hoặc quyền truy cập vừa bị thu hồi.

Trước khi thêm cache, hãy xác định công việc nào đang bị lặp, key nào biểu diễn cùng một kết quả, và nguồn nào vẫn giữ sự thật có thẩm quyền. Nếu không biết cách dựng lại một giá trị sau khi cache mất, có thể ta đang lưu dữ liệu chính chứ không phải một bản cache.

## 2. Nhiều thứ được gọi là cache nhưng có hợp đồng khác nhau

CPU cache giữ cache line để giảm thời gian chờ RAM. Hệ điều hành dùng page cache để giảm đọc thiết bị lưu trữ. Database có buffer pool cho page và index. Ứng dụng có thể giữ entity, query result hoặc response trong RAM/Redis; trình duyệt, CDN và reverse proxy lại áp dụng quy tắc HTTP cho response.

Các lớp này không thay thế lẫn nhau. InnoDB buffer pool có thể khiến một page database được đọc từ RAM, nhưng query vẫn phải chạy. Application cache có thể bỏ qua cả query nếu kết quả phù hợp đã có. HTTP cache có thể tránh gọi application server, nhưng chỉ khi response, URI, header và freshness cho phép.

DDIA Chương 4 giải thích storage engine và phân biệt in-memory database với database dựa trên đĩa; sách chỉ nhắc một số hệ in-memory dùng cho cache. Phần đó giúp phân biệt RAM làm nơi phục vụ và RAM làm nơi giữ bản tạm, nhưng không phải một hướng dẫn đầy đủ về cache của ứng dụng. Bài này dùng cache shard và hit rate trong *Designing Distributed Systems*, rồi nối với các hợp đồng ứng dụng cụ thể.

## 3. Viết hợp đồng trước khi chọn TTL

Một mục cache cần có ít nhất bốn quyết định:

| Câu hỏi | Điều cần ghi rõ |
| --- | --- |
| Cache đang giữ gì? | Entity, query result, response hay phép tính đã hoàn tất |
| Nguồn nào có thẩm quyền? | Database, service sở hữu dữ liệu, hoặc chính cache nếu dữ liệu được thiết kế là bền |
| Bản cũ được phép dùng đến đâu? | Không được stale, tối đa 2 giây, hoặc tối đa 30 giây khi nguồn lỗi |
| Nếu cache không dùng được thì sao? | Đọc nguồn có giới hạn, trả stale, từ chối request hay trả lỗi có thể thử lại |

TTL không thay thế những quyết định này. Hai key đều sống 60 giây nhưng một key có thể là tên hiển thị ít đổi, còn key kia chứa quyền truy cập. Cùng một thời hạn không tạo ra cùng một mức rủi ro.

Hãy mô tả điều người dùng được phép quan sát. “Cache có TTL 30 giây” là chi tiết triển khai. “Một trang danh mục được phép phản ánh cập nhật chậm tối đa 30 giây” mới là hợp đồng freshness cần bảo vệ.

## 4. Cache key phải phân biệt mọi kết quả khác nhau

Một key như product:42 chỉ đúng nếu mọi request có key đó được phép nhận cùng một giá trị. Nếu response còn phụ thuộc vào tenant, ngôn ngữ, quyền, tiền tệ hay phiên bản schema, những chiều đó phải được thể hiện trong key hoặc được xử lý trước khi đọc cache.

Ví dụ, response của tenant A không được dùng cho tenant B chỉ vì cả hai cùng yêu cầu product 42. Response tiếng Việt cũng không được trả cho request tiếng Anh nếu nội dung đã được bản địa hóa. Key thiếu một chiều có thể biến lỗi freshness thành rò dữ liệu.

Đừng đưa mọi header, cookie hay toàn bộ request vào key một cách máy móc. Điều đó tạo rất nhiều biến thể và làm cache khó đạt hit. Hãy ghi ra các input thật sự làm kết quả đổi, chuẩn hóa chúng theo một cách duy nhất, rồi kiểm tra key có giữ đúng ranh giới tenant và quyền hay không. Ví dụ trong *Designing Distributed Systems* cho thấy thời điểm và IP có thể là nhiễu nếu chúng không đổi representation; path có thể giúp nhiều request tương đương dùng chung bản. Nếu response phụ thuộc khu vực, ngôn ngữ, query hoặc quyền thì cần đưa chiều đó vào key. Bài [sharding service](/vi/notes/system-design/sharding-routing-hotspots-and-scatter-gather/) giải thích thêm cách chọn key và ánh xạ key sang shard.

Với HTTP, fragment sau `#` không được gửi trong request tới server; proxy không thể đưa nó vào upstream key. RFC 9110 §7.1 loại fragment khỏi target URI ([RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html)). Với HTTP response, quy tắc key, Vary và validator thuộc bài [Cache HTTP, request có điều kiện và content negotiation](/vi/notes/go/api-caching-conditional-requests-and-negotiation/).

## 5. Cache-aside: ứng dụng quyết định khi nào nạp bản

Trong mô hình **cache-aside**, ứng dụng tự kiểm tra cache. Khi có miss, ứng dụng đọc nguồn chuẩn, lưu kết quả rồi trả response:

~~~mermaid
sequenceDiagram
    participant C as Client
    participant A as Application
    participant K as Cache
    participant D as Source of truth
    C->>A: Read product 42
    A->>K: GET product:42:vi:v3
    K-->>A: Miss
    A->>D: Read product 42
    D-->>A: Product version 18
    A->>K: SET value, expiry
    A-->>C: Return version 18
~~~

Khi đọc, ứng dụng xử lý ba kết quả riêng: có giá trị, chắc chắn không có giá trị, và không đọc được cache. Lỗi mạng tới cache không nhất thiết là một miss bình thường; nếu ta biến mọi lỗi thành miss, hàng nghìn request có thể cùng tràn xuống database.

Cache-aside chỉ nạp những key được hỏi. Nó dễ áp dụng và cho ứng dụng quyền quyết định invalidation, nhưng cũng đặt trách nhiệm freshness, keying, lỗi và chống tải trùng lên ứng dụng. Redis mô tả đúng luồng cache-aside này như một cách dùng Redis; đó là ví dụ sản phẩm, không phải bảo đảm tự động về consistency.

## 6. Các chính sách đọc và ghi giải quyết những việc khác nhau

Tên gọi giữa thư viện và sản phẩm có thể khác nhau. Hãy mô tả ai gọi nguồn nào, thứ tự cập nhật ra sao, và điều gì xảy ra khi một bước thất bại.

| Cách làm | Luồng dữ liệu | Chi phí hoặc giới hạn |
| --- | --- | --- |
| Cache-aside | Ứng dụng đọc cache; miss thì tự đọc nguồn và nạp cache | Dễ thêm, nhưng mỗi application phải xử lý miss và invalidation |
| Read-through | Ứng dụng gọi cache; cache tự dùng loader khi miss | Loader được gom tại một lớp; không tự giải quyết stale hay lỗi khi ghi |
| Refresh-ahead | Nạp lại sớm trước khi bản hiện tại hết hạn | Có thể giảm miss cho key nóng; tốn refresh dù không có request tiếp theo |
| Write-around | Ghi nguồn chuẩn rồi bỏ qua cache hoặc invalidation nó | Ghi không làm cache nóng lên; lần đọc sau có thể miss |
| Write-through | Một đường ghi cập nhật cache và nguồn theo một giao thức | Hai nơi vẫn có thể thành công/thất bại lệch nhau nếu không có transaction chung |
| Write-behind | Cache nhận ghi trước, nguồn được cập nhật sau | Chỉ an toàn khi chấp nhận và xử lý rõ mất ghi, retry, thứ tự và durability |

Với cache dẫn xuất thông thường, một lựa chọn phổ biến là ghi database trước rồi invalidation key sau khi commit. Cách đó tránh đưa giá trị chưa commit ra cho request khác, nhưng vẫn có một khoảng trống nếu ứng dụng dừng giữa commit và invalidation. Vì vậy, “write database rồi xóa cache” là một trình tự hữu ích chứ không phải transaction phân tán.

Write-behind không chỉ là một biến thể nhanh hơn của cache-aside. Nếu cache mất dữ liệu trước khi ghi xuống nguồn, thay đổi có thể mất. Khi cần đảm bảo ghi, phải có hàng đợi bền, mã idempotency, thứ tự theo key, retry và cách đối soát; nếu không có những điều đó thì đừng hứa dữ liệu sẽ được lưu.

## 7. Invalidation sau khi ghi vẫn có race

Giả sử record hiện ở phiên bản 7. Một request đọc nó trong lúc writer đang cập nhật lên phiên bản 8:

| Bước | Reader R | Writer W |
| --- | --- | --- |
| 1 | Cache miss | |
| 2 | Đọc version 7 từ database | |
| 3 | | Commit version 8 |
| 4 | | Xóa key trong cache |
| 5 | Ghi version 7 vào cache | |
| 6 | Request mới đọc cache và thấy version 7 | |

Invalidation ở bước 4 đã thành công, nhưng reader cũ ghi bản cũ trở lại ở bước 5. Nếu chỉ nhìn vào lệnh DEL, ta sẽ bỏ lỡ race giữa lần đọc nguồn và lần nạp cache.

Đây là lý do freshness phải có ngân sách cụ thể. TTL có thể giới hạn thời gian một bản stale còn được dùng sau khi nó được nạp lại, nhưng không chứng minh rằng giá trị đó luôn chỉ cũ tối đa TTL tính từ lúc commit. Muốn giới hạn chặt hơn, cần phối hợp version, thứ tự sự kiện, điều kiện ghi cache hoặc đọc lại nguồn theo yêu cầu.

## 8. Chọn cách giải quyết race theo bảo đảm cần có

Một **version trong cache value** giúp quan sát bản nào được lưu, nhưng ứng dụng phải có chuẩn để so sánh với version hiện tại. Nếu so sánh đòi hỏi truy vấn database mỗi lần, ta có thể mất phần lớn lợi ích cache.

Một **versioned key** có thể đặt kết quả dưới key chứa version; sau khi version hiện hành đổi, các reader mới dùng namespace mới, còn reader cũ không ghi đè key mới. Cách này cần một nguồn version đáng tin và quy tắc dọn key cũ.

**Outbox hoặc CDC** có thể phát sự kiện invalidation sau commit, giúp giảm nguy cơ một event bị mất giữa database và publisher. Sự kiện vẫn tới trễ; consumer có thể nhận trùng hoặc sai thứ tự, nên thường cần version và xử lý idempotent.

Một số hệ thống đọc hoặc ghi theo giao thức đồng bộ hơn, hoặc không dùng cache cho dữ liệu yêu cầu đọc mới nhất. Không có một kỹ thuật làm cho mọi cache-aside trở thành strongly consistent; phải chọn mức nhất quán và chi phí tương ứng.

## 9. Freshness là điều người dùng được phép thấy

Ta có thể mô tả freshness theo **max staleness**: response có thể phản ánh nguồn chậm nhất bao lâu. Ví dụ trang giới thiệu sản phẩm chịu được 20 giây; quyền truy cập thì không được dựa vào bản đã hết hiệu lực. Hai loại dữ liệu không nên dùng cùng một policy chỉ vì chúng cùng nằm trong Redis.

TTL đặt một giới hạn theo tuổi của mục cache kể từ lúc nó được nạp. Nó không đồng nghĩa với “mọi thay đổi nguồn sẽ hiện ra trong vòng đúng một TTL”: nguồn có thể đổi ngay sau lần đọc, event invalidation có thể trễ, reader cũ có thể nạp lại bản cũ, hoặc refresh có thể thất bại.

Nếu cần một giới hạn đầu-cuối, hãy tính cả thời gian từ lúc nguồn đổi tới lúc sự kiện tới cache, thời gian phục vụ stale được phép, retry và sai lệch đồng hồ nếu version dựa trên timestamp. Khi không thể đo hoặc bảo vệ từng phần, ghi rõ đó là ngân sách thiết kế chứ không phải bảo đảm đã chứng minh.

## 10. Stale-while-revalidate cho phép phản hồi cũ có giới hạn

Một cache có thể dùng hai mốc: **fresh_until** và **stale_until**. Trước mốc đầu, trả bản ngay. Trong khoảng giữa hai mốc, trả bản cũ có điều kiện trong khi một worker refresh ở nền. Sau mốc thứ hai, không được trả bản đó theo policy này.

~~~text
0 ───── fresh_until ───── stale_until ─────>
      trả bản mới       có thể trả stale     phải nạp lại
                         và refresh nền
~~~

Cách này hữu ích khi dữ liệu như mô tả sản phẩm có thể cũ vài giây nhưng request không nên bị dồn chờ database. Nó chỉ an toàn nếu sản phẩm đã chấp nhận giới hạn stale đó. Với quyền truy cập, giá trị số dư, trạng thái thanh toán hoặc dữ liệu mà stale có thể gây hành động sai, trả stale có thể nguy hiểm hơn trả lỗi.

Nếu refresh thất bại, hệ thống phải quyết định có tiếp tục trả stale, trong bao lâu và phát tín hiệu gì. “Serve stale on error” không nên biến một giới hạn vài giây thành một bản sao cũ không thời hạn.

## 11. Negative caching cũng có thể giữ sai kết luận

Cache miss có thể dẫn tới kết luận “record này không tồn tại”. Nếu mỗi lần một ID không tồn tại đều truy vấn nguồn, một client có thể tạo rất nhiều request trùng. **Negative caching** lưu kết quả vắng mặt trong một khoảng ngắn để giảm công việc đó.

Kết quả vắng mặt cũng có thể đổi: ID mới được tạo sau lần tra cứu, hoặc request bị từ chối vì quyền chứ không phải vì record không tồn tại. Dùng TTL ngắn, phân biệt not-found với forbidden và không cache lỗi timeout như thể nguồn đã xác nhận record không tồn tại.

## 12. Hết hạn, invalidation và eviction không phải một sự kiện

**Hết hạn** làm mục cache không còn được xem là fresh sau một thời gian. **Invalidation** chủ động làm bản cũ không thể dùng sau khi một sự kiện nghiệp vụ xảy ra. **Eviction** đẩy mục ra vì cache cần nhường chỗ hoặc theo policy bộ nhớ.

Cả ba có thể làm request tiếp theo gặp miss, nhưng nguyên nhân và cách phòng khác nhau. TTL xử lý tuổi; invalidation xử lý một thay đổi đã biết; eviction phản ánh giới hạn dung lượng. Một key bị eviction không có nghĩa database đã đổi. Một key còn TTL cũng không chứng minh nguồn chưa đổi.

Một cache cần giới hạn bộ nhớ và chính sách chọn mục có thể đuổi. Nếu dùng cùng cụm Redis cho cache có thể dựng lại và state quan trọng, eviction của nhóm này có thể làm hỏng hợp đồng của nhóm kia. Tách namespace không tự tạo isolation bộ nhớ hoặc failure domain.

## 13. Hai dạng stampede cần hai cách xử lý

**Hot-key expiry** xảy ra khi một key rất nóng vừa hết hạn. Nhiều request cùng miss đúng key đó và cùng đọc nguồn. **Synchronized expiry** xảy ra khi rất nhiều key được nạp cùng lúc với TTL giống nhau rồi cùng hết hạn; mỗi key có thể không nóng riêng lẻ, nhưng tổng miss tạo ra một đợt tải lớn.

Cold start hoặc restart cache tạo dạng tương tự: nhiều key được yêu cầu trước khi cache được làm nóng. Mất một cache shard cũng có thể tạo miss tập trung cho các key shard đó, như phần sharded cache trong *Designing Distributed Systems* đã mô tả.

Request coalescing tập trung vào nhiều miss đồng thời của cùng một key. TTL jitter tập trung làm giãn thời điểm hết hạn của nhiều key. Prewarm, stale serving, giới hạn concurrency và bảo vệ nguồn xử lý các khía cạnh khác. Không có một nút “chống stampede” giải quyết mọi hình dạng cùng lúc.

## 14. Request coalescing gộp công việc đang bay

**Request coalescing** (hay single-flight) tạo tối đa một lần nạp đang bay cho cùng key trong một phạm vi điều phối. Những request trùng key đến sau chờ cùng kết quả thay vì tự đọc database.

Nếu một tiến trình có 200 request đồng thời cho product:42, một nhóm single-flight cục bộ có thể gọi loader một lần và chia sẻ kết quả cho các request đó. Nhưng nếu có tám tiến trình ứng dụng, mỗi tiến trình có nhóm riêng thì có thể vẫn có tám lần đọc nguồn — một lần trên mỗi tiến trình.

Gói Go x/sync/singleflight là một ví dụ cụ thể: Group.Do gộp các lời gọi cùng key đang chạy trong Group đó. Nó không phải khóa liên tiến trình hay giao thức toàn cluster. Các request đang chờ cũng giữ tài nguyên; cần timeout, hủy khi không còn caller phù hợp và giới hạn số key nạp đồng thời.

singleflight không tự dừng hàm loader chỉ vì một caller hủy context. Loader dùng chung không nên bị buộc sống hoặc chết theo context của một request bất kỳ; nếu muốn hủy khi không còn waiter, ứng dụng phải theo dõi waiter và định nghĩa quy tắc đó riêng.

Coalescing phải dùng key đúng phạm vi. Nếu hai request khác tenant hoặc khác quyền bị gộp vào cùng key, một kết quả có thể được chia sai người nhận. Việc gộp tải không được bỏ qua authorization, cancellation hay giới hạn dữ liệu.

## 15. Jitter làm lệch expiry của nhiều key

Nếu một batch nạp 100.000 key cùng lúc và đặt TTL đúng 10 phút, các key có thể cùng hết hạn quanh một mốc. Thêm jitter phân bố TTL, chẳng hạn chọn ngẫu nhiên trong khoảng 8–10 phút, giúp tránh cho tất cả cùng tạo tải lại.

Jitter có thể làm một số key hết hạn sớm hơn, nên cận trên của stale phải vẫn nằm trong freshness budget. Không chọn 10 phút cộng tối đa 3 phút jitter nếu người dùng chỉ chấp nhận dữ liệu cũ tối đa 10 phút.

Với một hot key, jitter chỉ thay đổi lúc nó hết hạn; nó không ngăn hàng nghìn request cùng chạm key đó sau khi nó đã hết hạn. Kết hợp jitter với coalescing, stale-while-revalidate hoặc refresh-ahead tùy mục tiêu.

## 16. Refresh-ahead đổi miss thành công việc nền

Khi một key nóng gần tới fresh_until, worker có thể refresh trước khi bản cũ hết hạn. Nếu refresh thành công, request tiếp tục đọc bản mới; nếu refresh lỗi, policy có thể cho phép phục vụ stale tới stale_until.

Refresh-ahead cần dự đoán key nào đáng nạp lại. Làm sớm quá gây tải cho key không còn ai đọc; làm muộn quá vẫn để request đầu tiên chờ nguồn. Giới hạn refresh đồng thời và không để nhiều worker độc lập cùng lên lịch một refresh.

## 17. Distributed lock giúp phối hợp nhưng không tạo miễn phí correctness

Một distributed lock theo key có thể hạn chế loader toàn cluster. Nhưng lock dựa trên lease hết hạn: worker có thể vẫn chạy sau khi lease hết, trong khi worker mới đã lấy lock. Worker cũ có thể ghi kết quả muộn hơn và đè bản mới.

Nếu kết quả ghi có thể làm hỏng tính đúng, cần version/fencing token mà nơi nhận có thể so sánh, hoặc cách khác bảo vệ quyền ghi. Lock cũng cần thời hạn, timeout, giải phóng có kiểm tra owner và policy khi kho lock lỗi. Một lock không nên khiến mọi request treo chờ vô hạn.

Phần [Distributed locks, leases và fencing](/vi/notes/database/distributed-locks-leases-and-fencing/) theo dõi sâu hơn vòng đời lease và lý do fencing phải được kiểm tra ở nơi nhận lệnh ghi.

Với cache có thể dựng lại, đôi khi một số lần load trùng có giới hạn đơn giản hơn distributed lock. Hãy đo tải nguồn và failure mode trước khi thêm một giao thức phân tán cho công việc tạm.

## 18. Cache lỗi không đồng nghĩa với cache miss

Nếu cache timeout, ứng dụng chưa biết key vắng mặt hay cache không trả lời. Bỏ qua lỗi rồi truy vấn nguồn trên mọi request có thể làm lỗi Redis thành sự cố database. Ngược lại, nếu dữ liệu cache là state đăng nhập hoặc dữ liệu duy nhất chưa ghi xuống nguồn, fail-open có thể cho kết quả sai hoặc làm mất ghi.

Một fallback có giới hạn có thể dùng concurrency semaphore, queue ngắn, timeout nguồn, request budget và trả lỗi có thể thử lại khi đã hết năng lực. Nếu freshness cho phép, có thể dùng bản stale đã xác minh. Nếu không còn đường phục vụ an toàn, từ chối sớm tốt hơn nhận vô hạn request rồi làm sập nguồn.

Mất cả cache tier tạo ra tình huống khác với một key riêng lẻ vừa hết hạn: một lượng lớn key cùng miss có thể đẩy traffic dồn xuống origin. Hãy đặt giới hạn tải ở đường fallback, khởi động lại cache có kiểm soát và chỉ phục vụ bản stale hoặc bản dựng tĩnh khi nghiệp vụ chấp nhận độ cũ đó. Nếu dữ liệu không có trong cache thì cache không thể cứu request; khi ấy cần bảo vệ origin bằng queueing có giới hạn, load shedding hoặc một chế độ degraded được định nghĩa trước.

Newman minh họa một đường phục hồi khác khi cả vùng cache gặp sự cố: request có thể kết thúc nhanh, sau đó một sự kiện bất đồng bộ yêu cầu origin nạp lại cache. Caller không phải giữ hàng loạt request chờ từng lần đọc origin. Cách này chỉ bảo vệ được origin nếu luồng sự kiện có giới hạn, các lần nạp trùng được gộp và backlog được theo dõi; cũng cần định nghĩa điều gì xảy ra khi worker hoặc việc chuyển sự kiện thất bại. Chỉ dùng khi endpoint chấp nhận lỗi tạm thời hoặc dữ liệu stale trong giới hạn đã chọn; đây không phải cách thay cho xác nhận đồng bộ của một thao tác ghi. Sách cân nhắc việc giữ request gốc chờ cache vùng đó được nạp lại, nhưng nhiều request cùng chờ có thể tranh chấp tại tầng cache và kéo dài sự cố; khi ưu tiên giữ hệ thống ổn định, cách được nêu là từ chối request gốc nhanh rồi để tác vụ nền nạp dữ liệu.

Hãy phân biệt rõ các trạng thái: key không có, giá trị stale, timeout đọc cache, cache từ chối ghi vì memory pressure, và nguồn chuẩn không trả lời. Mỗi trạng thái có thể cần metric, response và retry khác nhau.

## 19. L1, L2, shard và replica thay đổi đường lỗi

Một ứng dụng có thể có cache cục bộ L1 và cache dùng chung L2. L1 thường nhanh nhưng mỗi process có bản riêng; invalidation phải tới nhiều instance hoặc dựa vào version/TTL ngắn. L2 chia sẻ bản giữa ứng dụng nhưng thêm một network hop và một dependency.

Cache replica thường giữ các bản giống nhau để chịu lỗi hoặc chia tải đọc. Cache shard chia key space để tổng RAM chứa được nhiều dữ liệu hơn, nhưng mất một shard có thể làm tất cả key trên shard đó miss. Phần [Sharding, routing và scatter/gather](/vi/notes/system-design/sharding-routing-hotspots-and-scatter-gather/) giải thích vì sao hot key, key placement và tải fallback phải được đánh giá cùng nhau.

Một reverse proxy cache có thể đặt cạnh từng app replica hoặc thành một tầng riêng phía trước cả nhóm ứng dụng. Kiểu sidecar giảm thêm một chặng mạng, nhưng mỗi bản cache có capacity riêng và có thể giữ trùng cùng trang; tổng RAM tăng không đồng nghĩa với working set hữu ích lớn hơn hay hit rate cao hơn. Một tầng cache dùng chung có thể giữ working set lớn hơn và scale độc lập với ứng dụng, đổi lại request phải đi qua thêm hop và tầng cache trở thành một dependency cần dự phòng, cân bằng tải và giới hạn fallback. Chọn vị trí theo hit rate, chi phí hop, CPU của ứng dụng và hành vi khi cả tầng cache lạnh hoặc mất.

Ví dụ dung lượng trong Chương 6 của *Designing Distributed Systems* đặt 10 GB RAM và 100 request/giây cho mỗi cache instance, với 200 GB kết quả có thể được yêu cầu và mục tiêu 1.000 request/giây. Mười cache replica giống nhau vẫn có thể đạt 1.000 request/giây trong mô hình đơn giản, nhưng nếu mỗi replica giữ gần cùng một tập key thì toàn cụm chỉ có khoảng 10 GB dữ liệu khác nhau, tương đương 5% dataset. Mười shard không trùng key có tổng 100 GB, tương đương 50% dataset, trong khi mỗi shard vẫn xử lý 100 request/giây. Đây là phép tính sức chứa minh họa, không phải hit-rate dự đoán: độ phổ biến của key, kích thước object và eviction quyết định bao nhiêu request thật sự hit.

Hit rate còn nối cache với capacity của origin. Nếu tầng xử lý nguồn chịu được 1.000 request/giây và cache hit 50%, mô hình lý tưởng cho phép nhận tối đa 2.000 request/giây: một nửa được trả từ cache, nửa còn lại tới origin. Khi đó cache đã thành một phần của capacity contract. Sách gợi ý giới hạn ở 1.500 request/giây để còn headroom nếu một nửa số cache replica hỏng; giả định này chỉ hợp lý khi những replica còn lại vẫn giữ các shard cần thiết và hit rate không sụt mạnh. Nếu một shard duy nhất bị mất, toàn bộ key thuộc shard đó có thể miss cho tới khi phục hồi. Vì vậy cần đo tải origin khi cache lỗi hoặc lạnh, đặt giới hạn fallback và tránh để một đợt miss đồng thời làm nghẽn nguồn.

Cache có thể cải thiện độ trễ trung bình lẫn thông lượng, nhưng hai lợi ích có điều kiện khác nhau. Với request nguồn mất 100 ms, cache hit mất 10 ms và hit rate 25%, phép tính đơn giản cho trung bình 77,5 ms. Hàng đợi, độ lệch chi phí request và phân bố key trong hệ thống thật có thể khiến kết quả khác nhiều; hãy đo p50/p95/p99 và tải origin thay vì chỉ nhân một con số hit rate. Sách khuyên thử cả lúc có và không có cache. Rollout một shard cũng tạm làm giảm sức chứa; replicate từng shard giúp một replica vẫn phục vụ trong lúc rollout, nhưng tốn thêm tài nguyên và phải được cấp dư đủ capacity.

Trong ví dụ Chương 5, client gọi Varnish qua một Service ổn định; hai cache replica chuyển cache miss tới Service của ba dictionary-server replica. Varnish minh họa đường reverse proxy và cấu hình backend, không phải cấu hình Kubernetes hiện hành. Hình 5-4 đến 5-7 cho thấy cache cục bộ, tầng cache dùng chung và luồng miss được nạp lại từ ứng dụng. Khi proxy đứng giữa client và app, source-IP affinity phía app có thể chỉ nhìn thấy IP proxy; tác động đó và lựa chọn cookie/header routing được giải thích ở bài [replica, cân bằng tải và session](/vi/notes/system-design/replicated-services-load-balancing-and-sessions/).

Trang 68–72 mở rộng ví dụ này: reverse proxy còn có thể đặt ở edge để áp dụng những chức năng khác, còn Hình 5-8 đặt Nginx kết thúc HTTPS trước Varnish cache rồi mới tới app. Hình cũng vẽ client có thể gọi Varnish trực tiếp bằng HTTP, tức có một đường vào song song không đi qua TLS edge. Tách các chức năng thành nhiều proxy làm rõ vai trò nhưng cũng thêm hop, cấu hình và ranh giới cần bảo vệ. Bài này tập trung vào vị trí và đường đi của cache; rate limit nằm ở [bài kiểm soát tải](/vi/notes/system-design/rate-limits-admission-and-backpressure/), còn TLS và header nhận diện qua proxy nằm ở các bài Network/TLS và [bảo mật service](/vi/notes/system-design/service-security-identity-and-secrets/). Manifest Nginx/Varnish trong sách là minh họa lịch sử.

Phần thực hành tiếp theo của sách dùng Memcached StatefulSet với headless Service để mỗi shard có DNS ổn định, rồi đặt twemproxy giữa ứng dụng và ba instance cache. Trong dạng ambassador, proxy nằm cạnh ứng dụng trong Pod và ứng dụng gọi nó qua `localhost`; cách này tránh một hop riêng cho router dùng chung nhưng lặp lại process và cấu hình ở từng Pod. Phương án khác là một shard-router service được replicate: nhiều client dùng cùng một endpoint, đổi lại router cần capacity và độ sẵn sàng riêng, đồng thời thêm network hop và băng thông. Router vẫn phải nhận được key và giữ đúng thuật toán chọn shard; một Service Kubernetes thông thường tự nó không biết cache key thuộc shard nào. [Tài liệu StatefulSet](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/) và [headless Service](https://kubernetes.io/docs/concepts/services-networking/service/) mô tả cơ chế DNS hiện hành. Headless Service trả các địa chỉ Pod qua DNS chứ không cân bằng tải bằng VIP; tên ổn định cũng không đảm bảo Pod mới được phân giải ngay, vì DNS có thể giữ cache cho lần tra cứu thất bại trước đó. YAML, API version và cấu hình twemproxy trong sách là ví dụ của ấn bản, không phải hướng dẫn triển khai hiện hành.

Khi modulo tăng số shard từ 10 lên 11, nhiều cache entry đổi owner và cache mới có thể miss cho tới khi được làm nóng. Consistent hashing giảm số key cần chuyển; ví dụ lý tưởng của sách dưới 10% cho lần tăng đó. NGINX `hash $request_uri consistent` minh họa cách chọn upstream ổn định hơn, nhưng thuật toán không tự sao chép entry hay bảo đảm hit rate sau rollout. Với dữ liệu bền, remap còn đòi migration và cutover; với cache, cần đo miss burst và bảo vệ origin. Bài [sharding service](/vi/notes/system-design/sharding-routing-hotspots-and-scatter-gather/) phân tích phần remap và giới hạn của consistent hashing.

Kiểm thử chỉ với cache nóng che mất hai tình huống quan trọng: một shard mất, và toàn cache vừa khởi động rỗng. *Designing Distributed Systems* khuyên tải thử cả khi có và không có cache; con số hit-rate chỉ có ý nghĩa khi biết nguồn có chịu được lượng miss tương ứng hay không.

## 20. Cache poisoning là lỗi về ranh giới dữ liệu

Một cache có thể bị “poison” khi request không đáng tin tạo ra hoặc thay thế bản sau đó được nhiều request tin cậy sử dụng. Nguyên nhân có thể là key collision do chuẩn hóa sai, thiếu tenant/locale, nạp response chưa được kiểm tra, cache nhầm lỗi tạm thời thành dữ liệu hợp lệ hoặc cho phép người dùng ghi vào namespace của người khác.

Kiểm tra quyền trước khi trả nội dung mà quyền truy cập thay đổi theo người dùng. Không coi cache hit là bằng chứng người gọi được phép đọc. Nếu response phụ thuộc identity, hãy key theo đúng visibility scope hoặc không chia sẻ cache đó; thời hạn TTL không sửa được lỗ hổng key.

Hãy dùng namespace và encoding key thống nhất, giới hạn kích thước và loại giá trị nhận từ cache, và không đưa secret/token vào key có thể bị log. Với format đổi, thêm version vào key hoặc có rollout tương thích; việc app mới đọc được cache entry do app cũ tạo phải là một quyết định có chủ ý.

Ví dụ “Cache Poisoning” của Newman là một lỗi response stale, không nhất thiết do người dùng ác ý ghi dữ liệu: một regression ở proxy làm lọt header `Expires: Never` tới trình duyệt, khiến trình duyệt giữ bản lỗi ngay cả sau khi proxy cache đã được xóa. Trong câu chuyện đó, đổi URL tạo cache key mới và buộc trình duyệt lấy bản mới. Xóa một tầng cache không xóa được bản sao ở các tầng phía sau. URL có version phù hợp với asset bất biến; resource thay đổi vẫn cần validator và freshness policy rõ ràng. Phân biệt tình huống lịch sử này với lỗi key/authorization ở trên.

## 21. Ví dụ đầy đủ: product 42 hết TTL giữa giờ cao điểm

Giả sử service có tám tiến trình ứng dụng và một cache Redis dùng chung. Product 42 là dữ liệu danh mục công khai. Nó nhận tổng cộng 1.800 request mỗi giây; database chịu được 20 lần đọc đồng thời cho nhóm query này. Bản cache có tuổi fresh tối đa 30 giây, và sản phẩm chấp nhận trả bản stale thêm tối đa 15 giây trong lúc refresh.

| Mốc | Trạng thái |
| --- | --- |
| t0 | Redis chứa product 42 version 18; cache đang fresh |
| t1 | Fresh window kết thúc; bản version 18 còn trong stale window |
| t2 | Nhiều request tới tám tiến trình; mỗi tiến trình coalesce miss/refresh cùng key của mình |
| t3 | Tối đa một loader mỗi tiến trình gọi nguồn, nên có thể có đến tám refresh đồng thời, không phải một refresh toàn cluster |
| t4 | Trong lúc refresh, request được trả stale version 18 theo hợp đồng 15 giây |
| t5 | Database trả version 19; loader ghi bản mới và những request tiếp theo nhận version 19 |

Nếu mỗi miss đều gọi database và thời gian đọc là 100 ms, 1.800 request/giây có thể tạo xấp xỉ 180 lần đọc đang chờ trong khoảng đó. Con số này là phép ước lượng theo giả định lưu lượng đều và latency ổn định, không phải benchmark. Khi có single-flight cục bộ, tối đa tám loader cùng lúc nếu mỗi tiến trình có đúng một nhóm cho key này và các loader thành công rồi nạp cache.

Nếu không được trả stale, request của mỗi tiến trình phải chờ loader; coalescing vẫn giảm số lần đọc nhưng không làm thời gian nguồn biến mất. Nếu không có coalescing, database chỉ chịu được 20 lần đọc đồng thời, phần vượt có thể xếp hàng, timeout, retry rồi làm tải tăng thêm. Fallback cần giới hạn concurrency và retry.

Giờ đổi điều kiện: 100.000 sản phẩm được nạp cùng batch với TTL đúng 30 phút. Jitter trong khoảng 25–30 phút làm các expiry trải ra, nhưng có thể rút ngắn freshness của một số key. Ta cần giữ cận trên stale 30 giây như cũ; jitter không được kéo dài tuổi tối đa. Coalescing theo từng key vẫn hữu ích nếu một sản phẩm đặc biệt nóng, còn jitter xử lý burst giữa nhiều key.

## 22. Chọn policy theo loại dữ liệu

| Dữ liệu | Policy có thể phù hợp | Câu hỏi phải trả lời |
| --- | --- | --- |
| Ảnh, mô tả danh mục công khai | TTL ngắn hoặc dài theo tốc độ đổi; stale-while-revalidate nếu cho phép | Mức cũ nào vẫn hữu ích? |
| Trang hồ sơ | Key theo tenant và identity; invalidation/version khi cập nhật | Thay đổi riêng tư nào phải hiện ngay? |
| Quyền truy cập | Thường kiểm tra qua nguồn/policy đủ mới; cache ngắn có version nếu cho phép | Thu hồi quyền được trễ tối đa bao lâu? |
| Số tồn kho | Có thể dùng bản đọc gần nhất cho màn hình; checkout cần xác nhận có thẩm quyền | UI cũ có được phép quyết định giao dịch không? |
| Số dư hoặc trạng thái thanh toán | Không dùng bản stale để quyết định ghi/chuyển tiền | Ai là nguồn xác nhận cuối cùng? |
| Kết quả “không tồn tại” | Negative cache ngắn, tách khỏi timeout và forbidden | ID có thể được tạo ngay sau đó không? |

Đây không phải policy bắt buộc cho mọi sản phẩm. Bảng giúp biến từ “cache cái gì” sang “người dùng thấy hành vi nào nếu bản cũ, cache lỗi hoặc nguồn chưa trả lời”.

## 23. Đo hiệu quả theo tải nguồn, không chỉ hit rate

Hit rate có thể tính là số hit chia cho tổng lần tra cứu hợp lệ, nhưng phải theo dõi riêng cache error và request bị coalesced. Nếu gom lỗi cache vào mẫu số như miss bình thường, báo cáo có thể che đi sự cố kết nối.

Theo dõi hit/miss theo nhóm key, origin QPS, concurrency và queue depth, latency p50/p95/p99, refresh thành công/thất bại, stale age, invalidation lag, eviction, thời gian chờ coalescing và retry. Tránh gắn từng user ID hoặc cache key tùy ý thành label metric vì cardinality có thể phình lớn.

Đánh giá ít nhất ba trạng thái: cache nóng bình thường, cache rỗng/lạnh, và một phần cache không truy cập được. Rollout schema/key mới theo cách tương thích; warmup có rate limit; đừng xóa toàn keyspace chỉ vì phiên bản mới deploy nếu database không chịu được burst.

## 24. Tự kiểm tra

**1. Cache có hit thì có thể bỏ qua kiểm tra quyền không?**  
Không. Hit chỉ nói rằng có một giá trị trong cache. Nó không chứng minh caller hiện tại được phép nhận giá trị đó. Quyền phải được kiểm tra ở nguồn có freshness phù hợp hoặc được gắn trong key và policy an toàn.

**2. Database commit xong rồi DEL cache có bảo đảm không còn bản cũ?**  
Không. Reader đã đọc bản cũ trước đó vẫn có thể ghi bản đó vào cache sau lần DEL. Cần freshness budget hoặc giao thức version/order phù hợp.

**3. TTL 30 giây có nghĩa thay đổi nguồn hiện ra trong tối đa 30 giây không?**  
Không tự động. Invalidation trễ, reader cũ nạp lại hoặc quy tắc stale serving có thể kéo dài thời gian. TTL chỉ là một phần của contract.

**4. Vì sao timeout tới Redis không nên coi như một miss thông thường?**  
Vì hệ thống chưa biết key có tồn tại hay không. Nếu mọi request đều fallback, database có thể nhận cả lưu lượng vốn được cache hấp thụ.

**5. Singleflight cục bộ có bảo đảm chỉ một query trong toàn cluster không?**  
Không. Nó chỉ gộp các lời gọi cùng key trong phạm vi nhóm/tiến trình. Tám tiến trình có thể tạo đến tám loader.

**6. Jitter xử lý tình huống nào tốt nhất?**  
Nó làm giãn thời điểm hết hạn của nhiều key được nạp cùng lúc. Nó không tự gộp nhiều request cho một hot key sau khi key đó hết hạn.

**7. Cache-aside hay write-through luôn đúng hơn?**  
Không. Cache-aside đơn giản và nạp theo nhu cầu nhưng cần ứng dụng xử lý freshness. Write-through có thể cập nhật hai nơi trên đường ghi, nhưng nếu không có transaction chung thì hai nơi vẫn có thể lệch. Chọn theo khả năng chấp nhận stale, write path và lỗi.

**8. Eviction có chứng minh nguồn đã đổi không?**  
Không. Eviction thường phản ánh giới hạn tài nguyên hoặc policy bộ nhớ. Invalidation phản ánh một thay đổi đã biết; expiry phản ánh tuổi.

**9. Khi nào stale-while-revalidate không phù hợp?**  
Khi trả bản cũ có thể cấp sai quyền, cho phép giao dịch dựa trên giá trị lỗi thời hoặc làm sai một quyết định không thể đảo ngược.

**10. Tám app instance đều miss một key; cục bộ singleflight giảm bao nhiêu loader tối đa?**  
Trong giả định mỗi process chỉ có một loader đang bay cho key và loader thành công nạp cache, nhiều request trong mỗi process chia sẻ một lần đọc. Vậy có thể còn tám lần đọc nguồn — một trên mỗi instance — thay vì một lần toàn cluster.

## Nguồn và ranh giới nội dung

*Designing Distributed Systems*, Chương 5, PDF vật lý pp.64–72: cache-as-proxy, khác biệt giữa cache sidecar theo từng ứng dụng và một tầng cache dùng chung, luồng hit/miss, Varnish Service trước app replica, và Hình 5-8 có Nginx TLS edge trước Varnish. Figures 5-4–5-8 được kiểm tra; cấu hình Varnish, Nginx và Kubernetes trong sách chỉ là ví dụ lịch sử, không phải hướng dẫn triển khai hiện hành. Rate limiting được chuyển sang W150; certificate/TLS và forwarded-header trust boundary được chuyển sang W154 và Network/TLS. Với Chương 6 “Sharded Services”, R0074 đã audit PDF vật lý pp.74–81: lý do sharding cache, Figure 6-2, capacity/hit-rate/latency/fallback, replicated shard, Memcached/twemproxy và sidecar so với router dùng chung. R0082 audit Chương 6 pp.82–86 và xác nhận p.87 trống: chọn key theo thuộc tính làm response thay đổi, consistent hashing để giảm remap, cấu hình NGINX upstream, sharded/replicated serving, game-world locality và Hình 6-3 về hot shard. Trang in tương ứng là pp.67–71; p.88 (trang in 73) mở Chương 7. Cấu hình NGINX/HTTP và API Kubernetes được đối chiếu với tài liệu chính thức hiện hành (28/11/2026): [NGINX upstream hash](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#hash), [StatefulSet](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/) và [headless Service](https://kubernetes.io/docs/concepts/services-networking/service/). Chi tiết cache/database riêng vẫn nằm ở bài chuyên biệt.

Arnaud Lauret, *Designing Web APIs*, chương 6 “Caching”, PDF vật lý pp.101–102 (trang in 87–88): dùng kết quả truy vấn database làm ứng viên cache; lần đọc kiểm tra cache trước, miss thì truy vấn nguồn rồi lưu kết quả; khi dữ liệu đổi cần invalidation hoặc chấp nhận expiry; cache đặt gần client có thể giảm thêm đường đi. Cách vận hành này được giải thích ở phần cache-aside phía trên; case Slack Flannel và cache HTTP được tách sang [note caching API](/vi/notes/go/api-caching-conditional-requests-and-negotiation/).

*Designing Data-Intensive Applications*, ấn bản 2, Chương 4 “Storage and Retrieval”, PDF vật lý pp.139–184: đã đọc toàn bộ chương và kiểm tra trực quan các Figure 4-1 đến 4-11. Phần liên quan trực tiếp ở pp.157–158 phân biệt in-memory database với cache-only và giải thích RAM, durability cùng chi phí storage engine. Phần còn lại nói về storage engine, index, analytics và search; được route về các notes Database tương ứng, không được gán thành nội dung cache policy.

Sam Newman, *Building Microservices*, chương 11, PDF vật lý pp.242–250 (phần cache tập trung ở pp.245–250): cache tái sử dụng kết quả; vị trí cache client/proxy/server; HTTP cache hints; write-behind và điều kiện durability; stale data như một lựa chọn resilience; Hình 11-7 mô tả fail-fast và nạp cache từ origin bất đồng bộ sau sự cố diện rộng; chờ một vùng cache nạp lại có thể tạo contention; nhiều tầng cache làm khó lần theo freshness; và regression ở header `Expires` khiến trình duyệt giữ response cũ qua các tầng downstream. Đây là ví dụ theo ấn bản, không phải hướng dẫn vendor hiện hành.

Các diễn tiến race, freshness budget, coalescing, stampede và fallback ở bài này là phần tổng hợp, suy luận và ví dụ thiết kế. Tài liệu Redis hiện hành, đối chiếu 28/11/2026, dùng để xác nhận phạm vi của cache-aside, expiration và eviction; tài liệu Go hiện hành, đối chiếu cùng ngày, dùng để xác định đúng phạm vi của singleflight. Xem thêm [Redis cache-aside](/vi/notes/database/redis-caching-counters-and-application-support/), [mẫu cache trong web application](/vi/notes/database/redis-web-application-patterns/) và [hướng dẫn cache-aside của Redis](https://redis.io/docs/latest/develop/use-cases/cache-aside/), [eviction của Redis](https://redis.io/docs/latest/reference/eviction/), [EXPIRE của Redis](https://redis.io/docs/latest/commands/expire/), [Go singleflight](https://pkg.go.dev/golang.org/x/sync/singleflight).

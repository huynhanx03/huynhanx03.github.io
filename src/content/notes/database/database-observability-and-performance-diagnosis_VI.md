---
title: "Database chậm: tìm nguyên nhân từ bằng chứng"
category: "Database"
tags: ["database", "observability", "performance", "diagnostics"]
description: "Học cách lần từ p99, throughput và lỗi tới query, lock, cache hoặc I/O; thiết kế phép đo và benchmark đủ đại diện trước khi đổi cấu hình."
updated: 2026-10-27
translationKey: "database/database-observability-and-performance-diagnosis"
---

Khi người dùng báo “database chậm”, ta vẫn chưa biết phần nào chậm. Có thể ứng dụng đang xếp request trong connection pool, một transaction giữ lock, truy vấn đọc dữ liệu không còn nằm trong bộ nhớ, hoặc database đang chạy một kế hoạch truy vấn kém. Những nguyên nhân này có thể tạo ra cùng một triệu chứng ở giao diện nhưng cần cách sửa rất khác nhau.

Vì vậy, chẩn đoán hiệu năng bắt đầu bằng câu hỏi có thể đo được: **ai đang chờ, chờ ở đâu, trong khoảng thời gian nào, và điều gì thay đổi so với lúc hệ thống chạy bình thường?** Ta sẽ đi từ số đo người dùng cảm nhận, qua các tầng của request, tới bằng chứng ở database và hệ điều hành. Hai ví dụ song song sẽ cho thấy vì sao p99 tăng trong khi CPU thấp có thể là lock wait hoặc I/O wait.

## Bắt đầu từ thời gian người dùng phải chờ

Thời gian phản hồi (*response time*) là khoảng từ lúc một request bắt đầu đến khi nó hoàn tất ở nơi đo. Nếu đo ở ứng dụng, con số có thể gồm thời gian chờ trong hàng đợi, lấy connection, đi qua mạng, chờ database và xử lý kết quả. Thời gian chạy câu SQL ở database chỉ là một phần của hành trình đó.

**Latency** mô tả thời gian của một thao tác; **throughput** cho biết trong một khoảng thời gian hệ thống hoàn tất bao nhiêu việc, chẳng hạn số request hoặc transaction mỗi giây. Khi tải tiến gần năng lực xử lý, hàng đợi thường dài lên: thêm request có thể chỉ làm tăng thời gian chờ thay vì tăng số việc hoàn tất. Nếu timeout khiến client retry, số lần thử mới lại tạo tải, làm đợt nghẽn nặng hơn.

Không nên chỉ nhìn một số trung bình. Trung vị p50 cho biết một request ở giữa phân bố; p95 và p99 cho thấy phần đuôi mà người dùng gặp trong những lần chậm nhất. Max thường bị chi phối bởi một sự kiện hiếm và thay đổi mạnh giữa các cửa sổ đo. Một dịch vụ có p50 ổn định nhưng p99 tăng từ 100 ms lên 2 giây vẫn có thể làm một nhóm người dùng thấy hệ thống gần như treo.

| Số đo | Nó giúp trả lời | Điều nó không tự chứng minh |
| --- | --- | --- |
| p50, p95, p99 của request | Người dùng phải đợi bao lâu và phần đuôi thay đổi ra sao? | Database là nơi gây ra độ trễ |
| Throughput hoàn tất | Bao nhiêu việc thật sự hoàn tất trong cùng cửa sổ? | Tải gửi vào hoặc lượng việc chờ trong hàng đợi |
| Timeout, lỗi và retry | Request nào thất bại hoặc bị thử lại? | Mọi retry đều do database chậm |
| Thời gian câu SQL | Database ghi nhận một statement mất bao lâu? | Thời gian chờ ở ứng dụng, pool hoặc mạng |
| CPU, I/O, lock và queue | Tài nguyên nào bận hoặc đang làm các session chờ? | Một số đơn lẻ là nguyên nhân gốc |

Các phân vị phải được tính từ phân bố của những request trong cùng phạm vi và cửa sổ. Không lấy p99 của nhiều máy rồi tính trung bình để gọi đó là p99 toàn cụm; cách đó có thể làm mất cụm request rất chậm. Hãy gộp histogram hoặc dùng cách tổng hợp phân vị phù hợp với hệ thống đo.

## Tách request thành những đoạn có thể quan sát

Nếu request mất 1,8 giây, ta cần biết thời gian nằm ở đâu. Có thể chia đường đi thành: hàng đợi ứng dụng, chờ connection pool, gửi request qua mạng, database xử lý hoặc chờ, trả kết quả, rồi ứng dụng xử lý tiếp. Hệ thống tracing hoặc log có request ID giúp nối các đoạn này lại; đồng hồ và timestamp ở các dịch vụ phải được đồng bộ đủ tốt để so sánh.

Đừng đánh đồng **đã kết nối** với **đang làm việc**. Nhiều connection có thể đang idle trong pool; ngược lại, một số ít connection đang chạy những truy vấn rất nặng cũng có thể làm hệ thống bão hòa. Đo cả thời gian chờ mượn connection, số session đang chạy, session đang đợi và số transaction mở lâu. Tăng giới hạn connection chỉ nới thêm cửa vào: nếu database đã bận, nhiều công việc đồng thời hơn có thể tăng queueing, tranh lock, chuyển ngữ cảnh và bộ nhớ tiêu thụ.

Các counter thường là tổng tích lũy từ lúc khởi động hoặc reset. Muốn biết tốc độ đọc, ghi hay lỗi trong một phút, lấy chênh lệch giữa hai lần lấy mẫu có timestamp, kiểm tra reset và so đúng cùng đơn vị. Một biểu đồ theo thời gian thường giúp phát hiện đợt nghẽn, checkpoint hoặc cache miss tốt hơn một con số tổng hợp từ cả ngày.

### Từ câu query tới tài nguyên máy

Mỗi lớp trả lời một câu hỏi khác nhau. Ta có thể gom số liệu trong cùng một timeline thay vì xem từng dashboard riêng lẻ.

| Lớp | Bằng chứng hữu ích | Câu hỏi cần hỏi |
| --- | --- | --- |
| Ứng dụng | request p50/p95/p99, trace, timeout, retry | Độ trễ bắt đầu trước hay sau lời gọi database? |
| Connection pool | thời gian chờ lấy connection, pool đang mượn bao nhiêu, queue | Request có đợi vào database dù server chưa nhận query không? |
| Statement | nhóm query chuẩn hóa, số lần chạy, tổng và trung bình thời gian, rows, plan | Một nhóm query cụ thể có chiếm nhiều thời gian hoặc tăng đột ngột không? |
| Lock và wait | session nào chờ, loại wait, ai chặn, transaction bắt đầu khi nào | Thời gian bị tiêu vào chờ lock, I/O hay tài nguyên nội bộ? |
| CPU và memory | CPU user/system, run queue, swap, reclaim, memory pressure | Máy đang tính toán, thiếu bộ nhớ hay bị hệ điều hành lấy tài nguyên? |
| Cache và I/O | buffer hit/read, page read, disk throughput, queue và latency | Working set có còn nằm trong cache; thiết bị có đáp ứng kịp không? |
| Kết nối | active/idle, transaction age, connection churn | Có quá nhiều việc chạy đồng thời hay một transaction giữ tài nguyên? |

Nhóm query chuẩn hóa (*digest* hoặc query ID) rất hữu ích để tìm loại truy vấn tốn thời gian trên toàn hệ thống. Nhưng dữ liệu nhóm thường là số tổng hợp; nó không tự cho biết request cụ thể đã có p99 nào, và hai giá trị tham số khác nhau có thể có độ chọn lọc hoặc kế hoạch khác nhau. Hãy dùng nó để tìm ứng viên, rồi xem các lần chạy, tham số đại diện và plan có liên quan.

Plan ước lượng trả lời optimizer dự định làm gì. Plan có số đo khi chạy giúp so ước lượng với số dòng và thời gian thực tế. Tuy vậy, lệnh **EXPLAIN ANALYZE** thực sự chạy statement; việc đo từng bước cũng có overhead. Với câu lệnh ghi, hành động phụ có thể xảy ra như khi chạy bình thường. PostgreSQL cho phép bọc một số thử nghiệm ghi trong transaction rồi rollback, nhưng điều đó vẫn tiêu tài nguyên và không mô phỏng mọi tác động production. MySQL và PostgreSQL có khác biệt về statement mà tùy chọn ANALYZE hỗ trợ; hãy kiểm tra tài liệu đúng phiên bản trước khi chạy. Dùng plan trên dữ liệu và tham số đại diện, trong môi trường có mức rủi ro phù hợp.

## CPU thấp không loại trừ một database đang nghẽn

Giả sử p99 tăng nhưng CPU chỉ 25%. CPU thấp cho biết các lõi chưa phải lúc nào cũng bận tính; nó không cho biết session đang chờ gì. Một session chờ row lock hoặc disk I/O gần như không tiêu CPU trong thời gian chờ ấy.

| Khi p99 tăng | Dấu hiệu cùng thời điểm | Giả thuyết cần kiểm tra |
| --- | --- | --- |
| CPU thấp, nhiều session đợi lock | Một transaction giữ lock lâu; số wait lock hoặc session bị chặn tăng; I/O không đổi đáng kể | Transaction hoặc thao tác ghi đang giữ lock, các query khác xếp sau |
| CPU thấp, nhiều session đợi I/O | Page read/physical read và độ trễ thiết bị tăng; wait I/O tăng; không có blocker tương ứng | Working set bị đọc từ storage thường xuyên hơn hoặc storage đang chậm/bận |
| CPU cao, một query family chiếm phần lớn thời gian | Một digest có tổng thời gian/rows examined lớn; actual rows lệch nhiều so với estimate | Kế hoạch, selectivity, thống kê hoặc cách viết query cần xem |
| Pool queue tăng, database còn nhàn | Request đợi connection trong khi server không có tương ứng nhiều query đang chạy | Pool nhỏ, connection bị giữ ngoài query hoặc luồng ứng dụng nghẽn |

Bảng này đưa ra giả thuyết, không phải phép kết luận tự động. Ví dụ, “CPU thấp và disk bận” chưa chứng minh database là tiến trình tạo ra I/O. Hãy ghép số đọc/ghi ở database với số đo thiết bị hoặc tiến trình, kiểm tra cùng khoảng thời gian và loại bỏ backup, log shipper hay một tác vụ khác.

### Ví dụ 1: p99 cao vì một transaction giữ lock

Giả sử trước sự cố, p99 của request là 120 ms. Trong lúc sự cố, p50 vẫn khoảng 40 ms nhưng p99 lên 1,6 giây; throughput hoàn tất gần như không đổi, CPU database khoảng 25%, còn nhiều session chờ lock trên cùng một hàng. Một transaction mở từ vài phút trước đang giữ hàng đó.

Số liệu gợi ý rằng một phần request vẫn chạy bình thường, còn phần chạm vào hàng đang bị giữ thì phải xếp hàng. Tăng CPU hoặc buffer pool không làm transaction nhả lock. Ta cần kiểm tra blocker, thời gian sống của transaction, câu SQL giữ lock, và tại sao transaction chưa commit hoặc rollback. Nếu pattern xuất hiện chập chờn, lấy mẫu wait và trạng thái transaction trong lúc p99 tăng; một ảnh chụp sau khi sự cố qua có thể không còn blocker.

PostgreSQL có thể cho biết wait event trong **pg_stat_activity** và quan hệ blocking qua **pg_blocking_pids()**; **pg_locks** bổ sung thông tin về lock. MySQL có thể đối chiếu wait/lock instrumentation trong Performance Schema. Cách xem cụ thể khác nhau theo engine, nhưng câu hỏi giống nhau: session nào chờ, session nào chặn, và transaction nào giữ tài nguyên lâu hơn dự kiến?

### Ví dụ 2: p99 cao vì phải đọc từ storage

Một tình huống khác có p99 tương tự nhưng không có blocker rõ ràng. Trong cùng thời điểm, truy vấn báo nhiều lần đọc page, wait I/O tăng và thiết bị có hàng đợi hoặc latency cao. Nếu tập trang thường xuyên dùng (*working set*) lớn hơn cache khả dụng, hoặc tải đổi sang nhiều khóa ít gặp, database phải lấy nhiều trang từ storage. CPU có thể vẫn thấp vì session dành thời gian đợi thiết bị trả dữ liệu.

Ta cần so sánh số read của database với I/O latency/queue của thiết bị, quan sát cache miss trong cùng cửa sổ và xem query/plan nào tạo ra lượng truy cập đó. Nếu chỉ nhìn buffer hit ratio tổng thể, những lần đọc lặp lại trên dữ liệu nóng có thể che các page miss của một nhóm query hiếm nhưng rất chậm. Ngược lại, database có thể yêu cầu đọc từ filesystem cache của hệ điều hành; con số “read” ở tầng database không phải lúc nào cũng là một lần đọc vật lý trực tiếp từ ổ đĩa. Cần ghép các tầng trước khi kết luận.

Khi dữ liệu hoặc tải lệch (*skew*), trung bình cũng dễ đánh lừa. Một hot key có thể gây contention dù phần lớn key nhàn; một batch scan có thể đẩy trang của workload tương tác ra khỏi cache dù dataset trung bình trông vừa RAM. Hãy hỏi phân bố nào thay đổi: số dòng, selectivity, hot key, working set, kích thước index, lượng ghi bẩn hay loại query. Thay cache size mà không biết dữ liệu nào bị đuổi ra hoặc dung lượng RAM nào còn lại chỉ đổi một giả định thành một rủi ro mới.

## Query riêng lẻ hay giới hạn dùng chung?

Hai loại vấn đề thường liên quan chứ không tách rời tuyệt đối. Một truy vấn tốn kém có thể làm CPU hoặc I/O bão hòa, khiến nhiều query khác cùng chậm. Dù vậy, phân biệt phạm vi giúp ta chọn phép đo tiếp theo:

- Nếu chỉ một endpoint hoặc một query family chậm, còn các nhóm khác ổn định, hãy lần theo query ID/digest, plan, số dòng ước lượng so với thực tế, giá trị tham số và thay đổi dữ liệu gần đây.
- Nếu nhiều loại query cùng tăng p95/p99, throughput giảm hoặc lỗi tăng trong cùng lúc tài nguyên chung bão hòa, hãy tìm lock/queue/I/O/memory/connection pool hay thay đổi của cả workload.
- Nếu một query chậm chỉ khi giá trị tham số thuộc nhóm hiếm hoặc rất phổ biến, hãy so sánh phân bố và plan theo các lớp giá trị; một plan trung bình không đại diện cho mọi giá trị.
- Nếu thời gian ở app/pool tăng nhưng statement time ở database vẫn ổn, hãy điều tra tầng request, pool, mạng và client trước khi sửa index.

Ví dụ với **orders**: một truy vấn lọc theo customer và ngày bỗng đọc nhiều dòng hơn vì dữ liệu lớn lên có thể là vấn đề plan hoặc index; nhưng nếu mọi request cùng chậm khi một báo cáo quét toàn bảng chạy, báo cáo đó đang tạo tải dùng chung. Có thể cần sửa query, giới hạn concurrency của batch, hoặc cả hai. Bằng chứng nên chỉ ra chính xác thay đổi nào làm throughput và phân vị phục hồi.

## Quy trình điều tra có thể lặp lại

Một phép đo hữu ích phải gắn với thời gian, phạm vi và câu hỏi. Có thể dùng quy trình sau:

1. **Định nghĩa triệu chứng.** Ghi endpoint hoặc thao tác bị ảnh hưởng, khoảng thời gian, p50/p95/p99, throughput, timeout và error rate. Nêu rõ số đo đến từ client, app hay database.
2. **Xác định phạm vi.** So sánh các query family và endpoint khác nhau. Hỏi đây là một query bị chậm, một pool bị đầy hay nhiều workload cùng bị ảnh hưởng.
3. **Tạo baseline cùng phạm vi.** So với thời điểm bình thường có workload tương tự. Dùng timeline đồng bộ cho p99, throughput, active/waiting sessions, CPU, memory, cache, storage và sự kiện deploy/backup/batch.
4. **Viết các giả thuyết cạnh tranh.** Ví dụ: lock wait và physical I/O có thể cùng giải thích p99 cao/CPU thấp, nhưng dự đoán wait event, blocker và thiết bị khác nhau.
5. **Chọn phép đo phân biệt.** Lấy wait/lock sample để kiểm tra blocker; đối chiếu page read với storage latency để kiểm tra I/O. Thu thập dữ liệu ngay khi trigger đáng tin cậy báo sự cố, đồng thời lưu mẫu bình thường để biết đâu là khác thường.
6. **Thử một thay đổi có chủ đích.** Ghi lại giả thuyết, tải, dữ liệu, cache state, cấu hình, mốc thời gian và kết quả cần thấy. Thay đổi một yếu tố có ý nghĩa mỗi lần giúp biết tác động đến từ đâu; nếu không thể cô lập, ghi rõ yếu tố nào thay đổi cùng nhau.
7. **Đo lại và kiểm tra hậu quả.** So cùng workload, percentile, throughput, lỗi và tài nguyên. Một lần chạy nhanh hơn nhưng trả sai dữ liệu, tăng lỗi hoặc dồn chậm sang một query khác không phải cải thiện. Lưu kết quả để lần sau không phải dựng lại từ trí nhớ.

Số liệu monitoring và profiling cũng có chi phí. Poll quá dày, bật mọi history vô hạn hoặc chạy report nặng giữa lúc server quá tải có thể làm vấn đề khó hơn. Chọn instrument cần thiết, giữ lịch sử đủ dài để bắt sự cố, ghi nhận khi reset hoặc đổi thiết lập collection, và bảo vệ nội dung query có thể chứa dữ liệu nhạy cảm.

## Benchmark chỉ có giá trị khi đại diện cho tải thật

Một benchmark trả lời một câu hỏi cụ thể, chẳng hạn “liệu kiểu index này có cải thiện latency của workload đọc–ghi hiện tại không?”. Nó không tự dự báo mọi quy mô trong tương lai. Benchmark thành phần tách riêng giúp so storage, query hay server parameter; benchmark full-stack cho thấy request thực tế đi qua ứng dụng, pool, mạng và database ra sao. Chọn loại dựa trên giả thuyết.

Benchmark không đại diện thường sai theo những cách dễ bỏ sót: bảng quá nhỏ vừa cache; chỉ có một client; dữ liệu phân bố đều trong khi production có hot key; lặp một câu query nên cache luôn nóng; thiếu concurrency, think time hoặc ghi; dùng cấu hình mặc định; chạy quá ngắn để thấy flush hoặc checkpoint; hay chỉ đo thời gian mà không kiểm tra lỗi và kết quả.

Trước khi chạy, so workload test với production trên:

- kích thước bảng và index, cardinality, selectivity, skew và hot/cold keys;
- tỷ lệ đọc/ghi, loại query và tần suất từng nhóm;
- concurrency thật, pool limit, tốc độ gửi request và think time;
- durability/commit settings, kích thước transaction, kết nối và đường mạng;
- cache warm hay cold, thời gian warm-up, thời gian đạt steady state và công việc nền.

Cache warm và cold là hai điều kiện khác nhau, không phải benchmark nào đó “đúng” tuyệt đối. Nếu hệ thống thường phục vụ workload với cache ấm, hãy đo trạng thái ổn định ấy; nếu restart, deploy hoặc failover cũng là điều kiện cần hỗ trợ, hãy đo riêng đường khởi động cache lạnh. Ghi rõ điều kiện để không so hai lần chạy khác nhau mà tưởng cấu hình tạo ra chênh lệch.

Tăng số client không đảm bảo throughput tăng. Khi tài nguyên bão hòa, thêm concurrency có thể kéo dài hàng đợi và p99, trong khi throughput gần như đứng yên hoặc giảm. Vì vậy, benchmark cần theo dõi cả throughput, phân bố response time, lỗi, số việc đang chạy/chờ và tài nguyên trong suốt thời gian thử; một con số “requests per second” đứng riêng không mô tả được trải nghiệm.

## Một bài tự kiểm tra

Một API có p99 tăng từ 100 ms lên 1,5 giây, CPU database vẫn thấp. Dashboard cho thấy không có nhiều lock wait, nhưng page reads và latency storage cùng tăng đúng cửa sổ đó.

Phép đo tiếp theo nên làm gì? Hãy lấy mẫu query family và buffer/page reads, ghép với queue/latency của thiết bị và trạng thái cache trong cùng khoảng thời gian; kiểm tra có backup, batch scan hoặc thay đổi working set hay không. Nếu cần soi một query cụ thể, dùng plan và actual runtime trong môi trường an toàn. Chỉ tăng cache sau khi biết phần dữ liệu nào cần giữ, RAM có thể cấp mà không gây swap/OOM, và benchmark đại diện xác nhận kết quả.

Nếu cùng triệu chứng nhưng nhiều session đang chờ một blocker trong lúc I/O bình thường, bằng chứng hướng sang lock. Cặp phép đo này phân biệt hai giả thuyết tốt hơn câu “CPU còn thấp nên cứ tăng số connection”.

## Đọc tiếp

- [Database cần phục vụ loại công việc nào?](/vi/notes/database/database-workloads-requirements-and-capacity/) giải thích workload, response time, throughput và queueing ở mức nền tảng.
- [Từ câu SQL đến kế hoạch thực thi](/vi/notes/database/query-processing-and-planning/) đi sâu vào cardinality, plan và chênh lệch giữa estimate với actual.
- [Thiết kế index bắt đầu từ câu hỏi truy vấn](/vi/notes/database/index-design-and-query-performance/) nối access pattern, index và chi phí đọc/ghi.
- [MVCC, lock và optimistic control](/vi/notes/database/concurrency-control-mvcc-and-locks/) giải thích vì sao session chặn nhau.
- [PostgreSQL: lock và đồng thời](/vi/notes/database/postgresql-locks-and-concurrency/) và [MySQL: status counters và InnoDB monitor](/vi/notes/database/mysql-status-counters-and-innodb-monitor/) chỉ cách đọc thêm bằng chứng ở từng engine.
- [MySQL: benchmark và profiling](/vi/notes/database/mysql-benchmarking-and-profiling/) và [MySQL: đo lường, tinh chỉnh hiệu năng](/vi/notes/database/mysql-measuring-and-tuning-performance/) tiếp tục với phần triển khai cụ thể cho MySQL.

**Nguồn đọc nền tảng:** *Designing Data-Intensive Applications*, ấn bản 2, Chương 2, “Describing Performance”, “Latency and Response Time”, “Average, Median, and Percentiles”, “Use of Response Time Metrics” (PDF tr. 61–66); *High Performance MySQL*, ấn bản 3, Chương 2, “Benchmarking MySQL” (PDF tr. 65–83), Chương 3, “Profiling Server Performance” (PDF tr. 99–142; bản in tr. 69–112). Tên một số lệnh và tình huống trong sách gắn với MySQL 5.x; phần thực hành hiện tại được đối chiếu với tài liệu MySQL 8.4 và PostgreSQL 18.

**Tài liệu engine hiện hành:** [PostgreSQL 18: Monitoring Database Activity](https://www.postgresql.org/docs/18/monitoring.html), [Cumulative Statistics](https://www.postgresql.org/docs/18/monitoring-stats.html), [pg_stat_statements](https://www.postgresql.org/docs/18/pgstatstatements.html), [EXPLAIN](https://www.postgresql.org/docs/18/sql-explain.html); [MySQL 8.4: Performance Schema](https://dev.mysql.com/doc/refman/8.4/en/performance-schema.html), [Statement Digests](https://dev.mysql.com/doc/refman/8.4/en/performance-schema-statement-digests.html), [Wait Event Tables](https://dev.mysql.com/doc/refman/8.4/en/performance-schema-wait-tables.html), [EXPLAIN](https://dev.mysql.com/doc/refman/8.4/en/explain.html), [Slow Query Log](https://dev.mysql.com/doc/refman/8.4/en/slow-query-log.html).

## Tự kiểm tra

**Câu hỏi:** Một query family có p99 xấu đi, nhưng các query family khác bình thường. CPU toàn máy ở 30%. Bạn sẽ đo gì trước khi tăng CPU hoặc thêm index?

**Gợi ý trả lời:** So request trace với thời gian statement; lấy nhóm query, calls, rows và plan; so estimated/actual rows; lấy wait của đúng session trong thời gian chậm; kiểm tra lock, I/O, pool wait và tham số dữ liệu gây lệch. CPU trung bình toàn máy có thể che một lõi bận hoặc thời gian chờ ở tài nguyên khác. Chỉ thêm index nếu evidence cho thấy access path hiện tại đọc quá nhiều dữ liệu và workload đọc/ghi chấp nhận được chi phí duy trì index.

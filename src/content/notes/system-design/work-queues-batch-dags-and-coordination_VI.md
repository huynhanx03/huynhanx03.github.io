---
title: "Work queue, batch DAG và điều phối: chạy lại đúng phần việc sau sự cố"
category: "System Design"
tags: ["system-design", "batch-processing", "work-queue", "workflow", "dag", "checkpoint"]
description: "Theo một pipeline nhập dữ liệu xuyên suốt để hiểu work queue, DAG phụ thuộc, phân vùng, fan-in, checkpoint và cách công bố kết quả sau crash mà không bỏ sót hoặc nhân đôi dữ liệu."
updated: 2026-11-28
translationKey: "system-design/work-queues-batch-dags-and-coordination"
draft: false
---

Mỗi đêm, một cửa hàng nhập danh sách đơn hàng mới từ nhiều tệp. Có thể xử lý từng đơn ngay khi nó đến, nhưng cửa hàng còn cần kiểm tra toàn bộ lô, đối chiếu số lượng, loại bản ghi sai và chỉ sau đó mới cho hệ thống khác đọc kết quả. Một request đồng bộ không phù hợp với công việc kéo dài và có nhiều bước như vậy.

Ta có thể chia lô thành những phần độc lập để nhiều worker cùng xử lý. Nhưng khi máy chết sau khi đã ghi một phần kết quả, hệ thống phải biết phần nào có thể giữ lại, phần nào cần chạy lại và khi nào output đã đủ an toàn để công bố. Một scheduler báo “task thành công” chưa tự chứng minh rằng hiệu ứng nghiệp vụ đã hoàn tất đúng một lần. Bài này lần theo các ranh giới ấy từ một hàng đợi đơn giản đến pipeline batch có dependency, checkpoint và bước publish.

## 1. Batch tạo output từ một tập input có giới hạn

Một hệ thống online nhận yêu cầu rồi cố trả kết quả trong thời gian ngắn. Thước đo thường chú ý đến latency của từng request. Một **batch job** nhận một tập input đã xác định, xử lý một khối lượng lớn rồi tạo output; vì thế throughput — lượng dữ liệu hoàn tất trong một khoảng thời gian — thường quan trọng hơn thời gian trả lời của một request riêng lẻ.

Phần III của sách đặt batch đối lập với server chạy liên tục để phục vụ request: batch là một công việc hữu hạn, thường kết thúc khi xử lý xong lô. “Hữu hạn” không có nghĩa lúc nào cũng chỉ mất vài giây; một job có thể chạy hàng phút hoặc lâu hơn. Sách nêu việc tổng hợp telemetry, phân tích doanh số theo ngày/tuần và chuyển mã video làm ví dụ. Vì mỗi job cần xử lý nhiều dữ liệu, parallelism giúp tăng throughput; MapReduce là một mẫu nổi tiếng, nhưng không phải mẫu duy nhất. Các chương tiếp theo lần lượt đi sâu vào những cách tổ chức batch đó.

Một cách làm batch dễ khôi phục là xem input như bất biến và output như dữ liệu dẫn xuất. **Manifest** là danh sách bền ghi rõ input nào và phiên bản nào thuộc một run. Ví dụ, manifest của lô đơn hàng ngày 2/11 liệt kê đúng 12 tệp nguồn. Job đọc manifest đó, kiểm tra và tạo một phiên bản output mới. Nếu logic bị lỗi, ta có thể bỏ phiên bản sai, sửa chương trình rồi chạy lại cùng input. Việc giữ phiên bản cũ giúp đối chiếu hoặc quay lại mà không sửa ngược dữ liệu nguồn.

Nếu hệ thống giữ nhiều phiên bản output, nó có thể quay về kết quả trước sau khi phát hiện một lần chạy làm hỏng dữ liệu. Một số object store và định dạng bảng mở hỗ trợ kiểu **time travel** này. Với database giao dịch thông thường, rollback phiên bản code không tự đảo ngược những dòng xấu mà code đã ghi vào bảng đang phục vụ ứng dụng. Tách output theo phiên bản và giảm thao tác không thể đảo ngược giúp con người khôi phục sau lỗi triển khai; cùng tập input còn có thể dùng cho job giám sát để so sánh kết quả mới với lần chạy trước.

Cách nghĩ này có giới hạn. Nếu mỗi worker vừa tính vừa gửi email, trừ tiền hoặc ghi trực tiếp vào một bảng đang được ứng dụng đọc, chạy lại không còn là phép tính thuần tạo output mới. Đây là side effect: một thay đổi quan sát được bên ngoài output của job. Side effect đó có thể lặp hoặc chỉ hoàn thành một phần. Ta sẽ tách ranh giới này rõ hơn ở các mục về checkpoint và publish.

Batch đổi khả năng tính lại lấy độ trễ: consumer thường chỉ dùng được output sau khi cả job hoàn tất. Một thay đổi dù chỉ một byte trong input cũng có thể buộc job chạy lại trên toàn bộ tập dữ liệu, nên batch dài có thể chạy hàng phút, hàng giờ hoặc hàng ngày. Job thường được xếp lịch định kỳ, chẳng hạn mỗi ngày một lần. Throughput — lượng dữ liệu xử lý trong một đơn vị thời gian — thường là thước đo chính. Khi node lỗi, framework có thể hủy rồi chạy lại toàn job, hoặc cô lập lỗi để các node còn lại hoàn tất; lựa chọn này ảnh hưởng thời gian phục hồi và tài nguyên đã tiêu tốn.

Ranh giới online và batch không tuyệt đối: một truy vấn database dài cũng có dáng dấp của batch. Batch hữu ích khi cần ghép nhiều hệ thống hoặc tính trên tập dữ liệu lớn; các framework xử lý batch thường tận dụng tài nguyên tính toán hiệu quả hơn việc dùng máy phục vụ truy vấn online để làm lại cùng công việc.

Những công việc như huấn luyện mô hình, chuyển đổi định dạng và phân tích tập dữ liệu lớn thường cần cách chạy offline này. MapReduce từng giúp đưa batch processing lên các cụm máy phổ thông, nhưng là mô hình lập trình khá thấp. Ấn bản sách ghi nhận MapReduce khi đó đã ít được dùng trong nội bộ Google; ý quan trọng hơn là batch đã chuyển sang các API dataflow, query language và DataFrame dễ sử dụng hơn. Sách nêu Spark, Flink, query engine của warehouse và các orchestrator Airflow, Dagster, Prefect như những ví dụ của hệ sinh thái ấy; đây là ảnh chụp theo thời điểm xuất bản, không phải xếp hạng hay khuyến nghị hiện tại.

## 2. Pipeline trên một máy cho thấy dữ liệu đi qua các bước thế nào

Một pipeline Unix có thể đọc log, trích URL, sắp xếp, đếm URL trùng nhau rồi lấy năm URL phổ biến nhất:

```sh
awk '{print $7}' access.log | sort | uniq -c | sort -nr | head -n 5
```

`awk` lấy URL, `sort` đặt các URL giống nhau cạnh nhau, `uniq -c` đếm các dòng kề nhau trùng nhau, lần `sort -nr` sau sắp số đếm giảm dần, còn `head` giữ năm kết quả đầu. Mỗi lệnh làm một bước nhỏ; stdout của lệnh trước nối vào stdin của lệnh sau. Nếu buffer pipe đầy, tiến trình ghi phải chờ tiến trình đọc. Đây là backpressure: tốc độ của bước sau giới hạn lượng dữ liệu bước trước có thể đẩy tiếp.

Log web thường có các trường như địa chỉ client, thời gian, request, status và số byte trả về. Pipeline chỉ trích đúng URL nếu nó biết định dạng log mà server đang ghi; trong ví dụ này URL nằm ở trường thứ bảy theo cách tách trường của `awk`. Muốn bỏ các request CSS khỏi báo cáo, có thể lọc trường URL trước khi đếm; muốn tìm client hoạt động nhiều nhất thì trích địa chỉ IP thay vì URL. Nhờ mỗi bước có input/output văn bản đơn giản, ta có thể đổi câu hỏi mà không viết lại một chương trình lớn.

Cùng phép tính đó có thể viết thành chương trình dùng hash table trong bộ nhớ:

```python
from collections import defaultdict

counts = defaultdict(int)
with open("access.log", encoding="utf-8") as log:
    for line in log:
        url = line.split()[6]  # trường thứ bảy; Python đếm chỉ số từ 0
        counts[url] += 1

top_five = sorted(
    ((count, url) for url, count in counts.items()), reverse=True
)[:5]
for count, url in top_five:
    print(count, url)
```

Chương trình giữ một bộ đếm cho mỗi URL phân biệt, rồi sắp kết quả theo số đếm để lấy năm URL đứng đầu. Viết bằng Python dễ gom logic vào một chỗ; pipeline Unix biểu lộ từng bước biến đổi rõ hơn và có thể ghép thêm lệnh nhỏ.

Hash table phù hợp khi số URL phân biệt và metadata của chúng vừa memory. Nếu working set lớn hơn RAM, sort theo từng đoạn rồi trộn các đoạn đã sắp xếp có thể dùng disk hiệu quả hơn, dù phải đọc và ghi nhiều dữ liệu tuần tự. Vì vậy “hash nhanh hơn sort” không phải quy tắc độc lập với kích thước dữ liệu và RAM.

Điểm quyết định không chỉ là số dòng log mà là số URL phân biệt phải giữ cùng lúc. Hash table cần một bộ đếm cho mỗi URL khác nhau. Hướng sort để các bản sao của cùng URL nằm cạnh nhau rồi mới gom chúng; khi dữ liệu vượt RAM, GNU `sort` có thể spill các đoạn đã sắp xếp ra disk, merge chúng và chạy song song trên nhiều core. Với tập đủ lớn, bottleneck có thể chuyển thành tốc độ đọc file tuần tự. Hướng sort vì vậy có thể xử lý tập lớn hơn RAM mà không cần tự viết cơ chế phân trang bộ nhớ.

Khi một máy không đủ storage hoặc CPU, ta cần chia tập input và thực thi trên nhiều máy. Từ đây, một pipeline không chỉ là chuỗi lệnh; nó cần storage phân tán, bộ lập lịch, cơ chế gửi việc và quy tắc thu kết quả.

## 3. Phân biệt item, task, attempt, job và workflow run

Các từ này thường bị dùng lẫn nhau, nhưng chỉ những identity ổn định mới giúp ta phục hồi đúng chỗ:

| Tên | Ý nghĩa trong pipeline nhập đơn hàng |
| --- | --- |
| Work item | Một đơn hàng hoặc một phần dữ liệu cần xử lý |
| Task | Một phép tính cụ thể, chẳng hạn chuẩn hóa partition 2 |
| Attempt | Một lần khởi chạy task; task có thể có nhiều attempt sau lỗi |
| Job/run | Một lần chạy có input manifest và phiên bản logic đã xác định |
| Workflow/DAG | Các task và quan hệ phụ thuộc tạo thành toàn pipeline |

Identity logic của task nên ổn định giữa các lần thử, chẳng hạn `(run_id, step, partition_id)`. `attempt_id` là một trường riêng. Nếu gộp attempt vào identity logic, mỗi lần retry trông như việc mới và hệ thống khó nhận ra lần chạy sau đang thay thế lần nào. Nếu bỏ attempt id, log và output dở dang của hai lần chạy có thể bị trộn.

Một `run_id` cũng cần gắn với snapshot input và phiên bản logic. Nếu nguồn dữ liệu thay đổi mà ta dùng lại tên run cũ, checkpoint có thể khiến job bỏ qua dữ liệu mới hoặc trộn output được tính từ hai tập input khác nhau.

## 4. Work queue tách nguồn việc khỏi cách xử lý

Một **work queue** phù hợp khi mỗi item phần lớn độc lập với item khác: tạo thumbnail cho mỗi video, gửi từng hóa đơn hoặc kiểm tra từng tệp. Hệ thống có thể tách ba vai trò:

1. **Source** liệt kê item cần làm và cung cấp dữ liệu của item.
2. **Queue manager** so sánh nguồn với trạng thái hiện tại, chọn item cần chạy và tạo worker.
3. **Worker** thực hiện một loại phép xử lý rồi báo kết quả cho hệ thống điều phối.

Chương 11 của *Building Microservices* dùng queue cho việc nền như tạo thumbnail, gửi email hoặc lập báo cáo. Worker có thể tăng khi tải đến cao điểm, tạm dừng khi thiếu capacity, hoặc chạy trên máy đang rảnh vào ban đêm khi hệ thống e-commerce ít tải. Việc xử lý khi ấy lâu hơn; chỉ có thể nói công việc không mất nếu backlog được lưu bền và queue xác nhận item sau khi xử lý thành công, đồng thời có quy tắc retry. Độ sẵn sàng liên tục của worker bớt quan trọng, còn queue/broker và cách vận hành nó trở thành phần phải bảo vệ. Sách nêu persistent message broker hoặc hệ thống coordination như ZooKeeper làm ví dụ; chỉ chọn một sản phẩm không tự bảo đảm queue đã bền.

Trong ví dụ sách, source container cung cấp API liệt kê item và đọc chi tiết; worker nhận dữ liệu qua một file được gắn vào container. Cách tách này cho phép thay nguồn ảnh bằng nguồn object storage hoặc pub/sub mà không viết lại toàn bộ worker; cũng có thể ghép nhiều worker nhỏ thành một worker tổng hợp. Giao diện phải nói rõ ai sở hữu item, manager lấy trạng thái ở đâu và cách worker nhận input.

Hãy nhìn mẫu này như ba container có hợp đồng riêng. **Source adapter** là phần đặc thù của ứng dụng: nó nói chuyện với nơi lưu dữ liệu gốc rồi trình bày một giao diện ổn định cho queue manager. Trong ví dụ, manager gọi `GET /api/v1/items` để lấy danh sách và `GET /api/v1/items/<item-name>` để lấy một item. Phản hồi có `kind` và `apiVersion`; danh sách nằm trong `items`, còn dữ liệu của một item nằm trong `data`. Đặt phiên bản trong đường dẫn ngay từ đầu giúp thay đổi hợp đồng có chủ đích, thay vì để worker phải đoán cấu trúc dữ liệu.

API của source chỉ trả lời “có những item nào và nội dung của item là gì”. Nó không quyết định item đã xử lý hay chưa. Trạng thái đó thuộc về **queue manager**: manager so danh sách source với các Job đang tồn tại, chọn việc chưa có Job tương ứng rồi yêu cầu Kubernetes chạy worker. Nhờ vậy source không phải biết Kubernetes, còn worker không cần gọi trực tiếp API của từng nguồn.

Worker trong mẫu sách là một lần chạy riêng cho một item. Queue manager tạo Job trong nhóm container khác rồi đưa input qua file được mount vào worker; biến môi trường `WORK_ITEM_FILE` cho biết đường dẫn file. Một worker tổng quát có thể đọc file này rồi gọi chương trình xử lý được cung cấp. Ranh giới file làm hợp đồng dễ quan sát và kiểm thử, nhưng người vận hành vẫn phải quyết định cách cấp quyền đọc input, ghi output, giới hạn tài nguyên và dọn file sau khi chạy.

Một Job Kubernetes có thể được dùng như bản ghi trạng thái của item: manager gắn định danh item vào annotation, rồi vòng lặp đối chiếu source với các Job để tạo Job còn thiếu. Cách này giảm số thành phần phải tự xây, nhưng chỉ an toàn khi định danh ổn định và lịch sử Job còn được giữ đủ lâu để manager đối chiếu. Nếu Job hoàn tất bị xóa trước lần quét kế tiếp, manager có thể tưởng item chưa từng chạy và tạo lại nó. Cũng cần nhớ Job điều phối lần chạy, không biến side effect trong worker thành exactly-once; xem thêm mục 17 về retry và mục 18 về checkpoint.

Ví dụ thumbnailer trong sách nối các phần lại: source liệt kê video `.mp4` trên shared NFS, manager tạo một Job cho mỗi video, còn worker gọi FFmpeg và ghi ảnh thu nhỏ. Sách giải thích `-frames:v 100` là lấy mỗi frame thứ 100; cờ này thực ra chỉ giới hạn số frame đầu ra ở 100. FFmpeg có bộ lọc `framestep` để chọn cách quãng; chẳng hạn `ffmpeg -i input.mp4 -vf "framestep=step=100" thumb-%03d.png` tạo một chuỗi ảnh theo mẫu tên file. Xem [tài liệu bộ lọc FFmpeg](https://ffmpeg.org/ffmpeg-filters.html#framestep) và [tài liệu định dạng ảnh FFmpeg](https://ffmpeg.org/ffmpeg-formats.html#image2-2). Đây là hiệu chỉnh kỹ thuật cho ví dụ trong sách; tên output và cách chọn frame đầu cần được xác nhận với phiên bản FFmpeg dùng trong môi trường thật.

Có thêm một ranh giới bảo mật: queue manager là nơi khởi chạy chương trình, nên dữ liệu từ source không được phép biến thành lệnh shell hay cấu hình tùy ý. Chỉ worker image và tham số đã được kiểm soát mới nên chạy; cần giới hạn quyền của service account, filesystem, mạng và tài nguyên. “Item” là dữ liệu cần xử lý, không phải mã lệnh đáng tin cậy.

Cuối chương, sách ghép nhiều worker chuyên biệt thành một **multi-worker aggregate**. Aggregate vẫn nhận item qua worker interface chung, nhưng chuyển nó lần lượt cho các container có thể tái sử dụng. Ví dụ xử lý ảnh có thể nhận diện khuôn mặt, gắn nhãn danh tính rồi làm mờ; phần nhận diện khác nhau cho khuôn mặt và ô tô, còn worker làm mờ có thể dùng lại. Hình 10-5 biểu diễn aggregate như một lớp adapter bao quanh các worker cụ thể. Cách ghép này giảm việc viết lại logic chung, nhưng aggregate vẫn phải định nghĩa thứ tự, dữ liệu bàn giao và kết quả khi một worker con lỗi; sơ đồ không cung cấp transaction hay bảo đảm side effect chạy một lần.

Mẫu polling “liệt kê item, so với các Job hiện có, tạo Job còn thiếu” dễ hiểu và hữu ích để minh họa. Trong hệ thống thật, phải xử lý hai manager cùng tạo một item, source thay đổi trong lúc quét, Job cũ bị dọn trước khi đối chiếu, tên item không duy nhất, và trạng thái bị mất khi lưu giữ ngắn. Cần một nguồn trạng thái bền, khóa hoặc claim có điều kiện, retention phù hợp và quy tắc phục hồi; API liệt kê không tự làm cho việc nhận item trở nên nguyên tử.

## 5. Scheduler điều phối task; worker tạo ra kết quả

Một orchestrator thường có ba phần dễ nhận ra:

| Phần | Việc nó làm | Điều nó chưa chứng minh |
| --- | --- | --- |
| Executor trên node | Khởi chạy process/container, theo dõi tài nguyên và trạng thái cục bộ | Side effect bên ngoài đã commit |
| Resource manager | Lưu thông tin node, task, tài nguyên và tình trạng cluster | Quyết định workflow đúng về nghiệp vụ |
| Scheduler | Chọn lúc nào, ở đâu và task nào được chạy | Mọi task chỉ chạy một lần |

Một job request thường mang theo job ID, số task, tham số, input/output, credentials, vị trí executable hoặc container image, cùng yêu cầu phần cứng như CPU, RAM, loại disk hay GPU. Executor là daemon trên mỗi node — ví dụ NodeManager trong YARN hoặc kubelet trong Kubernetes theo những hệ thống sách mô tả — tải executable, khởi chạy process, gửi heartbeat và theo dõi trạng thái/tài nguyên cục bộ. Nhiều executor dùng cơ chế của OS như Linux groups để cô lập quyền truy cập file và ngăn task chiếm quá nhiều tài nguyên làm chậm task khác.

Resource manager giữ bức tranh chung của cluster: loại và dung lượng CPU/GPU, memory/disk, vị trí mạng, trạng thái node và trạng thái task. Scheduler nhận yêu cầu bắt đầu/dừng/kiểm tra job, so yêu cầu với tình trạng resource manager rồi chỉ định task cho node tương thích; executor trên node đó mới thực sự chạy việc. Resource manager tập trung giúp scheduler có cái nhìn tổng thể, nhưng chính control plane ấy có thể thành nút thắt khả năng mở rộng hoặc sẵn sàng. Sách nêu ZooKeeper với YARN và etcd với Kubernetes như ví dụ thời điểm xuất bản về nơi lưu cluster state; đây là ví dụ về vai trò, không phải khuyến nghị triển khai hiện hành.

**Scheduler trạng thái** trả lời task nào đang chờ, chạy, thành công hoặc thất bại. **Worker** mới đọc input và tạo output. Trạng thái điều phối là bằng chứng quan trọng, nhưng không phải bản thân dữ liệu nghiệp vụ. Muốn downstream đọc output, phải đặt điều kiện completion dựa trên dữ liệu đã ghi và manifest đã được công bố, không chỉ dựa vào việc process trả exit code 0.

## 6. Phân lịch là đánh đổi giữa công bằng và hiệu suất

Cluster có tài nguyên hữu hạn. Ví dụ sách dùng năm node với tổng 160 core và hai job, mỗi job cần 100 core. Scheduler có thể chia tài nguyên để hai job cùng tiến triển; chạy task job thứ nhất trước rồi dành phần còn lại cho job kia; hoặc chờ đủ chỗ để chạy một nhóm task cùng lúc — kiểu **gang scheduling**. Mỗi lựa chọn có chi phí. Chia đều có thể khiến cả hai kéo dài. Chạy trọn một job có thể làm job sau đói tài nguyên. Gang scheduling có thể để CPU rảnh khi đang chờ đủ slot và có thể gây bế tắc nếu nhiều job cùng giữ một phần tài nguyên để chờ phần còn lại.

Scheduler còn có thể preempt task ưu tiên thấp để nhường chỗ cho việc quan trọng hơn. Khi đó, compute đã tiêu tốn có thể bị bỏ và task phải chạy lại. Batch không nhạy thời gian có thể dùng phần capacity đang rảnh, đổi lại job có thể bị preempt thường xuyên hơn; sách nêu máy ảo giá thấp có thể bị thu hồi làm ví dụ theo từng cloud ở thời điểm xuất bản. Tìm lịch tối ưu với nhiều job, nhiều loại tài nguyên và ràng buộc đồng thời là bài toán NP-hard; hệ thống thực tế dùng heuristic như FIFO, priority, quota/capacity, dominant-resource fairness hoặc bin packing. Không có một lịch nào tối đa đồng thời fairness, utilization và thời gian hoàn tất cho mọi workload.

## 7. Queue ổn định khi năng lực xử lý theo kịp tốc độ đến

Đặt `λ` là số item mới đến mỗi giây, `s` là thời gian xử lý trung bình một item và `c` là số worker chạy song song. Một xấp xỉ đơn giản cho throughput tối đa là `μ ≈ c / s` item mỗi giây. Nếu `λ` lớn hơn `μ` kéo dài, backlog tăng không giới hạn; tăng queue size chỉ giữ được nhiều việc hơn và làm người gửi chờ lâu hơn.

Ví dụ, nếu item đến trung bình mỗi 60 giây và một worker xử lý mỗi item trong 30 giây, một worker có dư địa để bắt kịp một đợt dồn. Nếu mỗi item cần 2 phút, trong khi vẫn có một item mới mỗi phút, queue sẽ lớn dần. Với bốn worker và thời gian 60 giây mỗi item, năng lực lý thuyết gần bốn item mỗi phút; nhưng độ biến thiên, thời gian khởi chạy, lỗi và tài nguyên khác khiến ta không nên chạy sát giới hạn liên tục.

Ta cũng có thể diễn đạt điều kiện ổn định bằng **interarrival time** — khoảng cách trung bình giữa hai item mới — và thời gian xử lý, không tính thời gian item nằm chờ trong queue. Với `c` worker chạy song song, năng lực lý thuyết là `μ ≈ c / s`; mức sử dụng xấp xỉ `ρ = λs / c`. `ρ < 1` là điều kiện cần để backlog không tăng mãi, nhưng chạy sát `1` khiến biến động nhỏ cũng kéo dài hàng chờ. Chẳng hạn, worker mất 60 giây/item và có bốn worker thì chia đều tương đương khoảng 15 giây xử lý cho mỗi item; để giữ dư địa, khoảng đến nên dài hơn, chẳng hạn 16 giây hoặc hơn. Đây là phép tính trung bình, không mô hình hóa thời gian khởi động, worker không đồng đều hay giới hạn database.

Autoscaler có thể giới hạn số Job đang chạy để đặt trần cho tài nguyên. Đổi lại, item chờ lâu hơn khi tải cao. Với burst ngắn, giới hạn đó vẫn hữu ích nếu lúc tải giảm queue có thời gian bắt kịp; với tải ổn định vượt năng lực, backlog và latency tiếp tục tăng. Scale-down cần giữ lại một phần dư địa — sách đưa ra heuristic giảm parallelism cho tới khi thời gian xử lý chỉ chiếm khoảng 90% interarrival time. Mốc 90% là ví dụ về headroom, không phải ngưỡng dùng chung cho mọi workload.

Theo dõi cả arrival rate, processing time, số worker, queue age và backlog. Một burst có thể xử lý sau khi tải giảm; overload kéo dài cần tăng năng lực thật, giảm công việc hoặc từ chối/giãn nhận việc. Đừng chỉ autoscale dựa trên độ sâu queue mà quên giới hạn CPU, database, quota và chi phí.

## 8. Partition biến một input lớn thành task có thể chạy song song

Một job có thể chia 12 tệp thành bốn partition, mỗi partition gồm ba tệp. Worker đọc phần được giao, xử lý độc lập và ghi output riêng. Partition giúp tăng parallelism và khoanh vùng retry: nếu partition 2 lỗi, không cần tính lại ba partition đã hoàn tất.

Partition phải có identity ổn định và quy tắc xác định. Có thể chia theo file, range khóa, hash key hoặc partition của nguồn. Nếu partition key làm dữ liệu lệch, một task rất lớn có thể trở thành “straggler”: mọi partition khác đã xong nhưng workflow vẫn đợi nó. Chia càng nhỏ thì scheduling/retry linh hoạt hơn, nhưng tạo thêm task metadata, file nhỏ và overhead. Một shard cũng có thể là ranh giới rollout hoặc failure domain: lỗi ở một worker image chưa nhất thiết làm mọi shard ngừng cùng lúc, nhưng spillover sang shard còn khỏe vẫn cần giới hạn tải.

## 9. DAG mô tả phụ thuộc giữa các phép tính

Nếu output của task này là input của task khác, workflow có thể biểu diễn thành **directed acyclic graph (DAG)**: nút là task, cạnh là quan hệ phụ thuộc. Chẳng hạn:

```text
manifest
   ↓
chia partition
   ↓
parse/validate từng partition (chạy song song)
   ↓
join khi đủ mọi partition
   ↓
merge và kiểm tra tổng
   ↓
publish phiên bản import
```

DAG phải biểu đạt cả dữ liệu và điều kiện mở khóa. Nếu bước tổng hợp cần output của bốn partition, scheduler phải biết chính xác bốn output thuộc run nào và chỉ mở bước đó khi tất cả đầu vào bắt buộc đã hoàn tất theo trạng thái thành công. Một task có thể có nhiều upstream hoặc nhiều downstream; cùng một output có thể được dùng bởi nhiều workflow.

Trong batch, “workflow” thường là chuỗi job nhận input data rồi tạo output data. Nó khác với durable execution engine điều phối một chuỗi RPC/side effect cho một request dài hạn, dù hai ý tưởng có vùng giao nhau. Job scheduler thường quản lý task trong một job; workflow scheduler quản lý quan hệ giữa nhiều job, lịch chạy, retry và trạng thái cả DAG. Hai lớp có thể phối hợp nhưng không nên giả định chúng là một scheduler duy nhất.

Với một workflow giao dịch kéo dài qua nhiều service, một lỗi giữa chừng có thể để lại trạng thái lệch: dịch vụ thẻ đã trừ tiền nhưng dịch vụ ngân hàng chưa ghi có. Không thể gộp các lời gọi đó vào một transaction database duy nhất, nhất là khi một bước gọi tới payment gateway bên ngoài. Durable execution framework giữ lịch sử các lời gọi RPC và thay đổi state trong storage bền vững, chẳng hạn write-ahead log. Khi task thất bại và workflow chạy lại, framework thực thi lại phần chưa hoàn tất nhưng lấy kết quả đã ghi nhận của những lời gọi thành công trước đó thay vì gọi chúng lần nữa. Nhờ vậy, workflow có thể tiếp tục sau khi process dừng mà không lặp lại mọi bước đã hoàn tất. Guarantee này dựa trên lịch sử bền và semantics của framework; nó không biến nhiều service hay dịch vụ thanh toán bên ngoài thành một transaction nguyên tử duy nhất.

Workflow nhiều job có ích khi nhiều nhóm cần dùng lại cùng output, khi pipeline chuyển dữ liệu giữa các công cụ, hoặc khi mỗi giai đoạn cần partition theo một key khác. Chẳng hạn, một job có thể chuẩn hóa và chia dữ liệu theo khách hàng; job sau đọc output bền vững rồi chia lại theo ngày để tổng hợp. Ghi intermediate ra storage cho phép hai job chạy vào thời điểm khác nhau và giúp nhóm nhận dữ liệu kiểm tra lại đầu vào; đổi lại là thêm chi phí ghi, đọc và quản lý phiên bản.

## 10. Output bền vững làm các bước bớt phụ thuộc thời gian

Unix pipe và một số dataflow engine truyền kết quả trực tiếp từ producer sang consumer. Buffer nhỏ tạo backpressure và tiết kiệm ghi đọc; đổi lại hai task gắn chặt về thời gian chạy. Nếu consumer chưa sẵn sàng hoặc producer chết giữa luồng, hệ thống cần một cơ chế riêng để phục hồi dữ liệu.

Trong workflow nhiều job, producer thường ghi output vào distributed filesystem hoặc object store. Một distributed filesystem chia file thành block trên nhiều data node; metadata service theo dõi vị trí block, thư mục và quyền truy cập. HDFS dùng NameNode để giữ metadata của cluster; sách cũng nêu DeepSeek 3FS, nơi metadata được lưu bền qua một key-value store như FoundationDB. Metadata service giúp client biết block nằm ở đâu, nhưng cũng là một thành phần điều phối riêng cần được bảo vệ về dung lượng và tính sẵn sàng.

Batch framework cần một giao thức để đọc và ghi file; giao thức đó có thể thay thế nếu storage triển khai đúng hợp đồng. Ở thời điểm viết sách, S3 API đã trở thành một giao diện tương thích phổ biến mà nhiều hệ thống lưu trữ hỗ trợ; sách nêu MinIO, Cloudflare R2, Tigris và Backblaze B2 làm ví dụ. JuiceFS và Ceph có thể cung cấp cả API object lẫn API filesystem. Cùng một API bề mặt không bảo đảm cách đặt dữ liệu, hiệu năng hay consistency giống nhau. FUSE có thể đưa một API object vào VFS như filesystem; NFS là giao thức mạng quen thuộc cho nhiều client truy cập file qua một endpoint, trong khi dịch vụ phía sau có thể phân phối metadata và data node.

Callout của sách đối chiếu kiến trúc **shared-nothing** với lưu trữ dùng chung. NAS thường cung cấp file qua một thiết bị lưu trữ chung; SAN cung cấp block qua mạng chuyên dụng như Fibre Channel. Các thiết kế đó có thể cần thiết bị hoặc hạ tầng riêng. Shared-nothing nối các máy phổ thông qua mạng datacenter thông thường, rồi phân tán block và metadata giữa chúng. Máy phổ thông rẻ hơn nhưng có thể lỗi thường xuyên hơn; replication giữ nhiều bản sao, còn erasure coding kiểu Reed–Solomon chia dữ liệu và parity để phục hồi với overhead lưu trữ thấp hơn full replication, đổi lại cần tính toán và phối hợp khi khôi phục.

Block lớn giảm lượng metadata cho tập dữ liệu rất lớn. Một số hệ thống đặt compute gần bản sao block để task đọc dữ liệu local, tránh gửi cả file qua mạng khi executable nhỏ hơn nhiều so với input. Consumer có thể chạy sau, và nhiều consumer có thể đọc cùng phiên bản output. Đây là cách đổi chi phí ghi bền và dung lượng lưu trữ để lấy sự tách rời, khả năng kiểm tra và chạy lại.

Distributed storage vẫn được xây trên những tầng filesystem quen thuộc. Trên một máy, driver block device đọc/ghi block thô; page cache giữ block hay dùng trong RAM; filesystem biến block thành file và theo dõi inode, directory cùng metadata; **VFS** đưa ra một API chung để ứng dụng làm việc với ext4, XFS hay filesystem khác. Ở distributed filesystem, file được chia thành block nằm trên nhiều máy. Block thường lớn hơn block local rất nhiều: HDFS mặc định 128 MiB, còn một số hệ dùng 4 MiB, trong khi filesystem local có thể dùng block 4 KiB. Block lớn làm giảm metadata và overhead tìm kiếm tương đối với lượng dữ liệu đọc.

Data node thường là một daemon trên mỗi máy, nhận request mạng rồi truy cập block dưới dạng file trên filesystem local. Lớp này tận dụng page cache của hệ điều hành; một số hệ thống thêm cache phía client hoặc cache trên disk cục bộ. Ghi cũng có thể khác với local filesystem: thiết bị local thường cần ghi nguyên block, còn file phân tán có thể kết thúc bằng block ngắn hơn. Chẳng hạn, file 900 MiB với block 128 MiB dùng bảy block đủ 128 MiB và một block cuối 4 MiB. Những chi tiết này quyết định lượng metadata, I/O mạng và hiệu quả cache; một API “file” không có nghĩa mọi tầng lưu trữ dùng cùng kích thước block hay cùng quy tắc ghi.

Object store đánh địa chỉ object bằng bucket và key. Ví dụ sách dùng URI dạng `s3://my-photo-bucket/2025/04/01/birthday.png`: bucket là namespace, còn toàn bộ phần sau bucket là key của object; trong mô hình S3 được mô tả, tên bucket là duy nhất toàn cục còn key cần duy nhất trong bucket. Dấu `/` trong key chỉ tạo cảm giác có thư mục. Listing theo prefix có thể trả mọi object ở các prefix con như `ls -R`, nhưng thư mục rỗng không phải đối tượng riêng; một số hệ thống dùng object 0 byte làm marker để giữ chỗ đó.

Đọc object thường dùng `get`, còn ghi dùng `put`. Nhiều object store thay object bằng cách ghi lại toàn bộ giá trị thay vì sửa một phần qua file handle; một vài dịch vụ có thao tác append, nhưng không nên giả định hành vi đó chung cho mọi nơi. API filesystem như symbolic link, lock, `fseek` hay atomic rename thường không có tương đương trực tiếp. Rename một object thường là copy sang key mới rồi xóa key cũ; “đổi tên thư mục” có thể phải làm việc đó cho từng object. Nếu publication dựa vào rename, workflow phải kiểm tra chính xác semantics của storage.

Filesystem phân tán và object store cũng khác về hình dạng workload. Chúng thường phù hợp với object lớn, ít lần đọc hơn; key-value store thường nhắm tới giá trị nhỏ và truy cập thường xuyên với độ trễ thấp. Ranh giới này đang mờ dần khi một số object store bổ sung thao tác append hoặc chế độ truy cập nhanh hơn; ví dụ sản phẩm trong sách phản ánh thời điểm xuất bản, không phải cam kết hiện hành. Với DFS, scheduler có thể đặt task lên node có bản sao input. Object store thường tách compute khỏi storage: có thể phải truyền dữ liệu qua mạng, nhưng tài nguyên CPU/RAM và dung lượng lưu có thể mở rộng độc lập.

Batch storage cũng dịch chuyển từ distributed filesystem như HDFS, GlusterFS và CephFS sang object storage trên cloud như S3. Cloud warehouse như BigQuery và Snowflake có thể vừa lưu trữ vừa chạy truy vấn batch, làm ranh giới giữa warehouse và batch engine bớt rõ. Tên API giống filesystem không bảo đảm semantics, hiệu năng hay consistency giống filesystem; hãy kiểm tra hợp đồng thật mà workflow dựa vào.

Filesystem có thể cung cấp rename nguyên tử; object store thường biểu diễn “thư mục” bằng prefix key và rename có thể thành copy rồi delete. Vì vậy không nên mặc định đổi tên folder là cách publish nguyên tử. Có thể ghi output theo `run_id` bất biến, xác minh checksum/số bản ghi, ghi một manifest hoàn chỉnh rồi đổi con trỏ phiên bản bằng transaction hoặc thao tác có điều kiện mà storage hỗ trợ. Chi tiết block, replication và consistency của từng storage thuộc note storage riêng; ở đây điều cốt yếu là biết intermediate nào bền, ai có quyền đọc nó và khi nào nó trở thành output chính thức.

## 11. Các mẫu nối queue tạo nên một workflow

**Fan-out** là lúc một nhánh tách thành nhiều nhánh; **fan-in** là lúc nhiều nhánh cùng hội tụ về một bước sau. Bảng dưới gọi tên các cách biến đổi queue thường dùng để mô tả hai hình dạng đó.

Chapters 10–11 của *Designing Distributed Systems* tách các phép biến đổi queue thành những mẫu sau:

| Mẫu | Input → output | Dùng khi | Điểm cần phân biệt |
| --- | --- | --- | --- |
| Copier | Một luồng → nhiều bản tương đương | Cùng một item cần nhiều phép xử lý độc lập | Nhân bản work không có nghĩa các nhánh hoàn tất cùng lúc |
| Filter | Luồng đầy đủ → chỉ item đạt điều kiện | Bỏ qua item không cần xử lý tiếp | Item bị lọc phải là quyết định có chủ đích, không phải mất dữ liệu |
| Splitter | Một luồng → các luồng theo loại | Chọn nhánh như email hoặc SMS | Nếu một item cần cả hai nhánh, splitter có thể phát nó tới cả hai |
| Sharder | Một luồng → partition theo hàm chia | Song song hóa, cân tải hoặc giới hạn failure domain | Cần xử lý shard lệch và shard hỏng |
| Merger | Nhiều luồng → một luồng chung | Gom nguồn commit từ nhiều repository vào một build queue | Có item từ các nguồn chưa chứng minh đã thu đủ một lô |
| Join/barrier | Nhiều nhánh → mở khi tập yêu cầu hoàn tất | Bước sau cần bộ dữ liệu đầy đủ | Phải biết tập upstream kỳ vọng và phiên bản của nó |

Hãy dùng đúng mẫu cho điều kiện nghiệp vụ. Một merger đưa mọi kết quả đã tới vào một queue; một join đợi đủ tập kết quả đã khai báo. Dùng merger thay join có thể làm bước tính tổng chạy trên một tập còn thiếu.

Các ví dụ trong sách giúp thấy mỗi mẫu giải quyết một hình dạng công việc khác nhau. **Copier** nhân bản cùng một video đầu vào sang nhiều queue để tạo các phiên bản 4K, 1080p, bản nhẹ cho điện thoại và ảnh GIF. Các nhánh có thể xử lý độc lập; nếu bước sau chỉ được chạy khi mọi định dạng đã xong, workflow phải thêm điều kiện hội tụ rõ ràng. **Filter** giữ lại item thỏa điều kiện, chẳng hạn chỉ tạo email quảng bá cho người đã chủ động đăng ký nhận tin. Trong cách triển khai sách mô tả, adapter bọc nguồn dữ liệu ban đầu rồi chỉ cung cấp tập item đạt điều kiện. Item bị loại là một quyết định của predicate; nó không phải công việc đang chờ ở một queue khác.

**Splitter** định tuyến notification theo kênh đã chọn. Ví dụ giao hàng có thể đưa tin nhắn vào queue SMS hoặc email; nếu người nhận chọn cả hai, cùng một sự kiện có thể đi vào cả hai queue. Có thể dựng hình dạng này bằng copier cộng với hai filter, nhưng splitter diễn đạt trực tiếp quy tắc phân luồng. **Sharder** chia một queue bằng hàm phân vùng; ví dụ trong sách gửi số chẵn vào queue 0 và số lẻ vào queue 1. Shard giúp giới hạn phạm vi ảnh hưởng khi rollout worker: nếu chia thành bốn shard và phát hiện bản cập nhật lỗi ở đợt đầu, khoảng một phần tư nhóm người dùng có thể bị ảnh hưởng. Shard cũng có thể phân tán việc qua nhiều vùng để cân bằng tài nguyên và tránh gom mọi việc vào cùng failure region.

Sharder còn phải xét tình trạng queue. Hình 11-5 và 11-6 cho thấy khi một trong hai queue khỏe mạnh, thuật toán đổi cách chia để queue còn lại nhận toàn bộ item mới. Việc đó giúp luồng tiếp tục khi một shard ngừng nhận việc, nhưng không tự chứng minh rằng shard lỗi đã xử lý xong các item đang chạy hay rằng worker còn lại đủ năng lực. Cần theo dõi tải sau khi dồn việc, xác định cách phục hồi item đang dang dở và không suy ra bảo đảm exactly-once từ sơ đồ. Cuối cùng, **merger** biến nhiều nguồn thành một queue chung: mỗi repository đưa commit vào queue riêng, adapter hợp các nguồn đó thành luồng đầu vào duy nhất cho hệ thống build-and-test. Merger gom item đã đến; nó không xác nhận rằng mọi repository đã gửi xong commit của cùng một đợt.

## 12. Workflow event-driven đưa kết quả bước trước thành công việc bước sau

Trong workflow event-driven, output hoặc sự kiện “bước này đã xong” kích hoạt queue kế tiếp. Ví dụ đăng ký người dùng trong sách có hai chặng nghiệp vụ. Sau khi người dùng đăng ký, hệ thống đưa họ vào các shard ở nhiều vùng lỗi; mỗi shard gửi email xác minh. Khi người dùng xác minh địa chỉ, sự kiện đó mở một workflow liên quan nhưng tách riêng để hoàn tất phần chào mừng và tùy chọn notification.

Phần mở đầu chương 11 phân biệt queue đơn giản, thường biến một input thành một output, với batch application cần nhiều bước hoặc nhiều output từ cùng input. Ta nối queue để output của bước trước trở thành input của bước sau; completion của bước trước là event mở công việc tiếp theo. Biểu diễn các bước và phụ thuộc thành DAG giúp người đọc thấy toàn workflow thay vì chỉ từng queue rời rạc. Trang mở đầu này nằm ở PDF p.135; phần chi tiết về các pattern bắt đầu ở block R0136.

Sau xác minh, **copier** tạo hai nhánh từ cùng một user event. Queue thứ nhất gửi thư chào mừng rồi kết thúc nhánh của nó. Queue thứ hai chuẩn bị đăng ký notification; hai filter độc lập đưa người dùng sang queue email, queue SMS, hoặc cả hai theo lựa chọn của họ. Người không chọn kênh nào không đi vào hai queue gửi tin. Như vậy, hoàn tất gửi thư chào mừng không có nghĩa phần đăng ký notification cũng xong. Ví dụ này cho thấy fan-out có thể tạo công việc độc lập, còn việc xác định toàn bộ signup đã hoàn tất vẫn cần một trạng thái workflow hoặc một điểm hội tụ được định nghĩa rõ. Phần mô tả signup bắt đầu ở PDF p.143 và tiếp tục ở đầu p.144; p.144 sau đó mở phần về hạ tầng pub/sub.

Publish/subscribe (pub/sub) cung cấp topic hoặc queue làm điểm hẹn giữa publisher và subscriber. Publisher ghi message; subscriber nhận message theo cách API của hệ thống quy định. Đây là một cách triển khai kết nối các bước, không phải bản mô tả đầy đủ của DAG: topic không tự biết phải chờ những nhánh nào, sự kiện nào đánh dấu một run hoàn tất, hay side effect nghiệp vụ đã xảy ra chưa. Message cần gắn với event/task/run identity; workflow vẫn cần nơi lưu trạng thái và cách xử lý khi một subscriber nhận lại cùng message.

Sách bắt đầu bằng hai cách truyền output: ghi file vào thư mục cục bộ để stage sau theo dõi, hoặc đặt file trên network filesystem để nhiều node truy cập. Cách đầu gắn workflow với một node; cách sau mở rộng được sang nhiều node nhưng làm code và triển khai phức tạp hơn. Pub/sub thay việc các stage tự dò thư mục bằng giao kèo ghi/đọc message. Sách nêu Azure Event Grid, Amazon SQS và Kafka làm ví dụ thuộc các hệ sinh thái khác nhau; đừng coi tên gọi topic/queue là bằng chứng rằng API, lưu giữ hay delivery contract của chúng giống nhau.

Trong batch workflow, topic thường mang output của một module để module kế tiếp dùng làm input. Nếu Sharder tạo ba output shard cho ảnh, workflow có thể dùng ba topic `Photos-1`, `Photos-2`, `Photos-3` và chọn topic bằng hàm phân vùng. Đây là shard ở cấp workflow. Ví dụ Kafka trong sách còn đặt **10 Kafka partition trong mỗi topic** để phân phối log và xử lý song song. Partition giúp phân chia tải và tạo thứ tự trong từng partition; trong một consumer group thông thường, mỗi partition được gán cho tối đa một consumer tại một thời điểm. Nhiều consumer group có thể đọc cùng topic độc lập. Kafka giữ message trong log theo chính sách retention; subscriber lưu offset đọc của mình, nên một lần đọc không xóa record cho subscriber khác và một consumer có thể quay lại đọc lại khi record còn được giữ. Xem thêm [queue, pub/sub và durable log](/vi/notes/messaging/queues-pubsub-and-durable-logs/).

Đừng nhầm số partition với replication factor. `--replication-factor 3` trong lệnh sách có nghĩa mỗi Kafka partition có ba replica tính cả leader; nó không có nghĩa cả topic chỉ được sao chép thành ba bản. Replica tăng khả năng chịu lỗi, còn partition tạo đơn vị chia tải. Ba replica cũng không tự bảo đảm mọi message được ghi an toàn trước mọi lỗi: độ bền phụ thuộc vào điều kiện commit, acknowledgement, số replica còn trong ISR và cấu hình tối thiểu. Trong ví dụ hiện đại, hãy đọc `acks`, `min.insync.replicas` và ISR cùng nhau.

“Gửi đáng tin cậy” cũng cần được hiểu ở ranh giới nào. Kafka consumer lưu offset để tiếp tục đọc hoặc chủ động đọc lại. Nếu xử lý side effect xong rồi mới commit offset, lỗi ở khoảng giữa có thể khiến message được giao lại; commit trước khi xử lý có thể làm mất công việc chưa xong. Kafka transaction có thể phối hợp offset với output ghi vào Kafka, nhưng side effect ở database hay dịch vụ khác vẫn cần transaction chung hoặc thiết kế idempotent/deduplicate riêng. Các chi tiết này nằm trong [ghi, partition và offset của Kafka](/vi/notes/messaging/kafka-records-topics-partitions-and-offsets/), [consumer group](/vi/notes/messaging/kafka-consumer-groups-rebalancing-and-assignment/), [replication và acknowledgement](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/) và [transaction cùng giới hạn exactly-once](/vi/notes/messaging/kafka-transactions-and-exactly-once-boundaries/).

Một stream có thể làm lớp đệm cho batch output: ghi tuần tự phù hợp với tải bulk, consumer có thể đọc theo tốc độ database chịu được, nhiều hệ thống downstream có thể đọc cùng output, và stream có thể đặt thành ranh giới mạng giữa cluster batch với production. Nhưng stream không tự cung cấp tính “tất cả hoặc không gì” cho một batch. Consumer cần giữ dữ liệu generation mới ở trạng thái chưa phục vụ cho tới khi nhận được completion marker của run, rồi mới công bố nó. Cấu hình broker không thay cho trạng thái workflow hay publication protocol.

Sách minh họa Kafka bằng Helm chart incubator, lệnh `helm init`, ZooKeeper và image Kafka 0.11.0.0. Đây là ví dụ lịch sử để thấy một ứng dụng có thể tạo topic, gửi message và đọc message; không dùng chúng làm hướng dẫn triển khai hiện hành. Kafka 4 chỉ hỗ trợ KRaft và đã bỏ ZooKeeper. Sách cũng phân biệt chart stable đã được kiểm tra/hỗ trợ chặt hơn với chart incubator còn thử nghiệm, phù hợp làm proof of concept hoặc điểm bắt đầu để phát triển tiếp. Đó là mô tả các chart trong bối cảnh xuất bản của sách, không phải đánh giá chart hiện tại. Cấu hình producer/consumer, topic lifecycle, partition assignment, consumer group, retention và delivery semantics thuộc các note messaging; bài này giữ phần cốt lõi là topic nối output của stage trước với input của stage sau.

Ví dụ shell tạo ba topic cho ba shard, dùng console producer ghi vào `Photos-1`, rồi console consumer đọc từ `--from-beginning`. Nó cho thấy topic có thể được đọc lại từ một offset cũ và giúp kiểm tra đường publish/consume; nó chưa phải một worker production có xử lý lỗi, commit offset hay side effect an toàn. Ứng dụng thật thường dùng client SDK để thực hiện logic của stage.

Tài liệu hiện hành để tra cơ chế: [Kafka Design — partitions, replication và delivery semantics](https://kafka.apache.org/44/design/design/), [Kafka Protocol — phân vùng và CreateTopics](https://kafka.apache.org/protocol.html), [Topic Configurations — `min.insync.replicas`](https://kafka.apache.org/44/configuration/topic-configs/) và [Kafka Upgrade Guide — Kafka 4 yêu cầu KRaft](https://kafka.apache.org/44/getting-started/upgrade/).

## 13. Fan-in: join đợi đủ, reduce gom kết quả

Fan-in là đường hội tụ từ nhiều task upstream về một task downstream. Khi các nhánh tạo ra những partition của cùng một batch, ta phải phân biệt việc “đã nhận một số kết quả” với “đã nhận đủ tập kết quả của run này”.

Giả sử bốn partition cùng đếm số đơn theo trạng thái. Có hai cách phối hợp:

- **Join (barrier)** giữ dữ liệu downstream cho tới khi mọi partition thuộc manifest hoàn tất. Ta biết tập đầu vào đã đủ để chạy bước kiểm tra cuối, nhưng latency bị chặn bởi partition chậm nhất.
- **Reduce** gộp các kết quả từng phần thành kết quả nhỏ hơn, chẳng hạn cộng `paid=30` với `paid=22` để được `paid=52`. Có thể reduce theo nhiều tầng và bắt đầu trước khi mọi nhánh map kết thúc, miễn phép gộp được định nghĩa để cho cùng ý nghĩa khi chia nhỏ.

Join và reduce không thay thế nhau. Join trả lời “đã có đủ những đầu vào bắt buộc chưa?”; reduce trả lời “làm sao gộp những kết quả đã xử lý?”. Một bản tổng tạm thời có thể tính bằng reduce trong khi chờ, nhưng chỉ được đánh dấu hoàn chỉnh sau khi manifest xác nhận đủ mọi partition.

### Đếm từ những kết quả từng phần

Trong ví dụ sách, mười worker đếm từ mười queue. Trang được đưa vào queue theo chữ số cuối của số trang, nên mỗi worker chỉ cần đếm từ phần sách được giao và xuất một bảng cục bộ như `a: 50`, `the: 17`, `cat: 2`. Reduce ghép các bảng theo từ: nếu một đầu ra khác có `a: 30`, `the: 25`, `dog: 4`, `airplane: 2`, kết quả gộp có `a: 80`, `the: 42`, `dog: 4`, `cat: 2`, `airplane: 3`. Từ không xuất hiện trong một shard đóng góp số 0 ở shard đó.

Mỗi lần reduce ghép hai hoặc nhiều đầu ra thành một đầu ra mới. Ta có thể ghép các kết quả cục bộ thành nhóm, rồi ghép các nhóm tiếp cho tới khi còn một bảng tổng. Những nhánh map vẫn có thể tiếp tục chạy trong lúc các kết quả đã sẵn sàng được reduce; muốn gọi kết quả cuối cùng là toàn bộ thì cuối cùng vẫn phải xử lý hết input dự kiến.

### Cộng tổng và gộp histogram

Để tính dân số toàn quốc, sách chia việc lần đầu theo bang, rồi chia tiếp theo hạt. Mỗi queue của một hạt tạo các cặp `(thị trấn, dân số)`. Reduce không cần biết hai tầng chia việc đó: nó nhận các giá trị dân số và cộng nhiều phần thành một tổng lớn hơn, lặp lại tới khi còn tổng toàn quốc. Ví dụ sách ghép `(Seattle, 4.000.000)` với `(Northampton, 25.000)` thành một phần tổng 4.025.000; tên thị trấn ở kết quả trung gian không còn quan trọng bằng giá trị được cộng. Phép cộng giữ được ý nghĩa dù ta đổi cách nhóm hoặc số tầng reduce.

Histogram về quy mô gia đình — từ 0 đến 10 con — cần giữ nhiều thông tin hơn một tổng. Một histogram địa phương trong sách có dạng `0: 15%`, `1: 25%`, `2: 50%`, `3: 10%`, `4: 5%`. Sách gộp các histogram bằng cách cân từng histogram theo quy mô dân số tương đối của thị trấn. Nguyên tắc cần giữ là mẫu số phải khớp với đại lượng đang thống kê: nếu histogram biểu diễn tỷ lệ gia đình theo số con thì cân theo số gia đình được đo; nếu thống kê tỷ lệ người dân thì cân theo dân số. Đổi tỷ lệ thành số lượng theo mẫu số phù hợp, cộng số lượng ở từng nhóm, rồi chia cho tổng mẫu. Chẳng hạn, tỷ lệ `0` con là 15% ở nhóm 1.000 gia đình và 40% ở nhóm 100 gia đình phải gộp thành `(150 + 40) / 1.100 ≈ 17,3%`, chứ không phải trung bình đơn giản 27,5%. Accumulator của reduce phải giữ đủ số đếm và mẫu số để nhiều tầng gộp vẫn ra đúng kết quả.

### Pipeline nhận diện và xử lý ảnh

Sách dùng một tập URL HTTPS trỏ tới ảnh giao thông giờ cao điểm. Mục tiêu là đếm xe hơi, xe tải, xe máy và phân bố màu xe, đồng thời làm mờ biển số để bảo vệ riêng tư. Bước đầu tách nhận diện vị trí biển số và làm mờ thành hai worker riêng; chúng có thể được đóng cùng một nhóm worker, còn worker làm mờ cũng có thể tái sử dụng để làm mờ khuôn mặt. Sharder phân phối ảnh qua nhiều queue để tăng mức song song.

Sau khi làm mờ, ảnh được tải lên một vị trí khác. Sách giữ ảnh gốc cho tới khi mọi shard làm mờ thành công: nếu pipeline gặp sự cố nghiêm trọng, còn dữ liệu để chạy lại. Join gom đầu ra và chỉ nhả công việc khi toàn bộ queue/shard được khai báo đã xong. Copier sau đó tạo hai nhánh độc lập: xóa ảnh gốc và nhận diện ảnh đã làm mờ. Vì vậy thao tác xóa không chạy trước hàng rào xác nhận hoàn tất của bước bảo vệ biển số.

Ở nhánh nhận diện, công việc lại được sharder chia nhỏ. Mỗi queue có một worker tìm vị trí và loại xe, một worker xác định màu; join ghép hai đầu ra cho từng ảnh. Kết quả mỗi ảnh là một cấu trúc có nhóm `vehicles` và `colors`, chẳng hạn:

```json
{
  "vehicles": { "car": 12, "truck": 7, "motorcycle": 4 },
  "colors": { "white": 8, "black": 3, "blue": 6, "red": 6 }
}
```

Reduce cộng các số đếm cùng khóa trong những cấu trúc đó để tạo thống kê của toàn bộ tập ảnh.

Hàng rào trong ví dụ chỉ đáng tin nếu hệ thống biết rõ tập shard nào phải hoàn tất và có cách xử lý task lỗi, output lặp hoặc thao tác xóa bị retry. Trong hệ thống thật, manifest theo run, output bền và thao tác xóa idempotent giúp biến trình tự trong sơ đồ thành điều kiện có thể kiểm tra. Join chịu chi phí chờ nhánh chậm nhất; reduce có thể bắt đầu sớm hơn, nhưng chỉ cho ra kết quả toàn tập sau khi mọi input cần thiết đã được tính.
## 14. MapReduce chuẩn hóa cách chia map, shuffle và reduce

MapReduce xử lý input shards bằng map, shuffle/sort và reduce. Nhưng khi nhìn vào một job thật, còn một bước đứng trước mapper: đọc file rồi tách thành record.

| Bước | Thành phần xử lý | Ví dụ đếm lượt xem theo URL |
| --- | --- | --- |
| Đọc input | Input format đọc file từ DFS/object store và chia thành record; với web log, mỗi dòng là một record | Lấy từng dòng log làm input record |
| Map | Trong một attempt bình thường, mapper được gọi cho mỗi record và có thể phát ra không, một hoặc nhiều cặp key/value | `awk '{print $7}'` lấy URL ở cột 7 làm key, value để trống |
| Shuffle/sort | Framework tự gom cùng key vào cùng reducer và sắp theo key | Các dòng có cùng URL đứng cạnh nhau |
| Reduce | Reducer nhận các value của một key qua iterator rồi phát record kết quả | `uniq -c` đếm số dòng liền kề của từng URL |

Trong ví dụ Unix, input format và reducer tương ứng với parser và `uniq -c`; `awk` là mapper. Trong một MapReduce job, người viết thường cài hai callback map/reduce. Framework đảm nhiệm việc chia input, truyền mapper output theo reducer và sắp xếp trước khi reducer đọc. Nếu cần sắp kết quả lần thứ hai — chẳng hạn xếp URL theo số lượt xem — hãy tạo job kế tiếp với output của job đầu làm input.

Trong một attempt bình thường, mapper xử lý từng record độc lập và không giữ state từ record này sang record khác, nên nhiều mapper có thể chạy song song trên các shard. Reducer xử lý lần lượt từng key với toàn bộ value thuộc key đó; các reducer có thể xử lý những key khác nhau song song. Mô hình functional programming giúp điều này khả thi: hàm phụ thuộc vào input được giao, thay vì mutable state dùng chung. Khi task lỗi, framework có thể chạy lại callback với cùng input trên node khác.

Raw MapReduce API cho nhiều quyền kiểm soát nhưng cũng bắt ta tự ghép các phép tính như join. Mỗi job thường ghi intermediate ra file; job sau phải đợi job trước hoàn thành rồi mới đọc, nên không pipelining liên tục được. Việc khởi chạy process/JVM cho nhiều task cũng có chi phí. Đây là lý do các dataflow engine hiện đại thường chạy cùng kiểu tính toán nhanh hơn.

## 15. Shuffle đưa dữ liệu có liên quan về cùng nơi

Trong batch, **shuffle không phải trộn ngẫu nhiên**. Đây là một distributed sort: chia lại dữ liệu theo key, đưa record cần gặp nhau về cùng reducer, rồi giữ thứ tự key để phép tính sau xử lý chúng.

Giả sử input được chia thành ba shard và job cấu hình ba reducer. Mỗi input shard có một map task; số reducer do người viết job chọn và không nhất thiết bằng số map task. Với mỗi cặp mapper phát ra, framework băm key để chọn reducer đích. Mỗi mapper ghi một file cục bộ cho mỗi reducer; vì vậy toàn bộ cặp có cùng key được định tuyến tới cùng một partition.

Khi ghi các file ấy, mapper cũng sắp xếp cặp theo key. Nếu dữ liệu không vừa memory, framework có thể sort từng batch, spill các run đã sắp ra disk rồi merge các run thành file lớn hơn. Sau khi mapper xong, reducer lấy partition dành cho mình từ từng mapper và merge các file đã sắp theo key. Những value cùng key lúc này liền nhau; reducer nhận nhóm value đó qua iterator. Mỗi reducer ghi phần output của mình thành một shard mới trên distributed filesystem hoặc object store.

Vì thế shuffle thường là đoạn tốn kém: dữ liệu phải ghi ra disk ở mapper, chuyển qua network tới reducer, rồi được ghi thành output. Các hệ thống warehouse có thể giữ một phần shuffle trong memory, dùng dịch vụ external sort và replicate dữ liệu đã repartition để tăng độ bền. Cách cài đặt khác nhau, nhưng quy tắc quan trọng vẫn là cùng key phải đến cùng nơi xử lý.

### Join và grouping

Ví dụ, muốn gắn mỗi sự kiện trong activity log với ngày sinh của user để phân tích lượt xem theo độ tuổi. Mapper của log phát `(user_id, event)`; mapper của bảng user phát `(user_id, date_of_birth)`. Shuffle đưa hai loại record của cùng user tới cùng reducer. Nếu có nhiều file input, mỗi bên đều có thể được đọc song song bởi nhiều mapper.

Reducer cần nhận dòng hồ sơ trước các event của user đó, rồi nhận event theo thứ tự timestamp. Đây là **secondary sort**: ngoài key dùng để nhóm theo user, thứ tự sắp xếp phụ giúp sắp record trong nhóm theo loại và thời gian. Reducer giữ ngày sinh của một user rồi đi lần lượt qua các event, xuất URL cùng ngày sinh để job sau tính phân bố độ tuổi. Không cần gửi một network request tới bảng user cho từng event vì dữ liệu liên quan đã được shuffle về cùng reducer.

Đây là **sort-merge join**: hai input được sắp theo cùng key, rồi reducer merge chúng theo thứ tự đó. Tương tự, group-by có thể shuffle theo URL rồi reducer đếm view theo từng nhóm tuổi. Nếu hai bên dùng key hoặc quy tắc partition khác nhau, record cần join có thể rơi vào reducer khác nhau; khi đó phải đổi cách partition hoặc thêm bước di chuyển dữ liệu.

## 16. Dataflow engine mở rộng DAG tới các operator trong một job

MapReduce thường tách workflow thành nhiều job: map output được ghi thành intermediate, rồi job tiếp theo đọc lại. Spark, Flink và các dataflow engine mô tả nhiều operator — như filter, map, join, group-by và aggregate — trong một DAG có thể chạy như một job. Chúng không bị ràng buộc vào chuỗi map rồi reduce, nên chỉ sort ở nơi thật sự cần và có thể ghép các operator liên tiếp nếu chúng giữ nguyên partitioning.

Scheduler biết dependency giữa operator và dữ liệu chúng cần. Nhờ đó, nó có thể đặt task gần dữ liệu, truyền output qua buffer trong cùng máy thay vì ghi rồi đọc lại từ DFS, bắt đầu operator kế tiếp ngay khi input của nó sẵn sàng, và giữ intermediate trong memory hoặc local disk. So với MapReduce, cách này thường giảm I/O và chi phí khởi chạy process; MapReduce lại có thể cần ghi các intermediate bền vững trên distributed storage. Khi node chết, state trong memory/local disk có thể mất: lineage cho phép dựng lại phép tính đã mất, còn checkpoint lưu snapshot để giảm lượng phải tính lại. Hai cách đổi chi phí compute lấy I/O/storage theo những cách khác nhau.

SQL là giao diện batch phổ biến vì người dùng có thể hỏi dữ liệu tương tác qua terminal hoặc GUI mà không tự viết toàn bộ MapReduce. Query engine phân tích câu SQL thành cây biểu thức rồi thành physical operators. Cost-based optimizer xem xét input và join, chọn thuật toán phù hợp, thậm chí đổi thứ tự join để giảm intermediate. Sách nêu Hive, Trino, Spark và Flink như ví dụ các engine có optimizer; tên sản phẩm phản ánh thời điểm xuất bản, không phải danh sách khuyến nghị hiện tại.

SQL không phải giao diện duy nhất. Apache Pig cho mô tả pipeline quan hệ theo từng bước; DataFrame API biểu đạt các phép lọc, join, sắp xếp và aggregate bằng code; JSON có các ngôn ngữ truy vấn như `jq`, JMESPath và JSONPath; xử lý graph dùng ngôn ngữ như Gremlin. Giao diện phù hợp tùy hình dạng dữ liệu và cách người dùng cần mô tả phép tính.

DataFrame là tập hàng và cột có kiểu: các giá trị trong cùng cột tuân theo một kiểu, gần giống bảng quan hệ. Người dùng gọi hàm để lọc, join, sắp xếp và tổng hợp thay vì viết một câu SQL lớn. Mô hình này phổ biến trong R và Pandas; các engine phân tán như Spark, Flink và Daft đưa API tương tự tới tập dữ liệu lớn hơn một máy.

| DataFrame cục bộ | DataFrame phân tán | Hệ quả khi chuyển code |
| --- | --- | --- |
| Thường nằm trong memory một máy; có thể có index và thứ tự hàng cụ thể | Dữ liệu chia trên nhiều worker; thường không có thứ tự toàn cục hay index giống thư viện local | Code chạy được chưa chắc cho cùng hiệu năng hoặc cùng giả định về vị trí hàng |
| Pandas thường thực thi ngay khi gọi hàm | Spark có thể dịch chuỗi lời gọi thành query plan, tối ưu rồi mới chạy | Cần hiểu lúc nào phép tính thực sự bắt đầu và dữ liệu cần được đưa qua network |

Tên API giống nhau không có nghĩa semantics giống nhau. Daft hỗ trợ xử lý phía client lẫn server: thao tác nhỏ có thể chạy gần người dùng, còn dữ liệu lớn chạy ở server. Apache Arrow cung cấp một mô hình biểu diễn cột chung để các phần client/server trao đổi dữ liệu. Khi chuyển từ notebook cục bộ sang cluster, hãy kiểm tra order, index, memory, network và thời điểm thực thi thay vì chỉ sửa import.

## 17. Retry task không đồng nghĩa side effect chạy đúng một lần

Batch job chạy lâu trên commodity hardware và mạng có thể gặp lỗi node, mất kết nối hoặc bị scheduler preempt. Khi một task lỗi, hệ thống có thể bỏ partial output rồi chạy lại task đó trên worker khác thay vì khởi động lại toàn bộ job. Preemption có thể xảy ra có chủ đích với task ưu tiên thấp, không chỉ do hỏng phần cứng; vì vậy task phải chịu được việc bị dừng và khởi chạy lại. Đơn vị retry càng nhỏ thì càng ít công việc phải tính lại, nhưng state và metadata phối hợp cũng nhiều hơn.

Tài liệu Kubernetes hiện hành nêu rõ một Pod mới được tạo khi Pod trước lỗi hoặc bị xóa; ngay cả Job có `parallelism=1`, `completions=1` và `restartPolicy=Never`, cùng chương trình đôi khi vẫn có thể được khởi chạy hai lần. Vì thế, “Job Complete” là trạng thái của controller theo quy tắc completion, không phải cam kết side effect bên ngoài đã xảy ra đúng một lần. Worker phải chịu được restart, file tạm dở dang và chạy đồng thời ngoài dự kiến.

Nếu worker chỉ tạo artifact bất biến theo task identity, một attempt mới có thể ghi artifact riêng rồi chỉ đăng ký artifact thành công. Nếu worker gửi email hoặc ghi tiền trực tiếp, cần idempotency key — ID ổn định mà server dùng để nhận ra một yêu cầu đã áp dụng — transaction hoặc thiết kế commit/outbox phù hợp. Retry chỉ an toàn khi hiệu ứng có thể lặp, được deduplicate hoặc được phục hồi bằng một quy tắc rõ ràng. Xem thêm [timeout, retry và xử lý kết quả chưa rõ](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/).

Airflow cũng phân biệt DAG dependency với việc truyền dữ liệu giữa task: task mặc định chạy độc lập; quan hệ upstream/downstream quyết định thứ tự/điều kiện chạy, còn việc trao đổi dữ liệu cần cơ chế riêng. Vì vậy cạnh trong DAG không nên được đọc như một đường truyền payload bất giới hạn.

## 18. Checkpoint ghi lại ranh giới có thể phục hồi

Một checkpoint không chỉ là dòng “đã chạy đến bước 7”. Nó phải chỉ ra đủ thông tin để lần tiếp theo biết phần việc nào đã hoàn tất với input nào và output nào có thể dùng lại. Với batch import, có thể lưu:

- `run_id`, phiên bản logic và manifest input bất biến;
- task key ổn định `(run_id, step, partition_id)` và `attempt_id` riêng;
- trạng thái task, số lần thử và lỗi cuối;
- output artifact/version, checksum, số record và schema liên quan;
- tập partition expected và danh sách completion thuộc cùng generation.

Checkpoint phải bền trước khi downstream dựa vào nó. Ghi checkpoint trước output có thể làm hệ thống tin vào artifact chưa tồn tại; ghi output rồi chết trước checkpoint có thể làm task chạy lại. Trường hợp sau thường dễ chịu hơn nếu output được version hóa, attempt có path riêng và một thao tác có điều kiện đăng ký duy nhất một artifact hợp lệ.

Checkpoint snapshot và lineage/recomputation là hai cách phục hồi khác nhau. MapReduce thường ghi intermediate của task xuống distributed filesystem và chỉ cho task sau đọc khi output đã hoàn tất; cách này chịu preemption tốt hơn nhưng tăng lượt ghi/đọc. Spark có thể giữ intermediate trong memory, spill xuống local disk khi không vừa, rồi dùng lineage để tính lại phần bị mất. Flink dùng checkpoint định kỳ để khôi phục state từ snapshot. Mỗi cách đổi chi phí I/O và lưu trữ lấy giới hạn khác nhau cho lượng công việc cần làm lại. Một queue acknowledgment hoặc scheduler status chỉ là checkpoint nghiệp vụ nếu nó được cập nhật đúng sau khi output đã bền, định danh input/version chính xác và publication boundary được kiểm soát.

## 19. Worked example: import 12 tệp và chạy lại partition 2

Giả sử lô `orders-2026-11-02-v1` có manifest bất biến gồm 12 tệp. Ta chia thành bốn partition, mỗi partition ba tệp. Pipeline có các bước `discover → normalize(partition 0..3) → join/validate → publish`. Worker normalize không ghi thẳng vào bảng đang phục vụ API; nó tạo output theo đường dẫn staging riêng.

Để trace dễ theo dõi, giả sử có đúng hai worker slot, manifest và phiên bản logic không đổi trong suốt run, output staging nằm trong storage bền, và trạng thái task được lưu riêng khỏi memory của worker. Thời gian xử lý thực tế không quan trọng trong ví dụ này; ta đang lần theo state khi process crash.

| Thời điểm | Trạng thái và quyết định |
| --- | --- |
| `t0` | Tạo run id, lưu manifest, phiên bản code/schema và bốn task key normalize. |
| `t1` | Hai worker chạy partition 0 và 1; hai partition còn lại chờ slot. |
| `t2` | Output 0 và 1 được ghi bền, kiểm tra checksum/số bản ghi, rồi mới đánh dấu task complete. |
| `t3` | Partition 2 chết giữa lúc ghi file; chưa có manifest completion hợp lệ nên partition 2 vẫn chưa complete. |
| `t4` | Scheduler tạo attempt mới cho cùng task key partition 2. Nó đọc lại cùng ba tệp, tạo artifact cho attempt mới và đăng ký output sau khi xác minh. |
| `t5` | Partition 3 hoàn tất. Join so tập completion với đúng bốn partition trong manifest; khi đủ mới chạy bước tổng hợp/kiểm tra. |
| `t6` | Publish ghi phiên bản mới rồi đổi con trỏ/catalog bằng thao tác có điều kiện. Consumer chỉ đọc phiên bản đã công bố. |

Partial file của attempt chết không được hiểu là output hoàn tất. Có thể giữ để debug rồi dọn sau, nhưng downstream chỉ dùng artifact được manifest thành công tham chiếu. Nếu workflow chạy lại sau khi crash ở partition 2, partition 0 và 1 được tái sử dụng vì cùng `run_id`, input và code version; chúng chỉ phải chạy lại khi input hoặc logic khiến kết quả upstream mất hiệu lực.

**Đổi một điều kiện:** giữ nguyên input, DAG và staging, nhưng chuyển điểm crash của `publish` từ trước commit sang ngay sau khi transaction đổi metadata pointer đã commit — trước khi scheduler nhận được ACK. Scheduler thấy kết quả chưa rõ và chạy lại cùng task. Nếu publish dùng generation key ổn định theo `run_id` và compare-and-set, lần thử lại đọc thấy generation ấy đã được công bố rồi kết thúc mà không tạo thêm hiệu ứng. Nếu thay publish bằng thao tác append không có khóa dedup, cùng lần chạy có thể tạo bản ghi hoặc event lặp. Điều quyết định là commit nghiệp vụ đã xảy ra chưa và lần retry nhận diện được cùng effect hay không, chứ không phải scheduler có nhận ACK hay không.

## 20. Fan-in readiness và publication phải có điều kiện rõ

Tạo tập partition expected từ manifest trước khi worker chạy. Completion của task nên trỏ tới `(run_id, step, partition_id, input_version, output_version)`. Khi nhiều task báo xong, coordinator kiểm tra từng key duy nhất; không suy ra “đủ” chỉ từ số message nhận được nếu một partition có thể báo trùng.

Output mới chỉ trở thành dữ liệu người dùng nhìn thấy ở bước publish. Tạo generation mới, kiểm tra schema, checksum, số bản ghi và invariant nghiệp vụ; sau đó đổi một metadata pointer bằng transaction hoặc compare-and-set với generation key ổn định. Nếu scheduler retry sau commit nhưng trước ACK, publish phải tra key để nhận ra generation đã công bố, thay vì áp dụng effect lần nữa. Nếu storage không hỗ trợ thao tác đó, cần một giao thức publish tương đương, không giả định rename là atomic. Giữ generation cũ đến khi bản mới qua kiểm tra để còn đường quay lại khi logic sai.

Với mỗi bước, hãy trả lời ba câu: “Đã xử lý input version nào?”, “Artifact nào được công nhận là kết quả?” và “Điều kiện nào cho phép consumer đọc?” Câu trả lời phải nằm trong state bền, không chỉ trong memory của scheduler.

### Đưa dữ liệu batch vào hệ phục vụ

Batch thường tạo trước recommendation, report hoặc feature cho model; hệ thống sau đó phục vụ chúng từ database, key-value store hoặc search engine. Bản tính xong trên DFS/object store vẫn chưa tự động xuất hiện trong đường đọc production.

Gọi database client cho từng record từ nhiều task song song là cách nạp chậm: mỗi record cần network request, và tổng tốc độ ghi có thể làm database phục vụ query bị quá tải. Nếu job lỗi giữa chừng, một phần side effect bên ngoài có thể đã nhìn thấy; chạy lại còn có thể ghi trùng. “Job output hoàn tất hoặc thất bại” chỉ áp dụng cho output mà job kiểm soát, không tự che các lần ghi sang hệ thống khác.

Một cách là đẩy dữ liệu qua stream để gom thành các lần ghi tuần tự. Stream có thể làm buffer giữa batch cluster với database, cho phép database đọc ở tốc độ nó chịu được, và phát cùng kết quả tới nhiều consumer. Nó cũng có thể tạo ranh giới mạng riêng giữa môi trường batch và production. Nhưng stream không tự làm batch visibility trở thành atomic: consumer phải giữ generation mới khỏi truy vấn cho tới khi nhận completion marker tương ứng. Xem thêm [batch, stream và data integration](/vi/notes/messaging/batch-stream-models-and-data-integration/).

### Khởi tạo serving database bằng bulk load

Khi bootstrap một database mới, có thể tạo generation trống rồi bulk-load file trực tiếp từ DFS, object store hoặc filesystem. Sách nêu công cụ import như TiDB Lightning, Hadoop import jobs và RocksDB SST bulk import như các ví dụ theo thời điểm xuất bản. Load nguyên generation thường nhanh và dễ chuyển reader giữa các version hơn so với sửa từng dòng.

Cách này làm cập nhật incremental khó hơn: thay đổi nhỏ vẫn có thể cần tạo lại nhiều dữ liệu. Một hybrid store có thể hỗ trợ cả cập nhật từng dòng lẫn đổi cả tập dữ liệu. Dù dùng stream hay bulk import, consumer chỉ nên chuyển sang generation đã được kiểm tra và có định danh rõ.

## 21. Batch phù hợp với những việc cần xử lý tập dữ liệu

Batch phù hợp khi cần xử lý nhiều dữ liệu cùng lúc nhưng không cần mỗi record xuất hiện ngay trong vài mili giây. Các ví dụ trong sách gồm đối soát kế toán và tồn kho, dự báo nhu cầu theo lịch, huấn luyện recommendation, cùng những workload tài chính chạy theo lô.

### ETL và pipeline dữ liệu

ETL trích dữ liệu từ production, biến đổi rồi nạp sang hệ downstream như data warehouse. ELT giữ thêm phần biến đổi ở nơi lưu đích; trong ghi chú này, **ETL** được dùng như tên chung cho cả hai kiểu. Lọc record, chọn field và nhiều phép biến đổi khác thường áp dụng độc lập trên từng dòng, nên có thể chia song song. Scheduler giúp lập lịch, điều phối dependency và retry các lỗi tạm thời; nếu một file sai format, nhóm có thể kiểm tra file đó, sửa logic rồi chạy lại.

Các đội có thể tự sở hữu pipeline của mình khi có metadata, data contract và quy tắc publish đủ rõ. Data mesh, data contract và data fabric cung cấp cách tổ chức, chuẩn và công cụ để chia sẻ dữ liệu; chúng không tự bảo đảm dataset đúng. Pipeline ETL và analytical query cũng có thể dùng chung engine — sách nêu Spark SQL, Trino và DuckDB làm ví dụ — nên ranh giới giữa data engineering và analytics có thể mờ đi.

### Analytics: truy vấn đã tổng hợp và câu hỏi mới

OLAP query thường quét nhiều record rồi group và aggregate. Một lakehouse lưu dữ liệu phân tích trên distributed filesystem/object store, còn catalog giữ mapping từ bảng logic đến file, schema và metadata; sách nêu Apache Iceberg và Unity Catalog làm ví dụ. Scheduled batch có thể tạo pre-aggregation, cube hoặc data mart để query lặp lại nhanh hơn, rồi đưa dữ liệu sang OLAP engine như Druid hay Pinot.

Ad hoc query trả lời câu hỏi cụ thể, điều tra hành vi hoặc debug một vấn đề. Người phân tích thường chạy nhiều lần liên tiếp khi họ hiểu thêm dữ liệu, vì vậy phản hồi nhanh rất có giá trị. SQL giúp kết nối batch engine với spreadsheet và công cụ visualization; sách nêu Tableau, Power BI, Looker và Superset, cùng các connector tương ứng như SparkSQL/Presto hay Hive/Trino. Đây là ví dụ trong sách, không phải yêu cầu chọn những sản phẩm ấy.

### Machine learning và xử lý graph

| Workload | Input | Output của batch |
| --- | --- | --- |
| Feature engineering | Dữ liệu thô, văn bản hoặc giá trị rời rạc | Feature số có format model cần |
| Model training | Tập training đã chuẩn bị | Weight của model đã huấn luyện |
| Batch inference | Dataset lớn khi không cần kết quả realtime | Prediction cho toàn tập hoặc test set |

Framework như Spark MLlib và Flink ML có thư viện cho feature engineering, thống kê và classifier. Recommendation/ranking cũng dùng graph processing. Một graph algorithm có thể lặp qua cạnh, cập nhật vertex từ neighbor rồi lặp cho tới khi không còn cạnh phù hợp hoặc metric hội tụ. Mô hình bulk synchronous parallel (BSP), còn gọi Pregel model, chia phép tính thành superstep: worker cập nhật partition rồi đồng bộ trước vòng tiếp theo. Sách nêu Apache Giraph, Spark GraphX và Flink Gelly làm ví dụ.

Batch cũng chuẩn bị dữ liệu cho LLM: đọc raw text từ DFS/object store; trích text khỏi HTML và sửa nội dung lỗi; bỏ tài liệu chất lượng thấp, không liên quan hoặc trùng; tokenize và tạo embedding. Sách nêu Kubeflow, Flyte và Ray cùng các thư viện như PyTorch, TensorFlow và XGBoost như một phần hệ sinh thái. Các tên này là ví dụ ở thời điểm viết sách; nội dung bài chỉ tập trung vào vì sao preprocessing theo tập hợp hợp với batch.

Data scientist còn có thể thử câu hỏi trong notebook như Jupyter hoặc Hex. Notebook chạy lần lượt các cell Markdown, Python hoặc SQL để tạo bảng, chart hay dữ liệu phân tích; cell có thể gọi DataFrame API hoặc query engine. Notebook tiện cho thử nghiệm, còn pipeline production vẫn cần input/version, dependency và trạng thái đủ rõ để chạy lại.

### Warehouse, batch framework và cách chọn

Warehouse bắt đầu từ query quan hệ trên hạ tầng chuyên dụng; batch framework cho code tổng quát để đọc và ghi nhiều định dạng. Hai phía ngày càng hội tụ: batch engine hỗ trợ SQL và columnar format như Parquet, còn cloud warehouse thêm scheduling, fault tolerance và shuffle. Sách nêu BigQuery DataFrames, Snowflake Snowpark với Pandas, cùng tích hợp Airflow/Prefect/Dagster làm ví dụ. Năng lực sản phẩm thay đổi theo phiên bản.

Chọn dựa trên workload, cost, tiện dụng, công sức triển khai và availability. Row-by-row computation có thể kém hiệu quả trên columnar storage; iterative graph, ML phức tạp hoặc dữ liệu ảnh/âm thanh khó biểu đạt bằng SQL. Tổ chức lớn có thể dùng nhiều hệ; nhóm nhỏ đôi khi chỉ cần một hệ thống.

Ranh giới cuối chương là input **bounded** so với **unbounded**: batch biết tập dữ liệu mà job cần xử lý và có thể kết thúc; stream tiếp tục nhận record nên thường không có điểm hoàn tất tự nhiên. Vì vậy stream cần quy tắc riêng cho state, độ mới và replay; phần broker và xử lý stream chuyên sâu nằm trong [batch, stream và data integration](/vi/notes/messaging/batch-stream-models-and-data-integration/).

## 22. Chọn queue, DAG, join hay stream theo câu hỏi đang cần trả lời

| Nhu cầu | Cơ chế phù hợp | Cần bổ sung |
| --- | --- | --- |
| Nhiều item độc lập, xử lý mỗi item một lần theo trạng thái | Work queue | Identity, claim/lease, retry, concurrency và dedup |
| Nhiều phép tính phụ thuộc output của nhau | DAG/workflow scheduler | Output version, dependency readiness, retry granularity |
| Kết quả cuối cần toàn bộ các partition | Join/barrier | Expected set, generation và chính sách shard lỗi |
| Gom tổng số liệu từng phần | Reduce | Quy tắc gộp hợp lệ qua nhiều tầng |
| Phản ứng liên tục với event mới | Stream/event processing | Offset/checkpoint, thứ tự và trạng thái dài hạn |

Các cơ chế này có thể cùng xuất hiện. Một DAG có thể dùng queue để phân việc từng partition, dataflow engine để chạy map/shuffle/reduce, rồi một transaction để publish kết quả. Điều quan trọng là không để tên công cụ thay cho câu trả lời về identity, state, retry và ranh giới output.

## 23. Tự kiểm tra

**1. Bốn partition đã báo ba completion nhưng một message bị gửi hai lần. Join có thể bắt đầu chỉ vì đã nhận ba message không?**
Không. Nó phải so các completion key duy nhất với bốn partition expected của manifest. Ba message có thể chỉ đại diện cho hai partition.

**2. Tại sao một queue có 100 worker vẫn có thể tăng backlog?**
Vì throughput hữu hiệu còn phụ thuộc thời gian mỗi task và tài nguyên downstream. Nếu tổng arrival lâu dài lớn hơn năng lực hoàn tất, queue tiếp tục tăng; số worker chỉ giúp khi bottleneck cho phép xử lý song song.

**3. Một Job báo Complete. Có thể kết luận hàm ghi tiền của worker chạy một lần không?**
Không. Controller có thể khởi chạy cùng chương trình nhiều lần, và status job không bao quát atomicity của side effect bên ngoài. Cần idempotency hoặc transaction ở ranh giới nghiệp vụ.

**4. Merger nhận output của hai shard trước. Nó có thể chạy báo cáo tổng cuối chưa?**
Chỉ nếu báo cáo được định nghĩa trên tập con đã có. Nếu cần tổng đầy đủ, phải có join với expected set; merger chỉ gom dữ liệu đến, không xác nhận toàn lô đã hoàn thành.

**5. Khi task chết sau khi ghi output nhưng trước khi checkpoint, phải xử lý artifact thế nào?**
Đừng cho downstream đọc trực tiếp artifact chưa được công nhận. Ghi theo attempt/version riêng, kiểm tra tính toàn vẹn rồi đăng ký một output hợp lệ bằng thao tác bền và có điều kiện.

**6. Vì sao output versioned dễ phục hồi hơn khi batch code có bug?**
Input gốc không bị sửa và bản output cũ vẫn tồn tại. Có thể chạy logic đã sửa trên cùng snapshot, so sánh hai generation, rồi chuyển consumer sang generation đúng.

**7. Retry chỉ một node trong DAG có thể làm downstream dùng dữ liệu cũ không?**
Có, nếu downstream tham chiếu output theo tên không version hoặc DAG không invalidation các node phụ thuộc. Mỗi output cần gắn với run/input/code version; đổi output upstream thì các kết quả downstream liên quan phải tính lại.

**8. Checkpoint đặt ở đâu để không bỏ sót hoặc nhân đôi công việc?**
Lưu input boundary và identity logic; chỉ ghi task complete khi output bền và có thể tìm lại; phân biệt attempt; xác nhận đủ expected partition trước fan-in; và publish generation bằng một thao tác idempotent/atomic theo khả năng của storage. Khi side effect nằm ngoài ranh giới đó, cần deduplicate hoặc transaction riêng.

## Nguồn đọc nền tảng

- Sam Newman, *Building Microservices*, chương 11, PDF p.240: nhiều worker có thể cùng rút việc từ backlog; loại tác vụ và năng lực xử lý quyết định cách chia tải.
- Sam Newman, *Building Microservices*, chương 11, PDF p.241: backlog bền giúp worker có thể dừng hoặc giảm capacity để công việc hoàn tất muộn hơn thay vì mất; điều này đòi hỏi persistence, acknowledgment/retry đúng và broker được vận hành bền. Sách nêu tái sử dụng compute nhàn rỗi ban đêm cho báo cáo.

- *Designing Data-Intensive Applications*, 2nd ed., Ch. 11 “Batch Processing”, physical PDF pp. 475–510.
- *Designing Data-Intensive Applications*, 2nd ed., Ch. 5 “Durable Execution and Workflows”, physical PDF pp. 211–212: task graph, vai trò orchestrator/executor và replay từ lịch sử RPC/state được lưu bền.
- *Designing Distributed Systems*, Ch. 10 “Work Queue Systems”, Ch. 11 “Event-Driven Batch Processing” và Ch. 12 “Coordinated Batch Processing”, physical PDF pp. 124–157.
- [Kubernetes Jobs](https://kubernetes.io/docs/concepts/workloads/controllers/job/) — retry, Indexed Job và khả năng cùng chương trình được khởi chạy lại.
- [Airflow Tasks](https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/tasks.html) — task dependency, task instance và retry; giao tiếp dữ liệu giữa task là một cơ chế riêng.
- Xem tiếp [timeout, retry, jitter và kết quả chưa rõ](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/).

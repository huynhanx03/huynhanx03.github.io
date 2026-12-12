---
title: "Capacity, latency và hàng đợi: vì sao request chậm làm hệ thống nghẽn"
category: "System Design"
tags: ["system-design", "capacity", "latency", "queueing", "concurrency", "little-law"]
description: "Tính capacity bằng đơn vị rõ ràng, hiểu request đang chờ ở đâu, dùng Little’s law đúng ranh giới và nhận ra lúc concurrency biến thành backlog."
updated: 2026-11-28
translationKey: "system-design/capacity-latency-and-queueing"
draft: false
---

Giả sử một API đặt vé nhận vài chục request mỗi giây. Khi payment dependency vốn phản hồi trong 200 ms bắt đầu mất 800 ms, số request đang giữ kết nối, bộ nhớ và quyền dùng connection pool tăng lên. Nếu hệ thống tiếp tục nhận request nhanh hơn mức có thể hoàn tất, chúng xếp hàng; người dùng thấy timeout, client retry, và tải còn tăng thêm.

Muốn hiểu nghẽn xảy ra ở đâu, ta cần nối các đại lượng bằng cùng một workload: request đến bao nhiêu mỗi giây, service hoàn tất được bao nhiêu, mỗi request giữ tài nguyên bao lâu và có bao nhiêu request cùng tồn tại. Bài này đi từ các đơn vị đó đến hàng đợi và Little’s law. Chương 2 của *Designing Data-Intensive Applications, 2nd Edition* giải thích throughput, response time, queueing, biến động latency và tail amplification; Little’s law được bổ sung từ bài báo gốc của John D. C. Little để tính số request đồng thời. Đây là quan hệ giữa các giá trị trung bình, không phải máy tính dự đoán p99.

## Theo request từ lúc đến đến lúc có kết quả

Một request không đi thẳng từ client vào CPU rồi trở ra. Trên đường xử lý, nó có thể phải chờ bộ cân bằng tải, worker, connection pool, database hoặc một service khác.

```text
request đến
    → admission / rate limit
    → hàng đợi chờ worker
    → xử lý trong service
    → chờ và gọi dependency
    → response về client
```

**Response time** là toàn bộ thời gian client chờ, kể cả mạng và thời gian xếp hàng. **Service time** là khoảng thời gian thành phần đang thực sự xử lý request. **Queueing delay** là thời gian chờ tài nguyên có thể dùng. Một request có thể chỉ tốn 20 ms CPU nhưng mất 700 ms vì chờ database connection; nhìn riêng CPU sẽ không giải thích được người dùng đã chờ gì.

**Latency** và **response time** đôi khi được dùng thay cho nhau. Trong cách phân biệt của DDIA, response time là toàn bộ thời gian client chờ; latency gọi chung các khoảng request chưa được xử lý tích cực, còn **network latency** là thời gian request và response đi qua mạng. Response time phía client bao gồm service time, queueing delay, network delay và các khoảng trễ khác. Vì một luồng request có thể gọi nhiều dependency tuần tự hoặc song song, tổng thời gian không phải lúc nào cũng bằng tổng số đo từng handler.

Các hàng đợi có thể nằm trong nhiều tầng: load balancer, server runtime, worker pool, connection pool hoặc chính dependency. Nếu chỉ đo handler sau khi worker bắt đầu chạy, ta có thể bỏ mất thời gian nằm ở những tầng trước đó. Cần đo từ client và đặt mốc phụ ở những ranh giới giúp tìm chỗ chờ.

## Đừng gọi mọi đại lượng là “tải”

| Đại lượng | Câu hỏi | Đơn vị thường dùng |
| --- | --- | --- |
| Offered arrival rate | Có bao nhiêu request được gửi tới ranh giới đang xét? | request/giây |
| Admitted arrival rate | Có bao nhiêu request được hệ thống chấp nhận xử lý? | request/giây |
| Throughput | Có bao nhiêu request hoặc byte được xử lý hoàn tất? | request/giây, byte/giây |
| Response time | Client chờ bao lâu từ request đến kết quả? | ms hoặc giây |
| Service time | Thành phần bận xử lý request bao lâu? | ms hoặc giây |
| Concurrency | Tại một thời điểm có bao nhiêu request còn ở trong ranh giới? | request đồng thời |

Khi hàng đợi ổn định và không loại bỏ request, offered rate, admitted rate và throughput dài hạn có thể gần nhau. Khi service quá tải, request bị từ chối, timeout hoặc backlog tăng, chúng không còn bằng nhau. Ta phải nói rõ mình đang đo rate nào và request nào thuộc hệ thống.

Throughput cũng không nói request nhanh hay chậm. Một service có thể hoàn tất 1.000 request mỗi giây nhưng vẫn để từng client chờ lâu nếu phần lớn thời gian request nằm trong queue. Ngược lại, service nhỏ có thể trả lời nhanh nhưng không nhận đủ tải tổng thể.

## Capacity là rate tối đa dưới một tiêu chuẩn chất lượng

Capacity không chỉ là “server chạy được bao nhiêu request trước khi crash”. Thực tế, ta thường quan tâm mức throughput có thể duy trì mà vẫn giữ response time, error rate và tài nguyên trong giới hạn đã đặt. Nếu tăng tải mà latency vượt SLO hoặc database connection cạn, capacity hữu ích đã bị chạm dù process chưa chết.

Với một thành phần xử lý mỗi request trong thời gian trung bình `S`, một worker lý tưởng có thể hoàn tất xấp xỉ `1/S` request mỗi giây. `m` worker tương tự cho giới hạn lý tưởng gần `m/S`, nếu mỗi request chỉ cần một worker, worker không làm việc khác và dependency không trở thành nút thắt.

Ví dụ, `S = 0,1 giây/request` tương ứng khoảng `10 request/giây` cho một worker. Tám worker có giới hạn lý tưởng gần `8 / 0,1 = 80 request/giây`. Đây là phép tính giới hạn để suy nghĩ, không phải benchmark. Context switch, service time biến động, database, mạng và phần xử lý dùng chung đều có thể kéo capacity thực tế xuống.

Với nhiều bước tuần tự, từng bước có capacity riêng; một dependency chậm có thể giới hạn cả request path. Với nhiều bước chạy song song, response của client có thể phụ thuộc vào bước chậm nhất, dù tổng thời gian CPU của các service không lớn. Vì vậy không cộng các con số capacity mà chưa biết request đi qua tài nguyên nào và có giữ chúng đồng thời hay không.

## Saturation biến phần chờ nhỏ thành latency lớn

Gọi `λ` là rate request được nhận vào boundary đang xét và cạnh tranh để dùng tài nguyên, `μ` là service capacity theo cùng đơn vị. Với một worker, utilization gần `ρ = λ/μ`. Nếu có `m` worker giống nhau, mỗi worker phục vụ trung bình `μ_worker`, thì capacity lý tưởng là `m × μ_worker` và utilization gần `ρ = λ/(m × μ_worker)`.

Nếu mỗi request chiếm một trong `m` worker trung bình `S` giây, có thể viết gần đúng `ρ = λS/m`. Ở đây `S` là thời gian slot bị chiếm, kể cả lúc worker bị block chờ I/O; nếu chờ xảy ra sau khi slot được nhả thì thuộc ranh giới khác và không tính vào `S`. Ví dụ, tám worker, `S = 0,1 giây` và tải `40 request/giây` cho `ρ ≈ 40 × 0,1 / 8 = 0,5`, tức khoảng một nửa capacity lý tưởng.

Giả sử mỗi request giữ một trong tám permit suốt cuộc gọi tới dependency. Nếu thời gian giữ permit tăng từ 100 ms lên 160 ms, capacity lý tưởng của các permit giảm từ khoảng 80 xuống 50 request/giây. Tải 40 request/giây khi đó dùng khoảng 80% giới hạn lý tưởng. Nếu thời gian giữ permit tiếp tục tăng đến 200 ms, capacity chỉ còn khoảng 40 request/giây: arrival rate đã chạm giới hạn. Một burst nhỏ hoặc một ít request chậm có thể làm queue bắt đầu lớn lên.

Khi `λ` vượt capacity ổn định, queue không tự biến mất bằng cách “tăng throughput một chút”. Nếu hệ thống cứ nhận request, backlog tăng; nếu queue có giới hạn, request mới phải bị từ chối hoặc chờ ngược lên upstream. Mức utilization gây latency xấu phụ thuộc phân bố arrival/service time, số worker, cách lập lịch và giới hạn tài nguyên. Không có một ngưỡng phần trăm duy nhất đúng cho mọi hệ thống.

## Concurrency là số việc đang ở giữa luồng

**Concurrency** đếm số request đang nằm trong phạm vi ta quan sát. Tùy ranh giới, nó có thể gồm request đang chờ hoặc chỉ gồm request đang giữ một worker, connection hay semaphore. Ví dụ “50 request đồng thời” vô nghĩa nếu không biết 50 request đang chờ trong queue, chạy ở ứng dụng hay giữ kết nối database.

Giới hạn concurrency bảo vệ tài nguyên có giới hạn. Worker pool giới hạn công việc ứng dụng đang chạy; connection pool giới hạn kết nối tới database; semaphore có thể giới hạn lời gọi tới payment provider. Các giới hạn này không nhất thiết phải bằng nhau: mỗi tầng có chi phí và capacity riêng.

Giới hạn quá cao có thể cho phép quá nhiều request cùng giữ memory, goroutine, socket hoặc database connection. Cạnh tranh tài nguyên làm service time dài hơn, nên nhiều concurrency hơn đôi khi lại làm throughput giảm. Giới hạn quá thấp có thể để tài nguyên hữu ích rảnh và tạo queue trước service dù dependency vẫn còn capacity.

Concurrency limit không xóa tải. Khi giới hạn bên trong đóng lại, request có thể chờ ở client, load balancer hoặc queue trước đó. Ta cần chọn nơi admission xảy ra và quyết định lúc đầy sẽ chờ trong bao lâu, trả lỗi nào, hay yêu cầu upstream giảm tốc.

## Little’s law nối throughput, thời gian và số request đang tồn tại

Little’s law viết gọn:

```text
L = λ × W
```

- `L`: số request trung bình đang ở trong hệ thống.
- `λ`: rate trung bình request đi vào ranh giới đó.
- `W`: thời gian trung bình một request ở trong chính ranh giới đó.

Đơn vị giúp kiểm tra phép tính: `(request/giây) × giây = request`. Nếu 30 request mỗi giây đi qua một dependency và trung bình mỗi request ở trong phạm vi đo 0,2 giây, thì có khoảng `30 × 0,2 = 6` request cùng tồn tại ở phạm vi đó.

Nếu thời gian trung bình tăng lên 0,8 giây mà vẫn có thể xử lý ổn định 30 request/giây, Little’s law cho biết cần khoảng `30 × 0,8 = 24` request đồng thời. Hệ thống phải giữ nhiều công việc đang mở hơn để duy trì cùng throughput. Chúng có thể giữ memory, permit hay connection; những tài nguyên này không miễn phí.

Little’s law nói về **trung bình**. Nó không dự đoán p95/p99, không cho biết mỗi request chờ bao lâu, không tính ra thời gian hàng đợi từ service-time average, và không tự cho biết service có đủ capacity không. Muốn dự đoán phân bố thời gian chờ, cần biết thêm cách request đến, phân bố thời gian xử lý, số worker, chính sách queue và các dependency.

## Ranh giới phép tính quan trọng hơn việc nhớ công thức

`L`, `λ` và `W` phải nói về cùng một đường đi và cùng một đơn vị request. Nếu `L` chỉ đếm request đang dùng worker, `W` phải là thời gian ở trong phần xử lý đó. Nếu muốn tính request đang đợi cộng request đang chạy, `W` phải tính từ lúc vào queue tới lúc rời hệ thống.

Ta cũng phải phân biệt **offered rate** với **throughput của request được chấp nhận**. Nếu client gửi 100 request/giây nhưng service chỉ nhận 60 và từ chối 40, không được nhân 100 với thời gian phản hồi của nhóm 60 rồi gọi kết quả là concurrency của toàn bộ tải. Ghi rõ request bị reject, bị drop, retry hoặc đang chờ ở ngoài ranh giới.

Bài báo gốc còn yêu cầu các giá trị trung bình hữu hạn, những quá trình ngẫu nhiên tương ứng dừng nghiêm ngặt, và quá trình arrival có tính *metrically transitive* (ergodic: quan sát đủ lâu có thể đại diện cho hành vi dài hạn của quá trình) với tốc độ trung bình khác 0. Đây là các điều kiện của phát biểu toán học; chúng không có nghĩa arrival phải tuân theo Poisson. Trong kỹ thuật, cách dùng an toàn là chọn một ranh giới rõ, quan sát workload đủ dài trong giai đoạn tương đối ổn định, và dùng các giá trị trung bình tương ứng. Giả định service time phân bố mũ cũng thuộc một số mô hình hàng đợi cụ thể, không phải Little’s law.

Trong lúc khởi động, tải tăng theo mùa, backlog đang tích lũy hoặc hệ thống liên tục reject request, một trung bình ngắn hạn có thể không mô tả được chế độ vận hành ổn định. Đặc biệt, nếu arrival lâu dài lớn hơn throughput có thể hoàn tất thì không có steady state với queue không giới hạn; `W` và `L` của backlog có thể tiếp tục tăng. Khi đó không dùng Little’s law để giả vờ rằng queue có một kích thước ổn định.

## Queueing model cần giả định về cách việc đến và được phục vụ

Hai hệ thống có cùng average throughput và average service time vẫn có thể có response time rất khác. Một hệ nhận request đều đặn khác hệ nhận burst lớn. Một hệ xử lý mọi request mất gần cùng thời gian khác hệ có nhiều request cực chậm. Số worker, thứ tự FIFO hay ưu tiên, queue capacity, timeout, retry và dependency cũng thay đổi phần chờ.

Muốn dùng mô hình hàng đợi để dự báo chính xác, cần nêu các giả định: arrival pattern, phân bố service time, số server/worker, cách xếp hàng, giới hạn queue và điều kiện ổn định. Ví dụ, công thức của một mô hình một server với arrivals ngẫu nhiên nhất định không thể đem áp vào một cụm nhiều worker, retry lẫn burst mà không kiểm tra giả định. Bài này dùng phép tính rate và Little’s law để kiểm tra units, không giả vờ suy ra p99 từ một average.

Queue có thể làm công việc hợp lệ chờ sau công việc chậm. Nếu worker xử lý theo thứ tự và một request bị block ở I/O, request sau dù có thể hoàn tất nhanh vẫn phải chờ worker đó. Đây là **head-of-line blocking**. Chia queue theo lớp công việc có thể giúp một loại request không chặn loại khác, nhưng thêm công việc về fairness, ưu tiên và bảo vệ tài nguyên. Cách đặt queue và thuật toán load balancing cũng quyết định request chờ ở đâu và worker nào bị dồn việc; phân phối lệch có thể làm một instance quá tải trong khi instance khác còn rảnh.

## Average không mô tả phần đuôi response time

Response time thay đổi do context switch, mất packet và retransmission, garbage collection, page fault, queueing, hoặc một request chậm giữ worker lâu. Sách còn nêu rung động cơ học trong rack server như một nguồn trễ ngẫu nhiên khó kiểm soát. Độ biến thiên của network delay còn được gọi là **jitter**. Phân bố mới cho thấy bao nhiêu request ở phần chậm. `p50` là trung vị; `p95`, `p99` và `p99.9` cho biết ngưỡng mà 95%, 99% và 99,9% request không vượt qua.

Sách định nghĩa arithmetic mean bằng tổng response time chia cho số request; nó hữu ích để ước lượng giới hạn throughput nhưng không cho biết người dùng “thường” chờ bao lâu. Nó nêu ví dụ Amazon dùng p99.9 cho một số dịch vụ nội bộ dù chỉ 1 trong 1.000 request chạm ngưỡng đó, vì những request chậm thường thuộc về khách hàng đã mua nhiều—nhóm khách hàng có giá trị cao. Tối ưu p99.99—1 trong 10.000—được xem là quá tốn kém so với lợi ích trong bối cảnh ấy. Đây là quyết định theo sản phẩm và chi phí, không phải quy tắc percentile cho mọi dịch vụ.

Nếu một request người dùng cần kết quả từ nhiều service gọi song song, nó phải đợi service chậm nhất. Vì vậy một tỷ lệ nhỏ call chậm có thể làm tỷ lệ request toàn trình bị chậm lớn hơn. Đây là tail-latency amplification. Đếm dependency trong đường request và đo từ client; đừng cộng hoặc lấy trung bình các p99 của từng service rồi coi đó là p99 của toàn hệ thống.

Để thấy phép nhân xác suất, giả sử một request cần 10 call độc lập và mỗi call có 1% khả năng chậm. Xác suất có ít nhất một call chậm là `1 - 0,99^10 ≈ 9,6%`, cao hơn nhiều so với 1% của từng dependency. Đây chỉ là ví dụ với giả định độc lập; dependency thật có thể cùng bị ảnh hưởng bởi một sự cố. Khi gộp latency nhiều instance, gộp histogram hoặc dữ liệu phân phối phù hợp rồi mới tính percentile; không lấy trung bình các p99.

Một cách hiển thị percentile liên tục là dùng **cửa sổ trượt**: chẳng hạn cứ mỗi phút tính p50, p95 và p99 từ request trong mười phút vừa qua. Cách đơn giản là giữ các số đo thô trong cửa sổ, sắp xếp rồi tính; nếu cách đó tốn CPU hoặc bộ nhớ, có thể dùng cấu trúc xấp xỉ. DDIA nêu HdrHistogram, t-digest, OpenHistogram và DDSketch làm ví dụ thư viện/cách ước lượng percentile. Khi gộp dữ liệu từ nhiều máy, cộng/gộp các bucket của histogram tương thích rồi mới tính percentile; không lấy trung bình percentile từng máy. Cấu trúc xấp xỉ giảm chi phí nhưng kết quả phụ thuộc cách nó lưu phân bố, nên không phải phép tính chính xác trên toàn bộ mẫu thô.

Average cũng hữu ích để tính gần đúng số request đang tồn tại hoặc so sánh lượng công việc; nó không bảo đảm trải nghiệm điển hình hay phần đuôi. SLO thường cần histogram đã gộp đúng cách cùng ranh giới client-visible. Các định nghĩa cơ bản và ví dụ SLO/SLA nằm trong bài [đặt yêu cầu cho backend](/vi/notes/system-design/backend-requirements-and-quality-attributes/).

## Kiểm soát queue thay vì để nó lớn vô hạn

Một queue không làm service nhanh hơn; nó đổi thời điểm xử lý và có thể hấp thụ burst ngắn. Nếu tốc độ đến vẫn cao hơn tốc độ hoàn tất, queue chỉ hoãn lúc phải xử lý quá tải. Queue vô hạn còn biến overload thành memory pressure, latency tăng và timeout dây chuyền.

Quá tải đôi khi tự duy trì bằng một vòng phản hồi: queue dài làm response time tăng, client timeout rồi gửi lại request; retry làm offered rate tăng đúng lúc service đang giảm khả năng hoàn tất. Queue dài thêm, timeout nhiều hơn, rồi retry lại tiếp tục tăng. DDIA gọi trường hợp hệ thống có thể vẫn mắc kẹt trong trạng thái quá tải ngay cả sau khi tải ban đầu giảm là **metastable failure**; đôi khi cần reset hệ thống mới thoát được. Vì vậy retry cần giới hạn, backoff tăng dần và jitter; circuit breaker hoặc token bucket có thể tạm dừng hay điều tiết request; server có thể chủ động load shedding hoặc gửi backpressure. Các cách này cắt bớt phản hồi và bảo vệ tài nguyên, chứ không tạo thêm capacity.

- **Bounded queue** giới hạn bộ nhớ và thời gian chờ; khi đầy cần reject, shed hoặc đẩy backpressure về upstream.
- **Concurrency limit** giới hạn số request đang chiếm tài nguyên/dependency. Chọn limit theo capacity đo được, không theo tổng số goroutine hoặc connection tối đa tùy tiện.
- **Rate limit/admission control** điều tiết số việc được nhận trong một khoảng thời gian; token bucket cho phép burst có giới hạn.
- **Load shedding** từ chối công việc ưu tiên thấp hoặc đến khi service sắp quá tải để giữ đường quan trọng còn hoạt động.
- **Backpressure** báo upstream giảm gửi hoặc chậm lại thay vì âm thầm tích lũy backlog.
- **Timeout/deadline** giới hạn thời gian phía client chờ; cancellation phải truyền tới dependency nếu muốn công việc phía sau dừng thật.
- **Retry có giới hạn, backoff tăng dần theo cấp số nhân và jitter ngẫu nhiên** tránh nhiều client gửi lại cùng lúc; thao tác có side effect cần identity/idempotency để retry không nhân đôi kết quả.

Circuit breaker có thể tạm ngừng gọi dependency vừa timeout hoặc lỗi liên tục. Nó không tăng capacity và cũng không tự chứng minh thao tác trước đó chưa hoàn tất. Khi queue đầy, trả kết quả có nghĩa và chỉ rõ việc đã bị từ chối hay được nhận để xử lý sau. Xem thêm [giao tiếp giữa dịch vụ](/vi/notes/network/api-communication/) về deadline, retry và kết quả chưa biết.

## Theo một dependency chậm qua các con số

Giả sử một API đặt chỗ nhận đều 30 request/giây. Mỗi request giữ một permit cho payment dependency trong suốt thời gian gọi. Thời gian trung bình giữ permit ban đầu là 200 ms; thời gian chờ trước khi lấy được permit không nằm trong khoảng đo này. Có tối đa 20 permit; tạm giả định payment không phải nút thắt khác và các request có lượng việc tương tự.

1. **Trước khi chậm:** nếu 30 request/s đều được nhận và hệ thống ổn định, `30 request/s × 0,2 s = 6 request` trung bình đang giữ permit. Phép tính này không đếm request đang chờ lấy permit. Giới hạn lý tưởng từ 20 permit và 0,2 giây là `20 / 0,2 = 100 request/s`; tải 30/s thấp hơn giới hạn đó.
2. **Dependency chậm lại:** thời gian trung bình tăng lên 800 ms. Muốn tiếp tục hoàn tất 30/s trong trạng thái ổn định, cần `30 × 0,8 = 24` request cùng tồn tại. Nhưng chỉ có 20 permit.
3. **Capacity bị chạm:** với giả định mỗi request giữ permit 0,8 giây, giới hạn lý tưởng là `20 / 0,8 = 25 request/s`. Nếu vẫn nhận 30/s, tối đa khoảng 25/s có thể hoàn tất; backlog tăng khoảng 5 request/s. Vì backlog đang tăng nên chưa có steady state để lấy `L=λW` dự báo kích thước queue.
4. **Queue có giới hạn:** nếu queue bắt đầu trống và cho phép tối đa 50 request chờ, backlog ròng 5/s sẽ làm đầy queue trong khoảng 10 giây nếu điều kiện giữ nguyên. Sau đó phải từ chối request, yêu cầu upstream chậm lại hoặc đổi cách xử lý; giữ queue mãi không làm payment nhanh hơn.

Đây là phép tính lý tưởng hóa, không phải benchmark. Nó giả định 30/s là tải được chấp nhận, mỗi request chiếm đúng một permit trong toàn bộ 800 ms, service time ổn định và không có nút thắt khác. Thời gian thực tế có phân bố; queue có thể tạo p99 xấu trước khi average chạm giới hạn.

## Đổi concurrency limit có thể đổi throughput lẫn timeout

Giữ dependency ở 800 ms. Nếu tăng limit từ 20 lên 28, giới hạn lý tưởng tăng từ 25 lên `28 / 0,8 = 35 request/s`. Tải 30/s có thể được xử lý ổn định theo phép tính đơn giản, nhưng cần khoảng 24 permit bận trung bình, tức chỉ còn khoảng trống nhỏ trước khi burst làm queue hình thành. Điều này chỉ đúng nếu tăng concurrency không làm dependency chậm thêm.

Nếu payment provider đang bão hòa và thời gian của nó tăng theo số call đồng thời, nâng limit có thể đẩy thêm tải xuống provider, tăng service time rồi làm giới hạn thực giảm. Ngược lại, hạ limit có thể giữ provider khỏi bị ngập nhưng throughput của API thấp hơn và request phải chờ hoặc bị reject sớm hơn.

Vì vậy, chọn concurrency limit bằng cách đo cả hai phía: throughput hoàn tất, thời gian chờ queue, service time của dependency, số request đang mở, error/timeout và tài nguyên. Thử tăng limit theo bước với tải đại diện; dừng khi throughput không tăng tương xứng nhưng latency, timeout hoặc contention bắt đầu xấu đi.

## Đo workload đủ tốt trước khi đổi capacity

Đo cùng lúc offered/admitted/completed rate, số request đang chạy, queue depth và queue age, thời gian chờ từng tầng, service time, client response-time distribution, timeout/error, retries, connection pool, CPU/memory và sức khỏe dependency. Rate trung bình cần đi cùng biểu đồ burst và phân bố theo endpoint hoặc nhóm khách hàng; tổng traffic có thể che một hot key.

*Designing Web APIs* nhóm các bottleneck thường gặp thành bốn họ tài nguyên. Disk I/O có thể lộ ra qua truy vấn database đắt hoặc truy cập đĩa cục bộ; network I/O thường đến từ lời gọi tới dịch vụ bên ngoài qua data center; CPU trở thành giới hạn khi code thực hiện nhiều phép tính tốn kém; memory trở thành giới hạn khi hệ thống thiếu RAM. Các nhãn này giúp thu hẹp hướng điều tra, nhưng tự chúng chưa chỉ ra nguyên nhân. Một endpoint chậm có thể đang chờ database thay vì dùng nhiều CPU, vì vậy hãy đo method nào vừa được gọi thường xuyên vừa phản hồi chậm trước khi chọn thứ cần tối ưu.

Chọn phép đo theo tài nguyên. Profile code để tìm hàm ngốn CPU hoặc memory; flame graph có thể cho thấy call path nào đang tiêu thụ tài nguyên. Profile ở môi trường phát triển hữu ích, nhưng traffic production có thể khác. Nếu lỗi khó tái hiện ngoài production, lấy mẫu có giới hạn trên một phần traffic thật có thể chỉ ra đường code đang chạy. Với disk I/O do database, xem database profiling và slow-query log thay vì mặc định handler ứng dụng là phần tốn thời gian. Sau đó đối chiếu các phát hiện với latency, tần suất gọi và các dependency của request.

Trong load test, dùng request mix, kích thước dữ liệu, cache state và pattern burst gần thực tế. Tăng tải theo nấc để thấy khi throughput bắt đầu chững mà queue và latency tăng; sau đó giữ tải đủ lâu để quan sát backlog có ổn định hay tiếp tục phình. Kiểm tra cả hành vi khi đầy: request bị trả lỗi nào, queue được giải phóng ra sao, client có retry đúng giới hạn không.

Không dùng load test để suy ra mọi traffic tương lai từ một peak giả định. Ghi giả định, ranh giới đo và điều kiện dừng rõ ràng. Khi thay đổi worker count, pool hoặc concurrency, so cùng workload và cùng tiêu chuẩn chất lượng; số request hoàn tất đơn lẻ không đủ nói hệ thống đã tốt hơn.

## Mở rộng tài nguyên sau khi xác định giới hạn

**Scale up** bổ sung CPU, RAM hoặc dung lượng đĩa cho máy hiện tại. **Scale out** bổ sung nhiều instance để phân phối công việc. Hai cách tăng tài nguyên giải quyết những giới hạn khác nhau: máy lớn hơn vẫn có trần và failure domain của một máy; thêm instance chỉ có ích khi request và trạng thái cần thiết có thể được phân phối, còn load balancer và các dependency phía sau vẫn phải chịu được tải.

*Building Microservices* gọi scale up là “go bigger”: CPU nhanh hơn và I/O tốt hơn có thể giúp giảm latency hoặc tăng throughput, nhưng máy lớn có thể đắt hơn nhiều máy nhỏ có tổng tài nguyên tương đương. Thêm core cũng không giúp phần mềm nếu workload không thể chạy song song để dùng chúng. Nhà cung cấp máy ảo có thể giúp đổi kích thước máy nhanh, nhưng một máy lớn vẫn là một failure domain; resize dễ không đồng nghĩa có khả năng chịu lỗi cao hơn.

Hình 6-2 trong *Designing Web APIs* minh họa một ứng dụng lớn theo các tầng: load balancer đưa request tới nhiều web server; các server dùng distributed data cache; phía sau là các database dùng chung, được minh họa bằng các cặp replica. Ở tầng database, sharding có thể phân chia các hàng của bảng giữa nhiều máy; replication có thể nhân bản dữ liệu và phân phối một phần tải. Đây là sơ đồ để nhìn ra các tầng có thể nghẽn, không phải cấu hình bảo đảm mọi tầng tự mở rộng. Thêm web server mà database, cache hoặc một dịch vụ bên ngoài đã đầy có thể chỉ chuyển bottleneck xuống phía sau. Cơ chế sharding và replication cùng các đánh đổi về dữ liệu được tách sang các bài [phân mảnh dữ liệu](/vi/notes/system-design/sharding-routing-hotspots-and-scatter-gather/) và [replication database](/vi/notes/database/replication-topologies-and-log-formats/).

## Tự kiểm tra

- API nhận 40 request/s, response time trung bình trong phạm vi đo là 0,25 giây. Nếu workload ổn định, có khoảng bao nhiêu request cùng tồn tại? `40 × 0,25 = 10`; cần nói rõ W có gồm thời gian queue hay không.
- Một hệ thống nhận lâu dài 80 request/s nhưng chỉ hoàn tất 60 request/s và queue không có giới hạn. Có steady state để áp dụng trung bình queue không? Không; backlog tăng khoảng 20 request/s.
- Worker pool tăng từ 20 lên 40 mà throughput không đổi nhưng p99 tăng. Cần kiểm tra dependency, queue và contention; thêm concurrency không chứng minh capacity đã tăng.
- Queue đầy và client timeout. Timeout có nghĩa payment chưa thực hiện không? Không; cần contract tra cứu kết quả hoặc idempotency.
- Một endpoint có p50 thấp nhưng p99 rất cao. Average throughput có đủ để kết luận trải nghiệm tốt không? Không; cần phân bố latency và đường dependency của request.

## Nguồn và phạm vi

- Sam Newman, *Building Microservices*, chương 11, PDF p.237: máy lớn hơn có thể tăng throughput hoặc giảm latency, nhưng hiệu quả phụ thuộc khả năng dùng tài nguyên, chi phí và failure domain của máy đơn.

- Arnaud Lauret, *Designing Web APIs*, chương 6 “Scaling APIs”, PDF vật lý pp.95–100 (trang in 81–86): xác định bottleneck bằng số đo, profiling code/database và load testing; phân biệt scale up với scale out; sơ đồ load balancer, web server, distributed cache và database dùng chung/replica. Các kỹ thuật chi tiết về index, cache và database sharding được route sang note chuyên biệt.

Đã đọc toàn bộ Chương 2, *Designing Data-Intensive Applications, 2nd Edition*, PDF pp.57–80; W127 tập trung vào “Describing Performance”, “Latency and Response Time”, “Average, Median, and Percentiles” và “Use of Response Time Metrics”, pp.61–66. Đã kiểm tra Figures 2-3 đến 2-6. Bài giữ riêng response time, service time, queueing, overload/retry storm, metastable failure, head-of-line blocking, percentile/tail amplification và cảnh báo không average percentiles.

Little’s law `L = λW` là phần bổ sung từ bài báo gốc của John D. C. Little năm 1961, không gán cho DDIA. Công thức được dùng như quan hệ trung bình trong một ranh giới nhất quán với các giá trị hữu hạn và workload ổn định; nó không dự đoán phân bố queue hoặc p99. Các định nghĩa và mục tiêu latency cơ bản được nối về [Yêu cầu và thuộc tính chất lượng của backend](/vi/notes/system-design/backend-requirements-and-quality-attributes/).

## Tài liệu đối chiếu

- *Designing Data-Intensive Applications, 2nd Edition*, Chương 2, “Defining Nonfunctional Requirements”, PDF pp.61–66; toàn chương pp.57–80.
- [John D. C. Little, “A Proof for the Queuing Formula: L = λW,” Operations Research 9(3), 383–387 (1961)](https://pubsonline.informs.org/doi/abs/10.1287/opre.9.3.383).
- Đọc tiếp: [Yêu cầu và thuộc tính chất lượng của backend](/vi/notes/system-design/backend-requirements-and-quality-attributes/), [Giao tiếp giữa dịch vụ: HTTP API, RPC và lỗi mạng](/vi/notes/network/api-communication/), [ACID: transaction bảo vệ dữ liệu đến đâu?](/vi/notes/database/acid/).

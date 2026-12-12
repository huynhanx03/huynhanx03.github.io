---
title: "NUMA: CPU, memory node và locality"
category: "Operating System"
tags: ["operating-system", "memory", "numa"]
description: "Theo dấu việc đặt page và chạy thread trên máy NUMA để hiểu locality, first-touch, memory policy và các giới hạn khi tối ưu."
sources:
  - title: "Linux kernel documentation: NUMA memory policy"
    url: "https://docs.kernel.org/admin-guide/mm/numa_memory_policy.html"
  - title: "Linux kernel documentation: Control Group v2 cpuset"
    url: "https://docs.kernel.org/admin-guide/cgroup-v2.html#cpuset"
  - title: "Linux man-pages: numactl(8)"
    url: "https://www.man7.org/linux/man-pages/man8/numactl.8.html"
  - title: "Linux man-pages: numastat(8)"
    url: "https://man7.org/linux/man-pages/man8/numastat.8.html"
updated: 2026-10-30
translationKey: "operating-system/numa-memory-locality"
---

Trên máy có một nhóm CPU và RAM thống nhất, mọi core truy cập cùng hệ thống bộ nhớ. Khi số CPU và dung lượng RAM tăng, nhà sản xuất có thể chia chúng thành nhiều miền: mỗi miền có CPU, bộ điều khiển nhớ và phần RAM gần nó. Máy vẫn có thể truy cập RAM ở miền khác, nhưng phải đi qua kết nối liên miền. Mô hình đó gọi là **NUMA** — truy cập bộ nhớ có thời gian không đồng đều.

NUMA node là một phần của topology bộ nhớ, không nhất thiết đồng nghĩa với một socket vật lý. Máy hiện đại có thể có nhiều node trong một socket, và máy ảo có thể trình bày topology ảo khác với host. Vì vậy, câu hỏi hữu ích không chỉ là “máy có bao nhiêu CPU?” mà là “thread đang chạy ở đâu, page đang nằm ở đâu, và dữ liệu được truy cập theo mẫu nào?”.

## Một lần truy cập local và remote

Giả sử CPU của thread nằm ở node 0. Một page trên node 0 được gọi là local với thread đó; page trên node 1 là remote. Cả hai địa chỉ đều có thể hợp lệ. Khác biệt là đường đi phần cứng: local access đi tới memory controller gần CPU hơn, còn remote access cần liên lạc qua interconnect. Remote access thường có latency cao hơn hoặc ít băng thông hơn, nhưng mức chênh phụ thuộc thiết kế máy và tải liên kết.

Kernel phân phối page vật lý, còn scheduler chọn CPU cho thread. Hai quyết định tác động lẫn nhau: nếu scheduler đưa thread sang node khác nhưng page vẫn nằm tại chỗ cũ, thread có thể tiếp tục chạy đúng nhưng truy cập remote. NUMA là vấn đề locality và hiệu năng, không phải một loại page fault hay một giới hạn quyền truy cập.

## Theo dấu first-touch bằng tám page

Dùng mô hình minh họa có hai node, mỗi page 4 KiB, hai worker và một mảng tám page anonymous. Giả sử Linux dùng local allocation mặc định, cả hai node đều được phép cấp phát, còn đủ RAM và không có policy khác ghi đè.

1. Worker A đang chạy trên node 0 và lần lượt ghi vào cả tám page. Vì anonymous page được cấp khi chạm tới, các page có thể được đặt gần node 0.
2. Sau đó A xử lý bốn page đầu trên node 0: các lần truy cập này local.
3. Worker B chạy trên node 1 và xử lý bốn page cuối. Dữ liệu vẫn ở node 0, nên bốn page của B là remote.

Nếu thay bước khởi tạo bằng hai worker cùng khởi tạo đúng phần chúng sẽ xử lý — A ghi page 0–3 trên node 0, B ghi page 4–7 trên node 1 — page có cơ hội được đặt gần worker sử dụng nó. Đây là trực giác của **first-touch**: vị trí của CPU gây ra lần cấp page đầu tiên có thể ảnh hưởng nơi page được đặt.

Đây không phải lời bảo đảm rằng mọi page luôn ở node đầu tiên chạm tới. Linux memory policy, node được phép dùng, memory pressure, page backing và các cơ chế cân bằng có thể làm kết quả khác đi. First-touch phù hợp khi worker có phân vùng dữ liệu ổn định; nó kém hữu ích nếu thread liên tục đổi node hoặc nhiều worker truy cập toàn bộ mảng.

## Các chính sách bộ nhớ đổi điều gì?

Linux cung cấp policy để nói page nên đến từ đâu. Mỗi policy là quy tắc cấp phát trong giới hạn node mà task được phép dùng; nó không tự ghim thread vào CPU.

| Policy | Kernel ưu tiên làm gì | Khi nào có thể hữu ích | Đánh đổi cần kiểm tra |
| --- | --- | --- | --- |
| Local/default | Thử node gần CPU đang thực hiện cấp phát; có thể fallback theo quy tắc hệ thống | Thread thường dùng dữ liệu do chính nó khởi tạo | Thread di chuyển có thể xa page đã cấp |
| Preferred | Ưu tiên một node, rồi có thể thử node khác nếu thiếu chỗ | Workload có node chính nhưng vẫn muốn fallback | Dữ liệu fallback có locality khác |
| Bind | Giới hạn cấp phát vào tập node được chỉ định | Cần cô lập tài nguyên hoặc kiểm soát placement chặt | Thiếu memory trong tập đó có thể khiến cấp phát thất bại/chịu áp lực |
| Interleave | Luân phiên page qua các node được chọn | Mảng lớn được nhiều CPU cùng đọc; muốn chia tải/băng thông | Mỗi CPU có thể đọc một phần page remote |

Interleave không có nghĩa “mọi truy cập đều local”; nó rải page để tránh dồn toàn bộ dữ liệu vào một node. Preferred không giống bind: preferred cho phép tìm nơi khác khi node ưu tiên không đáp ứng, còn bind giới hạn tập nơi được cấp. Tên policy giống nhau ở các tool hay hệ điều hành khác không đủ để suy ra implementation giống hệt.

## CPU affinity, memory policy và cpuset

Ba khái niệm này dễ bị gộp nhầm:

- **CPU affinity** giới hạn thread được phép chạy trên những CPU nào.
- **Memory policy** mô tả node nào nên hoặc được dùng khi cấp page.
- **cpuset** trong Linux cgroup giới hạn tập CPU và memory node mà nhóm task được phép dùng.

Nếu bind memory vào node 1 nhưng cpuset chỉ cho phép node 0, tập node thực sự khả dụng có thể làm policy bị giới hạn. Nếu chỉ pin CPU sang node 1 mà các page đã nằm node 0, thao tác pin không tự chuyển toàn bộ dữ liệu sang node 1. CPU placement và page placement cần được kiểm tra cùng nhau, đồng thời thay đổi policy cho process đang chạy không đồng nghĩa mọi page hiện có đã được chuyển đi.

## Đo trước khi ghim thread

Trên Linux, numactl --hardware hiển thị topology và numactl --show hiển thị policy của process hiện tại. numastat có thống kê theo node; numastat -p PID xem phân bố page của process. /proc/PID/numa_maps cung cấp thông tin mapping theo vùng. Các counter cho biết placement hoặc sự kiện cấp phát theo cách định nghĩa của công cụ; chúng không tự chứng minh workload bị chậm vì remote access.

Hãy đối chiếu placement với thời gian chạy, latency, băng thông và cách dữ liệu được chia cho thread. Một benchmark đơn luồng tuần tự có thể thích local placement, trong khi workload đọc song song một mảng lớn có thể dùng interleave để tận dụng nhiều memory controller. Pin quá chặt còn làm scheduler khó cân bằng tải, khiến CPU rảnh trong khi thread khác đang chờ, và có thể cản trở chính sách tiết kiệm điện.

Trong container, hãy xem cpuset effective CPUs và memory nodes thay vì giả định container thấy toàn bộ host. Trong VM, topology NUMA guest cũng có thể khác topology host; guest pinning không cho biết trực tiếp nơi page vật lý thật đang nằm.

## Tự kiểm tra

Có hai node, mỗi node có CPU và RAM riêng gần nó. Một thread trên node 0 khởi tạo tám page; sau đó thread trên node 1 chỉ đọc bốn page cuối. Theo giả định Linux local allocation và còn đủ RAM, vị trí dữ liệu có khả năng ra sao? Thay đổi nào có thể cải thiện locality nếu hai thread luôn xử lý hai nửa cố định?

**Lời giải:** Lần ghi đầu của thread node 0 có thể đặt cả tám page gần node 0. Thread node 1 vì thế đọc remote cả bốn page cuối. Cho mỗi thread khởi tạo phần dữ liệu mà chính nó sẽ xử lý có thể giúp page của hai nửa được cấp gần node tương ứng. Kết quả còn phụ thuộc policy, node được phép cấp phát và các cơ chế cân bằng; cần đo thực tế.

CPU affinity đã giới hạn thread vào node 1. Điều đó có tự chuyển page đang nằm node 0 sang node 1 không?

**Lời giải:** Không. Affinity điều khiển nơi thread được chạy, không phải lệnh di chuyển page. Cần quan sát placement và dùng policy/cơ chế migration phù hợp nếu thực sự cần thay đổi nó.

## Nguồn đối chiếu

OSTEP Chương 10 §§10.1–10.2 bàn về cache affinity: scheduler có thể giữ job gần CPU từng chạy để tận dụng locality. Phần đó tạo động cơ quan tâm đến vị trí thực thi, nhưng không mô tả chính sách đặt page NUMA của Linux. Các policy local, preferred, bind và interleave được đối chiếu với tài liệu kernel [NUMA Memory Policy](https://docs.kernel.org/admin-guide/mm/numa_memory_policy.html). Ranh giới giữa memory policy và tập tài nguyên được phép dùng dựa trên tài liệu [cgroup v2 cpuset](https://docs.kernel.org/admin-guide/cgroup-v2.html#cpuset). Cách đọc topology và số liệu Linux được kiểm tra trong [numactl(8)](https://www.man7.org/linux/man-pages/man8/numactl.8.html) và [numastat(8)](https://man7.org/linux/man-pages/man8/numastat.8.html). Chi phí local/remote phụ thuộc phần cứng và tải, nên bài không đưa ra một tỷ lệ latency cố định.

## Đọc tiếp

[False sharing](../cache-coherence-false-sharing/) là một vấn đề locality khác: hai core có thể làm cache line liên tục truyền qua lại dù mỗi core ghi biến riêng. NUMA xét vị trí page giữa các node; false sharing xét quyền sở hữu cache line giữa các core.

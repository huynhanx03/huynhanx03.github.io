---
title: "Cgroup v2: giới hạn CPU, memory và I/O cho service"
category: "Operating System"
tags: ["linux", "cgroups", "systemd", "resources"]
description: "Đọc accounting và áp chính sách CPU, memory, I/O, task theo hierarchy cgroup v2 và systemd."
updated: 2026-10-30
translationKey: "operating-system/linux-cgroups-cpu-memory-pids"
---

Cgroup tổ chức process thành hierarchy để kernel đo và phân phối tài nguyên. Namespace trả lời process nhìn thấy hệ thống nào; cgroup trả lời workload có thể dùng bao nhiêu tài nguyên và đang tiêu thụ bao nhiêu. Đây là hai cơ chế bổ sung nhau.

Bài này tập trung vào cgroup v2 và cách systemd quản lý service. Mỗi process nằm trong một cgroup của cây thống nhất; giới hạn ở parent ảnh hưởng các con và con không thể tự vượt giới hạn cha. Controller phải được kernel hỗ trợ, có trong `cgroup.controllers`, và được bật trong hierarchy.

### Đọc sơ đồ v1 và v2

Khác biệt trong hai sơ đồ không chỉ là cách vẽ. Ở cgroup v1, mỗi nhóm controller có thể có hierarchy riêng: process A có thể thuộc một cgroup CPU và một cgroup memory khác nhau. Ở cgroup v2, các controller dùng chung một hierarchy, nên process thuộc một cgroup duy nhất trong cây đó; cùng cgroup có thể được điều khiển bởi nhiều controller.

| Câu hỏi | cgroup v1 | cgroup v2 |
| --- | --- | --- |
| Cấu trúc | Nhiều hierarchy có thể tách theo controller | Một hierarchy thống nhất |
| Một process thuộc đâu? | Một cgroup trong từng hierarchy đang gắn với controller | Một cgroup trong cây thống nhất; mặc định các thread của process đi cùng nhau |
| Controller bật ở đâu? | Tùy hierarchy và cách mount từng controller | Parent phân phối controller xuống child qua `cgroup.subtree_control` |
| Dấu hiệu khi quan sát | Có thể có nhiều dòng/path controller trong `/proc/PID/cgroup` | Dòng unified thường có dạng `0::/duong/dan` |

Máy đang chuyển đổi có thể dùng đồng thời hierarchy v1 và v2 cho các controller khác nhau; một controller không đồng thời được gắn vào cả hai. Vì vậy, đừng kết luận phiên bản chỉ từ một file hay giả định mọi máy có cùng mount. Xem `/proc/PID/cgroup`, `findmnt -t cgroup,cgroup2` và cấu hình systemd để biết cây thực tế. Các giao diện cấu hình v1 và v2 không thể thay thế cho nhau chỉ bằng cách đổi tên file.

## Tìm cgroup của một service

Cgroup là cơ chế của kernel; systemd thường đứng ra tổ chức và quản lý cgroup cho service, scope, slice nhưng không phải điều kiện để cgroup tồn tại. Dùng `systemctl show ten.service -p ControlGroup` để lấy đường dẫn unit; `systemd-cgtop` so sánh mức dùng tài nguyên theo hierarchy. `/proc/PID/cgroup` cho biết process đang thuộc nhóm nào. `cgroup.procs` liệt kê PID, còn `cgroup.threads` liệt kê TID. Mặc định các thread của một process ở cùng cgroup; cgroup v2 có threaded subtree để phân phối một số controller theo thread khi workload thực sự cần. File controller dưới `/sys/fs/cgroup` giúp đọc trạng thái chi tiết, nhưng trên máy systemd hãy đặt policy bằng unit properties/drop-in hoặc cấu hình runtime được hỗ trợ, thay vì tự ghi file cgroup mà systemd đang quản lý.

Một cgroup con chỉ có thể dùng controller mà parent cung cấp. Vì vậy giới hạn hiệu lực có thể đến từ unit hiện tại hoặc slice cha; giá trị cấu hình tại một service không nhất thiết là mức resource thực sự được phép.

Linux cũng có giới hạn tài nguyên cấp process (`rlimit`). Cgroup hữu ích khi cần đo hoặc kiểm soát tổng tài nguyên của cả nhóm process, chẳng hạn một service cùng các process con của nó.

## CPU: chia phần tương đối hay đặt trần

| Cách | Cgroup v2 | Systemd | Ý nghĩa |
| --- | --- | --- | --- |
| Chia ưu tiên | `cpu.weight` | `CPUWeight=` | Phân chia CPU tương đối giữa sibling đang cạnh tranh; khi không có cạnh tranh, weight không phải reservation. |
| Đặt quota | `cpu.max` | `CPUQuota=` | Giới hạn tổng thời gian CPU theo chu kỳ; workload có thể bị throttle dù host còn CPU rảnh. |

`cpu.weight` là con số tương đối, không phải phần trăm CPU. Giả sử hai unit là sibling cùng slice, đều liên tục cần CPU và không bị quota, `cpuset` hay ancestor nào giới hạn: `weight=200` so với `weight=100` cho unit thứ nhất khoảng gấp đôi thời gian CPU khi chúng tranh nhau. Nếu unit thứ hai đang rảnh, unit thứ nhất có thể dùng thêm CPU; con số 200 không dành riêng hai core.

`cpu.max` biểu diễn một ngân sách CPU theo chu kỳ, cả hai số tính bằng microsecond. Ví dụ `200000 100000` cho phép cgroup tiêu thụ tối đa 200.000 microsecond CPU trong mỗi chu kỳ dài 100.000 microsecond thời gian thực. Tính trung bình, trần đó tương đương hai CPU bận liên tục; `CPUQuota=200%` của systemd đặt loại giới hạn này. Chu kỳ mặc định là 100 ms, có thể đổi bằng `CPUQuotaPeriodSec=`.

Hãy theo dõi điều gì xảy ra với bốn worker luôn sẵn sàng chạy trên ít nhất bốn CPU được phép: trong mô hình lý tưởng không có cạnh tranh, quota burst bằng 0 và tốc độ CPU bằng nhau, chúng dùng tổng cộng 200 ms CPU sau khoảng 50 ms thời gian thực (`4 × 50 ms`). Khi đã hết ngân sách của chu kỳ, kernel throttle workload cho tới khi ngân sách được cấp lại. Vì thế service có thể chạy nhanh một đoạn rồi khựng lại, dù máy còn CPU rảnh. Đây là phép tính để hiểu cơ chế; lịch chạy thật có thể lệch do số CPU hiệu lực, cạnh tranh, cách kernel phân phát runtime và cấu hình `cpu.max.burst`.

Quota không đồng nghĩa với việc workload chắc chắn dùng được hai CPU song song: một thread chỉ chạy trên tối đa một CPU tại một thời điểm; `AllowedCPUs=`/`cpuset` mới giới hạn các CPU nó có thể chạy trên, còn quota đặt trần tổng CPU time. Giới hạn ở slice cha cũng có thể siết thêm mức dùng của unit con. Xem cấu hình hiệu lực ở cả unit lẫn ancestor.

`cpu.stat` ghi CPU time tích lũy như `usage_usec`; khi controller hoạt động, các task thuộc fair scheduling class còn có `nr_periods`, `nr_throttled` và `throttled_usec` để quan sát quota của chính cgroup. Các số liệu này cộng dồn, nên lấy chênh lệch qua một khoảng. Nhóm thống kê throttle này không tính giới hạn kế thừa từ ancestor; nếu kernel có `cpu.stat.local`, trường `throttled_usec` của file đó phản ánh thời gian runqueue thật sự bị throttle, kể cả do ancestor. Đọc đồng thời giới hạn cha để tránh kết luận nhầm nguồn gây throttle ([Linux cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html), [systemd resource control](https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html)).

## Memory: bảo vệ workload, tạo pressure rồi mới chặn cứng

`memory.current` đo memory đang bị tính vào cgroup; `memory.stat` phân loại thành phần như anonymous memory, file cache và kernel memory; `memory.events` ghi sự kiện liên quan đến reclaim và OOM. Các file `memory.low`, `memory.min`, `memory.high` và `memory.max` làm những việc khác nhau: hai file đầu ưu tiên giữ lại phần memory đang dùng; hai file sau đặt ranh giới gây pressure hoặc giới hạn usage.

| Cgroup v2 | Systemd | Khi có memory pressure |
| --- | --- | --- |
| `memory.low` | `MemoryLow=` | Bảo vệ best-effort. Kernel ưu tiên reclaim từ workload không được bảo vệ trước; nếu vùng không bảo vệ không đủ, kernel vẫn có thể reclaim dưới `low`. |
| `memory.min` | `MemoryMin=` | Bảo vệ cứng trong effective boundary: kernel không reclaim phần nằm dưới ngưỡng này. Nếu không còn memory reclaimable ngoài vùng được bảo vệ, hệ thống có thể đi tới OOM. |
| `memory.high` | `MemoryHigh=` | Ngưỡng throttle: vượt ngưỡng khiến workload chịu direct reclaim và chậm lại. Vượt `high` tự nó không gọi OOM killer, và usage có thể tạm vượt ngưỡng. |
| `memory.max` | `MemoryMax=` | Giới hạn usage cuối cùng. Kernel reclaim trước; nếu không thể đưa usage xuống, OOM handling có thể kết thúc task trong cgroup. Usage vẫn có thể vượt giới hạn tạm thời trong một số tình huống. |

`low` và `min` là **mức bảo vệ khi reclaim**, không phải lượng RAM được cấp riêng hoặc một mức usage tối thiểu. Protection có tính phân cấp: giá trị ở slice cha giới hạn tổng bảo vệ mà các service con có thể nhận. Khi các giá trị con đòi hỏi nhiều hơn mức cha cho phép, kernel phân phối phần bảo vệ theo usage thực tế của các con đang nằm dưới ngưỡng; khai báo ở service không tự tạo thêm RAM. Systemd cũng yêu cầu phân bổ bảo vệ phù hợp ở các ancestor để policy có hiệu lực ([Linux cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html), [systemd resource control](https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html)).

Ví dụ, `services.slice` có `MemoryLow=6G`, còn `api.service` và `batch.service` mỗi unit đặt `MemoryLow=4G` và hiện dùng 4 GiB. Hai cấu hình con đòi bảo vệ tổng 8 GiB nhưng slice cha chỉ phân bổ 6 GiB. Trong mô hình đơn giản với hai con dùng ngang nhau, phần bảo vệ hiệu lực được chia xấp xỉ 3 GiB mỗi bên, chứ không phải mỗi service có 4 GiB RAM riêng. Khi pressure xuất hiện, kernel ưu tiên reclaim phần usage vượt effective low; nếu không còn phần ngoài low đủ để reclaim, low có thể bị vượt. Với `memory.min`, kernel cố giữ vùng được bảo vệ và OOM có thể xảy ra thay vì lấy phần đó đi. Không nên đặt tổng `MemoryMin=` cao hơn lượng memory thực sự có thể bảo vệ.

`memory.events` và `memory.events.local` đều là counter tích lũy, nên hãy lấy chênh lệch trước–sau sự cố. `memory.events` có tính phân cấp: nó tính cả event của cgroup con; `.local` chỉ tính event tại cgroup hiện tại. Vì vậy, nếu `high` tăng trong `memory.events` nhưng đứng yên trong `.local`, hãy xem các cgroup con trước khi quy lỗi cho process trực tiếp trong unit.

Các tên event cũng trả lời những câu hỏi khác nhau. `low` tăng khi kernel phải reclaim dù usage đang dưới ngưỡng bảo vệ, thường vì các mức bảo vệ bị overcommit. `high` đếm lần task bị throttle và chuyển sang direct reclaim sau khi vượt `memory.high`; event này có thể tăng bình thường nếu ngưỡng đang chủ động giữ usage. `max` đếm lần usage sắp vượt `memory.max`, chưa có nghĩa process đã bị kill. `oom` ghi nhận allocation đã chạm ranh giới và sắp thất bại; `oom_kill` đếm process thuộc cgroup bị bất kỳ OOM killer nào kết thúc. Đọc delta các event cùng `memory.pressure`, `memory.current`, `memory.stat` và giới hạn ở ancestor. Kernel ghi rõ `memory.high` gây reclaim/throttle nhưng tự nó không gọi OOM killer; `memory.max` mới là giới hạn cứng có thể dẫn tới OOM ([cgroup v2 memory controller](https://docs.kernel.org/admin-guide/cgroup-v2.html)).

**Trace chẩn đoán minh họa:** `api.service` đặt `memory.high=2 GiB`, `memory.max=3 GiB`. Trong 10 giây, `memory.current` dao động quanh 2.1 GiB; `memory.events.local` đổi từ `high=12, max=0, oom=0, oom_kill=0` thành `high=87, max=0, oom=0, oom_kill=0`; `memory.pressure` của service tăng, còn host có 6 GiB `MemAvailable` và PSI memory toàn máy thấp. Kết luận hợp lý là service chịu direct reclaim vì ngưỡng `high`, dù máy chưa cạn RAM; bằng chứng hiện tại không cho thấy đã chạm `max` hay xảy ra OOM. Số liệu được dựng để minh họa, không phải phép đo trên máy thật. Hãy xem `memory.stat` để biết anon/file/kernel memory nào tăng, kiểm tra giới hạn cha, rồi mới quyết định thay workload hay policy. Không tăng `memory.max` chỉ vì thấy `high` tăng: hai ngưỡng có mục đích khác nhau.

## I/O: accounting, chia ưu tiên và giới hạn theo thiết bị

`io.stat` ghi nhận hoạt động theo device; `io.weight` chia ưu tiên tương đối khi các cgroup cạnh tranh; `io.max` có thể giới hạn bytes/second hoặc IOPS theo device. Trong systemd, `IOAccounting=`, `IOWeight=`, `IOReadBandwidthMax=`, `IOWriteBandwidthMax=`, `IOReadIOPSMax=` và `IOWriteIOPSMax=` ánh xạ tới policy tương ứng trên hệ dùng unified hierarchy.

Weight chia tài nguyên tương đối, không phải băng thông cố định. Giới hạn tối đa có thể chặn workload dù thiết bị còn rảnh. Device mapping qua filesystem phức tạp, RAID hoặc volume manager có thể không đơn giản; xác minh device thật trước khi đặt policy.

## Giới hạn số task

`pids.current` đo task trong cgroup và `pids.max` đặt mức tối đa. Kernel tính task/thread, không chỉ số PID process mà ta nhìn thấy trong một bảng; process nhiều thread tiêu thụ nhiều task slot. Systemd cung cấp `TasksMax=`. Chạm ngưỡng có thể khiến tạo process/thread mới thất bại dù CPU và RAM còn.

## Đọc hierarchy và pressure

`cgroup.controllers` cho biết controller có thể bật ở một node; `cgroup.subtree_control` là giao diện kernel để cấu hình controller cho descendants. Khi systemd quản lý hierarchy, để systemd điều phối việc bật controller theo properties của unit. Các counter theo cgroup như `cpu.stat`, `memory.current`, `memory.events`, `io.stat` giải thích mức dùng; các file `cpu.pressure`, `memory.pressure`, `io.pressure` cho biết task đang stall ra sao.

Để tìm nguyên nhân service chậm:

1. Lấy ControlGroup của unit và xem giới hạn tại unit cùng slice cha.
2. So `cpu.stat`, memory counters, `io.stat` và PSI cấp cgroup với host-level metrics.
3. Xem service bị quota throttle, memory reclaim/OOM hay I/O cap.
4. Thay đổi một property ở service mẫu, đo lại latency/throughput, rồi mới áp dụng rộng.

Không đặt quota thấp hơn nhu cầu cơ bản của startup/shutdown hoặc workload burst nếu muốn service phản hồi ổn định. Giới hạn có thể bảo vệ host khỏi một workload nhưng cũng có thể biến tài nguyên host còn dư thành latency cho chính workload đó.

## Tự kiểm tra

**CPUWeight=100 bảo đảm unit nhận 100% CPU?** Không. Đây là weight tương đối giữa các sibling đang cạnh tranh.

**`cpu.max = 200000 100000` có nghĩa service được gắn cố định với hai core không?** Không. Đó là ngân sách tương đương tối đa hai CPU dùng liên tục theo trung bình. Bốn worker chạy song song trên bốn CPU có thể dùng hết ngân sách sau khoảng 50 ms trong mô hình lý tưởng, rồi bị throttle phần còn lại của chu kỳ; `AllowedCPUs=` mới giới hạn tập CPU có thể chạy.

**Host còn RAM nhưng service bị OOM; có mâu thuẫn không?** Không. Unit có thể chạm `MemoryMax` thấp hơn bộ nhớ còn lại trên host.

**Hai service đều đặt `MemoryLow=4G`, dùng ngang nhau, nhưng slice cha chỉ có `MemoryLow=6G`. Mỗi service được bảo vệ đủ 4 GiB không?** Không. Bảo vệ con bị giới hạn bởi phân bổ của ancestor; trong mô hình đối xứng, effective protection chia xấp xỉ 3 GiB mỗi bên. Đây cũng không phải RAM được reserve.

**`memory.low` và `memory.min` có cùng kết quả khi không còn vùng nào khác để reclaim không?** Không. `low` là best-effort nên vẫn có thể bị reclaim; `min` bảo vệ cứng trong effective boundary, nên thiếu memory ngoài vùng đó có thể dẫn tới OOM.

**`pids.max` chỉ đếm process, không đếm thread?** Không. Controller tính task; nhiều thread trong một process cũng dùng slot.

**Trong mô hình cgroup v1 ở sơ đồ, một process có thể nằm trong cgroup CPU A và memory B cùng lúc không?** Có, vì controller có thể dùng các hierarchy riêng. Trong cây thống nhất v2, process có một vị trí cgroup; CPU và memory policy được đặt trong cây đó.

## Đọc tiếp

[Giám sát tài nguyên Linux: CPU, memory và I/O](../linux-resource-monitoring-cgroups/) giải thích các phép đo ở host và cách nối chúng với cgroup.

## Tài liệu tham khảo

- [Linux cgroup v2 documentation](https://docs.kernel.org/admin-guide/cgroup-v2.html)
- [Linux Pressure Stall Information](https://docs.kernel.org/accounting/psi.html)
- [systemd resource control](https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html)
- [`systemd-cgtop(1)`](https://www.freedesktop.org/software/systemd/man/latest/systemd-cgtop.html)

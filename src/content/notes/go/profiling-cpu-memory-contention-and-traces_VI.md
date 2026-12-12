---
title: "Profiling CPU, memory, contention và trace"
category: "Go"
tags: ["golang", "profiling", "pprof", "performance", "memory", "concurrency"]
description: "Bắt đầu từ triệu chứng, chọn đúng phép đo, đọc CPU/heap/block/mutex profile và execution trace, rồi xác minh tối ưu trên workload đại diện."
updated: 2026-11-27
translationKey: "go/profiling-cpu-memory-contention-and-traces"
---

Một endpoint trả danh mục sản phẩm chậm hơn sau khi lượng truy cập tăng. Nhìn vào code, ta thấy có vòng lặp, map, JSON và một mutex. Mỗi thứ đều có vẻ đáng nghi, nhưng sửa thứ dễ nhìn thấy nhất chưa chắc sửa đúng nguyên nhân. Nếu request chậm vì goroutine chờ khóa, tối ưu vòng lặp tính toán có thể không làm độ trễ giảm.

Profiling là cách biến cảm giác thành bằng chứng. Ta bắt đầu từ câu hỏi cần trả lời, chọn phép đo phù hợp, đọc kết quả theo đúng ý nghĩa của nó, rồi thay đổi một điều và đo lại. Con số trong profile không phải phán quyết cuối cùng: nó mô tả một lần chạy, một workload, một bản build và một môi trường cụ thể.

Bài [benchmark và phép đo công việc thực](/vi/notes/go/benchmarking-and-measuring-real-work/) giải thích cách thiết kế benchmark có ranh giới rõ. Bài này nối benchmark với pprof, runtime trace, bộ nhớ, contention và tối ưu dựa trên profile.

## 1. Viết câu hỏi trước khi mở profiler

“Ứng dụng chậm” chưa chỉ ra thứ cần đo. Hãy gọi tên triệu chứng, đối tượng và điều kiện:

- Request nào chậm: endpoint nào, p50/p95/p99 ra sao?
- Chậm dưới tải nào: bao nhiêu request mỗi giây, bao nhiêu request đồng thời?
- Có giới hạn CPU hoặc memory nào đang áp dụng?
- Độ trễ nằm trong ứng dụng, database, mạng hay hàng đợi?
- Ta muốn giảm thời gian xử lý, lượng bộ nhớ đang giữ, allocation mỗi request hay thời gian chờ khóa?

Một CPU profile trả lời “CPU đã chạy code nào trong thời gian lấy mẫu?”. Nó không tự trả lời “vì sao request chờ 400 ms”. Heap profile cho biết allocation đến từ đâu theo cách lấy mẫu; nó không tự giải thích ai còn giữ object sống. Trace cho thấy các goroutine được lập lịch, chờ hoặc chạy qua thời gian; nó không thay cho profile tìm hàm nóng.

## 2. Mỗi công cụ quan sát một lát khác nhau

| Bằng chứng | Câu hỏi phù hợp | Câu hỏi nó không tự trả lời |
| --- | --- | --- |
| Metric độ trễ, throughput, lỗi | Triệu chứng xuất hiện lúc nào và ảnh hưởng bao nhiêu request? | Dòng code nào tiêu tốn CPU? |
| CPU profile | Những stack nào dùng CPU trong khoảng lấy mẫu? | Goroutine đã chờ I/O hoặc mutex bao lâu? |
| Heap/alloc profile | Những stack nào cấp phát hoặc giữ phần lớn bộ nhớ được lấy mẫu? | Ai đang giữ reference và vì sao object vẫn reachable? |
| Block profile | Goroutine bị chặn ở primitive đồng bộ nào và tích lũy bao lâu? | Critical section nào tạo ra contention mutex? |
| Mutex profile | Những critical section nào gây thời gian chờ lock? | Request cụ thể nào đang chờ trong trải nghiệm người dùng? |
| Execution trace | Goroutine, scheduler, syscall và GC diễn ra theo thời gian thế nào? | Hàm nào là hotspot về CPU hoặc allocation? |
| Distributed trace | Một request đi qua các service và dependency nào? | Runtime trong một process đã lập lịch goroutine ra sao? |

**Execution trace** trong bài này là trace sự kiện của runtime Go. Nó khác trace phân tán ở bài [log, trace và metric trong Go](/vi/notes/go/logging-tracing-metrics-in-go/). Có thể dùng cả hai: distributed trace tìm service hoặc dependency làm request chậm; runtime trace soi sâu lịch chạy goroutine bên trong một process.

## 3. Chọn workload giống công việc cần cải thiện

Profiler chỉ nhìn thấy code được chạy. Nếu benchmark chỉ giải mã một payload nhỏ trong bộ nhớ nhưng sự cố xảy ra khi 80 request cùng đọc danh mục lớn, hai phép đo đang hỏi hai câu khác nhau.

Trước khi lấy profile, hãy cố định các điều kiện quan trọng:

1. **Đường đi của request:** cùng endpoint, dữ liệu, authorization và dependency như triệu chứng cần điều tra.
2. **Mức tải:** gần throughput và concurrency thực tế; một goroutine gọi tuần tự có thể không tạo contention.
3. **Kích thước dữ liệu:** bao gồm phân phối phổ biến và trường hợp lớn, không chỉ một mẫu vừa đủ nóng cache.
4. **Môi trường:** ghi phiên bản Go, hệ điều hành, kiến trúc CPU, cờ build, CPU quota, `GOMAXPROCS`, memory limit và cấu hình GC.
5. **Trạng thái hệ thống:** phân biệt khởi động nguội với steady state; ghi rõ cache đã được làm nóng hay chưa.
6. **Dependency:** giữ database, network hoặc fake boundary nhất quán. Nếu fake loại bỏ phần đang nghi, benchmark không đại diện cho đường chạy đầy đủ.

Nếu không thể dùng production, tạo benchmark hoặc staging workload gần production nhất. Không cần mô phỏng mọi thứ; cần nói rõ điều gì giống và điều gì khác.

## 4. Baseline giúp ta biết thay đổi có thật sự tốt hơn không

Trước khi sửa, lưu cùng lúc kết quả cần bảo vệ: p95/p99, throughput, lỗi, CPU, allocation rate, live heap, GC CPU và số worker đang chờ. Ghi lại binary, phiên bản Go, thiết lập tải và cấu hình triển khai. Nếu chỉ lưu “sau tối ưu nhanh hơn”, ta không biết môi trường trước và sau có còn so sánh được không.

Benchmark nhỏ nên chạy nhiều mẫu trong điều kiện tương tự. Tải nền, thứ tự chạy, tần số CPU và cache nóng/lạnh có thể làm một ứng viên trông nhanh hơn trong một lần. Với phép đo benchmark, dùng công cụ so sánh kết quả như `benchstat`; với service, lặp lại cùng kịch bản tải và so phân phối độ trễ, không chỉ một request tốt nhất.

Đừng gộp những điều chỉnh khác nhau vào một lần thử. Nếu vừa đổi thuật toán, layout, số worker và GC setting, kết quả tốt không cho biết thay đổi nào giúp hoặc làm xấu hệ thống. Đổi một giả thuyết mỗi lần để giữ quan hệ nhân quả rõ hơn.

## 5. Đọc pprof như dữ liệu lấy mẫu, không như nhật ký đầy đủ

`go tool pprof` có thể hiển thị `top`, đồ thị call graph, flame graph và danh sách dòng code. Hai cột thường gây nhầm là:

- **flat:** chi phí quy cho chính hàm đó, không cộng các hàm nó gọi.
- **cum:** tổng chi phí trên đường gọi từ hàm đó, gồm các hàm con được tính trong profile.

Một hàm có `cum` cao nhưng `flat` thấp có thể là nút gọi tới nhiều công việc đắt tiền. Một hàm có `flat` cao thường tiêu tốn chi phí ngay bên trong nó. Hãy lần cả đường gọi; đừng tối ưu một wrapper chỉ vì tên nó xuất hiện gần đầu danh sách.

Profile là dữ liệu lấy mẫu hoặc tổng hợp theo loại profile, không phải ghi lại mọi instruction hay từng lần allocation. Hàm không hiện lên chưa chắc không chạy; có thể nó chiếm quá ít mẫu, bị compiler inline vào nơi khác, hoặc nằm ngoài khoảng thu. Hãy kết hợp profile với metric và trace thay vì diễn giải một biểu đồ như bằng chứng tuyệt đối.

Call graph cho ta biết chi phí đi qua những nhánh gọi nào; flame graph giúp phóng to một nhánh để lần từ caller tới callee. Giá trị trên hình vẫn là mẫu hoặc chi phí đã cộng dồn trong cửa sổ thu, không phải thời gian trễ của một request. Trong ví dụ của sách, call graph cho thấy trong 30 giây `decode` dùng 0,06 giây CPU, gồm 0,02 giây ở `RecordBatch.decode` và 0,01 giây ở `makemap`. Ta có thể đi sâu tới từng dòng bằng `weblist`, nhưng cần đọc cả workload và phạm vi mẫu trước khi kết luận.

## 6. CPU profile tìm công việc đang dùng chu kỳ CPU

CPU profile hữu ích khi CPU đang bận và ta muốn biết stack nào dùng phần thời gian đó. Nó lấy mẫu các stack đang thực thi; goroutine ngủ, chờ network hoặc chờ mutex thường không tích lũy CPU trong lúc chờ.

Vì vậy, request chậm kèm CPU profile thấp không mâu thuẫn. Process có thể đang chờ database, socket, mutex, channel, scheduler hoặc quota CPU. Khi CPU cao, profile có thể chỉ ra JSON encode, regex, hashing, GC worker, một vòng lặp hoặc thao tác sync. Đọc nguyên nhân trước khi đổi code: chi phí nằm trong hàm đó, hay do hàm gọi nó quá nhiều lần?

`go test` có thể lưu profile cho benchmark. Các lệnh sau minh họa cách lấy dữ liệu và đọc hai góc nhìn bộ nhớ; thay package và tên benchmark bằng mục tiêu thật:

~~~sh
go test -run '^$' -bench '^BenchmarkList$' -benchmem \
  -cpuprofile cpu.prof -memprofile mem.prof ./internal/catalog

go tool pprof cpu.prof
go tool pprof -sample_index=alloc_space mem.prof
go tool pprof -sample_index=inuse_space mem.prof
~~~

Lệnh chỉ minh họa quy trình, chưa được chạy cho bài này. Nếu benchmark không chạy vì tên không khớp, file profile sẽ không trả lời câu hỏi ta định hỏi. Đọc lệnh, workload và phạm vi profile cùng nhau.

## 7. Allocation khác với bộ nhớ đang được giữ

Với profile heap, hai câu hỏi thường cần hai cách nhìn:

- **`alloc_space` / `alloc_objects`:** tổng byte hoặc số object đã được cấp phát kể từ lúc chương trình bắt đầu, kể cả object đã được thu hồi. Đây là góc nhìn hữu ích khi nghi allocation churn làm tăng áp lực allocator hoặc GC.
- **`inuse_space` / `inuse_objects`:** lượng byte hoặc số object còn sống trong mẫu heap được chụp. Đây là góc nhìn hữu ích khi nghi cache, slice hoặc reference giữ object lâu hơn dự kiến.

Một endpoint có thể cấp phát nhiều object ngắn hạn nhưng kết thúc với live heap nhỏ. Ngược lại, một cache khởi tạo một lần có thể giữ live heap lớn dù allocation rate hiện tại thấp. Hai tình huống cần cách sửa khác nhau: giảm churn không nhất thiết giải phóng cache; eviction cache không nhất thiết làm request bớt cấp phát.

Heap profile được lấy mẫu, nên nó không phải danh sách đầy đủ mọi object. Xem các giá trị như bằng chứng để tìm hotspot; xác nhận bằng nhiều lần chụp dưới cùng workload và metric runtime. Bài [garbage collection](/vi/notes/go/garbage_collection/) đi sâu vào reachability, heap, GC pacing và khác biệt giữa heap runtime với RSS.

### So sánh hai ảnh chụp heap để tìm phần bộ nhớ còn tăng

Heap profile chuẩn phản ánh trạng thái tại lần garbage collection hoàn tất gần nhất. Vì vậy, allocation mới hơn lần GC ấy có thể chưa xuất hiện; profile ưu tiên mô tả object đang sống thay vì trộn cả rác chưa thu hồi vào snapshot. `heap` mặc định hiển thị `inuse_space`, còn profile `allocs` mặc định hiển thị `alloc_space`.

Runtime hiện đặt `runtime.MemProfileRate` mặc định là 512 KiB: bộ lấy mẫu nhắm trung bình một mẫu allocation cho mỗi lượng byte đó, không cam kết mẫu đúng ở ranh giới từng object. Đặt rate bằng `1` thu mọi allocation nhưng làm profiling tốn kém hơn; nếu thay đổi rate, nên đặt một lần sớm trong vòng đời chương trình vì công cụ giả định rate không đổi.

Để tìm object được giữ lại, chụp hai profile ở những thời điểm có workload và trạng thái hệ thống tương đương, cách nhau đủ lâu để xu hướng có thể lộ ra. Có thể dùng `?gc=1` để yêu cầu GC trước khi lấy heap snapshot, rồi trừ snapshot cũ khỏi snapshot mới:

~~~sh
curl -o heap-before.pb.gz 'http://localhost:6060/debug/pprof/heap?gc=1'
# Chạy tiếp workload tương đương, rồi chụp lần nữa.
curl -o heap-after.pb.gz 'http://localhost:6060/debug/pprof/heap?gc=1'
go tool pprof -diff_base=heap-before.pb.gz heap-after.pb.gz
~~~

GC cưỡng bức làm thay đổi trạng thái runtime và tốn công thu gom; dùng nó để so các snapshot có điều kiện nhất quán, không biến nó thành cách xử lý leak trong service. `alloc_space` tăng mạnh nhưng `inuse_space` tương đối ổn định thường gợi ý allocation churn. Cả hai cùng tăng có thể gợi ý object đang được giữ lại, nhưng chưa đủ chứng minh có leak: workload hoặc cache đang tăng cũng có thể là lý do. Kết hợp chênh lệch profile với số liệu heap, GC và quyền sở hữu reference.

## 8. Block profile và mutex profile nhìn contention từ hai phía

**Block profile** ghi lại nơi goroutine chờ primitive đồng bộ như mutex, channel, `WaitGroup` hoặc timer. Nó cần được bật bằng `runtime.SetBlockProfileRate`; nếu chưa bật, profile rỗng không có nghĩa chương trình không block.

**Mutex profile** tập trung vào thời gian chờ do mutex contention. Stack được báo cáo gắn với critical section gây ra thời gian chờ; trong trường hợp thường gặp, vị trí nổi bật là `Unlock` của goroutine đang giữ lock, không phải vị trí `Lock` của từng goroutine bị chặn. Đọc nó như “điều tra critical section nào khiến nhiều waiter phải xếp hàng”, không phải “dòng này tiêu thụ CPU”.

Khi cần xác định waiter đang làm gì và lock holder bị scheduler ngắt ra sao, xem execution trace cùng profile. Hãy đọc thêm bài [goroutine và concurrency](/vi/notes/go/goroutines/): race condition, lock contention và false sharing là ba vấn đề khác nhau. Block và mutex profiling có chi phí; bật có chủ đích và đo từng loại riêng khi cần kết quả chính xác.

### Goroutine profile là ảnh chụp các stack đang tồn tại

Goroutine profile cho stack của mọi goroutine tại thời điểm chụp. Nó hữu ích khi số goroutine tăng dần hoặc nhiều goroutine cùng mắc ở một điểm chờ: nhóm stack lặp lại giúp ta đặt câu hỏi về vòng đời và đường thoát của chúng. Một con số goroutine cao tại một thời điểm chưa đủ kết luận có leak; hãy so số lượng và stack qua nhiều lần chụp dưới workload tương tự. `/debug/pprof/goroutine?debug=2` trả về stack dump dạng văn bản để đọc trạng thái từng goroutine; đó là ảnh trạng thái, khác profile tích lũy thời gian block.

Từ Go 1.27, `goroutineleak` là profile riêng để tìm một lớp leak phổ biến: goroutine bị chặn trên channel hoặc primitive của `sync` mà không còn đường nào có thể đánh thức nó. Khi đăng ký `net/http/pprof`, có thể tải profile này ở `/debug/pprof/goroutineleak`. Runtime dựa vào reachability khi GC phân tích; profile này không thể phát hiện mọi kiểu leak, nhất là khi primitive vẫn reachable từ biến global hoặc goroutine còn chạy, hay khi goroutine chờ ngoài nhóm primitive được hỗ trợ. Vì vậy, không có kết quả trong profile không chứng minh chương trình không rò goroutine. Đây là API theo phiên bản; kiểm tra toolchain mục tiêu trước khi dùng.

Block và mutex profile mặc định chưa được bật. `runtime.SetBlockProfileRate(rate)` đặt tần suất lấy mẫu theo thời gian bị chặn: runtime nhắm trung bình một sự kiện cho mỗi `rate` nanosecond chờ; `rate = 1` ghi mọi sự kiện và có overhead cao hơn. `runtime.SetMutexProfileFraction(rate)` lấy trung bình một trên `rate` sự kiện tranh chấp; `rate = 0` tắt. Hãy bật trước workload cần điều tra, ghi rõ rate, và nhớ rằng giá trị profile là thời gian chờ tích lũy theo các mẫu. Khi xem block profile, vị trí là nơi goroutine bị chặn; với mutex profile, vị trí thường nằm cuối critical section của lock holder, chẳng hạn `Unlock`.

Sách cũng liệt kê network và filesystem wait như nơi có thể làm goroutine dừng lại. Tuy nhiên, tài liệu Go hiện hành định nghĩa block profile quanh primitive đồng bộ như mutex, channel, `WaitGroup`, `Cond` và timer. Đừng mặc định mọi chờ I/O đều nằm trong block profile; dùng goroutine dump hoặc execution trace để soi syscall, network và lịch chạy.

Sách nhận xét profile `threadcreate` bị hỏng từ năm 2013 và dẫn một issue cũ. Tài liệu `runtime/pprof` hiện hành vẫn liệt kê profile này như stack dẫn tới tạo OS thread. Vì vậy, không nên áp nhận xét lịch sử đó thành quy tắc cho mọi Go hiện nay; nếu nghi số OS thread tăng, hãy kiểm tra đúng phiên bản, nền tảng và profile thực tế. Số goroutine không đồng nghĩa số OS thread: scheduler có thể chạy nhiều goroutine trên ít thread hơn.

## 9. Execution trace giải thích thời gian và lịch chạy

Trace runtime ghi lại sự kiện như goroutine được tạo, chạy, block, được đánh thức, syscall, GC và hoạt động của processor ảo. Trong giao diện `go tool trace`, ta có thể thấy một worker không chạy vì thiếu CPU, bị network syscall giữ lại, bị GC cạnh tranh, hay nhiều goroutine lần lượt chờ cùng tài nguyên.

Dùng trace khi metric báo request chậm nhưng CPU profile chưa chỉ ra hotspot, hoặc khi cần hiểu vì sao công việc song song biến thành gần tuần tự. Trace không phải công cụ tốt nhất để tìm hàm nóng về CPU hoặc allocation; hãy bắt đầu bằng profile cho câu hỏi đó. Runtime trace cũng không tự tạo span theo từng hàm. Có thể gắn task và region có tên hữu hạn để đánh dấu một operation cần soi; tránh tạo nhãn riêng cho mọi request nếu điều đó làm trace khó đọc.

Trong timeline, mỗi processor ảo có làn thực thi riêng; các khoảng chạy, syscall, GC và thời gian chờ cho thấy CPU được dùng vào việc nào. Một dải ngắn vụn liên tục có thể báo rằng công việc bị chia quá nhỏ, nhưng cần xem các goroutine và workload liên quan trước khi kết luận. Trong hình 12.39, sách minh họa một pha stop-the-world khoảng 40 ms trên bốn CPU; ở bản merge sort đầu tiên, các dải nhỏ cho thấy nhiều lần chạy ngắn và tác giả ước tính gần một nửa khoảng CPU đang xét không chạy code ứng dụng mà dành cho runtime tạo/lập lịch goroutine. Bản thứ hai giảm rõ khoảng trống và nhanh hơn khoảng một bậc độ lớn trong benchmark của họ. Đây là cách diễn giải trace và kết quả trên workload của tác giả, không phải mức overhead cố định của Go hay bằng chứng rằng mọi goroutine nhỏ đều xấu.

Khi cần đo một operation qua nhiều goroutine, tạo **task**; task đi cùng `context.Context` và chỉ hoàn tất khi gọi `End`. Một **region** đánh dấu một đoạn đồng bộ trong một goroutine, có thể lồng nhau. Tên task/region dùng để nhóm một số loại công việc hữu hạn; trace có thể tính phân phối thời lượng của mỗi loại task. Không dùng ID từng request làm loại task mới. Ví dụ dưới đây chỉ đánh dấu các pha của một request; nếu công việc được chuyển sang goroutine khác, truyền context và chỉ kết thúc task sau khi các goroutine con hoàn tất:

Hình 12.43 trong sách minh họa bảng phân phối thời lượng của hai loại task (`fibonacci` và `store`). Đây là thời gian của operation đã được đánh dấu, được nhóm theo task type; nó khác CPU profile vốn lấy mẫu stack theo hàm để tìm nơi tiêu tốn CPU.

~~~go
ctx, task := trace.NewTask(ctx, "catalog-request")
defer task.End()

trace.WithRegion(ctx, "load-items", func() {
	items = loadItems(ctx)
})
~~~

CPU profile gom mẫu theo stack và có thể bỏ sót công việc ngắn; region tự instrument cho biết ranh giới thời gian đã chọn, nhưng không tự nói vì sao goroutine phải chờ. Dùng profile để tìm nơi tiêu thụ CPU/allocation, rồi dùng runtime trace để giải thích lịch chạy và thời lượng; thêm task/region khi câu hỏi cần ranh giới nghiệp vụ mà runtime không tự biết.

Từ Go 1.25, `runtime/trace.FlightRecorder` có thể giữ một cửa sổ sự kiện gần đây để ghi lại sau khi phát hiện điều kiện đáng chú ý. Đây là API phiên bản cụ thể, chỉ dùng khi toolchain mục tiêu hỗ trợ nó; cửa sổ và giới hạn bộ nhớ có quy tắc riêng. Với chương trình cũ hơn, thu trace trong khoảng thời gian có giới hạn bằng công cụ sẵn có.

## 10. Ví dụ: request chậm vì phải chờ mutex

Giả sử một service nhận 200 request danh mục mỗi giây. p95 tăng lên 420 ms, database p95 vẫn khoảng 45 ms, CPU không bận hết quota. CPU profile không cho thấy một hàm tính toán áp đảo. Điều đó làm giả thuyết “CPU đang chạy vòng lặp quá lâu” yếu đi, nhưng chưa giải thích độ trễ tăng của request. Không lấy p95 tổng trừ p95 database để tính thời gian còn lại: percentile của các giai đoạn không thể cộng hoặc trừ độc lập như vậy.

Block profile cho thấy nhiều goroutine chờ trong khi đọc danh mục. Mutex profile chỉ về critical section trong service: code giữ read lock suốt lúc duyệt hàng nghìn mục và serialize kết quả. Runtime trace cho thấy các request xếp hàng; goroutine giữ khóa phải hoàn thành phần xử lý trước khi những goroutine khác đi tiếp. Ta đã đổi câu hỏi từ “hàm nào cần tối ưu?” sang “vì sao quyền truy cập chung bị giữ lâu?”.

Một thay đổi có thể là tạo snapshot dữ liệu bất biến trong lúc khóa ngắn hạn, nhả khóa rồi mới serialize. Snapshot phải sở hữu hoặc bảo vệ đầy đủ mọi dữ liệu lồng nhau; shallow copy một slice chứa pointer không làm object phía sau bất biến. Sau đó chạy lại cùng endpoint, concurrency, kích thước dữ liệu, quota và database. Nếu p95 giảm mà tính đúng, lỗi và throughput vẫn đạt mục tiêu, giả thuyết được củng cố. Các con số này minh họa cách suy luận, không phải benchmark.

**Đổi điều kiện:** nếu block và mutex profile gần như không có waiter nhưng CPU profile chỉ rõ JSON encode đang dùng nhiều CPU, tối ưu hóa critical section sẽ không xử lý hotspot chính. Khi ấy ta cần đo biểu diễn/encode riêng hoặc giảm công việc lặp lại, vẫn bằng cùng workload.

## 11. Cache locality là giả thuyết về dữ liệu được dùng cùng nhau

Trước khi tối ưu, chương này xếp thứ tự ưu tiên: chương trình phải đúng, dễ hiểu, gọn, rồi mới nhanh. “Mechanical sympathy” là hiểu đủ cách hệ thống vận hành để đặt giả thuyết có căn cứ; nó không có nghĩa phải đoán cache của CPU từ cảm giác. Chỉ đổi code khi tốc độ có giá trị với người dùng hoặc chi phí vận hành, rồi so sánh trên workload đại diện với baseline đã lưu.

### CPU lấy dữ liệu theo từng khối

Trong ví dụ của sách, Intel Core i5-7300 có hai lõi vật lý và bốn lõi logic. Tác giả nêu L1 tổng 64 KB (tách 32 KB cho dữ liệu và 32 KB cho instruction), L2 256 KB, L3 4 MB; độ trễ minh họa lần lượt khoảng 1 ns, 4 lần và 10 lần L1, còn RAM chậm hơn L1 khoảng 50–100 lần. Đây là ví dụ của một CPU cụ thể trong sách, không phải cấu hình hay tỷ lệ đúng cho mọi máy. Cache gần lõi hơn thường nhanh hơn nhưng nhỏ hơn; một truy cập có thể phải tìm tiếp ở cấp thấp hơn hoặc RAM khi dữ liệu chưa có trong cache.

Hai kiểu locality giải thích vì sao cách truy cập quan trọng. **Temporal locality**: code sớm dùng lại cùng địa chỉ hoặc biến, như `i`, `length` và `total` trong vòng lặp tính tổng. **Spatial locality**: code truy cập các địa chỉ gần nhau; slice Go có mảng nền liền nhau, nên duyệt `s[0]`, `s[1]`, `s[2]` thường khai thác được locality này.

CPU thường di chuyển một **cache line** — một đoạn địa chỉ liên tiếp có kích thước cố định — chứ không chỉ một biến. Sách dùng cache line 64 byte, đủ cho tám `int64`. Với slice 16 phần tử, lần đọc đầu `s[0]` có thể gây một **compulsory miss** và nạp cả `s[0]` đến `s[7]`; bảy lần đọc tiếp theo có thể trúng cache. Đến `s[8]`, cần nạp khối thứ hai, rồi bảy lần đọc cuối có thể trúng. Trong mô hình đơn giản đó có hai miss và 14 hit. Đây là cách đọc hình 12.2–12.3, không phải lời hứa rằng CPU phải nạp đúng như vậy trong mọi lần chạy: phần cứng có thể đã nạp trước, giữ dữ liệu theo chính sách khác, hoặc dùng kích thước line khác.

Sách không đi sâu vào cache **inclusive** (dữ liệu ở cấp này cũng hiện diện ở cấp kia) và **exclusive** (một số cấp giữ dữ liệu bị đẩy khỏi cấp khác): cách tổ chức này tùy nhà sản xuất và thường bị phần cứng che đi. Với ứng dụng Go, điều hữu ích hơn là đặt câu hỏi dữ liệu có được dùng lại không, rồi đo trên máy mục tiêu.

### Bước truy cập làm thay đổi lượng dữ liệu có ích

Sách so sánh `sum2`, đọc một phần tử trong mỗi hai phần tử, với `sum8`, đọc một phần tử trong mỗi tám phần tử. Nhìn số phép cộng, ta có thể đoán `sum8` nhanh gấp bốn lần. Nhưng mỗi cache line 64 byte trong ví dụ đã chứa tám số `int64`: khi `sum2` đọc một phần tử, những phần tử kề bên thường đã được nạp, nên ba trong bốn lần đọc được hưởng cache hit. Trên máy tác giả, `sum8` chỉ nhanh hơn khoảng 10%, không phải bốn lần. Số này thuộc benchmark của tác giả; workload, compiler, cache và CPU khác có thể cho kết quả khác.

Layout **slice of structs** và **struct of slices** cũng phục vụ các mẫu đọc khác nhau. Với `Foo{a, b int64}`, `[]Foo` đặt hai trường của mỗi record cạnh nhau. Nếu vòng nóng chỉ cộng trường `a`, các trường `b` vẫn nằm xen giữa dữ liệu cần đọc. Với `Bar{a, b []int64}`, hai dãy được lưu riêng: chỉ cần `a` thì có thể duyệt dãy `a` liên tiếp. Ví dụ giữ nguyên tổng lượng dữ liệu: 16 `Foo` và 16 phần tử trong mỗi slice `a`, `b` đều chứa 32 số `int64`. Nhưng hình đơn giản của sách cho thấy chỉ đọc các trường `a` cần bốn cache line với `[]Foo`, còn dãy `a` riêng cần hai; đây là khác biệt về mật độ dữ liệu hữu ích cho lần duyệt, không phải giảm tổng bộ nhớ. Benchmark của tác giả đo được struct-of-slices nhanh hơn khoảng 20% trên máy của mình. Đây không phải kết luận rằng SoA luôn tốt hơn: nếu thao tác thường dùng cả `a` lẫn `b`, hoặc API cần record hoàn chỉnh, `[]struct` có thể hợp lý và dễ dùng hơn. Hai con số trên phụ thuộc workload và phần cứng.

### Locality còn phụ thuộc đường đi giữa các địa chỉ

Ở một ví dụ khác, sách giả định các node của linked list được cấp phát liền nhau, rồi so với slice chỉ đọc một phần tử trong mỗi hai phần tử. Mật độ dữ liệu được dùng trong hai cách là tương tự theo hình, nhưng slice nhanh hơn khoảng 70% trên máy tác giả. Phần tiếp theo giải thích khác biệt bằng **stride** — khoảng cách giữa các địa chỉ được truy cập liên tiếp. Stride đơn vị đọc mọi phần tử liền nhau: dễ dự đoán và cần ít cache line nhất. Stride hằng số, như bỏ qua một phần tử mỗi lần, vẫn dễ dự đoán nhưng phải đi qua nhiều cache line hơn nên kém hiệu quả hơn. Hình 12.6 còn giới thiệu non-unit stride; hình gọi kiểu này là khó dự đoán, còn phần giải thích tiếp tục ở trang kế tiếp và thuộc lượt đọc sau.

Vì vậy, locality là giả thuyết về đường đi mà chương trình thật sự đọc, không phải quy tắc “slice nhanh, linked list chậm”. Kích thước cache, line, associativity, chính sách thay thế và khả năng prefetch phụ thuộc CPU. Tài liệu Intel mô tả prefetch phần cứng hiệu quả với một số mẫu truy cập đều và stride nhất định trên các dòng CPU Intel; không nên khái quát hành vi đó cho CPU khác. Hãy đo trên workload và phần cứng gần môi trường chạy thật, giữ lại layout cũ nếu lợi ích không ổn định. Bài [cache và hierarchy bộ nhớ trong hệ điều hành](/vi/notes/operating-system/cache-memory-hierarchy/) dựng nền tảng phần cứng; bài [struct và layout dữ liệu](/vi/notes/go/structs/) trình bày riêng cách sắp xếp trường và alignment.

### Một cache line chưa đủ để biết nó nằm ở đâu

Cache placement trả lời câu hỏi: khi nạp một cache line từ RAM, phần cứng được phép đặt nó vào vị trí nào trong cache? Với **fully associative**, một line có thể nằm ở bất kỳ slot nào. Với **set-associative**, cache chia thành các set; mỗi memory block chỉ ánh xạ tới một set, nhưng có thể nằm ở một trong vài line (các *way*) của set đó. Ví dụ đồ chơi của sách dùng cache tám line, hai-way: có bốn set. Địa chỉ được tách thành **offset** (byte nào trong cache line), **set index** (chọn set) và **tag** (nhận diện block trong set). Số way giới hạn số block cùng tồn tại trong một set; các set còn lại có thể đang rỗng mà block vẫn bị đẩy ra.

Hình của sách viết địa chỉ theo bit, vì 64 byte là 512 bit = 2⁹; do đó hình đánh dấu chín bit offset thấp. Nếu viết địa chỉ theo byte như hệ thống thông thường, cache line 64 byte chỉ cần log₂64 = 6 bit offset. Cách viết khác nhau, nhưng đều biểu diễn cùng kích thước block. Khi đọc ví dụ địa chỉ của sách, đừng nhầm 512 bit với 512 byte.

Đây là lý do một cache vẫn có thể miss dù tổng dung lượng chưa đầy: một **conflict miss** xảy ra khi các block cần dùng liên tục ánh xạ vào cùng một set, vượt quá số way của set ấy. Sách minh họa bằng ma trận `[][512]int64` và `[][513]int64`, mỗi lần chỉ cộng tám cột đầu. Khi benchmark tạo ma trận mới mỗi lượt, tác giả không thấy khác biệt; khi tái sử dụng cùng ma trận, bản 513 cột nhanh hơn khoảng 50% trên máy của mình. Ở cấu hình minh họa của tác giả, L1D 32 KB, line 64 byte và 8-way cho 64 set. Mỗi hàng 512 `int64` dài 4 KiB = 64 cache line, nên hai đầu hàng cách nhau 64 bước cache line — đúng bằng số set — nên các line cùng độ lệch trong từng hàng rơi vào cùng set. Hơn số way sẽ gây thay thế liên tục. Thêm một cột làm bước giữa hàng thành 4.104 byte, phá mẫu lặp đúng critical stride trong mô hình đó. Tỷ lệ 50% phụ thuộc CPU, alignment, cache state và workload; nó không phải thuộc tính chung của Go hay mọi ma trận.

Cache thay line nào khi set đầy cũng phụ thuộc CPU; sách mô tả một ví dụ dùng giả định thay theo pseudo-LRU, không coi đó là quy tắc của mọi cache. Bài học thực dụng là có thể khảo sát set conflict khi benchmark tái sử dụng dữ liệu cho kết quả trái trực giác, nhưng cần kiểm tra cache geometry của máy mục tiêu và đo lại workload thật. Không nên chỉnh kích thước mảng chỉ vì con số 512 từng gây conflict ở một CPU khác.

Sách gọi linked list và slice-of-pointers là non-unit stride khó dự đoán; ý chính là địa chỉ kế tiếp không được suy ra chỉ từ khoảng cách đều giữa các lần đọc. Đây là mô hình giảng dạy về prefetch theo stride. Trên một số Intel Core mới hơn, [Intel tài liệu hóa một data-dependent prefetcher](https://www.intel.com/content/www/us/en/developer/articles/technical/software-security-guidance/technical-documentation/data-dependent-prefetcher.html) có thể xem một số giá trị trong bộ nhớ để quyết định nạp địa chỉ liên quan. Đây là tính năng theo processor, có giới hạn, và không phải cam kết rằng linked list sẽ được prefetch hiệu quả. Nhu cầu load pointer vẫn tồn tại. Hãy xác minh phần cứng và đo thay vì dự đoán tốc độ từ kiểu dữ liệu.

## 12. False sharing không phải data race

Sách minh họa bằng hai goroutine cộng hai field `sumA` và `sumB` khác nhau trong `Result`. Sau `WaitGroup.Wait`, caller đọc kết quả; trong lúc tính, mỗi goroutine chỉ ghi field của mình. Vì chúng không ghi cùng biến nên ví dụ không có data race. Nhưng hai field thường nằm cạnh nhau, có thể chung một cache line. Nếu chúng được chạy trên các core có cache riêng, mỗi core có thể giữ một bản sao line đó.

Phần cứng duy trì nhất quán ở **granularity của cache line**, không phải từng field Go. Khi một core ghi line mà core khác cũng đang giữ, quyền ghi và bản sao cần được cập nhật hoặc vô hiệu hóa; hai biến riêng vẫn có thể làm line chuyển qua lại giữa các core. Đó là **false sharing**: tranh chấp ở tầng cache giữa dữ liệu không xung đột về mặt chương trình. Sách giới thiệu cơ chế coherence bằng các trạng thái MESI (Modified, Exclusive, Shared, Invalid), nhưng protocol, cache topology và chi phí chuyển line phụ thuộc kiến trúc. Tài liệu Intel cũng nhấn mạnh tác động thay đổi theo topology và vi kiến trúc.

Mutex profile không nhất thiết thấy vấn đề này, vì không cần mutex nào. CPU profile có thể cho thấy cost tổng quát nhưng thường không chỉ ra trực tiếp cache-line invalidation. Hãy dùng workload cạnh tranh trên nhiều core, so với phiên bản mỗi worker ghi state cục bộ rồi tổng hợp, hoặc dùng hardware counters phù hợp với CPU/OS. Go race detector tìm truy cập đọc/ghi xung đột trên cùng biến trong những đường chạy được thực thi; hai field riêng không tạo ra cảnh báo false sharing, và detector không đo chi phí coherence.

Sách benchmark cách padding và báo cáo bản có padding nhanh hơn khoảng 40% trên máy của tác giả. Một cách khác là để mỗi goroutine cộng kết quả cục bộ rồi gửi kết quả qua channel; benchmark trong sách cho kết quả xấp xỉ cách padding trên cùng môi trường. Đây là hai phương án tác giả đo được, không phải tỷ lệ có thể áp dụng cho chương trình khác. Padding còn tăng bộ nhớ và có thể làm layout khác kém locality; channel cũng có chi phí truyền nhận và đồng bộ. Hãy chọn cách hợp với quyền sở hữu dữ liệu, rồi đo workload thật.

Với ví dụ giả định line 64 byte và `int64` chiếm 8 byte, phép tính cần 64 − 8 = 56 byte padding giữa `sumA` và `sumB`. Con số này chỉ hợp với giả định đó; cache/coherency line khác cần khoảng cách khác, và khoảng cách field không thay thế việc đo trên CPU đích. Các lựa chọn như state riêng theo worker rồi tổng hợp cũng có thể tránh các lần ghi chung; bài [goroutine](/vi/notes/go/goroutines/) bàn về quyền sở hữu state, còn [data race và race condition](/vi/notes/fundamentals/concurrency_race/) giải thích vì sao “không có data race” không có nghĩa là không có chi phí phần cứng. Đo trước và chỉ giữ thay đổi khi lợi ích ổn định trên môi trường mục tiêu.

## 13. Instruction-level parallelism không phải lời mời tự viết assembly

Instruction-level parallelism (ILP) là khả năng CPU thực thi chồng lấp nhiều instruction độc lập trong cùng một core. Nó khác với việc chạy nhiều goroutine trên các thread/core khác nhau: ILP tìm phần việc độc lập bên trong một chuỗi instruction, còn goroutine parallelism chia công việc ở mức chương trình. “Độc lập” là điều kiện quan trọng: nếu instruction sau cần kết quả của instruction trước, CPU phải tôn trọng dependency ấy. Hình trong sách cố ý gom thao tác thành các bước dễ nhìn; nó không phải danh sách instruction assembly hay mô hình thời gian chính xác. Một lần đọc register có thể nhanh, còn load phải chờ dữ liệu từ bộ nhớ có thể lâu hơn nhiều; độ trễ và throughput cũng thay đổi theo CPU.

Sách minh họa ba loại hazard. **Control/branch hazard** xuất hiện khi instruction kế tiếp phụ thuộc kết quả nhánh. CPU có thể dự đoán nhánh và thực thi trước một đường; nếu đoán sai, phần công việc suy đoán bị loại bỏ. Mức phạt 10–20 chu kỳ mà sách nêu là ví dụ theo phần cứng của tác giả, không phải hằng số của mọi CPU. **Data hazard** xảy ra khi instruction đọc giá trị mà instruction khác chưa tạo xong. Forwarding có thể chuyển kết quả trực tiếp đến instruction đang chờ, giảm một số lần phải chờ ghi/đọc register, nhưng không làm biến mất dependency. **Structural hazard** xảy ra khi nhiều instruction cần cùng một tài nguyên phần cứng; Go code thường không điều khiển trực tiếp tài nguyên đó.

Ví dụ #93 chạy vòng lặp một triệu lần: tăng `s[0]`, rồi tăng `s[1]` nếu giá trị mới của `s[0]` chẵn.

~~~go
const n = 1_000_000

func add(s [2]int64) [2]int64 {
	for i := 0; i < n; i++ {
		s[0]++
		if s[0]%2 == 0 {
			s[1]++
		}
	}
	return s
}
~~~

Ở dạng này, mỗi vòng phải cập nhật `s[0]` trước khi kiểm tra nó; nhánh lại quyết định có đọc và cập nhật `s[1]` hay không. Sách viết lại bằng một biến giữ giá trị cũ:

~~~go
func add2(s [2]int64) [2]int64 {
	for i := 0; i < n; i++ {
		v := s[0]
		s[0] = v + 1
		if v%2 != 0 {
			s[1]++
		}
	}
	return s
}
~~~

Hai phiên bản giữ nguyên kết quả: giá trị mới của `s[0]` chẵn đúng khi giá trị cũ `v` lẻ. Phiên bản thứ hai chỉ đọc `s[0]` một lần; sau lần đọc đó, CPU có thể tiến hành phép ghi `s[0] = v + 1` và kiểm tra `v` mà không phải chờ phép ghi hoàn tất để đọc lại `s[0]`. Nếu nhánh cho phép, phần tăng `s[1]` có thể chồng lấp với phần tăng `s[0]`. Số bước trong mô hình không giảm; đường dependency dài nhất ngắn hơn và có thêm cơ hội song song. Sách đo phiên bản hai nhanh hơn khoảng 20% trên máy của tác giả, chủ yếu nhờ ILP; kết quả đó phụ thuộc compiler, kiến trúc, benchmark và tải.

Compiler có thể phân tích biểu thức và phát sinh instruction khác nhau. Thêm biến tạm, nhân bản code hoặc viết lại vòng lặp không đảm bảo thay đổi máy lệnh cuối cùng; đôi khi nó chỉ làm code khó hiểu hơn. Khi cần điều tra, xem assembly của đúng toolchain bằng `go build -gcflags='all=-S'` và so benchmark có kiểm soát. Chỉ giữ cách viết lại nếu semantics vẫn tương đương và kết quả lặp lại trên workload mục tiêu. Bài [pipeline CPU](/vi/notes/operating-system/cpu-pipeline/) giải thích nền tảng phần cứng sâu hơn.

## 14. Escape analysis giải thích allocation của một lần build

Go compiler quyết định một giá trị có thể nằm trong stack frame hay cần sống ở heap dựa trên lifetime, aliasing, kích thước và ngữ cảnh sử dụng. Đây là quyết định triển khai của compiler, không phải điều Go language specification cam kết. Nhìn thấy `new`, `&value` hoặc một hàm trả pointer không đủ để kết luận chắc chắn object được heap-allocate. Inlining và những thay đổi giữa phiên bản compiler có thể làm quyết định khác đi.

Khi heap profile chỉ ra allocation đáng quan tâm, ta có thể xem compiler diagnostics của đúng toolchain và cờ build:

~~~sh
go build -gcflags='all=-m=2' ./...
~~~

Output giúp điều tra escape/inlining trong lần build đó; nó không phải API ổn định để chương trình dựa vào. Đừng ép mọi biến lên stack, đổi public API hay truyền value chỉ vì đoán pointer “chậm”. Hãy xác nhận allocation thật, đo trước/sau trên workload đại diện, và giữ ownership/correctness rõ. Bài [pointer và vòng đời giá trị](/vi/notes/go/pointers/) giải thích sâu hơn.

Một benchmark trong sách làm rõ vì sao phải đọc cùng call path. Nó so sánh hàm trả một số nguyên với hàm trả pointer tới biến cục bộ; benchmark tắt inlining và caller lưu pointer nhận được vào biến global. Sách báo cáo lần lượt `1.261 ns/op, 0 B/op, 0 allocs/op` và `14.84 ns/op, 8 B/op, 1 alloc/op`. Ở trường hợp thứ hai, giá trị phải sống sau khi hàm trả về và pointer được giữ ở global, nên compiler cấp phát vùng cần sống lâu hơn trên heap trong cấu hình ấy. Kết quả chậm hơn khoảng một bậc độ lớn là số đo trên máy/tổ hợp compiler cụ thể của tác giả, không phải bằng chứng pointer nói chung chậm hơn hay mọi tham số pointer đều escape. `B/op` và `allocs/op` ở đây báo heap allocation; chúng không đếm mọi giá trị nằm trên stack. [Bài GC](/vi/notes/go/garbage_collection/) giải thích thêm về lifetime và giới hạn của những ví dụ escape.

## 15. Giảm allocation chỉ khi phép đo cho thấy lợi ích

Allocation ngắn hạn vẫn có thể tốn công allocator và khiến GC phải xử lý thêm object, ngay cả khi `inuse_space` thấp. Dùng `alloc_space`/`alloc_objects` để tìm churn; dùng heap đang sống để tìm retention. Sau khi tìm đúng hotspot, cân nhắc preallocate khi biết kích thước, API nhận buffer do caller quản lý, gộp công việc hoặc giảm cấu trúc tạm.

`sync.Pool` có thể giảm chi phí cấp phát lặp lại cho object tạm, nhưng `Get` có thể xem pool như rỗng và các entry có thể bị bỏ bất cứ lúc nào. Hãy dùng nó khi nhiều caller độc lập có thể thay phiên tái sử dụng cùng loại object; caller vẫn phải tạo được object thay thế. Đây không phải cache có giới hạn dung lượng hay nơi giữ connection cần đóng. Sau khi `Put`, caller phải ngừng truy cập object vì goroutine khác có thể nhận lại nó. Với buffer, reset state cần thiết, chỉ đưa buffer về sau khi writer đã dùng xong, và loại buffer lớn bất thường nếu giữ chúng sẽ làm tăng live heap. [Bài GC](/vi/notes/go/garbage_collection/) theo dõi slice header, ownership và một lỗi trong ví dụ pool của sách.

## 16. Inlining, compiler và PGO phụ thuộc bản build

Inlining thay lời gọi hàm bằng phần thân phù hợp tại call site để compiler có thể tối ưu thêm xung quanh. Compiler tự quyết định dựa trên phiên bản, kiến trúc, cờ build, độ phức tạp và ngữ cảnh. Một hàm bị từ chối inline không tự chứng minh code chậm; việc ép inline có thể làm binary lớn hoặc làm code khó bảo trì.

Ví dụ `sync.Mutex.Lock` trong sách minh họa cách giữ fast path gọn: nếu CAS lấy được mutex đang rảnh, hàm trả về ngay; nếu mutex đang bận, phần chờ phức tạp đi sang `lockSlow`. Tách nhánh hiếm giúp compiler có thể inline phần kiểm tra thường gặp mà không đưa toàn bộ logic xếp hàng vào call site. Cách tách này không xóa contention và không làm nhánh chờ miễn phí. Sách báo cáo khoảng 5% cải thiện cho lần lấy mutex chưa bị khóa trên môi trường của tác giả; đó không phải mức tăng có thể áp dụng cho ứng dụng khác. Mã nguồn Go hiện tại cũng ghi rõ slow path được tách để fast path có thể inline, nhưng đây là quyết định implementation, không phải API để ứng dụng bắt chước máy móc.

Go hỗ trợ profile-guided optimization từ Go 1.20. Compiler dùng CPU pprof profile từ workload đại diện làm thông tin cho build; profile có thể giúp nó ưu tiên tối ưu đường chạy thường gặp. PGO không sửa logic đang block trên network/mutex, không thay profile mới và không đảm bảo phần trăm tăng tốc cố định. Lưu profile cùng commit/build context, cập nhật khi workload đổi và đo binary sau build. Các chi tiết compiler cần được kiểm tra trên đúng Go version, không lấy ngưỡng inlining trong sách làm quy tắc lâu dài.

## 17. GC có thể dùng CPU hoặc kéo dài latency theo nhiều cách

Khi CPU profile cho thấy GC worker dùng nhiều CPU, hoặc trace có chu kỳ GC trùng request chậm, hãy xem thêm allocation rate, live heap, GC cycles và memory limit. Allocation liên tục làm tăng lượng công việc quản lý; live heap lớn làm collector phải theo dõi nhiều object còn reachable. Request còn có thể chịu GC assist dù stop-the-world pause không dài. Một heap profile thấp tại một thời điểm không đủ để loại trừ allocation churn.

Các tỷ lệ CPU và thời gian pause được sách nêu là ước lượng từ bối cảnh của tác giả, không phải hằng số áp dụng cho mọi bản Go. Hãy kết luận từ profile và trace của đúng bản dựng, cùng workload và giới hạn tài nguyên đang điều tra.

Đừng đổi `GOGC`, `GOMEMLIMIT` hoặc thêm pool chỉ vì thấy GC trong top profile. Trước tiên xác định allocation, retained data, container limit và p95/p99 dưới cùng tải. Chi tiết cost model, pacing, memory limit và runtime version thuộc bài [garbage collection](/vi/notes/go/garbage_collection/); bài này chỉ dùng chúng để chọn bằng chứng profiling.

## 18. Thu profile trong production có chi phí và ranh giới bảo vệ

Profile có thể giúp thấy workload thật, nhưng thu thập làm process tốn thêm tài nguyên. CPU profile ảnh hưởng chi phí CPU; block/mutex sampling cũng có overhead. Một số loại profile can thiệp lẫn nhau, nên tài liệu Go khuyến nghị thu từng profile riêng khi cần độ chính xác. Bắt đầu bằng thời lượng nhỏ, đo overhead, chọn một instance phù hợp và giới hạn tần suất.

Trang 338 của sách mô tả CPU profiler lấy mẫu qua `SIGPROF` mỗi 10 ms và endpoint CPU mặc định thu trong 30 giây. Đây là cách giải thích dựa trên implementation của thời điểm sách xuất bản, không phải nhật ký đầy đủ của mọi instruction. Tài liệu Go hiện tại vẫn mô tả mẫu CPU ở 100 Hz trong runtime source và `/debug/pprof/profile` mặc định thu 30 giây; các mẫu chỉ đại diện cho thời điểm được lấy. Giảm thời lượng giúp giới hạn overhead nhưng cũng có thể làm mẫu quá ít để thấy đường chạy hiếm.

`net/http/pprof` cung cấp handler dưới `/debug/pprof/`; nếu dùng mux riêng thì phải tự đăng ký handler. Các endpoint này cung cấp thông tin nội bộ của process, vì vậy cần đặt trên listener quản trị có kiểm soát truy cập, không để lộ công khai cùng API người dùng. Một ví dụ thu trace có giới hạn thời gian:

~~~sh
curl -o trace.out 'http://localhost:6060/debug/pprof/trace?seconds=5'
go tool trace trace.out
~~~

Đây là cách minh họa, chưa được chạy. Khi phân tích dữ liệu production, lưu lại giờ lấy, instance, phiên bản binary, workload, profile type và khoảng thời gian. Nếu so hai bản, phải biết chúng có cùng nguồn tải và cấu hình không.

## 19. Một quy trình tối ưu có thể kiểm chứng

1. Nêu symptom và mục tiêu bảo vệ: p95, throughput, CPU, allocation hoặc memory.
2. Tạo workload tái hiện symptom; ghi phiên bản Go, build, CPU/memory quota và dependency.
3. Lưu baseline cho metric và kết quả hiện tại.
4. Chọn một profile trả lời câu hỏi gần nhất: CPU, heap/alloc, block, mutex hay trace.
5. Lần từ sample tới call path, goroutine hoặc resource; ghi rõ điều profile không đo.
6. Tạo một thay đổi nhỏ gắn với bằng chứng; giữ semantics và ownership.
7. Chạy lại cùng workload, so cả kết quả mong muốn lẫn lỗi, latency tail và bộ nhớ.
8. Bỏ thay đổi nếu kết quả không ổn định hoặc chỉ chuyển cost sang nơi khác; cập nhật benchmark/profile khi môi trường hay Go version đổi.

Một tối ưu tốt không chỉ làm một con số đẹp hơn. Nó giải đúng symptom, giữ hành vi đúng, có lợi ích lặp lại được và có chi phí mới được hiểu rõ.

## 20. Tự kiểm tra

CPU profile của một API chậm có rất ít mẫu trong hàm handler. Có thể kết luận handler không phải nguyên nhân?

**Chưa thể.** CPU profile cho biết nơi process dùng CPU; nếu handler đang đợi mutex, channel, database, network hoặc lịch chạy, nó có thể tốn thời gian mà không tích lũy CPU. Dùng latency metric để chốt symptom, sau đó block/mutex profile để tìm chờ đồng bộ, runtime trace để xem lịch goroutine, và distributed trace/DB metrics để kiểm tra dependency. Nếu CPU thực sự thấp nhưng không có lock waiter, điều tra I/O, quota và queue thay vì tối ưu một vòng lặp không xuất hiện trong profile.

## 21. Nguồn và phạm vi

- *100 Go Mistakes and How to Avoid Them*, Chương 12, PDF pp.319–376: #91 cache, #92 false sharing, #93 instruction-level parallelism, #94 alignment, #95 stack/heap và escape analysis, #96 allocation, #97 inlining, #98 diagnostics, #99 GC, #100 container CPU. W100 sở hữu cách đo, CPU/cache/false-sharing, diagnostics, allocation và compiler-profile connections. Alignment nối với [struct và layout](/vi/notes/go/structs/); cơ chế GC với [garbage collection](/vi/notes/go/garbage_collection/); container quota/GOMAXPROCS với [runtime trong container](/vi/notes/go/runtime-limits-in-containers/). Các benchmark, kích thước cache và kết luận phần cứng trong sách là ví dụ theo môi trường của tác giả.
- [Go diagnostics](https://go.dev/doc/diagnostics) — các profile, cách chọn công cụ và việc một số chế độ thu thập có thể ảnh hưởng lẫn nhau.
- [runtime/pprof](https://pkg.go.dev/runtime/pprof@go1.27.4), [net/http/pprof](https://pkg.go.dev/net/http/pprof@go1.27.4) — khác biệt `heap`/`allocs`, profile goroutine/threadcreate/block/mutex, tham số thu thập và handler.
- [runtime/trace](https://pkg.go.dev/runtime/trace@go1.27.4) — execution trace, ngữ nghĩa task/region và FlightRecorder từ Go 1.25.
- [runtime.SetBlockProfileRate và SetMutexProfileFraction](https://pkg.go.dev/runtime@go1.27.4#SetBlockProfileRate) — đơn vị/tần suất lấy mẫu blocking và mutex hiện hành.
- [pprof: Comparing profiles](https://github.com/google/pprof/blob/main/doc/README.md#comparing-profiles) — khác biệt `-diff_base` và `-base` khi so profile.
- [Go release notes 1.27](https://go.dev/doc/go1.27) và [Goroutine Leak Profiles](https://go.dev/blog/goroutine-leak-profiles) — profile `goroutineleak`, cách nó dùng reachability và những leak chưa thể phát hiện.
- [Go GC guide](https://go.dev/doc/gc-guide) — GC cost model, allocation profile và escape-analysis diagnostics.
- [Profile-guided optimization](https://go.dev/doc/pgo) — CPU pprof làm profile đầu vào cho PGO.
- [Compiler optimization diagnostics](https://go.dev/src/cmd/compile/README) — xem quyết định escape analysis và inlining theo toolchain.
- [Go `sync.Mutex` implementation](https://github.com/golang/go/blob/go1.27.4/src/internal/sync/mutex.go) — fast path CAS và slow path được tách để fast path có thể inline; implementation có thể đổi theo release.
- [Go CPU profiler implementation](https://go.dev/src/runtime/cpuprof.go) và [`net/http/pprof`](https://pkg.go.dev/net/http/pprof@go1.27.4) — ngữ cảnh lấy mẫu runtime hiện tại ở 100 Hz và thời lượng mặc định 30 giây của CPU profile qua HTTP.
- [Intel 64 and IA-32 Architectures Optimization Reference Manual, Vol. 1](https://cdrdv2-public.intel.com/821612/248966-Optimization-Reference-Manual-V1-050.pdf) — ví dụ prefetch phần cứng và yêu cầu về tính đều/stride trên kiến trúc Intel; không dùng như quy tắc chung cho mọi CPU.
- [Intel 64 and IA-32 Architectures Optimization Reference Manual, Vol. 2](https://cdrdv2-public.intel.com/821614/356477-Optimization-Reference-Manual-V2-050.pdf) — ví dụ về latency, throughput và tối ưu dependency trên Intel; dùng để nhắc rằng khả năng chồng lấp instruction và chi phí hazard phụ thuộc vi kiến trúc.
- [Intel Data Dependent Prefetcher](https://www.intel.com/content/www/us/en/developer/articles/technical/software-security-guidance/technical-documentation/data-dependent-prefetcher.html) — một số bộ xử lý Intel Core hỗ trợ prefetch phụ thuộc dữ liệu; đây là khả năng theo model, không phải bảo đảm cho mọi pointer chain.
- [Go Data Race Detector](https://go.dev/doc/articles/race_detector) và [Go Memory Model](https://go.dev/ref/mem) — phạm vi data race ở cùng biến/vùng nhớ và các giới hạn của detector theo đường chạy.
- Các note về [benchmark](/vi/notes/go/benchmarking-and-measuring-real-work/), [goroutine](/vi/notes/go/goroutines/), [pointer](/vi/notes/go/pointers/), [struct](/vi/notes/go/structs/) và [GC](/vi/notes/go/garbage_collection/) giữ phần cơ chế chuyên biệt để bài này tập trung vào suy luận từ phép đo.

Các tỷ lệ speedup về cache, padding và ILP được dẫn ở đây là kết quả sách báo cáo trên máy và workload của tác giả; chúng chưa được tái đo cho note này và không phải mức tăng người đọc có thể kỳ vọng. Các con số khác chỉ giúp giải thích mô hình, không phải benchmark. Các lệnh minh họa cách thu profile hoặc output compiler; chưa chạy. Profile mô tả workload và binary đã thu, nên kết luận phải giữ nguyên phạm vi đó.

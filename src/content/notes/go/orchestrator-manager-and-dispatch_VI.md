---
title: "Manager và điều phối task: từ yêu cầu đến worker, rồi theo dõi kết quả"
category: "Go"
tags: ["golang", "orchestrator", "scheduler", "dispatch", "http-api", "reliability"]
description: "Theo task qua queue của manager, cách chọn worker, lần dispatch có thể mơ hồ và vòng đối soát trạng thái giữa manager với worker."
updated: 2026-11-27
translationKey: "go/orchestrator-manager-and-dispatch"
---

Ở bài [Worker API và resource metrics](/vi/notes/go/orchestrator-worker-api-and-metrics/), worker có thể nhận task qua HTTP rồi xử lý nó ở một goroutine khác. Giờ ta lùi ra một tầng: người dùng gửi task tới đâu, ai chọn worker, và manager biết lúc nào task thật sự chạy bằng cách nào?

Manager nhận yêu cầu ở phía người dùng, lưu điều nó biết, chọn worker, gửi lệnh rồi hỏi lại worker về trạng thái. Mỗi bước tạo ra một ranh giới có thể trễ hoặc lỗi. Nếu manager chỉ nhìn một status code, nó dễ nhầm “đã nhận” thành “đã chạy”; nếu gửi lại ngay khi timeout, nó có thể tạo task trùng. Ta sẽ lần theo từng bước ấy và kiểm tra các giới hạn trong manager mẫu của sách.

## 1. Manager đứng giữa người dùng và các worker

Phần mở đầu Part 3 phân biệt phạm vi: worker chạy từng task trên một node; manager quản lý toàn hệ thống gồm nhiều node. Sách liệt kê bốn việc manager phải làm: nhận request người dùng, xếp task lên worker, định kỳ thu thập tình trạng task/worker, và kiểm tra sức khỏe task để tìm cách khôi phục khi có sự cố. Đây là bản đồ trách nhiệm cho các chương tiếp theo, chưa phải bằng chứng rằng bản triển khai hiện tại đã đáp ứng đủ các việc đó.

Nếu để người dùng chọn worker, họ phải biết hệ thống có những máy nào, máy nào còn chỗ và task đang nằm ở đâu. Việc đó biến chi tiết vận hành thành trách nhiệm của từng người dùng. Manager gom phần quản trị đó vào một chỗ: người dùng gửi task cho manager; manager chọn worker và theo dõi task sau khi gửi.

Sách chia phần triển khai thành ba chặng: Chương 7 dựng manager và scheduler còn đơn giản; Chương 8 thêm API để người dùng tương tác; Chương 9 khảo sát lỗi và cách xử lý task thất bại. Tên chương mô tả lộ trình xây dựng, không bảo đảm hệ thống đã có scheduler tối ưu, API hoàn chỉnh hay cơ chế phục hồi production.

Trong thiết kế Cube của sách, hệ thống có một manager nhưng có thể có nhiều worker. Tác giả chọn một manager để giảm số vấn đề phải giải quyết trong phần triển khai này. Đây là giới hạn của mô hình được xây trong sách, không phải cơ chế dự phòng: phần này chưa trình bày nhân bản manager, bầu leader hay failover.

Chương 7 biến vai trò đó thành ba yêu cầu cụ thể: nhận lệnh start/stop task, xếp task lên worker, và theo dõi task, trạng thái cùng worker đang chạy nó. Có thể xem đây là ba phần của contract manager: nhận ý định, chọn nơi thực thi, rồi giữ góc nhìn về tiến trình của task.

Chương 7 dùng hình người đón khách ở nhà hàng để giải thích vai trò này. Người đón khách biết các khu bàn và phân khách; người phục vụ thực hiện việc phục vụ. Trong orchestrator, manager thực hiện công việc điều phối; worker thực hiện thao tác tạo, chạy hoặc dừng container.

Sự tách biệt này giúp người dùng nói “hãy chạy task này” mà không phải gọi thẳng máy cụ thể. Nhưng nó cũng tạo thêm một mắt xích: kết quả người dùng nhận từ manager có thể đến trước kết quả cuối cùng của worker.

## 2. Control plane đưa quyết định, data plane thực hiện công việc

Một cách nhìn khác là phân biệt **control plane** và **data plane**. Trong mạng, control plane tạo thông tin định tuyến—chẳng hạn qua BGP hoặc OSPF—còn data plane chuyển tiếp gói tin theo thông tin đó. Trong ví dụ của sách, manager gần với control plane: nhận yêu cầu, quyết định worker, lưu trạng thái và kiểm tra lại. Worker gần với data plane: nhận lệnh và thực hiện thao tác trên runtime.

Đây là phép tương tự để hiểu trách nhiệm, không phải định nghĩa rằng mọi hệ thống phải có đúng hai chương trình hay hai tiến trình. Một sản phẩm có thể chia các trách nhiệm ấy thành nhiều dịch vụ, hoặc gộp chúng cho một triển khai nhỏ. Điều cần giữ là ranh giới: phần đưa ra quyết định khác với phần tạo tác dụng trên tài nguyên.

Manager gọi worker qua các API <code>/tasks</code> và <code>/stats</code> mà ta vừa học. Người dùng lại gọi API của manager. Vì thế đường đi có hai lời gọi và hai cơ hội lỗi: người dùng ↔ manager, rồi manager ↔ worker.

## 3. Nhìn vào các phần manager sở hữu

Hình 7.2 chia manager thành các phần: API, hàng đợi task, danh sách worker, Task DB và Event DB. Task DB của manager giữ các task trên toàn hệ thống; Task DB phía worker chỉ phản ánh task mà worker đó quản lý. Trong bản ban đầu, các “DB” là map trong bộ nhớ của một tiến trình, không phải database bền vững.

| Phần | Điều nó giữ hoặc làm | Câu hỏi cần trả lời |
| --- | --- | --- |
| API | Nhận lệnh của người dùng | Ai được phép tạo, xem hoặc dừng task? |
| Pending queue | Task event đang chờ điều phối | Ai sở hữu queue và xử lý mỗi phần tử đúng một lần trong tiến trình? |
| Workers | Địa chỉ API của worker theo dạng <code>&lt;hostname&gt;:&lt;port&gt;</code> | Danh sách này được cấu hình, phát hiện hay cập nhật ra sao? |
| Task DB | Trạng thái task manager đang lưu | Đây là trạng thái mong muốn hay trạng thái worker báo? |
| Event DB | Event gắn với task | Có lưu lịch sử bền vững hay chỉ là map trong RAM? |
| WorkerTaskMap / TaskWorkerMap | Hai chiều tra task và worker | Hai chỉ mục có được cập nhật nhất quán không? |

Listing 7.1 biến sơ đồ này thành các field của <code>Manager</code>; Listing 7.2 liệt kê ba phương thức còn là khung: <code>SelectWorker</code>, <code>SendWork</code> và <code>UpdateTasks</code>. Tên phương thức cho biết các trách nhiệm sẽ được triển khai tiếp, chưa phải bằng chứng chúng đã hoạt động ở đoạn này.

Trong ví dụ, worker đọc <code>CUBE_HOST</code> và <code>CUBE_PORT</code>; sách đặt chúng lần lượt là <code>localhost</code> và <code>5555</code>. Vì vậy phần tử trong <code>Workers</code> có dạng <code>localhost:5555</code>, tức địa chỉ mà API worker đang lắng nghe.

Hàm <code>New(workers)</code> trong sách khởi tạo các map, queue và một danh sách task ban đầu cho từng worker. Nó giúp Manager có cấu trúc dùng được ngay, nhưng chưa xác thực danh sách worker, không lưu bền vững và giữ slice được truyền vào. Nếu caller sửa slice sau khi gọi <code>New</code>, manager có thể nhìn thấy thay đổi ngoài dự kiến; có thể sao chép và validate đầu vào ngay tại ranh giới khởi tạo.

Listing 7.9 cho thấy <code>AddTask</code> chỉ đưa <code>TaskEvent</code> vào <code>Pending</code>. Nó chưa chọn worker, chưa gửi HTTP và chưa tự tạo bản ghi trong Task DB. Vì thế “manager đã nhận event vào queue” là một mốc riêng; task có thể chưa xuất hiện trong góc nhìn của manager cho tới khi vòng xử lý lấy event ra.

Listing 7.10 cho thấy <code>New</code> nhận danh sách địa chỉ worker, tạo queue và khởi tạo bốn map: Task DB theo task ID, Event DB theo event ID, danh sách task theo worker và worker theo task. Ban đầu mỗi worker có một danh sách task rỗng. Đây là bước dựng cấu trúc dữ liệu, không khởi chạy API hay các goroutine của manager.

Sách lưu event và task riêng để tách metadata của yêu cầu khỏi dữ liệu task. Ý tưởng phân biệt hai loại dữ liệu là hữu ích. Tên “DB” trong ví dụ không nên khiến ta nghĩ rằng dữ liệu sống sót sau khi process dừng: map mất khi process thoát, máy restart hoặc chương trình bị kill.

## 4. Event, task và trạng thái trả lời các câu hỏi khác nhau

Một <code>TaskEvent</code> mang ID event, state và task. Phần tổng kết Chương 7 xác định rõ hai nguồn dữ liệu: Event DB lưu event gồm cả task và biểu đạt trạng thái người dùng mong muốn; Task DB lưu “state of the world”, tức trạng thái thực tế mà worker báo về. Task là đối tượng cần chạy; event thể hiện ý định; Task DB là góc nhìn quan sát được của worker.

Hãy giữ ba câu hỏi này riêng:

- **Người dùng mong muốn gì?** Ví dụ: task <code>T42</code> phải ở trạng thái chạy.
- **Manager đã làm gì?** Ví dụ: đã thêm event <code>E9</code> vào queue và chọn worker <code>W2</code>.
- **Worker/runtime đang ở đâu?** Ví dụ: worker đã nhận lệnh nhưng chưa có <code>ContainerID</code>, hoặc container đã chạy.

Listing 7.13 khởi tạo Task ở <code>Scheduled</code> nhưng đặt state của event thành <code>Running</code>. Đọc cùng phần tổng kết, có thể hiểu event yêu cầu đưa task tới Running, còn Task DB được cập nhật sau theo điều worker quan sát. Đây là mô hình dạy học ban đầu; trong thiết kế rõ hơn, ta không nên dùng một field duy nhất để trộn ý định, trạng thái dispatch và trạng thái thực thi. Bài [Task, state và ranh giới manager](/vi/notes/go/orchestrator-model-tasks-and-state/) phân tích sâu hơn.

## 5. Round-robin phân phối lượt, không đo “worker tốt nhất”

Sách triển khai scheduler round-robin bằng một chỉ số <code>LastWorker</code>. Mỗi lần chọn, manager chuyển sang worker kế tiếp; tới cuối danh sách thì quay về đầu. Nếu có ba worker A, B, C và chỉ số bắt đầu là 0, thứ tự theo đúng code sẽ là B, C, A, rồi quay lại B.

Round-robin phù hợp để minh họa cách phân phối đều **số lượt giao việc**. Nó không kiểm tra CPU, memory, hàng đợi, sức khỏe, loại task hay thời gian xử lý. Worker nhận một task nhỏ và worker đang chạy nhiều task nặng vẫn có thể được chọn như nhau.

Trong bài W104, metrics được phân biệt với reservation và capacity. Scheduler có thể dùng các dữ kiện đó khi cần đặt task theo tải, nhưng phải ghi nhận reservation nhất quán; chỉ đổi thuật toán chọn worker không giải quyết việc hai manager cùng chọn một chỗ còn trống.

## 6. Kiểm tra biên của round-robin trước khi dùng

Code mẫu có một lỗi khởi tạo dễ bỏ qua: <code>LastWorker</code> mặc định bằng 0, nhưng thuật toán chọn <code>LastWorker + 1</code> nếu còn phần tử kế tiếp. Vì vậy, với nhiều worker, lượt đầu tiên chọn worker ở index 1 chứ không phải index 0. Lượt sau mới đi tiếp và cuối cùng vẫn quay vòng, nhưng lời giải thích “bắt đầu từ worker đầu tiên” không khớp với code.

Một biến thể đơn giản là lưu **worker sẽ chọn tiếp theo** và tính <code>index = next % len(workers)</code>, hoặc khởi tạo “worker trước đó” thành -1. Dù chọn biến thể nào, cần xác định rõ ý nghĩa của chỉ số và cập nhật nó sau khi chọn thành công.

Còn hai biên khác. Nếu danh sách rỗng, code truy cập <code>Workers[0]</code> và panic. Nếu danh sách worker thay đổi trong khi có goroutine đang chọn hoặc đọc, slice và <code>LastWorker</code> cần được bảo vệ. Đừng gọi tên hàm là <code>SelectWorker</code> rồi ngầm hiểu rằng input luôn hợp lệ hoặc mọi worker đều sẵn sàng.

## 7. Một queue cần có chủ sở hữu rõ ràng

Trong ví dụ Chương 7, <code>AddTask</code> thêm event vào queue; <code>SendWork</code> lấy event ra. Sang Chương 8, HTTP handler gọi <code>AddTask</code> trong khi <code>ProcessTasks</code> lặp ở goroutine riêng. Hai đường chạy cùng chạm vào queue.

Ta cần biết ai chịu trách nhiệm tuần tự hóa thao tác đó. Có thể dùng một goroutine duy nhất làm owner và gửi lệnh qua channel; hoặc đồng bộ queue bằng mutex; hoặc dùng queue có contract concurrency rõ ràng. Chỉ vì kiểu queue có phương thức <code>Enqueue</code>/<code>Dequeue</code> không có nghĩa nó tự an toàn khi nhiều goroutine gọi đồng thời.

Queue cũng đang chứa <code>interface{}</code>, rồi code ép kiểu bằng <code>e.(task.TaskEvent)</code>. Nếu một phần tử sai kiểu lọt vào, type assertion có thể panic. Một queue có kiểu cụ thể, hoặc bước kiểm tra kiểu có lỗi trả về, làm contract dễ đọc hơn.

## 8. Theo một event qua hàm SendWork

Khi <code>Pending</code> có event, <code>SendWork</code> đi qua tám bước:

1. Kiểm tra queue còn việc.
2. Gọi <code>SelectWorker</code> để chọn worker.
3. Dequeue event rồi ép kiểu từ <code>interface{}</code> sang <code>task.TaskEvent</code>.
4. Ghi event vào <code>EventDb</code> và cập nhật hai map định tuyến task–worker.
5. Đặt task thành <code>Scheduled</code> rồi lưu vào <code>TaskDb</code>.
6. Mã hóa event thành JSON.
7. Gửi event tới <code>POST /tasks</code> ở worker được chọn.
8. Kiểm tra status và decode response của worker.

Trong Listing 7.6, manager gọi endpoint bằng địa chỉ <code>host:port</code> đã chọn. Nó xem <code>201 Created</code> là response mong đợi; nếu status khác, nó decode <code>worker.ErrResponse</code> rồi dừng lần xử lý đó. Với status 201, code decode body thành task và ghi log. Các bước này chỉ diễn giải response theo contract của worker, chưa xác nhận container đã chạy.

Hãy nhìn chính xác điểm nào làm trạng thái đổi. Manager đánh dấu task đã schedule và ghi worker trước khi biết worker có nhận request hay không. Vì vậy, đây là **dự định dispatch** chứ chưa phải bằng chứng worker đã chấp nhận, và càng chưa phải bằng chứng container chạy.

Thứ tự side effect còn quan trọng khi có lỗi. Nếu JSON encode thất bại, code chỉ log rồi vẫn tiếp tục gửi phần body không hợp lệ. Nếu request lỗi, code đưa event trở lại queue nhưng không gỡ mapping, không phục hồi trạng thái và không kiểm tra worker có thể đã nhận request hay chưa. Lỗi xảy ra sau khi dequeue không tự làm mọi thay đổi trước đó biến mất.

## 9. Hai map định tuyến phải cùng kể một sự thật

Manager giữ <code>WorkerTaskMap</code> để từ worker tìm các task, và <code>TaskWorkerMap</code> để từ task tìm worker. Hai map là hai chỉ mục cho cùng một quan hệ.

Nếu manager thêm task vào một map nhưng lỗi trước khi cập nhật map kia, hai câu hỏi sẽ cho hai câu trả lời khác nhau. Nếu retry cùng task và append vào slice, worker có thể xuất hiện hai lần. Khi task dừng hoặc được chuyển worker, mọi chỉ mục liên quan phải được xóa/cập nhật cùng một chuyển đổi.

Một thiết kế thường dễ giữ nhất quán hơn là có một placement record làm nguồn chính: task ID, worker ID, trạng thái placement và phiên bản. Nếu cần tra nhanh chiều ngược lại, tạo secondary index và cập nhật chúng trong cùng transaction/critical section. Trong ví dụ một process, mutex chỉ giúp đồng bộ trong process; nếu manager cần nhiều replica, cần một cơ chế lưu trữ/claim dùng chung.

## 10. Lỗi HTTP có thể tới trước hoặc sau side effect

Khi <code>http.Post</code> trả lỗi, manager biết rằng nó không nhận được response bình thường. Nó **không biết chắc** worker chưa nhận request. Worker có thể đã nhận, thêm task vào queue, rồi connection bị đứt trước khi response tới manager.

Đây là khác biệt giữa “request chắc chắn chưa được gửi” và “kết quả gửi chưa biết”. Nếu manager gộp cả hai thành “thất bại” rồi gửi lại như một task mới, nó có thể tạo hai container cho một yêu cầu.

Ngay cả khi nhận response, manager cũng phải đọc đúng body, kiểm tra status và đóng <code>Response.Body</code>. Non-2xx status không tự làm <code>Client.Do</code> trả error. Một lỗi decode body không có nghĩa worker chưa thực hiện side effect; response là một quan sát riêng cần được diễn giải theo contract.

## 11. Một POST thành công chưa nói container đã chạy

Worker API nhận task rồi đặt lệnh vào queue; worker xử lý queue sau đó. Vì thế response từ worker chứng minh điều response contract cam kết—chẳng hạn task đã được chấp nhận—chứ không chứng minh runtime đã tạo container hay ứng dụng đã sẵn sàng. Sách nêu ba nguyên nhân có thể làm task không khởi chạy: image Docker không tồn tại, đĩa worker không còn chỗ để tải image, hoặc ứng dụng trong container lỗi, chẳng hạn thiếu biến môi trường bắt buộc.

Manager cần một tiến trình thứ hai sau dispatch: hỏi worker về task và cập nhật góc nhìn của mình. Chương 7 mô tả điều này rất rõ: task có thể lỗi vì image không tồn tại, disk đầy hoặc ứng dụng trong container không khởi động. Chỉ nhìn response POST là chưa đủ để kết luận task đang chạy.

Giữ tên trạng thái sát với sự thật: <code>Queued</code>, <code>Dispatched</code>/<code>Accepted</code>, <code>Starting</code>, <code>Running</code>, <code>Failed</code> có thể diễn tả các mốc khác nhau, nếu model của hệ thống cần chúng. Đừng nhảy từ “manager gọi HTTP thành công” thẳng sang “application healthy”.

## 12. Retry cần identity ổn định và cách chống trùng

RFC 9110 phân biệt method idempotent với non-idempotent. Client không nên tự động retry một request không idempotent chỉ vì connection lỗi, trừ khi có cách biết request chưa được áp dụng hoặc ứng dụng đã định nghĩa thao tác lặp có cùng tác dụng. Một lệnh POST tạo task thường cần thêm bảo vệ.

Dùng một task/event ID ổn định cho cùng yêu cầu. Worker có thể lưu khóa đó và trả lại kết quả đã biết khi nhận lại event trùng; manager có thể truy vấn theo ID sau kết quả mơ hồ trước khi quyết định gửi lại. Nếu hệ thống có database, unique constraint hoặc thao tác insert-if-absent có thể giúp biến “tạo task” thành idempotent ở ranh giới lưu trữ.

Đừng đổi ID khi retry cùng một yêu cầu. ID mới nói với worker rằng đây là task khác. Cũng đừng tuyên bố “exactly once” chỉ vì đã có ID: cần biết ID được lưu ở đâu, sống qua restart không, và side effect tới runtime được phối hợp thế nào.

## 13. UpdateTasks là vòng đối soát, nhưng bản mẫu còn mong manh

<code>UpdateTasks</code> hỏi từng worker endpoint <code>GET /tasks</code>, đọc danh sách task rồi chép state, start/finish time và container ID về Task DB của manager. Trong mô hình của sách, manager coi state worker báo là “state of the world” và dùng nó làm nguồn có thẩm quyền để cập nhật state mình lưu. Đây là giả định của bản mẫu; snapshot vẫn có thể cũ khi response đang truyền về, như mục tiếp theo phân tích.

Code mẫu có đường lỗi nguy hiểm: nếu <code>http.Get</code> trả error, nó log rồi vẫn truy cập <code>resp.StatusCode</code>, trong khi <code>resp</code> có thể nil. Nếu status khác 200, code log biến <code>err</code> thay vì status code rồi vẫn decode body. Lỗi decode cũng chỉ được log trước khi code tiếp tục vòng xử lý. Response body không được đóng. Gặp task worker báo mà manager không có trong Task DB, code <code>return</code> khỏi toàn bộ hàm, nên các task còn lại và worker tiếp theo không được cập nhật trong vòng đó.

Một vòng đối soát cần xử lý riêng lỗi từng worker và từng task, đóng body, giới hạn thời gian, rồi tiếp tục nơi an toàn. Ghi lỗi “worker unreachable” khác với ghi “worker không có task” hoặc “task đã dừng”.

## 14. Dữ liệu worker có thể cũ hơn quyết định của manager

Worker trả một snapshot lúc request được xử lý. Trong lúc response đang về, task có thể đã được dừng hoặc một request mới đã đổi trạng thái. Nếu nhiều lần polling chạy song song, response cũ đến sau response mới có thể ghi đè trạng thái mới hơn.

Để biết snapshot nào mới hơn, contract có thể mang generation/version, observedAt hoặc sequence riêng cho task. Manager chỉ áp dụng cập nhật nếu nó thuộc cùng task assignment và không cũ hơn version đang có. Cách chọn phụ thuộc hệ thống; timestamp đơn lẻ cũng có sai số clock và không phải lúc nào là thứ tự đáng tin nhất.

Trong sách, vòng cập nhật ngủ 15 giây để dễ quan sát. Khoảng đó tạo độ trễ xấp xỉ tối đa một chu kỳ trong trường hợp bình thường, cộng thời gian gọi API. Nó không phải cam kết real-time, và khi worker lỗi, retry/backoff/timeout cần policy riêng.

## 15. Queue và Event DB trong RAM không phải hệ thống bền vững

Chương 7 gọi manager là nền cho hệ thống khai báo desired state, nhưng implementation hiện tại lưu queue, Event DB và Task DB trong memory. Khi process dừng, pending request và trạng thái manager giữ biến mất. Chương này cũng chủ động nói chưa retry task lỗi; cơ chế phục hồi sẽ quay lại ở chương sau.

Mục 7.4 nói rõ giới hạn của lát cắt này: manager có thể chọn worker và gửi task, nhưng chưa xử lý lỗi; nó chỉ ghi nhận trạng thái trong Task DB. Hướng thiết kế dài hạn là hệ thống khai báo: người dùng nêu trạng thái mong muốn, manager cố gắng đưa hệ thống tới trạng thái đó. “Cố gắng” ở phiên bản đang học chỉ là một lần thử; sách hẹn quay lại các cách tăng resiliency ở Chương 9. Vì vậy queue nhận event, manager ghi trạng thái và worker nhận lệnh chưa đồng nghĩa hệ thống đã tự phục hồi nếu một bước thất bại.

Phần tổng kết ở pp.214–215 chốt nghĩa của hai map: Event DB giữ yêu cầu mong muốn (TaskEvent chứa cả Task), còn Task DB giữ trạng thái thực tế theo worker. Bản đầu chưa retry task thất bại; nó chỉ ghi nhận trạng thái rồi để Chương 9 quay lại vấn đề phục hồi. Vì cả hai map đều nằm trong RAM, “desired” và “observed” được phân biệt về vai trò nhưng chưa được lưu bền vững.

Vì vậy, bản mẫu dạy ta trách nhiệm cần có, không cung cấp durability hay recovery production. Muốn chịu restart, hệ thống phải ghi yêu cầu và tiến trình xử lý vào nơi bền vững, rồi khôi phục/đối soát với worker sau khi chạy lại. Muốn nhiều manager cùng chạy, còn cần leader/lease hoặc cách claim task đồng bộ, chứ không chỉ tạo thêm replica.

Event DB ở đây cũng là map theo ID, không phải append-only event log. Tên của biến không quyết định semantics. Hãy mô tả rõ dữ liệu được giữ bao lâu, được ghi bền vững chưa và có thể dựng lại state từ đâu.

## 16. API của manager là ranh giới với người dùng

Chương 8 đặt API manager giữa developer và hệ thống. Worker API chủ yếu nói chuyện với manager; manager API là nơi người dùng gửi lệnh, xem task và yêu cầu dừng task.

Mở đầu chương giải thích vì sao cần ranh giới này: manager đã có queue, scheduler và polling nhưng chưa cho developer một cách tương tác trực tiếp. Người dùng ở đây là developer muốn chạy ứng dụng mà không phải tự điều khiển hạ tầng vật lý hoặc máy ảo. API bọc các chức năng manager và đưa ra ba việc cơ bản: gửi task, xem danh sách task, dừng task; cấu trúc vẫn gồm handler, route và mux như API worker.

Figure 8.1 làm rõ đường gọi: developer nói chuyện với API server của manager; phần manager vừa xử lý yêu cầu người dùng vừa làm client gọi API server của một hoặc nhiều worker; worker mới thực hiện thao tác runtime. Vì thế Manager API là cổng vào của user, còn Worker API là cổng lệnh nội bộ. Manager điều phối qua HTTP chứ không trực tiếp chạy container.

Struct API của sách giữ địa chỉ, cổng, router và con trỏ tới Manager. Đây là adapter: nó sở hữu cấu hình HTTP và gọi manager, còn queue, scheduling và task state thuộc manager. Tách hai vai trò này giúp thay router/server mà không biến API struct thành nơi điều phối task.

Listing 8.1 cho thấy các field cụ thể: <code>Address string</code>, <code>Port int</code>, <code>Manager *Manager</code> và <code>Router *chi.Mux</code>. So với API worker, thay đổi trách nhiệm chính là con trỏ <code>Worker</code> được thay bằng <code>Manager</code>; địa chỉ, cổng và router giữ vai trò tương tự.

Ba route trong sách là:

| Method | Route | Ý định |
| --- | --- | --- |
| <code>GET</code> | <code>/tasks</code> | Xem task manager biết. |
| <code>POST</code> | <code>/tasks</code> | Yêu cầu tạo/chạy task. |
| <code>DELETE</code> | <code>/tasks/{taskID}</code> | Yêu cầu dừng task. |

Sách ví manager như reverse proxy vì manager nhận yêu cầu rồi phân phối task tới workers. Phép ví von giúp hình dung đường đi, nhưng manager không chỉ chuyển tiếp request nguyên xi: nó kiểm tra, ghi event, chọn worker và theo dõi kết quả. Đó là một API của control plane.

Manager và worker dùng cùng JSON để request/response không phải đổi qua lại nhiều format. Table 8.2 quy định GET <code>/tasks</code> không có request body, trả danh sách task và status 200; POST <code>/tasks</code> nhận JSON <code>TaskEvent</code>, bảng ghi 201 và không có response body; DELETE không có body và bảng ghi 204. Phần thực thi cần được đối chiếu thêm với Figure 8.2 và handler, vì hai nơi đó có response body ở POST.

## 17. Người gọi API manager cần quyền khác worker

Manager nhận request từ developer hoặc hệ thống bên ngoài; worker nhận lệnh từ manager. Hai ranh giới có caller, quyền và dữ liệu khác nhau. Không nên coi private network hoặc địa chỉ IP là danh tính đủ để cho phép tạo task.

API manager cần xác thực caller, kiểm tra caller có quyền trên task/tenant đó, giới hạn loại image và tài nguyên có thể yêu cầu, và ghi audit identity cho thao tác thay đổi. API worker cũng phải xác thực manager, nhưng không nhất thiết expose cùng một contract cho end user.

Danh sách worker là cấu hình/registry do hệ thống quản lý. Đừng cho client gửi tùy ý địa chỉ worker để manager gọi; điều đó có thể biến manager thành proxy gọi tới hệ thống nội bộ không được phép. Phần xác thực, phân quyền và hạn mức thuộc lớp API/service, không phải thuật toán round-robin.

## 18. Chọn 201 hay 202 theo điều manager đã làm

Bảng 8.2 ghi POST trả 201 nhưng không có body. Handler 8.2 lại encode Task vào response, và trace trang 232 cho thấy body JSON có task với <code>ContainerID</code> rỗng. Như vậy bảng, code và trace không cùng một contract.

Trace curl ở p232 còn cho response body dạng JSON nhưng header <code>Content-Type: text/plain; charset=utf-8</code>. Handler dùng JSON encoder mà không tự đặt content type cho POST, nên client nhận được body JSON nhưng header không mô tả đúng định dạng. Cần kiểm tra cả status, body lẫn header khi xác định contract.

Figure 8.2 đã cho thấy mâu thuẫn ngay ở phần overview: request POST mang JSON <code>TaskEvent</code>, response minh họa status 201 kèm một JSON <code>Task</code>, rồi GET trả danh sách task. Handler 8.2 cũng decode vào <code>TaskEvent</code>, gọi <code>DisallowUnknownFields</code>, trả JSON lỗi 400 nếu decode hỏng, rồi gọi <code>AddTask</code>, trả 201 và encode phần Task. Đây là thao tác nhận và xếp event vào queue; nó chưa chứng minh worker đã nhận hay task đã chạy. Ví dụ cũng chỉ decode một lần, chưa trình bày kiểm tra dữ liệu thừa sau JSON value hay validate ý nghĩa các field.

Ngoài ra, handler chỉ gọi <code>AddTask</code> để đưa event vào queue rồi trả response; <code>TaskDb</code> được cập nhật sau khi vòng dispatch xử lý. Ở thời điểm đó, container chưa được worker xác nhận. Theo RFC 9110, nếu server đã tạo task resource và có thể chỉ ra resource đó, <code>201 Created</code> có thể phù hợp. Nếu nó mới chấp nhận yêu cầu xử lý bất đồng bộ, <code>202 Accepted</code> diễn đạt chính xác hơn và nên có cách tra trạng thái.

Điều quyết định không phải status nào “nghe hay”, mà là contract manager thực hiện điều gì trước khi trả response. Độ bền sau restart là một cam kết riêng: nếu queue chỉ ở RAM, hãy nói rõ task có thể mất khi process dừng. Dù chọn status nào, body cũng không được làm client hiểu task đã chạy khi nó mới đang chờ.

## 19. DELETE trong code thực chất là lệnh stop bất đồng bộ

Handler manager nhận DELETE, tìm task, tạo một TaskEvent mới với state <code>Completed</code>, thêm event vào queue rồi trả <code>204</code>. Manager chưa gọi worker stop trong request đó; goroutine xử lý queue sẽ gửi lệnh tới worker sau. Nếu cùng field <code>State</code> còn được hiểu là trạng thái thực tế, gán <code>Completed</code> ở đây báo hoàn tất sớm hơn tác dụng thật.

Listing 8.5 cho thấy đường đi cụ thể: lấy <code>taskID</code> từ URL, tìm task trong <code>TaskDb</code>, sao chép task, đổi state trên bản sao thành <code>Completed</code>, bọc nó trong <code>TaskEvent</code> mới rồi gọi <code>AddTask</code>. Handler không sửa trực tiếp task gốc; manager xử lý event sau khi request kết thúc. Vì vậy <code>204</code> ở đây chỉ được phát ra sau khi event được đưa vào queue, không phải sau khi worker xác nhận task đã dừng.

Về semantics, request đang biểu đạt “hãy dừng task”, chứ không nhất thiết xóa task resource hay lịch sử của nó. Có thể dùng <code>POST /tasks/{id}/stop</code> hoặc cập nhật desired state nếu muốn giữ resource và lịch sử. Nếu vẫn dùng DELETE, cần định nghĩa rõ resource nào bị xóa và điều gì được giữ.

<code>204 No Content</code> nói thao tác đã được áp dụng. Nếu manager chỉ nhận lệnh và việc dừng còn chờ queue/worker, <code>202</code> hoặc operation resource phù hợp hơn. DELETE được định nghĩa idempotent theo tác dụng dự định, nhưng handler mẫu tạo UUID event mới mỗi lần gọi; retry vẫn có thể thêm nhiều stop event và log. Một response thành công ở tầng manager không nên khẳng định container đã dừng khi manager chưa biết điều đó.

Trace p234 cho thấy DELETE trả 204 trước khi log báo event được lấy khỏi queue, state chuyển từ 2 sang 3 và container được dừng/xóa. Đây là ví dụ cụ thể rằng response xác nhận API nhận lệnh, còn side effect xảy ra sau. Trong các đoạn output, ContainerID GET bắt đầu bằng <code>428115c14a41</code>, nhưng log stop ghi <code>442a439de</code>; <code>docker ps</code> sau đó rỗng, song sách không giải thích vì sao hai ID khác nhau. Không nên ghép chúng thành cùng một container ID đã được xác minh.

## 20. Handler phải dừng sau lỗi, không được tiếp tục ghi response

Handler dừng task trong Chương 8 lặp lại các lỗi của worker handler ở W104: ID rỗng thì ghi 400 nhưng không return; UUID parse bỏ qua error; task không tồn tại thì ghi 404 nhưng vẫn dereference pointer; sau đó còn định ghi 204. Lỗi này vừa có thể panic, vừa làm status/body không còn nhất quán.

Trong Listing 8.5, cả nhánh ID rỗng lẫn nhánh không tìm thấy task đều thiếu <code>return</code>. Sau nhánh đầu, code vẫn parse chuỗi rỗng và tra map bằng UUID nhận được; sau nhánh thứ hai, <code>taskToStop</code> vẫn nil nhưng bị dereference khi tạo bản sao. Nếu response đã được commit với 400 hoặc 404, lần gọi <code>WriteHeader</code> sau đó không đổi được status đã gửi; đường chạy có thể kết thúc bằng panic thay vì response 204. <code>uuid.Parse</code> cũng bỏ qua lỗi, nên cần phân biệt ID sai định dạng với ID hợp lệ nhưng không tồn tại.

Luồng an toàn là: lấy path ID → parse và return nếu sai → kiểm tra task tồn tại/được caller sở hữu → tạo lệnh stop → ghi một response duy nhất. Nếu event được enqueue nhưng chưa dừng xong, trả contract asynchronous. Nếu enqueue thất bại, không nói request đã được nhận.

Handler còn phải giới hạn và validate JSON đầu vào, không để một event thiếu task ID hoặc có giá trị tài nguyên không hợp lệ đi vào queue. Bài worker API đã trình bày giới hạn body và decode; manager cần thêm kiểm tra identity, quyền, quota và idempotency cho người gọi bên ngoài.

## 21. GET /tasks cần snapshot ổn định, không trả con trỏ nội bộ

<code>GetTasks</code> trong sách duyệt map rồi trả slice chứa các con trỏ task nội bộ. Thứ tự duyệt map không phải thứ tự ổn định; đồng thời goroutine khác có thể cập nhật những object đó trong lúc handler đang JSON encode.

Listing 8.3 tạo slice rỗng, range qua <code>TaskDb</code>, thêm từng con trỏ task rồi trả slice; Listing 8.4 đặt <code>Content-Type: application/json</code>, ghi status 200 và encode kết quả. Tạo slice mới không tạo snapshot độc lập của các task: các phần tử vẫn trỏ vào object manager đang sở hữu.

Trong lần kiểm tra cuối chương, <code>GET /tasks</code> tới manager trả <code>200 OK</code>, <code>application/json</code> và <code>[]</code>. Slice được khởi tạo rỗng nên JSON là mảng rỗng, không phải <code>null</code>. Điều đó chỉ nói rằng <code>TaskDb</code> manager chưa có task ở thời điểm đọc; handler không kiểm tra trực tiếp queue hoặc worker. Listing 8.4 còn ghi status trước khi encode và bỏ qua lỗi encode, nên một lỗi ghi response cũng không được xử lý trong ví dụ.

Tạo DTO cho response, sao chép dữ liệu cần trả trong một snapshot nhất quán rồi encode sau khi nhả lock. Sắp xếp theo khóa ổn định hoặc cung cấp cursor nếu danh sách lớn. Chỉ đưa field người dùng được quyền xem; lỗi runtime, command hay metadata nội bộ có thể nhạy cảm.

GET phải trả cái manager đang biết, kèm trạng thái rõ ràng và thời điểm quan sát nếu hữu ích. Nó không nên giả vờ là một ảnh chụp tức thời, đồng bộ của mọi worker nếu dữ liệu được cập nhật bằng polling.

## 22. Client manager gọi worker cần timeout, context và đóng body

Code sách dùng hàm tiện ích <code>http.Post</code>/<code>http.Get</code>. Nó không đặt timeout theo request, không gắn context hủy công việc, và không đóng một số response body. Một worker không phản hồi có thể giữ vòng dispatch hoặc vòng polling chờ quá lâu; response không đóng làm mất khả năng tái sử dụng connection.

Trong Go hiện tại, nên dùng một <code>http.Client</code> dùng lại, giới hạn thời gian ở client hoặc request context, tạo request bằng <code>NewRequestWithContext</code>, kiểm tra lỗi trước khi đọc response, rồi luôn đóng body. Client trả response cho cả status không phải 2xx; ứng dụng phải tự đọc status và áp policy.

Timeout chỉ giới hạn thời gian caller chờ. Nó không rollback POST đã được worker nhận. Vì vậy, context giúp giới hạn tài nguyên và hủy lời gọi, còn idempotency/reconciliation mới xử lý được trạng thái dispatch mơ hồ.

## 23. Goroutine cần vòng đời và quyền sở hữu state

Chương 7/8 chạy worker, API, collector, <code>ProcessTasks</code>, <code>UpdateTasks</code> và vòng in task trong nhiều goroutine. Bản demo dùng vòng lặp vô hạn và <code>time.Sleep</code> để người đọc nhìn thấy thay đổi. Trong service thật, cần biết ai dừng mỗi goroutine, xử lý lỗi server ra sao và chờ các phần việc kết thúc thế nào.

Listing 7.11 khởi chạy <code>runTasks</code>, <code>CollectStats</code> và <code>api.Start</code> bằng ba goroutine; sau đó <code>main</code> tạo manager và gửi ba task theo một vòng lặp. Ở trang 210, sách thêm một goroutine chạy vô hạn: gọi <code>UpdateTasks</code>, rồi ngủ 15 giây để người đọc quan sát. Khoảng ngủ là nhịp trình diễn, không phải cam kết độ mới của dữ liệu hay cơ chế retry. Ví dụ cũng chưa chỉ ra cách hủy các goroutine, chờ chúng kết thúc hoặc xử lý lỗi trả về khi API server không khởi động được.

API handler có thể ghi queue/task map cùng lúc với dispatch/polling loop đọc hoặc sửa chúng. Hai goroutine cùng truy cập một biến, trong đó có ít nhất một ghi, mà không có đồng bộ thì là data race. Dùng một owner loop, mutex hoặc kiểu snapshot phù hợp; không trả pointer nội bộ rồi tiếp tục thay đổi sau khi nhả lock.

Ở ví dụ Chương 7, <code>UpdateTasks</code> có thể cập nhật Task DB trong khi handler hoặc luồng quan sát đọc các map. Nhiều goroutine có thể đọc map đồng thời nếu không có thao tác ghi; khi một goroutine ghi trong lúc goroutine khác đọc hoặc ghi, mọi truy cập liên quan cần được đồng bộ. <code>time.Sleep</code> chỉ làm chậm demo, không tạo quan hệ đồng bộ. Chọn một chủ sở hữu state, hoặc bảo vệ thao tác bằng lock/channel và chỉ đưa snapshot nhất quán ra ngoài.

Listing 7.14 cho thấy hai vòng vô hạn tách biệt: goroutine đầu log số worker, gọi <code>UpdateTasks</code>, rồi ngủ 15 giây; vòng chính duyệt <code>TaskDb</code>, in ID/state và ngủ 15 giây ngay trong vòng lặp của từng task. Vì vậy khoảng nghỉ nằm giữa từng dòng task, không phải sau khi in xong cả danh sách; nếu map rỗng, vòng in không có lệnh sleep nào. Đây là cách làm chậm chương trình để quan sát, không phải một scheduler hay cơ chế dừng dịch vụ.

Không giữ lock trong lúc gọi HTTP tới worker. Network có thể chậm; nếu giữ lock qua I/O, một worker treo sẽ chặn API người dùng và các cập nhật khác. Chụp input cần thiết dưới lock, gọi network bên ngoài lock, rồi áp kết quả nếu assignment/version còn hợp lệ.

Chương 8 gom các vòng nền thành method có tên: worker có <code>RunTasks</code>, manager có <code>ProcessTasks</code> gọi <code>SendWork</code> mỗi vòng và <code>UpdateTasks</code> gọi hàm cập nhật trạng thái rồi ngủ 15 giây. Listings 8.8–8.10 dùng vòng lặp vô hạn với nhịp ngủ 10 giây cho worker/dispatch và 15 giây cho polling; thời gian thực giữa hai lần chạy còn cộng thêm thời gian xử lý, nên đây không phải lịch chính xác. Việc đổi hàm nội bộ thành method giúp gom hành vi vào object, nhưng không thêm cách hủy loop.

Listing 8.7 gọi <code>http.ListenAndServe</code> mà bỏ qua error trả về; nếu bind cổng thất bại, API goroutine có thể thoát mà <code>main</code> không nhận được lỗi. Listing 8.11 cũng bỏ qua lỗi <code>strconv.Atoi</code> khi đọc bốn biến môi trường host/port. Giá trị port sai có thể âm thầm thành 0, khiến địa chỉ worker manager công bố không khớp với cổng listener thực tế. Bản mẫu chưa có context dừng, graceful shutdown, timeout cấu hình cho server hay kiểm tra startup.

## 24. Trace một task và xem thay đổi nào làm kết luận đổi

Listing 7.12 dựng danh sách chỉ có một worker bằng địa chỉ <code>host:port</code>, rồi gọi <code>manager.New</code>. Listing 7.13 tạo ba task tên <code>test-container-0</code> đến <code>test-container-2</code>, cùng image <code>strm/helloworld-http</code>. Mỗi task bắt đầu ở state <code>Scheduled</code>, còn event mang state <code>Running</code>; event biểu đạt yêu cầu xử lý, task là đối tượng manager theo dõi. Vòng lặp lần lượt gọi <code>AddTask</code> rồi <code>SendWork</code>. Vì chỉ có một worker, ví dụ này không thật sự kiểm tra khả năng phân phối giữa nhiều worker.

Đường đi có các mốc riêng: <code>AddTask</code> xếp event vào queue; <code>SendWork</code> chọn worker và gửi request; worker API nhận request rồi đưa nó vào queue của worker; một goroutine khác mới lấy task và gọi runtime; lần <code>UpdateTasks</code> sau đó mới kéo trạng thái worker về manager. Response 201 ở bước HTTP xác nhận worker đã nhận request vào queue, không xác nhận container đã chạy. Task vẫn có thể lỗi khi worker thực thi, chẳng hạn image không tồn tại hoặc máy thiếu dung lượng đĩa.

Manager và worker vì vậy có hai góc nhìn. Manager có thể xem việc của mình hoàn tất sau khi request tới API worker không báo lỗi; worker thì mới bắt đầu hoặc đang thực hiện thao tác thật. Manager cần hỏi lại worker để so khớp hai góc nhìn thay vì “gửi rồi quên”. Ví dụ gọi <code>UpdateTasks</code> theo chu kỳ 15 giây để quan sát sự thay đổi; nó chưa biến một lần gửi thất bại thành một lần chạy lại an toàn.

Sách chạy chương trình với <code>CUBE_HOST=localhost</code> và <code>CUBE_PORT=5555</code>. Log đầu cho thấy manager lấy event khỏi queue, worker API thêm task vào queue riêng, rồi các loop báo state. Sau đó một request <code>GET /tasks</code> tới worker có thể chưa thấy đủ ba task nếu được gọi quá sớm; khi ổn định, ví dụ trả ba task với state <code>2</code> và <code>ContainerID</code>. <code>docker ps</code> tiếp tục xác nhận ba container có tên <code>test-container-0</code> đến <code>test-container-2</code> đang ở trạng thái <code>Up</code>. Đây là bằng chứng container đang chạy tại lúc quan sát, không phải cam kết ứng dụng đã healthy.

Ở cuối Chương 8, chương trình khởi chạy worker API tại <code>localhost:5555</code> và manager API tại <code>localhost:5556</code> qua bốn biến <code>CUBE_WORKER_HOST</code>, <code>CUBE_WORKER_PORT</code>, <code>CUBE_MANAGER_HOST</code> và <code>CUBE_MANAGER_PORT</code>. <code>main</code> tạo worker, chạy <code>RunTasks</code>/<code>CollectStats</code>, tạo manager với địa chỉ worker, rồi chạy <code>ProcessTasks</code>, <code>UpdateTasks</code> và API manager. Các goroutine khởi động độc lập nên log có thể xen kẽ; thứ tự dòng log không phải thứ tự đảm bảo giữa mọi thành phần. Curl GET manager lúc chưa gửi task nhận <code>200</code> và <code>[]</code>, chứng minh route đang trả lời và danh sách manager đang rỗng tại thời điểm đó.

Các UUID trong log polling ở p212–213 không trùng với ID trong JSON của lần <code>GET /tasks</code>; sách không giải thích sự khác nhau này. Vì vậy hãy đọc các đoạn output như ví dụ quan sát riêng, không ghép UUID của chúng thành một trace nhất quán. Tên task, state, ContainerID và tên container mới là các trường giúp hiểu phần kiểm tra runtime.

**Điều kiện đổi:** worker thực sự nhận POST nhưng response bị mất. Manager thấy timeout. Nếu nó tạo event ID mới và gửi lại, worker có thể tạo task thứ hai. Nếu nó giữ cùng ID, tra trạng thái hoặc gửi lại theo một contract deduplicate, rồi đối soát worker trước khi xác nhận, nó có cơ hội hội tụ về một task.

Đây là trace suy luận từ code và boundaries, không phải kết quả chạy chương trình. Từ trace, ta biết POST tới manager, POST tới worker, container start và manager poll là bốn thời điểm riêng.

Trace riêng của Chương 8 làm rõ identity: JSON gửi ở p231–232 có UUID của <code>TaskEvent</code> là <code>6be4cb6b-…</code> và một UUID khác cho <code>Task</code> là <code>21b23589-…</code>. POST trả object Task với ID thứ hai, không phải event ID. Task ban đầu có State 1, event có State 2; sau polling, GET cho cùng Task ID ở State 2 và có ContainerID. Vậy Task ID định danh resource, Event ID định danh yêu cầu thay đổi; không nên dùng lẫn hai khóa khi thiết kế retry/deduplication.

Ví dụ còn có sai khác chưa được giải thích: POST body và response ghi tên <code>test-chapter-5</code>, nhưng GET tiếp theo trả <code>test-chapter-8</code> cho cùng Task ID. ContainerID trong GET có tiền tố khớp với dòng <code>docker ps</code>, nên có bằng chứng container đó đang Up tại lúc quan sát; tên task trong hai JSON vẫn không nhất quán.

## 25. Tự kiểm tra: status 201 đã đủ để báo task chạy chưa?

Manager trả <code>201</code> cho POST. Response có task ID nhưng chưa có ContainerID. Người dùng gửi GET ngay và nhận danh sách rỗng vì vòng <code>ProcessTasks</code> chưa đưa task từ queue vào Task DB.

Có thể nói API đã nhận request theo cách code đang vận hành; chưa thể nói worker đã nhận, container đã tạo hay ứng dụng đã sẵn sàng. Contract tốt nên tạo một task/operation resource có ID và trạng thái pending trước khi trả, hoặc trả <code>202</code> kèm đường dẫn theo dõi. GET tiếp theo phải nói rõ “chưa thấy trong snapshot”, “đang chờ dispatch” hay “worker chưa phản hồi”, thay vì làm người dùng tự đoán.

**Câu hỏi vận dụng:** Manager timeout khi POST tới worker. Có nên tạo task mới rồi thử lại không?

**Trả lời:** không. Timeout chỉ nói manager chưa nhận được kết quả đúng hạn; worker có thể đã nhận request. Giữ identity của lần yêu cầu, tra worker/manager state nếu có thể, rồi retry theo contract chống trùng hoặc để reconciliation xác định kết quả. Task được xác nhận thành công chỉ khi manager có bằng chứng phù hợp với mức cam kết API đã hứa.

## 26. Những gì sách xây và những gì còn ở phía sau

Hai chương dựng một lát cắt dễ quan sát: manager khởi tạo queue và các map, nhận event bằng <code>AddTask</code>, dùng round-robin, gửi task qua worker API, polling trạng thái và đưa các route người dùng tới manager. Chương 7 lắp worker và manager vào cùng chương trình, dùng log, <code>GET /tasks</code> và <code>docker ps</code> để quan sát các mốc từ event tới container. Vai trò của manager vẫn là hành chính: nó nhận yêu cầu, lưu desired state, chọn worker, chuyển task và hỏi worker về trạng thái; nó không trực tiếp chạy task.

Đó chưa phải một scheduler thông minh, một database bền vững, retry an toàn, leader election hay cơ chế tự phục hồi. Sách chọn thuật toán rất ngây thơ để có implementation chạy được với ít code; Chương 9 quay lại failure/resiliency và Chương 10 quay lại quyết định scheduler. Bài này không gán những khả năng chưa được xây vào implementation hiện tại.

Mô hình cần nhớ là: **event biểu đạt yêu cầu; manager điều phối; worker thực hiện; response có thể chỉ xác nhận một mốc; reconciliation so lại góc nhìn; retry cần identity và chống trùng.** Khi các mốc ấy được lưu và báo rõ, người dùng mới biết hệ thống đã nhận lệnh, đã phân công hay đã thực sự chạy task.

## Nguồn và phạm vi

Phần nền tảng được diễn giải từ <em>Build an Orchestrator in Go</em>, Chương 7–8, PDF pp.187–235. Các hình 7.1–7.2, 8.1–8.2, bảng 8.1–8.2, Listings 7.9–7.14 và 8.1–8.14, output chạy hai API, các response manager GET/POST/DELETE, JSON task và bảng <code>docker ps</code> đã được kiểm tra trực quan. Code mẫu được phân tích như implementation giáo dục; bài không tuyên bố đã chạy các ví dụ.
- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html) — semantics 201/202/204, DELETE và retry request không idempotent.
- [RFC 9457: Problem Details](https://www.rfc-editor.org/rfc/rfc9457.html) — contract lỗi HTTP có thể đọc bằng máy.
- [Go net/http](https://pkg.go.dev/net/http), [context](https://pkg.go.dev/context) — HTTP client, timeout, response body, request context và hủy công việc.
- [Go Memory Model](https://go.dev/ref/mem), [Go FAQ: map concurrency](https://go.dev/doc/faq#atomic_maps), [Go maps in action](https://go.dev/blog/maps) và [Data Race Detector](https://go.dev/doc/articles/race_detector) — đồng bộ giữa goroutine, truy cập map đồng thời và data race.

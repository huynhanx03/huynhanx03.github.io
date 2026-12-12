---
title: "API của worker và metrics: giao tiếp, quan sát, rồi mới quyết định"
category: "Go"
tags: ["golang", "orchestrator", "http-api", "metrics", "linux", "scheduling"]
description: "Theo request qua API worker, rồi đọc CPU, memory và disk như những phép đo có phạm vi, thời điểm và sai số."
updated: 2026-11-27
translationKey: "go/orchestrator-worker-api-and-metrics"
---

Manager muốn gửi một task tới worker, hỏi task đang ở trạng thái nào, rồi quyết định worker nào nên nhận task kế tiếp. Một HTTP response có thể nói request đã được nhận; nó chưa chắc chứng minh container đã chạy. Tương tự, một con số CPU vừa đọc có thể mô tả máy tại một thời điểm; nó chưa chắc nói worker còn bao nhiêu CPU để cấp cho task mới.

Bài này nối hai việc của worker: API là cách manager gửi lệnh và đọc trạng thái; metrics là bằng chứng worker gửi lại để manager cân nhắc vị trí chạy task. Ta sẽ theo một request từ đường dẫn đến queue, rồi đọc các phép đo Linux theo đúng đơn vị, thời điểm và phạm vi. Trong lúc đó, ta cũng kiểm tra các đoạn mẫu của sách: có lỗi ở cách trả HTTP status, xử lý task ID và tính phần trăm tài nguyên.

## 1. Manager cần một cánh cửa để gọi worker

Ở bài [worker và container runtime](/vi/notes/go/orchestrator-worker-and-container-runtime/), worker đã có queue, nơi lưu task và runtime để tạo hoặc dừng container. Nhưng những phần đó chưa giúp manager ở máy khác gọi được worker. Chương 5 bọc các thao tác này sau một HTTP API.

API trong sách có ba thao tác chính:

| Request | Việc manager muốn làm |
| --- | --- |
| <code>GET /tasks</code> | Hỏi worker đang biết những task nào. |
| <code>POST /tasks</code> | Gửi một task để worker xử lý. |
| <code>DELETE /tasks/{taskID}</code> | Yêu cầu worker dừng task đã biết. |

API không thay worker làm việc. Nó nhận và kiểm tra request ở mức giao thức, rồi gọi phần nghiệp vụ thích hợp hoặc đưa lệnh vào queue. Tách như vậy giúp ta thay cách nói HTTP mà không viết lại quy tắc vòng đời task; đồng thời cho phép worker xử lý task mà không giữ kết nối manager mở suốt thời gian.

Manager là client API; worker là server API. Hình 5.1 cho thấy manager gọi worker, còn worker tiếp tục gọi runtime. Hình 5.2 tách server HTTP, router, routes, handlers và worker. Hai hình cùng nhấn mạnh một đường biên: HTTP là cổng vào, không phải nơi chứa toàn bộ logic chạy task.

Trong phạm vi Chương 5, API đưa ba thao tác này ra mạng để manager ở máy khác gọi worker. “Request thành công” ở sơ đồ chỉ nói API nhận và xử lý được request theo contract; nó không tự chứng minh container đã chạy khỏe.

## 2. Một request đi qua router, handler rồi tới worker

Một request đi theo các bước:

1. HTTP server nhận bytes và tạo <code>http.Request</code>.
2. Router chọn handler theo method và path.
3. Handler đọc dữ liệu, kiểm tra cấu trúc và chuyển nó thành input ứng dụng hiểu.
4. Handler gọi service/worker hoặc thêm lệnh vào queue.
5. Server ghi status, header và response body.

Router giúp tìm đúng handler; handler chuyển đổi giao thức; service quyết định thao tác nào hợp lệ; worker thực hiện thay đổi lên task hoặc runtime. Handler nên ngắn ở phần điều phối nhưng vẫn phải chịu trách nhiệm kết thúc request đúng một lần, trả lỗi đúng một lần và không tiếp tục sau khi đã phát hiện request sai.

Sách dùng <code>chi</code> cho route có tham số như <code>/tasks/{taskID}</code>. Lý do phản ánh API của Go khi sách được viết: <code>http.ServeMux</code> khi đó chưa có wildcard theo từng path segment. Từ Go 1.22, ServeMux chuẩn hỗ trợ pattern có method và wildcard như <code>GET /tasks/{taskID}</code>; handler đọc giá trị bằng <code>r.PathValue("taskID")</code>. Vì vậy, route parameter không còn tự nó là lý do bắt buộc phải thêm router bên thứ ba. <code>chi</code> vẫn hữu ích nếu cần middleware, router lồng nhau hoặc khả năng định tuyến khác.

Listing 5.3 gom cấu hình và dependency vào <code>Api</code>: <code>Address string</code>, <code>Port int</code>, <code>Worker *worker</code> và <code>Router *chi.Mux</code>. Đây là object ghép các phần của server: địa chỉ/cổng để mở listener, worker để thực hiện thao tác và mux để phân phối request. Handler vẫn nhận kiểu chuẩn <code>http.ResponseWriter</code> và <code>*http.Request</code>; tuy vậy, field <code>*chi.Mux</code> khiến struct composition này phụ thuộc trực tiếp vào chi. Muốn đổi router mà không đổi phần lõi, có thể giữ ranh giới ở <code>http.Handler</code> hoặc chỉ đăng ký route tại composition root.


Listing 5.3 định nghĩa `Router *chi.Mux`. *Mux* là viết tắt của *multiplexer*, tức request router: nó nhận request rồi chuyển tới handler phù hợp. Đây là thành phần điều phối đường đi, không phải nơi chứa quy tắc task.

## 3. Route là hợp đồng có method, input và output

Bảng 5.1 ở p152 liệt kê ba route và mục đích của chúng; Table 5.2 ở p155 bổ sung request body, response body và status. <code>GET /stats</code> chỉ xuất hiện ở phần metrics của Chương 6, nên được ghi riêng trong bảng dưới để phân biệt phạm vi:

| Method và route | Request body | Response body | Status mẫu | Nguồn |
| --- | --- | --- | --- | --- |
| <code>GET /tasks</code> | Không | Danh sách task | <code>200</code> | Table 5.2, p155 |
| <code>POST /tasks</code> | JSON <code>TaskEvent</code> | Không theo Table 5.2 | <code>201</code> | Bảng p155; prose p152 nói có JSON body |
| <code>DELETE /tasks/{taskID}</code> | Không | Không | <code>204</code> | Table 5.2, p155 |
| <code>GET /stats</code> | Không | JSON metrics | <code>200</code> | API metrics ở Chương 6, không có trong Table 5.2 |

Đây là contract của ví dụ học tập. Khi xây API thật, hãy chốt cả điều bảng ngắn chưa nói: schema JSON, field bắt buộc, đơn vị, quyền gọi, lỗi có thể trả, cách phân trang danh sách và request nào có thể thử lại. Client và server phải cùng hiểu mỗi response đang khẳng định điều gì.

Một status code không thay cho body của resource. <code>200</code> có thể mang danh sách rỗng; <code>204</code> không có response body; <code>201</code> và <code>202</code> diễn tả hai thời điểm hoàn tất khác nhau. RFC 9110 định nghĩa các khác biệt này.


Code ở pp.157–160 nối ba route với ba handler cụ thể:

| Handler | Input | Việc trong listing | Response trong listing |
| --- | --- | --- | --- |
| `StartTaskHandler` | JSON `TaskEvent` | Decode, thêm `Task` lồng bên trong vào queue | `201`, rồi encode task thành JSON |
| `GetTasksHandler` | Không có body | Gọi `Worker.GetTasks()` | `200`, `application/json`, danh sách task |
| `StopTaskHandler` | `taskID` trong path | Parse UUID, tìm task, copy, đặt `Completed`, thêm vào queue | `204` |

Handler chỉ tiếp nhận hoặc đọc dữ liệu và điều phối. Lệnh chạy/dừng container nằm ở worker loop. Listing 5.4 thực tế ghi body cho POST, nên mâu thuẫn với Table 5.2 vẫn còn; code không tự giải quyết được contract đang bất nhất.

## 4. 201, 202 và 204 nói request đã đi tới đâu

Trong code chương 5, handler thêm task vào queue rồi trả <code>201 Created</code>. Worker xử lý queue ở goroutine khác, có thể chờ vòng polling kế tiếp mới gọi runtime. Vì vậy cần phân biệt ba mốc: worker nhận request, worker chấp nhận task để xử lý, và runtime đã thực sự tạo hoặc chạy container.

Theo RFC 9110, <code>201 Created</code> dùng khi request đã được thực hiện và tạo ra resource mới. Response thường chỉ ra resource đó, chẳng hạn qua <code>Location</code>. <code>202 Accepted</code> phù hợp khi server đã nhận lệnh nhưng xử lý chưa xong; response nên chỉ ra cách xem trạng thái công việc. Chọn status theo resource mà API đã thật sự tạo: nếu server đã tạo task resource bền vững ở trạng thái pending thì có thể trả <code>201</code>; nếu mới xếp lệnh vào hàng đợi thì <code>202</code> diễn đạt trung thực hơn.

Tương tự, handler sách xếp lệnh dừng vào queue rồi trả <code>204 No Content</code>. Nhưng <code>204</code> nói thao tác đã được áp dụng. Nếu container còn chạy và worker chỉ mới nhận lệnh dừng, hãy trả <code>202</code> hoặc tạo resource theo dõi operation. Trả <code>204</code> sau khi dừng thành công là hợp lý khi contract cam kết việc dừng đã hoàn tất.

Route <code>DELETE /tasks/{id}</code> còn cần một quyết định về nghĩa: xóa task resource, hay yêu cầu dừng tiến trình nhưng vẫn giữ lịch sử? Nếu cần giữ task và lịch sử, route biểu đạt lệnh như <code>POST /tasks/{id}/stop</code> có thể rõ hơn. Đây là quyết định contract; status code không tự sửa được sự nhập nhằng đó.

## 5. JSON là giao thức công khai, không phải bản dump của struct Go

Request <code>POST /tasks</code> trong sách mang một <code>TaskEvent</code>, trong đó có event ID, state và task. Handler giải mã JSON, lấy task bên trong rồi đưa task vào queue. <code>GET /tasks</code> lại serialize trực tiếp các task trong worker.

Listing 5.1 cho thấy hai lớp dữ liệu lồng nhau. Event ngoài có <code>ID</code> và <code>State</code>; object <code>Task</code> bên trong cũng có <code>ID</code>, <code>State</code>, <code>Name</code> và <code>Image</code>. Hai field cùng tên <code>State</code> thuộc hai đối tượng khác nhau, còn các state trong JSON mẫu được ghi bằng số. Client không nên phải đoán số đó nghĩa là gì: wire contract nên đặt tên ổn định, mô tả rõ từng enum và phân biệt trạng thái của event với trạng thái task.

JSON là contract giữa hai chương trình. Nếu API serialize thẳng model nội bộ, một lần đổi tên field, thay enum hoặc thêm dữ liệu riêng của worker có thể vô tình làm thay đổi giao thức. Nên có request/response DTO riêng, chỉ chứa dữ liệu client được phép gửi hoặc đọc. Model vẫn giữ dữ liệu thuần; service kiểm tra giá trị và áp dụng quy tắc. Trạng thái nên có biểu diễn ổn định, được tài liệu hóa, thay vì để client tự đoán số nguyên.

Sách có một chỗ chưa khớp ngay trong phần định nghĩa contract: prose sau Listing 5.1 ở p152 nói <code>POST</code> trả <code>201</code> cùng JSON representation của task, nhưng hàng POST trong Table 5.2 ở p155 ghi response body là <code>None</code>. Listing 5.4 ở block kế tiếp gọi encoder để ghi task vào response, trong khi trace <code>curl</code> p165 lại nói body rỗng. Đây là ba mô tả không thể cùng là một hành vi; note giữ nguyên khác biệt nguồn thay vì âm thầm chọn một. Khi thiết kế API, chốt schema và hành vi đã kiểm tra rồi đồng bộ code, bảng contract và ví dụ.

## 6. Decode xong mới validate và gọi nghiệp vụ

Listing 5.4 dùng <code>json.Decoder</code> và <code>DisallowUnknownFields</code>. Đây là bước tốt: nếu client gửi field không có trong struct đích, decoder báo lỗi thay vì âm thầm bỏ field đó. Nhưng decode thành công chỉ chứng minh JSON ánh xạ được vào kiểu Go; nó chưa chứng minh task có ID hợp lệ, image được phép chạy, CPU không âm hay request có đủ dữ liệu.

Một ranh giới nhận request nên giới hạn kích thước body, đọc đúng một JSON document, kiểm tra schema và validate input trước khi gọi service. Ví dụ dưới đây minh họa luồng; <code>validateStartTask</code> là quy tắc ứng dụng, không đặt trên struct dữ liệu:

~~~go
func decodeStartTask(w http.ResponseWriter, r *http.Request) (StartTaskRequest, error) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	defer r.Body.Close()

	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()

	var req StartTaskRequest
	if err := dec.Decode(&req); err != nil {
		return StartTaskRequest{}, err
	}

	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		return StartTaskRequest{}, errors.New("request must contain one JSON value")
	}
	if err := validateStartTask(req); err != nil {
		return StartTaskRequest{}, err
	}
	return req, nil
}
~~~

Giải mã lần hai phân biệt một document hợp lệ với một object hợp lệ rồi bị nối thêm JSON value khác. Giới hạn body ngăn client gửi đầu vào lớn ngoài dự kiến. Sau đó service vẫn phải kiểm tra điều kiện nghiệp vụ như image allowlist và mức tài nguyên được phép.

Nếu API cần cho phép field mới mà client cũ chưa biết, từ chối field lạ có thể làm nâng cấp khó hơn. Chọn strict hay permissive là chính sách tương thích; điều quan trọng là chọn có chủ ý và mô tả trong contract.


Listing 5.4 cho thấy thứ tự cụ thể: tạo decoder từ `r.Body`, bật `DisallowUnknownFields`, decode `TaskEvent`, rồi mới gọi `AddTask(te.Task)`. Nếu decode lỗi, code log, ghi status `400`, encode `ErrResponse` rồi return; response lỗi không đặt `Content-Type` trước khi ghi status. Nếu thành công, nó queue task trước, log, ghi `201`, rồi encode `te.Task`. Vì vậy code có body JSON trong khi Table 5.2 ghi `None`; p165 curl trace ở block kế tiếp lại nói body rỗng.

## 7. Handler lỗi phải dừng đúng chỗ

Listing 5.6 cho thấy mỗi lỗi cần kết thúc handler ngay. Nó kiểm tra path parameter, parse UUID rồi tra map; nhưng code in trong sách không dừng ở bất kỳ nhánh lỗi nào. Hậu quả của từng nhánh được theo dõi ngay dưới đây.

Request có ID sai vì thế không nhất thiết dừng ở status vừa ghi. Nó có thể tiếp tục tới lookup sai, giữ status đã gửi trước đó hoặc panic khi dereference task rỗng. Khi <code>ResponseWriter.WriteHeader</code> đã được gọi, không thể đổi status bằng lần gọi sau.

Luồng an toàn là parse → kiểm tra lỗi → lookup → kiểm tra có tồn tại → yêu cầu service dừng → trả đúng một response. Trả <code>400 Bad Request</code> cho path ID sai định dạng; trả <code>404 Not Found</code> khi ID hợp lệ nhưng worker không có task; chỉ trả success nếu lệnh dừng được chấp nhận theo contract. Không để panic hay stack trace lọt ra response.

Lỗi API có thể dùng format máy đọc được như <code>application/problem+json</code> theo RFC 9457. Status mô tả nhóm lỗi; body có thể cho biết loại lỗi, thông tin cụ thể và mã trace để client xử lý. Đừng trả nguyên lỗi nội bộ hoặc secret cho client.


Trong Listing 5.6, handler lấy chuỗi `taskID` bằng `chi.URLParam`, parse thành `uuid.UUID` vì `Db` dùng UUID làm map key, rồi kiểm tra map. Nhưng đoạn code sai ở các nhánh lỗi: ID rỗng chỉ ghi `400` rồi chạy tiếp; lỗi từ `uuid.Parse` bị bỏ qua; ID không có trong map chỉ ghi `404` rồi vẫn đọc pointer. Nếu pointer nil, đoạn log tiếp theo có thể panic. Cuối handler vẫn gọi `WriteHeader(204)`, nhưng status đã được ghi trước không thể đổi. Chú thích nói 400/404 “return”, trong khi listing thiếu các lệnh `return`.

Sách cũng giải thích vì sao phải copy task. `Db` giữ state hiện được biết qua pointer; queue giữ state mong muốn. Nếu sửa `taskToStop.State` trực tiếp, map cũng nhìn thấy `Completed` trước khi worker xử lý lệnh, nên `RunTask` có thể gặp một chuyển trạng thái không hợp lệ. Listing copy task, đổi state trên bản sao rồi enqueue. Cách này tránh sửa nhầm object hiện tại, nhưng không đồng bộ map trước các request đồng thời.

## 8. Đặt ranh giới dữ liệu trước khi trả task ra ngoài

<code>GET /tasks</code> trong sách trả danh sách có task ID, container ID, tên, trạng thái, image, tài nguyên, cổng và thời điểm. Một vài trường có zero value như thời điểm chưa từng được cập nhật. Client nhìn thấy field đó khó phân biệt “chưa biết”, “chưa xảy ra” và một thời điểm thật.

Listing 5.2 minh họa cụ thể object task có <code>ContainerID</code>, <code>Memory</code>, <code>Disk</code>, <code>ExposedPorts</code>, <code>PortBindings</code>, <code>RestartPolicy</code>, <code>StartTime</code> và <code>FinishTime</code>. Hai collection cổng bằng <code>null</code> trong ví dụ, còn timestamp chưa có giá trị được mã hóa thành <code>0001-01-01T00:00:00Z</code>. Đó là biểu diễn zero value từ kiểu nội bộ, không phải cách nói rõ ràng cho client rằng “chưa xảy ra”. DTO nên quyết định field nào vắng mặt, field nào nullable và trạng thái nào có tên ổn định.

Response DTO cần định nghĩa trạng thái task; thời điểm nào có thể vắng mặt; container ID xuất hiện sau bước nào; CPU và memory có đơn vị gì. Danh sách lớn còn cần giới hạn số dòng và cách lấy trang tiếp theo.

Thông tin task có thể nhạy cảm: lệnh, environment, đường dẫn, nội dung lỗi hoặc nhãn nội bộ có thể chứa secret. Chỉ đưa ra field manager cần, và gắn quyền truy cập với danh tính caller thay vì coi mạng riêng là xác thực. Tách field public khỏi model nội bộ giúp thay implementation ít gây breaking change cho client.

## 9. HTTP server cũng có vòng đời và giới hạn tài nguyên

Sách dùng <code>http.ListenAndServe</code> trực tiếp với địa chỉ từ environment. Cách ngắn này đủ để học route, nhưng bỏ qua xử lý lỗi server, timeout và shutdown. Dịch vụ chạy lâu cần cấu hình <code>http.Server</code> và dừng có trật tự khi process nhận tín hiệu dừng.

Timeout không thay thế nhau. <code>ReadHeaderTimeout</code> giới hạn thời gian đọc headers; giới hạn kích thước body cần xử lý riêng; <code>ReadTimeout</code> có thể giới hạn toàn bộ thời gian đọc request, gồm body; <code>IdleTimeout</code> giới hạn kết nối keep-alive không có request. <code>MaxHeaderBytes</code> chỉ giới hạn headers, không giới hạn body. Go có <code>Server.Shutdown(ctx)</code> để đóng listener và chờ request đang chạy hoàn tất tới khi context hết hạn; handler dài vẫn cần tự tôn trọng context và deadline.

Manager là caller duy nhất theo mô hình học tập của sách, nhưng nếu worker lắng nghe trên network thì endpoint có thể nhận request từ bên khác. Bind đúng interface, xác thực caller, đặt TLS hoặc mTLS phù hợp và kiểm tra quyền cho từng thao tác. Đây là trách nhiệm của ranh giới API, không phải của router.


Trong Listings 5.7–5.8, `initRouter()` tạo router và nối `POST /tasks/`, `GET /tasks/`, `DELETE /tasks/{taskID}/` với các handler. `Api.Start()` gọi phần khởi tạo route rồi chạy `http.ListenAndServe(fmt.Sprintf("%s:%d", Address, Port), Router)`. Prose dẫn `initRouter` về Listing 5.4, nhưng hàm đó nằm ở Listing 5.7. Listing 5.8 bỏ qua lỗi trả về từ `ListenAndServe`, còn `Start()` không trả lỗi để `main` xử lý.

## 10. Đọc task đồng thời với lúc worker cập nhật nó

Handler API chạy đồng thời với goroutine xử lý queue. <code>GET /tasks</code> đọc task map, còn worker có thể cập nhật map hoặc task mà map đang trỏ tới. Nếu đọc và ghi cùng dữ liệu mà không đồng bộ, chương trình có data race hoặc trả một trạng thái ghép từ hai thời điểm khác nhau.

Một cách là lấy snapshot dưới <code>RWMutex</code>: lock, sao chép field cần trả ra DTO, unlock, rồi mới JSON encode. Không giữ lock trong lúc gọi Docker hay ghi network; chờ I/O lâu dưới lock có thể chặn worker và request khác. Nếu snapshot phức tạp, lưu giá trị bất biến rồi thay bằng cơ chế đồng bộ phù hợp.

Contract có cần danh sách nhất quán tại một thời điểm không? Với dashboard, snapshot xấp xỉ có thể đủ. Với quyết định cấp phát, manager còn phải kết hợp snapshot với reservation và trạng thái mới nhất.


Listing 5.9 đọc `CUBE_HOST` và `CUBE_PORT`, khởi tạo worker với queue và map, tạo `Api`, chạy `runTasks` trong goroutine rồi mở server. Lỗi chuyển `CUBE_PORT` bằng `strconv.Atoi` bị bỏ qua. Listing 5.10 là vòng lặp vô hạn: kiểm tra `Queue.Len()`, gọi `RunTask()` nếu có task, chỉ log lỗi nếu kết quả lỗi, rồi luôn ngủ 10 giây. Khoảng ngủ làm demo dễ theo dõi, nhưng tạo polling delay gần một chu kỳ; đây không phải chờ theo tín hiệu, retry hay backoff. Mã chưa cho thấy cách hủy goroutine, dừng nhận request hoặc chờ task đang chạy khi process đóng.

## 11. Metrics giúp manager đặt task, không chứng minh worker còn chỗ

Manager cần chọn worker đáp ứng nhu cầu CPU, memory và disk của task. Metrics giúp ước lượng tình hình hiện tại. Chương 6 dùng ví dụ người phục vụ nhà hàng: trước khi nhận thêm khách, cần biết từng khu đang bận đến đâu chứ không chỉ đếm số bàn.

Figure 6.1 đặt API, task database, task queue, runtime và metrics bên trong cùng một worker. API nhận task và đưa lệnh vào queue; worker cập nhật trạng thái, gọi runtime để chạy/dừng container, còn Metrics đọc tình hình host và task đang chạy rồi công bố qua API cho manager. Metrics là một nhánh quan sát của worker, không phải thành phần quyết định placement thay manager.

Ba trường <code>CPU</code>, <code>Memory</code> và <code>Disk</code> trong Task là nhu cầu người gửi khai báo. Chúng không phải số đo usage hiện thời và tự chúng cũng không đặt limit cho container. Nếu image lớn cần tải lúc khởi chạy, người gửi có thể dự trù thêm dung lượng cho bước đó. Ví dụ sách muốn worker thu thập CPU usage, tổng/khả dụng của memory và tổng/khả dụng của disk để manager so với yêu cầu.

Phép đo CPU/memory/disk là quan sát tại thời điểm lấy mẫu. Nó khác resource request của task, mức giới hạn runtime thực thi và phần tài nguyên manager đã hứa cho task khác. Nếu manager chỉ nhìn usage thấp rồi đồng thời nhận hai task mới, cả hai có thể cùng được xếp lên một worker theo cùng snapshot cũ.

Manager cần mô hình capacity: tài nguyên có thể cấp, reservation đã cấp, giới hạn runtime và biên an toàn. Metrics giúp phát hiện tải thực tế hoặc lệch dự kiến; chúng không phải khóa giữ chỗ và cũng không thay thế quyết định cấp phát.

## 12. Mỗi metric cần nói rõ nó quan sát điều gì

| Metric | Ý nghĩa gần đúng | Nguồn trong ví dụ sách |
| --- | --- | --- |
| Memory total | RAM kernel báo có thể dùng | <code>/proc/meminfo</code> |
| Memory available | Ước lượng RAM có thể cấp mà không cần swap | <code>/proc/meminfo</code> |
| CPU counters | Thời gian cộng dồn theo trạng thái CPU | <code>/proc/stat</code> |
| Load average | Task trong run queue (R) hoặc chờ disk I/O (D), lấy trung bình theo thời gian | <code>/proc/loadavg</code> |
| Disk total/free/used | Dung lượng filesystem tại một đường dẫn | syscall đọc filesystem |
| Task count | Số task worker đang đếm | Trạng thái nội bộ worker |

Không có một “CPU percent” hay “memory free” đúng cho mọi mục tiêu. CPU host khác CPU của task; RAM toàn máy khác giới hạn cgroup của container; filesystem gốc khác filesystem chứa Docker data. Tên, đơn vị, scope, thời điểm và cách lấy mẫu phải đi cùng con số.

## 13. <code>/proc</code> là cửa sổ đọc trạng thái kernel trên Linux

<code>/proc</code> là pseudo-filesystem: ta đọc file để quan sát trạng thái hệ thống, chứ không phải đọc dữ liệu thông thường trên đĩa. Sách dùng <code>goprocinfo</code> để parse một số định dạng:

- <code>/proc/meminfo</code> cho tổng memory và memory khả dụng.
- <code>/proc/stat</code> cho CPU counters cộng dồn.
- <code>/proc/loadavg</code> cho load average và số tiến trình runnable/existing.
- Disk được đọc qua syscall trên filesystem; không lấy từ ba file trên.

Các file này là giao diện kernel có cấu trúc và đơn vị riêng, không phải một DTO chung cho mọi nguồn. Ví dụ memory trong listing dùng kB; CPU là counter cộng dồn; load average là trung bình theo cửa sổ thời gian. <code>/proc</code> còn có <code>/proc/sys</code> để điều chỉnh một số tham số kernel, nhưng collector trong bài chỉ đọc số liệu.

Collector vì thế phụ thuộc Linux và phạm vi proc/filesystem mà process nhìn thấy. Nếu chương trình chạy trong container hoặc dưới cgroup limit, cần xác định dữ liệu biểu diễn host, process hay container. Parse được file không có nghĩa số đo đã đúng scope mà scheduler cần.

## 14. <code>MemAvailable</code> không giống <code>MemFree</code>

Kernel định nghĩa <code>MemTotal</code> là tổng RAM vật lý có thể dùng mà kernel ghi nhận, sau khi loại trừ một phần vùng dành riêng và mã kernel. <code>MemFree</code> là lượng RAM hiện chưa dùng. <code>MemAvailable</code> ước lượng lượng memory có thể dùng để bắt đầu ứng dụng mới mà không swap; kernel tính tới vùng nhớ free, page cache, phần slab có thể thu hồi và ngưỡng cấp phát an toàn. Vì vậy <code>MemAvailable</code> hữu ích hơn <code>MemFree</code> khi hỏi “hệ thống có thể cấp thêm khoảng bao nhiêu memory trong lúc này?”. Nó vẫn là ước lượng theo host, không phải cam kết chắc chắn cho một task hoặc cgroup.

Trong ví dụ, các giá trị <code>MemTotal</code> và <code>MemAvailable</code> của <code>/proc/meminfo</code> có đơn vị kB. Danh sách trường có thể khác theo kiến trúc/kernel; một số counter chồng lấn nên không cộng mọi dòng lại để suy ra tổng sử dụng.

Sách tính:

~~~text
MemUsedKb = MemTotal - MemAvailable
MemUsedPercent = MemAvailable / MemTotal
~~~

Dòng thứ hai không phải phần trăm memory đã dùng: nó là tỉ lệ khả dụng trên tổng, chưa nhân 100. Công thức gần với tỷ lệ đã dùng là:

~~~text
usedBytes = totalBytes - availableBytes
usedPercent = 100 × usedBytes / totalBytes
~~~

Ví dụ total là 32 GiB, available là 8 GiB thì used là 24 GiB, tức 75%. Công thức trong listing cho ra 0,25, tức phần còn khả dụng theo tỷ lệ, không phải 75%. Sách dùng kB cho memory; API có thể đổi sang bytes nhưng phải ghi rõ trong tên hoặc schema.

Nếu total bằng 0 hoặc dữ liệu không hợp lệ, không chia. Nếu collector lỗi rồi trả struct zero value, đừng hiểu “0 memory đang dùng” là một phép đo thật.

## 15. CPU usage cần hai lần đọc, không phải một con số tích lũy

Các trường trong dòng <code>cpu</code> của <code>/proc/stat</code> là bộ đếm thời gian từ lúc boot, tính theo USER_HZ (thường là 1/100 giây). Một lần đọc cho biết lịch sử cộng dồn; để ước lượng CPU bận trong khoảng vừa qua, cần lấy hiệu giữa hai lần đọc.

Giả sử bỏ qua một số trạng thái để dễ nhìn:

| Thời điểm | user | system | idle | Tổng |
| --- | ---: | ---: | ---: | ---: |
| <code>t₁</code> | 1.200 | 300 | 8.500 | 10.000 |
| <code>t₂</code> | 1.500 | 350 | 9.150 | 11.000 |
| Hiệu <code>t₂ - t₁</code> | 300 | 50 | 650 | 1.000 |

Dòng <code>cpu</code> đầu tiên gộp thời gian của các dòng <code>cpuN</code>; mỗi cột là bộ đếm cộng dồn từ lúc hệ thống khởi động. Kernel thường cung cấp các cột: <code>user</code>, <code>nice</code>, <code>system</code>, <code>idle</code>, <code>iowait</code>, <code>irq</code>, <code>softirq</code>, <code>steal</code>, <code>guest</code> và <code>guest_nice</code>. Vì vậy, CPU sample không phải một phần trăm đã có sẵn: ý nghĩa đúng phụ thuộc vào việc lấy chênh lệch nào và quy ước trạng thái nào.

Trong khoảng lấy mẫu, 350/1.000 đơn vị thuộc user hoặc system, nên usage gần đúng là 35%. Nếu dùng trực tiếp counters tại <code>t₂</code>, ta nhận 1.850/11.000 ≈ 16,8% — một tỷ lệ trung bình từ lúc boot, không phải tải của khoảng gần nhất.

Listing 6.9 dùng một snapshot rồi trả <code>(total-idle)/total</code>. Nó có hai vấn đề: đây là tỉ lệ tích lũy từ lúc boot thay vì hai-sample delta; và hàm mang tên “Percent” nhưng không nhân 100, nên kết quả gần 0–1. Collector thật còn cần xử lý counter reset/offline CPU và quyết định rõ cách tính <code>iowait</code>. Kernel cảnh báo <code>iowait</code> có thể giảm và không đáng tin trong một số điều kiện.

Listing 6.9 cộng <code>Idle</code> và <code>IOWait</code> vào nhóm idle; nhóm còn lại gồm <code>User</code>, <code>Nice</code>, <code>System</code>, <code>IRQ</code>, <code>SoftIRQ</code> và <code>Steal</code>. Nó tính từ một <code>CPUStat</code> hiện tại, không giữ mẫu trước để lấy delta. Vì vậy phép tính phản ánh tỉ lệ tích lũy từ lúc boot, không phải cửa sổ 15 giây vừa qua. Hàm tên <code>CpuUsage</code> nhưng trả tỉ lệ 0–1, chưa phải số phần trăm 0–100.

<code>CPUStatAll</code> dùng dòng tổng hợp <code>cpu</code>; dòng này cộng thời gian CPU của các lõi, nên phép tính không cho biết riêng từng lõi. Guest time đã nằm trong <code>user</code>/<code>nice</code> theo cách kernel tính counter; cộng <code>guest</code> lần nữa sẽ đếm trùng. Nếu cần giới hạn CPU container, counter toàn host không thay được counter trong cgroup.

## 16. Load average không phải CPU percentage

<code>/proc/loadavg</code> cho ba giá trị trung bình 1, 5 và 15 phút. Chúng ước lượng số task nằm trong run queue (state R) hoặc chờ disk I/O trong trạng thái không ngắt được (state D), không phải phần trăm CPU bận. Hai máy có load average bằng 4 nhưng số CPU khác nhau có thể chịu mức áp lực rất khác.

Hai giá trị tiếp theo như <code>2/180</code> lần lượt là số task hiện runnable và tổng số task; số cuối là PID mới nhất. Chúng thêm bối cảnh, nhưng không cho biết riêng task container nào gây tải.

Load average bổ sung góc nhìn về hàng chờ CPU/I/O; CPU usage đo tỷ lệ thời gian theo trạng thái ở một khoảng lấy mẫu. Chọn metric theo câu hỏi, không dùng chúng thay thế nhau.

## 17. Disk free là chỗ trống trên filesystem được hỏi

Ví dụ sách gọi <code>ReadDisk("/")</code> rồi trả <code>All</code>, <code>Free</code> và <code>Used</code>. Lời gọi hỏi filesystem chứa đúng đường dẫn <code>/</code>; kết quả là tổng dung lượng, phần free và used của filesystem đó. Nó không đọc các giá trị này từ <code>/proc/diskstats</code>, và cũng không tự đo tốc độ đọc/ghi, độ trễ hay IOPS. Đường dẫn khác có thể thuộc mount khác.

Container image, writable layer, log và volume có thể nằm ở mount khác với root filesystem của worker. Vì vậy “worker còn 100 GB free” chỉ hữu ích khi biết task data sẽ chiếm filesystem nào và phép đo có tính tới quota hay giới hạn runtime không.

CPU/memory cap và dung lượng đĩa cũng không phải cùng loại kiểm soát. Disk-space limit phụ thuộc cách lưu task, filesystem, quota hoặc runtime/storage driver. Trường <code>Disk</code> trong Task không tự tạo quota; phép đo free space cũng không thực thi quota.

## 18. Container có thể thấy host metrics nhưng bị giới hạn bởi cgroup

Figure 6.1 nói worker cung cấp số liệu về host machine và các task, nhưng không chỉ ra số liệu task được lấy từ counter nào hay có đọc cgroup hay không. Vì vậy ta không thể coi sơ đồ là bằng chứng rằng metric trong ví dụ đã được giới hạn theo từng container.

Trên cgroup v2, <code>memory.current</code> mô tả memory đang dùng trong cgroup và descendants; <code>memory.max</code> là giới hạn hard chính. <code>cpu.stat</code> có usage counters và throttling stats; <code>cpu.max</code> mô tả bandwidth tối đa theo chu kỳ. Đây là phần bổ sung từ tài liệu kernel, tách khỏi cơ chế mà Figure 6.1 của sách nêu.

Nếu worker chạy bên trong container, <code>/proc/meminfo</code> hoặc tổng CPU hệ thống có thể không diễn đạt đúng phần tài nguyên container được phép dùng. Khi đó collector cần nhận diện cgroup scope và kết hợp quota/usage. Nếu worker quản lý nhiều container trên host, manager có thể cần cả capacity host lẫn trạng thái từng cgroup task.

Metric API nên có <code>scope</code> như <code>host</code> hay <code>worker-container</code>, cùng timestamp và đơn vị. Con số đúng nhưng gắn sai phạm vi vẫn dẫn tới quyết định sai.

## 19. Thu thập định kỳ nghĩa là snapshot có tuổi

Sách gọi <code>GetStats</code> mỗi 15 giây, cập nhật <code>Worker.Stats</code> rồi để <code>GET /stats</code> encode giá trị đó. Nó cũng chép <code>TaskCount</code> từ worker vào snapshot. Số task không thay thế usage hoặc reservation: hai worker có cùng task count nhưng task cần lượng tài nguyên rất khác nhau. Response có thể cũ gần 15 giây, cộng thời gian đọc và xử lý.

Chu kỳ lấy mẫu là một đánh đổi. Lấy quá dày tăng I/O và chi phí; lấy quá thưa làm manager ra quyết định từ dữ liệu cũ. Ghi <code>sampledAt</code> để client tự tính tuổi; nếu collector bị treo, timestamp cũ cho biết snapshot đã stale.

Listing 6.12 chạy vòng lặp vô hạn: gọi <code>GetStats</code>, chép <code>TaskCount</code> vào snapshot rồi ngủ 15 giây. Chu kỳ là lựa chọn minh họa; sách nói hệ production có thể cần lấy dày hơn khi task đến liên tục. Log minh họa ở p184 lại ghi “Sleeping for 10 seconds”, không khớp với <code>time.Sleep(15 * time.Second)</code> trong listing. Khi nói về chu kỳ của ví dụ, lấy con số trong code làm chủ ý; ghi nhận output in ra đang lệch.

Trong code sách, goroutine collector ghi <code>Stats</code> trong khi handler có thể đọc cùng lúc. Cần đồng bộ: tạo snapshot giá trị bất biến, cập nhật dưới mutex hoặc atomic pointer phù hợp, rồi handler lấy bản sao nhất quán. Dùng ticker có thể hủy bằng context thay cho vòng vô hạn với <code>time.Sleep</code>; khi dừng process, collector cũng phải dừng.

## 20. Lỗi lấy metric phải khác với mức sử dụng bằng 0

Listing 6.11 cho thấy bốn helper đọc memory, disk, CPU và load average. Nếu đọc <code>/proc/meminfo</code>, filesystem <code>/</code>, <code>/proc/stat</code> hoặc <code>/proc/loadavg</code> thất bại, helper chỉ ghi log rồi trả struct zero value tương ứng. <code>GetStats</code> vẫn ghép các giá trị đó thành một <code>Stats</code>; lỗi không đi theo response dưới dạng error hay trạng thái từng metric.

Vì vậy API có thể trả <code>0 CPU</code>, <code>0 memory</code> hoặc disk rỗng dù collector thực sự lỗi. Manager có thể hiểu nhầm worker đang rảnh rồi tiếp tục xếp task. Một số zero value cũng có thể là kết quả hợp lệ; nếu không giữ riêng trạng thái đọc, hai trường hợp không phân biệt được.

Snapshot nên mang trạng thái đo: <code>sampledAt</code>, <code>valid</code> hoặc lỗi theo nhóm, và từng phần metric nếu một nguồn lỗi độc lập. Nếu memory đọc thành công nhưng disk lỗi, giữ memory hợp lệ và ghi disk unavailable thay vì biến cả worker thành worker “rảnh”.

Metric cũng có thể thiếu do quyền truy cập, file không tồn tại, platform khác, cgroup layout không nhận diện được hoặc đọc đúng lúc trạng thái đổi. Những trường hợp này cần biểu diễn là unknown, không phải zero.

## 21. Snapshot metric cũng cần response contract rõ ràng

Listing 6.13 đặt <code>Content-Type: application/json</code>, trả <code>200</code> rồi encode snapshot <code>Stats</code>. Listing 6.14 chỉ đăng ký route <code>GET /stats</code>; Table 6.1 cập nhật route table của worker và ghi response là JSON <code>Stats</code>, không có request body. Đây là giá trị cache gần nhất do collector tạo, không phải phép đọc <code>/proc</code> mới cho từng request. Response sách không có thời điểm lấy mẫu, tuổi snapshot, cửa sổ CPU hay trạng thái thành công riêng cho từng nhóm metric.

Một response bền hơn có thể mô tả:

~~~json
{
  "scope": "host",
  "sampledAt": "2026-11-01T10:15:00Z",
  "memory": {
    "totalBytes": 34359738368,
    "availableBytes": 8589934592,
    "usedPercent": 75
  },
  "cpu": {
    "usagePercent": 35,
    "windowMillis": 15000
  },
  "disk": {
    "mount": "/",
    "totalBytes": 1000000000000,
    "availableBytes": 800000000000
  }
}
~~~

Đây là ví dụ thiết kế, không phải output đã chạy. Field names nói đơn vị; <code>scope</code> nói đối tượng được đo; <code>sampledAt</code> và <code>windowMillis</code> cho biết snapshot mới đến đâu và CPU percent tính trong khoảng nào. Nếu một nhóm metric chưa có, response nên báo unknown/error thay vì giả thành 0.

Nếu worker có nhiều filesystem hoặc cgroup, một số đơn có thể là array kèm identity. Đừng nhét nhiều counter vào field “usage” rồi để client đoán.

## 22. Ví dụ: manager chọn worker từ snapshot và reservation

Giả sử một task cần 2 vCPU và 6 GiB memory. Manager có ba worker:

| Worker | CPU capacity / đã hứa | Memory allocatable / đã hứa | MemAvailable đo được | Tuổi snapshot |
| --- | ---: | ---: | ---: | ---: |
| A | 8 / 6 vCPU | 16 / 7 GiB | 9 GiB | 2 giây |
| B | 8 / 5 vCPU | 16 / 6 GiB | 10 GiB | 18 giây |
| C | 4 / 1 vCPU | 8 / 5 GiB | 5 GiB | 1 giây |

A còn đúng 2 vCPU và 9 GiB memory allocatable chưa hứa; phép đo <code>MemAvailable</code> cũng báo 9 GiB. B có đủ phần reservation nhưng snapshot đã 18 giây; C chỉ còn 3 GiB memory allocatable và <code>MemAvailable</code> là 5 GiB. Manager có thể loại C, làm mới số đo của B, rồi cân nhắc A nếu quota, safety margin và chính sách overcommit cho phép. Reservation trả lời phần nào đã hứa; metric cho biết áp lực thực tế, nên không được trừ hoặc cộng cùng một lượng hai lần.

Sau đó manager phải ghi reservation hoặc claim placement bằng cơ chế nhất quán. Nếu hai manager cùng đọc snapshot A và cùng chọn A trước khi ghi giữ chỗ, cả hai có thể cùng tin còn 2 vCPU. Quan sát metrics không làm thao tác cấp phát thành nguyên tử.

## 23. Theo request và response trong một lần chạy

Trace p164–168 cho thấy request và runtime không xảy ra cùng một lúc:

| Bước | Quan sát trong ví dụ | Điều có thể kết luận |
| --- | --- | --- |
| <code>GET /tasks</code> ban đầu | API trả <code>200</code>, JSON là <code>[]</code>; worker log “No tasks”, rồi ngủ 10 giây trước lần kiểm tra tiếp | HTTP server vẫn phục vụ request trong khi vòng xử lý task đang chờ. |
| <code>POST /tasks</code> | Manager gửi <code>TaskEvent</code> có một task lồng bên trong. Trace trả <code>201 Created</code> nhưng không có response body | Request được ghi nhận; trace thực tế không trả representation của task. |
| Worker xử lý task | API log đã thêm task; worker lấy nó khỏi queue, kéo image rồi tiếp tục vòng polling | Handler không trực tiếp khởi động container; worker thực hiện phần side effect sau đó. |
| <code>GET /tasks</code> tiếp theo | Task xuất hiện với <code>State: 2</code> và <code>ContainerID</code>; <code>docker ps</code> cũng cho thấy container đang chạy | Bằng chứng đến từ hai nơi: API state và runtime. Chúng không được cập nhật trong cùng một thao tác nguyên tử. |
| <code>DELETE /tasks/{id}</code> | Client nhận <code>204 No Content</code>; sau đó worker mới nhận lệnh trong queue, dừng rồi xóa container | Response được gửi trước khi side effect hoàn tất. |
| <code>GET /tasks</code> sau khi dừng | Task vẫn còn trong danh sách với <code>State: 3</code> và <code>FinishTime</code> đã có giá trị | Dừng container không đồng nghĩa xóa task khỏi API; danh sách còn đóng vai trò lịch sử trong ví dụ. |

Có hai chi tiết nguồn cần giữ rõ. Thứ nhất, response POST trên p165 có body rỗng, dù prose p152 và Listing 5.4 mô tả việc trả JSON của task; Table 5.2 p155 cũng ghi body là <code>None</code>. Vì vậy ví dụ chạy củng cố một phần mâu thuẫn, chứ không làm contract nhất quán. Thứ hai, lần GET khi container đang chạy vẫn hiển thị <code>StartTime</code> bằng zero value, cùng một số trường tài nguyên/port rỗng; không nên xem JSON minh họa đó là bản trạng thái runtime hoàn chỉnh.

Trace còn cho thấy <code>204</code> được gửi ngay sau khi lệnh dừng được xếp vào queue, trước log dừng/xóa container. Theo contract HTTP, nếu server chỉ mới chấp nhận xử lý bất đồng bộ thì <code>202 Accepted</code> diễn đạt chính xác hơn; muốn dùng <code>204</code> cần đợi thao tác được hoàn tất theo ý nghĩa đã cam kết. Thiết kế cũng cần nói task được giữ lại bao lâu và client dùng task ID hay container ID ở từng endpoint.

Chương 5 kết lại bằng ranh giới này: API bọc chức năng worker, ghép route với handler và đưa lệnh vào queue; nó không tự chạy vòng đời container. Đây là trace một worker trong bài học, không phải bằng chứng về tính bền vững, phục hồi sau lỗi hay xử lý đồng thời an toàn.

Chương 6 thêm collector chạy định kỳ và endpoint <code>/stats</code>. Listing 6.15 khởi chạy vòng task và collector ở hai goroutine, rồi mở API; handler đọc snapshot gần nhất mà collector đã ghi. Phần chạy thử gọi <code>GET /stats</code> và trả các nhóm <code>MemStats</code>, <code>DiskStats</code>, <code>CpuStats</code>, <code>LoadStats</code> cùng <code>TaskCount</code>. Log mẫu lại ghi chu kỳ ngủ 10 giây dù Listing 6.12 đặt 15 giây.

Manager có thể gọi cùng worker API để xem task lẫn số liệu máy. Hai nguồn này vẫn khác độ mới: task state cập nhật theo queue; metrics cập nhật theo chu kỳ sampling. /stats cho biết lần đo gần nhất, nhưng ví dụ không mang timestamp để client tự xác định chính xác độ tuổi.

## 24. Đổi điều kiện để kiểm tra cách đọc metrics

Ở ví dụ trên, metrics B đã 18 giây tuổi. Giả sử collector gặp lỗi đọc <code>/proc/meminfo</code> nên code cũ trả struct zero value. Nếu manager thấy <code>available memory = 0</code>, nó có thể loại B như thể B thật sự hết memory. Nếu lỗi bị giấu và giá trị cũ trả về mà không có timestamp, manager có thể dùng dữ liệu stale như vừa đo.

Cách contract hóa tốt hơn là đánh dấu memory unavailable, ghi lỗi vào telemetry của worker và để policy manager chọn: bỏ qua B, yêu cầu snapshot mới, hoặc dùng reservation với độ tin cậy thấp hơn. Không diễn giải error thành 0 và không dùng snapshot cũ mà không biết tuổi.

**Tự kiểm tra:** task mới cần 2 CPU và 4 GiB. Worker có 2 CPU theo reservation ledger nhưng metric snapshot báo CPU usage thấp; sample đã 30 giây tuổi. Có thể kết luận worker còn đủ chỗ không?

**Trả lời:** chưa. Reservation ledger nói tài nguyên nào đã hứa; snapshot cũ chỉ cho biết phép đo trước đó. Cần kiểm tra capacity/quota thực thi và lấy dữ liệu đủ mới theo policy. Dù usage thấp, nếu đã hứa đủ 2 CPU cho task khác thì không thể cấp trùng chỉ dựa trên utilization. Khi cấp phát, manager cần cập nhật reservation nhất quán trước khi báo placement thành công.

## 25. Bốn ranh giới cần nhớ

- API đã nhận task có đồng nghĩa container đã chạy chưa? Không, nếu handler mới xếp lệnh vào queue.
- <code>204</code> có phù hợp khi worker mới nhận lệnh dừng chưa? Chưa; nó khẳng định hành động đã được áp dụng.
- Một lần đọc <code>/proc/stat</code> có cho CPU percentage của 15 giây gần nhất không? Không; cần delta của hai snapshot.
- <code>availableBytes</code> bằng 0 có luôn nghĩa worker hết memory không? Không; cần biết phép đo hợp lệ, scope và thời điểm.

Mô hình cần mang theo là: API biểu đạt trạng thái request; worker cập nhật task theo thời gian; metrics là snapshot có phạm vi và tuổi; scheduler kết hợp snapshot với reservation và runtime limits. Giữ từng ranh giới này rõ ràng để không biến một response hoặc con số thành lời hứa mà hệ thống chưa thực hiện.

## Nguồn và phạm vi

Phần nền tảng được diễn giải từ <em>Build an Orchestrator in Go</em>, Chương 5–6, PDF pp.148–186. Trang 186 mở đầu phần Manager và được giữ làm ranh giới chuyển tiếp sang W105. Sách dùng <code>chi</code>, <code>goprocinfo</code> và API Go/Docker ở thời điểm xuất bản; các điểm cần cập nhật theo semantics hiện tại được ghi rõ trong bài.

Riêng Chương 5, nguồn gồm pp.148–169: R0148 đọc pp.148–155, R0156 đọc pp.156–163 và R0164 đọc pp.164–169. Ba chặng bao quát Figures 5.1–5.2, Tables 5.1–5.2, Listings 5.1–5.10, phần struct Listing 5.3 kéo qua p156 và trace chạy thực tế. R0156 có ba bookmark cùng tám body-only locator; R0164 đọc bookmark Summary 0075 và đăng ký năm body-only locator cho idle/GET, POST, worker/runtime/GET, DELETE/stop và GET sau khi dừng. Trace p165 xác nhận response POST không có body; p167 cho thấy 204 được trả trước log stop/remove; p168 cho thấy task đã dừng vẫn còn trong danh sách. Không có figure, table hay footnote trong R0156/R0164.

Chương 6 được audit theo hai block: R0170 đọc pp.170–177; R0178 đọc pp.178–185; p186 mở phần Manager và thuộc R0186. R0170 bao quát Figure 6.1, Task resource requests, mục tiêu đo CPU/memory/disk, các file /proc và Listings 6.1–6.8. Bốn bookmark 0076–0079 và bảy body-only locator được đối chiếu; block không có bảng hay footnote. Listing 6.7 dùng MemAvailable / MemTotal cho MemUsedPercent, sai đại lượng và thiếu hệ số 100; note sửa thành tỉ lệ đã dùng.

R0178 bao quát Listings 6.9–6.15, Table 6.1, Figure 6.2, log chạy và JSON /stats. Ba bookmark 0080–0082 và các listing/figure/table/trace chưa có bookmark đã được phân loại. Ghi rõ CPU formula của sách dùng một counter tích lũy, trả tỉ lệ 0–1 và gộp iowait với idle; helper che lỗi đọc bằng zero value; collector ngủ 15 giây trong code nhưng output ghi 10; endpoint trả snapshot JSON 200 không có timestamp hay trạng thái lỗi metric. Figure 6.2 cho thấy worker API nối với goprocinfo và /proc. Cgroup v2 vẫn là phần mở rộng từ tài liệu kernel, không phải cơ chế thể hiện trong hai figure của sách.

- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html) — ngữ nghĩa 201, 202, 204.
- [RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457.html) — format lỗi có thể đọc bằng máy.
- [Go net/http](https://pkg.go.dev/net/http) và [Go encoding/json](https://pkg.go.dev/encoding/json) — handler, server timeout/shutdown, body limit và decoder.
- [Go 1.22 release notes](https://go.dev/doc/go1.22) và [Routing Enhancements for Go 1.22](https://go.dev/blog/routing-enhancements) — method patterns, path wildcards và <code>Request.PathValue</code> trong <code>net/http</code>.
- [go-chi/chi](https://github.com/go-chi/chi) — route parameters và tương thích <code>net/http</code>.
- [Linux /proc documentation](https://docs.kernel.org/filesystems/proc.html) — tài liệu kernel hiện hành về <code>/proc/stat</code>, <code>/proc/meminfo</code>, CPU counters, <code>MemAvailable</code> và giới hạn diễn giải <code>iowait</code> (đã kiểm tra 27/11/2026).
- [Linux man-pages: <code>proc_loadavg(5)</code>](https://man7.org/linux/man-pages/man5/proc_loadavg.5.html) — các trạng thái R/D được tính vào ba giá trị load average và ý nghĩa của hai field còn lại.
- [Linux cgroup v2 documentation](https://docs.kernel.org/admin-guide/cgroup-v2.html) — memory/current/max và CPU usage/quota.


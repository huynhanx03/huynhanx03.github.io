---
title: "Lưu task bền vững và phục hồi sau crash"
category: "Go"
tags: ["golang", "orchestrator", "persistence", "bolt", "recovery"]
description: "Theo task và event từ map trong RAM đến BoltDB; hiểu giao diện Store, transaction, crash window, và vì sao dữ liệu còn trên đĩa chưa đồng nghĩa hệ thống đã phục hồi."
updated: 2026-11-27
translationKey: "go/orchestrator-persistence-and-crash-recovery"
---

Ở bài [Manager và điều phối task](/vi/notes/go/orchestrator-manager-and-dispatch/), manager giữ task, event và quan hệ task–worker trong map. Hãy hình dung manager đã nhận yêu cầu chạy task `T42`, gửi nó tới worker, rồi process bị dừng trước khi nhận kịp phản hồi. Nếu toàn bộ thông tin chỉ ở RAM, khi manager mở lại, nó không biết `T42` là gì, gửi cho worker nào, hoặc worker đã chạy nó chưa.

Chương này thay map bằng một giao diện `Store`, trước hết vẫn dùng map để giữ kiến trúc cũ dễ đổi, rồi thêm BoltDB làm kho key-value ghi ra file. Ta sẽ theo từng lần đọc và ghi để thấy dữ liệu nào sống qua restart, những lỗi nào còn có thể xảy ra, và phần nào cần một recovery protocol riêng.

## 1. Map trong RAM biến mất cùng process

`TaskDb` và `EventDb` ban đầu là map của Go. Chúng đọc nhanh và dễ dùng, nhưng chỉ tồn tại trong bộ nhớ của process. Khi worker hoặc manager khởi động lại, map mới được tạo rỗng; trạng thái cũ không tự quay lại.

Hệ quả không chỉ là trang trạng thái trống. Manager có thể không còn biết task nào cần dừng, worker nào sở hữu nó, hoặc yêu cầu nào đang chờ gửi. Worker có thể còn container thật nhưng map của worker không còn `ContainerID` để điều khiển. Dữ liệu mất làm cho các quyết định sau restart được đưa ra từ một bức tranh thiếu.

## 2. Lưu task phục vụ ba việc khác nhau

Sách nêu ba lý do cần kho dữ liệu: theo dõi trạng thái task, giúp quyết định scheduling và hỗ trợ task phục hồi sau lỗi. Các lý do này liên quan nhưng không đồng nhất.

Một bản ghi task giúp manager trả lời “task này đang ở trạng thái nào theo dữ liệu đã lưu?”. Dữ liệu capacity có thể giúp scheduler chọn worker. Dữ liệu task và event còn giúp một tiến trình mới biết cần kiểm tra gì sau khi process trước dừng.

Kho dữ liệu chỉ cung cấp thông tin còn lưu được. Nó không tự hỏi worker, khởi động container, phân xử hai manager cùng xử lý một event hay xác nhận task bên ngoài đã hoàn thành. Đó là phần logic của manager và recovery flow.

## 3. Persistence không tự động là recovery

**Persistence** nghĩa là trạng thái đã ghi có thể còn sau khi process kết thúc, trong phạm vi bảo đảm của storage và hệ điều hành. **Recovery** là quy trình khi khởi động lại: đọc ý định đã lưu, khám phá thực tế ở worker/runtime, đối chiếu khác biệt, rồi quyết định hành động tiếp theo.

Nếu database giữ `T42 = Scheduled`, điều đó cho ta biết manager đã lưu một trạng thái như vậy. Nó không chứng minh worker đã nhận POST, đã tạo container hay container còn chạy. Sau restart, cần so record đó với worker. Chỉ đọc file rồi đánh dấu mọi task là `Running` sẽ biến dữ liệu cũ thành một lời khẳng định chưa có bằng chứng.

## 4. Task record và event record trả lời hai câu hỏi

Task là thực thể mà người dùng muốn chạy: ID, cấu hình và trạng thái gần nhất mà manager biết. Task event diễn tả một yêu cầu hoặc chuyển trạng thái gắn với task, chẳng hạn “hãy chạy” hoặc “hãy dừng”.

Sách lưu task và event ở hai store riêng. Khi xử lý event, manager ghi event theo event ID; sau đó cập nhật bản task theo task ID. Tách hai loại dữ liệu giúp phân biệt “đã nhận yêu cầu” với “trạng thái hiện tại của task”.

Dù tên trường là `EventDb`, cách lưu theo key không tự biến nó thành event sourcing. Muốn dựng lại trạng thái bằng cách phát lại lịch sử, hệ thống cần quy ước event bất biến, thứ tự, schema, xử lý trùng và quy tắc replay. Chương này chủ yếu tạo nơi chứa event và task.

## 5. Store interface tách người dùng khỏi cấu trúc lưu trữ

Trước refactor, manager thao tác trực tiếp lên map: đọc `TaskDb[id]`, gán phần tử và duyệt map. Khi manager biết map, đổi sang SQLite hay file store sẽ buộc sửa logic manager.

Sách đặt bốn thao tác sau vào interface:

    type Store interface {
        Put(key string, value interface{}) error
        Get(key string) (interface{}, error)
        List() (interface{}, error)
        Count() (int, error)
    }

Manager và worker gọi cùng một contract. Phần triển khai quyết định dữ liệu nằm ở map hay file. Đây là ranh giới phụ thuộc: orchestration layer cần thao tác lưu trữ, nhưng không cần biết bucket BoltDB hay map được cài ra sao.

Interface này vẫn rất tổng quát. `interface{}` khiến lỗi kiểu chỉ lộ ra khi chạy; `List()` trả về giá trị không có kiểu cụ thể; `Get` dùng cùng một `error` cho “không tìm thấy” và lỗi storage. Ta sẽ thấy những điểm này trong các listing, rồi xem cách làm contract rõ hơn.

## 6. Vì sao interface không có Remove?

Sách giải thích kho task có thể là lịch sử, nên interface không bắt buộc xóa. Nhưng database thực tế sẽ tăng dần; maintenance hoặc retention có thể cần xóa dữ liệu cũ.

Hai nhu cầu cần được gọi tên riêng. Xóa một task khỏi màn hình người dùng không nhất thiết là xóa audit record. Có thể cần archive, TTL, retention theo trạng thái, hay xoá dữ liệu cá nhân theo chính sách. Nếu cho phép `Delete`, hãy xác định ai được xóa, bản ghi liên quan nào bị ảnh hưởng và liệu còn đủ thông tin để điều tra sự cố.

Không có `Remove` trong contract hiện tại là một lựa chọn đơn giản, không phải bằng chứng rằng task phải được giữ mãi hoặc hệ thống đã có cơ chế retention.

## 7. InMemoryTaskStore bọc map và kiểm tra kiểu

`InMemoryTaskStore` giữ `map[string]*task.Task`. Trong Listing 11.4, `Put` dùng assertion hai kết quả `t, ok := value.(*task.Task)`: sai kiểu thì trả error, đúng kiểu thì gán `Db[key] = t` và trả `nil`. `Get` dùng comma-ok để phân biệt key không có và key có, rồi trả task hoặc error.

Constructor `NewInMemoryTaskStore` khởi tạo `Db` bằng `make(map[string]*task.Task)`. Vì vậy store tạo qua constructor có thể ghi ngay. Nếu tạo bằng zero value `&InMemoryTaskStore{}`, `Db` vẫn nil; phép gán trong `Put` sẽ panic. Đây là lý do constructor không chỉ giúp viết gọn mà còn giữ invariant tối thiểu cho implementation.

Kiểm tra kiểu ở `Put` có ích vì interface nhận mọi giá trị. Dạng hai kết quả trong Listing 11.4 tránh panic khi caller truyền sai kiểu hoặc interface nil. Nhưng một typed nil `*task.Task` vẫn vượt qua assertion: listing không kiểm tra `t == nil`, nên có thể lưu key với giá trị nil và khiến `Get` báo key tồn tại dù không có task dùng được. Phần giải thích trong sách nói assertion cũng xác nhận value khác nil; điều đó không đúng với typed nil. Implementation cần quyết định rõ có chấp nhận task nil hay không.

Store vẫn phải quyết định hợp đồng cho key rỗng, key không khớp ID bên trong task, ghi đè và giá trị nil. Listing chỉ tập trung vào type assertion và lưu map; nó chưa xác định các quy tắc này.

## 8. Put, Get, List, Count cần có semantics nhất quán

Trong map store, `Put` ghi hoặc thay value ở key; `Get` dùng comma-ok và trả error nếu key vắng; `List` duyệt map, gom các `*task.Task` vào slice rồi trả slice cùng `nil` error; `Count` lấy `len(map)`. Listing 11.6 trả trực tiếp các pointer đang nằm trong map, không tạo bản sao. Thứ tự duyệt map không được cam kết; và dù chữ ký có error, bản memory `List` hiện tại không có nhánh nào trả lỗi. Khi chuyển backend, method cần giữ semantics mà caller dựa vào.

Figure 11.2 cho thấy đường ghi ở hai nơi: POST vào manager khiến manager gọi Store.Put; sau đó manager POST sang worker, và worker lại gọi Store.Put của mình. Hai record nằm ở hai store riêng. Hình cho thấy thứ tự yêu cầu và các HTTP 201 trong ví dụ, chứ không tạo một transaction chung cho hai lần ghi.

Figure 11.3 và Listing 11.5 cho thấy đường đọc: GET `/tasks/{taskID}` tới manager gọi `Get(key)`. Nếu key có trong map, method trả giá trị cùng `nil`; nếu thiếu, trả `nil` cùng error. Listing không định nghĩa error type riêng cho not-found, nên caller phải biết contract này để ánh xạ lỗi ra API phù hợp.

Listing 11.7 hiện thực `Count` bằng `len(i.Db)`. Với map, số phần tử có sẵn; không cần duyệt mọi task. Đây là đặc tính của implementation này, không phải cam kết rằng mọi persistent backend cũng đếm trong O(1).

Ví dụ, nếu `Get` trả error khi thiếu key, caller cần phân biệt lỗi “not found” với disk error. Có thể dùng sentinel error hoặc typed error để caller `errors.Is`/`errors.As`, thay vì so chuỗi. Với `Put`, contract nên nói đó là upsert hay insert-only; nếu ghi lại cùng key thì có thay dữ liệu không?

`List` cũng cần định nghĩa có trả snapshot không, thứ tự có ổn định không, và có phân trang không. Nếu backend memory trả thứ tự ngẫu nhiên còn backend file trả theo key, code gọi `List` không nên ngầm phụ thuộc vào thứ tự mà interface chưa cam kết.

## 9. Map store còn có giới hạn về đồng thời

Một map đơn giản không tự an toàn khi một goroutine ghi trong lúc goroutine khác đọc hoặc duyệt. Manager và worker của sách có các goroutine xử lý queue, polling và HTTP handler; nếu cùng truy cập store đồng thời, một map bọc trong interface vẫn có thể gây data race hoặc panic.

Interface không tự thêm khóa. Từng implementation phải bảo vệ truy cập hoặc quy định một owner duy nhất. Mutex quanh mỗi method có thể bảo vệ map, nhưng nếu cần cập nhật nhiều record cùng nhau, khóa từng method chưa tạo transaction cho cả chuỗi.

Danh sách trả ra cũng là slice các pointer tới task nội bộ. Caller sửa một task có thể vô tình đổi dữ liệu trong store mà không gọi `Put`; nếu có người khác đọc cùng lúc, vấn đề đồng bộ càng khó thấy. Có thể trả bản sao hoặc DTO snapshot theo contract.

## 10. TaskEvent store lặp lại cùng mô hình

`InMemoryTaskEventStore` cũng bọc map, lần này là `map[string]*task.TaskEvent`. `NewInMemoryTaskEventStore` tạo map bằng `make`; các method Put/Get/List/Count lặp lại cấu trúc của task store, đổi kiểu sang `*task.TaskEvent`. `List` cũng trả các pointer được giữ trong map và `nil` error. Assertion hai kết quả bắt lỗi sai kiểu, nhưng typed nil `*task.TaskEvent` vẫn cần được xử lý riêng nếu store không muốn giữ entry rỗng. Sách nói hai store gần như giống nhau và không triển khai lại từng dòng; Listing 11.8 cho thấy kiểu map, constructor và phần đầu của `Put`.

Chỉ manager dùng EventStore trong bài này; manager và worker đều dùng task store riêng. Do đó, một “task” có thể xuất hiện trong manager database và một file riêng của worker. Hai bản sao này không được tự đồng bộ: manager ghi task chưa đồng nghĩa worker đã ghi, và ghi ở worker chưa đồng nghĩa manager đã cập nhật.

Tách TaskStore và EventStore giúp ví dụ dễ theo dõi. Đổi lại, hai store có thể phát sinh lỗi độc lập và không có transaction chung để giữ chúng nhất quán.

## 11. Refactor manager để phụ thuộc Store

Sách đổi `Manager.TaskDb` và `Manager.EventDb` từ map sang `store.Store`. `New` nhận `workers`, `schedulerType` và `dbType`. Listing 11.9 tạo Manager với queue, worker list, hai map quan hệ task–worker, worker nodes và scheduler; `TaskDb`/`EventDb` không còn được khởi tạo trực tiếp trong struct literal. Sau đó constructor tạo hai biến `store.Store`, dùng `switch dbType` rồi gán chúng vào các field. Trang 334 hoàn tất nhánh `memory`: tạo `InMemoryTaskStore` và `InMemoryTaskEventStore`, rồi gán cả hai vào Manager. Ở bước này, sách mới trình bày nhánh đó; store bền vững được bổ sung sau.

Đây là cách tách rule khỏi implementation: manager quyết định khi nào lưu task, còn store quyết định cách lưu bytes hoặc map entries. Kiểu dữ liệu của task vẫn plain data; quy tắc chuyển trạng thái và điều phối tiếp tục thuộc manager/service.

Chọn implementation bằng string cũng tạo ra một biên lỗi. `switch` hiện chưa có `default`; nếu `dbType` không khớp nhánh được hỗ trợ, biến interface có thể vẫn nil. Constructor nên trả error khi cấu hình sai, thay vì để nil store gây panic ở lần gọi đầu tiên.

## 12. UpdateTasks phải kiểm tra cả lỗi lẫn kiểu trả về

`updateTasks` duyệt các task worker báo về và gọi `TaskDb.Get(t.ID.String())` cho từng task. Nếu `Get` trả error, code ghi log rồi `continue`, nên task đó không được cập nhật trong lượt này. Cùng nhánh xử lý đang gom cả “không tìm thấy” lẫn lỗi backend; muốn vận hành rõ ràng hơn, Store nên phân biệt lỗi not-found với lỗi đọc.

Giá trị trả về là `interface{}`, nên code dùng type assertion hai kết quả để lấy `*task.Task`. Assertion sai kiểu cũng được ghi log rồi bỏ qua task. Nó chỉ kiểm tra kiểu động: interface chứa typed-nil `*task.Task` vẫn cho `ok == true` và có thể gây panic khi code truy cập field.

Với task hợp lệ, code chỉ đổi `State` khi state worker báo khác state đang lưu; sau đó luôn chép `StartTime`, `FinishTime`, `ContainerID` và `HostPorts`. Listing 11.12 gọi `TaskDb.Put` để ghi lại task đã sửa, nhưng bỏ qua error. Vì vậy lỗi ghi có thể khiến vòng đối soát tiếp tục trong khi Manager vẫn giữ record cũ. Ghi log rồi xử lý task kế tiếp có thể phù hợp, nhưng một vòng đối soát hoàn chỉnh cần đếm lỗi và báo rõ kết quả từng phần.

## 13. SendWork ghi event và task qua nhiều bước

Trong `SendWork`, Manager lấy event khỏi `Pending` queue bằng `Dequeue`, ép kiểu sang `task.TaskEvent`, rồi gọi `EventDb.Put`. Nếu lần ghi event lỗi, code ghi log và return. Vì event đã bị lấy khỏi queue trước lần ghi, lỗi ở đây có thể làm event biến mất khỏi queue mà chưa được lưu; đoạn code này không đưa event trở lại hàng đợi.

Nếu ghi event thành công, Manager gọi `TaskDb.Get` theo ID của task. Lỗi đọc hoặc assertion sai kiểu đều được ghi log và làm `SendWork` return. Sau đó code đổi state task thành `Scheduled` và gọi `TaskDb.Put`, nhưng không kiểm tra error từ lần ghi này. Như vậy event và task được xử lý qua nhiều điểm lỗi độc lập; ở giai đoạn này chúng vẫn là store được chọn trong cấu hình, chưa thể kết luận `Put` đồng nghĩa dữ liệu đã bền qua restart.

Một `Put` cho từng store không gom các bước thành một transaction. Nếu bước sau lỗi, event có thể đã bị lấy khỏi queue hoặc được ghi riêng trong khi task chưa được cập nhật. Cần thiết kế trạng thái trung gian, retry và recovery tường minh; không nên suy rằng các lời gọi gần nhau là nguyên tử. Phần lưu event có kiểm tra lỗi, còn lần `TaskDb.Put` trong listing này thì không.

## 14. Worker cũng cần đi qua cùng abstraction

Listing 11.17 hoàn tất helper `worker.New(name, taskDbType)`: nó tạo Worker và queue, dùng `switch` để tạo `NewInMemoryTaskStore` cho nhánh `memory`, gán store vào `w.Db`, rồi trả Worker. Như ở Manager, listing chưa có nhánh `default`; một giá trị không nhận diện được có thể để `Db` nil. Ở giai đoạn này worker cũng mới chọn memory store.

`GetTasks` gọi `Db.List()`. Nếu có error, code ghi log và trả nil; nếu không, nó ép `interface{}` thành `[]*task.Task` bằng assertion một kết quả. Backend trả kiểu khác sẽ làm worker panic. `InspectTaskHandler` và `StopTaskHandler` cũng đổi map lookup sang `Db.Get`, vốn trả cả value lẫn error. Caller cần kiểm tra error và kiểu value trước khi dùng; đoạn thay đổi trong sách chủ yếu cho thấy ranh giới gọi Store.

Mỗi worker vẫn giữ store riêng. Cùng triển khai `store.Store` chỉ giúp thay cách lưu mà không đổi cách caller gọi; nó không làm Manager và Worker chia sẻ một file hay một transaction.

## 15. Vì sao runTask ghi rồi mới đọc lại?

Trước refactor, `runTask` lấy task khỏi queue, ép kiểu rồi tìm ID trong map; nếu không có thì tạo record. Với Store, `Get` trả error cả khi key chưa tồn tại lẫn khi backend gặp sự cố. Một nhánh `if err != nil { tạo task }` có thể che lỗi đọc thật và tiếp tục như thể record chỉ đang thiếu.

Listing 11.19 đổi thứ tự: worker `Put` task vừa lấy khỏi queue trước, kiểm tra error; sau đó `Get` lại record và cũng dừng nếu có lỗi. Cách này đảm bảo task được ghi trước khi phần sau dùng record, nhưng `Put` là upsert chứ không phải `CreateIfAbsent`: nếu cùng ID được xử lý đồng thời, lần ghi có thể ghi đè state đã cập nhật bởi lượt kia.

Cuối cùng, code ép kết quả `Get` thành `*task.Task` bằng assertion một kết quả. Backend trả kiểu khác sẽ panic; typed-nil pointer cũng qua được assertion nhưng có thể panic khi dereference. Thứ tự `Put` rồi `Get` làm rõ lỗi từng lời gọi, nhưng không tạo transaction cho toàn bộ vòng đời task.

## 16. Lưu trạng thái quanh tác động của Docker

Trong `StartTask`, worker gọi Docker `Run` trước. Nếu Docker báo lỗi, code đặt state `Failed`, gọi `Put`, rồi trả Docker result; nếu thành công, nó chép `ContainerID`, đặt `Running`, gọi `Put` rồi trả result. Cả hai lần ghi đều bỏ qua error. Container có thể đã chạy trong khi state `Running` không được lưu, hoặc lần cập nhật `Failed` cũng có thể mất.

`StopTask` gọi Docker `Stop`, rồi `Remove`. Hai lỗi được ghi log nhưng không dừng flow; code vẫn đặt `FinishTime`, đổi state sang `Completed` và gọi `Put` mà không kiểm tra error. Hàm trả về `removeResult`, không phải `stopResult`, nên Stop lỗi nhưng Remove thành công có thể được báo như thành công. Nếu container chưa dừng hoặc chưa bị xóa, record vẫn có thể ghi `Completed`.

`updateTasks` trước tiên gọi `Db.List`; lỗi thì log và return. Với từng task `Running`, worker gọi `InspectTask`. Nếu container không tồn tại, code đặt `Failed` và `Put`; nếu trạng thái container là `exited`, nó cũng đặt `Failed` và `Put`; sau đó chép host ports và gọi `Put` thêm lần nữa. Các error từ những lần ghi này đều bị bỏ qua. Đáng chú ý, nhánh `Container == nil` không `continue` hoặc return trước lần đọc `resp.Container.State.Status` kế tiếp, nên có thể dereference nil. Mỗi trạng thái Docker và bản ghi store vì thế cần được đối soát cẩn thận.

Các bước này chạm hai hệ thống: Docker runtime và store. Không có transaction chung để cùng commit hoặc rollback cả hai; ghi `Put` atomic bên trong một database cũng không biến `Docker.Run`/`Stop` thành một phần của transaction đó.

## 17. Refactor xong nhưng memory vẫn mất khi restart

Trong §11.7, main program tạo worker qua `worker.New(..., "memory")` và truyền `"memory"` cho `manager.New`. Chương trình khởi động, manager nhận task từ POST, chọn worker và worker nhận task; log minh họa các bước của demo, không phải bằng chứng về durability hay retry.

Kết luận của sách là refactor đã đưa manager và worker qua một datastore interface, nhưng cấu hình vẫn dùng memory. Nếu dừng rồi khởi động lại manager hoặc worker, process quên các task đã thấy. **Store interface** đổi ranh giới code; chỉ một implementation persistent mới ghi state để có thể phục hồi sau restart.

## 18. Vì sao sách chọn embedded key-value store?

Sách cân nhắc database chạy như server—PostgreSQL, MySQL, Cassandra, MongoDB—và database nhúng vào process. Với ứng dụng demo, embedded store tránh phải triển khai thêm một service và giao tiếp qua network.

Task trong ví dụ được tìm theo UUID. Mô hình `key → value` khớp với thao tác Put/Get hiện có nên sách chọn BoltDB, một thư viện key-value nhúng vào Go process. Lý do cụ thể ở đây là đường truy cập đã đơn giản: biết ID thì lấy hoặc ghi một task; demo không cần dựng thêm database server.

Cách sách gọi Cassandra và Redis là ví dụ key-value/NoSQL cần đọc như cách phân nhóm nhập môn, không phải định nghĩa chính xác mọi hệ. Cassandra mô tả mô hình của mình là **partitioned wide-column**; Redis là **data-structure server** với strings, hashes, lists, sets, sorted sets và nhiều kiểu khác. “NoSQL” cũng không đồng nghĩa với một data model duy nhất. Vì vậy hãy chọn theo access pattern, consistency, concurrency, operations và yêu cầu scale, không chỉ theo nhãn SQL/NoSQL. ([Apache Cassandra: Architecture overview](https://cassandra.apache.org/doc/latest/cassandra/architecture/overview.html), [Redis: Data types](https://redis.io/docs/latest/develop/data-types/))

Tên dependency trong sách là `github.com/boltdb/bolt`, cài bằng lệnh `go get` được in ở p351. Repository đó đã được archive; tác giả giới thiệu fork bbolt. Note giữ BoltDB khi giải thích listings và tách phần hiện trạng khỏi dependency lịch sử để người đọc không xem lệnh trong sách là lựa chọn hiện hành mặc định.

## 19. BoltDB tổ chức file, bucket và key

Database Bolt là một file. Bên trong, các bucket nhóm các cặp key/value; TaskStore dùng bucket `tasks`, còn EventStore dùng `events`. Task ID hoặc event ID thành key; value được mã hóa thành bytes trước khi ghi.

Listing 11.21 định nghĩa `TaskStore` với `Db *bolt.DB`, `DbFile string`, `FileMode os.FileMode` và `Bucket string`. Helper `NewTaskStore(file, mode, bucket)` mở file, giữ các cấu hình trong struct rồi chuẩn bị bucket. Worker nhận file theo tên, ví dụ `worker-1_tasks.db`; manager dùng `tasks.db` và `events.db`. Bucket giúp nhiều nhóm key/value cùng nằm trong một file, nhưng không tự tạo transaction chung giữa các bucket.

File local phù hợp với một process/host có quyền sở hữu file rõ ràng. Nó không tự thành storage dùng chung cho nhiều máy manager; file lock và semantics của embedded DB cần được tôn trọng. Dùng file network/shared giữa nhiều process không thể suy ra an toàn chỉ từ việc chúng cùng nhìn thấy một đường dẫn.

## 20. Mở database, tạo bucket và đóng file

`NewTaskStore(file, mode, bucket)` gọi `bolt.Open(file, mode, nil)`. Nếu Open lỗi, listing trả một error mới nhưng không bọc nguyên nhân gốc; caller không thể dùng `errors.Is`/`errors.As` để phân loại lỗi ban đầu. Nếu mở được, helper tạo `TaskStore`, gọi `CreateBucket()` rồi trả store.

`CreateBucket` dùng transaction ghi để tạo bucket. Helper trong sách bắt mọi error rồi log “bucket đã tồn tại” và vẫn trả store thành công. Nhưng error cũng có thể do file hoặc disk; nếu bỏ qua thì lỗi khởi tạo thật bị che. API bbolt hiện tại có `CreateBucketIfNotExists`, hoặc code có thể chỉ bỏ qua đúng `ErrBucketExists`.

Bolt giữ file mở để phục vụ các thao tác sau, nên store cần một lifecycle owner. Sách có `Close()` nhưng gọi `Db.Close()` rồi bỏ qua error. Dịch vụ thật nên đóng database khi shutdown và xử lý kết quả đóng; không nên mở nhiều handle cùng đường dẫn mà không hiểu file lock.

Trong bbolt hiện tại, database giữ exclusive file lock: process thứ hai mở cùng file có thể phải chờ process đang giữ lock đóng database. Nếu không muốn chờ vô hạn, cấu hình `Timeout` khi gọi `Open`. File lock giúp ngăn hai process ghi cùng file đồng thời; nó không thay thế một protocol điều phối giữa nhiều manager hoặc biến file dùng chung qua network thành database phân tán.

## 21. View và Update tạo ranh giới transaction

Bolt cung cấp read-write, read-only và batch read-write transactions; phần này chỉ dùng hai loại đầu. `View` mở transaction chỉ đọc: callback nhìn thấy snapshot nhất quán và không được sửa dữ liệu. `Update` mở transaction ghi; callback trả nil thì commit, trả error thì Bolt rollback transaction đó.

`Count` dùng `View`; `CreateBucket` và `Put` dùng `Update`. Mọi lỗi quan trọng bên trong closure phải được trả lên caller. Nếu callback chỉ log lỗi rồi trả nil, Bolt hiểu rằng transaction thành công và sẽ commit.

Transaction chỉ bao trùm các thao tác trong một `DB` transaction. TaskDb và EventDb của manager là file khác; worker lại có file riêng; Docker API nằm ngoài database. Do đó, transaction Bolt không gom các ghi giữa những file hay tác động bên ngoài thành một commit chung.

Trong bbolt hiện tại, có thể có nhiều transaction đọc đồng thời nhưng chỉ một transaction ghi tại một thời điểm. Các đối tượng transaction không thread-safe và phải đóng đúng vòng đời. Đây là giới hạn triển khai embedded store cần đưa vào quyết định concurrency.

Durability cũng phụ thuộc cấu hình và loại crash. Tài liệu bbolt mô tả commit mặc định ghi page dữ liệu, sync, rồi ghi metadata page và sync; tùy chọn `NoSync` bỏ các lần fsync và được cảnh báo là không an toàn cho sử dụng bình thường. Vì thế, “đã ghi vào file” không tự nói rõ mức chịu process crash, mất điện, lỗi thiết bị hay mất cả host; cần đọc đúng cấu hình và có backup/restore riêng.

## 22. Count phải dùng đúng bucket và truyền lỗi iteration

`TaskStore.Count` mở `View`, lấy bucket bằng tên cứng `"tasks"`, rồi dùng `ForEach` để tăng bộ đếm theo từng key. Tên cứng bỏ qua `t.Bucket`; nếu store dùng bucket khác, Count có thể đọc nhầm hoặc nhận bucket nil rồi panic. Code cũng bỏ qua error từ `ForEach`; caller có thể nhận count một phần mà tưởng đó là kết quả đầy đủ. Cần lấy bucket từ cấu hình, kiểm tra bucket nil, và trả lỗi iteration khỏi callback.

Count trong memory là O(1) nhờ `len(map)`. Count trong Bolt đi qua các key nên tốn thời gian theo số bản ghi. Nếu API status gọi Count thường xuyên trên kho lớn, cách tính này có thể trở thành công việc đáng kể.

Bất kể backend nào, `Count()` cần được định nghĩa có tính bucket nào và lỗi nào làm kết quả không đáng tin. Đừng đổi một lỗi đọc/iteration thành số 0—số 0 là kết quả dữ liệu, không phải “không đọc được”.

## 23. Put đổi task thành JSON rồi ghi bytes

Listing 11.24 mở `Update`, lấy bucket, ép `value` thành `*task.Task`, dùng `json.Marshal` để đổi task thành bytes, rồi gọi bucket `Put` với key và value bytes. Error từ Marshal hoặc Put được trả ra để transaction rollback.

Assertion `value.(*task.Task)` chỉ có một kết quả; caller truyền sai kiểu sẽ panic thay vì nhận error. Code cũng không kiểm tra bucket nil trước khi gọi `b.Put`, nên cấu hình bucket sai có thể gây panic. API bền vững nên kiểm tra kiểu và bucket rõ ràng trước khi ghi. Chọn key tùy ý còn có thể lưu task dưới một key không khớp `task.ID`.

JSON còn tạo một contract lưu trữ theo thời gian. Đổi tên field, đổi type hoặc thay cách encode có thể làm record cũ không khôi phục đúng như mong muốn. Hệ thống cần kiểm tra error khi đọc, version schema hoặc migration khi format thực sự thay đổi, và quyết định dữ liệu không tương thích được quarantine hay xử lý ra sao.

## 24. Get trả nil khi key thiếu, nhưng bucket vẫn cần được kiểm tra

`Bucket.Get(key)` không trả error riêng; key không tồn tại thì trả nil. Sách dùng điều đó để tạo lỗi “task not found”, rồi `json.Unmarshal` bytes sang `task.Task`. Phần dẫn vào Listing 11.25 ở p357 nói mẫu không kiểm tra error riêng từ `Bucket.Get`: key thiếu được biểu diễn bằng `nil`. `View` trả lỗi khi không bắt đầu được read transaction hoặc khi callback trả lỗi, chẳng hạn lỗi giải mã JSON; đó không phải error riêng do `Bucket.Get` trả về. Listing đầy đủ tiếp ở p358 và thuộc block R0358.

Code cần kiểm tra `tx.Bucket(t.Bucket)`: nếu bucket chưa được tạo hoặc tên sai, giá trị bucket là nil và dereference có thể panic. `View` truyền lỗi khởi tạo transaction hoặc lỗi do callback trả lên caller; `Bucket.Get` không cung cấp một error riêng để phân biệt key vắng với lỗi đọc cấp thấp. “Không thấy key” khác với “không mở được database”, nhưng API ở listing chưa mô tả đủ mọi lỗi I/O.

Trong bbolt, bytes trả về từ `Bucket.Get` chỉ có hiệu lực trong transaction đang mở và không được sửa trực tiếp. Listing giải mã JSON ngay bên trong callback `View`, nên thời gian sử dụng bytes nằm trong transaction; nếu muốn giữ raw bytes ra ngoài, cần copy trước khi callback kết thúc.

## 25. List cần truyền lỗi từ từng bản ghi

`TaskStore.List` lặp các cặp key/value, unmarshal từng value thành task rồi append vào slice. Việc đọc toàn bộ record giúp API trả task list, nhưng càng nhiều record thì transaction đọc và lượng bộ nhớ càng lớn.

Ở listing, callback có thể trả lỗi `json.Unmarshal`, nhưng kết quả `b.ForEach(...)` không được gán hoặc trả ra. Vì vậy một record JSON hỏng có thể làm dừng vòng lặp bên trong mà lỗi không tới `View`; caller có thể nhận danh sách thiếu cùng error nil. Ngoài ra, nil bucket cũng có thể panic. Listing khai báo `var tasks []*task.Task`, nên kho rỗng có thể trả slice nil; nếu slice được serialize thành JSON, `nil` thành `null` còn slice rỗng thành `[]`. API cần chọn rõ contract nào mình muốn.

Một bản List đáng tin cần trả lỗi iteration, giới hạn/paginate nếu dữ liệu lớn, và có quy tắc thứ tự. Map và Bolt không nhất thiết duyệt theo cùng thứ tự. Nếu client cần thứ tự ổn định, hãy sắp xếp theo khóa hoặc đưa ordering thành một phần của API.

## 26. EventStore gần giống TaskStore nhưng có lỗi riêng

`EventStore` lặp cấu trúc `TaskStore` nhưng ghi `task.TaskEvent` vào bucket `events`. `NewEventStore` mở file rồi tạo bucket; các method còn lại là Close, CreateBucket, Count, Put, Get và List. `Count` duyệt key trong bucket và trả `-1` khi transaction `View` lỗi; như Count của task, nó không truyền lỗi trả về từ `ForEach`.

`Put` ép `interface{}` thành `*task.TaskEvent` bằng assertion một kết quả nên sai kiểu sẽ panic; lỗi marshal và `Bucket.Put` được trả ra, riêng lỗi Put còn được log. `Get` phân biệt key thiếu qua `nil` và trả lỗi nếu JSON không giải mã được. `List` có cùng bẫy với TaskStore.List: callback trả lỗi decode nhưng caller bỏ qua kết quả `ForEach`, nên danh sách có thể thiếu mà lỗi ngoài cùng vẫn nil.

`NewEventStore` cũng log mọi lỗi tạo bucket như thể bucket đã tồn tại rồi vẫn trả store; `Close` bỏ qua lỗi đóng file. Đây là các hành vi của listing mẫu. Manager mở task file và event file riêng. Nếu file task đã mở nhưng mở event thất bại, constructor cần đóng handle đã có. Trong Listing 11.26, biến `err` từ lần tạo TaskStore được gán lại ở lần tạo EventStore; lỗi đầu tiên có thể bị che.

## 27. Chọn persistent store bằng cấu hình

Listing 11.26 thêm nhánh `"persistent"` trong `Manager.New`: manager mở `tasks.db` với bucket `tasks` và `events.db` với bucket `events`, đều dùng mode `0600`. Nhánh `memory` vẫn tạo hai map store. Worker chỉ cần task store, nên Listing 11.27 đặt tên file theo worker, dạng `<worker>_tasks.db`, và không mở event store. Main thay bốn giá trị `"memory"` thành `"persistent"` cho ba worker và manager.

Switch trong listing chỉ xử lý `memory` và `persistent`, không có `default`; `dbType` lạ có thể để store nil. Hai phép gán `ts, err = ...` rồi `es, err = ...` cũng ghi đè `err`; nếu mở task store lỗi nhưng lần mở event thành công, lỗi đầu có thể biến mất. Đây là lỗi của code in trong sách.

Sau khi chạy, sách liệt kê `tasks.db` và ba file worker, nhưng không liệt kê `events.db` dù nhánh manager vừa gọi `NewEventStore("events.db", ...)`. Hãy xem đây là chỗ không khớp giữa listing và output được mô tả; nếu dựng lại demo, kiểm tra thư mục chạy thực tế.

Đây là cách minh họa thay backend bằng constructor. Code mẫu chưa đưa filename, bucket, mode và open options ra cấu hình; chưa xác nhận file path an toàn; cũng chưa chỉ rõ ai đóng từng store lúc shutdown. Khi số worker tăng hoặc có nhiều môi trường, những chi tiết này cần thuộc cấu hình rõ ràng thay vì chuỗi hardcode.

File permission `0600` trên Unix cho phép owner đọc/ghi. Đây là quyền truy cập của file, không phải encryption, authentication hay backup. Quyền thực tế còn phụ thuộc user chạy process, umask, thư mục chứa file và môi trường triển khai.

## 28. Một dòng đã commit vẫn chỉ nói về một store

Giả sử sau khi [scheduler chọn worker](/vi/notes/go/orchestrator-scheduling-and-bin-packing/), `EventDb.Put(E9)` thành công và `TaskDb.Put(T42)` cũng thành công. Mỗi lệnh đã hoàn tất transaction riêng trong từng store. Điều đó chưa chứng minh cả chuỗi dispatch đã xong, cũng không tạo nguyên tử giữa hai file.

Sau crash, manager có thể tìm thấy event và task nhưng không có bằng chứng worker đã nhận POST. Hoặc worker đã ghi task riêng nhưng manager không nhận được response. Chương 11 đưa state qua restart; nó không xây transaction phân tán giữa manager, worker và container runtime.

Hai cấu trúc quan trọng vẫn chưa được lưu bền trong code sách: Pending queue và các map TaskWorkerMap/WorkerTaskMap. Nếu manager crash sau khi API enqueue event nhưng trước khi SendWork ghi EventDb, event còn trong RAM sẽ mất. Nếu crash sau khi đã ghi task nhưng trước/sau lúc dispatch, quan hệ task–worker trong map cũng mất; manager phải dựng lại từ worker hoặc bổ sung một bản ghi assignment bền vững. Vì thế file task/event giúp giữ dữ liệu đã ghi, nhưng không làm mọi request được chấp nhận trở thành durable.

Khi thiết kế, ghi lại điểm commit và chủ sở hữu của từng dữ liệu: task intent ở manager; worker task observation ở worker; runtime container state ở Docker. Recovery ghép các quan sát này lại thay vì chọn một bản ghi rồi coi nó là chân lý duy nhất.

## 29. Worked example: manager crash sau khi gửi task

Giả sử manager nhận task `T42`, chọn worker `W2`, lưu event `E9`, lưu task manager với trạng thái `Scheduled`, ghi quan hệ `T42 → W2`, rồi POST tới `W2`. Worker có thể lưu task và bắt đầu container. Manager process crash trước khi nhận hoặc lưu kết quả.

| Nơi quan sát sau restart | Có thể thấy gì | Điều chưa thể kết luận |
| --- | --- | --- |
| Manager task file | `T42` ở `Scheduled`, nếu Put đã commit | Worker đã nhận hay container đã chạy |
| Manager event file | `E9` đã được ghi | Event đã hoàn tất tới runtime |
| Worker `W2` file | Task `T42` có thể tồn tại | Container hiện còn sống; `ContainerID`/state đã lưu chỉ là observation cũ |
| Docker trên `W2` | Container có thể đang chạy | Manager đã lưu response hay assignment |

Không được tạo ID mới và gửi như task mới chỉ vì response bị mất. Dùng ID ổn định để hỏi worker và runtime về `T42`; đối chiếu task record, worker assignment và container identity. Nếu worker không trả lời, kết quả là chưa biết—không phải chắc chắn task chưa được chạy.

Ví dụ là phân tích bằng trạng thái, không phải chương trình đã chạy. Nó mở rộng flow sách bằng một crash window giữa hai hệ thống.

## 30. Nếu crash xảy ra trước khi worker ghi task

Đổi một điều kiện: manager vẫn đã commit task/event và gửi request, nhưng connection đứt trước khi worker nhận request. Manager file vẫn có `Scheduled`; worker file không có `T42`; runtime cũng chưa có container.

Sau khi khôi phục, manager có thể phát lại cùng operation ID nếu worker bảo đảm lưu/claim ID đó một cách idempotent và kiểm tra trùng trước khi tạo container. Nếu worker chỉ nhận POST mới rồi enqueue lại, gửi lại có thể tạo hai lần chạy khi lần đầu thực ra đã qua tới runtime.

Do đó, “không thấy worker record” chỉ đủ để thử lại nếu discovery đủ mới và worker API bảo đảm record được lưu trước khi chấp nhận, không có đường tạo container nào vượt qua ranh giới đó. Nếu chưa có các bảo đảm ấy, cần giữ trạng thái uncertain và tiếp tục điều tra.

## 31. Recovery là đối soát, không phải nạp map trở lại

Một quy trình khởi động lại có thể đi qua các bước sau:

1. Mở storage, kiểm tra bucket và schema; nếu lỗi, giữ service chưa sẵn sàng thay vì chạy với state rỗng.
2. Đọc task/event chưa terminal cùng worker assignment đã lưu.
3. Hỏi worker về task theo identity ổn định; phân biệt không tìm thấy, worker không phản hồi và lỗi storage.
4. Inspect runtime để xác nhận container ID/state khi cần.
5. So desired/last-known state với observation có timestamp/version.
6. Cập nhật record bằng một transition có điều kiện; nếu cần dispatch lại, dùng cùng idempotency key và ghi nhận kết quả mơ hồ.
7. Chỉ báo readiness sau khi quy trình phục hồi đạt mức nhất quán mà dịch vụ cam kết.

Bài [health check và reconciliation](/vi/notes/go/orchestrator-health-checks-and-reconciliation/) đã phân biệt timeout với bằng chứng task chết. Sau restart, nguyên tắc đó vẫn đúng: không có record trong một store không chứng minh side effect không xảy ra ở nơi khác.

## 32. Idempotency phải đi xuyên qua ranh giới storage và runtime

Để retry an toàn, cùng một yêu cầu giữ nguyên task ID. Store nên chống tạo record trùng hoặc cho phép upsert có điều kiện; worker nên có trạng thái claim; runtime cần được truy vấn bằng identity xác định; manager phải ghi lại kết quả của lần dispatch.

Một UUID chỉ định danh request. Nó không tự làm POST, Put hay Docker.Run idempotent. Nếu cùng ID có thể tạo hai container, hoặc Put lần sau ghi đè trạng thái mới bằng bản cũ, thì retry vẫn nguy hiểm.

Cũng không nên gọi kết quả là “exactly once” nếu database và runtime không cùng commit. Thực tế thường là at-least-once delivery cộng idempotent handler, deduplication và reconciliation; guarantee cụ thể phụ thuộc điểm ghi durable và API runtime.

## 33. Hợp đồng Store nên thể hiện kiểu và lỗi rõ hơn

Với code mới, có thể mô tả contract kiểu hơn thay vì trả interface{}:

    type Store[T any] interface {
        Put(ctx context.Context, key string, value T) error
        Get(ctx context.Context, key string) (T, error)
        List(ctx context.Context) ([]T, error)
        Count(ctx context.Context) (int, error)
        Close() error
    }

Đây là phác thảo để thấy các quyết định còn thiếu, không phải code sách hay interface chạy được trong ví dụ hiện tại. Get cần error not-found riêng; List có thể cần filter/page; Put cần semantics insert/update; các lệnh có thể nhận context nếu backend cho phép hủy; resource-owning store cần Close trả error.

Nếu nhiều bản ghi phải đổi cùng nhau, contract có thể cần operation nghiệp vụ như SaveDispatchIntent thay vì gọi Put rời rạc. Điều đó giúp giữ rule ở storage/service boundary phù hợp mà không biến model thành nơi chạy workflow.

## 34. Schema, backup và retention thuộc bài toán vận hành

JSON giúp ghi struct thành bytes, nhưng file sống lâu hơn binary hiện tại. Khi đổi Task field, cần biết record cũ còn đọc được không. Có thể thêm schema version, viết migration, đọc nhiều version rồi chuẩn hóa, hoặc giữ record cũ bất biến và tạo representation mới. Đừng âm thầm bỏ field quan trọng.

Bản sao .db trong thư mục làm việc chưa phải kế hoạch backup hoàn chỉnh. Cần xác định snapshot nhất quán, restore thử được, người sở hữu file, nơi lưu bản sao và mục tiêu mất dữ liệu chấp nhận được. Bbolt có API backup từ snapshot; không nên copy file đang mở tùy tiện mà không theo hướng dẫn của storage.

Lịch sử cũng cần chính sách: task terminal giữ bao lâu? Event cần lưu cho audit hay chỉ recovery? File tăng đến đâu? Có compact/reclaim space không? Chương chỉ giới thiệu interface không xóa và các file DB; nó chưa trả lời retention hoặc restore operations.

## 35. Tự kiểm tra: gửi lại cùng task có chắc tránh chạy trùng?

Không. Giữ `T42` giúp hai lần gửi có cùng identity, nhưng chỉ tránh chạy trùng khi worker/store/runtime dùng identity đó để nhận biết và loại bỏ hoặc trả lại cùng operation. Nếu mỗi POST enqueue thêm một lệnh Docker mới, cùng ID vẫn có thể tạo hai side effect.

Nếu manager sau restart không biết worker nào từng nhận task, nó cần discovery hoặc assignment bền vững. Nếu worker không thể truy vấn runtime theo task ID, một record cũ chưa đủ. Câu trả lời phải dựa vào contract đã thực hiện ở storage, worker và runtime, không dựa riêng vào UUID.

## 36. Chương này giải quyết gì và để lại gì?

Tóm tắt của sách ở pp.365–366 gom các kết quả của chương thành bốn ý:

- Store dùng map vẫn mất task khi manager hoặc worker restart.
- `store.Store` tách manager và worker khỏi chi tiết của một implementation cụ thể.
- BoltDB ghi task/event vào file, giúp các record đã ghi còn sau khi process khởi động lại.
- Có thể chọn memory hoặc persistent qua giá trị truyền vào constructor.

Sách nói dữ liệu task/event giúp đưa ra quyết định scheduling và hỗ trợ recovery. Đây là nền tảng, không phải cam kết rằng mọi task đã nhận đều bền vững hay hệ thống tự phục hồi hoàn chỉnh. Pending queue và quan hệ task–worker vẫn cần được lưu hoặc dựng lại; các file manager, worker và Docker cũng không cùng một transaction.

Phần 5 ở p367 chuyển sang CLI thay cho `main.go` dùng để chạy demo. Chương 12 sẽ thêm lệnh khởi động manager/worker, chạy và dừng task, xem trạng thái; Chương 13 tổng kết và gợi ý hướng phát triển. Nội dung CLI bắt đầu từ p368, ngoài phạm vi chương lưu trữ này.

## Nguồn và phạm vi

Nguồn chính: <em>Build an Orchestrator in Go</em>, Chương 11, PDF pp.318–367. Cả bảy block R0318–R0366 đã body-read và semantic-close; đã đối chiếu Listings 11.1–11.27, Figures 11.1–11.3 và 14 bookmark 0146–0159. Chương không có bảng dữ liệu riêng. Các lỗi trong listing được ghi như lỗi của code in trong sách; phần recovery, typed contract, crash trace và vận hành là mở rộng được đánh dấu riêng.

- [BoltDB source repository](https://github.com/boltdb/bolt) — repository đã archive; giữ làm nguồn lịch sử cho dependency trong sách.
- [bbolt package documentation](https://pkg.go.dev/go.etcd.io/bbolt) và [bbolt project](https://github.com/etcd-io/bbolt) — fork được duy trì cho Go; transaction, bucket, file locking, lifecycle và giới hạn hiện hành được đối chiếu riêng.
- [Apache Cassandra architecture overview](https://cassandra.apache.org/doc/latest/cassandra/architecture/overview.html) — Cassandra tự mô tả là partitioned wide-column store.
- [Redis data types](https://redis.io/docs/latest/develop/data-types/) — Redis hỗ trợ nhiều data structure, không chỉ một chuỗi key/value.
- [Go encoding/json](https://pkg.go.dev/encoding/json) — Marshal/Unmarshal và lỗi khi dữ liệu không khớp kiểu.
- [Go database transaction guidance](https://go.dev/doc/database/execute-transactions) — nguyên tắc chung về transaction nhiều thao tác; không đồng nhất sql.Tx với Bolt transaction.


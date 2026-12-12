---
title: "Worker và container runtime: từ yêu cầu đến tiến trình thật"
category: "Go"
tags: ["golang", "orchestrator", "worker", "docker", "runtime", "state-machine"]
description: "Theo một task qua worker và Docker: cấu hình, pull, create, start, stop, dọn dẹp và các trạng thái không thể suy ra chỉ từ một lệnh gọi."
updated: 2026-11-27
translationKey: "go/orchestrator-worker-and-container-runtime"
---

Một worker nhận yêu cầu chạy <code>catalog-api</code>. Nó tải image, tạo container rồi gọi lệnh khởi chạy. Nếu lần gọi cuối hết thời gian chờ, ta biết container đã chạy chưa? Nếu lệnh dừng thành công nhưng xóa container thất bại, task đã hoàn tất chưa?

Để trả lời, cần theo từng hành động và bằng chứng mà nó tạo ra. Task là yêu cầu logic; container là một tài nguyên runtime cụ thể. Worker điều phối các bước, còn Docker Engine thực hiện chúng. Một lỗi ở giữa chuỗi có thể để lại tài nguyên cần kiểm tra hoặc dọn dẹp.

## 1. Worker biến task thành công việc trên máy

Task mô tả một đơn vị công việc như web server hoặc tiến trình xử lý dữ liệu. Worker nhận task từ manager rồi nhờ runtime chạy nó. Trong Cube, runtime là Docker Engine; hệ thống khác có thể chạy tiến trình hệ điều hành hoặc dùng một runtime khác.

Một orchestrator giải quyết việc khởi chạy và quản lý nhiều bản chạy trên các worker. Điều đó giúp tách cấu hình ứng dụng khỏi từng máy cụ thể, nhưng không tự đảm bảo mọi máy đều còn khỏe, mọi yêu cầu mạng đều đến đúng bản chạy hay ứng dụng đã sẵn sàng.

Figure 3.1 nhắc lại luồng placement: người dùng gửi task cho Manager, Manager cân nhắc các worker rồi giao task cho một worker. Hình đang ghi Worker2 ở cả giữa lẫn bên phải; caption gọi các worker chưa được chọn là Worker1 và Worker3, nên nhãn bên phải có vẻ bị lặp và cần hiểu là Worker3. Các đường chấm thể hiện ứng viên bị loại, không phải request hoặc traffic đang được gửi tới họ.


Tóm tắt Chương 3 đặt <em>task</em> làm đơn vị công việc lõi: worker, manager và scheduler xoay quanh việc start, stop hoặc inspect task. Docker cung cấp API để gọi bằng code những thao tác ta cũng có thể gọi qua CLI. Cấu hình container được nhóm theo định danh, cấp tài nguyên, networking và xử lý lỗi. Docker che bớt khác biệt của hệ điều hành; nếu tự chạy process trực tiếp, orchestrator phải hiểu cách process vận hành trên Linux, macOS và Windows. Một cluster là tập hợp nhiều máy, chưa đồng nghĩa đã có cơ chế quản lý nhiều worker hay điều phối traffic. Phần 2 chuyển sang Worker: Chương 4 triển khai phần lõi tập trung vào start/stop task; Chương 5 xây API để Manager gọi; Chương 6 thêm metrics trên API để Manager và Scheduler dùng ở các chương sau.

## 2. Worker gồm nhiều phần, mỗi phần có trách nhiệm riêng

Chương 4 mô tả worker có năm phần:

| Phần | Trách nhiệm |
| --- | --- |
| API | Nhận yêu cầu từ manager và trả thông tin worker. |
| Runtime | Tạo, chạy, dừng và kiểm tra task trên máy. |
| Queue | Tạm giữ task chờ xử lý. |
| Task database | Lưu trạng thái task mà worker đã biết. |
| Metrics | Cung cấp số liệu để manager theo dõi worker. |

Chương này tập trung vào runtime, queue và task database. API và metrics được phát triển ở các chương sau. Giữ phạm vi như vậy giúp ta thấy luồng thực thi trước khi thêm giao thức điều khiển và đo lường.

Manager có góc nhìn cả cụm; worker chịu trách nhiệm với task trên máy mình. Vì thế, worker cần biết container nào thuộc task nào, còn manager cần biết worker đã nhận hoặc quan sát điều gì. Hai bên lưu cùng một task ID không có nghĩa dữ liệu đã tự đồng bộ.


Figure 4.3 vẽ đường đi bên trong worker: API nhận task từ manager; task được đưa vào queue để chờ; runtime gọi Docker để start/stop; task database giữ trạng thái; metrics mô tả máy và task đang chạy rồi được cung cấp cho manager qua API. Chương này chỉ triển khai runtime, queue và database; hình là bản đồ trách nhiệm, không có nghĩa cả năm phần đã hoạt động đầy đủ trong code hiện tại.

Listing 4.3 biến bản đồ này thành một `Worker` có bốn field. Chúng cho thấy dữ liệu tạm và thao tác runtime thuộc worker, không thuộc model `Task`:

| Field | Kiểu trong sách | Vai trò |
| --- | --- | --- |
| `Name` | `string` | Tên của worker. |
| `Queue` | `queue.Queue` | Hàng đợi task chờ xử lý. |
| `Db` | `map[uuid.UUID]*task.Task` | Map tra task theo UUID; mỗi value là con trỏ tới task. |
| `TaskCount` | `int` | Số task được giao cho worker. |

`TaskCount` hiện chỉ là bộ đếm đơn giản; sách chưa sử dụng field này cho đến chương kế tiếp. Vì vậy, không nên hiểu nó là số container đang khỏe hay số task chắc chắn còn chạy.

## 3. Task cấu hình việc cần chạy, không phải mã thực thi

Trong sách, cấu hình task có các trường như tên, image, lệnh, biến môi trường, cổng, CPU, bộ nhớ, dung lượng đĩa và restart policy. Task còn giữ ID container, trạng thái và thời điểm bắt đầu/kết thúc.

Listing 3.6 khai báo cấu hình cụ thể như sau. Đây là kiểu dữ liệu trong phiên bản SDK của sách; một field có mặt trong struct chưa có nghĩa đoạn code phía sau thật sự chuyển nó vào Docker.

| Field | Kiểu trong sách | Vai trò được mô tả |
| --- | --- | --- |
| `Name` | `string` | Tên task, đồng thời được dùng làm tên container. |
| `AttachStdin`, `AttachStdout`, `AttachStderr` | `bool` | Các cờ cấu hình gắn luồng vào/ra của container. |
| `ExposedPorts` | `nat.PortSet` | Các cổng mà container khai báo. |
| `Cmd` | `[]string` | Lệnh và đối số dùng để chạy trong image. |
| `Image` | `string` | Image chứa chương trình cần chạy. |
| `Cpu` | `float64` | Yêu cầu CPU mà scheduler và phần cấu hình runtime dùng. |
| `Memory`, `Disk` | `int64` | Yêu cầu bộ nhớ và dung lượng đĩa. |
| `Env` | `[]string` | Biến môi trường truyền vào container. |
| `RestartPolicy` | `string` | Chính sách Docker Engine dùng khi container dừng. |

Sách minh họa <code>Image</code> bằng cả <code>postgres</code> và <code>postgres:13</code>. Hai giá trị này cho thấy một tên image có thể thiếu tag hoặc ghi tag cụ thể; section 5 giải thích vì sao tag vẫn chưa ghim nội dung bất biến.

Các trường này thuộc nhiều nhóm khác nhau:

- **Nhận diện:** task ID ổn định, tên hiển thị, image reference.
- **Lệnh chạy:** command, arguments và biến môi trường.
- **Tài nguyên:** CPU, bộ nhớ, dung lượng hoặc ràng buộc khác.
- **Mạng:** cổng bên trong container và ánh xạ cổng ra host.
- **Vòng đời:** restart policy và thông tin của từng lần chạy.

Listing 3.11 cho thấy khai báo field chưa đồng nghĩa Docker đã nhận field đó. Ví dụ, code chép <code>Image</code>, <code>Env</code> và <code>ExposedPorts</code> sang <code>container.Config</code>, đặt <code>Tty</code> thành <code>false</code>, rồi truyền <code>Name</code> riêng cho <code>ContainerCreate</code>. Các field <code>Cmd</code> và <code>AttachStdin/Stdout/Stderr</code> có trong struct của sách nhưng không được chép vào cấu hình Docker trong đoạn code này. Cần lần theo từng field đến lời gọi runtime để biết nó thực sự có hiệu lực ở đâu.

Sách nhận các giá trị restart policy rỗng, <code>always</code>, <code>unless-stopped</code> và <code>on-failure</code>. Docker hiện đặt <code>no</code> làm mặc định, tức không tự restart. Policy chỉ bắt đầu được áp dụng sau khi container chạy thành công ít nhất 10 giây. <code>always</code> yêu cầu Engine khởi động lại container khi nó dừng; nếu người vận hành dừng thủ công, policy có hiệu lực lại khi Engine khởi động lại hoặc container được start thủ công. <code>unless-stopped</code> tương tự nhưng vẫn giữ container đã dừng thủ công ở trạng thái dừng qua lần Engine khởi động lại. <code>on-failure</code> chỉ khởi động lại khi tiến trình thoát với mã khác 0, không phải khi riêng Engine khởi động lại; CLI hiện tại còn cho phép đặt giới hạn số lần thử. Đây là policy của Docker cho cùng container, không thay thế việc scheduler quyết định tạo attempt mới, ghi observed state hay kiểm tra ứng dụng đã sẵn sàng. Giá trị rỗng mà sách cho phép cũng cần được kiểm tra theo default của phiên bản Engine đang dùng. Xem [tài liệu Docker về restart policy](https://docs.docker.com/engine/containers/start-containers-automatically/).

Model chỉ giữ những dữ liệu đó. Service kiểm tra image được phép dùng không, chọn worker, quyết định chuyển trạng thái và phản ứng với lỗi. Runtime adapter chuyển cấu hình hợp lệ thành lệnh mà Docker hiểu. Không đặt các quyết định đó thành business method trên struct dữ liệu.


Listing 4.1 nhắc lại `Task` đã khai báo ở Chương 2. Nó là model trạng thái của công việc, khác với `Config` dùng để dựng Docker request ở Chương 3:

| Field | Kiểu trong sách | Ý nghĩa |
| --- | --- | --- |
| `ID` | `uuid.UUID` | Định danh task logic. |
| `ContainerID` | `string` | ID runtime gắn với lần chạy được lưu. |
| `Name` | `string` | Tên task. |
| `State` | `State` | Trạng thái mà worker lưu cho task. |
| `Image` | `string` | Image được dùng để chạy task. |
| `Memory`, `Disk` | `int64` | Yêu cầu bộ nhớ và dung lượng đĩa. |
| `ExposedPorts` | `nat.PortSet` | Cổng task khai báo. |
| `PortBindings` | `map[string]string` | Ánh xạ cổng được lưu trong task. |
| `RestartPolicy` | `string` | Chính sách restart được cấu hình. |
| `StartTime`, `FinishTime` | `time.Time` | Mốc thời gian task bắt đầu/kết thúc theo model sách. |

Ở mô hình đơn giản của chương này, một `Task` chạy trong một container. Khi thêm retry, phải tách định danh task khỏi lịch sử từng attempt; một field `ContainerID` duy nhất không thể giữ nhiều lần chạy.

## 4. Task ID và container ID nhận diện hai đối tượng khác nhau

<em>Task ID</em> nhận diện yêu cầu logic của người dùng. <em>Container ID</em> nhận diện một container cụ thể trên một Docker Engine. Một task có thể chưa có container khi còn chờ lập lịch. Sau khi thử lại, cùng một task có thể đã tạo nhiều container qua nhiều lần attempt.

Sách mô hình đơn giản một task tương ứng với một container đang chạy. Cách đó dễ học nhưng không đủ để mô tả retry, dọn dẹp tài nguyên cũ hay điều phối task qua nhiều worker. Hãy giữ task ID ổn định qua các lần thử; lưu container ID, attempt, worker, thời điểm và trạng thái cho từng lần thực thi.

Hai listing tiếp theo cho thấy object runtime của sách giữ `Client *client.Client` và `Config Config`. Phần văn bản nói object này sẽ có thêm `ContainerId`, nhưng Listing 3.7 chỉ in hai field đó. Listing 3.8 lại đóng gói kết quả thành `DockerResult` gồm `Error error`, `Action string`, `ContainerId string` và `Result string`. Đây là wrapper tiện cho ví dụ; `Result` dạng chuỗi không thay thế một kiểu kết quả có cấu trúc, còn ID vẫn phải được lưu bền vững nếu worker cần khôi phục sau restart.

Nếu chỉ lưu tên container dễ đọc, worker khó phân biệt container cũ còn sót lại với lần chạy mới. Một nhãn chứa task ID và attempt giúp truy vấn lại tài nguyên khi phản hồi từ runtime bị mất.


Listing 4.2 của Chương 4 dùng lại `Docker` với hai field `Client *client.Client` và `Config Config`. Nó xác nhận worker gửi task qua một object giữ client/runtime config; task state vẫn nằm trong `Task`, không nên nhét Docker client vào model task.

## 5. Image reference ảnh hưởng khả năng lặp lại

Image là gói chứa filesystem và chỉ dẫn khởi chạy chương trình. Tên như <code>postgres:13</code> dùng tag để chỉ một phiên bản dễ đọc; tag có thể được chuyển sang digest khác theo thời gian. Image reference ghim bằng digest chỉ ra nội dung cụ thể hơn, giúp các worker chạy cùng đầu vào.

Ghim digest không tự giải quyết cập nhật bảo mật. Khi nhóm muốn dùng bản vá mới, nhóm cần chủ động chọn digest mới và triển khai lại. Ngược lại, nếu dùng tag thay đổi được, hai worker khởi chạy ở thời điểm khác nhau có thể kéo hai nội dung khác nhau dù cấu hình hiển thị cùng tên.

Image pull cũng có thể cần thông tin xác thực registry. Không đưa mật khẩu thật vào image, log hoặc cấu hình công khai. Chọn cách cấp secret theo môi trường triển khai và giới hạn quyền đọc nó.

## 6. Yêu cầu tài nguyên và giới hạn runtime phải được nối với nhau

Scheduler dùng CPU, bộ nhớ và các ràng buộc khác để quyết định worker nào đủ khả năng nhận task. Runtime cần nhận cấu hình tương ứng để container không dùng vượt quá giới hạn dự kiến. Hai bước này trả lời hai câu hỏi khác nhau:

1. **Placement:** máy nào còn đủ tài nguyên để nhận task?
2. **Enforcement:** runtime sẽ áp dụng mức tài nguyên nào cho container?

Trong listing của sách, cấu hình có cả <code>Cpu</code>, <code>Memory</code> và <code>Disk</code>, nhưng đoạn dựng Docker host configuration chỉ gán memory và CPU. Trường <code>Disk</code> không được chuyển thành giới hạn đĩa trong ví dụ đó. Vì vậy, scheduler có thể tính đến disk như một yêu cầu, nhưng đoạn code minh họa không chứng minh Docker đã giới hạn mức ghi đĩa.

Nếu scheduler cấp chỗ dựa trên một yêu cầu nhưng runtime không áp dụng giới hạn tương ứng, tác vụ khác vẫn có thể bị ảnh hưởng. Nếu runtime ép giới hạn thấp hơn yêu cầu, chương trình có thể chậm hoặc bị dừng. Hãy ghi rõ đơn vị, chính sách cấp phát và nơi thật sự thực thi từng giới hạn; không để cùng một trường dữ liệu tạo cảm giác rằng việc kiểm soát đã tự xảy ra.


Listing 3.11 cho thấy phép chuyển cụ thể: `Memory` được đưa vào `HostConfig.Resources.Memory`; `Cpu` được đổi thành `NanoCPUs` bằng cách nhân với một tỷ rồi chuyển sang `int64` (`int64(Cpu × 10^9)`). Chẳng hạn, `0.5` CPU trở thành `500_000_000` nano-CPU. `Disk` không xuất hiện trong cấu hình host này. Phép đổi chỉ có ý nghĩa nếu đơn vị đầu vào và kiểu CPU mà scheduler dùng được thống nhất; nó không tự tạo cơ chế giới hạn dung lượng đĩa.

## 7. Cổng bên trong container không phải cổng trên host

Task có thể khai báo cổng ứng dụng lắng nghe bên trong container, ví dụ TCP 8080. Để client ngoài host kết nối, Docker cần ánh xạ cổng đó ra host hoặc nối container vào một network phù hợp. Cổng container và cổng host có thể khác nhau.

Sách dùng cách publish mọi cổng đã expose sang các cổng ngẫu nhiên trên host. Điều này tiện khi thử nghiệm, nhưng CLI/API cần đọc ánh xạ thực tế sau khi container được tạo. Ví dụ Postgres ở Listing 3.1 ánh xạ host port 5432 tới port 5432 trong container mà không chỉ định host IP. Tài liệu Docker hiện hành nói kiểu publish này mặc định mở trên các interface của host; với database chỉ cần truy cập từ máy phát triển, bind rõ <code>127.0.0.1</code> để giới hạn truy cập vào host. Tuy nhiên, trên Docker Engine cũ hơn 28.0.0, máy cùng mạng lớp 2 vẫn có thể truy cập cổng đã bind localhost. Xem [tài liệu Docker về publish port](https://docs.docker.com/engine/network/port-publishing/). Đây là quyết định có hệ quả bảo mật, không phải lựa chọn vô hại.

Việc mở cổng cũng chưa tạo ra service discovery hay load balancing. Nếu task có nhiều bản chạy, hệ thống cần cách tìm endpoint, kiểm tra sức khỏe và phân phối traffic. Xem thêm [phân giải tên nội bộ và service discovery](/vi/notes/network/local-name-resolution-and-service-discovery/).


Trong Listing 3.11, `ExposedPorts` được đặt trong `container.Config`, còn `HostConfig.PublishAllPorts: true` yêu cầu Engine publish mọi cổng đã khai báo sang các cổng host được chọn ngẫu nhiên. Đây là hai việc khác nhau: khai báo cổng trong cấu hình container chưa tự tạo ánh xạ host. Sau khi create, worker phải đọc `NetworkSettings.Ports` hoặc API tương ứng để biết endpoint thực tế; không thể giả định host port trùng container port.

## 8. Runtime adapter che giao thức, không che trách nhiệm

Worker không nên phụ thuộc trực tiếp vào từng chi tiết HTTP của Docker Engine. Ở Listing 3.5, sách dùng <code>curl</code> qua Unix socket <code>/var/run/docker.sock</code> để gọi endpoint <code>/containers/{id}/json</code> và đọc thông tin giống <code>docker inspect</code>; p98 tiếp tục giải thích rằng Docker Engine cũng có thể cấu hình để nhận TCP. Đây là giao thức và đường kết nối mà runtime adapter cần che khỏi service.

Socket là ranh giới quyền hạn: process nào truy cập được Docker daemon có thể yêu cầu daemon tạo và quản lý container trên host. Chỉ cấp quyền cho thành phần tin cậy; nếu kết nối daemon từ xa, hãy bảo vệ bằng SSH hoặc TLS theo [hướng dẫn bảo vệ Docker daemon socket](https://docs.docker.com/engine/security/protect-access/), không mở API TCP không xác thực.

Worker cần một ranh giới runtime đủ hẹp để tạo, bắt đầu, dừng, kiểm tra và xóa tài nguyên. Trong Go, có thể mô tả khả năng mà service cần bằng một interface ở phía sử dụng:

~~~go
package orchestration

import (
	"context"
	"time"
)

type TaskSpec struct {
	TaskID      string
	Image       string
	CPUCores    float64
	MemoryBytes int64
}

type ContainerID string

type RuntimeObservation struct {
	State      string
	ExitCode   *int
	ObservedAt time.Time
}

type RemovalPolicy struct {
	RemoveAnonymousVolumes bool
}

type Runtime interface {
	PullImage(context.Context, string) error
	Create(context.Context, TaskSpec) (ContainerID, error)
	Start(context.Context, ContainerID) error
	Inspect(context.Context, ContainerID) (RuntimeObservation, error)
	Stop(context.Context, ContainerID, time.Duration) error
	Remove(context.Context, ContainerID, RemovalPolicy) error
}
~~~

Đây là hợp đồng minh họa, không phải API chuẩn của Docker. Interface chỉ nói service cần khả năng gì; adapter sở hữu client Docker, phiên bản API, chuyển đổi kiểu, deadline và lỗi từ daemon. Cách đặt interface ở phía consumer cũng là hướng dẫn thiết kế Go, không phải quy tắc bắt buộc của ngôn ngữ.

Từ Docker Engine v29, module Go `github.com/docker/docker` mà sách dẫn đã deprecated và sẽ không được cập nhật. Các module công khai hiện hành là `github.com/moby/moby/client` và `github.com/moby/moby/api`, được version riêng. Client hiện tại mặc định thương lượng API version chung cao nhất giữa client và daemon. Nếu đặt `DOCKER_API_VERSION`, biến này tắt thương lượng và ghim một phiên bản. Giữ luồng khái niệm từ sách, nhưng kiểm tra chữ ký/cấu hình của SDK dự án; API version negotiation không làm các thao tác create/start/stop trở thành một transaction.

Ở p98, sách liệt kê sáu thao tác SDK: `NewClientWithOpts` tạo client; `ImagePull` tải image; `ContainerCreate` tạo container; `ContainerStart` và `ContainerStop` gửi yêu cầu bắt đầu/dừng; `ContainerRemove` xóa container. Figure 3.2 cho thấy cả `docker run` lẫn method `Run` tự viết đều đi qua Docker SDK. SDK giúp không phải tự dựng HTTP request/response, nhưng không xóa trách nhiệm quản lý quyền kết nối daemon, tương thích phiên bản, lỗi từng thao tác hay cleanup. Tên constructor hiện hành đã khác trong tài liệu Docker: Go client hiện dùng `client.New(...)`; hãy xem [hướng dẫn SDK của Docker](https://docs.docker.com/reference/api/engine/sdk/) và [API versioning](https://docs.docker.com/reference/api/engine/) thay vì chép nguyên API cũ trong sách.

Phía sau API, Docker Engine dùng containerd quản lý vòng đời container và mặc định dùng runc làm container runtime; runtime khác có thể tích hợp qua containerd shim. Worker của Cube chỉ gọi Docker Engine API, không trực tiếp điều khiển containerd hay runc. Đây là ranh giới của Docker hiện hành, không phải thành phần mà cuốn sách tự xây.


Listing 3.10 gọi `ContainerCreate` với context, `container.Config`, `container.HostConfig`, `network.NetworkingConfig`, `specs.Platform` và tên container. Phần ví dụ truyền `nil` cho cấu hình network và platform, nên để Engine áp dụng mặc định; hai tham số này có thể cần thiết khi chọn mạng, địa chỉ/kết nối mạng hoặc nền tảng hệ điều hành/kiến trúc cụ thể. Việc dùng SDK không làm các lựa chọn đó biến mất: adapter vẫn phải chuyển cấu hình task sang đúng kiểu SDK và kiểm tra lỗi tạo container.

## 9. Khởi chạy gồm pull, create rồi start

Lệnh CLI trông như một hành động đơn giản, nhưng khởi chạy container là chuỗi nhiều bước:

~~~text
TaskSpec đã được kiểm tra
       │
       ▼
Pull image ──► Create container ──► Persist ContainerID ──► Start
                                                              │
                                                              ▼
                                                      Inspect / Health
                                                              │
                                                              ▼
                                                   Ghi observed state
~~~

Mỗi bước có thể thành công trong khi bước sau thất bại. Image pull thành công chỉ cho biết image đã có thể lấy về. Create thành công cho biết daemon đã tạo đối tượng container. Start thành công cho biết lệnh start được thực hiện; nó chưa chứng minh ứng dụng hoàn tất khởi tạo hay nhận được request.

Ví dụ CLI trong sách dùng image Postgres để cho thấy container có thể chạy một tiến trình server như database. Lệnh publish cổng, đặt biến môi trường cho user/password rồi dùng <code>psql</code> qua <code>localhost:5432</code> để tạo bảng. Khi gọi <code>docker inspect</code>, JSON báo <code>State.Status: running</code>; sau <code>docker stop</code>, inspect cho thấy <code>exited</code>, <code>Running: false</code> và có thời điểm kết thúc. Đây là quan sát runtime sau từng thao tác, không phải trạng thái orchestrator như <code>Completed</code> hay bằng chứng về readiness của database.

Trong ví dụ đó có hai điểm cần tách khỏi ý chính: lệnh đặt tên container là <code>cube-book</code> nhưng phần giải thích gọi tên là <code>postgres</code>; và sách gán ý nghĩa “chạy foreground, thấy log” cho <code>-it</code>. Thực tế, <code>-i</code> giữ stdin mở, <code>-t</code> cấp pseudo-terminal; foreground là do lệnh không dùng <code>-d</code>. Tài liệu [<code>docker run</code>](https://docs.docker.com/reference/cli/docker/container/run/) mô tả riêng các cờ này. Listing 3.2 cũng ghi client psql 9.6 kết nối server 13.2 và cảnh báo một số tính năng có thể không hoạt động; đây là cặp phiên bản trong ví dụ năm 2021, không phải khuyến nghị tương thích hiện nay.

Mã quản lý vòng đời cần giữ ID container ngay sau khi create trả về. Nếu đợi đến khi cả chuỗi hoàn tất mới ghi ID, lỗi xảy ra sau create có thể để lại container mà worker không biết phải dọn cái nào.

Listings 3.15–3.18 dựng một demo vòng đời container. Listing 3.15 tạo Docker client từ biến môi trường nhưng bỏ qua lỗi khởi tạo bằng `_`, tạo `task.Docker` rồi gọi `Run`. Ngay cả nếu sửa các lỗi tên/field để code biên dịch, khi `Run` trả lỗi helper sẽ in lỗi rồi trả `(nil, nil)`; vì vậy `main` đọc `createResult.Error` trên con trỏ nil trước khi tới nhánh `os.Exit(1)` dự định. Nhánh lỗi này sẽ panic thay vì xử lý lỗi như mong muốn. Khi thành công, helper in container ID cùng toàn bộ cấu hình; `Env` có `POSTGRES_PASSWORD=secret`, nên cách in `%v` này làm lộ giá trị biến môi trường ra stdout. Mã thật không nên ghi toàn bộ cấu hình có thể chứa secret vào log. `main` sau đó đợi 5 giây rồi gọi hàm stop. Output p116 cho thấy pull `postgres:13`, digest, container ID/cấu hình rồi stop/remove. Caption đánh dấu hai phần đầu là lệnh `go run` và output kế thừa từ Chương 2; các dòng “I will …” là method placeholder, còn các mốc sau mới trace code Docker mới thêm. Output xác nhận trace của lần chạy mẫu, không chứng minh ứng dụng đã sẵn sàng; `Sleep(5s)` cũng không thay cho health check. Code được in còn có sai khác: Listing 3.16 gọi <code>d.Docker.Stop</code> dù `task.Docker` trước đó chỉ khai báo `Client` và `Config`, còn Listing 3.17 gọi <code>stop_container</code> trong khi hàm được định nghĩa là <code>stopContainer</code>. Vì thế các snippet như được in có mâu thuẫn cấu trúc/tên gọi, và output không chứng minh chúng biên dịch nguyên trạng; cần đối chiếu repository/phiên bản tương ứng trước khi dùng mã.

## 10. Pull image có response stream và lỗi riêng

Trong SDK Go hiện tại, thao tác pull trả về một response có luồng dữ liệu. Luồng đó có thể chứa tiến độ, còn thao tác pull có thể trả lỗi khi registry không xác thực được, image không tồn tại hoặc kết nối đứt.

Worker cần tiêu thụ response theo contract của SDK, chờ quá trình pull hoàn tất, đóng luồng và xử lý lỗi đọc/đóng phù hợp. Nếu chỉ kiểm tra lỗi khởi tạo request rồi bỏ response, worker có thể không biết quá trình pull đã xong hay gặp lỗi giữa đường. Không ghi toàn bộ output thô vào log nếu nó có thể chứa dữ liệu nhạy cảm.

Trong ví dụ của sách, thông tin pull được chép ra stdout để người học nhìn thấy. Chương trình production thường đưa progress vào log có cấu trúc hoặc metrics, giới hạn kích thước và không coi một chuỗi log là bằng chứng duy nhất cho trạng thái runtime.

Trang 105 chỉ dẫn vào phần triển khai <code>Run</code>; Listing 3.9 bắt đầu ở p106 và thuộc block kế tiếp. Listing này tạo context bằng <code>context.Background()</code>, gọi <code>ImagePull</code>, nhận reader cùng error, trả <code>DockerResult</code> nếu có lỗi, rồi dùng <code>io.Copy</code> ghi luồng pull ra <code>os.Stdout</code>. Code in không kiểm tra lỗi do <code>io.Copy</code> trả về và cũng không đóng reader một cách tường minh. Vì vậy, output tiến độ là minh họa cho việc tiêu thụ stream, chưa phải xử lý vòng đời tài nguyên hoàn chỉnh. Trong service thật, nhận context từ caller để truyền deadline/tín hiệu hủy tới SDK, đóng reader sau khi dùng và xử lý lỗi đọc; chỉ coi pull hoàn tất khi stream đã được tiêu thụ theo contract của SDK.


## 11. Create thành công nhưng container vẫn chưa chạy

Docker create chuẩn bị container dựa trên image và cấu hình, đồng thời trả về container ID. Container mới ở trạng thái đã tạo; nó chưa phải tiến trình đang chạy. Đây là lý do create và start là hai thao tác tách biệt trong API Engine.

Ngay khi nhận ID, worker nên lưu liên hệ <code>task ID → attempt → worker ID → container ID</code>. Nếu request create timeout trước khi response về, kết quả có thể chưa biết: daemon có thể chưa tạo gì, hoặc đã tạo nhưng phản hồi bị mất. Dùng tên/label ổn định để tìm tài nguyên liên quan rồi inspect trước khi gửi lại create; nếu chỉ retry mù, worker có thể tạo container trùng.

Khi start thất bại sau create, worker vẫn có một container cần kiểm tra. Có thể xóa nó sau khi xác nhận không chạy; nếu trạng thái chưa rõ, inspect trước rồi mới chọn cách dọn.


Listing 3.12 gọi `ContainerCreate(ctx, &cc, &hc, nil, nil, d.Config.Name)`: cấu hình network và platform được để trống, còn tên container truyền riêng. Khi tạo thành công, code dùng `resp.ID` và `types.ContainerStartOptions{}` để start. Cả lỗi create lẫn lỗi start đều chỉ trả `DockerResult{Error: err}`. Nếu create thành công nhưng start lỗi, container có thể đã tồn tại trong Engine nhưng caller không nhận được ID qua giá trị trả về; worker cần lưu ID ngay sau create hoặc truy vấn lại bằng tên/label ổn định trước khi retry hay cleanup.

## 12. Start thành công chưa có nghĩa ứng dụng sẵn sàng

Container có thể đang chạy trong khi ứng dụng còn khởi động, chưa mở socket, chưa kết nối được database hoặc đang nạp dữ liệu. Runtime state trả lời “tiến trình/container đang ở trạng thái nào?”; health/readiness trả lời “ứng dụng có thể nhận công việc chưa?”.

Worker có thể inspect trạng thái runtime sau khi start. Nếu hệ thống đưa task vào traffic, nó cần health check hoặc tín hiệu readiness riêng. Đừng cập nhật service discovery chỉ vì container ID đã tồn tại, và đừng dùng thông báo “start request thành công” để cam kết endpoint đã đáp ứng request.

Một tiến trình cũng có thể thoát ngay sau lần inspect đầu tiên. Vì vậy, mọi trạng thái quan sát đều gắn với thời điểm; muốn hiển thị trạng thái hiện tại, worker phải tiếp tục quan sát và báo sự kiện thoát.

## 13. StartTask phải giữ được kết quả của từng bước

Listing 4.7 cho thấy thứ tự cụ thể của <code>StartTask</code>: ghi <code>StartTime</code> theo UTC; tạo cấu hình và object Docker; gọi <code>Run</code>; rồi lưu kết quả vào <code>Db</code>. Nếu có lỗi, code ghi log, đặt state thành <code>Failed</code>, lưu task vào map và trả kết quả lỗi. Nếu thành công, code chép <code>result.ContainerId</code> vào task, đặt state thành <code>Running</code>, cập nhật map rồi trả kết quả. Các timestamp này được dự định dùng về sau trong output CLI.

Worker gọi method trên object <code>Docker</code>, còn object đó mới trực tiếp giao tiếp với SDK. Ranh giới này giúp phần điều phối task không phải phụ thuộc vào chi tiết client Docker.

Luồng này tốt để nhìn thấy trách nhiệm của worker, nhưng cách đánh dấu lỗi còn thiếu thông tin về trạng thái trung gian. Hàm <code>Run</code> có thể tạo container rồi gặp lỗi khi gọi start hoặc lấy logs. Nếu adapter trả lỗi mà bỏ mất container ID, worker ghi <code>Failed</code> nhưng không còn biết cần inspect hay dọn tài nguyên nào.

Tách các mốc để kết quả không bị gom vào một cờ:

| Mốc | Thông tin nên lưu |
| --- | --- |
| Worker bắt đầu attempt | attempt ID, worker ID, thời điểm yêu cầu. |
| Pull hoàn tất | image digest hoặc kết quả pull và lỗi nếu có. |
| Container được tạo | container ID, cấu hình đã gửi và thời điểm create. |
| Start được xác nhận | phản hồi runtime và trạng thái inspect tiếp theo. |
| Ứng dụng sẵn sàng | tín hiệu health/readiness cùng thời điểm. |

Trường <code>StartedAt</code> nên có nghĩa rõ. Nếu nó được ghi trước lời gọi runtime, đó là lúc bắt đầu yêu cầu chứ chưa chắc là lúc tiến trình bắt đầu chạy. Có thể cần tách <code>StartRequestedAt</code> và <code>RuntimeStartedAt</code> để không làm sai báo cáo thời gian chạy.


Listing 3.13 làm lộ thêm ranh giới kết quả: sau khi start thành công, code gán `resp.ID` vào `d.Config.Runtime.ContainerID`, gọi `ContainerLogs` với cả `ShowStdout` và `ShowStderr`, rồi chuyển luồng đã multiplex qua `stdcopy.StdCopy(os.Stdout, os.Stderr, out)`. Nhánh thành công trả ID cùng `Action: "start"` và `Result: "success"`. Nếu lấy logs lỗi, nhánh trả về chỉ có `Error`; nếu start lỗi ở Listing 3.12, ID cũng không nằm trong `DockerResult`. Một wrapper lỗi cần giữ cả lỗi lẫn tài nguyên đã được tạo, nếu không worker khó reconcile dù daemon đã thực hiện side effect.

## 14. Stop và remove là hai hành động khác nhau

Dừng container thường gửi tín hiệu kết thúc để tiến trình có cơ hội cleanup. Nếu tiến trình không kết thúc trong khoảng chờ, daemon buộc dừng bằng tín hiệu mạnh hơn. Mã dừng cần chọn timeout phù hợp với công việc, rồi đợi kết quả hoặc kiểm tra runtime.

Sau khi container dừng, việc xóa nó là quyết định riêng. Remove làm container biến mất khỏi danh sách runtime; nó không đồng nghĩa với việc task đã kết thúc thành công. Sách gọi stop rồi remove, nhưng sản phẩm có thể muốn giữ container đã dừng để xem trạng thái hoặc logs, rồi mới dọn theo retention policy.

Listing 4.5 gọi <code>Docker.Stop</code>, ghi log nếu kết quả có lỗi, rồi vẫn tiếp tục: đặt <code>FinishTime</code> theo UTC, chuyển state thành <code>Completed</code> và lưu task vào <code>Db</code>. Nó còn in rằng container đã dừng và bị xóa. Đây là hành vi không nên sao chép: nếu stop trả lỗi, worker chưa có bằng chứng task đã dừng. Hãy giữ observed state chưa xác định/thất bại, lưu lỗi và kiểm tra lại trước khi báo kết quả cuối.


Listing 3.14 gọi `ContainerStop(ctx, id, nil)`, tức không truyền timeout tường minh, rồi gọi `ContainerRemove` với `RemoveVolumes: true`, `RemoveLinks: false` và `Force: false`. Nếu stop thành công nhưng remove thất bại, container đã dừng nhưng vẫn còn trên Engine; hai kết quả cần được ghi riêng để lần cleanup sau tiếp tục đúng bước. Khi thành công, listing trả `Action: "stop"`, `Result: "success"` và `Error: nil`, nhưng không đưa container ID vào `DockerResult`, dù ID đã có ở đầu vào.

## 15. Xóa container có thể xóa dữ liệu tạm

Container có lớp filesystem ghi được riêng. Xóa container sẽ xóa lớp đó. Dữ liệu cần tồn tại qua lần chạy phải đặt trong volume hoặc storage khác có vòng đời độc lập.

Ví dụ dừng của sách yêu cầu Docker xóa cả anonymous volume. Điều này có thể phù hợp với dữ liệu tạm được tạo riêng cho attempt, nhưng nguy hiểm nếu nhóm tưởng dữ liệu sẽ còn sau khi xóa. Named volume có tên không bị xóa theo cùng cách; quyết định xóa dữ liệu phải là policy rõ, không phải side effect bị giấu trong phương thức <code>Stop</code>.

Tách các ý định thành hành động rõ: dừng tiến trình, xóa container, xóa volume tạm. Dùng tên method và kết quả trả về để người gọi biết chính xác dữ liệu nào còn lại.


Tùy chọn `RemoveVolumes: true` trong listing yêu cầu xóa anonymous volumes gắn với container. Nó không đồng nghĩa mọi volume đều bị xóa: named volume có vòng đời riêng và vẫn tồn tại khi xóa container. Vì vậy cần phân biệt dữ liệu tạm thuộc một lần chạy với dữ liệu cần giữ; một thao tác `Stop` tổng hợp không nên âm thầm quyết định cả chính sách lưu trữ.

## 16. Queue giữ thứ tự nhận, database cục bộ giữ điều worker đã biết

Worker dùng queue làm vùng chờ tạm. Trong sách, queue xử lý theo FIFO: task vào trước được lấy ra trước. FIFO mô tả thứ tự ở queue đó; nó không tự tạo ưu tiên giữa các task, công bằng giữa worker hay xử lý song song an toàn.

`Queue` trong `Worker` là một struct có các thao tác `Enqueue`, `Dequeue` và `Len`; nó minh họa composition trong Go. Sách dùng package ngoài `github.com/golang-collections/collections/queue`, không phải queue có sẵn trong standard library. `AddTask` chỉ gọi `Enqueue` để đưa task vào hàng chờ. Bản thân API này không chứng minh queue bền qua restart hay an toàn cho mọi cách truy cập đồng thời.

Listing 4.4 ban đầu để `RunTask`, `StartTask` và `StopTask` ở dạng stub. Sách hoàn thiện `StopTask` rồi `StartTask` trước `RunTask`, vì `RunTask` sẽ gọi hai method này để thực hiện vòng đời task. Listing 4.8 bổ sung `AddTask` để đưa task vào queue.

Field `Db` của `Worker` có kiểu `map[uuid.UUID]*task.Task`: UUID là khóa, còn giá trị trỏ tới task worker đã nhận biết. Map trong bộ nhớ được dùng như task database để tra task worker từng thấy. Đổi lại, khởi động lại worker làm mất dữ liệu. Sách chủ động chấp nhận điều này ở bước đầu rồi dự định thay bằng storage bền hơn ở chương sau.

`StartTask` và `StopTask` nhận `task.Task` theo value. Mỗi method sửa bản `t` cục bộ rồi gán `&t` vào `Db`, nên map giữ bản worker vừa cập nhật; bản value ở nơi gọi không tự đổi theo. Cách lưu này giúp phân biệt lệnh vừa lấy khỏi queue với trạng thái mà worker đã ghi nhận, nhưng tự nó không bảo đảm đồng bộ giữa goroutine hay thao tác nguyên tử.

Nếu worker bị restart, nó có thể mất container ID trong map dù Docker vẫn còn container. Vì vậy, persistence và cách tìm lại container theo label/task ID là một phần của recovery, không chỉ là đổi map thành database. Phần storage và crash recovery sẽ được mở rộng ở bài riêng.

## 17. State transition phải kiểm tra trước khi gọi runtime

Chương 4 nêu các trạng thái <code>Pending</code>, <code>Scheduled</code>, <code>Running</code>, <code>Completed</code> và <code>Failed</code>. Bảng trạng thái cho biết sự kiện nào có thể chuyển task sang đâu:

| Trạng thái hiện tại | Sự kiện | Trạng thái đích |
| --- | --- | --- |
| <code>Pending</code> | Lập lịch thành công | <code>Scheduled</code> |
| <code>Pending</code> | Không tìm thấy worker phù hợp | <code>Failed</code> trong mô hình tối giản |
| <code>Scheduled</code> | Runtime start thành công | <code>Running</code> |
| <code>Scheduled</code> | Bắt đầu thất bại | <code>Failed</code> |
| <code>Running</code> | Dừng bình thường | <code>Completed</code> |
| <code>Running</code> | Stop không thành công trong Figure 4.4 | <code>Failed</code> |

Bảng trên là cách nhóm các kết quả vận hành để dễ đọc. Bảng 4.1 của sách ghi cụ thể năm bộ ba <code>CurrentState</code>, <code>Event</code>, <code>NextState</code> sau:

| CurrentState | Event | NextState |
| --- | --- | --- |
| <code>Pending</code> | <code>ScheduleEvent</code> | <code>Scheduled</code> |
| <code>Pending</code> | <code>ScheduleEvent</code> | <code>Failed</code> |
| <code>Scheduled</code> | <code>StartTask</code> | <code>Running</code> |
| <code>Scheduled</code> | <code>StartTask</code> | <code>Failed</code> |
| <code>Running</code> | <code>StopTask</code> | <code>Completed</code> |

Figure 4.4 cũng vẽ nhánh <code>Running → Failed</code> nếu thao tác stop không thành công, nhưng bảng 4.1 không có hàng tương ứng. Hai phần trình bày vì thế không khớp hoàn toàn. Bảng cũng gắn cùng <code>ScheduleEvent</code> với cả kết quả Scheduled và Failed; muốn hiểu nhánh nào xảy ra cần biết kết quả scheduler, không chỉ tên event.

Listing 4.10 chuyển quy tắc sang map theo state hiện tại:

| State hiện tại | Các state đích được chấp nhận trong map |
| --- | --- |
| <code>Pending</code> | <code>Scheduled</code> |
| <code>Scheduled</code> | <code>Scheduled</code>, <code>Running</code>, <code>Failed</code> |
| <code>Running</code> | <code>Running</code>, <code>Completed</code>, <code>Failed</code> |
| <code>Completed</code> | Không có |
| <code>Failed</code> | Không có |

Phần prose ngay trước Listing 4.10 nói <code>Scheduled</code> có thể chuyển sang <code>Running</code>, <code>Completed</code> hoặc <code>Failed</code>. Map thực tế lại cho phép <code>Scheduled</code> giữ nguyên, chuyển sang <code>Running</code> hoặc <code>Failed</code>; nó không cho <code>Scheduled → Completed</code>. Vì <code>RunTask</code> kiểm tra map, hãy đọc quy tắc thực thi từ listing và xem câu prose là một sai khác của nguồn.

Map này cho phép hai chuyển tiếp giữ nguyên state (<code>Scheduled → Scheduled</code> và <code>Running → Running</code>) mà Bảng 4.1 không liệt kê. Listing 4.11 dùng <code>Contains</code> để kiểm tra một slice state có chứa state đích không; <code>ValidStateTransition</code> chỉ bọc phép kiểm tra ấy bằng cách tra các đích trong map theo state nguồn. Đây là allowlist đơn giản, chưa xét event, phiên bản state hay việc side effect trước đó đã chạy chưa.

Các trạng thái cuối trong map của sách không có chuyển tiếp tiếp theo. Muốn retry từ <code>Failed</code>, hệ thống cần mô hình lại attempt hoặc có một policy cụ thể; không nên âm thầm coi task lỗi như task mới.

Có khác biệt giữa bảng sự kiện và map chuyển trạng thái: map cho phép <code>Scheduled → Scheduled</code> và <code>Running → Running</code>, còn bảng chỉ liệt kê sự kiện tạo kết quả mới. Chuyển sang cùng trạng thái có thể hữu ích khi nhận lại báo cáo trùng, nhưng chỉ an toàn nếu xử lý idempotent. Nếu mỗi lần nhận <code>Scheduled</code> lại gọi start, container có thể bị tạo lặp.

## 18. RunTask của sách là một bộ điều phối tối giản

Worker <code>RunTask</code> điều phối một yêu cầu từ queue tới runtime. Listing 4.12 thể hiện thứ tự:

1. Lấy phần tử đầu queue; nếu queue rỗng, ghi log và trả <code>DockerResult</code> có <code>Error: nil</code>.
2. Ép kiểu giá trị interface thành <code>task.Task</code>.
3. Tìm cùng task ID trong <code>Db</code>; nếu chưa có, lưu task vừa nhận vào map trước khi kiểm tra chuyển tiếp.
4. Kiểm tra <code>taskPersisted.State → taskQueued.State</code> bằng <code>ValidStateTransition</code>.
5. Nếu hợp lệ và state đích là <code>Scheduled</code>, gọi <code>StartTask</code>; nếu là <code>Completed</code>, gọi <code>StopTask</code>.
6. Nếu chuyển tiếp sai, trả lỗi có state nguồn và state đích. Nếu map cho phép chuyển tiếp nhưng state đích không phải hai giá trị được xử lý, code trả lỗi “We should not get here”.

Trong cách diễn giải ở pp.134–135, state trên task lấy khỏi queue là state đích được yêu cầu; bản ghi trong <code>Db</code> là state hiện tại mà worker biết. Với task mới, code lưu nguyên task trước khi so sánh, vì vậy lần đầu nhận <code>Scheduled</code> trở thành kiểm tra <code>Scheduled → Scheduled</code>; map cho phép bước này rồi worker gọi <code>StartTask</code>.

Listing 4.9 khai báo năm state: <code>Pending</code>, <code>Scheduled</code>, <code>Running</code>, <code>Completed</code> và <code>Failed</code>. Trang 135 mới liệt kê tên; phần giải nghĩa và sơ đồ chuyển tiếp tiếp tục ở p136, thuộc R0136.

Cách làm này giúp thấy một nguyên tắc quan trọng: quyết định có hợp lệ không phải được đưa ra trước khi gọi runtime. Nhưng nó cũng dựa trên giả định đơn giản:

- Queue trả đúng kiểu task; ép kiểu sai có thể làm chương trình panic.
- Worker xử lý theo thứ tự mà queue cung cấp.
- State trong queue đại diện cho state đích.
- Map phản ánh task worker đã xử lý.
- Một ID task không bị gửi lại trong trạng thái gây tạo container trùng.

Cách hiện thực cũng bộc lộ vài giới hạn cụ thể. Giá trị trả về từ <code>Dequeue</code> bị ép kiểu trực tiếp nên kiểu sai sẽ panic. Khi queue rỗng, <code>Error: nil</code> không nói rõ đây là “không có việc” hay một thao tác đã chạy thành công; caller cần một trạng thái kết quả riêng. Map cho phép <code>Running → Running</code>, nhưng <code>RunTask</code> lại không có nhánh xử lý state đích Running nên trả lỗi mặc định. Ngược lại, <code>Scheduled → Scheduled</code> được chấp nhận và gọi <code>StartTask</code>; đây không tự bảo đảm start lặp là an toàn.

Trong hệ thật, service/use case cần xác minh task ID, attempt, phiên bản state và quyền sở hữu worker trước khi gọi Docker. Lệnh lặp cần có cách nhận diện để không tạo side effect lần hai. Việc chỉ kiểm tra hai enum có nằm trong transition map không chưa giải quyết retry, request trùng hoặc phản hồi đến sai thứ tự.

## 19. Lỗi giữa chừng để lại kết quả chưa biết

Mỗi lỗi cần câu trả lời cho hai câu hỏi: runtime đã làm được việc gì, và ai chịu trách nhiệm dọn tiếp?

| Điểm lỗi | Điều có thể đã xảy ra | Phản ứng an toàn |
| --- | --- | --- |
| Pull thất bại | Image có thể chưa có, registry từ chối hoặc stream đứt giữa chừng. | Ghi lỗi pull; đóng stream; retry theo policy có giới hạn. |
| Create trả lỗi rõ ràng | Engine từ chối cấu hình hoặc image không tồn tại. | Không đánh dấu container đã tạo; trả lỗi có ngữ cảnh. |
| Create timeout | Engine có thể chưa tạo hoặc đã tạo nhưng response bị mất. | Tìm theo label/tên ổn định rồi inspect trước khi gửi lại create. |
| Start lỗi sau create | Container có thể còn ở trạng thái created hoặc đã chạy nhưng response thất lạc. | Giữ container ID, inspect; sau đó tiếp tục, dừng hoặc xóa theo trạng thái thật. |
| Start thành công nhưng app chưa khỏe | Process chạy nhưng chưa sẵn sàng nhận request. | Giữ trạng thái runtime riêng; chờ health/readiness hoặc deadline. |
| Stop timeout | Container có thể đã dừng nhưng phản hồi chưa tới, hoặc vẫn đang kết thúc. | Inspect trước khi kết luận; không ghi Completed dựa trên timeout. |
| Stop thành công, remove thất bại | Container đã dừng nhưng còn lại trong daemon. | Ghi state dừng và cleanup pending riêng; thử remove lại theo policy. |
| Container chạy, lưu state lỗi | Runtime có thể chạy trong khi DB worker không ghi được. | Tìm tài nguyên bằng task ID/attempt label và reconcile sau khi storage hồi phục. |

Lỗi timeout khác lỗi từ chối rõ ràng. Timeout cho biết người gọi chưa nhận được kết quả đúng hạn; nó không chứng minh daemon không thực hiện hành động. Khi tác động bên ngoài đã bắt đầu, inspect/reconcile thường an toàn hơn tạo một container mới theo cùng yêu cầu.

## 20. Context cần thuộc về đúng vòng đời

Các lời gọi Docker nhận context để có deadline hoặc bị hủy. Điều đó không có nghĩa context của HTTP request luôn phù hợp cho toàn đời task. API có thể trả <code>202 Accepted</code> rồi kết thúc request trong khi worker tiếp tục thực thi.

Nếu worker dùng context của request và client đóng kết nối, việc pull/start có thể bị hủy dù task đã được lưu. Nếu dùng <code>context.Background()</code> cho mọi thao tác, lời gọi có thể chờ vô hạn. Service cần tạo deadline cho từng thao tác runtime và chọn owner của context theo vòng đời công việc.

Hủy lời gọi API cũng không phải rollback tự động. Nếu context timeout sau create, container có thể đã tồn tại. Hãy lưu đủ identity để worker inspect và hoàn tất cleanup thay vì cho rằng cancel đã xóa side effect.

## 21. Nhiều worker không tự phân phối traffic

Chương 4 minh họa nhiều instance web server trên nhiều worker để giảm phụ thuộc vào một máy. Nếu một worker hỏng, các worker khác có thể còn phục vụ. Điều đó chỉ giúp người dùng khi một lớp khác biết worker nào còn khỏe và chuyển request đến endpoint đang hoạt động.

Orchestrator chọn máy để chạy task. Load balancer/service discovery chọn endpoint để đưa traffic tới. Health/readiness xác định endpoint nào nên được quảng bá. Ba việc liên quan nhưng không thể thay nhau. Chính chương đầu của sách nói Cube không triển khai service discovery, high availability hay load balancing; đừng đọc sơ đồ nhiều worker thành một traffic-routing system hoàn chỉnh.


Figure 4.1 làm rõ hai luồng khác nhau: manager chọn worker để đặt task, còn load balancer ở ngoài ranh giới orchestration system đưa request của người dùng tới các instance web. Trong ví dụ sách, ba instance đặt trên ba machine/worker giúp chia tải tài nguyên; nếu Worker1 hỏng, Figure 4.2 gạch Worker1 và caption nói các node còn lại vẫn trả lời request. Đoạn văn ngay sau Figure 4.1 lại nói lỗi Worker1 sẽ làm mất instance W3, trong khi hình gắn W1 với Worker1; đây có vẻ là nhầm W3/W1 trong prose. Lợi ích resilience chỉ đúng nếu load balancer ngừng gửi request đến instance đã mất và còn đủ capacity ở các instance khác.

## 22. Từ demo trong sách đến một lần start

Demo cuối Chương 4 nối các thành phần vừa xây: chương trình tạo một worker với queue mới và map `Db` trong bộ nhớ, rồi tạo task `test-container-1` ở trạng thái `Scheduled`, dùng image `strm/helloworld-http`. Lần đầu gọi `AddTask` đưa task vào queue; `RunTask` lấy nó ra và đi theo nhánh start. Chương trình nhận `DockerResult`, dừng ngay bằng `panic` nếu có lỗi, rồi chép `ContainerId` vào task để lần xử lý sau biết container nào cần dừng.

Sau khi đợi 30 giây, chương trình tự đặt task sang `Completed`, enqueue lại cùng task và gọi `RunTask` lần nữa. Đây là một demo tuần tự trong một tiến trình: worker giữ trạng thái bằng queue và map cục bộ, không có API manager, kho lưu bền vững hay bộ kiểm tra readiness. Khoảng chờ cố định chỉ làm container có thời gian chạy để người đọc quan sát; nó không chứng minh ứng dụng khỏe. `panic` giúp listing ngắn nhưng cũng kết thúc cả chương trình khi thao tác runtime lỗi.

Trong một terminal khác, `docker ps` cho thấy cổng được publish, chẳng hạn `0.0.0.0:49161->80/tcp`; số cổng host là giá trị runtime cấp và có thể khác ở lần chạy khác. Mở `localhost:<cổng-host>` để gửi request tới web server tĩnh của image. Trang “Hello from …” chứng minh request đã tới container trong lần thử đó, không phải health check tổng quát hay bảo đảm sẵn sàng lâu dài.

Phần tổng kết của sách rút ra ba điều hữu ích: mô hình đơn giản ánh xạ một task vào một container; worker nhận trách nhiệm start/stop và chuyển trạng thái; còn việc ghép queue, task, database cục bộ và wrapper `Docker` giúp các phương thức runtime nhỏ, dễ đọc. Khi thêm nhiều worker như bài tập gợi ý, ta mới chỉ tạo thêm nơi có thể đặt task; việc chọn worker, theo dõi sức khỏe và chuyển traffic vẫn là trách nhiệm riêng.

Ví dụ sau đây chuyển từ demo trong sách sang một tình huống có thêm yêu cầu vận hành: task <code>catalog-api-7</code> cần 0,5 CPU, 512 MiB RAM, image digest đã ghim và cổng nội bộ 8080. Scheduler chọn worker B.

Giả sử task <code>catalog-api-7</code> cần 0,5 CPU, 512 MiB RAM, image digest đã ghim và cổng nội bộ 8080. Scheduler chọn worker B.

| Mốc | Worker biết gì? | Runtime có thể đang ở đâu? | Điều nên ghi |
| --- | --- | --- | --- |
| Task vào queue | Nhận được yêu cầu và trạng thái đích. | Chưa có container. | Task ID, attempt, desired state. |
| Pull xong | Image đã được lấy về. | Chưa có container. | Image reference/digest và kết quả pull. |
| Create trả ID | Có ID container. | Container được tạo nhưng có thể chưa chạy. | Lưu ID ngay, kèm task/attempt/worker. |
| Start trả thành công | Engine nhận start thành công. | Container/process được khởi chạy. | Lưu thời điểm và kết quả runtime. |
| Inspect/readiness đạt | Có quan sát mới về trạng thái. | Runtime báo running; health có thể đã đạt. | Lưu observed state, nguồn và timestamp. |

**Điều kiện thay đổi:** lời gọi start hết deadline ngay sau khi daemon nhận request. Worker chưa biết start có thành công không. Nếu inspect bằng container ID cho thấy container đang chạy, không tạo container thứ hai; tiếp tục theo dõi health. Nếu inspect cho thấy container còn ở trạng thái created, worker có thể thử start lại theo policy. Nếu Engine không trả lời, trạng thái hiện tại vẫn chưa xác định.

## 23. Tự kiểm tra

Worker đã nhận task và gọi create. Response create bị timeout nên chưa có container ID trong kết quả của hàm. API có thể nói “không có container nào được tạo” không?

**Chưa thể nói vậy.** Worker chỉ biết mình chưa nhận được response đúng hạn; daemon có thể đã tạo container nhưng phản hồi bị mất. Nếu task ID được gắn vào label hoặc tên ổn định, worker có thể truy vấn Engine để tìm tài nguyên liên quan. Sau khi biết trạng thái thật mới quyết định tiếp tục, dừng hay xóa. Retry create ngay mà không kiểm tra có thể sinh container trùng.

## 24. Nguồn và phạm vi

- *Build an Orchestrator in Go*, Chương 3, PDF pp.90–97: task chạy trong bối cảnh container; Figure 3.1 về placement (nhãn Worker2 bên phải bị lặp so với caption Worker3); CLI Postgres, port mapping, inspect state trước/sau stop, và curl qua Docker Unix socket tới endpoint inspect. Ghi các sai khác trong ví dụ: <code>--name cube-book</code> nhưng prose nói <code>postgres</code>; giải thích <code>-it</code> nhầm với foreground; psql 9.6/server 13.2 là output lịch sử. P98 mở rộng phần socket và giới thiệu Docker SDK nhưng thuộc block R0098.
- Sách gợi ý *Docker in Action*, Chương 2 ở TIP trang 93 để ôn Docker container và lệnh điều khiển.
- *Build an Orchestrator in Go*, Chương 3, PDF pp.98–105: sáu thao tác SDK và Figure 3.2; các field/type của `Config`; `Docker`/`DockerResult`; ghi rõ prose nói `Docker` có `ContainerId` nhưng Listing 3.7 không in field đó. P105 chỉ mở phần triển khai `Run`; Listing 3.9 bắt đầu ở p106 và thuộc R0106.
- NOTE p99 của sách dẫn tới package Go cũ `github.com/docker/docker` và tài liệu client của package đó; phần này giữ tên API theo ấn bản sách nhưng ưu tiên đường dẫn Docker/Moby hiện hành ở trên khi viết mã mới.
- *Build an Orchestrator in Go*, Chương 3, PDF pp.106–113: Listing 3.9 đầy đủ về context, `ImagePull`, reader và output; chữ ký `ContainerCreate`; mapping Config/HostConfig gồm `NanoCPUs`, `PublishAllPorts` và các cờ restart/remove; pull/create/start/logs/stop/remove trong Listings 3.10–3.14. Các listing không ghép thành một API nguyên tử: start có thể lỗi sau create, log/remove cũng có thể lỗi sau side effect. P114 mở Listing 3.15 và thuộc R0114.
- *Build an Orchestrator in Go*, Chương 3, PDF pp.114–119: Listings 3.15–3.18, helper tạo/dừng container, lệnh chạy mẫu và output, summary về task/Docker/cluster, cùng phần giới thiệu Part 2 Worker. Ghi các sai khác field/hàm trong code được in; p120 mở Chương 4 và thuộc R0120.
- *Build an Orchestrator in Go*, Chương 4, PDF pp.120–127: mục tiêu chương; worker vừa là machine vừa là component; Figure 4.1 về placement và load balancer, Figure 4.2 về node failure, Figure 4.3 về năm thành phần worker; `Task` và `Docker` struct; phần mở đầu queue. Ghi sai khác prose nói Worker1 failure làm mất W3 trong khi hình đánh dấu W1. P128 hoàn tất Listing 4.3 và mở phần task DB, thuộc R0128.
- *Build an Orchestrator in Go*, Chương 4, PDF pp.128–135: hoàn tất Listing 4.3 và ghi đúng `Worker` fields/types; queue FIFO với `Enqueue`/`Dequeue`/`Len`, map `Db` trong bộ nhớ, `TaskCount` chưa được dùng, các Listings 4.4–4.9 về stub, StopTask, StartTask, AddTask và tên state. Ghi lỗi StopTask đánh dấu `Completed` dù stop trả lỗi, cùng giả định map/queue dùng để nhận biết desired state. P136 giải thích state và mở sơ đồ chuyển tiếp, thuộc R0136.
- *Build an Orchestrator in Go*, Chương 4, PDF pp.136–143: Figure 4.4, Table 4.1, stateTransitionMap và Listings 4.10–4.12. Ghi chênh lệch giữa hình, bảng và map; mô tả chính xác các bước RunTask, hành vi khi queue rỗng, type assertion, lưu task mới trước khi validate và nhánh dispatch Scheduled/Completed. P144 bắt đầu demo end-to-end, thuộc R0144.
- Chương 4, PDF pp.144–147: end-to-end worker output, cleanup caveats và summary; thuộc R0144.
- [Docker Engine SDK](https://docs.docker.com/reference/api/engine/sdk/) — SDK Go và cách khởi chạy container qua API.
- [Moby Go client](https://pkg.go.dev/github.com/moby/moby/client) — các operation hiện tại cho pull/create/start/inspect/stop/remove và API client lifecycle.
- [Docker Engine API](https://docs.docker.com/reference/api/engine/) — versioning, tương thích API và client/daemon.
- [Docker: Running containers](https://docs.docker.com/engine/containers/run/) — image reference, tài nguyên, cổng publish và trạng thái/health.
- [Docker CLI: <code>docker run</code>](https://docs.docker.com/reference/cli/docker/container/run/) — cờ interactive, TTY, detached và các tùy chọn tạo/chạy container.
- [Docker: Protect the daemon socket](https://docs.docker.com/engine/security/protect-access/) — quyền truy cập socket cục bộ và cách bảo vệ kết nối daemon từ xa.
- [Docker: Stop a container](https://docs.docker.com/reference/cli/docker/container/stop/) — tín hiệu dừng và thời gian chờ.
- [Docker: Remove a container](https://docs.docker.com/reference/cli/docker/container/rm/) — container và volume đi kèm.
- [Docker: Volumes](https://docs.docker.com/engine/storage/volumes/) — vòng đời dữ liệu trong named và anonymous volume.
- [Docker alternative container runtimes](https://docs.docker.com/engine/daemon/alternative-runtimes/) — Docker Engine/containerd/runc và cách tích hợp runtime khác qua containerd shim.
- [Moby module documentation](https://pkg.go.dev/github.com/moby/moby/v2) — module deprecated từ Docker Engine v29, các module client/API hiện hành và migration.
- [Docker: Restart policies](https://docs.docker.com/engine/containers/start-containers-automatically/) — trách nhiệm tự khởi động lại ở Docker.
- [Go context](https://go.dev/blog/context) — deadline và cancellation đi theo API boundary.
- [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces) — interface ownership là hướng dẫn thiết kế, không phải ngữ nghĩa ngôn ngữ.

Note này dùng Cube để học ranh giới worker/runtime. Nó không xây production scheduler, manager high availability, service discovery, load balancer, registry secret manager hay cơ chế persistence; các chương sau và các note chuyên đề mới đi sâu vào chúng.


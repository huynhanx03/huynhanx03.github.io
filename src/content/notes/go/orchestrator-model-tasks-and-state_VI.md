---
title: "Task trong orchestrator: ý định, trạng thái và người chịu trách nhiệm"
category: "Go"
tags: ["golang", "orchestrator", "state-machine", "containers", "system-design"]
description: "Lần theo một task từ lúc người dùng gửi yêu cầu đến khi worker xác nhận container chạy, rồi phân biệt dữ liệu, ý định, quan sát và trách nhiệm của từng thành phần."
updated: 2026-11-27
translationKey: "go/orchestrator-model-tasks-and-state"
---

Bạn gửi yêu cầu chạy một API tên <code>report-api</code>. Màn hình lập tức hiện “đã nhận”, nhưng vài giây sau task vẫn chưa chạy: manager còn phải chọn worker, worker phải gọi Docker, và container có thể chưa khởi động được. Nếu gom mọi mốc đó thành một biến <code>State</code> rồi coi phản hồi API là kết quả cuối, giao diện sẽ báo điều hệ thống chưa xác nhận.

Bài này lần theo một task qua các thành phần của orchestrator. Ta sẽ giữ ba câu hỏi riêng: người dùng muốn điều gì, manager đã yêu cầu điều gì, và worker/runtime quan sát thấy điều gì. Cách tách này giúp state machine có nghĩa rõ ràng, còn model vẫn chỉ giữ dữ liệu.

## 1. Được nhận yêu cầu chưa có nghĩa là task đã chạy

Một API có thể nhận và lưu yêu cầu trước khi công việc bắt đầu. Với HTTP, phản hồi <code>202 Accepted</code> có nghĩa yêu cầu được chấp nhận để xử lý nhưng việc xử lý chưa hoàn tất; phản hồi nên cho người gọi biết cách xem trạng thái tiếp theo. Vì vậy, nếu manager trả <code>202</code> sau khi lưu task, nó chưa được phép hiển thị container là đang chạy.

Ta cần tách ít nhất bốn mốc:

1. Manager xác thực và lưu yêu cầu.
2. Scheduler chọn worker phù hợp.
3. Worker nhận lệnh và yêu cầu runtime tạo, khởi động container.
4. Worker quan sát được container ở trạng thái cần thiết rồi báo lại.

Phản hồi ở một mốc không tự chứng minh các mốc sau đã xảy ra. Bài [API bất đồng bộ và công việc chạy nền](/vi/notes/go/api-bulk-operations-and-async-jobs/) đi sâu vào hợp đồng theo dõi tiến độ; bài này dùng cùng ranh giới đó để đọc trạng thái của một hệ thống nhiều thành phần.

Trong Go, <code>http.Handler.ServeHTTP</code> ghi response rồi trả về; sau khi method trả về, handler không được tiếp tục dùng <code>ResponseWriter</code>. Nếu task còn chạy nền, hãy lưu ID/trạng thái để một thành phần có vòng đời riêng tiếp tục xử lý, rồi cho client hỏi trạng thái qua API. Không giữ <code>ResponseWriter</code> của request trong goroutine chạy sau khi handler kết thúc.

## 2. Task, job và cluster là ba cấp khác nhau

Orchestrator giải quyết một vấn đề vận hành đã thay đổi theo thời gian. Khi ứng dụng gắn với máy vật lý và hệ điều hành riêng, mỗi nhóm còn có thể dùng một quy trình triển khai khác nhau. Virtual machine giúp đóng gói nhiều guest OS lên một máy vật lý, cải thiện mức sử dụng máy và chi phí vận hành. Nhưng ứng dụng vẫn gắn với hệ điều hành bên trong VM; muốn chạy nhiều bản của cùng ứng dụng thường vẫn phải tạo nhiều VM. Container giúp chuẩn hóa cách chạy tiến trình trên host; orchestrator thêm một nơi thống nhất để triển khai, tăng/giảm số bản chạy và quản lý chúng. Sơ đồ 1.1 trong sách cho thấy ứng dụng từng gắn trực tiếp với máy và hệ điều hành riêng; phần mô tả của sách tiếp tục hành trình qua ảo hóa rồi đến container.

Hình 1.1 cụ thể hóa sự phân mảnh đó: CRM chạy trên máy Dell/SUSE, ứng dụng tùy chỉnh trên Compaq/Debian, phần mềm tài chính trên IBM/Unix và DBMS trên Supermicro/Red Hat. Mỗi ứng dụng có yêu cầu phần cứng, hệ điều hành và quy trình phát hành riêng. Nhóm database còn nhận bản cập nhật trên CD rồi dùng script riêng để cài lên các máy chủ; Michelle tự tải và cập nhật hệ thống tài chính. Đây là ví dụ trong sách về chi phí phối hợp và bảo trì của một fleet không đồng nhất, không phải quy trình triển khai điển hình ngày nay.

Theo dòng thời gian mà chương này kể, ảo hóa phát triển mạnh vào đầu đến giữa thập niên 2000. Đến giữa thập niên 2010, Docker đưa container đến với nhiều người dùng hơn; Docker không phát minh ra ý tưởng container. Sách dẫn một bài lịch sử container truy ngược ý tưởng này tới năm 1979; đó là mốc lịch sử được trích dẫn, không phải nói Docker đã tồn tại từ thời điểm ấy. Kubernetes xuất hiện trong cùng giai đoạn như một hệ thống điều phối container. Đây là bối cảnh lịch sử trong sách, còn điểm cốt lõi của mô hình là chuyển từ triển khai riêng lẻ trên từng máy sang quản lý workload qua một fleet.

Bảng 1.1 gom lợi ích của fleet chuẩn hóa thành ba thay đổi: từ nhiều nhà cung cấp phần cứng sang một nhà cung cấp hoặc cloud provider, từ nhiều hệ điều hành sang một hệ điều hành chung, và từ runtime do từng vendor áp đặt sang ứng dụng được xây theo chuẩn container/orchestration. Chương kể hệ thống tài chính của Michelle chỉ được vendor chứng nhận trên AIX, nên công ty phải dùng máy IBM kiến trúc RISC; Debian không được hỗ trợ. Chuẩn hóa giảm sự khác nhau giữa các fleet và quy trình triển khai, nhưng vẫn phải tôn trọng hợp đồng hỗ trợ của ứng dụng.

Trong chương này, <em>orchestrator</em> là hệ thống tự động triển khai, tăng/giảm và quản lý vòng đời container. Sách ví scheduler của nó với bộ lập lịch CPU, nhưng đối tượng khác nhau: bộ lập lịch hệ điều hành phân phối CPU cho process, còn scheduler của orchestrator chọn máy chạy task/container. Container là workload thường gặp, không phải loại duy nhất; ví dụ Nomad mà sách nêu còn có Java, command và QEMU VM runner bên cạnh Docker. Đây là các loại workload trong ví dụ của sách, không phải cam kết rằng mọi phiên bản hay mọi orchestrator đều hỗ trợ chúng.

Lời tựa kể một ví dụ lịch sử: Ganeti quản lý các cụm virtual machine trước khi hệ thống nội bộ của Google chuyển sang Borg. Đây là hồi tưởng về môi trường của tác giả, không phải lộ trình bắt buộc cho mọi tổ chức. Nó nhắc ta rằng orchestrator quản lý vòng đời workload trên một nhóm máy; workload đó có thể là VM hoặc container, tùy hệ thống.

Trong mô hình của sách, <em>task</em> là đơn vị công việc nhỏ nhất và thường chạy trong một container. Một task có thể là một bản chạy của reverse proxy, một API server hoặc một tiến trình làm việc liên tục. Nó cần một ID, image và các yêu cầu như CPU, bộ nhớ, dung lượng đĩa cùng chính sách xử lý khi tiến trình dừng.

<em>Job</em> là một nhóm task phục vụ một công việc lớn hơn. Một job có thể ghép API server với reverse proxy, quy định số bản chạy, vùng triển khai và việc công việc chạy mãi hay kết thúc. Sách dùng nghĩa tổng quát này; nó không đồng nghĩa riêng với tài nguyên <code>Job</code> chuyên chạy đến khi hoàn tất trong Kubernetes. Chương còn đặt khái niệm job cạnh các resource <code>Deployment</code>, <code>ReplicaSet</code>, <code>StatefulSet</code>, <code>DaemonSet</code> và <code>Job</code> như những cách cụ thể để biểu diễn workload. Hãy hiểu đó là phép liên hệ của sách, không phải các resource này có cùng API hay ngữ nghĩa. Phần thực hành của sách thu hẹp phạm vi, chỉ quản lý task.

<em>Cluster</em> là nhóm máy và thành phần manager/worker cùng vận hành các task. Sách lưu ý một cluster có thể chạy trên một máy vật lý hoặc máy ảo; hệ thống nhiều máy thường bắt đầu từ vài máy và có thể mở rộng từ khoảng năm máy lên hàng nghìn máy hoặc hơn. Đây là mô tả quy mô trong sách, không phải ngưỡng bắt buộc để gọi một nhóm máy là cluster. Dù có bao nhiêu máy, từ “cluster” tự nó cũng không nói rằng manager có dự phòng hay hệ thống chịu được mọi lỗi; HA và khả năng mở rộng phụ thuộc vào quyết định thiết kế của các thành phần bên trong.

## 3. Theo một yêu cầu từ người dùng đến runtime

Ta có thể hình dung đường đi chính như sau:

~~~text
Người dùng
   │ gửi yêu cầu và hỏi trạng thái
   ▼
Manager API ──► Manager service ──► Scheduler
                   │                   │ chọn worker
                   ▼                   ▼
              Manager store      Worker API × N
                                  ├──► Local store × N
                                  ├──► Docker Engine ──► container/task
                                  └──► Manager báo trạng thái quan sát
~~~

Người dùng có thể đi qua CLI, web UI hoặc client khác; các giao diện ấy gửi yêu cầu vào Manager API. Trong Cube, CLI khởi động manager/worker, gửi lệnh start/stop task, hỏi trạng thái task và xem thông tin worker. Manager là điểm vào chính: nó nhận yêu cầu, lưu task, gọi scheduler, điều phối lệnh đến worker và trả trạng thái. Nó cũng thu số task, CPU load và bộ nhớ/đĩa còn lại từ worker để đưa vào quyết định lập lịch. Worker có API hướng nội bộ để manager giao task và lấy số liệu. Worker chịu trách nhiệm cho các task trên máy của nó; runtime như Docker thực hiện việc tạo và chạy container. Manager và worker có thể đều lưu thông tin task: manager giữ góc nhìn cấp cluster, còn worker giữ dữ liệu phục vụ phạm vi trên máy đó. Vì vậy, hai ô storage trong hình không nên được hiểu là hai bản sao luôn đồng bộ.

Hình 1.4 vẽ mental model tối giản của chương: manager kết nối với scheduler và kho dữ liệu của manager, rồi gửi yêu cầu qua API tới các worker; mỗi worker có kho cục bộ và quản lý các task trên máy mình. Sơ đồ giúp thấy các vai trò và luồng phối hợp, chứ chưa quy định giao thức mạng, bảo đảm đồng bộ giữa hai kho hay một kiến trúc production hoàn chỉnh.

Figure 2.1 vẽ lại luồng này khi bắt đầu dựng code: người dùng gọi Manager API; manager lưu task toàn hệ thống, giữ danh sách worker cùng metrics, rồi dùng scheduler với ba pha <em>feasibility</em>, <em>scoring</em> và <em>picking</em> để chọn nơi chạy. Manager gửi task qua Worker API và lấy metrics về; mỗi worker giữ dữ liệu cho task trên máy mình. Hình giúp gắn từng trách nhiệm với package sắp tạo, nhưng hai kho dữ liệu vẫn là hai phạm vi khác nhau, không phải bản sao được bảo đảm đồng bộ.

Các hệ thống trong sách giữ những vai trò tương tự nhưng khác tên và cách ghép thành phần. Bảng dưới đây tóm tắt đúng các sơ đồ của chương; đây là đối chiếu theo bản sách, không phải cam kết về kiến trúc hiện tại của từng sản phẩm.

| Hệ thống | Tên vai trò trong sách | Điểm đáng chú ý trong sơ đồ |
| --- | --- | --- |
| Google Borg | Manager là <code>BorgMaster</code>; worker là <code>Borglet</code>. | Hình 1.5 vẽ một cell có nhiều BorgMaster, scheduler riêng, persistent store dựa trên Paxos, read/UI shard và link shard. Người vận hành đi vào qua config file/ <code>borgcfg</code> hoặc command-line tools; browser dùng đường read/UI. Borglet chạy task trong container. Đây là kiến trúc tham chiếu của Borg, không phải thành phần Cube cần có. |
| Apache Mesos | Manager là <code>master</code>; worker là <code>agent</code>. | Hình 1.6 cho thấy các framework như Hadoop và MPI có scheduler riêng đăng ký với master, nhận resource offer rồi dùng executor trên agent để chạy task. Sơ đồ còn có master đang hoạt động, standby master và ZooKeeper quorum; một agent có thể chạy executor của nhiều framework. |
| Kubernetes | Manager tương ứng với <code>control plane</code>; worker trên node là <code>kubelet</code>. | Hình 1.7 tách control plane khỏi các node. Sách mô tả job/task qua Kubernetes API object; sơ đồ có API server, controller manager, scheduler, etcd, cloud controller manager tùy chọn, cùng kubelet và kube-proxy trên mỗi node. Các tên này giúp nhận diện vai trò; chúng không đồng nghĩa với API hay state machine của Cube. |
| HashiCorp Nomad | Manager là <code>server</code>; worker là <code>client</code>. | Hình 1.8 vẽ server leader/follower, replication và forwarding giữa server; client ở các data center gọi server qua RPC. Sách vẫn dùng các khái niệm scheduler, job, task và cluster. |

Cube mượn bộ khung manager, worker, scheduler và CLI, nhưng sách nói rõ thiết kế này đơn giản và kém resilient hơn Borg, Kubernetes hay Nomad. Hình 1.9 là sơ đồ ảnh-only ở p50, có caption p51 và phần giải thích tiếp tục ở p52 trước khi mục công cụ bắt đầu. Sơ đồ cho thấy manager API nhận yêu cầu gửi/dừng job và truy vấn trạng thái job/worker; manager lưu job, giữ danh sách worker cùng metrics, rồi dùng scheduler để quyết định vị trí chạy. Manager gửi task qua API của worker và hỏi số liệu từ đó; worker giữ task cục bộ, gọi runtime và cung cấp metrics. Các ô <em>feasibility</em>, <em>scoring</em> và <em>picking</em> là ba pha scheduler đã giải thích ở §9. Hình dùng từ “job” ở API/storage, còn phần triển khai Cube của sách tập trung vào task như đơn vị quản lý; đây là khác biệt giữa mental model và phạm vi code, không phải hai tên cho cùng một object. Hình 1.9 làm rõ sơ đồ, nhưng không biến Cube thành hệ thống có dự phòng hoặc production-ready; giới hạn đó được bàn ở §16.

## 4. Task là yêu cầu; container là một lần thực thi

Task mô tả công việc mà người dùng muốn hệ thống duy trì. Container là một đối tượng runtime cụ thể trên một worker. Một task có thể chưa có container nào vì còn chờ lịch; sau lỗi và retry, cùng task logic có thể đã có nhiều container ID qua các lần thử.

Container cũng không phải máy ảo. Hình 1.2 cho thấy mỗi VM có guest OS riêng, với kernel, network stack và tài nguyên ảo hóa của nó, chạy phía trên hypervisor và máy vật lý. Hình 1.3 chuyển sang một stack khác: ứng dụng và thư viện nằm trong container, phía trên container engine; bên dưới là hệ điều hành host và máy vật lý. Container không mang một guest OS/kernel thứ hai: tiến trình container vẫn dựa vào kernel của host, trong khi namespace tạo các góc nhìn bị cô lập và cgroup có thể giới hạn hoặc thống kê tài nguyên. Hình 1.3 mô tả ứng dụng có “cảm giác” như đang chạy một mình và thấy tài nguyên hệ điều hành; đây là góc nhìn được cô lập, không phải lời hứa rằng container được dùng tài nguyên host vô hạn. Mức nhìn thấy và mức sử dụng thực tế vẫn phụ thuộc namespace, cgroup và cấu hình runtime. Tùy cấu hình, container có thể có network namespace riêng và giới hạn CPU/bộ nhớ; không nên suy ra “dùng chung kernel” đồng nghĩa “không có cô lập mạng hay giới hạn tài nguyên”. Vì network namespace cũng cô lập socket và số cổng, nhiều container có thể cùng lắng nghe cổng TCP 80 bên trong. Muốn truy cập dịch vụ từ host hoặc bên ngoài, cần publish một mapping, chẳng hạn <code>-p 8080:80</code> để nối cổng 8080 trên host tới cổng 80 trong container. Nếu chỉ muốn host truy cập, có thể bind vào <code>127.0.0.1</code>; Docker mặc định có thể publish trên mọi địa chỉ host khi không chỉ định địa chỉ. Docker còn cảnh báo rằng các bản Engine cũ hơn 28.0.0 có thể để máy cùng phân đoạn Layer 2 truy cập cổng đã bind vào localhost, nên hãy kiểm tra phiên bản runtime và cấu hình thật. Xem thêm bài [namespace và cgroup](/vi/notes/operating-system/container-namespaces-cgroups/), [giới hạn runtime trong container](/vi/notes/go/runtime-limits-in-containers/), [Linux network namespaces](https://man7.org/linux/man-pages/man7/network_namespaces.7.html) và [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/).

Vì hai đối tượng có vòng đời khác nhau, hãy lưu ID task và ID container thành hai trường riêng. Nếu chỉ lưu image hoặc tên dễ đọc, manager khó phân biệt yêu cầu của người dùng với lần thực thi hiện tại trên worker nào.

## 5. State machine năm trạng thái trong mô hình của sách

Sách phác họa vòng đời task bằng năm trạng thái. Đây là khung để các thành phần nói cùng một ngôn ngữ, không phải mô tả mọi trạng thái mà một production API bắt buộc phải có.

| Trạng thái | Ý nghĩa trong mô hình | Bằng chứng phù hợp |
| --- | --- | --- |
| <code>Pending</code> | Yêu cầu đã vào hệ thống, đang chờ được lập lịch. | Manager đã lưu task; chưa có worker được xác nhận. |
| <code>Scheduled</code> | Manager đã chọn worker và đang chuyển việc sang đó hoặc worker đang bắt đầu. | Có worker được gán; chưa đủ để kết luận tiến trình đã chạy. |
| <code>Running</code> | Worker/runtime đã khởi động task thành công. | Worker hoặc runtime báo container đang chạy tại thời điểm quan sát. |
| <code>Completed</code> | Task hoàn tất thành công hoặc người dùng đã yêu cầu dừng theo cách mô hình của sách gộp lại. | Có kết quả kết thúc hoặc xác nhận dừng. |
| <code>Failed</code> | Không thể lập lịch theo khung tối giản, hoặc task dừng bất thường. | Có lý do thất bại và thành phần quan sát lỗi. |

Figure 2.2 làm rõ các nhánh của mô hình: <code>Pending</code> được kiểm tra xem có thể lập lịch không; nếu không thì sang <code>Failed</code>, nếu có thì sang <code>Scheduled</code>. Sau đó hệ thống kiểm tra task có khởi chạy thành công không; thất bại dẫn tới <code>Failed</code>, thành công dẫn tới <code>Running</code>. Cuối cùng, dừng thành công dẫn tới <code>Completed</code>, còn dừng lỗi dẫn tới <code>Failed</code>. Sơ đồ không vẽ vòng retry hay quy định restart policy; nó là lifecycle tối giản để thống nhất từ vựng, không phải hợp đồng trạng thái production.

Đường đi tiêu biểu là <code>Pending → Scheduled → Running → Completed</code>. Nếu task không thể chạy hoặc tiến trình gặp lỗi, đường đi có thể kết thúc ở <code>Failed</code>. Trong danh sách vai trò ở Chương 1, worker phải thử khởi động lại khi task lỗi; riêng điều đó chưa quy định số lần, backoff hay lúc nào dừng. Task vẫn cần một restart policy cụ thể. Nếu cần nhìn từng lần thử, một giá trị terminal duy nhất chưa đủ: ta phải lưu attempt và kết quả retry.
Có một khác biệt nhỏ giữa hai chương cần giữ rõ: Chương 2 gộp cả chạy xong bình thường lẫn người dùng yêu cầu dừng vào <code>Completed</code>, còn Chương 4 mô tả <code>Completed</code> là task hoàn thành bình thường. Vì vậy, enum của sách là mô hình học tập chứ chưa phải hợp đồng sản phẩm nhất quán. API thật nên tách <code>Succeeded</code> khỏi <code>Stopped</code>/<code>Cancelled</code> nếu người dùng cần biết vì sao task kết thúc.

Trong API thực tế, nhóm có thể tách <code>Succeeded</code>, <code>Stopped</code>, <code>Cancelled</code>, <code>Starting</code>, <code>Stopping</code>, <code>Unschedulable</code> hoặc <code>Unknown</code>. Chỉ thêm trạng thái khi nó giúp người dùng hoặc service phân biệt kết quả có ý nghĩa; nếu không, mỗi trạng thái mới lại tạo thêm chuyển tiếp, lưu trữ và cách tương thích cần quản lý.

## 6. Ý định và trạng thái quan sát được trả lời hai câu hỏi

<em>Desired state</em> trả lời “người dùng hoặc controller muốn task ở trạng thái nào?”. <em>Observed state</em> trả lời “worker/runtime gần nhất báo điều gì?”. Hai giá trị có thể khác nhau trong một khoảng thời gian bình thường.

Ví dụ, người dùng vừa yêu cầu dừng task. Manager lưu ý định <code>Stopped</code> rồi gửi lệnh đến worker. Trong lúc mạng chậm hoặc container đang nhận tín hiệu kết thúc, mong muốn đã là dừng nhưng container vẫn còn chạy. Manager nên trả về trạng thái như <code>Stopping</code> hoặc “đang chờ xác nhận”, thay vì báo đã dừng.

Ngược lại, người dùng muốn task tiếp tục chạy nhưng worker quan sát container đã thoát. Khi đó desired vẫn là <code>Running</code>, observed là <code>Failed</code> hoặc <code>Exited</code>; controller có thể áp dụng restart policy. Trạng thái manager lưu vì thế nên kèm thời điểm và nguồn quan sát. Một giá trị <code>Running</code> cũ không chứng minh runtime vẫn chạy sau khi worker mất kết nối.

Tách hai chiều này không đòi hỏi bắt đầu bằng hệ thống phân tán phức tạp. Nó chỉ buộc ta không gán cho một biến dữ liệu nhiều nghĩa cùng lúc.

## 7. Model giữ dữ liệu; service quyết định chuyển trạng thái

### Skeleton là bộ khung để suy nghĩ, chưa phải thiết kế cuối

Part 1 đi theo một thứ tự có chủ ý: Chương 1 xây mental model từ các thành phần; Chương 2 chuyển mô hình đó thành skeleton code; Chương 3 mở rộng struct <code>Task</code> thành dữ liệu đủ cụ thể cho bài tập. Mỗi bước thêm chi tiết sau khi vai trò trước đó đã rõ. Tác giả dùng cách làm với <code>Task</code> để minh họa quy trình sẽ áp dụng khi phát triển phần còn lại của Cube.

Chương 2 bắt đầu bằng cách biến sơ đồ ở Chương 1 thành skeleton code. Sách so sánh việc này với dựng khung một ngôi nhà: các thành phần lớn và ranh giới xuất hiện trước, còn chi tiết được thêm sau. Khung có thể đổi khi ta hiểu rõ hơn về implementation; nó giúp suy nghĩ cụ thể mà chưa phải chốt mọi quyết định.

Ví dụ ban đầu của sách đặt <code>main.go</code> ở thư mục gốc, rồi tạo các package <code>manager</code>, <code>node</code>, <code>scheduler</code>, <code>task</code> và <code>worker</code>, mỗi package có file Go tương ứng. Manager, worker và scheduler là ba thành phần dễ thấy trong sơ đồ, nhưng task là nền dữ liệu mà cả ba cùng xử lý. Bởi vậy chương bắt đầu với task trước. Đây là cách chia file cho bài tập Cube, không phải cấu trúc thư mục bắt buộc cho mọi ứng dụng Go.

### Task của sách giữ cả yêu cầu lẫn thông tin runtime

Trong các listing của Chương 2, sách xây dần một struct <code>Task</code>. Bản đầu có ID, tên dễ đọc và state; các bản sau thêm thông tin cần để worker chạy một Docker container, tài nguyên yêu cầu, cổng mạng, chính sách restart và thời gian chạy.

| Nhóm trường trong struct của sách | Trường và kiểu ở listing cuối | Ý nghĩa |
| --- | --- | --- |
| Định danh và lifecycle | <code>ID uuid.UUID</code>, <code>Name string</code>, <code>State State</code> | UUID xác định task; Name giúp người vận hành đọc log/CLI; State dùng kiểu <code>State</code> do sách định nghĩa. Listing 2.1 dùng <code>type State int</code> và <code>iota</code> để đặt tên cho năm giá trị thay vì rải số nguyên trong code. |
| Image và runtime object | <code>Image string</code>, <code>ContainerID string</code> | Image là image Docker người dùng yêu cầu; ContainerID nhận diện container cụ thể do runtime tạo. Một task có thể còn tồn tại sau khi container cũ kết thúc hoặc được thử chạy lại, nên hai ID không thay thế nhau. |
| Tài nguyên | <code>CPU float64</code>, <code>Memory int64</code>, <code>Disk int64</code> | Mô tả nhu cầu tài nguyên mà scheduler cần xem xét. Listing 2.3 dùng <code>int</code> cho memory/disk; listing cuối đổi chúng sang <code>int64</code> và thêm CPU. |
| Mạng và restart | <code>ExposedPorts nat.PortSet</code>, <code>PortBindings map[string]string</code>, <code>RestartPolicy string</code> | Đây là các trường gắn với Docker trong bài tập. Sách nói chúng giúp máy cấp đúng cổng cho task và làm task khả dụng trên mạng; restart policy nói hệ thống nên làm gì khi task dừng bất ngờ. Khi triển khai, cần giữ rõ phân biệt ở §4: khai báo cổng không tự xuất bản cổng ra host; muốn truy cập từ ngoài cần port publishing/binding. |
| Thời gian | <code>StartTime time.Time</code>, <code>FinishTime time.Time</code> | Ghi lúc task bắt đầu/kết thúc; sách nêu đây không phải trường bắt buộc để chạy task nhưng hữu ích khi hiển thị trong CLI. |

UUID có độ dài 128 bit. Sách nói xác suất tạo trùng trong thực tế cực thấp, nhưng không phải bất khả thi; UUID là định danh có xác suất duy nhất rất cao chứ không phải bằng chứng toán học rằng va chạm không thể xảy ra. Bản ghi người dùng nên giữ ID ổn định, còn <code>ContainerID</code> mô tả một đối tượng runtime cụ thể.

Task của sách đặt tất cả những trường này trong một struct duy nhất. Bảng trên ghi lại đúng phạm vi của listing; mô hình <code>TaskSpec</code>/<code>TaskStatus</code> minh họa dưới đây được tách thành hai nhóm để giải thích rõ yêu cầu và quan sát, không phải struct nguyên văn của sách.

~~~go
package task

import "time"

type DesiredState string
type ObservedState string

type TaskSpec struct {
	ID            string
	Name          string
	Image         string
	CPUCores      float64
	MemoryBytes   int64
	DiskBytes     int64
	ExposedPorts  []string
	PortBindings  map[string]string
	RestartPolicy string
}

type TaskStatus struct {
	Desired       DesiredState
	Observed      ObservedState
	WorkerID      string
	ContainerID   string
	Attempt       int
	StartedAt     time.Time
	FinishedAt    time.Time
	ObservedAt    time.Time
	LastError     string
}
~~~

Đây là khung dữ liệu để làm rõ ranh giới, không phải contract API hoàn chỉnh. <code>TaskSpec</code> mô tả yêu cầu; <code>TaskStatus</code> ghi ý định và quan sát. Các struct không tự xác thực image, không chọn worker và không đổi state. Những quy tắc đó thuộc orchestrator service/use case; worker adapter gọi Docker và chuyển kết quả về dạng mà service hiểu.

Nếu chỉ làm bản tối giản của sách, ta có thể giữ một trường <code>State</code> trên task. Nhưng khi đó tài liệu và API phải nói rõ nó là trạng thái mong muốn, trạng thái manager đã lưu hay trạng thái runtime quan sát được. Mô hình càng dùng chung nhiều thành phần, sự mơ hồ này càng đắt.

## 8. Lệnh yêu cầu chuyển trạng thái khác với sự kiện đã xảy ra

Chương 2 giới thiệu <code>TaskEvent</code> gồm ID, state đích, timestamp và task; hệ thống dùng nó để kích hoạt chuyển trạng thái. Trong skeleton của sách, timestamp ghi lúc event được yêu cầu. Nó chưa chứng minh worker đã nhận lệnh hay runtime đã chuyển trạng thái. Event này là object nội bộ của Cube; người dùng không thao tác trực tiếp với nó.

Listing 2.5 dùng đúng bốn trường sau:

| Trường | Kiểu trong sách | Ý nghĩa trong skeleton |
| --- | --- | --- |
| <code>ID</code> | <code>uuid.UUID</code> | Nhận diện event. |
| <code>State</code> | <code>State</code> | State mà task được yêu cầu chuyển tới. |
| <code>Timestamp</code> | <code>time.Time</code> | Thời điểm yêu cầu chuyển state được tạo. |
| <code>Task</code> | <code>Task</code> | Task mà event tác động tới. |

Tên <code>TaskEvent</code> không biến timestamp thành thời điểm hoàn tất. Muốn ghi nhận kết quả, worker/runtime cần gửi bằng chứng riêng; nếu không, event chỉ cho biết hệ thống đã yêu cầu chuyển state.

Khi xây API rõ nghĩa, hãy phân biệt <em>command</em> với <em>event</em>. <code>StopTask</code> là lệnh: người dùng yêu cầu hệ thống dừng. <code>ContainerStopped</code> là sự kiện: worker/runtime xác nhận tiến trình đã dừng. Lệnh có thể bị từ chối hoặc hết hạn; không nên ghi nó như thể việc dừng đã thành công.

Ta không cần triển khai event sourcing chỉ vì sách dùng cấu trúc <code>TaskEvent</code>. Bản ghi trạng thái hiện tại cộng với event log có giới hạn thường đủ để trả lời “ai yêu cầu gì, lúc nào, worker báo gì, lần thử nào thất bại?”. Chọn cấu trúc theo câu hỏi cần điều tra và chính sách lưu dữ liệu.

## 9. Scheduler lọc worker, chấm điểm rồi chọn

Sách so sánh scheduler của orchestrator với bộ lập lịch CPU: cả hai đều chọn nơi thực thi, nhưng một bên chọn máy cho task/container, bên kia phân phối CPU time cho process. Chương nêu E-PVM trong Borg như một ví dụ scheduler chấm điểm nhiều biến rồi chọn node có điểm tốt nhất; đây là ví dụ về cách ra quyết định, không phải thuật toán duy nhất.

Scheduler của Cube có ba pha theo đúng thứ tự:

1. **Feasibility:** bỏ worker không đáp ứng điều kiện cứng, chẳng hạn thiếu bộ nhớ hoặc dung lượng cần thiết.
2. **Scoring:** chấm những worker còn lại theo chính sách như phân tán tải hoặc gom task vào ít máy hơn.
3. **Picking:** chọn ứng viên có điểm phù hợp nhất theo quy tắc đã định.

Sách dùng ví dụ mua xe để làm rõ ba bước: loại xe vượt ngân sách $10.000 ở feasibility; chấm những xe còn lại theo mức tiết kiệm nhiên liệu, màu sắc hay độ an toàn ở scoring; rồi picking chọn điểm cao nhất hoặc thấp nhất tùy quy ước. Điểm số chỉ có nghĩa khi policy nói rõ tiêu chí và chiều so sánh.

Sách đặt ba pha này sau một <code>Scheduler</code> interface. Listing 2.10 ở p83 khai báo ba method <code>SelectCandidateNodes</code>, <code>Score</code> và <code>Pick</code>, nhưng chưa nhận đầu vào hay trả kết quả. Khung này mới gọi tên các hành vi; nó chưa cho thấy candidates, điểm số hay worker đã chọn được truyền về Manager ra sao. Callout “Interfaces in Go” ở p81 giải thích interface như hợp đồng hành vi: kiểu nào cung cấp các method cần thiết thì có thể dùng ở nơi nhận interface. Trong Go, việc thỏa interface là ngầm định; xem thêm [bài về interface](/vi/notes/go/interfaces/). Manager có thể gọi cùng hợp đồng dù policy bên dưới là round-robin hay bộ chấm điểm tài nguyên. Interface giúp thay policy mà không đổi luồng điều phối của manager; nó không tự làm scheduler thông minh hơn, bảo đảm policy đúng hay kiểm tra kết quả chọn.

Round-robin chỉ xoay lượt giữa các worker; nếu không có bước kiểm tra tài nguyên, nó có thể giao task cho máy không đáp ứng yêu cầu. Ngược lại, scheduler phức tạp hơn cũng không thể chọn đúng nếu số liệu worker đã cũ. Manager phải biết số liệu được lấy lúc nào và nên dành trước tài nguyên mà nó vừa cấp. Nếu hai yêu cầu cùng đọc một snapshot rồi cùng cấp hết một phần dung lượng còn trống, tổng task có thể vượt capacity dù từng phép chọn riêng lẻ đều “hợp lệ”.

Sách còn đặt ra hai mục tiêu placement có thể kéo theo policy khác nhau: dồn nhiều task lên một worker thay vì rải mỗi task sang nhiều worker, hoặc phân tán task trong cả pool để giảm nguy cơ một phần tài nguyên bị thiếu. Không có lựa chọn luôn tốt hơn; tiêu chí scoring cần thể hiện mục tiêu của workload và giới hạn sức chứa.

Không có worker khả thi cũng chưa luôn đồng nghĩa cấu hình task sai. Có thể tải tạm thời đang cao; có thể người dùng yêu cầu nhiều bộ nhớ hơn mọi node có; cũng có thể image hoặc ràng buộc placement không hợp lệ. Một API cần giữ lý do để người vận hành phân biệt “chờ tài nguyên” với “yêu cầu không thể đáp ứng”.

## 10. Worker chạy task; node mô tả máy

Worker là thành phần phần mềm nhận lệnh từ manager, gọi runtime để chạy task, giữ trạng thái cục bộ và cung cấp metrics. Listing 2.6 thể hiện phạm vi dữ liệu của nó:

| Trường | Kiểu trong sách | Vai trò |
| --- | --- | --- |
| <code>Name</code> | <code>string</code> | Tên worker. |
| <code>Queue</code> | <code>queue.Queue</code> | Hàng đợi việc nhận từ manager; sách dùng queue FIFO từ <code>golang-collections</code>. |
| <code>Db</code> | <code>map[uuid.UUID]*task.Task</code> | Task mà worker quản lý cục bộ, tra theo UUID. Đây là map trong bộ nhớ của skeleton, không phải database bền vững. |
| <code>TaskCount</code> | <code>int</code> | Số task worker đang giữ, dùng để tiện theo dõi. |

Ở mental model trong Chương 1, manager nhận yêu cầu start/stop, chọn worker, giao việc và theo dõi task; worker chạy container Docker, nhận lệnh từ manager, giữ trạng thái task cục bộ và cung cấp số liệu sức khỏe/tài nguyên để manager hỏi định kỳ. Nếu task gặp lỗi, worker thử khởi động lại; sách chưa ấn định số lần thử, backoff hay điều kiện dừng, nên không được coi câu này là một restart policy hoàn chỉnh. Phần triển khai của Cube còn đơn giản hơn: Listing 2.7 mới phác method, chưa thực hiện các hành vi đó.

Queue trong skeleton giúp worker xử lý lệnh theo FIFO; thứ tự FIFO ở một queue không tạo ra thứ tự toàn cluster hay ưu tiên giữa các task. Các method <code>RunTask</code>, <code>StartTask</code>, <code>StopTask</code> và <code>CollectStats</code> phác ra lần lượt việc điều phối start/stop theo state, bắt đầu, dừng và thu metrics định kỳ. Nhưng Listing 2.7 chỉ in lời nhắc; nó chưa gọi runtime, cập nhật map hay thu số liệu. Node mô tả một máy trong cluster: tên, địa chỉ, số core, bộ nhớ/đĩa tổng, lượng đã cấp, vai trò và số task. Trong mô hình Cube, manager host cũng có thể được biểu diễn thành Node; Node là tài nguyên máy, Worker/Manager là vai trò phần mềm.

Tách hai khái niệm giúp trả lời hai câu hỏi khác nhau: “thành phần nào thực thi?” và “máy nào có bao nhiêu năng lực?”. Một máy có thể chạy nhiều process worker trong mô hình học tập của sách; trong môi trường khác, cách đóng gói worker có thể thay đổi. Manager lập lịch theo node/resources, còn worker thao tác với task/container cục bộ.

Listing 2.11 biểu diễn <code>Node</code> bằng các trường sau:

| Trường | Kiểu trong sách | Ý nghĩa |
| --- | --- | --- |
| <code>Name</code> | <code>string</code> | Tên nhận diện node. |
| <code>Ip</code> | <code>string</code> | Địa chỉ manager dùng để gửi task tới node. |
| <code>Cores</code> | <code>int</code> | Số core của máy; listing chưa có trường số core đã cấp. |
| <code>Memory</code> / <code>Disk</code> | <code>int</code> | Dung lượng tối đa task có thể dùng trên máy. |
| <code>MemoryAllocated</code> / <code>DiskAllocated</code> | <code>int</code> | Lượng bộ nhớ/đĩa đã được phân cho task. |
| <code>Role</code> | <code>string</code> | Vai trò node, ví dụ <code>worker</code>. |
| <code>TaskCount</code> | <code>int</code> | Số task đang gắn với node. |

Các trường này giúp Manager có dữ liệu để xét sức chứa; riêng chúng chưa giải thích cách đo mức dùng thực tế, cập nhật nguyên tử phần tài nguyên đã cấp hay ngăn hai quyết định lập lịch cùng dùng một capacity.

Worker biết task nó đang quản lý nhưng không nhất thiết biết toàn cluster. Manager có góc nhìn rộng hơn: danh sách worker, số liệu tài nguyên và task được giao. Cách chia phạm vi đó giải thích vì sao worker có thể tiếp tục chạy task hiện tại khi manager gặp sự cố, dù cluster lúc ấy không nhận được yêu cầu mới.

## 11. Manager lưu kế hoạch và bằng chứng quan sát

Manager cần lưu task để trả lời truy vấn, chọn worker và điều phối việc bắt đầu/dừng. Worker cũng giữ dữ liệu về task trên máy mình để thực thi và báo trạng thái. Trong mô hình của sách, hai phía có datastore riêng; phần triển khai chọn BoltDB, một key/value store nhúng, để không phải vận hành database server hay gửi mỗi lần đọc/ghi qua mạng. Ở phần skeleton, tác giả còn dùng map/queue trong bộ nhớ để phác cấu trúc trước khi đưa hành vi vào. Các trường của Listing 2.8 cho thấy góc nhìn toàn cluster của manager:

| Trường | Kiểu trong sách | Vai trò |
| --- | --- | --- |
| <code>Pending</code> | <code>queue.Queue</code> | Hàng đợi task mới chờ xử lý theo FIFO. |
| <code>TaskDb</code> | <code>map[string][]*task.Task</code> | Map trong bộ nhớ chứa các task. Listing dùng slice làm giá trị; skeleton chưa định nghĩa chính sách khóa hay lưu bền. |
| <code>EventDb</code> | <code>map[string][]*task.TaskEvent</code> | Map trong bộ nhớ chứa các event task, cũng với slice làm giá trị. |
| <code>Workers</code> | <code>[]string</code> | Danh sách tên worker trong cluster. |
| <code>WorkerTaskMap</code> | <code>map[string][]uuid.UUID</code> | Ánh xạ từ worker tới các UUID task được giao cho worker đó. |
| <code>TaskWorkerMap</code> | <code>map[uuid.UUID]string</code> | Ánh xạ ngược từ UUID task tới tên worker. |

Tên <code>TaskDb</code>/<code>EventDb</code> ở đây không có nghĩa dữ liệu đã nằm trên đĩa: đó là map Go trong bộ nhớ. Chúng cũng không tự định nghĩa tính nhất quán với map cục bộ của worker. Khi task được giao, manager cần phối hợp cập nhật hai ánh xạ; lỗi giữa chừng có thể khiến một phía ghi nhận assignment còn phía kia chưa biết.

Manager có thể giữ hàng chờ task đang chờ, task/event đã biết, danh sách worker, danh sách task theo worker và ánh xạ từ task về worker; các method skeleton <code>SelectWorker</code>, <code>UpdateTasks</code>, <code>SendWork</code> chỉ ra những trách nhiệm này. <code>SelectWorker</code> xét yêu cầu task với tài nguyên của worker; <code>UpdateTasks</code> về sau sẽ gọi <code>CollectStats</code>; <code>SendWork</code> gửi việc cho worker. Worker giữ queue và bản ghi của các task cục bộ. Hai bản ghi không tự đồng bộ chỉ vì cùng chứa task ID. Manager có thể lưu “đã gán cho worker B” trong khi worker chưa nhận lệnh. Worker có thể đã tạo container nhưng phản hồi bị mất trên mạng. Vì vậy, mỗi cập nhật nên có timestamp, phiên bản/attempt hoặc correlation ID đủ để so sánh; worker phải có cách tra cứu trạng thái runtime thay vì chỉ nhắc lại cache cũ.

Bản skeleton còn để các method manager/worker in lời nhắc thay vì thực hiện nghiệp vụ. Trong Listings 2.12–2.15, chương trình mẫu cài các package queue, UUID và Docker network, khởi tạo Task, TaskEvent, Worker, Manager và Node, in chúng ra rồi gọi từng method. Output cho thấy các struct có thể được nối trong một chương trình và các method placeholder được gọi; state vẫn là giá trị mặc định, map rỗng, TaskCount bằng 0, còn các method chỉ in thông báo. Đây là smoke test cho wiring, không kiểm chứng chuyển state, scheduler, Docker, persistence hay đồng bộ.

Có một sai khác cần giữ nguyên khi đọc lời khẳng định “compile and run”: Listing 2.8 khai báo <code>TaskDb</code> là <code>map[string][]*task.Task</code> và <code>EventDb</code> là <code>map[string][]*task.TaskEvent</code>, nhưng Listing 2.14 khởi tạo <code>map[string][]task.Task</code> và <code>map[string][]task.TaskEvent</code> — slice chứa giá trị thay vì con trỏ. Đây là các kiểu khác nhau trong Go, nên hai giá trị map trong Listing 2.14 không gán được cho các field như Listing 2.8 đã khai báo. Vì vậy, chương trình như được in trong PDF sẽ không compile nếu các khai báo này đúng nguyên văn. Có thể PDF và source code đi kèm khác phiên bản hoặc listing bị sai; cần kiểm tra mã nguồn trước khi tin rằng output in ở Listing 2.15 tái tạo được. Bài này không chạy ví dụ.

## 12. Theo task report-api-42 qua một lần chạy

Giả sử task cần một core CPU và 2 GiB RAM, dùng image <code>registry.example/report-api@sha256:abc…</code>. Worker A còn 0,5 core và 1 GiB; Worker B còn 2 core và 3 GiB; Worker C còn 2 core nhưng chỉ 1 GiB. Ta muốn task chạy liên tục và restart sau lỗi.

| Mốc | Desired | Observed | Điều xảy ra và bằng chứng |
| --- | --- | --- | --- |
| Người dùng gửi yêu cầu | <code>Running</code> | <code>Pending</code> | Manager kiểm tra input, tạo ID <code>report-api-42</code>, ghi yêu cầu; API có thể trả task ID và đường xem tiến độ. |
| Scheduler lọc ứng viên | <code>Running</code> | <code>Pending</code> | A thiếu CPU/RAM, C thiếu RAM; B là worker khả thi. |
| Manager cấp worker B | <code>Running</code> | <code>Scheduled</code> | Manager ghi assignment/reservation rồi gửi lệnh kèm task ID và attempt. |
| Worker gọi Docker | <code>Running</code> | <code>Starting</code> hoặc <code>Scheduled</code> | Runtime tạo container ID; thao tác create thành công chưa chứng minh tiến trình đã chạy. |
| Worker xác nhận runtime | <code>Running</code> | <code>Running</code> | Worker inspect hoặc nhận kết quả runtime đủ để ghi nhận container đang chạy tại thời điểm đó. |
| Process thoát với mã 1 | <code>Running</code> | <code>Failed</code> cho attempt hiện tại | Worker ghi exit/error. Restart policy cho phép attempt mới; task logic vẫn được mong muốn chạy. |
| Attempt mới được xác nhận | <code>Running</code> | <code>Running</code> | Worker ghi attempt tiếp theo và container ID mới. |

Nếu manager gửi <code>202 Accepted</code> ở hàng đầu, phản hồi ấy chỉ mô tả yêu cầu được nhận để xử lý. Nếu worker trả “đã nhận task” ở hàng thứ ba, điều đó cũng chưa chứng minh runtime chạy. Mỗi hàng cần nguồn quan sát tương ứng.

## 13. Retry là lần thử mới trong cùng yêu cầu logic

Chính sách retry trả lời “khi lần chạy này lỗi thì hệ thống thử lại khi nào, bao nhiêu lần và với điều kiện nào?”. Nó không xóa lỗi ban đầu. Hãy lưu mã/loại lỗi, attempt, thời điểm, container ID và kết quả từng lần để người vận hành biết task đã khởi động lại bao nhiêu lần.

Ta cũng phải phân biệt chính sách của orchestrator với restart policy của Docker. Nếu cả manager/worker lẫn Docker daemon đều tự retry, hai bộ điều khiển có thể khởi động lại theo cách nhóm không dự tính. Hãy quyết định ai là nguồn thẩm quyền cho việc retry, hoặc mô tả rành mạch cách hai cơ chế phối hợp. Xem [tài liệu Docker về restart policy](https://docs.docker.com/engine/containers/start-containers-automatically/).

Hai policy này có phạm vi khác nhau: Docker điều khiển restart của container trên daemon; orchestrator còn có thể quyết định phân bổ lại task sau khi worker mất. Tài liệu Docker khuyên không ghép restart policy với một process manager khác vì có thể tạo hai cơ chế khởi động lại cạnh tranh. Chọn một nơi chịu trách nhiệm cho từng loại lỗi và ghi rõ hành vi khi worker, daemon hoặc manager khởi động lại.

Khi retry bị hết giới hạn, observed có thể là <code>Failed</code> trong khi desired vẫn là <code>Running</code>. Service cần quyết định có tiếp tục thử, xin người vận hành can thiệp hay đánh dấu task terminal. Không nên tự xóa desired chỉ vì một attempt lỗi.

## 14. Stop request chưa phải xác nhận dừng

Người dùng gửi stop cho <code>report-api-42</code>. Manager ghi desired là <code>Stopped</code> và gửi lệnh đến worker B. Worker yêu cầu Docker dừng container; runtime có thể gửi tín hiệu kết thúc, chờ một khoảng thời gian rồi mới buộc dừng. Trong khoảng đó, task có thể vẫn đang chạy.

Sách gộp “hoàn tất thành công” và “người dùng dừng” vào <code>Completed</code>. Một sản phẩm thường cần phân biệt <code>Succeeded</code> với <code>Stopped</code>/<code>Cancelled</code>, vì người dùng muốn dừng khác với chương trình tự hoàn tất. Dù chọn tên nào, chỉ cập nhật trạng thái cuối khi worker xác nhận. Nếu request đến worker timeout, kết quả là chưa biết; hãy inspect/truy vấn lại trước khi báo “đã dừng”.

Thao tác dừng cũng nên idempotent: gửi lại cùng yêu cầu không nên tạo một task khác hay làm trạng thái nhảy lùi. API cần định danh task ổn định và policy rõ cho lệnh lặp.

## 15. Manager khởi động lại: dữ liệu đã lưu chưa chứng minh runtime còn chạy

Trong mô hình Cube của sách, có một manager nhưng có thể chạy nhiều worker. Nếu manager dừng, worker vẫn tiếp tục các task đã được giao; cluster tạm thời không nhận task mới. Worker có phạm vi hẹp, còn manager giữ trạng thái toàn cluster. Nhiều manager sẽ kéo theo các câu hỏi chưa giải trong scope: ai là leader, state được nhân bản thế nào và cách giải quyết khi các bản khác nhau.

Khi manager khởi động lại, một dòng lưu <code>Running</code> là trạng thái lần cuối manager biết, không phải phép đo mới. Manager cần hỏi worker hoặc Docker về container ID đã lưu, rồi so desired state với trạng thái runtime mới. Nếu worker không trả lời, trạng thái nên là chưa xác định/không cập nhật, không phải “đã dừng” hay “vẫn chạy” theo suy đoán.

Đó là lý do câu hỏi “state đã lưu có chứng minh container đang chạy không?” có câu trả lời là **không**. Nó chứng minh manager từng lưu nhận định ấy. Muốn khẳng định hiện tại, phải có quan sát mới từ nguồn có thẩm quyền và ghi lại thời điểm của nó.

## 16. Cube là mô hình học tập, không phải cam kết production

Sách chọn phạm vi nhỏ để người đọc học bằng cách tự xây một orchestrator tập trung vào phần lõi, thay vì lần theo hàng triệu dòng mã của Kubernetes, Mesos hay Nomad. Tại thời điểm viết sách, tác giả ước tính Kubernetes có hơn 2 triệu dòng mã, còn Mesos và Nomad có hơn 700.000 dòng; đây là con số theo phiên bản lúc ấy, không phải số đo repository hiện tại. Mục tiêu là một hệ thống dưới 3.000 dòng có thể khởi chạy, dừng và tương tác với task; tác giả gọi nó là hoạt động được nhưng không sẵn sàng cho production, và không định thay thế các hệ thống kia. Trong mô hình đó, task chạy bằng Docker, có một manager và có thể có nhiều worker. Sách chủ động không triển khai phân tán/consensus cho manager, service discovery, high availability, load balancing hay bảo mật đầy đủ. Đây là giới hạn của bài tập để người đọc học các thành phần cốt lõi, không phải khuyến nghị bỏ qua chúng khi đưa hệ thống thật lên production. Sách cũng nhắc rằng lựa chọn thiết kế và cách triển khai sẽ ảnh hưởng tới việc hệ thống có thể đáp ứng yêu cầu HA và khả năng mở rộng hay không. Tên Cube lấy cảm hứng từ con tàu hình khối của Borg trong <em>Star Trek: The Next Generation</em>; đây là giai thoại đặt tên, không phải thành phần kỹ thuật.

### Độc giả và lộ trình của sách

Sách hướng tới người làm DevOps, SRE, vận hành hệ thống và kỹ sư phần mềm thường triển khai hoặc quản lý ứng dụng. Mục tiêu là giúp người đọc nhìn vào bên trong một orchestrator để hiểu các thành phần chịu trách nhiệm gì và có cơ sở chẩn đoán khi workload không chạy như dự kiến, thay vì xem nó như một “hộp đen”.

Lộ trình đi từ mô hình trong đầu đến một chương trình có thể chạy: phần đầu dựng mental model, skeleton và task; phần tiếp theo xây worker, worker API và metrics; phần thứ ba thêm manager, API và xử lý phục hồi; phần thứ tư hoàn thiện scheduler rồi tái cấu trúc storage; phần cuối xây CLI. Sách triển khai lộ trình đó qua 13 chương. Đây là thứ tự học của cuốn sách, không phải danh sách mọi thành phần cần có trong một orchestrator production.

Availability là khoảng thời gian hệ thống sẵn sàng phục vụ nhóm người dùng dự kiến. Sách nêu ba cách tăng high availability (HA): bỏ điểm lỗi đơn bằng dự phòng, tự động phát hiện và phục hồi sau lỗi, và cô lập lỗi để một sự cố không kéo sập toàn hệ thống. Nếu một API có nhiều instance, orchestrator có thể phát hiện một instance hỏng và thử khôi phục nó; các instance còn lại vẫn có thể phục vụ, dù sách lưu ý vẫn có ngoại lệ. Có nhiều bản chạy trên nhiều worker giúp phân tán workload qua nhiều máy, nhưng chỉ có số lượng replica không tự bảo đảm HA nếu các thành phần dùng chung vẫn là điểm lỗi.

HA của ứng dụng và HA của chính orchestrator là hai câu hỏi riêng. Sách nói production orchestrator thường có nhiều worker node; nó lấy Borg với hàng chục nghìn worker làm ví dụ về quy mô. Cube cho phép chạy nhiều worker theo cách đơn giản, nhưng chỉ có một manager. Đây là khác biệt về phạm vi trách nhiệm: worker theo dõi task được giao trên máy mình; nếu worker 2 hỏng, worker 1 không tự biết worker 2 tồn tại. Manager giữ góc nhìn toàn cluster, gồm danh sách worker, sức chứa và lượng tài nguyên đang dùng, cùng trạng thái task do người dùng gửi.

Vì vậy, khi manager của Cube dừng, worker vẫn tiếp tục các task đã nhận nhưng cluster không thể nhận task mới hay lập lịch thêm cho tới khi manager hoạt động lại. Nhiều manager buộc ta trả lời ba câu hỏi: ai điều phối (một leader hay mọi manager), thay đổi trạng thái được sao chép ra sao, và làm gì khi dữ liệu lệch nhau. Đây là bài toán consensus trong hệ phân tán. Sách để nó ngoài bài tập vì cần hiểu orchestrator cơ bản không đòi hỏi phải triển khai consensus; điều đó không có nghĩa production có thể bỏ qua nó.

Load balancing phân phối request nhằm giúp ứng dụng sẵn sàng, tin cậy và phản hồi tốt hơn. Sách nêu NGINX, HAProxy và các loại load balancer của AWS làm ví dụ, gồm Classic Load Balancer, Network Load Balancer và Application Load Balancer. Đây là các ví dụ sách liệt kê, không phải khuyến nghị sản phẩm hiện tại. Một luồng có thể có hai tầng: load balancer hướng ra Internet chọn node nhận request; sau đó, trong ví dụ của sách, load balancer trên node đó kết hợp với service discovery để tìm task có thể xử lý request. Đây là mô hình minh họa, không phải topology bắt buộc cho mọi hệ thống.

Chính sách chọn node có thể đơn giản như round robin: load balancer giữ danh sách node và một con trỏ, rồi chuyển con trỏ tới node kế tiếp sau mỗi request. Hoặc nó có thể chọn theo điều kiện như tài nguyên còn trống hay số kết nối hiện tại. Vì các tầng và chính sách có thể phối hợp theo nhiều cách, load balancing nhanh chóng trở nên phức tạp. Nó là công cụ quan trọng để xây hệ production có độ sẵn sàng cao, nhưng không phải thành phần nền tảng bắt buộc của một orchestrator. Scheduler quyết định task chạy ở worker nào; load balancer quyết định request đi tới đâu.

Sách không cài đặt bảo mật đầy đủ mà để lại các câu hỏi phải trả lời trước khi chạy production: ai được xác thực để gửi lệnh tới manager, họ được phép làm gì, worker xác minh manager ra sao, lưu lượng manager–worker có cần mã hóa không, và hệ thống ghi audit ai đã thực hiện hành động nào. Một API có login chưa tự giải quyết quyền hạn, xác thực hai đầu hay kiểm toán.

Lời tựa diễn đạt chức năng cốt lõi bằng một luồng ngắn: nhận yêu cầu chạy ứng dụng, chọn máy trong nhóm node, rồi yêu cầu máy đó khởi chạy ứng dụng và theo dõi vòng đời. Service discovery, DNS, consensus và load balancing vẫn quan trọng trong hệ thống thật, nhưng sách xem chúng là các mối quan tâm hỗ trợ chứ không phải phần cần đưa vào mô hình học tối giản này.

Chủ đề service discovery được mở rộng trong bài [phân giải tên nội bộ và service discovery](/vi/notes/network/local-name-resolution-and-service-discovery/). Bài [xác thực, phân quyền và ranh giới tenant trong API Go](/vi/notes/go/api-authentication-authorization-and-tenants/) giúp đọc thêm về một phần ranh giới bảo mật; nó không thay cho threat model đầy đủ của orchestrator. Bài này chỉ nêu các phần ngoài phạm vi của Cube, không biến chúng thành cơ chế đã được triển khai.

### Công cụ được chọn để giữ bài tập nhỏ

Sách giới hạn số thư viện để người đọc tập trung vào cách orchestrator hoạt động. Mỗi công cụ đảm nhận một phần cụ thể; danh sách này mô tả implementation của sách, không phải bộ công nghệ bắt buộc cho mọi dự án.

| Công cụ | Vai trò trong bài tập | Vì sao sách chọn nó |
| --- | --- | --- |
| Go | Viết manager, worker và các thành phần còn lại. | Kubernetes và Nomad cũng được viết bằng Go; sách xem Go là tương đối gọn và dễ học. Tác giả nói các đoạn mã trong sách có thể biên dịch và chạy, đồng thời không yêu cầu IDE cụ thể. |
| chi | Định tuyến các HTTP request tới handler. | Đây là router gọn; handler vẫn là Go thông thường, không cần một web framework lớn. |
| Docker SDK | Để worker yêu cầu Docker chạy container. | Bản học tập chỉ hỗ trợ Docker container dù một orchestrator tổng quát có thể chạy executable hay Java JAR. Giới hạn này giúp bài tập đi tới mục tiêu nhanh hơn. |
| BoltDB | Lưu dữ liệu dạng key/value cho manager và worker. | Đây là cơ sở dữ liệu nhúng, nên mỗi tiến trình không cần khởi chạy database server hay gọi qua mạng để đọc/ghi dữ liệu cục bộ. Sách chọn nó vì truy cập đơn giản và nhanh trong mô hình nhỏ. |
| goprocinfo | Thu thập số liệu của worker. | Thư viện che bớt chi tiết đọc thông tin hệ thống từ filesystem <code>/proc</code> của Linux. |
| Linux | Môi trường biên dịch và chạy chương trình. | Có thể soạn mã trên hệ điều hành khác, nhưng chương trình trong sách cần chạy trên Linux. Một laptop, desktop hoặc Raspberry Pi có đủ bộ nhớ và đĩa để giữ mã và biên dịch là có thể bắt đầu. |

Sách giả định người đọc đã từng viết phần mềm không quá nhỏ bằng một ngôn ngữ như C/C++, Java, Rust, Python hoặc Ruby; nếu đã có nền tảng đó thì có thể theo kịp Go trong bài tập. Người muốn học Go sâu hơn được gợi ý *The Go Programming Language* hoặc *Get Programming with Go*. Đây là tài liệu tham khảo, không phải điều kiện tiên quyết ngoài việc làm quen với các listing.

Phần cài đặt trong sách dùng Go Modules, nói Go 1.14 trở lên và cho biết mã đã được thử với Go 1.20, 1.19 và 1.16. Đây là yêu cầu của phiên bản sách; đừng xem những con số đó như khuyến nghị phiên bản hiện tại. Docker API cũng có phiên bản, nên SDK client phải tương thích với daemon. Tài liệu Docker mô tả API negotiation và các thao tác riêng như create, start, inspect, stop. Khi chạy mã, hãy kiểm tra phiên bản runtime đang dùng thay vì chép mù một lệnh hay field từ ví dụ cũ.

Về Go, tác giả chỉ dùng kiến thức cơ bản và goroutine; sách không dựa vào channel hay generics. Đây là lựa chọn để giữ phần giải thích tập trung vào orchestrator và giảm lượng khái niệm phải học cùng lúc. Nó mô tả phạm vi giảng dạy của cuốn sách, không có nghĩa channel hay generics không cần thiết trong chương trình Go nói chung.

### Đọc code trong sách

Các listing được đặt trong khối chữ đơn cách. Để vừa trang, dòng dài có thể được dàn lại và thụt lề có thể thay đổi; dòng được sửa thường được in đậm, còn ký hiệu <code>➥</code> đôi khi báo rằng một dòng tiếp tục ở dòng kế. Tác giả cũng có thể lược comment khi phần đó đã được giải thích trong văn bản và thêm chú thích để dẫn mắt người đọc. Vì vậy, listing in trên trang được tối ưu cho việc học và đọc, không phải lúc nào cũng là bản chép nguyên văn để chạy. Một số ví dụ có thể chạy trong [LiveBook](https://livebook.manning.com/book/build-an-orchestrator-in-go-from-scratch); khi cần kiểm tra mã đầy đủ, hãy đối chiếu [repository source code của sách](https://github.com/buildorchestratoringo/code).

### Chạy nhiều worker mà không cần nhiều máy

Một worker trên một máy đủ để chạy chương trình, nhưng scheduler khi ấy chỉ có một nơi để giao task. Để nhìn thấy việc chọn worker, sách gợi ý mở nhiều terminal và chạy một worker trong mỗi terminal; tmux làm tương tự và cho phép detach khỏi phiên mà các tiến trình vẫn chạy. Hình 1.10 cho thấy ba Raspberry Pi chạy worker. Tác giả kể rằng khi chuẩn bị sách, mình dùng tám Raspberry Pi làm worker và laptop làm manager.

Các tiến trình worker chạy trên cùng máy hữu ích để học luồng phân công, nhưng không tạo thành nhiều miền lỗi độc lập. Nếu host mất điện hoặc kernel gặp sự cố, các worker cùng host đều bị ảnh hưởng. Muốn học hành vi giữa các máy, cần thêm node thật hoặc môi trường máy ảo/container riêng; việc mở nhiều terminal chỉ minh họa scheduler, không chứng minh khả năng chịu lỗi của một cluster.

### Hai chủ đề được để ngoài phạm vi

Sách định nghĩa tính toán phân tán là cách tổ chức trong đó các thành phần chạy trên nhiều máy, liên lạc qua mạng và phải phối hợp hành động lẫn trạng thái. Cách tổ chức này giúp mở rộng workload vượt khả năng của một máy và có thể tăng khả năng tiếp tục phục vụ khi một thành phần lỗi. Orchestrator nhiều node vì thế thuộc thế giới hệ phân tán. Tuy nhiên, Cube không dạy lý thuyết phân tán; sách giới thiệu *Designing Data-Intensive Applications* và *Designing Distributed Systems* cho phần học sâu hơn.

Service discovery giải quyết câu hỏi xuất hiện sau khi scheduler đã chọn nơi chạy task: client hoặc service khác làm sao biết cần gọi tới địa chỉ nào? Nếu có ba worker, task có thể được đặt ở bất kỳ worker nào, nên người gọi không thể mặc định biết trước vị trí. Một hệ thống discovery như Consul cung cấp cách tra cứu nơi có thể kết nối tới service. Sách xem phần này là cần thiết trong hệ orchestrator lớn, nhưng không cần cho bài tập Cube. Nó bổ sung cho scheduler: scheduler chọn nơi chạy workload, còn discovery giúp tìm cách tiếp cận service sau khi workload đã được đặt.

Phần này giải thích vì sao hai chủ đề quan trọng và vì sao sách chưa triển khai chúng; nó không thiết kế một giao thức discovery hay một hệ phân tán hoàn chỉnh. Bài [phân giải tên nội bộ và service discovery](/vi/notes/network/local-name-resolution-and-service-discovery/) đi sâu hơn vào việc tìm địa chỉ dịch vụ.

Để đọc sâu hơn về service discovery, sách gợi ý *Service Discovery in a Microservices Architecture*, *Service Discovery in Nomad* và *Service Discovery in Kubernetes*. Đây là các hướng đọc tiếp, không phải thư viện Cube sử dụng.

“Container đang Running” cũng chưa chắc ứng dụng đã sẵn sàng nhận traffic. Runtime state và ứng dụng health/readiness là hai tín hiệu khác nhau. Nếu cần điều phối traffic hoặc kiểm tra endpoint, phải mô hình hóa thêm health contract; trạng thái tiến trình không thay thế kiểm tra đó.

## 17. Tự kiểm tra

Manager lưu task là <code>Running</code>. Worker B mất kết nối, nhưng manager chưa nhận event dừng. Người dùng gọi API và hỏi “container có đang chạy không?”. Câu trả lời nào có căn cứ?

**Ta chưa biết trạng thái hiện tại.** Manager chỉ biết lần quan sát gần nhất là <code>Running</code>; worker mất kết nối nên chưa có bằng chứng mới. API nên trả trạng thái quan sát kèm timestamp hoặc đánh dấu chưa xác định, rồi thử kiểm tra lại theo policy. Không nên biến bản ghi cũ thành khẳng định hiện tại. Nếu lúc đó manager còn nhận stop request, desired có thể đã là <code>Stopped</code> trong khi trạng thái runtime vẫn chưa được xác nhận.

## 18. Nguồn và phạm vi

- *Build an Orchestrator in Go*, lời tựa PDF pp.17–19: chức năng cốt lõi và lý do giữ service discovery/DNS/consensus/load balancing ngoài mô hình tối giản.
- *Build an Orchestrator in Go*, About this book và About the code PDF pp.21–24: nhóm độc giả, mục tiêu giúp người đọc hiểu bên trong và chẩn đoán hệ thống, roadmap năm phần/13 chương, lựa chọn chỉ dùng Go cơ bản cùng goroutine, và quy ước dàn listing. Dòng dài có thể được dàn lại, đoạn sửa được in đậm, ký hiệu nối dòng có thể xuất hiện, và comment có thể được lược nếu đã giải thích trong văn bản. Một số ví dụ có thể chạy trong [LiveBook](https://livebook.manning.com/book/build-an-orchestrator-in-go-from-scratch); để kiểm tra mã đầy đủ, đối chiếu [source code của sách](https://github.com/buildorchestratoringo/code).
- *Build an Orchestrator in Go*, Part 1 Introduction p.27: chuyển từ mental model đến skeleton trước khi xây mô hình Task chi tiết.
- *Build an Orchestrator in Go*, Chương 1, PDF pp.28–35: mục tiêu chương, lý do học bằng cách tự xây, giới hạn dưới 3.000 dòng, Figure 1.1 về fleet vật lý không đồng nhất và Figure 1.2 về ứng dụng trên VM; Figure 1.3 tiếp nối ở khối đọc kế tiếp.
- *Build an Orchestrator in Go*, Chương 1, PDF pp.36–43: định nghĩa orchestrator; Figure 1.3 về các lớp ứng dụng/container engine/host OS/máy vật lý; Table 1.1 về fleet chuẩn hóa; Figure 1.4 về manager, scheduler, storage, worker và task; các vai trò task/job/cluster, ba pha scheduler, manager/worker/node và giới hạn của mô hình Cube. P44 bắt đầu phần CLI và thuộc khối đọc kế tiếp.
- *Build an Orchestrator in Go*, Chương 1, PDF pp.44–51: năm thao tác CLI; Figure 1.5 về Borg, 1.6 về Mesos, 1.7 về Kubernetes, 1.8 về Nomad và 1.9 về Cube; khác biệt vai trò, client path, scheduler, storage và mức độ resilience của từng sơ đồ. Figure 1.9 là trang ảnh-only p50, caption ở p51; phần diễn giải tiếp tục tại p52 trước mục công cụ, nên p52 được kiểm tra như boundary.
- *Build an Orchestrator in Go*, Chương 1, PDF pp.28–66: task/job và vai trò các thành phần, lịch sử triển khai, scheduler, Cube mental model, lựa chọn phạm vi và những chủ đề production bị loại trừ.
- *Build an Orchestrator in Go*, Chương 1, PDF pp.52–59: các lựa chọn Go/chi/Docker SDK/BoltDB/goprocinfo/Linux và lý do chọn chúng; nền tảng Go dự kiến cùng sách học Go được gợi ý; Go Modules và các phiên bản Go theo edition; cách chạy nhiều worker trên một host; Figure 1.10 (p57, caption p58) về ba Raspberry Pi chạy worker; định nghĩa distributed computing/service discovery và các hướng đọc thêm. P60 bắt đầu phần high availability thuộc khối đọc kế tiếp.
- *Build an Orchestrator in Go*, Chương 1, PDF pp.60–66: định nghĩa availability/HA, dự phòng worker và giới hạn manager đơn, câu hỏi consensus, luồng load balancing nhiều tầng cùng round robin, các câu hỏi bảo mật còn bỏ ngỏ, và phần tóm tắt chương.
- Sách gợi ý đọc thêm theo từng chủ đề ở Chương 1: *Designing Data-Intensive Applications* và *Designing Distributed Systems* (hệ phân tán); *An Introduction to High Availability Computing: Concepts and Theory* và *Learn Amazon Web Services in a Month of Lunches* (HA); “Consensus: Reaching Agreement”, *Paxos Made Simple* và *The Raft Consensus Algorithm* (consensus); “Quick Introduction to Load Balancing and Load Balancers” cùng “Types of Load Balancing Algorithms” (load balancing); *API Security in Action*, *Security by Design* và *Web Application Security* (bảo mật). Đây là tài liệu tham khảo sách đề xuất, không phải phần Cube cài đặt.
- *Build an Orchestrator in Go*, Chương 2, PDF pp.67–89: skeleton của task, worker, manager, scheduler và node; năm state; <code>TaskEvent</code>; mục đích của skeleton.
- *Build an Orchestrator in Go*, Chương 2, PDF pp.67–74: lý do dựng skeleton sau mental model, cây thư mục ban đầu của Cube, Figure 2.1/2.2, năm state, quá trình mở rộng <code>Task</code> qua Listing 2.1–2.4, UUID và ý nghĩa các trường resource/runtime.
- *Build an Orchestrator in Go*, Chương 2, PDF pp.75–89: <code>TaskEvent</code>, worker/manager/node fields và kiểu dữ liệu, map/queue trong bộ nhớ, method skeleton, ba pha scheduler, round-robin, Go interface và chương trình smoke test. Note ghi rõ Listing 2.8 dùng slice con trỏ trong khi Listing 2.14 khởi tạo slice giá trị; theo kiểu Go in trong PDF, chúng không tương thích. P90 mở Chương 3 và là ranh giới.
- [RFC 4122](https://www.rfc-editor.org/rfc/rfc4122) — đặc tả UUID được sách dẫn làm tài liệu đọc thêm; collision rất hiếm trong thực tế nhưng không bất khả thi.
- [Linux network namespaces](https://man7.org/linux/man-pages/man7/network_namespaces.7.html) — tài nguyên mạng bị cô lập, gồm socket và số cổng.
- [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/) — ánh xạ cổng container ra địa chỉ/cổng host và phạm vi bind mặc định.
- [Docker Engine API](https://docs.docker.com/reference/api/engine/) — thao tác với Docker daemon, API version và tương thích client/daemon.
- [Docker: Running containers](https://docs.docker.com/engine/containers/run/) — container, image, runtime constraint, identity và health check.
- [Docker: Restart policies](https://docs.docker.com/engine/containers/start-containers-automatically/) — hành vi tự khởi động lại container.
- [Moby Go client](https://pkg.go.dev/github.com/moby/moby/client) — client hiện tại cho Docker Engine API; ví dụ sách dùng package đời cũ.
- [RFC 9110, mục 15.3.3](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.3) — ngữ nghĩa của <code>202 Accepted</code>.
- [Go net/http](https://pkg.go.dev/net/http#Handler) — handler trả về sau khi ghi response; không dùng <code>ResponseWriter</code> sau khi handler kết thúc.
- [Effective Go: Interfaces](https://go.dev/doc/effective_go#interfaces) — interface mô tả hành vi mà một kiểu có thể cung cấp.
- [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces) — thường để interface ở package dùng nó và chỉ khai báo khi có nhu cầu thật.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) — nguyên tắc clarity/simplicity dùng làm hướng dẫn biên tập, không phải ngữ nghĩa của ngôn ngữ.


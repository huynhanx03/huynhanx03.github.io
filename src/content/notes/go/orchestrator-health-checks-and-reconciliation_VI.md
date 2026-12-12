---
title: "Health check, phát hiện lỗi và đối soát task"
category: "Go"
tags: ["golang", "orchestrator", "health-check", "reconciliation", "reliability"]
description: "Phân biệt trạng thái container, sức khỏe ứng dụng và khả năng liên lạc với worker; theo dõi cách manager kiểm tra, thử phục hồi và xử lý kết quả chưa chắc chắn."
updated: 2026-11-27
translationKey: "go/orchestrator-health-checks-and-reconciliation"
---

Ở bài [Manager và điều phối task](/vi/notes/go/orchestrator-manager-and-dispatch/), manager nhận yêu cầu, chọn worker rồi hỏi lại worker để biết task đang ở đâu. Bài này tiếp tục đúng lúc cách hỏi lại đó gặp sự cố: task đã chạy một thời gian, nhưng API của task bắt đầu trả lỗi hoặc manager không còn nhận được phản hồi từ worker.

Ta sẽ dùng một dịch vụ echo nhỏ làm ví dụ. Dịch vụ nhận JSON rồi trả lại chính nội dung đó. Khi mọi thứ hoạt động, người dùng thấy phản hồi. Khi task dừng, worker mất kết nối hoặc database mà dịch vụ phụ thuộc bị gián đoạn, các tín hiệu quan sát có thể trông giống nhau dù nguyên nhân khác nhau. Vì vậy, trước khi restart, ta cần biết mình đang kiểm tra điều gì và điều gì vẫn chưa biết.

## 1. Một task “đang chạy” chưa chắc đang phục vụ được

Manager có thể ghi task ở trạng thái <code>Running</code> sau khi worker báo đã tạo container. Điều đó cho biết worker đã quan sát một mốc của runtime; nó chưa chứng minh ứng dụng bên trong đã sẵn sàng nhận request. Container có thể còn chạy trong khi ứng dụng bị deadlock, không mở được cổng, hoặc trả lỗi cho mọi request.

Ngược lại, manager không nhận được phản hồi từ worker cũng chưa chứng minh container đã dừng. Worker API có thể hỏng trong khi Docker và container vẫn tiếp tục chạy. Một timeout là quan sát về lời gọi mạng của manager, không phải kết quả kiểm tra trực tiếp mọi tiến trình trên worker.

Đây là lý do chương 9 tách việc worker kiểm tra container khỏi việc manager gọi endpoint sức khỏe của ứng dụng. Hai phép kiểm tra nhìn vào hai tầng khác nhau.

## 2. Sự cố có thể bắt đầu ở nhiều tầng

Chương 9 đổi ví dụ từ máy chủ trang tĩnh sang API echo, rồi liệt kê các nơi có thể hỏng. Bảng sau gom chúng theo tác động mà manager hoặc người dùng có thể quan sát:

| Tầng | Ví dụ | Điều có thể hỏng | Điều chưa thể kết luận ngay |
| --- | --- | --- | --- |
| Ứng dụng | Lỗi khi khởi động hoặc bug sau một request | API trả lỗi hoặc process thoát | Orchestrator không tự biết nguyên nhân là bug hay dependency |
| Task/runtime | Thiếu dung lượng để tải image, container thoát | Task không được tạo hoặc dừng | Có thể vẫn còn tài nguyên CPU/RAM nhưng hết disk |
| Docker daemon | Daemon lỗi hoặc restart | Container có thể bị dừng theo cấu hình mặc định | Hành vi thay đổi nếu bật live restore hoặc chính sách khác |
| Worker component | Process worker chết | Manager không gửi lệnh mới hoặc lấy được trạng thái | Container hiện có có thể vẫn chạy |
| Máy worker | Máy tắt, reboot hoặc mất mạng | Worker API và có thể cả task đều không truy cập được | Mất kết nối chưa cho biết máy tắt hay đường mạng bị đứt |
| Manager | Manager hoặc máy chạy manager hỏng | Người dùng không gửi lệnh quản trị mới | Worker và task đang chạy có thể vẫn tiếp tục |

Cùng một màn hình “không thấy phản hồi” có thể bắt nguồn từ những nơi khác nhau. Nếu ta gom chúng thành một trạng thái “task chết”, hệ thống dễ restart nhầm hoặc tạo bản chạy thứ hai.

## 3. Ứng dụng không kết nối được dependency lúc khởi động

Hãy thêm database vào dịch vụ echo. Khi process khởi động, nó thử kết nối database nhưng database đang bảo trì. Ứng dụng có thể thoát ngay; cũng có thể giữ process sống, thử kết nối lại và trả <code>503 Service Unavailable</code> cho đến khi sẵn sàng.

Retry có exponential backoff làm khoảng cách giữa các lần thử tăng dần, giúp tránh gửi dồn request vào một dependency đang quá tải. Nhưng retry không sửa được dependency bị cấu hình sai hoặc một database ngừng hoạt động lâu dài. Nếu orchestrator liên tục restart application mà không đổi nguyên nhân bên dưới, nó chỉ tạo thêm log, tải và task mới.

Với lỗi tạm thời, ứng dụng có thể tiếp tục khởi động có kiểm soát rồi tự sẵn sàng khi dependency hồi phục. Với lỗi cấu hình hoặc dữ liệu không hợp lệ, hệ thống cần dừng và báo nguyên nhân để người vận hành sửa. Không phải lỗi khởi động nào cũng nên được xử lý bằng cùng một vòng restart.

## 4. Bug xuất hiện sau khi ứng dụng đã chạy

Một process có thể khởi động thành công rồi mới gặp bug khi request chạm vào nhánh code mới. Endpoint health chỉ cho biết phép kiểm tra hiện tại nhận được kết quả gì; nó không xác định dòng code nào sai và không thể sửa bug.

Restart đôi khi giúp một process bị kẹt tạm thời, nhưng nếu request tiếp theo kích hoạt lại bug, task sẽ hỏng lần nữa. Nếu nhiều replica dùng cùng image và dữ liệu, restart tất cả có thể làm lỗi lan rộng hoặc giảm capacity đúng lúc tải cao.

Vì vậy, recovery cần có giới hạn và thông tin chẩn đoán. Test, rollout nhỏ, log có ngữ cảnh và khả năng quay về phiên bản trước xử lý những loại nguyên nhân mà restart đơn thuần không giải quyết.

## 5. Tài nguyên, Docker daemon và máy worker tạo ra các lỗi khác nhau

Task có thể không khởi động vì worker hết memory, CPU hoặc disk. Disk thường khó dự đoán hơn: image container, log và dữ liệu của các task khác đều chiếm chỗ. Scheduler có thể kiểm tra reservation trước khi đặt task nhưng dung lượng thực tế vẫn đổi sau đó.

Docker daemon cũng là một chủ thể riêng. Theo hành vi mặc định được chương sách mô tả, daemon bị dừng hoặc restart có thể làm container dừng theo. Tài liệu Docker cho biết live restore có thể giữ container chạy khi daemon không khả dụng; riêng nâng cấp daemon chỉ hỗ trợ giữa các bản vá, không phải nâng cấp major, và network hoặc input vẫn có thể gián đoạn. Máy worker reboot lại là sự cố rộng hơn: daemon và task cùng ngừng rồi cần được khôi phục.

Khi hỏi “task đã chết chưa?”, hãy xác định đang nói đến process của ứng dụng, container, Docker daemon hay cả máy. Một từ “running” nếu không kèm tầng và thời điểm quan sát sẽ dễ làm người đọc hiểu quá mức.

## 6. Worker component chết không đồng nghĩa container đã chết

Worker trong hệ thống này gồm ít nhất hai thứ: process Go cung cấp API worker và máy/runtime nơi container chạy. Nếu chỉ process worker bị crash, Docker daemon có thể vẫn giữ các container đang chạy. Người dùng không gọi được worker API; manager không lấy được trạng thái task, không thể gửi task mới hoặc dừng task đang chạy. Tuy vậy, dịch vụ trong container có thể vẫn tiếp tục trả lời request.

Nếu chính máy worker tắt hoặc mất kết nối, tình hình khác. Manager có thể mất cả đường tới API worker lẫn cổng ứng dụng. Tuy vậy, một router hỏng hoặc network partition cũng tạo cùng biểu hiện từ phía manager dù máy vẫn hoạt động.

Do đó nên giữ riêng “worker API liên lạc được không?”, “container được runtime báo trạng thái gì?” và “ứng dụng trả lời health check ra sao?”. Mỗi câu cần một nguồn quan sát khác nhau.

## 7. Manager hỏng thường làm gián đoạn quản trị trước

Manager nhận yêu cầu người dùng và điều phối task. Nếu manager process dừng trong khi worker và runtime vẫn độc lập, task đang chạy có thể tiếp tục phục vụ. Người dùng sẽ không tạo task mới hoặc gửi lệnh dừng cho đến khi manager hoạt động lại.

Ví dụ trong sách chỉ chạy một manager. Dù process manager hay máy chạy manager gặp lỗi, các task và worker độc lập vẫn có thể tiếp tục hoạt động; phần quản trị bị gián đoạn. Có thể cho process manager ở cấp máy khởi chạy lại manager — chẳng hạn bằng systemd hoặc supervisord — rồi phục hồi datastore từ backup nếu cần. Nhưng manager mẫu giữ state trong map RAM, nên restart process làm mất task/event nếu chúng chưa được lưu bền vững.

Chạy nhiều manager giảm điểm lỗi đơn, nhưng lại đòi hỏi các instance thống nhất về task, assignment và quyền gửi lệnh. Chọn leader, đồng bộ state và xử lý chuyển quyền khi leader lỗi đưa ta tới consensus và các giao thức như Raft. Chương 9 chỉ giới thiệu ranh giới này, chưa cài đặt một hệ thống manager replicated.

## 8. Chọn một nơi chịu trách nhiệm restart

Docker có restart policy cho container; orchestrator cũng có thể theo dõi task rồi gửi lệnh tạo lại. Nếu cả runtime lẫn manager cùng restart mà không phối hợp, mỗi bên có thể nhìn thấy một trạng thái khác và tạo ra hai chu kỳ phục hồi.

Điều đó không có nghĩa restart policy của Docker luôn sai. Tài liệu Docker hiện khuyến nghị dùng restart policy cho vòng đời container, và phân biệt nó với <code>--live-restore</code>. Bốn lựa chọn chính có phạm vi khác nhau:

| Policy | Khi container thoát | Điều cần nhớ |
| --- | --- | --- |
| <code>no</code> | Không tự khởi động lại; đây là mặc định | Daemon không tự phục hồi container |
| <code>on-failure[:max-retries]</code> | Khởi động lại khi exit code khác 0; có thể giới hạn số lần | Không khởi động lại chỉ vì daemon restart |
| <code>always</code> | Khởi động lại khi container dừng | Sau khi dừng thủ công, container chờ daemon restart hoặc lệnh start thủ công |
| <code>unless-stopped</code> | Gần giống <code>always</code> | Nếu operator đã dừng container, daemon restart không làm nó tự chạy lại |

Ví dụ trong sách chạy image <code>timboring/echo-server:bad-exit</code> với <code>--restart=on-failure:1</code>, tức cho Docker thử khởi động lại container tối đa một lần sau exit code khác 0. Đây là minh họa cho vòng retry của Docker, không phải một quyết định của manager.

Sách cũng lưu ý Docker daemon thường được chạy dưới dạng unit do systemd quản lý trên Linux; systemd có thể khởi động lại daemon sau khi máy reboot. Đây là giám sát vòng đời của daemon, khác với policy khởi động lại từng container. Nếu daemon đang tự khởi động lại container trong một orchestrator, manager phải biết điều đó để tránh đưa ra một quyết định phục hồi cạnh tranh.

Docker hiện chờ container chạy thành công và được theo dõi ít nhất 10 giây trước khi áp dụng policy. Điều này tránh lặp restart khi container không thể khởi động ngay từ đầu. Đây là policy của Docker Engine; nó không tự quyết định manager báo trạng thái task nào cho người dùng.

Với container độc lập, daemon có thể là chủ thể phù hợp. Với orchestrator quản lý desired state, manager có thể sở hữu quyết định phục hồi còn runtime chỉ thực hiện thao tác. Cần xác định ai là nguồn sự thật cho từng loại trạng thái, thành phần nào phát lệnh restart và bên còn lại ghi nhận kết quả ra sao. Nếu cả hai cùng được quyền quyết định, hãy định nghĩa quy tắc phối hợp thay vì giả định chúng tự hiểu nhau.

## 9. Một lần mất heartbeat không chứng minh worker đã chết

Giả sử manager gọi worker nhưng không nhận response trước deadline. Có ít nhất ba khả năng: worker đã crash, worker còn chạy nhưng đang quá tải, hoặc packet/route giữa hai máy bị mất. Timeout không phân biệt được các khả năng này.

Trong mô hình mạng bất đồng bộ, độ trễ có thể không bị giới hạn trước. Một failure detector có thể nghi ngờ process không còn hoạt động, nhưng trong một số tình huống sẽ nghi ngờ nhầm process vẫn sống. Lý thuyết failure detector mô tả hai mục tiêu như khả năng cuối cùng phát hiện process thật sự lỗi và độ chính xác, tức tránh nghi ngờ process còn đúng; detector thực tế phải cân bằng các thuộc tính này theo giả định và timeout.

Ping cũng chỉ kiểm tra một đường giao tiếp. Worker có thể không trả ICMP nhưng vẫn nhận được TCP, hoặc ngược lại. Vì vậy API nên diễn tả mức chắc chắn: <code>Unknown</code> hay <code>Suspected</code> khác với <code>Failed</code> đã được runtime xác nhận.

## 10. Hỏi “khỏe” ở tầng nào?

Một health check chỉ có ý nghĩa khi nói rõ nó đại diện cho thành phần nào. Ta có thể kiểm tra:

| Tín hiệu | Nó trả lời | Nó không chứng minh |
| --- | --- | --- |
| Process sống | Process chưa thoát | Process còn xử lý request được |
| Container state | Runtime báo container đang chạy hay đã dừng | Ứng dụng đáp ứng đúng nghiệp vụ |
| Worker API | Manager gửi lệnh/đọc task qua worker được không | Container không bị lỗi |
| Application liveness | Ứng dụng còn tiến triển, không deadlock theo phép thử | Ứng dụng đã sẵn sàng nhận traffic |
| Readiness | Ứng dụng nhận loại request mà hệ thống định tuyến tới nó được không | Process phải bị restart nếu chưa sẵn sàng |
| Dependency check | Một dependency cụ thể có đáp ứng phép gọi không | Mọi endpoint của dịch vụ đều hỏng khi dependency lỗi |

Chương 9 dùng cả kiểm tra Docker container ở worker và endpoint ứng dụng mà manager gọi. Docker còn có lệnh <code>HEALTHCHECK</code>: Engine ghi trạng thái health như <code>starting</code>, <code>healthy</code>, <code>unhealthy</code> bên cạnh trạng thái container thông thường, với interval, timeout và số lần fail liên tiếp. Khi trạng thái đổi, Docker phát một health event. Đây là tín hiệu để controller đọc và áp policy; không nên mặc định riêng trạng thái <code>unhealthy</code> sẽ làm container được tạo lại. Restart policy của Docker xử lý container thoát; phản ứng với health event cần một cơ chế quản lý riêng.

Gộp container state, Docker health state và endpoint của ứng dụng thành một boolean sẽ làm mất khả năng biết bên nào cần hành động.

## 11. Worker kiểm tra container bằng runtime

Phần này đặt hai phép kiểm tra ở hai nơi khác nhau. Worker định kỳ hỏi Docker về container rồi cập nhật trạng thái task và các cổng được cấp. Manager định kỳ hỏi endpoint ứng dụng; nếu endpoint không trả HTTP 200, manager gửi sự kiện cho worker để thử khởi động task lại. Endpoint ứng dụng khỏe không chứng minh worker process khỏe, và ngược lại. Hai vấn đề này cần tín hiệu vận hành riêng.

Worker gọi Docker <code>ContainerInspect</code>. Kết quả có một lỗi và một <code>ContainerJSON</code>; trường <code>State</code> trong đó là cách Docker nhìn trạng thái container tại lần đọc này. Ghi chú trong sách phân biệt tên trạng thái hiển thị bởi <code>docker ps</code> như <code>created</code> hoặc <code>exited</code> với các cờ bên trong <code>State</code>, chẳng hạn <code>Running</code>, <code>Paused</code>, <code>Restarting</code>, <code>OOMKilled</code> và <code>Dead</code>. Hàm <code>StateString</code> tạo chuỗi hiển thị từ các cờ đó, nên không nên mặc định tên trong giao diện là một trường trạng thái độc lập.

Đường dẫn package trong mã Go có thể đổi theo phiên bản SDK. Tài liệu Docker hiện hướng dẫn dùng <code>github.com/moby/moby/client</code>; khi tự viết code mới, hãy theo tài liệu của phiên bản SDK đang ghim thay vì chép nguyên import path của sách.

Vòng <code>UpdateTasks</code> trong sách quét các task mà worker hiện ghi là <code>Running</code>, inspect từng task rồi đồng bộ trạng thái và <code>HostPorts</code>. Wrapper chạy xong một lượt mới ngủ 15 giây; chu kỳ thực tế vì vậy bằng thời gian xử lý cộng 15 giây, không phải một lịch cố định chính xác mỗi 15 giây. Đây là quan sát gần runtime hơn so với việc manager suy đoán từ timeout, nhưng vẫn chỉ là snapshot tại một thời điểm.

Listing <code>Inspect</code> tạo Docker client mới cho mỗi lần gọi, dù struct <code>Docker</code> cũng có trường <code>Client</code>; listing không dùng trường đó. Nó bỏ qua lỗi khởi tạo client và gọi API bằng <code>context.Background()</code> nên không có deadline. Trong code thực tế, hãy cấu hình và tái sử dụng client, kiểm tra lỗi khởi tạo, và đặt ngân sách thời gian cho mỗi lần inspect để Docker daemon chậm không giữ worker chờ vô hạn.

Struct <code>DockerInspectResponse</code> giữ cả lỗi lẫn container. Phân biệt này quan trọng: nếu gọi Docker API thất bại thì worker chưa có quan sát đáng tin cậy về container. Lỗi đọc runtime không tự chứng minh task đã dừng.

## 12. Đọc lỗi inspect như “chưa biết”, không phải “đã chết”

Prose ngay trước Listing 9.5 nói task phải thành <code>Failed</code> khi container không ở trạng thái <code>running</code>, nhưng code in chỉ so sánh chuỗi <code>Status == "exited"</code> và xử lý riêng trường hợp không có container. Các trạng thái khác như <code>paused</code>, <code>restarting</code> hay <code>dead</code> không đi qua nhánh này, dù chúng cũng không phải <code>running</code>. Đây là khác biệt giữa ý định được mô tả và điều listing thực sự làm.

Listing <code>updateTasks</code> ghi log nếu <code>Inspect</code> trả lỗi, rồi tiếp tục xử lý response. Nếu <code>Container</code> là nil, nó đặt task thành <code>Failed</code> nhưng không thoát khỏi nhánh; phía dưới vẫn truy cập <code>resp.Container.State</code> rồi còn đọc thông tin port bên trong container. Với lỗi Docker thông thường khiến container response nil, đoạn tiếp theo có thể panic. Lỗi inspect chỉ cho biết worker chưa đọc được runtime; cần giữ kết quả là chưa biết và thử quan sát lại, thay vì coi lỗi kết nối là bằng chứng container đã chết.

Một kiểm tra thất bại vì daemon không phản hồi khác với kiểm tra thành công và cho thấy container đã thoát. Cách sửa về mặt thiết kế là phân loại kết quả: một quan sát xác nhận task dừng; một lỗi tạm thời khi đọc runtime; hoặc dữ liệu không hợp lệ/không còn container. Mỗi loại cần giữ lại timestamp, lỗi và chính sách riêng.

Code còn kiểm tra chuỗi trạng thái <code>exited</code> cụ thể, dù phần giải thích trước đó nói “không running”. Runtime có thể biểu diễn những trạng thái khác như <code>restarting</code>, <code>paused</code> hoặc <code>dead</code>. Policy phải nói trạng thái nào được coi là đang thực thi, đang chuyển tiếp hay đã lỗi, không dựa vào một nhánh string duy nhất.

Vòng này vừa đọc vừa sửa <code>Worker.Db</code>. Nếu handler hoặc vòng khác cũng đọc/ghi map và task pointer mà không dùng chung mutex hay một state owner, race detector có thể phát hiện data race; map Go không an toàn cho ghi đồng thời. Chọn một nơi sở hữu state, hoặc tạo snapshot dưới lock rồi xử lý network bên ngoài lock.

## 13. Ứng dụng định nghĩa phép thử sức khỏe của chính nó

Task trong sách thêm trường <code>HealthCheck</code>, thường chứa path như <code>/health</code>; người dùng cấu hình endpoint này khi gửi task. Tên path có thể khác, miễn là contract được định nghĩa rõ và ổn định. Dịch vụ echo trả <code>200</code> cho endpoint này; endpoint <code>/healthfail</code> trả lỗi để ta quan sát manager restart task.

Cách này cho ứng dụng quyền nói phép thử nào đại diện cho sức khỏe của nó. Một service có thể chỉ xác nhận process còn nhận request; service khác có thể cần đọc cấu hình, kiểm tra pool kết nối hoặc xác nhận hàng đợi còn chỗ. Nhưng nếu health check gắn mọi dependency vào một kết quả duy nhất, sự cố của một dependency có thể khiến toàn bộ task bị restart dù process vẫn chạy và có thể hồi phục.

Hãy định nghĩa cụ thể endpoint kiểm tra cái gì, lỗi nào trả ra, timeout bao lâu và ai được xem chi tiết. Endpoint không tự trở thành một định nghĩa phổ quát chỉ vì được đặt tên <code>/health</code>.

## 14. Manager phải tìm đúng worker và đúng cổng ứng dụng

Để gọi task, manager lấy worker từ <code>TaskWorkerMap</code>, lấy host port đã được Docker gán, rồi ghép địa chỉ worker với port và path health check. Worker API và ứng dụng task nghe ở những cổng khác nhau; manager không thể gửi request sức khỏe vào cổng API worker rồi kết luận về app.

Listing <code>getHostPort</code> trả binding đầu tiên tìm được trong map. Nếu task có nhiều port, map iteration không phải hợp đồng chọn đúng cổng ứng dụng. Nếu map rỗng hoặc binding không có phần tử, helper có thể trả nil hoặc index sai. <code>strings.Split(worker, ":")</code> cũng không phân tích đúng mọi địa chỉ IPv6.

Trong thiết kế bền hơn, task khai báo rõ port/protocol/path; manager lưu endpoint đã resolve thành một địa chỉ có cấu trúc; khởi tạo kiểm tra dữ liệu thiếu hoặc sai trước khi loop dùng nó. Không để một task tự gửi URL tùy ý khiến manager gọi tới địa chỉ nội bộ không thuộc worker đó.

## 15. Chỉ kiểm tra task đã tới đúng trạng thái

Manager trong sách chỉ gọi application health check với task ở <code>Running</code> hoặc <code>Failed</code>. Task đang <code>Pending</code> hoặc <code>Scheduled</code> vẫn đang được dispatch/khởi động nên chưa chắc có endpoint để gọi. <code>Completed</code> là trạng thái kết thúc bình thường, không cần khởi động lại.

Trình tự này giúp tránh biến “chưa kịp tạo cổng” thành một lỗi sức khỏe. Tuy vậy, bảng state đơn giản trong bài trước chưa tách rõ ý định với quan sát. Nếu manager đặt <code>Running</code> trước khi app sẵn sàng, health check có thể chạy quá sớm; nếu chờ quá lâu mới gọi, nó phát hiện task hỏng chậm hơn.

Một máy trạng thái nên phân biệt ít nhất yêu cầu mong muốn, trạng thái dispatch, container state và application readiness. Khi đó controller biết check nào hợp lệ và người dùng biết status đang nói về tầng nào.

## 16. Một vòng probe tạo ra một kết quả và một quyết định

Vòng health check của manager duyệt snapshot task. Nếu task đang <code>Running</code>, manager gọi URL ứng dụng. Trong code sách, chỉ HTTP 200 được xem là pass; lỗi kết nối hoặc status khác 200 trở thành lỗi và manager gọi restart. Task đã ở <code>Failed</code> thì đi thẳng tới nhánh restart.

Điểm cần tách là **kết quả phép thử** và **quyết định khôi phục**. “HTTP request hết hạn” mô tả điều manager quan sát; “restart task” là policy của manager. Hệ thống có thể chọn chờ thêm, đánh dấu chưa rõ, ngừng đưa task vào traffic, hoặc restart sau nhiều lần fail liên tiếp. Không có một status code tự chọn hành động cho mọi hệ thống.

Nếu một endpoint chỉ trả <code>204 No Content</code> để báo khỏe, điều kiện <code>StatusCode == 200</code> trong listing sẽ coi nó là fail dù đây là response 2xx hợp lệ cho một contract khác. Health check cần thống nhất rõ status và body mà producer lẫn consumer hiểu.

## 17. Ba lần restart là giới hạn minh họa, chưa phải retry policy đầy đủ

<code>doHealthChecks</code> chỉ cho restart khi <code>RestartCount &lt; 3</code>. Một lần health check fail có thể gọi restart ngay; code không chờ nhiều lần fail liên tiếp để lọc một đợt trễ ngắn. Vòng kiểm tra chạy mỗi 60 giây, nên thời điểm phát hiện phụ thuộc vào phase của vòng lặp và thời gian gọi endpoint.

Con số 3 trong sách là giới hạn minh họa, không phải quy tắc phổ quát. Cần phân biệt ba thứ: số probe thất bại liên tiếp trước khi ra quyết định, số lần restart tối đa, và khoảng nghỉ giữa các lần restart. Một service startup chậm cần thời gian warm-up; một lỗi tạm thời cần backoff; một lỗi cấu hình kéo dài cần dừng sớm và đưa ra thông báo hữu ích.

Code còn tăng <code>RestartCount</code> trước khi worker xác nhận đã restart. Nếu lần POST không tới worker, số đếm vẫn có thể tăng. Vòng <code>DoHealthChecks</code> ngủ 60 giây sau mỗi lượt, nên thời gian giữa hai lượt còn cộng cả thời gian xử lý và gọi endpoint. Nếu manager khởi động lại và mất state RAM, số đếm cũng mất. Một policy có ý nghĩa phải ghi nhận lần thử, kết quả đã xác nhận, thời điểm và nguyên nhân ở nơi có độ bền phù hợp với cam kết hệ thống.

## 18. Restart task là một chuỗi thao tác có thể đứt giữa chừng

Khi quyết định restart, <code>restartTask</code> tìm lại worker cũ từ <code>TaskWorkerMap</code>, đổi task sang <code>Scheduled</code>, tăng count và cập nhật Task DB trước khi gửi TaskEvent qua POST. Sau đó manager mới marshal event và gửi tới API của worker; worker nhận lệnh trong queue rồi mới gọi runtime. Vì vậy bản ghi <code>Scheduled</code> là trạng thái manager dự kiến, không chứng minh worker đã nhận lệnh. Listing còn đặt <code>TaskEvent.State</code> thành <code>Running</code> trong khi bản <code>Task</code> nhúng bên trong đã có <code>State=Scheduled</code>; hai trường này không nhất quán ngay trong payload.

Nếu marshal thất bại, listing trả về sau khi đã đổi state và tăng count. Nếu POST lỗi, nó ghi log rồi đưa task lại vào hàng đợi <code>Pending</code>; lần thử đó vẫn đã tiêu tốn restart budget dù chưa có xác nhận worker nhận lệnh. Khi worker trả status khác <code>201 Created</code>, nhánh xử lý lỗi có các <code>return</code> đứng trước lệnh log/print nên thông tin lỗi dự định ghi ra không tới được. Nhánh thành công decode response vào <code>newTask</code> nhưng cuối cùng lại log <code>t</code>, không dùng bản vừa decode để cập nhật Task DB. Đây là hành vi của listing trong sách, không phải một contract đồng bộ state hoàn chỉnh.

Có thể tách chuỗi này thành các mốc:

1. Manager quyết định thử restart.
2. Manager ghi trạng thái dự kiến và tăng số lần thử.
3. Worker nhận event hoặc manager bị timeout khi gửi.
4. Worker thực hiện thao tác trên runtime.
5. Worker quan sát container và báo lại trạng thái.

Nếu manager timeout ở bước 3, ta không biết event chưa tới hay đã tới nhưng response mất. Nếu trạng thái được ghi trước khi gửi, nó có thể báo Scheduled dù worker chưa nhận lệnh. Nếu retry bằng event ID mới, worker có thể chạy thêm một task. Bài trước về [manager và dispatch](/vi/notes/go/orchestrator-manager-and-dispatch/) giải thích kỹ hơn về identity và kết quả HTTP chưa chắc chắn.

Code sách restart trên worker cũ. Nó không tự chọn một worker khác khi worker đó không liên lạc được. Việc di chuyển task cần quyết định riêng vì container cũ có thể vẫn tồn tại và thực hiện side effect.

## 19. Theo một task qua healthy, unhealthy và restart limit

Ban đầu, cả API <code>/tasks</code> của manager lẫn worker đều trả danh sách rỗng. Listing 9.13 lưu một task vào <code>task1.json</code>, rồi gửi file đó làm body của <code>POST /tasks</code> tới manager. Payload có ID và state của event ở ngoài, cùng một task lồng bên trong với ID và state riêng; đó là hai lớp dữ liệu khác nhau mà ta đã gặp ở phần dispatch.

Sau khi worker tạo container, <code>GET /tasks</code> của manager trả task ở state <code>Running</code>, có <code>ContainerID</code>, <code>HealthCheck=/health</code> và <code>RestartCount=0</code>. Dù cấu hình nói tới cổng container <code>7777/tcp</code>, output cho thấy host có thể cấp các cổng khác nhau: ví dụ 49155 trên IPv4 và 49154 trên IPv6. Manager gọi health endpoint tại host port đã được gắn; log mẫu nhận HTTP 200 và kết thúc vòng kiểm tra. Đây là trace xác nhận cả đường submit → worker tạo container → manager gọi endpoint → API phản ánh kết quả.

Phần ghép endpoint trong Listing 9.7 dùng địa chỉ worker, host port của ứng dụng và path từ task. <code>getHostPort</code> lấy binding đầu tiên trong map chứ không chọn theo port được khai báo; nếu không có binding thì nó trả nil, còn code gọi sau đó dereference trực tiếp. Vì vậy, ví dụ không chứng minh mọi cấu hình port đều an toàn; cổng cần được khai báo và kiểm tra trước khi probe.

Ở smoke test, sách chạy echo server riêng trên cổng 7777. Prose gọi phản hồi <code>/health</code> và <code>/healthfail</code> là body rỗng, nhưng output curl lần lượt cho thấy body <code>OK</code> và <code>Internal server error</code>. Manager chỉ kiểm tra status nên khác biệt này không đổi quyết định của listing. Phần khởi động ở p267 mới xác nhận các goroutine và API rỗng đã chạy; request tạo task và trace đầu-cuối bắt đầu ở p268.

Với task thứ hai, cấu hình echo tương tự nhưng health path được đặt thành <code>/healthfail</code>, trả non-200. Log ghi phép thử không trả 200 rồi manager thử tạo task lại. Sách nói manager dừng sau ba lần restart, nhưng lời dẫn gọi trường đếm là <code>RetryCount</code> trong khi JSON API minh họa dùng <code>RestartCount: 3</code>. Đây là khác biệt tên trường trong nguồn. Quan trọng hơn, object sau giới hạn vẫn có <code>State=Running</code> dù health check liên tục lỗi. Container và process có thể đang chạy nhưng dịch vụ chưa khỏe; state “Running” tự nó không nên được dùng để khẳng định sẵn sàng phục vụ. Ở hệ thống thật, cần giữ riêng kết quả sức khỏe, dừng retry theo policy và báo cho người vận hành biết đã chạm giới hạn.

Sách còn dừng thủ công container đầu tiên bằng <code>docker stop</code>. Vòng kiểm tra sau đó không kết nối được tới health endpoint, manager log việc thêm task, worker tạo container mới với ID khác, và GET tiếp theo cho thấy <code>RestartCount=1</code>. Bằng chứng ở trace này là request tới ứng dụng thất bại rồi task được tạo lại; nó không trình bày trực tiếp kết quả ContainerInspect cho lần dừng này. Vì vậy, đây là ví dụ về hành vi recovery quan sát được, không phải bằng chứng rằng một loại probe duy nhất luôn phân biệt chính xác container chết với mọi lỗi mạng.

## 20. Khi worker biến mất, giữ kết quả là chưa biết

Giả sử task <code>T42</code> chạy trên Worker A. Manager gọi health endpoint và Worker API nhưng cả hai đều timeout. Một network partition có thể làm manager không tới được A trong khi task vẫn trả request ở phía khác. Worker process cũng có thể lỗi nhưng container tiếp tục chạy; chỉ máy hoặc Docker daemon chết mới khiến runtime dừng theo.

Một bảng observation có thể giữ sự khác nhau:

| Thời điểm | Điều manager yêu cầu | Điều manager nhận được | Kết luận an toàn |
| --- | --- | --- | --- |
| 10:00:00 | GET health và GET worker tasks | HTTP 200, task T42 Running | Ứng dụng trả lời tại lần đo này |
| 10:01:00 | GET health và GET worker tasks | Cả hai timeout | Worker/task hiện không quan sát được từ manager |
| 10:01:15 | Restart task trên Worker B | Không có xác nhận Worker A đã dừng | Có nguy cơ hai bản cùng xử lý |
| 10:03:00 | Worker A kết nối lại | Cùng task ID và container cũ còn Running | Đối soát trước khi đặt thêm task |

Nếu controller coi timeout lúc 10:01 là bằng chứng task chết, nó có thể tạo thêm bản ở B trong khi A vẫn làm việc. Khi A quay lại, ta có hai process cùng thực hiện một nhiệm vụ vốn chỉ nên có một chủ.

## 21. Reconciliation so desired state với observed state

Trong một thiết kế controller, **desired state** là điều người dùng yêu cầu, ví dụ “T42 cần có một instance chạy”; **observed state** là điều manager đã xác nhận từ worker/runtime/app và phải kèm thời điểm, nguồn quan sát. Reconciliation lặp lại ba bước: đọc hai phía, tính action cần để giảm chênh lệch, rồi áp action có thể lặp an toàn.

| Desired | Observed mới nhất | Hành động có thể cân nhắc |
| --- | --- | --- |
| T42 cần chạy | Worker A báo T42 khỏe | Giữ nguyên, cập nhật observation time |
| T42 cần chạy | Runtime xác nhận container đã thoát | Thử restart theo retry policy |
| T42 cần chạy | Worker A không liên lạc được | Đánh dấu suspect/unknown, thử quan sát lại |
| T42 cần dừng | Worker còn báo running | Gửi lệnh stop theo cùng task identity |
| T42 cần chạy ở B | A chưa được xác nhận đã dừng | Cần fencing hoặc cơ chế tránh hai chủ trước khi tạo bản thay thế |

Reconciliation không phải chạy cùng một lệnh mãi cho tới khi “được”. Mỗi action phải có identity ổn định và điều kiện áp dụng; nếu kết quả trước chưa biết, lần chạy sau cần tra trạng thái hoặc nhận diện thao tác cũ trước khi tạo thao tác mới. Khi task có side effect ra ngoài, cần idempotency ở ứng dụng hoặc token/generation để worker cũ không còn quyền thực thi.

Bản manager trong sách chưa có storage bền, generation hay fencing token. Đây là phần thiết kế cần phát triển thêm, không được suy ra rằng polling mỗi 60 giây tự cung cấp exactly-once.

## 22. Startup, liveness và readiness trả lời ba câu hỏi khác

Một endpoint <code>/health</code> duy nhất thường bị yêu cầu làm quá nhiều việc. Kubernetes tách ba loại probe để buộc người thiết kế xác định quyết định cần đưa ra:

| Loại | Câu hỏi | Hành động thường gắn với kết quả fail |
| --- | --- | --- |
| Startup | Ứng dụng đã qua giai đoạn khởi động chưa? | Cho thêm thời gian; nếu thất bại quá ngưỡng thì restart |
| Liveness | Process còn tiến triển hay có thể bị deadlock? | Restart sau ngưỡng thất bại |
| Readiness | Có nên gửi traffic mới tới instance này không? | Đưa instance khỏi đường traffic; không nhất thiết restart |

Nếu database tạm unavailable nhưng process vẫn có thể hồi phục, liveness có thể pass trong khi readiness fail. Nếu readiness fail cũng khiến process bị restart, nhiều instance có thể restart đồng loạt đúng lúc database đang quá tải. Kubernetes cảnh báo cấu hình liveness sai có thể tạo cascading failures; startup probe giúp dành cửa sổ khởi tạo riêng.

Đây là cách phân biệt hiện hành để học, không phải khẳng định sách triển khai đủ ba probe. Chương 9 dùng một health endpoint rồi gắn kết quả fail trực tiếp với restart.

## 23. Health endpoint là contract cho đúng người tiêu thụ

Một service có thể tự chạy nhưng vẫn không hoàn thành được công việc nếu database hoặc service mà nó gọi đang lỗi. Cookbook mở đầu Recipe 5.11 bằng nhận xét rằng mỗi dependency bổ sung làm tăng số con đường có thể khiến service không sẵn sàng. Vì vậy, trước khi viết endpoint, hãy xác định nó trả lời câu hỏi nào: process còn sống, service đã sẵn sàng nhận traffic, hay một dependency cụ thể đang hoạt động. Gộp mọi câu trả lời vào một trạng thái “healthy” dễ khiến controller restart nhầm hoặc người vận hành hiểu quá mức.

Một health response có thể chỉ dùng HTTP status nếu manager và ứng dụng cùng hiểu contract đó. Cookbook trình bày một body JSON của draft cũ; các field chỉ hữu ích nếu consumer biết cách diễn giải chúng:

| Field | Ý nghĩa trong ví dụ của sách |
| --- | --- |
| <code>status</code> | Trạng thái tổng thể: <code>pass</code>, <code>fail</code> hoặc <code>warn</code>. Draft gợi ý pass đi với HTTP 2xx–3xx, fail với 4xx–5xx, còn warn vẫn là response thành công kèm cảnh báo. |
| <code>version</code>, <code>releaseId</code> | Version API/service công khai và lần phát hành đang chạy; chúng giúp xác định contract và deployment được kiểm tra. |
| <code>notes</code>, <code>output</code> | Ghi chú ngắn về trạng thái và thông tin đầu ra/lỗi. Output có thể nhạy cảm, nên mức chi tiết phải theo quyền của caller. |
| <code>checks</code> | Một nhóm các kiểm tra liên quan tới service downstream. Ví dụ có <code>componentId</code>, <code>componentType</code>, <code>observedValue</code>, <code>observedUnit</code>, <code>status</code>, <code>affectedEndpoints</code>, <code>time</code> và <code>output</code>. |
| <code>links</code>, <code>serviceId</code>, <code>description</code> | Link tới thông tin sức khỏe bổ sung, định danh service và mô tả dễ đọc cho người vận hành. |

Trong ví dụ, một check cho biết datastore có thời gian phản hồi bao nhiêu mili giây và những endpoint nào bị ảnh hưởng. Đây là một quan sát có timestamp, không phải bằng chứng rằng toàn bộ hệ thống luôn sẵn sàng hoặc mọi lỗi đều xuất phát từ datastore.

Sách khuyến nghị một health resource có thể gọi bằng GET và gợi ý dùng đường dẫn <code>/health</code>, nhưng đây không phải yêu cầu của draft. Hình 5-6 cho thấy Home resource liên kết tới health resource bằng affordance an toàn, và resource sức khỏe có thể liên kết ngược về Home. Client theo relation mà contract quy định; đừng tự ghép URL từ tên field.

Cần nói rõ lịch sử chuẩn: bản cookbook dựa trên Internet-Draft <em>Health Check Response Format for HTTP APIs</em>. IETF Datatracker hiện ghi draft này đã hết hạn, không được IETF thông qua và không có RFC stream; IANA cũng không có <code>application/health+json</code> trong media type registry hay <code>health-check</code> trong link relation registry hiện hành. Vì thế hãy gọi nó là một format/draft được một số hệ thống dùng, không phải chuẩn RFC đã phê chuẩn. Nếu chọn dùng, hãy coi nó như contract do mình công bố và đảm bảo cả probe consumer lẫn service cùng hỗ trợ.

Cookbook còn minh họa quảng bá endpoint qua relation <code>health-check</code> trong response <code>OPTIONS</code>, và qua một property <code>Health</code> trong document service metadata. <code>Health</code> là extension value của ví dụ APIs.json, không phải property chuẩn mà mọi parser phải hiểu. Relation <code>health-check</code> hiện chưa có trong IANA registry; client chỉ hiểu nó nếu hai phía đã thống nhất, hoặc dùng một relation URI có namespace do tổ chức kiểm soát. Theo RFC 9110, response <code>OPTIONS</code> không cacheable; có thể dùng nó để khám phá link nhưng đừng dựa vào đó làm kho metadata cache được. Phần catalog và tài liệu mô tả API được giải thích kỹ hơn trong bài [OpenAPI và hợp đồng có thể kiểm tra](/vi/notes/go/api-openapi-design-and-reusable-schemas/); ở đây ta chỉ cần biết metadata giúp tìm health resource, chứ không phải chính health response.

Endpoint nên trả vừa đủ để caller quyết định. Chi tiết như địa chỉ database, exception, cấu hình, token hay tên nội bộ chỉ nên dành cho caller có quyền phù hợp. Public response có thể chỉ nói pass/fail; chẩn đoán chi tiết nên đi qua log/telemetry có phân quyền.

## 24. Cache có thể giảm tải nhưng cũng làm trạng thái cũ đi

Nếu mỗi manager poll nhiều task liên tục, các health request cũng tiêu tốn kết nối và tài nguyên. Cache có thể giảm số lần tính hoặc truy vấn dependency. Nhưng một response <code>max-age=3600</code> có thể vẫn được coi là mới trong một giờ, trong khi controller đang mong phát hiện lỗi trong một phút.

Chọn policy cache theo mục tiêu: probe cần liveness mới có thể dùng <code>no-store</code> hoặc thời hạn ngắn; endpoint informational có thể cho cache dài hơn nếu người đọc chấp nhận độ trễ. Nếu dùng <code>ETag</code> và conditional GET, consumer phải xử lý response chưa sửa đổi cùng bản cũ mình đã giữ; không được xem 304 như body health mới mà chưa có cached representation.

Health check cũng không nên là endpoint debug. Cookbook khuyên thường chỉ cần <code>pass</code>, <code>fail</code> hoặc <code>warn</code> cho consumer. Callback endpoint phát response tới mọi subscriber bị xem là lựa chọn không nên dùng: số subscriber có thể tăng nhanh tới hàng nghìn, làm probe tự biến thành tải tấn công lên service. Một GET resource có cache phù hợp dễ giới hạn tải hơn.

Response có thể thay đổi theo caller: request ẩn danh chỉ nhận trạng thái cơ bản, còn operator được xác thực mới thấy thông tin component chi tiết. Nếu thêm field ngoài format đã định nghĩa, Cookbook khuyên chỉ mở rộng theo cách tương thích ngược và công bố tài liệu dễ đọc cho người dùng. Một endpoint bị probe quá thường xuyên, truy vấn sâu nhiều dependency, hoặc trả nguyên exception vẫn có thể vừa tạo tải vừa làm lộ thông tin.

## 25. Timeout, retry và quyền gọi phải có giới hạn rõ

Manager cần giới hạn thời gian cho mỗi probe và mỗi lệnh worker. Listing 9.7 gọi trực tiếp <code>http.Get</code>, không đặt timeout và không đóng <code>resp.Body</code>; Listing 9.10 cũng gửi POST không có deadline và không đóng response body. Go <code>http.Client</code> có thể đặt timeout tổng; request context đặt deadline/cancel cho lời gọi cụ thể. Khi nhận response, client phải đóng <code>Body</code>. Cancellation giải phóng thời gian chờ và tài nguyên ở phía gọi, nhưng không hoàn tác một side effect mà worker đã thực hiện.

Gọi health URL từ field do task submit cũng là hành động network. Validate đây là path được phép trên endpoint task đã cấp, không chấp nhận host tùy ý, giới hạn redirect/body, và áp dụng auth hoặc network policy phù hợp. Nếu manager cho URL người dùng kiểm soát đi qua client của nó, kẻ gọi có thể tìm cách khiến manager truy cập dịch vụ nội bộ ngoài worker được cấp.

Các goroutine kiểm tra trong sách chạy vòng lặp vô hạn với <code>time.Sleep</code>. Service thật cần cancellation/lifecycle để dừng khi process shutdown; không giữ mutex trong khi gọi HTTP và phải biết loop nào đang sở hữu từng state. Nếu nhiều probe có thể chạy chồng lên nhau, giới hạn concurrency hoặc chỉ để một vòng controller xử lý mỗi task.

Retry cần backoff, jitter, budget và phân loại nguyên nhân. Một probe 500, một timeout, lỗi parse response và runtime API unavailable là các dữ kiện khác nhau. Ghi <code>lastCheckAt</code>, kết quả, lỗi nhóm nào, count và action manager đã thử để người trực vận hành không phải suy đoán từ một con số RestartCount.

## 26. Tự kiểm tra: không có heartbeat có chứng minh process đã chết không?

Worker A không trả lời manager trong 30 giây. Task T42 có thể đã dừng, process worker có thể crash nhưng container còn chạy, hoặc network giữa A và manager bị phân đoạn. Manager chuẩn bị chạy T42 trên B.

**Nên làm gì trước khi tạo instance thứ hai?** Giữ T42 ở trạng thái chưa quan sát được; thử lấy lại observation bằng deadline hữu hạn; dùng identity T42 ổn định để hỏi worker/runtime khi kết nối phục hồi; nếu quyết định chuyển task, phải có cách chứng minh hoặc fencing instance A cũ, hoặc bảo đảm application xử lý trùng an toàn. Một lần GET timeout không đủ bằng chứng cho việc instance cũ không còn tạo side effect.

**Khi nào có thể nói task thất bại?** Khi một nguồn có thẩm quyền về tầng cần biết xác nhận thất bại, chẳng hạn worker truy cập được và runtime báo container đã thoát, hoặc policy ứng dụng đã thấy đủ probe fail liên tiếp. Kết luận vẫn phải nêu phạm vi: “container đã thoát” khác với “worker mất liên lạc” và “dịch vụ không sẵn sàng”.

## 27. Chương 9 xử lý được gì và để lại gì?

Chương này gom failure domain từ ứng dụng, task và Docker tới worker, máy worker và manager, rồi minh họa đường đi thật của một task: gửi JSON vào manager, tạo container, gọi endpoint sức khỏe, thử khôi phục sau phản hồi lỗi hoặc container bị dừng. Ví dụ cho thấy cả hai giới hạn cần nhớ: sau ba lần restart, API vẫn có thể báo <code>Running</code> trong khi health check tiếp tục fail; một lần probe không kết nối được cũng chỉ là quan sát từ phía manager, không tự giải thích nguyên nhân.

Tóm tắt của sách nhấn mạnh rằng recovery tự động chỉ xử lý được một số failure scenario. Khi đã vượt khả năng phục hồi, hệ thống cần cung cấp thông tin debug hữu ích; ví dụ này chưa triển khai task logging. Phần 4 mở ra hai refactoring tiếp theo: chương 10 trừu tượng hóa scheduler để thay RoundRobin hoặc dùng E-PVM, rồi cho Manager phụ thuộc vào interface; chương 11 làm tương tự với storage, gồm bản in-memory và persistent, rồi refactor worker lẫn manager. Đây là phạm vi của các chương sau, chưa phải khả năng của health loop trong chương 9.

## Nguồn và phạm vi

Phần cơ chế chính được diễn giải từ <em>Build an Orchestrator in Go</em>, Chương 9, PDF pp.236–274. Đã đọc đủ năm block, kiểm tra các listing 9.1–9.14 và trace curl/Docker; chương không có figure/table riêng. Các lỗi của listing được phân biệt với hành vi hệ thống mà bài tự đề xuất; ví dụ là suy luận từ nội dung sách, không phải lệnh đã chạy.

Health response và caching được đối chiếu với <em>RESTful Web API Patterns and Practices Cookbook</em>, Recipe 5.11, PDF pp.234–240: R0227 đọc phần mở đầu p234; R0235 đọc các field, ví dụ response, cache/link discovery, callback fan-out và giới hạn extension ở pp.235–240. Recipe dựa trên một IETF Internet-Draft đã hết hạn; trạng thái hiện hành được kiểm tra riêng.

- [Docker restart policies](https://docs.docker.com/engine/containers/start-containers-automatically/), [live restore](https://docs.docker.com/engine/daemon/live-restore/) và [Dockerfile HEALTHCHECK](https://docs.docker.com/reference/dockerfile/#healthcheck) — chính sách restart, khả năng giữ container khi daemon không khả dụng và health state do Docker theo dõi.
- [Docker Engine Go SDK](https://docs.docker.com/reference/api/engine/sdk/) — package client Go hiện được tài liệu Docker hướng dẫn; cách gọi có thể khác mã trong sách.
- [Kubernetes startup, liveness and readiness probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/) — khác biệt giữa khởi động, restart process và nhận traffic.
- [Go net/http](https://pkg.go.dev/net/http) và [context](https://pkg.go.dev/context) — timeout, response body và hủy request.
- [Unreliable Failure Detectors for Reliable Distributed Systems](https://ecommons.cornell.edu/entities/publication/7948ff49-7263-49f8-a29b-d062e7cbb240) — độ đầy đủ và độ chính xác của failure detector trong hệ phân tán.
- [RFC 9111: HTTP Caching](https://www.rfc-editor.org/rfc/rfc9111.html) — freshness, `no-store`, validation và cách dùng representation đã lưu khi nhận 304.
- [Internet-Draft về health check response](https://datatracker.ietf.org/doc/draft-inadarei-api-health-check/) — bản draft đã hết hạn; [IANA Media Types](https://www.iana.org/assignments/media-types) và [IANA Link Relations](https://www.iana.org/assignments/link-relations) — kiểm tra trạng thái đăng ký media type và relation.
- <em>RESTful Web API Patterns and Practices Cookbook</em>, Recipe 5.11, PDF pp.234–240 — health status fields, checks downstream, link discovery, caching, callback fan-out, caller-dependent detail và extension compatibility.

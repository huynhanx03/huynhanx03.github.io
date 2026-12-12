---
title: "Service discovery, proxy và sidecar"
category: "System Design"
tags: ["system-design", "service-discovery", "proxy", "sidecar", "ambassador", "adapter"]
description: "Theo dõi địa chỉ service thay đổi để hiểu cách discovery tìm endpoint, proxy định tuyến, sidecar bổ sung năng lực và adapter chuyển đổi giao diện."
updated: 2026-11-28
translationKey: "system-design/service-discovery-proxies-and-sidecars"
draft: false
---

Một tiến trình có thể biết địa chỉ IP của service lúc khởi động, nhưng địa chỉ đó không nhất thiết tồn tại suốt vòng đời của ứng dụng. Pod có thể bị thay thế, một máy chủ có thể rời cụm, hoặc nhóm vận hành có thể chuyển database sang môi trường khác. Nếu mọi ứng dụng tự nhúng danh sách địa chỉ, mỗi lần topology đổi ta phải cập nhật và phát hành lại nhiều nơi.

Ta sẽ lần theo một request đi tới service có replica vừa đổi địa chỉ. Từ đó, bài học phân biệt bốn việc thường bị gọi chung là “discovery”: công bố service và endpoint, tìm endpoint, chọn đích cho một request, rồi xử lý kết nối khi endpoint cũ không còn dùng được. Sau đó ta so sánh ba pattern chạy cạnh ứng dụng: **sidecar** thêm chức năng, **ambassador** làm trung gian cho lời gọi đi ra, và **adapter** chuyển đổi một giao diện.

Bạn nên biết [request đi qua mạng như thế nào](/vi/notes/network/api-communication/) và [service sở hữu dữ liệu, hợp đồng và vòng đời ra sao](/vi/notes/system-design/service-communication-and-contract-boundaries/). Bài này tập trung vào topology, proxy và ranh giới lỗi; nó không thay thế [API gateway và BFF](/vi/notes/system-design/api-gateway-bff-and-composition/), vốn giải quyết API phía client và việc ghép response.

Cuối Chương 4, sách nhấn mạnh pattern còn giúp các nhóm dùng lại kinh nghiệm và chia sẻ cách giải quyết, chứ không chỉ dùng lại code. Sang Phần II, ranh giới chuyển từ các container cùng máy, chia sẻ tài nguyên cục bộ, sang những service ở nhiều node giao tiếp qua mạng; các lời gọi có thể chạy song song và chỉ đồng bộ lỏng. Bài này đi sâu các helper đặt cạnh ứng dụng. Phần đánh đổi tổng thể giữa monolith và microservice nằm trong [case study kiến trúc backend](/vi/notes/system-design/backend-design-case-study/).

## Một địa chỉ IP không phải là danh tính lâu dài của service

Giả sử `Catalog Service` có ba bản chạy. Lúc đầu, ứng dụng gọi `10.2.0.7:8080`. Khi bản chạy đó bị thay thế, địa chỉ mới có thể là `10.2.1.12:8080`. Nếu ứng dụng chỉ nhớ IP cũ, request tiếp theo vẫn đi về nơi không còn phục vụ.

Một hệ thống cần giữ ổn định một **tên logic** như `catalog`, rồi nối tên đó với các địa chỉ đang được xem là thành viên của service. Bốn bước nên được gọi tên riêng:

| Bước | Câu hỏi | Ví dụ |
| --- | --- | --- |
| Đăng ký hoặc công bố thành viên | Endpoint nào thuộc service `catalog`? | Bộ điều khiển chọn các Pod mang nhãn phù hợp |
| Lookup hoặc discovery | Client lấy danh sách endpoint hiện tại từ đâu? | Tra DNS, hỏi control plane, hoặc nhận danh sách từ registry |
| Chọn đích | Request cụ thể đi tới endpoint nào? | Proxy chọn một địa chỉ trong tập hợp đã biết |
| Forward request | Ai mở kết nối và truyền request tới đó? | Client, proxy cạnh ứng dụng hoặc proxy dùng chung |

Các hệ thống gộp nhiều bước vào một thành phần, nhưng việc gộp không làm chúng trở thành cùng một trách nhiệm. DNS có thể cho client biết tên nào phân giải được; nó không nhất thiết quyết định mọi request sẽ dùng replica nào. Một service broker có thể chọn hoặc kết nối tới cách cung cấp database phù hợp với môi trường; chức năng đó rộng hơn việc tra địa chỉ IP hiện thời.

DNS cũng có độ trễ cập nhật riêng. Sách minh họa tên theo dạng `<service>-<environment>.musiccorp.com`, chẳng hạn tên của service Accounts ở production. Tách DNS theo môi trường có thể để cùng một tên logic phân giải sang máy khác ở staging và production, nhưng đội phải quản lý thêm zone, resolver và cấu hình của từng môi trường. Nếu service chỉ có một host, tên có thể trỏ thẳng tới host đó; khi có nhiều instance thay đổi thường xuyên, tên ổn định thường trỏ tới load balancer để một lớp server-side cập nhật tập backend.

TTL cùng cache của resolver và client quyết định lúc nào client nhìn thấy câu trả lời mới; một số runtime còn giữ kết quả DNS riêng. Round-robin DNS chỉ xoay các địa chỉ trong câu trả lời phân giải. Nó không theo dõi kết quả của từng request và không thể bảo đảm mọi client bỏ một host hỏng ngay khi host đó mất khả năng phục vụ. Với client-side discovery, ứng dụng nhận membership rồi tự chọn đích; với load balancer, client gọi một địa chỉ ổn định còn lớp server-side chọn backend. Hai cách khác nhau ở nơi giữ danh sách, nơi áp dụng health và ai chịu trách nhiệm cập nhật. Xem thêm [DNS, cache và thời gian hiệu lực](/vi/notes/network/dns-resolution-and-caching/) và [DNS với service discovery](/vi/notes/network/local-name-resolution-and-service-discovery/).

## Kubernetes giữ tên logic ổn định, còn danh sách Pod được cập nhật

Trong Kubernetes, một `Service` mô tả một endpoint logic và một tập backend thường được chọn bằng selector. Pod có thể được tạo hoặc xóa trong khi tên Service và ClusterIP vẫn giữ nguyên. Controller theo dõi những Pod phù hợp và cập nhật `EndpointSlice`; proxy trong cụm dùng thông tin endpoint để định tuyến. Ứng dụng không cần giữ danh sách IP Pod.

Client có thể dùng DNS để phân giải tên Service, hoặc ứng dụng/proxy có thể đọc `EndpointSlice` khi cần tự chọn backend. Đây là hai cách lấy thông tin, không đồng nghĩa với cùng cách cân bằng tải. Với headless Service, DNS có thể trả địa chỉ của từng Pod; khi đó client phải tự quyết định chọn endpoint và xử lý việc tập địa chỉ thay đổi. Tài liệu Kubernetes mô tả Service như endpoint ổn định, còn EndpointSlice ghi lại các endpoint hiện thuộc service đó.

Một cái tên phân giải được cũng không có nghĩa mỗi kết nối sẽ được chia đều, hay một request nhất định luôn vào cùng Pod. Kết quả phụ thuộc loại Service, proxy mạng, DNS cache, client và chính sách phân phối. Nếu ứng dụng tự hỏi API server để đọc endpoint, ứng dụng còn phải có quyền truy cập, xử lý cập nhật và giới hạn dữ liệu cũ.

## Registry có thể nhận service tự đăng ký khi khởi động

Một runtime service registry (RSR) lưu những service instance đang được công bố để consumer tra cứu khi chạy. Trong mô hình self-registration, mỗi instance đăng ký lúc khởi động, gửi heartbeat định kỳ và yêu cầu gỡ đăng ký khi tắt có kiểm soát. Bản đăng ký có thể kèm URL, tên service, phiên bản, media type, profile, link tới API definition và tag để tìm kiếm. Nếu process crash trước khi unregister, registry cần hết hạn hoặc đánh dấu instance down khi heartbeat quá hạn.

Registry lưu từng instance hoặc cluster đang chạy, không chỉ một dòng đại diện cho tên service. Cùng một service có thể có nhiều instance ở các vùng khác nhau, được ghi trong nhiều registry, hoặc có nhiều phiên bản chạy song song. Consumer cần chọn instance phù hợp với phiên bản và chính sách tương thích; tìm thấy một địa chỉ chưa tự quyết định được nên gọi phiên bản nào.

Registry còn có thể giúp một service tìm dependency của nó. Ví dụ, `computeInterest` có thể tra registry để tìm phiên bản `taxTable` và `federalRates` mà nó cần dùng. Nếu registry có thể được truy cập qua mạng, nên xác thực quyền đăng ký; tag, profile và liên kết tới API definition giúp tìm đúng service nhưng không thay thế việc kiểm tra contract hay quyền gọi.

Hãy phân biệt mô hình này với service membership do control plane quản lý. Trong Kubernetes, ứng dụng thường không tự đăng ký `Pod` vào một RSR như trong recipe của Cookbook: controller theo dõi Pod phù hợp với Service và cập nhật `EndpointSlice`. DNS, registry hoặc EndpointSlice có thể giúp tìm endpoint, nhưng mỗi cái có vòng đời và người cập nhật khác nhau. Đừng triển khai cả self-registration lẫn control-plane registration nếu chưa xác định thành phần nào là nguồn sự thật.

Heartbeat cũng không phải lời hứa rằng request sẽ thành công. Registry chỉ biết tín hiệu còn mới theo ngưỡng timeout đã chọn; một endpoint vẫn có thể hỏng ngay sau lần ping. Unregister lúc shutdown là nỗ lực giảm thời gian endpoint cũ còn được quảng bá, không phải điều kiện bảo đảm vì process có thể crash hoặc mất mạng. Caller vẫn cần deadline, xử lý endpoint stale, retry đúng ngữ nghĩa và xác thực quyền gọi service.

### Application-level và platform-provided discovery đặt trách nhiệm ở hai nơi

| Mô hình | Ai cập nhật registry? | Client tìm và chọn instance thế nào? | Lợi ích và chi phí chính |
| --- | --- | --- | --- |
| Application-level | Instance tự đăng ký; có thể heartbeat hoặc công bố health-check URL | Thư viện phía client hỏi registry, có thể cache danh sách rồi chọn như round-robin hoặc random | Có thể nối service ở nhiều nền tảng; đổi lại cần thư viện phù hợp từng ngôn ngữ/framework và phải vận hành registry |
| Platform-provided | Thành phần registrar của nền tảng đăng ký instance | Client gọi tên service ổn định hoặc VIP; router phía nền tảng tra registry và cân bằng tải | Service và client ít mã discovery, dùng được qua nhiều ngôn ngữ; chỉ áp dụng cho workload mà nền tảng quản lý |

Hai mô hình đặt quyền sở hữu khác nhau. Với application-level discovery, client nhận danh sách endpoint nên phải quyết định cache bao lâu, chọn instance ra sao và xử lý địa chỉ cũ. Với server-side discovery, client gửi tới router; nền tảng chọn backend và chịu trách nhiệm đồng bộ registry. Richardson khuyến nghị dùng discovery do platform cung cấp khi phù hợp, vì service và client không cần thư viện discovery riêng. Điều kiện “khi phù hợp” quan trọng: nếu một phần workload chạy ngoài nền tảng ấy, cơ chế nội bộ của platform có thể không nhìn thấy chúng. Các tên Netflix Eureka, Ribbon và Spring Cloud trong sách là ví dụ theo thời điểm xuất bản, không phải danh sách khuyến nghị hiện hành.

RSR hướng tới **runtime, machine-to-machine discovery**; API catalog và portal thường giúp người hoặc tool tìm API trong lúc thiết kế, tích hợp hay vận hành. Hai lớp có thể liên kết metadata/API definition với instance đang chạy, nhưng catalog không thay registry cập nhật health và địa chỉ, còn registry không thay tài liệu contract. Xem thêm [tài liệu mô tả API và catalog](/vi/notes/go/api-openapi-design-and-reusable-schemas/).

Các ví dụ trong sách cho thấy registry không phải một giao thức duy nhất. Những chi tiết dưới đây mô tả cách chương trình bày chúng ở thời điểm xuất bản; hãy dùng để hiểu các lựa chọn kiến trúc, không xem là bảng xếp hạng hay khuyến nghị sản phẩm hiện hành.

| Ví dụ trong sách | Cơ chế được minh họa | Phần đội ứng dụng vẫn phải hiểu |
| --- | --- | --- |
| ZooKeeper | Một cụm từ ít nhất ba node giữ dữ liệu dạng cây phân cấp; client có thể ghi, đọc và theo dõi thay đổi. Vì đây là dịch vụ coordination đa dụng, nó có thể làm nền cho registry hoặc cấu hình. | Ứng dụng vẫn phải thống nhất cách biểu diễn service và membership, cách client phản ứng với watch, cũng như hành vi khi không còn quorum. Leader election và coordination phân tán khó tự làm đúng; ví dụ trong sách không phải lý do để tự triển khai thuật toán đồng thuận. |
| Consul | Có thể được hỏi qua HTTP API hoặc DNS, bao gồm bản ghi SRV; chương cũng nêu health check. Serf cung cấp cơ chế membership của cụm và phát hiện thành viên rời đi, còn Consul dùng thông tin đó cho discovery và cấu hình. | Endpoint discovery phụ thuộc vào việc đăng ký, health check và trạng thái membership được cập nhật; dữ liệu tra cứu vẫn có thể cũ khi client hoặc mạng chậm nhận thay đổi. |
| Eureka | Registry được truy cập qua REST; client Java của Netflix có thể truy vấn instance rồi phân phối request, ví dụ bằng round-robin. | Client-side discovery chuyển phần chọn instance vào thư viện của client. Hệ Java có thể dùng chung thư viện, còn hệ đa ngôn ngữ cần các client tương thích và phải giữ hành vi của chúng nhất quán. |

Sách còn minh họa tự dựng discovery bằng metadata máy ảo trên AWS: gắn tag như service, environment và version cho instance, rồi truy vấn API của cloud để tìm các instance phù hợp. CLI, dashboard, health endpoint và cảnh báo về thay đổi dependency giúp đội nhìn thấy hệ thống mà mình đang vận hành. Cách này tận dụng nguồn metadata sẵn có, nhưng biến quy ước tag, quyền truy vấn, độ mới của dữ liệu, thông báo thay đổi và việc báo endpoint hỏng thành trách nhiệm của đội. Nếu metadata chỉ được quét định kỳ, client có thể tiếp tục dùng danh sách cũ; nếu quy trình thay đổi dependency không có người nhận, dashboard cũng không tự sửa dữ liệu.

Vì vậy, hãy hỏi ai cập nhật membership, client nhận thay đổi bằng watch hay polling, cache cũ sống bao lâu, và ai chịu trách nhiệm khi nguồn dữ liệu chưa phản ánh instance vừa hỏng. Các bảo đảm về coordination, lease và fencing thuộc [bài quyền sở hữu, lease và fencing](/vi/notes/system-design/ownership-leases-election-and-fencing/).

*Nguồn đọc: Mike Amundsen, **RESTful Web API Patterns and Practices Cookbook**, Ch. 5, Recipe 5.13, PDF pp.244–247. Recipe 5.16 p257 cũng nêu registry như một cách tìm instance dự phòng; retry và fallback được giải thích trong [bài HTTP client](/vi/notes/go/http-clients-deadlines-and-retry-safety/). Đây là pattern self-registration do sách đề xuất; Kubernetes section phía trên mô tả cơ chế control-plane hiện hành.*

## Endpoint được phát hiện vẫn có thể ngừng phục vụ

Discovery trả lời “địa chỉ nào đang được công bố?”, không thể đảm bảo endpoint sẽ khỏe trong toàn bộ thời gian từ lúc lookup tới lúc request tới nơi. Đây là khoảng đua bình thường trong hệ thống phân tán.

Giả sử proxy cạnh `Catalog Service` vừa nhận danh sách gồm `10.2.0.7` và `10.2.0.9`. Pod `.7` sau đó không còn sẵn sàng; Kubernetes cập nhật `EndpointSlice` để proxy ngừng dùng nó cho request mới. Nhưng proxy có thể chưa nhận bản cập nhật, hoặc một TCP connection đã mở vẫn gắn với `.7`. Một request có thể thất bại trước khi proxy thấy `.12` là endpoint thay thế.

| Tình trạng | Kubernetes làm gì? | Điều đó có nghĩa gì với caller? |
| --- | --- | --- |
| Startup chưa hoàn tất | Startup probe trì hoãn việc chạy liveness/readiness cho tới khi ứng dụng khởi động | Đừng kết luận tiến trình hỏng chỉ vì nó chưa sẵn sàng ngay lập tức |
| Container còn chạy nhưng tạm thời chưa nhận traffic | Readiness probe thất bại; Pod được đánh dấu chưa sẵn sàng và bị loại khỏi endpoint Service tương ứng | Ngừng gửi request mới tới Pod, nhưng không nhất thiết phải restart nó |
| Tiến trình bị deadlock hoặc không thể tự phục hồi | Liveness probe thất bại đủ số lần; kubelet restart container được probe | Đây là quyết định restart, không phải cách chữa một database hay service bên ngoài đang mất kết nối |

Một request đang chạy trên connection cũ không tự chuyển sang connection mới khi danh sách endpoint thay đổi. Proxy hoặc client cần phát hiện lỗi, làm mới target theo cơ chế của nó, tạo connection mới và chỉ retry trong deadline còn lại. Retry an toàn phụ thuộc vào operation; đọc `GET` thường dễ lặp hơn một thao tác ghi chưa có idempotency key. Xem [retry và deadline phía HTTP client](/vi/notes/go/http-clients-deadlines-and-retry-safety/).

Readiness cũng không chứng minh toàn bộ nghiệp vụ phía sau đang hoạt động. Nếu readiness phụ thuộc mọi database, cache và service khác, một outage bên ngoài có thể làm cả cụm Pod bị loại khỏi traffic rồi tạo thêm tải cho phần còn lại. Liveness nên chỉ nhắm vào tình trạng tiến trình không thể tự hồi phục, chẳng hạn deadlock; không restart ứng dụng chỉ vì phụ thuộc tạm thời chậm. Đây là lý do discovery, readiness và liveness phải có hợp đồng khác nhau.

## Sidecar thêm một chức năng cạnh ứng dụng

**Sidecar pattern** ghép hai container: container ứng dụng giữ logic cốt lõi; container sidecar bổ sung hoặc cải thiện một khả năng, đôi khi ứng dụng chính không cần biết có helper này. Hai container được xếp lịch và triển khai như một nhóm nguyên tử, chẳng hạn một Pod trong Kubernetes. App và sidecar sống cùng máy, có thể dùng chung hostname/network namespace và những tài nguyên được cấu hình chia sẻ. Nếu bỏ container ứng dụng thì workload không còn chức năng chính; nếu bỏ sidecar thì ứng dụng có thể vẫn chạy nhưng mất phần khả năng mà helper cung cấp.

Cuốn sách mô tả các container trong Pod cùng chia sẻ một số tài nguyên. Với Kubernetes hiện hành, cần nói cụ thể: container trong cùng Pod dùng chung network namespace; filesystem chỉ được chia sẻ qua volume được mount; muốn quan sát tiến trình của container khác thì phải cấu hình PID namespace phù hợp. “Cùng Pod” không tự động làm mọi file hoặc mọi namespace chung.

Kubernetes còn có **native sidecar** với lifecycle riêng: khai báo container phụ trong `initContainers` và đặt `restartPolicy: Always`. Nó chạy tiếp sau giai đoạn khởi tạo; Kubernetes giữ thứ tự khởi động của init container, dừng ứng dụng chính trước rồi mới dừng sidecar. Native sidecar ổn định từ Kubernetes v1.33 và không ngăn một `Job` hoàn tất khi container công việc đã chạy xong. Đây là hành vi cụ thể của Kubernetes, không phải điều kiện để mọi sidecar pattern hoạt động.

Ví dụ HTTPS trong sách bắt đầu từ một web service cũ chỉ nói HTTP, trong khi build system dùng để biên dịch nó đã không còn chạy. Có thể giữ binary và user space Linux cũ trong container trên kernel mới, nhưng port ứng dụng để tự phục vụ HTTPS sẽ tốn công hơn. Nginx sidecar dùng cùng network namespace: nó nhận HTTPS ở địa chỉ bên ngoài của Pod, kết thúc TLS rồi proxy HTTP tới service đang nghe trên `127.0.0.1`. Cách này tránh phải sửa hoặc build lại ứng dụng; đoạn HTTP vẫn chỉ nằm trên loopback nội bộ của nhóm container, nên phạm vi tin cậy phải được hiểu đúng.

Sidecar cũng có thể đưa cấu hình từ API về cho ứng dụng vốn chỉ đọc file. Config manager so sánh cấu hình trong API với file trên volume chung, ghi bản mới rồi báo ứng dụng áp dụng lại. Ứng dụng có thể tự theo dõi file hoặc nhận `SIGHUP`. Nếu nó chỉ đọc file lúc khởi động, sách nêu cả cách gửi `SIGKILL` để orchestrator khởi động lại ứng dụng và đọc cấu hình mới; đây là lựa chọn gây gián đoạn, không phải reload êm. API cấu hình giúp tự động đẩy thay đổi và hỗ trợ rollback dễ hơn so với đăng nhập từng máy, nhưng bản thân sidecar vẫn cần kiểm tra cấu hình lỗi và định nghĩa cách quay lại bản tốt.

| Nhu cầu | Sidecar trong ví dụ sách | Ranh giới cần hiểu |
| --- | --- | --- |
| Bổ sung HTTPS | Proxy như nginx kết thúc TLS rồi gửi nội bộ tới HTTP server ở loopback | Đoạn nội bộ plaintext vẫn cần nằm trong phạm vi tin cậy phù hợp; TLS ở đầu vào không tự bảo vệ mọi đường đi khác |
| Đồng bộ cấu hình | Config manager cập nhật file chung rồi kích hoạt reload | Ứng dụng phải hỗ trợ cách reload đó; phải xác định thứ tự ghi file, xác thực và khôi phục cấu hình lỗi |
| Quan sát process | `topz` dùng PID namespace chung để đọc process và tài nguyên, rồi cung cấp giao diện `/topz` | Quyền xem process mở rộng phạm vi tin cậy; helper vẫn dùng CPU và memory của workload |
| Đồng bộ code | Ví dụ PaaS dùng ứng dụng Node.js với `nodemon`; sidecar chia sẻ file và chạy `git pull`, chờ 10 giây rồi lặp lại | Đây là minh họa cơ chế chia sẻ file và tự reload; không nên coi kéo code trực tiếp lúc runtime là pipeline phát hành an toàn |

Ví dụ `topz` giải quyết vấn đề vận hành theo cách dùng lại được: thay vì yêu cầu mỗi đội viết một endpoint `/topz` hoặc plugin cho từng ngôn ngữ, một container chung có thể nhìn vào PID namespace của ứng dụng và đưa ra giao diện thống nhất. Orchestrator cũng có thể tự thêm helper này cho các workload. Giá phải trả là thêm container và một API ít được tinh chỉnh theo từng ứng dụng; giải pháp viết riêng có thể gọn hoặc nhanh hơn khi workload có yêu cầu hiệu năng đặc biệt.

Lệnh trong sách gắn container `topz` vào PID namespace của ứng dụng rồi mở giao diện ở cổng 8080. Đây là ví dụ Docker của thời điểm xuất bản; image tag bên dưới chỉ minh họa cách truyền cấu hình, không phải khuyến nghị chạy image cũ:

```sh
docker run --pid=container:${APP_ID} \
  -p 8080:8080 brendanburns/topz:db0fa58 \
  /server --addr=0.0.0.0:8080
```

Sau đó mở `http://localhost:8080/topz`; nếu ứng dụng đã dùng cổng 8080 thì đổi cổng của helper. Chi tiết quan trọng là chia sẻ PID namespace phải được yêu cầu rõ ràng; chạy hai container cạnh nhau tự nó không cấp quyền nhìn process.

PaaS minh họa một luồng khác: ứng dụng Node.js dùng `nodemon` để nạp lại khi file đổi, còn sidecar dùng volume chung để đồng bộ repository. Script mẫu trong sách lặp `git pull` rồi `sleep 10`; có thể sửa nó để lấy một branch cụ thể thay vì branch mà `HEAD` đang theo dõi. Mã được cố ý giữ ngắn để dễ đọc; mục đích là làm rõ đường đi từ Git tới filesystem rồi tới app, không phải mô tả cách phát hành code an toàn ngày nay:

```sh
while true; do
  git pull
  sleep 10
done
```

Sidecar hợp khi khả năng bổ sung gắn sát với một instance ứng dụng: cấu hình, chứng thư, log, proxy cục bộ hoặc công cụ vận hành. Nếu nhiều client cần cùng một API bên ngoài, hoặc một chỗ cần ghép business response, hãy so sánh với [gateway/BFF](/vi/notes/system-design/api-gateway-bff-and-composition/) thay vì tự gọi mọi thứ là sidecar.

## Một container dùng lại được vẫn cần hợp đồng rõ

Cuốn sách ví container như một hàm: image là phần thực thi, còn biến môi trường hoặc tham số dòng lệnh là đầu vào. HTTPS sidecar cần biết đường dẫn chứng thư và port của server ứng dụng; config manager cần biết chu kỳ đồng bộ. Cả biến môi trường lẫn tham số dòng lệnh đều dùng được, nhưng sách ưu tiên biến môi trường; entrypoint có thể dùng chúng để tạo `nginx.conf` hoặc cấu hình cho chương trình bên trong. Nếu thiếu những đầu vào cần thiết, cùng một image khó dùng cho nhiều ứng dụng.

Hợp đồng của container rộng hơn danh sách tham số. Nó gồm port nào được mở, file nào được đọc hoặc ghi, API nào container gọi, API nào nó cung cấp, format nào được chấp nhận, tín hiệu reload nào được gửi và đơn vị của từng giá trị. Đổi tên `UPDATE_FREQUENCY` thành `UPDATE_PERIOD` đã có thể làm người dùng cũ không chạy được. Đổi cách nhập từ số giây sang chuỗi có đơn vị như `10 m` cũng phá cấu hình cũ. Ngay cả khi vẫn nhận số không kèm đơn vị, đổi nghĩa của `10` từ 10 giây thành 10 mili giây có thể làm số lần gọi config service tăng mạnh mà chương trình không báo lỗi. Đó vẫn là thay đổi API và hành vi mà người dùng sidecar phải biết.

Dockerfile có thể tự ghi một phần cách image hoạt động. `EXPOSE 8080` không bắt buộc, nhưng là cách tốt để cho biết cổng nào được dùng; comment nên nói dịch vụ nào nghe ở cổng ấy. `ENV PROXY_PORT 8000` vừa đặt mặc định cho tham số vừa có thể được giải thích ngay trong Dockerfile. `LABEL` ghi metadata như đơn vị duy trì, trang web và phiên bản image. Ví dụ trong sách dùng các khóa `org.label-schema.vendor`, `org.label.url` và `org.label-schema.version` theo quy ước **Label Schema** của thời điểm xuất bản; giá trị theo bộ nhãn chung cho phép nhiều công cụ đọc cùng metadata để hiển thị, giám sát hoặc sử dụng image. Nhóm vẫn có thể thêm nhãn riêng khi cần. Những chỉ dẫn này giúp người vận hành khám phá cách dùng; chúng không thay thế tài liệu nêu rõ input, quyền cần thiết, tương tác với dịch vụ ngoài, cách nâng cấp và failure behavior. Cần xác định cả ai phát hành image và ai chịu trách nhiệm tương thích.

Dùng sidecar chung có thể cho nhiều ngôn ngữ cùng một giao diện vận hành và tránh mỗi nhóm tự cài một bản khác nhau. Đổi lại, container chung có thể kém khớp với một ứng dụng đặc thù, tiêu tốn tài nguyên, tăng image và cần thêm quy trình cập nhật. Code tích hợp trực tiếp có thể gọn và nhanh hơn cho một ứng dụng, còn helper riêng dễ tái sử dụng và phát hành độc lập hơn. Chọn theo chi phí vận hành lâu dài, không chỉ theo số dòng code.

Trong Kubernetes hiện hành, restartable sidecar được khai báo như một init container với `restartPolicy: Always`; tính năng này ổn định từ v1.33 và đã có từ v1.28. Đây là cách triển khai cụ thể của Kubernetes, không phải định nghĩa phổ quát của pattern trong cuốn sách xuất bản trước đó. Một sidecar vẫn dùng chung vòng đời Pod và tài nguyên scheduling; probe/readiness của nó có thể tác động tới trạng thái sẵn sàng của Pod.

Tóm lại, sidecar ghép một helper với ứng dụng trên cùng máy để thêm chức năng. Nó đặc biệt hữu ích khi sửa ứng dụng cũ quá tốn kém, nhưng cũng có thể đóng gói tiện ích chung thành container độc lập. Dùng lại tiện ích đó cho nhiều ứng dụng giúp hành vi nhất quán và giảm công xây từng bản riêng; đổi lại, nhóm phải duy trì hợp đồng, quyền hạn và vòng đời của helper. Các chương sau mở rộng cùng ý tưởng container có thể tái sử dụng bằng những vai trò khác như ambassador.

## Ambassador làm trung gian cho request đi ra

**Ambassador** là một proxy cục bộ mà ứng dụng gọi như thể đó là service đích. Proxy nhận request, áp dụng logic kết nối hoặc định tuyến rồi gửi request tới service bên ngoài. Ứng dụng có thể tiếp tục nói một giao thức hoặc địa chỉ ổn định, trong khi ambassador chịu trách nhiệm biết đích hiện tại.

Trong ví dụ Redis, ứng dụng luôn kết nối `localhost:6379`. Twemproxy nhận lệnh, dùng cấu hình hash và danh sách shard để quyết định Redis nào nhận key. Trong ví dụ service broker, ứng dụng luôn kết nối một địa chỉ MySQL cục bộ; ambassador tìm dịch vụ phù hợp với môi trường, chẳng hạn database dạng SaaS ở cloud công cộng hoặc instance do tổ chức tạo trong private cloud.

Luồng của một request có thể đọc như sau: **ứng dụng → địa chỉ local ổn định → ambassador → đích bên ngoài → ambassador trả kết quả cho ứng dụng**. App và proxy được ghép sát nhau, thường chạy cùng một máy hoặc cùng Pod. Vì proxy nằm ngay trên đường đi, app vẫn phụ thuộc vào nó để gọi ra ngoài; nếu proxy chết thì process app có thể còn chạy nhưng lời gọi qua proxy vẫn thất bại. Đổi lại, ứng dụng không cần tự chứa toàn bộ logic chọn đích và proxy có thể được dùng lại cho nhiều ứng dụng.

Một service broker rộng hơn DNS lookup: nó có thể chọn cách cung cấp hoặc kết nối tới dịch vụ theo môi trường. Ngược lại, Kubernetes Service tạo tên logic và endpoint cho workload trong cluster; nó không tự cấp một database managed hay thực hiện toàn bộ quy trình provision dịch vụ.

Trong hình minh họa của sách, ứng dụng luôn mở kết nối tới `localhost:3306`; ambassador hỏi service broker môi trường đang dùng, nhận thông tin dịch vụ MySQL phù hợp rồi kết nối tới instance đó. Nhờ vậy cùng một ứng dụng có thể giữ cấu hình local ổn định khi chuyển giữa cloud công cộng và private cloud. Sách dùng tên *service discovery* cho bước tìm dịch vụ, nhưng ví dụ broker còn có thể liên quan tới việc chọn hoặc tạo dịch vụ; nó không định nghĩa một giao thức broker cụ thể.

Có hai nơi đặt routing logic cho shard. Một dịch vụ phân tán phía server có thể nhận mọi request rồi chuyển tới shard; cách này giảm logic trong client nhưng làm dịch vụ trung tâm phức tạp hơn. Client-side ambassador đặt proxy gần từng ứng dụng; triển khai client phức tạp hơn nhưng service shard đơn giản hơn. Lựa chọn phụ thuộc đội nào sở hữu logic, ứng dụng có dễ sửa hay không và tổ chức muốn vận hành một proxy chung hay nhiều proxy cục bộ.

### HTTP/2 và HTTP/3 giảm chi phí transport, không xóa công việc của API

HTTP/2 giữ một connection bền và multiplex nhiều stream request/response trên đó; HTTP/3 ánh xạ semantics HTTP lên QUIC với multiplexing theo stream. Một proxy chấm dứt hai kết nối có thể thương lượng protocol khác nhau ở mỗi hop, nên “client dùng HTTP/2” không chứng minh đoạn proxy tới service cũng dùng phiên bản đó. Hai phiên bản có thể giảm chi phí kết nối hoặc chờ stream, nhưng không tự xóa dependency tuần tự, payload thừa, query đắt hay quyền kiểm tra ở service. Hãy tối ưu contract và đo toàn flow; xem [các lớp HTTP và connection](/vi/notes/network/http-messages-semantics-and-connections/), [multiplexing và stream HTTP/2](/vi/notes/network/http2-framing-streams-and-flow-control/), [API theo use case](/vi/notes/go/api-capabilities-use-cases-and-resources/) và [ngân sách truy vấn](/vi/notes/go/api-pagination-filtering-sorting-and-limits/) để giảm số lượt gọi và dữ liệu ở đúng lớp.

## Shard proxy chọn nơi lưu key, không tự quản lý dữ liệu

Sharding chia dữ liệu thành các phần rời nhau trên nhiều máy. Proxy có thể tính từ key để chọn shard; ví dụ trong sách khai báo hash function, phân phối consistent-hash và tự loại host lỗi sau giới hạn. Client vẫn gửi lệnh tới cùng một địa chỉ local, còn proxy gửi key tới shard mà cấu hình chỉ định.

Ví dụ Redis trong sách làm rõ hợp đồng này. Một `StatefulSet` tạo ba Redis replica có tên theo ordinal; một headless Service (`clusterIP: None`) cung cấp tên DNS riêng như `sharded-redis-0.redis`. Twemproxy lắng nghe ở `127.0.0.1:6379`, còn cấu hình chỉ ra cách băm key, cách phân phối consistent-hash và danh sách ba shard:

```yaml
redis:
  listen: 127.0.0.1:6379
  hash: fnv1a_64
  distribution: ketama
  auto_eject_hosts: true
  redis: true
  timeout: 400
  server_retry_timeout: 2000
  server_failure_limit: 1
  servers:
    - sharded-redis-0.redis:6379:1
    - sharded-redis-1.redis:6379:1
    - sharded-redis-2.redis:6379:1
```

Điểm cần quan sát là ứng dụng chỉ biết endpoint local; proxy giữ phần cấu hình gắn key với shard. Các trường timeout, loại hash, phân phối và ngưỡng loại host là chính sách vận hành cần hiểu theo phiên bản proxy, không phải cam kết rằng request luôn thành công. Trong ví dụ, cấu hình được đưa vào Pod qua `ConfigMap`, rồi container ứng dụng được đặt cạnh Twemproxy để dùng chung network namespace. Manifest sách dùng API Kubernetes cũ như `apps/v1beta1`; hãy đọc nó để hiểu topology, không chép nguyên thành cấu hình triển khai hiện nay.

Điều đó chỉ giải quyết **routing**. Proxy không tự sao chép dữ liệu, không quyết định cách khôi phục shard và không bảo đảm dữ liệu đã được chuyển khi danh sách shard thay đổi. Nếu tập host hoặc thuật toán phân phối thay đổi, key có thể được ánh xạ sang nơi khác; hệ thống cần kế hoạch migration hoặc cách đọc trong giai đoạn chuyển. Xem thêm [transaction và partitioning phân tán](/vi/notes/database/distributed-transactions-and-partitioning/).

Một proxy có thể loại host sau nhiều lỗi và thử lại sau thời gian cấu hình, nhưng request đã gửi tới host lỗi vẫn có thể thất bại. “Proxy có danh sách host” không đồng nghĩa với “mọi key luôn sẵn sàng”. Cần biết hành vi với lệnh đang chạy, kết nối đang mở, host quay lại và key nằm ở đâu trước khi dùng proxy như thể nó là database cluster hoàn chỉnh.

## Request splitting thử phiên bản mới mà không đổi client

Ambassador cũng có thể chuyển một phần traffic sang phiên bản thử nghiệm. Ví dụ trong sách cấu hình 90% request tới service hiện tại và 10% tới bản thử. IP hashing giúp một địa chỉ IP thường tiếp tục đi cùng một nhánh, tránh người dùng liên tục đổi qua lại giữa hai phiên bản.

Địa chỉ IP không luôn là định danh người dùng: nhiều người có thể dùng chung NAT, còn điện thoại có thể đổi mạng. Nếu cần một người dùng giữ nhóm thử nghiệm ổn định, hãy chọn key gán nhóm phù hợp với mục tiêu và chính sách riêng tư.

Một dạng khác là **shadow traffic**: gửi request tới production và bản thử, nhưng chỉ trả response production cho caller. Cách này cho phiên bản mới xử lý tải gần thật mà chưa để response của nó ảnh hưởng người dùng. Tuy vậy, request vẫn tiêu tốn tài nguyên, có thể chứa dữ liệu nhạy cảm và có thể gây side effect nếu handler ghi dữ liệu. Shadow chỉ phù hợp khi request được lọc, dữ liệu được bảo vệ và thao tác ghi đã bị chặn hoặc đưa vào môi trường cách ly.

Có thể đặt bộ chia traffic trong mỗi Pod hoặc thành service riêng phía trước ứng dụng. Service riêng dễ dùng chung nếu thử nghiệm diễn ra thường xuyên, nhưng cần scale, quan sát và vận hành thêm một thành phần. Ambassador cục bộ có thể phù hợp với thử nghiệm ngắn hoặc client khó sửa; đổi lại cấu hình nằm trên nhiều Pod.

Đoạn cấu hình Nginx của sách cho thấy hai ý chính của một thử nghiệm 90/10:

```nginx
upstream backend {
    ip_hash;
    server web weight=9;
    server experiment;
}

server {
    listen localhost:80;
    location / {
        proxy_pass http://backend;
    }
}
```

`web` là production với trọng số 9; `experiment` dùng trọng số mặc định 1. `ip_hash` cố định lựa chọn dựa trên địa chỉ IP để một client thường không đổi qua lại giữa hai nhánh. Đây là ví dụ cấu hình trong sách, không phải cam kết mọi nhóm nhỏ có đúng tỷ lệ 90/10: phân bố quan sát được còn phụ thuộc tập client và cách Nginx băm địa chỉ. Nếu cần phân nhóm người dùng ổn định, cookie hoặc một experiment key có kiểm soát thường diễn đạt ý định rõ hơn IP.

Hai chế độ thử nghiệm có kết quả khác nhau:

| Chế độ | Request đi tới đâu? | Response nào được trả? | Câu hỏi cần trả lời |
| --- | --- | --- | --- |
| Chia traffic theo tỷ lệ | Một phần request chỉ đi production, phần còn lại đi bản thử | Response của nhánh đã chọn | Ta có chấp nhận một nhóm người dùng nhận hành vi của bản thử không? |
| Shadow/tee | Một bản sao được gửi tới production và bản thử | Chỉ response production; response thử bị bỏ | Có thể phát lại request an toàn mà không tạo side effect hoặc rò dữ liệu không? |

Trong hands-on, Nginx đọc cấu hình từ `ConfigMap` và proxy tới hai Kubernetes Service có tên `web` và `experiment`. Cả hai Service phải tồn tại khi Nginx khởi động; nếu không, Nginx có thể từ chối cấu hình vì không phân giải được upstream. Trang kế tiếp hoàn tất Pod tên `experiment-example`: ứng dụng được đặt trong cùng Pod với ambassador Nginx, còn volume `config-volume` mount ConfigMap `experiment-config` vào `/etc/nginx`.

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: experiment-example
spec:
  containers:
    # Đặt container ứng dụng ở đây để nó gọi Nginx qua localhost:80.
    - name: nginx
      image: nginx
      volumeMounts:
        - name: config-volume
          mountPath: /etc/nginx
  volumes:
    - name: config-volume
      configMap:
        name: experiment-config
```

Danh sách container có thể có thêm ứng dụng hoặc helper khác; ví dụ sách để container ứng dụng ở dạng chỗ trống để người triển khai thêm vào. Vì app và Nginx ở cùng Pod, app có thể gọi listener local của proxy. Đây là lát cắt minh họa cấu hình, không phải một bộ manifest production hoàn chỉnh.

## Adapter chuyển giao diện sang hợp đồng mà consumer cần

**Adapter** nhận một giao diện của ứng dụng rồi chuyển nó thành giao diện mà một consumer chung có thể dùng. Khác với sidecar chỉ thêm một khả năng cạnh app và ambassador chủ yếu trung gian request đi ra, adapter làm rõ phép chuyển đổi: format nào đi vào, nó thành format nào, và semantics nào phải giữ.

Hình 4-1 trong sách vẽ consumer gọi qua một giao diện chung; adapter chuyển yêu cầu đó sang giao diện mà ứng dụng hiện có hiểu. Các ví dụ monitoring và logging cũng dùng adapter nhưng dữ liệu đi theo hướng ngược lại: app hoặc dịch vụ cung cấp dữ liệu theo cách riêng, adapter chuẩn hóa để collector dùng được. Dù hướng dữ liệu nào, adapter thay đổi ranh giới giao tiếp; nó không nên lặng lẽ đổi ý nghĩa nghiệp vụ của dữ liệu.

Nếu đội sở hữu ứng dụng và có thể sửa nó an toàn, đưa giao diện chuẩn vào ứng dụng đôi khi là lựa chọn gọn hơn. Adapter đáng giá hơn khi image do vendor hoặc dự án khác phát hành: fork image rồi liên tục rebase theo bản mới có thể tốn công, còn adapter riêng giữ nguyên image gốc và có thể dùng lại với nhiều ứng dụng. Đổi lại, nhóm vận hành thêm một container và phải giữ tương thích giữa hai giao diện.

| Nguồn hiện có | Consumer cần | Adapter làm gì? |
| --- | --- | --- |
| Redis có metric riêng | Collector như Prometheus đọc một metrics endpoint thống nhất | Đọc metric Redis, chuyển tên và giá trị sang format collector hiểu |
| Ứng dụng ghi log vào file hoặc format riêng | Nền tảng container thu stdout và log có cấu trúc chung | Đọc hoặc chuyển log, thêm cấu trúc cần thiết rồi xuất ra luồng chuẩn |
| Database image không có health endpoint theo workload | Orchestrator gọi một HTTP health contract | Chạy query đại diện rồi trả kết quả qua endpoint được probe gọi |

Trong ví dụ monitoring, sách nhắc các giao diện như syslog, Windows ETW và JMX. Chúng không chỉ khác format; cách giao tiếp cũng khác, chẳng hạn hệ thống đẩy metric ra hay collector chủ động kéo metric về. Một collector chung khó tự hiểu mọi biến thể. Adapter đặt cạnh ứng dụng chuyển giao diện riêng thành endpoint mà collector hỗ trợ; ứng dụng và adapter có thể được nâng cấp độc lập, còn cùng một adapter có thể dùng cho nhiều image.

Redis trong ví dụ không xuất metric theo giao diện Prometheus. Thêm một Redis exporter cạnh container Redis: exporter đọc metric từ Redis ở địa chỉ local rồi phơi endpoint theo format Prometheus; Prometheus thu thập endpoint ấy. Image Redis không cần bị sửa hay build lại. Tách container cũng cho phép nhóm nền tảng duy trì exporter và ứng dụng thay Redis độc lập. Có thể đặt ngân sách CPU/bộ nhớ riêng cho adapter để hạn chế một exporter lỗi gây tranh chấp, nhưng hai container vẫn cùng Pod và vẫn dùng chung năng lực node.

Logging có cùng bài toán chuẩn hóa. Có ứng dụng ghi file, có ứng dụng ghi `stdout`/`stderr`, có hệ thống tách `debug`, `info`, `warning`, `error` ra nhiều nơi; thư viện khác nhau còn có thể mã hóa timestamp và trường có cấu trúc theo cách khác nhau. Adapter có thể chuyển file sang `stdout`, hoặc đọc record rồi chuyển về một schema chung cho log aggregator. Khi chuyển, adapter phải giữ timestamp và ý nghĩa trường; việc gom mọi dòng thành cùng một chuỗi không tự làm chúng tương đương.

Sách dùng Redis `SLOWLOG` làm ví dụ. Lệnh này cho biết các truy vấn gần đây vượt ngưỡng thời gian, nhưng nếu chỉ chờ tới lúc có người vào máy chạy lệnh thì thông tin có thể không còn sẵn khi ta cần điều tra. Một plugin Fluentd đọc danh sách slow query và đưa chúng vào luồng log có thể truy vấn:

```xml
<source>
  type redis_slowlog
  host localhost
  port 6379
  tag redis.slowlog
</source>
```

Vì Fluentd và Redis nằm trong cùng nhóm container, plugin kết nối `localhost:6379`. Ví dụ thứ hai đọc API REST của Apache Storm tại `localhost:8080` rồi chuyển dữ liệu thành chuỗi log có thể truy vấn. Sách minh họa plugin Fluentd bằng `window 600` và `sys 0`; ý nghĩa các trường phụ thuộc plugin và phiên bản cụ thể, nên cần xem tài liệu đúng phiên bản trước khi cấu hình thật.

Các ví dụ này cho thấy adapter có thể gom **metric**, **log** và **health signal** vào giao diện chung mà không buộc mọi ứng dụng sửa cùng một image. Phần đánh đổi là thêm tiến trình cần cấp tài nguyên, cập nhật và giám sát; nếu adapter chỉ phục vụ quan sát, lỗi của nó không nên tự động biến thành lỗi phục vụ request.

Adapter không làm dữ liệu tốt lên chỉ bằng cách chuyển format. Nếu nguồn thiếu timestamp hoặc có ý nghĩa khác, adapter phải xử lý hoặc giữ rõ sự khác biệt. Polling liên tục có thể tạo tải lên database; metric có nhãn không giới hạn có thể làm hệ thống quan sát phình ra. Health query nên đại diện cho khả năng mà ứng dụng cần, nhưng phải rẻ, có giới hạn thời gian và không làm thay đổi dữ liệu.

Health check chỉ kiểm tra tiến trình đang chạy hoặc cổng đang mở có thể bỏ sót lỗi mà ứng dụng gặp khi truy vấn database. Nếu không sở hữu image MySQL, ta có thể để adapter chạy một query kiểm tra rồi cung cấp endpoint HTTP cho orchestrator. Ví dụ Go trong sách nhận user, mật khẩu, tên database, query và cổng lắng nghe qua tham số khởi động; handler chạy query, trả `200 OK` khi thành công và `500` khi query lỗi. Container MySQL được giữ nguyên, còn adapter có thể được chia sẻ và tái sử dụng.

Đó là ví dụ để hiểu pattern, không phải server health production hoàn chỉnh. Query nên được cố định và chỉ đọc, đại diện nhưng nhẹ; không nhận SQL tùy ý từ request bên ngoài. Hãy bảo vệ credential, tránh để bí mật lộ trong tham số process, đặt deadline cho kết nối/query và bảo vệ endpoint health theo ranh giới mạng thích hợp. Nếu lỗi query chỉ phản ánh database chậm tạm thời, readiness có thể ngừng gửi request mới; liveness không nên restart container database chỉ vì một phụ thuộc tạm thời. Chọn probe sai có thể biến tín hiệu kiểm tra thành vòng lặp restart.

Health check cần được nối với mục tiêu đúng. Readiness trả lời “Pod có nên nhận request mới không?”; liveness trả lời “container có cần restart để tự hồi phục không?”; startup probe cho ứng dụng thời gian khởi động. Nếu adapter chỉ thu thập metric bị lỗi, app vẫn có thể phục vụ request; nếu probe readiness phụ thuộc vào adapter health, Pod có thể bị loại khỏi traffic. Hãy chọn failure scope có chủ đích. Kubernetes lưu ý liveness cấu hình sai có thể tạo restart hàng loạt khi tải cao.

## Semantic proxy bọc một service không thể thay đổi

Đôi khi ta cần một chức năng của service hiện có nhưng không thể sửa service đó — chẳng hạn service của bên thứ ba, một giao thức cũ hoặc một hệ thống chưa thể nâng cấp. Service có thể không hỗ trợ hypermedia, dùng media type khác, hoặc gọi cùng một khái niệm bằng từ vựng riêng. **Semantic proxy** tạo một giao diện phù hợp cho consumer rồi chuyển request sang cách service cũ hiểu; response cũng được chuyển lại thành representation mà consumer có thể dùng.

Hãy bắt đầu từ hợp đồng mà consumer cần, rồi xác định từng action có thể ánh xạ sang service gốc như thế nào. Proxy chỉ nên công bố các capability mà hệ thống phía sau thực sự thực hiện được. Nếu không thể ánh xạ rõ một trạng thái hoặc thao tác, hãy báo rõ giới hạn thay vì tạo ra một response trông có vẻ tương đương nhưng mang nghĩa khác.

Cookbook phân biệt ba cách làm:

| Mô hình | Nó chuyển đổi điều gì? | Hợp khi nào? | Cái giá cần tính |
| --- | --- | --- | --- |
| **Enterprise-level proxy (ELP)** | Một tập lớn service liên quan sang một giao diện chung; ví dụ lớp dịch vụ kế toán cũ được tổ chức quanh giao diện REST | Tổ chức đã đầu tư nhiều vào một miền nghiệp vụ và muốn mở một bề mặt truy cập chuẩn | Phải mô hình hóa nhiều action và quy tắc; tốn công, thời gian và nguồn lực. Nếu hệ thống gốc sắp được thay, proxy lớn có thể chỉ sống trong thời gian ngắn |
| **Custom one-off proxy (COP)** | Một nhóm chức năng nhỏ, cụ thể; ví dụ biến thao tác tải file lên FTP thành endpoint REST | Chỉ cần bọc một vài action và muốn triển khai từng phần | Phải giữ tương thích giữa endpoint mới và hành vi của service gốc; bản thân proxy vẫn cần vận hành và theo dõi |
| **Semantic profile proxy (SPP)** | Media type hoặc từ vựng của một miền; ví dụ chuyển XML sang SIREN/Collection+JSON, hoặc ánh xạ `firstName` sang `givenName` | Service hiểu đúng dữ liệu nhưng consumer dùng vocabulary hay representation khác | Chuyển format có thể đơn giản; đổi vocabulary cần hiểu nghĩa trong miền. Mapping mơ hồ hoặc mất thông tin khiến proxy khó thiết kế và kiểm chứng; vocabulary càng hẹp thì phạm vi càng dễ hiểu và xử lý |

Ví dụ COP trong sách bọc một dịch vụ FTP tải file: consumer gửi request HTTP/REST đến giao diện mới; proxy gọi thao tác FTP tương ứng và chuyển kết quả về response mà giao diện công bố. Ví dụ ELP có thể dịch một tập API của hệ thống kế toán đã tồn tại lâu năm. Với SPP, chuyển một cấu trúc XML sang JSON chỉ giải quyết format; thêm form hypermedia hoặc đổi tên field theo vocabulary của miền đòi hỏi hiểu rõ từng khái niệm, không chỉ thay chuỗi.

Dù chọn mô hình nào, nhóm làm proxy vẫn phải xác định vocabulary/domain mà API mới hỗ trợ, công bố tài liệu hợp đồng của API và hiện thực các action bên ngoài bằng các hàm mà service gốc cung cấp. Vì vậy proxy không chỉ là một bộ đổi byte: đó là một interface mới đứng trước implementation cũ. Nó khác service discovery: discovery trả lời “gọi instance nào?”, còn semantic proxy trả lời “consumer gọi theo hợp đồng nào và request/response được dịch ra sao?”.

Proxy phù hợp hơn khi thay đổi service gốc không khả thi hoặc chi phí fork, nâng cấp và bảo trì quá cao. Nếu nhóm sở hữu service và có thể thêm interface trực tiếp mà vẫn giữ rõ semantics, tích hợp thẳng thường tránh được một hop và một bản mapping cần duy trì. Cookbook cũng cảnh báo các proxy dịch qua nhiều vocabulary/protocol có thể thành công việc string manipulation khó mở rộng, nhạy với latency và khó dự đoán chi phí — đặc biệt khi phải diễn giải dữ liệu miền. Hãy giới hạn phạm vi, ghi lại mapping và lỗi không thể dịch, rồi đo tải thực tế trước khi đặt proxy trên đường request có throughput cao.

Cookbook kể hai tình huống proxy đã tồn tại trong thực tế. Tình huống thứ nhất làm “vừa đủ dùng” cho tới khi có một sản phẩm tốt và ổn định hơn thay thế; tác giả cho rằng thay càng sớm càng tốt. Tình huống thứ hai đã chạy nhiều năm nhưng người thiết kế, lập trình ban đầu không còn, và gần như không ai hiểu hoặc dám sửa nó. Đây là mô tả một proxy sống sót, không phải khuyến nghị để ta tạo ra một thành phần bí ẩn như vậy. Khi xây proxy mới, hãy chọn rõ nó là cầu nối tạm có đường rút lui hay một interface dài hạn có owner, mapping, kiểm thử và tài liệu để đội sau còn thay đổi được.

## Chọn pattern theo thứ nó thay đổi và thứ nó có thể làm hỏng

| Pattern | Thay đổi chính | Hợp khi | Nếu thành phần phụ trợ lỗi |
| --- | --- | --- | --- |
| Sidecar | Bổ sung hành vi cạnh một instance app | Cần config, proxy cục bộ, log/metric hoặc helper riêng cho app | Có thể chỉ mất helper, hoặc làm app mất khả năng nhận request nếu helper nằm trên đường bắt buộc |
| Ambassador | Trung gian và chọn đích cho request đi ra | App cần giữ giao diện local trong khi đích, shard hoặc phiên bản thay đổi | Kết nối phụ thuộc proxy có thể dừng dù app process còn chạy |
| Adapter | Chuyển format hoặc interface | Consumer chung cần hiểu nhiều ứng dụng khác nhau | Có thể mất telemetry/health signal; nếu app phụ thuộc adapter thì chức năng đó cũng lỗi |

Ba pattern không tạo ra một ranh giới lỗi hoàn toàn độc lập. Container trong cùng Pod cùng được xếp lịch, chia sẻ network và dùng chung ngân sách tài nguyên Pod. Proxy đặt trên mọi request là một điểm trong đường đi; adapter chết có thể khiến monitoring không còn nhìn thấy ứng dụng. Hãy ghi rõ helper nào là bắt buộc để phục vụ request, helper nào chỉ hỗ trợ quan sát và ai nhận cảnh báo khi nó ngừng hoạt động.

Một câu hỏi thiết kế hữu ích trước khi thêm container là: “Hợp đồng nào đang cần đổi, ai gọi nó, và chuyện gì xảy ra nếu helper dừng lại?” Nếu chưa thể trả lời ba ý đó, pattern có thể đang được thêm chỉ vì nó quen tên.

## Theo một replica khi nó bị thay thế

Giả sử `Catalog API` gọi qua ambassador cục bộ. Ambassador đang giữ tập endpoint của Service gồm `10.2.0.7` và `10.2.0.9`; mỗi request đọc được định tuyến tới một endpoint.

| Thời điểm | Sự kiện | Điều mà ứng dụng/proxy biết |
| --- | --- | --- |
| T0 | Request đọc sản phẩm bắt đầu trên connection tới `10.2.0.7` | Địa chỉ còn trong danh sách proxy; request đã gửi đi |
| T1 | Pod `.7` không còn Ready và bị thay bằng `.12` | Readiness không chuyển connection đang mở sang Pod khác |
| T2 | Control plane cập nhật EndpointSlice; ambassador chưa nhận được bản cập nhật | Request tiếp theo có thể vẫn thử `.7` và gặp reset hoặc timeout |
| T3 | Ambassador đọc danh sách mới và tạo connection tới `.12` | Request đọc có thể được thử lại nếu deadline còn và thao tác an toàn để lặp |

Tại T2, Service name chưa đổi, nhưng proxy vẫn có thể giữ thông tin cũ trong một khoảng thời gian. Discovery giảm việc phải cấu hình từng IP bằng tay; nó không loại bỏ timeout, connection reset hoặc thời gian cập nhật. Endpoint mới cũng chỉ cho biết nó được công bố theo chính sách hiện tại, không hứa rằng request tiếp theo chắc chắn thành công.

Nếu request là một lệnh tạo đơn, không được gửi lại chỉ vì connection bị reset: server có thể đã ghi đơn rồi nhưng response chưa về. Khi đó cần idempotency key hoặc kiểm tra trạng thái operation trước khi lặp. Nếu chỉ đọc một sản phẩm, retry có thể hợp lý hơn, nhưng vẫn cần deadline, giới hạn số lần và quan sát số endpoint stale.

**Câu hỏi vận dụng:** Nếu `/healthz` của container trả lỗi một lần khi database chậm, nên để probe nào xử lý và vì sao?

**Giải thích:** Nếu container vẫn chạy nhưng tạm thời không nên nhận request, readiness có thể đánh dấu Pod chưa sẵn sàng; kubelet tiếp tục chạy container và probe lại. Liveness chỉ nên restart khi tiến trình bị mắc kẹt theo điều kiện đã chọn. Restart mọi replica vì database chậm có thể làm giảm năng lực còn lại và làm sự cố lan rộng. Nếu process còn đang khởi tạo lâu, startup probe có thể trì hoãn hai loại probe kia.

## Tự kiểm tra

1. Ứng dụng và sidecar ở cùng Pod. Ứng dụng có thể đọc file cấu hình do sidecar ghi mà không mount volume không?
2. Một Kubernetes Service DNS trả về tên ổn định. Điều đó có chứng minh endpoint sau tên đang khỏe không?
3. Shard proxy loại một Redis host bị lỗi. Điều đó có tự chứng minh key của host ấy đã được chuyển sang shard khác không?
4. Khi nào nên dùng adapter thay vì sửa image của ứng dụng? Điều kiện nào có thể làm quyết định đổi?

**Gợi ý trả lời:**

1. Không. Chúng chia sẻ network namespace nhưng file chỉ được chia sẻ khi cấu hình volume hoặc một cơ chế chia sẻ tương ứng.
2. Không. Tên ổn định giúp tìm service; readiness, trạng thái endpoint, kết nối thực tế và xử lý lỗi là các vấn đề riêng.
3. Không. Proxy có thể ngừng gửi request mới tới host, nhưng routing không tự sao chép hoặc di chuyển dữ liệu. Cần biết chính sách migration và nơi key thực sự đang nằm.
4. Adapter hợp khi ta không sở hữu image gốc hoặc muốn dùng lại một phép chuyển đổi với nhiều app. Nếu ta sở hữu app và tích hợp trực tiếp đơn giản hơn, ít tốn tài nguyên hơn và giữ semantics rõ hơn, sửa app có thể là lựa chọn tốt hơn.

## Đọc tiếp

- [Giao tiếp service và hợp đồng](/vi/notes/system-design/service-communication-and-contract-boundaries/) để phân biệt discovery, request failure, retry và trách nhiệm caller/provider.
- [API gateway, BFF và API composition](/vi/notes/system-design/api-gateway-bff-and-composition/) để so sánh proxy hướng client với các helper cho traffic hướng service.
- [HTTP client, deadline và retry an toàn](/vi/notes/go/http-clients-deadlines-and-retry-safety/) để xử lý connection lỗi mà không lặp side effect ngoài ý muốn.
- [Transaction và partitioning phân tán](/vi/notes/database/distributed-transactions-and-partitioning/) để hiểu shard placement rộng hơn việc route request.

## Nguồn và phạm vi

- *Designing Distributed Systems*, Chương 2, physical PDF pp.26–35: sidecar topology, HTTPS, config sync, monitoring, Git synchronization example, reusability, container parameters, API stability và documentation.
- *Designing Distributed Systems*, Chương 3, physical PDF pp.36–45: ambassador, sharded Redis, service broker, request splitting và shadow traffic.
- *Designing Distributed Systems*, Chương 4, physical PDF pp.46–54, và phần mở đầu Phần II ở pp.56–58: interface adapter, monitoring, log normalization, database health và bước chuyển từ pattern trên một máy sang hệ thống nhiều node. W136 chỉ dùng phần microservice như bối cảnh; phân tích lợi ích và chi phí được đưa vào case study kiến trúc. P.55 và p.59 để trống; p.60 mở Chương 5.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chương 5, Recipe 5.17, physical PDF pp.262–267: lý do bọc service không tuân thủ giao diện mong muốn; ELP, COP và SPP; dịch request/response, vocabulary, ví dụ tải file FTP qua REST, phạm vi vocabulary, chi phí latency/throughput và hai kiểu vòng đời proxy. R0259 đọc pp.262–266; R0267 đọc p267; p268 là trang trắng.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chương 3, mục 3.2.4, PDF pp.110–115: p.110 nêu địa chỉ instance thay đổi; pp.111–115 trình bày registry, self-registration/client-side discovery và third-party registration/server-side discovery cùng đánh đổi về thư viện, vận hành registry và phạm vi nền tảng. Ví dụ sản phẩm phản ánh bối cảnh xuất bản của sách.
- Huseyin Babal, *gRPC Microservices in Go*, Chương 2, PDF pp.39–40: so sánh client-side discovery qua registry với server-side discovery qua load balancer; tên Kubernetes Service là ví dụ phân giải, không phải bằng chứng về health.
- Sam Newman, *Building Microservices*, Chương 11, PDF pp.257–263: DNS và caching, dynamic service registries, các ví dụ ZooKeeper/Consul/Eureka, registry tự dựng, service catalog cho con người và tài liệu API. Các so sánh sản phẩm được giữ trong bối cảnh xuất bản của sách.
- *The Design of Web APIs, Second Edition*, Chương 13 §13.2.1, PDF pp.343–344: persistence và multiplexing khác nhau giữa HTTP/1.1 với các phiên bản mới hơn; lợi ích vận chuyển không loại bỏ số operation, dữ liệu hay chi phí phía server.
- [RFC 9113 — HTTP/2](https://www.rfc-editor.org/rfc/rfc9113.html) và [RFC 9114 — HTTP/3](https://www.rfc-editor.org/rfc/rfc9114.html): semantics stream, multiplexing và giới hạn của tối ưu ở một hop.
- [Kubernetes Sidecar Containers](https://kubernetes.io/docs/concepts/workloads/pods/sidecar-containers/), [Service](https://kubernetes.io/docs/concepts/services-networking/service/), [EndpointSlices](https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/) và [startup, liveness, readiness probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/), đối chiếu ngày 28/11/2026. Native sidecar ổn định từ v1.33; phần mô tả pattern trong sách vẫn được giữ độc lập với lifecycle cụ thể của Kubernetes.

Các tên Twemproxy, Fluentd, `topz` và cấu hình trong sách là ví dụ của thời điểm xuất bản. Bài dùng chúng để giải thích ranh giới pattern, không xem chúng là danh sách công cụ hiện hành hay cấu hình có thể đưa thẳng vào production.

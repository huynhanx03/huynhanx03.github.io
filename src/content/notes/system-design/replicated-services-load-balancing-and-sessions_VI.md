---
title: "Nhiều replica: cân bằng tải, sức khỏe và session"
category: "System Design"
tags: ["system-design", "replicas", "load-balancing", "sessions", "availability", "kubernetes"]
description: "Theo request qua nhiều instance, hiểu replica ứng dụng khác replica dữ liệu ra sao, health check quyết định gì và vì sao sticky session không cứu được state khi instance chết."
updated: 2026-11-28
translationKey: "system-design/replicated-services-load-balancing-and-sessions"
draft: false
---

Một cửa hàng trực tuyến có ba instance chạy cùng ứng dụng: A, B và C. Người dùng đăng nhập vào A. Ứng dụng để giỏ hàng tạm và trạng thái đăng nhập trong bộ nhớ của A. Khi request kế tiếp cũng đến A, trang vẫn hoạt động. Sau đó A bị treo. Load balancer ngừng gửi request mới đến A và chuyển người dùng sang B. B có cùng mã nguồn, nhưng bộ nhớ của B không có session mà A đang giữ.

Cụm ứng dụng vẫn có thể nhận request; session của người dùng thì chưa chắc còn. Ta cần tách ba câu hỏi: có instance nào phục vụ không, request được đưa tới instance nào, và trạng thái mà request cần được lưu ở đâu. Tăng số instance giúp trả lời câu đầu tiên. Nó không tự giải quyết hai câu sau.

## 1. Vì sao chạy nhiều instance?

Một instance chỉ có hữu hạn CPU, bộ nhớ, kết nối và thời gian xử lý. Nếu lưu lượng tăng, ta có thể chạy nhiều bản sao của cùng ứng dụng rồi chia request cho chúng. Đây là **replica ứng dụng**: một process hoặc container có thể phục vụ cùng loại request như những bản khác.

Nhiều replica có thể xử lý thêm request đồng thời, duy trì một phần năng lực khi một instance hỏng, và cho phép thay từng instance khi nâng cấp. Lợi ích này chỉ xuất hiện nếu tải có thể chia được và các dependency còn chịu được số request tăng thêm.

*Designing Distributed Systems* dùng phép tính availability để cho thấy vì sao một instance đơn lẻ khó đáp ứng mục tiêu khi thường xuyên được thay phiên bản: 99,9% availability tương ứng tối đa khoảng 1,44 phút gián đoạn trong một ngày. Nếu mỗi giờ đều có một lần deploy gây gián đoạn, phần downtime trung bình chỉ còn 3,6 giây mỗi giờ trong cùng giả định đo. Hai replica qua load balancer có thể giữ đường phục vụ trong lúc thay từng bản, nhưng con số replica không tự bảo đảm mục tiêu đó: hai bản vẫn có thể cùng mất vì chung máy, dependency hoặc cấu hình lỗi.

Một cách khác là **scale up**: chuyển service sang máy có CPU hoặc I/O mạnh hơn. Cách này có thể tăng throughput hoặc giảm latency nhanh nếu phần mềm tận dụng được tài nguyên mới, nhưng máy lớn thường đắt và code không song song tốt có thể không dùng hết số core. Một máy lớn vẫn là một failure domain; scale up không thay thế replica. **Scale out** thêm instance để chia tải và chịu lỗi máy, nhưng chỉ hiệu quả khi request có thể phân chia, dependency còn capacity và các bản sao không cùng phụ thuộc vào một máy hoặc rack.

Ba instance trên cùng một máy vẫn có thể mất cùng lúc khi máy đó hỏng. Ba web server cũng không tăng được thông lượng nếu tất cả request chờ một database đã quá tải. Nếu session chỉ nằm trong RAM của một replica, cùng một người dùng có thể thấy kết quả khác nhau tùy request rơi vào đâu.

Vì vậy, “chạy ba bản” mới là bước tạo dư địa. Ta còn phải xác định đường đi của request, vị trí của state và phạm vi lỗi mà các bản sao thật sự tách biệt.

## 2. Từ replica có thể chỉ hai bản sao khác nhau

Trong ứng dụng, replica thường là nhiều instance chạy cùng code. Trong database, replica thường là một máy giữ bản dữ liệu đồng bộ với máy khác. Hai ý liên quan nhưng không thay thế nhau.

| Bản sao | Bản sao cái gì? | Một instance chết thì điều gì có thể còn? |
| --- | --- | --- |
| Replica ứng dụng | Code, cấu hình và khả năng xử lý request | Instance khác vẫn có thể nhận request mới |
| Replica dữ liệu | Bản dữ liệu hoặc log thay đổi của database | Bản khác có thể phục vụ theo topology replication |
| Bản session dùng chung | Trạng thái phiên nhiều instance cùng truy cập | Session còn nếu kho và cơ chế phục hồi đáp ứng yêu cầu |
| Backup | Snapshot hoặc lịch sử để khôi phục về trước | Có thể phục hồi dữ liệu bị xóa nhầm; không nhất thiết phục vụ request ngay |

Ba container cùng image không tạo ra ba bản dữ liệu. Một database có read replica cũng không tự biến ba web server thành stateless. Khi nói “hệ thống có replica”, hãy nêu rõ replica của ứng dụng, session hay dữ liệu.

## 3. Request cần một địa chỉ ổn định

Client thường không nên lưu IP của từng replica. Instance có thể được tạo, thay thế hoặc chuyển máy khi hệ thống đang chạy. Thay vào đó, client gọi một địa chỉ dịch vụ ổn định; DNS, proxy hoặc load balancer dẫn request qua các tầng đến backend đủ điều kiện nhận traffic.

~~~text
Trình duyệt
    │ HTTPS
    ▼
DNS → địa chỉ công khai → load balancer / ingress
                              │
                              ▼
                         Service endpoint
                              │
                  ┌───────────┼───────────┐
                  ▼           ▼           ▼
               App A        App B        App C
                  │           │           │
                  └──── session store ────┘
                              │
                         database owner
~~~

Sơ đồ có thể có ít hoặc nhiều tầng. Load balancer công khai có thể phân phối đến proxy trong cluster; Service nội bộ lại chọn một Pod. Mỗi tầng có thể có danh sách backend và chính sách riêng. Khi debug, hãy xác định tầng nào trả lỗi, tầng nào còn gửi request đến instance cũ, và client đang giữ kết nối nào.

Địa chỉ dịch vụ tách tên client gọi khỏi vị trí vật lý của instance. Nó không đảm bảo các tầng cập nhật danh sách backend cùng lúc. DNS có thể bị cache, kết nối keep-alive có thể còn mở, hoặc control plane cần thời gian để cập nhật endpoint. Vì vậy, một vài request vẫn có thể thất bại sau khi instance bắt đầu hỏng.

## 4. Load balancer chọn backend cho request

Bộ cân bằng tải (*load balancer*) chọn một backend cho mỗi kết nối hoặc request, tùy nó hoạt động ở tầng mạng hay tầng ứng dụng. Một số chính sách thường gặp:

- **Round robin:** lần lượt chọn A, B, C. Dễ hiểu, nhưng số request bằng nhau không có nghĩa tải bằng nhau nếu request nặng nhẹ khác nhau.
- **Ít kết nối hoặc ít request đang xử lý nhất:** có thể hợp hơn khi thời gian xử lý biến động, nhưng bộ cân bằng tải phải có dữ liệu đủ mới về trạng thái bận.
- **Weighted routing:** cho instance hoặc vùng có năng lực lớn hơn nhận tỷ trọng traffic cao hơn; cấu hình sai có thể làm một nhóm quá tải.
- **Hash theo khóa:** chọn backend dựa trên client, tenant hoặc một khóa khác. Khi backend biến mất, ánh xạ phải đổi.

Load balancer tầng 4 thường thấy IP và cổng kết nối. Proxy tầng 7 hiểu thêm HTTP, host, path, header hoặc cookie. Hiểu request cho phép đặt chính sách chi tiết hơn, nhưng thêm cấu hình, chi phí xử lý và một thành phần cần theo dõi.

Hình 5-8 trong *Designing Distributed Systems* cho thấy một đường nhiều tầng: client mở HTTPS tới Nginx; Nginx kết thúc TLS rồi chuyển request qua HTTP tới Varnish; cache miss mới đi tiếp qua Service tới các replica ứng dụng. Hình còn vẽ một đường HTTP riêng từ client tới Varnish, bỏ qua Nginx TLS edge. Vì vậy, HTTPS không phải đường vào duy nhất của topology mẫu; thiết kế thật cần quyết định rõ có cho phép đường HTTP đó hay không. Cấu hình Nginx của ví dụ chuyển tiếp `Host`, `X-Forwarded-For`, `X-Forwarded-Proto` và `X-Real-IP`, trong đó `X-Forwarded-For` dùng `$proxy_add_x_forwarded_for`. Tài liệu NGINX hiện hành định nghĩa biến đó là header `X-Forwarded-For` đầu vào cộng với địa chỉ peer mà Nginx thật sự thấy ở cuối chuỗi. Phần header đã có thể do caller gửi, nên đừng lấy tùy ý một địa chỉ trong chuỗi làm danh tính: chỉ xử lý forwarded header từ proxy thuộc danh sách tin cậy và áp dụng đúng cấu hình real-IP cho topology. Những header này là thông tin do proxy khai báo, không tự chứng minh danh tính client. Đây là sơ đồ và manifest thuộc thời điểm xuất bản của sách, không phải cấu hình triển khai hiện hành. Xem [proxy module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) và [real-IP module](https://nginx.org/en/docs/http/ngx_http_realip_module.html) của NGINX.

Ví dụ scale-out ở Chương 11 *Building Microservices* đặt một load balancer trước nhiều instance customer service. Client chỉ gọi endpoint ổn định; bộ cân bằng tải phân phối request, bỏ instance không còn khỏe và có thể đưa nó trở lại khi phục hồi. Figures 11-4 và 11-5 trên pp.239–240 minh họa cách đó cùng với TLS termination và VLAN. Sách cũng nhắc rằng thiết bị load balancer phần cứng có thể trở thành điểm lỗi đơn; cấu hình cần được lưu trong version control và áp dụng tự động. Một cách triển khai tác giả đề xuất là đặt software load balancer sau appliance phần cứng để đội ứng dụng thay đổi routing dễ hơn. Lớp phần cứng ngoài cùng vẫn là dependency cần dự phòng và vận hành như một failure domain. Thêm app instance không nhân bản database: nếu tất cả instance vẫn phụ thuộc một máy database, tầng dữ liệu đó vẫn là điểm lỗi đơn.

Load balancer cũng có thể kết thúc HTTPS: nó giải mã request rồi chuyển tiếp tới backend. Từ đó, chặng proxy → backend là một ranh giới tin cậy riêng; nếu dùng HTTP bên trong thì cần giới hạn ai có thể truy cập mạng đó, còn mã hóa lại bằng TLS bảo vệ cả chặng tiếp theo. VLAN có thể hạn chế đường vào backend nhưng bản thân nó không mã hóa dữ liệu. Cấu hình load balancer nên được quản lý như cấu hình service và áp dụng tự động; nếu load balancer là một thiết bị đơn lẻ thì chính nó vẫn là điểm lỗi đơn. Xem thêm [ranh giới tin cậy của TLS](/vi/notes/network/tls-handshake-record-protocol/).

Không thuật toán nào làm hệ thống nhanh hơn nếu nút thắt nằm ở database, API phụ thuộc hay giới hạn kết nối. Mục tiêu là phân phối request trong phạm vi năng lực đo được, đồng thời giữ headroom cho lúc một instance hỏng. Độ nặng và thời gian xử lý quan trọng hơn số request mỗi instance nhận có bằng nhau tuyệt đối hay không.

## 5. Đang chạy và sẵn sàng nhận request là hai việc

Một process có thể tồn tại nhưng chưa phục vụ được. Nó có thể đang tải cấu hình, khởi động cache, mở kết nối database hoặc phục hồi dữ liệu cục bộ. Nếu endpoint đưa traffic vào ngay khi container vừa được tạo, người dùng có thể gặp lỗi trong lúc ứng dụng vẫn đang khởi tạo bình thường.

| Probe | Câu hỏi | Hành động thường gắn với kết quả thất bại |
| --- | --- | --- |
| Startup | Ứng dụng đã qua giai đoạn khởi động chưa? | Nếu quá ngưỡng cho phép, restart theo policy |
| Readiness | Instance có thể nhận request phù hợp ngay lúc này không? | Tạm ngừng đưa instance vào endpoint phục vụ |
| Liveness | Process có mắc kẹt đến mức restart có thể giúp nó tiến lên không? | Restart container theo restart policy |

Readiness không nhất thiết giống liveness. Nếu một API phụ thuộc tạm ngừng, instance có thể không sẵn sàng phục vụ loại request đó; restart process không làm API kia hoạt động lại. Ngược lại, process deadlock có thể cần restart dù dependency bên ngoài khỏe.

Nếu không có readiness probe, nền tảng có thể coi Pod sẵn sàng trước khi ứng dụng thật sự hoàn tất khởi tạo. Nếu liveness kiểm tra mọi dependency mạng, một sự cố dependency có thể khiến cả cụm ứng dụng liên tục restart. Endpoint liveness nên phản ánh lỗi nội bộ mà restart có cơ hội sửa; readiness nên phản ánh khả năng tiếp nhận traffic theo hợp đồng ứng dụng.

Ví dụ trong sách là một dictionary server bắt đầu mở cổng HTTP trước khi tải xong từ điển khoảng 8 MB. Process đã chạy, nhưng endpoint `GET /ready` chỉ báo ready sau khi dữ liệu khởi tạo xong. Probe này giúp load balancer tránh đưa request vào một replica đang sống nhưng chưa sẵn sàng phục vụ.

## 6. Health check không nhìn thấy sự thật tức thời

Probe chạy theo chu kỳ và cần đạt số lần lỗi đã cấu hình trước khi hành động. Sau đó, trạng thái Pod còn phải lan tới EndpointSlice, proxy và load balancer liên quan. Trong thời gian đó, một request vẫn có thể đến instance đang lỗi.

Một probe quá nhạy có thể loại một instance khỏe nhưng đang chậm vì tải tăng ngắn hạn. Nếu nhiều instance bị loại cùng lúc, tải dồn sang những bản còn lại. Liveness cấu hình kém có thể tạo vòng lặp: tải cao làm health endpoint trễ, probe thất bại, process bị restart, năng lực giảm thêm, rồi các process khác cũng quá tải.

Probe chỉ quan sát điều kiện mà endpoint kiểm tra. Nó không chứng minh mọi request nghiệp vụ đều thành công. Kết quả cũng có độ trễ do chu kỳ kiểm tra, ngưỡng thất bại và thời gian cập nhật backend. Giữ probe rẻ và ổn định; nếu mỗi lần kiểm tra gọi hàng loạt dịch vụ hoặc chạy query nặng, probe có thể làm hệ thống bận thêm.

Readiness có nghĩa “tạm đừng cấp request mới cho tôi”, không có nghĩa “hãy chuyển bộ nhớ của tôi sang máy khác”. Routing và phục hồi state là hai công việc riêng.

## 7. Session không đồng nghĩa với kết nối mạng

Trình duyệt có thể mở nhiều kết nối TCP, đóng tab, đổi mạng hoặc tải lại trang. Session ứng dụng là khái niệm ở tầng ứng dụng: server nhận diện người dùng đã đăng nhập, giỏ hàng tạm hoặc quy trình đang làm dở.

Cookie thường chỉ mang một mã session hoặc token để client gửi lại. Nếu cookie mang mã session_id=K7, server vẫn phải tìm trạng thái tương ứng ở đâu đó. Cookie không chứng minh state nằm trên mọi replica. HTTP keep-alive cũng không đảm bảo request tiếp theo sẽ đến cùng process; proxy có thể mở kết nối mới hoặc phân phối kết nối khác.

Hãy xác định state nào đang được giữ:

- Trạng thái đăng nhập và quyền truy cập.
- Giỏ hàng chưa trở thành đơn hàng.
- Tiến độ biểu mẫu nhiều bước.
- Kết quả tạm của một request dài.
- Dữ liệu nghiệp vụ đã commit như đơn hàng hoặc thanh toán.

Mỗi loại có yêu cầu khác nhau về thời gian sống, khả năng phục hồi, riêng tư và mức chấp nhận mất dữ liệu. Gom tất cả thành “session” dễ khiến ta chọn sai nơi lưu.

## 8. Sticky session ghim đường đi, không nhân bản state

**Sticky session** hay **session affinity** cố gắng gửi request của cùng client về cùng backend trong một khoảng thời gian. Nếu A giữ session trong RAM, affinity có thể giúp request tiếp theo quay lại A.

Cách định tuyến có thể dựa trên IP nguồn, cookie do proxy tạo hoặc hash trên một khóa. Những phương án này khác nhau:

- Affinity theo IP dễ cấu hình ở một số load balancer và Kubernetes Service, nhưng đó là IP mà tầng routing nhìn thấy. Nhiều người dùng sau cùng NAT có thể trông như một client; IP của người dùng cũng có thể đổi khi họ chuyển mạng.
- Cookie affinity có thể giữ lựa chọn backend qua nhiều kết nối tốt hơn khi địa chỉ client không ổn định. Proxy cần phát, đọc và cập nhật cookie; cookie vẫn không chứa hay sao lưu RAM của server.
- Consistent hashing hạn chế số client phải đổi backend khi danh sách instance thay đổi. Nó giảm lượng ánh xạ bị xáo trộn, nhưng không lấy lại bộ nhớ của instance đã hỏng.

Proxy ở giữa client và ứng dụng làm thay đổi địa chỉ nguồn mà tầng routing phía sau nhìn thấy. Trong topology cache proxy của sách, load balancer trước các web replica nhìn thấy IP của cache proxy; nếu affinity dựa vào source IP, nhiều người dùng đi qua cùng proxy có thể bị dồn về một web replica. Dùng cookie hoặc một HTTP header đã được chuyển tiếp qua ranh giới proxy đáng tin cậy để giữ nhận diện request; không coi IP của proxy là IP riêng của từng người dùng.

Affinity có thể giảm việc chuyển state hoặc tận dụng cache cục bộ. Đổi lại, một backend nóng có thể nhận nhiều người dùng hơn dự kiến; khi backend rời cụm, người dùng chuyển đi nhưng state cục bộ không đi cùng. Sticky session là chính sách **request đi đâu**, không phải chính sách **state được giữ bền ở đâu**.

## 9. Lần theo một phiên khi replica hỏng

Giả sử người dùng đang điền địa chỉ nhận hàng. Giỏ tạm cart-41 và bước hiện tại của biểu mẫu chỉ có trong bộ nhớ A. Cookie affinity đưa request đến A. A đang xử lý POST /checkout thì process dừng.

| Thời điểm | Sự kiện | Điều client hoặc hệ thống biết |
| --- | --- | --- |
| t0 | A nhận request và đọc cart-41 từ RAM | A có state; B và C chưa có bản đó |
| t1 | A bắt đầu ghi đơn vào database | Chưa biết thao tác đã commit chưa |
| t2 | A dừng trước hoặc sau commit; phản hồi không tới trình duyệt | Client chỉ biết đã hết thời gian chờ |
| t3 | Probe lỗi đủ số lần; endpoint A chuyển sang không sẵn sàng | Control plane bắt đầu ngừng cấp request mới cho A |
| t4 | Request tiếp theo được gửi tới B | B có code và cấu hình nhưng không có session trong RAM A |
| t5 | B tìm session bằng cart-41 | Nếu không có kho state chung, B không thể tự phục hồi giỏ |

Có hai kết quả độc lập. Session trong RAM A có thể mất. Đồng thời, lệnh tạo đơn có thể đã commit dù client không nhận phản hồi. Nếu trình duyệt gửi lại POST ngay, server cần cách nhận ra đây là cùng thao tác hay thao tác mới. Bài [Lỗi phân tán, đồng hồ và các bảo đảm của hệ thống](/vi/notes/system-design/distributed-failures-clocks-and-guarantees/) giải thích vì sao timeout không nói commit đã xảy ra hay chưa.

Ta có thể cho request tiếp theo tiếp tục bằng cách lưu state ngoài process hoặc thiết kế API để truy vấn lại dữ liệu đã commit. Nhưng đó là thay đổi về nơi lưu và hợp đồng state; chỉ đổi backend trong danh sách không làm được việc đó.

## 10. Chọn nơi lưu state theo điều cần bảo vệ

| Cách lưu | Nếu process chết thì sao? | Đánh đổi cần kiểm tra |
| --- | --- | --- |
| RAM của một instance | Mất khi instance/máy mất; affinity chỉ tăng khả năng quay lại đúng bản khi nó còn sống | Nhanh và rẻ; failover mất state, deploy và scale phức tạp |
| Kho session dùng chung | Instance khác có thể tra cùng session ID | Thêm network dependency; cần TTL, kiểm soát truy cập, dung lượng và phương án khi kho hỏng |
| Token tự chứa có chữ ký | Server khác có thể xác minh claims mà không tra RAM instance | Thu hồi sớm khó hơn, token lớn hơn; không hợp state thay đổi liên tục |
| Database nghiệp vụ | State đã commit có thể tồn tại qua thay instance theo contract lưu trữ | Cần transaction, schema và quy tắc xóa/giữ; đọc có thể từ replica chậm |
| Storage bền gắn với một replica | Có thể còn sau khi process restart, tùy storage và cách mount | Replica khác chưa chắc thấy dữ liệu; thêm ràng buộc placement |

“Kho session dùng chung” chỉ có nghĩa nhiều app instance truy cập cùng một nơi. Độ bền vẫn phụ thuộc cách kho đó ghi đĩa, sao chép, failover và phục hồi. Nếu kho là một node đơn, nó thành dependency chung mới. Nếu replication bất đồng bộ, failover có thể thiếu cập nhật gần nhất. Không gọi state “được bảo vệ” trước khi xác định mô hình lỗi và bảo đảm của nơi lưu.

Cũng phân biệt session tạm với dữ liệu người dùng tin là đã lưu. Nếu giỏ hàng phải còn sau đăng xuất hoặc đổi thiết bị, đó có thể là dữ liệu tài khoản trong database, không chỉ là session. Nếu đơn hàng đã xác nhận, state đơn hàng phải thuộc service quản lý đơn hàng. Bài [Data Ownership và Shared Database](/vi/notes/system-design/service-data-ownership-and-shared-databases/) giải thích quyền quyết định dữ liệu nghiệp vụ.

## 11. Hợp đồng của session phải trả lời những câu hỏi cụ thể

Một thiết kế có thể bắt đầu bằng session ID ngẫu nhiên khó đoán do server tạo. Trình duyệt gửi lại ID qua cookie có cờ bảo mật phù hợp. Server tra session trong store dùng chung, kiểm tra hết hạn và quyền trước khi xử lý. Khi đăng nhập hoặc quyền thay đổi, server có thể xoay vòng session ID để mã cũ không dùng lâu hơn phạm vi cần thiết.

Hãy quyết định:

- **Thời gian sống:** hết hạn sau bao lâu không hoạt động? Có giới hạn tuyệt đối từ lúc tạo không?
- **Thu hồi:** đăng xuất có xóa session phía server không? Cookie bị đánh cắp còn dùng được bao lâu?
- **Đồng thời:** hai request cùng sửa session thì ghép, ghi đè hay đồng bộ theo cách nào?
- **Kích thước:** có giới hạn để client không tạo session quá lớn không?
- **Bảo mật:** cookie có dùng Secure, HttpOnly, SameSite phù hợp với luồng đăng nhập không? Nếu trình duyệt tự gửi cookie kèm request thay đổi dữ liệu, cơ chế nào ngăn CSRF?
- **Lỗi store:** khi không truy cập được kho session, từ chối request, yêu cầu đăng nhập lại hay dùng chế độ hạn chế?
- **Riêng tư:** dữ liệu nhạy cảm có bị lưu quá lâu hoặc ghi vào log không?

Các cờ cookie giải quyết những việc khác nhau: Secure giới hạn gửi cookie trên kết nối HTTPS; HttpOnly ngăn JavaScript đọc cookie nhưng không ngăn script tạo request trong trình duyệt; SameSite điều khiển lúc trình duyệt đính kèm cookie vào request cross-site. SameSite là một lớp phòng thủ, không thay thế CSRF token trong mọi ứng dụng. Cấu hình phải khớp luồng đăng nhập và trình duyệt được hỗ trợ. OWASP cũng khuyến nghị session ID chỉ là định danh mờ, còn ý nghĩa và state nằm phía server; xoay session ID sau khi đổi mức quyền và hết hạn ở server.

Token có chữ ký giảm việc tra cứu session nhưng không tự mã hóa claims và không dễ thu hồi ngay nếu server không có danh sách thu hồi. Cookie là kênh truyền, không tự bảo vệ state. Tránh nhét giỏ hàng lớn hay quy trình nghiệp vụ vào cookie chỉ vì cách đó nghe có vẻ stateless. Xem [Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) và [Cross-Site Request Forgery Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) để đối chiếu cấu hình với ứng dụng thật.

## 12. Replica ứng dụng không quy định database đã nhân bản ra sao

Khi ba web instance gọi cùng database, database có bao nhiêu replica là cấu hình riêng. Trong mô hình leader–follower, leader nhận write rồi gửi log thay đổi tới follower. Nếu replication bất đồng bộ, follower có thể trả dữ liệu cũ; nếu đồng bộ, write có thể phải chờ một hoặc nhiều follower xác nhận. Mỗi lựa chọn đổi latency, độ bền của write được xác nhận và khả năng tiếp tục khi node khác mất kết nối.

Độ sẵn sàng của service và độ bền của dữ liệu là hai câu hỏi khác nhau. Một bản sao bền hoặc standby có thể giữ dữ liệu an toàn trong khi database vẫn ngừng phục vụ; phải khôi phục primary hoặc promote replica thì request mới chạy lại. Ở chiều ngược lại, database đang trả lời request không tự chứng minh mọi write đã ACK sẽ sống sót qua failure: điều đó còn tùy mốc ACK, replication và quy trình failover.

Điều này ảnh hưởng session: người dùng vừa sửa hồ sơ ở instance A, request sau được route sang B, nhưng B đọc follower chưa nhận write. Người dùng có thể thấy dữ liệu cũ dù cả hai app replica vẫn khỏe. Read-your-writes cần contract rõ: đọc leader trong một khoảng thời gian, chờ replica đạt vị trí log cần thiết hoặc giữ đường đọc phù hợp. Routing về cùng app instance không giải quyết replication lag của database.

Phân biệt ba mục tiêu:

- **Replica ứng dụng** tăng năng lực xử lý và cho phép thay backend khi instance không sẵn sàng.
- **Replica database** giữ bản dữ liệu cho việc đọc hoặc phục hồi theo topology đã cấu hình.
- **Backup** khôi phục dữ liệu cũ; replication thường sao chép cả thao tác xóa nhầm nên không thay backup.

Các kiểu leader, replication log, failover và lag có nhiều điều kiện hơn phần giới thiệu này. Xem [Replication topologies và log formats](/vi/notes/database/replication-topologies-and-log-formats/), [Replication lag, session guarantees và failover](/vi/notes/database/replication-lag-session-guarantees-and-failover/) và [Quorum replication và anti-entropy](/vi/notes/database/distributed-replication-quorums-and-anti-entropy/). W144 chỉ mượn một hệ quả: app routing không thay được contract replication của nơi lưu dữ liệu.

## 13. Service discovery cập nhật backend, nhưng không xóa độ trễ

Client cần tìm địa chỉ ổn định của dịch vụ. DNS có thể ánh xạ tên sang load balancer. Registry có thể theo dõi dịch vụ nào đang đăng ký. Nền tảng container có thể quản lý endpoint từ các replica và trạng thái của chúng. Các cách này khác nhau ở nơi cập nhật, cache, health và quyền sở hữu danh sách backend.

DNS giúp client gọi tên thay vì IP instance, nhưng kết quả có thể bị cache ở nhiều lớp và không cập nhật cùng lúc với trạng thái Pod. Registry động có thể phản ánh membership nhanh hơn nhưng thêm control-plane dependency và yêu cầu proxy/ứng dụng biết cách sử dụng. Địa chỉ ổn định không có nghĩa mọi client lập tức thấy cùng danh sách backend.

Trong Kubernetes, Service cho địa chỉ ổn định; control plane tạo EndpointSlice chứa địa chỉ backend phù hợp. Readiness ảnh hưởng việc Pod được xem là endpoint sẵn sàng. Có khoảng trễ giữa probe, cập nhật endpoint và proxy áp dụng thay đổi; endpoint khỏe cũng có thể biến mất ngay sau đó. [EndpointSlices](https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/) mô tả trạng thái ready, serving và terminating; [Service proxies](https://kubernetes.io/docs/reference/networking/virtual-ips/) giải thích routing qua Service.

Ở hệ thống nhỏ, DNS và load balancer quản lý có thể đủ. Ở hệ thống nhiều service, registry có thể hợp hơn. Trước khi thêm nó, xác định ai cập nhật backend, ai xóa endpoint chết, cache sống bao lâu và chuyện gì xảy ra nếu registry không truy cập được.

## 14. Affinity ở Kubernetes có phạm vi cụ thể

Service mặc định không ghim một client IP vào Pod. Nếu đặt sessionAffinity thành ClientIP, Service cố gắng gửi kết nối từ cùng địa chỉ client tới cùng Pod trong thời hạn affinity. Có thể cấu hình timeoutSeconds; tài liệu API hiện ghi mặc định 10.800 giây và tối đa 86.400 giây.

Đây là IP Service quan sát được, không phải cookie session của ứng dụng. Nếu traffic đi qua NAT, proxy hay ingress, Service có thể nhìn thấy địa chỉ của tầng trung gian. Một kết nối mới cũng không nhất thiết là session mới; affinity chỉ là chính sách ở tầng routing cụ thể.

Proxy HTTP có thể dùng cookie affinity, điều mà Service IP affinity không làm. Nhưng cookie affinity vẫn không sao lưu state của Pod. Khi Pod biến mất, request kế tiếp phải chọn backend khác; session chỉ nằm trong RAM cũ cần cơ chế phục hồi riêng.

Xem [Virtual IPs và Service proxies](https://kubernetes.io/docs/reference/networking/virtual-ips/) và [Service API](https://kubernetes.io/docs/reference/kubernetes-api/core/service-v1/).

## 15. Vị trí replica quyết định phạm vi lỗi

Ba process trên một máy giúp chịu một số lỗi process nhưng không chịu được máy hỏng. Ba máy trong cùng rack có thể mất điện hoặc kết nối chung. Muốn chịu hỏng một zone, các replica và những dependency thiết yếu phải thật sự được đặt qua nhiều zone.

Hãy kiểm tra:

- Load balancer hoặc ingress có phải điểm lỗi đơn không?
- Replica có chung node, zone, subnet, credential hay storage không?
- Session store, database, DNS và registry có cùng failure domain không?
- Khi một zone mất, các zone còn lại có đủ capacity không?
- Request cần dependency nào để trả lời thành công?

App ở zone B vẫn phụ thuộc database ở zone A nếu chỉ A có database. Data store đã nhân bản cũng không giúp client nếu traffic luôn đi qua một load balancer đơn lẻ. Vẽ riêng đường phục vụ và đường lưu dữ liệu giúp thấy thành phần nào còn sống trong từng sự cố.

SLA của nhà cung cấp là điều khoản hợp đồng có giới hạn, không phải bằng chứng rằng hệ thống của ta đáp ứng mục tiêu phục vụ. Hãy so thời gian gián đoạn tối đa mà sản phẩm chịu được với cam kết, ngoại lệ và cách tính của hợp đồng; nếu hậu quả từ một nhà cung cấp quá lớn, cần tính tới phương án phục hồi độc lập. Một con số availability trong sách phản ánh bối cảnh xuất bản lúc đó, không phải SLA hiện hành.

*Building Microservices* minh họa độ lệch yêu cầu bằng một dịch vụ chỉ chấp nhận downtime tối đa 4 giờ mỗi quý, trong khi hợp đồng hosting ví dụ chỉ cam kết tối đa 8 giờ mỗi quý. Hợp đồng như vậy không đủ để chứng minh yêu cầu đã được đáp ứng: cần thay đổi mục tiêu, bổ sung một phương án phục hồi độc lập hoặc chọn cách triển khai khác. Đây là ví dụ trong sách, không phải số liệu của nhà cung cấp hiện tại.

Sách còn nêu AWS như một ví dụ theo thời điểm xuất bản: mức uptime 99,95% được nói cho toàn region trong một tháng, chứ không bảo đảm từng node hay từng Availability Zone luôn hoạt động. Nếu chỉ đổi 99,95% của một tháng 30 ngày thành phép tính downtime thuần túy thì ra khoảng 21,6 phút; hợp đồng thực tế còn phụ thuộc cách định nghĩa dịch vụ, đo lường, ngoại lệ và bồi hoàn. Hãy xem những con số này như ví dụ về cách đối chiếu phạm vi SLA với failure domain, không dùng chúng như cam kết AWS hiện hành.

## 16. Tính tải khi một replica đã rời cụm

Nếu một replica xử lý 100 request/giây ở mức tải chấp nhận được, ba replica không có nghĩa hệ thống an toàn ở 300 request/giây. Mất một bản khiến hai bản còn lại nhận tải; nếu đang gần mức tối đa, chúng có thể quá tải rồi cũng bị probe loại khỏi cụm.

Có hai hướng tăng tài nguyên ở tầng ứng dụng. **Scale up** nâng CPU, RAM hoặc storage trên máy hiện tại; thao tác này có thể đơn giản hơn nhưng máy vẫn có giới hạn và là một failure domain. **Scale out** thêm instance rồi phân phối request qua load balancer; nó chỉ tăng năng lực khi ứng dụng có thể dùng nhiều instance và session/state không buộc mọi request quay về cùng một máy. *Designing Web APIs* minh họa cả đường load balancer → web server pool → distributed data cache → database dùng chung, và các cặp database replica. Vì vậy, mở rộng web server không tự mở rộng database, cache hay dependency bên ngoài. Cơ chế lưu và phân phối dữ liệu thuộc các bài [sharding](/vi/notes/system-design/sharding-routing-hotspots-and-scatter-gather/) và [replication database](/vi/notes/database/replication-topologies-and-log-formats/).

Năng lực cần xét tải đỉnh, trạng thái N−1, mức lệch tải, startup time khi thêm replica và giới hạn dependency phía sau như connection pool, quota API, CPU database hay lock contention. Thêm app instance đôi khi chỉ tăng số kết nối tới database. Nếu database là nút thắt, thêm Pod có thể làm queue và latency lớn hơn.

Đo latency theo percentiles, error rate, queue depth, CPU/bộ nhớ và tải downstream. Số replica đơn lẻ không nói người dùng chịu được bao nhiêu request hoặc còn bao nhiêu headroom sau khi mất zone. Autoscaling cũng cần thời gian nhận biết, tạo máy và chờ ứng dụng sẵn sàng; nó không cứu được một đợt tăng tải tức thì nếu không có dư địa ban đầu.

Policy **reactive** bắt đầu thêm capacity sau khi metric vượt ngưỡng; policy dự đoán hoặc lịch định sẵn có thể chuẩn bị cho một đợt tăng tải lặp lại trước khi nó tới. Nếu phát hiện tải mất 2 phút và instance mới cần 6 phút để sẵn sàng, hệ thống phải đủ headroom cho khoảng 8 phút đó hoặc có một cách giảm tải đã định nghĩa. Đây chỉ là ví dụ về provisioning delay; hãy đo thời gian thật và load-test policy với workload đại diện. Scale down sau khi nhu cầu giảm ổn định, đủ chậm để không đánh mất N−1 headroom.

Tách việc thay một instance hỏng để phục hồi số replica tối thiểu khỏi việc đáp ứng tải đỉnh. Cấu hình tự tạo lại instance hỏng giúp khôi phục redundancy, nhưng không chứng minh các replica còn lại chịu được traffic cao. Kiểm tra cả hai trường hợp cùng giới hạn downstream và chi phí.

Sách phân biệt hai kiểu tự động mở rộng. Nếu giờ cao điểm lặp lại, ta có thể khởi tạo thêm instance trước giờ bắt đầu rồi giảm sau khi tải thấp ổn định; nếu đợi metric vượt ngưỡng mới phản ứng, tải bất ngờ như một bài tin lớn có thể đến nhanh hơn tốc độ cấp máy. Newman nói việc cấp thêm máy đôi khi mất ít nhất 10 phút, nên phải có headroom, load-test từng policy và cân nhắc kết hợp lịch với reactive scaling. Ông cũng lưu ý nhiều nhóm dùng autoscaling chủ yếu để thay instance hỏng; rule giữ tối thiểu năm instance có thể xung đột với thao tác tắt máy bảo trì và tạo vòng lặp khởi chạy lại. Gợi ý của sách là tự động thay máy hỏng trước, thu thập dữ liệu rồi mới thêm scale theo tải một cách thận trọng; scale down quá nhanh có thể xóa mất capacity vừa cần.

## 17. Khi không phục vụ đủ, quyết định phần nào được giữ lại

Lỗi không có nghĩa mọi request phải chờ mãi. Service có thể giữ chức năng cốt lõi và tạm giảm phần phụ thuộc tùy chọn. Trang sản phẩm có thể hiện dữ liệu cache nhưng ẩn gợi ý cá nhân hóa. Checkout không nên giả vờ đã tạo đơn khi database chưa xác nhận.

Fallback cần semantics rõ. Nếu session store lỗi, trang công khai vẫn có thể hoạt động; endpoint cần đăng nhập có thể yêu cầu xác thực lại hoặc trả lỗi có thể thử lại. Nếu request đã đổi dữ liệu nhưng response mất, client chưa biết kết quả. Retry cần giới hạn và chống xử lý trùng; timeout, retry, circuit breaker và bulkhead là các cơ chế riêng sẽ được học ở bài khác.

Fallback cũng có giá: cache có thể cũ, việc bị hoãn phải xử lý lại, hoặc tính năng tạm mất. Hãy nói rõ người dùng sẽ thấy gì và không giả vờ toàn bộ chức năng vẫn sẵn sàng. Chịu lỗi là lựa chọn chức năng nào được phục vụ, chức năng nào tạm dừng và dữ liệu nào phải được bảo vệ.

## 18. Gỡ backend khỏi traffic trước khi tắt

Một instance có thể ngừng nhận request mới nhưng vẫn có request đang xử lý. Khi deploy hoặc bảo trì, quy trình thường đánh dấu instance không sẵn sàng, đợi routing cập nhật, cho request đang chạy kết thúc trong giới hạn rồi mới dừng process.

Kill ngay có thể gây connection reset hoặc timeout giữa lúc request đang làm việc. Chờ vô hạn có thể làm deploy kẹt vì request treo. Quy tắc shutdown cần giới hạn thời gian, ngừng nhận việc mới và cho việc đang chạy kết thúc hoặc hủy đúng cách. Request ghi dở vẫn phụ thuộc transaction và idempotency; drain không biến thao tác dở thành đã commit.

Kubernetes cập nhật EndpointSlice khi Pod được xóa; proxy có thể ngừng dùng endpoint cho traffic thường trong lúc Pod terminating. Load balancer ngoài cluster có thời gian cập nhật riêng. Xem [Pod termination flow](https://kubernetes.io/docs/tutorials/services/pods-and-endpoint-termination-flow/).

## 19. Ví dụ Kubernetes hiện hành

Đoạn dưới minh họa ba replica, probes và một Service nội bộ. Giá trị probe chỉ là điểm bắt đầu; image và endpoint là placeholder. Không chạy manifest này.

~~~yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: checkout
spec:
  replicas: 3
  selector:
    matchLabels:
      app: checkout
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxUnavailable: 1
      maxSurge: 1
  template:
    metadata:
      labels:
        app: checkout
    spec:
      terminationGracePeriodSeconds: 30
      containers:
        - name: checkout
          image: example.invalid/checkout:replace-me
          ports:
            - name: http
              containerPort: 8080
          startupProbe:
            httpGet:
              path: /health/startup
              port: http
            periodSeconds: 5
            failureThreshold: 24
          readinessProbe:
            httpGet:
              path: /health/ready
              port: http
            periodSeconds: 5
            failureThreshold: 2
          livenessProbe:
            httpGet:
              path: /health/live
              port: http
            periodSeconds: 10
            failureThreshold: 3
---
apiVersion: v1
kind: Service
metadata:
  name: checkout
spec:
  type: ClusterIP
  selector:
    app: checkout
  sessionAffinity: None
  ports:
    - name: http
      port: 80
      targetPort: http
~~~

Deployment giữ số replica mong muốn và điều khiển rollout. Service đưa request tới các endpoint hợp selector và trạng thái. Startup cho thời gian khởi động; readiness quyết định nhận traffic; liveness quyết định khi nào kubelet restart container.

**maxUnavailable: 1** cho phép một Pod không sẵn sàng tại một thời điểm; **maxSurge: 1** cho phép tạo tạm một Pod vượt số mong muốn. Đây không phải bảo đảm rollout không gián đoạn: cần đủ tài nguyên, Pod mới phải sẵn sàng, ứng dụng cần xử lý shutdown và migration tương thích. Xem [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/).

Có thể thay sessionAffinity bằng:

~~~yaml
  sessionAffinity: ClientIP
  sessionAffinityConfig:
    clientIP:
      timeoutSeconds: 1800
~~~

Đây là routing theo IP mà Service nhìn thấy, không phải cookie HTTP và không sao chép state ra khỏi Pod. Đừng bật chỉ vì session đang ở RAM; trước hết quyết định điều gì xảy ra khi Pod bị xóa hoặc máy mất.

Kubernetes probes có thể dùng HTTP, TCP, exec hoặc gRPC health check. Một cổng TCP mở chỉ chứng minh kết nối được chấp nhận, không chứng minh nghiệp vụ xử lý được. Xem [Liveness, Readiness và Startup Probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/).

## 20. Chọn thiết kế bằng contract state và lỗi

Trước khi bật affinity hoặc tăng replica, hãy trả lời:

1. Replica đang nhân bản code, session hay dữ liệu?
2. Request nào cần đến cùng instance, và vì sao?
3. Nếu instance biến mất sau khi nhận request, client biết kết quả đến đâu?
4. State phải sống qua process restart, máy hỏng, zone mất hay chỉ qua request kế?
5. Kho lưu có contract nào về persistence, replication, failover và lag?
6. Probe nào loại traffic, probe nào được phép restart process?
7. Endpoint và load balancer cập nhật trễ bao lâu?
8. Hệ thống còn bao nhiêu năng lực khi mất một replica hoặc failure domain?
9. Người dùng thấy lỗi, stale read hay fallback gì khi không phục vụ một chức năng?
10. Ta đã thử phục hồi đúng sự cố đó chưa?

Nếu không có yêu cầu state cục bộ, stateless request thường giúp chuyển request giữa instance dễ hơn. Nếu state cục bộ giảm latency, hãy xem nó là cache có thể tái tạo trừ khi có cách lưu bền và phục hồi. Nếu state phải tồn tại, đặt nó ở nguồn có hợp đồng lưu trữ phù hợp rồi thiết kế riêng cho lỗi của nguồn đó.

## Tự kiểm tra

### 1. Ba app replica cùng chạy trên một máy. Điều gì vẫn có thể làm cả ba ngừng phục vụ?

**Trả lời:** Máy, nguồn điện, kernel, network interface hoặc tiến trình hệ thống dùng chung là failure domain chung. Số process không tạo ra độc lập vật lý.

### 2. Cookie affinity còn nguyên nhưng Pod giữ session bị xóa. Cookie có khôi phục session không?

**Trả lời:** Không. Cookie chỉ định tuyến hoặc mang mã/token. Nếu state chỉ nằm trong RAM Pod đã mất, Pod khác không có nội dung đó.

### 3. Service đặt ClientIP có chắc mỗi người dùng Internet được gắn với Pod riêng không?

**Trả lời:** Không. Service dùng IP nó quan sát; proxy hoặc NAT có thể làm nhiều người dùng chung địa chỉ. Cơ chế cũng không đọc cookie ứng dụng.

### 4. Readiness đã fail nhưng một request vẫn đến Pod. Có mâu thuẫn không?

**Trả lời:** Không. Probe, EndpointSlice, proxy và kết nối đang mở cập nhật theo thời điểm khác nhau. Readiness điều khiển request mới sau khi thay đổi lan truyền; nó không thu hồi request đã gửi.

### 5. Process A mất sau POST /orders và client timeout. Có nên gửi lại ngay?

**Trả lời:** Chưa biết order đã commit chưa. API cần idempotency key hoặc truy vấn trạng thái để lần gửi cùng thao tác không tạo order thứ hai.

### 6. Ba replica app và hai read replica DB bảo đảm đọc thấy write mới?

**Trả lời:** Không. Nếu replication bất đồng bộ, read replica có thể lag. Cần hợp đồng freshness/read-your-writes phù hợp.

### 7. Một replica chịu 100 request/giây, ba replica thì nhận thường xuyên 300 request/giây an toàn?

**Trả lời:** Chỉ khi đo được năng lực và headroom. Mất một bản khiến hai bản còn lại nhận 300 request/giây; còn phải tính lệch tải và dependency phía sau.

### 8. Readiness nên restart ứng dụng khi database tạm thời không truy cập được?

**Trả lời:** Không mặc định. Readiness có thể ngừng cấp traffic; liveness chỉ restart lỗi nội bộ mà restart có thể sửa. Restart cả cụm vì database chung lỗi có thể làm recovery tệ hơn.

### 9. Consistent hashing khôi phục session từ RAM của replica chết?

**Trả lời:** Không. Nó hạn chế số khóa đổi backend khi membership thay đổi; state mất chỉ trở lại nếu có bản lưu hoặc cách tái tạo.

### 10. App trải qua ba zone nhưng session store chỉ ở zone A. Có chịu được mất A?

**Trả lời:** Process ứng dụng còn sống nhưng chức năng cần session có thể không chạy. Phải xét cả dependency và dữ liệu, không chỉ vị trí container.

## Nguồn và phạm vi

- Sam Newman, *Building Microservices*, chương 11, PDF pp. 225–264. Bài tập trung vào failure domain, capacity, load balancing, giảm chức năng có kiểm soát, service availability so với durability, replication lag và service discovery. W144 cũng giải thích autoscaling cần headroom cho thời gian phát hiện và khởi động instance, cùng việc tách phục hồi replica khỏi đáp ứng tải. Timeout, circuit breaker, bulkhead, idempotency, chaos testing, work queue, database scaling, CQRS, cache, semantics CAP và service documentation được dẫn sang bài chuyên sâu tương ứng.
- Sam Newman, *Building Microservices*, chương 11, PDF pp.242–243: độ sẵn sàng của database không đồng nghĩa với độ bền của bản dữ liệu; read replica có thể mở rộng read nhưng sẽ trả stale data cho tới khi replication bắt kịp. Cách promote/failover cụ thể thuộc các bài Database.
- Sam Newman, *Building Microservices*, chương 11, PDF pp.236–240: scale up so với scale out; capacity và failure domain; tách workload có mức quan trọng khác nhau; giới hạn của SLA; load balancing, TLS termination, VLAN và quản lý cấu hình. Ví dụ và sản phẩm trong sách được giữ theo bối cảnh xuất bản, không dùng như hướng dẫn cấu hình hiện hành.
- Arnaud Lauret, *Designing Web APIs*, chương 6 “Adding Computing Resources”, PDF vật lý pp.99–100 (trang in 85–86): scale up bằng cách thêm CPU/RAM/storage cho server hiện tại; scale out bằng cách thêm server instance và phân phối tải; hình 6-2 cho thấy load balancer, web servers, distributed cache và database dùng chung/replica. Đây là sơ đồ kiến trúc minh họa; chi tiết về consistency, replication và sharding nằm ở bài Database chuyên biệt.
- Sam Newman, *Building Microservices*, chương 11, PDF pp.250–251: tác giả phân biệt scale theo lịch trước giờ cao điểm có thể dự đoán với scale phản ứng khi có đợt tăng bất ngờ; ví dụ cấp máy mất ít nhất 10 phút; khuyến nghị load-test policy, tách việc thay instance hỏng khỏi scale theo tải, lưu ý mức tối thiểu năm instance có thể xung đột với maintenance và giảm số replica thận trọng. Đây là ví dụ và khuyến nghị của sách; metric, sizing và policy cụ thể phụ thuộc workload.
- Brendan Burns, *Designing Distributed Systems*, chương 5, PDF pp. 60–73. Phần pp.60–64 hỗ trợ stateless service, readiness, affinity và session tracking; pp.64–68 về cache proxy được chuyển sang W146, đồng thời p.66 làm rõ giới hạn IP affinity khi proxy đứng giữa client và ứng dụng. Hình 5-8 ở pp.70–71 bổ sung đường Nginx kết thúc HTTPS → Varnish → app replica và các header proxy trong request path. Rate limiting ở p.69 thuộc W150; certificate lifecycle và trust boundary thuộc W154 cùng note Network/TLS. P.73 trống, p.74 mở chương 6. Các manifest Kubernetes cũ trong sách không được sao chép; ví dụ hiện hành ở trên đã dùng API đang hỗ trợ.
- Martin Kleppmann, *Designing Data-Intensive Applications*, ấn bản 2, chương 6, PDF pp. 221–274. Bài làm rõ ranh giới giữa replica ứng dụng và database cùng hệ quả cơ bản của replication đồng bộ/bất đồng bộ và lag. Thuật toán replication, conflict resolution và failover chi tiết thuộc các note Database đã dẫn.
- Tài liệu Kubernetes hiện hành, đối chiếu 28/11/2026: [probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/), [EndpointSlices](https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/), [Service proxies và session affinity](https://kubernetes.io/docs/reference/networking/virtual-ips/), [Service API](https://kubernetes.io/docs/reference/kubernetes-api/core/service-v1/), [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) và [Pod termination flow](https://kubernetes.io/docs/tutorials/services/pods-and-endpoint-termination-flow/).
- Tài liệu NGINX hiện hành, đối chiếu 28/11/2026: [proxy module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) xác định `$proxy_add_x_forwarded_for` là header nhận vào cộng địa chỉ peer được nối ở cuối; [real-IP module](https://nginx.org/en/docs/http/ngx_http_realip_module.html) nhận địa chỉ thay thế từ các nguồn được cấu hình tin cậy.
- OWASP, [Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) và [Cross-Site Request Forgery Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html), đối chiếu 28/11/2026.

Bài tập trung vào routing, health, application replicas và session state. Nó không khẳng định một bài đủ để cấu hình mọi load balancer hoặc database; hãy dùng các contract và câu hỏi trên để lần theo failure domain của hệ thống thật.


---
title: "Observability, SLO và suy luận sự cố"
category: "System Design"
tags: ["system-design", "observability", "monitoring", "sli", "slo", "incident-response"]
description: "Theo dấu một request chậm từ trải nghiệm người dùng đến từng service, metric, log và trace; xác định SLI/SLO có ý nghĩa rồi dùng ngân sách lỗi để biết lúc nào cần hành động."
updated: 2026-11-28
translationKey: "system-design/observability-slos-and-incident-reasoning"
draft: false
---

Khách hàng báo trang thanh toán chậm. Dashboard cho thấy p99 tăng từ 230 ms lên 1,2 giây, nhưng tỷ lệ HTTP 5xx vẫn chỉ 0,02%. Nếu chỉ nhìn error rate, ta có thể kết luận hệ thống vẫn ổn. Nếu chỉ nhìn p99, ta biết trải nghiệm đã xấu đi nhưng chưa biết tầng nào làm request chậm. CPU của một service tăng cũng chưa chứng minh CPU là nguyên nhân: nó có thể là hậu quả của retry hoặc lượng request dồn lại.

Bài này dùng incident đó để nối ba câu hỏi: người dùng đang gặp điều gì, service nào hoặc bước nào góp phần tạo ra triệu chứng, và mức độ đó có vượt mục tiêu đã cam kết nội bộ hay chưa. Ta sẽ đi từ SLI/SLO đến metrics, logs, traces, rồi dùng một trace cụ thể để tạo và kiểm tra giả thuyết. Tên công cụ trong sách là ví dụ của thời điểm xuất bản; phần dưới giữ lại cơ chế và dùng tài liệu hiện hành khi nhắc đến OpenTelemetry hay SRE.

Bạn nên biết [độ trễ, tải và hàng đợi](/vi/notes/system-design/capacity-latency-and-queueing/) và [cách client giao tiếp với API](/vi/notes/network/api-communication/). Bài [đặt yêu cầu cho backend](/vi/notes/system-design/backend-requirements-and-quality-attributes/) đã giới thiệu SLO và percentile; ở đây ta dùng chúng để đo hành vi, điều tra sự cố và quyết định hành động. Khi sự cố đi qua retry hoặc nhiều service, xem thêm [timeout và retry](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/) và [ranh giới contract giữa service](/vi/notes/system-design/service-communication-and-contract-boundaries/).

## 1. Bắt đầu từ triệu chứng người dùng nhận thấy

“Checkout chậm” là một triệu chứng (*symptom*): nó mô tả điều đang xảy ra ở bên ngoài. “Pool kết nối PostgreSQL cạn” là một giả thuyết về nguyên nhân (*cause*). Hai câu này không thể thay thế cho nhau. Dashboard có thể chứng minh p99 tăng; nó chưa tự chứng minh pool cạn, query chậm hay service mới gây ra hiện tượng đó.

Sự phân biệt này giúp ta chọn đúng điểm bắt đầu. Nếu người dùng không hoàn tất được thao tác, trước hết cần xác nhận hành vi từ phía họ bằng một SLI hoặc một phép kiểm tra bên ngoài. Sau đó mới đi vào các dữ liệu nội bộ để tìm nơi thời gian hoặc lỗi xuất hiện. Nếu bắt đầu từ một host có CPU cao, ta có thể dành cả buổi sửa một máy không liên quan đến request đang hỏng.

Trong hệ thống nhiều service, cùng một quan sát có thể là triệu chứng ở tầng này và nguyên nhân ở tầng khác. Database trả lời chậm là triệu chứng đối với đội database; nó có thể là một nguyên nhân trung gian làm trang checkout chậm. Khi kể lại incident, hãy ghi riêng điều đã đo được, giả thuyết đang kiểm tra và bằng chứng làm giả thuyết mạnh hoặc yếu đi. [Google SRE cũng tách câu hỏi “điều gì đang hỏng?” khỏi “vì sao nó hỏng?”](https://sre.google/sre-book/monitoring-distributed-systems/).

## 2. Monitoring và observability trả lời hai loại câu hỏi

Monitoring thu thập, xử lý, tổng hợp và hiển thị số liệu để cảnh báo về những vấn đề ta đã dự liệu. Ví dụ: “Nếu tỷ lệ request lỗi vượt ngưỡng trong một khoảng đủ lớn, báo người trực.” Một dashboard tốt cũng tóm tắt những số liệu nhóm cần xem thường xuyên.

Observability là khả năng dùng những tín hiệu hệ thống phát ra để hỏi thêm các câu mới mà ta chưa viết sẵn thành một biểu đồ. Khi p99 của riêng route <code>POST /checkout</code> tăng, ta có thể lọc theo phiên bản, vùng và service instance, rồi mở trace của một request chậm để xem các bước bên trong.

Không có backend nào tự làm ứng dụng trở nên dễ hiểu nếu mã không phát ra dữ liệu đủ hữu ích. OpenTelemetry cung cấp API, SDK và các thành phần để tạo, thu thập, xử lý hoặc xuất telemetry; bản thân nó không phải nơi lưu trữ và truy vấn mọi dữ liệu. Observability đến từ câu hỏi cần trả lời, instrumentation, ngữ cảnh được giữ lại và công cụ cho phép người vận hành nối các mảnh đó. [OpenTelemetry mô tả observability theo cách này](https://opentelemetry.io/docs/concepts/observability-primer/).

## 3. Nhìn hệ thống ở nhiều độ phóng đại

Một service chạy trên host. Một user request có thể đi qua gateway, nhiều service, database và broker. Cần vừa nhìn được bức tranh tổng hợp, vừa có thể đi xuống đúng nhóm hoặc instance đang gặp vấn đề.

Ví dụ CPU tăng trên tất cả instance của Pricing có thể chỉ ra tải hoặc một thay đổi chung ở ứng dụng. CPU cao trên riêng một instance có thể liên quan tới process, host hoặc phân phối tải. Tỷ lệ request lỗi trên toàn hệ thống có thể bình thường trong khi một vùng, một phiên bản hoặc một route đang lỗi nặng. Vì vậy, telemetry cần thuộc tính đủ để phân rã theo service, route mẫu, vùng, phiên bản và instance khi phù hợp.

Tổng hợp giúp phát hiện xu hướng và biết vấn đề có rộng hay không; drill-down giúp tìm phạm vi ảnh hưởng. Một hệ chỉ cho xem metric tổng toàn cluster khiến ta không phân biệt được một instance bất thường. Hệ chỉ có từng log riêng lẻ lại bắt người trực tự ghép hàng nghìn dòng. Cả hai hướng đều cần thiết.

Có thể đi từ một cấu hình rất nhỏ: một service trên một host. Theo dõi CPU và memory của host theo khoảng khỏe mạnh đã biết, đọc log của service, rồi đo response time và error rate. Khi thêm replica sau load balancer, giữ cả hai góc nhìn: metric tổng của service và drill-down từng host. Đo load balancer nữa; nếu nó lỗi, những metric phía sau có thể vẫn khỏe nhưng người dùng không tới được. Health signal cũng cần đủ rõ để loại instance hỏng mà không rút nhầm toàn bộ capacity.

Với vài host, đăng nhập máy và chạy lệnh tìm log hoặc dùng logrotate có thể tạm đủ. Khi service và host tăng, các phiên terminal/SSH không còn là cách ghép tình hình. Hãy thu thập tín hiệu tập trung để người trực tìm được một sự cố mà không phải nhớ lỗi nằm ở máy nào.

## 4. Metrics cho biết điều gì đang thay đổi trên cả một tập request

Metric là phép đo số được ghi nhận theo thời gian. Nó phù hợp để trả lời câu hỏi có phạm vi lớn: request rate tăng từ lúc nào, p99 thay đổi ra sao, bao nhiêu đơn bị từ chối, queue dài tới đâu, CPU hoặc bộ nhớ đang dùng bao nhiêu.

Figure 11.14 của *Microservices Patterns* đặt metric library cạnh các lớp application, framework và runtime của một service; các sample được gửi tới Metrics Service để lưu, tổng hợp, dựng biểu đồ và phát alert. Mỗi sample có tên phép đo, giá trị số và thời điểm ghi nhận. Một số hệ thống cho phép gắn thêm dimensions, tức cặp key-value như machine=node1 hoặc service=Order. Nhờ dimensions, cùng metric CPU có thể được nhóm theo host hay service; khi tổng hợp toàn hệ, cần giữ khả năng quay lại nhóm nhỏ hơn vì trung bình có thể che instance bất thường.

Một số loại phép đo thường gặp:

| Phép đo | Câu hỏi phù hợp | Ví dụ |
| --- | --- | --- |
| Counter | Có bao nhiêu sự kiện đã tích lũy? | Số request, số đơn bị từ chối |
| Gauge | Giá trị hiện tại là bao nhiêu? | Số request đang chạy, queue length |
| Histogram | Các giá trị phân bố thế nào? | Thời gian xử lý request, kích thước payload |

Counter thường tăng dần; hệ thống giám sát tính tốc độ tăng để biết số request mỗi giây. Gauge có thể tăng hoặc giảm, nên chỉ cộng các lần đọc của nó thường không có nghĩa. Histogram gộp nhiều mẫu vào các khoảng hoặc cấu trúc phân phối để ta ước lượng percentile và tỷ lệ request vượt ngưỡng. OpenTelemetry mô tả các instrument và aggregation ở [tài liệu Metrics](https://opentelemetry.io/docs/concepts/signals/metrics/).

Ở hệ phân tán, nên lưu metadata đủ để nhóm metric theo system, service hoặc instance và giữ dữ liệu qua thời gian. Độ phân giải cao giúp nhìn burst ngắn nhưng tăng chi phí lưu trữ; hạ độ phân giải của dữ liệu cũ giúp giữ được xu hướng dài hạn nhưng làm mất một số chi tiết ngắn. Việc chọn khoảng lấy mẫu và retention cần phù hợp với câu hỏi: phát hiện sự cố tính bằng phút khác với dự báo capacity trong nhiều tháng.

Một metric stack chỉ hữu ích nếu instance mới tự gửi dữ liệu và người vận hành có thể chuyển từ tổng toàn hệ sang một service rồi một instance. Giữ quyền xem raw samples hoặc query dữ liệu gốc để tạo dashboard riêng; một hình tổng hợp có thể che mất mẫu bất thường.

Ví dụ Graphite trong sách giảm độ phân giải khi dữ liệu cũ đi xa hơn: giữ mẫu mỗi 10 giây cho 10 phút gần nhất, mỗi phút cho một ngày, rồi mỗi 30 phút cho nhiều năm. Đây là cách đổi chi tiết ngắn hạn lấy chi phí lưu trữ thấp hơn, không phải lịch bắt buộc. Cùng lịch sử đó giúp nhìn mùa vụ và dự báo khi nào cần thêm host; trong hạ tầng theo nhu cầu, khả năng tăng hoặc giảm capacity nhanh chỉ hữu ích khi ta hiểu xu hướng sử dụng.

## 5. Chọn metric từ hành vi cần bảo vệ

Metric hạ tầng cho biết máy và runtime đang làm gì. Metric ứng dụng cho biết service đang xử lý loại công việc nào và kết quả nghiệp vụ ra sao. Chỉ biết CPU hoặc bộ nhớ không trả lời được người dùng có đặt được đơn hay không.

Với một service web, có thể bắt đầu từ latency, request traffic và lỗi; sau đó thêm các metric biểu diễn hành vi riêng, như số đơn được tạo, bị từ chối hoặc nằm chờ thanh toán. Với pipeline dữ liệu, throughput và độ trễ từ lúc nhận tới khi xử lý xong có thể quan trọng hơn latency của một HTTP request. Với storage, availability và durability có ý nghĩa riêng.

Một metric nghiệp vụ cần có nghĩa ổn định. “Số lần handler chạy” không đồng nghĩa “số đơn được thanh toán”: retry có thể làm handler chạy hai lần. Nếu ta muốn đo đơn đã thanh toán, metric nên tăng tại thời điểm trạng thái nghiệp vụ được xác nhận theo contract. Cũng nên xác định metric thuộc request, transaction hay event để các nhóm không so sánh hai đại lượng khác nhau chỉ vì tên giống nhau.

Metric ứng dụng còn giúp trả lời người dùng thật sự đang làm gì. Service có thể đếm lượt khách xem đơn cũ; cửa hàng có thể theo dõi doanh thu trong ngày. Nếu sau khi deploy, lượt tìm theo thể loại tăng mạnh, con số cho thấy hành vi đã đổi; tự nó chưa nói thay đổi đó tốt hay xấu. Sách nhắc lại nhận định “80% tính năng không được dùng” như một giai thoại mà chính tác giả không khẳng định độ chính xác, nên đừng biến nó thành hằng số để dự báo.

Một thư viện metric có thể cung cấp counter, timer và gauge, cùng metric theo cửa sổ như số đơn trong năm phút, rồi gửi chúng tới hệ thống tập trung. Sách dùng Codahale Metrics cho JVM và Graphite làm ví dụ của thời điểm xuất bản; điều cần giữ là ứng dụng phát metric có ngữ nghĩa, còn backend nhận và tổng hợp chúng. Tên thư viện cũ không phải khuyến nghị chọn dependency mới.

Listing 11.1 minh họa ba counter nghiệp vụ của Order Service: đơn được đặt, được duyệt và bị từ chối. Counter nên tăng ở điểm trạng thái tương ứng thực sự được xác nhận; nếu đặt nó ở đầu handler, request retry có thể khiến số lần gọi bị hiểu nhầm thành số đơn đã tạo. Cách định nghĩa event và thời điểm tăng metric quan trọng hơn tên thư viện.

Ở p405, sách phân biệt hai đường đưa metric tới Metrics Service. Với push, instance gọi API để gửi sample; với pull, Metrics Service hoặc agent gọi endpoint của service để lấy sample. Ví dụ trong sách dùng CloudWatch cho push và Prometheus cùng endpoint <code>/actuator/prometheus</code> cho pull, rồi Grafana để hiển thị/đặt alert. Đây là các ví dụ theo thời điểm xuất bản; điểm cần hiểu là ai khởi tạo lần chuyển dữ liệu, và service cần instrument/expose những phép đo nào.

Newman nhận xét rằng ta thường chỉ biết dữ liệu nào hữu ích sau khi đã quan sát người dùng, nên ông nghiêng về việc instrument sớm thay vì chờ tới lúc câu hỏi xuất hiện. Nhưng “đo đủ để học” không có nghĩa gắn mọi giá trị vào metric: mỗi tổ hợp thuộc tính khác nhau tạo một time series mới. Tránh dùng dữ liệu gần như không giới hạn như email hoặc user ID làm label; hãy dùng metric có ý nghĩa với chiều phân nhóm hữu hạn như route template, service, version hay outcome, còn định danh chi tiết thì tìm trong log hoặc trace. [Prometheus giải thích chi phí và rủi ro của label cardinality](https://prometheus.io/docs/practices/naming/#labels).

## 6. Chọn dimension metric để kiểm soát cardinality

Mỗi thuộc tính của metric tạo thêm một nhóm dữ liệu để SDK hoặc backend tổng hợp. Nếu gắn user ID, order ID hay đường dẫn URL thô vào mỗi request, số tổ hợp có thể tăng gần theo số người dùng và đối tượng. Hệ thống tốn bộ nhớ, lưu trữ và công sức truy vấn; giới hạn cardinality còn có thể buộc telemetry gộp dữ liệu và bỏ một số thuộc tính.

Giữ dimension có số giá trị hữu hạn hoặc được kiểm soát: service, method, route mẫu như <code>/orders/{order_id}</code>, status class, vùng hoặc phiên bản. Để định danh một request cụ thể, dùng trace ID trong trace/log thay vì biến nó thành label của metric. Không đưa thông tin nhạy cảm như token, email hay dữ liệu cá nhân vào label, span hoặc log.

OpenTelemetry Metrics SDK hiện giới hạn số tổ hợp thuộc tính được giữ cho mỗi metric stream; mức mặc định là 2.000 và có thể cấu hình lại. Khi chạm ngưỡng, tổ hợp mới được gộp vào điểm overflow có thuộc tính `otel.metric.overflow=true`: tổng phép đo vẫn được giữ, nhưng toàn bộ measurement attributes của tổ hợp đó bị bỏ. Vì vậy, không chỉ truy vấn theo URL thô mới thiếu dữ liệu; bộ lọc theo nhãn ít giá trị như `success=false` cũng có thể không đếm các lỗi đã đi vào overflow, khiến alert báo thấp hơn thực tế. Resource và instrumentation-scope attributes không chịu cùng giới hạn này, nhưng đừng chuyển thuộc tính chỉ để né cardinality: đặt chúng theo ý nghĩa của resource, thư viện instrument hay từng measurement. Cấu hình và hành vi asynchronous instrument có phạm vi riêng, nên kiểm tra SDK đang dùng.

## 7. Logs giữ lại sự kiện và chi tiết của một lần xử lý

Log là bản ghi có thời điểm về một sự kiện: request bị từ chối vì thiếu quyền, kết nối tới database hết hạn chờ, hoặc một thao tác nghiệp vụ được xác nhận. Trong microservice, cần gửi logs về một nơi có thể tìm kiếm tập trung; đăng nhập lần lượt vào mọi host không còn khả thi khi số instance tăng.

Log có cấu trúc dễ lọc hơn một chuỗi văn bản tự do. Một record hữu ích có thể chứa timestamp, severity, service, environment, version, operation, kết quả và trace ID. Cần ghi điều giúp giải thích sự kiện, nhưng không log toàn bộ request, secret, token hoặc dữ liệu cá nhân chỉ vì chúng tiện để debug. Giữ đủ ngữ cảnh để điều tra và giữ an toàn là hai phần của cùng một thiết kế.

Log cho biết một điểm hoặc sự kiện đã xảy ra; một log đơn lẻ không tự cho biết nó được gọi từ đâu trong toàn bộ request. Khi có thể, gắn <code>trace_id</code> và <code>span_id</code> để mở từ trace sang logs của chính thao tác đó. OpenTelemetry mô tả log là sự kiện có timestamp và giải thích cách nối log với trace trong [tài liệu Logs](https://opentelemetry.io/docs/concepts/signals/logs/).

§11.3.2 của *Microservices Patterns* minh họa vì sao cần gom log: truy vấn <code>getOrderDetails()</code> đi qua API Gateway, Order Service và Kitchen Service, nên thông tin cần tìm nằm rải trong log của nhiều service. Log aggregation pipeline đưa log từ các instance về một logging server tập trung. Tại đó, team có thể xem, tìm, phân tích và đặt cảnh báo khi log khớp một điều kiện. Pipeline tập trung giải quyết việc tìm kiếm; nó không tự làm cho từng dòng log có nghĩa. Ứng dụng vẫn phải ghi đủ service, thao tác và kết quả để người trực lần theo được sự việc.

Khi logs chỉ nằm trên từng máy, một nhóm nhỏ có thể dùng SSH multiplexer để chạy cùng lệnh trên vài host rồi lọc các dòng lỗi. Khi fleet có nhiều service, nên gom logs về một nơi có thể tìm kiếm. Chương dùng Logstash để đọc nhiều định dạng file và chuyển tiếp record; Kibana trên Elasticsearch để lọc theo khoảng thời gian, truy vấn chuỗi/regular expression và vẽ số lỗi theo thời gian. Đây là ví dụ công cụ của ấn bản sách; nguyên tắc lâu bền là logs cần được tập trung, truy vấn được và có thể dẫn người điều tra tới host/service liên quan.

## 8. Traces nối các thao tác trong một request

Trace mô tả đường đi của một request qua hệ thống. Mỗi thao tác là một span; span có thời điểm bắt đầu, thời lượng, tên thao tác và thuộc tính. Một span có thể chứa các span con, chẳng hạn request ở gateway chứa lời gọi tới Checkout, rồi Checkout gọi Pricing và Inventory.

Nhìn waterfall của trace, ta biết bước nào chiếm phần lớn thời gian và bước nào chồng lấn với bước khác. Nếu hai lời gọi downstream chạy song song, tổng thời lượng của request không bằng tổng thời lượng từng span. Cũng vì vậy, không cộng bừa latency của tất cả service để suy ra user latency; hãy đọc quan hệ cha-con và khoảng thời gian thực.

Trace thường được lấy mẫu vì lưu từng span của mọi request có thể tốn kém. Trace là công cụ chẩn đoán một số request; nếu cần tỷ lệ toàn bộ request đạt mục tiêu SLO, hãy dùng phép đo bao phủ đúng population/denominator. Một trace có vẻ bình thường không chứng minh mọi request đều khỏe. Định nghĩa trace/span và mối quan hệ cha-con nằm trong [OpenTelemetry Traces](https://opentelemetry.io/docs/concepts/signals/traces/).

Figure 11.12 trong sách cho thấy truy vấn <code>getOrderDetails()</code> dưới dạng trace waterfall: span ở API Gateway là thao tác ngoài, span ở Order Service là một nhánh con; timeline cho biết mỗi đoạn bắt đầu và kết thúc lúc nào. Trace mô tả đường đi của request cụ thể, không phải trung bình của mọi request. Ví dụ log tiếp nối ở p402 ghi application name, trace ID, span ID và cờ cho biết span có được export hay không. Tìm trace ID có thể lấy ra các log của request dù span không được gửi tới tracing server; nếu cờ là <code>false</code>, log không đảm bảo sẽ có một trace hoàn chỉnh để mở.

Figure 11.13 giải thích cách tạo mối nối đó: instrumentation library trong từng service tạo/cập nhật cây span, truyền trace ID và parent span ID sang lời gọi kế tiếp qua header như B3, rồi gửi span tới tracing server để ghép và hiển thị. Gọi thư viện trực tiếp từ business code có thể rải logic telemetry khắp service; interceptor hoặc AOP gom phần tích hợp lại nhưng vẫn cần kiểm tra các đường gọi mà framework không bắt được. B3 và Spring Cloud Sleuth là ví dụ của ấn bản sách, không phải mặc định cho hệ thống mới.

## 9. Tín hiệu mạnh hơn khi có chung ngữ cảnh

Metrics, logs và traces không cạnh tranh để làm cùng một việc. Metrics cho thấy độ phổ biến và xu hướng; traces cho thấy cấu trúc và thời gian của một lần đi qua hệ thống; logs cho thấy các sự kiện và dữ kiện cụ thể ở từng bước.

Một luồng điều tra thường đi như sau: alert chỉ tới route hoặc SLI đang xấu; metric phân vùng theo route/vùng/phiên bản giúp xác định phạm vi; trace của request đại diện cho latency cao cho thấy các dependency đã được gọi; log mang trace ID giải thích mã phản hồi hoặc lỗi nội bộ. Kết quả điều tra có thể cho thấy cần thêm metric cho queue wait hoặc pool wait, nhưng chỉ thêm sau khi biết câu hỏi cần trả lời.

OpenTelemetry là một lựa chọn để chuẩn hóa instrumentation và truyền telemetry, không bắt buộc mọi hệ phải dùng cùng backend. Dù dùng stack nào, cần thống nhất tên service, route, status và context để người trực có thể chuyển từ một tín hiệu sang tín hiệu khác mà không phải đoán cách mỗi team đặt tên.

Khi đã có trace ID, log tập trung có thể được tìm theo ID đó để ghép các sự kiện từ Gateway, Order và Kitchen trong cùng request. Đây là cách nối hai nguồn bằng một khóa chung; nó không biến log thành trace, và cũng không thay cho timestamp/span khi cần biết thứ tự hoặc thời lượng của từng bước.

## 10. Correlation ID giúp nối cả luồng, không tự chứng minh nguyên nhân

Một request đầu vào có thể kích hoạt nhiều lời gọi đồng bộ, event và job bất đồng bộ. Correlation ID là mã ứng dụng dùng để nói “các sự kiện này thuộc cùng hoạt động”; trace ID nhận diện một trace cụ thể, còn span ID nhận diện một thao tác. Tùy cách chia trace, một workflow kéo dài có thể gồm nhiều trace liên quan, nên correlation ID nghiệp vụ vẫn có ích bên cạnh trace context.

Context propagation cần được thực hiện ở từng ranh giới: gateway chuyển context cho service; producer đặt metadata phù hợp vào message; consumer đọc metadata và đưa nó vào trace/log mới hoặc nối bằng quan hệ link khi luồng không còn là một lời gọi lồng nhau. Nếu một service quên truyền context, đoạn trace có thể bị đứt. Nếu ID bị tạo lại ở mỗi hop, ta không còn tìm được toàn bộ hoạt động.

Mã giống nhau giúp truy vấn các dữ kiện cùng luồng; nó không chứng minh service mang ID đó gây ra lỗi. Cũng không nên coi correlation ID là quyền truy cập hoặc nhét dữ liệu bí mật vào trường context. [OpenTelemetry giải thích context propagation](https://opentelemetry.io/docs/concepts/context-propagation/) và việc các signal có thể chia sẻ ngữ cảnh.

Một correlation ID (mã duy nhất; ví dụ trong sách là GUID) được tạo ở lời gọi đầu và truyền qua mọi service phía sau, rồi ghi vào từng log có cấu trúc. Nhờ đó ta có thể gom các dòng của cùng một đăng ký khách hàng, kể cả khi payment service là nơi duy nhất báo lỗi. Figure 8-5 minh họa ID giống nhau qua web frontend, registration, postal, email và payment. Muốn dựng lại cả call chain, mọi service phải chuyển tiếp ID theo cùng quy ước; chỉ một chỗ quên cũng làm mất đoạn quan trọng. Vì retrofit sau sự cố khó, hãy thiết kế propagation sớm, nhất là khi có event-driven flow.

Một thư viện client dùng chung thật mỏng có thể tự thêm correlation header cho HTTP và giữ cách gọi độc lập với service provider. Sách nhắc Zipkin dựa trên ý tưởng Dapper như ví dụ tracing liên-service; ở ấn bản đó, Zipkin cần client và hệ thu thập riêng nên tác giả ưu tiên dùng logs đã gom sẵn nếu đủ. Đây là đánh đổi của thời điểm xuất bản, không phải kết luận rằng distributed tracing ngày nay không cần thiết: chọn thêm backend khi câu hỏi điều tra cần span, timing hoặc topology mà log correlation không trả lời được.

## 11. Synthetic monitoring hỏi hệ thống còn làm được việc có nghĩa không

Một CPU ở mức “bình thường” không chứng minh khách hàng có thể hoàn tất checkout. Synthetic transaction tạo một thao tác đại diện, ví dụ đăng nhập bằng tài khoản kiểm thử, tìm sản phẩm và đặt một đơn giả, rồi xác nhận kết quả quan sát được. Nó kiểm tra semantics của luồng từ góc nhìn gần với người dùng hơn một chỉ số tài nguyên.

Synthetic check bổ sung chứ không thay metrics nội bộ. Nếu nó báo thất bại, metrics và trace giúp tìm lý do. Thiết kế dữ liệu kiểm thử phải chịu được việc chạy lặp: dùng tài khoản/sản phẩm riêng, tránh gửi thư thật, tính phí thật hoặc tạo giao dịch khó xóa. Một lần chạy có thể timeout sau khi tác dụng phụ đã xảy ra; lần tiếp theo phải phân biệt request kiểm thử cũ với request mới.

Khi traffic thật thấp hoặc chưa có traffic, kiểm tra bên ngoài giúp phát hiện một số lỗi mà tỷ lệ request thực không thể cho thấy. Nhưng synthetic checks cần được báo cáo riêng hoặc có quy tắc đưa vào SLI rõ ràng. Không cộng chúng vào mẫu request người dùng một cách âm thầm vì chúng có thể làm tỷ lệ đẹp hơn hoặc xấu hơn thực tế.

Ví dụ synthetic monitoring trong sách được xây cho một ngân hàng đầu tư: sự kiện thị trường phải được định giá trong dưới mười giây qua khoảng năm service, trong đó một service dùng lưới tính toán mượn CPU nhàn rỗi từ khoảng 250 máy để bàn. Metric CPU và latency thấp tầng lúc đó quá nhiễu để nói hệ có hoàn tất nghiệp vụ không. Mỗi phút, một job Nagios đưa fake market event vào queue; hệ xử lý như event thật nhưng ghi kết quả vào “junk book” chỉ dành cho kiểm thử. Nếu không thấy kết quả trong hạn, kiểm tra báo lỗi.

Điểm mạnh của phép thử là đi xuyên qua hành trình có nghĩa với hệ thống, chứ không chỉ thấy process còn sống. Tác giả cũng cảnh báo bằng câu chuyện một công ty thương mại điện tử vô tình chạy test lên hệ đặt hàng production và phải nhận rất nhiều máy giặt ở văn phòng. Dữ liệu, tài khoản và side effect của synthetic test phải được tách rõ; một test hữu ích không được biến thành giao dịch thật.

## 12. Health check báo khả năng nhận traffic, không phải toàn bộ SLO

Health check API cho hạ tầng biết instance đã sẵn sàng phục vụ hay đang gặp lỗi khiến nó không nên nhận traffic. Một instance vừa khởi động có thể còn tạo connection pool hoặc nạp cấu hình; process vẫn chạy nhưng chưa sẵn sàng. Ngược lại, process đang chạy nhưng mất kết nối tới dependency bắt buộc có thể không xử lý được request.

Check connection tới database hoặc broker giúp nhận biết một loại lỗi. Synthetic transaction kiểm tra sâu hơn nhưng chậm và có thể gây tác dụng phụ. Health endpoint chi tiết có ích cho người vận hành nhưng có thể lộ topology hoặc thông tin nhạy cảm nếu mở công khai. Cần giới hạn audience và mức chi tiết.

Không nên biến mọi lỗi dependency thành liveness failure nếu hệ thống sẽ restart tất cả instance trong lúc dependency gặp sự cố. Restart hàng loạt có thể làm giảm thêm capacity và tạo vòng lặp lỗi. Readiness, liveness và user-visible SLI trả lời những câu hỏi khác nhau; bài [replica và health check](/vi/notes/system-design/replicated-services-load-balancing-and-sessions/) đi sâu hơn vào quyết định routing.

Health endpoint chỉ hữu ích khi hệ thống triển khai thật sự gọi nó theo chu kỳ và dùng kết quả để quyết định routing hoặc thay instance. Một phép kiểm tra có thể mở connection tới database rồi chạy test query; cách sâu hơn là chạy synthetic transaction mô phỏng một phần API, nhưng nó tốn thời gian và công thực thi hơn. Chỉ kiểm tra dependency thiết yếu cho khả năng nhận traffic, tránh để một dependency tùy chọn làm tất cả replica bị đánh dấu không khỏe. Nội dung trả về chi tiết giúp debug nhưng có thể để lộ topology hoặc trạng thái nội bộ, nên cần giới hạn người được truy cập và mức chi tiết.

## 13. Theo dõi dependency để thấy nơi lỗi có thể lan

Một request có thể chỉ lỗi khi nó gọi service khác, dù từng process đều đang chạy. Với mỗi dependency quan trọng, theo dõi latency, số lần gọi, kết quả, timeout và mức sử dụng tài nguyên liên quan. Tổng hợp theo dependency giúp nhận biết vấn đề xảy ra trên toàn hệ thống hay chỉ một consumer/instance.

Ví dụ, Checkout báo timeout khi gọi Pricing. Đây là triệu chứng ở Checkout và dấu hiệu về một dependency. Pricing có thể chậm do pool cạn; cũng có thể Checkout gửi request lớn hơn, một network path mất gói, hoặc phiên bản mới thêm lời gọi. Cần nhìn cả metric phía caller và phía callee trước khi chốt nơi có lỗi.

Khi dependency chậm, caller có thể giữ worker/connection chờ, thử lại, rồi làm tải tăng thêm. Circuit breaker hoặc giới hạn concurrency có thể bảo vệ một phần hệ thống, nhưng chúng không cho biết nguyên nhân. Xem [timeout, retry và các giới hạn khi gọi qua mạng](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/) để hiểu cơ chế giảm ảnh hưởng.

Monitoring là nơi cần quy ước chung rõ ràng: log ở một format có thể tìm kiếm; metric cùng đơn vị và tên có nghĩa tương ứng; mọi instance mới gửi về cùng nơi. Nếu một service ghi `ResponseTime` còn service khác ghi `RspTimeSecs`, dashboard không thể so sánh an toàn chỉ bằng tên. Một image cấu hình sẵn collector/log pipeline và thư viện metric mỏng có thể giúp “làm đúng” dễ hơn. Sách dùng Logstash, collectd và Graphite làm ví dụ theo thời điểm xuất bản; hãy giữ bài học về default và naming, không mặc định chọn lại các tool đó.

## 14. Chuẩn hóa đủ để ghép dữ liệu, không xóa quyền lựa chọn

Nếu một service ghi <code>response_time_ms</code>, service khác ghi <code>RspTimeSecs</code>, cùng một dashboard cần biết quy đổi và semantics của từng tên. Thống nhất một số trường nền như service name, environment, version, operation, time unit, outcome và trace context giúp aggregate và so sánh có ý nghĩa.

Chuẩn hóa không có nghĩa mọi domain phải phát đúng cùng một metric nghiệp vụ. “Đơn được tạo” có nghĩa khác “job hoàn tất”. Dùng một thư viện mỏng, cấu hình mặc định hoặc collector chung giúp nhóm làm đúng dễ hơn; abstraction quá nặng có thể che mất semantics và làm việc nâng cấp khó. Service mesh có thể quan sát một số network hop, nhưng không biết liệu response đó có nghĩa nghiệp vụ đã hoàn tất hay không.

Sách *Microservices Patterns* phân biệt phần developer instrument trong service với phần operations thu thập, lưu và cảnh báo. Ranh giới này còn hữu ích: team ứng dụng chịu trách nhiệm phát ra tín hiệu có nghĩa; đội nền tảng chịu trách nhiệm pipeline/retention/availability của telemetry; hai bên cùng quyết định schema, SLO và quy trình trực.

## 15. SLI, SLO, SLA và error budget là bốn khái niệm khác nhau

Một metric chưa tự động là SLI. SLI (*service-level indicator*) là phép đo được định nghĩa để biểu diễn một khía cạnh dịch vụ mà người dùng quan tâm. SLO (*service-level objective*) đặt mục tiêu cho SLI trong một khoảng thời gian. Error budget là phần vi phạm được cho phép bởi mục tiêu đó. SLA (*service-level agreement*) là thỏa thuận với khách hàng có thể gắn hậu quả nếu không đạt mục tiêu.

Ví dụ, <em>“p99 latency là 240 ms”</em> là một quan sát metric. <em>“Trong 30 ngày, ít nhất 99% request hợp lệ đến Checkout trả kết quả đúng trong 300 ms”</em> là một SLO nếu cách đo được xác định. Nếu mục tiêu 99%, phần lỗi cho phép là 1% của population đã chọn trong cửa sổ đó. Nếu có hợp đồng hoàn tiền khi không đạt, đây còn là một SLA với hậu quả cụ thể.

Target không nên được chọn chỉ vì hệ thống hiện đang đạt con số đó. SLO vừa phải phản ánh hành vi người dùng cần, vừa phải có thể kiểm chứng và dẫn tới quyết định. [Google SRE định nghĩa SLI/SLO/SLA và khuyến nghị chọn mục tiêu từ nhu cầu người dùng](https://sre.google/sre-book/service-level-objectives/).

## 16. Viết SLI sao cho hai người cho cùng một kết quả

Để đo một SLI, người khác phải biết request nào thuộc mẫu, “tốt” có nghĩa gì, đo ở đâu và tổng hợp trong khoảng nào. Với latency, chỉ ghi “99% dưới 300 ms” còn thiếu route, vùng, client/server boundary, request class và quy tắc với timeout.

Một đặc tả latency có thể nói: “Trong mỗi cửa sổ 30 ngày, ít nhất 99% request hợp lệ của <code>POST /checkout</code> được đo từ lúc gateway nhận request tới khi trả response đúng trong không quá 300 ms; lời gọi kiểm tra sức khỏe không thuộc mẫu.” Nếu timeout được xem là bad event, ghi rõ điều đó. Nếu muốn đo trải nghiệm trình duyệt, thêm client-side measurement; thời gian backend không bao phủ thời gian tải JavaScript hay render trang.

Với event-based SLI, tử số là số event tốt và mẫu số là toàn bộ event đủ điều kiện. Khi không có request, tỷ lệ không tự nhiên bằng 100%: mẫu số bằng không nên tỷ lệ chưa xác định. Cần một synthetic SLI, availability-by-time SLI hoặc chính sách khác để biểu diễn “dịch vụ không nhận traffic”; đừng chia 0/0 rồi diễn giải thành khỏe.

## 17. Chọn vài chỉ số đại diện thay vì biến mọi metric thành mục tiêu

Một service user-facing thường cần latency, traffic, errors và saturation. Đây là bốn góc nhìn hữu ích để bắt đầu, không phải bộ SLO bắt buộc cho mọi hệ thống:

| Tín hiệu | Nó cho biết | Câu hỏi trong incident |
| --- | --- | --- |
| Latency | Thời gian phục vụ request | Người dùng đang đợi bao lâu? Đuôi phân phối đổi ở route nào? |
| Traffic | Nhu cầu đang tới | Tải tăng, giảm hoặc đổi thành phần ra sao? |
| Errors | Request không đạt kết quả yêu cầu | Mã lỗi, lỗi nghiệp vụ hoặc response sai tăng ở đâu? |
| Saturation | Tài nguyên nào đang bị lấp đầy hoặc sắp chạm giới hạn | Pool, queue, CPU, memory hay file descriptor đang gần đầy? |

Saturation thường tăng trước khi process crash. Một pool có giới hạn 100 connection đang có 100 connection bận và 400 request chờ có thể tạo latency dài dù error rate chưa tăng. Cũng cần metric dự báo như tốc độ đầy disk nếu sự cố sẽ xảy ra trước lần kiểm tra tiếp theo. Google SRE gọi latency, traffic, errors và saturation là “four golden signals”, nhưng metric và SLO còn phải khớp với loại service.

Với storage, thêm durability; với job queue, thêm age của message cũ nhất và end-to-end completion time; với thao tác nghiệp vụ, thêm correctness. Không đặt SLO cho mọi CPU gauge; chọn số ít SLI đại diện cho những hành vi đã ảnh hưởng đến người dùng hoặc hợp đồng nội bộ.

## 18. Percentile cho thấy đuôi chậm, nhưng cần gộp dữ liệu đúng

Average có thể giữ nguyên trong khi một nhóm request chậm đi rất nhiều. p50 cho biết trải nghiệm quanh trung vị; p99 cho biết ngưỡng mà khoảng 99% mẫu nằm bên dưới trong cửa sổ và population đã chọn. Cả hai đều cần số mẫu, phân nhóm và thời gian đo để diễn giải.

Percentile từ hai instance không thể được cộng hoặc lấy trung bình đơn giản để ra percentile của toàn cụm. Nếu một instance xử lý 100 request và instance khác 100.000 request, mỗi p99 có trọng lượng mẫu rất khác nhau. Cần gộp phân phối bằng histogram/buckets hoặc cấu trúc thống kê phù hợp rồi tính percentile trên population cần đo. Đừng lấy average của các p99 service con làm user p99.

Định nghĩa “bad latency” theo ngưỡng đáp ứng nhu cầu thường giúp SLI dễ giải thích hơn một percentile đơn lẻ: đếm tỷ lệ request hoàn tất đúng trong không quá X ms. Percentile vẫn hữu ích để nhìn hình dạng phân phối và tìm tail; hai phép đo có thể cùng tồn tại nhưng trả lời câu hỏi khác nhau. Google SRE giải thích vì sao percentile bộc lộ tail latency và aggregation cần được định nghĩa rõ trong [chương SLO](https://sre.google/sre-book/service-level-objectives/).

## 19. Ví dụ: p99 xấu đi nhưng error rate vẫn thấp

Giả sử Checkout đặt hai mục tiêu minh họa: 99% request hợp lệ trả kết quả đúng trong 300 ms qua cửa sổ 30 ngày; và tỷ lệ lỗi server thấp hơn một ngưỡng riêng. Đây là hai SLI khác nhau, không được gộp thành một con số “healthy”. Trong một lát cắt 5 phút có 10.000 request:

| Kết quả trong 5 phút | Số request |
| --- | ---: |
| Thành công trong 300 ms | 9.800 |
| Thành công nhưng chậm hơn 300 ms | 198 |
| Timeout hoặc HTTP 5xx | 2 |
| Tổng | 10.000 |

Error rate theo status là 2/10.000 = 0,02%. Con số này thấp. Nhưng nếu SLI latency yêu cầu request vừa thành công vừa trong 300 ms, chỉ 9.800/10.000 = 98% là tốt trong lát cắt này. Ta thấy p99 tăng lên 1,1 giây trong khi phần lớn request vẫn nhanh. Cửa sổ 5 phút chưa đủ để kết luận SLO 30 ngày đã hết ngân sách; nó cho thấy một tốc độ vi phạm cần đánh giá trên đúng cửa sổ SLO.

Với target minh họa 99%, ngân sách cho phép 1% event xấu. Tỷ lệ xấu 2% trong lát cắt này đang tiêu ngân sách nhanh gấp hai lần tốc độ mục tiêu, nếu mẫu và cách tính tương ứng. Nếu hiện tượng kéo dài với tải và mẫu tương tự, budget sẽ cạn sớm hơn; dữ liệu toàn cửa sổ mới cho biết đã dùng bao nhiêu. Không suy ra mức độ incident chỉ từ p99 hoặc error rate riêng lẻ.

## 20. Từ triệu chứng tới nơi xảy ra chậm

Ta chuyển từ dashboard tổng sang trace của request chậm. Các khoảng bên dưới là dữ liệu minh họa; giá trị span lồng nhau không được cộng hai lần:

~~~mermaid
sequenceDiagram
    participant U as User
    participant G as API Gateway
    participant C as Checkout
    participant P as Pricing
    participant DB as PostgreSQL
    U->>G: POST /checkout
    G->>C: validate + create
    C->>P: calculate price
    P->>DB: query price rules
    DB-->>P: 45 ms
    P-->>C: Pricing hoàn tất sau 1.08 s
    C-->>G: response
    G-->>U: response sau 1.2 s
~~~

Mẫu chậm cho thấy gateway chiếm khoảng 1,2 giây, Pricing khoảng 1,08 giây, nhưng query database trong chính mẫu đó chỉ 45 ms. Đây là manh mối, chưa phải kết luận. Có thể thời gian còn lại nằm ở pool wait trước khi query, lock trong Pricing, xử lý giá, request tới một dependency chưa được instrument, hoặc span không ghi đủ nội dung.

Tiếp theo phân metric theo operation và instance: thời gian chờ lấy connection, số connection đang dùng, số waiter trong pool, request rate, CPU, queue và phiên bản binary/config. Nếu pool wait tăng cùng lúc query duration ổn định, giả thuyết “chờ connection” được củng cố. Logs mang trace ID có thể cho biết request bị retry hay pool đã báo timeout. Nếu hai metric không đổi, quay lại các khả năng khác thay vì ép dữ liệu theo giả thuyết đầu.

Khi đã khoanh được service hoặc operation, profiler trả lời một câu hỏi hẹp hơn trace: đoạn code nào đang tiêu thụ CPU hoặc memory? Flame graph có thể cho thấy call path tốn tài nguyên; database profiling và slow-query log giúp tìm query chậm. *Designing Web APIs* lưu ý profile trong môi trường phát triển có thể không tái hiện vấn đề production, nhất là khi khác dữ liệu hoặc pattern tải. Nếu cần, hãy lấy mẫu có giới hạn trên một phần traffic production, rồi đối chiếu kết quả profile với latency, tần suất gọi và telemetry của request. Hình flame graph Stackdriver trong sách là ví dụ minh họa từ thời điểm xuất bản, không phải khuyến nghị chọn một sản phẩm hiện hành. OpenTelemetry hiện có signal [Profiles](https://opentelemetry.io/docs/concepts/signals/profiles/) ở trạng thái Alpha: profile mẫu stack/resource usage và có thể nối với trace/span để lần từ request chậm tới code tiêu tốn CPU hoặc memory. Loại profile dùng được tùy runtime và profiler; profile bổ sung cho trace/metric, không thay phép đo SLI trên toàn population.

Khi tối ưu throughput của API, dùng cùng trình tự: đo bottleneck trước, kiểm tra tải gần peak dự kiến, rồi chỉ thay đổi nơi số liệu cho thấy giới hạn. Một lỗi dễ lọt qua trace ở mức service là handler gọi database một lần cho từng phần tử trong vòng lặp; xem từng query riêng có thể thấy nhanh, nhưng một request lớn vẫn khuếch đại số lần truy cập. Đối chiếu số query trên mỗi operation với kích thước batch và tải đồng thời sẽ làm lộ kiểu tăng chi phí này; phần index và query plan thuộc [bài thiết kế index](/vi/notes/database/index-design-and-query-performance/). Tối ưu sớm theo cảm giác hoặc chỉ chạy benchmark một request nhỏ có thể che mất bottleneck thật.

Dashboard SLO cho biết user-facing latency xấu; dashboard chi tiết giúp thấy dependency; trace cho biết chặng của một request; logs cho biết sự kiện ở chặng đó. Đây là các mức phóng đại nối tiếp nhau, không phải ba biểu đồ thay thế lẫn nhau.

## 21. Suy luận nguyên nhân bằng giả thuyết có thể bác bỏ

Một trace ghi lại thứ tự và thời gian quan sát được. Nó không chứng minh rằng span dài là nguyên nhân gốc; span dài có thể là hậu quả của downstream chậm, tải cao hoặc deadline bị truyền sai. Tương quan thời gian với một deployment cũng chỉ tạo manh mối. Có thể cùng lúc có campaign marketing làm traffic tăng.

Hãy nêu giả thuyết dưới dạng dự đoán: “Nếu pool wait là nguyên nhân, các instance bị ảnh hưởng sẽ có active connection chạm giới hạn, số waiter tăng và SQL execution time vẫn gần baseline; instance không bị ảnh hưởng sẽ không có ba dấu hiệu đó.” Sau đó so sánh các cohort, kiểm tra timeline thay đổi, xem log/span và nếu an toàn thì thử một canary hoặc rollback có kiểm soát.

Nếu dấu hiệu dự đoán không xuất hiện, bác bỏ hoặc sửa giả thuyết. Nếu rollback làm latency hạ đồng thời pool wait giảm trên cùng workload, bằng chứng mạnh hơn nhưng vẫn cần kiểm tra tác dụng phụ và điều kiện thử. Trong incident thật, trước tiên giảm ảnh hưởng cho người dùng; điều tra nguyên nhân sâu hơn sau khi hệ thống ổn định.

## 22. Error budget biến SLO thành quyết định vận hành

Với ratio-based SLI, nếu SLO yêu cầu ít nhất 99,9% event tốt trong cửa sổ 30 ngày, error budget là tối đa 0,1% event xấu trong cùng population/cửa sổ. Nếu có 1.000.000 request đủ điều kiện, budget tương ứng 1.000 request xấu. Budget không phải quota lỗi cho phép chủ động tiêu hết; nó là thước đo mức rủi ro reliability đang dùng.

Burn rate cho biết tốc độ tiêu budget so với tốc độ vừa đủ để dùng hết budget vào cuối cửa sổ. Với target 99,9%, error ratio 0,2% tương ứng burn rate 2 nếu cùng định nghĩa SLI; duy trì ở mức đó sẽ tiêu hết budget trong khoảng một nửa cửa sổ. Tính toán phải dùng đúng population, cửa sổ và cách tổng hợp SLO. Không trộn request count với thời gian uptime nếu objective không dùng cùng đơn vị.

Một alert trên một cửa sổ ngắn dễ bắt outage lớn nhưng cũng có thể nhiễu. Một cửa sổ rất dài làm chậm phát hiện và giữ alert firing sau khi đã phục hồi. Multi-window/multi-burn-rate alert xem cả tốc độ tiêu nhanh lẫn lỗi nhỏ nhưng kéo dài; mức nào page, mức nào tạo ticket phụ thuộc service, lượng traffic và khả năng trực. Google SRE công bố các con số khởi điểm cho từng mức budget consumption, nhưng chúng không phải mặc định phù hợp cho mọi hệ; xem [hướng dẫn alert theo SLO](https://sre.google/workbook/alerting-on-slos/).

## 23. Alert dành cho hành động, dashboard dành cho điều tra

Một alert nên cho người nhận biết điều gì vượt ngưỡng, ảnh hưởng ai, mức độ khẩn ra sao và bước đầu tiên ở đâu. Page phù hợp khi cần người trực phản ứng ngay để bảo vệ người dùng hoặc budget. Ticket phù hợp với xu hướng có thời gian xử lý. Email hoặc dashboard cập nhật không tự cần đánh thức người trực.

Có thể đánh giá alert qua bốn câu hỏi: alert đúng sự kiện nghiêm trọng đến đâu (precision), có bỏ lỡ sự kiện quan trọng không (recall), mất bao lâu mới báo (detection time), và sau khi hết lỗi mất bao lâu mới tắt (reset time). Ngưỡng trên metric nội bộ có thể hữu ích để cảnh báo saturation sắp tới; page trực vì một host CPU nhích nhẹ thường không giúp giảm user impact.

Dashboard không nên là một bức tường đồ thị. Trang đầu cần cho người xem biết SLI hiện tại so với mục tiêu, traffic và saturation; tiếp theo là thay đổi gần đây, vùng/route/phiên bản bị ảnh hưởng, dependency, rồi liên kết trace/log để tìm sâu. Người trực cần thứ cần biết ngay; người làm capacity planning cần xu hướng dài hạn; quản lý sản phẩm có thể cần metric hành vi. Một dashboard dùng cho mọi audience thường làm cả ba khó tìm điều họ cần.

Audience cũng quyết định dữ liệu nào cần tạo hành động ngay. Test synthetic thất bại có thể cần báo support trực; CPU tăng 2% trong tuần có thể chỉ hữu ích khi lập kế hoạch capacity; doanh thu giảm 25% sau release có thể cần người phụ trách sản phẩm xem ngay; lượt tìm “Justin Bieber” tăng 5% trong một giờ thường không đáng đánh thức cả nhóm. Hãy hỏi người xem cần biết gì ngay, điều gì có thể tra cứu sau, và họ muốn nhận thông tin theo cách nào. Page, ticket, dashboard hay báo cáo định kỳ không thể dùng thay nhau cho mọi audience.

Với dashboard định lượng, Newman gợi ý *Information Dashboard Design: Displaying Data for At-a-Glance Monitoring* của Stephen Few để tìm hiểu sâu hơn cách trình bày thông tin sao cho người xem nắm được điều quan trọng nhanh chóng. (*Building Microservices*, chương 8, p.165.)

## 24. Hỏi đúng người và giữ ranh giới trách nhiệm rõ

Developer chịu trách nhiệm instrument service để phát metric, log, trace, health check và thông tin nghiệp vụ có nghĩa. Operations hoặc platform team chịu trách nhiệm cho pipeline thu thập, lưu trữ, dashboard và cảnh báo ở hạ tầng. Team sản phẩm, người trực và người vận hành cần cùng thống nhất điều gì được coi là tốt, SLO nào có tác dụng và alert nào thật sự cần hành động.

Một microservice chassis hoặc thư viện dùng chung có thể chuẩn hóa tên service, cách thêm trace context, format log và metric nền. Một service mesh có thể thêm thông tin về network hop hoặc điều khiển traffic. Hai loại này không biết chắc một thao tác nghiệp vụ thành công theo nghĩa sản phẩm; metric nghiệp vụ, quy tắc SLI và một số span vẫn cần ở application. Giữ abstraction mỏng và cho phép truy cập raw signal khi cần điều tra.

Figure 11.17 ở p411 đặt service mesh thành một tầng riêng trên hạ tầng triển khai: traffic giữa service đi qua tầng này để nó đo hoặc điều khiển các network hop. Vì vậy, mesh có thể giúp ta quan sát độ trễ và lỗi của lời gọi service-to-service, nhưng không tự biết một đơn hàng đã được xác nhận hay một quy trình nghiệp vụ đã hoàn tất. Các metric và span mô tả ý nghĩa nghiệp vụ vẫn cần được tạo ở application.

Không phải mesh hiện đại nào cũng dùng cùng một kiểu proxy. [Istio ambient mode](https://istio.io/latest/docs/ambient/overview/) dùng proxy L4 theo node và có thể thêm waypoint proxy cho tính năng L7; tài liệu [traffic management của Istio](https://istio.io/latest/docs/concepts/traffic-management/) mô tả cách proxy tham gia vào luồng request. Đây là ví dụ triển khai hiện hành, không phải giả định rằng mọi mesh đều đặt một sidecar giống nhau cạnh từng service.

Figure 11.9 mô tả các điểm phát tín hiệu trong một service: health-check API, logging adapter, trace exporter, metrics exporter và exception reporter; quanh service còn có pipeline/server thu thập. Ý chính không phải phải chọn đúng những framework trong hình. Developer chịu trách nhiệm cho endpoint và telemetry phản ánh đúng trạng thái/hoạt động của service; operations hoặc platform chịu trách nhiệm gọi health check, gom log, lưu dữ liệu và vận hành dashboard/alert. Audit log xuất hiện như một pattern riêng, với mục tiêu và quyền truy cập khác log chẩn đoán; phần đó được giải thích ở bài security.

Figure 11.16 ở p409 đưa các mối quan tâm này vào một microservice chassis: service dùng framework chung cho cấu hình, health check, application metrics, service discovery, circuit breaker, tracing và logging để tập trung viết business logic. Đổi lại, framework cần phù hợp với ngôn ngữ/platform, được nâng cấp và vận hành như một dependency chung; khi trách nhiệm chỉ còn ở networking layer, service mesh là hướng khác mà chương mới mở ở trang kế tiếp. Phần chi tiết mesh được để cho block sau.

## 25. Exception tracking và audit log có mục đích riêng

Exception tracking gom các lỗi kỹ thuật lặp lại, nhóm các stack trace giống nhau, thông báo nhóm phát triển và theo dõi việc xử lý. Một exception không luôn đồng nghĩa với incident người dùng; nó có thể là input bị từ chối dự kiến hoặc lỗi đã được bắt và fallback thành công. Cần kết hợp với SLI và severity thay vì page mỗi lần có stack trace.

§11.3.5 nêu ba nhược điểm khi chỉ tìm exception trong log: stack trace nhiều dòng khó xử lý như một log entry, không có vòng đời theo dõi đã sửa hay chưa, và các exception trùng có thể tạo nhiều ticket thủ công. Một exception-tracking service nhận lỗi qua API hoặc client library, loại bản ghi trùng, báo cho team và giữ giao diện xem cũng như quản lý trạng thái xử lý. Client library có thể tự bắt một số exception ở framework boundary, nhưng vẫn cần xác nhận lỗi nào đáng gửi và loại bỏ token/PII khỏi payload.

Audit log ghi ai đã thực hiện hành động nào trên đối tượng nghiệp vụ nào. Nó hỗ trợ điều tra an ninh, chăm sóc khách hàng và tuân thủ; vì vậy thường cần độ bền, quyền truy cập và retention khác log debug. Log request và trace ID hữu ích để chẩn đoán, nhưng không tự thay audit record đã được định nghĩa đầy đủ. Audit data cũng không nên bị đưa vào label metric có cardinality cao.

## 26. Một quy trình suy luận sự cố có thể lặp lại

Khi bắt đầu điều tra, dùng trình tự ngắn này để không nhầm dữ kiện với giả thuyết:

1. **Xác nhận triệu chứng:** hành vi user-visible nào xấu, bắt đầu lúc nào, vùng/route/nhóm user nào bị ảnh hưởng?
2. **Đo phạm vi:** SLI, denominator, cửa sổ, mẫu traffic và error budget hiện ra sao? Có thể đang nhìn nhầm một route hoặc percentile không?
3. **Khoanh vùng:** traffic, phiên bản, region, dependency và saturation nào đổi cùng thời điểm?
4. **Theo một request:** mở trace chậm đại diện; đọc span cha-con, khoảng chờ và logs có cùng trace context.
5. **Nêu giả thuyết:** viết rõ nếu giả thuyết đúng thì metric/log/trace nào phải thay đổi.
6. **Kiểm chứng an toàn:** so sánh cohort, deployment, cấu hình hoặc thử một thay đổi có thể đảo ngược.
7. **Giảm ảnh hưởng rồi học lại:** khôi phục user path trước; sau đó cập nhật instrumentation, dashboard, SLO hoặc quy trình nếu điều tra vừa qua không thể trả lời một câu hỏi quan trọng.

Học từ incident cần tập trung vào điều kiện của hệ thống: thiết kế nào cho phép lỗi lan rộng, tín hiệu nào đến muộn, quyết định nào thiếu thông tin và ranh giới phối hợp nào chưa rõ. Cách nhìn không đổ lỗi cá nhân không xóa trách nhiệm; nó giúp nhóm tìm thay đổi có thể ngăn lần lặp lại, rồi giao người phụ trách và theo dõi đến khi hoàn tất. Newman dùng các buổi diễn tập lỗi của Google và Netflix để minh họa việc đưa kỹ sư gần hơn với vận hành và học từ kết quả. Đó là ví dụ trong bối cảnh của cuốn sách, không phải yêu cầu mọi tổ chức phải sao chép mô hình trực ca hay bộ công cụ của họ.

Các bước này không buộc nguyên nhân phải nằm trong một service. Một incident có thể là tổ hợp của traffic đổi, capacity thiếu và retry tạo thêm tải. Dữ liệu được gắn identity, thời gian và ranh giới nhất quán giúp kiểm tra các yếu tố cùng xuất hiện mà không khẳng định quá mức.

Có thể dùng checklist cuối chương để rà hệ thống. Với mỗi service, ít nhất đo response time inbound; bổ sung error rate và metric ứng dụng; theo dõi response time/error của mọi downstream; thu metric theo quy ước chung; gửi logs tới một kho có thể truy vấn; và quan sát OS để tìm process bất thường cũng như lập kế hoạch capacity. Ở cấp hệ thống, ghép host metrics với application metrics; xem metric theo toàn hệ, service và host; giữ đủ lịch sử để nhận ra trend; dùng một nơi tập trung cho logs; truyền correlation ID; và chia alert/dashboard theo người cần hành động.

Phần cuối chương đề xuất xem xét gom event nghiệp vụ và vận hành qua một hệ thống xử lý event chung. Chi tiết hướng dữ liệu batch/stream và event routing được định tuyến sang [bài tích hợp dữ liệu](/vi/notes/messaging/batch-stream-models-and-data-integration/); ở đây chỉ cần giữ câu hỏi kiến trúc: dữ liệu nào cần sẵn sàng ngay để ra quyết định sau mỗi release?

## 27. Tự kiểm tra: dashboard phải phân biệt các giai đoạn nào?

Checkout p99 tăng nhưng 5xx không đổi. Dashboard cần cho thấy những giai đoạn request nào để người trực phân biệt gateway, xử lý nghiệp vụ và dependency?

**Lời giải:** Trên tầng tổng quan, hiển thị SLI đầu-cuối từ ranh giới đã chọn, traffic và tỷ lệ lỗi theo route/vùng/phiên bản. Ở tầng điều tra, phân rã trace theo thời gian nhận tại edge/gateway, thời gian chờ hoặc xử lý trong Checkout, từng lời gọi downstream như Pricing/Inventory, thao tác database/broker nếu được instrument, rồi thời điểm trả response. Cho truy vấn metric saturation/queue/pool tương ứng và link tới logs bằng trace ID. Nếu downstream chạy song song, dashboard phải biểu diễn thời gian chồng lấn thay vì cộng span duration. Một trace chỉ nói request này đi qua các chặng ấy; ta cần so sánh nhiều request/cohort và kiểm tra giả thuyết trước khi gọi một chặng là nguyên nhân.

## 28. Đọc tiếp

- [Đặt yêu cầu cho backend](/vi/notes/system-design/backend-requirements-and-quality-attributes/) — chất lượng, SLI/SLO cơ bản và percentile.
- [Độ trễ, tải và hàng đợi](/vi/notes/system-design/capacity-latency-and-queueing/) — latency, throughput, queueing và saturation.
- [Replica, load balancing và session](/vi/notes/system-design/replicated-services-load-balancing-and-sessions/) — health check và routing giữa instance.
- [Timeout và retry](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/) — deadline, retry và ảnh hưởng lên dependency.
- [Giao tiếp service và hợp đồng](/vi/notes/system-design/service-communication-and-contract-boundaries/) — correlation, event và ranh giới giao tiếp.
- [Serverless, FaaS và event handler](/vi/notes/system-design/serverless-event-handlers-and-boundaries/) — telemetry xuyên qua các lần invocation.
- *Information Dashboard Design: Displaying Data for At-a-Glance Monitoring*, Stephen Few — sách Newman gợi ý để tìm hiểu cách trình bày dashboard cho người xem.
- *Lightweight Systems for Realtime Monitoring*, Sam Newman — sách Newman gợi ý ở cuối chương để đọc thêm về xử lý và định tuyến event phục vụ monitoring thời gian thực.

## Nguồn và phạm vi

- Arnaud Lauret, *Designing Web APIs*, chương 6 “Finding the Bottlenecks”, PDF vật lý pp.96–98 (trang in 82–84): bốn họ bottleneck—disk I/O, network I/O, CPU và memory; theo dõi method API thường xuyên/chậm; dùng code profiler và database profiling/slow-query log; hình 6-1 minh họa flame graph. Hướng dẫn load test và tìm capacity được nối sang bài capacity; các tên cloud monitoring trong sách phản ánh thời điểm xuất bản, không phải bảng sản phẩm hiện tại.
- Arnaud Lauret, *Designing Web APIs*, chương 6, PDF pp.103–104: kiểm tra bottleneck và tải gần peak trước khi tối ưu; tránh query database theo từng phần tử trong vòng lặp của một request. Các mục còn lại trong checklist throughput được định tuyến sang note capacity, index, cache, replica và async job.

- Sam Newman, *Building Microservices*, chương 8 “Monitoring”, physical PDF pp.175–188: thu thập và drill-down ở host/service/system, metrics ứng dụng, synthetic/semantic monitoring, correlation ID, dependency cascade, chuẩn hóa và audience.
- Sam Newman, *Building Microservices*, chương 11 “Resilience”, physical PDF pp.230–231: diễn tập lỗi và cách tổ chức học từ failure. Các ví dụ DiRT/Netflix được giữ theo bối cảnh thời điểm sách xuất bản; không suy ra rằng một công cụ hay mô hình vận hành phù hợp với mọi đội.
- Chris Richardson, *Microservices Patterns*, chương 11, physical PDF pp.378–412. R0394 đọc pp.394–401: p394 Figure 11.8 pull configuration thuộc W154; pp.395–401 và Figures 11.9–11.12 thuộc W153. R0402 đọc pp.402–409: Figures 11.13–11.16 và Listing 11.1 bao quát trace instrumentation, metrics, exception tracking và chassis. R0410 đọc pp.410–412: Figure 11.17 chuyển các network hop và một phần telemetry sang service mesh; p412 routing theo version nối sang W156 để giải thích deploy/release. R0413 bắt đầu Chương 12. Các ví dụ Nagios, Graphite, ELK, Spring/Zipkin, Micrometer/Prometheus và tên mesh trong sách được xem theo thời điểm xuất bản, không phải khuyến nghị công cụ hiện hành.
- OpenTelemetry — [Observability primer](https://opentelemetry.io/docs/concepts/observability-primer/), [Metrics](https://opentelemetry.io/docs/concepts/signals/metrics/), [Logs](https://opentelemetry.io/docs/concepts/signals/logs/), [Traces](https://opentelemetry.io/docs/concepts/signals/traces/), [Context propagation](https://opentelemetry.io/docs/concepts/context-propagation/) và [Profiles](https://opentelemetry.io/docs/concepts/signals/profiles/) — phân biệt signals, spans/traces, aggregation/cardinality, context propagation và profiling ở mức code; các mục được đối chiếu ngày 28/11/2026.
- [Prometheus: Metric and label naming](https://prometheus.io/docs/practices/naming/#labels) — mỗi bộ label tạo một time series; tránh label có cardinality cao hoặc giá trị không giới hạn như user ID và email; truy cập 28/11/2026.
- [Google SRE: Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/) — triệu chứng/nguyên nhân, black-box/white-box và four golden signals; [Service Level Objectives](https://sre.google/sre-book/service-level-objectives/) — định nghĩa SLI/SLO/SLA, lựa chọn indicators theo nhu cầu người dùng, percentile, error budget; và [Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/) — burn rate, nhiều cửa sổ và đánh đổi của alert; [Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/) — cách dependency chậm khuếch đại tải và lỗi; truy cập 28/11/2026.
- [Istio Ambient Mesh Overview](https://istio.io/latest/docs/ambient/overview/) và [Traffic Management](https://istio.io/latest/docs/concepts/traffic-management/) — ví dụ hiện hành về data plane L4/L7, telemetry, proxy và routing; truy cập 28/11/2026. Dùng để phân biệt kiến trúc triển khai hiện tại với các ví dụ theo thời kỳ của sách.
- Phạm vi chia từ *Microservices Patterns* chương 11: security ở pp.379–390 và externalized configuration ở pp.390–394 được định tuyến sang W154 cùng phần identity/secrets. R0394 đọc p394 trong continuation của pull configuration rồi chuyển sang observability từ p395; R0402 xử lý traces, metrics, exception tracking và chassis; R0410 xử lý network telemetry/chassis boundary, còn TLS-based IPC thuộc W154. Routing theo version ở p412 thuộc W156. Bài này nhận observability của mesh, không gán ý nghĩa nghiệp vụ cho network telemetry.

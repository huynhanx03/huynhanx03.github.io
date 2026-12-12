---
title: "Kiểm thử hệ thống hướng sự kiện từ hành vi"
category: "Messaging"
tags: ["event-driven", "testing", "integration-testing", "failure-injection", "go"]
description: "Thiết kế kiểm thử từ hàm xử lý đến broker, state store và môi trường gần production; dùng dữ liệu, lỗi và crash có chủ đích để kiểm tra hành vi nghiệp vụ."
updated: 2026-11-12
translationKey: "messaging/event-testing-failure-injection-and-contracts"
draft: false
---

Một service hướng sự kiện có thể nhận input từ topic, đổi trạng thái trong database, rồi phát output sang topic khác. Một bài test chỉ gọi hàm chuyển đổi dữ liệu có thể chứng minh phép biến đổi đúng; nó chưa cho biết offset có bị xác nhận trước khi ghi database không, state có khôi phục sau khi tăng số instance không, hay schema mới có đọc được event cũ không.

Muốn biết hệ thống giữ được điều gì, ta phải chọn đúng ranh giới để kiểm tra. Bài này đi từ hàm nhỏ đến topology, rồi đến broker, state store và môi trường gần production. Mỗi tầng trả lời một loại câu hỏi; không tầng nào tự chứng minh toàn bộ service đúng.

## 1. Mỗi tầng kiểm thử trả lời một câu hỏi khác nhau

Unit test hỏi một quy tắc nhỏ có biến input thành output đúng không. Topology test hỏi các bước nối với nhau — filter, map, group, join hay window — có tạo kết quả đúng khi nhận một chuỗi event cụ thể không. Integration test hỏi các thành phần thật có phối hợp đúng khi giao tiếp qua broker, registry, database hoặc runtime không.

Kiểm thử từ xa còn có thể trả lời câu hỏi về throughput, latency, scale và recovery trong môi trường gần production. Nếu dùng unit test để trả lời câu hỏi về rebalance, ta đang yêu cầu một phép thử quá nhỏ làm việc nó không thể làm. Nếu chỉ dùng integration test lớn cho mọi quy tắc, phản hồi chậm và lỗi khó định vị hơn mức cần thiết.

## 2. Bắt đầu từ kết quả cần bảo vệ

Trước khi viết test, hãy nói rõ điều gì phải đúng. Có thể là “mỗi OrderPaid chỉ tăng số dư một lần”, “event sai schema bị từ chối có kiểm soát”, “sau khi instance chết, state được phục hồi trước khi service trả kết quả”, hoặc “p99 vẫn dưới ngưỡng khi tải và phân bố key giống production”.

Sau đó chọn nơi có thể quan sát kết quả đó. Nếu chỉ kiểm tra hàm được gọi, test chưa chứng minh database đã commit. Nếu chỉ kiểm tra offset tăng, test chưa chứng minh tác dụng nghiệp vụ đã bền. Một oracle tốt đọc trạng thái hoặc output mà hệ thống hứa với người dùng, rồi đối chiếu với input và điều kiện đã cho. Hãy chạy kịch bản qua tầng cao nhất đang sở hữu hành vi đó, thường là entry point của service hoặc use case. Chỉ thêm test cho helper thấp hơn khi logic của nó khó tiếp cận ở tầng trên hoặc có nhiều trường hợp biên cần kiểm tra riêng.

## 3. Phân biệt kiểm thử chức năng và phi chức năng

Kiểm thử chức năng xem service có làm đúng việc cần làm và tránh việc không được làm không. Unit, integration, system và regression test đều có thể thuộc nhóm này; chúng khác nhau chủ yếu ở phạm vi thành phần cùng tham gia.

Kiểm thử phi chức năng xem hệ thống cư xử thế nào dưới điều kiện vận hành: hiệu năng, tải, stress, phục hồi, tăng giảm instance, mất kết nối hoặc giới hạn tài nguyên. Một test chức năng có thể chứng minh phép tính đúng với mười event; nó không chứng minh hệ thống giữ throughput khi hàng tỷ event có phân bố key lệch.

## 4. Kiểm tra hàm biến đổi ở ranh giới dữ liệu

Topology thường gồm các hàm biến đổi, tổng hợp, ánh xạ và rút gọn event. Đây là những đơn vị tốt để kiểm tra riêng vì input và output của chúng thường mô tả được rõ ràng.

Đừng chỉ đưa một input “đẹp”. Hãy thử giá trị null nếu schema cho phép, giá trị lớn nhất hợp lệ, chuỗi rỗng, trường thiếu, timestamp biên và dữ liệu sai định dạng. Với từng trường hợp, ghi rõ hàm phải tạo output nào hoặc trả lỗi gì. Một test chỉ xác nhận “không panic” có thể bỏ lọt việc tính sai hoặc làm mất dữ liệu.

## 5. Hàm không trạng thái dễ kiểm tra độc lập

Hàm không trạng thái không cần kết quả từ lần gọi trước. Ví dụ, `normalizeEmail` có thể nhận một email và trả về bản chuẩn hóa, còn `isValidOrder` trả về true hoặc false dựa trên một order.

Với cùng input, ta mong cùng kết quả; không cần dựng broker, clock hay database nếu hàm không phụ thuộc chúng. Khi test đơn giản và nhanh, ta có thể phủ nhiều trường hợp biên mà vẫn biết chính xác quy tắc nào bị sai.

## 6. Hàm có trạng thái cần chuỗi thao tác

Một hàm cộng dồn theo key cần biết giá trị đã lưu. Giả sử `account-7` đang có tổng `12`, rồi nhận event có giá trị `5`; trạng thái tiếp theo phải là `17`. Test phải chuẩn bị state ban đầu, gửi event, rồi đọc state sau xử lý.

Với hàm có trạng thái, cần thử cả key chưa tồn tại, key đã có giá trị, event lặp, cập nhật sai, lỗi lúc đọc và lỗi lúc ghi. Nếu state thay đổi theo thời gian, test còn phải điều khiển timestamp hoặc clock thay vì đợi thời gian thật trôi qua. Điều quan trọng là nói rõ state test nằm trong RAM, một store giả hay database thật: các lựa chọn này không có cùng mức bảo đảm.

Một workflow gating cho thấy vì sao cần kiểm tra cả chuỗi event. Với mỗi ISBN, chỉ phát `ReadyToPublish` sau khi đã có nội dung, bìa và giá; thử các thứ tự đến khác nhau và xác nhận chưa có output khi còn thiếu một phần. Sau khi đủ, gửi event trùng hoặc một cập nhật muộn để kiểm tra đúng quy tắc đã chọn. Nếu quy trình cần biên tập viên duyệt, hãy kiểm tra rằng output vẫn chờ quyết định đó. Test state trong RAM xác minh logic của hàm, còn tính bền sau restart cần được kiểm tra với store thật hoặc một adapter có guarantee tương đương.

## 7. Mock store hữu ích nhưng không thay thế database thật

Mock cho phép test chạy nhanh và kiểm soát chính xác việc đọc, ghi hay lỗi. Một store cục bộ tạm thời lại giúp kiểm tra nhiều hành vi của adapter thật hơn, nhưng chi phí dựng môi trường cao hơn và gần với integration test.

Mock chứng minh service phản ứng đúng với hợp đồng mà mock thể hiện. Nó không chứng minh SQL đúng, transaction thật có rollback, schema triển khai khớp, hay driver xử lý timeout giống mock. Hãy kiểm tra các quy tắc nghiệp vụ ở tầng cao với fake/mock khi đủ dùng, rồi dành integration test cho hành vi phụ thuộc thật vào database hoặc broker.

## 8. Topology test kiểm tra đồ thị xử lý như một thể thống nhất

Unit test có thể chứng minh `mapFunction` và `reduceFunction` đúng riêng rẽ. Nó không dễ chứng minh framework ghép `map`, `groupByKey` và `reduce` thành topology như mong muốn, vì các toán tử đó do framework thực thi.

Topology test gửi event vào đầu vào của topology, rồi quan sát topic output hoặc state store. Nó có thể phát hiện lỗi nối nhầm stream, group sai key, bỏ mất event ở filter hoặc ghép dữ liệu không đúng. Một topology test có phạm vi lớn hơn unit test nhưng thường vẫn nhỏ hơn việc dựng cả cluster.

Ở thời điểm cuốn sách xuất bản, các ví dụ gồm `StreamingSuiteBase`, `spark-fast-tests` và `MemoryStream` để kiểm soát input với Spark; Flink và Beam cũng có cách kiểm tra topology; Kafka Streams có `TopologyTestDriver` để chạy test mà không dựng broker đầy đủ. Đây là các ví dụ về mức hỗ trợ mà framework có thể cung cấp, không phải bảng xếp hạng công cụ hiện nay. Khi chọn framework, hãy kiểm tra khả năng test và giới hạn của phiên bản đang dùng.

## 9. Điều khiển timestamp và thứ tự để lộ lỗi thời gian

Với window hoặc aggregation theo event time, thời điểm event được tạo và thời điểm nó được xử lý có thể khác nhau. Test nên chủ động đưa event đến sai thứ tự, timestamp quá cũ, timestamp không hợp lệ, event đúng sát ranh giới window và event đến sau khi hệ thống đã phát kết quả.

Nếu test chỉ gửi event tăng dần theo thời gian, nó không kiểm tra được cách topology xử lý event trễ. Một framework có thể cho phép test tự đặt timestamp hoặc điều khiển clock; tài liệu Kafka Streams 4.4 cũng cho phép đưa record vào `TopologyTestDriver`, kích hoạt event-time punctuation theo timestamp và tiến wall-clock time có kiểm soát. Các hành vi cụ thể phải gắn với phiên bản framework đang dùng.

Replay cũng cần tái lập được: giữ nguyên input, timestamp, thứ tự và seed để cùng một phiên bản logic tạo cùng kết quả. Nếu code đọc đồng hồ thật, random không kiểm soát hoặc gọi API bên ngoài có dữ liệu thay đổi, lần replay sau có thể cho output khác dù log input không đổi. Khi đó hãy cố định dependency trong test hoặc ghi rõ phần nào được phép thay đổi.

## 10. Schema compatibility là một hợp đồng có thể kiểm tra sớm

Consumer mới thường phải đọc được event cũ vẫn còn trong log. Producer mới cũng phải phát schema phù hợp với consumer đang triển khai. Nếu registry có quy tắc evolution, pipeline CI có thể tải schema mới và kiểm tra tương thích trước khi phát hành.

Một số hệ thống sinh schema từ struct hoặc class. Việc sinh thành công chỉ chứng minh công cụ tạo được schema; nó không chứng minh consumer cũ hiểu đúng ý nghĩa mới của trường. Hãy phân biệt tương thích cú pháp với tương thích ý nghĩa, và kiểm tra các phiên bản schema thật sự còn được đọc hoặc ghi trong hệ thống.

## 11. Integration test đo sự phối hợp giữa các thành phần

Integration test có thể chạy trên một bản local của môi trường production, môi trường remote, hoặc cách kết hợp local và remote. Mục đích là kiểm tra service cùng những dependency mà hành vi cần xác minh: broker, schema registry, store, runtime hoặc API khác.

Không nhất thiết mọi test phải dựng toàn bộ platform. Hãy chọn thành phần đủ để trả lời câu hỏi. Nếu cần kiểm tra consumer có xử lý reconnect với broker thật không, mock consumer không đủ. Nếu chỉ cần kiểm tra service quyết định retry như thế nào khi repository trả timeout, một repository giả có thể cho tín hiệu rõ hơn.

## 12. Trước khi dựng môi trường, xác định mục tiêu kiểm thử

Hãy trả lời vài câu hỏi: test chỉ cần chứng minh service khởi động được hay phải xác minh workflow dài? Service có cần xử lý lại từ đầu log sau mất dữ liệu hoặc sửa bug không? Dữ liệu viết tay đã đủ hay cần event từ production? Có yêu cầu throughput, latency, load hoặc scale không? Ai chịu trách nhiệm để mỗi service không phải tự làm một hệ test riêng?

Các câu trả lời này quyết định dữ liệu, runtime và mức cô lập cần có. Nếu đang kiểm tra reprocessing, cần biết retention có cho phép đọc lại input hay không. Nếu kiểm tra scale, partition count trong test phải phản ánh giới hạn mà service thật sẽ gặp.

## 13. Local integration test cần đủ dependency liên quan

Môi trường local tối thiểu có thể gồm broker, schema registry, store riêng của service, ứng dụng và runtime xử lý nếu workload cần FaaS hoặc cluster framework. Container, logging stack hay hệ quản lý container chỉ cần đưa vào khi chúng nằm trong điều kiện mà test muốn xác minh.

Lợi ích lớn của môi trường do mình kiểm soát là có thể tái tạo điều kiện cụ thể: lỗi chập chờn, event sai thứ tự, mất kết nối, broker dừng, hoặc nhiều instance cùng chạy. Việc kiểm soát từng thành phần giúp test tìm ra khâu nào làm kết quả thay đổi thay vì phỏng đoán từ một staging environment dùng chung.

## 14. Kiểm tra broker như một nguồn lỗi có thể điều khiển

Trong local integration test, ta có thể tạo và xóa topic, đưa event theo thứ tự đã chọn, đổi số partition, làm broker hoặc topic tạm thời không khả dụng rồi khôi phục. Những kịch bản này kiểm tra consumer có retry đúng, service có giữ hoặc bỏ progress đúng, và kết quả có ổn định khi input đến khác thứ tự hay không.

Khi test một join hoặc aggregation theo key, dữ liệu phải có key quan hệ phù hợp để thực sự đi qua nhánh cần kiểm tra. Tăng số partition cũng có thể đổi cách phân phối key và cách topology được thực thi; một test với một partition không chứng minh behavior trong cấu hình nhiều partition.

## 15. Kiểm tra registry, database và framework theo hợp đồng

Với schema registry, thử publish schema tương thích và không tương thích, cùng tình huống registry tạm thời lỗi. Với database, có thể thay đổi schema bảng hoặc stored procedure nếu service dựa vào chúng, xây lại state nội bộ khi số instance đổi, và kiểm tra service khi store mất kết nối.

Nếu framework có shuffling, checkpoint hoặc cơ chế phục hồi riêng, hãy kiểm tra đúng phần đó bằng môi trường hoặc test harness tương ứng. Test service gọi một hàm mock không thể chứng minh framework đã phân phối event theo key, ghi checkpoint bền hay khôi phục đúng trạng thái.

## 16. Tăng instance phải kiểm tra state và khả năng phục vụ

Khi thay số lượng instance, hãy quan sát rebalance, việc gán partition, phục hồi state từ checkpoint hoặc changelog, locality của dữ liệu và truy cập đến store bên ngoài. Nếu API đọc stateful data, gửi request trong lúc scale để kiểm tra endpoint có trả kết quả đúng hay tạm thời trả thiếu dữ liệu.

Scale test cần assertion về kết quả và thời gian phục hồi, không chỉ nhìn số process đang chạy. Nếu một instance chết, ta muốn biết event nào đã xử lý, state nào đã bền, partition nào được giao lại và lúc nào service được xem là sẵn sàng.

## 17. Đưa luồng API vào cùng workflow khi chúng tương tác

Một service có thể xử lý event đồng thời với request-response. Local integration test cho phép chèn event vào stream rồi gửi request trước, trong hoặc sau khi event được xử lý. Nhờ vậy, test có thể kiểm tra API nhìn thấy projection mới lúc nào và phản hồi ra sao khi projection còn trễ.

Có thể xem request như một nguồn input khác của workflow, miễn là test vẫn nêu rõ hợp đồng của nó. Nếu người gọi cần biết công việc đã hoàn tất, không nên chỉ assert request được chấp nhận; hãy kiểm tra trạng thái hoặc event báo hoàn tất mà API hứa trả ra.

## 18. Dựng dependency ngay trong tiến trình test

Một số framework cho phép test khởi chạy broker, registry và topology ngay trong cùng tiến trình hoặc cùng executable. Test có thể nạp event, dừng một instance, đọc output rồi đóng toàn bộ dependency. Mỗi lượt chạy bắt đầu với tài nguyên sạch giúp giảm ảnh hưởng giữa các test.

Cách này thuận tiện khi các thành phần có thể được điều khiển từ cùng ngôn ngữ/runtime. Nhưng nó phụ thuộc hỗ trợ của framework và ngôn ngữ; ví dụ trong sách dựa nhiều vào hệ JVM nên không thể mặc định rằng ứng dụng Go cũng khởi tạo, điều khiển mọi service JVM trực tiếp như vậy.

## 19. Đừng dùng thời gian ngủ để đoán lúc xử lý xong

Ví dụ pseudocode trong sách có `Thread.sleep` và tự ghi chú rằng đây không phải cách tốt. Một khoảng chờ cố định có thể quá ngắn trên máy chậm, gây test chập chờn; hoặc quá dài trên máy nhanh, làm test tốn thời gian mà không tăng độ tin cậy.

Tốt hơn là chờ một điều kiện quan sát được trong thời hạn hữu hạn: output mong đợi xuất hiện, state store đạt giá trị xác định, hoặc consumer đã xử lý tới một marker. Khi hết hạn, báo rõ điều kiện nào không xảy ra. Cách chờ phải không che giấu deadlock và phải đóng các tài nguyên test sau cùng.

## 20. Dựng dependency bên ngoài test code giúp chia sẻ môi trường

Một lựa chọn khác là cài dependency local hoặc khởi chạy chúng trong container, còn test process kết nối qua địa chỉ và cấu hình. Container có thể đóng gói broker, registry, topic cần thiết và runtime phù hợp để các thành viên cùng dùng một thiết lập.

Môi trường chung giảm việc mỗi máy tự cài một phiên bản khác nhau và có thể tái sử dụng cho nhiều service. Đổi lại, nhóm cần duy trì image, cấu hình, API điều khiển, dữ liệu khởi tạo và cleanup. Trong Go, `testing.T.TempDir` có thể cấp thư mục riêng cho test, còn `testing.T.Cleanup` giúp đóng các process hoặc kết nối đã khởi chạy; chúng dọn tài nguyên cục bộ nhưng không tự cô lập broker hay network dùng chung. Nếu container chỉ mô phỏng một phần của production, cần nói rõ test nào dựa vào nó và điều gì vẫn chưa được kiểm chứng.

Figures 15-1 và 15-2 minh họa hai cách đóng gói dependency. Với framework nhẹ, broker, registry và topic nằm trong container, còn service chạy bên ngoài và đọc địa chỉ dependency từ config. Với framework nặng, container còn chạy master và worker; driver gửi processing job tới framework, worker thực thi application task cùng broker và registry. Cách thứ hai gom dependency vào môi trường dễ phân phối cho đội, nhưng đòi hỏi runtime test hỗ trợ framework đó.

## 21. Emulator và mock không phải bản sao đầy đủ của hosted service

Với broker hoặc runtime được host, có thể dùng emulator, thư viện test hoặc dịch vụ mã nguồn mở tương tự nếu phù hợp. Chúng giúp chạy test local nhưng không nhất thiết hỗ trợ tất cả feature, auth, quota, retry hay failure mode của dịch vụ thật.

Tên sản phẩm giống nhau không có nghĩa behavior tương đương. Hãy duy trì một danh sách khả năng cần dùng, đối chiếu emulator với dịch vụ thật, và chạy một số contract test từ xa cho các điểm khác biệt quan trọng. Các ví dụ về Pub/Sub, Kinesis, Event Hubs trong sách phản ánh thời điểm xuất bản; tình trạng emulator hiện tại phải xác minh theo tài liệu của provider.

Trong ví dụ của sách, Pub/Sub có emulator phục vụ một phần kiểm thử local; LocalStack cung cấp lựa chọn mã nguồn mở cho Kinesis và một số dịch vụ AWS; Event Hubs khi đó chưa có emulator hay implementation mã nguồn mở tương đương. Một số Azure client cho phép dùng Kafka protocol để test một phần trên Kafka, nhưng không hỗ trợ mọi tính năng Event Hubs. Đây là mô tả theo thời điểm sách viết, không khẳng định trạng thái sản phẩm hiện nay.

Với ứng dụng FaaS, thư viện local của nhà cung cấp có thể giúp test; sách cũng nêu OpenWhisk, OpenFaaS và Kubeless như các nền tảng mã nguồn mở có thể dựng môi trường gần production. Với framework nặng, cần cài và cấu hình framework, master/worker, broker cùng dependency; xử lý job và kiểm tra output như Figure 15-2.

Chương 5 của *Kafka: The Definitive Guide* minh họa một ranh giới khác: dùng `MockAdminClient` cùng Mockito để kiểm tra lớp `TopicCreator` chỉ gọi `createTopics` cho topic có tên bắt đầu bằng `test.`. Nếu tên topic không thỏa điều kiện, test xác nhận rằng ứng dụng không gửi lệnh tạo topic. Test này bảo vệ quyết định của code gọi Admin API; nó không gửi request tới controller và không chứng minh broker sẽ tạo topic như dự kiến. Ví dụ sách dùng test JAR của `kafka-clients` phiên bản 2.5.0; đó là dependency của ví dụ, không phải khuyến nghị chọn phiên bản này cho dự án hiện tại.

Mock trong ví dụ chỉ hỗ trợ một phần các method của Admin API. Khi test cần một method chưa được mô phỏng, sách dùng Mockito để thay kết quả của method đó. Cách này giúp kiểm tra luồng ứng dụng nhưng cũng gắn test với chi tiết của test double. Apache Kafka ghi nhận `MockAdminClient` không thuộc public API và nằm trong mã phục vụ test; vì vậy hãy kiểm tra đúng phiên bản dependency trước khi dựa vào nó. Dù test double xử lý thành công, nó vẫn không kiểm tra được metadata hội tụ, ACL, election, replication hay lỗi controller. Hãy dùng integration test với broker thật cho các hợp đồng ấy.

## 22. Khi không có lựa chọn local, thiết kế đường test remote

Một số dependency có thể không có emulator phù hợp. Khi đó đội có thể cần cấp môi trường remote cho từng developer, hoặc duy trì một môi trường kiểm thử chung. Cả hai phương án đều cần phối hợp với nhóm hạ tầng về quyền truy cập, provision, network, secrets và cleanup.

Kết nối máy local tới tài nguyên remote có thể mở rộng phạm vi truy cập ngoài dự kiến. Môi trường dùng chung có thể làm test của đội này ảnh hưởng đội kia. Trước khi chọn một hosted service, hãy tính cả chi phí dựng môi trường phát triển và integration test, không chỉ tính thời gian chạy production.

Khi service không có lựa chọn local, có thể phải cấp môi trường remote riêng cho từng developer và thêm môi trường integration cho ứng dụng. Việc đó cần phối hợp với đội hạ tầng để cấp quyền và kiểm soát network; nối staging từ máy cá nhân làm tăng bề mặt truy cập, còn cấp tài nguyên và dọn chúng dễ trở thành gánh nặng. Khả năng test nên là một yếu tố khi chọn dịch vụ, bên cạnh tính năng production.

## 23. Full remote test mô phỏng điều kiện production

Full remote integration test chạy ứng dụng trong môi trường có broker, schema, event volume và request pattern gần production. Đây là nơi phù hợp để đánh giá throughput, request latency, scaling, recovery và SLO — những điều harness local có thể không thể hiện.

“Gần production” phải được cụ thể hóa. Cần nói rõ phiên bản service, cấu hình partition, lượng event, phân bố key, schema, request rate, dependency và mức cô lập. Một test gọi là remote nhưng dùng dataset nhỏ, một partition và không bật cơ chế phục hồi thì vẫn không trả lời được câu hỏi về tải hoặc recovery thật.

## 24. Môi trường tạm thời cho phép cô lập mỗi lượt test

Có thể tạo broker và compute resources riêng, tạo các stream với partition count phù hợp, nạp dữ liệu, chạy test rồi xóa toàn bộ môi trường. Cách này giảm nhiễu giữa service đang được kiểm tra và test khác; nó cũng thường xuyên chạy qua chính quy trình provisioning để phát hiện lỗi trong automation.

Tạo broker, compute và cấu hình mỗi lượt giúp phát hiện lỗi trong script provisioning ở lần test tiếp theo. Topic cần có partition count giống production nếu ta muốn kiểm tra scaling, copartitioning hoặc repartitioning. Sau khi tạo stream, cần chọn dữ liệu production, dataset curated hay event sinh theo schema; mỗi cách trả lời câu hỏi khác nhau và có giới hạn riêng.

Đổi lại, cần đầu tư vào công cụ tạo môi trường, nạp dữ liệu, phân quyền và teardown. Nếu chỉ tạo cluster mà quên cleanup, test tạm thời sẽ biến thành một shared cluster mới với tài nguyên bị bỏ quên.

## 25. Dữ liệu production sát thực tế nhưng có chi phí và rủi ro

Sao chép một phần event từ production giúp giữ được phân bố và quan hệ dữ liệu thực tế. Ta có thể chọn số lượng cần dùng và kiểm tra các service xử lý các entity đã tồn tại lâu.

Nhưng sao chép dữ liệu có thể tạo tải lên production, cần quota, có thể kéo theo dữ liệu nhạy cảm và tốn dung lượng khi entity có lịch sử dài. Cần xác định ai được truy cập, dữ liệu được lọc hoặc ẩn danh ra sao, giữ bao lâu và xóa lúc nào. “Dữ liệu thật” không tự động đồng nghĩa với dữ liệu an toàn cho test.

Luồng production có thể được chọn và replicate sang cluster test cách ly, nhờ vậy giữ đúng quan hệ và phân bố thật trong khi chỉ chép lượng event cần thiết. Đổi lại, phải kiểm soát quota và quyền đọc; entity sống lâu có thể khiến lượng event rất lớn, và dữ liệu nhạy cảm vẫn có thể bị lộ dù test không ghi vào production.

## 26. Dataset curated cho kết quả có thể tái tạo

Một dataset được chọn trước có thể nhỏ, ổn định và chứa các quan hệ cụ thể cần kiểm tra. Ta có thể chủ động tạo cặp event cùng khóa cho join, chuỗi event trễ, schema cũ hoặc dữ liệu ở biên.

Dataset này cần người chịu trách nhiệm cập nhật. Khi schema, topic hoặc quy tắc nghiệp vụ thay đổi, dữ liệu cũ có thể không còn đại diện. Nếu một stream ít được dùng bị bỏ quên, test có thể xanh trong khi service thật vẫn nhận dữ liệu chưa từng xuất hiện trong fixture.

Bộ dữ liệu nhỏ, ổn định và được giữ an toàn có thể mô tả chính xác các giá trị cùng quan hệ cần test mà không tác động production. Nhưng nó đòi hỏi công sức duy trì; schema, stream mới hoặc stream ít gặp có thể bị bỏ sót, và fixture sẽ cũ nếu không được cập nhật cùng thay đổi thực tế.

## 27. Tạo event từ schema và bổ sung trường hợp ngẫu nhiên có kiểm soát

Có thể đọc schema trong registry để tạo event hợp lệ, rồi thêm event theo các phiên bản schema cũ. Fuzzing có thể tìm chuỗi, số, timestamp hoặc cấu trúc làm lộ bug mà bộ ví dụ viết tay chưa nghĩ tới. Trong Go, package `testing` hỗ trợ seed corpus cho fuzz target; input tìm ra bug có thể được giữ lại làm regression case.

Dữ liệu sinh tự động cần có quan hệ đúng giữa event. Nếu service join `Order` với `Payment`, hãy tạo khóa tương ứng để join thực sự chạy. Đồng thời tạo key phân bố lệch, event thiếu field, giá trị sai định dạng và dữ liệu hiếm gặp. Fuzzing không tự tạo ra phân bố production; schema hợp lệ cũng không chứng minh ý nghĩa nghiệp vụ hợp lệ.

Sinh event từ schema cũ/mới và fuzzing không cần dữ liệu production; chúng giúp tạo boundary case và input sai định dạng có chủ đích. Có thể dùng thư viện bên thứ ba như công cụ Avro sách nêu để tạo record. Đổi lại, dữ liệu giả khó phản ánh key skew, volume và cách business code diễn giải field; test có thể qua với event sinh tự động nhưng thất bại trên phân bố production khác.

## 28. Shared test environment rẻ lúc đầu nhưng dễ xuống cấp

Một broker chung với các topic kiểm thử giúp đội bắt đầu nhanh, chỉ cần duy trì một hạ tầng và không phải truy cập production. Nhưng theo thời gian, topic cũ, output còn sót, schema lỗi thời và dữ liệu không rõ chủ sở hữu khiến người dùng khó biết stream nào còn đáng tin.

Các test cũng có thể ảnh hưởng lẫn nhau: test tải lớn làm sai số đo của đội khác, hoặc một producer ghi event không tương thích vào input stream của service khác. Quy ước tên, quyền ghi, owner, TTL và quy trình dọn dẹp giúp giảm vấn đề, nhưng không loại bỏ nhu cầu cô lập khi cần kết quả tin cậy.

Shared environment dễ bắt đầu, chỉ cần duy trì một hạ tầng và tách khỏi workload production. Tuy nhiên, stream và dữ liệu dễ cũ; output cũ có thể bị hiểu nhầm là input hợp lệ; các test đồng thời làm sai kết quả của nhau; producer có thể ghi event không tương thích vào stream của service khác. Thiếu ownership và cleanup khiến broker chung dần thành chỗ chứa event không rõ mục đích.

## 29. Test trong production chỉ dành cho mục tiêu có kiểm soát

Production có dữ liệu và cơ chế bảo mật thật nên phù hợp với một số smoke test. Service đang kiểm tra cần có output stream và state store riêng để tránh ghi đè lên kết quả của phiên bản đang phục vụ traffic. Resource phải được nhận diện rõ trong công cụ deploy và monitoring.

Cách này vẫn có thể tiêu thụ capacity, gọi nhầm side effect hoặc để lại consumer group, permission, topic và state store. Cần giới hạn tải, loại bỏ tác động bên ngoài không an toàn, dọn tài nguyên sau test và không dùng production để benchmark load nếu test có thể làm suy giảm dịch vụ.

Service under test cần output stream và state store riêng để không ảnh hưởng phiên bản đang phục vụ traffic. Tooling phải nhận diện resource test khác resource thật và dọn chúng sau đó. Cách này phù hợp cho smoke test với event và quyền thật, không phù hợp cho load/performance test vì có thể chiếm capacity production.

## 30. Chọn phối hợp nhiều loại test theo câu hỏi

Không cần chọn một môi trường duy nhất cho mọi bài test. Ta có thể kiểm tra logic thuần bằng unit test, nối toán tử bằng topology harness, phối hợp với broker và database bằng local integration test, rồi kiểm tra SLO và dữ liệu thật bằng remote test.

| Câu hỏi | Môi trường phù hợp | Điều test đó chưa tự chứng minh |
| --- | --- | --- |
| Hàm tính output đúng ở input biên không? | Unit test | Broker, schema registry hoặc transaction thật hoạt động đúng |
| Toàn bộ filter-map-join tạo output đúng không? | Topology test | Cluster production phân phối và phục hồi giống cấu hình thật |
| Consumer, broker và DB phối hợp thế nào khi lỗi? | Local integration test có dependency liên quan | Tải và độ lệch dữ liệu production |
| p99, throughput, scale và recovery có đạt mục tiêu không? | Full remote test gần production | Mọi trạng thái dữ liệu hoặc mọi sự cố có thể xảy ra |
| Một smoke check có chạy trên quyền thật không? | Production test cô lập, tải thấp | Load/stress an toàn hoặc không ảnh hưởng người dùng |

Công cụ hỗ trợ quyết định ta có thể chọn môi trường nào với chi phí hợp lý. Nếu chỉ có broker dùng chung, test phải nói rõ giới hạn về cô lập và dataset; đừng biến một test thuận tiện thành bằng chứng cho guarantee mà nó không quan sát.

Khi tooling còn ít, một broker test dùng chung có thể là lựa chọn thực tế, nhưng cần tránh topic đặt tên tùy tiện, dữ liệu cũ và tri thức chỉ truyền miệng. Đầu tư vào tạo cluster tạm thời và sao chép event cho phép mỗi service có môi trường riêng gần production rồi hủy khi xong; tooling này còn có thể hỗ trợ kiểm tra disaster recovery. Chi phí đầu tư cao hơn đổi lại độ cô lập và khả năng tái tạo tốt hơn.

Việc dựng môi trường và nạp event là công việc chung của developer, kỹ sư hạ tầng và các nhóm dùng nền tảng. Một nền tảng kiểm thử chung cùng quy trình tự động có thể giảm đáng kể phần cấu hình lặp lại. Sách xem shared environment là lựa chọn thường gặp khi chưa đầu tư nhiều vào tooling; khi cần kết quả đáng tin hơn giữa nhiều service, môi trường disposable thường đáng với khoản đầu tư ban đầu vì dữ liệu và tài nguyên được cô lập, rồi có thể dọn sau mỗi lượt chạy.

## 31. Trace ba điểm crash quanh database và offset

Giả sử consumer nhận `OrderPaid(orderId=o-17, eventId=e-91)`. Handler cần ghi trạng thái đơn hàng vào database rồi mới xác nhận offset. Ta muốn kết quả bền có đúng một lần áp dụng dù process có thể chết và broker phát lại event.

| Điểm crash | Database | Offset | Điều xảy ra khi chạy lại | Kết quả cần kiểm tra |
| --- | --- | --- | --- | --- |
| Trước khi transaction DB commit | Giao dịch rollback; chưa có `e-91` trong inbox | Chưa xác nhận | Broker gửi lại event | Đơn hàng được cập nhật một lần sau lần chạy lại |
| Sau DB commit, trước khi xác nhận offset | Đơn hàng đã cập nhật; inbox đã ghi `e-91` | Chưa xác nhận | Broker gửi lại cùng event | Inbox/idempotency nhận ra `e-91`; không cập nhật lần hai |
| Xác nhận offset trước khi dữ liệu DB bền | Chưa có cập nhật chắc chắn | Đã xác nhận | Broker không gửi lại event | Test phải phát hiện event bị mất khỏi kết quả nghiệp vụ |

Ba trường hợp chỉ có thể phân biệt nếu test điều khiển được điểm dừng và đọc trạng thái database sau restart. Một fake store có thể xác minh thứ tự gọi và nhánh xử lý; nó không chứng minh durability của database thật. Muốn kiểm tra commit, rollback và khôi phục thật, cần integration test với database và broker tương ứng hoặc adapter tương đương đã được kiểm chứng.

Nếu transaction DB ghi cả thay đổi nghiệp vụ và inbox marker, lần phát lại sau crash có thể bị nhận ra trong cùng một transaction. Điều đó vẫn không tự làm cho offset broker và database commit thành một transaction nguyên tử. Nếu hệ thống dùng một giao thức hoặc connector để phối hợp hai phía, test phải chạy qua đúng connector và đúng cấu hình đó; không suy ra guarantee từ tên “exactly once”.

## 32. Một bộ kiểm thử cho luồng click cần dữ liệu có mục đích

Giả sử service nhận hai stream: `AdViewed(user, ad, time)` và `AdClicked(user, ad, time)`. Nó đếm lượt click theo quảng cáo, ghép với metadata quảng cáo và tạo tổng theo session. Bộ test có thể bắt đầu bằng hàm chuẩn hóa event, rồi đưa một chuỗi nhỏ vào topology để xác minh key, window và output.

Ở local integration test, tạo hai partition, một registry và state store; gửi event sai thứ tự, đổi partition count, dừng một instance rồi kiểm tra state được phục hồi. Với test remote, dùng dataset có key skew và tốc độ event gần production để đo throughput, p99 và thời gian scale. Mỗi lớp thêm một điều kiện mà lớp trước chưa có; kết quả phải được ghi cùng phiên bản, cấu hình và dữ liệu đã dùng.

## 33. Khi điều kiện đổi, đổi cả mức bằng chứng

Nếu câu hỏi chỉ là “hai event có được ghép theo adId không?”, topology test với input và output nhỏ thường đủ. Nếu yêu cầu đổi thành “p99 dưới 200 ms khi một quảng cáo chiếm 40% traffic và instance đang rebalance”, test cục bộ với một key cân bằng không đủ dữ liệu để kết luận.

Khi đó cần môi trường remote hoặc benchmark được thiết kế gần điều kiện tải, có cùng cách partition, phân bố key và hành vi scale. Hãy trả lời: đang kiểm tra điều gì, test cần quan sát kết quả nào, và điều kiện nào thay đổi khiến ta phải chọn lại môi trường? Nếu nêu được ba điểm này, ta đang kiểm tra hợp đồng của service thay vì chỉ kiểm tra một lệnh đã chạy.

## 34. TopologyTestDriver kiểm tra dataflow mà không cần broker

`TopologyTestDriver` cho phép chạy topology trong tiến trình test: khai báo topology và cấu hình, đưa key/value/timestamp vào input topic giả lập, rồi đọc record ở output topic và state store. Nhờ điều khiển được input và thời gian, ta có thể kiểm tra một topology nhỏ có đổi key, lọc, join hoặc cập nhật state đúng không mà không phải khởi động Kafka broker. Đây là bằng chứng cho logic và cách nối các processor trong topology.

Driver không thay thế integration test. Nó không xác minh broker thật phân phối partition, rebalance instance, áp dụng ACL, tạo topic nội bộ hay khôi phục từ changelog như cấu hình triển khai. Sách cũng lưu ý driver không mô phỏng cache của Kafka Streams; vì vậy test có thể không phát hiện lỗi phụ thuộc vào việc cache gộp hoặc trì hoãn record. Không dùng kết quả của driver để kết luận về timing, network, durability hoặc tải của cluster.

Khi câu hỏi liên quan đến tương tác broker, chạy test integration với broker dùng tạm hoặc môi trường cô lập phù hợp, chẳng hạn container trong CI. Hãy đặt câu hỏi rõ cho mỗi lớp: topology tạo đúng output không; broker và topology phối hợp đúng khi khởi động, rebalance hoặc restart không; state có được phục hồi theo cấu hình thật không? Dùng driver cho câu hỏi đầu, rồi thêm integration test chỉ khi cần quan sát hành vi mà driver không có.

## Tự kiểm tra

Một consumer ghi `eventId` vào inbox và cập nhật order trong cùng transaction DB; sau commit DB, nó mới commit offset. Process chết sau commit DB nhưng trước commit offset. Khi event được phát lại, kết quả nào cần giữ nguyên? Nếu thay điều kiện để consumer commit offset trước DB, bộ test nào phải làm lộ rủi ro và vì sao?

**Gợi ý trả lời:** Ở trường hợp đầu, DB đã có cập nhật và inbox marker; lần phát lại phải nhận ra event đã được áp dụng, nên order không đổi lần hai. Để kiểm tra điều đó, gọi luồng xử lý ở entry point, chèn crash đúng sau commit DB, khởi động lại consumer, phát lại cùng event và đọc trạng thái DB cuối cùng. Nếu commit offset trước DB, crash ở khoảng giữa sẽ làm broker bỏ qua event trong khi nghiệp vụ chưa bền; test cần assert trạng thái order, không chỉ assert rằng offset đã tiến.

## 35. Integration test có thể chạy broker trong tiến trình hoặc container

TopologyTestDriver trả lời câu hỏi về dataflow mà không khởi động Kafka. Khi cần kiểm tra tương tác broker, sách đặt cạnh nhau hai kiểu integration test. `EmbeddedKafkaCluster` chạy broker trong JVM test đang chạy; Testcontainers khởi chạy Docker container cho broker và các dependency khác của test. Container tạo ranh giới tài nguyên rõ hơn giữa ứng dụng và broker, nhưng phải có Docker và tốn thời gian khởi động.

Chọn theo điều cần quan sát: test trong tiến trình khởi động nhẹ và thuận tiện để kiểm tra phối hợp ở phạm vi nhỏ; broker trong container kiểm tra giao thức và cấu hình gần môi trường triển khai hơn, đồng thời cô lập dependency. Cả hai vẫn cần dọn topic, state store và container; test dùng broker không tự trở thành benchmark tải production. Các class và ví dụ cụ thể trong sách thuộc thời kỳ Kafka Streams 2.8, nên xác minh thư viện test đang được framework hiện tại hỗ trợ.

## Nguồn và ghi chú phiên bản

Chương nền tảng: *Building Event-Driven Microservices*, Chapter 15, PDF pp.273–290 (số trang in trong sách pp.255–271). Ví dụ gating ở mục 6 được áp dụng từ Figure 10-3, Chapter 10, PDF p.190; sách dùng ví dụ đó để giải thích stateful workflow, không mô tả đây là giao thức crash giữa database và offset. Mục 21 còn đối chiếu ví dụ `MockAdminClient` ở *Kafka: The Definitive Guide*, ấn bản thứ hai, Chapter 5, PDF pp.216–220. Các ví dụ sản phẩm và emulator trong sách phản ánh thời điểm xuất bản; hãy xác minh lại trước khi chọn dịch vụ hiện tại.

Tài liệu chính thức dùng để đối chiếu cách test topology của Kafka Streams 4.4, ranh giới public API của `MockAdminClient`, và API `testing` của Go 1.27.3:

- [Testing a Streams Application — Apache Kafka 4.4](https://kafka.apache.org/44/streams/developer-guide/testing/)
- [KAFKA-15258: Consider moving MockAdminClient to the public API — Apache Kafka Jira](https://issues.apache.org/jira/browse/KAFKA-15258)
- [Admin Java API — Apache Kafka 4.4](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/admin/Admin.html)
- [Package testing — Go 1.27.3](https://pkg.go.dev/testing)
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.642–643: `TopologyTestDriver`, mock input/output topic và giới hạn cache; p644 đối chiếu EmbeddedKafkaCluster chạy trong JVM với Testcontainers chạy broker trong Docker container.

## Đọc tiếp

- [Consumer polling và commit offset](/vi/notes/messaging/kafka-consumer-polling-offsets-and-commits/)
- [Ranh giới bảo đảm của exactly-once](/vi/notes/messaging/kafka-transactions-and-exactly-once-boundaries/)
- [Replay, backfill và dựng lại projection](/vi/notes/messaging/replay-backfill-and-projection-rebuilds/)
- [Chọn cách chạy xử lý sự kiện](/vi/notes/messaging/event-processing-frameworks-and-deployment-choices/)
- [Kiểm thử theo hành vi và từ tầng trên xuống](/vi/notes/go/testing-behavior-boundaries-and-top-down/)

---
title: "Chọn cách chạy xử lý sự kiện: consumer, FaaS hay stream framework"
category: "Messaging"
tags: ["event-driven", "stream-processing", "faas", "kafka-streams", "flink", "operations"]
description: "So sánh consumer cơ bản, FaaS, framework nhẹ và framework nặng bằng cùng một workload; hiểu ai giữ offset, state, checkpoint, quyền scale và trách nhiệm vận hành."
updated: 2026-11-26
translationKey: "messaging/event-processing-frameworks-and-deployment-choices"
draft: false
---

Một **data stream** là cách nhìn dữ liệu như một tập hợp không có điểm kết thúc cố định: sự kiện mới tiếp tục xuất hiện. “Không có điểm kết thúc” không có nghĩa stream nhất thiết phải rất lớn hoặc có hàng triệu record mỗi giây; nó chỉ nói rằng ta không thể đợi một record cuối cùng để mới bắt đầu tính.

Ba thuộc tính giúp ta suy nghĩ về event stream:

| Thuộc tính | Ý nghĩa | Giới hạn cần nhớ |
| --- | --- | --- |
| Có thứ tự | Các event nằm trong một chuỗi có quan hệ trước–sau. | Kafka bảo toàn thứ tự trong từng partition, không tạo một thứ tự toàn cục giữa mọi partition. Timestamp của event cũng có thể đi lùi. |
| Bất biến theo ý nghĩa | Khi một việc đã xảy ra, ta không sửa lại sự kiện lịch sử để giả vờ nó chưa từng xảy ra; ta ghi thêm event điều chỉnh như hoàn tiền hoặc hủy. | Log vật lý vẫn có thể hết hạn hoặc được compaction. Bất biến của event không đồng nghĩa Kafka giữ mọi record mãi mãi. |
| Có thể phát lại | Ta có thể đọc lại lịch sử để sửa lỗi, tính projection mới hoặc kiểm toán. | Chỉ replay được phần dữ liệu còn trong retention hoặc đã được lưu trữ riêng. Muốn kết quả lặp lại còn phải giữ cách diễn giải dữ liệu và phiên bản logic phù hợp. |

Stream processing là tính toán liên tục trên một hay nhiều stream: đọc event, lọc/biến đổi/gom nhóm/làm giàu hoặc nối chúng, rồi phát kết quả. Đây là **paradigm xử lý**, không phải tên của một framework cụ thể.

| Cách xử lý | Đầu vào và nhịp chạy | Điều người dùng thường đánh đổi |
| --- | --- | --- |
| Request–response | Một yêu cầu kích hoạt một lần tính; caller chờ phản hồi. | Độ trễ thấp, nhưng thường chỉ xử lý phần dữ liệu cần cho yêu cầu đó. |
| Batch | Tập đầu vào có ranh giới; job chạy theo lịch hoặc khi đủ dữ liệu. | Gom lượng lớn hiệu quả, nhưng kết quả có thể cũ tới lần chạy kế tiếp. |
| Stream processing | Input tiếp tục đến; chương trình chạy và cập nhật kết quả trong khi nguồn còn hoạt động. | Kết quả mới hơn batch, nhưng phải định nghĩa state, thứ tự, timestamp, dữ liệu trễ và cách sửa kết quả. |

Kafka có thể đứng ở hai vị trí khác nhau trong sơ đồ này. Một hệ thống dùng broker làm nguồn event bền vững cho Flink hoặc Spark Streaming chạy bên ngoài; hoặc ứng dụng nhúng thư viện client Kafka Streams để đọc, xử lý và ghi event trong chính process của nó. Broker lưu và chuyển record; các processor chạy trong ứng dụng/runtime. Sách gắn sự xuất hiện của Kafka Streams với Kafka 0.10.0; đó là mốc lịch sử, không phải mô tả chi tiết API hiện hành.

Cùng một dòng click có thể được xử lý theo nhiều cách để đếm lượt xem theo quảng cáo. Ta có thể tự viết consumer chạy như service; gọi một function mỗi khi có batch; nhúng thư viện xử lý stream vào từng instance ứng dụng; hoặc giao workload cho một cluster chuyên chạy stream. Kết quả nhìn bên ngoài có thể giống nhau, nhưng ai quản lý vị trí đọc, state trung gian, khôi phục sau lỗi và tài nguyên chạy lại rất khác.

Vì vậy, chọn framework không bắt đầu từ câu hỏi “công cụ nào nổi tiếng hơn?”. Ta bắt đầu từ workload: chỉ biến đổi từng event hay phải giữ state theo key? Có cần ghép nhiều stream, xử lý event trễ, phục hồi state lớn hoặc chạy song song vượt số partition? Sau đó mới so phần hệ thống mà công cụ tự đảm nhiệm với phần đội ngũ phải tự xây và vận hành.

Trong bài này, “framework nhẹ” và “framework nặng” là cách phân nhóm kiến trúc trong *Building Event-Driven Microservices*, không phải nhãn chuẩn áp dụng cho mọi sản phẩm. Một framework có thể đổi cách triển khai qua các phiên bản. Hãy xem các thuật ngữ như mô hình để suy nghĩ; khi chọn sản phẩm thật, kiểm tra đúng phiên bản, connector và runner.

## 1. Chọn ai sở hữu vòng đời xử lý

Có bốn cách tổ chức thường gặp. Consumer cơ bản nhận record và để code ứng dụng quyết định phần lớn luồng xử lý. FaaS giao việc khởi chạy function cho nền tảng theo trigger. Framework nhẹ chạy thư viện xử lý cùng các instance ứng dụng, còn broker và cơ chế group hỗ trợ chia partition, lưu log và phục hồi state. Framework nặng vận hành runtime hoặc cluster chuyên xử lý, phân phối task và quản lý checkpoint.

Khác biệt cốt lõi là ranh giới trách nhiệm. Mỗi lớp tự động hóa bớt việc tay nhưng thêm hợp đồng và vận hành riêng. Consumer cho ta quyền kiểm soát trực tiếp, đồng thời ta phải ghép offset với side effect đúng cách. Framework có thể phối hợp state và tiến độ đọc, nhưng chỉ trong phạm vi framework, nguồn vào và sink hỗ trợ.

## 2. Dùng cùng một workload để so sánh

Giả sử mỗi event có userId, adId, eventType và eventTime. Hệ thống cần đếm lượt xem theo quảng cáo để hiển thị dashboard. Nếu chỉ tăng một counter độc lập cho từng event, xử lý gần như stateless. Nếu cần đếm theo user, phát hiện phiên xem quảng cáo, ghép event với bảng quảng cáo hoặc khôi phục sau khi process chết, hệ thống cần state.

Giữ nguyên workload này khi so các lựa chọn. Nếu đổi cả thuật toán lẫn framework trong mỗi ví dụ, ta dễ tưởng công cụ tạo ra kết quả khác nhau trong khi yêu cầu đầu vào đã đổi. Câu hỏi so sánh là: ai đọc partition, ai giữ counter, ai lưu checkpoint hoặc changelog, và sau lỗi hệ thống biết bắt đầu lại từ đâu?

Có thể vẽ workload thành một **topology**: source stream → các processor node → sink stream hoặc bảng kết quả. Mỗi node là một bước tính như filter, count, group-by hay join; các cạnh cho thấy event đi qua đâu. Đây là đồ thị logic của phép tính. Việc chia node thành task, giữ state, khôi phục sau lỗi và scale ra nhiều máy phụ thuộc runtime hoặc framework cụ thể. Thời gian cũng nằm xuyên suốt topology: một phép tính có thể dùng lúc event xảy ra hoặc lúc hệ thống xử lý nó; window chọn một nhóm hữu hạn trong input không giới hạn. Xem thêm [event time và watermark](/vi/notes/messaging/event-time-processing-time-and-watermarks/) và [window, aggregation, và kết quả đến muộn](/vi/notes/messaging/windows-aggregation-and-late-results/).

## 3. Consumer cơ bản là điểm xuất phát dễ hiểu

Một consumer cơ bản thường có vòng lặp: lấy batch từ broker, xử lý record, ghi kết quả hoặc phát event mới, rồi cập nhật offset theo chính sách đã chọn. Với xử lý từng record độc lập, ít state và không cần ghép nhiều stream, mô hình này đơn giản, dễ quan sát và thường đủ dùng.

Đổi lại, thư viện consumer không tự biến toàn bộ ứng dụng thành engine xử lý có state. Ta phải thiết kế quản lý worker, dừng mềm, retry, backpressure, lưu tiến độ, khôi phục state và phối hợp side effect. Thư viện có thể cung cấp primitive hữu ích; trách nhiệm tổng thể vẫn thuộc ứng dụng.

## 4. Offset chỉ nói đã đọc tới đâu

Offset là vị trí của consumer trong partition. Nó không tự chứng minh tác dụng nghiệp vụ của record đã được lưu bền vững. Nếu commit offset trước khi ghi database thành công rồi process chết, lần chạy lại có thể bỏ qua record và làm mất cập nhật. Nếu ghi database xong nhưng chết trước khi commit, record có thể được đọc lại và side effect có thể lặp.

Vì vậy, consumer cơ bản cần ranh giới rõ giữa “đã lấy record”, “đã hoàn tất tác dụng” và “đã lưu tiến độ”. Cách nối database transaction với broker offset phụ thuộc hạ tầng cụ thể; client Go không mặc nhiên có checkpoint bao trùm state trong process và offset như stream engine. Xem thêm [consumer, poll và commit offset](/vi/notes/messaging/kafka-consumer-polling-offsets-and-commits/) và [ranh giới exactly-once](/vi/notes/messaging/kafka-transactions-and-exactly-once-boundaries/).

## 5. FaaS biến một lần gọi thành đơn vị chạy

Với FaaS, nền tảng gọi function khi trigger xảy ra. Function nhận event hoặc batch, chạy trong môi trường có giới hạn tài nguyên và thời gian, rồi kết thúc hoặc được thu hồi theo chính sách nền tảng. Nhà cung cấp thường che bớt việc cấp máy và tăng số invocation, nhưng ứng dụng vẫn cần biết trigger nào gọi function, batch nào đang xử lý và lỗi được phản hồi ra sao.

Không nên xem process còn ấm là nơi lưu state nghiệp vụ lâu dài. Môi trường thực thi có thể được dùng lại tùy nền tảng, nhưng ứng dụng không nên phụ thuộc lần gọi sau chạy đúng cùng process hay còn nguyên bộ nhớ cục bộ. Đặc tả vòng đời khác nhau giữa nhà cung cấp và sản phẩm.

Cold start có thể phải dựng container, nạp code và mở lại kết nối nên làm tăng thời gian xử lý đầu tiên. Tái sử dụng môi trường warm có thể giảm phần khởi tạo, nhưng đó là tối ưu về độ trễ chứ không phải bảo đảm lưu state. Nếu function bị suspend hoặc thu hồi, ứng dụng vẫn phải nối lại nguồn và lấy state bền vững theo thiết kế.

## 6. Trigger quyết định ai sở hữu việc đọc

Một event-stream listener có thể để nền tảng hoặc framework giữ consumer, gom record thành batch rồi gọi function. Mô hình lag-trigger có thể gọi function để chính nó tạo consumer, đọc log và commit offset. Trigger theo lịch, webhook hoặc thay đổi tài nguyên còn có nguồn kích hoạt và tiến độ riêng. Chúng đều gọi “function”, nhưng không có cùng người chịu trách nhiệm với partition và offset.

Trước khi triển khai, hãy trả lời ba câu: ai đọc nguồn bền vững, ai sở hữu offset, và ai quyết định retry batch thất bại? Nếu nền tảng sở hữu việc đọc, cần hiểu hợp đồng retry, thứ tự, batch và poison event của nền tảng đó. Nếu function tự đọc stream, code và client phải chịu trách nhiệm theo quy tắc consumer thông thường.

Hãy xác định consumer group nào đại diện cho mỗi luồng xử lý độc lập. Hai function thuộc cùng workflow không nên vô tình dùng chung một tiến độ đọc nếu mỗi function cần nhận toàn bộ event; ngược lại, các instance được tạo để chia tải thường phải cùng phối hợp như một group. Cách đặt group là một phần của contract vận hành.

Hãy nhìn trigger như một chuỗi có người sở hữu rõ ràng: broker giữ event, consumer đọc, function xử lý batch, function báo kết quả, rồi offset mới được xác nhận. Với listener tích hợp, framework thường giữ consumer và chuyển batch vào function. Một adapter nằm ngoài FaaS, chẳng hạn Kafka Connect trong mô hình của sách, đọc từ broker rồi gọi function; adapter vẫn cần nhận kết quả trước khi quyết định commit offset. Với trigger dựa trên lag, monitor chỉ đánh thức function: chính function tạo consumer, đọc event và commit offset. Trigger theo lịch, webhook hoặc thay đổi tài nguyên chỉ nói khi nào chạy; ứng dụng vẫn phải xác định nguồn dữ liệu và nơi lưu tiến độ.

Event đầu vào có thể mang key, value, timestamp, partition và offset; context có thể cho biết tên function, stream và thời gian còn lại của invocation. Đây là mô hình khái niệm. Cấu trúc event, thông tin context và ý nghĩa của phản hồi thành công khác nhau theo framework, broker và trigger.

## 7. Retry function có thể phát lại side effect

Function có thể ghi database thành công rồi lỗi trước khi nền tảng xác nhận batch. Lần thử kế tiếp nhận lại cùng event. Nếu code chỉ cộng counter, gửi email hoặc tạo thanh toán mà không chống lặp, kết quả có thể bị nhân đôi. Retry làm tăng khả năng hoàn thành công việc; nó không chứng minh tác dụng bên ngoài chỉ xảy ra một lần.

Hãy nhận diện event bằng ID ổn định, xác định thao tác nào cần idempotent, và quyết định nơi lưu dấu đã áp dụng. Nếu function xử lý batch, cần hiểu nền tảng retry cả batch hay chỉ phần thất bại, và có cho phép trả kết quả từng record hay không. Hành vi này thuộc sản phẩm/trigger cụ thể, không suy ra chỉ từ chữ “serverless”.

Thời điểm xác nhận offset cũng làm thay đổi rủi ro. Nếu nền tảng tiến offset ngay khi bắt đầu invocation, lần chạy sau có thể không nhận lại event dù function thất bại nhiều lần; một số trigger sẽ chuyển event sang dead-letter queue hoặc bỏ nó theo chính sách. Nếu offset chỉ tiến sau khi xử lý xong, event có thể được giao lại khi function đã ghi side effect nhưng chưa kịp xác nhận. Cách sau gần với xử lý at-least-once hơn, nhưng vẫn cần chống lặp. Hãy kiểm tra chính xác nền tảng xác nhận theo invocation, batch hay từng record.

## 8. Function có state vẫn cần nơi lưu bền vững

Function có thể tính counter trong bộ nhớ khi xử lý batch hiện tại. Nhưng nếu counter phải tồn tại qua lần gọi, qua instance khác hoặc qua restart, state cần nơi lưu có hợp đồng bền vững. Có thể dùng database, state store, broker log hoặc cơ chế workflow bền vững của một sản phẩm cụ thể.

Lưu state bên ngoài làm lộ thêm bài toán đồng bộ: nếu ghi state xong nhưng offset chưa commit, lần chạy lại phải nhận ra update cũ; nếu offset tiến trước state, record có thể mất. Một sản phẩm FaaS có durable workflow có thể lưu checkpoint cho quy trình dài, nhưng đó là năng lực riêng, không phải thuộc tính mặc định của mọi invocation ngắn hạn.

## 9. Batch, timeout và số function cùng chạy tạo đánh đổi

Batch lớn giúp chia chi phí khởi động cho nhiều record và có thể tăng thông lượng. Nhưng batch cũng giữ record lâu hơn trước khi đủ điều kiện xử lý, tăng độ trễ, dùng nhiều bộ nhớ và làm phạm vi retry lớn hơn nếu cả batch bị chạy lại. Timeout thấp có thể cắt ngang việc dài; timeout cao hơn có thể giữ tài nguyên lâu và trì hoãn phát hiện handler bị mắc kẹt.

Tăng số invocation giúp xử lý rộng hơn khi event độc lập. Nhưng nếu nhiều event cần cùng key hoặc cùng thứ tự, cần phân vùng theo key và tránh xử lý song song làm đảo thứ tự nghiệp vụ. Với nguồn stream, tổng song song hữu ích vẫn phụ thuộc số partition và cách trigger phân công. Tăng số function không tự tăng số partition.

Trigger đồng bộ có thể đợi một function chạy xong rồi mới gửi phần tiếp theo, giúp thứ tự dễ kiểm soát hơn nhưng giới hạn concurrency. Trigger bất đồng bộ có thể chạy nhiều invocation song song; completion order khi ấy không nhất thiết bằng input order. Nhiều stream cần copartition phải có scheduler/ownership nhất quán để event cùng key đi qua đúng một lane stateful tại một thời điểm. Scale các invocation ngắn liên tục cũng có thể làm phát sinh rebalance và thời gian warm-up tùy cách framework nối invocation với consumer group.

Nếu function tự tạo consumer, nó có thể commit offset theo từng phần khi đã xử lý xong một đoạn batch. Khi framework đọc sẵn batch rồi mới gọi function, handler thường không có quyền cập nhật offset giữa lúc xử lý; một lỗi có thể khiến cả batch được chạy lại. Nếu batch liên tục không kịp deadline, tăng timeout hoặc giảm batch size có thể sửa nguyên nhân. Một số trigger còn chia đôi batch lỗi rồi thử lại từng nửa; đó là chính sách riêng của sản phẩm, không phải hành vi chung của FaaS.

## 10. Gọi function trực tiếp hay phát event?

Function A gọi function B trực tiếp thì luồng điều khiển dễ nhìn: A chờ B, nhận kết quả hoặc lỗi, rồi quyết định bước tiếp. Đổi lại, thời gian và lỗi của B gắn vào vòng đời A; retry có thể phát lại lời gọi, và A cần biết contract của B.

Nếu A phát event để B tự nhận, A có thể kết thúc sau khi broker nhận event, còn B xử lý theo tiến độ riêng. Cách này giảm phụ thuộc đồng bộ nhưng buộc ta thiết kế correlation, trạng thái workflow, timeout, quan sát và cách xử lý kết quả muộn. Direct call đổi khả năng ghép chặt lấy phản hồi ngay; event đổi phản hồi tức thời lấy tính độc lập và trạng thái bất đồng bộ.

## 11. Vận hành FaaS không chỉ là viết handler

Function cần cấu hình trigger, quyền đọc/ghi, batch size, timeout, bộ nhớ/CPU, retry, giới hạn concurrency, logging, cảnh báo và cách deploy version. Nếu nhiều function nhỏ tạo thành một nghiệp vụ, metadata phải cho biết function thuộc bounded context nào, ai sở hữu dữ liệu và ai chịu trách nhiệm khi quy trình dừng giữa chừng.

Chia một function dùng chung cho nhiều sản phẩm có thể làm luồng nghiệp vụ bị phân mảnh và khiến quyền sở hữu thay đổi trở nên mơ hồ. Thêm version giúp mỗi bên đổi độc lập nhưng cũng tạo công việc duy trì nhiều bản. Hãy bắt đầu với số function vừa đủ để thể hiện ranh giới trách nhiệm; tách nhỏ thêm khi có lý do cụ thể về quyền sở hữu, mở rộng hoặc vòng đời triển khai.

Khi function tự giữ kết nối consumer, cần quyết định cách đóng kết nối và nhả partition trước khi instance dừng. Với invocation thưa, để instance ngủ mà vẫn giữ assignment có thể làm chậm việc phân công lại partition cho instance kế tiếp. Với workload gần như liên tục và môi trường warm được tái sử dụng, giữ kết nối có thể giảm chi phí khởi tạo, nhưng không biến process thành nơi lưu state bền vững.

Mô hình này hợp với workload gián đoạn, bursty, stateless hoặc chia được thành bước độc lập khi nền tảng phù hợp. Nó kém tự nhiên hơn khi workload cần kết nối liên tục, state lớn nóng tại chỗ, phối hợp nhiều stream theo event time hoặc runtime chạy lâu. Vẫn có thể dùng, nhưng phải tính chi phí nền tảng và complexity điều phối.

Có thể chọn FaaS mã nguồn mở chạy trên container management system, dịch vụ FaaS trong nhà, hoặc nền tảng cloud được quản lý. Tự vận hành có thể tận dụng hạ tầng sẵn có nhưng đội ngũ phải nhận phần quản lý runtime; cloud giảm công cấp máy nhưng có thể gắn function chặt với broker và dịch vụ của cùng nhà cung cấp. Các con số retention được nêu trong sách phản ánh thời điểm viết, không dùng như giới hạn hiện hành chung cho AWS, Google Cloud hay Azure.

## 12. Durable function là năng lực riêng, không xóa khác biệt

Tính năng durable workflow có thể lưu tiến trình, chờ lâu và khôi phục từ checkpoint, khiến quy trình dài trông giống một function. Khi dùng, hãy đọc hợp đồng về state được lưu, bước nào có thể phát lại, external side effect có được replay an toàn không, và giới hạn thời gian/chi phí nào áp dụng.

Tài liệu AWS Lambda hiện phân biệt invocation thông thường với Durable Functions; môi trường thông thường có giới hạn thời gian, còn durable workflow bổ sung persistence, checkpoint và chờ giữa các bước. Đây là ví dụ cho thấy FaaS thay đổi theo sản phẩm và thời điểm. Không áp con số hoặc bảo đảm của AWS sang nhà cung cấp khác, cũng không đánh đồng durable workflow với engine stream tổng quát.

## 13. Framework nặng sở hữu runtime xử lý chuyên dụng

Framework nặng thường nhận topology/dataflow, chia thành task rồi chạy trên cụm tài nguyên xử lý. Cluster có thể điều phối job, phân task cho worker, giám sát lỗi, phân bổ CPU, bộ nhớ, đĩa và thực hiện cơ chế state/checkpoint do framework cung cấp. Broker vẫn giữ vai trò lưu và vận chuyển event; processing cluster chịu thêm phần thực thi phân tán.

Hình 11-1 tách vai trò thành master và worker. Master nhận topology, lập kế hoạch rồi phân task; executor trên worker chạy các task bằng CPU, bộ nhớ và đĩa của node. Một job thường sống lâu như một service và tiếp tục xử lý khi event đến. Task manager theo dõi task, khởi chạy lại task lỗi trên executor còn khả dụng; một bản task manager dự phòng giúp tránh để lỗi của một node làm dừng toàn bộ job. Các sơ đồ trong sách dùng ZooKeeper để phối hợp và chọn master đang hoạt động. Đây là ví dụ lịch sử, không phải yêu cầu mọi framework hiện nay phải dùng ZooKeeper; điều cần có là cơ chế coordination phù hợp với framework.

Hình 11-2 cho thấy đường đi của một job: client gửi topology tới master, master biến nó thành task và phân cho executor, rồi task kết nối tới broker để đọc stream. Ví dụ minh họa dùng một task cho mỗi partition, nhưng đó không phải quy tắc cố định. Một task có thể đọc nhiều partition; với nguồn dạng queue, nhiều task cũng có thể chia việc đọc cùng nguồn. Vì cách chia này ảnh hưởng thứ tự, trạng thái theo key và năng lực song song, cần kiểm tra semantics của source và framework cụ thể.

Nhóm công cụ này phát triển từ xử lý batch quy mô lớn như Hadoop/MapReduce khi nhu cầu có kết quả gần thời gian thực tăng lên. Chương sách dùng Spark, Flink, Storm, Heron và Beam làm ví dụ về những cách tổ chức runtime khác nhau. Coordination vẫn cần thiết, nhưng cơ chế cụ thể tùy framework và version.

Điểm mạnh là mô hình thống nhất cho biến đổi dài hạn, stateful join, aggregation, window và phục hồi job. Đổi lại, đội ngũ phải học và vận hành một hệ phân tán nữa: quản lý cluster/runtime, nâng cấp, cấu hình tài nguyên, theo dõi checkpoint và xử lý cạnh tranh giữa workload. Nhiều công cụ ban đầu hướng tới analytics; cách materialize bảng lâu dài, join và phục vụ state kiểu microservice không đồng đều. Cluster riêng không tự làm code đúng; nó chỉ cung cấp cơ chế mà ứng dụng cần cấu hình và dùng đúng.

Chương 11 nêu các workload thường gặp như ETL, phân tích session/window, phát hiện mẫu bất thường, tổng hợp có state và xử lý stateless. Những khả năng này làm framework hữu ích cho phân tích khối lượng lớn, nhưng không tự biến nó thành một service nghiệp vụ nhỏ. Nhiều framework được thiết kế quanh cluster riêng, không phải quanh vòng đời deploy độc lập của từng microservice. Sách cũng lưu ý phần lớn ví dụ nặng thời đó chạy trên JVM, nên ngôn ngữ triển khai bị giới hạn; một cách tách trách nhiệm là để framework tạo phép biến đổi hoặc state view, còn service viết bằng ngôn ngữ khác đảm nhiệm API và logic nghiệp vụ.

Khả năng giữ một entity table lâu dài, stream-table join và table-table join không đồng đều giữa các framework. Có hệ thống hỗ trợ materialization hoặc global window nhưng tài liệu ít làm rõ hơn so với time-window aggregation; đôi khi phải tự xây join/state view. Trước khi chọn, hãy kiểm tra đúng phiên bản và API: “có state” chưa đồng nghĩa state được phục vụ, ghép join được, hoặc phù hợp làm read model cho service.

## 14. Cluster và ứng dụng có nhiều kiểu triển khai

Cluster có thể là dịch vụ được quản lý, cụm riêng hoặc tài nguyên do nền tảng quản lý container điều phối. Ứng dụng có thể có driver ở ngoài cluster để điều phối job, hoặc được gửi vào cluster để cluster tự quản lý driver lẫn worker. Những lựa chọn này ảnh hưởng nơi đặt log, API điều khiển, vòng đời job, quyền truy cập và cách tìm nguyên nhân khi job mất kết nối.

Chương 11 phân biệt ba cách sở hữu cluster. Dịch vụ managed giảm việc cấp máy và nhu cầu chuyên gia nội bộ nhưng thường tốn phí hơn; mức độ che giấu hạ tầng và tính năng đi kèm khác nhau theo nhà cung cấp. Cluster tự quản lý cho quyền kiểm soát lớn và hợp workload cần rất nhiều worker, đổi lại đội ngũ nhận toàn bộ vận hành. Cách thứ ba dùng container management system (CMS): có thể đặt các node của cluster lên tài nguyên CMS, hoặc để CMS cấp tài nguyên và chạy từng job riêng. Ví dụ, CMS có thể cấp thêm node cho pool của framework, sau đó framework mới chia tài nguyên ấy cho job. Chọn managed service, cluster dùng chung hay cluster riêng cho từng team cũng thay đổi phạm vi nâng cấp, giám sát và hỗ trợ.

Khi chạy cluster trên CMS, log, giám sát, quản lý tài nguyên và khả năng khởi động lại node có thể dùng chung với hệ microservice. Nhưng master hoặc thành phần cần tính sẵn sàng cao đôi khi cần assignment ổn định; để CMS liên tục dời chúng khi scale có thể gây báo động nhầm hoặc gián đoạn coordination. Khi CMS quản lý từng job, mỗi job có thể được cô lập, dùng phiên bản/framework khác và theo cùng quy trình deploy service. Đổi lại, không phải framework, CMS hay tính năng cluster nào cũng được hỗ trợ đầy đủ; autoscaling và vận hành có thể khác chế độ cluster đầy đủ. Các tên chế độ và mức hỗ trợ trong sách gắn với công nghệ ở thời điểm xuất bản, nên cần kiểm tra tài liệu phiên bản hiện hành.

Tên chế độ driver/cluster trong sách gắn với framework cụ thể. Không giả định mọi framework hiện nay có đúng hai chế độ giống nhau. Với sản phẩm được chọn, xác minh process nào phải sống để job tiếp tục, điều gì xảy ra khi coordinator/driver mất, và ai chịu trách nhiệm restart hoặc nâng cấp.

Trong driver mode của các ví dụ Spark/Flink trong sách, một process driver ở ngoài worker cluster điều phối job; worker vẫn thực thi workload. Dừng driver sẽ dừng ứng dụng, nên có thể quản lý driver như một service để deploy hoặc terminate job. Trong cluster mode, ứng dụng được gửi hẳn cho cluster; hệ thống trả về application ID để gọi API quản lý vòng đời. Khi ấy pipeline deploy phải giao tiếp trực tiếp với API của framework. Đây là hai cách tổ chức cụ thể của các framework được sách nêu, không phải hợp đồng chung cho mọi engine.

## 15. Checkpoint gắn state với vị trí input


Checkpoint hữu ích không chỉ chụp riêng counter. Nó cần biểu diễn state của operator và điểm tương ứng trên input stream để sau khôi phục, engine tiếp tục như một lần thực thi nhất quán. Nếu chỉ restore counter mới nhất nhưng đọc lại input từ vị trí không khớp, giá trị có thể bị cộng trùng; nếu tiến input quá xa mà mất state, kết quả có thể thiếu.

Trong mô hình mà sách trình bày, checkpoint giữ vị trí partition/offset của input và keyed state của phép aggregate, join hoặc window sao cho chúng được ghi đồng bộ. Với Apache Flink 2.3, tài liệu mô tả checkpoint chứa state operator cùng điểm input stream, rồi khôi phục state và replay record từ điểm đó. Chi tiết phụ thuộc source connector, sink và cấu hình; từ “checkpoint” một mình không chứng minh side effect ở hệ thống ngoài được bảo vệ.

Sau restore, task phải nạp xong state tương ứng với assignment rồi mới xử lý event mới. Nếu offset được khôi phục nhưng state store chưa sẵn sàng, phép tính có thể chạy trên state thiếu và tạo kết quả không nhất quán.

Stateful framework thường giữ state trong bộ nhớ để truy cập nhanh, có thể spill ra đĩa khi thiếu RAM hoặc cần bền hơn. Bản sao checkpoint cần nằm ngoài worker để lỗi hoặc thay thế node không làm mất bản phục hồi duy nhất. Internal state nhanh và dễ scale theo engine, nhưng vẫn chịu ảnh hưởng của disk/node failure và các đợt CMS thay đổi tài nguyên. Mỗi framework có cách checkpoint khác nhau; luôn xác minh snapshot bao gồm gì, lưu ở đâu và khôi phục assignment/partition thế nào.

Sách đối chiếu hai nhịp thực thi. Spark Streaming dùng **microbatch**: mỗi batch tạo một window tumbling theo processing time, thường cỡ một giây trong ví dụ; tăng kích thước giảm số lần coordination nhưng kéo dài thời gian thấy kết quả. Flink có thể chạy liên tục và chụp checkpoint định kỳ khi barrier đi qua dataflow, nên ranh giới checkpoint không buộc window phải có cùng kích thước. Đây là mô hình giải thích trong sách; hành vi cụ thể cần kiểm tra theo framework và version đang triển khai.

## 16. Checkpoint không tự làm mọi side effect exactly-once

Nếu output ghi vào sink được framework tích hợp đúng giao thức, framework có thể cung cấp guarantee trong phạm vi đã nêu. Nếu operator gọi API bên ngoài rồi checkpoint thất bại, framework có thể chạy lại operator và gọi API lần nữa. Khi đó sink bên ngoài cần transaction phù hợp hoặc ứng dụng phải thiết kế idempotency/deduplication.

Tương tự, Kafka Streams gắn state store, input offset và output topic của Kafka để hỗ trợ processing guarantee khi cấu hình phù hợp. Guarantee này không tự mở rộng sang email service hay database bất kỳ mà chương trình gọi thêm. Hãy hỏi: exactly-once cho đối tượng nào, giữa nguồn và đích nào, với connector, version và config nào?

## 17. Khôi phục state có thể kéo dài thời gian ngừng xử lý

Sau khi task chuyển máy, state cần khôi phục từ checkpoint, changelog hoặc snapshot. State càng lớn và replay càng chậm thì thời gian trước khi task xử lý hữu ích trở lại càng dài. Nếu nguồn chỉ giữ dữ liệu ngắn hơn thời gian cần để khôi phục, ứng dụng có thể không đọc lại đủ dữ liệu để tái dựng kết quả.

Retention, checkpoint interval, kích thước state và tốc độ xử lý liên quan trực tiếp. Bản sao sẵn có giảm công việc nạp lại nhưng tốn tài nguyên; checkpoint thường xuyên giảm phần replay nhưng tăng I/O và overhead. Đặt mục tiêu recovery trước rồi đo trên workload đại diện, đừng chỉ chọn tham số vì đó là mặc định.

## 18. Partition giới hạn song song; state làm scale khó hơn

Với input đã chia partition, mỗi partition là một nguồn thứ tự và đơn vị chia việc. Nếu có ít partition, thêm worker không tạo thêm lane xử lý hữu ích. Nếu key skew khiến một partition nóng, nhiều partition vẫn có thể nghẽn ở lane đó. Chọn key vì thế ảnh hưởng thứ tự, locality và cân bằng tải.

Stateless task thường dễ di chuyển hơn. Stateful task còn phải chuyển hoặc khôi phục state đúng với key/partition mới. Rescale có thể chạy trực tiếp nếu framework hỗ trợ, hoặc cần dừng job, checkpoint/savepoint rồi chạy lại với parallelism khác. Chi tiết như incremental state movement, shuffle service hay giới hạn maximum parallelism thuộc framework/version cụ thể, không áp làm quy luật chung.

Scale job khác với scale cluster: thêm task chỉ giúp khi cluster còn CPU, memory và network để chạy chúng. Autoscaler có thể nhìn lag, latency hoặc mức sử dụng tài nguyên; nếu phản ứng quá nhanh với dao động nhỏ, scale liên tục lại gây chuyển state và rebalance. Sách dùng Spark dynamic allocation cùng external shuffle service làm ví dụ để dữ liệu shuffle không phụ thuộc executor vừa bị dừng; đây là cơ chế riêng của cấu hình đó, cần đối chiếu tài liệu Spark hiện hành trước khi áp dụng.

Khi tăng/giảm task trong lúc job chạy, framework phải chuyển partition lẫn state, đồng thời giữ dữ liệu shuffle mà downstream task còn cần. Nếu executor upstream bị dừng trước khi consumer lấy xong dữ liệu trung gian, stage sau có thể mất nguồn shuffle. External shuffle service tách dữ liệu này khỏi vòng đời executor; một số phiên bản Spark về sau còn có cách giữ executor tạo shuffle file cho tới khi consumer dùng xong. Cả hai đều là giải pháp cụ thể, không phải tính chất tự có của “dynamic scaling”.

Cách phổ biến hơn là rescale bằng restart: tạm dừng đọc, chụp checkpoint, dừng job, rồi khởi động lại với số worker/parallelism mới và nạp lại state. Cách này dễ áp dụng rộng hơn nhưng tạo khoảng dừng. Với stateful pipeline, số partition của input nhỏ nhất thường chặn mức song song hữu ích; nếu cluster còn tài nguyên nhưng source chỉ có ít lane, thêm worker vẫn không giúp throughput. Tách rõ giới hạn của job khỏi khả năng cấp thêm node cho cluster.

## 19. Session window cho thấy ích lợi của engine

Giả sử cần ghép lượt xem và click theo userId, rồi gom thành phiên hoạt động: khoảng trống 30 phút kết thúc phiên hiện tại. Mỗi event chỉ mang một phần thông tin; để biết phiên đã đóng hay vẫn có thể nhận thêm event, processor giữ state theo user, thời điểm hoạt động cuối và aggregate cần phát.

Stream engine có thể cung cấp phép keying, window/session, watermark, state và recovery theo API của nó. Nhưng ngữ nghĩa event time, event đến muộn, thời điểm phát kết quả, xóa state và late correction vẫn phải được quyết định. Framework không biết doanh nghiệp muốn sửa báo cáo cũ hay bỏ qua click đến trễ nếu ta chưa định nghĩa hợp đồng đó.

## 20. Framework nhẹ chạy cùng process ứng dụng

Trong mô hình nhẹ của sách, thư viện xử lý stream nằm trong ứng dụng và các instance tham gia cơ chế chia partition của broker. Không cần thêm cluster xử lý chuyên dụng. Broker cung cấp input/output log, phối hợp group và có thể giữ internal topic dùng cho repartition hoặc state changelog.

Điều này giảm số cụm cần vận hành và hợp khi workload gắn tự nhiên với một service. Nhưng “nhẹ” không có nghĩa state, rebalance hay recovery biến mất. Chúng được xây trên broker và lifecycle ứng dụng; khi instance rời group, partition và state tương ứng vẫn cần bàn giao hoặc nạp lại.

Kafka: The Definitive Guide gọi xử lý độc lập từng record là **single-event processing**: lọc event không cần thiết, branch event ưu tiên cao sang topic riêng, hoặc đổi biểu diễn như JSON sang Avro. Figure 14-3 vẽ log input đi qua nhánh rồi tới các topic output. Vì kết quả chỉ phụ thuộc record hiện tại, ứng dụng không cần aggregate state theo key; thay instance thường đơn giản hơn pipeline stateful. Điều đó không bỏ qua offset, retry, side effect ngoài Kafka hay hợp đồng idempotency ở sink.

## 21. Repartition chuyển event tới nơi có thể xử lý cùng nhau

Phép group/join có thể yêu cầu mọi record cùng key về cùng lane xử lý. Nếu dữ liệu đầu vào đang partition theo key khác, framework có thể phát record vào internal stream đã repartition theo key cần thiết. Task phía sau đọc partition mới để xử lý event cùng key cạnh nhau.

Shuffle này tạo thêm đọc/ghi, serialization, lưu trữ và độ trễ; đổi lại, operator sau có đủ record để tính state theo key. Hãy kiểm tra topology xem phép toán nào tạo repartition boundary và key có đúng với câu hỏi nghiệp vụ không. Thêm worker không sửa được key thiết kế sai hoặc key quá nóng.

Figure 14-5 trong sách cho thấy repartition có thể là một pha trong phép tính nhiều bước. Mỗi partition trước hết tính mức tăng/giảm theo từng mã cổ phiếu; các bản tóm tắt nhỏ được ghi vào topic trung gian một partition, rồi một task chọn top 10 toàn cục. Ta chuyển ít dữ liệu tổng hợp thay vì toàn bộ trade log. Topic một partition đơn giản hóa phép tính toàn cục nhưng giới hạn song song ở pha cuối, nên chỉ hợp lý khi dữ liệu đã được rút gọn đủ nhiều.

## 22. Changelog giữ đường khôi phục cho state cục bộ

Framework nhẹ có thể lưu state gần task để truy cập nhanh, đồng thời ghi thay đổi state vào changelog trên broker. Nếu task chuyển máy hoặc local disk mất, instance mới tạo lại state bằng cách replay changelog trước khi tiếp tục input mới. Local state giúp truy cập nhanh; changelog giúp khôi phục và di chuyển.

Chi phí vẫn tồn tại: restore có thể lâu, changelog tiêu thụ dung lượng và băng thông, schema state cần tương thích khi deploy phiên bản mới. State restore cũng phải khớp partition assignment hiện tại. Không nên xóa internal topic hoặc local state theo phỏng đoán; làm vậy có thể buộc rebuild dài hoặc phá khả năng khôi phục runtime đang dựa vào.

## 23. Hot standby đổi tài nguyên lấy thời gian khôi phục

Một số framework duy trì bản sao state chưa active trên instance khác. Khi task chính lỗi, bản sao gần bắt kịp có thể giảm lượng changelog phải phát lại. Với Kafka Streams 4.4, tài liệu mô tả standby replica như bản sao state giúp giảm độ trễ failover; chúng cần thêm instance, CPU, bộ nhớ/đĩa và lưu lượng đồng bộ.

“Hot standby” không đồng nghĩa chuyển đổi tức thời trong mọi sự cố. Bản sao phải đủ mới, instance phù hợp phải khỏe và assignment phải hoàn tất. Hãy đo thời gian phục hồi, tính chi phí nhân bản state và xem failure domain; đặt active và standby cùng một rack/host có thể làm mất lợi ích khi cả rack/host lỗi.

## 24. Stream-table join cần phân biệt update và xóa

Một luồng click có thể được làm giàu bằng bảng quảng cáo: tra adId để lấy tên và loại quảng cáo, rồi phát click đã bổ sung thông tin. Bảng thường được biểu diễn như state theo key, còn stream là các sự kiện theo thời gian. Kết quả phụ thuộc cách đồng bộ key/partition, loại join, thời điểm cập nhật bảng và framework.

Trong Kafka compacted topic, record có value null thường được dùng làm tombstone để biểu thị xóa key, nhưng ý nghĩa chính xác và thời gian giữ phụ thuộc cấu hình/topic và API. Không được coi tombstone là object quảng cáo có trường rỗng rồi dereference tùy tiện. Hãy xử lý nhánh delete rõ ràng và đọc semantics join của framework hiện hành.

Mô hình đầy đủ hơn có thể đi từ session stream sang conversion events, aggregate tổng conversion theo adId thành bảng materialized, rồi join bảng đó với bảng entity quảng cáo để phát record đã làm giàu. Các phép đổi key và group có thể cần internal repartition stream để conversion và entity cùng adId về cùng partition; sau đó mới join được state cục bộ. Với full outer join, kết quả có thể biểu diễn cả quảng cáo chưa có conversion lẫn conversion đến trước entity. Cách cập nhật output khi bảng đổi hoặc xóa vẫn phụ thuộc semantics của framework và loại join.

Một đoạn code minh họa trong sách kiểm tra “sum khác null hoặc ad khác null” rồi truy cập cả hai giá trị. Điều kiện OR đó không an toàn nếu một bên null. Khi viết joiner, hãy xử lý riêng trường hợp đủ cả hai phía, thiếu một phía hoặc tombstone; sau đó kiểm chứng behavior theo API/version thực tế thay vì sao chép đoạn minh họa.

## 25. Lightweight không nhẹ về mọi mặt

Framework nhẹ giảm một runtime cluster riêng, nhưng vẫn cần vận hành broker, internal topics, schema, state restore, consumer group, memory và rolling deploy. Khi stateful task rebalance, thời gian phục hồi changelog có thể làm service tăng lag. Nếu ứng dụng thường xuyên scale lên/xuống, chuyển state và warm-up có thể chiếm phần lớn thời gian xử lý.

Framework nặng thêm tầng cluster và công cụ vận hành riêng, nhưng có thể phù hợp khi nhiều job cần chung năng lực window/stateful processing hoặc workload cần runtime chuyên biệt. So tổng chi phí: broker, cluster, nhân lực trực vận hành, thời gian recovery, độ trễ, ngôn ngữ, quan sát và rủi ro nâng cấp. Đừng dùng số lượng thành phần làm đại diện duy nhất cho độ phức tạp.

Với nhiều team, có thể cấp cluster riêng để cô lập hoặc chia namespace và quota trên cluster chung. Cluster riêng tăng số cụm cần nâng cấp, giám sát và trả chi phí coordination; trên cluster chung, một job replay từ đầu có thể chiếm tài nguyên rảnh khiến job đang chạy không scale kịp và trễ SLO. Cần đặt độ ưu tiên, giữ phần capacity dự phòng, giới hạn tốc độ scale và chia quota theo team. Quota có thể bảo vệ workload nhưng cũng làm phân mảnh tài nguyên; vì vậy cách cấp tài nguyên là một phần của thiết kế đa thuê, không chỉ là cấu hình hạ tầng.

Framework heavy thường có gốc JVM, phổ biến Java/Scala; Python và SQL có thể thuận tiện cho phân tích nhưng tập phép toán và cú pháp khác nhau. Ngôn ngữ khai báo giảm công học API riêng, nhưng không bảo đảm runner hỗ trợ đủ thao tác. Khi chọn framework, tính cả đội vận hành: ai theo dõi cluster, phân tài nguyên, xử lý sự cố, nâng cấp và phân bổ chi phí? Một engine mạnh nhưng thiếu năng lực vận hành hoặc thiếu API/connector cần thiết có thể làm hệ thống khó tin cậy hơn.

## 26. Beam là mô hình lập trình; runner mới thực thi

Apache Beam phân biệt pipeline/API lập trình với runner thực thi pipeline đó trên engine. Điều này giúp biểu đạt một số xử lý theo mô hình dùng chung, nhưng không có nghĩa mọi runner hỗ trợ mọi capability hoặc cho hiệu năng/semantics giống nhau. Tài liệu Beam duy trì capability matrix để người dùng đối chiếu runner với tính năng.

Khi dùng abstraction đa nền tảng, hãy kiểm tra ba lớp: API cho phép viết gì, runner triển khai được tính năng nào, và connector/source/sink thực sự giữ guarantee nào. Portability có ích khi có lý do chuyển runtime; nếu đội ngũ chỉ chạy một engine, abstraction thêm có thể khiến chẩn đoán semantics khó hơn mà không đem lại giá trị tương ứng.

## 27. Framework JVM không tự chuyển guarantee sang Go consumer

Kafka Streams và nhiều API/framework trong sách có API JVM. Service Go dùng Kafka client có thể đọc và ghi record, nhưng không tự có state store, changelog restore, session-window engine, checkpoint phối hợp nhiều operator hay atomic commit như framework khác.

Java và Scala là lựa chọn phổ biến trong nhóm này. Một số framework có API Python hoặc SQL, nhưng phạm vi phép toán và cú pháp khác nhau.

Muốn dùng Go, ta có thể tự xây các phần đó, chọn framework hỗ trợ phù hợp, hoặc để một dịch vụ stream engine làm phần stateful rồi trao đổi qua topic/API. Đó là quyết định kiến trúc có chi phí. Hãy ghi rõ phần nào do client library cung cấp, phần nào ứng dụng tự đảm bảo và phần nào thuộc runtime khác.

## 28. Ví dụ: đếm click và làm giàu quảng cáo

Đầu vào có bốn event: c1=(u7, ad3, view, 10:00), c2=(u8, ad3, click, 10:01), c3=(u7, ad3, click, 10:02), c4=(u7, ad3, view, 10:03). Bảng quảng cáo ánh xạ ad3 sang (Tên A, banner). Yêu cầu ban đầu là tổng view/click theo ad và số click theo user trong cửa sổ phiên.

Nếu gap phiên là 30 phút, các event của u7 trong ví dụ nằm cùng một session. View lúc 10:00 có click tiếp theo lúc 10:02 nên tạo một conversion cho ad3; view lúc 10:03 chưa có click theo sau trong input này. Click của u8 không có view trước đó trong session của u8. Conversion table vì vậy có ad3 với tổng 1. Sau join với entity table, output có thể chứa ad3 cùng tên “Tên A” và loại “banner”. Đây là trace minh họa theo giả định đã nêu, không phải output của một framework đã chạy.

Với consumer cơ bản, code đọc partition, cập nhật counter bền vững theo key, lưu tiến độ và phát aggregate. Ta tự chịu trách nhiệm phối hợp state với offset. Với FaaS, trigger có thể gửi batch cho function; nếu function chỉ tăng counter bên ngoài, retry phải được chống lặp. Với framework nhẹ, operator có thể group theo ad/user, dùng local state được changelog hỗ trợ và chạy trong ứng dụng. Với framework nặng, topology có thể chạy trên cluster và checkpoint state/operator cùng vị trí input theo semantics engine.

Trong cả bốn trường hợp, ad3 cần về cùng state partition cho phép tính theo ad; event theo u7 cần cùng state theo user. Nếu input đang partition theo userId mà phép tính sau yêu cầu adId, có thể cần repartition/shuffle. Cửa sổ phiên còn cần định nghĩa event time, gap 30 phút, late event và khi nào kết quả phát ra. Công cụ giải quyết cách thực thi; nó không tự chọn đúng định nghĩa nghiệp vụ.

## 29. Nếu yêu cầu đổi thành “mỗi click chỉ gửi hóa đơn một lần”

Khi kết quả chỉ là dashboard có thể rebuild, ta có thể chấp nhận retry rồi tính lại từ log, miễn là biết cách rebuild và độ stale chấp nhận được. Nếu mỗi click tạo một khoản tính phí không thể lặp, pipeline cần idempotency key hoặc transaction end-to-end với sink; checkpoint nội bộ không đủ nếu hệ thống thanh toán nằm ngoài giao thức đó.

Thay đổi này làm lựa chọn công cụ khác đi: cần kiểm tra integration của sink, khả năng transaction, deduplication store, phục hồi khi timeout và cách reconcile. Không thể kết luận “framework nặng có exactly-once nên an toàn” nếu payment API không tham gia guarantee. Phần cần chứng minh nằm trên toàn đường đi từ input tới side effect.

## 30. Trace lỗi giúp tìm đúng ranh giới

| Thời điểm | Consumer tự quản lý | Framework có state/checkpoint |
| --- | --- | --- |
| Đọc event c1 | Record đã ở trong memory | Record thuộc một task/operator |
| Ghi side effect | Database ghi counter thành công | Sink/operator thực hiện output |
| Process chết trước khi lưu tiến độ | c1 có thể đọc lại; database cần dedupe | Engine phục hồi checkpoint; output ngoài engine vẫn cần hợp đồng riêng |
| Khởi động lại | App khôi phục state và quyết định offset | Runtime phục hồi state/input theo checkpoint/changelog rồi tiếp tục |

Bảng này không nói framework luôn an toàn hơn. Nó cho thấy framework có thể phối hợp một phần tiến độ và state mà consumer tự viết phải phối hợp. Tác dụng ngoài phạm vi transaction của framework vẫn có thể lặp hoặc mất nếu sink không hỗ trợ cơ chế cần thiết.

## 31. Chọn theo mức state và khả năng vận hành

Hãy bắt đầu bằng phép biến đổi: record độc lập hay cần state theo key, cửa sổ, join, timer? Sau đó hỏi dữ liệu phải khôi phục đến mức nào; số partition và phân phối key có đủ song song không; đầu ra có side effect không thể lặp không; và ai trực vận hành runtime mới?

Consumer cơ bản thường hợp khi logic hẹp, state ít và đội ngũ muốn kiểm soát từng bước. FaaS hợp với trigger/batch có ranh giới tốt, workload không cần process sống liên tục và retry có thể làm an toàn. Framework nhẹ hợp khi muốn stateful stream processing cùng lifecycle service và chấp nhận vận hành broker/state nội bộ. Framework nặng đáng xem khi workload cần topology stateful phong phú, runtime chuyên dụng hoặc nhiều job dùng chung năng lực xử lý. Đây là điểm bắt đầu để đánh giá, không phải luật chọn sản phẩm.

Trong cùng nhóm, hãy so tài liệu, cộng đồng, mức độ hỗ trợ, độ phổ biến, kỹ năng hiện có và API mà sản phẩm thật cung cấp. Một framework nhiều tính năng nhưng không có người vận hành hoặc không hỗ trợ sink cần thiết có thể là lựa chọn tệ hơn công cụ đơn giản đã quen thuộc.

## 32. Checklist trước khi chọn

- Ai đọc nguồn và ai sở hữu offset/checkpoint?
- State nằm ở đâu, được cập nhật cùng tiến độ input bằng cơ chế nào?
- Lỗi sau side effect nhưng trước khi xác nhận input sẽ làm gì?
- Retry cả batch hay từng event; thứ tự theo key được giữ ở đâu?
- Parallelism bị giới hạn bởi partition, key skew, concurrency hay quota nào?
- Repartition và restore tốn thêm bao nhiêu I/O, dung lượng và thời gian?
- Có cần session/window/join/event-time semantics; runner/connector cụ thể hỗ trợ tới đâu?
- Ai triển khai, giám sát, nâng cấp, backup và xử lý cluster hoặc durable workflow?
- Guarantee exactly-once bao phủ source, state và sink nào, ở phiên bản/cấu hình nào?

## 33. Tự kiểm tra: state bị khởi tạo lại sau retry

Một function được gọi lại sau timeout. Lần trước nó đã tăng counter trong database nhưng chưa xác nhận batch; lần này nó nhận cùng event và tăng counter lần nữa. Chỉ tăng timeout có sửa lỗi không?

Không. Timeout thay đổi giới hạn thời gian nhưng không làm side effect và tiến độ thành một transaction. Cần event/operation ID ổn định và thao tác idempotent, hoặc giao thức transaction bao trùm state với input acknowledgment. Nếu nền tảng lưu workflow state, vẫn phải xem replay có chạy lại lời gọi database không và tích hợp idempotency ở đâu.

## 34. Đọc topology Word Count như một chương trình hoàn chỉnh

Kafka Streams có hai mức xây topology. Streams DSL mô tả các bước quen thuộc như lọc, đổi key, nhóm và aggregate; Processor API cho phép viết processor và nối state store ở mức thấp hơn khi DSL không diễn đạt đủ. Mẫu xử lý có thể dùng ở framework khác, còn lớp code bên dưới phụ thuộc API cụ thể. `StreamsBuilder` dựng đồ thị topology trước khi chạy; `KafkaStreams` tạo và quản lý việc thực thi đồ thị đó. Nói cách khác, builder mô tả công việc, runtime thực hiện công việc.

Hãy lần theo Word Count từ đầu đến cuối: đọc topic câu văn; chuẩn hóa và tách từ; chọn từ làm key; bỏ từ không cần đếm; nhóm theo key; đếm vào state store; phát các giá trị cập nhật sang output topic. Những bước biến đổi là một dataflow, không phải một lần gọi hàm xử lý cả topic. State khiến kết quả còn lại sau khi record hiện tại đi qua. Chi tiết ý nghĩa của số đếm và cách consumer đọc các bản cập nhật nằm trong bài [cửa sổ và phép tổng hợp](/vi/notes/messaging/windows-aggregation-and-late-results/).

`application.id` đặt tên cho một ứng dụng Kafka Streams logic: các instance cùng ứng dụng dùng chung danh tính để phối hợp xử lý, consumer group và tài nguyên nội bộ; một ứng dụng độc lập cần ID khác. `bootstrap.servers` chỉ ra nơi bắt đầu kết nối tới Kafka. SerDes xác định cách key/value đi qua topic, repartition và state store. Nếu một kiểu dữ liệu không khớp SerDe mặc định, phải cấu hình SerDe tường minh ở đúng ranh giới. Sai ID có thể khiến hai lần chạy tranh cùng tiến độ hoặc tạo state khác với dự định; sai SerDe có thể làm topology không đọc được dữ liệu dù thuật toán đếm đúng.

Mỗi instance chạy một hay nhiều stream thread, còn partition giới hạn số task có thể xử lý song song. Chạy thêm instance không tạo thêm partition hay làm một key nóng tự chia nhỏ; nó chỉ giúp khi còn partition/task có thể nhận. Sách nhấn mạnh rằng có thể chạy nhiều process của cùng ứng dụng trên máy phát triển; chúng phối hợp qua Kafka và tạo thành cụm xử lý mà không cần dựng riêng YARN/Mesos chỉ để chạy framework. Production vẫn phải vận hành Kafka và lifecycle của các process ứng dụng. Cách triển khai “nhẹ” nghĩa là thư viện chạy cùng process ứng dụng và Kafka hỗ trợ phối hợp, không có nghĩa ứng dụng không có config hay vận hành. Demo gọi `start()` rồi ngủ một lúc và `close()` để minh họa; chương trình thật phải giữ runtime sống theo lifecycle của service và đóng có trật tự khi dừng.

Các đoạn code trong sách dùng API Kafka Streams 2.8-era. Cấu trúc builder–topology–runtime và vai trò của application ID vẫn là mô hình hữu ích, nhưng hãy kiểm tra API cụ thể, SerDe mặc định, tên internal topic và cấu hình shutdown ở phiên bản đang triển khai.

## 35. Topology đi qua mô hình logic, topology vật lý rồi mới chạy

Figure 14-10 cho thấy Word Count không chỉ là chuỗi lời gọi DSL. Input topic đi qua bước tách từ, đổi từ thành key và lọc từ `the`. `groupByKey()` cần đưa cùng key tới cùng task; trong ví dụ, điều đó tạo repartition topic. Sau đó operator `Count` đọc và cập nhật local state rồi ghi các kết quả ra output topic. Processor là các node thực hiện phép tính; source và sink là các node đọc từ và ghi vào Kafka. Repartition topic là ranh giới dữ liệu thật có chi phí mạng, đĩa và serialization.

Kafka Streams thực hiện topology qua ba bước. Ta khai báo KStream/KTable và DSL để tạo mô hình logic; `StreamsBuilder.build(...)` chuyển mô hình đó thành topology vật lý; `KafkaStreams.start()` chạy topology, tiêu thụ input và phát output. Tách ba bước giúp hiểu vì sao tối ưu diễn ra sau khi có graph logic nhưng trước khi runtime chạy.

Kafka Streams có thể tối ưu một số topology, chẳng hạn tái sử dụng source topic hoặc gộp repartition topic khi điều kiện cho phép. Ví dụ trong sách đặt `topology.optimization` thành `OPTIMIZE` và phải truyền cùng `Properties` vào `StreamsBuilder.build(properties)`; chỉ đặt config khi tạo runtime không đủ. Sau khi bật tối ưu, hãy so sánh topology được dựng, lượng dữ liệu Kafka ghi và thời gian thực thi, đồng thời kiểm tra kết quả nghiệp vụ vẫn giống nhau. Tài liệu Kafka 4.4 khuyến nghị production chọn rõ các tối ưu cần bật để thay đổi thư viện không làm topology đổi ngoài dự tính.

## 36. Partition giới hạn số task; thread và instance phân phối phần việc đó

Kafka Streams biến topology thành các task gắn với partition đầu vào. Một task đọc các partition được giao và chạy toàn bộ bước xử lý cho record của chúng; các task có thể tiến hành độc lập. Nhiều stream thread trong một instance, hoặc nhiều instance trên các máy khác nhau, giúp chạy nhiều task cùng lúc. Nhưng thêm thread không chia nhỏ một task nóng: số partition và cách key được phân phối đặt giới hạn song song. Nếu đã có nhiều instance hơn task, instance dư có thể đang nhàn nhưng vẫn sẵn sàng nhận việc khi instance khác lỗi.

Phép join giữa hai stream cần mỗi task nhìn thấy đúng các partition tương ứng của cả hai nguồn. Với Kafka Streams, các topic tham gia phép join phải có số partition tương thích và dùng cách partition theo join key tương thích; nếu không, cùng một `userId` có thể nằm ở task khác nhau và không gặp nhau. Đây là điều kiện phân phối dữ liệu, không chỉ là một lựa chọn tuning. Kiểm tra co-partitioning trước khi scale instance; nhiều process hơn không sửa được một topology chia key sai.

## 37. Repartition tạo một ranh giới mới giữa hai phần của topology

ClickStream ban đầu được phân phối theo `userId`. Nếu ta cần thống kê theo zip code, `groupBy` đổi key và Kafka Streams phải gửi record tới partition mới theo zip code. Framework ghi các record đã đổi key vào một repartition topic; nhóm task phía sau đọc topic đó và tiếp tục aggregate. Figure 14-13 cho thấy topology được chia thành hai subtopology quanh topic này.

Topic trung gian tạo I/O, serialization, lưu trữ và độ trễ, nhưng cũng tách lịch chạy của hai nhóm task. Phần đầu có thể tiếp tục ghi theo tốc độ của nó trong khi phần sau đọc và xử lý độc lập. Chúng vẫn có quan hệ dữ liệu—output của phần trước là input của phần sau—nhưng không phải chia sẻ state hay gọi trực tiếp lẫn nhau. Vì thế hãy xem topology để biết phép đổi key nào tạo ranh giới thật và định lượng lượng dữ liệu đi qua đó.

## 38. Stream processing lấp khoảng thời gian batch bỏ ngỏ

Batch có thể khiến một thay đổi trong hệ thống nguồn chờ tới lần chạy kế tiếp; một lệnh request–response lại đòi hỏi phản hồi gắn với chính request. Stream processing phù hợp khi nhiều hệ thống cần nhận cập nhật trong vài giây hoặc vài phút, nhưng ứng dụng không cần một câu trả lời đồng bộ trong vài mili giây. Đó là khoảng giữa “đợi batch” và “trả lời ngay trong request”.

Ví dụ khách sạn cho thấy stream processing có thể nối nhiều bước vốn nằm ở các hệ thống khác nhau. Khi khách đặt phòng, hệ thống cần cập nhật gần như ngay các khách sạn trong chuỗi và quầy lễ tân để nhận diện khách thân thiết, xác nhận đặt phòng, thu tiền, gửi hóa đơn và trả lời câu hỏi. Mục tiêu là hoàn tất các cập nhật trong vài phút thay vì chờ batch kế tiếp; đây vẫn là luồng bất đồng bộ, không phải lời hứa rằng mọi bước hoàn tất tức thời hay trong một transaction duy nhất.

## 39. Use case cho biết độ trễ có giá trị ở đâu

Với thiết bị IoT, dữ liệu cảm biến có thể giúp nhận ra nhu cầu bảo trì trước khi thiết bị hỏng: công tắc bắt đầu làm rơi gói tin, máy trong dây chuyền cần lực siết lớn hơn, hoặc hộp cáp phải khởi động lại thường xuyên. Hệ thống gom và so sánh sự kiện ở quy mô lớn; mẫu phát hiện được cần chuyển thành hành động vận hành như cảnh báo hoặc yêu cầu kiểm tra. Mỗi thiết bị và ngành có tín hiệu riêng, nên đây là dạng bài toán chứ không phải một thuật toán chung.

Phát hiện gian lận cũng cần tìm mẫu trong dòng sự kiện, nhưng độ trễ quyết định giá trị của kết quả. Nếu phát hiện giao dịch bất thường trước khi phê duyệt, hệ thống còn cơ hội chặn hoặc kiểm tra; nếu đến sau nhiều ngày, việc xử lý hậu quả khó hơn. Trong an ninh mạng, một máy nhiễm mã độc có thể định kỳ “beacon” ra ngoài để nhận lệnh. So sánh địa chỉ đích và nhịp kết nối với hành vi thường ngày có thể phát hiện dấu hiệu lạ sớm hơn. Stream processing đưa dữ liệu đến nơi phát hiện kịp thời; quy tắc quyết định, mức cảnh báo sai và hành động phản ứng vẫn là hợp đồng của ứng dụng.

Ba ví dụ không cùng một yêu cầu độ trễ: đặt phòng cần nhiều hệ thống cùng thấy cập nhật trong vài phút, IoT cần bắt xu hướng trước khi thiết bị hỏng, còn gian lận có thể cần quyết định trước khi giao dịch được duyệt. Hãy bắt đầu từ thời điểm mà kết quả còn hữu ích, rồi xác định state cần giữ, dữ liệu cần nối và hành động được phép lặp.

## 40. Chọn framework theo hình dạng workload và khả năng vận hành

| Dạng workload | Câu hỏi đầu tiên | Hướng đánh giá |
| --- | --- | --- |
| Ingest và biến đổi nhẹ | Chỉ cần chuyển dữ liệu giữa hệ thống, đổi định dạng hoặc lọc đơn giản? | Một hệ thống connector như Kafka Connect có thể đủ; không cần vận hành stream engine nếu không có state hay logic phức tạp. |
| Hành động độ trễ rất thấp | Phải trả lời đồng bộ ngay trong một request? | Request/response thường hợp hơn. Nếu vẫn dùng stream, hãy kiểm tra khả năng xử lý từng event và độ trễ thay vì mặc định microbatch đáp ứng được. |
| Microservice bất đồng bộ | Dịch vụ cần nhận thay đổi, giữ state cục bộ hoặc phục vụ materialized view? | Xem khả năng tích hợp message bus/CDC, local store, cập nhật state và khôi phục sau lỗi. |
| Phân tích gần thời gian thực | Cần aggregation, window, join hoặc truy vấn theo nhiều chiều? | Đánh giá API cho custom aggregation, window và join cùng chi phí state, shuffle và restore. |

Sau khi khớp workload, đánh giá khả năng deploy, quan sát, debug, scale và phát lại dữ liệu; thời gian phát triển qua API; framework tự xử lý bao nhiêu chi tiết khó như recovery; và chất lượng tài liệu, cộng đồng, connector lẫn hỗ trợ phiên bản. Bảng tính năng không đủ để chọn: abstraction chỉ hữu ích khi nó làm phần khó dễ hơn mà vẫn để đội ngũ nhìn thấy ranh giới lỗi và chi phí.

## 41. Giữ môi trường phát triển gần với môi trường chạy thật

Phần mở đầu Appendix A nhắc rằng Kafka chạy trên JVM nhưng hiệu năng và lỗi vẫn có thể phụ thuộc hệ điều hành. Hướng dẫn cũ khuyên dùng Linux hoặc máy ảo giống môi trường production khi phát triển trên desktop khác. Coi đây là nguyên tắc về độ tương đồng môi trường, không phải danh sách hỗ trợ hiện hành: cách cài đặt và hệ điều hành được khuyến nghị cần kiểm tra theo phiên bản Kafka, Java và nền tảng đang dùng. Ngay trên trang này, sách bắt đầu hướng dẫn cài Kafka trên Windows; các trang sau tiếp tục phần cài đặt theo thời điểm xuất bản, nên note chỉ giữ lại nguyên tắc về độ tương đồng môi trường.

## Tóm lại: chọn theo ranh giới trách nhiệm, không theo nhãn

Consumer, FaaS, framework nhẹ và framework nặng có thể xử lý cùng dữ liệu nhưng đặt offset, state, scheduling và recovery ở những nơi khác nhau. Khi workload stateless, thêm engine có thể không đáng. Khi state lớn, join và phục hồi là phần cốt lõi, tự viết từng primitive có thể tốn hơn dùng runtime chuyên dụng.

Hãy chọn sau khi vẽ được một event đi qua hệ thống bình thường và lúc lỗi: dữ liệu nào đã lưu, tiến độ nào đã xác nhận, state nào cần restore và side effect nào có thể lặp. Khi đó tên công cụ mới có nghĩa, vì ta biết nó đang nhận trách nhiệm nào và phần nào vẫn thuộc ứng dụng.

## Nguồn đọc và phạm vi

- *Building Event-Driven Microservices*, Ch.9, PDF pp.169–186: FaaS, trigger, function ownership, state, termination, tuning và scaling.
- *Building Event-Driven Microservices*, Ch.11, PDF pp.195–216: heavyweight processing clusters, deployment modes, checkpoints, rescaling, failures, multitenancy và session-window example.
- *Building Event-Driven Microservices*, Ch.12, PDF pp.217–228: lightweight processing, repartition, local state, changelog, hot replicas, Kafka Streams/Samza và stream-table-table enrichment.
- *Kafka: The Definitive Guide*, 2nd edition, Chapter 14, physical PDF pp.596–603: an unbounded event stream, the request–response/batch/stream distinction, the source–processor–sink topology, and the introduction to time and windows. The book’s Kafka Streams examples are from the 2.8 era; current Kafka Streams concepts and architecture are checked separately.
- *Kafka: The Definitive Guide*, 2nd edition, Appendix A, physical PDF p.658: the principle of keeping development close to production; Windows and macOS installation steps are publication-era guidance.
- [Apache Kafka 4.4: Architecture](https://kafka.apache.org/44/streams/architecture/), [Core Concepts](https://kafka.apache.org/44/streams/core-concepts/), [Running Streams Applications](https://kafka.apache.org/44/streams/developer-guide/running-app/) và [Streams DSL](https://kafka.apache.org/44/streams/developer-guide/dsl-api/): task/partition, local state, changelog recovery, scale, standby và tombstone/join. Đã đối chiếu tài liệu 4.4 vào 02/11/2026; không suy rộng semantics Kafka Streams sang client khác.
- [Apache Flink 2.3: Stateful Stream Processing](https://nightlies.apache.org/flink/flink-docs-stable/docs/concepts/stateful-stream-processing/) và [Checkpointing](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/fault-tolerance/checkpointing/): checkpoint, input position, operator state, restore và điều kiện gắn với source/sink.
- [Apache Beam: Basics of the Beam model](https://beam.apache.org/documentation/basics/): phân biệt SDK, pipeline và runner; capability phụ thuộc runner.
- [AWS Lambda: execution environment lifecycle](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtime-environment.html): ví dụ về giới hạn invocation thông thường và durable functions của một nhà cung cấp; không xem đây là quy tắc chung cho mọi FaaS.
- Ví dụ c1–c4, trạng thái bảng quảng cáo, counter, trace sự cố và tiêu chí chọn là teaching examples. Không có consumer, function, cluster, workflow hay benchmark nào được chạy.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.614–619, Figures 14-3–14-5: single-event map/filter/branch, local keyed state, and multiphase repartition/top-10. R0612 routes restore detail to W196 and aggregation economics to W205.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.629–632: Streams DSL và Processor API, topology do `StreamsBuilder` dựng, runtime `KafkaStreams`, cấu hình Word Count, application ID, SerDes, xử lý key và khởi động/đóng ứng dụng; pp.633–635 giới thiệu ví dụ stock statistics và custom SerDe.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.641–642, Figure 14-10: topology Word Count có source/operator/sink, local state và repartition topic; phân biệt logical topology, physical topology và execution; optimization được áp dụng khi builder tạo topology vật lý.
- [Kafka Streams 4.4 Interactive Queries](https://kafka.apache.org/44/streams/developer-guide/interactive-queries/) và [Streams DSL](https://kafka.apache.org/44/streams/developer-guide/dsl-api/): topology DSL, stateful operations và cách công bố kết quả; đối chiếu ngày 15/11/2026. Ví dụ trong sách thuộc API Kafka Streams 2.8-era.
- [Kafka Streams 4.4 configuration: `topology.optimization`](https://kafka.apache.org/44/streams/developer-guide/config-streams/): config phải được truyền vào `StreamsBuilder.build(Properties)`; production nên nêu rõ tối ưu muốn bật; đối chiếu ngày 15/11/2026.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.644–649, Figures 14-11–14-13: partition là đơn vị nền cho task parallelism; join cần co-partition; đổi key tạo repartition topic và tách topology thành các subtopology. R0644 đọc tiếp task scaling; p652 là ranh giới của phần use case.
- [Kafka Streams 4.4 Architecture](https://kafka.apache.org/44/streams/architecture/) và [Streams DSL](https://kafka.apache.org/44/streams/developer-guide/dsl-api/): task/partition, thread/instance assignment và co-partition cho join; đối chiếu ngày 15/11/2026.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 14, PDF pp.651–655: ví dụ đặt phòng khách sạn, bảo trì dự đoán IoT, phát hiện gian lận/bất thường, nhóm workload khi chọn framework và tiêu chí vận hành/API/cộng đồng. Các use case minh họa nhu cầu latency/state khác nhau, không phải bảo đảm của runtime.
- *Kafka: The Definitive Guide*, ấn bản thứ hai, Appendix A, PDF p.658: ghi chú theo thời điểm xuất bản về JVM, Linux và việc giữ môi trường phát triển/kiểm thử gần production. Hướng dẫn cài Windows cũng bắt đầu ở p.658; hãy kiểm tra hỗ trợ OS/Java hiện hành thay vì chép nguyên hướng dẫn cũ.

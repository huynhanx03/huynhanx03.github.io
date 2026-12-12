---
title: "Circuit breaker, bulkhead và fallback: cô lập lỗi mà không hứa sai"
category: "System Design"
tags: ["system-design", "circuit-breaker", "bulkhead", "fallback", "resilience", "load-shedding"]
description: "Theo một dependency giao hàng đang chậm để hiểu trạng thái circuit breaker, giới hạn tài nguyên bằng bulkhead và chọn fallback vẫn đúng với hợp đồng nghiệp vụ."
updated: 2026-11-18
translationKey: "system-design/circuit-breakers-bulkheads-and-fallbacks"
draft: false
---

Một trang mua hàng cần gọi dịch vụ đối tác để ước tính ngày giao. Khi đối tác chậm, request của khách không chỉ chờ thêm vài giây: nó có thể giữ worker, connection và chỗ trong hàng đợi. Nếu một pool kết nối dùng chung cho mọi dependency bị lấp đầy, cả chức năng không liên quan đến giao hàng cũng có thể chậm theo.

Ba cơ chế thường xuất hiện ở đây giải quyết ba câu hỏi khác nhau. **Circuit breaker** hỏi: “Với những gì vừa xảy ra, có nên tiếp tục gọi dependency này lúc này không?” **Bulkhead** hỏi: “Dependency này được phép chiếm tối đa bao nhiêu tài nguyên của caller?” **Fallback** hỏi: “Khi không lấy được kết quả chính, nghiệp vụ có thể trả lời thế nào mà vẫn nói đúng sự thật?” Chúng có thể phối hợp, nhưng không thay thế nhau.

## 1. Một dependency chậm có thể chiếm tài nguyên của cả service

Giả sử request trang sản phẩm gọi dịch vụ giao hàng đồng bộ. Trong thời gian chờ, ứng dụng vẫn phải giữ một số tài nguyên: goroutine hoặc worker đang điều phối request, memory cho state, connection tới dependency, slot trong pool và có thể cả chỗ trong queue. Timeout giúp giới hạn thời gian một lần chờ, nhưng nếu 500 request cùng chờ gần hết timeout, chúng vẫn có thể cùng giữ tài nguyên trong khoảng đó.

Nếu các request mới tiếp tục đến nhanh hơn khả năng xử lý, hàng đợi tăng. Latency làm request giữ tài nguyên lâu hơn; thiếu tài nguyên lại làm toàn service phản hồi chậm hơn. Người gọi retry có thể tăng thêm tải đúng lúc dependency và caller đều yếu. [Timeout, retry, jitter và hedging](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/) đã lần theo ngân sách và số attempt; bài này tập trung vào cách ngăn một dependency dùng hết phần tài nguyên dành cho công việc khác.

## 2. Timeout, circuit breaker, bulkhead và fallback khác nhau

| Cơ chế | Giới hạn hoặc quyết định gì? | Điều nó không tự bảo đảm |
| --- | --- | --- |
| Timeout | Caller chờ một lần gọi trong bao lâu | Server đã dừng hay thao tác chưa commit |
| Circuit breaker | Có cho phép thêm lời gọi tới dependency đang thường xuyên lỗi không | Dependency đã được sửa hoặc mọi request đều thành công |
| Bulkhead | Một dependency hoặc nhóm người dùng được dùng tối đa bao nhiêu tài nguyên | Tổng capacity của hệ thống tăng lên |
| Fallback | Caller xử lý kết quả chính không có như thế nào | Giá trị thay thế có cùng ý nghĩa nghiệp vụ với kết quả chính |

Ví dụ, breaker ở trạng thái mở có thể từ chối lời gọi ngay, nhưng lớp xử lý request vẫn cần quyết định trả lỗi, trả dữ liệu cache có giới hạn tuổi hay bỏ phần không thiết yếu khỏi response. Một bulkhead có thể từ chối lời gọi mới khi hết permit trước cả khi breaker đủ bằng chứng để mở. Fallback là chính sách của ứng dụng; không có một kết quả mặc định nào đúng cho mọi domain.

## 3. Circuit breaker là máy trạng thái theo dõi một đường gọi

Hãy hình dung breaker nằm giữa caller và một dependency. Khi hoạt động bình thường, nó cho lời gọi đi qua. Sau đủ bằng chứng về lỗi gần đây, nó tạm chặn đường gọi. Sau một khoảng nghỉ, nó cho một lượng nhỏ request thử lại để kiểm tra khả năng phục hồi. *Building Microservices* minh họa đúng chu trình này: lỗi tăng, breaker ngắt kết nối, gửi kiểm tra sức khỏe thưa hơn, rồi reset khi dependency phục hồi.

Ba trạng thái thường dùng là **closed**, **open** và **half-open**:

1. **Closed:** cho request đi qua và ghi nhận kết quả gần đây.
2. **Open:** từ chối nhanh các lời gọi thuộc phạm vi breaker, thay vì chờ thêm timeout có khả năng lặp lại.
3. **Half-open:** cho một số ít probe đi qua. Thành công đủ theo chính sách thì đóng lại; thất bại thì mở lại và chờ thêm.

“Closed” là trạng thái bình thường dù cái tên nghe như đã đóng đường gọi. Cách nhớ là: ở closed, mạch phần mềm vẫn thông; ở open, breaker tạm ngắt đường tới dependency.

## 4. Closed phải phân biệt lỗi dependency với lỗi nghiệp vụ

Breaker cần ghi nhận những sự kiện có ý nghĩa với khả năng gọi dependency: timeout, kết nối lỗi, quá hạn deadline hoặc một số lỗi server. Một lỗi đầu vào như “mã sản phẩm không tồn tại”, một lần người dùng không đủ quyền hay một kết quả nghiệp vụ hợp lệ như “hết hàng” không mặc nhiên chứng minh dependency đang hỏng. Nếu mọi response không phải thành công đều làm bộ đếm lỗi tăng, breaker có thể mở vì khách hàng gửi request không hợp lệ.

Chính sách có thể dùng số lỗi trong cửa sổ thời gian, tỷ lệ lỗi trên một số lượng lời gọi tối thiểu, hoặc cả số lời gọi quá chậm. Những lựa chọn này trả lời khác nhau. Chỉ dùng tỷ lệ khi có rất ít traffic có thể làm một lỗi đơn lẻ mở breaker; chỉ dùng số lượng tuyệt đối có thể bỏ qua một dependency lỗi nặng khi lưu lượng thấp. Vì vậy, thường cần số mẫu tối thiểu, cửa sổ phù hợp và phân loại lỗi theo contract của dependency.

Không có ngưỡng “5 lỗi trong 10 giây” dùng được cho mọi service. Những số như vậy chỉ hữu ích khi gắn với latency mục tiêu, lưu lượng, mức chịu lỗi và cách dependency phục hồi.

## 5. Open giúp request mới không lặp lại cùng một lần chờ

Khi breaker mở, request tiếp theo trong phạm vi đó có thể nhận lỗi nhanh thay vì chiếm worker trong một timeout dài. Dependency có khoảng thở để phục hồi và caller có cơ hội tiếp tục công việc khác. Nếu ứng dụng chỉ phát hiện lỗi sau mỗi 2 giây timeout, 2 giây đó vẫn có thể tiêu tốn connection và worker cho từng request đang đợi; breaker ngăn các request sau lặp lại phần chờ ấy sau khi ngưỡng đã đạt.

Một kết quả “breaker open” không giống timeout vừa xảy ra. Nó nói rằng caller không thử gọi vì trạng thái bảo vệ hiện tại, chứ không đưa thêm bằng chứng rằng request mới đã tới dependency. Nên phân biệt hai loại trong log, metric và response nội bộ. Nếu bộ retry coi “breaker open” là lỗi tạm thời rồi retry liên tục, nó phá chính cơ chế fail-fast. Hãy để deadline và retry budget quyết định xem có thể thử lại sau hay không; xem bài W148 về [timeout và retry](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/).

## 6. Half-open thử phục hồi mà không tạo đợt tải mới

Sau thời gian open, breaker chưa nên cho toàn bộ traffic trở lại cùng lúc. Dependency vừa khởi động lại có thể chưa có đủ connection, cache nóng hay capacity để nhận tải bình thường. Half-open cho một số probe có giới hạn đi qua; nếu các probe đạt điều kiện thành công, breaker đóng lại. Nếu thất bại, breaker mở lại để dependency có thêm thời gian.

Probe phải được giới hạn đồng thời, không chỉ giới hạn tỷ lệ thành công trên giấy. Nếu 300 process của caller cùng hết cooldown ở một thời điểm, mỗi process có thể thử một probe; dependency có thể nhận 300 lời gọi đầu tiên trước khi các breaker khác nhìn thấy kết quả. Có thể phân tán thời điểm thử, giới hạn probe theo instance hoặc dùng cơ chế điều phối phù hợp với phạm vi thật sự cần chia sẻ.

Circuit breaker không tự sửa service. Đóng breaker chỉ cho biết phép đo theo chính sách hiện tại cho phép thử lại; việc phục hồi có thể cần restart, giảm tải, khôi phục mạng hoặc can thiệp vận hành.

## 7. Chọn đúng phạm vi của breaker

Một breaker cần đại diện cho đường gọi có cùng hành vi lỗi và cùng chính sách phục hồi. Nếu một client truy cập nhiều shard độc lập nhưng gom mọi lỗi vào một breaker, một shard hỏng có thể chặn cả shard khỏe. Chiều ngược lại, một breaker quá nhỏ hoặc bị tách theo từng request có thể không gom đủ bằng chứng để bảo vệ dependency.

Thường cần suy nghĩ theo dependency, operation, vùng, shard hoặc nhóm tenant tùy nơi phát sinh lỗi. Nếu lỗi xảy ra riêng ở một vùng, breaker toàn cầu có thể chặn request tới vùng vẫn hoạt động. Nếu quota một tenant bị cạn, breaker dùng chung cho mọi tenant có thể làm các tenant khác mất quyền truy cập. Nhưng càng chia nhỏ thì càng nhiều state, metric và ngưỡng cần quản lý.

Breaker ở thư viện client thường giữ state trong từng process. Đừng mặc định trạng thái đó được chia sẻ giữa mọi pod. Thay đổi deploy có thể tạo các breaker mới ở trạng thái closed; mỗi instance có thể tự probe. Nếu muốn dùng breaker ở service mesh hay gateway, xác định nơi nào sở hữu chính sách để không có nhiều tầng cùng mở, đóng và retry độc lập.

## 8. Circuit breaker không phải retry, timeout hay health check

Timeout đặt giới hạn cho một lần chờ. Retry gửi thêm một attempt khi điều kiện phù hợp. Circuit breaker ngăn các attempt có khả năng tiếp tục thất bại sau khi đã có một mẫu lỗi đáng kể. Bulkhead giới hạn phần tài nguyên mà các attempt có thể giữ. Một request thường cần nhiều hơn một trong các cơ chế này.

Health check trả lời câu hỏi về một tiêu chí sức khỏe đã định nghĩa. Breaker theo dõi kết quả của đường gọi mà ứng dụng thực sự cần. Một endpoint health có thể trả “healthy” trong khi operation thực tế vẫn timeout vì quota, payload lớn, shard riêng hoặc pool connection cạn. Ngược lại, health endpoint báo lỗi không nhất thiết có nghĩa mọi operation đều thất bại. Có thể probe bằng chính operation đã lỗi, hoặc bằng health endpoint nếu endpoint đó phản ánh đúng dependency cần kiểm tra.

Không mở breaker chỉ để che lỗi nghiệp vụ, và không xem trạng thái closed là cam kết request kế tiếp thành công. Đây là bộ điều khiển xác suất dựa trên kết quả gần đây, không phải hợp đồng phục hồi.

## 9. Bulkhead cô lập tài nguyên trước khi chúng bị dùng hết

Trong tàu, bulkhead chia thân tàu thành khoang để rò rỉ ở một khoang không làm ngập toàn bộ tàu. Trong service, đó là ranh giới tài nguyên: một dependency chậm không được phép giữ toàn bộ pool mà các dependency khác cần. *Building Microservices* minh họa việc tách connection pool cho từng downstream. Nếu pool gọi đối tác quảng cáo đầy, pool của hệ thống khác vẫn còn đường hoạt động.

Sự cố classified ads ở bài [timeout và retry](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/) cho thấy cần tách pool ngay cả khi lời gọi HTTP đã có timeout. Request vẫn có thể chờ vô hạn để lấy worker vì timeout chờ tài nguyên trong pool bị tắt; mọi dependency lại dùng chung một pool. Cách khắc phục trong sách gồm ba phần: đặt timeout đúng cho cả lời gọi lẫn lúc lấy tài nguyên, tách pool theo downstream để tạo bulkhead, và dùng circuit breaker để ngừng gửi thêm request sau khi có đủ bằng chứng dependency đang lỗi. Mỗi lớp chặn một đoạn khác nhau của đường chờ.

Bulkhead giới hạn blast radius bằng cách phân chia capacity sẵn có. Nó không tạo thêm CPU, connection hay memory. Nếu mỗi dependency đều được cấp pool lớn hơn tổng capacity máy, partition chỉ che giấu overcommitment cho tới khi các pool tranh nhau CPU, file descriptor hay quota bên ngoài.

## 10. Chọn resource pool phù hợp với thứ đang bị giữ

Một ứng dụng có thể cô lập dependency bằng connection pool riêng, semaphore hoặc giới hạn số request đang chạy, worker pool riêng, process/container riêng hay một queue riêng cho từng loại công việc. Chọn đúng resource đang bị một request chậm giữ lại.

| Tài nguyên cần cô lập | Bulkhead có thể dùng | Câu hỏi cần kiểm tra |
| --- | --- | --- |
| Kết nối outbound | Pool riêng theo dependency/endpoint | Một pool dùng chung có thể bị rò rỉ kết nối tới đâu? |
| Công việc đồng thời | Semaphore hoặc pool worker giới hạn | Khi hết permit, request chờ hay bị từ chối? |
| Background job | Worker group và queue riêng | Một queue lớn có làm job quan trọng chờ sau job thường không? |
| CPU/memory | Process, container hoặc giới hạn tài nguyên | Phần cứng hay kernel nào vẫn được chia sẻ? |
| Tenant/nhóm ưu tiên | Pool hoặc quota theo phân vùng | Chia quá nhỏ có làm phí capacity và tăng vận hành không? |

Một connection pool riêng không cô lập CPU. Một container riêng nhưng cùng database quota cũng không cô lập database. Vẽ ranh giới từ resource bị chiếm đến nơi nó được chia sẻ tiếp theo; đừng dừng ở nhãn “có container”.

## 11. Queue cũng phải có giới hạn

Một pool giới hạn số việc đang chạy nhưng đẩy mọi request thừa vào queue vô hạn thì chưa bảo vệ được hệ thống. Queue vẫn tiêu thụ memory, kéo dài latency và giữ lại request có thể đã hết deadline. Khi worker hồi phục, queue có thể tạo một đợt tải dồn dập.

Hãy quyết định rõ capacity đang chạy, queue tối đa, thời gian chờ permit và hành vi khi hết chỗ. Có thể từ chối sớm, shed load theo ưu tiên, hoặc nhận công việc vào queue bền vững để xử lý bất đồng bộ. Trường hợp cuối đổi contract: response phải nói “đã nhận, đang chờ xử lý” kèm identity tra cứu, không giả làm “đã hoàn tất”.

Bulkhead đầy cũng là tín hiệu cần quan sát. Đừng chỉ tăng pool vì thấy request bị từ chối; cần xác định tăng capacity có làm dependency khỏe hơn hay chỉ chuyển điểm nghẽn sang tài nguyên chung khác.

## 12. Chia capacity theo dependency, tenant và độ quan trọng

Một API có thể dành một phần worker cho luồng checkout và một phần riêng cho dịch vụ ước tính giao hàng. Khi đối tác giao hàng chậm, các request xem sản phẩm có thể mất ETA, nhưng payment status hoặc đặt hàng không bị chiếm cùng toàn bộ worker của partner. Một số hệ thống còn chia resource theo tenant hoặc nhóm ưu tiên để một khách hàng tạo tải lớn không lấy hết capacity của khách khác.

Mỗi partition có chi phí. Nếu chia từng khách thành pool riêng, phần chưa dùng ở khách này không nhất thiết phục vụ được khách kia; số lượng state, alarm và cấu hình tăng. Ranh giới nên theo yêu cầu nghiệp vụ và kỹ thuật: nhóm nào cần được bảo vệ khỏi nhóm nào, và mức cô lập của công nghệ đang dùng thực sự đến đâu.

Nhiều partition vẫn có thể chia cùng một CPU, network interface, database hay vùng lỗi. Bulkhead chỉ chứa được sự cố nằm trong ranh giới tài nguyên mà nó tách thật sự.

## 13. Dùng breaker và bulkhead cùng lúc

Hai cơ chế bảo vệ những thời điểm khác nhau. Bulkhead giới hạn số lời gọi tới partner đang chạy ngay từ đầu; breaker cần quan sát kết quả để quyết định rằng các lời gọi tiếp theo nên dừng. Trong lúc đang chờ đủ mẫu để mở breaker, bulkhead có thể giữ số lời gọi đang chạy dưới mức được phép. Sau khi breaker mở, request mới fail-fast thay vì chiếm thêm slot chờ timeout.

Với ví dụ xuyên suốt, giả sử service có 32 permit cho request điều phối. Nó dành tối đa 8 permit riêng cho partner ETA và 24 permit còn lại cho các luồng khác. Pool ETA không có queue chờ: khi đủ 8 lời gọi đang chạy, lời gọi ETA mới bị từ chối ngay. Circuit breaker mở nếu trong cửa sổ 10 giây có ít nhất 5 kết quả và 4 kết quả là timeout hoặc lỗi server được phân loại. Khi đã mở, nó giữ trạng thái 15 giây, rồi half-open chỉ cho một probe đồng thời; cần hai probe thành công liên tiếp để đóng.

Các con số trên là giả định cho phép trace, không phải cấu hình khuyến nghị. Bulkhead bảo vệ 24 permit dùng chung khỏi việc mọi request cùng chờ partner. Breaker giảm những lần thử lặp sau khi đã có bằng chứng lỗi. Nếu chỉ có breaker, một đợt request đầu vẫn có thể bị giữ tới timeout để tạo mẫu; nếu chỉ có bulkhead, các request mới bị từ chối khi hết slot nhưng hệ thống vẫn có thể tiếp tục gửi tới partner khi một slot được giải phóng.

## 14. Fallback phải là hành vi nghiệp vụ được phép

Khi breaker mở hoặc dependency timeout, ứng dụng có thể trả lỗi rõ ràng, bỏ một phần không thiết yếu, dùng dữ liệu thay thế có giới hạn, hoặc nhận công việc để xử lý sau. Không phải mọi operation đều có phương án thay thế an toàn. Một default như `available: true`, phí giao hàng bằng 0 hoặc thanh toán thành công có thể đúng schema nhưng bịa ra một sự kiện nghiệp vụ.

Sách minh họa bằng trang mua đĩa nhạc gồm mô tả album, giá và lượng hàng, cùng giỏ hàng. Nếu service giỏ hàng hỏng, trang vẫn có thể cho khách xem danh sách; phần giỏ có thể ẩn đi hoặc hiện lời báo sẽ sớm hoạt động lại. Tùy nghiệp vụ, sản phẩm cũng có thể đóng toàn website, chỉ cho duyệt danh mục hoặc đưa số điện thoại để khách đặt hàng. Kỹ thuật có thể mô tả các lựa chọn và chi phí, nhưng không thể tự quyết thay product team xem chức năng nào được bỏ và khách hàng nào cần phục vụ trước.

Hãy đặt câu hỏi về **ý nghĩa** của kết quả, không chỉ kiểu dữ liệu:

- Kết quả này là dữ liệu tham khảo hay một cam kết với khách hàng?
- Nó lấy từ nguồn nào và được tạo lúc nào?
- Nó có thể cũ tối đa bao lâu?
- Khi thay bằng kết quả thiếu chắc chắn hơn, UI/API có báo rõ điều đó không?
- Bước nghiệp vụ nào phải hỏi lại nguồn authoritative trước khi ghi nhận cam kết?

Fallback có thể là `unavailable` hoặc không có trường ETA; một giá trị không có đôi khi trung thực và hữu ích hơn con số mặc định.

## 15. Dữ liệu hợp lệ về cấu trúc vẫn có thể sai kỳ vọng

Giả sử cache có ETA “ngày mai, 10:00–12:00”. JSON hợp lệ, postcode khớp và con số có vẻ hợp lý. Nhưng dữ liệu đã cũ 45 phút, trong khi partner vừa đổi lịch giao sang tuần sau. Nếu màn hình ghi “đã xác nhận giao ngày mai”, response hợp lệ theo schema nhưng sai lời hứa của cửa hàng.

Trong trace ở trên, giả sử policy cho phép dùng ETA cache tối đa 10 phút và cache hiện 4 phút tuổi. Trang sản phẩm có thể hiện “ước tính ngày mai, cập nhật 4 phút trước”; đây là tín hiệu tham khảo, không phải xác nhận. Khi khách đi đến bước đặt hàng, service cần lấy thông tin authoritative hoặc nói rõ rằng ngày giao chưa thể xác nhận. Nếu sản phẩm không cho đặt khi chưa có ETA, fallback phải trả trạng thái unavailable thay vì lách luật nghiệp vụ.

Chỉ đổi một điều kiện: ETA cache cũ 45 phút thay vì 4 phút. Các trạng thái breaker, pool, partner và request khác giữ nguyên. Vì 45 phút vượt ngưỡng stale tối đa 10 phút, hệ thống bỏ giá trị cache, trả “chưa có ước tính giao hàng”, và không xác nhận ngày mai. Cùng một JSON không còn là fallback hợp lệ chỉ vì nó parse được; freshness là một phần ý nghĩa của trường dữ liệu.

## 16. Fallback có thể làm hỏng dependency khác

Một fallback thường gọi nguồn thứ hai. Nếu Redis cache không truy cập được và mọi request đồng loạt fallback về database, database có thể nhận một đợt tải lớn. Cache trở lại sau đó cũng có thể phải nạp lại dữ liệu, tạo thêm load. Vì vậy, đường fallback cần giới hạn concurrency và rate, tránh xếp queue vô hạn, và nếu nó có dependency từ xa thì cần timeout, bulkhead hoặc breaker phù hợp.

Chuỗi fallback cũng cần dừng ở một điểm có ý nghĩa. Nếu partner chính lỗi, gọi một proxy khác nhưng proxy đó lại gọi cùng partner qua một host khác thì ta chỉ đổi tên đường lỗi. Nếu cache lỗi, database quá tải, giá trị cũ cũng quá hạn thì ứng dụng cần trả trạng thái từ chối hoặc thiếu dữ liệu, không mở thêm một tầng default khó kiểm chứng.

Fallback không phải cách làm dependency “available” theo nghĩa dữ liệu gốc đã sẵn sàng. Nó thay đổi mức đầy đủ hoặc độ mới của kết quả. Hãy đo nguồn, độ tuổi và loại fallback để biết service đang phục vụ khách bằng dữ liệu nào.

## 17. Theo dõi và diễn tập từng ranh giới bảo vệ

Với breaker, theo dõi số lần chuyển closed/open/half-open, nguyên nhân, sample size, probe được phép và probe thất bại, call bị short-circuit, và latency của dependency. Với bulkhead, theo dõi active permits, thời gian chờ, queue depth, rejection và mức dùng tài nguyên theo từng partition. Với fallback, theo dõi số response degraded, loại nguồn, tuổi dữ liệu và tỷ lệ request không thể tiếp tục.

Phân biệt request bị breaker từ chối với lỗi thật từ dependency; nếu gộp chúng, biểu đồ có thể cho thấy “partner hỏng” ngay cả khi hệ thống đã ngừng gọi partner. Cũng đừng coi tỷ lệ response 200 của ứng dụng là sức khỏe đầy đủ nếu hàng nghìn response đang dùng fallback cũ.

Diễn tập lần lượt: partner chỉ chậm, partner trả 5xx, một shard lỗi còn shard khác khỏe, pool chạm giới hạn, breaker mở rồi half-open, cache fallback quá cũ, và chính database fallback bị quá tải. Xác nhận request quan trọng còn capacity, queue bị giới hạn, trạng thái được chuyển đúng và khách không nhận một cam kết giả. Chaos test phải đo đúng blast radius, không chỉ chứng minh breaker đổi màu trên dashboard.

## 18. Tự kiểm tra

**1. Partner ETA timeout. Breaker mở có đồng nghĩa với việc checkout đã có ETA hợp lệ để trả không?**  
Không. Breaker chỉ quyết định chặn lời gọi tiếp theo trong phạm vi nó bảo vệ. Lớp nghiệp vụ vẫn phải chọn lỗi, dữ liệu thay thế còn đủ mới hoặc trạng thái unavailable.

**2. Vì sao bulkhead vẫn hữu ích trước khi breaker mở?**  
Breaker cần đủ kết quả lỗi để đạt ngưỡng; các lời gọi tạo ra bằng chứng đó có thể còn đang giữ worker và connection. Bulkhead giới hạn số lời gọi đồng thời trong lúc hệ thống đang quan sát lỗi.

**3. Half-open cho 50 probe đồng thời có an toàn không?**  
Không mặc nhiên. Nếu dependency chỉ vừa phục hồi, 50 probe có thể tạo đợt tải mới. Giới hạn probe đồng thời và số thành công cần thiết theo năng lực phục hồi đã đo.

**4. Một response `404` hoặc “hết hàng” có nên luôn làm breaker tăng failure count không?**  
Không. Chỉ tính những kết quả nói lên tình trạng dependency theo contract. Lỗi đầu vào và kết quả nghiệp vụ hợp lệ không mặc nhiên là hỏng hệ thống.

**5. Một cache trả JSON ETA đúng schema nhưng 45 phút tuổi, trong khi policy cho phép tối đa 10 phút. Có thể dùng không?**  
Không. Shape không chứng minh freshness. Trả unavailable hoặc một trạng thái thiếu ETA trung thực, rồi xác nhận lại từ nguồn có thẩm quyền khi nghiệp vụ cần.

**6. Redis lỗi và mọi request đọc fallback thẳng về database. Rủi ro nào xuất hiện?**  
Lưu lượng dồn có thể làm database quá tải; khi đó cache chỉ đổi thành một sự cố lớn hơn. Giới hạn đường fallback và trả lỗi/degraded có kiểm soát nếu nguồn chính cũng không còn capacity.

**7. Số liệu 200 tăng sau khi thêm fallback. Có thể kết luận dependency khỏe hơn không?**  
Không. Ứng dụng có thể đang trả response fallback trong khi dependency vẫn lỗi. Cần tách thành công từ nguồn chính, success probe, short-circuit, fallback source và freshness.

## Đọc tiếp

- [Timeout, retry, jitter và hedging](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/) — chia sẻ một deadline và giới hạn tải của các lần thử.
- [Bản sao service, định tuyến và session](/vi/notes/system-design/replicated-services-load-balancing-and-sessions/) — xem availability và tài nguyên còn lại khi một instance lỗi.
- [Thiết kế cache, invalidation và stampede](/vi/notes/system-design/cache-design-invalidation-and-stampedes/) — hiểu cache, dữ liệu stale và tải dồn lên nguồn dữ liệu.
- [Microsoft Azure Architecture Center, “Circuit Breaker pattern”](https://learn.microsoft.com/en-us/azure/architecture/patterns/circuit-breaker) — state machine, phục hồi, phân loại lỗi, shard, fallback và quan sát.
- [Microsoft Azure Architecture Center, “Bulkhead pattern”](https://learn.microsoft.com/en-us/azure/architecture/patterns/bulkhead) — partition pool, consumer, process, queue và đánh đổi capacity.
- [Microsoft Azure Architecture Center, “Caching Guidance”](https://learn.microsoft.com/en-us/azure/architecture/best-practices/caching) — cache có thể stale và fallback về nguồn dữ liệu có thể làm nguồn đó quá tải.
- [AWS Prescriptive Guidance, “Circuit breaker pattern”](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/circuit-breaker.html) — lý do fail-fast khi dependency thường xuyên timeout hoặc lỗi.
- [AWS Well-Architected Framework, “Graceful degradation”](https://docs.aws.amazon.com/wellarchitected/2022-03-31/framework/rel_mitigate_interaction_failure_graceful_degradation.html) — thay dependency lỗi bằng response ít đầy đủ hơn cần đúng với workload.
- [Netflix/Hystrix repository](https://github.com/Netflix/Hystrix) — xác nhận Hystrix, được sách nêu làm ví dụ JVM, hiện ở maintenance mode; đây không phải khuyến nghị thư viện Go.
- *Building Microservices*, Chapter 11, “Microservices at Scale,” physical PDF pp.225–264; W149 tập trung vào degradation pp.227–228, circuit breakers pp.232–233 và bulkheads/isolation pp.234–235. Các nội dung scaling, load balancing, security và idempotency vẫn có route chuyên biệt.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chương 3, mục 3.2.3, PDF pp.107–109: proxy circuit breaker, hậu quả khi lời gọi đồng bộ chờ vô hạn, giới hạn request đang bay, ngưỡng lỗi, thử gọi lại sau thời gian chờ và chọn trả lỗi hay dữ liệu cache theo mức độ quan trọng của kết quả. Ví dụ API Composition cho thấy caller phải đánh giá từng phần dữ liệu khi một dependency lỗi.

Phạm vi bài này là bảo vệ caller và chọn hành vi thay thế có contract rõ ràng. Circuit breaker không sửa dependency, bulkhead không tạo thêm capacity, và fallback đúng schema vẫn có thể sai nghiệp vụ nếu nguồn, độ mới hoặc mức cam kết không còn đúng.

---
title: "Rate limit, admission và backpressure: giữ hệ thống ổn định khi quá tải"
category: "System Design"
tags: ["system-design", "rate-limiting", "admission-control", "backpressure", "load-shedding", "fairness"]
description: "Theo một đợt request vượt capacity để hiểu rate limit, giới hạn concurrency, hàng đợi hữu hạn, từ chối sớm và cách báo tín hiệu quá tải cho caller."
updated: 2026-11-28
translationKey: "system-design/rate-limits-admission-and-backpressure"
draft: false
---

Một API tìm kiếm thường xử lý ổn định 100 request mỗi giây. Khi một khách hàng đồng bộ dữ liệu, 90 request có thể đến gần như cùng lúc. Nếu hệ thống nhận cả 90 rồi để chúng chờ, nhiều request sẽ giữ memory, connection và thời gian của worker trước khi timeout. Nếu từ chối quá sớm, khách hàng hợp lệ lại không dùng được dịch vụ. Bài toán không phải chọn một con số giới hạn cho đẹp; ta phải quyết định công việc nào được nhận, được chờ bao lâu, ai được chia capacity và caller cần làm gì khi bị từ chối.

## 1. Quá tải bắt đầu khi công việc đến nhanh hơn khả năng xử lý

Một dịch vụ có capacity hữu hạn. Giả sử backend tìm kiếm có 20 slot xử lý đồng thời và mỗi request, trong mô hình đơn giản của bài này, cần 200 ms để hoàn tất. Nếu các request có chi phí gần nhau và các slot luôn có việc, hệ thống xử lý được khoảng 100 request mỗi giây: 20 slot chia cho 0,2 giây mỗi request.

Con số đó là mô hình minh họa, không phải benchmark. Trong hệ thống thật, thời gian xử lý thay đổi theo truy vấn, cache miss, tải database, kích thước response và vùng triển khai. Capacity cần được ước lượng từ phép đo của đường tài nguyên đang bão hòa: CPU, connection pool, database, bộ nhớ hoặc một dịch vụ phía sau.

Để xác định bottleneck nằm ở CPU, memory, disk I/O hay network I/O, hãy bắt đầu từ phép đo và profiling thay vì tăng quota theo cảm giác. Bài [capacity, latency và queue](/vi/notes/system-design/capacity-latency-and-queueing/) mô tả cách nối arrival rate, throughput và thời gian xử lý; bài [observability](/vi/notes/system-design/observability-slos-and-incident-reasoning/) đi từ symptom tới operation hoặc code path đang chậm.

Khi request mới đến nhanh hơn tốc độ xử lý, phần việc đang chạy tăng trước; sau đó công việc chờ tăng. Request giữ tài nguyên lâu hơn, latency kéo dài và các timeout hoặc retry có thể tạo thêm tải. Giới hạn tải có nhiệm vụ ngắt vòng xoáy này trước khi toàn dịch vụ mất khả năng phục vụ.

## 2. Các giới hạn bảo vệ những thứ khác nhau

Những cơ chế thường được gọi chung là “throttle” tác động lên các điểm khác nhau của đường request:

| Cơ chế | Câu hỏi mà nó trả lời | Ví dụ giới hạn |
| --- | --- | --- |
| Rate limit | Một principal được gọi bao nhiêu lần trong một khoảng thời gian? | 60 request/phút cho mỗi API key |
| Admission control | Có đủ tài nguyên để bắt đầu công việc này ngay lúc này không? | Tối đa 20 request tìm kiếm đang chạy |
| Queue bound | Có chỗ hữu hạn để giữ công việc chưa bắt đầu không? | Tối đa 20 request đang chờ, không nhận thêm khi đầy |
| Backpressure | Làm sao báo cho phía gửi giảm, dừng hoặc đổi nhịp? | Từ chối có thông tin; stream báo không nhận thêm |
| Load shedding | Khi cần bảo vệ dịch vụ, công việc nào được bỏ hoặc giảm trước? | Bỏ gợi ý không thiết yếu trước truy vấn chính |

Rate limit có thể bảo vệ quota, chi phí hoặc fairness theo người dùng. Admission control bảo vệ một tài nguyên đang chạy như worker hoặc connection. Queue hấp thụ một phần burst nhưng đổi nó thành thời gian chờ và memory. Backpressure truyền tín hiệu ngược về caller; load shedding là quyết định bỏ bớt công việc để capacity còn lại phục vụ phần quan trọng hơn. Một request có thể qua nhiều giới hạn này trong cùng một lần gọi.

## 3. Request mỗi giây không cho biết có bao nhiêu việc đang giữ tài nguyên

Hai API có cùng 30 request mỗi giây vẫn có thể tạo tải rất khác. Nếu mỗi request hoàn tất trong 100 ms, trung bình khoảng ba request đang chạy. Nếu mỗi request mất hai giây, khoảng 60 request cùng đang chạy. Đây là quan hệ Little’s Law trong trạng thái ổn định: số công việc trung bình trong hệ thống bằng tốc độ đến nhân với thời gian trung bình ở trong hệ thống.

Vì vậy, giới hạn request mỗi giây không thay thế giới hạn concurrency. Một API có thể chưa vượt quota RPS nhưng đã giữ quá nhiều connection do dependency chậm. Ngược lại, một request nhẹ có thể hoàn tất rất nhanh và tạo RPS cao mà không bão hòa CPU hay database.

Đếm request cũng giả định mọi request có chi phí gần bằng nhau. Nếu truy vấn tìm kiếm toàn bảng tốn nhiều hơn đọc trạng thái đơn hàng, có thể tính quota theo đơn vị công việc hoặc đặt ngưỡng riêng theo route. Giới hạn phải bảo vệ bottleneck thật; nếu chọn sai đại lượng, dashboard vẫn hiện “dưới rate limit” trong khi tài nguyên cần bảo vệ đã đầy.

## 4. Policy phải nói rõ giới hạn áp dụng cho ai và cho việc gì

Một rate limit có thể áp dụng toàn dịch vụ, theo endpoint, người dùng, ứng dụng, tenant hoặc địa chỉ IP. Mỗi phạm vi giải quyết một rủi ro khác nhau. Giới hạn toàn cục giúp bảo vệ tổng capacity nhưng có thể khiến một tenant lớn chiếm hết phần dùng chung. Giới hạn theo endpoint bảo vệ operation đắt tiền mà không cần hạ quota cho endpoint rẻ. Giới hạn theo principal giúp cô lập khách hàng, nhưng cần biết danh tính request một cách đáng tin cậy.

Địa chỉ IP có thể là lựa chọn cho request chưa xác thực, nhưng nhiều người dùng có thể đi qua cùng NAT hoặc proxy. Khi đó một giới hạn theo IP vô tình gom họ thành một principal. Ngược lại, nếu danh tính có thể thay đổi dễ dàng, người gửi có thể né quota bằng cách chia traffic ra nhiều key.

Cách chọn principal thường đi theo cơ chế xác thực: API xác thực người dùng có thể giới hạn theo user; API xác thực ứng dụng có thể giới hạn theo application; request chưa xác thực thường phải dựa vào IP. Đây là một quy tắc thiết kế, không phải bảo đảm về danh tính: NAT có thể gom nhiều người dùng vào một IP, còn key ứng dụng bị chia sẻ hoặc thay đổi dễ dàng có thể làm quota mất ý nghĩa.

Policy cũng cần trả lời burst có được phép không, ngoại lệ quota dựa trên lý do gì, operation nào được coi là thiết yếu và giới hạn áp dụng ở instance hay toàn cụm. “Fair” không luôn có nghĩa mọi tenant được số request bằng nhau: một khách hàng có thể có hợp đồng hoặc mức ưu tiên khác, và hai route có thể tiêu thụ tài nguyên rất khác nhau. Hãy công bố giới hạn theo cách caller có thể thiết kế quanh nó; thay đổi quota bất ngờ có thể làm ứng dụng đang chạy bị lỗi.

*Designing Web APIs* nêu hai mục đích thường gặp: giữ hạ tầng sẵn sàng khi lượng gọi tăng mạnh, và bảo vệ sản phẩm trước lạm dụng như tạo hàng loạt tài khoản hay nội dung rác. Hai mục đích có thể cần policy khác nhau. Vì vậy giới hạn nên dễ giải thích, nhưng cũng phải để các use case hợp lệ chạy được; quota rõ ràng mà đặt quá thấp vẫn làm hỏng tích hợp đúng. Sách đưa GitHub với ví dụ tối đa 5.000 request mỗi giờ; đó là con số theo thời điểm xuất bản, không phải quota hiện hành. Sách cũng đối chiếu Twitter giới hạn theo endpoint với GitHub/Facebook dùng một giới hạn toàn API; “toàn API” ở đây nghĩa là quota dùng chung giữa các endpoint, không tự nói counter nằm riêng trên từng replica hay được đồng bộ cả cụm. Đây là ví dụ lịch sử về độ hạt của policy, không phải mô tả dịch vụ hiện nay.

Trước khi cấp ngoại lệ quota, hãy kiểm tra ba điều: use case có hợp lệ và mang lại giá trị cho khách hàng không; có thể đạt cùng kết quả bằng API sẵn có hoặc cách ít tốn tài nguyên hơn không; và hạ tầng hiện tại có chịu được mức yêu cầu không. Hộp lời khuyên ở p.118 nhấn mạnh thêm rằng API bên ngoài cần được bảo vệ về availability, reliability và security; sách dùng hạ tầng thanh toán Stripe như một ví dụ có hậu quả lớn với hoạt động kinh doanh của khách hàng. Phần tiếp theo kể thêm việc phân biệt request thiết yếu với request ít quan trọng để giữ API thanh toán sẵn sàng. Một giới hạn quota không nên vô tình làm mất capacity dành cho thao tác cốt lõi.

Sách cũng kể trường hợp Uber ở thời điểm xuất bản: mọi developer đều có giới hạn; gọi API trên tài khoản thật cần quyền bổ sung; yêu cầu tăng quota phải giải thích lý do. Khi thấy traffic tăng bất thường, đội ngũ tìm hiểu nguyên nhân trước khi quyết định chặn. Phần này còn mô tả cách điều khoản sử dụng nói rõ cách xử lý vi phạm: cảnh báo, yêu cầu khắc phục và, trong trường hợp lạm dụng, thu hồi quyền truy cập. Đây là ví dụ lịch sử về quy trình quản lý quyền dùng API; khi triển khai thật, quota và biện pháp xử lý phải khớp chính sách đã công bố và điều khoản hiện hành.

*Designing Distributed Systems* bổ sung một ví dụ đặt giới hạn ở reverse proxy: policy có thể xét địa chỉ IP, path và trạng thái đã đăng nhập; sách gợi ý quota thấp hơn cho request ẩn danh và cao hơn cho người dùng đã xác thực để giảm lạm dụng và tác động của một bài load test cấu hình sai. Đây là các chiều policy, không phải ngưỡng dùng chung cho mọi API. Đăng nhập giúp truy vết và buộc caller có một identity, nhưng không phải hàng rào mạnh nếu attacker có thể tạo nhiều tài khoản, và cũng không hấp thụ volumetric attack. IP phía proxy có thể đại diện cho nhiều người sau NAT; trạng thái đăng nhập chỉ hữu ích nếu proxy nhận được từ luồng xác thực đáng tin. Nên áp dụng identity sau ranh giới proxy đã xác minh, và giữ riêng lớp bảo vệ volumetric traffic ở network edge.

## 5. Token bucket giới hạn tốc độ trung bình nhưng vẫn cho burst có hạn

Limiter nằm trên đường đi của request nên mỗi lần kiểm tra cần đủ nhẹ để không làm API chậm đáng kể. *Designing Web APIs* nêu Redis và Memcached làm ví dụ về kho in-memory có thể chia sẻ state giữa các máy chủ. Đây là ví dụ ở thời điểm xuất bản, không phải yêu cầu phải dùng đúng hai sản phẩm đó. Khi chọn kho state, hãy tính cả độ trễ của lần đọc/ghi và cách limiter tiếp tục hoạt động nếu kho không truy cập được.

Hãy hình dung một xô có sức chứa tối đa 60 token. Token được thêm lại với tốc độ 30 token mỗi giây. Mỗi request tiêu thụ một token. Nếu xô đã đầy thì token mới bị bỏ; nếu request đến khi xô không còn token, limiter từ chối request đó.

Nếu xô bắt đầu đầy, nó có thể nhận 60 request đến cùng lúc. Sau đó, capacity được hồi phục dần theo tốc độ 30 request mỗi giây. Trong một khoảng dài Δ giây, giới hạn lý tưởng là tối đa 60 + 30 × Δ request, với giả định xô ban đầu đầy và mỗi request có chi phí một token. Burst capacity và refill rate là hai tham số khác nhau: giảm refill rate chưa chắc loại bỏ burst nếu xô vẫn lớn.

Token bucket phù hợp khi dịch vụ chịu được một đợt ngắn cao hơn mức xử lý liên tục, chẳng hạn một đợt đồng bộ nhỏ. Nếu backend không chịu được burst thì bucket phải nhỏ hoặc policy cần một cơ chế khác. Một bucket theo người dùng cũng không tự giới hạn tổng tải toàn cụm; hàng nghìn người dùng cùng ở trong quota vẫn có thể tạo một đợt tải lớn.

Để lưu một bucket theo user, key-value store có thể giữ số token còn lại cùng thời điểm cập nhật gần nhất. Ví dụ trong sách đặt giới hạn thường là 20 request mỗi phút và burst capacity là 50. Khi request mới đến, limiter tính lượng token được refill từ thời gian đã trôi qua, không cho số token vượt sức chứa, rồi kiểm tra và trừ chi phí của request. Nếu không đủ token thì từ chối; nếu đủ thì lưu số dư và timestamp mới. Hình thực hành ở p.121 dùng một ví dụ nhỏ hơn: 4 request mỗi phút với sức chứa 8, để người đọc tự theo dõi refill và burst.

Trong hệ thống nhiều request đồng thời, bước đọc state, refill, kiểm tra, trừ token và ghi lại phải là một chuyển đổi nguyên tử cho cùng key. Nếu hai request cùng đọc một số dư rồi mỗi request tự ghi kết quả, cả hai có thể được cho qua dù bucket chỉ đủ cho một. Đây là hệ quả triển khai của thuật toán; ví dụ key-value trong sách không tự bảo đảm tính nguyên tử.

## 6. Fixed window đơn giản; sliding window làm mượt ranh giới

Fixed-window counter đếm request trong từng cửa sổ cố định. Với giới hạn 100 request mỗi phút, counter lúc 12:00 được đặt lại lúc 12:01. Cách này dễ triển khai và dễ giải thích, nhưng có một góc ranh giới: một client có thể gửi 100 request lúc 12:00:59,9 và thêm 100 request lúc 12:01:00,1. Gần 200 request đi qua trong khoảng 0,2 giây dù policy ghi “100 mỗi phút”. Trong cách cài đặt ở sách, counter có thể được định danh bằng user và phút hiện tại; bộ đếm hết hạn khi cửa sổ kết thúc. Mỗi request làm counter tăng, và request vượt giới hạn bị từ chối. Nhiều request đồng thời vẫn cần thao tác tăng/kiểm tra an toàn để không cấp vượt quota.

Sliding-window counter theo dõi các bucket nhỏ trong một khoảng trượt. Ví dụ trong sách chia một phút thành 60 bucket một giây, cộng các bucket còn nằm trong phút gần nhất rồi mới quyết định. Một biến thể dễ cài đặt hơn có thể cộng các bucket của 59 giây trước đó; đổi lại, kết quả có thể nới lỏng giới hạn quanh ranh giới. Cách này giảm burst do fixed window, nhưng cần lưu và cập nhật nhiều counter hơn. Bucket càng mịn thì phép đo càng sát theo thời gian, nhưng state và thao tác cập nhật cũng tăng.

Không có thuật toán nào tự quyết định policy đúng. Token bucket cho phép burst đã định; fixed window chấp nhận burst sát ranh giới; sliding window đổi thêm state để giới hạn theo khoảng thời gian trượt. Chọn thuật toán theo khả năng của tài nguyên đích và trải nghiệm mà client cần, rồi thử policy ở chế độ chỉ ghi nhận trước khi bắt đầu từ chối request thật.

## 7. Giới hạn toàn cụm cần tính đến nhiều replica

Giả sử một API có ba replica và policy toàn cụm là 60 request mỗi giây. Nếu mỗi replica tự giữ một limiter ở mức 60, client được định tuyến luân phiên có thể đi qua gần 180 request mỗi giây. Mỗi limiter vẫn “đúng” với state riêng của nó; điều sai là ta đã hiểu giới hạn cục bộ thành cam kết toàn cụm.

Có vài cách xử lý. Mỗi replica có thể nhận một phần quota, như 20 request mỗi giây, nhưng tải không cân bằng sẽ làm một replica từ chối trong khi replica khác còn quota. Một kho counter dùng chung thấy nhiều request hơn nhưng mỗi quyết định cần truy cập thêm một dependency và tạo một điểm tranh chấp. Một limiter phân tán có thể cho phép sai lệch có giới hạn để giảm round trip. Lựa chọn phụ thuộc mức overshoot chấp nhận được, chi phí quyết định và cách phân phối request.

Đừng coi “distributed counter” là một từ đồng nghĩa với “giới hạn chính xác”. AWS API Gateway mô tả throttle bằng token bucket và nói rõ các mức cấu hình là mục tiêu best-effort, không phải trần cứng tuyệt đối. Nếu quota là cam kết billing hoặc an toàn, hãy chọn cơ chế có bảo đảm phù hợp và kiểm tra hành vi khi counter store hoặc mạng tới nó bị lỗi.

## 8. Admission control giới hạn công việc đang chạy ở bottleneck

Admission control quyết định có bắt đầu thêm một công việc không. Với API tìm kiếm, semaphore hoặc pool worker có thể giới hạn số truy vấn đồng thời. Khi hết slot, service có thể từ chối ngay, chờ một khoảng đã định hoặc xếp vào queue hữu hạn. Tất cả các lựa chọn đều cần một giới hạn; nếu chờ không hạn định, ta đã tạo một queue ẩn trong memory, connection pool hoặc goroutine.

Đặt enforcement gần tài nguyên cần bảo vệ. Gateway có thể giới hạn lưu lượng vào dịch vụ, nhưng database, dependency ở giữa call chain hoặc một operation fan-out vẫn có thể là bottleneck riêng. Giới hạn tại gateway không tự biết một truy vấn cụ thể cần bao nhiêu connection. Các thành phần bên trong cũng phải giữ quyền tự bảo vệ và báo overload ra ngoài.

Admission signal có thể dựa trên số việc đang chạy, queue depth, memory, CPU, độ trễ tail so với SLO hoặc quota của dependency. Nếu đợi tới lúc mọi connection đã mắc kẹt rồi mới từ chối, caller nhận tín hiệu muộn và latency đã tăng. Giới hạn cần được đặt ở dưới điểm sụp đổ đo được, với headroom cho dao động và thời gian autoscale.

## 9. Queue hữu hạn đổi từ chối thành chờ, nhưng không xóa chi phí

Queue hấp thụ burst ngắn khi request đến nhanh hơn worker xử lý. Nếu tốc độ đến trung bình là λ và tốc độ hoàn tất là μ, khi λ lớn hơn μ, backlog tăng xấp xỉ λ − μ mỗi giây cho tới khi queue đầy. Queue chỉ trì hoãn quyết định đối với một burst hữu hạn; nó không làm ổn định tải kéo dài khi đầu vào luôn cao hơn đầu ra.

Một queue cần giới hạn số phần tử, tổng byte và tuổi của công việc. 20 request đang đợi không phải lúc nào cũng tốn như nhau: mỗi request có thể giữ body, metadata, context, buffer và object graph. Queue sâu hơn còn làm thời gian chờ tăng. Nếu request đã hết deadline trước khi worker bắt đầu, xử lý nó chỉ tốn capacity mà caller không còn chờ kết quả.

Trong mô hình đơn giản, nếu mọi công việc phía trước cần 200 ms và có 20 worker, một queue có thể khiến request cuối phải chờ một lượt xử lý. Nhưng thời gian thực tế có thể lệch vì một số request đắt hơn, retries và các tenant khác cùng dùng pool. Hãy đặt cả giới hạn thời gian chờ và queue depth; khi chạm giới hạn, quyết định rõ sẽ reject, bỏ công việc không còn hữu ích hay chuyển sang một luồng bất đồng bộ.

## 10. Queue đồng bộ và nhận job bất đồng bộ là hai contract khác nhau

Trong một API đồng bộ, caller đợi kết quả ngay trên request hiện tại. Một queue ngắn bên trong service chỉ có ích nếu công việc còn khả năng hoàn tất trong deadline của caller. Đưa request vào hàng đợi không có nghĩa hệ thống đã xử lý xong nó; đó chỉ là một lời hứa sẽ xử lý sau.

Nếu công việc có thể chạy sau khi kết nối HTTP kết thúc, thiết kế nó như một job bất đồng bộ. API có thể trả 202 Accepted cùng một identity hoặc đường dẫn để theo dõi trạng thái, nhưng “accepted” không có nghĩa “completed”. Contract cần nói job được lưu ở đâu, giữ bao lâu, người gọi lấy trạng thái thế nào, duplicate được xử lý ra sao và khi nào có kết quả. Queue bền vững cũng có quota, giới hạn retention và xử lý lỗi riêng.

Không chuyển một request đồng bộ sang queue bền vững chỉ để giấu latency mà không thay đổi API. Caller vẫn nghĩ họ đang nhận kết quả ngay, trong khi hệ thống trả một response chưa hoàn tất. Queue-based load leveling phù hợp hơn khi nghiệp vụ chấp nhận tách thời điểm nhận việc khỏi thời điểm xử lý; nó không phù hợp nếu caller bắt buộc cần phản hồi đồng bộ, độ trễ thấp.

## 11. Theo dấu một burst vượt capacity

Giả sử service có 20 slot chạy đồng thời, mỗi request tìm kiếm mất đúng 200 ms trong mô hình minh họa, queue đồng bộ chứa tối đa 20 request và deadline của caller là 500 ms. 90 request cùng đến khi service đang rảnh. Những giả định này chỉ để tính trace; chúng không đại diện cho hiệu năng thực tế.

| Thời điểm | Đang chạy | Đang chờ | Quyết định |
| --- | ---: | ---: | --- |
| t = 0 | 20 | 20 | 40 request được nhận; 50 request còn lại bị từ chối vì cả 20 slot và 20 chỗ chờ đã đầy |
| t = 0 đến 0,2 giây | 20 request đầu đang xử lý | 20 request trong queue | Không nhận thêm việc vào queue đầy |
| t = 0,2 giây | 20 request tiếp theo bắt đầu | 0 | Lượt đầu hoàn tất, 20 request chờ được chạy |
| t = 0,4 giây | 0 | 0 | Tất cả 40 request được nhận đã hoàn tất trong deadline 500 ms |

Queue không giúp service làm 90 request cùng lúc; nó giữ lại 20 request để xử lý sau lượt đầu. 50 request bị từ chối sớm không giữ worker chờ tới timeout. Với hệ thống thật, thời gian xử lý phải dùng phân phối đo được và deadline còn phải tính mạng cùng các bước downstream; không nên lấy trung bình 200 ms làm cam kết p99.

## 12. Khi một điều kiện đổi, queue có thể trở thành nơi giữ request hết hạn

Chỉ đổi một điều kiện của trace: mỗi request nay mất 400 ms thay vì 200 ms. Giữ nguyên 20 slot, queue tối đa 20 và deadline 500 ms. 20 request đầu đang chạy có thể hoàn tất trong khoảng 400 ms. Nhưng request đang chờ phải đợi gần 400 ms để có slot rồi cần thêm 400 ms xử lý: tổng gần 800 ms, vượt deadline.

Trong trường hợp đó, giữ nguyên queue cap 20 vẫn chỉ giới hạn memory; nó không đảm bảo các request trong queue còn hữu ích. Admission policy cần xét thời gian chờ dự kiến cộng với thời gian xử lý còn lại. Nếu kết quả dự đoán vượt phần deadline còn lại, từ chối sớm hoặc chỉ chuyển sang job bất đồng bộ khi contract cho phép. Các request đã vào queue cũng cần được bỏ hoặc hủy khi caller đã ngừng chờ, nếu thao tác chưa tới bước không thể đảo ngược.

Hủy context không hoàn tác một side effect đã commit. Vì thế request cancellation giúp dừng công việc không còn cần thiết, nhưng không thay cho idempotency hay kiểm tra trạng thái sau một kết quả chưa rõ. [Timeout, retry, jitter và hedging](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/) giải thích thêm ranh giới đó.

## 13. Nhận hết rồi timeout và từ chối sớm trả những loại chi phí khác nhau

Nếu service nhận mọi request, caller có thể thấy lỗi muộn sau khi đã chờ hết deadline. Trong thời gian đó, request dùng memory và permit, giữ kết nối, tạo tranh chấp downstream, rồi có thể bị client gửi lại. Với thao tác có side effect, timeout còn có thể khiến caller không biết công việc đã hoàn tất hay chưa.

Từ chối sớm giảm lượng việc lãng phí và trả tín hiệu khi caller vẫn còn thời gian để chọn hành động khác. Đổi lại, service từ chối một request có thể thành công nếu chờ lâu hơn; caller phải hiểu lý do từ chối, và một ngưỡng quá thấp có thể làm giảm availability giả tạo. Từ chối cũng tiêu tốn CPU và bandwidth để nhận đủ thông tin cần thiết, nên rejection path phải rẻ và diễn ra trước các bước đắt tiền khi có thể.

Không có một câu trả lời duy nhất cho mọi request. Nếu công việc có giá trị sau khi người dùng đóng trang, job queue có thể phù hợp. Nếu người dùng đang chờ một kết quả tương tác, chờ lâu trong queue có thể tệ hơn một phản hồi overload ngay. Câu trả lời thiết kế phụ thuộc deadline, khả năng hủy, ý nghĩa khi thử lại và công việc nào cần giữ capacity trước.

## 14. Fairness và load shedding giữ lại capacity cho công việc cần thiết

Một tenant tạo burst có thể lấp đầy cả worker và queue dùng chung. Giới hạn theo principal, hàng đợi riêng, quota theo endpoint hoặc weighted scheduling có thể ngăn một tenant chiếm toàn bộ capacity. Nếu có luồng critical và luồng có thể trì hoãn, policy có thể dành một phần tài nguyên cho luồng critical hoặc bỏ phần không thiết yếu trước.

Chia hard limit cho từng tenant tạo một đánh đổi: capacity chưa dùng ở tenant A có thể không được tenant B mượn. Cho phép mượn giúp tận dụng tài nguyên hơn nhưng cần bảo đảm tenant khác vẫn có thể vào khi họ cần. Weighted fairness cần một metric rõ: số request, CPU time, byte, chi phí downstream hay mức ưu tiên. “Mỗi tenant một request” không công bằng nếu một request có thể chạy lâu hơn hàng trăm request khác.

Load shedding có thể là từ chối một phần request, tắt gợi ý, giảm độ chi tiết hoặc trì hoãn công việc ít ưu tiên. Nếu response bị giảm nội dung, hãy nói điều đó trong contract và giao diện; đừng trả một kết quả trông như đầy đủ khi thực ra thành phần quan trọng bị bỏ. [Circuit breaker, bulkhead và fallback](/vi/notes/system-design/circuit-breakers-bulkheads-and-fallbacks/) phân biệt thêm cô lập tài nguyên với quyết định fallback nghiệp vụ.

Rate limit cũng có thể là một biện pháp giảm tác động khi incident xảy ra: ưu tiên giữ capacity cho luồng quan trọng và siết mạnh traffic không thiết yếu. Điều này cần policy rõ cho loại công việc nào có thể bị trì hoãn hoặc từ chối; đừng biến “noncritical” thành nhãn mơ hồ khiến một luồng thiết yếu bị loại nhầm.

## 15. Status code cần mô tả đúng lý do từ chối

HTTP 429 Too Many Requests dùng cho request vượt rate limit. RFC 6585 cho phép response giải thích điều kiện và có thể gửi Retry-After để chỉ thời gian chờ; RFC không quy định server phải định danh caller hay đếm request theo cách nào. RFC 9110 mô tả 503 Service Unavailable cho dịch vụ tạm thời không thể xử lý, chẳng hạn do overload, và cho phép gửi Retry-After. Hai status code phản ánh hai nguyên nhân thường gặp; hãy giữ semantics nhất quán với policy API.

Ví dụ, khi một API key vượt 60 request mỗi phút, 429 kèm Retry-After có thể cho client biết quota nào bị chạm và lúc nào nên thử lại. Chương 6 minh họa <code>Retry-After</code> bằng thời gian chờ 36 giây, rồi đưa ra các header tùy biến để client xem giới hạn, số request còn lại và thời điểm reset. Trong ví dụ GitHub của sách, <code>X-RateLimit-Limit</code>, <code>X-RateLimit-Remaining</code> và <code>X-RateLimit-Reset</code> lần lượt báo 60, 59 và thời điểm reset dạng UTC epoch seconds; sách còn nhắc một API riêng để xem giới hạn theo endpoint. Đây là ví dụ của ấn bản, không phải cam kết header hay quota hiện hành của GitHub. Các tên <code>X-RateLimit-*</code> là quy ước riêng của nhà cung cấp, không phải header được RFC 6585 chuẩn hóa.

*Designing Distributed Systems* cũng lấy <code>X-RateLimit-Remaining</code> làm ví dụ header tùy biến để báo số lượt gọi còn lại và nói rõ ấn bản đó chưa có header chuẩn cho mục đích này. Con số còn lại chỉ là tín hiệu về một quota; client vẫn cần biết scope, lúc reset và cách xử lý khi quota thay đổi.

RFC 6585 cho phép response 429 giải thích điều kiện và có thể có <code>Retry-After</code>; RFC 9110 quy định giá trị này là số giây hoặc HTTP date. Kiểm tra lại ngày 2026-11-28, IETF Datatracker liệt kê bản 12 xuất bản ngày 20/11/2026 ở trạng thái Internet-Draft, chưa phải RFC hay Internet Standard. Trạng thái bản nháp có thể đổi; hãy kiểm tra Datatracker trước khi dựa vào chuẩn khi triển khai. Nếu API chọn hỗ trợ các field <code>RateLimit-Policy</code> và <code>RateLimit</code> mà dự thảo đề xuất, tài liệu phải giải thích policy và quota partition server thực sự công bố; số quota còn lại không phải lời hứa request kế tiếp chắc chắn sẽ thành công.

Khi toàn bộ slot tìm kiếm và queue đã đầy dù client vẫn trong quota, 503 mô tả overload phía service rõ hơn. Có thể thêm body hoặc header để nói phạm vi giới hạn, nhưng tránh lộ thông tin nội bộ không cần thiết. RFC 6585 cũng yêu cầu response 429 không được cache.

Rate limit ở tầng ứng dụng cũng không tự hấp thụ một cuộc tấn công volumetric: việc nhận request rồi tạo response 429 vẫn tốn tài nguyên. Bảo vệ ở network edge và policy trong ứng dụng giải quyết các ranh giới khác nhau; một lớp không thay cho lớp kia.

Retry-After có thể là số giây chờ hoặc HTTP date. Đây là hướng dẫn về thời điểm follow-up request, không chứng minh thao tác trước đó chưa chạy và không tự làm cho một POST an toàn để lặp lại. Dùng đúng nghĩa status code giúp caller phân biệt cần chậm lại vì quota của mình hay chờ service phục hồi.

## 16. Backpressure chỉ có tác dụng khi caller thực sự giảm tải

Server có thể phát ra 429, 503, một khoảng Retry-After, tín hiệu tạm dừng trên một stream hoặc một cơ chế admission result. Nhưng nếu gateway che 503 từ downstream rồi tự retry không giới hạn, tải bị khuếch đại và tầng upstream không biết để dừng. Tín hiệu overload cần đi ngược call chain đủ rõ để các caller ngừng tạo công việc không còn khả năng hoàn tất.

Client nên tôn trọng Retry-After, giới hạn số lần retry, thêm jitter để nhiều client không cùng thử lại một lúc, và chỉ tự động lặp thao tác có semantics phù hợp. Bài [timeout và retry](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/) đi sâu vào budget, idempotency và retry storm; ở đây chỉ cần thấy retry là request mới tiêu tốn capacity, không phải một thao tác miễn phí.

Ở phía SDK, *Designing Web APIs* khuyên đọc quota headers, giảm nhịp gửi khi cần, xử lý 429 và chờ theo header đã công bố; SDK nên kèm sample để developer áp dụng đúng. Backoff theo cấp số nhân có thể giảm nhịp request trong outage, nhưng vẫn phải có giới hạn attempt, jitter và quy tắc idempotency. Khi API báo một khoảng chờ cụ thể, client cần dùng tín hiệu đó thay vì tự tạo một nhịp retry đồng loạt.

Trong Go, handler có thể truyền request context xuống các lời gọi tiếp theo để deadline hoặc client cancellation dừng công việc còn có thể dừng. Việc nhận được cancellation không tự đảo ngược một side effect đã commit; caller và service vẫn cần một contract cho kết quả chưa rõ. Backpressure không chỉ là phát ra một status code: chuỗi caller phải biết tín hiệu đó có nghĩa gì và phản ứng nhất quán.

## 17. Đo rồi điều chỉnh policy như một vòng phản hồi

Trước khi bật giới hạn mới, ghi nhận ở chế độ shadow xem request nào sẽ bị từ chối. So sánh kết quả theo tenant, endpoint, loại operation và thời điểm; một policy có thể bảo vệ database nhưng lại chặn use case hợp lệ vì threshold đặt sai. *Designing Web APIs* khuyên kiểm tra tác động trước khi áp dụng, điều chỉnh ngưỡng để các trường hợp thông thường không bị chặn, và tài liệu hóa quota để developer có thể thiết kế ứng dụng phù hợp.

Sách dùng Slack tháng 3/2018 làm ví dụ rollout: trước đó giới hạn cho các API method khá mơ hồ và thường chưa được thực thi, nên một số ứng dụng chỉ phát hiện bị giới hạn sau khi được cài ở khách hàng enterprise. Nhóm phân tích use case, chọn threshold để các cách dùng phổ biến vẫn hoạt động, rồi chạy dark test để xem ứng dụng nào sẽ bị ảnh hưởng. Có trường hợp cần chỉnh policy, có trường hợp implementation của client chưa hiệu quả. Thay vì bật bất ngờ, Slack cho ứng dụng một thời gian ngắn để cập nhật và công bố giới hạn rõ hơn. Đây là bài học lịch sử của sách: test tác động và truyền thông trước khi enforcement có thể tránh một thay đổi gây vỡ tích hợp.

Bắt đầu với threshold thận trọng rồi tăng khi số liệu và nhu cầu chứng minh là phù hợp thường dễ quản lý hơn việc hạ một giới hạn sau khi ứng dụng đã phụ thuộc vào mức cũ. Giảm quota đang được dùng có thể làm hỏng client đang chạy. Vì vậy policy nên có cách thử nghiệm, cảnh báo, lộ trình thay đổi và cơ chế rollback; không chỉ một con số được bật thẳng cho mọi caller.

Chọn thuật toán theo dạng traffic và mức burst mà hệ thống chịu được. Token bucket hợp với policy muốn cho phép một burst giới hạn; fixed window phù hợp nếu hệ thống chấp nhận sai số ở ranh giới; sliding-window counter dùng thêm state để kiểm soát khoảng thời gian trượt. Sách lưu ý hệ thống trả phí có thể cần cho phép burst để ứng dụng phản hồi nhanh, còn hệ thống khác có thể chọn fixed hoặc sliding window. Đây là điểm khởi đầu để đo, không phải quy tắc rằng một loại sản phẩm luôn phải dùng một thuật toán.

Quota cũng cần có đường tra cứu và quy trình xin tăng rõ ràng. Hướng dẫn nên cho biết giới hạn, phạm vi, cách phát hiện đã gần chạm quota và thông tin cần có khi xin tăng. Ví dụ GitHub 5.000 request mỗi giờ trong sách cho thấy một quota dài vẫn có thể cho phép burst ngắn lớn; sách nhắc một cửa sổ nhỏ hơn như 250 request mỗi 10 phút trong ví dụ Twitter ở thời điểm xuất bản. Khi xem xét ngoại lệ, hỏi lý do, use case, mức sử dụng hiện tại, capacity và liệu có API sẵn có nào đáp ứng nhu cầu với chi phí thấp hơn không.

Khi enforcement được bật, theo dõi số request được nhận, bị giới hạn và lý do; concurrency; queue depth, byte và tuổi; thời gian chờ; deadline bị bỏ; latency p95/p99; tài nguyên bão hòa; retry sau phản hồi overload và mức tải của dependency. Tách số request tới từ quota của client khỏi từ chối do capacity toàn service. Nếu chỉ nhìn tổng 429/503, ta không biết phải sửa client policy hay capacity phía server.

Thay đổi giới hạn từ từ, có version và đường rollback. Khi autoscale đang khởi động, throttle có thể giữ hệ thống dưới hard capacity; nhưng throttle không tạo ra capacity mới và cũng không cứu được một queue tiếp tục tăng dưới tải kéo dài. Điều chỉnh theo SLO và bottleneck đo được; nếu chuyển bottleneck xuống database, hệ thống chỉ đổi nơi quá tải.

## 18. Tự kiểm tra

**1. Token bucket có capacity 60 token và refill 30 token mỗi giây. Nếu xô đầy, trong 2 giây nó có thể cho qua tối đa bao nhiêu request một token?**
Tối đa 120 theo mô hình lý tưởng: 60 token ban đầu cộng 60 token được refill trong hai giây. Đây là giới hạn request, không phải số request đang chạy đồng thời.

**2. Một fixed window cho 100 request mỗi phút. Vì sao client vẫn có thể gửi gần 200 request trong một khoảng rất ngắn?**
Client gửi 100 request sát cuối một phút rồi thêm 100 request ngay sau khi counter reset. Hai cửa sổ đều hợp lệ riêng lẻ nhưng tạo burst tại ranh giới.

**3. Dịch vụ nhận 30 request mỗi giây và thời gian xử lý trung bình là hai giây. Trung bình khoảng bao nhiêu request có thể đang ở trong hệ thống?**
Khoảng 60 trong trạng thái ổn định theo Little’s Law: 30 × 2. Rate limit 30 RPS không ngăn 60 công việc đồng thời.

**4. Worker xử lý 100 việc mỗi giây, producer gửi 120 việc mỗi giây. Queue ban đầu có 10 chỗ trống. Bao lâu thì số chỗ đó hết nếu các tốc độ giữ nguyên?**
Backlog tăng 20 việc mỗi giây, nên 10 chỗ trống hết sau khoảng 0,5 giây. Buffer ngắn không giải quyết được tải kéo dài cao hơn service rate.

**5. Client vẫn trong quota nhưng toàn bộ worker và queue đã đầy. Vì sao 503 thường phù hợp hơn 429?**
Nguyên nhân là service hiện không thể nhận thêm công việc, không phải riêng client đã vượt rate quota của mình. Response cần giúp caller hiểu đang chờ capacity phục hồi.

**6. API đồng bộ có deadline 500 ms, request phải chờ 400 ms rồi chạy thêm 400 ms. Có nên nhận nó vào queue không?**
Không nếu dự đoán là tin cậy và không có đường async được công bố: tổng chờ và xử lý khoảng 800 ms, vượt deadline. Từ chối sớm giúp tránh giữ resource cho kết quả caller không còn chờ.

**7. Ba replica mỗi replica có local limit 60 request mỗi giây, trong khi yêu cầu toàn cụm là 60. Giới hạn thực tế có thể thành bao nhiêu?**
Trong trường hợp tải đi qua cả ba limiter, có thể gần 180 request mỗi giây. Phải phân quota, chia sẻ counter hoặc chấp nhận overshoot có chủ đích; mỗi lựa chọn có trade-off về fairness, độ trễ và độ chính xác.

## Đọc tiếp

- [Timeout, retry, jitter và hedging](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/) — chia deadline và giới hạn chi phí của retry khi nhận tín hiệu overload.
- [Circuit breaker, bulkhead và fallback](/vi/notes/system-design/circuit-breakers-bulkheads-and-fallbacks/) — cô lập một dependency chậm và chọn phản hồi thay thế có ý nghĩa nghiệp vụ.
- [Microsoft Azure Architecture Center: Throttling pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/throttling/) — cách phối hợp limit theo principal, tài nguyên, priority và tín hiệu overload.
- [Microsoft Azure Architecture Center: Queue-Based Load Leveling](https://learn.microsoft.com/en-us/azure/architecture/patterns/queue-based-load-leveling) — queue bất đồng bộ, giới hạn tốc độ consumer và backlog tăng khi producer nhanh hơn consumer.
- [RFC 6585, §4: 429 Too Many Requests](https://www.rfc-editor.org/rfc/rfc6585.html#section-4) — semantics của 429, Retry-After tùy chọn, phạm vi do server lựa chọn và quy tắc không cache response 429.
- [RFC 9110, §10.2.3, §15.3.3 và §15.6.4](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3) — cú pháp Retry-After, ý nghĩa 202 Accepted và 503 cho dịch vụ tạm thời không thể xử lý.
- [AWS API Gateway: throttle HTTP APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html) — ví dụ token bucket và giới hạn throttle là mục tiêu best-effort của sản phẩm.
- [Go: Canceling in-progress operations](https://go.dev/doc/database/cancel-operations) — truyền context để hủy công việc không còn cần thiết.
- Arnaud Lauret, *Designing Web APIs*, chương 6 “Scaling APIs”: PDF vật lý pp.95–102 (trang in 81–88) cho bottleneck, throughput và các tầng mở rộng; pp.116–130 (trang in 102–116) cho mục đích rate limit, identity và scope, state/refill của token bucket, counter fixed/sliding window, rollout qua dark test, Slack và quota headers, caller/SDK phản ứng với 429 và exponential backoff. Tên nhà cung cấp, số liệu và ví dụ thuộc ấn bản này nên có thể đã thay đổi. Chi tiết SDK cho phân trang, gzip, cache và API evolution được route sang notes chuyên biệt.
- Brendan Burns, *Designing Distributed Systems*, Chương 5, PDF pp.68–72: reverse proxy ngoài caching; ví dụ rate limit theo source IP, request path và trạng thái đăng nhập ở p.69; HTTPS termination ở Nginx trước Varnish ở Figures 5-8 và cấu hình pp.70–71. Các module, header mẫu và manifest phản ánh ấn bản sách, không phải khuyến nghị vendor hiện hành.
- [IETF HTTPAPI, RateLimit header fields for HTTP, Internet-Draft 12](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-ratelimit-headers-12): kiểm tra lại ngày 2026-11-28, Datatracker liệt kê bản 12 xuất bản ngày 20/11/2026 ở trạng thái Internet-Draft; draft đề xuất <code>RateLimit-Policy</code> và <code>RateLimit</code>, chưa phải RFC hay Internet Standard. Kiểm tra lại trạng thái trước khi triển khai.

Nhận request rồi để chúng timeout giữ capacity lâu hơn và có thể khiến caller lặp lại công việc. Từ chối sớm trả một phần tải hợp lệ về phía caller và đòi hỏi contract phản hồi rõ. Rate limit, admission, queue và backpressure giải quyết các ranh giới khác nhau; hệ thống chỉ ổn định khi các ranh giới đó khớp với bottleneck, deadline và giá trị nghiệp vụ của công việc.

---
title: "Mục tiêu và điều kiện sẵn sàng migration"
category: "System Design"
tags: ["system-design", "microservices", "migration", "strategy", "organizational-change"]
description: "Xác định kết quả cần đạt, kiểm tra phương án đơn giản hơn, chọn bước tách có giá trị, chuẩn bị con người và đo để biết khi nào nên tiếp tục hoặc đổi hướng."
updated: 2026-11-20
translationKey: "system-design/migration-goals-and-readiness"
draft: false
---

Nhóm Billing muốn tách phần thanh toán khỏi một monolith vì các thay đổi đang lên production quá chậm. Một đợt tách service có thể giúp Billing phát hành độc lập, nhưng cũng có thể tạo thêm API, database boundary, cảnh báo, quy trình trực ca và công việc phối hợp. Nếu chưa biết đoạn nào thật sự làm chậm việc phát hành, nhóm có thể đầu tư lớn mà vẫn giữ nguyên nút thắt.

Bài này xem migration như một thay đổi có mục tiêu và có thể kiểm tra. Ta bắt đầu từ kết quả người dùng hoặc doanh nghiệp cần, so sánh với những cách ít tốn kém hơn, rồi chọn bước nhỏ có thể đưa vào production để học. Mô hình miền, mức độ coupling, kỹ năng của đội và phản hồi định lượng lẫn định tính cùng quyết định việc nên tiếp tục, điều chỉnh hay dừng.

Nếu cần xem service boundary và rollout hoạt động ra sao, có thể đọc thêm [ranh giới service và triển khai độc lập](/vi/notes/system-design/service-boundaries-and-independent-deployment/) và [rollout, canary cùng giới hạn rollback](/vi/notes/system-design/deployment-rollouts-and-rollback-boundaries/).

## 1. Microservices là một lựa chọn kiến trúc, không phải kết quả cần báo cáo

Một tổ chức không nhận được lợi ích chỉ vì số lượng service tăng. Việc tách process có ý nghĩa khi nó cải thiện một kết quả cụ thể mà cách tổ chức hiện tại chưa đạt được với chi phí hợp lý. Kết quả đó có thể là phát hành nhanh hơn, giảm ảnh hưởng của sự cố, xử lý tải của một phần hệ thống, hoặc để một nhóm chịu trách nhiệm rõ hơn về một luồng nghiệp vụ.

Nếu mục tiêu chỉ viết là “chuyển sang microservices”, ta chưa có tiêu chuẩn để chọn việc nào làm trước hay nhận ra khi nào kiến trúc mới đang gây hại. Cùng một giải pháp có thể hỗ trợ một mục tiêu nhưng làm mục tiêu khác khó hơn. Ví dụ, nhiều đội tự triển khai có thể tăng quyền tự chủ, nhưng cũng làm số lần thay đổi database và số cuộc gọi qua mạng tăng lên.

Newman kể về một workshop nơi vài người tham dự nói rằng họ đến vì sếp hoặc CTO đã quyết định công ty sẽ dùng microservices. Đó là dấu hiệu của một cuộc chuyển đổi thiếu mục tiêu: quyết định công nghệ đã có, nhưng chưa ai nói rõ người dùng hay doanh nghiệp sẽ nhận được kết quả gì. Quá trình này có thể lấy người khỏi việc phát triển tính năng, tiêu tốn tiền và thời gian, rồi để lại một hệ thống mới mà đội vẫn không biết vì sao mình xây nó.

Hãy coi microservices là giả thuyết về cách đạt mục tiêu. Nếu một cách ít tốn kém hơn tạo được cùng kết quả, không cần giữ giả thuyết ban đầu chỉ vì nó phổ biến hoặc đã được cấp ngân sách.

## 2. Ba câu hỏi cần trả lời trước khi chọn cách tách

Trước khi vẽ service, hãy viết câu trả lời cho ba câu hỏi:

1. Ta muốn đạt kết quả nào cho người dùng hoặc doanh nghiệp?
2. Có cách nào khác đạt kết quả ấy mà ít rủi ro hoặc ít chi phí hơn không?
3. Nếu bắt đầu thay đổi, bằng chứng nào cho thấy ta đang đi đúng hướng?

Câu đầu buộc nhóm nói về lợi ích, chẳng hạn giảm thời gian khách chờ một tính năng Billing mới. Câu thứ hai ngăn kiến trúc biến thành câu trả lời mặc định. Câu thứ ba biến một cuộc tranh luận thành thí nghiệm có quan sát được.

Nếu câu trả lời chỉ nêu công nghệ, số lượng service hoặc hình vẽ mong muốn, hãy hỏi thêm kết quả nào sẽ khác với khách hàng và đội làm sản phẩm. Khi không thể nói rõ điều đó, nhóm chưa có đủ nền để ưu tiên một migration.

## 3. ROI chỉ có nghĩa khi biết đang đo “return” nào

Có tổ chức muốn một con số ROI để quyết định có nên tách hệ thống. Việc tính toán không thể bắt đầu trước khi nói rõ lợi ích cần nhận là gì. Nếu muốn phát hành nhanh hơn, hãy đo thời gian thay đổi đến người dùng. Nếu muốn giảm chi phí xử lý tải, hãy đo chi phí cho một đơn vị công việc ở mức tải phù hợp. Nếu muốn đội tự chủ hơn, cần quan sát thời gian chờ phụ thuộc và khả năng tự hoàn tất công việc.

Các nghiên cứu về hiệu quả kiến trúc không dễ chuyển nguyên xi giữa các công ty. Quy mô, sản phẩm, kỹ năng, quy trình phát hành, độ trưởng thành vận hành và hệ thống database khác nhau. Một con số tổng quát về “microservices giúp năng suất tăng bao nhiêu phần trăm” có thể tạo cảm giác chính xác nhưng không giải thích được tình huống của đội mình.

Thay vì bịa một ROI chắc chắn, hãy ghi điều đang biết, điều đang giả định và điều cần thử. Nếu dữ liệu chưa đủ, một thử nghiệm nhỏ có thể giúp trả lời tốt hơn một phép tính dựa trên giả định chưa kiểm tra.

## 4. Muốn tăng quyền tự chủ của đội thì chưa chắc phải tách process

Một service do một đội sở hữu có thể giúp đội tự chọn lịch phát hành, xử lý lỗi và ưu tiên thay đổi trong ranh giới đó. Nhưng quyền tự chủ đến từ cả quyền quyết định, quyền truy cập công cụ, trách nhiệm vận hành và mức phụ thuộc sang đội khác. Chỉ tách mã thành process mới không tự giao các quyền ấy.

Ví dụ của Timpsons cho thấy quyền quyết định có thể được trao ngay trong một tổ chức lớn: các cửa hàng địa phương được phép tự xử lý việc cần làm cho khách, kể cả quyết định mức hoàn tiền cho một khách hàng không hài lòng. John Timpson bỏ bớt quy tắc nội bộ và dùng những nguyên tắc ngắn, dễ nhớ để nhân viên tự quyết trong phạm vi công việc. Amazon với nhóm “hai chiếc pizza” và mô hình squad của Spotify cũng thường được nhắc như ví dụ về tổ chức tự chủ; chúng là những cách làm trong một bối cảnh cụ thể, không phải công thức phải sao chép. Chính chú thích của sách cũng nhắc rằng Spotify khi ấy không còn dùng nguyên mô hình thường được gán cho họ.

Trước khi tách, có thể thử chia quyền sở hữu module trong monolith, đặt người chịu trách nhiệm cho từng phần chức năng, rút ngắn bước xin cấp môi trường, hoặc tạo self-service cho những thao tác đội thường chờ. Một modular monolith vẫn có thể cho các đội sở hữu module và thay đổi code riêng, dù việc đóng gói hoặc phát hành có thể còn cần phối hợp.

Hãy xác định nút thắt là “một đội phải chờ người khác quyết định hoặc làm hộ”, hay “các phần code và lần phát hành thực sự không thể tách”. Hai nguyên nhân này cần cách xử lý khác nhau.

## 5. Tìm bottleneck trên toàn đường đi tới người dùng

“Developer mất quá lâu để đưa phần mềm lên production” là một giả thuyết, chưa phải kết quả điều tra. Hãy lập đường đi từ lúc có ý tưởng đến khi người dùng nhận được thay đổi. Ghi thời gian chờ và thời gian làm việc ở từng bước: ưu tiên backlog, phân tích, phát triển, review, tích hợp, kiểm thử, phê duyệt và triển khai.

Trong một câu chuyện được sách kể về một ngân hàng, nhóm thấy khoảng sáu tuần từ lúc developer bắt đầu làm đến lúc phần mềm lên production, nhưng thường hơn 40 tuần từ khi product owner nêu ý tưởng đến lúc developer được bắt đầu. Tự động hóa có thể rút vài tuần khỏi đoạn sau, nhưng nếu nút thắt chính nằm ở hàng chờ trước khi phát triển, giải pháp tự động deploy sẽ không chạm đúng vấn đề. Đây là ví dụ của tác giả, không phải mốc chuẩn cho mọi tổ chức.

Hãy đo elapsed time và busy time riêng. Nếu một thay đổi mất hai ngày công nhưng nằm trong hàng chờ mười ngày, tăng số service có thể không giúp. Thời gian chờ, quyền quyết định hoặc cách ưu tiên có thể quan trọng hơn cấu trúc code.

Nếu nút thắt thật sự là phải chờ một đợt phát hành chung, service có thể triển khai độc lập giúp đội đưa thay đổi của mình tới người dùng mà không đợi các phần khác sẵn sàng. Đó là một cơ chế có thể rút ngắn thời gian phát hành; nó không giải quyết những hàng chờ nằm ở bước khác, như ưu tiên backlog trước khi developer bắt đầu.

## 6. Tăng khả năng chịu tải bằng cách nào khác?

Tách một phần xử lý thành service cho phép tăng hoặc giảm tài nguyên của phần đó riêng. Điều này có ích khi một workload cụ thể đang giới hạn toàn hệ thống và chi phí tách nhỏ hơn giá trị của việc cấp tài nguyên độc lập.

Nhưng trước khi tách, hãy kiểm tra các lựa chọn đơn giản:

| Nút thắt | Thử nghiệm ít thay đổi hơn | Giới hạn cần kiểm tra |
| --- | --- | --- |
| Process thiếu CPU hoặc RAM | Tăng cấu hình máy hiện tại | Có thể chỉ trì hoãn giới hạn phần cứng |
| Cần nhiều bản sao xử lý request | Chạy nhiều bản monolith sau load balancer hoặc queue | Database chung có thể vẫn là bottleneck |
| Một truy vấn hoặc database chậm | Đo và tối ưu đường đọc/ghi đang nghẽn | Nhiều process không làm database tự mở rộng |
| Chỉ một phần workload tăng mạnh | Thử cache, batch hoặc hàng đợi nếu đúng semantics | Các cách này có thể thêm độ trễ hoặc state mới |

Scale dọc hay scale ngang không phải lựa chọn phải xấu hổ. Nếu một thí nghiệm rẻ xác nhận rằng monolith xử lý được tải với chi phí chấp nhận được, đó là dữ liệu hữu ích để tránh một migration không cần thiết. Microservices đáng cân nhắc khi một ranh giới giúp điều chỉnh năng lực đúng phần đang hạn chế.

Sách xem việc chạy thêm các bản sao của monolith hiện tại là một phương án ngang đơn giản, thường dễ thử và đánh giá nhanh hơn một kiến trúc phân tán đầy đủ. Phương án này vẫn có thể thất bại nếu nút thắt nằm ở database hoặc nếu hệ thống chưa hỗ trợ các bản sao an toàn; vì thế hãy đo đúng phần giới hạn trước khi kết luận rằng phải tách service.

Chương 11 của *Building Microservices* nhắc một heuristic được Jeff Dean nêu: thiết kế cho khoảng 10 lần tăng trưởng nhưng chuẩn bị viết lại trước khi cần tới khoảng 100 lần. Sách cũng kể Gilt vận hành một monolith đơn giản trong hai năm rồi mới thiết kế lại khi lượng tải tăng cùng thành công của sản phẩm. Hai con số ấy không phải dự báo capacity hay luật kiến trúc áp dụng cho mọi đội. Điều cần giữ là đừng trả trước toàn bộ chi phí của một quy mô chưa được chứng minh; hãy đo nút thắt, dành headroom cho mục tiêu gần và biết dấu hiệu nào cho thấy mô hình hiện tại sắp chạm giới hạn.

## 7. Phân biệt robustness với resilience

Robustness là khả năng phản ứng với những biến thiên đã dự đoán, chẳng hạn một máy chủ hỏng nhưng các bản sao khác tiếp tục phục vụ. Resilience rộng hơn: tổ chức có thể nhận ra và thích nghi với tình huống chưa dự đoán, học từ sự cố và thay đổi cách vận hành.

Nhiều process trên nhiều máy không tự tạo ra robustness. Nó có thể thêm timeout, lỗi mạng, lỗi cấu hình, thứ tự khởi động, vấn đề truy vết và cascading failure. Một monolith chạy nhiều bản trên các failure plane khác nhau, có load balancer, có thể tăng độ sẵn sàng với ít cơ chế phân tán hơn. Đầu tư vào phần cứng, tự động hóa thao tác dễ sai và tìm nguyên nhân sự cố lặp lại cũng có thể hiệu quả hơn.

Để nhắc rằng sự cố không chỉ bắt nguồn từ phần cứng, sách kể vụ British Airways năm 2017: một sự cố nguồn điện do hành động của con người góp phần làm gián đoạn chuyến bay tại Heathrow và Gatwick. Một hệ thống chịu lỗi cần tính đến cả quy trình vận hành và những thao tác dễ sai, chứ không chỉ thêm máy dự phòng. Số bản sao giúp ích khi chúng nằm trên các failure plane phù hợp và có thể tiếp tục phục vụ; bản thân việc nhân bản process không bảo đảm điều đó.

Microservices tạo cơ hội giới hạn ảnh hưởng giữa một số phần chức năng, nhưng kết quả phụ thuộc vào dependency, giới hạn tài nguyên và cách xử lý lỗi. Trước khi chọn cách này, hãy xác định sự cố nào muốn cô lập và kiểm tra xem ranh giới mới có thật sự cắt được đường lan truyền đó không.

## 8. Thêm developer chỉ giúp khi công việc có thể chia nhỏ

Một đội lớn hơn không làm tiến độ tăng tuyến tính. Nhiều việc phần mềm phụ thuộc đầu ra của nhau; thêm người có thể tăng thời gian phối hợp nếu công việc không được chia thành phần tương đối độc lập.

Trong *The Mythical Man-Month*, Brooks đối chiếu phần mềm với việc thu hoạch ngoài đồng: có thể thêm người để chia các hàng cây khi mỗi người làm gần như độc lập. Công việc phần mềm thường khó chia sạch như vậy vì một phần có thể phải chờ thiết kế, dữ liệu hoặc đầu ra của phần khác. Khi đó, thêm người còn tạo thêm trao đổi và đồng bộ. Boundary chỉ giúp tăng số developer khi nó thực sự làm các phần việc ít phụ thuộc nhau hơn.

Microservices có thể giúp nhiều đội làm việc song song nếu boundary ổn định, contract rõ và số lần thay đổi cần phối hợp thấp. Nhưng modular monolith có thể tạo một phần lợi ích này bằng cách sở hữu module và kiểm soát dependency. Đổi lại, các đội có thể vẫn phải phối hợp khi cùng build hoặc release một artifact.

Vì thế hãy đo nơi có contention: đội nào chờ review, API, schema, test, quyết định hay lịch phát hành? Nếu mọi thay đổi đều chạm nhiều service, hệ thống có thể đã chia theo cấu trúc kỹ thuật thay vì các phần nghiệp vụ ít liên quan.

## 9. Đổi công nghệ có thể cần boundary, nhưng không nhất thiết cần microservices

Monolith thường gắn cả sản phẩm với một ngôn ngữ backend, nền tảng triển khai, hệ điều hành và database. Tách một phần có thể giới hạn thử nghiệm runtime, ngôn ngữ hoặc database vào phạm vi nhỏ hơn, giúp ta quan sát lợi ích lẫn rủi ro trước khi mở rộng. Điều đó không đồng nghĩa nên để mỗi service dùng một stack khác nhau; các tổ chức microservices trưởng thành thường vẫn giới hạn số stack cần hỗ trợ.

Có những cách thử khác. Một runtime như JVM có thể chạy code từ nhiều ngôn ngữ trong cùng process. Có thể thay một thư viện, hoặc chuyển một phần sang monolith mới theo từng bước. Nếu stack hiện tại đã hết vòng đời hỗ trợ và khó tuyển người, đó là một ràng buộc cần giải quyết; hướng thay thế vẫn có thể là một monolith mới thay vì mặc định chia thành nhiều service.

Đổi ngôn ngữ trong cùng JVM thường khác hẳn đổi database. Schema và các quan hệ dữ liệu trong monolith có thể đang phục vụ nhiều phần chức năng cùng lúc; tách code thành service không tự chia data model ấy. Muốn chuyển database từng phần, nhóm thường phải tạo ranh giới dữ liệu trước. Chuyển cả hệ thống sang engine mới trong một lần vẫn có thể làm được, nhưng phức tạp và rủi ro hơn.

Nếu nền tảng hiện tại đã hết thời hạn hỗ trợ hoặc quá khó duy trì, đó có thể là một “burning platform” — lý do phải thay đổi, không phải bằng chứng rằng cần microservices. Có thể chuyển dần sang một monolith mới; nếu cần đưa phần mới vào hoạt động trước khi hệ thống cũ biến mất, cách Strangler Fig ở Chương 3 là một hướng khác.

Nếu việc tách service đi cùng đổi ngôn ngữ, database, tổ chức đội và nền tảng deploy, nhóm sẽ khó biết thay đổi nào tạo kết quả hay gây lỗi. Chọn thay đổi theo nút thắt cụ thể, rồi giữ lại những quyết định còn có thể đảo ngược cho đến khi có dữ liệu.

## 10. Reuse là phương tiện, không phải kết quả cuối

Tái sử dụng code thường được chọn vì người ta hy vọng nó giảm chi phí hoặc rút ngắn thời gian ra mắt tính năng. Nhưng reuse giữa hai đội có thể tạo phụ thuộc: đội sử dụng phải chờ đội sở hữu thư viện sửa API, review pull request hoặc ưu tiên công việc.

Ví dụ trong sách nói về việc một đội cần tạo PDF cho hóa đơn, trong khi một chức năng PDF hiện có được đội khác duy trì cho phiếu đóng gói và đơn gửi nhà cung cấp. Nếu phối hợp để chỉnh chức năng chung chậm hơn viết phần riêng, nhân đôi code có thể là quyết định đúng khi mục tiêu là đưa hóa đơn tới khách sớm hơn. Ngược lại, nếu mục tiêu là giảm chi phí bảo trì hay thống nhất quy tắc định dạng, ta phải đo đúng các kết quả ấy.

Đừng tối ưu con số lần dùng chung code trong khi mục tiêu thật là delivery time, chi phí hoặc chất lượng cho người dùng. Reuse có thể giúp đạt mục tiêu, nhưng cũng có thể làm tăng coupling và trì hoãn thay đổi.

## 11. Khi chưa hiểu miền nghiệp vụ, boundary dễ sai

Nếu đội chưa hiểu use case và các quy tắc miền, việc vẽ service sớm có thể tạo boundary không ổn định. Khi một thay đổi bình thường phải sửa nhiều service, chi phí sở hữu tăng lên thay vì giảm.

Sách kể về SnapCI: dù nhóm đã biết lĩnh vực continuous integration, use case của sản phẩm hosted khác sản phẩm Go-CD trước đó. Boundary ban đầu làm thay đổi xuyên nhiều service và tốn công. Nhóm gộp lại thành một ứng dụng để học rõ hơn; sau khi feature set và hiểu biết miền ổn định, họ mới chia lại với boundary tốt hơn.

Bài học không phải là mọi đội phải gộp code khi gặp khó. Đó là boundary cũng là giả thuyết. Nếu domain chưa rõ, giữ phần đó trong module dễ đổi, làm domain modeling và chờ thêm bằng chứng trước khi tạo nhiều ranh giới vận hành.

## 12. Startup đang tìm product-market fit có thể cần giữ khả năng đổi hướng

Startup sớm thường thử nhiều ý tưởng và thay đổi product vision khi học từ khách hàng. Việc chia service ngay từ đầu có thể buộc đội duy trì API, deploy, monitoring và dependency đúng lúc sản phẩm còn đổi shape liên tục.

Newman lấy Netflix và Airbnb làm ví dụ về các công ty nổi tiếng với microservices nhưng chỉ chuyển sang hướng đó ở giai đoạn sau, khi đã tìm được product-market fit và bắt đầu mở rộng. Đây là lời nhắc không nên lấy ảnh chụp kiến trúc hiện tại của một công ty thành hướng dẫn cho một startup mới.

Sau khi sản phẩm có product-market fit và bắt đầu mở rộng, một số vấn đề về tải, ownership hoặc tốc độ phối hợp có thể xuất hiện rõ hơn. Khi ấy, code đã chạy và người dùng thật giúp đội biết hệ thống phải làm gì; có baseline về hiệu năng và vận hành để so sánh.

Điều này không cấm startup dùng microservices. Hãy tách những boundary đã rõ và giữ phần còn bất định gần nhau hơn. Nếu quản lý hai service đã khó, hãy kiểm tra readiness vận hành trước khi mở rộng lên mười.

## 13. Phần mềm do khách hàng tự cài có chi phí vận hành khác

Khi nhà cung cấp chạy phần mềm, họ có thể chuẩn hóa nền tảng, monitoring và quy trình deploy. Với phần mềm cài tại chỗ, khách hàng phải vận hành những gì nhà cung cấp đóng gói; mức kỹ năng, phiên bản hệ điều hành và nền tảng sẵn có khác nhau.

Sách đưa ra các ví dụ phiên bản thuộc thời điểm xuất bản như Windows Server 2016 và macOS 10.12 trở lên để minh họa một hợp đồng triển khai rõ ràng. Hợp đồng ấy khác hẳn việc yêu cầu khách hàng chuyển từ một process sang mười hoặc hai mươi process, hay tự dựng Kubernetes. Các phiên bản này là ví dụ lịch sử trong sách, không phải yêu cầu hiện hành.

Chuyển từ một process sang hàng chục process hoặc yêu cầu một Kubernetes cluster có thể đẩy độ phức tạp sang người mua. Họ không nhất thiết có người trực, observability, container platform hoặc kỹ năng troubleshooting mà đội phát triển đang có.

Trước khi tách, hãy xác định ai vận hành từng thành phần và người dùng có được hỗ trợ ở mức nào. Nếu mô hình cài đặt yêu cầu một gói nhỏ, dễ nâng cấp và hỗ trợ trên một nền tảng xác định, kiến trúc phân tán có thể làm sản phẩm khó triển khai hơn dù code nội bộ linh hoạt hơn.

## 14. Không có lý do cụ thể thì chưa nên bắt đầu

Nếu nhóm không thể nói vì sao phải di chuyển, họ cũng khó chọn điểm bắt đầu. Không có goal thì mọi service đều có vẻ có thể tách; mọi thành công nhỏ đều có thể được kể như bằng chứng dù nó không giải quyết vấn đề.

“Đối thủ dùng microservices”, “CTO đã chọn cloud-native” hay “chúng ta muốn hiện đại hóa” chưa phải kết quả có thể kiểm tra. Hãy hỏi tình huống nào đang gây thiệt hại, ai bị ảnh hưởng, và điều gì sẽ thay đổi nếu nhóm giải quyết đúng.

Nếu chưa biết, bước tiếp theo có thể là thu thập thời gian chờ, nói chuyện với người dùng, phân tích sự cố hoặc lập domain model. Chưa khởi động migration cũng là một quyết định có trách nhiệm.

## 15. Xếp hạng mục tiêu để nhìn thấy trade-off

Tổ chức có thể đồng thời muốn scale, tự chủ đội, giảm chi phí, đổi công nghệ và cải thiện robustness. Khi mọi mục tiêu đều được nói là quan trọng nhất, nhóm không thể xử lý tình huống phải đánh đổi.

Có thể vẽ mỗi kết quả như một thanh trượt bắt đầu ở mức trung bình. Khi tăng ưu tiên cho một mục tiêu, hãy nói rõ mục tiêu nào lùi lại. Ví dụ, nếu khả năng chịu tải là driver chính, thử scale ngang monolith có thể được ưu tiên hơn thay ngôn ngữ. Đổi lại, nhóm có thể chưa đạt mức tự chủ mong muốn ngay trong đợt này.

Figure 2-1 dùng bốn mục tiêu để minh họa: phục vụ lượng khách hàng tăng, tăng quyền tự chủ của đội, đưa một ngôn ngữ lập trình mới vào hệ thống và giảm downtime. Nếu cố đẩy cả bốn lên cùng lúc, phạm vi migration sẽ nở ra và khó biết thay đổi nào tạo lợi ích. Trước hết hãy xếp hạng mục tiêu chính; những lợi ích phụ chỉ nên làm thêm khi chúng không cản trở mục tiêu đang dẫn dắt.

Thứ hạng không cố định. Nó được cập nhật khi học thêm. Tác dụng của bài tập là làm rõ tại sao hôm nay chọn một hướng, không phải tạo cam kết vĩnh viễn với sơ đồ mục tiêu.

## 16. Mời những người chịu tác động cùng bàn mục tiêu

Người muốn “bán microservices cho sếp” có thể đang tranh luận sai tầng. Hai phía thường bất đồng không phải vì một bên không thích công nghệ, mà vì họ chưa cùng hiểu vấn đề cần giải quyết.

Khi mục tiêu liên quan latency, độ tươi dữ liệu, khả năng phục hồi hoặc hỗ trợ khách hàng, cần có tiếng nói của người hiểu nghiệp vụ và người sử dụng. Ví dụ, cache có thể giảm latency nhưng làm người dùng thấy dữ liệu cũ. Đó là trade-off sản phẩm, không chỉ quyết định giữa các kỹ sư.

Hãy xây sự đồng thuận về mục tiêu trước; sau đó mới tranh luận cách đạt mục tiêu. Với thay đổi nhỏ trong một đội, có thể chỉ cần đồng nghiệp và một người có quyền gỡ vướng. Chương trình đổi cách phát triển toàn công ty cần người bảo trợ rộng hơn.

## 17. Tạo lý do đủ cấp bách và một nhóm dẫn dắt phù hợp

Figure 2-2 trình bày tám hoạt động của Kotter theo một vòng thay đổi: tạo cảm nhận cấp bách, lập nhóm dẫn dắt, phát triển vision và strategy, truyền đạt thay đổi, trao quyền hành động, tạo thắng lợi ngắn hạn, củng cố kết quả để tiếp tục thay đổi, rồi neo cách làm mới vào văn hóa. Các mục 17–22 trong note lần lượt giải thích những hoạt động này. Đây là khung để suy nghĩ về thay đổi tổ chức, không phải quy trình bắt buộc cho mọi nhóm; với một đội nhỏ, làm đủ các bước theo nghi thức có thể là quá mức.

Trước tiên, giúp mọi người thấy vì sao cần giải quyết vấn đề bây giờ: lỗi lặp lại, khách hàng chờ lâu hoặc một deadline thật. Điều cấp bách là kết quả cần đạt, không phải khẩu hiệu “phải dùng microservices”. Một sự cố vừa được xử lý có thể tạo cơ hội để mọi người nhìn thấy rủi ro; nếu để quá lâu, cảm giác đau và lý do thay đổi có thể nhạt đi.

Sau đó tìm một nhóm dẫn dắt có đủ hiểu biết và ảnh hưởng. Với thay đổi trong một đội, vài đồng nghiệp cùng một người có thể gỡ vướng đã có thể đủ; chương trình đổi cách phát triển trên toàn công ty thường cần người bảo trợ ở cấp lãnh đạo. Khi quyết định chạm tới latency, độ tươi dữ liệu hay hỗ trợ khách hàng, nhóm cũng cần tiếng nói từ nghiệp vụ, vận hành và người dùng. Không cần mọi người đồng ý từ đầu, nhưng nhóm dẫn dắt phải giải thích được vấn đề, nối các bên và có niềm tin để đưa thay đổi qua các ranh giới.

Niềm tin thường đến từ việc cùng làm những bước nhỏ trước đó, không chỉ từ một bài trình bày. Nếu cần quyết định ảnh hưởng chính sách kinh doanh, hỗ trợ khách hàng hoặc nghĩa vụ trực ca, nhóm dẫn dắt phải có tiếng nói ở những phần ấy.

## 18. Tách vision khỏi strategy

Vision nói về trạng thái muốn đạt: ví dụ Billing thay đổi logic khuyến mãi và phát hành an toàn trong vài ngày thay vì chờ một đợt tích hợp toàn hệ thống. Strategy mô tả con đường giả định: giảm bước release chung, cô lập module, rồi có thể tách service nếu evidence cho thấy đó là ranh giới phù hợp.

Vision cần đủ thực tế để mọi người tin và đủ ý nghĩa để điều phối lựa chọn. Strategy phải có thể đổi khi bằng chứng mới xuất hiện. Nếu đội vẫn giữ mục tiêu nhưng một thay đổi nhỏ của pipeline đạt nó, không cần tiếp tục service extraction chỉ để bảo vệ chiến lược ban đầu.

## 19. Truyền đạt điều có thể tin và đủ nhỏ để bắt đầu

Một tuyên bố hứa vừa giảm chi phí, vừa tăng tốc, vừa đổi toàn bộ nền tảng trong 12 tháng có thể nghe thiếu tin cậy, nhất là khi đội chưa từng vận hành hệ thống phân tán. Cùng một ý tưởng có thể phù hợp với một công ty đang triển khai nhanh nhưng quá tham vọng với tổ chức còn nhiều bước thủ công.

Hai mục tiêu cũng có thể xung đột trong ngắn hạn: thay cách phát triển có thể giúp giao hàng nhanh hơn về sau, nhưng đội phải học kỹ năng mới và năng suất có thể giảm trong lúc làm quen. Nếu công ty đang thay đổi chậm, hứa hoàn tất một chuyển đổi lớn trong 12 tháng càng khó tin. Vision nên đủ tham vọng để tạo hướng đi nhưng phải tính đến thời gian và năng lực thật của tổ chức.

Hãy chia sẻ mục tiêu theo điều mọi người có thể kiểm chứng: nhóm nào sẽ thử, giới hạn nào được giữ, khi nào xem kết quả và ai bị ảnh hưởng. Cuộc trao đổi trực tiếp giúp người đề xuất nghe được lo ngại và sửa cách giải thích trước khi phát thông điệp rộng hơn.

Chia sẻ kiến thức ngắn, có hành động cụ thể cũng có thể hữu ích. Ở Google, chương trình Test Mercenaries dùng các nhóm thực hành để giúp phổ biến testing; một sáng kiến đầu tiên là Test on the Toilet, với bài một trang đặt ở nơi nhân viên có thể đọc lúc rảnh. Đây là cách làm từng hữu ích trong bối cảnh đó, không phải khuôn mẫu cho mọi công ty. Với thông điệp quan trọng, trao đổi trực tiếp trước giúp người nói nghe phản ứng, sửa cách giải thích rồi mới chia sẻ rộng hơn; video có thể hỗ trợ khi không thể gặp trực tiếp.

## 20. Gỡ rào cản trước khi đòi đội làm thêm việc

Đội có thể đồng ý với mục tiêu mà vẫn không có thời gian, quyền truy cập hoặc kỹ năng để thay đổi. “Trao quyền” trong thực tế thường bắt đầu bằng cách gỡ các chướng ngại: môi trường test phải chờ ticket, quyền deploy bị khóa ở một nhóm khác, hay thiếu người có kinh nghiệm support.

Công nghệ mới chỉ nên được đưa vào khi gỡ một rào cản cụ thể. Nếu phải chờ mua máy sáu tháng, môi trường ảo hóa hoặc cloud có thể giúp; nếu đội không hiểu vấn đề là gì, xây một “microservice platform hoàn hảo” cả năm không tự tạo readiness.

Có thể bổ sung năng lực bằng tuyển người hoặc tư vấn, nhưng cũng cần bảo đảm thời gian để đội hiện tại học. Một migration được giao thêm ngoài toàn bộ roadmap hiện hữu thường chỉ tạo thêm overload.

Test Mercenaries là ví dụ của việc gỡ rào cản theo từng bước: nhóm làm công cụ để tạo và quản lý test suite dễ hơn, giúp nhìn thấy test trong code review, rồi hỗ trợ một CI tool mới. Họ thử với vài đội trước, tìm ra chỗ đau và đầu tư tiếp khi đã có bằng chứng; không xây cả nền tảng hoàn chỉnh ngay từ đầu. Tương tự, nếu việc cấp máy mất sáu tháng, ảo hóa hoặc cloud có thể gỡ đúng nút thắt bằng cách cấp môi trường theo yêu cầu. Công nghệ chỉ đáng thêm khi nó giải quyết vấn đề đang cản đội.

## 21. Tìm thắng lợi sớm nhưng đừng nhầm “dễ” với “có giá trị”

Một bước nhỏ giúp mọi người nhìn thấy tiến triển và cho nhóm phản hồi sớm. Khi tách service, một chức năng dễ đưa ra ngoài có thể là lựa chọn tốt, nhưng chỉ khi nó cũng góp phần vào mục tiêu.

Nếu Invoicing dễ chuyển vì ít dependency nhưng hầu như không bao giờ thay đổi, nó có thể không giải quyết vấn đề Billing phát hành chậm. Ngược lại, nếu bước đầu khó hơn dự kiến, đó là dữ liệu về độ phức tạp của domain hoặc readiness; biết sớm vẫn tốt hơn sau một chương trình lớn.

Đặt hai câu hỏi cạnh nhau: “Bước này có thể hoàn thành an toàn sớm không?” và “Nếu thành công, kết quả quan trọng nào sẽ thay đổi?”. Cả hai câu trả lời đều cần có, nhưng không nhất thiết phải chọn việc dễ nhất.

## 22. Sau thắng lợi, học tiếp và để cách làm mới không thành giáo điều

Sau một bước thành công, dừng ngắn để xem điều gì thực sự tạo kết quả và điều gì chỉ chuyển công việc sang nơi khác. Cách tách database phù hợp với một phần monolith có thể không phù hợp với phần khác. Tiến độ ban đầu không thay thế việc thử lại giả thuyết ở bước kế tiếp.

Khi đi sâu hơn, tách database thường khó dần vì phải xử lý thêm dữ liệu và phụ thuộc; điều đó không có nghĩa nên trì hoãn vô thời hạn. Hãy xem mỗi bước mới cần kỹ thuật nào và điều chỉnh kế hoạch theo điều vừa học.

Chia sẻ thất bại lẫn thành công giúp kiến thức không bị giữ trong một đội. Khi tổ chức đã quen với microservices, cũng cần chừa chỗ cho cách làm mới tốt hơn. “Đây là tiêu chuẩn” không nên biến thành lý do cấm sửa một tiêu chuẩn đang gây vấn đề.

## 23. Chia migration thành những bước có thể học được

Một big-bang rewrite buộc nhóm chờ lâu mới biết thiết kế có hoạt động trong production hay không. Chương dẫn lại lời cảnh báo của Martin Fowler: một lần viết lại big-bang không bảo đảm điều gì ngoài chính cú big bang ấy. Nếu nhiều thay đổi được triển khai cùng lúc, khi có vấn đề sẽ khó biết nguyên nhân đến từ service boundary, database, công nghệ mới hay quy trình vận hành.

Tách từng phần nhỏ tạo vòng phản hồi ngắn hơn. Sau mỗi bước, nhóm có thể đo kết quả, ghi nhận lỗi, sửa strategy và dùng kinh nghiệm đó cho bước tiếp. Sai lầm không biến mất; mục tiêu là giới hạn tác động và chi phí sửa.

Có thể bắt đầu với một hoặc hai vùng chức năng đã có giả thuyết rõ, đưa chúng đến production, rồi xem người dùng và hệ thống phản ứng thế nào. Đừng đợi phải tách xong cả monolith mới bắt đầu học.

## 24. Một service mới chưa hoàn tất khi chỉ chạy ở môi trường test

Nhiều vấn đề chỉ xuất hiện khi service được dùng thật: tracing khó theo dõi, latency tăng, quan hệ dữ liệu không còn được database kiểm tra như trước, troubleshooting chuyển qua nhiều nhóm, hoặc một dependency lỗi gây cascading failure.

Đưa service vào production với kiểm soát phù hợp là cách học về tác động của decomposition. Phạm vi có thể nhỏ, traffic có thể giới hạn, nhưng cần có người dùng hoặc workload thật để xác nhận hệ thống làm công việc cần thiết.

Vì vậy, “đã deploy thử” không đồng nghĩa “đã hoàn thành extraction”. Công việc hoàn tất khi service tham gia vào solution production và nhóm chủ động quan sát nó. Đây cũng là lúc kiểm tra mục tiêu ban đầu thay vì chỉ kiểm đếm service mới.

## 25. Quyết định có mức độ dễ quay lại khác nhau

Một số quyết định có thể đảo bằng một lần deploy; số khác tạo migration dữ liệu, client bên ngoài, hợp đồng công khai hoặc thay đổi phân công trên toàn tổ chức. Tác giả mượn phân biệt Type 1 và Type 2 từ thư cổ đông Amazon năm 2015: Type 1 gần như là cánh cửa một chiều, còn Type 2 giống cánh cửa hai chiều có thể quay lại. Ông nhấn mạnh đây là một phổ reversible–irreversible, không phải hai ngăn cứng.

Đổi một thư viện nhỏ thường gần phía dễ đảo. Chia database, đổi public API đang được nhiều consumer dùng hoặc chuyển hosting có thể tốn nhiều bước khôi phục. Khi hậu quả đổi ý càng lớn, cần thêm phân tích, người tham gia và kế hoạch fallback.

Figure 2-3 đặt việc đổi hosting hoặc public API gần phía khó đảo hơn, đổi database hay áp dụng một ngôn ngữ trên toàn tổ chức ở khoảng giữa; thử một ngôn ngữ trong phạm vi nhỏ hoặc chọn một thư viện mã nguồn mở nằm gần phía dễ đảo hơn. Ví dụ cụ thể tùy bối cảnh, nhưng giúp ta hỏi đúng câu: quyết định này cần bao nhiêu người đồng thuận, tốn gì để quay lại, và có thể thử trước ở phạm vi nhỏ không?

Đừng để mọi quyết định bị coi là quyết định sống còn; điều đó làm tiến độ tê liệt. Cũng đừng coi việc có thể deploy binary cũ là bằng chứng rằng dữ liệu, API và hành vi bên ngoài đã quay lại trạng thái trước.

## 26. Thử ý tưởng ở nơi chi phí sai thấp

Vẽ một boundary trên whiteboard rẻ hơn di chuyển database thật. Hãy chạy qua use case của Music Corp: khách tìm một album, đăng ký trên website hoặc mua album. Ghi lại phần nào gọi phần nào, dữ liệu đi qua đâu, và ai cần quyết định.

Nếu hai service dự kiến phải gọi nhau liên tục hoặc hình thành tham chiếu vòng, có thể boundary chưa phù hợp và hai phần thực ra nên ở cùng một nơi. Nếu một luồng cần cập nhật cùng state ở hai nơi, cần thảo luận trước về ownership và consistency. Bản vẽ không cho biết chính xác code hiện tại coupling ra sao, nhưng nó giúp phát hiện câu hỏi đáng điều tra trước khi chi nhiều tiền. Sửa code trong cùng codebase thường rẻ hơn chuyển database, gỡ một integration đã quá rối hoặc viết lại public API đang có nhiều consumer.

Hãy chọn thứ tự thử theo khả năng quay lại. Một API công khai hoặc schema đã được nhiều consumer dùng cần chuẩn bị hơn một refactor nội bộ.

## 27. Domain model chỉ cần đủ để quyết định bước kế tiếp

Domain model nhóm chức năng theo ý nghĩa nghiệp vụ và thể hiện mối quan hệ giữa các nhóm. Bounded context có thể là điểm bắt đầu khi tìm vùng muốn tách, vì nó giúp thảo luận về ngôn ngữ, quy tắc và trách nhiệm chung. Với Music Corp, các nhóm cấp cao như Invoicing, Order Management, Stock Management, Loyalty, Dispatch và Notification cùng các kết nối giữa chúng tạo ra bản đồ ban đầu để so sánh độ khó tương đối của từng vùng. Hình và phần giải thích tiếp tục ở p74; ta sẽ rà trọn ví dụ trong phần kế tiếp.

Không cần mô hình hóa chi tiết toàn bộ hệ thống trước khi làm bước đầu. Mô hình chỉ cần đủ để trả lời câu hỏi kế tiếp: vùng nào đáng khảo sát, ta còn thiếu dữ kiện gì, và bước nhỏ nào giúp kiểm tra giả thuyết? Có thể bắt đầu bằng một bản đồ thô về các nhóm chức năng, rồi bổ sung chi tiết quanh vùng đang gây đau. Khi câu hỏi thay đổi hoặc lộ ra dependency mới, cập nhật bản đồ thay vì cố hoàn thiện nó như một tài liệu đầy đủ về cả doanh nghiệp.

Domain model là bản đồ tư duy để định hướng kiểm tra, không phải bằng chứng rằng code hiện tại đã được tổ chức theo các đường ranh đó.

## 28. Event Storming xây hiểu biết chung, không bắt buộc kiến trúc event-driven

Event Storming là workshop cộng tác do Alberto Brandolini phổ biến. Nhóm bắt đầu bằng các sự kiện miền đã xảy ra, chẳng hạn “đơn hàng được xác nhận” hoặc “hóa đơn được phát hành”, rồi đặt chúng lên dòng diễn biến để cùng dựng lại điều gì xảy ra trong quy trình. Sau đó nhóm nhận diện aggregate liên quan và gom chúng vào bounded context. Trình tự này đi từ sự thật nghiệp vụ cụ thể tới cách mô hình hóa quy tắc và trách nhiệm.

Người kỹ thuật lẫn người hiểu nghiệp vụ cùng tham gia, vì mỗi phía nhìn thấy những phần khác nhau của quy trình. Giá trị không chỉ là tấm sơ đồ cuối buổi; mọi người cùng kiểm tra giả định và dùng chung một cách gọi để trao đổi về sự thật, quy tắc và điểm cần làm rõ. Việc mời đúng stakeholder thường khó hơn việc mua giấy note nhiều màu.

Một domain event trong workshop là cách diễn tả điều đã xảy ra. Nó không có nghĩa hệ thống phải phát message lên Kafka hoặc xây event-driven architecture. Cùng một sự kiện có thể được ghi nhận, trả về API hoặc dùng trong một thiết kế khác.

## 29. Quan hệ giữa các vùng gợi ý độ khó, nhưng cần kiểm tra code và dữ liệu

Hai hình liên tiếp trong sách làm rõ cách đọc bản đồ. Ở Figure 2-5, nhiều kết nối từ các context khác hướng tới Notification, nên việc tách vùng này có thể ảnh hưởng tới nhiều caller và kéo theo nhiều thay đổi qua ranh giới service. Figure 2-6 cho thấy Invoicing không có kết nối đi vào trong bản đồ; vì vậy nó trông như ứng viên dễ cô lập hơn. Một cách giảm thay đổi đồng loạt là giữ giao diện cũ làm lớp chuyển tiếp, rồi đưa từng caller qua service mới theo kiểu strangler fig.

Đây mới là tín hiệu về độ khó logic, không phải kết luận rằng Invoicing chắc chắn dễ tách. Sơ đồ miền có thể khác với code và dữ liệu thật. Chẳng hạn Invoicing có thể quản lý nhiều bảng dùng chung, khiến database decomposition mới là phần tốn kém dù sơ đồ không có dependency đi vào. Hãy kiểm tra import, call graph, schema, quyền sở hữu bảng, dữ liệu được ghi/đọc và quy trình deploy trước khi chốt.

Và ngay cả khi Invoicing dễ tách, nó chưa chắc đáng làm nếu hiếm khi thay đổi và không giúp mục tiêu ưu tiên. Độ khó và giá trị là hai câu hỏi khác nhau.

## 30. Kết hợp giá trị với độ khó khi chọn bước đầu

Figure 2-7 ghép hai câu hỏi trên một biểu đồ: decomposition dễ đến đâu trên trục dọc và lợi ích dự kiến lớn đến đâu trên trục ngang. Vì thế, vùng phía trên bên phải vừa tương đối dễ tách vừa hứa hẹn tạo giá trị cao. Trong Figure 2-8, Invoicing và Loyalty được đặt vào vùng này như các ứng viên ban đầu; nhóm có thể chọn một hoặc một vài capability phù hợp để thử trước.

Các vùng khác trong Figure 2-8 giúp thấy vì sao chỉ chọn việc “dễ” là chưa đủ: Stock Management trông tương đối dễ nhưng lợi ích thấp hơn, còn Notification có lợi ích tiềm năng cao nhưng khó tách hơn vì nhiều phần đang phụ thuộc vào nó. Dispatch và Order Management cũng nằm ở những vị trí khác trên hai trục. Đây là ước lượng để nhóm thảo luận, không phải thứ hạng đúng cho mọi hệ thống.

Một vùng dễ nhưng không tạo lợi ích đáng kể chỉ làm tăng số service. Một vùng có giá trị cao nhưng phụ thuộc sâu vào database hoặc nhiều caller có thể cần chuẩn bị trước thay vì chọn làm bước đầu. Vùng khó và giá trị thấp nên được hoãn hoặc bỏ. Biểu đồ là công cụ ưu tiên, không phải phép tính chính xác: lợi ích và độ khó vẫn là các ước lượng cần được nói rõ căn cứ.

Vị trí trên biểu đồ chỉ là ước lượng ban đầu. Sau một vài bước, nếu Notification dễ hơn dự kiến hoặc Invoicing khó vì schema, hãy vẽ lại và thay đổi kế hoạch. Reprioritization là cách dùng dữ liệu, không phải dấu hiệu nhóm đã lập plan kém.

## 31. Đội chức năng chia silo thường làm thay đổi chậm qua nhiều lần bàn giao

Trong mô hình silo theo chuyên môn, thay đổi có thể lần lượt đi từ phân tích, đội Java, kiểm thử, DBA tới operations. Mỗi nhóm tối ưu phần việc của mình, nhưng hàng đợi và bàn giao giữa các nhóm làm chậm luồng từ ý tưởng tới production; một thay đổi nhỏ còn có thể phải chờ nhiều đội khác nhau.

Một cách tổ chức khác là lập delivery team quanh sản phẩm hoặc capability, tập hợp kỹ năng cần để đưa thay đổi tới người dùng. Operations, DBA và các chuyên gia khác vẫn có thể tồn tại như nhóm hỗ trợ hoặc enabling team: họ cung cấp nền tảng, công cụ, hướng dẫn và self-service thay vì nhận mọi ticket rồi tự làm thay. Đội sản phẩm khi đó tiến gần hơn tới trách nhiệm đầu-cuối và cần có quyền quyết định cùng kỹ năng tương ứng.

Cách tổ chức nên phù hợp với luồng công việc, quy mô và rủi ro thật. Chuyển ownership mà không chuyển quyền, thời gian, công cụ và hướng dẫn chỉ đổi tên người chịu trách nhiệm; đưa mọi chuyên gia vào mọi đội cũng không tự động giải quyết được hàng đợi.

## 32. DevOps không có nghĩa là bỏ người làm vận hành

DevOps thường bị hiểu nhầm là developer phải tự làm tất cả việc operations và không cần chuyên gia vận hành nữa. Phần callout “DevOps Doesn’t Mean NoOps!” ở p82 nhấn mạnh điều ngược lại: DevOps là thay đổi văn hóa để giảm rào cản giữa phát triển và vận hành, tạo sự đồng thuận và hiểu biết chung giữa những người cùng giao phần mềm. Tổ chức vẫn có thể cần operations specialist; vai trò cụ thể phụ thuộc vào công việc và rủi ro.

“Spotify model” là tên người khác gắn cho cách tổ chức được mô tả ở Spotify khoảng năm 2012; Spotify không gọi đó là mô hình của họ và cách làm cũng đổi theo thời gian. Sơ đồ squads, tribes, chapters và guilds là ảnh chụp một bối cảnh, không phải sơ đồ chuẩn để sao chép. Hãy dùng nó để đặt câu hỏi về quyền tự chủ, năng lực dùng chung và dependency, rồi chọn cấu trúc hợp với văn hóa và công việc của mình.

Yêu cầu mọi developer lập tức deploy và trực 24/7 có thể làm người chưa có kinh nghiệm vận hành bị choáng. Nếu muốn đội sở hữu vòng đời đầy đủ, hãy giải thích mục tiêu rồi tăng trách nhiệm từng bước: đào tạo, ghép cặp với người có kinh nghiệm, công cụ an toàn và hỗ trợ khi có sự cố. Có thể đọc thêm *Team Topologies* và *The DevOps Handbook* để tìm hiểu các cách tổ chức và thực hành liên quan.

## 33. Vẽ hiện trạng và trạng thái muốn đến trong một khoảng thời gian hữu hạn

Bắt đầu bằng cách liệt kê các hoạt động để đưa phần mềm tới production rồi đánh dấu ai đang sở hữu từng việc. Figure 2-9 đưa ra một ví dụ: nhóm frontend lo GUI prototyping và frontend development; nhóm backend lo backend development, functional automated testing và môi trường test; operations lo load testing, sự cố 24/7 và production deployment. Đây là bản đồ “as-is” để cả tổ chức thấy các trách nhiệm và điểm bàn giao, không phải khẳng định rằng mọi công ty đều chia đội như vậy.

Tiếp theo, vẽ trạng thái muốn đến trong một khoảng thời gian đủ gần để lập việc cụ thể. Figure 2-10 cho ví dụ sau sáu tháng: frontend và backend delivery hợp thành một delivery team, đội này bổ sung việc cấp môi trường test và xử lý incident trong giờ làm; operations vẫn giữ out-of-hours incident management, load testing và production deployment, đồng thời xây self-service platform. Cách chia là một lựa chọn theo bối cảnh, không phải đích bắt buộc.

Có thể chuyển trách nhiệm theo nấc. Cho đội tự provision môi trường test trước, trong khi operations xây nền tảng self-service và coaching. Khi đội đã có kinh nghiệm, có thể nhận incident ban ngày với operations sẵn sàng hỗ trợ; trực ngoài giờ và production deployment chỉ chuyển khi kỹ năng, quyền hạn và mức hỗ trợ đã phù hợp. Phải tính cả công việc ít thấy như pager cấp một, chẩn đoán sự cố và capacity.

Với mỗi bước, ghi rõ ai nhận việc, cần công cụ hoặc quyền gì, kỹ năng nào còn thiếu, ai hướng dẫn và làm sao biết bước đó đủ an toàn để đi tiếp. Trạng thái đích giúp chọn các thay đổi có thể làm; nó không thay thế việc trao đổi với những người đang trực tiếp thực hiện công việc.

## 34. Lập bản đồ kỹ năng để hỗ trợ học, không dùng để xếp hạng người

Bản đồ kỹ năng giúp đội biết cần học gì để nhận trách nhiệm mới. Trong ví dụ dự án làm lại website *The Guardian*, các developer cùng liệt kê kỹ năng cốt lõi rồi tự đánh giá từ 1 (“chưa biết”) tới 5 (“rất thành thạo”). Mỗi người giữ điểm riêng tư và chỉ chia sẻ với mentor; mục tiêu không phải ép mọi người đạt 5 mà là chọn mục tiêu phát triển và tìm cách hỗ trợ phù hợp.

Figure 2-11 minh họa một bản tự đánh giá cá nhân, so sánh mức hiện tại với mức người đó muốn đạt ở Go, Kubernetes, Lambda, Kafka và PACT testing. Biểu đồ giúp nói chuyện cụ thể về thời gian, cơ hội làm việc thực tế, khóa học, video hay người hướng dẫn. Điểm số là công cụ để người học định hướng, không phải thước đo thành tích hoặc căn cứ xếp hạng nhân viên.

Có thể tổng hợp các câu trả lời đã ẩn danh để thấy khoảng trống ở cấp đội. Figure 2-12 cho thấy đội nói chung muốn cải thiện Kafka, Kubernetes và PACT testing; từ đó có thể mở khóa học nội bộ hoặc đầu tư đào tạo. Một lựa chọn khác là tuyển người có kỹ năng đang thiếu để giải quyết nhu cầu trước mắt, rồi nhờ họ hỗ trợ đồng đội học dần. Không cần mọi cá nhân giỏi như nhau ở mọi kỹ năng; điều cần là cả đội có đủ năng lực để vận hành trách nhiệm mới.

## 35. Đo tiến độ bằng cả số liệu lẫn trải nghiệm của người làm

Chọn số đo theo mục tiêu. Nếu muốn rút ngắn thời gian đưa thay đổi tới người dùng, có thể theo dõi cycle time, số lần deploy và change failure rate. Nếu mục tiêu là xử lý tải lớn hơn, kết quả performance test dưới workload đã xác định sẽ hữu ích hơn. Đừng chọn chỉ số chỉ vì dashboard có sẵn; hãy nói rõ nó đại diện cho kết quả nào và dùng guardrail để nhìn thấy tác động phụ.

Một chỉ số có thể bị tối ưu theo cách làm hỏng kết quả thật. Sách kể trường hợp một vendor được trả tiền theo số ticket đóng; họ đóng cả ticket chưa xử lý xong, khiến người dùng lại phải mở ticket mới. Đếm ticket khi đó trông như tiến bộ nhưng vấn đề vẫn còn. Kiểm tra định nghĩa, chất lượng mẫu, kết quả cho người dùng và cách người tham gia phản ứng với mục tiêu đo.

Cycle time thậm chí có thể xấu đi trong vài tháng đầu khi đội học cách làm mới và năng suất ngắn hạn giảm. Điều này không tự chứng minh migration thất bại, nhưng cũng không cho phép bỏ qua dữ liệu. Làm từng bước nhỏ giúp giới hạn ảnh hưởng xấu và cho đội cơ hội sửa quy trình nhanh hơn.

Số liệu cần đi cùng phản hồi của người làm: họ có cảm thấy được trao quyền và hỗ trợ không, hay đang bị quá tải? Họ có đủ thời gian, người hướng dẫn và kỹ năng để nhận thêm trách nhiệm không? Khi báo cáo lên quản lý, hãy kiểm tra cảm nhận của đội thay vì chỉ đưa biểu đồ. Sách nhấn mạnh ví dụ về ticket không phải chuyện giả định; đo lường có thể đổi hành vi thật của nhà cung cấp và đội ngũ.

## 36. Đặt checkpoint để có thể tiếp tục, đổi hướng hoặc dừng

Checkpoint là khoảng dừng có chủ đích để xem thông tin mới có yêu cầu đổi hướng hay không. Với đội nhỏ, có thể dành phần này trong retrospective; chương trình nhiều đội có thể cần buổi review hằng tháng với người đại diện các nhóm. Nhịp họp cần phù hợp quy mô thay đổi, nhưng không nên để roadmap tiếp tục chỉ vì nó đã được viết ra.

Tại mỗi checkpoint, cùng trả lời bốn câu hỏi:

1. Mục tiêu ban đầu còn quan trọng với doanh nghiệp và người dùng không?
2. Các số đo định lượng đang đi theo hướng nào, và guardrail có bị vi phạm không?
3. Người trực tiếp làm và vận hành đang phản hồi ra sao?
4. Bước kế tiếp nên giữ nguyên, thay đổi hay tạm dừng?

Ghi lại quyết định, bằng chứng và người chịu trách nhiệm rồi quay lại kiểm tra ở checkpoint sau. Đừng đồng nhất “chưa đạt ngay” với “phải bỏ”: một thay đổi có thể cần thời gian để đội học, nhưng phải nhìn thẳng vào dữ liệu và phản hồi.

Cũng cần nhận ra sunk cost fallacy: khi đã bỏ nhiều tiền, thời gian hoặc uy tín chính trị vào một hướng, ta dễ tiếp tục dù bằng chứng cho thấy nó không còn triển vọng. Sách nhắc tới Concorde—dự án vẫn tiếp tục được tài trợ dù khả năng đem lại lợi ích thương mại ngày càng khó tin—để gọi hiện tượng này là “Concorde fallacy”. Chi phí đã phát sinh không làm bước tiếp theo tự nhiên trở nên đáng giá. Hãy so lợi ích và chi phí tương lai của các lựa chọn; đừng tiếp tục chỉ vì đã đi xa, nhưng cũng đừng dừng ở dấu hiệu khó khăn đầu tiên nếu chưa xem xét dữ liệu.

Một migration không nên là giao dịch lớn làm một lần rồi tuyên bố “đã đổi xong”. Hãy chia thay đổi thành những bước nhỏ, đưa service mới vào production để người dùng thực sự sử dụng, rồi học từ ảnh hưởng của từng bước. Cách làm đó giúp sửa sai, quay lại hoặc chọn hướng khác khi điều kiện đổi. Ba câu hỏi khép lại chương là: ta muốn đạt điều gì, đã xem xét lựa chọn thay thế chưa, và sẽ biết thay đổi có hiệu quả bằng cách nào?

Cũng đừng coi cải tiến là một chiến dịch chỉ làm một lần. Hãy đưa những thay đổi có thể quan sát được vào nhịp công việc thường xuyên để đội tiếp tục học và điều chỉnh. Sẵn sàng đổi hướng không có nghĩa là hoàn nguyên ngay khi gặp khó; hãy dùng checkpoint và bằng chứng để phân biệt một trở ngại có thể giải quyết với dấu hiệu cho thấy giả thuyết đã sai.

## 37. Áp dụng vào Billing: từ giả thuyết đến quyết định tiếp theo

**Số liệu dưới đây là ví dụ giả định để minh họa cách suy luận, không phải kết quả thực nghiệm hay con số trong sách.** Tám thay đổi Billing gần nhất mất 16, 14, 20, 12, 18, 15, 11 và 19 ngày lịch từ lúc merge tới production. Sắp xếp lại được 11, 12, 14, 15, 16, 18, 19, 20; median là (15 + 16) / 2 = 15,5 ngày lịch.

Một thay đổi mất 16 ngày có thể được phân rã như sau:

| Bước trong ví dụ | Thời gian |
| --- | ---: |
| Chờ đợt release chung kế tiếp | 10 ngày |
| Chạy integrated regression và sửa va chạm với phần khác | 4 ngày |
| Phê duyệt và triển khai production | 2 ngày |
| **Tổng** | **16 ngày** |

**Giả thuyết:** Billing chờ vì tất cả thay đổi phải theo release train của monolith. **Mục tiêu thử nghiệm:** trong 12 tuần, giảm median thời gian từ merge tới production cho thay đổi chỉ thuộc Billing xuống tối đa 3 ngày lịch, không làm tăng change failure rate hoặc lỗi đối soát giao dịch.

**Thứ tự kiểm tra:** trước tiên đo lại đường đi, thử pipeline và release độc lập cho một module Billing nhưng chưa tách process. Nếu cách đó đạt mục tiêu với guardrail tốt, chưa cần tạo service mới. Nếu code, dữ liệu hoặc quy trình release vẫn buộc Billing phối hợp với monolith, lập domain model, kiểm tra dependency và ước lượng giá trị/độ khó trước khi tách một capability nhỏ.

Nếu extraction được chọn, đặt owner, alert, quyền rollback, kỹ năng trực và dữ liệu đối soát trước khi chuyển traffic thật. Đưa thay đổi vào production, theo dõi nó dưới workload thật và review kết quả. “Billing đã có một service” không phải kết luận; câu hỏi là thời gian chờ có giảm mà độ chính xác và khả năng vận hành vẫn giữ được không.

## 38. Tự kiểm tra: làm sao biết migration giải quyết đúng bottleneck?

**Tình huống:** Sau hai tháng, đội đã tách Billing thành service và tăng số lần deploy. Nhưng median từ lúc product owner đề xuất thay đổi tới khi khách hàng dùng được vẫn là 18 ngày. Review cho thấy phần lớn thời gian tiếp tục nằm ở bước phê duyệt ưu tiên, không phải build hay release.

**Lời giải:** Số lần deploy tăng chưa chứng minh kết quả mong muốn đã đạt. Nút thắt đã dịch chuyển hoặc giả thuyết ban đầu sai. Hãy xem lại goal, tách thời gian chờ backlog khỏi thời gian deploy và trao đổi với người quyết định ưu tiên. Nếu cải thiện quyền tự chủ vẫn có giá trị, có thể giữ service nhưng giải quyết nút thắt mới. Nếu mục tiêu không còn quan trọng hoặc chi phí vận hành tương lai vượt lợi ích, dừng phần migration tiếp theo và cân nhắc gộp lại. Đừng tiếp tục chỉ vì đã đầu tư nhiều vào service; cũng đừng đóng nó chỉ vì một lần đo xấu nếu cần thêm dữ liệu để phân biệt vấn đề nhất thời với xu hướng. Chọn hành động theo bằng chứng mới, không theo số service đã tạo.

## 39. Nguồn và phạm vi

- Sam Newman, *Monolith to Microservices: Evolutionary Patterns to Transform Your Monolith*, Chapter 2 “Planning a Migration”, physical PDF pp.50–91. Đã đọc toàn bộ trang được giao và kiểm tra trực quan Figures 2-1–2-12 cùng chú thích. Nội dung bao gồm mục tiêu và lựa chọn thay thế; điều kiện nên/chưa nên dùng microservices; trade-off; thay đổi tổ chức; migration tăng dần và feedback từ production; tính đảo ngược của quyết định; domain model, Event Storming, ưu tiên boundary; trách nhiệm và kỹ năng của đội; checkpoint, số đo định lượng/định tính, sunk cost và việc sẵn sàng đổi hướng.
  Ở pp.50–57, note giữ lại ví dụ workshop làm microservices chỉ vì cấp trên yêu cầu, quyền tự chủ tại cửa hàng Timpsons, bottleneck trên đường từ ý tưởng tới production, khả năng scale ngang monolith, khác biệt giữa robustness và resilience và sự cố British Airways mà sách dùng để minh họa vai trò của con người.
  Ở pp.58–73, nội dung bao gồm đổi công nghệ, reuse, SnapCI đảo chiều ranh giới, startup/scale-up, phần mềm khách hàng tự cài, Figures 2-1–2-3, stakeholder và Kotter, Test Mercenaries, pilot, incremental migration, production feedback, Type 1/Type 2 và thử nghiệm chi phí thấp. Figure 2-4 được đọc đầy đủ ở p74.
  Ở pp.74–89, note đối chiếu Figure 2-4 và Event Storming; Figures 2-5–2-8 về dependency và xếp hạng ứng viên; silo và enabling team; ví dụ Spotify theo bối cảnh; Figures 2-9–2-12 về bản đồ trách nhiệm, kỹ năng cá nhân/đội, chuyển đổi theo giai đoạn; cách chọn số đo và tránh metric gaming. P89 footnote về vendor gaming được giữ lại.
  Ở pp.90–91, note bao gồm sunk-cost/Concorde fallacy, quyền đổi hướng, ba câu hỏi tổng kết chương, các bước nhỏ thay cho big-bang rewrite và yêu cầu học từ những service đầu tiên trong production. P92 mở Chương 3 nên không thuộc phạm vi này.


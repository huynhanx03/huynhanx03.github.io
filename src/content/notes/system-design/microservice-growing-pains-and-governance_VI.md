---
title: "Khi microservice tăng lên: ownership, hợp đồng và vận hành"
category: "System Design"
tags: ["system-design", "microservices", "governance", "observability", "testing"]
description: "Nhận ra những khó khăn thường xuất hiện khi service và đội ngũ tăng lên; chọn cách quản lý ownership, hợp đồng, báo cáo, kiểm thử, nền tảng và vận hành theo tín hiệu thật."
updated: 2026-11-24
translationKey: "system-design/microservice-growing-pains-and-governance"
draft: false
---

Khi một monolith được tách thành nhiều service, ta có thể giao một phần code độc lập hơn. Đổi lại, một yêu cầu của người dùng có thể đi qua nhiều process, dữ liệu nằm ở nhiều nơi, và mỗi đội chỉ nhìn thấy một phần hệ thống. Cùng một thay đổi vốn chỉ cần một lần build giờ có thể chạm vào API, báo cáo, pipeline kiểm thử, môi trường chạy local và lịch trực.

Chương này nhìn microservice như một núm điều chỉnh, không phải công tắc bật một lần. Nhiều service hơn có thể giúp đội tự quyết và phát hành độc lập hơn, nhưng cũng làm tăng số hợp đồng, luồng dữ liệu, process và khả năng xảy ra lỗi từng phần. Ta sẽ học cách nhận ra tín hiệu của các “growing pains”, rồi chọn cơ chế quản lý vừa đủ cho vấn đề đang có. Đây là bản đồ để nhận biết vấn đề và thời điểm chúng có thể xuất hiện, không phải lời giải trọn vẹn cho từng vấn đề; tác giả nói nhiều chủ đề đã được bàn sâu hơn trong *Building Microservices*.

Nếu cần nền về ranh giới service và deploy độc lập, đọc [ranh giới service và khả năng phát hành độc lập](/vi/notes/system-design/service-boundaries-and-independent-deployment/). Bài [hợp đồng giao tiếp giữa các service](/vi/notes/system-design/service-communication-and-contract-boundaries/) giải thích sâu hơn về contract; [kiểm thử phân tán](/vi/notes/system-design/distributed-testing-and-contract-confidence/), [triển khai và rollback](/vi/notes/system-design/deployment-rollouts-and-rollback-boundaries/) và [observability, SLO và suy luận sự cố](/vi/notes/system-design/observability-slos-and-incident-reasoning/) đi sâu vào các cơ chế riêng.

## 1. Thêm service giống vặn núm, không phải bật công tắc

Microservice không xuất hiện trong một ngày duy nhất. Khi số service tăng, ta có thể nhận thêm quyền tự chủ hoặc khả năng phát hành riêng; cùng lúc đó, các điểm cần phối hợp cũng tăng. Một thay đổi có thể đụng đến consumer khác, một lần gọi mới thêm một nơi có thể timeout, và một tiến trình mới phải được cấu hình, quan sát, cấp quyền rồi trực vận hành.

Vì vậy, câu hỏi không chỉ là “có nên dùng microservice không?”. Còn phải hỏi hệ thống đang ở mức nào, khó khăn nào đã xuất hiện, và đội có năng lực xử lý chi phí phát sinh chưa. Tăng thêm service không tự động tạo ra lợi ích nếu quy trình, ownership và công cụ vẫn giả định rằng toàn hệ thống là một ứng dụng.

## 2. Số service là tín hiệu gần đúng, không phải mốc trưởng thành

Hình 5-1 trong sách xếp một số vấn đề theo các dải khoảng 2–10, 10–50 và trên 50 service. Tác giả nói rõ đây là sơ đồ kinh nghiệm, không phải thống kê dự đoán chính xác. “Số service” ở đây chủ yếu là số service logic; một service có thể chạy nhiều instance.

Cụ thể, hình đặt **breaking changes** và **reporting** ở dải 2–10 service, thường do một hoặc vài đội phụ trách; **ownership at scale**, **developer experience** và việc phải vận hành quá nhiều thứ ở dải 10–50; còn tối ưu toàn cục so với cục bộ và service mồ côi xuất hiện ở dải trên 50 service, cùng nhiều đội hoặc developer hơn. Robustness/resiliency và monitoring/troubleshooting được vẽ như áp lực kéo dài qua nhiều mức tăng trưởng, không chờ tới một con số cố định.

Thời điểm vấn đề xuất hiện còn phụ thuộc độ phức tạp của tương tác, quy mô tổ chức, lựa chọn công nghệ, latency và yêu cầu uptime. Coupling có thể làm vấn đề đến sớm hơn: hai service gọi lẫn nhau dày đặc có thể khó kiểm thử và lần dấu hơn nhiều service có ranh giới rõ. Hãy dùng các dải đó như lời nhắc để tìm tín hiệu, không dùng chúng làm ngưỡng bắt buộc phải mua Kubernetes, lập một platform team hay đổi cách tổ chức.

## 3. Ownership ở đây là quyền thay đổi code

Chương này bàn chủ yếu về ownership của code: ai được sửa service và ai quyết định thay đổi đó có phù hợp hay không. Đây không đồng nghĩa với quyền triển khai, trực hỗ trợ đầu tiên hay trách nhiệm on-call; những trách nhiệm vận hành đó cũng cần được xác định nhưng là câu hỏi riêng.

Nếu một service có hàng chục consumer và không rõ ai xem xét thay đổi, một dòng code tưởng như cục bộ có thể làm hỏng cả luồng kinh doanh. Một owner rõ giúp biết ai giữ hợp đồng, ai trả lời khi có câu hỏi và ai phải đưa thay đổi vào đúng hướng kiến trúc.

## 4. Ba cách tổ chức code ownership

Ba kiểu ownership giúp ta gọi tên cách đội đang làm việc:

| Kiểu | Ai có thể thay đổi code? | Cách điều phối thường gặp |
|---|---|---|
| Strong ownership | Owner quyết định; người ngoài gửi đề xuất để owner xem xét | Pull request hoặc quy trình review có chủ sở hữu |
| Weak ownership | Nhiều người có thể sửa; người sửa được kỳ vọng trao đổi với owner | Trao đổi trước, review theo thỏa thuận của đội |
| Collective ownership | Không có owner riêng; mọi người có thể sửa mọi phần | Cần hiểu biết chung đủ mạnh để tự phối hợp |

Tên gọi không cho biết mô hình nào tốt nhất. Điều quan trọng là mô hình có khớp số người, mức phân tán, tốc độ thay đổi và khả năng cùng hiểu kiến trúc hay không.

## 5. Collective ownership mất hiệu quả khi hiểu biết chung không theo kịp

Một nhóm nhỏ, cùng địa điểm và thường xuyên trao đổi có thể duy trì collective ownership vì mọi người biết phần nào đang thay đổi và vì sao. Tác giả nói mô hình này vẫn có thể phù hợp với một nhóm khoảng 20 developer cùng chỗ; con số là kinh nghiệm của ông, không phải giới hạn cứng. Khi số người tăng nhanh hoặc các đội ở nhiều nơi, đồng thuận về “thay đổi tốt” khó hình thành hơn. Người mới cũng khó biết service nào được phép gọi, dữ liệu nào không nên mở ra và hướng kỹ thuật nào đã thống nhất.

Sách kể về một công ty fintech tăng từ khoảng 30–40 lập trình viên lên hơn 100 nhưng không xác định trách nhiệm từng phần. Các nhóm tùy tiện mở dữ liệu và thêm lời gọi point-to-point, khiến hệ thống thành một distributed monolith rối chằng chịt. Một developer gọi kiến trúc đó là **colander architecture**: cái colander là chiếc rổ nhiều lỗ dùng để chắt mì; mỗi thay đổi lại “đục thêm một lỗ” bằng cách mở dữ liệu hoặc nối thêm lời gọi trực tiếp. Tác giả nhấn mạnh kiểu rối này thường khó gỡ hơn trong hệ phân tán vì chi phí tách các mối nối cao hơn trong một monolith. Đây là câu chuyện được kể lại, không phải một ngưỡng người áp dụng cho mọi tổ chức.

## 6. Strong ownership có thể kết hợp với quyền tự chủ của đội

Ở tổ chức nhiều đội, mỗi đội có thể chịu trách nhiệm rõ cho một nhóm service và domain. Trong phạm vi đội, thành viên vẫn có thể cùng sửa code; ranh giới strong ownership chủ yếu giúp những thay đổi từ bên ngoài có nơi review và có người giữ hướng phát triển. Tác giả quan sát rằng strong ownership thường xuất hiện ở tổ chức microservice lớn, nhiều đội và hơn 100 developer; đó là kinh nghiệm quan sát, không phải mốc bắt buộc.

Đội sở hữu capability gần với một phần sản phẩm có thể tích lũy kiến thức domain và tập trung vào người dùng của phần đó. Product owner hoặc chuyên gia domain tham gia cùng đội giúp quyết định kỹ thuật bám vào kết quả kinh doanh. Ownership rõ không có nghĩa chỉ một người được sửa code; nó có nghĩa trách nhiệm không biến mất giữa các nhóm. Chương 11 của *Building Microservices* nối điều này với isolation: khi một service có thể gặp sự cố mà ít kéo theo service khác, ranh giới kỹ thuật giảm số phối hợp bắt buộc giữa các owner. Quyền tự chủ vẫn cần contract rõ, quyền vận hành thật và xử lý dependency có chủ đích; tách service nhưng còn dùng chung một failure domain lớn không tạo ra isolation như mong đợi.

## 7. Service luôn có contract, kể cả khi chưa viết thành tài liệu

Một service tiêu thụ chức năng của service khác hoặc công bố chức năng cho consumer. Mối quan hệ đó tạo thành contract: payload, phương thức gọi, nhưng cũng cả hành vi được mong đợi. Consumer có thể phụ thuộc vào thứ tự kết quả, xử lý lỗi, cách phân trang hoặc ý nghĩa của một trạng thái dù nhóm cung cấp chưa ghi điều đó ra.

Dấu hiệu contract đang bị phá là production outage ngay sau deploy hoặc các đội thường xuyên phải release lock-step để producer và consumer đổi cùng lúc. Outage sau release cho thấy thay đổi không tương thích chưa được phát hiện đủ sớm; nếu không thể rollback nhanh, sự cố có thể gây hậu quả nghiêm trọng. Lỗi thường lộ ra sớm, trừ khi phần contract bị đổi ít được dùng. Một lần release phối hợp trong cùng đội đôi khi hợp lý; nếu nhiều đội luôn phải chờ nhau, khả năng phát hành độc lập đã suy yếu. Sách cảnh báo rằng khi số consumer tăng mà tổ chức không có cách quản lý contract có chủ đích, chi phí lỗi sẽ lớn đến mức microservice khó duy trì.

## 8. Breaking change có thể là cấu trúc hoặc ngữ nghĩa

Thay một field từ số nguyên thành chuỗi là lỗi cấu trúc rõ ràng. Nhưng giữ nguyên kiểu mà đổi ý nghĩa từ “tổng tiền trước thuế” thành “tổng tiền sau thuế” cũng phá contract, dù schema vẫn hợp lệ. Tương tự, API vẫn trả HTTP 200 nhưng chuyển một trạng thái đơn hàng sang trạng thái sai cũng là thay đổi hành vi.

Lỗi cấu trúc có thể được phát hiện bằng kiểm tra schema. Sách minh họa bằng method `calculate` vốn nhận hai số nguyên rồi đổi thành chỉ nhận một số: contract đã đổi dù mục đích nghiệp vụ có thể vẫn giống nhau. Lỗi ngữ nghĩa khó thấy hơn: method vẫn nhận hai số nguyên nhưng bản mới nhân chúng thay vì cộng như trước. Consumer có thể nhận đúng kiểu dữ liệu mà vẫn nhận sai kết quả. Vì vậy, lỗi ngữ nghĩa cần kiểm thử hành vi theo expectation của consumer; chỉ kiểm tra payload có đủ field chưa là chưa đủ.

## 9. Làm thay đổi contract lộ rõ trước khi deploy

Schema tường minh giúp người sửa thấy rằng mình đang đổi interface bên ngoài. Ví dụ, nếu developer phải sửa file schema bằng tay, thay đổi contract trở thành một bước nhìn thấy được trong review và có thể khiến họ dừng lại để kiểm tra consumer. Schema chính thức cũng có thể được kiểm tra tự động; sách nêu `protolock` như ví dụ lịch sử về việc chặn thay đổi không tương thích trong Protocol Buffers. Tác giả cảnh báo rằng serialization hoặc schema được sinh “tự động” từ code đôi khi che mất thời điểm contract bên ngoài đổi, nên có lúc việc viết interface rõ ràng bằng tay đáng cân nhắc.

Sách xuất bản năm 2020 và ghi nhận rằng JSON Schema khi ấy hiếm được dùng trong thực tế dù về lý thuyết có thể mô tả cấu trúc JSON. Đây là nhận xét theo bối cảnh thời điểm xuất bản, không phải mô tả mức độ sử dụng ngày nay. Tác giả cũng lưu ý một số định dạng serialization có schema có thể giải mã nhanh hơn nhờ kiểu dữ liệu tường minh. Dù chọn định dạng nào, schema chỉ phát hiện được một phần thay đổi cấu trúc; nó không tự bảo vệ ý nghĩa nghiệp vụ, nên vẫn cần kiểm thử hành vi.

## 10. Mở rộng contract trước khi xóa phần cũ

Nếu có thể, thêm method, resource, field hoặc topic mới để phục vụ chức năng mới trong khi vẫn hỗ trợ cách gọi cũ. Consumer chuyển dần sang hợp đồng mới; khi đã xác nhận không còn consumer nào dùng đường cũ, đội mới gỡ phần tương thích đó.

Đổi lại, producer phải mang code cũ lâu hơn và biết khi nào có thể xóa. Nhưng thời gian duy trì hai cách gọi thường ít tốn kém hơn một lần deploy đồng thời nhiều service hoặc một outage do consumer chưa sẵn sàng.

## 11. Breaking change có chủ đích vẫn cần thời gian chuyển đổi

Đôi khi thay đổi tương thích ngược làm API phức tạp quá mức hoặc không thể biểu đạt nghiệp vụ mới. Khi đó, đội cần thông báo, cho consumer thời gian chuyển, theo dõi ai vẫn dùng contract cũ và đặt tiêu chí kết thúc phiên bản cũ.

Chi phí tăng theo số consumer và mức độc lập giữa các đội. Một producer dùng trong nội bộ một đội dễ điều phối hơn interface đã công bố cho đối tác bên ngoài. Hãy coi consumer như khách hàng của service: nói rõ họ cần đổi gì, khi nào, và hỏi liệu lịch chuyển có phù hợp với họ không.

## 12. Chạy hai build giữ contract riêng có chi phí vận hành

Hình 5-2 minh họa chạy đồng thời hai build của Notifications: mỗi build expose một endpoint không tương thích để consumer chọn phiên bản phù hợp; hai build dùng chung database để dữ liệu nhất quán giữa các instance. Cách này cần thêm hạ tầng, giữ dữ liệu tương thích giữa các phiên bản và có thể phải sửa bug ở nhiều nhánh code.

Cách này hợp lý hơn khi khoảng cùng tồn tại ngắn và có ngày kết thúc. Nếu nhiều phiên bản chạy lâu dài, đội phải nhớ vá bảo mật, quan sát, backup và xử lý sự cố cho từng bản. Hai service version tồn tại không chỉ là hai URL.

## 13. Một build phục vụ hai contract chuyển độ phức tạp vào code

Hình 5-3 minh họa cách tác giả ưu tiên: chỉ chạy một build của service nhưng hỗ trợ cả contract cũ và mới, chẳng hạn expose hai API trên các port khác nhau. Đội tránh nhân đôi hạ tầng và nhánh code, đổi lại implementation phải giữ và kiểm thử cả hai hành vi.

Tác giả kể đã gặp đội hỗ trợ từ ba contract cũ trở lên trong cùng service suốt nhiều năm vì consumer bên ngoài không thể đổi. Đây là tình huống không dễ chịu, nhưng khi consumer thực sự không thể chuyển, ông vẫn xem một build hỗ trợ nhiều contract là lựa chọn tốt hơn nhiều build chạy dai dẳng. Muốn việc này không thành gánh nặng vô chủ, cần biết ai còn dùng contract cũ, lý do chưa chuyển và điều kiện để có thể nghỉ hỗ trợ.

## 14. Thường xuyên phải lock-step release là một tín hiệu kiến trúc

Khi consumer và producer cùng thuộc một đội, release đồng thời đôi lúc dễ điều phối vì đội nắm cả hai phía; tác giả vẫn khuyên không biến lock-step thành thói quen. Service càng được dùng rộng, chi phí thay đổi càng tăng. Đội có thể linh hoạt hơn với contract nội bộ của mình, nhưng breaking API công khai cho tổ chức bên ngoài thường gây nhiều phiền toái. Hãy nói chuyện với những người vận hành consumer và đối xử với họ như khách hàng của service.

Trong phần “Get This Sorted—Fast!”, tác giả cảnh báo rằng một tổ chức microservice phải dần loại bỏ phần lớn breaking change vô tình và có quy trình quản lý thay đổi có chủ đích. Nếu không, tác động tích lũy có thể khiến kiến trúc microservice không còn bền vững. Đây là lập luận nhấn mạnh mức độ nghiêm trọng của contract, không phải lời hứa rằng có thể loại bỏ tuyệt đối mọi lỗi tương thích.

Hãy tìm nguyên nhân: contract có thay đổi ngầm không, producer có thể giữ tương thích không, consumer nào chưa được biết tới, hay test nào đang phát hiện lỗi quá muộn? Đừng chỉ lập lịch release chính xác hơn rồi gọi đó là giải pháp.

## 15. Tách schema làm nhu cầu báo cáo khó hơn

Trong monolith, stakeholder có thể chạy truy vấn SQL, thường là các phép join lớn, trực tiếp lên database hoặc read replica vì mọi dữ liệu cùng nằm trong một schema. Khi schema ấy được tách theo service, nhu cầu báo cáo không biến mất nhưng cách truy cập cũ không còn dùng được. Đây có thể là một growing pain xuất hiện khá sớm: nhóm đôi khi chỉ nhận ra giữa chừng quá trình tách database rằng báo cáo của stakeholder đã bị ảnh hưởng. Vì nhu cầu này nằm ngoài luồng phát triển và bảo trì ứng dụng thường ngày, nó dễ bị bỏ sót.

Hình 5-4 minh họa reporting tools đọc read replica cùng schema với primary database; dữ liệu được sao chép bất đồng bộ. Cách này tránh để truy vấn báo cáo chạy trực tiếp trên primary, nhưng bản replica có thể chưa thấy các cập nhật mới nhất. Nếu tổ chức đã có data warehouse hoặc data lake riêng, có thể mở rộng pipeline đang tồn tại. Nếu stakeholder quen dùng SQL trực tiếp, toolchain cũ và schema cũ, đội có thể cần giữ một giao diện báo cáo gần với cấu trúc trước khi tách. Hãy hỏi họ cần dữ liệu nào, mới đến mức nào và ai sẽ vận hành phần báo cáo. Đừng mặc định đây là việc phụ chỉ vì nó nằm ngoài luồng deploy của ứng dụng.

## 16. Reporting store tách workload phân tích khỏi database giao dịch

Hình 5-5 minh họa một reporting database riêng nhận dữ liệu từ các service. Nó cho phép consumer truy vấn dữ liệu tổng hợp mà không phụ thuộc trực tiếp vào schema nội bộ của từng service, đồng thời tách workload phân tích khỏi transaction của ứng dụng. Schema reporting có thể giữ dạng gần với cấu trúc cũ nếu người dùng hiện tại phụ thuộc vào nó; đội cũng có thể thiết kế nó riêng theo nhu cầu phân tích.

Database này là một projection phục vụ đọc; nó không nên trở thành nơi service sửa dữ liệu nghiệp vụ. Nếu báo cáo bắt đầu được dùng để ra quyết định tức thời trong transaction, freshness và quyền sở hữu của projection cần được đánh giá lại.

Trong ví dụ khác ở Chương 11 *Building Microservices*, service Accounts vừa quản lý tài khoản tài chính vừa cung cấp truy vấn báo cáo. Truy vấn tạo tải đáng kể nhưng ít critical hơn việc ghi sổ tài chính. Tách capability báo cáo sang Accounts Reporting có thể giảm cạnh tranh tài nguyên với luồng giao dịch và cho phép đặt mức resilience/capacity phù hợp với từng loại việc. Đổi lại, nhóm phải quyết định dữ liệu báo cáo đến từ đâu, trễ bao lâu được chấp nhận, ai sở hữu interface và làm gì khi phần báo cáo ngừng hoạt động. Đây là ví dụ để phân biệt mức criticality của workload, không phải lý do tự động tách mọi truy vấn thành service riêng.

## 17. Đưa dữ liệu vào báo cáo bằng một pipeline có hợp đồng

Không có một cách nạp dữ liệu duy nhất. Sách nêu CDC, view dựng schema tổng hợp từ nhiều database, code của service tự sao chép dữ liệu, hoặc component trung gian nghe event từ các service upstream. Mỗi cách khác nhau về độ trễ, mức phụ thuộc vào schema nguồn, khả năng sửa dữ liệu và công việc vận hành. CDC bám vào log giao dịch; event có thể diễn đạt ý nghĩa nghiệp vụ; view giảm sao chép nhưng có thể giữ coupling tới database nguồn. Tác giả dẫn sang Chương 5 của *Building Microservices* để bàn sâu hơn về bài toán reporting.

Hãy công bố reporting schema như một interface: ai sở hữu, field có ý nghĩa gì, cập nhật theo lịch nào, và consumer chấp nhận dữ liệu trễ bao lâu. Một báo cáo tổng hợp không đồng nghĩa với một bản sao luôn đồng bộ tức thời.

## 18. Monitoring kiểu “ứng dụng lên hoặc xuống” không đủ cho hệ phân tán

Một monolith có ít process nên trạng thái “up/down” đôi khi phản ánh được phần lớn hệ thống. Với nhiều service, một instance có thể hỏng trong khi instance khác vẫn chạy; một loại service có thể chậm; hoặc một luồng người dùng có thể thất bại dù mọi health check đều xanh.

Khó đoán chính xác lúc nào cách monitoring cũ sẽ không còn đủ. Vấn đề có thể lộ ra trong lần đầu production gặp lỗi, hoặc sớm hơn khi developer và tester không tìm được nguyên nhân. Đội có vài service cũng có thể vướng; đội khác chưa gặp cho đến khi có 20 service trở lên. Những dấu hiệu cụ thể là sự cố production không giải thích được, alert bật dù hệ thống trông vẫn khỏe, và đội không trả lời chắc chắn được câu hỏi “Mọi thứ có ổn không?”. Vì thời điểm không chắc chắn, tác giả khuyên nên chuẩn bị một số cải thiện cơ bản từ sớm.

Câu hỏi vận hành chuyển từ “process còn sống không?” sang “hành vi nào đang hỏng, ai bị ảnh hưởng và có cần đánh thức người trực không?”. CPU 100% trên một instance không nhất thiết có mức độ khẩn cấp như mọi lần thanh toán đều timeout. Alert cần gắn với tác động và khả năng hành động.

## 19. Gom log giúp tìm kiếm qua nhiều process

Khi process sống ngắn và chạy trên nhiều máy, SSH từng máy để tìm log không còn đủ. Log aggregation thu thập log về nơi có thể tìm kiếm tập trung, dựng alert hoặc ghép các sự kiện đến từ một luồng. ELK và Humio là các ví dụ được sách nhắc trong thời điểm xuất bản; chúng minh họa loại công cụ, không phải đề xuất sản phẩm hiện hành.

Tác giả khuyên nên làm nền tảng gom log từ sớm, thậm chí trước khi bắt đầu kiến trúc microservice. Theo ông, nó hữu ích ngay khi số process còn ít và là phép thử xem tổ chức có thể thay đổi cách vận hành hay không; nếu ngay cả việc này cũng quá khó, đội nên cân nhắc liệu đã sẵn sàng cho chi phí của microservice chưa. ELK stack (Elasticsearch, Logstash hoặc Fluentd, và Kibana) cùng Humio là ví dụ tại thời điểm sách xuất bản; Humio là lựa chọn cá nhân của tác giả, không phải khuyến nghị hiện hành. Đây là quan điểm có điều kiện theo kinh nghiệm của ông, không phải ngưỡng phổ quát.

## 20. Correlation ID nối log của một request qua nhiều service

Tạo một correlation ID khi request đi vào hệ thống — chẳng hạn ở API gateway hoặc service mesh — rồi truyền nó qua từng service, chẳng hạn trong HTTP header hoặc payload của message. Mỗi service ghi ID đó vào một field thống nhất trong log. Khi người dùng báo lỗi, đội có thể tìm các log mang cùng ID thay vì đọc từng service trong cô lập. Hình 5-6 minh họa ID đi từ API gateway sang Invoicing rồi Notification.

ID cần được tạo và truyền theo một quy tắc thống nhất; nếu một service quên ghi hoặc đổi ID, đường truy vết bị đứt. ID chỉ giúp gom sự kiện cùng luồng, không tự cho biết thời gian đã tiêu ở service nào và cũng không nên chứa dữ liệu nhạy cảm của người dùng.

Tác giả cũng nhắc correlation ID có thể được dùng để quản lý Saga, như phần trước của sách đã bàn. Trong trường hợp đó, ID giúp liên kết các log và sự kiện của cùng một quy trình; bản thân nó không thay thế cách điều phối các bước nghiệp vụ.

## 21. Distributed tracing trả lời câu hỏi về thời gian

Log aggregation thường nhận log theo lô; correlation ID giúp gom log nhưng không đủ để đo chính xác từng đoạn trong chuỗi lời gọi. Distributed tracing — được minh họa bằng Jaeger trong Figure 5-7 — biểu diễn các operation liên quan thành spans, cho thấy lời gọi nào bắt đầu, kết thúc, mất bao lâu và nhánh nào kéo dài toàn luồng. Tác giả khuyên cân nhắc tracing sớm hơn khi ứng dụng nhạy với latency. Service mesh có thể xử lý một phần tracing ở các lời gọi vào/ra, nhưng không nhất thiết biết những gì diễn ra bên trong một service.

Nếu đã truyền correlation ID thống nhất, việc đẩy trace từ các điểm trong service stack sang công cụ tracing sau này sẽ dễ hơn. Khi cần thấy các bước xử lý bên trong một request, đội vẫn có thể phải thêm instrumentation trong code.

## 22. Synthetic transaction kiểm tra luồng production bằng một người dùng giả

Kiểm thử tự động trước deploy không chứng minh luồng vẫn hoạt động sau khi service khác hoặc môi trường đổi. Synthetic transaction tạo hành vi người dùng giả định theo lịch: đăng ký tài khoản thử, xác thực tích hợp, tạo một bản ghi kiểm thử rồi báo nếu kết quả mong đợi không xuất hiện.

Một ví dụ trong sách là Atomist dùng tài khoản GitHub và Slack do công ty kiểm soát để diễn tập onboarding; các lỗi như rate limit được phát hiện trước khi ảnh hưởng người dùng thật. Tài khoản và dữ liệu phải do đội kiểm soát, có cách dọn dẹp và không kích hoạt tác động thật. Sách cũng kể về một công ty vô tình đặt 200 máy giặt đến văn phòng vì test order đi qua hệ thống fulfillment thật. Nếu không thể cô lập side effect, đừng dùng hành vi đó làm synthetic test production.

## 23. Observability giúp hỏi những câu chưa biết trước

Monitoring truyền thống bắt đầu bằng việc dự đoán lỗi: disk đầy, instance chết, latency tăng. Trong hệ thống phức tạp, ta không thể liệt kê hết mọi cách lỗi có thể xuất hiện. Sau sự cố, có thể cần hỏi câu mà khi thiết kế log ta chưa nghĩ tới.

Vì thế dữ liệu log, metric và trace cần dễ truy vấn trong cùng ngữ cảnh. Mục tiêu không chỉ là phát alert đã biết mà còn giúp dừng ảnh hưởng, hỏi những câu chưa dự đoán trước và dùng bằng chứng thật để sửa hệ thống. Tác giả giới thiệu *Distributed Systems Observability* của Cindy Sridharan như tài liệu đọc thêm (footnote 2). Observability không có nghĩa thu mọi dữ liệu vô hạn; cần giữ những chiều dữ liệu có thể truy vấn và điều tra được.

## 24. Local developer experience có giới hạn tài nguyên

Khi số service hoặc lượng tài nguyên mỗi service cần tăng, build và chạy chương trình trên máy cá nhân có thể chậm dần. Developer đôi khi xin máy mạnh hơn; cách đó có thể giúp trong ngắn hạn, nhưng chỉ mua thêm thời gian nếu hệ thống vẫn tiếp tục phình ra. Tác giả lưu ý đội dùng Go, Node hoặc Python có thể chạy nhiều service local hơn trước khi chạm giới hạn tài nguyên so với đội dùng JVM. Ông ước tính laptop của mình chạy được khoảng bốn hoặc năm service JVM riêng biệt, nhưng khó chạy mười hay hai mươi. Đây là nhận xét theo môi trường của tác giả, không phải con số giới hạn áp dụng cho mọi máy.

Nếu đội phải chuyển qua nhiều service để hoàn thành một thay đổi, họ có thể cần chạy nhiều thứ hơn. Đội sở hữu một số service rõ thường có động lực tạo stub cho service ngoài phạm vi, trong khi mô hình collective ownership rộng có thể khiến mọi người muốn chạy nhiều phần hơn để thử thay đổi.

## 25. Stub, môi trường từ xa và cách kết hợp

Stub thay service ngoài phạm vi bằng một phản hồi có kiểm soát, giúp đội chạy luồng của mình mà không dựng toàn hệ thống. Stub cần thể hiện các trường hợp có ý nghĩa như timeout hoặc lỗi, nếu không test sẽ tạo cảm giác an toàn sai.

Ta có thể thay service không muốn chạy bằng stub hoặc trỏ lời gọi tới một instance đang chạy ở nơi khác. Môi trường hoàn toàn từ xa cho phép dùng hạ tầng mạnh hơn, nhưng phụ thuộc kết nối mạng—điều có thể gây khó cho người làm việc từ xa hoặc thường xuyên di chuyển—và có thể làm phản hồi chậm vì phải deploy từ xa mới thấy kết quả. Nó cũng có thể làm tài nguyên và chi phí của môi trường developer tăng mạnh. Telepresence là ví dụ trong sách về workflow kết hợp cho Kubernetes: service đang sửa chạy local, còn lời gọi tới service khác được proxy tới cluster từ xa. Azure Functions được nêu như ví dụ chạy function local nhưng kết nối tới cloud resources ở xa. Đây là ví dụ tại thời điểm sách xuất bản, không phải đánh giá sản phẩm hiện nay. Dù dùng cách nào, đội vẫn cần đo trải nghiệm developer và liên tục đầu tư để giữ vòng phản hồi nhanh khi số service tăng.

## 26. Desired state quan trọng khi số process vượt quá khả năng quản lý tay

Mỗi service instance cần biết phải chạy ở đâu, bao nhiêu bản, cấu hình nào và cách thay thế khi nó chết. Desired-state management cho phép khai báo trạng thái mong muốn rồi để platform liên tục đưa fleet về trạng thái đó.

Với vài process, runbook hoặc công cụ cấu hình hiện có có thể đủ. Nhưng khi có hàng chục hay hàng trăm service, mỗi service lại cần số lượng và vị trí instance khác nhau, việc giữ đúng desired state bằng thao tác tay khó mở rộng. Tỷ lệ thời gian dành cho deploy và xử lý sự cố deploy tăng lên; lỗi thao tác trong hệ phân tán còn có thể gây hậu quả khó dự đoán. Khi fleet lớn hơn, đội có thể phải tăng người vận hành hoặc để delivery team dành ngày càng nhiều thời gian cho vận hành. Chef và Puppet là ví dụ về công cụ quản lý cấu hình truyền thống mà tác giả cho rằng có thể không còn phù hợp ở quy mô này. Tự động hóa và self-service nên giải quyết gánh nặng đã xuất hiện, chứ không phải mục tiêu tự thân.

## 27. Kubernetes giải quyết một lớp vấn đề, không phải điều kiện để bắt đầu

Ở thời điểm sách xuất bản, Kubernetes đã nổi lên như lựa chọn hàng đầu để tự động hóa việc triển khai và giữ desired state cho microservice. Nó yêu cầu container hóa; đổi lại, có thể quản lý instance trên nhiều máy để tăng khả năng mở rộng, độ bền trước sự cố và khả năng phục vụ tải—miễn là hạ tầng có đủ tài nguyên. Bản Kubernetes nguyên bản không nhất thiết thân thiện với developer. Sách nêu OpenShift của Red Hat như một bản đóng gói bổ sung công cụ cho môi trường doanh nghiệp, chẳng hạn identity và access management, cùng các lớp trừu tượng đơn giản hơn cho developer. Các dịch vụ Kubernetes được quản lý trên public cloud là lựa chọn khác. Tác giả vẫn cảnh báo không nên xem Kubernetes là điều kiện bắt buộc của microservice.

Nếu đội chỉ có năm service và công cụ hiện tại vẫn xử lý tốt, nền tảng container orchestration có thể tạo thêm độ phức tạp mà chưa mang lại lợi ích tương xứng. Hãy chuyển khi deploy, cấu hình và duy trì fleet bắt đầu làm đội chậm hoặc gây lỗi lặp lại, thay vì dùng Kubernetes chỉ vì nhiều tổ chức khác đã dùng.

## 28. FaaS có thể giảm vận hành nhưng mang giới hạn riêng

Function-as-a-Service (FaaS) là một dạng serverless: đội tập trung vào code, còn nền tảng quản lý phần lớn runtime và scale. Với tổ chức đã dùng public cloud, tác giả đề xuất cách nghĩ serverless-first: thử serverless trước rồi chọn giải pháp khác nếu workload không phù hợp giới hạn của nó.

Đây là quan điểm của tác giả, không phải định luật kiến trúc hay đánh giá cập nhật cho từng nhà cung cấp. AWS và Azure được nhắc như ví dụ về public cloud cung cấp nhiều lựa chọn triển khai. Cần cân nhắc giới hạn runtime, thời gian chạy, mạng, quan sát, cold start, chi phí và khả năng kiểm soát. Đừng thay sự phức tạp của Kubernetes bằng giả định rằng serverless không có chi phí vận hành.

## 29. End-to-end test cho nhiều service vừa tăng độ tin cậy vừa tăng chi phí

Test càng chạy qua nhiều chức năng thì càng chứng minh được nhiều phần phối hợp. Nhưng phạm vi rộng làm test lâu, cấu hình môi trường phức tạp và khó biết phần nào hỏng khi test thất bại. Test toàn user journey vẫn hữu ích vì mô phỏng cách người dùng dùng hệ thống; không nên xóa chúng chỉ vì chúng khó.

Trong microservice, test thường phải deploy và cấu hình nhiều service; vì vậy nó phụ thuộc vào nhiều instance, network và bước triển khai ngoài quyền kiểm soát của nhóm viết test hơn so với một ứng dụng nguyên khối. Test có thể hỏng do instance chết, network timeout hoặc môi trường test deploy sai thay vì code sai. Đây là false negative: test báo lỗi dù hành vi code cần kiểm tra không phải nguyên nhân. Khi suite chạy lâu hơn, nhiều team có thể thêm kịch bản “cho chắc” vì không biết điều gì đã được kiểm tra; số lần lỗi không liên quan tới code tăng và developer bắt đầu rerun cho tới khi xanh. Khi đó, test vừa tốn thời gian vừa mất dần độ tin cậy, thậm chí tạo áp lực phải tăng tester hoặc lập một nhóm test riêng.

## 30. Giữ test cross-service trong phạm vi đội có thể sở hữu

Một đội có thể giữ một số test luồng qua các service mà đội đó quản lý. Thành viên biết kịch bản nào được bao phủ, chạy và debug được, và có trách nhiệm sửa khi test hỏng. Khi test vượt qua nhiều team, việc xác định ai phải bảo trì, môi trường nào phải chạy và lỗi nằm ở đâu khó hơn.

Không có nghĩa mọi test phải nằm trong một team duy nhất hoặc hệ thống không cần end-to-end test. Hãy giữ một số luồng quan trọng để xác nhận hành vi thực, rồi tránh tạo nhiều bản test lớn “cho chắc” nhưng không có owner.

## 31. Consumer-driven contract kiểm tra kỳ vọng giữa producer và consumer

Consumer-driven contract (CDC) để consumer mô tả kỳ vọng của mình bằng một test thực thi được. Khi producer thay đổi, test đó giúp phát hiện nếu service không còn đáp ứng cách consumer đang dùng. Các consumer khác nhau có thể đặt kỳ vọng khác nhau; producer nhìn thấy nhu cầu thật thay vì đoán.

CDC đặc biệt hữu ích để bắt lỗi phá vỡ contract ngoài ý muốn và cho producer thấy nhu cầu khác nhau của từng consumer. Pact là ví dụ tooling nổi bật trong sách. Tác giả ghi nhận một số đội áp dụng thành công, trong khi đội khác gặp khó; ông đánh giá ý tưởng này có cơ sở nhưng vẫn chưa được dùng đủ rộng để giải quyết một vấn đề khó. CDC không chứng minh toàn user journey hoạt động với deployment, database và network production. Hãy dùng nó để giảm test tích hợp qua nhiều team, không tuyên bố đã thay thế mọi test end-to-end.

## 32. Progressive delivery giới hạn ảnh hưởng trước khi mở rộng rollout

Thay vì phát hành cùng lúc cho mọi người, progressive delivery tăng dần nhóm người dùng nhận phiên bản mới. Canary là một cách làm: nếu các chỉ số được chọn còn trong ngưỡng, tiếp tục rollout; nếu lỗi rate hoặc latency p95 vượt mức, dừng hoặc rollback.

Sách lấy Netflix và Spinnaker làm ví dụ cho automated release remediation. Đội có thể đặt ngưỡng cho latency p95 và error rate rồi chỉ tiếp tục rollout khi các chỉ số còn trong giới hạn; nếu không, automation có thể rollback để đội điều tra. Ngưỡng cần phản ánh hành vi quan trọng và tránh phản ứng với nhiễu ngắn hạn. Progressive delivery bổ sung cho kiểm thử: nó giảm blast radius khi lỗi vẫn lọt vào production, không chứng minh code đã đúng trước deploy. Ngay cả khi chưa tự động hóa được rollback, rollout có kiểm soát bằng tay vẫn an toàn hơn phát hành cùng lúc cho tất cả người dùng.

## 33. Vòng phản hồi chất lượng cần được điều chỉnh liên tục

Không có bộ test hoàn hảo được thiết kế một lần rồi giữ mãi. Khi defect xuất hiện ở một ranh giới chưa được kiểm tra, thêm test có thể tăng an toàn. Khi nhiều test lặp lại cùng coverage và làm chậm feedback, bỏ hoặc thay một test có thể giúp đội phản ứng nhanh hơn mà không giảm bảo vệ cần thiết.

Người hiểu toàn bộ quy trình phát triển nên xem lỗi production, thời gian chạy, flaky rate và chi phí chẩn đoán để điều chỉnh vị trí kiểm thử. Tăng số lượng test không tự động tăng chất lượng feedback.

## 34. Quyết định hợp lý cho một đội có thể tốn kém khi nhân lên

Mỗi đội có thể chọn database, cách deploy hoặc logging phù hợp với kỹ năng và workload của mình. Nhưng khi mỗi đội dùng một hệ riêng, tổ chức phải đào tạo nhiều công nghệ, trả thêm license và xây nhiều bộ công cụ. Một quyết định local có lợi có thể tạo chi phí chung mà không đội nào nhìn thấy riêng.

Sách kể về REA, một công ty bất động sản ở Australia, nơi sau nhiều năm làm microservice các đội đã hình thành nhiều cách deploy service. Người chuyển sang đội khác phải học lại quy trình, còn tổ chức lặp lại công việc xây nền tảng. Một lựa chọn database riêng cho từng đội cũng có thể nhân chi phí kỹ năng và license: sách minh họa bằng Oracle, MongoDB và PostgreSQL. Những quyết định trùng lặp thường chỉ lộ ra tình cờ qua incident hoặc một cuộc trò chuyện. Community of practice hay technical forum giúp nhìn các vấn đề chung sớm hơn.

## 35. Standardize điều có lợi ích liên đội, không đồng nhất mọi lựa chọn

Một chuẩn chung có ích khi giảm công sức lặp lại, giúp người đổi đội tiếp tục làm việc, cải thiện khả năng hỗ trợ hoặc giảm rủi ro toàn hệ thống. Chuẩn về correlation ID, metadata service, log fields và cách ghi contract có thể đem lợi ích liên đội mà vẫn giữ đội tự chọn cách triển khai bên trong.

Nếu chuẩn chỉ biến sở thích của một đội thành quy tắc mà không giảm chi phí chung, nó làm autonomy yếu đi mà không cải thiện hệ thống. Chia sẻ cách làm nhất quán càng quan trọng khi tổ chức lớn lên và thông tin không còn lan truyền tự nhiên. Đặc biệt, collective ownership chỉ mở rộng được khi mọi người giải quyết vấn đề theo một mức độ nhất quán; nếu không, một người nhận việc từ service khác sẽ phải học lại cách vận hành của từng đội. Hãy nói rõ chuẩn giải quyết vấn đề nào, ai duy trì nó và trường hợp nào được xin ngoại lệ.

## 36. Mức độ khó đảo ngược quyết định nên quyết định phạm vi tham gia

Hình 5-8 xếp quyết định theo mức độ khó đảo ngược: đổi hosting provider, public API hoặc database nằm gần đầu khó đổi; áp dụng một ngôn ngữ mới cho cả tổ chức nằm khoảng giữa; thử ngôn ngữ trong phạm vi nhỏ hoặc chọn một thư viện mã nguồn mở nằm gần đầu dễ đổi. Càng khó quay lại, chi phí thay đổi và ảnh hưởng càng lớn, nên càng cần buy-in rộng và cân nhắc kỹ; quyết định dễ đảo ngược có thể giao cho đội xử lý tại chỗ. Ví dụ, một thư viện bên trong service thường dễ thay hơn public API dùng chung, shared platform hoặc migration dữ liệu ảnh hưởng nhiều đội.

Một nhóm kỹ thuật liên đội giúp đưa quyết định khó đảo ngược ra khỏi phạm vi một đội. Sách gợi ý mỗi đội có ít nhất một technical leader tham gia; CTO, chief architect hoặc người phụ trách technical vision có thể điều phối. Nhóm hoạt động hai chiều: đội đem vấn đề cục bộ ra để mọi người xem có ảnh hưởng chung không, đồng thời các thành viên nhận ra nhiều đội đang giải cùng một vấn đề theo những cách khác nhau. Cách chính thức không phải lúc nào cũng cần thiết. Monzo dùng proposal tự do trong không gian chung và thông báo qua Slack; các tài liệu này là bản nháp mở để cùng thảo luận, không phải quyết định đã đóng. Tác giả cho rằng cách đó phù hợp một phần nhờ văn hóa chia sẻ và trách nhiệm của Monzo. Mỗi tổ chức phải tự cân bằng quyền tự chủ với tính nhất quán: đẩy nhiều quyết định xuống đội tăng autonomy nhưng có thể giảm đồng nhất; kiểm soát tập trung hơn cần consensus và có thể làm chậm. Đội cần thu thập thông tin để điều chỉnh mức cân bằng theo thời gian.

## 37. Resiliency bắt đầu bằng câu hỏi về từng lời gọi

Trong hệ phân tán, packet có thể mất, call có thể timeout, máy có thể chết hoặc ngừng trả lời. Khi số service và số lời gọi tăng, lỗi hiếm ở từng call trở nên dễ gặp hơn trên cả một journey; service càng liên kết chặt, nguy cơ cascading failure và backpressure càng lớn. Các vấn đề này thường lộ rõ trong production: vòng phát triển và kiểm thử chỉ tái tạo hoàn cảnh production trong thời gian ngắn, nên lỗi hiếm dễ không xuất hiện hoặc bị xem nhẹ khi vừa xảy ra.

Với mỗi dependency, hỏi hai điều: lời gọi có thể thất bại theo cách nào, và khi thất bại thì service này nên làm gì? Nếu không biết trả lời, thêm một circuit breaker theo template chưa đủ để làm hệ thống bền hơn.

## 38. Timeout, cô lập và bất đồng bộ cần gắn với hành vi nghiệp vụ

Cô lập service giúp lỗi của một phần ít lan sang phần khác; asynchronous communication giảm temporal coupling khi consumer không cần response ngay. Timeout hợp lý giúp call chậm không giữ tài nguyên vô hạn, còn circuit breaker có thể ngừng gọi dependency đang lỗi để tránh tranh chấp tài nguyên và backpressure. Chạy nhiều instance và dùng desired-state platform giúp thay instance chết, nếu còn đủ capacity và ứng dụng chịu được việc mất một instance.

Các kỹ thuật này đổi cách lỗi xuất hiện chứ không xóa lỗi. Cắt circuit có thể làm request thất bại nhanh; queue bất đồng bộ có thể tăng độ trễ xử lý; retry quá mức làm dependency chịu thêm tải. Cần biết fallback, backpressure, timeout budget và cách báo trạng thái cho user.

## 39. Resiliency là cách tổ chức học từ sự cố

Resiliency không chỉ là vài pattern; tổ chức cần chuẩn bị xử lý sự cố khó lường và thay đổi cách làm khi học được điều mới. Sau khi khôi phục, ghi lại điều đã xảy ra, đội nhận ra sự cố bằng cách nào, điều gì làm ảnh hưởng lan rộng và thông tin nào còn thiếu. Nếu chỉ xử lý tạm rồi quên bài học, cùng failure mode có thể quay lại sau vài tháng. Cơ chế kỹ thuật phải đi cùng cách vận hành: ai phát hiện, ai giảm ảnh hưởng, log/trace nào giúp điều tra và đội sẽ thay đổi ra sao.

Tác giả nói chương này chỉ đề cập một phần nhỏ: danh sách vấn đề không đầy đủ, thời điểm xuất hiện không có mốc cứng, và đội phải cân bằng giữa chuẩn bị cho mọi rủi ro với đầu tư vào vấn đề có thể không xảy ra. Để đọc sâu hơn, ông giới thiệu chương 11 của *Building Microservices* và *Release It!* của Michael Nygard (Pragmatic Bookshelf, 2018).

## 40. Service chạy ổn định vẫn có thể không còn owner

Orphaned service là service vẫn chạy nhưng không ai trong công ty nhận trách nhiệm với nó. Service có thể chạy nhiều tuần, nhiều tháng hay nhiều năm mà không cần thay đổi; đó vốn là lợi ích của independent deployability vì phần ổn định được để yên. Vấn đề thường lộ ra sau một thời gian dài dùng microservice, khi ký ức tập thể phai dần: người từng làm service có thể quên lịch sử của nó hoặc đã rời công ty. Sự ổn định khi ấy biến thành mất dấu: không ai nhớ service làm gì, mã nguồn nằm ở đâu hoặc ai có thể sửa. Tác giả kể những chuyện có thể chỉ là giai thoại về server cũ bị xây tường che trong văn phòng; người ta sợ tắt chúng vì không biết chúng còn phục vụ việc gì. Microservice có thể rơi vào tình trạng tương tự.

Nguy hiểm nằm ở sự mơ hồ. Nếu production phụ thuộc vào service mà không có mã nguồn, owner hoặc quy trình khôi phục được biết đến, đội không thể sửa an toàn và có thể không dám tắt một service đã lỗi thời.

## 41. Registry nối service với owner, repository và khả năng vận hành

Service registry có thể ghi tên, mô tả, owner, repository, dependency, tài liệu vận hành và trạng thái lifecycle. Tác giả đưa ra giả thuyết — chưa kiểm chứng — rằng collective ownership có thể giảm nguy cơ service mồ côi. Mô hình này thường đòi hỏi tooling chung để developer chuyển qua service khác, ít lựa chọn ngôn ngữ/công nghệ hơn, và cách thống nhất để sửa, test, deploy. Nhưng nếu các chuẩn đã thay đổi kể từ lần service được cập nhật, cơ chế cũ có thể không còn đủ. Một số tổ chức tự quét repository để đọc metadata của service, rồi ghép kết quả với dữ liệu từ service discovery như Consul hoặc etcd. Nhờ vậy, họ có thể đối chiếu code đã khai báo với service đang chạy và biết nên hỏi ai. Registry không thay thế service discovery: một thứ giúp tìm và gọi instance đang hoạt động, thứ kia giúp người trong tổ chức hiểu service và trách nhiệm của nó.

Financial Times có hàng trăm service do các đội trên thế giới phát triển. Họ xây Biz Ops trên graph database để tra cứu service và cả hạ tầng như network, file server; Figure 5-9 cho thấy hồ sơ service có thông tin kỹ thuật lẫn ownership và stakeholders. System Operability Score trong Figure 5-10 gom các mục đội cần làm để service dễ vận hành: ví dụ điền đủ metadata trong registry và cung cấp health check. Hình minh họa một service đạt 92% cùng bảng các vấn đề, mức độ và hành động khắc phục; điểm số giúp nhìn nhanh phần cần sửa, không phải bảo đảm toàn diện về chất lượng service. Khi tìm ra service mồ côi, hãy đưa nó về cách quản lý chung: giao một team hiện có làm owner nếu tổ chức dùng strong ownership, hoặc tạo work items để đội hoàn thiện service theo quy trình chung nếu dùng collective ownership. Biz Ops là ví dụ trong sách, không phải yêu cầu phải xây registry hay điểm số tương tự.

Một registry tự mô tả có thể nối metadata dành cho con người — owner, repository, hướng dẫn vận hành — với thông tin đang chạy như endpoint, health, correlation ID và các link API. Không nhất thiết phải triển khai cả hệ thống cùng lúc: có thể bắt đầu bằng một catalog/wiki có owner rõ ràng, rồi thêm dữ liệu runtime khi đội có nhu cầu và cơ chế cập nhật đáng tin cậy. Dashboard có ích khi người trực vận hành nhìn thấy trạng thái và trách nhiệm; dữ liệu tự động vẫn cần quy trình sửa khi sai hoặc cũ.

## 42. Worked example: hệ thống 24 service và năm đội

**Dữ kiện giả định:** Một nền tảng bán hàng có 24 service logic do năm đội phụ trách. Luồng tạo hóa đơn đi qua Checkout, Billing và Notification. Laptop của đội Billing chỉ chạy ổn định bốn service JVM cùng lúc; bộ end-to-end test phải dựng bảy service và thường thất bại do môi trường chưa sẵn sàng. Khi notification bị chậm, on-call tìm log ở ba nơi nhưng không có một ID chung. Đội báo cáo cần join dữ liệu từ Billing, Catalog và Fulfillment.

Ta không giải quyết mọi thứ bằng một platform mới. Trước tiên, xác định owner của Billing, hợp đồng với Checkout/Notification, và người chịu trách nhiệm cho reporting schema. Thêm log aggregation cùng correlation ID để nối request; nếu cần biết đoạn nào tốn thời gian, instrument distributed trace. Billing phát triển local với stub có các case thành công, timeout và lỗi; giữ một số luồng end-to-end quan trọng, còn compatibility giữa producer-consumer kiểm tra bằng CDC. Báo cáo nhận projection riêng qua pipeline có freshness được quy định.

Sau đó đo các trở ngại còn lại. Nếu deploy 24 service vẫn vừa với quy trình hiện tại, chưa cần Kubernetes. Nếu cấu hình, desired state và deploy thủ công liên tục gây lỗi hoặc chiếm thời gian, thử một nền tảng tự động hóa. Đăng ký từng service với owner, repo, dependencies và runbook để hệ thống không âm thầm có service mồ côi. Những con số và triệu chứng trong ví dụ là giả định để học cách suy luận, không phải benchmark.

## 43. Đổi điều kiện: consumer bên ngoài không thể chuyển API trong một release

Giả sử Checkout do đội khác sở hữu, còn Notification API được một đối tác bên ngoài sử dụng. Xóa endpoint cũ sau khi nội bộ chuyển xong sẽ làm đối tác hỏng; lock-step release không khả thi.

Giữ contract cũ và expose contract mới trong cùng service, nếu có thể; công bố thời gian chuyển, theo dõi việc dùng contract cũ và chỉ xóa khi có bằng chứng consumer đã rời đi. Nếu phải chạy hai build, giới hạn thời gian tồn tại và kiểm tra tương thích dữ liệu/bug fix giữa chúng. Câu trả lời vận dụng: chuẩn hóa cách thay đổi contract và theo dõi consumer có lợi liên đội; không nhất thiết bắt mọi service dùng cùng ngôn ngữ hay database.

## 44. Đọc thêm và phạm vi nguồn

- Sam Newman, *Building Microservices*, chương 11, PDF pp.235–237: isolation có thể giảm tác động của lỗi lẫn nhu cầu phối hợp giữa service owner; việc tách workload báo cáo cần xét dữ liệu và mức criticality.
- Sam Newman, *Building Microservices*, chương 11, PDF pp.261–263: registry có thể phục vụ cả khám phá service lúc chạy lẫn việc để con người tra owner, metadata vận hành và tài liệu; hai nhu cầu có thể liên kết nhưng không thay thế nhau.
- Cindy Sridharan, *Distributed Systems Observability* (Sebastopol: O’Reilly Media, Inc., 2018), tài liệu đọc thêm được trích ở footnote 2, p239.

- Sam Newman, *Monolith to Microservices: Evolutionary Patterns to Transform Your Monolith*, Chương 5, PDF tr. 224–253. Các block pp.224–231 được đọc về phần mở đầu, Hình 5-1, ownership, contract, ví dụ schema và Figures 5-2–5-3; pp.232–239 về reporting, monitoring/troubleshooting, log, tracing, synthetic transaction và observability; pp.240–247 về local developer experience, vận hành fleet, end-to-end test, global/local optimization và Figure 5-8; pp.248–253 về cân bằng quyết định local/global, resiliency, orphaned services, Biz Ops, operability score và chapter summary. P254 mở Chương 6 và là boundary của đợt đọc Chương 5.
- Các đề xuất như dải số service, log aggregation sớm, serverless-first và governance qua technical group được trình bày theo kinh nghiệm hoặc quan điểm của tác giả; chúng không phải mốc phổ quát.
- Các note liên kết ở đầu bài đi sâu vào contract testing, progressive delivery, observability, team topology và ranh giới service. Bài này tập trung vào cách những năng lực đó chịu áp lực khi số service và đội tăng.

Ví dụ nền tảng 24 service ở §42–43 là giả định giảng dạy. Các công cụ và tổ chức được nêu trong sách giữ vai trò ví dụ lịch sử; hãy kiểm tra tài liệu chính thức hiện hành trước khi chọn sản phẩm cụ thể.

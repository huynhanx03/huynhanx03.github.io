---
title: "Kiểm thử hợp đồng và hệ phân tán"
category: "System Design"
tags: ["system-design", "testing", "microservices", "contracts", "integration"]
description: "Thiết kế các lớp kiểm thử để biết một service tự làm đúng, giao tiếp đúng với consumer và triển khai an toàn khi nhiều phiên bản cùng tồn tại."
updated: 2026-11-28
translationKey: "system-design/distributed-testing-and-contract-confidence"
draft: false
---

Checkout gọi Billing để giữ khoản thanh toán. Một sáng, Billing đổi giá trị trạng thái từ `APPROVED` thành `AUTHORIZED` vì tên mới phản ánh đúng hơn ý nghĩa nghiệp vụ. Test của Billing vẫn xanh: handler trả enum mới như dự kiến. Test của Checkout cũng xanh: mock của nó vẫn trả `APPROVED`, đúng giá trị mà code hiện tại đang hiểu. Nhưng khi hai service chạy cùng nhau, Checkout không nhận ra `AUTHORIZED`, không xác nhận đơn và có thể báo lỗi cho khách dù khoản tiền đã được giữ.

Không test nào trong hai bộ test nói dối. Chúng chỉ kiểm tra hai phần riêng theo giả định riêng. Khoảng trống nằm ở nơi hai service gặp nhau. Trong hệ phân tán, câu hỏi không chỉ là “code này có đúng không?” mà còn là “hai bên có cùng hiểu một request, response, message và trạng thái không; khi một bên đổi phiên bản hoặc gặp lỗi giữa chừng thì chuyện gì xảy ra?”.

Bài này xây một chiến lược kiểm thử theo ranh giới. Ta sẽ phân biệt test đơn vị, tích hợp, hợp đồng, component, end-to-end và kiểm tra sau triển khai; sau đó ghép chúng thành pipeline có feedback đủ nhanh. Mỗi lớp phải trả lời một câu hỏi cụ thể, đồng thời nói rõ điều nó chưa chứng minh.

Bạn nên biết [ranh giới giao tiếp và contract giữa các service](/vi/notes/system-design/service-communication-and-contract-boundaries/) và [cách client giao tiếp với API](/vi/notes/network/api-communication/). Các bài này giải thích hình dạng request, event và lỗi; ở đây ta tập trung vào cách kiểm tra chúng.

## 1. Hệ phân tán tạo khoảng trống giữa các bộ test

Trong một ứng dụng chạy trong cùng process, lời gọi hàm truyền tham số trực tiếp và nhận kết quả trong cùng bộ nhớ. Giữa hai service, dữ liệu đi qua một giao thức, một network path và một process khác. Consumer có thể giả định field luôn có mặt trong khi provider có thể bỏ field; message có thể được giao lại; server có thể xử lý xong nhưng response thất lạc; hai bản phát hành có thể cùng phục vụ traffic.

Mỗi service thường có test chạy riêng. Điều đó tốt cho feedback nhanh nhưng không tự kiểm tra rằng hai giả định ở hai phía còn tương thích. Test mock thường ghi lại một ví dụ thuận tiện mà người viết tự tạo. Nếu ví dụ ấy không lấy từ contract chung hoặc không được so với provider thật, hai test xanh vẫn có thể cùng bỏ lỡ một mismatch.

Hãy giữ trong đầu ba đối tượng khác nhau:

- **Hành vi nội bộ:** service tính giá, đổi trạng thái hay từ chối một request như thế nào.
- **Contract ở ranh giới:** consumer gửi những gì, provider phải hiểu những gì và response/event có ý nghĩa gì.
- **Luồng nhiều thành phần:** dữ liệu và state đi qua những service, database và broker nào để hoàn tất một hành trình.

Figure 9.6 trong *Microservices Patterns* biến ranh giới đó thành sơ đồ: mỗi mũi tên đi từ consumer tới provider. API Gateway gọi các service qua REST; Order History nhận các domain event do Order phát; saga trong Order gửi command tới service khác và nhận reply. Vì ba kiểu tương tác này có kênh, dữ liệu và cách phản hồi khác nhau, “hai service giao tiếp được” phải được cụ thể hóa thành từng interaction cần kiểm tra. (*Microservices Patterns*, chương 9, pp.329–330.)

Không có một test duy nhất rẻ và đáng tin để chứng minh cả ba. Chiến lược tốt chia câu hỏi theo boundary, rồi dùng một số ít luồng toàn hệ thống để xác nhận các phần thực sự nối được với nhau.

Ở đầu chương, Richardson mô tả cách nhóm FTGO giao code cho QA rồi mới kiểm thử, phần lớn bằng tay. Cách làm ấy khiến lỗi chỉ lộ ra sau khi lập trình viên đã chuyển sang việc khác, nên vòng phản hồi dài và sửa lỗi tốn công hơn. Hướng thay thế là cho test tự động chạy ngay trong lúc phát triển: sửa code, chạy bộ test, đọc kết quả rồi lặp lại. Test không thay thế mọi hoạt động QA; nó đưa các kiểm tra lặp lại về gần thời điểm viết code hơn. (*Microservices Patterns*, chương 9, pp.322–323.)

## 2. Một test chỉ tạo bằng chứng cho điều nó thực sự quan sát

Test có thể chứng minh một kết quả trong điều kiện được dựng ra. Một unit test cho thấy hàm tính phí đúng với input đã cho. Một contract test cho thấy consumer và provider khớp với các interaction được ghi trong contract. Một end-to-end test cho thấy một luồng cụ thể đi qua một cấu hình hệ thống cụ thể.

Một **test case** được mô tả bằng input, điều kiện chạy và kết quả mong đợi cho một mục tiêu. *System under test* (SUT) là phần được kiểm tra; tùy câu hỏi, nó có thể là một class, một service hoặc cả ứng dụng. Một **test suite** gom các test liên quan để runner có thể chạy chúng như một nhóm. Ghi rõ ba thứ này giúp người đọc biết test đang hỏi điều gì và không suy diễn quá phạm vi đã chạy. (*Microservices Patterns*, chương 9, p.324.)

Từ “pass” không có nghĩa “hệ thống chắc chắn đúng”. Test có thể không bao phủ nhánh sai, fixture có thể khác production, mock có thể lặp lại một giả định lỗi, database giả có thể xử lý khác engine thật, và môi trường test có thể chạy phiên bản service khác với phiên bản đang triển khai. Nên khi xem một test xanh, hãy hỏi: test đã gửi dữ liệu gì, đi qua boundary nào, dùng dependency nào thật, và kết luận nào nằm ngoài phạm vi của nó?

Ví dụ Billing test response `AUTHORIZED` trực tiếp ở handler. Điều đó chứng minh Billing mới trả giá trị ấy. Checkout test dùng mock `APPROVED` chỉ chứng minh logic của Checkout với giá trị cũ. Chỉ một test có cơ chế kiểm tra cả consumer kỳ vọng lẫn provider hiện tại mới kiểm tra được compatibility giữa hai bên; ngay cả test đó vẫn chưa chứng minh việc thu tiền thật ở nhà cung cấp thanh toán hoạt động.

## 3. Chọn phạm vi trước khi chọn framework

Mỗi test nên có một *system under test* (SUT): phần mà test muốn đánh giá. Phần còn lại của setup được xem là input, dependency hoặc môi trường. Một test thường đi qua bốn bước: **setup** để dựng fixture, **exercise** để gọi SUT, **verify** để kiểm tra kết quả và state, rồi **teardown** để dọn tài nguyên nếu cần.

Fixture là SUT cùng các dependency đã được đưa về state đầu mà test cần. Runner gọi test method trong test class; setup chuẩn bị fixture, exercise kích hoạt hành vi, verify so kết quả với điều mong đợi. Teardown có thể rollback transaction hoặc xóa dữ liệu tạm, nhưng không phải test nào cũng cần bước dọn riêng. Chẳng hạn, rollback chỉ phù hợp khi thao tác nằm trong transaction mà driver và database thực sự cho phép rollback; side effect bên ngoài không tự biến mất theo transaction. (*Microservices Patterns*, chương 9, pp.325–326.)

Giả sử test muốn kiểm tra adapter đọc `AUTHORIZED` từ HTTP response. Nếu nó gọi API client thật nhưng thay server bằng mock provider, SUT là client adapter. Nếu nó dựng process Billing rồi gọi endpoint qua HTTP, SUT có thể là provider boundary. Nếu nó deploy Checkout, Billing, database và Payment adapter rồi gửi một đơn thật, SUT đã chuyển thành luồng nhiều thành phần.

Tên test “integration” hay “component” không đủ để biết nó làm gì. Hai nhóm có thể dùng cùng từ cho phạm vi khác nhau. Hãy mô tả test bằng các câu cụ thể: phần nào chạy thật, phần nào bị thay thế, giao thức nào được đi qua, và state nào được xác nhận. Tên công cụ không thay thế bản đồ boundary.

## 4. Bốn nhóm câu hỏi giúp không bỏ quên góc nhìn

Một cách tổ chức hữu ích đặt test trên hai trục: test hướng tới công nghệ hay nghiệp vụ, và test chủ yếu hỗ trợ nhóm phát triển hay phê bình/đánh giá sản phẩm. Từ đó ta có bốn góc nhìn: unit test và một số component test hướng công nghệ để hỗ trợ nhóm; acceptance test và ví dụ nghiệp vụ để giúp nhóm xác nhận điều cần xây; exploratory test, usability test hoặc UAT để đánh giá sản phẩm từ phía người dùng; performance, load và security test để đánh giá các thuộc tính kỹ thuật. Một test có thể đóng góp cho nhiều góc nhìn, nên đừng ép tên test vào một ô như phân loại tuyệt đối.

Ma trận này là dụng cụ thảo luận, không phải quy định rằng mọi ô phải có số test bằng nhau. Nó giúp lộ ra đội chỉ kiểm tra công nghệ mà chưa xác nhận nhu cầu nghiệp vụ, hoặc đội có acceptance test nhưng hiếm khi đánh giá khả năng sử dụng, hiệu năng hay an toàn. *Testing quadrants* không cho biết test nào cần viết trước nếu chưa biết rủi ro, boundary và tốc độ feedback của dự án.

Đặt Billing vào ma trận: unit test kiểm tra quy tắc “authorize thành công thì đơn có thể đi tiếp”; acceptance test xác nhận nghiệp vụ mong muốn; exploratory/UAT có thể đánh giá cách người dùng nhìn trạng thái đang chờ; performance test kiểm tra latency và thông lượng ở tải mục tiêu. Contract test cho `GET /authorizations/{id}` là một loại khác về boundary và có thể hỗ trợ nhiều góc nhìn cùng lúc.

Chương sách này tập trung vào automated testing: manual testing vẫn có ích, nhưng khác biệt của kiến trúc microservice bộc lộ chủ yếu ở cách các automated test bao phủ hệ thống. Nếu đội vẫn cần nhiều vòng kiểm thử thủ công để biết thay đổi có an toàn không, feedback sẽ chậm và lợi ích của các service nhỏ khó phát huy.

Quy trình mục tiêu trong chương rất ngắn: chỉnh code, chạy test—lý tưởng là bằng một thao tác—rồi tiếp tục. Điều quan trọng không phải một phím tắt cụ thể, mà là khoảng cách nhỏ giữa thay đổi và bằng chứng. Kiểm thử thủ công vẫn cần cho khám phá và đánh giá trải nghiệm; nó không nên là cách duy nhất để phát hiện lỗi lặp lại sau mỗi lần sửa. (*Microservices Patterns*, chương 9, pp.323–324.)

## 5. Test pyramid là xu hướng chi phí, không phải luật đếm

Test nhỏ thường chạy nhanh và cô lập tốt. Test càng dựng nhiều process, service và dữ liệu bên ngoài thì thường càng tốn thời gian, dễ bị môi trường làm nhiễu và khó chỉ ra nguyên nhân. Vì thế một bộ test thường có nhiều kiểm tra cục bộ, ít hơn ở tầng tích hợp và một số rất ít hành trình toàn hệ thống.

Hình kim tự tháp chỉ một lựa chọn thiết kế: phần lớn câu hỏi nên được trả lời ở tầng rẻ nhất vẫn quan sát được điều cần biết. Nó không nói rằng unit test luôn quan trọng hơn contract test, hay mọi dự án cần đúng một tỷ lệ cố định. Nếu nhóm tạo quá nhiều E2E vì thiếu test ở boundary, bộ test có thể thành “snow cone”: nền nhỏ, phần chậm ở trên phình lớn.

Đừng xóa E2E chỉ để hình nhìn đẹp. Hãy tìm xem vì sao một hành vi cần kiểm tra ở tầng cao: có thể thật sự phụ thuộc vào routing, cấu hình và nhiều service; có thể tầng dưới chưa có seam test; hoặc E2E đang lặp lại cùng một nhánh mà component test đã bao phủ. Chuyển một test xuống chỉ khi tầng mới vẫn quan sát được rủi ro đó.

Trong Figure 9.5, Richardson xếp unit, integration, component rồi end-to-end theo phạm vi tăng dần. Tầng cao thường phải dựng nhiều thành phần hơn, vì vậy chậm hơn, nhạy với môi trường hơn và khó truy nguyên lỗi hơn. Kim tự tháp là lời nhắc về chi phí và độ phủ, không phải yêu cầu đạt một tỷ lệ cố định. (*Microservices Patterns*, chương 9, pp.328–329.)

Một quy tắc kinh nghiệm của Cohn là khi đi xuống mỗi tầng pyramid, ta có thể cần nhiều hơn khoảng một bậc độ lớn test; đây không phải tỷ lệ bắt buộc. Newman kể một hệ thống có 4.000 unit test, 1.000 service test và 60 E2E test: đội nhận ra phần service/E2E làm feedback chậm nên thay một phần bằng test phạm vi nhỏ hơn. Đây là kinh nghiệm của một hệ thống, không phải con số mẫu cho mọi dự án. Hãy chọn tầng theo câu hỏi và chi phí chẩn đoán, không chạy theo hình kim tự tháp.

## 6. Unit test kiểm tra hành vi trong một phạm vi nhỏ

Unit test phù hợp cho quy tắc có thể kiểm tra bằng input và output cụ thể: phí có vượt giới hạn không, trạng thái nào được phép chuyển, khi nào cần tạo command bù trừ. Test nên đi qua entry point sở hữu quy tắc nếu điều đó khả thi, thay vì chỉ gọi helper rồi tuyên bố toàn luồng đúng.

Khi bài toán chỉ là tính subtotal của Order, gọi REST API của cả Order Service rồi dựng đủ ứng dụng sẽ làm test chậm và phức tạp hơn cần thiết. Figure 9.10 phân biệt **solitary unit test**—kiểm tra class trong cô lập, thay dependency bằng mock/stub—với **sociable unit test**, kiểm tra class cùng các collaborator của nó. Cả hai vẫn có thể là unit test; chọn kiểu nào theo trách nhiệm của class và câu hỏi cần trả lời. (*Microservices Patterns*, chương 9, p.337.)

Figure 9.11 áp dụng lựa chọn ấy vào kiến trúc service. Controller, domain service và các gateway nhận/gửi message thường được test theo kiểu solitary; entity, value object và saga thường được test cùng các collaborator cần thiết. Đây là điểm xuất phát theo trách nhiệm của class, không phải quy tắc cứng: nếu object không có collaborator đáng kể thì test trực tiếp vẫn là cách gọn nhất. (*Microservices Patterns*, chương 9, pp.338–339.)

Với entity `Order`, Listing 9.2 tạo một đơn hàng trước mỗi test, gọi hành vi cần kiểm tra rồi assert cả giá trị trả về hoặc trạng thái của entity. Ví dụ `shouldCalculateTotal` xác nhận tổng tiền bằng giá một món nhân với số lượng. Đây là sociable unit test: Order được kiểm tra cùng `Money`, một collaborator mà phép tính của nó dựa vào. (*Microservices Patterns*, chương 9, pp.339–340.)

Value object `Money` minh họa trường hợp đơn giản hơn. Vì object bất biến và không gây side effect, test chỉ cần tạo giá trị ở trạng thái cụ thể, gọi phương thức rồi so kết quả: cộng hai khoản tiền hoặc nhân một khoản với số nguyên. Listing 9.3 gọi đây là solitary test vì `Money` không phụ thuộc class ứng dụng nào khác. Như vậy nhãn solitary/sociable theo collaborator thực tế của test; bảng phân loại theo loại class giúp chọn ban đầu, còn ví dụ cụ thể quyết định phạm vi sau cùng. (*Microservices Patterns*, chương 9, p.340.)

Saga cần test cả đường thành công lẫn lúc phải quay lui. `CreateOrderSaga` là object có trạng thái, gửi command cho participant rồi xử lý reply; test nên kiểm tra đúng thứ tự message và command được phát ra. Listing 9.4 đi qua luồng tạo đơn, nhận reply thành công, rồi gửi command tiếp theo; test khác mô phỏng participant từ chối để xác nhận saga phát command bù trừ. Dựng database và broker thật cùng các participant giả vẫn khiến test chậm, nên ví dụ thay các lớp giao tiếp với database/message broker bằng mock để tập trung vào trách nhiệm điều phối của saga. (*Microservices Patterns*, chương 9, pp.340–342.)

Phần business logic không thuộc entity hay value object có thể nằm trong domain service như `OrderService`. Sách đề xuất test solitary và chia mỗi test thành ba nhịp: **Setup** cấu hình mock cho dependency; **Execute** gọi phương thức service; **Verify** kiểm tra kết quả cùng các interaction cần thiết. Listing 9.5 dùng ví dụ tạo đơn: xác nhận service lưu Order, phát `OrderCreated` và khởi tạo saga. Cách kiểm tra interaction này hữu ích vì một kết quả trả về đúng vẫn chưa chứng minh các side effect bắt buộc đã xảy ra. (*Microservices Patterns*, chương 9, pp.342–343.)

Controller cũng nên được kiểm tra riêng với service và repository giả, nhưng gọi thẳng method Java không đủ để kiểm tra việc HTTP route có được nối đúng hay JSON có được chuyển đổi đúng không. Listing 9.6 dùng HTTP request giả qua framework MVC để kiểm tra route, status và các trường trong response body mà không mở kết nối mạng thật. Sách lưu ý các framework như Spring Mock MVC và Rest Assured có mức tích hợp nặng hơn unit test thuần, nên tên gọi có thể khác giữa các đội; điều quan trọng là biết test đang quan sát adapter và routing ở mức nào. (*Microservices Patterns*, chương 9, pp.343–345.)

Inbound message handler là một adapter tương tự controller: nó nhận message/event từ hệ thống khác, chuyển dữ liệu sang phương thức domain service phù hợp. Listing 9.7 dựng `OrderEventConsumer` với `OrderService` mock, cấu hình event handler, phát `RestaurantCreated`, rồi xác nhận consumer gọi `OrderService.createMenu` với dữ liệu trong event. Eventuate Tram Mock Messaging cung cấp DSL để mô phỏng channel; hạ tầng messaging được thay thế nên không có broker thật. Test chạy nhanh vì nó chỉ kiểm tra routing và dispatch trong adapter. (*Microservices Patterns*, chương 9, pp.345–346.)

Một quy tắc chuyển trạng thái có thể nhận `PENDING`, sự kiện `AuthorizationSucceeded` và trả `CONFIRMED`; với `AuthorizationDeclined`, nó trả trạng thái thất bại hoặc yêu cầu bù trừ tùy chính sách. Test cần nêu rõ state đầu, event, output và side effect mong đợi. Một assertion “không lỗi” có thể bỏ sót việc state hoặc command sai. Với saga, hãy gọi service/use case điều phối và kiểm tra cả chuỗi command: giữ hàng thành công rồi thanh toán bị từ chối thì hệ thống phải gửi lệnh nhả hàng theo policy. Model trong repo này giữ plain data; business rule và transition nằm ở service/use case, nên test đi qua lớp sở hữu hành vi thay vì gắn rule vào struct chỉ để test.

Trong vòng lặp phát triển, unit test nên chạy đủ nhanh để trả lời trong vài giây. TDD làm điều này bằng cách viết một test chưa đạt, chạy để thấy lỗi, rồi mới viết code làm test xanh. Khi sửa bug, trước hết hãy giữ lại điều kiện gây lỗi thành một regression test; nếu chỉ sửa code mà không giữ được điều kiện ấy, bug có thể quay lại mà bộ test vẫn xanh. (*Microservices Patterns*, chương 9, p.327.)

Ở tầng service, có thể kiểm tra controller/handler như một adapter nhỏ: request sai bị từ chối trước khi gọi use case; request hợp lệ chuyển đúng dữ liệu; kết quả use case được ánh xạ thành response. Message handler cũng có thể được kiểm tra riêng bằng event mẫu và dependency có kiểm soát. Các test này nói về logic adapter; test contract vẫn cần xác nhận payload ở boundary, còn integration test mới kiểm tra serialization hay giao thức chạy thật.

Unit test không nên giả vờ kiểm tra network, database engine hay behavior của broker khi chúng đã bị thay bằng double. Nếu hàm nghiệp vụ không nhận dependency bên ngoài thì test trực tiếp thường nhanh và dễ hiểu. Nếu có nhiều nhánh state, hãy kiểm tra thành công, lỗi, input biên và transition không được phép, không chỉ nhánh hạnh phúc.

Test theo TDD và property-based testing thường tạo nhiều kiểm tra nhỏ. Một unit test tốt không cần khởi động service hay gọi mạng; càng ít phụ thuộc file, network và môi trường, nó càng dễ chạy lặp lại. Newman kỳ vọng các test này rất nhanh—hàng nghìn test có thể chạy trong chưa đến một phút trên phần cứng thời điểm viết sách—để nhóm nhận lỗi sớm và refactor tự tin hơn. Đây là mục tiêu phản hồi, không phải cam kết thời gian cố định.

## 7. Test double thay dependency theo cách có chủ đích

Test double là tên chung cho một dependency giả trong test. Stub trả dữ liệu đã định trước; mock thường kiểm tra interaction như lời gọi nào được thực hiện; fake có hành vi đơn giản nhưng chạy được, ví dụ một repository trong bộ nhớ. Các từ này đôi khi được dùng lẫn, nên hãy mô tả hành vi thực tế của double.

Richardson nêu rõ ranh giới này: stub cung cấp giá trị trả về cho SUT; mock kiểm tra SUT đã gọi dependency theo cách mong đợi chưa. Cách gọi giữa các đội đôi lúc lẫn nhau, và một mock cũng có thể được cấu hình để trả dữ liệu. Vì vậy hãy hỏi test đang quan sát output hay interaction nào, thay vì kết luận chỉ từ tên thư viện. (*Microservices Patterns*, chương 9, p.326.)

Nếu test Checkout muốn kiểm tra khi Billing trả `AUTHORIZED`, một stub provider có thể trả response ấy. Nhưng test này chưa xác nhận Billing thật cũng phát cùng response. Nếu test chỉ kiểm tra Checkout gọi method `Authorize` đúng một lần mà không quan tâm kết quả nghiệp vụ, nó có thể quá gắn với cách cài đặt và vẫn xanh khi hành vi người dùng sai.

Dùng double ở boundary mà test muốn bỏ qua. Nếu test phải xác nhận parser đọc request body trước khi gọi dependency, đừng stub luôn parser hoặc handler. Pact cũng khuyến nghị chỉ thay các lớp dưới nơi body đã được parse và kiểm tra; nếu không, provider verification có thể xanh dù provider nhận payload hỏng. Khi có thể chạy database nhẹ trong test, dùng engine thật giúp kiểm tra nhiều semantics hơn fake; nhưng phải cân nhắc chi phí và cô lập state.

Trong ví dụ của Newman, stub loyalty bank có thể luôn trả 15.000 điểm cho customer 123 và không quan tâm service gọi stub 0, 1 hay 100 lần. Mock thì có thể làm test fail nếu lời gọi mong đợi không xảy ra. Mock hữu ích khi cần chứng minh side effect quan trọng: chẳng hạn, tạo customer phải khởi tạo một points balance mới. Nhưng xác nhận quá nhiều lời gọi nội bộ làm test giòn khi cách cài đặt thay đổi; tác giả thường ưu tiên stub trong service test. Fake, spy và dummy cũng thuộc nhóm test double, dù cách gọi có thể khác giữa các đội. Để đọc sâu hơn về trade-off này, Newman gợi ý *Growing Object-Oriented Software, Guided by Tests* của Steve Freeman và Nat Pryce.

## 8. Unit, integration, component và end-to-end khác nhau ở SUT

Các tên này không có ranh giới tự nhiên giống nhau trong mọi đội. Một cách phân biệt thực dụng là hỏi phần nào chạy thật và bao nhiêu boundary được test:

| Phạm vi | Phần thường chạy thật | Câu hỏi tiêu biểu | Chi phí/rủi ro còn lại |
| --- | --- | --- | --- |
| Unit | Một hành vi nhỏ, dependency bên ngoài thay thế hoặc không có | Quy tắc xử lý input/state này đúng không? | Không chứng minh wire protocol hoặc storage thật |
| Integration | Một adapter cùng hệ ngoài như database, broker hay HTTP boundary | Query, serialization hoặc giao thức tích hợp có khớp không? | Không chứng minh cả service và mọi consumer cùng chạy được |
| Component | Một service như hộp đen, thường qua API; dependency khác có thể là stub | Service có đáp ứng contract ở boundary khi ghép các phần của nó không? | Chưa bao phủ các service downstream thật |
| End-to-end | Một hành trình qua nhiều service và hạ tầng | Luồng người dùng có nối được trong deployment này không? | Chậm, nhiều moving parts và khó chẩn đoán lỗi |

Đừng áp tên tầng như một cuộc tranh luận thuật ngữ. Hai test cùng gọi HTTP có thể khác nhau: một test gọi handler in-process, test kia deploy container cùng database. Ghi rõ SUT và dependency thật sẽ giúp người xem hiểu confidence mà test tạo ra.

Controller test dùng framework MVC là một trường hợp ở giữa cách gọi trực tiếp và HTTP integration thật. Gửi request HTTP giả trong process giúp kiểm tra route, status và JSON conversion; nhưng nó không mở kết nối mạng. Vì vậy các đội có thể gọi nó là unit test hoặc integration test tùy quy ước. Hãy mô tả harness và boundary thực sự được chạy để người đọc biết mức bằng chứng. (*Microservices Patterns*, chương 9, pp.343–345.)

## 9. Integration test kiểm tra một adapter với dependency thật

Integration test hữu ích khi lỗi có thể nằm ở semantics của hệ ngoài: kiểu dữ liệu driver trả về, transaction, index, SQL dialect, serialization, broker ack hay header thực sự đi qua HTTP stack. Một unit test với fake repository không thể chứng minh query PostgreSQL chạy như dự kiến; nó chỉ kiểm tra code làm việc với fake đó.

Chọn phạm vi nhỏ. Test repository có thể dựng database riêng, ghi một record, truy vấn qua adapter rồi xác nhận cả nội dung lẫn constraint. Test message adapter có thể gửi message thật tới broker test và kiểm tra serialization, routing, ack hoặc retry semantics cần thiết. Nếu test deploy toàn bộ service graph chỉ để chứng minh một query, nó đang dùng tầng đắt hơn yêu cầu.

Cô lập state bằng database/schema riêng, transaction rollback khi engine và driver cho phép, hoặc setup/teardown có định danh rõ. Rollback không phải giải pháp vạn năng: một số hành vi không transactional, connection pool có thể giữ state, hay tác dụng phụ ngoài database không bị rollback. Mỗi test cần biết nó có xóa được dữ liệu và tài nguyên đã tạo không.

Phần tổng kết Chương 9 nêu rõ unit test không chứng minh các service tích hợp đúng với nhau: nó không xác nhận Order được lưu thật trong MySQL, saga gửi message đúng định dạng/đúng channel, hay consumer xử lý event có cùng cấu trúc với event provider phát. Các câu hỏi đó cần integration test qua những dependency và adapter tương ứng; test component lại kiểm tra một service hoàn chỉnh trong isolation. Hãy chọn tầng dựa trên ranh giới đang cần bằng chứng. (*Microservices Patterns*, chương 9, p.347.)

Chương 10 biến ranh giới này thành một cách làm cụ thể. Figure 10.1 vẽ Order Service vừa nhận request REST từ API Gateway, vừa lưu Order vào MySQL, phát domain event cho Order History, vừa gửi command và nhận reply từ Kitchen Service. Nếu khởi chạy tất cả service rồi gọi qua API, ta đang làm E2E—chậm, dễ gãy và khó tìm lỗi. Thay vào đó, integration test tập trung vào adapter thực hiện từng giao tiếp; Figure 10.2 đặt tầng này trên unit test và dưới component/E2E. (*Microservices Patterns*, chương 10, pp.349–350.)

Sách đưa ra hai cách bổ sung nhau. Cách thứ nhất test trực tiếp một adapter cùng dependency thật cần cho câu hỏi đó: ví dụ repository với database thật hoặc publisher với event được serialize. Cách thứ hai dùng contract để kiểm tra hai phía của interaction mà không cần chạy cả hai service thật cùng lúc. Bảng 10.1 ghép ba kiểu giao tiếp với contract tương ứng: REST của API Gateway ↔ Order Service dùng HTTP request/response; Order Service → Order History dùng domain event; Order Service ↔ Kitchen Service dùng command và reply bất đồng bộ. Pub/sub cần một message trong contract; request/response và async request/reply cần hai message. (*Microservices Patterns*, chương 10, pp.350–351.)

Với contract integration test, consumer-side test dùng contract để cấu hình provider stub, nên có thể chạy adapter consumer mà không khởi động provider. Provider-side test dùng cùng contract để kiểm tra adapter provider, thường thay dependency bên dưới bằng mock. Contract ở đây là bằng chứng rằng hai adapter cùng tuân theo interaction đã ghi; nó không thay thế persistence test hoặc kiểm tra broker thật khi semantics ấy là rủi ro. (*Microservices Patterns*, chương 10, p.351.)

## 10. Contract là lời hứa quan sát được tại interaction

Contract của hai service mô tả phần giao tiếp mà consumer dựa vào: endpoint hoặc channel; method, header và status; cấu trúc cùng ý nghĩa field; response hoặc message; điều kiện trạng thái; và lỗi có thể xuất hiện. Schema như OpenAPI hoặc Protobuf mô tả hình dạng và một số quy tắc cấu trúc. Nó không tự chứng minh implementation thực sự gửi/nhận đúng, cũng không diễn đạt đầy đủ mọi quy tắc nghiệp vụ.

Với REST, Figure 9.6 và phần giải thích kế tiếp làm rõ mỗi cặp service có một thỏa thuận riêng về endpoint. Một contract theo ví dụ có thể kiểm tra HTTP method và path, header được yêu cầu, request body, rồi status code, headers và body của response. Nó xác nhận provider khớp với interaction đó; nó không kiểm thử sâu business logic bên trong provider. Phần logic ấy cần unit test ở đúng service sở hữu nó. (*Microservices Patterns*, chương 9, pp.330–331.)

Mỗi mũi tên giữa hai service là một ranh giới có thể thay đổi độc lập. Nếu muốn kiểm tra API bằng cách khởi chạy cả provider, consumer và toàn bộ dependency bắc cầu của chúng, bài test đã gần thành end-to-end: dựng môi trường phức tạp, chạy lâu và khó xác định bên nào làm sai. CDC thu hẹp câu hỏi về những interaction mà consumer thật sự dùng, rồi cho provider kiểm tra chúng mà không cần chạy mọi consumer thật. (*Microservices Patterns*, chương 9, p.331.)

Trong sơ đồ contract integration của Chương 10, API Gateway và Order Service được test ở hai đầu của REST interaction. Consumer-side test của `OrderServiceProxy` dùng contract để cấu hình WireMock, tức một HTTP server giả có thể trả response theo interaction đã khai báo. Provider-side test dùng contract để tạo test cho `OrderController` qua MVC harness với dependency mock. Cả hai test đi qua adapter thật cần kiểm tra nhưng không phải dựng toàn bộ service graph. (*Microservices Patterns*, chương 10, Figure 10.3, pp.353–355.)

Listing 10.2 cho thấy contract REST cần mô tả đủ hai message: request ghi HTTP method, path và header tùy chọn; response ghi status, header tùy chọn và body được mong đợi. Ví dụ `GET /orders/1223232` mong `200`, `Content-Type: application/json` và body có `orderId` cùng state. Contract kiểm tra kỳ vọng tại HTTP boundary; nó không tự chứng minh database đã lưu đơn đúng hoặc các side effect khác đã xảy ra. (*Microservices Patterns*, chương 10, p.354.)

Consumer-driven contract (CDC) ghi lại các interaction mà một consumer thật đang dùng. Nó không nhất thiết liệt kê mọi khả năng của provider. Điều đó có ích khi provider phục vụ nhiều client nhưng mỗi client chỉ cần một phần nhỏ. Tuy nhiên, contract test không thể phát hiện một behavior mà consumer chưa đưa vào test, và không nên biến contract của một consumer thành luật bắt mọi client mới phải theo.

Hãy phân biệt CDC với provider contract test dùng OpenAPI làm tài liệu tham chiếu. Kiểu thứ hai có thể phát hiện code provider lệch schema, nhưng một mình nó chưa chứng minh consumer gọi đúng cách hoặc provider thỏa kỳ vọng thực tế của tất cả consumer. Pact gọi kiểu kiểm tra mỗi interaction giữa consumer và provider là integration contract testing; schema validation và CDC giải quyết các câu hỏi gần nhau nhưng không giống nhau.

Vấn đề CDC giải quyết là: thay provider nhưng vẫn giữ được kỳ vọng của các consumer đang dùng nó, không cần khởi chạy mọi consumer thật. Consumer và provider team nên cùng xác định interaction; khi consumer công bố contract, provider build có thể kiểm tra nó trên đúng service đang build với downstream được stub. Nếu contract fail, ta biết consumer nào bị ảnh hưởng và có thể sửa hoặc thảo luận breaking change trước production.

## 11. CDC bắt đầu từ hành vi client đang dùng

Giả sử Checkout cần biết trạng thái authorization để quyết định xác nhận đơn. Contract của Checkout không cần mô tả toàn bộ API Billing. Nó cần request đủ để lấy một authorization, response có những field Checkout thật sự đọc và các trạng thái mà consumer xử lý.

Tạo contract cùng test client: test gửi request thật của client tới mock provider do framework tạo, mock kiểm tra request và trả response mẫu, rồi test xác nhận client hiểu response. Interaction được lưu thành artifact có thể chia sẻ. Như vậy contract không chỉ là file do ai đó viết tay; nó gắn với một test chứng minh consumer phát request và xử lý response.

Giữ expectation tối thiểu nhưng đúng nhu cầu. Nếu Checkout chỉ đọc `status`, bắt provider luôn có mười field không được sử dụng sẽ tạo coupling không cần thiết. Ngược lại, nếu Checkout cần `currency` để không diễn giải nhầm `100` thành USD thay vì JPY, contract phải giữ field và ý nghĩa ấy. “Chỉ kiểm tra phần dùng” không có nghĩa là bỏ qua thuộc tính có ảnh hưởng tới quyết định nghiệp vụ.

Một consumer có thể đóng góp test suite cho provider. Figure 9.7 minh họa các đội API Gateway, Order History và service khác cùng viết các interaction mà họ dùng với Order Service; pipeline triển khai của Order chạy toàn bộ suite ấy. Nếu một suite fail, provider biết kỳ vọng của consumer nào bị gãy và có thể sửa API hoặc trao đổi với đội đó. Đây là kiểm tra các interaction đã khai báo, không cần chạy toàn bộ consumer thật cùng lúc. (*Microservices Patterns*, chương 9, p.332.)

Newman minh họa cùng ý bằng Customer Service có hai consumer là Helpdesk và Web Shop. Mỗi đội viết contract test cho interaction mình thực sự dùng; pipeline của Customer Service chạy cả hai bộ kiểm tra với provider đang build và downstream được stub. Nếu một bộ fail, provider biết consumer nào có thể bị ảnh hưởng. Ở test pyramid, CDC nằm gần tầng service test vì nó kiểm tra một service với collaborator ngoài phạm vi đã thay thế, nhưng câu hỏi là consumer có thể tiếp tục dùng API như đã kỳ vọng không. (*Building Microservices*, chương 7, pp.164–165.)

Contract thường được mô tả **theo ví dụ**: một request và response cụ thể cho một interaction. Chỉ có schema chưa đủ để trả lời consumer sẽ gửi request nào và cần nhận response nào; vì vậy contract cần cả ví dụ trao đổi. Trong consumer test, framework dựng một provider giả từ contract: nó kiểm tra request mà client thực sự gửi, rồi trả response mẫu để test xác nhận client hiểu dữ liệu đó. Đây là test ở phía consumer; provider vẫn cần một test riêng để chứng minh implementation thật đáp ứng cùng ví dụ. (*Microservices Patterns*, chương 9, pp.332–333.)

## 12. Provider verification hỏi provider có đáp ứng interaction không

Pact file được tạo ở consumer rồi chạy ngược vào provider đang chạy cục bộ hoặc trong CI. Framework phát lại từng request, provider trả kết quả thật của ứng dụng, và verifier so response với phần tối thiểu consumer kỳ vọng. Provider setup state cần thiết trước mỗi interaction, chẳng hạn tạo authorization ở trạng thái đã được chấp thuận.

Consumer test trả lời “client có gửi request và xử lý response mẫu đúng không?”. Provider verification trả lời “provider hiện tại có tạo response thỏa interaction đó không?”. Chỉ ghép hai phía mới tạo ra bằng chứng contract; chạy riêng consumer test với mock hoặc riêng provider test với schema không chứng minh cặp này tương thích.

Chạy verification trước khi deploy để có feedback nhanh và dễ tái hiện. Pact khuyến nghị kiểm tra với instance provider cục bộ/CI; dependency downstream có thể được stub, còn database nhẹ có thể chạy thật nếu phù hợp. Chỉ stub lớp dưới bước parse và validate input, nếu không dữ liệu sai có thể được bỏ qua cùng stub.

Trong workflow Pact của chương này, consumer tạo expectation qua DSL, chạy nó với mock server cục bộ để kiểm tra client và sinh Pact JSON. JSON đó trở thành artifact để provider build lấy về và verify trên API thật; kho artifact hoặc Pact Broker có thể giữ nhiều contract version, chẳng hạn consumer đang production và consumer build mới nhất. JSON giúp consumer viết bằng một ngôn ngữ và provider verify bằng ngôn ngữ khác. Sách kể Pact bắt đầu là công cụ nội bộ của RealEstate.com.au, ban đầu viết cho Ruby; ở thời điểm xuất bản có thêm cổng JVM và .NET, với Beth Skurrie dẫn dắt phần lớn quá trình phát triển. Sách phân biệt Pacto—công cụ ghi interaction client/server rồi tạo expectation tương đối tĩnh—với Pact, nơi consumer tái tạo expectation theo mỗi build. Tên tool, DSL và các port ngôn ngữ ở đây phản ánh thời điểm xuất bản.

Ví dụ Spring Cloud Contract tiếp tục bằng hai test adapter. Provider test dùng class sinh từ contract để cấu hình `OrderController` cùng mock dependency và kiểm tra response mà API trả về. Consumer test khởi chạy proxy của API Gateway, dùng Stub Runner lấy contract artifact để cấu hình WireMock trên cổng động, rồi trỏ proxy tới stub đó. Listing 10.4 bắt đầu cấu hình này ở p.355; phần chạy test và các nhánh cụ thể nằm ngoài block hiện tại. Spring Cloud Contract, Rest Assured Mock MVC và Stub Runner là bộ công cụ được sách dùng tại thời điểm xuất bản, không phải lựa chọn bắt buộc hiện nay. (*Microservices Patterns*, chương 10, pp.353–355.)

Trong ví dụ Spring Cloud Contract của sách, team consumer viết contract HTTP gồm request và response rồi chuyển cho team Order Service. Code test phía provider được tạo từ contract để gọi Order Service thật và so response. Team provider đóng gói các contract đã qua test thành JAR, publish lên Maven; API Gateway tải artifact ấy và dùng nó để chạy integration test ở phía mình. Đó là workflow của ví dụ ở thời điểm sách xuất bản, khác với Pact JSON workflow vừa mô tả; điều cần giữ là hai phía kiểm tra cùng interaction, không phải tên công cụ hay cách đóng gói cũ. (*Microservices Patterns*, chương 9, pp.333–335.)

Figure 9.8 cho thấy thứ tự cụ thể: đội API Gateway viết contract; đội Order Service dùng contract để tạo và chạy test lên Order Service thật; sau khi qua test, đội này publish JAR contract lên Maven; đội API Gateway lấy JAR đó để viết integration test cho gateway. Listing 9.1 minh họa `GET /orders/1223232` và response `200` với `Content-Type: application/json` cùng body JSON mẫu. Contract lúc này vừa cung cấp dữ liệu test, vừa diễn tả hành vi mong đợi ở ranh giới. Ví dụ Spring/Maven phản ánh cách làm tại thời điểm sách xuất bản, không phải khuyến nghị dùng nguyên toolchain ấy hiện nay. (*Microservices Patterns*, chương 9, pp.334–335.)

## 13. Provider state chia một câu chuyện thành interaction độc lập

Một request đăng nhập có thể cần user đã tồn tại; request đọc hóa đơn cần invoice ở trạng thái cụ thể. Provider state khai báo precondition của một interaction và setup dữ liệu trước khi phát lại request. Nó giúp test mỗi interaction trong điều kiện biết trước thay vì phụ thuộc vào một chuỗi request chạy ngầm.

Ví dụ, không cần một pact test “tạo user rồi đăng nhập” để chứng minh cả hai endpoint. Có thể có interaction riêng cho `POST /users`, và interaction login với provider state “user đã tồn tại”. Mỗi test hỏi một điều và khi login fail, biết precondition nào cần kiểm tra.

Provider state không nên trở thành cách gọi live service phụ để dựng state, vì điều đó lại ghép test vào hệ đang chạy. Setup nên kiểm soát được dữ liệu của provider trong test. Nếu state chỉ dựng một response giả qua mock dependency trước khi provider parse request, verification có thể tạo false confidence.

## 14. Message contract kiểm tra payload bất đồng bộ, không kiểm tra broker toàn diện

Với publish/subscribe, consumer cần một message có hình dạng và metadata phù hợp; provider cần phát message đúng channel và nội dung. Message contract có thể chạy consumer handler với một message mẫu, rồi kiểm tra code phát message với contract tương ứng. Cách này tách hai bên mà không phải khởi động toàn bộ Kafka/RabbitMQ cluster chỉ để so cấu trúc một event. *Microservices Patterns* diễn đạt cùng ranh giới bằng một ví dụ domain event: provider test xác nhận service phát event khớp contract; consumer test xác nhận handler đọc được event đó. (*Microservices Patterns*, chương 9, p.335.)

Với async request/reply, interaction gồm command/message đầu vào và reply mong đợi, mỗi thứ có channel, body và headers. Consumer-side test kiểm tra proxy cấu trúc command và xử lý reply; provider-side test gửi command mẫu vào handler và xác nhận reply. Hình dạng message giống nhau không chứng minh thứ tự, durability, redelivery, partitioning, consumer lag hoặc broker authorization; đó là các câu hỏi cần integration/operational test riêng.

Trong ví dụ của sách, consumer-side test cấu hình subscriber giả để nhận request và trả response đã định trước; provider-side test đưa request trong contract vào handler thật rồi đối chiếu reply. Hai phía kiểm tra cùng một interaction bất đồng bộ, nhưng không kiểm tra cơ chế giao nhận của broker. (*Microservices Patterns*, chương 9, p.335.)

Đừng gộp unit test của message handler với message contract test. Listing 9.7 kiểm tra một handler cụ thể có ánh xạ `RestaurantCreated` sang lời gọi `createMenu` hay không. Message contract test kiểm tra producer và consumer cùng hiểu hình dạng/nội dung payload. Cả hai không khởi động broker trong ví dụ này, nên delivery, redelivery, ordering và acknowledgement vẫn cần integration test riêng nếu đó là rủi ro cần kiểm soát. (*Microservices Patterns*, chương 9, pp.345–346.)

Integration test publish/subscribe kiểm tra riêng adapter ở hai đầu nhưng dùng cùng contract. Figure 10.4 và Listing 10.5 mô tả event `OrderCreated` bằng channel, body và headers; `label` cho consumer test biết cần kích hoạt event nào, còn `triggeredBy` nối provider test với hook cần gọi. Consumer-side test phát event theo contract qua messaging stub rồi xác nhận `OrderHistoryEventHandlers` gọi đúng DAO. Provider-side test gọi publisher thật qua lớp test được sinh từ contract và so event phát ra với message kỳ vọng. Listing 10.6 dùng in-memory messaging để test nhanh; nó không chứng minh broker thật giao event. (*Microservices Patterns*, chương 10, pp.356–359.)

Async request/reply cần contract cho cả command và reply. Listing 10.8 ghi channel, body và headers của hai message. Theo góc nhìn provider trong contract của sách, `messageFrom` nêu kênh mà Kitchen Service đọc command đến, còn `sentTo` nêu kênh saga nhận reply. Figure 10.5 cho thấy consumer-side test kiểm tra proxy gửi command đúng cấu trúc và xử lý reply, trong khi provider-side test kiểm tra handler nhận command và phát reply phù hợp. Listing 10.9 dùng `KitchenServiceProxy` cùng `SagaMessagingTestHelper` để gửi command rồi chờ reply qua in-memory messaging; nhờ vậy test kiểm tra logic proxy mà không khởi chạy broker. Broker, redelivery và timeout vẫn cần test ở tầng thích hợp nếu behavior đó là mục tiêu. (*Microservices Patterns*, chương 10, pp.360–363.)

Listing 10.10 hoàn tất cặp test ở phía provider: test sinh từ contract gửi command mẫu vào `KitchenServiceCommandHandler`, thay `KitchenService` bằng mock rồi so reply với output message đã khai báo. Nhờ vậy ta kiểm tra handler chuyển command thành lời gọi service và reply ra sao. Nó vẫn không chứng minh broker thật giao message hay service khác phản hồi như vậy. (*Microservices Patterns*, chương 10, p.364.)

Trong cách trình bày của chương 9, contract cho asynchronous request/reply gồm cả request message lẫn response message. Provider-side test gọi API bằng request trong contract và so reply; consumer-side test cấu hình stub subscriber để nhận request và trả response đã khai báo. Hai test xác nhận hai phía của interaction, còn delivery, ordering và retry của broker vẫn cần kiểm tra riêng. (*Microservices Patterns*, chương 9, p.335.)

Ví dụ, event `OrderAuthorized` nên nói rõ nó có nghĩa khoản tiền đã được authorization, không phải đã capture. Consumer có thể dùng snapshot tại thời điểm phát hoặc chỉ nhận `order_id`; contract phải làm rõ field nào consumer thật sự dùng và dữ liệu có thể cũ tới mức nào. Nếu contract ghi sai ngữ nghĩa, test hoàn toàn có thể xanh cho một hiểu lầm chung.

## 15. Contract không phải test nghiệp vụ đầy đủ

Một contract có thể xác nhận response chứa `status: AUTHORIZED`, nhưng chưa chắc hệ thống đã thu tiền, ghi journal, gửi event đúng thứ tự hay xử lý hai yêu cầu trùng an toàn. Contract giữ một phần giao tiếp tối thiểu; business invariant thường cần unit/service-level tests, integration với persistence, hoặc một vài acceptance test.

Pact interaction thường độc lập. Nếu một quy trình có state machine gồm reserve hàng, authorize payment, confirm order và gửi email, một contract interaction không chứng minh cả quy trình chạy đúng. Tách interaction giúp feedback chính xác; giữ thêm test workflow có chọn lọc để xác nhận orchestration, bù trừ và state transition.

Contract cũng không thay cho review khi đổi API. Người tiêu dùng có thể đang kỳ vọng sai hoặc test thiếu trường hợp lỗi. Consumer-driven không có nghĩa consumer đơn phương áp đặt mọi quyết định; hai đội cần trao đổi ý nghĩa, ownership, deadline, lỗi, deprecation và thời điểm triển khai.

CDC chỉ vận hành tốt khi consumer và provider có đủ trao đổi, tin cậy để thống nhất interaction. Nếu provider là bên thứ ba và hai bên ít có cơ hội trao đổi, một vài integration test phạm vi rộng hơn quanh thành phần đó có thể thực tế hơn. Với API công khai có rất nhiều consumer, provider có thể tự đóng vai consumer hoặc cùng một nhóm đại diện xác định những interaction quan trọng. Số consumer càng lớn thì hậu quả của breaking change càng rộng, nên việc biết rõ từng kỳ vọng đang được dùng càng có giá trị.

Hãy xem CDC như biên bản có thể chạy được của những cuộc trao đổi ấy. Khi contract fail, đó là tín hiệu để hai đội bàn xem API đang đổi ra sao và consumer nào cần thời gian thích nghi, chứ không chỉ là một job CI đỏ. Nếu hàng nghìn consumer bên ngoài đang phụ thuộc vào API, breaking change có thể rất tốn kém; khi ấy contract và trao đổi về cách API tiến hóa càng quan trọng. (*Building Microservices*, chương 7, p.147.)

## 16. Kiểm tra tính tương thích trước khi phát hành

Đổi Billing trả `APPROVED` thành `AUTHORIZED`. Nếu Checkout contract chỉ chấp nhận `APPROVED`, provider verification sẽ fail, và đây là feedback đúng: provider mới không đáp ứng client hiện vẫn tồn tại. Hãy mở rộng theo nhiều bước:

1. Billing tạm thời hỗ trợ cả hai cách biểu diễn, hoặc thêm field mới mà consumer cũ vẫn bỏ qua được.
2. Checkout cập nhật để hiểu giá trị mới, chạy consumer test và phát hành.
3. Kiểm tra contract của mọi consumer đang chạy, gồm phiên bản đang production.
4. Chỉ gỡ giá trị cũ khi bằng chứng cho thấy không còn consumer cần nó và quy trình rollback không phụ thuộc nó.

Thêm một enum value thường không tương thích với consumer đóng danh sách enum. Thêm field có thể tương thích về cú pháp nhưng vẫn phá semantics nếu nó làm đổi quyết định. “Schema version mới” không tự tạo migration an toàn; các phiên bản cần cùng tồn tại trong một cửa sổ triển khai.

Pact Broker có thể lưu contract và kết quả provider verification; `can-i-deploy` so sánh phiên bản sắp triển khai với các phiên bản tích hợp mà Broker biết đang có trong môi trường đích. Vì vậy, pipeline cần ghi nhận từng deployment thành công để Broker biết đúng phiên bản và môi trường. Nếu deployment record hoặc kết quả verification thiếu hay cũ, câu trả lời chỉ phản ánh ma trận Broker đang có, không bảo đảm production thực tế vẫn ở trạng thái ấy. Hãy kiểm tra một phiên bản cụ thể với một môi trường cụ thể, thay vì chỉ hỏi “bản mới nhất”. Đây là mô hình deployment hiện hành của Pact Broker; chi tiết CLI phụ thuộc phiên bản Broker đang dùng.

Newman gọi cách gán một version chung cho nhiều service là metaversion. Nó có vẻ tiện vì cho biết một tổ hợp đã chạy cùng nhau, nhưng nếu trở thành đơn vị phát hành thường xuyên, các đội sẽ bắt đầu triển khai nhiều service cùng lúc và vô tình tạo coupling. E2E fan-in nên xác nhận một số journey mà không làm mất khả năng deploy riêng từng service; giữ manifest các service đang chạy để chẩn đoán, đừng biến nó thành điều kiện mọi service phải nâng cấp đồng bộ.

## 17. Pipeline nhiều tầng cho feedback nhanh và bằng chứng phù hợp

Một pipeline có thể chạy unit test khi code thay đổi; chạy consumer contract khi client thay đổi; chạy provider verification khi provider thay đổi hoặc contract mới được công bố; chạy integration tests với database/broker thật ở tầng riêng; rồi chạy một vài component/E2E khi deploy artifact.

Figure 9.9 minh họa một pipeline theo thứ tự **pre-commit → commit → integration → component → deploy → production**. Trước commit, lập trình viên chạy unit test. Stage commit biên dịch service, chạy unit test và static analysis; các stage sau lần lượt kiểm tra integration, component rồi triển khai. Càng về sau, test thường kỹ hơn và môi trường gần production hơn, nhưng thời gian chạy tăng nên feedback chậm dần. Ví dụ của sách có thể chèn một bước thủ công, như xác nhận test trên staging trước khi đi tiếp; pipeline vì vậy không nhất thiết phải tự động tuyệt đối mới hữu ích. (*Microservices Patterns*, chương 9, pp.335–336.)

Giai đoạn nhanh nên chặn lỗi sớm. Test chậm vẫn cần, nhưng chạy ít hơn hoặc theo lịch/nhóm phù hợp. Nếu mọi test E2E chạy đồng bộ cho mọi commit và phải deploy cả hệ thống, hàng đợi pipeline có thể dài hơn nhịp phát triển; team bắt đầu bỏ qua test hoặc phát hành theo batch lớn. Khi đó bộ test đang làm giảm feedback thay vì tăng confidence.

Broker và CI giúp chia sẻ artifact và verification result giữa nhiều repository. Tuy nhiên, chúng không thay thế local reproducibility hay trao đổi giữa đội. Contract phải được tạo và verify tự động từ code thật; cập nhật file thủ công có thể khiến test so provider với contract cũ và báo xanh giả. Các con số phiên bản plugin trong sách là ví dụ lịch sử, không nên sao chép thành dependency hiện tại.

Một cách gom E2E là cho pipeline của từng service chạy unit/service tests riêng, rồi fan-in các build thành một stage E2E dùng chung. Stage này phải quyết định phiên bản consumer nào đi cùng provider: bản đang production, build mới nhất hay một phiên bản được ghim; nếu không, kết quả không trả lời rõ tổ hợp nào đã được thử. Fan-in cũng tránh mỗi service tự dựng lại cả cụm và chạy lặp cùng hành trình. Đổi lại, một lỗi ở stage dùng chung có thể chặn nhiều pipeline: trong khi sửa, thay đổi từ các nhóm upstream vẫn tiếp tục tới và dồn thành đợt release lớn hơn. Chặn toàn bộ check-in khi suite chạy bảy giờ thường không thực tế, nhưng để hàng đợi tích tụ cũng làm phạm vi release và rủi ro tăng.

Newman kể E2E từng chạy một ngày, thậm chí một bộ regression của dự án mất sáu tuần. Chạy song song bằng công cụ kiểu Selenium Grid có thể rút thời gian, nhưng không thay cho việc loại bỏ test trùng và bỏ test không còn trả lời câu hỏi hữu ích. Chậm cộng với flaky khiến nhóm biết build hỏng quá muộn; hãy quản lý coverage và thời gian như một tài sản cần được chăm sóc.

Loại test thừa thường khó về mặt tổ chức: ít ai được khen vì xóa test, nhưng người xóa có thể bị trách nếu bug lọt qua. Vì vậy, việc cắt giảm cần dựa trên hành vi nào đang được kiểm tra, test nào trùng nhau và rủi ro nào còn được một tầng khác quan sát; chỉ “muốn suite nhanh hơn” thì chưa đủ.

## 18. Component test kiểm tra một service như hộp đen

Component test dựng một service cùng phần hạ tầng tối thiểu, gửi request qua boundary công khai và quan sát response/message/state cần thiết. Những downstream không thuộc SUT có thể là stub. Điều này kiểm tra được routing trong service, serialization, wiring và sự phối hợp một số adapter mà unit test bỏ qua.

Có hai mức độ. Dùng in-memory fake có thể làm test nhanh và lặp lại, nhưng fake database hoặc broker có thể khác product thật ở transaction, constraint, serialization và delivery. Chạy container của service cùng database hoặc broker thật gần với artifact phát hành hơn nhưng tốn tài nguyên, setup chậm và dễ nhiễu nếu state không cô lập.

Chọn theo câu hỏi. Nếu cần kiểm tra rule phân loại `AUTHORIZED` thì unit test đủ. Nếu cần xác nhận HTTP handler, middleware và JSON encoder đi cùng nhau thì component test hữu ích. Một ví dụ như Order Service có thể chạy trong container cùng MySQL và Kafka test, nhận một command rồi kiểm tra API hoặc event kết quả; các dependency khác được thay bằng stub. Nếu cần biết PostgreSQL constraint thật hoạt động, gọi đúng database. Không cần biến mọi component test thành một bản production hoàn chỉnh.

Service test vẫn deploy service thật để kiểm tra năng lực của nó qua boundary trực tiếp; chỉ các downstream collaborator ngoài phạm vi mới bị thay bằng stub. Ví dụ, khởi chạy Customer Service cùng stub Loyalty Points Bank rồi cấu hình service kết nối tới stub, trả số điểm biết trước cho từng customer. Mountebank là ví dụ công cụ trong ấn bản sách: test gửi lệnh qua HTTP để chọn port và protocol cho endpoint, định nghĩa request expectation cùng response; có thể thêm hoặc gỡ endpoint khi cần để một server mô phỏng nhiều dependency. Sách nêu TCP, HTTP và HTTPS; Node.js bên trong không quan trọng với service gọi tới nó. Tên và phiên bản công cụ là lịch sử; điều cần giữ là stub có thể lập trình, tái sử dụng và cho phản hồi xác định.

Khi chọn cách chạy component test, phân biệt **in-process** và **out-of-process**. In-process khởi động service trong cùng process với test, thường dùng database/broker giả hoặc in-memory và stub cho service khác. Cách này nhẹ, nhanh, nhưng không chạy đúng gói có thể triển khai. Out-of-process đóng gói service như khi phát hành và chạy thành process/container riêng; có thể dùng MySQL, Kafka thật cho hạ tầng nhưng vẫn stub các service nghiệp vụ ở downstream. Cách này kiểm tra sát artifact và wiring hơn, đổi lại cần dựng môi trường, chờ lâu hơn và dễ lỗi do hạ tầng hoặc dữ liệu dùng chung. Không nhất thiết phải chọn “mọi thứ thật” hoặc “mọi thứ giả”: chọn từng dependency theo câu hỏi test cần trả lời. (*Microservices Patterns*, chương 10, pp.369–370.)

Contract có thể giúp tạo stub cho dependency, nhưng bộ contract test có thể nặng nếu phải publish/tải JAR qua Maven; các giá trị sinh động cũng khó mô tả bằng contract. Với component test, stub trực tiếp bằng WireMock cho HTTP hoặc thư viện test messaging cho event thường đơn giản hơn. Figure 10.7 minh họa lựa chọn out-of-process cho FTGO: Order Service chạy trong Docker, MySQL và Kafka cung cấp hạ tầng, còn các service nghiệp vụ ngoài SUT được stub. Cucumber chạy các scenario qua API của service. Listing 10.13 dùng `SagaParticipantStubManager` để làm Accounting Service trả lời thành công với thẻ hợp lệ hoặc từ chối với thẻ hết hạn. Các tên plugin và thư viện trong đây thuộc toolchain của sách; nguyên tắc quan trọng là giữ rõ service nào là SUT, dependency nào thật và dependency nào được điều khiển bằng stub. (*Microservices Patterns*, chương 10, pp.369–371.)

Listings 10.14–10.16 cho thấy các bước đó nối với boundary thật ra sao. `When` gửi `POST /orders` tới Order Service và giữ response; `Then` lấy `orderId`, xác nhận HTTP thành công rồi dùng `eventually()` để đọc lại `GET /orders/{id}` cho đến khi order đạt trạng thái mong đợi. Bước kiểm tra event dùng `MessageTracker` để xác nhận domain event đã được phát. `eventually()` giúp test đợi một kết quả bất đồng bộ có thể quan sát thay vì dựa vào một khoảng `sleep` đoán trước. Các assertion này xác nhận hành vi của Order Service trong môi trường test, không thay cho bằng chứng vận hành dài hạn của broker. (*Microservices Patterns*, chương 10, pp.372–374.)

Vì component test dựng service và hạ tầng nên sách tách chúng khỏi `./gradlew test` thường ngày, đặt ở thư mục riêng và chạy bằng task `componentTest`. Docker Compose khởi chạy service/dependency cần thiết, Gradle đảm bảo Docker image đã được build rồi mới chạy test, và container được dừng sau đó. Ví dụ trong sách mất vài phút và phụ thuộc toolchain Java/Gradle/Docker của thời điểm xuất bản; điều cần giữ là chạy suite chậm ở stage riêng, có lệnh rõ ràng và môi trường được dựng/dọn tự động. (*Microservices Patterns*, chương 10, pp.374–375.)

## 19. Acceptance test diễn tả hành vi nghiệp vụ ở boundary

Acceptance test dùng ngôn ngữ người dùng hoặc domain để ghi kết quả cần đạt, thay vì gọi tên class nội bộ. Một kịch bản có thể là:

```gherkin
Given authorization A-19 đang ở trạng thái AUTHORIZED
When Checkout đọc trạng thái của A-19
Then đơn chuyển từ PENDING sang CONFIRMED
And OrderConfirmed mang đúng order_id của đơn
```

`Given` thiết lập state, `When` là hành động được đánh giá, `Then` mô tả kết quả quan sát được. Có thể viết bằng Gherkin hoặc test code dễ đọc; DSL tự nó không làm test thành acceptance. Điều quan trọng là scenario có ý nghĩa nghiệp vụ, có dữ kiện kiểm tra được và chạy trên implementation thật ở boundary đã chọn.

Nếu kịch bản văn bản và step definitions được duy trì riêng, chúng có thể lệch nhau: câu nói “phát đúng một lần” nhưng code chỉ kiểm tra event tồn tại. Coi scenario executable là nguồn kiểm tra, hoặc có cơ chế đối chiếu rõ; đừng để tài liệu đẹp thay bằng chứng.

Gherkin tổ chức ví dụ thành **feature** và các **scenario**. Feature thường có tên cùng phần mô tả ngắn về mục đích nghiệp vụ; mỗi scenario nêu một tình huống cụ thể theo Given–When–Then. Cucumber chạy các câu đó bằng step definitions: `Given` dựng điều kiện ban đầu, `When` thực hiện hành động, `Then` kiểm tra kết quả, còn `And` nối thêm bước cùng loại. Cách này bỏ bước dịch thủ công từ câu chuyện sang test code, vốn dễ làm hai bản lệch nhau. Nhưng scenario chỉ có giá trị kiểm thử khi các bước nối tới implementation ở boundary đã chọn và `Then` kiểm tra một kết quả quan sát được. (*Microservices Patterns*, chương 10, pp.366–368.)

Trong ví dụ Order Service, scenario đặt đơn thành công và scenario bị từ chối vì thẻ hết hạn mô tả hai kết quả nghiệp vụ khác nhau. Step definition của `Given` cấu hình stub participant để saga nhận reply tương ứng; các bước còn lại sẽ gọi service và quan sát trạng thái/event ở boundary. Đây là acceptance test vì câu hỏi là khách hàng có đặt được đơn trong những điều kiện đó không, chứ không phải class nội bộ nào đã được gọi. Figure 10.7 cho thấy feature, step definitions, Order Service và các dependency test phối hợp thành component test. (*Microservices Patterns*, chương 10, pp.366–371.)

## 20. End-to-end test giữ lại một số hành trình giá trị cao

E2E chạy hành trình qua nhiều service, database và hạ tầng để tìm lỗi wiring, routing, cấu hình hoặc integration mà các lớp dưới bỏ sót. Nó hữu ích cho một hành trình quan trọng như đặt hàng rồi kiểm tra trạng thái cuối.

Nhưng mỗi service và dependency được đưa vào làm tăng số điểm có thể fail vì sản phẩm, môi trường hoặc dữ liệu. Một test mất vài phút có thể fail vì DB chưa sẵn sàng thay vì logic thay đổi; khi cả pipeline có hàng trăm test loại này, xác định nguyên nhân và lặp lại trở nên khó. Vì vậy nên chọn vài hành trình đại diện, không nhân bản mọi nhánh nghiệp vụ ở đỉnh pyramid.

Một chiến lược gọn là một test người dùng bao phủ tạo đơn, đọc trạng thái và hủy đơn; các lỗi enum, validation và transition kiểm tra thấp hơn. Khi E2E phát hiện bug, hãy thêm regression test sát nơi bug phát sinh nhất mà vẫn bắt được bug đó. Giữ E2E nếu nó bảo vệ một wiring/flow chỉ toàn hệ mới quan sát được.

E2E có thể điều khiển giao diện bằng browser hoặc mô phỏng hành động người dùng như upload file; nó ghép nhiều service và hạ tầng để kiểm tra một hành trình thật. Khi Customer Service đổi mà Helpdesk hoặc web shop có thể bị ảnh hưởng, một hành trình qua các service này giúp tìm lỗi wiring và tương thích mà test riêng từng service không thấy. Đổi lại, pipeline của một service sẽ chậm nếu luôn phải deploy cả hệ thống để chạy mọi E2E. Bắt đầu với một số ít hành trình quan trọng và giữ test hẹp hơn ở boundary để chẩn đoán nhanh.

Sách minh họa hai cách đặt E2E vào pipeline. Cách đơn giản là nối stage E2E vào cuối pipeline của Customer Service: build → unit test → service test → E2E. Nhưng khi test gọi Helpdesk và web shop, đội phải chọn rõ sẽ dùng phiên bản đang chạy ở production hay các artifact mới đang được kiểm thử. Một cách khác là để từng service có build, unit test và service test riêng, rồi cho chúng hội tụ vào một stage E2E chung. Cách này tránh việc mỗi pipeline tự dựng và triển khai cả hệ thống; đổi lại, stage chung vẫn cần một tập phiên bản tương thích và cách tạo môi trường tích hợp xác định. “Fan-in” chỉ mô tả cách nối pipeline, không tự giải quyết việc chọn phiên bản hay làm test bớt phụ thuộc vào môi trường.

Với một hoặc hai service, E2E có thể vẫn vừa sức; khi thêm nhiều service và tạo test mới cho từng story, số tổ hợp có thể phình theo kiểu tích Descartes. Newman khuyên giữ một số rất nhỏ—chỉ mức hai chữ số thấp ngay cả với hệ thống phức tạp—cho các journey giá trị cao như đặt CD, trả sản phẩm hoặc tạo khách hàng mới. Các journey này cần được thống nhất và cùng sở hữu; nhánh nghiệp vụ còn lại nên kiểm tra trong service isolation. Một test thành công ở đây cho thấy journey đã chạy trong tổ hợp đã thử, không phải mọi permutation đều an toàn.

Khi nhóm đã cải thiện CDC, monitoring và cách triển khai, có thể giảm dần E2E tiền production; ở một số hệ thống, các hành trình E2E cũ chuyển thành semantic monitoring trên production để kiểm tra kết quả có ý nghĩa với người dùng. Lúc mới học contract và xây cơ chế vận hành, E2E giống bánh phụ: một safety net hữu ích trong lúc nhóm đổi một phần thời gian phát hành lấy rủi ro thấp hơn. Mức E2E phù hợp còn tùy khẩu vị rủi ro của tổ chức. Dù chạy rất nhiều test trước release, ta vẫn không thể chứng minh đã loại bỏ mọi lỗi; monitoring và khả năng xử lý sự cố trong production vẫn cần thiết.

Figure 10.8 đặt E2E ở đỉnh pyramid: test phải khởi chạy cả application cùng các service và infrastructure cần thiết. Mỗi dependency thêm vào khiến setup lâu hơn và tăng cơ hội fail vì môi trường; vì vậy cả suite thường chậm, dễ giòn và tốn công phát triển. Sách khuyên viết rất ít E2E, không tạo một test lớn cho từng story. Thay vào đó, một **user-journey test** có thể tạo order, sửa số lượng, rồi hủy order; các nhánh nghiệp vụ còn lại được kiểm tra ở component hoặc tầng thấp hơn.

Listing 10.17 viết hành trình ấy bằng Gherkin. Scenario có nhiều hành động liên tiếp và kiểm tra kết quả sau mỗi bước: đơn được tạo, tổng tiền thay đổi khi thêm món, rồi trạng thái chuyển sang `CANCELLED`. Đây vẫn là acceptance test hướng nghiệp vụ, nhưng E2E vì các bước chạy qua toàn application thay vì một service. Để chạy, FTGO dùng Docker Compose khởi động mọi service; ngay cả ứng dụng mẫu cũng mất khoảng bốn đến năm phút dựng container và chạy test. Thời gian này là số đo trong ví dụ sách, không phải dự báo cho mọi hệ thống. Càng có nhiều service, hãy càng ưu tiên test có phạm vi hẹp; giữ E2E cho những hành trình có giá trị cao mà các tầng dưới không thể quan sát trọn vẹn. (*Microservices Patterns*, chương 10, pp.375–376.)

## 21. Test dữ liệu và persistence cần state có thể lặp lại

Test persistence phải đặt ra một điều kiện ban đầu rồi đọc state sau thao tác. Ví dụ, tạo database trống với bảng authorization, gọi repository để lưu `AUTHORIZED`, rồi đọc lại qua đường đọc sản phẩm. Nếu chỉ mock SQL driver và assert rằng code gọi `Exec`, test chưa chứng minh SQL hợp lệ, mapping đúng hoặc constraint thật.

Fixture dùng chung làm test chạy nhanh hơn lúc đầu nhưng có thể tạo phụ thuộc thứ tự. Test A thay đổi fixture, test B vô tình dựa vào kết quả đó; chạy riêng thì xanh nhưng chạy suite song song thì fail. Tạo dữ liệu theo test, dùng ID duy nhất, isolate schema/transaction, và dọn sau mỗi test khi có thể. Nếu một thao tác gửi email, gọi payment hoặc publish event, rollback DB không thể thu hồi side effect ấy.

Test double không phải lựa chọn nhị phân giữa mock hoàn toàn và production nguyên vẹn. Có thể dùng database thật với provider stub; hoặc broker thật nhưng downstream consumer giả; hoặc service thật với HTTP provider giả. Chọn tập dependency thật theo semantics đang cần xác nhận.

Ví dụ persistence trong Chương 10 kiểm tra `OrderRepository` với database thật qua JPA. Chu trình có thể gồm Setup—tạo schema và state biết trước; Execute—thực hiện thao tác database; Verify—đọc lại state và đối chiếu cả object; Teardown—rollback thay đổi nếu test setup cần. Listing 10.1 tách thao tác thành hai transaction: transaction đầu lưu Order, transaction sau tải lại rồi kiểm tra state, restaurant ID, consumer ID và line items. Đọc trong transaction khác giúp test không chỉ nhìn thấy object còn trong persistence context. Ví dụ dùng JPA tạo schema và không dựa vào state tồn tại trước đó nên không cần rollback các thay đổi; đây là lựa chọn của setup trong sách, không phải quy tắc cho mọi database test. (*Microservices Patterns*, chương 10, pp.351–352.)

Vì test cần semantics của engine chứ không chỉ lời gọi repository, database phải thực sự chạy khi test. Sách nêu container Docker làm cách khởi chạy instance riêng trong quá trình kiểm thử, và nhắc Docker Compose Gradle plugin như ví dụ tự động hóa việc khởi chạy service. Có thể dùng MySQL theo cùng nguyên tắc cho persistence integration test. Chi tiết plugin thuộc toolchain của sách; nguyên tắc cần giữ là phiên bản engine và fixture phải được kiểm soát để test lặp lại được. (*Microservices Patterns*, chương 10, p.352.)

## 22. Thử lỗi có ranh giới để kiểm tra partial failure

Happy path chỉ cho biết mọi dependency trả lời trong điều kiện thuận lợi. Distributed flow cần vài kịch bản có mục tiêu: timeout sau khi side effect có thể đã commit; response lỗi tạm thời; message giao hai lần; dependency không sẵn sàng; dữ liệu không hợp lệ; hoặc một bước thành công trước khi bước sau thất bại.

Với Checkout và Billing, hãy thử riêng trường hợp: Billing chưa xử lý; Billing đã authorize nhưng response mất; hoặc Billing từ chối rõ. Ba trường hợp đòi hỏi cách xử lý khác nhau. Timeout tạo kết quả chưa biết; từ chối là kết quả nghiệp vụ; unavailable có thể retry trong deadline. Gộp hết thành “payment failed” có thể khiến hệ thống authorize lại hoặc bù trừ sai.

Fault injection hữu ích nếu phạm vi, điều kiện dừng và tác động được kiểm soát. Chèn delay hoặc lỗi vào dependency test có thể kiểm tra deadline, trạng thái pending và retry policy. Nhưng một bài test bơm lỗi không chứng minh hệ thống chịu mọi dạng sự cố; không chạy thử có side effect với production data trừ khi có kiểm soát rõ và được thiết kế như hoạt động vận hành riêng.

Khi cần kiểm tra cả cách tổ chức khôi phục, bài tập có thể mở rộng từ một dependency giả lập sang một failure domain thật. Newman kể về DiRT của Google, nơi nhóm diễn tập các thảm họa như mất cả trung tâm dữ liệu; ông cũng mô tả các công cụ Netflix tại thời điểm viết sách: Chaos Monkey làm hỏng máy ngẫu nhiên, Chaos Gorilla mô phỏng mất một availability zone, còn Latency Monkey thêm độ trễ mạng. Tên công cụ và cách triển khai là ví dụ lịch sử, không phải danh sách việc mọi đội phải bật. Một bài tập như vậy cần giả thuyết cụ thể, phạm vi ảnh hưởng nhỏ nhất có thể, người chịu trách nhiệm, điều kiện dừng và đường khôi phục đã thử; bắt đầu bằng môi trường kiểm thử hoặc một lát cắt production có giới hạn.

## 23. Flaky test làm hỏng độ tin cậy của tín hiệu

Test flaky khi cùng một code và cùng mục tiêu có lúc xanh, lúc đỏ vì lịch chạy, thời gian, network hoặc state chưa được kiểm soát. Nếu nhóm quen rerun tới khi xanh, họ dần chấp nhận failure thật bị che bởi retry — một dạng normalization of deviance.

Khi fail, trước tiên giữ log, seed, version dependency và điều kiện môi trường để tìm nguyên nhân. Tách assertion sản phẩm khỏi setup, làm test data độc lập, dùng synchronization thay sleep cứng nếu test concurrency, kiểm soát clock khi thời gian là input, và dừng phụ thuộc external test API không ổn định nếu nó không phải SUT. Newman dẫn bài “Eradicating Non-Determinism in Tests” của Martin Fowler: thu nhỏ và sửa test flaky; nếu chưa thể sửa ngay, tách nó khỏi suite chặn phát hành thay vì lặp lại đến khi tình cờ xanh. Có thể bỏ phụ thuộc chạy nhiều thread, làm môi trường ổn định hơn, chuyển kiểm tra sang phạm vi nhỏ hơn hoặc chỉnh SUT để dễ test. Nếu tạm disable để unblock pipeline, ghi owner, lý do và deadline sửa; không âm thầm bỏ test.

Chỉ rerun không phải cách sửa. Nếu lỗi nằm ở code không xác định hoặc race, rerun có thể che regression. Nếu lỗi do test harness, cần chứng minh test vẫn quan sát được hành vi cần bảo vệ sau khi harness đổi.

Newman liên hệ việc coi test đỏ thất thường là chuyện bình thường với “normalization of deviance”, thuật ngữ được Diane Vaughan phân tích trong The Challenger Launch Decision: Risky Technology, Culture, and Deviance at NASA (1996). Footnote của chương trỏ tới cuốn sách này.

## 24. E2E và bộ test lớn cần ownership rõ

Service team nên sở hữu unit, integration và contract tests của service mình: họ hiểu adapter, schema và cách tái hiện lỗi. Một E2E dùng chung qua nhiều team cần ownership chia sẻ; mỗi team phải biết phần của mình, có đường báo lỗi và quy trình sửa. Giao toàn bộ suite cho nhóm QA hoặc một team trung tâm mà không cho họ quyền sửa service tạo nút thắt và làm kiến thức rời khỏi code.

Đầu kia cũng có rủi ro: để mọi đội tự thêm E2E vào một suite mà không ai theo dõi sức khỏe chung có thể làm test nở thành “snow cone”; khi test đỏ, mỗi đội lại nghĩ đó là việc của đội khác. Newman đề xuất xem suite dùng chung như một codebase có đồng sở hữu: các đội có thể đóng góp journey, nhưng cùng chịu trách nhiệm về độ tin cậy và thời gian chạy của toàn suite.

Một hệ thống có thể có một journey E2E đại diện cho luồng checkout chính thay vì hàng trăm test lặp từng permutation. Team nghiệp vụ vẫn cần test các rule quan trọng, nhưng phần lớn có thể được kiểm tra qua service entry point hoặc contract boundary. Hãy đưa một bài E2E lên pipeline chậm hơn chỉ khi nó tạo thêm bằng chứng, không chỉ vì “test cao cấp hơn”.

Ownership cũng bao gồm dữ liệu test và môi trường. Người chịu trách nhiệm cần biết test đang gọi phiên bản nào, ai có quyền thay fixture, cách xem log/trace khi fail, và khi nào được xóa suite hết giá trị. Nếu không ai nhận failure thì pipeline màu đỏ sẽ sớm bị bỏ qua.

## 25. Performance và stress test phải trả lời một mục tiêu đo được

Performance test cần workload có ý nghĩa: tần suất request, kích thước payload, độ phân bố dữ liệu, concurrency và thời lượng. Một bài stress hỏi hệ thống chịu được tới đâu trước khi latency, error rate, queue depth hoặc saturation vượt ngưỡng. Chạy benchmark chỉ bằng một request nhỏ không cho biết mức chịu tải trong điều kiện sản phẩm.

Đặt ngưỡng theo SLO hoặc yêu cầu phục vụ: chẳng hạn p95 dưới mục tiêu ở tải dự kiến, không chỉ đo “requests/second tối đa”. Quan sát dependency cùng service vì throughput có thể bị giới hạn bởi pool DB, lock, broker hoặc downstream. Dùng environment đủ giống để trả lời câu hỏi đó; nếu khác CPU, storage hay topology, ghi rõ giới hạn khi diễn giải kết quả.

Synthetic load có thể bao phủ nhánh code nhưng không tự tạo state coverage như traffic thật. Tăng tải trên hệ thống mutable có thể gửi email, thu tiền hoặc lấp database. Dùng dataset, sandbox và side effect sink riêng; nếu test trong production, xác định safe operations, giới hạn traffic, kế hoạch dừng và cách đối soát trước.

Một số yêu cầu thường bị gọi là “phi chức năng” thực ra mô tả cách hệ thống phải phục vụ người dùng: độ trễ trang, số người dùng đồng thời, khả năng tiếp cận với người khuyết tật, hay mức bảo vệ dữ liệu. Chương gọi chúng là cross-functional requirements (CFR), vì chúng thường hình thành từ thay đổi trải rộng qua nhiều service và nhóm. Một phần chỉ có thể được xác nhận đầy đủ trong production, nhưng ta vẫn có thể kiểm tra xu hướng và những điều kiện có thể đo được trước đó.

CFR nên được phân tích theo đúng phạm vi. Payment có thể cần độ sẵn sàng cao hơn recommendation; việc recommendation ngừng mười phút có thể chấp nhận được nếu luồng kinh doanh chính vẫn chạy. Kiểm tra CFR cũng nên theo pyramid: một load test E2E có thể phát hiện bottleneck, rồi ta viết test nhỏ hơn quanh service hoặc dependency gây ra nó. Accessibility đôi khi kiểm tra rất nhanh bằng cách xem markup HTML đã render có đúng control hay không, không cần round-trip mạng. Hãy xác định CFR sớm và xem lại khi kiến trúc, tải hoặc cách dùng đổi.

Microservice có thể biến một thao tác từng gọi database thành ba hoặc bốn network call cùng nhiều lần truy cập database. Với chuỗi gọi đồng bộ, một service chậm làm toàn bộ hành trình chậm theo. Vì vậy performance test cần bắt đầu trước sát ngày go-live: có thể kiểm tra service riêng và một số journey cốt lõi, rồi tăng dần số người dùng mô phỏng để xem latency đổi ra sao khi tải tăng.

Kết quả chỉ hữu ích trong điều kiện ta hiểu được. Dữ liệu, số máy, cấu hình và topology càng giống production thì kết quả càng dễ so sánh; khác biệt có thể tạo false positive hoặc false negative. Nếu chi phí khiến không thể chạy mọi bài mỗi commit, có thể chạy một tập nhỏ hằng ngày và tập lớn hơn hằng tuần, nhưng phải xem kết quả thật. Xác định target trước để build có thể báo đỏ/xanh, đồng thời dùng công cụ quan sát giống production để so sánh hành vi hai môi trường.

## 26. Kiểm tra sau deploy và canary bổ sung bằng chứng ngoài môi trường kín

Smoke test sau deployment kiểm tra service sẵn sàng ở mức tối thiểu: health endpoint, kết nối dependency thiết yếu hoặc một thao tác an toàn. Nó không xác nhận toàn bộ business logic và cũng không nhất thiết giống production test dài hạn. Production tests có thể quan sát hệ đang chạy, nhưng rollout khiến environment có thể đồng thời chứa nhiều binary và config revision.

Canary đưa phiên bản mới tới một phần nhỏ traffic trong khoảng thời gian có chủ đích, so tín hiệu với control rồi quyết định tiếp tục, dừng hoặc rollback. Nó có thể tìm lỗi chỉ lộ dưới input, state và traffic thực. Canary không phải test deterministic và không bắt mọi lỗi; metric cần gắn với behavior quan trọng, phân tích theo version, và quy tắc dừng phải rõ.

Nếu 5% traffic vào canary và canary làm lỗi 20% request, lỗi do release có thể chiếm xấp xỉ 1% tổng traffic nếu tải phân bố đều. Đây chỉ là phép tính minh họa; nó không tính tải không đều, mức độ lỗi khác nhau, data leak hoặc tác động theo cohort. Đừng dựa vào metric tổng toàn hệ, vì lỗi ở population nhỏ có thể bị phần còn lại che mất.

Replay/tee traffic cũng cần thận trọng. Bản sao request có thể làm tăng cache hit hoặc chia sẻ state ngoài dự kiến; luồng billing có thể gây charge thật. Canary và test production phải kiểm soát side effects, đối chiếu dữ liệu và có lối quay lại trạng thái tốt.

Smoke test nên gắn với thao tác deploy chung để mỗi lần triển khai đều kiểm tra tối thiểu: service lên được, dependency cần thiết kết nối được, và một hành động an toàn chạy qua boundary. Đây là kiểm tra triển khai trong môi trường đích, không thay cho bộ test nghiệp vụ.

Phân biệt smoke test sau deploy với E2E test qua user journey. Smoke test hỏi bản vừa triển khai có khởi động và làm được thao tác tối thiểu không; E2E khởi chạy nhiều service cùng infrastructure để đi hết một hành trình nghiệp vụ. Ví dụ FTGO dùng Docker Compose để chạy toàn ứng dụng cho E2E, nên đó là suite riêng tốn thời gian, không phải health check nhỏ trong mỗi lệnh deploy. (*Microservices Patterns*, chương 10, pp.375–376.)

Blue/green giữ đồng thời hai phiên bản, nhưng chỉ một phiên bản nhận traffic thật. Deploy phiên bản mới bên cạnh bản đang chạy, chạy smoke test trực tiếp lên bản mới, rồi chuyển traffic khi đạt. Giữ bản cũ một thời gian tạo đường quay lui nhanh. Cách này cần định tuyến traffic tới hai nhóm host và đủ tài nguyên để chạy cả hai; chuyển traffic qua DNS hoặc load balancer có thể giảm downtime rất thấp, thậm chí không thấy được nếu cơ chế phù hợp. Việc giữ hai phiên bản không tự bảo đảm zero downtime: database migration, session, config và tương thích giữa phiên bản vẫn cần được xử lý.

Ví dụ ở sách dùng Customer Service: v123 đang nhận traffic production; v456 được deploy song song nhưng chưa nhận traffic. Sau khi smoke test v456 chạy ổn, hệ thống chuyển traffic sang nó và có thể giữ v123 thêm một lúc để quay lui nhanh nếu phát hiện lỗi. Đây là tách **deploy** bản mới khỏi **release** nó cho người dùng; chuyển traffic chỉ an toàn khi hai phiên bản vẫn tương thích với dữ liệu và các dependency đang dùng. (*Building Microservices*, chương 7, pp.148–149.)

Canary khác ở chỗ hai phiên bản có thể cùng nhận các tỷ lệ traffic khác nhau trong thời gian dài hơn. Ta quan sát latency, error rate và cả kết quả nghiệp vụ, rồi tăng, giảm hoặc dừng phần traffic mới. Một lựa chọn là shadow traffic: sao chép request production sang bản canary, so kết quả hai phía nhưng chỉ trả kết quả của bản đang phục vụ người dùng. Cách đó cho hai bản cùng thấy input, song triển khai phức tạp hơn và nguy hiểm với thao tác không idempotent: một request bị phát lại có thể gửi email, tạo giao dịch hoặc thay đổi state lần nữa.

Khi so canary, cần có baseline đại diện cho phiên bản đang phục vụ để biết thay đổi có thật sự tốt hơn. Một bản recommendation có thể trả latency đúng ngưỡng nhưng gợi ý kém hơn; vì vậy sách nêu cả việc so chất lượng kết quả kinh doanh, không chỉ kiểm tra HTTP thành công. Có thể bắt đầu với một phần nhỏ traffic, quan sát đủ lâu, rồi tăng dần hoặc quay lui. Tỷ lệ traffic, thời gian quan sát và cách định tuyến làm canary linh hoạt hơn blue/green, nhưng cũng đòi hỏi setup và tài nguyên phức tạp hơn. (*Building Microservices*, chương 7, pp.149–150.)

Viết thêm test trước release có thể giúp giảm lỗi lọt tới người dùng, nhưng không thể đưa rủi ro về không. Chương đặt lựa chọn này cạnh MTBF (*mean time between failures*, thời gian trung bình giữa các lần hỏng) và MTTR (*mean time to repair*, thời gian trung bình để khôi phục sau sự cố). Test cố ngăn một số lỗi; monitoring, rollback và khả năng xử lý sự cố giúp phát hiện rồi khôi phục nhanh hơn khi lỗi vẫn xảy ra. Tác giả nhận xét nhiều nhóm tăng test nhưng dành ít công sức cho giám sát và phục hồi production. Vì vậy hãy cân nhắc lợi ích của test bổ sung với khả năng giảm thời gian ảnh hưởng; mức đầu tư phù hợp còn tùy hậu quả thực tế của lỗi và mục tiêu của sản phẩm.

## 27. Một pipeline ví dụ theo ranh giới

| Thời điểm | Bằng chứng | Lý do đặt ở đây |
| --- | --- | --- |
| Khi sửa logic | Unit/service tests cho rule và state transition | Rẻ, cô lập, chỉ rõ nhánh hỏng |
| Khi sửa consumer | Consumer contract test tạo expectation từ client thật | Phát hiện client đổi request/response mà không chạy toàn provider |
| Khi sửa provider hoặc có pact mới | Provider verification với app cục bộ/CI và state fixtures | So code hiện tại với contract consumer đang công bố |
| Trước khi gộp artifact | Integration test adapter với DB/broker cần thiết | Kiểm tra semantics sản phẩm thật ở boundary cụ thể |
| Trước phát hành | Một số component và user-journey E2E | Kiểm tra wiring và hành trình quan trọng |
| Trong rollout | Smoke/canary signals theo version và SLO | Quan sát behavior với cấu hình/traffic thật và hạn chế blast radius |

Pipeline có thể thay đổi theo tốc độ feedback, chi phí và mức rủi ro. Đừng chạy lại tất cả tier mỗi lần thay đổi tài liệu; ngược lại, đừng bỏ provider verification chỉ vì consumer unit test xanh. Contract pipeline có ích nhất khi cả provider và consumer biết failure thuộc interaction nào, ai cần sửa và phiên bản nào có thể triển khai an toàn.

## 28. Theo dõi một thay đổi từ contract tới rollout

Checkout v1 nhận `APPROVED`; Billing v1 phát giá trị này. Bây giờ Billing v2 muốn gọi cùng trạng thái là `AUTHORIZED`.

1. Consumer test của Checkout vẫn gửi đúng request và xử lý response cũ. Pact artifact ghi expectation `APPROVED`.
2. Provider verification chạy contract đó với Billing v2. Nếu Billing chỉ trả `AUTHORIZED`, verifier báo mismatch trước deployment.
3. Billing v2 được cập nhật để tạm thời thỏa cả consumer cũ và mới, hoặc expose response mới có compatibility strategy rõ.
4. Checkout v2 đổi cách hiểu, consumer test tạo contract mới và hai contract được xác minh với provider.
5. Trước khi bỏ `APPROVED`, kiểm tra production consumers/versions và xác nhận còn đường rollback.

Kết quả không phụ thuộc tên enum có “đẹp” hơn hay không. Nó phụ thuộc hai version có cùng hành vi quan sát được trong thời gian migration hay không. Contract test phát hiện interaction cụ thể; component/E2E bổ sung kiểm tra behavior rộng hơn; canary kiểm tra release với một phần traffic. Ba lớp đưa ra ba loại bằng chứng khác nhau.

Nếu Checkout v1 từng trả kết quả dựa trên một mock viết tay không liên kết với contract, hai unit suites có thể xanh dù provider verification chưa tồn tại. Khi đó cần thêm contract test ở client boundary và đặt verification vào CI; đừng sửa mock response theo giá trị mới rồi lại xem hai suite xanh là bằng chứng compatibility.

## 29. Thay một điều kiện: Billing đã giữ tiền nhưng response biến mất

Giả sử cùng flow trên, Billing v2 nhận lệnh, authorize giao dịch thành công, nhưng response bị mất giữa network. Checkout hết deadline.

**Ta không thể kết luận authorization chưa xảy ra.** Provider contract chỉ mô tả một interaction response thành công ở trạng thái đã setup; nó không kiểm tra mất response sau side effect. Cần test riêng cho trạng thái “request đã commit, client chưa biết kết quả”: dùng idempotency key ổn định, tra trạng thái hoặc đối soát, và xác nhận retry không tạo một authorization thứ hai. Nếu đổi điều kiện thành Billing trả lời rõ `DECLINED` trước side effect, Checkout có thể đánh dấu thất bại theo nghiệp vụ. Nếu đổi thành Billing không nhận request, chính sách retry trong deadline có thể áp dụng. Ba điều kiện cần kết quả riêng.

Điểm chuyển giao là ranh giới giữa “provider chưa làm” và “provider đã làm nhưng caller chưa biết”. Test nên giữ request ID, state ban đầu, thời điểm side effect và response quan sát được đủ rõ để kiểm tra kết luận; chỉ assert HTTP 504 là chưa đủ.

## 30. Tự kiểm tra: unit test hai service xanh có đủ không?

**Câu hỏi:** Billing có unit test xanh khi phát `AUTHORIZED`; Checkout có unit test xanh khi nhận `APPROVED`. Hệ thống đã có bằng chứng hai service tương thích chưa?

**Lời giải:** Chưa. Mỗi bộ test chỉ chứng minh behavior với fixture riêng. Checkout fixture cũ không lấy expectation từ một interaction được chia sẻ và provider hiện tại chưa được chạy để verify với contract đó. Thêm consumer contract test để kiểm tra request/response mà client thật dùng, chạy provider verification khi Billing đổi, và bảo đảm pipeline kiểm tra compatibility với version provider đang production. Những test này chưa thay thế component test cho adapter, persistence/integration test, hay một vài E2E cho các luồng nghiệp vụ trọng yếu.

## 31. Chọn test theo rủi ro và đường feedback

Trước khi thêm một test, viết câu hỏi cần trả lời: behavior nào thay đổi có thể gây hại, boundary nào lộ ra lỗi, và tầng rẻ nhất nào vẫn quan sát được điều ấy? Sau đó chọn dependency thật/thay thế, state đầu, kết quả kỳ vọng, lỗi có ý nghĩa và điều kiện dọn dẹp.

Nếu test cần nhiều service vì chưa biết service nào sở hữu rule, đó có thể là tín hiệu boundary cần làm rõ. Nếu mỗi thay đổi nhỏ cần chạy nhiều phút mới biết formatter làm gì, pipeline đang đặt evidence sai tầng. Nếu test nhanh không bắt được enum mismatch, đó là missing contract; nếu contract xanh nhưng Payment có thể double charge sau timeout, đó là missing state/failure test.

Không có tỷ lệ test cố định thay cho quyết định này. Mục tiêu là làm failure có thể định vị, feedback đủ nhanh để nhóm sửa, và có bằng chứng cao hơn cho những luồng mà lỗi gây thiệt hại lớn.

Tóm kết Chương 9 nối các lựa chọn này thành một chiến lược: tự động hóa là nền cho việc giao phần mềm nhanh và an toàn; mỗi test cần xác định SUT, từ một class đến ứng dụng hoặc service; test doubles giúp cô lập hành vi; pyramid giúp ưu tiên nhiều test nhỏ, nhanh và dễ duy trì, đồng thời hạn chế E2E chậm, giòn và tốn công. Unit test vẫn không trả lời được câu hỏi về persistence, protocol hay tương tác giữa service; hãy thêm integration hoặc component test đúng nơi boundary đó cần bằng chứng. (*Microservices Patterns*, chương 9, p.347.)

Summary Chương 10 nối ba tầng thành một cách chọn test. Dùng contract làm message mẫu để kiểm tra adapter ở hai service riêng rẽ; component test kiểm tra một service qua API với dependency stubs; user-journey E2E kiểm tra một lát cắt lớn của ứng dụng nhưng nên giữ số lượng nhỏ. Mỗi tầng trả lời một câu hỏi khác nhau. Hãy đưa phần lớn nhánh nghiệp vụ xuống component/service test, rồi dành E2E cho những hành trình quan trọng mà chỉ toàn hệ thống mới xác nhận được. (*Microservices Patterns*, chương 10, p.377.)

Một cách nhìn xuyên suốt chương là: feedback nhanh giúp tìm lỗi sớm; CDC tạo điểm trao đổi rõ giữa consumer và provider, nhờ đó giảm nhu cầu chạy E2E cho mọi thay đổi; các hành trình E2E cần được chọn và cùng sở hữu; và tổ chức phải cân nhắc chi phí ngăn lỗi trước release với khả năng phát hiện, khôi phục nhanh sau release (MTBF so với MTTR). Chương kế tiếp chuyển từ việc kiểm tra hành vi sang monitoring để biết hệ đang chạy thực sự ra sao.

Muốn đọc sâu hơn về test quadrants và cách tổ chức kiểm thử, Newman gợi ý *Agile Testing* của Lisa Crispin và Janet Gregory. Đây là tài liệu mở rộng; các quadrant vẫn cần được phân biệt theo mục tiêu hỗ trợ hay phê bình sản phẩm, không phải theo phạm vi nhỏ hay toàn hệ thống. (*Building Microservices*, chương 7, p.154.)

## 32. Nguồn và phạm vi

- Sam Newman, *Building Microservices*, chương 7 “Testing”, physical PDF pp.151–174. Đã đọc toàn bộ nội dung trang, gồm test quadrants/pyramid, test scope, CDC, test ownership, end-to-end, performance/nonfunctional và post-deployment testing; các Figures 7-1–7-12 và chú thích đã được xem trực quan. Các ví dụ Pact trong sách được giữ ở mức cơ chế; phiên bản tool không được xem là hướng dẫn hiện hành.
- Sam Newman, *Building Microservices*, chương 11 “Resilience”, physical PDF pp.230–231: diễn tập phục hồi quy mô tổ chức, ví dụ DiRT/Chaos Monkey/Chaos Gorilla/Latency Monkey theo thời điểm xuất bản. Đây là các ví dụ về failure exercise có kiểm soát, không phải khuyến nghị dùng một bộ công cụ cụ thể.
- Chris Richardson, *Microservices Patterns*, chương 9 “Testing microservices: Part 1”, physical PDF pp.322–329: chương mở đầu, test case/SUT/suite, fixture và các bước setup–exercise–verify–teardown, test doubles, bốn nhóm test, quadrants, pyramid và thách thức kiểm thử tương tác giữa service. Figures 9.1–9.5 được kiểm tra trực quan. P330 mở Figure 9.6 về giao tiếp giữa các service và chỉ được dùng làm ranh giới của block tiếp theo.
- Chris Richardson, *Microservices Patterns*, chương 9, physical PDF pp.330–337: Figure 9.6’s consumer/provider interaction map; REST và message contract theo ví dụ; consumer suite trong provider pipeline; workflow artifact Spring Cloud Contract theo thời điểm sách xuất bản và Listing 9.1; các stage triển khai ở Figure 9.9; Order subtotal cùng solitary/sociable unit test ở Figure 9.10. Figures 9.6–9.10 được xem trực quan. P338 mở block unit test tiếp theo và không tính ở đây.
- Chris Richardson, *Microservices Patterns*, chương 9, physical PDF pp.338–345: Figure 9.11 và cách chọn solitary/sociable theo trách nhiệm class; Listings 9.2–9.3 về test entity Order và value object Money; Listing 9.4 về happy path và nhánh bù trừ của saga; Listing 9.5 về ba bước Setup–Execute–Verify cho domain service; Listing 9.6 về HTTP routing/response của controller; và phần mở đầu test event/message handler ở p.345. Các ví dụ Java/Spring là minh họa của sách; phần message-handler DSL tiếp tục ngoài ranh giới block này.
- Chris Richardson, *Microservices Patterns*, chương 9, physical PDF pp.346–347: Listing 9.7 dùng Eventuate Tram Mock Messaging để kiểm tra `OrderEventConsumer` dispatch `RestaurantCreated` tới `OrderService.createMenu` mà không chạy broker thật; phần kết chương phân biệt điều unit test không xác nhận được về MySQL persistence, message channel/payload và tương tác service, rồi tóm tắt SUT, test doubles và test pyramid. P348 mở chương kế tiếp và không được tính trong block này.
- Chris Richardson, *Microservices Patterns*, chương 10, physical PDF pp.348–355: Figure 10.1 về REST, persistence, event và async request/reply trong FTGO; Figure 10.2 về vị trí integration test; Table 10.1 ghép interaction style với consumer/provider và contract; persistence integration lifecycle cùng Listing 10.1; cách dùng Docker để chạy database; Figure 10.3 về contract integration test ở API Gateway và Order Service; Listing 10.2 về REST request/response; và phần mở Listings 10.3–10.4 về provider/consumer adapters. P356 tiếp tục Listing 10.4 và mục pub/sub nên chỉ được xem làm boundary, không tính ở đây.
- Chris Richardson, *Microservices Patterns*, chương 10, physical PDF pp.356–363: Figure 10.4 và Listing 10.5 mô tả contract publish/subscribe cho `OrderCreated`; Listing 10.6 và Figure 10.4 chỉ ra consumer-side handler test cùng provider-side publisher test bằng in-memory messaging; Listing 10.7 kiểm tra `OrderHistoryEventHandlers` gọi DAO. Figure 10.5 và Listing 10.8 mô tả async request/reply contract gồm command và reply theo channel/body/headers; Listing 10.9 kiểm tra `KitchenServiceProxy` cùng helper gửi command và nhận reply. P364 mở phần provider-side test chi tiết và thuộc block sau.
- Chris Richardson, *Microservices Patterns*, chương 10, physical PDF pp.364–371: Listing 10.10 xác minh provider-side async request/reply handler với mock service; Figure 10.6 đặt component test giữa integration và end-to-end, chạy một service với dependency stubs; acceptance scenario và Gherkin/Cucumber qua Listings 10.11–10.13; đánh đổi in-process/out-of-process, real infrastructure và stub application dependencies; Figure 10.7 về FTGO Order Service trong Docker với MySQL/Kafka cùng stubbed participants. P372 chỉ được xem làm boundary.
- Chris Richardson, *Microservices Patterns*, chương 10, physical PDF pp.372–377: Listings 10.14–10.16 gọi Order Service qua HTTP, đợi state bằng `eventually()` và kiểm tra domain event với `MessageTracker`; cách tách/running component suite bằng Gradle và Docker Compose; Figure 10.8 cùng Listing 10.17 về một Gherkin user journey qua create/revise/cancel; và Summary về contract, component, E2E. P378 mở Chương 11 và chỉ được xem làm boundary.
- Chris Richardson, *Microservices Patterns*, chương 9 “Testing microservices: Part 1”, physical PDF pp.322–347, và chương 10 “Testing microservices: Part 2”, pp.348–377. Đã đọc phần test doubles, contracts, unit/integration/component/acceptance/end-to-end; theo các ví dụ HTTP, pub/sub, async request/reply, state setup, database và Order Service. Figures 9.1–9.11 và 10.1–10.8 đã được kiểm tra trực quan. Code Java/Spring trong sách minh họa ý tưởng và không được trình bày như dependency/version khuyến nghị hiện tại.
- [Pact: What is contract testing?](https://docs.pact.io/) và [How Pact works](https://docs.pact.io/getting_started/how_pact_works) — đối chiếu consumer test, artifact interaction, provider verification, provider state và message contract; chỉ dùng các phần nêu trong bài.
- [Pact: Verifying Pacts](https://docs.pact.io/provider) — đối chiếu kiểm tra provider cục bộ/CI, vị trí stub dependency, input validation và việc công bố verification result.
- [Pact FAQ](https://docs.pact.io/faq) — đối chiếu vai trò của consumer/provider, Broker, version đang production và quy trình expand-and-contract.
- [Pact Broker: Can I Deploy](https://docs.pact.io/pact_broker/can_i_deploy) — mô tả cách so khớp version sắp triển khai với version đã ghi nhận ở môi trường đích. Kết quả cần deployment records và verification được cập nhật. Truy cập 2026-11-28.
- [Google SRE: Testing for Reliability](https://sre.google/sre-book/testing-reliability/) và [Google SRE Workbook: Canarying Releases](https://sre.google/workbook/canarying-releases/) — tham chiếu cost của regression/system tests, production testing, stress test, canary, synthetic load và traffic teeing. Các con số trong ví dụ được gắn nhãn minh họa, không phải dự báo cho một hệ thống thật.

Các lớp test ở đây tạo confidence khác nhau và có chi phí khác nhau. Một release an toàn thường cần cả bằng chứng cục bộ trước deploy lẫn quan sát có kiểm soát sau deploy; không lớp nào chứng minh toàn hệ thống luôn đúng.

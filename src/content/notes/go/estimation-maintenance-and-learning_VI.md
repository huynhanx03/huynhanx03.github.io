---
title: "Ước lượng, bảo trì và cải tiến liên tục"
category: "Go"
tags: ["golang", "estimation", "maintenance", "productivity", "learning"]
description: "Đánh giá chất lượng sau khi hoàn thành, giữ nhịp làm việc bền vững và trình bày ước lượng trung thực khi còn điều chưa biết."
updated: 2026-11-26
translationKey: "go/estimation-maintenance-and-learning"
---

Một nhóm cần thêm trường bắt buộc <code>region_id</code> vào bảng đơn hàng. Bảng đã có nhiều dữ liệu cũ; API Go hiện tại tạo đơn mới, nhưng nhóm chưa chắc còn một tiến trình nhập dữ liệu ban đêm ghi thẳng vào bảng hay không. Nếu báo “xong trong ba ngày” trước khi biết ai còn ghi dữ liệu, con số ấy có thể nghe rõ ràng mà không giúp ai ra quyết định tốt hơn.

Ta có thể làm hai việc song song. Một là nhìn lại cách mình viết, kiểm tra và vận hành code để thấy phần nào đang cản trở thay đổi kế tiếp. Hai là diễn đạt công việc chưa biết bằng giả định, khoảng thời gian và bước tìm hiểu cụ thể. Ước lượng không xóa bỏ bất định; nó cho nhóm thấy bất định đang nằm ở đâu và cần thêm bằng chứng nào.

## 1. Hoàn thành danh sách việc chưa có nghĩa là ngừng cải tiến

Trong *Learning Test-Driven Development*, nhóm đã làm xong những tính năng đã liệt kê rồi mới bắt đầu chương hồi tưởng. Tuy vậy, danh sách được gạch hết không chứng minh chương trình đã hợp với mọi nhu cầu. Môi trường xung quanh vẫn thay đổi: client mới xuất hiện, dữ liệu tăng, thư viện được cập nhật, quy trình deploy thay đổi hoặc yêu cầu bảo mật được bổ sung.

Checklist của dự án Money trong sách ghi cụ thể <code>5 USD × 2 = 10 USD</code>, <code>10 EUR × 2 = 20 EUR</code>, <code>4002 KRW ÷ 4 = 1000.5 KRW</code>, <code>5 USD + 10 USD = 15 USD</code>, <code>5 USD + 10 EUR = 17 USD</code> và <code>1 USD + 1100 KRW = 2200 KRW</code>. Phần còn lại là bỏ test dư, tách test khỏi code sản xuất, sắp xếp lại test, xác định tỷ giá theo cặp tiền, xử lý tỷ giá còn thiếu, cải thiện và cho phép thay đổi cách cài đặt tỷ giá, rồi liên tục tích hợp code. Đây là danh sách tính năng của dự án trong sách, không phải checklist áp dụng nguyên xi cho mọi dịch vụ.

Tác giả làm rõ ý “hệ sinh thái thay đổi” bằng những ví dụ đúng thời điểm viết sách: Go 1.17, Node.js 16, Python 3.9/3.10 và phiên bản mới của các action <code>setup-node</code>, <code>setup-python</code>; chương cũng nhắc việc vaccine COVID-19 được phê duyệt như thay đổi rộng hơn tới cách sống và làm việc. Đây là ảnh chụp lịch sử để minh họa luận điểm, không phải khuyến nghị phiên bản hiện tại.

Điều đó không có nghĩa ta phải sửa code liên tục. Nó có nghĩa là “đã làm xong” và “đã xem liệu cách làm có còn phù hợp không” là hai câu hỏi khác nhau. Một đợt nhìn lại có ích khi nó tìm được thay đổi cụ thể: một trường hợp lỗi chưa được xét, một phần code khó sửa, một bước kiểm tra quá chậm hoặc một giả định về hệ thống không còn đúng.

## 2. Nhìn lại theo ba hướng

Chương 14 của *Learning Test-Driven Development* gợi ý ba hướng để xem một hệ thống sau khi xây xong:

| Góc nhìn | Câu hỏi chính | Ví dụ trong dịch vụ Go |
| --- | --- | --- |
| **Hình dạng** (*profile*) | Code có dễ đọc và các phần có phụ thuộc vào nhau thế nào? | Một hàm có nhiều nhánh; package cần biết quá nhiều chi tiết của package khác |
| **Mục đích** (*purpose*) | Code làm đủ điều cần làm và tránh làm việc ngoài trách nhiệm không? | Quy tắc chuyển trạng thái nằm ở service hay rải trong handler và repository? |
| **Quá trình** (*process*) | Ta đã đi tới thiết kế hiện tại bằng những bước nào, và thứ tự đó có ảnh hưởng ra sao? | Thêm từng hành vi rồi mới tách package, hay tách ranh giới ngay từ đầu? |

Theo cách dùng của chương, *profile* gồm cả nhận xét chủ quan như độ dễ đọc, dễ thấy ý đồ và các dấu hiệu có thể đo như complexity, coupling, succinctness; ở lĩnh vực khác, người ta cũng dùng từ *form* cho hình dạng tương tự. Vì vậy, metric chỉ bổ sung cho việc đọc code, không thay thế nó.

Ba hướng này bổ sung cho nhau. Code có ít nhánh vẫn có thể thiếu xử lý cho dữ liệu lỗi. Một test pass vẫn có thể che khuất sự phụ thuộc khó thay thế. Và một thiết kế có vẻ hợp lý vẫn có thể trở nên rối vì cách phát triển khiến nhiều thay đổi lớn dồn vào cuối.

## 3. Đếm nhánh giúp tìm câu hỏi cần xem, không tự chấm điểm chất lượng

**Độ phức tạp chu trình** (*cyclomatic complexity*) ước lượng số đường điều khiển độc lập trong một khối code. McCabe công bố cách đo này năm 1976; sau đó ông và Arthur Watson áp dụng nó vào phương pháp kiểm thử. Cách đo nhìn code như một đồ thị luồng điều khiển, nên tập trung vào cấu trúc nhánh thay vì số dòng hay khác biệt cú pháp giữa ngôn ngữ. Có thể tính gần đúng bằng số điểm rẽ nhánh nhị phân cộng với một; điều kiện if và vòng lặp là các ví dụ thường gặp. Một hàm chạy thẳng từ đầu đến cuối có giá trị cơ bản là 1.

McCabe từng nêu 10 như một giới hạn trên thực dụng, nhưng chính cách trình bày trong sách gọi đó là “hợp lý, không phải con số thần kỳ”. Ngưỡng 10 không chứng minh hàm phía dưới dễ hiểu, cũng không chứng minh hàm phía trên cần tách. Một hàm có nhánh nghiệp vụ quan trọng vẫn có thể dễ theo dõi nếu mỗi nhánh được đặt tên và kiểm tra rõ; một hàm điểm thấp vẫn có thể làm sai quy tắc.

Hãy dùng metric để tìm chỗ đáng đọc kỹ: nhánh nào biểu diễn một quy tắc nghiệp vụ? Có trạng thái nào chưa có test? Có thể tách một quyết định mà không làm luồng dữ liệu khó nhìn hơn không? Sau đó đọc code và test thật. Metric báo vị trí cần đặt câu hỏi, không trả lời câu hỏi thay ta.

## 4. Tách hàm có thể làm một hàm đơn giản hơn nhưng toàn bộ lời giải phức tạp hơn

Giả sử <code>Evaluate</code> có nhiều nhánh vì vừa chuyển đổi tiền, vừa cộng tổng, vừa gom lỗi. Trong ví dụ Go, tách phần dựng thông báo lỗi làm điểm riêng của <code>Evaluate</code> giảm từ 5 xuống 4, nhưng tổng điểm của hai hàm là 6. Chương 14 dùng ví dụ này để nhắc rằng metric có thể cải thiện ở cấp hàm trong khi tổng các đường điều khiển tăng.

Tách hàm vẫn có thể đáng giá: tên mới làm lộ một khái niệm, phần xử lý có thể được kiểm tra độc lập, hoặc trách nhiệm trở nên rõ hơn. Nhưng đừng tách chỉ để làm một con số dưới ngưỡng. Hãy hỏi người đọc tiếp theo có thể lần theo yêu cầu tới kết quả dễ hơn không, và ranh giới mới có tạo thêm sự phụ thuộc hay trạng thái ẩn không.

## 5. Coupling đo các mối phụ thuộc theo hai hướng

Một package có **afferent coupling** cao được nhiều phần khác sử dụng; thay đổi ở đó có thể ảnh hưởng nhiều caller. **Efferent coupling** cao nghĩa package phụ thuộc nhiều thành phần khác; thay đổi ở dependency có thể ảnh hưởng nó. Hình 14-1 trong sách minh họa mũi tên đi vào và đi ra một class. Trong ví dụ của chương, <code>Portfolio</code> phụ thuộc <code>Money</code> và <code>Bank</code>, <code>Bank</code> phụ thuộc <code>Money</code>, còn một lớp test duy nhất biết cả ba. Tác giả gợi ý tách test theo <code>Money</code>, <code>Portfolio</code> và <code>Bank</code> để giảm phần phụ thuộc mà mỗi nhóm test cần biết. Đây là cách đọc cấu trúc của ví dụ, không phải yêu cầu cứ có class là phải có một lớp test riêng.

Tác giả nêu một công thức gợi ý về mức bất ổn:

~~~text
instability = efferent / (efferent + afferent)
~~~

Nếu class được một thành phần khác sử dụng và bản thân nó phụ thuộc hai thành phần, giá trị là 2 / (2 + 1) = 2/3 theo ví dụ trong hình. Giá trị 0 biểu thị không có phụ thuộc đi ra; trong code dùng ngôn ngữ tổng quát, mức này gần như không đạt tuyệt đối vì code vẫn dựa vào kiểu cơ bản hoặc thành phần do ngôn ngữ cung cấp. Giá trị 1 biểu thị phụ thuộc đi ra nhưng không có thành phần nào phụ thuộc vào nó. Các giá trị gần hai đầu lần lượt thể hiện hai xu hướng đó; chúng không tự nói cấu trúc có tốt hay không.

Đây là một cách nhìn về topology, không phải xếp hạng tốt/xấu. Thành phần trung tâm được nhiều nơi gọi có thể cần ổn định; nhưng một package bị mọi nơi phụ thuộc cũng có thể thành điểm nghẽn khi cần đổi hợp đồng. Kết quả còn tùy ta đếm dependency ở ranh giới nào. Trước khi so sánh hai số, hãy thống nhất phạm vi và xem cụ thể các mũi tên nào đang được tính.

## 6. Số dòng code không phải thước đo công bằng giữa các ngôn ngữ

Chương 14 đặt chương trình “Hello World” bằng C# cạnh chương trình Go để cho thấy cùng hành vi có thể cần số dòng khác nhau vì cú pháp, quy ước định dạng, thư viện và cấu trúc chương trình khác nhau. Một chú thích của chương giải thích dấu ngoặc nhọn mở trong Go nằm cùng dòng với câu lệnh vì quy tắc chèn dấu chấm phẩy của ngôn ngữ, không chỉ vì thẩm mỹ; [bài về flow và điều khiển chương trình Go](/vi/notes/go/flow/) giải thích cơ chế này. Vì vậy, lấy số dòng C# chia cho số dòng Go rồi kết luận chương trình nào “ngắn gọn hơn” không nói được nhiều về độ phức tạp của yêu cầu.

Tác giả gợi ý so sánh tỷ lệ dòng test và code sản xuất trong cùng một ngôn ngữ để giảm khác biệt cú pháp. Ngay cả tỷ lệ ấy cũng chỉ là quan sát, không phải mục tiêu: test dài có thể kiểm tra nhiều hợp đồng hữu ích, còn test ngắn có thể chỉ chạm code mà không xác nhận kết quả. Đừng tối ưu số dòng test hoặc production như thể ít hơn luôn tốt hơn.

Các lệnh <code>gocyclo</code>, <code>go vet</code>, <code>JSHint</code> và <code>Flake8</code> xuất hiện trong ví dụ của sách ở những hệ sinh thái và thời điểm tương ứng. Trong output Go ở trang 232, <code>gocyclo</code> báo <code>Portfolio.Evaluate</code> là 5, <code>Bank.Convert</code> là 3, helper test <code>assertNil</code> là 3 và <code>assertEqual</code> là 2. Công cụ cũng tính các hàm test; điểm số vẫn chỉ là dấu hiệu về nhánh điều khiển, không phải phán quyết chất lượng. Sách chạy <code>go vet ./...</code> và nhận kết quả không có cảnh báo; tác giả mô tả công cụ này là cách tìm một số dấu hiệu như phép gán thừa, code không thể chạy tới và lỗi thường gặp trong cấu trúc Go. Nó trả lời câu hỏi phân tích tĩnh đó, không đo cyclomatic complexity; kết quả trống cũng không chứng minh code đơn giản hay đúng. Chương đặt ngưỡng độ phức tạp ở mức 1 trong các ví dụ JSHint và Flake8 để buộc công cụ liệt kê mọi hàm vượt ngưỡng thấp nhất; tác giả nói rõ đây không phải ngưỡng cần đạt, nhắc mức 10 thường gặp hơn và Flake8 mặc định cũng dùng ngưỡng 10. Hãy dùng đúng công cụ cho câu hỏi đang đặt ra, đọc tài liệu phiên bản hiện tại và đừng biến cấu hình chẩn đoán trong ví dụ thành chuẩn chất lượng chung.

Trong phần JavaScript, JSHint với <code>maxcomplexity: 1</code> liệt kê sáu hàm: một hàm có điểm 3, hai hàm có điểm 2 trong <code>Portfolio</code>, cùng ba test có điểm 2, 2 và 3. Tác giả đọc phân bố này như dấu hiệu cách phát triển tăng dần của TDD giúp tránh dồn mọi nhánh vào một vài hàm “siêu nhân”. Đó là nhận xét từ code của dự án trong sách, không phải bảo đảm TDD luôn tạo ra phân bố đều. Ở ví dụ Python, Flake8 kết hợp nhiều phép phân tích tĩnh và dùng module <code>mccabe</code> cho cyclomatic complexity; tùy chọn <code>--select=C</code> lọc nhóm cảnh báo đó.

Kết quả Flake8 của ví dụ Python trên p.241 báo <code>Portfolio.evaluate</code> là 5, <code>Bank.convert</code> là 3 và nhánh trong <code>test_money</code> là 2. Hai method đầu có điểm cao nhất trong chương trình đó nhưng vẫn dưới mức 10 mà tác giả nêu như heuristic thường dùng. Ông xem đây là bằng chứng ủng hộ nhận định TDD giúp tạo code ít phức tạp hơn; cần giữ rõ đây là cách ông diễn giải một kết quả trong dự án mẫu, không phải thử nghiệm chứng minh TDD là nguyên nhân hay bảo đảm cho dự án khác.

## 7. Hình dạng dễ nhìn chưa chắc đã làm đủ việc

**Cohesion** mô tả mức độ các phần trong một module cùng phục vụ một mục đích. Cohesion theo chức năng cao khi những phần bên trong cùng góp vào một nhiệm vụ có thể gọi tên. Ngược lại, gom các hàm không liên quan chỉ vì chúng “đều là tiện ích” tạo cohesion yếu.

Trong ví dụ JavaScript, tác giả xem <code>Money</code>, <code>Portfolio</code> và <code>Bank</code> là ba khái niệm chính, mỗi class có thể đại diện cho một mục đích riêng. Nhưng một trách nhiệm có vẻ gọn vẫn chưa trả lời hết câu hỏi về abstraction và dữ liệu đi qua ranh giới nào.

Khi nhìn vào phiên bản Python, tác giả cũng đánh giá ba class chính đều làm một việc và làm việc đó tương đối tốt. Đây là nhận xét về độ tập trung của các class trong ví dụ; nó không khẳng định chúng đã bao phủ mọi hành vi cần thiết.

Nhưng một module có trách nhiệm gọn vẫn có thể chưa hoàn chỉnh. **Completeness** hỏi code đã làm mọi điều hợp đồng yêu cầu chưa. Trong ví dụ <code>Money</code>, **tràn số** xảy ra khi kết quả lớn hơn miền mà kiểu số có thể lưu; cộng các giá trị tiền hoặc nhân tiền với một số có thể dẫn tới đó. **Hụt số** xảy ra khi giá trị quá nhỏ, gần 0 đến mức kiểu số không còn đủ chữ số có nghĩa; chia tiền cho số lớn hoặc dùng một tỷ giá rất nhỏ có thể tạo trường hợp này. Chương còn nêu phép chia số khác 0 cho 0 cho ra vô cực, còn <code>0 / 0</code> không xác định. Đây là mô tả trong ví dụ của sách; hành vi cần xử lý trong chương trình Go phải được xác định theo kiểu số và hợp đồng thực tế. Danh sách tính năng có thể đã hết trong khi các biên quan trọng chưa được hỏi tới.

Khi nhìn lại, hãy so hợp đồng với các trường hợp có thể xảy ra: input sai, giá trị biên, dependency không trả kết quả, thao tác bị hủy hoặc dữ liệu cũ. Chọn biên theo hậu quả thật của hệ thống; không cần thêm mọi trường hợp tưởng tượng vào mọi hàm.

## 8. Thứ tự phát triển có thể làm thiết kế đi theo một con đường khác

Một nhóm bắt đầu với phép nhân và chia tiền có thể chưa cần một phép cộng trong <code>Money</code>. Nếu sau đó nhóm xử lý tổng danh mục, họ có thể cộng số tiền bên trong <code>Portfolio</code>. Nếu tính năng cộng hai loại tiền được làm sớm hơn, nhóm có thể đưa hành vi cộng vào <code>Money</code> ngay từ đầu.

Cả hai trình tự đều có thể dẫn tới chương trình chạy đúng, nhưng tạo ra ranh giới trách nhiệm khác nhau. Sách gợi ý đánh giá cách làm bằng kết quả nó tạo ra; trong TDD, nhịp độ phát triển là một đòn bẩy quan trọng. Quá trình không phải một lịch trình trung lập: nó ảnh hưởng khái niệm nào xuất hiện trước, dependency nào lộ ra và abstraction nào được chọn.

Lịch sử trong sách cho thấy điều này ở cả Go lẫn JavaScript. Code Go ban đầu để <code>Money</code> và <code>Portfolio</code> trong một file; khi hai abstraction đã hiện rõ vào cuối chương 3, tác giả tách chúng thành các file trong package <code>stocks</code>, rồi thêm <code>Bank</code> sau. Dự án JavaScript cũng bắt đầu trong một file; sau đó nhóm tách phần quan tâm, chia thành module và thêm <code>Bank</code> ở các chương sau. Tác giả nêu một lối đi khác: có thể tách test khỏi code sản xuất ngay sau test xanh đầu tiên để làm dependency và phần module công khai trở nên rõ hơn, từ đó hỗ trợ encapsulation. Đây là phương án để cân nhắc theo kết quả, không phải một mốc bắt buộc cho mọi dự án.

Ví dụ Python có lịch sử riêng: test đầu tiên và code sản xuất bắt đầu cùng một file; đến chương 7, dự án được tách thành ba class cho <code>Money</code>, <code>Portfolio</code> và test; <code>Bank</code> chỉ xuất hiện ở chương 11. Phần <code>Portfolio.evaluate</code> cũng cho thấy trình tự có thể đưa một lambda vào ở chương 3 rồi loại nó ở chương 10. Đây là dấu vết của con đường thiết kế cụ thể trong sách, không phải lý do để mọi nhóm phải chờ tới đúng mốc ấy mới tách file hoặc module.

Ta không thể biết một con đường thay thế sẽ tốt hơn chỉ bằng tưởng tượng. Hãy mô tả vấn đề mà con đường hiện tại tạo ra, dựng một biến thể nhỏ có test bảo vệ hợp đồng rồi so kết quả đọc, thay đổi và kiểm tra. Sau đó quyết định có dựa vào tác động quan sát được hay chỉ vào sở thích về hình thức.

Chương còn thử tưởng tượng cách đưa biểu thức lambda trở lại <code>Portfolio.evaluate</code> bằng <code>map</code>, <code>functools.reduce</code> và <code>operator.add</code>; ý tưởng là đổi từng khoản bằng <code>bank.convert</code> rồi cộng các kết quả. Vướng mắc là lambda ở đây không diễn đạt được nhánh xử lý tỷ giá còn thiếu. Một hướng khác là sửa <code>Bank.convert</code> để trả cả <code>Money</code> đã đổi và thông tin lỗi, rồi định nghĩa phép cộng cho cặp <code>(Money, string)</code> để gom cả hai loại kết quả. Cách này làm được nhưng kéo theo đổi chữ ký và một abstraction mới. Tác giả không tuyên bố lambda hay vòng lặp rõ nhánh thắng tuyệt đối: code thường được đọc nhiều hơn viết, nên có thể thử cả hai rồi đánh giá độ dễ đọc; ngay cả sau khi thử, complexity, cohesion và coupling cũng không quyết định được phong cách nào luôn tốt hơn.

## 9. Một abstraction mới có thể làm code sạch hơn, nhưng có giá của nó

Trong ví dụ của sách, <code>Portfolio</code> đọc trường <code>amount</code> của từng <code>Money</code> sau chuyển đổi rồi tự cộng tổng. Cách khác là cho <code>Money</code> một phép cộng chỉ chấp nhận cùng loại tiền. Khi ấy <code>Portfolio</code> có thể cộng các giá trị <code>Money</code> và không cần bóc rồi lắp lại đối tượng.

Thiết kế mới đóng gói phép cộng gần dữ liệu hơn, nhưng cũng thêm một method, test và quy tắc lỗi khi hai loại tiền khác nhau. Có thể xem đây là giảm một abstraction bị rò rỉ; cũng có thể cho rằng <code>Bank</code> vẫn cần đọc thông tin tiền tệ và một method mới chưa giảm đủ coupling. Không có con số cohesion hay complexity nào tự xác định ranh giới đúng.

Trong ví dụ JavaScript, <code>Portfolio</code> nhận một đối tượng “bank-like” chỉ cần có <code>convert</code>; có thể thay ngân hàng thật bằng một object giả luôn trả cùng kết quả để kiểm tra phép tích lũy. Đây là một test double hợp lệ cho câu hỏi về contract, nhưng không mô phỏng nghiệp vụ ngân hàng. Cùng lúc đó, <code>Portfolio</code> tự tạo <code>Money</code> bên trong, nên thay thế dependency này khó hơn: khi một class tự khởi tạo dependency cụ thể, caller khó đưa biến thể khác vào. Nhận dependency qua một interface tạo ra điểm để caller inject implementation khi test; đó là lợi ích của interface dependency, không phải lý do để tạo interface cho mọi kiểu.

**Test double** là code thay thế một method, class hay module sản xuất để test chạy hệ thống với dependency thay thế đó. Ví dụ trong sách tạo mười khoản <code>Money</code> với số tiền và currency tùy ý, rồi đưa vào một fake <code>Bank</code> luôn trả về <code>π Kalganid</code>. Vì mỗi lần gọi <code>convert</code> đều trả cùng kết quả, test kỳ vọng tổng bằng mười lần số đó; bài test kiểm tra cách <code>Portfolio</code> tích lũy, không mô phỏng nghiệp vụ đổi tiền. Nếu gọi code thật dễ hơn thì dùng code thật; nếu fake tốn ít công hơn và kiểm tra đúng hợp đồng thì fake có ích. Nhưng fake có thể che side effect thật hoặc tự tạo side effect không có trong production. Method không giữ state, chỉ phụ thuộc tham số tường minh, thường dễ thay bằng fake hơn method dựa vào global hay state mutable bên ngoài. [Bài về testing fakes, mocks và adapter thật](/vi/notes/go/testing-fakes-mocks-and-real-adapters/).

Chương dùng **Law of Demeter** như lời nhắc để các module “đừng nói chuyện với người lạ”: đừng để một module thăm dò sâu vào đối tượng không thuộc trách nhiệm trực tiếp của nó. Sách gắn cách nghĩ này với coupling lỏng hơn và cohesion cao hơn. **Least surprise** khuyến khích hành vi và cách viết khớp kỳ vọng của người dùng; ở đây “người dùng” còn gồm developer đang bảo trì code và chính ta vài tháng sau. Ví dụ Python viết <code>if not failures</code> vì chuỗi rỗng được xem là false; cách này hợp idiom và dễ nhận ra với người đọc Python nhưng không tự làm giảm cyclomatic complexity. Cả hai nguyên tắc là heuristic thiết kế, không phải lệnh cấm tuyệt đối. Với <code>Money</code>, sách so sánh một method cộng mới với cách để <code>Portfolio</code> tự cộng các trường <code>amount</code>; lựa chọn nào hợp hơn còn tùy nơi sở hữu quy tắc và phần coupling thật sự được giảm.

Ví dụ cộng tiền cũng làm lộ hợp đồng lỗi khác nhau. Go thử cộng cùng loại tiền và yêu cầu cách biểu diễn trường hợp khác loại; sách gợi ý trả <code>nil</code> hoặc panic, rồi chỉ xem panic là có thể biện minh khi lời gọi chỉ xảy ra sau bước đổi tiền bảo đảm cùng loại. JavaScript ném lỗi khi khác tiền tệ; test trong sách kỳ vọng <code>Cannot add USD to EUR</code> hoặc <code>Cannot add EUR to USD</code> tùy thứ tự toán hạng. Python định nghĩa <code>Money.__add__(self, a)</code>: nếu <code>a</code> tồn tại và cùng currency, method trả về một <code>Money</code> mới có tổng hai amount; nếu khác currency hoặc <code>a</code> là <code>None</code>, nó trả <code>None</code>. Test cộng 5 USD với 10 USD theo cả hai thứ tự đều mong đợi 15 USD, rồi kiểm tra USD + EUR và USD + None đều cho <code>None</code>. Đây là các lựa chọn trong ví dụ và bài tập của sách, không phải quy tắc bắt buộc cho mọi API hay cho model trong dự án này.

Phần Python tiếp tục đổi hợp đồng của <code>Bank.convert</code> thành hai kết quả: khi tìm thấy tỷ giá, nó trả <code>(Money, None)</code>; khi thiếu tỷ giá, trả <code>(None, missingKey)</code> thay vì ném exception. Test dùng 10 EUR để minh họa tỷ giá 1.2 cho kết quả 12 USD, sau đó đổi thành 1.3 thì kết quả thành 13 USD; trường hợp thiếu tỷ giá EUR sang Kalganid trả key <code>EUR-&gt;Kalganid</code>. <code>Portfolio.evaluate</code> khởi tạo tổng bằng <code>Money(0, currency)</code>, cộng từng khoản đổi thành công, đồng thời gom các key thất bại bằng dấu phẩy. Nếu không có key thiếu, nó trả tổng; nếu có, nó ném lỗi chứa danh sách tỷ giá còn thiếu. Như vậy lỗi không còn được phát ra riêng lẻ từ mỗi lần gọi <code>Bank.convert</code>, mà được tập hợp tại thao tác đánh giá danh mục. Tác giả nhận xét phiên bản này ngắn hơn và có cyclomatic complexity thấp hơn, rồi đưa lệnh <code>flake8 --max-complexity=1 --select=C</code> để kiểm tra ví dụ; ngưỡng thấp này dùng để liệt kê hàm trong sách, không phải ngưỡng chất lượng cần đạt.

Trong hợp đồng Go mà sách phác thảo, <code>Money.Add</code> nhận một <code>*Money</code> khác và trả về <code>*Money</code>; chỉ cộng khi currency khớp. Test JavaScript làm rõ hai phía của hợp đồng: cộng 5 và 10 cùng currency theo cả hai thứ tự đều được 15; cộng EUR với USD hoặc USD với EUR đều phải báo lỗi phù hợp. Sau khi có phép cộng, <code>Portfolio.evaluate</code> có thể khởi tạo tổng bằng <code>Money(0, currency)</code>, cộng từng <code>Money</code> đã đổi currency rồi trả chính object tổng thay vì mở nó ra thành số rồi dựng lại. Ghi chú của sách nói phần cài đặt <code>Money.add</code> được để làm bài tập, còn repository có lời giải tham khảo.

Hai chú thích của ví dụ JavaScript cũng giúp đọc đúng test double: hàm <code>convert</code> không khai báo tham số vì nó bỏ qua toàn bộ input, trong khi JavaScript vẫn cho phép gọi hàm với số lượng tham số khác phần khai báo. Chú thích kế tiếp nói các method phụ thuộc global state khó thay bằng test double; vì vậy dependency và state ẩn làm việc kiểm tra khó hơn. Đây là chi tiết JavaScript trong ví dụ và nguyên tắc thiết kế rộng hơn, không phải ngữ nghĩa của Go.

## 10. TDD là cách tìm thiết kế và phản hồi, không phải cuộc thi viết test

Chương 14 áp dụng góc nhìn profile–purpose–process lên code Go, JavaScript và Python đã xây trong sách. Tác giả nhắc tới các bài viết và bài nói tuyên bố TDD đã lỗi thời, rồi nêu rõ quan điểm của mình: những lời tuyên bố TDD “đã chết” còn quá sớm và phóng đại. Đây không phải lời kêu gọi làm TDD như nghi thức. Mục tiêu ông đặt ra là dùng TDD để thiết kế code đơn giản hơn và tăng độ tin cậy; unit test là phương tiện cho mục tiêu ấy, không phải sản phẩm cuối. Nếu có cách tạo ra production code hoàn hảo mà không cần TDD, ông nói ta nên dùng cách đó; hiện chưa biết cách nào bảo đảm điều ấy, nên TDD là một con đường thực hành được để tiến gần code đơn giản, vững và chất lượng.

Hãy giữ test trong CI khi production code còn tiếp tục thay đổi. Test giống giàn giáo giúp xây công trình, nhưng phần mềm đang dùng thường xuyên được sửa nên giàn giáo ấy cũng cần được giữ và cập nhật. Test không chỉ dựng code lần đầu; nó còn giúp phát hiện hành vi đã hỏng khi refactor hoặc thêm tính năng. Điều đó không có nghĩa mỗi dòng phải có một test riêng. Theo câu trả lời của Kent Beck được chương trích, hãy viết vừa đủ test để đạt mức tin cậy cần thiết; ông nói có những lỗi mình hiếm khi mắc nên thường không viết test riêng cho chúng, nhưng lại cẩn thận hơn với lỗi kiểm tra logic của test và với code có nhiều điều kiện phức tạp. Khi làm theo nhóm, ông điều chỉnh chiến lược để kiểm tra cẩn thận những chỗ cả nhóm thường sai. Ông cũng tự nhận mức tin cậy của mình có thể cao hơn chuẩn ngành và có thể chỉ là sự tự tin quá mức. Đây là quan điểm cá nhân về chiến lược test, không phải công thức chung.

Chương cho rằng chưa có một lý thuyết phổ quát hoàn chỉnh để quyết định mọi test nào nên viết hay bỏ; vì thế cần dựa vào bằng chứng thực nghiệm lẫn lý thuyết và tiếp tục thử nghiệm. Tác giả nhìn lại việc đã hơn mười năm kể từ phát biểu của Beck và phỏng đoán có thể phải mất thêm bảy hoặc tám năm mới có lý thuyết gần phổ quát, nhưng đồng thời nói rõ ông không biết điều đó có xảy ra hay không. Đây là suy đoán tại thời điểm viết sách, không phải dự báo hiện tại. Một footnote dẫn người đọc tới test pyramid để tìm hiểu cách phân lớp kiểm tra sâu hơn; kim tự tháp là mô hình thảo luận, không phải khuôn bắt buộc cho mọi hệ thống.

Phần kết của sách phân biệt việc kết thúc hành trình TDD được trình bày trong cuốn sách với việc kết thúc quá trình học. Tác giả gợi ý xem repository đi kèm để theo dõi cập nhật và phần chưa được giải thích sâu, trao đổi với độc giả khác về cách giải bài toán và cách mở rộng nó. Cuốn sách khép lại ở đây; việc hình thành thói quen dùng TDD trong công việc thực tế mới chỉ bắt đầu.

## 11. Coverage nói test đã đi qua đâu; nó không nói test đã chứng minh gì

Câu cam kết thứ năm trong chương 32 mượn thông điệp của Robert Baden-Powell: hãy để những gì mình tạo ra tốt hơn, đừng làm chúng xuống cấp. Từ đó có “Boy Scout Rule”: mỗi lần nhận code, hãy để nó sạch hơn một chút; tác giả gọi việc tăng test coverage là một trong những hành động tử tế ngẫu nhiên có thể làm ngay.

Coverage cho biết dòng hoặc nhánh nào đã được thực thi, chứ không cho biết test đã khẳng định kết quả nào. Một đường chạy có thể đi qua code mà không kiểm tra giá trị trả về hay trạng thái sau đó. Chương đưa ra ví dụ cố ý gây sốc: bỏ các assertion khỏi test đang thất bại có thể khiến test chạy xa hơn và làm coverage tăng, dù bộ test đã mất khả năng phát hiện lỗi. Đây là lý do coverage không nên trở thành KPI quản lý hoặc ngưỡng phạt làm build đỏ.

Hãy dùng coverage như dụng cụ của developer để tìm vùng còn ít được kiểm tra, rồi viết test có assertion thật cho hành vi đáng bảo vệ. Tác giả xem 100% là mục tiêu tiệm cận: nhiều hệ thống không bao giờ đạt tới, nhưng điều đó không phải lý do để ngừng cải thiện. Mục tiêu này nói về nỗ lực liên tục, không biến phần trăm thành bằng chứng rằng hợp đồng đã đúng. Hướng dẫn Go là gợi ý cụ thể về cách viết và review, không phải thang điểm số cho chất lượng code. [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) và [Google Go Style Guide](https://google.github.io/styleguide/go/)

## 12. Mutation testing tìm những khoảng trống cụ thể trong bộ test

Coverage 100% không tự tạo ra semantic stability. Chương nêu TDD, TCR và ở mức thấp hơn là Small Bundles như các kỷ luật có thể tiến gần mục tiêu: nếu thực hiện triệt để, mỗi dòng, điều kiện và nhánh đều được test. Nhưng kỷ luật đó khó duy trì tuyệt đối trong thực tế, nên ngay cả người làm TDD cẩn thận vẫn có thể để sót khoảng trống.

Mutation testing tìm một số khoảng trống ấy bằng một vòng lặp cụ thể: công cụ chạy bộ test và đo coverage, thay code bằng một biến thể có nghĩa khác, rồi chạy test lại. Ví dụ, nó có thể đổi <code>&gt;</code> thành <code>&lt;</code>, <code>==</code> thành <code>!=</code>, hoặc thay phép gán <code>x = value</code> bằng <code>x = null</code>. Biến thể được gọi là **mutation**; nếu test vẫn chấp nhận nó thì đó là **mutation sống sót**. Theo mục tiêu của tác giả, không nên còn mutation sống sót: hãy xem từng biến thể để tìm assertion hoặc trường hợp còn thiếu.

Một mutation sống sót là đầu mối, chưa phải phán quyết. Có biến thể tương đương về hành vi hoặc chỉ thay code không quan sát được theo hợp đồng đã chọn; ngược lại, giết được một tập mutation không chứng minh rằng mọi lỗi thực tế đều bị bắt. Tác giả cũng cảnh báo chi phí: ngay hệ thống nhỏ có thể chạy hàng giờ, nên ông gợi ý chạy loại kiểm tra này vào cuối tuần hoặc cuối tháng và cho rằng nỗ lực định kỳ có thể tìm ra lỗi tinh vi.

Chương tuyên bố 100% coverage kéo theo mọi thay đổi ngữ nghĩa phải làm test thất bại. Không nên coi đó là một bảo đảm: coverage đo code đã chạy, còn sức mạnh assertion là câu hỏi khác. Mutation testing chỉ thử một tập thay đổi do công cụ tạo ra. **Semantic stability** là thuộc tính của bộ test: test thất bại khi một hành vi bắt buộc bị phá vỡ. Coverage, mutation testing và acceptance testing có thể cùng cải thiện thuộc tính đó hướng tới mức đầy đủ hơn; không kỹ thuật đơn lẻ nào chứng minh đã bắt được mọi cách phá hợp đồng.

## 13. Dọn một góc nhỏ để học code và kiểm tra độ mềm của nó

Tác giả mô tả dọn code là refactor với mục tiêu cải thiện. Không cần đợi tới khi có code smell rõ ràng: có thể sửa một tên, cấu trúc hoặc cách tổ chức rất nhỏ. Người khác có thể không nhận ra thay đổi, thậm chí cho rằng nó làm code kém sạch hơn. Tác giả vẫn xem việc ấy có ích nếu nó giúp mình hiểu code và làm việc với code đó tự tin hơn, dù không thể chứng minh trạng thái code đã tốt lên khách quan.

Mỗi lần dọn cũng “làm mềm” code bằng cách thử xem nó có chịu thay đổi không. Nếu một chỉnh sửa nhỏ lại khó thực hiện, ta vừa phát hiện một điểm thiếu linh hoạt để tìm hiểu và xử lý. Đây là quan sát của tác giả về cách học hệ thống; trong thực tế, độ khó có thể đến từ thiếu kiến thức, thiếu test hoặc coupling, nên cần tìm nguyên nhân trước khi mở rộng phạm vi refactor.

Cuối chương, “những gì ta tạo ra” được mở rộng ra ngoài code: thiết kế, tài liệu, lịch biểu và kế hoạch cũng cần được cải thiện liên tục. Hãy sửa artifact khi có điều cụ thể cần làm tốt hơn, không phải chỉ để tạo hoạt động dọn dẹp cho có.

## 14. Năng suất của nhóm không bằng tốc độ gõ code

Chương 33 mở bằng cam kết thứ sáu: làm mọi điều có thể để giữ năng suất của mình và người khác ở mức cao, không làm điều khiến năng suất giảm. Martin nói sách này nói về việc đi nhanh, nhưng kinh nghiệm ngành mà ông viện dẫn dẫn tới một kết luận khác: muốn nhanh thì phải làm tốt. Code sạch, thiết kế sạch, test giữ ổn định hành vi, pattern phù hợp, method nhỏ và tên chính xác là cách gián tiếp giảm chi phí sửa đi sửa lại.

Phần trực tiếp bắt đầu từ *viscosity* — độ ma sát của môi trường làm việc. Năng suất không chỉ là tốc độ gõ: build, test, debug, deploy, yêu cầu, phân tích, thiết kế, họp, nghiên cứu, hạ tầng và công cụ đều nằm trong đường đi từ ý tưởng tới kết quả. Nếu làm code nhanh hơn vô hạn mà phần còn lại vẫn chậm, năng suất chung cũng chỉ nhích lên ít.

Vì vậy, hãy nhìn vào đường đi từ một thay đổi nhỏ đến phản hồi đáng tin. Việc nào khiến người viết phải chờ? Câu hỏi nào bị chuyển giữa nhiều người? Có bước nào hay làm lại vì kết quả trước không được lưu? Giải quyết nút thắt lặp lại có thể giúp cả nhóm hơn việc yêu cầu từng người gõ nhanh hơn.

## 15. Giảm thời gian chờ mà vẫn giữ bằng chứng cần thiết

Nếu một thay đổi 5 phút buộc chờ build nửa giờ, hãy tìm nguyên nhân: dependency được tải lại, bước không cần chạy ở mọi lần sửa, test tích hợp khởi tạo hạ tầng quá chậm hay cache sai. Martin thách thức người đọc rút build xuống khoảng một hoặc hai phút và xem đó như bài toán thiết kế. Đây là mục tiêu rất mạnh của tác giả trong bối cảnh ông viết, không phải SLO áp dụng cho mọi repository; hãy đo bottleneck thực tế và thay từng bước để xem phản hồi có nhanh hơn mà pipeline vẫn giữ bằng chứng cần thiết không.

Martin minh họa bằng chiếc laptop bốn lõi 2.8 GHz của mình và phép tính khoảng 10 tỷ lệnh mỗi giây; từ đó ông lập luận rằng hệ thống nhỏ hơn nên có thể được test trong chưa tới một giây. Đó là lập luận khuyến khích xem lại chi phí, không phải benchmark: I/O, database, đồng bộ, khởi tạo tiến trình và môi trường chạy làm thời gian thực tế khác xa phép đếm lệnh CPU.

Tác giả đề nghị không lặp setup đắt tiền trong nhiều test: một lần kiểm tra login thường đủ để xác nhận luồng đó, còn các test khác có thể bỏ qua login bằng mock hoặc test API riêng. Tương tự, nếu nhiều test phải đi qua cùng một chuỗi màn hình/menu, hãy cân nhắc một API kiểm thử để đưa hệ thống nhanh tới trạng thái cần kiểm tra. Ông đặt mục tiêu bộ test dưới một giây, build khoảng một đến hai phút và khuyên mock database trong phần lớn test để cùng query không chạy đi chạy lại. Đây là các khuyến nghị mạnh của tác giả trong bối cảnh ví dụ và thời điểm viết, không phải ngưỡng hay tỷ lệ phù hợp cho mọi codebase. Điều có thể giữ lại là đo thời gian chờ, bỏ setup lặp không cung cấp thêm bằng chứng và vẫn giữ test tích hợp xác nhận hành vi thật.

Rút ngắn feedback không nên biến thành quy tắc “mọi test chỉ chạy một lần” hoặc bỏ kiểm tra đường đi thật. Ta có thể có test service dùng fake cho quy tắc nghiệp vụ, rồi một số test integration đi qua database, HTTP hoặc đăng nhập thật để xác nhận hợp đồng giữa các thành phần.

Với database, mock không xác nhận SQL có đúng với engine, transaction có giữ invariant hay constraint hoạt động như dự định. Hãy giảm phần setup lặp ở test nhanh, nhưng giữ một tập integration phù hợp để kiểm tra hành vi thật. [Bài về kiểm tra database và ranh giới bên ngoài](/vi/notes/go/testing-database-and-external-boundaries/).

Tác giả còn xếp ổ đĩa, WebSocket, màn hình giao diện và ngay cả SSD vào nhóm có thể làm test chậm; ông khuyên mock hoặc bypass chúng để đưa phần chậm ra khỏi critical path của vòng test nhanh. Đây là cách rút ngắn phản hồi, không phải lý do bỏ mọi kiểm tra qua ranh giới thật: giữ integration test ở nơi nó cung cấp bằng chứng cần thiết.

## 16. Build và test nhanh giúp sai lầm xuất hiện gần lúc ta tạo ra chúng

Một bộ test chạy nhanh rút ngắn khoảng cách giữa “vừa đổi code” và “biết có gì sai”. Nếu phải đợi lâu, người viết dễ chuyển sang công việc khác; khi kết quả trả về, họ có thể đã quên trạng thái mình vừa thay.

Không phải mọi test đều cần chạy trong cùng một vòng phản hồi. Chia lớp kiểm tra theo chi phí và phạm vi: kiểm tra nhanh chạy khi thay đổi thường xuyên; test tích hợp hoặc mutation test nặng chạy khi phù hợp với rủi ro và pipeline. Đặt ngưỡng, thời gian và nơi chạy dựa trên dữ liệu của dự án, không dựa trên lời khuyên “mọi hệ thống phải test dưới một giây”. Tốc độ phụ thuộc I/O, database, kích thước hệ thống và môi trường CI.

## 17. Debug và deploy cũng có thể giảm ma sát bằng cơ chế lặp lại

Test có assertion sát hợp đồng, log có ngữ cảnh và bước tái hiện ổn định giúp tìm lỗi nhanh hơn. Coverage có thể chỉ vùng chưa chạy; acceptance test kiểm tra hành vi ở ranh giới người dùng; mutation test có thể thăm dò một số điểm yếu của assertion. Không công cụ nào thay thế việc lần theo dữ liệu và điều kiện đã tạo ra lỗi.

Martin hỏi vì sao debug còn lâu nếu ta đã có kỷ luật test, unit/acceptance test, coverage và thỉnh thoảng mutation testing; ông cho rằng dùng tất cả hoặc chỉ một phần cũng có thể làm thời gian debug gần như không đáng kể. Đây là kết luận quá lạc quan nếu hiểu thành bảo đảm: các kiểm tra ấy có thể thu hẹp vùng tìm lỗi, nhưng không loại bỏ lỗi môi trường, quan sát kém hay hành vi ngoài hợp đồng.

Deploy cũng là một quy trình. Tác giả phản đối deploy thủ công và đề nghị tự động hóa, viết test cho quy trình đó, rồi hướng tới deploy lặp lại bằng một lần bấm. Hãy giữ lại nguyên tắc giảm thao tác tùy tiện, đồng thời kiểm tra điều kiện trước/sau, quyền, trạng thái dữ liệu, khả năng dừng/khôi phục và quan sát sau deploy; một nút bấm không tự bảo đảm an toàn. Cách đi từ build tới deploy và phát hành đã được phân tích trong [bài CI và an toàn phát hành](/vi/notes/go/continuous-delivery-ci-and-change-safety/).

## 18. Bảo vệ khoảng tập trung là công việc của cá nhân lẫn nhóm

Họp và thông báo có thể cắt một việc cần suy nghĩ thành nhiều mảnh nhỏ. Thay vì chỉ đếm số giờ có mặt, hãy hỏi nhóm nào cần quyết định, ai thật sự cần có mặt và kết quả nào cần được ghi lại. Có cuộc họp cần thiết để phối hợp; một cuộc họp khác có thể được rút ngắn hoặc thay bằng cập nhật viết.

Chương 33 đưa ra lời khuyên rất thẳng: khi cuộc họp chán, hãy chờ một quãng ngừng, nói lịch sự rằng mình không còn cần góp ý rồi xin phép quay lại công việc; từ chối phần lớn lời mời, đừng dự chỉ vì sợ bỏ lỡ, yêu cầu người mời giải thích vì sao cần mình, báo trước có thể chỉ ở vài phút và ngồi gần cửa. Tác giả còn giao cho trưởng nhóm/quản lý trách nhiệm bảo vệ thời gian của đội. Đây là cách nói quyết liệt của ông, không phải nghi thức giao tiếp hợp với mọi văn hóa hay trách nhiệm tham dự. Chọn người cần có mặt theo quyết định cần đưa ra; ở lại khi vai trò của ta thực sự cần thiết.

## 19. Âm nhạc, cảm xúc và trạng thái “flow” không giống nhau ở mọi người

Tác giả kể rằng khi xem lại code cũ, ông phát hiện lời bài hát mình nghe đã lọt vào comment; sau đó ông ngừng nghe nhạc khi code và thấy mình vui hơn với code cũng như chú ý chi tiết tốt hơn. Ông liên hệ việc lập trình và âm nhạc đều sắp xếp các yếu tố theo chuỗi, lựa chọn và lặp, rồi đưa ra giả thuyết rằng chúng có thể dùng chung một phần chú ý. Ông đề nghị thử code một tuần không nghe nhạc. Đây là kinh nghiệm và giả thuyết cá nhân, không phải kết luận khoa học cho mọi người; hãy tự so sánh một khoảng đủ dài và xem độ tập trung, lỗi phải sửa, cũng như mức thoải mái của mình.

Chú thích 1 ở trang 578 dẫn một câu trong phim *The Comancheros* (1961): nhân vật do John Wayne thủ vai kể về một cặp vợ chồng từng cãi nhau dữ dội, rồi nhận ra thắng-thua không còn quan trọng khi qua năm tháng họ học cách sống bình tâm bên nhau và thấy đời đáng sống. Đó là giai thoại mở đầu cho phần nói về cảm xúc, không phải bằng chứng tâm lý.

Ông kể rằng căng thẳng cảm xúc làm ông khó tập trung; thay vì cố gõ code hay che cảm xúc bằng nhạc và cuộc họp, ông khuyên hành động vào nguyên nhân. Ví dụ cá nhân của ông là gọi cho người bạn đời để thử giải quyết cuộc cãi vã; đôi khi chỉ việc bắt đầu hành động đã đủ giúp ông chuyển sự chú ý lại, dù vấn đề chưa được giải quyết. Ông cũng nói trạng thái hyperfocus có cảm giác rất mạnh nhưng code ông viết trong trạng thái ấy thường kém cân nhắc hơn; pairing, tắt nhạc hoặc tạm rời công việc giúp ông giữ mình trong môi trường thực và ngắt tunnel vision. Đây là trải nghiệm của tác giả, không phải quy tắc tâm lý; mỗi người cần cách hồi phục khác nhau và nên tìm sự hỗ trợ phù hợp khi vấn đề vượt quá một lần nghỉ ngắn.

## 20. Dùng Pomodoro như nhịp làm việc thử nghiệm, không làm KPI

Kỹ thuật Pomodoro trong chương dùng một khoảng tập trung rồi nghỉ ngắn; ví dụ quen thuộc là 25 phút làm và 5 phút nghỉ. Chú thích 2 giải thích *pomodoro* là từ tiếng Ý chỉ quả cà chua; tác giả nhận xét người nói tiếng Anh thường dùng từ *tomato*, nhưng cụm “Pomodoro Technique” cho kết quả tìm kiếm tốt hơn. Tác giả nói khoảng 15–45 phút cũng có thể phù hợp, miễn người dùng thử một nhịp và giữ đủ lâu để biết nó có giúp hay không. Ông gọi việc bảo vệ khoảng tập trung là “defend the tomato”: báo cho người ngắt quãng biết khi nào sẽ quay lại rồi xử lý việc đó trong giờ nghỉ, trừ tình huống cần phản ứng ngay. Nếu chuông reo khi chỉ còn khoảng nửa phút để làm test chạy qua, tác giả sẵn sàng hoàn tất nhưng không kéo dài quá một phút; đây là cách cá nhân ông giữ nhịp, không phải luật thời gian cho mọi việc. Khi đã quen nhịp, ông gợi ý đếm tomato đã hoàn thành để phân bổ thời gian cho task, ước lượng việc quen thuộc và xếp lịch họp, bữa trưa quanh các khoảng tập trung; cần cập nhật dự đoán khi một khoảng bị gián đoạn hoặc task có nhiều bất định.

Tác giả còn xem số “quả cà chua” hoàn thành là tín hiệu để một người nhìn lại năng suất trong ngày và lên kế hoạch cho hôm sau. Dùng nó như phép đo cá nhân để hiểu nhịp làm việc, không phải điểm so sánh giữa đồng nghiệp: nó không đo trực tiếp giá trị công việc, độ khó của yêu cầu hoặc đóng góp của người khác. Đừng so điểm Pomodoro giữa các đồng nghiệp hoặc biến khoảng thời gian tập trung thành cam kết không nhận bất kỳ tình huống khẩn cấp nào.

## 21. Estimate là dự đoán có điều kiện; commitment là lời hứa

Cam kết số 8 mở đầu chương: estimate phải trung thực cả về độ lớn lẫn độ chính xác; đừng hứa khi chưa có mức chắc chắn hợp lý. Một estimate trả lời: “Với thông tin hiện có, khả năng công việc cần bao lâu?” Commitment trả lời: “Tôi hứa sẽ hoàn thành trước mốc nào?” Hai câu khác nhau, dù người nghe có thể nhầm một ngày cụ thể với một estimate.

Chương 35 nói về dự án và công việc lớn kéo dài nhiều ngày hoặc nhiều tuần; tác giả phân biệt phạm vi đó với cách ước lượng task nhỏ và user story trong Agile mà ông bàn ở *Clean Agile* (được dẫn ở chú thích trang 582). Tác giả cho rằng estimate thường sai hai, ba, thậm chí bốn hoặc năm lần và việc hiểu sai estimate đã làm tổn hại niềm tin giữa lập trình viên với doanh nghiệp. Đây là nhận định rộng của tác giả, không phải phép đo được chứng minh trong chương.

Theo tác giả, nhiều estimate trở thành “lời nói dối” vì được dựng ngược từ ngày kết thúc đã định sẵn. Ông lấy ví dụ Healthcare.gov có ngày vận hành do luật quy định, một quản lý chỉ lặp lại “phải kịp ngày đó” mà không đưa ra cách làm, và một kế hoạch lớn dán đầy vòng tròn, mũi tên, nhãn, task mà lập trình viên gọi là “The Laugh Track”. Những câu chuyện này minh họa vấn đề khi lịch bị áp trước; chúng không chứng minh mọi deadline đều vô lý. Ngày do bên khác đặt không tự làm công việc ngắn lại. Hãy nêu điều đã biết, điều chưa biết, khoảng dự đoán và cách giảm bất định để người chịu trách nhiệm quyết định nguồn lực, phạm vi hoặc rủi ro.

## 22. Độ chính xác và độ hẹp không đồng nghĩa

Độ chính xác của estimate nói khoảng đó có bao trùm kết quả thật với mức tin cậy nào; độ hẹp nói khoảng đó giúp ta khoanh thời gian tới đâu. “Từ hôm nay đến mười năm nữa” có thể bao trùm lúc hoàn thành chương trình Hello World nhưng quá rộng để chọn kế hoạch. “Hôm qua lúc 2:15 sáng” rất hẹp nhưng gần như chắc sai nếu công việc còn chưa bắt đầu. Estimate tốt cần trung thực cả về khoảng kết quả lẫn độ hẹp mà dữ liệu cho phép.

Hai câu chuyện cho thấy estimate có thể lệch rất xa theo cả hai hướng. Năm 1978, tác giả làm firmware assembler cho thiết bị đo đường dây điện thoại dùng bộ xử lý Intel 8085. Chương trình được biên dịch thành một file nhỏ hơn 32 KB rồi đốt vào 32 chip ROM, mỗi chip 1 KB, lắp trên ba bo mạch. Chỉ một dòng thay đổi cũng làm địa chỉ các routine phía sau đổi; do các routine gọi lẫn nhau, nhóm phải đốt lại cả 32 chip và gửi kỹ thuật viên đi thay chúng ở nhiều tổng đài. Việc tháo lắp chip còn có thể làm chân chip cong hoặc gãy mà khó nhận ra.

Để chỉ triển khai chip bị đổi, tác giả và quản lý thiết kế bảng vector, lời gọi gián tiếp và chia chương trình thành các phần độc lập nhỏ hơn 1 KB. Chú thích 2 gọi mỗi chip đã được biến thành một “polymorphic object”; đây là cách ví von của tác giả cho thiết kế thời đó, không phải mô tả một class Go. Ông ước lượng việc thay đổi này mất hai tuần; thực tế mất mười hai — lệch hệ số sáu. Quản lý không nổi giận vì thấy tiến độ hằng ngày, nhận status đều và hiểu độ phức tạp phát sinh.

Ở câu chuyện thứ hai, CCU-CMU là một lần tái kiến trúc thiết bị đo để phù hợp với mạng chuyển mạch số thay cho hệ thống dây đồng. Nhóm đã hứa sản phẩm tổng quát này từ trước, ước lượng phần mềm khoảng một năm công nhưng liên tục trì hoãn. Khi một khách hàng nhỏ với cấu hình chuyển mạch tối thiểu cần sản phẩm trong tháng kế tiếp, quản lý chỉ ra rằng cấu hình đó loại bỏ gần hết độ phức tạp mà CCU-CMU đầy đủ phải giải quyết. Tác giả làm một thiết bị chuyên dụng, chỉ dùng cho khách hàng đó, trong hai tuần và gọi nó là pCCU. Hai kết quả trái chiều không khiến estimate vô nghĩa; chúng cho thấy thay đổi phạm vi và giả định có thể làm thời gian lệch rất xa.

Thay vì nói “xong vào thứ Sáu”, có thể nói “nếu không tìm thấy writer nào khác, công việc có khả năng nằm trong khoảng 7–12 ngày làm việc; bước kiểm kê trong ngày đầu sẽ cho biết có giữ được khoảng đó không”. Phần trăm chỉ có ích nếu định nghĩa rõ đang nói xác suất đạt trước mốc nào và cách nhóm hiệu chỉnh con số ấy bằng kết quả trước đây.

## 23. Ba điểm B/N/W giúp làm lộ những điều ta chưa biết

Một cách biểu đạt thường dùng là ba ước lượng:

- **B — best case:** mọi việc đều thuận lợi; tác giả gắn với khoảng 5% cơ hội đạt được.
- **N — normal case:** nếu công việc diễn ra gần với trải nghiệm thường gặp.
- **W — worst case:** ước lượng theo Murphy’s law, giả định điều có thể trục trặc đều trục trặc; tác giả gắn với khoảng 95% cơ hội hoàn thành trước mốc này.

Chương gắn B/N/W với các mức 5%, 50% và 95%, rồi dùng công thức PERT để tính trung bình và độ lệch chuẩn gần đúng. Tác giả viết rằng N tương ứng khoảng 50%, B khoảng 5%, W khoảng 95%; công thức trung bình là µ = (2N + (B + W) / 2) / 3, tương đương (B + 4N + W) / 6. Chú ý một chỗ cần hiệu chỉnh: nếu B và W thật sự là phân vị 5% và 95% của cùng phân phối thì khoảng giữa chúng chứa 90% xác suất; nhưng công thức σ = (W − B) / 6 lại coi khoảng đó rộng sáu sigma. Nếu khoảng đối xứng quanh trung bình, điều này tương ứng khoảng ±3σ và trên 99% với đường cong chuẩn. Vì vậy, không nên trình bày các mức tin cậy và công thức này như một phân phối đã được hiệu chỉnh nhất quán. Sách viết đầy đủ PERT là Program Evaluation and Review Technique, liên hệ phương pháp với chương trình Polaris và nói cách này đã được dùng trong hàng nghìn dự án; lịch sử sử dụng không chứng minh dữ liệu B/N/W của nhóm mình đã được hiệu chỉnh:

~~~text
µ = (B + 4N + W) / 6
σ = (W - B) / 6
~~~

Bản thân ba con số chủ quan không tạo ra một phân phối xác suất đã được kiểm chứng. Trước khi báo “95%”, nhóm cần có dữ liệu lịch sử hoặc quy trình hiệu chỉnh cho thấy W thật sự ứng với mức tin cậy đó. Nếu chưa có, hãy gọi chúng là kịch bản thấp/thường/cao, nêu giả định và dùng công thức như phép tổng hợp tham khảo, không như lời bảo đảm thống kê. Muốn thu hẹp khoảng một cách có căn cứ, cần mua thêm thông tin bằng bước khảo sát hoặc làm một phần công việc; độ chắc chắn hoàn hảo chỉ đến khi công việc đã hoàn tất.

## 24. Cộng các estimate đòi hỏi biết luồng công việc và giả định

Với một danh sách việc nối tiếp, có thể cộng các kỳ vọng µ. Nếu thời lượng từng việc độc lập, độ lệch chuẩn của tổng được ước lượng bằng:

~~~text
σ_project = sqrt(σ_1² + σ_2² + ... + σ_n²)
~~~

Công thức này không có nghĩa cứ cộng tất cả task rồi có lịch dự án chính xác. Công việc chạy song song cần xét đường găng; các task chịu chung một dependency có thể biến động cùng nhau; một rủi ro rời rạc như “có importer chưa tìm thấy” không phải nhiễu thời gian bình thường trong từng task. Với kế hoạch phức tạp, mô hình lịch có dependency, rủi ro và dữ liệu thực tế rồi mô phỏng các khả năng sẽ đáng tin hơn một phép cộng tay.

Khi cần phân tích lịch xác suất, NASA mô tả việc dùng mô phỏng Monte Carlo; thời lượng có thể dùng phân phối như betaPERT và dựa trên kinh nghiệm, dữ liệu lịch sử hoặc hiệu suất thực tế. Đây là cách tiếp cận cho chương trình/lịch phức tạp; một thay đổi nhỏ không mặc nhiên cần công cụ đó. Nguyên tắc chuyển được là nói rõ dữ liệu và giả định phía sau khoảng estimate. [NASA PP&C Glossary](https://www.nasa.gov/ocfo/ppc-corner/ppc-glossary/)

## 25. Tách rủi ro đã nhận diện khỏi độ dao động của công việc

“Chưa biết có importer ghi trực tiếp vào bảng” là một rủi ro cụ thể: hoặc có writer ấy, hoặc không. “Backfill mất bao lâu khi chạy trên dữ liệu thật” là độ bất định về thời lượng của một việc đã biết. Gộp cả hai vào một số duy nhất khiến người nhận không thấy cần tìm hiểu gì.

Một cách tốt hơn là ghi giả định, người phụ trách xác minh và thời hạn cho câu hỏi đang mở. Nếu bước kiểm tra cho thấy rủi ro xảy ra, cập nhật phạm vi và estimate thay vì giữ con số cũ cho đẹp. GAO nhấn mạnh rằng phân tích risk/uncertainty chỉ đáng tin khi có dữ liệu về rủi ro, giả định được ghi rõ và estimate được cập nhật khi có thông tin mới. Đây là hướng dẫn lập estimate chương trình; ta dùng nó như nguyên tắc về bằng chứng, không mặc định một dịch vụ Go cần quy trình của dự án chính phủ. [GAO Cost Estimating and Assessment Guide](https://www.gao.gov/products/gao-20-195g)

## 26. Ví dụ: ước lượng migration khi chưa biết hết writer

Giả sử hệ thống có bảng orders với 2,4 triệu dòng. Ta cần thêm <code>region_id</code> không được để trống. API Go tạo đơn là writer đã biết; nhóm chưa tìm được danh sách đầy đủ các batch job hoặc importer có thể ghi cùng bảng.

Trước khi báo ngày, nhóm chia việc theo thứ tự và ghi ba khoảng bằng **person-day**. Các số sau chỉ là ví dụ minh họa dựa trên giả định rằng kiểm kê không phát hiện writer mới:

| Bước | Việc cần hoàn tất | B | N | W | µ PERT | σ PERT |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| A | Tìm mọi writer, xác định cách suy ra <code>region_id</code> | 0,5 | 1 | 3 | 1,25 | 0,42 |
| B | Thêm schema tương thích và cập nhật code Go | 1 | 2 | 5 | 2,33 | 0,67 |
| C | Backfill theo lô, kiểm tra dữ liệu cũ | 1 | 3 | 8 | 3,50 | 1,17 |
| D | Diễn tập, áp constraint và theo dõi rollout | 1 | 2 | 4 | 2,17 | 0,50 |

Trạng thái đầu là cột chưa tồn tại, 2,4 triệu dòng cũ chưa có <code>region_id</code> và API đang ghi theo hợp đồng hiện tại. Ở bước A, nhóm xác định nơi lấy giá trị và mọi writer. Nếu chỉ có API, bước B thêm cột còn cho phép NULL, rồi cập nhật Go để đọc và ghi tương thích trong thời gian chuyển đổi. Bản ứng dụng cũ vẫn có thể chạy trong khoảng rollout; vì thế chưa được áp constraint bắt buộc ngay.

Ở bước C, nhóm điền dữ liệu cũ theo lô, đối chiếu số dòng còn thiếu và ghi nhận cách resume nếu một lô lỗi. Chỉ sau khi mọi writer đã ghi <code>region_id</code>, dữ liệu hiện hữu đạt điều kiện và bản diễn tập cho thấy cách áp constraint phù hợp với engine, nhóm mới thực hiện bước D. Thứ tự này biến một câu “thêm một cột” thành các trạng thái có thể kiểm tra; nó không thay thế việc kiểm tra lock, kích thước dữ liệu và cách triển khai cụ thể.

Các trung bình PERT cộng lại thành khoảng 9,25 person-day. Nếu tạm giả định thời lượng độc lập và đi tuần tự, công thức căn tổng bình phương cho σ xấp xỉ 1,49 person-day. Đây là điểm tham chiếu cho **nhánh cơ sở** khi kiểm kê không phát hiện writer khác; không phải ngày lịch, ngày hứa hẹn hay xác suất hoàn thành đã hiệu chỉnh.

Bước A trả lời câu hỏi mà các bước sau phụ thuộc vào. Trong lúc chờ, nhóm có thể rà repository, truy vấn job scheduler và hỏi chủ sở hữu luồng import. Nếu việc tìm kiếm chưa cho kết quả, báo rõ estimate đang có điều kiện; đừng coi “không thấy writer” là bằng chứng “không tồn tại writer”.

## 27. Điều kiện đổi thì estimate phải đổi theo

Giả sử kiểm kê phát hiện một importer ban đêm ghi vào orders và không đi qua API. Kế hoạch ban đầu chỉ cập nhật API nên không còn bao phủ mọi writer. Trước khi áp <code>NOT NULL</code>, nhóm phải tìm nơi importer lấy <code>region_id</code>, sửa luồng ghi hoặc thêm một bước tương thích rồi test cả hai đường.

Khi đó, estimate 9,25 person-day vẫn mô tả nhánh cơ sở, nhưng không còn mô tả công việc hiện tại. Nhóm dừng trước constraint, ghi dependency mới, chia lại các bước bị ảnh hưởng và đưa ra khoảng cập nhật. Nếu một phép thử trên bản sao dữ liệu cho thấy backfill mất 20 giờ thay vì vài giờ, cần cập nhật cả kế hoạch chạy, cửa sổ bảo trì và phương án resume.

Estimate nên có thời điểm, phiên bản giả định và bằng chứng mới nhất. Giữ lại estimate cũ cùng actual giúp nhóm thấy mình thường lạc quan ở khâu nào; sửa số cũ để trông như đã đoán đúng sẽ phá dữ liệu cần cho lần học sau.

## 28. Trả lời yêu cầu “vậy có làm kịp thứ Sáu không?”

Chương khuyên chỉ nhận commitment khi thật sự tin mình có thể hoàn thành. Tác giả mô tả yêu cầu cam kết là cách quản lý chuyển rủi ro sang người thực hiện; quản lý có quyền yêu cầu, nhưng người làm chỉ nên đồng ý nếu thấy hợp lý và có khả năng đạt. Để tăng độ chắc chắn, cách duy nhất là thực hiện thêm một phần công việc; phần chắc chắn đó có chi phí. Hãy trả lời bằng thông tin đủ để người quản lý chọn:

1. Nêu khoảng cho nhánh hiện biết, cùng đơn vị và ngày cập nhật.
2. Liệt kê giả định quan trọng, như “không có writer ngoài API” và dữ liệu diễn tập đại diện.
3. Tách rủi ro chưa xác định khỏi các task đã có thể ước lượng.
4. Nêu bước tìm hiểu rủi ro, thời gian cần và điều kiện sẽ làm estimate thay đổi.
5. Đưa ra lựa chọn: giảm phạm vi, cấp người hỗ trợ inventory, chia rollout hoặc giữ lịch nhưng chấp nhận rủi ro cụ thể.

Nếu dữ liệu cho thấy có thể làm trước thứ Sáu, ta có thể nhận commitment và nói điều kiện của nó. Nếu không chắc, tác giả khuyên nói không và đưa ra khoảng còn bất định — chẳng hạn không hứa thứ Sáu nhưng có thể kéo tới thứ Tư tuần sau — vì lời hứa không đạt được có thể kéo theo chuỗi thất bại cho người làm, quản lý và những người đang phụ thuộc vào lịch. Nói không không có nghĩa từ chối tìm cách giải quyết: hãy cùng tìm workaround hoặc cách thu hẹp phạm vi, đừng vội từ chối nhưng cũng đừng sợ nói không khi cần.

Tác giả cảnh báo trước sức ép kiểu “hãy làm vì tập thể”, so sánh commitment của ta với người khác hoặc hỏi “ít nhất anh sẽ cố chứ?”. Ông cho rằng “tôi sẽ cố” không phải một kế hoạch: người nói đã cố hết sức, còn chưa biết hành động nào sẽ khiến ngày hứa trở nên khả thi. Có thể dùng lời lẽ mềm hơn ví dụ gay gắt trong sách, nhưng vẫn cần nêu điều kiện, phương án và lúc cập nhật tiếp theo; đừng xác nhận một lời hứa chỉ để kết thúc cuộc trao đổi.

## 29. Học liên tục cần có câu hỏi và nhịp quay lại

Cam kết 10 của chương là không ngừng học và rèn nghề. Tác giả khuyên lập trình viên tiếp tục tìm hiểu nhiều ngôn ngữ, framework, quy trình và thiết kế; đặc biệt đừng bỏ qua tài liệu cũ chỉ vì năm xuất bản xa. Ông nhắc những cuốn sách từ thập niên 1960, 1970 và 1980, rồi cho rằng rất ít kiến thức trong ngành thật sự lỗi thời. Đây là lời khuyên rộng của tác giả: nguyên lý như kiểm soát thay đổi, tách trách nhiệm và phản hồi từ test có thể còn hữu ích, nhưng lệnh cài đặt, phiên bản, cấu hình hoặc giới hạn quota vẫn cần kiểm tra lại.

Tác giả nhắc lời khuyên học một ngôn ngữ mới mỗi năm rồi ủng hộ việc đó; ông cho rằng lập trình viên giỏi nên biết khoảng mười hai ngôn ngữ. Nhưng không nên chỉ học nhiều biến thể gần nhau: ông nêu các họ định kiểu tĩnh như Java hoặc C#, thủ tục như C hoặc Pascal, logic như Prolog, stack như Forth, động như Ruby, hàm như Clojure hoặc Haskell. Ông cũng khuyên tìm hiểu nhiều framework, phương pháp thiết kế và quy trình phát triển. Không cần thành chuyên gia ở tất cả, nhưng ông muốn ta tiếp xúc sâu hơn mức lướt qua. Cách học gồm đọc sách/bài viết, xem video, đi hội nghị, nhóm người dùng và khóa học. Đây là khuyến nghị đầy tham vọng của tác giả, không phải điều kiện tuyển dụng hay lịch học bắt buộc cho mọi người.

Ta không cần học mọi thứ cùng lúc hoặc trở thành chuyên gia ở tất cả lĩnh vực. Hãy chọn một câu hỏi đến từ công việc thật: “Có writer nào chưa được đưa vào migration không?”, “Vì sao test integration chậm?”, “Go truyền <code>context.Context</code> dọc chuỗi lời gọi thế nào?”. Đọc tài liệu, thử trên một ví dụ nhỏ, ghi lại điều kiện và giới hạn, rồi xem kết quả có thay đổi cách quyết định không.

Tác giả nhấn mạnh đây là sự nghiệp của mỗi người, không phải trách nhiệm duy nhất của công ty. Nếu nơi làm việc mua sách, tài trợ hội nghị hay khóa học, hãy tận dụng; nếu không, ông khuyên tự đầu tư. Ông còn đề xuất dành thêm 10–20 giờ mỗi tuần ngoài 35–40 giờ làm cho công ty để chăm lo sự nghiệp, rồi gọi tổng thời gian là 50–60 giờ mỗi tuần. Cộng hai khoảng theo đúng các đầu mút sẽ ra 45–60 giờ; vì vậy nên hiểu đây là khuyến nghị gần đúng của tác giả chứ không phải phép tính hay chuẩn thời gian chính xác. Đó là quan điểm mạnh của tác giả, không phải thước đo đạo đức hay lịch làm việc phù hợp với mọi người. Điều có thể áp dụng rộng hơn là chủ động chọn mục tiêu và nhịp học bền vững; tổ chức cũng có thể góp phần bằng thời gian học, review, pairing và tài liệu dùng lại.

## 30. Tự kiểm tra: diễn đạt khoảng bất định để ra quyết định

Một migration có ba task đã biết, nhưng chưa xác định được một job nào còn ghi vào bảng. Team cần chọn giữa deploy cuối tuần này hoặc dành thêm thời gian tìm hiểu.

**Lời giải:** Không nên cộng task đã biết rồi báo một ngày duy nhất. Ghi estimate nhánh cơ sở theo B/N/W, nêu rõ nó giả định không có writer khác; tách job chưa biết thành rủi ro; giao một bước kiểm kê có thời hạn và chủ sở hữu. Nếu tìm thấy writer, cập nhật luồng migration và estimate trước khi áp constraint. Người ra quyết định khi ấy thấy được cả chi phí tìm hiểu, khoảng công việc đã biết và hậu quả nếu bỏ qua dependency. Khoảng estimate trở nên hữu ích vì nó gắn với giả định và bước làm giảm bất định, chứ không vì nó có nhiều chữ số.

## Nguồn

- *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, Chương 14, “Retrospective”, PDF pp.225–248. Các ví dụ Go, JavaScript và Python được dùng để giải thích ba góc nhìn và cách quan sát; tên công cụ được giữ đúng phạm vi, không coi là bộ đo chung.
- *Clean Code, Second Edition*, Chương 32 “Relentless Improvement”, pp.571–573; Chương 33 “Maintain High Productivity”, pp.574–579; Chương 35 “Estimate Honestly and Fairly”, pp.582–589; Chương 37 “Never Stop Learning”, pp.591–592. Hai chú thích của Chương 35 lần lượt dẫn sang *Clean Agile* và giải thích phép ví von “polymorphic object”; PERT cùng các khuyến nghị cá nhân được ghi là mô hình/quan điểm của tác giả, không phải cam kết thống kê hay quy tắc phổ quát.
- [NASA PP&C Glossary](https://www.nasa.gov/ocfo/ppc-corner/ppc-glossary/) — phân biệt độ bất định, rủi ro rời rạc và phân tích lịch xác suất.
- [GAO Cost Estimating and Assessment Guide](https://www.gao.gov/products/gao-20-195g) — ghi giả định, dùng dữ liệu rủi ro và cập nhật estimate khi có dữ kiện mới.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) và [Google Go Style Guide](https://google.github.io/styleguide/go/) — dùng như hướng dẫn về code dễ đọc; Google mô tả đây là quy ước trong bối cảnh của họ, không phải quy tắc ngôn ngữ.

## Đọc tiếp

- [CI, chu kỳ thay đổi và an toàn phát hành](/vi/notes/go/continuous-delivery-ci-and-change-safety/) — theo dõi một thay đổi từ tích hợp tới production.
- [Kiểm thử database và ranh giới bên ngoài](/vi/notes/go/testing-database-and-external-boundaries/) — chọn lúc nào cần fake và lúc nào cần database thật.
- [Review kỹ thuật và cộng tác có mục tiêu](/vi/notes/go/engineering-review-collaboration-and-feedback/) — dùng phản hồi để cải thiện thiết kế mà không biến style thành luật.


---
title: "Nghề phần mềm, trách nhiệm xã hội và lời tuyên thệ"
category: "Go"
tags: ["golang", "software-craftsmanship", "professional-responsibility", "software-safety", "ethics"]
description: "Từ lịch sử và sức ảnh hưởng của phần mềm đến mười cam kết nghề nghiệp; học cách kiểm chứng rủi ro, lên tiếng và quyết định phát hành có trách nhiệm."
updated: 2026-11-04
translationKey: "go/software-craftsmanship-and-social-responsibility"
---

Một nhóm chuẩn bị phát hành phiên bản mới của dịch vụ trả lương viết bằng Go. Trong thử nghiệm, nhóm phát hiện một lỗi đã biết: nếu ngân hàng nhận lệnh chuyển tiền nhưng phản hồi bị mất, worker có thể gửi lại lệnh và trả lương hai lần. Lịch phát hành đã được hứa với khách hàng. Đây không còn chỉ là câu hỏi “code có chạy không?”. Nhóm phải tìm hiểu ai có thể bị ảnh hưởng, điều gì đã được chứng minh, có thể ngăn hoặc phát hiện thiệt hại ra sao, và ai có quyền chấp nhận phần rủi ro còn lại.

Phần phân tích chính của bài lấy từ Part IV, “Craftsmanship”, trong *Clean Code, Second Edition*—một trích đoạn đã rút gọn và biên tập từ *Clean Craftsmanship*. Để giải thích cam kết tiếp tục học, bài cũng dùng lời khuyên học nghề ở lời tựa và phần mở đầu được tái bản từ ấn bản đầu (PDF pp.14, 18–19). Đây không phải một chương hướng dẫn Go. Tác giả nối câu chuyện lịch sử về nghề lập trình với ảnh hưởng ngày càng lớn của phần mềm, rồi đề xuất một lời tuyên thệ gồm mười cam kết. Ta sẽ giữ nguyên sức nặng của lập luận, đồng thời kiểm tra lại các sự cố mà tác giả viện dẫn và chuyển lời hứa thành những thói quen kỹ thuật có thể quan sát được.

Phần mở đầu được giữ lại từ ấn bản đầu còn vẽ hai cánh cửa: bên code “tốt” có ít dấu hiệu người đọc phải dừng lại, còn bên code “tệ” đầy những chỗ khiến họ bối rối khi review. Chú thích đùa gọi “WTF/phút” là thước đo chất lượng code. Hãy hiểu đây là hình ảnh châm biếm về công sức đọc, không phải metric để xếp hạng lập trình viên hay nhóm. Với dịch vụ trả lương ở ví dụ này, cảm giác code dễ đọc chưa chứng minh worker không gửi trùng; ta vẫn phải lần được trạng thái transfer và ranh giới retry.

## 1. Trách nhiệm bắt đầu từ người sẽ chịu hậu quả

Quay lại dịch vụ trả lương. Một yêu cầu tới ngân hàng có thể đã thành công ngay cả khi chương trình của ta nhận timeout. Timeout chỉ nói rằng ta chưa nhận được phản hồi đúng hạn; nó không chứng minh ngân hàng chưa chuyển tiền. Nếu worker đánh dấu khoản lương là “thất bại” rồi tạo một lệnh mới, cùng một người có thể nhận hai lần. Nếu worker đánh dấu “thành công” chỉ vì đã gửi request, người đó có thể không nhận được đồng nào.

Vì vậy, trước khi nói về phẩm chất của lập trình viên, hãy mô tả hành vi và hậu quả thật cụ thể:

- **Ai chịu ảnh hưởng?** Nhân viên nhận lương, bộ phận kế toán, ngân hàng, nhóm vận hành và khách hàng của dịch vụ.
- **Điều gì đã biết?** Có thể tái hiện trường hợp ngân hàng chấp nhận lệnh nhưng response bị mất; worker không truyền một khóa idempotency ổn định.
- **Điều gì còn chưa biết?** Có khoản nào đã bị gửi trùng ở production chưa, nhà cung cấp giữ khóa idempotency bao lâu, và hệ thống đối soát phát hiện sai lệch trong bao lâu?
- **Có thể giảm thiệt hại thế nào?** Tạm dừng retry không an toàn, đối soát trạng thái chưa rõ, dùng khóa ổn định cho từng khoản trả lương, giới hạn canary và có người chịu trách nhiệm theo dõi.

Trách nhiệm nghề nghiệp không phải là cảm giác tội lỗi chung chung. Nó bắt đầu bằng việc biến một nguy cơ mơ hồ thành các trạng thái, người liên quan, bằng chứng và phương án xử lý có thể kiểm tra.

## 2. Turing và câu chuyện về nguồn gốc nghề lập trình

Tác giả mở đầu bằng cách kể rằng nghề phần mềm bắt đầu vào mùa hè năm 1935, khi Alan Turing bắt tay vào bài viết về Entscheidungsproblem. Đây là cách dựng một câu chuyện về nguồn gốc, không phải một mốc khởi đầu được mọi nhà sử học hay mọi ngành công nhận. Thư mục của *Proceedings of the London Mathematical Society* ghi bài “On Computable Numbers” được nhận ngày 28 tháng 5 năm 1936, trình bày vào tháng 11 năm 1936 và xuất bản trong tập 1936–1937. Thiết kế Automatic Computing Engine (ACE) của Turing là một công trình khác, ở giai đoạn sau.

Đoạn trích kể tiếp rằng năm 1945 Turing viết chương trình cho ACE bằng ngôn ngữ máy; tác giả mô tả cách biểu diễn là nhị phân với các số cơ số 32. Khi gần như chưa có ai từng viết kiểu chương trình ấy, Turing phải tự xây những ý niệm như chương trình con, ngăn xếp và số dấu phẩy động để giải bài toán. Chi tiết này cho thấy nghề lập trình ban đầu không phải chỉ là viết lệnh cho một cỗ máy đã hoàn thiện: người viết còn phải phát minh cách tổ chức và biểu diễn phép tính.

Điểm tác giả muốn giữ lại từ Turing không phải một ngày kỷ niệm. Trong báo cáo về máy tính ACE, Turing nhìn thấy hai nhu cầu: cần nhiều người có năng lực để làm công việc tính toán mới, và cần duy trì kỷ luật để nhóm không mất dấu việc mình đang làm. Ý thứ hai đặc biệt hữu ích cho nhóm phần mềm: khi chương trình ngày càng phức tạp và nhiều người cùng sửa, năng lực cá nhân không thay thế được quy ước, kiểm tra và dấu vết giải thích.

Ở đây, **kỷ luật** không có nghĩa tuân thủ máy móc một bộ quy tắc bất kể hoàn cảnh. Nó là khả năng làm cho quyết định có thể kiểm tra: nêu giả định, giữ hợp đồng rõ ràng, chạy kiểm chứng phù hợp, ghi nhận điều chưa biết, và sửa sai khi bằng chứng mới xuất hiện. Một engineer có thể rất giỏi nhưng nếu không thể giải thích hệ thống đã làm gì sau sự cố, cả nhóm vẫn dễ lặp lại lỗi.

## 3. “Perpetual inexperience” là giả thuyết, không phải thống kê

Để giải thích vì sao nghề liên tục cần thêm người, tác giả phác một dòng thời gian từ máy móc và ngôn ngữ lập trình đến quy mô lực lượng lao động. Đây là các ước lượng bậc độ lớn do ông dựng, không phải thống kê chính thức:

| Mốc trong câu chuyện | Quy mô tác giả ước lượng | Điều đang đổi |
|---|---:|---|
| Khoảng 1945 | Máy tính và lập trình viên đều ở bậc O(1) | Một nhóm rất nhỏ tự làm cả chương trình lẫn nhiều phần hạ tầng còn thiếu. |
| Khoảng 1960 | O(100) máy tính và O(1.000) lập trình viên | Máy tính vẫn lớn, đắt và chủ yếu dành cho quân đội, chính phủ, tập đoàn; ngôn ngữ cấp cao và compiler bắt đầu mở rộng cách lập trình. |
| Khoảng 1965 | O(10.000) máy tính; nếu mỗi máy cần khoảng mười người thì O(100.000) lập trình viên | Máy transistor và thị trường minicomputer làm máy tính dễ tiếp cận với thêm nhiều doanh nghiệp. |
| Khoảng 1975 | O(1.000.000) máy tính và lập trình viên | Nhu cầu vượt xa số người có nền toán, khoa học hay kỹ thuật; công ty tuyển người từ nhiều nghề khác. |

Các mốc công nghệ giải thích phần nào cho sự mở rộng đó. Ban đầu chưa có hệ điều hành, framework hay thư viện hàm như ta quen dùng; một máy có thể cần hơn chục lập trình viên chỉ để vận hành. Tác giả kể sự cải thiện của bóng chân không cho phép chế tạo máy lớn hơn; Grace Hopper thúc đẩy ngôn ngữ cấp cao và compiler, rồi các ngôn ngữ như COBOL, FORTRAN, ALGOL và LISP xuất hiện. Transistor làm máy nhỏ và rẻ hơn; mạch tích hợp mở đường cho minicomputer. Cùng lúc, SIMULA 67, lập trình cấu trúc, C và Unix làm thay đổi cách tổ chức chương trình. Mỗi lớp công cụ giúp giải quyết việc mới, nhưng cũng khiến thêm tổ chức và người có thể dùng máy tính.

Vài con số cụ thể cho thấy quy mô thay đổi theo cách tác giả kể: đến năm 1960, IBM đã bán 140 máy dòng 700; tới năm 1965, hãng sản xuất hơn 10.000 máy IBM 1401 dùng transistor và cho thuê với giá khoảng 2.500 USD mỗi tháng, đưa máy tính tới thêm nhiều doanh nghiệp cỡ vừa. Năm 1966, IBM sản xuất 1.000 System/360 mỗi tháng; model 30 có thể địa chỉ 64 KB bộ nhớ và chạy 35.000 lệnh mỗi giây. Trong giai đoạn cuối thập niên 1960 và đầu thập niên 1970, DEC bán 50.000 PDP-8 cùng hàng trăm nghìn PDP-11; giữa thập niên 1970 đã có hàng chục công ty bán minicomputer. Đây là những mốc tác giả dùng để minh họa sự mở rộng của thị trường, không phải một cuộc kiểm kê thống nhất toàn ngành.

Tác giả còn phản bác dự đoán rằng công nghệ mới sẽ làm giảm nhu cầu lập trình viên. Ông liệt kê FORTRAN, C, Unix, lập trình hướng đối tượng, C++, Java, C#, Ruby, lập trình hàm và cả AI như những công nghệ từng được kỳ vọng làm chậm tốc độ tăng; theo ông, mỗi lớp công cụ lại giúp thêm người và tổ chức tham gia, nên nhu cầu không giảm. Đây là luận điểm khái quát của tác giả, không phải nghiên cứu so sánh quan hệ nhân quả; riêng dự đoán về AI không được đoạn trích kiểm chứng bằng dữ liệu.

Trong cách kể của tác giả, những lập trình viên đầu tiên thường là nhà khoa học, nhà toán học hoặc kỹ sư đã có kinh nghiệm nghề nghiệp. Khi nhu cầu tăng nhanh hơn số sinh viên chuyên ngành, công ty tuyển cả kế toán, thư ký và người lập kế hoạch có năng lực kỹ thuật. Tác giả cũng kể từ trải nghiệm ở Mỹ rằng thế hệ lập trình viên trẻ, phần lớn là nam, tăng mạnh trong những năm sau; tỷ lệ phụ nữ ông gặp giảm giữa hai công việc. Đây là hồi ức cá nhân về môi trường ông đã làm việc, không thể dùng làm số liệu mô tả mọi quốc gia hay toàn ngành.

Ông đưa ra hai quan sát cụ thể để giải thích nhận xét đó: ở công việc lập trình đầu tiên năm 1969, nhóm có vài chục người và khoảng một phần ba đến một nửa là phụ nữ; mười năm sau, một công ty khác có khoảng 50 lập trình viên nhưng chỉ khoảng ba người là phụ nữ. Ông cho rằng phụ nữ chưa rời ngành với số lượng lớn cho tới giữa thập niên 1980. Đây là ký ức cá nhân của ông tại một số nơi làm việc ở Mỹ, không đủ để kết luận về nguyên nhân hay xu hướng của toàn ngành. Ông cũng kể mức lương khởi điểm của mình năm 1969 là 7.200 USD một năm để minh họa nhận định rằng lập trình viên khi ấy tương đối rẻ; con số này không phải so sánh tiền lương đã điều chỉnh theo lạm phát.

Từ 1945 đến 1975, ông ước lượng số lập trình viên tăng ít nhất một triệu lần. Với giả định có khoảng một trăm triệu người lập trình năm 2025, phép tính từ 1 lên 100 triệu trong 80 năm tương đương khoảng 27 lần nhân đôi, tức gần ba năm mỗi lần. Nhưng tác giả cho rằng tốc độ tăng đã chậm lại và chọn phỏng đoán khoảng năm năm mỗi lần nhân đôi. Từ mô hình tăng trưởng đó, ông suy ra rằng nếu tốc độ cứ tiếp diễn thì xấp xỉ một nửa lực lượng sẽ có dưới năm năm kinh nghiệm. Ông gọi tình trạng này là “perpetual inexperience” — sự thiếu kinh nghiệm kéo dài trong toàn ngành.

Hãy đọc đúng phạm vi của lập luận: tác giả nói rõ đây là phỏng đoán của ông, đặc biệt khi tính cả những người viết VBA. Nó không phải điều tra dân số nghề nghiệp toàn cầu, cũng không chứng minh rằng từng nhóm hay từng công ty luôn thiếu người có kinh nghiệm. Kết luận “một nửa có ít hơn năm năm” chỉ theo sau nếu giả định tốc độ tăng trưởng đều và định nghĩa “lập trình viên” nhất quán. Hai điều kiện đó không được xác lập như dữ liệu đo lường trong đoạn trích. Tác giả còn ước tính cứ một người có 30 năm kinh nghiệm thì có khoảng 63 người cần học từ họ, trong đó khoảng 32 người mới vào nghề; đây tiếp tục là hệ quả của mô hình tăng trưởng ông chọn, không phải tỷ lệ mentor được đo ở các công ty.

Tuy vậy, câu hỏi thực tế vẫn đáng giữ: nếu ngành liên tục đón thêm người và công nghệ đổi nhanh, làm sao kinh nghiệm trở thành tài sản của cả nhóm thay vì nằm trong trí nhớ vài cá nhân? Câu trả lời không thể chỉ là “hãy thuê mentor”. Code review, tài liệu vận hành, ví dụ kiểm thử, lịch sử quyết định, onboarding và cặp làm việc giúp kiến thức truyền đi theo cách có thể lặp lại. Chúng không thay thế kinh nghiệm; chúng giúp người mới tiếp cận kinh nghiệm mà không phải chờ một người duy nhất rảnh.

## 4. Hình ảnh xã hội thay đổi cùng với sức ảnh hưởng

Trong đoạn trích, tác giả dùng phim ảnh, quảng cáo, ký ức nghề nghiệp và một lần gặp người hâm mộ ở Mojang để kể hình ảnh lập trình viên thay đổi. Đầu thập niên 1970, trong các phim và quảng cáo mà ông nhớ, máy tính thường nổi bật còn người lập trình ít được biết đến; hình tượng “nerd” bắt đầu phổ biến. *WarGames* (1983) đưa một thiếu niên am hiểu máy tính thành người ngăn thảm họa; *Short Circuit* (1986) cho thấy người tạo ra robot góp phần dạy nó khôn ngoan; *Jurassic Park* (1993) đặt lập trình viên vào vai phản diện; còn *The Matrix* (1999) biến khả năng đọc và hiểu code thành sức mạnh cứu thế. Tác giả tóm sự đổi vai ấy thành hành trình từ kẻ phản diện tới người hùng. Đây là hồi ức và cách diễn giải văn hóa của ông, không phải khảo sát đại diện về cách toàn xã hội nhìn nghề lập trình.

Ông kể thêm rằng năm 2014, một cậu bé ở văn phòng Mojang nhận ra Jens Bergensten, xin chữ ký và hỏi chuyện lập trình. Với tác giả, lập trình viên ngoài đời đã trở thành hình mẫu mà trẻ em ngưỡng mộ. Năm sau, trong lời khai trước Quốc hội Hoa Kỳ về gian lận kiểm tra khí thải Volkswagen, CEO Volkswagen Bắc Mỹ Michael Horn quy việc cài phần mềm gian lận cho “một vài kỹ sư phần mềm”. Tác giả xem cách nói đó là nỗ lực đẩy trách nhiệm của tổ chức sang vài cá nhân; đồng thời ông thừa nhận chính lập trình viên đã viết đoạn code gian dối. Ví dụ này là lập luận của tác giả về trách nhiệm hai phía, không tự nó chứng minh động cơ của từng người hay thay thế hồ sơ điều tra vụ Volkswagen.

Nhưng các giai thoại làm nổi bật một chuyển biến có ý nghĩa: người viết phần mềm không còn vô hình sau cỗ máy. Người dùng có thể phụ thuộc vào một hệ thống mà không biết ai thiết kế chính sách retry, quyền truy cập, phát hiện gian lận hay quy trình phục hồi. Khi một quyết định kỹ thuật tạo ra hậu quả, tổ chức có thể cố quy hết lỗi cho “một lập trình viên”. Ngược lại, người viết code cũng không thể mặc định rằng mọi hậu quả chỉ thuộc về quản lý.

Ta cần giữ đồng thời hai điều: người trực tiếp viết hoặc duyệt một thay đổi có trách nhiệm với lựa chọn của mình; và tổ chức chịu trách nhiệm về quyền hạn, yêu cầu, lịch trình, review, cảnh báo và cơ chế an toàn mà họ tạo ra. Chỉ ra lỗi cụ thể giúp tìm cách sửa. Dùng một cá nhân làm vật tế thần thường che mất những điều kiện khiến lỗi lọt qua và tái diễn.

## 5. Phần mềm đã len vào những việc rất bình thường

Tác giả nói lập trình viên “rule the world” vì phần mềm điều phối những việc bình thường như lời nhắc, lịch, tin nhắn, ảnh và cuộc gọi, lẫn những hệ thống khó nhìn thấy hơn: động cơ, phanh và tay lái của xe; thiết bị nấu ăn, giặt giũ và sưởi ấm; sổ ngân hàng, thanh toán hóa đơn, giao hàng, điện, nước và khí đốt. Ông mở đầu lập luận bằng nhận định số máy tính trên thế giới đã nhiều hơn số người, rồi cho rằng ở xã hội phương Tây, nhiều người tương tác với phần mềm vào từng phút họ thức, đôi khi cả khi ngủ. Đoạn trích không nêu cách đếm để kiểm chứng số máy tính, nên hãy coi đây là tiền đề tu từ của tác giả chứ không phải một thống kê có thể tái lập từ trang này. Câu “không điều gì xảy ra nếu thiếu phần mềm” và kết luận lập trình viên cai quản thế giới cũng được cố ý phóng đại. Lập trình viên không tự đặt luật xã hội hay kiểm soát mọi hệ thống; họ triển khai các quyết định của con người trong những hệ thống do nhiều nhóm, doanh nghiệp và cơ quan cùng tạo ra.

Điều nên giữ lại là **mức độ phụ thuộc**. Một lỗi backend có thể làm sai số dư; một lỗi ở phần mềm nhúng có thể tác động tới máy móc; một lỗi triển khai có thể khiến dịch vụ công không phục vụ được người dân. Hệ thống càng nằm gần hạ tầng thiết yếu, sức khỏe, tài chính hoặc quyền truy cập cơ bản, ta càng cần biết hành vi sai có thể lan tới đâu và cách cắt đường lan đó.

“Hại” cũng rộng hơn thương tích hoặc crash. Rò rỉ dữ liệu, khóa nhầm tài khoản, giữ tiền lâu hơn dự kiến, bỏ sót một hồ sơ, tạo quyết định không thể khiếu nại, hoặc khiến nhân viên vận hành không biết trạng thái thật đều có thể gây tổn hại. ACM Code of Ethics mô tả việc tránh hại như một trách nhiệm với những người bị ảnh hưởng, yêu cầu giảm thiểu và khắc phục khi hành động gây hại ngoài ý muốn. Bộ quy tắc ấy là chuẩn mực nghề nghiệp của ACM, không phải luật áp dụng cho mọi người hay giấy chứng nhận rằng một hệ thống an toàn.

Ở Chương 1, Martin cảnh báo rằng nếu người làm phần mềm không tự chịu trách nhiệm với chất lượng và hậu quả, xã hội có thể đáp lại bằng các luật lệ và giới hạn ngày càng chặt. Ông hoài nghi rằng chỉ viết thêm quy định sẽ giải quyết được vấn đề, rồi đặt trọng tâm vào trách nhiệm nghề nghiệp. Đây là dự báo và lập luận của tác giả, không phải kết luận đã được chứng minh về hiệu quả của luật trong mọi ngành. Với nhóm backend, điều có thể hành động ngay là làm rõ rủi ro, bằng chứng, phương án giảm thiểu và người có thẩm quyền quyết định; các nghĩa vụ pháp lý cụ thể vẫn phải được xác định theo hệ thống và nơi triển khai.

## 6. Đọc các thảm họa bằng cơ chế và bằng chứng

Các ví dụ của tác giả tạo cảm giác cấp bách, nhưng chúng không cùng một loại lỗi. Có vụ liên quan đến cảm biến và điều khiển; có vụ do giao diện giữa hai nhóm dùng đơn vị khác nhau; có vụ do kiểm thử không đại diện cho môi trường thật; có vụ cho thấy triển khai thiếu kiểm soát. Câu kết luận tập thể rằng các thảm họa “do lập trình viên gây ra” là lời cảnh báo đạo đức của tác giả, không phải cách phân loại nguyên nhân chung của các cuộc điều tra. Tóm mọi chuyện thành “lập trình viên gây ra” sẽ làm mất chính bài học kỹ thuật.

### 737 MAX: không chỉ là phần cứng làm lộ điểm yếu phần mềm

Hai tai nạn Lion Air Flight 610 và Ethiopian Airlines Flight 302 làm 346 người trên máy bay thiệt mạng. Báo cáo điều tra của Ủy ban Hạ viện Hoa Kỳ nêu một chuỗi nguyên nhân gồm lỗi thiết kế kỹ thuật, giả định không phù hợp về phản ứng của phi công, và thất bại trong quản lý của Boeing lẫn FAA. MCAS có thể nhận tín hiệu góc tấn cao từ một cảm biến; đầu vào sai có thể dẫn tới lệnh trim mũi máy bay xuống lặp lại. Phi công phải xử lý nhiều cảnh báo và một tình huống mà họ không được thông tin đầy đủ.

Vì vậy, câu trong sách gọi đây là “điểm yếu phần mềm bị lộ bởi lỗi phần cứng” quá ngắn để làm lời giải thích đầy đủ. Cảm biến sai là một phần của đường đi, nhưng sự cố còn phụ thuộc vào lựa chọn thiết kế, phân tích nguy cơ, thông tin cho phi công, chứng nhận và cách tổ chức quản lý thay đổi. Một lỗi ở sensor chỉ thành thảm họa khi nhiều lớp phòng vệ khác không ngăn được nó.

### Schiaparelli: một phép đo bão hòa biến thành tư thế sai

Trong quá trình hạ cánh xuống Sao Hỏa năm 2016, IMU của Schiaparelli gặp tốc độ quay vượt dải đo trong thời gian ngắn. Phần mềm dẫn đường, điều khiển và định hướng tích phân tốc độ ở ngưỡng bão hòa trong khi cờ saturation còn bật. Theo báo cáo của ESA, sai số tư thế ước lượng lên tới khoảng 165 độ. Kết hợp với dữ liệu radar sau đó, máy tính tính độ cao sai và chuyển sang các trạng thái tiếp đất quá sớm; dù còn ở trên cao, dù và vỏ sau bị tách, động cơ đẩy chỉ hoạt động khoảng 3 giây thay vì 30 giây, rồi thiết bị rơi tự do từ khoảng 3,7 km.

Đây không đơn giản là máy tính “tưởng mình đã chạm đất”. Chuỗi lỗi gồm một tín hiệu vượt giới hạn, cách phần mềm diễn giải khoảng thời gian bão hòa, kết hợp cảm biến, rồi chuyển chế độ theo một ước lượng sai. Bài học là phải kiểm tra ranh giới chế độ, trạng thái lỗi và chuỗi chuyển trạng thái; không chỉ kiểm tra từng module khi đầu vào còn bình thường.

### Mars Climate Orbiter: hai nhóm hiểu khác nhau về cùng một con số

NASA điều tra vụ mất Mars Climate Orbiter năm 1999 và xác định một chương trình mặt đất xuất dữ liệu lực đẩy bằng pound-seconds, trong khi đặc tả giao diện yêu cầu Newton-seconds. Phần mềm điều hướng dùng dữ liệu đó như thể đơn vị đã đúng nên ước lượng tác động lên quỹ đạo thấp hơn hệ số 4,45. Tàu đi vào vùng khí quyển Sao Hỏa sai quỹ đạo và bị mất.

Đây là lỗi hợp đồng giữa các thành phần và nhóm, không phải con số “English units” tự bay vào tàu. Kiểu dữ liệu `float64` có thể lưu giá trị rất chính xác mà vẫn sai nghĩa. Đơn vị, thời điểm, khoảng hợp lệ và ý nghĩa trường phải được ghi trong schema/hợp đồng, kiểm tra ở ranh giới và thử bằng dữ liệu đầu cuối.

### Ariane 5: kiểm tra riêng từng bộ phận chưa đủ

Chuyến bay đầu tiên của Ariane 5 mất hướng dẫn sau khoảng 37 giây kể từ lúc bắt đầu chuỗi khởi động động cơ chính — khoảng 30 giây sau khi rời bệ. Báo cáo của hội đồng điều tra ESA/CNES quy nguyên nhân cho lỗi đặc tả và thiết kế trong phần mềm của hệ thống tham chiếu quán tính, cùng việc phân tích và kiểm thử chưa đủ đại diện cho hệ thống điều khiển bay thực tế. Một chức năng căn chỉnh vốn cần trước khi bay vẫn chạy sau khi cất cánh; giá trị ngoài dải dẫn tới lỗi chuyển kiểu số và bộ xử lý dừng, trong khi hệ thống dự phòng chạy cùng phần mềm cũng không giúp khôi phục.

Ví dụ này thường bị rút gọn thành “64-bit float tràn khi đổi sang 16-bit int”. Kiểu số là cơ chế gần nhất, nhưng vẫn cần hỏi: tại sao chức năng không còn cần thiết lại chạy khi bay? Vì sao giả định về quỹ đạo được mang từ bối cảnh cũ? Vì sao hai máy giống nhau được coi như dự phòng độc lập? Và bài kiểm thử nào lẽ ra phải đưa dữ liệu của Ariane 5 qua cả hệ thống? Những câu hỏi đó biến một lỗi đơn lẻ thành bài học về giả định, tái sử dụng và kiểm thử hệ thống.

### Therac-25: race condition là một phần của chuỗi an toàn

Nghiên cứu của Nancy Leveson và Clark Turner ghi nhận sáu lần quá liều bức xạ nghiêm trọng từ Therac-25 trong giai đoạn 1985–1987; báo cáo nói một số người tử vong và những người khác bị thương nặng. Việc quy nguyên nhân tử vong cho từng sự cố cần cẩn trọng: một bệnh nhân trong báo cáo qua đời vì ung thư, dù quá liều có thể để lại tổn thương nghiêm trọng; những bệnh nhân khác tử vong sau khi nhận liều quá mức. Race condition trong phần mềm là một trong các cơ chế liên quan, không phải một bug duy nhất giải thích cả sáu sự cố. Bài nghiên cứu phân tích thêm thiết kế phần mềm, giao diện và thông báo lỗi, thiếu bảo vệ phần cứng độc lập, đánh giá rủi ro quá lạc quan, và cách nhà sản xuất phản hồi khi cơ sở y tế báo sự cố.

Do đó, không nên giữ câu “một race condition làm chết ba người và bị thương ba người” như lời giải thích đầy đủ. Cần phân biệt số lần sự cố, cơ chế cụ thể của từng sự cố và các yếu tố hệ thống. Trong sản phẩm có thể gây thương tích, software interlock không nên là lớp bảo vệ duy nhất nếu có thể dùng thêm cơ chế độc lập để ngăn trạng thái nguy hiểm.

## 7. Một số thảm họa bắt đầu ở giao diện và quy trình

### Knight Capital: code cũ, triển khai không đồng nhất và thiếu chốt chặn

Ngày 1 tháng 8 năm 2012, hệ thống định tuyến lệnh của Knight Capital phát ra hàng triệu lệnh sai trong khoảng 45 phút, khiến công ty lỗ hơn 460 triệu USD. SEC ghi nhận phần mềm cũ Power Peg vẫn còn trên các máy chủ; một cờ được dùng lại cho code mới; một trong tám máy chủ không được cập nhật code mới; thiếu bước kiểm tra thứ hai; và thiếu giới hạn tự động đủ mạnh để ngăn lệnh sai tiếp tục đi vào thị trường.

Vì vậy, “dùng lại một cờ kích hoạt dead code” là mô tả một mắt xích, chưa phải toàn bộ nguyên nhân. Quy trình triển khai không đồng nhất, hệ thống kiểm soát đầu ra, ngưỡng rủi ro và phản ứng sự cố đều quan trọng. Một bản build đúng trên bảy máy chủ không làm bản thứ tám tự đúng; cảnh báo không được đọc cũng không phải cảnh báo vận hành hiệu quả.

### Healthcare.gov: thất bại phát hành không đồng nghĩa một bug duy nhất

GAO ghi nhận khi Healthcare.gov và các hệ thống hỗ trợ ra mắt, người dùng gặp vấn đề hiệu năng trên diện rộng. CMS không lập đủ năng lực xử lý, lỗi code đã biết không được sửa đầy đủ trước khi phát hành, một số chức năng còn thiếu, và khâu giám sát chương trình cần cải thiện. Sau khi tăng năng lực, tăng review chất lượng và hoàn thiện hệ thống, vấn đề hiệu năng giảm đáng kể.

Sách mô tả thất bại phần mềm này như thứ “suýt lật đổ” một đạo luật y tế gây tranh cãi. Đó là cách nói tu từ của tác giả; báo cáo GAO nêu các vấn đề kỹ thuật và quản lý nói trên, chứ không kết luận rằng website suýt làm đạo luật bị hủy. Khi trích một ví dụ lịch sử, hãy nói điều nguồn điều tra chứng minh và giữ riêng phần diễn giải của người kể.

### Toyota: một claim trong sách nhưng không được điều tra chính thức xác nhận

Đoạn trích nói một lỗi stack overflow ở Toyota khiến xe tự tăng tốc và có thể làm 89 người thiệt mạng. Đây là claim cần kiểm chứng, không nên chép thành dữ kiện. Trong điều tra NHTSA–NASA về hiện tượng tăng tốc ngoài ý muốn, NASA không tìm thấy lỗi điện tử có khả năng tạo ra độ mở bướm ga lớn cần thiết cho kiểu tăng tốc nguy hiểm ở tốc độ cao; các nguyên nhân vật lý được NHTSA xác định là bàn đạp bị kẹt và thiết kế cho phép bàn đạp bị thảm sàn giữ lại. Kết luận đó không chứng minh rằng mọi vụ tai nạn Toyota đều đã được giải thích, nhưng không ủng hộ việc khẳng định một stack overflow trong hệ thống điện tử là nguyên nhân đã được chứng minh cho con số tử vong trên.

Bài học nghề ở đây rất trực tiếp: một câu chuyện nghe hợp lý không thay thế báo cáo điều tra. Hãy ghi claim, mức độ chắc chắn, nguồn hỗ trợ và giới hạn của nguồn. Khi bằng chứng không xác nhận, nói rõ điều đó thay vì cố nhét nó vào một bài học có sẵn.

## 8. Những sự cố khác nhau dạy ta nhìn nhiều lớp

Sau khi kể các sự cố, tác giả cảnh báo rằng một lỗi nhỏ trong tương lai có thể gây thiệt hại cho hàng chục nghìn người và xã hội sẽ yêu cầu nghề lập trình giải trình. Đây là dự báo tu từ để nhấn mạnh mức độ rủi ro, không phải xác suất hay mốc thời gian được tính từ dữ liệu. Ông cũng nhắc cảm giác vui sướng khi người mới viết một vòng lặp vô hạn in tên mình một lần—một giai thoại về cảm giác quyền năng khi khám phá lập trình, không phải mô tả về mọi người. Ý cần giữ là nghề cần có cách chỉ ra tiêu chuẩn, bằng chứng và biện pháp phòng ngừa trước khi hậu quả xảy ra. Những câu hỏi dưới đây giúp biến lời cảnh báo thành việc có thể làm:

Các ví dụ trên cho thấy ít nhất sáu loại câu hỏi cần đặt ra khi hệ thống có thể gây hại:

1. **Đầu vào có thể sai hoặc vượt dải không?** Cảm biến, file, dữ liệu người dùng và phản hồi bên ngoài có thể không thỏa giả định.
2. **Hai thành phần có thống nhất hợp đồng không?** Đơn vị, schema, thứ tự, thời hạn và trạng thái lỗi cần được hiểu giống nhau ở cả hai phía.
3. **Các mode có chuyển đúng không?** Tín hiệu bão hòa, timeout và trạng thái chưa rõ phải được xử lý như các trạng thái thực, không bị biến thành thành công/thất bại giả.
4. **Kiểm thử có đại diện hệ thống thật không?** Test từng module không chứng minh được tổ hợp cảm biến, mạng, phần cứng và quy trình ngoài đời.
5. **Triển khai có đồng nhất và có thể dừng không?** Cần xác minh phiên bản trên mọi instance, giới hạn blast radius, theo dõi và kill switch phù hợp.
6. **Ai nhận được tín hiệu và có quyền phản ứng?** Alert, escalation và stop-ship chỉ có ích khi có chủ sở hữu và quyền hành động.

Một lỗi code có thể khởi đầu sự cố. Nhưng độ lớn của thiệt hại thường phụ thuộc vào các lớp khác: thiết kế, review, testing, vận hành, quản lý, tài liệu, đào tạo và quản trị. Trách nhiệm của lập trình viên không mất đi khi nhìn rộng hơn; nó trở nên cụ thể hơn vì ta có thể chỉ ra mắt xích nào cần thay đổi.

## 9. Lời tuyên thệ là đề xuất nghề nghiệp, không phải luật

Tác giả giới thiệu mười cam kết như khởi đầu cho việc định nghĩa đạo đức nghề lập trình. Hãy hiểu đây là lời đề nghị và lý tưởng nghề nghiệp do tác giả đưa ra. Cảnh báo rằng lập trình viên sẽ bị tuyên “có tội” nếu không chuẩn bị chuẩn mực và kỷ luật là dự báo về phản ứng xã hội, không phải kết luận pháp lý. Lời tuyên thệ cũng không phải luật, tiêu chuẩn chứng nhận an toàn hay bộ quy tắc được mọi hiệp hội nghề nghiệp thông qua. Nó không thể thay một quy trình phân tích nguy cơ, cơ chế bảo vệ độc lập, kiểm toán, hay quyết định của người có thẩm quyền.

Một vài câu được viết theo lối tuyệt đối — chẳng hạn “không bao giờ làm giảm năng suất” hoặc “không bao giờ làm code kém đi”. Trong dự án thật, mọi thay đổi đều có trade-off; đôi khi cần chấp nhận hiệu năng thấp hơn để tăng an toàn hoặc khả năng kiểm soát. Đọc chúng như hướng phấn đấu: không chủ ý làm nhóm yếu đi, không che giấu chi phí, và khi buộc phải đánh đổi thì nói rõ điều mất, điều được và biện pháp bù lại.

## 10. Mười cam kết và cách đưa chúng vào công việc Go

### 1. Không tạo ra phần mềm gây hại

Trong Go backend, điều này có thể bắt đầu bằng threat model, phân quyền tối thiểu, che secret khỏi log, giới hạn truy cập và review cách endpoint ảnh hưởng tới người dùng. Nếu phát hiện một thay đổi cố ý lạm dụng dữ liệu hoặc né kiểm soát, đừng lặng lẽ hợp thức hóa nó. Nêu rõ hành vi, tác động, bằng chứng và kênh escalation phù hợp. “Không gây hại” không có nghĩa mọi hệ thống đều không có rủi ro; nó buộc ta nhận diện và giảm rủi ro có thể thấy trước.

### 2. Làm việc tốt nhất trong khả năng và không để lỗi đã biết về hành vi hoặc cấu trúc tích tụ âm thầm

“Tốt nhất” không phải code hoàn hảo. Nó là code mà nhóm hiểu được phạm vi, kiểm chứng được hành vi quan trọng và ghi nhận phần chưa giải quyết. Lỗi đã biết có thể nằm ở hành vi hoặc cấu trúc. Nếu chưa thể sửa ngay, thêm issue có owner, mức ảnh hưởng, đường phát hiện và ngày xem lại. Đừng đổi tên “biết rồi” thành “đã chấp nhận” nếu chưa có người nhận quyết định đó.

### 3. Mỗi lần phát hành phải có bằng chứng kiểm tra lặp lại được

Cam kết gốc yêu cầu mỗi lần phát hành có một minh chứng nhanh, chắc chắn và lặp lại được rằng các phần của code hoạt động như mong đợi. Với Go, pipeline có thể chạy formatter, `go test`, race detector ở nơi phù hợp, static analysis, kiểm tra migration, smoke test và health check. Tập hợp kiểm tra phải khớp với rủi ro của thay đổi. Một lệnh CI xanh không chứng minh mọi hành vi đều đúng; nó chứng minh các kiểm tra cụ thể đã qua trên revision cụ thể. Lưu phiên bản, cấu hình và kết quả để người khác có thể lặp lại việc xác minh.

### 4. Chia thay đổi thành các lần phát hành nhỏ, có thể kiểm soát

Một migration dữ liệu, một thay đổi worker và một thay đổi API có thể đi qua các bước tương thích thay vì phát hành đồng thời; những bước nhỏ, thường xuyên cũng giúp công việc của người khác không bị chặn lâu bởi một lần phát hành lớn. Feature flag, canary và rollout theo nhóm giới hạn giúp ta biết thay đổi nào gây ra vấn đề và thu nhỏ phạm vi ảnh hưởng. “Nhỏ” không có nghĩa phát hành liên tục bất chấp an toàn; mỗi bước vẫn cần lý do, tín hiệu quan sát và phương án dừng.

### 5. Cải thiện code liên tục và không âm thầm làm giảm chất lượng

Sửa lỗi có thể là dịp xóa nhánh chết, đặt tên lại một trạng thái mơ hồ hoặc thêm test cho invariant bị bỏ sót. Nhưng refactor cũng có thể tạo regression; hãy tách thay đổi, kiểm tra hành vi và nêu trade-off. Nếu giảm độ chính xác hoặc bỏ một kiểm tra để đạt mục tiêu hiệu năng, đo tác động và có biện pháp thay thế. “Không bao giờ đi xuống” là hướng nghề nghiệp, không phải lời hứa rằng mọi chỉ số luôn tăng.

### 6. Giữ năng suất bền vững của mình và đồng đội

Năng suất của nhóm không phải số dòng code hoặc giờ online. Một bộ test flaky, build khó chạy, review bị nghẽn hoặc runbook lỗi thời làm mọi người chậm lại. Trong dự án Go, giữ lệnh chạy local nhất quán, fixture dễ hiểu, dependency có lý do và API nội bộ rõ ràng. Khi một workaround làm nhóm nhanh hơn hôm nay nhưng khó bảo trì ngày mai, hãy ghi nhận chi phí thay vì để nó biến mất trong code.

### 7. Để người khác tiếp quản được việc của mình và sẵn sàng tiếp quản việc của họ

Code review, rotation trực, runbook, dashboard, lịch sử quyết định và pairing giảm phụ thuộc vào một người. Với worker trả lương, runbook cần nói cách tìm một khoản ở trạng thái “chưa rõ” mà không gửi lại tiền một cách mù quáng. Chia sẻ kiến thức không phải gửi một trang tài liệu rồi thôi; hãy kiểm tra người khác có thể dùng nó trong tình huống thật hay không.

### 8. Ước lượng trung thực cả quy mô lẫn độ chính xác

Nếu chưa biết thời hạn giữ khóa idempotency của ngân hàng, đừng hứa “xong trong hai ngày” như một mốc chắc chắn. Nêu phần đã hiểu, giả định, câu hỏi còn mở, các khoảng thời gian và điều kiện làm dự báo thay đổi. Khi có bằng chứng mới, cập nhật estimate sớm. Một estimate tốt giúp tổ chức chọn thứ tự công việc; nó không phải cam kết tuyệt đối cho một thế giới chưa được khảo sát.

### 9. Tôn trọng đồng nghiệp qua phẩm chất nghề nghiệp và cách đối xử

Hãy đánh giá lập luận, bằng chứng, cách kiểm chứng và cách một người tiếp nhận phản hồi; không dùng giới tính, tuổi, quốc tịch, khuyết tật hay tính cách làm thước đo năng lực. Có thể bất đồng mạnh về kiến trúc mà vẫn tạo không gian để người khác chỉ ra nguy cơ. Một culture an toàn không phải nơi mọi người luôn đồng ý; đó là nơi tin xấu có thể được nói sớm mà không bị trừng phạt vì đã phát hiện nó.

### 10. Tiếp tục học và sửa lại hiểu biết

Sau sự cố, đọc lại log và timeline, xác định giả định sai, thử tái hiện, xem phản ứng của quy trình và ghi một thay đổi cụ thể. Tài liệu Go, report điều tra, review từ đồng nghiệp và thực hành có chủ đích đều giúp. Đừng biến “học hỏi” thành yêu cầu mỗi cá nhân tự học thêm sau giờ làm nếu nguyên nhân thật là thiếu thời gian, thiếu quyền truy cập hoặc quy trình không cho phép sửa.

Phần hướng dẫn đọc của ấn bản này khuyên ta đừng vội: hãy dùng sách như tài liệu tham khảo khi cần quay lại một ý, đọc theo các ví dụ code thay vì nhảy thẳng tới kết quả, tự thực hành—đặc biệt là TDD—và giữ niềm vui trong lúc học. Phần mở đầu được tái bản từ ấn bản đầu diễn đạt nghề thủ công bằng hai phần: kiến thức và công sức luyện tập. Biết nguyên tắc hay mẫu thiết kế mới là điểm bắt đầu. Năng lực hình thành khi ta tự viết, đọc lại code, thấy chỗ sai, sửa từng bước và học từ cách người khác làm. Với một nhóm Go, điều đó có thể là dành thời gian trong công việc cho walkthrough, pairing, bài tập nhỏ và review có phản hồi cụ thể. Đây là cách rèn kỹ năng, không phải công thức bảo đảm code không có lỗi.

## 11. Áp dụng vào quyết định phát hành

Ta có thể dùng mười cam kết để dẫn dắt cuộc họp phát hành, nhưng không biến chúng thành checklist có thể ký cho xong. Với lỗi gửi lương hai lần, nhóm nên đưa ra một hồ sơ ngắn gồm:

1. **Tái hiện:** request nào, trạng thái nào ở ngân hàng, lỗi mạng xảy ra ở đâu, và dữ liệu nào chứng minh cùng khoản có thể được gửi hai lần?
2. **Phạm vi:** lỗi chỉ xuất hiện ở timeout sau khi provider chấp nhận hay còn ở các lần retry khác? Bao nhiêu khoản và môi trường nào có thể bị ảnh hưởng?
3. **Hậu quả:** có thể thanh toán trùng, trả thiếu, làm lộ thông tin hay gây chậm lương không? Ai sẽ phát hiện và sửa?
4. **Giảm thiểu:** provider có hỗ trợ khóa idempotency không? Hệ thống có thể ghi nhận một transfer intent ổn định, tra cứu trạng thái chưa rõ và đối soát trước khi retry không?
5. **Kiểm chứng:** test lỗi response sau khi provider đã nhận request; test nhiều worker cùng xử lý; kiểm tra trạng thái sau khi process bị dừng ở từng điểm ghi; review độc lập đường đi retry.
6. **Vận hành:** canary có giới hạn số khoản không? Có metric phát hiện duplicate, dashboard, người trực, quy trình tạm dừng và cách xử lý khoản đã gửi sai không?
7. **Quyết định:** ai có quyền chấp nhận phần rủi ro còn lại, bằng chứng nào họ đã xem, và khi nào phải đánh giá lại?

Với thông tin đang có, nhóm không nên phát hành phiên bản biết rằng retry có thể nhân đôi một khoản, nếu chưa có hàng rào nào ngăn hoặc phát hiện kịp thời. Giữ phiên bản đang chạy an toàn hơn, tạm tắt retry đường đi chưa an toàn, kiểm tra xem có giao dịch production nào đã ở trạng thái không rõ, rồi sửa hợp đồng provider và quy trình đối soát. Sau đó mới kiểm tra lại theo các trường hợp timeout, worker chạy đồng thời, process restart và response đến trễ.

Điều này không tạo ra một luật “có defect là không bao giờ phát hành”. Một defect hiển thị sai màu có thể có mức ảnh hưởng khác lỗi chuyển tiền. Ta cần phân loại theo mức độ nghiêm trọng, khả năng xảy ra, số người phơi nhiễm, khả năng phát hiện, khả năng đảo ngược và chất lượng biện pháp giảm thiểu. Nhưng “khách muốn phát hành thứ Sáu” không phải bằng chứng rằng rủi ro đã được kiểm soát.

## 12. Điều kiện thay đổi và kết quả sẽ đổi theo

Giả sử provider xác nhận hỗ trợ khóa idempotency theo từng khoản chuyển, khóa được giữ lâu hơn cửa sổ retry tối đa, và nhóm đã kiểm tra điều đó bằng test tích hợp. Worker lưu cùng một khóa ổn định cho mọi lần thử của một khoản; khi timeout, nó tra cứu trạng thái hoặc gửi lại đúng cùng khóa. Reconciliation job phát hiện khoản ở trạng thái `unknown`; canary giới hạn quy mô và có cảnh báo trước khi mở rộng.

Điều kiện này làm thay đổi quyết định: nhóm có thể đề xuất phát hành theo từng bước nếu test và review độc lập cho thấy một retry không tạo giao dịch thứ hai, dashboard có thể phát hiện sai lệch và người có thẩm quyền chấp thuận rủi ro dư. Ta vẫn theo dõi và có cách tắt nhanh. Nếu provider chỉ giữ khóa vài giờ trong khi worker có thể retry ngày hôm sau, hoặc nhóm chưa biết trạng thái nào đã được commit, bằng chứng chưa đủ để coi vấn đề đã được giải quyết.

Quyết định thay đổi vì cơ chế gây hại đã được chặn và khả năng phục hồi đã tốt hơn, chứ không phải vì lịch phát hành đến gần. Đây là tư duy của một kỹ sư: chỉ ra điều kiện cụ thể làm một kết luận đổi chiều.

## 13. Cá nhân chịu trách nhiệm trong một hệ thống tổ chức

Lập trình viên có trách nhiệm đọc code mình sửa, không che giấu defect đã biết, báo rủi ro bằng ngôn ngữ có bằng chứng và đề xuất cách giảm hại. Người review có trách nhiệm hỏi về giả định và phạm vi kiểm tra. Người quản lý chịu trách nhiệm về deadline, nhân lực, quyền dừng phát hành và cách tổ chức phản ứng khi có tin xấu. Công ty chịu trách nhiệm thiết kế cơ chế an toàn, kiểm soát quyền production, lưu vết và hỗ trợ khắc phục. Một hệ thống an toàn không thể phụ thuộc vào việc một cá nhân “đủ can đảm” trong mọi lần.

Chương 1 cũng yêu cầu lập trình viên nói rõ với người quản lý điều gì trong yêu cầu, chất lượng và lịch phát hành có thể gây rủi ro; nếu đã góp phần lập kế hoạch, ta không thể im lặng rồi đổ mọi trách nhiệm cho deadline. So sánh của tác giả với bác sĩ rửa tay là một lời nhấn mạnh đạo đức, không phải hướng dẫn vận hành. Trong nhóm Go, cách làm cụ thể là trình bày rủi ro, bằng chứng và các lựa chọn có hệ quả khác nhau, rồi ghi lại quyết định của người có thẩm quyền.

Nếu đề xuất bị từ chối, hãy giữ mô tả kỹ thuật, tác động có thể xảy ra, bằng chứng, người được thông báo và lý do quyết định. Dùng kênh escalation, safety officer hoặc quy trình incident phù hợp với tổ chức. Nếu có nguy cơ tức thời, ưu tiên bảo vệ người dùng và làm theo cơ chế dừng khẩn cấp hiện có. Một bài học đạo đức có ích phải đi cùng quyền hạn và cấu trúc cho phép hành động.

## 14. Tự kiểm tra bằng tình huống mới

### Một test suite xanh đã chứng minh đủ để phát hành chưa?

Chưa. Nó chứng minh các kiểm tra đã chạy trên một revision và cấu hình cụ thể đều qua. Ta còn phải hỏi test có bao phủ retry sau timeout, nhiều worker, trạng thái commit chưa rõ và rollback không; môi trường thử có tương tự provider thật không; có giám sát và cách giảm thiệt hại sau phát hành không.

### Có thể phát hành nếu defect đã biết nhưng xác suất xảy ra thấp không?

Có thể trong một số trường hợp, nhưng con số “thấp” cần căn cứ, mức hậu quả cần được cân nhắc, phạm vi ảnh hưởng cần giới hạn, biện pháp giảm thiểu cần kiểm chứng và người có thẩm quyền cần nhận quyết định. Nếu tổ chức không biết khả năng xảy ra hoặc không có cách giới hạn hậu quả, gọi rủi ro là thấp không biến nó thành thấp.

### Nếu một lỗi gây hại, lập trình viên có phải chịu hết trách nhiệm không?

Không. Người viết code có trách nhiệm với lựa chọn và cảnh báo của mình; nhưng báo cáo về 737 MAX, Knight và Healthcare.gov đều cho thấy thiết kế, quản lý, quy trình, giám sát và tổ chức có thể tham gia vào chuỗi sự cố. Tìm trách nhiệm ở nhiều lớp giúp sửa hệ thống thay vì chỉ tìm một người để phạt.

### Phần nào của câu chuyện trong sách nên được xem là ý kiến tác giả?

Mốc “nghề phần mềm bắt đầu” từ Turing, các số lượng lập trình viên toàn cầu, cách chia giai đoạn hình ảnh xã hội và dự báo thảm họa tương lai là khung lập luận, hồi ức hoặc phỏng đoán của tác giả. Có thể dùng chúng để đặt câu hỏi, nhưng phải tách khỏi điều báo cáo điều tra đã xác nhận.

## 15. Điều nên mang theo

Phần trích đoạn muốn người làm phần mềm nghiêm túc với nghề vì ngày càng nhiều người phụ thuộc vào hệ thống do ta tạo ra. Lời tuyên thệ biến cảm giác ấy thành mười hướng hành động: giảm hại, không để defect đã biết bị che, kiểm chứng trước khi phát hành, giữ thay đổi có thể kiểm soát, bảo vệ năng suất nhóm, chia sẻ trách nhiệm và không ngừng học.

Để áp dụng chúng, hãy thay lời buộc tội bằng cơ chế và bằng chứng. Tìm ai bị ảnh hưởng, ghi trạng thái hệ thống và điều còn chưa biết, thử các điều kiện lỗi, tổ chức đường escalation, rồi xác định biện pháp nào khiến rủi ro giảm đủ để quyết định thay đổi. Đó là cách một cam kết nghề nghiệp trở thành công việc kỹ thuật hằng ngày.

## Nguồn đọc thêm và phạm vi

- *Clean Code, Second Edition*, Chương 1, “Why Should We Be Clean?” (PDF trang 28–30), “Attitude” và “The Primal Conundrum” (PDF trang 23–24); Part IV “Craftsmanship” — trích đoạn rút gọn từ *Clean Craftsmanship*, pp.520–529; lời khuyên học nghề ở lời tựa tr.14 và phần mở đầu tái bản từ ấn bản đầu tr.18–19. Các ước lượng số lập trình viên, hồi ức về hình ảnh nghề nghiệp, dự báo về luật lệ và thảm họa được trình bày như lời kể/luận điểm của tác giả, không phải số liệu hay kết luận độc lập.
- Alan Turing, [“On Computable Numbers” — hồ sơ xuất bản của London Mathematical Society](https://londmathsoc.onlinelibrary.wiley.com/doi/abs/10.1112/plms/s2-42.1.230); [bản lưu trữ đề xuất ACE của Turing](https://www.alanturing.net/turing_archive/archive/index/aceindex.html).
- [Báo cáo điều tra của Quốc hội Hoa Kỳ về Boeing 737 MAX](https://www.govinfo.gov/content/pkg/GOVPUB-Y4_T68_2-PURL-gpo144993/pdf/GOVPUB-Y4_T68_2-PURL-gpo144993.pdf) — thiết kế, giả định về phi công, chứng nhận và quản lý; không quy nguyên nhân cho một bug đơn lẻ.
- ESA, [báo cáo điều tra Schiaparelli](https://sci.esa.int/documents/33431/35950/1567260317467-ESA_ExoMars_2016_Schiaparelli_Anomaly_Inquiry.pdf) — bão hòa IMU, sai số tư thế, chuyển mode và các điểm yếu chuẩn bị/kiểm thử.
- NASA, [báo cáo điều tra Mars Climate Orbiter](https://discovery.larc.nasa.gov/discovery/PDF_FILES/mars_climate_orbiter_phaseII.pdf) — hợp đồng đơn vị giữa chương trình mặt đất và điều hướng.
- ESA, [tóm tắt của hội đồng điều tra Ariane 501](https://www.esa.int/Newsroom/Press_Releases/Ariane_501_-_Presentation_of_Inquiry_Board_report); [các bài học và kế hoạch khắc phục của ESA](https://www.esa.int/esapub/bulletin/bullet89/dalma89.htm) — lỗi đặc tả/thiết kế và kiểm thử hệ thống chưa đại diện.
- Nancy G. Leveson và Clark S. Turner, [*An Investigation of the Therac-25 Accidents*, UC Irvine Technical Report 92-108 (1992)](https://escholarship.org/content/qt5dr206s3/qt5dr206s3.pdf), bản báo cáo kỹ thuật được phát triển thành bài trên *IEEE Computer* 26(7), 1993 — sáu lần quá liều và phân tích các yếu tố phần mềm, hệ thống, nhà sản xuất và vận hành.
- SEC, [lệnh xử lý vụ Knight Capital](https://www.sec.gov/Archives/edgar/data/1569391/000119312513401173/d613486dex101.htm) — code cũ, triển khai thiếu đồng nhất, kiểm soát thị trường và phản ứng sự cố.
- U.S. Department of Transportation, [kết quả điều tra NHTSA–NASA về tăng tốc ngoài ý muốn ở Toyota](https://www.transportation.gov/briefing-room/us-department-transportation-releases-results-nhtsa-nasa-study-unintended-acceleration) — giới hạn của claim stack overflow trong đoạn trích.
- GAO, [Healthcare.gov: hệ thống và quy trình phát triển](https://www.gao.gov/products/gao-15-238) — năng lực, lỗi code, chức năng chưa hoàn tất và giám sát.
- ACM, [Code of Ethics and Professional Conduct](https://www.acm.org/binaries/content/assets/about/acm-code-of-ethics-booklet.pdf) — ví dụ về lợi ích xã hội và giảm thiểu tác hại; đây là bộ quy tắc của ACM, không phải luật.

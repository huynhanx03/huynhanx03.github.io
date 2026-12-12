---
title: "Dùng AI hỗ trợ code: đặc tả rõ và kiểm chứng hành vi"
category: "Go"
tags: ["golang", "ai-assisted-coding", "code-review", "testing"]
description: "Học cách biến yêu cầu thành tiêu chí kiểm chứng, phát hiện khi code và test do AI tạo cùng hiểu sai một ý, rồi đánh giá một thay đổi Go có thêm dependency."
updated: 2026-11-27
translationKey: "go/ai-assisted-coding-and-verification"
---

AI có thể viết một đoạn code trông hợp lý chỉ từ vài câu mô tả. Nhưng code sinh ra không tự chứng minh rằng nó hiểu đúng nghiệp vụ, giữ nguyên hành vi cũ hay an toàn để đưa vào hệ thống. Muốn dùng AI có ích, ta cần làm rõ điều mình muốn, tạo cách kiểm tra độc lập với câu trả lời của AI, rồi tự chịu trách nhiệm với thay đổi được giữ lại.

Chương 17 của *Clean Code, Second Edition* đi đến vấn đề đó bằng một ví dụ nhỏ: nhờ mô hình sinh chương trình Markov từ văn bản, sau đó thêm định nghĩa và các tình huống kiểm tra. Ta sẽ lần theo vì sao lời nhắc đầu tiên còn mơ hồ, vì sao bản sửa tiếp theo tạo lỗi khác, và cách rút ra một quy trình phù hợp hơn với dự án Go ngày nay.

Chương 1 của cùng cuốn sách đặt thêm một ranh giới: ngôn ngữ trừu tượng hơn, DSL hay AI có thể đổi cách ta diễn đạt yêu cầu, nhưng hành vi máy thực thi vẫn cần chi tiết đủ chính xác. Theo cách dùng từ của tác giả, một đặc tả hình thức mà máy có thể thực thi cũng là code. Đây là lập luận về nhu cầu chính xác, không phải bằng chứng rằng công cụ hiện nay không thể tự sinh hoặc biến đổi code.

## 1. AI đẩy công việc lên một mức trừu tượng mới

Tác giả mở chương bằng chuỗi ví dụ về các mức trừu tượng: băng giấy đục lỗ và mã máy, compiler Fortran, Algol, Simula-67, rồi C, Unix, Smalltalk, C++, Java, C#, Ruby/Python và Clojure. Ông gọi Simula-67 là ngôn ngữ hướng đối tượng đầu tiên. Đây là cách tác giả kể lịch sử để minh họa một ý: mỗi công cụ mới thay đổi phần việc con người phải làm, từ thao tác gần phần cứng sang mô tả ý định và cấu trúc ở mức cao hơn.

Chương nói những người dùng compiler Fortran trong thập niên 1950 từng được cho thấy năng suất viết mã máy cao hơn khoảng 45 lần. Sau đó tác giả ước lượng C có thể đạt khoảng gấp đôi Fortran; C++ cao hơn C 20%; Java/C# cao hơn C++ 20%; Ruby/Python cao hơn Java 20%; còn Clojure cao hơn Ruby/Python 10%. Các con số này được nêu như ước lượng, nhiều chỗ có lời dè dặt như “có lẽ” hoặc “có thể”. Hãy đọc chúng như minh họa cho lập luận của tác giả, không như phép đo độc lập áp dụng cho mọi đội ngũ hay dự báo rằng AI chắc chắn tạo ra mức tăng năng suất cụ thể. Một công cụ có thể giảm thời gian gõ code nhưng vẫn làm tăng thời gian đọc, sửa, xác minh và bảo trì.

Vì thế, câu hỏi hữu ích không phải là “AI có viết được code không?” mà là “phần nào của công việc được chuyển cho công cụ, và bằng chứng nào cho thấy kết quả còn đáp ứng mục đích ban đầu?”. Trách nhiệm hiểu bài toán và quyết định giữ thay đổi vẫn ở người làm phần mềm.

## 2. Phân biệt điều tác giả quan sát với dự đoán

Các ví dụ thuộc giai đoạn đầu của lập trình bằng prompt. Phần văn xuôi gọi mô hình là Grok2, nhưng chú thích lại ghi Grok 3 beta ngày 19 tháng 3 năm 2025; sách có sự không nhất quán về phiên bản ngay trong ví dụ. Chương mô tả lần mô hình tạo lại chương trình sau khi prompt thay đổi, nên cần giữ cách làm đó trong đúng bối cảnh của thí nghiệm, không khái quát thành hành vi của mọi trợ lý AI hiện tại.

Tác giả nhắc lại những dự báo bi quan từng xuất hiện khi ngôn ngữ lập trình lên mức trừu tượng mới, rồi cho rằng các dự báo ấy không ngăn dự án phần mềm và nhu cầu lập trình viên tăng lên. Từ đó ông dự đoán AI cũng sẽ tiếp tục xu hướng này, đồng thời hình dung mô hình và ngôn ngữ đặc tả sẽ tiến bộ. Đây là quan sát lịch sử và dự báo của tác giả, không phải bằng chứng độc lập về thị trường lao động hay kết quả đã được chứng minh cho AI. Điều bền vững hơn trong chương là các ví dụ cho thấy yêu cầu mơ hồ tạo ra nhiều cách hiểu, còn kết quả cần được đối chiếu với hành vi mong muốn.

Tài liệu hiện hành của GitHub nhấn mạnh rằng gợi ý từ Copilot có thể không chính xác hoặc chưa đầy đủ, nên người dùng cần xem xét và kiểm chứng trước khi dùng. Đây là hướng dẫn dành riêng cho Copilot; không thể từ đó kết luận mọi công cụ AI đều có cùng giới hạn. Ví dụ trong sách chỉ ra một nguy cơ khác: nếu code và test cùng được tạo từ một cách hiểu sai, test có thể xác nhận nhầm chính cách hiểu ấy. Vì vậy, tiêu chí kiểm tra cần xuất phát từ contract đã được người hiểu nghiệp vụ xác nhận, thay vì chỉ sao chép lời giải của AI. [GitHub Copilot: cách dùng gợi ý inline có trách nhiệm](https://docs.github.com/en/copilot/responsible-use/inline-suggestions)

## 3. Bài Markov trong sách yêu cầu điều gì?

Prompt đầu tiên yêu cầu chương trình Clojure nhận một file và chuỗi bắt đầu. Nó tìm những câu chứa chuỗi hiện tại, chọn ngẫu nhiên một câu, lấy từ tiếp theo, nối từ ấy vào chuỗi; khi chuỗi vượt quá ba từ thì bỏ từ cũ nhất để giữ cửa sổ tối đa ba từ. Quá trình dừng khi chuỗi kết thúc bằng dấu chấm hoặc vượt quá 50 từ, rồi trả về chuỗi ban đầu cùng các từ đã tích lũy. Cụm “từ tiếp theo trong chuỗi” và quan hệ giữa cửa sổ đang trượt với phần tích lũy vẫn chưa được định nghĩa chặt, nên bản mô tả nghe cụ thể nhưng còn chỗ để hiểu khác nhau.

Ý tưởng nghe đủ rõ để người đọc hình dung kết quả. Nhưng để viết một chương trình có hành vi xác định, ta còn cần biết “câu”, “từ”, “chứa”, “ngay sau”, “ngẫu nhiên” và “tích lũy” được hiểu chính xác ra sao. Mỗi từ trong yêu cầu đang giấu một quy tắc mà hai người có thể hiểu khác nhau.

Khi dùng ví dụ này, đừng tập trung vào việc Clojure khác Go. Điểm cần học là cùng một yêu cầu ở mức tự nhiên có thể được biến thành nhiều thuật toán khác nhau, và một lần chạy thuận lợi không xác nhận mọi cách hiểu đều đúng.

## 4. “Chạy được” chưa đồng nghĩa với “đúng yêu cầu”

Bản đầu tiên có thể tạo ra một kết quả nhìn qua giống văn bản được nối tiếp. Điều đó chỉ cho biết chương trình đã chạy trên một lần thử cụ thể. Nó chưa trả lời liệu chương trình có tách câu đúng, chọn đúng từ, giữ đúng dấu câu, xử lý không tìm thấy chuỗi hay dừng đúng điều kiện hay không.

Ta nên tách ba nhận định này:

- **Chạy được:** chương trình không dừng vì lỗi trong lần chạy vừa rồi.
- **Đúng với một ví dụ:** đầu ra của ví dụ đó giống điều ta mong đợi.
- **Đáp ứng hợp đồng:** các trường hợp thuộc phạm vi đã định đều có kết quả và lỗi đúng như đặc tả.

Chỉ nhận định cuối mới nói đến phạm vi hành vi. Một lần chạy thành công không thể thay thế các trường hợp kiểm tra có chủ đích.

## 5. Những danh từ mơ hồ làm thay đổi thuật toán

Trong đề bài đầu, tác giả hỏi thế nào là câu, thế nào là từ, từ được tìm có tính cả dấu câu không, và chương trình phải tích lũy phần nào. Các câu hỏi đó không phải tiểu tiết diễn đạt. Chúng quyết định dữ liệu nào được chấp nhận và bước kế tiếp là gì.

Ví dụ, nếu “từ” chỉ là chữ cái, thì <code>can't</code> có thể trở thành hai phần; nếu dấu gạch nối được xem là một phần của từ, <code>real-time</code> lại là một đơn vị khác. Nếu “chuỗi xuất hiện trong câu” là phép tìm chuỗi con, yêu cầu <code>he</code> có thể khớp giữa một từ dài; nếu nó là chuỗi từ, phải khớp ranh giới từ. Nếu từ cần lấy là từ sau toàn bộ cụm, chỉ dò từ cuối của cụm là chưa đủ.

Đề bài còn phải quyết định cách xử lý hoa thường, dấu nháy, dấu phẩy, nhiều khoảng trắng, dòng trống, dấu câu liên tiếp, chuỗi rỗng và trường hợp không có câu khớp. Không nhất thiết bài học nhỏ nào cũng hỗ trợ mọi ngôn ngữ tự nhiên; nhưng phạm vi được hỗ trợ phải được nói rõ.

## 6. Bản đầu cho kết quả “đúng một phần” vì ngữ nghĩa còn trống

Chương mô tả chương trình do mô hình tạo ra là chạy được “sau một cách nào đó”, nhưng chưa sẵn sàng cho production. Từ “sau một cách nào đó” nhắc ta rằng khả năng hoàn thành một luồng chính hẹp không chứng minh phần biên đã đúng.

Với bài Markov, các lựa chọn như tách câu bằng dấu chấm, phẩy, hỏi hay chấm than; so khớp chuỗi con hay chuỗi từ; giữ chữ hoa ở đầu ra hay chuẩn hóa tất cả; và khi không có từ kế tiếp thì dừng hay thêm dấu chấm đều làm đầu ra đổi khác. Nếu yêu cầu không chốt chúng, code chỉ đang thể hiện một cách diễn giải của mô hình.

Đây cũng là lý do không nên review chỉ bằng việc đọc mô tả do AI tự viết cho code của nó. Mô tả đó có thể hợp lý nhưng vẫn kể lại chính cách hiểu sai đã được dùng khi sinh code.

## 7. Sửa prompt để hết lỗi thấy được có thể tạo lỗi mới

Ví dụ chạy trong sách có hai khoảng trắng liên tiếp. Ta có thể thêm câu “các từ phải được ngăn cách bằng đúng một dấu cách”. Câu đó nhắm vào một biểu hiện cụ thể, nhưng không giải thích tại sao hai khoảng trắng xuất hiện, liệu cách nối chuỗi có đúng với ý định hay không, hoặc những đầu ra trước đó có còn giữ nguyên không.

Nếu không biết nguyên nhân, prompt mới dễ trở thành miếng vá cho triệu chứng. Đầu ra sau đó có thể đẹp hơn ở ví dụ vừa thấy trong khi sai ở trường hợp khác. Vì vậy, trước khi yêu cầu sửa, hãy xác định:

1. Kết quả đang sai so với hành vi nào?
2. Điều kiện nào làm nó sai?
3. Quy tắc nào phải giữ nguyên sau khi sửa?
4. Ví dụ nào sẽ phân biệt bản sửa đúng với một miếng vá tình cờ?

Mục tiêu không phải viết prompt thật dài. Mục tiêu là biến nhận xét “trông sai” thành một điều kiện có thể được người khác kiểm tra.

## 8. Tạo lại toàn bộ chương trình có thể làm trôi hành vi

Trong thí nghiệm của sách, sau khi prompt được sửa, Grok tạo một chương trình mới từ đầu. Bản mới xử lý được khoảng trắng nhưng lại có lỗi khác ở cuối câu và xử lý hoa thường chưa đúng như mong đợi. Hai bản còn có cấu trúc khác nhau, như thể hai người lập trình đã đưa ra hai thiết kế riêng.

Đây là quan sát của ví dụ cụ thể, không phải đặc tính bắt buộc của mọi công cụ hiện nay. Một số chế độ làm việc sửa diff theo phạm vi, một số có thể viết lại nhiều file, và cách xử lý còn phụ thuộc model, ngữ cảnh, tool và yêu cầu. Bài học vẫn áp dụng: nếu thay đổi lớn hơn yêu cầu, ta phải đọc diff để biết phần nào đã đổi và kiểm tra cả hành vi cũ có thể bị ảnh hưởng.

Đừng chỉ nhìn phần code mới được thêm. Hãy nhìn cả code bị xóa, dependency mới, thay đổi cấu hình, chữ ký hàm, cách trả lỗi và nơi gọi. Một refactor có thể làm bài test cũ vẫn xanh nhưng thay đổi contract chưa được test.

## 9. Chính xác vẫn chưa đủ nếu ta đặc tả sai ý định

Tác giả đề xuất cần một hình thức diễn đạt chính xác, không dễ bị hiểu nhầm. Nhưng một câu có thể rất chính xác về mặt từ ngữ mà vẫn mô tả sai điều người dùng cần. Ví dụ, ta có thể đặc tả rõ “mỗi lần chọn đều lấy câu đầu tiên”, nhưng nếu yêu cầu thật là chọn đều giữa các câu khớp thì bản đặc tả chính xác ấy vẫn sai.

Vì vậy có hai việc khác nhau:

- **Làm rõ điều ta đang nói:** giảm cách hiểu khác nhau của từ ngữ.
- **Kiểm tra điều ta nói có đúng với mục tiêu không:** so với ví dụ nghiệp vụ, người dùng và các ràng buộc thực tế.

AI có thể giúp biến câu mơ hồ thành một bản đặc tả dễ đọc hơn. Nó không tự biết bản đặc tả đó có đúng với nhu cầu thật không nếu ta chưa cung cấp bằng chứng và tiêu chí để đánh giá.

## 10. “Overloading” là mô tả cùng một ý bằng nhiều góc kiểm tra

Chương dùng từ <em>overloading</em> cho việc diễn đạt ý định ít nhất theo hai cách để một cách có thể giúp phát hiện sai sót của cách kia. Tác giả liên hệ nó với ghi sổ kép và test: không dựa vào một dòng chỉ dẫn duy nhất khi hậu quả của việc hiểu sai là đáng kể.

Trong thực tế, hai cách diễn đạt cần bổ sung cho nhau. Một định nghĩa nói “tìm chuỗi từ liền nhau, không phân biệt hoa thường”; một tình huống cụ thể xác nhận rằng chuỗi <code>hello there</code> khớp trong câu <code>Hello there, Sam.</code> nhưng <code>he there</code> không được chấp nhận. Định nghĩa cho quy tắc tổng quát, còn tình huống neo nghĩa vào dữ liệu dễ hiểu.

Nếu prompt và test đều được tạo từ cùng một câu mơ hồ, chúng không nhất thiết độc lập. Overloading có ích khi các cách kiểm tra thực sự khác nhau và người có trách nhiệm đã xem xét liệu chúng có mô tả cùng ý định hay không.

## 11. Given–When–Then buộc ta nêu đầu vào và kết quả

Tác giả phác thảo một ngôn ngữ đặc tả có định nghĩa, ràng buộc, mô tả chức năng và các kịch bản kiểu Given–When–Then. Cấu trúc đó giúp đặt câu hỏi theo thứ tự:

- **Given:** dữ liệu và trạng thái ban đầu là gì?
- **When:** hành động hoặc truy vấn nào diễn ra?
- **Then:** đầu ra hay thay đổi quan sát được nào phải xuất hiện?

Trong sách, prompt mẫu có nhãn “A SWAG” — cách tác giả đùa với cụm <em>Scientific Wild-Axx Guess</em>. Ông đề xuất định nghĩa, ràng buộc và mô tả hành vi theo BDD-style Given–When–Then; footnote trỏ tới RSpec, còn các test ví dụ được viết bằng speclj. Kịch bản cụ thể quy định: chuỗi không có trong câu nào trả dấu chấm; tìm <code>hello</code> trả <code>there</code>; tìm <code>are well</code> ở cuối câu trả dấu chấm; tìm <code>hello there</code> có thể trả Bob, Bill hoặc John với phân phối đều sau 100 lượt.

Điểm mạnh của cấu trúc này là nó làm rõ dữ liệu cần có và kết quả cần nhìn thấy. Bản thân nhãn Given–When–Then không đảm bảo kịch bản đúng, đầy đủ hay độc lập với cách triển khai.

## 12. Ví dụ cụ thể cũng có thể mâu thuẫn với định nghĩa

Đặc tả trong sách định nghĩa một từ là chuỗi ký tự chữ cái; một câu gồm một hay nhiều từ cách nhau bằng khoảng trắng và kết thúc bằng dấu chấm, hỏi hoặc than. Nhưng dữ liệu ví dụ lại chứa dấu phẩy và dấu nháy trong các dạng như <code>I'm</code> và <code>How's</code>. Định nghĩa chưa nói cách dấu phẩy nằm giữa câu hay dấu nháy nằm trong từ được xử lý thế nào. Truy vấn lại được gọi là một chuỗi, trong khi kết quả mong muốn phụ thuộc vào việc nó phải khớp cả cụm từ liên tiếp hay chỉ một phần văn bản.

Đây là cơ hội tốt để review đặc tả trước khi review code. Hãy hỏi liệu quy tắc tổng quát có giải thích được mọi ví dụ không. Nếu định nghĩa nói một điều nhưng ví dụ yêu cầu điều khác, cần quyết định sửa định nghĩa, sửa ví dụ hay ghi rõ ngoại lệ trước khi giao cho AI.

Trong hệ thống thật, những mâu thuẫn thường nằm ở định dạng thời gian, tiền tệ, danh tính, quyền truy cập, thứ tự sự kiện hay ý nghĩa của “thành công”. Đưa hai tình huống trái ngược nhưng hợp lệ vào bản đặc tả sẽ làm những mâu thuẫn ấy lộ ra sớm hơn.

## 13. Test do cùng mô hình sinh ra có thể cùng hiểu sai

Mô hình trong chương tạo cả code lẫn test từ các kịch bản. Điều này cho ta thêm một lớp đối chiếu, nhưng không đảm bảo có hai nguồn xác nhận độc lập. Nếu code và test cùng hiểu “chuỗi tìm kiếm” là từ cuối cùng thay vì toàn bộ cụm, test có thể tái hiện chính cách hiểu sai ấy.

Hãy tách ba thứ:

- **Yêu cầu:** điều người dùng thực sự cần.
- **Oracle kiểm tra:** người có trách nhiệm xác nhận kết quả mong đợi từ yêu cầu và dữ liệu.
- **Implementation:** cách code thực hiện hành vi.

Test hữu ích khi oracle được xem xét độc lập với implementation. AI có thể gợi ý test, nhưng người review phải xác nhận kỳ vọng từ hợp đồng chứ không vì test vừa được sinh ra mà coi nó là định nghĩa đúng.

Một ví dụ khác trong postscript Chương 2 của *Clean Code* cho thấy cùng một rủi ro. Grok 3 nhóm các test số La Mã khá rõ, nhưng Martin nhận xét chúng vẫn dựa nhiều vào regex và bỏ sót đầu vào sai như `IM`. Cách nhóm test đẹp giúp đọc dễ hơn; nó không chứng minh các quy tắc bất hợp lệ đã được bao quát. Người review phải tự lập danh sách trường hợp theo contract, rồi so từng test với danh sách ấy. Martin ví AI như chế độ lái tự động: nó giảm công việc, còn người dùng phải theo dõi và duy trì kỹ năng đánh giá kết quả. Chi tiết ví dụ và mâu thuẫn `M` trong listing nằm ở [ghi chú về refactor an toàn](/vi/notes/go/refactoring-behavior-and-change-safety/).

Cuối trang 69, Martin bắt đầu một lần thử khác: ông đưa chương trình thuê phòng cho Grok 3 cải thiện và nhận xét lời giải ban đầu gần giống cách ông vừa tách hàm. Đây mới là lời mô tả mở đầu của tác giả; quá trình so sánh và những thay đổi tiếp theo nằm ở các trang sau.

Đến trang 95, trong lời chú thích “Future Bob”, Martin nhận xét Grok 3 không đưa thiết kế lên cùng độ sâu: nó không đảo chiều dependency và không tách policy cấp cao khỏi chi tiết cấp thấp. Đây là đánh giá của tác giả về lần thử cụ thể, không phải benchmark độc lập hay kết luận rằng mọi mô hình đều luôn bỏ sót kiến trúc. Nó nhắc ta rằng một câu trả lời có thể hoàn thành phần code được hỏi mà chưa đạt mục tiêu thiết kế rộng hơn. Khi giao việc cho AI, hãy nói rõ ranh giới kiến trúc cần giữ rồi tự kiểm tra import, dependency và vị trí policy trong diff. [Bài về interface phía caller](/vi/notes/go/consumer-interfaces-and-dependency-wiring/) giải thích chi tiết ranh giới đó.

## 14. Nhiều kịch bản không làm test tự đúng

Trong các test của chương, truy vấn <code>hello</code> đáng lẽ tìm được từ đứng sau trong một câu. Truy vấn <code>are well</code> ở cuối câu đáng lẽ không có từ theo sau. Truy vấn <code>hello there</code> có thể dẫn tới một trong các tên tiếp theo, với yêu cầu phân phối đều sau nhiều lần thử.

Việc ghi những kỳ vọng này ra giấy đã có ích: khi chạy test, sự bất đồng hiện thành các kết quả cụ thể thay vì chỉ là cảm giác rằng code “có vẻ chưa đúng”. Tuy nhiên, ta vẫn phải rà xem mỗi kỳ vọng có đúng với định nghĩa và dữ liệu đã thống nhất không. Nhiều kịch bản không tự động đồng nghĩa với coverage tốt.

Sách báo cáo cả ba kịch bản đều thất bại:

| Truy vấn | Kết quả mong đợi | Kết quả trong sách | Điều test làm lộ ra |
| --- | --- | --- | --- |
| <code>hello</code> | <code>there</code> | <code>.</code> | Phần chứa từ cần tìm bị mất khi bộ tách gặp dấu phẩy. |
| <code>are well</code> | <code>.</code> | <code>i</code> | Cách tìm và lấy từ kế tiếp không giữ đúng ranh giới của cụm/câu theo hợp đồng. |
| <code>hello there</code> | Ba tên tiếp theo có thể xuất hiện | Chỉ một kết quả phân biệt được sau 100 lượt | Tập câu mà code chọn không biểu hiện được ba lựa chọn đã mô tả. |

Đây là expected/actual mà chương ghi lại, không phải kết quả chúng ta vừa chạy. Bảng giúp ta biết chính xác mô hình đã không đáp ứng điều gì; nguyên nhân gốc vẫn cần lần theo parser và cách tìm cụm, không chỉ đổi assertion cho phù hợp với đầu ra hiện tại.

Từ ví dụ này, Martin lập luận rằng LLM tạo câu trả lời theo xác suất thống kê thay vì suy luận lại yêu cầu trong lúc chạy; ông đi xa hơn khi kết luận rằng nếu không chủ động suy luận thì LLM không “reason”. Đó là kết luận khái quát của tác giả từ lần thử này, không phải điều ba lỗi test tự chứng minh về mọi mô hình. Điều quan sát trực tiếp được ở đây hẹp hơn: code sinh ra không làm đúng định nghĩa “word” và ràng buộc không phân biệt hoa thường theo cách tác giả mong đợi, dù chính mô hình cũng đã tạo test cho các yêu cầu đó.

## 15. Một lỗi nằm trong cách tách câu, lỗi khác trong cách tìm cụm

Bản sinh trong sách dùng biểu thức chính quy cho phép chữ cái và khoảng trắng trước dấu kết thúc câu, nhưng văn bản ví dụ chứa dấu phẩy. Phần trước dấu phẩy vì thế không được giữ như một câu khớp hoàn chỉnh; một truy vấn có trong phần đó có thể biến thành “không tìm thấy”. Đây là lý do một test mong <code>hello</code> có kết quả lại nhận dấu chấm.

Một vấn đề khác nằm ở cách code tìm từ sau truy vấn. Hàm lấy từ cuối của cụm rồi dùng <code>.indexOf</code> để tìm riêng từ đó, thay vì xác minh cả chuỗi từ liền nhau. Khi không tìm thấy, <code>.indexOf</code> trả <code>-1</code>, nhưng điều kiện kiểm tra lại chỉ coi chỉ số nhỏ hơn <code>-1</code> là thất bại; vì vậy code có thể lấy nhầm từ đầu câu. Với truy vấn <code>are well</code>, token trong câu là <code>well.</code> nên không khớp chính xác với <code>well</code>; chỉ số <code>-1</code> lọt qua guard và kết quả trở thành <code>i</code>. Tác giả cũng nhận xét Grok không tuân thủ đúng định nghĩa “word” và constraint không phân biệt hoa thường. Đây là chẩn đoán của Martin về listing cụ thể; nó không biến một lần sinh lỗi thành bằng chứng rằng mọi mô hình luôn mắc lỗi tương tự.

Đây là những lỗi khác nhau: tokenizer làm mất ngữ cảnh câu; thuật toán tìm không kiểm tra toàn bộ cụm; chính sách chữ hoa làm đổi cách trình bày. Một thay đổi cho lỗi này không mặc nhiên sửa được hai lỗi còn lại.

## 16. Test phân phối ngẫu nhiên cần thiết kế cẩn thận

Một trong các kịch bản yêu cầu chọn ngẫu nhiên đều giữa ba kết quả sau 100 lần. Test sinh ra đếm số lần xuất hiện, yêu cầu có đủ ba kết quả, rồi đặt ngưỡng thấp và cao cho mỗi kết quả. Điều đó tốt hơn việc chỉ chạy một lần, nhưng một lần lấy mẫu ngẫu nhiên vẫn có thể dao động; một ngưỡng cảm tính vừa có thể làm test chập chờn, vừa có thể bỏ lọt độ lệch thật.

Nếu đang kiểm tra các nhánh nghiệp vụ, cách đơn giản hơn thường là truyền một nguồn chọn lựa có thể điều khiển trong test, rồi lần lượt ép mỗi kết quả hợp lệ. Nếu yêu cầu thật sự là đặc tính thống kê của bộ chọn, ta cần định nghĩa phân phối, mức sai số, số mẫu và xác suất chấp nhận trước; phép kiểm tra xác suất không thể chứng minh tính đồng đều tuyệt đối.

Ví dụ 100 lần trong sách là một phần của bài học về đặc tả. Đừng sao chép con số này thành chuẩn chung cho mọi test ngẫu nhiên.

## 17. Đặc tả có cấu trúc tốt chứa nhiều loại ràng buộc

Đặc tả mẫu trong sách ghi rõ ngôn ngữ Clojure, tên chương trình Markov, hai đối số dòng lệnh (file <code>f</code> và chuỗi <code>s</code>), định nghĩa Word/Sentence, constraint bỏ qua hoa thường, hành vi chọn một câu khớp với xác suất đều và trả từ ngay sau <code>s</code> hoặc dấu chấm nếu không có, rồi mới liệt kê các kịch bản. Martin nhận xét hình thức này trông giống COBOL và cho rằng sự giống nhau ấy đáng để ta cân nhắc. Có đủ trường không tự làm đặc tả đúng; các định nghĩa, ví dụ và mục tiêu vẫn phải nhất quán.

Ta có thể chuyển ý đó thành một phiếu yêu cầu ngắn trước khi nhờ AI:

| Phần | Câu hỏi cần trả lời |
| --- | --- |
| Mục tiêu | Người dùng cần đạt kết quả gì? |
| Dữ liệu | Input, trạng thái ban đầu và đơn vị là gì? |
| Định nghĩa | Từ nghiệp vụ quan trọng được hiểu chính xác ra sao? |
| Hành vi | Với từng input, điều gì thay đổi và điều gì được trả về? |
| Ràng buộc | Điều gì phải luôn giữ, kể cả khi lỗi xảy ra? |
| Ngoại lệ | Input thiếu, lặp, không hợp lệ hoặc không tìm thấy được xử lý thế nào? |
| Phạm vi | File, package, API hoặc dependency nào được phép đổi? |
| Bằng chứng | Kịch bản nào phân biệt hành vi đúng với sai? |

Mẫu này giúp người yêu cầu nhận ra chỗ còn thiếu. Nó không làm mô hình thành bộ phân tích hình thức và không thay thế review.

## 18. Dùng đặc tả có cấu trúc mà không biến prompt thành nghi thức

Không cần nhồi toàn bộ lịch sử dự án vào mọi prompt. Hãy đưa context cần thiết, nêu một thay đổi giới hạn, chỉ ra các hành vi phải giữ và yêu cầu công cụ báo lại giả định còn thiếu. Khi một quy tắc quan trọng chưa rõ, dừng lại để xác nhận quy tắc thay vì để AI tự chọn một diễn giải rồi coi đó là quyết định nghiệp vụ.

Một prompt rõ có thể làm cho phần trao đổi hiệu quả hơn; nó không phải hàng rào kỹ thuật. Mô hình vẫn có thể bỏ sót một constraint, hiểu sai ví dụ hoặc tạo test yếu. Hàng rào thực sự là hợp đồng được người sở hữu kiểm tra, diff có thể review, và kiểm chứng phù hợp với rủi ro.

## 19. Lập hành vi mong đợi trước khi yêu cầu viết code

Trước khi giao việc, ghi ra kết quả mà hệ thống phải giữ. Ví dụ, nếu endpoint tạo tác vụ nhận JSON, ta cần chốt ít nhất:

- Dữ liệu hợp lệ tạo đúng một tác vụ và trả lại danh tính tác vụ theo contract hiện có.
- Dữ liệu sai không tạo tác vụ rồi mới báo lỗi.
- Lỗi lưu dữ liệu không được trình bày như thành công.
- Mã HTTP, nội dung phản hồi và log tiếp tục đúng hợp đồng đang dùng.
- Thành công tạo bản ghi không được mô tả thành task đã chạy xong nếu xử lý còn bất đồng bộ.

Đây là tiêu chí hành vi, không phải một thiết kế sẵn cho mọi API. Nếu sản phẩm có `Location`, idempotency key, trạng thái hoặc mã lỗi riêng, hãy ghi đúng contract thật thay vì áp một mẫu chung.

## 20. Giới hạn phần việc và giữ diff dễ hiểu

Hãy giao một thay đổi có mục đích, đường biên và điều kiện hoàn tất. Có thể yêu cầu AI trước hết trình bày kế hoạch và file định sửa, rồi mới sinh patch. Sau khi nhận kết quả, xem diff từ đầu đến cuối: có file ngoài phạm vi nào đổi không, hành vi nào biến mất, và có dependency hoặc config nào được thêm mà prompt chưa yêu cầu không?

Nếu công cụ có chế độ chỉnh sửa tăng dần, dùng diff nhỏ để giảm lượng thay đổi phải đọc. Nếu nó trả lại cả file, so sánh với baseline trước khi nhận. Dù hình thức nào, không suy từ “AI nói đã giữ nguyên hành vi” sang “hành vi đã được chứng minh”.

## 21. Ví dụ Go: AI refactor handler và thêm dependency

Giả sử AI đề xuất gom phần xử lý tạo tác vụ vào một hàm mới, đồng thời thêm một module bên ngoài để sinh ID. Thay đổi có vẻ hợp lý: code ngắn hơn và ID có định dạng chuẩn. Nhưng để quyết định giữ nó, ta cần trả lời hai nhóm câu hỏi riêng.

**Về hành vi:** request hợp lệ có còn tạo đúng một bản ghi không? Khi lưu thất bại, handler có trả lỗi thay vì phản hồi thành công không? Dữ liệu trả về có giữ các field và trạng thái mà client đang dùng không? Nếu tạo tác vụ chỉ là bước khởi đầu cho xử lý nền, thông báo có còn phân biệt “đã tạo” với “đã hoàn tất” không?

**Về thay đổi kỹ thuật:** dependency giải quyết vấn đề nào mà code hiện tại chưa giải quyết? API và phiên bản nào đang được dùng? Package có tương thích với phiên bản Go của module và quy ước của repository không? Có thêm dependency bắc cầu, cấu hình hay thay đổi import nào không? Nếu lợi ích nhỏ trong khi thư viện chuẩn đã đủ, thêm dependency có thể làm tăng chi phí cập nhật mà không cải thiện hành vi.

Điểm cần review không phải là “AI có chọn thư viện nổi tiếng không”, mà là liệu thư viện có cần thiết và hợp với hợp đồng, môi trường lẫn chi phí bảo trì của dự án không.

## 22. Đọc cả go.mod và go.sum, nhưng hiểu giới hạn của chúng

Trong Go, dependency trực tiếp được khai báo trong <code>go.mod</code>; các lệnh quản lý module cập nhật file này và file <code>go.sum</code>. Checksum trong <code>go.sum</code> giúp xác minh nội dung module tải về khớp với nội dung đã ghi nhận. Nó không chứng minh package phù hợp nghiệp vụ, an toàn trong mọi cách dùng, còn được bảo trì hay được phép theo chính sách license của tổ chức.

Tài liệu Go hướng dẫn tìm package, quản lý phiên bản và giữ <code>go.mod</code>/<code>go.sum</code> cùng repository. Vì vậy, khi AI thêm dependency, review cả module path, phiên bản, thay đổi bắc cầu và lý do thêm; đọc tài liệu chính thức của package tại phiên bản dự án định dùng. Không chấp nhận một thay đổi dependency chỉ vì test hiện tại biên dịch được. [Go: quản lý dependencies](https://go.dev/doc/modules/managing-dependencies)

## 23. Viết oracle từ contract, không sao chép câu trả lời của AI

Tạo bảng hành vi trước khi nhìn implementation. Với ví dụ handler ở trên, có thể liệt kê một request hợp lệ, payload sai, repository trả lỗi và kết quả lưu thành công nhưng tác vụ còn chờ. Mỗi dòng nêu input, trạng thái sau xử lý, phản hồi client và điều tuyệt đối không được xảy ra.

Sau đó mới yêu cầu AI đề xuất test. Đối chiếu mỗi test với bảng: trường hợp nào chưa có? Kỳ vọng nào được suy ra từ code thay vì yêu cầu? Test có chỉ kiểm tra một helper bên trong hay đi qua handler/usecase chịu trách nhiệm cho hành vi? Hướng dẫn test hiện hành của dự án Go cũng nhấn mạnh review code và test như một phần của chất lượng, nhưng quy tắc kiến trúc vẫn phải lấy từ contract của chính ứng dụng. Xem thêm [test hành vi từ lớp sở hữu quy tắc](/vi/notes/go/testing-behavior-boundaries-and-top-down/).

## 24. Chọn test ở đúng lớp để chứng minh điều cần biết

Nếu điều cần bảo vệ là contract HTTP cùng side effect tạo tác vụ, một test có ý nghĩa thường đi qua handler hoặc use case sở hữu contract ấy, rồi xác nhận phản hồi và trạng thái mà dependency ghi nhận. Chỉ test rằng constructor trả lại ID vừa truyền vào không nói gì về hành vi nghiệp vụ.

Một kiểm tra hợp lý cho refactor có thể gồm:

1. Request hợp lệ trả phản hồi đúng contract và tạo một tác vụ với ID có thể dùng tiếp.
2. Payload lỗi không tạo dữ liệu dở dang.
3. Lỗi từ nơi lưu được chuyển thành phản hồi lỗi; không có thông báo thành công giả.
4. Thay đổi được kiểm tra trong phạm vi tương tác thật cần bảo vệ, chẳng hạn API client hoặc cơ sở dữ liệu nếu fake không thể đại diện cho semantics đó.

Đây là các trường hợp nên thiết kế, không phải kết quả đã chạy trong bài này. Thực hiện kiểm tra chỉ khi người chịu trách nhiệm yêu cầu và ghi lại đúng môi trường, command cùng kết quả.

## 25. Test là bằng chứng có phạm vi, không phải bảo đảm tuyệt đối

Một test xanh chỉ cho biết các tình huống đã chạy đạt kỳ vọng đã viết. Nó không tự chứng minh test bao phủ đầy đủ, yêu cầu không mâu thuẫn hay security đã ổn. Ngược lại, test thất bại có thể chỉ ra code sai, test sai, môi trường khác hoặc giả định chưa thống nhất; cần truy nguyên thay vì sửa cho test xanh bằng mọi giá.

Hãy tăng độ tin cậy bằng nhiều loại bằng chứng phù hợp: review contract và diff, kiểm tra test ở lớp sở hữu behavior, xác minh dependency/version, chạy những kiểm tra liên quan và xem thay đổi ngoài ý định. Không liệt kê một lệnh đã chạy nếu thực tế chưa chạy nó.

## 26. Review cả cách code được đọc và lý do nó tồn tại

Khi kiểm tra patch, đừng dừng ở “nó qua test”. Hãy đọc xem code có thể được hiểu đúng sau này không, tên có phản ánh trách nhiệm không, lỗi có được giữ nguyên nhân và trả ở đúng boundary không, context/cancellation có đi hết call chain cần thiết không, và business rule có bị đưa vào model thay vì service/use case không.

Go Code Review Comments là danh sách hướng dẫn review phổ biến, không phải toàn bộ chuẩn thiết kế của mọi tổ chức. Google Go Style Guide cũng mô tả nguyên tắc của codebase Google; chỉ áp dụng quy tắc cụ thể nếu dự án đã chọn nó. Cả hai có thể giúp nảy câu hỏi về clarity, simplicity và error handling, nhưng contract và convention thật của repository mới là nguồn quyết định. [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments), [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html)

## 27. Không để lời giải thích của AI thay thế quyết định của người review

AI có thể tóm tắt diff, nêu giả định, viết test hay chỉ ra vùng đáng chú ý. Hãy dùng những việc đó để mở rộng góc nhìn, rồi tự đối chiếu với code và yêu cầu. Nếu AI tự sinh code, tự sinh test và tự giải thích vì sao cả hai đúng, cả ba đầu ra vẫn có thể cùng chia sẻ một hiểu lầm.

Trợ lý AI cũng có thể hữu ích khi ta yêu cầu nó chỉ ra trường hợp phản ví dụ hoặc giải thích vì sao thay đổi không vi phạm từng constraint. Nhưng lời phản biện ấy vẫn là đề xuất. Một người chịu trách nhiệm phải xác nhận logic, quyết định cách xử lý rủi ro và chọn có giữ patch hay không.

## 28. Con người vẫn chịu trách nhiệm về ý nghĩa và hậu quả

Chương kết luận rằng lập trình viên sẽ tiếp tục xác định yêu cầu chính xác và đảm bảo hệ thống phản ánh đúng điều khách hàng cần. Hình ảnh “luật sư của AI” diễn tả vai trò biện hộ cho một đặc tả rõ và có căn cứ; đó là phép ví von của tác giả. Nó đi cùng nhận định trước đó của ông rằng LLM không suy luận chủ động, nhưng nhận định ấy là luận điểm của Martin dựa trên ví dụ và quan điểm của ông, không phải bằng chứng rằng AI không thể hỗ trợ suy luận dưới bất kỳ hình thức nào.

Điều ta có thể áp dụng ngay không phụ thuộc vào tranh luận AI có “reason” theo nghĩa triết học hay không: mô hình có thể tạo đầu ra sai hoặc thiếu; do đó, quyết định release, rủi ro dữ liệu và cam kết với người dùng không được ủy quyền cho một câu trả lời nghe tự tin.

## 29. Trước khi giữ một patch do AI đề xuất

Hãy tự hỏi:

- Yêu cầu có mô tả được dữ liệu, kết quả và lỗi bằng ví dụ cụ thể chưa?
- Có quy tắc nào được nói bằng một cách nhưng ví dụ lại phản bác nó không?
- Mình có tự xác nhận expected result, thay vì chấp nhận test AI viết sẵn không?
- Diff có đúng phạm vi, có làm mất hành vi cũ hoặc thêm dependency ngoài dự kiến không?
- Dependency và phiên bản có lý do sử dụng, tương thích và phù hợp policy dự án không?
- Test hiện có chứng minh behavior nào, và điều gì vẫn chưa được kiểm tra?
- Mình có thể giải thích từng thay đổi mà không dựa vào phần giải thích của AI không?

Nếu chưa trả lời được một câu quan trọng, patch chưa đủ bằng chứng để giữ. Bước tiếp theo là làm rõ contract hoặc thu thập bằng chứng phù hợp, không phải hỏi AI thêm lần nữa cho đến khi nó đưa ra câu trả lời mình muốn.

## 30. Tự kiểm tra: refactor nào được phép coi là tương đương?

Một AI refactor handler tạo task, thêm package ID, và tạo test khẳng định phản hồi vẫn giống trước. Trước khi tin hành vi được giữ, bằng chứng nào cần xem? Nếu một test AI sinh ra đang xác nhận một kết quả chưa từng có trong contract cũ, ta xử lý thế nào?

**Gợi ý trả lời:** bắt đầu bằng contract và hành vi trước thay đổi; kiểm tra diff và những vị trí caller phụ thuộc; xác minh module, version và các thay đổi trong <code>go.mod</code>/<code>go.sum</code>; lập expected results độc lập; rồi kiểm tra ở lớp sở hữu hành vi, bao gồm cả lỗi và side effect. Nếu test mới không khớp contract, đừng đổi contract ngầm để chiều implementation. Hãy xác định yêu cầu có thật sự thay đổi không, rồi cập nhật contract và kiểm tra theo quyết định đã được con người xác nhận.

## 31. Sinh module từ ví dụ đòi hỏi thiết kế và kiểm chứng ở cùng mức

Ở cuối Chương 13 của *Clean Code*, Martin dự đoán AI có thể chuyển từ sinh đoạn code sang sinh module cùng test. Ông khuyên cung cấp ví dụ, ưu tiên module/hàm nhỏ có một mục đích, ít state và side effect, đồng thời viết rõ. Nếu yêu cầu mới xuất hiện, nhóm cập nhật ví dụ mong muốn rồi dùng chúng để tạo lại test và implementation; người duyệt cần xác nhận ví dụ, kiểm tra test có giữ đúng ý định và chạy chúng. Khi ấy, hiểu kiến trúc, ranh giới và cách các module phối hợp quan trọng hơn việc chỉnh từng dòng; nội dung từng dòng trở thành phần ít quan trọng hơn so với việc module có phù hợp thiết kế hệ thống hay không. Đây là dự báo về hướng phát triển công cụ trong sách, không phải mô tả năng lực đã được bảo đảm của mọi AI.

Đây không phải cách bỏ qua review: ví dụ đầu vào phải đúng với yêu cầu, test sinh ra phải được kiểm tra fidelity, và code vẫn phải được review trong kiến trúc thực tế. Test và implementation do cùng một AI tạo có thể cùng phản ánh một cách hiểu sai. Bắt đầu từ contract độc lập, so từng trường hợp với expected result đã được xác nhận, rồi mới dùng AI để đề xuất code hoặc test. Mẫu test top-down và oracle độc lập đã được giải thích ở [bài kiểm thử hành vi](/vi/notes/go/testing-behavior-boundaries-and-top-down/).

Martin mở phần này bằng nhận định rằng trong 90 năm trước thời điểm viết sách, tiến bộ công nghệ đã tăng theo bậc độ lớn sau mỗi khoảng 5–10 năm; ông dự đoán đà ấy tiếp tục và dẫn tới “singularity” vào thập niên 2040. Đây là cách tác giả diễn giải lịch sử công nghệ và một dự báo, không phải chu kỳ đã được chứng minh cho mọi lĩnh vực hay mốc chắc chắn về AI. Ông cũng ước lượng một LLM có thể viết đúng khoảng 80% code và suy ra rủi ro ở phần còn lại. Ông còn dự đoán AI sớm sinh ra nhiều code hơn tổng lượng con người từng viết; theo lập luận ấy, ngay cả tỷ lệ lỗi 20% cũng sẽ gây lo ngại khi áp lên một lượng code khổng lồ. Đây là viễn cảnh Martin nêu trong sách, không phải phép đo hay kết quả chắc chắn. Những con số và mốc này không phải số liệu chuẩn cho mọi mô hình, tác vụ hay nhóm phát triển. Điều ta có thể áp dụng mà không cần dựa vào forecast là: đầu ra một phần đúng vẫn có thể chứa lỗi quan trọng; ranh giới module nhỏ, ví dụ rõ, test có oracle và review của người chịu trách nhiệm giúp tìm lỗi cục bộ hơn.

Ông nhận xét phong cách code nhỏ, rõ, ít state và side effect là phong cách được ủng hộ rộng rãi, ít người phản đối nghiêm túc. Hãy giữ đây như đánh giá của Martin, không phải kết quả khảo sát về toàn bộ lập trình viên. Khi lỗi bị cô lập trong một phương thức, ông gợi ý đôi khi có thể biến phương thức đó thành **method object**: một object mới gom thao tác và dữ liệu cần cho thao tác ấy. Đây là một lựa chọn refactor, không phải yêu cầu phải tạo class cho mỗi hàm. Trong Go, hãy bắt đầu bằng một hàm nhỏ hoặc helper rõ tên; chỉ cân nhắc một struct và method không export nếu thao tác cần giữ state hay dependency. Theo quy ước của hệ thống này, business policy vẫn thuộc service/use case; model nghiệp vụ vẫn giữ dữ liệu thuần.

Các pattern tác giả liệt kê như Functional Pipeline, Command, Factory, Decorator, Strategy, Composite, Chain of Responsibility và Bridge là những cấu trúc có thể hỗ trợ ghép module. Danh sách đó không phải lời khuyên áp mọi pattern vào mọi hệ thống. Xem [bài Strategy bằng function và composition](/vi/notes/go/strategy-functions-and-composition/) để thấy một pattern được chọn theo điểm biến thiên thật và có thể giản lược thành function khi interface chưa cần thiết.

## Đọc tiếp

- [Kiểm thử hành vi từ lớp sở hữu quy tắc](/vi/notes/go/testing-behavior-boundaries-and-top-down/) — xác định test nên đi qua handler, use case hay service nào.
- [Lỗi trong Go](/vi/notes/go/errors/) — trả lỗi, giữ nguyên nhân và đặt quyết định xử lý tại đúng tầng.
- Nguồn sách chính: Robert C. Martin, *Clean Code, Second Edition*, Chương 1, “There Will Be Code”, PDF pp.21–22; ví dụ Grok 3 mở đầu Chương 3, PDF p.69, và nhận xét “Future Bob” về mục tiêu kiến trúc ở p.95; postscript Chương 2, PDF pp.60–61; Chương 17, PDF pp.355–368; Chương 13 “Enter AI; It Will Be Wrong”, pp.326–327.

### Tài liệu chính thức để đối chiếu

- [GitHub Copilot inline suggestions: responsible use](https://docs.github.com/en/copilot/responsible-use/inline-suggestions) — phạm vi và giới hạn của tính năng Copilot được tài liệu mô tả; không đại diện cho mọi AI.
- [Managing dependencies](https://go.dev/doc/modules/managing-dependencies) — cách Go quản lý module, phiên bản và checksum.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) — hướng dẫn review phổ biến, không phải quy định bắt buộc cho mọi codebase.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) — chuẩn dành cho codebase Google; chỉ dùng làm chuẩn nếu dự án đã chọn.

---
title: "TDD qua những bước thay đổi nhỏ"
category: "Go"
tags: ["golang", "tdd", "testing", "service-design"]
description: "Theo một danh mục nhiều loại tiền qua red–green–refactor, từ kết quả đầu tiên đến tỷ giá có hướng, lỗi thiếu tỷ giá và giới hạn của test."
updated: 2026-11-26
translationKey: "go/tdd-small-cycles-and-service-design"
---

Một danh mục đầu tư có thể giữ 5 USD và 10 EUR. Cộng hai con số 5 và 10 thì được 15, nhưng đó chưa phải tổng giá trị có nghĩa: hai số đo bằng hai đơn vị tiền khác nhau. Nếu chọn USD làm đơn vị kết quả và giả sử 1 EUR đổi được 1,2 USD, danh mục đáng giá 17 USD.

Bài này theo cách đưa yêu cầu đó vào code bằng **Test-Driven Development (TDD)**: viết ví dụ cho hành vi mong muốn, xác nhận nó chưa hoạt động, thêm lượng code nhỏ để đạt kết quả, rồi cải thiện thiết kế khi đã có phản hồi. Ta dùng một service để thực hiện chính sách tính toán. Các struct chỉ giữ dữ liệu, theo quy ước của repository này. Bạn nên biết [hàm và giá trị trả về](/vi/notes/go/functions/), [error trong Go](/vi/notes/go/errors/), [interface](/vi/notes/go/interfaces/) và [ranh giới giữa model với service](/vi/notes/go/plain-models-and-service-rules/) trước khi đọc code. Các khối code là những trạng thái nối tiếp của cùng ví dụ; câu lệnh import và phần chuẩn bị không liên quan được lược bớt, còn hai phiên bản `Evaluate` thay thế nhau chứ không khai báo đồng thời.

Trong lời nói đầu, Konstantin Läufer giải thích cách sách dạy TDD: bắt đầu bằng ví dụ đời thường rồi tăng dần độ khó. Ông liên hệ TDD với ba thực hành thường gặp trong phát triển lặp: kiểm thử hồi quy tự động (*automated regression tests*), tái cấu trúc (*refactoring*) và tích hợp liên tục (*continuous integration*). Khi các test chạy đều sau mỗi thay đổi, lập trình viên nhận phản hồi sớm thay vì phải đoán code mới có làm hỏng hành vi cũ hay không.

Läufer xem khả năng kiểm thử (*testability*) là điểm nối giữa quy trình và kiến trúc. Ông cho rằng đây có thể là thuộc tính phi chức năng quan trọng nhất vì nó giúp ta đánh giá yêu cầu chức năng có được đáp ứng hay không. Đây là góc nhìn của người viết lời nói đầu, không phải bảo đảm rằng thêm test tự động sẽ tạo ra kiến trúc tốt. Ông cũng cho biết phần review code cuối sách nhìn code qua ba lăng kính: *profile*, *purpose* và *process*. Bài [nhìn lại hệ thống theo ba góc độ](/vi/notes/go/estimation-maintenance-and-learning/) giải thích sâu hơn các lăng kính này.

Preface của Siddiqui mở bằng cách Kent Beck xem TDD là cách quản lý nỗi sợ khi lập trình, rồi nhấn mạnh rằng TDD là kỹ năng cần học. Với ví dụ trong bài, mỗi test biến một hành vi chưa rõ thành điều có thể kiểm tra. Test không thay hiểu biết miền và cũng không chứng minh những trường hợp chưa được kiểm tra.

Siddiqui đặt ra một nghịch lý thực tế: nhóm thường bỏ TDD khi deadline gấp, ngân sách IT bị cắt hoặc cần tăng tốc độ bàn giao, dù ông viện dẫn bằng chứng thực nghiệm rằng TDD giúp giảm lỗi, đơn giản hóa thiết kế và tăng sự tự tin. Ông cũng kể các rào cản mình thường nghe: thiếu cơ hội tiếp xúc, hướng dẫn, thời gian hoặc hỗ trợ, hay ngại bắt đầu. Những trang này không nêu nghiên cứu hay điều kiện để kiểm tra các khẳng định thực nghiệm; bài ghi chúng như lập luận của tác giả, không coi là bảo đảm.

Sách chọn miền tiền tệ đơn giản vì code sản phẩm có thể không công khai, còn miền chuyên ngành đòi hỏi nhiều kiến thức nền. Để phản bác ý “TDD chỉ dùng được với bài tập”, Siddiqui nêu bộ test JUnit và unit test của Linux kernel. Đây là các ví dụ ông viện dẫn, không phải bằng chứng rằng TDD phù hợp với mọi codebase. Preface còn nhắc đến việc thực hành TDD bằng thẻ đục lỗ trong chương trình Mercury và sự xuất hiện của xUnit.

Siddiqui khuyên đọc chủ động: vừa đọc vừa tự viết code. Nếu môi trường, dependency, mạng hoặc công cụ khiến bạn mắc kẹt, hãy dừng lại và chia thay đổi thành bước nhỏ hơn để tìm chỗ hành vi bắt đầu lệch. Cách này giúp thu hẹp phạm vi điều tra; TDD không tự sửa được sự cố môi trường. Code chạy xanh trên máy tác giả cũng không bảo đảm setup của bạn chạy ngay.

## Đọc ví dụ đa ngôn ngữ mà không trộn khái niệm

Để so sánh cùng một ý tưởng trong Go, JavaScript và Python, Siddiqui đặt tên khái niệm trước rồi mới chỉ ra cách mỗi ngôn ngữ biểu diễn nó. Bảng P-1 là từ vựng quy ước riêng cho cuốn sách; nó giúp ta theo cùng một lập luận qua ba bộ cú pháp, chứ không khẳng định mọi ngôn ngữ có cùng mô hình kiểu dữ liệu.

| Thuật ngữ trong sách | Ý nghĩa | Go | JavaScript | Python |
| --- | --- | --- | --- | --- |
| `Entity` | Danh từ cốt lõi chỉ một khái niệm miền đơn lẻ, có ý nghĩa độc lập | Kiểu `struct` | `class` | `class` |
| `Object` | Một thể hiện cụ thể của `Entity` | Giá trị `struct` | Object | Object |
| `Sequence` | Danh sách có thứ tự, độ dài thay đổi | Slice | Array | Array |
| `Hashmap` | Tập cặp khóa–giá trị; khóa không trùng, hai phía có thể là object | Map | `Map` | Dictionary |
| `Function` | Tập thao tác có tên; có thể nhận hoặc trả về `Entity`, nhưng không gắn trực tiếp với một `Entity` | Function | Function | Function |
| `Method` | Function gắn với một `Entity` và được gọi trên một thể hiện của nó | Method | Method | Method |
| Báo lỗi | Cách Function hoặc Method cho biết thao tác thất bại | Trả `error` như một kết quả — theo quy ước thường là giá trị cuối; nếu chỉ có thêm một kết quả thì thường là giá trị thứ hai, bên gọi kiểm tra `nil` | `throw`, được xử lý bằng `try...catch` | `raise`, được xử lý bằng `try...except` |

Tên trung lập tránh việc vô tình áp cách gọi của một ngôn ngữ lên ngôn ngữ khác. Chẳng hạn, Go không có class hay kế thừa dựa trên class; JavaScript dùng object dựa trên prototype; theo cách giải thích của sách, ngay cả thứ ta thường nghĩ là class cũng được biểu diễn bằng object. Python trong các ví dụ của sách dùng class theo mô hình quen thuộc hơn, nhưng chú thích ở trang 26 nhắc rằng Python đủ linh hoạt để mô phỏng object dựa trên prototype; tác giả dẫn `prototype.py` làm ví dụ. Vì vậy, bảng này mô tả từ vựng được chọn để dạy, không đặt ra ranh giới tuyệt đối cho ngôn ngữ. Chỉ dẫn kiểu “tạo class `Money`” cũng không thể bê nguyên sang Go: ví dụ Go dùng kiểu `struct`. Đây là khác biệt từ vựng và cách tổ chức mà phần mở đầu muốn báo trước, chưa phải bài giải thích toàn bộ mô hình hướng đối tượng của từng ngôn ngữ.

Mục tiêu của bảng thuật ngữ không phải ép ba ngôn ngữ vào cùng một mô hình. Nó giúp ta giữ nguyên câu hỏi về hành vi khi chuyển giữa các cú pháp; theo lời tác giả, TDD là một kỷ luật có thể thực hành trong bất kỳ ngôn ngữ nào.

Sách còn dùng quy ước trình bày để người đọc biết phần nào cần nhập và phần nào chỉ để giải thích. Văn xuôi là để đọc; khi một từ như `class`, `interface` hay `Exception` xuất hiện bằng phông cố định, đó là cách sách báo rằng từ ấy cũng được viết nguyên dạng trong code. Trong khối code, một số dòng cần nhập, còn một số dòng là output do chương trình tạo ra. Dấu `...` đánh số trong ví dụ báo code hoặc output đã bị lược bỏ; không nhập dấu ấy và cũng không chờ thấy phần bị lược trong output. Ngoại lệ là khi dấu chấm thật sự thuộc cú pháp, như mẫu package Go `./...` trong `go test -v ./...`. Địa chỉ bộ nhớ, timestamp, thời gian chạy, số dòng hay tên tệp tự sinh có thể đổi giữa các lần chạy; đừng biến những giá trị đó thành kỳ vọng cố định của test. Mẹo bên lề là gợi ý được tách khỏi phần văn xuôi chính; biểu tượng “Important” đánh dấu thông tin thiết yếu và đôi khi dẫn tới tài liệu bổ sung. Heading cùng biểu tượng ở lề cho biết đoạn kế tiếp chỉ nói về Go, JavaScript hay Python.

## Vì sao sách chọn ba ngôn ngữ và có Chương 0?

Siddiqui chọn ba ngôn ngữ để người học nhìn thấy nhiều lựa chọn thiết kế. Bảng P-2 đối chiếu cách tác giả mô tả chúng khi viết sách; một số dòng là cách khái quát để phục vụ bài học, không phải bảng chuẩn đầy đủ cho mọi phiên bản.

| Tiêu chí trong sách | Go | JavaScript | Python |
| --- | --- | --- | --- |
| Lập trình hướng đối tượng | “Có và không” | Có, với ngôn ngữ tuân theo ES.next như sách nêu | Có |
| Kiểu tĩnh hay động | Kiểu tĩnh | Kiểu động | Kiểu động |
| Khai báo kiểu rõ ràng hay ngầm định | Phần lớn rõ ràng, một số kiểu biến có thể được suy ra | Ngầm định | Ngầm định |
| Ép kiểu tự động | Không | Một phần, như Boolean/Number/String/Object; không áp dụng tùy ý cho mọi kiểu lớp | Một số trường hợp ngầm định; sách lấy `0` và chuỗi rỗng làm ví dụ giá trị sai |
| Báo lỗi | Theo bảng của sách, `error` là giá trị trả về — thường ở vị trí cuối; với một kết quả dữ liệu thì thường đứng thứ hai và bên gọi phải kiểm tra | `throw` và `try...catch` | `raise` và `try...except` |
| Generics | Bảng sách ghi “chưa có” | Tác giả cho rằng không cần thiết vì kiểu động | Tác giả cho rằng không cần thiết vì kiểu động |
| Công cụ kiểm thử | Package `testing`, lệnh `go test`; có thêm thư viện như `stretchr/testify` | Không có sẵn trong ngôn ngữ; sách nêu Jasmine, Mocha, Jest | Có `unittest`; sách nêu thêm PyTest |

Dòng Generics là dấu mốc lịch sử, không phải hướng dẫn Go hiện nay: Go 1.18 đã bổ sung generics. Vì vậy, bảng hữu ích để hiểu lựa chọn của tác giả khi viết sách, còn chi tiết hiện hành phải xem tài liệu ngôn ngữ. [Release notes Go 1.18](https://go.dev/doc/go1.18) mô tả phần bổ sung này.

Lý do thứ hai của tác giả là mức độ quan tâm tới các ngôn ngữ. Ông dẫn khảo sát Stack Overflow từ 2017 đến 2020 về ngôn ngữ mà người trả lời chưa dùng nhưng muốn học. Trong biểu đồ 2020, Python đạt 30%, JavaScript 18,5%, Go 17,9% và TypeScript 17%. Tác giả cập nhật rằng khảo sát 2021 đưa TypeScript lên thứ hai, JavaScript xuống thứ ba, Go xuống thứ tư, còn Python giữ vị trí đầu. Ông mô tả TypeScript là một siêu tập cú pháp nghiêm ngặt của JavaScript, nên người muốn học TypeScript thường cần biết JavaScript; từ đó ông hy vọng sách vẫn hữu ích với họ. Đây là số liệu về mong muốn học trong khảo sát thời đó, không phải tỷ lệ sử dụng hoặc bảng xếp hạng hiện nay.

Lý do thứ ba đến từ trải nghiệm cá nhân của tác giả: trong các dự án dùng một trong ba ngôn ngữ, ông gặp cả người mới lẫn người dày dạn muốn thực hành TDD nhưng thiếu tài liệu, thời gian hoặc kỷ luật để bắt đầu. Ông hy vọng cuốn sách vừa là hướng dẫn thực hành vừa khuyến khích người đọc áp dụng TDD bằng bất kỳ ngôn ngữ nào. Khi giải thích vì sao không chọn thêm ngôn ngữ khác, ông nói số ngôn ngữ quá lớn để một cuốn sách bao quát và đã có một cuốn TDD cho Java mà ông đánh giá cao; ông kể tác phẩm của Kent Beck từng truyền cảm hứng cho mình và nhiều lập trình viên, đồng thời đưa bài toán tiền tệ vào cuốn này. Một chú thích đùa rằng nhà xuất bản khó duyệt thêm sách TDD gắn với một ngôn ngữ duy nhất, rồi ám chỉ tên một cuốn sách nổi tiếng bằng cách nói tên ấy bắt đầu bằng “Brain” và kết thúc bằng một từ tục. Ông cũng kể từng làm TDD bằng COBOL với COBOLUnit vào giữa những năm 2000 rồi mời độc giả tiếp tục chia sẻ cách thực hành ở ngôn ngữ khác. Đây là lý do, lời đùa và giai thoại của tác giả, không phải bằng chứng rằng công cụ TDD ở mọi ngôn ngữ đều tương đương.

Hình P-3 mở phần “vì sao TDD” bằng một câu đùa về việc làm theo lời khuyên “viết test đỏ rồi chỉ thêm lượng code tối thiểu để xanh” một cách máy móc, như thể ta định lái xe qua cây cầu còn chưa xây xong. Hình minh họa sắc thái phản biện quanh TDD; nó không biến “code tối thiểu” thành lời khuyên bỏ qua thiết kế hoặc an toàn.

Tên “Chương 0” vừa gợi cách nhiều ngôn ngữ đánh chỉ số từ 0 (chú thích của sách nêu Lua là ngoại lệ đáng kể), vừa báo rằng phần này chuẩn bị cho hành trình ở Chương 1. Để giải thích vì sao số 0 từng gây tranh cãi, tác giả dẫn lại câu chuyện lịch sử về sự dè dặt với khái niệm “không có gì” trong triết học phương Tây; ông dùng nó như phép so sánh tu từ cho sự dè dặt trước TDD, chứ không cho rằng hai câu chuyện có cùng nguyên nhân hay bằng chứng. Người đọc có thể cho rằng viết test trước là rườm rà, chỉ hợp lý thuyết, hoặc viết test sau cũng hiệu quả bằng hay hơn. Tác giả cũng nhắc lời khuyên của Carol Schumacher rằng người viết cần đưa cho độc giả những dấu hiệu giúp họ hiểu điều mình muốn nói. Chương 0 làm đúng vai trò định hướng ấy: tách phần chuẩn bị khỏi hành trình kỹ thuật ở Chương 1, rồi giải thích ta cần biết gì và nên kỳ vọng điều gì; đánh số từ 0 là cách dẫn nhập có chủ ý, không phải một định nghĩa kỹ thuật của TDD.

## Chọn đường đọc phù hợp với mục tiêu

Sách hướng đến nhiều mức kinh nghiệm, từ người đang học viết chương trình đầu tiên đến developer dày dạn và kiến trúc sư. Nhưng đây không phải sách dạy nhập môn ngôn ngữ: người đọc cần biết đọc và viết code bằng ít nhất một trong ba ngôn ngữ. Sách cũng giả định bạn có máy tính và Internet, cài được công cụ, dùng được shell, trình duyệt và trình soạn thảo, rồi chạy được chương trình “Hello World”. Tác giả lưu ý cơ hội tiếp cận máy tính và phần mềm không đồng đều, cùng những rào cản do khuyết tật hoặc khả năng sử dụng; ông dùng văn xuôi trực tiếp, alt text cho hình và cung cấp code trên GitHub để nhiều người có thể theo học hơn.

Figure P-2 gợi ý chọn lộ trình theo mục tiêu, thay vì bắt buộc đọc cả ba ngôn ngữ cùng lúc:

| Lộ trình | Khi nào phù hợp | Cách đi |
| --- | --- | --- |
| Một ngôn ngữ | Muốn tập trung vào Go, còn hoài nghi TDD trong một ngôn ngữ cụ thể, hoặc học tốt hơn khi chỉ xử lý một thứ. | Theo một đường trong sơ đồ; nếu bắt đầu bằng Go, bỏ qua phần JavaScript/Python ở lượt đầu rồi quay lại sau. |
| Hai ngôn ngữ trước | Muốn so sánh cùng một bài toán, cần để dành ngôn ngữ chưa vững, hoặc có thể theo dõi hai nhánh nhưng không phải ba. | Go + Python để đối chiếu ngôn ngữ tĩnh/động với stack gọn; Go + JavaScript để so sánh cách tổ chức code và chấp nhận khác biệt stack; JavaScript + Python để đối chiếu hai ngôn ngữ động. Sau đó đọc lượt riêng cho ngôn ngữ thứ ba. |
| Cả ba cùng lúc | Muốn nhìn rõ điểm chung/khác, đã biết cả ba ngôn ngữ nhưng chưa thực hành TDD, và không bị quá tải khi chuyển nhánh. | Đi theo cả ba đường trong sơ đồ; tác giả khuyên chỉ chọn cách này nếu bạn có thể viết code ở cả ba mà vẫn theo kịp. |

Trong phần lớn chương, sách trình bày ý tưởng dùng chung trước rồi mới đi vào đoạn code riêng cho Go, JavaScript và Python; chương 5–7 lần lượt dành riêng cho module của từng ngôn ngữ. Sơ đồ gom chương 0–3 vào phần bắt đầu, chương 4–7 vào modularization, chương 8–11 vào tính năng và redesign, rồi chương 12–14 vào hoàn thiện, thứ tự test, CI và retrospective. Đọc lại ngôn ngữ thứ hai hoặc thứ ba thường nhanh hơn, nhưng vẫn cần để ý những khác biệt riêng của từng ngôn ngữ.

Chương 0 cũng cho thấy cách tác giả giữ trọng tâm ở ý tưởng TDD thay vì API của một test framework. Phần JavaScript không chọn Jasmine, Mocha hay Jest; sách dùng package `assert` của npm và một lớp nhỏ để tổ chức test. Đây là lựa chọn sư phạm để người đọc chú ý tới nhịp viết test và code, không phải khuyến nghị tránh framework trong dự án thực tế. Khi chuyển ý tưởng sang Go, hãy dùng cách chạy test phù hợp với Go; các quy tắc về test trước, phản hồi và thay đổi nhỏ mới là phần có thể chuyển giữa ngôn ngữ. Hướng dẫn setup Go 1.17 trong sách được ghi riêng ở [bài về module, dependency và workspace](/vi/notes/go/modules-dependencies-and-workspaces/).

**TDD hướng tới thiết kế, không chỉ kiểm tra code đã viết.** Siddiqui định nghĩa TDD là kỹ thuật thiết kế và tổ chức code; test là phương tiện dẫn dắt những thay đổi và tạo thêm bằng chứng hồi quy. Trong ví dụ này, test hỗn hợp USD/EUR buộc ta nói rõ hướng đổi và kết quả mà bên gọi cần trước khi chọn cấu trúc. Một test xanh vẫn chỉ hỗ trợ những hành vi được mô tả và assert.

Đằng sau kỹ thuật này là ba niềm tin mà tác giả nêu: đơn giản là tối đa hóa lượng việc không cần làm; sự rõ ràng đáng ưu tiên hơn vẻ khéo léo; và code gọn, không rối là một phần quan trọng của công việc tốt. Ông xem TDD như kỹ năng phải học, chứ không phải năng khiếu có sẵn. Phần lời tựa nêu những niềm tin này làm nền, còn phần lớn cuốn sách dành cho cách thực hành.

Siddiqui nêu vài cách nhìn vào độ đơn giản: số dòng code trên mỗi feature, cyclomatic complexity, số side effect, thời gian chạy hoặc bộ nhớ. Đây là các thước đo khác nhau, không gộp thành một điểm; ít dòng hơn tự nó không chứng minh code dễ hiểu hơn. Ông cũng bác bỏ lời hứa TDD sẽ giảm một nửa thời gian, lượng code hay số lỗi. Lập luận hẹp hơn là yêu cầu viết test đỏ trước khiến code “phòng khi cần” khó biện minh; nếu chưa thể viết test tốt, chính yêu cầu có thể chưa đủ rõ. Đây là cơ chế kỷ luật mà tác giả nêu, không phải kết quả benchmark cho mọi dự án.

Tác giả nối sự tự tin với tính đều đặn và khả năng dự đoán, không chỉ với tổng kết quả cuối cùng: nếu một cửa hàng tính thiếu tiền hôm nay rồi tính thừa đúng khoản đó ngày mai, tổng hai ngày có thể cân bằng nhưng trải nghiệm vẫn khó tin cậy. Mỗi test mới thử hệ thống ở một đường đi trước đó chưa được kiểm tra; theo lập luận của ông, bộ test tích lũy giúp phát hiện hồi quy khi code lớn dần. Điều này chỉ đúng với những hành vi test thật sự mô tả và kiểm tra, không bảo đảm mọi thay đổi đều an toàn.

## Đặt yêu cầu thành kết quả có thể quan sát

Trước khi chọn cấu trúc, ta viết ra những gì bên gọi cần nhận được. Trong ví dụ, USD và EUR đều biểu diễn số tiền bằng đơn vị nhỏ nhất là cent; 500 nghĩa là 5,00 USD và 1.000 nghĩa là 10,00 EUR. Ta chỉ dùng tỷ giá mà phép đổi ra số cent nguyên, để chưa phải chọn chính sách làm tròn.

| Nội dung danh mục | Tỷ giá có hướng | Đơn vị kết quả | Kết quả |
| --- | --- | --- | --- |
| Rỗng | Không cần | USD | 0 USD |
| 5 USD + 10 USD | Không cần | USD | 15 USD |
| 5 USD + 10 EUR | EUR → USD = 6/5 | USD | 17 USD |
| 5 USD + 10 EUR | EUR → USD = 5/4 | USD | 17,50 USD |
| 5 USD + 10 EUR | Không có EUR → USD | USD | Lỗi thiếu tỷ giá |
| 1 USD + 1.100 KRW | USD → KRW = 1.100 | KRW | 2.200 KRW |

Tỷ giá 6/5 có nghĩa là **mỗi đơn vị EUR nguồn đổi thành 6/5 đơn vị USD đích**. Hướng của cặp tiền là một phần của dữ liệu: có EUR → USD không suy ra rằng USD → EUR phải là nghịch đảo chính xác. Nếu đánh giá cùng danh mục bằng EUR, service cần các tỷ giá theo hướng về EUR; loại tiền đích do bên gọi chọn. Nếu không có tỷ giá cho đúng cặp cần dùng, service phải báo lỗi thay vì âm thầm cộng các số khác đơn vị. Ngay cả khi hai đồng tiền được neo với nhau, mỗi cặp vẫn là một quan hệ riêng: không gộp hay suy ra cặp ngược chỉ vì tỷ giá thường cố định. Một số cặp có thể không có tỷ giá vì một đồng tiền không chuyển đổi được; đây là trường hợp nghiệp vụ cần được biểu diễn rõ, không phải lý do để tự cộng hai số khác đơn vị.

Danh sách tính năng trong Chương 1 còn có nhân 5 USD × 2, nhân 10 EUR × 2, chia 4.002 KRW cho 4, và hai yêu cầu đổi tiền được thể hiện trong bảng. Mỗi mục là một hành vi riêng có thể triển khai theo lát cắt. Kết quả 1.000,5 KRW trong sách khiến ví dụ Go đổi số tiền từ `int` sang `float64`; đó là bài học về biểu diễn số trong bài [tràn số và floating point](/vi/notes/go/numbers-overflow-and-floating-point/), không phải khẳng định rằng `float64` lưu tiền chính xác.

Đầu Chương 2, tác giả đặt câu hỏi liệu chu kỳ red–green–refactor vừa làm có vẻ chậm hay không. Câu trả lời của ông không phải “TDD luôn nhanh”: nhịp này không ép ta đi chậm hay chạy nhanh, mà hướng tới tốc độ người viết có thể làm chủ — tăng tốc khi đã rõ đường đi, chậm lại khi cần phản hồi kỹ hơn. Chương mới bắt đầu bằng feature kế tiếp, `10 EUR × 2`, để kiểm tra xem kết quả xanh đầu tiên có khái quát hóa hay đang chỉ khớp với 5 USD.

Struct giữ dữ liệu không cần quyết định cách quy đổi:

~~~go
type Money struct {
	MinorUnits int64
	Currency   string
}

type Portfolio struct {
	Items []Money
}
~~~

`Money` mô tả một khoản tiền; `Portfolio` giữ danh sách các khoản tiền. Ta không thêm phép tính hay method nghiệp vụ vào hai kiểu này. Phép cộng, đổi đơn vị, kiểm tra tỷ giá và tạo kết quả thuộc service. Đây là cách áp dụng TDD theo quy tắc kiến trúc của dự án, không phải yêu cầu của ngôn ngữ Go.

## Từ phép tính một khoản tiền đến danh mục

Ở cuối Chương 2, chương trình đã biết nhân và chia một khoản `Money`. Tính năng kế tiếp đổi câu hỏi: **5 USD cộng 10 EUR bằng bao nhiêu USD?** Nếu một EUR đổi được 1,2 USD, kết quả là 17 USD. Còn 1 EUR cộng 1 EUR vẫn là 2 EUR. Hai phép cộng trông giống nhau, nhưng phép thứ nhất cần đổi đơn vị trước khi cộng; cộng thẳng các con số 5 và 10 sẽ sai vì chúng đang biểu diễn hai loại tiền khác nhau.

Khi bên gọi cần gom nhiều khoản thành một kết quả, khái niệm mới không còn là một `Money` riêng lẻ. Sách đặt tên tập hợp đó là `Portfolio` — danh mục các khoản nắm giữ — rồi dùng động từ `add` và `evaluate` để tìm những thao tác mà bên gọi cần. Tên này nảy ra từ bài toán cụ thể; nó không khẳng định mọi hệ thống tài chính đều phải có đúng một kiểu `Portfolio` như vậy. Bài toán mới còn yêu cầu có thể đánh giá danh mục bằng một loại tiền đích bất kỳ, miễn là có đủ tỷ giá cần thiết.

Sách chưa giải quyết tất cả việc đó trong test đầu tiên. Nó bắt đầu bằng hai khoản USD cùng đơn vị: 5 USD + 10 USD = 15 USD. Lát cắt này cô lập việc gom và cộng số tiền; nó chưa cần bảng tỷ giá, chưa nói cách làm tròn, và chưa chứng minh xử lý danh mục nhiều loại tiền. Chọn một bước nhỏ không làm biến mất yêu cầu đổi tiền: yêu cầu ấy vẫn còn trên danh sách để dẫn dắt test kế tiếp.

Trong danh sách tính năng đầu chương, sách cũng gạch các phép nhân và chia riêng lẻ như những bước đã qua để chuyển trọng tâm sang `Portfolio`. Đó là cách tổ chức bài tập đang học, không phải luật xóa mọi test cũ khi thêm abstraction. Với sản phẩm thật, chỉ bỏ test khi hành vi đó không còn được hứa hẹn hoặc assertion của nó thật sự dư thừa; giữ lại các case độc lập vẫn bảo vệ hành vi mà bên gọi cần.

Với quy ước của repo này, `Portfolio` vẫn chỉ là nơi chứa dữ liệu. Ta không chép nguyên API có method `Add` và `Evaluate` trên kiểu của sách; test gọi service và kiểm tra kết quả mà bên gọi nhận được. Sự thay đổi này giữ nguyên ý tưởng của bài tập — tập hợp nhiều khoản để tính một tổng — nhưng đặt phép tính và chính sách ở đúng tầng ứng dụng.

## Chu kỳ đầu: cộng hai khoản cùng loại tiền

Ta bắt đầu với lát cắt nhỏ nhất có ích: đánh giá một danh mục chỉ có USD. Test gọi điểm vào của service và kiểm tra số tiền trả về, không hỏi service đã dùng vòng lặp hay hàm phụ trợ nào.

~~~go
func TestEvaluateAddsSameCurrency(t *testing.T) {
	service := NewPortfolioService()
	portfolio := Portfolio{Items: []Money{
		{MinorUnits: 500, Currency: "USD"},
		{MinorUnits: 1_000, Currency: "USD"},
	}}

	got, err := service.Evaluate(context.Background(), portfolio, "USD")
	want := Money{MinorUnits: 1_500, Currency: "USD"}

	if err != nil {
		t.Fatalf("Evaluate() error = %v, want nil", err)
	}
	if got != want {
		t.Fatalf("Evaluate() = %+v, want %+v", got, want)
	}
}
~~~

Lúc đầu test có thể chưa biên dịch vì `PortfolioService` hoặc `Evaluate` chưa tồn tại. Đó vẫn là một trạng thái đỏ hợp lệ nếu lỗi chỉ ra đúng chức năng còn thiếu. Khi test đã gọi được service, chạy lại và xác nhận nó thất bại vì kết quả chưa đúng. Lỗi do gõ sai test, thiếu import hoặc phần chuẩn bị hỏng không chứng minh yêu cầu đã được diễn đạt đúng.

Sách làm lộ code theo vài nấc nhỏ: test ban đầu chưa biên dịch vì `Portfolio` chưa tồn tại; khi kiểu và hai thao tác đã có, một bản cài đặt tạm trả đúng 15 USD giúp test chuyển xanh. Hằng số ấy chỉ là cách ngắn nhất để nhận phản hồi cho đúng case vừa viết, không phải phép tính tổng quát. Sau đó tác giả thay hằng số bằng vòng lặp cộng các khoản trong danh mục. Test lại báo tổng bằng 0 vì thao tác thêm tiền vẫn chưa lưu gì; sửa bước thêm để đưa khoản vào danh sách thì test mới xanh. Nhìn riêng từng lỗi, ta biết phần còn thiếu là khả năng cộng dồn hay khả năng giữ các khoản đầu vào.

Trong ví dụ của note này, test tạo `Portfolio{Items: ...}` trực tiếp và gọi `PortfolioService.Evaluate`; đoạn service bên dưới là trạng thái đã hoàn thiện cho lát cắt USD + USD. Vì thế code không có method `Add` trên model, và cũng không trình bày hằng số 15 như implementation. Đây là bản chuyển ý tưởng sang ranh giới plain-data/service của repo, còn chuỗi stub → vòng lặp → lưu phần tử ở trên mô tả cách sách tìm ra phần code cần thiết.

### Cùng một test đầu tiên, ba môi trường khác nhau

Trong sách, hành vi đầu tiên là nhân 5 USD với 2 và nhận 10 USD. Cùng yêu cầu đó được viết theo quy ước test của từng ngôn ngữ:

| Ngôn ngữ | Cách test được viết | Cách chạy trong ví dụ | Lỗi ban đầu khi `Dollar` chưa tồn tại |
| --- | --- | --- | --- |
| Go | Hàm `TestMultiplication(t *testing.T)` kiểm tra `tenner.amount` | Từ thư mục module: `go test -v .` | Compiler báo `undefined: Dollar`, sau đó `build failed` |
| JavaScript | `assert.strictEqual(tenner.amount, 10)` | `node js/test_money.js` | `ReferenceError: Dollar is not defined` |
| Python | `unittest.TestCase`, method tên `test_multiplication` và `assertEqual` | `python3 py/test_money.py -v` | `NameError: name 'Dollar' is not defined` |

Lệnh `go test -v .` chạy package hiện tại; `go test -v ./...` chạy package hiện tại cùng các package bên dưới. `-v` bật output chi tiết. Ba dấu chấm trong `./...` là cú pháp thật của mẫu package Go và phải gõ nguyên dạng; phần chú thích của sách cũng nêu `go fmt ./...` làm ví dụ tương tự. Những lỗi trên đều chỉ ra khái niệm sản phẩm còn thiếu, dù Go dừng ở bước biên dịch còn JavaScript và Python báo lỗi lúc chạy. Nếu runner không tìm thấy test hoặc lệnh được chạy sai thư mục thì đó là lỗi setup, chưa phải tín hiệu đỏ về hành vi. Ví dụ Go của note này dùng service thay cho method `Dollar.Times` trong sách để giữ model chỉ chứa dữ liệu; hợp đồng “5 USD nhân 2 thành 10 USD” vẫn là điều test phải diễn đạt.

Để đưa lát cắt này sang xanh, service chỉ cần cộng các khoản mà test đang cho cùng đơn vị:

~~~go
type PortfolioService struct{}

func NewPortfolioService() PortfolioService {
	return PortfolioService{}
}

func (PortfolioService) Evaluate(
	_ context.Context,
	portfolio Portfolio,
	target string,
) (Money, error) {
	total := int64(0)
	for _, item := range portfolio.Items {
		total += item.MinorUnits
	}
	return Money{MinorUnits: total, Currency: target}, nil
}
~~~

Implementation này đủ cho test USD + USD; nó chưa giải quyết tiền khác loại. Ta chưa nên gọi nó là bộ tính danh mục hoàn chỉnh. Ý nghĩa của xanh luôn gắn với tập hành vi mà test hiện tại kiểm tra.

### Cùng một hành vi, ba cách biểu diễn

Sách giữ nguyên hợp đồng “cộng các khoản cùng loại tiền rồi trả một `Money`” khi chuyển qua ba ngôn ngữ. Go duyệt danh sách và cộng dồn amount; JavaScript ánh xạ từng object sang amount rồi dùng `reduce`, còn `Portfolio` khởi tạo danh sách trong constructor và thao tác thêm nhận nhiều đối số bằng rest parameter; Python dùng `map` để lấy amount và `functools.reduce` cùng `operator.add` để gộp chúng. Cú pháp khác nhau, nhưng không cách nào trong bước này đổi tiền giữa USD và EUR.

### Danh mục rỗng cần giá trị khởi đầu

Ở Python, `reduce` trên một danh sách rỗng mà không có giá trị ban đầu sẽ báo lỗi. Trạng thái rỗng xuất hiện vì `add` vẫn chưa làm gì, nên tác giả tách ra hai thiếu sót: `add` phải lưu các khoản được truyền vào, còn phép cộng dồn phải có điểm bắt đầu hợp lệ khi chưa có khoản nào. Ông sửa `add` để nối các khoản vào danh sách và đưa `0` làm giá trị đầu cho `reduce`; bộ test lại xanh. Số 0 là phần tử trung hòa của phép cộng: cộng dồn từ 0 cho cùng kết quả dù danh sách có hai khoản hay không có khoản nào.

Đoạn Go trong note dùng vòng lặp với `total := int64(0)`, nên cũng có kết quả 0 cho danh sách rỗng. Để nói rõ hợp đồng này ở tầng mà bên gọi sử dụng, ta có thể kiểm tra nó trực tiếp qua service:

~~~go
func TestEvaluateEmptyPortfolioReturnsZeroInTargetCurrency(t *testing.T) {
	service := NewPortfolioService()
	got, err := service.Evaluate(context.Background(), Portfolio{}, "USD")
	want := Money{MinorUnits: 0, Currency: "USD"}

	if err != nil {
		t.Fatalf("Evaluate() error = %v, want nil", err)
	}
	if got != want {
		t.Fatalf("Evaluate() = %+v, want %+v", got, want)
	}
}
~~~

Trong sách, test cộng hai khoản gặp trạng thái rỗng vì thao tác `Add` tạm thời là no-op; nó chưa có một test riêng chỉ hỏi kết quả của danh mục rỗng. Test minh họa ở đây biến lựa chọn “danh mục rỗng có tổng bằng 0” thành một hợp đồng tường minh của service. Nếu nghiệp vụ của một hệ thống khác cấm danh mục rỗng, đó là chính sách khác và cần biểu diễn bằng lỗi thay vì mặc nhiên áp dụng kết quả này.

Ở bảng “Where We Are” cuối chương, sách đánh dấu xong việc cộng hai khoản cùng loại tiền. Các yêu cầu 5 USD + 10 EUR = 17 USD và 1 USD + 1.100 KRW = 2.200 KRW vẫn còn; danh mục còn cần xử lý loại tiền của từng khoản và loại tiền đích. Như vậy, bước xanh đã hoàn tất một phần nhỏ nhưng abstraction `Portfolio` chưa được xem là hoàn chỉnh.

Sách cũng ghi nhận code của ví dụ đã dài khoảng 50–75 dòng trong một file, vượt quá phần nội dung dễ theo dõi trên một màn hình; tác giả xem việc tách test khỏi code sản phẩm là điểm khởi đầu hợp lý. Con số đó là nhận xét về ví dụ của sách, không phải ngưỡng độ dài cho mọi file. Chương 4 bắt đầu bằng việc xem lại ranh giới giữa test code và production code trước khi thêm feature tiếp theo; phần chi tiết ấy thuộc tranche đọc kế tiếp.

Sau khi bài cộng cùng loại tiền xanh, sách chạy `git add .` rồi `git commit -m "feat: addition feature for Moneys in the same currency done"`; commit này nằm trong repo local và snapshot ví dụ ở branch `chap03`. Lệnh commit không tự đẩy thay đổi lên remote. Khi áp dụng trong repo của mình, hãy kiểm tra phần được stage trước vì `git add .` có thể đưa mọi thay đổi trong thư mục vào commit. Ở đây ta chỉ ghi lại thao tác của sách, không chạy lệnh Git.

Trong ví dụ nhân tiền ở sách, Go đi từng bước từ kiểu `Dollar` chưa tồn tại, tới field `amount`, rồi tới method `Times`; mỗi lỗi biên dịch chỉ ra phần còn thiếu tiếp theo. Để test đầu tiên xanh, method tạm trả về đúng `Dollar{amount: 10}` cho đầu vào 5 × 2. Đây là bước trung gian cố ý chỉ đáp ứng một case, không phải thuật toán nhân tiền. Một test với đầu vào khác phải buộc code khái quát hóa. Ví dụ service trong note này đi theo lát cắt cộng danh mục, nên implementation tương ứng được viết cho hành vi đang kiểm tra thay vì chép nguyên API của sách.

### Refactor khi test vẫn xanh

Sách không xem việc test qua nhờ trả về hằng số `10` là điểm kết thúc. Cảm giác không yên tâm với con số bị hardcode là tín hiệu để dọn code sau khi đã có test xanh. Có hai mối nối đang bị lặp: test và code cùng gắn với đúng ví dụ `5 × 2`; đồng thời kết quả `10` được ghi riêng ở cả hai nơi. Nếu đổi test sang `10 × 2 = 20`, ta phải sửa cả kỳ vọng lẫn cách cài đặt. Mối phụ thuộc giữa hai đoạn code khiến một thay đổi có thể bị bỏ sót ở một phía.

Bước dọn đầu tiên thay `10` trong implementation bằng `5 * 2`. Test vẫn xanh, nhưng biểu thức cho thấy các con số thật ra đại diện cho hai dữ liệu đã có: số tiền ban đầu và hệ số nhân. Thay tiếp chúng bằng `d.amount * multiplier` thì phép nhân tổng quát xuất hiện mà không đổi test hay kết quả. Sách thực hiện cùng phép thay thế trong JavaScript và Python. Vì đầu ra khẳng định không đổi trong mỗi bước, đây là refactor; nếu expected value đổi vì yêu cầu đổi, đó là behavior mới và cần một test mô tả trước.

Tác giả dẫn nhận xét của Kent Beck để nối duplication với một vấn đề sâu hơn: đôi khi phần code lặp là dấu hiệu abstraction còn thiếu hoặc hai phần đang phụ thuộc quá chặt. Điều đó không có nghĩa mọi đoạn chữ giống nhau đều phải gom thành hàm. Ở ví dụ này, sự lặp cụ thể buộc test và implementation phải cùng biết một phép tính duy nhất; việc thay literal bằng dữ liệu có ý nghĩa gỡ đúng mối nối ấy. Ví dụ sách đặt phép nhân trên `Dollar`, còn phần code của bài này giữ phép tính trong service để model vẫn chỉ chứa dữ liệu.

Trang Go cũng so sánh struct literal có thứ tự như `Dollar{d.amount * multiplier}` với dạng ghi tên field như `Dollar{amount: d.amount * multiplier}`. Go cho phép cả hai: dạng không ghi khóa phải liệt kê đủ field theo đúng thứ tự khai báo; dạng có khóa gắn giá trị với tên field và có thể bỏ qua field để nhận zero value. Chọn một kiểu nhất quán giúp người đọc nhận ra ngay giá trị đang gán cho field nào; với struct nhiều field hoặc API bên ngoài package, tên field còn tránh lệ thuộc vào thứ tự khai báo. [Go Language Specification: composite literals](https://go.dev/ref/spec#Composite_literals) mô tả các quy tắc này.

### Commit sau một lát cắt đã xanh

Sau khi hoàn tất feature đầu tiên và test vẫn xanh, sách tạo một commit local làm mốc quay lại. Ví dụ dùng `git add .` rồi `git commit -m "feat: first green test"`; thông điệp ngắn, một dòng và mô tả thay đổi. Commit lưu trạng thái trong repository local (`.git`), nên tự nó chưa cập nhật GitHub. Sách để việc push lên remote tới Chương 13.

Mã nguồn minh họa của mỗi chương được đặt trên một branch riêng, chẳng hạn `chap01`. Đây là cách sách tổ chức các trạng thái mẫu theo chương; không phải quy tắc rằng mọi feature trong dự án thật đều cần một branch riêng.

`git add .` có thể đưa thay đổi trong phạm vi thư mục hiện tại vào staging, gồm cả tệp mới, tệp sửa và tệp xóa. Trong một repository đang có nhiều việc dở dang, hãy xem `git status` và `git diff --cached` trước khi commit, hoặc stage các đường dẫn cụ thể; ví dụ trong sách giả định một thư mục bài tập sạch. [Tài liệu `git add`](https://git-scm.com/docs/git-add) giải thích staging, còn [tài liệu `git push`](https://git-scm.com/docs/git-push) mô tả bước gửi commit lên remote. Các lệnh này là nội dung được sách hướng dẫn, không có lệnh nào được chạy trong phiên biên tập notes này.

Ở bảng “Where We Are” trang 57, sách đánh dấu xong đúng feature `5 USD × 2 = 10 USD`; nhân EUR, chia KRW và hai phép cộng/đổi tiền vẫn còn trong danh sách. Một chu kỳ xanh hoàn tất một lát cắt, không có nghĩa toàn bộ bài toán tiền đã xong.

Khởi tạo total bằng 0 cũng quyết định trường hợp danh mục rỗng: vòng lặp không chạy, service trả 0 theo đơn vị đích. Số 0 là phần tử trung hòa của phép cộng. Nếu dùng phép gộp danh sách, ta cũng cần cung cấp giá trị bắt đầu tương đương; nếu không, danh sách rỗng có thể trở thành lỗi ngoài ý muốn.

## Yêu cầu mới làm test đỏ trở lại

Giờ yêu cầu thay đổi: bên gọi cần đánh giá cả 5 USD lẫn 10 EUR sang USD. Ta thêm một test trước khi viết quy đổi. Tỷ giá được cung cấp cho service qua một cổng nhỏ; trong test, `testRates` là fake tra cứu theo cặp có thứ tự (from, to).

~~~go
func TestEvaluateConvertsUsingDirectedRate(t *testing.T) {
	service := NewPortfolioService(testRates{
		ratePair{from: "EUR", to: "USD"}: ExchangeRate{
			From:        "EUR",
			To:          "USD",
			Numerator:   6,
			Denominator: 5,
		},
	})
	portfolio := Portfolio{Items: []Money{
		{MinorUnits: 500, Currency: "USD"},
		{MinorUnits: 1_000, Currency: "EUR"},
	}}

	got, err := service.Evaluate(context.Background(), portfolio, "USD")
	want := Money{MinorUnits: 1_700, Currency: "USD"}

	if err != nil {
		t.Fatalf("Evaluate() error = %v, want nil", err)
	}
	if got != want {
		t.Fatalf("Evaluate() = %+v, want %+v", got, want)
	}
}
~~~

Với code cũ, kết quả là 1.500 cent: nó cộng 500 với 1.000 mà chưa đổi EUR sang USD. Test đỏ vì hành vi còn thiếu, đúng điều ta muốn phát hiện. Sau khi thêm quy đổi, đường tính phải giữ nguyên khoản USD, tìm tỷ giá EUR → USD cho khoản EUR, đổi 1.000 cent thành 1.200 cent rồi cộng thành 1.700 cent.

### Lát xanh đầu tiên chưa phải thiết kế xong

Trong ví dụ Go, sách cho test xanh bằng cách giữ nguyên amount khi tiền đã cùng loại, còn mọi trường hợp khác đều nhân với `1.2`. Cách làm đó chỉ tạm đủ cho test EUR → USD vừa viết. Ngay sau đó, tác giả chỉ ra ba việc chưa ổn: tỷ giá còn hard-code, phép đổi chưa tra cứu theo cả hai đồng tiền, và tỷ giá chưa thể thay đổi. Chương xử lý việc đầu tiên bằng cách đặt `1.2` vào một biến có tên; hai yêu cầu còn lại vẫn nằm trong danh sách việc cần làm. Một test xanh vì thế chứng minh lát cắt hiện tại, không chứng minh quy tắc đổi tiền đã tổng quát.

Bản Go ở đây giữ cùng hành vi nhưng đưa quyết định vào `PortfolioService` và nhận tỷ giá qua `RateProvider`; nó dùng cặp có hướng thay vì nhân mọi loại tiền lạ với cùng một hằng số. Nếu không có đúng cặp, service trả lỗi `ErrRateNotFound`. Cách này vừa giữ `Money`, `Portfolio` và `ExchangeRate` là dữ liệu thuần, vừa làm rõ giới hạn mà ví dụ ban đầu chưa xử lý. Ở checkpoint trang 135, sách đánh dấu xong riêng phép đổi EUR → USD này, còn phép đổi USD → KRW, tra tỷ giá theo cả cặp `(from, to)` và thay đổi tỷ giá vẫn là việc tiếp theo. Phần tổng kết của trang hai lần ghi USD → EUR, nhưng test, đoạn code và thông điệp commit đều cho thấy EUR → USD; vì vậy note giữ hướng theo hành vi có bằng chứng rõ hơn.

Cấu trúc service làm rõ nơi thuộc về mỗi quyết định. `ExchangeRate` chỉ là dữ liệu. `RateProvider` diễn tả chức năng mà service cần; hệ thống thật có thể kết nối nó với cấu hình hoặc nguồn tỷ giá, còn test cung cấp fake. Interface ở đây có một người dùng cụ thể là service, thay vì được tạo chỉ để mọi kiểu đều có interface.

~~~go
type ExchangeRate struct {
	From        string
	To          string
	Numerator   int64
	Denominator int64
}

type RateProvider interface {
	Lookup(ctx context.Context, from, to string) (ExchangeRate, error)
}

type PortfolioService struct {
	rates RateProvider
}

func NewPortfolioService(rates RateProvider) PortfolioService {
	return PortfolioService{rates: rates}
}
~~~

Service cần dùng đúng tỷ giá có hướng. Một cách cài đặt tập trung quy tắc có thể viết như sau:

~~~go
var (
	ErrRateNotFound              = errors.New("exchange rate not found")
	ErrRateProviderNotConfigured = errors.New("rate provider is not configured")
	ErrInvalidRate               = errors.New("invalid exchange rate")
	ErrFractionalMinorUnit       = errors.New("conversion requires a rounding policy")
)

func (s PortfolioService) Evaluate(
	ctx context.Context,
	portfolio Portfolio,
	target string,
) (Money, error) {
	total := int64(0)

	for _, item := range portfolio.Items {
		converted := item.MinorUnits
		if item.Currency != target {
			if s.rates == nil {
				return Money{}, ErrRateProviderNotConfigured
			}
			rate, err := s.rates.Lookup(ctx, item.Currency, target)
			if err != nil {
				return Money{}, fmt.Errorf(
					"lookup rate %s to %s: %w",
					item.Currency,
					target,
					err,
				)
			}
			if rate.From != item.Currency ||
				rate.To != target ||
				rate.Numerator <= 0 ||
				rate.Denominator <= 0 {
				return Money{}, ErrInvalidRate
			}

			product := item.MinorUnits * rate.Numerator
			if product%rate.Denominator != 0 {
				return Money{}, ErrFractionalMinorUnit
			}
			converted = product / rate.Denominator
		}
		total += converted
	}

	return Money{MinorUnits: total, Currency: target}, nil
}
~~~

Mỗi vòng lặp chỉ đổi khoản tiền khi loại tiền khác target; khoản cùng đơn vị được giữ nguyên. Lỗi tra cứu được trả về cùng ngữ cảnh và vẫn có thể nhận diện bằng `errors.Is`, nhờ `%w`. Tỷ giá phải khớp chính xác cặp được yêu cầu. Mẫu từ chối phép đổi tạo ra phần lẻ của cent thay vì âm thầm cắt bỏ phần dư hoặc tự chọn cách làm tròn.

Chương 9 bổ sung test `1 USD + 1.100 KRW = 2.200 KRW`. Cách cài đặt chỉ có `eurToUsd = 1.2` áp nhầm tỷ giá EUR → USD cho USD → KRW, nên tổng thành 1.101,2 KRW thay vì 2.200. Test đỏ buộc chương trình tra theo cả tiền nguồn và tiền đích; sách dùng bảng map để tổng quát hóa đúng phần dữ liệu còn thiếu, chứ test không yêu cầu một kiểu container hay interface cụ thể. Khi tạm bỏ các entry khỏi map, Go lấy zero value cho rate thiếu; bài [interface phía dùng và lắp dependency](/vi/notes/go/consumer-interfaces-and-dependency-wiring/) so sánh rõ kết quả map thiếu giữa Go, JavaScript và Python. Ở đây `RateProvider` trả lỗi rõ cho cặp không tồn tại, thay vì để phép nhân với zero trông như một kết quả hợp lệ. Khi map được điền đủ, hai phép cộng đổi tiền đều xanh; trạng thái ở trang 144 nói chương trình xử lý được nhiều loại tiền miễn là đã biết rate cần dùng. Thiếu rate vẫn chưa có cách báo lỗi tốt trong ví dụ—đó là việc sách để sang Chương 10—nên không suy rộng lời hứa “arbitrary currencies” thành khả năng đổi mọi cặp dù không có dữ liệu.

### Cuối Chương 9, hai yêu cầu vẫn còn

Checklist cuối chương đánh dấu hoàn thành các phép nhân USD/EUR, phép chia KRW, cộng hai khoản USD, tách test khỏi production, bỏ test dư, hai ví dụ cộng tiền khác loại (`5 USD + 10 EUR = 17 USD` và `1 USD + 1.100 KRW = 2.200 KRW`), cùng việc chọn tỷ giá theo cặp `(from, to)`. Còn lại đúng hai mục: cải thiện lỗi khi chưa có tỷ giá và cho phép thay đổi tỷ giá. Nói cách khác, Chương 9 đã giải quyết việc tìm đúng tỷ giá cho một cặp có sẵn; nó chưa hoàn thiện cách báo lỗi khi thiếu cặp hay cho phép cập nhật rate. `ErrRateNotFound` và test đổi tỷ giá 6/5 thành 5/4 trong phần minh họa này là phần chuyển ý tưởng sang service Go, không phải trạng thái mà ví dụ gốc trong sách đã đạt ở checkpoint này. Trang sách nhắc code chương nằm trên branch `chap09` của repository nguồn; đó chỉ là mốc tham khảo cho ví dụ.

Đây là đoạn code giảng giải cho các giá trị nhỏ, không phải thư viện tiền tệ dùng trực tiếp trong sổ cái. Nó giả định số tiền không âm, các phép nhân và tổng không tràn `int64`, USD và EUR cùng có hai chữ số thập phân, và tỷ lệ trong ví dụ đổi ra cent nguyên. Hệ thống thật phải xác định số chữ số thập phân theo từng loại tiền, xử lý tràn số, cách làm tròn, thời điểm hiệu lực và nguồn tỷ giá. Những quyết định đó thuộc chính sách nghiệp vụ cần test riêng.

## Chương 11: test mới làm lộ hợp đồng của dependency

Ở đầu chương này, sách quay lại phép đổi tiền sau khi yêu cầu báo lỗi thiếu rate vừa được làm rõ. Test đầu tiên gọi `NewBank`, thêm `EUR->USD = 1.2`, rồi yêu cầu đổi `10 EUR` thành `12 USD`. Các kiểu và hàm được gọi chưa có; test đỏ trước hết chỉ ra phần thiết kế còn thiếu. Sách chủ động đưa nhiều tên mới vào cùng test để đi nhanh hơn nếu người học muốn, nhưng vẫn cho phép chia thành các test nhỏ hơn. Đây là lựa chọn nhịp làm việc trong ví dụ, không phải quy tắc rằng mọi test nên giả định trước cả một API.

Implementation đầu tiên tạo `Bank` với map tỷ giá, hàm thêm cặp có hướng và hàm đổi tiền. Sau khi test đổi thành công chạy qua, test thiếu `EUR->Kalganid` đặt thêm hai yêu cầu: lỗi phải nói rõ cặp bị thiếu và kết quả tiền không được trông như một kết quả dùng được. Bản đầu trả một `Money` giữ chỗ cùng lỗi chung `Failed`; test mới cho thấy caller cần cách phân biệt “không có kết quả”, nên sách đổi kết quả đầu thành pointer và trả `nil` khi lỗi. Chữ ký đổi làm test thành công cũ không biên dịch cho đến khi nó dereference pointer. Compile error ở đây chỉ đúng chỗ cần sửa trong caller. Bản Go của hệ thống có thể chọn `(Money, error)` thay vì `(*Money, error)`; caller chỉ được dùng giá trị khi `err == nil`, và không nên dựa vào zero value để phân biệt lỗi nếu `Money{}` có ý nghĩa hợp lệ.

Lượt tiếp theo tổng quát helper `assertNil` để nhận `interface{}`. Khi truyền pointer nil có kiểu vào interface, interface không bằng nil vì nó còn chứa kiểu động. Sách dùng `reflect` để xem giá trị bên trong; ở test Go thông thường, kiểm tra trực tiếp biến `*Money` có kiểu sẽ gọn và an toàn hơn việc xây helper reflection tổng quát. Phần thiết kế miền—vì sao `Portfolio` nhường tỷ giá cho một dependency riêng và cách truyền dependency—được giải thích trong [bài về refactor và bảo vệ hành vi](/vi/notes/go/refactoring-behavior-and-change-safety/).

### Chuyển dependency mới qua các test Go

Khi `Evaluate` nhận thêm `Bank` và đổi kiểu kết quả, các lời gọi cũ trong test không còn biên dịch. Sách dùng phản hồi đó để tìm các test cần cập nhật, rồi tạo một `Bank` dùng chung ở cấp package trong `init()`, nạp các tỷ giá EUR → USD và USD → KRW mà nhiều test cần; tác giả cũng nêu `TestMain` là một cách khởi tạo khác. Sau khi chuyển, test chỉ đọc pointer kết quả nếu không có lỗi. Test thiếu rate kiểm tra pointer trả về là nil và so sánh đúng thông báo tổng hợp `Missing exchange rate(s):[USD->Kalganid,EUR->Kalganid,KRW->Kalganid]`; thứ tự cặp phản ánh các khoản trong danh mục của ví dụ. Phần `convert` cũ của `Portfolio` được bỏ vì việc đổi tiền giờ thuộc Bank; các test cũ xác nhận rằng khi dọn phần trùng lặp này, hành vi đã có vẫn được giữ.

Fixture cấp package giúp tránh dựng cùng cấu hình lặp đi lặp lại, nhưng state dùng chung dễ làm test phụ thuộc thứ tự nếu một test sửa tỷ giá hoặc object. Với test Go cần cô lập rõ, hãy dùng helper tạo `Bank` mới cho từng test hoặc truyền fixture bất biến; chỉ dùng khởi tạo toàn suite khi thật sự có tài nguyên chung cần thiết lập và dọn dẹp. Cách này giữ dependency nhìn thấy ngay trong test và tránh để test khác âm thầm thừa hưởng cấu hình.

### Dependency mới làm thay đổi mọi lời gọi

Ở phần JavaScript của chương, Bank sở hữu map tỷ giá theo cặp có thứ tự và chịu trách nhiệm báo chính xác cặp nào còn thiếu. `Portfolio.evaluate` nhận Bank như dependency, gọi đổi từng khoản, gom các lỗi thiếu rate rồi trả một lỗi liệt kê tất cả cặp; chỉ khi mọi phép đổi thành công nó mới trả tổng. Trình tự test giữ lại hành vi cũ khi đổi cấu trúc: test đổi một khoản thành công, test cặp thiếu rate, rồi điều chỉnh code và caller để chữ ký mới được dùng nhất quán. Các test ấy xác nhận những trường hợp đã nêu, không tự chứng minh mọi loại tiền, làm tròn hay tỷ giá đảo chiều.

Hình 11-2 minh họa một khác biệt quan trọng giữa các ngôn ngữ: JavaScript có thể chấp nhận lời gọi cũ dù hàm vừa thêm tham số `bank`, rồi chỉ lỗi khi chạy vì giá trị được gán nhầm vào tham số. Trong Go, compiler sẽ báo các call site thiếu đối số hoặc sai kiểu. Khi chuyển bài học sang Go, tận dụng phản hồi biên dịch để tìm các caller cần sửa, sau đó dùng test ở tầng gọi để xác nhận hành vi. Đừng nhầm compile xanh với contract đã được kiểm tra đầy đủ. Chi tiết ranh giới Bank và cách báo lỗi được trình bày trong [bài refactor và bảo vệ hành vi](/vi/notes/go/refactoring-behavior-and-change-safety/); phần callback JavaScript, fixture Python và kết thúc chương được ghi tiếp ngay dưới đây.

### Callback, fixture Python và checkpoint cuối chương

Test JavaScript tiếp theo bọc lời gọi trong callback của `assert.throws`. Một function thường làm `this` trỏ vào callback, nên `this.bank` không còn là Bank của test; chép Bank sang biến cục bộ chạy được, nhưng arrow function gọn hơn vì lấy `this` từ phạm vi bên ngoài. Sau khi test xanh, sách xóa `convert` cũ khỏi Portfolio. Đây là phản hồi về quy tắc `this` riêng của JavaScript; khi viết Go, chỉ giữ ý rằng callback có thể làm thay đổi receiver hoặc closure capture mà test đang dùng, rồi kiểm tra đúng dependency được truyền.

Phần Python lặp lại test đổi `10 EUR` thành `12 USD`, dựng Bank bằng dictionary tỷ giá có hướng và thêm test lỗi cần nêu `EUR->Kalganid`. `evaluate` mới nhận Bank, thử chuyển từng khoản, cộng thành công và gom lỗi thiếu rate. Khi call site cũ truyền duy nhất currency, Python gán nó vào tham số `bank` theo vị trí và báo thiếu `currency`; Hình 11-3 cho thấy rõ cách gán này. Test case sau đó dựng Bank trong `setUp()` với EUR → USD = 1.2 và USD → KRW = 1100, cập nhật mọi lời gọi sang `self.bank`, giữ test xanh rồi bỏ `__convert` trùng. Ý tưởng có thể chuyển sang Go bằng helper fixture tạo Bank mới cho từng test; không cần chép `setUp()` hoặc state package dùng chung.

Checklist tại p183 xác nhận Bank boundary và báo lỗi thiếu rate đã hoàn tất; yêu cầu cuối còn mở là cho phép cập nhật tỷ giá đã có. Sách minh họa lệnh commit cục bộ và chỉ vị trí branch `chap11` trong repo ví dụ. Đây là mốc tiến độ của bài tập, không phải lời đề nghị commit hay checkout repo hiện tại. Phần giải thích trách nhiệm Bank và chính sách lỗi nằm trong [bài refactor và bảo vệ hành vi](/vi/notes/go/refactoring-behavior-and-change-safety/).

## Refactor khi test còn xanh

Sau khi các test cho hành vi cùng loại tiền và đổi tiền đã xanh, ta có thể cải thiện cách tổ chức code mà không đổi kết quả mong đợi: đặt tên rõ cho biến số tiền đã quy đổi và làm thông báo lỗi có ích hơn. Nếu đoạn đổi tiền đủ phức tạp để một hàm có tên làm lộ chính sách, ta có thể tách nó; nếu hàm mới chỉ buộc người đọc nhảy qua một dòng hiển nhiên, hãy giữ phép tính ở service. Sau mỗi sửa cấu trúc, chạy lại các test liên quan để xác nhận hành vi cũ vẫn giữ nguyên.

Tuy nhiên, nếu nghiệp vụ yêu cầu tỷ giá có thể đổi theo cấu hình hoặc thời điểm, đó không còn là refactor. Đó là hành vi mới nên ta viết test đỏ trước. Thay tỷ giá EUR → USD từ 6/5 sang 5/4 cho cùng 10 EUR phải làm tổng từ 17 USD thành 17,50 USD:

~~~go
func TestEvaluateUsesTheConfiguredRate(t *testing.T) {
	service := NewPortfolioService(testRates{
		ratePair{from: "EUR", to: "USD"}: ExchangeRate{
			From:        "EUR",
			To:          "USD",
			Numerator:   5,
			Denominator: 4,
		},
	})
	portfolio := Portfolio{Items: []Money{
		{MinorUnits: 500, Currency: "USD"},
		{MinorUnits: 1_000, Currency: "EUR"},
	}}

	got, err := service.Evaluate(context.Background(), portfolio, "USD")
	want := Money{MinorUnits: 1_750, Currency: "USD"}

	if err != nil {
		t.Fatalf("Evaluate() error = %v, want nil", err)
	}
	if got != want {
		t.Fatalf("Evaluate() = %+v, want %+v", got, want)
	}
}
~~~

Nếu code vẫn nhân với hằng số 6/5, test cho ra 1.700 thay vì 1.750 và làm lộ tỷ giá bị đóng cứng. Khi service đọc cặp tỷ giá được cấu hình, test mới xanh. Ta có thể thêm test cho loại tiền đảo chiều hoặc thiếu tỷ giá: USD → EUR khác không được tự suy từ EUR → USD, còn cặp không tồn tại phải trả lỗi. Đó là hành vi nhìn thấy từ bên gọi, không phải kiểm tra tên hàm phụ trợ nội bộ.

Trong test, fake chỉ cung cấp dữ liệu cho cổng. Ví dụ dưới đây tra theo cặp có thứ tự; không tìm thấy thì trả cùng lỗi mà adapter dùng trong hệ thống thật sẽ dùng để báo thiếu tỷ giá:

~~~go
type ratePair struct {
	from string
	to   string
}

type testRates map[ratePair]ExchangeRate

func (rates testRates) Lookup(
	_ context.Context,
	from string,
	to string,
) (ExchangeRate, error) {
	rate, ok := rates[ratePair{from: from, to: to}]
	if !ok {
		return ExchangeRate{}, ErrRateNotFound
	}
	return rate, nil
}
~~~

## Test tốt phải phân biệt được đúng với sai

Một test chỉ kiểm tra một lần gọi với dữ liệu cố định có thể xanh nhờ code trả về hằng số. Ta cần các trường hợp làm lộ giả định: cùng loại tiền, khác loại tiền, tỷ giá khác nhau, cặp bị đảo và tỷ giá không tồn tại. Nếu thay thuật toán đúng bằng phép cộng nguyên trạng mà test vẫn xanh, bộ test chưa bảo vệ quy tắc đổi tiền. Với cặp thiếu, test service có thể kiểm tra error mà bên gọi nhận được:

### Bớt mã assertion lặp lại, nhưng giữ test của hai trường hợp khác nhau

Ở đầu Chương 2, sách giữ cả `TestMultiplicationInDollars` và `TestMultiplicationInEuros`: hai test có hình dạng giống nhau, nhưng giá trị đầu vào và kết quả khác nhau. Nếu chỉ giữ test USD, một cách cài đặt hardcode riêng `5 × 2 = 10` vẫn có thể xanh; test EUR làm lộ giả định đó. Vì vậy tác giả đưa “remove redundant Money multiplication tests” vào feature list để xem lại sau, chứ chưa xóa một trong hai case.

Để test EUR diễn tả được cả giá trị lẫn đơn vị, sách tạo `Money` với `amount` và `currency`, rồi kiểm tra `10 EUR × 2 = 20 EUR`. Kiểu `Money` có thể biểu diễn hành vi của `Dollar` trước đó và thêm loại tiền; sau khi test USD được chuyển sang kiểu mới, sách xóa `Dollar` cùng method cũ. Việc test USD tạm lỗi biên dịch vì còn nhắc kiểu đã xóa là phản hồi về chỗ gọi cần được refactor, không phải lý do giữ hai kiểu song song. Cuối bước, test USD và EUR đều xanh với cùng abstraction. Trong bài này ta giữ `Money` là dữ liệu thuần và đưa phép nhân vào service; bài học nằm ở việc khái quát hóa sau khi có hai hành vi cụ thể, không nằm ở method nghiệp vụ trên model.

Chuỗi thay đổi của sách có một điểm đáng phân biệt. Test mới trước hết kiểm tra hai thuộc tính của kết quả: `amount == 20` và `currency == "EUR"`; chỉ kiểm tra số tiền có thể bỏ sót lỗi làm đổi nhầm đơn vị. Kiểu mới ban đầu chưa có `Times`, nên test đỏ. Sau khi thêm lượng code nhỏ nhất để giữ currency và nhân amount, test EUR xanh. Khi gom `Dollar` vào `Money`, test USD lại báo kiểu cũ không tồn tại; ta sửa test gọi kiểu mới, rồi xác nhận cả hai trường hợp vẫn xanh. Abstraction xuất hiện vì một kiểu tổng quát đã phục vụ được hai hành vi, chứ không phải vì ta đoán trước mọi loại tiền có thể có.

Chương 4 đưa ra ba câu hỏi để cân nhắc một test có dư không: xóa nó có làm thay đổi coverage đang đo không; nó có kiểm tra edge case độc nhất không; biến thể của nó có thêm giá trị như tài liệu sống không? Tác giả lưu ý line, branch và loop coverage là các metric khác nhau. Chúng cho biết phần code nào đã chạy theo metric đang dùng, chứ không chứng minh hai input tương đương về hành vi.

Ở Chương 6, trang 111–112 cho thấy chính xác dòng nào bị xóa: tác giả bỏ assertion `assert.deepStrictEqual(fiveDollars.times(2), tenDollars)`, nhưng giữ hai giá trị USD vì test `Portfolio` vẫn cần chúng để kiểm tra tổng 5 USD + 10 USD = 15 USD. Sau khi bỏ assertion nhân tiền bằng USD, ví dụ còn test nhân 10 EUR × 2 = 20 EUR, chia 4.002 KRW cho 4 và cộng danh mục USD. Sách gọi hai test nhân là cùng một feature dù currency khác nhau, rồi giữ test EUR.

Chương 7 lặp lại quyết định đó trong Python: trang 123 xóa `testMultiplicationInDollars`, đổi tên test EUR còn lại thành `testMultiplication`, rồi mô tả bộ ba test multiplication, division và addition với EUR, KRW và USD tương ứng. Tác giả gọi kết quả gọn hơn, nhưng không đưa thêm bằng chứng giải thích vì sao chỉ test EUR đủ bảo vệ phép nhân tổng quát. Việc cả JavaScript và Python cùng xóa test USD cho thấy hai ví dụ đưa ra cùng lựa chọn; nó không tự chứng minh lựa chọn ấy tương đương về coverage.

Điều đó làm căng thẳng với Chương 2 cụ thể hơn: lúc đầu sách giữ cả USD lẫn EUR vì EUR làm lộ cách cài đặt chỉ đúng cho một hằng số USD; ở Chương 6 và 7, nó bỏ test USD nhưng không giải thích vì sao test EUR còn lại giữ đủ bằng chứng cho quy tắc tổng quát. Vì vậy, ta không kết luận rằng cùng phép toán đồng nghĩa cùng bằng chứng, cũng không biến thao tác xóa này thành quy tắc Go. Hãy xem input nào được giữ và điều gì sẽ khiến test xanh sai. Trang 119 ghi commit local sau ví dụ JavaScript; trang 123 làm tương tự cho ví dụ Python. Đây là checkpoint trong repository sách, không phải yêu cầu commit notes; số file thay đổi, branch và chỉ số similarity thuộc riêng hai ví dụ đó.

Feature tiếp theo là `4.002 KRW / 4 = 1.000,5 KRW`. Nó cùng lúc đưa vào một loại tiền mới và một kết quả có phần lẻ. Go bắt đầu với `int`, nên phép chia mất phần dư và không thể khớp kỳ vọng. Ví dụ đổi `amount` thành `float64`; khi đó phép nhân và chia cũng phải chuyển hệ số nguyên sang `float64`, vì Go không tự trộn toán hạng `int` với `float64`. Việc đổi kiểu còn làm các format verb như `%d` không còn phù hợp với `amount`; test nên in đúng kiểu hoặc cả struct, và `%+v` thêm tên field khi hiển thị struct. Đây là cách dùng kiểu dữ liệu để bộc lộ giới hạn của ví dụ, không phải khuyến nghị lưu tiền thật bằng số thực. Phần sai số và lựa chọn biểu diễn được giải thích sâu hơn trong bài [tràn số và floating point](/vi/notes/go/numbers-overflow-and-floating-point/).

Trang Go dùng biến `actual` và `expected` rồi so sánh toàn bộ struct để giữ hai phần của hợp đồng — số tiền và currency — trong cùng một assertion. Với struct `Money` hiện tại, các field đều so sánh được; [đặc tả Go về toán tử so sánh](https://go.dev/ref/spec#Comparison_operators) giải thích điều kiện này. `%+v` giúp thông báo lỗi in cả tên field lẫn giá trị. Khi chuyển `amount` sang số thực, format integer như `%d` không còn phù hợp; `fmt` có thể hiện dấu `%!` cho verb nhận sai kiểu, còn analyzer `printf` có thể cảnh báo mismatch khi kiểm tra code. Nếu test tách so sánh amount và currency, thông báo cũng cần cho biết field nào sai để người đọc không phải suy đoán.

Ở cuối phần ví dụ đa ngôn ngữ, sách lưu ý phép tính số thực tùy kiểu dữ liệu và miền giá trị có thể gặp overflow hoặc underflow; test có thể làm lộ các trường hợp ta đã mô tả rồi ta mới cải thiện code theo RGR. Điều đó không có nghĩa vài test chứng minh phép tính an toàn ở mọi miền. Bài [tràn số và floating point](/vi/notes/go/numbers-overflow-and-floating-point/) giải thích giới hạn biểu diễn và cách đặt phạm vi test.

Sau khi thêm phép chia, ba test Go có cùng một khối so sánh `expected` với `actual`. Lúc này phần trùng lặp nằm ở cách viết assertion, không nằm ở hành vi cần giữ. Sách trích khối đó thành helper dùng lại:

~~~go
func assertEqual(t *testing.T, expected Money, actual Money) {
	t.Helper()
	if expected != actual {
		t.Errorf("Expected %+v Got %+v", expected, actual)
	}
}
~~~

Mỗi test vẫn tạo kết quả mong đợi và gọi hành vi riêng; helper chỉ gom thao tác so sánh. Như vậy ta loại bỏ dòng assertion lặp nhưng không làm mất bằng chứng rằng nhiều giá trị và loại tiền đều hoạt động. Sách minh họa phép trích hàm; đoạn Go ở đây thêm `t.Helper()` để khi assertion lỗi, Go bỏ qua dòng bên trong helper và báo vị trí test đã gọi nó. [Tài liệu package `testing`](https://pkg.go.dev/testing#T.Helper) mô tả tác dụng này. `expected != actual` dùng được vì `Money` hiện có `int64` và `string`, đều là kiểu so sánh được; nếu struct sau này chứa slice hoặc map thì phép so sánh trực tiếp không còn hợp lệ. Nếu helper che mất input, expected hoặc contract đang kiểm tra, giữ assertion ngay trong test sẽ dễ đọc hơn. Bài [fixture, helper và tính độc lập của test](/vi/notes/go/testing-fixtures-isolation-and-order/) bàn thêm cách trích helper mà không giấu setup hay tạo một framework assertion riêng.

Phần so sánh kết quả cũng khác giữa các ngôn ngữ trong sách. JavaScript dùng `assert.deepStrictEqual` để so sánh các thuộc tính lồng nhau của actual và expected, thay vì yêu cầu hai biến trỏ tới cùng object; [tài liệu Node.js](https://nodejs.org/api/assert.html#assertdeepstrictequalactual-expected-message) nêu cả các quy tắc về kiểu và prototype. Trong Python, mặc định `==` của `object` dựa trên identity; ví dụ sách định nghĩa `Money.__eq__` để so sánh amount và currency theo giá trị. [Data model của Python](https://docs.python.org/3/reference/datamodel.html#object.__eq__) mô tả hành vi mặc định. Ý cần chuyển sang Go là test phải so sánh theo hợp đồng của giá trị, không vô tình phụ thuộc vào việc hai biến có dùng chung một object hay không.

Chú thích Python ở đây còn giải thích vì sao `originalMoney.divide(4)` chỉ truyền một đối số: khi lấy method qua instance, Python tự gắn instance vào tham số `self`. Đây là cơ chế riêng của Python, được mô tả trong phần [bound method của tài liệu kiểu dựng sẵn](https://docs.python.org/3/reference/datamodel.html#instance-methods); phần cần mang sang Go chỉ là test phải so sánh đúng giá trị và đơn vị đầu ra.

Cuối ví dụ, sách nhận xét tính động của JavaScript và Python giúp thêm phép chia dễ hơn Go. Hãy hiểu đây là nhận xét về lát cắt và cú pháp đang dùng: Go buộc tác giả xử lý kiểu của phép chia tường minh hơn. Nó không chứng minh ngôn ngữ kiểu động làm mọi tính năng dễ hơn hay tự bảo đảm kết quả đúng; test vẫn phải xác minh cả số tiền lẫn currency.

Sách còn dùng *Inline Variable*: thay biến trung gian chỉ được dùng một lần bằng lời gọi ngay tại assertion. Trong test, tên kiểu `tenner` có thể khẳng định sẵn kết quả “10” trước khi test xác minh nó. Inline hợp lý khi tên không bổ sung ý nghĩa và giá trị không được dùng lại; giữ biến nếu tên diễn tả khái niệm miền hoặc giúp bước tính dễ theo dõi.

Sau khi các test phép nhân và phép chia cùng xanh, Chương 2 chạy `git add .` rồi `git commit -m "feat: division and multiplication features done"`, sau đó xem lịch sử bằng `git log`. Đây là commit local trong repository sách; lệnh commit không tự đẩy thay đổi lên remote. Khi làm trong repo của mình, hãy kiểm tra phần được stage trước; `git add .` có thể đưa mọi thay đổi trong thư mục vào commit. “Where We Are” đánh dấu xong phép nhân USD, phép nhân EUR và phép chia KRW; hai phép cộng giữa currency vẫn còn, cũng như mục xem lại test nhân tiền nào thật sự dư thừa. Mã Chương 2 nằm trên branch `chap02` của repository sách.

~~~go
func TestEvaluateReportsMissingRate(t *testing.T) {
	service := NewPortfolioService(testRates{})
	portfolio := Portfolio{Items: []Money{
		{MinorUnits: 1_000, Currency: "EUR"},
	}}

	_, err := service.Evaluate(context.Background(), portfolio, "USD")
	if !errors.Is(err, ErrRateNotFound) {
		t.Fatalf("Evaluate() error = %v, want ErrRateNotFound", err)
	}
}
~~~

Assertion cũng cần giúp người đọc hiểu sai lệch. got và want trong ví dụ cho biết cả giá trị lẫn loại tiền; với lỗi, `errors.Is` kiểm tra loại lỗi mà bên gọi được phép dựa vào. Ở bản Python của Chương 8, assertion đầu tiên chỉ in hai địa chỉ object khó đọc; khi sách định dạng `Money` thành chuỗi như `USD 17.00`, test lộ ra chênh lệch thật: `USD 17.00 != USD 15.00`. Thông báo lỗi tốt không sửa hành vi, nhưng làm nguyên nhân của test đỏ hiện rõ hơn. Trong Go, ta có thể in struct bằng `%+v` như trên.

Ta không cần test riêng hàm private chỉ vì nó tồn tại. Test đi qua `PortfolioService.Evaluate`, nơi sở hữu quy tắc đổi và cộng tiền; như vậy test vẫn bao phủ hàm phụ trợ bên trong mà không khóa thiết kế vào tên hàm. Nếu muốn kiểm tra rằng không gọi hệ thống bên ngoài trong một trường hợp, tương tác chỉ đáng assert khi việc gọi đó tạo khác biệt nghiệp vụ hoặc chi phí hay tác động phụ có ý nghĩa.

Một test xanh cho biết các tình huống đã nêu thỏa điều kiện kiểm tra; nó không chứng minh mọi số tiền, tỷ giá, loại tiền, tràn số hay hệ thống cấp tỷ giá đều đúng. Đối tượng giả lập không chứng minh adapter hệ thống thật đọc đúng bảng giá. TDD giúp ta tiến từng bước có phản hồi, nhưng không tự chọn kiến trúc, tạo đủ yêu cầu hoặc thay việc kiểm chứng tích hợp.

Clean Code cũng mô tả TCR (Test and Commit or Revert) và Small Bundles như những nhịp làm việc khác với TDD nghiêm ngặt. TCR kiểm tra sau mỗi lần lưu rồi giữ hoặc hoàn tác thay đổi; sách cũng lưu ý nhịp này có thể gây căng thẳng. Small Bundles linh hoạt hơn về thứ tự nhưng vẫn gom thay đổi thành phần nhỏ có test hữu ích. Chúng không phải tên khác của red–green–refactor và không có nhịp nào phù hợp với mọi người.

Phụ lục tranh luận trong Clean Code và Chương 11 của Learning TDD còn bất đồng về lượng thiết kế nên làm trước khi code. Một phía nhấn mạnh phản hồi nhanh từ các vòng nhỏ; phía kia cho rằng một lượt thiết kế rộng hơn có thể giữ các phần liên quan trong cùng bức tranh nhưng cũng có nguy cơ trì hoãn kiểm chứng. Đây là trao đổi giữa các người thực hành, không phải thí nghiệm so sánh có kiểm soát. Điểm chung là cần thiết kế có chủ đích, test có ý nghĩa và một cách nhận ra khi hành vi đổi; không có một nhịp duy nhất thắng trong mọi đội. [Bài về refactor và thay đổi an toàn](/vi/notes/go/refactoring-behavior-and-change-safety/) ghi lại tranh luận đó.

### APP19: TDD và bundling — tranh luận về nhịp làm việc và thiết kế

Ở phần đầu tranh luận, John Ousterhout tách hai điều thường bị gộp: ông ủng hộ unit test, nhưng không cho rằng phải viết test trước theo những nhịp cực ngắn của TDD. Martin (UB) nói định nghĩa TDD trước đó của John là sai và đưa ra ba luật: chưa viết code sản phẩm trước khi có test đỏ vì hành vi chưa tồn tại; chỉ viết đủ test để nó thất bại, kể cả chưa biên dịch cũng được tính là đỏ; rồi chỉ viết đủ code để test hiện tại qua. Một vài vòng luật diễn ra trong vài giây; sau đó Red–Green–Refactor dành thêm vài phút để lùi lại nhìn cấu trúc và refactor. Đây là mô tả của Martin về kỷ luật TDD, không phải bảo đảm rằng test đã mô tả đầy đủ yêu cầu.

John nhận lỗi vì đã mô tả TDD không chính xác, nhưng nói điều đó chưa giải quyết các lo ngại của ông. Ông phân biệt TDD với cách “code xong hết rồi mới viết test”, mà cả hai đều cho là dễ khiến test bị bỏ qua. Cách ông đề xuất là làm một bundle lớn hơn—có thể vài method hoặc một class, từ vài chục tới vài trăm dòng—rồi viết unit test đầy đủ; code chưa được xem là hoạt động cho tới khi các test cần thiết có mặt. Martin gợi ý gọi cách ấy là **bundling**, thuật ngữ ông dùng trong *Clean Code, Second Edition*. John đồng ý: mục đích của khoảng làm việc lớn hơn là nhìn một nhóm tác vụ liên quan, suy nghĩ và lên thiết kế tổng thể trước; refactor vẫn cần vì thiết kế đầu tiên có thể sai.

Martin liệt kê bốn lợi ích ông thường gắn với TDD: ít phải debug hơn vì vừa thấy code hoạt động; các test nhỏ, cô lập tạo tài liệu chạy được về cách dùng từng phần; thiết kế ít coupling hơn vì mỗi phần cần kiểm thử được; và một suite đáng tin để refactor mà ít sợ hơn. Nhưng câu hỏi so sánh là những lợi ích nào TDD đem lại hơn bundling, chứ không phải TDD so với hoàn toàn không có test. Martin cho rằng một người làm việc theo các phần nhỏ rồi viết test ngay sau mỗi phần vẫn có thể nhận được các lợi ích đó nếu kiểm tra cẩn thận mọi khía cạnh; một người đủ kỷ luật có thể tạo kết quả khó phân biệt với TDD. Ông cũng không cho rằng bundle tự tạo thiết kế: suy nghĩ chiến lược về cấu trúc có thể diễn ra độc lập với nhịp chiến thuật của test/code.

Về **debugging**, John cho rằng unit test giúp vì phát hiện bug sớm hơn và ở môi trường dễ điều tra hơn, chứ không đơn giản vì “vừa mới thấy code chạy”. Một thay đổi nhỏ vẫn có thể kích hoạt một bug cũ, tích lũy trong hệ thống phức tạp. Martin đồng ý rằng bug khó có thể tồn tại lâu, nhưng phản hồi nhanh hơn giúp khoanh vùng nguyên nhân; càng ngắn chu kỳ, theo ông, càng tốt. John trả lời rằng lợi ích không tiếp tục tăng vô hạn: tới một điểm, làm bước nhỏ hơn không giúp nữa và có thể gây hại. Đây là bất đồng về xu hướng và trải nghiệm, không phải số liệu trong sách chứng minh chu kỳ tối ưu dài bao nhiêu.

Về **test như tài liệu**, John thích comment ngắn bằng ngôn ngữ tự nhiên đặt cạnh API hơn là lần qua nhiều test để hiểu một method. Martin đáp rằng IDE có “where used” để tìm test; ông còn phản biện rằng nếu comment thật sự tốt hơn, vì sao người ta vẫn xuất bản code ví dụ để người khác học? Họ cũng bất đồng về **decoupling**: Martin chưa thấy thiết kế cho testability tự nó bảo đảm thiết kế tốt; mock có thể buộc ta tạo abstraction không cần thiết. John nói trong kinh nghiệm của ông, mock gần như không đổi interface mà thay thế interface vốn khó di chuyển. Martin chỉ kết luận kinh nghiệm hai bên khác nhau. Không nên biến một trong hai câu chuyện thành luật rằng mock luôn làm méo thiết kế hoặc luôn vô hại.

Điểm gặp nhau rõ nhất là **refactor có cơ sở**. Martin xem đây là nơi phần lớn lợi ích của unit test xuất hiện: suite đáng tin giúp thay đổi cấu trúc bớt đáng sợ. John đồng ý; lợi ích đó thuộc về unit testing nói chung, không chứng minh rằng chỉ nhịp TDD mới tạo được. Hai người cũng đồng ý cần có suy nghĩ thiết kế và cách nhận phản hồi về hành vi; họ không đồng ý cách tổ chức nhịp code/test tự nó khuyến khích thiết kế đến đâu.

John so sánh TDD với quy tắc One Thing: hướng dẫn rất rõ cách hành động chiến thuật nhưng mờ hơn ở hướng thiết kế chiến lược. Ông cho rằng TDD có thể đẩy người viết quá về phía chiến thuật: nếu đơn vị làm việc cơ bản là một test, người viết có thể chỉ nhìn một mảnh của class hoặc method vốn cần nhiều trường hợp kiểm tra. Ba luật giới hạn code ở mức cần để qua test hiện tại; theo John, điều đó có thể khiến người viết bỏ qua bức tranh thiết kế lớn hơn. Ông còn thấy Red–Green–Refactor chỉ nói “hãy refactor” mà ít chỉ dẫn khi nào và sửa gì; nhóm có thể trì hoãn refactor. John nói mạnh hơn: theo ông, TDD bảo đảm người viết ban đầu tạo ra code với thiết kế sai vì chưa nhìn toàn bộ vấn đề; ông viện dẫn video của Martin, nơi Martin nhiều lần viết code sai rồi sửa sau. John lo các test sẽ làm code đó xanh, khiến người viết ngại thay phần “đã chạy”, và một hệ thống không tầm thường có thể tích tụ nhiều code như vậy trước khi thiết kế lộ ra. Đây là phê bình và diễn giải của John, chưa phải kết luận thực nghiệm.

#### Từ p.641: thiết kế trước, rồi chọn nhịp viết test

Martin đáp rằng TDD không cấm nghĩ trước về thiết kế. Ông thường dùng UML rút gọn, pseudocode hoặc ghi chú; những bản code phác thảo có thể để ngoài phần code được commit và được tham khảo khi đi theo chu kỳ TDD. Ông cũng nhắc rằng thiết kế ban đầu có thể đổi mạnh khi hành vi thật được thử nghiệm. John trả lời rằng khả năng nghĩ trước chưa đồng nghĩa với khả năng ghi ý tưởng thành code sản phẩm: luật “chỉ viết đủ code để test hiện tại qua” có thể khiến việc thử một thiết kế rộng hơn trở nên khó hơn. Hai người đang nói về hai rủi ro khác nhau: bản thiết kế phỏng đoán có thể không sống sót khi gặp thực tế, nhưng chỉ làm bước kế tiếp cũng có thể khiến người viết không nhìn thấy thiết kế cần thiết.

John ưu tiên đặt thiết kế ở trọng tâm, vì ông lo thứ được làm trước sẽ được xem là quan trọng còn thứ đến sau dễ bị bỏ qua. Martin xem TDD là kỷ luật viết code, không phải lệnh hoãn suy nghĩ thiết kế; việc code dẫn tới một hướng khác không chứng minh rằng thiết kế trước đó vô ích. John cũng làm rõ rằng lợi thế ông thấy ở bundling không đến từ việc viết test muộn hơn, mà từ việc suy nghĩ thiết kế sớm hơn; test vẫn được viết sớm, sau một bundle đủ nhỏ để kiểm tra. Martin đồng ý rằng thiết kế nên có trước code nhưng không đồng ý rằng TDD tự nó đẩy thiết kế xuống cuối. Đây là hai cách lý giải nhịp phát triển, không phải quy tắc mà mọi nhóm phải áp dụng giống nhau.

Hai người còn đặt trọng lượng khác nhau lên trải nghiệm thực tế. John kể rằng các senior developer ông tin tưởng đã báo cáo code tệ ở những nhóm TDD; ông đồng thời thừa nhận mình chưa trực tiếp làm TDD và dựa một phần vào kinh nghiệm rộng hơn với kiểu lập trình chiến thuật. Martin kể đã thấy nhiều dự án dùng TDD hiệu quả và không tin có thể quy lỗi thiết kế cho TDD chỉ từ các trường hợp được thuật lại. John đáp rằng code tệ có thể xuất hiện với bất kỳ cách thiết kế nào, nhưng ông lo TDD thiếu hàng rào chống lại ưu tiên “làm cho chạy” thay cho thiết kế sạch. Martin cho rằng các đánh giá đó dựa trên ấn tượng sai về TDD. Cả hai đều đang đưa ra trải nghiệm và cách diễn giải; đoạn sách không cung cấp dữ liệu so sánh tỷ lệ thành công hay thất bại.

Ở câu hỏi về quy mô mỗi bước, Martin nói giới hạn code theo test đang đỏ giúp bảo đảm từng phần mới có lý do kiểm tra; chu kỳ ngắn còn giúp nhìn thấy code đang hoạt động ra sao và dùng phản hồi ấy để điều chỉnh thiết kế. John công nhận phản hồi đó có ích, nhưng hỏi vì sao phải cấm làm nhiều hơn khi đã có lý do thiết kế. Khi so sánh kết quả, Martin dự đoán người thành thạo TDD và bundling có thể tạo thiết kế cùng độ bao phủ gần nhau, còn TDD có thể xử lý lỗi sớm hơn. John dự đoán bundling sẽ tập trung chú ý trực tiếp vào thiết kế, giảm code phải bỏ đi và cho kết quả trung bình hoặc tệ nhất tốt hơn; ông không cho rằng hai phương pháp có chênh lệch đáng kể ở trường hợp tốt nhất. Đây là dự đoán trái chiều, không phải kết quả được đo trong sách.

John kết luận rằng cần dữ liệu thực nghiệm để biết tần suất kết quả tốt và xấu, nhưng ông không biết có bộ dữ liệu như vậy. Vì thế ông không tuyên bố đã chứng minh bundling vượt trội; ông yêu cầu người đọc tự cân nhắc lợi ích và rủi ro. Với ai chọn TDD, ông khuyên đặt thiết kế sạch làm mục tiêu, liên tục refactor, định kỳ tự hỏi nếu biết những gì hiện biết thì có chọn cấu trúc hiện tại không, và sẵn sàng bỏ rồi viết lại phần code đã chạy khi cấu trúc không còn hợp lý. Ông cũng khuyên dành thời gian nghĩ trước về thiết kế tổng thể thay vì chỉ làm test kế tiếp qua. Martin nói ông đồng ý với các lời khuyên ấy, nhưng vẫn không đồng ý rằng chính TDD gây ra code tệ. Vì vậy, ghi nhận lời khuyên về refactor không đồng nghĩa với việc hai người đã thống nhất nguyên nhân.

Trong **TDD Summary**, John ghi rõ phần họ đồng thuận: unit test thiết yếu vì cho phép thay đổi đáng kể mà bớt sợ làm hỏng phần khác; cả TDD lẫn bundling đều có thể tạo thiết kế tốt. Họ bất đồng ở ba điểm: TDD có cản trở thiết kế và dễ tạo code tệ hay không; bundling có thể tạo test suite tốt tương đương nhưng ít độ bao phủ hơn hay không; và chất lượng kết quả trung bình/tệ nhất cùng năng suất nghiêng về cách nào. Martin xác nhận đây là bản tóm tắt công bằng: ông thích test-first trong chu kỳ rất ngắn, John thích bundle code lớn hơn rồi mới viết test; họ khác nhau về rủi ro và lợi ích của hai kỷ luật.

Phần **Closing Remarks** mở rộng bất đồng sang hai nguyên tắc thiết kế. Theo John, người thiết kế cần tập trung vào điều thật sự quan trọng và cân bằng các đánh đổi. Ông cho rằng chia hàm mười dòng thành năm dòng rồi tiếp tục thành hai hoặc ba dòng, loại bỏ comment tiếng Anh, và coi test-first với test làm đơn vị phát triển cơ bản đều bị nhấn mạnh quá mức; trong cách nhìn của ông, chúng có thể làm phân tán sự chú ý khỏi thiết kế tốt. Ngược lại, ông cho rằng comment có giá trị thiết yếu: comment giao diện giúp mô tả hợp đồng còn thiếu trong chữ ký; comment triển khai giúp người đọc không phải tự suy lại ý định và kiến thức vốn có ở tác giả. “Thiết yếu” và “chắc chắn gây lỗi” là lập trường mạnh của John trong phần kết, không phải kết quả kiểm nghiệm độc lập. Ông coi ví dụ PrimeGenerator là hậu quả của việc chia quá tay và TDD là một ví dụ khác về hướng dẫn một chiều nếu thiếu cách nhận biết khi nào đã đi quá xa. Martin cảm ơn John và nói ông đã cân nhắc các ý kiến, đưa một số ý tưởng tốt hơn cùng toàn bộ cuộc tranh luận vào ấn bản thứ hai; ông vẫn không đồng ý với kết luận cuối của John. Không nên diễn giải câu trả lời ấy thành việc Martin đồng ý với từng phê bình cụ thể.

Đoạn kết không phân xử được phương pháp nào tạo kết quả tốt hơn. Hãy tách lời khuyên có thể áp dụng khỏi các dự đoán chưa được kiểm chứng: giữ unit test đủ tin cậy để hỗ trợ đổi cấu trúc; đừng để test xanh thay cho việc đánh giá thiết kế; viết comment ở nơi cần nói rõ hợp đồng, lý do hoặc giới hạn mà code không thể hiện; và cân nhắc việc tách hàm theo lượng hiểu biết thực sự được che giấu. Không biến tranh luận thành luật “TDD luôn làm code tệ”, “bundling luôn thiết kế tốt hơn”, “comment luôn tốt” hay “hàm càng ngắn càng sạch”. Bài [refactor và an toàn thay đổi](/vi/notes/go/refactoring-behavior-and-change-safety/) gom các nguyên tắc thiết kế và bình luận về trade-off; bài [tên, hàm và comment trong Go](/vi/notes/go/clean-go-naming-functions-and-comments/) chuyển phần hợp đồng comment thành thực hành Go.

Đọc cuộc tranh luận như hai câu hỏi thiết kế quy trình, không như lựa chọn nhị phân. Một nhịp ngắn cung cấp phản hồi thường xuyên và giúp giữ thay đổi dễ kiểm tra; nhịp lớn hơn cho thêm chỗ nhìn cấu trúc liên quan nhưng có thể trì hoãn phản hồi nếu bundle phình ra. Dù chọn cách nào, cần xác định hành vi và test đủ đáng tin, dành thời gian xem lại cấu trúc, và không dùng test xanh làm lý do giữ thiết kế đã biết là khó sửa. Bối cảnh PrimeGenerator và ảnh hưởng của tách hàm lên thời gian chạy nằm ở [bài refactor và an toàn thay đổi](/vi/notes/go/refactoring-behavior-and-change-safety/); cách đặt test ở handler, use case và adapter nằm ở [bài kiểm thử hành vi theo đúng tầng](/vi/notes/go/testing-behavior-boundaries-and-top-down/).

### Ward Cunningham và bài học TDD từ Hunt the Wumpus

Trong lời bạt, Justin Michael Martin kể lại buổi pair programming ở Agile Conference năm 2007. Anh đến với kế hoạch dựng sẵn một cây kế thừa cho `Arrow`, `FireArrow`, rồi có thể thêm `IceArrow` và `ArcaneArrow`. Sau khi test đầu tiên cho `Arrow` thất bại, Ward Cunningham giúp làm nó xanh rồi hỏi liệu nhóm có cần đưa kiến trúc tương lai vào ngay không. Ông gợi ý thêm hành vi từng bước và để test cùng quá trình thiết kế bộc lộ hình dạng phù hợp.

Ward thử comment một phần code phóng tên lửa. Justin phản đối vì tưởng mình đang lùi lại; Ward cho xem toàn bộ test vẫn xanh. Hai người tiếp tục thêm test, đổi tên và trích hàm qua những lần refactor nhỏ. Khi bắt đầu tính năng fire arrow, test đỏ trước, phần code làm nó xanh chỉ khoảng một hoặc hai dòng. Crossbow bolt mà Justin tưởng phức tạp hơn cũng hóa ra đơn giản. Chỉ sau khi hai tính năng đã bộc lộ dạng hành vi chung, Justin mới nhận ra có thể trích interface `Projectile`; test vẫn xanh sau lần tách đó.

Giá trị của câu chuyện không nằm ở quy tắc “luôn comment code đi” hay “interface phải chờ đến tính năng thứ hai”. Đây là một trải nghiệm pair programming do Justin thuật lại, không phải thí nghiệm so sánh. Nó minh họa cách test giúp phân biệt code còn cần với code chưa phục vụ hành vi hiện có, cách refactor nhỏ cung cấp phản hồi, và cách abstraction có thể xuất hiện sau khi nhu cầu thực sự lộ ra. Test xanh vẫn chỉ bao phủ những hành vi mà test mô tả; vì vậy không được lấy việc Ward tạm comment code làm lý do xóa logic chưa được kiểm tra trong một hệ thống khác.

[Bài về ranh giới kiểm thử và hành vi](/vi/notes/go/testing-behavior-boundaries-and-top-down/) phân biệt TDD, TCR và Small Bundles cùng vai trò của test ở handler, use case và adapter.

## Tự kiểm tra: test mới đang đòi hành vi hay chỉ đòi cấu trúc?

Ta đổi tỷ giá EUR → USD thành 5/4 và kỳ vọng service trả 17,50 USD. Nếu cách cài đặt tiếp tục dùng 6/5, test phải thất bại. Test này đang bảo vệ điều gì?

**Lời giải:** nó bảo vệ hành vi bên gọi quan sát được: cùng một danh mục phải được tính theo tỷ giá cung cấp cho service, nên kết quả đổi từ 17 USD sang 17,50 USD. Test không yêu cầu service phải có hàm tên convert, lưu tỷ giá trong map hay dùng một kiểu cụ thể cho rate provider. Nếu xóa phép đọc tỷ giá cấu hình mà test vẫn xanh, test chưa bắt được hành vi đó. Nếu chỉ assert một private hàm phụ trợ được gọi, test đang đòi cấu trúc nội bộ thay vì kết quả.

## Nguồn và phạm vi

- Saleem Siddiqui, *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, Ch.1, PDF pp.43–60: red–green–refactor, test đầu tiên, code tối thiểu và refactor duplication. Ví dụ Go được chuyển từ method trên Dollar sang service để tuân thủ quy ước plain model của repository.
- Cùng sách, lời nói đầu của Konstantin Läufer, PDF pp.13–14, và Preface của Siddiqui, PDF pp.15–24: cách dạy bằng ví dụ tăng dần, TDD như kỹ thuật thiết kế, các thước đo độ đơn giản, giới hạn của test/confidence và hướng dẫn tự code theo từng bước. Nhận định lịch sử, empirical claims, JUnit/Linux kernel đều được quy rõ cho tác giả; chúng không được xem như bằng chứng rằng mọi dự án đều phù hợp.
- Cùng sách, Ch.2, PDF pp.61–74, và Ch.6–7, pp.111–124 (R0105, R0113, R0121 đã audit): Chương 2 giữ USD/EUR để phát hiện code đóng cứng; cả JavaScript lẫn Python ở Ch.6–7 đều xóa test nhân USD nhưng không giải thích vì sao case EUR còn lại giữ đủ bằng chứng. Đây là điểm chưa hòa giải trong sách, không phải quy tắc Go. Ghi nhận điểm chưa hòa giải đó thay vì biến thao tác xóa test thành quy tắc Go. Điều kiện kiểm tra dùng chung có thể giảm lặp nhưng không nên bỏ trường hợp có giá trị kiểm tra riêng. Ví dụ về kết quả có phần lẻ thuộc [bài về số, tràn số và floating point](/vi/notes/go/numbers-overflow-and-floating-point/), không phải chính sách lưu tiền của bài này.
- Cùng sách, Ch.3, PDF pp.75–86: tìm `Portfolio` từ nhu cầu tổng hợp, bắt đầu bằng hai khoản cùng loại tiền, rồi mở rộng; giá trị ban đầu 0 làm cho phép cộng danh mục rỗng có kết quả. R-learning-tdd-0075 và R-learning-tdd-0083 đã đối chiếu toàn bộ pp.75–86; p87 mở Ch.4 và chỉ được kiểm tra làm ranh giới. Lát cắt cùng loại tiền vẫn chưa giải quyết đổi tiền giữa các khoản.
- Cùng sách, Ch.4, PDF pp.87–94: tách dependency test → production, không để production dò test để đổi đường chạy; xem injection là tách khởi tạo khỏi sử dụng; phân biệt source module, test/production artifact và môi trường triển khai; cùng checklist ba câu hỏi để đánh giá test trùng lặp. Nội dung Go-specific được route chính sang [bài ranh giới package và dependency](/vi/notes/go/packages-cohesion-and-dependencies/); W060 dùng checklist khi giải thích vì sao không xóa test chỉ vì hai assertion giống nhau.
- Cùng sách, Ch.9, PDF pp.137–145 (R-learning-tdd-0137 và R-learning-tdd-0145; p146 trống, p147 mở Ch.10): test USD → KRW buộc tra tỷ giá theo cặp; checklist cuối chương xác nhận các phép tính đã hoàn tất nhưng để mở xử lý lỗi khi thiếu rate và thay đổi tỷ giá. W060 dùng trình tự ấy để phân biệt năng lực hiện có với yêu cầu chưa làm; ngữ nghĩa map theo ngôn ngữ nằm trong [bài interface phía dùng và lắp dependency](/vi/notes/go/consumer-interfaces-and-dependency-wiring/). Branch `chap09` chỉ là vị trí ví dụ trong repository nguồn.
- Cùng sách, Ch.8, PDF pp.127–136 (R-learning-tdd-0127 audit pp.127–134; R-learning-tdd-0135 audit pp.135–136): tỷ giá thuộc một cặp có hướng, tỷ giá ngược không nhất thiết là nghịch đảo và có thể không có rate. Trang PDF 135 ghi USD → EUR trong câu tổng kết, nhưng ví dụ, code và thông điệp commit của trang đó cùng phần trước mô tả EUR → USD; bài này theo hướng khớp với ví dụ và coi câu tổng kết là lỗi ghi hướng.
- Saleem Siddiqui, *Learning Test-Driven Development*, Preface, PDF pp.25–32, and Chapter 0, pp.33–40: quy ước đọc code/output, thuật ngữ và ánh xạ Go/JavaScript/Python, bảng so sánh và khảo sát, lý do chọn ngôn ngữ, hình minh họa TDD, vai trò Chương 0, và lựa chọn sư phạm dùng runner JavaScript tối giản. Bảng so sánh và khảo sát là bối cảnh theo thời điểm xuất bản; chuyện COBOLUnit là giai thoại được gán cho tác giả, không phải lời khuyên chọn ngôn ngữ hiện nay hay bằng chứng phổ quát. Các trang setup không phải công thức chọn test framework cho Go.
- Robert C. Martin, *Clean Code*, 2nd ed., Ch.14, PDF pp.328–339: TDD, khả năng kiểm thử, giữ test sạch, TCR và Small Bundles. Phụ lục APP19, PDF pp.597–646, gồm PrimeGenerator/performance (pp.632–636), tranh luận TDD–bundling về nhịp phát triển, tài liệu test, decoupling, debug, refactor và thiết kế (pp.636–644), bản tổng kết hai phía và phần kết về comment cùng cân bằng trade-off (pp.645–646). Các quan điểm về kết quả và thiết kế được gán cho người nói; đây không phải nghiên cứu thực nghiệm so sánh các nhịp làm việc. *Learning TDD*, Ch.11, PDF pp.161–186, đưa ra một góc nhìn khác về phạm vi thiết kế trước khi viết code; R0161 đối chiếu pp.161–168 về Bank, dependency và hợp đồng test; R0169 đối chiếu pp.169–176 về gom lỗi rate và thay chữ ký dependency; R0177 đối chiếu pp.177–184 về callback JavaScript, cài đặt Bank bằng Python, lỗi chữ ký theo vị trí, fixture và checklist cuối chương. R0185 xác nhận pp.185–186 là divider Part IV và trang trắng; p187 mở Chương 12. Chương 11 đã được audit hết. Bài [kiểm thử hành vi theo đúng tầng](/vi/notes/go/testing-behavior-boundaries-and-top-down/) giải thích các nhịp này và giới hạn của test tổng quát hơn.
- Justin Michael Martin, *Clean Code*, 2nd ed., Afterword, PDF pp.594–595: trải nghiệm pair programming Hunt the Wumpus với Ward Cunningham, được giữ như một ví dụ tác giả kể lại chứ không khái quát thành bằng chứng thực nghiệm hay công thức áp dụng cho mọi codebase.
- [Release notes Go 1.18](https://go.dev/doc/go1.18) xác nhận Go 1.18 bổ sung generics; [go command reference](https://pkg.go.dev/cmd/go) đối chiếu package pattern và `-v`; [Go package testing](https://pkg.go.dev/testing), [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) và [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) được dùng để đối chiếu cách tổ chức test, thông báo lỗi hữu ích, clarity, simplicity và giới hạn abstraction. [Đặc tả phép toán số học](https://go.dev/ref/spec#Arithmetic_operators) xác nhận các toán hạng phải tương thích kiểu; [fmt](https://pkg.go.dev/fmt) và [printf analyzer](https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/printf) giải thích format verb phải khớp kiểu giá trị. Tài liệu Go mô tả ngôn ngữ và API hiện hành; chu kỳ TDD ở đây được giải thích từ sách và điều chỉnh theo kiến trúc của dự án.


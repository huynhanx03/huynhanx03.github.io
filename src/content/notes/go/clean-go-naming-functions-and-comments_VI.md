---
title: "Viết Go để người đọc theo được"
category: "Go"
tags: ["golang", "readability", "naming", "functions", "comments", "gofmt"]
description: "Dùng tên, hàm, comment và formatting để code Go bộc lộ ý định, giữ đúng hợp đồng và giúp người đọc lần theo luồng xử lý."
updated: 2026-11-28
translationKey: "go/clean-go-naming-functions-and-comments"
---

Ta mở một handler tạo đơn hàng. Trong cùng một hàm, nó kiểm tra method, đọc JSON, xác thực dữ liệu, gọi database và ghi response. Mọi câu lệnh đều có thể đúng, nhưng người đọc phải giữ nhiều chi tiết trong đầu mới hiểu được đường đi chính.

Clean Code đặt người đọc vào trung tâm. Code thường được viết một lần rồi được đọc, sửa và điều tra nhiều lần; vì vậy tên, cách chia hàm và vị trí của chi tiết ảnh hưởng trực tiếp đến chi phí thay đổi. Đây là các nguyên tắc để cân nhắc, không phải quy định rằng mọi hàm phải có đúng một số dòng hay mọi `if` phải biến thành type. Đầu Chương 3, Martin nói nắm các nguyên tắc sẽ giúp đi “90%” chặng đường; hãy đọc con số như cách nhấn mạnh của tác giả, không phải kết quả đo. Ngay sau đó, ông gọi chúng là guidelines và yêu cầu áp dụng theo bối cảnh. Ông tóm gọn chúng thành giữ mọi thứ nhỏ, có tên rõ, được tổ chức và sắp xếp hợp lý; đồng thời nhắc rằng người viết đã quen code dễ đánh giá thấp chỗ khiến người mới khó hiểu. Vì thế, khi review tên và cấu trúc, hãy thử đọc như người chưa biết thuật toán.

Ở đầu chương, Jeff Langr mô tả code “bẩn” là code buộc một developer bình thường tốn thêm công để hiểu hoặc bảo trì. Những người được tác giả hỏi nêu các lăng kính khác nhau: code làm tốt một việc, đọc như văn xuôi, thể hiện sự quan tâm tới người đến sau, hoặc diễn tiến đúng như người đọc dự đoán. Đây không phải các metric độc lập; điểm chung là người khác có thể khôi phục ý định mà không phải mò mẫm. “Developer bình thường” ở đây là cách diễn đạt của nguồn, không phải một percentile đã được đo.

Ở trang 28, Mark Seemann tóm lược code sạch bằng khả năng “vừa trong đầu”: người cùng nghề có thể hiểu nó nhiều năm sau, các phần không quá rối, tên gọi tốt, ít gây bất ngờ, dễ kết hợp và dễ bỏ đi. Đây là một lăng kính để nghĩ về chi phí đọc và thay đổi, không phải checklist mà mọi hàm phải đạt từng mục theo cùng một cách.

Bài này bắt đầu từ những dấu hiệu người đọc nhìn thấy: tên có nói đúng ý định không, hàm có giữ một mức trừu tượng không, comment có thêm thông tin đáng tin không, và cách xếp code có giúp tìm phần liên quan không. Ví dụ handler phía dưới giữ nguyên các nhánh và kết quả HTTP để ta thấy rõ phần nào thay đổi trong cách đọc.

## Code được viết một lần, nhưng được đọc nhiều lần

Tên biến, hàm, package và file là những lời giải thích nằm ngay trong cấu trúc code. Nếu người đọc phải lần ngược cả hàm mới biết `d` là số ngày đã trôi qua, hoặc `getThem` trả về những phần tử gì, thì code đang giữ lại thông tin mà tên có thể nói ngay.

Sách nhấn mạnh rằng “sạch” không có nghĩa là hoàn hảo hay không bao giờ phải sửa. Một đoạn code tốt giúp người khác dự đoán được điều nó làm, cho họ đường đi từ ý chính đến chi tiết, và không bắt họ nhớ những quy ước riêng của tác giả. Khi đã hiểu hành vi, ta có thể cải thiện từng phần nhỏ; mỗi lần sửa nên làm code dễ hiểu hơn mà không âm thầm đổi hợp đồng.

Trang 32 đặt thêm một giới hạn quan trọng: code sạch là code ta có thể sống cùng, bảo trì, mở rộng và thay đổi; mục tiêu không phải vẻ hoàn hảo bóng loáng khiến không ai dám chạm vào. Một chút dấu vết của công việc đang diễn ra không làm code thành “bẩn” nếu nó không cản trở người khác và không tích tụ thành mớ rối. Hãy giữ cấu trúc đủ rõ và đủ chăm sóc cho thay đổi tiếp theo, thay vì đánh bóng mọi chi tiết để đạt một hình mẫu tuyệt đối.

Người viết thường dành nhiều thời gian đọc code cũ để biết nơi đặt thay đổi mới. Vì vậy, trước khi sửa một hàm, hãy theo các caller và dependency liên quan để hiểu quy ước đang dùng. Sau khi hành vi đã rõ, ta có thể để lại một phần code dễ đọc hơn thay vì chỉ thêm một nhánh mới vào mớ cũ.

Tác giả minh họa điều đó bằng cách phát lại một buổi sửa code: phần lớn thời gian là cuộn giữa các hàm, kiểm tra biến khởi tạo, caller và override trước khi gõ. Từ trải nghiệm ấy, ông ước tính thời gian đọc so với viết vượt 10:1. Hãy giữ con số này như quan sát của tác giả, không phải phép đo phổ quát; cơ chế thì vẫn dễ thấy: muốn thay đổi đúng, ta phải hiểu phần code xung quanh.

## Tên gọi giữ lại ngữ cảnh

Chương 4 ghi nhận tài liệu kinh điển về đặt tên của Tim Ottinger là điểm khởi đầu rồi phát triển các nguyên tắc ấy tiếp. Câu hỏi đầu tiên khi chọn tên là: nó tồn tại vì sao, nó làm gì, và người đọc dùng nó thế nào? Nếu cần một comment mới biết câu trả lời, tên chưa tự bộc lộ ý định.

Một tên hữu ích cho biết giá trị hoặc hàm tồn tại để làm gì trong ngữ cảnh hiện tại. Tên dài hơn không tự động rõ hơn; tên cần mang đủ thông tin để người đọc không phải đoán:

~~~go
elapsedDays := time.Since(createdAt) / (24 * time.Hour)
~~~

Ở đây, `elapsedDays` nói được cả đại lượng lẫn đơn vị. Nếu scope chỉ có vài dòng và đơn vị đã hiển nhiên từ vòng lặp, tên ngắn hơn có thể hợp lý. Khi scope rộng hơn, tên như `d` hoặc `x` khiến người đọc phải tìm ngược chỗ khai báo để khôi phục ý nghĩa.

Một phép gán chú thích kiểu `d // elapsed time in days` cho thấy tên `d` đang giữ lại chính thông tin người đọc cần. Nếu phải đọc comment mới biết một biến tồn tại để làm gì, hãy thử đặt phần ý nghĩa vào tên; comment không nên làm miếng vá cho một tên mơ hồ.

Tên không chỉ dành cho người vừa viết dòng code đó. Người đọc trong cùng codebase là một cộng đồng có thể đổi thành viên; họ cần hiểu tên mà không phải học mật mã riêng của tác giả. *Clean Code* nhắc rằng chọn tên có thể tốn thời gian, nhưng thường tiết kiệm nhiều thời gian đọc và sửa về sau. Vì vậy, nếu ta tìm được tên đúng hơn, hãy đổi tên khi phạm vi sửa còn an toàn và kiểm tra lại các caller. Mục tiêu không phải đổi mọi tên theo sở thích, mà là để tên nói rõ hơn hợp đồng mà người khác đang dùng.

Tên cũng cần phân biệt khái niệm thật, không chỉ làm compiler hài lòng. `source` và `destination` có ý nghĩa khác nhau; `data`, `info`, `value1` và `value2` thường không nói được sự khác nhau ấy. Ví dụ `copyChars(a1, a2)` trong sách trở nên rõ hơn khi tham số mang tên `source` và `destination`. Nếu gặp một dãy `X1`, `X2`, `X3`, hãy hỏi các giá trị có thực sự thuộc một mảng hoặc cấu trúc dữ liệu không, hay mỗi giá trị đang có vai trò riêng; ở ví dụ sao chép, đổi tên theo vai trò là đủ, không cần tạo thêm cấu trúc. Nếu hai tên trong cùng một khu vực chỉ khác một từ mơ hồ như `ProductInfo` và `ProductData`, hãy hỏi xem chúng có thực sự là hai khái niệm riêng không.

Những tên chỉ khác bằng số hoặc từ đệm cũng không giải quyết được vấn đề. Nếu một package có `getActiveAccount`, `getActiveAccounts` và `getActiveAccountInfo`, người gọi phải tự đoán mỗi hàm trả một hay nhiều account, và `Info` bổ sung thông tin gì. Tên khác nhau nên chỉ ra hợp đồng khác nhau; nếu hai hàm cùng làm một việc, hãy thống nhất tên thay vì để cách viết gây cảm giác chúng khác nhau. Tên như `CustomerObject`, `NameString` hay `accountTable` cũng có thể lặp lại vai trò hoặc chi tiết kiểu dữ liệu mà context đã cho. Chú thích 3 nêu `klass` là cách viết né từ dành riêng `class`; compiler có thể chấp nhận tên đã đổi chính tả, nhưng cách viết ấy không làm cho hai khái niệm trở nên khác nhau. Nếu một từ bị ngôn ngữ dành riêng, hãy chọn tên có nghĩa đúng với vai trò riêng của giá trị.

Tránh để tên gợi ra thông tin sai. `accountList` khiến người đọc có thể hiểu kiểu dữ liệu là list cụ thể, dù giá trị thật là map hoặc slice. Ngay cả khi hôm nay nó đúng là một `List`, tên miền `accounts` thường bền hơn vì không khóa code vào cấu trúc chứa hiện tại. Cũng cần tránh các tên gần giống nhau nhưng khác ít ký tự, vì người đọc khó phân biệt trong code review, tìm kiếm và gợi ý tự động. Cùng một khái niệm nên được viết nhất quán; khác chính tả mà không khác nghĩa tạo ra tín hiệu giả. Một số font còn khiến chữ `l` và `O` trông giống số `1` và `0`, nên tránh các tổ hợp tên buộc người đọc phải phân biệt chúng bằng mắt.

Tên tốt có thể tạo thành một hệ thống để người đọc suy ra miền bài toán. Trong ví dụ Minesweeper ở sách, `getThem`, `theList`, `list1`, `x[0]` và số `4` không cho biết hàm lọc ô nào. Khi đổi sang `getFlaggedCells`, `gameBoard`, `cell` và `FLAGGED`, người đọc biết đây là các ô đã được đánh dấu trên bàn chơi. Chú thích của sách xác định Minesweeper là trò chơi thập niên 1990 đi kèm Windows 3.11; chi tiết lịch sử này giúp nhận diện ví dụ, còn bài học nằm ở cách tên giải thích miền dữ liệu. Một kiểu `Cell` còn có thể thay mảng số nguyên bằng dữ liệu có nghĩa và giấu giá trị trạng thái phía sau một phép kiểm tra. Có thể diễn đạt ý đó trong Go bằng tên miền rõ ràng:

~~~go
type cellStatus uint8

const (
    cellCovered cellStatus = iota
    cellFlagged
)

type cell struct {
    status cellStatus
}

func flaggedCells(gameBoard []cell) []cell {
    var flagged []cell
    for _, cell := range gameBoard {
        if cell.status == cellFlagged {
            flagged = append(flagged, cell)
        }
    }
    return flagged
}
~~~

Ở đây, `cell` chỉ giữ dữ liệu; phép lọc nằm trong hàm riêng, phù hợp với quy ước của hệ thống rằng model không chứa business logic. Số phép toán và vòng lặp không đổi đáng kể, nhưng giờ tên đã cho biết `4` trước đây đại diện cho điều gì và kết quả dùng để làm gì. Khi nhiều code gọi cùng quy tắc, ta có thể tách phép kiểm tra ra một hàm như `isFlagged`; không cần thêm abstraction nếu nó chỉ khiến người đọc phải nhảy thêm mà không làm lộ nghĩa.

Tên có thể đến từ miền bài toán hoặc miền giải pháp. `invoice`, `tenant` và `subscription` giúp mô tả nghiệp vụ; `queue`, `parser`, `Visitor` và `FIFO` mô tả kỹ thuật quen thuộc với lập trình viên. Ở phần code diễn đạt chính sách nghiệp vụ, dùng từ trong domain và hỏi chuyên gia nếu nghĩa chưa rõ; ở phần cài đặt thuật toán, dùng thuật ngữ máy tính chuẩn để đồng nghiệp không phải đổi qua lại giữa tên riêng của dự án và một khái niệm họ đã biết. Đừng ép mọi tên thành văn xuôi nghiệp vụ hoặc toàn thuật ngữ kỹ thuật.

Tên nên đọc được thành lời và dễ tìm trong codebase. Một tên gây cười có thể vui với tác giả nhưng khó hiểu với người mới; sách đưa ví dụ `genymdhms` cho timestamp gồm thời điểm khởi tạo và cập nhật. Nhóm phải học cách phát âm một chuỗi viết tắt thay vì nói về `generated`, `modified` và `recordID`. Các tên như `generatedAt`, `modifiedAt` và `recordID` dùng từ có nghĩa mà đồng đội có thể đọc, nói và tìm lại. Một ký tự như `e` hoặc hằng số `7` thường khó tìm hơn tên mô tả như `maxRetries`; tên một chữ cái vẫn hợp lý trong vòng lặp ngắn hoặc lỗi quen thuộc, miễn là ngữ cảnh đủ hẹp.

Khả năng tìm kiếm còn giúp phân biệt một con số có ý nghĩa với các chỗ tình cờ dùng cùng giá trị. Nếu số `5` là số ngày làm việc trong tuần, tìm `5` có thể trả cả dữ liệu, phép tính và ví dụ không liên quan. Đặt tên cho đại lượng giúp ta tìm đúng nơi dùng và hiểu đơn vị:

~~~go
const (
    realDaysPerIdealDay = 4
    workDaysPerWeek     = 5
)

estimatedDays := 10
realWeeks := estimatedDays * realDaysPerIdealDay / workDaysPerWeek
fmt.Println(realWeeks) // 8
~~~

Ở đây, tên cho biết 4 và 5 đang chuyển đổi đơn vị nào. Tên như `sum` vẫn chưa nói nhiều về ý nghĩa, nhưng ít nhất có thể tìm thấy ổn định; nếu scope đủ rộng, hãy chọn tên gắn với kết quả miền bài toán. Độ dài hợp lý phụ thuộc số nơi một giá trị được nhìn thấy: tên ngắn có thể đủ trong vài dòng, còn giá trị được dùng ở nhiều chỗ thường cần tên riêng để tìm kiếm an toàn.

Tên cũng cần nói được khi trao đổi và có thể tìm bằng công cụ tìm kiếm trong repo. Tránh mã hóa kiểu dữ liệu hay phạm vi vào tiền tố như `strName`, `m_count` hoặc `pCustomer`; kiểu Go và vị trí khai báo đã cung cấp những thông tin đó. Tên như vậy nhanh lỗi thời khi kiểu hoặc cấu trúc thay đổi.

Chọn loại từ theo vai trò: type thường là danh từ (`Customer`), hàm và method thường là động từ (`Save`, `DeletePage`). Trong Go, getter thường là `Owner()` chứ không cần `GetOwner()`; setter nếu thực sự cần có thể là `SetOwner`. Interface một method thường dùng tên chỉ tác nhân như `Reader` hoặc `Writer`. Đây là quy ước giúp call site đọc tự nhiên, không phải mẫu áp vào mọi trường hợp.

Trong Go, tên package xuất hiện trước tên được export: người dùng thấy `json.Decoder`, `http.Handler` hoặc `bytes.Buffer`. Vì vậy, package thường nên có tên ngắn, đơn, mô tả thứ nó cung cấp; type không cần lặp lại tên package. Quy ước Go dùng `MixedCaps`/`mixedCaps`, còn chữ cái đầu viết hoa cũng quyết định một tên có được export hay không. Các tên quá ngắn nên ở trong scope ngắn; tên receiver nhất quán theo type giúp các method đọc như một nhóm.

Tên package Go thường là một từ viết thường, không có dấu gạch dưới hay kiểu `camelCase`; `http`, `json` và `bytes` cho thấy package qualifier đã tạo đủ ngữ cảnh cho tên bên trong. Tránh đặt tên chung chung như `util`, `common` hay `misc` nếu một tên cụ thể hơn có thể nói rõ package cung cấp gì. Sách dùng namespace phân cấp `spacewar.ui.tactical-scan` để minh họa rằng tên đầy đủ có thể dài; alias trong phạm vi nhỏ có thể ngắn như `ts`, còn phạm vi lớn hơn cần alias dễ hiểu hơn. Với Go, giữ tên import mặc định khi đã rõ; chỉ đặt alias khi nó tránh xung đột hoặc làm lời gọi dễ đọc, và không chép nguyên cú pháp alias của ngôn ngữ khác. Tên hàm cũng phụ thuộc scope: `New` có thể đủ trong `json.NewDecoder`, còn helper `new` trong một file có thể cần nói rõ nó tạo ra đối tượng nào.

### Độ dài tên cần theo phạm vi sử dụng

Với biến, phạm vi càng rộng thì tên thường cần mang nhiều thông tin hơn. `i` có thể vừa đủ trong vòng lặp vài dòng vì cả khai báo và cách dùng đều nằm trước mắt; một biến package-level tên `n` thì buộc người đọc phải tìm ngược để đoán nó đếm gì. Tham số và biến cục bộ thường có thể gọn hơn vì sống trong một hàm; trường dùng khắp một type hoặc biến dùng toàn package cần tên giữ được ý nghĩa ở nhiều chỗ. Với ngôn ngữ có property trông như biến nhưng thực chất là hàm, sách áp dụng cùng quy tắc theo scope; trong Go, hãy phân biệt field với method theo quy ước của ngôn ngữ. Đây là cách cân nhắc theo lượng context người đọc có thể nhìn thấy, không phải quota độ dài.

Tên hàm và type chịu một áp lực khác tên biến. Theo gợi ý của sách, scope rộng thường đi cùng tên function ngắn vì hàm có nhiều caller và nhiệm vụ tổng quát hơn; sách đối chiếu `open` với `openFileAndThrowExceptionIfNotFound`. Helper private hẹp có thể cần tên dài hơn để nói rõ một bước chuyên biệt. Type hoặc class công khai cũng thường cần tên gọn, còn type private hay lồng bên trong có thể mang thêm ngữ cảnh. Tên test được phép dài để ghi rõ tình huống mà test mô tả. Trong Go, qualifier của package đã cung cấp context cho lời gọi như `json.NewDecoder`; nhưng đừng rút ngắn tên đến mức caller không còn biết hành động hay kết quả là gì. `decodeCreateOrderBody` có thể hợp lý cho một bước riêng tư hẹp, trong khi một hàm được gọi rộng cần tên ngắn hơn nhưng vẫn chính xác. Hãy xem đây là đánh đổi theo phạm vi và caller, không phải công thức độ dài.

### Đừng mã hóa type hay phạm vi vào tên

Các tiền tố như `str`, `p`, `m_` hoặc `I` buộc người đọc giải mã một ngôn ngữ phụ. Sách kể rằng Fortran từng dùng chữ cái đầu để mã hóa type, còn BASIC đời đầu giới hạn tên còn một chữ cái và một chữ số. Hungarian notation phát triển cách mã hóa này sâu hơn; chú thích 5 ghi tên đó theo Charles Simonyi, kiến trúc sư gốc Hungary làm việc ở Microsoft thời DOS. Cách ghi type từng giúp trong Windows C API khi một giá trị có thể là handle số nguyên, pointer hoặc nhiều kiểu string mà compiler C không kiểm tra được. Go có type system và compiler kiểm tra chúng, còn editor có thể chỉ rõ field và method, nên phần mã hóa ấy thường chỉ tăng công phải giải mã. Nếu `phoneString` đổi type thành `PhoneNumber` mà tên không đổi, tên bắt đầu nói sai. Dùng `phoneNumber` cho nghĩa và để khai báo cho biết type. Tương tự, receiver và cấu trúc type đã cho biết phạm vi field, nên `description` thường rõ hơn `m_dsc`.

Interface cũng không cần tiền tố `I`. Ví dụ `ShapeFactory` trong sách đến từ pattern Abstract Factory: người dùng cần biết capability tạo shape, không cần tên nói lại rằng hợp đồng là interface. Concrete type có thể nói nơi hoặc cách nó thực hiện capability ấy. Nếu cần phân biệt abstraction với implementation, hãy chọn tên mô tả vai trò thực như `httpShapeFactory`, không tự động dùng `IShapeFactory` và `ShapeFactoryImp`; chú thích 6 dẫn về sách *Design Patterns*. Tên implementation thay đổi theo hành vi; suffix `Imp` tự nó chưa giải thích gì.

### Chọn từ loại và một vốn từ nhất quán

Type thường là danh từ số ít (`Customer`, `AddressParser`); biến giữ nhiều phần tử thường dùng số nhiều (`customers`). Hàm và method thường bắt đầu bằng động từ mô tả hành động (`save`, `deletePage`, `sort`). Cách đặt tên accessor phụ thuộc ngôn ngữ: JavaBeans dùng tiền tố `get`, `set`, `is`, nhưng Go thường viết getter là `Owner()` thay vì `GetOwner`; setter nếu thật sự cần có thể là `SetOwner`. Nếu nhóm đã có một quy ước ổn định, hãy giữ cách gọi quen thuộc thay vì đổi chỉ để theo sở thích của người viết sách. Với constructor, Go không overload theo danh sách tham số như Java; nếu có nhiều cách khởi tạo, tên như `NewFromReader` có thể giải thích khác biệt ở call site thay vì bắt người đọc so các giá trị positional.

Go không có keyword arguments. Sách minh họa bằng `sort(iterable, *, key=None, reverse=False)`: caller có thể nêu rõ `key` hoặc `reverse` thay vì nhớ vị trí của từng cờ. Trong Go, một struct options có field được đặt tên hoặc các hàm riêng theo hành động có thể làm call site rõ hơn; chỉ thêm chúng khi giúp caller, không phải để bắt chước cú pháp ngôn ngữ khác. [Bài về hợp đồng hàm](/vi/notes/go/functions/) phân tích cách chọn đầu vào và signature.

Tránh tên chỉ vui với người viết. `HolyHandGrenade` có thể là một câu đùa quen với nhóm hiện tại nhưng không nói rõ một hàm thực sự xóa dữ liệu; `deleteItems` cho caller biết tác động. Sách cũng cảnh báo slang như `whack` để nói “kill” hoặc `eatMyShorts` để nói “abort”: đồng đội không cùng văn hóa có thể không suy ra ý định. Tương tự, một khái niệm nên có một tên ổn định trong cả codebase: nếu cùng một khoản tiền lúc gọi là `amount`, lúc là `fee`, lúc là `cost`, người đọc phải tự đoán đó là một khái niệm hay ba khái niệm. Hãy thống nhất vốn từ với nhóm và rà các tên trong IDE, chẳng hạn outline view để xem danh sách method mà không mở từng hàm. Domain-Driven Design gọi vốn từ thống nhất giữa nhóm kỹ thuật và domain là *Ubiquitous Language*; tên nên nhất quán với những người thật sự dùng và bảo trì hệ thống.

Đừng lặp context vào mọi tên. Trong package `payment`, type `payment.Invoice` thường thừa chữ `Payment`; ngược lại, một biến `state` đứng một mình có thể mơ hồ. Đừng thêm tiền tố dự án vào mọi type chỉ để nhóm chúng lại: nếu mọi type bắt đầu bằng `GSD`, gõ G trong IDE sẽ đưa ra cả danh sách dài thay vì một context hữu ích. Tên `GSDAccountAddress` trong ví dụ dài 17 ký tự có 10 ký tự bị tác giả xem là thừa hoặc không liên quan; `Address` là tên type rõ hơn, còn `accountAddress` hoặc `customerAddress` có thể mô tả biến đang giữ một instance. Nếu phải phân biệt loại địa chỉ, hãy thêm đúng khác biệt như `PostalAddress`, `MAC` hoặc `URI`, không thêm namespace thừa. Thêm context khi nó phân biệt khái niệm; bỏ context khi package, type hoặc hàm đã nói điều đó.

Ta có thể gom dữ liệu địa chỉ vào một type chỉ chứa field:

~~~go
type address struct {
    firstName, lastName       string
    street, houseNumber       string
    city, state, postalCode   string
}
~~~

Khi một hàm nhận `address`, các field `state` và `city` cùng thuộc một khái niệm; đứng riêng trong một hàm dài, `state` có thể là bang địa lý hoặc state của state machine. Đặt chúng vào context có tên giúp cả người đọc lẫn compiler giữ quan hệ đó. Đây là gom dữ liệu, không phải đưa hành vi vào model.

Sách nêu cùng vấn đề với tọa độ địa lý: thay vì rải latitude, longitude và các thành phần giờ–phút–giây thành nhiều số gần giống nhau, một type `location` có thể gom chúng thành một vị trí có nghĩa. Đây là *Primitive Obsession*, một code smell được sách *Refactoring* gọi tên: ta giữ quá lâu những giá trị rời rạc dù chúng thường được hiểu và truyền cùng nhau.

Trang 110–111 minh họa vấn đề tương tự bằng hàm tạo thông báo thống kê lượt đoán. Các biến `number`, `verb` và `pluralModifier` chỉ sáng nghĩa sau khi đọc cả hàm; chúng cùng là các mảnh của một `GuessStatisticsMessage`. Tách quyết định số lượng thành một bước có tên và gom các mảnh vào một kiểu dữ liệu có thể làm quan hệ hiện ra. Trong Go, có thể giữ struct chỉ làm dữ liệu rồi để hàm formatter hoặc service xử lý chúng; không cần biến struct thành nơi chứa business logic. Chỉ tách khi context chung và trách nhiệm thật sự giúp người đọc theo code dễ hơn, không tách mỗi biến thành một kiểu riêng.

Có một lỗi biên tập nhỏ trong nguồn: câu dẫn gọi listing là “Python code”, nhưng đoạn hiển thị dùng cú pháp giống Java (`private`, `String`, dấu chấm phẩy). Ta chỉ mượn ví dụ để hiểu cách tạo context cho tên; không xem listing đó là cú pháp Python hay Go.

Ví dụ của sách có ba nhánh: count bằng 0 tạo “no / are / s”, count bằng 1 tạo “1 / is / không có hậu tố”, còn count lớn hơn 1 dùng con số thật, “are” và hậu tố số nhiều. Ba chuỗi này không phải ba khái niệm độc lập; chúng phối hợp để tạo một message. Bảng dưới làm lộ mối quan hệ trước khi ta chọn cách tổ chức code:

| `count` | `number` | `verb` | `pluralModifier` |
| --- | --- | --- | --- |
| `0` | `no` | `are` | `s` |
| `1` | `1` | `is` | *(rỗng)* |
| Lớn hơn `1` | Số thực tế | `are` | `s` |

### Chọn tên theo người sẽ đọc

Không có một danh sách tên hay công thức áp dụng tự động cho mọi codebase. Ta cần vốn từ và hiểu biết về những người sẽ đọc phần code đó. Khi sang dự án mới, hãy kiểm tra lại: ai là audience, từ nào nhóm này đã hiểu, và từ nào nghe lạ hoặc có nghĩa khác ở đây? Với thuật ngữ nghiệp vụ, trao đổi với người dùng hoặc chuyên gia domain; với thuật ngữ kỹ thuật, dùng vốn từ chung của lập trình viên. Tên hợp với một nhóm có thể không hợp với nhóm khác.

Chọn tên là quá trình lặp lại. Ta có thể tạm dùng một tên chưa tốt khi đang tìm hiểu, rồi đổi nó khi đã hiểu rõ hơn. Sách dẫn Josh Kerievsky nhắc rằng viết tốt dựa trên việc sửa lại; tên cũng có thể được xem như bản thảo cần chỉnh, không phải quyết định bất biến ngay lần đầu. Dùng IDE hoặc tìm kiếm để sửa mọi tham chiếu liên quan thay vì bắt cả nhóm phải nhớ tên cũ. Trong một codebase nội bộ, đừng để nỗi sợ bị phản đối ngăn việc cải thiện tên; nếu tên là API công khai mà bên ngoài đang dùng, hãy tính thêm hợp đồng tương thích và cách chuyển caller.

Người đọc không cần thuộc lòng mọi tên nếu codebase có công cụ tìm kiếm, điều hướng và gợi ý tốt. Hãy giúp họ nhìn ra ý chính như khi đọc một đoạn văn, phương trình hay bảng: tên rõ tạo đường vào ý nghĩa, còn chi tiết vẫn có thể được tìm bằng công cụ.

Tên cũng cần theo kịp cách ta hiểu bài toán. Trong ví dụ thuê phòng ở Chương 3 của *Clean Code*, tác giả đổi `ItemList` thành `RentalReceipt` vì nó không còn chỉ là danh sách mà đã đại diện cho trạng thái cuối của đơn; ông đổi `Statement` thành `RentalOrder` để tên nói đúng vai trò mới. Khi hệ thống có thêm khái niệm, những tên chính xác giúp người đọc giữ chúng tách bạch trong đầu. Xem [bài về dependency và package](/vi/notes/go/packages-cohesion-and-dependencies/) để theo dõi cách ranh giới đó được hình thành.

### Tránh để biến che khuất package

Go cho phép biến cục bộ trùng tên với package đã import. Ở ví dụ dưới đây, biểu thức bên phải được đọc khi khai báo biến mới chưa bắt đầu có hiệu lực; sau dòng đó, `redis` là biến và tên package không còn truy cập được trong scope của biến:

~~~go
redis := redis.NewClient()
value, err := redis.Get("session:42")
~~~

Đây là lỗi #14 trong *100 Go Mistakes*. Tên như `redisClient` giữ lại vai trò của biến và không che khuất qualifier của package:

~~~go
redisClient := redis.NewClient()
value, err := redisClient.Get("session:42")
~~~

Nếu cần giữ tên biến, có thể đặt alias có nghĩa cho import, chẳng hạn `redisapi "example.com/cache/redis"`, rồi gọi `redisapi.NewClient()`. Alias là cách xử lý một collision cụ thể; đừng đổi tên import hàng loạt khi tên package gốc vốn đã rõ. Dot import thường làm mờ nguồn gốc của tên nên không phải lối thoát mặc định.

Nguyên tắc này cũng áp dụng cho tên có sẵn của Go. Một biến cục bộ tên `copy` có thể che built-in `copy` trong scope của nó, khiến lời gọi `copy(dst, src)` không còn gọi được hàm dựng sẵn. Go cho phép che tên như vậy, nhưng tên biến theo vai trò — chẳng hạn `copyCount` hoặc `copyFn` — giúp người đọc nhận ra ngay đó là giá trị nào. Chỉ dùng import alias khi alias ấy làm tên package ở call site rõ hơn; dot import khiến người đọc phải tìm nơi khai báo của những tên vốn nên có qualifier.


Một quy tắc thực tế là đọc lời gọi như người dùng package sẽ đọc nó: qualifier đang chỉ package nào, biến nào, hay receiver nào? Nếu phải dừng lại để phân biệt, hãy đổi tên theo ý nghĩa chứ đừng thêm số hoặc hậu tố `Info`.

## Hàm nên kể một bước có ý nghĩa

Chương mở bằng lịch sử của đơn vị tổ chức chương trình: ban đầu, lập trình viên ghi lại routine hữu ích rồi chép nó vào chương trình; về sau, máy hỗ trợ lệnh gọi subroutine; đến thời Fortran và PL/1, hàm nhận tham số và trả kết quả trở thành cách tổ chức chính. Martin gọi function là lớp tổ chức đầu tiên trong chương trình hiện đại.

Một hàm dễ đọc có tên diễn tả hành động và phần thân triển khai cùng một mức trừu tượng. Khi tên là `createOrder`, các dòng bên trong nên mô tả các bước lớn như đọc yêu cầu, kiểm tra, lưu và trả kết quả; chi tiết kiểm tra JSON có thể nằm trong hàm con tên rõ nghĩa. Martin mở đầu bằng lời nhắc “nhỏ”, nhưng các con số trong chương là kinh nghiệm của tác giả chứ không phải hạn mức. Ông kể mình từng viết hàm dài hàng nghìn dòng, rồi dần rút xuống vài trăm, vài chục và khoảng một tá dòng. “Một màn hình” của ông dựa trên terminal 24 dòng, trong đó chừa bốn dòng cho phần điều khiển; Kent Beck được dẫn như ví dụ về các hàm 2–4 dòng trong chương trình test-first Sparkle năm 1999. Điều làm ví dụ ấy thuyết phục Martin không chỉ là số dòng: mỗi hàm có tên gợi đúng việc, nhìn qua đã hiểu, kể một bước và dẫn tự nhiên sang bước tiếp theo. Những mốc ấy giúp hình dung độ tập trung, không phải quy tắc cho Go. Hãy hỏi hàm có diễn đạt một bước rõ và người đọc có theo được nó không, thay vì đếm dòng.
Khi nhiều điều kiện lồng nhau làm đường thành công khó nhìn, có thể xử lý trường hợp kết thúc sớm trước rồi để phần chính chạy thẳng hơn. Nhưng guard clause chỉ tốt khi nó làm thứ tự quyết định dễ hiểu; tách điều kiện thành nhiều helper cũng có thể khiến người đọc phải lần theo quá nhiều nơi. Sau khi đổi cấu trúc, hãy kiểm tra lại các trường hợp và kết quả quan sát được thay vì mặc định rằng ít thụt lề hơn đồng nghĩa với ít lỗi hơn.

Martin gọi hàm nhỏ là văn xuôi tốt khi block điều kiện chủ yếu gọi một thao tác có tên rõ, chẳng hạn `if employee.shouldBePaidToday() { employee.pay() }`: đọc tên cạnh `if` là hiểu quyết định rồi hành động. Vì vậy block thường chỉ một hoặc hai dòng và độ lồng nhau thường nông, khoảng một hoặc hai mức thụt lề. Đây là xu hướng giúp code dễ đọc, không phải giới hạn cứng; tác giả cũng cảnh báo có hàm đọc tốt hơn nếu không bị bẻ thành nhiều helper bốn dòng.

Sách dùng hình ảnh một câu chuyện đọc từ trên xuống: hàm bên ngoài cho biết việc gì xảy ra, rồi lời gọi tiếp theo mở ra một mức chi tiết thấp hơn. Tên hàm thường là động từ hoặc cụm động từ. Tên ở package rộng có thể ngắn vì qualifier đã tạo ngữ cảnh (`http.NewRequest`); helper riêng tư trong type có thể cần tên cụ thể hơn để nói nó kiểm tra điều gì.

Hàm nhỏ có ích khi nó làm lộ ra một khái niệm, đặt tên cho một quyết định hoặc giữ một tầng xử lý. Nhưng nếu mỗi dòng được bọc trong một helper chỉ chuyển tiếp sang dòng tiếp theo, người đọc phải nhảy nhiều nơi mà không hiểu thêm. John Ousterhout và Martin bất đồng về mức chấp nhận sự phụ thuộc chặt: Ousterhout nghiêng về gộp hai hàm nếu phải hiểu hàm này mới hiểu được hàm kia; Martin chấp nhận một ít liên hệ như vậy nếu hàm gọi và hàm được gọi vẫn đi xuống từng tầng ý nghĩa, đồng thời nằm theo thứ tự dễ đọc. Đây là đánh đổi giữa số lần nhảy và độ rõ của từng bước, không phải luật phải luôn tách hoặc luôn gộp.

Chương 3 minh họa điều này bằng hàm Java `getPreviousDayOfWeek`: sau khi chuyển kiểm tra weekday sang `checkWeekdayArgument` và phép tính sang `daysBefore`, hàm chính đọc gần như một câu lệnh — xác thực rồi lùi đúng số ngày. Ở trang kế, “Future Bob” muốn đổi biểu thức có dấu trừ thành tên `subtractDays`. Đây là gợi ý nhỏ về cách tên có thể làm ý định rõ hơn, không phải yêu cầu rằng mọi phép trừ cần helper. Trong Go cũng vậy: hãy đặt tên cho phép tính khi tên giúp người đọc hiểu quy tắc hoặc giảm nhầm lẫn; nếu helper chỉ che một phép toán hiển nhiên, nó có thể làm đường đọc dài thêm.

### Một mức trừu tượng giúp luồng code dễ theo dõi

Hãy hình dung một hàm trộn ba việc: lặp qua đơn hàng, tính giá chi tiết, rồi tăng điểm thưởng. Vòng lặp là ý chính; công thức giá và luật điểm là chi tiết thấp hơn. Khi các tầng này xen kẽ, người đọc khó biết đâu là ý chính, đâu là chi tiết triển khai; những chi tiết mới cũng dễ tiếp tục chất thêm vào hàm, như một “broken window” kéo theo nhiều “broken window” khác.

Tách các bước có tên giúp đường đi rõ hơn:

~~~go
func (s *Statement) makeStatement() string {
    s.clearTotals()
    return s.makeHeader() + s.makeDetails() + s.makeFooter()
}
~~~

Người đọc đã biết cấu trúc statement mà chưa cần xem phép tính tổng. Nếu muốn kiểm tra chi tiết, họ có thể lần tiếp xuống `makeDetails` rồi tới hàm xử lý một rental. Thứ tự đó tạo một lối đọc có định hướng; Go không bắt buộc khai báo hàm theo thứ tự này, nên hãy chọn cách tổ chức khiến người đọc của package tìm được bước tiếp theo. Tác giả mô tả cách làm theo chiều sâu trước: tạo một phiên bản chạy được, rồi refactor để luồng cấp cao hiện ra và từng hàm đi xuống một mức chi tiết. “Làm cho chạy được, rồi làm cho đúng cấu trúc hơn” là cách tìm ra ranh giới trong lúc phát triển; nó không phải lý do để giữ lại một hàm rối trong phiên bản cuối. Sau mỗi lần tách, cần giữ nguyên hành vi cần có và kiểm tra lại các nhánh đã bị di chuyển.
### Module là tập hợp có liên kết, không phải một file hay một class

Trong Chương 11, “module” là một nhóm hàm và biến có ranh giới. Nó có thể nằm trong một class, nhiều class hoặc không có class; có thể trải trên một file hoặc nhiều file. Tác giả đặt trọng tâm vào độ liên kết giữa các hàm và dữ liệu, không phải đường kẻ giữa các file. “Component” là một tên gọi khác cho module. Các hàm public tạo bề mặt để caller sử dụng; hàm private giữ phần cài đặt bên trong. Martin mượn từ *A Philosophy of Software Design* của John Ousterhout cách nói “interface hẹp, implementation sâu”: người gọi cần ít thao tác để dùng một module, còn module tự gánh phần chi tiết phức tạp.

Khi chuyển ý này sang Go, đừng đồng nhất module của sách với một class hay một file. Package thường là ranh giới mã nguồn đáng xem xét: identifier viết hoa được truy cập từ package khác, identifier viết thường vẫn dùng được giữa các file cùng package. Chia file không tự tạo encapsulation; cohesion và API package mới là điều quyết định. Bài [cohesion và ranh giới package](/vi/notes/go/packages-cohesion-and-dependencies/) đi sâu vào cách đặt ranh giới. Nếu `Statement` là model trong repo, đừng đặt business method lên nó; hãy giao orchestration cho service/usecase hoặc một formatter chuyên trách, còn model giữ dữ liệu thuần.

### Mỗi lời gọi đưa người đọc xuống một nấc

Tên `makeStatement` trong ví dụ RentalStatement cho biết việc cần làm mà chưa tiết lộ cách làm; thân hàm kể quy trình ở mức cao: xóa tổng cũ, ghép header, details và footer. `makeDetails` đi xuống một mức: lặp qua rental và gọi `makeDetail`. `makeDetail` mới tính giá, điểm và dòng hiển thị. Ngược lại, `clearTotals` đã đến đáy: hai phép gán cho thấy chính xác việc xóa tổng nghĩa là gì. Các hàm như một cây lời gọi, từ public entry point xuống các helper; mỗi helper nên nói ở một tầng ý nghĩa nhất quán.

Đó là Stepdown Rule: thường đi xuống từng mức trừu tượng một, không trộn điều phối cấp cao với switch và công thức thấp hơn trong cùng đoạn. Trong lập trình cấu trúc thập niên 1970–1980, cách tổ chức này được gọi là *functional decomposition*: hàm cấp cao phân rã thành một cây lời gọi ở các mức thấp hơn. Martin thừa nhận đôi khi ông để hai mức trong một hàm và gọi quy tắc này là mặc định của mình, không phải luật bắt buộc. Hãy dùng phán đoán: nếu một extraction có tên diễn đạt được ý nghĩa và làm luồng dễ kiểm tra hơn, thử tách rồi đọc lại; nếu tên chỉ nhắc lại cú pháp hoặc bắt người đọc mở nhiều nơi, ranh giới ấy chưa giúp.

### Bài báo giải thích vì sao luồng đó “lịch sự”

Một bài báo có tiêu đề cho người đọc biết chủ đề, đoạn mở đầu tóm tắt câu chuyện, rồi mới tăng dần chi tiết. Tác giả mô tả cách đọc ấy bằng vòng lặp `while (interested) readMore;`: đọc tiếp khi còn quan tâm và dừng khi đã có đủ. Martin muốn module cũng hoạt động như vậy: tên module cho biết ta có đang ở đúng chỗ không; phần đầu phơi bày policy và thuật toán cấp cao; đi xuống thì gặp ngày tháng, công thức và chi tiết thấp hơn. Một module trộn hai chủ đề giống một bài báo ghép hai câu chuyện và thường làm trách nhiệm khó nhận ra. Footnote của sách gọi việc giữ một chủ đề là Single Responsibility Principle; đây là một cách nối hình ảnh với nguyên tắc, không phải phép kiểm tra tự động.

“Lịch sự” còn liên quan đến lượng công sức để trả lời một câu hỏi nhỏ. Nếu caller gọi `makeStatement()` và ta chỉ muốn biết footer có được ghép không, vài lời gọi có tên trả lời điều đó nhanh; ta quay lại luồng trước mà ít mất tập trung. Với `statement()` dài khoảng 30 dòng, trước tiên phải suy ra một danh từ là hành động gì, rồi đọc qua khởi tạo, loop, switch, format và cộng tổng mới biết footer chạy ở đâu. Tác giả gọi đó là thô lỗ vì code bắt người đọc xử lý mọi chi tiết trước khi lộ ý định. Ông đối chiếu khoảng hai giây để kiểm tra lời gọi đã tách với một-hai phút để lần qua hàm cũ; đây là minh họa của ông về chi phí mất mạch nghĩ, không phải benchmark. Đây là lập luận về khả năng theo dõi và chuyển ngữ cảnh, không phải bằng chứng rằng hàm dài luôn chậm hay sai.

### Tránh chuyến tàu lượn giữa các tầng ý nghĩa

Tác giả gọi việc liên tục đổi tầng là “abstraction roller coaster”. Trong `statement()` cũ, khởi tạo hai tổng là chi tiết thấp; sau đó ta phải suy ra phần header ở mức cao, bắt đầu loop, rơi xuống switch và công thức từng loại phim, rồi quay lại format và cộng tổng. Mỗi lần nhảy, người đọc phải giữ câu hỏi ban đầu trong đầu trong lúc giải quyết một chi tiết khác. “Tàu lượn” là hình ảnh của Martin về việc mất mạch đọc, không phải thước đo định lượng.

Code thường hình thành theo cùng kiểu lượn: ta viết một bước, nhận ra cần khởi tạo thêm biến, rồi quay lên sửa loop hoặc thêm điểm thưởng. Martin mượn câu “First, make it work. Then, make it right” của Kent Beck để nói rằng chạy được chưa phải lúc dừng; sau đó hãy tách và sắp xếp cây lời gọi theo con đường người đọc cần đi. Ông không áp dụng các quy tắc này máy móc, nhưng xem chúng là mặc định tốt nếu không có lý do khác. Trong Go, giữ test và hợp đồng hành vi trong lúc refactor; việc làm luồng dễ đọc hơn không cho phép đổi kết quả ngoài ý muốn.

Thứ tự khai báo cũng phụ thuộc ngôn ngữ. Footnote nêu Clojure như ví dụ phải khai báo trước khi dùng, nên chi tiết thấp có thể nằm phía trên và policy cao hơn phía dưới. Stepdown mô tả cách người đọc lần theo mức ý nghĩa; nó không buộc mọi ngôn ngữ sắp xếp text giống nhau.

Clean Code gom một số đặc tính của hàm thành năm gợi ý: *nameable*, *insulated*, *homogeneous*, *contextual* và *pure*. Đổi thứ tự sẽ thành PINCH; chữ viết tắt này giúp nhớ các thuộc tính, còn thứ tự trình bày của sách đi từ tên và ranh giới đến cách xử lý rồi mới xét ngữ cảnh, tính thuần.

| Gợi ý | Câu hỏi khi đọc Go |
| --- | --- |
| Có tên rõ | Tên hàm có mô tả hành động mà không tiết lộ thuật toán không cần thiết? |
| Được cô lập | Hàm nhận đủ dữ liệu qua tham số/receiver và có đầu ra, side effect dễ nhận biết không? |
| Cùng mức | Các dòng đang diễn đạt cùng tầng ý nghĩa hay trộn điều phối với chi tiết? |
| Có ngữ cảnh | Hàm thuộc package, type hoặc luồng nào; phần nào là API và phần nào là triển khai? |
| Thuần theo quan sát | Kết quả có phụ thuộc đầu vào, và người gọi có quan sát được thay đổi state bên ngoài không? |

“Cô lập” không có nghĩa là mọi hàm phải thuần. Handler lưu đơn hàng hay repository cập nhật database có side effect theo đúng nhiệm vụ. Ranh giới trở nên dễ hiểu khi phần tính toán thuần, như tổng một nhóm giá trị, không tự đọc đồng hồ, gọi mạng hay thay đổi state dùng chung.

Một hàm thuần được xác định từ góc nhìn bên ngoài: kết quả phụ thuộc vào đầu vào và lời gọi không làm thay đổi trạng thái mà caller khác quan sát được. Hàm vẫn có thể dùng biến cục bộ và cập nhật accumulator; phép gán cục bộ không tự làm nó mất tính thuần. Tính thuần thường giúp đọc, kết hợp và kiểm tra hàm dễ hơn, nhưng không phải mục tiêu để ép mọi I/O vào abstraction.

### Purity phụ thuộc vào điều người gọi quan sát được

Một hàm thuần tạo ánh xạ từ đầu vào sang kết quả mà không làm thay đổi trạng thái bên ngoài mà caller hoặc goroutine khác quan sát được. Điều đó giúp kết quả dễ kết hợp, kiểm tra và tính toán song song; nếu mọi dependency đều nằm trong đầu vào, ta còn có thể cache kết quả để đổi thời gian chạy lấy bộ nhớ. Đổi lại, cache tiêu tốn bộ nhớ và chỉ hợp lệ khi các yếu tố như thời gian, cấu hình, trạng thái database hay version dữ liệu không bị giấu khỏi input. Sách cũng lưu ý hàm thuần ít dễ gặp race do cập nhật chung chứ không miễn nhiễm tuyệt đối: chương trình vẫn có thể mô phỏng stateful system bằng các phép biến đổi thuần.

Tính thuần không cấm gán biến cục bộ. Tính tổng vào accumulator, khởi tạo `mean` hay sửa một object tạm vẫn có thể thuần nếu caller không thấy các thay đổi đó. Trong Go cần để ý alias: tham số slice, map hay pointer được truyền theo giá trị nhưng có thể trỏ tới dữ liệu caller còn dùng. Nếu hàm sửa phần dữ liệu dùng chung hoặc làm thay đổi kết quả những lần gọi sau, thay đổi đó đã vượt khỏi phạm vi cục bộ. [Bài về hàm Go](/vi/notes/go/functions/) giải thích cách truyền dữ liệu và điểm quan sát này theo ngữ nghĩa Go.

Sách gọi purity một thuộc tính theo góc nhìn người quan sát và minh họa bằng `fopen`: mở file để lại trạng thái khiến lời gọi sau phụ thuộc vào việc đã đóng file hay chưa. Một wrapper mở, gọi callback rồi đóng file có thể che trạng thái mở/đóng đối với một observer nhất định; nhưng nếu callback in ra màn hình hoặc sửa nội dung file, observer nhìn thấy output hay nội dung ấy vẫn thấy side effect. Tương tự trong Go, `defer file.Close()` quản lý lifetime tài nguyên nhưng không xóa hiệu ứng đọc/ghi file. Vì vậy, hãy nói rõ ranh giới đang xét thay vì gọi mọi thao tác được dọn dẹp là thuần.

Chương 8 bàn riêng về thiết kế signature: số tham số, cờ boolean, output argument và cách gom giá trị. Phần đó được triển khai ở [bài về hợp đồng hàm](/vi/notes/go/functions/). Trong bài này, câu hỏi ở mức đọc hiểu là: đầu vào và side effect của hàm có đủ rõ để người đọc theo được luồng không?

### `switch` là công cụ; sự lặp của cùng một quyết định mới là dấu hiệu cần xem

Một `switch` thường dễ đọc khi nó chọn một hành động trong tập trường hợp ổn định. Rủi ro tăng khi cùng một tập case bị lặp ở nhiều hàm: thêm một loại mới có thể đòi sửa giá, điểm, coupon và báo cáo ở nhiều nơi. Khi đó, các quyết định đang thay đổi cùng nhau nhưng bị phân tán.

Sách minh họa tiến trình này qua danh mục thuê phòng. Khi thêm `NotePads` có thể buộc sửa cùng một quyết định ở tới năm chỗ, tác giả trước hết chuyển giá và thuế ổn định sang dữ liệu của Java `enum`, giảm số điểm cần sửa xuống hai: `enum` và có thể cả `getItems`. Sau đó ông chuyển `enum` ra khỏi module `Statement`. Đây là các bước giảm quyết định lặp, chưa phải bằng chứng rằng mọi `switch` đều nên biến thành interface. Tách module vẫn có chi phí phụ thuộc và điều hướng; phần tiếp theo trong [bài về ranh giới package](/vi/notes/go/packages-cohesion-and-dependencies/) và [bài về interface phía caller](/vi/notes/go/consumer-interfaces-and-dependency-wiring/) phân tích kỹ hơn. Ví dụ dùng Java, nên số lần sửa hay biên dịch trong sách không phải quy tắc cho Go.

Sách còn minh họa việc đưa hành vi theo từng loại vào các kiểu đa hình và giữ factory ở một ranh giới. Đây là một lựa chọn kiến trúc, không phải chỉ thị rằng Go nên thay mọi `switch` bằng interface. Với vài trường hợp ổn định, một `switch` cục bộ minh bạch hơn. Khi nhiều hành vi thật sự cần thay đổi cùng theo loại và dự đoán thay đổi ấy đáng giá, có thể xem xét type hoặc interface nhỏ; cái giá thêm là nhiều kiểu, file và lần nhảy khi đọc.

Chương 7 kiểm tra ý này bằng `determineAmount`, một switch theo loại phim. Martin nêu bốn cái giá: hàm đã dài hơn mong muốn và sẽ lớn thêm khi có loại mới; nó trộn hơn một trách nhiệm; nó có nhiều lý do thay đổi (lập luận SRP); và thêm loại mới buộc sửa hàm đó (lập luận OCP). Rủi ro sâu hơn là các hàm `determinePoints`, `applyCoupon` hay `getAgeRestriction` cũng có thể lặp lại cùng switch. Giải pháp Martin đề xuất là đặt switch trong một abstract factory, tạo đúng kiểu đa hình rồi che quyết định đó sau interface. Quy tắc cá nhân của ông chấp nhận switch nếu nó chỉ xuất hiện một lần trong module cụ thể như `main`, dùng để tạo object đa hình và được che khỏi phần còn lại. Ở footnote, ông tính cả chuỗi `if/else` dài vào cùng loại vấn đề. Xem đây là lựa chọn khi biến thể lặp lại, không phải lệnh cấm các switch Go dễ hiểu. [Bài về SOLID](/vi/notes/fundamentals/solid/) giải thích riêng SRP và OCP; nếu áp dụng vào Go, hãy đặt chính sách ở service/usecase hoặc type hành vi chuyên trách, không thêm business logic vào model.

### Ngữ cảnh: hàm thuộc về ranh giới nào?

Modularity không phải lúc nào cũng là điều hiển nhiên. Sách lần theo quá trình này từ những chuỗi lệnh Grace Hopper ghi trong sổ để lập trình Harvard Mark I cuối thập niên 1940, đến subroutine có thể gọi lại và cuối cùng là function. Đến thập niên 1960, modular programming khuyến khích chia chương trình thành module; Dahl và Nygaard mở rộng ý tưởng bằng lập trình hướng đối tượng, rồi David Parnas nhấn mạnh information hiding. Chú thích của sách làm rõ Alan Kay đặt tên “object-oriented” vài năm sau đó.

Một *context* là nhóm hàm và cấu trúc dữ liệu phối hợp với nhau, có giao diện bên ngoài và cách triển khai bên trong. Người gọi cần dựa vào giao diện; phần triển khai có thể đổi mà không bắt mọi caller phải đổi theo. Ranh giới tốt thường để khái niệm cấp cao, ít thay đổi hơn ở phía giao diện và chi tiết cấp thấp, hay đổi hơn ở phía triển khai. Sách đối chiếu method `public` với dữ liệu `private` trong Java, cặp file `.h`/`.c` trong C, và những ngôn ngữ phải dựa vào tên file, thư mục hay comment để thể hiện ranh giới.

Trong Go, package thường là ranh giới chính: tên bắt đầu bằng chữ hoa được export để package khác dùng, còn tên chữ thường chỉ được dùng bên trong package. Go không có từ khóa `public` hay `private`; cách viết hoa đầu tên quyết định khả năng truy cập của identifier được khai báo ở package block, field hoặc method. Vì vậy, hãy xem package, service và usecase như nơi đặt hợp đồng và helper, chứ không bê nguyên mô hình class Java sang Go. Theo quy ước của hệ thống này, entity/model/DTO chỉ giữ dữ liệu; luồng nghiệp vụ và chuyển trạng thái thuộc service/usecase/handler. [Đặc tả Go về exported identifiers](https://go.dev/ref/spec#Exported_identifiers) mô tả ranh giới truy cập; [Effective Go về tên](https://go.dev/doc/effective_go#names) giải thích thêm cách package qualifier cung cấp ngữ cảnh.

### Nameable: diễn tả trách nhiệm, không phơi bày cách tính

Tên hàm cần cân bằng hai việc: mô tả đúng hành vi trong ngữ cảnh và thuận tiện khi gọi. Sách khuyên dùng động từ, cụm động từ hoặc động từ ngầm hiểu như `Math.sign(x)`. Tên nên nói ý nghĩa ở mức khái quát hơn cách triển khai một chút. `addAtoBandDivideBy2` kể lại phép tính; `average` nói kết quả có ý nghĩa gì mà không khóa cách cài đặt. Nếu sau này `average` nhận một danh sách có số phần tử bất kỳ, tên vẫn đúng.

Độ chi tiết cần thiết còn phụ thuộc vào nơi hàm sống. `addSalesReceipt` có thể là tên phù hợp trong context `CommissionedEmployee`, vì chỉ `add` sẽ quá mơ hồ ở đó. Martin nhắc lại nguyên tắc của Ward Cunningham: routine sạch thường làm đúng điều người đọc mong đợi. Tên rõ giúp người đọc dự đoán được điều ấy. Một tên dài nhưng mô tả được thường hữu ích hơn tên bí hiểm hoặc comment dài để giải thích tên. Hãy thử vài tên ngay tại chỗ gọi; IDE giúp đổi tên ít tốn công, và tìm được tên đúng đôi khi cho thấy module cần sắp xếp lại.

Sự tiện dụng cũng phụ thuộc tần suất gọi: hàm được dùng ở nhiều nơi cần tên ngắn, dễ nhớ; helper chỉ gọi một lần có thể dùng tên dài hơn để nói rõ quyết định của nó. Sách tóm lược bằng heuristic: scope càng rộng, tên thường càng ngắn và tổng quát; scope càng hẹp, tên có thể dài và cụ thể hơn. Đây là cách cân bằng, không phải công thức đặt tên. Tên nhiều từ cũng cần theo quy ước của ngôn ngữ để dễ đọc; với Go, đừng chép nguyên cách viết tên Java. `json.NewDecoder` đã nhận context từ package `json`; đừng lặp lại context trong tên, nhưng cũng đừng rút gọn đến mức caller không đoán được hành vi.

### Insulated: làm rõ coupling và giữ trạng thái sau một ranh giới

Mỗi input và output là một mối nối với caller; càng nhiều giá trị độc lập thì càng nhiều thứ hai phía phải cùng hiểu. Martin thích giữ số argument ở mức ba khi có thể, nhưng đó là kinh nghiệm của tác giả, không phải giới hạn của Go; Chương 8 bàn kỹ hơn về chữ ký hàm. Khi có hơn ba giá trị, hãy cân nhắc xem chúng có tạo thành một khái niệm dữ liệu chung, có nên thuộc về context khác, hoặc hành vi có đang gánh quá nhiều việc không. Đừng gom dữ liệu không liên quan vào một struct chỉ để giảm số đếm. Hàm không có argument tường minh cũng chưa chắc không có dependency: `service.Coin()` vẫn dùng state và dependency của receiver.

Ví dụ máy quay cửa trong sách cho thấy một context đã chuẩn bị state machine có thể để caller chỉ gửi sự kiện:

| Trạng thái trước | Sự kiện | Trạng thái sau | Hành động |
| --- | --- | --- | --- |
| `Locked` | `Coin` | `Unlocked` | Tắt chuông, mở cửa |
| `Locked` | `Pass` | `Locked` | Bật chuông |
| `Unlocked` | `Coin` | `Unlocked` | Hiển thị lời cảm ơn |
| `Unlocked` | `Pass` | `Locked` | Khóa cửa |

Sách tách ranh giới thành ba phần có trách nhiệm khác nhau: `TurnstileEvents` là giao diện mà hệ thống bên ngoài gọi để gửi `Coin` hoặc `Pass`; `TurnstileFSM` giữ state hiện tại và logic chuyển trạng thái ở bên trong; `TurnstileActions` mô tả các thao tác như bật chuông, khóa hay mở cửa. Footnote 9 gợi ý action `thankyou` có thể bật một đèn hoặc phát lời cảm ơn qua loa. Phần triển khai hành động có thể đổi theo thiết bị mà không làm caller biết state machine hoạt động ra sao. Đây là ví dụ Java về cách cô lập, không phải khuôn class cần chép nguyên vào Go.

Khi chuyển ý tưởng sang Go, service/usecase có thể sở hữu state machine, để caller gọi các thao tác sự kiện rõ nghĩa và nhận một dependency nhỏ cho hành động bên ngoài. Nhờ đó quy tắc chuyển trạng thái được giữ gần nơi điều phối, còn tương tác với thiết bị hoặc hệ thống khác nằm sau ranh giới phù hợp. Số argument chỉ là một tín hiệu: nếu chữ ký khó đọc, hãy xem dữ liệu có chung ý nghĩa hoặc trách nhiệm có đang nằm sai context không. [Bài về hợp đồng hàm Go](/vi/notes/go/functions/) đi sâu vào argument, kết quả, struct tùy chọn và side effect; ví dụ máy quay cửa ở đây minh họa cách cô lập logic.

### Homogeneous: các dòng cùng ở một tầng ý nghĩa

Sách dùng hàm `orientation(a, b, c)` làm ví dụ: tên cho biết câu hỏi hình học tổng quát, còn phép tính tích có hướng là một bước thấp hơn và nhánh chuyển dấu của kết quả là một chi tiết thấp hơn nữa. Tách phần chuyển dấu thành `sign` khiến mỗi hàm kể một tầng rõ hơn. Ở trang kế, tác giả làm cho ví dụ dễ giao tiếp hơn bằng kiểu kết quả `Chirality` với các giá trị `left`, `right`, `none`, cùng các bước có tên `crossProduct` và `chirality`; người gọi không phải nhớ `-1`, `0` hay `+1` có nghĩa gì. Cách tách này gần gấp đôi số dòng và tốn thêm vài chu kỳ theo ví dụ của sách, nhưng tác giả ưu tiên chi phí bảo trì trừ khi có yêu cầu hiệu năng cụ thể. Đó là đánh đổi được nêu trong nguồn, không phải phép đo cho mọi chương trình Go. Ta không cần học lại hình học để rút ra bài học cấu trúc: helper phù hợp khi nó đặt tên cho một quyết định riêng; nếu nó chỉ che đi vài dòng dễ hiểu mà không tạo được khái niệm, việc tách sẽ làm đường đọc dài thêm. Đây là ví dụ của sách về mức trừu tượng, không phải hướng dẫn thiết kế thuật toán hình học.

## Comment chỉ tốt khi bổ sung thông tin đáng tin

Comment không phải bản dịch của code sang tiếng Việt hay tiếng Anh. `// increment count` đặt trên `count++` nhắc lại điều mà câu lệnh đã nói. Nó thêm chữ nhưng không giúp người đọc dự đoán hành vi, hiểu quyết định hay dùng API đúng hơn.

Comment có ích khi code không thể tự nói phần quan trọng: vì sao một nhánh cần tồn tại, một giới hạn đến từ giao thức nào, một thứ tự phải được giữ, hoặc caller cần biết gì trước khi dùng API. Comment phải ở gần điều nó giải thích. Nếu đổi code mà comment không đổi theo, nó có thể trở thành nguồn thông tin sai.

Clean Code gọi comment là cách bù cho điều code chưa biểu đạt được. Hãy hiểu đó là lời nhắc thử làm tên và cấu trúc rõ hơn trước, không phải lệnh cấm viết comment. Đôi khi ngôn ngữ không diễn đạt gọn được ý định, tên API đã là hợp đồng không thể đổi an toàn, hoặc người đọc cần biết một ràng buộc mà code không thể hiện.

Comment hữu ích cũng cần đủ dễ thấy để được đọc. Sách chỉ ra rằng IDE thường làm comment mờ đi hoặc tự thu gọn phần đầu file vì người đọc hay gặp ở đó các khối giấy phép ít giúp hiểu module. Tác giả chọn màu đỏ nổi bật để buộc mình đọc comment rồi sửa hoặc bỏ ngay nếu nó không còn ích. Với nhóm Go, bài học không phải đổi theme IDE, mà là đừng để comment quan trọng bị chìm giữa những dòng lặp lại: giữ nó sát đoạn code liên quan, diễn đạt cụ thể và rà lại khi sửa code.

Phụ lục APP19 cho thấy vì sao không nên biến câu ấy thành lệnh cấm comment. Ousterhout lo rằng giọng điệu trong chương có thể làm người mới ngại viết; Martin nhấn mạnh mình phản đối comment thừa chứ không phản đối comment nói lên lý do hay ràng buộc mà code khó thể hiện. Họ cùng công nhận comment sai có thể đánh lạc hướng, nhưng kể trải nghiệm khác nhau về thiệt hại của comment thiếu và comment không chính xác. Các ước tính thời gian trong cuộc tranh luận là lời kể cá nhân, không phải số liệu đo lường. Cách dung hòa trong Go: code và tên chịu trách nhiệm thể hiện hành vi chính xác; comment bổ sung lý do, invariant hoặc hợp đồng caller cần biết, rồi được kiểm tra cùng code. [Bài về refactor và an toàn thay đổi](/vi/notes/go/refactoring-behavior-and-change-safety/) giữ lại đầy đủ hai phía của cuộc tranh luận.

Trong phần kết APP19 (PDF trang 645–646), Ousterhout nhấn mạnh thêm rằng comment giao diện có thể hoàn thiện hợp đồng mà chữ ký không nói hết, còn comment triển khai giữ lại lý do và kiến thức mà người đọc nếu không sẽ phải tự suy lại. Ông dùng những từ rất mạnh khi dự đoán thiếu comment sẽ gây nhầm lẫn và lỗi; đó là lập trường của ông trong cuộc tranh luận, không phải một kết quả được kiểm chứng độc lập. Martin nói ông đã cân nhắc các ý kiến và đưa một số ý tưởng cùng toàn bộ cuộc trao đổi vào ấn bản thứ hai, nhưng không đồng ý với kết luận của Ousterhout. Với Go, hãy ghi rõ điều caller cần để dùng API đúng và lý do code khó tự bộc lộ; sau đó giữ comment sát code và sửa nó khi hợp đồng hoặc implementation đổi.

Comment còn phải viết cho người sẽ đọc, không chỉ cho tác giả vốn đã thuộc lòng cách code chạy. Một ghi chú chỉ hiểu được sau khi lần ngược toàn bộ implementation chưa giúp người mới có ngữ cảnh. Hãy viết đủ lý do hoặc điều kiện, đặt cạnh đoạn code liên quan và bảo đảm nó dễ nhận ra khi đọc. Nếu code được chuyển chỗ hoặc thêm trường vào giữa, comment cũ có thể bị tách khỏi thứ nó mô tả; khi refactor, hãy kiểm tra lại cả nội dung lẫn vị trí của comment.

Một comment tốt có thể ghi lý do của một lựa chọn, cảnh báo hệ quả nếu caller dùng sai, làm nổi bật một constraint hiếm gặp, hoặc giữ thông tin pháp lý bắt buộc. Chẳng hạn, nếu một phép cắt chuỗi trông tầm thường nhưng bỏ nó sẽ khiến parser hiểu nhầm đầu vào, comment có thể nói hệ quả ấy; comment không cần diễn giải cách gọi `TrimSpace`. Ở ví dụ p122, `.trim()` bỏ khoảng trắng đầu chuỗi để item không bị nhận nhầm thành một list mới; comment nhấn mạnh đây là bước không được xóa dù lời gọi trông bình thường. Tài liệu API công khai rất hữu ích, nhưng vẫn có thể sai, đặt thông tin xa nơi cần dùng hoặc nói quá hợp đồng; việc công cụ sinh ra trang tài liệu không làm comment tự nhiên trở nên đáng tin. Thông báo bản quyền có thể cần giữ theo giấy phép hoặc quy định của dự án; nếu chỉ cần dẫn tới giấy phép chuẩn, đừng chép cả một khối điều khoản vào mọi file.

Comment thông tin cũng có thể giúp khi một tên đã bị ràng buộc bởi hợp đồng hoặc quy ước. Sách dùng accessor theo Singleton có tên kết thúc bằng `Instance`; comment cạnh `responderInstance` nói nó trả về Responder đang được kiểm tra, vì đổi tên có thể phá dạng tên chuẩn của pattern. Đây là ví dụ Java, không phải lý do để Go áp dụng Singleton hay đặt tên máy móc. Trong Go, chỉ dùng cách này khi interface, API tương thích hoặc quy ước có thật sự cố định tên; nếu không, hãy ưu tiên tên nói rõ kết quả.

Comment trong nhánh xử lý lỗi rất dễ trở thành lời trấn an của người viết. Ví dụ trong sách nói rằng không có file cấu hình thì các giá trị mặc định sẽ được nạp, nhưng khối `catch` không cho biết ai nạp chúng hay việc đó xảy ra lúc nào. Hãy lần theo code trước khi tin lời giải thích. Nếu thiếu file thật sự phải kích hoạt fallback, biểu diễn nhánh đó và gọi hành động nạp mặc định trong code; comment có thể giải thích vì sao trường hợp thiếu file là bình thường, nhưng không thể thay cho hành động.

Khi một điều kiện ở tầng thấp đang che mất quyết định nghiệp vụ, hãy cân nhắc đặt tên cho quyết định đó thay vì chú thích lại từng phép so sánh. Ví dụ, một điều kiện kiểm tra bit cờ và tuổi có thể được thay bằng lời gọi `isEligibleForFullBenefits(employee)`, nếu tên này diễn đạt đúng quy tắc và được đặt ở nơi sở hữu quy tắc. Nhưng comment vẫn hữu ích khi không thể đổi hợp đồng hoặc khi phải giải thích một giả định đặc biệt. Ở ví dụ race test của sách, comment nói mục đích là tạo cạnh tranh giữa nhiều worker; phần ghi chú bên lề lại cảnh báo rằng cách khởi chạy rất nhiều thread không bảo đảm chúng thực sự chạy đua. Comment giải thích ý định, chứ không chứng minh phép thử đã tạo được tình huống cần kiểm tra.

Hãy phân biệt tài liệu API với comment triển khai. Go doc comment của package, type, hàm và các tên được export nên bắt đầu bằng tên được mô tả, viết thành câu hoàn chỉnh và giải thích điều caller cần biết: hàm làm gì hoặc trả gì, trường hợp đặc biệt nào áp dụng, giá trị zero có dùng được không, hay type có an toàn khi gọi đồng thời không. Package comment bắt đầu bằng `Package` theo tên package. Tài liệu API nói về hợp đồng; thuật toán hiện đang dùng thuộc về code hoặc comment gần chỗ cần giải thích.

Ví dụ AddSongToLibrary(title, authors, durationSeconds) chưa đủ làm hợp đồng nếu caller vẫn phải đoán format tên tác giả, thứ tự có ý nghĩa gì, hai bài trùng tiêu đề được xử lý thế nào, hay lời gọi có sửa state nào không. Một API công khai nên ghi rõ những điều đó nếu chúng ảnh hưởng cách dùng; nếu package đã quy định nơi lưu trữ hoặc chính sách chung, hãy dẫn tới phần tài liệu ấy thay vì lặp lại. Đây là điểm thực tế trong tranh luận APP19: chữ ký cho biết hình dạng lời gọi, nhưng đôi khi chưa nói hết cách dùng an toàn.

API có thể còn một precondition hoặc side effect mà chữ ký không thể hiện. Trong ví dụ APP19, caller cần biết phép kiểm tra có thể sửa danh sách và chỉ hợp lệ khi candidate tăng đơn điệu; nếu một helper Go vẫn có ràng buộc như vậy, hãy ghi nó ngay tại hợp đồng caller tra cứu. Đồng thời, xem có thể làm mutation hoặc thứ tự gọi tường minh hơn không. Viết precondition vào comment không biến một API khó dùng thành thiết kế tốt.

APP19 cho thấy một comment có thể đúng ở mức ý định nhưng vẫn sai ở từ ngữ: loop xét các bội hiện tại của prime, không trực tiếp chia candidate cho prime. Khi review comment Go, đối chiếu từng danh từ và điều kiện với code; nếu chỉ muốn mô tả ý nghĩa trừu tượng, hãy chọn câu chữ vẫn đúng với hành vi cụ thể.

Muốn biết comment đã giúp thật chưa, hãy nhờ một người chưa quen phần code giải thích lại điều họ hiểu, rồi hỏi từ nào làm họ phải đoán. Sửa câu chữ theo phản hồi đó và nhờ người khác review lại; đừng mặc định rằng comment khó hiểu là do người đọc chưa đủ quen.

Ở pp.635–636, Ousterhout chỉ ra thêm một ranh giới: comment “dự đoán composite tiếp theo rồi bỏ qua nó” vẫn có thể khó hiểu dù tác giả hiểu code; câu đùa “prime the pump” cũng không giải thích invariant. Ông muốn comment giúp người đọc hiểu vì sao dùng bình phương của prime và bảo vệ labeled `continue` như lối thoát rõ khỏi vòng lặp lồng nhau. Đây là cách ông đọc ví dụ, không phải quy định của Go. Khi viết Go, hãy nói cụ thể invariant hoặc lý do mà tên và code chưa thể hiện rồi nhờ người khác đọc lại. Test và comment có vai trò khác nhau: test thực thi các trường hợp đã chọn; comment ghi lý do hay trạng thái khó suy ra. Xem [bài TDD](/vi/notes/go/tdd-small-cycles-and-service-design/) để đọc phần tranh luận về test như tài liệu.

Ví dụ, `ComputePath` có thể cần ghi rõ nó trả đường ngắn nhất theo cost nào, xử lý trường hợp không có đường ra sao, hoặc liệu nó sửa dữ liệu đầu vào không. Một comment chỉ ghi `// ComputePath computes a path.` gần như lặp lại tên hàm. Với tên cũ được giữ vì tương thích, comment `Deprecated:` có thể nói caller nên dùng API nào thay thế.

Comment không tự có ích chỉ vì công cụ đưa nó vào trang tài liệu. Theo convention tài liệu Go, tên được export nên có doc comment, nhưng điều đó không có nghĩa phải viết prose cho mọi biến cục bộ hay helper private. Với một API public, hãy giải thích hợp đồng caller cần biết; đừng chỉ đổi tên field hoặc hàm thành một câu rồi lặp lại chính câu đó trong comment.

### Viết package comment và doc comment đúng nơi Go tìm

Go nhận comment tài liệu khi comment đứng ngay trước khai báo cấp package, `const`, `func`, `type` hoặc `var`, không có dòng trống ngăn cách. Mỗi tên được export nên có doc comment vì đây là tài liệu mà caller thấy khi đọc source, dùng `go doc` hoặc xem trang package. Thường mở đầu bằng tên đang được mô tả và nói điều caller cần biết, không kể lại cú pháp hiển nhiên. Chẳng hạn, comment cho `Open` nên nêu nó mở tài nguyên nào, trả loại lỗi nào hoặc ai chịu trách nhiệm đóng kết quả nếu hợp đồng cần nói rõ.

Comment package thường mở đầu bằng `Package catalog ...` để câu tóm tắt đầu tiên nói package cung cấp gì. Với package có nhiều file, chỉ cần một package comment; có thể đặt trước khai báo `package` trong bất kỳ file Go nào. Tạo riêng `doc.go` là quy ước giúp tìm comment dễ hơn, không phải yêu cầu của compiler hay `go doc`. Hình 2.11 trong sách minh họa cách phần mô tả package xuất hiện trên trang tài liệu thư viện chuẩn: comment trong source là đầu vào cho tài liệu người dùng đọc, nên câu đầu nên súc tích và đúng vai trò package.

Các `const`, `var` và field được export cần được giải thích khi tên hay kiểu chưa nói đủ mục đích; comment bên cạnh một giá trị có thể nói thêm giá trị đó đại diện cho điều gì. Với API cũ, đoạn bắt đầu bằng `Deprecated:` có thể nêu lý do ngừng dùng và API thay thế. Đừng đặt dòng trống giữa comment và khai báo mà nó mô tả: khi đó Go coi comment là đoạn văn độc lập, không phải doc comment của tên phía sau.

Comment cũng cần chính xác về mức độ chắc chắn. Ở ví dụ sách, comment nói regex nhắm tới định dạng `kk:mm:ss EEE, MMM dd, yyyy`, nhưng các nhóm `\d*` và `\w*` cho phép phần rỗng nên biểu thức còn chấp nhận chuỗi như `":: , , "`. Comment vẫn truyền đạt định dạng dự định; lỗi nằm ở chỗ regex rộng hơn lời mô tả, nên cần siết biểu thức thay vì bỏ thông tin hữu ích ấy. Tương tự, đừng nói regex “xác thực timestamp” nếu nó chỉ gần đúng. Ví dụ Java `waitForClose(timeout)` chỉ kiểm tra trạng thái, chờ một lần rồi kiểm tra lại; comment mô tả nó như thể hàm sẽ tự chờ tới khi trạng thái đổi là quá rộng. Ở ví dụ kiểm tra thứ tự, một comment mô tả ngược kết quả so sánh; người đọc chỉ phát hiện được khi tự lần qua các assertion. Hãy kiểm tra cả lời giải thích lẫn điều kiện mà nó đứng cạnh. Comment mơ hồ hoặc lỗi thời nguy hiểm hơn không có comment vì nó khiến người đọc tin vào một hợp đồng sai.

Ví dụ cuối trang 121, được giải thích tiếp ở p.122, dùng `SimpleDateFormat` để minh họa một cảnh báo về thread safety. Đây là chi tiết của Java; khi viết Go, hãy tra hợp đồng đồng thời của type và thư viện Go đang dùng, đừng sao chép bảo đảm hay giới hạn giữa hai ngôn ngữ. Có thể dùng doc comment để nói rõ guarantee mà API thực sự cung cấp, nhưng chỉ nên ghi điều đã xác minh.

Trước khi thêm comment để giải thích một hàm khó theo dõi, hãy thử đặt tên cho quyết định hoặc tách một bước có ý nghĩa. Tuy vậy, đừng biến câu “code tự giải thích” thành lý do bỏ tài liệu public, luật nghiệp vụ khó thấy, hay lý do của một lựa chọn có vẻ bất thường.

Những ví dụ tiếp theo là dấu hiệu để kiểm tra, không phải danh sách cấm tuyệt đối. Câu hỏi vẫn là comment có thêm thông tin đúng chỗ hay đang buộc người đọc đoán.

## Nhận diện comment rác bằng việc nó làm người đọc phải đoán

Một comment rác có thể lặp lại đúng tên field, getter hay constructor mà không thêm ý nghĩa. Sách đưa những câu như `Default constructor`, `The day of the month` cạnh field `dayOfMonth`, hoặc “Returns the day of the month” cùng `@return` lặp lại chính câu đó. Tương tự, Javadoc của Tomcat diễn giải lại tên các field như `backgroundProcessorDelay`; khi đổi qua lại giữa `component` và `container` mà không giải thích khác biệt, comment vừa thừa vừa tạo thêm câu hỏi. Nhiều comment như vậy khiến mắt người đọc học cách bỏ qua cả vùng comment; khi một comment có ích nằm giữa chúng, nó cũng dễ bị bỏ sót. Tệ hơn, code đổi nhưng câu chữ đứng yên, khiến lời giải thích trông có vẻ đáng tin trong khi đã sai. Hãy đọc comment cùng câu lệnh và hỏi: nếu xóa nó, người đọc có mất thông tin về hành vi, lý do, giới hạn hay hợp đồng không? Nếu không, xóa comment thường làm code dễ đọc hơn.

Sách còn xem xét quy định bắt mọi hàm phải có Javadoc: ví dụ `addCD` chỉ lặp tên và đơn vị của từng parameter, nên trang HTML sinh ra gần như không đổi khi bỏ comment. Với Go, đây không có nghĩa là bỏ doc comment có ích cho API công khai. Hãy theo convention Go để tài liệu hóa tên được export và ghi điều caller cần biết; đồng thời đừng biến convention ấy thành câu lặp lại tên, kiểu hay parameter mà khai báo đã cho thấy. Go compiler không bắt buộc doc comment, còn comment cho mọi biến cục bộ hay helper riêng thường chỉ thêm nhiễu.

Comment than phiền như “cho tôi nghỉ đi” không cho biết hệ thống cần làm gì. Trong ví dụ của sách, sự bực bội xuất hiện quanh một khối xử lý lỗi lồng nhau; tác giả đề xuất tách phần xử lý và đóng phản hồi thành một hàm riêng để luồng chính bớt rối. Trái lại, comment ở nhánh `SocketException` — “normal. someone stopped the request.” — giải thích vì sao một lỗi cụ thể là bình thường: request đã bị dừng. Bài học không phải xóa mọi comment trong nhánh lỗi; hãy giữ lý do thật sự hữu ích, còn error khác phải được trả về, ghi nhận hoặc xử lý theo hợp đồng. Khi áp dụng vào Go, chỉ bỏ qua cancellation nếu luồng thực sự xác nhận đó là trường hợp được phép; không được biến việc xóa câu than phiền thành việc nuốt lỗi âm thầm.

Comment sao chép cũng cần được kiểm tra như code. Một dòng ghi `// The version.` cạnh field `licenceName` vừa không giải thích field, vừa có thể là dấu hiệu comment bị dán nhầm. Đừng sửa câu chữ cho trôi chảy trước khi xác nhận field thật sự mang ý nghĩa gì. Khi tên đã đủ rõ, xóa câu lặp; khi tên mơ hồ, sửa tên hoặc thêm mô tả có ích thay vì giữ một nhãn khác.

## Ghi TODO như một quyết định còn mở

Ở bản đầu của sách, tác giả ủng hộ TODO như lời nhắc trong code; đến bản này, ông đổi ý và nói mình không đưa TODO vào thay đổi đã commit. Lý do là TODO dễ biến thành “đừng làm”: việc chưa hoàn tất nằm lại trong source mà không có người xử lý. Ông đề nghị hoàn thành việc đó, loại bỏ lý do khiến nó cần thiết, hoặc chuyển nó thành một mục việc cần theo dõi.

Đây là kinh nghiệm và quy ước của tác giả, không phải cú pháp Go cấm TODO. Trong một nhóm, TODO có thể còn giá trị nếu nó chỉ rõ điều gì chưa làm, vì sao chưa làm, ai hoặc quy trình nào sẽ xử lý và khi nào cần xem lại. Nếu đó là công việc thực sự, hãy liên kết với issue hoặc backlog theo quy ước của repository; đừng dùng comment vô thời hạn để thay cho việc quản lý. Trước khi xóa TODO, xác minh rằng nó đã lỗi thời hoặc đã được chuyển tới nơi theo dõi phù hợp.

Go doc comment còn có cú pháp cho ghi chú dạng `TODO(user): việc cần làm`, để một số công cụ có thể nhận diện và tập hợp chúng. Việc công cụ tìm được TODO chỉ giúp nhìn thấy nó; nó không tự tạo người phụ trách, thời hạn hay đường xử lý. Nhóm vẫn cần quy ước xem lại và hoàn tất các ghi chú ấy.

## Để tên và cấu trúc giải thích thao tác

Nếu comment phải diễn giải một điều kiện dài, thử đặt tên cho dữ liệu trung gian hoặc quyết định đó. Ví dụ, thay vì chú thích rằng “danh sách module toàn cục có phụ thuộc vào subsystem hiện tại không?”, có thể lấy danh sách phụ thuộc, đặt tên cho subsystem hiện tại rồi viết điều kiện bằng hai tên ấy. Người đọc sẽ thấy điều kiện đang hỏi điều gì ngay tại chỗ sử dụng.

Tên biến chỉ nên tách ra khi nó đem lại ngữ cảnh; tên hàm phù hợp khi quyết định có ý nghĩa riêng, được dùng lại hoặc cần một điểm kiểm tra. Đừng tạo helper một dòng cho mọi biểu thức, cũng đừng chuyển một điều kiện sang tên hàm rồi giấu quy tắc ở nơi khó tìm. Mục tiêu là đặt lời giải thích ở nơi giúp người đọc lần theo hành vi ít tốn công nhất.

Các banner như `// --- Actions ---` đôi khi giúp chia một file dài thành những nhóm mà nhóm thật sự dùng để điều hướng. Nhưng một dãy dấu gạch hoặc gạch chéo không tự tạo ra cấu trúc. Nếu banner xuất hiện dày, chúng hòa vào nền và người đọc lại bỏ qua. Trước tiên hãy cân nhắc nhóm hàm theo trách nhiệm, đổi tên cho rõ, hoặc chia file/package khi ranh giới ấy có ý nghĩa. Chỉ giữ banner khi lợi ích định hướng cụ thể lớn hơn phần nhiễu nó thêm.

## Để lịch sử ở nơi có thể theo dõi lịch sử

Comment kiểu “Added by …”, tên tác giả, mã pull request và mã ticket thường nhanh chóng lỗi thời khi code được chuyển hoặc người phụ trách thay đổi. Git đã lưu ai sửa dòng nào và vào thời điểm nào; issue tracker lưu tiến độ của công việc. Hãy dùng các nguồn đó thay cho một bảng lịch sử viết tay trong file. Quy tắc này không áp dụng để xóa thông báo bản quyền hoặc ghi nhận mà giấy phép hay chính sách dự án yêu cầu.

Code đã comment-out cũng là một bản ghi lịch sử không rõ chủ ý: người đọc không biết nó còn quan trọng, đang chờ sửa hay chỉ bị bỏ quên. Xóa phần không chạy và dùng Git để tìm lại khi cần. Tạm comment code trong lúc gỡ lỗi có thể hữu ích, nhưng đừng đưa bản đó vào thay đổi đã lưu. Nếu thấy đoạn code bị comment, kiểm tra lịch sử và hành vi hiện tại trước khi xóa; đừng giữ nó chỉ vì sợ mất một bản sao.

## Đặt thông tin đúng nơi và đúng độ sâu

HTML hoặc markup thủ công trong comment source làm phần nội dung khó đọc ngay tại nơi người viết cần đọc. Nếu công cụ tạo tài liệu cần trình bày đẹp, hãy dùng cú pháp doc comment mà hệ sinh thái hỗ trợ và để công cụ định dạng đầu ra. Go doc comments có cú pháp nhẹ cho đoạn văn, tiêu đề, danh sách, liên kết và khối code; không cần chép một trang HTML đã escape vào source. Chỉ dẫn chi tiết về cú pháp nằm trong tài liệu chính thức của Go.

Comment cục bộ nên giải thích điều mà đoạn code cục bộ sở hữu. Ví dụ, setter chỉ gán `fitnessePort` không kiểm soát cổng mặc định đến từ cấu hình hệ thống; ghi “mặc định là 8082” ở đó có thể khiến người đọc tìm nhầm nơi thay đổi. Đặt giá trị mặc định cạnh cấu hình thực sự chọn nó, rồi chỉ nhắc ở API nếu caller cần biết hợp đồng ấy. Khi thông tin không do hàm này kiểm soát, đừng viết như thể hàm bảo đảm nó.

Đừng chép nguyên một tiêu chuẩn hay lịch sử dài vào comment chỉ để một hàm dùng nó. Ở ví dụ sách, hàm test Base64 cần dựa vào RFC 2045 §6.8; số hiệu điều khoản giúp người đọc tìm chuẩn, còn việc chép dài cách gom bit, byte và bảng ký tự không giúp họ hiểu phép test cụ thể. Hãy dẫn nguồn và giải thích phần ảnh hưởng trực tiếp đến code; nếu không, để thông tin đầy đủ ở tài liệu tham khảo. Comment càng dài thì người đọc càng khó biết phần nào giải thích quyết định của đoạn code và phần nào chỉ là tư liệu nền.

Mối nối giữa comment và code phải nhìn ra được. Ví dụ sách ghi cần chỗ cho pixel, filter byte và 200 byte header, rồi cấp `((width + 1) * height * 3) + 200`; người đọc không biết `+1`, `*3` hay `+200` ứng với phần nào, thậm chí còn phải đoán comment muốn nói `filter` hay `filler`. Hãy tách biểu thức thành hằng số hoặc bước có tên khi tên ấy giải thích đúng quan hệ; nếu còn một quyết định không thể suy ra, viết rõ quyết định ấy cạnh dòng code. Một comment cần thêm comment thứ hai để giải thích mình thường báo rằng mối nối ban đầu chưa đủ rõ.

Cuối block, sách bắt đầu bàn về comment đầu hàm: một hàm ngắn, làm một việc và có tên cùng chữ ký rõ thường không cần thêm đoạn mô tả lặp lại. Đây là lời khuyên cho comment triển khai; nó không phủ nhận tài liệu API. Trong Go, doc comment vẫn cần thiết cho tên được export và phải cho caller biết hành vi, kết quả, trường hợp đặc biệt hay giới hạn quan trọng. Mục ví dụ bên dưới theo tiếp phần minh họa từ trang PDF 138 tới kết luận chương.

## Ví dụ: một module có nhiều comment nhưng vẫn khó đọc

Clean Code đưa ra một bộ sinh số nguyên tố để cho thấy “nhiều tài liệu” không đồng nghĩa với “dễ hiểu”. Bản đầu mở đầu bằng tiểu sử Eratosthenes và thông tin tác giả/phiên bản, rồi chú thích gần như mọi bước: khai báo, khởi tạo, đếm, sao chép kết quả. Một số câu chỉ đọc lại tên lệnh; câu khác còn sai hợp đồng: code trả mảng rỗng khi đầu vào không hợp lệ, nhưng comment lại nói trả mảng `null`. Một comment như vậy không phải trang trí thừa; nó khiến caller có thể tin sai về kết quả. Tài liệu dài cho một helper private trong nhóm nhỏ cũng có thể thêm hình thức mà không thêm thông tin, nhất là khi nhóm không tạo tài liệu API riêng. Nhưng “private” không phải lý do cấm giải thích: một helper khó hiểu vẫn có thể cần comment về thuật toán hoặc giả định.

Bản refactor gom công việc thành các bước có tên: khởi tạo tập ứng viên, gạch bội số, tính giới hạn lặp và đưa các số chưa bị gạch vào kết quả. Tên tốt không tự chứng minh thuật toán đúng, nhưng giúp người đọc nhìn được bản đồ trước khi mở chi tiết từng bước. Khi viết Go, có thể áp dụng cách tổ chức ấy bằng các hàm private có tên theo trách nhiệm; không cần sao chép lớp Java hay cách dùng static của ví dụ.

Sách vẫn giữ hai lời giải thích. Phần mở đầu phác lại cách sàng để người đọc bước vào thuật toán, dù nó gần với nội dung hàm chính; tác giả thấy bản tóm tắt ấy giúp định hướng. Comment còn lại giải thích vì sao chỉ cần xét ước tới căn bậc hai: một hợp số không vượt quá giới hạn đã có ít nhất một ước nguyên tố không lớn hơn căn bậc hai của nó. Tên `determineIterationLimit` chỉ nói hàm trả giới hạn; nó không giải thích vì sao giới hạn ấy đúng. Đây là lý do có thể đáng giữ vì nó nối một quyết định thuật toán với tính đúng đắn.

Ví dụ này tạo ra một cách chọn comment thực tế: bỏ câu chỉ lặp lại câu lệnh, sửa hoặc xóa câu sai, dùng tên và hàm để tổ chức luồng, nhưng giữ lại lời giải thích giúp người khác nắm thuật toán hoặc lý do của một giới hạn không thể hiện rõ trong tên. Với API Go được export, tài liệu caller cần vẫn là một việc riêng.

Kết luận của chương cũng tránh hai cực đoan: comment không tự tốt chỉ vì nó là lời giải thích, nhưng code cũng không phải lúc nào diễn đạt được ý định và quyết định của người viết. Khi cần dùng ngôn ngữ tự nhiên để lấp phần code không nói được, lợi ích phải đáng với rủi ro mơ hồ, sai lệch và lỗi thời. Hãy viết ít nhưng đủ, rồi kiểm tra nó cùng code mỗi khi hành vi thay đổi.

## Formatting là bản đồ chung của nhóm

Khi người khác mở một file, họ cần nhận ra nhanh đâu là một ý, phần nào liên quan và nên đọc theo hướng nào. Clean Code xem formatting là cách giao tiếp trong công việc: code có thể đổi ở bản phát hành sau, còn cách trình bày và thói quen đọc mà nhóm học được sẽ ảnh hưởng đến những lần sửa tiếp theo. Vì vậy, formatting đủ quan trọng để nhóm thống nhất và áp dụng nhất quán, nhưng không nên biến thành luật cứng chỉ để tuân thủ hình thức. Tác giả còn nhấn mạnh rằng một bộ quy tắc đơn giản, được công cụ áp dụng tự động, giúp mọi người dành sức cho nội dung thay vì tranh luận về khoảng trắng.

Trong Go, `gofmt` tự chuẩn hóa thụt lề, khoảng trắng và cách trình bày cú pháp. Hãy để nó xử lý phần cơ học. `gofmt` không quyết định hai câu lệnh có cùng một ý hay không, một hàm nên tách thành mấy bước, hoặc một comment có đang làm người đọc hiểu sai. Những quyết định đó vẫn cần người đọc và nhóm cân nhắc.

### Kích thước file là dữ liệu quan sát, không phải quota

Ở trang 146, sách so sánh bảy dự án Java: JUnit, FitNesse, TestNG, Time and Money, JDepend, Ant và Tomcat. Biểu đồ dùng thang logarit cho số dòng mỗi file; vạch mảnh biểu diễn giá trị nhỏ nhất và lớn nhất, còn hộp mô tả khoảng xấp xỉ một phần ba file quanh giá trị trung bình. Chú thích tự cảnh báo rằng phân bố độ dài file không chuẩn, nên cách dùng độ lệch chuẩn ở đây chỉ giúp hình dung chứ không phải thống kê chính xác. Ngay đầu chương, tác giả cũng nói phép phân tích đã được thực hiện gần hai thập kỷ trước; các dự án trong mẫu khi ấy đã ở thập kỷ thứ ba và sắp sang thập kỷ thứ tư. Ông cân nhắc bổ sung số liệu từ ngôn ngữ khác nhưng cho rằng chúng có thể làm các con số chênh nhẹ, không đổi thông điệp chính. Vì vậy, hãy đọc biểu đồ như dữ liệu lịch sử có giới hạn, không như phép đo hiện trạng của Go.

FitNesse khi ấy có khoảng 50.000 dòng code; file trung bình dài khoảng 65 dòng, khoảng một phần ba file nằm từ 40 đến hơn 100 dòng, file nhỏ nhất khoảng 6 dòng và lớn nhất khoảng 400. JUnit, FitNesse và Time and Money không có file nào vượt 500 dòng, đa số dưới 200; Ant và Tomcat có một số file dài hàng nghìn dòng và gần một nửa vượt 200. Đây là mẫu của những dự án và thời điểm cụ thể, không phải số liệu Go hay tiêu chuẩn áp cho mọi repository.

Từ dữ liệu ấy, tác giả cho rằng một hệ thống đáng kể có thể gồm các file thường quanh 200 dòng và mong muốn giữ mức trên cùng khoảng 500 dòng; ông nói rõ đây không phải quy tắc bất di bất dịch. File nhỏ thường dễ hiểu và bảo trì hơn vì phạm vi cần đọc hẹp hơn, nhưng chỉ cắt một file lớn thành nhiều mảnh mà không tạo được ranh giới ý nghĩa thì có thể làm người đọc phải mở nhiều nơi hơn. Hãy dùng con số như một câu hỏi để xem lại tổ chức file, không dùng nó làm quota.

### Dòng trống tách ý; sự gần nhau giữ liên hệ

Code thường được đọc từ trên xuống. Mỗi dòng là một biểu thức hoặc mệnh đề; vài dòng gần nhau có thể tạo thành một ý hoàn chỉnh. Một dòng trống giữa hai ý giúp mắt nhận ra điểm chuyển, giống như xuống đoạn trong văn bản. Ở ví dụ `BoldWidget`, sách đặt khoảng trống giữa package, imports và các hàm; khi bỏ chúng, cùng đoạn code trở nên khó quét và các nhóm ý không còn nổi bật.

Dòng trống chỉ hữu ích khi nó tạo ranh giới có nghĩa. Chiều ngược lại, các dòng liên quan chặt nên nằm gần nhau. Ví dụ `ReporterConfig` có hai biến instance được ngăn bởi những comment chỉ nhắc lại tên và vai trò của biến; bỏ chúng giúp người đọc nhận ra ngay hai trường thuộc cùng một cấu hình. Comment lặp lại giữa các khai báo không chỉ thêm chữ mà còn tạo cảm giác chúng ít liên quan hơn thực tế.

Có thể nhớ hai tín hiệu cùng lúc: khoảng trống gợi “đây là ý mới”, còn mật độ gợi “các dòng này thuộc cùng một việc”. Đừng xóa mọi khoảng trắng để làm file ngắn; cũng đừng chèn comment hoặc dòng trống giữa các chi tiết cần được hiểu cùng nhau.

### Đặt khái niệm liên quan trong tầm mắt

Nếu để hiểu một hàm ta phải cuộn qua lại giữa nhiều hàm, file hay tầng kế thừa, người đọc sẽ tốn trí nhớ để tìm vị trí thay vì hiểu luồng xử lý. Sách đề nghị giữ các khái niệm liên quan theo chiều dọc gần nhau; khoảng cách nên phản ánh mức độ một khái niệm cần khái niệm kia để được hiểu. Hai phần chỉ nên tách sang file khác khi ranh giới đó có lý do đủ tốt. Ví dụ về `protected` và chuỗi kế thừa trong sách thuộc Java/C++; Go không có kế thừa lớp hay trường `protected`, nhưng vấn đề mà ví dụ chỉ ra vẫn gặp khi hành vi và trạng thái bị rải qua nhiều package hoặc helper khiến ta phải lần theo nhiều nơi.

Với biến cục bộ, đặt khai báo gần chỗ dùng nhất có thể. Biến đếm vòng lặp thường nên khai báo ngay trong phần đầu của vòng `for`, nơi phạm vi và thời gian sống của nó nhìn thấy được. Chỉ trong hàm dài mới có lý do đặt biến ở đầu một block hoặc ngay trước vòng lặp để nó dùng ở đó. Đừng kéo mọi khai báo lên đầu hàm theo thói quen nếu điều đó bắt người đọc giữ nhiều biến chưa liên quan trong đầu.

Trường của một đối tượng thường được đọc qua nhiều method, nên sách muốn chúng nằm ở một vị trí ai cũng biết, thường là đầu hoặc cuối lớp, thay vì bị giấu giữa các method như ví dụ `TestSuite`. C++ từng dùng “scissors rule” để đặt trường ở cuối; Java/C# thường đặt trường private ở đầu. Tác giả công nhận cách đặt ở cuối có lý lẽ riêng nhưng cho rằng quy ước phổ biến, nhất quán thường dễ cho nhóm hơn việc đổi vị trí chỉ để theo một lập luận trừu tượng. Đây là tranh luận về lớp trong các ngôn ngữ đó, không phải cú pháp Go.

Trong Go, các field vốn được khai báo tập trung trong thân `struct`, không thể xen giữa các method như ví dụ Java. Hãy giữ trạng thái liên quan trong khai báo dễ tìm và dùng cách sắp xếp nhất quán của package; đừng tách dữ liệu thành biến toàn cục hoặc nhiều helper chỉ để bắt chước bố cục lớp trong sách.

### Từ hàm gọi đến hàm được gọi

Khi một hàm gọi một hàm khác, sách gợi ý đặt chúng gần nhau và, nếu hợp lý, để hàm gọi xuất hiện trước hàm được gọi. Người đọc thấy một bước trong luồng rồi có thể tìm phần triển khai ngay bên dưới; các helper theo đúng thứ tự được gọi sẽ làm module giống một bản tường thuật. Đây là quy ước bố trí file, không phải điều kiện để Go biên dịch. Nếu thứ tự làm mất nhóm khái niệm hoặc phá convention của package, hãy chọn cách mà nhóm đọc tự nhiên hơn.

Ví dụ `makeResponse` dùng tên trang mặc định `FrontPage` rồi truyền nó vào `getPageNameOrDefault`. Đặt hằng ở nơi biết vì sao nó là mặc định giúp người đọc hiểu ngữ cảnh; giấu nó trong helper cấp thấp có thể khiến một giá trị được mong đợi trông như chi tiết nội bộ tình cờ. Tên hằng có ích nhất khi nằm ở đúng tầng của quyết định.

Sách gọi những đoạn muốn đặt gần nhau là có **liên hệ khái niệm** (*conceptual affinity*). Liên hệ có thể đến từ lời gọi trực tiếp, dùng chung dữ liệu, hoặc cùng làm một loại việc. Các hàm `assertTrue` và `assertFalse` trong ví dụ được xếp gần nhau vì tên và nhiệm vụ cùng một họ, ngay cả khi mức độ gọi lẫn nhau chỉ là một phần của lý do. Khi xếp code, hãy nhìn cả mối liên hệ người đọc cần hiểu, không chỉ đồ thị hàm gọi.

**Tự kiểm tra:** Một hàm điều phối gọi lần lượt `loadPage`, `renderPage` và `writeResponse`. Nếu các helper ngắn và thuộc cùng một package, cách xếp nào giúp ta theo luồng hơn? Thường là đặt `handleRequest` trước, rồi định nghĩa helper theo thứ tự được gọi ở gần đó. Nếu package có convention khác hoặc các helper tạo thành nhóm riêng dễ nhận biết, giữ quy ước nhất quán ấy; thứ tự không phải luật của ngôn ngữ.

### Độ dài dòng là lựa chọn có bối cảnh

Biểu đồ được giới thiệu ở trang PDF 155 và hiển thị ở trang 156, cũng lấy bảy dự án Java làm mẫu. Trục ngang là độ rộng dòng, còn trục dọc biểu diễn tỷ lệ số dòng trên thang logarit. Tác giả quan sát mật độ cao quanh 45 ký tự; mỗi độ rộng từ 20 đến 60 chiếm xấp xỉ 1% tổng số dòng, cộng lại khoảng 40%, và khoảng 30% dòng ngắn hơn 10 ký tự. Vì thang logarit, phần giảm nhìn khá thẳng sau 80 ký tự thực ra cho thấy tần suất giảm đáng kể. Đây là phân bố trong mẫu lịch sử, không phải quy tắc của Go.

Tác giả cho rằng giới hạn Hollerith 80 ký tự vốn tùy ý, chấp nhận dòng dài tới 100 hoặc 120, nhưng xem việc vượt xa hơn là bất cẩn. Ông không muốn người đọc phải cuộn ngang và đặt một vạch mờ ở cột 120 trong IDE của mình. Đây là giới hạn cá nhân của tác giả dựa trên màn hình ông dùng; Go không có giới hạn độ dài dòng cố định. Nếu một dòng khó đọc, thử đặt tên cho biểu thức hoặc đổi cấu trúc; nếu nó vẫn là một biểu thức rõ, đừng bẻ dòng chỉ để chạy theo số cột.

### Khoảng trắng ngang cho biết phần nào đi cùng nhau

Khoảng trắng giữa hai phần tử có thể làm chúng trông gần nhau hơn hoặc tách nhau ra. Trong ví dụ `measureLine`, dấu cách quanh phép gán giúp mắt phân biệt vế trái và vế phải; tên hàm và dấu `(` được giữ sát nhau vì cùng tạo lời gọi; dấu phẩy cùng khoảng trắng giúp nhận ra các đối số là những giá trị riêng. Đây là các tín hiệu thị giác cho cấu trúc, không phải thêm dữ liệu vào chương trình.

Khoảng trắng cũng có thể gợi precedence. Trong công thức bậc hai, phép nhân được thực hiện trước phép cộng/trừ, nên sách dùng độ sát để gom các thừa số và khoảng trống để tách các hạng. Nhưng đừng dựa vào một kiểu spacing lạ để thay thế hiểu cú pháp: formatter của ngôn ngữ có thể áp convention riêng. Với Go, để `gofmt` giữ cách trình bày chuẩn; nếu `a*b-c` khó đọc, dùng ngoặc hoặc đặt tên kết quả trung gian thay vì dựa vào khoảng trắng tùy chỉnh.

### Không căn cột bằng tay để che danh sách dài

Sách kể rằng tác giả từng căn thẳng cột tên biến hoặc vế phải của nhiều phép gán. Sau đó ông bỏ cách này vì mắt dễ chạy dọc theo tên hoặc giá trị mà không đọc kiểu dữ liệu và toán tử gán. Trong ví dụ `FitNesseExpediter`, danh sách trường dài khiến tác giả xem lại ranh giới của lớp và cho rằng nên tách nó ra; vấn đề là cấu trúc, không phải thiếu dấu cách. Trong Go, hãy để `gofmt` định dạng các nhóm khai báo theo convention và đừng thêm padding thủ công giữa nhiều câu lệnh. Nếu một struct có nhiều field, xem lại chúng có cùng một khái niệm dữ liệu hay type đang gom những trách nhiệm không liên quan; số lượng field tự nó chưa đủ để kết luận phải tách. Giữ các struct nghiệp vụ là dữ liệu thuần theo quy ước của repository.

### Thụt lề làm lộ phạm vi

Một file có thể được đọc như outline: package, type, function và block lồng nhau tạo thành các tầng phạm vi. Thụt lề theo từng tầng giúp mắt đọc mép trái để nhận ra một dòng thuộc phạm vi nào, rồi bỏ qua nhanh block không liên quan. Ở trang 160–161, sách đặt hai phiên bản cùng chức năng cạnh nhau: bản thiếu thụt lề gần như không thể quét nhanh, còn bản được định dạng giúp nhận ra biến, constructor, method và luồng xử lý chỉ sau vài giây. Hai listing được tác giả xác định là tương đương về cú pháp và ngữ nghĩa; khác biệt nằm ở chi phí đọc. Trong Go, `gofmt` tự làm thụt lề cơ học, còn người viết cần giữ cấu trúc block để người đọc theo được.

### Đừng xóa phạm vi chỉ để tiết kiệm dòng

Sách khuyên không gộp các `if`, `while` hoặc hàm ngắn thành một dòng chỉ vì chúng có thể viết như vậy. Tác giả kể rằng sau khi thử, ông thường quay lại dạng mở rộng với ngoặc và thụt lề, vì cấu trúc phạm vi nhìn rõ hơn. Nhưng đây không phải lệnh cấm mọi câu một dòng: trang 162 thừa nhận một getter đơn giản như `getCount` có thể dễ nhìn hơn một cặp ngoặc nhọn bị treo lẻ loi. Hãy giữ block tường minh khi nó giúp thấy điều kiện và luồng; nếu một biểu thức ngắn thực sự rõ hơn và formatter của ngôn ngữ cho phép, không cần kéo dài chỉ để đạt quota dòng.

### Quy ước của nhóm quan trọng hơn gu riêng

Mỗi người có thể thích một kiểu đặt ngoặc, thụt lề hoặc đặt tên khác nhau. Trong một dự án chung, sách đề nghị nhóm thống nhất một phong cách rồi mọi thành viên dùng cùng cách đó. FitNesse dành khoảng mười phút để thống nhất vị trí ngoặc, độ sâu thụt lề và cách đặt tên, mã hóa lựa chọn vào formatter của IDE rồi tuân theo; tác giả nói rõ đó không hẳn là bộ quy tắc cá nhân ông thích nhất. Lợi ích đến từ sự nhất quán: người đọc có thể tin rằng cùng một dấu hiệu formatting mang cùng ý nghĩa ở các file khác nhau.

Phần “Uncle Bob’s Formatting Rules” cũng được giới thiệu như quy tắc cá nhân, minh họa bằng code mẫu để code tự đóng vai trò tài liệu chuẩn. Ví dụ cho thấy trạng thái được nhóm ở một chỗ, constructor và các hàm được đặt theo một trình tự dễ tìm, còn dấu ngoặc và khoảng trắng nhất quán. Hãy đọc nó như một cách một tác giả ghi lại convention của mình, không phải chuẩn Go thay thế `gofmt` hoặc bắt mọi nhóm phải sao chép thứ tự method trong Java. Với Go, formatter chuẩn hóa phần trình bày cơ học; team vẫn cần chọn cách tổ chức nội dung nhất quán.

Tương tự, số dòng của một hàm không đo trực tiếp độ sạch. Một hàm 8 dòng có thể chứa ba tầng ý nghĩa; hàm 30 dòng có thể trình bày một phép biến đổi liên tục rõ hơn một mạng lưới helper. Hãy nhìn vào cách người đọc theo luồng và tìm chi tiết liên quan, rồi mới quyết định cần chia hay giữ nguyên.

## Cùng một handler, hai đường đọc

Giả sử các kiểu `CreateOrderRequest`, `Order`, `OrderStore` và `Handler` đã được khai báo trong package; `Handler` có `orders OrderStore` và `logger *slog.Logger`. Handler dưới đây làm đúng các nhánh: chỉ nhận POST, giải mã JSON, yêu cầu `customer_id`, lưu đơn và ghi response. Đoạn này cần import `encoding/json`, `log/slog`, `net/http` và `strings`.

~~~go
func (h *Handler) CreateOrder(w http.ResponseWriter, r *http.Request) {
    if r.Method != http.MethodPost {
        http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
        return
    }

    var input CreateOrderRequest
    if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
        http.Error(w, "invalid request body", http.StatusBadRequest)
        return
    }
    if strings.TrimSpace(input.CustomerID) == "" {
        http.Error(w, "customer_id is required", http.StatusBadRequest)
        return
    }

    order, err := h.orders.Create(r.Context(), input)
    if err != nil {
        http.Error(w, "could not create order", http.StatusInternalServerError)
        return
    }

    w.Header().Set("Content-Type", "application/json")
    w.WriteHeader(http.StatusCreated)
    if err := json.NewEncoder(w).Encode(order); err != nil {
        h.logger.Error("write order response", "error", err)
    }
}
~~~

Đường đi thành công bị ngắt bởi các chi tiết decode, trim chuỗi và ghi JSON. Ta có thể đặt tên cho các bước ấy để phần ngoài đọc như luồng xử lý:

~~~go
func (h *Handler) CreateOrder(w http.ResponseWriter, r *http.Request) {
    if r.Method != http.MethodPost {
        http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
        return
    }

    input, err := decodeCreateOrder(r)
    if err != nil {
        http.Error(w, "invalid request body", http.StatusBadRequest)
        return
    }
    if err := validateCreateOrder(input); err != nil {
        http.Error(w, "customer_id is required", http.StatusBadRequest)
        return
    }

    order, err := h.orders.Create(r.Context(), input)
    if err != nil {
        http.Error(w, "could not create order", http.StatusInternalServerError)
        return
    }
    h.writeCreatedOrder(w, order)
}

func decodeCreateOrder(r *http.Request) (CreateOrderRequest, error) {
    var input CreateOrderRequest
    err := json.NewDecoder(r.Body).Decode(&input)
    return input, err
}

func validateCreateOrder(input CreateOrderRequest) error {
    if strings.TrimSpace(input.CustomerID) == "" {
        return errors.New("customer_id is required")
    }
    return nil
}

func (h *Handler) writeCreatedOrder(w http.ResponseWriter, order Order) {
    w.Header().Set("Content-Type", "application/json")
    w.WriteHeader(http.StatusCreated)
    if err := json.NewEncoder(w).Encode(order); err != nil {
        // Status headers are already committed, so log the write failure.
        h.logger.Error("write order response", "error", err)
    }
}
~~~

Đoạn sau cần thêm import `errors`. Nó giữ nguyên thứ tự thao tác và kết quả HTTP của ví dụ đầu: method sai vẫn là 405, JSON sai hoặc customer ID rỗng vẫn là 400, lỗi lưu vẫn là 500, và đơn tạo được vẫn trả 201 cùng JSON. Lỗi ghi body vẫn được log sau khi status đã được đặt; ta không thể đổi response đã gửi thành một lỗi 500 mới.

Phần `CreateOrder` bây giờ cho thấy năm quyết định ở cùng tầng: kiểm tra method, đọc yêu cầu, kiểm tra dữ liệu, lưu, rồi trả kết quả. Các helper nói cụ thể từng bước hơn. Tuy vậy, nếu một helper chỉ bọc một dòng hiển nhiên và buộc người đọc liên tục nhảy file, nên giữ dòng ấy tại chỗ. Một helper đáng giữ khi tên của nó làm lộ một khái niệm hoặc ranh giới có ích.

Ví dụ cố ý chưa thêm kiểm tra JSON có dữ liệu thừa phía sau hay chưa, chưa đổi cách ánh xạ lỗi từ store, và chưa thêm giới hạn kích thước body. Đó là thay đổi hợp đồng hoặc chính sách; không nên lén đưa chúng vào một lần refactor chỉ nhằm làm luồng dễ đọc hơn.

## Đừng biến nguyên tắc thành quota

Trong ví dụ kiến trúc của chương “First Principles”, sách tách một module thành nhiều phần để cô lập chính sách nghiệp vụ khỏi chi tiết có thể thay đổi. Cách này có thể giảm số phần phải sửa hoặc biên dịch khi sản phẩm thật sự mở rộng. Nhưng chính sách mới cũng tạo thêm type, file, interface và hướng đi phải theo; sách thừa nhận phần indirection có chi phí nhận thức và có thể tốn một chút thời gian chạy.

Ví dụ đó lần lượt tách lý do thay đổi riêng theo SRP, tìm cách thêm loại catalog mà không sửa nhiều quyết định theo OCP, rồi đảo hướng phụ thuộc để policy cấp cao không bị buộc vào chi tiết cấp thấp theo DIP. Đây là bài toán về trách nhiệm và ranh giới, được đào sâu ở các bài về cohesion và SOLID; ở đây, nó cho thấy vì sao việc tổ chức code có thể giảm rủi ro nhưng cũng làm người đọc phải theo thêm nhiều đường.

Vì thế, một hệ thống nhỏ không cần abstract factory chỉ vì đang có `switch`. Tách hàm không phải để đạt quota dòng, thêm interface không phải để thể hiện kiến trúc, và comment không cần xuất hiện ở mọi câu lệnh. Hãy bắt đầu từ thay đổi thật có khả năng xảy ra, hỏi ai sẽ đọc và sửa phần này, rồi cân nhắc liệu một ranh giới mới có làm đường hiểu rõ hơn hay chỉ chuyển chi tiết sang nơi khác.

Tự kiểm tra: trong handler ở trên, nếu ta chuyển kiểm tra method sang một helper `isAllowedMethod(r)` nhưng helper chỉ so sánh một hằng số, có nên làm không? Câu trả lời phụ thuộc vào việc đó có phải quy tắc dùng chung, có cần tên cho một khái niệm của domain, hoặc che được chi tiết làm rối flow hay không. Nếu chỉ có một caller và lời gọi mới khiến người đọc phải mở thêm nơi để hiểu một phép so sánh đơn giản, giữ điều kiện tại handler thường rõ hơn.

## Tự kiểm tra

Một hàm Go tên `loadData` đọc từ database, áp dụng quyền truy cập, đổi dữ liệu sang DTO và ghi cache. Người đọc cần biết `loadData` trả về dữ liệu nào, lỗi nào có thể xảy ra và cache được cập nhật khi nào.

Hãy chọn một thay đổi giúp người đọc hiểu hơn mà không đổi hành vi. Sau đó nêu một thay đổi trông có vẻ “clean” nhưng có thể làm họ phải nhảy thêm nơi mà không học thêm điều gì.

**Gợi ý trả lời:** Đổi tên theo hợp đồng quan sát được, chẳng hạn `loadAuthorizedCustomerDTO`, nếu cụm đó diễn đạt đúng trách nhiệm của hàm. Nếu các bước thực sự có chính sách hoặc lỗi riêng, tách chúng thành helper trong cùng package với tên như `loadCustomer`, `authorizeCustomer` và `mapCustomerDTO`; ghi rõ ở đâu cache được cập nhật. Nhưng không cần tạo một helper riêng cho mỗi câu lệnh hay interface cho một dependency duy nhất nếu chúng không tạo seam hữu ích. Refactor chỉ đổi cách tổ chức, nên kết quả nghiệp vụ và lỗi quan sát được phải giữ nguyên.

## Nguồn và phạm vi

- Robert C. Martin, *Clean Code, Second Edition* (2025): Ch.1, PDF pp.20–35, về code như phương tiện giao tiếp và việc đọc code; Ch.3, PDF pp.62–95, về nguyên tắc đầu tiên cùng lợi ích và cái giá của cấu trúc; Ch.4, pp.96–113, về tên; Ch.5, pp.114–143, về comment; Ch.6, pp.144–165, về formatting; Ch.7, pp.166–187, về hàm; Ch.11, pp.281–287, về cách viết module tôn trọng đường đọc; các đoạn được chọn trong Appendix APP19, PDF pp.611–621, 625–632, 635 và 645–646, về comment chính xác, hợp đồng API, phản hồi từ người đọc và comment giao diện/triển khai. W035 giữ toàn bộ mạch tranh luận và các lần viết lại PrimeGenerator.
- Robert C. Martin, [“Too Clean?”](https://blog.cleancoder.com/uncle-bob/2018/08/13/TooClean.html) (2018), được Clean Code 2e Ch.1 dẫn ở trang 32 khi giải thích code có thể sống cùng thay vì hoàn hảo.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them* (2022): #14–#15, PDF pp.70–73, về biến che khuất package hoặc built-in, alias import và dot import; doc comment cho package, declaration, nội dung export và deprecation. Hình 2.11 trên p.72 minh họa package comment được hiển thị trong tài liệu thư viện chuẩn.
- [Effective Go: Names and Commentary](https://go.dev/doc/effective_go) — tên package, qualifier, MixedCaps, getter và comment; đối chiếu 28/11/2026.
- [Đặc tả Go: Calls](https://go.dev/ref/spec#Calls) và [Go FAQ: overloading](https://go.dev/doc/faq#overloading) — cú pháp lời gọi với các đối số theo vị trí và lý do Go không overload method theo signature; đối chiếu 28/11/2026.
- [Đặc tả Go: Exported identifiers](https://go.dev/ref/spec#Exported_identifiers) — quy tắc truy cập giữa các package hiện hành; đối chiếu 28/11/2026.
- [Effective Go: Names](https://go.dev/doc/effective_go#names) — tên có qualifier package, sự ngắn gọn và tên exported; đối chiếu 28/11/2026.
- [Go Doc Comments](https://go.dev/doc/comment) — cấu trúc doc comment hiện hành cho package, type, function, method và field; đối chiếu 28/11/2026.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) — gofmt, comment cho declaration, package names và receiver names; đối chiếu 28/11/2026.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) — ưu tiên sự rõ ràng với người đọc, comment giải thích lý do và không áp một giới hạn dòng cố định; đối chiếu 28/11/2026.

Chương 10 “One Thing” thuộc phạm vi W035. W035 cũng giữ toàn bộ Appendix 19 và các lần viết lại PrimeGenerator; bài này chỉ áp dụng những đoạn đã được ánh xạ riêng về comment chính xác, hợp đồng caller và phản hồi người đọc, dựa trên năm task nguồn APP19 đã đọc chung. Vì vậy, W030 không tuyên bố bao phủ toàn bộ phụ lục. Trong phần ví dụ, hành vi HTTP được suy luận từ code nhưng không chạy; bài không khẳng định đã thực hiện kiểm thử.

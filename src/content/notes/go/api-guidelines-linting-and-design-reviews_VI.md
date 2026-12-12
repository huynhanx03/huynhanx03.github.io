---
title: "Guideline, lint và quyết định thiết kế API"
category: "Go"
tags: ["golang", "api-design", "guidelines", "lint", "openapi", "review"]
description: "Biến quyết định thiết kế có căn cứ thành guideline dễ áp dụng, tự động kiểm tra phần phù hợp và review những điều công cụ không thể hiểu."
updated: 2026-11-25
translationKey: "go/api-guidelines-linting-and-design-reviews"
---

Một nhóm có ba API cùng hỗ trợ tìm tài khoản. API thứ nhất dùng <code>/account</code>, API thứ hai dùng <code>/accounts</code>, còn API thứ ba lại có cả hai kiểu vì được phát triển qua nhiều năm. Mỗi lựa chọn có thể từng hợp lý trong bối cảnh của nó. Nhưng nếu người thiết kế API mới phải tự đoán xem nên chọn kiểu nào, nhóm sẽ liên tục tranh luận lại và client khó học cách dùng các API.

Ta cần một cách ghi lại quyết định tốt, biến những quyết định dùng chung thành hướng dẫn dễ áp dụng, và kiểm tra tự động phần nào có thể kiểm tra bằng máy. Công cụ không biết người dùng thật cần gì và cũng không tự suy ra toàn bộ quy tắc nghiệp vụ. Vì vậy, bài này nối ba việc với nhau: ra quyết định có căn cứ, xây guideline hữu ích, rồi kết hợp lint với review của con người.

Bài này tiếp nối [thiết kế API từ capability và use case](/vi/notes/go/api-capabilities-use-cases-and-resources), [operation qua HTTP](/vi/notes/go/api-http-operations-and-representations) và [hợp đồng OpenAPI](/vi/notes/go/api-openapi-design-and-reusable-schemas). Ta dùng cùng một tình huống về quy ước đường dẫn xuyên suốt bài, rồi thay đổi bối cảnh để xem khi nào nên áp dụng luật, khi nào nên ghi nhận ngoại lệ.

## 1. Không phải quyết định nào cũng cần chốt ngay

Trong lúc thiết kế, nhóm thường gặp những câu hỏi như nên dùng danh từ số ít hay số nhiều cho resource, có cần phân trang không, trạng thái lỗi nào hợp lý, hoặc dùng ID dạng số hay chuỗi. Nếu cố giải quyết mọi câu hỏi ngay ở vòng đầu, cuộc trao đổi dễ lan khỏi vấn đề chính.

Giả sử ta mới biết người dùng cần xem các tài khoản của mình. Chưa cần tranh luận ngay về tên từng tham số. Trước tiên hãy xác định ai gọi API, họ cần làm gì, dữ liệu nào cần có và giới hạn nào quan trọng. Khi những điều đó rõ hơn, quyết định về đường dẫn và query mới có đủ căn cứ.

Tạm hoãn một quyết định phụ không có nghĩa là bỏ qua nó. Hãy ghi lại câu hỏi, giả định hiện tại và thông tin còn thiếu để quay lại đúng thời điểm. Một nhóm có thể viết bản nháp với <code>/accounts</code> rồi đánh dấu việc chọn quy ước naming cần được rà ở bước review. Cách làm này giúp ta suy nghĩ về đúng vấn đề, thay vì khóa thiết kế quá sớm.

## 2. Xác định phạm vi trước khi biến lựa chọn thành luật chung

Một quyết định có thể chỉ ảnh hưởng một operation, toàn bộ API đang thiết kế, hoặc mọi API trong tổ chức. Phạm vi càng rộng, hậu quả của việc áp dụng sai càng lớn và càng cần xem xét kỹ.

Ví dụ, chọn resource đại diện cho tài khoản tiết kiệm trong một API ngân hàng có thể là quyết định riêng của API đó. Còn quy ước tất cả collection resource dùng danh từ số nhiều ảnh hưởng nhiều API và client. Không nên tạo luật toàn tổ chức chỉ từ một ví dụ cục bộ.

Trước khi thêm guideline, hãy hỏi: quyết định này giải quyết vấn đề lặp lại ở đâu? Những hệ thống nào bị ảnh hưởng? Ai phải phối hợp để thay đổi? Nếu câu trả lời chỉ liên quan một endpoint, có thể để nó ở phần thiết kế của API đó. Nếu nó tác động qua nhiều API, ta có lý do để tìm một quy tắc dùng chung.

## 3. Đừng coi một API đang chạy là bằng chứng đủ tốt

API cũ là nguồn để học, nhưng không phải lựa chọn nào trong đó cũng là chuẩn. Một nhóm có thể tìm thấy <code>/account</code> ở API đang hoạt động và tưởng đây là quy ước chung; các API khác lại dùng <code>/accounts</code>. Cũng có thể kiểu cũ xuất hiện nhiều nhất chỉ vì nó được tạo trước, không phải vì đã được đánh giá là dễ dùng hơn.

Hãy tìm guideline hiện hành trước. Nếu chưa có, xem nhiều API, đọc lịch sử thay đổi nếu có thể, hỏi người sở hữu và kiểm tra xem quy ước có còn phù hợp với client ngày nay không. Đếm số lần xuất hiện là một phần dữ liệu, không phải bằng chứng tự đủ.

Điều này cũng đúng khi tìm câu trả lời bằng AI. Hãy mở nguồn mà câu trả lời viện dẫn, kiểm tra lập luận và xem giải pháp đó có được dùng trong những bối cảnh tương tự hay không. Câu trả lời trôi chảy không thay cho bằng chứng.

Một nguyên tắc giống với style guide Go là nhìn lựa chọn từ phía người đọc và người duy trì: nó có rõ mục đích không, có đơn giản vừa đủ không, và có nhất quán ở đúng phạm vi không? Đây là tiêu chí để review, không phải quy luật của ngôn ngữ hay lý do để bắt mọi API phải có cùng cấu trúc. [Go Style Guide at Google](https://google.github.io/styleguide/go/guide.html) đặt clarity và simplicity trước consistency; sự nhất quán không xóa bỏ nhu cầu giải thích vì sao ta chọn một thiết kế.

## 4. Tìm giải pháp, nhưng đánh giá nó trong bối cảnh của mình

Khi chưa biết nên chọn gì, bắt đầu với các nguồn nội bộ: guideline đã có, API của nhóm, framework và thư viện đang dùng, hoặc những quyết định được ghi lại. Sau đó mở rộng sang tiêu chuẩn, guideline của tổ chức khác, API công khai, sách và bài viết.

Mỗi nguồn trả lời một loại câu hỏi. HTTP RFC cho biết ngữ nghĩa giao thức; API của một công ty cho ta thấy một cách triển khai thực tế; guideline nội bộ cho biết tổ chức đã thống nhất điều gì. Chúng không thay thế nhau. Một API phổ biến không chứng minh lựa chọn đó hợp với miền nghiệp vụ, yêu cầu an toàn hay client của ta.

So sánh các lựa chọn bằng cùng tiêu chí: nhu cầu người dùng, tính tương thích, bảo mật, chi phí triển khai và khả năng thay đổi. Nếu dùng công cụ tìm kiếm hoặc AI để tổng hợp, mở lại nguồn ban đầu và kiểm tra claim. Kết quả tìm kiếm giúp tạo danh sách giả thuyết; quyết định cần dựa trên thông tin có thể kiểm chứng.

Hãy kiểm tra cả bối cảnh phiên bản và cách hệ thống được triển khai. Một framework có thể cung cấp sẵn cách phân trang hoặc định dạng lỗi, nhưng nếu các API dùng nhiều stack khác nhau thì lấy mặc định của từng framework làm chuẩn có thể tạo ra nhiều hợp đồng không nhất quán. Với câu trả lời từ AI, ưu tiên công cụ cho xem nguồn để ta xác minh nguồn có thật, thông tin còn phù hợp và giải pháp có phổ biến trong bối cảnh tương tự hay không. “Một công ty lớn đang làm vậy” cũng chưa phải lý do: cần biết vì sao lựa chọn đó hợp với use case của họ và có hợp với consumer của mình không.

## 5. Ghi quyết định đủ để người khác hiểu cả lý do lẫn cái giá

Một Architectural Decision Record (ADR) lưu lại câu hỏi quan trọng, các lựa chọn đã cân nhắc, quyết định cuối cùng, lý do và hệ quả tốt/xấu. Có thể viết ADR trong Markdown, wiki hoặc hệ thống tài liệu của nhóm. Mục đích không phải tạo nghi thức cho mọi chi tiết, mà để các quyết định có ảnh hưởng rộng không bị mất khỏi trí nhớ của người tạo ra chúng.

Với quy ước đường dẫn, một ADR có thể ghi:

- **Bối cảnh:** nhiều API mới đang được thiết kế; client thường phải học lại cách gọi collection.
- **Lựa chọn:** danh từ số ít, danh từ số nhiều, hoặc giữ nguyên cách đặt tên cục bộ.
- **Quyết định:** API mới dùng danh từ số nhiều cho collection.
- **Lý do:** nhóm đã chọn quy ước này để tạo một bề mặt dễ dự đoán.
- **Hệ quả:** API cũ không tự đổi đường dẫn; nhóm sẽ áp dụng cho operation mới và đánh giá migration riêng khi có lý do.
- **Nguồn:** guideline, ví dụ trong hệ thống, phản hồi của client và các tiêu chuẩn có liên quan.

Hãy ghi cả điểm trừ. Nếu chỉ ghi “dùng số nhiều vì chuẩn hơn”, ADR không cho người sau biết phạm vi, bằng chứng hay điều kiện có thể khiến nhóm đổi quyết định.

Với quyết định có ảnh hưởng đáng kể, một ADR có thể tách rõ **bối cảnh và vấn đề**, **các lựa chọn**, **quyết định cùng hệ quả tốt/xấu**, **ưu và nhược điểm của từng lựa chọn**, và **nguồn thông tin bổ sung**. Một dự án có thể giữ nhiều ADR như nhật ký quyết định. Không phải câu hỏi nào cũng cần nghiên cứu dài: nếu thuật ngữ đã rõ trong miền nghiệp vụ và use case, hãy ghi lý do vừa đủ thay vì tạo thủ tục không mang thêm hiểu biết.

### Ghi constraint như một giả thuyết cần kiểm tra

Khi một quyết định xuất phát từ giới hạn của consumer hoặc provider, ADR nên ghi rõ ai xác nhận, constraint được quan sát ở đâu, use case nào bị ảnh hưởng, và điều gì đã được thử để kiểm chứng. Sau đó ghi lựa chọn có thể dùng, chi phí vận hành, ai sở hữu thay đổi và điều kiện khiến nhóm cần đánh giá lại.

Ví dụ, “hệ thống đối tác chỉ hỗ trợ POST/XML” chưa đủ để trở thành quy tắc cho mọi API. Hãy xác nhận client, phiên bản và đường đi qua proxy; hỏi xem có thể nâng cấp hoặc đặt adapter ở phía đối tác không; rồi mới so sánh adapter riêng, một convention chung hay API theo format/market. Nếu nhiều team cùng gặp một tình huống, ADR giải thích lý do và guideline đưa ra cách áp dụng nhất quán. Nếu capability đi qua team có ownership khác nhau, quyết định cũng cần cân nhắc liệu API chung có tạo phụ thuộc release/vận hành hay không.

Quyết định tốt không chỉ ghi “đã chọn X”. Nó giữ lại bằng chứng, phạm vi, chi phí và giả định cần theo dõi để người review biết khi nào lựa chọn vẫn hợp lý. Đây là cách biến trade-off đã xác minh thành kiến thức dùng lại mà không biến một giới hạn cục bộ thành luật toàn tổ chức.

## 6. ADR là nhật ký lý do; guideline là hướng dẫn dùng hằng ngày

ADR thường trình bày đầy đủ bối cảnh và đánh đổi. Khi thiết kế một operation, người đọc không nên phải lục mười ADR để tìm xem path, pagination, response và lỗi cần phối hợp thế nào. Guideline gom các quyết định đã được chấp nhận thành hướng dẫn thực hành, đồng thời dẫn về ADR khi cần hiểu sâu lý do.

Vì vậy hai tài liệu bổ sung cho nhau. ADR giúp truy lại tại sao ta chọn một hướng; guideline giúp nhóm áp dụng lựa chọn đó nhất quán cho tình huống thường gặp. Guideline không cần lặp lại toàn bộ lịch sử tranh luận, nhưng phải đủ cụ thể để người đọc thực hiện việc thiết kế và biết khi nào hướng dẫn không áp dụng.

Guideline vẫn hữu ích cho một người làm nhiều API. Nó giúp nhớ lại các quyết định trước và giảm việc tự chọn khác nhau theo từng ngày. Trong nhóm, nó còn giúp người mới hiểu quy ước mà không phải đoán từ code cũ.

Guideline không chỉ là hàng rào buộc các API giống nhau. Nó có thể dẫn người thiết kế qua nhiều lớp cùng lúc: path, status, representation, pagination, filter và lỗi của một operation. Một recipe đầy đủ giúp nhóm không phải ráp câu trả lời từ nhiều ADR rời rạc; rule tự động có thể bắt những lỗi cấu trúc lặp lại, còn lựa chọn có hợp nhu cầu và bối cảnh hay không vẫn cần người đánh giá.

## 7. Governance nên giúp người làm API, không chỉ bắt lỗi họ

API governance có thể cung cấp guideline, công cụ, tư vấn, đào tạo và cách xử lý thay đổi. Nếu governance chỉ gồm một bộ luật dài và thông báo vi phạm, người thiết kế có thể thấy nó như cảnh sát kiểm tra sự đồng nhất, còn nhu cầu của client bị đẩy xuống sau.

Một hệ thống hỗ trợ tốt giải thích cách áp dụng quy tắc, nêu đường dẫn tìm thêm thông tin và cho phép nhóm trao đổi khi tình huống khác thường. Người review hỏi lý do của một thiết kế, đưa ra tác động và giúp tìm giải pháp; họ không chỉ chấm điểm đúng/sai theo tên gọi.

Guideline có ích cả khi chỉ một người thiết kế API: nó giúp ghi nhớ lựa chọn và giữ cách làm ổn định theo thời gian. Khi nhiều người hoặc nhiều API cùng thuộc một tổ chức, một hướng dẫn chung giúp người mới làm việc nhanh hơn và giảm việc mỗi nhóm phải tự phát minh lại quy ước. Governance vì vậy nên hỗ trợ toàn bộ vòng đời bằng tư vấn, công cụ, đào tạo và advocacy; guideline vẫn có thể tồn tại độc lập với một chương trình governance chính thức.

Điều này không có nghĩa mọi luật đều tùy ý. Một yêu cầu an toàn hoặc hợp đồng kỹ thuật có thể bắt buộc. Nhưng ngay cả một yêu cầu bắt buộc cũng cần có nguồn, phạm vi và hướng xử lý khi nhóm phát hiện ngoại lệ hợp lệ.

## 8. Dùng MUST, SHOULD và MAY có đúng ý nghĩa

Các từ <code>MUST</code>, <code>SHOULD</code> và <code>MAY</code> giúp phân biệt mức yêu cầu trong một chuẩn hoặc guideline. [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119.html), được [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174.html) cập nhật, quy định chúng mang nghĩa đặc biệt khi được viết hoa và tài liệu nói rõ đang áp dụng cách diễn giải này. <code>MUST</code> là yêu cầu tuyệt đối trong phạm vi tài liệu; <code>SHOULD</code> vẫn cho phép ngoại lệ khi đã cân nhắc đầy đủ; còn <code>MAY</code> nói lựa chọn là tùy chọn.

Viết hoa không làm một ý kiến thành tiêu chuẩn. Tài liệu phải nói những từ đó được diễn giải theo RFC nào và áp dụng cho đối tượng nào. Nếu guideline nội bộ ghi “API MUST dùng UUID” thì đó là chính sách của tổ chức sau khi được thông qua, không phải luật của HTTP hoặc OpenAPI.

Không nâng mọi gợi ý thành <code>MUST</code>. Một quy tắc quá cứng sẽ biến các khác biệt hợp lệ thành lỗi; một quy tắc mơ hồ lại khiến người đọc và linter không biết phản ứng thế nào. Hãy nói rõ điều kiện, phạm vi, và vì sao ngoại lệ có thể được chấp nhận.

## 9. Guideline tốt kết hợp nguyên tắc với công thức thao tác

Một danh sách quy tắc rời rạc chưa chắc giúp người thiết kế hoàn thành công việc. Khi làm một thao tác tìm kiếm, họ cần xem path, query, pagination, response thành công, lỗi và dữ liệu đi kèm cùng nhau. Một recipe như “Thiết kế operation tìm kiếm” có thể dẫn qua toàn bộ các phần đó, kể cả trường hợp nào nên bỏ lọc hoặc giới hạn nào cần nêu.

Một rule có thể được dùng trong nhiều recipe. Ví dụ, quy tắc về error response dùng lại ở recipe tạo, cập nhật và tìm kiếm. Ngược lại, recipe giúp người đọc nhìn thấy các quy tắc phối hợp ra sao và khi nào chúng không áp dụng. Mục tiêu là giúp hoàn thành tác vụ thiết kế, không buộc người đọc nhớ một tập luật khổng lồ.

Hãy nêu điều kiện và giới hạn ngay trong recipe. Nếu tìm kiếm theo dữ liệu nhạy cảm, cách đặt query có thể khác để tránh lộ thông tin. Nếu một endpoint phải tương thích với client cũ, recipe cập nhật dữ liệu không thể được áp dụng máy móc như một API chưa phát hành.

## 10. Guideline có thể chứa tài liệu, ví dụ và công cụ

Guideline có thể gồm principles và rules, recipe, ví dụ OpenAPI hoặc JSON Schema, template, thư viện component dùng chung, checklist quy trình, mẫu ADR, nguồn đáng tin cậy và các ghi chú implementation cần thiết. Một linter có thể tự kiểm tra những quy tắc biểu diễn được trong OpenAPI.

Một bộ guideline thực dụng có thể ghép năm loại nội dung: (1) nguyên tắc và rule; (2) recipe hành động; (3) artifact dùng ngay như OpenAPI template, ví dụ và component library; (4) thông tin quy trình như đầu vào/đầu ra mong đợi, vai trò, thời điểm phối hợp, nguồn nghiên cứu và mẫu ADR; (5) ghi chú implementation hoặc architecture khi chúng giúp hiểu trade-off. Không nhất thiết nhét mọi loại vào một tài liệu duy nhất.

Shared component có ích khi cùng một định nghĩa được dùng ở nhiều nơi. Nếu mọi API phải dùng một response lỗi chung, thư viện OpenAPI có thể định nghĩa nó một lần, còn các tài liệu khác tham chiếu tới đó. Cách này vừa giảm lặp vừa cho phép lint kiểm tra rằng đúng component được sử dụng.

Có thể ghi thêm lưu ý triển khai nếu nó giúp người thiết kế hiểu đánh đổi, chẳng hạn pagination cursor cần trạng thái ổn định nào. Nhưng đừng nhồi toàn bộ hướng dẫn vận hành hoặc kiến trúc vào guideline thiết kế. Khi phần triển khai lớn lên, hãy tạo tài liệu riêng rồi nối link để mỗi guide có đúng việc của nó.

OpenAPI template và component dùng chung nên ở dạng sẵn để tham chiếu, thay vì chép cùng định nghĩa vào từng operation. Dùng chung giảm chỗ phải sửa và cho phép linter kiểm tra cách dùng nhất quán; đổi lại, reference và phiên bản cần có chủ sở hữu rõ để không tạo phụ thuộc mơ hồ. Linter xử lý điều máy có thể diễn đạt chính xác; recipe, review và giải thích hỗ trợ phần cần phán đoán.

## 11. Bắt đầu nhỏ với những operation thường gặp

Đừng cố viết guideline bao phủ mọi tình huống trước khi thiết kế API đầu tiên. Hãy bắt đầu với các recipe phổ biến như tạo, đọc, tìm/liệt kê, cập nhật và xóa. Chúng buộc nhóm thống nhất những quyết định thường xuyên: method và status HTTP, cấu trúc path, model, lỗi, pagination và các header.

Ví dụ tìm tài khoản có thể cần một recipe chỉ rõ endpoint, đầu vào, response, cách biểu diễn danh sách rỗng và tham số pagination. Từ ví dụ hoàn chỉnh ấy, nhóm rút ra nguyên tắc dùng chung và ghi ADR cho quyết định có ảnh hưởng rộng. Nếu chỉ ghi các rule trước mà chưa thấy chúng phối hợp trên một operation, nhóm có thể tạo những luật mâu thuẫn.

Một recipe tìm kiếm có thể đi từ mục tiêu “liệt kê giao dịch” tới method và path; tên, vị trí và tính bắt buộc của filter, pagination, sort; representation dữ liệu; status, body và header khi thành công; cùng lỗi có thể xảy ra và cách trả về danh sách rỗng. Nhóm có thể dùng lại rule Problem Details hoặc convention cursor trong nhiều recipe, nhưng từng recipe cần nói rõ khi nào không áp dụng. Tìm dữ liệu nhạy cảm có thể cần thiết kế khác vì chính filter cũng có thể làm lộ thông tin.

Các việc ít gặp như tải file lớn, bulk operation hoặc workflow nhiều bước có thể chờ tới khi xuất hiện nhu cầu thật. Khi chưa biết hạ tầng, bảo mật và client constraints ra sao, recipe viết sớm có thể đưa ra một giải pháp sai rồi trở thành luật khó gỡ.

## 12. Chỉ thêm rule khi nó mang lại giá trị

Mỗi rule nên góp phần cụ thể vào tính dễ dùng, khả năng tương thích, an toàn, hiệu quả hoặc sự nhất quán. Một yêu cầu “mọi ID phải là số” cần chứng minh vì sao kiểu số phù hợp mọi miền nghiệp vụ. Nếu không có lý do đủ mạnh, đừng tự động áp nó lên tất cả resource.

Trước khi thêm rule, viết câu trả lời cho ba câu hỏi: vấn đề nào sẽ giảm đi; quy tắc áp dụng ở phạm vi nào; và chi phí nào xuất hiện khi một API không thể tuân theo? Nếu câu trả lời chỉ là “để dễ lint”, rule đang làm công cụ thuận tiện hơn nhưng chưa chắc làm API tốt hơn.

Một guideline lớn cũng không tự động có giá trị vì nó dài. Vài trăm rule rời rạc có thể gây quá tải và còn bỏ sót cách phối hợp giữa chúng. Hãy ưu tiên các quy tắc có cơ sở và ghép chúng vào recipe giúp giải quyết công việc cụ thể.

## 13. Thay guideline như thay một hợp đồng dùng chung

Guideline ảnh hưởng tới các API hiện có, client đã tích hợp, tài liệu và pipeline lint. Nếu đổi quy ước số nhiều thành số ít rồi yêu cầu mọi API sửa ngay, ta có thể tạo ra breaking change mà không đem lại lợi ích đủ lớn.

Một cách tiến triển an toàn hơn là dùng quy ước mới cho API mới, áp dụng cho operation mới khi không phá client, và chỉ thiết kế migration cho API cũ khi có lợi ích đo được. Trước khi đổi một rule, xác định ai bị ảnh hưởng, có thể phát hành từng bước không, và version của guideline hay ruleset hiện tại nào đang được các dự án dùng.

Đừng đổi hành vi pagination hoặc semantics lỗi của API đang chạy chỉ để bề mặt trông “đẹp” hơn. Thay mặc định pagination hoặc đổi từ <code>400</code> sang <code>422</code> có thể làm client đổi hành vi dù người thiết kế xem đó là cải thiện. Tránh tạo một version guideline mới cho mọi lần sửa nếu phải duy trì quá nhiều biến thể; hãy quy định cách API mới tuân thủ và cách hệ thống cũ tiến triển mà không làm consumer hiện tại hỏng bất ngờ.

Có thể version guide để ghi lại lịch sử, nhưng nhiều phiên bản buộc các nhóm phải nhớ API nào theo chuẩn nào. Versioning giúp khi thay đổi có chủ ý; nó không thay thế việc thiết kế đường chuyển đổi. Một danh sách exception cụ thể thường dễ quản lý hơn việc tạo quy tắc mới cho mọi API cũ.

## 14. Ngoại lệ phải có bối cảnh, không phải một lỗ hổng mơ hồ

Một guideline dùng chung không thể dự đoán mọi API. Có thể một endpoint chỉ dùng bởi một hệ thống cũ, một quy ước đã public không thể đổi ngay, hoặc một nhóm client có constraint đặc biệt. Khi đó, ngoại lệ có thể hợp lý nếu nó được ghi rõ và có phạm vi nhỏ.

Một exception tốt nêu rule nào không áp dụng, trên API hoặc operation nào, vì sao, ai chịu trách nhiệm và điều kiện nào khiến nhóm xem xét lại. Nếu exception chỉ được thêm vào cấu hình mà không có lý do, người sau không biết nó là quyết định thiết kế, lỗi chưa xử lý hay đường tắt tạm thời.

Với Spectral, có thể tùy chỉnh hoặc bỏ qua một finding theo file và vị trí. Cú pháp thay đổi theo phiên bản, nên kiểm tra tài liệu của bản đang pin. Nguyên tắc ổn định là làm exception hẹp nhất có thể và để lại rationale dễ tìm. Tắt toàn bộ rule vì một endpoint hợp lệ sẽ che cả những lỗi khác.

## 15. Linter kiểm tra tài liệu API, không tự thiết kế API

API linting phân tích tài liệu như OpenAPI để tìm lỗi viết tài liệu hoặc vi phạm guideline có thể biểu diễn thành luật. Nó có thể bắt tên field sai convention, parameter bắt buộc không đúng, thiếu response đã thống nhất hoặc operation tìm kiếm thiếu pagination được yêu cầu.

Linter có thể chạy trong editor, CLI hoặc CI. Chạy sớm khi thiết kế giúp nhóm sửa trước khi client phụ thuộc vào hợp đồng. Khi chạy trong CI, kết quả cũng giúp giữ cùng một chuẩn qua nhiều thay đổi. Nhưng linter chỉ phân tích đầu vào mà ta cấu hình cho nó; nếu pipeline không chạy trên mọi tài liệu cần kiểm tra, không thể kết luận toàn bộ API đều được lint.

Linter kiểm tra tài liệu đầu ra, nên vẫn dùng được dù OpenAPI được viết tay, tạo trong IDE hay xuất từ một API editor. Cách tạo file không thay đổi những gì ruleset có thể và không thể suy ra từ chính tài liệu đó.

Linter giúp người thiết kế không phải ghi nhớ mọi chi tiết. Nó nên để nhóm tập trung hơn vào câu hỏi API có giải quyết nhu cầu người dùng hay không, chứ không trả lời câu hỏi đó thay cho họ. Hình 18.2 minh họa finding ngay cạnh vị trí trong tài liệu: tên property sai quy ước, search thiếu tham số phân trang, parameter đặt ở sai cấp hoặc security scope chưa được khai báo. Nhìn thấy lỗi trong lúc đang thiết kế giúp ta sửa trước khi client dựa vào hợp đồng; nếu đợi tới sau khi triển khai, một thay đổi tên có thể buộc phải giữ tương thích ngược.

Linting là cách làm có thể áp dụng cho nhiều dạng API, nhưng từng công cụ chỉ hiểu những định dạng và quy tắc mà nó hỗ trợ. Sách dùng Spectral với OpenAPI, AsyncAPI và JSON Schema, đồng thời nhắc rằng hệ sinh thái cũng có linter cho gRPC và GraphQL. Quy trình đặt guideline rồi tự động hóa phần kiểm tra được có thể dùng chung; còn rule về path, operation hay HTTP status không tự chuyển nguyên xi sang giao thức khác. Hãy kiểm tra định dạng mà phiên bản công cụ của mình hỗ trợ trước khi chọn ruleset.

## 16. Tách lỗi mô tả khỏi lỗi thiết kế và hành vi

Có ít nhất ba lớp cần review riêng:

1. **Tài liệu có hợp lệ không?** Ví dụ key OpenAPI sai cấu trúc hoặc giá trị không phù hợp schema của định dạng.
2. **Thiết kế có tuân guideline đã chọn không?** Ví dụ operation tìm kiếm thiếu tham số mà nhóm quy định.
3. **API thật có đúng nghiệp vụ và an toàn không?** Ví dụ client chỉ được đọc tài khoản thuộc tenant của mình.

Linter kiểm tra tốt lớp đầu và một phần lớp hai. Nó có thể thấy tài liệu khai báo security scheme, nhưng không tự chứng minh handler xác minh token đúng, truy vấn dữ liệu có giới hạn theo tenant hay người dùng có quyền đọc object ID được gửi lên. [OWASP API Security Top 10](https://owasp.org/API-Security/editions/2023/en/0x11-t10/) nhấn mạnh kiểm tra quyền trên object ở từng function có truy cập dữ liệu qua ID từ người dùng. Đó là hành vi cần review kiến trúc và kiểm chứng ở runtime.

Vì thế, “lint sạch” chỉ có nghĩa tài liệu không có finding từ ruleset đã chạy. Nó không chứng minh operation hợp nhu cầu, authorization đúng, hay implementation tuân thủ hợp đồng.

## 17. Xây rule từ guideline, không từ sở thích ngẫu nhiên

Mỗi lint rule cần một căn cứ: guideline đã thống nhất, một yêu cầu kỹ thuật, một tiêu chuẩn hoặc ADR. Nên dẫn từ rule tới phần giải thích tương ứng. Khi không tìm được lý do, dừng lại để xem rule có cần thiết hay không thay vì cố viết code lint trước.

Rule có thể hướng tới hai loại vấn đề. Một loại kiểm tra cách viết OpenAPI: tài liệu có đủ cấu trúc, tên tham chiếu đúng và thành phần có thể tái sử dụng không? Loại kia kiểm tra guideline thiết kế: path collection có theo convention, response lỗi có chuẩn dùng chung, hay query có pagination như đã quyết định không?

Tách hai loại này giúp người viết hiểu finding. “OpenAPI syntax không hợp lệ” khác với “guideline tổ chức đề nghị dùng tên plural”. Finding đầu là vấn đề định dạng hoặc hợp đồng; finding sau phụ thuộc chính sách và có thể có ngoại lệ.

Mỗi rule thiết kế nên dẫn về lý do có thể kiểm tra lại. Spectral có thể gắn <code>documentationUrl</code> để người nhận finding đọc đúng guideline; nếu quyết định chưa thành guideline, có thể dẫn tới ADR. Nếu không tìm được một căn cứ hợp lệ, hãy cân nhắc viết guideline khi quy tắc có ích cho nhiều API, hoặc bỏ rule. Đừng biến sở thích cá nhân thành luật bắt buộc chỉ vì linter có thể kiểm tra nó.

## 18. Một rule nên xử lý một vấn đề vừa đủ nhỏ

Không nên tạo một rule duy nhất mang tên “API phải đúng guideline”. Nó quá rộng để viết và không cho biết phải sửa gì. Cũng không nên có một rule duy nhất kiểm tra mọi phần của operation tìm kiếm nếu pagination là bắt buộc nhưng filter chỉ là gợi ý.

Hãy tách thành những điều kiện dễ hiểu: có parameter <code>limit</code>, schema của nó đúng kiểu, parameter <code>cursor</code> có mặt, response mang cấu trúc pagination mong muốn. Sau đó nhiều rule có thể cùng hỗ trợ recipe tìm kiếm. Một finding chính xác giúp người thiết kế sửa đúng phần mà không cần đọc lại toàn bộ guideline.

Tên rule nên ngắn nhưng mô tả đúng điều kiểm tra. Mô tả nên dẫn tới hướng dẫn hoặc nói rõ yêu cầu. Nếu tên quá chung, người dùng không biết vấn đề; nếu mô tả liệt kê mười điều kiện khác nhau, rule đang ôm quá nhiều trách nhiệm.

Hãy nhìn rule qua tên và câu mô tả: người đọc phải đoán được chính xác nó đang kiểm tra gì. <code>api-guidelines</code> quá chung; một rule gộp pagination, filter và cả response thành công lẫn lỗi thì quá rộng. Một rule như <code>standard-pagination-parameters</code> có thể kiểm tra một yêu cầu rõ ràng: operation tìm kiếm tham chiếu tới component pagination dùng chung. Nhiều rule nhỏ vẫn có thể cùng nhau bao phủ một recipe; chúng không cần cùng mức severity nếu một điều là bắt buộc còn điều kia chỉ được khuyến nghị.

## 19. Dùng component chung để giảm việc phải kiểm tra

Giả sử mọi API phải trả cùng một response <code>500</code>. Ta có thể lint nhiều chi tiết bên trong từng response: media type, description, schema và các property. Hoặc định nghĩa response dùng chung trong OpenAPI library, yêu cầu operation tham chiếu tới nó, rồi lint đúng một điều: reference có được dùng không.

Component dùng chung giảm trùng lặp trong hợp đồng lẫn rules. Khi định nghĩa chung thay đổi, các API tham chiếu tới nó nhận cùng một thay đổi; đó là lợi ích nhưng cũng là ảnh hưởng lan rộng cần review. Hãy dùng component cho định nghĩa thật sự dùng chung, không gom các response khác nghĩa chỉ để giảm số dòng lint.

Ví dụ, nếu tổ chức yêu cầu mọi operation có cùng response <code>503</code> với một schema chuẩn, có thể đặt response đó trong thư viện OpenAPI dùng chung. Rule khi ấy kiểm tra operation có trỏ tới đúng component hay không, thay vì kiểm tra lại toàn bộ schema ở từng endpoint. Cách kiểm tra này chỉ hợp lý khi component là nguồn đáng tin và tài liệu được lint vẫn chứa reference cần kiểm tra.

Tách guideline nhỏ từ các recipe và dùng component làm cho rule đơn giản hơn. Nếu vẫn cần kiểm tra nhiều quan hệ, hãy xác định đó là một rule có lý do rõ hay nhiều rule nhỏ.

## 20. Quy trình tạo rule: tìm mục tiêu, kiểm tra và trả feedback

Một rule thường thực hiện ba bước. Trước tiên nó tìm phần tử cần kiểm tra trong tài liệu. Sau đó áp dụng điều kiện lên giá trị tìm được. Cuối cùng, nếu điều kiện sai, nó báo vấn đề ở đúng vị trí với hướng sửa.

Trong Spectral, phần <code>given</code> chọn dữ liệu, thường qua JSONPath; phần <code>then</code> chọn phép kiểm tra. Một rule kiểm tra tên query parameter có thể tìm các parameter có <code>in: query</code>, rồi kiểm tra trường <code>name</code> theo convention đã chọn.

Hình 18.3 rút quy trình ấy thành một rule kiểm tra tên query parameter theo camel case:

```yaml
query-name-camel:
  given: '$..parameters[?(@.in == "query")].name'
  then:
    function: casing
    functionOptions:
      type: camel
```

Đây là mảnh rule minh họa, chưa phải ruleset hoàn chỉnh: một cấu hình dùng thật còn cần mô tả, message, severity và các thông tin phù hợp với phiên bản công cụ. Selector tìm tên của parameter có <code>in: query</code>, rồi function kiểm tra cách viết. Trước khi đưa vào CI, hãy thử selector với parameter ở cấp path, cấp operation, component dùng chung và reference; đúng function mà chọn sai phần tử vẫn tạo kết quả sai.

Đừng bắt đầu bằng một đường dẫn JSONPath dài rồi giả định nó đúng. Hãy thử trên một tài liệu OpenAPI hợp lệ, có đủ biến thể cần nhắm và biến thể cần bỏ qua. Có thể tạo rule tạm để in ra các phần tử được chọn, rồi mới bổ sung điều kiện. Nếu target sai, phần check và message sau đó dù chính xác cũng không cứu được rule.

Trong ví dụ Spectral của sách, một cách kiểm tra nhanh là tạm dùng function <code>undefined</code> để cho thấy rule đã chọn những phần tử nào. Đây là mẹo gỡ lỗi, không phải rule cuối cùng; hãy xác nhận cú pháp với phiên bản Spectral đang pin trước khi dùng.

Ví dụ trong sách dùng selector <code>$.info.version</code> để nhắm version trong object <code>info</code> ở gốc tài liệu. Function tạm <code>undefined</code> cho thấy linter đã chọn field nào; sau đó thay nó bằng check thật. Đây là bước gỡ lỗi, không phải rule cuối cùng.

## 21. Nhắm đúng phần tử trong OpenAPI

Một parameter có thể nằm ở cấp path, operation hoặc trong components. Rule chỉ tìm <code>paths.*.*.parameters</code> sẽ bỏ sót parameter dùng chung trong <code>components.parameters</code>. Ngược lại, một biểu thức quá rộng như <code>$..parameters</code> có thể chọn các thuộc tính không phải OpenAPI parameter nếu tên key xuất hiện trong schema khác.

JSONPath có thể dùng root path, wildcard, recursive lookup, lựa chọn nhiều key và filter. Hãy ưu tiên nhiều path dễ đọc nếu một path phức tạp khó review. Alias cho path hay dùng giúp giảm copy/paste và giúp người đọc thấy ý định như “search operations” thay vì phải giải mã biểu thức.

JSONPath được chuẩn hóa trong RFC 9535, nhưng Spectral ở phiên bản sách dùng JSONPath Plus, một implementation có thêm tính năng so với chuẩn. Vì thế, cùng một biểu thức có thể được các engine hỗ trợ khác nhau. Hãy kiểm tra theo implementation và phiên bản đang pin, thay vì cho rằng mọi công cụ ghi “JSONPath” đều hiểu selector giống nhau.

Nếu JSONPath tham gia vào kiểm soát truy cập hoặc một cơ chế bảo mật khác, khác biệt giữa các implementation có thể tạo hành vi bất ngờ và bị khai thác. Hãy pin engine, kiểm tra expression và dữ liệu đầu vào, rồi thử các trường hợp biên trước khi dựa vào kết quả để bảo vệ dữ liệu.

README chính thức của JSONPath Plus ghi dự án hiện không được duy trì tích cực. Trang phát hành của repository vẫn liệt kê v10.4.1, ngày 25/06/2026 (đối chiếu ngày 25/11/2026). Hai tín hiệu này nói những điều khác nhau: dự án đã phát hành phiên bản gần đây, nhưng một lần phát hành không chứng minh rằng nhóm cam kết hỗ trợ thường xuyên. Khi chọn dependency, hãy xem tuyên bố của maintainer cùng lịch sử phát hành, phản hồi issue và chính sách bảo mật. Trạng thái này thuộc implementation JSONPath Plus, không phải chuẩn JSONPath RFC 9535, và không cho biết phiên bản Spectral đang pin dùng dependency nào bên trong. Nếu dùng JSONPath Plus trực tiếp, hãy tự đánh giá mức bảo trì; với Spectral, kiểm tra riêng phiên bản và dependency thực tế.

Resource collection và resource item có thể được nhận ra từ hình dạng path, còn phương thức HTTP phân biệt operation. Nhưng đó là heuristic theo guideline cụ thể, không phải quy tắc phổ quát của OpenAPI. Luôn kiểm tra target bằng tài liệu thật, kể cả đường dẫn có nested resource hoặc pattern đặc biệt.

Một vài mảnh JSONPath cho thấy các phép chọn kết hợp với nhau ra sao: <code>$.paths.*[post,put].responses</code> lấy response của các operation POST và PUT; <code>$..parameters</code> tìm danh sách parameter ở nhiều cấp; filter như <code>[?(@.in === "query" || @.in === "path")]</code> giữ lại query và path parameter. <code>@</code> là phần tử đang xét. Khi dùng regex filter cùng phép tìm đệ quy, cần kiểm tra field <code>in</code> tồn tại trước, vì filter cũng có thể chạy trên phần tử không phải parameter.

Thường parameter nằm ở path, operation hoặc <code>components.parameters</code>. Có thể viết ba selector riêng: <code>$.paths.*.parameters</code> cho cấp path, <code>$.paths.*.*.parameters</code> cho operation, và <code>$.components.parameters</code> cho component dùng lại. Một đường đệ quy như <code>$..parameters</code> gọn hơn nhưng dễ bắt nhầm cấu trúc khác.

Alias giúp đặt tên cho những selector dùng lại dưới <code>aliases</code> và có thể mở rộng chúng bằng JSONPath tương đối. Trong ví dụ của sách, path collection được nhận diện theo quy ước không kết thúc bằng <code>}</code>, còn path unit có biến path nên kết thúc bằng ký tự đó; ghép alias collection với phương thức GET để tạo alias cho operation tìm kiếm. Các alias tổng quát như <code>#AllParameters</code> cũng có thể gộp parameter ở ba cấp, rồi alias <code>#AllQueryParameters</code> lọc riêng query. Đây là quy ước của guideline minh họa, không phải ý nghĩa bắt buộc của OpenAPI; hãy kiểm tra nó với các path thật của API. Đặt dấu nháy quanh tham chiếu alias trong YAML để <code>#</code> không bị hiểu thành comment.

## 22. Lint reference đã giải quyết hay reference nguyên bản?

Một phần tử trong OpenAPI có thể được viết inline hoặc qua <code>$ref</code> tới component cục bộ hay tài liệu dùng chung. Một rule cần quyết định nó muốn kiểm tra giá trị sau khi reference được phân giải hay muốn kiểm tra chính reference.

Nếu muốn xác nhận rằng parameter đã phân giải có tên và schema đúng, hãy lint tài liệu đã resolve. Nếu muốn buộc nhóm tham chiếu tới component dùng chung thay vì chép nội dung inline, cần lint bản thô để rule còn nhìn thấy <code>$ref</code>. Chọn sai mode có thể làm rule không tìm ra phần tử hoặc tưởng nội dung được inline.

Việc phân giải reference cũng chịu ảnh hưởng của base URI và vị trí tài liệu. Hãy dùng công cụ tương thích với phiên bản OpenAPI đã pin và kiểm tra link ngoài theo chính sách của nhóm. Không để một rule dùng reference không tin cậy thực thi code hay truy cập nguồn ngoài mà không được review.

Trong Spectral ở phiên bản sách, rule mặc định chạy trên tài liệu đã resolve: selector tới <code>parameters.*.name</code> vẫn thấy tên parameter dù nội dung đến từ <code>$ref</code>. Đặt <code>resolved: false</code> để rule đọc tài liệu thô và nhắm trực tiếp vào <code>parameters.*.$ref</code>. Hai chế độ trả lời hai câu hỏi khác nhau: giá trị sau khi tham chiếu có đúng không, hay hợp đồng có dùng đúng tham chiếu được yêu cầu không. Hãy thử cả hai selector trên cùng một tài liệu mẫu để xác nhận chúng không bị đảo ngược.

## 23. Các kiểu kiểm tra thường gặp

Với giá trị đơn như tên field, pattern hoặc cờ <code>required</code>, dùng phép kiểm tra nhỏ cho đúng trường. Với tên property trong object, cần kiểm tra key chứ không phải value. Với một phần tử bắt buộc trong object, target object rồi xác nhận field tồn tại; nếu target chính field bị thiếu, rule có thể không chạy và không báo gì.

Phần <code>then</code> có thể chứa một hoặc nhiều phép kiểm tra. Dùng <code>field</code> để đi từ phần tử được chọn tới trường con cần kiểm tra; ví dụ kiểm tra <code>name</code> theo casing và kiểm tra <code>required</code> có bị bật sai hay không. Với key của object như tên property trong schema, dùng field đặc biệt <code>@key</code>, vì key không phải value của property. Có thể truyền <code>functionOptions</code> cho phép kiểm tra như <code>casing</code> hoặc <code>pattern</code>; gộp nhiều check vào cùng rule chỉ nên làm khi chúng mô tả một vấn đề và có cách sửa thống nhất.

Muốn bắt buộc một field, hãy nhắm vào object chứa nó rồi dùng <code>field</code> cùng function <code>defined</code>. Nếu selector chỉ tìm field đó, trường hợp field bị thiếu sẽ không có phần tử nào để kiểm tra nên finding không xuất hiện. Với danh sách <code>required</code> của schema, ví dụ trong sách làm rõ field này ngay cả khi danh sách rỗng: dùng <code>[]</code> nếu không bắt buộc property nào. Tương tự, với status <code>500</code>, cần target object <code>responses</code> rồi kiểm tra field <code>500</code> bên trong.

Với array, kiểm tra phần tử cần có bằng điều kiện nói rõ array chứa item nào. Có thể xác nhận array parameter chứa header <code>Correlation-Id</code>, hoặc responses chứa status <code>500</code>. Điều kiện kiểm tra phần tử trong danh sách khác với kiểm tra một property trong object.

Ví dụ, để yêu cầu header <code>Correlation-Id</code> ở cấp path, hãy target từng path và dùng <code>field: parameters</code> để rule vẫn chạy khi danh sách <code>parameters</code> chưa tồn tại. Function <code>schema</code> có thể kiểm tra danh sách đó là array chứa một object có <code>in</code> bằng <code>header</code> và <code>name</code> bằng <code>Correlation-Id</code>. Trong JSON Schema, <code>contains</code> tìm phần tử phù hợp và <code>const</code> yêu cầu giá trị bằng đúng hằng số.

Để cấm phần tử, nhắm vào vị trí mà phần tử có thể xuất hiện rồi yêu cầu nó không được định nghĩa. Ví dụ một path không có parameter vẫn không nên có response <code>404</code> nếu guideline của nhóm định nghĩa vậy. Cần kiểm tra path condition và vị trí chứa response; không suy từ tên endpoint bằng cảm tính.

Guideline cũng có thể yêu cầu header tương quan chỉ xuất hiện ở cấp path, không lặp lại trong từng operation. Khi đó, target danh sách parameter cấp operation và dùng function <code>undefined</code> cho các item có tên <code>Correlation-Id</code>. Hai rule “phải có ở path” và “không được lặp ở operation” kiểm tra hai vị trí khác nhau.

Một trường hợp dễ bỏ sót là <code>POST /resources/search</code>, được dùng khi bộ lọc quá nhạy cảm hoặc quá lớn để đặt trong query string. Nếu guideline yêu cầu operation này không khai báo query parameter, rule phải kiểm tra cả parameter ở cấp path lẫn cấp operation; chỉ nhắm một trong hai nơi sẽ để lọt một cách khai báo hợp lệ về cú pháp nhưng trái chính sách.

## 24. Kiểm tra reference, schema và quan hệ giữa hai phần

Để xác nhận dùng response chung, rule có thể kiểm tra giá trị <code>$ref</code> có trỏ đúng component. Với header dùng chung, target các path object, kiểm tra field <code>parameters</code> và yêu cầu array chứa đúng object <code>$ref</code>. Ví dụ sách dùng <code>const</code> trong JSON Schema để khớp reference chính xác và đặt <code>resolved: false</code> để rule còn nhìn thấy nó. Có thể dùng cách tương tự để buộc response <code>500</code> tham chiếu tới response lỗi chung. Nếu cần buộc response body tham chiếu schema thay vì khai báo inline, hãy kiểm tra field <code>$ref</code> có tồn tại.

Để xác nhận model tuân một hình dạng, rule có thể dùng JSON Schema. Khi giá trị đang kiểm tra chính là một JSON Schema, điều kiện kiểm tra cũng phải là một schema mô tả cấu trúc schema — tức “schema của schema”.

Không nên so sánh nguyên một schema mẫu nếu mỗi response được phép có model riêng. Thay vào đó, mô tả phần cấu trúc bắt buộc, ví dụ response phải có object <code>data</code>, bên trong chứa array, còn item được từng operation định nghĩa. Cách kiểm tra một phần giữ lại tính linh hoạt cần thiết.

Ví dụ, guideline có thể yêu cầu schema của mọi response <code>201</code> phải có property <code>id</code> kiểu string hoặc integer, đồng thời cho phép các property khác. Rule đang kiểm tra một JSON Schema chứ không phải instance dữ liệu; vì vậy, nó cần một schema mô tả những key <code>required</code> và <code>properties</code> của schema đích. Dùng <code>const</code> để so cả mẫu schema sẽ vô tình cấm các property bổ sung.

Một rule khác có thể lấy schema của mọi response thành công của operation tìm kiếm rồi kiểm tra phần chung: response là object, có <code>data</code> bắt buộc, <code>data</code> là array và mỗi item có <code>properties</code>. Schema con trong array vẫn do từng operation định nghĩa. Vì giá trị được kiểm tra là JSON Schema, điều kiện của function <code>schema</code> ở đây là “schema của JSON Schema”; nó mô tả các key phải có trong tài liệu schema, chứ không kiểm tra một response JSON cụ thể.

Một số yêu cầu so sánh hai vùng khác nhau, như request và response của thao tác tạo cùng trỏ tới model đọc/ghi tương ứng, hoặc search filter khớp với response. Core function không đủ để so sánh dữ liệu ở hai nơi xa nhau; khi đó Spectral cho phép đăng ký custom function JavaScript trong ruleset và dùng nó như function có sẵn. Function nhận ba đối số: phần tử được chọn bởi <code>given</code>, options của <code>then</code>, và <code>context</code> chứa đường dẫn cùng tài liệu OpenAPI. Ví dụ sách dùng operation POST/PUT làm input rồi lấy <code>$ref</code> của request và response để so sánh.

Custom function trả về danh sách problem; danh sách rỗng nghĩa là không có lỗi. Mỗi problem có thể kèm message và path cụ thể. Ghép <code>context.path</code> với nhánh như <code>requestBody</code> hoặc <code>responses</code> giúp finding trỏ đúng trường; nếu bỏ path, Spectral dùng vị trí input. Code này chạy trong pipeline và có thể đọc toàn tài liệu, nên cần review correctness, hiệu năng và an toàn như code sản phẩm, không tải function từ nguồn không tin cậy.

Trong ví dụ của sách, custom function được đăng ký trong danh sách <code>functions</code> ở gốc ruleset. Spectral tìm file JavaScript trong thư mục <code>functions/</code> nằm cạnh ruleset, chẳng hạn <code>functions/consistentReferences.js</code>. Tên export có thể khác tên function được gọi trong rule, nhưng function phải là default export. Operation POST/PUT được <code>given</code> chọn làm input; function lấy reference của request và schema trong response thành công đầu tiên. Nếu hai giá trị khác nhau, function trả về hai problem, mỗi problem gắn với một trường <code>$ref</code> và một path được ghép từ <code>context.path</code>. Nhờ vậy người sửa thấy vị trí của cả hai phía đang không khớp. Tài liệu Spectral hiện tại còn mô tả tùy chọn <code>functionsDir</code>; vì vậy, xem thư mục trong sách là mặc định của phiên bản đó và kiểm tra tùy chọn theo bản đang pin.

## 25. Finding tốt nói rõ lỗi ở đâu và làm gì tiếp theo

Một finding hữu ích cần chỉ ra vấn đề có ý nghĩa, vị trí cụ thể, mức độ, và cách khắc phục. <code>wrong-api</code> hoặc “vi phạm guideline” quá mơ hồ. Tên và message như “parameter <code>pageSize</code> phải dùng schema integer” cho người đọc một bước tiếp theo cụ thể hơn.

Danh sách kết quả cũng cần đủ các finding mà ruleset có thể phát hiện. Spectral có thể báo dòng và cột trong tài liệu cùng đường dẫn dạng <code>components.schemas.Product.properties.buyPrice</code>. Nếu một component sai được nhiều operation tham chiếu, finding nên xuất hiện một lần ở chính component để người sửa không tưởng rằng phải chỉnh nhiều bản sao.

Khi tên rule chưa đủ chỉ cách sửa, hãy viết thêm message. Thứ tự Spectral chọn message là: <code>message</code> của rule, rồi <code>description</code>, cuối cùng là message do function trả về. Message có các placeholder <code>{{description}}</code>, <code>{{error}}</code> (message của function), <code>{{path}}</code>, <code>{{property}}</code> (đoạn cuối của path) và <code>{{value}}</code> (giá trị được chọn). Hãy đặt message chứa placeholder trong dấu nháy của YAML để ngoặc nhọn được hiểu là nội dung. Chẳng hạn <code>"{{property}} phải dùng camelCase"</code> nói rõ property nào sai; với response <code>204</code>, message có thể nêu hai cách sửa: bỏ body hoặc đổi sang status cho phép body.

CLI có thể trả vị trí cùng severity để người viết tìm đúng dòng cần sửa; khi terminal được tích hợp với editor, vị trí đó có thể mở thẳng tài liệu. Trong pipeline, JSON hoặc JUnit giúp hệ thống khác đọc finding. Định dạng đầu ra không quyết định finding nào làm build thất bại: severity và ngưỡng exit code là cấu hình riêng. Với Spectral, hãy kiểm tra <code>fail-severity</code> và formatter của đúng phiên bản đã pin thay vì mặc định rằng mọi warning đều chặn CI hoặc mọi warning đều được bỏ qua.

Nếu quy ước yêu cầu phiên bản API theo dạng ba số phân cách bằng dấu chấm, rule có thể kiểm tra trường <code>info.version</code> và báo mẫu hợp lệ ngay trong message. Nhưng pattern kiểm tra ba phần số chỉ thực thi quy ước mà nhóm đã chọn; đừng gọi nó là kiểm tra đầy đủ Semantic Versioning nếu rule chưa xử lý các thành phần như prerelease hay build metadata.

Severity nên phản ánh tác động thay vì được gán hàng loạt. Có thể dùng error cho yêu cầu phải sửa, warning cho đề xuất cần xem nếu thực sự là vấn đề, info cho cải thiện tùy chọn và hint cho điểm cần điều tra. Đây là cách tổ chức phản hồi, không tự nó quyết định quy tắc nào là đúng. Nhóm cần định nghĩa ý nghĩa các mức để mọi người phản ứng nhất quán.

Trong ví dụ của sách, <code>error</code> tương ứng điều MUST sửa; <code>warn</code> tương ứng SHOULD sửa nếu đúng là vấn đề; <code>info</code> là cải thiện MAY làm; <code>hint</code> yêu cầu điều tra thêm. Spectral mặc định dùng <code>warn</code>, nhưng nên khai báo severity rõ cho từng rule để reviewer biết nhóm muốn họ phản ứng thế nào.


Giữ rule đủ nhỏ để báo một kiểu lỗi với severity và hướng sửa thống nhất. Nếu query parameter là khuyến nghị khi chưa có, nhưng schema của nó phải đúng một khi đã khai báo, hãy tách hai check: rule thiếu parameter có thể là <code>info</code>, còn rule sai schema là <code>error</code>. Một rule kiểm tra nhiều field không liên quan sẽ khó giải thích lỗi nào quan trọng và phải sửa ra sao. Spectral cũng không cho mỗi check trong một danh sách <code>then</code> có một <code>message</code> riêng; hãy tách rule khi một câu dùng chung gây khó hiểu. Đây vừa là cách phản hồi chính xác hơn, vừa là dấu hiệu cho thấy rule có thể đang quá rộng.

## 26. Tổ chức ruleset và rollout có kiểm soát

Khi số rule tăng, chia chúng theo nhóm như OpenAPI authoring, error response hoặc security. Ruleset tổng có thể mở rộng các ruleset con. Mỗi rule nên có documentation URL tới guideline hoặc ADR gốc để người nhận finding có thể đọc lý do.

Chia sẻ ruleset từ một nguồn chung giúp API tránh tự sao chép và lệch phiên bản. Dự án có thể tùy chỉnh mức độ áp dụng, thêm rule riêng hoặc bật thử rule mới. Hãy pin một phiên bản đã được review; link tới ruleset thay đổi bất ngờ có thể khiến CI của nhiều dự án đổi theo.

Khi thêm luật mới cho nhiều API cũ, bắt đầu bằng báo cáo hoặc cảnh báo, phân loại finding rồi mới quyết định chặn build ở đâu. Nếu CI lập tức báo hàng trăm lỗi chưa từng được nhóm nhìn thấy, người phát triển dễ tắt lint thay vì cải thiện API. Nâng severity khi đã có cách sửa, owner và lộ trình cụ thể.

### Ghép rule dùng chung với rule riêng của API

Dùng <code>extends</code> để kết hợp ruleset theo từng mảng như OpenAPI authoring, xử lý lỗi và bảo mật. Một ruleset có thể import ruleset khác bằng path tương đối, tuyệt đối hoặc URL; ruleset tổng có thể tắt một rule đã import hoặc đổi severity. Ví dụ trong sách tắt toàn bộ bộ OpenAPI có sẵn, rồi bật rõ rule kiểm tra schema/cú pháp và rule tên path mà nhóm chọn. Cú pháp cần khớp phiên bản Spectral đang pin vì định dạng cấu hình có thể thay đổi.

Repository của từng API có thể đặt <code>.spectral.yaml</code> cạnh tài liệu OpenAPI. File này kế thừa ruleset chung của tổ chức, điều chỉnh rule khi API có lý do và thêm rule chỉ áp dụng cho API ấy. Trong ví dụ sách, rule thử nghiệm được đánh dấu <code>recommended: false</code> nên chưa bật mặc định; API có thể tự bật bằng cách đặt rule đó thành <code>true</code>. Ruleset cục bộ cũng có thể đổi severity của rule được import. Hãy giữ rule chung làm mặc định để ngoại lệ vẫn dễ thấy.

Dùng <code>overrides</code> khi một finding hợp lệ hoặc không thể sửa ở đúng một vị trí. Override giới hạn file và rule, rồi chỉ vị trí bằng JSON Pointer. Ví dụ trong sách, <code>#/paths/~1accounts/get/parameters</code> trỏ tới danh sách parameter của <code>GET /accounts</code>: dấu slash nằm trong path key được mã hóa thành <code>~1</code> (dấu ngã thật được mã hóa thành <code>~0</code>). Override hẹp cho đúng rule và location vẫn giữ nguyên check ở các nơi khác. Đừng tắt rule cho mọi file chỉ vì một operation có ngoại lệ.

Hãy version ruleset chung cùng guideline và giữ bản cũ trong lúc API chuyển đổi. Khi rule chung thay đổi, từng API có thể nâng cấp có chủ ý thay vì CI đổi hành vi chỉ vì URL đang trỏ sang nội dung mới. Ruleset có version là một phần hợp đồng giữa tổ chức và các nhóm làm API.

Đoạn cấu hình sau cho thấy các mối liên hệ: file cục bộ import rule dùng chung, chọn rule built-in nào cần dùng, đặt severity và rule riêng cho API, rồi giới hạn một ngoại lệ ở đúng file/location. Cú pháp cụ thể phụ thuộc phiên bản của sách và công cụ đang dùng:

```yaml
extends:
  - [spectral:oas, off]
  - https://guidelines.intra/guidelines.spectral.yaml
rules:
  oas3-schema: true
  path-keys-no-trailing-slash: error
  pagination: info
  vocabulary-experimental: true
  bank-http-signature:
    description: Dùng quy ước HTTP signature của ngân hàng.
overrides:
  - files:
      - "**/openapi.yaml#/paths/~1accounts/get/parameters"
    rules:
      search-filter-q-defined: "off"
```

### Chọn linter bằng một rule đại diện

Trước khi chốt công cụ, lấy một guideline thật và thử trọn đường đi: công cụ có nhận đúng định dạng tài liệu, nhắm được phần tử cần kiểm tra, trả finding đủ rõ, chạy được trong workflow của nhóm, và cho phép dùng lại rule chung rồi điều chỉnh ngoại lệ hẹp cho từng API không? Thử cả tài liệu hợp lệ, tài liệu vi phạm và trường hợp gần giống nhưng không nên bị bắt. Như vậy ta đánh giá khả năng thực tế thay vì chỉ đếm số tính năng.

Sách minh họa Spectral bằng ruleset YAML và nói JSON, JavaScript, TypeScript cũng có thể dùng trong phiên bản của sách. YAML dễ đọc và có comment; JSON không có comment; ruleset viết bằng ngôn ngữ lập trình linh hoạt hơn nhưng có thể phức tạp, khó bảo trì và kém tương thích giữa công cụ. Tài liệu Spectral hiện hành liệt kê JSON, YAML và JavaScript; khả năng TypeScript phụ thuộc phiên bản và cách tích hợp. Vì vậy, bắt đầu bằng YAML nếu biểu đạt được rule, rồi xác minh định dạng với bản CLI đã pin trước khi thêm code chạy được.

Sách dự đoán linter về sau có thể dùng AI để gợi ý hoặc tự sửa vấn đề và giải thích dựa trên ngữ cảnh rộng hơn. Đó là dự đoán của tác giả, không phải bảo đảm rằng thay đổi được gợi ý đúng với miền nghiệp vụ. Review đề xuất như một thay đổi thiết kế: so nó với guideline, consumer và hành vi mong muốn trước khi chấp nhận.

### Năm bài tập: áp dụng cơ chế của linter

**18.1 — Bắt buộc API version theo Semantic Version.** Chọn <code>info.version</code> rồi áp pattern có neo đầu/cuối theo SemVer 2.0.0. Biểu thức tương thích JavaScript trong đặc tả chấp nhận phần lõi <code>MAJOR.MINOR.PATCH</code>, prerelease tùy chọn và build metadata tùy chọn; đồng thời từ chối số có số 0 thừa ở phần lõi và identifier prerelease thuần số. Message nên nói hình dạng mong đợi. Thử <code>1.0.0</code> và <code>1.2.3-rc.1+build.7</code> là hợp lệ; <code>01.2.3</code>, <code>1.2</code> và <code>1.2.3-01</code> là không hợp lệ. Regex chỉ kiểm tra ba số là convention hẹp của tổ chức, chưa phải toàn bộ SemVer. Ngay cả check cú pháp chuẩn cũng không chứng minh mức tăng major/minor/patch có phù hợp thay đổi API thật hay không.

Pattern đầy đủ dài vì SemVer có quy tắc riêng cho prerelease, build identifier và số 0 đứng đầu. Đây là biểu thức tương thích JavaScript được đặc tả công bố; giữ neo ở cả đầu lẫn cuối để một chuỗi hợp lệ nằm bên trong giá trị sai không được chấp nhận:

```yaml
semver-api-version:
  given: $.info.version
  severity: error
  message: '"{{value}}" phải là Semantic Version hợp lệ.'
  then:
    function: pattern
    functionOptions:
      match: '^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$'
```

**18.2 — Cấm query parameter trên POST search.** Query parameter có thể được khai báo ở Path Item rồi áp dụng cho operation bên dưới, hoặc khai báo riêng trên POST. Hãy kiểm tra cả hai vị trí trên path kết thúc bằng <code>/search</code>; chỉ kiểm tra một nơi sẽ bỏ sót một tài liệu hợp lệ về OpenAPI nhưng trái guideline. Rule tạm thời có thể chọn query parameter ở cả hai cấp rồi dùng <code>undefined</code> để mỗi phần tử tìm thấy hiện thành finding. Thử tài liệu có query parameter cấp path, query parameter cấp operation, header không phải query và path parameter. Hai trường hợp đầu phải bị báo; hai trường hợp sau không.

```yaml
post-search-no-query-parameters:
  given:
    - '$.paths[?(@property.match(/\/search$/))].parameters[?(@.in === "query")]'
    - '$.paths[?(@property.match(/\/search$/))].post.parameters[?(@.in === "query")]'
  severity: error
  message: 'POST search không được khai báo query parameter.'
  then:
    function: undefined
```

**18.3 — Bắt buộc dùng response 503 chung.** Định nghĩa một response tái sử dụng, có JSON body là object với <code>message</code> kiểu string bắt buộc và <code>endTime</code> kiểu string tùy chọn theo date-time format đã thống nhất. Không đưa <code>endTime</code> vào mảng <code>required</code>. Sau đó lint object <code>responses</code> của mọi operation: dùng <code>field: "503"</code> với <code>defined</code>, rồi kiểm tra response thô có reference chính xác tới component dùng chung. Một component giữ chuẩn body; rule bảo đảm mọi operation dùng nó. Hãy kiểm tra schema của component chung để nếu ai sửa nó thì hợp đồng vẫn đúng.

ISO 8601 có nhiều cách biểu diễn hơn một wire format. Trong JSON Schema 2020-12, format <code>date-time</code> có sẵn theo RFC 3339, một tập con được xác định của ISO 8601. Nếu API chọn profile đó, hãy nói rõ trong contract; nếu cần dạng ISO 8601 rộng hơn, cần định nghĩa và kiểm tra lựa chọn ấy riêng. Cũng cần kiểm tra validator có thực sự xác thực <code>format</code> hay chỉ ghi nhận nó như annotation: chỉ khai báo <code>format: date-time</code> chưa đảm bảo giá trị sai sẽ bị từ chối.

Response dùng lại nằm trong tài liệu OpenAPI:

```yaml
components:
  responses:
    ServiceUnavailable:
      description: Dịch vụ tạm thời không khả dụng.
      content:
        application/json:
          schema:
            type: object
            required: [message]
            properties:
              message:
                type: string
              endTime:
                type: string
                format: date-time
```

Ruleset buộc mỗi operation dùng reference ấy:

```yaml
standard-503-response:
  resolved: false
  given: $.paths.*.*.responses
  severity: error
  message: 'Mọi operation phải dùng response 503 chung.'
  then:
    - field: "503"
      function: defined
    - field: "503"
      function: schema
      functionOptions:
        schema:
          type: object
          required: ["$ref"]
          properties:
            "$ref":
              const: '#/components/responses/ServiceUnavailable'
```

**18.4 — Mọi schema response 201 phải có id kiểu string hoặc integer.** Target schema <code>application/json</code> của từng response <code>201</code>, rồi dùng function <code>schema</code> với một schema bộ phận mô tả schema ấy. Điều kiện cần yêu cầu mảng <code>required</code> trong tài liệu schema chứa <code>id</code>, và <code>properties.id.type</code> là <code>string</code> hoặc <code>integer</code>. Đừng dùng <code>const</code> để so toàn schema; các property khác vẫn được phép. Check này kiểm tra schema trong contract chứ không kiểm tra một response mẫu.

```yaml
created-response-id:
  given: '$.paths.*.*.responses["201"].content["application/json"].schema'
  severity: error
  message: 'Schema response 201 phải bắt buộc id kiểu string hoặc integer.'
  then:
    function: schema
    functionOptions:
      schema:
        type: object
        required: [required, properties]
        properties:
          required:
            type: array
            contains:
              const: id
          properties:
            type: object
            required: [id]
            properties:
              id:
                type: object
                required: [type]
                properties:
                  type:
                    enum: [string, integer]
```

**18.5 — Xem JSONPath thực sự chọn phần nào.** Selector của bài tập lấy operation dưới path key kết thúc bằng slash, rồi chọn response có status bắt đầu bằng <code>4</code> hoặc <code>5</code>. Đặt selector vào rule tạm với function <code>undefined</code>; findings sẽ cho thấy các giá trị được chọn. Thử tài liệu OpenAPI hợp lệ có path kết thúc và không kết thúc bằng slash, cùng response ở nhóm 2xx, 4xx và 5xx. Khi đã xác nhận tập target, thay function gỡ lỗi bằng check cần dùng. Selector chạy không lỗi vẫn có thể nhắm sai phần tài liệu.

```yaml
inspect-trailing-slash-error-responses:
  given: '$.paths[?(@property.match(/\/$/))].*.responses[?(@property.match(/^(4|5)/))]'
  then:
    function: undefined
```

## 27. Review của con người bổ sung điều linter không biết

Người review phải nối tài liệu với use case, miền nghiệp vụ, client, dữ liệu, quyền truy cập, vận hành và tương thích. Họ có thể hỏi: operation này có giúp user hoàn tất việc cần làm không? Response có làm lộ thông tin không? Một rule áp cho toàn tổ chức có gây breaking change cho client cũ không?

Feedback nên mô tả quan sát, tác động và câu hỏi hoặc đề nghị tiếp theo. “Tên này sai” không giúp bằng “client hiện đã dùng đường dẫn này; đổi path sẽ phá integration nào và có thể thêm quy ước mới mà không đổi endpoint cũ không?”. Nếu người thiết kế có lý do hợp lệ để đi lệch guideline, reviewer cùng xem bằng chứng rồi ghi exception; không biến review thành tranh luận về sở thích cá nhân.

### Rà soát mối đe dọa từ lúc thiết kế từng operation

Review bảo mật bắt đầu từ câu hỏi ai được dùng API, họ cần dữ liệu và thao tác nào, và một người dùng có thể tác động đến dữ liệu của người khác hay không. Hãy xác định consumer, end user, dữ liệu nhạy cảm, thao tác quan trọng và ranh giới tin cậy; sau đó lần theo tình huống lạm dụng cụ thể thay vì chỉ đọc tên scope trong OpenAPI.

Chương 12 của *The Design of Web APIs* gom các lỗi có thể bắt đầu từ thiết kế thành sáu nhóm. Đây là bản đồ để lần theo rủi ro; một operation có thể nằm ở nhiều hàng cùng lúc.

| Dấu hiệu trong thiết kế | Ví dụ về điều có thể xảy ra | Bài đi sâu vào cơ chế |
| --- | --- | --- |
| API phơi bày quá nhiều dữ liệu hoặc thao tác | Giá bán sỉ nằm trong response sản phẩm dù giao diện không hiển thị; thông báo lỗi để lộ thông tin hạ tầng | [Validation, dữ liệu nhạy cảm và ranh giới API](/vi/notes/go/api-validation-security-and-resource-budgets/) |
| Business logic bị đẩy sang consumer | Client phải tự gọi “ngừng địa chỉ cũ” rồi “thêm địa chỉ mới”; lỗi giữa hai bước có thể để tài khoản không có địa chỉ hoạt động hoặc có hai địa chỉ | [Capability và ranh giới use case](/vi/notes/go/api-capabilities-use-cases-and-resources/) |
| Dữ liệu hỏng do cập nhật đồng thời hoặc request bị phát lại | Lần ghi sau ghi đè một thay đổi khác; client thử lại đơn hàng sau timeout và tạo bản ghi trùng | [Idempotency và cập nhật đồng thời](/vi/notes/go/api-idempotency-and-concurrent-updates/) |
| Protocol hoặc kiến trúc tạo đường rò rỉ | Số thẻ nằm trong query nên xuất hiện trong log; lỗi trả thông tin nội bộ | [Validation và ngân sách tài nguyên](/vi/notes/go/api-validation-security-and-resource-budgets/) |
| Scope cấp cho consumer quá rộng | Ứng dụng mua hàng chỉ cần đọc sản phẩm nhưng token cũng cho phép cập nhật danh mục | [Authentication, authorization và tenant](/vi/notes/go/api-authentication-authorization-and-tenants/) |
| Implementation thiếu kiểm tra tại đúng nơi | Caller có token và biết `orderId` nhưng không phải chủ đơn; endpoint vẫn trả dữ liệu | [Authentication, authorization và tenant](/vi/notes/go/api-authentication-authorization-and-tenants/) |

Hình 12.2 đặt bảo mật dọc theo cả quy trình thiết kế: xác định capability, biểu diễn operation bằng REST/HTTP, mô hình hóa dữ liệu, mô tả hợp đồng bằng OpenAPI rồi bổ sung tài liệu cho người triển khai. Câu hỏi thay đổi theo lớp: ai cần operation, URI hay response có mang dữ liệu nhạy cảm không, field nào cần bảo vệ, và implementation phải kiểm tra điều gì. Bảo mật tiếp tục ở lúc build, test và vận hành; đổi operation, representation hoặc model thì phải rà lại các giả định liên quan. OpenAPI ghi rõ điều implementation cần làm, nhưng bản thân tài liệu không thực thi quyền.

Người thiết kế không nên tự quyết định một trường đã “nhạy cảm” hay chưa. Hãy hỏi CISO, Data Protection Officer (DPO), bộ phận pháp lý hoặc chuyên gia phù hợp; có thể cùng họ rà hợp đồng OpenAPI đầy đủ trước khi chốt representation và operation. Mức độ nhạy cảm còn phụ thuộc mục đích, người được xem và bối cảnh sử dụng.

Một bearer token hợp lệ có thể chứng minh caller có danh tính hoặc quyền gọi API, nhưng implementation vẫn phải kiểm tra operation được phép và tài nguyên có thuộc đúng user hay tenant không. Chẳng hạn, quyền `orders:read` không tự cho phép đọc mọi `/orders/{id}`: handler cần kiểm tra đơn hàng thuộc người dùng trong principal. Tương tự, đưa số thẻ vào query string có thể làm lộ dữ liệu trong log của proxy và telemetry dù kết nối dùng HTTPS. Với từng operation, review data exposure, quyền, side effect, replay/concurrency, cách truyền dữ liệu nhạy cảm và thông tin trả về khi lỗi.

Danh sách kiểm tra ở đầu chương bảo mật của *Designing Web APIs* nhắc đến kiểm tra input và media type, TLS, audit log, CSRF và XSS. Hãy xem chúng là các câu hỏi khác nhau trong threat review, không phải một công tắc “đã bảo mật”: W078 giải thích giới hạn và kiểm tra dữ liệu tại ranh giới nhận request; W088 đi sâu session browser, CSRF và XSS; W077 theo identity tới quyền trên operation và object. Với thao tác nhạy cảm, quyết định xem cần audit trail nào để điều tra về sau; việc ghi lại một hành động không thay việc ngăn request trái phép.

Ghi yêu cầu bảo mật và lỗi dự kiến đủ rõ trong contract để người triển khai biết phải kiểm tra điều gì; kiểm thử cả trường hợp đúng quyền lẫn truy cập chéo user/tenant. Người thiết kế không thể tự giải quyết mọi vấn đề hạ tầng, lưu token hay DDoS, nên cần chuyên gia bảo mật cho những câu hỏi vượt phạm vi và phải xem lại thiết kế khi operation hoặc dữ liệu thay đổi. Checklist và linter giúp không bỏ quên câu hỏi, nhưng không chứng minh runtime đã bảo vệ đúng tài nguyên hoặc implementation an toàn.

Hãy chốt cơ chế bảo mật trước khi client phụ thuộc vào nó: thay đổi cách xác thực sau khi phát hành thường kéo theo migration và nguy cơ gián đoạn. Ưu tiên tiêu chuẩn mở đã được dùng và rà soát rộng; nếu phải thiết kế cơ chế mới, đưa chuyên gia phù hợp vào để thiết kế, kiểm tra và phản biện trước khi phát hành. Đây là cách giảm rủi ro, không phải bảo đảm tuyệt đối rằng tiêu chuẩn hay implementation không có lỗ hổng.

Tài liệu và quy ước cũng cần được kiểm chứng với người dùng API. Hãy thu feedback từ developer, giải thích thay đổi, công bố chính sách và rate limit, giữ tài liệu cùng ví dụ dễ tìm. Một API tốt gồm cả hợp đồng lẫn cách người dùng học và nhận hỗ trợ.

Phụ lục A của *Designing Web APIs* biến phần thiết kế thành bộ worksheet có thể dùng cho ví dụ MyFiles giả tưởng ở Chương 5 hoặc làm mẫu lặp lại cho API khác. Hãy đi theo thứ tự: hiểu vấn đề và kết quả mong muốn trước, rồi mới chốt kiến trúc và đặc tả. Các biểu mẫu giúp ghi lại lý do để stakeholder cùng xem; chúng không thay thế phân tích nghiệp vụ hay tự tạo ra một contract chạy được.

| Bước | Các trường của worksheet | Câu hỏi cần trả lời |
| --- | --- | --- |
| Mục tiêu và người dùng | Vấn đề; tác động; tối đa năm user story theo mẫu “Là [loại người dùng], tôi muốn [hành động] để [kết quả]. | Ai đang gặp vấn đề? Thành công sẽ thay đổi điều gì cho khách hàng và doanh nghiệp? |
| Chọn công nghệ | Pattern, paradigm hoặc protocol được cân nhắc; ưu điểm; nhược điểm; lựa chọn cuối | Vì sao chọn kiến trúc này cho các user story? Những phương án nào đã bị loại và với cái giá gì? |
| Ghi đặc tả | Tên, tác giả, vấn đề, giải pháp, mô tả cấp cao về triển khai, authentication, phương án khác đã cân nhắc | Người review có thể lần từ mục tiêu tới giải pháp và thấy các quyết định còn mở không? |
| Mô tả contract | REST/RPC: URI, input, output. Event-driven: event, payload và metadata cần thiết như OAuth scope. Errors: HTTP status, error code, thông báo chi tiết, mô tả. | Consumer gửi gì, nhận gì, biết trạng thái/lỗi ra sao? Chỉ điền bảng phù hợp paradigm; đừng mô tả một event như request-response nếu semantics khác nhau. |
| Kiểm chứng và triển khai | Kế hoạch feedback/beta; checklist từ vấn đề cụ thể, đặc tả nội bộ và review nội bộ, tới build, docs, beta partner, thay đổi, thông báo và release | Ai cần review trước khi build? Ai sẽ dùng thử? Làm sao đưa feedback thành thay đổi có người sở hữu và được thông báo? |

Checklist triển khai của sách tách các việc như authentication, authorization, error handling, rate-limiting, pagination, monitoring/logging bên trong bước build API. Sau đó nhóm mới viết tài liệu, beta với partner, thu feedback và sửa, lập kế hoạch thông báo rồi phát hành thay đổi. Đây là thứ tự tham khảo; dự án cần vòng kiểm tra riêng cho dữ liệu, bảo mật, tương thích và vận hành.

REST/RPC contract nên được mô tả theo [HTTP semantics và representation](/vi/notes/go/api-http-operations-and-representations/), [lỗi API](/vi/notes/go/api-errors-and-problem-details/), và [paradigm REST/RPC/GraphQL/event](/vi/notes/go/api-rest-rpc-graphql-webhooks-and-websockets/). Quyết định quyền cần nối sang [authentication và authorization](/vi/notes/go/api-authentication-authorization-and-tenants/); phản hồi của partner và thông báo thay đổi thuộc [feedback và hệ sinh thái](/vi/notes/go/api-ecosystems-feedback-and-adoption/). Worksheet là điểm bắt đầu để không quên câu hỏi; nó không thay thế phân tích nghiệp vụ hoặc review an toàn.

### Checklist cuối sách: 13 phẩm chất cần xem cùng nhau

Phần kết luận của *Designing Web APIs* nối các chương thành một checklist chất lượng. Mỗi dòng gợi một câu hỏi cần kiểm chứng; không phải tất cả đều chuyển thành rule lint, và không một mục riêng lẻ nào chứng minh API tốt:

| Phẩm chất trong sách | Câu hỏi khi review | Ghi chú đọc tiếp |
| --- | --- | --- |
| Giải quyết nhu cầu developer thật (ch. 1, 8) | Ai đang gặp vấn đề gì, và API giúp họ làm việc đó tốt hơn lựa chọn hiện tại ra sao? | [Use case và capability](/vi/notes/go/api-capabilities-use-cases-and-resources/), [hệ sinh thái và adoption](/vi/notes/go/api-ecosystems-feedback-and-adoption/) |
| Nhất quán (ch. 7) | Tên, cách biểu diễn và hành vi có theo quy ước mà client đã học không? | [Quản trị guideline và review](/vi/notes/go/api-guidelines-linting-and-design-reviews/), [thay đổi API](/vi/notes/go/api-evolution-versioning-and-deprecation/) |
| Ổn định (ch. 6) | Khi lưu lượng và cách dùng thay đổi, hành vi, giới hạn và đường xử lý tiếp theo có đủ dự đoán được cho client không? | [Phân trang và giới hạn](/vi/notes/go/api-pagination-filtering-sorting-and-limits/), [rate limit và backpressure](/vi/notes/system-design/rate-limits-admission-and-backpressure/) |
| Tài liệu đầy đủ (ch. 9) | Người mới có thể tìm điểm bắt đầu, hiểu từng operation và tự xử lý lỗi thường gặp không? | [Tài liệu, SDK và trải nghiệm developer](/vi/notes/go/api-documentation-sdk-and-developer-experience/) |
| Tránh breaking change không cần thiết (ch. 7) | Thay đổi ảnh hưởng consumer nào, tương thích đến đâu và cần migration ra sao? | [Compatibility, migration và version](/vi/notes/go/api-evolution-versioning-and-deprecation/) |
| Rate limit hợp lý (ch. 6) | Hạn mức có phù hợp use case, có phản hồi giúp client điều chỉnh và tránh retry gây tải thêm không? | [Giới hạn API](/vi/notes/go/api-pagination-filtering-sorting-and-limits/), [rate limit và backpressure](/vi/notes/system-design/rate-limits-admission-and-backpressure/) |
| Theo tiêu chuẩn phù hợp (ch. 2) | Giao thức và representation có dùng đúng semantics đã thống nhất thay vì tự đặt cách hiểu riêng không? | [HTTP và representation](/vi/notes/go/api-http-operations-and-representations/), [REST, RPC và GraphQL](/vi/notes/go/api-rest-rpc-graphql-webhooks-and-websockets/) |
| Đáng tin cậy và an toàn (ch. 3) | API có kiểm tra dữ liệu, quyền và giới hạn tài nguyên; đồng thời nói rõ điều gì xảy ra khi lỗi không? | [Validation và resource budget](/vi/notes/go/api-validation-security-and-resource-budgets/), [authentication và authorization](/vi/notes/go/api-authentication-authorization-and-tenants/) |
| Có community và support tốt (ch. 10) | Khi mắc, developer biết hỏi ở đâu và câu trả lời có được duy trì không? | [Hệ sinh thái và adoption](/vi/notes/go/api-ecosystems-feedback-and-adoption/) |
| Có sample code (ch. 9) | Sample có hoàn chỉnh, an toàn, chạy được theo phiên bản API đang dùng và bám use case thật không? | [Tài liệu, SDK và trải nghiệm developer](/vi/notes/go/api-documentation-sdk-and-developer-experience/) |
| Dễ hiểu và dễ dùng (ch. 4) | Từ tên, input/output tới lỗi, client có đoán được bước tiếp theo mà không cần đoán semantics không? | [Use case và capability](/vi/notes/go/api-capabilities-use-cases-and-resources/), [tài liệu và onboarding](/vi/notes/go/api-documentation-sdk-and-developer-experience/) |
| Có SDK phù hợp nhiều ngôn ngữ (ch. 6) | SDK có làm API dễ dùng hơn cho các nhóm mục tiêu, và có người giữ nó đồng bộ với contract không? | [Thiết kế và bảo trì SDK](/vi/notes/go/api-documentation-sdk-and-developer-experience/) |
| Dễ kiểm thử (ch. 9) | Developer có thể thử happy path, lỗi và dữ liệu biên trong môi trường phù hợp mà không gây tác động ngoài ý muốn không? | [Getting Started và công cụ test API](/vi/notes/go/api-documentation-sdk-and-developer-experience/) |

Đây là bản tổng kết của sách, không phải một tiêu chuẩn tự động đạt được bằng cách tick đủ ô. Lấy nó làm khung đặt câu hỏi, rồi đi sâu vào note chuyên biệt ở cột cuối để đánh giá cơ chế, giới hạn và trade-off trong API cụ thể.

## 28. Đi từng bước khi cải thiện các API đã tồn tại

Nếu API cũ chưa theo guideline mới, bắt đầu bằng một vấn đề đo được, chẳng hạn client thường gửi query không hợp lệ hoặc response khiến họ gọi thêm nhiều lần. Chọn thay đổi nhỏ nhất có thể cải thiện vấn đề, đánh giá ảnh hưởng tới consumer, rồi theo dõi kết quả.

Client và server là hai đầu của cùng một interaction. Chỉ thiết kế một phía có thể tạo quy tắc mà phía kia không thể dùng. Khi chuyển đổi hệ thống cũ, proxy mỏng đôi khi giúp thêm một interface mới mà chưa viết lại service; nhưng proxy có chi phí, có thể che lỗi và tạo thêm một tầng phải duy trì. Không dùng nó nếu việc thay đổi nhỏ trực tiếp đơn giản hơn.

Các recipe trong sách không phải checklist bắt buộc cho mọi API. Có recipe là lời khuyên, có recipe cần phối hợp producer/consumer, và có recipe cần runtime behavior ở cả hai phía. Áp dụng chúng theo tình huống và bắt đầu với cải tiến nhỏ có thể đo được.

### Chọn recipe theo lợi ích và mức phối hợp cần thiết

Thứ tự chương giúp người đọc tìm chủ đề; nó không phải kế hoạch triển khai bắt buộc. Có recipe chủ yếu đưa ra lời khuyên, có recipe là hướng dẫn cài đặt chi tiết, có recipe cần producer và consumer thống nhất cách làm, còn có recipe có thể áp dụng riêng lẻ. Hãy bắt đầu từ vấn đề thật, rồi cân nhắc giá trị dự kiến so với thời gian, nguồn lực và số bên cần phối hợp.

| Bối cảnh | Cách chọn điểm bắt đầu | Điều cần giữ rõ |
| --- | --- | --- |
| Tạo service hoặc API mới | Bắt đầu bằng thiết kế interface và vài quy ước cơ bản mà nhóm có thể thực thi nhất quán. | Những khả năng như lặp lại an toàn, hoàn tác, mở rộng hoặc thay đổi khi chạy thường cần cả hai phía hiểu cùng semantics; đừng áp chúng chỉ vì nghe có vẻ hữu ích. |
| Tổ chức đã có data model lâu đời | Dùng API để truyền thuộc tính và kết quả cần thiết giữa service; chọn riêng recipe cho query, response, che giấu storage hoặc cache. | Mô hình dữ liệu sẵn có là lợi thế, nhưng để nhiều service đọc/ghi trực tiếp cùng bảng có thể làm chúng phụ thuộc vào cấu trúc storage. Đây là quyết định kiến trúc theo bối cảnh, không phải lệnh cấm mọi chia sẻ dữ liệu. Xem thêm [mô hình dữ liệu và thiết kế dữ liệu](/vi/notes/database/data-models-relational-document-key-value-and-graph/). |
| Workflow đi qua nhiều service | Chọn một luồng phổ biến trước, rồi thêm những recipe giải quyết vấn đề quan sát được trong luồng đó. | Phần workflow trong sách vừa có nhóm recipe xây nền tảng, vừa có pattern cho các tương tác thường gặp. Bắt đầu đơn giản; bỏ qua hoặc sửa recipe không khớp. W085 trình bày sâu về [workflow, progress và hypermedia](/vi/notes/go/api-hypermedia-workflows-and-progress/). |
| Hiện đại hóa service cũ | Chia thay đổi thành các bước độc lập, mỗi bước nhắm một vấn đề có thể đo kết quả. | Proxy có thể giúp chuyển tiếp khi chưa thay service được, nhưng thêm lỗi và chi phí duy trì; chỉ dùng khi semantics của thao tác được hiểu và an toàn. |

Các tên recipe cũng tạo ngôn ngữ chung để nhóm nhận ra cùng một pattern trên nhiều API. Nhưng gọi một endpoint là “reversible” không làm nó thực sự hoàn tác được; contract và implementation phải thể hiện hành vi đó. Với các bước tổ chức cần thống nhất, hãy đưa đúng consumer và owner của service vào cuộc thảo luận.

## 29. Theo dõi một quyết định từ guideline tới CI

Quay lại hai API mở đầu. API thứ nhất đã công khai <code>GET /account</code> và có client phụ thuộc vào nó. API thứ hai đang được thiết kế mới. Nhóm xem guideline hiện tại, tìm API khác, hỏi client, so sánh tác động rồi ghi ADR: API mới dùng collection plural; API cũ giữ nguyên vì đổi path sẽ phá consumer. Đây là một quyết định có phạm vi khác nhau cho hai API, không phải hai câu trả lời mâu thuẫn.

Guideline chuyển ADR thành recipe cho API mới. Linter có rule tìm collection path và tạo finding nếu convention bị vi phạm. Trong CI của API mới, nhóm bật lỗi để ngăn tài liệu mới lệch guide. Ở API cũ, nhóm giữ trạng thái baseline hoặc exception hẹp có lý do. Một người review vẫn hỏi xem endpoint có diễn đạt đúng use case hay không.

Thay một điều kiện: endpoint mới là <code>GET /accounts/{accountId}/statements</code>, OpenAPI có khai báo authentication và rule lint đều qua. Kết quả đó chưa chứng minh người dùng chỉ đọc được sao kê thuộc tài khoản của họ. Handler hoặc use case vẫn phải kiểm tra quyền dựa trên danh tính và tài khoản thực tế; kiểm tra đó phải được bao phủ bởi cách xác minh runtime phù hợp. Lint không thể suy ra tính đúng đắn của quyền chỉ từ tên path hoặc scheme.

## 30. Biến câu hỏi thiết kế thành quyết định có thể dùng lại

Part 4 đặt chất lượng API trong một quy trình liên tục: thiết kế phải làm đúng việc, dễ dùng và tương tác được với hệ thống khác; đồng thời phù hợp các ràng buộc như bảo mật, hiệu quả, tương thích ngược và khả năng mở rộng. Figure 16.1 nối nhu cầu ban đầu với việc xác định capability, thiết kế và mô tả interface, làm giàu các artifact rồi gom chúng thành API design reference kit. Những artifact đó hỗ trợ các giai đoạn phát triển, kiểm thử, triển khai và cung cấp API; phản hồi từ người dùng lại giúp nhóm cải thiện thiết kế. Phần này lần lượt đi qua guideline, cách tối ưu tài liệu OpenAPI, tự động hóa việc kiểm tra quy tắc và reference kit. Nó cũng nhắc người thiết kế làm rõ thông tin mà implementer cần: ví dụ, bảng BALX hay BALY mới là nguồn chuẩn của số dư tài khoản? [Ghi chú về reference kit](/vi/notes/go/api-documentation-sdk-and-developer-experience/) giải thích các artifact này và cách chúng phục vụ người tích hợp. Đây là mô hình để nối công việc thiết kế với các bước tiếp theo, không phải cam kết rằng có đủ tài liệu thì API tự nhiên sẽ tốt.

Pagination là ví dụ cho một lựa chọn lặp lại: khi nhóm đã chọn kiểu phân trang và hiểu vì sao nó hợp với hệ thống, guideline giúp áp dụng nhất quán giữa các API. Nhờ vậy, mỗi operation mới không phải mở lại cùng một cuộc tranh luận; chỉ xem lại khi use case hoặc bằng chứng thay đổi.

Khi một câu hỏi xuất hiện, có thể đi theo vòng sau:

1. **Kiểm tra đã đến lúc chốt chưa.** Nếu data model còn thiếu thông tin, ghi lại các lựa chọn và giả định rồi quay lại khi nhu cầu, trải nghiệm consumer và khả năng mở rộng đã rõ hơn. Hoãn quyết định phụ không có nghĩa là quên nó; những quyết định ảnh hưởng bảo mật hoặc hợp đồng đã công bố không nên bị để ngỏ tùy tiện.
2. **Xác định phạm vi.** Một lựa chọn có thể chỉ áp dụng cho operation này, toàn bộ API hoặc nhiều API của tổ chức. Càng nhiều consumer và nhóm bị ảnh hưởng, càng cần bằng chứng và phối hợp.
3. **Tìm điều nhóm đã biết.** Guideline và ADR hiện hành có thể giải quyết câu hỏi ngay; API đang chạy giúp ta hiểu lịch sử nhưng không tự chứng minh lựa chọn đó còn đúng.
4. **Nghiên cứu thêm khi cần.** Kiểm tra tiêu chuẩn, framework, API khác và nguồn chuyên môn; xác minh phiên bản và so sánh cách làm với nhu cầu, bảo mật, hiệu quả, interoperability và stack của mình. AI hoặc một sản phẩm nổi tiếng chỉ gợi ý nơi tìm; hãy đọc nguồn gốc và lý do đằng sau giải pháp.
5. **Ghi lại quyết định đáng kể.** Nêu câu hỏi, bối cảnh, lựa chọn, quyết định, hệ quả tốt/xấu và nguồn. Giải thích thành lời cho đồng đội hoặc cho chính mình; phần nào khó giải thích thường cho thấy giả định hay chi phí còn chưa rõ.
6. **Biến lựa chọn lặp lại thành hướng dẫn.** ADR giữ lý do; guideline và recipe giúp áp dụng vào công việc hằng ngày. Linter kiểm tra phần có thể diễn đạt thành rule, còn người review đánh giá độ phù hợp với use case và bối cảnh.

Vòng này tránh hai cực: tranh luận mọi chi tiết khi chưa đủ dữ liệu, hoặc sao chép một lựa chọn phổ biến mà không biết nó giải quyết vấn đề nào. Khi thiết kế và bằng chứng được giữ trong reference kit, người triển khai có thể hiểu hợp đồng và lý do; nhưng việc triển khai vẫn cần kiểm tra riêng hành vi thật.

## 31. Tự kiểm tra

Nhóm muốn thêm rule bắt buộc mọi resource ID phải là UUID để thống nhất. Một API cũ đang dùng mã tài khoản do hệ thống bên ngoài cấp; một API mới dùng ID nội bộ. Ta có nên đặt rule ở mức error cho mọi API ngay không?

**Lời giải:** Chưa nên. Trước hết xác định vấn đề mà UUID sẽ giải quyết, phạm vi thật sự cần quy tắc, tính tương thích với ID hiện có và yêu cầu của hệ thống tích hợp. So sánh lựa chọn bằng nguồn tin cậy, ghi ADR cùng mặt lợi và chi phí, rồi quyết định liệu có nên dùng quy ước chung hay áp dụng theo resource. Nếu guideline thông qua một luật bắt buộc, linter có thể tìm những trường hợp biểu diễn được; nhưng migration cho API cũ vẫn cần lộ trình. Việc rule lint dễ viết không phải bằng chứng rằng luật đó đúng.

## 32. Luyện áp dụng guideline vào năm quyết định

Các câu trả lời dưới đây là lập luận để áp dụng quy trình trong chương, không phải đáp án chính thức của nhà xuất bản. Mỗi tình huống cần được kiểm tra lại với consumer, miền nghiệp vụ, guideline và constraint của hệ thống thực tế.

| Tình huống | Cách lập luận |
| --- | --- |
| API đầu tiên của công ty nên dùng <code>GET /contracts</code> hay <code>GET /contract</code>? | API của tổ chức khác có thể gợi ý, nhưng không tự quyết định convention cho mình. Trước hết xác định đây là collection hay một contract, xem quy ước nội bộ và cách client tìm một/nhiều contract. Chọn quy ước dễ hiểu ở phạm vi đã thống nhất, rồi ghi lý do nếu nó ảnh hưởng nhiều API. |
| Có nên viết recipe upload và download file ngay khi bắt đầu guideline? | Chỉ khi có use case thật hoặc pattern đã được xác minh. File transfer còn phụ thuộc kích thước, storage, timeout, kiểm tra nội dung, quyền, retry và hạ tầng. Có thể viết recipe hẹp cho một luồng đang cần và dẫn tới note chuyên biệt; đừng biến một ví dụ sớm thành luật chung. |
| API quản lý đội xe có nên bắt mọi phương tiện dùng resource <code>/vehicles</code>? | Nếu consumer làm việc với một tập phương tiện có identity và operation dùng chung, quy ước này có thể hữu ích. Nhưng hãy kiểm tra các luồng như phân công, bảo trì và giao nhận: chúng có thể cần resource hoặc operation riêng. Đừng biến tên resource thành luật miền nghiệp vụ khi chưa xem capability và ranh giới dữ liệu. |
| Có vấn đề gì với guideline có 789 rule nối tiếp nhau từ base URL tới header <code>Location</code>? | Danh sách dài không cho biết nên bắt đầu từ tác vụ nào, rule nào phối hợp, lý do ở đâu và xử lý ngoại lệ thế nào. Gom nguyên tắc vào recipe, dẫn quyết định quan trọng tới ADR và tự động hóa điều kiện kiểm tra được. Sửa rule thiếu giá trị hoặc phạm vi rõ ràng thay vì chỉ tích lũy thêm. |
| Có nên bắt mọi resource ID là UUID? | Không có một kiểu ID phù hợp mọi resource. So sánh nhu cầu định danh, tiêu chuẩn miền, hệ thống nguồn, client đã tích hợp và chi phí migration theo từng resource. Chỉ chuẩn hóa UUID nơi có lý do; đừng chọn rule chỉ vì linter dễ viết hoặc ID trông đồng dạng. |

Đây là lời giải có lập luận của note, không thay cho lời giải của nhà xuất bản trong phần phụ lục. Năm tình huống cho thấy guideline phải xuất phát từ bằng chứng, phạm vi và chi phí; recipe là điểm bắt đầu, còn quyết định cuối phải khớp với API và consumer thực tế.

## 33. Đối chiếu bài tập 16.1–16.5 với Appendix 18

Năm lời giải ở Appendix 18 đều bắt đầu bằng bối cảnh và nhu cầu thật, rồi mới quyết định có nên thành quy tắc chung:

- **16.1 — Đặt tên resource:** hỏi nhóm kiến trúc hoặc người phụ trách guideline đang dùng singular hay plural, rồi so với API portfolio hiện có. Một API mới chưa đủ căn cứ để tạo quy ước tổ chức.
- **16.2 — Upload/download file:** chưa cần viết recipe nếu chưa có use case thực tế; hãy chờ đến khi biết kích thước, vòng đời, quyền, retry và khả năng của client.
- **16.3 — Resource name số nhiều:** nếu convention ảnh hưởng nhiều API, cần được các bên liên quan thống nhất; nếu chỉ là quyết định cục bộ thì đừng biến nó thành luật toàn công ty.
- **16.4 — Hàng trăm rule:** rule thiếu giải thích và recipe khiến người thiết kế dễ áp dụng sai hoặc gặp quy tắc mâu thuẫn. Sắp xếp hướng dẫn theo tác vụ, kèm ví dụ đã kiểm chứng và lý do.
- **16.5 — UUID cho mọi ID:** uniqueness toàn cầu là một lợi ích, không phải tiêu chí duy nhất. UUID có thể làm giảm khả năng tương tác nếu hệ thống bên ngoài đã có ID phù hợp. So sánh chi phí/lợi ích theo từng loại resource và ghi quyết định trong ADR thay vì áp đặt một kiểu cho tất cả.

Các câu trả lời này không biến ví dụ của sách thành policy mặc định. Guideline tốt ghi rõ phạm vi, lý do, recipe áp dụng và cách xử lý API cũ hoặc ngoại lệ.

## Tài liệu tham khảo và phạm vi

- Arnaud Lauret, *The Design of Web APIs, Second Edition*, lời nói đầu của Kin Lane (PDF pp. 27–28), chương 16 (physical PDF pp. 433–448) và 18; phần lời giải bài tập chương 16 và 18. Lời nói đầu đặt vấn đề nhất quán và quản trị ở quy mô nhiều nhóm; quy trình quyết định và guideline trong chương 16 mới là phần giải thích cách làm. Các ví dụ Spectral trong sách minh họa cơ chế; kiểm tra cú pháp với phiên bản Spectral đang dùng trước khi đưa vào CI.
- Arnaud Lauret, *The Design of Web APIs, Second Edition*, chương 12 “Designing a secure API” (physical PDF pp. 307–339; printed pp. 269–301): xem xét bảo mật xuyên suốt thiết kế, giảm bề mặt API, quyền theo consumer/user, toàn vẹn dữ liệu, rò rỉ qua protocol và cách mô tả yêu cầu cho người triển khai. Phần này bổ sung câu hỏi cho review; checklist không thay thế chuyên gia hoặc kiểm tra implementation.
- Arnaud Lauret, *The Design of Web APIs, Second Edition*, chương 14 §§14.1.1–14.1.4, physical PDF pp.370–372 (printed pp.332–334): các nhóm contextual constraint, câu hỏi tìm giới hạn, cách thách thức giả định và ghi lại trade-off cần thiết, gồm ownership giữa team và pattern lặp lại. Tình huống ngân hàng là ví dụ của nguồn, không phải quy tắc phổ quát.
- Brenda Jin, Saurabh Sahni và Amir Shevat, *Designing Web APIs* (ấn bản đầu, 2018), chương 3, PDF tr.41 và tr.60: danh sách kiểm tra bảo mật gồm input/media type, TLS, audit log, CSRF và XSS; phần kết luận nhắc rằng cơ chế khó đổi sau khi client phụ thuộc, nên ưu tiên tiêu chuẩn được rà soát rộng và nhờ chuyên gia khi thiết kế cơ chế mới. Các cơ chế chi tiết được route tới W077/W078/W088/W089.
- Mục “About the code” (PDF pp. 35–36) ghi ví dụ của sách dùng Node.js và Spectral 6. Đây là phiên bản theo ấn bản, không phải khuyến nghị tự động cho dự án hiện tại; hãy pin công cụ và kiểm tra cú pháp với tài liệu đúng phiên bản.
- Brenda Jin, Saurabh Sahni và Amir Shevat, *Designing Web APIs*, chương 11 và worksheet ở Phụ lục A. Kết luận tổng hợp 13 phẩm chất API tốt, kêu gọi kiểm chứng với developer thật, giữ feedback liên tục, công khai thay đổi/chính sách/rate limit và chăm sóc hệ sinh thái sau product-market fit.
- *RESTful Web API Patterns and Practices Cookbook*, chương 8. Các recipe cần được chọn theo context; cải thiện hệ thống hiện có theo bước nhỏ, đo được.
- [RFC 2119: requirement levels](https://www.rfc-editor.org/rfc/rfc2119.html) và [RFC 8174: uppercase interpretation](https://www.rfc-editor.org/rfc/rfc8174.html), [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html), [OpenAPI 3.2.1](https://spec.openapis.org/oas/v3.2.1.html), [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html), [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments), [JSON Schema Validation 2020-12](https://json-schema.org/draft/2020-12/json-schema-validation), [OWASP API Security Top 10 2023](https://owasp.org/projects/api-security-project). Trang chính thức của dự án vẫn liệt kê bản 2023 là phiên bản mới nhất khi kiểm tra ngày 15/11/2026; đây là bộ tài liệu nhận thức rủi ro, không thay thế threat model hoặc review implementation.
- Spectral thay đổi theo phiên bản. Tài liệu tham khảo về [rules](https://github.com/stoplightio/spectral/blob/develop/docs/guides/4a-rules.md), [custom rulesets](https://github.com/stoplightio/spectral/blob/develop/docs/guides/4-custom-rulesets.md), [custom functions](https://github.com/stoplightio/spectral/blob/develop/docs/guides/5-custom-functions.md), [CLI formatter và exit severity](https://github.com/stoplightio/spectral/blob/develop/docs/guides/2-cli.md) được đối chiếu ngày 25/11/2026. Đây là đọc theo phạm vi, không phải audit toàn bộ toolchain.
- [RFC 9535: JSONPath](https://www.rfc-editor.org/rfc/rfc9535.html), [README chính thức của JSONPath Plus](https://github.com/JSONPath-Plus/JSONPath) và [trang phát hành JSONPath Plus](https://github.com/JSONPath-Plus/JSONPath/releases) được đối chiếu ngày 25/11/2026. RFC định nghĩa chuẩn JSONPath; README ghi dự án không được duy trì tích cực, trong khi trang phát hành liệt kê v10.4.1 ngày 25/06/2026. Một release không đủ để kết luận mức hỗ trợ thường xuyên; hãy kiểm tra cả lịch sử issue và chính sách bảo mật.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.551–552 (printed pp.513–514), Exercises 16.1–16.5: chọn guideline theo portfolio, nhu cầu đã xuất hiện, phạm vi dùng chung, khả năng áp dụng và lý do của từng rule.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.555–558 (printed pp.517–520), Exercises 18.1–18.5: kiểm tra SemVer, truy vấn ở cả cấp Path Item và operation, response 503 dùng reference chung, cấu trúc schema 201 và xác nhận tập phần tử mà JSONPath thật sự chọn.

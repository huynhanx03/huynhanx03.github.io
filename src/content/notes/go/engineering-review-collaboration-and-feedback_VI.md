---
title: "Review và cộng tác có mục tiêu"
category: "Go"
tags: ["golang", "code-review", "collaboration", "teamwork", "maintainability"]
description: "Cách review một thay đổi dựa trên hành vi, rủi ro và bằng chứng; cách đưa phản hồi rõ ràng, xử lý bất đồng và chia sẻ hiểu biết trong nhóm."
updated: 2026-11-27
translationKey: "go/engineering-review-collaboration-and-feedback"
---

Một PR đổi cách xử lý thanh toán có thể nhìn rất gọn: vài hàm được tách ra, tên biến sạch hơn, test vẫn xanh. Nhưng nếu kiểm tra số dư bị chuyển ra ngoài transaction, hai request đồng thời có thể cùng tiêu một khoản tiền. Ngược lại, reviewer có thể yêu cầu đổi tên một hàm chỉ vì họ thích cách đặt tên khác. Hai bình luận ấy không có cùng trọng lượng.

Review hữu ích bắt đầu bằng việc hiểu thay đổi đang bảo vệ hành vi nào. Sau đó ta lần theo dữ liệu và trạng thái, phân biệt lỗi với trade-off hay sở thích, rồi viết phản hồi đủ cụ thể để tác giả biết điều gì cần giải quyết và vì sao.

## 1. Review giúp nhóm cùng hiểu một thay đổi

Review có thể phát hiện lỗi trước khi thay đổi đến người dùng. Nó cũng giúp người khác hiểu thêm về luồng xử lý, điều kiện dữ liệu và những quyết định đã được đưa vào code. Khi người viết và người đọc cùng xem một thay đổi, hiểu biết về hệ thống bớt nằm trong đầu một cá nhân.

Điều này không biến reviewer thành người gác cổng có quyền áp mọi sở thích. Reviewer chịu trách nhiệm với chất lượng của phần code mình xem; tác giả chịu trách nhiệm giải thích và hoàn thiện thay đổi. Cả hai cùng tìm một kết quả tốt cho người dùng và codebase.

## 2. Hai chương sách đưa ra hai góc nhìn

Chương 34 của *Clean Code, Second Edition* khuyên nhóm tránh để kiến thức bị chia thành những “ốc đảo”, và đề xuất lập trình cộng tác để nhiều người hiểu công việc của nhau. Chương 36 nhấn mạnh sự tôn trọng đồng nghiệp dựa trên đạo đức nghề nghiệp, tiêu chuẩn, kỷ luật và kỹ năng; đặc điểm cá nhân không phải căn cứ để phân biệt đối xử.

Đây là quan điểm và khuyến nghị của tác giả. Chương về làm việc nhóm được viết lần đầu trong bối cảnh năm 2021 và dùng cả trải nghiệm cá nhân để lập luận. Vì vậy, những gợi ý về làm chung một phòng, bật camera hay giữ sáu giờ làm trùng nhau không phải định luật đã được chứng minh cho mọi nhóm. Ta cần hiểu điều tác giả muốn bảo vệ rồi chọn cách phù hợp với nhóm mình.

## 3. Vì sao kiến thức đóng kín thành silo gây rủi ro?

Giả sử chỉ một người biết cách hoàn tác một khoản thanh toán bị treo. Khi người đó nghỉ, rời nhóm hoặc đang xử lý sự cố khác, phần còn lại có thể không biết dữ liệu nào là nguồn chính, thao tác nào có thể chạy lại và phần nào đã commit.

Thiếu bối cảnh cũng khiến hai người dùng cùng một từ nhưng nghĩ về hai hành vi khác nhau. Người này nói “payment đã hoàn tất” theo nghĩa request được nhận; người kia hiểu là tiền đã được ghi sổ. Một cuộc trao đổi khi ấy dễ vòng quanh vì cả hai chưa thống nhất trạng thái đang nói tới.

Review, pairing, ghi tài liệu và trao đổi thiết kế đều có thể làm lộ chỗ hiểu khác nhau. Mục tiêu là để nhóm có đủ bối cảnh tiếp tục công việc an toàn, không phải buộc mọi người biết mọi chi tiết.

## 4. Pairing và mobbing chia sẻ hiểu biết bằng cách cùng làm

Trong pairing, hai người cùng xử lý một phần công việc; trong mob programming, nhiều người cùng giải quyết một thay đổi. Khi cùng đi từ yêu cầu tới code, nhóm có thể trao đổi ngay vì sao một điều kiện tồn tại, test nào bảo vệ nó và lựa chọn nào còn đang tranh luận.

Cách này có ích khi bài toán mới, ranh giới chưa rõ hoặc kiến thức đang tập trung ở một người. Tác giả xem việc cùng làm — pairing hoặc mobbing — là cách tốt nhất để lan truyền hiểu biết, vì người hiểu các mối liên hệ giữa phần việc của nhau có thể phối hợp tốt hơn những nhóm bị chia thành silo. Đây là lập luận của tác giả; không phải bằng chứng rằng mọi thay đổi đều cần làm theo nhóm. Pairing tốn thời gian tập trung của nhiều người, và một buổi làm chung không thay cho việc ghi lại quyết định quan trọng. Hãy chọn mức cộng tác tương ứng với độ mơ hồ và rủi ro.

## 5. “Có thể hỗ trợ nhau” không có nghĩa ai cũng phải biết mọi thứ

Tác giả minh họa bằng đội bóng: khi một cầu thủ ngã, đồng đội lấp vị trí trống để bóng tiếp tục đi về phía khung thành. Ông so sánh với thủy thủ trên tàu chiến, mỗi người có nhiệm vụ riêng nhưng cũng biết làm một số việc của người khác để con tàu tiếp tục hoạt động nếu có người không thể làm việc. Với nhóm phần mềm, mục tiêu là để đồng đội có thể tiếp quản đủ phần việc đang bị bỏ trống và giữ dự án đi tiếp. Tác giả cảnh báo rằng mất một người có thể đồng nghĩa mất cả một mảng tri thức, khiến nhóm và tổ chức tê liệt.

Lời khuyên này không đòi mỗi kỹ sư thành chuyên gia của mọi dịch vụ. Cách thực tế hơn là phân tán đủ hiểu biết để một người khác có thể tiếp tục: biết nơi tìm thông tin, ai đang phụ trách phần nào, cách chạy quy trình khôi phục; đồng thời dùng tài liệu ngắn đúng chỗ, cặp đôi luân phiên và review giữa các vùng code. Phần nào có hậu quả cao thì cần mức dự phòng hiểu biết cao hơn.

## 6. Cộng tác từ xa: giữ nguyên mục đích, chọn hình thức phù hợp

Tác giả kể rằng trong các đợt tư vấn Agile đầu những năm 2000, ông đề nghị quản lý xếp các thành viên vào cùng phòng. Có nhóm nói năng suất đã tăng trước cả khi buổi huấn luyện bắt đầu, chỉ vì họ được ngồi cùng nhau. Từ trải nghiệm đó, ông nhận xét làm từ xa khó đạt năng suất như làm cùng phòng. Đây là hồi ức và quan điểm của tác giả; đoạn sách không đưa ra nghiên cứu so sánh để chứng minh nhận xét ấy cho mọi nhóm.

Với nhóm từ xa, tác giả đề nghị tạo một “virtual team room”: dùng công cụ cộng tác, chia sẻ màn hình khi pair hoặc mob, để hình ảnh mọi người hiện diện và giữ âm thanh mở trong khả năng phù hợp để cuộc trao đổi gần với một phòng làm việc chung hơn. Ông khuyên các thành viên giữ giờ làm tương tự nhau, hạn chế số múi giờ trong nhóm và cố gắng có ít nhất sáu giờ liên tục mỗi ngày để cả nhóm cùng làm việc. Để giảm “windscreen effect” — xu hướng xem người phía sau màn hình như xa lạ, thậm chí như đối thủ — ông khuyên nhóm gặp trực tiếp vài lần mỗi năm; mức cụ thể ông đề xuất là một tuần mỗi quý.

Đây là các khuyến nghị của tác giả, không phải chuẩn áp dụng cho mọi nhóm. Điều có thể giữ lại là giảm độ trễ khi cần trao đổi, tạo đủ thời gian chung cho quyết định cần tương tác và có cách để đồng đội nhìn thấy bối cảnh công việc của nhau. Không nên biến camera luôn bật hay sáu giờ trùng nhau thành nghĩa vụ bất kể múi giờ, khuyết tật, quyền riêng tư, khả năng kết nối hoặc nhu cầu tập trung. Nhóm có thể dùng pair từ xa, ghi quyết định, trao đổi bất đồng bộ hoặc chọn một nhịp gặp trực tiếp phù hợp với hoàn cảnh.

## 7. Tôn trọng con người và phản biện công việc là hai việc có thể cùng làm

Cam kết 9 yêu cầu tôn trọng đồng nghiệp theo đạo đức nghề nghiệp, tiêu chuẩn, kỷ luật và kỹ năng; không lấy thuộc tính hay đặc điểm nào khác làm thước đo. Tác giả liệt kê sự đa dạng về giới, xu hướng tình dục, màu da, chính kiến, tôn giáo và niềm tin hoặc không tin tôn giáo, rồi gọi nghề phần mềm là một cộng đồng dựa trên sự tôn trọng lẫn nhau. Ông kết lại rằng trong nghề, trước hết ta là lập trình viên. Đây là chuẩn mực nghề nghiệp tác giả bảo vệ, không phải mô tả một quy định pháp lý cụ thể. Khi review, hãy đánh giá lập luận, hành vi nghề nghiệp và thay đổi có bằng chứng; không suy diễn năng lực hay phẩm chất từ bản dạng của người viết.

“Đoạn này có thể ghi nhận payment hai lần khi request được retry vì idempotency key không nằm trong transaction” nói về hành vi có thể kiểm tra. “Bạn không hiểu transaction” tấn công con người và không giúp tìm điều kiện gây lỗi. Tôn trọng không có nghĩa im lặng trước rủi ro; nó giúp ta nói thẳng về rủi ro mà không biến trao đổi thành công kích.

## 8. Review nên bảo vệ điều gì?

Một review thường cần kiểm tra ba lớp:

| Lớp | Câu hỏi | Ví dụ |
| --- | --- | --- |
| Hành vi | Thay đổi có giữ đúng kết quả mà người dùng và hệ thống đang trông đợi không? | Payment có bị trừ hai lần khi request được gửi lại không? |
| Rủi ro và thiết kế | Trạng thái, quyền truy cập, lỗi hoặc transaction có thể đi sai ở nhánh nào? | Kiểm tra số dư có còn cùng transaction với thao tác trừ tiền không? |
| Khả năng hiểu và sửa | Người tiếp theo có thể lần ra lý do và thay đổi hành vi an toàn không? | Tên helper có che mất điều kiện idempotency không? |

Style và consistency cũng quan trọng, nhưng một khác biệt chỉ là sở thích không tự động trở thành lỗi. Google mô tả tiêu chuẩn review của chính codebase mình là cải thiện code health theo thời gian và cân bằng chất lượng với khả năng tiếp tục tiến triển. Đó là nguồn tham khảo về cách suy nghĩ, không tự động là chính sách của repository khác.

## 9. Đọc bối cảnh trước khi đọc từng dòng

Trước khi comment, hãy tìm câu trả lời cho vài câu hỏi: PR muốn sửa vấn đề gì? Contract hiện tại nằm ở đâu? Thay đổi có đụng transaction, API, dữ liệu hoặc quyền không? Tác giả đã thêm hoặc cập nhật loại bằng chứng nào? Có phần nào là refactor thuần và phần nào đổi hành vi?

Mô tả tốt giúp reviewer biết mục đích, lựa chọn và giới hạn của thay đổi. Nếu mô tả chưa đủ, hỏi phần còn thiếu trước khi giả định. Không nên dùng một dòng diff để suy ra toàn bộ ý định khi call site, transaction hoặc migration nằm ở phần khác.

## 10. Đọc cả đường đi của hành vi

Từ request, lần theo handler tới use case, adapter, database và side effect liên quan. Xem dữ liệu nào được đọc, lúc nào trạng thái đổi, lỗi nào có thể trả về và người gọi quan sát được gì.

Với Go, quy tắc của repository này vẫn áp dụng: model/entity/DTO giữ dữ liệu và accessor đơn giản; business rule thuộc service/use case. Vì vậy, nếu PR dời quyết định “đủ số dư không?” vào model có method tự truy cập logger hoặc database, reviewer cần chỉ ra boundary nào bị đổi và hệ quả của nó. Một tên hàm nghe hợp lý chưa đủ để chứng minh trách nhiệm đã đặt đúng chỗ.

## 11. Phân biệt lỗi, policy, trade-off và sở thích

**Lỗi hành vi** làm sai contract hoặc invariant, như hai payment cùng dùng một số dư. **Policy của dự án** là điều nhóm đã thống nhất, ví dụ model chỉ giữ dữ liệu. **Trade-off thiết kế** có thể có nhiều phương án; cần nêu điều kiện và chi phí của từng phương án. **Sở thích** chỉ nói “tôi thích cách này hơn” mà chưa có tác động cụ thể.

Phân loại này giúp tác giả biết comment nào phải chặn thay đổi, comment nào cần thảo luận, và comment nào có thể để lần khác. Nếu reviewer gọi mọi ý kiến là blocking, tác giả khó biết đâu là điều kiện an toàn thật.

## 12. Một comment hữu ích nối diff với hậu quả

Một phản hồi rõ thường có bốn phần:

1. **Vị trí và điều kiện:** đoạn nào đáng chú ý, trong tình huống nào?
2. **Hệ quả:** điều gì có thể xảy ra với state hoặc contract?
3. **Căn cứ:** invariant, dữ liệu, hành vi cũ, quy tắc dự án hay nguồn nào hỗ trợ nhận định?
4. **Việc cần làm:** cần sửa, cần chứng minh điều gì, hay đây chỉ là đề xuất?

Không phải comment nào cũng cần đủ bốn câu. Nhưng người viết phải đọc được đường suy luận, thay vì đoán reviewer đang lo điều gì.

## 13. Hỏi mở hay đề nghị thẳng?

Nếu có một đường sửa rõ ràng và reviewer hiểu context, hãy nêu đề nghị cụ thể. Nếu còn thiếu dữ kiện hoặc có nhiều phương án hợp lệ, hãy nêu rủi ro rồi hỏi tác giả về lựa chọn. Câu hỏi không nên là cách ngụy trang cho mệnh lệnh.

Một comment như “Có thể giữ kiểm tra số dư trong transaction không? Nếu kiểm tra diễn ra trước transaction, hai request có thể cùng thấy một số dư cũ” vừa đưa ra đường sửa vừa giải thích lý do. Tác giả vẫn có thể chỉ ra database constraint khác đang bảo vệ invariant.

## 14. Nói điều gì làm thay đổi cách hiểu của diff

Comment nên bám vào một thay đổi cụ thể. Thay vì “code này khó đọc”, hãy nói chỗ nào che mất một điều kiện: “Hai nhánh cùng chuyển payment sang trạng thái <code>authorized</code>, nhưng nhánh retry không kiểm tra idempotency key; lần retry thứ hai có thể tạo event mới.”

Cũng cần phân biệt “tôi chưa hiểu” với “code sai”. Nếu reviewer chưa thấy vì sao một nhánh cần tồn tại, trước tiên hãy hỏi tác giả giải thích; có thể code chưa làm lộ lý do cho người đọc tiếp theo. Hướng dẫn Google về review cũng khuyên viết comment lịch sự, giải thích lý do và cân bằng giữa nêu vấn đề với áp đặt một cách sửa.

## 15. Chỉ ra mức độ bắt buộc

Có thể dùng nhãn đơn giản trong review:

- **Blocking:** invariant hoặc contract đang bị phá; cần giải quyết trước khi merge.
- **Cần quyết định:** có trade-off về sản phẩm hoặc vận hành; người sở hữu quyết định phải chọn và ghi lại.
- **Optional/Nit:** đề xuất cải thiện, nhưng không làm thay đổi hành vi hoặc rủi ro hiện tại.
- **FYI:** thông tin học hỏi hoặc gợi ý cho lần sau.

Những nhãn này giúp tránh hiểu nhầm, nhưng nhóm cần thống nhất ý nghĩa. Đừng dùng “nit” để làm nhẹ một lỗi bảo mật; cũng đừng dùng “blocking” chỉ vì reviewer muốn code giống phong cách cá nhân.

## 16. Ví dụ comment: cùng chỉ một dòng, khác chất lượng

**Không hữu ích:** “Đừng làm thế này. Transaction phải ở service.”

Comment này không nêu contract nào đang hỏng, và còn dễ khiến người đọc hiểu nhầm rằng mọi transaction bắt buộc nằm ở đúng một kiểu service.

**Hữu ích hơn:** “Blocking nếu use case này cho phép hai payment dùng chung số dư: phần kiểm tra chạy trước transaction, nên hai request đồng thời có thể cùng đọc 100 và cùng duyệt khoản 80. Contract hiện tại yêu cầu kiểm tra khả dụng và ghi nợ trong cùng ranh giới transaction. Có thể giữ thứ tự đó không? Nếu constraint ở database là nơi bảo vệ invariant, hãy chỉ ra constraint và cách lỗi được trả về cho caller.”

Comment thứ hai gắn điều kiện, state, tác động và bước giải quyết. Nó cũng để chỗ cho dữ kiện mới thay vì kết luận trước.

## 17. Không phải mọi khác biệt đặt tên đều phải chặn PR

Giả sử reviewer thích <code>paymentNextStatus</code>, còn tác giả dùng <code>nextPaymentStatus</code>. Nếu cả hai đều rõ nghĩa, không vi phạm convention đã thống nhất và không làm thay đổi API, đây có thể chỉ là sở thích. Ghi “Optional: tôi thấy cách A dễ tìm hơn trong package này; nếu nhóm chưa có quy ước thì giữ tên hiện tại cũng được” là đủ.

Nhưng “style” đôi khi che một vấn đề thiết kế thực sự. Nếu tên hàm nói “check” trong khi nó vừa đọc database vừa trừ tiền, người đọc có thể không nhận ra side effect. Hãy chỉ ra điều gì bị che khuất; đừng gọi mọi vấn đề là style để né phân tích.

## 18. Worked example: review một PR refactor use case thanh toán

Giả sử tài khoản đang có 100 đơn vị khả dụng. Contract của hệ thống là không duyệt một khoản thanh toán nếu khoản đó vượt số dư. Use case hiện khóa hoặc cập nhật có điều kiện trong transaction, kiểm tra số tiền khả dụng, ghi payment và ghi event outbox cùng một ranh giới transaction.

PR refactor “làm code gọn hơn” bằng cách gọi <code>CanPay</code> trước transaction rồi mở transaction để trừ tiền. Tác giả đưa test cho một request đơn lẻ và test đó pass. Reviewer cần hỏi liệu hành vi với request đồng thời có còn như trước không.

## 19. Trace hai request để tìm điều kiện nguy hiểm

Giả sử hai request A và B cùng yêu cầu 80 đơn vị. Nếu cả hai đọc số dư 100 trước khi bên nào mở transaction, cả hai có thể nhận kết quả “đủ tiền”. Sau đó A ghi nợ 80. Khi B tiếp tục, database có thể cho phép số dư thành -60, từ chối cập nhật bằng constraint, hoặc tạo kết quả khác tùy thiết kế.

Điểm review không phải khẳng định database chắc chắn cho số âm. Điểm cần xác minh là điều gì tuần tự hóa việc đọc và ghi, invariant nào thực sự được database bảo vệ và nhánh lỗi của B được biểu diễn ra sao. Test đơn request không trả lời được câu hỏi về hai thao tác xen kẽ nhau.

## 20. Một đường review có thể kiểm tra được

Reviewer lần theo use case và ghi lại:

1. Balance có được đọc trong transaction hay trước transaction?
2. Có row lock, serializable rule, conditional update hay constraint nào giữ invariant?
3. Payment record và event outbox có commit cùng nhau không?
4. Nếu transaction thất bại, handler có trả lỗi thay vì success không?
5. Hai request đồng thời cùng tiêu khoản tiền cuối cùng thì kết quả nào được contract cho phép?

Nếu câu trả lời không hiện ra từ diff hoặc nguồn trong repository, đó là thông tin cần hỏi tác giả. Không tự suy diễn rằng transaction đang bảo vệ invariant chỉ vì hàm có tên <code>WithTx</code>.

## 21. Viết comment chặn đúng rủi ro

Một comment có thể là:

> **Blocking —** <code>CanPay</code> đang chạy trước transaction. Với 100 đơn vị khả dụng và hai request 80 đồng thời, cả hai có thể cùng nhận “đủ tiền” trước khi ghi nợ. Contract cần ngăn tổng payment vượt số dư. Có thể chuyển check vào cùng transaction/conditional update không? Nếu database constraint mới là điểm bảo vệ, hãy chỉ ra nó và cách use case chuyển lỗi constraint thành kết quả cho caller.

Comment này không đòi reviewer phải sở hữu giải pháp cụ thể. Nó làm rõ condition cần an toàn và mời tác giả chứng minh lựa chọn của họ.

## 22. Thay đổi một điều kiện có thể đổi kết luận review

Giả sử service dùng PostgreSQL ở mức <code>READ COMMITTED</code> và ghi nợ bằng một câu lệnh cập nhật có điều kiện: <code>UPDATE accounts SET balance = balance - $1 WHERE id = $2 AND balance >= $1</code>. Nếu hai transaction cùng nhắm vào một row, transaction sau chờ transaction trước; sau khi row đổi, PostgreSQL kiểm tra lại điều kiện <code>WHERE</code> trên phiên bản mới. Với balance 100 và mỗi request đòi 80, request đầu có thể đưa balance về 20; request sau không còn thỏa <code>balance >= 80</code>. Use case phải kiểm tra số hàng được cập nhật và chuyển kết quả “không đủ tiền” theo contract.

Đây là hành vi cụ thể của PostgreSQL <code>READ COMMITTED</code>, không phải giả định cho mọi database hoặc isolation level. Nếu hệ thống dùng engine hoặc mức isolation khác, hãy đọc đúng tài liệu của nó. Vẫn cần kiểm tra payment và outbox có chung transaction hay không. [PostgreSQL 19: Transaction Isolation](https://www.postgresql.org/docs/19/transaction-iso.html)

Reviewer vẫn cần xem payment và outbox có cùng transaction hay không, và caller phân biệt “không đủ tiền” với lỗi database thế nào. Khi bằng chứng mới giải quyết một lo ngại, hãy đóng đúng comment đó thay vì tiếp tục tranh luận về giả định cũ.

## 23. Tách thay đổi theo ý nghĩa, không theo số dòng

Google Engineering Practices mô tả change list nhỏ là một thay đổi tự chứa, giúp reviewer suy luận về tác động và không bỏ sót điểm quan trọng. Hướng dẫn này nói về workflow của Google, nên không có con số dòng nào trở thành giới hạn cho mọi repository. Một thay đổi 200 dòng trong một file có thể dễ hiểu; một thay đổi cùng kích thước rải qua nhiều boundary có thể khó review hơn.

Với PR thanh toán, tách “đổi tên và di chuyển code” khỏi “thay đổi transaction” nếu từng phần có thể review và giữ hệ thống trong trạng thái hợp lệ. Nhưng đừng tách các file liên quan đến một invariant sang các PR khiến mỗi PR riêng lẻ không thể hiểu hoặc không thể vận hành an toàn. Độ nhỏ là độ tập trung của ý nghĩa, không phải phép đếm dòng.

## 24. Author có trách nhiệm đưa comment về trạng thái rõ ràng

Khi nhận comment, tác giả cần hiểu reviewer đang chỉ ra điều gì. Nếu code chưa thể hiện ý định, sửa code hoặc thêm tài liệu gần chỗ cần hiểu; chỉ trả lời trong công cụ review có thể không giúp người đọc tương lai. Nếu tác giả không đồng ý, hãy nêu contract, dữ kiện và trade-off, rồi hỏi reviewer đang cân nhắc rủi ro nào khác.

Go Contribution Guide coi từng comment review như một mục cần khép lại: có thể sửa, hoặc phản hồi lý do không sửa. Đó là lời khuyên trong quy trình đóng góp của Go; quy trình dự án khác nhau có thể dùng trạng thái khác. Nguyên tắc chuyển giao được là đừng âm thầm bỏ qua comment khiến reviewer không biết đã được hiểu, chưa đồng ý hay chưa xử lý.

## 25. Bất đồng không cần biến thành cuộc đấu thắng thua

Nếu hai người hiểu khác nhau về contract, hãy đặt ví dụ cụ thể cạnh nhau: input nào, state trước ra sao, request chạy theo thứ tự nào, output nào được phép. Nếu tranh luận vẫn là sở thích và cả hai lựa chọn đều đáp ứng nguyên tắc thiết kế, tác giả có thể giữ phương án của mình theo quy ước dự án.

Khi chưa thống nhất được một quyết định sản phẩm hoặc rủi ro, mời người có thẩm quyền sở hữu quyết định tham gia và ghi lại kết quả. Reviewer không tự có quyền biến sở thích thành policy; tác giả cũng không nên tự nhận quyền chấp nhận rủi ro ảnh hưởng người dùng nếu đó thuộc về một vai trò khác.

## 26. Review vừa bảo vệ chất lượng vừa để thay đổi tiếp tục đi tới

Không có code hoàn hảo. Google mô tả review trong codebase của họ là cân bằng giữa cải thiện code health và giữ khả năng tiến triển; comment chỉ để polish nên được đánh dấu optional, không giữ PR nhiều ngày vì chi tiết nhỏ.

Ngược lại, tiến độ không biện minh cho việc bỏ qua một lỗi có khả năng làm sai tiền, lộ dữ liệu hoặc phá contract. Hãy đánh giá mức ảnh hưởng, khả năng xảy ra, khả năng phát hiện và chi phí sửa. Mục tiêu là cho thay đổi tốt đi tiếp trong khi rủi ro quan trọng được giải quyết hoặc được người có thẩm quyền chấp nhận rõ.

## 27. Chia sẻ kiến thức mà không biến mọi review thành buổi học bắt buộc

Một reviewer có thể giải thích vì sao lock cần bao quanh cả thao tác đọc và ghi, hoặc chỉ ra một đường tìm kiếm trong codebase. Điều đó giúp tác giả và người đọc tương lai. Nhưng review không phải lúc nào cũng cần một bài giảng dài; khi điểm chính là một condition, hãy nói condition và hậu quả trước.

Nếu một pattern lặp lại trong nhiều PR, cải thiện tài liệu, ví dụ hoặc quy ước của nhóm. Comment review chỉ giải quyết thay đổi hiện tại; kiến thức cần sống ở nơi những người sau có thể tìm thấy.

## 28. Câu hỏi tự kiểm tra

Bạn review một refactor payment và thấy balance được đọc trước transaction. Hai request cùng yêu cầu 80 khi balance là 100. Tác giả nói “test đã xanh” nhưng chỉ có test từng request một.

**Cách trả lời:** Test đó chứng minh một request đơn lẻ trong trạng thái đã dựng có thể thành công; nó không chứng minh invariant dưới concurrency. Hãy hỏi transaction, conditional update, lock hoặc constraint nào tuần tự hóa/giới hạn ghi nợ; xem lỗi không đủ tiền đi qua use case ra sao; và yêu cầu bằng chứng ở lớp sở hữu hành vi nếu contract này quan trọng. Khi tác giả đưa constraint thật và trace hai request, cập nhật review theo bằng chứng thay vì giữ kết luận ban đầu.

## Đọc tiếp

- [Chất lượng code và trách nhiệm kỹ thuật](/vi/notes/go/engineering-quality-security-and-responsibility/) — cân nhắc hậu quả, ranh giới dữ liệu và trách nhiệm nghề nghiệp.
- [Kiến trúc ports, adapters và ranh giới dữ liệu](/vi/notes/go/architecture-ports-adapters-and-data-boundaries/) — tìm nơi sở hữu hành vi và dependency.
- [Kiểm thử hành vi từ lớp sở hữu quy tắc](/vi/notes/go/testing-behavior-boundaries-and-top-down/) — chọn entry point để bảo vệ contract thực.
- [Đặt tên, hàm và comment trong Go](/vi/notes/go/clean-go-naming-functions-and-comments/) — cải thiện độ rõ mà không biến convention thành luật ngôn ngữ.

- Robert C. Martin, *Clean Code, Second Edition*, Chương 34, PDF pp.580–581, và Chương 36, PDF p.590.

### Tài liệu chính thức để đối chiếu

- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) — góp ý Go phổ biến; trang tự mô tả đây là danh sách bổ sung, không phải hướng dẫn review đầy đủ.
- [Go Contribution Guide](https://go.dev/doc/contribute) — quy trình của dự án Go, gồm cách đóng lại comment qua hành động hoặc phản hồi.
- [Google: How to write code review comments](https://google.github.io/eng-practices/review/reviewer/comments.html) — comment lịch sự, nêu lý do và làm rõ mức độ bắt buộc.
- [Google: How to handle reviewer comments](https://google.github.io/eng-practices/review/developer/handling-comments.html) — hiểu yêu cầu, làm rõ code và giải quyết bất đồng có căn cứ.
- [Google: Small CLs](https://google.github.io/eng-practices/review/developer/small-cls.html) — change list tự chứa; độ nhỏ là độ tập trung chứ không chỉ số dòng.
- [Google: The Standard of Code Review](https://google.github.io/eng-practices/review/reviewer/standard.html) — nguyên tắc của Google về code health, tiến triển và phân biệt dữ kiện với preference.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) — quy tắc Go dành cho codebase Google, áp dụng khi nhóm dự án chọn.
- [PostgreSQL 19: Transaction Isolation](https://www.postgresql.org/docs/19/transaction-iso.html) — điều kiện đọc/cập nhật cạnh tranh ở mức `READ COMMITTED`; chỉ áp dụng nếu hệ thống dùng đúng PostgreSQL và isolation level này.


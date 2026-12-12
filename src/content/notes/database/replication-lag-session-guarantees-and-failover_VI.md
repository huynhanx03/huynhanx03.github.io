---
title: "Đã lưu xong nhưng đọc lại vẫn thấy dữ liệu cũ"
category: "Database"
description: "Theo dõi replication lag, ba điều một phiên đọc có thể bảo đảm và những gì phải quyết định khi leader failover."
updated: 2026-10-27
translationKey: "database/replication-lag-session-guarantees-and-failover"
---

Mai sửa địa chỉ giao hàng và database trả về thành công. Cô tải lại trang, nhưng trang đọc dữ liệu từ một follower vẫn hiện địa chỉ cũ. Điều đó chưa chứng minh lần ghi bị mất: leader đã nhận write, còn follower có thể chưa áp dụng log tương ứng. Khoảng cách giữa hai thời điểm ấy là **replication lag**.

## Một lần ghi thành công chưa có nghĩa mọi replica đã thấy nó

Trong cấu hình leader–follower bất đồng bộ, leader có thể báo thành công sau khi xử lý write mà không chờ mọi follower nhận hoặc áp dụng log. Nhờ vậy, một follower chậm không nhất thiết chặn ghi. Đổi lại, ngay sau khi được xác nhận, cùng một query có thể trả kết quả khác nhau tùy đọc từ node nào.

| Thời điểm | Leader | Follower đang phục vụ lượt đọc |
| --- | --- | --- |
| 1. Mai cập nhật địa chỉ | Ghi địa chỉ mới vào lịch sử của mình. | Chưa nhận thay đổi. |
| 2. Leader trả thành công | Write đã đạt mốc ACK do cấu hình chọn. | Vẫn đang ở phiên bản cũ. |
| 3. Trang tải lại | Không có truy vấn ở leader trong lượt này. | Trả địa chỉ cũ vì log còn ở phía sau. |
| 4. Follower bắt kịp | Giữ địa chỉ mới. | Áp dụng log; lần đọc sau có thể thấy địa chỉ mới. |

**Lag không phải lúc nào cũng là một con số thời gian ổn định.** Có thể đo độ trễ quan sát được hoặc khoảng cách vị trí log, nhưng follower bị chậm bởi mạng, tải ghi, đĩa hoặc thời gian offline. Eventual consistency thường chỉ hứa các replica sẽ hội tụ nếu writers ngừng tạo thay đổi mới đủ lâu và việc truyền/merge vẫn tiếp tục; từ “eventually” tự nó không hứa sẽ hội tụ trong một giây hay một phút. Nếu ứng dụng không chịu được stale read kéo dài, cần đặt một bảo đảm rõ hơn thay vì giả định lag luôn nhỏ. Điều này không dành riêng cho NoSQL: follower bất đồng bộ của database quan hệ cũng có thể ở trạng thái eventual consistency.

Đọc từ nhiều follower có thể tăng năng lực đọc và đưa dữ liệu gần người dùng hơn. Cách mở rộng này thường chấp nhận replication bất đồng bộ. Nếu bắt mọi follower phải xác nhận từng write đồng bộ, một node hoặc đường mạng không phản hồi có thể làm write chờ hoặc dừng; càng có nhiều follower thì càng có nhiều nơi có thể khiến một chính sách “chờ tất cả” bị nghẽn. Một hệ thống thực tế có thể chờ một follower, một số replica hoặc một quorum—điểm ACK và hệ quả phụ thuộc giao thức cụ thể. Bài [các topology và dạng replication log](../replication-topologies-and-log-formats/) giải thích các mốc này.

Đừng suy ra consistency chỉ từ nhãn “distributed”, “NoSQL” hay “SQL”. Có hệ phân tán phối hợp chặt để cung cấp transaction và consistency mạnh hơn, chẳng hạn linearizability; mô hình này có thể đơn giản hóa cách ứng dụng suy luận nhưng không miễn phí. *Designing Data-Intensive Applications* nhắc tới xu hướng gọi là NewSQL cho các database hướng tới transaction và khả năng mở rộng phân tán—tên gọi đó không phải một consistency guarantee. Coordination vẫn có chi phí latency và ảnh hưởng cách hệ thống phản ứng khi mạng bị chia cắt. Chọn một bảo đảm consistency yếu hơn có thể giảm overhead hoặc cho phép tiếp tục phục vụ trong một số lỗi mạng, nhưng ứng dụng phải xử lý dữ liệu cũ và conflict theo contract thật của database. Bài [các consistency model phân tán](../distributed-consistency-models/) phân biệt rõ các guarantee này.

## Ba kiểu “đừng làm tôi thấy dữ liệu đi lùi”

Ứng dụng đôi khi không cần mọi client trên thế giới nhìn thấy cùng một giá trị ngay lập tức. Nhưng mỗi phiên vẫn có thể cần một số quy tắc ổn định hơn việc chọn ngẫu nhiên một replica cho mỗi lần đọc.

| Bảo đảm | Điều người dùng cần | Lượt đọc có thể vi phạm điều đó ra sao? |
| --- | --- | --- |
| **Read-your-writes** | Sau khi chính Mai đổi địa chỉ, lượt đọc tiếp theo của Mai không được trả địa chỉ trước đó. | Write đi tới leader, nhưng read kế tiếp đi tới follower chưa nhận log. |
| **Monotonic reads** | Sau khi Mai đã thấy trạng thái mới hơn, lần đọc sau không được quay về trạng thái cũ hơn. | Lần đọc đầu đi tới follower gần bắt kịp; lần sau bị route sang follower chậm hơn. |
| **Consistent prefix reads** | Nếu thay đổi B xảy ra sau và phụ thuộc vào A, người đọc không thấy B trước A. | A và B lan qua shard hoặc replica với tốc độ khác nhau, nên câu trả lời xuất hiện trước câu hỏi. |

Hình 6-4 cho thấy một lỗi khác: người dùng 2345 đọc bình luận từ follower 1 và thấy hàng vừa được ghi; lần đọc sau bị chuyển sang follower 2 còn chậm hơn nên không thấy hàng đó. Thời gian dường như đi lùi, dù không có write nào bị hoàn tác. Nguyên nhân là hai lần đọc được phục vụ từ hai vị trí replication khác nhau. Muốn giữ **monotonic reads**, phiên cần nhìn thấy phiên bản không cũ hơn phiên bản nó đã thấy trước đó; gắn người dùng với cùng follower là một cách gần đúng, còn đổi node cần kiểm tra phiên bản như phần sau giải thích.

Consistent-prefix reads bảo vệ thứ tự nhân quả, không chỉ độ mới. Hãy tưởng tượng một câu hỏi và câu trả lời nằm trên hai shard: câu trả lời được ghi sau khi tác giả đã đọc câu hỏi, nhưng replica của shard câu trả lời bắt kịp trước replica của shard câu hỏi. Người quan sát có thể thấy câu trả lời trước câu hỏi, như người nghe thấy câu trả lời trước câu hỏi được đặt. Nếu mọi write được áp dụng theo cùng một thứ tự toàn cục thì người đọc chỉ thấy một tiền tố của thứ tự ấy; các shard hoạt động độc lập không có thứ tự chung như vậy, nên một lần đọc ghép dữ liệu mới ở shard này với dữ liệu cũ ở shard khác có thể phá thứ tự nhân quả. Đặt các write có quan hệ nhân quả lên cùng shard là một cách đơn giản để giữ thứ tự cục bộ, nhưng có thể hạn chế cách phân vùng dữ liệu. Hệ thống khác có thể theo dõi dependency tường minh. Bài [các consistency model phân tán](../distributed-consistency-models/) phân biệt các session guarantee này với causal consistency, linearizability và những model rộng hơn.

Các bảo đảm này nói về điều một client hoặc người đọc quan sát được; chúng **không** tự buộc mọi client thấy cùng một thứ tự toàn cục và cũng không có nghĩa lần đọc luôn trả dữ liệu mới nhất. Đọc từ leader có thể đáp ứng read-your-writes cho write trên nhánh hiện hành có thẩm quyền; nó không tự tạo cùng thứ tự cho mọi client, giữ session monotonic sau khi đổi nhánh hay khôi phục một write bị loại khi failover.

## Có thể khắc phục lag bằng cách nào?

Không có một mẹo định tuyến phù hợp cho mọi query. Chọn cách đọc theo thứ người dùng cần thấy, đồng thời tính cả độ trễ và tải nó chuyển sang leader.

### Đọc sau khi chính mình vừa ghi

Nếu Mai vừa thay đổi hồ sơ, có thể gửi các lượt đọc hồ sơ của Mai tới leader hoặc một follower đã xác nhận và áp dụng write đó. Những lượt đọc nội dung ít nhạy thời gian vẫn có thể dùng follower bất đồng bộ. Cách route theo chủ sở hữu chỉ có ích nếu hệ thống biết record nào người dùng vừa sửa; nếu gần như mọi màn hình đều cần đọc sau write, leader có thể trở thành nút nghẽn.

Một phương án khác là lưu **session token** cho biết write đã tới vị trí nào trong log, chẳng hạn một LSN hoặc version mà engine cung cấp. Khi nhận lần đọc tiếp theo, database có thể chọn follower đã áp dụng ít nhất tới token ấy, chờ follower bắt kịp, route sang node mới hơn hoặc báo rằng hiện chưa thể đáp ứng. Token chỉ so sánh được trong phạm vi mà database định nghĩa: LSN của một shard không mặc nhiên tạo ra thứ tự tổng thể giữa mọi shard. Nếu cùng tài khoản dùng điện thoại và máy tính, hai thiết bị phải chia sẻ session context thì mới biết write vừa thực hiện ở thiết bị kia.

Định tuyến còn phụ thuộc nơi đặt leader. Một cloud region thường gồm nhiều availability zone—các trung tâm dữ liệu riêng, nối với mạng tốc độ cao và có nguồn điện/làm mát tách biệt. Multi-zone giúp chịu một số lỗi ở cấp zone nhưng không bảo vệ khỏi việc cả region ngừng hoạt động. Replicate qua nhiều region tăng độ trễ và chi phí mạng; nếu leader ở một region, một lượt đọc cần quay về leader có thể phải đi xa. Hai thiết bị của cùng user cũng có thể được route vào hai region khác nhau, nên session token/context phải được chia sẻ thay vì chỉ lưu trên một thiết bị hay một kết nối.

Có thể tạm route đọc tới leader trong một khoảng ngắn sau write hoặc loại follower có lag vượt ngưỡng. Đây là chính sách dựa trên giả định về khoảng thời gian và số liệu lag; nó không phải bảo đảm toán học nếu follower tụt xa hơn dự kiến hoặc metric không phản ánh đúng dữ liệu của query.

### Không để một phiên đọc quay ngược thời gian

**Monotonic reads** có thể được hỗ trợ bằng cách route một người dùng tới cùng follower, ví dụ chọn replica dựa trên user ID, thay vì phân phối ngẫu nhiên từng request. Nhưng nếu follower đó hỏng, được khởi tạo lại hoặc bị thay bằng node chưa đạt phiên bản mà người dùng đã thấy, tính “bám một node” không còn đủ. Khi đổi node, hãy mang theo version tối thiểu cần đọc và chờ hoặc route tới replica đạt version đó.

### Giữ quan hệ trước–sau giữa hai thay đổi

Nếu người dùng đăng câu hỏi rồi một người khác trả lời, người đọc không nên thấy câu trả lời trước câu hỏi. Một cách đơn giản là đặt các thay đổi có quan hệ nhân quả lên cùng shard để chúng đi qua một thứ tự. Nếu không thể, database cần theo dõi dependency/version và trì hoãn việc áp dụng hoặc trả kết quả cho tới khi các thay đổi trước đã có mặt. Đây là vấn đề rộng hơn session token đơn giản; nó nối với [causal consistency](../distributed-consistency-models/).

## Khi leader hỏng, lag trở thành quyết định về dữ liệu

Follower hỏng thường có thể đọc log cục bộ để biết vị trí cuối đã áp dụng, xin leader phần còn thiếu rồi tiếp tục stream. Việc đó có thể làm leader và follower chịu tải tăng trong lúc catch-up. Nếu leader đã xóa đoạn log follower cần, replica không thể tự bịa ra phần lịch sử bị mất; thường phải tạo lại từ snapshot/backup phù hợp rồi phát lại các log còn được giữ. Bài [backup và mục tiêu phục hồi](../database-backups-and-recovery-objectives/) phân biệt bản sao phục vụ vận hành với dữ liệu cần giữ để khôi phục.

Leader failover khó hơn vì hệ thống phải chuyển **quyền nhận ghi** mà không để node cũ tiếp tục ghi song song:

| Bước | Điều hệ thống cần làm | Câu hỏi về correctness |
| --- | --- | --- |
| 1. Phát hiện leader không phản hồi | Chờ một timeout hoặc dùng một quy trình vận hành an toàn. | Node đã hỏng, hay chỉ chậm/mất đường mạng? Timeout là bằng chứng nghi ngờ, không phải bằng chứng chắc chắn. |
| 2. Chọn follower có lịch sử phù hợp | Bầu hoặc bổ nhiệm leader mới; thường ưu tiên replica đã áp dụng nhiều log hợp lệ nhất. | Write nào đã được ACK nhưng chưa tới candidate? Chính sách cho phép mất bao nhiêu dữ liệu? |
| 3. Chặn quyền của leader cũ | Hạ cấp node cũ và fence nó trước khi node mới nhận write. | Nếu hai node cùng tin mình là leader, dữ liệu có thể rẽ thành hai nhánh. |
| 4. Chuyển traffic và followers | Route client tới leader mới; cho các follower khác tiếp tục từ lịch sử được chấp nhận. | Replica nào đang theo nhánh chính thức, và follower quay lại cần catch-up hay bootstrap lại? |

Failover tự động có thể giảm thời gian gián đoạn, nhưng timeout quá ngắn dễ gây chuyển quyền nhầm trong một đợt tải cao hoặc network glitch. Timeout dài hơn giảm một số lần báo động giả nhưng kéo dài thời gian phục hồi. Vì không thể suy ra chắc chắn từ im lặng rằng node đã chết, có nhóm vận hành chọn failover thủ công cho tình huống nhạy dữ liệu. Chi tiết về election và ngăn split brain thuộc các bài [phát hiện lỗi và bầu leader](../distributed-failure-detection-and-election/) và [thuật toán consensus](../distributed-consensus-algorithms/).

### Write đã được ACK có thể bị mất khi nào?

Với replication bất đồng bộ, leader có thể ACK một write trước khi follower được chọn làm leader mới nhận nó. Nếu leader hỏng ngay sau đó, candidate thiếu write ấy. Việc chọn replica có log mới nhất giúp **giảm** lượng dữ liệu mất nhưng không biến một ACK bất đồng bộ thành lời hứa rằng mọi node khác đã có write. Với replication đồng bộ hoặc bán đồng bộ, follower mà leader đã chờ ACK thường là candidate giữ được các write qua mốc đã cam kết; điều này chỉ đúng với các write thuộc mốc ACK ấy và nếu failover chọn một lịch sử chứa chúng. Cần biết ACK xác nhận đã nhận log, áp dụng log hay lưu bền.

Khi leader cũ quay lại, các write chỉ có trên nhánh cũ cần một chính sách loại bỏ hoặc hòa giải; không thể ghép hai lịch sử một cách an toàn chỉ bằng cách so timestamp. Nếu ID do database cấp còn được dùng làm khóa ở một kho dữ liệu khác, failover mất write có thể làm bộ đếm lùi và cấp lại ID. DDIA kể một sự cố MySQL trong đó primary mới dùng lại khóa tự tăng còn tồn tại ở Redis, khiến hai hệ thống gắn dữ liệu với các đối tượng khác nhau và làm lộ dữ liệu riêng tư. Bài học là durability của từng store không tự bảo vệ invariant xuyên nhiều store.

**Split brain** xảy ra khi cả leader cũ và leader mới đều nhận ghi. Tắt bớt node sau khi phát hiện có thể giảm thiệt hại nhưng không hoàn tác write đã đi vào cả hai nhánh. Cần có cơ chế fencing/epoch được chính tài nguyên ghi kiểm tra, để leader đã mất quyền không thể tiếp tục ghi; chọn tên leader mới trong registry thôi chưa đủ nếu node cũ vẫn truy cập được storage.

## Chọn đường đọc theo yêu cầu, không theo tên node

| Nhu cầu | Cách đọc có thể phù hợp | Cái giá hoặc giới hạn |
| --- | --- | --- |
| Tránh hiện lại giá trị cũ ngay sau write của cùng client | Đọc từ leader có thẩm quyền hoặc replica đã đạt session token | Tăng tải/độ trễ; token cần được truyền giữa các request và thiết bị liên quan. |
| Mở rộng query chấp nhận dữ liệu hơi cũ | Đọc từ follower bất đồng bộ | Ứng dụng phải chịu stale read, lag tăng và replica có thể tạm không phục vụ được yêu cầu. |
| Giữ thứ tự nhân quả giữa nhiều thao tác | Cùng shard hoặc truyền causal context và chờ dependency | Routing có thể kém linh hoạt; context và thứ tự phải được bảo toàn. |
| Bảo vệ write đã ACK trước failover | Chọn replication/ack policy theo failure model và kiểm tra quy trình promotion, fencing, recovery | Đồng bộ chặt hơn có thể làm write chậm hoặc không khả dụng khi thiếu replica; không có policy nào tự bảo vệ mọi failure domain. |

Đọc trực tiếp *Designing Data-Intensive Applications*, bản 2, Chương 6, PDF pp.228–230 về follower recovery, failover, chọn candidate, split brain, fencing và timeout; pp.233–239 về read scaling, eventual consistency, ba anomaly do lag, routing/session token, multi-device và lựa chọn consistency. Bài này tập trung vào hiệu ứng lag và quyết định vận hành; các consistency model tổng quát nằm trong bài liên quan.

Sam Newman, *Building Microservices*, chương 11, PDF vật lý pp.242–243, giới thiệu khác biệt giữa service availability và durability của dữ liệu, rồi dùng primary/read replica để mở rộng read. Phần này minh họa vì sao replica có thể giữ bản sao dữ liệu mà vẫn chưa giúp service hoạt động trở lại, và vì sao follower có thể trả dữ liệu cũ.

## Tự kiểm tra

**Mai nhận ACK từ leader rồi đọc địa chỉ cũ từ follower. Điều gì đã xảy ra?** Hai request đi tới hai node ở các vị trí log khác nhau. ACK cho biết write đạt mốc của policy trên leader; nó không chứng minh follower đã áp dụng thay đổi.

**Mai đã nhìn thấy bình luận mới, sau đó tải lại và bình luận biến mất. Cần guarantee nào?** Monotonic reads. Bám cùng follower có thể giúp, nhưng khi đổi node vẫn cần bảo đảm node mới đã đạt version Mai từng thấy.

**Một write đã ACK bất đồng bộ, candidate chưa nhận write ấy nhưng được promote. Primary read sau failover có đảm bảo write được nhìn thấy không?** Không. Đọc đúng leader hiện tại tránh đọc từ follower lagging của nhánh đó, nhưng không khôi phục một write đã vắng khỏi nhánh được chọn. Cần policy ACK/failover phù hợp, và phải fence leader cũ để không có hai primary cùng nhận ghi.

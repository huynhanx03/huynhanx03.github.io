---
title: "Các replica sao chép dữ liệu như thế nào?"
category: "Database"
description: "So sánh ba cách nhận ghi, hiểu log replication truyền gì và theo dõi một replica mới bắt đầu từ snapshot ra sao."
updated: 2026-11-05
translationKey: "database/replication-topologies-and-log-formats"
---

Một database có nhiều replica không tự làm các bản sao giống nhau. Mỗi lần ghi phải được đưa tới những nơi lưu cùng dữ liệu, theo một quy tắc đủ rõ để chúng áp dụng đúng thay đổi và xử lý node bị chậm hay mất kết nối. Thiết kế replication vì vậy cần trả lời ba câu hỏi: **node nào nhận write, write được chuyển bằng cách nào, và client được xác nhận ở mốc nào?**

Replica giữ bản sao của cùng một dataset để tăng khả năng phục vụ khi một node hỏng, đưa dữ liệu gần người dùng hơn hoặc chia tải đọc. Đây không phải sharding: sharding chia các phần dữ liệu khác nhau lên các node. Replication cũng không thay backup; một lần xóa nhầm được sao chép sang mọi replica vẫn là dữ liệu đã bị xóa. Bài [backup và mục tiêu phục hồi](../database-backups-and-recovery-objectives/) giải thích vì sao hai cơ chế này bảo vệ trước các sự cố khác nhau.

## Ai có quyền nhận ghi?

Có ba họ topology phổ biến. Chúng khác nhau trước hết ở nơi một thay đổi bắt đầu và cách những node khác biết về nó.

| Topology | Đường đi của write | Điều dễ làm hơn | Chi phí hoặc câu hỏi mới |
| --- | --- | --- | --- |
| **Single-leader** | Client ghi vào một leader; leader phát log cho follower. | Có một thứ tự thay đổi do leader đặt ra; follower có thể đọc nếu chấp nhận lag. | Leader là điểm điều phối ghi; khi leader hỏng cần phát hiện, chọn node mới và chặn quyền cũ. |
| **Multi-leader** | Nhiều leader nhận ghi độc lập, thường ở các vùng khác nhau, rồi gửi thay đổi cho nhau. | Ghi tại vùng gần client và tiếp tục ghi khi liên kết giữa vùng tạm ngắt. | Hai leader có thể sửa cùng dữ liệu; thứ tự message khác nhau có thể tạo conflict hoặc vi phạm thứ tự nhân quả. |
| **Leaderless** | Client hoặc coordinator gửi write tới nhiều replica; một ngưỡng ACK quyết định thành công. | Không cần chờ bầu một leader duy nhất; một replica chậm không nhất thiết chặn mọi request. | Cần biết những replica nào nhận bản nào, chọn version khi đọc và sửa bản sao bị bỏ lỡ. |

### Đừng đồng nhất Dynamo và DynamoDB

Trong chương này, **Dynamo-style** gọi một họ database leaderless được gợi cảm hứng từ thiết kế Dynamo nội bộ của Amazon. Bản Dynamo ban đầu chưa từng được phát hành ra ngoài Amazon. **DynamoDB** có tên gần giống nhưng theo sách dùng một kiến trúc khác: replication single-leader dựa trên Multi-Paxos. Riak, Cassandra và ScyllaDB là các ví dụ database mã nguồn mở theo hướng leaderless. Vì vậy, hãy nhìn vào cách sản phẩm nhận write, chọn replica và xác nhận quorum thay vì suy topology từ tên gọi.

Tên topology không tự cho biết database hứa mức consistency hay durability nào. Một topology có thể được triển khai với nhiều chính sách khác nhau; cần đọc phần xác nhận ghi, đọc replica và phục hồi của hệ thống cụ thể.

## Single-leader: một thứ tự chung, nhiều bản sao theo sau

Giả sử một đơn hàng đổi trạng thái từ “đang chuẩn bị” sang “đã gửi”. Client gửi write tới leader. Leader áp dụng thay đổi và phát thông tin để follower cập nhật theo cùng thứ tự. Follower không tự nhận write từ client; nếu client đọc từ follower trước khi log tới nơi, nó có thể vẫn thấy trạng thái cũ.

Ngay cả với một leader, “ghi thành công” còn phụ thuộc lúc nào leader trả lời. Replica có thể phản hồi theo các chính sách khác nhau:

| Mốc client nhận thành công | Hệ thống thường có thể làm tiếp | Rủi ro cần hiểu |
| --- | --- | --- |
| Leader xử lý write, chưa đợi follower | Trả lời nhanh và tiếp tục khi follower chậm | Nếu leader mất trước khi follower nhận log, write đã được ACK có thể không còn trên node được promote. |
| Chờ một follower xác nhận | Đảm bảo follower đó đã tới mốc mà cấu hình quy định | Khi follower không phản hồi, write có thể phải chờ hoặc báo lỗi; phải biết ACK có nghĩa là nhận, ghi log hay lưu bền. |
| Chờ một quorum | Một nhóm đủ lớn đã xác nhận theo giao thức | Có thể tăng latency và không tự bảo đảm mọi cấu hình đều đọc được bản mới ngay lập tức. |

**Synchronous** thường nói rằng leader chờ một hay nhiều follower xác nhận trước khi trả thành công; **asynchronous** nói rằng leader không chờ follower hoàn tất trước khi trả lời. Hai từ này chưa mô tả hết ACK thực sự xác nhận điều gì. Ví dụ, một hệ thống có thể chờ follower nhận log nhưng không nhất thiết chờ log được flush xuống thiết bị bền vững. Hãy xem định nghĩa trong tài liệu engine thay vì suy ra từ chữ “sync”.

Một cấu hình **semisynchronous** có thể chờ ít nhất một follower nhưng để các follower khác chạy bất đồng bộ. Khi follower đồng bộ không sẵn sàng, hệ thống có thể dừng nhận write, chọn follower khác hoặc chuyển sang chính sách khác—tùy cấu hình. Nếu toàn bộ replica đều bị buộc phải đồng bộ và một node không phản hồi, tính sẵn sàng ghi có thể giảm. Ngược lại, nếu leader ACK trước khi bản sao nào nhận log, failover có thể mất các write cuối. Bài [điều gì xảy ra khi database có nhiều node](../distributed-database-failures-and-consistency/) giải thích vì sao timeout sau write tạo ra kết quả chưa biết.

## Replication log truyền loại thông tin nào?

Follower cần đủ thông tin để tái tạo thay đổi. Một database có thể gửi lại câu lệnh, gửi log vật lý của storage engine, hoặc tạo một log logic mô tả các dòng dữ liệu đã đổi.

| Kiểu log | Follower nhận gì? | Lợi thế | Rủi ro hoặc giới hạn |
| --- | --- | --- | --- |
| **Statement-based** | Câu lệnh ghi, chẳng hạn INSERT hoặc UPDATE. | Gọn; dễ hình dung và giữ lại ý định ở mức SQL. | Cùng câu lệnh có thể tạo kết quả khác nếu gọi NOW(), RAND(), phụ thuộc thứ tự, trigger hay side effect không deterministic. |
| **Physical / WAL shipping** | Thông tin mức thấp về page, block hoặc byte thay đổi trong storage. | Follower có thể dựng lại cấu trúc vật lý tương ứng với leader. | Gắn chặt với layout và phiên bản engine; nâng cấp lệch phiên bản có thể bị hạn chế. |
| **Logical / row-based** | Các record mô tả dòng được insert, update hoặc delete, thường kèm mốc transaction. | Tách khỏi layout page nội bộ; thường dễ tương thích phiên bản hơn và có thể dùng cho CDC. | Phải nhận diện dòng cần đổi; schema và các thay đổi đồng thời vẫn cần quy tắc tương thích. |

Đây là các họ biểu diễn, không phải một chuẩn wire format duy nhất. Với log theo câu lệnh, followers phải chạy lệnh theo đúng thứ tự và cần kết quả deterministic; nếu statement dùng thời gian hiện tại, số ngẫu nhiên hoặc side effect, mỗi replica có thể tạo state khác nhau.

WAL vật lý được thiết kế trước hết để phục hồi storage engine. Vì log có thể mô tả thay đổi ở cấp page/byte, nó thường liên kết chặt với định dạng vật lý. Logical log ghi ở cấp dữ liệu giúp tách giao thức replication khỏi cấu trúc page. Chẳng hạn, MySQL có thể dùng binlog theo dòng bên cạnh WAL của InnoDB; PostgreSQL có thể giải mã WAL thành các sự kiện dòng cho logical replication. Khả năng tương thích cụ thể còn tùy phiên bản và cấu hình. Phần phục hồi bằng WAL được trình bày trong [bài WAL và recovery](../write-ahead-logging-and-recovery/).

Một cách giữ statement-based replication an toàn hơn là để leader thay lời gọi không deterministic như `NOW()` bằng giá trị cụ thể khi ghi log. Các follower khi đó chạy cùng câu lệnh với cùng đầu vào và cùng thứ tự. Ý tưởng này gần với **state machine replication**: nhiều node bắt đầu từ cùng state và xử lý cùng một chuỗi thao tác deterministic. Nhưng trigger, stored procedure và side effect khiến việc bảo đảm tính deterministic khó trong thực tế; vì vậy một số engine chuyển sang row-based log khi statement có thể cho kết quả khác nhau.

Với row-based log, một record `INSERT` mang giá trị mới của các cột; record `DELETE` cần định danh duy nhất dòng bị xóa, thường là primary key, hoặc phải ghi giá trị cũ nếu không có khóa; record `UPDATE` cần chỉ ra dòng nào đổi và giá trị mới của các cột đã đổi. Một transaction sửa nhiều dòng tạo nhiều row event rồi có record đánh dấu `COMMIT`. Follower cần giữ ranh giới đó để không công bố một phần transaction như thể toàn bộ transaction đã hoàn thành.

Mức trừu tượng của log cũng ảnh hưởng tới cách nâng cấp database. Physical WAL gắn với layout nội bộ nên leader và follower thường cần phiên bản tương thích; có thể không nâng từng node độc lập. Logical log tách sự kiện dữ liệu khỏi page layout và đôi khi có thể giữ backward compatibility: nâng follower trước, chuyển leader sang node đã nâng cấp, rồi nâng các node còn lại để giảm downtime. Đây chỉ là khả năng khi chính các phiên bản và cấu hình cụ thể hỗ trợ mixed-version replication; tên “logical” tự nó không bảo đảm điều đó. Vì record logic dễ đọc hơn cho consumer khác, engine cũng có thể xuất chúng để bắt thay đổi database (CDC), chẳng hạn sang kho phân tích hoặc index chuyên dụng; cách xây downstream pipeline nằm ngoài note này.

## Một replica mới bắt đầu từ snapshot nào?

Một follower mới không thể tùy tiện chép các file đang thay đổi của leader. Nếu mỗi file được đọc tại một thời điểm khác nhau, tập tin nhận được có thể không tạo thành một snapshot nhất quán. Cách an toàn hơn là ghép một snapshot nhất quán với vị trí chính xác trong replication log:

| Bước | Replica mới làm gì? | Vì sao cần bước này? |
| --- | --- | --- |
| 1. Chụp snapshot | Lấy một snapshot nhất quán của database tại mốc S. | Các bảng và index phải đại diện cho cùng một trạng thái logic. |
| 2. Ghi lại vị trí log | Gắn snapshot với LSN, binlog coordinate, GTID hoặc locator tương ứng của engine. | Biết log nào đã nằm trong snapshot và log nào cần phát lại. |
| 3. Chép snapshot | Truyền bản dữ liệu nền sang node mới. | Node có state ban đầu đủ lớn để bắt đầu theo kịp. |
| 4. Phát lại backlog | Đọc log bắt đầu đúng sau vị trí snapshot cho tới hiện tại. | Tái tạo các write phát sinh trong lúc snapshot được chép. |
| 5. Theo live stream | Tiếp tục nhận log mới từ leader hoặc topology đang dùng. | Node chuyển từ phục hồi sang replica đang hoạt động. |

Nếu replication log cần thiết đã bị xóa trước khi node bắt kịp, nó không thể phát lại phần còn thiếu từ một vị trí không còn tồn tại; thường phải khởi tạo lại bằng snapshot mới. Một follower vừa quay lại sau outage cũng có thể tạo tải catch-up lớn cho chính nó và leader. Bản sao và backup đôi khi dùng chung snapshot/log, nhưng retention và mục đích phục hồi phải được thiết kế rõ.

## Log cũng quyết định thứ tự thay đổi

Trong single-leader, leader đặt thứ tự và followers áp dụng log theo thứ tự ấy. Điều này giúp mỗi follower bắt đầu từ cùng lịch sử, miễn là nó nhận đủ log và áp dụng cùng semantics. Một replication stream có transaction nhiều dòng cũng cần giữ ranh giới commit để follower không để lộ một nửa thay đổi như thể toàn bộ transaction đã xong.

Khi nhiều leader nhận ghi độc lập, không tồn tại một thứ tự toàn cục tự nhiên giữa mọi thay đổi. Ví dụ A tạo một dòng khách hàng; sau khi thấy dòng đó, B cập nhật địa chỉ. Nhưng do các đường mạng có độ trễ khác nhau, replica C có thể nhận `UPDATE` từ B trước `INSERT` từ A. Khi áp dụng message theo thứ tự đến, C gặp một update cho dòng chưa tồn tại rồi mới thấy insert. Đây là vi phạm thứ tự nhân quả: update phụ thuộc vào insert nên mọi replica cần xử lý chúng theo quan hệ đó. **Concurrent write** không có nghĩa hai người phải bấm nút cùng một nano-giây; nghĩa là khi tạo write, không bên nào biết write còn lại đã xảy ra.

### Ghi từ nhiều vùng: nhanh tại chỗ, khó giữ một lịch sử chung

Với **single-leader giữa nhiều region**, mọi write vẫn phải đi tới region giữ leader. Người dùng ở xa có thể phải chờ một lượt mạng xuyên vùng trước khi write hoàn tất. Nếu region ấy mất kết nối, người dùng ở region khác không thể ghi cho tới khi leader được chuyển một cách an toàn.

Với **asynchronous multi-leader**, mỗi region có leader riêng; bên trong region có thể dùng replication leader–follower, còn các leader trao đổi change log với nhau. Người dùng thường ghi vào region gần nhất và không phải đợi round trip xuyên vùng. Nếu một region hoặc đường liên vùng tạm ngắt, các region còn kết nối vẫn có thể nhận write; khi kết nối trở lại, log tiếp tục được chuyển và các xung đột phải được xử lý. Cách này cải thiện độ trễ ghi tại chỗ và khả năng tiếp tục ghi trong một số lỗi mạng, nhưng người đọc ở nơi khác có thể thấy dữ liệu cũ, và mỗi leader có thể nhận một write mà khi ghép với write ở leader khác sẽ vi phạm invariant.

| Khía cạnh | Một leader cho mọi region | Nhiều leader bất đồng bộ |
| --- | --- | --- |
| Đường đi thông thường của write | Đi tới region của leader; có thể chịu độ trễ mạng xuyên vùng. | Được xử lý tại region gần client rồi mới truyền đi. |
| Mất liên kết liên vùng | Ghi ở region không tới được leader thường phải chờ hoặc thất bại. | Các region có thể tiếp tục ghi độc lập; chúng hội tụ sau khi kết nối lại nếu replication và xử lý conflict tiếp tục. |
| Thứ tự và invariant | Một leader đặt thứ tự write, nên dễ áp đặt một số ràng buộc toàn cục hơn. | Hai write riêng lẻ hợp lệ vẫn có thể cùng phá ràng buộc khi được áp dụng chung; đảm bảo consistency thường yếu hơn. |
| Vận hành | Failover cần chọn leader mới và tránh hai node cùng nhận ghi. | Cần xử lý write đồng thời, message đến lệch thứ tự và conflict sau khi các vùng trao đổi lại. |

Có thể cấu hình multi-leader đồng bộ, nhưng khi mỗi leader phải chờ peer xác nhận, một đứt gãy liên vùng có thể chặn write. Nếu node này chỉ chuyển tiếp mọi write sang node kia để chờ kết quả, mô hình đó thực chất vận hành như single-leader. Vì vậy, phần lớn lợi ích của multi-leader nói ở đây gắn với replication bất đồng bộ.

Đánh đổi consistency không chỉ là chuyện hiển thị dữ liệu cũ. Hai region có thể đồng thời trừ tiền từ cùng số dư hoặc cùng đăng ký một username: từng write nhìn riêng đều hợp lệ, nhưng kết hợp lại thì số dư âm hoặc tên không còn duy nhất. Nếu database phải giữ invariant như vậy, cần một nơi điều phối có thẩm quyền hoặc một giao thức phối hợp đủ mạnh; không thể giả định multi-leader tự giữ được ràng buộc chỉ vì mỗi node chạy transaction cục bộ.

Multi-leader ít phổ biến hơn single-leader và nhiều sản phẩm triển khai nó như một tính năng bổ sung, nên có thể có bẫy cấu hình hoặc tương tác khó thấy với auto-increment, trigger và integrity constraint. Hãy kiểm tra tài liệu đúng engine/phiên bản và thử các lỗi, conflict, constraint quan trọng trước khi dựa vào nó.

Một ứng dụng cần tiếp tục hoạt động khi thiết bị mất mạng có thể giữ một database cục bộ trên từng thiết bị. Điện thoại, laptop và các thiết bị khác đều có thể nhận read/write tại chỗ; khi mạng có lại, các thay đổi được đồng bộ bất đồng bộ giữa những bản sao. Đây là multi-leader ở quy mô thiết bị: mỗi bản có thể tạm đi theo lịch sử riêng, và độ trễ đồng bộ có thể kéo dài nhiều giờ hoặc nhiều ngày. Vì vậy, đọc từ hai thiết bị trong lúc chúng chưa bắt kịp có thể cho hai kết quả khác nhau.

Database replica chỉ là một phần của hệ thống. Trong mô hình sync engine, ứng dụng giữ dữ liệu bền trên thiết bị, gửi thay đổi khi trực tuyến, nhận thay đổi từ thiết bị khác rồi hợp nhất chúng vào bản cục bộ. Đọc và ghi tại chỗ thường phản hồi nhanh, đồng thời không phải chờ một lời gọi mạng; điều đó không có nghĩa quá trình đồng bộ luôn thành công hay xung đột tự biến mất. Ứng dụng offline-first cho phép tiếp tục làm việc khi mất mạng; local-first đặt mục tiêu rộng hơn là giữ ứng dụng hữu ích ngay cả khi dịch vụ trực tuyến của nhà cung cấp không còn. Hai tên gọi mô tả mục tiêu ở tầng ứng dụng, không phải một guarantee chung của mọi database.

Mô hình này phù hợp khi dữ liệu người dùng cần dùng có thể tải trước và giữ bền trên thiết bị. Nó không phù hợp nếu mỗi thiết bị phải sao toàn bộ một tập dữ liệu quá lớn, chẳng hạn catalog đầy đủ của một cửa hàng trực tuyến. Phần database cần xét ở đây là bản sao nào có thể nhận ghi, thay đổi truyền đi khi nào, độ trễ cho phép bao lâu và cách phiên bản hội tụ hoặc xung đột được xử lý. Giao diện đồng bộ, cập nhật UI và workflow cộng tác thuộc lớp ứng dụng; phần tiếp theo tập trung vào các cơ chế hòa giải xung đột.

Có thể tránh một số conflict bằng cách định tuyến mọi write của cùng một record tới một leader cố định. Nếu record đổi chủ, quá trình chuyển leader phải tránh để hai bên cùng nhận write trong lúc chuyển; nếu không, lợi ích tránh conflict biến mất đúng ở thời điểm bàn giao. Một ví dụ khác là cấp các miền ID không giao nhau cho từng leader—chẳng hạn leader A sinh số lẻ, B sinh số chẵn—để họ không tạo cùng ID. Cách chia miền này tránh trùng ID; nó không tự giải quyết hai write cập nhật cùng một record hay một invariant nghiệp vụ.

Các leader còn cần một đường chuyển tiếp log. Một số dạng thường gặp:

| Dạng chuyển tiếp | Thay đổi được truyền thế nào? | Điểm cần để ý khi có lỗi hoặc lệch thứ tự |
| --- | --- | --- |
| **Vòng** | Mỗi leader chuyển tiếp thay đổi sang leader kế tiếp tạo thành một vòng. | Node hoặc liên kết hỏng có thể làm gián đoạn đường truyền nếu hệ thống không định tuyến lại; hệ thống cũng phải nhận ra thay đổi đã thấy để không chuyển tiếp vô hạn. |
| **Hình sao** | Mọi leader khác chuyển thay đổi qua một leader trung tâm. | Nút trung tâm là mắt xích chuyển tiếp; nếu nó hỏng, việc truyền sang các vùng còn lại có thể bị chậm hoặc gián đoạn. |
| **Mọi nút tới mọi nút** | Mỗi leader gửi thay đổi trực tiếp cho các leader khác. | Không có một nút chuyển tiếp duy nhất, nhưng độ trễ mạng khác nhau có thể khiến replica nhận các thay đổi độc lập theo thứ tự khác nhau. |

Các dạng này quyết định đường đi của message replication; chúng không tự giải quyết xung đột write. Vì vậy, chọn tuyến truyền và chọn cách so sánh hoặc hợp nhất version là hai quyết định riêng.

Trong topology vòng hoặc hình sao, mỗi node cần chuyển tiếp những thay đổi nhận từ node khác. Log thường gắn ID của các node đã đi qua vào change; nếu node nhận thấy ID của chính nó trong đường đi, nó bỏ qua change đó thay vì phát lại mãi. Điều này ngăn vòng lặp nhưng không bảo đảm message đã tới mọi node. Vòng và hình sao cũng phụ thuộc vào các mắt xích chuyển tiếp của chúng; all-to-all có nhiều đường khác hơn nhưng phải gửi nhiều message hơn và vẫn có thể nhận các cập nhật theo thứ tự khác nhau.

Với ví dụ trên, replica C nhận update phụ thuộc trước insert là một lỗi thứ tự dù hai thao tác không concurrent. Timestamp đồng hồ tường không đủ để sửa nó: các replica có thể lệch giờ, và timestamp không cho biết update đã dựa trên insert. Cần bảo toàn quan hệ nhân quả trong log hoặc mang metadata nhân quả phù hợp; nhiều hệ multi-leader không làm tốt điều này nên phải kiểm tra đúng guarantee của engine.

Version hoặc metadata nhân quả giúp phân biệt thay đổi nào đến sau thay đổi nào, và thay đổi nào thực sự đồng thời. Timestamp đồng hồ tường không phải lúc nào cũng đủ để suy ra quan hệ này. Nếu hai write đồng thời sửa cùng một giá trị, topology cần chính sách phát hiện/xử lý conflict; chọn “timestamp lớn nhất thắng” có thể loại bỏ một write đã được báo thành công. Bài [replication, quorum và anti-entropy](../distributed-replication-quorums-and-anti-entropy/) đi sâu vào versions, merge, read repair và repair log.

Trong leaderless, mỗi replica có thể nhận một tập con write, nên một giá trị đọc được phụ thuộc replica nào đã nhận phiên bản nào. Quorum quy định cần bao nhiêu phản hồi, nhưng bản thân điều kiện quorum không tự giải quyết mọi write đồng thời, rebalancing hay clock skew. Các chi tiết đó cần xét cùng consistency contract và sẽ được nối tiếp trong bài về consistency model.

### Khi replica chậm: chờ ít phản hồi hơn, nhưng hiểu phần đánh đổi

Một database **single-leader** có thể trả lời đọc từ leader để tránh stale follower read, nhưng mọi đọc tranh cùng năng lực của leader. Nếu leader quá tải, tất cả client cùng chờ; nếu leader hỏng, phải phát hiện lỗi rồi hoàn tất failover trước khi đường ghi ổn định. Đọc từ follower giúp chia tải nhưng chỉ an toàn theo freshness contract mà cấu hình thật sự cung cấp.

Trong leaderless, client hoặc coordinator gửi request song song tới replica rồi chờ `R` phản hồi. Nếu một node chậm nhưng các node khác vẫn đủ trả lời, hệ thống có thể dùng `R` phản hồi nhanh nhất. Chọn kết quả nhanh nhất theo cách này thường gọi là **request hedging**; nó giúp giảm đuôi trễ khi node chỉ chậm bất thường (**gray failure**) mà chưa hẳn chết. Đổi lại, quorum lớn hơn có thể phải chờ lâu hơn và cần nhiều node cùng sẵn sàng. Tăng `W` cũng tăng số ACK cần có trước khi write xong.

Leaderless không phải miễn phí khi node trở lại: replay hints làm tăng tải đúng lúc cụm có thể đang quá tải. Partition lớn đến mức không còn đủ replica cho `R` hoặc `W` thì request vẫn có thể lỗi. **Sloppy quorum** cho phép ghi tạm ở node ngoài tập tự nhiên để tiếp tục nhận write, nhưng lần đọc theo tập replica chính chưa chắc thấy bản đó cho tới khi handoff hoàn tất. Multi-leader đôi khi chịu đứt mạng tốt hơn nếu client vẫn liên lạc được leader gần mình; đổi lại, write liên vùng chạy nền nên dữ liệu ở vùng khác có thể cũ.

### Leaderless ở nhiều vùng: quorum được tính ở đâu?

Một client có thể gửi write tới coordinator trong vùng gần nó. Coordinator fan-out tới các replica trong vùng đó và một replica ở mỗi vùng khác; replica nhận ở vùng xa chuyển tiếp tiếp cho những node cùng vùng. Chính sách consistency quyết định phải chờ quorum toàn cụm hay chỉ quorum cục bộ. Chờ các vùng xa giúp read có cơ hội thấy write mới hơn trên phạm vi toàn hệ thống nhưng phải chịu round-trip liên vùng. Chỉ chờ local quorum giảm latency, song write mới có thể chưa tới vùng khác nên lần đọc ở đó dễ trả dữ liệu cũ hơn. Trong cách bố trí được mô tả ở đây, `N` có thể đếm replica của key bên trong một vùng; đừng nhầm local quorum với một quorum bao phủ toàn bộ database đa vùng. Tên consistency level và bảo đảm cụ thể vẫn tùy engine.

## Tóm lược: bản sao giải quyết nhiều nhu cầu, đồng thời tạo thêm quy tắc

Database giữ replica vì nhiều lý do: tiếp tục phục vụ khi máy hoặc vùng gặp sự cố, giữ thêm bản dữ liệu trước lỗi phần cứng, cho phép ghi cục bộ khi mạng bị ngắt, đặt dữ liệu gần người dùng và chia tải đọc. Các mục tiêu đó không tự đến cùng nhau. Mỗi bản sao là thêm một lịch sử cần cập nhật, vì vậy hệ thống phải tính đến độ trễ mạng, node tạm vắng mặt, ghi đồng thời và lỗi khó nhận ra như hỏng dữ liệu im lặng.

Ba cách tổ chức chính đặt write ở ba nơi khác nhau: single-leader gom ghi về một leader; multi-leader cho nhiều nơi nhận ghi; leaderless gửi write và read tới nhiều replica để phát hiện hoặc sửa bản cũ. Replication cũng có thể đồng bộ hoặc bất đồng bộ: đồng bộ đổi thêm thời gian chờ để có xác nhận theo mốc đã chọn, còn bất đồng bộ có đường ghi nhanh hơn nhưng có thể mất các write gần nhất khi leader lỗi và follower đang chậm.

Vì follower có thể trả dữ liệu cũ, session có thể cần **read-your-writes**, **monotonic reads** và **consistent-prefix reads**. Với nhiều leader hoặc leaderless, hệ thống cần metadata để nhận ra write nào có quan hệ nhân quả và write nào đồng thời, sau đó áp dụng chính sách như LWW, xử lý thủ công hoặc kiểu dữ liệu merge được như CRDT. Các chính sách đó có giới hạn khác nhau và không tự giữ mọi quy tắc nghiệp vụ. Phần trên giả định mỗi replica chứa toàn bộ database; khi dữ liệu không còn phù hợp với một node, sharding giải quyết bài toán chia tập dữ liệu và tạo ra ranh giới transaction mới.

## Tự kiểm tra

**Một follower mới có thể bắt đầu từ snapshot tùy ý rồi xin mọi log còn lại không?** Không. Snapshot cần một điểm nhất quán và locator chính xác trong log. Nếu log đó không còn được giữ, cần snapshot mới hoặc một quy trình khởi tạo tương đương của engine.

**Leader trả COMMIT trước khi follower nhận log. Điều gì có thể xảy ra nếu leader hỏng ngay sau đó?** Một follower được promote có thể thiếu write vừa được ACK. Hậu quả phụ thuộc log đã được gửi tới node nào, vị trí replication và chính sách failover.

**Hai leader nhận update cùng một dòng nhưng message tới replica theo thứ tự khác nhau. Có thể chọn timestamp lớn hơn rồi coi như mọi vấn đề đã hết không?** Không. Đồng hồ có thể lệch, hai update có thể concurrent, và chính sách “last write wins” có thể bỏ một thay đổi. Cần biết conflict semantics và dữ liệu nào có thể merge an toàn.

Đã đối chiếu *Designing Data-Intensive Applications*, bản 2, Chương 6, PDF pp.221–232 về topology single-leader, xác nhận đồng bộ/bất đồng bộ, snapshot, catch-up và replication logs; pp.240–248 về multi-leader, luồng chuyển tiếp, tránh conflict, thứ tự nhân quả và xung đột; pp.253–260 về leaderless replication, version, repair, quorum, performance và multi-region trade-offs; pp.267–268 về tổng kết. Chương 13, “Composing Data Storage Technologies,” PDF p.571, nhắc replication log là cơ chế giữ bản sao database theo kịp leader. Bài kế tiếp phân tích replication lag, session guarantees và failover.


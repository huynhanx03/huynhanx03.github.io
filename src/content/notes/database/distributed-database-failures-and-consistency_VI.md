---
title: "Điều gì thay đổi khi database có nhiều node?"
category: "Database"
description: "Theo dõi một lần ghi bị timeout để hiểu lỗi một phần, failure detector, tính bền vững và hành vi đọc phụ thuộc vào giả định nào."
updated: 2026-10-27
translationKey: "database/distributed-database-failures-and-consistency"
---

Ứng dụng gửi yêu cầu đổi trạng thái đơn hàng sang database. Một lúc sau, client báo timeout. Vậy đơn hàng đã đổi chưa? Có thể request chưa tới nơi, đang nằm trong hàng đợi, database đã ghi xong nhưng phản hồi bị mất, hoặc node vẫn sống nhưng quá chậm. Ở hệ thống một máy, nhiều bước nằm trong cùng một tiến trình nên ta thường quan sát được lỗi trực tiếp. Khi dữ liệu và xử lý nằm trên nhiều node, một phần có thể tiếp tục chạy trong khi phần khác đã mất liên lạc.

## Một timeout có thể che nhiều kết quả

Hãy theo một lần ghi. Database có thể ghi log trước khi trả kết quả, nhưng chính sách commit cụ thể quyết định cần chờ tới mốc nào: ghi vào log trong bộ nhớ, flush xuống thiết bị bền vững, hay chờ một hay nhiều replica. Hai diễn biến dưới đây minh họa vì sao client có thể quan sát cùng một timeout dù trạng thái database khác nhau.

| Mốc | Request chưa tới hoặc còn đang chờ | Transaction đã commit nhưng phản hồi mất |
| --- | --- | --- |
| 1 | Ứng dụng gửi UPDATE trạng thái đơn hàng; request bị mất hoặc chậm trên đường đi. | Ứng dụng gửi cùng request và database bắt đầu xử lý. |
| 2 | Database chưa nhận được request, hoặc request chưa thoát khỏi queue. | Database áp dụng thay đổi và chờ các mốc mà chính sách commit yêu cầu: log bền vững, replica, hoặc cả hai. |
| 3 | Client chưa nhận response trước deadline. | Database trả kết quả COMMIT, nhưng response bị mất hoặc đến trễ. |
| 4 | Client hết thời gian chờ; chưa biết request có được xử lý hay không. | Client cũng hết thời gian chờ; thay đổi đã commit nhưng client chưa biết kết quả. |

Các mốc log/replica trong cột thứ hai là ví dụ phụ thuộc cấu hình; không phải mọi database đều chờ cùng một thứ tự hay cùng một số replica.

Timeout chỉ nói client chưa nhận được phản hồi trong khoảng thời gian đã chọn. Nó không chứng minh request chưa tới, transaction đã hủy, hay node đã chết. Nếu client gửi lệnh hủy sau timeout, lệnh hủy cũng phải đi qua mạng và có thể đến sau khi transaction đã commit.

| Điều có thể đã xảy ra | Điều client quan sát | Điều chưa thể kết luận |
| --- | --- | --- |
| Request bị mất trước khi tới database | Không có response | Transaction chưa bắt đầu hay đã có lần gửi khác |
| Request tới nhưng đang chờ trong queue hoặc node tạm dừng | Không có response đúng hạn | Node đã crash |
| Transaction commit xong, response bị mất | Không có response | Ghi chưa xảy ra |
| Link lỗi theo một chiều | Một bên thấy bên kia im lặng | Cả hai bên đều mất liên lạc |

Vì thế một kết quả ghi có thể rơi vào trạng thái **chưa biết đối với client**. Đây là một trạng thái thật của giao thức, không chỉ là cách nói thiếu chắc chắn. Nếu tự gửi lại một thao tác cộng số dư, lần đầu có thể đã commit và lần hai làm số dư tăng thêm lần nữa. Thiết kế idempotency key và lưu kết quả xử lý được học kỹ hơn trong [bài về retry và idempotency](../transaction-retries-and-idempotency/).

## Lỗi node và lỗi đường truyền trông giống nhau từ xa

Một lần không nhận phản hồi có thể bắt nguồn từ nhiều chỗ trên đường đi: client, link mạng, hàng đợi ở node, process database, thiết bị lưu trữ hoặc đường phản hồi. Node có thể crash, bị dừng tạm thời bởi hệ điều hành hay máy ảo, quá tải, hoặc chỉ đang xử lý chậm. Mạng có thể làm rơi request, giữ nó trong queue, làm mất response, hoặc chỉ hỏng theo một chiều. Những trường hợp này khác nhau về nguyên nhân nhưng cùng tạo ra một quan sát: client chưa thấy kết quả.

Hai nhóm lỗi thường được gọi chung là **partial failure**: một phần hệ thống còn hoạt động trong khi một phần khác không thể làm việc hoặc không thể trao đổi với nó. Các node không nhất thiết có cùng góc nhìn. A có thể gửi được cho B nhưng không nhận được phản hồi; C vẫn có thể trao đổi bình thường với B.

Đừng nhầm **network partition** với shard/partition dữ liệu. Network partition là sự cố khiến các nhóm node không trao đổi được với nhau; shard là cách chia dữ liệu. Một sự cố mạng có thể cắt giữa các shard hoặc giữa replica, nhưng hai khái niệm không đồng nghĩa.

Replica cũng không làm mọi lỗi trở nên độc lập. Hai bản sao có thể cùng bị ảnh hưởng bởi mất điện ở một vùng, lỗi cấu hình được triển khai đồng loạt, phiên bản phần mềm có cùng bug, hoặc một dịch vụ mạng dùng chung. Replication giúp chịu một số lỗi node riêng lẻ; lợi ích phụ thuộc vào các failure domain thật sự độc lập và cách database xác nhận ghi. Không có gì trong chữ “replica” tự đảm bảo một bản ghi đã được bảo vệ khỏi mọi sự cố.

Replication cũng có thể sao chép nội dung sai rất nhanh. Nếu một lỗi phần mềm tạo ra giá trị sai nhưng vẫn hợp lệ về cấu trúc, mọi replica có thể cùng lưu nó. Checksum giúp phát hiện một số dạng hỏng byte; validation có thể kiểm tra định dạng và invariant đã biết, nhưng không tự chứng minh dữ liệu đúng với nghiệp vụ.

## Failure detector chỉ đưa ra mức nghi ngờ

Node thường gửi ping hoặc heartbeat định kỳ. Nếu không có trả lời trước deadline, một **failure detector** đánh dấu node là suspect để giao thức có thể phản ứng. Nhưng một detector chỉ quan sát message và thời gian; nó không nhìn thấy process ở máy xa.

Timeout ngắn giúp hệ thống phản ứng sớm nhưng dễ nghi nhầm node còn sống khi có jitter, pause hoặc tải cao. Timeout dài giảm một số nghi ngờ nhầm nhưng làm failover chậm hơn. Detector dạng phi-accrual biểu diễn mức độ bất thường của khoảng im lặng theo nhịp heartbeat từng quan sát; ngưỡng φ vẫn là lựa chọn vận hành, không phải chứng nhận node đã chết. Gossip có thể đưa thêm góc nhìn từ peer khác, nhưng trạng thái lan dần nên các node có thể tạm thời bất đồng.

Một lỗi tường minh như máy đích từ chối kết nối có thể cho thêm bằng chứng về process hoặc port. Nó vẫn không nhất thiết cho biết một transaction trước đó đã commit chưa. Bài [failure detection và leader election](../distributed-failure-detection-and-election/) giải thích sâu hơn cách từ suspicion đi tới hành động; nghi ngờ một leader chưa tự cấp quyền ghi cho leader mới.

## TCP giao byte, không xác nhận transaction

TCP sắp xếp và truyền lại byte trong một kết nối để ứng dụng nhận được một luồng byte theo thứ tự. Điều đó không đồng nghĩa một lệnh SQL được xử lý đúng một lần. ACK của TCP cho biết kernel phía nhận đã nhận byte; process có thể chưa đọc, chưa xử lý hoặc đã dừng trước khi commit. Khi kết nối lỗi, client cũng không biết chính xác database đã xử lý tới đâu. Nếu ứng dụng mở kết nối mới rồi gửi lại cùng lệnh, thao tác logic có thể bị lặp.

Vì vậy cần hỏi ACK đang xác nhận tầng nào:

- Byte đã được transport nhận?
- Request đã vào hàng đợi hay handler?
- Transaction đã commit trong database?
- Commit đã qua mốc durability nào?
- Có bao nhiêu replica đã áp dụng hoặc lưu bền?

Mỗi câu trả lời là một hợp đồng khác nhau. Chi tiết về delivery, retry, ACK và unknown outcome có trong [bài network link và semantics gửi message](../distributed-time-links-and-delivery/). Các chính sách cụ thể của một engine còn phụ thuộc cấu hình replication và durability; các bài tiếp theo sẽ lần lượt phân tích chúng.

## Mọi bảo đảm đều dựa trên mô hình lỗi

Một **failure model** nói rõ giao thức cần chịu được kiểu lỗi nào. Nó định hình lời hứa có thể đưa ra:

| Mô hình | Điều có thể xảy ra | Câu hỏi thiết kế |
| --- | --- | --- |
| **Crash-stop** | Process dừng và không tiếp tục instance hiện tại của thuật toán | Các process còn lại có thể hoàn tất instance này mà không có node đó không? |
| **Crash-recovery** | Process dừng rồi chạy lại, mang theo phần state đã lưu bền | Nó nhớ quyết định nào đã ghi, và bắt kịp phần còn thiếu ra sao? |
| **Omission** | Một bước hoặc message không được thực hiện/quan sát thấy; link có thể mất theo một chiều | Những node nào đã thấy request, response hoặc ACK? |
| **Arbitrary/Byzantine** | Process vẫn chạy nhưng có thể vi phạm giao thức hoặc gửi giá trị mâu thuẫn | Hệ thống có cần chịu bug/đối thủ cố ý, hay chỉ giả định crash và mất message? |

Crash-recovery không chỉ là crash-stop rồi bật lại. Nếu node phục hồi từ state cũ, protocol phải biết state nào đã lưu bền, state nào chỉ còn trong RAM và cách bắt kịp mà không quên quyết định đã commit. Còn omission không luôn là do gói tin biến mất: node chậm, queue đầy hay process tạm dừng cũng có thể khiến kết quả không tới đúng lúc. Trong vận hành, một node **fail-slow** còn khó nhận ra hơn: nó vẫn phản hồi nhưng chậm đến mức làm queue và deadline của cả cụm xấu đi.

### Replica Byzantine nằm ngoài giả định crash thông thường

Nếu một replica chỉ dừng, protocol có thể coi nó là crash; nếu nó mất message, protocol xử lý omission. Nhưng một replica Byzantine vẫn tham gia và có thể báo hai giá trị khác nhau cho hai peer, nói dối về dữ liệu đã lưu hoặc gửi fencing token giả. Quorum chịu được node crash không tự chịu được node cố ý hoặc tùy ý nói sai.

Phần lớn hệ thống database thông thường tập trung vào lỗi crash, phục hồi và liên lạc; chúng giả định server trung thực khi vẫn chạy giao thức. Byzantine fault-tolerant protocol đặt thêm giả định về xác thực và số node có thể bị kiểm soát. Nhiều giao thức cổ điển cần hơn hai phần ba replica trung thực, nên phải giữ tối thiểu `3f + 1` replica để chịu `f` replica Byzantine. Việc thêm các pha trao đổi làm giao thức đắt và phức tạp hơn; bật TLS hay checksum không biến cluster crash-tolerant thành Byzantine-tolerant. TLS xác thực đường kết nối, còn checksum phát hiện một số hỏng byte; cả hai không chứng minh replica đã xác thực đang báo sự thật.

Vì vậy cần hỏi đúng đối tượng bị coi là không đáng tin. Một database nội bộ thường xác thực và kiểm tra input từ client, nhưng vẫn giả định các server của mình tuân protocol. Nếu chính các node lưu dữ liệu có thể bị chiếm quyền hoặc thuộc nhiều bên không tin nhau, cần đánh giá thiết kế Byzantine fault-tolerant thay vì suy ra bảo đảm đó từ replication hoặc majority quorum.

Cũng cần nói rõ giả định về thời gian. Mô hình bất đồng bộ không đặt giới hạn trên đáng tin cậy cho thời gian message hoặc process xử lý; một response rất trễ không khác gì response chưa tới. Môi trường đồng bộ giả định có giới hạn đó. Hệ thống thực tế thường chọn timeout dựa trên quan sát và điều kiện vận hành, chứ p99 trong quá khứ không phải chứng minh rằng lần tới chắc chắn sẽ nhanh hơn.

**Safety** mô tả điều không được phép xảy ra; chẳng hạn hai giao dịch cùng bán món hàng cuối khi nghiệp vụ chỉ cho phép bán một. **Liveness** mô tả hệ thống cuối cùng có tiến triển; chẳng hạn request hợp lệ nhận kết quả nếu đủ điều kiện hoạt động. Một cơ chế có thể cải thiện liveness bằng cách loại node đang bị nghi, nhưng nếu nghi nhầm thì lại tạo partition mới hoặc hai nhóm cùng hành động. Vì vậy protocol cần xác định giả định, quyền quyết định và cách bảo vệ safety; timeout tự nó không làm được việc đó. Kết quả FLP và giả định tiến triển của consensus được đi sâu ở các bài về [consensus](../distributed-consensus-algorithms/) và [các protocol failure trace](../consensus-protocol-failure-traces/).

## Cần định nghĩa database hứa gì khi chỉ một phần còn chạy

Khi một cụm bị chia cắt, “database vẫn up” chưa đủ để mô tả hành vi. Cần hỏi theo từng loại thao tác:

| Lời hứa cần chốt | Câu hỏi nên trả lời |
| --- | --- |
| **Availability** | Nhóm node nào tiếp tục nhận request? Node không liên lạc được với phần còn lại sẽ từ chối, hay vẫn cho ghi theo một chính sách cụ thể? |
| **Durability** | Khi client nhận COMMIT, sự cố nào mà dữ liệu đã xác nhận vẫn phải sống sót? Mốc local log, replica hay quorum nào được chờ? |
| **Read behavior** | Đọc từ node nào, có thể thấy bản cũ không, và sau khi chính client vừa ghi thì cần bảo đảm gì? |

Đây là các yêu cầu khác nhau. Hệ thống có thể tiếp tục trả lời một số request mà không cho mọi phía nhận ghi; có thể nhận ghi nhưng chỉ xác nhận sau khi thêm replica lưu bền; hoặc trả lời đọc từ bản sao đang trễ. Cụ thể chọn thế nào tùy engine, topology, cấu hình và hợp đồng consistency. [Bài replication](../replication-consistency-and-anti-entropy/) đi vào cách bản sao nhận thay đổi; [bài consistency model](../distributed-consistency-models/) sẽ phân tích các mức đọc/ghi và giới hạn khi có partition.

## Quá tải có thể biến một lỗi thành lỗi toàn cụm

Giả sử một node chậm xử lý truy vấn. Queue của nó dài ra, response trễ, client timeout rồi retry. Retry làm node chậm nhận thêm việc; failover có thể dồn tải sang những node còn lại. Khi node chậm quay lại, replication catch-up tranh CPU, mạng và storage với truy vấn mới. Một phản ứng được thiết kế để giúp phục hồi có thể làm sự cố lan rộng thành **cascading failure** hoặc recovery storm.

Một số hàng rào ngăn khuếch đại tải:

- Giới hạn concurrency và queue để node không nhận thêm lượng việc không thể xử lý đúng hạn.
- Propagate deadline; retry có giới hạn, exponential backoff và jitter để client không đồng loạt gửi lại.
- Dùng load shedding khi không thể hoàn tất kịp; trả lỗi có kiểm soát còn tốt hơn giữ request vô hạn.
- Tạm ngừng gọi dependency đang lỗi bằng circuit breaker để nó có thời gian hồi phục; cơ chế này không sửa dữ liệu hay bảo đảm lần gọi trước đã thất bại.
- Throttle replication catch-up để dành capacity cho traffic đang chạy.
- Không loại node khỏi cụm chỉ vì một timeout đơn lẻ; protocol cần thêm điều kiện và quyền quyết định thích hợp.

Các hàng rào này không chứng minh một request trước đó thất bại, không sửa dữ liệu đã sai và không tạo capacity nếu workload quá tải lâu dài. Retry vẫn cần an toàn theo semantics của thao tác.

## Kiểm tra cả lúc hỏng lẫn lúc hồi phục

Chỉ tắt một process chưa mô phỏng được các lỗi hay gây nhầm lẫn nhất. Một bài diễn tập nên thử request bị trễ hoặc mất, response mất sau commit, partition một chiều, process pause, queue tăng, một failure domain chung gặp sự cố và replica trở lại sau thời gian dài. Sau mỗi tình huống, kiểm tra invariant dữ liệu, node nào được phép ghi, client nhận trạng thái gì, và hệ thống bắt kịp ra sao.

Kiểm thử thành công không phải chỉ là service còn trả lời ping. Cần xác nhận đường phục hồi kết thúc, dữ liệu đã ACK có sống sót theo hợp đồng không, và việc catch-up không tiếp tục làm sập các node còn khỏe. *Database Internals* khuyến nghị chủ động tạo network partition, latency, lỗi filesystem và tốc độ xử lý khác nhau; các tool minh họa trong sách là ví dụ theo thời điểm xuất bản, không phải danh sách công cụ bắt buộc hiện nay.

## Ghép các lỗi thành một hợp đồng database

Chương này không đưa ra một timeout hay quorum dùng được cho mọi cụm. Nó cho ta cách đọc lời hứa của database qua các giả định:

1. Mạng có thể mất, giữ hoặc trì hoãn message; process có thể tạm dừng; wall clock có thể lệch hoặc nhảy; disk có thể không giữ được state như protocol kỳ vọng. Vì vậy một request im lặng không cho biết kết quả từ xa.
2. Timeout, đồng hồ và heartbeat là quan sát để bắt đầu phản ứng. Chúng không tự quyết định node nào có quyền ghi; election, quorum và protocol commit mới xác định quyền đó.
3. Cần nêu rõ kiểu lỗi được chịu, điều kiện để safety luôn giữ, điều kiện để liveness tiếp tục, và mốc nào một COMMIT hứa dữ liệu đã sống sót.
4. Kiểm tra cả đường lỗi lẫn đường phục hồi. Replica quay lại, log cũ được phát lại hoặc queue catch-up quá lớn đều có thể làm lộ lỗi mà bài kiểm thử chỉ tắt process không thấy.

Nếu một database đơn đáp ứng workload và mục tiêu phục hồi, thêm node phân tán sẽ tạo thêm đường mạng, state và giả định phải giữ đúng. Distributed design có ích khi lợi ích về khả năng chịu lỗi, dung lượng hoặc vị trí dữ liệu xứng đáng với phần phức tạp ấy; bản thân số lượng node không phải một bảo đảm.

## Tự kiểm tra

**Client timeout sau khi gửi UPDATE, có nên kết luận transaction rollback?** Chưa. Request có thể chưa tới, còn đang chạy, hoặc đã commit nhưng response bị mất. Cần thiết kế retry/idempotency theo đúng hợp đồng database.

**Ping của A tới B timeout nhưng C vẫn nhận heartbeat từ B. B có chết không?** Chưa thể kết luận. Có thể lỗi nằm trên link A–B hoặc A và C đang có góc nhìn khác nhau. Detector tạo suspicion; protocol quyết định hành động tiếp theo.

**Nếu muốn cụm vẫn nhận ghi khi bị chia mạng, điều gì phải được xác định trước?** Nhóm nào có quyền ghi, client chờ mốc durability nào, và hai phía tránh tạo kết quả mâu thuẫn ra sao. Các chi tiết đó thuộc replication, consistency và consensus — không được quyết định chỉ bằng cách rút ngắn timeout.

Đã đối chiếu *Designing Data-Intensive Applications*, bản 2, Chương 9, PDF pp.370–381, 395–411 và 412–413 (số trang in 346–357, 371–387), cùng *Database Internals*, Chương 8 PDF pp.289–294 và Chương 9 pp.308–324. Bài kế tiếp tiếp tục từ nền tảng này sang cách các replica sao chép và xác nhận dữ liệu.

---
title: "Tooling và triển khai hệ thống hướng sự kiện"
category: "Messaging"
tags: ["event-driven", "kafka", "schema-evolution", "deployment", "platform-engineering"]
description: "Thiết kế công cụ tự phục vụ cho nền tảng event và chọn cách triển khai producer, consumer, stateful service mà vẫn giữ quyền sở hữu, khả năng khôi phục và hợp đồng dữ liệu."
updated: 2026-11-07
translationKey: "messaging/event-platform-tooling-and-deployment"
draft: false
---

Một nhóm vừa thêm trường `currency` vào event `PaymentCaptured`. Producer mới ghi trường này, nhưng một số consumer vẫn chạy phiên bản cũ. Cùng lúc đó, đội vận hành cần biết topic thuộc về ai, ai được ghi dữ liệu, consumer nào đang tụt lại và nếu lần triển khai thất bại thì có thể quay về trạng thái nào.

Đây là hai mặt của cùng một hệ thống. Tooling giúp nhiều đội tạo và vận hành luồng dữ liệu mà không phải xin phép thủ công cho từng thao tác. Deployment đưa phiên bản ứng dụng mới vào một topology đang có dữ liệu, state và các service khác cùng chạy. Nếu chỉ tự động hóa lệnh deploy mà không quản lý quyền sở hữu, schema, replay và rollback, ta chỉ làm một thay đổi nguy hiểm xảy ra nhanh hơn.

Bài này ghép hai câu hỏi đó thành một mạch: xây nền tảng tự phục vụ có kiểm soát, nhìn được topology, rồi triển khai một thay đổi từ producer đến consumer theo thứ tự an toàn. Các lệnh và ví dụ sản phẩm trong sách phản ánh thời điểm xuất bản; khi áp dụng vào Kafka hoặc dịch vụ managed hiện nay, cần kiểm tra hành vi theo phiên bản và nhà cung cấp.

## 1. Tooling biến quy trình lặp lại thành đường đi có kiểm soát

Trong một nền tảng nhỏ, kỹ sư có thể tự tạo topic, cấp quyền và chạy service. Khi có hàng chục đội, cách làm này tạo ra những quy trình khác nhau: tên topic không nhất quán, thiếu owner, quyền được cấp rộng, hoặc không ai biết có thể xóa stream nào.

Tooling hỗ trợ nên đóng gói các thao tác lặp lại thành đường đi dễ dùng và có dấu vết: tạo stream theo chuẩn, đăng ký schema, xin quyền, cấu hình quota, triển khai workload và dọn tài nguyên. Mục tiêu không phải thêm một cổng phê duyệt cho mọi việc. Mục tiêu là để một đội tự làm việc trong ranh giới được biết trước, còn các ngoại lệ có người chịu trách nhiệm xem xét.

Một giao diện thuận tiện chỉ có giá trị khi quy trình phía sau giữ được invariant. Nút “tạo topic” cần biết owner, partition, retention, replication và quyền ghi; nếu chỉ chạy lệnh tạo topic, nó không giải quyết được bài toán vận hành.

Sách lưu ý rằng công cụ mã nguồn mở miễn phí để quản lý microservice hướng sự kiện còn hạn chế ở thời điểm viết; nhiều nền tảng được các công ty tự xây. Đây là những năng lực cần có, không phải danh sách sản phẩm bắt buộc. Tổ chức nên chọn công cụ phù hợp với cách vận hành của mình, ưu tiên giải pháp mở khi đáp ứng nhu cầu và đóng góp lại khi có thể.

## 2. Quyền sở hữu phải nối service, stream và đội phụ trách

Một service có thể đọc nhiều stream và ghi nhiều stream. Mỗi stream cần một owner chịu trách nhiệm về ý nghĩa dữ liệu, schema, thời hạn lưu, người tiêu thụ và việc ngừng sử dụng. Owner của topic không nhất thiết là đội vận hành broker; họ là đội có thể trả lời dữ liệu này biểu diễn điều gì và thay đổi nó ra sao.

Công cụ có thể ghi nhận ánh xạ `service → team`, `service → input/output stream` và người liên hệ. Thông tin này giúp xử lý sự cố, duyệt quyền và tìm đường truyền dữ liệu. Nó cũng giúp phát hiện service hoặc stream mồ côi khi chủ sở hữu rời nhóm hay workload đã ngừng chạy.

Không nên nhầm bản ghi owner với quyền sở hữu độc quyền về mặt kỹ thuật. ACL có thể cho biết principal nào được đọc hoặc ghi, nhưng không chứng minh cấu hình đó còn đúng với kiến trúc. Cần có cả metadata do đội khai báo lẫn quan sát từ hoạt động thực tế, rồi đối chiếu khi chúng không khớp.

## 3. Tạo stream là quyết định về khả năng xử lý và lịch sử dữ liệu

Một topic không chỉ là tên. Số partition ảnh hưởng khả năng song song và cách key được phân phối; replication factor ảnh hưởng mức dự phòng bản sao; retention quyết định cửa sổ mà consumer còn có thể đọc lại lịch sử. Thay đổi một trong các thuộc tính này có thể ảnh hưởng nhiều consumer cùng lúc.

Quy trình tự phục vụ nên yêu cầu đội khai báo mục đích, owner, key, dung lượng hoặc tốc độ dự kiến, thời hạn lưu và nhu cầu khôi phục. Sau đó nền tảng có thể đặt cấu hình mặc định an toàn, báo khi yêu cầu vượt ngưỡng và ghi lại thay đổi. Mặc định giúp giảm sai sót, nhưng không thay cho việc xem xét yêu cầu đặc biệt như dữ liệu pháp lý, lưu trữ lâu hoặc lưu lượng đột biến.

Các thuộc tính nên đi theo giá trị và rủi ro của dữ liệu. Một stream chứa thông tin nhạy cảm, không được phép mất có thể cần retention rất dài và replication cao. Ngược lại, stream cập nhật tần suất lớn nhưng từng bản ghi ít quan trọng có thể cần nhiều partition, retention ngắn và mức replication thấp hơn. Đây là hai đầu của một quyết định thiết kế, không phải hai profile nên áp mặc định cho mọi topic.

Tăng partition có thể làm thay đổi cách key được gán partition, tùy thuật toán partitioner và số partition. Consumer group cũng có thể cần thêm instance để tận dụng song song. Vì vậy, “tăng partition” là thay đổi hợp đồng vận hành; không nên xem nó là chỉnh số vô hại sau khi topic đã có dữ liệu và consumer.

## 4. Metadata giúp người đọc hiểu dữ liệu trước khi dùng

Một catalog nên lưu ít nhất tên dễ hiểu, mô tả sự kiện, owner, đội phụ trách, namespace, phân loại nhạy cảm, mục đích, thời hạn giữ và trạng thái vòng đời. Nhãn như `contains-pii` hoặc `financial` giúp đội tìm ra stream cần xử lý đặc biệt; chúng không tự mã hóa dữ liệu hay hạn chế truy cập. Namespace có thể giúp catalog chỉ hiện các stream trong bounded context mà người dùng được phép khám phá.

Metadata có thể được gắn khi tạo topic và cập nhật khi hợp đồng đổi; thường chỉ đội sở hữu quyền phát dữ liệu mới được sửa nhãn để tránh đội khác đổi ý nghĩa ownership. Nếu trường nhạy cảm xuất hiện trong event nhưng nhãn không được cập nhật, catalog tạo cảm giác an toàn giả. Vì thế, thay đổi schema có thể kích hoạt kiểm tra metadata và nhắc owner rà lại phân loại. Khi một stream bị thay thế, nhãn `deprecated` có thể cho hệ thống biết chỉ consumer cũ được tiếp tục dùng; consumer mới nên được hướng sang stream mới. Khi không còn consumer đã đăng ký, owner được báo để đánh giá việc xóa hoặc lưu trữ.

Một catalog tốt phân biệt dữ liệu do người sở hữu xác nhận với dữ liệu suy ra từ hệ thống. Ví dụ, ACL cho thấy service `billing-v2` đọc topic `payment-captured`; nó chưa cho biết service có đang đọc dữ liệu đó trong mọi môi trường hay chỉ còn quyền cũ.

## 5. Quota bảo vệ nền tảng nhưng cần phân biệt tải nền và burst

Nếu một producer lỗi gửi quá nhanh hoặc một đội chạy replay lớn, họ có thể chiếm băng thông và tài nguyên broker của workload khác. Quota đặt giới hạn theo principal, client hoặc phạm vi cấu hình để ngăn một tenant sử dụng không cân xứng tài nguyên chung.

Giới hạn quá thấp lại làm nghẽn một workflow hợp lệ. Cần biết tải ổn định tối thiểu, burst dự kiến, thời gian burst, dữ liệu phải bắt kịp và điều gì xảy ra khi quota bị chạm. Một luồng replay có thể chấp nhận chậm hơn; một luồng cập nhật giao dịch có thể cần mức ổn định cao hơn. Quota nên đi cùng dashboard hoặc cảnh báo để đội biết đang bị throttling, không chỉ thấy latency tăng.

Quota không tạo thêm capacity và không thay cho backpressure trong ứng dụng. Nó giới hạn tác động của một client lên nền tảng; service vẫn cần xử lý retry, timeout, hàng đợi nội bộ và phản ứng khi đầu ra bị chậm. Sách đưa ví dụ giới hạn một producer hoặc consumer group ở mức 20% thời gian CPU của broker; đó là ví dụ minh họa cho cách bảo vệ cluster, không phải một quota mặc định nên chép nguyên vào mọi hệ thống. Kafka 4.4 có các quota producer, consumer và request theo principal hoặc client ID, nhưng cú pháp và phạm vi cụ thể phải đối chiếu đúng phiên bản đang chạy.

Quota chi tiết hơn có thể giữ mức tài nguyên tối thiểu cho consumer ổn định nhưng vẫn cho burst trong giới hạn. Producer lấy dữ liệu từ API bên ngoài cần được tính riêng: nếu bị throttling thấp hơn tốc độ dữ liệu đi vào, service có thể rơi dữ liệu hoặc lỗi thay vì chỉ chậm lại. Có thể dành quota khác hoặc không áp quota broker cho một số luồng bên ngoài, tùy cách hệ thống đệm và chịu tải.

## 6. Schema Registry nối byte trên wire với cấu trúc có tên

Producer cần tuần tự hóa event thành byte để gửi qua broker. Consumer cần biết cách diễn giải những byte đó. Với schema registry, producer đăng ký hoặc tra schema, thường gắn một schema ID vào dạng dữ liệu được mã hóa; consumer đọc ID đó, lấy schema tương ứng rồi giải mã payload.

Figure 14-1 cho thấy luồng ở hai phía. Trước khi gửi, producer bảo đảm schema đã được đăng ký, lấy ID, gắn ID vào từng event và cache thông tin schema để tái sử dụng. Consumer đọc ID trong event, lấy schema từ cache hoặc registry, thay ID bằng schema, giải mã record rồi đưa dữ liệu đã deserialize cho business logic. Khi gặp schema mới, consumer cache nó sau lần tra đầu tiên. Nhờ ID, mỗi record không phải mang lại toàn bộ định nghĩa schema; schema vẫn được tra cứu và áp dụng thay đổi theo policy.

Nhờ vậy, consumer không phải đoán cấu trúc từ tên field; event chỉ mang ID thay vì lặp lại toàn bộ schema, giảm dữ liệu truyền. Registry là điểm tra cứu thống nhất, thường có thể tìm schema bằng tên hoặc mô tả để khám phá dữ liệu. Producer và consumer thường cache schema đã dùng để tránh truy vấn registry cho mọi record. Nhưng registry không biết ý nghĩa nghiệp vụ của `amount`: đổi đơn vị từ cent sang dollar vẫn có thể hợp lệ về kiểu dữ liệu mà sai nghĩa.

Registry là một thành phần trong quản trị dữ liệu, không phải toàn bộ hợp đồng. Producer, serializer, consumer, policy tương thích, quyền đăng ký và quy trình triển khai phải cùng thống nhất. Một số cách triển khai lưu lịch sử schema trong một stream riêng của broker; sách mô tả đây là lựa chọn của Schema Registry Confluent tại thời điểm xuất bản, không phải thuộc tính bắt buộc của mọi registry. Schema được đăng ký thành công chỉ chứng minh nó vượt qua policy mà registry đang áp dụng.

## 7. Tương thích phải nói rõ ai đọc dữ liệu của ai

Giả sử dữ liệu cũ được ghi theo schema `S1`, còn consumer mới dùng `S2`. Tương thích ngược (backward) hỏi liệu reader mới có đọc được dữ liệu cũ không. Tương thích xuôi (forward) hỏi liệu reader cũ có đọc được dữ liệu mới không. Tương thích đầy đủ (full) yêu cầu cả hai hướng trong phạm vi policy được chọn. Kiểu “transitive” kiểm tra với nhiều phiên bản cũ hơn thay vì chỉ phiên bản gần nhất.

Các tên này mô tả hướng đọc, không tự bảo đảm rollout an toàn. Quy tắc cụ thể còn phụ thuộc định dạng schema, default, optionality và cấu hình registry. Ví dụ, thêm field có thể tương thích nếu reader cũ bỏ qua field lạ và reader mới có cách xử lý bản ghi cũ không có field đó; điều kiện này cần được kiểm tra trong format và hệ thống cụ thể.

Trong Confluent Schema Registry, chế độ mặc định được tài liệu hiện hành mô tả là `BACKWARD`; đây là hành vi của sản phẩm đó, không phải mặc định chung của Apache Kafka. Tương thích cú pháp cũng không chứng minh ý nghĩa nghiệp vụ tương thích: cùng một số nguyên nhưng đổi từ “cents” sang “dollars” có thể làm mọi consumer tính sai.

## 8. Thông báo thay đổi schema là một phần của quy trình

Khi schema mới được thêm hoặc sửa, các owner liên quan cần biết trước khi producer phát dữ liệu. Hệ thống có thể gửi thông báo, tạo review hoặc chạy kiểm tra compatibility trong CI. Người nhận quan trọng không chỉ là tác giả schema mà còn là owner của consumer đang đọc stream.

Một thay đổi tương thích theo máy vẫn có thể gây bất ngờ cho service dựa vào giả định cũ. Ví dụ, một consumer coi field vắng mặt là “chưa thanh toán”, trong khi producer mới dùng cùng trường với ý nghĩa “trạng thái không xác định”. Registry không thể phát hiện khác biệt nghĩa đó; review hợp đồng và ví dụ dữ liệu mới phải làm rõ. Trong cách tổ chức của sách, thông báo có thể theo dõi stream schema của registry, nối thay đổi với stream qua ACL, rồi tìm owner service qua hệ thống gán đội.

Thông báo không thay thế việc kiểm tra. Pipeline nên thử schema mới với phiên bản consumer đang triển khai và các dữ liệu cũ còn nằm trong retention. Kết quả cần nêu phiên bản đã kiểm tra, policy nào được dùng và service nào còn phải phối hợp.

## 9. Reset offset là thao tác replay có tác dụng phụ

Đưa offset của consumer group về đầu log có thể giúp dựng lại projection sau khi sửa bug. Chuyển offset tới thời điểm gần hiện tại có thể bỏ qua backlog; đặt về một offset cụ thể có thể tái xử lý một khoảng dữ liệu. Cả ba thao tác đều thay đổi việc nào sẽ được đọc lại, nên có thể tạo tải lớn hoặc phát sinh side effect lặp.

Trước khi reset, xác định owner, group, topic, partition và offset đích; kiểm tra retention còn giữ dữ liệu cần thiết không; xem output có idempotent hay cần ghi sang stream/state riêng; thông báo cho owner downstream. Khi phục hồi qua cluster khác, một chiến lược có thể là đọc lại từ vài phút trước thời điểm crash để tránh bỏ sót record do replication trễ, rồi dựa vào idempotency để xử lý phần giao nhau. Dùng chế độ xem trước nếu công cụ hỗ trợ và xác nhận consumer group không còn xử lý đồng thời. Không reset chỉ vì lag cao: reset về hiện tại có thể biến backlog thành mất dữ liệu nghiệp vụ.

Reset offset của một consumer Kafka thông thường không đồng nghĩa với reset toàn bộ ứng dụng stateful. Kafka Streams có công cụ reset riêng với quy tắc về input offsets, internal topics, local state và output; cần dừng các instance và đọc hướng dẫn đúng phiên bản trước khi chạy. Offset là con trỏ đọc, còn state store và side effect nằm ở nơi khác.

## 10. ACL cấp quyền theo principal và tài nguyên cụ thể

Authentication trả lời “ai đang kết nối”; authorization quyết định principal đó được làm gì với cluster hoặc resource. Quyền có thể bao gồm đọc, ghi, tạo, xóa, sửa cấu hình hay mô tả tài nguyên, tùy cơ chế bảo mật. Một service thường cần quyền đọc input, ghi output và dùng các tài nguyên nội bộ của framework; nó không cần quyền quản trị toàn cluster.

Một ma trận quyền thường bắt đầu như sau:

| Tài nguyên | Quyền thường cần | Lý do |
| --- | --- | --- |
| Input stream | `READ` | Service nhận dữ liệu từ upstream |
| Output stream | `CREATE`, `WRITE`; đôi khi `READ` | Service sở hữu việc phát và có thể đọc lại output của chính nó |
| Internal/changelog stream | `CREATE`, `WRITE`, `READ` | Framework lưu và khôi phục state |

Quyền thực tế phụ thuộc broker và framework; ma trận này là điểm bắt đầu để rà, không phải cấu hình áp vào mọi service. Ghi grant/revoke thành sự kiện kiểm toán bất biến giúp giải thích ai đã mở hoặc thu hồi đường dữ liệu.

Công cụ nên tạo quyền từ khai báo service và topic, gắn chúng với owner, ghi dấu thời điểm cấp/thu hồi và cho phép rà quyền thừa. Theo mô hình trong sách, đội sở hữu producer cấp quyền đọc output của mình; đội tiêu thụ có thể tự yêu cầu quyền cho một service cụ thể, còn dữ liệu nhạy cảm có thể đi qua security review tập trung. Cấp quyền rộng để “cho chạy trước” sẽ làm khó điều tra khi một service đọc nhầm dữ liệu hoặc ghi vào stream sai. Thông tin định danh cần ổn định từ đầu; nếu mọi ứng dụng dùng chung một principal, log không còn chỉ ra workload nào thực hiện thao tác.

ACL là một lớp bảo vệ, không thay thế mã hóa đường truyền, quản lý bí mật, phân vùng mạng hoặc kiểm tra quyền ở tầng ứng dụng. Kafka tách authentication và authorization trong mô hình bảo mật; cấu hình mặc định, authorizer và principal mapping phải được xác minh theo triển khai cụ thể. Có thể đối chiếu danh sách principal được cấp quyền với topic và service đang tồn tại để tìm stream không có consumer, hoặc producer không còn phát dữ liệu đang được dùng. Đây là ứng viên để owner xem xét deprecation/xóa, không phải tự động xóa ngay khi graph vắng cạnh.

## 11. Nguyên tắc một writer giảm xung đột về ý nghĩa

Một stream nên có một nguồn có thẩm quyền cho loại sự kiện của nó. Nhiều producer ghi cùng một topic có thể tạo thứ tự và quy tắc cập nhật khó hiểu: ai được phát `CustomerAddressChanged`, producer nào chịu trách nhiệm đảm bảo event đúng, và consumer phải xử lý hai định nghĩa cùng tên ra sao?

Nguyên tắc một writer không có nghĩa chỉ có một process hay một replica. Có thể có nhiều instance cùng chạy một phiên bản producer nhưng chúng tuân theo cùng một hợp đồng và cùng đại diện cho một nguồn dữ liệu có thẩm quyền. Service sở hữu internal/changelog stream cũng nên là service duy nhất tạo, đọc/ghi và thay đổi các stream đó; service khác không nên ghép chặt vào topic nội bộ của nó. Output có thể được công khai cho mọi consumer hoặc bị giới hạn nếu chứa dữ liệu nhạy cảm hay thuộc bounded context lồng nhau. Khi một nguồn khác muốn bổ sung thông tin, thường nên phát một event riêng hoặc xây dựng phép hợp nhất ở consumer thay vì ghi lẫn vào topic của owner.

Nền tảng có thể dùng quyền ghi để hỗ trợ nguyên tắc này, nhưng quyền kỹ thuật không chứng minh nghĩa dữ liệu. Cần nhìn cả ownership, schema và topology để xác nhận đúng nguồn phát.

## 12. State của ứng dụng stateful nằm ở nhiều nơi

Một ứng dụng stream có thể giữ state trong store cục bộ, changelog topic, offset của input và output đã phát. Thay đổi cấu trúc state hoặc topology nội bộ có thể buộc phải tạo lại internal/changelog stream theo định dạng mới. Nếu chỉ xóa local disk, framework có thể dựng lại state từ changelog; nếu reset offset nhưng giữ output cũ, lần replay có thể ghi trùng hoặc làm projection lệch; nếu xóa nhầm changelog, khả năng phục hồi có thể mất.

Trước khi “reset state”, vẽ rõ từng thành phần: input position, local state, changelog/internal topic, output topic và side effect bên ngoài. Xác định mục tiêu là phục hồi sau lỗi, dựng lại projection hay loại bỏ dữ liệu thử nghiệm. Nếu nền tảng hỗ trợ external state store, việc reset có thể cần xóa cả materialization bên ngoài; dịch vụ ngoài danh sách hỗ trợ có thể phải xử lý thủ công. Chọn thao tác theo mục tiêu, sao lưu hoặc cô lập output nếu cần, rồi kiểm tra kết quả sau khi ứng dụng chạy lại.

Tool reset trong mô hình của sách cần làm rõ ba việc: xóa internal và changelog stream của ứng dụng, xóa materialization ở external state store nếu có, rồi đưa consumer-group offset về đầu từng input stream để state được dựng lại. Không phải ứng dụng nào cũng cần xóa cả ba nơi, nhưng bỏ sót một nơi có thể trộn state cũ với lần replay mới. Thao tác này nên tự phục vụ cho owner của service hoặc admin; service khác không được xóa stream hay state do owner đó quản lý.

Không có một lệnh reset chung an toàn cho mọi framework. Tooling có thể chuẩn hóa thao tác nhưng phải nhắc người dùng về phạm vi dữ liệu bị xóa và các consumer bị ảnh hưởng. Với Kafka Streams, dùng công cụ reset ứng dụng tương ứng và kiểm tra yêu cầu dừng ứng dụng, dry-run cùng tác động lên topic trước khi thực thi.

## 13. Lag cho biết consumer đang cách log bao xa

Với một partition, có thể so offset hiện tại của consumer group với vị trí cuối log để ước lượng số record còn chờ. Lag tăng liên tục thường gợi ý consumer xử lý chậm hơn tốc độ ghi, nhưng một con số tổng không cho biết nguyên nhân: thiếu instance, partition nóng, downstream chậm, quota, rebalance hay lỗi lặp.

Giám sát nên tách lag theo partition, tốc độ tăng/giảm, throughput, thời gian xử lý, lỗi, rebalance và trạng thái broker. Metric nào dùng current position hay committed offset cũng quan trọng; chúng không nhất thiết giống nhau. Kafka 4.4 có metric client và consumer-group để theo dõi các tín hiệu này, nhưng metric đơn lẻ không phải cam kết thời gian hoàn tất.

Autoscaling theo lag cần ngưỡng, chu kỳ quan sát, giới hạn instance và hysteresis. Nếu scale up khi lag vừa vượt ngưỡng rồi scale down ngay khi giảm nhẹ, hệ thống có thể dao động, gây rebalance liên tục. Cũng cần nhớ số consumer hữu ích thường bị giới hạn bởi số partition và năng lực downstream.

Một chính sách minh họa là chỉ tăng gấp đôi processor khi lag vượt ngưỡng N event liên tục trong M phút; khi lag được giải quyết, giảm số processor nếu còn cao hơn mức tối thiểu. Với stream có burst lớn, lịch sử lag có thể hữu ích hơn một phép đo tức thời: có những luồng chỉ chạm lag bằng 0 trong chốc lát giữa hai đợt dữ liệu, khiến metric lấy mẫu định kỳ trông như consumer luôn chậm. So xu hướng với nhịp bình thường giúp biết workload đang tụt lại hay đang bắt kịp.

## 14. Onboarding service nên tự động hóa cả vòng đời

Khi một đội tạo service mới, họ thường cần repository, mẫu cấu hình, CI, principal, quyền đọc input, topic output, schema, dashboard và owner. Làm từng mục bằng tay dễ bỏ sót một trong các mảnh đó; template có thể tạo khung service và ghi rõ các phần còn cần đội xác nhận.

Một luồng onboarding có thể tạo repository, nối CI, cấu hình webhook/phụ thuộc, gán owner, xin quyền đọc input, tạo output stream và gắn quyền sở hữu, rồi áp template hoặc code generator mới nhất. Tooling có thể làm các bước này theo khai báo service và đăng ký kết quả vào catalog. Một số bước có thể tự động hoàn toàn; dữ liệu nhạy cảm, retention bất thường hoặc quyền rộng cần người có thẩm quyền xem xét.

Template và code generation nên tạo ra cấu hình có thể đọc, sửa và kiểm tra. Quy trình tự động có thể chèn phiên bản template và code generator mới nhất, để service mới nhận được công cụ đang được hỗ trợ thay vì sao chép một dự án cũ đã lệch chuẩn. Nếu sinh mã che mất hợp đồng hoặc tạo service mà đội không hiểu, tốc độ khởi tạo tăng nhưng khả năng debug giảm. Chủ sở hữu cuối cùng vẫn là đội vận hành service.

## 15. Giao diện quản lý cần bộc lộ các quyết định vận hành

Một developer-facing control plane có thể cho đội chọn môi trường, cluster, CPU, bộ nhớ, disk, số instance hoặc chính sách autoscaling. Các trường đó không nên chỉ là form: mỗi trường cần giới hạn, mặc định, giải thích tác động và liên kết tới quota hoặc SLA phù hợp.

Ví dụ, tăng instance không giúp nếu partition count không cho phép thêm consumer hoạt động; tăng CPU không giải quyết được bottleneck ở database; replay backlog có thể làm service downstream quá tải. Giao diện tốt hiển thị các quan hệ đó và báo trước khi cấu hình mâu thuẫn.

Đội nền tảng nên chọn mức tự phục vụ theo văn hóa DevOps của tổ chức. Có nơi muốn đội ứng dụng tự đổi tài nguyên và scale; nơi khác giao nhiều thao tác cho nhóm vận hành tập trung. Dù chọn cách nào, giao diện phải làm rõ giới hạn và trách nhiệm để đội không nhầm quyền yêu cầu tài nguyên với quyền bỏ qua quota hay quy trình kiểm soát.

Control plane phải lưu ai đổi gì, lúc nào và trạng thái triển khai. Nếu giao diện báo “đã lưu” nhưng worker chưa chạy hoặc permission chưa có hiệu lực, người dùng cần thấy trạng thái trung gian và cách điều tra.

## 16. Cluster là ranh giới về tài nguyên, pháp lý và sự cố

Một tổ chức nhỏ hoặc vừa thường có thể dùng một cluster cho phần lớn nhu cầu. Khi công ty lớn lên, nhu cầu kỹ thuật và pháp lý có thể buộc phải có nhiều cluster: tổng dữ liệu vượt khả năng vận hành thực tế của một cluster, các đơn vị cần cách ly tải, hoặc quy định yêu cầu dữ liệu ở lại một quốc gia. Dự phòng khi toàn bộ cluster gặp sự cố cũng có thể cần bản sao ở nhiều vùng. Tách cluster giảm một số dạng ảnh hưởng chéo nhưng tạo thêm công việc về replication, tooling, identity, monitoring và nâng cấp.

Quyết định không chỉ là “một cluster hay nhiều cluster”. Hãy hỏi dữ liệu phải ở vùng nào, workload nào không được tranh tài nguyên, mức outage nào chấp nhận được, đội nào vận hành broker và ứng dụng, và consumer nào cần đọc xuyên vùng. Cluster riêng không tự tạo DR nếu dữ liệu, cấu hình và quy trình failover chưa được kiểm chứng.

Yêu cầu kỹ thuật và pháp lý áp dụng cho broker cũng áp dụng cho compute. Có thể phân tán xử lý qua nhiều data center để tránh một lỗi vùng làm ngừng cả hệ thống; nếu dữ liệu không được phép rời khỏi quốc gia, xử lý tại chỗ; với workload nặng về tính toán, có thể chuyển compute sang nhà cung cấp rẻ hơn khi luật và độ trễ cho phép. Tài nguyên compute có thể đặt gần broker để giảm network hop và chi phí, nhưng locality phải cân bằng với phân vùng lỗi. Tập trung broker và app vào một failure domain làm latency thấp hơn trong trạng thái bình thường nhưng có thể khiến một sự cố vùng ảnh hưởng cả hai.

## 17. Cấp phát broker bằng mã cần giữ trạng thái mong muốn

Tạo cluster hoặc topic bằng API giúp quá trình lặp lại được và có thể review. Đội chịu trách nhiệm vận hành broker thường cũng cung cấp công cụ tạo và quản lý cluster. Nhà cung cấp cloud có thể cấp cluster theo yêu cầu, nhưng mức hỗ trợ khác nhau theo công nghệ broker; cần đánh giá kỹ năng chuyên môn và những thao tác mà công cụ thực sự tự động hóa. Mục tiêu là có một giao diện chung để các đội tạo và mở rộng cluster dễ dàng.

Khai báo mong muốn có thể ghi số broker, khu vực, cấu hình, topic, partition, replication, retention và owner. Bộ điều khiển hoặc pipeline so trạng thái hiện có với khai báo rồi áp dụng thay đổi có kiểm soát. Ví dụ AWS tạo Kafka cluster theo yêu cầu trong sách phản ánh bối cảnh tháng 11 năm 2018, không phải cam kết về dịch vụ hiện nay.

Một lệnh tạo tài nguyên chạy lại nhiều lần nên cho kết quả dự đoán được; nếu mỗi lần chạy tạo một cluster mới, đó là script chứ chưa phải provisioning an toàn. Thay đổi destructive như xóa topic, giảm quyền hay xóa cluster cần xác nhận rõ hơn và lưu lịch sử để kiểm toán.

Dữ liệu cấu hình cũng cần secret management và kiểm tra drift. Không ghi credential vào file cấu hình thường; không xem việc API trả thành công là bằng chứng topic đã có đúng ISR, quyền, retention hoặc consumer có thể kết nối.

## 18. Cấp phát compute cần khớp với đặc tính service

Một workload stateless có thể được thay instance tương đối dễ. Một stream processor stateful cần thời gian khởi tạo, phục hồi state, phân công task và có thể bị giới hạn bởi partition. Vì vậy, yêu cầu CPU/memory và số instance không thể tách khỏi topology và thời gian phục hồi.

Quy mô có hai chiều cần tính riêng: scale dọc tăng hoặc giảm CPU, memory, disk cho mỗi instance; scale ngang thêm hoặc bỏ instance. Mỗi microservice nên có một đơn vị triển khai mà đội có thể phát hành, rollback và quản lý như một khối. Một chương trình đơn giản có thể vừa trong một container; service phức tạp hơn có thể cần nhiều container phối hợp cùng các kho dữ liệu bên ngoài. Khi đó cần một cơ chế biểu diễn nhóm thành phần phải được triển khai và hoàn tác cùng nhau, đồng thời vẫn quản lý state và dữ liệu ngoài nhóm một cách riêng.

CI/CD có thể dùng để tạo compute giống như tạo broker, nhưng cần một cơ chế chọn nơi chạy service. Event mà workload cần phải sẵn có gần nơi xử lý, thường trong cùng region hoặc availability zone; gọi liên vùng vẫn làm được nhưng thường chậm và tốn kém. Nền tảng có thể chọn pool máy hoặc container phù hợp, đặt giới hạn tài nguyên và kết nối với cơ chế scale. Có thể chuyển workload tính toán nặng sang nhà cung cấp rẻ hơn nếu yêu cầu dữ liệu và độ trễ cho phép. Theo dõi cả CPU, memory, disk, network, thời gian restore và throughput. Nếu chỉ đo CPU trung bình, một partition nóng hoặc disk bị đầy vẫn có thể làm service trễ.

Compute dư thừa giúp tăng headroom nhưng tốn chi phí; ép sát quota tiết kiệm hơn nhưng làm burst và recovery khó hơn. Đặt giới hạn dựa trên tải đo được, mức burst chấp nhận và thời gian cần để bắt kịp backlog.

## 19. Replication liên cluster là một hợp đồng riêng

Sao chép stream sang cluster khác có thể phục vụ DR, phân tích hoặc người dùng ở vùng khác. Trước khi chọn công cụ, cần quyết định topic nào được nhân bản, cách tạo/xóa topic đích, partition và retention, quyền truy cập, latency và ai chịu trách nhiệm khi replication chậm.

Khi chọn replication tool, hãy kiểm tra topic mới có được tạo tự động không, topic bị xóa hoặc sửa ở nguồn được phản ánh thế nào, số partition/offset/timestamp được giữ chính xác hay xấp xỉ, độ trễ có đạt yêu cầu và throughput có scale được không. Không nên mặc định offset ở cluster đích giống offset nguồn. Hệ thống replication có thể cần ánh xạ offset; thứ tự và xử lý duplicate cũng phụ thuộc công cụ và cấu hình. Nếu ứng dụng chuyển cluster sau sự cố, consumer group phải biết tiếp tục từ đâu và output không được nhân đôi ngoài dự kiến.

Replication còn có chi phí băng thông, lưu trữ và ảnh hưởng lên cluster nguồn. Cần kiểm tra luồng ngược, vòng lặp replication, lọc dữ liệu và cách xử lý schema/ACL ở đích. “Có bản sao” không đồng nghĩa với “đã có failover hoạt động”.

## 20. Công cụ nền tảng phải hiện diện ở mọi cluster cần quản lý

Một công cụ tạo topic, theo dõi schema hoặc quản lý ACL chỉ hữu ích nếu kết nối tới các cluster nằm trong phạm vi quản trị. Khi tạo cluster mới, pipeline provisioning cần cài hoặc đăng ký các thành phần hỗ trợ, cấu hình danh tính và kiểm tra quyền trước khi đưa cluster vào dùng. Nếu tooling có thể được dựng cùng cluster và chỉ phụ thuộc vào broker đó, nó dễ được thử trên nhiều cluster mới và có thể được dọn cùng lúc khi cluster bị hủy; việc sử dụng thường xuyên cũng giúp lộ sớm lỗi của tooling.

Tự động hóa cũng phải có phiên bản và khả năng nâng cấp. Nếu hai cluster chạy các bản agent khác nhau, dashboard có thể hiểu metadata khác nhau hoặc thao tác reset có hành vi khác. Rollout công cụ quản trị cần canary, kiểm tra tương thích và đường quay lui như workload khác.

## 21. Topology là đồ thị service và luồng dữ liệu

Có thể biểu diễn hệ thống thành đồ thị: node là service hoặc stream; cạnh là quan hệ đọc, ghi, gọi hay phụ thuộc. Đồ thị giúp thấy service nào sẽ bị ảnh hưởng khi schema đổi, topic nào là điểm trung tâm, và thay đổi nào buộc nhiều đội phối hợp.

ACL có thể tạo một phần đồ thị tự động: quyền đọc/ghi gợi ý quan hệ giữa principal và topic. ACL có lợi thế hơn khai báo tự nguyện ở chỗ service không thể đọc/ghi stream nếu chưa được cấp quyền; khi permission đổi, graph cũng có thể cập nhật theo. Tuy nhiên, quyền cũ có thể không còn dùng, hoặc service giao tiếp với database/API mà ACL không thấy.

Lưu sự kiện thay đổi quyền cho phép dựng lại topology tại một thời điểm cũ khi kiểm tra lineage hoặc audit dữ liệu. Một đồ thị đầy đủ có thể cho biết event đi qua những service/stream tổ tiên nào, tìm nguồn dữ liệu, xem đội chịu trách nhiệm và nối service với business requirement trong metadata hoặc README. Có thể phủ ownership của các đội lên đồ thị để thấy rõ ai chịu trách nhiệm cho từng service; người cần dùng dữ liệu có thể tìm stream, producer và consumer liên quan rồi hỏi producer khi cần thêm thông tin.

Đồ thị cũng hỗ trợ đo mức liên kết bên trong đội và qua ranh giới đội, đồng thời giúp nối các yêu cầu kinh doanh với service và đội đang làm chúng. Business owner có thể dùng góc nhìn đó để hỏi cách chia service có còn khớp mục tiêu của đội hay không. Đây là dữ liệu để thảo luận; mục tiêu kinh doanh, chuyên môn và bối cảnh vẫn cần người đánh giá. Kết hợp quyền và telemetry với khai báo owner/dependency, rồi hiển thị mức độ tin cậy của từng cạnh. ACL không nhìn thấy mọi database hay API bên ngoài; graph là công cụ khám phá và đặt câu hỏi, không chứng minh đã tìm được mọi dependency.

## 22. Đếm cạnh liên đội giúp tìm nơi phối hợp tốn kém

Trong ví dụ của sách, topology có 25 microservice thuộc bốn đội. Đội 2 đang sở hữu service 2 và 7 dù chúng không nằm trong bounded context chính của đội; các service này còn phụ thuộc vào nhiều đội khác. Sách đề xuất cân nhắc chuyển service 7 sang đội 1 hoặc 3, và service 2 sang đội 4; hình minh họa chọn đội 1 cho service 7 và đội 4 cho service 2. Bảng đếm incoming/outgoing stream và kết nối giữa đội cho thấy vùng nào có nhiều phụ thuộc; phương án minh họa giảm ròng ba kết nối liên đội, nhưng phép đo chỉ làm lộ một lựa chọn tổ chức đáng xem xét, chứ không tự chọn đội mới cho service.

Chỉ số này không phải mục tiêu cần tối thiểu hóa bằng mọi giá. Tách service hoặc stream chỉ để giảm cạnh có thể làm tăng số thành phần và thêm độ trễ. Cần đọc cùng với số người trong đội, chuyên môn, độ phức tạp triển khai, ranh giới nghiệp vụ, owner và mục tiêu kinh doanh. Một đội làm sourcing/chuẩn hóa dữ liệu có thể tự nhiên có nhiều kết nối; đó không nhất thiết là kiến trúc sai.

Nếu một topic trung tâm khiến sáu đội phụ thuộc cùng schema, đây là tín hiệu xem lại ownership, versioning hoặc cách chia hợp đồng. Không nhất thiết phải tạo sáu topic mới; trước tiên cần hiểu liệu các đội thật sự cần cùng một khái niệm và cùng mức ổn định hay không.

Kết luận của chương là khi số service tăng, không một người nào còn có thể tự nhớ toàn bộ hệ thống. Ownership, schema và metadata cần được ghi rõ để giảm tri thức chỉ nằm trong đầu một vài người; sự mơ hồ quanh một thuộc tính sẽ lặp lại ở mọi instance của service hoặc stream. Các đội vẫn cần quyền tự chủ, nhưng cũng cần công cụ để reset consumer group offset và state store khi phục hồi. Schema cùng registry tạo cách hiểu chung về event và giúp báo cho bên liên quan khi hợp đồng đổi.

## 23. Triển khai cần bảo toàn khả năng đổi độc lập

Một service độc lập về triển khai có thể đổi phiên bản mà không buộc tất cả consumer và producer đổi cùng lúc. Điều này cần hợp đồng ổn định, schema tương thích theo thứ tự nâng cấp, quyền rõ ràng, telemetry và cách khôi phục.

Trước rollout, xem xét replay, tải downstream, side effect, SLO và schema. Consumer mới có thể đọc lại nhiều năm dữ liệu; một thay đổi hiệu năng tưởng nhỏ có thể làm backlog tăng, phát ra một lượng output lớn hoặc gửi lại side effect như email khuyến mãi. Producer mới có thể tạo event khiến consumer cũ đi vào nhánh lỗi dù schema validator chấp nhận. Quy trình chuẩn và tooling nên giúp mỗi đội tự triển khai mà vẫn làm các tác động này hiển thị trước.

Đội tự quyết thời điểm triển khai trong giới hạn chung, nhưng những thay đổi breaking cần phối hợp với owner bị ảnh hưởng. Nếu một service thường xuyên buộc nhiều service khác phải deploy cùng lúc, đó là tín hiệu xem lại ranh giới bounded context hoặc hợp đồng của chúng. Tự chủ không có nghĩa bỏ qua phụ thuộc; nó có nghĩa giảm số phụ thuộc cần đổi đồng thời bằng hợp đồng và quy trình tốt.

Sách gom các nguyên tắc thành bốn câu hỏi trước mỗi lần phát hành: đội có thể tự triển khai theo quy trình chuẩn không; tooling có hỗ trợ thao tác vận hành lặp lại không; replay có làm trễ kết quả, tăng tải downstream hoặc phát lại side effect không; và thay đổi có ảnh hưởng SLA hay buộc service khác đổi cùng lúc không? Tooling cần hỗ trợ các thao tác như kiểm tra hoặc tạo stream, xác nhận quyền, kiểm tra schema, reset offset và dọn state/internal stream khi kế hoạch yêu cầu. Breaking change phải được thương lượng với consumer liên quan trước khi deploy.

## 24. Pipeline gồm build, kiểm tra và phát hành có thể lặp lại

Pipeline thường lấy source code, chạy build, lint và unit/integration test, kiểm tra schema, đóng gói artifact rồi triển khai artifact đó vào môi trường. Artifact nên được nhận diện bằng version hoặc digest để biết chính xác binary nào chạy ở từng nơi.

Môi trường tạm thời có thể giúp thử startup, quyền, cấu hình và migration trước production. Nhưng pipeline không thể tự chứng minh mọi hành vi trên dữ liệu production. Nó chỉ cung cấp bằng chứng cho những trường hợp, dependency và cấu hình thực sự đã được kiểm tra.

Cấu hình môi trường, secret và quyền triển khai cần được quản lý riêng nhưng có thể truy vết cùng release. Một artifact đã được test rồi nên được promote giữa môi trường; build lại từng nơi có thể tạo binary khác với binary đã được kiểm tra.

Kiến trúc triển khai có hai phần cần nối với nhau: hệ thống build và phát hành code, cùng compute nơi service chạy. Pipeline cung cấp artifact; container management system phân bổ artifact đó vào tài nguyên phù hợp. Khi tích hợp test tự động, mỗi service nên có môi trường integration riêng nếu cần cô lập khỏi workload của service khác.

## 25. CI, continuous delivery và continuous deployment khác nhau ở điểm phát hành

Continuous integration (CI) thường xuyên hợp nhất thay đổi và chạy kiểm tra tự động để phát hiện lỗi sớm. Continuous delivery tự động chuẩn bị artifact có thể phát hành, nhưng con người hoặc một quyết định riêng vẫn có thể chọn thời điểm đưa lên production. Continuous deployment tự động phát hành thay đổi vượt qua các cổng đã định.

Ba thuật ngữ này không nói test có đủ tốt hay rollout có an toàn không. Pipeline tự động deploy nhanh một schema breaking vẫn có thể làm consumer hỏng nhanh. Cần biết cổng nào kiểm tra schema, quyền, migration, readiness, lag và health sau rollout.

Với hệ thống event, CI nên kiểm tra cả code và hợp đồng dữ liệu. Có thể chạy consumer mới trên dữ liệu schema cũ và producer mới với consumer version đang chạy. Kiểm tra build từng service riêng lẻ sẽ bỏ sót vấn đề tương tác giữa phiên bản.

Figure 16-1 mô tả đường đi điển hình: commit code, chạy unit/integration test, pre-deployment validation, deploy, rồi post-deployment validation. Trước khi deploy, cần xác nhận input/output stream tồn tại hoặc có thể tạo, principal có đúng quyền đọc/ghi và input/output schema tuân thủ quy tắc evolution. Sau rollout, kiểm tra service hoạt động, log không báo lỗi, consumer lag trở về mức dự kiến và endpoint phản hồi đúng. Continuous delivery dừng trước thao tác phát hành production có người quyết định; continuous deployment tự thực hiện bước đó khi các cổng đều qua.

## 26. Container orchestration không xóa yêu cầu về state

Container giúp đóng gói ứng dụng và chạy trên hạ tầng chuẩn hóa. Orchestrator có thể thay instance chết, phân bổ tài nguyên và điều phối rollout. Nó không tự làm stateful service stateless, cũng không biết business transaction nào đã hoàn tất khi process bị dừng.

Container dùng chung kernel của host, đồng thời cô lập ứng dụng, thư viện và biến môi trường. Cách này thường khởi động nhanh và tốn ít tài nguyên hơn máy ảo đầy đủ, nhưng ranh giới bảo mật phụ thuộc kernel chung: lỗ hổng ở kernel có thể ảnh hưởng nhiều container trên cùng host. Ứng dụng cần một hệ điều hành chuyên biệt có thể phải chạy trên host riêng. Máy ảo cung cấp guest OS và phần cứng ảo riêng cho từng instance, thường tạo ranh giới cách ly rõ hơn nhưng tăng footprint, thời gian khởi động và chi phí. Các ví dụ gVisor, Firecracker và Kata Containers được sách nêu như nỗ lực thu hẹp khoảng cách; đây là ví dụ theo thời điểm xuất bản, không phải xếp hạng sản phẩm hiện nay.

Container management system (CMS) điều phối deployment, phân bổ tài nguyên và kết nối workload với compute. Sách nêu Kubernetes, Docker Engine, Mesos Marathon, Amazon ECS và Nomad làm ví dụ của ấn bản; khả năng hỗ trợ từng workload và từng loại runtime phụ thuộc phiên bản/cấu hình. Trong ví dụ theo thời điểm xuất bản, Kubernetes và Docker Engine hỗ trợ một số runtime VM như gVisor/Kata, còn AWS có Firecracker; mức tích hợp này phải được kiểm tra trên CMS đang dùng. Khi một service cần vài container phối hợp, Kubernetes Pod là ví dụ về đơn vị có thể được triển khai hoặc hoàn tác cùng nhau. Nhưng thao tác gom nhiều thành phần vào một đơn vị không làm database migration hay thay đổi state tự động an toàn: cần kế hoạch tương thích, readiness sau khi restore state, shutdown có bàn giao, và lifecycle rõ cho volume/changelog.

Workload stateful cần readiness thể hiện rằng instance đã khôi phục đủ state để nhận việc; shutdown cần hoàn tất hoặc nhường task an toàn; volume và changelog phải có lifecycle rõ. Nếu orchestrator xem container vừa mở cổng là healthy trong khi state restore còn chạy, traffic hoặc task có thể được gán quá sớm.

Một đơn vị deployable có thể là một executable trong một container, hoặc một nhóm container phụ thuộc nhau cần deploy/rollback cùng lúc. Pod của Kubernetes là một ví dụ về cách gom nhiều container thành một thao tác; thao tác database migration khi deploy cũng cần nằm trong kế hoạch của đơn vị phát hành. Dù gom thế nào, kho dữ liệu bên ngoài vẫn có vòng đời riêng và thay đổi schema cần tương thích với các phiên bản đang chạy.

Commodity hardware và container pool giảm phụ thuộc vào máy chuyên dụng, nhưng vẫn phải đo disk latency, network, page cache, CPU throttling và giới hạn I/O. Lỗi tài nguyên thấp tầng sẽ biểu hiện thành lag hoặc rebalance ở tầng ứng dụng.

Máy commodity cho phép thêm hoặc bỏ compute khỏi pool và thường đủ cho phần lớn service. Workload đặc biệt có thể được đặt vào pool riêng, chẳng hạn máy nhiều memory cho cache hoặc nhiều CPU cho xử lý nặng. Khi instance hỏng, khả năng đưa service lên một máy khác là một phần của thiết kế deployment, không chỉ là lựa chọn của orchestrator.

## 27. Full-stop deployment đổi phiên bản theo một cửa sổ dừng rõ ràng

Mẫu full-stop dừng service hiện tại, triển khai phiên bản mới, kiểm tra sẵn sàng rồi mới tiếp tục traffic hoặc xử lý. Pipeline có thể kiểm tra artifact, schema, quyền và tài nguyên trước; dừng instance; quyết định giữ hay xóa state; triển khai; rồi xác minh log, lag, output và API.

Có thể đọc quy trình thành năm chặng: commit kích hoạt CI; test tự động chạy; kiểm tra trước phát hành xác nhận stream, quyền và schema; dừng phiên bản cũ để cleanup/reset cần thiết rồi triển khai bản mới; cuối cùng xác nhận readiness, lag, log và endpoint. Nếu phải dựng lại state mất nhiều thời gian, giữ state, consumer group và internal topic cũ rồi chạy phiên bản mới như service riêng có thể giúp rollback nhanh hơn. Đổi lại, phải ngăn hai phiên bản cùng ghi vào output hoặc state không được cô lập.

Ưu điểm là không có hai phiên bản xử lý đồng thời. Nhược điểm là có downtime hoặc backlog trong thời gian dừng. Nếu xóa state để dựng lại, cần tính thời gian replay và tải lên broker/downstream. Nếu giữ state, phải bảo đảm phiên bản mới đọc được định dạng state cũ.

Kế hoạch rollback cần cụ thể: artifact trước ở đâu, state mới có thể đọc ngược không, output nào đã phát, và liệu quay lại code cũ có hiểu được dữ liệu mới hay không. Nếu dựng lại state tốn thời gian, có thể giữ state/group/internal topic cũ và triển khai phiên bản mới như service riêng để quay lại nhanh hơn—đổi lại cần quản lý hai instance/group/output và tránh chúng ghi đè nhau. “Deploy thất bại thì rollback” chưa đủ nếu schema hoặc side effect đã đổi không thể đảo ngược.

## 28. Rolling update cần tương thích khi phiên bản cũ và mới cùng chạy

Rolling update thay từng instance trong khi các instance khác vẫn phục vụ. Cách này giảm downtime nhưng tạo giai đoạn mixed-version: producer cũ và mới, consumer cũ và mới, hoặc task xử lý cùng state ở các phiên bản khác nhau.

Chỉ dùng khi các phiên bản có thể cùng hoạt động với schema, state store, topology và protocol nội bộ. Một consumer mới có thể bắt đầu đọc event mà consumer cũ chưa hiểu; một phiên bản ghi state format mới có thể khiến phiên bản cũ không khôi phục được nếu phải rollback.

Trước rollout, xác nhận đúng thứ tự: consumer nào phải nâng trước, producer nào được đổi sau, schema nào được phát, và điều gì khiến dừng rollout. Health check cần quan sát readiness, lỗi deserialize, lag, rebalance và kết quả nghiệp vụ, không chỉ tiến trình còn sống.

Điều kiện nền là không có breaking change trong state store, internal topology hoặc internal event schema. Thường có thể dùng rolling update khi thêm field tương thích vào input, bắt đầu đọc một input stream mới, hoặc sửa bug không cần replay. Từng instance dừng, được cập nhật rồi chạy lại trong khi instance khác vẫn hoạt động; vì thế code cũ và mới cùng chạy một lúc. Nên tự động kiểm tra khả năng tương thích của release trước rollout; kiểm tra thủ công dễ bỏ sót.

## 29. Breaking schema change là bài toán di chuyển dữ liệu

Nếu consumer hiện tại không thể đọc schema mới hoặc consumer mới không thể xử lý dữ liệu cũ, việc đổi schema không còn là rollout bình thường. Kỹ thuật tạo stream mới thường không khó bằng việc thống nhất ý nghĩa hợp đồng, thông báo cho các bên và phối hợp thời điểm chuyển. Ta cần xác định event có thể tái dựng từ nguồn nào, consumer nào cần lịch sử, dữ liệu cũ còn trong retention bao lâu và output cũ có phải giữ không.

Với stream entity, consumer thường materialize trạng thái bền và có thể cần đọc lại entity từ nguồn; khi định nghĩa entity đổi, stream mới phải được dựng lại bằng schema và business logic mới. Producer có thể làm việc đó trong chính service cũ, giữ logic tập trung nhưng có thể ảnh hưởng hoạt động hiện tại, hoặc chạy producer mới song song để producer cũ tiếp tục phục vụ downstream trong lúc tạo bản mới. Với non-entity event lịch sử như `PaymentCaptured`, thường có thể cho consumer xử lý song song định nghĩa cũ/mới mà không dựng lại toàn bộ lịch sử, rồi bỏ logic cũ sau khi dữ liệu cũ hết retention. Không được coi hai loại event như nhau.

Chọn migration dựa trên semantics của dữ liệu, không chỉ khả năng tạo topic mới. Thử migration trên dữ liệu đại diện và kiểm tra số lượng, thứ tự, key, timestamp, duplicate và kết quả projection trước khi chuyển consumer.

## 30. Hai stream cho phép chuyển dần nhưng tạo giai đoạn song song dài

Một cách di chuyển là tạo stream mới với schema mới, rồi để producer ghi vào stream cũ và mới trong một giai đoạn. Cách này chỉ hợp lý khi producer có đủ dữ liệu để tạo cả hai format và có phép ánh xạ 1:1 đủ đúng giữa chúng; consumer cũng phải chịu được thời gian mà hai định nghĩa cùng tồn tại. Consumer có thể được chuyển từng cái một, nhưng cần xác định nguồn nào là chuẩn và thời điểm ngừng stream cũ.

Nếu hai luồng được ghi song song, phải xử lý trường hợp một lần ghi thành công ở stream này nhưng thất bại ở stream kia. Một transaction broker chỉ có thể bao phủ tài nguyên trong phạm vi hỗ trợ của nó; nếu việc phát sang hai hệ thống không nguyên tử, có thể cần outbox, retry có idempotency hoặc cơ chế cụ thể khác. Đừng giả định dual-write luôn khớp.

Figure 16-2 cho thấy hai cách tổ chức giai đoạn này: một producer ghi cả format cũ và mới, hoặc giữ producer cũ và chạy producer mới với consumer group riêng. Cách thứ hai giúp luồng cũ tiếp tục phục vụ consumer hiện tại trong khi stream mới được dựng, nhưng cần theo dõi riêng cả hai consumer group và tránh hai đường ghi tạo kết quả nghiệp vụ trùng nhau.

Kế hoạch cần deadline và bằng chứng hoàn tất: consumer nào đã chuyển, ai còn dùng stream cũ, có thể replay stream mới không, và cách rollback. Nếu không có owner giữ lịch kết thúc, stream cũ thường tồn tại vô thời hạn với chi phí và rủi ro không rõ.

Hai điều kiện cần được kiểm tra trước khi chọn cách này: producer phải tạo được cả hai format với phép ánh xạ đủ chính xác, và consumer có thể xử lý song song hai định nghĩa mà không làm sai kết quả downstream. Đánh dấu stream cũ là deprecated bằng metadata, ghi owner và ngày dự kiến kết thúc, đồng thời kiểm tra consumer mới đăng ký đúng stream. Nếu không, migration có thể kéo dài vô hạn hoặc consumer mới vô tình đọc lại đường cũ.

## 31. Migration đồng bộ giảm thời gian tồn tại hai hợp đồng

Một lựa chọn khác là phối hợp một cửa sổ chuyển đổi: dừng producer tại checkpoint an toàn (hoặc bảo đảm input được đệm bền), để consumer xử lý đến ranh giới đã định, triển khai consumer đọc stream mới, chuyển producer sang stream mới, rồi xác minh dữ liệu và tiếp tục. Các bước chính xác phụ thuộc khả năng pause, snapshot, transaction và nguồn dữ liệu.

Cách này giảm giai đoạn vận hành hai luồng nhưng đòi hỏi phối hợp nhiều owner và thường tạo downtime hoặc backlog. Trước khi bắt đầu, cần chạy thử với dữ liệu tương đương, đo thời gian chuyển, xác định checkpoint và người có quyền hủy. Nếu một consumer chưa sẵn sàng, tiếp tục ghi vào schema mới có thể làm rollback khó hơn.

Rollback không chỉ là đổi cấu hình ngược. Nếu producer đã phát event mà consumer cũ không đọc được, hoặc state đã được ghi theo format mới, ta cần biết có adapter, replay hay phục hồi từ nguồn khác hay không.

Migration đồng bộ phù hợp khi ý nghĩa domain đã đổi lớn đến mức format cũ không còn dùng được và tiếp tục hai luồng sẽ tạo bất nhất nghiệp vụ. Đây là lựa chọn hiếm vì cần nhiều owner chuyển cùng cửa sổ và thường không thể quay lại nguồn cũ một cách nhẹ nhàng nếu consumer thất bại. Hãy dựng môi trường test bằng tooling, nạp dữ liệu nguồn tương đương, đăng ký producer và consumer cùng nhau rồi chạy trọn quy trình migration trước production.

## 32. Blue-green phù hợp khi có thể chạy hai môi trường tách biệt

Blue-green dựng môi trường mới song song với môi trường cũ. Môi trường mới thường có state store riêng, consumer group riêng và địa chỉ truy cập riêng; nó đọc input cho tới khi monitoring cho thấy đã bắt kịp. Router có thể chuyển một phần request sang môi trường mới, tăng dần khi kiểm tra không thấy lỗi, rồi giữ môi trường cũ ở trạng thái chờ trong một khoảng cooldown để quay lại nhanh nếu cần. Figure 16-3 minh họa 10% traffic sang bản mới và 90% ở bản cũ; tỷ lệ này chỉ là ví dụ, còn tốc độ chuyển phụ thuộc vào mức rủi ro và chất lượng tín hiệu monitoring.

Cách này có thể phù hợp với service đọc event stream để dựng state riêng rồi phục vụ request, hoặc service mà event chỉ được phát như kết quả trực tiếp của một request đồng bộ. Hai môi trường cần state/output cô lập và traffic phải chuyển có kiểm soát. Với stream processor vừa đọc input vừa phát event output, chạy cả xanh và lam có thể khiến cùng input tạo hai output hoặc chạy side effect hai lần. Chỉ tách consumer group chưa ngăn duplicate trong hệ thống downstream.

Cần quy định môi trường mới có được phát output thật không, output có được cô lập không, state bắt kịp bằng cách nào và lúc nào chuyển quyền ghi. Blue-green là một cách rollout, không phải cơ chế đảm bảo không lỗi.

Việc chuyển traffic cần đi cùng monitoring và alert: resource usage, consumer group lag, trigger autoscaling và cảnh báo hệ thống. Blue-green phù hợp khi service dựng state để trả lời request hoặc chỉ phát event như kết quả trực tiếp của request đồng bộ. Nếu service đọc input stream rồi phát output stream theo input, hai màu có thể ghi đè state/output của nhau hoặc phát event trùng; khi đó full-stop hay rolling update phù hợp hơn.

## 33. Theo dấu một thay đổi từ schema đến consumer đang chạy

Giả sử stream `payment-captured-v1` đang được ghi bởi producer `payments-v1`. Ba consumer — `ledger-v1`, `fraud-v1` và `analytics-v1` — đọc stream. Ta muốn thêm `currency` và chuyển dần sang `payment-captured-v2`.

| Bước | Thao tác | Bằng chứng cần có | Điều chưa được kết luận |
| --- | --- | --- | --- |
| 1 | Ghi owner, dữ liệu nhạy cảm, retention, input/output và principal | Catalog và topology cho biết đội nào bị ảnh hưởng | ACL cũ không chứng minh consumer còn hoạt động |
| 2 | Định nghĩa ý nghĩa `currency`, đơn vị của `amount`, schema và policy tương thích | Registry check và review ví dụ dữ liệu cũ/mới | Compatibility pass không chứng minh semantics đúng |
| 3 | Triển khai consumer có thể đọc dữ liệu cũ và mới | Test với schema cũ, schema mới và output mong đợi | Build pass từng service không chứng minh cả topology |
| 4 | Tạo topic/quyền cần thiết và chạy consumer mới ở môi trường kiểm tra | ACL tối thiểu, lag, deserialize, business output | Consumer “healthy” chưa chắc đúng kết quả nghiệp vụ |
| 5 | Chuyển producer theo chiến lược đã chọn | Tỷ lệ ghi, duplicate, lỗi và thứ tự event | Hai lần ghi song song không mặc nhiên nguyên tử |
| 6 | Theo dõi consumer, replay và downstream trong rollout | Lag giảm, lỗi ổn định, số liệu ledger khớp | Metric đơn lẻ không chứng minh không mất event |
| 7 | Ngừng v1 sau khi xác nhận không còn reader và rollback plan hết hạn | Owner duyệt deprecation, dữ liệu lưu đúng chính sách | Xóa topic quá sớm có thể cắt khả năng replay |

Trong ví dụ này, nếu chỉ thêm field tùy chọn và mọi reader cũ bỏ qua field lạ, có thể dùng rollout tương thích theo thứ tự đã kiểm chứng. Nếu đổi nghĩa `amount` hoặc thay cấu trúc mà consumer cũ không thể đọc, phải coi đó là migration. Quyết định phụ thuộc vào schema thật, serializer, semantics và reader đang triển khai, không chỉ tên phiên bản.

## 34. Đổi điều kiện thì phải đổi chiến lược triển khai

Giả sử `currency` chỉ là field bổ sung, có default rõ và consumer cũ bỏ qua field chưa biết. Sau khi kiểm tra các schema format cùng consumer versions, rolling update có thể phù hợp: triển khai consumer hiểu cả hai dạng trước, rồi mới để producer phát field mới.

Nếu đổi điều kiện thành “`amount` trước đây là cent, nay là dollar”, schema vẫn có thể giữ kiểu integer nhưng ý nghĩa đã đổi. Một rollout rolling sẽ làm phiên bản cũ và mới tính tiền khác nhau trên cùng dữ liệu. Cần phiên bản event hoặc stream tách biệt, chuyển consumer có kiểm soát và đối chiếu kết quả nghiệp vụ trước khi ngừng đường cũ.

Tự kiểm tra: kiểm tra CI từng service đã đủ để kết luận rollout an toàn chưa? Chưa. Cần biết tập producer/consumer cùng chạy, compatibility direction, dữ liệu cũ trong retention, owner, quyền, state, output side effect, lag và phương án rollback. CI chỉ cung cấp bằng chứng cho các tổ hợp và hành vi mà pipeline đã thực sự kiểm tra.

Tóm lại, pattern trong chương là điểm bắt đầu để chọn phương án chứ không phải danh sách bao trùm mọi trường hợp. Đội sở hữu service cần tự chủ triển khai; nền tảng cần hỗ trợ quy trình chuẩn, build/test, cấp compute, theo dõi và phục hồi. Chọn full-stop, rolling, migration hay blue-green theo SLA, state, schema và khả năng chịu giai đoạn hai phiên bản chạy song song.

## Tự kiểm tra

Một consumer mới đọc được cả `PaymentCaptured-v1` lẫn `PaymentCaptured-v2`. Producer mới sẽ ghi thêm `currency`, còn producer cũ có thể tiếp tục chạy vài giờ. Nếu thay đổi chỉ thêm field tùy chọn, ta cần kiểm tra điều gì trước khi rollout? Nếu field `amount` đồng thời đổi đơn vị, điều gì khiến rolling update không còn an toàn?

**Gợi ý trả lời:** Trước hết kiểm tra reader cũ xử lý field lạ ra sao, reader mới đọc dữ liệu cũ như thế nào, schema policy áp dụng cho đúng format/subject chưa, producer và consumer version nào sẽ cùng chạy, và output nghiệp vụ có khớp không. Field tùy chọn chỉ an toàn khi semantics và cách xử lý giá trị thiếu đã rõ. Đổi đơn vị làm cùng một byte-level value mang nghĩa khác; hai phiên bản có thể tính kết quả khác nhau trong giai đoạn overlap. Khi đó cần version hoặc stream riêng, migration có đối chiếu và kế hoạch rollback dựa trên dữ liệu đã phát.

## Nguồn và ghi chú phiên bản

Nền tảng về triển khai và tính chi phí: *Building Event-Driven Microservices*, Chapter 2, PDF pp.52–54; Chapter 14 “Supportive Tooling”, PDF pp.257–272 (trang in pp.239–254); và Chapter 16 “Deploying Event-Driven Microservices”, PDF pp.291–302 (trang in pp.273–284). Các ví dụ container, registry, hosted test environment và deployment trong sách là ví dụ theo thời điểm xuất bản; không coi tên sản phẩm hoặc hành vi cụ thể là khuyến nghị hiện hành.

Tài liệu chính thức được dùng để đối chiếu phạm vi hiện tại:

- [Basic Kafka Operations — Apache Kafka 4.4](https://kafka.apache.org/44/operations/basic-kafka-operations/) — quản lý topic, quota, consumer group và offset ở phạm vi hướng dẫn đã đọc.
- [Monitoring — Apache Kafka 4.4](https://kafka.apache.org/44/operations/monitoring/) — metric broker/client và tín hiệu consumer lag; metric cần diễn giải theo semantics cụ thể.
- [Security Model — Apache Kafka 4.4](https://kafka.apache.org/44/security/security-model/) — phân biệt authentication, principal và authorization/ACL.
- [Application Reset Tool — Apache Kafka 4.4](https://kafka.apache.org/44/streams/developer-guide/app-reset-tool/) — reset riêng cho Kafka Streams; đọc yêu cầu dừng instance và tác động trước khi dùng.
- [Schema Evolution — Confluent Schema Registry](https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html) — các chế độ tương thích được nói rõ là hành vi của Confluent Schema Registry, không phải đặc tính chung của mọi registry.

## Đọc tiếp

- [Kiểm thử hệ thống hướng sự kiện từ hành vi](/vi/notes/messaging/event-testing-failure-injection-and-contracts/)
- [Chọn framework xử lý event và cách triển khai](/vi/notes/messaging/event-processing-frameworks-and-deployment-choices/)
- [Topology hướng sự kiện và quyền sở hữu dữ liệu](/vi/notes/messaging/event-driven-topologies-and-data-ownership/)
- [Schema và ý nghĩa của hợp đồng event](/vi/notes/messaging/event-contracts-schemas-and-meaning/)
- [Mirror liên cluster và failover Kafka](/vi/notes/messaging/kafka-cross-cluster-mirroring-and-failover/)

---
title: "Cài đặt, cấu hình và tính dung lượng Kafka"
category: "Messaging"
tags: ["kafka", "installation", "configuration", "capacity", "operations"]
description: "Đi từ một Kafka chạy trên máy cá nhân đến cách ước tính ổ đĩa, mạng, broker và retention cho một cluster có tải thật."
updated: 2026-11-15
translationKey: "messaging/kafka-installation-configuration-and-capacity"
draft: false
---

Một lệnh khởi động Kafka thành công chỉ cho ta biết tiến trình có thể chạy trong môi trường hiện tại. Nó chưa trả lời được cluster chịu bao nhiêu lưu lượng, còn hoạt động khi mất một máy hay cần bao nhiêu ổ đĩa để giữ dữ liệu trong thời gian mong muốn. Để trả lời những câu hỏi đó, ta phải nối cấu hình với workload, cách đặt replica và giới hạn phần cứng.

Bài này bắt đầu bằng một broker local để hiểu điều gì thực sự được kiểm chứng. Sau đó ta mở rộng cùng một workload theo từng bước: đặt cấu hình có chủ đích, tính retention, nhân dung lượng theo replication factor và ước lượng lưu lượng mạng giữa các broker. Những con số trong ví dụ là dữ liệu giả lập để học cách tính, không phải cấu hình khuyến nghị cho mọi hệ thống.

Ở [KRaft, metadata và controller](/vi/notes/messaging/kafka-kraft-metadata-and-controller/), ta đã thấy controller quản lý trạng thái cluster; ở [broker, log segment và lưu trữ](/vi/notes/messaging/kafka-brokers-logs-and-storage/) ta đã theo record xuống ổ đĩa; [replication, ISR và acknowledgement](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/) giải thích vì sao một topic có thể giữ nhiều bản sao. Bài này dùng ba mảnh đó để lập kế hoạch triển khai. Sau khi hiểu cluster được cài và vận hành ra sao, ta chuyển sang hai phía client: producer ghi dữ liệu và consumer đọc dữ liệu.

## 1. Một broker local trả lời được câu hỏi nào?

Giả sử ta tải Kafka, khởi động một broker, tạo topic, gửi vài record rồi đọc lại. Thí nghiệm ấy cho thấy Java hoặc container chạy được; client kết nối được tới địa chỉ broker; topic và partition có thể được tạo; producer gửi được record; consumer có thể đọc log đã ghi.

Nó **không** chứng minh Kafka chịu được broker hỏng, dữ liệu có bản sao ở máy khác, controller quorum còn majority, dung lượng đủ cho retention đã hứa, hay ứng dụng chịu được tốc độ production. Một broker không có nơi khác để bầu leader khi chính nó ngừng chạy. Vì vậy, local là nơi học thao tác và luồng dữ liệu; nó không phải bằng chứng về high availability.

## 2. Đọc lệnh cài đặt cùng phiên bản

*Kafka: The Definitive Guide*, ấn bản thứ hai, được xuất bản khi Kafka còn có ZooKeeper. Chương cài đặt mô tả Java, ZooKeeper, broker, file cấu hình và các thiết lập của Kafka thời kỳ ấy. Những phần đó vẫn giúp ta hiểu các trách nhiệm cần chuẩn bị, nhưng lệnh `zookeeper-server-start`, thuộc tính `zookeeper.connect` và các mặc định cũ không phải quy trình tạo cluster mới hiện nay.

Kafka 4.x dùng KRaft. Trong tài liệu 4.4, [quickstart](https://kafka.apache.org/quickstart/) dùng Java 17 trở lên và hướng dẫn tạo cluster ID, format log directory rồi khởi động server; trang [Java version](https://kafka.apache.org/44/operations/java-version/) ghi Java 17, 21 và 25 được hỗ trợ đầy đủ, đồng thời khuyến nghị bản LTS mới nhất tại thời điểm tài liệu được cập nhật. Luôn kiểm tra tài liệu của đúng bản Kafka và Java định chạy trước khi sao chép lệnh.

Phần ZooKeeper trong sách còn cho thấy hai quyết định vận hành cần xét riêng. Tải metadata Kafka trong ZooKeeper thường nhỏ nên sách mô tả việc nhiều Kafka cluster dùng chung một ensemble qua các chroot riêng; nhưng p90 khuyên không chia sẻ ensemble với ứng dụng bất kỳ nếu có thể tránh. Chroot chỉ tách namespace, không tách CPU, đĩa, mạng, quorum hay failure domain. Một ứng dụng gây tải lớn hoặc thao tác sai có thể làm ZooKeeper chậm hoặc timeout; các broker phụ thuộc vào kết nối đó có thể đồng thời mất session, partition trở nên offline và controller chịu thêm áp lực. Với cluster ZooKeeper đời cũ, tách ensemble cho workload gây nhiễu và theo dõi latency/timeout cùng trạng thái broker. Đây là hướng dẫn cho Kafka trước 4.0; Kafka 4.0 trở đi chỉ chạy KRaft, nên không tạo ZooKeeper ensemble cho cluster mới. Xem thêm phần kiến trúc lịch sử trong [note KRaft](/vi/notes/messaging/kafka-kraft-metadata-and-controller/).

## 3. Chọn cách chạy để hợp với mục tiêu

Có ba cách thường gặp khi học: tải distribution để dùng script chính thức, chạy image Docker, hoặc dùng một dịch vụ Kafka được quản lý. Distribution giúp nhìn rõ từng bước và file cấu hình. Docker giúp tạo môi trường thử nhanh nhưng thêm một lớp về port, volume và địa chỉ mà container quảng bá. Dịch vụ được quản lý giảm việc tự vận hành broker, đổi lại ta cần hiểu giới hạn, giá, quyền truy cập và cách nhà cung cấp thực hiện các tính năng.

Hãy chọn theo câu hỏi cần học. Muốn hiểu file cấu hình, dùng distribution. Muốn kiểm tra một ứng dụng có thể gửi và đọc record, local Docker đủ dùng. Muốn đánh giá độ sẵn sàng và capacity, cần môi trường nhiều node với topology gần môi trường đích; đổi cách cài không biến một broker thành cluster chịu lỗi.

## 4. Quickstart hiện hành tạo một cụm học tập

Quickstart Kafka 4.4 đưa ra hai đường chạy: tải distribution hoặc dùng image JVM chính thức. Bản distribution tạo UUID, format thư mục dữ liệu ở chế độ standalone rồi khởi động server. Ví dụ Docker trong hướng dẫn dùng `apache/kafka:4.4.0` và publish cổng `9092`.

Đây là một ví dụ theo phiên bản 4.4 để đọc cấu trúc thao tác, không phải lời khuyên luôn dùng `latest` hoặc luôn dùng image này trong production. Trong một bài lab có thể chọn phiên bản cụ thể, ghi lại version của broker và client, rồi giữ cố định trong suốt bài. Như vậy khi kết quả đổi, ta biết thay đổi đến từ workload hay từ phần mềm.

## 5. Luồng thử đầu tiên: tạo, ghi, đọc

Sau khi broker chạy, quickstart dùng `kafka-topics.sh` để tạo topic, `kafka-console-producer.sh` để gửi record và `kafka-console-consumer.sh --from-beginning` để đọc lại. Ta có thể mở producer và consumer ở hai terminal, gửi hai dòng văn bản, rồi quan sát consumer nhận chúng.

```bash
bin/kafka-topics.sh --create \
  --topic quickstart-events \
  --bootstrap-server localhost:9092

bin/kafka-console-producer.sh \
  --topic quickstart-events \
  --bootstrap-server localhost:9092

bin/kafka-console-consumer.sh \
  --topic quickstart-events \
  --from-beginning \
  --bootstrap-server localhost:9092
```

Kết quả xác nhận đường kết nối, quyền tạo topic trong lab, ghi record và đọc lại. Nó không kiểm tra client từ máy khác, xác thực production, độ bền khi mất đĩa, khả năng phục hồi, cân bằng partition hay tải cực đại. Tách điều đã quan sát được khỏi điều mình chưa thử là bước đầu của vận hành có căn cứ.

## 6. Cluster ID và dữ liệu đã format

KRaft cần cluster ID để các node biết mình thuộc cùng một cluster. `kafka-storage.sh format` ghi thông tin nhận diện vào log directories; lệnh này thuộc bước khởi tạo storage, không phải thao tác dọn thư mục có thể chạy tùy ý mỗi lần broker khởi động.

Trong lab disposable, ta có thể tạo cluster mới và bỏ toàn bộ dữ liệu thử sau khi kết thúc. Với một cluster đã chứa dữ liệu, trước khi format, xóa hoặc thay `metadata.log.dir`/`log.dirs`, phải hiểu metadata, cluster ID và replica còn lại đang ở trạng thái nào. Khởi tạo nhầm một thư mục có thể khiến node không tham gia cluster đúng cách hoặc làm mất dữ liệu cục bộ cần phục hồi.

## 7. Windows, WSL, macOS và Linux

Phụ lục A của sách cho thấy vì sao cài đặt phụ thuộc hệ điều hành: Java phải nằm trong `PATH` hoặc `JAVA_HOME`; shell script, đường dẫn, quyền chạy và cách chạy tiến trình nền khác giữa Unix và Windows. Hình A-1 minh họa đặt biến `JAVA_HOME` trên Windows. Sách cũng cảnh báo đường dẫn chứa dấu cách có thể làm một số công cụ dòng lệnh khó xử lý.

Trong sách, WSL được nêu như cách dùng môi trường lệnh kiểu Linux trên Windows; macOS được minh họa với Homebrew hoặc cài thủ công. Đó là ảnh chụp hệ sinh thái tại thời điểm xuất bản. Cách ít gây nhầm nhất hiện nay là theo quickstart của phiên bản Kafka đã chọn và chọn môi trường mà script hoặc container đó hỗ trợ. Nếu dùng WSL hay Docker, cần phân biệt địa chỉ từ host với địa chỉ từ trong container; `localhost` ở hai nơi không nhất thiết trỏ tới cùng một tiến trình.

Hãy đọc chuỗi cài đặt theo thứ tự phụ thuộc: chuẩn bị JDK, cấu hình nơi tìm Java, giải nén hoặc cài Kafka, rồi khởi chạy các tiến trình cần thiết. Ví dụ WSL trong sách cài Java bằng `apt`; cách native trên Windows dùng biến môi trường và script `.bat`. Các lệnh Kafka 2.8 của ví dụ còn khởi động ZooKeeper riêng trước broker, và script Windows chạy ở foreground nên cần terminal riêng cho từng tiến trình. Đây là cách minh họa tiến trình đời Kafka 2.8, không phải lệnh khởi động cluster Kafka mới.

Trên macOS, Homebrew giảm công việc cài dependency và đặt các lệnh, cấu hình, dữ liệu vào những vị trí package manager quản lý. Cài thủ công cho ta chọn rõ phiên bản và thư mục hơn, nhưng ta tự chịu trách nhiệm về JDK, `JAVA_HOME`, đường dẫn giải nén và cách gọi script. Đường dẫn `/usr/local` và layout Homebrew trong sách không phải hằng số: prefix còn phụ thuộc máy và cách cài. Khi cần gỡ lỗi, lần theo nơi binary, config và dữ liệu thật sự được đặt thay vì đoán từ một ví dụ cũ.

Chọn môi trường theo điều muốn kiểm tra: WSL giúp thử các lệnh và hành vi gần Linux; Java native hữu ích khi cần thấy khác biệt của Windows; Homebrew thuận tiện cho một lab macOS; cài thủ công phù hợp khi cần quản lý rõ archive và thư mục. Dù chọn cách nào, một broker chạy được chỉ chứng minh các bước cài và khởi động đã đi qua, không chứng minh cấu hình production hay khả năng phục hồi.

## 8. Java là một phần của ma trận tương thích

Broker Kafka chạy trên JVM, nên lựa chọn JDK ảnh hưởng tới việc khởi động, bảo mật, hiệu năng và hỗ trợ của phiên bản Kafka. Đừng suy từ “máy có Java” sang “mọi Kafka đều chạy với Java này”. Hãy kiểm tra ma trận tương thích server/client và các bản Java được dự án Kafka hỗ trợ.

Tại tài liệu Kafka 4.4 hiện hành, Java 17, 21 và 25 được hỗ trợ đầy đủ; Java 11 chỉ được hỗ trợ cho một số module như client và Streams. Trang Java version khuyến nghị LTS mới nhất và bản vá bảo mật mới nhất. Con số heap, garbage collector và JVM flags trong sách hoặc một cluster cụ thể là cấu hình theo bối cảnh, không phải công thức có thể dán vào mọi máy.

Phụ lục A dùng Java 16 cùng Kafka 2.8.0 để minh họa. Đừng biến `JAVA_HOME` trong ví dụ đó thành giá trị mặc định hiện nay; hãy ghép phiên bản JDK với ma trận hỗ trợ của release Kafka sẽ chạy.

## 9. Từ bài lab sang vận hành là một thay đổi về yêu cầu

Development thường ưu tiên khởi động nhanh, dữ liệu có thể xóa, số node ít và quan sát được mọi bước. Production phải trả lời thêm: ai được kết nối; dữ liệu được đặt ở đâu; mất một broker, ổ đĩa, zone hay controller thì điều gì xảy ra; ai nhận cảnh báo; khôi phục mất bao lâu; và bản nâng cấp tương thích với client ra sao.

Đừng chỉ thay file cấu hình của lab rồi gọi nó là production. Mô hình triển khai, phân vùng lỗi, danh tính, TLS/SASL/ACL, backup/restore, giám sát và quy trình nâng cấp thuộc phạm vi thiết kế vận hành. Các bài về [controller KRaft](/vi/notes/messaging/kafka-kraft-metadata-and-controller/), [replication](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/) và [xử lý sự kiện](/vi/notes/messaging/message-delivery-ordering-and-processing/) giải thích các guarantee mà những lựa chọn này phải bảo vệ.

## 10. Nhận diện phần cấu hình mô tả mỗi node

Trong Kafka 4.4, các cấu hình nền tảng gồm `node.id`, `log.dirs`, `process.roles`, `controller.quorum.bootstrap.servers` và `controller.listener.names`. Chúng lần lượt gắn định danh cho node, chỉ nơi lưu log nghiệp vụ, cho biết tiến trình làm broker/controller nào, cung cấp địa chỉ ban đầu để tìm quorum và khai báo listener dành cho controller.

Một cấu hình phải được đọc như một bộ quan hệ, không phải một danh sách tên biến rời rạc. `node.id` phải duy nhất trong cluster; role phải khớp mục tiêu của node; broker và controller cần truy cập được các listener phù hợp; thư mục storage phải tồn tại và có dung lượng. Bài [KRaft, metadata và controller](/vi/notes/messaging/kafka-kraft-metadata-and-controller/) giải thích sâu hơn vai trò controller và quorum.

Sách dùng `broker.id` để gán số nguyên duy nhất cho mỗi broker và gợi ý chọn số dễ đối chiếu với hostname. Mã số gắn với máy là một quy ước vận hành có thể giúp người trực tra cứu; điều Kafka cần là ID duy nhất trong cluster, không phải số đó bắt buộc mã hóa hostname. Với KRaft ở Kafka 4.4, tài liệu broker đánh dấu `broker.id` là deprecated và hướng dẫn dùng `node.id`. Vì vậy hãy đọc giá trị trong sách như cấu hình của phiên bản đó, rồi kiểm tra đúng thuộc tính của release đang chạy.

## 11. `listeners` và `advertised.listeners` trả lời hai câu hỏi khác nhau

`listeners` cho biết broker bind vào địa chỉ và cổng nào để nhận kết nối. `advertised.listeners` cho biết broker công bố địa chỉ nào để client và broker khác dùng sau khi lấy metadata. Địa chỉ bind có thể là địa chỉ nội bộ của máy, còn địa chỉ quảng bá phải định tuyến được từ phía client tương ứng.

Sách giải thích vì sao cấu hình cổng một giá trị `port` dần nhường chỗ cho danh sách listener: mỗi listener có tên và URI dạng `<protocol>://<host>:<port>`. Nếu tên listener không trùng một security protocol có sẵn, broker cần `listener.security.protocol.map` để biết tên đó dùng giao thức bảo mật nào. Ví dụ trong sách giúp nhận diện cấu trúc; nó không thay cho thiết kế listener giữa host, container và client bên ngoài. Trong Kafka hiện hành, hãy đọc cùng `listeners`, `advertised.listeners` và các listener broker/controller theo đúng topology.

Đây là nguyên nhân thường gặp của tình huống “client kết nối được bootstrap broker nhưng sau đó timeout”. Bootstrap address chỉ giúp client bắt đầu; client còn nhận metadata chứa địa chỉ broker cần gọi tiếp. Kafka không cho phép quảng bá địa chỉ meta `0.0.0.0`. Trong Docker, cloud, NAT hay nhiều mạng, cần kiểm tra đường đi từ từng loại client, không chỉ xem cổng có được publish hay không ([broker configs](https://kafka.apache.org/44/configuration/broker-configs/)).

## 12. Chia cấu hình theo nơi áp dụng

Một giá trị có thể là cấu hình broker, mặc định cấp cluster, override riêng broker hoặc override riêng topic/client. Chọn sai phạm vi có thể khiến một thay đổi ảnh hưởng nhiều workload hơn dự định. Ví dụ retention mặc định của broker không giống `retention.ms` riêng của một topic; `max.message.bytes` ở topic cũng không phải giới hạn duy nhất của đường gửi record.

Trước khi sửa, ghi rõ: giá trị đang được đặt ở đâu; nó áp dụng cho node, toàn cluster, topic hay client; node nào phải restart; và điều kiện nào làm thay đổi có hiệu lực. Tài liệu cấu hình phiên bản 4.4 liệt kê update mode `read-only`, `per-broker` và `cluster-wide`; chỉ một số cấu hình có thể đổi khi cluster đang chạy.

## 13. Thứ tự ưu tiên giữa cấu hình động và tĩnh

Kafka 4.4 mô tả thứ tự áp dụng: override động riêng broker, cấu hình mặc định động cấp cluster, cấu hình tĩnh trong `server.properties`, sau đó mới đến giá trị mặc định của Kafka. Vì vậy, sửa file nhưng thấy hành vi không đổi chưa chắc file không được nạp; có thể một override đang thắng nó.

Hãy quan sát cấu hình hiệu lực trước khi kết luận. Tài liệu hiện hành có ví dụ `kafka-configs.sh --describe` cho broker và default cluster config, cùng cách thêm hoặc xóa override. Khi xóa override, giá trị tĩnh hoặc mặc định phù hợp sẽ được dùng lại. Một thay đổi dynamic vẫn có thể tác động toàn cluster; “không cần restart” không đồng nghĩa “không có rủi ro”.

## 14. Cấu hình chung của broker cần gắn với giả định

Sách gom cấu hình broker thành các câu hỏi riêng: node nào đang chạy, client vào bằng cổng nào, segment nằm ở đâu, broker cần bao nhiêu thread để khởi động và phục hồi log, và thao tác quản trị nào được tự động. Học từng trách nhiệm giúp ta đoán được phạm vi ảnh hưởng của một giá trị tốt hơn là chép cả file `server.properties`.

`log.dirs` là danh sách thư mục local chứa log; nếu bỏ trống, Kafka dùng `log.dir`. Một partition được lưu trong một thư mục tại một thời điểm. Sách mô tả việc chọn thư mục ít partition nhất khi đặt partition mới, chứ không phải chọn ổ còn nhiều byte trống nhất. Vì vậy số partition cân bằng chưa chắc dung lượng hoặc tốc độ đĩa cân bằng; mục 20 giải thích cách quan sát từng thiết bị và tải thực tế.

`num.recovery.threads.per.data.dir` giới hạn thread dùng cho recovery log lúc khởi động và flush khi broker tắt. Sau lần dừng không sạch, Kafka phải kiểm tra trạng thái log trước khi dùng; lúc shutdown, các file log cũng cần được đóng đúng cách. Sách đưa ví dụ đặt 8 thread cho mỗi data directory: với 3 thư mục, tổng cộng là 24 thread. Đó là phép nhân để hiểu phạm vi cấu hình, không phải giá trị khuyến nghị. Sách nêu mặc định một thread mỗi thư mục ở thời điểm xuất bản; tài liệu Kafka 4.4 ghi mặc định 2 thread mỗi thư mục, nên hãy kiểm tra version thay vì bê con số cũ.

Ba công tắc khác ảnh hưởng hành vi cluster theo cách dễ thấy. `auto.create.topics.enable` cho phép broker tạo topic khi client yêu cầu topic chưa tồn tại; điều này tiện cho lab nhưng có thể biến lỗi gõ tên thành topic mới. Nếu topology phải được duyệt trước, hãy tạo topic rõ ràng và cân nhắc tắt auto-create. `auto.leader.rebalance.enable` cho broker định kỳ kiểm tra phân bố leader và chuyển leader về replica ưu tiên khi độ lệch vượt ngưỡng; nó cân bằng vai trò leader, không di chuyển replica hay chia lại dữ liệu. `delete.topic.enable=false` khiến broker từ chối lệnh xóa topic; đây là một lớp chặn thao tác, không thay thế phân quyền, quy trình duyệt xóa hay kế hoạch retention. Giá trị mặc định và khả năng cập nhật của các property này phải được đọc trong [broker configuration 4.4](https://kafka.apache.org/44/configuration/broker-configs/).

Kafka 4.4 phân biệt cấu hình chỉ đọc với cấu hình cập nhật động. Đừng bê nguyên số thread, heap, flush interval hay network buffer từ một máy trong sách sang hệ thống khác. Đầu tiên đo workload và quan sát bottleneck; sau đó đổi một nhóm tham số, giữ baseline và đánh giá latency, throughput, lỗi cùng tài nguyên.

## 15. Mặc định topic quyết định dữ liệu được giữ ra sao

Broker có các giá trị nền dùng khi tạo topic mà không chỉ định cấu hình riêng. `num.partitions` là số partition mặc định trên một topic; `default.replication.factor` là replication factor mặc định cho một số đường tạo topic. Kafka 4.4 liệt kê mặc định 1 cho cả hai thuộc tính broker này, nhưng giá trị thực tế còn phụ thuộc đường tạo topic và cấu hình controller. Một replica không tạo khả năng chịu lỗi broker. Đây không phải cam kết rằng mọi topic hiện có sẽ tự đổi khi ta sửa broker config; với workload quan trọng, hãy chỉ rõ topology khi tạo topic thay vì dựa vào một mặc định ngầm.

Sách mô tả `num.partitions` chủ yếu cho topic được tạo tự động. Topic có quá ít partition sẽ giới hạn mức song song của producer/consumer; quá nhiều làm tăng metadata, file, I/O và công việc nền. Kafka cho phép tăng partition nhưng không giảm. Khi partitioner chọn partition theo hash của key, tăng số partition có thể làm cùng key được gửi sang partition khác; record cũ không tự chuyển theo, nên thứ tự theo key có thể bị chia qua hai log. Hãy quyết định số partition từ throughput và thứ tự cần giữ trước khi mở rộng, rồi kiểm tra tác động lên consumer group theo tài liệu [basic operations 4.4](https://kafka.apache.org/44/operations/basic-kafka-operations/).

Replication factor và `min.insync.replicas` liên quan nhưng trả lời hai câu hỏi khác nhau: replication factor cho biết có bao nhiêu bản sao được cấu hình; `min.insync.replicas` đặt mức ISR tối thiểu cho producer dùng `acks=all`. Tài liệu Kafka 4.4 minh họa RF=3, min ISR=2 và `acks=all`: khi ISR còn ít hơn hai replica, ghi bị từ chối; khi cả ba replica ở ISR, cả ba phải xác nhận để lần ghi `acks=all` thành công. Không thể suy ra khả năng chịu lỗi chỉ từ RF; phải xét số ISR thực tế, `acks`, vị trí replica và failure domain. Xem bài [replication, ISR và acknowledgement](/vi/notes/messaging/kafka-replication-isr-and-acknowledgements/) để nối lựa chọn này với failure thực tế.

Sách gợi ý RF cao hơn `min.insync.replicas` một replica để có thêm một bản sao ngoài ngưỡng ghi; cấu hình “RF++” cao hơn ngưỡng hai replica nhằm dự phòng một lần bảo trì có kế hoạch cùng một lỗi ngoài dự kiến. Chẳng hạn, với min ISR bằng 2, RF=4 mới có hai replica ngoài ngưỡng đó. Đây là cách nghĩ về headroom, không phải bảo đảm chịu được hai lỗi bất kỳ: các replica phải nằm ở failure domain độc lập, ISR phải kịp theo leader, và `acks`, vị trí rack/zone cùng loại lỗi đều làm thay đổi kết quả.

Sách cũng nhắc rằng yêu cầu nhiều replica xác nhận có thể giảm hiệu năng vì thêm công việc và trao đổi giữa các broker. Hãy đặt durability cùng latency và throughput lên cùng một bàn cân: nếu workload chấp nhận mất một số record trong failure hiếm gặp thì chính sách có thể khác workload không chấp nhận mất dữ liệu. Không suy ra rằng một cấu hình tốt cho một ứng dụng là mặc định tốt cho mọi topic.

Một số thuộc tính per-topic trong sách đã đổi cách quản lý. Các tên như `log.retention.hours.per.topic` thuộc cơ chế cũ; hiện nay cấu hình riêng topic được đặt qua công cụ quản trị topic, còn broker config chỉ làm mặc định khi topic không override. Đừng hiểu một giá trị trong `server.properties` là đã áp dụng cho mọi topic.

Sách cũng ghi broker default `log.retention.hours=168` và giải thích thứ tự ưu tiên giữa các đơn vị: `log.retention.ms` cao hơn `log.retention.minutes`, còn `log.retention.minutes` cao hơn `log.retention.hours`. [Broker config Kafka 4.4](https://kafka.apache.org/44/configuration/broker-configs/) vẫn ghi rõ thứ tự này; để cấu hình dễ đọc, đặt một đơn vị thay vì khai báo nhiều alias cùng lúc. Ở phạm vi topic, tên hiện hành là `retention.ms`/`retention.bytes`; đừng nhầm chúng với broker default hoặc tên per-topic cũ.

Với cleanup policy `delete`, Kafka đủ điều kiện xóa các segment cũ khi giới hạn retention theo thời gian hoặc dung lượng bị chạm; `retention.ms` diễn tả mốc tuổi tối đa, còn `retention.bytes` giới hạn dung lượng **trên từng partition**. Khi tính tổng cho topic, phải nhân dung lượng mỗi partition với số partition. Đây không phải giới hạn byte cho toàn topic.

Hai giới hạn có thể cùng tồn tại; điều kiện nào tới trước có thể làm segment cũ đủ điều kiện bị dọn. Ví dụ trong sách đặt một ngày và 1 GB: nếu partition ghi hơn 1 GB trong ngày, giới hạn byte có thể tới trước mốc một ngày; nếu ghi ít hơn, mốc thời gian có thể tới trước. Vì vậy sách khuyên chọn một kiểu giới hạn để dễ dự đoán, trừ khi ta chủ động muốn cả hai. Tài liệu Kafka 4.4 cho topic ghi mặc định `retention.ms` là 7 ngày và `retention.bytes` là không giới hạn; đây là default, không phải cam kết giữ từng record đến đúng thời điểm.

Ghi chú trong sách giải thích rằng retention theo thời gian dựa vào mốc thời gian của file segment đã đóng. Việc di chuyển partition có thể làm mốc thời gian file không còn đại diện tốt cho tuổi record và khiến dữ liệu được giữ lâu hơn dự kiến. Hãy xem đây là cảnh báo cần kiểm chứng theo phiên bản và công cụ di chuyển; đừng coi thời điểm chạm ngưỡng là thời điểm xóa chính xác. Kafka 4.4 còn mô tả retention theo file segment: `segment.bytes` giới hạn kích thước, còn `segment.ms` có thể buộc segment đang mở được roll theo thời gian; retention và segment roll là hai vai trò khác nhau.

Broker còn kiểm tra định kỳ xem log segment nào đủ điều kiện bị xóa; [broker config Kafka 4.4](https://kafka.apache.org/44/configuration/broker-configs/) đặt `log.retention.check.interval.ms` mặc định là 5 phút. Do đó, thời điểm tới ngưỡng là lúc segment có thể được dọn, không phải đồng hồ hẹn xóa một record. Cần chừa khoảng trễ do segment, lịch kiểm tra và hoạt động thực tế của broker.

Xóa dữ liệu được thực hiện ở ranh giới segment, nên chạm ngưỡng không có nghĩa một record bị xóa đúng tức thì. `segment.bytes` và `segment.ms` quyết định khi nào log roll; segment lớn làm ít file hơn nhưng làm thời điểm dọn kém mịn. Với `compact`, mục tiêu khác: giữ trạng thái mới nhất theo key; `delete,compact` kết hợp cả hai chính sách. Xem [topic configuration 4.4](https://kafka.apache.org/44/configuration/topic-configs/) trước khi dựa vào default.

Hai ngưỡng `segment.bytes` và `segment.ms` cũng có thể làm segment đóng sớm khi một trong hai đạt tới. Segment nhỏ giúp dọn theo lô nhỏ hơn nhưng buộc broker đóng và cấp phát file thường xuyên hơn, làm giảm hiệu quả ghi; segment lớn giảm số file nhưng khiến retention kém mịn. Sách lấy ví dụ topic ghi 100 MB mỗi ngày với segment 1 GB: phải mất khoảng 10 ngày mới đầy một segment; nếu sau đó segment còn cần đủ 7 ngày để quá hạn thì dữ liệu có thể nằm trên đĩa gần 17 ngày. Đây là phép minh họa theo giả định roll bằng kích thước. Không áp dụng nguyên kết quả đó cho Kafka 4.4: `segment.ms` có default 7 ngày và có thể roll segment ít dữ liệu sớm hơn; kiểm tra cả cấu hình hiệu lực lẫn nhịp kiểm tra retention của phiên bản đang chạy.

Segment còn là đơn vị định vị khi client tìm offset theo timestamp. Sách mô tả Kafka tìm segment có khoảng thời gian phù hợp rồi trả offset ở đầu segment làm điểm bắt đầu; consumer còn phải đọc tiếp để tìm record cần thiết. Do đó kích thước/nhịp roll ảnh hưởng độ thô của điểm bắt đầu và lượng dữ liệu phải quét, nhưng không làm timestamp thành một offset chính xác cho từng record. Đây là mô tả của phiên bản trong sách; kiểm tra API và hành vi client hiện tại nếu dựa vào độ chính xác hoặc hiệu năng của truy vấn timestamp.

Nếu nhiều partition lưu lượng thấp cùng được roll theo một mốc thời gian chung, nhiều file có thể đóng gần như đồng thời và tạo một đợt ghi/đóng file trên đĩa. Điều này khiến `segment.ms` không chỉ là núm điều khiển tuổi dữ liệu: khi đặt thời gian roll, hãy đo tác động I/O, nhất là trên broker có nhiều partition ít ghi.

## 16. Kích thước record phải vừa qua nhiều cửa

Khi ứng dụng bắt đầu gửi payload lớn hơn, lỗi “message too large” có thể đến từ producer, broker, topic hoặc consumer. Producer `max.request.size` giới hạn request/batch mà client gửi; broker `message.max.bytes` và cấu hình topic `max.message.bytes` giới hạn batch broker nhận; consumer có `max.partition.fetch.bytes` và `fetch.max.bytes` để điều chỉnh lượng dữ liệu fetch.

Các giới hạn có quan hệ nhưng không phải cùng một con số hay một đơn vị áp dụng. Cần xem payload sau serialization và compression, overhead của batch, phiên bản client, cũng như cách consumer xử lý một batch lớn. Kafka có ngoại lệ cho batch đầu tiên của một fetch để consumer có thể tiến lên, nên không nên hiểu fetch limit là phép cắt payload đơn giản. Tài liệu producer và consumer 4.4 là nguồn kiểm tra từng phía ([producer configs](https://kafka.apache.org/44/configuration/producer-configs/), [consumer configs](https://kafka.apache.org/44/configuration/consumer-configs/)).

Sách còn chỉ ra chi phí khi nâng giới hạn: request lớn giữ các thread xử lý kết nối và request bận lâu hơn, đồng thời làm các lần ghi đĩa lớn hơn. Giới hạn broker áp dụng cho record batch sau compression; `max.request.size` ở producer cũng giới hạn hiệu dụng kích thước batch chưa nén. Vì vậy phải phối hợp producer, broker/topic, consumer và replica fetch (`replica.fetch.max.bytes`), thay vì chỉ nới một phía. Trước khi tăng, đo batch thực, CPU, network và disk I/O; record lớn còn có thể làm egress và thời gian xử lý của mọi consumer tăng.

## 17. Bắt đầu tính capacity bằng workload

Trước khi chọn máy, mô tả workload: record trung bình và cực đại lớn bao nhiêu; có bao nhiêu record mỗi giây; lưu lượng tăng theo ngày thế nào; bao nhiêu producer/consumer; mỗi consumer đọc độc lập bao nhiêu dữ liệu; cần giữ dữ liệu bao lâu; replication factor bao nhiêu; và có dự kiến tăng partition không.

Đo lưu lượng ở đúng tầng. Nếu `write rate` đo payload trước nén, ổ đĩa có thể ghi ít byte hơn sau nén; nếu đo bytes đã nén, không nhân tỷ lệ nén lần nữa. Ví dụ bên dưới định nghĩa lưu lượng là **MiB/s thực sự được ghi vào log cho một bản sao**, sau serialization và compression. Đây là giả định quan trọng của phép tính.

Khi bắt đầu chọn máy, sách gom các nút thắt có thể chi phối hiệu năng thành dung lượng và tốc độ đĩa, memory, network, CPU và metadata mỗi broker phải quản lý. Kafka không có một cấu hình phần cứng bắt buộc áp dụng cho mọi workload; trước tiên cần xác định giới hạn nào thật sự quan trọng, rồi cân đối máy với ngân sách và kế hoạch tăng trưởng.

## 18. Partition quyết định song song, đồng thời tạo thêm chi phí

Một partition log nằm hoàn toàn trên một broker tại một thời điểm; replica có thể nằm ở broker khác. Nhiều partition cho phép chia tải producer/consumer và phân phối công việc, nhưng mỗi partition cũng mang metadata, segment, index, file và hoạt động nền. Tăng partition không tự làm một partition đơn lẻ nhanh hơn; nó tăng số luồng song song tối đa nếu ứng dụng và key phân bố đủ đều.

Số partition nên xuất phát từ mức song song cần, lưu lượng mỗi partition có thể gánh, thứ tự theo key, giới hạn tài nguyên và kế hoạch mở rộng. Sách minh họa cách ước lượng bằng mục tiêu đọc topic 1 GB/s và giả định mỗi consumer đọc được 50 MB/s từ một partition: phép chia cho ra khoảng 20 partition. Đây chỉ là ví dụ số học; năng lực consumer thực phải đo với database, CPU, network và logic ứng dụng thật. Cần tính cả throughput ghi, tài nguyên broker, network, IOPS và số partition trên mỗi node, không chỉ chia mục tiêu đọc cho một con số benchmark.

Khi chưa có số đo tốt, sách nêu kinh nghiệm rằng giữ lượng dữ liệu của mỗi partition dưới khoảng 6 GB cho mỗi ngày retention thường cho kết quả chấp nhận được. Đây là heuristic của tác giả, không phải giới hạn Kafka hay công thức sizing hiện hành. Sách cũng khuyên bắt đầu vừa phải rồi mở rộng khi phép đo cho thấy cần; mỗi partition bổ sung metadata, bộ nhớ và công việc điều phối, nên bắt đầu quá lớn có thể làm tăng chi phí vận hành mà chưa đem lại throughput hữu ích.

Khi tăng partition, hash-to-partition của key có thể đổi; Kafka không tự chia lại toàn bộ record cũ. Client cũng cần nhận metadata mới và consumer group cần phát hiện partition mới. Tài liệu Kafka 4.4 nêu thêm rủi ro với consumer `auto.offset.reset=latest`: record có thể được ghi vào partition mới trước khi consumer phát hiện partition ấy. Các topic nội bộ như `__consumer_offsets` do Kafka quản lý, không tự tăng partition. Vì vậy hãy dự trù partition trước, và nếu phải mở rộng thì đọc đầy đủ hệ quả cùng cách xử lý ở [basic operations 4.4](https://kafka.apache.org/44/operations/basic-kafka-operations/).



Sách ghi lại hai mốc về số replica partition: khuyến nghị trước đây là tối đa khoảng 4.000 replica mỗi broker và 200.000 mỗi cluster; tại thời điểm viết sách, môi trường được cấu hình tốt có thể hướng tới khoảng 14.000 mỗi broker và 1 triệu mỗi cluster. Đây là kinh nghiệm theo phiên bản và điều kiện triển khai của thời kỳ xuất bản, không phải giới hạn giao thức hay mức bảo đảm của Kafka hiện nay. Mỗi replica làm tăng metadata và công việc nền; hãy kiểm tra bộ nhớ, tải controller, thời gian khởi động/phục hồi, request queue và tải khi broker lỗi trên đúng phiên bản cùng topology của mình.

## 19. Chọn số broker từ capacity và failure domain

Broker cần đủ sức giữ replica, phục vụ request, nhận replication traffic và duy trì khoảng trống khi node bảo trì hoặc lỗi. Replication factor 3 cần ít nhất ba broker có thể đặt ba bản sao khác nhau cho mỗi partition; nhưng có đúng ba broker không tự chứng minh cluster chịu được mọi lỗi. Ta còn phải xét cách replica được đặt qua rack/zone và tải còn lại trên các broker đang hoạt động.

Nhiều broker giải quyết hai nhu cầu khác nhau: chia tải qua nhiều máy và giữ bản sao ở nơi khác khi một hệ thống lỗi. Replication còn cho phép bảo trì broker mà client tiếp tục hoạt động nếu số replica, ISR, placement và headroom đáp ứng được failure policy. Có replica không tự đảm bảo mọi thao tác bảo trì đều trong suốt; guarantee vẫn phụ thuộc topology và cấu hình acknowledgement.



Hình 2-2 trong sách cho thấy producer ghi vào các partition được đặt trên ba broker, rồi consumer đọc từ các partition ấy. Hình minh họa việc chia tải qua nhiều broker; nó không vẽ các bản sao replica, nên riêng hình này không chứng minh khả năng chịu lỗi hay replication.

Sách đưa ra phép tính đáy đơn giản: cần giữ 10 TB và mỗi broker chứa được 2 TB thì cần ít nhất 5 broker khi chưa tính replica. Với replication factor 2, lượng log copy tăng gần gấp đôi, nên phép tính dung lượng cần khoảng 10 broker. Đây chỉ là mức tối thiểu theo dung lượng danh nghĩa: còn phải trừ phần đĩa dành cho khoảng trống, tính tải lệch, recovery/reassignment và failure domain. Sau đó kiểm tra riêng xem số broker đó có đủ network, CPU và I/O cho request hay không.

## 20. Đĩa: phân biệt dung lượng với tốc độ

Dung lượng trả lời “giữ được bao lâu trước khi đầy”; throughput và latency trả lời “ghi/đọc có theo kịp tải không”. Ổ lớn nhưng chậm vẫn có thể làm produce latency tăng. Ổ nhanh nhưng quá nhỏ vẫn hết chỗ trước thời hạn retention.

Kafka ghi tuần tự theo log segment, nhưng tổng I/O còn có replica fetch, consumer fetch, index, recovery, compaction, reassign và hoạt động của hệ điều hành. Nhiều data directory có thể tăng băng thông nhưng partition thường nằm trọn trong một directory; phân bố tải lệch sẽ làm một ổ nóng hơn. Đo từng thiết bị và nhìn request latency, queue, throughput cùng disk utilization trong chính workload dự kiến.

Khi producer chờ broker xác nhận, thời gian append/ghi ở broker đi vào latency mà ứng dụng quan sát; ý nghĩa của xác nhận còn phụ thuộc `acks` và trạng thái ISR, chứ không mặc nhiên chứng minh dữ liệu đã qua mọi lớp flush của thiết bị. Sách mô tả SSD có lợi khi cần thời gian truy cập thấp và khi broker phục vụ số lượng client rất lớn; đây là quan sát theo workload/phần cứng của thời điểm xuất bản, nên vẫn cần benchmark hiện tại.

Sách đối chiếu HDD và SSD theo hai lợi ích: SSD thường có seek/access time thấp hơn nên phù hợp khi cần hiệu năng; HDD thường có chi phí thấp hơn trên mỗi đơn vị dung lượng nên có thể hợp với workload ưu tiên lưu nhiều dữ liệu và ít truy cập hơn. Nhiều HDD, nhiều data directory hoặc RAID có thể tăng thông lượng, nhưng kết quả còn phụ thuộc loại ổ, controller, giao tiếp và cách partition được đặt. Benchmark trong sách thuộc phần cứng tại thời điểm xuất bản; chọn thiết bị bằng phép đo trên tải hiện tại, không bằng một con số cố định.

## 21. Tính dung lượng log theo retention

Nếu một topic ghi `R` byte mỗi giây cho **một bản sao**, giữ trong `T` giây, có `P` partition và replication factor `F`, ước lượng sơ bộ là:

```text
primary log bytes = R × T
bytes per partition per replica ≈ (R × T) / P
cluster bytes across replicas ≈ R × T × F
```

Sau đó cộng phần dành cho segment/index, biến động lưu lượng, mất cân bằng, recovery/reassignment và khoảng trống không nên sử dụng. Hệ số dự phòng là quyết định vận hành cần công khai; phép nhân với replication factor chỉ tính số bản sao của log, không biến cluster thành một dự trữ capacity tự động.

Ước lượng này dùng tải trung bình. Nếu đỉnh kéo dài hơn, thời gian lưu cần tính theo tuổi dữ liệu chứ không phải một rate đẹp trên dashboard. Với nhiều topic, tính từng topic theo retention, partition và replication riêng rồi mới cộng. Không giả định tất cả topic có cùng kích thước record, growth hoặc chính sách cleanup.

Sách minh họa phép tính đơn giản: nếu một broker nhận 1 TB log mỗi ngày và cần giữ 7 ngày, riêng log cần tối thiểu 7 TB dung lượng khả dụng. Sau đó cộng ít nhất 10% cho file khác và thêm khoảng trống cho biến động hoặc tăng trưởng. Hãy giữ đúng phạm vi của phép tính: nếu 1 TB/ngày là số byte log thực sự nằm trên broker, phép nhân cho ra dung lượng của broker đó; nếu đây là throughput đầu vào toàn cluster, phải phân bổ partition và tính replica trên từng broker. Không nhân replication factor hai lần khi rate đầu vào đã tính các bản sao.

## 22. Retention là thời gian khôi phục cho consumer

Retention không chỉ là bài toán tiết kiệm ổ. Nó quyết định một consumer chậm hoặc ngừng chạy bao lâu còn có thể quay lại đọc lịch sử trong log. Nếu consumer có thể ngừng 24 giờ và cần thêm 8 giờ để xử lý phần backlog, retention phải đủ cho cả thời gian gián đoạn lẫn thời gian catch-up, cộng biên cho đỉnh tải và sai lệch vận hành.

Consumer chỉ bắt kịp nếu tốc độ xử lý khi phục hồi cao hơn tốc độ record mới đi vào. Nếu nguồn liên tục ghi 10 MB/s mà consumer hồi phục cũng chỉ xử lý 10 MB/s, backlog không giảm. Kafka không giữ segment vô hạn chỉ vì group đang chậm. Liên hệ retention với recovery objective và tốc độ xử lý thật, không chọn nó chỉ theo một con số ngày mặc định.

## 23. Ví dụ capacity: từ 2 MiB/s lên 5 MiB/s

Giả sử một topic ghi trung bình 2 MiB/s sau nén, giữ 48 giờ, có 6 partition và replication factor 3. Chưa tính margin:

```text
48 giờ = 172.800 giây
primary data = 2 × 172.800 = 345.600 MiB = 337,5 GiB
mỗi partition, mỗi bản sao ≈ 337,5 / 6 = 56,25 GiB
toàn cluster qua 3 bản sao ≈ 337,5 × 3 = 1.012,5 GiB
```

Nếu ta giả định thêm 30% khoảng trống vận hành, kế hoạch sơ bộ là khoảng 1.316 GiB, tức 1,29 TiB toàn cluster. Với ba broker cân bằng đều, mỗi broker dự kiến chứa khoảng 439 GiB của workload này sau phần dự phòng. Con số 30% chỉ là giả định của bài toán, không phải mức Kafka đảm bảo hay ngưỡng an toàn chung.

Bây giờ đổi một điều kiện: lưu lượng tăng từ 2 lên 5 MiB/s, còn retention, partition và replication giữ nguyên. Dung lượng tăng theo tỷ lệ `5/2 = 2,5`: log chính khoảng 843,75 GiB; toàn cluster có ba bản sao khoảng 2.531 GiB; cùng margin 30% là khoảng 3.290 GiB, hay xấp xỉ 3,21 TiB. Mỗi broker trong mô hình cân bằng cần khoảng 1,07 TiB cho topic này. Nếu tải lệch hoặc thời điểm dọn segment trễ, broker nóng nhất có thể cần nhiều hơn mức trung bình.

## 24. Retention theo byte được áp dụng trên từng partition

Trong ví dụ 5 MiB/s và 6 partition, nếu tải phân bố đều, mỗi partition ghi khoảng 0,833 MiB/s. Trong 48 giờ, một bản sao của partition đó đạt khoảng 140,6 GiB. Đây là cơ sở để suy ra `retention.bytes` theo partition nếu ta muốn thêm giới hạn dung lượng; không đặt toàn bộ 843,75 GiB làm giới hạn của từng partition.

Ví dụ trong sách làm rõ phạm vi: giới hạn 1 GB trên mỗi partition nhân với 8 partition cho trần lý thuyết 8 GB ở một bản sao của topic. Nếu tăng partition mà giữ nguyên giới hạn trên từng partition, tổng retention theo byte cũng tăng. Để ước lượng dung lượng toàn cluster, tiếp tục nhân số bản sao thực tế; khi chọn giới hạn per-partition, hãy xét tải không đều thay vì giả định mọi partition bằng nhau.

Tuy vậy, `retention.ms` và `retention.bytes` là ngưỡng để Kafka đủ điều kiện xóa segment cũ theo cleanup policy, không phải cam kết giữ chính xác một lượng record tới đúng mili giây. Segment đang hoạt động, kích thước segment, thời điểm chạy cleanup và độ lệch tải làm dung lượng quan sát được dao động. Luôn so sánh phép tính với `Size`, số segment, phần trăm giới hạn retention và dung lượng đĩa thực tế.

## 25. Mạng phải chở dữ liệu vào, replica và dữ liệu ra

Producer gửi dữ liệu vào broker đang dẫn từng partition. Với replication factor 3, mỗi record còn phải được truyền tới hai replica follower; vì vậy lưu lượng replication thô trong toàn cluster có thể gần `ingress × (F - 1)`, trước overhead giao thức và ảnh hưởng của compression. Consumer tạo thêm lưu lượng broker-to-client; nhiều consumer group độc lập có thể đọc cùng record và làm egress tăng đáng kể.



Sách minh họa rằng producer ghi 1 MB/s chưa có nghĩa broker chỉ cần chở 1 MB/s: từng consumer group độc lập có thể đọc lại toàn bộ luồng và làm tăng egress; replication giữa broker và mirroring sang cluster khác cũng dùng network. Consumer trong cùng một group thường chia partition cho nhau, còn các group độc lập đọc cùng dữ liệu riêng. Vì vậy hãy nhân theo các luồng đọc độc lập thực tế, không đơn giản nhân theo tổng số process consumer. Đo tải đỉnh và lưu lượng giữa các zone/rack; một NIC gần bão hòa có thể làm replica tụt lại, kéo dài thời gian cluster ở trạng thái dễ tổn thương.

Sách khuyên dùng NIC 10 Gb/s và cảnh báo NIC 1 Gb/s dễ bị bão hòa. Đây là khuyến nghị phần cứng thuộc thời điểm xuất bản, không phải ngưỡng tối thiểu hiện hành. Hãy tính ingress, replication, từng luồng consumer, mirroring, TLS/protocol overhead và đợt phục hồi rồi benchmark giới hạn NIC cùng đường mạng thật.

Một ví dụ khác trong sách giả sử NIC của broker đã chạy ở 80% công suất lúc đỉnh, rồi hai consumer cùng cần đọc dữ liệu ở mức đỉnh. Câu hỏi cần đặt ra là tổng ingress, replication và egress có còn vừa trên đường mạng hay không; thêm broker chỉ giúp khi partition/leader và traffic thật sự phân bố được sang node đó. Đây là cảnh báo phải tính cả consumer, không phải quy tắc rằng cứ thêm một broker là năng lực luôn tăng gấp đôi.

## 26. Compression thay đổi CPU, mạng và đĩa cùng lúc

Nếu producer nén record batch trước khi gửi, broker có thể giữ nguyên compression codec (`compression.type=producer`) hoặc dùng chính sách topic/broker đã chọn. Tỷ lệ nén tốt giảm byte đi qua mạng và dung lượng log, nhưng mã hóa/giải mã tốn CPU. Dữ liệu vốn khó nén có thể nhận ít lợi ích mà vẫn tốn thời gian CPU.



Sách giải thích chi phí CPU trên broker bằng đường đi của batch nén: broker phải giải nén batch để kiểm tra tính hợp lệ và gán offset, rồi ghi batch ở dạng nén. Tài liệu Kafka 4.4 cũng nói broker giải nén batch để kiểm tra trước khi lưu compressed batch; định dạng hiện hành dùng CRC ở cấp batch. Vì vậy ý chính là compression tiết kiệm byte nhưng không miễn phí CPU, còn log không nhất thiết được lưu thành record không nén. Công việc chính xác phụ thuộc codec, chính sách nén ở topic/broker và phiên bản; đừng giả định mọi batch luôn phải đổi codec rồi nén lại theo cùng một đường cố định.

## 27. Bộ nhớ: heap JVM không phải toàn bộ cache của Kafka

Kafka dùng page cache của hệ điều hành để giữ các file log vừa ghi hoặc thường đọc. Vì vậy, RAM không chỉ dành cho heap Java: hệ điều hành, page cache, request buffers, client connections, compaction và các tiến trình đi kèm đều sử dụng bộ nhớ.

Sách gợi ý một ước lượng thô bằng throughput ghi nhân số giây muốn đệm, nhưng phép tính ấy chỉ giúp hình dung một phần nhu cầu. Nó không thay thế đo page cache, GC, active working set, request queue và hệ điều hành dưới tải. Để heap JVM quá lớn cũng có thể làm thay đổi hành vi garbage collection; đừng đồng nhất “cấp nhiều RAM hơn” với “Kafka sẽ nhanh hơn”.

Động cơ nằm ở đường đọc thường gặp: consumer theo sát cuối partition nên record gần đây có thể đã nằm trong page cache của hệ điều hành và đọc nhanh hơn việc lấy lại từ ổ. Sách đưa ví dụ nguồn-era một broker xử lý 150.000 message/giây ở 200 Mb/s với heap 5 GB; phần RAM còn lại có thể phục vụ page cache. Không dùng con số đó làm sizing hiện nay, nhưng cơ chế vẫn giúp giải thích vì sao JVM heap không nên chiếm toàn bộ RAM. Nếu đặt Kafka cùng ứng dụng có working set lớn, hai tiến trình tranh page cache và consumer có thể phải đọc đĩa thường xuyên hơn; hãy đo trên máy thật trước khi co-locate.

## 28. CPU và garbage collection phụ thuộc hình dạng workload

CPU xử lý request, serialization/conversion, TLS, compression, replication, compaction và quản lý nhiều kết nối. Payload nhỏ nhưng rất nhiều record có thể tạo overhead khác payload lớn với cùng số byte mỗi giây. Số partition, tần suất request, độ lệch key và consumer pattern cũng làm thay đổi tải.



Sách lưu ý CPU có thể chưa phải nút thắt đầu tiên khi cluster còn nhỏ, nhưng nhiều kết nối client và request có thể đổi điều đó. Theo dõi số client và consumer group cùng CPU, request queue, network processor, batch rate và latency; số byte mỗi giây không thể hiện hết chi phí xử lý khi record nhỏ hoặc request dày.

Broker cũng chạy trên JVM nên cần quan sát garbage collection (GC). G1 chia heap thành các vùng, thu hồi những vùng trẻ trong các pause ngắn và có thể đánh dấu, thu hồi một phần vùng cũ bằng công việc chạy đồng thời. G1 cân bằng mục tiêu độ trễ pause với throughput; nó không cam kết mọi pause luôn thấp hơn một ngưỡng. Công việc GC đồng thời vẫn dùng CPU mà broker cần cho request, compression và replication.

Ví dụ trong sách dùng máy 64 GiB RAM với heap 5 GiB, đặt `-Xms` bằng `-Xmx`, chọn G1, đặt `-XX:MaxGCPauseMillis=20` và `-XX:InitiatingHeapOccupancyPercent=35`. Phần lệnh ngay sau đó lại ghi `-Xms6g -Xmx6g`, nên văn bản và command sample không thống nhất về heap; cần giữ đây là một chỗ lệch trong nguồn, không tự chọn một con số để áp vào máy khác. Bộ tham số mẫu bắt đầu bằng `-server` và còn có `-XX:MetaspaceSize=96m`, `-XX:G1HeapRegionSize=16M`, `-XX:MinMetaspaceFreeRatio=50`, `-XX:MaxMetaspaceFreeRatio=80` và `-XX:+ExplicitGCInvokesConcurrent`. Chúng lần lượt đặt ngưỡng khởi đầu cho việc quản lý metaspace, kích thước vùng G1, khoảng tỷ lệ metaspace trống sau thu gom và cách xử lý lời gọi GC tường minh; ý nghĩa chi tiết có thể thay đổi theo JVM.

`MaxGCPauseMillis` là mục tiêu mềm, không phải giới hạn cứng. `InitiatingHeapOccupancyPercent` là ngưỡng khởi đầu cho concurrent marking; các JVM mới có thể tự điều chỉnh ngưỡng này sau khi quan sát workload. Một pause mục tiêu thấp hơn có thể buộc GC chạy thường xuyên hơn hoặc thu hồi ít hơn mỗi chu kỳ, đổi lại tăng chi phí và giảm throughput. `-Xms` bằng `-Xmx` giúp kích thước heap ổn định hơn, nhưng phần RAM còn lại vẫn phải đủ cho page cache, metaspace, direct buffer, thread stack và hệ điều hành.

Các con số là ví dụ cần hiểu, không phải công thức cấu hình. Tài liệu Java của Kafka 4.4 cũng đưa ra một bộ tùy chọn G1 tham khảo với heap 6 GiB và nhấn mạnh đây là ví dụ vận hành, không phải cam kết cho mọi cluster. Trước khi chỉnh, ghi baseline về GC pause p95/p99, tần suất young/mixed/full GC, heap sau thu gom, tốc độ cấp phát, CPU và produce/fetch latency; sau đó đổi từng biến trong môi trường thử và kiểm tra cả độ trễ lẫn throughput. Xem thêm [hướng dẫn G1 của JDK 25](https://docs.oracle.com/en/java/javase/25/gctuning/garbage-first-garbage-collector-tuning.html) và [khuyến nghị Java của Kafka 4.4](https://kafka.apache.org/44/operations/java-version/).

## 29. Giới hạn hệ điều hành và kernel phải được đo

Kafka mở file cho segment và connection, đồng thời ánh xạ index vào bộ nhớ. Khi số partition, segment và kết nối tăng, giới hạn file descriptor và memory mapping của hệ điều hành có thể chạm trước CPU hoặc dung lượng ổ. Tài liệu Kafka 4.4 nêu 100.000 file descriptor là một điểm bắt đầu để tính, không phải mức đủ cho mọi broker. Một segment Kafka cần hai index file được ánh xạ; một partition có một segment vì thế cần ít nhất khoảng hai vùng memory map, còn partition thực tế thường có nhiều segment. Ví dụ 50.000 partition × hai index map đã xấp xỉ 100.000 vùng, trước khi tính segment khác, thư viện và kết nối. Hãy tính từ số partition, segment, connection của cluster thật rồi theo dõi `vm.max_map_count`; mức mặc định Linux hiện được tài liệu kernel ghi là 65.530.



Sách nhắc rằng Linux thường tự điều chỉnh virtual memory; tuning chỉ nên bắt đầu khi workload Kafka và phép đo cho thấy cần, đồng thời phải theo hướng dẫn của distro. Sách nói swap không bắt buộc: bỏ swap có thể tránh đưa page ra đĩa, còn giữ swap có thể tạo một lớp đệm trước khi hệ điều hành phải kill tiến trình vì hết bộ nhớ. Nếu hệ thống phải swap thường xuyên, độ trễ và page cache vẫn bị ảnh hưởng. Hai ví dụ trong sách là `vm.swappiness=1` để giảm khả năng swap làm tranh chấp page cache và `vm.dirty_background_ratio=5` thay vì giá trị mặc định 10 để background writeback bắt đầu sớm hơn. Đây là khuyến nghị của sách trong môi trường xuất bản, không phải cấu hình mặc định cho máy hiện nay.

Kernel hiện hành định nghĩa `swappiness` là chi phí I/O tương đối giữa swap và filesystem paging, trong khoảng 0–200; giá trị tối ưu phụ thuộc workload. `0` trì hoãn việc khởi động swap cho tới khi free/file-backed pages xuống dưới high watermark, nên không đồng nghĩa với tắt swap. Với dirty pages, `dirty_background_ratio` là ngưỡng phần trăm của lượng bộ nhớ khả dụng mà tại đó flusher nền bắt đầu ghi; `dirty_background_bytes` là cách đặt ngưỡng theo byte và hai cách này loại trừ nhau. `dirty_ratio` là ngưỡng cao hơn, tại đó tiến trình đang tạo ghi phải tự thực hiện writeback. Sách nêu 60–80 như một khoảng có thể cân nhắc cho `dirty_ratio`; con số lớn cho phép tích lũy burst lớn hơn nhưng cũng có thể khiến tiến trình ghi gặp đợt I/O đồng bộ dài khi chạm ngưỡng. Ngưỡng được tính trên bộ nhớ khả dụng, không đơn giản là tỷ lệ của toàn bộ RAM. Kernel còn có các cặp `dirty_bytes` và `dirty_background_bytes`; mỗi cặp ratio/bytes chỉ dùng một cách đặt tại một thời điểm.

Sách cũng khuyên `vm.overcommit_memory=0`. Trong kernel hiện hành, chế độ `0` dùng heuristic để quyết định có chấp nhận cấp phát địa chỉ ảo hay không; `1` cho phép overcommit rộng hơn, còn `2` áp dụng chính sách hạn chế chặt hơn. Đây là kế toán cấp phát, không phải phần RAM được dành riêng cho Kafka và cũng không bảo đảm tiến trình sẽ không gặp memory pressure. Trước khi đổi, hãy kiểm tra cách ứng dụng cấp phát, heap JVM, direct memory, page cache và giới hạn container.

Sách đưa ra thêm các giá trị network theo thời điểm xuất bản: socket buffer mặc định 128 KiB, trần 2 MiB, TCP `rmem`/`wmem` theo bộ ba `4096 65536 2048000`, bật TCP window scaling, tăng `tcp_max_syn_backlog` trên 1024 và `netdev_max_backlog` trên 1000 khi có burst. Ý tưởng là cho phép TCP giữ đủ dữ liệu trên đường truyền có bandwidth-delay product lớn và cho kernel hấp thụ đợt packet đến nhanh; buffer lớn hơn cũng có thể tiêu thụ nhiều RAM khi có nhiều socket. Kernel hiện có TCP receive-buffer autotuning; giới hạn `tcp_rmem`/`tcp_wmem` tương tác với `net.core.rmem_max`/`wmem_max`, và một ứng dụng đặt buffer bằng `setsockopt` có thể làm thay đổi hành vi autotuning. Các giá trị trong sách không phải mặc định Linux hiện nay: trước tiên đo RTT, throughput, retransmission, socket memory, packet drops và queue pressure; chỉ nâng giới hạn khi phép đo chỉ ra điểm nghẽn. Xem [tài liệu VM sysctl](https://docs.kernel.org/admin-guide/sysctl/vm.html) và [IP sysctl](https://docs.kernel.org/networking/ip-sysctl.html) của kernel.

## 30. Mặc định flush và replication bảo vệ hai failure khác nhau

Kafka ghi dữ liệu qua filesystem; hệ điều hành có thể giữ các trang ghi trong page cache trước khi đẩy xuống thiết bị. `fsync` ép xác nhận dữ liệu đã được flush theo semantics của storage, nhưng gọi quá thường xuyên có thể ảnh hưởng latency và throughput. Replication bảo vệ trước một số lỗi node/đĩa bằng cách có bản sao ở nơi khác; flush cục bộ và replication vì vậy xử lý những failure boundary khác nhau.

Không suy ra “có replica nên không cần quan tâm persistence” hoặc “đã fsync nên không cần replica”. Kết quả phụ thuộc `acks`, ISR, chính sách leader, ổ đĩa, cache controller, power-loss behavior và failure model. Sách giải thích các lựa chọn flush; trước khi dùng cấu hình cụ thể, kiểm tra broker config của phiên bản hiện hành và chính sách durability của workload.

## 31. Disk layout, filesystem và RAID tạo ra các đánh đổi khác nhau

Kafka có thể đặt nhiều `log.dirs`, nhưng partition được đặt trọn trong một data directory. Do đó, nhiều ổ chỉ giúp nếu throughput và phân bố replica trên các ổ hợp lý. Một partition nóng vẫn có thể làm một directory quá tải dù các ổ khác còn rảnh.

RAID có thể thay đổi khả năng cân bằng và chịu lỗi, nhưng cũng có overhead, giảm dung lượng hữu dụng hoặc làm rebuild tiêu tốn I/O. Kafka replication và RAID không phải hai cái tên cho cùng một tính năng: replication là bản sao ở mức partition/cluster, còn RAID xử lý nhóm thiết bị trong một máy. Chọn theo kiểm thử latency, failure handling và phương án khôi phục của hệ thống.

Filesystem cũng tác động đến cách writeback và metadata được ghi. Sách so sánh XFS với Ext4 trong workload Kafka của thời điểm xuất bản: XFS thường đạt throughput tốt với ít tuning, còn Ext4 có thể tăng chu kỳ `commit` để bớt flush metadata. Đây là kết quả workload cụ thể, không chứng minh XFS luôn nhanh hơn hay Ext4 luôn kém an toàn. Cả hai có cơ chế trì hoãn cấp phát block; trì hoãn giúp gom các lần ghi và chọn vị trí tốt hơn, nhưng dữ liệu còn bẩn trong page cache chưa được `fsync` vẫn có thể mất khi mất điện.

Trên Ext4, chế độ mặc định `data=ordered` ghi dữ liệu liên quan trước khi commit metadata journal; journal chủ yếu bảo vệ tính nhất quán metadata, không phải bản sao của toàn bộ Kafka log. Tham số `commit=` giới hạn tuổi tối đa của một transaction metadata (mặc định 5 giây trong tài liệu kernel), nhưng tăng giá trị không thay thế `fsync` và có thể làm cửa sổ mất metadata dài hơn. Vì vậy, không sao chép gợi ý “đặt lớn hơn 5 giây” của sách nếu chưa xét durability, thiết bị và hành vi crash. XFS có delayed allocation và các option riêng như `allocsize`; option `largeio` chỉ ảnh hưởng giá trị I/O block-size được báo trong một số cấu hình stripe/allocsize, không phải nút tăng tốc tổng quát. Kiểm tra tài liệu filesystem của kernel và benchmark bằng đúng thiết bị, mount options, pattern ghi và workload Kafka.

Sách khuyên mount `noatime` vì Kafka không cần biết thời điểm segment được đọc và vì việc cập nhật access time có thể tạo thêm ghi metadata. Trên Linux hiện nay, `relatime` thường đã giảm số lần cập nhật `atime`; `noatime` tắt cập nhật hoàn toàn và có thể ảnh hưởng công cụ khác cần dấu thời gian truy cập. Đo lợi ích thực tế trước khi thay mount option. Xem [tài liệu Ext4](https://docs.kernel.org/admin-guide/ext4.html), [tài liệu XFS](https://docs.kernel.org/admin-guide/xfs.html) và [cách Linux xử lý atime](https://docs.kernel.org/filesystems/path-lookup.html).

## 32. Đặt broker qua zone/rack và hạ tầng vật lý độc lập

Nếu mọi replica của partition nằm trong cùng một rack, một lỗi điện hoặc switch có thể làm mất tất cả cùng lúc. Kafka có thể dùng thông tin rack để đưa replica tới các failure domain khác nhau, nhưng cấu hình nhãn rack không tự tạo thêm zone hay bảo đảm replication factor được đáp ứng.

Khi thiết kế, lập bản đồ broker → máy → rack/zone, rồi kiểm tra placement thực tế của từng partition. Tài liệu Kafka 4.4 nói rack constraint được áp dụng khi tạo hoặc sửa topic, hay khi replica được phân phối lại; chỉ đặt `broker.rack` lên broker không tự di chuyển các replica đã nằm sai chỗ. Vì vậy, kiểm tra assignment hiện tại và chủ động chạy reassignment khi cần. Mỗi partition có thể trải trên tối đa `min(số rack, replication factor)` rack; nhãn chỉ có ý nghĩa nếu phản ánh đúng failure domain vật lý.

Sách còn nhấn mạnh nguồn điện và mạng: broker ở rack khác nhau vẫn có thể cùng mất nếu dùng chung mạch điện hoặc switch. Hai nguồn điện đi qua hai mạch, switch dự phòng, hai đường network và bonded interface giảm một số single point of failure, nhưng chỉ khi các đường đó thật sự độc lập. Ghi rõ broker nào dùng chung rack, circuit, switch và uplink; sau đó kiểm tra cluster còn đủ dung lượng khi một domain mất. Công cụ cân bằng có thể giúp duy trì rack awareness sau khi topology đổi, nhưng không tự tạo hạ tầng độc lập. Controller voters cũng có failure-domain yêu cầu riêng với data replicas; xem bài KRaft để không gộp hai quorum.

## 33. Cloud và dịch vụ được quản lý chuyển đổi phần việc

Chương 2 của sách dùng ví dụ Azure và AWS để cho thấy Kafka phụ thuộc vào CPU, memory, network và disk do hạ tầng cung cấp. Trong cloud, ta phải cộng thêm kích cỡ máy, giới hạn network của instance, loại volume, quota, latency giữa zone, giá egress và chi phí lưu dữ liệu. Tên dịch vụ hoặc loại máy trong sách có thể đã đổi.



Các ví dụ Azure/AWS trong sách cho thấy hai quyết định có thể tách nhau: dung lượng/thời gian lưu dữ liệu và hiệu năng producer cần, nhất là độ trễ ghi. SSD nhanh hơn có thể cần cho workload nhạy latency; volume dung lượng lớn hoặc rẻ hơn có thể phù hợp khi chấp nhận độ trễ cao hơn. Tên dòng VM, loại volume và SLA nêu trong sách đã thuộc thời điểm xuất bản; cần kiểm tra tài liệu cloud hiện hành và tính cả quota, network của instance, giá lưu trữ/egress cùng cách phục hồi broker.

Ví dụ Azure trong sách tách loại máy ảo khỏi lựa chọn đĩa: bắt đầu từ dung lượng retention rồi xét latency producer; Premium SSD hoặc Ultra SSD được nêu cho I/O nhạy độ trễ, còn Managed Disks và Blob Storage là các tên giải pháp được sách nêu cho nhu cầu khác. Sách còn khuyên đặt node trong availability set và cảnh báo dữ liệu trên ephemeral disk có thể mất khi VM được di chuyển. Các dòng VM như Standard D16s v3 và D64s v4, sản phẩm và cam kết SLA là ví dụ của thời điểm xuất bản, không phải lựa chọn hiện hành.

Ví dụ AWS đối chiếu instance có local SSD với EBS: local SSD có thể cho throughput/latency tốt hơn nhưng dung lượng retention bị giới hạn bởi ổ cục bộ; EBS cho phép chọn dung lượng lưu khác nhưng hiệu năng phụ thuộc cấu hình volume và instance. Sách nêu m4, r3, i2 và d2 để minh họa các mức đánh đổi; những tên này đã thuộc thời điểm xuất bản. Nếu dùng đĩa tạm, phải tính cả việc mất một bản sao khi instance bị thay hoặc di chuyển và khả năng phục hồi từ replica khác.

Không hiểu ví dụ object storage như Azure Blob là volume có thể gắn thẳng làm Kafka `log.dirs`. Trong Kafka 4.4, tiered storage giữ local tier trên đĩa broker và đưa completed segment sang remote tier qua `RemoteStorageManager`; tính năng này cần được cấu hình rõ và Kafka không kèm sẵn một implementation remote storage tổng quát. Hãy phân biệt block storage làm thiết bị local với object storage dùng trong kiến trúc tiered storage.

## 34. Đọc danh sách công cụ trong phụ lục như bản đồ hệ sinh thái

Phụ lục B sắp công cụ quanh những câu hỏi khác nhau: thuê hay tự vận hành Kafka, triển khai và quản trị cluster, quan sát dữ liệu, kết nối từ ứng dụng, hay xử lý luồng. Sách nêu Confluent Cloud, Aiven, CloudKarafka, AWS MSK, Azure HDInsight và Cloudera ở nhóm nền tảng; Strimzi, AKHQ, JulieOps, Cruise Control và Conduktor quanh triển khai/quản trị; Xinfra Monitor, Burrow, Datadog, Streams Explorer và `kcat` quanh monitoring/khám phá dữ liệu. Đây là danh sách để người đọc tự tìm hiểu, không phải lời chứng thực hay khuyến nghị chọn các sản phẩm đó. Tên và mô tả phản ánh thời điểm xuất bản; trước khi quyết định cần kiểm tra tình trạng duy trì, phiên bản Kafka/client được hỗ trợ, bảo mật, cách vận hành và chi phí hiện tại.

Nhóm client gồm `librdkafka`, Sarama và `kafka-python`. Chúng nhắc ta rằng ứng dụng có thể dùng thư viện Kafka ngoài Java, nhưng lựa chọn client còn phụ thuộc ngôn ngữ, API, phiên bản broker và mức hỗ trợ cần thiết. Phần cuối chuyển sang xử lý luồng: sách giới thiệu Samza, Spark, Flink và Beam, nhưng chúng không cùng một loại thành phần.

Theo mô tả trong sách, Kafka Streams là thư viện xử lý luồng của dự án Kafka; Samza chia sẻ một số ý tưởng với nó nhưng chạy trên YARN và cung cấp cả framework để ứng dụng hoạt động. Spark xử lý luồng theo micro-batch nên có độ trễ cao hơn xử lý từng sự kiện; đổi lại, sách mô tả khả năng khôi phục bằng cách chạy lại dữ liệu, hỗ trợ Lambda architecture và cộng đồng rộng. Flink được giới thiệu cho độ trễ thấp; sách liệt kê YARN, Mesos, Kubernetes và cluster độc lập làm môi trường chạy, cùng API cấp cao cho Python và R. Beam là mô hình lập trình thống nhất cho batch lẫn stream, không tự xử lý dữ liệu: một runner như Samza, Spark hoặc Flink mới thực thi pipeline. Đây là mô tả lựa chọn ở thời điểm xuất bản, không phải bảng xếp hạng hiện tại.

Khi chọn framework, hãy bắt đầu từ độ trễ cần đạt, state và recovery, môi trường triển khai, API đội ngũ có thể vận hành, cùng phần hạ tầng phải tự chịu trách nhiệm. Bài [chọn cách chạy xử lý sự kiện: consumer, FaaS hay framework luồng](/vi/notes/messaging/event-processing-frameworks-and-deployment-choices/) giải thích sâu hơn các khác biệt này.

## 35. Một quy trình chọn cấu hình có thể giải thích được

Thay vì bắt đầu bằng một file mẫu, lập bảng cho từng workload:

| Câu hỏi | Dữ liệu cần ghi |
| --- | --- |
| Tải ghi và đọc | byte/s, record/s, giờ cao điểm, tăng trưởng |
| Dữ liệu | kích thước trung bình/cực đại, compression, key distribution |
| Lưu trữ | partition, replication factor, retention theo thời gian/byte |
| Khả dụng | failure domain cần chịu, thời gian phục hồi, quorum |
| Tài nguyên | disk capacity/throughput, network, CPU, RAM, file/segment |
| Vận hành | version, update mode, giám sát, backup/restore, nâng cấp |

Sau đó tính tải và retained bytes; đặt topology đáp ứng failure model; xem đúng cấu hình theo phiên bản; thử một thay đổi có kiểm soát; rồi đo lại. Nếu thiếu dữ liệu như compression ratio hoặc consumer egress, hãy đánh dấu đó là giả định cần đo, thay vì lấp bằng một con số trông có vẻ chính xác.

Đối với thay đổi kernel, filesystem hay JVM, ghi baseline và kế hoạch hoàn tác trước khi thử. Pin rõ phiên bản Kafka, JDK, kernel và filesystem; đổi một nhóm tham số mỗi lần trong staging; so sánh latency, throughput, độ bền dữ liệu và mức sử dụng bộ nhớ. Chỉ giữ cấu hình khi phép đo xác nhận lợi ích trong failure model hệ thống cần chịu.

## 36. Làm lab theo ba mức để thấy giới hạn xuất hiện

**Mức 1 — local:** trên một thư mục dữ liệu mới, dùng quickstart Kafka 4.4 để khởi tạo cluster dùng một node. Chỉ chạy lệnh `format` một lần cho log directory rỗng của lab:

```bash
KAFKA_CLUSTER_ID="$(bin/kafka-storage.sh random-uuid)"
bin/kafka-storage.sh format --standalone \
  -t "$KAFKA_CLUSTER_ID" \
  -c config/server.properties
bin/kafka-server-start.sh config/server.properties
```

Trong terminal khác, tạo topic có một partition, RF=1 và retention một giờ:

```bash
bin/kafka-topics.sh --create \
  --topic capacity-lab \
  --partitions 1 \
  --replication-factor 1 \
  --config retention.ms=3600000 \
  --bootstrap-server localhost:9092
```

Gửi một record khoảng 16 KiB, rồi một record khoảng 256 KiB bằng cùng console producer:

```bash
python3 -c 'print("x" * 16384)' |
  bin/kafka-console-producer.sh --topic capacity-lab --bootstrap-server localhost:9092

python3 -c 'print("x" * 262144)' |
  bin/kafka-console-producer.sh --topic capacity-lab --bootstrap-server localhost:9092
```

Hai giá trị này nằm dưới giới hạn mặc định mà ta đã xem ở mục 16; lab đang so payload, chưa thử giới hạn tối đa. Để minh họa retention tăng từ một lên hai giờ, cập nhật cấu hình topic:

```bash
bin/kafka-configs.sh --bootstrap-server localhost:9092 \
  --entity-type topics --entity-name capacity-lab --alter \
  --add-config retention.ms=7200000
```

Lệnh thay đổi chính sách, không đặt trước hai giờ dữ liệu trên đĩa và không chứng minh segment bị xóa đúng mốc hai giờ. Nếu muốn tính dung lượng, phát record ở một rate giữ ổn định giữa hai lần chạy; tăng payload nhưng đổi đồng thời record/s sẽ làm ta không biết biến nào làm bytes/s thay đổi. Ghi version, RF, partition count, listener và vị trí log.

**Mức 2 — cluster thử nghiệm:** dùng nhiều broker và controller theo topology phù hợp với bài học; đặt RF lớn hơn 1; quan sát assignment, replication traffic và lỗi khi tắt một node. Nếu failure model yêu cầu, thử thêm tình huống mất một rack hoặc một đường mạng. Phải tắt có chủ đích và dùng dữ liệu thử; kết quả vẫn chỉ áp dụng cho topology và version đã dựng.

**Mức 3 — workload:** tăng dần throughput, payload, partition và retention; ghi disk growth, network in/out, CPU, memory, produce/fetch latency và consumer lag. Mỗi lượt chỉ thay một biến chính để biết ngưỡng nào tạo bottleneck. Benchmark này cho baseline của lab, không tự trở thành capacity guarantee production.

## 37. Quan sát nào giúp ta biết tài nguyên nào cạn trước?

Theo dõi đồng thời Kafka và hệ điều hành: bytes in/out từ client, bytes replication in/out, request/error rate, request queue, produce/fetch latency, disk usage, log size, disk latency, CPU, heap/GC, network saturation, offline partitions và consumer lag. Một metric đơn lẻ thường chưa chỉ ra nguyên nhân.

Ví dụ, tăng `BytesRejectedPerSec` gợi ý record batch vượt giới hạn kích thước; disk đầy cùng retention backlog gợi ý capacity/cleanup; `NetworkProcessorAvgIdlePercent` thấp hoặc request queue tăng có thể chỉ ra áp lực network processing; consumer lag tăng trong khi broker bình thường có thể thuộc consumer. Khi điều tra resource limit của work order này, thêm file descriptor đang mở, số vùng map, dirty pages/writeback, TCP memory và retransmission/drop, cùng phân bố GC pause và heap sau thu gom. Với cluster ZooKeeper đời cũ, đọc latency/timeout của ensemble cùng broker disconnect, offline partition và thay đổi controller; một process ZooKeeper đang chạy không chứng minh đường coordination khỏe. Kafka 4.0 trở đi không còn phụ thuộc ZooKeeper, nên theo dõi metadata quorum KRaft như ở mục 32. Hãy xem metric theo topic, broker, partition và thời gian, rồi so sánh với mốc workload; đừng đổi `sysctl`, mount option hay GC flag chỉ vì một counter tăng thoáng qua. Tài liệu [monitoring 4.4](https://kafka.apache.org/44/operations/monitoring/) liệt kê các metric broker/client hiện hành; cấu hình remote JMX cũng phải được bảo vệ.

## 38. Một broker local chứng minh được guarantee nào?

Giả sử local broker có một partition, replication factor 1, producer nhận acknowledgement, rồi consumer đọc lại record. Ta đã chứng minh broker chấp nhận request và record có thể được đọc từ log trong quá trình thử. Ta chưa chứng minh record còn khi máy mất ổ, topic phục vụ được khi broker dừng, hay controller/replica quorum chịu được một lỗi.

Nếu muốn chứng minh chịu lỗi, phải dựng nhiều node và đặt replica ở các failure domain phù hợp, rồi thử đúng tình huống mất node trong giới hạn của cấu hình. Một broker local là thí nghiệm tốt để hiểu Kafka; guarantee phải gắn với topology và failure được thử.

## 39. Tự kiểm tra: tăng payload nhưng giữ throughput không đổi

Một topic nhận cùng số byte mỗi giây như trước, nhưng kích thước record trung bình tăng gấp bốn. Có thể giữ nguyên disk capacity và network capacity không?

**Lời giải:** dung lượng log và số byte truyền không nhất thiết tăng gấp bốn nếu bytes/second sau serialization/compression thật sự giữ nguyên. Nhưng số record mỗi giây giảm, mỗi batch/request lớn hơn, buffer và giới hạn payload có thể bị chạm; thời gian serialization, compression, allocation và latency có thể đổi. Ta phải kiểm tra cả producer, broker/topic và consumer size limits, rồi đo CPU, batch size, request latency và memory. Câu trả lời phụ thuộc vào giả định “throughput không đổi” đang đo ở tầng nào.

## Nguồn và phạm vi phiên bản

Phần khái niệm cài đặt, cấu hình, phần cứng, cloud và công cụ được tổng hợp từ Chương 2, Phụ lục A và Phụ lục B của *Kafka: The Definitive Guide*, ấn bản thứ hai. Riêng danh mục hệ sinh thái ở Phụ lục B, PDF pp.666–674, được giữ như ảnh chụp theo thời điểm xuất bản; sách không bảo chứng hoặc khuyến nghị các công cụ được liệt kê. Các bước và thuộc tính có thể thay đổi theo phiên bản; hướng dẫn thực hành trong bài được đối chiếu với tài liệu Apache Kafka 4.4 về [quickstart](https://kafka.apache.org/quickstart/), [Java](https://kafka.apache.org/44/operations/java-version/), [broker configuration](https://kafka.apache.org/44/configuration/broker-configs/), [topic configuration](https://kafka.apache.org/44/configuration/topic-configs/), [producer](https://kafka.apache.org/44/configuration/producer-configs/), [consumer](https://kafka.apache.org/44/configuration/consumer-configs/), [hardware and OS](https://kafka.apache.org/44/operations/hardware-and-os/), [tiered storage](https://kafka.apache.org/44/operations/tiered-storage/), [Kafka design and compression](https://kafka.apache.org/44/design/design/), [record-batch format](https://kafka.apache.org/44/implementation/message-format/), [basic operations](https://kafka.apache.org/44/operations/basic-kafka-operations/) và [monitoring](https://kafka.apache.org/44/operations/monitoring/). Phần OS/JVM được kiểm tra thêm với [Linux VM sysctl](https://docs.kernel.org/admin-guide/sysctl/vm.html), [Linux IP sysctl](https://docs.kernel.org/networking/ip-sysctl.html), [Ext4](https://docs.kernel.org/admin-guide/ext4.html), [XFS](https://docs.kernel.org/admin-guide/xfs.html), [atime trên Linux](https://docs.kernel.org/filesystems/path-lookup.html) và [hướng dẫn G1 của JDK 25](https://docs.oracle.com/en/java/javase/25/gctuning/garbage-first-garbage-collector-tuning.html).

Appendix A của *Kafka: The Definitive Guide*, ấn bản thứ hai, PDF pp.658–665: WSL và Java native trên Windows, `JAVA_HOME`/`PATH`, giới hạn đường dẫn và script theo hệ điều hành, cùng các cách cài Homebrew/thủ công trên macOS. Các lệnh trong sách dùng Java 16, Kafka 2.8.0 và ZooKeeper; chỉ dùng chúng để hiểu thứ tự bước, không sao chép làm quickstart hiện tại.

Tài liệu Hardware and OS hiện hành vẫn có những đoạn mô tả kernel, công cụ và số liệu đo từ thời kỳ cũ. Bài này chỉ dùng các nguyên lý còn hữu ích để nhận diện tài nguyên và failure boundary; không biến giá trị benchmark hoặc lệnh tuning trong sách thành tiêu chuẩn triển khai mới.

Các phần ZooKeeper được giữ để đọc đúng bối cảnh và rủi ro của cluster trước Kafka 4.0. [Upgrade guide Kafka 4.4](https://kafka.apache.org/44/getting-started/upgrade/) xác nhận ZooKeeper mode đã bị gỡ; hướng dẫn không áp dụng cấu hình ensemble của sách cho cluster mới.

---
title: "Bảo mật Kafka: danh tính, quyền và dữ liệu"
category: "Messaging"
tags: ["kafka", "security", "tls", "sasl", "acl", "encryption"]
description: "Theo dấu một record từ client qua broker đến consumer để hiểu TLS, SASL, principal, ACL, mã hóa dữ liệu và cách triển khai bảo mật Kafka theo từng lớp."
updated: 2026-11-26
translationKey: "messaging/kafka-security-authentication-acls-and-encryption"
draft: false
---

Một producer cần ghi đơn hàng vào topic <code>orders-blue</code>. Trước khi broker nhận record, nhiều câu hỏi phải được trả lời: client đang kết nối với broker thật hay không, client là ai, danh tính đó được phép ghi topic nào, dữ liệu có bị đọc trên đường truyền không, và ai có thể xem lại những lần truy cập?

Kafka giải quyết các câu hỏi này bằng nhiều lớp. TLS bảo vệ kết nối; SASL hoặc chứng thư có thể xác thực client; principal mang danh tính qua request; authorizer kiểm tra quyền; log giúp điều tra; quota giới hạn mức tài nguyên một client có thể dùng. Không lớp nào thay thế tất cả lớp còn lại.

## 1. Bảo mật là thuộc tính của cả luồng dữ liệu

Một record không chỉ đi từ producer đến một broker. Producer kết nối tới listener, broker nhận request, leader ghi vào log, follower sao chép dữ liệu, consumer đọc lại, rồi ứng dụng có thể chuyển dữ liệu sang hệ thống khác. Kết nối quản trị, replication và trao đổi với controller cũng là một phần của hệ thống.

Nếu chỉ mã hóa client-to-broker nhưng để broker-to-broker chạy trên mạng không tin cậy, bản sao vẫn có thể lộ dữ liệu. Nếu producer được xác thực nhưng consumer không bị giới hạn topic, người dùng hợp lệ vẫn có thể đọc nhầm dữ liệu. Nếu ACL đúng nhưng credential nằm trong file công khai, kẻ khác có thể dùng chính danh tính đó.

Vì vậy, hãy vẽ toàn bộ đường đi của dữ liệu trước khi chọn cấu hình. Bảo vệ một cổng mà bỏ quên endpoint do broker quảng bá, controller listener hay JMX sẽ để lại một cửa khác.

## 2. Năm lớp trả lời năm câu hỏi khác nhau

Khi client Alice gửi record, Kafka và hạ tầng xung quanh cần giải quyết các việc sau:

| Lớp | Câu hỏi | Ví dụ |
|---|---|---|
| Authentication | Kết nối thuộc danh tính nào? | SASL xác thực user <code>alice</code> |
| Authorization | Danh tính đó được làm gì trên resource nào? | Alice được ghi <code>orders-blue</code> |
| Encryption | Người nghe lén có đọc được byte trên đường truyền không? | TLS mã hóa kết nối |
| Auditing | Ai đã thử thao tác nào, thành công hay bị từ chối? | Broker ghi authorization decision |
| Quota và giới hạn | Một client được dùng bao nhiêu tài nguyên? | Giới hạn kết nối hoặc băng thông |

Một cơ chế có thể hỗ trợ nhiều lớp nhưng kết quả vẫn cần được phân biệt. Chẳng hạn, TLS có thể xác thực broker và tùy chọn xác thực client bằng chứng thư; TLS không tự quyết định Alice có quyền đọc topic hay không.

## 3. Theo dấu một record trước khi đặt ACL

Giả sử Alice gửi đơn hàng. Client bắt đầu bằng địa chỉ bootstrap, xác lập kết nối tới một listener, rồi nhận metadata chỉ ra broker leader cho partition đích. Producer kết nối tới leader và gửi request. Broker xác thực connection, tạo principal, rồi hỏi authorizer xem principal ấy có quyền ghi topic hay không.

Nếu request được cho phép, leader append record vào log. Follower lấy dữ liệu từ leader qua kết nối broker-to-broker. Sau đó consumer Bob kết nối tới broker, được xác thực thành principal khác, và phải có quyền đọc topic. Nếu Bob tham gia consumer group, quyền trên group cũng có thể cần thiết.

Figure 11-1 trong sách còn vẽ một ứng dụng nội bộ đọc các record để tính metric theo thời gian thực. Hình cũng cho thấy leader cập nhật trạng thái partition và ISR vào ZooKeeper khi cần. Đây là kiến trúc của ấn bản sách: Kafka 4.4 dùng KRaft, trong đó controller quản lý metadata quorum. Luồng record qua leader, follower và consumer vẫn hữu ích để học; bước ghi ZooKeeper thì không phải cách mô tả cluster hiện hành.

Mỗi bước có endpoint, danh tính, quyền và dữ liệu riêng. “Kafka đã bật SSL” chưa cho biết tất cả các bước trên có được bảo vệ hay chưa.

## 4. Tách tính xác thực, riêng tư, toàn vẹn và sẵn sàng

Ta có thể biến mục tiêu bảo mật thành các câu hỏi có thể kiểm tra:

- **Client authenticity:** broker có bằng chứng Alice là Alice không?
- **Server authenticity:** client có xác minh mình đang nói chuyện với broker thật không?
- **Privacy:** người nghe trên mạng hoặc người lấy được ổ đĩa có đọc payload không?
- **Integrity:** có phát hiện byte bị sửa trên đường truyền hoặc trong message không?
- **Access control:** principal có quyền thực hiện đúng thao tác trên topic/group/cluster đó không?
- **Auditability:** ta có log đủ để xác định ai đã thử thao tác gì không?
- **Availability:** một user có thể chiếm hết kết nối hoặc làm broker quá tải không?

Không nên gom các mục tiêu này thành một nhãn “secure”. Ví dụ, TLS bảo vệ byte khi truyền nhưng Kafka không tự mã hóa log segment trên đĩa. ACL giới hạn request nhưng không bảo vệ broker khỏi quản trị viên có quyền shell trên máy.

Ở phần này, sách gợi ý kèm message digest khi gửi dữ liệu qua mạng không an toàn để phát hiện nội dung bị đổi. Digest không có khóa chỉ đáng tin khi giá trị đối chiếu được bảo vệ riêng: kẻ chủ động sửa message có thể tính lại digest rồi gửi cả hai. Vì vậy hash đơn thuần không xác thực người gửi và không đủ chống sửa đổi có chủ đích. Dùng TLS với kiểm tra peer đúng cách, hoặc MAC/chữ ký số phù hợp với threat model; MAC dùng khóa bí mật có thể kiểm tra cả tính toàn vẹn lẫn nguồn gốc message.

## 5. Bốn security protocol là bốn tổ hợp khác nhau

Kafka gắn transport với cơ chế xác thực qua listener:

| Protocol | Mã hóa truyền tải | Xác thực client | Phạm vi sử dụng |
|---|---|---|---|
| <code>PLAINTEXT</code> | Không | Không | Chỉ mạng kiểm soát và dữ liệu không nhạy cảm; không phù hợp làm cửa production |
| <code>SSL</code> | TLS | Có thể dùng client certificate | Client có thể xác minh broker; broker xác minh client nếu yêu cầu mTLS |
| <code>SASL_PLAINTEXT</code> | Không | SASL | Chỉ dùng khi mạng truyền tải đã được bảo vệ bằng một lớp khác |
| <code>SASL_SSL</code> | TLS | SASL, có thể kết hợp client certificate theo cấu hình hiện hành | Thường dùng khi cần password/token và mã hóa cùng lúc |

Tên cấu hình Kafka vẫn dùng chữ <code>SSL</code>, dù kết nối hiện đại dùng TLS. Chữ trong tên protocol không có nghĩa nên bật giao thức SSL cũ.

## 6. Listener là ranh giới kết nối, không chỉ là một port

Một broker có thể mở nhiều listener. Mỗi listener có tên, địa chỉ, port và một protocol riêng; ví dụ, <code>CLIENT</code> cho ứng dụng và <code>BROKER</code> cho replication. <code>listener.security.protocol.map</code> ánh xạ tên listener sang <code>SSL</code>, <code>SASL_SSL</code> hoặc protocol khác.

Tách listener giúp đặt chính sách khác nhau cho các luồng khác nhau. Client internet có thể cần SASL cùng TLS; replication nội bộ có thể dùng mTLS; controller listener chỉ dành cho trao đổi trong control plane. Nhưng tên listener không tự giới hạn mạng. Firewall, route, bind address và quyền truy cập vẫn phải khớp thiết kế.

Ví dụ này minh họa cấu hình ba đường kết nối như ví dụ trong sách, với tên và protocol tường minh:

```properties
# Fragment minh họa trên một broker; không phải cấu hình triển khai hoàn chỉnh.
listeners=EXTERNAL://0.0.0.0:9092,INTERNAL://10.0.0.2:9093,BROKER://10.0.0.2:9094
advertised.listeners=EXTERNAL://broker1.example.com:9092,INTERNAL://broker1.local:9093,BROKER://broker1.local:9094
listener.security.protocol.map=EXTERNAL:SASL_SSL,INTERNAL:SSL,BROKER:SSL
inter.broker.listener.name=BROKER
```

Broker mở listener theo địa chỉ trong <code>listeners</code>, còn <code>advertised.listeners</code> công bố endpoint mà client và broker khác sẽ dùng sau khi nhận metadata. Bản đồ gán <code>SASL_SSL</code> cho cửa ngoài, <code>SSL</code> cho hai luồng nội bộ; <code>inter.broker.listener.name</code> chọn <code>BROKER</code> cho việc replication giữa broker. Một client ở ngoài có thể bắt đầu như sau:

```properties
bootstrap.servers=broker1.example.com:9092,broker2.example.com:9092
security.protocol=SASL_SSL
```

Protocol phía client phải khớp listener mà nó kết nối tới. Ví dụ đã lược bỏ certificate, truststore, SASL mechanism và credential; nếu listener inter-broker dùng SASL, broker còn cần cấu hình xác thực cho phía client của kết nối đó. Có thể chọn protocol cho inter-broker bằng <code>security.inter.broker.protocol</code> thay cho tên listener, nhưng không đặt đồng thời hai thuộc tính này. Đây chỉ là mảnh minh họa: cấu hình KRaft còn có listener của controller như mục 8, còn địa chỉ quảng bá, firewall và quyền truy cập phải được thiết kế cho từng broker thật.

## 7. <code>advertised.listeners</code> cũng thuộc thiết kế bảo mật

Client dùng bootstrap server để bắt đầu, nhưng sau khi nhận metadata, nó kết nối tới hostname mà broker quảng bá. Vì vậy, danh sách <code>advertised.listeners</code> phải chứa endpoint mà client được phép và có thể kết nối tới.

Nếu bootstrap đi qua hostname an toàn nhưng metadata trả về địa chỉ nội bộ hoặc hostname không khớp certificate, kết nối tiếp theo có thể thất bại hoặc đi qua một mạng ngoài dự kiến. TLS hostname verification kiểm tra hostname đích với certificate; nó không sửa một listener được quảng bá sai.

Trước khi bật bảo mật, kiểm tra đường đi cả sau request metadata đầu tiên. Test bootstrap thành công một lần chưa chứng minh mọi broker leader đều dùng endpoint đúng.

## 8. Broker và KRaft controller có listener riêng

Trong Kafka hiện hành dùng KRaft, broker phục vụ client và replication; controller quản lý metadata quorum. <code>inter.broker.listener.name</code> chọn listener cho broker-to-broker. <code>controller.listener.names</code> xác định listener dành cho controller traffic. Hai ranh giới này không nên bị nhập thành một endpoint client công khai.

Client không cần kết nối trực tiếp vào controller listener. Broker và controller phải xác thực nhau, và controller network nên bị giới hạn trong control plane. Khi thay protocol hoặc port, hãy thay theo từng bước và giữ broker/controller liên lạc được trong suốt quá trình.

Dùng một listener riêng cho controller cũng giúp giới hạn thiệt hại: credential hoặc network access dành cho ứng dụng không nên tự động trở thành quyền tham gia metadata quorum.

## 9. Authentication tạo một principal cho connection

Khi xác thực thành công, Kafka gắn principal với connection. SASL có thể tạo principal như <code>User:alice</code>; mTLS có thể dùng distinguished name của certificate rồi áp dụng mapping rule để tạo tên ngắn hơn.

Principal là danh tính mà authorizer và một số quota dùng cho các request tiếp theo. Nó phải ổn định và phân biệt được service account, user và broker. Nếu hai ứng dụng dùng chung một credential, Kafka chỉ thấy một principal: log khó phân biệt ứng dụng, còn ACL không thể giới hạn hai workload độc lập.

Một thay đổi trong cách mapping certificate hoặc Kerberos principal có thể đổi tên mà ACL nhìn thấy. Hãy chốt quy ước principal trước khi tạo nhiều ACL phụ thuộc vào tên đó.

Kafka cũng cho phép thay cách tạo identity bằng thuộc tính broker <code>principal.builder.class</code>. Builder tùy chỉnh có thể chuẩn hóa certificate hoặc principal theo quy ước của tổ chức, nhưng authorizer và quota sẽ dùng chính identity nó trả về; lỗi mapping vì thế có thể đổi quyền truy cập. Trong KRaft, nếu broker cần chuyển principal đã tạo lên controller, builder tùy chỉnh phải hỗ trợ <code>KafkaPrincipalSerde</code> để tuần tự hóa identity đó. Chỉ dùng builder đã kiểm tra tương thích và giữ quy tắc mapping nhất quán trên các broker.

## 10. Kết nối không xác thực thường có principal <code>ANONYMOUS</code>

Listener <code>PLAINTEXT</code> không xác thực client. TLS listener cũng có thể không yêu cầu client certificate. Trong những trường hợp này, Kafka không thể suy ra user thật từ request; principal có thể là <code>User:ANONYMOUS</code>.

Broker chọn cách xử lý client certificate bằng <code>ssl.client.auth</code>. Với <code>required</code>, client phải gửi certificate được broker tin cậy; thiếu certificate hoặc certificate không hợp lệ thì handshake thất bại. Với <code>requested</code>, broker xin certificate nhưng vẫn cho client không có certificate kết nối; client đó tiếp tục mang principal <code>ANONYMOUS</code>. Với <code>none</code>, broker không yêu cầu certificate client. “Bắt buộc” và “tùy chọn” vì vậy tạo ra hai chính sách danh tính khác nhau.

Có encrypted connection không đồng nghĩa có authenticated client: server certificate có thể giúp client xác minh broker, nhưng broker vẫn chưa biết user nào đang kết nối. Ngược lại, SASL_PLAINTEXT có thể tạo danh tính SASL nhưng không mã hóa luồng byte.

Nếu nhiều client bị gom thành <code>ANONYMOUS</code>, ACL không thể tách quyền từng client. Xác minh cả transport và principal thực tế thay vì chỉ kiểm tra một cờ cấu hình.

## 11. TLS handshake xác lập niềm tin trước khi gửi request Kafka

Trong handshake TLS, client và broker thương lượng tham số mã hóa, kiểm tra certificate và tạo khóa phiên. Sau đó dữ liệu Kafka được mã hóa bằng khóa phiên đối xứng. Certificate dựa trên PKI giúp xác minh bên sở hữu private key; truststore xác định CA hoặc certificate nào client tin cậy.

Một certificate không tự chứng minh rằng bất kỳ hostname nào cũng là broker hợp lệ. Client cần xác minh chuỗi trust và tên server. Broker cũng chỉ xác thực client bằng certificate nếu listener được cấu hình yêu cầu mTLS.

Đừng nhầm ba file hoặc vai trò: keystore chứa identity/private key của bên sở hữu; truststore chứa CA/certificate mà bên đó chấp nhận; CA ký certificate để tạo chuỗi tin cậy.

## 12. Hostname verification ngăn client tin nhầm server

Client cần so hostname mà nó kết nối với identity trong certificate, thường là Subject Alternative Name (SAN). Nếu broker certificate chỉ có tên khác, đúng CA thôi vẫn chưa đủ: certificate hợp lệ cho một server khác.

Hostname verification giúp chống man-in-the-middle, nhất là khi DNS, routing hoặc proxy có thể đưa client đến nhầm endpoint. Tránh tắt <code>ssl.endpoint.identification.algorithm</code> chỉ để làm kết nối chạy được. Hãy sửa SAN hoặc hostname được quảng bá cho khớp.

Kafka client hiện bật xác minh hostname theo mặc định. Khi đổi bootstrap address hoặc listener, kiểm tra tên broker trong metadata cũng như tên ban đầu trong cấu hình client.

## 13. mTLS và SASL có thể bổ sung cho nhau

Với mutual TLS, broker kiểm tra certificate của client; client đồng thời kiểm tra certificate của broker. Với SASL, client trả lời thử thách xác thực theo cơ chế đã chọn. Kafka hiện cho phép dùng SASL trên listener TLS và có thể kết hợp client certificate khi cấu hình phù hợp.

Chọn cơ chế theo loại identity. mTLS phù hợp service-to-service khi PKI có quy trình cấp, thu hồi và xoay certificate; SASL/SCRAM hoặc OAuth có thể hợp với ứng dụng quản lý user/token. Kết hợp hai cơ chế làm tăng ràng buộc: vận hành phải duy trì cả certificate lẫn SASL credential, và principal mapping cần được hiểu rõ.

Sách minh họa cách một số cấu hình SASL_SSL dựa vào SASL thay client certificate. Tài liệu Kafka 4.4 hiện hành cho phép xem mTLS như một lớp có thể kết hợp; không suy rộng một cấu hình trong sách thành giới hạn của mọi release.

## 14. Chọn keystore, truststore và CA theo hướng xoay vòng

Mỗi broker cần certificate cùng private key. Client cần CA certificate để xác minh broker. Nếu broker xác thực client bằng mTLS, broker cần truststore chứa CA ký certificate client; khi TLS được dùng giữa các broker, truststore cũng phải tin CA ký certificate của các broker ngang hàng. Các certificate của cluster có thể cùng được một CA nội bộ ký, nhưng private key của CA phải được bảo vệ nghiêm ngặt hơn certificate công khai.

Luồng tạo certificate trong sách đi từ CA tới identity của broker: tạo key pair cho CA, xuất certificate công khai của CA, tạo private key và certificate-signing request (CSR) cho broker, nhờ CA ký CSR, rồi nhập certificate chain vào keystore của broker. Client đưa CA công khai vào truststore để xác minh broker. Khi dùng mTLS, làm luồng tương tự cho client certificate và đưa CA ký certificate client vào truststore của broker. Private key của CA chỉ dùng để ký; không phát nó cho broker hay client. Lệnh minh họa dùng CA tự ký, RSA 2048 bit và thời hạn một năm; đây là tham số của ví dụ, không phải chính sách mật mã bắt buộc cho mọi hệ thống.

Sau khi tạo store, broker và client trỏ tới chúng bằng các thuộc tính khác nhau. Đoạn dưới minh họa TLS dùng file PKCS12; các giá trị trong ngoặc nhọn là chỗ cần nạp secret an toàn, không phải password có thể chép nguyên vào file:

```properties
# Broker: identity của server nằm trong keystore
ssl.keystore.location=/run/secrets/broker.p12
ssl.keystore.type=PKCS12
ssl.keystore.password=<inject-securely>
ssl.key.password=<inject-securely>

# Broker dùng truststore để xác minh client certificate hoặc certificate của broker ngang hàng
ssl.truststore.location=/run/secrets/trusted-clients.p12
ssl.truststore.type=PKCS12
ssl.truststore.password=<inject-securely>
ssl.client.auth=required
```

Client chỉ cần truststore để xác minh certificate server nếu không dùng mTLS:

```properties
security.protocol=SSL
ssl.truststore.location=/run/secrets/broker-ca.p12
ssl.truststore.type=PKCS12
ssl.truststore.password=<inject-securely>

# Chỉ thêm khi broker yêu cầu client certificate
ssl.keystore.location=/run/secrets/app.p12
ssl.keystore.type=PKCS12
ssl.keystore.password=<inject-securely>
ssl.key.password=<inject-securely>
```

Với mTLS, broker cần trust CA cấp certificate client; nếu broker giao tiếp TLS với broker khác, truststore cũng phải tin CA ký certificate của các peer. Client cần keystore mang identity của nó khi broker yêu cầu client certificate. Nếu client chỉ xác minh server, nó không cần keystore. Thuộc tính <code>ssl.client.auth</code> đặt ở broker; <code>required</code> bắt client gửi certificate, còn hành vi <code>requested</code> được giải thích ở mục 10. Kafka 4.4 cho biết <code>ssl.truststore.password</code> có thể để trống, nhưng khi đó vẫn dùng truststore và bỏ kiểm tra tính toàn vẹn của file; vì vậy nên bảo vệ giá trị này. Mẫu trên dùng file PKCS12 theo quy trình sách, không bao gồm cấu hình listener, quyền file hay SASL.

SAN nên chứa DNS hoặc IP mà client thật sự dùng. Một wildcard certificate hoặc một keystore dùng chung cho nhiều broker giúp quản trị gọn hơn, như ví dụ trong sách, nhưng lộ một private key khi đó có thể cho phép giả mạo nhiều broker. Certificate riêng cho từng broker giới hạn phạm vi ảnh hưởng. Keystore cần quyền filesystem giới hạn; truststore thường không giữ bí mật nhưng quyết định certificate nào được tin. Kafka 4.4 hỗ trợ JKS, PKCS12 và PEM với SSL engine mặc định; hãy chọn đúng định dạng và bảo vệ private key theo cách triển khai thực tế.

Nếu CA đã có trong truststore mặc định của JVM, client có thể không cần khai báo truststore riêng. Khi dựa vào mặc định đó, danh sách CA được JVM tin cậy cũng trở thành một phần của chính sách tin cậy của ứng dụng; đừng bỏ qua bước kiểm tra trust root chỉ vì kết nối hoạt động.

Trước khi gia hạn, thử certificate mới trên đúng hostname, trust chain, format và Java/Kafka client đang dùng. Certificate hết hạn hoặc CA không được trust thường khiến handshake thất bại trước khi request Kafka tới được broker.

## 15. Gia hạn certificate cần tính tới connection đang sống

Thay file keystore không tự chứng minh mọi connection đang chạy đã dùng certificate mới. Kafka hỗ trợ cập nhật một số cấu hình keystore động theo từng broker/listener; các client cũng phải tin CA mới trước khi certificate mới được triển khai.

Một cách chuyển CA an toàn là cho truststore chấp nhận CA cũ và mới trong khoảng chuyển tiếp, triển khai certificate mới theo từng broker, xác nhận listener mới hoạt động rồi loại CA cũ. Kafka có thể cập nhật động một số cấu hình keystore theo broker/listener qua Admin API hoặc công cụ cấu hình; chỉ những thuộc tính hỗ trợ chế độ cập nhật đó mới đổi được như vậy. Sách minh họa cập nhật file keystore hiện có hoặc chuyển sang file phiên bản mới. Hãy kiểm tra update mode của thuộc tính và xác nhận certificate đang được listener phục vụ, thay vì cho rằng đổi file tự áp dụng.

Sách cho biết các tính năng Java TLS tiêu chuẩn có thể kiểm tra certificate bị thu hồi. Việc kiểm tra đó có chạy hay không phụ thuộc cấu hình và runtime; đừng giả định certificate đã thu hồi sẽ tự bị từ chối ở mọi cluster. Certificate ngắn hạn có thể giảm thời gian lộ khóa được sử dụng. Dù vậy, connection TLS đã xác thực trước đó có thể tiếp tục sống sau khi credential bị thu hồi. Thu hồi danh tính mới và cắt quyền của connection hiện tại là hai việc khác nhau; dùng ACL deny hoặc đóng connection theo quy trình ứng cứu phù hợp.

## 16. Mã hóa TLS có chi phí và mặt availability

TLS dùng CPU để mã hóa, giải mã và xử lý handshake. TLS handshake thường tốn công hơn dữ liệu đã có session, vì thế lượng connection mới tăng đột ngột có thể tạo tải lớn. Một số đường tối ưu I/O cũng không có cùng lợi ích khi TLS được bật. Sách ước lượng mức overhead có thể lên tới 20–30% tùy kiểu traffic; đó là quan sát của môi trường xuất bản sách, không phải hệ số cố định để dự trù cluster hôm nay.

Kafka 4.4 giải thích cụ thể một giới hạn: khi SSL bật, broker không dùng đường truyền zero-copy dựa trên <code>sendfile</code>, vì TLS được xử lý ở user space. Dữ liệu phải đi qua các bước xử lý TLS thay vì chuyển thẳng từ file descriptor này sang socket như đường zero-copy có thể làm. Đây là một phần chi phí tiềm năng, không có nghĩa mọi workload TLS đều chậm theo cùng một tỷ lệ; hãy đo throughput và CPU trên workload thật.

Kafka 4.4 mặc định cho phép <code>TLSv1.2</code> và <code>TLSv1.3</code>; giá trị <code>ssl.protocol</code> mặc định là <code>TLSv1.3</code>. Nếu cả hai đầu hỗ trợ TLS 1.3, chúng ưu tiên phiên bản đó; nếu không, cấu hình mặc định có thể thương lượng TLS 1.2. Phiên bản Java và cách đặt hai thuộc tính này ảnh hưởng kết quả. Đừng bật <code>TLSv1</code> hoặc <code>TLSv1.1</code> chỉ để tương thích một client cũ mà chưa cân nhắc rủi ro. <code>ssl.cipher.suites</code> mặc định để JVM cung cấp các suite có sẵn; chỉ giới hạn chúng khi có chính sách cần đáp ứng và đã kiểm tra tương thích. Sách gợi ý cipher mạnh với khóa mã hóa ít nhất 256 bit; hãy xem đây là hướng dẫn trong bối cảnh của sách, không phải bằng chứng độc lập rằng một cấu hình tuân thủ chuẩn. Nếu tổ chức có yêu cầu như FIPS, phải kiểm tra đúng JDK, provider và cipher suite được phê duyệt.

Không nên tắt TLS để chữa nghẽn mà chưa đo. Hãy theo dõi CPU, handshake failures, connection churn, request latency và network throughput. Connection quota giúp giới hạn tài nguyên theo client. <code>connection.failed.authentication.delay.ms</code> trì hoãn việc đóng connection sau lần xác thực thất bại để giảm nhịp retry quá nhanh; nó không thay thế quota, giới hạn mạng hay capacity planning.

Kafka không hỗ trợ TLS renegotiation theo phần bảo mật trong sách; đừng dựa vào renegotiation để thay identity hoặc xoay certificate. Dùng quy trình thay certificate/listener được phiên bản đang chạy hỗ trợ, rồi đo trên workload và phần cứng của mình.

## 17. SASL là framework; cơ chế bên trong mới quyết định cách đăng nhập

SASL chuẩn hóa bước xác thực trên một connection. Nó không tự chọn danh tính cho ta: broker bật một hoặc nhiều cơ chế trên listener, client chọn một cơ chế trong số đó, rồi cơ chế chịu trách nhiệm lấy và kiểm tra credential. Lớp truyền tải vẫn là quyết định riêng: <code>SASL_PLAINTEXT</code> không mã hóa byte; <code>SASL_SSL</code> đặt SASL bên trong TLS.

| Cơ chế | Danh tính được chứng minh bằng gì? | Bên kiểm tra credential |
|---|---|---|
| <code>GSSAPI</code> | Ticket Kerberos theo principal | KDC cấp ticket; broker xác minh qua Kerberos |
| <code>PLAIN</code> | Username và password | Broker hoặc callback handler |
| <code>SCRAM-SHA-256</code>/<code>SCRAM-SHA-512</code> | Challenge-response dựa trên password đã đăng ký | Kafka đối chiếu credential SCRAM |
| <code>OAUTHBEARER</code> | Bearer token | Broker validator kiểm tra token |

Các cơ chế giải quyết cách chứng minh danh tính, không cấp quyền truy cập topic. Sau bước này, Kafka tạo principal; authorizer mới quyết định principal đó có được đọc, ghi hoặc quản trị resource nào không.

JAAS mô tả login module và tùy chọn mà broker hoặc client dùng để có credential. Client thường đặt cấu hình trong <code>sasl.jaas.config</code>; như vậy hai client trong cùng process có thể đăng nhập bằng principal khác nhau. Tệp JVM-wide <code>java.security.auth.login.config</code> vẫn là một cách cấu hình, nhưng một client configuration riêng giúp phân tách danh tính và credential rõ hơn.

Trên broker, tên thuộc tính được gắn với listener và cơ chế, viết thường theo mẫu <code>listener.name.&lt;listener&gt;.&lt;mechanism&gt;.sasl.jaas.config</code>. Ví dụ <code>listener.name.external.gssapi.sasl.jaas.config</code> chỉ cấu hình GSSAPI ở listener <code>EXTERNAL</code>. Nếu bật nhiều cơ chế, mỗi cơ chế cần login module phù hợp; client không thể tự chọn một cơ chế mà listener chưa bật.

Callback handler cho phép thay cách lấy hoặc kiểm tra credential mà không phải tự viết lại giao thức SASL. Broker có thể cấu hình server callback theo listener và mechanism bằng <code>listener.name.&lt;listener&gt;.&lt;mechanism&gt;.sasl.server.callback.handler.class</code>; client dùng <code>sasl.client.callback.handler.class</code>. Server callback có thể kiểm tra password trong kho bên ngoài; client callback có thể lấy credential lúc mở connection từ secret manager. Các callback này trở thành một phần của đường đăng nhập: lỗi, timeout hoặc mất kết nối tới kho credential có thể làm connection mới thất bại. Giới hạn quyền đọc secret và không ghi JAAS properties chứa password vào log.

Kafka còn có <code>sasl.login.callback.handler.class</code> cho callback trong bước JAAS login, chẳng hạn lúc cơ chế cần lấy credential trước khi bắt đầu trao đổi SASL. Client dùng thuộc tính này ở cấu hình client; broker gắn nó với listener và mechanism theo mẫu <code>listener.name.&lt;listener&gt;.&lt;mechanism&gt;.sasl.login.callback.handler.class</code>. Đây là điểm gọi khác với <code>sasl.client.callback.handler.class</code> và <code>sasl.server.callback.handler.class</code>, vốn phục vụ callback của cơ chế SASL ở phía client/server. Chọn đúng điểm gọi theo nơi credential được lấy hoặc kiểm tra; callback tự viết không tự làm kho secret an toàn hơn.

Sách giới thiệu bốn cơ chế trên cùng JAAS/callback. Tài liệu Kafka 4.4 cũng liệt kê các cơ chế được tích hợp sẵn theo từng listener; cấu hình cụ thể phải khớp phiên bản client, broker và identity provider đang dùng.

## 18. GSSAPI/Kerberos dùng danh tính được KDC quản lý

Kerberos là lựa chọn phù hợp khi tổ chức đã vận hành Key Distribution Center (KDC), chẳng hạn dịch vụ Kerberos trong Active Directory. KDC quản lý principal và khóa dài hạn, sau đó cấp ticket để client và broker chứng minh danh tính mà không gửi password người dùng trong từng lần kết nối. Kafka dùng SASL/GSSAPI để gọi cơ chế Kerberos V5.

Một principal thường có dạng <code>kafka/broker-1.example.com@EXAMPLE.COM</code> cho broker hoặc <code>alice@EXAMPLE.COM</code> cho người dùng. Phần <code>kafka</code> là tên dịch vụ, hostname nhận diện broker, còn realm xác định miền Kerberos. Broker cần principal dịch vụ của chính nó và keytab chứa khóa tương ứng; mỗi broker nên có keytab riêng. Client cũng dùng principal riêng và keytab được cấp cho ứng dụng, hoặc ticket đã lấy trước, tùy cách chạy.

Luồng kết nối có thể hình dung như sau: ứng dụng đăng nhập với principal của nó; Kerberos/KDC giúp hai bên tạo và kiểm tra ticket; broker xác nhận ticket thuộc service principal của broker; sau đó Kafka gắn principal đã xác thực vào connection. Client cũng kiểm tra service principal/hostname của broker, nên service identity và tên endpoint phải nhất quán. Tài liệu Kafka hiện hành yêu cầu các host được phân giải bằng FQDN; tên trong bootstrap/advertised listener, DNS và principal không khớp có thể làm handshake thất bại hoặc chậm vì tra cứu reverse DNS. Chỉ đặt <code>rdns=false</code> trong <code>krb5.conf</code> khi đã xác định nguyên nhân là quy tắc phân giải tên, không dùng nó để che một sơ đồ DNS sai.

Cấu hình broker gắn JAAS với GSSAPI trên listener và chỉ tới keytab của broker. Tên dịch vụ Kafka phải trùng phần dịch vụ trong principal. Client đặt <code>sasl.mechanism=GSSAPI</code>, chọn protocol của listener và khai báo principal/keytab của riêng nó. Công cụ dòng lệnh có thể dùng ticket cache đã được cấp; tiến trình chạy lâu thường dùng keytab để tự đăng nhập và làm mới ticket. Nếu broker-to-broker dùng Kerberos, các broker cũng phải chọn GSSAPI cho giao tiếp liên broker và có service name/principal phù hợp.

Ví dụ tối giản dưới đây ghép broker listener <code>EXTERNAL</code> với keytab riêng. Các giá trị là placeholder; đường dẫn, realm, cơ chế được bật và protocol phải khớp với môi trường thật:

```properties
sasl.enabled.mechanisms=GSSAPI
listener.name.external.gssapi.sasl.jaas.config=com.sun.security.auth.module.Krb5LoginModule required \
  useKeyTab=true storeKey=true \
  keyTab="/run/secrets/broker.keytab" \
  principal="kafka/broker-1.example.com@EXAMPLE.COM";
sasl.mechanism.inter.broker.protocol=GSSAPI
sasl.kerberos.service.name=kafka
```

Thuộc tính listener/mechanism chỉ cấu hình JAAS cho listener ngoài; thuộc tính inter-broker chọn cơ chế cho kết nối broker với broker và cần đi cùng lựa chọn inter-broker transport của cluster. Khi triển khai listener nội bộ riêng, hãy cấu hình JAAS của listener đó tương ứng; ví dụ trên không tự tạo listener hay bật TLS.

Sau xác thực, Kafka thường dùng short name của principal làm tên user. Ví dụ <code>alice@EXAMPLE.COM</code> có thể trở thành principal Kafka <code>User:alice</code>. <code>sasl.kerberos.principal.to.local.rules</code> cho phép chuyển principal đầy đủ thành tên cục bộ theo quy tắc; thứ tự rule có ý nghĩa vì rule đầu tiên khớp sẽ được dùng. Thay mapping có thể làm ACL đang gắn với tên cũ không còn áp dụng, nên hãy xác minh principal cuối cùng trước khi cấp quyền.

Keytab có thể cho phép người giữ nó hành động thay principal, vì vậy chỉ tiến trình broker/client cần được đọc file. Dùng khóa sinh ngẫu nhiên theo quy trình KDC thay vì tự đặt secret dễ đoán; lên lịch cấp mới, thu hồi keytab cũ và giới hạn bản sao. Kerberos còn phụ thuộc DNS, KDC và đồng hồ đồng bộ: sai lệch đồng hồ vượt ngưỡng có thể khiến ticket bị từ chối và đồng hồ an toàn giúp ngăn replay. Theo dõi các dịch vụ này như dependency của Kafka, không chỉ theo dõi broker.

SASL/GSSAPI xác thực hai bên bằng Kerberos, nhưng cấu hình sách khuyến nghị <code>SASL_SSL</code> để mã hóa cả bước xác thực lẫn record Kafka truyền sau đó. Đừng suy ra rằng chỉ bật GSSAPI là mọi byte trên mạng đã được bảo vệ bằng TLS.

## 19. PLAIN cần TLS vì password nằm trong thông điệp SASL

SASL/PLAIN xác thực bằng username/password. Client gửi credential trong thông điệp xác thực để broker kiểm tra. Nếu lớp truyền tải không mã hóa, người quan sát mạng có thể đọc password; băm password ở kho phía server không che nội dung đang đi qua mạng. Vì vậy hãy dùng PLAIN trên <code>SASL_SSL</code>. PLAIN không tự mã hóa thông điệp Kafka sau khi đăng nhập và cũng không cấp quyền topic.

Cấu hình tích hợp sẵn dùng JAAS của broker làm kho mật khẩu. Các tùy chọn <code>user_alice</code> ánh xạ username Alice với password hợp lệ; broker cũng có thể có username/password riêng khi nó mở kết nối inter-broker bằng PLAIN. Cách này dễ hình dung trong một cluster nhỏ, nhưng bản sao credential nằm trong cấu hình của nhiều broker. Thêm hoặc xóa user phải được áp dụng đồng nhất; cấu hình JAAS tĩnh trong ví dụ sách còn cần khởi động lại broker. Quên một broker có thể làm cùng user đăng nhập được ở broker này nhưng thất bại ở broker khác.

Đây là hình dạng cấu hình để thấy hai loại credential nằm ở đâu. Password chỉ là placeholder; không ghi secret thật vào ví dụ, source control hay log:

```properties
# Broker: username/password này dùng khi broker khởi tạo kết nối liên broker.
listener.name.external.plain.sasl.jaas.config=org.apache.kafka.common.security.plain.PlainLoginModule required \
  username="broker-user" password="<broker-secret>" \
  user_Alice="<alice-secret>";

# Client Alice: credential broker đối chiếu với user_Alice ở trên.
security.protocol=SASL_SSL
sasl.mechanism=PLAIN
sasl.jaas.config=org.apache.kafka.common.security.plain.PlainLoginModule required \
  username="Alice" password="<alice-secret>";
```

<code>username</code>/<code>password</code> ở phía broker là danh tính broker dùng khi nó tự đăng nhập; mỗi <code>user_&lt;tên&gt;</code> là một credential client mà broker chấp nhận. Nếu listener nội bộ dùng PLAIN, listener đó cũng cần JAAS và credential phù hợp. Đây là kho built-in kiểu sách, không thay cho secret store hoặc quy trình triển khai an toàn.

Trong môi trường lớn hơn, server callback handler có thể kiểm tra password trong kho bên ngoài thay vì lưu tất cả password client trong JAAS trên từng broker. Sách minh họa bằng tệp tạo từ <code>htpasswd</code>, callback so password với nhiều tệp để cho phép password cũ và mới cùng tồn tại trong một giai đoạn chuyển tiếp. Đoạn Java trong sách tạo command string cho <code>Runtime.exec</code> từ tên user và password, đồng thời đổi <code>char[]</code> password thành <code>String</code>; hãy xem đây là ví dụ minh họa luồng callback, không phải bộ kiểm tra password production. Cách triển khai thật nên xác minh password bằng thư viện phù hợp hoặc gọi dịch vụ xác thực qua API, tránh đưa secret vào command argument, giới hạn thời gian truy cập và xử lý rõ lỗi khi dịch vụ ngoài không sẵn sàng. Nếu dịch vụ ấy chậm hoặc ngừng hoạt động, những lần đăng nhập mới có thể chậm hoặc thất bại.

Phía client có thể dùng callback handler triển khai <code>org.apache.kafka.common.security.auth.AuthenticateCallbackHandler</code> và chọn lớp bằng <code>sasl.client.callback.handler.class</code>. Khi mở connection, handler lấy username/password mới từ tệp đã mã hóa hoặc dịch vụ secret rồi điền vào callback; nhờ vậy credential không cần được cố định trong JAAS lúc ứng dụng khởi động. Handler phải giới hạn nơi secret được giữ trong bộ nhớ và xử lý việc không lấy được credential. Nếu cấu hình tùy chỉnh có password, kiểu cấu hình <code>Password</code> giúp Kafka che giá trị trong một số log cấu hình; nó không mã hóa tệp cấu hình, shell history, log bên ngoài hay bản sao trong hệ thống triển khai.

Xoay password cần có giai đoạn chuyển tiếp: server tạm chấp nhận password cũ và mới, client đổi sang giá trị mới theo từng nhóm, rồi server xóa password cũ sau khi xác nhận không còn client dùng nó. Nếu xóa quá sớm, một connection đang mở có thể tiếp tục chạy nhưng lần reconnect kế tiếp thất bại. Việc callback nạp credential mới và việc broker yêu cầu connection cũ xác thực lại là hai bước khác nhau; xem §23.

## 20. SCRAM tránh gửi password nguyên dạng nhưng vẫn cần password mạnh

SCRAM là cơ chế challenge-response dựa trên password. Trong lượt đầu, client gửi username cùng một nonce; server trả salt, số vòng lặp và nonce của mình. Hai bên kết hợp password, salt và hàm băm để tạo dữ liệu chứng minh. Client gửi proof thay vì gửi password nguyên dạng; server kiểm tra proof rồi trả chữ ký xác nhận của server để client cũng kiểm tra danh tính đầu kia trong cuộc trao đổi. SCRAM-SHA-256 và SCRAM-SHA-512 là hai biến thể Kafka hỗ trợ.

Khi tạo credential, hệ thống tạo salt riêng cho user và dẫn xuất các giá trị <code>StoredKey</code> cùng <code>ServerKey</code>. Broker lưu salt, số vòng lặp và các khóa dẫn xuất để kiểm tra proof, thay vì lưu password nguyên văn. Salt riêng làm hỏng lợi thế của bảng tra cứu dùng sẵn; số vòng lặp cao hơn làm mỗi lần đoán password tốn thêm công. Nhưng nếu kẻ tấn công lấy được verifier, họ vẫn có thể thử đoán password ngoại tuyến. Password ngắn hoặc phổ biến vẫn yếu, dù cơ chế không gửi password thô trên mạng.

SCRAM không thay TLS. Kẻ nghe lén có thể thu dữ liệu trao đổi để thử tấn công từ điển/đoán password, và SCRAM không mã hóa các record Kafka sau đăng nhập. Dùng <code>SASL_SSL</code> để bảo vệ cả quá trình xác thực và traffic; dùng password dài, salt riêng, thuật toán mạnh và số vòng lặp phù hợp. Sách nêu 4.096 vòng lặp là mặc định trong ví dụ của ấn bản này; tài liệu Kafka 4.4 cũng ghi mặc định 4.096 nếu không chỉ định, đồng thời quy định mức tối thiểu 4.096. Tăng số vòng lặp làm tăng chi phí tính toán ở cả hai phía, nên hãy cân bằng chống đoán password với CPU và độ trễ đăng nhập.

Trong cấu hình sách, credential SCRAM được nạp vào cache broker và được cập nhật khi thay đổi ở ZooKeeper. Đó là mô hình của ví dụ xuất bản sách. Kafka 4.4 lưu credential SCRAM trong metadata log của cluster KRaft; user có thể được khởi tạo khi format storage hoặc thêm/cập nhật sau khi broker chạy bằng <code>kafka-configs.sh --bootstrap-server</code>. Không dùng lệnh <code>--zookeeper</code> của sách để cấu hình một cluster KRaft hiện hành. Credential inter-broker cần được tạo trước khi broker mở kết nối theo cơ chế đó; client và broker chọn cùng biến thể SCRAM mà listener đã bật.

Vì verifier và khóa SCRAM của ví dụ cũ nằm trong ZooKeeper, sách yêu cầu bảo vệ cả kết nối tới ZooKeeper bằng TLS lẫn dữ liệu lưu trên disk; TLS cho client–broker không tự bảo vệ kho credential này. Nếu không thể vận hành ZooKeeper an toàn, sách đề xuất callback kiểm tra credential trong kho ngoài. Với Kafka 4.4 KRaft, vị trí lưu đã đổi sang metadata log nhưng Kafka không tự mã hóa metadata trên disk; quyền truy cập và mã hóa storage vẫn thuộc trách nhiệm triển khai.

Client đặt <code>sasl.mechanism</code> và JAAS username/password. Broker chỉ cần JAAS username/password cho connection inter-broker do broker khởi tạo; credential của client được lưu trong kho SCRAM riêng, không phải biến thành mục <code>user_alice</code> như cơ chế PLAIN. Với mặc định principal builder, username trở thành Kafka principal và là danh tính ACL sẽ xét.

Khi xóa credential SCRAM, các connection mới không xác thực được bằng user đó, nhưng connection đã mở không tự mất ngay. Giới hạn này áp dụng dù metadata credential đã cập nhật; nếu cần giới hạn thời gian connection cũ còn hoạt động, kết hợp chính sách reauthentication ở §23. Nếu không muốn lưu credential trong metadata KRaft, Kafka còn cho phép server callback dùng kho xác thực khác; đổi lại, callback và kho đó trở thành dependency của authentication.

## 21. OAuth/OAUTHBEARER đưa token có hạn dùng vào SASL

OAuth 2.0 giúp một ứng dụng lấy quyền truy cập có giới hạn từ identity provider. OAUTHBEARER cho phép client mang OAuth bearer token qua cơ chế SASL tới Kafka; nó không biến Kafka thành HTTP resource server và cũng không tự cấp quyền đọc/ghi topic. Sau khi broker xác thực token và tạo principal, authorizer vẫn kiểm tra ACL như với cơ chế đăng nhập khác.

Có hai callback khác nhau trong luồng này. Phía client, login callback hoặc token retriever lấy token từ identity provider, chẳng hạn qua client credentials hay JWT bearer assertion. Phía broker, server callback kiểm tra token: chữ ký hoặc nguồn tin cậy, issuer, audience, thời hạn và các claim mà chính sách cluster yêu cầu. Principal thường được tạo từ subject/claim đã xác thực; hãy xác định rõ claim nào tạo tên Kafka user vì ACL được gắn vào principal đó. Token có thể mang scope, nhưng scope không tự thay thế ACL của Kafka.

Ví dụ trong sách dùng <code>sasl.login.callback.handler.class</code> để xin access token từ OAuth server bằng password dài hạn hoặc refresh token. Đó là mô tả của ví dụ xuất bản sách; cách cấp token phụ thuộc chính sách của identity provider, và credential dài hạn cần được bảo vệ như secret. Tài liệu Kafka hiện hành còn có token retriever cho các flow được hỗ trợ như <code>client_credentials</code> và <code>jwt-bearer</code>.

Cấu hình tích hợp không an toàn của Kafka tạo và chấp nhận JWT không được bảo vệ. Nó chỉ phù hợp cho phát triển hoặc thử nghiệm. Trong Kafka 4.4, có thể dùng JWT retriever tích hợp cho luồng <code>client_credentials</code> hoặc <code>jwt-bearer</code>, hoặc tự cài client login callback và broker validator. Khi broker xác minh JWT bằng JWKS, cần kiểm tra issuer và audience của đúng cluster; nới lỏng bước kiểm tra đó để tránh lỗi cấu hình có thể khiến token được phát cho nơi khác cũng được chấp nhận.

Ví dụ unsecured trong sách dùng claim <code>unsecuredLoginStringClaim_sub</code> để đặt subject làm principal Kafka mặc định. Việc đặt tên claim không xác minh chữ ký hay nguồn cấp token; không được xem cấu hình đó như OAuth validator cho production. Ví dụ callback cũng cho phép client gửi SASL extensions tùy chọn; broker phải kiểm tra extension nếu chính sách sử dụng chúng, và extension không thay thế việc xác minh token.

Token là bearer credential: ai lấy được nó có thể thử dùng nó cho tới khi hết hạn hoặc bị từ chối. TLS phải bảo vệ token trên đường truyền. Token ngắn hạn giảm thời gian credential bị lộ, còn client cần làm mới token trước khi hết hạn. Private-key assertion giữ private key phía client, trong khi client secret là credential cần được gửi cho identity provider; hãy chọn theo chính sách IdP và bảo vệ chúng như secret.

Broker và identity provider có hai thời hạn khác nhau: hạn token và tuổi connection đã xác thực. Token bị thu hồi hoặc hết hạn không nhất thiết tự đóng một connection đã mở. Kết hợp kiểm tra revocation ở validator với reauthentication định kỳ (§23) nếu cần giới hạn thời gian connection cũ tiếp tục đại diện cho token đó. Cấu hình reauthentication quá ngắn có thể dồn nhiều lần đăng nhập và tạo tải lên broker hoặc identity provider.

## 22. Delegation token giảm việc phát tán credential gốc

Hãy hình dung một job lớn phải chạy trên nhiều worker. Nếu mỗi worker đều cần keytab Kerberos hoặc private key của certificate, ta phải phát tán và bảo vệ rất nhiều credential có quyền đăng nhập gốc. Delegation token cho phép một client đã xác thực xin một credential ngắn hạn để các worker dùng thay cho credential ban đầu.

Một token có hai phần: **token ID** để nhận diện token và **HMAC** làm bí mật xác thực. Ví dụ, Alice là owner còn Bob là renewer: các worker dùng token sẽ được Kafka nhận diện theo principal của Alice; Bob có thể gia hạn token theo quyền được cấp. Renewer không trở thành owner và token cũng không tự tạo ACL mới. Nó mang theo quyền của owner, nên phát cho workload dùng đúng phạm vi; nếu owner có quyền quá rộng thì token cũng có.

Client trình token qua SASL/SCRAM: token ID đóng vai username, HMAC là password, còn cấu hình token authentication báo cho cơ chế SCRAM cách diễn giải cặp giá trị này. Broker cần bật một cơ chế SASL/SCRAM; một client đã đăng nhập bằng delegation token không thể dùng chính token đó để xin thêm token. Token mới cần được xin qua một kết nối đã xác thực bằng SASL hoặc mTLS.

Sách minh họa lệnh tạo token với owner, renewer, thời hạn và lệnh gia hạn bằng HMAC. Trong Kafka 4.4, hãy đọc ví dụ đó như mô hình vòng đời, không chép nguyên cấu hình lưu trữ: sách dùng `delegation.token.master.key` và ZooKeeper; Kafka 4.4 dùng `delegation.token.secret.key`, lưu metadata token theo mô hình KRaft và yêu cầu cùng secret trên tất cả broker lẫn controller. Đây là cấu hình chỉ đọc; thay key cần một kế hoạch restart đồng bộ. Token được ký bằng key cũ sẽ không còn xác thực sau khi key thay đổi, vì vậy phải tính cả việc thu hồi hoặc tạo lại token. Bảo vệ secret này như credential gốc: phân quyền file, hạn chế bản sao trong hệ thống cấu hình, mã hóa giá trị hoặc lấy nó từ một kho mật khẩu an toàn, rồi quản lý key rotation. Sách lưu ý token chỉ phù hợp production khi hệ thống ZooKeeper của phiên bản đó được bảo vệ; với KRaft hiện nay, cùng nguyên tắc áp dụng cho controller và metadata cluster.

Thời hạn ngắn giúp giới hạn thiệt hại nếu token bị lộ, nhưng phải có quy trình phát hành, gia hạn, hủy và thay thế. Trong Kafka 4.4, thời hạn trước khi cần gia hạn và thời hạn tối đa là hai giới hạn khác nhau. Token hết hạn hoặc bị xóa ngăn lần đăng nhập sau; connection đã mở cần thêm reauthentication hoặc bị đóng mới dừng dùng principal đó.

## 23. Reauthentication nối vòng đời credential với connection dài hạn

Kafka xác thực client khi connection được mở. Sau đó, broker xử lý nhiều request trên chính connection ấy mà không hỏi lại password ở mỗi request. Vì vậy, xóa password khỏi kho credential thường ngăn đăng nhập mới nhưng không tự làm mọi connection hiện hữu biến mất. Tương tự, login thread có thể lấy credential mới cho lần kết nối sau trong khi connection cũ vẫn gắn với lần xác thực cũ.

Với SASL, broker có thể giới hạn tuổi phiên bằng `connections.max.reauth.ms`. Giá trị dương được thông báo cho client hỗ trợ reauthentication; thời hạn phiên không vượt quá cấu hình và cũng có thể ngắn hơn nếu credential sắp hết hạn. Client phải xác thực lại trong khoảng đó. Nếu quá hạn mà tiếp tục dùng connection, broker sẽ ngắt nó. Giá trị mặc định `0` nghĩa là chưa đặt giới hạn như vậy. Kafka 4.4 cho phép đặt phạm vi theo listener và cơ chế SASL; ví dụ một listener OAuth có thể có thời hạn riêng.

Cơ chế này hữu ích với token OAuth, Kerberos ticket và password có thể bị đổi hoặc thu hồi. Nó cũng tạo thêm lần đăng nhập, nên thời hạn quá ngắn có thể làm identity provider nhận một đợt tải đồng thời lớn. Với user bị lộ, xóa credential chặn lần đăng nhập mới; deny ACL cho principal có thể chặn quyền thao tác nhanh hơn; reauthentication hoặc đóng connection xử lý connection đang tồn tại. Ba biện pháp tác động vào ba trạng thái khác nhau.

Đừng gộp xác thực lại của SASL với thu hồi chứng thư TLS. `connections.max.reauth.ms` là cơ chế của SASL; connection TLS dùng client certificate có luồng vòng đời khác và có thể tiếp tục tồn tại sau khi chứng thư bị thu hồi ở hệ thống bên ngoài. Hãy xác định chính xác listener và loại credential trước khi dựa vào một cơ chế thu hồi.

## 24. Xoay credential là quá trình chuyển trạng thái, không phải thay một file

Một lần rotation an toàn có ba trạng thái: hệ thống vẫn chấp nhận credential cũ; credential mới đã được phát và phân phối; cuối cùng client đã chuyển sang dùng credential mới. Thu hồi credential cũ quá sớm làm client chưa cập nhật bị lỗi đăng nhập. Giữ nó vô thời hạn thì credential bị lộ vẫn có thể được dùng.

Một quy trình thực tế thường đi theo thứ tự: phát hành secret hoặc certificate mới; cho server chấp nhận cả bản cũ lẫn mới nếu cơ chế hỗ trợ; cập nhật client theo nhóm; quan sát lỗi xác thực và connection; xác nhận không còn client dùng bản cũ; rồi mới thu hồi bản cũ. Khi không thể chấp nhận song song, phải dùng listener mới hoặc một cửa sổ bảo trì có rollback rõ ràng.

Các loại credential có vòng đời khác nhau. Password thường cần giai đoạn chấp nhận song song. OAuth thường đổi token bằng luồng cấp token mới. Certificate cần phối hợp truststore/CA và thời hạn chứng thư. Delegation token có owner, renewer, hạn dùng và secret ký ở cấp cluster; đổi secret ký có thể làm mất hiệu lực toàn bộ token đang tồn tại. Đây không phải thao tác tương đương với đổi password của một user.

Lưu lại ai sở hữu credential, ứng dụng nào dùng nó, nơi được lưu, thời điểm hết hạn, cách thu hồi, người chịu trách nhiệm và cách khôi phục. Một secret không có owner hoặc ngày hết hạn sẽ dần trở thành quyền khó kiểm kê.

## 25. Bật bảo mật trên cluster đang chạy theo từng bước

Nếu cùng lúc đổi listener, port, protocol và credential, broker, producer, consumer hoặc công cụ quản trị có thể mất liên lạc cùng lúc. Cách an toàn hơn là giữ đường cũ hoạt động trong lúc mở và kiểm chứng đường mới:

1. Mở listener bảo mật trên các broker, đồng thời giữ listener hiện có. Mỗi listener mới cần đủ security config theo prefix riêng; trong KRaft, controller listener cũng phải được cấu hình và cô lập khỏi mạng client.
2. Kiểm tra DNS, certificate hostname, bootstrap address và `advertised.listeners`. Client phải kết nối được tới mọi broker endpoint mà Kafka công bố, không chỉ bootstrap broker.
3. Chuyển một nhóm client sang listener mới. Xác nhận TLS, xác thực, principal mapping, ACL, consumer group và luồng quản trị đều hoạt động.
4. Chuyển inter-broker traffic nếu cần. Thay listener liên-broker cần rolling update/restart theo cấu hình; theo dõi replica, leader và ISR trước khi tiếp tục qua broker khác.
5. Chỉ gỡ listener cũ sau khi log và quan sát cho thấy không còn client dùng nó; sau đó dọn credential và cấu hình cũ.

Kafka 4.4 hỗ trợ thêm hoặc gỡ listener động và cập nhật keystore/truststore của listener hiện hữu bằng một số thuộc tính được liệt kê; truststore mới dùng để xác thực các connection mới. Khi đổi CA, giữ CA cũ và mới cùng được tin cậy trong lúc client chuyển; thay keystore cũng cần bảo đảm certificate mới được phía đối tác tin cậy. Nhưng không phải mọi thuộc tính đều thay đổi được khi broker đang chạy. Ví dụ, `inter.broker.listener.name` là cấu hình chỉ đọc. Hãy xem update mode của đúng thuộc tính và phân biệt thay đổi động với rolling restart. Nếu một bước làm client lỗi, dừng rollout ở nhóm đó, khôi phục endpoint hoặc cấu hình trước khi mở rộng thay đổi.

## 26. Đổi SASL mechanism cũng cần giai đoạn tương thích

Ví dụ, chuyển client từ PLAIN sang SCRAM cần thay cả credential và cách broker chấp nhận đăng nhập. Trình tự cốt lõi là tạo SCRAM credential cho user trước; cấu hình broker tạm chấp nhận cả PLAIN lẫn SCRAM; chuyển client từng nhóm; rồi xác minh rằng client, health check và công cụ quản trị đều đã dùng SCRAM.

Nếu broker cũng dùng SASL cho replication, inter-broker client là một nhóm riêng. Chuyển nó ở sai thời điểm có thể làm các broker không bắt tay được với nhau dù client ứng dụng đã chạy bình thường. Cập nhật broker theo rolling plan, giữ khả năng tương thích trong suốt lượt chuyển và theo dõi lỗi xác thực, replica lag, leader cùng ISR.

Sau khi tất cả client đã chuyển, bỏ PLAIN khỏi listener và xóa credential hoặc listener cũ không còn cần thiết. “Broker đã bật SCRAM” chưa đồng nghĩa mọi kết nối đã chuyển sang SCRAM; trong thời gian tương thích, đường PLAIN vẫn là một lối vào còn hoạt động.

## 27. TLS bảo vệ trên đường truyền, không tự mã hóa log trên đĩa

Các lớp mã hóa giải quyết những rủi ro khác nhau:

| Lớp | Bảo vệ điều gì? | Không tự bảo vệ khỏi |
| --- | --- | --- |
| TLS trên listener | Người nghe lén hoặc sửa byte trên đường truyền giữa hai đầu TLS | Người có quyền đọc log, backup hay memory của broker |
| Mã hóa filesystem/volume | Đĩa hoặc backup bị lấy ra khỏi môi trường đang chạy | User hoặc administrator có quyền đọc dữ liệu qua broker đang hoạt động |
| Mã hóa message đầu-cuối | Payload ở dạng ciphertext trong Kafka, kể cả khi broker lưu hoặc chuyển nó | Lộ metadata, key quản lý kém, hoặc ứng dụng có quyền giải mã bị xâm nhập |

Kafka 4.4 không tự mã hóa log segment, index, snapshot hay metadata KRaft trên đĩa. Mã hóa volume là lớp hữu ích cho thiết bị và backup bị mất, nhưng khi broker đã mount volume thì người có quyền đọc broker vẫn có thể lấy dữ liệu. Heap dump, log ứng dụng, bản sao cấu hình và quyền quản trị cloud cũng có thể làm lộ thông tin.

Nếu cần ngăn cả operator của Kafka đọc payload, TLS và mã hóa đĩa chưa đủ; cần mã hóa ở ứng dụng trước khi gửi. Đổi lại, người thiết kế phải quyết định ai giữ key, cách consumer lấy key và dữ liệu nào vẫn để lộ cho routing hoặc vận hành.

## 28. End-to-end encryption giữ payload khỏi broker

Hình 11-2 mô tả luồng theo năm bước:

1. Producer nhận message cần gửi.
2. Producer lấy key mã hóa từ KMS và mã hóa message ở phía ứng dụng.
3. Producer gửi ciphertext tới broker; broker lưu ciphertext trong partition log.
4. Broker chuyển ciphertext cho consumer.
5. Consumer lấy key phù hợp từ KMS rồi giải mã message.

Producer và consumer đều cần credential để xin key từ KMS. Với mã hóa đối xứng, hai phía dùng key tương ứng; triển khai thực tế thường lưu key ID/version trong record để consumer biết phải xin key nào. Kafka không cần giữ key giải mã nên operator broker không đọc được payload trực tiếp từ log.

Mã hóa nên bảo vệ cả tính bí mật lẫn việc phát hiện sửa đổi. Thay vì chỉ chọn một primitive mã hóa, ứng dụng nên dùng chế độ mã hóa có xác thực như AES-GCM và quản lý nonce duy nhất theo yêu cầu của thuật toán; hoặc dùng một thiết kế tương đương đã được kiểm duyệt. Key không nên được gửi kèm dưới dạng plaintext trong message. Quyền tới KMS phải được cấp theo danh tính producer/consumer, có audit và xử lý được khi KMS tạm thời không truy cập được.

Mã hóa tại serializer và giải mã tại deserializer là một cách tổ chức, nhưng schema, retry và các consumer khác cũng phải hiểu định dạng ciphertext. Kafka vẫn thấy topic, partition, offset, thời điểm, kích thước record, headers không được mã hóa và message key nếu key để nguyên. Chỉ payload ciphertext không có nghĩa toàn bộ sự kiện đã kín.

Đổi lại, broker và Kafka Streams không thể đọc trường đã mã hóa để lọc, tổng hợp hoặc kiểm tra schema. Compaction còn phụ thuộc message key: nếu key mã hóa thay đổi theo nonce thì hai bản ghi cùng thực thể không còn cùng key để compaction gom lại. Cần giữ phần dữ liệu tối thiểu mà Kafka cần cho partitioning, routing và retention ở dạng ổn định; chỉ giữ nó ở dạng không nhạy cảm hoặc một đại diện được thiết kế có chủ đích.

## 29. Key rotation phải bao phủ cả thời gian retention

Key mới chỉ bảo vệ những message được mã hóa sau khi ứng dụng bắt đầu dùng nó. Consumer vẫn cần key cũ để đọc message đã lưu trước đó. Vì vậy, KMS và ứng dụng thường phải cho phép cả key cũ lẫn key mới trong một khoảng giao nhau ít nhất bằng thời gian dữ liệu cũ còn được giữ.

Với topic compacted, một message cũ có thể tồn tại rất lâu nếu key của nó không bao giờ được ghi lại. Xóa key cũ khi record còn trên disk khiến record đó vẫn tồn tại nhưng không giải mã được. Nếu yêu cầu loại key cũ, phải chờ dữ liệu hết hạn hoặc tạo một kế hoạch đọc lại và mã hóa lại dữ liệu. Sách lưu ý rằng với topic compacted, quá trình viết lại này có thể cần đưa producer và consumer offline để tránh đụng với message mới.

Một số KMS hỗ trợ luân chuyển key đối xứng mà client không cần tự đổi thuật toán. Dù vậy, ứng dụng vẫn phải giữ khả năng đọc key version cũ tới khi mọi bản sao cần thiết đã được xử lý. Lưu key ID/version trong metadata message, đặt quyền KMS theo principal của producer và consumer, ghi audit việc lấy key, và tính cả backup hoặc bản sao khi đặt ngày thu hồi. ACL cho phép đọc topic không đồng nghĩa với quyền giải mã dữ liệu.

## 30. Mã hóa ảnh hưởng compression, key và khả năng tra cứu

Ciphertext thường có ít cấu trúc lặp để bộ nén khai thác. Nén sau khi mã hóa vì thế thường tốn CPU mà gần như không giảm dung lượng. Nếu cần nén, hãy nén plaintext trước rồi mã hóa. Trong ví dụ của sách, nên tắt compression Kafka cho payload đã mã hóa khi nó chỉ thêm overhead mà không giảm byte; đo riêng ứng dụng của mình trước khi chọn cấu hình. Với dữ liệu nén-mã hóa chạy qua transport không an toàn, độ dài ciphertext cũng có thể làm lộ tín hiệu về nội dung; TLS vẫn cần bảo vệ luồng truyền.

Message key có thể quyết định partition và là căn cứ để compaction nhận ra các record cùng một thực thể. Nếu mã hóa key theo cách tạo ra giá trị khác sau mỗi lần ghi, hai record của cùng thực thể không còn cùng key; chúng có thể rơi vào partition khác và Kafka không thể compact chúng như mong muốn.

Nếu key nghiệp vụ chứa dữ liệu nhạy cảm, sách gợi ý giữ một secure hash ổn định làm Kafka key và lưu key thật đã mã hóa trong value hoặc header. Khi đổi key mã hóa hay tham số mã hóa, phép biến đổi key vẫn phải giữ quan hệ hash cần thiết để một thực thể tiếp tục có cùng partition key. Trong thiết kế mới, một HMAC ổn định thường an toàn hơn hash thường cho email hoặc số điện thoại dễ đoán, nhưng HMAC vẫn làm lộ rằng hai record có cùng key; đổi secret HMAC có thể đổi partition. Cần cân nhắc các rủi ro này cùng yêu cầu compaction và privacy.

Kafka serialize message key và value độc lập, nên producer interceptor có thể biến đổi key trong khi ứng dụng mã hóa value. Dù vậy, interceptor không giải quyết quản lý key hoặc dữ liệu đã ghi; định dạng của producer và mọi consumer phải thống nhất.

## 31. Authentication nói “bạn là ai”, authorization nói “bạn được làm gì”

Authentication diễn ra khi client mở connection và giúp Kafka gắn một principal với connection đó. Authorization diễn ra sau đó, khi broker xử lý request: principal này có được làm operation cụ thể trên resource cụ thể hay không? Broker có thể chấp nhận connection nhưng từ chối request produce, fetch hoặc quản trị nếu thiếu ACL.

Phân biệt hai bước giúp tìm lỗi nhanh hơn. Lỗi handshake, certificate, SASL hoặc token cho thấy broker chưa xác định được danh tính. Lỗi authorization cho thấy danh tính đã có nhưng quyền trên resource không khớp. Mã hóa TLS chỉ bảo vệ đường truyền và không tự cấp quyền.

## 32. ACL mô tả principal nào được làm gì trên resource nào

Có thể đọc một ACL như một câu có đủ điều kiện:

**principal + host + operation + resource + pattern + allow/deny**

| Thành phần | Câu hỏi cần trả lời |
| --- | --- |
| Principal | User hoặc service nào đang xin quyền? |
| Host | Request được chấp nhận từ IP nào? Dấu `*` thường có nghĩa mọi host. |
| Operation | Được đọc, ghi, tạo, xóa, đổi cấu hình hay quản trị? |
| Resource | Topic, Group, Cluster, TransactionalId, DelegationToken hay User nào? |
| Pattern | Tên chính xác, prefix hay wildcard? |
| Permission | Quyền được cho phép hay bị từ chối? |

Ví dụ, `User:billing-reader` có thể được phép `Read` từ mọi host trên đúng topic `billing-events`. Quyền đó không tự áp dụng cho consumer group, một topic có tên gần giống hoặc một principal khác. Một ACL kết hợp đủ sáu điều kiện có thể được đọc thành câu: `User:Alice`, từ host `192.168.0.1`, được phép `Write` lên các topic có tên bắt đầu bằng `customer`. Trong mô hình ACL của Kafka, một quy tắc Deny khớp request sẽ chặn quyền kể cả khi có Allow khác; vì vậy phải xem các quy tắc cùng khớp, không chỉ một ACL riêng lẻ. CLI `--allow-host` và `--deny-host` nhận địa chỉ IP, không nhận hostname; `*` mới biểu thị mọi host.

Trong ví dụ AclAuthorizer của sách, Read, Write, Alter hoặc Delete cũng kéo theo Describe; AlterConfigs kéo theo DescribeConfigs. Đây là quan hệ của authorizer/phiên bản được mô tả, nên tra lại API mapping của broker hiện dùng trước khi dựa vào quyền ngầm định.

Tên principal phải khớp đúng giá trị Kafka tạo ra sau khi ánh xạ từ SASL hoặc certificate. Sai khác về chữ hoa/thường, realm hay principal mapping có thể khiến ACL nhìn có vẻ đúng nhưng không bao giờ khớp request.

## 33. Request Kafka thường cần quyền trên nhiều resource

ACL không gắn nhãn đơn giản “producer” hay “consumer”; broker kiểm tra operation/resource ứng với từng API request. Một vài nhóm quyền chính:

| Request hoặc vai trò | Resource và operation thường gặp | Ý nghĩa |
| --- | --- | --- |
| Produce record thường | `Topic:Write` | Ghi record lên từng topic đích. |
| Produce idempotent | `Cluster:IdempotentWrite`; khi producer dùng `TransactionalId`, quyền `TransactionalId:Write` có thể đáp ứng cơ chế idempotent theo quy tắc của Kafka | Broker kiểm tra khả năng ghi idempotent; producer có `TransactionalId:Write` có thể được xử lý theo quy tắc tương ứng của Kafka. |
| Produce trong transaction | `TransactionalId:Write`, `Topic:Write` | Transaction coordinator và topic đích đều phải cho phép. |
| Fetch record | `Topic:Read` | Consumer đọc partition của topic. |
| Consumer group và offset | `Group:Read`, cùng quyền topic liên quan | Join/sync group và commit/fetch offset dùng resource Group; thao tác record vẫn cần quyền trên Topic. |
| Metadata và offset lookup | thường là `Topic:Describe` | Client cần biết topic/partition hoặc truy vấn offset. |
| Auto-create topic | `Cluster:Create` hoặc `Topic:Create` | Quyền ở cấp Cluster rộng hơn; quyền topic có thể giới hạn phạm vi. |
| Tạo partition | `Topic:Alter` | Thay đổi số partition của topic. |
| Replication giữa broker | `Cluster:ClusterAction` | Quyền broker nội bộ, không phải quyền cấp cho producer thường. |
| Cấu hình topic/broker | `Topic:DescribeConfigs` / `Topic:AlterConfigs` hoặc quyền Cluster tương ứng | Quyền phụ thuộc resource mà client đang truy vấn hoặc sửa. |
| Quản lý ACL | `Cluster:Describe` / `Cluster:Alter` | Liệt kê, thêm hoặc xóa ACL cần quyền trên Cluster. |

Bảng 11-1 trong sách nối ACL với các request Kafka cụ thể. Có thể nhóm các ánh xạ đáng nhớ theo resource như sau; tên API phản ánh phiên bản của ví dụ, nên khi xử lý lỗi hãy đối chiếu bảng mapping của broker đang chạy:

| Resource và operation | Request tiêu biểu | Cách hiểu |
| --- | --- | --- |
| `Cluster:ClusterAction` | Inter-broker, controller và follower-fetch cho replication | Quyền nội bộ của broker; không cấp cho producer ứng dụng. |
| `Cluster:Create` | `CreateTopics` và auto-create | Có thể dùng `Topic:Create` để giới hạn quyền tạo hẹp hơn. |
| `Cluster:Alter` | Tạo/xóa ACL, đổi log directory replica, bầu leader, reassignment partition | Quyền quản trị cluster rộng. |
| `Cluster:AlterConfigs` / `Cluster:DescribeConfigs` | Đọc hoặc đổi cấu hình broker, broker logger và client quota | Chọn operation theo chiều đọc hay thay đổi. |
| `Cluster:Describe` | Mô tả ACL/log directory, metadata cluster và một số thao tác reassignment | Với một số API như liệt kê group, `Group:Describe` tạo phạm vi hẹp hơn. |
| `Cluster:IdempotentWrite` | `InitProducerId` và `Produce` của producer idempotent không dùng transaction | Đừng nhầm với quyền `TransactionalId:Write` của producer giao dịch. |
| `Topic:Create/Delete/Alter` | Tạo/xóa topic, tạo partition | Mỗi operation quản lý một khía cạnh khác nhau của topic. |
| `Topic:Read/Write/Describe` | Fetch/produce, metadata và truy vấn offset | Quyền đọc hoặc ghi record không tự cấp quyền cho consumer group. |
| `Topic:DescribeConfigs/AlterConfigs` | Đọc hoặc đổi cấu hình topic | Tách quyền xem khỏi quyền sửa. |
| `Group:Read/Describe/Delete` | Join/offset, mô tả hoặc xóa consumer group | Consumer dùng group management cần quyền Group bên cạnh quyền Topic. |
| `TransactionalId:Write/Describe` | Khởi tạo, gửi và kết thúc transaction; tra cứu coordinator | Transactional producer cần quyền trên TransactionalId và các Topic liên quan. |
| `DelegationToken:Describe` | Mô tả delegation token | Tạo, gia hạn và hủy token còn tuân theo quy tắc token riêng. |

Offset commit có thể cần kiểm tra cả Group lẫn Topic; transaction có thể kiểm tra TransactionalId, Topic và Group. Tài liệu Kafka 4.4 ánh xạ từng API key sang operation/resource cụ thể. Bảng này giúp suy luận điểm bắt đầu; khi gặp lỗi, hãy dùng request bị từ chối và phiên bản client/broker để tra quyền chính xác.

Tùy chọn CLI `--producer` và `--consumer` tiện để tạo một nhóm ACL phổ biến, nhưng có thể cấp thêm Describe hoặc Create. Hãy liệt kê ACL đã tạo và chỉ giữ các quyền mà ứng dụng thật sự cần.

## 34. Ví dụ: giới hạn producer của tenant xanh vào topic của tenant xanh

Giả sử xác thực tạo principal `User:tenant-blue-writer`. Nếu service chỉ cần ghi vào `orders-blue`, cấp `Topic:Write` cho đúng topic đó. Cùng principal gửi tới `orders-red` vẫn xác thực thành công, nhưng request bị từ chối vì resource không khớp. Đây là quyền theo resource, không phải theo chuỗi tên hiển thị trong ứng dụng.

Ví dụ CLI hiện hành dùng `--bootstrap-server` và một file cấu hình client quản trị được bảo vệ:

```sh
bin/kafka-acls.sh --bootstrap-server broker.example:9092 \
  --command-config admin.properties \
  --add --allow-principal User:tenant-blue-writer \
  --operation Write --topic orders-blue
```

Nếu mọi topic của tenant xanh tuân theo prefix `tenant-blue-`, ACL `PREFIXED` có thể cấp quyền cho các topic đó mà không mở sang tenant khác. Trước khi dùng prefix hoặc wildcard, kiểm tra quy tắc đặt tên, principal mapping và các ACL khác đang ảnh hưởng tới resource. Ví dụ trong sách dùng `--zookeeper` để quản trị ACL; cách cấu hình đó thuộc mô hình ZooKeeper của ấn bản và cần đổi sang công cụ hiện hành khi dùng Kafka 4.4 KRaft.

## 35. Literal, prefixed và wildcard quyết định phạm vi tên resource

`LITERAL` khớp đúng tên đã ghi. `PREFIXED` khớp tên bắt đầu bằng chuỗi prefix. Wildcard literal `*` có thể áp dụng cho mọi resource cùng loại. Các kiểu này cho phép chọn giữa một quyền hẹp cho một topic và một quyền dễ quản lý cho cả dải topic.

Prefix an toàn khi chỉ một nhóm được quyền tạo tên trong dải đó. Nếu bất kỳ team nào cũng có thể tạo `tenant-blue-*`, prefix ACL không còn là biên cô lập. Wildcard thì thường rộng hơn dự kiến, nhất là khi resource mới được tạo sau này.

`--list` trên tên literal chỉ liệt kê ACL gắn trực tiếp với pattern đó; ACL wildcard hoặc prefix khác vẫn có thể ảnh hưởng. Kafka CLI hỗ trợ `--resource-pattern-type match` để tìm các pattern literal, wildcard và prefix có hiệu lực với resource. Khi xóa ACL, xem lại phạm vi tương tự để tránh gỡ quyền của nhiều client.

## 36. Mặc định không có authorizer là mở; khi có ACL thì mặc định là deny

Hai cấu hình khác nhau thường bị nhầm:

- Nếu không cấu hình authorizer, Kafka không áp dụng ACL authorization; principal đã authentication có thể có toàn quyền.
- Nếu authorizer được bật, resource không có ACL phù hợp mặc định bị từ chối với principal thường. `super.users` là ngoại lệ và bỏ qua kiểm tra ACL.

`allow.everyone.if.no.acl.found=true` đổi hành vi thứ hai cho resource chưa có ACL: mọi principal được phép truy cập resource đó. Nếu resource đã có ACL, các quy tắc của nó vẫn được thực thi. Vì vậy tùy chọn này có thể giúp triển khai authorization theo giai đoạn, nhưng một topic mới quên gắn ACL có thể mở cho mọi client; production thường giữ default deny.

Superuser không phải user “được thêm một ACL rộng”: principal trong `super.users` bypass ACL, kể cả Deny. Sách dùng dấu chấm phẩy để phân cách danh sách vì tên certificate có thể chứa dấu phẩy. Giữ danh sách ngắn, kiểm soát chặt credential và có thủ tục thu hồi; Deny ACL không thể cứu khi superuser bị lộ. Thay đổi danh sách superuser trong cấu hình broker cần được triển khai đồng bộ theo cách cấu hình đó được nạp; sách yêu cầu restart broker để áp dụng.

## 37. Kafka 4.4 KRaft dùng StandardAuthorizer thay cho ví dụ ZooKeeper trong sách

Sách trình bày `AclAuthorizer`, cache ACL trong broker và watcher cập nhật dữ liệu từ ZooKeeper. Kafka 4.4 KRaft dùng `org.apache.kafka.metadata.authorizer.StandardAuthorizer`; ACL được lưu trong cluster metadata và authorizer phải được cấu hình cho các node phù hợp, gồm broker và controller.

Trong KRaft, một số request quản trị nhận ở broker được chuyển tiếp tới controller kèm principal của client. Controller xác thực request forward từ broker rồi áp dụng authorization cho hành động bên trong. Vì thế controller listener cần được cấu hình và cô lập đúng; đây không phải listener client để ứng dụng tự kết nối.

Mô hình principal/resource/operation của sách vẫn giúp hiểu quyền. Nhưng không chép nguyên class authorizer, kết nối ZooKeeper hoặc câu lệnh `--authorizer-properties zookeeper.connect=...` sang Kafka 4.4. Dùng `kafka-acls.sh --bootstrap-server` hoặc Admin API hiện hành. Principal tùy chỉnh trong KRaft cần hỗ trợ serialize/deserialize để Kafka forward được danh tính qua controller. Nếu cần thay đổi authorization behavior, authorizer được cấu hình ở server; không nhầm class authorizer với callback xử lý từng operation.

## 38. Custom authorizer mở rộng cách quyết định quyền, nhưng chạy trong broker

Authorizer tùy chỉnh có thể lấy nhóm hoặc role từ LDAP/identity service rồi đưa các principal đó vào quyết định ACL. Một ví dụ Java trong sách chỉ cho phép request `CREATE_ACLS` và `DELETE_ACLS` trên listener `INTERNAL`; request tương ứng từ listener khác bị deny, còn quyết định khác được giao cho authorizer có sẵn. Ví dụ Scala tiếp theo giữ map nhóm/role trong bộ nhớ, mở rộng principal của request thành principal trực tiếp cùng các group/role, rồi kiểm tra các ACL áp dụng. Như vậy listener và danh tính có thể trở thành điều kiện bổ sung mà không thay toàn bộ mô hình ACL.

Trong ví dụ group/role, authorizer tạo một request context cho từng principal nhưng giữ nguyên metadata của request như listener, loại API, client và địa chỉ nguồn. Sau đó nó kiểm tra principal gốc cùng các group/role và cho phép nếu một context có ACL phù hợp. Cách gộp này có một giới hạn quan trọng: ví dụ không hỗ trợ `Deny` ACL dành cho group hoặc role. Nếu một principal vừa nhận quyền qua group vừa bị deny ở group khác, không thể mặc định rằng ví dụ đã xử lý xung đột theo ý muốn. Hãy định nghĩa rõ thứ tự ưu tiên và kiểm thử các tổ hợp quyền trước khi dùng RBAC.

Bộ nhớ đệm giúp request không phải gọi LDAP mỗi lần, nhưng tạo một khoảng trễ thu hồi: nếu user bị gỡ khỏi group mà cache chưa cập nhật, quyền cũ còn hiệu lực. Cần quy định lịch đồng bộ, lỗi khi identity service ngừng hoạt động, audit quyết định và cách refresh quyền. Fail closed thường bảo vệ dữ liệu hơn nhưng có thể làm request bị chặn; fail open giữ availability nhưng có thể mở truy cập.

Trong Kafka 4.4, authorizer nhận `AuthorizableRequestContext` chứa principal đã xác thực, IP client, listener, security protocol và loại API request, cùng danh sách action cần kiểm tra. `authorize` chạy đồng bộ trên request thread và được thiết kế cho ACL/cache cục bộ; gọi dịch vụ từ xa chặn ở đây có thể làm nghẽn request thread và tăng độ trễ toàn broker. API yêu cầu implementation thread-safe; thao tác thêm/xóa ACL có thể hoàn tất bất đồng bộ, còn `start` phải báo readiness theo listener trước khi broker nhận request.

Vì authorizer chạy trong tiến trình broker, lỗi hoặc plugin không an toàn có thể ảnh hưởng cả cluster. Nếu principal được tùy biến trong KRaft, implementation còn phải serialize/deserialize principal. Chỉ viết authorizer mới khi ACL, prefix và quy ước tên không giải quyết được yêu cầu; đo latency, bảo vệ plugin và thử hành vi khi kho group/role lỗi trước khi rollout.

## 39. Least privilege phụ thuộc identity có vòng đời rõ

Chỉ cấp quyền cho dữ liệu cần dùng. Producer không cần đọc tất cả topic; consumer không cần tạo hoặc xóa topic; một app service không nên dùng credential cá nhân của nhân viên. Với tổ chức có nhiều nhóm, quy ước tên như `sales-`, `billing-` và ACL kiểu prefix giúp gom quyền theo vùng dữ liệu thay vì tạo một ACL cho từng topic. Có thể kết hợp prefix với group hoặc role, miễn là quy ước tên không cho một nhóm vô tình chạm sang vùng của nhóm khác.

Thu hồi quyền khi công việc thay đổi và xóa ACL khi principal không còn tồn tại. Một kết nối lâu dài có thể tiếp tục gửi request sau khi danh tính bị gỡ khỏi hệ thống; sách gợi ý deny ACL để chặn trường hợp principal cũ vẫn được một wildcard ACL cho phép. Đây là biện pháp cần được thiết kế và kiểm tra theo semantics của phiên bản Kafka đang chạy, không thay thế quy trình đóng hoặc tái xác thực connection.

Service account riêng cho workload giúp ứng dụng không phụ thuộc vào tài khoản của nhân viên, còn token ngắn hạn giảm thời gian một secret bị lộ có thể dùng. Tuy nhiên, một service account dùng chung cho nhiều workload làm audit khó và hạn chế tách tenant. Cân bằng số lượng credential với phạm vi quyền và khả năng quy trách nhiệm; không tái sử dụng principal giữa các workload hoặc người dùng khác nhau vì ACL và connection cũ có thể khiến quyền tồn tại lâu hơn dự tính.

## 40. Audit log cho biết quyết định, request log cho biết request

Kafka có logger riêng cho authorization và request. Trong ví dụ của sách, `kafka.authorizer.logger` và `kafka.request.logger` được cấu hình độc lập trong `log4j.properties`: mức <code>INFO</code> của authorizer ghi các thao tác bị từ chối, còn <code>DEBUG</code> có thể ghi cả thao tác được cho phép. Request logger ở <code>DEBUG</code> cho biết principal, client host và thông tin request; <code>TRACE</code> có thể ghi chi tiết toàn request. Tên file và cách cấu hình logger phụ thuộc phiên bản phân phối Kafka; không chép nguyên cấu hình Log4j trong sách sang bản mới mà chưa kiểm tra tài liệu phiên bản đó.

Hãy chọn retention, nơi lưu và quyền đọc log theo yêu cầu điều tra. Broker-local log có thể mất khi host gặp sự cố hoặc attacker có quyền xóa log; môi trường cần audit bền nên chuyển log sang nơi tách biệt và khó sửa.

Metrics về authentication failure và authorization denial giúp phát hiện credential lỗi hoặc truy cập bất thường. Có thể đưa metadata audit vào header của message để nối trace nghiệp vụ, nhưng header do producer cung cấp không tự chứng minh danh tính người tạo. Nếu cần dùng nó làm bằng chứng, phải xác thực nguồn và bảo vệ tính toàn vẹn; mã hóa end-to-end có thể bảo vệ metadata trên đường đi giữa các trust domain.

## 41. Phần ZooKeeper trong sách cần chuyển sang ranh giới KRaft hiện tại

Kafka 2e giải thích cách bảo vệ ZooKeeper vì cluster thời đó lưu metadata và ACL ở đó. Phần này giúp hiểu ranh giới bảo mật của một triển khai Kafka dựa trên ZooKeeper; nó không phải hướng dẫn cấu hình cho Kafka 4.4, vốn dùng KRaft và metadata quorum do controller quản lý.

Trong kiến trúc của sách, ZooKeeper phải được giới hạn ở mạng nội bộ vì dữ liệu điều phối ảnh hưởng trực tiếp đến tính sẵn sàng của cluster. SASL/Kerberos xác thực broker bằng principal và keytab; tiến trình Java nạp file JAAS qua `java.security.auth.login.config`. File có phần đăng nhập `Server` cho ZooKeeper và `Client` cho broker; `authProvider.sasl` bật cơ chế SASL ở server. Sách cũng trình bày SASL/DIGEST-MD5 cho username/password, nhưng cảnh báo chỉ dùng cùng TLS và không phù hợp làm lựa chọn production. Tài liệu ZooKeeper hiện hành cảnh báo riêng về digest ACL scheme, vốn gửi password khi xác thực và lưu hash SHA-1 không salt; không nên gộp cảnh báo của scheme này thành khẳng định về chi tiết nội bộ của SASL/DIGEST-MD5. Hãy chọn cơ chế được hỗ trợ, có bảo vệ credential và phù hợp chính sách hiện tại.

Kerberos principal của broker có thể chứa tên host và realm. Cấu hình ZooKeeper trong ví dụ loại hai thành phần này để các broker được nhìn như cùng một principal khi ACL được bật. Đây là quyết định gom danh tính: nếu cần phân quyền hoặc audit từng broker riêng, không được bỏ host/realm một cách máy móc.

Cấu hình ở server và broker client có hai vai trò khác nhau. Server ZooKeeper nạp JAAS `Server`, bật SASL và khai báo certificate; broker nạp JAAS `Client`, rồi mở TLS khi kết nối tới ZooKeeper. Thuộc tính JVM `-Djava.security.auth.login.config=/path/to/jaas.conf` trỏ tới file đăng nhập. Ví dụ rút gọn dưới đây dùng hai mục riêng; mỗi tiến trình chỉ cần nạp mục tương ứng:

```text
Server {
  com.sun.security.auth.module.Krb5LoginModule required
  useKeyTab=true storeKey=true
  keyTab="/path/to/zk-server.keytab"
  principal="zookeeper/zk1.example.com@EXAMPLE.COM";
};

Client {
  com.sun.security.auth.module.Krb5LoginModule required
  useKeyTab=true storeKey=true
  keyTab="/path/to/kafka-broker.keytab"
  principal="kafka/broker1.example.com@EXAMPLE.COM";
};
```

Phần cấu hình server bên dưới chỉ cho thấy tên thuộc tính và đường dẫn; hãy thay bằng giá trị phù hợp, giữ mật khẩu ngoài source/config công khai và kiểm tra tài liệu đúng phiên bản:

```properties
# ZooKeeper server: SASL/Kerberos and TLS listener
authProvider.sasl=org.apache.zookeeper.server.auth.SASLAuthenticationProvider
authProvider.x509=org.apache.zookeeper.server.auth.X509AuthenticationProvider
kerberos.removeHostFromPrincipal=true
kerberos.removeRealmFromPrincipal=true
secureClientPort=2181
serverCnxnFactory=org.apache.zookeeper.server.NettyServerCnxnFactory
ssl.keyStore.location=/path/to/zk-server.p12
ssl.keyStore.type=PKCS12
ssl.trustStore.location=/path/to/zk-clients.p12
ssl.trustStore.type=PKCS12
```

Tiến trình ZooKeeper nạp một mục JAAS `Server` như `Krb5LoginModule` cùng keytab/principal riêng. Tiến trình Kafka broker nạp riêng mục `Client` với keytab/principal của broker. Chỉ cấp mỗi danh tính và file cho tiến trình cần dùng chúng.

TLS bảo vệ connection tới ZooKeeper; certificate server cần khớp hostname mà client dùng để kết nối. Server cần keystore và truststore; broker cần truststore để xác minh server, còn keystore chỉ cần khi bật xác thực client bằng certificate. Các thuộc tính client trong ví dụ sách gồm `zookeeper.ssl.client.enable=true`, `zookeeper.clientCnxnSocket=org.apache.zookeeper.ClientCnxnSocketNetty` và `zookeeper.ssl.truststore.location`; thêm `zookeeper.ssl.keystore.location` khi ZooKeeper yêu cầu client certificate. Nếu cùng bật SASL và mutual TLS, một connection có thể mang cả SASL principal lẫn principal từ certificate. Mô hình ACL của ZooKeeper trong sách cho phép truy cập nếu một principal gắn với connection có quyền, nên phối hợp hai cơ chế phải được tính như hai danh tính có thể cấp quyền, không phải mặc định là hai điều kiện đồng thời.

Ở lớp authorization, `zookeeper.set.acl=true` khiến broker đặt ACL lên znode do nó tạo. Metadata thông thường được đọc rộng hơn nhưng chỉ broker được sửa; các đường dẫn nhạy cảm như thông tin credential SCRAM cần được bảo vệ riêng. ZooKeeper ACL gắn với từng node, không tự lan xuống toàn bộ cây, nên phải kiểm tra cả node con và các đường dẫn do ứng dụng tạo.

Nguyên lý vẫn còn: bảo vệ metadata plane, xác thực node nội bộ, giới hạn mạng, tránh để client thường truy cập nơi điều phối. Trong KRaft, bảo vệ controller listener và quyền truy cập metadata; bật SASL/TLS trên các đường broker-controller/inter-broker khi threat model yêu cầu, đồng thời giới hạn chúng trong mạng nội bộ. Kafka 4.4 lưu ACL trong metadata quorum qua `StandardAuthorizer`; không có bước bật SASL/TLS/ACL cho ZooKeeper như trong cấu hình lịch sử của sách.

Nếu vẫn vận hành một phiên bản Kafka còn dùng ZooKeeper, hãy áp dụng đúng tài liệu phiên bản đó. Bảo vệ ZooKeeper lúc ấy là một phần riêng của triển khai, không phải thiết lập KRaft.

## 42. Kafka không bảo vệ trước quản trị viên mà hệ thống đã tin cậy

Threat model phải nhìn cả hệ thống, không chỉ một broker hay listener. Hãy liệt kê mối đe dọa từ bên ngoài lẫn người bên trong, ước lượng rủi ro, ghi lại và ưu tiên chúng, rồi chọn biện pháp cho từng rủi ro. Nếu hệ thống chứa PII hoặc dữ liệu nhạy cảm, yêu cầu tuân thủ cũng nằm trong phạm vi này. Sách giới thiệu nguyên tắc nhưng không đi sâu vào một phương pháp threat modeling cụ thể.

Threat model cần nêu ai là đối thủ: client mạng không xác thực, user được xác thực nhưng quyền hạn chế, nhân viên nội bộ, broker bị xâm nhập hay administrator có quyền trên host. Kafka có thể kiểm soát principal client và mã hóa traffic; operator có shell/root trên broker thường có thể đọc log, sửa ACL hoặc nạp code chạy trong tiến trình.

JMX, Admin API, listener inter-broker, controller listener, filesystem, backup và JVM classpath đều thuộc attack surface. Plugin như authorizer, serializer, config provider hoặc callback handler thực thi code trong tiến trình Kafka; cài plugin cũng là quyết định tin cậy. Bảo vệ thêm platform bằng firewall, giới hạn quyền đọc các file cấu hình, key store, trust store và Kerberos keytab; nếu cần, mã hóa volume chứa log và metadata. Mật khẩu dạng chữ thường trong file vẫn có thể bị lộ khi file được copy, commit hoặc đưa vào log.

Mã hóa disk bảo vệ thiết bị bị đánh cắp nhưng không chặn administrator đang chạy broker. Nếu cần bảo vệ khỏi cả platform operator, phải cân nhắc message-level encryption và quản lý key ở trust domain khác.

## 43. Đừng để secret trong file cấu hình hoặc log có quyền đọc rộng

Client/broker properties có thể chứa password, token, keystore path và private-key password. File permission giúp hạn chế ai đọc được file nhưng không ngăn secret bị commit vào Git, đính vào ticket, in ra log hoặc copy sang máy build.

Kafka ConfigProvider cho phép lấy giá trị từ nguồn ngoài. Kafka 4.4 có `FileConfigProvider`, `DirectoryConfigProvider` và `EnvVarConfigProvider`; file provider có thể giới hạn bằng `allowed.paths`, còn provider môi trường có thể giới hạn bằng `allowlist.pattern`. Provider chỉ lấy giá trị từ nguồn được chỉ định: nó không tự mã hóa file nguồn, quản lý vòng đời secret hay quyết định ai được phép đọc file đó. ConfigProvider tùy chỉnh là code chạy trong tiến trình Kafka, vì vậy chỉ nạp plugin tin cậy và giới hạn đường dẫn cũng như biến môi trường nó có thể truy cập.

Ví dụ trong sách đi theo một luồng cụ thể: client cấu hình tên provider `gpg`; provider đọc `PASSPHRASE`, gọi GPG để giải mã cả file, nạp kết quả thành Java properties, rồi chỉ trả về các key mà caller yêu cầu. Phương thức đọc một tập key lọc kết quả theo yêu cầu và giữ lại TTL của dữ liệu nguồn. Nếu đọc file hoặc giải mã lỗi, provider ném lỗi để cấu hình không tiếp tục như thể đã lấy được credential. File được mã hóa có thể chứa `username` và `password`; cấu hình tham chiếu từng key như sau:

```properties
config.providers=gpg
config.providers.gpg.class=com.example.GpgProvider
username=${gpg:/path/to/credentials.props.gpg:username}
password=${gpg:/path/to/credentials.props.gpg:password}
```

Sách minh họa bước mã hóa file bằng `gpg --symmetric --output credentials.props.gpg --passphrase "$PASSPHRASE" credentials.props`. Đây là ví dụ theo phiên bản sách, không nên chép nguyên lệnh vào production: passphrase truyền qua đối số tiến trình có thể lộ trong process listing hoặc công cụ giám sát. Mẫu Java còn chạy GPG như subprocess và giữ plaintext khi phân tích file; truyền passphrase qua environment cũng không làm nó tự thành secret. Đường dẫn file, quyền đọc, log, memory, rotation và hành vi khi nguồn secret lỗi đều cần thiết kế riêng.

Điểm học ở đây là Kafka có extension point để nạp secret; provider không tự quản lý vòng đời hay mã hóa nguồn dữ liệu. Kafka 4.4 còn yêu cầu implementation `ConfigProvider` chịu được các lời gọi đồng thời; provider tự viết phải quản lý trạng thái và cache an toàn khi nhiều request cùng truy cập. Bản production nên dùng secret store và provider đã được đánh giá, giới hạn quyền đọc, không để secret xuất hiện trong command history hoặc log, và xác định rõ cách refresh cùng hành vi khi nguồn secret lỗi.

Secret manager nên quản lý owner, thời hạn, audit, rotation và quyền đọc. Đừng coi environment variable là bí mật tự động; nó vẫn có thể bị process cùng quyền, crash dump hoặc tooling đọc được.

## 44. Mật khẩu dynamic config có cách mã hóa riêng

Trong mô hình ZooKeeper của sách, broker có thể lưu một số cấu hình nhạy cảm dạng động—chẳng hạn mật khẩu keystore của listener—ở ZooKeeper dưới dạng mã hóa. `password.encoder.secret` và các tham số encoder được dùng khi ghi giá trị; encoder secret không được ghi kèm vào ZooKeeper nên broker phải có secret phù hợp để giải mã. Cách làm này tránh đặt chính mật khẩu đó dưới dạng chữ thường trong `server.properties`, nhưng không mã hóa mọi cấu hình, log Kafka, message hay dữ liệu trên disk. Secret dùng để mã hóa vẫn cần một nơi lưu riêng và quyền truy cập chặt.

Sách minh họa việc ghi mật khẩu keystore của broker vào ZooKeeper bằng lệnh như sau:

```sh
kafka-configs.sh --zookeeper <zk-host>:2181 --alter \
  --entity-type brokers --entity-name <broker-id> --add-config \
  'listener.name.external.ssl.keystore.password=<keystore-password>,password.encoder.secret=<encoder-secret>'
```

Đây là cú pháp của kiến trúc ZooKeeper trong sách, không phải lệnh triển khai KRaft hiện nay. Ví dụ dùng placeholder; không đưa secret thật vào đối số lệnh, shell history hoặc log.

Sách trình bày việc đổi secret cũ sang secret mới bằng rolling restart: broker cần giải mã cấu hình đã lưu bằng secret cũ rồi mã hóa lại bằng secret mới. Phải bảo vệ cả hai secret trong cửa sổ chuyển đổi, giữ bản sao cấu hình có thể khôi phục, và xác minh broker đọc được giá trị sau khi khởi động. Lệnh `kafka-configs.sh --zookeeper` thuộc kiến trúc ZooKeeper; phiên bản Kafka hiện hành phải được kiểm tra riêng.

**Ranh giới Kafka 4.4 KRaft:** cấu hình `password.encoder.*` bị loại bỏ. Trang Kafka 4.4 *KRaft vs ZooKeeper* nói dữ liệu nhạy cảm được lưu trong metadata records và Kafka không tự mã hóa dữ liệu đó. Vì vậy không dùng `password.encoder.secret` như bảo vệ at-rest cho KRaft; hãy bảo vệ metadata bằng mã hóa filesystem/volume và kiểm soát truy cập platform, còn secret ứng dụng nên được nạp từ nguồn được quản lý riêng.

Tài liệu Kafka 4.4 hiện có mâu thuẫn ngay tại điểm này: trang *Security Model* vẫn nói dynamic broker config được mã hóa trong metadata log bằng `password.encoder.secret`, trong khi trang *KRaft vs ZooKeeper* liệt kê `password.encoder.*` là cấu hình đã bỏ và nói dữ liệu KRaft không được Kafka mã hóa; Broker Configs 4.4 cũng không còn các khóa encoder này. Note này theo trang mô tả khác biệt KRaft cụ thể và cấu hình broker hiện hành. Trước khi triển khai, kiểm tra đúng bản Kafka đang chạy; không suy ra rằng metadata KRaft đã được mã hóa chỉ từ câu mô tả chung trong Security Model.

## 45. Availability cũng là mục tiêu bảo mật

Một tài khoản có quyền đúng vẫn có thể gửi request quá nhanh, mở quá nhiều connection hoặc buộc broker xử lý handshake liên tục. Quota, giới hạn connection theo listener/IP, authentication failure delay và monitoring giúp chia tài nguyên công bằng và hạn chế một số DoS.

Các dependency như KDC, DNS, OAuth issuer/JWKS endpoint, KMS, secret store và metadata quorum cũng ảnh hưởng khả năng kết nối hoặc giải mã. Theo dõi latency, refresh failure, token expiry, handshake error và controller reachability để phân biệt Kafka đang lỗi với identity/key service không sẵn sàng. Với triển khai ZooKeeper trong sách, metadata chỉ an toàn khi ZooKeeper cũng được giới hạn mạng và bảo vệ bằng TLS, SASL và ACL; KRaft chuyển ranh giới metadata sang controller/quorum.

Giới hạn quá thấp có thể tự gây outage cho workload hợp lệ. Hãy đặt chúng dựa trên mức tải, số connection và hành vi reconnect; bảo vệ availability không đồng nghĩa chặn càng nhiều càng tốt.

## 46. Theo một lần ghi từ tenant xanh đến quyết định deny

Giả sử producer tenant xanh mở <code>SASL_SSL</code> connection, token OAuth được kiểm tra bởi broker, principal thành <code>User:tenant-blue-writer</code>, rồi producer gửi record tới <code>orders-blue</code>. TLS bảo vệ luồng byte; SASL xác thực identity; StandardAuthorizer kiểm tra ACL Topic Write.

Nếu chính producer đó gửi tới <code>orders-red</code>, authentication vẫn thành công và TLS vẫn hợp lệ. Nhưng ACL không khớp resource, nên authorizer từ chối request. Nếu user bị xóa ở identity provider, connection hiện tại có thể vẫn sống cho tới reauthentication/disconnect; ACL deny hoặc thu hồi connection giải quyết một trạng thái khác.

Sự thay đổi điều kiện quan trọng là đổi listener từ SASL_SSL sang SASL_PLAINTEXT. Principal và ACL có thể giữ nguyên, nhưng token không còn được mã hóa trên đường truyền. Quyền đúng không sửa được thiếu confidentiality.

## 47. Tự kiểm tra: TLS có tự giới hạn quyền ghi topic không?

Một producer dùng TLS, broker certificate hợp lệ và client certificate hợp lệ. Producer gửi record vào topic của tenant khác. Chưa có ACL nào cấp hoặc deny thao tác đó. Broker có nên cho ghi không?

**Lời giải:** TLS xác minh connection và mã hóa traffic; nó không tự cấp quyền theo tenant. Kafka cần tạo principal từ certificate rồi authorizer phải kiểm tra quyền Write trên đúng topic. Với StandardAuthorizer và mặc định deny, không có ACL cho phép thì user thường bị từ chối. Nếu bật <code>allow.everyone.if.no.acl.found=true</code>, resource chưa có ACL có thể mở cho mọi người, nên không dùng tùy chọn đó như biện pháp cô lập tenant production.

## 48. Tự kiểm tra: password bị thu hồi có cắt connection cũ ngay không?

Một ứng dụng SASL/PLAIN đã kết nối sáng nay. Buổi trưa quản trị viên xóa password khỏi kho credential. Ứng dụng có thể gửi request bằng connection cũ không?

**Lời giải:** Có thể. Authentication đã diễn ra khi connection mở; xóa password thường ngăn lần đăng nhập mới chứ không nhất thiết đóng connection cũ ngay. Reauthentication giới hạn thời gian connection được dùng credential cũ; ACL có thể chặn thao tác theo principal; đóng connection là bước ứng cứu khác. Cần chọn biện pháp theo mức khẩn cấp và đo ảnh hưởng đến client.

## 49. Quy trình thiết kế security bắt đầu từ luồng và danh tính

Trước khi mở listener, vẽ client, broker, controller, KMS, identity provider, admin tool và đường đi của record. Với từng luồng, xác định network boundary, protocol, principal, resource, operation, key/secret owner, audit log và failure behavior.

Sau đó, cấu hình một listener bảo mật, xác minh hostname, principal mapping, ACL tối thiểu và client metadata endpoints. Rollout theo giai đoạn, theo dõi auth failure/ACL deny/ISR, rồi đóng listener cũ. Cuối cùng, kiểm tra rotation, thu hồi, log retention, backup encryption, controller network và JMX.

Một thiết kế tốt trả lời được: **ai đang kết nối, broker biết điều đó bằng gì, principal được làm gì, record được bảo vệ ở đâu, và khi credential bị lộ ta thu hồi nó trong bao lâu?**

## 50. Tóm tắt

Một sự cố dữ liệu kéo theo chi phí cô lập và khắc phục, thời gian outage trong lúc áp dụng bản sửa, khả năng bị phạt do vi phạm quy định và tổn hại danh tiếng. Vì thế, sách tổng kết bảo mật theo các mục tiêu cần bảo vệ xuyên suốt luồng dữ liệu, thay vì xem một cấu hình là lời giải cho mọi rủi ro.

| Mục tiêu | Lớp bảo vệ | Giới hạn cần nhớ |
| --- | --- | --- |
| Xác thực client | SASL hoặc TLS với client certificate | Reauthentication giới hạn thời gian credential bị lộ còn được dùng; xác thực không tự cấp quyền trên topic |
| Xác thực server | TLS kèm xác minh hostname; một số SASL mechanism có xác thực hai chiều | Client phải kiểm tra đúng broker, không chỉ kiểm tra rằng connection đã được mã hóa |
| Riêng tư trên đường truyền | TLS | Không mã hóa log segment, metadata hay backup trên disk |
| Quyền thao tác | Authorizer tùy chỉnh hoặc ACL tích hợp | Theo mô hình của sách, authorizer kiểm tra thao tác của client lẫn broker; quyền không mã hóa payload và không chống được operator có quyền tin cậy |
| Riêng tư khi lưu | Mã hóa volume hoặc mã hóa message trước khi gửi | Volume encryption không chặn operator; mã hóa message làm broker không đọc được payload |
| Toàn vẹn | TLS trên connection; chữ ký số hoặc cơ chế end-to-end khi cần | TLS bảo vệ một chặng truyền; chữ ký end-to-end giải quyết phạm vi rộng hơn |
| Khả năng truy vết | Authorizer log, request log và metric | Header do producer gửi không tự chứng minh nguồn gốc; log cũng cần được bảo vệ và lưu giữ phù hợp |
| Availability | Quota, giới hạn connection, bảo vệ KRaft controller hoặc ZooKeeper | Giới hạn sai hay dependency identity/key hỏng cũng có thể gây outage |
| Secret cấu hình | ConfigProvider hoặc secret store | Provider chỉ nạp giá trị; nó không tự quản lý secret hay mã hóa backing store |

TLS không thay ACL. ACL không mã hóa disk. Mã hóa disk không ngăn administrator đọc dữ liệu từ broker. Token ngắn hạn không tự đóng connection cũ. Với Kafka 4.4 KRaft, metadata nhạy cảm không được Kafka tự mã hóa; bảo vệ storage và secret phải nằm trong lớp platform hoặc ứng dụng tương ứng.

Không có một bộ cấu hình phù hợp cho mọi use case. Hãy chọn cơ chế theo rủi ro của từng luồng, rồi kết hợp khả năng sẵn có và extension point của Kafka với hệ thống bảo mật tổ chức đang vận hành; đồng thời khóa chặt cả platform bên dưới Kafka.

Nguồn sách: *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 11, PDF pp.420–481. Đã kiểm tra trực quan Figure 11-1 (p.422), Figure 11-2 (p.459), và Table 11-1 (pp.464–465). Các mô hình/API hiện hành được đối chiếu với Kafka 4.4: [Security Overview](https://kafka.apache.org/44/security/security-overview/), [Listener Configuration](https://kafka.apache.org/44/security/listener-configuration/), [Encryption and Authentication using SSL](https://kafka.apache.org/44/security/encryption-and-authentication-using-ssl/), [Authentication using SASL](https://kafka.apache.org/44/security/authentication-using-sasl/), [Authorization and ACLs](https://kafka.apache.org/44/security/authorization-and-acls/), [RFC 5802 SCRAM](https://www.rfc-editor.org/rfc/rfc5802.html) and [RFC 7628 OAUTHBEARER](https://www.rfc-editor.org/rfc/rfc7628.html), [Security Model](https://kafka.apache.org/44/security/security-model/), [KRaft vs ZooKeeper](https://kafka.apache.org/44/getting-started/zk2kraft/), [Kafka Design](https://kafka.apache.org/44/design/design/), [Incorporating Security Features in a Running Cluster](https://kafka.apache.org/44/security/incorporating-security-features-in-a-running-cluster/), [Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/) và [Configuration Providers](https://kafka.apache.org/44/configuration/configuration-providers/), [ConfigProvider API](https://kafka.apache.org/44/javadoc/org/apache/kafka/common/config/provider/ConfigProvider.html), [Authorizer API](https://kafka.apache.org/44/javadoc/org/apache/kafka/server/authorizer/Authorizer.html), [KafkaPrincipalSerde API](https://kafka.apache.org/44/javadoc/org/apache/kafka/common/security/auth/package-summary.html), [ZooKeeper Security](https://zookeeper.apache.org/security/), and [NIST Message Authentication Codes](https://csrc.nist.gov/projects/message-authentication-codes). Tài liệu Kafka 4.4 được đối chiếu có mâu thuẫn về `password.encoder.*` trong KRaft; note ghi rõ khác biệt thay vì suy diễn. Lệnh CLI và cấu hình trong bài là ví dụ minh họa; không có cluster Kafka nào được chạy.

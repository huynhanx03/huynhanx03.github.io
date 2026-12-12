---
title: "Self-service platform và đội ngũ sở hữu dữ liệu"
category: "Messaging"
tags: ["data-mesh", "self-service", "platform-engineering", "team-ownership", "governance", "data-products"]
description: "Theo một data product từ yêu cầu của domain qua provisioning, policy, bảo vệ dữ liệu, lineage và đội ngũ vận hành."
updated: 2026-11-22
translationKey: "messaging/self-service-data-platform-and-teams"
draft: false
---

Fulfillment muốn công bố một luồng báo đơn giao trễ cho Customer Support. Đội này biết trạng thái đơn hàng nào có ý nghĩa và lúc nào cần thông báo, nhưng không nhất thiết biết phải tạo bao nhiêu broker, đặt ACL nào, nối connector ra sao hay ghi lineage ở đâu. Cấp quyền quản trị Kafka giúp họ tạo topic nhanh hơn, nhưng không trả lời schema nào phù hợp, ai được đọc, dữ liệu giữ bao lâu, ai trả tiền hay ai xử lý khi pipeline dừng.

*Streaming Data Mesh* gọi những công cụ giúp domain hoàn thành các việc đó là **self-service infrastructure**: người dùng nêu mục đích ở một giao diện dễ dùng; nền tảng xử lý phần hạ tầng và guardrail phức tạp phía sau. Cuốn sách minh họa giao diện bằng CLI, nhưng bài toán lớn hơn là tạo một quy trình có thể provision tài nguyên, thực thi policy và bàn giao sản phẩm mà vẫn giữ domain chịu trách nhiệm về ý nghĩa cùng lời hứa dữ liệu.

Ta sẽ lần theo yêu cầu từ lúc Fulfillment chọn quy mô platform tới lúc Customer Support được cấp quyền đọc sản phẩm late-order.v1. Trên đường đi, ta sẽ thấy vì sao lệnh tạo topic chưa phải data product, đội nào phải làm gì và điều gì xảy ra khi capacity hoặc identity chưa đủ để cho request chạy tiếp.

## 1. Self-service che phần phức tạp; nó không xóa trách nhiệm

Một domain cần tạo, nối, biến đổi, công bố và hỗ trợ data product. Mỗi thao tác chạm tới nhiều hệ thống: stream platform, connector runtime, schema registry, catalog, identity provider, policy engine, lineage service và monitoring. Nếu người dùng phải cấu hình từng hệ thống bằng giao diện riêng, họ phải hiểu rất nhiều chi tiết hạ tầng trước khi giải quyết được nhu cầu nghiệp vụ.

Self-service đặt một giao diện ổn định giữa domain và các dịch vụ đó. Domain yêu cầu “tạo sản phẩm có thể phục vụ hai domain tiêu thụ, giữ freshness trong giới hạn thống nhất và chỉ cho phép nhóm liên quan đọc”; nền tảng dịch yêu cầu này thành cluster profile, topic, connector, contract, ACL, lineage và dashboard. Chi tiết được ẩn sau một hợp đồng rõ ràng, chứ không biến mất.

Domain biết product có ý nghĩa gì, dữ liệu có đúng không, ai cần dùng và purpose nào được chấp nhận. Platform team hiểu loại cluster, connector, policy và giới hạn vận hành. Công cụ nối hai phần đó; nó không thể thay domain quyết định “late” nghĩa là gì hay tự kết luận consumer có nên thấy field nhạy cảm hay không.

## 2. Hỏi domain về kết quả và tải dự kiến, không hỏi số broker

Domain thường không thể chọn số broker, partition hay cấu hình retention hợp lý nếu chưa hiểu workload và trade-off vận hành. Đưa từng nút hạ tầng vào form sẽ khiến self-service phụ thuộc đúng loại hiểu biết mà giao diện đang muốn giảm bớt.

Chương 6 đề xuất hỏi gần với nhu cầu hơn: quy mô nhỏ hay lớn, dự kiến có bao nhiêu data product, có bao nhiêu domain tiêu thụ và cần loại capacity nào. Nền tảng kết hợp câu trả lời với các giới hạn đã đo: throughput, lưu lượng consumer, retention, số kết nối và ngân sách. Nhãn “small” chỉ có ích khi tổ chức định nghĩa nó bằng cấu hình, giới hạn và service level cụ thể.

Một profile không nên che một con số đoán mò. Nếu workload nằm ngoài các profile đã kiểm chứng, workflow cần xin thêm thông tin hoặc chuyển request cho người quản lý capacity xem xét. Provision quá nhỏ gây lag và vi phạm lời hứa; provision quá lớn làm tăng chi phí và phần việc vận hành. Self-service tốt đưa ra lựa chọn domain hiểu được, đồng thời giữ được giới hạn platform có thể chịu trách nhiệm.

## 3. CLI chỉ là một hình dạng của giao diện

Cuốn sách dùng chương trình minh họa sdm.py và lệnh trợ giúp -h để cho thấy người dùng thấy những thao tác, tham số và kết quả nào. CLI tiện cho ví dụ vì command tree dễ mô tả trên trang sách. Cùng hợp đồng đó có thể được cung cấp qua REST API hoặc web UI; CLI không phải đặc tính bắt buộc của data mesh.

Giao diện cần nhận ý định và trả trạng thái dễ hiểu. Request có thể cần domain, product/resource, purpose, profile, owner, deadline và thuộc tính để policy đánh giá. Kết quả cần cho biết request đã xác thực, đang chờ capacity, cần owner phê duyệt, đã provision hay thất bại ở bước nào. Nếu chỉ báo “command thành công” trong khi ACL hoặc monitoring chưa được cấu hình, người dùng không biết product đang ở trạng thái nào.

CLI trong sách tách thao tác thành các command như cluster, connect, streaming, access, users, login và logout; domain cho phép liệt kê, xem thông tin và xin quyền dùng product từ domain khác. Người dùng có thể gọi trợ giúp ở từng cấp để xem subcommand, đối số và option. Đây là một cách biến quy trình thành giao diện khám phá được, không phải danh sách lệnh mà hệ thống của bạn phải dùng nguyên xi.

Phần help trong ví dụ có cấu trúc: cách gọi command, mô tả, options, commands và mô tả từng subcommand. Lệnh `version` chỉ in phiên bản CLI; nó không xác nhận phiên bản API hay dịch vụ phía server tương thích. Khi thiết kế CLI riêng, help cần cho người dùng biết input nào bắt buộc, bước nào sẽ thay đổi resource và quyền nào cần có trước khi chạy.

Command và help output trong sách là thiết kế minh họa, không phải CLI production có thể cài đặt rồi chạy nguyên văn. Hệ thống thật còn cần versioning, validate đầu vào, quyền theo role, retry, idempotency, audit và thông báo lỗi đủ để người dùng tự sửa phần họ kiểm soát.

## 4. Xác lập domain và identity trước khi thay đổi tài nguyên

Ví dụ trong sách bắt đầu bằng đăng nhập. Lệnh này tạo security credentials và cấu hình domain, lưu trong thư mục ẩn trên hệ điều hành để các command sau đọc lại. Cách này tránh gõ lại identity ở từng lệnh, nhưng lưu credential lâu dài trong thư mục ẩn trên máy cá nhân chỉ là cách minh họa đơn giản.

Trong hệ thống thật, identity cần gắn với issuer, người hoặc workload, domain, môi trường và thời hạn. Token ngắn hạn từ SSO hoặc workload identity thường dễ thu hồi và audit hơn secret sống lâu được chép vào file cấu hình. Nếu connector hay service cần secret, workflow nên lấy từ secret manager, giới hạn quyền đọc và hỗ trợ rotation hoặc revoke. Không đưa private key, password hay token vào SQL, AsyncAPI, Git hoặc log.

Identity xác nhận **ai gửi request**; nó chưa quyết định **request được phép làm gì**. Sau khi principal được xác thực, policy mới đánh giá principal, action, resource, purpose, environment và scope. “Đã login” không có nghĩa là được publish mọi topic.

## 5. Tách thao tác tài nguyên khỏi dịch vụ governance

Chương 6 nhóm self-service thành hai nhánh. Nhánh tài nguyên quản lý thứ domain cần để tạo và chạy sản phẩm. Nhánh governance giúp các domain phối hợp và thực thi quy tắc chung.

| Nhánh | Ví dụ trong mô hình sách | Câu hỏi cần trả lời |
| --- | --- | --- |
| Tài nguyên | Cluster, topic, Connect cluster, connector, stream processor, SQL và UDF | Cần tạo hay cập nhật resource nào, cho domain và môi trường nào? |
| Governance | Login, users, access grant, schema/standard, security và lineage | Ai được làm gì, dữ liệu theo chuẩn nào, thay đổi được ghi nhận ở đâu? |

Hai nhánh gặp nhau trong một workflow nhưng không phải cùng một quyết định. Tạo topic là thay đổi resource. Cho domain khác đọc topic là quyết định access. Đăng ký schema là công bố contract; kiểm tra record có đúng schema là validation. Một nút “publish” có thể làm giao diện gọn, nhưng trạng thái phía sau vẫn cần cho biết bước nào đã hoàn tất.

Trong cách nhóm command của Chương 6, cluster, connect và streaming quản lý resource; access, users, login và logout hỗ trợ governance. Command domain nằm ở ranh giới hợp tác: nó mô tả domain và khởi tạo request liên domain. Tách command giúp nhìn rõ thao tác nào tạo hoặc chạy tài nguyên, thao tác nào xác lập identity/quyền, và thao tác nào nối hai domain.

## 6. Provision cluster theo guardrail và mức phê duyệt phù hợp

Cluster đại diện cho streaming platform mà domain dùng. Mô hình sách cho phép list và describe cluster nhưng không cho domain create/delete cluster trực tiếp, vì cluster tốn kém và quyết định sai có thể ảnh hưởng nhiều sản phẩm. Domain trình bày lý do, workload và kiến trúc; central team kiểm tra security, governance, capacity rồi mới provision.

Đó là một ví dụ về **human gate**, không phải yêu cầu mọi thay đổi phải gửi ticket. Cluster cơ sở, namespace hoặc profile đã được phê duyệt có thể cấp tự động trong quota định sẵn. Mở rộng vượt quota, chọn topology khác hoặc thay đổi có blast radius lớn mới cần approval. Nếu mọi topic nhỏ đều đợi trung tâm, self-service chỉ đổi tên hàng đợi. Nếu domain có thể tạo mọi cluster với quyền root, guardrail không còn tác dụng.

Infrastructure-as-code giúp thực hiện cùng một profile theo cách lặp lại và review được. Với Terraform, chẳng hạn, plan cho thấy thay đổi dự định rồi apply mới thực hiện; đây là quy trình riêng của Terraform, không phải cam kết rằng mọi thao tác self-service tự động an toàn. Service vẫn cần xác định workspace, quyền, state, approval boundary và cách xử lý drift. Terraform, Ansible, Chef, Puppet và cloud CLI trong sách là ví dụ công cụ, không phải kiến trúc bắt buộc.

“Serverless” ở đây nói về trải nghiệm: domain không tự vận hành broker và node. Server, capacity, upgrade, incident và hóa đơn vẫn tồn tại; platform hoặc SaaS provider chịu một phần việc theo hợp đồng dịch vụ. Ẩn hạ tầng khỏi người dùng không có nghĩa tổ chức có thể bỏ qua nó.

Ví dụ trong sách tự động provision streaming platform, stream processor và Connect cluster cơ sở khi tạo domain; UDF và connector được thêm khi cần. Mô hình này giảm bước lặp lại, nhưng chỉ an toàn nếu profile mặc định có quota, identity và trách nhiệm vận hành rõ. Nó cũng không có nghĩa mọi connector hay UDF trong repository đều được triển khai tự động.

## 7. Topic có vòng đời; publish là một bước khác

Trong CLI mô hình, topic là resource nằm trong cluster. Domain có thể list, create, delete, produce, consume và describe topic. Bao command của broker trong giao diện riêng giúp dùng default an toàn và giảm cấu hình lặp lại.

Nhưng tạo topic chỉ tạo nơi chứa record. Nó chưa cho biết record có nghĩa gì, producer nào sở hữu, consumer nào được dùng, field nào nhạy cảm, dữ liệu giữ bao lâu hay ai xử lý khi pipeline dừng. Lệnh publish trong sách là điểm bắt đầu cho workflow lớn hơn: thu metadata, schema, lineage, AsyncAPI, quyền, monitoring và đưa product vào catalog.

Tên topic cũng là namespace cần quản lý. Khi nhân bản dữ liệu sang domain tiêu thụ, prefix theo producer domain có thể tránh trùng tên trong cluster consumer. Prefix giải quyết collision; nó không thay owner, contract, access policy hay lineage.

Trong ví dụ CLI, nhóm lệnh topic gồm list, create, delete, publish, consume, produce và describe. Việc publish xuất hiện dưới topic không làm hai khái niệm nhập làm một: create tạo resource; publish khởi chạy bước công bố metadata, contract, access và monitoring.

Ví dụ tạo topic của sách truyền cả tên topic và ID cluster đích. Khi bọc CLI của broker, self-service có thể đặt các default đã được duyệt để domain không phải tự chọn từng tham số hạ tầng; những default đó vẫn phải được kiểm tra theo workload và policy của tổ chức.

## 8. Request liên domain phải kiểm tra capacity ở cả hai đầu

Khi một domain xin dùng data product của domain khác, request không nên lập tức thành ACL. Chương 6 mô tả workflow có các bước phụ thuộc nhau:

1. Xác định producer, product, consumer và identity đã xác thực.
2. Kiểm tra producer có capacity phục vụ thêm consumer không.
3. Kiểm tra consumer có capacity nhận dữ liệu không.
4. Nếu một đầu chưa đủ, báo đúng domain và giữ request ở trạng thái chờ.
5. Gửi yêu cầu cho product owner của producer để approve hoặc deny.
6. Sau khi duyệt, provision read-only access và replication process cần thiết.

Mô hình trong sách tạo replication từ platform producer sang platform consumer và prefix product theo producer để tránh collision. Replication có thể giảm tải truy vấn xuyên domain và tạo ranh giới vận hành rõ. Đổi lại, nó tạo thêm bản sao, network/storage cost, độ trễ, retention và nghĩa vụ xóa dữ liệu. Producer và consumer cần hiểu các hệ quả đó trước khi chọn cách phân phối.

Capacity check không thể chỉ nhìn một con số tĩnh. Nó cần workload dự kiến, số consumer, throughput, partition, retention, headroom và phản ứng khi vượt ngưỡng. Nếu request đưa hệ thống sát giới hạn đã thống nhất, workflow phải báo hoặc yêu cầu đổi profile; không nên cấp ACL trước rồi để consumer phát hiện qua outage.

Trong CLI minh họa, consumer gọi `domain request` với hai đối số bắt buộc: ID domain producer và ID data product. Request trước hết kiểm tra producer có thể phục vụ thêm một domain và consumer có thể nhận product hay không. Nếu cả hai đạt điều kiện, producer owner mới quyết định grant; grant khởi tạo quyền đọc và replication. Workflow nên giữ rõ trạng thái chờ capacity, chờ owner, đang provision, hoàn tất hoặc thất bại để retry không tạo grant trùng.

## 9. Connector và SQL cần cùng vòng đời với product

**Connector** di chuyển dữ liệu vào hoặc ra streaming platform. Sách mô tả central repository giữ connector artifact đã được quản lý; domain chọn connector, đưa config rồi start, stop, restart hoặc update theo workflow. Cách này giúp domain không phải tự tìm và cài binary bất kỳ. Repository vẫn cần review nguồn gốc, version, dependency, quyền và lịch cập nhật.

Cấu hình connector có thể chứa endpoint, credential và lựa chọn dữ liệu; cần validate trước khi chạy. Secret nên được tham chiếu từ secret manager thay vì ghi nguyên văn vào YAML hoặc command history. Một lần update cũng có thể đổi output, nên schema, lineage và compatibility cần được xem lại cùng connector state.

Trong CLI của sách, connector có add, deployed, describe, drop, list, restart, start, stop và update; UDF có add, describe, drop, list và update. Artifact được lấy từ repository trung tâm rồi cấu hình vào Connect cluster hoặc thư viện UDF. Đây là vòng đời thực thi, nên cần theo dõi version và trạng thái triển khai thay vì chỉ ghi nhận file đã chọn.

Stream processor nhận một hay nhiều nguồn rồi tạo output. Cuốn sách gợi ý add, explain, list, ps, start, stop, restart, update và drop SQL. Khi thêm SQL, có thể phân tích query để tìm nguồn/đích; nếu query phức tạp, người dùng khai báo sources và destination. Một join có thể đọc nhiều nguồn, vì vậy metadata không nên giả định mỗi job chỉ có một input.

Ví dụ `sql add` của sách nhận file SQL và mô tả; hai option `--sources` và `--destination` có thể khai báo tường minh khi parser không nhận ra được lineage. `sources` ở dạng số nhiều vì một câu lệnh có thể join nhiều stream rồi ghi sang một stream đích. Đây là giao diện của CLI minh họa, không phải cú pháp chuẩn của mọi stream processor.

Để ghi lineage, workflow cần biết job/run, input, output, schema và transformation. Mỗi thay đổi SQL phải đồng bộ lineage trước/sau deploy theo một trạng thái có thể quan sát. Nếu parser không xác định được nguồn/đích, người viết phải khai báo rõ thay vì để catalog đoán.

Khi thay SQL, không chỉ cập nhật job. Cần kiểm tra schema đích, policy, lineage và monitoring sao cho cùng phản ánh một phiên bản deployment. Nếu job mới chạy mà graph còn trỏ query cũ, consumer và auditor đang nhìn vào mô hình hệ thống lỗi thời.

## 10. Công bố product là workflow nhiều bước

Trong ví dụ sách, publish nhận cluster, topic, tên và mô tả. Self-service lấy phần còn lại từ các hệ thống đã nối: schema, toàn bộ lineage kể cả product upstream, AsyncAPI document, catalog registration, access controls và monitoring agents.

Ở help của lệnh publish, bốn input bắt buộc là cluster ID, topic, tên product và mô tả. Workflow sau đó gom schema cùng ví dụ nếu có, toàn bộ lineage kể cả product upstream, tạo và đăng ký AsyncAPI YAML, áp access control và cài monitoring agent. Doanh nghiệp có thể thêm bước của mình; danh sách tối thiểu này cho thấy vì sao một lệnh publish cần điều phối nhiều service.

Một workflow rõ ràng có thể đi qua draft, validated, provisioning, published, failed và retiring. Mỗi trạng thái ghi bước đã chạy, đầu ra, phiên bản config và owner. Nếu catalog đăng ký thành công nhưng ACL thất bại, product không nên hiển thị như đã sẵn sàng. Retry cần idempotent; nếu không thể hoàn tác một bước, workflow cần nêu trạng thái dở dang và cách phục hồi.

Quy trình xuất bản cũng là nơi policy được thực thi: kiểm tra owner, field classification, schema, naming standard, purpose, access default và điểm đo SLO. Các metadata này phải khớp enforcement tại broker/service, không chỉ nằm trên trang mô tả. Đây là cách “easy button” đưa quy tắc doanh nghiệp vào đường triển khai hàng ngày.

## 11. Governance service thường cần security, standards và lineage

Sách chia governance service thành ba nhóm:

| Nhóm | Công việc | Ví dụ domain nhìn thấy |
| --- | --- | --- |
| Security | Xác thực domain, phân quyền và bảo vệ nội dung product | Đăng ký identity, xin grant, mã hóa field, xem access đã cấp |
| Standards | Kiểm tra pattern dữ liệu và thay đổi contract | Schema registry, validation rule, compatibility check |
| Lineage | Ghi bước tạo, biến đổi, kết hợp và publish | Gửi metadata job/run/input/output để dựng graph |

Domain gọi các interface này lúc phát triển và publish. Central/platform team vận hành service nền, policy chung và tích hợp. “Domain không phải tự cấu hình KMS” không có nghĩa security tự xảy ra: input, purpose, principal, grant, key và enforcement vẫn cần được xác định, kiểm tra và theo dõi.

## 12. Mã hóa, tokenization và phát hiện dữ liệu nhạy cảm khác nhau

**Encryption** biến dữ liệu thành ciphertext mà bên có key phù hợp mới giải mã được. Ví dụ sách mô tả consumer tạo cặp public/private key, gửi public key đã xác minh tới producer; producer mã hóa field bằng public key, consumer giữ private key để giải mã. Không gửi private key sang producer. Kênh phân phối public key cũng phải xác thực chủ sở hữu; nếu attacker thay public key, producer có thể mã hóa dữ liệu cho attacker.

Mã hóa record không thay ACL hay TLS. Producer vẫn cần kiểm soát ai đọc ciphertext; TLS bảo vệ kênh truyền; message-level encryption bảo vệ field qua một phần hệ thống trung gian. Khi consumer giải mã, dữ liệu trở lại plaintext. Nhiều workload dùng envelope encryption: data key mã hóa dữ liệu, KMS bảo vệ data key. Cách triển khai tùy provider; không có một dịch vụ chung tự động chia sẻ private key cho mọi domain.

Chương 6 còn xem KMS là nơi quản lý và audit việc trao đổi key giữa domain, đồng thời lên lịch rotation để giảm thời gian một key bị lộ có thể bị lạm dụng. Ví dụ cặp public/private key trong sách là mô hình giải thích; triển khai thực tế phải tuân thủ khả năng và quy trình của KMS đang dùng. Tự động rotation không áp dụng giống nhau cho mọi loại key; cần biết cách re-encrypt hoặc đọc dữ liệu cũ sau khi đổi key.

Trong luồng minh họa, consumer tạo cặp key, giữ private key và gửi public key đã xác thực cho producer. Một thao tác access grant có thể nối quyết định nghiệp vụ với việc trao public key; KMS lưu thông tin cuộc trao đổi để audit và hỗ trợ rotation. Grant cần chứa product và domain consumer rõ ràng, được phê duyệt, ghi log và có thể thu hồi. Không gửi private key cho producer.

Sách dùng UDF để làm rõ nơi phép bảo vệ chạy trong stream processor:

| Luồng | Phép biến đổi minh họa | Kết quả |
| --- | --- | --- |
| Producer mã hóa field | `encrypt(SSN, consumer_public_key)` | Product chứa ciphertext; consumer cần private key được giữ ở phía mình để giải mã. |
| Consumer giải mã | `decrypt(SSN, consumer_private_key)` | Giá trị trở lại plaintext trong domain consumer; chỉ nên chạy khi purpose và quyền cho phép. |
| Producer token hóa | `tokenize(SSN)` | Product chứa token để tra cứu; không cần key pair để biến token thành dữ liệu gốc. |
| Consumer detokenize | `detokenize(token)` | Gọi dịch vụ giữ mapping; access vào vault cần được quản lý như một quyền nhạy cảm. |

Đây là các UDF trong mô hình của sách; không giả định tên hàm sẽ có sẵn trong một SQL engine bất kỳ. Chẳng hạn, ksqlDB có built-in functions và mở rộng bằng custom UDF viết bằng Java; cách đóng gói, nạp, kiểm tra type và bảo vệ UDF phụ thuộc engine. UDF cần được provision, quản lý version và cấp đúng key/service; tokenization thêm dependency vào token vault.

**Tokenization** thay giá trị gốc bằng token rồi tra token qua dịch vụ giữ mapping. Consumer không giải mã token; nó cần quyền gọi detokenization. Đổi lại, token vault trở thành dependency cần kiểm soát access, availability, audit và retention. Tokenization không xóa khả năng liên kết nếu token ổn định hoặc có thể ghép với dữ liệu khác.

Sách gợi ý service dùng ML phát hiện field có thể chứa thông tin nhạy cảm, chẳng hạn comment tự do. Đây là công cụ tìm dấu hiệu, không phải bằng chứng dữ liệu sạch: classifier có thể bỏ sót hoặc gắn nhầm. Domain vẫn cần classification, validation, owner review và quyết định rõ field nào được publish.

## 13. Authentication tạo principal; authorization quyết định principal được làm gì

Các cách trong sách gồm mTLS, Kerberos, secret/key được ánh xạ tới identity và OAuth. Chúng không phải tên khác nhau cho cùng một thao tác; chúng khác cách cấp, xác minh và luân chuyển credential. mTLS chứng minh hai đầu giữ certificate/private key phù hợp trong phiên TLS; OAuth dùng token cho access; secret tĩnh dễ dùng nhưng cần rotation và bảo vệ khỏi lộ.

Trong Kafka, authentication thiết lập KafkaPrincipal; authorization kiểm tra principal có quyền operation trên topic, group hay resource nào. ACL có thể giới hạn principal, operation và resource pattern. Login thành công không có nghĩa được đọc mọi topic; cấp identity mà không cấu hình authorizer cũng không tạo giới hạn access như operator mong muốn.

Mỗi phương thức cần được đánh giá theo workload, revoke, rotation, audit và phạm vi quyền. Quyền consumer nên hẹp theo product, topic, group, operation và môi trường. Credential đọc dữ liệu không nên đồng thời có quyền publish hoặc quản trị cluster nếu công việc không cần.

Có thể hình dung streaming platform như các cổng input/output của product: producer ghi qua output port, consumer đọc qua input port, và từng cổng phải được bảo vệ. Business chọn cơ chế phù hợp như mTLS, Kerberos, secret/key mapping hay OAuth; self-service có thể che cấu hình khỏi domain nhưng phải áp dụng đúng authentication và authorization ở cổng đang chạy. Giao diện access cũng nên cho owner xem product nào đã được grant và các domain nào đang dùng, để việc revoke dựa trên trạng thái thật.

## 14. Audit log phải đi cùng quyết định cấp quyền

Khi owner grant quyền, workflow nên ghi ai yêu cầu, principal/issuer đã xác thực, product/version, action/scope, người duyệt, lý do, thời điểm, hạn dùng và ACL/policy version đã đổi. Mã correlation nối request, resource change và audit event để operator theo một lần cấp quyền từ đầu tới cuối.

Audit có hai phần: ghi sự kiện và cho người chịu trách nhiệm truy vấn. Product owner cần biết ai đang đọc dữ liệu để phát hiện consumer cũ, revoke quyền khi product kết thúc và trả lời kiểm toán. Log không nên ghi secret hay nội dung nhạy cảm nguyên vẹn; retention và quyền đọc audit log cũng cần policy riêng.

Request có thể được approve nhưng triển khai ACL thất bại. Đó là hai trạng thái khác nhau và cần hiển thị khác nhau. Không ghi “approved” rồi bỏ quên provisioning chưa xong.

CLI access trong sách có ba thao tác dễ phân biệt: `describe` xem access control của một product, `grant` cấp quyền cho consuming domain, còn `list` liệt kê quyền trên nhiều product/domain. Đây là giao diện cho policy và trạng thái thật; nếu quyền bị thu hồi hoặc product hết vòng đời, owner cần tìm được consumer còn sử dụng trước khi thay đổi.

## 15. Schema registry giúp chia sẻ, kiểm tra và thay đổi contract

Schema registry cho producer đăng ký schema và consumer lấy schema để diễn giải record. Một số broker/serializer có thể kiểm tra record trước khi chấp nhận. Registry cũng có thể so compatibility phiên bản mới với phiên bản trước theo policy được chọn.

Chương 6 nêu Karapace và Apicurio làm ví dụ schema registry; các định dạng được nhắc tới gồm Avro, Protocol Buffers và JSON. Producer đăng ký schema gắn với product để consumer biết cách đọc record. Registry có thể tham gia bước kiểm tra ở producer hoặc consumer path nếu serializer/platform được cấu hình để gọi nó; việc có registry không tự chứng minh mọi record đã được kiểm tra hay dữ liệu đúng nghĩa nghiệp vụ.

| Chính sách | Câu hỏi | Thứ tự rollout thường dùng |
| --- | --- | --- |
| Backward | Consumer mới có đọc dữ liệu theo schema cũ không? | Nâng consumer trước producer |
| Forward | Consumer cũ có đọc dữ liệu theo schema mới không? | Nâng producer trước; xem xét dữ liệu cũ còn tồn tại rồi mới nâng consumer |
| Full | Hai chiều có tương thích không? | Có thể tách rollout trong phạm vi version đã kiểm tra |
| Transitive | So với version gần nhất hay mọi version đã đăng ký? | Cần thiết khi consumer/dữ liệu cũ có thể còn qua nhiều lần đổi |

Đây là mô hình tư duy; tên, rule và default phụ thuộc format, serializer, registry và config. Tài liệu Confluent phân biệt FULL với FULL_TRANSITIVE; không áp một danh sách add/remove field cho mọi Avro, Protobuf, JSON Schema hay mọi registry.

Schema hợp lệ chưa chắc consumer hiểu đúng nghiệp vụ. Nếu status đổi nghĩa mà kiểu vẫn là string, checker có thể không nhận ra. Cần versioning, purpose, rollout, deprecation và thông báo consumer cùng schema. Registry cho phép đăng ký không có nghĩa owner chấp nhận mọi cách sử dụng.

Schema có thể khai báo pattern cho field như số điện thoại, nhưng regex chỉ kiểm tra một số hình dạng chuỗi; nó không chứng minh số đó có thật hay theo đúng quốc gia. Custom logical type/validation chỉ chạy khi serializer, registry và validator hỗ trợ; cần thử cả dữ liệu hợp lệ lẫn không hợp lệ.

Ví dụ Avro trong sách gắn một logical type tùy biến với pattern cho số điện thoại. Hai việc này cần được tách: `logicalType` bổ sung ý nghĩa cho kiểu nền, còn kiểm tra pattern cần thành phần thực sự hiểu và thực thi rule đó. Theo Avro specification, reader có thể bỏ qua logical type mà nó không nhận ra và đọc theo kiểu nền. Vì vậy, contract phải nói rõ validator nào thực thi rule; test phải chạy qua đúng serializer/registry/consumer path dự kiến, không chỉ kiểm tra JSON mẫu bằng mắt.

## 16. Lineage phải theo phiên bản job và dữ liệu đang chạy

Khi SQL hoặc connector được add, update, restart hay drop, self-service cần gửi thay đổi tới lineage service. Để ghép các cạnh, workflow cần job/run, dataset input/output, schema và thời điểm hiệu lực. Parse SQL một lần lúc publish không đủ nếu job đổi mà graph không đổi.

Chương 6 minh họa OpenLineage bằng event bắt đầu/kết thúc job. Đây là ví dụ ghi nhận job, run, input và output; không phải mọi streaming job đều có điểm complete tự nhiên. Xem thêm [governance và lineage liên domain](/vi/notes/messaging/federated-governance-metadata-and-policies/) để phân biệt graph, metadata và policy.

Hai ví dụ trên trang gửi `START` và `COMPLETE` với cùng `runId` để nối hai event của một lần chạy. `job.namespace` và `job.name` nhận diện tác vụ; event `START` khai báo input, còn `COMPLETE` khai báo output. Output có thể mang schema facet gồm định dạng, đường dẫn schema và danh sách field/type để lineage service nối kết quả mới với job kế tiếp. Chúng ta cần giữ đủ định danh này để graph phản ánh dữ liệu thực sự đã được xử lý, không chỉ tên câu lệnh.

Một service hoặc stream processor chạy dài thường phát các trạng thái đang chạy theo chu kỳ, không có sự kiện hoàn tất tự nhiên như batch job. Vì vậy lineage cần phân biệt loại job và vòng đời event; không nên giữ một run mãi ở trạng thái mở chỉ vì hệ thống liên tục xử lý dữ liệu.

Nếu phát lineage thất bại sau khi deploy SQL, workflow phải đánh dấu metadata chưa đồng bộ rồi retry hoặc báo owner. Đừng xóa job chỉ để graph trông nhất quán; dữ liệu thật còn tồn tại và metadata cần được sửa theo lịch sử.

## 17. SaaS và IaC chuyển bớt vận hành, không chuyển hết trách nhiệm

SaaS có thể cung cấp cluster, processor, KMS, registry hay catalog được nhà cung cấp vận hành. Terraform, Ansible, Chef, Puppet và cloud CLI giúp provision lặp lại. Platform vẫn cần ghép chúng thành workflow domain hiểu: identity, resource request, access, schema, lineage, monitoring, support và policy phải khớp.

Provider vận hành máy chủ không có nghĩa tổ chức đã quyết định ai đọc product, policy nào áp dụng, dữ liệu giữ bao lâu hay ai xử lý SLO breach. Cần biết service quản lý đến đâu, ai cấu hình network/identity, ai đọc alert và ai liên hệ khi outage. Serverless là abstraction cho user; nó không loại bỏ capacity, quota, failure, cost hay support.

Khi dùng IaC, review plan giúp nhìn thấy thay đổi trước apply. Policy có thể tự động hóa thay đổi rủi ro thấp và yêu cầu người duyệt với blast radius lớn. Sau apply vẫn cần monitoring và reconciliation để phát hiện drift, cấu hình sai hoặc tài nguyên còn sót.

Sách nhấn mạnh các governance service nên được central team provision và duy trì để domain không phải tự viết code hay cấu hình từng công cụ. SaaS có thể giảm phần vận hành đó, nhưng platform vẫn phải ghép registry, lineage, KMS và các dịch vụ khác thành API/workflow self-service dùng được. IaC và CLI của cloud provider có thể đi vào quy trình build/provision để tạo tài nguyên lặp lại, nhất quán; chúng là phương tiện triển khai chứ không thay thế policy, ownership hay quy trình hỗ trợ.

Hủy tài nguyên cũng là một thay đổi có tác động: trước khi chạy thao tác destroy hoặc xóa cluster, workflow cần xác nhận owner, consumer còn hoạt động, chính sách retention/xóa dữ liệu và cách khôi phục. “Có thể tự phục vụ tạo” không đồng nghĩa “được phép tự xóa mọi thứ”.

## 18. Vì sao data warehouse trung tâm có thể mất business context?

Figure 8-1 đặt đội vận hành và data plane dưới một nhánh quản lý trung tâm; sơ đồ có các vai trò như operational manager, application engineer và DBA ở phía vận hành, cùng analytical-plane manager, data engineer, data scientist, actuarial scientist, business analyst và DBA ở phía phân tích. Data engineer thường lấy dữ liệu từ operational system, thiết kế table cho nhiều nhóm rồi chuyển hoạt động truy vấn sang warehouse. Nếu người làm pipeline không hiểu nguồn transaction và consumer không tham gia sớm, cardinality, phân bố hoặc nghĩa field có thể đổi mà không ai nhận ra.

Sách giải thích rằng data science và machine learning làm nhu cầu chuyên môn tăng, trong khi nhãn “data engineer” đã bị dùng cho quá nhiều công việc. Công nghệ có thể tự động hóa một phần nhưng không lấp được mọi khoảng trống kỹ năng. Đội cần phát triển năng lực có sẵn và đặt người hiểu dữ liệu gần domain; tuyển thêm người có thể không kịp hoặc không khả thi.

Team không tìm thấy cấu trúc hay quyền phù hợp với công việc hàng ngày. Họ tạo feed, ETL hoặc shadow copy riêng. Hệ quả là nhiều source of truth, bảo mật khó kiểm soát và quality phân nhánh. Đây là chuỗi nguyên nhân chương mô tả, không phải khẳng định mọi warehouse đều thất bại.

Trong lúc dự án warehouse còn chạy, nghiệp vụ vẫn phải lập báo cáo từ hệ thống giao dịch. Data scientist cũng có thể đã có pipeline và data engineer riêng để lấy dữ liệu theo nhu cầu của họ. Khi dự án hoàn tất, cardinality, cách phân phối hoặc quyền truy cập có thể khác: người vốn truy vấn bảng nguồn giờ bị chặn khỏi warehouse vì lý do security, còn định dạng mới không khớp quy trình quen thuộc. Các nhóm dựng feed thay thế để tiếp tục việc đang làm; bản sao dữ liệu giao dịch do từng team tự vận hành làm tăng rủi ro về chất lượng và bảo mật. Bài học không phải “warehouse luôn sai”, mà là cần giữ business context, consumer và quyền truy cập trong thiết kế chuyển đổi.

Tác giả trích nghiên cứu nói khoảng 80% warehouse không đạt mục tiêu, nhưng đoạn sách không cho đủ mẫu hoặc phương pháp để dùng số đó làm tỷ lệ chung hiện nay. Bài giữ cơ chế tổ chức của chương, không trình bày phần trăm đó như dữ kiện đã xác minh.

## 19. Domain ownership đưa business context gần product

Trong Figure 8-2, domain team chịu trách nhiệm tạo, ingest, chuẩn hóa, biến đổi và publish product thuộc domain. Team kết hợp business expert với engineer để giữ ngữ cảnh gốc, nói chuyện trực tiếp với consumer và sửa sản phẩm theo nhu cầu thật.

Sơ đồ đưa chuyên môn dữ liệu, nghiệp vụ và hạ tầng thành các nhóm năng lực có liên hệ thay vì gom mọi quyết định vào đội warehouse. Domain manager, product owner và engineer ở gần nguồn cùng consumer; control-plane manager, data engineer, mesh reliability engineer và application engineer xây khả năng dùng chung; analytical team vẫn có người làm data science, feature và business analysis. Cấu trúc giúp phân biệt nơi hiểu nghĩa product với nơi vận hành mesh, nhưng không buộc công ty phải có đúng từng ô hay một người cho mỗi vai trò.

Ownership không có nghĩa domain tự vận hành mọi cluster. Platform cung cấp đường đi chuẩn, data-plane team nối source, mesh reliability theo dõi ổn định, self-service chạy thao tác lặp lại. Domain quyết định product nghĩa gì và chịu trách nhiệm lời hứa; platform áp dụng giới hạn kỹ thuật đồng đều.

Product là đơn vị phối hợp producer/consumer. Một domain có thể có nhiều product; product có thể dựa trên source system hoặc kết hợp product khác. Ingest, modelling và ETL được ẩn sau interface, nhưng lineage, owner, schema, service level và support phải hiện ra cho người cần.

Một product có thể phản ánh dữ liệu vận hành gần nguồn, ghép dữ liệu từ các product khác để tạo output mới, hoặc được thiết kế theo một nhu cầu nghiệp vụ như báo cáo hành vi. Contract phải nói rõ nó phục vụ ai và giá trị gì; abstraction che cách triển khai nhưng không che semantics hay quyền quyết định của domain.

## 20. Bốn năng lực giúp đội decentralize làm việc

Chương 8 nói về bốn thay đổi có liên hệ:

- **Empowerment:** product owner được quyền ưu tiên roadmap và trao đổi trực tiếp với consumer; nếu mọi quyết định vẫn chờ central project manager, ownership mới chỉ nằm trên sơ đồ.
- **Working process:** prototype sớm, thử với consumer và lấy phản hồi; các nhóm dùng vocabulary chung cùng quy trình đủ thống nhất để phối hợp qua nhiều team và địa lý. Measurable goals giúp theo dõi mức hài lòng và cải thiện cách làm; thử nhanh vẫn cần kiểm soát production.
- **Collaboration:** owner tập hợp người hiểu sales, operations, IT, analytics và delivery. Lãnh đạo cần làm gương cho thay đổi văn hóa, gỡ hành vi cản trở hợp tác và giúp nhóm phối hợp qua ranh giới cũ.
- **Data-driven automation:** công cụ rút ngắn đường từ operational data tới product, analytics hay model. Ví dụ của sách gồm tự động tổng hợp dữ liệu từ nhiều hệ thống bằng RPA và triển khai/cập nhật model theo thời gian thực. Automation nên phục vụ một vấn đề có owner, không tự thêm ML vào mọi bước.

Các yếu tố này tăng khả năng phản hồi nhưng không tự động hóa trao đổi nghiệp vụ. Người trong team cần hiểu vai trò và có thể linh hoạt đem chuyên môn vào nhiều dự án; hiệu quả được đo qua giá trị product và khả năng phục vụ consumer, không chỉ số ticket hoàn tất. Owner cần biết consumer muốn gì; engineer hiểu contract; platform quan sát mesh. Mua thêm tool mà không chuyển quyền quyết định hoặc feedback loop thì cấu trúc cũ vẫn còn.

## 21. Domain manager, product owner và data engineer cùng sở hữu kết quả

**Domain manager** nối mục tiêu domain với kết quả kinh doanh. **Data product owner** lập vision/roadmap, giữ consumer ở trung tâm và chịu trách nhiệm utility, availability, quality, traceability và service level. Owner không chỉ nhận ticket; họ cần quyền giải quyết trade-off scope, priority, support và thời điểm đổi contract.

**Streaming data engineer** hiểu source và transformation trong domain, tạo product có schema, version, interface và lineage rõ. Họ phối hợp với consumer về key, grain, freshness và semantics. Chương sách nêu KStream API với Kotlin và ksqlDB làm ví dụ công nghệ ở thời điểm viết; đây là lựa chọn triển khai, không phải yêu cầu để một người được gọi là data engineer. Nhiệm vụ cốt lõi là tạo product consumer dùng đáng tin.

Owner không có quyền hoặc thời gian hỗ trợ thì consumer lại đi tìm engineer khác. Engineer quyết định thiếu business context thì field có thể đúng kiểu nhưng sai nghĩa. Team cần cả hai năng lực quanh cùng product.

## 22. Control plane và data plane làm những việc khác nhau

Chương 8 chia role nền tảng theo phần việc, nhưng tên nhóm thay đổi giữa tổ chức. **Control-plane manager** ưu tiên capability platform; **application engineer** xây CLI/API/workflow và tool cho domain hoặc control plane. **Data-plane data engineer** kết nối operational source, connector, interface đầu vào và đưa dữ liệu tới product.

**Mesh reliability engineer** theo dõi performance, utilization, capacity và deployment stability. Khi consumer tăng, role này xác định resource cần scale, tiered storage cần đổi hay pipeline ảnh hưởng reliability. Usage metrics giúp owner hiểu cost/điểm nghẽn nếu đi kèm thời gian, đơn vị và workload.

Data-plane data engineer còn tạo kết nối đáng tin cậy từ transaction source bằng connector và chuẩn hóa input/output interface để domain nhận stream hoặc API dùng được. Application engineer xây giao diện, CLI, pipeline tools và công cụ test transformation cho domain; họ cũng duy trì technology nền cho analytical application như notebook hoặc thư viện model. Các role này không nên biến thành central team làm thay mọi việc. Mục tiêu là tài sản self-service tin cậy, ranh giới cho thay đổi lớn và support boundary rõ.

## 23. Analytics, feature và MLOps cần giữ pipeline nhất quán

Data scientist chọn câu hỏi và phương pháp; data science engineer hoặc ML engineer triển khai transformation và tích hợp cho model. **Feature process engineer** biến yêu cầu preprocessing thành transformation chạy được. **MLOps engineer** đưa model và artifact vào quy trình deploy, inference, monitoring và update. **BI engineer** nối hiểu biết source với analytic product và cách business dùng kết quả.

Khâu chuẩn bị input không phải chiếc hộp đen: người làm data science cần biết đủ toàn bộ đường đi để gom đúng dữ liệu, đưa dữ liệu về dạng dùng được, chọn và áp dụng preprocessing, chọn phương pháp dự đoán rồi hiểu môi trường model sẽ chạy. Họ không nhất thiết là chuyên gia giỏi nhất ở từng công đoạn. Feature process engineer nhận yêu cầu về biến và phép biến đổi từ data scientist rồi biến chúng thành xử lý kỹ thuật lặp lại được; ở đội nhỏ, data science engineer hoặc ML engineer có thể kiêm phần việc này.

Preprocessing ảnh hưởng output: encoding category, scale biến số, xử lý giá trị mới và ý nghĩa label đều cần ghi lại. One-hot encoding tạo một cột nhị phân cho từng category; với cardinality cao, số chiều và chi phí train/inference có thể phình lớn. Sách liệt kê target encoding, learned embeddings và PCA như các hướng xử lý khác, nhưng chúng không thay thế trực tiếp cho nhau: PCA cần đầu vào dạng số đã biểu diễn trước, còn target encoding cần tránh rò rỉ target. Mỗi cách có trade-off về khả năng giải thích và yêu cầu vận hành; PCA/embedding không tự làm feature dễ hiểu cho business.

Với số liên tục, standardization và normalization là những phép biến đổi khác nhau, dù tên gọi đôi khi được dùng lẫn trong thư viện. Chọn phép biến đổi theo thuật toán, thống kê fit trên tập train và áp dụng đúng phép đó khi inference; tọa độ địa lý cũng cần cách đo khoảng cách phù hợp. Target có thể cần biến đổi để đáp ứng mục tiêu hoặc metric cụ thể, nhưng không có luật chung rằng target của mọi mô hình phải có phân phối Gaussian.

Nếu training dùng một transformation còn production inference dùng biến thể khác, model nhìn thấy input khác điều đã học. Đóng gói transformation, version hóa, xử lý category chưa từng thấy và ghi lineage giúp tìm mismatch thay vì đoán từ prediction xấu. Chi tiết machine-learning algorithms nằm ngoài phạm vi note này.

Hãy phân biệt **pipeline biến đổi dữ liệu** với **pipeline triển khai model**: pipeline thứ nhất tạo input cho training hoặc inference; pipeline thứ hai phát hành và vận hành model. Artifact cần giữ phiên bản transformation và các tham số đã fit trong training để đường inference áp dụng đúng thứ tự và cùng ý nghĩa. Với category mới, phải có cách xử lý đã thống nhất với data scientist thay vì để mỗi môi trường tự chọn. Ghi transformation đã dùng vào lineage và cho consumer xem được các bước tạo kết quả giúp truy lại vì sao một prediction thay đổi.

BI engineer kết hợp hiểu biết về source vận hành với cách đội analytics tạo và sử dụng data product. Chương sách lưu ý đây có thể là role riêng khi cần người nối hai phía; nếu control plane xây công cụ tự động hóa được phần tích hợp, tổ chức có thể giảm nhu cầu về specialist này. Đây là cách bố trí capability, không phải yêu cầu phải có một job title.

## 24. Bảng role là bản đồ năng lực, không phải org chart bắt buộc

Bảng 8-1 liệt kê domain manager, product owner, streaming data engineer, control-plane manager, data engineer, mesh reliability engineer, application engineer, analytical domain manager, analytical product owner, business analyst, ML engineer và feature engineer. Phần văn bản còn mô tả data scientist, data science engineer, MLOps và BI engineer.

Trong bảng, nhóm **domain** có domain manager, data product owner và streaming data engineer; nhóm **control plane** có control-plane manager, data engineer, mesh reliability engineer và application engineer; nhóm **analytics** có analytical domain manager, analytical product owner, business analyst và ML engineer. Bảng đặt feature engineer ở vùng feature engineering và nối capability này với streaming data engineer. Chính sách phân vai chỉ là gợi ý của sách, có thể sửa theo nhu cầu doanh nghiệp; chức năng quan trọng hơn tên nhóm.

Không nên suy ra công ty cần một người cho mỗi ô. Công ty nhỏ có thể để một kỹ sư làm ingestion, transform và support cho một product; tổ chức lớn có thể tách chuyên gia vì hệ thống và compliance phức tạp. Hỏi capability nào thiếu, quyết định nào chưa có owner, handoff nào làm chậm consumer sẽ hữu ích hơn đếm title.

Đích đến của cách bố trí này là domain team có thể cùng phát triển, triển khai và duy trì product; người hiểu công nghệ và người hiểu business context làm việc trên cùng kết quả. Lãnh đạo vẫn đặt mục tiêu kinh doanh, còn quyết định và cách giải quyết vấn đề cụ thể được đẩy gần team tự chủ hơn. Tự chủ không có nghĩa bỏ mục tiêu chung, policy hay ranh giới support.

“Data engineer” cũng dễ nhập nhằng nếu không nói domain product, data-plane connection, analytics hay feature pipeline. Khi giao việc, ghi input, product, quyền quyết định và support boundary thay vì dựa vào title.

## 25. Cost và support thuộc về lời hứa self-service

Profile nhỏ hay lớn ảnh hưởng cost; replication tăng storage/network; retention tích lũy phí; connector và processor dùng compute. Chỉ số này cần đến đúng domain và owner để cân nhắc giá trị, capacity và SLA.

Chargeback là lựa chọn tổ chức, không phải yêu cầu kỹ thuật. Có thể bắt đầu bằng showback cho team thấy resource dùng bao nhiêu; nếu gắn phí, cần nói cách chia shared overhead, cách đo và xử lý usage tăng theo consumer. [Ghi chú cost allocation của data mesh](/vi/notes/messaging/data-mesh-domains-and-data-products/) giải thích các mô hình và trade-off; tại đây, self-service dùng usage metrics để đưa ra profile có căn cứ.

Support cũng cần được thiết kế: ai phản hồi freshness giảm, ai xử lý connector lỗi, ai duyệt migration, ai nhận incident cluster quá tải? Nếu catalog thiếu owner/contact hoặc request không có trạng thái, domain lại phải nhắn riêng từng engineer.

## 26. Theo product late-order.v1 từ yêu cầu tới consumer

Fulfillment muốn phát sự kiện đơn hàng giao trễ. Product chỉ cần orderId, customerId, promisedAt, detectedAt và số phút trễ; team không gửi email hay địa chỉ vì consumer chưa cần những field đó. Đây là trace giả định để học workflow, không phải cấu hình Kafka đã chạy.

| Bước | Thao tác và dữ liệu | Trạng thái cần thấy |
| --- | --- | --- |
| Xác định nhu cầu | Fulfillment khai domain, purpose, một product và hai consumer domain; chọn profile platform đã định nghĩa. | Request có owner và workload để ước lượng capacity. |
| Provision nguồn | Platform xác thực workload, kiểm tra quota, provision Connect và processor theo template. | Connector/job có identity, version, secret reference và owner support. |
| Tạo product | Connector đọc trạng thái đơn; stream job phát record khi điều kiện trễ thỏa; schema và key orderId được kiểm tra. | Product có semantics, lineage từ source tới output và freshness monitor. |
| Publish | Workflow tạo AsyncAPI, đăng ký catalog, áp access default, cập nhật lineage và cài monitoring. | Chỉ hiện published khi bước bắt buộc xong hoặc lỗi còn nhìn thấy. |
| Xin dùng | Customer Support gửi purpose, workload identity và field scope. Hai phía kiểm tra capacity; owner duyệt scope tối thiểu. | Quyết định có owner, scope, expiry và audit id. |
| Cấp quyền | Platform cấp read-only access và, nếu kiến trúc chọn, replication sang cluster consumer. | Consumer có tên product rõ; owner theo dõi usage, lỗi và expiry. |

Nếu trạng thái source còn PENDING sau promisedAt, transformation tạo record O-104, C-8, 10:05, 10:12 và delay 7 phút. Customer Support biết đơn nào cần xử lý mà không nhận thêm địa chỉ khách. Mỗi quyết định về key, field, purpose, quyền và replication đều có lý do để xem lại.

## 27. Khi capacity hoặc policy không đạt, dừng ở đúng chỗ

Giả sử capacity model đo thấy replication mới sẽ đẩy producer cluster vượt headroom đã cam kết. Hệ thống không tạo ACL rồi mới báo thiếu năng lực. Request chuyển sang awaiting-capacity, thông báo owner và consumer, chỉ tiếp tục khi giảm tải, chọn profile khác hoặc platform mở rộng theo approval.

Nếu identity mapping không xác định được service nào gửi request, kết quả là pending/denied chứ không tin tên do client tự khai. Nếu consumer chỉ cần callback token, owner có thể từ chối field liên hệ và đề nghị derivative hẹp hơn. Nếu registry từ chối schema, publish chưa hoàn tất dù topic đã tồn tại.

Self-service không có nghĩa mọi request được cấp; nó có nghĩa request đi qua một đường có trạng thái, lý do và người chịu trách nhiệm. Failure giải thích gần nơi phát sinh dễ sửa hơn một lệnh thành công nửa chừng.

## 28. Tự kiểm tra: tạo topic đã đủ để team tự phục vụ chưa?

Một domain có topic nhưng chưa có owner, contract, access decision, lineage hay support. Platform team nói “tạo topic là xong”; consumer không biết record dùng cho purpose nào. Cần bổ sung gì trước khi product sẵn sàng?

**Cách suy luận:** topic là resource; product là hợp đồng dùng được giữa producer và consumer. Cần semantics/grain, owner, schema và compatibility policy, purpose/classification, access enforcement, lineage, retention/recovery, monitoring và support path. Self-service nối các bước hoặc chỉ rõ người chịu trách nhiệm hoàn tất bước nào.

## 29. Nguồn và giới hạn

Phần self-service, CLI, resource provisioning, access request, connector, SQL, governance services, bảo vệ dữ liệu, registry, lineage và SaaS được diễn giải từ *Streaming Data Mesh*, Chương 6, PDF tr.119–140. Phần warehouse, domain team, empowerment/process/collaboration/automation, role map và data-science/ML roles đến từ Chương 8, PDF tr.163–174. Figures 8-1, 8-2 và Table 8-1 đã được xem trên trang; sdm.py và workflow là ví dụ thiết kế, không phải phần mềm hoàn chỉnh.

Chương 6 liệt kê backward, forward và full ở mức khái quát. Bài giới hạn chi tiết theo tài liệu Confluent và ghi rõ đó là hành vi sản phẩm, không phải luật chung của mọi registry. Phần KMS dùng AWS làm ví dụ; khả năng key rotation thay đổi theo loại key. Con số “80% warehouse không đạt mục tiêu” được sách dẫn mà trang không cho đủ phương pháp nghiên cứu, nên không trình bày như tỷ lệ chung đã xác minh.

- [Mô hình bảo mật Kafka 4.4](https://kafka.apache.org/44/security/security-model/): phân biệt authentication tạo principal và authorization đánh giá ACL; phạm vi Kafka 4.4.
- [Functions và UDF trong ksqlDB](https://docs.confluent.io/platform/current/ksqldb/concepts/functions.html) cùng [reference UDF](https://docs.confluent.io/platform/current/ksqldb/reference/user-defined-functions.html): đối chiếu built-in functions với custom Java UDF và ranh giới phụ thuộc engine; kiểm tra 22/11/2026.
- [Tổng quan bảo mật Apache Kafka 4.4](https://kafka.apache.org/44/security/security-overview/): đối chiếu vai trò riêng của xác thực client, mã hóa đường truyền và authorization trong Kafka 4.4.
- [Schema evolution trong Confluent Schema Registry](https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html): đối chiếu backward/forward/full, transitive, format và rollout; ví dụ sản phẩm.
- [Terraform workflow](https://developer.hashicorp.com/terraform/cli/run): đối chiếu plan/apply/destroy; không suy ra mọi workflow có cùng approval.
- [AWS KMS automatic key rotation](https://docs.aws.amazon.com/kms/latest/developerguide/rotating-keys-enable.html): giới hạn rotation theo key và key material; hành vi của AWS.
- [OAuth 2.0 Authorization Framework (RFC 6749)](https://www.rfc-editor.org/rfc/rfc6749.html) và [OAuth 2.0 Mutual-TLS Client Authentication (RFC 8705)](https://www.rfc-editor.org/rfc/rfc8705.html): đối chiếu token/client certificate; chúng không quy định ACL của từng product.
- [OpenLineage run cycle](https://openlineage.io/docs/1.53.0/spec/run-cycle/): đối chiếu batch với job streaming chạy dài.
- [Đặc tả Apache Avro 1.12](https://avro.apache.org/docs/1.12.0/specification/): kiểm tra logical type được biểu diễn bằng kiểu nền và reader bỏ qua logical type không nhận diện; không suy ra rằng khai báo type tự chạy validation tùy biến.
- [Governance và lineage liên domain](/vi/notes/messaging/federated-governance-metadata-and-policies/) và [data mesh, product và quyền sở hữu domain](/vi/notes/messaging/data-mesh-domains-and-data-products/): nội dung nền về policy/lineage và cost allocation.

Tài liệu được kiểm tra ngày 03/11/2026 và các nguồn về UDF, bảo mật Kafka, schema evolution, OpenLineage cùng Avro được đối chiếu lại ngày 22/11/2026. Version API, schema, cloud service và policy doanh nghiệp có thể khác; kiểm tra tài liệu đúng version trước khi áp dụng. Bài giải thích ranh giới và cơ chế, không khẳng định một CLI hay kiến trúc cụ thể đã được triển khai.

---
title: "Kafka liên cụm: nhân bản dữ liệu và chuyển vùng dự phòng"
category: "Messaging"
tags: ["kafka", "replication", "mirrormaker", "disaster-recovery", "failover", "offsets"]
description: "Hiểu cách Kafka nhân bản dữ liệu giữa các cụm, đọc độ trễ và ánh xạ offset để thiết kế failover, failback với RPO và RTO rõ ràng."
updated: 2026-11-26
translationKey: "messaging/kafka-cross-cluster-mirroring-and-failover"
draft: false
---

Một công ty có hai trung tâm dữ liệu: cụm Kafka ở miền Bắc nhận đơn hàng từ ứng dụng tại đó; cụm ở miền Nam tiếp tục phục vụ khi đường truyền liên vùng bị đứt. Câu hỏi không chỉ là “đã copy được dữ liệu chưa?”. Ta còn cần biết cụm dự phòng đang thiếu bao nhiêu dữ liệu, consumer sẽ tiếp tục từ vị trí nào, ứng dụng nào được phép ghi sau khi chuyển vùng và khi nào có thể quay lại.

Nhân bản liên cụm (cross-cluster replication) là một phần của kế hoạch phục hồi, không phải nút bấm biến hai cluster thành một. Bài này đi từ cách chọn topology, theo dõi MirrorMaker 2, hiểu checkpoint và offset, rồi xây quy trình failover/failback có thể kiểm chứng. Các từ “không mất dữ liệu” hay “offset giống nhau” chỉ có ý nghĩa khi ta nói rõ điều kiện và phạm vi.

## 1. Hai cluster giải quyết bài toán nào?

Một cluster duy nhất có thể chịu được một số lỗi broker nhờ các replica trong cluster. Nhưng nó không tự bảo vệ trước mọi sự cố cùng vùng: mất điện cả trung tâm dữ liệu, lỗi mạng diện rộng, thao tác vận hành sai hoặc yêu cầu đặt dữ liệu ở nhiều khu vực.

Ta có thể chạy một cluster cục bộ ở mỗi vùng rồi sao chép dữ liệu giữa chúng. Ứng dụng tại mỗi vùng kết nối cluster tại chỗ; đường WAN chỉ mang luồng mirror. Khi WAN đứt, cluster tại chỗ vẫn có thể hoạt động, còn bản sao ở nơi kia bị chậm lại. Cách tổ chức này cho mỗi vùng một ranh giới vận hành độc lập.

Nhiều cluster không phải lúc nào cũng có nghĩa là phải copy dữ liệu. Hai đơn vị có thể cần chính sách bảo mật, tải hoặc SLA khác nhau mà không cần chia sẻ event. Khi cần copy, hãy xác định lý do cụ thể. Một doanh nghiệp có thể mirror dữ liệu từng vùng về cluster trung tâm để làm báo cáo toàn công ty; một hệ thống DR giữ cluster dự phòng nhận bản sao của cluster phục vụ chính; hoặc tổ chức có quy định lưu dữ liệu theo quốc gia có thể chỉ mirror tập dữ liệu được phép sang vùng khác.

Các tình huống khác có thể là chuyển một phần hệ thống từ data center tại chỗ lên cloud, hoặc gom dữ liệu từ các cluster edge ở cửa hàng, phương tiện và thiết bị IoT về một cluster phân tích có độ sẵn sàng cao. Cluster edge có thể có kết nối chập chờn và ít tài nguyên hơn; gom dữ liệu giúp giảm yêu cầu kết nối liên tục, độ bền và khả năng sẵn sàng ở từng edge. Các ví dụ này khác nhau ở hướng dữ liệu, quyền truy cập, retention và hành vi khi link mất; chỉ bật mirroring không tự đáp ứng các yêu cầu đó.

## 2. “Cluster dự phòng” không có nghĩa là đang đồng bộ tức thời

MirrorMaker 2 chuyển record từ một cluster sang cluster khác qua một luồng bất đồng bộ. Record được ghi vào cluster nguồn trước; tác vụ mirror đọc nó, gửi qua mạng, rồi ghi vào cluster đích. Mỗi bước có thể chờ, thử lại hoặc bị gián đoạn.

Vì thế, tại một thời điểm, nguồn có thể đã nhận nhiều record hơn đích. Nếu vùng nguồn hỏng ngay lúc đó, cụm dự phòng chỉ có phần đã tới nơi. Khoảng chênh này là một trạng thái cần đo và chấp nhận theo chính sách, không phải chi tiết triển khai có thể bỏ qua.

## 3. Vì sao thường không kéo một cluster qua WAN?

Một Kafka cluster có replication nội bộ và controller phối hợp các broker. Đưa broker của cùng cluster qua liên kết có độ trễ cao khiến việc ghi, bầu leader và duy trì quorum phụ thuộc vào mạng liên vùng. Khi liên kết bị chia cắt, các vùng không đương nhiên tiếp tục phục vụ độc lập.

Với hai cluster độc lập, mỗi vùng quản lý broker và client cục bộ; luồng mirror bù dữ liệu khi WAN trở lại. Cách này đổi đồng bộ tức thời lấy tính tự chủ vùng và độ trễ thấp cho ứng dụng địa phương. Hướng dẫn Kafka 4.4 khuyến nghị cluster cục bộ theo từng data center cho mô hình đa trung tâm dữ liệu; một cluster duy nhất trải qua WAN độ trễ cao thường không phù hợp.

Sách dành riêng phần “stretch cluster” cho trường hợp vẫn dùng một cluster logic có broker ở nhiều data center. Nó khác hẳn hai cluster độc lập được nối bằng MM2. Vì replica của cùng partition được đặt ở các rack/data center khác nhau, producer có thể phải chờ xác nhận qua WAN. Độ trễ và độ tin cậy của đường liên vùng vì thế trở thành một phần của thời gian ghi và khả năng giữ quorum.

Rack awareness có thể phân bố replica của một partition sang các rack khác nhau; nếu gắn mỗi data center với một rack phù hợp, ta có thể đặt replica qua ranh giới vùng. Sách kết hợp cách bố trí này với <code>acks=all</code> và <code>min.insync.replicas</code> để đòi hỏi mức xác nhận chặt hơn. Ba cấu hình phải được đọc cùng nhau: <code>acks=all</code> chờ các replica đang thuộc ISR; <code>min.insync.replicas</code> đặt ngưỡng tối thiểu để write được chấp nhận; rack placement quyết định các replica đó ở đâu. Chỉ nhìn thấy <code>acks=all</code> chưa đủ chứng minh mỗi write đã được lưu ở một data center cụ thể. Hãy kiểm tra số replica, vị trí rack, thành viên ISR, và hành vi khi một link hoặc vùng mất kết nối.

Cái giá là write có thể chậm theo đường WAN; khi replica liên vùng không theo kịp, cấu hình durability nghiêm ngặt có thể từ chối ghi thay vì âm thầm hạ mức bảo vệ. Kafka 4.4 cũng mô tả rack-aware placement theo các rack đã cấu hình, nhưng việc gán rack không tự tạo quorum đúng hay tự trải replica hiện hữu sang rack khác: cần xác minh assignment thực tế và số rack/replica.

Sách còn mô tả đọc từ replica gần nhất như một tùy chọn được giới thiệu từ Kafka 2.4. Đây là tối ưu vị trí đọc, không phải chuyển dữ liệu thành một cluster local độc lập; nó không xóa chi phí WAN cho replication và không thay đổi quy tắc nào được xem là an toàn để đọc. Hãy hiểu chính xác visibility và freshness mà consumer được phép thấy trước khi bật.

Một phần sơ đồ stretch cluster trong sách dựa trên ZooKeeper và ý tưởng chia phiếu giữa ba data center—thường được gọi là bố trí “hai rưỡi” data center. Đây là mô hình lịch sử của hệ thống metadata thời ZooKeeper. Kafka 4.0 trở đi đã bỏ ZooKeeper mode; Kafka hiện dùng controller quorum của KRaft. Vì vậy không áp dụng nguyên xi phép chia phiếu “2.5 data center” cho cụm Kafka mới. Với KRaft, phải thiết kế quorum controller và vị trí của chúng theo failure domain riêng, đồng thời thiết kế replica dữ liệu cho broker; hai loại quorum này là hai bài toán liên quan nhưng không đồng nhất.

Ví dụ cụ thể trong sách đặt Kafka và ZooKeeper ở hai data center chính, rồi đặt thêm một ZooKeeper node ở data center nhỏ thứ ba để tạo “nửa” thứ hai của quorum. Một cụm ZooKeeper cần đa số node còn hoạt động. Nếu dồn đa số vào một trong hai site, mất site đó sẽ làm quorum mất khả năng phục vụ; site thứ ba giúp phân bố phiếu để một site đơn lẻ không nắm đa số. Đây là cách giải bài toán quorum ZooKeeper của kiến trúc cũ, không phải mẫu triển khai KRaft.

Stretch cluster chỉ nhắm tới một số lỗi data center. Nó không tự cứu ứng dụng lỗi, lỗi logic nghiệp vụ hay mọi kiểu lỗi Kafka; đổi lại cần cơ sở hạ tầng ở nhiều site và một đường liên vùng có độ trễ thấp. Sách lưu ý mô hình này tiêu tốn tài nguyên của cả hai site kể cả khi không có sự cố, nhưng có thể phù hợp khi yêu cầu nghiệp vụ hoặc pháp lý đòi dữ liệu được xác nhận đồng bộ ở nhiều địa điểm.

Đường WAN làm tăng latency theo khoảng cách và số network hop; băng thông thường thấp hơn mạng trong một data center, thay đổi theo thời gian và tốn kém hơn. Độ trễ cao cũng khiến khó sử dụng hết băng thông. Nếu buộc phải trao đổi dữ liệu qua WAN, tránh để nhiều ứng dụng ở một vùng liên tục đọc cùng cluster ở vùng xa khi có thể mirror một lần tới cluster cục bộ. Tài liệu Kafka 4.4 khuyến nghị đặt MirrorMaker gần cluster đích: consumer đọc từ xa, producer ghi cục bộ. Batching và buffer giúp tận dụng link nhưng không xóa độ trễ, mất kết nối hay chi phí.

Ba nguyên tắc từ sách giúp kiểm tra sơ đồ: có ít nhất một cluster cho mỗi data center; xác định luồng mirror cho từng event giữa các vùng cần chia sẻ dữ liệu; và nếu có thể, đọc qua luồng consumer–broker thay vì để producer gửi thẳng qua WAN. “Một lần” ở đây là cách tổ chức luồng để tránh nhân bản ngoài ý muốn, không phải bảo đảm exactly-once cho toàn bộ ứng dụng; retry vẫn có thể phát lại record.

## 4. Replica trong cluster khác với mirror giữa cluster

Replica Kafka thuộc cùng một cluster. Chúng duy trì các bản sao partition, tham gia ISR, có thể được bầu làm leader và dùng cùng metadata cluster. Mirror là record được đọc ở cluster này rồi ghi vào cluster khác; cluster đích có log, offset, quyền và vòng đời riêng.

Sự khác biệt này quyết định điều gì được bảo đảm. Replication nội bộ bảo vệ dữ liệu theo cấu hình và quy tắc bầu leader của cluster nguồn. Mirror liên cụm giúp tạo bản sao ở nơi khác, nhưng có độ trễ riêng, có thể lọc topic và không tự mang theo toàn bộ trạng thái ứng dụng.

## 5. Chọn topology theo luồng dữ liệu

Topology cần trả lời trước ba câu hỏi: producer ghi vào đâu, consumer đọc dữ liệu nào, và cluster nào có thẩm quyền cho từng loại dữ liệu. Sau đó mới chọn cơ chế replication. Nếu bật luồng hai chiều rồi trông chờ hệ thống tự giải quyết xung đột, ta có thể tạo vòng lặp hoặc để hai vùng cùng ghi những lịch sử không thể ghép lại.

Hãy đọc cấu hình theo hướng mũi tên: <code>A-&gt;B</code> nghĩa là lấy dữ liệu từ A và ghi bản mirror vào B. Một hướng thường phục vụ active-standby; hai hướng A↔B tạo active-active; nhiều nguồn gửi về một cluster tạo aggregation; một nguồn gửi tới nhiều đích là fan-out; chuỗi A→B→C là forwarding. Mỗi flow có bộ topic và trạng thái riêng, nên phải xác định rõ nguồn, đích, filter và cluster có quyền ghi.

Stretch cluster là một lựa chọn khác: vẫn chỉ có một cluster, nhưng broker và replica trải qua nhiều data center, khiến đường WAN nằm trên đường replication hoặc ghi. Đừng đánh đồng nó với các cluster độc lập được mirror bất đồng bộ.

Hãy so sánh topology bằng câu hỏi “điều gì xảy ra khi WAN mất?”. Cluster độc lập có thể tiếp tục phục vụ cục bộ trong khi mirror bị trễ; stretch cluster có thể không đáp ứng được thao tác cần quorum; active-active có thể tiếp tục nhận ghi ở nhiều nơi nhưng phát sinh xung đột. Không topology nào tự quyết định consistency, RPO, ownership, quyền ứng dụng hay thời điểm cutover. Những điều đó cần thành quy tắc và bài diễn tập riêng.

## 6. Hub-and-spoke gom dữ liệu về một nơi

Mỗi vùng ghi vào cluster cục bộ rồi mirror dữ liệu về một cluster trung tâm. Ứng dụng tại vùng tiếp tục hoạt động với dữ liệu của mình, còn hệ thống báo cáo hoặc phân tích ở trung tâm đọc một tập dữ liệu tổng hợp.

Mẫu này thuận tiện khi trung tâm là nơi đọc dữ liệu hợp nhất, nhưng nó không tự làm cho record của vùng A xuất hiện tức thời ở consumer tại vùng B. Nếu vùng B cần phản hồi theo dữ liệu toàn cục, phải có đường phân phối tới B và định nghĩa độ trễ chấp nhận được.

Trong sơ đồ hub-and-spoke của sách, cluster ở mỗi vùng nhận ghi từ ứng dụng địa phương; một tiến trình mirror ở trung tâm đọc từng cluster vùng và ghi về cluster trung tâm. Báo cáo toàn cục đọc tại trung tâm, còn ứng dụng địa phương tiếp tục dùng dữ liệu địa phương. Nếu cùng tên topic tồn tại ở nhiều vùng, ta có thể gom các record vào một topic trung tâm hoặc giữ topic riêng theo từng nguồn; lựa chọn này ảnh hưởng cách downstream phân biệt nguồn và tổng hợp dữ liệu.

Ví dụ cung–cầu trong sách làm rõ một luồng như vậy: mỗi vùng thu thập cung và cầu tại địa phương rồi điều chỉnh giá ở vùng đó; dữ liệu được mirror về trung tâm để phân tích doanh thu trên toàn công ty. Một biến thể nhỏ hơn chỉ có hai cluster: cluster production quan trọng gửi bản sao một chiều sang cluster ít quan trọng hơn để chạy báo cáo. Có cluster thứ hai chưa tự tạo thành quy trình DR; nếu muốn chuyển tải sang đó khi sự cố, vẫn cần quy tắc sở hữu, điểm chuyển vùng và mức dữ liệu chấp nhận mất.

Đổi lại, hub-and-spoke chỉ đơn giản khi dữ liệu có thể tách theo vùng. Ví dụ ngân hàng có thể lưu hồ sơ và lịch sử tài khoản tại cluster địa phương rồi mirror bản sao về trung tâm cho analytics. Nhưng nếu khách hàng đến chi nhánh ở thành phố khác và ứng dụng cần đọc hồ sơ chưa có ở vùng đó, hệ thống phải truy vấn cluster từ xa với độ trễ WAN hoặc không thể phục vụ yêu cầu. Topology này không tự phân phối dữ liệu từ hub ngược về mọi spoke; hãy xác định rõ phần dữ liệu nào cần có tại từng vùng.

## 7. Active-standby đơn giản hơn, nhưng vẫn bất đồng bộ

Trong active-standby, cluster chính nhận ghi bình thường; cluster dự phòng nhận mirror một chiều và chỉ nhận vai trò phục vụ khi có sự cố. Hình 10-4 mô tả cách tổ chức này: mọi ứng dụng thường dùng cluster production, còn cluster standby chờ được kích hoạt. Vì chỉ có một nơi được quyền ghi, ta tránh phần lớn xung đột do nhiều vùng cùng sửa một dữ liệu.

Đổi lại, một cluster gần như chỉ chờ sự cố sẽ lãng phí tài nguyên. Có thể chọn cluster DR nhỏ hơn, nhưng khi production ngừng hoạt động, không chắc cluster nhỏ đó chịu nổi toàn bộ tải. Một cách khác là chạy workload chỉ đọc hoặc ít quan trọng ở standby; khi làm vậy, kiến trúc đã gần với hub-and-spoke một spoke và cần quy tắc ưu tiên tài nguyên khi DR xảy ra.

Standby cũng không có dữ liệu mới nhất ngay lập tức. Nếu mirror trễ, chuyển vùng có thể làm mất phần đuôi dữ liệu đã được nguồn xác nhận. Nếu consumer đã xử lý nhưng checkpoint chưa tới đích, việc đọc lại có thể lặp side effect. Vì vậy active-standby làm topology dễ hiểu hơn, chứ không tự làm failover an toàn hay tức thời.
## 8. Active-active cần giải quyết xung đột ở tầng ứng dụng

Active-active cho phép nhiều vùng vừa phục vụ vừa phát sinh dữ liệu. Nó hữu ích khi người dùng cần ghi tại địa phương hoặc ứng dụng phải tiếp tục hoạt động ở vùng còn lại khi một data center gặp sự cố.

Để người dùng thấy dữ liệu mình vừa ghi, sách gợi ý thường gắn họ với một data center và đọc từ cùng cluster đó. Nếu một lần ghi ở San Francisco được đọc ngay từ Houston, bản mirror bất đồng bộ có thể chưa tới nơi; người dùng sẽ thấy trạng thái cũ hoặc tưởng rằng thao tác vừa rồi thất bại. Gắn người dùng vào vùng quen thuộc giảm tình huống này, nhưng không giải quyết được khi họ chuyển vùng hoặc vùng gốc hỏng.

Nếu cùng một thực thể được sửa ở hai nơi trước khi các bản mirror tới đủ, Kafka không chọn thay ta phiên bản nào đúng. Ứng dụng cần quy tắc xung đột như quyền sở hữu theo vùng, version nghiệp vụ tăng đơn điệu, hoặc phép hợp nhất phù hợp với dữ liệu. Timestamp chỉ hữu ích khi quy tắc đồng hồ và trường hợp hòa đã được định nghĩa. Record đã tới cả hai cluster không có nghĩa là hai thay đổi đã được hợp nhất đúng.

Càng nhiều data center thì số luồng mirror hai chiều và quyết định ownership càng tăng. Hãy cân nhắc active-active khi khả năng phục vụ cục bộ đáng giá hơn chi phí điều phối, và chấp nhận rằng xung đột sẽ xảy ra chứ không chỉ là tình huống hiếm.
Trong một topology nhiều chiều, hãy viết toàn bộ các flow vào một cấu hình được quản lý như một đơn vị nếu chế độ triển khai hỗ trợ. Sách khuyên dùng cùng cấu hình cho các tiến trình MM2 để tránh các tiến trình chia sẻ internal config topic nhưng nhìn thấy topology khác nhau. Điều này bổ trợ cho loop prevention; nó không thay thế quy tắc conflict của ứng dụng.

## 9. Luồng hai chiều cần quy tắc ngăn vòng lặp

Nếu A mirror topic sang B rồi B mirror mọi topic trở lại A, record vừa tới B có thể bị gửi ngược về A và tiếp tục chạy vòng quanh. Replication policy mặc định của MM2 thêm alias nguồn vào tên topic từ xa; chẳng hạn <code>users</code> có thể thành <code>SF.users</code>. Prefix giúp nhận ra nguồn gốc và chặn vòng lặp đơn giản.

Sách nêu thêm hai cách biểu diễn nguồn gốc: dùng namespace riêng như <code>SF.users</code> và <code>NYC.users</code>, hoặc gắn thông tin vùng gốc vào header/record. Namespace cho phép consumer đọc một vùng hoặc nhiều vùng bằng wildcard. Header linh hoạt hơn, nhưng mọi connector và công cụ trên đường đi phải giữ đúng định dạng; đừng giả định công cụ mirror hiểu header tùy biến.

Kafka 4.4 cho biết khi hai hướng A→B và B→A được khai báo trong cùng cấu hình MM2, không cần thêm <code>topics.exclude</code> chỉ để chặn vòng lặp cơ bản. Kết luận này gắn với topology và replication policy cụ thể. Nếu tách flow sang các deployment khác nhau hoặc thay policy, hãy vẽ lại đường đi của record và kiểm tra namespace. Không bỏ prefix chỉ để tên topic trông gọn hơn khi chưa chứng minh được cơ chế thay thế.

## 10. MirrorMaker 2 là connector chạy trên Kafka Connect

Sách đặt cạnh nhau MirrorMaker đời đầu và MirrorMaker 2. MirrorMaker đầu tiên là chương trình sao chép dựa trên consumer đọc cluster nguồn rồi producer ghi sang cluster đích. Nó giúp thấy cơ chế copy record, nhưng các khả năng điều phối và dịch offset được bàn ở MirrorMaker 2; lệnh và cấu hình đời đầu phải được hiểu theo phiên bản của sách. Kafka 4.4 đã loại bỏ công cụ MirrorMaker đời đầu.

MirrorMaker 2 (MM2), được giới thiệu trong Kafka 2.4.0, dựa trên Kafka Connect. Một replication flow nối một cluster nguồn với một cluster đích. Source connector đọc record từ nguồn; checkpoint connector phát vị trí consumer group đã dịch; heartbeat connector phát tín hiệu về đường replication. Record, checkpoint và heartbeat là các luồng khác nhau, có trạng thái và độ trễ khác nhau.

Trong mô hình của sách, mỗi MM2 task ghép một consumer với một producer. Kafka Connect chia các task lên các worker; đội vận hành không cần tự quyết định mỗi tiến trình MirrorMaker chạy bao nhiêu luồng trên từng máy. Connect còn cung cấp REST API để quản lý connector và task. Nếu dùng sẵn một Connect cluster thay vì dedicated MirrorMaker cluster, hãy theo đúng chế độ triển khai: tài liệu Kafka 4.4 cảnh báo tên một số cấu hình có thể khác theo deployment mode.

MM2 chia công việc theo partition để record của một partition nguồn được ghi vào partition tương ứng tại đích. Cách này giữ partitioning và thứ tự trong phạm vi partition; nó không tạo thứ tự toàn cục giữa nhiều partition hay nhiều vùng. Khi topic hoặc partition mới được phát hiện, task/target tương ứng cần được cập nhật.

<code>tasks.max</code> là giới hạn trên, không phải số task chắc chắn được tạo. Trong Kafka 4.4, mặc định là 1; tài liệu khuyến nghị ít nhất 2, thường cao hơn khi số partition và tài nguyên cho phép. Connector có thể tạo ít task hơn giới hạn nếu không đạt được mức song song đó. Hãy tăng task dựa trên số partition, worker, network, CPU và throughput đo được; thêm task không tự giải quyết nghẽn ở đĩa hay WAN.

Hình 10-6 vẽ một flow active-standby cụ thể: source connector đọc TopicA, TopicB và TopicC ở cluster NYC; Connect producer ghi chúng sang LON thành <code>NYC.TopicA</code>, <code>NYC.TopicB</code> và <code>NYC.TopicC</code>. Hình nối ba ý với nhau: task MM2 chuyển record, Connect điều phối connector và prefix ở đích giữ lại alias của nguồn.

## 11. Connect phân phối task; mirror không phải một lần copy nguyên khối

Trong MM2, source connector chia công việc đọc và ghi thành các task; Kafka Connect phân các task lên worker. Sách nhấn mạnh MM2 không dùng cơ chế quản lý consumer group thông thường để điều phối luồng mirror. Vì vậy, khi topic hoặc partition mới xuất hiện, luồng mirror không phải chờ một consumer-group rebalance theo cách thông thường; Connect quản lý vòng đời và phân công task riêng.

Mỗi task vẫn bị giới hạn bởi các partition nó xử lý và tài nguyên của worker. Nếu task dừng, Connect có thể giao việc cho worker khác, nhưng dữ liệu chưa mirror chỉ còn ở nguồn cho tới khi retention xóa nó. Restart, retry hay reassignment không làm lag biến mất và không bảo đảm exactly-once cho side effect ở hệ thống ngoài Kafka.

Hãy chẩn đoán ba đường riêng: source connector chuyển record; checkpoint connector dịch vị trí consumer group; heartbeat connector báo tín hiệu giữa các cluster. Heartbeat mới không chứng minh mọi partition đã bắt kịp; checkpoint mới không chứng minh ứng dụng đã xử lý record; record đã tới đích cũng không chứng minh group offset đã được ghi vào <code>__consumer_offsets</code>.

## 12. Tên topic mirror thể hiện cluster nguồn

MM2 dùng alias cluster để tạo tên topic từ xa. Với replication policy mặc định, topic <code>orders</code> ở cluster <code>north</code> có thể xuất hiện ở đích với tên <code>north.orders</code>. Prefix cho biết nguồn gốc, phân biệt topic cục bộ với topic mirror và giúp tránh gửi topic từ xa trở lại nguồn như thể đó là dữ liệu gốc.

Tên topic là một phần của giao diện ứng dụng. Consumer có thể đăng ký namespace của một vùng hoặc nhiều namespace để đọc dữ liệu tổng hợp. Subscription, ACL, dashboard, retention và schema lookup đều phải dùng tên ở cluster đích. Nếu đổi alias hoặc replication policy, hãy coi đó là thay đổi hợp đồng cần kiểm tra với mọi consumer.

Flow dùng alias cluster cùng filter theo tên hoặc regex. Vì thế, hãy kiểm tra filter trên tên topic nguồn và xác nhận tên remote thực tế trước khi chuyển ứng dụng dự phòng.

## 13. Cùng partition key không đồng nghĩa cùng offset

Record thường được gửi tới partition dựa trên key hoặc partitioner. Ngay cả khi hai cluster có cùng số partition và cùng partitioning, offset vẫn chỉ là vị trí trong log của một partition tại một cluster. Nó không phải ID toàn cục của record.

Hình 10-5 trong sách cho thấy vì sao điều này quan trọng khi failover. Log nguồn và log mirror có thể lệch vị trí; producer retry hoặc các record đã có sẵn ở một phía làm cho cùng nội dung không nằm ở cùng offset. Consumer group còn có thể commit vị trí trước hoặc sau thời điểm record tương ứng được mirror và checkpoint được cập nhật. Vì vậy một committed offset lấy từ cluster chính không thể được dùng nguyên số ở cluster DR.

Các con số trong hình làm rõ lỗi “offset trùng nhưng record không trùng”: Topic A ở production có record tại offset 20–27, trong khi bản mirror ở DR đang ở 0–7; Topic B lần lượt là 0–6 và 0–4. Consumer group có thể mang sang DR vị trí đã commit như 23 hoặc 6 dù log đích chưa có record tương ứng tại vị trí đó. Số offset của group là trạng thái riêng; nó không chứng minh dữ liệu cần đọc đã tới đích.

Muốn nói tới một vị trí, cần ghi đủ cluster, topic, partition và offset—ví dụ “cluster north, topic orders, partition 2, offset 500”. Khi chuyển group, MM2 cần ánh xạ từ offset nguồn sang offset đích. Dù cùng key giúp record liên quan thường vào cùng partition, nó không làm lịch sử hai log tự đồng nhất: khác lịch sử tạo topic, filter, retention, retry, compaction hoặc ghi độc lập đều có thể làm offset khác nhau.

## 14. Ordering chỉ có phạm vi partition

Kafka giữ thứ tự record trong một partition. Khi dữ liệu được tạo đồng thời ở nhiều cluster, không có một thứ tự toàn cục tự nhiên giữa các vùng; thời điểm đến nơi không chứng minh thứ tự nghiệp vụ. Nếu cùng một key được ghi độc lập ở hai nơi, hãy xác định vùng sở hữu key, dùng version do nghiệp vụ cấp, hoặc thiết kế phép hợp nhất không phụ thuộc thứ tự.

Điều này quan trọng trong active-active: timestamp từ hai vùng có thể lệch, và hai bản cập nhật có thể tới một cluster theo thứ tự khác nơi còn lại. Timestamp chỉ là dữ liệu đầu vào cho chính sách; nó không tự tạo một lịch sử nhất quán.
## 15. Filter, topic config và ACL là các phần riêng của flow

MM2 khai báo alias và bootstrap server cho mỗi cluster, rồi bật từng hướng <code>source-&gt;target</code>. Filter có thể chọn topic bằng tên hoặc regex; cấu hình riêng của flow có thể ghi đè lựa chọn chung. Đừng bật “mọi topic” theo quán tính: hãy chọn topic nghiệp vụ cần phục hồi và loại các topic thử nghiệm hoặc nội bộ không cần thiết. Filter consumer group là cấu hình riêng; mirror topic không có nghĩa offset của mọi group cũng được dịch.

Ví dụ của sách đặt <code>clusters = NYC, LON</code>, dùng <code>NYC.bootstrap.servers</code> và <code>LON.bootstrap.servers</code> để chỉ địa chỉ từng cluster, rồi bật <code>NYC-&gt;LON.enabled</code>. Tiền tố cho biết một setting áp dụng ở đâu: <code>{cluster}.{connector_config}</code> cho connector, <code>{cluster}.admin.{admin_config}</code> cho admin client, <code>{source}.consumer.{consumer_config}</code> cho consumer đọc, <code>{target}.producer.{producer_config}</code> cho producer ghi, và <code>{source}-&gt;{target}.{flow_config}</code> cho riêng một flow. Setting cụ thể hơn có thể ghi đè mặc định chung. Đây là cú pháp của cấu hình MM2; hãy xác nhận tên và thứ tự ưu tiên theo Kafka version và deployment mode đang chạy.

MM2 có thể phát hiện topic mới, tạo topic remote và cập nhật số partition theo phiên bản, cấu hình và chu kỳ refresh đang dùng. Với Kafka 4.4, refresh topic mặc định là 600 giây và replication factor mặc định của topic remote mới là 2. Đây là giá trị mặc định, không phải sizing production. Hãy kiểm tra retention, cleanup policy, partition count, replica placement và capacity ở đích; topic đã tồn tại cũng không tự trở thành đúng cấu hình chỉ vì connector đang chạy.

MM2 có thể đồng bộ một số topic config và ACL. Kafka 4.4 mặc định bật các chức năng sync này với chu kỳ 600 giây, nhưng danh sách thuộc tính bị loại trừ gồm <code>min.insync.replicas</code>. Nếu đích cần cùng chính sách durability, hãy kiểm tra danh sách loại trừ của đúng phiên bản, đặt thuộc tính cần thiết ở đích và xác minh giá trị hiệu lực. Đồng bộ ACL cũng không tự cấp mọi quyền mà ứng dụng dự phòng cần.

Trong phiên bản sách mô tả, chỉ các ACL topic viết cụ thể cho topic được mirror mới được chuyển; ACL dùng prefix, wildcard hoặc cơ chế authorization khác phải được cấu hình riêng ở cluster đích. <code>Topic:Write</code> cũng không được mirror để ứng dụng không tự nhiên có quyền ghi vào topic dự phòng. Khi cutover, hãy cấp quyền cho application principal theo đúng thời điểm và phạm vi. Xem đây là hành vi của phiên bản trong sách, rồi kiểm tra lại với authorizer và Kafka version hiện hành.

Schema Registry, cấu hình ứng dụng, secret, trạng thái consumer ngoài Kafka và dữ liệu database nằm ngoài replication flow. Lập checklist riêng cho chúng. Một connector xanh chỉ chứng minh task đang chạy, không chứng minh toàn bộ hợp đồng dữ liệu và quyền vận hành đã được chuyển.

## 16. Bảo vệ hai cluster và đường quản trị

MM2 đọc cluster nguồn và ghi vào cluster đích. Mỗi kết nối cần đúng listener, cơ chế xác thực và quyền ở đầu tương ứng. TLS mã hóa traffic liên vùng; SASL xác thực principal; <code>SASL_SSL</code> kết hợp hai chức năng nếu listener hỗ trợ. Credentials nguồn, đích và Kafka Connect REST là các ranh giới riêng. Kafka Connect 4.4 không bật xác thực cho REST API theo mặc định; bảo vệ listener quản trị và network path riêng, vì secure broker listener không tự bảo vệ REST. Lấy bí mật từ nơi quản lý secret thay vì ghi mật khẩu vào file cấu hình.

Danh sách trong sách là một checklist theo thao tác: ở nguồn, principal MM2 cần <code>Topic:Read</code> để đọc dữ liệu, <code>Topic:DescribeConfigs</code> để lấy cấu hình, <code>Group:Describe</code> để xem group metadata, và <code>Cluster:Describe</code> cho một số thao tác metadata/ACL. Ở đích, các ví dụ gồm <code>Topic:Create</code>, <code>Topic:Write</code>, <code>Topic:AlterConfigs</code>, <code>Topic:Alter</code> để tạo/ghi/cập nhật topic và partition; <code>Group:Read</code> cho group offset; quyền cấp cluster để cập nhật ACL nếu tính năng đó được bật. Topic nội bộ MM2 cũng cần quyền đọc/ghi/tạo phù hợp trên nơi chúng được lưu. Đây là danh sách minh họa của sách, không phải ACL mẫu để chép nguyên xi: thao tác thực tế phụ thuộc tính năng, authorizer và phiên bản. Cấp quyền tối thiểu rồi kiểm tra authorization log trong môi trường thử.

Tách quyền của MM2 khỏi quyền của ứng dụng. Đồng bộ ACL topic không tự cấp mọi quyền cho application principal ở vùng dự phòng; quyền quản trị rộng của MM2 cũng không nên trao cho consumer. Đối chiếu từng thao tác với mô hình authorization hiện hành ở cả hai cluster.

## 17. Consumer offset là vị trí tiếp tục đọc

Consumer group lưu một vị trí đã commit cho từng partition. Đây thường là offset tiếp theo cần đọc, không phải số thứ tự của record cuối cùng đã xử lý. Nếu group commit vị trí 108 thì consumer sẽ tiếp tục từ 108 trong log của cluster mà nó đang dùng.

Vị trí 108 ở <code>north.orders-0</code> không xác định vị trí tương ứng trong log mirror tại cluster south. Hai log cấp offset độc lập; retry, record có sẵn, lọc, retention hoặc thời điểm copy có thể khiến cùng event mang số offset khác. Hình 10-5 cũng nhắc rằng mốc commit của group và mốc record đã tới DR không nhất thiết tiến lên cùng nhịp.

Trước khi chuyển consumer, phải ánh xạ offset nguồn sang offset đích bằng checkpoint phù hợp rồi xác minh record đích. Nếu checkpoint không đủ tin cậy, lựa chọn replay hay bỏ qua cần được nêu thành quyết định về dữ liệu, không thể suy ra chỉ từ số offset ở nguồn.

## 18. Checkpoint nối hai không gian offset

MM2 tạo thông tin offset-sync để liên hệ vị trí nguồn và đích; connector checkpoint dùng thông tin đó để phát vị trí consumer group đã dịch. Đây là cây cầu giữa hai log độc lập, không phải đổi tên một con số.

Sách minh họa offset-sync bằng các mốc mà độ lệch thay đổi: chẳng hạn nguồn 495 tương ứng đích 500, rồi nguồn 596 tương ứng đích 600. Giữa các mốc, phép dịch dựa trên giả định quan hệ offset còn đại diện được cho đoạn log đó. Nếu giữa chừng có retry, lịch sử khác nhau, lọc record hoặc topic đích đã có dữ liệu, quan hệ có thể không còn chính xác cho từng event. Mốc mapping cho ta phép ước lượng hữu ích để khởi động lại consumer, không phải danh tính record hay chứng minh mọi side effect đã hoàn tất.

Độ chính xác chỉ tốt bằng dữ liệu mapping còn phù hợp với log hiện tại. Khi replication hoặc checkpoint chậm, group có thể đã tiến xa hơn checkpoint mới nhất; dùng vị trí gần nhất có thể đọc lại một đoạn. Ngược lại, đẩy vị trí quá xa để giảm replay có thể bỏ qua record chưa được xử lý. Hãy kết hợp mapping với kiểm tra record đích và chính sách nghiệp vụ.

## 19. Offset-sync interval là một đánh đổi

Kafka 4.4 có <code>offset.lag.max</code> để điều khiển khoảng cách tối đa giữa một số offset-sync record trong quá trình mirror. Giá trị thấp tạo mapping dày hơn và có thể giúp giảm số record phải xử lý lại khi chuyển vùng; đổi lại, nó tạo thêm metadata và công việc ghi. Mặc định hiện hành là 100 record theo giới hạn này; đó là giá trị khởi đầu của cấu hình, không phải lời hứa về số bản ghi trùng tối đa trong mọi tình huống.

Giá trị lớn giảm lượng mapping nhưng có thể khiến vị trí đích sau failover kém chính xác hơn. Tài liệu cũng lưu ý khi consumer lag lớn, độ chính xác checkpoint có thể giảm do tối ưu nội bộ. Hãy chọn từ mục tiêu RPO và tải đo được, không coi default là lời hứa phù hợp cho mọi workload.

## 20. Đồng bộ group offset là bước riêng sau checkpoint

MM2 có thể phát checkpoint đã dịch và có thể ghi vị trí đã dịch vào <code>__consumer_offsets</code> ở cluster đích. Checkpoint mô tả phép ánh xạ vị trí; group offset trong topic nội bộ mới là vị trí mà consumer tại đích dùng để tiếp tục.

Trong phiên bản sách mô tả, <code>RemoteClusterUtils</code> cho phép ứng dụng tìm checkpoint gần nhất ở cluster DR để chuyển vị trí đọc; từ MM2 2.7.0, checkpoint connector còn có thể định kỳ ghi offset đã dịch vào <code>__consumer_offsets</code> tại đích. Có thể lọc group nào được chuyển. Đây là tiện ích hỗ trợ resume, không bảo đảm không mất dữ liệu: độ trễ mirror, checkpoint cũ và side effect chưa commit vẫn cần được xử lý như các mục trước đã giải thích.

Trong Kafka 4.4, <code>sync.group.offsets.enabled</code> mặc định là false. Nếu bật, MM2 chỉ ghi offset đã dịch khi group đó không có consumer hoạt động ở đích; chu kỳ đồng bộ cũng cấu hình được. Điều kiện này tránh ghi đè vị trí của group đang chạy, nhưng có nghĩa checkpoint có thể mới hơn group offset thực tế.

Trước cutover, xác nhận group filter, checkpoint mới nhất, trạng thái consumer đích và chính sách sync. Sau khi consumer khởi động, đọc vị trí thực tế của group; đừng suy luận vị trí đó chỉ từ trạng thái connector.

## 21. Record được copy và record được xử lý nằm ở hai ranh giới

Consumer nguồn có thể đã xử lý record nhưng chưa commit vị trí mới. Hoặc group đã commit ở nguồn trong khi checkpoint chưa tới đích. Record có thể tới DR trước checkpoint; một checkpoint cũng không chứng minh consumer ở DR đã xử lý record đó. Hình 10-5 biểu diễn những tiến trình này không đồng bộ: vị trí đã commit, record mirror và vị trí được dịch có thể không trùng nhau.

Giả sử consumer xử lý đơn hàng rồi gọi dịch vụ thanh toán. Nếu sự cố xảy ra trước khi checkpoint mới đến DR, consumer sau failover có thể đọc lại đơn hàng và gọi thanh toán lần nữa. Nếu ta nhảy tới vị trí mới hơn trong khi record tương ứng chưa có ở đích, consumer có thể bỏ qua đơn. Kafka không thể suy ra side effect bên ngoài đã commit chỉ từ offset.

Failover vì vậy thường buộc ta chọn: đọc lại để giảm rủi ro bỏ mất dữ liệu, hoặc nhảy tới vị trí mới hơn và chấp nhận rủi ro skip. Cần event ID/idempotency hoặc đối soát nghiệp vụ để xử lý replay; chi tiết cơ chế thuộc các bài consumer. Đừng gọi hai ranh giới này là cùng một “đã commit”.

## 22. RPO nói rõ lượng mất dữ liệu chấp nhận được

Recovery Point Objective (RPO) là mức mất dữ liệu tối đa mà nghiệp vụ chấp nhận, thường diễn tả bằng khoảng thời gian hoặc phạm vi record. Nếu mirror đang trễ 20 giây và nguồn mất ngay, có thể các record mới trong khoảng đó chưa có ở đích. RPO của hệ thống không thể thấp hơn mức dữ liệu thực sự đã được bảo vệ theo mô hình lỗi đã chọn.

Sách đưa một phép ước lượng để thấy lag biến thành lượng dữ liệu có nguy cơ: nếu nguồn ghi một triệu message mỗi giây và mirror trễ 5 ms, thì ngay cả trong trường hợp thuận lợi, cluster DR có thể chậm khoảng 5.000 message. Đây là phép tính gần đúng từ tốc độ nhân thời gian trễ, không phải giới hạn cứng; tốc độ ghi và lag thay đổi, và còn phụ thuộc partition cùng khả năng bắt kịp.

Trong planned failover, có thể dừng ghi ở nguồn rồi chờ mirror chuyển nốt phần dữ liệu tới ranh giới đã chọn trước khi mở dịch vụ ở đích. Cách này giảm khoảng hụt nếu quy trình dừng writer và xác nhận bắt kịp hoạt động đúng. Unplanned failover không có thời gian chờ ấy nên phải chuẩn bị khả năng mất phần đuôi. Với các sự kiện liên quan nằm ở nhiều topic, mirror bất đồng bộ có thể đưa một phần tới đích trước phần còn lại; ứng dụng cần chịu được trạng thái tạm thời thiếu một mảnh dữ liệu.

RPO=0 không suy ra từ việc chạy MM2. Kafka 4.4 hỗ trợ exactly-once cho dedicated MirrorMaker cluster từ phiên bản 3.5, nhưng phải bật hỗ trợ đúng cách; tài liệu cũng yêu cầu consumer đọc nguồn dùng <code>read_committed</code> để bỏ transaction đã abort. Phạm vi này bảo vệ giao dịch ghi của luồng MM2 theo cấu hình hỗ trợ. Nó không loại bỏ độ trễ WAN, không chứng minh mọi record nguồn đã xác nhận đã tới DR trước lúc nguồn hỏng, và không tự tạo một transaction nghiệp vụ xuyên nhiều cluster. Muốn tuyên bố RPO=0 phải chứng minh các điều kiện đó trong failure model và quy trình cutover cụ thể.
## 23. RTO nói rõ thời gian để dịch vụ trở lại

Recovery Time Objective (RTO) là thời gian tối đa từ lúc sự cố xảy ra đến khi dịch vụ hoạt động trở lại ở mức nghiệp vụ chấp nhận được. RTO thấp đòi hỏi nhiều hơn một lệnh đổi địa chỉ: ứng dụng và cluster đích phải sẵn sàng, producer phải dừng hoặc chuyển quyền ghi, consumer phải khởi động lại và dữ liệu phải qua kiểm tra cần thiết.

Sách nhấn mạnh rằng RTO rất thấp khó đạt nếu phụ thuộc nhiều vào thao tác tay và khởi động lại từng thành phần. Tự động hóa có thể rút ngắn thời gian, nhưng cần chặn split-brain khi chỉ một đường mạng bị lỗi. Hãy đo từng phần trong buổi diễn tập—phát hiện, quyết định, cutover, consumer rebalance và kiểm tra nghiệp vụ—rồi mới so tổng thời gian với RTO.
## 24. Failover là đổi nơi phục vụ có kiểm soát

Failover chuyển workload khỏi cluster đang lỗi hoặc không còn đủ tin cậy sang cluster dự phòng. Trước khi làm, xác định lỗi nào kích hoạt, ai quyết định, consumer nào dừng, producer nào được ghi, và bằng chứng nào cho thấy đích đủ dữ liệu.

Sách khuyên luyện failover định kỳ. Với planned switch, đóng quyền ghi ở nguồn, chờ mirror tới mốc đã duyệt, rồi chuyển client theo thứ tự đã thử. Khi sự cố bất ngờ buộc phải chuyển nhanh, đội vận hành phải biết trước khả năng mất phần đuôi và đọc lại record.

MM2 dựa trên Kafka Connect nên có thể chạy ở nhiều chế độ. Worker standalone phù hợp phát triển hoặc thử nghiệm một tiến trình; nó không có khả năng chịu lỗi của cụm distributed. Production có thể chạy một cụm MM2 riêng hoặc triển khai connector trong cụm Connect distributed sẵn có. Distributed mode phân phối task giữa worker và có thể cân bằng lại khi worker thay đổi; hãy tính cả connector khác nếu dùng chung cụm.

Sách gợi ý quản lý tiến trình bằng service manager, script triển khai hoặc container và chuyển log console vào hệ thống log. Các tiến trình MM2 phối hợp thông qua state/config lưu trong Kafka Connect nội bộ nên worker có thể được thay thế; điều đó không làm mất lag hay thay thế việc giám sát. Quản lý file cấu hình, secret, REST API, restart và phiên bản theo cách phù hợp với deployment hiện tại; các lệnh nền trong sách chỉ là ví dụ theo thời điểm xuất bản.

Nếu nguồn vẫn nhận write trong lúc client chuyển sang đích, có thể xuất hiện hai nhánh dữ liệu. Với active-standby, cần fencing hoặc một cơ chế tin cậy để nguồn cũ không còn được ghi. “Ứng dụng đã đổi endpoint” chưa chứng minh chỉ còn một writer.

## 25. Producer và consumer có thể không chuyển cùng lúc

Producer tạo record; consumer xử lý record. Trong planned cutover, ta có thể dừng producer ở nguồn, chờ mirror tới ranh giới đã thống nhất, chuyển consumer sang vị trí đích đã xác minh rồi mới mở quyền ghi ở cluster mới. Thứ tự cụ thể phụ thuộc dịch vụ có thể tạm dừng write hay không.

Vị trí chạy MM2 quyết định bên nào đi qua WAN. Kafka 4.4 khuyến nghị đặt MirrorMaker gần cluster đích: consumer đọc từ xa, producer ghi cục bộ. Nếu consumer mất kết nối, record chưa đọc vẫn còn ở nguồn cho tới khi retention xóa; producer ghi từ xa có thể gặp đường truyền lỗi ngay lúc gửi. Đây là hướng dẫn giảm rủi ro mạng và producer latency, không phải bảo đảm delivery—hãy đo retention, retry và hành vi connector.

Có ngoại lệ khi chỉ traffic liên vùng cần mã hóa, còn traffic trong data center không cần mã hóa: sách mô tả đặt MM2 ở nguồn để consume cục bộ rồi produce qua TLS tới đích. Sách cho rằng SSL có thể làm consumer tốn hiệu năng hơn do cách đọc/copy dữ liệu lúc đó; Java và Kafka đã thay đổi, nên xem đây là giả thuyết cần benchmark trên runtime hiện tại, không phải quy tắc tối ưu phổ quát. Mô hình on-premises đẩy dữ liệu lên cloud cũng có thể thuận lợi khi kết nối chỉ được phép đi từ trong ra ngoài qua firewall.

Đổi endpoint không tự chuyển group state, cache, scheduler hay các hệ thống phụ thuộc. Phần khám phá lại cluster và tải offset sau khi chuyển vùng được tách riêng ở mục 29; ở mọi trường hợp, phải chứng minh chỉ còn một vùng được phép ghi.

## 26. Trình tự cutover cần có điểm dừng

Một kế hoạch cutover thực dụng thường đi theo các pha: xác nhận vùng nguồn, khóa hoặc dừng nguồn ghi theo chính sách, đo lag, quyết định mức dữ liệu có thể mất, đổi endpoint/config, khởi động client dự phòng, kiểm tra output rồi mới mở toàn bộ tải.

Mỗi pha cần một gate quan sát được. Nếu replication lag không giảm hoặc controller/cluster đích chưa khỏe, dừng trước khi chuyển tải. Nếu consumer bắt đầu từ vị trí không mong đợi, đừng để hệ thống tạo side effect rộng trước khi hiểu nguyên nhân.

## 27. Quyết định offset consumer khi chuyển vùng

Nếu cluster đích có group offset đã dịch và được xác minh, consumer có thể tiếp tục từ đó. Nếu không có mapping đáng tin, đội vận hành phải chọn replay từ vị trí sớm hơn, tìm vị trí gần nhất có thể đối soát, hoặc bỏ qua một khoảng theo quyết định nghiệp vụ.

Sách minh họa cách chọn điểm bắt đầu theo thời gian: dùng timestamp của record để tìm một offset gần thời điểm cần khôi phục, rồi khởi động consumer từ vị trí đó. Đây là cách chọn mốc gần đúng; nhiều record có thể cùng timestamp, timestamp không nhất thiết phản ánh thứ tự nghiệp vụ, và lựa chọn có thể phát lại event đã xử lý hoặc bỏ qua event tùy log còn lại. Kafka phân biệt thời điểm do producer gắn với record và thời điểm broker append; nếu freshness theo thời gian quan trọng, phải biết loại timestamp topic đang dùng.

Ví dụ, nếu sự cố bắt đầu lúc 4:05, sách chọn cho consumer đọc lại từ khoảng 4:03. Ta có thể xử lý trùng một vài phút, nhưng quyết định này dễ giải thích và đối soát hơn việc nhảy tới một offset không rõ record nghiệp vụ nào đứng trước nó. Khoảng thời gian hai phút chỉ là ví dụ; điểm bắt đầu phải dựa trên RPO, loại timestamp và khả năng xử lý lặp của ứng dụng.

Ví dụ trong sách dùng <code>kafka-consumer-groups --reset-offsets --to-datetime</code> và yêu cầu dừng group trước khi reset. Đây là lệnh của ngữ cảnh Kafka đời sách; hãy kiểm tra đúng tài liệu và hành vi CLI của phiên bản đang chạy trước khi dùng trong vận hành. Lệnh chọn offset theo thời gian không thay thế mapping giữa hai cluster.

<code>auto.offset.reset</code> chỉ có tác dụng khi consumer không tìm được offset hợp lệ ban đầu hoặc offset hiện tại không còn trong log. <code>earliest</code> bắt đầu ở record sớm nhất còn được giữ và có thể replay nhiều; <code>latest</code> bắt đầu ở cuối log và có thể bỏ mất dữ liệu chưa xử lý; <code>none</code> làm consumer báo lỗi khi không tìm được offset. Kafka 4.4 còn có <code>by_duration</code>, chọn vị trí theo một khoảng thời gian tính lùi từ hiện tại. Đây là cấu hình consumer, không phải phép ánh xạ offset nguồn–đích.

Đừng dùng auto-reset như chính sách DR mặc định trước khi xác định rõ replay hay skip. Retention có thể làm “earliest” không đủ xa; “latest” có thể khiến dashboard xanh trong khi dữ liệu bị bỏ qua. Ghi lại vị trí được duyệt, kiểm tra checkpoint và partition đích, rồi dùng idempotency nếu replay có thể lặp side effect.

## 28. Đối soát record sau failover

Sau cutover, cần xác định record nào đã được xử lý trước sự cố, record nào chỉ có ở một cluster, record nào đã được mirror nhưng chưa được phản ánh trong checkpoint, và record nào bị xử lý lại. So sánh payload bằng mắt không đủ: hai event giống nội dung có thể là hai hành động hợp lệ; một event bị phát lại có thể mang cùng ID nhưng đã tạo side effect lần nữa.

Dùng event ID ổn định hoặc khóa nghiệp vụ để nhận diện sự kiện, rồi so với trạng thái đã ghi ở hệ thống đích. Có thể cần lưu dấu các khoảng offset hai phía, thời điểm mirror, checkpoint đã dùng và quyết định replay/skip để giải thích kết quả sau này. Đừng xóa “bản trùng” chỉ vì payload giống nhau; trước tiên xác định hai record có thực sự cùng một hành động theo luật nghiệp vụ hay không.

Mục tiêu của đối soát là phục hồi một lịch sử nghiệp vụ đúng, không phải ép hai số offset bằng nhau. Chi tiết inbox, idempotency và xử lý side effect thuộc bài consumer; bài này xác định vì sao cross-cluster recovery phải đưa chúng vào kế hoạch.

## 29. Failback là một lần di chuyển khác

Failback đưa dịch vụ từ cluster dự phòng trở lại cluster ban đầu sau khi vùng cũ phục hồi. Nó không chỉ là bật lại hướng mirror cũ: trong thời gian nguồn cũ ngừng hoạt động, cluster DR có thể đã nhận write mới và trở thành nơi có thẩm quyền.

Trước khi quay lại, xác định cluster nào là nguồn sự thật; dừng hoặc fencing writer ở nơi còn lại; chọn hướng mirror; chờ dữ liệu đạt điều kiện đã thống nhất; dịch và xác minh consumer position; sau đó mới chuyển client theo kế hoạch đã diễn tập. Nếu cả hai nơi từng nhận write độc lập, cần đối soát trước khi quyết định giữ lịch sử nào. Việc data center cũ đã “healthy” không có nghĩa dữ liệu của nó đã bắt kịp.

Sách gợi ý một tên DNS ổn định thường trỏ tới cluster chính rồi được đổi sang cluster dự phòng khi chuyển vùng. Kafka client chỉ cần kết nối thành công tới một broker bootstrap để lấy metadata và khám phá broker còn lại; vì vậy hardcode toàn bộ broker hostname vào từng ứng dụng làm failover khó đổi đồng bộ. Dù DNS đã đổi, client có thể giữ kết nối, metadata hoặc trạng thái group cũ. Trong nhiều hệ thống vẫn cần restart consumer để nó kết nối đúng cluster và đọc group offset đã chuyển. Nếu RTO thấp, endpoint discovery và bước restart/đọc lại offset phải được thiết kế trong client hoặc quy trình tự động, đồng thời phải có fencing để vùng cũ không tiếp tục ghi.

## 30. Mirror ngược có thể tạo ra hai lịch sử không tương thích

Khi đảo hướng mirror, tên topic và prefix có thể đổi; filter, replication policy và checkpoint cũng có thể khác. Mirror ngược có thể đưa record vốn đã có ở cluster cũ trở lại dưới tên khác, hoặc tạo hai bản của cùng event trong topic đích. Nó sao chép record theo quy tắc connector, không tự hợp nhất lịch sử nghiệp vụ.

Sách nêu một phương án nghiêm ngặt để tránh trộn hai lịch sử: biến cluster cũ thành đích sạch, loại bỏ dữ liệu và committed offsets cũ theo một thủ tục được kiểm soát, rồi mirror lại từ cluster vừa là nguồn có thẩm quyền. Đây là chiến lược của sách trong một số điều kiện, không phải lệnh dọn dữ liệu dùng chung cho mọi hệ thống. Xóa topic hoặc group offset là thao tác phá hủy; chỉ cân nhắc sau khi đã xác định nguồn sự thật, giữ backup/evidence cần thiết, kiểm thử thủ tục và có phê duyệt vận hành.

Trước khi failback, thử đúng topic name, group, checkpoint, policy, retention, internal topics và ACL trên môi trường tương ứng. Làm rõ record cũ nào được giữ, bỏ hay hợp nhất. Connector báo xanh không chứng minh ứng dụng nhận đúng lịch sử sau khi mirror ngược.

## 31. Khi WAN đứt, backlog lớn dần

Nếu producer vẫn ghi ở nguồn nhưng đường sang đích bị ngắt, dữ liệu chờ mirror tăng lên. Khi mạng trở lại, connector phải bắt kịp trong khi có thể vẫn có record mới. Chỉ khi tốc độ mirror cao hơn tốc độ dữ liệu mới đến thì backlog mới giảm.

Ví dụ đơn giản: trong lúc sự cố, backlog là 900.000 record. Sau khi WAN phục hồi, nguồn tiếp tục nhận 30.000 record/giây và MM2 truyền được 50.000 record/giây. Tốc độ giảm backlog xấp xỉ 20.000 record/giây; phép tính lý tưởng là 900.000 / (50.000 − 30.000) = 45 giây để xóa backlog ban đầu nếu các tốc độ giữ ổn định. Thực tế còn phụ thuộc kích thước record, partition, retry và tải đích.

## 32. Tốc độ bắt kịp cần dư công suất

Hãy gọi tốc độ record mới đi vào nguồn là **λ**, tốc độ mirror ghi bền ở đích là **μ**, và backlog hiện tại là **B**. Khi tải tương đối ổn định, backlog thay đổi gần đúng theo `λ − μ`. Nếu `μ = λ`, mirror chỉ theo kịp tải mới chứ không xóa lag. Muốn bắt kịp, đích phải xử lý nhanh hơn nguồn trong một khoảng thời gian; nếu không, backlog tiếp tục tăng.

Khi tải nguồn gần như không đổi và `μ > λ`, thời gian bắt kịp lý tưởng xấp xỉ `B / (μ − λ)`. Ví dụ ở §31 dùng backlog 900.000 record, nguồn tạo 30.000 record/giây và mirror truyền 50.000 record/giây; công suất ròng để xóa backlog là 20.000 record/giây, nên kết quả lý tưởng là 45 giây. Giữ cùng đơn vị cho backlog và rate; nếu tính theo byte, kích thước record khác nhau sẽ làm throughput theo record và byte diễn biến khác nhau. Retry, compression, rebalance và tải cạnh tranh cũng có thể kéo dài thời gian thật.

Sách còn lưu ý một dạng tranh chấp không hiện ra trong phép tính throughput: topic rất lớn hoặc producer phát tải đột biến có thể làm chậm luồng cần độ trễ thấp. Nếu hai luồng có SLO khác nhau, có thể tách chúng sang các MirrorMaker deployment riêng để cô lập tài nguyên. Cách này giảm cạnh tranh giữa các flow nhưng tăng worker, chi phí và bề mặt vận hành; vẫn phải đo xem bottleneck nằm ở Connect, broker hay WAN.

Trước khi tăng task, hãy xác định khâu nào đang giữ tốc độ mirror lại. So sánh throughput, lag, CPU, disk, network và metric của Connect, producer, consumer trên cùng một khoảng thời gian. Sách gợi ý lấy nhiều thread dump bằng `jstack`. So sánh chúng có thể gợi ý thread đang chờ I/O hay bận xử lý; trong cách chẩn đoán của sách, thread thường xuyên ở `poll()` gợi ý phía consumer, còn thời gian ở `send()` gợi ý phía producer. Đây chỉ là dấu hiệu để đối chiếu với metric và trạng thái hai tiến trình, không phải bằng chứng độc lập về nguyên nhân. Khi thử tải, giữ nguyên số partition, kích thước record, phân bố key, compression và đường WAN gần với ứng dụng thật; `kafka-producer-perf-test.sh` hữu ích để tạo baseline, không thay được workload đại diện.

| Nút thắt cần kiểm tra | Thử nghiệm có thể giúp | Đánh đổi và giới hạn |
| --- | --- | --- |
| Producer không gom đủ dữ liệu mỗi request | Nếu metric cho thấy batch thường chỉ lấp một phần `batch.size`, thử tăng `linger.ms` để producer đợi thêm vài mili giây. Nếu batch đã đầy và còn bộ nhớ, thử tăng `batch.size`; theo dõi số request, batch size và retry. | Chờ gom batch tăng latency; batch lớn tiêu thụ thêm bộ nhớ. Trong Kafka 4.4, `linger.ms` mặc định là 5 ms; mặc định này đổi từ 0 ms ở Kafka 4.0. Với idempotence bật, `max.in.flight.requests.per.connection` có thể tới 5 mà vẫn giữ thứ tự; cách đặt bằng 1 trong sách là lựa chọn thận trọng của bối cảnh phiên bản đó, không phải quy tắc cho mọi producer hiện nay. |
| Consumer fetch quá ít dữ liệu | Nếu `fetch-size-avg/max` thường chạm gần `fetch.max.bytes` và còn bộ nhớ, thử tăng giới hạn đó. Nếu consumer phát nhiều fetch nhưng mỗi response nhỏ, thử tăng `fetch.min.bytes` cùng `fetch.max.wait.ms` để broker gom thêm dữ liệu. | Đợi đủ dữ liệu có thể tăng throughput nhưng cũng tăng thời gian chờ. `fetch.max.bytes` không phải trần tuyệt đối: consumer vẫn nhận batch đầu tiên nếu batch đó lớn hơn giới hạn để tiếp tục tiến triển. Giới hạn theo partition cũng có thể khiến response nhỏ hơn mong đợi, còn consumer có thể fetch nhiều partition đồng thời nên cần tính bộ nhớ tổng. |
| Đường WAN không giữ đủ dữ liệu đang bay | Đo RTT, băng thông hữu dụng và buffer hai đầu; đối chiếu socket buffer của client, broker và giới hạn OS. | Buffer quá nhỏ có thể làm nghẽn một đường có RTT cao; tăng tùy tiện làm tốn bộ nhớ và không sửa được mất gói, congestion hay đường truyền vốn thiếu băng thông. |
| Connect thiếu mức song song hữu ích | Tăng `tasks.max` theo từng nấc và đo lại; xem connector thực sự tạo bao nhiêu task, số partition có thể chia việc và worker còn tài nguyên không. | `tasks.max` chỉ là giới hạn trên. Sau điểm bão hòa, thêm task làm tăng CPU/context switching chứ không tăng throughput; số task tối ưu phụ thuộc workload và phiên bản. |

Sách dùng dãy 1, 2, 4, 8, 16, 24 và 32 task như các điểm benchmark. Hãy xem đó là cách tăng dần để tìm điểm bão hòa, không phải cấu hình chuẩn. Nếu record đã nén ở nguồn, MM2 có thể giải nén rồi nén lại khi ghi sang cluster đích; vì vậy CPU có thể cạn trước băng thông WAN. Cần đo riêng throughput và CPU thay vì suy từ một metric.

Buffer TCP cũng phải được đọc đúng tầng. Kafka 4.4 mô tả `send.buffer.bytes` và `receive.buffer.bytes` của producer/consumer là socket buffer; broker có `socket.send.buffer.bytes` và `socket.receive.buffer.bytes`, với `-1` nghĩa là dùng mặc định của OS. Trên Linux, `net.core.rmem_default`/`rmem_max` là buffer nhận mặc định/tối đa, còn `wmem_default`/`wmem_max` là buffer gửi. `net.core.optmem_max` giới hạn bộ đệm dữ liệu phụ (ancillary) trên mỗi socket; nó không phải buffer chứa payload TCP để tăng dung lượng truyền. Kernel hiện bật TCP window scaling và bật timeout congestion window sau thời gian idle theo mặc định. Sách nêu việc tắt `tcp_slow_start_after_idle` như một thử nghiệm cho luồng mirror có lúc rảnh; thay đổi này ảnh hưởng cách TCP xử lý sau idle, nên chỉ cân nhắc sau khi đo trên đúng kernel và đường mạng, không chép thành thiết lập chung.

Chọn headroom theo mục tiêu phục hồi. Nếu gần như không chấp nhận lag ở peak, mirror phải chịu được tốc độ peak; nếu chấp nhận lag tăng trong thời gian ngắn, phần công suất dư phải đủ xóa backlog trước hạn RTO đã đặt. Mức dùng 75–80% mà sách gợi ý là heuristic của ví dụ trong sách, không phải SLO chung. Đo tải đại diện, thay một nhóm cấu hình mỗi lần, rồi xác nhận cả throughput lẫn latency và lag trước khi giữ thay đổi.
## 33. Chọn metric theo câu hỏi

Bắt đầu từ Kafka Connect: theo dõi connector/task đang chạy, lỗi khởi động, task restart hoặc unassigned, số lần rebalance và metric của worker. Để tìm nút thắt ở client, xem <code>fetch-size-avg</code>/<code>fetch-size-max</code>, <code>fetch-rate</code> và <code>fetch-throttle-time-avg</code>/<code>fetch-throttle-time-max</code> ở consumer; <code>batch-size-avg</code>/<code>batch-size-max</code>, <code>requests-in-flight</code> và <code>record-retry-rate</code> ở producer; cùng <code>io-ratio</code> và <code>io-wait-ratio</code> ở cả hai. Tên metric có thể đổi theo client/phiên bản. Chúng giúp định vị nút thắt, nhưng không tự trả lời event đã tới đích hay chưa.

MM2 thêm metric theo source, target, topic và partition. <code>record-rate</code> và <code>byte-rate</code> cho biết lượng dữ liệu; <code>record-count</code> và <code>byte-count</code> là tổng tích lũy; <code>record-age-ms</code> và <code>replication-latency-ms</code> mô tả độ trễ từ các góc nhìn khác nhau; <code>checkpoint-latency-ms</code> theo dõi đường dịch vị trí consumer group. Kafka 4.4 công bố metric MM2 dưới nhóm JMX <code>kafka.connect.mirror</code>. Tên metric/JMX có thể đổi theo phiên bản và định dạng; kiểm tra đúng cấu hình exporter trước khi viết dashboard.

Heartbeat giúp nhận biết connector còn phát tín hiệu, nhưng không chứng minh mọi partition bắt kịp. Record rate bằng không có thể chỉ do nguồn đang rảnh; checkpoint mới không chứng minh consumer đích đã xử lý dữ liệu. Đọc metric theo từng flow, topic và partition cùng dấu hiệu từ Connect, broker, ứng dụng và canary.

Metric record age và replication latency phụ thuộc timestamp của record. Kafka 4.4 lưu ý chúng không phân biệt timestamp lúc record được tạo với timestamp lúc broker append; đừng diễn giải thành thời gian chính xác từ lúc nghiệp vụ phát event.

## 34. Lag cần một định nghĩa rõ

“Lag” có thể là chênh lệch offset nguồn–đích, tuổi record khi tới nơi, thời gian replication, checkpoint trễ hay consumer chưa xử lý. Đây là các đại lượng khác nhau, không phải một con số và không luôn đổi trực tiếp thành thời gian mất dữ liệu.

Sách minh họa hai cách ước lượng. Cách thứ nhất dùng <code>kafka-consumer-groups</code> để so log end ở nguồn với offset MirrorMaker đã commit khi đọc. Nó có thể trễ và nhảy bậc vì MM2 commit theo chu kỳ—ví dụ của sách là khoảng một phút. Cách này đo consumer đã đọc tới đâu, không nhất thiết record đã được ghi thành công ở đích. Cách thứ hai theo dõi offset mới nhất mà consumer MM2 đã fetch, kể cả chưa commit; số đó có thể gần nguồn hơn nhưng cũng chưa chứng minh record đã tới target. Trong ví dụ sách, lag thực là hai record, một cách báo năm và cách kia báo một.

Figure 10-7 ở trang 405 cho thấy partition nguồn kết thúc ở offset 7 còn đích ở 5: khoảng trống của ví dụ là hai record. Offset chỉ là vị trí trong log, không xác minh nội dung bị drop, duplicate hoặc thay đổi. Vì vậy không metric offset đơn lẻ nào phát hiện đầy đủ mất record.

Canary bổ sung phép kiểm tra đầu-cuối: phát event có ID và thời hạn vào topic nguồn, rồi xác nhận ứng dụng hoặc consumer ở đích đọc được event trong khoảng đó. Nó báo đường truyền trễ/hỏng, nhưng một canary không chứng minh mọi topic và partition khỏe. Đếm record, checksum hoặc đối soát event ID có thể lấp một phần khoảng trống; mỗi cách cần nói rõ nó kiểm tra lớp nào.

Dashboard nên hiển thị partition chậm nhất, tuổi/latency, throughput, checkpoint và task status. Đặt cảnh báo theo SLO và hành vi nghiệp vụ, không chỉ theo trung bình toàn topic.

## 35. Retention có thể xóa mất nguồn để bắt kịp

Mirror cần đọc record nguồn trước khi chúng hết hạn hoặc bị compact theo cách làm mất lịch sử cần thiết. Nếu WAN ngắt lâu hơn retention khả dụng, connector có thể không còn đọc được mọi record đã phát sinh trong khoảng đứt.

Cùng lúc, topic đích phải giữ dữ liệu đủ lâu cho khôi phục và replay. Hãy so thời gian lưu với outage dài nhất cần hỗ trợ, backlog, tốc độ ghi và yêu cầu kiểm toán. Compaction giữ trạng thái gần nhất theo key, không phải bản lưu mọi thay đổi.

## 36. Tạo topic không đồng nghĩa chuyển cả hợp đồng dữ liệu

MM2 có thể phát hiện topic nguồn, tạo topic remote và cập nhật partition theo phiên bản, cấu hình và flow đang chạy. Khi topic tăng partition, flow cần phát hiện thay đổi; ứng dụng cũng phải biết tên remote. Tăng partition có thể đổi cách key được ánh xạ, còn schema compatibility cần được quản lý riêng.

Topic-config sync chỉ cập nhật một số thuộc tính; thuộc tính bị loại trừ phải được đặt và kiểm tra độc lập. Schema Registry, serializer/deserializer config, quyền của ứng dụng, secret và dữ liệu database không được chuyển cùng topic Kafka. Hãy xác minh topic, schema, ACL, retention, offset và những hệ thống ngoài Kafka như các hợp đồng liên quan nhưng riêng biệt.

## 37. Transaction ở nguồn không tự tạo transaction xuyên cluster

Kafka transaction có phạm vi cluster cụ thể. MirrorMaker 2 không biến transaction của producer nguồn thành một giao dịch nguyên tử bao trùm cả ghi nguồn và ghi đích. Consumer đích có thể quan sát dữ liệu theo ranh giới khác với consumer đọc nguồn, tùy đường mirror và cấu hình.

Nếu tính đúng/sai nghiệp vụ phụ thuộc transaction, hãy xác định điều kiện nào phải được giữ khi sao chép: quan hệ giữa các record, marker giao dịch, trạng thái outbox hoặc idempotency downstream. Không suy ra “exactly once liên cluster” chỉ từ việc dùng transaction hoặc MM2.

## 38. Đích phải chịu được ứng dụng thật, không chỉ luồng mirror

Target cần đủ broker, disk, network, replica placement, ISR policy và quyền để vừa nhận mirror vừa phục vụ producer/consumer khi DR. Ngoài tải bình thường, tính cả backlog đang bắt kịp và tải ứng dụng quay lại cùng lúc. Capacity của Connect cũng phải tính worker, task, CPU và các connector khác dùng chung.

Kafka 4.4 đặt replication factor mặc định 2 cho topic remote mới; mặc định đó không biết failure domain hay yêu cầu durability của hệ thống. Kiểm tra partition placement, <code>min.insync.replicas</code>, retention, ACL, schema access, certificate, quota và capacity ở target. Mirror có thể chạy mà target vẫn không chịu nổi tải failover.

Đặt ngưỡng chấp nhận cho lag và năng lực bắt kịp. Một bài diễn tập phải tạo tải đại diện, theo dõi connector và broker metrics, chuyển ứng dụng, rồi xác minh read/write và side effect. “Đã nhận record” chưa chứng minh target đủ sức phục vụ cả hệ thống.

## 39. Runbook cần phân biệt lỗi một phía và split-brain

Một vùng có thể không tới được WAN nhưng vẫn phục vụ client địa phương; health check từ trung tâm có thể thất bại dù cluster vùng đó còn khỏe. Nếu tự động chuyển mọi writer chỉ theo một tín hiệu mạng, cả hai vùng có thể cùng nhận write.

Runbook nên kết hợp trạng thái Connect task, heartbeat/replication latency của MM2, tiến độ partition, sức khỏe broker và khả năng xử lý của ứng dụng. Nếu connector còn chạy nhưng throughput đứng, canary quá hạn hoặc task liên tục restart, hãy xác định nguồn đang rảnh, tài nguyên cạn hay link hỏng trước khi chuyển vùng.

Sách khuyên cấu hình producer của MirrorMaker với <code>acks=all</code> và đủ lần retry cho failure mode đã chọn, rồi để MirrorMaker dừng khi lỗi gửi thay vì tiếp tục như không có gì xảy ra. <code>acks=all</code> yêu cầu xác nhận từ các replica đang ở ISR; nó không chứng minh ứng dụng ở đích đã xử lý record, cũng không tự tạo bảo đảm RPO=0 xuyên hai cluster. Kafka Connect 4.4 mặc định <code>errors.tolerance=none</code> cho lỗi connector mà framework xử lý, khiến task thất bại; <code>all</code> có thể bỏ qua record lỗi. Tùy chọn này không phải luật bao trùm mọi lỗi mạng hoặc lỗi produce: phải đọc lỗi cụ thể từ connector và producer, rồi cảnh báo task failure. Nếu bật log kèm payload để debug, dữ liệu nhạy cảm có thể lọt vào log.

Canary có thể phát event định kỳ ở nguồn và chờ nó xuất hiện tại đích; quá hạn thì cảnh báo flow bị trễ hoặc không sẵn sàng. Thêm count/checksum khi cần phát hiện record bị bỏ qua, vì lag theo offset không chứng minh nội dung đầy đủ. Alert nên chỉ rõ source, target, topic, partition và ngưỡng gắn với RPO.

Chính sách failover cần tín hiệu phù hợp và người quyết định rõ. Trong active-standby, fencing phải ngăn nguồn cũ ghi sau khi đã cấp quyền cho đích. Nếu chưa chứng minh được chỉ có một writer, dừng cutover hoặc chuyển sang read-only an toàn hơn tạo hai lịch sử không thể hợp nhất.

## 40. Diễn tập cả đường quay lại

Một bài diễn tập nên đo từ lúc phát hiện sự cố đến khi ứng dụng xử lý thành công ở target, không dừng ở trạng thái connector <code>RUNNING</code>. Tạo tải đại diện, ngắt kết nối có kiểm soát trong môi trường thử, theo dõi record/byte rate, replication latency, checkpoint và task state; chuyển consumer; rồi xác minh event ID và side effect.

Dùng kết quả để kiểm tra từng giả định: canary có tới đúng topic remote không, offset đích có nằm trong khoảng replay được không, writer cũ đã bị fencing chưa, và target có chịu được tải thật không. Ghi lại thời gian, lag lớn nhất, record bị lặp hoặc thiếu, cùng điều kiện dừng. Lặp lại sau thay đổi topology, cấu hình, phiên bản hoặc hạ tầng.

Diễn tập failback riêng: tạo dữ liệu khi chạy ở DR, đưa dữ liệu về cluster cũ, xử lý topic đã tồn tại, rồi xác minh consumer tiếp tục đúng vị trí. Không chạy kịch bản phá hủy trên production nếu thiếu phê duyệt, backup và kế hoạch an toàn.

Sách cảnh báo rằng multicluster Kafka có thể trông dễ quản lý hơn relational database nên tổ chức dễ xem nó như phần phụ. Chương kết lại bằng yêu cầu đặt nó vào quy trình đầy đủ: thiết kế, lập kế hoạch, tự động hóa triển khai, giám sát, kiểm thử và bảo trì. Nếu tổ chức có nhiều ứng dụng và kho dữ liệu, kế hoạch khôi phục hoặc đa dạng địa lý cần xét chúng cùng nhau; chỉ chăm chút riêng luồng Kafka sẽ bỏ sót phụ thuộc ngoài cluster.

## 41. Chọn flow theo nhu cầu; đừng để topology tự mọc

Aggregation đưa nhiều nguồn một chiều về hub; fan-out phân phối một nguồn tới nhiều vùng; forwarding chuyển dữ liệu qua cluster trung gian. Active-standby thường dùng một hướng A→B; active-active cần A→B và B→A cùng quy tắc ownership và xử lý xung đột. Mỗi hướng có filter, alias, credential và tiến độ riêng.

Ví dụ trong sách bắt đầu với hai hướng NYC↔LON rồi thêm flow NYC→SF để phân phối dữ liệu từ một nguồn tới nhiều cluster. Thêm cluster không tự tạo mọi đường cần thiết: phải liệt kê từng mũi tên, bật flow tương ứng, chọn topic và xác định nơi nào được phép ghi.

Càng nhiều flow càng có nhiều đường cần bảo vệ, giám sát và kiểm tra vòng lặp. Nếu deployment hỗ trợ, hãy dùng cấu hình mô tả toàn topology để giảm nguy cơ các tiến trình chia sẻ internal config nhưng vận hành theo những sơ đồ khác nhau. Kafka 4.4 có chế độ dedicated và Connect cluster; một số tên cấu hình khác nhau theo chế độ. Nếu tách deployment, phải chỉ rõ ai sở hữu alias, internal topic, replication policy và quy tắc loop prevention.

Chọn phương án ít phức tạp nhất đáp ứng nhu cầu. Analytics thường chỉ cần aggregation; DR active-standby cần fencing và cutover; nhiều vùng cùng ghi đòi hỏi ownership, idempotency, giải quyết xung đột và diễn tập khi liên kết bị đứt.

## 42. Phân biệt tên sản phẩm với mục tiêu kiến trúc

MM2 không phải cách duy nhất để chuyển dữ liệu giữa cluster. Chương này kể các giải pháp của Uber, LinkedIn và Confluent nhằm cho thấy mỗi hệ thống tổ chức việc phân công partition, quản lý pipeline và dịch offset theo một cách khác. Bảng dưới đây chỉ tóm tắt những gì ấn bản sách mô tả; đây không phải bảng so sánh tính năng hiện hành.

| Giải pháp trong sách | Cách sách mô tả cơ chế | Điều phải cân nhắc |
| --- | --- | --- |
| Uber uReplicator | Một bộ điều khiển Apache Helix giữ danh sách topic; quản trị viên dùng REST API để thêm topic, còn consumer riêng của Uber nhận assignment partition trực tiếp từ Helix thay vì chờ consumer group đồng thuận lại sau mỗi thay đổi. | Helix là một thành phần điều khiển mới cần vận hành và giữ sẵn sàng cao. Danh sách topic chính xác vẫn cần được quản lý; nếu các instance lệch nhau, việc cập nhật có thể gây vòng rebalance kéo dài. |
| LinkedIn Brooklin | Dịch vụ streaming phân tán tổng quát, đưa dữ liệu từ nhiều nguồn vào hệ thống xử lý stream. Sách nêu ba nhu cầu: data bridge, CDC và mirror giữa các cluster Kafka. Đây là dịch vụ dùng chung, quản lý qua REST. | Phạm vi rộng hơn mirror Kafka nên có thể phù hợp nền tảng ingest dùng chung, nhưng đội vận hành phải hiểu thêm hệ thống dữ liệu và pipeline của Brooklin. Sách nói Brooklin từng mirror hàng nghìn tỷ message mỗi ngày; đây là quy mô được nêu trong ấn bản, không phải benchmark độc lập hay bảo đảm hiệu năng cho deployment khác. |
| Confluent Replicator | Connector dựa trên Kafka Connect, có thể dùng Connect cluster sẵn có. Sách mô tả nhiều topology, chuyển consumer offset và topic config, metric/REST/Control Center, cùng schema migration/translation. | Theo so sánh ở ấn bản này, Replicator không migrate ACL; offset translation qua timestamp interceptor chỉ dành cho Java client. Nó không dùng cách đặt tên local/remote topic của MM2, nhưng hỗ trợ aggregate topic và dùng provenance header để ngăn vòng lặp. Những khác biệt này gắn với phiên bản sản phẩm được sách mô tả. |
| Multi-Region Cluster (MRC) | Sản phẩm trong sách dùng replica đồng bộ và bất đồng bộ, gồm observer không tham gia ISR. Observer có thể phục vụ consumer mà không buộc producer `acks=all` chờ observer. Sách mô tả dùng rack ID để giữ đủ số replica tối thiểu ở mỗi vùng. Confluent Platform 6.1 bổ sung tự động thăng cấp observer theo tiêu chí cấu hình: khi số replica đồng bộ tụt dưới `min.insync.replicas`, observer đã bắt kịp được đưa vào ISR và chuyển sang replication đồng bộ. Điều này có thể ảnh hưởng throughput; theo mô tả của sách, cluster vẫn vận hành không mất dữ liệu khi một vùng lỗi, rồi hạ cấp observer của vùng đó sau khi vùng phục hồi. | Đây là mô hình gần với stretch cluster hơn mirror bất đồng bộ thông thường. Cơ chế thăng cấp observer, ngưỡng dưới 50 ms và tuyên bố về phục hồi không mất dữ liệu đều thuộc thiết kế Confluent Server trong bối cảnh sách; không suy rộng thành bảo đảm Kafka chung hay thông số hiện hành. |
| Cluster Linking | Sách giới thiệu Cluster Linking như tính năng preview trong Confluent Platform 6.0 và mô tả link một chiều từ cluster nguồn tới cluster đích. Leader của mirror partition ở đích lấy dữ liệu từ source leader; follower ở đích dùng cơ chế replication nội bộ Kafka. Quan hệ offset được giữ để client có thể chuyển mà không cần dịch offset. | Sách mô tả mirror topic ở đích là read-only và về mặt logic giống topic nguồn; consumer offset, ACL, topic config và partition được đồng bộ. Không có replication đồng bộ như MRC, và failover client cần thao tác thủ công cùng restart client. Cách triển khai tránh Connect cluster riêng, giảm việc nén/giải nén lại và chỉ chuyển dữ liệu một lần giữa các data center; sách nêu di chuyển cluster và chia sẻ topic là hai trường hợp sử dụng. Mọi chi tiết là snapshot của phiên bản sách. |

Các lựa chọn này giải quyết những bài toán khác nhau. MRC đặt hai vùng vào một cluster trải rộng với các yêu cầu mạng chặt; Cluster Linking tạo luồng một chiều giữa các cluster nhưng theo sách cần chuyển client thủ công; MM2 là hệ mirror chạy qua Kafka Connect; uReplicator và Brooklin đưa thêm control plane hoặc dịch vụ dùng chung. Tên sản phẩm tự nó không cho biết lựa chọn nào phù hợp.

Trước khi chọn, hãy trả lời: nguồn và đích là Kafka hay hệ khác; luồng một chiều hay nhiều chiều; consumer đích cần tiếp tục ở offset nào; ACL, topic config và schema nào cần chuyển; đường truyền có RTT và độ ổn định ra sao; và đội vận hành sẵn sàng sở hữu thêm thành phần nào. Sau đó kiểm tra tài liệu chính thức của đúng phiên bản. Nguyên lý về quyền ghi, loop prevention, offset và lag trong bài vẫn áp dụng; tên tính năng trong bảng không thay cho kiểm tra tương thích hiện tại.
## 43. Ví dụ: chuyển consumer sang vùng dự phòng

Giả sử partition 0 của <code>north.orders</code> có group <code>billing</code>, vị trí tiếp theo đã commit ở miền Bắc là 108. Checkpoint mới nhất tại miền Nam ánh xạ vị trí nguồn 104 sang vị trí đích 98. Đây là các vị trí giả định dùng để giải thích, không phải số đo từ log thật.

Trước khi chuyển, đội vận hành dừng hoặc fencing writer miền Bắc theo chính sách, kiểm tra partition đích và đọc checkpoint đã dịch. Consumer miền Nam bắt đầu từ vị trí đích tương ứng. Record nguồn sau vị trí 104 có thể bị đọc lại nếu đã xử lý ở miền Bắc hoặc đã tới miền Nam nhưng checkpoint chưa phản ánh. Nếu lấy vị trí 108 chỉ vì group nguồn đã commit tới đó, có thể bỏ qua record chưa xuất hiện ở đích.

Còn phải xác nhận flow bao gồm topic <code>orders</code> và group <code>billing</code>, topic remote có partition/config cần thiết, và ứng dụng được quyền đọc ở miền Nam. Checkpoint đúng cũng vô ích nếu filter loại topic hoặc group, group offset chưa sync, hay target chưa sẵn sàng.

Sau cutover, xác minh group tham gia đúng cluster, bắt đầu ở vị trí đã duyệt, xử lý record mới, lag giảm và chỉ một vùng được phép ghi. Nếu checkpoint quá cũ hoặc không ánh xạ được, nghiệp vụ phải quyết định replay hay skip; đừng chọn <code>latest</code> chỉ để dashboard xanh.

## 44. Đổi một điều kiện: checkpoint mới hơn

Giữ nguyên ví dụ nhưng giả sử checkpoint mới hơn ánh xạ vị trí nguồn 107 sang vị trí đích 101. Mốc này gây ít replay hơn checkpoint cũ 104→98; chênh lệch cho thấy mapping và replication đã tiến thêm.

Checkpoint mới chỉ hữu ích nếu record tương ứng đã tới đích, mapping còn hợp lệ với log hiện tại, topic/group nằm trong filter, và partition đích phục vụ được consumer. Nó không chứng minh mọi side effect ở miền Bắc đã commit, cũng không tạo transaction giữa hai cluster. Xác minh mapping, dữ liệu, cấu hình và quyền ở đích trước khi thu hẹp khoảng replay. Mirror tiến nhanh làm giảm phần chưa rõ, nhưng không biến sao chép bất đồng bộ thành RPO=0.

## 45. Tự kiểm tra: record có cùng offset ở hai cluster không?

Một record xuất hiện trong cả hai cluster có bảo đảm offset giống nhau không?

**Lời giải:** Không. Offset được cấp theo từng partition log tại từng cluster. Nếu hai log có cùng lịch sử và cách ghi giống nhau thì offset có thể trùng, nhưng MM2 phải ánh xạ giữa vị trí nguồn và đích vì các offset có thể lệch. Hãy nhận diện record bằng khóa/event ID và dùng checkpoint để dịch vị trí consumer; đừng dùng một con số offset như định danh toàn cục.

## Nguồn và phạm vi

Phần nguyên lý và các topology được diễn giải từ *Kafka: The Definitive Guide*, ấn bản thứ hai, chương 10, “Cross-Cluster Data Mirroring”, PDF vật lý trang 369–419. Các hình topology, offset và pipeline MM2 được kiểm tra ở trang 375, 377, 381, 385, 394 và 405.

Chi tiết hiện hành về triển khai nhiều data center, MM2, task/flow, topic và ACL sync, offset-sync/checkpoint, security và version boundary được đối chiếu với tài liệu chính thức [Kafka 4.4 Datacenters](https://kafka.apache.org/44/operations/datacenters/), [Geo-Replication](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/), [MirrorMaker 2 Configs](https://kafka.apache.org/44/configuration/mirrormaker-configs/), [Kafka Connect User Guide](https://kafka.apache.org/44/kafka-connect/user-guide/), [Kafka Connect Configs](https://kafka.apache.org/44/configuration/kafka-connect-configs/), [Producer Configs](https://kafka.apache.org/44/configuration/producer-configs/), [Consumer Configs](https://kafka.apache.org/44/configuration/consumer-configs/), [Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/), [Linux /proc/sys/net documentation](https://docs.kernel.org/admin-guide/sysctl/net.html), [Linux IP sysctl documentation](https://docs.kernel.org/networking/ip-sysctl.html), [Authorization and ACLs](https://kafka.apache.org/44/security/authorization-and-acls/), [Monitoring](https://kafka.apache.org/44/operations/monitoring/), [Upgrade Guide](https://kafka.apache.org/44/getting-started/upgrade/), [Basic Operations: rack-aware placement](https://kafka.apache.org/44/operations/basic-kafka-operations/), [Topic Configs](https://kafka.apache.org/44/configuration/topic-configs/) và [KRaft operations](https://kafka.apache.org/44/operations/kraft/). Datacenter và hướng dẫn geo-replication được đối chiếu lại ngày 2026-11-26 cho R0369. “Hai rưỡi data center”, lệnh reset offset theo thời gian và MirrorMaker đời đầu được giữ làm bối cảnh của sách, không phải hướng dẫn Kafka 4.4. Ví dụ là tình huống suy luận để học, không phải benchmark hoặc kết quả chạy trên cluster.

Ngày 2026-11-26, phần <code>auto.offset.reset</code>, reset group offset, <code>acks</code>, <code>min.insync.replicas</code> và quorum controller KRaft được kiểm tra lại cho R0385. Lệnh Kafka 4.4 yêu cầu consumer group không còn member hoạt động; dùng <code>--dry-run</code> để xem vị trí dự kiến trước khi thực thi. Các lựa chọn hiện hành gồm <code>--to-datetime</code> và <code>--by-duration</code>; chúng chọn điểm theo thời gian chứ không thay cho offset translation giữa hai cluster.

Ngày 2026-11-26, phần replication flow, topic/group filters, offset sync, ACL sync và bảo mật Kafka Connect được kiểm tra lại cho R0393 qua [Kafka 4.4 Geo-Replication](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/), [MirrorMaker 2 Configs](https://kafka.apache.org/44/configuration/mirrormaker-configs/) và [Kafka Connect Security Model](https://kafka.apache.org/44/security/security-model-connect/). Các hành vi về ACL cụ thể và <code>RemoteClusterUtils</code> được ghi là nội dung phiên bản sách; không xem như cam kết Kafka 4.4.

Ngày 2026-11-26, quyền MM2 ở nguồn/đích, cách triển khai Kafka Connect, vị trí chạy MM2, metric và lag, canary, xử lý lỗi cùng giới hạn của <code>acks</code>/<code>retries</code> được đối chiếu cho R0401 với tài liệu Kafka 4.4 về [Geo-Replication](https://kafka.apache.org/44/operations/geo-replication-cross-cluster-data-mirroring/), [MirrorMaker Configs](https://kafka.apache.org/44/configuration/mirrormaker-configs/), [Kafka Connect User Guide](https://kafka.apache.org/44/kafka-connect/user-guide/), [Kafka Connect Configs](https://kafka.apache.org/44/configuration/kafka-connect-configs/), [Monitoring](https://kafka.apache.org/44/operations/monitoring/), [Producer Configs](https://kafka.apache.org/44/configuration/producer-configs/) và [Authorization and ACLs](https://kafka.apache.org/44/security/authorization-and-acls/). Danh sách quyền và lời khuyên vận hành trong sách vẫn được trình bày theo ấn bản; cấu hình cần khớp phiên bản triển khai.

Ngày 2026-11-26, các cấu hình producer/consumer/broker và ý nghĩa Linux sysctl trong phần tuning được kiểm tra lại cho R0409 bằng [Kafka 4.4 Producer Configs](https://kafka.apache.org/44/configuration/producer-configs/), [Consumer Configs](https://kafka.apache.org/44/configuration/consumer-configs/), [Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/), tài liệu kernel về [/proc/sys/net](https://docs.kernel.org/admin-guide/sysctl/net.html) và [IP sysctl](https://docs.kernel.org/networking/ip-sysctl.html). Đặc tính của uReplicator, Brooklin, Confluent Replicator, MRC và Cluster Linking vẫn là ảnh chụp theo ấn bản sách; không suy ra trạng thái sản phẩm hiện tại.

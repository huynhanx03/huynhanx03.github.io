---
title: "Failure detection: heartbeat, SWIM, phi và gossip"
category: "Database"
description: "Theo dõi cách hệ phân tán phát hiện process có thể đã dừng, và vì sao kết quả luôn gắn với giả định mạng."
updated: 2026-10-27
translationKey: "database/distributed-failure-detection"
---

Giả sử node A gửi ping tới B. Không có phản hồi sau một giây. Ta biết B đã dừng chưa? Chưa: B có thể crash, nhưng cũng có thể B vẫn chạy trong lúc gói tin hoặc phản hồi bị trễ. Failure detector biến những quan sát không đầy đủ thành một phán đoán có thể sử dụng: node đang **suspect** hay được xem là còn sống.

Điều này tạo ra một đánh đổi. Nếu hệ thống phát hiện nhanh, nó có thể chuyển việc sớm nhưng dễ loại nhầm node còn khỏe. Nếu chờ lâu để giảm báo nhầm, thời gian khôi phục tăng. Trong mô hình bất đồng bộ, không có giới hạn trên đã biết cho độ trễ mạng, nên timeout không thể chứng minh crash.

## Completeness và accuracy

Một failure detector không nhìn trực tiếp vào “node đã chết chưa”; nó suy ra trạng thái từ các message và thời gian quan sát. Hai nhóm tiêu chí mô tả detector đang hứa điều gì:

| Tiêu chí | Câu hỏi | Cách hiểu |
| --- | --- | --- |
| **Completeness** | Process đã crash cuối cùng có bị phát hiện không? | Weak completeness yêu cầu ít nhất một process còn đúng nghi ngờ nó; strong completeness yêu cầu mọi process còn đúng cuối cùng đều nghi ngờ nó. |
| **Accuracy** | Process còn đúng có bị nghi nhầm không? | Strict accuracy không cho phép nghi nhầm process còn đúng; eventual accuracy cho phép sai lúc đầu nhưng yêu cầu sai lầm dừng lại sau một thời điểm ổn định. |
| **Efficiency** | Phát hiện mất bao lâu? | Ở đây là detection latency, không phải CPU hoặc số message. |

Một **false positive** là nghi process còn đúng đã lỗi; một **false negative** là chưa phát hiện process đã lỗi. Trong mô hình bất đồng bộ thuần túy, message có thể trễ không giới hạn. Do đó detector không thể vừa hứa completeness mạnh, vừa hứa accuracy tuyệt đối cho mọi execution: một process chậm và một process đã crash có thể tạo ra cùng một chuỗi quan sát. Timeout nhanh đổi lấy detection latency thấp hơn và nhiều suspicion sai hơn; chờ lâu giảm một số false positive nhưng kéo dài failover.

“Suspect” nên là nhận định có thể đảo ngược. Liveness là hệ thống cuối cùng tiến triển; safety ngăn quyết định sai như loại nhầm node rồi cho hai leader cùng ghi. Một detector giúp đưa ra quyết định liveness, nhưng protocol phía sau phải bảo vệ safety. Một số protocol vẫn có thể tiến triển khi detector mắc lỗi vô hạn lần nếu các giả định khác của protocol được đáp ứng; điều đó không làm từng suspicion trở thành sự thật.

## Ping, heartbeat và timeout

Với **ping**, A chủ động hỏi B rồi đợi acknowledgment. Với **heartbeat**, B chủ động gửi tín hiệu định kỳ. Cả hai có thể được triển khai bằng message request/response; điểm khác là ai khởi tạo lần kiểm tra.

Ví dụ, B gửi heartbeat mỗi 500 ms. A đánh dấu B là suspect nếu 1.5 giây không có heartbeat. Nếu một đợt GC pause kéo dài 1.7 giây, A sẽ nghi B chết dù B vẫn còn chạy. Tăng ngưỡng lên 5 giây giảm trường hợp này nhưng làm phát hiện crash chậm thêm. Một timeout cố định cũng không phản ánh được mạng vốn có nhịp trễ thay đổi theo tải.

Failure detector dựa trên deadline rất dễ triển khai: ghi thời điểm nhận heartbeat gần nhất và so với deadline. Khi quá hạn, gọi callback để cảnh báo hoặc bắt đầu failover. Callback không nên tự cấp quyền ghi cho leader mới nếu hệ thống chưa fencing quyền cũ.

## Ping gián tiếp và heartbeat được ủy quyền

Một lỗi có thể nằm trên đường A–B chứ không nằm ở B. Trong SWIM, **indirect probe** kiểm tra thêm đường đi: A thử ping B trực tiếp; nếu timeout, A nhờ một số peer ngẫu nhiên C, D ping B hộ. Peer nào nhận được phản hồi sẽ chuyển ACK về A. B có thể không reachable trực tiếp từ A nhưng vẫn reachable qua C.

Một vòng probe giản lược:

1. A gửi `PING(B)`.
2. Không nhận `ACK` trong deadline, A gửi `PING_REQ(B)` tới một vài peer.
3. C thử `PING(B)`; nếu B trả lời, C chuyển ACK gián tiếp về A.
4. Nếu các probe đều không thành công, A phát tán trạng thái `suspect(B)`, chứ chưa cần biến timeout đầu tiên thành membership removal.
5. SWIM giữ khoảng suspicion để B có cơ hội phản bác. Nếu B còn sống, nó có thể gửi thông báo `alive` với incarnation number mới hơn; nếu không có phản bác trong thời hạn, membership protocol có thể đánh dấu B failed và lan truyền cập nhật.

Đây là quan sát về reachability qua nhiều đường, không chứng minh process khỏe trong mọi mặt. Nhiều peer hơn tăng cơ hội tìm được đường tốt, nhưng cũng tăng message và thời gian chờ. SWIM còn dùng randomized probing để tránh mọi node phải liên tục broadcast heartbeat tới toàn nhóm.

| Thời điểm | Detector ở A | Đường database/client |
| --- | --- | --- |
| `t=0` | A gửi ping; B đang chậm vì probe response nằm trong queue. | B vẫn đang xử lý một số thao tác database qua worker/đường xử lý khác. |
| `t=1.5s` | Hết deadline, A chuyển B sang `suspect`. | Client khác vẫn có thể gửi UPDATE tới B và nhận COMMIT thành công qua đường riêng. |
| Sau timeout | A nhờ C ping B; B trả lời C; C chuyển ACK về A. | Request của client không tự phụ thuộc vào kết luận cục bộ của A. |
| Khi nhận ACK gián tiếp | A rút suspicion cục bộ hoặc chuyển B về reachable. | Nếu không có ACK gián tiếp, status có thể được gossip và B vẫn có thể phản bác bằng incarnation mới. |

```mermaid
sequenceDiagram
    participant A as A · detector
    participant B as B · database node
    participant C as C · peer
    participant U as Client khác
    A->>B: PING(B)
    Note over A,B: B đang chậm; probe response bị queue, đường client khác vẫn có thể chạy
    Note over A: Deadline hết · trạng thái cục bộ = suspect
    U->>B: UPDATE row
    B-->>U: COMMIT thành công
    A->>C: PING_REQ(B)
    C->>B: PING(B)
    B-->>C: ACK
    C-->>A: ACK gián tiếp từ B
    Note over A: Rút suspicion theo protocol; probe không quyết định commit của client
```

Ví dụ này cho thấy detector có thể nghi ngờ một node đang chậm trong khi một client khác vẫn ghi thành công. Nó không mâu thuẫn: detector chỉ quan sát probe và deadline của mình; database có thể còn đủ năng lực xử lý một số write qua worker hoặc đường xử lý khác.

## Phi-accrual: mức nghi ngờ thay cho một ngưỡng cứng

Timeout cố định nói: “quá 1.5 giây thì nghi ngờ”. Phi-accrual detector đưa ra **một mức suspicion liên tục**; ứng dụng tự chọn ngưỡng và hành động. Cách triển khai trong sách giữ cửa sổ có kích thước cố định của các khoảng giữa heartbeat, ước lượng mean/variance dưới một giả định phân phối (thường xấp xỉ normal), rồi hỏi: khoảng im lặng hiện tại dài đến mức nào so với những lần trước?

Một cách biểu diễn phổ biến là:

`φ(t) = -log10(P(T > t))`

Ở đây `T` là phân phối khoảng đến giữa các heartbeat, còn `t` là thời gian đã trôi qua từ heartbeat gần nhất. `P(T > t)` là xác suất đuôi: theo mẫu, heartbeat tiếp theo còn chưa đến sau thời gian `t`. Xác suất càng nhỏ thì φ càng cao. φ **không phải xác suất thật rằng process đã crash**; nó là thang đo mức độ bất thường của im lặng theo mô hình và dữ liệu detector quan sát.

Ví dụ minh họa, giả sử khoảng heartbeat gần normal với mean 0.5 giây và độ lệch chuẩn 0.1 giây. Đây là số giả định để hiểu công thức, không phải cấu hình khuyên dùng:

| Im lặng hiện tại `t` | Độ lệch so với mean | `P(T > t)` xấp xỉ | `φ(t)` xấp xỉ |
| ---: | ---: | ---: | ---: |
| 0.5 s | 0σ | 0.5 | 0.30 |
| 0.8 s | 3σ | 0.00135 | 2.87 |
| 0.9 s | 4σ | 0.000032 | 4.50 |

Nếu ứng dụng chọn ngưỡng φ=4, mẫu giả định này chỉ cho thấy vì sao 0.9 giây im lặng đáng ngờ hơn 0.5 giây; nó **không chứng minh** process chết. Nếu delay có đuôi dài, workload đổi đột ngột, cửa sổ quá ngắn hoặc phân phối không giống dữ liệu, phép ước lượng có thể sai. Ngưỡng lớn thường giảm báo nhầm nhưng làm phản ứng chậm hơn.

Có thể tách thành ba phần: **monitoring** thu thập heartbeat/response times; **interpretation** tạo mức suspicion; **action** quyết định cảnh báo, giảm tải hay bắt đầu protocol phục hồi. Cùng một φ có thể phù hợp cho dashboard nhưng chưa đủ điều kiện loại node khỏi quorum. Tách phần diễn giải khỏi đo đạc giúp policy phản ánh hậu quả của từng hành động.

## Heartbeat không dùng timeout

Chương sách cũng mô tả một hướng nghiên cứu timeout-free: process lan truyền heartbeat cùng đường đi và bộ đếm qua các fair links. Một fair link bảo đảm rằng nếu message được gửi qua nó vô hạn lần thì vô hạn message cuối cùng cũng tới nơi. Với giả định mọi cặp process khỏe có một fair path nối nhau và mỗi process biết toàn bộ membership, bộ đếm tương đối có thể cho biết tiến triển ngay cả khi một kết nối trực tiếp bị lỗi.

Một heartbeat mang ID duy nhất và danh sách các process mà nó đã đi qua. Khi nhận heartbeat chưa thấy, process tăng counter cho các process có trong đường đi, thêm ID của mình rồi chuyển tiếp tới các neighbor chưa xuất hiện trong path. Khi path đã bao gồm toàn bộ membership, heartbeat đó không cần tiếp tục lan. ID giúp node loại message lặp; path cho biết các process nào đã góp phần chuyển thông tin.

Ví dụ, A không gửi trực tiếp được tới C nhưng cả A–B và B–C là fair link. Heartbeat đi theo A–B–C vẫn có thể lan qua nhóm và mang theo counter/path để node cập nhật tiến triển quan sát được; lỗi link A–C không đồng nghĩa C đã dừng. Cơ chế này không đặt deadline để kết luận suspect. Nó dựa vào giả định fair path và vào so sánh counter tích lũy giữa process, nên khi một process thật sự dừng, tiến triển của nó cuối cùng sẽ khác các process còn hoạt động.

Đổi lại, giả định này mạnh: membership đầy đủ, đường truyền công bằng và thông tin heartbeat được lan truyền đủ để so sánh. Ý nghĩa của ví dụ là “không dùng đồng hồ” không làm bài toán biến mất; nó thay timeout bằng giả định về đường truyền, topology và tiến triển. Phương án này hữu ích để hiểu các mô hình hệ thống, không nên bê nguyên vào một cluster có membership động mà không kiểm tra giả định.

## Gossip: nhiều góc nhìn cùng đóng góp

SWIM tách hai công việc vốn hay bị gộp: **phát hiện** process không phản hồi và **lan truyền** thay đổi membership. Detector dùng randomized probing; trạng thái `suspect`, `alive` hoặc `failed` được piggyback lên ping/ACK rồi lan kiểu infection/gossip. SWIM chủ ý cho phép membership list ở các node chưa giống nhau tại cùng một thời điểm; đó là membership weakly consistent.

Trong mô hình sách trình bày, mỗi node trao đổi trạng thái với peer ngẫu nhiên theo chu kỳ. Mức trao đổi bị chặn để không phải gửi cả bảng tới toàn cụm ở mọi vòng. Đổi lại, cập nhật không xuất hiện cùng lúc ở mọi nơi, cần thời gian để hội tụ và tạo traffic nền. Kết quả cụ thể phụ thuộc kích thước nhóm, chu kỳ, số peer được probe, giới hạn gossip, packet loss và cách xử lý suspicion; con số tải hay detection time của paper không phải bảo đảm giống nhau ở mọi cấu hình.

Mỗi node giữ bảng trạng thái như heartbeat/incarnation counter và thời điểm cập nhật cuối. Theo chu kỳ, node tăng counter của mình, chọn peer để trao đổi một phần bảng và hợp nhất state nhận được. Nếu counter của B không tiến triển theo timeout policy, các node có thể dần đánh dấu B suspect; một thông tin mới hơn có thể bác bỏ báo cáo cũ.

Giả sử A không liên lạc được trực tiếp với C nhưng B vẫn nhận heartbeat của C. B có thể lan state mới của C sang A. A không nên kết luận C đã chết chỉ từ link A–C. Incarnation number hoặc sequence number giúp nhận ra báo cáo cũ và cho process còn sống cơ hội refute suspicion. Tuy vậy, các peer có thể tạm thời giữ view khác nhau; gossip là cách dissemination, không phải một quyết định đồng thuận tức thời.

Gossip tránh broadcast toàn cụm ở mọi nhịp nhưng không miễn phí: cập nhật hội tụ dần và mạng tải cao có thể làm nhiều heartbeat trễ cùng lúc. Paper gốc SWIM tách failure detection khỏi dissemination membership và mô tả membership weakly consistent; đừng diễn giải tốc độ hội tụ trong một thí nghiệm thành bảo đảm bền vững cho mọi cluster.

## Lan truyền lỗi bằng sự im lặng: FUSE

Một thiết kế khác trong sách là FUSE. Thay vì gửi thông báo lỗi đến mọi process, các process được tổ chức thành nhóm và dùng khả năng trả lời ping để lan truyền sự cố. Nếu A không thể nhận câu trả lời từ B, A cũng ngừng trả lời ping mà các thành viên khác gửi tới A. Sau đó họ tiếp tục quan sát sự im lặng và lan trạng thái nhóm.

Cách làm này biến lỗi riêng lẻ thành tín hiệu nhóm mà các thành viên cuối cùng có thể cùng quan sát, kể cả khi thông báo trực tiếp khó đi qua một partition. Nhưng một link hỏng cũng có thể khởi phát phản ứng dây chuyền như thể cả nhóm có vấn đề. “Tất cả cùng biết” có giá phải trả là nhiều thành viên có thể bị loại khỏi dịch vụ. Nó chỉ hợp khi ứng dụng định nghĩa group failure theo đúng cách đó và chấp nhận đánh đổi khả dụng.

## Detector output không phải authoritative membership

Failure detector thường trả về quan sát cục bộ: `alive`, mức φ, hoặc `suspect(B)` theo góc nhìn của node A. Một peer khác có thể chưa thấy cùng điều đó. SWIM gossip giúp dissemination và eventual convergence theo giả định của protocol, nhưng membership list của SWIM vẫn weakly consistent; nó không tự biến thành một voter configuration thống nhất cho consensus.

Với database dùng membership để quyết định quorum, thay đổi tập voter phải đi qua protocol cấu hình riêng có quy tắc commit và chuyển đổi an toàn. Detector có thể gợi ý “hãy bắt đầu xem xét B”, nhưng không nên tự loại B khỏi quorum hoặc tự cấp quyền ghi cho node khác. Consensus/replicated-log protocol quyết định entry nào commit; nơi nhận ghi cần kiểm tra term/epoch hoặc fencing token nếu node cũ còn có thể gửi request.

Các thuật toán trong chương giả định process không cố ý nói dối về mình hoặc neighbor; chúng không phải detector chống Byzantine. Tách `alive`, `suspect`, `failed` cũng giúp tránh biến một timeout thành xóa member ngay. Trong SWIM, node có thể refute suspicion bằng incarnation number mới hơn; nếu state cũ còn bị gossip, protocol cần phiên bản mới để state hợp nhất theo quy tắc rõ ràng.

Hãy quan sát heartbeat intervals, timeout/φ, số suspicion bị bác bỏ, thời gian dissemination membership, số lần thay leader và thời gian failover. Chỉ nhìn số node “up” sẽ che mất trường hợp các detector bất đồng hoặc cluster flapping do mạng chậm.

*Database Internals*, Ch.9 PDF pp.314–326, giải thích failure detectors, ping/heartbeat, timeout-free counters, outsourced heartbeat/SWIM, φ-accrual, gossip và FUSE. Xem thêm [paper SWIM gốc](https://www.cs.cornell.edu/projects/Quicksilver/public_pdfs/SWIM.pdf) và [paper φ-accrual](https://dspace.jaist.ac.jp/dspace/bitstream/10119/4784/1/IS-RR-2004-010.pdf).

## Tự kiểm tra

**A timeout đủ để kết luận process đã crash chưa?** Chưa. Trong mạng bất đồng bộ, process sống nhưng chậm có thể tạo cùng quan sát như process đã dừng.

**Bị suspect có đồng nghĩa bị loại khỏi voter set không?** Không. Detector đưa ra quan sát cục bộ; membership dissemination có thể weakly consistent, còn thay đổi voter set cần protocol cấu hình có quy tắc an toàn.

**Nếu tăng ngưỡng φ, điều gì thường đổi?** Detector đợi khoảng im lặng dài hơn trước khi phát mức nghi ngờ cao; điều này thường giảm báo nhầm nhưng làm phản ứng crash chậm.

**Vì sao client vẫn có thể ghi thành công khi một detector suspect node đó?** Detector có thể quan sát một đường mạng chậm trong khi đường client/database khác vẫn hoạt động. Suspicion không tự hủy transaction hay chứng minh node không thể phục vụ write.

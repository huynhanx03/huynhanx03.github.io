---
title: "Leader election: Bully, Invitation và Ring"
category: "Database"
description: "Theo từng bước các thuật toán bầu leader trong Database Internals và hiểu giới hạn khi mạng bị chia cắt."
updated: 2026-10-27
translationKey: "database/distributed-leader-election"
---

Giả sử cụm có các process mang ID từ 1 đến 6 và process 6 đang làm leader. Khi 6 ngừng phản hồi, một thành viên cần khởi động vòng bầu mới. Nhưng “không phản hồi” chỉ là suspicion từ failure detector. Các thuật toán dưới đây mô tả cách nhóm process chọn và thông báo leader theo membership mà chúng đang thấy; chúng không tự giải quyết được chuyện hai nhóm bị partition cùng bầu riêng.

## Trước khi bầu: leader khác distributed lock

Leader có vai trò điều phối được nhiều thành viên biết đến và thường giữ vai trò cho tới khi lỗi hoặc bị thay thế. Distributed lock cấp quyền vào một vùng tới hạn; những process khác không nhất thiết phải biết ai đang giữ lock, miễn là quyền được thu hồi để hệ thống tiếp tục.

Một hệ thống leader có thể giảm trao đổi peer-to-peer nhưng tạo bottleneck. Có thể chia dữ liệu thành nhiều replica set, mỗi set có leader riêng. Dù vậy, một cuộc bầu thành công theo góc nhìn cục bộ chưa chứng minh chỉ có một leader trên toàn cụm.

## Bully: process có rank cao nhất thắng

Bully giả định mỗi process có ID duy nhất và các process có thể gửi message tới process có ID cao hơn hoặc thấp hơn. Process phát hiện leader không phản hồi gửi `ELECTION` tới các process có ID cao hơn nó.

Theo ví dụ 1–6, leader 6 dừng và process 3 khởi tạo:

1. Process 3 gửi `ELECTION` tới 4, 5 và 6.
2. Process 4 và 5 trả `ALIVE`; process 6 không trả lời.
3. Process 3 không tự xưng leader vì đã có process cao hơn đang sống. Nó chuyển quyền khởi động vòng tiếp theo cho process cao nhất đã phản hồi là 5.
4. Process 5 hỏi các process cao hơn nó. Không ai phản hồi, nên 5 thông báo `COORDINATOR` cho các process thấp hơn.

Nếu process 5 cũng chết giữa các bước, 4 có thể tiếp tục cuộc bầu. Một process có ID thấp có thể tạo nhiều message khi phải lần lượt đánh thức các process cao hơn. Nhiều process cùng phát hiện timeout cũng có thể bắt đầu election đồng thời; các vòng chồng lấp cần bỏ qua thông báo cũ và cuối cùng hội tụ theo rank nếu membership và kết nối thỏa giả định.

Rank cao không đồng nghĩa với node có chất lượng vận hành tốt. Nếu node rank cao nhất liên tục chậm hoặc crash ngay sau khi được chọn, Bully có thể liên tục bầu lại node đó; cả cụm bị mắc trong vòng election. Sách nêu việc phân phối thêm host-quality metrics như một cách cải thiện lựa chọn, nhưng metrics đó cũng cần được cập nhật và so sánh theo một membership view phù hợp.

Biến thể **next-in-line** lưu trước danh sách dự phòng, chẳng hạn leader 6 ghi `{5, 4}`. Khi 6 mất, process 3 hỏi 5 trước; nếu 5 còn sống, nó có thể công bố mình nhanh hơn một vòng Bully đầy đủ. Danh sách chỉ giúp khi còn đúng: nếu 5 đã chết hoặc node có trạng thái mới hơn, cần chuyển tiếp và xác minh epoch để không công bố leader cũ.

Một tối ưu **candidate/ordinary** chỉ cho một tập candidate được trở thành leader. Process ordinary phát hiện lỗi hỏi các candidate, chọn candidate cao nhất còn sống rồi thông báo kết quả. Tiebreaker `δ` có thể trì hoãn process theo rank để giảm nhiều process cùng khởi động, với giả định độ trễ được chọn hợp lý so với thời gian message. Tối ưu này giảm số bên cạnh tranh; nó vẫn cần xử lý timeout và membership không đồng nhất.

## Invitation: hợp nhất các nhóm

Invitation bắt đầu từ nhiều nhóm nhỏ, mỗi nhóm có một leader. Leader gửi lời mời process bên ngoài nhóm tham gia. Nếu lời mời tới một leader khác, hai nhóm trao đổi thông tin và hợp nhất; thành viên được thông báo leader của nhóm lớn hơn hoặc leader được chọn theo quy tắc của hệ thống.

Ví dụ, nhóm `{1,2}` do 1 dẫn và nhóm `{3,4}` do 3 dẫn. Leader 1 liên hệ 3; hai nhóm hợp thành `{1,2,3,4}` và các thành viên nhóm 3 được cập nhật leader mới. Cách này xây nhóm dần, không phải chạy lại một election toàn cục từ đầu mỗi khi hai nhóm gặp nhau. Chọn leader của nhóm lớn hơn có thể giảm số thông báo vì chỉ nhóm nhỏ cần cập nhật.

Nhiều leader cùng tồn tại là trạng thái bình thường trong lúc các nhóm chưa hợp nhất. Nếu partition kéo dài, chúng có thể tiếp tục điều phối riêng. Khi kết nối trở lại, merge cần quy tắc xử lý công việc đã nhận dưới hai leader; thông báo đổi tên leader không thể tự hoàn tác các ghi xung đột.

## Ring: đi hết vòng rồi công bố kết quả

Trong ring election, mỗi process biết predecessor và successor. Process khởi động bầu chọn gửi message cho successor. Nếu successor không phản hồi, nó bỏ qua node đó và thử node tiếp theo. Mỗi node sống thêm ID của mình vào tập đã đi qua rồi chuyển message tiếp.

Ví dụ ring `[1 → 2 → 3 → 4 → 5 → 6 → 1]`, 6 đã hỏng và 3 bắt đầu. Message đi qua 4, 5; 5 không gọi được 6 nên chuyển tới 1; rồi 1 và 2 chuyển tiếp. Khi message quay lại 3, tập node đã thấy là `{1,2,3,4,5}`. Node có rank cao nhất là 5, vì vậy 3 bắt đầu một lượt thông báo leader 5 quanh vòng.

Có thể chỉ mang giá trị lớn nhất đã thấy thay vì cả tập ID để giảm kích thước message. Vì phép `max` có tính kết hợp và giao hoán, mỗi bước chỉ cần giữ ID cao nhất; sau khi xác định winner, vẫn cần lan thông báo kết quả. Một vòng election mất tỷ lệ với số node trong ring; lượt thông báo tạo thêm một vòng. Link hỏng hoặc membership thay đổi có thể làm traversal không khép vòng nếu topology không được sửa đúng.

## Split brain: mỗi partition có thể bầu theo view riêng

Xét cụm sáu node, leader hiện tại là node 6. Mạng bị chia thành hai nhóm: `{1,2,3}` và `{4,5,6}`. Node 6 vẫn chạy và trao đổi được với 4, 5, nhưng nhóm `{1,2,3}` không nhận được heartbeat từ 6. Nếu process 3 khởi động Bully trong nhóm trái, nó hỏi các ID lớn hơn; các message sang 4, 5, 6 không tới. Theo view cục bộ, không có node rank cao hơn trả lời nên 3 có thể công bố mình là coordinator. Trong khi đó, 6 vẫn là leader theo view của nhóm phải.

| Thời điểm | Nhóm `{1,2,3}` | Nhóm `{4,5,6}` |
| --- | --- | --- |
| Trước partition | Biết leader là 6. | Node 6 đang làm leader. |
| Mạng bị chia | Timeout của 6; các election message tới ID 4–6 không qua được partition. | 6 vẫn phản hồi cho 4 và 5. |
| Mỗi nhóm tiếp tục | 3 có thể thắng election trong nhóm trái vì là rank cao nhất còn reachable ở đó. | 6 tiếp tục làm leader cho nhóm phải. |
| Mạng nối lại | Hai phía có thể nhận thông báo leader khác nhau và có lịch sử ghi riêng. | Rank đơn thuần không cho biết phải giữ hay hủy write nào. |

```mermaid
sequenceDiagram
    participant P3 as P3 · nhóm trái
    participant P4 as P4
    participant P5 as P5
    participant P6 as P6 · leader cũ
    Note over P3,P4: Partition ngăn nhóm {1,2,3} liên lạc với {4,5,6}
    P3->>P4: ELECTION (message không qua partition)
    P3->>P5: ELECTION (message không qua partition)
    P3->>P6: ELECTION (message không qua partition)
    Note over P3: Không nhận phản hồi cao hơn · 3 công bố coordinator cục bộ
    Note over P6: 6 vẫn phản hồi trong nhóm phải và tiếp tục leader cục bộ
    Note over P3,P6: Khi mạng nối lại, thuật toán rank không tự hợp nhất replicated logs
```

Bully, Ring và các biến thể theo rank không có quy tắc quorum chung để ngăn tình huống này. Invitation cho nhiều nhóm có leader theo thiết kế; khi partition kéo dài, chúng có thể tiếp tục hoạt động riêng và chỉ merge sau đó. Các thuật toán nhập môn hữu ích để hiểu luồng election và chi phí message, nhưng không tự giữ safety cho database log khi hai nhóm cùng nhận write.

Một node cũ cũng có thể khởi động lại hoặc thoát pause mà chưa biết nó đã mất quyền. Trong các giao thức quorum như Raft, term tăng dần giúp node nhận ra authority cũ; với storage/resource bên ngoài, cần fencing token được resource kiểm tra tại mỗi lần ghi. Chỉ nói “node này leader” hoặc gửi `COORDINATOR` không khiến storage tự từ chối request cũ.

Khi network hồi phục, hai phía cần một protocol xử lý lịch sử khác nhau: giữ log nào, bỏ entry chưa commit nào, và ai có quyền tiếp tục. Rank hay topology không trả lời được các câu hỏi đó.

## Bầu được leader chưa có nghĩa log database an toàn

Election tạo cơ hội **liveness**: sau khi leader cũ không còn reachable, các thành viên có thể chọn coordinator khác để tiến triển. Nhưng trong database, leader mới còn phải đủ điều kiện giữ các entry đã commit. Bully/Ring chọn theo rank/topology; chúng không đọc hoặc kiểm tra replicated log trước khi chọn winner.

Trong Raft, việc trở thành leader gắn với term, vote và độ mới của log. Candidate gửi `RequestVote` cùng term và thông tin entry cuối của nó. Mỗi server chỉ bỏ một phiếu trong một term; voter chỉ cấp phiếu nếu candidate chưa ở term cũ hơn và log của candidate ít nhất up-to-date bằng log của voter. Nếu term cuối khác nhau, term mới hơn quyết định; nếu cùng term, log dài hơn được xem là mới hơn. Quorum intersection cùng quy tắc này giữ lại các entry đã commit. Không thể thay điều kiện đó bằng “ID cao nhất thắng”.

Ví dụ năm replica: entry `x=8` đã commit trên quorum trước khi leader hỏng. Một node khác có ID cao hơn nhưng thiếu entry đó không thể chỉ dựa vào rank để tiếp tục database an toàn. Raft từ chối phiếu nếu log candidate không đủ mới; các rule replicate/commit sau election tiếp tục giới hạn quyết định mới. Một leader được bầu cũng chưa làm mọi write mới tự động commit. Trong Raft, entry thuộc term hiện tại có thể được leader đánh dấu commit khi đã replicate tới majority; entry từ term cũ không tự động thành committed chỉ vì nó xuất hiện trên majority, mà được xác nhận theo commit rule khi một entry thuộc term hiện tại được commit.

| Cơ chế | Chọn/nhận diện leader bằng gì? | Bảo vệ committed log bằng gì? |
| --- | --- | --- |
| Bully / Ring | Rank trong membership/topology mà process thấy. | Không có log-eligibility rule chung; partition có thể tạo nhiều leader. |
| Invitation | Nhóm hiện tại và quy tắc merge. | Nhiều leader có thể cùng tồn tại; cần protocol riêng để giải quyết lịch sử. |
| Raft | Term, tối đa một phiếu mỗi server mỗi term, majority. | Chỉ cấp phiếu cho candidate đủ mới; append/commit theo quy tắc log và quorum. |
| Paxos/Multi-Paxos | Ballot và quorum của acceptors; proposer/leader có thể thay đổi. | Quorum intersection và quy tắc mang theo giá trị đã accepted/chosen; không chỉ chọn ID. |

Paxos cũng có thể có các proposer cạnh tranh. Một proposer thắng ở một góc nhìn cục bộ chưa đủ; ballot và quorum buộc protocol bảo tồn giá trị đã accepted khi chọn giá trị tiếp theo. Vì thế “election identity” là một phần của consensus protocol, chứ một thuật toán rank độc lập không thể thay thế consensus cho log.

Trong các protocol consensus, node có thể phát hiện term cao hơn và hạ vai trò cũ. Raft cần giữ safety ngay cả khi node phát hiện term mới muộn; timeout/election ảnh hưởng lúc nào cụm có leader và có thể tiến triển, còn quorum/log rules giới hạn điều gì được commit. Với tài nguyên bên ngoài replicated log, fencing ở nơi nhận ghi là lớp kiểm tra thêm để request cũ không vượt qua.

Một **stable leader election** dùng rounds và failure detector theo timeout để giữ cùng leader khi process còn chạy và reachable. “Reachable” quan trọng: mạng chậm có thể làm một nhóm nghi leader dù nhóm khác vẫn thấy nó. Cơ chế stable có thể giảm đổi leader khi assumptions đúng, nhưng timeout không phải bằng chứng crash và không thay quorum, log eligibility hay fencing.

## Chọn mô hình nào để học hoặc triển khai?

| Cách bầu | Hợp khi | Chi phí hoặc rủi ro nổi bật |
| --- | --- | --- |
| Bully | Membership tương đối ổn định, ID/rank rõ và có thể liên lạc trực tiếp | Nhiều message khi nhiều node tranh bầu; rank không thay thế quorum |
| Next-in-line | Có danh sách dự phòng được cập nhật cùng leader | Candidate trong danh sách có thể đã chết hoặc stale |
| Candidate/ordinary | Muốn giới hạn số process được quyền thắng | Candidate set và tiebreaker cũng cần membership thống nhất |
| Invitation | Muốn ghép các nhóm đang tồn tại dần | Có thể có nhiều leader trước khi merge; cần xử lý xung đột khi nhập nhóm |
| Ring | Topology vòng đã biết và có thể bỏ qua node không phản hồi | Election và thông báo đi qua vòng; partition có thể tạo nhiều winner |

Trong hệ thống thực tế, ưu tiên dùng election nằm trong một consensus protocol đã xác định safety properties. Các thuật toán kinh điển vẫn hữu ích để hiểu chi phí message, vai trò của rank, topology và sự khác nhau giữa chọn người điều phối với bảo đảm duy nhất.

## Tự kiểm tra

**Trong Bully, vì sao process 3 không tự công bố leader khi node 6 timeout?** Vì process rank cao hơn có thể còn sống; trong ví dụ, 4 và 5 trả lời nên 3 chuyển vòng bầu cho process cao nhất đã phản hồi.

**Partition `{1,2,3}` và `{4,5,6}` có thể tạo ra điều gì?** Nhóm trái có thể chọn 3 vì không thấy node cao hơn; nhóm phải vẫn có thể tiếp tục với leader 6. Cả hai election đều phản ánh membership cục bộ.

**Một node rank cao nhưng thiếu committed entry có nên làm leader database không?** Không thể chỉ căn cứ rank. Consensus protocol như Raft kiểm tra term/log freshness khi bỏ phiếu và chỉ commit entry theo rule replicate/quorum.

**Ring làm gì sau khi chọn winner?** Lan thông báo winner quanh vòng; traversal tìm rank cao nhất và vòng thông báo là hai bước logic khác nhau.

**Sau khi partition merge, thông báo `COORDINATOR` có hòa giải được hai log không?** Không. Cần consensus/replication rules xác định history hợp lệ và fencing ngăn authority cũ ghi tiếp.

*Database Internals*, Ch.10 PDF pp.327–339 và Ch.14 (Raft) PDF pp.468–471. Xem thêm [bài báo Raft gốc](https://raft.github.io/raft.pdf); thuật toán rank/group election và quorum/log-eligibility thuộc hai lớp khác nhau.

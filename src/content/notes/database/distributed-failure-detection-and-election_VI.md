---
title: "Từ nghi ngờ node đến quyền ghi an toàn"
category: "Database"
description: "Phân biệt phát hiện lỗi, bầu leader và quyết định commit để hiểu một cụm database chuyển quyền điều phối an toàn ra sao."
updated: 2026-10-27
translationKey: "database/distributed-failure-detection-and-election"
---

Hãy tưởng tượng một cụm có năm node. A đang là leader ở term 7 và đã commit một lệnh vào log. Sau đó mạng bị chia: A chỉ còn liên lạc được với chính nó, còn B, C, D và E vẫn liên lạc được với nhau. Khi B không nhận heartbeat từ A đúng hạn, B có thể nghi A đã lỗi. Nhưng timeout chỉ nói rằng **B chưa nhận được phản hồi**; A có thể đã tắt, bị chậm hoặc chỉ bị cô lập trên mạng.

Từ đây có ba câu hỏi khác nhau: node nào đang đáng nghi, ai sẽ điều phối các node còn lại, và lệnh nào đã được cả cụm chấp nhận? Gộp cả ba thành một câu “leader đã chết nên node khác lên thay” dễ tạo split brain hoặc làm mất dữ liệu đã commit.

## Ba quyết định không thể thay thế nhau

| Cơ chế | Nó trả lời | Điều nó chưa chứng minh |
| --- | --- | --- |
| **Failure detector** | Node có phản hồi theo nhịp và ngưỡng mà cụm đang dùng không? | Node thật sự đã crash hay mọi node khác đều đồng ý loại nó |
| **Leader election** | Process nào được chọn để điều phối một nhóm theo góc nhìn của protocol? | Mọi nơi chỉ có một leader hợp lệ, log của leader đủ mới, hay write mới đã commit |
| **Consensus/replicated-log protocol** | Các node chấp nhận quyết định hoặc entry nào, và theo thứ tự nào? | Hệ thống vẫn tiến triển khi không đủ quorum |
| **Atomic commit của transaction** | Các shard tham gia cùng commit hay cùng abort một transaction? | Ai là leader, hoặc log nào được replicate |
| **Fencing ở nơi nhận ghi** | Request mang quyền cũ có bị từ chối không? | Token an toàn nếu storage hoặc tài nguyên được bảo vệ không kiểm tra nó |

Một **ping** là lời hỏi “bạn còn đó không?”; **heartbeat** là tín hiệu định kỳ do node tự gửi. Khi không thấy phản hồi trước timeout, detector thường chuyển node sang trạng thái `suspect`. Từ “suspect” quan trọng: mạng bất đồng bộ không có giới hạn trễ trên đã biết, nên một message chậm và một process đã dừng có thể trông giống nhau.

Timeout ngắn giúp phản ứng nhanh nhưng dễ nghi nhầm node còn sống. Timeout dài giảm báo nhầm nhưng làm failover chậm. Quá vội chuyển tải khỏi một node chỉ đang quá tải còn có thể dồn thêm việc lên những node khác, làm hàng đợi dài hơn và tạo lỗi dây chuyền. Vì thế suspicion nên là thông tin đầu vào cho protocol; bản thân timeout không nên tự cấp quyền ghi cho leader mới.

## Election chọn người điều phối, không tự commit dữ liệu

Leader giúp giảm số lượt trao đổi giữa mọi node: thay vì tất cả cùng điều phối từng thao tác, một node đứng ra nhận request, sắp thứ tự công việc hoặc quản lý một replica set. Đổi lại, leader có thể thành điểm nghẽn và cần được thay khi mất liên lạc. Một database lớn cũng có thể có leader riêng cho từng shard, thay vì một leader cho cả hệ thống.

Các thuật toán nhập môn như **Bully** hoặc **Ring** minh họa cách membership, thứ hạng và thông điệp tạo ra người thắng. Chúng hữu ích để hiểu luồng election, nhưng một phân vùng mạng có thể làm hai nhóm cùng chọn người thắng theo góc nhìn riêng. Việc node B “thắng” trong nhóm B–E không làm A biết rằng nó đã mất vai trò.

Một distributed lock giải quyết câu hỏi khác: process nào đang được phép dùng một tài nguyên độc quyền? Những process khác có thể chỉ cần biết lock đang được giữ hay đã được nhả. Leader thì phải được biết đến bởi các thành viên cần gửi việc cho nó. Cả hai đều phải xử lý process bị pause hoặc mất liên lạc; không thể suy ra quyền sở hữu hiện tại chỉ từ việc một node vẫn nghĩ mình đang giữ quyền.

## Một term mới cần quorum và log đủ mới

**Consensus** là để các node đi đến cùng một quyết định. Chọn node nào làm leader có thể là một quyết định như vậy; chấp nhận nhiều lệnh theo cùng thứ tự trong replicated log là một chuỗi quyết định. Protocol như Raft/Paxos thêm quy tắc giữ các quyết định cũ khi node lỗi hoặc có nhiều candidate. Một election chỉ dựa trên thứ hạng không tự có những quy tắc đó.

Protocol như **Raft** gắn election với những điều kiện chặt hơn thuật toán chọn ID cao nhất. Term là số thế hệ tăng dần do protocol quản lý; nó không phải timestamp và không dựa vào đồng hồ wall-clock để xác định leader nào mới hơn. Khi B nghi A đã mất liên lạc, B có thể trở thành candidate ở term 8 và xin phiếu. Trong Raft, một node chỉ bỏ phiếu cho tối đa một candidate trong mỗi term, và candidate cần đa số thành viên.

Chỉ có đa số phiếu vẫn chưa đủ: candidate phải có log đủ mới theo luật của Raft. Request vote mang thông tin về term và mục log cuối; follower từ chối candidate có log cũ hơn log của nó. Đây là cách protocol bảo vệ các entry đã commit khỏi một leader mới thiếu dữ liệu. Chi tiết so sánh log và xử lý từng term thuộc bài về consensus/Raft; không áp luật cụ thể của Raft cho Bully, Ring hay mọi kiểu election khác.

Với ví dụ năm node, giả sử lệnh đã commit nằm trên A, B và C. Khi A bị cô lập, B có thể xin phiếu từ C và D: B tự bỏ phiếu cho mình, C biết entry đó, còn D có thể bỏ phiếu nếu log B đủ mới. Ba phiếu tạo quorum. Nếu B sau đó ghi lệnh mới, leader phải replicate theo protocol và chỉ báo commit khi đạt điều kiện quorum tương ứng. Election chọn coordinator; **quy tắc replicate và commit** mới xác định dữ liệu nào được coi là đã chấp nhận.

Commit một entry trong replicated log cũng không đồng nghĩa một transaction nhiều shard đã commit nguyên tử. Transaction phân tán cần câu trả lời riêng: mọi participant phải cùng commit hay cùng abort. Bài về transaction phân tán sẽ so sánh atomic commit với replication consensus.

Nếu nhóm còn liên lạc không đủ quorum, protocol dựa trên quorum thường phải ngừng commit write mới. Điều đó làm giảm khả năng phục vụ để giữ an toàn. Hai quorum đa số trong cùng một membership phải có ít nhất một node chung. Nhưng tính giao nhau chỉ là điều kiện nền: protocol còn phải quy định node đó được bỏ phiếu ra sao và log/term cũ ràng buộc quyết định mới thế nào. Các node vẫn có thể tạm thời mang nhận định cũ hoặc mới khác nhau.

## Epoch chỉ chặn leader cũ khi quyền được kiểm tra

Sau khi term 8 được chấp nhận, message từ term 7 bị các thành viên đã biết term mới từ chối theo luật của protocol. Khi A kết nối lại, nó phải học term mới, thôi làm leader cũ và đồng bộ log theo giao thức. A có thể vẫn chạy và vẫn “tin” rằng mình là leader trong lúc bị cô lập; điều quan trọng là nó không thể commit write như thể vẫn có quorum.

Nếu leader dùng một tài nguyên bên ngoài replicated log — chẳng hạn một storage service khác — term trong message không tự bảo vệ tài nguyên đó. Tài nguyên phải kiểm tra **fencing token** tăng đơn điệu và từ chối token cũ sau khi đã chấp nhận token mới. Nếu nơi nhận ghi không kiểm tra token, process cũ đã tỉnh lại sau một khoảng pause vẫn có thể gửi write bằng quyền hết hạn. Bài về lease và fencing sẽ đi sâu vào tình huống này.

## Theo dõi đúng ranh giới

```mermaid
sequenceDiagram
    participant A as A · leader term 7
    participant B as B · candidate term 8
    participant C as C · follower
    participant D as D · follower
    Note over A,D: Mạng chia: A cô lập; B, C, D, E còn liên lạc được
    B->>B: Timeout hết · chuyển A sang suspect
    B->>C: RequestVote(term 8, log cuối)
    B->>D: RequestVote(term 8, log cuối)
    C-->>B: Vote nếu log B đủ mới
    D-->>B: Vote nếu log B đủ mới
    Note over B,D: Bầu leader cần quorum; timeout một mình không đủ
    B->>C: AppendEntries cho write mới
    B->>D: AppendEntries cho write mới
    C-->>B: Đã ghi bền
    D-->>B: Đã ghi bền
    Note over B,D: Chỉ commit theo luật quorum của protocol
    A-->>B: A kết nối lại với term cũ
    B-->>A: Báo term mới; A hạ vai trò và bắt kịp log
```

Hình dùng Raft để minh họa, không phải quy trình chung cho mọi election. Tách từng lớp sẽ giúp chẩn đoán chính xác: heartbeat cho biết detector đã quan sát gì; vote cho biết election đạt điều kiện nào; log/quorum cho biết write có commit chưa; fencing cho biết một tài nguyên có từ chối quyền cũ không.

## Đọc tiếp theo câu hỏi

- [Failure detection: heartbeat, SWIM, phi và gossip](../distributed-failure-detection/) đi sâu cách thu thập heartbeat, tạo suspicion và lan truyền membership.
- [Leader election: Bully, Invitation và Ring](../distributed-leader-election/) so sánh các thuật toán election nhập môn và giới hạn của chúng.
- [Consensus](../distributed-consensus-algorithms/) giải thích quorum, term và replicated log; [transaction phân tán](../distributed-transactions-and-consensus/) tách atomic commit khỏi replication consensus.

**Phạm vi bài này:** nối các khái niệm và chỉ ra ranh giới giữa detector, election, commit và fencing. Nó không thay thế phần thuật toán chi tiết về failure detector, các biến thể election, Raft/Paxos, 2PC hay fencing.

## Tự kiểm tra

**B không nhận heartbeat từ A đúng hạn. B đã chứng minh A bị crash chưa?** Chưa. B chỉ biết chưa nhận được phản hồi trong khoảng thời gian đã đặt; mạng trễ, process pause và crash vẫn có thể giống nhau.

**B thắng election bằng cách có ID lớn nhất. Cụm đã chắc chắn có một leader an toàn chưa?** Chưa. Quy tắc chọn theo ID cục bộ không bảo đảm các phân vùng khác đồng ý, log đủ mới hay nơi nhận ghi từ chối leader cũ.

**Trong Raft, vì sao candidate cần log đủ mới ngoài quorum phiếu?** Quorum xác định nhóm nào có thể tiến triển; điều kiện freshness ngăn leader mới bỏ mất entry đã commit. Luật cụ thể của Raft không áp dụng tự động cho mọi election algorithm.

**Quyền ghi an toàn cần gì sau khi đổi leader?** Protocol phải giới hạn ai được commit; nếu có tài nguyên bên ngoài, tài nguyên đó phải kiểm tra fencing token để từ chối quyền cũ.

Nguồn đọc: *Database Internals*, Ch.9 PDF pp.314–326, Ch.10 pp.327–339 và phần Raft Ch.14 pp.468–471; *Designing Data-Intensive Applications*, ấn bản 2, Ch.9 PDF pp.376–381 và 396–397, Ch.10 PDF pp.449–453 và 465–466. Các chi tiết về clock/timeout, election algorithms, consensus log và lease/fencing được mở rộng ở những bài liên quan.

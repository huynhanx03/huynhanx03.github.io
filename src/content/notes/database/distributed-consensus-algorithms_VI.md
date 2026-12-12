---
title: "Consensus, atomic broadcast và replicated log"
category: "Database"
description: "Hiểu consensus qua quorum, epoch và replicated log; phân biệt quyết định đã được chốt với entry chỉ mới được lưu."
updated: 2026-10-28
translationKey: "database/distributed-consensus-algorithms"
---

Hãy tưởng tượng một database có ba replica. Leader ghi một đơn hàng vào log rồi gửi entry đó cho follower. Leader và một follower đã lưu entry, nhưng leader hỏng trước khi client nhận phản hồi. Entry có bị mất không? Nếu nó đã được protocol chốt bằng quorum, leader mới phải giữ nó. Nếu chỉ một node từng thấy entry, kết luận còn phụ thuộc protocol và lịch sử các quorum.

**Consensus** là cách các node thống nhất một giá trị hoặc vị trí trong log mà vẫn giữ được quyết định khi message trễ, mất hoặc một số process dừng. Mục tiêu không phải để tất cả node luôn hoạt động; khi không còn đủ quorum, một protocol an toàn thường dừng nhận quyết định mới.

Ta cần phân biệt bốn tính chất:

- **Agreement:** hai process đúng không quyết định các giá trị mâu thuẫn.
- **Integrity:** sau khi process đã quyết định, nó không đổi sang quyết định khác.
- **Validity:** giá trị được quyết định phải là giá trị hợp lệ đã được đề xuất.
- **Termination:** process đúng cuối cùng quyết định, nếu các điều kiện tiến triển của thuật toán được đáp ứng.

Agreement, integrity và validity là **safety**: không có lịch message nào được phép khiến quyết định sai xuất hiện. Termination là **liveness**: hệ thống cuối cùng phải tiến lên. Trong mô hình bất đồng bộ, một message đến rất chậm trông giống hệt message từ process đã chết. FLP chứng minh thuật toán xác định không thể bảo đảm termination trong mọi lịch như vậy mà vẫn giữ safety. Timeout hoặc failure detector giúp protocol thử lại và bầu leader, nhưng timeout chỉ là nghi ngờ; nó không chứng minh node kia đã chết. Protocol thực tế dựa vào điều kiện tiến triển như mạng ổn định đủ lâu, một leader hoạt động và quorum có thể liên lạc.

Các sách thường dùng **non-Byzantine crash-fault model**: process có thể dừng, khởi động lại hoặc bị ngắt kết nối; message có thể trễ, mất, lặp hay đến sai thứ tự, nhưng node còn đúng vẫn tuân theo protocol và trạng thái bền vững không tự bị làm giả. Nếu node có thể nói dối hoặc gửi hai lịch sử khác nhau cho hai nhóm, đó là Byzantine fault và cần một protocol khác.

Consensus cũng không đồng nghĩa với **linearizability**. Consensus chọn cùng quyết định; để một database cung cấp thao tác linearizable, cách hệ thống ghi và đọc dữ liệu còn phải bảo đảm client không nhận kết quả từ leader cũ hoặc replica chưa cập nhật. Có hệ thống cần quorum cho cả read; một số dùng lease, nhưng lease phụ thuộc giới hạn sai lệch đồng hồ. Consensus thường là nền của bảo đảm mạnh đó, không tự biến mọi thao tác đọc thành mới nhất.

```mermaid
flowchart LR
  C[Client đề xuất lệnh] --> P[Proposer hoặc leader]
  P --> R[Replica ghi promise hoặc entry]
  R --> Q{Quy tắc quyết định của protocol đã đủ?}
  Q -->|Chưa| W[Chờ thêm phản hồi hoặc thử vòng mới]
  Q -->|Đủ| D[Paxos: chosen<br/>Raft hoặc ZAB: committed]
  D --> A[Áp dụng vào state machine theo log order]
  D -. phản hồi có thể bị mất .-> C
```

Sơ đồ cố ý tách **quyết định của protocol** khỏi **việc áp dụng lệnh** và khỏi phản hồi tới client. Các từ `chosen` và `committed` không hoàn toàn đồng nghĩa giữa mọi protocol; từng thuật toán có quy tắc riêng để kết luận entry an toàn.

## Quorum và Paxos

Trong crash-fault consensus, quorum intersect để hai majority không thể độc lập quyết định hai giá trị trái nhau. Paxos chia proposal thành prepare/promise và accept: proposer tăng ballot, hỏi majority; phải giữ value đã accepted cao nhất mà quorum báo lại; sau đó majority accept. Rule “adopt previously accepted value” là phần bảo vệ safety, không phải chi tiết tùy chọn.

Với `2f+1` acceptor, majority `f+1` vẫn có thể tiến triển khi tối đa `f` process ngừng phản hồi. Trong mô hình crash-fault, safety phải giữ ngay cả khi nhiều hơn `f` node không sẵn sàng, với điều kiện acceptor còn giữ đúng promise và accepted state đã lưu bền; liveness cần quorum có thể liên lạc được và mạng cuối cùng truyền message. “Quorum” là ngưỡng phải chờ; proposer có thể gửi tới nhiều node hơn để lấy phản hồi dự phòng, nhưng chỉ tiến tiếp sau khi nhận đủ quorum.

Paxos có ba vai trò logic: **proposer** nhận client value và đề xuất ballot; **acceptor** giữ promise/accepted state bền vững; **learner** theo dõi kết quả được chọn. Một process có thể giữ nhiều vai trò. `Prepare(n)` buộc acceptor không nhận ballot thấp hơn; nếu acceptor đã accept value, Promise phải trả lại value cùng ballot cao nhất. Sau khi thu quorum, proposer gửi `Accept(n,v)`, chọn value cũ có ballot cao nhất nếu có, nếu không mới dùng value client. Một value được accepted ở một node chưa chắc đã chosen; chosen cần quorum. Proposal number phải tăng đơn điệu và phân biệt được giữa proposer, thường bằng `(counter, node id)`.

Message delay có thể khiến proposer retry với ballot cao hơn; safety giữ nhưng progress có thể chậm nếu proposer cạnh tranh. Multi-Paxos giữ stable leader để amortize phase 1 cho nhiều log slot.

### Vì sao có nhiều biến thể Paxos?

Mỗi biến thể thay đổi một điểm cụ thể trong mạng, quorum hoặc quan hệ giữa lệnh; tên gọi không bảo đảm tự động nhanh hơn:

| Biến thể | Ý tưởng | Chi phí/điều kiện mới |
| --- | --- | --- |
| Fast Paxos | Client có thể gửi proposal trực tiếp đến acceptor trong fast round, bỏ một lượt qua leader khi không có proposal xung đột. | Với `f` lỗi, cấu hình cơ bản dùng `3f+1` acceptor và fast quorum `2f+1`, lớn hơn quorum thường `f+1`. Hai giá trị cạnh tranh có thể gây collision và cần recovery chậm hơn; nhiều collision có thể làm protocol chậm hơn Paxos thường. |
| Flexible Paxos | Không cần mọi quorum cùng phase giao nhau. Safety cần quorum Phase 1 giao với quorum Phase 2 có thể đã chọn value; các Phase 2 quorum không nhất thiết giao nhau. | Có thể đổi cấu hình thành Phase 1 nhỏ, Phase 2 lớn hoặc ngược lại, nhưng phải chứng minh quan hệ quorum cho mọi failover. Không thể tùy ý thu nhỏ cả hai. |
| Generalized Paxos | Nếu lệnh độc lập/commute, các replica có thể đồng thuận một partial order thay vì ép mọi lệnh vào cùng một total order ngay lập tức. | Cần định nghĩa chính xác lệnh nào commute và xử lý dependency/conflict; lệnh phụ thuộc nhau vẫn cần thứ tự tương thích. |
| Egalitarian Paxos (EPaxos) | Không có leader cố định cho mọi command; replica gần client có thể đề xuất, track dependency với command xung đột và dùng fast path khi quorum/failure-free conditions thỏa. | Dependency graph, recovery và execution order phức tạp; partition hoặc conflicting commands làm mất fast path. Kiểm tra paper/implementation cụ thể trước khi suy rộng. |

Ví dụ: hai replica nhận `add 1 to counter A` và `add 1 to counter B`. Nếu hai lệnh độc lập, một protocol có thể cho chúng commit theo thứ tự khác nhau ở từng replica mà state cuối vẫn tương đương; nhưng `set balance=0` và `subtract 5` trên cùng balance không commute. Thuật toán phải phát hiện xung đột theo semantics, không thể chỉ dựa vào việc payload khác nhau.

## Mô hình register ghi một lần để hiểu consensus

Chương sách còn trình bày một cách diễn đạt khác của **single-decree consensus** bằng các register ghi một lần. Đây là mô hình để suy luận về Paxos, không nên nhầm với Generalized Paxos xử lý partial order của các lệnh độc lập ở phần trước. Mỗi server có một dãy register theo thứ tự; register ở cùng vị trí trên nhiều server tạo thành một register set. Mỗi register chỉ được ghi một lần và có thể chưa ghi, chứa một giá trị, hoặc chứa `nil` để đánh dấu vị trí này bị bỏ qua.

Khi nhìn một quorum của một register set, trạng thái có thể là:

| Trạng thái | Ý nghĩa |
| --- | --- |
| `Any` | Chưa bị ràng buộc; về sau quorum có thể quyết định bất kỳ giá trị hợp lệ nào. |
| `Maybe v` | Nếu quorum này đi đến quyết định, giá trị phải là `v`; quyết định chưa chắc đã xảy ra. |
| `None` | Quorum này không thể quyết định giá trị nào ở vị trí đó. |
| `Decided v` | Giá trị `v` đã được quyết định. |

Client không được chỉ nhìn một server rồi kết luận. Khi đọc, client chỉ xuất giá trị đã quyết định nếu cùng register set cho thấy nó trên một quorum. Khi ghi vị trí `r`, phase 1 hỏi quorum bằng `P1A(r)` để biết các register đã ghi. Nếu quorum trả về giá trị ở register trước đó, client phải tiếp tục giá trị có chỉ số cao nhất; chỉ khi không có giá trị cũ mới được chọn input mới của mình. Server đồng thời đánh dấu các vị trí thấp hơn bằng `nil`, ngăn một client khác quay lại ghi một quyết định cũ. Phase 2 gửi `P2A(r, v)`; chỉ sau phản hồi quorum client mới có bằng chứng để trả về quyết định. Nếu phase 2 chưa đủ quorum, client không được đoán kết quả: nó chạy lại phase 1 để khám phá giá trị nào có thể đã được ghi.

Ví dụ có ba server `S0`, `S1`, `S2` và các majority `{S0,S1}`, `{S0,S2}`, `{S1,S2}`. Client `C0` ghi `V` vào register đầu tiên. Nếu `S0` và `S1` ghi nhận, quorum `{S0,S1}` ở trạng thái `Decided V`; hai quorum còn lại ít nhất bị ràng buộc thành `Maybe V` vì đều giao với quorum đó tại server đã ghi. Client đến sau không thể hợp lệ ghi một giá trị khác: phase 1 của nó sẽ đọc được `V` từ một quorum và phải mang `V` đi tiếp. Đây chính là ý nghĩa của quorum intersection được thể hiện qua trạng thái, thay vì chỉ qua sơ đồ message.

Ở vị trí kế tiếp, client chỉ được tiến nếu các vị trí trước đã có trạng thái tương thích (`None`, `Maybe v` hoặc `Decided v`). Nếu thấy một vị trí trước ở trạng thái `Maybe v`, nó tiếp tục thử ghi `v`; nếu một vị trí thấp hơn không còn dùng được thì các client có thể đánh dấu `nil` để không để lại khoảng trống gây quyết định mâu thuẫn. Cách nhìn này nối lại với Paxos: một proposer mới đọc được dấu vết của value cũ thì phải mang value đó tiếp tục, còn ballot/register mới giúp các vòng sau vượt qua proposer cạnh tranh mà vẫn bảo toàn quyết định.

Một lựa chọn tối ưu quorum cũng đổi nơi chịu lỗi: quorum Phase 2 lớn hơn có thể commit nhanh khi leader còn ổn nhưng làm write khó đạt hơn nếu nhiều node chậm; Phase 1 nhỏ có thể bầu leader dễ hơn nhưng phải giao với lịch sử Phase 2 cũ. Đánh giá latency, fault tolerance và recovery cùng nhau. Xem [Fast Paxos](https://www.microsoft.com/en-us/research/publication/fast-paxos/), [Flexible Paxos](https://fpaxos.github.io/), [Generalized Consensus and Paxos](https://www.microsoft.com/en-us/research/publication/generalized-consensus-and-paxos/) và [EPaxos](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/moraru).

Multi-Paxos leader có thể dùng lease để phục vụ read mà không hỏi quorum mỗi lần, nhưng lease là tối ưu hiệu năng dựa trên giới hạn clock drift; clock assumptions hỏng thì read linearizable không còn được bảo vệ. Replicated log phải được áp dụng nhất quán vào state machine; snapshot chỉ được truncate log khi snapshot và log prefix khớp và thao tác cập nhật snapshot/truncate là nguyên tử.

## Một quyết định, nhiều cách biểu diễn

Consensus thường được giới thiệu như việc chọn một value, nhưng cùng primitive này có thể xây các cơ chế quen thuộc hơn. Nếu nhiều client cùng cập nhật một thanh ghi qua compare-and-set (CAS), thao tác thành công đầu tiên chọn value. Nếu nhiều node muốn thêm lệnh vào log dùng chung, protocol quyết định entry nào đứng trước; có thể xem mỗi slot log là một lần consensus. Đây là nền của **state machine replication**: replica nhận cùng lệnh theo cùng thứ tự và chạy cùng logic xác định, nên tạo ra cùng trạng thái.

Atomic broadcast (còn gọi total-order broadcast) diễn đạt đúng yêu cầu của log: process đúng giao cùng tập message và theo cùng thứ tự. Chỉ giao message đáng tin cậy là chưa đủ; hai replica có thể nhận `set balance=10` và `subtract 3` theo thứ tự khác nhau rồi tạo ra state khác. Atomic broadcast và consensus có thể chuyển đổi qua lại bằng cách chạy consensus cho từng slot log, hoặc quyết định value đầu tiên của shared log. Một shared log còn có thể quyết định ai đặt được ghế cuối, thực hiện compare-and-set, hoặc cấp sequence dùng làm fencing token; database có thể dùng log để chạy các transaction xác định theo cùng thứ tự. Nếu chia log theo shard, từng shard vẫn có thứ tự riêng; ràng buộc và snapshot cần phối hợp thêm khi transaction chạm nhiều shard.

**Fetch-and-add** là một góc nhìn khác: nhiều client tăng counter, mỗi client nhận một giá trị cũ khác nhau. Có thể xây phép tăng này trên shared log bằng cách ghi từng increment rồi lấy tổng các entry; sequence tạo được cũng có thể làm fencing token. Nhưng đừng suy ra một counter tuyến tính hóa đơn lẻ tự giải được mọi bài consensus: DDIA chỉ cho thấy fetch-and-add đủ để giải consensus cho tối đa hai proposer trong mô hình của ví dụ, còn với nhiều proposer thì người nhận số `0` có thể chết trước khi báo ai thắng và các node khác không biết phải quyết định giá trị nào. Vì vậy fetch-and-add có **consensus number 2**; CAS và shared log có thể giải quyết số proposer bất kỳ trong mô hình đang bàn.

DDIA cũng nối consensus với atomic transaction commit, nhưng hai yêu cầu không giống nhau. Consensus có thể chọn bất kỳ value hợp lệ nào đã được đề xuất. Atomic commit chỉ được commit khi mọi participant vote commit; nếu một nơi vote abort, kết quả chung phải abort. Đây là lý do 2PC vẫn cần quy tắc và trạng thái riêng, dù cả hai bài toán đều cần các node thống nhất một quyết định. Xem thêm [bài transaction phân tán](/vi/notes/database/distributed-transactions-and-consensus/) và [bài protocol 2PC/3PC](/vi/notes/database/distributed-transaction-protocols/).

## Raft và replicated log

Raft biến cùng bài toán thành ba phần dễ theo dõi: bầu leader, sao chép log và giữ các entry đã commit qua election. Mỗi **term** bắt đầu bằng một election; số term tăng đơn điệu để node phát hiện message từ leader cũ. Term là epoch logic chứ không phải đồng hồ toàn cục: node có thể biết term mới trễ hơn node khác. Một leader có thể vẫn tự nghĩ mình đang dẫn dắt sau khi bị partition, nhưng nếu không lấy được quorum thì không thể commit entry mới.

Một log entry đi qua các trạng thái khác nhau. Trong Paxos, một acceptor nhận `Accept` nghĩa là nó **accepted** entry; chỉ khi đủ quorum cho cùng value, entry mới **chosen**. Trong log protocol, leader có thể biết một entry đã **committed** khi điều kiện quorum và quy tắc an toàn của thuật toán thỏa. Sau đó replica mới **apply** entry vào state machine theo đúng thứ tự. Client có thể mất response sau khi entry đã commit, nên timeout từ client không cho biết transaction đã rollback hay chưa.

| Trạng thái | Ý nghĩa | Điều chưa thể kết luận |
| --- | --- | --- |
| Proposed | Một client hoặc leader đề nghị value/lệnh. | Node khác có thể chưa nhận. |
| Accepted / appended | Một hay nhiều replica đã ghi nhận proposal/entry. | Một replica lưu chưa đủ để gọi Paxos value là chosen. |
| Chosen / committed | Quy tắc cụ thể của protocol đã bảo vệ quyết định trước failover. | Lệnh có thể chưa được mọi replica apply. |
| Applied | Replica đã chạy lệnh lên state machine sau các entry trước nó. | Client vẫn có thể chưa nhận response. |

Để log tạo ra cùng kết quả, các replica phải áp dụng cùng lệnh theo cùng thứ tự và phép chuyển state phải xác định. Một replicated log tự nó chưa biến nhiều lệnh thành một transaction SQL nguyên tử; isolation và transaction semantics vẫn là việc của database.

Raft bầu candidate có log đủ mới. Khi leader replicate entry của **term hiện tại** tới majority, nó có thể kết luận entry đó committed; các entry đứng trước trong log được commit cùng prefix. Chỉ thấy entry của term cũ trên majority chưa đủ để leader mới đánh dấu trực tiếp entry đó committed. Quy tắc này kết hợp với election restriction để leader sau không làm mất entry đã commit. Bài [theo dấu consensus khi có lỗi](/vi/notes/database/consensus-protocol-failure-traces/) sẽ kiểm tra điều này trên lịch message cụ thể.

Trong hệ thống tiêu chuẩn, voting membership thường cố định: node có thể crash rồi quay lại nhưng không tự nhiên có quyền bỏ phiếu vì vừa gia nhập mạng. Thêm/bớt voter cần protocol reconfiguration giữ được quan hệ an toàn giữa quorum cũ và mới; làm sai có thể tạo hai nhóm đều nghĩ mình có quorum. Consensus cũng cần quorum trao đổi cho mỗi entry và có thể nhạy với latency/timeouts; thêm replica không tự động tăng throughput. Linearizable read cũng cần xác nhận leader còn hợp lệ, thường qua quorum hoặc một lease có clock assumptions. Xem bài [quorum và replicated log khi có lỗi](/vi/notes/database/consensus-protocol-failure-traces/) để lần theo các ranh giới đó.

Partitioned minority không commit entry mới; leader có thể tiếp tục nếu còn majority. Khi network hồi phục, log conflict chưa committed bị truncate/replace theo protocol; snapshot compaction giới hạn log size nhưng cần snapshot index/term và thao tác install an toàn. Client retry cần request ID nếu response commit bị mất.

## Atomic broadcast, ZAB và virtual synchrony

Best-effort broadcast để sender tự gửi cho từng recipient; sender crash giữa chừng có thể khiến một số node thấy message còn số khác thì không. Reliable broadcast yêu cầu nếu một process đúng giao message thì mọi process đúng cuối cùng cũng giao. Flooding là cách khắc phục đơn giản: process nhận được thì chuyển tiếp cho peer khác; dễ chịu sender failure hơn nhưng có thể tạo bậc `N²` message.

Atomic broadcast thêm total order: các process đúng không chỉ giao cùng tập message mà còn giao theo cùng thứ tự. Dưới assumptions phù hợp, atomic broadcast và consensus tương đương vì mỗi vị trí trong log cần được cả nhóm quyết định. **Virtual synchrony** áp dụng cho membership thay đổi: group có view, message gắn với view gửi; message nhận nhưng chưa được tất cả giao sẽ ở trạng thái pending. View change là barrier: trước khi chuyển sang view mới, nhóm phải thống nhất message nào của view cũ đã giao, nên không có node tự coi một message lẻ là đã commit.

ZAB (ZooKeeper Atomic Broadcast) dùng leader epoch/zxid và ba pha. **Discovery** chọn epoch lớn hơn mọi epoch follower biết, đồng thời thu transaction ID cao nhất. **Synchronization** đưa followers về cùng history, phát proposal đã commit ở epoch cũ trước message mới. **Broadcast** leader gửi proposal, đợi quorum ACK rồi commit; proposal sai epoch bị từ chối. Client có thể kết nối bất kỳ node nào: follower chuyển request cần leader xử lý tới leader, còn leader giữ vai trò tạm thời để xếp thứ tự. Follower không nhận heartbeat quorum sẽ khởi động election; leader mất quorum phải bước xuống. Trong lúc broadcast, leader đợi proposal trước được ACK rồi mới gửi proposal kế tiếp; sách mô tả đường broadcast bằng hai lượt message và phục hồi bằng cách stream phần thiếu từ một follower có proposal đã commit cao nhất, thay vì gom lịch sử từ mọi node. ZAB duy trì thứ tự khi xử lý message lặp; side effect nằm ngoài replicated log vẫn cần ứng dụng tự xử lý retry/dedup.

## Ranh giới Byzantine

Paxos và Raft trong bài này giả định replica lỗi kiểu crash, không cố ý bịa dữ liệu hay phát hai message mâu thuẫn. **Byzantine fault** mở rộng mô hình để tính cả hành vi tùy ý, có thể do tấn công, bug hoặc dữ liệu hỏng. PBFT là một protocol kiểu đó; trong mô hình cơ bản cần `n = 3f + 1` replica để chịu tối đa `f` Byzantine replica, cùng cơ chế xác thực để node không thể giả danh nhau. Ví dụ, `f=1` cần 4 replica. PBFT giữ safety khi message trễ, nhưng liveness cần mạng phục hồi đủ lâu và còn đủ replica đúng. Mô hình này không bảo đảm gì nếu số Byzantine fault vượt giới hạn `f`; cũng không thay cho bảo vệ dữ liệu, membership hay quản lý khóa. Các pha PRE-PREPARE/PREPARE/COMMIT và cách xử lý lỗi nằm ở [bài trace protocol](/vi/notes/database/consensus-protocol-failure-traces/).

## Coordination service làm gì?

ZooKeeper, etcd hay Consul thường dùng một nhóm nhỏ replica và consensus để lưu metadata cần thay đổi có thứ tự: ai đang giữ lease, cấu hình hiện hành hoặc node nào được chọn làm leader. Dữ liệu này thường nhỏ và đổi chậm; coordination service không phải database ghi hàng nghìn lần mỗi giây hay kho dữ liệu đa dụng. Các operation tuyến tính như compare-and-set giúp chỉ một client lấy được lease, còn revision hoặc zxid có thể cấp **fencing token** tăng đơn điệu để tài nguyên đích từ chối request trễ của owner cũ. Tuy nhiên, replicated write không có nghĩa mọi read đều linearizable: tài liệu ZooKeeper phân biệt write tuyến tính với read thường có thể trả dữ liệu cũ vì read không hỏi quorum. Xem [lock, lease và fencing](/vi/notes/database/distributed-locks-leases-and-fencing/) và [ZooKeeper internals](https://zookeeper.apache.org/doc/current/zookeeperInternals.html).

Heartbeat/session timeout giúp service nghi client đã mất kết nối; nó không chứng minh process đã chết. Change notification giúp client biết metadata đã đổi nhưng bản thân thông báo không phải quyết định consensus. Vì vậy lock/lease cần fencing ở tài nguyên được bảo vệ, còn watch hoặc failure detection có thể trễ và cần đọc lại trạng thái mới nhất khi correctness phụ thuộc vào nó.

## Giới hạn và chọn protocol

Consensus không làm network nhanh, không tự giải quyết transaction đa database và không khiến mọi read linearizable miễn phí. Read có thể yêu cầu leader/quorum hoặc lease có clock assumptions. Mất majority thì thường dừng commit để giữ safety; thêm node làm quorum và trao đổi tốn kém hơn chứ không tự tăng write throughput. Workload không cần thứ tự mạnh có thể chọn multi-leader hoặc leaderless replication với guarantee yếu hơn; xem [quorum và cách hòa giải replica](/vi/notes/database/distributed-replication-quorums-and-anti-entropy/). Khi chọn implementation, cần kiểm tra persistence, membership changes, snapshots, disk-full, slow follower, split vote, client duplicate và upgrade protocol.

*Database Internals*, ch. 14, so sánh broadcast, ZAB, Paxos, Raft và PBFT; kiểm tra protocol bằng nguồn gốc: [Raft paper](https://raft.github.io/raft.pdf), [Paxos Made Simple](https://lamport.azurewebsites.net/pubs/paxos-simple.pdf), [ZooKeeper paper](https://zookeeper.apache.org/doc/current/zookeeperInternals), [EPaxos paper](https://istc-cc.cmu.edu/publications/papers/2013/epaxos-sosp2013.pdf) và [errata của Database Internals](https://www.databass.dev/errata).

**Đính chính thuật ngữ trong Database Internals:** ở Ch.14, pp.448, 451–452, một số câu dùng “accepted” như thể value đã được quyết định. Theo Paxos chuẩn, một proposal chỉ **chosen** khi được quorum accept; một acceptor đơn lẻ lưu value chưa tạo quyết định. Bài sau sẽ lần theo trường hợp này. Công thức quorum EPaxos trong sách cũng được đối chiếu với [bài báo gốc](https://istc-cc.cmu.edu/publications/papers/2013/epaxos-sosp2013.pdf) và [errata của sách](https://www.databass.dev/errata).

## Tự kiểm tra

**Paxos có thể chọn value khác với proposal mới nhất?** Có; proposer phải adopt giá trị accepted có ballot cao nhất được quorum phase 1 báo. “Mới nhất” ở đây là ballot, không phải thời điểm client gửi request.

**Một replica đã apply entry có thể bị leader mới thay bằng lệnh khác ở cùng slot không?** Không, nếu protocol giữ các safety conditions. Consensus log phải bảo đảm entry đã commit không biến mất qua election.

**PBFT chịu được 2 Byzantine replica với 5 node?** Không; cần ít nhất `3f+1`, tức 7 node cho `f=2` theo mô hình cơ bản.

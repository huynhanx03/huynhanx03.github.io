---
title: "Quorum, causal consistency và anti-entropy"
category: "Database"
description: "Theo dõi replica nhận write, vector clock, read repair, hinted handoff và Merkle tree để hội tụ dữ liệu."
updated: 2026-11-05
translationKey: "database/distributed-replication-quorums-and-anti-entropy"
---

Replicated database cần quyết định node nào nhận read/write, bao nhiêu replica phải phản hồi và cách tìm/sửa divergence. “Ba replica” tự nó không nói consistency mạnh hay availability; điều quan trọng là quorum, failure model, conflict rule và thao tác repair.

Có ba kiểu truyền tin cần phân biệt. **Broadcast notification** để một coordinator gửi update tới các node; dễ triển khai trong cụm nhỏ, nhưng nguồn gửi và danh sách thành viên trở thành điểm phụ thuộc, và sender với từng recipient phải cùng hoạt động trong một khoảng thời gian. **Pairwise anti-entropy** để các replica định kỳ so và đồng bộ trạng thái. **Cooperative dissemination** để node nhận tin lại chuyển tiếp cho peer khác. Một thiết kế thường tách việc này thành primary delivery nhanh, rồi periodic repair để bù message bị lỡ. Anti-entropy làm giảm độ lệch giữa replica; nó không đòi coordinator ban đầu phải sống suốt đời.

## Quorum và consistency

Trong **leaderless replication**, không có một leader duy nhất quyết định thứ tự mọi write. Client có thể gửi thẳng tới nhiều replica, hoặc nhờ coordinator chuyển request; coordinator giúp fan-out nhưng không tự biến các write đồng thời thành một thứ tự chung. Vì vậy một replica có thể vắng mặt mà không cần failover leader, nhưng nhóm phải xử lý những bản ghi một node đã bỏ lỡ.

Gọi `N` là số replica tự nhiên của một key, `W` là số replica phải xác nhận write, và `R` là số replica phải trả lời read. Nếu cả hai tập được chọn trong **cùng một nhóm N replica cố định**, `R + W > N` buộc tập read và tập write đã xác nhận giao nhau ít nhất một node. Lý do rất đơn giản: nếu chúng không giao nhau, tổng số node trong hai tập sẽ không thể lớn hơn N.

Ví dụ, với `N=5`, `W=3`, `R=3`, write version `v8` được ba node xác nhận. Một read khác chọn ba node bất kỳ trong cùng nhóm phải chạm ít nhất một trong ba node đó. Trong ví dụ dưới, coordinator nhận `v8` từ C và `v7` từ D, E; nó có thể nhận ra D và E đang cũ rồi sửa chúng.

| Replica | Write `v8` đã được xác nhận? | Version trước read | Có thuộc tập read `{C,D,E}`? |
| --- | --- | --- | --- |
| A | Có | `v8` | Không |
| B | Có | `v8` | Không |
| C | Có | `v8` | Có |
| D | Không | `v7` | Có |
| E | Không | `v7` | Có |

Giao nhau chỉ cho biết read **có chạm ít nhất một nơi đã thấy write thành công**. Database còn phải so metadata phiên bản và chọn/ghép giá trị đúng. Với hai write concurrent, “version lớn nhất” có thể không phải một giá trị bao gồm cả hai thay đổi; hệ thống phải giữ sibling, merge bằng quy tắc ứng dụng, hoặc dùng kiểu dữ liệu có phép merge phù hợp.

| Điều kiện | Vì sao công thức có thể không cho bảo đảm bạn mong đợi |
| --- | --- |
| Read và write dùng hai tập replica khác nhau sau khi đổi membership hoặc rebalance | `N`, `R`, `W` chỉ chứng minh giao nhau trong cùng một tập thành viên. Trong lúc chuyển token/range, hai phía có thể đang tính trên cấu hình khác nhau. |
| Sloppy quorum ghi lên node ngoài tập tự nhiên | Số ACK vẫn đạt `W`, nhưng tập node ghi không còn là tập mà phép tính quorum dựa trên. |
| Write timeout hoặc báo lỗi sau khi đã ghi một phần | Replica đã nhận dữ liệu không tự rollback. Một lần read sau có thể thấy write thất bại, lần khác có thể chưa thấy nó. |
| Hai write xảy ra đồng thời hoặc đồng hồ node lệch | Quorum không tự tạo thứ tự nhân quả hay thứ tự thời gian thực. Cần version/context và conflict rule. |
| Replica mất dữ liệu sau khi ACK hoặc read chọn phiên bản sai | ACK count không thay thế durability, recovery, version comparison hay quy tắc commit của protocol. |

Vì thế, `R + W > N` là điều kiện giao nhau hữu ích, không phải chứng minh chung cho linearizability. Nó giả định cùng replica set, write ACK có ý nghĩa rõ, và read có thể nhận diện phiên bản phù hợp. Với một write **chưa đạt W nhưng đã tới một vài replica**, các quorum read khác nhau thậm chí có thể luân phiên trả giá trị cũ và giá trị mới. Blocking read repair có thể kéo các replica của read lên cùng một version để hỗ trợ monotonic reads, nhưng phải chờ repair ACK và vẫn không tự biến mọi lịch sử thành linearizable.

Đọc và ghi song song tới các node rồi chờ đủ `R` hoặc `W` phản hồi giúp tránh đợi tất cả replica. Đổi lại, quorum lớn hơn thường tăng latency và cần nhiều node cùng sẵn sàng. `R` và `W` không bắt buộc đều là majority; chỉ cần hai tập có giao nhau theo mô hình đã chọn. Nếu giảm chúng sao cho `R + W ≤ N`, hệ thống có thể phục vụ thêm request khi partition nhưng tăng nguy cơ stale read. Với leaderless replication, không có một log offset chung để đọc lag của mọi replica. Hint count chỉ là một tín hiệu khó diễn giải: nó không tự cho biết dữ liệu đã cũ bao lâu hay còn lệch bao nhiêu. Cần theo dõi tuổi repair, hint tồn đọng, divergence và stale read thực tế, đồng thời đặt ngưỡng cảnh báo có ý nghĩa cho chính sách “eventual”; từ đó mới biết replica có đang hội tụ hay bị kẹt vì network/node quá tải.

Với `N=3, W=2, R=2`, database thường vẫn đọc và ghi được khi một replica tạm vắng mặt; với `N=5, W=3, R=3`, có thể chịu hai replica không phản hồi nếu cùng tập thành viên và đủ ACK. Khi `N` lẻ, dùng majority `(N+1)/2` cho cả `W` và `R` là lựa chọn phổ biến, không phải điều kiện bắt buộc. Chẳng hạn workload đọc nhiều có thể chọn `W=N, R=1`: đọc chỉ cần một phản hồi, nhưng write cần mọi replica nên một node lỗi cũng có thể làm write thất bại. Cần chọn `R/W` theo tải, mức chịu lỗi và tính nhất quán mong muốn.

Vẫn có các trường hợp không thể suy ra “read luôn trả bản mới nhất” chỉ từ công thức. Nếu node chứa giá trị mới hỏng rồi được khôi phục từ replica/backup cũ, số bản còn giữ giá trị mới có thể tụt dưới `W`. Trong lúc rebalance, hai request có thể tính quorum trên hai nhóm thành viên khác nhau. Một read xảy ra giữa write có thể thấy giá trị mới rồi lần đọc sau lại thấy cũ. Write tới một vài node nhưng không đạt `W` cũng không tự rollback; nó có thể xuất hiện trong read sau dù client đã nhận lỗi. Clock lệch có thể khiến LWW bỏ write mới hơn theo thực tế. Đây là lý do quorum intersection là một lập luận có điều kiện, không phải linearizability hay durability tự động.

Linearizable read/write có thứ tự tương thích real time; sequential consistency giữ cùng thứ tự toàn hệ thống nhưng có thể khác real time; causal consistency giữ thứ tự nguyên nhân-hệ quả; eventual consistency yêu cầu replica hội tụ nếu update dừng. Session guarantees như read-your-writes hoặc monotonic reads có thể do client giữ session token/version.

CAP chỉ áp dụng khi partition xảy ra: hệ phải chọn response có thể nhất quán với single-copy semantics hay tiếp tục phục vụ có thể stale/conflict. Bình thường có tradeoff latency/availability/consistency; CAP không phải lời khuyên “chọn hai trong ba” cho mọi kiến trúc.

## Vector clock, conflict và CRDT

Hai write là **concurrent** khi không write nào biết hoặc phụ thuộc vào write kia; điều này nói về quan hệ nhân quả, không phải chúng có trùng thời điểm trên đồng hồ hay không. Một **version vector** gắn một bộ đếm cho mỗi replica để ghi lại một phiên bản đã biết những write nào. Nếu mọi component của A nhỏ hơn hoặc bằng B và có ít nhất một component nhỏ hơn, B đã thấy A: write B xảy ra sau A. Nếu mỗi vector có một component lớn hơn vector kia, chúng không so sánh được và hai write là concurrent; hệ thống không được tự suy ra rằng một write “mới hơn” chỉ vì đồng hồ treo tường lớn hơn.

Figure 6-14 cho thấy ba node có thể nhận cùng hai write theo ba lịch sử khác nhau: node 1 chỉ nhận A, node 2 nhận A rồi B, còn node 3 nhận B rồi A. Nếu node chỉ ghi đè theo thứ tự message tới, chúng có thể kết thúc với ba giá trị khác nhau. Database có thể phát hiện conflict ngay khi xử lý write, hoặc chỉ thấy nó sau đó khi read repair, hinted handoff hay anti-entropy so các bản sao. Vì thế, “đã ghi thành công ở một node” và “mọi node đã thống nhất” là hai mốc khác nhau.

Nếu ba replica chỉ ghi đè theo thứ tự message đến, chúng có thể giữ ba kết quả khác nhau cho cùng hai concurrent write:

| Replica | Message đến theo thứ tự | Giá trị cuối nếu ghi đè mù |
| --- | --- | --- |
| R1 | Chỉ nhận A | A |
| R2 | A rồi B | B |
| R3 | B rồi A | A |

Version/context giúp phát hiện đây không phải một chuỗi ghi đơn giản. Nó báo cho hệ thống giữ cả hai nhánh cho tới khi có quy tắc merge thích hợp.

### Causal context giữ lại nhánh mà client chưa nhìn thấy

Ngay cả khi chỉ có **một database server**, hai client vẫn có thể sửa cùng một key dựa trên hai lần đọc khác nhau. Server cần biết mỗi client đã nhìn thấy phiên bản nào. Trong ví dụ sau, server gắn một số phiên bản tăng dần cho key `cart`; client gửi lại số phiên bản đã đọc cùng giá trị mới. Server có thể xử lý context mà không cần hiểu giỏ hàng chứa loại dữ liệu gì.

| Bước | Client ghi gì và gửi context nào? | Các nhánh server giữ lại sau write |
| --- | --- | --- |
| 1 | Client 1 đọc giỏ rỗng, thêm sữa. Chưa có phiên bản cũ để gửi. | `[sữa]` ở v1. |
| 2 | Client 2 vẫn dựa trên lần đọc giỏ rỗng, thêm trứng và gửi context v0. | Client 2 chưa thấy v1, nên `[sữa]` và `[trứng]` là hai sibling; server trả cả hai. |
| 3 | Client 1 đã đọc `[sữa]` ở v1, thêm bột và gửi context v1. | Context v1 thay thế `[sữa]`, nhưng không bao gồm `[trứng]`; server giữ `[sữa, bột]` ở v3 cùng `[trứng]` ở v2. |
| 4 | Client 2 chưa thấy write thêm bột. Từ lần đọc trước, nó gộp `[sữa]` và `[trứng]`, thêm giăm bông rồi gửi context v2. | v2 thay thế nhánh `[trứng]`, nhưng concurrent với `[sữa, bột]` ở v3; server giữ `[sữa, bột]` và `[trứng, sữa, giăm bông]` ở v4. |
| 5 | Client 1 đã đọc `[sữa, bột]` cùng `[trứng]` ở v3. Nó gộp chúng, thêm thịt xông khói và gửi context v3. | v3 thay thế `[sữa, bột]`, nhưng chưa bao gồm nhánh v4 của Client 2. Hai giá trị cuối là `[sữa, bột, trứng, thịt xông khói]` ở v5 và `[trứng, sữa, giăm bông]` ở v4. |

Mũi tên dưới đây có nghĩa là thao tác phía sau đã biết hoặc dựa trên thao tác phía trước. Hai client có thể tiếp tục ghi trên nhánh cũ mà không làm server xóa nhầm một nhánh nó chưa được báo là đã hợp nhất.

```mermaid
flowchart LR
  E["Giỏ rỗng"] --> M["+ sữa"]
  M --> F["+ bột"]
  E --> G["+ trứng"]
  M --> H["+ giăm bông"]
  G --> H
  F --> B["+ thịt xông khói"]
  G --> B
```

Server tăng version sau mỗi write. Khi nhận một write kèm version từ lần đọc trước, nó có thể loại những giá trị mà context ấy đã bao gồm, nhưng phải giữ các sibling có version cao hơn hoặc chưa nằm trong context. Client vì vậy phải đọc trước khi ghi và gộp các sibling nó nhận được. Nếu bỏ context, server không biết write mới dựa trên trạng thái nào; nó phải xem write đó là concurrent với các write trước và không được âm thầm ghi đè chúng. Giá trị cũ cuối cùng có thể được thay thế khi client gộp được đầy đủ nhánh, nhưng các write không bị mất chỉ vì message đến khác thứ tự.

Đây là version số cho từng key trên một database server. Khi nhiều replica cùng nhận write, một số duy nhất không cho biết replica nào đã thấy lịch sử của replica khác. Khi ấy mỗi replica tăng component của chính nó trong một **version vector**. Dominance cho biết một vector đã bao gồm vector kia; các vector không so sánh được cho biết có concurrent branches. Đọc từ replica này rồi ghi sang replica khác có thể tạo sibling nếu replica ghi chưa thấy toàn bộ context, nhưng metadata giúp giữ chúng thay vì coi một giá trị là winner chỉ vì nó tới sau.

Hãy xem trường hợp nhiều replica cùng sửa giỏ hàng từ một bản rỗng mà chưa đọc thay đổi của nhau:

| Thay đổi | Version context | Quan hệ |
| --- | --- | --- |
| Replica A ghi `[sữa]` | `[1,0]` | Phiên bản thứ nhất |
| Replica B, vẫn từ bản rỗng, ghi `[trứng]` | `[0,1]` | Concurrent với `[1,0]`; cả hai là sibling |
| Client đọc cả hai và ghép thành `[sữa,trứng]` | context `[1,1]` | Đã thấy cả hai sibling |
| Replica A ghi lại giá trị đã ghép | version `[2,1]` | Phiên bản mới bao gồm cả hai ancestor |

Replica trả causal context cùng tất cả sibling khi đọc; client gửi context đó và giá trị đã ghép khi ghi tiếp. Database thay những ancestor mà context nói client đã thấy, nhưng vẫn giữ các sibling mới hơn mà client chưa đọc. Nếu client bỏ context, database không biết write mới dựa trên phiên bản cũ nào, nên nó có thể trở thành một nhánh concurrent mới. Kiểu giải quyết sau cùng vẫn tùy dữ liệu: hợp danh sách giỏ hàng có thể hợp lý, còn ghi đè nguyên một hồ sơ thì có thể cần hỏi người dùng.

Trong thực tế, “version vector” và “vector clock” đôi khi được gọi thay nhau nhưng không phải mọi biến thể có cùng semantics. Dotted version vector gắn dot của write với causal context để phân biệt chính xác overwrite và sibling. Metadata tăng theo số replica/actor; hệ thống cần chiến lược giới hạn, compact hoặc đổi epoch mà không xóa mất quan hệ nhân quả còn cần thiết.

Lock và compare-and-set đơn giản dựa trên giả định có một bản hiện hành mà các write cùng nhìn thấy. Trong multi-leader hoặc leaderless, CAS tại replica A có thể thành công mà không biết replica B vừa nhận một write khác; thao tác cục bộ đó không tự bảo vệ toàn cụm khỏi lost update. Cần một điểm phối hợp chung, quyền sở hữu ghi theo key, hoặc giữ các version concurrent để xử lý sau. Nếu database có transaction phân tán hoặc conditional write được điều phối trên toàn bộ phạm vi cần thiết, nó có thể cung cấp bảo vệ mạnh hơn; phải kiểm tra đúng guarantee đó.

CRDT đưa quy tắc hội tụ vào kiểu dữ liệu thay vì hy vọng mọi replica xử lý write theo cùng một thứ tự. Có hai cách xây thường gặp:

| Loại | Replica trao đổi gì? | Điều kiện merge cốt lõi |
| --- | --- | --- |
| State-based CRDT (CvRDT) | Toàn bộ hoặc một phần state | Phép join phải associative, commutative, idempotent; state tiến đơn điệu theo thứ tự lattice. |
| Operation-based CRDT (CmRDT) | Các operation đã phát sinh | Các operation concurrent phải commute; việc phân phối phải đáp ứng điều kiện causal delivery của datatype. |

Phép toán **commute** khi đổi thứ tự áp dụng không đổi kết quả. Hai thao tác tăng counter độc lập có thể cộng dồn; thêm hai phần tử khác nhau vào set cũng có thể hợp theo cùng kết quả. Ngược lại, một conditional write như “chỉ cập nhật nếu số ghế còn trống vẫn là 1” phụ thuộc vào trạng thái đã đọc, nên hai replica không thể mặc định áp dụng nó độc lập rồi merge như phép cộng. Nếu update không commute, database cần coordination hoặc phải giữ conflict để một quy tắc khác quyết định; chọn LWW có thể âm thầm bỏ một update.

G-Counter chỉ cho tăng: mỗi node tăng phần của mình và phép merge lấy maximum từng component; tổng các component là giá trị counter. PN-Counter thêm vector riêng cho tăng và giảm. OR-Set gắn tag cho lần add; remove chỉ loại các tag đã quan sát, nên add concurrent không bị xóa nhầm. LWW register chọn một giá trị theo timestamp/tie-breaker; đây là một conflict policy có thể bỏ mất concurrent update, không phải cách phát hiện quan hệ nhân quả.

### Merge văn bản: dịch vị trí hay dùng ID ổn định?

Figure 6-11 bắt đầu với chuỗi **`ice`**. Replica thứ nhất chèn **`n`** ở vị trí 0, tạo **`nice`**; replica thứ hai đồng thời chèn **`!`** ở vị trí 3, tạo **`ice!`**. Nếu chỉ áp dụng lệnh chèn `!` ở vị trí 3 lên `nice`, ký tự sẽ rơi vào chỗ sai và cho kết quả **`nic!e`**.

**Operational transformation (OT)** ghi vị trí của thao tác rồi biến đổi chỉ số khi áp dụng thao tác đồng thời khác trước nó. Ở ví dụ này, sau khi biết chữ `n` đã được chèn tại đầu chuỗi, OT dịch vị trí chèn `!` từ 3 sang 4; kết quả là **`nice!`**.

Một **CRDT cho văn bản** không dựa riêng vào chỉ số có thể thay đổi. Mỗi ký tự nhận một ID duy nhất, bất biến; thao tác chèn mang ID ký tự mới và ID ký tự làm mốc để đặt nó. Khi hai ký tự được chèn đồng thời vào cùng vị trí, các replica dùng ID để chọn cùng một thứ tự. Vì vậy chúng có thể hội tụ mà không phải biến đổi chỉ số của thao tác kia.

Hai cách biểu diễn thao tác có thể áp dụng cho danh sách/array và kiểu dữ liệu khác, nhưng có trade-off về hiệu năng và chức năng; có thiết kế còn kết hợp ưu điểm của cả hai. OT thường gặp trong chỉnh sửa văn bản cộng tác, còn CRDT cũng được dùng trong một số distributed database. Ở đây ta chỉ cần phân biệt cơ chế merge: một cách biến đổi vị trí thao tác, cách kia gắn thao tác với phần tử có định danh ổn định. Giao diện biên tập và luồng cộng tác người dùng nằm ngoài phạm vi database.

Đừng mặc định mọi database lưu causal vector. Cassandra 5.0 dùng timestamp cho từng mutation và quy tắc last-write-wins để giải quyết các mutation xung đột trên row; vì thế clock lệch có thể khiến một write bị bỏ qua. “Dynamo-style” mô tả một họ ý tưởng, không có nghĩa mọi engine đều dùng cùng version metadata hay conflict rule.

CRDT chỉ bảo toàn invariant mà datatype và phép toán của nó biểu diễn. Hai replica có thể hội tụ chính xác mà vẫn vi phạm quy tắc nghiệp vụ như “không bán quá số ghế còn trống”. Muốn duy trì invariant cần coordination, phân vùng quyền sở hữu, hoặc thiết kế datatype/giới hạn phù hợp.

Khi mọi replica cuối cùng nhận cùng tập update và phép merge đưa chúng về cùng một state dù update tới theo thứ tự khác nhau, ta có **strong eventual consistency**: eventual delivery đi cùng một bảo đảm hội tụ. Điều đó vẫn chỉ nói các bản sao sẽ giống nhau; ví dụ bán vượt số vé cho thấy nó không tự chứng minh state ấy thỏa invariant nghiệp vụ.

## Anti-entropy

Read repair phát hiện khác biệt khi đọc và cập nhật replica cũ; hinted handoff giữ tạm write cho node vắng mặt rồi giao lại; digest read so hash/version trước khi tải dữ liệu đầy đủ. Merkle tree chia keyspace thành vùng hash để hai replica tìm vùng khác nhau mà không so toàn bộ dataset. Bitmap version vector tóm tắt các write đã thấy và những sequence còn thiếu, giúp tìm phần log cần trao đổi.

Gossip lan truyền membership/version dần dần. Anti-entropy cần xử lý node lâu ngày offline, tombstone retention, conflict policy và repair bandwidth; nếu xóa tombstone quá sớm, replica cũ có thể hồi sinh data đã xóa. Repair toàn bộ cluster có thể gây I/O/network spike, nên giới hạn throughput và quan sát tiến độ.

## Phạm vi repair và luồng từng cơ chế

Broadcast từ coordinator gửi update tới tất cả thành viên đã biết. Nó nhanh, dễ hiểu ở cluster nhỏ nhưng phụ thuộc node phát và membership đầy đủ. Pairwise anti-entropy cho hai replica định kỳ so trạng thái rồi gửi phần thiếu; cách này tự sửa update bị lỡ nhưng có thể phải đọc/so nhiều dữ liệu. Gossip để mỗi node chọn một số peer và chuyển tiếp tin; nó phân tán và chịu churn tốt hơn, đổi lại có message trùng và thời gian hội tụ xác suất. Nhiều hệ thống dùng broadcast làm primary delivery rồi dùng repair định kỳ để vá phần bị bỏ lỡ.

### Read repair

Coordinator hỏi các replica chứa key/range mà client đang đọc, so version/kết quả rồi gửi phần thiếu về replica cũ. Ví dụ ba bản `cart:42` có version `v8`, `v8`, `v7`: coordinator trả dữ liệu theo version rule và sửa bản `v7`. Nếu sửa đồng bộ trước response, read hiện tại có thể chờ node chậm; nếu sửa nền, response nhanh hơn nhưng một lần đọc sau vẫn có thể thấy stale value. Cơ chế này chỉ kiểm tra key/range được đọc, nên dữ liệu lạnh có thể lệch lâu. Merge iterator có thể ghi nhận chính xác bản ghi nào vắng trong từng input replica để sửa đúng phần thiếu.

Blocking repair giúp **monotonic reads** khi protocol dùng quorum: sau khi client đã đọc một version, các replica thuộc đường đọc được kéo lên ít nhất tới version đó trước khi trả kết quả, nên lần đọc tiếp theo không tụt về giá trị cũ nếu giữa hai lần không có write mới. Nhưng chờ target xác nhận sửa đổi làm read kém sẵn sàng hơn. Với non-quorum read, sửa một tập replica không bảo đảm lần đọc kế tiếp sẽ tới một replica đã sửa.

### Digest read

Coordinator lấy full result từ một replica và chỉ lấy digest/hash từ các bản khác. Hash bằng nhau cho thấy các response có cùng fingerprint; nếu khác, coordinator cần đọc đầy đủ các bản đó để xác định version và repair. Digest mismatch tự nó không cho biết bản nào mới hơn. Hash collision có xác suất thấp nhưng có thể xảy ra; encoding/canonical order của record cũng phải giống nhau trước khi băm.

### Hinted handoff và sloppy quorum

Khi replica đích không nhận write, coordinator có thể lưu **hint** gồm mutation, thời điểm/version và node đích, rồi phát lại khi node trở về. Hint thường chưa phải bản dữ liệu tự nhiên để phục vụ read; nó là bản ghi giúp giao lại. Nếu node giữ hint chết, hint hết hạn, hoặc node đích vắng quá lâu, hint không thay thế được anti-entropy đầy đủ. Việc phát lại cũng cần an toàn khi retry và phải giữ nguyên quy tắc version/conflict của database. Cassandra có consistency level `ANY` cho phép một hint được tính là phản hồi write; đây là ngoại lệ có tên riêng của sản phẩm, không có nghĩa hint trở thành một replica tự nhiên có thể phục vụ read.

Với **sloppy quorum**, hệ thống có thể gửi write tới node khỏe ngoài tập replica ban đầu để vẫn nhận request. Node đó giữ dữ liệu tạm và chuyển về đúng replica sau. Cách này tăng khả năng nhận write khi partition, nhưng các node xác nhận có thể không tạo overlap như quorum trên tập replica chính; acknowledgment count không tự chứng minh linearizability.

Ví dụ, key vốn thuộc `{A,B,C}` nhưng `B` đang down; coordinator có thể ghi lên `{A,C,D}`. Bản trên `D` mang hint rằng write này đáng lẽ giao cho `B`. Khi `B` hồi phục, `D` phát lại rồi mới xóa hint. Nếu một partition khác đọc `{B,C}` ngay sau đó, nó có thể chưa thấy write đang nằm ở `{A,C,D}`. Sloppy quorum đổi độ chắc chắn của replica placement lấy khả năng nhận request trong lúc node đích vắng mặt.

### Merkle tree và bitmap version vector

Merkle tree hash các vùng key ở lá và hash các node con ở phía trên. Hai replica so root; nếu root khác, chúng so tiếp các nhánh để thu hẹp vùng khác biệt. Nhánh có hash giống nhau có thể bỏ qua; nhánh khác nhau được mở xuống tới range nhỏ hơn. Cây giúp **định vị vùng cần so**, không quyết định giá trị nào thắng: sau đó database vẫn phải đọc record, so version/context và áp dụng repair rule.

Leaf càng nhỏ thì vùng cần truyền lại càng chính xác, nhưng cây có nhiều node hơn và tốn CPU, RAM, metadata, I/O cùng byte trao đổi. Thay đổi một record có thể làm hash của các node cha phải tính lại. Hai replica cũng phải so cùng key/token range, membership/configuration và cách mã hóa dữ liệu tương thích; khác schema hoặc cách canonicalize có thể khiến digest khác dù ý nghĩa dữ liệu tương đương. Tree có thể được dựng theo partition hoặc theo đợt để cân bằng chi phí dựng và độ mới.

Hãy hình dung hai replica có cùng hash ở nhánh trái nhưng khác ở nhánh phải. Chúng không cần truyền toàn bộ dataset: chỉ đi tiếp xuống nhánh khác cho tới range nhỏ nhất, rồi mới đọc record để chọn cách repair.

```mermaid
flowchart TD
  AR["A root: H(A-left, A-right)"] --> AL["A-left: H(a1, a2)"]
  AR --> AR2["A-right: H(a3, a4)"]
  BR["B root: H(B-left, B-right)"] --> BL["B-left: H(b1, b2)"]
  BR --> BR2["B-right: H(b3, b4)"]
  AL <-->|"same hash: skip"| BL
  AR2 <-->|"different: descend"| BR2
  AR2 --> A3["A range 3: H(a3)"]
  AR2 --> A4["A range 4: H(a4)"]
  BR2 --> B3["B range 3: H(b3)"]
  BR2 --> B4["B range 4: H(b4)"]
  A3 <-->|"different"| B3
  A4 <-->|"same hash: skip"| B4
  A3 --> RECORDS["Đọc record trong range 3"]
  B3 --> RECORDS
  RECORDS --> REPAIR["So version/context rồi repair"]
```

Mỗi write được coordinator gắn một **dot** `(i, n)`: `i` là số thứ tự tăng riêng tại node `n`. Mỗi node giữ logical clock biểu diễn tập dot nó đã thấy, cả write tự điều phối lẫn write nhận qua replication. Sequence do chính node tạo ra liên tục; write từ node khác có thể có gap nếu một số update chưa tới. Ví dụ P2 đã thấy `P1:1..3`, rồi `P1:5`, `P1:6`, `P1:8`: biểu diễn gọn có prefix liên tục `3` và bitmap cho biết các sequence sau prefix nào đã có; P1 đối chiếu để tìm đúng `P1:4` và `P1:7` cần gửi.

Logical clock cho biết **write nào đã được thấy**, còn dotted causal container (DCC) ánh xạ dot sang thông tin nhân quả của key tương ứng. Nhờ vậy node có thể tái dựng record cần trao đổi và biết một write xảy ra sau write khác hay thuộc nhánh concurrent; chỉ biết sequence còn thiếu chưa đủ để giải quyết xung đột giá trị. Chỉ khi mọi node trong hệ thống đã thấy một prefix liên tục, metadata/log trước prefix đó mới có thể được rút gọn an toàn. Node offline lâu có thể giữ lại log của cả nhóm; rút gọn sớm thì dữ liệu để catch up không còn.

Bitmap version vector khác với version vector gắn causal context cho **một key**. Nó tóm tắt node nào đã thấy những operation dot nào trong log replication: một prefix liên tục cộng bitmap cho các sequence đã thấy vượt trước prefix. Dotted causal container (DCC) nối dot với causal information và dữ liệu của key, nhờ vậy peer không chỉ biết có sequence bị thiếu mà còn tìm được record cần chuyển và quan hệ giữa các phiên bản.

Cách này giúp phát lại đúng phần log còn thiếu khi outage ngắn. Nhưng nếu một node mất kết nối lâu, nhóm phải giữ log/metadata đủ để node đó catch up; truncate quá sớm sẽ xóa dữ liệu cần phát lại. Hệ thống cần giới hạn thời gian giữ, theo dõi replica lag và có quy trình bootstrap/rebuild cho node đã vượt retention.

### Membership, schema và vùng dữ liệu phải cùng nghĩa

Quorum chỉ có ý nghĩa khi các replica đang tính `N`, `R` và `W` trên cùng một cấu hình có thẩm quyền. Khi thêm/bớt node hoặc chuyển partition, hệ thống phải quản lý giai đoạn cũ/mới bằng protocol reconfiguration; hai phía không thể tự dùng hai tập thành viên khác nhau rồi vẫn dựa vào phép tính intersection cũ.

Gossip có thể lan truyền trạng thái node, membership hoặc schema version, nhưng một view gossip cuối cùng hội tụ không tự nó chứng minh rằng cấu hình mới đã được commit hoặc node mới đã đủ dữ liệu để phục vụ. Cần phân biệt “đã nghe về node/schema mới” với “được phép tham gia quorum”. Merkle comparison cũng cần cùng phạm vi key/token và encoding/schema tương thích; hash chỉ có ý nghĩa khi hai phía đang so cùng một representation.

### Tombstone, retention và dữ liệu bị hồi sinh

Delete trong replicated database thường cần lưu một dấu xóa (tombstone) để replica cũ không đưa giá trị đã xóa trở lại. Giả sử A và B đã nhận tombstone `v20`, còn C đang offline và vẫn giữ value `v19`. Nếu tombstone bị dọn trước khi C được repair, C có thể quay lại với dữ liệu cũ; reconciliation không còn dấu cho biết record ấy từng bị xóa.

| Thời điểm | Replica A | Replica B | Replica C |
| --- | --- | --- | --- |
| Trước delete | `v19` | `v19` | `v19` |
| A và B nhận delete | tombstone `v20` | tombstone `v20` | offline, còn `v19` |
| C về trước khi tombstone hết hạn | `v20` được repair tới C | `v20` | `v20`; delete được giữ |
| Tombstone hết hạn trước khi C catch up | không còn dấu xóa | không còn dấu xóa | `v19` vẫn còn |
| C tham gia lại rồi repair | có thể nhận `v19` như dữ liệu chưa bị xóa | tương tự | giá trị cũ có nguy cơ sống lại |

Thời gian giữ tombstone, hint và log cần dài hơn outage mà hệ thống muốn tự phục hồi; lịch repair phải chạy đủ thường xuyên. Node vượt retention có thể phải bootstrap lại từ nguồn sạch thay vì nhập nguyên dữ liệu cũ. Ví dụ cụ thể: tài liệu Cassandra 5.0 mô tả hints là best-effort, còn repair so các token range bằng Merkle tree và stream phần lệch. Repair không tự chạy; operator phải lên lịch vì nó tiêu tốn I/O/network. Incremental repair tập trung vào dữ liệu mới từ lần incremental trước, nên Cassandra vẫn khuyến nghị thỉnh thoảng full repair để kiểm tra dữ liệu cũ và phát hiện một số kiểu hỏng/mất dữ liệu mà incremental không bao phủ. `gc_grace_seconds` đặt cửa sổ giữ tombstone theo bảng (mặc định Cassandra 5.0 là 10 ngày); tombstone chỉ được purge khi một compaction phù hợp diễn ra sau khi hết hạn. Lịch repair phải tránh để cửa sổ đó trôi qua khi còn replica chưa được đồng bộ. Các con số/chính sách này phụ thuộc engine và phiên bản.

### Gossip, overlay và hybrid dissemination

Node giữ các update “hot”, định kỳ chọn ngẫu nhiên `f` peer (**fanout**) và gửi thông tin; peer mới nhận sẽ tiếp tục lan truyền. **Latency** đo thời gian đạt tiêu chí hội tụ; **redundancy** đo số lần gửi lặp. Fanout cao thường giảm số vòng nhưng tăng traffic. Mọi node đã nhận tin và quá trình gossip đã dừng là hai thời điểm khác nhau vì message đang bay có thể tạo thêm lượt lặp.

Gossip không nhận ACK toàn cụm để chứng minh mọi node đều đã nhận message. Mỗi node cần một quy tắc ước lượng lúc nên ngừng phát tán: có thể chọn xác suất dừng ở mỗi vòng, hoặc đếm số bản message trùng đã nhận rồi dừng khi vượt ngưỡng. Ngưỡng cần được chọn theo kích thước cụm và fanout; không nên bê nguyên một cấu hình giữa hai cụm khác quy mô. Fanout cao làm message lan nhanh nhưng cũng tạo nhiều bản trùng. Dừng theo duplicate count có thể giảm latency và redundancy vì node ngừng sau khi đã thấy tin lan rộng; đó vẫn là tín hiệu xác suất, không phải bằng chứng mọi node đã nhận. Ngưỡng thấp giảm traffic nhưng tăng nguy cơ bỏ sót; ngưỡng cao đáng tin hơn nhưng giữ message “hot” lâu và tốn băng thông.

Với một số epidemic gossip protocol, số vòng lan truyền có thể ở mức `O(log N)` theo kích thước cụm. Đây là số vòng trong mô hình và cấu hình cụ thể, không phải cam kết mọi node nhận tin trong thời hạn cứng. Fanout và chọn peer quyết định cả độ trễ lẫn số message lặp; protocol ít vòng vẫn có thể tốn nhiều byte/message hơn broadcast có cấu trúc.

Có thể hình dung node chưa nhận update là **susceptible**, node đang tích cực phát tán là **infective**, và node đã thôi phát tán là **removed**. Protocol không cần danh sách toàn cục để chứng minh từng node đã nhận; nó dùng “mất hứng thú” khi update đã lan đủ lâu hoặc đã thấy đủ bản sao. Dừng sớm tiết kiệm băng thông nhưng tăng nguy cơ một node bị bỏ sót; phát lâu hơn tăng độ tin cậy nhưng làm nhiều message trùng. Gossip cho tính hội tụ xác suất, thường giúp các node có view nhất quán hơn về sự kiện cũ; nó không đồng nghĩa với bảo đảm giao từng message đúng một lần.

Spanning-tree broadcast ít message khi topology ổn định, nhưng một link/node hỏng có thể cắt cả nhánh. Random gossip có đường dư và chịu lỗi hơn, nhưng có thể hình thành các “đảo” peer. Plumtree-style hybrid gửi full message chủ động qua một cây nhỏ và gửi message ID lười qua overlay; node thấy ID lạ hỏi peer lấy nội dung. Khi cây gãy, lazy gossip phát hiện thiếu và hỗ trợ sửa overlay.

Peer-sampling service duy trì partial view thay vì lưu danh sách toàn cluster. HyParView giữ active view nhỏ dùng để truyền tin và passive view lớn hơn làm nguồn thay thế; các node định kỳ shuffle membership. Khi peer active hỏng, node chọn peer khác từ passive view. Quá ít overlap làm mạng dễ thành đảo; quá nhiều overlap tăng chi phí duy trì.

Khi node chọn peer thay thế, peer đó có thể từ chối nếu active view đã đủ lớn. Node mới cần được ưu tiên khi view của nó đang rỗng để nó gia nhập topology; điều này giúp bootstrap và hồi phục nhanh, nhưng có thể khiến một peer hiện tại bị thay ra. Chất lượng peer sampling vì thế không chỉ là số peer giữ được, mà còn là tốc độ overlay quay lại trạng thái liên thông sau churn.

| Tình huống | Cơ chế phù hợp |
| --- | --- |
| Sửa key đang được đọc | Read repair |
| So replica giống nhau mà không truyền full values | Digest read |
| Giao lại update sau outage ngắn | Hinted handoff |
| Tìm vùng lệch dù key ít được đọc | Merkle reconciliation |
| Xác định chính xác write sequence bị thiếu | Bitmap version vector |
| Lan metadata qua topology động | Gossip hoặc hybrid overlay |

Các cơ chế có thể phối hợp. Chúng không tự giải quyết concurrent values; hệ thống vẫn cần version order, merge hoặc giữ conflict cho application. Cũng cần giới hạn repair bandwidth để đồng bộ không đẩy tải lên cao rồi làm replication trễ thêm.

## Chọn repair theo phần sai cần tìm

Các cơ chế anti-entropy khác nhau ở phạm vi chúng phải kiểm tra, mức lịch sử chúng nhớ được và độ bao phủ dữ liệu. Ba câu hỏi này giúp chọn cơ chế phù hợp hơn là chỉ hỏi “cơ chế nào nhanh nhất”.

| Ưu tiên | Cơ chế thường dùng | Đổi lại |
| --- | --- | --- |
| Chỉ đồng bộ dữ liệu đang được đọc | Read repair | Key lạnh có thể lệch lâu vì chưa ai đọc chúng. |
| Giao lại một số write bị lỡ sau outage ngắn | Hinted handoff hoặc bitmap version vector | Cần giữ hint/log đủ lâu; nếu quá hạn hoặc bị truncate, không còn sự kiện để replay. |
| Tìm lệch trên cả keyspace, kể cả dữ liệu ít truy cập | Merkle tree | Phải quét hoặc dựng hash theo vùng, tốn I/O, CPU và metadata; cây cần được làm mới khi dữ liệu đổi. |
| Phát tán metadata nhanh qua cụm lớn | Gossip/hybrid overlay | Hội tụ có tính xác suất; fanout và thời gian phát tán quyết định traffic, độ trễ và nguy cơ bỏ sót. |

Có thể ghép các cách này thành nhiều lớp: replication chính đưa write tới các node đang hoạt động; hint hoặc log bù sự kiện bị lỡ trong thời gian ngắn; Merkle reconciliation tìm phần lệch còn sót trên phạm vi rộng; gossip phát tán metadata để các node biết cần repair ở đâu. Dù chọn cách nào, phải có quy tắc cho node offline lâu hơn thời gian giữ log và cho tombstone đã xóa, nếu không repair có thể không tìm được lịch sử thiếu hoặc làm dữ liệu đã xóa xuất hiện lại.

## Witness và session

Trong thiết kế **witness replica** của chương consistency, copy replica giữ record đầy đủ; witness thường chỉ ghi nhận metadata cho biết write đã xảy ra. Witness đó không thể tự trả record cho application. Nếu quorum cần nó trong lúc quá ít copy replica còn sống, witness phải được nâng tạm thành nơi giữ record thật; sau khi copy replica hồi phục, repair đưa chúng lên đúng version rồi có thể bỏ bản tạm.

Ví dụ nhóm `[1c, 2c, 3w]` có hai copy và một witness. Nếu `2c` không phản hồi, write có thể được lưu ở `1c` và tạm thời ở `3w`. Khi `2c` quay lại, repair chép dữ liệu về; chỉ sau đó `3w` mới quay lại vai trò witness. Cơ chế này chỉ giữ invariant khi write/read dùng majority và mọi quorum có ít nhất một bản dữ liệu thật—metadata-only witness không thay thế record.

Session token/version là một cách khác để giữ trải nghiệm của **cùng client**: sau khi đã ghi hoặc đọc tới version `v`, lần đọc sau có thể yêu cầu replica đạt ít nhất `v` hoặc chờ catch-up. Đây là session guarantee; nó không tự biến mọi read trong hệ thống thành linearizable. Nếu ứng dụng chấp nhận stale read, hãy thể hiện rõ điều đó trong hành vi sản phẩm.

*Database Internals*, Ch.11 PDF pp.370–378 và Ch.12 PDF pp.381–401, giải thích eventual/tunable consistency, quorum, witness, CRDT, read repair, digest, hinted handoff, Merkle tree, bitmap version vector và dissemination. *Designing Data-Intensive Applications*, 2nd ed., Ch.6 PDF pp.253–260, 261–266, đi sâu leaderless reads/writes, quorum edge cases, performance, multi-region và version vector; Ch.8 PDF pp.326–327 giải thích vì sao local lock/CAS không giải quyết write trên nhiều replica, và vì sao chỉ thao tác commute mới merge được theo thứ tự khác nhau mà vẫn tránh lost update.

Để xem một sản phẩm áp dụng các ý tưởng đó ra sao, đọc tài liệu chính thức [Cassandra Dynamo consistency levels](https://cassandra.apache.org/doc/stable/cassandra/architecture/dynamo.html), [hints](https://cassandra.apache.org/doc/stable/cassandra/managing/operating/hints.html), [repair](https://cassandra.apache.org/doc/stable/cassandra/managing/operating/repair.html) và [tombstones](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/compaction/tombstones.html). Đây là hành vi Cassandra 5.x, không phải quy tắc chung cho mọi database.

## Tự kiểm tra

**R+W>N đủ chứng minh linearizability?** Không; cần các assumptions về replication và conflict/order.

**Vector clock incomparable nói gì?** Hai update là concurrent; application cần merge hoặc conflict policy.

**Xóa tombstone sớm có nguy cơ gì?** Replica cũ có thể mang dữ liệu đã xóa quay trở lại.

**Bitmap version vector dùng để làm gì?** Tóm tắt operation nào từng node đã thấy để tìm phần log cần trao đổi; nó không tự quyết định giá trị nào thắng.

**Witness chỉ giữ metadata có thể phục vụ read thay copy replica không?** Không; khi cần tham gia quorum dữ liệu, nó phải giữ bản ghi thật hoặc quorum phải có một copy replica khác.

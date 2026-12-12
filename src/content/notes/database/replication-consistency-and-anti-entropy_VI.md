---
title: "Replica lệch nhau: phát hiện và sửa ra sao?"
category: "Database"
description: "Theo dõi phiên bản bị thiếu, xung đột và thao tác xóa; tìm hiểu quorum, read repair, anti-entropy và giới hạn của hội tụ."
updated: 2026-11-05
translationKey: "database/replication-consistency-and-anti-entropy"
---

Một sản phẩm có ba replica A, B và C. B mất kết nối đúng lúc A nhận các cập nhật mới. Khi B quay lại, dữ liệu của nó vẫn đọc được, nhưng đó chưa chắc là dữ liệu đúng với trạng thái hiện tại của hệ thống. Database cần trả lời hai câu hỏi riêng: **bản nào đang khác, và phải hợp nhất chúng theo quy tắc nào?**

Ta sẽ theo dõi hai loại khác biệt: hai chỉnh sửa cùng dựa trên một phiên bản cũ, và một replica bỏ lỡ cả cập nhật lẫn thao tác xóa. Chúng giúp phân biệt ba trạng thái thường bị gọi chung là “dữ liệu lệch”.

## Thiếu, cũ và xung đột là ba chuyện khác nhau

Giả sử một record có phiên bản đầu **v1**.

- **Thiếu (missing):** replica chưa có record hoặc chưa có một phiên bản cần thiết.
- **Cũ (stale):** replica có một phiên bản đứng trước phiên bản mới hơn mà ta đã xác định được.
- **Xung đột (conflicting):** có hai phiên bản mà lịch sử nhân quả chưa cho biết phiên bản nào thay thế phiên bản kia.

Một record cũ có thể sửa được bằng cách phát lại cập nhật sau nó. Xung đột cần một quy tắc chọn hoặc gộp giá trị. Nếu chỉ so payload, ta không biết một giá trị là cũ, mới hay được tạo độc lập.

Tình trạng này có thể xảy ra dù từng lần ghi riêng lẻ đều hợp lệ. Replica A và B không trao đổi được trong một khoảng thời gian, nên mỗi bên chỉ nhìn thấy một phần lịch sử.

## Version vector phát hiện quan hệ nhân quả

Một **version vector** ghi bộ đếm theo replica. Mỗi lần A tạo phiên bản, bộ đếm của A tăng; B làm tương tự với bộ đếm của B. Các con số không phải thời gian. Chúng trả lời câu hỏi: phiên bản này đã biết những cập nhật nào?

Figure 6-14 cho thấy hai client ghi cùng một key nhưng ba node nhận message khác thứ tự: một node chỉ nhận A, node thứ hai nhận A rồi B, node thứ ba nhận B rồi A. Nếu cứ ghi đè theo thứ tự đến, replica có thể không thống nhất. Conflict có thể được phát hiện ngay lúc ghi hoặc chỉ lộ ra sau đó khi read repair, hinted handoff hay anti-entropy so các replica. Vì vậy, một node đã nhận write không có nghĩa toàn bộ cụm đã thấy hoặc đã hợp nhất write ấy.

Giả sử cả hai replica bắt đầu từ **status=draft** với vector **{A:1, B:0}**. Sau đó:

1. A đổi trạng thái thành **approved**. Phiên bản của A là **{A:2, B:0}**.
2. B vẫn chưa nhận thay đổi ấy. Dựa trên **draft**, B đổi trạng thái thành **review**. Phiên bản của B là **{A:1, B:1}**.
3. Khi hai phiên bản gặp nhau, so từng thành phần: phiên bản A có bộ đếm A lớn hơn nhưng bộ đếm B nhỏ hơn. Không vector nào lớn hơn hoặc bằng vector còn lại ở mọi thành phần.

Hai phiên bản vì vậy **không thể sắp theo quan hệ nhân quả đã biết**. Chúng là concurrent: mỗi bên ghi một thay đổi mà bên kia chưa thấy.

| Phiên bản | Vector | Điều ta biết |
| --- | --- | --- |
| Trạng thái ban đầu | {A:1, B:0} | Cả A và B đều bắt đầu từ đây |
| A ghi approved | {A:2, B:0} | A đã tạo thêm một phiên bản |
| B ghi review từ dữ liệu cũ | {A:1, B:1} | B chưa thấy lần ghi mới của A |

Nếu B nhận **{A:2, B:0}** trước khi sửa, vector của lần ghi mới ở B sẽ là **{A:2, B:1}**. Nó bao gồm toàn bộ lịch sử của A và đứng sau phiên bản A theo quan hệ nhân quả. Khi ấy B đã sửa trên dữ liệu mới nhất mà nó biết.

Trong mô hình đơn giản, vector **x** đứng trước **y** khi mọi thành phần của **x** không lớn hơn thành phần tương ứng của **y**, và có ít nhất một thành phần nhỏ hơn. Vector bằng nhau biểu thị cùng ngữ cảnh phiên bản. Nếu mỗi vector đều lớn hơn vector kia ở một thành phần khác nhau, ta chưa thể nói bản nào “mới hơn”.

Version vector **phát hiện** quan hệ phiên bản; nó không tự quyết định giá trị nào đúng. Hệ thống có thể chọn last-write-wins, giữ cả hai nhánh để ứng dụng xử lý, hoặc gộp theo quy tắc của kiểu dữ liệu. Last-write-wins dễ hội tụ nhưng timestamp có thể lệch và làm mất một cập nhật. Gộp tự động chỉ đúng nếu quy tắc đó giữ được ý nghĩa dữ liệu. Các dạng CRDT có quy tắc riêng cho một số kiểu dữ liệu; chúng không tự bảo vệ mọi ràng buộc nghiệp vụ. Xem thêm [consistency model](../distributed-consistency-models/) và [replica, quorum, conflict, anti-entropy ở mức chuyên sâu](../distributed-replication-quorums-and-anti-entropy/).

Tên **last-write-wins** dễ làm ta tưởng hệ thống biết lần ghi nào thật sự xảy ra sau. Nhưng với hai write concurrent, không có quan hệ nhân quả “lần cuối”; timestamp lớn hơn chỉ là luật tie-break. Nếu timestamp đến từ đồng hồ tường, một node nhanh giờ có thể khiến write của node khác bị bỏ, kể cả khi write bị bỏ xảy ra sau theo thực tế. Các replica có thể cùng hội tụ về một giá trị nhưng một thay đổi đã được ACK vẫn mất.

Nếu không muốn bỏ ngay một nhánh, database có thể giữ các giá trị concurrent như **siblings** và trả về nhiều giá trị khi đọc. Client hoặc quy tắc dữ liệu sẽ merge rồi ghi lại với causal context để nói nó đã thấy nhánh nào. Nếu hai nơi cùng resolve mà không thấy resolution còn lại, chính các resolution cũng có thể thành một conflict mới. Chi tiết causal context và kiểu dữ liệu merge nằm trong bài [quorum, conflict và anti-entropy chuyên sâu](../distributed-replication-quorums-and-anti-entropy/).

### Giữ nhiều phiên bản hay tự chọn một phiên bản?

Hãy tưởng tượng hai người cùng sửa tiêu đề wiki từ **A** thành hai nội dung khác nhau: người thứ nhất ghi **B**, người thứ hai ghi **C** khi vẫn đang đọc bản **A**. Cả hai leader có thể đã báo ghi thành công. Khi replication gặp nhau, database phát hiện hai write **concurrent**—không bên nào biết write kia lúc mình ghi—chứ không nhất thiết hai người đã gõ đúng cùng một thời điểm.

**Last-write-wins (LWW)** chọn một nhánh theo timestamp và âm thầm bỏ nhánh còn lại. Khi timestamp bằng nhau, hệ thống có thể dùng một quy tắc phụ ổn định, chẳng hạn so giá trị; kết quả khi đó có thể lặp lại nhưng vẫn không có nghĩa là lựa chọn đúng theo nghiệp vụ. Đồng hồ logic có thể giúp đặt thứ tự nhân quả mà không phụ thuộc hoàn toàn vào độ chính xác của đồng hồ tường; nếu hai write vẫn concurrent, hệ thống vẫn cần một tie-break hoặc quy tắc merge. Dù chọn cách nào, LWW không khôi phục nội dung của write bị bỏ. Xem bài [đồng hồ vật lý, đồng hồ logic và ID database](../physical-logical-clocks-and-database-ids/).

**Giữ siblings để xử lý thủ công** tránh bỏ dữ liệu ngay: database trả cả **B** và **C**, rồi ứng dụng hoặc người dùng chọn/gộp kết quả và ghi lại kèm causal context. Điều đó làm API đọc phức tạp hơn vì một record có thể có nhiều giá trị, đồng thời đẩy phần chọn lựa sang ứng dụng. Hỏi người dùng trong mọi conflict cũng dễ gây mệt và khó hiểu. Gộp kiểu “lấy tất cả” có thể sai ý nghĩa: nếu một replica xóa **Book** còn replica kia xóa **DVD** khỏi giỏ hàng cũ `{Book, DVD}`, phép union đơn giản có thể làm cả hai món xuất hiện lại. Cần biểu diễn cả thao tác xóa và những lần thêm mà thao tác ấy đã nhìn thấy. Bài [quorum, conflict và anti-entropy chuyên sâu](../distributed-replication-quorums-and-anti-entropy/) giải thích cách metadata theo kiểu dữ liệu giúp merge.

**Tự merge theo kiểu dữ liệu** có thể cho mọi replica cùng kết quả khi chúng đã nhận cùng tập write, dù message tới theo thứ tự khác nhau. Tính chất hội tụ này thường gọi là **strong eventual consistency**; nó không tự bảo đảm giới hạn hay quy tắc kinh doanh. Ví dụ, nếu danh sách chỉ được có tối đa năm mục mà hai replica cùng thêm vượt giới hạn, hệ thống vẫn phải từ chối hoặc bỏ một mục, hoặc phối hợp trước để chia quyền thêm. Với một invariant như số dư không âm, hội tụ không thay thế transaction/coordination.

### Conflict có thể nằm giữa nhiều record

Không phải conflict nào cũng là hai người ghi hai giá trị khác nhau vào cùng một cột. Hai người có thể cùng kiểm tra một phòng họp còn trống rồi thêm hai hàng đặt phòng cho các khoảng giờ chồng lên nhau. Hai insert vào hai record riêng không nhất thiết tạo cùng-key conflict để LWW phát hiện, nhưng vẫn vi phạm invariant “mỗi phòng chỉ có một cuộc họp tại một thời điểm”. Cần ràng buộc hoặc transaction có thẩm quyền trên toàn phạm vi phòng và thời gian; kiểm tra ở ứng dụng trước rồi insert sau vẫn có thể đua nhau.

## Lần theo một thao tác xóa bị bỏ lỡ

Bây giờ xét record **customer:42**. Ban đầu A, B, C đều có **plan=trial** ở phiên bản **v1**. B mất kết nối. Trong lúc đó A đổi gói thành **pro**, rồi xóa khách hàng; A và C đã nhận thao tác xóa. Khi B quay lại:

| Replica | Trạng thái trước repair |
| --- | --- |
| A | Không còn record; có metadata cho biết record đã bị xóa |
| C | Không còn record; có metadata xóa tương ứng |
| B | Vẫn còn plan=trial ở v1 |

Nếu database chỉ nhìn thấy “A không có record, B có record”, nó chưa biết đó là một thao tác xóa hay A vốn chưa từng có bản ghi. Hệ thống cần giữ lịch sử của delete. Một **tombstone** là dấu xóa có phiên bản: nó nói “record này đã bị xóa ở đây”, chứ không chỉ nói “không tìm thấy giá trị”.

Sau khi B quay lại, các replica có thể so metadata để nhận ra B thiếu các thay đổi sau **v1**, rồi chuyển trạng thái cần thiết tới B. Tùy giao thức, quá trình đó có thể bắt đầu khi B đọc key, trong một đợt đồng bộ nền hoặc khi so sánh một vùng key. Sau repair, B cũng không còn trả **plan=trial**.

| Bước repair | A và C | B |
| --- | --- | --- |
| Trước khi B quay lại | Có tombstone phiên bản sau v1 | Còn giá trị cũ v1 |
| So key hoặc vùng chứa key | Phát hiện lịch sử khác nhau | Cần nhận trạng thái mới |
| Sau khi repair | Giữ metadata xóa theo chính sách | Không còn trả record đã xóa |

Tombstone phải được giữ đủ lâu để replica cũ không thể quay lại và làm sống lại record. Nhưng một replica có thể offline lâu tùy ý, nên thời gian giữ hữu hạn không thể tự chứng minh rằng mọi node cũ đã cập nhật. Trước khi bỏ tombstone, hệ thống cần biết các replica liên quan đã vượt qua mốc đó, hoặc từ chối dùng bản sao quá cũ và bootstrap lại từ snapshot hiện hành. Nếu bỏ dấu xóa trong khi B vẫn giữ **v1**, lần đồng bộ sau có thể coi bản của B là dữ liệu chưa thấy và phục hồi record đã xóa.

Đây là chỗ **repair và retention gắn với nhau**: nếu hệ thống xóa cả giá trị lẫn lịch sử xóa quá sớm, repair không còn đủ thông tin để phân biệt “đã bị xóa” với “chưa được sao chép”.

## Repair theo key và theo vùng

**Read repair** có cơ hội phát hiện lệch khi ứng dụng đọc một key từ nhiều replica. Database so phiên bản, trả kết quả theo chính sách rồi gửi dữ liệu hoặc metadata cần thiết tới replica cũ. Nếu repair hoàn tất trước khi response được trả, lần đọc hiện tại có thể chậm hơn nhưng các replica được tham gia đọc đã tiến gần nhau hơn. Nếu repair chạy nền sau response, người dùng nhận kết quả sớm hơn nhưng một lần đọc gần đó vẫn có thể gặp replica chưa sửa.

Read repair chủ yếu giúp key đang được đọc. Một key ít truy cập có thể lệch lâu. Vì vậy nhiều hệ thống còn chạy **anti-entropy** nền để so các replica ngay cả khi ứng dụng không đọc những key đó.

Để tránh truyền toàn bộ dữ liệu, hai replica có thể so digest (bản tóm tắt hoặc hash) trước. Nếu digest khác, chúng so sâu hơn để tìm phần lệch. **Merkle tree** chia keyspace thành các vùng có hash: khi hash gốc khác nhau, hai bên đi xuống những nhánh khác nhau cho tới khi định vị được vùng cần đồng bộ. Hash chỉ giúp tìm nơi có khác biệt; nó không chỉ ra giá trị nào thắng. Muốn repair đúng, vẫn cần đọc version metadata và áp dụng quy tắc giải quyết xung đột.

**Hinted handoff** xử lý một tình huống khác: replica đích tạm thời không nhận được write, nên một node khỏe giữ lời nhắc để giao write đó sau. Hint giúp rút ngắn thời gian thiếu bản sao, nhưng không nhất thiết là một replica đầy đủ có thể phục vụ mọi lần đọc. Hint có thể hết hạn hoặc node giữ hint có thể hỏng; một đợt anti-entropy vẫn cần tìm các khác biệt còn sót.

| Cơ chế | Bắt đầu từ đâu? | Có thể bỏ sót điều gì? |
| --- | --- | --- |
| Read repair | Key/range ứng dụng đang đọc | Dữ liệu lạnh chưa được đọc |
| Digest hoặc Merkle reconciliation | Phần keyspace được đem ra so | Không tự giải quyết nội dung xung đột |
| Hinted handoff | Write chưa giao được tới replica đích | Hint hết hạn hoặc node giữ hint mất dữ liệu |
| Đồng bộ lại từ snapshot | Replica quá cũ để catch up an toàn | Cần truyền và kiểm tra lại lượng dữ liệu lớn |

Các chi tiết về digest read, hinted handoff, sloppy quorum, Merkle tree và repair metadata nằm trong [bài chuyên sâu về quorum và anti-entropy](../distributed-replication-quorums-and-anti-entropy/).

## Quorum giao nhau cần những giả định nào?

Gọi **N** là số replica của một key, **W** là số replica phải xác nhận một write, và **R** là số replica được hỏi khi đọc. Trong mô hình cố định, nếu **R + W > N**, tập phản hồi của read và write phải giao nhau.

Với **N=3, W=2, R=2**, một write đã được hai replica xác nhận và một read hỏi hai replica thì hai tập có ít nhất một node chung. Nếu mọi replica trong ví dụ cùng giữ một bản dữ liệu nhất quán, phản hồi được tính đúng theo protocol, và read có quy tắc chọn phiên bản có thể nhận ra bản mới, node chung là đường để read thấy write đã xác nhận.

Công thức chỉ nói về **giao nhau của tập node**. Muốn suy ra điều gì từ đó, protocol còn cần các giả định: membership và tập replica không đổi giữa write với read; W/R đếm đúng loại xác nhận mà hệ thống quy định; read so version đủ để chọn hoặc giữ bản mới; failover không vứt bỏ mất lịch sử cần thiết; và việc đổi placement không làm mất overlap. Nếu xác nhận chỉ có nghĩa là “đã nhận trong bộ nhớ”, nó không tự chứng minh dữ liệu đã bền sau mất điện. Nếu hệ dùng sloppy quorum trên các node ngoài tập sở hữu key, công thức theo tập replica chính không còn áp dụng nguyên trạng.

Một write timeout cũng cần được phân biệt với write đã đủ W xác nhận. Ví dụ trong **N=3**, update mới chỉ tới A rồi timeout; A giữ **v2**, còn B và C giữ **v1**. Lần đọc hỏi **{A,B}** có thể thấy **v2**, lần đọc sau hỏi **{B,C}** có thể thấy **v1**, nếu giao thức cho phép trả về và không chặn để repair. **R+W>N** không giúp lần ghi chưa đạt W như thể nó đã được xác nhận.

Ngay cả khi quorum hoạt động đúng, giao nhau không tự tạo **linearizability**. Các ghi đồng thời vẫn có thể xung đột; giao thức phải có quy tắc thứ tự và quyết định đọc phù hợp. Một thành viên chung chỉ là một phần của lập luận an toàn. Bài [consistency model](../distributed-consistency-models/) và bài [quorum/repair chuyên sâu](../distributed-replication-quorums-and-anti-entropy/) đi sâu hơn vào các điều kiện này.

## Hội tụ không đồng nghĩa với giữ đúng quy tắc kinh doanh

Giả sử cửa hàng chỉ còn một vé. Trong lúc hai vùng mất liên lạc, replica A và replica B đều đọc được **available=1**. Mỗi vùng chấp nhận một đơn mua vé cuối cùng. Khi kết nối trở lại, hai replica có thể trao đổi đầy đủ các cập nhật và cùng đi đến một trạng thái hội tụ. Nhưng hệ thống đã bán hai vé trong khi chỉ có một.

**Hội tụ** nói rằng các replica cuối cùng đi tới trạng thái giống nhau theo một quy tắc merge. **Invariant nghiệp vụ** nói trạng thái có được phép theo quy tắc của sản phẩm hay không. Hai khái niệm không thay thế nhau: mọi replica có thể đồng ý về một kết quả sai.

Nếu invariant “không bán vượt số vé” phải giữ ngay cả khi các vùng tách mạng, hệ thống cần một điểm phối hợp hoặc một cách chia quyền bán có giới hạn, chẳng hạn transaction/conditional update trên một authority chung hoặc cấp trước quota cho từng vùng. Nếu mỗi vùng được tự do nhận mọi đơn, việc merge sau đó không thể thu hồi vé mà khách hàng đã được xác nhận. Lựa chọn phụ thuộc vào việc sản phẩm có chấp nhận từ chối giao dịch khi mất liên lạc hay không.

## Redis cho thấy WAIT thêm một xác nhận, không xóa mọi rủi ro

Redis Open Source dùng replication bất đồng bộ theo mặc định. **WAIT** chờ các replica nhận những lệnh ghi trước đó trên cùng kết nối và trả về số replica đã xác nhận; client cần so con số trả về với mức mình yêu cầu. Lệnh này cải thiện khả năng write còn tồn tại sau lỗi, nhưng không biến Redis thành hệ thống nhất quán mạnh: write vẫn có thể mất khi failover, tùy cấu hình persistence và replica được promote. Redis Cluster cũng nêu rõ rằng do dùng replication bất đồng bộ, các cửa sổ mất acknowledged write vẫn tồn tại. Xem [WAIT](https://redis.io/docs/latest/commands/wait/), [Redis Open Source replication](https://redis.io/docs/latest/operate/oss_and_stack/management/replication/) và [Redis Cluster specification](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/).

Đọc tiếp [replication topology và log](../replication-topologies-and-log-formats/), [lag, session guarantee và failover](../replication-lag-session-guarantees-and-failover/), rồi tới [quorum và anti-entropy chuyên sâu](../distributed-replication-quorums-and-anti-entropy/).

## Tự kiểm tra

**Hai version vector không so sánh được cho ta biết giá trị nào đúng?** Chúng cho biết hai nhánh không có quan hệ trước–sau được ghi nhận. Ta vẫn cần conflict policy, merge theo nghiệp vụ hoặc giữ cả hai để ứng dụng quyết định.

**B có thể giữ plan=trial sau khi A đã xóa record không?** Có, nếu B offline. Khi quay lại, tombstone hoặc metadata xóa phải còn đủ để repair B. Nếu dấu xóa đã bị xóa quá sớm, dữ liệu cũ có thể được phục hồi nhầm.

**Tại sao hai replica hội tụ vẫn có thể bán quá số vé?** Vì merge có thể làm cả hai cùng giữ hai đơn đã chấp nhận. Hội tụ làm trạng thái giống nhau; nó không quay lại và thực thi invariant mà mỗi vùng đã bỏ qua.

Nguồn đọc: *Designing Data-Intensive Applications*, ấn bản 2, chương 6, PDF pp.246–266; *Database Internals*, chương 11–12, PDF pp.365–402; tài liệu Redis Open Source về WAIT, replication và Redis Cluster.

---
title: "Consistency model: hệ thống hứa gì với lần đọc và ghi?"
category: "Database"
description: "Đọc lịch sử đọc ghi để phân biệt linearizability, sequential, causal, session và eventual consistency."
updated: 2026-11-23
translationKey: "database/distributed-consistency-models"
---

Khi một giá trị được lưu trên nhiều node, câu hỏi khó không chỉ là “có bao nhiêu bản sao?”. Ta còn cần biết: sau khi một lần ghi thành công, client khác có thể đọc giá trị cũ bao lâu; hai lần ghi chồng lấn có thể được sắp theo thứ tự nào; và một client có thấy lại dữ liệu cũ sau khi đã thấy dữ liệu mới hay không. **Consistency model** là hợp đồng mô tả những lịch sử đọc/ghi nào hệ thống cho phép.

Ta dùng một register `x`, ban đầu bằng `0`, để theo dõi ví dụ. Một thao tác có thời điểm bắt đầu và kết thúc. Hai thao tác không chồng lấn nếu thao tác trước đã trả lời xong trước khi thao tác sau bắt đầu; nếu chúng chồng lấn thì hệ thống có thể có nhiều cách sắp hợp lệ.

## Từ register an toàn đến thứ tự đọc/ghi

Khi một write đang diễn ra đồng thời với read, các model register đặt giới hạn khác nhau lên kết quả:

- **Safe register:** một read chồng lấn write có thể trả về bất kỳ giá trị hợp lệ nào của register. Bảo đảm này yếu, nhưng mô tả rõ điều gì có thể xảy ra khi không có quy tắc đồng bộ.
- **Regular register:** read chồng lấn write có thể trả về giá trị trước write hoặc giá trị đang được ghi; một read không chồng lấn phải thấy write gần nhất đã hoàn tất.
- **Atomic register:** mọi thao tác trông như được đặt vào một thứ tự tuần tự duy nhất, phù hợp với thứ tự thời gian của các thao tác không chồng lấn. Đây là cách diễn đạt gần với linearizability cho một register.

Xét `x` là số nguyên, ban đầu bằng `0`, trong lúc một client đang ghi `1`. Nếu read chồng lấn lần ghi đó, **safe register** có thể trả về bất kỳ số nào trong miền của `x`, chẳng hạn `7`; nếu `x` là bit, các read lặp lại thậm chí có thể nhấp nháy giữa `0` và `1`. **Regular register** chỉ được trả `0` hoặc `1`: giá trị cũ gần nhất hoặc giá trị của lần ghi đang diễn ra. Với **atomic register**, có một ranh giới logic duy nhất: read được xếp trước ranh giới thấy `0`, read được xếp sau thấy `1`, và mọi client quan sát kết quả theo thứ tự tương thích với thời gian thực. Khi không có write chồng lấn, cả ba model đều phải trả write gần nhất đã hoàn tất.

Các tên này mô tả hành vi quan sát được, không nói hệ thống dùng thuật toán nội bộ nào. Một hệ thống phân tán thường phải dùng message, log hoặc quorum để làm cho các bản sao tạo ra hành vi mong muốn.

**Strict consistency** là mô hình lý tưởng mạnh hơn: mọi write có hiệu lực tức thời trên toàn hệ thống theo một global clock, nên mọi read bắt đầu sau write phải thấy nó. Mạng hữu hạn tốc độ và các node ở xa khiến mô hình này không thể triển khai đúng nghĩa. Linearizability thực tế hơn: mỗi thao tác có một linearization point trong khoảng gọi–trả lời, vì vậy write chỉ cần trở nên nhất quán tại một điểm hợp lệ trong lúc operation đang chạy.

## Linearizability: giữ cả thứ tự thời gian thực

Linearizability yêu cầu mỗi thao tác có thể được xem như xảy ra tại một điểm nằm giữa lúc gọi và lúc trả lời. Điểm đó gọi là **linearization point**. Nếu một write hoàn tất trước khi read bắt đầu, read phải phản ánh write đó hoặc một write đứng sau nó trong thứ tự hợp lệ; nó không thể quay về trạng thái cũ hơn.

Xét `x = 0` ban đầu. Dưới đây là cùng một lịch gọi–trả lời; chỉ kết quả của lần đọc thay đổi:

| Thời điểm | Sự kiện |
| --- | --- |
| `t1` | A gọi `write(x, 1)`; thao tác vẫn đang chạy |
| `t2` | B gọi `write(x, 2)` |
| `t3` | B nhận kết quả thành công |
| `t4` | C gọi `read(x)` |
| `t5` | C nhận kết quả đọc |
| `t6` | A nhận kết quả thành công |

**Lịch hợp lệ:** C đọc được `1`. Vì B hoàn tất trước khi C bắt đầu, mọi thứ tự hợp lệ phải đặt B trước C. Nhưng A chồng lấp cả B lẫn C nên có thể đặt A sau B và trước C: `B → A → C`. Khi đó C đọc `1`, nên lịch này linearizable. Thứ tự B trả lời trước A không ép B phải là write cuối cùng.

**Lịch bị cấm:** nếu cùng các mốc thời gian trên mà C đọc được `0`, không có thứ tự hợp lệ nào giải thích được kết quả. B phải đứng trước C vì hai thao tác không chồng lấp. Nếu A đứng trước B, giá trị mới nhất là `2`; nếu A đứng giữa B và C, giá trị mới nhất là `1`; nếu A đứng sau C, giá trị tại C vẫn là `2`. Không trường hợp nào cho phép đọc lại giá trị ban đầu `0`.

Vì vậy, đừng suy thứ tự tuần tự chỉ từ thứ tự các response. Hãy vẽ khoảng gọi–trả lời: thao tác không chồng lấp bị buộc theo thời gian thực, còn thao tác chồng lấp có thể được xếp theo hơn một cách. Đây chính là lúc lịch sử và các thứ tự ứng viên giúp ta kiểm tra linearizability.

Linearizability giúp ứng dụng suy luận về một object như thể chỉ có một bản sao được cập nhật tuần tự. Trong một hệ thống nhân bản chịu lỗi, để giữ bảo đảm đó thường cần các node phối hợp; đổi lại là thêm độ trễ, nhất là khi phải đi qua mạng, và có thể ngừng nhận một số thao tác khi không liên lạc được với quorum. Bảo đảm trên từng object riêng không tự tạo transaction nguyên tử trên nhiều object.

Bảo đảm về thời điểm đọc quan trọng với các quyết định như giữ một tên người dùng duy nhất, cấp chiếc ghế cuối cùng hay lấy một lock: nếu hai client cùng đọc trạng thái cũ “còn trống” từ hai replica khác nhau, cả hai có thể cùng nghĩ mình thắng. Database cần một điểm quyết định chung cho thao tác cạnh tranh đó. Không phải mọi invariant đều cần linearizability; một số ràng buộc như kiểm tra thuộc tính hoặc khóa ngoại có thể được giữ bằng cơ chế transaction khác. Điều cần xác định là invariant nào phụ thuộc vào việc mọi client thấy cùng một cập nhật mới nhất.

Một thao tác atomic write thay giá trị mà không đọc điều kiện cũ; **compare-and-swap (CAS)** chỉ đổi giá trị nếu nó vẫn bằng giá trị mà caller đã quan sát. CAS hữu ích để publish một kết quả tính trước, nhưng nếu giá trị đổi `A → B → A`, CAS chỉ so giá trị sẽ không nhận ra trạng thái trung gian (**ABA problem**). Khi lịch sử thay đổi cũng quan trọng, cần version/tag đi cùng giá trị thay vì chỉ so payload.

RIFL làm rõ các điều kiện để cơ chế retry một RPC vẫn đúng: client ID được cấp bằng lease; mỗi request có sequence tăng dần; completion object được lưu bền vững cùng record; và tạo completion object phải atomic với mutation của record. Khi retry tới, server trả kết quả trong completion object thay vì áp dụng mutation lần nữa. Completion object được giữ đến khi client xác nhận sẽ không retry nữa hoặc server xác định client đã crash; khi lease hết hạn, request từ client cũ không được commit và metadata của lease có thể được garbage-collect. Nếu completion object và mutation không atomic, crash ở giữa vẫn có thể tạo trạng thái “effect đã chạy nhưng dedup record chưa có”. RIFL là một thiết kế cho linearizable RPC, không phải bảo đảm tự có của transport.

## Serializability và linearizability trả lời hai câu hỏi khác nhau

**Serializability** hỏi liệu kết quả của các transaction đồng thời có tương đương với một thứ tự chạy tuần tự nào đó hay không. Nó cho phép transaction nhiều bước và có thể bảo vệ invariant qua nhiều hàng hoặc object. Nhưng thứ tự tuần tự được chọn không nhất thiết phải khớp với thời gian thực.

**Linearizability** hỏi về thứ tự thời gian thực: nếu thao tác A đã trả lời trước khi thao tác B bắt đầu, B không được hành xử như thể A chưa xảy ra. Bản thân linearizability trên các thao tác riêng lẻ cũng không tự gom nhiều thao tác thành một transaction nguyên tử. **Strict serializability** kết hợp cả hai: transaction tương đương với một lịch tuần tự và thứ tự đó tôn trọng việc transaction nào hoàn tất trước transaction nào bắt đầu.

Có thể hình dung một lịch serializable nhưng không strict-serializable như sau: ban đầu `x = 0`; `T1` ghi `x = 1`, commit và trả lời xong; sau đó `T2` bắt đầu nhưng đọc được `0`. Kết quả ấy có thể được giải thích bằng thứ tự tuần tự `T2 → T1`, nên chỉ xét tính serializable thì vẫn có một thứ tự hợp lệ; nhưng nó trái với thời gian thực vì `T1` đã hoàn tất trước khi `T2` bắt đầu. Nếu ứng dụng cần “đã báo thành công thì thao tác sau phải thấy nó”, cần bảo đảm recency như linearizability hoặc strict serializability, không chỉ serializability.

## Sequential consistency: một thứ tự chung nhưng có thể cũ

Sequential consistency yêu cầu mọi thao tác phải khớp với cùng một thứ tự toàn cục, đồng thời thứ tự thao tác của từng client được giữ nguyên. Khác linearizability, thứ tự chung đó không phải tôn trọng quan hệ thời gian thực giữa hai client khác nhau.

Ví dụ, A gọi `write(x, 1)` và nhận thành công; sau đó B mới gọi `write(x, 2)`. Sequential consistency vẫn có thể đặt write của B trước write của A trong thứ tự toàn cục, dù điều này không thể xảy ra với linearizability. Điều kiện là thứ tự của mỗi client vẫn được giữ và mọi client quan sát được một lịch sử chung tương thích với thứ tự ấy. Bởi vậy, sequential consistency không đồng nghĩa với “mọi read luôn mới nhất”.

Còn một khác biệt ít thấy hơn: linearizability có thể được ghép từ các object tuyến tính hóa riêng lẻ, nhưng các phần chỉ bảo đảm sequential consistency không phải lúc nào cũng ghép thành một hệ sequentially consistent. Vì vậy, không thể chỉ kiểm tra từng vùng dữ liệu độc lập rồi kết luận toàn bộ hệ có cùng một thứ tự chung.

## Model, protocol và durability là ba lớp cần tách bạch

Consistency model là **đặc tả**: nó nói những lịch sử nào client được phép quan sát. Model không tự nói database dùng leader, quorum, log hay thuật toán consensus nào; đó là chi tiết của **protocol** dùng để thực hiện đặc tả trong một failure model nhất định. Hai database có thể cùng tuyên bố một model nhưng dùng protocol và giới hạn vận hành khác nhau. Ngược lại, tên protocol như “leader” hay “quorum” tự nó chưa chứng minh một model mạnh nào cả.

Có thể thấy ranh giới này qua một vài cách nhân bản. **Single leader** có thể cung cấp read/write linearizable nếu protocol giữ leader hiện tại và bảo đảm lần đọc đã đi sau các write được xác nhận; chỉ route request tới node mang tên leader là chưa đủ nếu trạng thái failover hoặc lease đã cũ. Đọc từ follower bất đồng bộ vẫn có thể trả dữ liệu cũ, còn failover bất cẩn có thể làm mất write đã được xác nhận. **Multi-leader** thường không linearizable vì nhiều node nhận write đồng thời rồi mới xử lý xung đột. **Leaderless quorum** không trở thành linearizable chỉ vì `R + W > N`: cách chọn phiên bản, sửa bản sao, clock và xử lý write cạnh tranh vẫn quan trọng; một thao tác compare-and-swap thường cần consensus. Ngay cả protocol dựa trên consensus cũng phải xác nhận đường đọc đang thấy trạng thái mới nhất; cho đọc trực tiếp từ follower cũ vẫn có thể làm kết quả stale.

**Durability** trả lời câu hỏi khác: sau khi database báo thành công, những loại hỏng hóc nào dữ liệu đó vẫn phải sống sót? Cần biết phạm vi xác nhận là bộ nhớ hay đĩa, một node hay nhiều failure domain, và chuyện gì xảy ra khi failover. Hai thuộc tính này riêng về khái niệm nhưng giao nhau trong lịch sử quan sát: nếu write đã trả thành công, rồi sau failover một read trả về trạng thái cũ hơn write đó, hệ thống vừa làm mất dữ liệu đã xác nhận theo durability contract, vừa vi phạm linearizability nếu cùng failure này nằm trong phạm vi bảo đảm. Vì thế, hãy đọc rõ model, protocol, acknowledgment và failure assumptions thay vì suy ra durability từ chữ `COMMIT`, `quorum` hay `linearizable`.

Cũng cần tách **tính kịp thời (timeliness)** khỏi **tính toàn vẹn (integrity)**. Một replica trả về dữ liệu cũ là vấn đề về tính kịp thời; nếu model cho phép eventual consistency, dữ liệu có thể hội tụ sau khi update được truyền đi. Một index thiếu hàng hoặc một giao dịch làm mất tiền lại là lỗi toàn vẹn: chờ thêm không tự sửa được, cần tìm nguyên nhân và kiểm tra hoặc phục hồi dữ liệu. Eventual consistency cho phép một số lần đọc stale; nó không phải giấy phép làm mất update hay lưu một trạng thái sai. Từ “consistency” vì thế có thể nói về độ mới của dữ liệu hoặc về invariant nghiệp vụ — phải xác định rõ ý nào đang được bảo vệ.

## Causal consistency: giữ quan hệ nguyên nhân

Không phải mọi thao tác đều cần một thứ tự toàn cục. Nếu B được tạo ra sau khi người dùng đọc A và phản hồi lại A, thì B phụ thuộc nhân quả vào A. Causal consistency yêu cầu mọi replica cho thấy A trước B. Nếu hai write độc lập, chúng không có quan hệ happened-before và có thể tới các replica theo thứ tự khác nhau.

Ví dụ trong diễn đàn: Linh đăng câu hỏi `Q`; Minh đọc `Q` rồi đăng trả lời `A`. Một replica không được hiển thị `A` khi chưa hiển thị `Q`, vì người đọc sẽ thấy một câu trả lời không có câu hỏi. Ngược lại, hai người đăng bài độc lập có thể được hiển thị theo thứ tự khác nhau ở những nơi khác nhau.

Vector clock hoặc metadata nhân quả đi kèm thao tác giúp replica biết các dependency nào phải có trước. Nếu update đến sớm hơn dependency, replica có thể giữ nó lại đến khi đủ context. Vector clock cho biết hai nhánh có quan hệ trước-sau hay concurrent; nó không tự chọn cách giải quyết hai nhánh concurrent. Hệ thống cần merge theo nghiệp vụ hoặc giữ nhiều phiên bản cho client.

## Session guarantees: ổn định từ góc nhìn một client

Client-centric model đặt câu hỏi: trong một phiên liên tiếp, client có thể thấy dữ liệu lùi về sau không? Bốn bảo đảm phổ biến là:

- **Read-your-writes:** sau khi client ghi `x = 1`, lần đọc sau của chính client không trả `0`.
- **Monotonic reads:** nếu client đã thấy phiên bản 5, lần đọc sau không trả về phiên bản 3.
- **Monotonic writes:** các write của cùng client được áp dụng theo thứ tự client gửi, tránh một update cũ đến sau và ghi đè update mới.
- **Writes-follow-reads:** write của client giữ quan hệ sau những write mà client đã quan sát qua lần đọc trước.

Một cách triển khai là mang session token hoặc version context theo request và chỉ đọc từ replica đã đạt version đó; nếu chưa có replica phù hợp thì chờ, route sang nơi khác hoặc trả lỗi. Các session guarantee không tự tạo thứ tự giữa hai client khác nhau. Vì vậy, chúng hữu ích cho UX “vừa cập nhật xong thì vẫn thấy cập nhật”, nhưng không thay linearizability cho invariant toàn cục như chỉ cấp một ghế cuối cùng.

Một họ guarantee thường đi cùng là **PRAM/FIFO consistency**: các write do cùng một process phát ra phải được mọi replica thấy theo cùng thứ tự, nhưng write từ hai process khác nhau không nhất thiết có thứ tự chung. Nếu kết hợp PRAM với read-your-writes và monotonic reads, client có thể thấy các cập nhật của mình ổn định mà vẫn không có một lịch sử toàn cục như linearizability. Đây là lý do “mọi người đều thấy các write của tôi theo đúng thứ tự” yếu hơn “mọi người đều đồng ý thứ tự của mọi write”.

## Eventual consistency: hội tụ không có thời hạn cụ thể

Eventual consistency nói rằng nếu một key ngừng nhận update và các replica tiếp tục trao đổi, chúng cuối cùng sẽ hội tụ theo quy tắc giải quyết xung đột. Từ “cuối cùng” không đưa ra giới hạn thời gian. Client có thể đọc stale value trong một khoảng phụ thuộc tải, mạng, repair và chính sách hệ thống.

Hội tụ chỉ cho biết các replica đi tới cùng trạng thái theo quy tắc của hệ thống; nó không chứng minh trạng thái đó đúng với ý định nghiệp vụ. Nếu một write sai được nhân bản đến mọi nơi, các replica có thể đồng ý với cùng dữ liệu sai. Muốn phân biệt bản sao đang trễ với dữ liệu đã sai, cần so ở cùng log position và kiểm tra invariant hoặc đối chiếu với nguồn chuẩn. Bài [Làm sao biết dữ liệu và các bảo đảm vẫn đúng?](/vi/notes/database/database-correctness-testing-and-audits/) trình bày các phép kiểm tra đó.

Nếu hai replica cùng ghi, “giá trị cuối cùng” cần được định nghĩa. Last-write-wins thường so timestamp, nhưng clock lệch có thể khiến bản ghi hợp lệ bị loại. Vector clock phát hiện concurrent versions nhưng để application merge. Một CRDT định nghĩa cấu trúc dữ liệu có phép merge phù hợp để replica đi tới cùng trạng thái khi nhận cùng tập update.

Strong eventual consistency bổ sung điều kiện hội tụ xác định: khi các update hợp lệ đã lan tới mọi nơi, các replica merge thành cùng một trạng thái hợp lệ. Nó không có nghĩa mọi lần đọc trước khi hội tụ đều nhất quán mạnh.

### Ví dụ G-Counter

Ba node giữ vector `[c1, c2, c3]`. Mỗi node chỉ tăng component của chính mình. Ban đầu cả ba có `[0,0,0]`. Khi node 1 tăng một lần và node 3 tăng một lần, chúng có thể lần lượt giữ `[1,0,0]` và `[0,0,1]`. Khi trao đổi, mỗi replica lấy giá trị lớn nhất theo từng component:

`merge([1,0,0], [0,0,1]) = [1,0,1]`

Giá trị đếm là tổng các component, bằng 2. Merge theo max không phụ thuộc thứ tự nhận và lặp lại cùng một state không làm thay đổi kết quả; vì mỗi node chỉ sửa component của nó, hai lần tăng độc lập không ghi đè nhau. PN-Counter dùng hai vector: một cộng các lần tăng và vector kia cộng các lần giảm; giá trị cuối là tổng tăng trừ tổng giảm. Vector metadata tăng theo số participant, nên hệ lớn có thể cần phân tầng lan truyền hoặc thu gọn metadata.

Với register, **last-write-wins (LWW)** chọn giá trị có timestamp lớn hơn; cách merge dễ hội tụ nhưng có thể bỏ mất một giá trị vì clock sai hoặc vì hai update concurrent. **Multi-value register** giữ các nhánh concurrent để ứng dụng chọn/merge, đổi lại cần lưu version context và xử lý conflict. Tính chất merge của CRDT giải quyết cách hội tụ cho một kiểu dữ liệu cụ thể; nó không tự đảm bảo invariant nghiệp vụ như “không bán quá số vé còn lại”.

Với **G-Set**, mỗi replica chỉ thêm phần tử; merge là hợp hai tập nên giao hoán, kết hợp và lặp lại an toàn. Nhưng G-Set không thể xóa. Muốn xóa mà vẫn xử lý replica cập nhật offline, một observed-remove set cần gắn mỗi lần thêm với một tag duy nhất: xóa chỉ vô hiệu hóa những tag mà client đã quan sát. Một lần thêm concurrent chưa được quan sát vẫn có thể còn sau merge — đây là quy tắc cần hiểu trước khi gọi nó là “đã xóa”. Các kiểu JSON CRDT tổng quát hóa ý tưởng này cho map/list lồng nhau, nhưng cần metadata và merge semantics xác định cho từng thao tác; chúng không thay thế validation invariant của ứng dụng.

## CAP, latency và mức dữ liệu trả về

CAP xét tình huống network partition: các node không thể trao đổi. Nếu hệ thống tiếp tục trả lời mọi request ở các phía, có thể phải trả dữ liệu stale hoặc nhận update concurrent. Nếu chỉ phía có quorum được phục vụ để bảo toàn linearizability, phía còn lại có thể từ chối hoặc chờ. Đây là lựa chọn khi partition đang xảy ra, không phải công tắc “chọn hai trong ba” lúc thiết kế.

Figure 11-8 của Newman đặt một service tồn kho ở hai datacenter: mỗi bên có instance và database cục bộ, hai database đồng bộ hai chiều. Khi đường mạng bị partition, một ghi ở DC1 chưa xuất hiện ở DC2. Nếu cả hai phía vẫn đọc và ghi, service còn phục vụ cục bộ nhưng người dùng có thể thấy hai trạng thái khác nhau; nếu thao tác phải dựa trên bản mới nhất, phía thiếu thông tin cần chờ hoặc từ chối. Khi kết nối trở lại, dữ liệu vẫn cần được đồng bộ và xử lý xung đột; hai-way replication không tự tạo một transaction nguyên tử qua cả hai datacenter.


**Consistency** trong CAP có nghĩa chính xác là hành vi linearizable của các thao tác đọc/ghi; nó không phải consistency trong ACID, vốn nói về các invariant dữ liệu. **Availability** cũng có nghĩa hình thức: request tới node không lỗi phải nhận được một response. Định nghĩa này không đặt ra giới hạn độ trễ hữu hạn như một SLO thực tế, và cũng không đơn giản đồng nghĩa với “uptime cao”. CAP tập trung vào network partition; nó không tự trả lời mọi câu hỏi về crash/restart, độ trễ hay durability của sản phẩm.

Ngay cả khi mạng đang hoạt động, consistency mạnh trong hệ thống nhân bản thường cần coordination và có thể tăng latency. **PACELC** diễn đạt trade-off rộng hơn: khi có partition (`P`), chọn availability hay consistency; nếu không có partition (`E`), vẫn có thể đánh đổi latency (`L`) lấy consistency (`C`). Đây là cách nhìn trade-off, không phải lời hứa rằng mọi database chỉ thuộc một trong hai nhãn CP hoặc AP.

Harvest và yield giúp nói về chất lượng phản hồi theo mức độ. **Yield** là tỷ lệ request được phục vụ; **harvest** là mức đầy đủ của kết quả. Một tìm kiếm có thể trả 99/100 kết quả khi một shard không liên lạc được, giữ yield cao nhưng harvest thấp hơn. Cách trả lời từng phần chỉ phù hợp nếu ứng dụng nói rõ dữ liệu nào có thể thiếu; không được âm thầm trình bày kết quả một phần như toàn bộ.

“Không phải tất cả hoặc không gì cả” cũng đúng ở ranh giới thao tác. Một endpoint đọc danh mục có thể trả bản cũ trong ngân sách freshness đã công bố, còn thao tác giữ chỗ hàng phải phối hợp hoặc từ chối nếu không xác nhận được tồn kho hiện tại. Cùng một sản phẩm có thể đặt contract khác nhau cho hai thao tác; gắn nhãn AP hoặc CP cho cả service sẽ che mất điều người gọi thật sự được hứa.

Ví dụ của Newman biến câu hỏi đó thành yêu cầu sản phẩm cụ thể: danh mục tồn kho cũ năm phút có thể vẫn dùng được, nhưng số dư ngân hàng cũ năm phút có thể khiến người dùng tiêu nhiều hơn số tiền hiện có. Một dịch vụ điểm thưởng có thể cho phép hiển thị số dư hơi cũ nhưng vẫn phải ngăn thao tác đổi điểm vượt quá số đã xác nhận. CAP cho ta thấy trade-off tồn tại; hậu quả nghiệp vụ quyết định contract cho từng thao tác.

Sách cũng giải thích vì sao đọc nhất quán qua nhiều node có thể đắt: một lượt đọc giao dịch phải phối hợp để các node không đổi record giữa chừng, thường bằng một cơ chế khóa hoặc coordination tương đương. Lượt đọc phải chờ mạng; nếu partition xảy ra khi một node còn giữ khóa, phục hồi và giải phóng khóa an toàn trở nên khó, còn công việc khác có thể bị chặn. Đây là chi phí của protocol mạnh, không phải lý do để tự viết một distributed lock; hãy dùng database hoặc coordination service có bảo đảm đã hiểu rõ.



Consistency của database cũng không bảo đảm trạng thái ngoài đời đúng với dữ liệu. Nếu một món hàng bị hỏng nhưng sự kiện đó chưa được ghi vào hệ thống, database có thể nhất quán hoàn hảo về một con số đã sai. Cần kiểm kê, ghi nhận điều chỉnh và đối soát để đưa sự thật vật lý trở lại mô hình; replication hay consensus không thể tự quan sát kho hàng.

## Tunable consistency và quorum

Với N replica, một giao thức có thể yêu cầu W replica xác nhận write và R replica trả lời read. Nếu `R + W > N`, hai tập phản hồi giao nhau ít nhất một replica trong mô hình đơn giản. Ví dụ `N=3, W=2, R=2`: write cần hai xác nhận; read hỏi hai node. Quorum có thể chịu một node không sẵn sàng, tùy topology và protocol.

Điều kiện giao nhau không tự chứng minh linearizability. Ta còn cần biết replica xác nhận write đã lưu ở đâu, version được so sánh thế nào, concurrent writes được xử lý ra sao, read có thể dùng speculative response nào và failover có làm mất node giao nhau hay không. Sloppy quorum hoặc nhiều datacenter cũng thay đổi các giả định. Quorum là một thành phần trong protocol, không phải một công thức thay thế safety proof.

### Write timeout có thể làm read lùi về giá trị cũ

Giả sử ba replica `A, B, C` dùng `N=3`, read quorum `R=2` và write quorum `W=2`. Một write mới tới `A`, nhưng `B` không phản hồi nên write timeout trước khi đủ `W`; client không nhận được xác nhận thành công. Read quorum `{A,B}` có thể thấy giá trị mới, còn `{B,C}` chỉ thấy giá trị cũ. Vì write chưa hoàn tất nên giao nhau hình thức `R + W > N` không giúp bảo đảm mọi read thấy nó. Hai lần đọc liên tiếp có thể trả lần lượt giá trị mới rồi giá trị cũ nếu chúng hỏi các quorum khác nhau.

Muốn giữ **monotonic reads** sau tình huống này, protocol có thể chờ/repair các replica cần thiết trước khi trả kết quả, nhưng blocking read repair làm giảm availability khi không liên lạc đủ replica. Vì vậy phải tách rõ: quorum intersection cho write đã được xác nhận theo đúng protocol; nó không tự quy định kết quả của một write chưa hoàn tất.

Với `N = 2f + 1`, majority quorum cần `f + 1` phản hồi nên có thể tiếp tục khi tối đa `f` replica không sẵn sàng, miễn là các replica còn lại liên lạc được và protocol chấp nhận quorum đó. Đổi lại, nếu write chưa được xác nhận đủ rộng rồi replica được chọn làm leader bị mất, một read sau đó có thể không thấy write đã được client quan sát ở nơi khác. Một số giao thức chặn read trong lúc cần repair; cách khác có thể trả về phiên bản chưa chắc đơn điệu. Vì vậy cần ghi rõ cả durability sau acknowledgment lẫn hành vi read trong lúc phục hồi.

**Witness replica** giữ metadata cho biết write đã xảy ra thay vì giữ toàn bộ record. Khi quorum có witness nhưng vẫn có ít nhất một copy replica mang dữ liệu, hệ thống có thể khôi phục record từ một bản còn lại và đưa copy replica trở lại trạng thái mới. Witness tiết kiệm dung lượng so với sao chép mọi byte, nhưng không tự phục vụ query cần nội dung dữ liệu. Quy tắc quorum phải bảo đảm quorum đọc có thể tìm được record ở copy hoặc metadata witness đủ để biết phải phục hồi từ đâu.

Trong một thiết kế witness cụ thể, nếu các replica chứa dữ liệu tạm thời không sẵn sàng, witness có thể được nâng cấp tạm thời thành nơi nhận bản dữ liệu để hệ thống vẫn đạt quorum. Khi replica dữ liệu quay lại, dữ liệu được repair rồi witness trở về vai trò metadata. Việc này tiết kiệm dung lượng thường trực, nhưng chỉ an toàn khi protocol xác định rõ lúc nào được promote, dữ liệu nào đã được xác nhận và cách đồng bộ trước khi demote.

CRDT có nhiều kiểu ngoài counter và register. **G-Set** chỉ cho phép thêm phần tử; merge là hợp của hai tập nên không làm mất phần tử đã thấy. Muốn xóa, cần cấu trúc có metadata về add/remove, chẳng hạn observed-remove set; một remove chỉ loại những add mà nó đã quan sát, nên add đồng thời có thể vẫn còn. **CmRDT** truyền operation cần giao hoán và được áp dụng theo quan hệ nhân quả; operation phải có thể áp dụng độc lập mà không tạo side effect ngoài cấu trúc. JSON CRDT mở rộng ý tưởng này tới object, list và field lồng nhau, nhưng đòi hỏi metadata và quy tắc conflict phức tạp hơn. CRDT giúp hội tụ; nó không tự bảo toàn mọi invariant nghiệp vụ.

## Chọn model theo điều người dùng cần thấy

| Câu hỏi sản phẩm | Model hoặc kỹ thuật cần xem xét |
| --- | --- |
| Sau khi thao tác trả thành công, client khác phải thấy nó ngay theo thứ tự thời gian? | Linearizability, với coordination và quorum tương ứng |
| Mọi client cần thấy cùng một thứ tự, nhưng có thể stale so với thời gian thực? | Sequential consistency |
| Bài đăng và phản hồi phải hiện theo quan hệ phụ thuộc? | Causal consistency và context propagation |
| Một người dùng cần đọc lại cập nhật vừa ghi? | Read-your-writes/session token |
| Có thể chấp nhận dữ liệu gần đúng hoặc cập nhật hội tụ sau? | Eventual consistency, cùng conflict/merge policy rõ ràng |

Trước khi chọn, viết một lịch sử nhỏ: client nào ghi gì, request nào trả lời trước, client nào đọc ở đâu và kết quả nào được chấp nhận. Lịch sử đó thường làm lộ ra rằng yêu cầu thực tế là session guarantee, thứ tự nhân quả hay linearizability toàn cục.

## State consistency còn bao gồm schema và membership

Replica dữ liệu có thể hỗ trợ eventual consistency nhưng hệ thống vẫn hỏng nếu các node diễn giải dữ liệu theo metadata khác nhau. Chương 8 của *Database Internals* kể hai ví dụ Cassandra: thay đổi schema lan tới các server ở thời điểm khác nhau, khiến một server encode còn server khác decode theo schema khác; hoặc các node có ring view khác nhau nên gửi key tới sai owner hay kết luận nhầm rằng record không tồn tại. Đây là ví dụ theo phiên bản và bối cảnh của sách; điều cần giữ lại là **dữ liệu và metadata định tuyến/diễn giải dữ liệu đều có consistency contract riêng**.

Một cụm không thể chỉ hỏi “replica đã hội tụ chưa?”. Cần hỏi thêm: mọi node đang dùng schema version nào; membership hoặc ownership epoch nào đang có hiệu lực; query có thể đi qua node chưa áp dụng cấu hình mới không; và lúc rollout một schema thay đổi, node cũ có còn đọc được encoding mới không? Version hóa metadata, kiểm tra schema agreement trước thao tác nhạy cảm và chuyển membership theo epoch là các cách làm rõ ranh giới tương thích. Chúng không thay thế protocol phát tán và xác nhận cấu hình của database.

## Tự kiểm tra

**Một write đã trả thành công trước khi read bắt đầu, nhưng read trả giá trị cũ. Linearizable không?** Không, vì thứ tự thời gian thực buộc read thấy write đó hoặc một write mới hơn.

**Hai write độc lập tới hai replica theo thứ tự khác nhau có vi phạm causal consistency không?** Không nhất thiết; nếu chúng không có quan hệ nhân quả, mỗi replica có thể thấy thứ tự khác. Các thao tác phụ thuộc thì phải giữ thứ tự chung.

**`R + W > N` đảm bảo mọi hệ dùng quorum đều linearizable?** Không. Nó chỉ cho thấy overlap trong mô hình đơn giản; protocol, versioning, concurrent writes và failover quyết định bảo đảm thực tế.

*Database Internals*, chương 8 và 11; *Designing Data-Intensive Applications*, ấn bản 2, chương 10; Sam Newman, *Building Microservices*, chương 11, PDF pp.252–256: Figure 11-8 về inventory hai datacenter, stale read khi partition, CAP chỉ đặt trade-off dưới partition, lựa chọn theo từng thao tác, chi phí phối hợp/khóa của consistent read, ví dụ catalog năm phút so với số dư ngân hàng và sự khác biệt giữa state lưu trong database với tồn kho vật lý. Định nghĩa hình thức về CAP được đối chiếu với Gilbert và Lynch, [“Brewer’s Conjecture and the Feasibility of Consistent, Available, Partition-Tolerant Web Services”](https://groups.csail.mit.edu/tds/papers/Gilbert/Brewer2.pdf). Bài này đi từ semantics của register và consistency models đến serializability, CAP, quorum, witness và CRDT.

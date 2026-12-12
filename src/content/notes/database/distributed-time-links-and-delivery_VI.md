---
title: "Thời gian, network link và semantics gửi message"
category: "Database"
description: "Theo request từ client tới database để hiểu latency, timeout, ACK, retry và giới hạn của các bảo đảm gửi dữ liệu."
updated: 2026-10-27
translationKey: "database/distributed-time-links-and-delivery"
---

Khi ứng dụng gọi database ở máy khác, một lời gọi không còn là một bước liền mạch. Request phải được mã hóa, truyền qua mạng, chờ trong queue, được database xử lý và có thể phải ghi log hoặc chờ replica. Sau đó response lại đi ngược về client. Nếu client hết thời gian chờ, nó không thể chỉ từ timeout mà biết request chưa tới, database đang xử lý, transaction đã commit nhưng response bị mất, hay database đã dừng.

Vì vậy, khi nói “đã nhận”, “đã xử lý” hay “đã commit”, cần hỏi cụ thể: tầng nào xác nhận, xác nhận điều gì, và trạng thái đó đã bền vững ở đâu?

## Một lần gọi database có nhiều chặng

Có thể ước lượng latency của một request tuần tự như sau:

```text
mã hóa ở client
+ network đi
+ thời gian chờ queue
+ xử lý tại server/database
+ chờ storage hoặc replica (nếu có)
+ network về
+ giải mã response
```

Đây là cách chia để suy luận, không phải công thức chính xác cho mọi hệ thống: một vài bước có thể chạy song song hoặc bị che khuất bởi bước khác. Nếu request được gửi song song tới nhiều node và chỉ trả kết quả sau khi đủ tất cả phản hồi, thời gian hoàn tất thường bị chi phối bởi nhánh chậm nhất. Điều đó không đúng nếu hệ thống cho phép bỏ qua một nhánh hoặc trả kết quả một phần; khi ấy API phải nói rõ kết quả có thể thiếu gì.

Network delay không phải nguyên nhân duy nhất. Server có thể nhận request nhưng chưa xử lý vì các request trước đang chiếm worker hoặc CPU. Queue làm công việc chờ lâu hơn; nếu retry vì response chậm, retry lại tạo thêm tải và có thể khiến queue càng dài. Timeout chỉ kết thúc thời gian client chờ. Nó không tự hủy transaction đã chạy ở server. Lệnh cancel cũng có thể đến quá muộn nếu database đã bắt đầu hoặc hoàn tất commit.

Queue có ích khi hấp thụ **burst ngắn**. Giả sử database xử lý được 100 request/giây trong khi client gửi 150 request/giây suốt 2 giây. Nếu không có backlog ban đầu, queue tăng khoảng `(150 − 100) × 2 = 100` request. Khi tốc độ gửi giảm còn 80/giây, backlog có thể giảm khoảng 20 request mỗi giây. Nếu tốc độ gửi tiếp tục cao hơn tốc độ xử lý, queue sẽ lớn dần; tăng giới hạn queue chỉ dời lúc đầy chứ không tăng năng lực của database.

Một queue có 500 việc chờ trước consumer xử lý 100 việc/giây có thể thêm khoảng 5 giây chờ, nếu xử lý gần FIFO, các việc có thời gian xử lý tương tự và không có tải khác chen vào. Queue thực tế có thể khác vì độ dài từng việc và mức song song. Hãy đo cả queue wait và service time, đặt giới hạn theo mục tiêu latency, rồi dùng backpressure, giới hạn concurrency, từ chối có kiểm soát hoặc load shedding khi không thể nhận thêm việc. Retry nên có backoff, jitter và giới hạn; retry đồng loạt có thể khuếch đại sự cố. Nếu deadline của client đã hết, việc tiếp tục làm một request vô ích còn có thể chiếm tài nguyên của request mới.

Một lời gọi remote cũng khác lời gọi hàm trong cùng process: nó thêm serialization, xác thực, tương thích phiên bản, queueing, lỗi link và sự không chắc chắn về kết quả. API nên để lộ deadline, khả năng retry, request ID và thông tin quan sát cần thiết. Không nên tạo cảm giác rằng lời gọi remote luôn thành công ngay như một hàm local.

## Timeout là ngưỡng quyết định, không phải bằng chứng server chết

Trong mạng bất đồng bộ, không có giới hạn trên đáng tin cậy cho thời gian truyền message hoặc xử lý request. Client không thể phân biệt chắc chắn một database đã chết với một database vẫn sống nhưng đang chậm, hay response bị mất trên đường về. Timeout là cách chọn thời điểm ngừng chờ, không phải phép đo trực tiếp trạng thái của server.

Timeout ngắn giúp phát hiện sự cố nhanh nhưng dễ nghi nhầm node còn sống là đã hỏng khi có một đợt chậm tạm thời. Timeout dài giảm nghi nhầm nhưng kéo dài thời gian phát hiện sự cố. Nên đo phân phối latency trên thời gian đủ dài và ở nhiều node; nếu phù hợp, dùng timeout thích nghi với latency và jitter quan sát được. Dù vậy, mọi timeout vẫn là phán đoán trong một mô hình vận hành, không phải chứng minh toán học rằng node đã chết.

Lỗi có thể nằm ở client, một chiều của network, switch/router, hàng đợi, tiến trình database, storage hoặc đường trả response. Partition cũng có thể bất đối xứng: A gửi được tới B nhưng B không gửi ngược lại A được. Hai phía có thể nhìn thấy các lỗi khác nhau; thực tế đã có những lần delay kéo dài hơn một phút dù hệ thống chưa hỏng hoàn toàn. Vì vậy, kiểm thử network không nên chỉ có hai trạng thái “up/down”: hãy thử trễ rất dài, mất gói và lỗi một chiều. Khi ứng dụng tiếp tục gửi cùng một thao tác trong lúc kết quả cũ chưa rõ, nó có thể tạo duplicate hoặc xung đột; vì thế phải thiết kế timeout và retry cùng với semantics của thao tác.

## Đồng hồ giúp đo thời gian, nhưng không tạo ra thứ tự chung

Mỗi máy có đồng hồ riêng. Clock drift, điều chỉnh wall clock và thời gian truyền message làm cho timestamp từ hai máy không tự chứng minh thứ tự nhân quả. Nếu A ghi `10:00:00.100` còn B ghi `10:00:00.090`, không thể kết luận event của B xảy ra trước event của A nếu sai số đồng hồ có thể lớn hơn 10 ms.

Dùng monotonic clock trong một process để đo thời lượng hoặc timeout, vì wall clock có thể bị chỉnh tiến hay lùi. Wall-clock timestamp vẫn hữu ích cho log, lịch và TTL, nhưng khi so sánh giữa nhiều máy phải tính tới sai số đồng hồ. Nếu correctness cần biết thứ tự cập nhật, hãy dùng protocol có epoch/term, sequence number, log order hoặc cơ chế logical ordering phù hợp; không coi timestamp máy là thứ tự tuyệt đối.

## ACK xác nhận việc gì và ở tầng nào?

Một ACK chỉ có ý nghĩa khi ta nêu được tầng gửi nó và trạng thái mà tầng đó đang xác nhận.

| Tín hiệu nhận được | Nó xác nhận điều gì? | Nó chưa chứng minh điều gì? |
| --- | --- | --- |
| TCP ACK | TCP phía nhận đã nhận/tiếp nhận các byte trong luồng theo sequence number của kết nối. | Ứng dụng đã đọc request, database đã chạy câu lệnh, hay transaction đã commit. |
| Response của giao thức database | Server đã đi tới điểm mà giao thức định nghĩa là phản hồi thành công. | Mức durability cụ thể nếu chính sách commit cho phép trả lời trước khi WAL bền vững hoặc trước khi replica xác nhận. |
| ACK của replica | Replica đạt tới đúng mốc mà cấu hình định nghĩa, chẳng hạn nhận, ghi, flush bền vững hoặc apply WAL. | Mọi replica đều có dữ liệu, hay mọi kiểu crash đều không thể làm mất dữ liệu. |

**Ví dụ PostgreSQL 18:** với asynchronous commit (`synchronous_commit = off`), server có thể trả thành công sau khi transaction hoàn tất về mặt logic nhưng trước khi WAL của transaction được flush xuống storage. Nếu server crash trong khoảng đó, một số transaction vừa được báo thành công có thể mất; database vẫn phục hồi về trạng thái nhất quán. Với synchronous commit, server chờ mức WAL tương ứng với cấu hình—và nếu synchronous standby được cấu hình, các giá trị như `on` hay `remote_apply` đợi những mốc replica khác nhau. Vì thế, “database trả COMMIT OK” chỉ trả lời đủ câu hỏi khi ta biết chính sách durability đang chạy. Xem [PostgreSQL 18: Asynchronous Commit](https://www.postgresql.org/docs/18/wal-async-commit.html) và [các chế độ synchronous_commit](https://www.postgresql.org/docs/18/runtime-config-wal.html#GUC-SYNCHRONOUS-COMMIT).

TCP có thể truyền lại byte bị mất và sắp lại byte nhận sai thứ tự trong một connection. ACK của TCP thuộc về tầng transport: nó không chờ ứng dụng thực hiện thao tác, cũng không chờ database commit. Nếu kết nối bị ngắt rồi client gửi lại câu lệnh trên connection mới, sequence number của TCP cũ không ngăn thao tác database bị chạy lần nữa. [RFC 9293](https://www.rfc-editor.org/rfc/rfc9293.html) mô tả giao diện TCP với ứng dụng và việc TCP nhận trách nhiệm chuyển dữ liệu lên tầng ứng dụng; đó là bảo đảm khác với commit của database.

## Retry có thể giao lại thao tác; hãy giữ kết quả dưới một ID ổn định

Giả sử client gửi `INCR counter` với request ID `R42`. Database cập nhật counter và commit, nhưng response biến mất. Hết timeout, client không biết transaction đã commit hay chưa. Nếu gửi một request mới không có ID để nhận diện lần thử cũ, counter có thể tăng hai lần. Nếu không thử lại, thao tác có thể bị mất khi request ban đầu chưa tới server.

```mermaid
sequenceDiagram
    participant C as Client
    participant D as Database server
    participant W as WAL/storage
    C->>D: R42: tăng counter
    D->>W: ghi commit record
    alt Chính sách chờ durability
        W-->>D: WAL đã flush theo policy
    else Asynchronous commit
        Note right of D: Có thể trả lời trước khi WAL flush
    end
    D--xC: COMMIT success (response bị mất)
    Note over C: Timeout không cho biết transaction đã commit chưa
    C->>D: Retry cùng request ID R42
    D->>D: Tìm kết quả R42 đã lưu
    D-->>C: Trả lại kết quả cũ, không tăng lần nữa
```

Để retry an toàn trong ranh giới một database, client gửi cùng một `request_id` qua mọi lần thử. Server ghi ID, kết quả và thay đổi nghiệp vụ trong **cùng transaction**. Nếu ID đã được xử lý, server trả kết quả đã lưu mà không chạy lại thay đổi. Nếu ID và effect được ghi tách rời, crash giữa hai lần ghi vẫn có thể tạo duplicate hoặc làm mất kết quả.

| Cách gửi | Client làm gì khi không thấy response? | Điều có thể xảy ra |
| --- | --- | --- |
| At-most-once attempt | Không gửi lại sau lần thử đã định. | Không chủ động chạy duplicate, nhưng thao tác có thể chưa tới; nếu response mất thì client vẫn không biết đã chạy hay chưa. |
| At-least-once delivery attempt | Thử lại cho tới khi có ACK ở tầng ứng dụng, trong điều kiện link và server cuối cùng hoạt động lại. | Request có thể tới hoặc được xử lý nhiều lần; effect cần idempotency hoặc deduplication. |
| Effectively-once effect trong một database boundary | Dùng ID ổn định, lưu ID+kết quả+effect nguyên tử, và giữ dedup record qua toàn bộ retry window. | Các lần retry của cùng ID có thể tạo một effect logic trong boundary và thời hạn lưu đó; đây không phải “network gửi đúng một lần”. |

Không nên dùng “exactly-once” mà không nói boundary. Giao thức có thể truyền lại cùng message nhiều lần nhưng dùng ID để receiver bỏ bản trùng; điều này tạo ảo giác một lần ở một tầng nhất định. Nếu dedup record hết hạn mà retry cũ vẫn có thể tới, effect có thể chạy lại. Nếu transaction còn gọi một hệ thống bên ngoài database, transaction database không tự làm cho side effect bên ngoài trở thành nguyên tử. Bài này giới hạn cách xử lý trong database boundary; mỗi boundary bổ sung cần protocol riêng.

## Từ link mất gói tới reliable link: mỗi bảo đảm cần trạng thái

Sách xây giao thức message theo từng lớp. Từ “reliable link” dưới đây là hợp đồng trừu tượng giữa các process còn hoạt động, không có nghĩa hardware hoặc ứng dụng không thể lỗi.

1. **Fair-loss link:** message có thể bị mất, trễ hoặc lặp lại hữu hạn lần; link không tự tạo message chưa từng gửi. Nếu sender và receiver còn đúng, sender tiếp tục retransmit, và link thỏa tính fair-loss, cuối cùng message được giao. Sender không biết lần gửi đầu đã tới chưa chỉ từ việc nó đã gọi send.
2. **ACK và retransmission:** receiver gửi ACK mang ID của message. Nếu sender chưa thấy ACK, nó gửi lại cùng ID. ACK cũng có thể mất; sender vì vậy có thể retransmit một message mà receiver đã nhận hoặc đã xử lý.
3. **Deduplication và khôi phục thứ tự:** receiver nhớ ID/sequence number đã nhận và đã đưa lên tầng sau. Nếu nhận message `3` rồi `5`, nó thấy thiếu `4` và giữ `5` trong buffer. Khi `4` tới, nó có thể giao `4` rồi `5` theo thứ tự. Duplicate `5` được nhận diện bằng state đã lưu.
4. **Perfect link:** xây phía trên fair-loss link bằng retransmission, ACK và state dedup để cung cấp reliable delivery, không giao trùng và không tự tạo message cho các process còn đúng, theo giả định của abstraction. Nó không bảo đảm process luôn sống hoặc business effect chỉ chạy một lần qua mọi lần restart.

Có thể tách hai vị trí trong receiver:

- `n_consecutive`: số lớn nhất sao cho mọi sequence number từ đầu tới đó đã được nhận liên tục, không còn lỗ hổng.
- `n_processed`: số lớn nhất đã được xử lý theo thứ tự trong state mà protocol đang theo dõi.

Hai cursor này chỉ hữu ích nếu protocol định nghĩa chính xác “đã xử lý” là gì và lưu chúng đủ bền qua restart/epoch. Nếu database commit effect rồi process crash trước khi lưu cursor, message có thể được thử lại; nếu lưu cursor trước khi commit effect, effect có thể bị bỏ qua. Khi cả hai thuộc cùng một database, cách đơn giản là lưu dedup record, kết quả và business update trong cùng transaction. Sequence number cần gắn với đúng sender/epoch để không nhầm message mới với message cũ sau khi sender khởi động lại.

TCP cũng dùng sequence number, retransmission, ACK, flow control và congestion control, nhưng số thứ tự của nó thuộc một TCP connection. Nó không thay thế operation ID bền vững của ứng dụng. Xem thêm [RFC 9293](https://www.rfc-editor.org/rfc/rfc9293.html).

## Vì sao Two Generals không thể kết thúc chuỗi ACK?

Giả sử hai process cần phối hợp qua link có thể làm mất message. A gửi `COMMIT?`; B nhận rồi gửi `ACK`; A nhận ACK. Nếu B cần chắc A đã nhận ACK thì A phải gửi ACK cho ACK. Message cuối cùng vẫn có thể mất. Trong mô hình bất đồng bộ có thể mất message, không có một chuỗi hữu hạn xác nhận nào khiến cả hai có common knowledge chắc chắn rằng message cuối đã tới.

Two Generals là thought experiment về giới hạn của common knowledge, không phải lý do để bỏ ACK. Hệ thống thực tế chọn điều kiện đủ cho hành động của nó: chẳng hạn ghi commit record theo durability policy, chờ quorum theo protocol, hoặc cho client retry cùng ID. Các cơ chế đó tạo bảo đảm cụ thể trong một mô hình; chúng không xóa mọi trường hợp timeout mơ hồ.

**FLP** nêu một giới hạn khác: trong mô hình bất đồng bộ thuần túy, nếu chỉ cần cho phép một process có thể crash, không thuật toán consensus xác định nào bảo đảm kết thúc trong mọi execution đồng thời giữ các điều kiện an toàn của consensus. Điều đó không nói rằng hệ thống thực tế không thể dùng consensus; nó nói rằng để có tiến triển, giao thức cần giả định/thực hành timing, ngẫu nhiên hóa hoặc điều kiện vận hành phù hợp. Một hệ thống có thể tiếp tục giữ safety bằng cách dừng tiến triển khi không đủ điều kiện.

## Timing và failure model là giả định của bảo đảm

- **Asynchronous model:** không có giới hạn trên đáng tin cậy cho delay và thời gian xử lý. Timeout không phân biệt chắc chắn process chậm với process đã hỏng.
- **Synchronous model:** message, xử lý và/hoặc clock drift có giới hạn thời gian được giả định đã biết. Nếu giả định đó sai, kết luận dựa trên deadline cứng có thể sai theo.
- **Partially synchronous model:** hệ thống gần với synchronous trong một số điều kiện; tùy cách hình thức hóa, bound có thể tồn tại nhưng chưa biết trước, hoặc chỉ đúng sau một thời điểm ổn định không biết trước. Trước khi timing ổn định, timeout có thể kích hoạt nhầm; sau đó, giao thức có thể dùng timeout để tiến triển.

Điều này giúp phát biểu chính xác ví dụ consensus. Trong [bài báo Raft](https://raft.github.io/raft.pdf), **safety không phụ thuộc timing**: network quá chậm có thể làm Raft mất leader lâu và tạm thời không phục vụ request, nhưng không được khiến các node quyết định log sai. Khả năng tiến triển/availability phụ thuộc vào timing đủ tốt để bầu và giữ leader, cùng với một majority có thể liên lạc. Điều kiện gần đúng của bài báo là thời gian broadcast nhỏ hơn nhiều election timeout, còn election timeout nhỏ hơn nhiều mean time between failures. Timing hỗ trợ progress; nó không phải nền tảng cho safety của Raft.

Failure model cũng phải được nói rõ:

- **Crash-stop:** process dừng và không quay lại trong execution đang xét.
- **Crash-recovery:** process có thể khởi động lại; state trong RAM mất, còn state durable có thể được đọc lại. Protocol phải định nghĩa epoch/term và cách khôi phục trước khi nhận việc mới.
- **Omission:** process hoặc link bỏ mất message gửi hay nhận.
- **Byzantine/arbitrary:** process vẫn hoạt động nhưng có thể phát biểu sai hoặc mâu thuẫn. Protocol chỉ thiết kế cho crash/omission không tự động chịu được loại này.

Một cluster database thường thiết kế cho một tập failure model cụ thể. Không được lấy “chịu được crash” rồi suy ra “chịu được node Byzantine”; cũng không được lấy “có timeout” rồi suy ra “đã biết chắc node chết”. Hãy đọc cùng lúc giả định về timing, link, process, disk và quorum trước khi kết luận hệ thống đảm bảo điều gì.

## Tự kiểm tra

**TCP ACK của request chứng minh database đã commit chưa?** Chưa. Nó xác nhận dữ liệu ở tầng TCP của peer; ứng dụng có thể chưa đọc, và database có thể chưa chạy hoặc commit.

**Client timeout sau `COMMIT` chứng minh transaction rollback chưa?** Không. Server có thể đã commit và chỉ bị mất response; retry cần cùng request ID hoặc cách kiểm tra kết quả an toàn.

**Nếu Raft timeout election ngắn hơn, safety có bị phá không?** Theo safety property của Raft thì không; timeout quá ngắn có thể gây bầu chọn nhiễu, giảm availability/tiến triển.

**Queue tăng có làm consumer xử lý nhanh hơn không?** Không. Queue hữu ích để hấp thụ burst ngắn; nếu tốc độ đến cao hơn tốc độ phục vụ kéo dài thì backlog tiếp tục tăng.

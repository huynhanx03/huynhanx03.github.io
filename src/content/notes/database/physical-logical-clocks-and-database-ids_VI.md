---
title: "Đồng hồ và ID có nói được thứ tự dữ liệu không?"
category: "Database"
description: "Phân biệt giờ hệ thống, causal order, logical clock và các loại ID để biết điều gì thực sự được bảo đảm về thứ tự."
updated: 2026-10-27
translationKey: "database/physical-logical-clocks-and-database-ids"
---

Giả sử một ứng dụng ghi dữ liệu ở hai shard. Người dùng đổi tài khoản sang riêng tư rồi tải ảnh lên. Bộ đếm của shard tài khoản đang ở 14 nên đổi quyền nhận timestamp 15; bộ đếm của shard ảnh đang ở 11 nên ảnh tải lên sau đó lại nhận timestamp 12. Nếu snapshot MVCC được sắp theo các timestamp này, snapshot tại 13 sẽ thấy ảnh mới nhưng chưa thấy thay đổi quyền, nên có thể vẫn xem tài khoản là công khai và làm ảnh lộ ra ngoài. Hai con số trông rất rõ ràng, nhưng chúng không chứng minh được thao tác nào xảy ra trước.

Muốn chọn đồng hồ hay bộ cấp ID đúng, trước hết phải phân biệt những câu hỏi khác nhau: **hai giá trị có duy nhất không, có sắp gần theo thời gian không, có giữ quan hệ nhân quả không, hay có thứ tự tuyến tính theo thời điểm request hoàn tất không?** Không một con số nào tự trả lời tất cả.

## Đồng hồ treo tường và đồng hồ đơn điệu giải quyết hai việc khác nhau

Máy tính thường có ít nhất hai loại đồng hồ. Chúng đều trả về một con số tăng theo thời gian, nhưng mục đích của chúng khác nhau:

| Loại đồng hồ | Câu hỏi phù hợp | Giới hạn quan trọng |
| --- | --- | --- |
| **Time-of-day / wall clock** | “Bây giờ là ngày giờ nào?”, “Record được tạo vào ngày nào?” | Có thể lệch giữa node, bị chỉnh tiến/lùi và không đáng tin để đo khoảng thời gian |
| **Monotonic clock** | “Request chạy bao lâu?”, “Timeout đã hết chưa?” | Giá trị tuyệt đối chỉ có ý nghĩa trên một máy trong một lần chạy; không so sánh trực tiếp giữa hai node |

Wall clock được đồng bộ gần đúng với nguồn thời gian như NTP. Nó hữu ích để ghi `created_at` hoặc hiển thị ngày giờ, nhưng bộ dao động phần cứng có thể chạy nhanh/chậm. Network delay làm giới hạn độ chính xác của việc đồng bộ. Nếu node lệch quá xa, NTP có thể chỉnh giờ khiến wall clock nhảy ngược hoặc tiến đột ngột. Chuyển giờ mùa hè cũng làm giờ địa phương khó xử lý; dùng UTC tránh phần lớn rắc rối đó, nhưng không loại bỏ drift, leap second hay sai lệch giữa máy.

Monotonic clock phù hợp hơn cho timeout và đo duration vì trong một lần chạy, nó được thiết kế để không nhảy lùi. Hệ điều hành có thể làm đồng hồ chạy nhanh/chậm một chút để bù drift, nhưng không dùng nó như lịch. `10:00` theo monotonic clock của node A không phải cùng một mốc với `10:00` của node B; con số có thể tính từ lúc mỗi máy khởi động.

Một timestamp có sáu chữ số phần lẻ cũng chưa chắc chính xác tới microsecond. **Precision** nói về độ mịn của con số; **accuracy** nói đồng hồ gần thời điểm thật đến đâu. Quartz drift thay đổi theo nhiệt độ; nếu node mất kết nối NTP, độ lệch tiếp tục tích lũy; mạng nghẽn làm thời gian khứ hồi kém dự đoán; máy ảo bị pause/resume cũng có thể làm clock nhảy. Một NTP server có thể cấu hình sai, còn leap second có thể làm một phút có 59 hoặc 61 giây; một số hệ thống smear bước điều chỉnh thay vì nhảy đúng một giây. NTP có thể so sánh nhiều nguồn và bỏ số liệu lệch xa, nhưng nó không xóa được mọi bất định. Cụm database cần theo dõi clock offset; nếu logic dữ liệu dựa vào giờ chính xác mà không biết độ bất định, sai lệch có thể âm thầm làm mất dữ liệu thay vì gây crash dễ thấy.

## Giờ ghi trên hai node không cho biết write nào mới hơn

Quay lại hai write. Node 1 nhận `x = 1`, rồi replicate giá trị đó tới node 3. Sau đó client B đọc giá trị và tăng lên thành `x = 2`. Theo quan hệ nhân quả, write `x = 2` dựa trên `x = 1`, nên write đầu phải đứng trước write sau.

Nhưng giả sử đồng hồ node 1 nhanh hơn node 3 một chút:

| Write | Quan hệ giữa các write | Timestamp local |
| --- | --- | --- |
| Node 1 ghi `x = 1` | Write gốc | `42.004` |
| Node 3 nhận `x = 1`, rồi client B ghi `x = 2` | `x = 2` đọc và tăng từ `x = 1` | `42.003` |

Nếu conflict resolution dùng **last write wins (LWW)** và chọn timestamp lớn nhất, nó sẽ giữ `x = 1` rồi bỏ `x = 2`. Increment đã xảy ra sau về mặt nhân quả nhưng lại có số nhỏ hơn. Đồng hồ chỉ 3 ms lệch cũng đủ chọn nhầm; đồng bộ NTP tốt không biến hai đồng hồ thành một đồng hồ chung hoàn hảo.

Timestamp còn có thể trùng nhau do độ phân giải thấp. Thêm random tie-breaker giúp chọn một giá trị thắng ổn định, nhưng chỉ tạo ra thứ tự phá hòa; nó không chứng minh giá trị đó mới hơn hay phụ thuộc vào giá trị kia. LWW cũng không biết hai write là tuần tự hay concurrent.

## Đồng hồ đã đồng bộ vẫn không tự cho thứ tự chính xác

NTP giúp các node gần cùng một giờ, nhưng luôn có sai số từ drift phần cứng, network delay và nguồn thời gian. Vì vậy, một timestamp nên được hiểu là một khoảng hợp lý quanh giờ đọc được, không phải một điểm chính xác. Nếu sai số là ±100 ms thì các chữ số microsecond chỉ làm con số trông mịn hơn, không giúp thứ tự đáng tin hơn.

Clock service có thể trả về khoảng bất định `[earliest, latest]`. Nếu khoảng của A kết thúc trước khi khoảng của B bắt đầu, ta biết chắc B xảy ra sau A; nếu hai khoảng chồng nhau, thứ tự vẫn chưa biết. Spanner dùng TrueTime để lấy khoảng này và **commit-wait**: transaction chờ cho tới khi khoảng bất định của timestamp commit đã trôi qua trước khi báo commit hoàn tất. Cách này tốn latency và cần clock source cùng monitoring phù hợp; nó không phải điều tự có khi ứng dụng gọi NTP.

MVCC thường cần transaction ID tăng đơn điệu: write có ID lớn hơn snapshot sẽ không nhìn thấy trong snapshot đó. Một node có thể dùng counter cục bộ; giữa nhiều shard, ID toàn cục còn phải giữ causality — nếu B đọc hoặc ghi đè dữ liệu của A, ID(B) phải lớn hơn ID(A). Cấp ID kiểu này cho mọi transaction nhanh có thể thành điểm điều phối đắt đỏ. Timestamp trên wall clock chỉ đủ dùng nếu giao thức nêu rõ cách xử lý sai số và bảo đảm snapshot nhìn thấy một trạng thái nhất quán.

## Happens-before nói về điều một thao tác đã biết

Trong hệ phân tán, hai thao tác không được gọi là concurrent chỉ vì chúng xảy ra cùng một mili-giây. Ta nói A **happens before** B nếu B nhận được thông tin từ A, đọc kết quả của A hoặc được tạo dựa trên A. Nếu không có quan hệ A→B hay B→A, hai thao tác là concurrent — kể cả khi đồng hồ của chúng hiển thị các mốc khác nhau.

Ví dụ, client A ghi một dòng. Client B đọc dòng đó rồi cập nhật nó: `write A → read B → write B`. Write B có dependency với write A. Nếu client C đồng thời sửa một bản sao mà không biết về A hoặc B, write của C có thể concurrent với cả hai. Network delay hoặc mất kết nối có thể khiến hai thao tác cách nhau vài giây trên đồng hồ thật nhưng vẫn concurrent, vì chúng không trao đổi thông tin.

Hình này biểu diễn **quan hệ nhân quả**, không phải khoảng cách thời gian. Mũi tên có nghĩa thao tác sau đã biết thao tác trước; không có đường nối giữa hai nhánh nghĩa là chưa có bằng chứng về thứ tự nhân quả.

```mermaid
flowchart LR
    A["Node A: ghi x = 1"] -->|"replication / message"| B["Node B: đọc x = 1"]
    B --> C["Node B: ghi x = 2"]
    D["Node C: ghi độc lập"]
```

Trong hình, `A → B → C`, còn `D` không có quan hệ nhân quả đã biết với các thao tác đó. Việc timestamp của `D` nhỏ hơn hay lớn hơn không biến nó thành nguyên nhân của A, B hoặc C. Để phát hiện xung đột một cách đúng đắn, database cần mang theo thông tin về dependency — chẳng hạn version vector hoặc causal context — thay vì đoán từ thời gian trên wall clock.

## Lamport clock tạo thứ tự ổn định mà vẫn giữ causality

Một **logical clock** không đo giây; nó đếm sự kiện. Lamport clock cho mỗi node một bộ đếm `L` và một node ID duy nhất:

1. Khi node tạo một event, tăng `L` rồi gắn timestamp `(L, node_id)` vào event.
2. Khi node nhận timestamp từ node khác, đặt bộ đếm local ít nhất bằng counter đã nhận. Event local kế tiếp phải tăng thêm trước khi phát timestamp.
3. So sánh timestamp trước theo counter, rồi theo node ID để có một thứ tự toàn phần duy nhất.

Giả sử node A và C đều bắt đầu từ counter 0. Chúng tạo hai event độc lập:

| Event | Lamport timestamp |
| --- | --- |
| A đăng câu hỏi | `(1, A)` |
| C đăng bình luận mà chưa thấy câu hỏi | `(1, C)` |

Node B nhận câu hỏi từ A, cập nhật counter lên ít nhất 1 rồi trả lời. Khi B tạo reply, counter tăng thành 2: `(2, B)`. Thứ tự so sánh có thể là `(1,A) < (1,C) < (2,B)`. Mũi tên A→B vẫn được giữ: reply của B lớn hơn câu hỏi mà nó đã nhận.

Nhưng thứ tự `(1,A) < (1,C)` chỉ do tie-break theo node ID. A và C vẫn concurrent; không có nghĩa A xảy ra trước C. Lamport clock đảm bảo **nếu A happens before B thì timestamp A nhỏ hơn timestamp B**. Chiều ngược lại không đúng: chỉ nhìn hai timestamp đã sắp được không đủ kết luận quan hệ causality. Node ID phải duy nhất và counter không được bị tái sử dụng theo cách tạo timestamp trùng; xử lý restart là chi tiết của từng triển khai.

Lamport clock hữu ích cho ordering và tạo transaction IDs có thứ tự phù hợp với các dependency đã quan sát. Nó không tự chứng minh dữ liệu mới nhất, không bắt được event mà node chưa từng thấy và không thay cho linearizability.

## Hybrid logical clock giữ gần giờ thật hơn

Lamport timestamp không cho biết event xảy ra vào khoảng ngày giờ nào. Ta có thể lưu riêng wall time, nhưng lại phải phối hợp hai mốc. **Hybrid logical clock (HLC)** ghép phần thời gian vật lý với bộ đếm logic:

- Phần vật lý giúp timestamp gần với giờ trên lịch, nên có thể truy vấn theo khoảng thời gian gần đúng.
- Phần logic giúp timestamp không lùi khi node nhận một timestamp lớn hơn, và phân biệt những event cùng mốc vật lý.
- Khi tạo timestamp mới, HLC tiến lên; khi nhận timestamp từ node khác, nó tiến local value lên ít nhất qua mốc đã nhận trước khi ghi event phụ thuộc.

Nếu đồng hồ node B đang là `42.003` nhưng nó nhận event HLC từ A ở `42.004`, timestamp tiếp theo của B phải lớn hơn timestamp A. Nếu wall clock của B sau đó nhảy lùi do NTP, phần logic vẫn giữ HLC tăng đơn điệu; HLC có thể tạm thời đi trước wall clock thật. Vì vậy HLC giữ causal ordering cho các dependency đã truyền qua message mà không cần đồng hồ chính xác tuyệt đối, nhưng phần ngày giờ vẫn chỉ gần đúng và hệ thống vẫn cần đồng hồ tương đối đồng bộ.

HLC cũng sắp concurrent events theo một thứ tự xác định, nhưng bản thân thứ tự đó không cho ta biết chúng có concurrent hay không. Vector clock lưu một bộ đếm theo từng node để so quan hệ nhân quả và nhận ra hai trạng thái không cái nào bao hàm cái nào. Đổi lại, vector clock lớn dần theo số node hoặc nguồn ghi cần theo dõi. Lamport/HLC gọn hơn khi chỉ cần thứ tự causal-compatible; vector clock hữu ích khi cần phân biệt conflict với overwrite.

Nếu hai node có cùng phần giờ vật lý và bộ đếm logic, timestamp HLC thuần có thể trùng. Muốn dùng nó làm ID toàn cục, format cần thêm node ID hoặc tie-breaker để bảo đảm tính duy nhất. Tie-breaker đó vẫn chỉ sắp thứ tự giữa các event concurrent; nó không nói event nào xảy ra trước. Trong ngữ cảnh replication, **version vector** và **vector clock** đôi khi được gọi thay cho nhau, nhưng chúng không hoàn toàn là cùng một cấu trúc; version vector thường dùng để so các replica state. Các biến thể như dotted version vector giữ cùng mục tiêu nhưng có chi tiết biểu diễn riêng.

## ID duy nhất không đồng nghĩa ID có thứ tự đúng

Một record cần ID để tham chiếu nó, nhưng cách tạo ID còn quyết định độ rộng, tốc độ, khả năng cấp ở nhiều node và loại thứ tự mà ID cung cấp:

| Cách cấp ID | Tính duy nhất và thứ tự | Chi phí/giới hạn |
| --- | --- | --- |
| Counter trên một node | Có thể duy nhất; thứ tự cấp ID tuyến tính hóa tại bộ cấp đó | Node đơn là bottleneck/điểm lỗi; cần persist và replicate counter |
| Chia bit hoặc dải cho nhiều node | Có thể duy nhất nếu vùng ID không giao nhau; không có thứ tự toàn cục theo thời gian tạo | IDs từ hai node không cho biết record nào được tạo trước |
| Cấp trước block ID | Các block không trùng nhau nên phân phát nhanh; ID lớn hơn không nhất thiết được cấp sau | Node dùng block cũ có thể tạo record sau một node đang dùng block lớn hơn; crash có thể để lại gap |
| UUID v4 ngẫu nhiên | Có thể tạo cục bộ, va chạm cực kỳ hiếm chứ không phải chứng minh toán học tuyệt đối; thứ tự gần như ngẫu nhiên | Thường dài 128 bit; so hai ID không cho biết ID nào mới hơn |
| ID có phần timestamp như UUIDv7, Snowflake hoặc ULID | Có thể sắp gần theo giờ; phần shard/sequence/random có thể tạo uniqueness theo thiết kế | Clock skew hoặc clock jump làm sai thứ tự thời gian; từng format có guarantee khác nhau |
| Lamport timestamp `(counter, node_id)` | Có thứ tự toàn phần và duy nhất nếu node ID duy nhất, counter không bị dùng lại; giữ happens-before | Concurrent events được sắp tùy ý theo tie-break; không tự bảo đảm real-time order hay commit order |
| HLC kèm node ID/tie-breaker | Giữ causal order đã quan sát và gần wall time hơn; có thể làm ID toàn cục nếu format xử lý trùng | HLC thuần có thể trùng giữa node; concurrent events vẫn được xếp tùy ý; không tự bảo đảm commit order |

Chia vùng ID cũng có thể loại bỏ bước gọi generator cho từng record: chẳng hạn node A nhận dải 1–1.000, node B nhận 1.001–2.000; hoặc dành một số bit cho shard number. Dải không giao nhau có thể tránh ID trùng, nhưng node B có thể cấp 1.001 trước khi node A dùng 2, nên số lớn hơn không chứng minh record được tạo sau. Nếu generator trung tâm persist và replicate theo từng block, crash hoặc failover có thể làm bỏ qua một số ID; đổi lại, nó không phải ghi bền và replicate counter trên từng request.

Bộ cấp counter tuyến tính hóa trên một node hoạt động như một thao tác atomic fetch-and-add: request nhận giá trị kế tiếp theo một thứ tự duy nhất. Nếu request cấp ID A hoàn tất trước khi request B bắt đầu, B sẽ nhận ID lớn hơn. Với hai request chồng lấn, bộ cấp được phép chọn thứ tự nào cũng được. Để không trùng ID sau crash/restart, counter phải được persist; replication giúp giảm điểm lỗi nhưng có thêm chi phí. Các node ở vùng xa có thể phải round-trip tới một vùng trung tâm và bộ cấp ID có thể trở thành bottleneck.

ID được cấp trước khi transaction commit, nên **thứ tự ID không mặc định là thứ tự commit**. Transaction lấy ID 10 trước nhưng xử lý lâu; transaction lấy ID 11 sau lại commit trước. Muốn dùng ID để quyết định dữ liệu nào visible trong snapshot, cần một guarantee cụ thể từ transaction-ID service và giao thức commit, không chỉ một dãy số tăng.

Đây là khác biệt quan trọng trong ví dụ đổi quyền riêng tư rồi tải ảnh ở đầu bài. Nếu hai shard tự tạo HLC, shard ảnh có thể chưa thấy HLC của shard tài khoản và cấp timestamp thấp hơn. Một **linearizable ID generator** chung đảm bảo request cấp ID cho thay đổi quyền hoàn tất trước request cấp ID cho ảnh thì ID của ảnh lớn hơn. Nhưng riêng ID service chỉ sắp thứ tự cấp ID; database vẫn phải gắn thứ tự đó với protocol commit và snapshot visibility. Nếu transaction đổi quyền chưa commit trước khi luồng tải ảnh được phép chạy, một bộ đếm tập trung không tự sửa được race ở tầng ứng dụng. Database có thể dùng một node authoritative với counter bền và replication, hoặc một cơ chế như clock interval + commit-wait. Đổi lại, mọi shard phải phụ thuộc vào điểm cấp thứ tự chung hoặc vào một giao thức đồng hồ có bất định được kiểm soát.

## Chọn bảo đảm theo câu hỏi thật

Hãy tách các yêu cầu trước khi chọn ID:

- **Uniqueness:** có hai record nhận cùng ID không? UUID ngẫu nhiên cho xác suất va chạm cực nhỏ; sequence phân dải tránh trùng nếu các dải được cấp không chồng nhau.
- **Time-sortable:** khi sort ID, record có được xếp gần với giờ tạo không? ID timestamp giúp ước lượng, nhưng clock skew và jump có thể đảo thứ tự.
- **Causal order:** nếu thao tác B đọc hoặc phụ thuộc A, timestamp của B có lớn hơn A không? Lamport/HLC có thể đảm bảo khi dependency được truyền tới node tạo B.
- **Linearizable order:** nếu request A hoàn tất trước khi B bắt đầu, B có chắc nhận thứ tự lớn hơn không? Cần một bộ cấp ID tuyến tính hóa hoặc một giao thức tương đương.
- **Commit order:** transaction nào thực sự commit/visible trước? Đây là quy tắc của transaction system; không thể suy ra chỉ từ UUID, thời gian tạo ID hay counter được gọi trước commit.

Với khóa cần duy nhất nhưng không cần thứ tự toàn cục, UUID có thể đơn giản hơn một dịch vụ trung tâm. Với feed cần sắp gần theo thời gian, ID timestamp có thể tiện nếu giao diện hiểu rằng thứ tự chỉ gần đúng. Với transaction ID để tạo snapshot nhất quán, Lamport/HLC chỉ phù hợp khi giao thức duy trì quan hệ causal cần thiết. Nếu tính đúng đắn phụ thuộc việc cập nhật quyền trên shard A đứng trước write trên shard B, cần chuyển causal context hoặc một thứ tự toàn cục được bảo đảm — đừng dùng timestamp local làm bằng chứng.

## Tự kiểm tra

**B ghi một giá trị sau khi đọc giá trị A, nhưng timestamp của B nhỏ hơn vì đồng hồ B chậm. Hai write có concurrent không?** Không. B phụ thuộc vào A, nên A happens before B. Timestamp vật lý sai thứ tự; LWW vẫn có thể làm mất B.

**Hai Lamport timestamp `(1,A)` và `(1,C)` được sort theo node ID. Có thể kết luận A xảy ra trước C không?** Không. Tie-break tạo thứ tự toàn phần để so sánh, nhưng hai event vẫn có thể concurrent.

**UUIDv7 có chứng minh transaction nào commit trước không?** Không. Timestamp prefix giúp sắp gần theo giờ; clock skew có thể đảo thứ tự, và ID có thể được cấp trước khi transaction commit.

**Nếu cần B luôn nhận ID lớn hơn A khi request cấp ID A đã hoàn tất trước lúc request B bắt đầu, chọn gì?** Dùng ID generator tuyến tính hóa hoặc cơ chế có guarantee tương đương, rồi tính đến chi phí coordination, persistence, replication và latency.

Nguồn đọc: *Designing Data-Intensive Applications*, ấn bản 2, chương 6, 9 và 10. Bài này tập trung vào thời gian, causality và thứ tự ID; timeout, process pause, lease và fencing được giải thích trong các bài chuyên về failure/lease.


---
title: "Đặt dữ liệu để transaction ít phải đi xa"
category: "Database"
description: "Theo một lần checkout để thấy shard key quyết định dữ liệu ở đâu, transaction cần bao nhiêu participant và invariant nào cần phối hợp."
updated: 2026-10-27
translationKey: "database/distributed-transactions-and-partitioning"
---

Một cửa hàng trực tuyến có thể lưu đơn hàng rất nhanh, nhưng mỗi lần khách bấm mua lại chạm vào nhiều loại dữ liệu: thông tin khách, đơn hàng, từng dòng sản phẩm và tồn kho. Cách ta đặt các bản ghi lên shard quyết định những thao tác nào được xử lý tại một nơi, thao tác nào phải gọi nhiều node và quy tắc nghiệp vụ nào cần một quyết định chung.

**Shard key** vì vậy không chỉ là cột giúp chia dữ liệu cho đều. Nó đặt ra ranh giới vật lý mà transaction phải đi qua. Nếu các bản ghi cần cập nhật cùng nhau nằm trên một shard, database có thể dùng transaction cục bộ của shard đó. Nếu chúng nằm ở nhiều shard, hệ thống cần protocol phân tán để giữ kết quả nhất quán.

## Từ routing key đến participant

Database chia keyspace thành các **partition**. Mỗi partition được phục vụ và thường được nhân bản bởi một nhóm node; nhóm đó là **replica set**. Một **routing key** cho biết partition nào sở hữu bản ghi. Nhiều hệ thống dùng từ *shard* để chỉ partition cùng nhóm replica phục vụ partition ấy.

Routing key không nhất thiết trùng với primary key. Một bảng có thể dùng `order_id` để nhận diện duy nhất đơn hàng, nhưng đặt mọi đơn của cùng một khách lên shard theo `customer_id`. Khi đó, database định tuyến thao tác bằng `customer_id`; `order_id` vẫn là một phần của khóa dữ liệu và có thể cần một index khác để tra cứu ngược.

Trước khi chạy transaction, hãy liệt kê các bản ghi cần đọc hoặc ghi, áp dụng routing key cho từng bản ghi, rồi gom chúng theo shard. Mỗi shard chứa ít nhất một thao tác của transaction là một **participant**. Coordinator không cần liên hệ từng dòng dữ liệu; nó phối hợp các participant đã được xác định.

```mermaid
flowchart LR
    tx[Checkout: tạo đơn và trừ tồn kho]
    coord[Transaction coordinator]
    subgraph customerShard["Shard A · route theo customer_id"]
        order[Đơn hàng và order lines]
    end
    subgraph inventoryShard["Shard B · route theo product_id"]
        stock1[Tồn kho sản phẩm 18]
        stock2[Tồn kho sản phẩm 42]
    end
    tx -->|customer_id| order
    tx -->|product_id| stock1
    tx -->|product_id| stock2
    coord -->|participant A| order
    coord -->|participant B| stock1
    coord -->|participant C nếu cần| stock2
```

Nếu đơn chỉ ghi dữ liệu đơn hàng và các dòng hàng cùng `customer_id`, chúng có thể nằm ở một shard. Thêm thao tác trừ tồn kho theo `product_id` có thể đưa thêm một hoặc nhiều shard vào transaction. Hai sản phẩm đôi khi cùng rơi vào một shard; số participant là số shard duy nhất được chạm tới, không phải số dòng.

| Thao tác | Routing key điển hình | Participant có thể cần | Hệ quả |
| --- | --- | --- | --- |
| Đọc khách và tạo đơn cùng các dòng hàng | `customer_id` | Một shard khách hàng | Transaction có thể chạy cục bộ nếu mọi ghi cùng partition. |
| Đổi tồn kho cho một sản phẩm | `product_id` | Một shard sản phẩm | Ràng buộc tồn kho cho sản phẩm đó có thể được kiểm tra tại owner của nó. |
| Tạo đơn và trừ tồn kho của nhiều sản phẩm | `customer_id` và nhiều `product_id` | Shard khách hàng cùng các shard sản phẩm bị chạm tới | Muốn mọi thay đổi cùng commit hoặc cùng abort thì cần quyết định phân tán. |
| Tính tổng doanh thu của toàn cửa hàng | Không có một routing key hẹp | Nhiều hoặc toàn bộ shard | Đây là truy vấn fan-out; nó không tự tạo một snapshot transaction nhất quán. |

## Chọn cách chia để đặt dữ liệu đúng chỗ

Phân vùng theo **range** đặt các key gần nhau vào cùng partition. Truy vấn như “đơn hàng của khách trong tháng này” có thể đọc một vùng liên tục, nhưng range nóng hoặc key tăng tuần tự có thể dồn tải vào một shard. Có thể chia range nóng thành partition nhỏ hơn, song lúc đó thao tác trên toàn range có thể phải đi qua nhiều nơi.

Phân vùng theo **hash** lấy hash của routing key để phân phối các key gần nhau ra nhiều vị trí. Cách này thường giảm hotspot do thứ tự tự nhiên của key, nhưng làm mất locality theo range: một truy vấn khoảng ngày hoặc khoảng số có thể phải hỏi nhiều shard.

Phép `hash(key) mod N` đơn giản khi cluster có `N` node. Nhưng khi thêm node và đổi `N`, phần dư thay đổi với phần lớn key; rất nhiều dữ liệu có thể phải chuyển. **Consistent hashing** ánh xạ hash lên một vòng: mỗi node sở hữu đoạn vòng sau node đứng trước nó. Khi một node tham gia hoặc rời đi, hệ thống thường chỉ phải chuyển một phần vùng lân cận, thay vì tính lại owner cho gần như toàn bộ keyspace. Với hash phân bố đều, lượng key cần chuyển trung bình có thể vào khoảng `K/N` cho `K` key và `N` node.

Consistent hashing chỉ giới hạn phạm vi remap. Nó không tự cân bằng một key quá nóng, không bảo đảm các node có cùng dung lượng, và không di chuyển dữ liệu an toàn thay cho database. Hệ thống vẫn phải phối hợp việc copy dữ liệu, bắt kịp các write đến trong lúc copy, đổi metadata sở hữu và cập nhật routing. Virtual nodes hoặc tách range nóng có thể cải thiện phân bố; chúng không thay thế quy tắc ownership và migration.

| Cách đặt | Tốt ở đâu | Cái giá thường gặp |
| --- | --- | --- |
| Range partitioning | Truy vấn theo khoảng, đọc dữ liệu gần nhau | Skew và hot range; cần chia lại biên khi tải đổi. |
| Hash partitioning | Phân tán key có thứ tự tự nhiên hoặc ghi tăng dần | Range query fan-out; đổi modulo có thể gây di chuyển lớn. |
| Consistent hashing | Hạn chế số key bị remap khi node membership đổi | Không tự đảm bảo cân bằng tải, transaction atomicity hay migration không mất dữ liệu. |

## Cùng nghiệp vụ, hai cách đặt dữ liệu

Giả sử bảng đơn hàng và các dòng hàng cùng route theo `customer_id`, còn bảng tồn kho route theo `product_id`. Tạo order header và các order lines khi đó thường nằm trên cùng shard khách hàng. Lợi ích này rất rõ với trang lịch sử mua hàng: database đọc dữ liệu khách cùng các đơn liên quan mà không scatter tới mọi node.

Nhưng tồn kho là một sự thật dùng chung cho mọi khách. Nếu khách A và khách B cùng mua sản phẩm 18, cả hai thao tác phải đến shard sở hữu `product_id=18`. Ta không thể sao chép tùy ý một bản tồn kho riêng cho từng khách rồi vẫn coi mỗi bản là nguồn sự thật: hai khách có thể cùng thấy một món cuối và cùng bán nó.

Khi checkout chạm vào order shard và các shard tồn kho, transaction có nhiều participant. Nếu yêu cầu là “hoặc tạo đơn và trừ đủ mọi mặt hàng, hoặc không thay đổi gì”, coordinator cần một protocol atomic commit như 2PC. Với các sản phẩm ở những replica group khác nhau, từng group phải chuẩn bị phần việc của nó rồi theo cùng một quyết định cuối. 2PC giúp các shard có chung kết quả của **một transaction**; nó không tự xếp thứ tự hai checkout cạnh tranh hay giữ mọi invariant cross-shard. Ta vẫn cần concurrency control với phạm vi phù hợp. [Bài về protocol transaction phân tán](../distributed-transaction-protocols/) theo dõi trạng thái prepare, decision và recovery chi tiết.

Đổi shard key có thể đổi participant graph mà không đổi quy tắc nghiệp vụ. Nếu chọn `customer_id` để đưa order data lại gần nhau, checkout vẫn có thể đụng nhiều inventory shard. Nếu cố đặt inventory theo customer, một sản phẩm sẽ có nhiều bản sao hoặc phải chuyển owner khi khách đổi; khi ấy câu hỏi khó chỉ chuyển sang đồng bộ các bản sao. Nếu ưu tiên `product_id`, kiểm tra tồn kho đơn lẻ trở nên tự nhiên, nhưng màn hình tổng hợp đơn theo khách phải hỏi nhiều nơi.

Do đó, hãy chọn key từ các giao dịch và truy vấn thật thường gặp. Ưu tiên co-locate những bản ghi thường được đọc/ghi cùng nhau; sau đó kiểm tra key có gây hotspot hoặc làm truy vấn quan trọng phải fan-out hay không. Không có một shard key tối ưu đồng thời cho mọi truy vấn. Một số thao tác hiếm nhưng cần invariant toàn cục có thể chấp nhận phối hợp; một số workload lớn lại cần chia nhỏ một khách hàng hoặc tenant nóng và đổi lấy thêm participant.

## Invariant quyết định lúc nào cần phối hợp

Không phải mọi thao tác nhiều shard đều cần cùng một mức bảo đảm. Hãy viết invariant thành một câu kiểm tra được. “Số tồn kho của sản phẩm không âm” có thể được kiểm tra tại shard sở hữu sản phẩm, nếu mọi cập nhật cho sản phẩm đi qua owner đó. “Đơn chỉ được xác nhận khi mọi mặt hàng đã được trừ kho, và mọi khoản trừ thuộc đơn đã xác nhận” liên quan order shard cùng các shard chứa tồn kho. Đây là invariant vượt ranh giới vật lý.

Một shard key tốt làm nhiều invariant nằm gọn bên trong một participant. Nếu invariant thật sự nối nhiều participant, ta phải phối hợp hoặc thay đổi cách chia quyền thực hiện operation. Ví dụ, với giới hạn bán `100` vé, có thể cấp trước quyền bán thành các quota nhỏ cho từng region. Mỗi region trừ quota của mình mà không hỏi region khác trong từng request; chuyển quota giữa các nơi lại cần phối hợp. Quyền được cấp trước biến một thao tác toàn cục thành các thao tác cục bộ có giới hạn rõ.

Đây là ý của **invariant confluence**: nếu hai replica bắt đầu từ trạng thái hợp lệ, thực hiện operation độc lập, rồi merge, liệu kết quả sau merge có còn hợp lệ không? Nếu câu trả lời có — chẳng hạn cộng dồn hai sự kiện độc lập mà không có trần — operation có thể được thiết kế để tránh phối hợp trong điều kiện đó. Nếu hai region đều có thể bán chiếc vé cuối, merge sẽ cho thấy đã bán hai vé cho một chỗ; invariant không tự được bảo toàn. Khi ấy cần phối hợp, một owner duy nhất, hoặc phân chia quyền như quota/escrow trước.

**Read Atomic (RA)** và RAMP giải quyết một vấn đề khác: reader không nên thấy chỉ một phần write-set của transaction, ví dụ thấy order đã cập nhật nhưng index liên quan chưa thấy. RAMP dùng metadata và versions để phát hiện rồi sửa fractured read. Nó không tự giữ invariant “không bán quá tồn”, không cung cấp serializability và không loại bỏ protocol ghi. Dùng RAMP khi cần atomic visibility của các bản ghi liên quan; dùng concurrency control phù hợp khi các transaction cạnh tranh phải cùng giữ một quy tắc nghiệp vụ. Bài #57 giải thích rõ ranh giới này cùng giới hạn của từng protocol.

## Một cách chọn shard key có thể kiểm tra lại

Với mỗi transaction quan trọng, ghi lại: những entity nào được đọc/ghi, routing key của từng entity, shard dự kiến và invariant nó kiểm tra. Sau đó hỏi ba điều:

1. Nếu các bản ghi cùng một thao tác nằm chung shard, database có thể giữ invariant bằng transaction cục bộ không?
2. Nếu chúng nằm khác shard, protocol nào tạo cùng quyết định commit/abort, và isolation nào bảo vệ các thao tác cạnh tranh?
3. Nếu muốn bỏ phối hợp, invariant có merge được an toàn không; nếu không, có thể phân bổ trước quota hoặc chọn một owner cho phép đó không?

Việc này biến shard key thành quyết định có thể giải thích: ta biết nó giúp giao dịch nào chạy gần dữ liệu, khiến giao dịch nào phải đi xa, và invariant nào buộc hệ thống trả chi phí phối hợp.

Đọc tiếp [sharding và data placement](../sharding-routing-and-data-placement/) để xem routing, range/hash và fan-out; [rebalance và hotspot](../shard-rebalancing-hotspots-and-secondary-indexes/) cho chuyển ownership; [protocol transaction phân tán](../distributed-transaction-protocols/) cho state machine và recovery.

Nguồn: *Database Internals*, Ch.13, PDF pp.417–425, 430–432; *Designing Data-Intensive Applications*, ấn bản 2, Ch.7, PDF pp.275–286, 289–293. Phần invariant confluence đối chiếu thêm bài báo của Bailis và cộng sự, [Coordination Avoidance in Database Systems](https://www.vldb.org/pvldb/vol8/p185-bailis.pdf); ví dụ escrow tham khảo O’Neil, [The Escrow Transactional Method](https://ics.uci.edu/~cs223/papers/p405-o_neil.pdf). Các giao thức cụ thể và giới hạn của RAMP được giải thích ở [bài chuyên sâu về transaction phân tán](../distributed-transaction-protocols/).

## Tự kiểm tra

**Đơn hàng route theo `customer_id`, tồn kho route theo `product_id`. Checkout chạm vào mấy participant?** Một shard đơn hàng và mọi shard tồn kho khác nhau mà các sản phẩm trong giỏ ánh xạ tới; nếu hai sản phẩm cùng shard thì chúng là một participant.

**Nếu đổi partition key, invariant nghiệp vụ có đổi theo không?** Không. Key đổi vị trí dữ liệu và tập participant; yêu cầu “hoặc tất cả cùng commit, hoặc không đổi gì” vẫn giữ nguyên.

**Consistent hashing có bảo đảm không cần migration protocol không?** Không. Nó giảm phạm vi key phải remap; database vẫn phải chuyển/catch up dữ liệu và đổi ownership/routing an toàn.

**RAMP có ngăn hai checkout bán chiếc vé cuối không?** Không. RAMP giữ atomic visibility của write-set khi đọc; invariant cạnh tranh cần concurrency control, ownership hoặc quota phù hợp.

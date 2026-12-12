---
title: "Database ghi nhận thay đổi dữ liệu thế nào?"
category: "Database"
tags: ["database", "cdc", "change-log", "replication", "snapshot"]
description: "Tìm hiểu change data capture, vị trí log, snapshot nhất quán, thứ tự transaction, cách tiếp tục sau gián đoạn và giới hạn của lịch sử thay đổi."
updated: 2026-10-27
translationKey: "database/database-change-data-capture"
---

Một bản ghi trong database có thể được sao chép sang chỉ mục tìm kiếm, bảng tổng hợp hoặc một database phục vụ truy vấn khác. Nếu ứng dụng tự ghi từng nơi, hai bản sao có thể nhận các lần cập nhật theo thứ tự khác nhau. Nếu chỉ chụp lại toàn bộ database theo lịch, bản sao lại cũ giữa hai lần chụp. Ta cần một cách lấy các thay đổi mà database đã chấp nhận, theo đúng thứ tự của nó.

**Change data capture (CDC)** là cách đọc những thay đổi đã được ghi vào database rồi đưa chúng ra một dạng mà hệ thống khác có thể áp dụng. Hãy xem CDC như một giao diện để theo dõi log ghi của database, chứ không phải một truy vấn định kỳ vào các hàng hiện tại. Phân biệt này quyết định cách dựng bản sao ban đầu, cách xử lý retry và những gì ta có thể khôi phục khi consumer ngừng đọc.

## Vì sao `updated_at` không phải change log?

Giả sử bảng `users` có `id`, `name` và `updated_at`. Một job chạy mỗi phút, lấy các hàng có `updated_at` lớn hơn mốc lần trước. Cách này có thể phù hợp nếu ta chỉ cần đồng bộ trạng thái hiện tại, nhưng nó không tự lưu lại từng thay đổi.

Nếu tên của một người lần lượt đổi từ `An` sang `Bình` rồi `Chi` trong một phút, lần poll tiếp theo chỉ nhìn thấy `Chi`. Hai trạng thái trung gian đã bị ghi đè. Nếu hàng bị xóa, nó không còn để truy vấn; consumer không biết phải xóa bản sao của mình trừ khi ứng dụng ghi thêm tombstone hoặc một bảng lịch sử.

Mốc thời gian còn có thể bỏ sót một hàng do thời điểm ghi khác với thời điểm commit. Ví dụ, transaction A sửa user 7 và đặt `updated_at = 10:00:04`, nhưng chưa commit. Job poll chạy lúc 10:00:05, chưa nhìn thấy A; trong lúc đó nó nhìn thấy một hàng khác có thời gian 10:00:05 và lưu mốc này. A commit lúc 10:00:06. Lần sau điều kiện `updated_at > 10:00:05` không tìm lại user 7, dù thay đổi của A đã commit.

Timestamp trùng nhau, độ chính xác của đồng hồ và cập nhật từ các máy có đồng hồ lệch nhau cũng làm mốc khó xác định. Có thể giảm rủi ro bằng cách đọc chồng lấn một khoảng thời gian, dùng `(updated_at, id)` làm cursor, xử lý lại một cách idempotent, ghi tombstone khi xóa và chạy đối soát định kỳ. Những biện pháp này hữu ích cho polling, nhưng vẫn không biến cột thời gian thành lịch sử mọi thao tác đã commit.

## Change log ghi lại điều gì?

Database thường có log phục vụ phục hồi sau sự cố và sao chép replica. CDC đọc log đó qua một giao diện được hỗ trợ rồi chuyển chi tiết lưu trữ thành bản ghi thay đổi có thể tiêu thụ. Trong một bản ghi CDC thường có bảng, khóa hàng, loại thao tác, dữ liệu hàng liên quan, định danh transaction và vị trí trong log. Schema chính xác tùy database và connector; không nên giả định lần nào cũng có đầy đủ cả giá trị cũ lẫn mới.

Thứ tự trong log cho biết database đã xếp các thay đổi như thế nào. Nếu hai transaction đồng thời đặt `status` của cùng một đơn thành `paid` và `cancelled`, database chọn thứ tự ghi. Consumer đọc log và áp dụng hai transaction theo thứ tự ấy có thể đi tới trạng thái cuối giống nguồn. Nếu ứng dụng tự ghi database rồi chỉ mục tìm kiếm bằng hai request độc lập, request thứ hai có thể tới chỉ mục trước request thứ nhất; CDC loại bỏ kiểu sắp thứ tự riêng đó bằng cách lấy thứ tự từ database nguồn.

Vị trí log không phải đồng hồ toàn cục. PostgreSQL có thể biểu diễn vị trí bằng LSN; MySQL có binary log coordinates và có thể dùng GTID để nhận dạng transaction. Các khái niệm này thuộc cùng họ “tiến độ trong log” nhưng không phải cùng một định dạng hay luôn so sánh được giữa các database độc lập. Khi có nhiều nguồn, mỗi nguồn cần cursor riêng hoặc một cơ chế khác để xác định thứ tự cần thiết.

Các con số `P=730`, `P=731` bên dưới chỉ là vị trí minh họa. Chúng không khẳng định log position thật là số nguyên tăng đều, mỗi transaction chiếm đúng một vị trí, hay LSN và GTID có thể đổi qua lại bằng phép tính đơn giản.

CDC thường bất đồng bộ: database commit trước, consumer mới nhận và áp dụng thay đổi. Consumer chậm vì vậy tạo replication lag ở bản sao, không nhất thiết chặn transaction của database nguồn. Đổi lại, một lần ghi thành công ở nguồn chưa có nghĩa là chỉ mục hay bảng dẫn xuất đã cập nhật xong. Nếu màn hình cần đọc ngay thay đổi vừa ghi, hệ thống phải có cách chờ consumer, đọc lại từ nguồn hoặc thể hiện rõ độ trễ.

### PostgreSQL và MySQL có định dạng log riêng

Trong PostgreSQL 18, logical decoding đọc WAL và chuyển nó thành tuple hoặc dạng khác do output plugin tạo. Logical replication slot theo dõi một luồng thay đổi của một database; PostgreSQL có thể xuất snapshot cùng vị trí bắt đầu của luồng để dùng khi tạo bản sao ban đầu. `pg_replication_slots` cho biết cursor và trạng thái WAL còn cần cho slot. Khi một transaction lớn được xử lý theo chế độ cơ bản, các callback đầu ra được gọi khi transaction commit; plugin hỗ trợ streaming có thể gửi các phần khi transaction còn chạy, nên consumer vẫn phải đợi dấu commit trước khi công bố toàn bộ transaction và bỏ phần đã abort.

Trong MySQL 8.4, binary log có thể lưu thay đổi theo hàng, câu lệnh hoặc chế độ hỗn hợp; mặc định là row-based. Row-based log mô tả hàng bị thay đổi, nhưng DDL như `ALTER TABLE` vẫn được ghi theo dạng statement. Vì thế, đừng coi luồng row changes là sổ ghi mọi lần đổi schema. PostgreSQL logical replication cũng không tự phát lại DDL sang subscriber. Cách CDC biểu diễn `UPDATE` và `DELETE` còn phụ thuộc cấu hình như replica identity, row image và connector; consumer phải dùng khóa đúng để áp dụng thay đổi và phối hợp migration schema riêng.

## Nối snapshot với log mà không để hở khoảng trống

Một consumer mới chưa có dữ liệu để cập nhật chỉ từ các thay đổi gần đây. Nó cần bản trạng thái hiện tại trước, rồi mới có thể theo kịp các transaction phát sinh trong lúc sao chép. Nhưng snapshot và log phải khớp tại cùng một ranh giới.

Giả sử snapshot biểu diễn trạng thái sau log position `P=730`. Trong lúc consumer đang đọc snapshot, nguồn commit hai transaction: `P=731` đổi tên user 1, còn `P=732` xóa user 2. Consumer trước hết tải toàn bộ trạng thái của snapshot, rồi mới áp các thay đổi có vị trí lớn hơn `P=730`:

```mermaid
sequenceDiagram
    participant DB as Database nguồn
    participant C as Consumer CDC
    participant V as Bản sao dẫn xuất
    DB->>C: Bắt đầu snapshot nhất quán tại P=730
    Note over DB: Commit T1 tại P=731: UPDATE user 1
    Note over DB: Commit T2 tại P=732: DELETE user 2
    DB-->>C: Các hàng trong snapshot tại P=730
    C->>V: Nạp các hàng từ snapshot P=730
    C->>V: Áp T1 tại P=731
    C->>V: Áp T2 tại P=732
```

Nếu chỉ chụp snapshot rồi đọc log từ “bây giờ” sau khi việc chụp kết thúc, thay đổi có thể xảy ra giữa hai bước và không nằm trong snapshot lẫn phần log được đọc. Nếu bắt đầu log trước nhưng không biết snapshot đã bao gồm tới đâu, có thể áp lại thay đổi và cần xử lý trùng. Database hoặc công cụ CDC phải phối hợp snapshot với một vị trí log nhất quán; khi tự ghép hai quy trình, người vận hành phải tạo được cùng bảo đảm đó.

Trong ví dụ nhỏ, snapshot tại `P=730` chứa user `(1, An)`, `(2, Bình)` và `(3, Chi)`. Transaction `P=731` đổi user 1 thành `Ân`; transaction `P=732` xóa user 2; transaction `P=733` thêm user 4 là `Dung`. Sau khi snapshot được nạp và ba transaction được áp theo vị trí, bản sao chứa `(1, Ân)`, `(3, Chi)`, `(4, Dung)`. Hàng user 2 vắng mặt vì consumer đã nhận thao tác xóa, chứ không phải vì hàng đó không có trong snapshot.

## Giữ ranh giới transaction và chịu được gửi lại

Một transaction có thể sửa nhiều hàng cùng lúc. Nếu nó chuyển tiền bằng cách trừ tài khoản A, cộng tài khoản B và ghi một hàng ledger, bản sao tạm thời chỉ áp được hai trong ba thay đổi sẽ biểu diễn trạng thái chưa từng commit ở nguồn. Consumer cần biết các thay đổi nào thuộc cùng transaction và chỉ công bố chúng như một đơn vị khi yêu cầu nhất quán đòi hỏi như vậy.

Đây là mô hình cho các bảng có transaction thật sự, chẳng hạn InnoDB. Với MySQL, các bảng nontransactional không thể hoàn tác như InnoDB; trộn thay đổi transactional và nontransactional trong cùng một transaction có thể tạo ra hành vi log và rollback khác. Cần xác minh loại storage engine của bảng nguồn trước khi dựa vào ranh giới atomicity.

Tuy nhiên, vị trí nguồn không tự làm thao tác ghi đích và lưu checkpoint trở thành một transaction nguyên tử. Nếu consumer ghi kết quả vào đích rồi crash trước khi lưu vị trí, nó sẽ đọc và áp lại cùng transaction sau khi khởi động. Nếu lưu vị trí trước rồi crash trước khi ghi đích, thay đổi có thể bị bỏ qua vĩnh viễn.

Khi đích là một database có thể tham gia transaction, có thể cập nhật dữ liệu dẫn xuất và checkpoint trong cùng transaction. Nếu không, thiết kế thường phải chịu được giao lại: upsert theo khóa nguồn, lưu phiên bản hoặc vị trí cuối đã áp cho mỗi khóa, và làm thao tác lặp lại không đổi kết quả. Với xóa, giữ tombstone hoặc trạng thái phiên bản đủ lâu để một bản ghi cũ được gửi lại không làm sống lại hàng đã xóa. “Đã đọc qua vị trí 733” chỉ hữu ích khi trạng thái đích phản ánh đầy đủ mọi thay đổi tới vị trí đó.

PostgreSQL cũng ghi rõ rằng sau sự cố, một slot có thể bắt đầu lại từ LSN cũ và gửi lại một số thay đổi gần đây; client phải chịu được bản ghi lặp. Đây là lý do thực tế để phân biệt “nguồn có cursor” với “mọi hiệu ứng bên ngoài được thực hiện đúng một lần”. CDC không tự cung cấp đảm bảo end-to-end exactly-once.

## Log có thể hết hạn và schema có thể đổi

Replication log thường được giữ đủ lâu để replica hoặc consumer chậm bắt kịp, nhưng không nhất thiết giữ mọi thay đổi mãi mãi. Trong PostgreSQL, slot có thể giữ WAL cần cho consumer; nếu giữ không giới hạn, consumer ngừng lâu có thể làm thư mục WAL tăng và chiếm hết đĩa. Đặt giới hạn giữ WAL lại có thể khiến slot không còn đủ log để tiếp tục. MySQL 8.4 mặc định tự hết hạn binary log sau 30 ngày; purge một file mà replica đang cần có thể khiến replica không tiếp tục được khi kết nối lại.

Một số hệ thống lưu change log có thể **compact theo khóa**: giữ phiên bản đầy đủ mới nhất của mỗi hàng, bỏ các phiên bản trước, và giữ tombstone để biểu thị hàng đã bị xóa. Cách này có thể đủ để dựng trạng thái hiện tại với ít dữ liệu hơn, nhưng không trả lời được hàng đã đi qua những trạng thái nào. Nó chỉ an toàn nếu bản ghi mới thay thế đủ thông tin của bản ghi cũ; một patch chỉ chứa vài cột cần được ghép với trạng thái trước đó. Compaction vì vậy là lựa chọn biểu diễn và lưu trữ, không phải cách giữ lịch sử audit.


Vì vậy, consumer phải lưu cursor bền vững, theo dõi độ trễ và lượng log đang bị giữ, đặt retention dài hơn khoảng gián đoạn dự kiến, và có phương án tạo lại bản sao. Nếu vị trí cần đọc đã bị xóa, không thể chỉ bỏ qua tới vị trí mới rồi giả vờ không mất dữ liệu. Với một view có thể dựng lại từ trạng thái nguồn hiện tại, hãy tạo snapshot mới gắn với vị trí log mới rồi tiếp tục từ đó. Nếu cần biết mọi trạng thái trung gian trong nhiều năm, phải thiết kế một lịch sử/audit log có chính sách lưu trữ riêng; replication log vận hành không phải mặc định là kho lịch sử đó.

Giữ mọi thay đổi bất biến cũng có chi phí: dữ liệu ghi nhiều lần rồi xóa vẫn làm lịch sử phình ra, và việc xóa khỏi bảng hiện tại không tự xóa bản sao trong change log, snapshot, backup hay các bản dẫn xuất. Nếu cần xóa dữ liệu khỏi toàn bộ vòng đời lưu trữ, phải tính trước retention, compaction, backup và khóa mã hóa. Crypto-shredding — hủy khóa dùng để giải mã — có thể làm bản mã không còn dùng được, nhưng dữ liệu mã hóa vẫn tồn tại và phạm vi khóa quyết định những dữ liệu nào bị ảnh hưởng cùng lúc.

Schema của nguồn cũng trở thành hợp đồng với consumer nếu event chứa tên cột và kiểu dữ liệu. Xóa hoặc đổi nghĩa một cột có thể làm consumer hỏng hoặc hiểu sai. Dùng quy trình thay schema tương thích, phiên bản hóa hợp đồng hoặc một outbox table có schema ổn định. Outbox có ích khi ứng dụng cần phát sự kiện mang ý nghĩa nghiệp vụ: ghi hàng nghiệp vụ và hàng outbox trong cùng transaction để không xảy ra cảnh nghiệp vụ đã commit nhưng sự kiện bị bỏ quên. Consumer vẫn phải xử lý retry và schema như với mọi nguồn CDC.

## CDC không đồng nghĩa với domain event

CDC ghi lại thay đổi ở mức database: chẳng hạn `orders.status` đổi từ `paid` thành `cancelled`. Nó giúp tái tạo trạng thái mới, nhưng tự nó không nhất thiết trả lời ai đã hủy, vì sao họ hủy, hay đó là quyết định nghiệp vụ nào. Những thông tin đó có thể không nằm trong hàng hoặc không còn sau lần cập nhật tiếp theo.

Domain event được ứng dụng đặt tên theo điều đã xảy ra trong nghiệp vụ, ví dụ `OrderCancelledByCustomer`, kèm dữ kiện cần thiết để hiểu hành động. Event sourcing còn đi xa hơn: nó lấy chuỗi domain event bất biến làm hồ sơ gốc và dựng trạng thái hiện tại bằng cách phát lại chúng. CDC thường được thêm vào một database mutable sẵn có để theo dõi thay đổi hàng; event sourcing đòi hỏi mô hình ghi của ứng dụng được thiết kế quanh event ngay từ đầu.

Một log CDC có thể giúp tạo chỉ mục, replica hoặc view khác. Nhưng log đó có thể chỉ chứa phiên bản mới nhất của một hàng, bị rút gọn bởi retention hoặc cần snapshot để dựng lại. Nó không nhất thiết chứa ý định nghiệp vụ hay đủ lịch sử để phát lại mọi quyết định. Chọn CDC khi cần đồng bộ trạng thái từ nguồn database; chọn domain event khi consumer cần biết sự kiện nghiệp vụ có nghĩa gì. Hai cách có thể cùng tồn tại, nhưng không nên coi một row update là domain event chỉ bằng cách đổi tên nó.

## Trạng thái hiện tại và lịch sử thay đổi trả lời hai câu hỏi khác nhau

Một bảng thường giữ câu trả lời cho câu hỏi **“hiện giờ còn bao nhiêu?”**. Change log ghi lại các bước làm trạng thái thay đổi; nếu còn đủ log và phép biến đổi xác định, ta có thể phát lại chúng để tạo trạng thái hiện tại. Có thể hình dung bảng là một bản tóm tắt được tính từ các thay đổi, còn log là lịch sử đi tới bản tóm tắt đó. Materialized view cũng là một trạng thái dẫn xuất: nó lưu sẵn câu trả lời cho một query để đọc nhanh.

Ví dụ `inventory(sku, quantity)` đang có `quantity = 7`. CDC có thể phát hai phiên bản hàng đầy đủ: `quantity = 10`, rồi `quantity = 7`. Nếu mỗi sự kiện thay thế toàn bộ phiên bản trước theo cùng khóa, compaction có thể bỏ phiên bản đầu và vẫn dựng được **số lượng hiện tại**. Nhưng nếu log chứa các sự kiện nghiệp vụ `Received(10)` rồi `Sold(3)`, cả hai cùng giải thích vì sao số lượng thành 7. Bỏ sự kiện đầu sẽ làm mất lịch sử nhập hàng; sự kiện thứ hai không thay thế nó.

Khác biệt này cũng quyết định có thể phục hồi gì sau sự cố. Nếu bản sao database hoặc index cục bộ bị mất, một change log đã compact vẫn có thể dựng lại trạng thái hiện tại khi nó giữ phiên bản đầy đủ mới nhất của từng khóa, kể cả thông tin xóa cần thiết. Cách này không khôi phục các phiên bản cũ đã bị compact; muốn dựng lại lịch sử thì phải còn một nguồn lưu mọi chuyển đổi.

Log bất biến hữu ích khi cần truy vết hoặc sửa dữ liệu sai: thay vì xóa âm thầm giao dịch cũ, hệ thống có thể ghi thêm một thay đổi điều chỉnh để lịch sử nói rõ điều gì đã xảy ra. Đổi lại, log có thể lớn lên và khó xóa dữ liệu hơn; một change log CDC có retention hoặc compaction không mặc nhiên là sổ audit đầy đủ. Trước khi dùng log để dựng dữ liệu, hãy xác định cần khôi phục **trạng thái mới nhất** hay cần giữ **mọi chuyển đổi và lý do**.

## Tự kiểm tra

Consumer ngừng đọc lâu hơn thời gian lưu log. Khi khởi động lại, tại sao không nên chỉ bắt đầu từ vị trí mới nhất? Hãy phân biệt trường hợp đích là một chỉ mục có thể dựng lại với trường hợp đích cần lưu lịch sử mọi lần thay đổi.

**Giải thích:** Bắt đầu từ vị trí mới nhất bỏ qua các thay đổi xảy ra trong khoảng consumer ngừng hoạt động, nên đích có thể sai mà không biết. Nếu đích chỉ là bản sao trạng thái hiện tại, hãy tạo snapshot nhất quán mới, gắn snapshot với vị trí log tương ứng rồi áp các thay đổi sau ranh giới đó. Nếu cần mọi chuyển trạng thái hoặc lý do nghiệp vụ, snapshot hiện tại không khôi phục phần lịch sử đã mất; cần một event/audit log được giữ riêng đủ lâu, với chính sách retention phù hợp. CDC position chỉ cho biết consumer đã đọc tới đâu trong log còn tồn tại.

## Đọc tiếp

- [Dữ liệu dẫn xuất trong database được giữ đúng thế nào?](/vi/notes/database/materialized-views-and-incremental-maintenance/)
- [Đổi schema khi dữ liệu vẫn đang được đọc và ghi](/vi/notes/database/schema-migrations-backfills-and-rolling-upgrades/)
- [Transaction retry và idempotency](/vi/notes/database/transaction-retries-and-idempotency/)

## Tài liệu đối chiếu

- Designing Data-Intensive Applications, 2nd Edition, Chương 1, “Systems of Record and Derived Data,” PDF pp.34–35; Chương 3, “Event Sourcing and CQRS,” PDF pp.125–128; Chương 12, “Databases and Streams,” “Keeping Systems in Sync,” “Change Data Capture,” “Initial snapshot,” “CDC versus event sourcing,” “Change Data Capture and Database Schemas,” và “State, Streams, and Immutability,” PDF pp.524–536; database replicas rebuilt from a compacted change stream, PDF p.553.
- Cùng sách, Chương 13, “Composing Data Storage Technologies,” PDF p.571: database dùng index, materialized view và replication log như các cấu trúc dữ liệu có vai trò khác nhau.
- [MySQL 8.4: Binary Log](https://dev.mysql.com/doc/refman/8.4/en/binary-log.html), [binary log format](https://dev.mysql.com/doc/refman/8.4/en/binary-log-setting.html), [binary log retention and options](https://dev.mysql.com/doc/refman/8.4/en/replication-options-binary-log.html), [purging binary logs](https://dev.mysql.com/doc/refman/8.4/en/purge-binary-logs.html).
- [PostgreSQL 18: Logical Decoding Concepts](https://www.postgresql.org/docs/18/logicaldecoding-explanation.html), [logical replication subscription](https://www.postgresql.org/docs/18/logical-replication-subscription.html), [logical replication restrictions](https://www.postgresql.org/docs/18/logical-replication-restrictions.html), [publication and replica identity](https://www.postgresql.org/docs/18/logical-replication-publication.html), [large transactions in logical decoding](https://www.postgresql.org/docs/18/logicaldecoding-streaming.html), [replication slot status](https://www.postgresql.org/docs/18/view-pg-replication-slots.html), [WAL retention limits](https://www.postgresql.org/docs/18/runtime-config-replication.html).
- [MySQL 8.4: Binary Log](https://dev.mysql.com/doc/refman/8.4/en/binary-log.html), [binary log format](https://dev.mysql.com/doc/refman/8.4/en/binary-log-setting.html), [binary log retention and options](https://dev.mysql.com/doc/refman/8.4/en/replication-options-binary-log.html), [purging binary logs](https://dev.mysql.com/doc/refman/8.4/en/purge-binary-logs.html), [replication and transaction logging](https://dev.mysql.com/doc/refman/8.4/en/replication-features-transactions.html).
- [MySQL 8.4: Binary Log](https://dev.mysql.com/doc/refman/8.4/en/binary-log.html), [binary log format](https://dev.mysql.com/doc/refman/8.4/en/binary-log-setting.html), [binary log retention and options](https://dev.mysql.com/doc/refman/8.4/en/replication-options-binary-log.html), [purging binary logs](https://dev.mysql.com/doc/refman/8.4/en/purge-binary-logs.html).

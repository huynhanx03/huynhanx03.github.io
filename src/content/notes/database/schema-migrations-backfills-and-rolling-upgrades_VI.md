---
title: "Đổi schema khi dữ liệu vẫn đang được đọc và ghi"
category: "Database"
tags: ["database", "schema", "migration", "backfill", "operations"]
description: "Theo dõi một lần đổi cấu trúc dữ liệu qua các phiên bản ứng dụng, backfill theo lô, kiểm tra ràng buộc và thời điểm có thể bỏ schema cũ an toàn."
updated: 2026-10-27
translationKey: "database/schema-migrations-backfills-and-rolling-upgrades"
---

Một bảng đang có hàng triệu người dùng, trong khi dịch vụ vẫn liên tục đọc và ghi. Ta muốn đổi `name` thành `first_name` và `last_name`. Nếu đổi cột ngay rồi triển khai ứng dụng mới, instance cũ có thể vẫn truy vấn `name` và lập tức lỗi. Nếu chỉ triển khai code mới trước, database lại chưa có cột mà code cần.

Khó hơn nữa, một giá trị được ghi hôm nay có thể được instance cũ đọc ngay sau đó; những dòng dữ liệu từ nhiều năm trước vẫn còn nằm trong bảng. Code được thay trong vài phút, dữ liệu thì không tự biến mất theo code. Vì vậy một lần đổi schema an toàn phải phối hợp cả **cấu trúc database, dữ liệu, phiên bản reader và phiên bản writer**.

Bài này dùng tình huống tách tên làm ví dụ xuyên suốt. Để theo dõi phép biến đổi, tạm giả sử mọi giá trị đều có đúng hai phần theo quy tắc của ứng dụng, chẳng hạn `Ada Lovelace`. Tên một phần, tên đệm, họ ghép và khác biệt theo ngôn ngữ khiến phép tách tên thật có thể mất thông tin; sản phẩm thực tế phải xác định quy tắc và cách lưu phù hợp trước khi chạy migration.

## Một database có thể được dùng bởi nhiều phiên bản code

Trong lúc rolling deployment, một số instance đã chạy phiên bản mới, còn số khác vẫn chạy bản cũ. Ta gọi chương trình ghi một giá trị là **writer**, chương trình đọc nó là **reader**. Ứng dụng thường vừa đọc vừa ghi.

- **Backward compatibility**: reader mới hiểu được dữ liệu do writer cũ tạo ra.
- **Forward compatibility**: reader cũ không hỏng khi gặp dữ liệu do writer mới tạo ra.

Với database, hai chiều này có thể cùng cần thiết. Database không chỉ được nhiều instance truy cập cùng lúc; nó còn chứa giá trị được ghi ở nhiều thời điểm và theo nhiều dạng schema. Reader mới thường phải hiểu dữ liệu cũ. Trong giai đoạn deploy, reader cũ có thể gặp dữ liệu mới nếu writer mới đã bắt đầu ghi.

“Không schema” cũng không có nghĩa là không có cấu trúc. Nếu database không kiểm tra cấu trúc lúc ghi, code đọc vẫn thường ngầm giả định dữ liệu có trường nào và kiểu gì. Khác nhau là giả định đó được database kiểm tra rõ ràng hay bị phân tán trong các reader. Schema rõ ràng giúp phát hiện dữ liệu không hợp lệ và kiểm tra tương thích sớm; đổi lại, thao tác thay schema phải được triển khai có thứ tự.

## Chuyển đổi an toàn cần nhiều pha

Một thay đổi lớn thường đi theo trình tự **expand → backfill → validate → contract**. Đây là các pha có mục đích riêng; không nhất thiết mỗi pha là một lần deploy duy nhất.

| Pha | Database và dữ liệu | Reader/writer được phép chạy | Điều cần chứng minh trước khi đi tiếp |
| --- | --- | --- | --- |
| Expand | Thêm cột mới dạng cho phép `NULL`; giữ `name` | Code cũ vẫn đọc/ghi `name`; bản cầu nối mới vẫn đọc `name` và ghi đồng thời hai dạng | DDL đã hoàn tất; schema mới tương thích với code cũ |
| Drain writer cũ | Chưa xóa cột cũ; có thể chưa backfill | Chỉ còn writer biết giữ hai dạng đồng bộ | Không còn tiến trình, worker hay script cũ chỉ ghi `name` |
| Backfill | Tính lại tên mới từ `name` theo lô có thể tiếp tục | Reader vẫn có thể dùng `name`; writer mới cập nhật cả cũ lẫn mới trong một transaction | Không còn dòng lệch; thao tác backfill được tuần tự hóa an toàn với ghi trực tiếp |
| Validate và chuyển reader | Kiểm tra dữ liệu, rồi bật constraint phù hợp | Reader mới đọc cột mới; writer vẫn giữ cột cũ trong cửa sổ rollback | Cột mới đã đầy đủ, đúng quy tắc và được database bảo vệ nếu cần |
| Contract | Xóa đường đọc/ghi cũ, cuối cùng mới bỏ cột `name` | Chỉ phiên bản code mới được phép chạy | Không còn code phụ thuộc schema cũ; rollback về bản cũ không còn là phương án trực tiếp |

### Expand trước để hai dạng schema cùng tồn tại

Ta thêm cột mới nhưng chưa bỏ cột cũ:

```sql
ALTER TABLE users
  ADD COLUMN first_name text,
  ADD COLUMN last_name text;
```

Sau bước này, các dòng cũ vẫn có `name`; hai cột mới thường đang `NULL`. Code cũ vẫn hoạt động vì cột nó đọc chưa bị xóa. Bản ứng dụng cầu nối nên tiếp tục đọc `name` trong lúc các writer cũ còn chạy, nhưng ghi cả `name`, `first_name` và `last_name` trong cùng một transaction. Chỉ chuyển reader sang cột mới sau khi đã drain writer cũ và hoàn tất backfill.

Trong thời gian hai phiên bản chạy cùng nhau, writer cũ chỉ ghi `name`, còn bản cầu nối ghi cả hai dạng. Vì vậy **chưa thể tin cột mới là nguồn đầy đủ cho mọi dòng**. Chỉ fallback khi cột mới còn `NULL` chưa đủ: writer cũ có thể cập nhật `name` của một dòng đã được dual-write, khiến cột mới vẫn có giá trị nhưng đã cũ. Giữ reader dựa vào `name` trong lúc writer cũ còn hoạt động, trừ khi một trigger hoặc cơ chế có version bảo đảm phát hiện và đồng bộ các lần ghi cũ.

Việc giữ cả hai dạng nhất định cần một quy tắc khi chúng khác nhau: ví dụ, một transaction của writer mới cập nhật ba cột cùng lúc; mọi đường ghi được kiểm kê; tiến trình cũ phải được dừng hoặc dùng cơ chế tương thích ở database. “Dual-write” bằng hai request độc lập không tương đương với một transaction: request đầu có thể thành công, request sau thất bại, để lại hai biểu diễn không khớp.

### Backfill cần phối hợp với ghi trực tiếp

Backfill là việc đọc các dòng cũ rồi điền giá trị mới. Không nên mặc định chạy một `UPDATE` khổng lồ lúc tải cao. Trên bảng lớn, việc này có thể ghi lại nhiều dữ liệu, tạo áp lực I/O, giữ lock dòng lâu, làm phình log hoặc ảnh hưởng replica. Một công việc backfill thường chia theo khóa ổn định, có checkpoint để tiếp tục, giới hạn kích thước lô và đo tải database.

Nhưng chia lô chưa tự giải quyết race. Giả sử dòng 42 đang là `name = 'Ada Lovelace'`, các trường mới còn `NULL`:

1. Backfill đọc tên cũ và tính ra `Ada`, `Lovelace`.
2. Người dùng đổi tên thành `Grace Hopper`; ứng dụng mới cập nhật cả ba cột.
3. Backfill ghi kết quả cũ vào hai cột mới.

Kết quả lúc này là `name = 'Grace Hopper'` nhưng các cột mới lại mang tên Ada. Nếu ứng dụng sau đó chuyển reader sang cột mới, dữ liệu vừa bị backfill làm lùi trạng thái.

Trong thiết kế này, ta chỉ bắt đầu backfill sau khi đã dừng mọi writer cũ chỉ biết `name`. Các writer còn lại cập nhật cả ba cột nguyên tử trong cùng transaction. Backfill tính lại các cột mới từ `name` hiện hành cho **mọi dòng trong phạm vi**, kể cả dòng đã có giá trị mới: writer cũ có thể đã đổi `name` sau khi code cầu nối ghi hai dạng, khiến cột mới còn giá trị nhưng đã cũ. Chỉ điền `NULL` sẽ bỏ sót các dòng đó.

```sql
UPDATE users
SET first_name = split_part(name, ' ', 1),
    last_name  = split_part(name, ' ', 2)
WHERE id > :last_id
  AND id <= :high_water_mark;
```

`split_part` ở đây là cú pháp PostgreSQL và chỉ minh họa quy tắc tên hai phần đã giả định. MySQL có hàm khác; quan trọng hơn, quy tắc nghiệp vụ cần được định nghĩa trước. `:last_id` là checkpoint của lô trước; `:high_water_mark` đóng phạm vi dữ liệu cần backfill để worker có thể hoàn tất một tập hữu hạn; hai tên có dấu hai chấm là bind parameter minh họa, cú pháp thực tế tùy driver. Chỉ chụp mốc này sau khi đã drain cả writer cũ lẫn transaction của chúng; nếu một transaction đã cấp ID nhưng còn chưa commit, một lượt quét tuần tự có thể đi qua ID đó trước khi dòng xuất hiện. Sau các lô, chạy lượt kiểm tra cuối tìm những dòng thuộc tập cần chuyển còn `NULL` hoặc không khớp `name` theo quy tắc. Nếu khóa không tăng đơn điệu hoặc có thể thêm dòng ngược về phía sau mốc, hãy xác định tập cần quét bằng snapshot/cursor phù hợp và dựa vào kiểm tra cuối, không chỉ dựa vào `high_water_mark`. Bản ghi mới ngoài mốc phải được writer mới ghi đủ cả cũ lẫn mới.

Thao tác này có thể chạy lại vì nó tính lại cột mới từ `name` hiện hành, thay vì gửi giá trị cũ đã tính ở client. Database tuần tự hóa các cập nhật trên cùng dòng; nếu backfill ghi trước, writer mới sau đó ghi cả ba cột theo giá trị mới. Nếu writer mới ghi trước, `UPDATE` backfill phải tính từ dòng hiện hành theo semantics của engine. Cơ chế này chỉ đúng sau khi **mọi writer cũ chỉ cập nhật `name` đã được drain** và các writer còn lại luôn giữ hai dạng nhất quán. Hãy xác nhận hành vi cập nhật đồng thời và isolation trên engine/version đang dùng; nếu engine không cung cấp thứ tự cần thiết, dùng version check/compare-and-set để bỏ lần ghi đã lỗi thời. Câu SQL mẫu không thay thế việc kiểm tra semantics cụ thể.

Trên nhiều hệ hoặc khi dữ liệu không thể chuyển bằng một câu SQL như trên, có thể dùng cột phiên bản, thời điểm cập nhật hoặc optimistic compare-and-set. Dù chọn cách nào, điều kiện cập nhật phải chứng minh rằng backfill không thay một phiên bản mới hơn bằng kết quả tính từ phiên bản cũ. Đừng xem việc quét lại vài lần là bằng chứng đủ nếu writer cũ vẫn hoạt động.

## Validate trước khi chuyển nguồn đọc

Hoàn tất vòng lặp qua các ID chưa chứng minh dữ liệu đúng. Trước khi chuyển reader, cần kiểm tra ít nhất:

- Bao nhiêu dòng vẫn còn `first_name` hoặc `last_name` là `NULL` trong tập bắt buộc phải có dữ liệu?
- Có dòng nào chỉ có một trong hai cột mới, hoặc có giá trị mới cũ hơn `name` không?
- Với quy tắc chuyển đổi đã chọn, bao nhiêu dòng có cặp mới không khớp với `name`?
- Có tên rỗng, khoảng trắng bất thường, tên một phần hoặc ký tự cần quy tắc riêng không?
- Các unique, foreign key hay check constraint mới có vi phạm trên dữ liệu hiện hữu không?
- Tốc độ xử lý, lock, dung lượng log và replica lag có còn trong giới hạn vận hành không?

Hãy phân biệt “đã quét hết” với “đã kiểm tra đúng”. Nếu chuyển đổi có ngoại lệ hợp lệ, ghi rõ cách phân loại và cách xử lý chúng; đừng xóa ngoại lệ chỉ để làm cho truy vấn kiểm tra trả về 0.

Constraint là hàng rào cho **các giao dịch hiện tại và tương lai**, không phải công cụ tự sửa các dòng cũ. Cần dọn dữ liệu trước, rồi mới xác nhận constraint. PostgreSQL cho phép thêm một số `CHECK` hoặc foreign key ở trạng thái `NOT VALID`, sau đó dùng `VALIDATE CONSTRAINT` để kiểm tra dữ liệu cũ trong khi các dòng mới vẫn bị ràng buộc. Cách này giảm thời gian giữ lock mạnh, nhưng bước validate vẫn phải đọc dữ liệu. Với unique constraint, có thể tạo unique index bằng `CREATE UNIQUE INDEX CONCURRENTLY`, sau đó gắn nó thành constraint; thao tác concurrent có thể chậm hơn, tăng tải I/O, chờ transaction cũ và để lại index `INVALID` nếu thất bại. Việc kiểm tra uniqueness cũng có thể ảnh hưởng các write đồng thời trước khi index được đánh dấu hợp lệ. Hãy xử lý index lỗi trước khi thử lại.

Sau khi dữ liệu và constraint đạt yêu cầu, triển khai reader mới theo từng nhóm instance, theo dõi lỗi và so sánh kết quả đọc. Trong cửa sổ rollback, writer vẫn có thể duy trì `name` cùng hai cột mới. Chỉ khi hệ thống đã qua giai đoạn này mới ngừng dual-write rồi thực hiện pha contract riêng.

## “Online DDL” vẫn có thể làm hệ thống chậm hoặc chờ

Tên gọi *online* mô tả mức độ truy cập đồng thời mà một thao tác hỗ trợ, không bảo đảm thao tác miễn phí hay không có điểm chờ. Kết quả phụ thuộc loại thay đổi, engine, phiên bản, cấu hình, kích thước bảng và transaction đang hoạt động.

| Hệ và thao tác | Điều cần tính trước |
| --- | --- |
| PostgreSQL 18 `ALTER TABLE` | Phần lớn dạng `ALTER TABLE` lấy `ACCESS EXCLUSIVE` trừ khi tài liệu của dạng cụ thể nói khác. Thêm cột với default không volatile có thể chỉ thay metadata; default volatile hoặc đổi kiểu thường viết lại bảng và index, có thể cần tạm thời đến gấp đôi dung lượng. Thêm constraint có thể quét bảng; `NOT VALID` rồi `VALIDATE CONSTRAINT` thay đổi thời điểm quét và mức khóa. |
| PostgreSQL 18 tạo index | `CREATE INDEX CONCURRENTLY` cho phép DML tiếp tục nhưng quét bảng hai lần, chờ một số transaction và tăng CPU/I/O. Nó không chạy trong transaction block; lỗi có thể để lại index `INVALID`. |
| MySQL 8.4 InnoDB | Mỗi phép đổi có khả năng `INSTANT`, `INPLACE` hoặc `COPY` khác nhau. `INPLACE` không đồng nghĩa không rebuild bảng; ví dụ đổi kiểu cột có thể yêu cầu copy. Có thể chỉ định `ALGORITHM`/`LOCK` để lệnh báo lỗi nếu không đáp ứng mức dự kiến, thay vì âm thầm chấp nhận cách nặng hơn. Một số thao tác ghi các DML đồng thời vào online log rồi áp dụng; lúc áp dụng vẫn có thể gặp lỗi duplicate key. Rebuild dài có thể gây tải, tốn kém khi rollback và làm replica lag; không phải thao tác nào cũng có thể pause hoặc throttle. |
| MySQL 8.4 metadata lock | DDL online vẫn cần metadata lock khi bắt đầu hoặc commit định nghĩa mới. Transaction dài đang giữ metadata lock có thể khiến DDL chờ; yêu cầu exclusive đang chờ còn có thể làm các truy cập đến sau xếp hàng. Cần kiểm tra transaction và lock wait, không chỉ nhìn trạng thái của câu `ALTER`. |

Trước khi chạy trên production, hãy xác minh đúng operation trên đúng engine/version, đọc ma trận hỗ trợ trong tài liệu, ước lượng dung lượng tạm, chạy thử trên bản sao có quy mô đại diện, đặt timeout phù hợp và theo dõi lock, CPU/I/O, dung lượng log, replica lag cùng lỗi ứng dụng. Thử nhỏ giúp phát hiện loại thao tác; nó không tự dự đoán thời gian cho bảng lớn hoặc tải thật.

## Rollback có giới hạn; forward-fix có lúc an toàn hơn

Trong giai đoạn expand, rollback ứng dụng thường còn đơn giản vì cột và dữ liệu cũ vẫn giữ nguyên. Sau khi reader chuyển sang `first_name` và `last_name`, có thể vẫn quay lại bản cũ nếu writer tiếp tục duy trì `name` chính xác.

Sau khi ngừng dual-write hoặc xóa `name`, code cũ có thể không khởi động được hoặc đọc dữ liệu đã cũ. Hơn nữa, việc tách một chuỗi tên thành hai phần có thể mất thông tin; khi đó không thể tái tạo chắc chắn giá trị ban đầu chỉ bằng cách nối hai cột. Reverting code không đảo ngược được một phép biến đổi mất mát.

Vì vậy hãy đặt **ranh giới rollback** trước khi contract: giữ dữ liệu cũ, backup có thể phục hồi, và kiểm tra rằng mọi ghi mới vẫn được biểu diễn theo cách phiên bản cũ hiểu được. Qua ranh giới này, rollback có thể cần khôi phục dữ liệu hoặc schema; trong nhiều trường hợp forward-fix—sửa tiếp trên schema mới—ít rủi ro hơn việc đưa code cũ trở lại. Cách nào phù hợp phụ thuộc vào khả năng đảo ngược dữ liệu, thời gian lưu backup và cách hệ thống phát hành.

## Tự kiểm tra

Giả sử worker đọc `name` của ID 420 rồi tính ra Ada/Lovelace ở phía ứng dụng. Trước khi worker ghi kết quả, ứng dụng mới đổi tên người dùng thành Grace Hopper và cập nhật cả ba cột. Vì sao worker không nên ghi mù cặp tên đã tính sẵn?

**Lời giải:** kết quả Ada/Lovelace dựa trên trạng thái cũ. Nếu gửi cặp đó vô điều kiện, worker có thể ghi đè cặp Grace/Hopper vừa được lưu. Câu `UPDATE` mẫu tính từ `name` trong chính câu lệnh; nếu nó chạy trước, writer mới ghi ba cột sau đó, còn nếu writer mới chạy trước thì backfill phải tính lại từ dòng hiện hành theo semantics của engine. Nếu worker buộc phải gửi kết quả đã tính ở phía ứng dụng, nó cần kèm version hoặc giá trị cũ được mong đợi trong điều kiện cập nhật, rồi tính lại khi điều kiện không còn khớp. Cách nào cũng cần drain writer cũ và bảo đảm writer còn lại cập nhật các cột liên quan trong cùng transaction.

Sau khi đã xóa `name`, có thể rollback bằng cách triển khai lại binary cũ không? **Không nên mặc định như vậy.** Binary cũ còn cần cột đã bị xóa, và dữ liệu mới có thể không chuyển ngược chính xác. Cần giữ schema tương thích trong cửa sổ rollback hoặc chuyển sang forward-fix/khôi phục dữ liệu theo kế hoạch.

## Đọc tiếp

- [Schema là hợp đồng giữa writer và reader](/vi/notes/database/schema-compatibility-protobuf-and-avro/)
- [Mô hình dữ liệu quan hệ, document, key-value và graph](/vi/notes/database/data-models-relational-document-key-value-and-graph/)
- [Transaction retry và idempotency](/vi/notes/database/transaction-retries-and-idempotency/)

## Nguồn

- Designing Data-Intensive Applications, 2nd Edition, chương 3, “Schema flexibility in the document model”, PDF pp.104–106.
- Designing Data-Intensive Applications, 2nd Edition, chương 5, phần “The Merits of Schemas” và “Dataflow Through Databases”, PDF pp.202–203.
- [PostgreSQL 18: `ALTER TABLE`](https://www.postgresql.org/docs/18/sql-altertable.html), [tạo index đồng thời](https://www.postgresql.org/docs/18/sql-createindex.html).
- MySQL 8.4 Reference Manual: [InnoDB Online DDL](https://dev.mysql.com/doc/refman/8.4/en/innodb-online-ddl.html), [ma trận operation](https://dev.mysql.com/doc/refman/8.4/en/innodb-online-ddl-operations.html), [performance và concurrency](https://dev.mysql.com/doc/refman/8.4/en/innodb-online-ddl-performance.html), [limitations](https://dev.mysql.com/doc/refman/8.4/en/innodb-online-ddl-limitations.html), [metadata locking](https://dev.mysql.com/doc/refman/8.4/en/metadata-locking.html).

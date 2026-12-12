---
title: "File format, page layout và tính toàn vẹn dữ liệu"
category: "Database"
description: "Theo dấu bytes từ field đến cell, page, overflow và phục hồi sau lần ghi dở."
updated: 2026-10-27
translationKey: "database/database-file-formats-and-page-integrity"
---

Một hàng trong database không được lưu thành object có pointer của process như khi chương trình đang chạy. Trên đĩa, nó là dãy bytes. Khi mở lại file, engine phải biết byte nào là mã nhân viên, byte nào ghi độ dài tên, page này thuộc định dạng nào và phải làm gì nếu lần ghi trước dừng giữa chừng.

Ta sẽ theo một hàng từ bytes đến page, rồi xem giá trị lớn được đặt ở đâu và page ghi dở được nhận ra ra sao. Bài [mã hóa dữ liệu và định dạng nhị phân](/vi/notes/database/data-encoding-and-binary-formats/) giải thích encoding nền; bài [page và cách tổ chức dữ liệu](/vi/notes/database/storage-models-and-pages/) đặt file format vào mô hình lưu trữ rộng hơn.

## Đọc một record từ byte đầu tiên

Giả sử ta chọn layout minh họa này:

- <code>employee_id</code>: số nguyên không dấu 32 bit, little-endian.
- <code>status</code>: một byte.
- <code>name_length</code>: số nguyên không dấu 16 bit, little-endian.
- <code>name</code>: đúng <code>name_length</code> byte UTF-8.

Record cho nhân viên <code>0x12345678</code>, trạng thái <code>1</code>, tên “An” được mã hóa như sau:

| Offset trong record | Trường | Bytes | Cách đọc |
| --- | --- | --- | --- |
| 0–3 | <code>employee_id</code> | <code>78 56 34 12</code> | Little-endian tái tạo <code>0x12345678</code> |
| 4 | <code>status</code> | <code>01</code> | Trạng thái số 1 |
| 5–6 | <code>name_length</code> | <code>02 00</code> | Độ dài 2 byte |
| 7–8 | <code>name</code> | <code>41 6E</code> | UTF-8/ASCII cho “An” |

Reader đọc bốn byte ở offset 0–3 để lấy ID, một byte cho trạng thái, rồi hai byte ở offset 5–6 để biết độ dài tên. Vì length bằng 2, tên bắt đầu ở offset 7 và kết thúc trước offset 9. Tổng độ dài là <code>4 + 1 + 2 + 2 = 9</code> byte.

Đây là layout ta chọn để học cách tính offset, không phải format của PostgreSQL, MySQL hay một chuẩn chung. Với schema cố định đã biết, vị trí và kiểu field có thể ngầm định theo thứ tự thay vì ghi tên cột lặp lại trong mọi row; format tự mô tả thì cần tag hoặc metadata tương ứng. Mọi reader và writer phải đồng ý về thứ tự field, độ rộng, byte order và ý nghĩa length. Nếu writer đổi <code>name_length</code> sang big-endian mà reader vẫn hiểu little-endian, bytes <code>02 00</code> thành 512 thay vì 2; reader có thể chạy quá cuối record.

Độ dài chuỗi thường đếm **byte**, không phải ký tự. “An” dài hai byte UTF-8, còn ký tự có dấu hoặc emoji có thể dài nhiều byte. Với nhiều field biến độ dài, ta có thể đặt field cố định trước rồi nối payload theo thứ tự, hoặc lưu cặp <code>(offset, length)</code> cho từng payload để nhảy tới field mà không đọc hết những field trước. Một lựa chọn khác là kết thúc chuỗi bằng sentinel như byte NUL; khi byte đó có thể xuất hiện trong payload, format phải có quy tắc escaping hoặc chọn cách biểu diễn khác.

### Fixed-width và varint

Với fixed-width, <code>uint32</code> luôn chiếm bốn byte. Reader tính được offset trực tiếp, nhưng số nhỏ vẫn dùng đủ bốn byte.

Varint đổi sự dễ định vị lấy khả năng tiết kiệm chỗ: mỗi byte dành 7 bit thấp cho dữ liệu; bit cao nhất báo có byte tiếp theo hay không. Số 300 tách thành <code>44 + 2 × 128</code>. Nhóm đầu 44 là <code>0x2C</code>; do còn nhóm tiếp, bật continuation bit thành <code>0xAC</code>. Nhóm cuối là <code>0x02</code>. Vì vậy hai byte <code>AC 02</code> biểu diễn 300. Số nhỏ như 7 chỉ cần một byte.

Một format có thể đặt tag hoặc mã field trước value để reader biết bytes tiếp theo thuộc trường nào và có kiểu gì. Protocol Buffers dùng varint cho một số kiểu số nguyên, đồng thời dùng varint làm độ dài của trường length-delimited. Đây là ví dụ wire format cụ thể, không có nghĩa mọi database page đều mã hóa như vậy. Số âm cũng không mặc nhiên dùng chung quy tắc: Protobuf có kiểu <code>intN</code> và <code>sintN</code> với cách mã hóa âm khác nhau.

Varint tiết kiệm cho số nhỏ nhưng khiến offset phía sau phụ thuộc số byte đã đọc. Parser phải từ chối varint bị cắt giữa chừng, vượt độ rộng cho phép, tràn kiểu số hoặc tiếp tục quá số byte tối đa. Với length prefix, phải kiểm tra length không vượt số byte còn lại và giới hạn ứng dụng **trước khi cấp phát bộ nhớ**. Prefix xác định ranh giới; nó không tự làm input an toàn.

### Từ field đến file

Một file có nhiều record còn cần cách tìm chúng: header cố định, page kích thước cố định, bảng offset hoặc index riêng. Header có thể chứa magic bytes, version và metadata giải mã. Magic number giúp nhận ra có thể đang đọc nhầm loại file; nó không chứng minh bytes phía sau hợp lệ.

Integer thường dùng độ rộng cố định; float thường theo IEEE 754 nên có thể chỉ xấp xỉ số thập phân như 0.1. Nếu cần lưu tiền, dùng decimal chính xác hoặc integer theo đơn vị nhỏ nhất với quy tắc làm tròn đã chọn, thay vì mặc định float biểu diễn chính xác. Boolean có thể chiếm một byte hoặc ghép nhiều giá trị vào bit; enum biểu diễn một lựa chọn trong tập, còn flags ghép các thuộc tính độc lập. Ví dụ bit <code>0000_0100</code> có thể chỉ “cell có overflow”: OR để bật, AND để kiểm tra và AND với mask đảo để tắt. Format cần quy định thứ tự bit dự phòng và cách xử lý enum lạ.

Không nên ghi trực tiếp layout struct của compiler rồi giả định compiler khác chèn padding giống nhau. File cần quy tắc byte tường minh để còn đọc được qua các lần chạy, lần build và kiến trúc máy khác nhau.

## Từ cell đến page

Cell B-tree ở internal node có thể chứa separator key và page ID của child; cell ở leaf có thể chứa key cùng row/value hoặc con trỏ đến record. Một cell minh họa có thể là <code>[key_length][child_page_id][key_bytes]</code>; cell leaf có thể là <code>[key_length][value_length][key_bytes][record_bytes]</code>. Nếu độ rộng phần đầu đã biết, reader tính vị trí key/value bằng cách cộng các độ dài đã đọc. Nếu các cell trên cùng page đồng dạng, page header có thể ghi loại cell một lần thay vì lặp ở từng cell.

Cần phân biệt **page ID** với **cell offset**. Page ID xác định page trong file hoặc qua bảng ánh xạ; cell offset là vị trí tương đối bên trong page. Offset không phải pointer RAM và không nhất thiết còn đúng sau khi page được sắp xếp lại.

Database thường chia file thành page cố định để page ID cùng kích thước page xác định vùng cần đọc. Nếu file có header dài <code>H</code>, page size <code>P</code>, page ID <code>i</code> có thể ứng với byte offset <code>H + i × P</code>; cách ánh xạ thật còn tùy format và bảng tra cứu. *Database Internals* ghi nhận page thường có kích thước 4–16 KiB; đây là khoảng thường gặp, không phải luật của mọi engine. File có thể có header hoặc trailer riêng; mỗi page lại có header, slot, cell và đôi khi vùng dành riêng cho index.

Row và index có thể nằm trong cùng cấu trúc vật lý, hoặc index leaf giữ locator trỏ tới row ở nơi khác. Khi leaf không chứa row, truy vấn phải đi thêm một bước qua locator; cách tổ chức kiểu clustered hay secondary index tùy engine. Tách file/index có thể giúp quản lý riêng nhưng tạo thêm quan hệ vòng đời và yêu cầu định vị. Khi copy hay phục hồi file thô, phải giữ metadata và các file tương ứng cùng một trạng thái nhất quán, theo đúng format/version của engine.

## Slot giúp cell di chuyển mà không mất địa chỉ logic

Record biến độ dài nối sát nhau để lại lỗ khi xóa. Record mới dài hơn có thể không vừa lỗ; record ngắn hơn tạo phần dư. Chia page thành ô cố định cũng lãng phí phần cuối ô. Slotted page thêm một lớp gián tiếp để xử lý cả hai vấn đề.

Một layout slotted phổ biến đặt header và slot directory một phía, cell ở phía đối diện; vùng trống tăng trưởng ở giữa:

~~~text
đầu page                                                        cuối page
┌─────────┬───────────────┬────────────────────┬─────────────────────┐
│ header  │ slot directory│      free space    │ cells / payload     │
└─────────┴───────────────┴────────────────────┴─────────────────────┘
             slot 0 ───────────────────────────────► cell A
             slot 1 ─────────────────────► cell B
~~~

Slot lưu offset và thường cả length hoặc trạng thái của cell. Payload không cần nằm theo thứ tự khóa. Nếu page cần binary search, directory sắp **slot** theo key; cell vẫn có thể nằm theo thứ tự được ghi. Xóa cell có thể đánh dấu slot đã chết, rồi theo dõi vùng trống để tái sử dụng.

Ta ghi <code>Tom</code>, <code>Leslie</code>, rồi <code>Ron</code>. Payload có thể theo đúng thứ tự ghi, trong khi slot trỏ theo thứ tự khóa <code>Leslie</code>, <code>Ron</code>, <code>Tom</code>. Khi thêm <code>Ron</code>, engine ghi cell mới và chèn slot; nó không cần dời mọi byte của <code>Tom</code> để giữ thứ tự tìm kiếm.

Giả sử page còn tổng cộng 200 byte nhưng chia thành các lỗ 60, 80, 60 byte. Cell 100 byte chưa vừa lỗ nào. First-fit lấy lỗ đầu đủ lớn và có thể để lại mảnh nhỏ; best-fit chọn lỗ vừa nhất nhưng phải tìm kiếm. Page có thể compact bằng cách chép cell còn sống lại gần nhau rồi cập nhật slot. Nếu sau compact vẫn thiếu chỗ, engine có thể split page, từ chối ghi hoặc lưu giá trị lớn riêng; tùy cấu trúc.

PostgreSQL 14 là ví dụ cụ thể: page thường 8 KiB, header 24 byte, mỗi <code>ItemIdData</code> chiếm 4 byte; item identifier mọc từ đầu còn items mọc từ cuối. CTID kết hợp page number với chỉ số item identifier. Item có thể di chuyển trong page khi compact trong khi slot giữ nguyên chỉ số; khi slot được giải phóng, nó có thể được tái dùng. Nếu một hệ thống muốn giữ reference slot vượt quá vòng đời page, nó cần cách phát hiện reference cũ, chẳng hạn generation/version hoặc kiểm tra hợp lệ. CTID vì thế là vị trí vật lý, không phải khóa nghiệp vụ tồn tại mãi.

## Hàng lớn và overflow

Giả sử page 8 KiB cần chứa một giá trị nhị phân không nén được dài 9 KiB. Payload đã lớn hơn page, chưa kể header, slot và các field còn lại. Overflow là tên cho một nhóm cách giải quyết, không phải một layout thống nhất.

Một engine có thể chia payload sang các overflow page rồi để cell chính giữ pointer; khi đọc, engine lần theo pointer để ghép các phần. Cách đó cần thêm I/O và quản lý vòng đời các page được tham chiếu. Engine khác có thể nén value, lưu ngoài hàng trong cấu trúc riêng hoặc giới hạn dung lượng lưu trực tiếp. Pointer chỉ nên được công bố khi dữ liệu đích đã được ghi theo cách recovery có thể xử lý.

PostgreSQL 14 không cho một tuple trải qua nhiều page. Với kiểu độ dài biến đổi hỗ trợ TOAST, PostgreSQL có thể nén value và/hoặc tách nó thành nhiều row vật lý trong TOAST table gắn với bảng chính. Tuple ban đầu giữ biểu diễn hoặc pointer phù hợp. Vì vậy không nên hình dung tất cả database dùng chuỗi overflow page nối tiếp; TOAST là cơ chế riêng của PostgreSQL.

~~~text
tuple ở page chính ──pointer──► các chunk ngoài hàng
        │                              ├── chunk 0
        │                              ├── chunk 1
        └── row metadata               └── chunk cuối
~~~

Khi update hoặc xóa value lớn, pointer và các chunk phải nhất quán qua transaction, crash và thu hồi bộ nhớ. Chunk đã ghi nhưng chưa được pointer hợp lệ tham chiếu có thể thành dữ liệu mồ côi để dọn sau. Pointer tới chunk ghi dở có thể làm hỏng lần đọc. WAL, copy-on-write hoặc giao thức khác phải bảo vệ ranh giới này.

## Version cho biết cách đọc; checksum chỉ giúp phát hiện

File format thay đổi theo thời gian. Version có thể nằm trong prefix tên file, file riêng như <code>PG_VERSION</code>, hoặc header của file/index. Nếu version nằm trong file, header phải ổn định đủ để reader chọn quy tắc giải mã. Không phải format nào cũng có magic number hay version ở cùng một vị trí.

**Format version** trả lời “bytes được mã hóa theo quy tắc nào?”; **schema version** nói cấu trúc dữ liệu logic đang dùng; **MVCC row version** phân biệt phiên bản bản ghi mà transaction nhìn thấy. Chúng có thể phối hợp nhưng không thay thế nhau. Khi gặp format không hỗ trợ, reader nên báo lỗi có kiểm soát thay vì đoán layout. Nâng cấp có thể cần đọc nhiều format, rewrite file, rollback plan và quy tắc cho lúc chỉ một phần dữ liệu đã đổi.

Checksum lưu một giá trị tóm tắt bên cạnh bytes. Khi đọc page, engine tính lại và so sánh. Mismatch là lý do để coi page đáng ngờ và chuyển sang chính sách recovery; checksum không chứa đủ dữ liệu để dựng lại bytes đúng. CRC phát hiện được một số lớp lỗi ngẫu nhiên, gồm nhiều dạng burst error; XOR hay checksum cộng đơn giản có thể bỏ sót nhiều kiểu thay đổi. Không có kiểm tra ngắn nào bảo đảm tìm được mọi kiểu corruption.

CRC và hash không mật mã không chống được người chủ động sửa dữ liệu. Hash mật mã đơn lẻ cũng không chứng minh tính xác thực nếu kẻ sửa đổi có thể thay cả data lẫn hash; cần bảo vệ digest hoặc dùng MAC/chữ ký/mã hóa có xác thực phù hợp threat model. Một số tầng lưu trữ có ECC để sửa một số lỗi thiết bị, nhưng giới hạn của nó phụ thuộc phần cứng; không nên nhầm với checksum database tự sửa page. Checksum từng page giúp khoanh vùng nhỏ hơn checksum toàn file nhưng không sửa page và không xác nhận mọi quan hệ logic giữa các page.

PostgreSQL 18 có thể lưu checksum cho data page nếu bật; tài liệu ghi checksum được kiểm tra khi page được đọc và không bao phủ mọi loại file/cấu trúc nội bộ. Page checksum hợp lệ vẫn có thể sai logic: chẳng hạn row chính trỏ tới giá trị TOAST không có row tương ứng. <code>amcheck</code> kiểm tra một số invariant về cấu trúc và quan hệ index/table. Nó có thể tìm lỗi checksum không thấy, nhưng không chứng minh toàn database không có lỗi và không có cách sửa chung cho mọi corruption.

## Page bị ghi dở và đường phục hồi

Page được sửa trong buffer pool rồi ghi xuống storage. Nếu mất điện hoặc tiến trình dừng giữa chừng, page trên đĩa có thể trộn bytes cũ với bytes mới. Đây là **torn write**. Page database có thể lớn hơn đơn vị ghi nguyên tử của storage, nên không thể mặc định một lần ghi page luôn nguyên vẹn.

Checksum có thể phát hiện page không còn khớp giá trị đã lưu, nhưng “bytes không khớp” không cho biết nội dung đúng cần khôi phục. Recovery cần một nguồn dữ liệu tốt: log có thể phát lại, ảnh page đầy đủ, bản page trước đó trong doublewrite area, replica hoặc backup.

Ở PostgreSQL 18, khi <code>full_page_writes</code> bật, WAL ghi toàn bộ page ở lần sửa đầu tiên sau mỗi checkpoint. Ảnh này hỗ trợ phục hồi nếu ghi page bị torn; WAL phải còn tồn tại và recovery phải đọc được. MySQL 8.4 InnoDB có doublewrite buffer theo cấu hình: ghi page vào vùng này trước vị trí cuối trong data file, rồi crash recovery có thể tìm bản tốt để phục hồi lần ghi dở. Đây là hai cơ chế cụ thể với điều kiện và chi phí riêng.

| Cơ chế | Nó giúp trả lời câu hỏi nào? | Tự khôi phục bytes đúng không? |
| --- | --- | --- |
| Checksum | Page đang đọc có khác với checksum đã lưu không? | Không |
| Kiểm tra cấu trúc như <code>amcheck</code> | Một số quan hệ/invariant logic có sai không? | Không |
| WAL full-page image hoặc doublewrite copy | Có nguồn page để khôi phục sau torn write không? | Có thể, nếu nguồn còn dùng được và lỗi nằm trong phạm vi bảo vệ |
| Backup/replica | Có bản khác để so sánh hoặc phục hồi không? | Có thể, tùy độ mới và tính toàn vẹn của bản |

## Công bố page mới an toàn

Với copy-on-write, engine không sửa ngay page cũ mà reader đang dùng. Nó dựng page mới cùng các page cha cần thiết ở vị trí khác, ghi và làm chúng bền vững, rồi mới đổi root/pointer để công bố phiên bản mới. Page cũ chỉ được thu hồi khi không còn reader hoặc recovery nào cần nó.

~~~text
1. page cũ được công bố ──► reader thấy phiên bản cũ
2. ghi page mới ở vị trí riêng
3. đảm bảo page mới bền vững
4. công bố root/pointer mới bằng thao tác nguyên tử hoặc có log bảo vệ
5. về sau mới thu hồi page cũ
~~~

| Crash sau bước | Trạng thái cần giữ an toàn |
| --- | --- |
| Ghi page mới nhưng chưa bền vững | Pointer cũ vẫn là phiên bản được công bố |
| Page mới bền vững nhưng pointer chưa đổi | Dữ liệu cũ còn hợp lệ; page mới chưa được tham chiếu có thể thành orphan |
| Đang đổi root/pointer | Thao tác công bố phải nguyên tử hoặc phục hồi được bằng log/metadata dự phòng |
| Pointer mới đã bền vững | Page mới được công bố; giữ page cũ tới khi reader/recovery không còn cần |

Không phải engine nào cũng dùng shadow paging. Với ghi tại chỗ, WAL có thể bảo vệ page bằng nguyên tắc write-ahead: log liên quan phải bền vững trước khi page đã sửa được phép ghi xuống. Recovery phải giữ đủ log để dựng lại trạng thái; checkpoint và xóa log cần phối hợp với lúc page đã an toàn. Bài [WAL và phục hồi sau crash](/vi/notes/database/write-ahead-logging-and-recovery/) đi sâu vào LSN, checkpoint, undo và redo.

Cả hai cách đều dựa vào giả định: metadata công bố phiên bản đọc lại được; storage và hệ điều hành tuân thủ các yêu cầu flush/order mà engine dựa vào; checksum, log hoặc bản copy dùng để recovery còn nguyên. Gọi <code>fsync</code> hay ghi hai bản không loại bỏ mọi lỗi firmware, phần cứng hoặc lỗi giao thức. Thiết kế cần nói rõ bảo vệ trước lỗi nào và dữ liệu nào được xem là nguồn khôi phục đáng tin.

## Tự kiểm tra

Record ở đầu bài dùng little-endian với <code>employee_id:uint32</code>, <code>status:uint8</code>, <code>name_length:uint16</code>, sau đó là tên dài 2 byte. Tên bắt đầu ở offset nào và record dài bao nhiêu?

**Lời giải:** ID chiếm offset 0–3, status ở offset 4, length ở offset 5–6. Tên bắt đầu tại offset 7 và kết thúc tại offset 8; toàn record dài 9 byte.

Nếu reader báo checksum mismatch, ta đã biết bytes đúng cần khôi phục chưa?

**Lời giải:** Chưa. Ta chỉ biết page không khớp checksum đã lưu. Cần nguồn khác như WAL image, doublewrite copy, replica hoặc backup. Checksum không tính ngược ra dữ liệu đúng.

### Nguồn đọc

- *Database Internals*, chương 3, PDF pp. 86–110: binary encoding, file/page, cell, slotted page, versioning, checksum; chương 5, PDF pp. 157–164: WAL, shadow paging và giả định recovery.
- [Protocol Buffers: Encoding](https://protobuf.dev/programming-guides/encoding/): ví dụ varint và length-delimited wire type.
- [PostgreSQL 14: Database Page Layout](https://www.postgresql.org/docs/14/storage-page-layout.html) và [TOAST](https://www.postgresql.org/docs/14/storage-toast.html): layout page/tuple và cách lưu value lớn trong PostgreSQL 14.
- [PostgreSQL 18: Data Checksums](https://www.postgresql.org/docs/18/checksums.html), [WAL Configuration](https://www.postgresql.org/docs/18/wal-configuration.html) và [amcheck](https://www.postgresql.org/docs/18/amcheck.html): checksum, full-page writes và giới hạn kiểm tra logic.
- [MySQL 8.4: InnoDB Doublewrite Buffer](https://dev.mysql.com/doc/refman/8.4/en/innodb-doublewrite-buffer.html): ví dụ phục hồi page ghi dở trong InnoDB.

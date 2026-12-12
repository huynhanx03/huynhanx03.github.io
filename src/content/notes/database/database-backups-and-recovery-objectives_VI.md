---
title: "Backup phải bảo vệ trước những loại mất dữ liệu nào?"
category: "Database"
tags: ["database", "backup", "recovery", "rpo", "rto"]
description: "Phân biệt backup với replica và crash recovery; chọn loại bản sao, retention và log theo mục tiêu mất dữ liệu cùng thời gian phục hồi."
updated: 2026-11-05
translationKey: "database/database-backups-and-recovery-objectives"
---

Một người vận hành chạy nhầm lệnh xóa bảng đơn hàng. Lệnh đã commit, ứng dụng ghi thêm dữ liệu mới, và replica cũng nhận thay đổi ấy. Server vẫn chạy. Replica vẫn đồng bộ. Cả hai cùng không còn bảng đơn hàng.

Lúc này câu hỏi không phải “database có bản sao không?” mà là: **bản sao nào còn giữ trạng thái trước khi xóa, và mất bao lâu để đưa trạng thái đó trở lại dùng được?** Ta cần hiểu mình đang bảo vệ trước loại sự cố nào, rồi mới chọn backup và lịch giữ dữ liệu.

## Không phải mọi lớp bảo vệ đều cứu được cùng một sự cố

Crash recovery, replica, RAID và backup có thể cùng xuất hiện trong một hệ thống, nhưng chúng xử lý các failure domain khác nhau.

| Cơ chế | Giúp khi | Không tự cứu khi |
| --- | --- | --- |
| Crash recovery bằng WAL hoặc redo log | Process hoặc máy dừng giữa lúc ghi; database cần đưa file dữ liệu về trạng thái nhất quán | Người dùng xóa nhầm dữ liệu đã commit, ổ đĩa hoặc toàn bộ site bị mất |
| Replica | Node chính hỏng và cần chuyển sang một node khác; mức mất dữ liệu tùy cách sao chép đồng bộ hay bất đồng bộ | Lệnh xóa hợp lệ, lỗi ứng dụng hoặc dữ liệu hỏng được sao chép sang replica |
| RAID hoặc mirror | Một ổ đĩa hỏng trong cấu hình được bảo vệ | Mất cả máy, lỗi logic, lệnh xóa, hỏng dữ liệu được ghi xuống mọi ổ, hoặc bị chiếm quyền xóa |
| Backup được giữ độc lập | Cần dựng lại dữ liệu từ một thời điểm cũ sau lỗi logic, mất máy hoặc mất site | Dữ liệu mới hơn mốc backup nếu không có log để phát lại; thời gian gián đoạn trong lúc restore |

WAL trong bài [ghi log và phục hồi sau crash](/vi/notes/database/write-ahead-logging-and-recovery/) giúp database khôi phục một trạng thái nhất quán sau crash. Nó không tự lưu vô hạn mọi phiên bản để ta chọn một thời điểm lịch sử. Replica thường sao chép các thay đổi mới; điều đó giúp đổi node nhanh, nhưng cũng mang thao tác xóa hợp lệ đi theo. RAID giữ bản sao ở tầng thiết bị, chứ không phải một lịch sử database có thể quay lui.

Vì thế backup cần nằm ngoài failure domain mà nó được thiết kế để chống lại. Nếu tài khoản quản trị của database có thể xóa cả backup, hoặc mọi bản backup nằm trên cùng ổ đĩa của database, thì một số sự cố có thể xóa cả hai.

### Replica giữ trạng thái hiện tại, backup giữ đường quay lui

Replica và backup có thể dùng chung một phần hạ tầng: database có thể lưu các replication log ở nơi khác, kết hợp chúng với snapshot định kỳ, rồi dùng chuỗi đó để dựng lại một node. Nhưng mục tiêu của hai cơ chế khác nhau. Replica cố theo kịp trạng thái đang hoạt động; vì vậy một lệnh xóa hợp lệ cũng được truyền sang bản sao. Backup giữ những mốc cũ để ta chọn trạng thái trước sự cố. Cả hai bổ trợ cho nhau, không thay thế nhau.

Một số engine giữ snapshot bất biến ngay trong storage của database để phục vụ nội bộ. Nếu snapshot đó nằm trên cùng thiết bị hoặc cùng failure domain với dữ liệu chính, nó không phải bản backup độc lập trước khi storage ấy mất. Với lịch sử dài, có thể lưu snapshot cũ và log đã archive trên object storage thường rẻ hơn, trong khi tầng chính giữ trạng thái hiện tại. Khi phục hồi, vẫn phải xác minh snapshot và log tạo thành một chuỗi nhất quán, rồi thử khôi phục bằng đúng công cụ của engine.

## Hãy bắt đầu từ sự cố, không bắt đầu từ tên công cụ

Trước khi chọn cách backup, hãy viết ra những gì có thể xảy ra. Một kế hoạch cho ổ đĩa hỏng chưa chắc xử lý được lệnh xóa nhầm; kế hoạch khôi phục sau lỗi phần mềm chưa chắc xử lý được việc mất quyền truy cập tài khoản lưu backup.

| Sự cố giả định | Cần bảo vệ điều gì? | Câu hỏi cho kế hoạch |
| --- | --- | --- |
| Process hoặc máy tắt đột ngột | Commit đã được xác nhận và tính nhất quán của file | Engine có thể replay log đến đâu? Cam kết ghi bền có dựa vào storage đáng tin cậy không? |
| Một ổ đĩa hỏng | Khả năng tiếp tục chạy hoặc khôi phục nhanh | RAID/replica có giảm gián đoạn không? Có bản backup độc lập nếu hỏng vượt phạm vi đó không? |
| Người dùng xóa bảng hoặc ghi nhầm dữ liệu | Một trạng thái trước thao tác sai | Có base backup và đủ log để dừng trước lệnh xóa không? |
| Mất máy hoặc cả site | Bản dữ liệu ở failure domain khác | Bản ở xa có đủ mới, có thể truy cập và có quy trình đưa dịch vụ trở lại không? |
| Ransomware hoặc tài khoản bị chiếm | Một bản sạch mà kẻ tấn công không thể xóa cùng dữ liệu chính | Backup có tách tài khoản, quyền ghi, mạng và thời gian lưu không? |
| Hỏng dữ liệu âm thầm | Một mốc sạch từ trước khi phát hiện | Có giữ bản cũ đủ lâu để phát hiện sự cố và có thể kiểm tra tính đúng của dữ liệu không? |

Đây không phải danh sách mọi thảm họa. Nó giúp làm rõ một nguyên tắc: mỗi mục tiêu phục hồi phải gắn với một kịch bản cụ thể. “Có replica” trả lời câu hỏi đổi node có nhanh không; nó chưa trả lời “khôi phục trước lệnh xóa hôm qua bằng cách nào?”.

## RPO và RTO diễn tả hai giới hạn khác nhau

**RPO (Recovery Point Objective)** là mốc dữ liệu mà hệ thống cần có thể phục hồi tới sau một sự cố. Nói đơn giản: tổ chức chấp nhận mất tối đa bao nhiêu dữ liệu gần nhất? **RTO (Recovery Time Objective)** là giới hạn thời gian hệ thống có thể ở trong quá trình phục hồi trước khi ảnh hưởng đến hoạt động. Hai giá trị này là mục tiêu theo tình huống, không phải tên một loại backup. [NIST định nghĩa RPO](https://csrc.nist.gov/glossary/term/RPO) là mốc thời gian cần khôi phục dữ liệu tới; [định nghĩa RTO](https://csrc.nist.gov/glossary/term/rto) gắn thời gian phục hồi với mức ảnh hưởng đến hoạt động.

Giả sử cửa hàng chấp nhận mất tối đa 5 phút đơn hàng đã xác nhận khi mất cả site. Đó là mục tiêu RPO 5 phút cho kịch bản này. Nếu một lần restore đầy đủ cần tối đa 45 phút để khách có thể đặt hàng lại, đó là RTO 45 phút. Những con số này phải được xác nhận theo nhu cầu thật; chúng không suy ra chỉ từ việc đặt lịch backup mỗi 5 phút hay từ tốc độ copy file.

RTO bao gồm nhiều bước: phát hiện sự cố, lấy được credential và khóa mã hóa, dựng host, phục hồi base backup, phát lại log, kiểm tra dữ liệu và mở lại lưu lượng. Đo mỗi thời gian copy backup sẽ bỏ sót phần lớn công việc. Bài kế tiếp sẽ đi sâu cách phục hồi; ở đây ta dùng hai mục tiêu để chọn và đánh giá kế hoạch.

| Sự cố | Mục tiêu có thể đặt | Cơ chế cần kiểm tra |
| --- | --- | --- |
| Một process crash, ổ đĩa còn tốt | RPO thấp cho commit đã xác nhận; thời gian phục hồi ngắn | Crash recovery của engine và độ tin cậy của flush xuống storage |
| Ổ đĩa hoặc node chính hỏng | RTO thấp để dịch vụ chạy lại | RAID hoặc replica có thể giúp tính sẵn sàng; backup vẫn cần cho mất dữ liệu lớn hơn |
| Xóa nhầm lúc 10:00 | Có thể phục hồi tới 09:59:59 mà không mất dữ liệu trước đó | Base backup trước 10:00, log liên tục và điểm dừng chính xác |
| Mất cả site | RPO theo độ trễ bản ngoài site, RTO theo thời gian lấy và phục hồi nó | Bản backup/log ở failure domain khác, credential và khóa cũng dùng được từ nơi khôi phục |

RPO không nhất thiết giống nhau cho mọi bảng hay mọi tình huống. Một cửa hàng có thể chấp nhận mất một phút dữ liệu giỏ hàng nhưng không chấp nhận mất lịch sử thanh toán đã xác nhận. Tách các mục tiêu như vậy giúp thiết kế có chủ đích; nếu chỉ ghi một con số “RPO của database”, nhóm vận hành dễ bỏ qua kịch bản khó nhất.

## Chọn backup trên nhiều trục độc lập

Tên gọi “backup vật lý” không nói backup là full hay incremental. “Hot backup” cũng không nói dữ liệu có thể phục hồi tới phút nào. Hãy xem các thuộc tính này như các trục riêng:

| Trục | Lựa chọn | Ý nghĩa và đánh đổi |
| --- | --- | --- |
| Biểu diễn dữ liệu | Logical hoặc physical | Logical ghi đối tượng và dữ liệu theo cấu trúc database; thường dễ chọn bảng/schema và di chuyển giữa kiến trúc hơn. Physical chép file/database layout; thường phục hồi nhanh hơn và gọn hơn nhưng gắn chặt với định dạng, engine và phiên bản tương thích. |
| Phạm vi thời gian | Full hoặc incremental | Full tạo một mốc đầy đủ cho phạm vi đã chọn. Incremental ghi phần thay đổi kể từ một mốc trước; tiết kiệm lưu trữ và thời gian backup nhưng cần giữ đúng các thành phần phụ thuộc để khôi phục. |
| Tác động khi tạo | Hot/online hoặc cold/offline | Online giảm thời gian database phải ngừng phục vụ nhưng phải tạo một trạng thái nhất quán trong khi ghi vẫn diễn ra. Offline đơn giản hơn về phối hợp nhưng cần chấp nhận downtime. |
| Cách lấy ảnh | Database-aware backup hoặc filesystem snapshot | Snapshot có thể tạo ảnh filesystem tại một thời điểm với copy-on-write, nhưng tự nó không chứng minh nhiều file database tạo thành một trạng thái hợp lệ. |

Một logical dump giống như mô tả cách tạo lại schema và dữ liệu bằng thao tác ở cấp database. Nó có thể thuận tiện để di chuyển hoặc chỉ khôi phục một phần, nhưng cần nạp và diễn giải dữ liệu nên có thể lâu hơn. MySQL 8.4 mô tả logical backup là portable hơn, thường chậm và lớn hơn physical backup; physical backup thường nhanh, gọn hơn nhưng phụ thuộc layout máy/engine. Đây là đặc tính chung của các phương pháp trong tài liệu MySQL, không phải bảo đảm cho mọi công cụ hay workload.

PostgreSQL 18 nêu ba cách chính: SQL dump, backup mức filesystem và continuous archiving. SQL dump tái tạo database từ các lệnh SQL; file-level copy đơn giản không thành backup dùng được nếu server vẫn đang chạy tùy tiện. Công cụ pg_basebackup tạo base backup từ cluster đang chạy theo giao thức hỗ trợ của PostgreSQL. Bởi vậy, đừng dùng lệnh copy thư mục data đang hoạt động như thể nó tương đương với công cụ backup nhận biết database. [PostgreSQL 18: Backup and Restore](https://www.postgresql.org/docs/18/backup.html), [SQL Dump](https://www.postgresql.org/docs/18/backup-dump.html), [File System Level Backup](https://www.postgresql.org/docs/18/backup-file.html), [pg_basebackup](https://www.postgresql.org/docs/18/app-pgbasebackup.html).

Một chi tiết về phạm vi rất dễ bị bỏ sót: pg_dump chỉ xuất **một database**. Nếu cần xuất cả cluster và các object dùng chung như role hay tablespace, PostgreSQL hướng dẫn dùng pg_dumpall. Vì vậy, khi nói “đã backup database”, cần nói rõ là một database, cả cluster hay chỉ một nhóm bảng; nếu thiếu role hoặc tablespace thì dữ liệu bảng vẫn có thể còn nhưng môi trường không được dựng lại đầy đủ như trước. [pg_dump](https://www.postgresql.org/docs/18/app-pgdump.html), [pg_dumpall](https://www.postgresql.org/docs/18/app-pg-dumpall.html).

“Full” và “incremental” chỉ mô tả quan hệ giữa các mốc dữ liệu. Một chuỗi incremental có thể phụ thuộc vào full backup và các backup trước nó. Differential, trong một số sản phẩm, là thay đổi kể từ full gần nhất; tên và cách ghép phụ thuộc công cụ, nên hãy đọc quy tắc của chính công cụ đó. Với PostgreSQL 18, incremental pg_basebackup không dùng trực tiếp được: phải kết hợp nó với các backup trước bằng pg_combinebackup. MySQL 8.4 mô tả binary log là nguồn ghi thay đổi sau full backup để thực hiện incremental hoặc point-in-time recovery. Không nên giả định một file có tên “incremental” ở hai sản phẩm là cùng định dạng hay cùng quy tắc phục hồi.

## Một backup đang chạy vẫn phải đại diện cho trạng thái nhất quán

Nếu backup đọc một bảng lúc 10:00 rồi bảng khác lúc 10:07 trong khi ghi vẫn tiếp tục, kết quả có thể không tương ứng với một trạng thái database nào cả. Database-aware backup thường dùng snapshot, khóa hoặc protocol log để các phần được ghép thành trạng thái hợp lệ. “Online” mô tả hệ thống còn chạy; nó không đồng nghĩa mọi cách copy file khi đang chạy đều nhất quán.

MySQL 8.4 mysqldump với tùy chọn --single-transaction dùng consistent read cho InnoDB: dump nhìn thấy một snapshot transaction nhất quán trong khi các ghi InnoDB khác tiếp tục. Nhưng điều kiện ấy không áp dụng như phép màu cho mọi storage engine. Nếu dump gồm bảng nontransactional, chúng không được thay đổi trong lúc dump mới giữ được consistency. DDL đồng thời như xóa hoặc đổi cấu trúc bảng cũng cần tránh theo giới hạn của công cụ. [MySQL 8.4: mysqldump và --single-transaction](https://dev.mysql.com/doc/refman/8.4/en/mysqldump.html), [Establishing a Backup Policy](https://dev.mysql.com/doc/refman/8.4/en/backup-policy.html).

Tương tự, filesystem snapshot chỉ chụp trạng thái khối dữ liệu tại một thời điểm theo khả năng của storage. Nếu database đang cập nhật nhiều file liên quan, snapshot không được phối hợp có thể giống như rút nguồn điện rồi chép ổ đĩa. Một số engine có thể dùng log để phục hồi trạng thái crash-consistent; điều đó vẫn khác với application-consistent backup ở một điểm giao dịch đã được chốt. MySQL ghi rõ khả năng snapshot do filesystem hoặc bên thứ ba cung cấp, không phải MySQL tự tạo; PostgreSQL cũng quy định điều kiện chặt cho file-level backup. Dùng đúng công cụ hoặc quy trình mà database hỗ trợ.

## Log biến một base backup cũ thành một điểm khôi phục mới hơn

Một full backup tối Chủ nhật cho ta ảnh database ở tối Chủ nhật. Nếu chỉ có ảnh đó, các đơn hàng thứ Hai và thứ Ba không nằm trong bản phục hồi. Để tiến đến gần thời điểm sự cố hơn, database có thể ghi và lưu trữ log thay đổi từ sau base backup.

~~~mermaid
timeline
    title Base backup, log liên tục và lệnh xóa nhầm
    Chủ nhật 01:00 : Backup nền hoàn tất
    Thứ hai : WAL hoặc binary log được lưu liên tục
    Thứ ba 09:59 : Điểm an toàn cuối trước sự cố
    Thứ ba 10:00 : Lệnh xóa bảng commit và lan sang replica
    Thứ ba 10:05 : Phát hiện sự cố
~~~

Với PostgreSQL PITR, cần base backup cùng các WAL segment cần thiết trong và sau backup; phục hồi sẽ phát lại WAL đến mốc được chọn. Nếu thiếu một đoạn log bắt buộc, chuỗi phục hồi bị đứt. PostgreSQL còn cảnh báo phải giữ những base backup cũ mà incremental backup mới phụ thuộc vào, và tự theo dõi quan hệ giữa chúng. Backup theo chu kỳ thường xuyên hơn có thể giảm lượng WAL phải phát lại, nhưng làm tăng chi phí tạo và lưu base backup. [PostgreSQL 18: Continuous Archiving and PITR](https://www.postgresql.org/docs/18/continuous-archiving.html).

Với MySQL 8.4, một full backup kết hợp binary log đã lưu cho phép khôi phục dữ liệu đến một thời điểm hoặc vị trí trước sự cố. Cần biết log bắt đầu từ đâu so với full backup và phải giữ liên tục các file sau mốc ấy. Xóa log chỉ để lấy lại dung lượng có thể xóa luôn phần duy nhất giúp phục hồi các thay đổi mới hơn; nếu server còn replica, purge log còn phải tính tới việc replica đã đọc tới đâu. [MySQL 8.4: Backup Policy](https://dev.mysql.com/doc/refman/8.4/en/backup-policy.html), [Point-in-Time Recovery](https://dev.mysql.com/doc/refman/8.4/en/point-in-time-recovery.html).

Đây là lý do lịch retention phải giữ **cả chuỗi cần thiết**, không chỉ giữ một file backup gần nhất. Để phục hồi tới 09:59 thứ Ba, cần một base backup phù hợp và mọi WAL/binlog phụ thuộc từ mốc của base backup đến ngay trước lệnh xóa. Chi tiết chọn target và thực thi restore thuộc bài kế tiếp; ở đây chỉ cần nhận ra một log bị thiếu là có thể làm mốc mới nhất trở nên vô dụng.

## Retention, mã hóa và ranh giới truy cập

Giữ bản backup đủ lâu để sự cố được phát hiện trước khi mọi bản sạch bị ghi đè. Nếu lỗi âm thầm xảy ra thứ Hai nhưng đến thứ Sáu mới được phát hiện, bản full gần nhất có thể đã chứa dữ liệu hỏng. Giữ nhiều thế hệ giúp quay lại trước thời điểm hỏng, nhưng mỗi thế hệ cần thêm storage, và các incremental có thể còn phụ thuộc vào bản cũ hơn.

Backup chứa dữ liệu nhạy cảm giống database chính. Hãy mã hóa khi truyền và khi lưu, giới hạn ai được đọc/ghi/xóa, và bảo vệ khóa mã hóa riêng khỏi bản backup. Có thể dùng tài khoản hoặc storage khác, bản chỉ đọc/immutable, hay bản offline để một sự cố ở production không tự xóa sạch lịch sử. Nhưng cách ly quá mức cũng có thể làm người được quyền phục hồi không lấy được khóa đúng lúc. Quy trình bảo vệ phải tính cả hai phía: kẻ tấn công không dễ sửa/xóa, còn người vận hành hợp lệ vẫn khôi phục được.

Log cũng cần được bảo vệ. WAL và binary log có thể chứa thông tin cho toàn bộ thay đổi database; chúng vừa là vật liệu phục hồi vừa là dữ liệu nhạy cảm. Không nên coi log là tệp phụ có thể đặt công khai hơn bản backup.

## Tệp backup tồn tại chưa chứng minh database khôi phục được

Một job xanh có thể mới chỉ nói rằng công cụ đã tạo file. Nó chưa chứng minh file đọc được, log nối đúng, khóa còn dùng được, phiên bản tương thích, hoặc dữ liệu sau restore đúng với ứng dụng.

Kiểm tra từng lớp khác nhau:

- **Tính toàn vẹn của tệp:** checksum hoặc manifest giúp phát hiện một số lỗi truyền và lưu trữ. PostgreSQL pg_verifybackup đối chiếu base backup với manifest, nhưng tài liệu nói rõ công cụ không thể thay mọi kiểm tra khi server thật sự dùng backup.
- **Tính liên tục của chuỗi:** xác nhận backup hoàn tất, log cần thiết đã được archive và không có khoảng trống; theo dõi tuổi của base backup cùng độ trễ archive.
- **Khả năng restore:** phục hồi thử vào môi trường tách biệt, rồi đo toàn bộ thời gian từ lúc bắt đầu quy trình tới khi database sẵn sàng.
- **Tính đúng của dữ liệu:** kiểm tra schema, số liệu quan trọng, ràng buộc và truy vấn mà ứng dụng cần. Một database khởi động được chưa chắc có đúng dữ liệu ở đúng mốc.
- **Khả năng vận hành:** xác minh credential, quyền truy cập storage, khóa giải mã, cấu hình engine và người chịu trách nhiệm vẫn tồn tại.

PostgreSQL khuyến nghị test restore ngay cả khi pg_verifybackup thành công, rồi xác minh database hoạt động và chứa dữ liệu đúng. Đó là cách biến RTO thành một con số đã đo thay vì một ước lượng dựa trên kích thước file. [PostgreSQL 18: pg_verifybackup](https://www.postgresql.org/docs/18/app-pgverifybackup.html).

## Tự kiểm tra

Có một full backup hoàn tất Chủ nhật lúc 01:00. Mọi WAL hoặc binary log từ sau backup được lưu liên tục tới thứ Ba 10:05. Lúc 10:00 thứ Ba, lệnh xóa bảng bị commit; lúc 10:05 nhóm vận hành phát hiện ra. Cửa hàng muốn giữ lại đơn hàng trước lệnh xóa và chấp nhận mất các thay đổi sau 09:59:59. Có replica đọc đủ mọi thay đổi mới nhất.

Nên chọn replica hay backup? Cần những thành phần nào để dựng trạng thái trước thao tác xóa? Và điều gì còn phải được thử trước khi tuyên bố đã đạt RTO?

**Lời giải:** replica mới nhất cũng đã nhận lệnh xóa nên không cung cấp trạng thái cũ. Dùng full backup Chủ nhật làm base, ghép toàn bộ log cần thiết rồi dừng ngay trước lệnh xóa lúc 10:00. Trước khi khẳng định phục hồi thành công, phải xác minh chuỗi log liên tục, khóa và credential khả dụng, database sau restore có dữ liệu đúng, và thời gian thực tế gồm cả kiểm tra lẫn đưa dịch vụ trở lại vẫn nằm trong RTO. Bản backup có tồn tại nhưng thiếu log hoặc chưa từng restore thử thì chưa chứng minh đạt yêu cầu.

## Nguồn đọc

- Martin Kleppmann và Chris Riccomini, *Designing Data-Intensive Applications*, ấn bản 2, Chương 6, PDF p.222, callout “Backups and Replication”: replication log có thể được archive và dùng với snapshot; replication lan truyền thao tác xóa, còn backup giữ trạng thái lịch sử; snapshot nội bộ có thể dùng chung storage với database.
- *Database Internals*, chương 1 PDF pp.32–35: recovery manager, tính volatile của RAM và lý do in-memory store cần backup trên đĩa; log cùng backup tạo snapshot; checkpoint giúp giảm lượng log phải replay. Crash recovery chi tiết được liên kết với bài [WAL và phục hồi sau crash](/vi/notes/database/write-ahead-logging-and-recovery/).
- [PostgreSQL 18: Backup and Restore](https://www.postgresql.org/docs/18/backup.html), [SQL Dump](https://www.postgresql.org/docs/18/backup-dump.html), [File System Level Backup](https://www.postgresql.org/docs/18/backup-file.html), [Continuous Archiving and PITR](https://www.postgresql.org/docs/18/continuous-archiving.html), [pg_basebackup](https://www.postgresql.org/docs/18/app-pgbasebackup.html), [pg_verifybackup](https://www.postgresql.org/docs/18/app-pgverifybackup.html).
- [MySQL 8.4: Backup and Recovery Types](https://dev.mysql.com/doc/refman/8.4/en/backup-types.html), [Establishing a Backup Policy](https://dev.mysql.com/doc/refman/8.4/en/backup-policy.html), [InnoDB Backup](https://dev.mysql.com/doc/refman/8.4/en/innodb-backup.html), [Point-in-Time Recovery](https://dev.mysql.com/doc/refman/8.4/en/point-in-time-recovery.html).
- [NIST: RPO](https://csrc.nist.gov/glossary/term/RPO), [NIST: RTO](https://csrc.nist.gov/glossary/term/rto).

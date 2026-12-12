---
title: "Từ bản backup đến database hoạt động trở lại"
category: "Database"
description: "Theo dõi cách khôi phục từ bản nền và log, chọn đúng điểm dừng, kiểm tra trạng thái rồi mới đưa database trở lại phục vụ."
updated: 2026-10-27
translationKey: "database/database-restore-and-point-in-time-recovery"
---

Một lệnh DELETE nhầm đã commit lúc 14:05. Nếu ta có bản backup lúc 09:00 và log đầy đủ sau đó, có thể dựng database gần tới 14:05 mà vẫn giữ các giao dịch hợp lệ trước lệnh xóa. Nhưng “có backup” chưa đủ: phải biết bản đó dừng ở trạng thái nào, log bắt đầu từ đâu, cách chọn điểm dừng của engine và cách chứng minh bản phục hồi dùng được.

Bài trước giúp chọn loại backup và mục tiêu RPO/RTO. Ở đây ta đi theo toàn bộ đường phục hồi: dựng bản nền, phát lại thay đổi, dừng trước giao dịch gây lỗi, xác minh rồi mới cho ứng dụng kết nối.

## Một bản nền và phần lịch sử nối tiếp nhau

Bản backup nền (base backup) là điểm xuất phát, không nhất thiết là ảnh chụp đã chứa mọi thứ database cần để mở ngay. Backup vật lý có thể cần engine recovery hoặc log phát sinh trong lúc backup. Các log tiếp theo đưa trạng thái từ điểm đó tới những thời điểm muộn hơn.

Hãy hình dung cửa hàng có bản nền nhất quán lúc 09:00. Từ đó tới 14:05, database ghi nhận giao dịch nhập hàng, đổi địa chỉ, nhận thanh toán, rồi lệnh DELETE nhầm. Muốn giữ thay đổi đúng và bỏ lệnh xóa, ta dựng base backup, phát lại lịch sử theo thứ tự rồi dừng ngay trước event xóa.

~~~mermaid
timeline
    title Khôi phục tới ngay trước giao dịch phá hoại
    09:00 : Bản nền nhất quán
    09:00–14:04 : Phát lại log liên tục
    13:58 : Giao dịch hợp lệ gần nhất
    14:05 : DELETE nhầm — không phát lại
    14:12 : Xác minh bản phục hồi rồi mới cutover
~~~

Log phải nối đúng từ coordinate mà bản backup ghi lại, liên tục tới target và thuộc đúng cluster/lịch sử server. Log bị mất, hỏng, sai phiên bản hoặc lấy từ nhánh lịch sử khác có thể khiến quá trình dừng hoặc tạo ra trạng thái không mong muốn.

Trước khi restore, lấy manifest và metadata của chính backup: phiên bản engine, kích thước/checksum, điểm nhất quán, bản full và incremental phụ thuộc, tablespace hoặc file ngoài datadir, encryption key, extension/plugin cần thiết. Đừng đoán coordinate từ thời gian tạo file hoặc từ trạng thái server sau khi restore.

## Consistency là điểm mà log có thể tiếp tục an toàn

Một base nhất quán đại diện cho trạng thái database có thể phục hồi. Với PostgreSQL physical backup, file được chụp khi server chạy không cần giống bản copy lạnh hoàn hảo: WAL có thông tin để đưa bộ file về trạng thái nhất quán khi replay. Nhưng WAL bắt buộc cho giai đoạn backup và phần cần tiến lên sau đó phải còn đọc được. SQL dump là backup logic khác; nó không thể làm base cho WAL replay.

Với MySQL, cần biết tool tạo loại backup nào và ghi coordinate binlog/GTID ra sao. Logical dump có consistency point và physical backup đã prepare không phải cùng một bộ file. Chép vài raw file vào datadir không thay protocol của InnoDB hoặc backup tool.

Ghi ba mốc riêng trong manifest:

1. **Điểm nhất quán của base:** thời điểm/coordinate mà backup đại diện sau khi dựng và prepare đúng cách.
2. **Điểm bắt đầu của log:** vị trí đầu tiên cần replay để không mất giao dịch sau base và không áp lặp thay đổi đã nằm trong base.
3. **Recovery target:** thời điểm, transaction boundary, LSN, GTID hoặc event position mong muốn.

Điểm bắt đầu sai có thể làm thiếu một transaction hoặc chạy lại transaction đã có trong base. Nếu target nằm trước khi base hoàn tất, base đó không thể tạo ra trạng thái yêu cầu; cần chọn base cũ hơn.

## Kiểm tra chuỗi log trước khi replay

PostgreSQL cần WAL sequence từ mốc bắt buộc của base backup tới target và có thể cần timeline history files. MySQL cần binary log bắt đầu từ coordinate trong backup và liên tục tới target. Tên segment, byte position và ý nghĩa “mốc tiếp theo” khác nhau giữa hai hệ.

Một lỗ hổng nghĩa là ta không biết hết thay đổi trong đoạn đó. Database có thể phục hồi tới một trạng thái nhất quán sớm hơn, nhưng không thể khẳng định đã tới target. Đừng âm thầm bỏ qua segment bị thiếu rồi gọi kết quả là thành công. Nếu log còn dùng được tới mốc sớm hơn, chọn target sớm hơn; nếu không, tìm base khác hoặc báo rõ lượng dữ liệu có thể mất.

Sau archive recovery, PostgreSQL tạo timeline mới khi tiếp tục ghi. Timeline là một nhánh lịch sử; từ điểm rẽ, WAL có thể khác nhánh gốc. History file mô tả các nhánh nối nhau. Nếu thử nhiều target, giữ archive cũ và ghi timeline đã chọn; timeline mới nhất theo mặc định không nhất thiết là lịch sử cần phục hồi.

## Chọn điểm dừng theo quy tắc của engine

“Lúc 14:04” có thể chưa đủ chính xác: transaction có thể nằm sát nhau, timezone khác nhau hoặc timestamp không đủ phân giải. Khi có thể, tìm event lỗi trong log và chọn transaction boundary/coordinate ngay trước nó. Một named restore point hoặc mốc ghi sẵn trong runbook dễ nhận diện hơn nếu đã lên kế hoạch.

Phân biệt lúc câu lệnh bắt đầu, lúc transaction commit và vị trí event trong log. Giao dịch xóa có thể bắt đầu lúc 14:05 nhưng commit sau đó. “Ngay trước giao dịch phá hoại” thường nghĩa là giữ mọi transaction đã commit trước nó và không bao gồm transaction đó.

### PostgreSQL 18: base backup, WAL và recovery target

Archive recovery dùng một physical base backup cùng WAL. Trên bản đã restore, <code>restore_command</code> lấy segment từ archive; file <code>recovery.signal</code> yêu cầu server chạy targeted recovery. Có thể đặt một target theo time, named restore point, transaction ID hoặc LSN; chỉ chọn một loại. Tên cấu hình dưới đây được đối chiếu với tài liệu PostgreSQL 18.

~~~ini
restore_command = 'cp /archive/%f %p'
recovery_target_time = '2026-10-27 14:04:59+07'
recovery_target_inclusive = off
recovery_target_action = 'pause'
~~~

<code>recovery_target_inclusive = off</code> yêu cầu dừng ngay trước target áp dụng cho time, LSN hoặc transaction ID. Vẫn phải chọn đúng ranh giới thực tế; timestamp gần đúng không tự nhận diện câu lệnh nghiệp vụ bị lỗi. Ghi offset/timezone tường minh để tránh diễn giải giờ local khác nhau.

Mặc định PostgreSQL replay WAL tới cuối lịch sử sẵn có. Với target đã cấu hình, <code>recovery_target_action = 'pause'</code> có thể giữ server tại đó để người vận hành kiểm tra dữ liệu trước khi kết thúc recovery. <code>promote</code> kết thúc recovery và cho phép nhận kết nối; đừng promote chỉ vì server đã khởi động. Nếu archive hết trước khi target được tìm thấy, recovery chưa đạt target. Hãy tìm nguyên nhân thiếu segment, sai target hoặc sai timeline trong log trước khi đổi cấu hình.

Sau khi kiểm tra, hoàn tất recovery theo quy trình đã chọn. PostgreSQL tạo timeline mới cho các ghi tiếp theo; giữ archive/history files của nhánh cũ nếu có thể cần quay lại. Không chạy đồng thời bản phục hồi và primary cũ như hai nguồn ghi độc lập.

### MySQL 8.4: restore full backup rồi phát lại binary log

MySQL PITR thường restore full backup rồi dùng <code>mysqlbinlog</code> đọc và phát lại binary log tới target. Dùng đúng coordinate backup ghi lại và bảo đảm log liên tục từ đó. Replay log là thực thi lại thay đổi đã ghi, nên log có thể chứa DDL và transaction hợp lệ khác mà ta muốn giữ.

Dùng timestamp để tìm vùng nghi vấn, không dùng làm ranh giới replay cuối cùng. MySQL 8.4 diễn giải tùy chọn thời gian theo timezone local của máy chạy <code>mysqlbinlog</code>. Tài liệu khuyến nghị xem khoảng ngắn quanh sự cố để tìm file, event và position, sau đó dùng position để replay. Stop position là byte offset. Event bắt đầu tại hoặc sau vị trí này bị loại; event đã bắt đầu trước nhưng kết thúc ở/sau vị trí vẫn là event cuối được xử lý. Muốn bỏ event xấu, đặt vị trí dừng đúng tại vị trí bắt đầu của nó; đừng dừng giữa event.

~~~sh
mysqlbinlog --start-datetime="2026-10-27 14:03:00" \
  --stop-datetime="2026-10-27 14:07:00" --verbose binlog.000417

mysqlbinlog --start-position=START_POSITION_FROM_BACKUP \
  --stop-position=POSITION_OF_BAD_EVENT binlog.000417 \
  | mysql --host=recovery-db.example
~~~

Thay START_POSITION_FROM_BACKUP và POSITION_OF_BAD_EVENT bằng coordinate thật từ manifest/binlog; không chạy nguyên ví dụ. Nếu replay qua nhiều file, liệt kê theo thứ tự và đặt stop position trên file cuối theo quy tắc <code>mysqlbinlog</code>. Phát chuỗi log qua một connection. Không replay trên primary đang phục vụ: chọn sai điểm dừng có thể thực thi lại chính thao tác phá hoại.

Timestamp giúp tìm event; nó không thay binlog coordinate. Với row-based logging, event có thể hiện thành dữ liệu hàng thay vì câu SQL. Khi chưa xác định chắc transaction lỗi, restore sang instance riêng, cách ly rồi so sánh trạng thái an toàn hơn thử điểm dừng trực tiếp trên production.

## Kiểm tra tính toàn vẹn và trạng thái ứng dụng

“Server start xong” chỉ chứng minh một phần. Kiểm tra kết quả theo lớp:

- **Artifact:** đủ file, checksum/manifest hợp lệ, log liên tục, key giải mã dùng được và tool đúng phiên bản.
- **Engine:** server kết thúc recovery ở target dự định; log không báo thiếu WAL/binlog, lỗi page, tablespace hoặc index.
- **Database:** schema, bảng, index, constraint, extension và số liệu trọng yếu còn đủ. Chạy kiểm tra phù hợp engine; ví dụ <code>pg_verifybackup</code> kiểm tra backup theo manifest nhưng không thay việc mở server từ backup.
- **Nghiệp vụ:** kiểm tra invariant quan trọng như tổng ledger khớp, mỗi payment có order hợp lệ, hoặc không có bản ghi sau mốc đã chọn.
- **Ứng dụng:** chạy query/health check; xác nhận credential, quyền, timezone, DNS, connection pool và độ trễ khi cache còn lạnh.

Số dòng là một dấu hiệu, không phải bằng chứng hoàn chỉnh. Bảng có thể giữ nguyên số dòng nhưng chứa giá trị sai hoặc mất quan hệ với bảng khác. Nếu chỉ cứu một bảng, hãy dựng candidate riêng rồi lập kế hoạch merge: transaction sau mốc phục hồi có thể đã cập nhật nhiều bảng cùng nhau.

## Cutover thay đổi cả dữ liệu lẫn traffic

Sau khi candidate vượt qua kiểm tra, đưa hệ thống về một nguồn ghi duy nhất. Nếu primary cũ vẫn nhận ghi sau target, thay đổi đó không tự có trên candidate. Chuyển luồng ghi cũ sang read-only hoặc fence node, quyết định cách đối soát transaction phát sinh sau target, rồi mới đổi endpoint. Fencing node cũ giúp tránh hai máy cùng được xem là primary.

Cutover còn gồm credential/secret, DNS hoặc proxy, connection pool, background jobs, replicas, monitoring và backup policy cho lịch sử mới. Sau khi recovery được promote, timeline/GTID history có thể rẽ nhánh; đừng nối lại bản cũ như chưa có gì xảy ra. Ghi backup nguồn, target, coordinate cuối, kết quả validation, người duyệt cutover và transaction cần đối soát.

Đo RTO từ lúc incident bắt đầu tới khi chức năng nghiệp vụ dùng được, không chỉ tới lúc tiến trình database mở port. Ghi riêng thời gian tải, prepare, replay, validation, cache warmup và cutover. RPO thực tế là khoảng dữ liệu từ sự cố tới điểm cuối đã phục hồi, không nhất thiết bằng retention trong policy.

## Restore drill tìm ra bước chưa được kiểm chứng

Một restore drill tốt bắt đầu như thể máy nguồn đã mất: lấy artifact và key từ kho backup, dựng môi trường cô lập, theo runbook, tìm target, kiểm tra và diễn tập cutover. Ghi thời gian từng bước, dung lượng, lỗi quyền/version, log thiếu và câu hỏi runbook chưa trả lời. Tạo backup mà chưa đọc và mở lại nó chưa chứng minh đường recovery hoạt động.

Diễn tập nhiều sự cố: mất volume, hỏng máy, xóa nhầm, backup mới nhất hỏng, thiếu log, mất credential hoặc chọn nhầm timeline. Có thể thử nhiều target, nhưng mỗi lần cần candidate mới hoặc khởi động lại từ base sạch; replay làm thay đổi trạng thái candidate.

## Tự kiểm tra

**Base lúc 09:00, lệnh xóa nhầm commit lúc 14:05, log chỉ còn tới 13:20. Có phục hồi tới 14:04 được không?**

Không. Chỉ phục hồi tới điểm muộn nhất mà base và log còn hỗ trợ, nếu chuỗi liên tục và hợp lệ tới đó. Thay đổi sau 13:20 chưa được chứng minh có thể replay. Cần tìm log thiếu hoặc base khác; nếu không, báo rõ dữ liệu có thể mất.

**MySQL có <code>--stop-datetime</code>; sao vẫn tìm position?**

Thời gian hữu ích để khoanh vùng, nhưng dùng timezone local của máy chạy utility và có thể có nhiều event gần nhau. MySQL khuyến nghị dùng time range để tìm position, rồi dùng <code>--start-position</code>/<code>--stop-position</code> cho vùng replay chính xác.

**Candidate đã tới target và mọi bảng đều mở được. Đã cutover chưa?**

Chưa. Còn phải xác minh invariant nghiệp vụ, hành vi ứng dụng, nguồn ghi cũ, transaction sau target và cách đưa traffic về một primary duy nhất. Khôi phục trạng thái database và khôi phục dịch vụ sản phẩm liên quan nhưng không đồng nhất.

Tài liệu áp dụng: [PostgreSQL 18: continuous archiving and PITR](https://www.postgresql.org/docs/18/continuous-archiving.html), [WAL recovery configuration and targets](https://www.postgresql.org/docs/18/runtime-config-wal.html), [pg_verifybackup](https://www.postgresql.org/docs/18/app-pgverifybackup.html), [MySQL 8.4: PITR with binary logs](https://dev.mysql.com/doc/refman/8.4/en/point-in-time-recovery-binlog.html), [PITR using event positions](https://dev.mysql.com/doc/refman/8.4/en/point-in-time-recovery-positions.html), và [mysqlbinlog](https://dev.mysql.com/doc/refman/8.4/en/mysqlbinlog.html).

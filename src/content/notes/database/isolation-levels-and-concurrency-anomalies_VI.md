---
title: "Hai transaction cùng chạy có thể làm sai dữ liệu ra sao?"
category: "Database"
tags: ["database", "transaction", "isolation", "concurrency", "mvcc"]
description: "Theo dấu những lịch đọc/ghi xen kẽ để hiểu dirty read, read skew, lost update, phantom và write skew; rồi so sánh isolation level theo hành vi thật của PostgreSQL và MySQL."
updated: 2026-11-05
translationKey: "database/isolation-levels-and-concurrency-anomalies"
---

Một transaction có thể gom nhiều thay đổi vào cùng một lần commit. Nhưng nếu hai transaction cùng làm việc, database phải quyết định mỗi bên được nhìn thấy phiên bản nào và khi nào một lần ghi phải chờ. Chỉ cần thứ tự đọc/ghi đổi một chút, hai đoạn code riêng lẻ đều có vẻ hợp lý nhưng kết quả chung lại sai.

Ta sẽ theo một vài lịch chạy cụ thể. Trong các bảng, `T1`, `T2` là hai transaction; `r(x)` nghĩa là đọc `x`, `w(x)` là ghi `x`, còn `commit` là xác nhận kết quả. Ví dụ bắt đầu với `counter = 7`:

| Bước | Transaction 1 | Transaction 2 | Giá trị đã ghi |
| --- | --- | --- | ---: |
| 1 | Đọc `counter = 7` |  | 7 |
| 2 |  | Đọc `counter = 7` | 7 |
| 3 | Tính và ghi `8` |  | 8 |
| 4 | Commit |  | 8 |
| 5 |  | Tính từ bản đã đọc rồi ghi `8` | 8 |
| 6 |  | Commit | **8, dù đã có hai lần tăng** |

Ở một isolation level cho phép lịch đó, mỗi client đều làm đúng phép tính `7 + 1`; lần ghi thứ hai ghi đè kết quả thứ nhất. Đây là **lost update**. Vấn đề không phải hai request chạy song song tự thân; vấn đề là cả hai cùng đọc một trạng thái cũ, tự tính ở ứng dụng, rồi ghi lại như thể không có ai thay đổi dữ liệu.

Figure 8-1 trong *Designing Data-Intensive Applications* minh họa cùng lịch với `counter = 42`: cả hai client đọc 42 rồi cùng ghi 43, nên hai lần tăng chỉ để lại 43 thay vì 44. Bảng trên dùng 7 để theo dấu cơ chế; con số khác nhưng cùng một lỗi đọc-sửa-ghi.

## Isolation quyết định transaction có thể xen vào nhau đến đâu

Nếu hai transaction đọc và ghi những dữ liệu không liên quan, chúng thường có thể chạy đồng thời mà không ảnh hưởng nhau. Xung đột xuất hiện khi một transaction phụ thuộc vào dữ liệu mà transaction khác đang thay đổi: transaction đầu đọc, transaction sau ghi; cả hai cùng ghi; hoặc hai quyết định nghiệp vụ dựa trên cùng một điều kiện.

Isolation là tập quy tắc giới hạn những lịch chạy đó. Ở mức mạnh nhất, **serializable** yêu cầu kết quả của các transaction đã commit tương đương với một thứ tự chạy lần lượt nào đó. Database không nhất thiết thật sự dừng mọi việc để chạy từng transaction một; nó có thể cho chạy đồng thời, phát hiện một lịch không an toàn rồi hủy một transaction.

Nhiều database mặc định dùng mức yếu hơn để giữ throughput và giảm thời gian chờ. Từ *weak* ở đây không có nghĩa dữ liệu tùy tiện sai. Nó có nghĩa một số lịch xen kẽ vẫn được phép; ứng dụng phải biết những lịch đó có phá quy tắc nghiệp vụ của mình không.

## Dirty read và dirty write là hai kiểu đụng độ khác nhau

**Dirty read** xảy ra khi một transaction đọc thay đổi chưa commit của transaction khác. Giả sử `T1` trừ 100 khỏi số dư nhưng sau đó bị hủy. Nếu `T2` đã đọc số dư thấp hơn và gửi cảnh báo hoặc từ chối một giao dịch dựa trên giá trị đó, `T2` đã hành động theo dữ liệu chưa từng trở thành kết quả chính thức.

| Thời điểm | T1 | T2 | Nếu cho phép dirty read |
| --- | --- | --- | --- |
| 1 | Ghi `balance = 400`, chưa commit |  |  |
| 2 |  | Đọc `balance = 400` | Thấy dữ liệu dở dang |
| 3 | Rollback; số dư trở lại `500` |  | Giá trị 400 chưa từng được commit |

Nếu nhiều transaction đọc dữ liệu dở dang đó rồi transaction đầu rollback, database có thể phải hủy dây chuyền các transaction phụ thuộc. Cách đơn giản hơn là chỉ cho transaction khác thấy phiên bản đã commit.

**Dirty write** xảy ra khi `T2` ghi đè giá trị do `T1` ghi nhưng chưa commit. Nếu một đơn hàng cần cập nhật cả người mua trên tin đăng lẫn hóa đơn, hai lần bán đồng thời không được để một transaction thắng ở tin đăng còn transaction kia thắng ở hóa đơn. Các engine thường ngăn dirty write bằng cách giữ write lock trên hàng đang sửa tới khi transaction kết thúc; lần ghi xung đột phải chờ hoặc bị từ chối.

Dirty read hỏi “có đọc được dữ liệu chưa commit không?”. Dirty write hỏi “có ghi đè dữ liệu chưa commit không?”. Ngăn được một loại không có nghĩa tự động ngăn được các anomaly khác.

## Read Committed chặn dữ liệu dở dang, nhưng mỗi câu lệnh có thể thấy thời điểm khác nhau

Ở mức **Read Committed**, một câu `SELECT` chỉ thấy dữ liệu đã commit trước khi câu lệnh bắt đầu; các thay đổi chưa commit không hiện ra. Việc ghi cũng không được ghi đè một write chưa commit của transaction khác. Đây là hai bảo vệ cơ bản: không dirty read và không dirty write.

Tuy nhiên, trong một transaction có thể chạy hai câu `SELECT` ở hai thời điểm khác nhau. Một transaction khác có thể commit ở giữa, khiến lần đọc sau thấy giá trị mới. Đọc cùng một hàng lần nữa mà thấy giá trị đã đổi được gọi là **nonrepeatable read**.

Một dạng dễ gây nhầm hơn là **read skew**: mỗi giá trị được đọc đều đã commit, nhưng chúng đến từ những thời điểm khác nhau nên cả bức tranh không thể cùng đúng tại một thời điểm.

Giả sử tài khoản A và B mỗi tài khoản có 500; một lần chuyển tiền chuyển 100 từ B sang A. Một báo cáo đọc A trước khi chuyển và B sau khi chuyển có thể thấy `(A=500, B=400)`, tổng là 900. Tiền không biến mất trong database; báo cáo ghép một nửa trạng thái trước với một nửa trạng thái sau.

| Thứ tự | Transaction chuyển tiền | Transaction đọc báo cáo |
| --- | --- | --- |
| 1 |  | Đọc A = 500 |
| 2 | Cộng A: 500 → 600 |  |
| 3 | Trừ B: 500 → 400; commit |  |
| 4 |  | Đọc B = 400 |
| Kết quả | Database: (600, 400), tổng 1.000 | Báo cáo: (500, 400), tổng 900 |

Read skew có thể chỉ làm một màn hình tạm thời khó hiểu. Nhưng nếu cùng cách đọc đó tạo backup hoặc kết quả kiểm tra toàn vẹn, ảnh chụp có thể giữ mâu thuẫn lâu dài. Các truy vấn phân tích dài cũng cần một cách nhìn nhất quán nếu muốn tổng hợp dữ liệu có ý nghĩa.

## Snapshot isolation cho một transaction một ảnh chụp ổn định

**Snapshot isolation** cho transaction đọc một ảnh chụp nhất quán tại một mốc thời gian. Trong transaction báo cáo ở trên, cả A lẫn B sẽ cùng được đọc từ trạng thái `(500, 500)` hoặc cùng từ `(400, 600)`, chứ không ghép hai mốc. Với multi-version concurrency control (MVCC), database giữ các phiên bản hàng và chọn phiên bản mà snapshot của transaction được phép thấy.

Đây là lý do một transaction đọc dài có thể đọc trong lúc writer tiếp tục làm việc: reader dùng phiên bản cũ của snapshot, còn writer tạo phiên bản mới. Đổi lại, database phải giữ các phiên bản cũ đủ lâu; những chi tiết như rule visibility, cleanup và tác động của transaction dài thuộc bài [MVCC và lock](/vi/notes/database/concurrency-control-mvcc-and-locks/).

Ảnh chụp ổn định giải quyết “tôi đang đọc một trạng thái nhất quán không?”, nhưng chưa giải quyết mọi xung đột ghi. Hai transaction có thể cùng đọc một ảnh chụp rồi cập nhật hai hàng khác nhau, khiến cả hai cùng commit nhưng phá một invariant chung.

Snapshot còn quan trọng với công việc đọc kéo dài. Một bản backup có thể mất hàng giờ; nếu nó chép từng phần ở những thời điểm khác nhau trong lúc database vẫn nhận ghi, bản sao có thể ghép số dư cũ của tài khoản này với số dư mới của tài khoản kia. Khôi phục bản backup ấy có thể tạo ra một trạng thái chưa từng tồn tại. Truy vấn phân tích hoặc kiểm tra toàn vẹn cũng có thể cho kết quả vô nghĩa nếu các phần dữ liệu được đọc ở những thời điểm khác nhau. Một consistent snapshot cho cả công việc một mốc đọc ổn định trong khi writer tiếp tục hoạt động. (DDIA 2, Ch.8, PDF p.318.)

## Lost update: hai lần sửa cùng một giá trị làm mất một lần

Lost update thường xuất hiện khi ứng dụng tự làm chu trình **đọc → tính → ghi**. Bộ đếm là ví dụ dễ thấy nhất: hai request đều đọc 7, cùng tính 8, rồi lần ghi sau giữ nguyên 8. Tương tự, hai người sửa cả một tài liệu JSON hoặc cùng lưu toàn bộ nội dung một trang wiki có thể làm thay đổi của người kia biến mất.

Nếu phép tính có thể biểu diễn ngay trong một câu lệnh nguyên tử, hãy để database cập nhật giá trị hiện tại thay vì gửi một con số đã tính từ bản đọc cũ:

~~~sql
UPDATE counters
SET value = value + 1
WHERE key = 'page_views';
~~~

Trên một hàng, engine khóa và áp dụng biểu thức cập nhật theo cách tránh hai câu lệnh này cùng ghi `8`; kết quả là 9. Nếu phải đọc dữ liệu để áp dụng luật phức tạp hơn, có thể dùng locking read như `SELECT ... FOR UPDATE`, hoặc conditional write với cột phiên bản và chỉ update nếu phiên bản chưa đổi. Ứng dụng phải kiểm tra câu lệnh có thật sự cập nhật hàng nào không.

Trong MVCC, visibility của một câu `SELECT` không nhất thiết giống cách `UPDATE` hoặc `DELETE` tìm hàng. DDIA lưu ý một số engine cho phép điều kiện `WHERE` của lệnh ghi thấy giá trị mới hơn mà snapshot đọc thường không thấy; nếu không khớp phiên bản mong đợi thì lệnh không tác động hàng nào và ứng dụng cần đọc lại, tính lại. Đừng tự suy rằng mọi conditional write đều kiểm tra trên cùng snapshot; hãy xem semantics của engine. (DDIA 2, Ch.8, PDF p.326.)

Một engine có thể thực hiện atomic operation bằng cách khóa độc quyền đối tượng trong lúc áp dụng phép cập nhật, hoặc đưa các thao tác đó qua một luồng thực thi duy nhất. Cả hai cách đều tuần tự hóa những lần sửa trên đối tượng ấy. ORM có thể vô tình biến một phép cập nhật nguyên tử của database thành chu trình đọc → sửa → ghi ở tầng ứng dụng; hãy kiểm tra SQL thực tế thay vì chỉ nhìn tên method. (DDIA 2, Ch.8, PDF p.324.)

Các cách trên không thay thế nhau trong mọi trường hợp. Atomic update hợp với phép biến đổi đơn giản; lock phù hợp khi cần giữ hàng trong lúc ứng dụng quyết định; version/CAS báo rằng dữ liệu đã đổi để ứng dụng tính lại. Chi tiết engine đặt lock nào, phát hiện lost update ra sao, deadlock xảy ra khi nào sẽ được theo dõi trong bài #23.

Lock và compare-and-set thường giả định mọi request cùng dựa trên một bản dữ liệu hiện hành. Một số kiến trúc replication cho phép ghi vào nhiều replica; khi hai node nhận write cùng lúc, hệ thống cần phát hiện và hợp nhất phiên bản xung đột. Thao tác cộng counter hoặc thêm phần tử vào set dễ hợp nhất hơn vì kết quả không phụ thuộc thứ tự áp dụng; last-write-wins có thể bỏ mất một update. Phần này sẽ được nối tiếp trong bài [các topology replication](/vi/notes/database/replication-topologies-and-log-formats/) và bài sâu về [quorum, version vector và repair](/vi/notes/database/distributed-replication-quorums-and-anti-entropy/).

## Write skew: mỗi transaction sửa đúng hàng của mình nhưng vi phạm luật chung

Một bệnh viện cần ít nhất một bác sĩ trực trong mỗi ca. Aaliyah và Bryce đều đang trực. Cả hai cùng mở transaction, cùng đếm thấy có hai người, rồi mỗi người chỉ tắt lịch trực của chính mình. Họ sửa hai hàng khác nhau, vì vậy không có hai write nào đè lên cùng một hàng. Cả hai transaction có thể commit; kết quả là không còn ai trực.

Cùng dạng lỗi xuất hiện khi hai người chơi di chuyển hai quân cờ khác nhau vào cùng một ô, hoặc hai khoản chi riêng cùng dựa vào số dư ban đầu để tiêu phần tiền cuối. Mỗi transaction có thể sửa một hàng riêng nhưng cùng làm hỏng điều kiện chung. Ngược lại, username trùng có thể được chặn trực tiếp bằng unique constraint; không phải quy tắc đa hàng nào cũng có cách khai báo đơn giản như vậy. (DDIA 2, Ch.8, PDF pp.303–306.)

| Thứ tự | T1 — Aaliyah xin nghỉ | T2 — Bryce xin nghỉ | Người đang trực |
| --- | --- | --- | --- |
| Ban đầu |  |  | Aaliyah, Bryce |
| 1 | Đọc số người trực: 2 |  | Aaliyah, Bryce |
| 2 |  | Đọc số người trực: 2 | Aaliyah, Bryce |
| 3 | Ghi hàng Aaliyah: `on_call = false` |  | Bryce |
| 4 |  | Ghi hàng Bryce: `on_call = false` | Không còn ai |
| 5 | Commit | Commit | **Invariant “ít nhất một người trực” bị phá** |

~~~mermaid
sequenceDiagram
  participant T1 as T1 · Aaliyah
  participant DB as Database snapshot
  participant T2 as T2 · Bryce
  T1->>DB: SELECT count(on_call) → 2
  T2->>DB: SELECT count(on_call) → 2
  T1->>DB: UPDATE Aaliyah = off call
  T2->>DB: UPDATE Bryce = off call
  T1->>DB: COMMIT
  T2->>DB: COMMIT
  Note over DB: Hai hàng khác nhau đã đổi; số bác sĩ trực = 0
~~~

Đây là **write skew**: hai transaction đọc cùng dữ liệu liên quan nhưng ghi các đối tượng khác nhau. Nó khác lost update, nơi hai transaction ghi đè cùng một giá trị. Dưới snapshot isolation, cả hai có thể nhìn thấy cùng điều kiện ban đầu rồi sửa hai hàng riêng, nên engine không thấy xung đột write-write trực tiếp.

**Phantom** là khi cùng một truy vấn điều kiện trả về tập hàng khác nhau ở lần chạy sau: chẳng hạn hai người cùng kiểm tra “không có cuộc họp nào trùng phòng trong khoảng 12–13 giờ” rồi đều thêm một booking trùng giờ. Khi kết quả ban đầu là rỗng, `SELECT ... FOR UPDATE` không có hàng cụ thể để khóa. Database cần khóa cả khoảng/predicate, áp dụng constraint phù hợp, hoặc phát hiện giao dịch không thể tuần tự hóa.

Phantom và write skew có liên quan nhưng không đồng nghĩa. Phantom mô tả tập kết quả của một predicate thay đổi; write skew mô tả invariant bị phá bởi các lần ghi lên đối tượng khác nhau sau khi các transaction cùng đọc một snapshot. Có thể không thấy phantom khi lặp plain `SELECT` dưới snapshot isolation nhưng vẫn có write skew ở một transaction đọc rồi ghi.

Một số cách bảo vệ:

- Dùng `UNIQUE`, foreign key hoặc constraint khác khi luật có thể biểu diễn trực tiếp. Chẳng hạn, username duy nhất nên được bảo vệ bằng unique constraint, không chỉ bằng bước “kiểm tra rồi insert”.
- Tạo một hàng đại diện cho invariant của ca trực/phòng và khóa hàng đó trước khi kiểm tra. Mọi request phải dùng cùng quy tắc khóa. Đây là cách *materialize conflict*: tạo ra một đối tượng cụ thể để hai transaction tranh khóa. Cách này dễ sai nếu một đường ghi quên phối hợp, làm schema gắn với concurrency policy và thường là phương án cuối khi predicate locking hoặc Serializable không dùng được.
- Dùng predicate/range locking khi engine và câu truy vấn hỗ trợ; điều kiện, index và isolation level có thể làm phạm vi lock khác nhau.
- Chọn Serializable nếu database phải bảo vệ invariant tổng quát. Một transaction có thể bị abort; ứng dụng cần chạy lại toàn bộ quyết định trên snapshot mới.

## Tên isolation level chưa đủ để dự đoán hành vi

SQL định nghĩa tối thiểu một số anomaly mỗi level phải ngăn. Nhiều engine có thể bảo vệ mạnh hơn chuẩn, nhưng cùng một tên level giữa hai sản phẩm vẫn chưa hứa hành vi giống hệt. Dirty write thường được ngăn bằng lock và không nằm trong ma trận anomaly chính của SQL như dirty read, nonrepeatable read, phantom và serialization anomaly.

| Isolation level theo SQL | Dirty read | Nonrepeatable read | Phantom read | Serialization anomaly |
| --- | --- | --- | --- | --- |
| Read Uncommitted | Có thể | Có thể | Có thể | Có thể |
| Read Committed | Không | Có thể | Có thể | Có thể |
| Repeatable Read | Không | Không | Có thể theo mức tối thiểu của chuẩn | Có thể |
| Serializable | Không | Không | Không | Không |

**Snapshot isolation không phải tên level trong bảng SQL này.** Đây là mô hình mà nhiều engine triển khai bằng MVCC: một transaction đọc từ snapshot cố định. Nó thường mạnh hơn Repeatable Read tối thiểu của chuẩn đối với read skew và phantom trong truy vấn đọc; nó vẫn có thể cho phép write skew.

Hai ví dụ phổ biến cho thấy vì sao cần xem implementation cụ thể:

| Hành vi | PostgreSQL 18 | MySQL 8.4 với InnoDB |
| --- | --- | --- |
| Read Uncommitted | Được chấp nhận như tên level nhưng hành xử như Read Committed; không đọc dirty data | Cho phép đọc giá trị chưa commit |
| Read Committed | Mỗi statement có snapshot mới; hai lần đọc có thể thấy hai commit khác nhau | Mỗi consistent read có snapshot mới |
| Repeatable Read | Một snapshot cho transaction; ngăn phantom nhưng vẫn có serialization anomaly/write skew | Level mặc định; plain `SELECT` dùng snapshot từ lần consistent read đầu, còn DML và locking reads có quy tắc khóa/current-read riêng |
| Hai transaction cập nhật cùng hàng sau khi cùng đọc bản cũ | Repeatable Read phát hiện hàng đã đổi sau snapshot và hủy một transaction ghi | DDIA 2 ghi nhận InnoDB Repeatable Read không tự phát hiện lost update kiểu này; manual MySQL 8.4 không hứa guarantee ngược lại. Đừng coi giá trị cũ do ứng dụng tính là an toàn |
| Serializable | SSI phát hiện lịch nguy hiểm và có thể hủy transaction để giữ kết quả tương đương thứ tự tuần tự | Tăng khóa đọc khi transaction/autocommit phù hợp; range/gap/next-key locking phụ thuộc loại truy vấn và index |

DDIA cảnh báo không nên suy rằng tên `REPEATABLE READ` có cùng semantics giữa PostgreSQL và InnoDB. PostgreSQL mô tả Repeatable Read như snapshot isolation và ngăn phantom theo cách triển khai của mình. Trong InnoDB, snapshot của plain `SELECT` không có nghĩa mọi `UPDATE`, `DELETE` hay `SELECT ... FOR UPDATE` cũng dùng đúng read view đó; các câu lệnh này phối hợp với lock và phiên bản hiện hành theo rule riêng. DDIA 2 còn ghi nhận InnoDB không tự phát hiện kiểu lost update đang xét, trong khi manual MySQL 8.4 không nêu cơ chế này như một bảo đảm. Sách cũng nêu PostgreSQL Repeatable Read, Oracle Serializable và SQL Server Snapshot Isolation như các ví dụ phát hiện rồi hủy một bên trong lịch lost update này; đó là behavior theo sản phẩm/mức cụ thể, không thể suy ra chỉ từ tên level. Hãy tránh read-calculate-write từ dữ liệu cũ nếu chưa có atomic statement, lock hoặc version check. (DDIA 2, Ch.8, PDF p.325.) Khi invariant quan trọng, đọc tài liệu đúng engine/version và chạy lịch cụ thể thay vì dựa vào tên.

Một mức `READ UNCOMMITTED` cũng không nhất thiết có nghĩa là “bỏ hết mọi bảo vệ”. DDIA mô tả các triển khai vẫn ngăn dirty write nhưng cho phép đọc giá trị chưa commit và trả về giá trị mới nhất mà writer vừa ghi. Cách đó có thể giảm nhu cầu giữ nhiều phiên bản, nhưng reader có thể dùng dữ liệu bị rollback; nó cũng chỉ giảm chứ không loại bỏ khả năng lost update. Đây là một lựa chọn đánh đổi của một số hệ thống, không phải bảo đảm hiệu năng chung cho mọi engine. (DDIA 2, Ch.8, PDF p.317.)

## Chọn bảo vệ theo invariant đang cần giữ

Trước khi chọn một isolation level, viết quy tắc nghiệp vụ thành câu kiểm tra được: “tổng hai tài khoản không đổi”, “số dư không âm”, “ít nhất một bác sĩ trực”, hay “không có hai booking giao nhau”. Sau đó hỏi:

1. Các transaction có thể cùng đọc dữ liệu nào và ghi hàng nào?
2. Nếu dùng Read Committed, mỗi câu `SELECT` có thể nhìn thấy commit khác nhau không?
3. Nếu dùng snapshot, hai transaction có thể cùng quyết định theo một ảnh chụp rồi sửa các hàng khác nhau không?
4. Có constraint hoặc một câu `UPDATE` nguyên tử nào biểu diễn luật không?
5. Nếu chọn lock hoặc Serializable, transaction có thể chờ, deadlock hay bị abort ra sao; ứng dụng chạy lại phạm vi nào?

Không phải mọi query đều cần mức mạnh nhất. Một danh sách sản phẩm có thể chấp nhận đổi giữa hai lần đọc; trừ tiền, giữ chỗ cuối cùng và kiểm tra quota cần quy tắc rõ hơn. Isolation level chỉ là một phần của bảo vệ: transaction đúng vẫn cần constraint, câu SQL đúng và cách xử lý lỗi phù hợp.

## Tự kiểm tra

- `T1` và `T2` cùng đọc `counter = 7`, mỗi bên ghi 8. Anomaly nào xảy ra? Lost update; dùng `UPDATE value = value + 1` để database áp dụng hai lần tăng trên giá trị hiện hành.
- Vì sao một báo cáo có thể thấy số dư tổng 900 khi database luôn giữ tổng 1.000? Read skew: hai hàng được đọc từ hai snapshot khác nhau.
- Hai bác sĩ cùng nghỉ có phải lost update không? Không. Mỗi transaction sửa một hàng khác nhau; đó là write skew vì cả hai cùng quyết định từ điều kiện “có hai người trực”.
- Một query “không có booking nào” trả tập rỗng. Vì sao khóa từng hàng trả về chưa đủ để chống booking trùng? Không có hàng nào để khóa; cần bảo vệ predicate/range, constraint hoặc Serializable.
- PostgreSQL 18 báo `REPEATABLE READ` thì có bảo đảm phantoms không? Có, PostgreSQL ngăn phantom ở level này; nhưng write skew/serialization anomaly vẫn có thể xảy ra.
- Database có thể abort một transaction ở Serializable không? Có. Ứng dụng phải chạy lại toàn bộ transaction bằng dữ liệu mới, không chỉ chạy lại câu lệnh cuối.

---

## Nguồn đọc

- *Designing Data-Intensive Applications*, ấn bản 2, Chương 8, PDF pp.313–331: Weak Isolation Levels; Read Committed; Snapshot Isolation and Repeatable Read; MVCC visibility ở mức khái niệm; lost updates; write skew, phantoms và ranh giới conflict-resolution khi writes đi tới nhiều replica. Summary pp.359–360 nhắc lại ma trận anomaly, trong đó snapshot isolation có thể xử lý lost update khác nhau theo implementation. Đoạn retry trên đầu p.312 thuộc bài riêng về retry/idempotency. Cơ chế triển khai MVCC/lock được đi sâu ở bài kế tiếp.
- [PostgreSQL 18: Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html): anomaly definitions, mức isolation và behavior thực tế của PostgreSQL.
- [MySQL 8.4: InnoDB Transaction Isolation Levels](https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-isolation-levels.html): snapshots, lock behavior và khác biệt Read Committed/Repeatable Read.
- [MySQL 8.4: Consistent Nonlocking Reads](https://dev.mysql.com/doc/refman/8.4/en/innodb-consistent-read.html): snapshot cho consistent reads và sự khác nhau giữa snapshot của `SELECT` với DML.
- [MySQL 8.4: Locking Reads](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html): `FOR UPDATE`/`FOR SHARE`, lock và latest available data.
- [MySQL 8.4: Phantom Rows](https://dev.mysql.com/doc/refman/8.4/en/innodb-next-key-locking.html): predicate/range và next-key lock.

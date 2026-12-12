---
title: "LSM compaction: đổi bytes, retention và backpressure"
category: "Database"
description: "Theo dõi từng key qua compaction, so sánh leveled với size-tiered, đo amplification và hiểu khi compaction debt làm hệ thống chậm lại."
updated: 2026-10-27
translationKey: "database/lsm-compaction-and-amplification"
---

Một LSM tree không ghi đè từng SSTable mỗi khi key đổi. Nó ghi các sorted run mới, giữ chúng cùng những run cũ, rồi định kỳ merge để gộp lịch sử và thu hồi bản không còn cần. Cách này biến nhiều ghi nhỏ thành ghi lớn tuần tự, nhưng công việc chưa biến mất: compaction phải đọc input, ghi output, giữ đủ chỗ trong lúc hai thế hệ file cùng tồn tại, và không được xóa một tombstone khi bên dưới vẫn còn giá trị cũ mà nó phải che.

Bài này tập trung vào phần compaction. Cách tìm key qua memtable, index và Bloom filter đã có trong [LSM lookup và reconciliation](../lsm-lookup-and-reconciliation/); ở đây ta theo file qua một vòng merge và hỏi một câu thực tế: hệ thống đã đọc, ghi và giữ lại bao nhiêu byte để xử lý lượng dữ liệu ứng dụng nào?

## Compaction làm gì với các run đã sắp xếp?

Mỗi input SSTable đã sort theo key. Compaction mở iterator trên các input, lấy record nhỏ nhất tiếp theo từ mỗi iterator, rồi tiến dần qua các run như merge-sort. Khi cùng key xuất hiện nhiều lần, reconciliation chọn version mới nhất theo thứ tự của engine và quyết định liệu tombstone cùng các bản cũ có thể bị bỏ hay chưa. Output cũng được ghi theo thứ tự key, thường chia thành một hoặc nhiều file theo kích thước mục tiêu và key range.

Một run đang được compaction không thể biến mất ngay khi job bắt đầu. Trong lúc output chưa hoàn chỉnh, reader tiếp tục dùng các input file cũ. Khi output đã ghi xong và metadata công bố read view mới, truy vấn mới dùng output thay cho input. Reader đang giữ read view cũ có thể còn cần input; chỉ sau khi không còn reader tham chiếu chúng, engine mới xóa các file đó. Vì output immutable, crash giữa lúc ghi thường có thể bỏ file chưa hoàn chỉnh rồi dựng lại, thay vì coi file dở là một SSTable hợp lệ.

~~~mermaid
flowchart LR
  subgraph before["Read view hiện tại"]
    direction TB
    A["L0 file A · key range a–m"]
    B["L0 file B · key range h–z"]
    C["L1 file C · key range g–n"]
    D["L1 file D · key range q–t"]
    A -. "chồng key range" .- B
  end
  subgraph job["Job compaction"]
    direction TB
    M["Đọc input đã sort<br/>merge + reconcile"]
    O["Ghi output mới<br/>chia theo key range"]
    M --> O
  end
  subgraph after["Read view sau khi công bố"]
    direction TB
    N1["L1 output · range đầu"]
    N2["L1 output · range kế"]
    N3["L1 output · range cuối"]
  end
  A --> M
  B --> M
  C --> M
  D --> M
  O --> N1
  O --> N2
  O --> N3
  before -. "input vẫn phục vụ reader cũ trong khi job chạy" .-> after
~~~

Sơ đồ chỉ minh họa quy tắc overlap, không phải mọi engine đều chọn đúng bốn file hay cùng số file output. Trong leveled compaction, một key range của input phải được đối chiếu với các file đích có range giao nhau. Nếu L0 có file A từ a tới m và file B từ h tới z, khoảng union của chúng phủ a tới z; vì thế job phải tính cả file L1 nào giao với vùng đó, chẳng hạn g tới n và q tới t. Chỉ merge các L0 files mà bỏ qua L1 đang chứa bản cũ có thể khiến kết quả sai hoặc không giải phóng được version đã bị che.

## Leveled và size-tiered: cùng dữ liệu, cách ghi khác

Hai policy phổ biến khác nhau ở cách chọn input, overlap và lượng dữ liệu bị rewrite:

| Policy | Cách tổ chức file | Đọc thường trả giá ở đâu? | Ghi và dung lượng tạm |
| --- | --- | --- | --- |
| Leveled | L0 có thể chồng range; các level sau được chia thành các file theo khoảng key, thường không overlap trong cùng level. Dung lượng mục tiêu tăng dần ở level sâu hơn. | Point lookup thường có ít file ứng viên hơn ở các level không overlap; L0 vẫn có thể cần kiểm tra nhiều file. | Một compaction lấy file nguồn cùng các file đích overlap, nên một key có thể được ghi lại khi đi qua nhiều level. Output cần chỗ tạm trước khi input được xóa. |
| Size-tiered | Gom một nhóm run có kích thước gần nhau rồi merge thành run lớn hơn. File cùng tầng có thể có key ranges overlap. | Key hoặc range query có thể phải xét nhiều file còn chứa version khác nhau. | Dữ liệu thường được merge theo lô lớn hơn và có thể bị rewrite ít lần hơn, nhưng nhiều bản cũ/file cùng tồn tại và đợt compaction cần disk space đáng kể. |

Trong leveled design, memtable flush tạo L0; L0 có thể gồm nhiều file overlap. Khi vượt ngưỡng, engine chọn một số L0 file và các file level kế tiếp có range giao nhau, rồi ghi những output range đã gộp. Những level sâu hơn thường có kích thước tổng mục tiêu tăng theo cấp số nhân. Dữ liệu mới ở level gần đầu, còn bản cũ dần được đẩy sâu hơn. Cách chia theo range giúp loại nhiều file khỏi candidate set của point lookup, đổi lại hot keys có thể bị rewrite qua nhiều level.

Size-tiered nhóm file theo kích thước thay vì buộc mọi output phải nhập ngay vào level có range không overlap. DDIA đưa ví dụ bốn SSTable 256 MB được merge thành một file 898 MB: output nhỏ hơn 1,024 MB vì merge có thể loại record bị ghi đè, tombstone đã đủ điều kiện loại bỏ và dữ liệu hết TTL. Cách merge theo lô lớn có thể giữ write throughput cao, nhưng run lớn hơn khó merge, cần dung lượng tạm và có thể giữ nhiều bản trùng giữa các run.

Không có policy nào “tốt hơn” chỉ vì tên của nó. Leveled thường giảm số file phải đọc và giữ bản dư thấp hơn, nhưng rewrite dữ liệu thường xuyên hơn. Size-tiered thường ghi theo lô lớn và có thể giảm write amplification, nhưng read/space amplification cùng peak disk space có thể tăng. Hybrid, time-window hay policy riêng theo workload chọn điểm khác trên cùng đường đánh đổi.

## Theo một key qua ba run

Giả sử ba run đã sort chứa những version sau. Sequence chỉ để minh họa thứ tự mới/cũ; quy tắc thực tế phụ thuộc timestamp/version model của engine.

| Run | Records liên quan |
| --- | --- |
| L0 mới | key A → v3; key D → tombstone t31 |
| L1 cũ hơn | key A → v2; key B → v1; key D → v1 |
| L2 sâu hơn | key A → v1; key D → v0 |

Nếu job chỉ merge L0 với L1, output giữ A v3, B v1 và tombstone của D. A v2 cùng D v1 đã bị version mới hơn che trong các input này nên có thể bỏ. Nhưng L2 vẫn chứa D v0. Nếu ta bỏ tombstone ngay, một lần lookup sau đó có thể tìm thấy D v0 và làm record “sống lại”. Vì vậy tombstone phải đi tiếp tới nơi engine có thể chứng minh không còn bản cũ nằm ngoài input của job.

Nếu compaction cuối cùng bao phủ mọi run có thể chứa D cũ, không snapshot hoặc read view nào còn cần version bị loại, và không còn yêu cầu đồng bộ tombstone với replica, engine có thể bỏ cả D cũ lẫn tombstone. Đây là điều kiện về phạm vi compaction và visibility, không chỉ là “tombstone đã được đọc một lần”.

### Khi nào version hoặc tombstone được thu hồi?

Tombstone là thông tin cần thiết để phân biệt “key chưa từng tồn tại” với “key đã bị xóa nhưng vẫn có bản cũ ở nơi khác”. Quy tắc an toàn cơ bản là chỉ bỏ nó khi không còn record cũ nào mà một reader có thể nhìn thấy. Trong leveled design, tombstone thường phải đi tới bottommost level hoặc được chứng minh không có lower-level overlap còn giữ bản cũ. Với size-tiered, việc merge file theo kích thước có thể để các run cũ chờ lâu hơn.

Các engine phân tán có thêm điều kiện replica. *Database Internals* nêu Cassandra giữ tombstone tới hết GC grace period để node khác có thời gian nhận xóa; nếu loại bỏ tombstone quá sớm ở một node còn node khác giữ bản cũ, repair sau đó có thể phục hồi giá trị đã xóa. Một storage engine có snapshot/read transaction cũng phải bảo vệ version mà read view còn nhìn thấy. [RocksDB mô tả snapshot](https://github.com/facebook/rocksdb/wiki/Snapshot) bằng sequence number và có thêm ngoại lệ theo transaction mode. Chi tiết thời hạn và thuật toán khác nhau theo engine; không nên bê một mốc thời gian hoặc quy tắc bottommost sang mọi hệ thống.

Size-tiered có một tình huống riêng gọi là table starvation. Sau merge, nhiều dữ liệu có thể biến mất vì tombstone hoặc overwritten versions, khiến output quá nhỏ để góp đủ số file cần compact tầng tiếp theo. Khi đó tầng sâu bị trì hoãn, các tombstone chưa tới nơi có thể chứng minh an toàn, và reader phải xét thêm lịch sử. Engine có thể cần ép compaction ở tầng đó thay vì chờ đủ số input thông thường.

Time-window compaction nhóm file theo thời gian ghi và phù hợp với một số workload time-series có TTL. Nếu toàn bộ file thuộc một cửa sổ thời gian đã hết hạn, engine có thể bỏ file thay vì merge rồi rewrite từng record. Điều này chỉ đúng khi chính sách expiry thực sự áp dụng cho toàn bộ file và không còn snapshot/replica/read view nào cần dữ liệu trong đó. Một file có record sống lâu lẫn record đã hết hạn thì không thể xóa nguyên file chỉ dựa vào một vài record TTL.

## Publication và concurrent compaction

Trong lúc compaction chạy, input phải tiếp tục được đọc như một phần của table view hiện tại. Output chưa hoàn chỉnh chưa được đưa vào view cho query; nếu reader chỉ nhìn output khi nó mới ghi được một phần, reader có thể tưởng một key đã mất. Khi output hoàn tất, engine đổi metadata hoặc read view theo một bước atomic/recoverable: view mới gồm output và các file không bị thay; view cũ gồm input ban đầu.

Reader đã pin view cũ vẫn có thể cần input sau lần đổi view. Vì thế “đã gỡ file khỏi metadata hiện tại” chưa chắc đồng nghĩa “xóa file vật lý ngay được”. Engine đợi reference/snapshot cũ kết thúc rồi mới unlink hoặc tái sử dụng file. Các compaction chạy song song thường phải nhận những input set không giao nhau; nếu hai job cùng tiêu thụ một SSTable, một job có thể công bố output không chứa thay đổi từ job kia hoặc xóa nhầm file còn được view khác dùng.

Flush và compaction cũng không có cùng vai trò với WAL. Khi memtable được switch, memtable mới nhận ghi; memtable cũ vẫn phục vụ read trong khi được flush. Chỉ sau khi SSTable flush hoàn tất và table view thay thế memtable cũ bằng file mới, engine mới được trim WAL segment chứa các write đó. WAL bảo vệ dữ liệu chưa flush; việc compaction tạo một SSTable mới không thay thế điều kiện hoàn tất flush. Xóa WAL trước khi flush bền vững có thể làm mất dữ liệu sau crash.

Việc đổi table view còn phải được phối hợp với job scheduler: không cho cùng input chạy trong hai job, giữ file cũ cho reader đúng thời hạn, và quản lý đủ dung lượng cho cả input lẫn output. Đây là phần concurrency và lifecycle của compaction, không chỉ là merge-sort.

## Compaction debt và backpressure

Mỗi lần ghi mới có thể tạo thêm dữ liệu cần flush hoặc merge. Compaction debt là lượng công việc compaction đang chờ so với lượng engine xử lý được. Có thể hình dung gần đúng bằng:

**debt sau khoảng thời gian = debt trước đó + công việc mới sinh ra − công việc đã hoàn tất**

Đây là cách tư duy về backlog, không phải công thức counter giống nhau trong mọi engine. Nếu writes đến nhanh hơn khả năng flush/compaction trong thời gian dài, pending bytes tăng, L0 có thêm file overlap, point reads phải xét thêm nguồn, và disk space đỉnh tăng vì output mới cùng input cũ cùng tồn tại. Cuối cùng engine có thể stall hoặc throttle writer để tránh hết disk và không cho backlog tăng vô hạn.

Backpressure là phanh bảo vệ hệ thống, không tự cho biết nguyên nhân gốc. Nếu disk bandwidth đã bão hòa, thêm compaction thread có thể làm foreground query cạnh tranh nặng hơn mà không tăng throughput tổng. Nếu CPU decode/compress bão hòa, thêm worker I/O chưa chắc giúp. Nếu một số range hoặc job bị đói, thứ tự ưu tiên scheduler có thể quan trọng hơn số worker. Hãy kiểm tra bottleneck trước khi tăng concurrency.

Theo dõi xu hướng thay vì một snapshot: pending compaction bytes, số L0 files/overlap, tốc độ sinh và xóa file, write stalls, dung lượng đỉnh, disk read/write throughput, CPU compaction, tuổi tombstone, và p95/p99 latency. Nếu backlog tăng liên tục qua các cửa sổ đại diện cho workload bình thường, capacity compaction đang thấp hơn công việc phát sinh hoặc có job bị trì hoãn.

## Đo amplification bằng cùng một đơn vị

“Amplification” chỉ có nghĩa khi ghi rõ tử số, mẫu số và tầng đo:

| Metric | Một cách định nghĩa thực dụng | Câu hỏi nó trả lời |
| --- | --- | --- |
| Write amplification | Bytes storage đã ghi / bytes logical mà ứng dụng yêu cầu ghi. Ghi rõ có tính WAL, flush, compaction hay đo thêm NAND write của thiết bị. | Mỗi byte ứng dụng tạo bao nhiêu byte ghi ở tầng đang quan sát? |
| Read amplification | Bytes đọc từ tầng đang đo / bytes logical trả về; nếu dùng số I/O hoặc số SSTable thì ghi riêng metric đó. | Để trả kết quả, reader phải dò bao nhiêu dữ liệu ngoài phần cần trả? |
| Space amplification | Bytes vật lý đang chiếm / bytes dữ liệu live theo định nghĩa của ứng dụng. | Bản cũ, tombstone và output tạm chiếm thêm bao nhiêu chỗ? |

Ví dụ trong một cửa sổ đo, ứng dụng yêu cầu ghi 8 MiB logical. Theo accounting đã chọn, storage ghi 8 MiB WAL, 8 MiB SSTable từ flush và 20 MiB output compaction, tổng 36 MiB host writes. Write amplification trong phạm vi đo này là **36 / 8 = 4.5x**. Nếu bộ đếm thiết bị còn tính việc SSD chuyển trang NAND khi garbage collection, NAND write amplification có thể cao hơn host write amplification. Nếu metric loại WAL khỏi tử số, hãy nói rõ; hai số dùng ranh giới khác nhau không thể so trực tiếp.

Giả sử cùng cửa sổ, một truy vấn trả 4 KiB nhưng phải đọc hai block 16 KiB từ hai SSTable khác nhau: read amplification theo byte là 32/4 = 8x, dù Bloom filter và index có thể tránh nhiều file khác. Lượt đọc index/filter cũng có chi phí; benchmark nên báo cả byte lẫn số I/O và độ trễ thay vì chỉ đếm file.

Space amplification cần nhìn cả steady state lẫn peak. Nếu input files chiếm 10 GiB và output mới cần thêm 8 GiB trước lúc publication, job có thể cần khoảng 18 GiB cộng với memtable, WAL, manifest và headroom khác trong lúc chạy. Sau khi view mới được publish và reader cũ nhả input, dung lượng có thể giảm. Đo dung lượng ngay sau khi compaction xong sẽ bỏ sót chính phần đỉnh có thể làm disk đầy giữa job.

Các metric này phụ thuộc key/value size, tỷ lệ update so với insert, số version trùng, tombstone/TTL, level policy, compression, cache, snapshot retention và phần cứng. Write amplification có thể đo bằng bytes hoặc số I/O; hãy chọn một cách nhất quán và không trộn host writes với NAND writes.

## So B-tree với LSM mà không biến thành khẩu hiệu

B-tree thường tìm một page rồi ghi lại page khi update; nếu nhiều lần cập nhật dồn vào cùng page, buffering/cache và WAL ảnh hưởng writeback. LSM ghi WAL, flush dữ liệu đã sort và rewrite records qua compaction. Đó là hai nguồn write amplification khác nhau: page writeback ở B-tree và merge các file ở LSM. DBI cũng nhấn mạnh rằng câu trả lời thay đổi theo kích thước key/value, số lần overwrite, update locality, page size, cache, compression và thiết bị.

DDIA đưa ra quy tắc gần đúng: LSM thường phù hợp workload write-heavy, B-tree thường có read latency dễ dự đoán hơn, nhưng workload cụ thể có thể đảo thứ tự. B-tree range query đi qua cây/leaf pages; LSM range query phải merge nhiều run. Ngược lại, LSM có thể ghi sequential và dùng Bloom filter để giảm point-read; SSD hiện đại làm khác biệt random/sequential nhỏ hơn HDD nhưng không xóa chi phí page program, block erase và device garbage collection.

RUM — Read, Update, Memory — là một mô hình hỏi cấu trúc đã giảm read hoặc update cost bằng lượng memory/write work nào. Nó hữu ích để đặt trade-off lên bàn, nhưng không bao phủ latency, access pattern, độ phức tạp implementation, maintenance, hardware, replication hay consistency. Dùng RUM như bản đồ đầu tiên, rồi đo các metric thực của hệ thống.

## Một số compaction ngoài SSTable LSM

Compaction trong Bitcask đọc tuần tự log files, giữ record sống và cập nhật keydir tới vị trí mới. WiscKey giữ key trong LSM nhưng value ở value log; khi di chuyển value, nó phải cập nhật pointer và garbage-collect value log. Database, filesystem và SSD FTL cũng có thể ghi/di chuyển dữ liệu ở các tầng khác nhau, khiến host bytes và NAND bytes khác nhau. Các cơ chế này đã được trình bày riêng ở [Bitcask, WiscKey và log stacking](../lsm-unordered-stores-and-log-stacking/); ở đây điều cần nhớ là compaction của LSM không phải lớp duy nhất có thể rewrite dữ liệu.

## Tự kiểm tra

**Vì sao compaction không thể xóa input ngay khi bắt đầu?** Reader vẫn đang dùng read view chứa các file đó; chỉ output hoàn chỉnh mới có thể thay input trong một view mới.

**Job merge L0 có cần xét file L1 overlap không?** Có. File đích chứa bản cũ trong cùng key range phải tham gia reconciliation; bỏ sót nó có thể làm output thiếu lịch sử cần thiết hoặc để dữ liệu đã bị che tiếp tục tồn tại.

**Tại sao tombstone D chưa được bỏ sau khi merge L0 và L1?** Vì L2 vẫn có D cũ. Nếu bỏ marker trước khi mọi bản cũ và yêu cầu visibility/replica được xử lý, key có thể sống lại.

**Nếu L0 grows và compaction debt tăng, có nên thêm worker?** Chỉ sau khi kiểm tra bottleneck. Khi disk đã bão hòa, thêm worker không tạo thêm bandwidth; cần xem bytes pending, disk utilization, CPU, write stalls và scheduler.

**So size-tiered với leveled thế nào?** Cùng đo logical workload, bytes đọc/ghi ở cùng tầng, số run/file mà read phải xét và dung lượng peak trong compaction. Đừng so chỉ bằng tên policy hoặc throughput lúc database còn nhỏ.

Nguồn chính: *Database Internals*, chương 7, PDF pp.227–228, 237–243, 260–261; *Designing Data-Intensive Applications*, bản thứ hai, chương 4, PDF pp.143–148, 153–156. Đọc cùng [LSM lookup và reconciliation](../lsm-lookup-and-reconciliation/) và [Bitcask, WiscKey và log stacking](../lsm-unordered-stores-and-log-stacking/).

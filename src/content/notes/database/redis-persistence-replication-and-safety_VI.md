---
title: "Persistence, replication và độ bền dữ liệu Redis"
category: "Database"
description: "So sánh RDB/AOF, hiểu fork và rewrite, replication async cùng cửa sổ mất acknowledged write."
updated: 2026-10-18
translationKey: "database/redis-persistence-replication-and-safety"
---

Redis có thể phục vụ cache có thể tạo lại hoặc dữ liệu mà ứng dụng không muốn mất. Hai mục tiêu cần durability policy khác nhau. Persistence tạo bản lưu trên đĩa; replication giữ replica; cả hai đều không phải lời hứa rằng mọi write đã được client nhận sẽ tồn tại qua mọi lỗi.

## RDB snapshot

RDB tạo snapshot point-in-time của dataset. Nó gọn để backup hoặc nạp nhanh và sinh ra ít ghi liên tục hơn, nhưng lỗi giữa các snapshot có thể làm mất thay đổi gần nhất. `BGSAVE` thường fork process con để ghi; copy-on-write khiến page bị thay đổi sau fork phải được giữ riêng, nên bộ nhớ tăng theo mức write trong lúc save. Fork chậm hoặc thiếu memory có thể gây latency/OOM.

Snapshot cần phân biệt với backup đã kiểm chứng. Redis tạo file tạm và thay file đích sau khi quá trình save hoàn tất; nhưng nếu chỉ còn một bản trên cùng volume, lỗi volume vẫn xóa cả dữ liệu chính và snapshot. Copy snapshot ra nơi độc lập, kiểm tra checksum/metadata, thử load trên một instance riêng và ghi nhận thời gian phục hồi. Với workload write-heavy, đo peak memory trong lúc fork vì copy-on-write có thể làm tổng RAM vượt mức dataset đang dùng.

Redis có thể tự chụp theo ngưỡng số lần ghi trong một khoảng thời gian, hoặc nhận `BGSAVE` thủ công. Ví dụ `save 900 1` nghĩa là có ít nhất một thay đổi trong 900 giây thì Redis lên lịch snapshot; đây là điều kiện kích hoạt, không phải lịch backup hay hạn chót hoàn tất. `BGSAVE` để child process ghi file trong khi server tiếp tục phục vụ lệnh; `SAVE` ghi đồng bộ và chặn xử lý client tới khi xong. Cả hai đều dùng tài nguyên: chọn theo mức pause chấp nhận được, dung lượng trống và peak memory khi copy-on-write.

## AOF và rewrite

AOF ghi command stream để phát lại; `appendfsync` đặt tradeoff giữa latency và khoảng mất dữ liệu khi crash. `always` yêu cầu fsync sau mỗi write batch; `everysec` gom fsync theo chu kỳ; `no` để hệ điều hành quyết định thời điểm flush. AOF dễ replay nhưng có thể lớn. Rewrite tạo bộ AOF gọn tương đương dataset hiện tại thay vì giữ cả lịch sử dài; quá trình có thể dùng fork/copy-on-write. Nếu bật cả RDB và AOF, Redis dùng AOF để dựng lại dataset vì nó chứa trạng thái mới nhất theo các lần ghi được append.

Rewrite không đơn giản là xóa file đang được ghi. Redis tiếp tục nhận write trong khi tạo base mới, giữ phần tăng thêm ở incremental log, rồi đổi manifest để lần khởi động sau ghép đúng các phần. Từ Redis 7, AOF dùng nhiều file cùng manifest; không tự xóa một file theo suy đoán. Nếu file cuối bị cắt do disk full, `redis-check-aof` có thể sửa phần đuôi trong tình huống được hỗ trợ, nhưng hãy sao lưu trước khi sửa file gốc. Theo dõi dung lượng trống, rewrite duration, fsync latency và lỗi ghi.

Từ Redis 7, AOF gồm base file, incremental file và manifest mô tả thứ tự phát lại. Khi rewrite hoàn tất, Redis cập nhật manifest để lần khởi động sau đọc đúng bộ file. Không xóa hoặc đổi tên riêng lẻ các file này: có thể làm mất một phần lịch sử cần để dựng trạng thái. Khi cần giải phóng dung lượng, dùng thao tác Redis hỗ trợ và kiểm tra trạng thái AOF, dung lượng đĩa cùng backup trước khi thay đổi.

Các mode fsync là chính sách rủi ro khác nhau: `always` yêu cầu đồng bộ thường xuyên nhất và có thể đẩy latency/IO lên; `everysec` thường là thỏa hiệp thông dụng nhưng vẫn có cửa sổ mất dữ liệu khi kernel, máy hoặc ổ đĩa lỗi; `no` giao thời điểm flush cho OS nên độ trễ thấp hơn nhưng RPO khó dự đoán. Tên mode không bảo đảm phần cứng đã giữ dữ liệu nếu controller/drive nói sai về flush. AOF rewrite gom nhiều lần cập nhật cùng key thành trạng thái cuối để giảm dung lượng và thời gian replay; nó vẫn cần disk headroom, CPU, fork và copy-on-write. Khi khởi động, Redis dùng file persistence phù hợp theo cấu hình/version; kiểm tra log và quy trình restore thực tế thay vì tự đoán file nào sẽ được dùng.

## Replication không đồng bộ

Redis replication thường bất đồng bộ: primary xác nhận command trước khi replica nhận và áp dụng. Primary hỏng đột ngột có thể làm mất acknowledged write nếu failover chọn replica chưa có write đó. `WAIT` yêu cầu số replica xác nhận offset nhưng không biến replication thành consensus hay đảm bảo dữ liệu đã fsync bền vững trên mọi node. `WAITAOF` ở version hỗ trợ có thể chờ fsync theo điều kiện cụ thể; đọc đúng guarantees và giới hạn.

Replica nhớ replication ID và offset đã áp dụng. Khi kết nối lại, `PSYNC` xin phần còn thiếu trong replication backlog; nếu lịch sử không còn trong backlog hoặc ID không khớp, hai bên phải full resync. Full sync tạo snapshot, truyền dataset và đồng thời buffer write mới để phát tiếp sau khi replica nạp xong; vì vậy nó dùng disk, network, CPU và memory đáng kể. Backlog quá nhỏ so với thời gian outage/write rate làm tăng full sync. Xem `INFO replication`, `ROLE`, offset, lag và trạng thái sync thay vì chỉ kiểm tra TCP connection.

Full sync là một bản chụp cộng phần phát sinh. Replica kết nối và yêu cầu đồng bộ; primary tạo snapshot, giữ write mới trong backlog, gửi snapshot rồi phát backlog để replica bắt kịp và chuyển sang stream trực tiếp. Replica đang nhận snapshot chưa chắc đã có dữ liệu mới nhất, nên socket kết nối không đủ để quyết định route read. Nhiều lượt đồng bộ đồng thời làm tăng fork, copy-on-write, RAM, disk và network. Hãy lập memory budget từ peak dataset, client/replication buffers, persistence workload và lượng trang có thể copy khi snapshot chạy; không dùng một tỷ lệ RAM cố định cho mọi workload. Replica có thể nối thành cây để giảm số luồng trực tiếp từ primary, nhưng replica phía dưới phụ thuộc độ sẵn sàng và độ trễ của node trung gian. Redis OSS replication truyền thay đổi theo hướng primary→replica.

Sau một write cần tăng mức xác nhận, client có thể gửi `WAIT` hoặc `WAITAOF` ngay trên **cùng connection**. Redis gắn lệnh chờ với các write trước đó của connection ấy; gọi trên connection khác không xác nhận write đang quan tâm.

```text
SET order:501 status paid
WAIT 1 1000
```

`WAIT 1 1000` chờ tối đa 1000 ms để ít nhất một replica xác nhận đã xử lý replication offset liên quan. Reply là số replica thực tế đã xác nhận; ứng dụng chỉ coi yêu cầu đạt ngưỡng khi reply `>= 1`. Nếu reply là `0`, write vẫn có thể đã chạy trên primary, nên timeout không đồng nghĩa transaction bị hủy.

Nếu cần xác nhận AOF fsync, Redis 7.2+ có `WAITAOF`:

```text
SET order:501 status paid
WAITAOF 1 1 1000
```

Reply gồm `[local_fsync_count, replica_fsync_count]`. Với ngưỡng trên, client cần kiểm tra cả phần tử đầu `>= 1` lẫn phần tử sau `>= 1`; local AOF phải được bật, replica cũng cần cấu hình AOF để có thể xác nhận fsync. Timeout trả về số thực tế đạt được chứ không tự biến thành lỗi rollback. `WAIT` xác nhận replica đã xử lý write, còn `WAITAOF` xác nhận các write trước đó trên connection đã được fsync ở số node trả về. Cả hai tăng mức an toàn thực tế nhưng không biến Redis thành hệ thống nhất quán mạnh: một failover vẫn có thể chọn nhánh không chứa write, tùy topology và chính sách lưu bền.

Failover thêm một vấn đề khác: Sentinel/Cluster chọn primary mới theo cơ chế riêng, nhưng không thể thu hồi dữ liệu đã mất khỏi nhánh cũ. Client phải xử lý reconnect, retry idempotent và trường hợp reply bị mất sau khi write đã chạy. Hiểu fencing và quyền ghi sau failover theo topology deployment.

Replica cũng có thể phục vụ read với lag, nhưng read-after-write không tự bảo đảm nếu đọc từ replica. Replication backlog hỗ trợ partial resynchronization; nếu gap quá lớn, replica cần full sync và tải lại snapshot.

## Failover, backup và test phục hồi

Sentinel/Cluster/orchestrator có thể promote replica, nhưng topology/failure detection không thể biết mọi client đã nhận write nào. Chọn RPO/RTO thực tế, cấu hình persistence, giữ backup ngoài instance, theo dõi replication lag/AOF errors/fork latency/disk và diễn tập khôi phục. `appendonly yes` trên một máy không thay backup độc lập; replica không chống thao tác xóa bị propagate.

Khi cần thay node, để Sentinel hoặc Cluster quản lý discovery và promotion theo topology đã cấu hình. Nếu xử lý failover thủ công, chặn quyền ghi của primary cũ trước khi mở primary mới để tránh hai nhánh cùng nhận write. Kiểm tra replication offset, persistence và trạng thái của replica được promote; một replica có thể chưa nhận write cuối mà client đã được xác nhận. Dùng snapshot nhất quán để dựng node thay thế, không copy trực tiếp file persistence đang được ghi.

RPO là lượng write tối đa có thể mất; RTO là thời gian đến khi dịch vụ phục hồi. RDB interval, AOF fsync, replication lag, thời gian phát hiện lỗi, chọn replica, nạp snapshot và đổi endpoint đều góp phần vào hai con số này. Kế hoạch cần kiểm thử cả “khôi phục được file” lẫn “ứng dụng tiếp tục đúng”: tạo backup, xác minh hash, nạp vào instance cô lập, chạy kiểm tra invariant, đo thời gian và diễn tập quay lui.

Khi nghi file hỏng, cần phân biệt kiểm tra cấu trúc với sửa chữa. Bộ kiểm tra AOF có thể cắt bỏ command không đầy đủ đầu tiên khi chạy chế độ sửa; phần sau command đó sẽ không được replay, nên hãy giữ bản gốc và ước lượng lượng dữ liệu có thể mất. Bộ kiểm tra RDB giúp phát hiện snapshot lỗi nhưng không thể tái tạo phần dữ liệu bị hỏng; vì vậy nhiều backup độc lập và thử restore quan trọng hơn việc trông chờ một lệnh repair. Tên và cách gọi công cụ kiểm tra thay đổi theo bản phát hành; xác nhận đúng binary của Redis đang dùng.

*Redis in Action* ch. 4 bàn persistence và replication; docs hiện hành: [Redis persistence](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/), [replication](https://redis.io/docs/latest/operate/oss_and_stack/management/replication/), [WAIT](https://redis.io/docs/latest/commands/wait/), [WAITAOF](https://redis.io/docs/latest/commands/waitaof/).

## Tự kiểm tra

**Bật RDB có bảo đảm không mất dữ liệu vừa ghi?** Không; snapshot interval quyết định một phần cửa sổ mất dữ liệu.

**Replica ACK rồi thì write chắc chắn nằm trên đĩa?** Không; receipt/apply/fsync là các trạng thái riêng.

**Persistence thay được backup?** Không; lỗi logic, xóa nhầm hoặc corruption có thể được lưu tiếp.

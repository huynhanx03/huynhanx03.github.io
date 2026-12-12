---
title: "Lua scripting Redis: atomic workflow và sharded list"
category: "Database"
description: "Đưa check-and-update lên server, triển khai script an toàn và hiểu các giới hạn Cluster, retry, blocking."
updated: 2026-10-27
translationKey: "database/redis-lua-scripting-patterns"
---

Lua đưa thao tác cần kiểm tra state rồi cập nhật nhiều key về gần dữ liệu. Script có thể giảm round trip và loại bỏ race giữa các client, nhưng phải ngắn, validate trước khi ghi và tuân thủ quy tắc key/slot của Cluster.

## Chương 11: đưa một thao tác nhiều bước vào Lua

Lua hữu ích khi một quyết định phụ thuộc state hiện tại của Redis và phải cập nhật nhiều key liên quan trong cùng một lượt. Thay vì client đọc, tính, rồi gửi nhiều lệnh qua mạng, script nhận danh sách key trong `KEYS`, tham số trong `ARGV`, đọc state, kiểm tra điều kiện và ghi kết quả. Chẳng hạn tạo status có thể đọc tên đăng nhập, cấp ID, ghi Hash của status và tăng bộ đếm bài viết trong một lần gọi.

### Atomicity giúp gì và không giúp gì

Redis không chạy command khác xen giữa thời gian script chạy. Vì thế hai client không thể cùng đọc một giá trị cũ rồi cùng quyết định mua món hàng cuối. Nhưng Lua không phải transaction có rollback: nếu script đã ghi một key rồi lệnh sau lỗi, write trước đó không tự được hoàn tác. Hãy kiểm tra input, tồn tại key, kiểu dữ liệu, quyền và điều kiện nghiệp vụ trước các write có thể lỗi; giữ script ngắn, giới hạn số phần tử và viết theo thứ tự dễ phục hồi.

Script cũng chạy tuần tự trên server. Vòng lặp không giới hạn hoặc một `ZRANGE` rất lớn chặn các client khác trong suốt thời gian đó. Atomicity là khoảng thời gian không bị xen ngang, không phải chạy song song hay đảm bảo latency thấp. Đo thời gian script và tải p95/p99; giới hạn batch.

Nếu script chạy quá lâu, Redis không tự ngắt nó ngay khi chạm ngưỡng vì có thể script đã ghi một phần state. Khi đạt `busy-reply-threshold`, lệnh thông thường nhận phản hồi `BUSY`. `SCRIPT KILL` chỉ dừng được script chưa ghi dữ liệu; nếu script đã ghi, Redis không thể ngắt giữa chừng mà vẫn giữ trạng thái nhất quán. Giới hạn kích thước công việc và theo dõi thời gian chạy là biện pháp an toàn chính, không dựa vào timeout để tự cứu.

### Ví dụ: tạo status bằng một lượt gọi

Bản client trong sách cần hai đợt trao đổi: đọc login và cấp ID trước, sau đó mới ghi Hash của status và tăng bộ đếm bài viết. Script chuyển phần phụ thuộc state Redis vào server: đọc login từ key user, dừng nếu user không tồn tại, tăng khóa ID, tạo key status, ghi các trường status, rồi tăng bộ đếm của user. Client chỉ truyền key user và key bộ đếm qua `KEYS`, còn nội dung bài qua `ARGV`.

Thứ tự này giảm round trip và đảm bảo client khác không chen vào giữa lúc kiểm tra user, cấp ID, và ghi các cấu trúc liên quan. Tuy vậy, tên `status:<id>` được tạo bên trong script; trên Cluster, các key phải được thiết kế trước để khai báo đầy đủ và cùng slot. Nếu vẫn muốn Redis cấp ID, có thể lưu các status thành field trong một Hash theo user đã khai báo sẵn; hoặc để client tạo ID duy nhất rồi truyền key status cụ thể qua `KEYS`. Nếu một lệnh ghi lỗi sau khi các lệnh trước đã chạy, Redis không tự rollback chúng, nên kiểu key, tham số, và điều kiện lỗi cần được kiểm tra trước lần ghi đầu.

### KEYS, ARGV và script cache

Khai báo mọi key mà script sẽ truy cập trong `KEYS`; dữ liệu đầu vào không phải key truyền trong `ARGV`. Điều này giúp Redis Cluster kiểm tra slot và client hiểu script chạm vào đâu. Với thao tác nhiều key trên Cluster, các key thường cần cùng hash slot; hash tag `{...}` có thể cố định phần liên quan vào một slot nhưng cũng có thể tạo hot slot.

`EVAL` gửi source mỗi lần; `SCRIPT LOAD` và `EVALSHA` gửi hash để gọi script đã cache. Cache không phải dữ liệu bền: restart, failover hoặc `SCRIPT FLUSH` có thể làm mất script, nên xử lý `NOSCRIPT` bằng cách nạp lại rồi gọi an toàn. Từ Redis 7 có Redis Functions phù hợp khi muốn triển khai logic có tên trong server; vẫn cần versioning, rollout và kiểm soát quyền. Tránh tạo source khác nhau cho từng request vì làm cache phình và khó theo dõi.

### Lock và semaphore

Acquire lock cần một lệnh nguyên tử đặt token nếu key chưa tồn tại, đồng thời gắn lease; release chỉ xóa nếu token trong key vẫn thuộc đúng owner. Đặt `SET key token NX PX ttl` giúp acquire không để lại lock vĩnh viễn nếu client chết. Script compare-token rồi delete gom bước kiểm tra/xóa thành một thao tác. Token ngăn client cũ xóa lock mới, nhưng lease hết hạn không ngăn tiến trình cũ tiếp tục ghi vào hệ thống khác; khi cần bảo vệ tài nguyên ngoài Redis, fencing token tăng dần và được tài nguyên đích kiểm tra mới giải quyết được stale owner.

Semaphore có thể biểu diễn holder và thời điểm hết hạn trong ZSET. Một script có thể dọn lease hết hạn, đếm chỗ đang dùng rồi thêm holder mới trong một lượt nguyên tử tại Redis. Nó tránh hai request cùng đọc “còn một chỗ” rồi đều chiếm chỗ đó, nhưng không tự bảo đảm công bằng, không đồng bộ đồng hồ giữa client và không ngăn holder đã hết lease tiếp tục ghi sang dịch vụ khác. Cần xác định renewal, hành vi khi worker chết, idempotency và fencing token nếu tài nguyên ngoài phải từ chối owner cũ.

### Dùng cấu trúc queue theo semantics cần có

Nếu chỉ cần FIFO đơn giản trên một key, Redis List có các lệnh push/pop chặn để producer và consumer phối hợp mà không phải tự polling. Nếu cần consumer group, xác nhận đã xử lý, đọc lại message đang pending và tiếp tục sau khi worker gặp sự cố, Redis Streams cung cấp các khái niệm đó trực tiếp. Shard queue chỉ khi throughput hoặc dung lượng yêu cầu; khi đó phải định nghĩa thứ tự giữa shard, routing, retry và cách thu hồi task chưa được xác nhận.

Không dùng script làm vòng chờ. Script chạy tuần tự và chiếm thời gian xử lý command của server; vòng lặp chờ bên trong sẽ chặn client khác. Script phù hợp với thao tác hữu hạn, có giới hạn đầu vào và thời gian chạy ngắn. Nội dung về scripting trong *Redis in Action*, chương 11, được nối với tài liệu Redis hiện hành về [Lua scripting](https://redis.io/docs/latest/develop/programmability/eval-intro/), [script cache và EVALSHA](https://redis.io/docs/latest/develop/programmability/eval-intro/#evalsha), [Redis Functions](https://redis.io/docs/latest/develop/programmability/functions-intro/), [Streams](https://redis.io/docs/latest/develop/data-types/streams/) và [quy tắc multi-key trong Cluster](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/).

## Tự kiểm tra mở rộng

**Script atomic nghĩa là mọi ghi đều rollback nếu lệnh cuối lỗi?** Không. Atomicity ngăn command khác xen ngang; write đã thực hiện không tự hoàn tác.

**Vì sao phải đưa key vào `KEYS`?** Để server và Cluster biết key nào được truy cập, kiểm tra slot và định tuyến đúng.

**Lua semaphore xử lý hai client tranh slot cuối ra sao?** Toàn bộ dọn lease, đếm và thêm holder chạy tuần tự trong một script nên client thứ hai thấy kết quả sau client thứ nhất.

**Khi nào nên dùng Redis Streams thay vì tự ghép nhiều List?** Khi cần consumer group, acknowledgement, pending recovery hoặc đọc lại message sau lỗi worker.

## Tự kiểm tra

**Lua atomic có rollback write khi lỗi giữa script?** Không; command khác không xen ngang, nhưng write trước lỗi không tự rollback.

**Script timeout phía client có nghĩa server đã dừng?** Không; outcome có thể không rõ, nên cần dedup/idempotency.

**Script có thể chờ message mà vẫn cho Redis phục vụ client khác?** Không; script chạy tuần tự, nên dùng lệnh blocking hoặc Streams consumer thay cho vòng chờ trong script.

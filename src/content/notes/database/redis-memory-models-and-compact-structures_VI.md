---
title: "Tiết kiệm RAM với encoding, shard và dữ liệu đóng gói trong Redis"
category: "Database"
description: "Hiểu vì sao Redis cần nhiều RAM hơn payload, cách đo encoding hiện tại, chia shard và dùng bitmap hoặc String đóng gói dữ liệu."
updated: 2026-10-27
translationKey: "database/redis-memory-models-and-compact-structures"
---

Hai key có cùng số lượng giá trị vẫn có thể dùng lượng RAM khác nhau. Redis phải lưu cả dữ liệu lẫn cấu trúc giúp tìm key, quản lý collection và cấp phát bộ nhớ. Khi hiểu phần chi phí đó, ta có thể chọn cách tổ chức dữ liệu gọn hơn mà vẫn giữ các thao tác ứng dụng cần.

## Một giá trị trong Redis gồm nhiều lớp

Hãy hình dung một Hash lưu hồ sơ người dùng. Payload có thể chỉ gồm vài chuỗi ngắn, nhưng Redis còn cần quản lý key, field, value, con trỏ hoặc metadata nội bộ và phần bộ nhớ cấp phát. Với hàng triệu giá trị nhỏ, chi phí phụ này có thể lớn hơn chính nội dung.

Redis dùng các biểu diễn nội bộ khác nhau tùy kiểu dữ liệu, kích thước collection và phiên bản. Một biểu diễn gọn giảm số lần cấp phát và metadata; biểu diễn tổng quát thường thuận tiện hơn khi thêm, xóa hoặc tra cứu collection lớn. Khi điều kiện phù hợp không còn đúng, Redis có thể chuyển sang biểu diễn khác. Vì vậy, “gọn hơn” không đồng nghĩa với “nhanh hơn” trong mọi thao tác.

Ta không cần đoán encoding từ hình dạng của key. Trên máy chủ đang dùng, `OBJECT ENCODING key` cho biết biểu diễn của key đó; `MEMORY USAGE key` ước lượng RAM mà key chiếm. Đây là dữ liệu để đặt câu hỏi và so sánh, không phải cam kết rằng một giá trị đo sẽ giống hệt trên máy khác: phiên bản, allocator, kiến trúc và trạng thái bộ nhớ đều có ảnh hưởng.

## Đo trước khi đổi cách lưu

Giả sử một Hash có vài chục field ngắn. Hãy đo khi Hash còn nhỏ, thêm dần field và value gần với dữ liệu thật, rồi quan sát encoding và mức dùng RAM. Điểm cần tìm không phải một ngưỡng “chuẩn” áp dụng cho mọi máy; ta muốn biết tại kích thước nào representation đổi và liệu lần ghi đó có gây độ trễ đáng kể.

Một lần đo hữu ích ghi lại cùng lúc:

- phiên bản Redis và cấu hình liên quan;
- số key, số field hoặc member, cùng phân bố độ dài value;
- `OBJECT ENCODING` và `MEMORY USAGE` trên các key đại diện;
- latency p50, p95 và p99 của những lệnh ứng dụng thực sự gọi;
- RAM đỉnh khi nạp dữ liệu, cập nhật và chạy cơ chế hết hạn.

Không chọn cấu hình chỉ vì một microbenchmark dùng ít RAM hơn. Nếu cách lưu mới khiến ứng dụng phải đọc nhiều shard, giải mã nhiều byte hoặc chạy thêm vòng lặp trên một key nóng, chi phí tổng thể có thể tăng.

## Chia một Hash lớn thành các shard nhỏ

Sharding biến một collection logic thành nhiều key vật lý. Ứng dụng tự tính key nào chứa một record, nhờ đó không phải quét toàn bộ dữ liệu để tìm một field.

Với ID dày và tăng gần liên tục, ta có thể chia theo phép chia nguyên. Chọn `shard_size = 1,000`. Record có ID `18,437` nằm ở shard `18`, tại vị trí cục bộ `437`:

```text
shard_id    = floor(18,437 / 1,000) = 18
local_index = 18,437 mod 1,000     = 437
```

Key có thể là `users:18`, còn field là `437`. Ứng dụng tính hai con số này để đọc hoặc ghi trực tiếp. Cách đặt tên và quy ước ID phải thống nhất giữa mọi service cùng truy cập dữ liệu.

Nếu ID là UUID hoặc phân bố thưa, phép chia theo ID có thể tạo nhiều shard rỗng và một vài shard quá lớn. Khi đó, dùng một hàm băm ổn định trên ID để chọn một trong số shard đã định trước. Hàm băm, số shard và cách mã hóa key là một phần của schema dữ liệu: đổi chúng sẽ đổi nơi lưu của nhiều record. Hãy version hóa layout và có kế hoạch đọc song song, sao chép, kiểm đếm rồi chuyển luồng ghi khi cần reshard.

Trong Redis Cluster, các key được phân vào slot. Một thao tác nhiều key hoặc script chỉ làm việc được với tập key hợp lệ theo quy tắc slot của cluster; nếu các key cần cùng slot, có thể dùng hash tag có chủ đích. Không nên lấy “nhiều key cùng thuộc một ứng dụng” làm giả định rằng chúng được cập nhật nguyên tử cùng nhau.

Sharding phù hợp nhất khi ứng dụng thường truy cập một record hoặc một nhóm nhỏ record đã biết. Đổi lại, các thao tác toàn cục phải fan-out đến nhiều shard rồi ghép kết quả. Muốn đếm toàn bộ member, hợp nhất Set hoặc tìm top toàn hệ thống, ứng dụng phải thiết kế bước tổng hợp riêng. Nhiều shard cũng làm thay đổi retry, tính nguyên tử và khả năng nhất quán của thao tác.

## Vì sao ZSET cần thiết kế riêng

Một ZSET lớn có thể lưu thứ hạng của toàn bộ người dùng. Nếu chia ZSET thành nhiều shard, `ZRANK` trên từng shard chỉ cho biết thứ hạng cục bộ. Nó không trả lời thứ hạng toàn cục cho đến khi ta tính hoặc hợp nhất điểm của các shard liên quan.

Nếu sản phẩm chỉ cần vài phần tử cao nhất, một chỉ mục phụ giới hạn kích thước có thể đáp ứng câu hỏi đó. Nếu cần rank chính xác tùy ý, phải cân nhắc chi phí tổng hợp hoặc duy trì cấu trúc toàn cục. Trước khi shard, hãy viết ra các truy vấn cần giữ nguyên; nếu API mới khác hẳn, mức tiết kiệm RAM có thể không bù được chi phí vận hành.

## Dùng bitmap khi miền ID dày

Bitmap lưu một trạng thái đúng/sai cho mỗi vị trí. Redis thao tác trên bitmap bằng các lệnh như `SETBIT`, `GETBIT` và `BITCOUNT`; dữ liệu được lưu trong String. Nếu ID tối đa là `m`, bitmap cần các byte cho mọi vị trí từ `0` đến `m`, kể cả những bit chưa bật. Số byte tối thiểu là:

```text
floor(m / 8) + 1
```

Ví dụ, nếu ID lớn nhất là `1,048,579`, bitmap cần `131,073` byte, xấp xỉ `128 KiB`, chưa tính phần quản lý key và cấp phát. Đây là lựa chọn gọn khi miền ID có giới hạn và phần lớn vị trí có ý nghĩa. Nếu chỉ có vài ID rải rác trong một khoảng rất lớn, bitmap vẫn phải vươn tới vị trí lớn nhất; Set hoặc một cấu trúc khác có thể hợp hơn.

Trước khi dùng bitmap, xác định rõ cách đổi ID thành bit, quy tắc xóa, ý nghĩa bit chưa khởi tạo và cách tránh vượt giới hạn String của phiên bản đang chạy. Một bit chỉ biểu diễn một cờ. Nếu cần nhiều trạng thái hoặc metadata cho mỗi ID, hãy so sánh bitmap với một schema khác thay vì nén mọi thứ vào cùng một dãy bit.

## Đóng gói record cố định vào String

Nếu mỗi ID có vài trường nhỏ với kích thước cố định, có thể đặt record liên tiếp trong một String. Giả sử mỗi record chiếm `3` byte, record cục bộ thứ `i` bắt đầu tại offset `3 × i`. `SETRANGE` ghi các byte tại offset đó, còn `GETRANGE` đọc lại chúng. Một shard chứa nhiều record liên tiếp nên tránh được việc tạo một key riêng cho từng record.

Trước khi viết code, hãy lập bảng layout: byte nào chứa trường nào, thứ tự byte, cách biểu diễn giá trị chưa biết và phiên bản schema. Kiểm tra biên của từng trường; ví dụ một byte không thể biểu diễn tùy ý mọi số nguyên. Nếu schema thay đổi, cần biết cách phân biệt record cũ và mới.

Đóng gói giảm số object và key nhưng làm dữ liệu khó quan sát hơn. Đọc nhiều vị trí rời rạc cũng có thể tốn hơn đọc một vùng liên tiếp. Pipeline giúp gửi nhiều lệnh trong một lượt mạng, nhưng không biến các lệnh đó thành một giao dịch nguyên tử. Với cập nhật cần tính nguyên tử, thiết kế thao tác server-side hoặc một mô hình dữ liệu phù hợp; cũng phải xem xét slot khi chạy Cluster.

## Chọn cách lưu theo truy vấn

Trước khi tối ưu, viết ra thao tác cần hỗ trợ và chi phí chấp nhận được. Hash hoặc Set theo shard thường hợp với tra cứu theo ID; bitmap hợp với cờ trên miền ID dày; String đóng gói hợp với record nhỏ, cố định và truy cập được bằng offset. Mỗi cách đều đổi sự dễ đọc, khả năng cập nhật và chi phí truy vấn lấy RAM.

Sau khi chọn, đo lại trên bản Redis và cấu hình mục tiêu với dữ liệu gần production. So sánh peak memory, độ trễ theo phân vị, chi phí fan-out, thời gian reshard và độ phức tạp phục hồi. Nếu lợi ích chỉ xuất hiện trong một phép đo nhỏ nhưng làm đường đọc/ghi khó hiểu hơn, hãy giữ schema đơn giản.

Tài liệu tham khảo: *Redis in Action*, chương 9, về compact representation, Hash/Set sharding, ZSET và dữ liệu bit/byte; tài liệu Redis hiện hành về [memory optimization](https://redis.io/docs/latest/management/optimization/memory-optimization/), [`OBJECT ENCODING`](https://redis.io/docs/latest/commands/object-encoding/), [`MEMORY USAGE`](https://redis.io/docs/latest/commands/memory-usage/), [bitmaps](https://redis.io/docs/latest/develop/data-types/strings/bitmaps/), [Strings](https://redis.io/docs/latest/develop/data-types/strings/) và [Cluster specification](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/).

## Tự kiểm tra

**Hai Hash có cùng số field có chắc dùng cùng RAM không?** Không. Độ dài value, encoding, allocator và phiên bản có thể làm kết quả khác nhau.

**Sharding có làm `ZRANK` toàn cục tự hoạt động không?** Không. Rank trên một shard là cục bộ; muốn rank toàn cục phải tổng hợp hoặc duy trì chỉ mục chung.

**Bitmap có hợp với ID rất thưa không?** Thường không. Dung lượng tăng theo vị trí cao nhất, không theo số bit đang bật.

**Pipeline có làm nhiều lệnh trở thành nguyên tử không?** Không. Pipeline giảm lượt mạng; tính nguyên tử cần cơ chế khác và phải tuân thủ quy tắc slot nếu chạy Cluster.

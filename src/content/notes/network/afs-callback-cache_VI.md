---
title: "AFS: callback caching và namespace phân tán"
category: "Network"
tags: ["network", "afs", "distributed filesystem", "cache"]
description: "Khám phá kiến trúc AFS, volume/location service và callback-based cache consistency."
updated: 2026-10-29
translationKey: "network/afs-callback-cache"
---

Andrew File System (AFS) được thiết kế để chia sẻ file qua mạng trong môi trường nhiều client. Nó giảm server load và latency bằng cache mạnh ở client, đồng thời dùng callback để báo client khi dữ liệu cache không còn hợp lệ.

## Từ AFSv1 sang AFSv2

AFSv1 tải toàn bộ file về cache trên đĩa client khi mở; đọc/ghi tiếp theo đi qua filesystem cục bộ, và file đã sửa được gửi lại khi đóng. Nhưng client vẫn phải hỏi server `TestAuth` xem bản cache còn mới không, còn `Fetch`/`Store` gửi pathname để server tự đi qua directory tree. Cả validation lặp lại lẫn path traversal khiến server CPU/network thành bottleneck.

AFSv2 dùng callback và file identifier (FID). Client tải directory theo từng component, cache local và nhận callback cho từng đối tượng; các lần mở sau kiểm tra callback cục bộ thay vì polling server. FID giúp request trỏ tới volume/file/uniquifier mà không cần gửi lại pathname đầy đủ. Đổi lại, server phải giữ callback state và xử lý recovery khi client hoặc server mất liên lạc.

## Namespace và volume

AFS cung cấp namespace toàn cục để cùng một pathname có nghĩa giống nhau trên các client. Volume là đơn vị quản trị và di chuyển dữ liệu; location service giúp client tìm server hiện giữ volume, nhờ đó quản trị viên có thể cân bằng tải mà không phải đổi mọi tên file. AFS dùng xác thực người dùng và ACL để chủ sở hữu kiểm soát ai được đọc hoặc sửa cây file. Đây là khác biệt đáng kể so với bảo mật hạn chế của các triển khai NFS đời đầu trong sách, không phải khẳng định rằng NFS hiện đại thiếu xác thực. Client cache cả file trên local disk lẫn các block vừa dùng trong RAM.

## Callback consistency

Server cấp callback cho client đang cache object; khi object thay đổi, server báo callback break để client invalidate hoặc cập nhật cache. Nếu client hoặc server mất liên lạc, client có thể bỏ lỡ callback break. Sau khi reconnect hoặc reboot, cache phải được xem là chưa xác thực và hỏi lại server trước khi dùng; đây là chi phí phục hồi state callback.

Hãy xét hai kiểu khởi động lại riêng. Nếu client C1 reboot đúng lúc server gửi callback recall vì C2 vừa sửa file F, C1 có thể bỏ lỡ thông báo. Khi truy cập F lần tiếp theo, C1 gửi `TestAuth`: nếu bản cache còn hợp lệ thì dùng tiếp, nếu không thì tải bản mới. Nếu server reboot, callback table trong RAM biến mất nên server không còn biết client nào đang giữ file nào. Client phải nhận ra server đã khởi động lại — chẳng hạn qua thông báo sau khi server lên lại hoặc heartbeat — rồi xem cache từ server đó là đáng ngờ và xác thực lại trước khi dùng. Nếu client chưa biết server đã mất state callback, nó có thể phục vụ dữ liệu cũ.

Mô hình này phù hợp workload đọc nhiều, ghi ít hơn. Nhiều client ghi xung đột và failure network làm consistency phức tạp; cache callback không phải shared memory trong suốt.

Thiết kế AFS giả định nhiều file được truy cập tuần tự/toàn bộ và ít bị chia sẻ đồng thời. Vì thế tải toàn file rất hợp khi mở lại file lớn, nhưng kém hiệu quả với truy cập vài block hoặc append nhỏ vào log lớn: client có thể phải tải rồi ghi trả cả file. Callback/cache consistency cũng không cung cấp transaction hay khóa ứng dụng; workflow như nhiều client cùng sửa source cần lock hoặc protocol phối hợp riêng.

### Theo dõi một lần ghi qua hai client

Giả sử server đang lưu `F = A`, còn C1 và C2 đều cache `A` và có callback hợp lệ. P1 trên C1 mở file, ghi thành `B`, nhưng chưa đóng. Bảng dưới lần theo cả cache lẫn bản server; trạng thái “bị break” nghĩa là bản local còn đó nhưng client không được coi nó là bản mới hợp lệ.

| Sự kiện | Cache C1 | Cache C2 | F trên server | Điều có thể đọc được |
| --- | --- | --- | --- | --- |
| Trạng thái ban đầu | `A`, hợp lệ | `A`, hợp lệ | `A` | Cả hai client có cùng phiên bản |
| P1 ghi `B`, chưa close | `B`, chưa gửi | `A`, hợp lệ | `A` | Process khác trên C1 thấy `B`; C2 vẫn thấy `A` |
| P1 close | `B`, đã lưu | `A`, callback bị break | `B` | Server đã nhận cả file; cache C2 bị vô hiệu hóa |
| C2 mở lại sau callback break | `B` | `B`, hợp lệ | `B` | Callback đã bị break nên C2 phải lấy phiên bản mới |

Vì vậy “close-to-open” nói về các lần mở sau khi bản mới được cập nhật và callback cũ bị break. Nó không làm một lần đọc trước đó đổi kết quả ngược thời gian: C2 có thể đã đọc `A` trước khi P1 close.

Còn một trường hợp tinh tế hơn: nếu một process trên C2 đã mở F trước khi P1 close và vẫn giữ file mở lúc callback đến, callback đánh dấu cache là cũ nhưng không thay dữ liệu đang được handle đó dùng. Process ấy có thể tiếp tục đọc `A` cho tới khi đóng hết các lần mở file. Sau lần close cuối, cache cũ mới bị loại; lần open kế tiếp lấy `B`. Simulator AFS biểu diễn điều này bằng reference count. Hãy phân biệt “cache không còn hợp lệ cho lần dùng mới” với “mọi handle đang mở lập tức nhìn thấy bản mới”.

Khi chạy với `-d 7`, simulator in trạng thái dạng `[a: 0 (v=1,d=0,r=1)]`: `v` là cache còn hợp lệ không, `d` cho biết bản local đã bị sửa và cần ghi trả, còn `r` đếm số lần mở chưa đóng. Callback đổi `v` thành 0. Nếu `r` vẫn lớn hơn 0, handle cũ còn có thể đọc bản cache; khi đóng hết, entry cũ mới bị bỏ. `-d 7` gộp thông tin server, invalidation và cache, giúp theo dõi vì sao server đã có `B` nhưng một handle mở trước đó còn đọc `A`.

Giờ thay điều kiện: C1 và C2 đều mở phiên bản `B` trước khi có ai đóng. C1 sửa thành `C`, C2 sửa thành `D`. Nếu C2 đóng trước, server tạm lưu toàn bộ `D`; khi C1 đóng sau, nó gửi cả file `C` lên và `C` trở thành bản cuối. AFS không ghép hai bản. Với giao thức ghi theo block như NFS trong phép so sánh của sách, các block từ hai lần sửa có thể được gửi xen kẽ và để lại một file trộn — cũng không phải cách giải quyết xung đột đúng về mặt ứng dụng. Nếu không chấp nhận mất một lần sửa, ứng dụng cần khóa hoặc cơ chế phát hiện và xử lý xung đột riêng.

Có thể dùng simulator hoặc tự lập trace để đổi thứ tự mở, ghi và đóng; mỗi lần hãy ghi riêng bản server, cache của từng client, callback còn hợp lệ hay đã bị break, và giá trị mà từng lần đọc trả về. Một lịch cụ thể chỉ chứng minh kết quả của lịch đó, không chứng minh thứ tự mạng luôn như vậy.

### Giải bài tập lịch trong OSTEP

Bài tập cuối chương dùng workload `-A oa1:w1:c1,oa1:r1:c1`: client 0 mở file a, ghi rồi đóng; client 1 mở file a, đọc rồi đóng. File ban đầu chứa 0, và lần ghi đầu tạo giá trị 1. Giữ nguyên thứ tự ba thao tác của mỗi client, ta có `C(6,3) = 20` cách xen kẽ. Client 1 chỉ đọc 1 nếu cả ba thao tác của client 0 hoàn tất trước lần open của client 1 — chỉ có một lịch như vậy. Trong 19 lịch còn lại, client 1 đã mở và cache 0 trước khi client 0 close. Kể cả callback đến trước thao tác read, handle đang mở vẫn có thể trả 0; callback chỉ làm lần mở sau phải lấy lại dữ liệu.

| Lịch `-S` | Thứ tự client thực hiện thao tác | Giá trị client 1 đọc |
| --- | --- | --- |
| `01` | `0, 1, 0, 1, 0, 1` (mẫu lặp) | `0` — client 1 đã open trước khi client 0 close |
| `100011` | `1, 0, 0, 0, 1, 1` | `0` — client 1 vẫn giữ handle mở khi callback đến |
| `011100` | `0, 1, 1, 1, 0, 0` | `0` — client 1 đọc và close trước khi client 0 ghi |

Đây là số lịch hợp thứ tự, không phải xác suất 19/20 cho scheduler ngẫu nhiên: simulator chọn client ở từng bước nên các chuỗi lịch không nhất thiết đồng xác suất.

Với workload hai writer `-A oa1:w1:c1,oa1:w1:c1`, mỗi lần ghi nhận giá trị kế tiếp từ simulator: sau giá trị ban đầu 0, hai lần ghi tạo 1 rồi 2. Lịch `011100` cho client 1 ghi 1 và close trước; client 0 sau đó ghi 2 và close, nên server còn 2. Lịch `010011` cho client 0 ghi 1 và close trước, rồi client 1 ghi 2 từ handle đã mở và close sau; server cũng còn 2. Số 2 phụ thuộc bộ sinh giá trị của simulator. Điều tổng quát mà lịch minh họa là mỗi dirty close gửi toàn file, nên lần close sau cùng quyết định bản server; callback không ngăn một handle đang mở ghi bản của nó trở lại.

Đây là lời giải theo simulator của OSTEP, không phải benchmark hay mô tả mọi chi tiết của triển khai AFS thực. Simulator dùng một số nguyên cho nội dung mỗi file và một bước lịch cho mỗi open/read/write/close; nó hữu ích để suy luận cache, callback, reference count và thứ tự, không dùng để suy ra thông lượng thực.

Trong thư mục homework chính thức, có thể tự kiểm tra lịch đọc bằng `./afs.py -A oa1:w1:c1,oa1:r1:c1 -S 100011 -c -d 7`; đổi `100011` thành `01` hoặc `011100` để so sánh. Với hai writer, thử `./afs.py -A oa1:w1:c1,oa1:w1:c1 -S 011100 -c -d 7` rồi đổi lịch thành `010011`. Các lệnh này được nêu để người học tự chạy; kết quả phía trên được suy ra từ thứ tự thao tác và mã simulator, không phải output chạy trong lượt rà này.

### Trace callback và cache theo từng thao tác

README chính thức dùng workload `-A oa1:r1:c1,oa1:w1:c1` với lịch `-S 011100`. Trong simulator, client 0 đọc và client 1 ghi; mỗi ký tự trong lịch chọn client chạy đúng một thao tác nhỏ:

| Thao tác | Server | Cache C0 | Cache C1 |
| --- | --- | --- | --- |
| Ban đầu | `a=0` | Chưa có | Chưa có |
| C0 `open` | `a=0` | `0, v=1, d=0, r=1` | Chưa có |
| C1 `open` | `a=0` | `0, v=1, d=0, r=1` | `0, v=1, d=0, r=1` |
| C1 `write` | `a=0` | `0, v=1, d=0, r=1` | `1, v=1, d=1, r=1` |
| C1 `close` | `a=1` | `0, v=0, d=0, r=1` | `1, v=1, d=0, r=0` |
| C0 `read` | `a=1` | Trả về `0`, vẫn đang mở | `1, v=1, d=0, r=0` |
| C0 `close` | `a=1` | Handle đóng; bản cache invalid có thể bị xóa | `1, v=1, d=0, r=0` |

Trace trả lời cả hai câu hỏi thường dễ nhầm: server đã có giá trị `1` nhưng lần đọc qua handle C0 mở trước callback vẫn nhận `0`; callback không thay byte trong handle đang mở. Sau lần đóng cuối, entry invalid mới có thể bị bỏ; lần `open` kế tiếp phải lấy giá trị hiện tại từ server.

Điều kiện callback **trong simulator `afs.py`** chính xác là: mỗi khi client đóng file dirty, nó `put` toàn bộ giá trị lên server; server sau đó gửi invalidation cho mọi client khác có tên file trong danh sách cache mà server đã ghi nhận. Danh sách này được thêm khi client lần đầu `get` file và mã không xóa nó sau callback; source còn đánh dấu việc xóa danh sách là một chỗ “not right”. Vì vậy mô hình có thể gọi lại callback cho client từng lấy file, không dựa vào reference count hiện tại hay việc cache đang valid hay không. Đây là điều kiện của bài mô phỏng; không nên biến chi tiết lưu danh sách này thành giao thức AFS phổ quát.

### Một trace ngẫu nhiên có seed cụ thể

README minh họa lệnh `./afs.py -C 2 -n 1 -s 12 -c`: ban đầu file `a=0`; C0 mở và lấy `0`, ghi thành `1`, rồi đóng nên server nhận `1`; C1 mở sau đó lấy `1`, đọc `1`, đóng; cuối trace server vẫn có `a=1`. Bản rút gọn:

```text
server a=0
C0: open → cache 0; write 0→1; close → put 1
C1: open → fetch 1; read 1; close
server a=1
```

Seed cố định giúp lặp lại cùng luồng tạo thao tác ngẫu nhiên khi các cờ còn lại giống nhau. Seed không tự chọn một giá trị ghi ngẫu nhiên: simulator cấp các số tăng dần cho những lần ghi. Đổi `-C` làm đổi số client tham gia lịch, `-f` đổi số file và giá trị khởi tạo, `-r` đổi tỷ lệ sinh thao tác đọc/ghi, còn `-n` đổi số thao tác file mỗi client. Để hiểu nguyên nhân, giữ các cờ khác cố định và đổi từng cờ một; sau đó tự ghi dự đoán trước khi dùng `-c -d 7` đối chiếu.

### Tự tạo trace bằng simulator

Trong thư mục `dist-afs` của bài tập chính thức, `./afs.py` sinh trace ngẫu nhiên; các cờ chính giúp ta thay từng điều kiện:

| Cờ | Ý nghĩa |
| --- | --- |
| `-s` | Seed để tạo lại cùng một trace ngẫu nhiên |
| `-C` | Số client |
| `-n` | Số thao tác file mỗi client; một thao tác gồm open/read/close hoặc open/write/close |
| `-f` | Số file ban đầu trên server |
| `-r` | Tỉ lệ thao tác đọc; 0 là chỉ ghi, 1 là chỉ đọc |
| `-A` | Tự khai báo chuỗi thao tác cho từng client, ngăn cách bằng dấu phẩy |
| `-S` | Chọn client thực hiện bước kế tiếp; chuỗi được lặp khi cần |
| `-c` | Để simulator điền kết quả đọc và giá trị server |
| `-d` | Bật chi tiết: 1 server get/put, 2 callback invalidation, 4 cache state; có thể cộng các mức |

Ví dụ, `./afs.py -C 2 -n 2 -f 1 -r 0.75 -s 12` tạo hai client, mỗi client có hai thao tác file, một file và xác suất đọc 0.75. Trước tiên hãy tự điền giá trị đọc và file cuối; sau đó chạy lại đúng tham số với `-c -d 7` để so kết quả và xem state từng bước. Giữ nguyên seed, workload và schedule khi so dự đoán với output; chỉ đổi một điều kiện mỗi lần để thấy yếu tố nào làm kết quả đổi.

## So với NFS khái quát

NFS thường được biết với thao tác file theo request và attribute/data cache timeout; AFS nhấn mạnh client caching và callback invalidation cùng namespace/volume management. Cả hai đều cần xử lý auth, partition, retry và cache freshness. Cấu hình/version hiện đại có thể khác mô tả lịch sử.

## Hiệu năng thay đổi theo workload

AFS tải cả file vào đĩa client khi mở; NFS trong phép so sánh ở chương này truyền các block được yêu cầu và giữ cache ở bộ nhớ client. Kết quả phụ thuộc file có nằm vừa trong cache hay không và ứng dụng có dùng phần lớn nội dung hay chỉ chạm một block.

Bảng ở §49.7 là mô hình tính gần đúng, không phải benchmark. Ký hiệu `N_s`, `N_m`, `N_L` lần lượt là số block trong file nhỏ, vừa và lớn. Giả định file nhỏ/vừa vừa bộ nhớ client; file lớn vừa đĩa cache AFS nhưng không vừa RAM client; lần truy cập đầu cache miss, lần đọc lại chỉ hit nếu cache tương ứng đủ chỗ. `Lnet` là thời gian lấy một block từ server, `Ldisk` là đọc block từ đĩa client, `Lmem` là đọc block từ RAM, với `Lnet > Ldisk > Lmem`.

| Workload | NFS theo mô hình trong sách | AFS theo mô hình trong sách | AFS / NFS |
| --- | --- | --- | --- |
| Đọc tuần tự file nhỏ lần đầu | `N_s × Lnet` | `N_s × Lnet` | `1` |
| Đọc lại tuần tự file nhỏ | `N_s × Lmem` | `N_s × Lmem` | `1` |
| Đọc tuần tự file vừa lần đầu | `N_m × Lnet` | `N_m × Lnet` | `1` |
| Đọc lại tuần tự file vừa | `N_m × Lmem` | `N_m × Lmem` | `1` |
| Đọc tuần tự file lớn lần đầu | `N_L × Lnet` | `N_L × Lnet` | `1` |
| Đọc lại tuần tự file lớn | `N_L × Lnet` | `N_L × Ldisk` | `Ldisk / Lnet` |
| Đọc một block trong file lớn | `Lnet` | `N_L × Lnet` | `N_L` |
| Ghi tuần tự file nhỏ mới | `N_s × Lnet` | `N_s × Lnet` | `1` |
| Ghi tuần tự file lớn mới | `N_L × Lnet` | `N_L × Lnet` | `1` |
| Ghi đè tuần tự file lớn đã tồn tại | `N_L × Lnet` | `2 × N_L × Lnet` | `2` |
| Sửa một block trong file lớn đã tồn tại | `Lnet` | `2 × N_L × Lnet` | `2 × N_L` |

Với lần đọc đầu, chi phí lấy block qua mạng chi phối cả hai hệ. AFS còn ghi cache local, nhưng hệ điều hành có thể giữ các lần ghi đó trong page cache, nên mô hình không cộng thêm một lượt đọc đĩa cho bước này. Khi đọc lại file nhỏ/vừa còn trong RAM, cả hai gần `Lmem` mỗi block. Với file lớn hơn RAM nhưng còn trên đĩa cache AFS, NFS phải lấy lại block từ server trong mô hình của sách, còn AFS đọc local disk. Hai workload ghi file mới tách file nhỏ và file lớn nhưng có cùng chi phí theo mô hình: dữ liệu đều được chuyển đến server.

Khác biệt lớn lộ ra khi chỉ cần một phần file lớn: NFS lấy block được yêu cầu, còn AFS lấy cả file. Khi sửa một block của file lớn đang tồn tại, AFS có thể trả `N_L × Lnet` để lấy file lúc mở rồi thêm `N_L × Lnet` để gửi cả file lúc đóng; NFS chỉ ghi block đó. Bảng giả định thao tác NFS là block-sized và aligned. Với lần ghi đè tuần tự, phép so sánh cũng giả định file không được mở bằng `O_TRUNC`; nếu AFS biết phải bỏ toàn bộ nội dung cũ ngay lúc mở, nó không cần tải phần sắp bị xóa. Khi tạo file mới và ghi tuần tự, cả hai truyền xấp xỉ toàn bộ nội dung; NFS có thể flush sớm khi thiếu bộ nhớ và vẫn phải bảo đảm flush-on-close.

Do đó, “AFS nhanh hơn” hay “NFS nhanh hơn” không có nghĩa nếu chưa nói workload và giả định. Hãy đo kích thước file, phần trăm nội dung được dùng, tỉ lệ mở lại, kiểu đọc/ghi, cache có đủ sức chứa không và số client chia sẻ. Log lớn chỉ append ít byte và database cập nhật ngẫu nhiên là những trường hợp whole-file cache có thể truyền dư thừa đáng kể.

## Vì sao callback giúp AFSv2 scale hơn?

AFSv1 cần gọi `TestAuth` để hỏi server cache còn hợp lệ không; mỗi lần xác thực tiêu thụ CPU và mạng dù đa số câu trả lời là “file chưa đổi”. `Fetch` và `Store` còn gửi cả pathname để server tự đi lần lượt qua cây thư mục. Các phép đo của nhóm AFS chỉ ra server bị tốn nhiều thời gian cho hai việc này; bản đầu phục vụ khoảng 20 client mỗi server trước khi quá tải trong workload được đo.

AFSv2 cấp callback như một lời hứa: client có thể dùng bản cache cho tới khi server báo rằng đối tượng đã đổi. Khi client đọc một pathname, nó lấy và cache directory theo từng thành phần; FID (volume ID, file ID, uniquifier) cho phép request gọi đúng object mà không phải gửi lại tên đầy đủ. Server tốn state để nhớ callback, đổi lại client không cần polling liên tục.

Việc thêm state có giá. Server restart mất callback table trong RAM; client reconnect phải xem cache là chưa được xác thực và hỏi lại. Client mất mạng có thể bỏ lỡ callback break; phục hồi phải kiểm tra server và cache state. AFS cân bằng workload bằng volume có thể chuyển giữa server; server dùng thread thay vì một process riêng cho từng client. Trong phép đo lịch sử của sách, bản mới hỗ trợ khoảng 50 client mỗi server so với khoảng 20 trước đó. Đây là kết quả của hệ thống và workload nghiên cứu, không phải cam kết về sức chứa của server hiện đại.

## Giới hạn khi nhiều writer cùng làm việc

Trace ở trên thể hiện lựa chọn của AFS cổ điển: khi file đã sửa được đóng, client gửi cả phiên bản lên server; nếu nhiều client cùng sửa, bản của client đóng sau cùng sẽ thắng. Callback chỉ báo rằng một bản cache đã cũ — nó không merge nội dung, khóa file hay giải quyết xung đột. Ứng dụng cần giữ cả hai lần sửa phải tự phối hợp hoặc phát hiện xung đột.

## AFS cổ điển và NFS hiện đại

So sánh trong sách đặt AFSv2 cạnh NFSv2: một bên whole-file cache + server callbacks, bên kia request theo file handle + kiểm tra thuộc tính. Đừng áp nguyên đối lập lịch sử đó cho mọi bản hiện đại. NFSv4.1 có client state, lease và recallable delegation; khi có xung đột, server có thể thu hồi quyền delegated bằng callback. RFC cũng nói NFSv4.1 không cung cấp distributed cache coherence tổng quát; nó định nghĩa một số bảo đảm giới hạn để caching phối hợp được với lock và share reservation ([RFC 8881 §10](https://www.rfc-editor.org/rfc/rfc8881.html#section-10)).

Điều nên mang theo từ AFS không phải “AFS luôn nhất quán hơn NFS”, mà là cách đặt câu hỏi: ai giữ cache, ai biết cache đã cũ, message nào báo thay đổi, server restart thì phục hồi state ra sao, và workload nào làm chi phí cache đáng giá?

## Tóm tắt

- AFS tổ chức file trong namespace và volume có thể định vị trên server.
- Client cache mạnh để giảm network round trip.
- Callback báo cache không còn hợp lệ khi dữ liệu đổi.
- Callback/lease failure cần validation và phục hồi.
- Cache toàn file giúp đọc lặp nhanh nhưng ghi/đọc một phần file lớn có thể tốn băng thông dư thừa.
- Close-to-open là consistency model, không thay thế lock/transaction khi ghi đồng thời.
- Chọn AFS-style whole-file cache hay NFS-style block I/O theo workload; đo pattern thật trước khi chọn.
- Network filesystem có consistency/failure semantics khác local FS.
- Khi phân tích AFS, lần theo cache từng client, callback, close và thứ tự lịch riêng rẽ.

## Tự kiểm tra

**Callback cache nghĩa client luôn thấy update tức thì?** Không; mất message/partition và protocol recovery cần xét.

**AFS cache mạnh hơn nghĩa server không cần quản lý quyền?** Không; authentication/authorization vẫn thiết yếu.

**NFS/AFS ứng xử như RAM shared?** Không; latency, cache và failure mạng tạo semantics khác.

**C2 đã mở file `A`; C1 close phiên bản `B` trong lúc handle của C2 vẫn mở. Lần đọc tiếp theo qua handle đó trả về gì?** Theo mô hình trong chương và simulator, nó có thể vẫn trả `A`: callback đánh dấu cache cũ nhưng không đổi dữ liệu của handle đang mở. Sau khi đóng hết handle cũ, lần mở sau phải lấy `B`.

**Trong mô hình §49.7, vì sao sửa một block trong file lớn có thể tốn hơn ghi cả file tuần tự?** Với một block aligned, NFS truyền gần một block. AFS phải lấy cả file khi mở rồi gửi cả file lúc đóng, xấp xỉ `2 × N_L × Lnet`; kết quả đổi nếu file được mở với `O_TRUNC`, cache đã nóng hoặc workload/triển khai khác giả định của mô hình.

## Tài liệu đối chiếu và đọc tiếp

- OSTEP v0.90, chương 49 §§49.5–49.9, Figure 49.3–49.4 và Homework (PDF trang 596–604 trong bản được cung cấp).
- [README của bài tập AFS](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/dist-afs/README.md) — cú pháp workload/schedule và cách đọc cache/reference count.
- [Mã simulator afs.py](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/dist-afs/afs.py) — state transition của valid, dirty và reference count; đây là mô hình dạy học.
- Container network tạo interface/bridge/NAT riêng; xem bài sau để liên hệ namespace với kết nối service.

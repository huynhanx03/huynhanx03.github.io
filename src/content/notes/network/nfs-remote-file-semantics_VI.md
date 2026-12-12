---
title: "NFS: filesystem từ xa và cache consistency"
category: "Network"
tags: ["network", "nfs", "distributed filesystem"]
description: "Hiểu client/server NFS, remote procedure, file handle và những khác biệt consistency so với ổ cục bộ."
updated: 2026-10-28
translationKey: "network/nfs-remote-file-semantics"
---

NFS cho phép client truy cập file trên server qua giao diện gần với filesystem local. Kernel client chuyển thao tác thành request qua mạng; server kiểm tra handle/quyền, truy cập filesystem thật và trả kết quả. Mạng thêm latency, timeout, retry và lỗi server vào semantics.

## File handle và protocol

NFS dùng file handle opaque để server/client định danh đối tượng export; client không nhất thiết gửi pathname tuyệt đối cho mỗi thao tác. Mount negotiation xác định export, protocol version và option. NFSv3 thường dựa nhiều vào stateless request model; NFSv4 thêm stateful features/lease, locking và compound operations.

Mô hình NFSv2 kinh điển làm rõ vì sao stateless giúp server phục hồi nhanh: mỗi request mang đủ file handle, offset, count và dữ liệu cần thiết, nên server không phải giữ file descriptor/current offset cho từng client. Handle thường kết hợp định danh volume, inode và generation để handle cũ không vô tình truy cập inode mới được cấp lại. Client vẫn giữ FD và file offset cục bộ, rồi biến thao tác POSIX thành request độc lập.

### Stateless: server không giữ trạng thái mở riêng cho từng client

Hãy tưởng tượng một protocol khác gửi `OPEN("foo")` lên server rồi nhận về descriptor `7`. Nếu server lưu ánh xạ `7 → foo` cùng vị trí đọc, lần `READ(7)` tiếp theo phụ thuộc vào bảng trong RAM server. Server crash làm mất bảng đó; sau khi khởi động, nó không biết `7` chỉ file nào nếu client và server không chạy thêm một bước phục hồi. Nếu client crash mà chưa gửi `CLOSE`, server còn phải tìm cách thu hồi descriptor bị bỏ lại.

NFSv2 đặt phần trạng thái cần cho lần đọc ở client: client giữ `fd → (file handle, offset)`, còn mỗi request gửi handle, offset và số byte. Server có thể đọc từ file và trả dữ liệu mà không phải nhớ descriptor đang mở của client:

```text
Trước crash: client giữ fd 7 → (handle H, offset 4096)
Request:     READ(H, offset=4096, count=4096)
Server crash rồi khởi động lại
Request sau: READ(H, offset=8192, count=4096)
```

Nếu client còn sống và giữ mapping cục bộ, request sau vẫn tự mô tả; server không cần dựng lại bảng open-file theo từng client. Khi client crash, server cũng không bị bỏ lại một descriptor từ xa cần đóng. Đây là lợi ích về **protocol state**, không có nghĩa server không giữ trạng thái bền vững của filesystem, hay client không cần xử lý request mất response. Nó cũng không bảo vệ dirty data còn nằm trong cache của client; retry và durability là các vấn đề riêng được giải thích bên dưới.

## Cache consistency

Client cache file attributes/data để giảm round trip. Client khác có thể sửa file, nên cache visibility không giống RAM shared variable tức thì. Attribute cache timeout, close-to-open behavior và protocol version/configuration ảnh hưởng thời điểm thấy cập nhật.

Trong mô hình close-to-open, client đẩy dirty data lên server khi file được đóng; client khác mở lại sau đó có thể thấy update. Để tránh dùng cache cũ, client kiểm tra attributes như thời điểm sửa file; attribute cache giảm số `GETATTR` round-trip nhưng tạo một khoảng ngắn có thể trả bản stale. Vì vậy “đã close” và “client khác thấy ngay” còn phụ thuộc version, cache timeout và cấu hình.

Flush-on-close còn có thể ghi thừa. Giả sử một ứng dụng tạo file tạm trên mount NFS, ghi kết quả trung gian rồi đóng và xóa file. Theo chính sách này, nội dung có thể phải đi qua mạng và được ghi ở server trước khi thao tác xóa tới đó, dù client khác chưa từng cần đọc file. Giữ file tạm trong cache client tới khi biết nó sẽ bị xóa có thể tránh các lượt ghi đó, nhưng đây là một tối ưu của implementation chứ không phải điều ứng dụng được phép giả định. Consistency policy vì thế ảnh hưởng cả phiên bản người đọc nhìn thấy lẫn lượng I/O phải trả.

Ứng dụng cần phối hợp nếu nhiều client ghi đồng thời cùng file. NFS locking/lease không biến ứng dụng thành transaction database.

## Failure và retry

Server restart hoặc network partition khiến request timeout. Client có thể retry; thao tác idempotent dễ phục hồi hơn. Một thao tác ghi có thể tới server nhưng response bị mất, khiến client không biết kết quả đã commit chưa. “Hard/soft mount” có semantics/risks khác nhau; chọn theo yêu cầu thay vì tắt retry để né treo.

WRITE có thể retry an toàn hơn khi request ghi cùng bytes vào cùng offset; lặp phép “ghi giá trị” có cùng hiệu ứng, còn lặp thao tác tương đối như “tăng counter” thì không. Tạo directory là ví dụ khó: request đầu đã thành công nhưng reply mất, lần retry có thể trả “đã tồn tại”, khiến client khó phân biệt trạng thái cuối. Server NFSv2 vì thế phải xác định rõ điểm bền vững trước khi trả thành công cho WRITE; nếu ACK khi data chỉ ở RAM rồi server crash, client tưởng đã ghi xong nhưng server mất update.

## Bảo mật và vận hành

Export policy, cách ánh xạ UID/GID và kiểu xác thực RPC cùng quyết định ai được truy cập file. Chúng là các lớp khác nhau: danh sách client được phép mount không tự chứng minh danh tính của từng user, còn xác thực user cũng không bỏ qua quyền mà server đặt trên file.

### UID do client gửi có phải bằng chứng danh tính không?

Với `AUTH_SYS`, client đặt tên máy, UID, GID và các group phụ vào credential của mỗi RPC. Server dùng các số đó để kiểm tra quyền file, nhưng credential này không có chữ ký mật mã chứng minh người gửi thật sự là user có UID ấy. Mô hình chỉ đáng tin khi client và mạng nằm trong miền quản trị tin cậy. Vì thế, root trên một client được tin cậy có thể giả làm một UID khác nếu server chấp nhận `AUTH_SYS` từ client đó.

`root_squash` không biến `AUTH_SYS` thành xác thực mật mã. Trên Linux NFS server, nó ánh xạ UID/GID 0 từ client thành user vô danh; nó không tự ánh xạ các UID/GID nhạy cảm khác. `no_root_squash` bỏ ánh xạ này và có thể trao quyền root của client lên file server. Export allowlist, ánh xạ ID và quyền file vẫn cần được xét riêng.

RPCSEC_GSS với Kerberos đưa danh tính principal vào lớp xác thực RPC; mức bảo vệ còn tùy security flavor được mount và export chấp nhận:

| Flavor | Bảo vệ chính |
| --- | --- |
| `krb5` | Xác thực principal; không mã hóa nội dung file trên đường truyền. |
| `krb5i` | Xác thực cùng kiểm tra tính toàn vẹn thông điệp RPC. |
| `krb5p` | Bảo vệ riêng tư nội dung RPC, thường bằng mã hóa, đồng thời giữ xác thực và toàn vẹn. |

NFSv4.1 yêu cầu client/server hỗ trợ RPCSEC_GSS, nhưng hỗ trợ không có nghĩa mọi mount đều đang dùng nó. Hãy phân biệt kiểu xác thực RPC thực tế với bảo vệ ở tầng transport; mã hóa transport không tự đổi một UID `AUTH_SYS` thành danh tính user đã được Kerberos xác thực. Server vẫn phải áp dụng export policy và quyền file sau khi xác thực.

RFC 5531 mô tả `AUTH_SYS` là thông tin UID/GID do client cung cấp, không tự bảo đảm an toàn nếu thiếu bảo vệ bên ngoài. Trên Linux, các flavor `sys`, `krb5`, `krb5i`, `krb5p` và các tùy chọn `root_squash`/`no_root_squash` có ngữ nghĩa riêng; đừng suy mức bảo vệ chỉ từ việc mount thành công. Theo dõi latency, retransmission, server load và mount options.

## Từ API file cục bộ đến request NFS

Ứng dụng vẫn gọi `open`, `read`, `write`, nhưng client NFS giữ file descriptor và vị trí đọc cục bộ. Server không cần giữ một descriptor tương ứng cho mỗi client. Khi mở `/foo`, client có thể gửi `LOOKUP` với handle thư mục gốc và tên `foo`; server trả file handle cùng thuộc tính. Khi đọc, client gửi handle, offset và số byte. Vì request tự mang đủ thông tin để thực hiện, server có thể khởi động lại mà không phải dựng lại bảng descriptor đang mở của từng client.

```text
Ứng dụng: read(fd, buffer, 4 KiB)
  → client tra fd → file handle + offset hiện tại
  → READ(file handle, offset, count)
  → server tra volume/inode → đọc cache hoặc đĩa
  → trả dữ liệu
  → client chép vào buffer và tăng offset
```

Một pathname nhiều thành phần có thể cần nhiều lần `LOOKUP`, từng thư mục một. File handle NFSv2 thường gồm định danh filesystem/volume, inode và generation number. Generation giúp phân biệt inode cũ với inode mới được tái sử dụng, tránh một handle lưu lâu vô tình trỏ sang file khác.

| Thủ tục NFSv2 | Request chính | Response khi thành công |
| --- | --- | --- |
| `GETATTR` | File handle | Thuộc tính hiện tại của file |
| `SETATTR` | File handle, các thuộc tính cần đổi | Thuộc tính của file sau khi đổi |
| `LOOKUP` | Handle thư mục, tên entry | File handle và thuộc tính của entry |
| `READ` | File handle, offset, số byte cần đọc | Thuộc tính sau lần đọc và tối đa số byte yêu cầu |
| `WRITE` | File handle, offset, dữ liệu | Thuộc tính sau lần ghi; phản hồi thành công đồng nghĩa dữ liệu đã tới stable storage theo hợp đồng NFSv2 |
| `CREATE` | Handle thư mục, tên, thuộc tính ban đầu | File handle và thuộc tính của file mới |
| `REMOVE` | Handle thư mục, tên entry | Trạng thái thành công hoặc lỗi |
| `MKDIR` | Handle thư mục, tên, thuộc tính ban đầu | File handle và thuộc tính của thư mục mới |
| `RMDIR` | Handle thư mục, tên thư mục rỗng | Trạng thái thành công hoặc lỗi |
| `READDIR` | Handle thư mục, cookie, giới hạn byte | Các entry, cookie để đọc tiếp và cờ báo đã hết danh sách |

Đây là mười thao tác được chọn trong hình minh họa của sách, không phải toàn bộ thủ tục NFSv2. RFC 1094 còn định nghĩa `READLINK`, `RENAME`, `LINK`, `SYMLINK` và `STATFS`, cùng một số thủ tục kiểm tra hoặc dành cho phiên bản sau. `ROOT` đã lỗi thời: mount protocol `MNT` trả file handle gốc. Hình gom request/response để dạy luồng cơ bản; bảng trên ghi rõ kết quả thành công theo đặc tả. Ví dụ, `SETATTR` trả thuộc tính mới, còn `READDIR` trả cookie cho lần đọc kế tiếp chứ không chỉ trả tên file.

Đây là mô hình kinh điển NFSv2 trong sách. NFSv3 vẫn hướng tới server không trạng thái nhưng thêm các thao tác như `COMMIT`; NFSv4 có `OPEN`, lock, lease, session và callback/delegation nên phải khôi phục state rõ ràng hơn. Xem bài [RPC, mount và khác biệt giữa NFSv3 với v4](/vi/notes/network/nfs-rpc-mount-and-v4/) để nối với cách tìm dịch vụ, mount và cấu hình firewall.

## Retry an toàn phụ thuộc vào tác dụng của thao tác

Sau khi gửi request, client có thể không nhận reply vì request bị rơi, server đang tắt, hoặc reply bị rơi sau khi server đã làm xong. Ba trường hợp đó trông giống nhau ở phía client; vì thế timeout không cho biết thao tác đã chạy chưa. Mô hình NFSv2 giải quyết phần lớn trường hợp bằng request có thể gửi lại an toàn:

| Request | Lặp lại có cùng hiệu ứng không? | Lý do |
| --- | --- | --- |
| `LOOKUP`, `READ` | Thường có | Chỉ đọc trạng thái |
| `WRITE(handle, offset, bytes)` | Có nếu cùng dữ liệu, cùng offset | Ghi đè đúng cùng vùng; không cộng thêm một lần nữa |
| `MKDIR(name)` | Không hoàn toàn | Lần đầu có thể tạo thành công nhưng reply mất; retry thấy “đã tồn tại” |
| “Tăng counter lên 1” | Không | Mỗi lần chạy làm thay đổi thêm một đơn vị |

Idempotent nghĩa là chạy cùng thao tác một hay nhiều lần dẫn tới cùng trạng thái cuối. Nó không đồng nghĩa request chỉ được gửi một lần, cũng không biến mọi protocol thành exactly-once. Với thao tác không idempotent, ứng dụng cần request ID, quy tắc deduplication hoặc cách tra kết quả đã commit.

Ví dụ, client gửi `WRITE` rồi mất kết nối. Server có thể đã ghi xong nhưng reply chưa về; retry cùng bytes tại cùng offset để lại nội dung như một lần ghi. Ngược lại, nếu RPC thực hiện “trừ tiền 100” và server đã trừ nhưng reply mất, retry tùy tiện có thể trừ hai lần. Đây là lý do cần phân biệt retry ở tầng file với retry một nghiệp vụ có tác dụng phụ.

## Cache làm hai client nhìn thấy dữ liệu khác thời điểm

Giả sử server ban đầu giữ `F[v1]`. Client C1 đọc và cache bản đó. C2 ghi `F[v2]`, nhưng còn giữ dirty data ở cache. Trong lúc này, C3 có thể đọc bản cũ từ server. Khi C2 đóng file, mô hình close-to-open/flush-on-close đẩy dirty data lên server để lần mở sau có cơ hội lấy `F[v2]`.

C1 vẫn còn `F[v1]` trong cache. Client có thể dùng attribute cache để giảm `GETATTR`; nếu metadata chưa hết hạn, nó chưa biết file trên server đã đổi. Khi kiểm tra lại và thấy thời điểm sửa mới hơn, client loại cache cũ và đọc lại. Vì vậy cần tách hai câu hỏi:

- **Update visibility:** khi nào write ở client được gửi lên server?
- **Cache freshness:** khi nào client khác nhận ra bản server đã đổi và bỏ bản cache cũ?

Trong NFSv2 cổ điển, close-to-open cùng kiểm tra thuộc tính là cách thực dụng, không phải coherence tức thời như shared memory. Chi tiết thực tế phụ thuộc phiên bản, client/server và cấu hình cache. Nếu nhiều client sửa đồng thời, close-to-open không cung cấp transaction hay xử lý xung đột cho ứng dụng.

## Server trả thành công ở thời điểm nào?

Client có thể buffer write trước khi gửi; server cũng có cache đọc. Nhưng trong mô hình NFSv2 của sách, server chỉ được báo thành công cho `WRITE` sau khi dữ liệu đã tới stable storage. Nếu server trả success khi dữ liệu chỉ còn trong RAM rồi crash, client sẽ bỏ bản gửi lại trong khi file trên server giữ một khối cũ.

```text
WRITE A → server ghi bền vững → trả success
WRITE B → server chỉ giữ trong RAM → trả success
server crash: B biến mất
WRITE C → server ghi bền vững → trả success
```

Kết quả có thể là `A + khối cũ + C`, dù client nhận success cho cả ba request. Stable storage có thể là đĩa hoặc bộ nhớ được bảo vệ, nhưng tên gọi “bộ nhớ an toàn” chưa đủ. Theo định nghĩa trong RFC 1813, nó phải giữ dữ liệu qua mất điện lặp lại, lỗi phần cứng khác với chính thiết bị lưu trữ, và nhiều lần hệ điều hành crash rồi khởi động lại. Vì thế, một write cache chỉ nằm trong RAM thông thường không được tính là stable storage. RFC cho phép một số thiết kế như cache có pin hoặc UPS kèm phần mềm phục hồi, miễn là chúng đáp ứng hợp đồng đó.

### Vì sao NFSv3 có `WRITE` rồi `COMMIT`?

NFSv2 buộc server làm bền từng `WRITE` trước khi trả thành công. Cách này cho client biết lúc nào có thể bỏ buffer đã gửi, nhưng chờ thiết bị lưu trữ xác nhận sau mỗi write có thể chặn throughput. Sách nêu hai hướng ở server: ghi vào bộ nhớ được bảo vệ bằng pin để trả lời nhanh mà chưa cần ghi đĩa ngay, và dùng filesystem được thiết kế để ghi đĩa nhanh khi cần. NFSv3 đưa ra một cơ chế ở protocol để client và server phối hợp ghi bất đồng bộ an toàn hơn: `WRITE` có mức ổn định và `COMMIT`.

| Mức `committed` server trả về | Điều client có thể kết luận |
| --- | --- |
| `FILE_SYNC` | Dữ liệu cùng metadata liên quan đã tới stable storage. |
| `DATA_SYNC` | Dữ liệu và đủ metadata để tìm lại dữ liệu đã tới stable storage. |
| `UNSTABLE` | Server có thể đã ghi none, một phần hoặc toàn bộ; client chưa được coi buffer là bền vững. |

Client có thể gửi `WRITE(..., stable=UNSTABLE)`. Nếu server trả `committed=UNSTABLE`, client giữ buffer ở trạng thái “đã gửi nhưng chưa commit”, rồi sau đó gọi `COMMIT` cho một vùng file hoặc toàn file. Server phải flush dữ liệu và metadata liên quan tới stable storage trước khi trả thành công cho `COMMIT`. Nếu mọi dữ liệu trong vùng cần commit đã được xác nhận ở mức `DATA_SYNC` hoặc `FILE_SYNC`, `COMMIT` có thể không còn gì phải flush.

Ví dụ, client ghi lần lượt các block A, B, C vào cùng file. Với NFSv2, mỗi lần ghi được xác nhận sau khi dữ liệu tương ứng bền vững. Với NFSv3, client có thể gửi ba write ở mức `UNSTABLE`, rồi commit vùng đó một lần. Server có thể gom công việc trước khi flush, nhưng protocol không bắt buộc server phải làm vậy. Cách này tạo cơ hội giảm số lần phải chờ flush đồng bộ; số RPC không nhất thiết giảm, và hiệu quả tùy client, server cùng storage. `WRITE` trả `NFS_OK` nhưng `committed=UNSTABLE` chưa có nghĩa dữ liệu đã bền.

Response còn có write verifier. Client so verifier nhận từ `WRITE` với verifier của `COMMIT`. Nếu chúng khác nhau, server có thể đã khởi động lại giữa hai thao tác và làm mất dữ liệu chưa commit; client phải gửi lại các buffer chưa bền rồi commit lại. Nếu verifier giữ nguyên và `COMMIT` thành công, client có thể giải phóng các buffer ấy. Cơ chế này khôi phục dữ liệu đã ghi vào file; nó không tự chạy lại một nghiệp vụ ứng dụng không idempotent.

NFSv4.1 cũng giữ các mức `UNSTABLE4`, `DATA_SYNC4`, `FILE_SYNC4` và thao tác `COMMIT`; chi tiết field khác phiên bản. Xem [bài RPC, mount và các phiên bản NFS](/vi/notes/network/nfs-rpc-mount-and-v4/) để nối semantics ghi với cách tìm dịch vụ và cấu hình client/server.

## Tài liệu đối chiếu

- [RFC 1094: đặc tả NFSv2](https://www.rfc-editor.org/rfc/rfc1094.html) mô tả mục tiêu stateless và yêu cầu dữ liệu `WRITE` ở stable storage khi trả kết quả.
- [RFC 1813: đặc tả NFSv3](https://www.rfc-editor.org/rfc/rfc1813.html) ghi rõ mô hình server không trạng thái cùng thao tác ổn định dữ liệu.
- [RFC 1813 §§3.3.7, 3.3.21, 4.8 và 4.12](https://www.rfc-editor.org/rfc/rfc1813.html) định nghĩa `WRITE`/`COMMIT`, write verifier, stable storage và các trạng thái buffer phía client.
- [RFC 8881: đặc tả NFSv4.1](https://www.rfc-editor.org/rfc/rfc8881.html) mô tả state, session, delegation, callback và các mức ổn định của `WRITE`/`COMMIT`.
- [RFC 5531: RPC authentication](https://www.rfc-editor.org/rfc/rfc5531.html) định nghĩa các trường `AUTH_SYS` và cảnh báo flavor này tự nó không bảo đảm an toàn.
- [Linux `exports(5)`](https://man7.org/linux/man-pages/man5/exports.5.html) mô tả `sec=sys`, `krb5`/`krb5i`/`krb5p`, `root_squash` và `no_root_squash`; đây là hành vi của Linux NFS server.

## Tóm tắt

- NFS đưa file operation qua RPC/network tới server.
- NFSv3/v4 khác về state, lease, locking và protocol features.
- Cache cải thiện hiệu năng nhưng consistency phụ thuộc protocol/config.
- Timeout tạo trạng thái không rõ; retry cần xét idempotency.
- NFSv3/v4.1 có thể báo `UNSTABLE`; client chỉ được bỏ buffer sau `COMMIT` hoặc xác nhận mức bền vững cao hơn.
- Export/authentication options quyết định bảo mật, không chỉ mount thành công.

## Tự kiểm tra

**Ứng dụng tạo file tạm trên NFS, ghi, đóng rồi xóa; có thể mặc định dữ liệu chưa từng tới server không?** Không. Flush-on-close có thể đẩy dữ liệu lên trước khi xóa; giữ file trong cache tới lúc xóa chỉ là một tối ưu có thể có.

**NFS mount được nghĩa ghi đã bền vững?** Không; cần semantics sync/durability cụ thể.

**Hai client cùng ghi file có transaction isolation?** Không tự động.

**Timeout chứng minh write chưa tới server?** Không; server có thể đã xử lý và response bị mất.

**NFSv3 trả `NFS_OK` và `committed=UNSTABLE` thì client được bỏ buffer chưa?** Chưa. Client phải giữ dữ liệu tới khi `COMMIT` thành công hoặc một `WRITE` được xác nhận ở mức `DATA_SYNC`/`FILE_SYNC`. Nếu verifier đổi, cần gửi lại dữ liệu chưa commit.

**Một RPC báo UID 1001 có chứng minh người gửi là Alice trên máy khác không?** Không nếu chỉ dùng `AUTH_SYS`; server đang nhận UID do client khai báo. Muốn xác thực principal bằng Kerberos, RPC phải dùng flavor RPCSEC_GSS tương ứng và server phải cho phép flavor đó.

## Đọc tiếp

AFS dùng cache callback và volume/location architecture khác để scale namespace toàn tổ chức.

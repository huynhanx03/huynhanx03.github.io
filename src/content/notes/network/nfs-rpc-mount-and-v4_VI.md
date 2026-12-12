---
title: "NFS: RPC, mount và khác biệt giữa v3 với v4"
category: "Network"
tags: ["network", "nfs", "linux"]
description: "Theo dấu một thao tác file qua NFS, RPC, service discovery, namespace, trạng thái phiên và cơ chế bảo mật."
updated: 2026-10-29
translationKey: "network/nfs-rpc-mount-and-v4"
---

NFS cho phép chương trình dùng giao diện filesystem quen thuộc để làm việc với file nằm trên máy khác. Nhưng một lệnh đọc file lúc này phải đi qua client NFS, mạng và server; độ trễ, mất kết nối, cache và trạng thái server đều có thể làm kết quả khác với đĩa cục bộ.

Bài này theo đường đi của một thao tác từ ứng dụng tới server, rồi giải thích vì sao NFSv3 và NFSv4 cần những cơ chế mạng khác nhau. Mô hình request NFSv2 trong OSTEP, tính nhất quán cache, ghi bền vững và kết quả không chắc chắn sau timeout được đào sâu trong [NFS và ngữ nghĩa của file từ xa](/vi/notes/network/nfs-remote-file-semantics/).

## Theo một thao tác từ chương trình tới server

Giả sử chương trình đọc **/mnt/shared/report.txt**.

1. Chương trình gọi **open** hoặc **read**. Kernel tra mount table và thấy **/mnt/shared** là điểm mount NFS.
2. VFS chuyển thao tác sang NFS client trong kernel. File descriptor mà chương trình nhận vẫn là descriptor cục bộ; nó không phải một socket hay “file descriptor ở server”.
3. NFS client biến đường dẫn thành các thao tác giao thức. Tùy phiên bản, client dùng file handle đã biết và có thể gửi **LOOKUP**, **GETATTR**, **OPEN** hoặc **READ**.
4. Các thao tác được đóng thành RPC, mã hóa dữ liệu theo XDR, rồi gửi qua transport đã thương lượng — thường là TCP trong các cấu hình Linux hiện nay.
5. Server kiểm tra export, security flavor, danh tính và quyền trên từng thao tác; sau đó chuyển yêu cầu vào filesystem cục bộ.
6. Phản hồi quay về client. Kernel có thể trả dữ liệu từ cache hoặc gửi yêu cầu mới; ứng dụng chỉ nhận kết quả của lời gọi file API.

Đường đi này giúp ta chia lỗi theo ranh giới. Nếu mount chưa hình thành, hãy kiểm tra service discovery và export. Nếu mount đã có nhưng **open** bị từ chối, kiểm tra namespace, security flavor và quyền. Nếu thao tác bị treo, kiểm tra request/response, timeout, đường mạng và chính sách retry.

## RPC là phong bì của lời gọi từ xa

ONC RPC mô tả cách một client gọi một procedure ở server. Phần đầu message xác định lời gọi hay phản hồi, transaction ID để ghép phản hồi với request, RPC program, version, procedure và thông tin xác thực. Payload của NFS được mô tả bằng XDR; XDR quy định cách biểu diễn kiểu số, chuỗi, mảng và cấu trúc để máy khác kiến trúc vẫn giải mã được.

RPC không biến mạng thành một lời gọi hàm cục bộ. TCP cung cấp một luồng byte có thứ tự, không giữ ranh giới message của ứng dụng. Khi dùng RPC trên TCP, record marking phân biệt các RPC record; một record có thể gồm nhiều fragment. Không thể suy ra “một RPC bằng một TCP segment” hay “một lần **read** bằng một packet”.

Timeout cũng không nói chắc server chưa chạy thao tác. Request có thể tới server, thao tác có thể hoàn tất, nhưng phản hồi bị mất. Client khi đó phải quyết định chờ, retry hay báo lỗi. RPC transaction ID giúp nhận diện request/reply; cách xử lý request lặp và mức bảo đảm thực thi phụ thuộc giao thức phía trên cùng trạng thái phiên. Vì vậy ứng dụng không nên mặc định mọi thao tác mạng có thể retry vô điều kiện.

Trong ví dụ, nếu NFS client gửi **READ** rồi mất phản hồi, một lần gửi lại là cùng ý định đọc dữ liệu nhưng vẫn tốn thêm một lượt mạng. Với thao tác thay đổi file, client còn phải phân biệt “server chưa làm” với “server đã làm nhưng reply thất lạc”. Bài về [ngữ nghĩa file từ xa](/vi/notes/network/nfs-remote-file-semantics/) theo sâu hơn cách NFS xử lý retry, cache và ghi bền vững.

## NFSv3: file handle và các dịch vụ có thể tách cổng

NFSv3 thường được triển khai trên ONC RPC. File handle là định danh opaque do server cấp để client nhắc tới một đối tượng filesystem; client không nên tự giải mã nó thành đường dẫn nội bộ.

Khi mount một export, client v3 thường dùng **MOUNT protocol** để xin file handle ban đầu. Sau đó client gọi các procedure NFS như **LOOKUP**, **READ**, **WRITE** hoặc **GETATTR**. Vì tên đường dẫn gồm nhiều thành phần, client có thể phải lần lượt tra từng thành phần từ directory file handle trước đó. NFSv3 trả thuộc tính cùng nhiều kết quả thao tác để giảm các lượt hỏi riêng.

Client cần biết RPC service nằm ở địa chỉ nào. **rpcbind** thường nghe ở cổng 111 và ánh xạ program/version/transport tới địa chỉ dịch vụ. Dịch vụ NFS thường dùng cổng 2049, nhưng mount daemon, lock manager hoặc dịch vụ trạng thái có thể dùng cổng khác; một số triển khai cấp cổng phụ động. Cổng cụ thể phải được xác minh trên server, không nên suy từ một cấu hình mẫu.

NFSv3 được thiết kế để server không cần giữ trạng thái OPEN/CLOSE cho từng client như NFSv4. Điều đó giúp server dễ phục hồi sau restart, nhưng không có nghĩa “server không có trạng thái”: file và metadata vẫn nằm trên storage; locking có thể dựa vào Network Lock Manager và cơ chế giám sát riêng; server cũng có thể giữ cache hoặc trạng thái không thiết yếu. Phần ghi **UNSTABLE**, **DATA_SYNC**, **FILE_SYNC** và **COMMIT** thuộc về độ bền dữ liệu, xem bài [NFS và ngữ nghĩa của file từ xa](/vi/notes/network/nfs-remote-file-semantics/).

### Lần theo service discovery của NFSv3

Một mount có thể cần nhiều bước, tùy cấu hình client và server:

1. Client hỏi rpcbind để tìm địa chỉ transport của RPC program cần dùng.
2. Client gọi mount daemon để yêu cầu mount export và nhận file handle gốc.
3. Client gọi NFS service bằng file handle đó để tra tên và làm việc với file.
4. Nếu ứng dụng cần file locking, client/server còn có thể cần các dịch vụ lock hoặc status riêng.

Do đó “ping được server” hoặc “mở được cổng 2049” chưa chứng minh toàn bộ mount hoạt động. Nếu firewall chặn cổng 111 hay một cổng phụ động, bước discovery hoặc mount có thể thất bại dù địa chỉ server vẫn tới được.

## NFSv4: namespace và COMPOUND

NFSv4 đưa mount, locking và thương lượng bảo mật vào giao thức NFS. Client không dùng một MOUNT protocol riêng để lấy file handle gốc. Thay vào đó, server trình bày các export trong một **pseudo-filesystem** chung; client bắt đầu từ root của namespace đó rồi đi qua các directory bằng **LOOKUP**. Vì thế đường dẫn **server:/shared** là tên trong namespace server công bố, không nhất thiết trùng với đường dẫn tuyệt đối như **/srv/exports/shared** trên server.

NFSv4 có hai RPC procedure chính: **NULL** để kiểm tra dịch vụ và **COMPOUND** để gửi một chuỗi operation. Một yêu cầu khái niệm có thể đặt file handle hiện tại ở server root, lookup **shared**, lookup **report.txt**, lấy thuộc tính rồi đọc nội dung. Gộp nhiều operation giúp giảm round-trip so với gửi riêng từng RPC, nhưng server xử lý tuần tự trong COMPOUND và trả kết quả tới operation đầu tiên thất bại; phần sau không được xem như đã chạy.

NFSv4 thường dùng TCP 2049, nên cấu hình firewall cơ bản thường đơn giản hơn NFSv3. Tuy nhiên, “NFSv4 chỉ cần mở một cổng trong mọi cấu hình” là kết luận quá rộng: cần tính tới phiên bản minor, callback, security, transport và cách triển khai.

### Vì sao v4.0 và v4.1 khác nhau với firewall?

NFSv4.0 có callback từ server về client cho một số chức năng, chẳng hạn thu hồi delegation. Nếu dùng chức năng này, server phải có đường gọi ngược tới client; NAT, firewall hoặc nhiều interface có thể làm địa chỉ callback khó xác định.

NFSv4.1 thiết lập backchannel qua kết nối do client tạo tới server. Server gửi callback trên đường hai chiều đã thiết lập, nên không cần mở một kết nối callback mới từ server tới client theo cách v4.0 có thể cần. Điều này giảm một vấn đề firewall, không xóa các yêu cầu về state, bảo mật hay khả năng callback thực sự hoạt động.

## Trạng thái NFSv4 và phục hồi sau restart

Khác với NFSv3, NFSv4 có trạng thái giao thức cho client, OPEN và lock. Server cấp **stateid** để client gắn thao tác vào trạng thái tương ứng; lease giúp server biết client còn hoạt động. Các thao tác tiếp tục dùng trạng thái theo cách mà giao thức quy định để gia hạn lease.

Một ví dụ rút gọn:

| Thời điểm | Client và server làm gì? | Vì sao cần bước này? |
| --- | --- | --- |
| Client mới kết nối | Client xác lập danh tính giao thức; với v4.1 tạo session | Server tạo ngữ cảnh để nhận diện client và quản lý request |
| Mở file | Client gửi OPEN, server trả stateid/quyền trạng thái | Thao tác sau có thể tham chiếu trạng thái mở |
| Đọc hoặc ghi | Client gửi operation cùng file handle và stateid phù hợp | Server kiểm tra đúng file và trạng thái |
| Mất kết nối quá lease | Server có thể hết hạn state của client | State cũ không được mặc nhiên xem là còn hiệu lực |
| Server khởi động lại | Client có thể phải reclaim lock/open state trong grace period | Server dựng lại trạng thái được phép phục hồi |
| Server còn trong grace period | Một số request mới, kể cả READ/WRITE trong trường hợp có thể xung đột, có thể nhận NFS4ERR_GRACE | Client chờ rồi retry; server ưu tiên cho chủ sở hữu cũ phục hồi lock |

Đây là mô hình giải thích, không phải mọi hệ điều hành đều log đúng các nhãn hay trình tự giống nhau. Đặc biệt, restart server, client restart và network partition là các tình huống khác nhau; chi tiết khôi phục phụ thuộc minor version và triển khai. Trong grace period, server phải ngăn một lock mới xung đột với lock mà client cũ còn có thể reclaim. Vì vậy một ứng dụng có thể tạm nhận NFS4ERR_GRACE khi đọc, ghi hoặc xin lock; client nên retry có khoảng nghỉ thay vì tạo vòng retry dồn dập. Server được phép xử lý một số thao tác sớm nếu chứng minh chúng không thể xung đột.

NFSv4.1 thêm **session** với slot và sequence để phát hiện request lặp trên channel. RFC yêu cầu xử lý đúng một lần cho COMPOUND/CB_COMPOUND bắt đầu bằng **SEQUENCE/CB_SEQUENCE** trên channel của session đó. Không nên nâng điều đó thành “mọi thao tác file hay mọi chương trình có exactly-once”: bảo đảm sequence/replay thuộc phạm vi request và session được định nghĩa; ứng dụng vẫn phải hiểu timeout và semantics của thao tác.

## Danh tính, quyền và bảo vệ đường truyền

Export policy quyết định client nào được phép tiếp cận cây file. Sau đó quyền trên từng đối tượng và cách ánh xạ danh tính mới quyết định thao tác có được chấp nhận không. Tên **alice** trên hai máy không bảo đảm UID của hai tài khoản giống nhau.

Ví dụ sau export chỉ đọc cho một subnet và vẫn giữ ánh xạ root mặc định:

~~~text
/srv/shared 192.168.1.0/24(ro,sync,root_squash,sec=sys)
~~~

**root_squash** thường ánh xạ request mang UID/GID 0 sang tài khoản anonymous; nó không thay thế việc giới hạn mạng hay kiểm soát các UID nhạy cảm khác. **sec=sys** dựa vào UID/GID do client gửi và không cung cấp bằng chứng mật mã rằng người dùng thật sự sở hữu UID đó.

Các flavor Kerberos có mức bảo vệ khác nhau: **krb5** xác thực người dùng; **krb5i** thêm kiểm tra toàn vẹn; **krb5p** thêm bảo vệ riêng tư cho dữ liệu RPC. Chúng cần Kerberos được cấu hình ở cả hai phía. RPC-with-TLS là một cơ chế bảo vệ transport được Linux NFS hỗ trợ khi kernel, **nfs-utils** và **tlshd** đáp ứng; nó không tự thay thế authorization, export policy hay xác thực user.

## Chẩn đoán theo ranh giới

| Dấu hiệu | Kiểm tra trước | Câu hỏi cần trả lời |
| --- | --- | --- |
| Không tìm thấy dịch vụ khi mount v3 | **rpcinfo -p SERVER**, rpcbind, mountd và firewall | Client có tìm được đúng program, version, transport và port không? |
| Server tới được nhưng export không mount | export table, tên export, MOUNT response; với v4 kiểm tra pseudo-root và đường dẫn namespace | Client đang yêu cầu đúng tên mà server công bố không? |
| Mount thành công nhưng **open** bị từ chối | **sec=**, UID/GID, root squash, export rule và quyền file | Request được xác thực theo flavor nào và ánh xạ thành danh tính nào? |
| Lệnh treo khi server gián đoạn | **nfsstat -m**, mount options, route, packet loss và kernel log | Client đang retry theo hard hay có thể trả lỗi theo soft? |
| NFSv4.0 delegation/callback lỗi | kiểm tra callback path và firewall hai chiều | Server có gọi được client theo địa chỉ mà client quảng bá không? |

Trên client, **findmnt -t nfs**, **nfsstat -m** và log kernel giúp xác nhận phiên bản cùng mount options đang hoạt động. Trên server, **exportfs -v**, **rpcinfo -p** và socket đang listen giúp đối chiếu export với endpoint thực tế. Mỗi lệnh chỉ là một mảnh bằng chứng: hãy thử thao tác file thật bằng đúng user và đường dẫn của ứng dụng.

## Tự kiểm tra

**Một RPC request có tương ứng với một TCP segment không?** Không. RPC là message ở lớp ứng dụng; TCP chia luồng byte theo cách riêng và record marking đóng khung RPC record.

**Vì sao mở được 2049 mà mount NFSv3 vẫn lỗi?** Client có thể còn cần rpcbind, mount daemon hoặc dịch vụ phụ; cũng có thể đang xin sai export hoặc security flavor.

**NFSv3 stateless có nghĩa server không lưu dữ liệu hay không dùng lock?** Không. “Stateless” nói về trạng thái giao thức per-client cần để phục vụ các request file; file vẫn bền trên storage và locking có thể dùng giao thức phụ.

**NFSv4.1 backchannel có nghĩa server chủ động mở kết nối tới client?** Không theo mô hình phổ biến của backchannel v4.1: client thiết lập đường kết nối, server gửi callback qua đường đó.

**Session v4.1 bảo đảm mọi workflow ứng dụng chỉ chạy đúng một lần?** Không. Bảo đảm sequence/replay thuộc phạm vi operation và session được định nghĩa; ứng dụng vẫn phải xử lý timeout và semantics của thao tác.

## Đọc tiếp

- [NFS và ngữ nghĩa của file từ xa](/vi/notes/network/nfs-remote-file-semantics/): cache, stale handle, retry, hard/soft và ghi bền vững.
- [Mount namespace và cgroups của container](/vi/notes/operating-system/container-namespaces-cgroups/): vì sao hai tiến trình có thể nhìn thấy các mount tree khác nhau.
- [Firewall, NAT và connection tracking](/vi/notes/network/firewalls-nat-conntrack/): kiểm tra đường đi và state của kết nối.

## Tài liệu tham khảo

- [RFC 5531: ONC RPC](https://www.rfc-editor.org/rfc/rfc5531.html) và [RFC 4506: XDR](https://www.rfc-editor.org/rfc/rfc4506.html): message RPC, framing và biểu diễn dữ liệu.
- [RFC 1833: Binding Protocols for ONC RPC](https://www.rfc-editor.org/rfc/rfc1833.html): rpcbind và ánh xạ endpoint.
- [RFC 1813: NFSv3](https://www.rfc-editor.org/rfc/rfc1813.html): file handle, procedure, MOUNT, locking và stable write.
- [RFC 8881: NFSv4.1](https://www.rfc-editor.org/rfc/rfc8881.html): COMPOUND, namespace, session, state và backchannel.
- [RFC 2203: RPCSEC_GSS](https://www.rfc-editor.org/rfc/rfc2203.html) và [RFC 9289: RPC-with-TLS](https://www.rfc-editor.org/rfc/rfc9289.html): bảo vệ RPC ở lớp security flavor và transport.
- [nfs(5)](https://man7.org/linux/man-pages/man5/nfs.5.html), [exports(5)](https://man7.org/linux/man-pages/man5/exports.5.html) và [mountd(8)](https://man7.org/linux/man-pages/man8/mountd.8.html): hành vi cụ thể của Linux NFS client/server.

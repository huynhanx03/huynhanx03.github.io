---
title: "Chọn cách truyền và chia sẻ tệp qua mạng"
category: "Network"
tags: ["network", "file transfer", "file sharing", "filesystem"]
description: "Phân biệt gửi bản sao với gắn filesystem từ xa, rồi chọn giao thức theo cách dùng, hệ điều hành và mức độ tin cậy của mạng."
updated: 2026-10-29
translationKey: "network/network-file-transfer-and-sharing"
---

Khi hai máy cần trao đổi tệp, trước hết hãy hỏi: máy nhận cần **một bản sao**, hay cần **truy cập một thư mục từ xa như filesystem đang gắn trên máy mình**? Hai nhu cầu này trông giống nhau khi mở tệp, nhưng khác về kết nối, cache, lỗi và quyền ghi.

| Nhu cầu | Cách thường dùng | Điều cần cân nhắc |
| --- | --- | --- |
| Gửi hoặc lấy một vài tệp | SCP hoặc SFTP qua SSH | Thích hợp cho thao tác trực tiếp; quyền và xác thực vẫn do máy chủ quyết định. |
| Chuyển cây thư mục lặp lại hoặc đồng bộ theo đợt | `rsync`, thường chạy qua SSH | Có thể chỉ gửi phần thay đổi; kiểm tra đường dẫn và chạy thử trước khi dùng tùy chọn xóa. |
| Chia sẻ thư mục giữa Windows và Linux | SMB qua Samba hoặc CIFS | Phải hiểu riêng quyền share, tài khoản Samba và quyền file ở Linux. |
| Gắn thư mục Linux từ xa với ít cấu hình | SSHFS qua FUSE | Tiện cho phạm vi nhỏ; vẫn chịu độ trễ mạng và chi phí chuyển qua user space. |
| Gắn filesystem từ máy chủ lưu trữ/NAS trong mạng được quản lý | NFS | Hợp với môi trường có chính sách mạng và quyền truy cập phù hợp; lỗi mạng làm ngữ nghĩa khác ổ đĩa cục bộ. |
| Gắn dịch vụ lưu trữ đám mây | Filesystem dựa trên FUSE | Giao diện giống thư mục không có nghĩa hiệu năng, tính nhất quán hay độ bền giống filesystem cục bộ. |
| Tạm cho máy khác tải một thư mục | HTTP server dùng ngắn hạn | Chỉ mở trong phạm vi cần thiết; không phơi dịch vụ tạm ra mạng không tin cậy. |

`scp` là tên lệnh, không phải lúc nào cũng cho biết giao thức truyền trên dây. Từ OpenSSH 9.0, `scp` mặc định dùng SFTP. Nếu cần tương thích với server không có SFTP hoặc phải dùng cách xử lý pattern của giao thức cũ, `scp -O` ép dùng SCP/rcp; khi đó việc mở rộng wildcard ở máy xa đi qua shell và quy tắc quoting khác. Đừng đổi dấu nháy theo thói quen trước khi biết client/server đang dùng chế độ nào.

## Bản sao khác với filesystem từ xa

`rsync`, SCP và SFTP chuyển dữ liệu giữa hai đầu. Sau khi lệnh hoàn tất, máy nhận có một bản sao mà nó có thể dùng độc lập, tùy chính sách đồng bộ đã chọn. Ngược lại, NFS, SMB và SSHFS cho phép truy cập cây tệp qua kết nối đang hoạt động. Khi mạng chậm hoặc mất kết nối, thao tác đọc/ghi có thể chậm, lỗi hoặc để ứng dụng phải xử lý trạng thái chưa rõ.

Vì vậy, đừng chọn NFS chỉ vì muốn “copy cho tiện”, cũng đừng kỳ vọng một bản rsync tự cập nhật như thư mục đang được mount. Nếu nhiều máy cùng sửa dữ liệu, cần xác định rõ ai được ghi, cách xử lý xung đột, thời điểm thay đổi nhìn thấy ở máy khác và cách phục hồi sau lỗi.

Một phép thử giúp phân biệt hai mô hình: sau khi ngắt mạng, bản sao đã tải về vẫn mở được; một file đang được đọc trực tiếp từ mount từ xa thì có thể không. Ngược lại, file đã mount cho phép ứng dụng mở đường dẫn quen thuộc trên máy chủ, nhưng mỗi thao tác có thể phát sinh trao đổi mạng và phụ thuộc vào cache của giao thức.

## Chia sẻ tạm qua HTTP

Khi chỉ cần cho máy khác tải vài file trong cùng mạng, có thể dùng máy chủ HTTP nhỏ có sẵn trong Python. Chạy lệnh từ một thư mục chỉ chứa những file định chia sẻ:

```sh
python3 -m http.server 8000 --bind 192.168.1.20 --directory ./share
```

Thay địa chỉ bằng IP LAN của máy đang chia sẻ; máy nhận mở `http://192.168.1.20:8000`. Dừng dịch vụ bằng `Ctrl+C` ngay sau khi tải xong. Máy chủ này không cung cấp xác thực hay HTTPS, nên không dùng cho file nhạy cảm hoặc mạng công cộng. Giới hạn thư mục phục vụ và địa chỉ bind để tránh vô tình mở rộng phạm vi chia sẻ. Python cũng ghi rõ `http.server` chỉ dành cho mục đích đơn giản, không phải máy chủ production.

## Khi cần truy cập thư mục từ xa

SSHFS gắn thư mục mà tài khoản có thể truy cập qua SFTP vào một mount point do người dùng sở hữu:

```sh
mkdir -p ~/mnt/shared
sshfs user@server:/srv/shared ~/mnt/shared
fusermount3 -u ~/mnt/shared   # tên lệnh unmount tùy bản FUSE
```

Một số hệ điều hành dùng `fusermount -u` hoặc `umount`. SSHFS chuyển thao tác filesystem qua SFTP và FUSE; máy chủ cần cho phép SSH/SFTP, còn mount point cần thuộc về người chạy lệnh. Đây là cách gọn cho một người dùng truy cập thư mục từ xa, nhưng độ trễ, ngắt kết nối và chi phí user space vẫn hiện diện. Nó không tự giải quyết đồng bộ nhiều người ghi hay thiết kế lưu trữ dùng chung quy mô lớn.

NFS thường phù hợp với Linux/Unix và NAS trong mạng được quản lý; SMB/Samba thường phù hợp khi cần chia sẻ với Windows. Cả hai đều biến request mạng thành thao tác trông giống file API cục bộ, nhưng không biến mạng thành ổ đĩa cục bộ: cùng một `open()` hay `write()` có thể chịu timeout, cache, xác thực và quyền khác nhau. NFSv3 còn có các dịch vụ RPC phụ; NFSv4 gom nhiều chức năng hơn quanh port 2049. SMB dựa trên share, danh tính và ACL; Samba là bộ phần mềm giúp máy Unix làm máy chủ hoặc client SMB.

## Quyền và ranh giới tin cậy

Giao thức truyền an toàn không tự quyết định ai được sửa tệp ở đích. SSH bảo vệ kết nối SCP/SFTP hoặc rsync-over-SSH, nhưng tài khoản từ xa vẫn cần quyền tối thiểu. Với SMB, việc mount thành công không chứng minh danh tính và quyền POSIX ở client khớp với chính sách trên server. Với NFS, giới hạn client, export và firewall phải phù hợp với mạng sử dụng.

Trước khi chia sẻ, giới hạn địa chỉ/interface và người dùng được phép truy cập; tránh guest hoặc quyền ghi rộng nếu không có lý do cụ thể. Với thao tác đồng bộ có thể xóa dữ liệu, xem trước thay đổi và bảo đảm bản sao lưu độc lập.

Ba câu hỏi nên được trả lời riêng: **ai được kết nối**, **ai được phép đọc/ghi trên share**, và **ai được phép thao tác trên từng file ở hệ điều hành máy chủ**. Mã hóa đường truyền giải quyết việc bảo vệ dữ liệu đang truyền, không thay thế xác thực hay kiểm soát quyền. NFS qua `sec=sys` chủ yếu dựa trên UID/GID do client gửi; mạng tin cậy không tự làm các con số đó thành danh tính đã xác thực bằng mật mã. Với mạng không tin cậy, đặt giao thức trong VPN hoặc cấu hình cơ chế bảo mật phù hợp thay vì mở cổng chia sẻ trực tiếp ra Internet.

## Hiệu năng phụ thuộc kiểu truy cập

Đọc tuần tự một file lớn thường tận dụng được buffering và ít round-trip. Mở, stat, đổi tên hoặc cập nhật ngẫu nhiên hàng nghìn file nhỏ nhạy với độ trễ hơn vì mỗi thao tác có thể cần trao đổi thêm với máy chủ. Vì vậy, thư mục mã nguồn hay bộ dữ liệu đang chỉnh sửa liên tục thường nên ở ổ cục bộ; dùng mạng để chuyển bản sao, lưu trữ tập trung hoặc đọc dữ liệu tuần tự khi phù hợp. Tốc độ cũng phụ thuộc cache, giao thức, số client, máy chủ và đường truyền, nên hãy đo bằng workload thực tế.

Cloud storage có thể được trình bày như thư mục qua một filesystem FUSE. Hãy theo dõi một lần ứng dụng gọi `stat()` trên `/mnt/cloud/report.csv`:

| Bước | Việc xảy ra |
| --- | --- |
| 1 | Ứng dụng gọi syscall filesystem như `stat`, `open` hoặc `read`. |
| 2 | VFS chuyển yêu cầu vào phần FUSE trong kernel, rồi gửi nó qua kết nối FUSE tới filesystem daemon ở user space. Kernel chờ daemon trả kết quả. |
| 3 | Daemon ánh xạ thao tác đó sang giao thức backend, chẳng hạn SFTP hoặc API của dịch vụ object storage; nó có thể phải xác thực và gửi request qua mạng. |
| 4 | Daemon chuyển dữ liệu/trạng thái thành công hoặc lỗi về kernel; syscall của ứng dụng mới hoàn tất. |

Đây là mô hình để hiểu ranh giới, không phải cam kết mỗi syscall luôn tạo đúng một packet hay một request mạng: daemon và backend có thể cache hoặc gộp thao tác. Nhưng cache miss trên hàng nghìn metadata nhỏ có thể kéo theo nhiều lần chờ user space và mạng, khác với đọc tuần tự một file lớn. Nếu daemon dừng hoặc backend không phản hồi, thao tác đang chờ có thể lỗi hoặc bị treo cho tới khi timeout/cơ chế khôi phục của filesystem xử lý; loại mount và client cụ thể quyết định hành vi chính xác. FUSE dùng kernel module để nối VFS với tiến trình daemon, còn nội dung/metadata do tiến trình đó cung cấp. Vì vậy FUSE cho phép viết adapter và xử lý giao thức ở user space, nhưng thêm một điểm phụ thuộc vào tiến trình và đường mạng. Giao diện giống thư mục không đảm bảo rename, khóa, cache, độ trễ hay độ bền giống ext4/XFS. [Tài liệu kernel về FUSE](https://docs.kernel.org/filesystems/fuse/fuse.html) mô tả rõ ranh giới kernel–daemon này.

Đó cũng là lý do không có một thiết kế chia sẻ từ xa phù hợp tất cả. Mỗi hệ phải chọn cách đánh đổi giữa ngữ nghĩa file, cache và tính nhất quán, cách xác thực, hành vi khi mạng lỗi, hiệu năng và chi phí vận hành. Client chạy trong kernel có thể tích hợp chặt với giao diện filesystem, nhưng việc thêm và bảo trì giao thức/xác thực phức tạp hơn. Adapter FUSE chuyển phần xử lý sang user space linh hoạt hơn, đổi lại thêm bước chuyển request và phụ thuộc vào daemon. AFS là một ví dụ cho môi trường tổ chức lớn: callback giúp client biết khi cache cần mất hiệu lực, còn Kerberos cung cấp danh tính dùng chung; hai cơ chế này cần hạ tầng và quản trị riêng. Với mạng nhỏ, SMB/NFS hoặc bản sao rsync thường dễ vận hành hơn. [AFS và callback cache](/vi/notes/network/afs-callback-cache/) giải thích sâu hơn cách giữ cache phù hợp với thay đổi từ server.

## Chọn nhanh

- Cần gửi một lần: dùng SCP/SFTP.
- Cần chuyển lặp lại một cây thư mục: cân nhắc rsync.
- Cần nhiều máy làm việc trên cùng một cây tệp: cân nhắc SMB hoặc NFS theo hệ điều hành và chính sách truy cập.
- Cần mount gọn cho một người dùng/một máy: SSHFS có thể đủ, nhưng không thay thế thiết kế lưu trữ dùng chung quy mô lớn.
- Cần lưu trữ từ xa qua nhiều địa điểm hoặc nhiều người dùng: xem đây là bài toán kiến trúc riêng về danh tính, đồng bộ, xung đột, độ bền và phục hồi; một giao thức mount đơn lẻ không giải quyết hết.

## Tự kiểm tra

**Thấy lệnh `scp`, có thể kết luận kết nối đang dùng giao thức SCP/rcp cũ không?** Không. Với OpenSSH 9.0 trở lên, `scp` mặc định dùng SFTP; `-O` mới ép giao thức SCP/rcp cũ. Tên lệnh không đủ để suy ra cách wildcard hay đường dẫn được xử lý.

## Đọc tiếp

- [rsync: chuyển file và đồng bộ thư mục an toàn](/vi/notes/network/rsync-file-transfer-and-safe-sync/)
- [SMB/CIFS giữa Linux và Windows](/vi/notes/network/smb-cifs-linux-file-sharing/)
- [NFS: filesystem từ xa và cache consistency](/vi/notes/network/nfs-remote-file-semantics/)
- [NFS: RPC, mount và khác biệt giữa v3 với v4](/vi/notes/network/nfs-rpc-mount-and-v4/)

### Tài liệu đối chiếu

- [Python `http.server`](https://docs.python.org/3/library/http.server.html): cách chạy máy chủ HTTP đơn giản và giới hạn bảo mật.
- [rsync(1)](https://download.samba.org/pub/rsync/rsync.1): cú pháp local/remote, quick check và các tùy chọn đồng bộ.
- [SSHFS](https://github.com/libfuse/sshfs): cách gắn thư mục qua SFTP và yêu cầu mount point.
- OpenSSH: [ghi chú phát hành 9.0](https://www.openssh.com/txt/release-9.0) và [`scp(1)`](https://man.openbsd.org/scp): thay đổi giao thức mặc định và tùy chọn `-O`.
- [`mount.cifs(8)`](https://man7.org/linux/man-pages/man8/mount.cifs.8.html), [`nfs(5)`](https://man7.org/linux/man-pages/man5/nfs.5.html): giao diện mount và các lựa chọn phía client.

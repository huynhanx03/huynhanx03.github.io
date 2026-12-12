---
title: "SMB/CIFS và chia sẻ file giữa Linux, Windows"
category: "Network"
tags: ["network", "smb", "cifs", "file sharing"]
description: "Hiểu SMB share, Samba server, mount.cifs, identity mapping và ranh giới quyền trên file mạng."
updated: 2026-10-29
translationKey: "network/smb-cifs-linux-file-sharing"
---

SMB là họ giao thức chia sẻ file và máy in phổ biến trong môi trường Windows. Linux có thể làm client hoặc server bằng Samba; công cụ Linux thường gọi filesystem client là CIFS, và `mount.cifs` hiện có thể thương lượng SMB3. Samba là phần mềm triển khai giao thức, không phải tên một giao thức khác. Mount thành công chưa chứng minh quyền file phía server khớp với quyền POSIX nhìn ở client.

## Share và identity

Server export một share với ACL/share permission; bên trong file còn có permission/ACL riêng. User được xác thực qua account/local domain/Kerberos tùy môi trường. Mapping UID/GID, SID và ACL ảnh hưởng cách Linux hiển thị owner/mode.

Với Samba server nhỏ, cấu hình share thường nằm trong `smb.conf`; phần `[global]` giữ thiết lập chung, còn `[ten-share]` khai báo đường dẫn và chính sách của từng share. `browseable = no` chỉ ẩn share khỏi danh sách duyệt, không thay thế kiểm soát truy cập. `valid users`, giới hạn interface/firewall và quyền file trên Linux mới quyết định ai thực sự truy cập được. Không bật guest cho share ghi nếu không có lý do và giới hạn rõ ràng.

Ví dụ một share chỉ đọc cho nhóm `team`:

```ini
[team-docs]
    path = /srv/samba/team-docs
    read only = yes
    valid users = @team
```

Để cho phép ghi, đổi chính sách share và cấp quyền cần thiết trên thư mục Linux; cả hai lớp phải cho phép thao tác. `read only = no` một mình không vượt qua quyền file hệ điều hành. `[global]` đặt cấu hình chung; `[homes]` có thể tạo share thư mục nhà theo user đăng nhập, còn `[printers]` dành cho dịch vụ máy in. Sau khi sửa, dùng `testparm -s` để kiểm tra cú pháp và cấu hình hiệu lực; tên service/log khác nhau giữa các bản phân phối.

Tài khoản Samba và tài khoản Unix liên quan nhưng không mặc nhiên là cùng một kho mật khẩu. Trong cấu hình dùng passdb cục bộ, người dùng thường cần account Unix hợp lệ rồi được thêm vào cơ sở dữ liệu Samba bằng công cụ quản trị tương ứng. Đồng bộ đổi mật khẩu giữa hai hệ thống là một chính sách riêng; bật nó mà không hiểu hệ quả có thể làm người dùng bất ngờ mất khả năng đăng nhập.

Ở môi trường tổ chức, danh tính có thể do domain controller hoặc Kerberos quản lý thay vì một cơ sở mật khẩu cục bộ trên từng máy. Dù dùng cách nào, tài khoản đã xác thực vẫn cần được cho phép vào share; quyền trên share sau đó còn bị giới hạn bởi quyền của tài khoản Unix mà `smbd` dùng khi truy cập đường dẫn. Share hiển thị trong danh sách không có nghĩa là ai cũng được mở nó.

Ở phía client dòng lệnh, `smbclient -L server` liệt kê share mà tài khoản được phép thấy; `smbclient //server/share` cho phép truyền file tương tác. Mount qua CIFS tiện cho ứng dụng dùng đường dẫn thông thường, nhưng credential phải đi qua file bảo vệ chặt, keyring hoặc cơ chế xác thực phù hợp, không đặt password thẳng trong command line.

## Client mount

Tên đích của `mount.cifs` theo dạng `//server/share`, khác với cú pháp mount của NFS:

```sh
sudo mount -t cifs //fileserver/team-docs /mnt/team-docs -o credentials=/etc/samba/credentials/team-docs,ro
```

Credential file có thể chứa `username=`, `password=` và tùy môi trường `domain=`; giới hạn quyền đọc, ví dụ `chmod 600`, và không ghi mật khẩu thẳng vào lệnh, history, log hay file cấu hình dùng chung. Dùng keyring hoặc Kerberos nếu môi trường hỗ trợ. `smbclient -L //fileserver -U user` liệt kê share tài khoản được thấy; `smbclient //fileserver/team-docs -U user` giúp kiểm tra truy cập mà chưa mount. Tùy chọn `vers=` chỉ nên đặt khi cần khắc phục thương lượng cụ thể; đừng hạ giao thức để né lỗi mà chưa hiểu rủi ro. SMB1 không nên được bật rộng chỉ để một thiết bị cũ kết nối.

SMB ký hoặc mã hóa phiên theo khả năng và chính sách hai đầu. Signing giúp phát hiện sửa đổi; encryption bảo vệ nội dung khỏi bị đọc trên đường truyền. Chúng không thay thế việc xác thực server, kiểm soát tài khoản và giới hạn mạng. Không mở cổng SMB trực tiếp ra Internet; giới hạn client bằng firewall/VPN và giữ dịch vụ cập nhật.

## Một thao tác file đi qua SMB như thế nào?

Trong kết nối SMB2/SMB3 thông thường qua TCP/445, client và server trước tiên thương lượng dialect và khả năng chung bằng `NEGOTIATE`. Sau đó `SESSION_SETUP` xác thực principal và thiết lập session; `TREE_CONNECT` mới gắn client vào một share cụ thể. Mở file gửi `CREATE`, đọc/ghi dùng `READ`/`WRITE`, có thể khóa vùng bằng `LOCK`, rồi đóng bằng `CLOSE`. Mỗi bước có thể thất bại ở một ranh giới quyền khác: xác thực thành công chưa chắc được vào share, vào share được chưa chắc được mở file.

Nếu ứng dụng cần yêu cầu server đẩy dữ liệu đang cache xuống persistent store, client có thể gửi `FLUSH` (Linux thường gọi yêu cầu này qua `fsync()`). Tùy chọn mount `nostrictsync` chủ động bỏ yêu cầu server flush khi gọi `fsync()`, nên cần kiểm tra cấu hình thực tế. Phản hồi thành công xác nhận server đã hoàn tất yêu cầu flush theo hợp đồng của nó; mức bảo đảm cuối cùng vẫn phụ thuộc filesystem, bộ điều khiển và storage phía server có thực hiện đúng yêu cầu hay không. Một phản hồi `WRITE` thông thường không nên bị hiểu thành bằng chứng rằng dữ liệu đã nằm trên phương tiện bền vững.

SMB2/SMB3 có signing để bảo vệ tính toàn vẹn thông điệp; signing không che nội dung. Mã hóa SMB ở tầng giao thức có từ SMB 3.0 trở lên và bảo vệ dữ liệu đang truyền. Dialect 3.1.1 còn có pre-authentication integrity để ràng buộc quá trình thương lượng và thiết lập phiên trước khi phiên được xác thực hoàn tất. Tính năng thực sự dùng được phụ thuộc dialect mà cả hai đầu hỗ trợ và chính sách cấu hình; hãy kiểm tra trạng thái đã thương lượng thay vì suy ra chỉ từ việc mount thành công ([Microsoft: SMB features](https://learn.microsoft.com/en-us/windows-server/storage/file-server/smb-feature-descriptions), [SMB signing](https://learn.microsoft.com/en-us/windows-server/storage/file-server/smb-signing-overview)).

## Failure semantics và chẩn đoán

Network partition có thể làm thao tác file treo hoặc trả lỗi; cache/oplock/lease giúp hiệu năng nhưng consistency khác ổ cục bộ. Nếu client gửi lệnh ghi rồi mất kết nối trước khi nhận phản hồi, nó có thể không biết server đã ghi xong hay chưa. Retry một thao tác không idempotent mà không kiểm tra trạng thái có thể làm ứng dụng thực hiện sai. Ứng dụng không nên giả định file lock, cache hay rename qua SMB hoàn toàn giống local filesystem.

Lease/oplock là lời hứa có điều kiện để client cache một số thứ — dữ liệu đọc, dữ liệu ghi hoặc handle — trong khi server chưa thấy thao tác xung đột. Ví dụ client A được cache ghi; khi client B mở file theo cách xung đột, server gửi break. A phải đẩy dữ liệu ghi bẩn và lock byte-range lên server nếu sắp mất quyền cache ghi, bỏ cache đọc nếu mất quyền đọc, rồi xác nhận trạng thái mới. Server dùng cơ chế này để giảm lượt đi-về mà vẫn báo cho client khi cần thu hẹp cache; nó không biến nhiều thao tác của ứng dụng thành một giao dịch nguyên tử.

Trong Linux CIFS client, `cache=strict` tuân thủ chặt ngữ nghĩa SMB2/CIFS và được khuyến nghị khi nhiều client cùng dùng file. `cache=loose` có thể nhanh hơn nhưng nới lỏng tính nhất quán; tài liệu kernel cảnh báo có thể gây hỏng dữ liệu khi nhiều reader/writer cùng làm việc. Tên tùy chọn và mặc định phụ thuộc phiên bản kernel; hãy xem `mount.cifs(8)` trên máy đang dùng ([Linux `mount.cifs(8)`](https://man7.org/linux/man-pages/man8/mount.cifs.8.html#CACHE_COHERENCY), [MS-SMB2: lease break](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-smb2/4f35576a-6f3b-40f0-a832-1c30b0afccb3)).

Một số máy chủ hỗ trợ durable handle: client có thể xin giữ một lần mở file qua gián đoạn kết nối ngắn và thử nối lại trong thời hạn server giữ handle. Điều này không áp dụng cho mọi lần mở, không tồn tại vô thời hạn, và không chứng minh rằng phản hồi ghi bị mất đã hay chưa được thực hiện. Persistent handle dành cho môi trường share có tính sẵn sàng liên tục phù hợp; nó phụ thuộc hỗ trợ phía server và kiến trúc lưu trữ/cluster, không phải thuộc tính chung của mọi SMB share ([MS-SMB2: handling connection loss](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-smb2/eb5bfe99-47fe-4e87-8e87-08a084dcefb6)).

Khi không kết nối được, kiểm tra theo lớp: DNS và địa chỉ server; đường đi và firewall tới cổng SMB; dịch vụ Samba/Windows đang chạy; tài khoản có được xác thực; share có cho phép tài khoản; đường dẫn và quyền file phía server. Trên máy Linux, `smbclient -L` kiểm tra danh sách share mà client nhìn thấy, `testparm -s` kiểm tra cấu hình server, còn `journalctl` và log Samba giúp tìm lỗi phía dịch vụ. Lệnh và tên unit có thể khác theo bản phân phối.

## Chọn cách truy cập file mạng

Không phải mọi workload đều hợp với filesystem từ xa. Đọc tuần tự một file lớn thường tận dụng buffering tốt; mở và cập nhật ngẫu nhiên hàng nghìn file nhỏ bị ảnh hưởng nhiều bởi latency. Giữ source tree hoặc dữ liệu tương tác thường xuyên trên ổ local có thể nhanh hơn.

SSHFS là lựa chọn user-space gọn cho chia sẻ Linux đơn giản khi máy chủ đã cho phép SFTP: nó dùng SSH để gắn thư mục từ xa vào mount point. Đổi lại, mã hóa và chuyển đổi qua user-space tạo overhead, và thiết lập nhiều người dùng có giới hạn. Cloud storage mount thường dùng FUSE; đó là lớp chương trình user-space trung gian chứ không phải filesystem local có cùng hiệu năng/semantics. Với bất kỳ lựa chọn nào, cân nhắc xác thực, mã hóa, quyền và hành vi khi kết nối đứt.

## Tóm tắt

- SMB share và file ACL là hai lớp quyền.
- `NEGOTIATE`, `SESSION_SETUP`, `TREE_CONNECT` và thao tác file là các ranh giới giao thức khác nhau.
- Samba giúp Linux làm client/server SMB.
- UID/GID mapping ảnh hưởng cách nhìn owner tại client.
- Signing bảo vệ integrity; encryption bảo vệ confidentiality; hai việc này không thay quyền truy cập.
- Lease/oplock điều phối cache; durable handle chỉ cho cơ hội reconnect có giới hạn.
- Network failure/cache làm semantics khác local file; `FLUSH` là yêu cầu bền vững riêng.

## Tự kiểm tra

**Share permission cho phép đọc nghĩa mọi file trong share đọc được?** File ACL/permission còn có thể chặn.

**SMB mount hoạt động nghĩa write đã bền vững?** Cần xem protocol/server/storage contract.

**Password trong mount command an toàn vì chỉ admin thấy?** Có thể lộ qua process list/history/log.

**Client mất kết nối ngay sau `WRITE` thành công ở phía mình, retry có chắc không ghi lặp?** Không thể kết luận chỉ từ phía client. Khi không nhận phản hồi, trạng thái thao tác có thể chưa rõ; kiểm tra trạng thái ứng dụng/file rồi mới quyết định retry.

**Lease cho phép client cache mãi mà không báo server?** Không. Thao tác xung đột khiến server yêu cầu break; client phải xả dữ liệu cần thiết và thu hẹp cache theo trạng thái mới.

## Đọc tiếp

So sánh với NFS/AFS để hiểu file sharing protocol và consistency model.

## Tài liệu tham khảo

- [Microsoft [MS-SMB2] overview](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-smb2/4287490c-602c-41c0-a23e-140a1f137832): nhóm message, lifecycle phiên, share và file.
- [Microsoft: SMB features](https://learn.microsoft.com/en-us/windows-server/storage/file-server/smb-feature-descriptions) và [SMB signing](https://learn.microsoft.com/en-us/windows-server/storage/file-server/smb-signing-overview): SMB3 encryption, dialect và bảo vệ integrity.
- [Samba `smb.conf(5)`](https://www.samba.org/samba/docs/current/man-html/smb.conf.5.html): sections, share, user, guest access và thương lượng protocol.
- [`mount.cifs(8)`](https://man7.org/linux/man-pages/man8/mount.cifs.8.html): cú pháp `//server/share`, credentials, ánh xạ UID/GID và hành vi mount CIFS/SMB3.
- [MS-SMB2: lease break](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-smb2/4f35576a-6f3b-40f0-a832-1c30b0afccb3), [FLUSH](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-smb2/e494678b-b1fc-44a0-b86e-8195acf74ad7) và [connection loss](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-smb2/eb5bfe99-47fe-4e87-8e87-08a084dcefb6): cache coherence, flush và handle phục hồi.

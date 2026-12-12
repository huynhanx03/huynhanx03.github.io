---
title: "rsync: chuyển file và đồng bộ thư mục an toàn"
category: "Network"
tags: ["network", "rsync", "file transfer", "synchronization"]
description: "Phân biệt sao chép với đồng bộ, hiểu trailing slash, dry run, --delete và các tùy chọn bảo vệ khi dùng rsync."
updated: 2026-10-29
translationKey: "network/rsync-file-transfer-and-safe-sync"
---

`rsync` phù hợp khi cần chuyển một cây thư mục nhiều lần và muốn tránh gửi lại dữ liệu không đổi. Nó có thể chạy giữa hai thư mục trên cùng máy, qua remote shell như SSH, hoặc kết nối trực tiếp tới một rsync daemon. Hai máy cần có chương trình `rsync`; với cú pháp `user@host:path`, chương trình phía xa được khởi chạy dưới tài khoản SSH đó. Daemon dùng module và chính sách riêng, không đồng nghĩa với việc mọi file mà tài khoản SSH đọc được đều trở thành share.

## Cú pháp cơ bản

```sh
rsync -a source/ user@host:/srv/backup/
```

Hai đầu cần có `rsync`; khi dùng dạng `user@host:path`, máy nguồn thường gọi chương trình `rsync` ở máy đích qua SSH. Nếu báo không tìm thấy `rsync`, hãy cài nó ở máy đích hoặc chỉ rõ đường dẫn bằng `--rsync-path`.

`-a` là chế độ lưu trữ, hữu ích khi sao chép cây thư mục và giữ các thuộc tính thường cần như thư mục con, liên kết tượng trưng, thời gian, quyền, group và owner. Đừng hiểu `-a` là bản sao đầy đủ mọi loại metadata: hard link, ACL, extended attributes, sparse file và một số thiết bị đặc biệt có thể cần tùy chọn riêng hoặc quyền bổ sung. Hãy kiểm tra manual của phiên bản đang cài trước khi xem rsync là bản sao lưu đầy đủ metadata.

Rsync dùng thuật toán truyền delta để giảm lượng dữ liệu gửi khi file đích đã có nội dung gần giống file nguồn. Mặc định, quick check quyết định có cần cập nhật nội dung dựa trên kích thước và thời gian sửa đổi. `--checksum` khiến rsync đọc nội dung hai phía để quyết định file có cần cập nhật hay không; việc so sánh này khác với checksum xác minh dữ liệu của mỗi file được truyền trong một lượt chạy bình thường. Checksum không chứng minh rằng bản sao lưu có nhiều phiên bản hay có thể khôi phục sau khi nguồn bị xóa.

## Truyền delta hoạt động thế nào?

Khi một file cần cập nhật và hai đầu dùng chế độ delta, phía nhận (nơi có file đích cũ) chia file đó thành các khối có kích thước cố định rồi gửi chữ ký của từng khối cho phía gửi. Phía gửi quét file nguồn, dùng checksum yếu có thể tính lại nhanh khi dịch cửa sổ từng byte để tìm khối khớp; khi có ứng viên, checksum mạnh giúp kiểm tra chính xác hơn. Vì tìm ở mọi độ lệch, một đoạn cũ vẫn có thể được nhận ra sau khi đầu file bị chèn thêm dữ liệu.

Phía gửi gửi chỉ dẫn ghép file mới: tham chiếu tới những khối cũ còn dùng được, xen với các byte literal không tìm thấy ở file đích. Phía nhận đọc lại các đoạn được tham chiếu và ghi chúng cùng dữ liệu mới vào file tạm. Vì vậy delta thường giảm byte qua mạng khi hai phiên bản giống nhau, nhưng không có nghĩa là không đọc hoặc ghi đĩa: phía nhận vẫn phải đọc file nền và dựng bản mới. Nếu hai file khác nhau nhiều, lợi ích giảm; với hai đường dẫn đều ở máy cục bộ, rsync mặc định thường chọn truyền toàn bộ file, trừ khi bật chế độ delta phù hợp. Chi tiết checksum có thể thay đổi theo phiên bản và thương lượng giao thức; mô tả này giải thích nguyên lý, không cố định một thuật toán băm duy nhất ([báo cáo thuật toán rsync](https://rsync.samba.org/tech_report/), [rsync(1)](https://download.samba.org/pub/rsync/rsync.1)).

## Chọn kênh truyền: remote shell hay daemon

Một dấu hai chấm dùng remote shell, thường là SSH: `host:path` hoặc `user@host:path`. Hai dấu hai chấm hoặc URL `rsync://host/module/path` kết nối trực tiếp tới daemon và một module đã cấu hình; cổng mặc định thường là TCP 873. Mật khẩu module của daemon chỉ phục vụ xác thực theo cấu hình, không mã hóa kênh truyền. Trên mạng không tin cậy, dữ liệu daemon trực tiếp có thể bị nghe lén; hãy dùng SSH, đường hầm SSH hoặc cấu hình TLS phù hợp như `rsync-ssl`.

SSH bảo vệ luồng truyền và xác thực máy chủ khi khóa host được kiểm tra đúng. Nó không tự giới hạn những file tài khoản từ xa có thể sửa: quyền Unix, cấu hình SSH và giới hạn lệnh phía máy đích vẫn quyết định phạm vi truy cập. Daemon có mô hình module riêng, nhưng cũng cần giới hạn module, quyền và mạng được phép kết nối.

## Dấu gạch chéo cuối nguồn làm đổi đường dẫn đích

```sh
rsync -a project  host:/backup/
rsync -a project/ host:/backup/
```

Giả sử `/backup/` đã tồn tại là thư mục. Lệnh đầu tạo `/backup/project/...`; lệnh sau chép nội dung bên trong `project` thẳng vào `/backup/`. Khi kết hợp với `--delete`, nhầm dấu `/` có thể khiến phạm vi xóa khác hẳn dự định. Hãy kiểm tra đường dẫn nguồn và đích trước khi chạy.

## Xem trước trước khi ghi

```sh
rsync -anv project/ host:/backup/project/
```

`-n` chạy thử mà không thay đổi file; `-v` liệt kê hoạt động. Dùng bước này trước các lệnh có `--delete`, trước lần đồng bộ đầu tiên, hoặc khi chưa chắc cách rsync diễn giải đường dẫn.

Theo mặc định, rsync không xóa file thừa ở đích. Thêm `--delete` sẽ làm đích khớp với tập file nguồn bằng cách xóa những file chỉ còn ở đích:

```sh
rsync -anv --delete project/ host:/backup/project/
```

Chỉ bỏ `-n` sau khi danh sách thay đổi trong lần xem trước đúng như mong muốn. Đích phải là đúng thư mục cần đồng bộ; `--delete` không phải tùy chọn dọn dẹp vô hại.

`--delete` chỉ xét các thư mục thuộc phạm vi đang đồng bộ. Quy tắc exclude thông thường vừa ẩn file khỏi danh sách gửi, vừa bảo vệ file tương ứng ở đích khỏi bị xóa. Bật `--delete-excluded` làm thay đổi ranh giới bảo vệ đó; một file bị loại khỏi phía gửi có thể bị xóa ở đích. Nếu phía gửi gặp lỗi I/O, rsync mặc định tắt xóa để tránh biến lỗi đọc tạm thời thành xóa hàng loạt. Vì thế dry run cần kiểm tra cả đường dẫn, quy tắc lọc và danh sách xóa.

## Lọc và bảo vệ file đích

```sh
rsync -a --exclude='.git/' project/ host:/backup/project/
rsync -a --backup --suffix='.old' project/ host:/backup/project/
```

`--exclude` nhận mẫu khớp tên tương đối với cây đang truyền; có thể đọc nhiều quy tắc từ `--exclude-from=file`. Quy tắc đầu tiên khớp đường dẫn quyết định include/exclude, nên đặt include cần thiết trước exclude rộng; không thể dùng include phía sau để đảo một exclude đã khớp. Cũng phải cho phép đi qua các thư mục cha để rsync tìm được file con ([rsync manual](https://download.samba.org/pub/rsync/rsync.1#FILTER_RULES)). Kiểm tra bằng `-n` để chắc rằng file cần giữ không bị lọc nhầm.

Mặc định, rsync thường so sánh kích thước và thời gian sửa đổi để quyết định file có cần truyền hay không. `--checksum` đọc nội dung để quyết định hai file có khác nhau không, tốn I/O và CPU hơn; nó không thay thế checksum xác minh file truyền trong lượt chạy. `--ignore-existing` bỏ qua file đã có ở đích; `--backup` giữ phiên bản cũ trước khi ghi đè; `--update` tránh ghi đè file đích có thời gian mới hơn. Những tùy chọn này biểu đạt các chính sách khác nhau, không thay thế việc kiểm tra bản sao lưu.

`--update` dựa vào mốc thời gian, nên lệch đồng hồ hoặc timestamp không đáng tin có thể làm kết quả khác mong đợi. `--partial` giữ file truyền dở để lần sau có thể tiếp tục nhanh hơn; cân nhắc `--partial-dir` nếu không muốn file dở xuất hiện dưới tên đích. Dùng những tùy chọn này sau khi hiểu chính sách cập nhật, không phải như cách thay thế kiểm tra nội dung và phục hồi.

## File đích được thay thế ra sao?

Thông thường rsync ghi bản mới vào file tạm rồi chuyển file đó vào vị trí đích sau khi truyền xong. Điều này giúp tránh để người đọc thấy một file đang bị ghi dở dưới tên cuối cùng, nhưng chỉ áp dụng từng file; cả cây thư mục không được thay như một giao dịch nguyên tử. `--delay-updates` giữ các file tạm đến gần cuối lượt chạy rồi thay chúng liên tiếp, tốn thêm chỗ đĩa và vẫn không tạo snapshot nguyên tử cho toàn bộ cây.

`--inplace` ghi thẳng vào file đích. Khi đó nội dung có thể ở trạng thái dở nếu tiến trình bị ngắt; hard link tới file cũng nhìn thấy phần dữ liệu đang đổi. Chỉ chọn nó khi chấp nhận các hệ quả này và có lý do cụ thể, chẳng hạn muốn hạn chế dung lượng tạm trong một số cách dùng.

## Tốc độ và giới hạn

`-z` nén dữ liệu truyền qua mạng, có thể hữu ích với đường truyền chậm và dữ liệu dễ nén; với kết nối nhanh hoặc dữ liệu đã nén, lợi ích có thể nhỏ. `--stats` tóm tắt lượng dữ liệu và hoạt động. Lần đồng bộ thành công không tự nó chứng minh rằng dữ liệu đã được sao lưu độc lập: xóa nhầm hoặc lỗi nguồn có thể được đồng bộ sang đích, nhất là khi dùng `--delete`.

Nếu đường truyền upload bị chiếm hết băng thông, `--bwlimit` giới hạn tốc độ rsync để các kết nối khác còn khoảng trống. Cũng nên đo thực tế trước khi bật nén: trên LAN nhanh, thời gian CPU để nén/giải nén có thể làm chậm cả hai đầu. Truyền file lớn tuần tự thường hợp với lưu trữ mạng hơn thao tác ngẫu nhiên trên nhiều file nhỏ, vốn nhạy với độ trễ.

Khi cần phát cùng một tập thay đổi tới nhiều cây đích vốn giống nhau, chế độ batch có thể ghi một lượt cập nhật bằng `--write-batch=FILE`, rồi áp dụng bằng `--read-batch=FILE` lên cây đích tương ứng. Các cây đích cần có trạng thái nền phù hợp với batch; đây là cách đóng gói một lượt cập nhật, không phải định dạng backup tổng quát.

Khi dữ liệu đi qua mạng không đáng tin, cần bảo vệ cả xác thực hai đầu lẫn tính bí mật của dữ liệu; chỉ có quyền truy cập file đúng chưa đảm bảo nội dung không bị nghe lén. Khi dùng rsync qua SSH, SSH cung cấp kênh mã hóa và xác thực host, còn quyền đọc/ghi trên máy đích vẫn cần giới hạn riêng.

## Quy trình dùng an toàn

1. Xác nhận nguồn, máy đích và thư mục đích.
2. Quyết định có muốn giữ nguyên thư mục gốc hay chỉ chép nội dung bên trong; để ý dấu `/` cuối.
3. Chạy `rsync -anv ...` và đọc danh sách file được thêm, cập nhật hoặc xóa.
4. Chỉ sau khi danh sách đúng mới bỏ `-n` để thực hiện.
5. Với dữ liệu quan trọng, giữ phiên bản hoặc bản sao lưu độc lập; đồng bộ không thay thế backup.

## Tự kiểm tra

**`rsync -a dir host:dest` và `rsync -a dir/ host:dest` có cùng cấu trúc đích không?** Khác nhau nếu `dest` đã tồn tại là thư mục: lệnh đầu đặt `dir` vào trong đó, lệnh sau đặt nội dung của `dir` vào đó. Nếu `dest` chưa tồn tại, cách đặt tên thư mục đích có thể làm hai kết quả trông giống nhau; luôn kiểm tra điều kiện đích bằng dry run.

**`--delete` xóa file ở nguồn?** Không; nó xóa ở đích những đường dẫn không có trong nguồn, theo phạm vi truyền.

**`-n` có truyền hoặc xóa file thật không?** Không. Đây là chế độ xem trước; hãy dùng nó để kiểm tra kế hoạch trước khi thực hiện.

**File đích gần giống nguồn thì rsync gửi gì?** Trong chế độ delta, phía gửi tìm các khối của file nguồn khớp với chữ ký file nền ở đích, rồi gửi tham chiếu khối và các đoạn byte mới. Đích vẫn cần đọc file nền và dựng file mới.

**Cú pháp daemon `host::module` có được mã hóa như SSH không?** Không mặc định. Xác thực module không đồng nghĩa mã hóa; dùng SSH hoặc TLS khi đường truyền cần được bảo vệ.

## Đọc tiếp

Đặt `rsync` cạnh [NFS và ngữ nghĩa file từ xa](/vi/notes/network/nfs-remote-file-semantics/) và [SMB/CIFS giữa Linux, Windows](/vi/notes/network/smb-cifs-linux-file-sharing/): rsync chuyển bản sao theo từng lần chạy, còn NFS/SMB cung cấp cách truy cập cây file qua mạng với ngữ nghĩa và lỗi phụ thuộc kết nối.

Tài liệu về nguyên lý delta: [báo cáo thuật toán rsync](https://rsync.samba.org/tech_report/). Tài liệu chuẩn về tùy chọn, chế độ truyền và giới hạn an toàn: [rsync(1)](https://download.samba.org/pub/rsync/rsync.1).

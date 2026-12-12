---
title: "Điều tra service Linux: trạng thái, log và dependency"
category: "Operating System"
tags: ["linux", "systemd", "troubleshooting", "services"]
description: "Dùng systemctl và journalctl theo trình tự để chẩn đoán service failed, không chỉ restart lặp lại."
updated: 2026-10-29
translationKey: "operating-system/linux-service-troubleshooting"
---

Khi service không hoạt động, restart liên tục có thể che mất nguyên nhân hoặc làm gián đoạn hệ thống thêm. Điều tra có thứ tự: xác nhận trạng thái, đọc cấu hình, xem log quanh thời điểm lỗi, kiểm tra dependency và tái hiện một thay đổi tại một thời điểm.

## Bước 1: trạng thái và cấu hình

```sh
systemctl status example.service
systemctl cat example.service
systemctl list-dependencies example.service
```

Tên unit là ví dụ. `status` cung cấp trạng thái gần đây và PID; `cat` cho biết file gốc cùng drop-in; dependency list giúp phát hiện mount/network/credential cần thiết.

`failed` là trạng thái, không phải nguyên nhân. Exit code, signal, timeout hay dependency failure mới giúp thu hẹp giả thuyết.

## Bước 2: log đúng khoảng thời gian

```sh
journalctl -u example.service --since "10 minutes ago"
```

Đọc log trước/sau lỗi, không chỉ dòng cuối. Nếu service ghi log file riêng, kiểm tra quyền, rotation và dung lượng filesystem. Log có thể chứa secret hoặc dữ liệu người dùng; chia sẻ cần lọc thông tin nhạy cảm.

## Bước 3: xác minh môi trường chạy

Service thường có user, working directory, environment và PATH khác shell tương tác. Kiểm tra executable, file cấu hình, permission, port đã bị chiếm, resource limit và secret mount. Đừng khắc phục bằng cách chạy service dưới root nếu vấn đề thực là quyền truy cập sai.

## Restart và rollback

Sau khi sửa unit file cần reload manager; sau đó restart/reload tùy ứng dụng. Restart có thể làm mất kết nối hoặc request đang chạy. Với service truy cập từ xa, giữ console hoặc đường rollback trước khi chỉnh mạng/auth.

Ghi lại trạng thái ban đầu và thay đổi. Nếu lỗi mới xuất hiện, quay lại cấu hình trước rồi phân tích riêng thay vì cộng nhiều sửa đổi không rõ tác động.

## Ba state cần tách trước khi sửa

Một unit có ít nhất ba câu hỏi độc lập: manager đã nạp định nghĩa hợp lệ chưa, nó đang active/failed/inactive thế nào, và nó được enable cho lần khởi động sau chưa? `enabled` không chứng minh process đang chạy; `disabled` không ngăn unit được start thủ công hoặc được unit khác kéo vào. `masked` mạnh hơn disable: nó chặn việc activation thông thường. Một unit `static` không có thông tin enable phù hợp vẫn có thể được dependency kích hoạt.

```sh
systemctl show example.service -p LoadState -p ActiveState -p SubState \
    -p UnitFileState -p Result -p ExecMainCode -p ExecMainStatus
```

Đây là các lệnh đọc để điều tra, không phải output đã quan sát trên máy. `status` hữu ích cho người đọc; `show` cho các property cụ thể, tránh suy từ một chữ “enabled”. Hãy đọc `Result`, status và journal cùng nhau: lỗi manager không thực thi được executable khác với ứng dụng đã chạy rồi tự trả lỗi.

## Một timeline dependency để kiểm tra giả thuyết

Giả sử `report.service` cần một database cục bộ `example-db.service`. Xét phần `[Unit]` minh họa:

```ini
[Unit]
Requires=example-db.service
After=example-db.service
```

`Requires=` kéo database vào transaction start; `After=` sắp thứ tự khi cả hai có job. Chỉ có `After=` không tự start database. Chỉ có `Requires=` không buộc report đợi database khởi động xong. `Wants=` kéo vào theo quan hệ yếu hơn, phù hợp nếu report vẫn có thể chạy khi dependency thất bại.

Các directive biểu diễn những quan hệ khác nhau; đừng đọc chúng như nhiều cách viết cho “chạy sau database”:

| Directive | Ảnh hưởng đến việc khởi động | Điều nó không bảo đảm |
| --- | --- | --- |
| `Wants=db.service` | Kéo database vào cùng transaction theo quan hệ yếu. | Database lỗi khởi động không nhất thiết ngăn report chạy. |
| `Requires=db.service` | Kéo database vào theo quan hệ mạnh. Khi đi cùng `After=`, database không khởi động được thì report cũng không được khởi động trong transaction đó. Nếu database bị stop hoặc restart tường minh, systemd cũng stop hoặc restart unit phụ thuộc. | Không kiểm tra database có tiếp tục khỏe hay nhận query sau khi đã active. |
| `Requisite=db.service` | Chỉ cho report chạy nếu database đã active khi kiểm tra. | Không tự khởi động database; thường ghép với `After=` để xác định thứ tự. |
| `Conflicts=maintenance.service` | Hai unit không nên cùng active; yêu cầu start một unit sẽ yêu cầu dừng unit xung đột. | Không tự đặt thứ tự giữa việc dừng và khởi động. Nếu cùng một transaction lại yêu cầu cả hai unit, job có thể thất bại. |
| `After=` / `Before=` | Sắp thứ tự start nếu cả hai unit đều có job; thứ tự stop đảo ngược. | Không kéo unit còn lại vào transaction. |

Vì vậy, nếu report phải kéo database vào và chờ ranh giới startup của nó, `Requires=` cùng `After=` diễn tả ý định đó. Nếu report có thể hoạt động ở chế độ suy giảm khi database vắng mặt, `Wants=` thường gần với yêu cầu hơn. Nếu database phải được bật sẵn bởi một thành phần khác, `Requisite=` thể hiện điều kiện đó mà không tự bật database.

Timeline dự kiến: t0 yêu cầu start report; t1 manager tạo job cho database; t2 database hoàn tất bước startup theo `Type=`; t3 report được chạy. Nếu database thất bại khi start, cặp `Requires=`/`After=` ngăn report khởi động trong tình huống này. Nhưng t2 là ranh giới systemd hiểu được, chưa chắc là thời điểm ứng dụng thật sự nhận query: `Type=simple` có thể hoàn tất startup trước khi database mở socket. Ứng dụng hỗ trợ `Type=notify` có thể báo sẵn sàng; hoặc cần kiểm tra readiness và retry có giới hạn ở client. Một target mạng cũng không hứa rằng database từ xa luôn truy cập được.

Đây là lý do dependency graph có thứ tự vẫn có thể có lỗi kết nối. Chỉ thêm thời gian sleep cố định làm kết quả phụ thuộc tốc độ máy; phải xác định event nào thật sự chứng minh readiness. Quan hệ `Requires=` cũng không phải health monitor kiểm tra query liên tục. [systemd.unit 262](https://www.freedesktop.org/software/systemd/man/262/systemd.unit.html) tách activation khỏi ordering.

`ConditionPathExists=` thêm một trường hợp dễ gây nhầm: condition sai chỉ bỏ qua chính unit đó. Nếu `report.service` có `Wants=db.service`, job của database đã được kéo vào transaction vẫn có thể chạy dù condition khiến report bị skip. Muốn biết unit nào thực sự được chạy, xem trạng thái từng unit và journal của cùng transaction.

## Enable tạo liên kết để target kéo unit vào

Phần `[Install]` không phải lệnh chạy lúc systemd đọc unit trong mỗi lần boot. Nó cho `systemctl enable` biết cần tạo liên kết nào. Chẳng hạn:

```ini
[Install]
WantedBy=multi-user.target
```

`systemctl enable report.service` tạo liên kết trong nhóm `multi-user.target.wants/`; khi target đó được khởi động, dependency link mới kéo report vào transaction. `enable` tự nó không start service ngay, còn `enable --now` vừa tạo liên kết vừa yêu cầu start trong phiên hiện tại. Tương tự, `disable` gỡ liên kết enable nhưng không đồng nghĩa với stop một process đang chạy; `disable --now` yêu cầu cả hai thao tác. Vị trí liên kết cụ thể phụ thuộc unit hệ thống hay unit người dùng.

## Reload cái gì, rồi thay đổi state nào?

Giả sử administrator sửa `WorkingDirectory=` trong drop-in của service. Đường xử lý gồm: ghi file; `systemctl daemon-reload` để manager đọc lại định nghĩa unit và tính lại dependency; rồi restart service để process mới nhận thiết lập. Process đang chạy không tự chuyển directory khi daemon-reload hoàn tất.

`systemctl reload example.service` yêu cầu ứng dụng nạp lại cấu hình theo cơ chế unit hỗ trợ, chẳng hạn `ExecReload=`. Nó không thay cho daemon-reload để đọc unit file. `enable` chủ yếu thiết lập các liên kết theo `[Install]`; không cần enable mới được start một unit, và enable bình thường không start nó ngay. `enable --now` kết hợp hai ý định. Khi điều tra, cần biết thao tác nào đã thực sự thực hiện. [systemctl 262](https://www.freedesktop.org/software/systemd/man/262/systemctl.html) mô tả các lệnh riêng biệt này.

## Không còn process chưa chắc là lỗi

Một `Type=oneshot` chạy tác vụ rồi kết thúc. Mặc định `RemainAfterExit=no`, nên unit trở lại inactive sau khi lệnh hoàn tất; với `RemainAfterExit=yes`, systemd giữ unit ở `active (exited)` dù không còn process. Trạng thái này ghi nhận tác vụ đã hoàn tất, không giữ chương trình sống và không chứng minh dịch vụ bên ngoài vẫn khỏe. Kiểm tra các thuộc tính bằng `systemctl show example.service -p Type -p RemainAfterExit -p Result -p ActiveState -p SubState`.

## Tình huống để tự điều tra

**1. Unit enabled nhưng inactive sau boot. Restart ngay có đủ giải thích không?** Không. Kiểm tra target có được kéo vào không, condition có skip unit không, dependency có thất bại không và unit có phải oneshot đã hoàn tất không; journal và property phân biệt các khả năng.

**2. Thêm `After=example-db.service` nhưng report vẫn chạy khi database chưa được start. Vì sao?** Ordering chỉ sắp các job có mặt. Nó không kéo database vào; cần quan hệ activation phù hợp nếu đó là yêu cầu thiết kế.

**3. Condition của report sai nhưng database vẫn được start. Có mâu thuẫn không?** Không nhất thiết. Condition skip report, còn dependency của nó có thể đã được kéo vào transaction riêng.

**4. Sửa unit rồi chạy `reload` và ứng dụng báo đã đọc config. Manager đã dùng `WorkingDirectory=` mới chưa?** Chưa thể kết luận. Cần daemon-reload để nạp định nghĩa; process cần được tạo lại để nhận directory mới.

**5. Oneshot thành công rồi `inactive (dead)`. Có nên coi đó là crash?** Không. Kiểm tra `Result` và exit status; đây có thể là vòng đời bình thường khi không dùng `RemainAfterExit=yes`.

## Tóm tắt

- Xác nhận trạng thái, unit, dependency trước khi restart.
- Đọc log theo đúng cửa sổ thời gian và bảo vệ dữ liệu nhạy cảm.
- Service có environment/quyền khác shell user.
- Exit code, timeout và dependency failure giúp tìm nguyên nhân.
- Thay một thứ mỗi lần và có đường rollback cho service trọng yếu.

## Tự kiểm tra

**`systemctl restart` thành công chứng minh service hoạt động đúng?** Không; cần kiểm tra health và hành vi người dùng.

**Nếu chạy được trong terminal thì chạy được dưới systemd?** Không nhất thiết; environment và quyền khác.

**Service failed thì tăng quyền root là cách sửa an toàn?** Không; tìm đúng file/resource bị từ chối trước.

## Đọc tiếp

Topic này nối từ boot và unit systemd tới account, log, storage và resource limits.

## Nguồn và giới hạn

Brian Ward, *How Linux Works*, 3rd ed., mục 6.3, tr. 139–156, giới thiệu unit, dependency, theo dõi process, startup type và socket activation. Để tra hành vi directive theo phiên bản, xem [systemd.service 262](https://www.freedesktop.org/software/systemd/man/262/systemd.service.html), [systemd.unit 262](https://www.freedesktop.org/software/systemd/man/262/systemd.unit.html) và [systemctl 262](https://www.freedesktop.org/software/systemd/man/262/systemctl.html); trên máy khác, đối chiếu `systemctl --version` với manual tương ứng.

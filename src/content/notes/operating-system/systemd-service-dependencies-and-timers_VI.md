---
title: "systemd service: unit, dependency và timer"
category: "Operating System"
tags: ["linux", "systemd", "service"]
description: "Hiểu service unit được mô tả thế nào, dependency khác thứ tự ra sao và cách đọc trạng thái dịch vụ."
updated: 2026-10-29
translationKey: "operating-system/systemd-service-dependencies-and-timers"
---

systemd quản lý hệ thống bằng các unit có tên và quan hệ rõ ràng. Service là một loại unit; target gom nhiều unit; timer kích hoạt công việc theo thời gian. Nắm mô hình này giúp ta sửa đúng nguyên nhân thay vì bật tắt dịch vụ theo cảm tính.

## Một service unit gồm gì?

Một file unit thường có các phần `[Unit]`, `[Service]` và `[Install]`. `[Unit]` mô tả ý nghĩa, điều kiện và quan hệ; `[Service]` chỉ lệnh chạy, cách theo dõi tiến trình và xử lý khi lỗi; `[Install]` cho biết unit được nối vào target nào khi enable.

### Type quyết định mốc startup

`Type=` báo cho systemd biết service đã đi tới mốc nào trong startup để manager cho các job theo sau tiếp tục. Nó không phải health check liên tục. Với service chạy lâu dài, để ứng dụng ở foreground nếu có thể; khi đó systemd theo dõi process chính rõ hơn. Nếu chương trình tự fork hoặc có tín hiệu readiness riêng, chọn type theo đúng hành vi đó.

| `Type=` | Khi nào manager coi startup hoàn tất? | Cách đọc và giới hạn |
| --- | --- | --- |
| `simple` | Ngay sau khi tạo process, trước khi gọi `execve()` | Tiếp tục sớm; `start` vẫn có thể báo thành công dù file chạy thiếu hoặc cấu hình user sai. |
| `exec` | Sau khi executable chạy thành công | Bắt được lỗi gọi executable hoặc thiết lập process, nhưng không chứng minh ứng dụng đã mở cổng hay sẵn sàng nhận request. Đây thường là lựa chọn rõ ràng hơn cho service foreground. |
| `forking` | Process cha fork rồi thoát sau khi khởi tạo; process con còn chạy | Dành cho chương trình tự tách process. `PIDFile=` giúp systemd nhận diện main PID đáng tin cậy; tự đoán có thể sai khi còn nhiều process. Nếu ứng dụng có thể chạy foreground hoặc gửi `READY=1`, ưu tiên cách đó. |
| `notify` | Ứng dụng gửi thông báo `READY=1` | Mốc readiness do chính ứng dụng báo sau khởi tạo; chương trình phải hỗ trợ giao thức systemd. |
| `notify-reload` | Lúc start cũng chờ `READY=1`; lúc reload chờ giao thức hoàn tất reload | Ứng dụng báo `RELOADING=1` cùng `MONOTONIC_USEC`, rồi gửi `READY=1` khi nạp xong, để manager biết lúc cấu hình mới thật sự có hiệu lực. |
| `dbus` | Service lấy được tên `BusName=` trên system bus | Dùng khi service cung cấp giao diện D-Bus; tên bị nhả có nghĩa service không còn hoạt động theo hợp đồng đó. |
| `oneshot` | Lệnh kết thúc | Dành cho tác vụ chạy xong rồi thoát. Hiện tại `RemainAfterExit=no` là mặc định, nên unit trở về inactive; đặt `yes` mới giữ `active (exited)`. Mục này khác với câu mô tả trong sách ở tr. 148; note [trạng thái oneshot](/vi/notes/operating-system/linux-service-troubleshooting/) giải thích cách kiểm tra state. |
| `idle` | Chờ các job đang hoạt động được dispatch rồi mới chạy, tối đa khoảng 5 giây | Chỉ giúp output của service trên console đỡ xen vào thông báo trạng thái; không dùng để tạo thứ tự hay bảo đảm readiness. |

Hãy phân biệt ba mốc: manager tạo process, executable chạy được, và ứng dụng thật sự nhận được request. Nếu một dependency cần database đã mở cổng, `Type=exec` vẫn chưa đủ; `notify` hoặc một readiness check có retry giới hạn mới kiểm tra đúng điều kiện. Xem [timeline dependency giữa report và database](/vi/notes/operating-system/linux-service-troubleshooting/).

## Dependency không đồng nghĩa với thứ tự

`Wants=` và `Requires=` mô tả kéo theo unit khác với mức phụ thuộc khác nhau. `After=` và `Before=` chỉ mô tả thứ tự khởi động hoặc dừng; chúng không tự kéo unit kia vào transaction. Chẳng hạn, một service có thể cần `network-online.target` trước, nhưng `After=network-online.target` tự nó không bảo đảm target được khởi động.

`systemctl enable` tạo liên kết để unit được kéo vào lúc boot; `systemctl start` khởi chạy ngay trong phiên hiện tại. Một unit có thể enabled nhưng đang failed, hoặc đang active nhưng chưa enabled. Hai câu hỏi này cần được kiểm tra riêng.

## Condition có thể bỏ qua một unit

`ConditionPathExists=/srv/queues/email` cho systemd kiểm tra đường dẫn ngay trước khi chạy unit. Nếu đường dẫn chưa có, unit được bỏ qua chứ không chuyển sang `failed`. Đây là cách nói “tác vụ này chỉ áp dụng khi điều kiện đúng”, không phải cách chờ một file xuất hiện.

Nếu đường dẫn nằm trên filesystem cần mount, condition không tự mount nó. Khai báo dependency tương ứng, chẳng hạn `RequiresMountsFor=/srv/queues`, nếu service cần filesystem đó. `AssertPathExists=` gần giống nhưng khi điều kiện sai thì job bị báo lỗi. Vì vậy, khi thấy unit không chạy, cần phân biệt condition bị bỏ qua, assert thất bại và dependency không chạy được.

systemd cũng tự thêm một số dependency mặc định. Service thông thường được sắp sau phần khởi tạo cơ bản và dừng trước shutdown; các đường dẫn dùng trong `WorkingDirectory=` hoặc `StateDirectory=` có thể kéo theo mount cần thiết. Không nên chép thủ công mọi dependency mặc định vào từng unit. Hãy xem dependency thực tế bằng `systemctl show` hoặc `systemctl list-dependencies`.

## Template tạo nhiều instance cùng loại

Khi nhiều worker chạy cùng chương trình nhưng xử lý queue khác nhau, một template `worker@.service` có thể tạo các instance như `worker@email.service` và `worker@image.service`. Trong file template, `%i` là tên instance đã escape; `%I` là tên đã bỏ escape. Ví dụ:

```ini
[Service]
Type=exec
ExecStart=/usr/local/bin/worker --queue %i
```

Hai instance dùng chung định nghĩa nhưng có tên, trạng thái và process riêng. systemd đặt chúng dưới slice theo template, giúp quan sát và quản lý nhóm instance. Instance string đi vào đối số chương trình; chỉ dùng các giá trị tên đã kiểm soát, và đừng giả định systemd tự chạy `ExecStart=` qua shell để diễn giải ký tự đặc biệt.

## Biến môi trường và specifier theo hai quy tắc riêng

`EnvironmentFile=` đọc các dòng gán biến ngay trước khi chạy command; nó không chạy file như shell script. Ví dụ:

```ini
# /etc/example/worker.env
OPTIONS=--queue image
```

```ini
[Service]
EnvironmentFile=/etc/example/worker.env
ExecStart=/usr/bin/worker $OPTIONS
ExecReload=kill -HUP $MAINPID
```

Trong command line do systemd phân tích, `$OPTIONS` đứng riêng được tách thành nhiều argument theo khoảng trắng; `${OPTIONS}` giữ toàn bộ giá trị thành một argument. Đây là phép thay thế của systemd, không có command substitution, glob hay chuỗi lệnh như trong shell; nếu thật sự cần shell, phải gọi nó rõ ràng. `EnvironmentFile` chứa assignment, không phải chỗ để viết `export` hay lệnh shell. Tránh đặt password hoặc token trong environment vì biến có thể lộ qua D-Bus và được truyền xuống process con; dùng credential của systemd cho dữ liệu bí mật.

`$MAINPID` là giá trị đặc biệt systemd cung cấp cho command như `ExecReload=` khi biết main process. Gửi `SIGHUP` chỉ nói process bắt đầu reload, không chứng minh cấu hình mới đã được nạp xong; nếu cần đồng bộ, dùng command chờ kết quả hoặc giao thức `Type=notify-reload`. Ngược lại, `%i`/`%I`, `%n` và `%H` là **specifier** của unit: chúng lấy dữ liệu từ instance, tên unit hoặc hostname, không phải biến môi trường. Cú pháp được mô tả trong [systemd.service 262](https://www.freedesktop.org/software/systemd/man/262/systemd.service.html) và [systemd.exec 262](https://www.freedesktop.org/software/systemd/man/262/systemd.exec.html).

## Process tracking bằng cgroup

systemd gom các process của service vào một cgroup. Vì vậy, một service có thể có process chính và worker con mà không cần coi PID chính là toàn bộ ứng dụng. `systemctl status` giúp nhìn các process trong nhóm; mặc định, khi dừng unit, systemd quản lý cả nhóm theo vòng đời của unit. Cùng ranh giới này cũng là nơi systemd áp dụng resource control như giới hạn CPU hoặc số task.

## Restart và timer

`Restart=on-failure` có thể khởi động lại tiến trình khi lỗi, nhưng không thay thế việc xử lý lỗi. Thêm khoảng chờ, giới hạn khởi động liên tiếp và log hữu ích để tránh vòng lặp restart che mất nguyên nhân.

Timer unit có thể chạy service theo lịch (`OnCalendar=`) hoặc theo thời gian đơn điệu kể từ boot/hoạt động (`OnBootSec=`, `OnUnitActiveSec=`). Lịch calendar dựa vào đồng hồ tường; timer đơn điệu không phụ thuộc múi giờ. Phần [lịch cron và systemd timer](/vi/notes/operating-system/linux-logs-time-jobs/) giải thích thêm lịch, `Persistent=`, `AccuracySec=` và cách chạy bù.

Timer không tạo một process mới cho mỗi lần lịch đến. Nếu service đích vẫn active, lần kích hoạt đó không khởi chạy thêm một bản sao. Khi công việc chạy lâu hơn khoảng lặp, mốc kế tiếp có thể đã trôi qua trước lúc service kết thúc. Với `OnCalendar=hourly`, giả sử một backup bắt đầu lúc 10:00 và chạy tới 11:10:

| Thời điểm | Điều gì xảy ra? |
| --- | --- |
| 10:00 | Timer khởi chạy `backup.service`. |
| 11:00 | Mốc giờ kế tiếp đến khi service vẫn chạy; systemd không tạo bản sao thứ hai. |
| 11:10 | Service kết thúc. Mặc định, mốc 11:00 đã ở quá khứ nên timer có thể kích hoạt lại ngay. |
| 12:00 | Nếu đặt `DeferReactivation=yes`, lần kế tiếp chờ mốc calendar kế tiếp sau khi service trở về inactive. |

`DeferReactivation=` chỉ áp dụng cho timer có `OnCalendar=` và có từ systemd 257; giá trị mặc định là `no`. Vì vậy, hãy kiểm tra thời gian chạy so với chu kỳ và chọn rõ muốn chạy bù ngay sau khi hoàn tất hay chờ nhịp lịch tiếp theo. Tùy chọn này không biến timer thành hàng đợi lưu mọi lần bị lỡ. `Persistent=yes` giải quyết trường hợp khác: khi timer calendar không hoạt động vì máy tắt, nó có thể kích hoạt một lần lúc hoạt động lại nếu đã bỏ lỡ lịch, chứ không chạy bù từng occurrence.

Lưu ý trạng thái của service đích: timer không kích hoạt lại unit vẫn đang active. Một service `Type=oneshot` đặt `RemainAfterExit=yes` vẫn active sau khi lệnh kết thúc, nên thường chỉ được timer lặp kích hoạt một lần. Nếu muốn lịch chạy lại, unit cần trở về inactive giữa các lần chạy.

## Socket activation

Socket activation tách việc mở cổng khỏi process phục vụ request. systemd giữ listening socket; khi có kết nối, nó khởi chạy service và chuyển file descriptor socket cho ứng dụng. Kết nối chỉ có thể chờ trong giới hạn hàng đợi của socket và giới hạn tài nguyên; activation không giữ vô hạn và không tự bảo đảm ứng dụng đã xử lý request.

`Accept=no` là mặc định: systemd khởi chạy một service cùng tên, chẳng hạn `echo.socket` gọi `echo.service`, rồi chuyển listening socket cho service. Ứng dụng tự nhận nhiều kết nối và thường phù hợp với daemon xử lý tải liên tục. `Accept=yes` tạo một instance từ template như `echo@.service` cho mỗi kết nối; process chỉ nhận socket đã được accept. Cách này giúp handler xử lý một kết nối đơn giản hơn và cô lập từng instance, nhưng mỗi kết nối tạo thêm unit/process. Đặt giới hạn như `MaxConnections=` cho mô hình này; nếu chạm giới hạn, kết nối mới có thể bị từ chối. Ứng dụng phải hỗ trợ giao diện nhận socket của systemd hoặc kiểu `StandardInput=socket` phù hợp.

Một socket unit tự nó không có nghĩa service chỉ được chạy qua socket: service vẫn có thể được start độc lập và khi đó phải tự mở socket. Nếu muốn buộc service đi qua socket unit, phải khai báo dependency tường minh. `systemctl status` cho trạng thái unit và process nằm trong cgroup; `systemctl list-jobs` giúp thấy job đang chờ. Sau khi sửa unit file, `daemon-reload` đọc lại định nghĩa; thao tác này khác `reload` cấu hình bên trong một service đang chạy.

### Theo dấu socket từ kết nối tới stdin/stdout

Ví dụ trong sách dùng một chương trình rất nhỏ để làm rõ `Accept=yes`:

```ini
# echo.socket
[Socket]
ListenStream=22222
Accept=yes

# echo@.service
[Service]
ExecStart=/bin/cat
StandardInput=socket
StandardOutput=inherit
```

Khi client kết nối tới cổng 22222, systemd nhận kết nối rồi khởi chạy một instance từ `echo@.service`. `StandardInput=socket` nối socket đã accept vào đầu vào chuẩn của `/bin/cat`; `StandardOutput=inherit` cho đầu ra chuẩn dùng cùng kết nối đó. `cat` chỉ cần chép byte đã đọc sang đầu ra, nên client nhận lại nội dung mình gửi. Ứng dụng mẫu không cần tự bind cổng hay gọi `accept()`, nhưng nó vẫn phải đọc và xử lý luồng dữ liệu theo đúng giao thức.

Đây là cách nối kiểu inetd cho handler đơn giản, không phải cấu hình đầy đủ cho mọi server. Nếu đổi thành `Accept=no`, tên mặc định của service được gọi là `echo.service` chứ không còn là template `echo@.service`; systemd chuyển listening socket cho service duy nhất đó. Service phải nhận nhiều client qua giao diện socket-activation tương ứng. Mô hình này không đưa sẵn từng kết nối đã accept vào `stdin`.

## Tìm unit file và hiểu thứ tự override

systemd tìm unit qua nhiều thư mục; cấu hình của gói và cấu hình quản trị viên có vị trí riêng. Trên nhiều bản phân phối hiện nay, `/usr/lib/systemd/system/` chứa unit do gói cài, `/etc/systemd/system/` chứa cấu hình quản trị viên, còn `/run/systemd/system/` dành cho thay đổi tạm thời của lần chạy hiện tại. Một số hệ thống cũ dùng `/lib/systemd/system/`; đường dẫn và thứ tự chính xác phụ thuộc bản phân phối, phiên bản systemd và manager đang chạy.

```sh
systemctl show -p UnitPath --value  # đường dẫn của manager đang chạy
systemd-analyze unit-paths          # đường dẫn được biên dịch trong công cụ
systemctl cat ten.service           # unit được chọn cùng các drop-in
```

Hai lệnh xem đường dẫn trả lời hai câu hỏi hơi khác nhau: `systemctl show` hỏi manager hiện tại; `systemd-analyze unit-paths` liệt kê đường dẫn mà bản công cụ biết và có thể không phản ánh manager khác hoặc cấu hình lúc chạy. `systemctl cat` giúp thấy file chính và các drop-in thực sự áp dụng.

Đừng sửa trực tiếp unit do gói cài vì lần nâng cấp có thể thay file đó. Hãy đặt thay đổi riêng, chẳng hạn `/etc/systemd/system/ten.service.d/20-local.conf`. Drop-in được gộp với unit gốc; khi các thư mục cùng có drop-in trùng tên, thư mục ưu tiên cao hơn thắng, còn các drop-in tên khác nhau được áp dụng theo thứ tự tên. Cách này giữ phần cấu hình mới của gói, trong khi chỉ thay những dòng mình cần.

Với chỉ thị dạng danh sách như `ExecStart=`, muốn thay lệnh cũ thì phải xóa danh sách trước rồi khai báo lệnh mới:

```ini
[Service]
ExecStart=
ExecStart=/usr/local/bin/ten-app --safe
```

Dòng `ExecStart=` trống đặt lại danh sách kế thừa; dòng sau mới trở thành lệnh chạy. Không phải chỉ thị nào cũng đặt lại được như vậy: dependency như `After=` chỉ có thể được bổ sung từ drop-in, không thể bị xóa bằng giá trị rỗng. Nếu thật sự cần bỏ dependency của unit gốc, phải thay toàn bộ unit; đổi lại, bản sao đó sẽ không tự nhận các cập nhật unit mà gói đưa ra sau này. Xem [quy tắc unit và drop-in của systemd](https://www.freedesktop.org/software/systemd/man/262/systemd.unit.html).

## Cách điều tra

- `systemctl list-units --type=service`: các service manager đang giữ trong bộ nhớ; mặc định chủ yếu hiện unit active, có job chờ hoặc đã failed.
- `systemctl list-units --all --full --type=service`: thêm unit đã nạp nhưng inactive, đồng thời không rút gọn tên dài.
- `systemctl list-unit-files --type=service`: các file service được cài trên đĩa cùng trạng thái enablement; dùng lệnh này khi cần tìm template hoặc file chưa được nạp.
- `systemctl status ten.service`: trạng thái gần đây và vài dòng log.
- `systemctl show ten.service -p ActiveState -p SubState -p MainPID`: thuộc tính dạng máy đọc được để script hoặc lệnh khác xử lý.
- `systemctl cat ten.service`: cấu hình gốc và override.
- `systemctl list-dependencies ten.target`: cây dependency.
- `systemctl list-jobs`: các thao tác chuyển trạng thái đang chạy hoặc chờ.
- `systemd-cgls --unit ten.service`: cây process thuộc cgroup của service.
- `journalctl -u ten.service -b`: log của unit trong lần boot hiện tại.
- `systemctl daemon-reload`: đọc lại file unit vừa sửa.

`list-units` và `list-unit-files` trả lời hai câu hỏi khác nhau: unit nào manager đang theo dõi và file unit nào hiện có trên đĩa. Trong bảng `list-units`, `LOAD` nói định nghĩa có nạp được không, `ACTIVE` là trạng thái tổng quát, còn `SUB` là trạng thái chi tiết phụ thuộc loại unit. `status` trình bày thân thiện cho người đọc, kèm process trong cgroup và một số log mới nhất; để xem lịch sử dài hơn hoặc boot trước, dùng `journalctl`.

Job là yêu cầu như start, stop hoặc reload mà manager đang xử lý, không phải job control của shell. Khi một job khởi động chậm, các job khác có thể ở trạng thái chờ vì đang đợi dependency; dùng `list-jobs` để thấy chúng và đối chiếu journal của unit đang chặn. Sau khi sửa, kiểm tra lỗi cấu hình rồi mới restart. Dùng override tại `/etc/systemd/system/...d/` khi cần chỉnh unit do gói cung cấp, để cập nhật gói không xóa thay đổi.

## Tự kiểm tra

**`After=` có tự khởi động unit được nhắc đến không?** Không; nó chỉ định thứ tự nếu cả hai cùng được đưa vào transaction.

**`enabled` có nghĩa là service đang chạy không?** Không.

**File `worker@.service` có xuất hiện trong `systemctl list-units` không?** Thường không: đó là template chưa được khởi tạo. Dùng `systemctl list-unit-files` để tìm file template; sau khi có instance như `worker@image.service`, instance mới có thể xuất hiện trong danh sách unit đã nạp.

**`list-jobs` có phải danh sách lệnh chạy nền trong shell không?** Không. Nó liệt kê các yêu cầu chuyển trạng thái unit mà systemd manager đang xử lý hoặc đang chờ.

**`Type=exec` có bảo đảm ứng dụng đã sẵn sàng nhận request không?** Không. Nó chỉ xác nhận executable đã được chạy; readiness của ứng dụng cần một tín hiệu khác.

**Vì sao drop-in phải có `ExecStart=` trống trước lệnh mới, nhưng không thể dùng `After=` trống để xóa dependency?** `ExecStart=` là chỉ thị danh sách có quy tắc đặt lại; dependency được cộng dồn và không hỗ trợ cách xóa đó trong drop-in.

**`EnvironmentFile=` có chạy dòng `export OPTIONS=...` như khi source shell không?** Không. File chỉ được đọc theo cú pháp assignment của systemd; cú pháp này không phải shell.

**Timer gọi service nào?** Thường là service có cùng tên, trừ khi cấu hình `Unit=` chỉ định khác.

**Nếu service chưa xong khi mốc `OnCalendar=` kế tiếp đến thì systemd chạy song song bản khác không?** Không. Nó để service hiện tại tiếp tục; mặc định có thể kích hoạt lại ngay sau khi service kết thúc nếu mốc tiếp theo đã trôi qua. `DeferReactivation=yes` dời lần kế tiếp tới nhịp calendar sau khi service inactive.

**`Persistent=yes` có chạy lại từng lần lịch bị lỡ khi máy tắt không?** Không. Với calendar timer, nếu ít nhất một lần bị lỡ thì timer có thể kích hoạt service một lần khi hoạt động lại.

**Vì sao timer lặp không chạy lại một oneshot có `RemainAfterExit=yes`?** Lệnh đã kết thúc nhưng unit vẫn ở trạng thái active; timer không khởi chạy lại unit đang active.

**`ConditionPathExists=` có chờ filesystem mount hoặc file được tạo không?** Không. Nó chỉ kiểm tra lúc unit sắp chạy; cần dependency mount riêng nếu service phụ thuộc filesystem đó.

**Khi nào chọn `Accept=yes`?** Khi mỗi kết nối có thể được xử lý bởi một instance riêng và chi phí tạo process là phù hợp. Với daemon tải cao, một service nhận listening socket (`Accept=no`) thường tránh chi phí kích hoạt cho từng kết nối.

**Đổi `Accept=yes` trong ví dụ echo thành `no` nhưng giữ `echo@.service` có tạo ra một echo handler cho mỗi client không?** Không. Với cách đặt tên mặc định, systemd tìm `echo.service` và chuyển listening socket cho service đó. Nó không tạo instance `echo@...` theo từng client hay nối từng kết nối đã accept vào `stdin`; service phải tự nhận nhiều kết nối từ listening socket.

## Đọc tiếp

Khi service chạy nhưng vẫn thất bại, journal và log hệ thống cho ta mốc thời gian cùng thông báo gốc.

## Nguồn và phạm vi

Brian Ward, *How Linux Works*, 3rd ed., mục 6.3, tr. 139–156, là nền tảng cho unit, process tracking, dependency và socket activation. Các chi tiết phụ thuộc phiên bản được đối chiếu với [systemd.service 262](https://www.freedesktop.org/software/systemd/man/262/systemd.service.html), [systemd.socket 262](https://www.freedesktop.org/software/systemd/man/262/systemd.socket.html), [systemd.timer 262](https://www.freedesktop.org/software/systemd/man/262/systemd.timer.html), [systemd.unit 262](https://www.freedesktop.org/software/systemd/man/262/systemd.unit.html), [systemd-analyze 262](https://www.freedesktop.org/software/systemd/man/262/systemd-analyze.html), [systemctl 262](https://www.freedesktop.org/software/systemd/man/262/systemctl.html), [systemd-cgls 262](https://www.freedesktop.org/software/systemd/man/262/systemd-cgls.html), [systemd.exec 262](https://www.freedesktop.org/software/systemd/man/262/systemd.exec.html), [systemd.kill 262](https://www.freedesktop.org/software/systemd/man/262/systemd.kill.html) và [systemd.resource-control 262](https://www.freedesktop.org/software/systemd/man/262/systemd.resource-control.html). Trên máy khác, hãy xem manual khớp với phiên bản từ `systemctl --version`.

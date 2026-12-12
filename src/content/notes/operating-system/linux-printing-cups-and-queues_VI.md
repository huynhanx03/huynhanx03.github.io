---
title: "In trên Linux: CUPS, queue và driver"
category: "Operating System"
tags: ["linux", "printing", "cups"]
description: "Theo dõi lệnh in từ ứng dụng qua print queue, scheduler CUPS, filter và thiết bị; khoanh vùng lỗi từng lớp."
updated: 2026-10-29
translationKey: "operating-system/linux-printing-cups-and-queues"
---

Lệnh in thường không ghi trực tiếp byte thô tới máy in. Ứng dụng tạo job; hệ thống in đưa job vào queue; scheduler chọn backend/driver hoặc filter phù hợp rồi gửi dữ liệu tới thiết bị qua USB hoặc mạng.

## Queue và CUPS

CUPS cung cấp scheduler và quản lý queue trên nhiều desktop Linux. Queue đại diện máy in cùng cấu hình, không nhất thiết là thiết bị vật lý được cắm trực tiếp. Một print server có thể chia sẻ queue cho client mạng.

CUPS dùng IPP để client gửi và quản lý print job; IPP thường chạy qua HTTP trên TCP port 631. Một đường in có thể đi từ ứng dụng tạo PDF/PostScript, qua queue, filter/driver để chuyển sang định dạng máy in hiểu, rồi backend gửi tới máy in. Một vài bước có thể được bỏ qua nếu ứng dụng hoặc máy in đã dùng định dạng tương thích.

Job có trạng thái và có thể xếp hàng khi thiết bị offline. `lpstat -t` xem queue/job; `lpq` xem hàng đợi; `cancel` hủy job. CUPS web UI/API có thể quản lý máy in, nên cần giới hạn quyền truy cập.

## Driver, filter và giao thức

Filter chuyển định dạng tài liệu sang dạng phù hợp cho máy in. Đường đi này không phải lúc nào cũng cần mọi bước:

    ứng dụng → job → queue / scheduler → filter tùy chọn → backend → máy in

Ứng dụng có thể gửi PDF hoặc định dạng khác; hệ thống in có thể chuyển đổi bằng một hay nhiều filter, rồi backend nói chuyện với thiết bị qua USB hoặc mạng. Queue là đích logic có cấu hình và trạng thái riêng, không nhất thiết là một máy in vật lý. Job thường có ID và xử lý bất đồng bộ: lệnh gửi thành công chỉ nói job đã được nhận, không chứng minh giấy đã ra khỏi máy.

IPP là giao thức in qua mạng. IPP Everywhere cho phép máy in tương thích công bố khả năng để client in không cần cài phần mềm riêng cho từng model. Một số máy vẫn dựa vào filter hoặc cấu hình PPD được distribution đóng gói; lựa chọn và hỗ trợ thay đổi theo phiên bản CUPS, distribution và thiết bị. Tài liệu upstream đang hướng tới Printer Applications để bọc những driver cũ và trình bày chúng như máy in IPP, nên đừng giả định mọi Linux dùng cùng một pipeline.

PostScript từng là định dạng trung gian quan trọng trong hệ thống in Unix. Ngày nay ứng dụng và máy in có thể trao đổi PDF hoặc format khác; filter chỉ cần xuất đúng loại dữ liệu mà backend/máy in hỗ trợ. Driverless không có nghĩa là không có pipeline hay không cần kiểm tra trạng thái; nó giảm phụ thuộc vào phần mềm đặc thù từng model.

### Hai đường chuyển đổi: PPD/driver và IPP driverless

Trong đường driver truyền thống được sách mô tả, ứng dụng thường tạo PostScript, nhưng bước này có thể được bỏ qua. Nếu máy in không hiểu PostScript, một filter dạng **Raster Image Processor (RIP)** chuyển trang thành bitmap. Ghostscript là một ví dụ trong hệ thống được sách nói tới. Driver dùng mô tả thiết bị như PPD để biết độ phân giải, khổ giấy và lựa chọn như khay giấy hoặc in hai mặt, rồi tạo dữ liệu máy in hiểu. Backend mới chịu trách nhiệm chuyển dữ liệu cuối tới endpoint.

| Chặng | Đường driver dùng PPD | Đường IPP driverless hiện nay |
| --- | --- | --- |
| Khả năng thiết bị | PPD và driver theo model mô tả lựa chọn, filter và định dạng đầu ra. | Máy in công bố định dạng và options qua IPP; client chọn trong các khả năng đó. |
| Chuyển trang | Một hoặc nhiều filter có thể đổi tài liệu; RIP rasterize trang khi cần; driver đổi raster hoặc page description sang ngôn ngữ của thiết bị. | Scheduler chỉ chạy filter cần thiết để đưa job về định dạng máy in chấp nhận. Driverless không đồng nghĩa với “không chuyển đổi”. |
| Gửi dữ liệu | Backend gửi đầu ra qua USB hoặc giao thức mạng. | Backend vẫn gửi job; transport và trạng thái thiết bị vẫn có thể lỗi. |

Upstream CUPS đã đánh dấu hỗ trợ driver PPD là `deprecated`: một số bản vẫn có thể chạy đường này, nhưng đây không còn là hướng phát triển được khuyến nghị; điều đó không có nghĩa mọi máy in cũ lập tức ngừng hoạt động. Printer Applications có thể bọc một số thiết bị chưa hỗ trợ chuẩn driverless. Vì vậy, sơ đồ PostScript → Ghostscript/RIP → PPD driver là một đường đi có thật và hữu ích để hiểu sách, nhưng không phải pipeline bắt buộc của mọi máy Linux hiện nay. Nếu một filter đã hoàn tất mà job vẫn lỗi khi gửi, hãy chuyển chẩn đoán sang backend, endpoint và trạng thái máy in thay vì đổi lại nội dung tài liệu.

**Tự kiểm tra:** Job PDF được nhận vào queue, filter báo chuyển đổi thành công, nhưng backend không kết nối được với máy in IPP. Conversion hay transport đang lỗi? Lỗi nằm ở chặng backend/transport; queue có thể vẫn giữ job để retry hoặc báo trạng thái theo cấu hình.

## Chẩn đoán theo đường đi

Đi từ điểm đầu tới điểm cuối và chỉ đổi một lớp mỗi lần:

1. Ứng dụng đã tạo đúng tài liệu chưa? Thử in một trang đơn giản để tách lỗi ứng dụng và format.
2. Job có tới đúng destination không? Dùng `lpstat -t` hoặc `lpstat -p -d`; queue có thể bị pause, disable hoặc không nhận job.
3. Scheduler có xử lý job chưa? Dùng `lpq` để xem hàng đợi và `cancel JOB_ID` để hủy đúng job bị gửi nhầm.
4. Nếu job đã rời queue nhưng máy không in, xem filter/backend và log CUPS; xác minh địa chỉ IPP, DNS, route, firewall, cáp, giấy và trạng thái thiết bị.
5. Chỉ gửi lại sau khi hiểu job cũ đang ở đâu; gửi liên tục một tài liệu lớn thường tạo bản in trùng.

`lpinfo -v` liệt kê các backend hoặc URI thiết bị mà hệ thống hiện nhận biết. Queue mạng thường trỏ tới địa chỉ `ipp://` hoặc `ipps://`; hãy dùng endpoint do máy in hoặc quản trị viên cung cấp thay vì đoán đường dẫn.

## Queue, quyền quản trị và dữ liệu nhạy cảm

CUPS có thể cung cấp giao diện web tại `http://localhost:631` khi dịch vụ và cấu hình cho phép. Trang quản trị có thể thay đổi máy in và queue, vì vậy không mở nó ra mạng công cộng. Dùng công cụ cấu hình của distribution nếu có; CUPS thường lưu cấu hình trong `/etc/cups`, nhưng format và quyền quản lý tùy phiên bản.

Print job có thể chứa hợp đồng, hồ sơ cá nhân hoặc nội dung nội bộ. Scheduler và filter có thể ghi dữ liệu vào spool; giới hạn quyền truy cập, thời gian giữ job và quyền admin như với dữ liệu nhạy cảm khác. Filter/backend thường chạy dưới tài khoản dịch vụ có quyền giới hạn; đừng chạy filter lạ với quyền root để thử chữa lỗi.

## Tự kiểm tra

**Queue có đồng nghĩa với máy in vật lý?** Không.

**Job stuck chắc chắn là driver lỗi?** Không; có thể do thiết bị offline, kết nối, filter hoặc queue policy.

**Máy in mạng chỉ cần kiểm tra desktop?** Không; cần kiểm tra đường mạng và dịch vụ máy in.

**Lệnh `lp` trả về thành công có chứng minh tài liệu đã in?** Không. Nó có thể chỉ chứng minh scheduler đã nhận job.

**Máy in hỗ trợ driverless nghĩa là không có filter hoặc queue?** Không. Hệ thống vẫn có thể cần scheduler và chuyển đổi định dạng; driverless chủ yếu giảm cấu hình riêng cho model.

## Đọc tiếp

Desktop Linux gồm nhiều service người dùng và session; logind, display server và quyền thiết bị phối hợp để tạo phiên làm việc.

## Nguồn

- Brian Ward, *How Linux Works*, 3rd ed., chương 14, tr. 360–362: đường đi của print job, CUPS, IPP và filter.
- [CUPS overview](https://openprinting.github.io/cups/doc/overview.html), [CUPS design description](https://openprinting.github.io/cups/doc/spec-design.html), và [filter/backend interface](https://openprinting.github.io/cups/doc/api-filter.html).
- [OpenPrinting: Printer Applications and Printer Drivers](https://openprinting.github.io/cups/drivers.html).
- [OpenPrinting: driverless printing](https://openprinting.github.io/driverless) và [printer applications](https://openprinting.github.io/upcoming-technologies/01-printer-application).
- [IPP Everywhere](https://www.pwg.org/ipp/everywhere.html).

---
title: "fsync, rename và cập nhật file an toàn"
category: "Operating System"
tags: ["operating-system", "filesystem", "durability"]
description: "Phân biệt atomic rename với durability, rồi xây quy trình ghi file chống crash dựa trên file tạm và đồng bộ thư mục."
updated: 2026-10-28
translationKey: "operating-system/filesystem-fsync-rename-atomicity"
sources:
  - title: "Linux man-pages: fsync(2)"
    url: "https://man7.org/linux/man-pages/man2/fsync.2.html"
  - title: "Linux man-pages: rename(2)"
    url: "https://man7.org/linux/man-pages/man2/rename.2.html"
---

Ứng dụng thường cần thay file cấu hình mà không để reader thấy nội dung viết dở. Ghi trực tiếp file cũ có thể để lại trạng thái một phần nếu process crash. Tạo file tạm cùng filesystem rồi rename giúp chuyển tên nguyên tử trên nhiều filesystem phổ biến, nhưng atomicity không đồng nghĩa dữ liệu đã bền qua mất điện.

## Quy trình cập nhật

1. Tạo file tạm với tên riêng trong directory chứa file đích. Hai tên phải nằm trên cùng filesystem; nếu khác filesystem, `rename` thường thất bại với `EXDEV` thay vì âm thầm biến thành một lần copy nguyên tử.
2. Ghi đủ nội dung, xử lý trường hợp `write` chỉ ghi được một phần, đặt metadata cần giữ như quyền truy cập, rồi kiểm tra lỗi.
3. Gọi `fsync` trên FD của file tạm. Lời gọi này yêu cầu đẩy dữ liệu và metadata của file tới thiết bị lưu trữ; chỉ coi bước này thành công khi kiểm tra được giá trị trả về.
4. Gọi `rename` file tạm lên đường dẫn đích và kiểm tra lỗi. Khi thay file đích đang tồn tại, lookup tên đích chuyển nguyên tử: tiến trình khác không thấy một khoảng thời gian mà tên đích biến mất.
5. Mở directory chứa file đích và gọi `fsync` trên FD directory để yêu cầu thay đổi tên được lưu bền. `fsync` file không tự bảo đảm directory entry đã bền; xem [`fsync(2)`](https://man7.org/linux/man-pages/man2/fsync.2.html).

Nếu file tạm nằm ở directory khác nhưng cùng filesystem, rename vẫn có thể nguyên tử, nhưng cả directory nguồn và directory đích đều thay đổi; cần đồng bộ cả hai directory khi contract yêu cầu tên mới bền. `rename` không đổi các hard link khác trỏ tới inode cũ, và FD đã mở trước đó vẫn trỏ tới đối tượng cũ; process mở pathname sau lần đổi tên sẽ nhận đối tượng mới.

Chi tiết durability phụ thuộc filesystem, mount option, kernel, cache của thiết bị và phần cứng thực sự có tôn trọng lệnh flush hay không. `fdatasync` có thể đủ khi metadata không ảnh hưởng khả năng đọc lại dữ liệu; chọn theo contract ứng dụng. `fsync` và `rename` có thể trả lỗi, nên không được coi quy trình hoàn tất chỉ vì đã gọi chúng.

## Atomicity khác durability

Atomic rename bảo đảm tiến trình tra cứu tên thấy trạng thái trước hoặc sau thao tác thay thế, thay vì thấy tên đích biến mất giữa chừng. Đây là atomicity của namespace, không phải lời hứa rằng byte mới đã sống sót qua mất điện. Nếu crash trước khi sync dữ liệu hoặc directory, trạng thái sau boot còn phụ thuộc filesystem và thiết bị. Ghi nhiều file riêng rẽ cũng không tạo transaction nguyên tử xuyên nhiều file.

## Tự kiểm tra

**Rename nguyên tử có nghĩa nội dung chắc chắn bền?** Không.

**File tạm nên ở filesystem khác?** Không; `rename` xuyên filesystem thường thất bại với `EXDEV`.

**`fsync(file)` luôn đủ để làm bền tên mới?** Có thể cần sync directory sau rename.

## Đọc tiếp

Journaling bảo vệ metadata theo các chế độ khác nhau nhưng không thay durability contract của ứng dụng.

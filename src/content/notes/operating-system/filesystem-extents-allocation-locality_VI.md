---
title: "Cấp phát file, extent và locality"
category: "Operating System"
tags: ["operating-system", "filesystem", "storage"]
description: "So sánh block allocation, extent và locality; hiểu fragment, metadata overhead và vì sao bố trí dữ liệu ảnh hưởng I/O."
updated: 2026-10-28
translationKey: "operating-system/filesystem-extents-allocation-locality"
---

Filesystem biến file có độ dài thay đổi thành các block trên thiết bị. Cách ánh xạ logical offset trong file tới block vật lý ảnh hưởng hiệu năng tuần tự, truy cập ngẫu nhiên, overhead metadata và khả năng chống phân mảnh.

## Cấp phát theo block và extent

Ánh xạ từng block trực tiếp dễ biểu diễn nhưng file lớn cần nhiều entry. Extent mô tả một dải block liên tiếp bằng điểm bắt đầu và độ dài, giảm metadata khi file được cấp thành vùng liền nhau. Cây hoặc cấu trúc chỉ mục có thể giữ nhiều extent cho file bị phân mảnh.

Các cách ánh xạ đánh đổi giữa chi phí metadata và khả năng tìm block:

| Cách ánh xạ | Điểm mạnh | Chi phí hoặc giới hạn |
| --- | --- | --- |
| Direct/indirect pointer | File nhỏ tra trực tiếp; muốn đọc ngẫu nhiên có thể tính cấp chỉ mục cần đi qua | File lớn cần nhiều pointer và có thể phải đọc thêm indirect block |
| Linked allocation | Nối thêm block dễ; đọc tuần tự theo chuỗi tự nhiên | Muốn nhảy tới block thứ `n` phải lần qua các block trước; pointer chiếm chỗ trong block |
| FAT | Đưa liên kết block vào một bảng có thể giữ trong RAM, nên lần chuỗi không cần đọc từng block dữ liệu để lấy next pointer | Bảng tăng theo dung lượng filesystem và cần bộ nhớ/cache; cách tổ chức này khác mô hình inode |
| Extent | Mô tả nhiều block liên tục bằng một record, hiệu quả với file lớn và tuần tự | File phân mảnh cần nhiều record extent và cấu trúc index sâu hơn |

Một cuộc đo lường filesystem được sách dẫn lại cho thấy hai phân bố cùng tồn tại: phần lớn file có kích thước rất nhỏ (mode khoảng 2 KiB), còn kích thước trung bình khoảng 200 KiB; dù vậy, phần lớn byte nằm trong số ít file lớn hơn. Trung bình mỗi filesystem có khoảng 100 nghìn file, filesystem được dùng khoảng một nửa dung lượng, và đa số directory có không quá 20 entry. Đây là dữ liệu của một nghiên cứu được công bố năm 2007, không phải con số đại diện cho mọi hệ thống ngày nay. Nó giúp giải thích vì sao thiết kế thường tối ưu đường đi ít metadata cho file nhỏ, đồng thời cần extent để biểu diễn file lớn thành các vùng liên tục.

Một file có thể rỗng ở một số vùng (sparse file): logical offset tồn tại nhưng chưa có block dữ liệu tương ứng. Đọc vùng đó trả về byte zero theo semantics filesystem mà không cần lưu các zero bytes. `du` và `stat` vì vậy có thể cho kích thước logic và dung lượng chiếm chỗ khác nhau.

## Locality và fragmentation

Đĩa quay chịu chi phí seek và rotation, nên đặt block gần nhau có thể giảm độ trễ đọc tuần tự. SSD không có seek cơ học, nhưng locality vẫn ảnh hưởng số lệnh, queueing, cache và write amplification. Fragmentation tăng số vùng phải truy xuất, song tác động phụ thuộc thiết bị và workload.

Filesystem có thể trì hoãn cấp phát (delayed allocation) để nhìn thấy nhiều thao tác ghi rồi chọn vùng lớn hơn. Điều này cải thiện extent nhưng có nghĩa lỗi dung lượng có thể xuất hiện muộn hơn lúc ứng dụng gọi write. `fsync` và các durability contract vẫn quyết định khi dữ liệu được yêu cầu ổn định.

## Dung lượng metadata và file nhỏ

File nhỏ có thể vẫn cần inode, directory entry, journal record và block metadata. Nhiều file nhỏ vì thế có thể cạn inode trước khi hết data blocks. Kiểm tra `df -h` cho block capacity và `df -i` cho inode capacity.

## Tự kiểm tra

**Extent là gì?** Mô tả một vùng block liên tục bằng vị trí và độ dài.

**Sparse file có thể có kích thước logic lớn nhưng chiếm ít block?** Có.

**SSD khiến locality hoàn toàn vô nghĩa?** Không; cơ chế ảnh hưởng khác đĩa quay nhưng số I/O và layout vẫn quan trọng.

## Đọc tiếp

Sau cấp phát, journaling và crash consistency quyết định metadata/file nào còn hợp lệ sau mất điện.

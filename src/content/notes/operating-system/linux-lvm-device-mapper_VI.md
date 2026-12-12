---
title: "LVM và device mapper: lớp dung lượng linh hoạt"
category: "Operating System"
tags: ["linux", "storage", "lvm"]
description: "Theo dõi cách physical volume, volume group và logical volume ánh xạ xuống block device, cùng quy trình kiểm tra an toàn."
updated: 2026-10-28
translationKey: "operating-system/linux-lvm-device-mapper"
---

Phân vùng đĩa chia thiết bị thành các vùng cố định. LVM thêm một lớp quản lý: nhiều vùng vật lý có thể tạo thành pool, rồi logical volume được cấp từ pool đó. Hệ thống file vẫn cần được tạo trên logical volume và mount như bình thường.

## Ba khái niệm chính

- **Physical Volume (PV):** thiết bị hoặc partition được LVM quản lý.
- **Volume Group (VG):** pool dung lượng hợp nhất từ một hay nhiều PV.
- **Logical Volume (LV):** thiết bị block logic được cấp từ VG.

Device mapper hiện thực các ánh xạ block ở kernel; LVM quản lý metadata và cấu hình các ánh xạ đó. LVM không tự tạo bản sao dữ liệu, không thay RAID và không thay backup.

Các PV được chia thành physical extent (PE) có kích thước cố định trong VG; logical extent của LV được ánh xạ tới các extent vật lý này, rồi LV hiện ra như block device. Dung lượng đã cấp cho LV khác với dung lượng filesystem thực tế đang dùng bên trong nó. `pvs`, `vgs`, `lvs` cho các góc nhìn lần lượt theo PV, VG và LV; `vgdisplay` hoặc `lvdisplay` cung cấp thêm metadata khi cần điều tra.

LVM2 chủ yếu là bộ công cụ user space: nó đọc metadata PV/VG/LV, tính ra các đoạn ánh xạ rồi nạp chúng vào device mapper trong kernel. Kernel xử lý I/O bằng cách ánh xạ offset của LV sang block ở một hay nhiều PV. `dmsetup info` và `dmsetup table` có thể giúp kiểm tra kết quả ánh xạ khi cần chẩn đoán tầng thấp; đa số thao tác quản trị thường dùng lệnh LVM thay vì sửa bảng device mapper trực tiếp.

## Theo dấu một filesystem

Một đường đi có thể là `NVMe → partition → PV → VG → LV → filesystem → mount point`. Lệnh `lsblk -f` cho sơ đồ block/filesystem; `pvs`, `vgs`, `lvs` đọc các lớp LVM; `findmnt` cho biết mount point. Khi có vấn đề, lần theo từng lớp để thấy thiết bị nào thiếu hoặc đầy.

## LVM tìm layout từ metadata rồi mới nạp mapping

Mỗi PV có nhận dạng riêng. Metadata area trên một hoặc nhiều PV lưu mô tả VG: PV nào thuộc nhóm, LV gồm những segment nào và mỗi segment nằm ở đâu. LVM không thể chỉ nhìn tên VG rồi đoán layout; nó phải phát hiện các PV, ghép chúng theo UUID, kiểm tra thành viên cần thiết và dựng lại bảng ánh xạ. Metadata sequence number cho biết phiên bản mô tả VG, giúp phân biệt các bản metadata ở những thời điểm cập nhật khác nhau; nó không phải bản sao dữ liệu file. Số metadata area và nơi đặt chúng phụ thuộc cách tạo PV; đừng giả định một vị trí cố định trên mọi disk. [pvcreate(8)](https://www.man7.org/linux/man-pages/man8/pvcreate.8.html) và [LVM metadata layout](https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/10/html/configuring_and_managing_logical_volumes/troubleshooting-lvm#lvm-metadata-and-their-location-on-disk) mô tả header và metadata area.

Quy trình có hai phía. Công cụ LVM ở user space quét PV và phân tích metadata; sau đó nó yêu cầu kernel device mapper tạo block device cùng các segment mapping. Kernel xử lý I/O theo bảng đang được nạp, không đọc lại toàn bộ metadata mỗi lần ứng dụng truy cập file. Bởi vậy, lệnh LVM có thể biết VG/LV nhưng filesystem vẫn chưa mount; ngược lại, lỗi phát hiện PV có thể khiến mapping không đầy đủ trước cả khi filesystem được xem xét.

Các lệnh báo cáo trả lời các câu hỏi khác nhau:

| Câu hỏi | Lệnh quan sát |
| --- | --- |
| PV nào được phát hiện, UUID nào và đang thuộc VG nào? | `pvs -o pv_name,pv_uuid,vg_name,pv_attr,pv_size,pv_free` |
| VG có bao nhiêu PV/LV, còn bao nhiêu extent và device nào thiếu? | `vgs -o +devices` và `vgdisplay` |
| Segment của LV đang nằm trên PV nào? | `lvs -a -o +devices` |
| Mapping kernel đã nạp ra sao? | `dmsetup info` và `dmsetup table` |

Trong `vgdisplay`, `PE Size`, `Total PE`, `Alloc PE` và `Free PE` nói về các extent ở tầng VG. Kích thước GiB/MiB in ra có thể được làm tròn; nếu một lệnh tạo LV báo thiếu dung lượng dù `VFree` trông vừa đủ, kiểm tra số `Free PE` chính xác thay vì tiếp tục dựa vào số đã làm tròn. [RHEL 10: LVM rounding](https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/10/html/configuring_and_managing_logical_volumes/troubleshooting-lvm#rounding-errors-in-lvm-output) giải thích tình huống này.

Tên `/dev/dm-N` là số thiết bị kernel cấp khi mapping hoạt động và có thể thay đổi; tên theo VG/LV trong `/dev/<VG>/<LV>` hoặc `/dev/mapper/` dễ nhận diện hơn. PV, VG, LV và device mapper có các định danh khác nhau. Nếu hai VG trùng tên, UUID VG giúp phân biệt; đừng suy rằng mọi UUID trên một dòng output là cùng một đối tượng.

## Thiếu PV: biết phần nào còn được dựng, chưa vội sửa metadata

Khi một PV không xuất hiện, LVM có thể vẫn đọc được metadata mô tả VG nhưng không thể đọc các extents đặt trên disk vắng mặt. Nếu một LV chạy qua PV đó, phần LV thiếu không được tự tạo lại từ các extent còn lại; filesystem bên trên có thể không dùng được. LV dạng mirror/RAID có quy tắc chịu lỗi riêng, nhưng kết quả phụ thuộc loại mapping và bản sao còn khỏe. Một output `vgs` có VFree lớn không chứng minh các LV đều đọc được.

Điều tra theo thứ tự ít thay đổi state nhất: xác nhận thiết bị bằng serial/UUID và log kernel; xem `pvs`, `vgs -o +devices`, `lvs -a -o +devices`; kiểm tra cáp, enclosure, multipath hoặc bộ lọc thiết bị LVM; rồi đối chiếu bản metadata gần nhất trong `/etc/lvm/backup` và `/etc/lvm/archive`. `pvscan` có thể cập nhật trạng thái phát hiện runtime; dùng nó để chẩn đoán discovery, không nhầm nó với phục hồi dữ liệu. LVM còn có thể lưu ý rằng tên thiết bị cũ đang thiếu dù đường dẫn mới đã xuất hiện, nên UUID và bảng `devices` quan trọng hơn tên `/dev/sdX`.

`vgcfgbackup` lưu **metadata cấu hình VG**, mặc định dưới `/etc/lvm/backup`; nó không sao lưu nội dung file trong LV. Hãy giữ bản metadata ngoài failure domain của VG nếu cần dựa vào nó khi phục hồi. `vgcfgrestore` ghi cấu hình trở lại thiết bị; khôi phục nhầm VG, PV UUID hoặc thời điểm có thể làm mapping sai và gây mất dữ liệu. Chỉ cân nhắc quy trình này sau khi xác định rõ lỗi nằm ở metadata còn extents dữ liệu nguyên vẹn, có bản sao phù hợp và đã kiểm tra quy trình theo tài liệu của bản phân phối. [vgcfgbackup(8)](https://man7.org/linux/man-pages/man8/vgcfgbackup.8.html), [vgcfgrestore(8)](https://man7.org/linux/man-pages/man8/vgcfgrestore.8.html) và [RHEL 10: troubleshooting LVM](https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/10/html/configuring_and_managing_logical_volumes/troubleshooting-lvm) phân biệt các bước này.

## Thay đổi dung lượng có điều kiện

Mở rộng LV cần VG còn extents trống hoặc thêm PV. Sau đó filesystem thường phải được mở rộng riêng; thứ tự và khả năng online tùy filesystem. Thu nhỏ rủi ro hơn: filesystem phải hỗ trợ thao tác đó, thường cần unmount và phải thu nhỏ filesystem trước LV để không cắt mất dữ liệu.

Muốn gỡ một PV khỏi VG, trước hết các extent đang nằm trên PV đó phải được chuyển đi và phần còn lại phải đủ chỗ; chỉ đổi metadata thành “không còn PV” không di chuyển dữ liệu. Việc tạo PV, nối PV vào VG, cấp LV và tạo filesystem là các chuyển trạng thái riêng. Một disk nguyên cũng có thể làm PV trực tiếp, nhưng partition giúp đặt ranh giới và nhận diện rõ hơn. Trước khi xóa LV hoặc PV, xác định dữ liệu, mount và những segment đang phụ thuộc vào chúng.

Một số bản `lvresize` có tùy chọn phối hợp resize filesystem (ví dụ `-r`), nhưng vẫn phải xác minh filesystem, mount state và hỗ trợ của công cụ trên hệ thống thực tế. Tăng kích thước LV không tự động có nghĩa filesystem đã dùng hết phần mới; giảm LV khi filesystem chưa thu nhỏ trước có thể cắt dữ liệu.

Không chạy lệnh `pvcreate`, `lvremove` hay định dạng trên thiết bị khi chưa xác nhận chính xác tên thiết bị, mount, backup và metadata. Tên `/dev/sdX` có thể đổi giữa các lần boot; UUID hoặc đường dẫn ổn định giúp tránh nhầm.

## Snapshot không phải backup

LVM snapshot thường dùng copy-on-write hoặc thin provisioning để ghi lại trạng thái tại một thời điểm. Nó có thể hỗ trợ backup nhất quán hoặc kiểm thử, nhưng snapshot cùng VG vẫn phụ thuộc vào cùng storage. Pool snapshot đầy hoặc thiết bị hỏng có thể làm snapshot mất tác dụng; cần quy trình backup độc lập.

`vgcfgbackup` cũng không phải snapshot dữ liệu: nó lưu mô tả cấu hình, không lưu block nội dung của filesystem. Hai loại bản sao này bảo vệ hai lớp rủi ro khác nhau.

## Một request vượt ranh giới segment đi đâu?

Giả sử LV `data` dùng hai PV, với bảng linear minh họa sau. Mỗi dòng nói vị trí bắt đầu trên LV, độ dài đoạn, loại mapping, thiết bị đích và offset trên thiết bị đích. Các tên PV_A/PV_B là ký hiệu, không phải đường dẫn để chạy lệnh:

```text
0     4096 linear PV_A 2048
4096  4096 linear PV_B 2048
```

Đoạn đầu phủ sector LV từ 0 đến 4095. Đoạn sau phủ 4096 đến 8191. Với linear mapping, địa chỉ nguồn là `offset_nguồn + (sector_LV - đầu_segment)`. Đọc sector 5000 chọn dòng hai: độ lệch trong đoạn là `5000 - 4096 = 904`, nên request tới sector `2048 + 904 = 2952` của PV_B. Sector 4095 còn tới PV_A tại 6143; sector kế tiếp 4096 nhảy sang PV_B tại 2048. Request nhiều sector vượt biên cần được xử lý qua các mapping tương ứng.

Đây là sector logic 512 byte của bảng device mapper, không phải khẳng định mỗi SSD đọc/ghi phần cứng theo đúng 512 byte hay filesystem dùng block 512 byte. Kernel tính ánh xạ I/O theo bảng đã nạp; không quét toàn bộ metadata LVM cho mỗi lần đọc file. Công cụ LVM ở userspace đọc metadata, xác định volume và nạp bảng trước. [Kernel dm-linear](https://docs.kernel.org/admin-guide/device-mapper/linear.html) mô tả ánh xạ tuyến tính này.

Layout có hai PV không tạo redundancy. Nếu PV_B mất, phần LV chứa mapping tới nó không tự có bản sao trên PV_A. Việc có thể mở rộng qua nhiều disk là đặc tính bố trí dung lượng; chịu lỗi cần cấu hình thích hợp khác và backup vẫn cần độc lập.

## Dung lượng trống ở VG khác dung lượng trống ở filesystem

Giả sử PV trong một VG có tổng 1000 extent, mỗi extent 4 MiB; bỏ qua metadata ngoài extent cho phép tính này. LV nhận 100 extent, tức 400 MiB. Trong filesystem tạo trên LV, file chỉ dùng khoảng 40 MiB. VG vẫn chỉ có **900 extent chưa cấp**, không phải 990: LVM biết LV đã được cấp 400 MiB, không thu lại 360 MiB chỉ vì filesystem đang ít dữ liệu. Đây là ví dụ LV thường, không phải thin volume.

Nếu cấp thêm 50 extent, LV thành 600 MiB và VG còn 850 extent trống. Nhưng nếu filesystem chưa resize, `df` có thể vẫn thấy quy mô cũ khoảng 400 MiB. Chỉ sau bước grow filesystem thành công nó mới quản lý vùng mới; dung lượng khả dụng còn phụ thuộc metadata, reserved blocks và dữ liệu đã có. Vì vậy, `vgs`, `lvs` và `df` trả lời ba câu hỏi khác nhau.

Đảo chiều không phải cắt bỏ “phần cuối đang trống”. Dù chỉ có 40 MiB file, block đang dùng và metadata có thể nằm ngoài kích thước mới. Filesystem phải tự sắp xếp/kiểm tra trước khi LV bị thu nhỏ, và chỉ khi filesystem/công cụ hỗ trợ shrink trong trạng thái đó. Một thao tác phối hợp `-r` có thể hỗ trợ quy trình, nhưng phải xem kết quả từng bước; không coi resize nhiều tầng là transaction tự rollback mọi lỗi.

## Thử suy luận từ bảng

**1. Request bắt đầu ở sector 4095 và đọc hai sector. Tất cả có nằm trên PV_A không?** Không. Sector đầu thuộc PV_A, sector sau thuộc PV_B; phải áp dụng hai segment.

**2. Xóa gần hết file trong LV thường. `VFree` của VG có tự tăng không?** Không. Thao tác đó làm filesystem có thêm block trống; extent đã cấp cho LV vẫn thuộc LV.

**3. `lvs` thấy 600 MiB nhưng `df` vẫn quanh 400 MiB sau mở rộng. Đây có chắc là mất 200 MiB không?** Không. Kiểm tra filesystem đã được grow chưa và path của df có đúng mount không trước khi kết luận. So sánh cùng tầng đo và đơn vị.

## Tự kiểm tra

**LV có phải filesystem không?** Không; LV là block device, cần filesystem hoặc nội dung phù hợp khác.

**LVM snapshot thay thế backup ngoại vi?** Không.

**Thu nhỏ LV rồi mới thu nhỏ filesystem có an toàn không?** Không; thứ tự sai có thể cắt dữ liệu filesystem.

## Đọc tiếp

Sau khi hiểu lớp block và logical volume, hãy xem filesystem, mount option và cách kernel phân giải đường dẫn.

## Nguồn

Brian Ward, *How Linux Works*, 3rd ed., §4.4, tr. 96–110: PV/VG/LV, extent, resize và bảng device mapper. Ví dụ số được xây lại để thấy ranh giới segment và hai loại dung lượng trống; không lệnh tạo/xóa/resize volume nào được chạy. Tài liệu kernel liên kết được kiểm tra ngày 2026-10-27.

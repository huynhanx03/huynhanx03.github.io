---
title: "Relocation và segmentation: chia không gian nhớ theo vùng"
category: "Operating System"
tags: ["memory", "segmentation", "relocation"]
description: "So sánh địa chỉ logic, relocation động và segmentation với paging để hiểu cách bảo vệ các vùng nhớ."
updated: 2026-10-29
translationKey: "operating-system/segmentation-and-relocation"
---

Trước khi paging phổ biến, nhiều hệ thống cần nạp tiến trình vào một vùng RAM liên tục. Nếu chương trình được biên dịch với giả định bắt đầu ở một địa chỉ cố định, kernel khó đặt nó ở nơi khác mà không sửa mọi địa chỉ. **Relocation** giải quyết vấn đề bằng cách biến địa chỉ mà chương trình tham chiếu thành địa chỉ phù hợp với vị trí đang nạp.

## Base và bounds: relocation động đơn giản

Một mô hình cơ bản dùng thanh ghi base chứa địa chỉ vật lý bắt đầu của tiến trình, và bounds/limit chứa kích thước vùng hợp lệ. Địa chỉ logic `x` được dịch thành `base + x` nếu `x` nằm trong giới hạn; nếu vượt giới hạn, phần cứng báo lỗi.

```text
if 0 <= logical_address < limit:
    physical_address = base + logical_address
else:
    protection_fault
```

Đây là mô hình minh họa. Thanh ghi base/limit, đơn vị địa chỉ và kiểm tra thực tế phụ thuộc kiến trúc. Ý chính là phần cứng có thể đổi vị trí tiến trình mà không sửa code, đồng thời ngăn nó truy cập vượt vùng được giao.

Trong base-and-bounds đơn giản, bounds có thể biểu diễn kích thước của không gian ảo hợp lệ (kiểm tra offset trước khi cộng base) hoặc địa chỉ vật lý cuối (cộng base rồi kiểm tra); hai cách có thể diễn đạt cùng giới hạn nếu tính nhất quán. Base/bounds nằm trong trạng thái CPU: khi context switch, kernel lưu cặp này vào metadata process và nạp cặp của process kế tiếp trước khi trở lại user mode. Kernel cũng quản lý free list/vùng trống để cấp RAM khi tạo process và thu hồi khi process kết thúc.

**Static relocation** có thể sửa địa chỉ trong executable khi loader đặt chương trình vào RAM. Cách này không tự bảo vệ một process khỏi truy cập vùng của process khác và khiến việc di chuyển sau khi chạy khó hơn. **Dynamic relocation** dịch mỗi lần truy cập bằng phần cứng, nên kernel có thể đặt hoặc chuyển address space khi process không chạy, rồi cập nhật base đã lưu; chương trình tiếp tục dùng địa chỉ ảo cũ.

## Theo một lượt chạy từ lúc tạo đến lúc bị fault

Hãy ghép các bước trên thành một lần chạy. Ở boot, kernel cài handler cho system call, timer, truy cập bộ nhớ sai và lệnh không hợp lệ; đồng thời khởi tạo bảng process, vùng RAM trống và timer. Khi tạo A, kernel cấp metadata và vùng nhớ, nạp base/bounds, rồi dùng đường return-from-trap để bắt đầu A ở user mode.

| Sự kiện | Phần cứng | Kernel |
| --- | --- | --- |
| A chạy bình thường | Với mỗi lần fetch lệnh hoặc load/store, kiểm tra địa chỉ còn trong bounds rồi mới cộng base và truy cập RAM. | Không cần can thiệp từng reference hợp lệ; A chạy trực tiếp trên CPU. |
| Timer hết hạn | Lưu trạng thái cần thiết và chuyển quyền vào handler ở kernel mode. | Scheduler có thể lưu context A, gồm base/bounds, nạp context B rồi yêu cầu return-from-trap. |
| B tiếp tục | Khôi phục trạng thái B, trở về user mode và chạy từ PC đã lưu. | Không cần viết lại các địa chỉ trong chương trình B. |
| B dùng địa chỉ vượt bounds | Tạo exception và chuyển quyền tới handler đã cài; không thực hiện truy cập RAM bị cấm. | Xử lý fault; trong ví dụ sách, kernel kết thúc B, thu hồi vùng nhớ và xóa entry process. |

Timer preemption và exception bảo vệ là hai đường khác nhau để kernel lấy lại quyền điều khiển. Một timer interrupt có thể chỉ dẫn đến việc tiếp tục cùng process; một context switch chỉ xảy ra nếu scheduler chọn process khác. Ngược lại, fault do bounds không phải lịch chạy: nó báo rằng thao tác hiện tại không hợp lệ. Cách CPU lưu register và báo exception cụ thể tùy kiến trúc.

## Kiểm tra biên trước, rồi mới cộng base

Giả sử mô hình một CPU dùng vùng liên tục, `base=32768`, `limit=16384` byte; limit là **độ dài**, nên khoảng ảo hợp lệ là `[0, 16384)`. Không có paging, TLB hay swap trong mô hình này. Khi chạy A, phần cứng áp dụng cùng quy tắc cho instruction fetch lẫn load/store:

| Tham chiếu một byte | Địa chỉ ảo | Kiểm tra | Kết quả vật lý |
| --- | --- | --- | --- |
| Fetch lệnh | 128 | 128 < 16384 | 32896 |
| Đọc dữ liệu | 15360 | 15360 < 16384 | 48128 |
| Đọc byte cuối | 16383 | 16383 < 16384 | 49151 |
| Đọc ngay sau vùng | 16384 | Bằng limit, ngoài khoảng | Fault; không cho đọc 49152 |

Nếu chỉ cộng base mà không kiểm tra bounds, dòng cuối có thể đọc byte của vùng vật lý khác. Nếu user mode được tự sửa base/limit, nó cũng có thể mở rộng phạm vi tới dữ liệu của kernel. Vì vậy kiểm tra trên mọi reference và lệnh sửa thanh ghi chỉ dành cho kernel là hai phần cùng cần thiết.

Giờ dừng A, copy toàn bộ vùng 16 KiB sang `base=65536` rồi cập nhật base đã lưu trước khi chạy A lại. Virtual pointer 15360 không đổi, nhưng lần đọc tiếp theo đến `65536+15360=80896`. Chi phí chuyển vùng nằm ở copy 16 KiB, không phải viết lại mọi pointer. Đổi lại, khoảng trống chưa dùng giữa heap/stack vẫn chiếm vùng đã cấp; một cặp bounds cũng chưa phân quyền code và data riêng.

**Bài chuyển tình huống:** Một load dài 4 byte bắt đầu ở 16382 có hợp lệ không? **Không:** nó cần các byte 16382, 16383, 16384, 16385; hai byte cuối ngoài vùng. Quy tắc một-byte trong bảng phải mở rộng thành toàn bộ khoảng truy cập nằm trong bounds, với phép tính không tràn. Ví dụ này kiểm tra mô hình bảo vệ; cách ISA báo lỗi và xử lý lệnh cắt qua ranh giới cần đọc tài liệu ISA cụ thể.

## Segmentation chia theo ý nghĩa chương trình

Base/bounds đặt cả address space vào một vùng vật lý liên tục. Nhưng trong một chương trình điển hình, code, heap và stack đang dùng chỉ chiếm vài vùng; khoảng trống lớn giữa heap và stack vẫn bị tính vào vùng đã cấp. Segmentation khái quát hóa base/bounds: thay vì một cặp thanh ghi, phần cứng có một cặp base/limit cho mỗi **segment**. Hệ điều hành có thể đặt code, heap và stack ở các vị trí vật lý khác nhau, chỉ dành RAM cho phần đang dùng của từng vùng.

Trong ví dụ của OSTEP, code có base 32 KiB, heap có base 34 KiB, stack có base 28 KiB; mỗi segment dài 2 KiB. Địa chỉ ảo 100 nằm trong code nên được dịch thành `32 KiB + 100 = 32868`. Địa chỉ ảo 4200 nằm trong heap bắt đầu tại 4096: offset của nó là `4200 − 4096 = 104`, nên địa chỉ vật lý là `34 KiB + 104 = 34920`. Không thể cộng nguyên địa chỉ ảo vào base của heap; trước hết phải xác định offset tính từ đầu đúng segment.

## Phần cứng tìm segment và kiểm tra offset

Phần cứng cần biết hai điều: segment nào được tham chiếu và byte đó ở vị trí nào trong segment. Cách tường minh có thể dành các bit cao của địa chỉ ảo làm selector, các bit còn lại làm offset. Với address space 14 bit và ba segment code/heap/stack, dùng 2 bit selector và 12 bit offset. Hai bit chỉ chọn được bốn giá trị nên một vùng selector không dùng; hệ thống có thể bố trí code cùng segment với heap để chỉ cần một bit.

Sau khi chọn segment `s`, phép dịch cơ bản là:

```text
segment = decode_segment(virtual_address)
offset  = decode_offset(virtual_address)

if offset is outside segment[s].limit:
    protection_fault
else:
    physical_address = segment[s].base + offset
```

Trong mô hình 14 bit trên, `offset` tối đa 4095 và phần cứng so sánh nó với limit của segment được chọn. Offset bằng limit đã nằm ngoài segment. Lỗi truy cập kiểu này là nguồn gốc tên “segmentation fault”, dù một hệ thống vẫn có thể dùng tên lỗi đó khi phần cứng hiện tại không triển khai segmentation theo mô hình cổ điển.

Theo cách tách bit của sách, địa chỉ ảo `4200` là `0x1068`, viết đủ 14 bit thành `01 | 0000 0110 1000`. Hai bit `01` chọn heap; 12 bit còn lại là `0x068 = 104`. Vì `104 < 2 KiB`, truy cập nằm trong bounds; cộng base heap `34 KiB` cho địa chỉ vật lý `34920`. Đây là cùng ví dụ heap ở trên, lần này lần theo chính selector và offset mà phần cứng giải mã.

Một cách khác là suy ra segment từ cách CPU tạo địa chỉ: instruction fetch từ program counter thuộc code; địa chỉ dựa trên stack/base pointer thuộc stack; các địa chỉ còn lại thuộc heap. Đây là một lựa chọn kiến trúc, không phải quy tắc chung của mọi CPU.

## Stack có thể tăng theo chiều ngược

Code và heap thường tăng về phía địa chỉ lớn hơn, còn stack trong sơ đồ kinh điển tăng về phía địa chỉ nhỏ hơn. Vì vậy segment register cần biết hướng tăng. Với ví dụ stack của sách, địa chỉ ảo 15 KiB được mã hóa bằng selector `11` và offset thô 3 KiB. Vì stack tăng ngược trong vùng 4 KiB, offset tương đối là `3 KiB − 4 KiB = −1 KiB`. Base stack là 28 KiB, nên địa chỉ vật lý là `28 KiB − 1 KiB = 27 KiB`. Phần cứng còn phải kiểm tra trị tuyệt đối của offset nằm trong kích thước stack được cấp.

Đây là cách biểu diễn trong mô hình giảng dạy của sách. Đừng giả định mọi kiến trúc thật đều mã hóa stack hay tính offset như vậy; quy tắc cụ thể phụ thuộc ISA và cách hệ thống quản lý segment.

## Quyền truy cập và chia sẻ code

Base và limit cho biết một địa chỉ có nằm trong segment hay không; chúng chưa nói thao tác đó có được phép hay không. Mỗi segment có thể thêm quyền đọc, ghi và thực thi. Nếu process ghi vào code chỉ đọc hoặc thực thi dữ liệu không được đánh dấu thực thi, phần cứng báo lỗi bảo vệ để hệ điều hành xử lý.

Code thường không đổi khi chạy, nên nhiều process có thể ánh xạ cùng một vùng code vật lý ở chế độ đọc/thực thi. Mỗi process vẫn có heap và stack riêng. Nhờ vậy hệ thống tiết kiệm RAM mà không cho một process sửa code đang được process khác dùng. Quyền phải được kiểm tra cho từng loại truy cập; chỉ kiểm tra offset là chưa đủ.

Figure 16.5 cho cùng địa chỉ code hai kết quả khác nhau tùy thao tác: code ở base `32 KiB` có quyền đọc/thực thi, còn heap ở base `34 KiB` có quyền đọc/ghi.

| Thao tác | Bounds | Quyền | Kết quả |
| --- | --- | --- | --- |
| Fetch lệnh tại VA `100` trong code | `100 < 2 KiB` | Đọc/thực thi | Được phép; PA `32 KiB + 100 = 32868` |
| Ghi tại VA `100` trong code | `100 < 2 KiB` | Không có quyền ghi | Protection fault; không ghi RAM |
| Ghi tại VA `4200` trong heap | Offset `104 < 2 KiB` | Đọc/ghi | Được phép; PA `34 KiB + 104 = 34920` |

Vì vậy, dịch được địa chỉ và vượt qua bounds chưa đủ: phần cứng còn phải kiểm tra quyền của đúng thao tác trước khi truy cập RAM.

Segmentation thô dùng vài vùng lớn như code, heap và stack. Segmentation mịn có thể tạo nhiều segment nhỏ; một số hệ thống lịch sử dùng segment table và compiler có thể tách code/data thành nhiều đơn vị. Cách chia mịn cho hệ điều hành nhiều thông tin hơn về từng vùng đang dùng, nhưng cần thêm bảng và metadata. Nhiều segment không tự loại bỏ vấn đề cấp phát: nếu mỗi segment vẫn cần một vùng vật lý liên tục, các vùng có kích thước thay đổi vẫn có thể để lại những lỗ trống rời rạc.

## Hệ điều hành phải quản lý segment và vùng trống

Mỗi process có bộ segment register riêng. Khi context switch, kernel lưu bộ register của process cũ và nạp bộ của process tiếp theo trước khi cho process chạy lại. Khi tạo address space hoặc thêm segment, kernel phải tìm một vùng vật lý liên tục đủ lớn; khi process kết thúc, vùng đó được trả về danh sách vùng trống.

Phân mảnh ngoài xảy ra khi tổng dung lượng trống đủ lớn nhưng nằm trong nhiều lỗ không liền nhau. Hình 16.6 của sách có tổng cộng 24 KiB trống nhưng chia thành ba khoảng; một segment mới dài 20 KiB vẫn không đặt vừa vào khoảng nào. Lỗi không nằm ở tổng RAM trống mà ở yêu cầu phải có một đoạn liên tục.

Hệ điều hành có thể thử các chính sách chọn lỗ:

- **First fit** chọn lỗ đầu tiên đủ lớn.
- **Best fit** chọn lỗ nhỏ nhất nhưng vẫn đủ lớn.
- **Worst fit** chọn lỗ lớn nhất.
- **Buddy** là một họ cách quản lý vùng trống khác; xem [quản lý vùng trống](/vi/notes/operating-system/free-space-management/) để học cơ chế chia và ghép block.

Các chính sách này cố gắng giảm phân mảnh hoặc giữ lỗ lớn, nhưng không có lựa chọn nào xóa được vấn đề căn bản trong mọi workload. Compaction có thể dừng các process, di chuyển segment đã cấp để gom lỗ trống thành vùng lớn, rồi cập nhật base register. Cách đó có thể giúp một yêu cầu mới thành công, nhưng việc copy nhiều dữ liệu tốn thời gian CPU và băng thông bộ nhớ. Note [phân mảnh, compaction và huge pages](/vi/notes/operating-system/memory-fragmentation-compaction/) giải thích thêm compaction ở cấp trang vật lý của kernel; đó là cùng mục tiêu gom vùng liên tục nhưng khác đối tượng và cơ chế với ví dụ segment trong sách.

## Segmentation giải quyết được gì, và chưa giải quyết được gì?

Segmentation tránh cấp RAM cho khoảng trống ảo giữa code, heap và stack; nó cũng hỗ trợ quyền theo vùng và chia sẻ code. Nhưng mỗi segment vẫn là một dải liên tục. Nếu heap là một segment lớn nhưng chỉ dùng vài phần rải rác, toàn bộ segment vẫn cần được cấp và giữ theo mô hình này. Do đó segmentation chưa hỗ trợ address space thưa một cách tổng quát.

Paging giải quyết bài toán ở đơn vị nhỏ hơn: chia không gian ảo thành các page cố định và ánh xạ mỗi page tới frame vật lý, không yêu cầu toàn bộ segment nằm trong một dải vật lý liên tục. Đổi lại, paging cần page table và có những kiểu lãng phí khác. Đây là khác biệt cốt lõi: segmentation chia theo vùng logic biến kích thước; paging chia theo block kích thước cố định.

## Paging chia theo kích thước cố định

Paging chia địa chỉ thành các trang cùng kích thước và ánh xạ sang frame vật lý rời rạc. Nó tránh yêu cầu tiến trình có một vùng vật lý liên tục, đổi lại page table và phần lãng phí ở page cuối. Segmentation đặt ranh giới theo vùng logic; paging đặt ranh giới theo đơn vị cố định.

Trên x86-64 ở long mode, `CS`, `DS`, `ES` và `SS` có base bằng 0, còn giới hạn segment không được dùng để kiểm tra địa chỉ như trong mô hình segmentation biến kích thước. `FS` và `GS` vẫn có thể cộng base vào địa chỉ tuyến tính; hệ điều hành và ABI dùng chúng cho một số dữ liệu theo thread hoặc dữ liệu riêng của kernel. Việc ánh xạ page ảo sang frame vật lý và kiểm tra quyền truy cập thông thường do paging đảm nhiệm. Vì vậy, sơ đồ segment ở phần trên là mô hình để hiểu relocation và bảo vệ theo vùng, không phải cách Linux x86-64 cấp một segment vật lý liên tục cho mỗi vùng của process. Xem [Intel SDM, mục 3.4.2.1](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html) để tra quy tắc segment trong 64-bit mode.

## Phân mảnh là dấu hiệu của cách cấp phát

- **External fragmentation:** vùng trống bị chia nhỏ giữa các vùng đã cấp.
- **Internal fragmentation:** vùng cấp lớn hơn lượng dữ liệu thật sự cần, phần chênh lệch bị lãng phí.

Vùng biến kích thước dễ chịu external fragmentation; đơn vị cố định như page tránh kiểu lỗ rời rạc đó ở cấp frame nhưng có internal fragmentation. Thiết kế allocator và kích thước đơn vị luôn là đánh đổi giữa quản lý đơn giản, độ linh hoạt và hiệu quả sử dụng.

## Thực hành: kiểm tra giới hạn địa chỉ

Chọn một address space nhỏ, rồi với mỗi segment ghi rõ base, limit, hướng tăng/giảm và quyền. Tự phân loại một dãy virtual address là hợp lệ hay lỗi bảo vệ; nếu hợp lệ, tính physical address theo quy tắc của mô hình. Sau đó đổi limit để kiểm tra tỷ lệ địa chỉ hợp lệ và xem một cặp segment có thể bao phủ toàn bộ address space hay để lại khoảng không hợp lệ.

Khi so kết quả với simulator, cố định seed và ghi rõ quy ước biên: limit thường mô tả độ dài nên địa chỉ đúng tại biên trên có thể đã nằm ngoài segment. Không mang công thức của mô hình giáo khoa sang kiến trúc thật nếu chưa kiểm tra ISA.

## Giải bài tập OSTEP: lần theo địa chỉ và biên segment

Simulator bài tập Chương 16 dùng address space `A` gồm hai nửa: VA `< A/2` chọn segment 0, VA `≥ A/2` chọn segment 1. Segment 0 tăng từ đầu vùng: hợp lệ khi `VA < L0` và dịch thành `PA = B0 + VA`. Segment 1 nằm cuối address space và tăng ngược: hợp lệ khi `VA ≥ A − L1`, dịch thành `PA = B1 + VA − A`. Vì vậy, với segment 1, `B1` là biên trên của vùng vật lý; các byte của segment nằm trong `[B1−L1, B1)`. Đây là quy ước của simulator, không nên nhầm với một công thức segment chung cho mọi CPU.

### 1. Dịch các địa chỉ theo seed

Chạy lần lượt cùng cấu hình với `-s 0`, `-s 1`, rồi `-s 2`; thêm `-c` để simulator tính đáp án:

```sh
python3 segmentation.py -a 128 -p 512 -b 0 -l 20 -B 512 -L 20 -s 0 -c
```

Với cấu hình này, segment 0 hợp lệ ở VA `0–19` và ánh xạ `PA=VA`; segment 1 hợp lệ ở VA `108–127` và ánh xạ `PA=VA+384`. Kết quả cho năm địa chỉ của mỗi seed:

| Seed | VA theo thứ tự sinh | Kết quả theo cùng thứ tự |
| --- | --- | --- |
| 0 | `108, 97, 53, 33, 65` | `PA 492, lỗi S1, lỗi S0, lỗi S0, lỗi S1` |
| 1 | `17, 108, 97, 32, 63` | `PA 17, PA 492, lỗi S1, lỗi S0, lỗi S0` |
| 2 | `122, 121, 7, 10, 106` | `PA 506, PA 505, PA 7, PA 10, lỗi S1` |

Ví dụ ở seed 0, VA `108` là byte đầu tiên của segment 1: `512 + 108 − 128 = 492`. VA `65` cũng thuộc nửa segment 1, nhưng ánh xạ về `449`, thấp hơn biên vật lý `512−20=492`, nên bị từ chối. Seed chỉ tái tạo cùng dãy địa chỉ trong cùng phiên bản/môi trường random của simulator; nó không làm địa chỉ hợp lệ thay đổi.

### 2. Tìm địa chỉ hợp lệ và không hợp lệ sát biên

Với `A=128`, `L0=L1=20`, hai đoạn hợp lệ là `[0,20)` và `[108,128)`. Do đó VA hợp lệ lớn nhất ở segment 0 là `19`; VA hợp lệ nhỏ nhất ở segment 1 là `108`. Khoảng trống giữa chúng là `[20,108)`: địa chỉ không hợp lệ nhỏ nhất là `20`, lớn nhất là `107`. Limit là độ dài, nên VA đúng bằng `20` đã vượt segment 0; tương tự, segment 1 chỉ bắt đầu tại `128−20=108`.

### 3. Chỉ để hai đầu address space hợp lệ

Với address space 16 byte, mỗi nửa dài 8 byte. Đặt `L0=L1=2`: segment 0 giữ VA `0,1`, còn segment 1 giữ hai VA cuối `14,15`. Có thể đặt chúng vào hai đầu RAM bằng lệnh:

```sh
python3 segmentation.py -a 16 -p 128 -b 0 -l 2 -B 128 -L 2 -A 0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15 -c
```

Kết quả là `VA 0,1 → PA 0,1`; `VA 2–13` bị segmentation violation; `VA 14,15 → PA 126,127`. Hai vùng vật lý không chồng nhau và đều nằm trong RAM 128 byte.

### 4. Làm khoảng 90% địa chỉ ngẫu nhiên hợp lệ

Nếu simulator sinh đều địa chỉ trong `[0,A)`, xác suất một địa chỉ hợp lệ là `(L0+L1)/A`. Chọn `A=128`, `L0=58`, `L1=57` được `115/128 ≈ 89,84%`, gần 90%. Chẳng hạn, đặt segment 0 tại đầu RAM và segment 1 sát cuối:

```sh
python3 segmentation.py -a 128 -p 512 -b 0 -l 58 -B 512 -L 57
```

Hai limit quyết định phần không gian ảo hợp lệ; base quyết định vùng vật lý được đặt ở đâu và cần giữ chúng trong RAM, không chồng nhau. `89,84%` là xác suất theo mô hình địa chỉ đều, không bảo đảm mọi trace ngắn có đúng tỷ lệ đó: một lần chạy có thể lệch do số mẫu hữu hạn.

### 5. Làm mọi địa chỉ không hợp lệ

Đặt cả hai limit bằng 0 thì mỗi segment có độ dài bằng 0, không chứa địa chỉ hợp lệ nào:

```sh
python3 segmentation.py -a 128 -p 512 -b 0 -l 0 -B 512 -L 0 -A 0,64,127 -c
```

Cả ba VA đều bị từ chối: `0` chọn segment 0, còn `64` và `127` chọn segment 1, nhưng limit tương ứng đều bằng 0. Base vật lý không thể biến một segment rỗng thành hợp lệ.

## Tóm tắt

- Relocation cho phép đặt chương trình ở vị trí vật lý khác mà không viết lại mọi địa chỉ.
- Base/bounds là mô hình dịch và kiểm tra phạm vi đơn giản.
- Segmentation chia theo vùng logic có base/limit và quyền riêng.
- Vùng biến kích thước có thể bị external fragmentation.
- Paging dùng page cố định và frame rời rạc, giảm yêu cầu vùng vật lý liên tục nhưng có chi phí khác.

## Tự kiểm tra

**Segmentation và paging là hai tên cho cùng cơ chế?** Không. Một bên chia theo vùng logic biến kích thước, bên kia chia theo block cố định.

**Paging không có fragmentation?** Nó tránh external fragmentation trong cấp frame cố định nhưng vẫn có internal fragmentation và chi phí page table.

**Base/bounds có thể kiểm tra quyền ghi code nếu chỉ dùng một cặp giới hạn?** Cơ chế cần thêm quyền hoặc vùng riêng; một cặp base/limit chỉ minh họa relocation và phạm vi.

## Nguồn đối chiếu

[OSTEP chương 15 trên web](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-mechanism.pdf) đối chiếu với bản trong folder `book-os-network`, PDF được cung cấp trang 152–163, trang trong chương 1–12; [chương 16 trên web](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-segmentation.pdf) đối chiếu với PDF 166–174, trang trong chương 1–9. Link web trỏ tới bản OSTEP 1.10; ví dụ 14-bit, kích thước segment và stack trong note lấy theo bản sách được cung cấp. Đáp án bài tập đối chiếu [README](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/vm-segmentation/README.md) và [mã simulator](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/vm-segmentation/segmentation.py). Các seed được tính theo thuật toán random và công thức trong mã nguồn; simulator không được chạy. Các bài tính và câu hỏi chuyển tình huống khác là ví dụ học tập, chưa chạy trên phần cứng.

## Đọc tiếp

Xem [paging và page table](/vi/notes/operating-system/paging-page-tables/) để hiểu cách trang ảo được đặt vào các frame rời rạc.

---
title: "Disk scheduling: sắp xếp request và giới hạn throughput"
category: "Operating System"
tags: ["storage", "disk scheduling", "io"]
description: "So sánh FCFS, SSTF và SCAN cho HDD, đồng thời xem vì sao queue depth đổi latency."
sources:
  - title: "OSTEP, chapter 37: Hard Disk Drives"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/file-disks.pdf"
  - title: "Iyer and Druschel, Anticipatory Scheduling, SOSP 2001"
    url: "https://sosp.org/2001/papers/iyer.pdf"
updated: 2026-10-29
translationKey: "operating-system/disk-scheduling-and-queues"
---

Nhiều process có thể gửi block I/O cùng lúc. Block layer/device queue cần quyết định request nào tới thiết bị trước. Trên HDD, vị trí đầu đọc làm thứ tự request ảnh hưởng seek; trên SSD, locality cơ học giảm nhưng queueing và controller parallelism vẫn quan trọng.

## FCFS và SSTF

FCFS phục vụ theo thứ tự đến, dễ công bằng nhưng seek nhiều. Shortest Seek Time First chọn request gần vị trí hiện tại; nó giảm seek trung bình trong một mô hình nhưng request xa có thể starvation và vị trí tương lai thay đổi theo cơ chế đĩa.

Hệ điều hành thường không thấy hình học đĩa hay vị trí đầu đọc chính xác, nên SSTF thường được xấp xỉ bằng chọn block gần nhất theo địa chỉ. Khoảng cách block không tính thời gian quay: request cần seek ngắn hơn đôi khi phải đợi sector quay gần trọn vòng. Shortest Positioning Time First (SPTF, còn gọi SATF) cân nhắc cả seek lẫn rotational delay; ổ đĩa biết vị trí đầu đọc và layout tốt hơn host nên có thể tự sắp thứ tự chính xác hơn.

**Cẩn thận khi tái hiện simulator OSTEP:** trong `disk.py`, policy `SSTF` trước hết lấy các request trên track gần nhất, rồi dùng phép chọn theo thời gian định vị để chọn trong nhóm đó. Vì vậy trace của simulator này không phải lúc nào cũng bằng một implementation SSTF thuần chỉ tối thiểu seek cho từng request.

### SSTF có thể để một request chờ mãi

Giả sử đầu đọc ở cylinder 50, queue có request ở 8 và 51. SSTF chọn 51 vì gần hơn. Trước mỗi lần chọn tiếp theo, một request mới ở cylinder kế tiếp lại đến: 52, rồi 53, rồi 54. Đầu đọc tiếp tục đi về phía các request mới, còn request ở 8 vẫn nằm trong hàng đợi. Nếu dòng request gần đầu đọc không dừng, request xa có thể bị starvation. Đây là trace minh họa điều kiện gây starvation, không phải kết quả tất yếu của mọi workload.

### SSTF nhìn khoảng cách, SATF nhìn tổng thời gian định vị

Figure 37.8 đặt đầu đọc ở sector 30 của track trong, với lựa chọn ở sector 16 trên track giữa và sector 8 trên track ngoài. Sector gần hơn theo track không nhất thiết đến sớm hơn: còn phải tính sector cần chờ quay bao lâu sau seek.

Ví dụ số dưới đây chỉ để minh họa, không phải số đo trong sách. Giả sử request ở sector 16 cần seek 1,2 ms rồi chờ quay 5 ms, tổng là 6,2 ms. Request sector 8 cần seek 2,5 ms nhưng chỉ chờ quay 0,4 ms, tổng là 2,9 ms. SSTF có thể chọn sector 16 vì seek ngắn hơn; SATF chọn sector 8 vì tổng positioning time nhỏ hơn. Nếu vị trí pha quay đổi, kết quả có thể đảo lại. Transfer time được bỏ qua vì giả sử hai request cùng kích thước.

## Theo dấu mô hình đĩa của OSTEP

Trong ví dụ của simulator, đĩa có 3 track với 12 sector mỗi track; tốc độ quay mặc định là 1 độ mỗi đơn vị thời gian, nên mỗi sector rộng 30° và cần 30 đơn vị để truyền. Hai track cách nhau 40 đơn vị; `-S 1` nghĩa đầu đọc đi 1 đơn vị khoảng cách mỗi đơn vị thời gian. Ban đầu đầu đọc ở track ngoài, giữa sector 6; khi xét SATF, simulator dự đoán góc quay lúc seek kết thúc, rồi cộng thời gian chờ sector đến và thời gian transfer.

| Request theo FIFO | Seek | Chờ quay | Transfer | Thời gian request |
| --- | ---: | ---: | ---: | ---: |
| Sector 10 | 0 | 105 | 30 | 135 |
| Sector 11 kế tiếp | 0 | 0 | 30 | 30 |
| **Tổng `10, 11`** | **0** | **105** | **60** | **165** |

Request 11 liền sau 10 nên không phải seek hay đợi quay thêm; chỉ mất 30 đơn vị truyền. Đổi thành request `10, 18`, sector 18 ở track giữa: sector 10 mất 135; sector 18 cần seek 40. Nếu không seek, hướng quay tới điểm bắt đầu sector 18 là 7 sector × 30 = 210 đơn vị. Trong 40 đơn vị seek, đĩa vẫn quay, nên thời gian chờ còn `210 − 40 = 170`; request 18 mất `40 + 170 + 30 = 240`, tổng trace là 375. Đây là lý do không cộng seek với một rotational delay tính như thể đĩa đứng yên.

### Ba request đơn trong bài tập

Với một request, đầu đọc xuất phát ở track ngoài và góc quay ban đầu là `0°`. Trên layout mặc định, block `b` nằm ở track `floor(b/12)` và sector `b mod 12`; mỗi sector rộng `30°`. Thời gian seek là `40 × số track cần đi`; trong lúc seek, đĩa vẫn quay. Góc đầu sector mục tiêu là `(180° + 30° × sector − 15°) mod 360°`.

| Request | Track/sector | Seek | Chờ quay | Transfer | Tổng |
| ---: | --- | ---: | ---: | ---: | ---: |
| `0` | ngoài / 0 | 0 | 165 | 30 | 195 |
| `6` | ngoài / 6 | 0 | 345 | 30 | 375 |
| `30` | trong / 6 | 80 | 265 | 30 | 375 |

Block 6 và 30 cùng mất 375 đơn vị nhưng vì nguyên nhân khác nhau: block 6 không cần seek nhưng phải chờ gần hết vòng; block 30 cần seek dài hơn nhưng seek làm đĩa quay một phần quãng đường tới sector.

### Đổi tốc độ seek và tốc độ quay

Giữ request `10,18`, FIFO, `R=1` và layout mặc định rồi chỉ đổi seek speed `S`. `T_seek=40/S`. Với request 18, khi `T_seek≤210`, đĩa quay đúng quãng còn lại trong khi đầu đọc seek: `T_rotation=210−T_seek`. Vì vậy tổng seek cộng chờ quay vẫn là 210; nhanh hơn seek không nhất thiết rút ngắn trace này. Khi `S=0,1`, seek mất 400 đơn vị, vượt qua vị trí sector mục tiêu; đĩa phải quay thêm một vòng tới lần xuất hiện kế tiếp.

| Seek speed `S` | Seek tới track giữa | Chờ quay của sector 18 | Transfer | Thời gian request 18 | Tổng trace `10,18` |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 40 | 170 | 30 | 240 | 375 |
| 2 | 20 | 190 | 30 | 240 | 375 |
| 4 | 10 | 200 | 30 | 240 | 375 |
| 8 | 5 | 205 | 30 | 240 | 375 |
| 10 | 4 | 206 | 30 | 240 | 375 |
| 40 | 1 | 209 | 30 | 240 | 375 |
| 0,1 | 400 | 170 | 30 | 600 | 735 |

Giờ giữ `S=1` và đổi tốc độ quay `R`. Thời gian chờ quay và truyền dữ liệu tăng theo `1/R`, còn seek vẫn mất 40. Ở trace này, cả request 10 và 18 đều mất thời gian quay/transfer gấp `1/R` lần so với `R=1`.

| Rotation speed `R` (độ/unit) | Request 10: chờ + truyền | Request 10 tổng | Request 18: seek + chờ + truyền | Request 18 tổng | Tổng trace |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | `105 + 30` | 135 | `40 + 170 + 30` | 240 | 375 |
| 0,5 | `210 + 60` | 270 | `40 + 380 + 60` | 480 | 750 |
| 0,1 | `1050 + 300` | 1350 | `40 + 2060 + 300` | 2400 | 3750 |
| 0,01 | `10500 + 3000` | 13500 | `40 + 20960 + 3000` | 24000 | 37500 |

Đây là kết quả riêng của trace và layout đã nêu. Khi đổi `S` hoặc `R` trên trace khác, thứ tự SATF cũng có thể đổi vì tỷ trọng giữa seek và rotation đã thay đổi.

### Thay tốc độ cho các workload trong bài tập 1–3

Bảng dưới đây giữ FIFO, skew 0 và các block list trong bài tập. Trong mỗi ô của bảng `S`, thứ tự là `seek / rotation / tổng`; transfer không đổi theo `S` và lần lượt là 30 đơn vị cho block 30, 90 cho `7,30,8`, và 120 cho `10,11,12,13`. Hai request đơn `0` và `6` cùng track với đầu đọc nên đổi `S` không làm thay đổi thời gian.

| Seek speed `S` | `30` | `7,30,8` | `10,11,12,13` (skew 0) |
| ---: | --- | --- | --- |
| 1 | 80 / 265 / 375 | 160 / 545 / 795 | 40 / 425 / 585 |
| 2 | 40 / 305 / 375 | 80 / 625 / 795 | 20 / 445 / 585 |
| 4 | 20 / 325 / 375 | 40 / 305 / 435 | 10 / 455 / 585 |
| 8 | 10 / 335 / 375 | 20 / 325 / 435 | 5 / 460 / 585 |
| 10 | 8 / 337 / 375 | 16 / 329 / 435 | 4 / 461 / 585 |
| 40 | 2 / 343 / 375 | 4 / 341 / 435 | 1 / 464 / 585 |
| 0,1 | 800 / 265 / 1095 | 1600 / 545 / 2235 | 400 / 425 / 945 |

Seek nhanh hơn làm thời gian seek giảm, nhưng đĩa vẫn quay nên rotational delay thường tăng bù lại. Riêng `7,30,8`, đổi `S` từ 2 sang 4 làm tổng giảm từ 795 xuống 435 vì thời điểm đến track trong đổi pha sector; tổng thời gian không chỉ là seek distance chia cho tốc độ.

Ở câu 3, seek speed vẫn là `S=1`. Mỗi ô là `seek / rotation / transfer = tổng`; cột `R=1` cho thấy cấu hình mặc định.

| Request list | `R=1` | `R=0,5` | `R=0,1` | `R=0,01` |
| --- | --- | --- | --- | --- |
| `0` | 0 / 165 / 30 = 195 | 0 / 330 / 60 = 390 | 0 / 1650 / 300 = 1950 | 0 / 16500 / 3000 = 19500 |
| `6` | 0 / 345 / 30 = 375 | 0 / 690 / 60 = 750 | 0 / 3450 / 300 = 3750 | 0 / 34500 / 3000 = 37500 |
| `30` | 80 / 265 / 30 = 375 | 80 / 610 / 60 = 750 | 80 / 3370 / 300 = 3750 | 80 / 34420 / 3000 = 37500 |
| `7,30,8` | 160 / 545 / 90 = 795 | 160 / 1250 / 180 = 1590 | 160 / 3290 / 900 = 4350 | 160 / 34340 / 9000 = 43500 |
| `10,11,12,13` (skew 0) | 40 / 425 / 120 = 585 | 40 / 890 / 240 = 1170 | 40 / 4610 / 1200 = 5850 | 40 / 46460 / 12000 = 58500 |

Khi `R` giảm, mỗi sector truyền lâu hơn và thời gian chờ quay tăng; seek không đổi, nhưng đĩa quay ít hơn trong lúc seek nên rotational delay không tăng đúng cùng một tỷ lệ. Các bảng là phép tính theo góc và công thức simulator, không phải số đo ổ cứng vật lý.

### Bài tập `7,30,8`: SSTF và SATF có thể trùng nhau

Trong layout mặc định, block 7 và 8 nằm ở track ngoài; block 30 ở track trong. Với đầu đọc ban đầu ở track ngoài, cả SSTF lẫn SATF chọn 7 trước, rồi 8, rồi 30. Ở riêng trace này, hai policy khác tên nhưng cho cùng lịch:

| Policy và thứ tự | Request | Seek | Chờ quay | Transfer | Thời gian |
| --- | ---: | ---: | ---: | ---: | ---: |
| FIFO: `7→30→8` | 7 | 0 | 15 | 30 | 45 |
|  | 30 | 80 | 220 | 30 | 330 |
|  | 8 | 80 | 310 | 30 | 420 |
| **Tổng FIFO** |  | **160** | **545** | **90** | **795** |
| SSTF/SATF: `7→8→30` | 7 | 0 | 15 | 30 | 45 |
|  | 8 | 0 | 0 | 30 | 30 |
|  | 30 | 80 | 190 | 30 | 300 |
| **Tổng SSTF/SATF** |  | **80** | **205** | **90** | **375** |

Con số trong bảng được tính theo công thức và mặc định của `disk.py`; đây không phải output của lần chạy simulator. Cả hai policy giảm thời gian so với FIFO trên trace này, nhưng trace chưa chứng minh chúng luôn tương đương.

### Một trace mà SATF thắng cách chọn SSTF của simulator

Giữ cùng layout, skew 0 và góc ban đầu, nhưng dùng hai block `[5,14]`. Block 5 là sector 5 ở track ngoài (bắt đầu tại 315°); block 14 là sector thứ ba ở track giữa (bắt đầu tại 225°). SSTF chọn block 5 vì nó cùng track với đầu đọc. SATF thấy block 5 cần `315 + 30 = 345` đơn vị, còn block 14 cần `40 + 185 + 30 = 255`, nên đi seek xa hơn trước:

| Policy và thứ tự | Request | Seek | Chờ quay | Transfer | Thời gian |
| --- | ---: | ---: | ---: | ---: | ---: |
| SSTF: `5→14` | 5 | 0 | 315 | 30 | 345 |
|  | 14 | 40 | 200 | 30 | 270 |
| **Tổng SSTF** |  | **40** | **515** | **60** | **615** |
| SATF: `14→5` | 14 | 40 | 185 | 30 | 255 |
|  | 5 | 40 | 20 | 30 | 90 |
| **Tổng SATF** |  | **80** | **205** | **60** | **345** |

SATF giảm 270 đơn vị trên trace này vì block 5 có thể được đọc ngay sau seek quay về track ngoài. Kết quả này giải thích khi nào thông tin góc quay làm thay đổi lựa chọn; không suy ra mọi queue sẽ có cùng lợi ích.

### SATF chọn tốt ở bước kế tiếp, không tối ưu cả lịch

Một trace tự tính theo cùng mô hình làm rõ giới hạn greedy. Giả sử track ngoài ở góc `0°`, skew bằng 0, tất cả request đã có sẵn, seek giữa hai track mất 40, quay 1° mỗi đơn vị và truyền một sector mất 30. Block 0 là sector đầu track ngoài, block 1 là sector kế tiếp, block 14 là sector thứ ba track giữa. Với góc bắt đầu sector tương ứng là 165°, 195° và 225°:

| Lịch | Request | Seek | Chờ quay | Transfer | Tổng request |
| --- | ---: | ---: | ---: | ---: | ---: |
| SATF tham lam | 0 | 0 | 165 | 30 | 195 |
|  | 1 | 0 | 0 | 30 | 30 |
|  | 14 | 40 | 320 | 30 | 390 |
| **Tổng lịch tham lam `0→1→14`** |  | **40** | **485** | **90** | **615** |
| Một lịch biết toàn bộ trace trước | 14 | 40 | 185 | 30 | 255 |
|  | 0 | 40 | 230 | 30 | 300 |
|  | 1 | 0 | 0 | 30 | 30 |
| **Tổng lịch `14→0→1`** |  | **80** | **415** | **90** | **585** |

Lúc đầu SATF thấy request 0 hoàn tất sớm nhất nên chọn nó. Nhưng làm vậy đưa pha quay tới vị trí khiến request 14 phải đợi 320 đơn vị. Lịch `14→0→1` tốn thêm một lần seek nhưng hoàn tất sớm hơn 30 đơn vị. Đây là phép tính tay theo công thức dự đoán của simulator, không phải output của một lần chạy; trong sáu thứ tự cố định của trace này, `14→0→1` là nhanh nhất. Kết quả phụ thuộc chính xác vào layout, pha quay, seek rate và việc mọi request đã nằm trong queue.

### Track skew bù cho thời gian seek

Xét request tuần tự `10,11,12,13` với layout mặc định. Track ngoài chứa block `0–11`, track giữa chứa `12–23`; mỗi sector rộng `30°`. Đọc block 10 rồi 11 mất `105 + 30 + 30 = 165` đơn vị. Đầu đọc bắt đầu seek sang track giữa, mất `40/S` đơn vị; đĩa vẫn quay trong lúc seek.

Không có skew, block 12 bắt đầu đúng tại ranh giới mà block 11 kết thúc. Nhưng tới khi đầu đọc sang track giữa, đĩa đã quay qua ranh giới đó. Track skew dịch các sector trên track giữa đi `k × 30°`, với `k` là `-o`.

| Seek speed `S` | Thời gian seek | Góc quay trong seek (`R=1`) | Skew tốt nhất `k` | Chờ thêm trước block 12 | Tổng `10,11,12,13` |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 40 | 40° | 2 | 20 | 285 |
| 2 | 20 | 20° | 1 | 10 | 255 |
| 4 | 10 | 10° | 1 | 20 | 255 |

Với `S=1`, nếu chọn `k=1`, sector 12 đã đi qua trước khi seek xong và phải chờ gần một vòng; `k=2` đặt sector đó đến sau thời điểm seek kết thúc 20 đơn vị. Block 13 nằm liền kề nên được truyền ngay sau block 12. Với `S=2`, một sector skew là đủ và còn 10 đơn vị chờ; với `S=4`, một sector skew để lại 20 đơn vị chờ. Tổng trong bảng gồm cả seek, chờ quay và bốn lần truyền sector.

Trong layout đồng đều, góc đĩa quay trong seek là `α = R × d / S`, với `d` là khoảng cách giữa hai track và `R` là tốc độ quay tính theo độ mỗi đơn vị thời gian. Nếu `α` nhỏ hơn một vòng, skew gần nhất không làm sector mục tiêu đi qua trước lúc seek kết thúc là `k = ceil(α / θ)`, trong đó `θ` là góc mỗi sector trên track đích. Với layout bất kỳ, gọi `φ_end` là góc đĩa khi request trước kết thúc, `T_seek=d/S`, `φ₀` là góc bắt đầu sector đích khi chưa dịch, và `m` là hệ số dịch track (track giữa có `m=1`, track trong có `m=2` trong simulator). Ta chọn số nguyên `k≥0` để cực tiểu hóa:

`W(k) = ((φ₀ + m × k × θ − (φ_end + R × T_seek)) mod 360) / R`

Đây là thời gian chờ quay sau seek; công thức dùng phép modulo để xử lý trường hợp sector đã đi qua hoặc seek kéo dài qua một vòng. Đây là tham số của mô hình, không phải quy tắc cố định cho mọi ổ đĩa.

### Zoning làm thay đổi dung lượng và băng thông theo track

Trong `-z 10,20,30`, mỗi sector chiếm lần lượt `10°`, `20°`, `30°` trên track ngoài, giữa và trong. Vì một vòng có `360°`, ba track lần lượt chứa `36`, `18`, `12` sector. Với tốc độ quay mặc định `R=1°/đơn vị thời gian`, thời gian truyền một sector là `θ/R`; băng thông tuần tự là số sector trong một vòng chia cho thời gian quay hết vòng:

| Track | Góc mỗi sector `θ` | Sector mỗi vòng `360/θ` | Thời gian một vòng | Băng thông tuần tự |
| --- | ---: | ---: | ---: | ---: |
| Ngoài | 10° | 36 | 360 | 0,1 sector/đơn vị thời gian |
| Giữa | 20° | 18 | 360 | 0,05 sector/đơn vị thời gian |
| Trong | 30° | 12 | 360 | 0,0333 sector/đơn vị thời gian |

Track ngoài có băng thông theo sector cao gấp ba track trong vì nó truyền một sector trong 10 thay vì 30 đơn vị. Nếu so theo byte/giây, cần giả định kích thước sector bằng nhau; khi đó tỷ lệ này cũng là tỷ lệ băng thông byte trong mô hình.

Có một chi tiết cần biết khi dùng lệnh ngẫu nhiên của bài tập. Trong mã `disk.py` đã kiểm tra, layout này đánh số track ngoài `0–35`, giữa `36–53`, trong `54–65`, nhưng `maxBlock` được gán bằng `54`. Vì `-A 5,-1,0` sinh block từ `0` đến `53`, ví dụ đó không lấy request trên track trong. Muốn mẫu ngẫu nhiên có thể chọn cả ba track, dùng giới hạn trên độc quyền `-A 5,66,0`. Đây là hành vi của phiên bản mã đã kiểm tra; các phép tính băng thông ở trên không phụ thuộc vào cách sinh request.

**Tự suy luận:** nếu tốc độ quay tăng từ `1` lên `2°/đơn vị thời gian`, băng thông sector thay đổi thế nào? Mỗi sector mất một nửa thời gian để đi qua đầu đọc, nên băng thông của cả ba track tăng gấp đôi: `0,2`, `0,1` và `0,0667` sector/đơn vị thời gian. Số sector mỗi vòng không đổi.

## SCAN/elevator

SCAN di chuyển đầu đọc theo một hướng phục vụ các request trên đường, rồi quay lại như thang máy. C-SCAN chỉ phục vụ theo một hướng rồi trở về đầu mà không phục vụ trên đường quay lại, giúp cơ hội được ghé thăm đều hơn giữa vùng trong và ngoài. F-SCAN cố định tập request cho một lượt quét; request mới đến được giữ trong hàng đợi kế tiếp thay vì chen vào lượt đang chạy. Các biến thể này hạn chế starvation của SSTF nhưng vẫn không tính chính xác rotational delay.

### Theo dõi một sweep khi request mới xuất hiện

Đánh số track từ `0` ở ngoài đến `10` ở trong. Đầu đọc đang ở track `2`, đi vào trong; request cũ ở track `8`. Khi đầu đọc đã qua track `6`, một request mới tới track `4`:

| Chính sách | Phần tiếp theo của đường đi | Khi request track `4` được xét |
| --- | --- | --- |
| SCAN | Tiếp tục tới request `8` và đầu trong `10`, rồi quay ra | Track `4` đã nằm sau đầu đọc trong sweep hiện tại, nên chờ lượt quay về. |
| F-SCAN | Hoàn tất tập request đã đóng băng cho sweep này | Request `4` nằm ở hàng đợi kế tiếp; request mới khác không thể liên tục chen vào tập đang phục vụ. |
| C-SCAN | Phục vụ theo chiều `0→10`, rồi quay về `0` mà không phục vụ | Bắt đầu sweep theo chiều phục vụ kế tiếp từ đầu ngoài rồi mới gặp track `4`. |

Nếu lặp đường đi, SCAN qua track giữa theo cả hai chiều (`0→10→0`), còn C-SCAN chỉ phục vụ khi đi `0→10` rồi đặt lại đầu đọc. Vì thế SCAN có thể ghé vùng giữa thường xuyên hơn hai đầu; C-SCAN làm khoảng cách giữa các lượt phục vụ theo vị trí đều hơn trong mô hình này. Đây là giải thích hình học của policy, không phải bảo đảm độ trễ bằng nhau dưới mọi phân bố request hay thời gian seek.

Scheduler có thể gộp hai request liền kề thành một request lớn để giảm overhead. Một scheduler **work-conserving** phát request ngay khi thiết bị sẵn sàng và có việc đang chờ. Ngược lại, scheduler đôi khi cố ý giữ request lại trong một khoảng ngắn để chờ thêm dữ liệu. Đây là quyết định **non-work-conserving**: trong lúc chờ, thiết bị có thể rảnh dù hàng đợi đã có request.

### Khi “rảnh” chỉ là khoảng nghỉ giữa hai lần đọc

Ứng dụng đồng bộ thường gửi một request, đợi nó hoàn tất, tính toán một lúc rồi mới gửi request tiếp theo. Tại đúng thời điểm request đầu hoàn tất, scheduler chưa thấy request kế tiếp của ứng dụng đó. Nếu một ứng dụng khác đang có request xa hơn, scheduler work-conserving sẽ phát request kia ngay; khi request tuần tự của ứng dụng đầu xuất hiện sau đó, đầu đọc có thể phải quay lại. Iyer và Druschel gọi sự nhầm lẫn này là **deceptive idleness**: ứng dụng có vẻ không còn việc vì chưa gửi request tiếp theo, dù nó sắp gửi. Hiện tượng cần có nhiều tiến trình I/O cạnh tranh, request đĩa không thể bị ngắt giữa chừng và scheduler phát ngay request đang chờ.

Giả sử block `40` và `41` nằm liền nhau, còn request của B ở block `900`. Các block chỉ biểu diễn vị trí tương đối; bảng không đo thời gian của ổ thật:

| Mốc | Trạng thái | Work-conserving | Anticipatory |
| --- | --- | --- | --- |
| Request của A tới block `40` vừa xong | A tính toán ngắn; B đang chờ block `900` | Phát block `900` ngay | Chờ A trong tối đa một khoảng dự đoán `τ` |
| A gửi block `41` trước `τ` | Request kế tiếp của A đã lộ ra | Request `900` có thể đang chạy và không thể bị giành lại; `41` phải chờ rồi có thể cần seek ngược | Phục vụ `41` kế tiếp khi còn ở gần block `40`, rồi mới xét B |
| Hết `τ` mà A chưa gửi tiếp | Chưa có request tuần tự mới từ A | Tiếp tục chính sách hiện tại | Hết chờ và phát request của B |

Khoảng chờ có thể làm đĩa rảnh trong chốc lát, nhưng nếu request kế tiếp của A đến kịp thì tránh được một lần rời xa vùng dữ liệu liền kề. Vì vậy một lượt chờ ngắn đôi khi giảm tổng thời gian hơn là luôn phát request ngay. Cái giá là B bị trì hoãn; nếu A không gửi tiếp trước `τ`, khoảng chờ chỉ làm tăng latency. `τ` phải cân đối xác suất request kế tiếp với chi phí để thiết bị rảnh; paper gốc mô tả thời gian chờ thích nghi theo scheduler, không đưa ra một giá trị đúng cho mọi workload. Ý tưởng này được trình bày trong [OSTEP §37.5](https://pages.cs.wisc.edu/~remzi/OSTEP/file-disks.pdf) và nghiên cứu gốc của [Iyer và Druschel tại SOSP 2001](https://sosp.org/2001/papers/iyer.pdf), được triển khai/thử nghiệm trong bối cảnh FreeBSD thời đó. Đây là nguyên lý lịch sử về HDD và I/O đồng bộ, không phải khẳng định rằng Linux hay SSD/NVMe hiện nay mặc định dùng cùng policy.

**Tự kiểm tra:** vì sao scheduler có thể để đĩa tạm rảnh khi B đã có request đang chờ? **Lời giải:** Nó đang chờ xem A có gửi request tuần tự ngay sau khoảng tính toán ngắn không. Nếu A gửi trước `τ`, phục vụ A trước có thể tránh một lần seek đi rồi quay lại; nếu A không gửi, hết `τ` thì phát B. Đây là đánh đổi giữa locality và latency của B, không phải quy tắc chờ trong mọi tình huống.

### OS và controller cùng xếp lịch, nhưng nhìn các hàng đợi khác nhau

Ở mô hình cũ trong sách, OS giữ các request đang chờ, chọn một request để gửi xuống ổ, rồi đợi nó hoàn tất mới chọn request tiếp theo. Khi mỗi lần chỉ có một request đang chạy, thiết bị không có nhiều lựa chọn để đổi thứ tự.

Với ổ có thể nhận nhiều request đang chờ, OS có thể chọn một nhóm ứng viên mà nó cho là hợp lý và gửi cả nhóm xuống controller. Con số 16 trong sách chỉ là ví dụ về kích thước nhóm, không phải giới hạn cố định. OS thường chỉ thấy block logic và không biết chính xác đầu đọc đang ở đâu hoặc pha quay hiện tại là gì. Controller biết thêm trạng thái nội bộ này, nên có thể chọn thứ tự phục vụ tốt hơn theo positioning time **trong số request đã được gửi**. Vì thế, thứ tự submit từ OS không nhất thiết là thứ tự ổ hoàn tất; request còn nằm trong hàng đợi của OS thì controller chưa thể chọn.

Trước khi đổi thứ tự, scheduler có thể gộp các request liền kề để giảm số I/O riêng lẻ. Chẳng hạn, hàng đợi `[đọc 33], [đọc 8], [đọc 34]` có thể thành hai ứng viên `[đọc 33–34], [đọc 8]`. Scheduler tối ưu thứ tự giữa hai ứng viên đã gộp; controller vẫn chỉ biết và sắp lịch phần OS đã gửi xuống. Không có đủ thông tin về vị trí đầu đọc và thời điểm request để kết luận ứng viên nào sẽ chạy trước trong ví dụ này.

Đây là mô hình phân chia công việc mà OSTEP dùng để giải thích nhiều request đang chờ, không phải lời khẳng định rằng mọi thiết bị hiện nay dùng cùng policy hoặc cùng giới hạn queue. Nhiều ứng viên hơn cho controller thêm cơ hội sắp thứ tự và tận dụng phần cứng; đổi lại, request có thể nằm chờ lâu hơn trước khi được phục vụ.

**Tự kiểm tra:** OS submit request `A` trước `B`, nhưng controller hoàn tất `B` trước. Có thể kết luận thiết bị vi phạm thứ tự I/O không? **Lời giải:** chưa. Nếu cả hai là request độc lập đang cùng chờ, controller có thể phục vụ `B` trước theo trạng thái nội bộ. Muốn buộc thứ tự, tầng gửi cần một ordering contract; nếu còn yêu cầu dữ liệu sống sót sau mất điện, cần thêm cơ chế durability thích hợp. Thứ tự gọi submit tự nó không chứng minh thứ tự hoàn tất.

SATF nhìn trước trong một **cửa sổ request** có giới hạn. Trong simulator OSTEP, `-w N` giới hạn lựa chọn ở N request đang chờ đầu tiên; nó không tự chờ để gom đủ N request. Với `-w 1`, chỉ có một ứng viên nên policy không thể đổi thứ tự đến. Cửa sổ lớn hơn có thể chọn vị trí tốt hơn nhưng làm tăng số ứng viên phải tính và có thể khiến request ngoài cửa sổ chờ lâu.

`BSATF -w N` chia hàng đợi theo các nhóm N request: chọn thứ tự thuận lợi bên trong nhóm hiện tại, rồi mới mở nhóm kế tiếp sau khi nhóm trước hoàn tất. Điều này ngăn request mới hơn liên tục vượt một request cũ nằm ở nhóm trước. Nó không bảo đảm một deadline hay độ trễ tối đa: một request vẫn có thể đợi các request trước nó trong nhóm phục vụ xong, và thời gian phục vụ mỗi request vẫn biến động. SATF/BSATF đều là heuristic greedy; tối ưu lần chọn kế tiếp không bảo đảm tối thiểu tổng thời gian của cả lịch.

Ta có thể tạo workload khiến SATF liên tục trì hoãn một request cụ thể. Giữ layout mặc định và ban đầu đưa block 30 cùng block 0 vào queue; sau đó lần lượt đưa các block `1,2,…,11,0` vào bằng danh sách request đến muộn `-l`, rồi lặp chuỗi này đủ nhiều lần. Block 30 nằm trên track trong; các block 0–11 nằm liên tiếp trên track ngoài.

Với `SATF` và cửa sổ đủ lớn, lần đầu nó chọn block 0: mất 195 đơn vị, trong khi chuyển sang block 30 ước tính 375. Sau block 0, request muộn số 1 đã được thêm. Block 1 kế tiếp sẵn sàng ngay nên tốn 30 đơn vị; tương tự các block tiếp theo trên track ngoài. Mỗi lần một request được chọn, simulator mới thêm một request muộn nữa. Vì chuỗi tiếp tục quay đúng theo thứ tự sector, request gần luôn sẵn sàng sau 30 đơn vị, còn block 30 phải seek rồi chờ quay. Một danh sách hữu hạn có thể làm block 30 chờ rất lâu; với luồng đến vô hạn có cùng mẫu, nó có thể chờ vô hạn.

Với `BSATF -w 2`, cửa sổ đầu tiên là `[30,0]`. Nó chọn 0 trước, nhưng sau đó phải phục vụ 30 trước khi mở nhóm `[1,2]`, dù request 1 có thể được đọc ngay. Như vậy BSATF đặt giới hạn cho việc request mới vượt qua request cũ theo thứ tự đến, đổi lại có thể chờ và seek nhiều hơn SATF. Đây là trace chọn request suy ra từ mã nguồn và mô hình layout, không phải output của lần chạy; nhóm lớn hơn giảm một số lần đổi track nhưng cho phép request cũ chờ lâu hơn.

### Bài tập: cửa sổ SATF lớn đến đâu là đủ?

Câu 8 yêu cầu chạy 1.000 request ngẫu nhiên với SATF, đổi `-w` từ 1 đến 1.000 rồi vẽ tổng thời gian. Mình chạy `disk.py` upstream đã kiểm tra với seed 1, 2, 3 và các cửa sổ `1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1000`, dùng `-a -1 -A 1000,-1,0 -p SATF -w N -c -s SEED`; `N` là cửa sổ trong bảng, còn `SEED` lần lượt là 1, 2, 3. Mỗi số trong bảng là trung bình tổng thời gian của ba lần chạy.

![Thời gian mô phỏng trung bình khi tăng cửa sổ request SATF](/images/notes/operating-system/disk-window-performance-vi.svg)

| Cửa sổ `-w` | Lệnh trong sách: thời gian trung bình | Chạy kiểm tra đủ ba track: thời gian trung bình |
| ---: | ---: | ---: |
| 1 | 224.075 | 237.385 |
| 2 | 148.395 | 166.315 |
| 4 | 101.855 | 118.125 |
| 8 | 70.675 | 83.685 |
| 16 | 52.655 | 62.815 |
| 32 | 43.415 | 50.005 |
| 64 | 38.285 | 42.125 |
| 128 | 36.515 | 39.755 |
| 256 | 36.365 | 38.575 |
| 512 | 36.245 | 38.475 |
| 1.000 | 36.245 | 38.355 |

Với lệnh trong sách, cửa sổ 128 có tổng thời gian cao hơn cửa sổ 1.000 khoảng 0,75%; cửa sổ 256 cao hơn khoảng 0,34%. Trong ba seed này, cửa sổ 512 và 1.000 cho cùng tổng. Ở phép kiểm tra có cả ba track, mức giảm chậm hơn: cửa sổ 256 cao hơn kết quả 1.000 khoảng 0,57%, còn 512 cao hơn khoảng 0,31%. Đây là kết quả của ba seed ngẫu nhiên, không phải ngưỡng đúng cho mọi workload.

Mã `disk.py` đã kiểm tra có lỗi phạm vi liên quan đến thí nghiệm: layout mặc định có 36 block nhưng giới hạn trên mặc định của bộ sinh request là 24, nên lệnh trong sách chỉ lấy block 0–23 và không bao giờ chạm track trong. Đường thứ hai trên đồ thị là phép kiểm tra độ nhạy dùng `-A 1000,36,0` để cả ba track đều có thể xuất hiện. Phân phối workload đổi theo, vì vậy hãy so mỗi đường với kết quả cửa sổ đầy của chính đường đó, không coi hai tổng tuyệt đối là cùng một workload.

Khi `-w 1`, tại mỗi quyết định chỉ có một request đủ điều kiện; vì vậy FIFO, SSTF, SATF và BSATF không thể chọn thứ tự khác nhau trên cùng trace. Điều này đã được xác nhận bằng lệnh mô phỏng với seed 1. Cửa sổ lớn hơn cho SATF thêm lựa chọn để đổi thứ tự request đang chờ, giúp giảm mạnh tổng thời gian lúc đầu rồi lợi ích giảm dần. Kết quả còn phụ thuộc block đến, pha quay và các giả định của simulator.

## Thực hành: đo thứ tự phục vụ

Giữ nguyên trace request rồi tính riêng seek, rotational delay và transfer time cho từng request. Đổi seek rate và tốc độ quay để xem phần nào chi phối tổng thời gian; so FCFS, SSTF và SATF trên cùng trace, nhất là khi request gần đầu đọc nhưng sector chưa quay tới. Thử các request liên tiếp qua ranh giới track rồi thêm track skew để tránh phải chờ vòng quay gần đủ sau seek. Với mô hình nhiều zone, tính bandwidth sectors/time cho từng vùng vì track ngoài có thể chứa nhiều sector hơn track trong.

Sau đó tăng/giảm số request scheduler được nhìn trước, tạo trace khiến một request xa liên tục bị đẩy lại, rồi so SATF với bounded SATF về throughput và thời gian chờ. Cuối cùng thử tìm trace mà lựa chọn greedy tốt nhất ở bước hiện tại làm tổng lịch chậm hơn một lịch khác. Những phép thử này giúp thấy rằng thông tin vị trí, kích thước cửa sổ, rotational delay và fairness đều ảnh hưởng quyết định; kết quả chỉ đúng trong giả định của mô hình, còn ổ thật có firmware, cache, geometry và queue riêng.

## Queue depth và latency

Queue sâu cho controller nhiều lựa chọn để sắp xếp và tận dụng song song, tăng throughput. Nhưng request phải chờ lâu hơn ở queue, tail latency tăng. NVMe có nhiều queue/cpu affinity; SATA/SCSI stack và controller có đặc tính khác.

## Tóm tắt

- Disk scheduler sắp request để cân bằng locality, fairness và throughput.
- SSTF giảm seek trong mô hình nhưng có thể starve request xa.
- SCAN/elevator phục vụ theo hướng, giảm dao động đầu đọc.
- Queue depth cao có thể tăng throughput nhưng xấu latency.
- Chính sách phụ thuộc HDD/SSD, controller và kernel.

## Tự kiểm tra

**SSTF luôn công bằng nhất?** Không; request xa có thể chờ lâu.

**Request gần hơn theo cylinder có luôn hoàn tất sớm hơn?** Không. Nếu nó phải chờ sector quay gần trọn vòng, SATF có thể chọn request xa hơn nhưng sẵn sàng sớm hơn.

**Queue depth tối đa luôn nhanh nhất?** Không; latency và contention có thể tăng.

**SSD không cần queue scheduling?** Vẫn cần quản lý queue và mức song song, dù không có seek cơ học.

## Đọc tiếp

RAID ghép nhiều device, thêm trade-off parity, redundancy và rebuild.

## Nguồn đối chiếu

OSTEP, chương 37, *Hard Disk Drives*, PDF trang 423–436 và bài tập trang 438–439. Mặc định và cách chọn policy được đối chiếu với [README chính thức của simulator `file-disks`](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/file-disks/README.md) và [mã `disk.py`](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/file-disks/disk.py). Phép tính Q1–Q7 và trace Q9–Q10 được suy ra từ mã nguồn; tổng thời gian Q8 là kết quả chạy simulator đã kiểm tra với seed 1–3. Output mô phỏng không đại diện cho hiệu năng ổ đĩa thật.

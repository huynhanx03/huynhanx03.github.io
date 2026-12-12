---
title: "Lottery và stride: theo dõi share qua từng lượt"
category: "Operating System"
tags: ["operating-system", "scheduling", "fairness"]
description: "Tính xác suất lottery, tìm ticket thắng, đo độ lệch ngắn hạn và lần theo pass của stride scheduling."
updated: 2026-10-29
translationKey: "operating-system/lottery-scheduling-stride"
---

Giả sử A cần nhận khoảng 75% lượt CPU, còn B nhận 25%. Ta có thể cho A ticket từ `0` đến `74`, B ticket từ `75` đến `99`, rồi rút một số trong 100 ticket ở mỗi quantum. Nếu rút 63, A chạy; nếu rút 85, B chạy. Qua nhiều lượt, xác suất kỳ vọng theo tỷ lệ ticket; ở một cửa sổ ngắn, hai job có thể nhận tỷ lệ khác đáng kể.

## Theo một chuỗi lottery thay vì chỉ nhìn tỷ lệ kỳ vọng

OSTEP đưa ra 20 ticket thắng cho ví dụ A=75 ticket, B=25: `63, 85, 70, 39, 76, 17, 29, 41, 36, 39, 10, 99, 68, 83, 63, 62, 43, 0, 49, 49`. Các giá trị nhỏ hơn 75 thuộc A, còn lại thuộc B. Đếm chuỗi này được A thắng 16 lần, B thắng 4 lần: quan sát là 80/20, trong khi kỳ vọng là 75/25.

Lottery không “sửa” kết quả để đúng tỷ lệ sau mỗi quantum. Khi có thêm nhiều lần rút độc lập, tỷ lệ quan sát thường gần tỷ lệ kỳ vọng hơn, nhưng không có thời điểm hữu hạn nào bảo đảm chính xác. Một job cũng có thể thua liên tiếp nhiều lần; do đó lottery không đưa ra giới hạn chờ cứng hay bảo đảm deadline.

Randomness có vài lợi ích trong mô hình: quyết định nhẹ, chỉ cần ticket thay vì cập nhật chính xác lượng CPU đã nhận của mọi job sau mỗi lượt, và ít bị mắc vào một số mẫu tuần hoàn cố định. Nhưng ngẫu nhiên không loại bỏ biến động; một lựa chọn ngẫu nhiên vẫn có thể tạo tail wait dài ở một lần chạy cụ thể.

## Tìm ticket thắng trong danh sách

Giả sử danh sách có A=100 ticket, B=50 và C=250; tổng là 400. Lottery chọn `winner=300` trong miền từ 0 đến 399. Ticket được chia thành các khoảng nửa kín:

| Job | Khoảng ticket | Tổng cộng dồn sau job |
| --- | --- | ---: |
| A | `[0, 100)` | 100 |
| B | `[100, 150)` | 150 |
| C | `[150, 400)` | 400 |

300 thuộc khoảng của C, nên C chạy. Cách cài đặt trực tiếp cộng dồn số ticket khi duyệt danh sách đến khi tổng **lớn hơn** winner; độ phức tạp là `O(n)` với `n` job. Sắp job nhiều ticket lên trước có thể giảm số node duyệt trung bình trong một số phân bố, nhưng không đổi xác suất thắng. Danh sách không cân bằng cũng không làm job đứng đầu có thêm cơ hội nếu miền ticket và tổng cộng dồn được tính đúng.

Một lỗi biên dễ mắc là chọn số trong `[0, total]` thay vì `[0, total)`. Nếu winner có thể bằng `total`, không có khoảng ticket nào chứa nó. Hãy kiểm tra miền random và điều kiện `cumulative > winner` cùng nhau.

## Fairness trong một mẫu cụ thể

Để minh họa độ lệch khi hai job có ticket bằng nhau, sách định nghĩa `U = thời điểm job hoàn tất trước / thời điểm job còn lại hoàn tất`. Nếu hai job cùng độ dài 10 nhưng job đầu xong ở 10 còn job kia ở 20, `U=10/20=0.5`; nếu kết thúc gần nhau, U gần 1. Đây là metric đặc thù cho thí nghiệm hai job bằng nhau, không phải định nghĩa công bằng chung cho mọi scheduler.

Trong thí nghiệm ở sách, hai job có 100 ticket mỗi job và cùng độ dài `R`; mô phỏng 30 lần cho từng độ dài từ 1 đến 1000 quantum. Khi job ngắn, một bên thường kết thúc trước khá xa và U trung bình thấp; khi `R` lớn, U trung bình tiến gần 1. Một lần chạy riêng vẫn có thể lệch. Khi quantum tăng, số lần rút thăm trong cùng khối lượng CPU giảm, nên kết quả hoàn tất cũng cần được so trong điều kiện quantum đã ghi rõ.

## Stride biến xác suất thành tiến độ có thể theo dõi

**Stride scheduling** gán mỗi job một stride tỷ lệ nghịch với ticket. Chọn một hằng số lớn `K`; `stride = K / tickets`. Mỗi job giữ `pass`, ban đầu trong ví dụ là 0. Mỗi lượt, scheduler chọn job có pass thấp nhất, chạy nó một quantum rồi cộng stride của job đó vào pass.

Với `K=10.000`, A=100 ticket có stride100, B=50 có stride200, C=250 có stride40. Tất cả bắt đầu ở pass0; khi hòa, chọn A trước trong ví dụ:

| Pass A trước lượt | Pass B trước lượt | Pass C trước lượt | Job được chọn | Pass của job sau lượt |
| ---: | ---: | ---: | --- | ---: |
| 0 | 0 | 0 | A | A=100 |
| 100 | 0 | 0 | B | B=200 |
| 100 | 200 | 0 | C | C=40 |
| 100 | 200 | 40 | C | C=80 |
| 100 | 200 | 80 | C | C=120 |
| 100 | 200 | 120 | A | A=200 |
| 200 | 200 | 120 | C | C=160 |
| 200 | 200 | 160 | C | C=200 |

Ở ranh giới này, mọi pass đều 200. Trong 8 lượt, A chạy 2, B chạy 1, C chạy 5; đúng tỷ lệ ticket `100:50:250 = 2:1:5`. Khi pass hòa, thứ tự chọn phụ thuộc tie-breaker; bảng bắt đầu với quy tắc chọn A và sau đó các giá trị nhỏ nhất không hòa cho tới cuối chu kỳ.

Stride bớt dao động ngắn hạn vì scheduler theo dõi tiến độ tích lũy thay vì bốc thăm. Đổi lại, `pass` là state toàn cục cần quản lý. Nếu job mới luôn được gán pass0 khi các job khác đã đi xa, nó có thể được chạy liên tục cho đến khi bắt kịp. Cách đặt pass ban đầu là quyết định quan trọng; sách nêu đây là điểm lottery xử lý đơn giản hơn, vì lottery chỉ thêm ticket mới và cập nhật tổng.

## Share không phải priority tuyệt đối hay deadline

Ticket có ý nghĩa khi các job cùng runnable và tranh CPU. Job đang blocked vì I/O không được chạy chỉ vì ticket của nó nhiều. Ticket cũng không giải quyết sẵn bài toán gán share cho từng workload; người dùng có thể không biết ticket cần bao nhiêu, còn việc tự tăng ticket chỉ an toàn trong một nhóm tin cậy.

Các thuật toán proportional-share có ứng dụng khi cấp phần tài nguyên theo nhóm dễ xác định, chẳng hạn chia CPU giữa VM trong một host. Nhưng kết hợp I/O, lựa chọn share và latency người dùng làm bài toán thực phức tạp hơn. Sách lưu ý lottery/stride không trở thành lựa chọn phổ biến cho scheduler CPU đa dụng; MLFQ và những scheduler hệ thống khác xử lý hành vi đa dạng tự nhiên hơn. Đừng kết luận rằng MLFQ giống lottery hoặc mọi Linux scheduler dùng stride.

## Kiểm tra cơ chế

**A có 3 ticket, B có 1. Trong 8 lượt, A có thể chỉ thắng 4 lần không?** Có. A thắng với xác suất 3/4 ở mỗi lượt, nhưng tỷ lệ chính xác không được bảo đảm trong một mẫu ngắn.

**Với stride A=100, B=50, C=250 ticket và K=10.000, sau chu kỳ bảng trên, job nào có pass thấp nhất?** Không job nào; cả ba là 200. Lượt kế tiếp lại cần tie-breaker, rồi cộng stride của job được chọn.

**Vì stride cho tỷ lệ đúng sau chu kỳ, nó chắc chắn công bằng hơn lottery cho job mới?** Không. Nếu khởi tạo pass của job mới quá thấp, job đó có thể nhận quá nhiều lượt trước khi cân bằng. Mỗi thuật toán giải quyết state theo cách khác nhau.

## Bài tập lottery.py: từ seed đến công bằng

Seed cố định giúp lặp lại cùng workload và chuỗi rút thăm; nó không khiến lottery trở nên công bằng hơn. Với mặc định `-q 1`, ba lệnh dưới đây tái tạo đúng input và thời điểm hoàn tất mà thuật toán trong simulator cho ra:

```sh
./lottery.py -j 3 -s 1 -c
./lottery.py -j 3 -s 2 -c
./lottery.py -j 3 -s 3 -c
```

| Seed | Job được tạo, theo dạng `(CPU cần, ticket)` | Thời điểm hoàn tất theo job |
| ---: | --- | --- |
| 1 | J0 `(1,84)`, J1 `(7,25)`, J2 `(4,44)` | J0 `t=2`, J2 `t=6`, J1 `t=12` |
| 2 | J0 `(9,94)`, J1 `(8,73)`, J2 `(6,30)` | J0 `t=14`, J1 `t=22`, J2 `t=23` |
| 3 | J0 `(2,54)`, J1 `(3,60)`, J2 `(6,6)` | J1 `t=4`, J0 `t=5`, J2 `t=11` |

Ở seed 1, các job được chọn trong 6 lượt đầu là `J2, J0, J1, J2, J2, J2`. Vì vậy J0 chỉ cần 1 đơn vị CPU nhưng không hoàn tất ở `t=1`: nó được chọn ở lượt thứ hai, rồi xong tại `t=2`. Đây là điểm cần theo dõi khi tự giải: số ticket quyết định xác suất được chọn, còn thời điểm hoàn tất phụ thuộc vào cả chuỗi rút thăm.

### Ticket lệch nhau nhiều

Thử `./lottery.py -l 10:1,10:100 -c`. Với seed mặc định `0` và quantum 1, J1 thắng 10 lượt đầu và kết thúc tại `t=10`; sau đó J0 nhận 10 lượt còn lại và hoàn tất tại `t=20`. Trong lần chạy cụ thể này, J0 không chạy trước khi J1 xong.

Khi cả hai còn chạy, J0 thắng một lượt với xác suất `1/101`, J1 thắng với `100/101`. J1 cần 10 lượt thắng để hoàn tất, nên xác suất J0 không được chạy trước khi J1 hoàn tất là `(100/101)^10`; xác suất J0 được chạy ít nhất một lần là `1 - (100/101)^10 ≈ 9.47%`. Số lượt J0 kỳ vọng trước khi J1 xong là `10 × (1/100) = 0.1`. Một seed có thể cho J0 không lượt nào; seed khác có thể cho nó một vài lượt. Sau khi J1 hoàn tất, J0 còn lại vẫn được chạy đến xong trong workload hữu hạn này.

### Hai job bằng nhau và quantum lớn hơn

Với `./lottery.py -l 100:100,100:100 -s <seed> -c`, đặt `U = thời điểm job hoàn tất trước / thời điểm job còn lại hoàn tất`. Một mẫu 5 seed đầu cho kết quả:

| Seed | J0 hoàn tất | J1 hoàn tất | `U` |
| ---: | ---: | ---: | ---: |
| 1 | 200 | 196 | 0.980 |
| 2 | 200 | 190 | 0.950 |
| 3 | 196 | 200 | 0.980 |
| 4 | 200 | 199 | 0.995 |
| 5 | 200 | 181 | 0.905 |

Trung bình của năm lần này là `0.962`; đây chỉ là một mẫu nhỏ. Đổi quantum `q` làm số lần rút thăm trên cùng tổng lượng CPU thay đổi. Để thấy ảnh hưởng rõ hơn, giữ hai job dài 100, mỗi job có 100 ticket, rồi lấy `U` trung bình trên các seed `1..30`:

| Quantum `q` | `U` trung bình | Min–max trong 30 seed |
| ---: | ---: | ---: |
| 1 | 0.945 | 0.875–0.995 |
| 2 | 0.935 | 0.840–0.990 |
| 5 | 0.883 | 0.675–0.975 |
| 10 | 0.852 | 0.650–0.950 |
| 20 | 0.767 | 0.600–0.900 |

Trong mẫu này, quantum càng lớn thì càng ít lần rút thăm, mỗi quyết định lệch có tác động lâu hơn và thời điểm hoàn tất dễ cách xa nhau hơn. Đây là kết quả thực nghiệm của 30 seed đã chọn, không phải định luật rằng mọi seed đều giảm `U` khi đổi quantum.

Khi đọc thời điểm hoàn tất, hãy nhớ độ phân giải của simulator. Mỗi lượt làm đồng hồ tăng trọn `q`, kể cả khi job chỉ còn ít CPU hơn một quantum: với `timeleft=1` và `q=2`, job hết phần việc nhưng thời điểm hoàn tất được ghi ở cuối lượt, sau 2 đơn vị. Vì vậy, nếu thời gian chạy không chia hết cho quantum, simulator làm tròn thời điểm hoàn tất lên biên quantum; đây là quy ước của bài tập, không phải một quy tắc chung về lúc tiến trình thật kết thúc. Các bảng trên dùng job dài 100 và các quantum 1, 2, 5, 10, 20 đều chia hết 100, nên không có phần quantum cuối bị làm tròn.

### Vẽ lại Figure 9.2 và thêm stride

Để dựng đường lottery, với mỗi job length `R` từ 1 đến 1000, chạy 30 seed cho workload `R:100,R:100`; ở mỗi lượt lấy `U`, rồi vẽ trung bình `U` theo `R`. Khi `R` tăng, mỗi job có thêm nhiều lần rút thăm và đường trung bình thường tiến gần 1, dù các seed riêng lẻ vẫn dao động. Có thể lặp lại phép đo với ticket ratio khác, quantum khác, số job khác hoặc metric khác như độ lệch share và thời gian chờ dài nhất.

Với stride, hai job có cùng ticket, cùng runtime `R` quantum và tie-breaker cố định sẽ luân phiên. Một job xong sau `2R−1` quantum, job kia sau `2R`, nên `U=(2R−1)/(2R)`. Đường stride không có độ phân tán theo seed; nó bắt đầu ở `0.5` khi `R=1` rồi tiến đều về `1`. Kết quả này giả định hai job đến cùng lúc, ticket bằng nhau, một CPU, quantum 1 và chưa xét job mới được thêm với `pass` khởi tạo sai lệch.

## Câu hỏi chuyển giao

**Với workload 1 ticket so với 100 ticket, seed mặc định có cho J0 chạy trước J1 không?** Không: J1 thắng 10 lượt đầu. Điều đó không làm xác suất J0 bằng 0; xác suất J0 được chạy ít nhất một lần trước khi J1 xong là khoảng `9.47%`.

**Nếu quantum tăng từ 1 lên 20, hai job bằng ticket có còn nhận đúng 50/50 theo từng lượt không?** Xác suất chọn vẫn là 50/50 mỗi lần rút, nhưng chỉ có 10 lượt thay vì 200 cho cả workload; mỗi lượt giờ dài hơn, nên sai lệch về thời điểm hoàn tất có thể lớn hơn.

**Stride có cùng ngẫu nhiên theo seed không?** Không. Với cùng trạng thái khởi tạo và tie-breaker, lịch stride là xác định; thay đổi seed không đổi đường đi.

## Nguồn đối chiếu

*Operating Systems: Three Easy Pieces*, chương 9, §§9.1–9.7 (PDF 107–114), Figures 9.1–9.3; bài tập `lottery.py` tại PDF 116. Định dạng lệnh và seed được đối chiếu với [README chính thức](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-sched-lottery/README.md) và [mã nguồn simulator](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/cpu-sched-lottery/lottery.py). Các seed và thống kê trên được tính bằng cách phát lại thuật toán theo mã nguồn; kết quả seed 0 trong README đã khớp từng lượt. File simulator chính thức không được chạy trực tiếp; mẫu 30 seed không phải kết luận tổng quát.

## Đọc tiếp

[Chia CPU theo tỷ lệ](/vi/notes/operating-system/proportional-share-scheduling/) giải thích cách đặt share theo nhóm, ticket currency, transfer và giới hạn khi liên hệ sang Linux.

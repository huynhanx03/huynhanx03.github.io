---
title: "Xác suất cho thuật toán: đếm biến cố và kỳ vọng"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "intermediate"
translationKey: "data-structures-algorithms/probability-for-algorithms"
series: "Toán cho thuật toán"
seriesOrder: 8
tags: ["probability", "expectation", "conditional-probability", "randomized-algorithms"]
description: "Không gian mẫu, xác suất có điều kiện, Bayes và tính tuyến tính của kỳ vọng."
draft: false
updated: 2026-10-28
---

Một hash table được mô tả là có thời gian tra cứu O(1) kỳ vọng. Điều đó không có nghĩa mọi lần tra đều tốn như nhau. “Kỳ vọng” cần một nguồn ngẫu nhiên và một phân bố cụ thể; nếu không nói rõ, ta chưa biết đang lấy trung bình trên điều gì.

Bài này bắt đầu từ phép đếm có thể kiểm bằng tay rồi nối sang chi phí thuật toán. Bạn cần biết phân số và quy tắc đếm cơ bản. Các công thức giả định biến ngẫu nhiên rời rạc; ví dụ hữu hạn tránh vấn đề hội tụ của kỳ vọng vô hạn.

## Không gian mẫu phải mô tả kết quả cơ bản

Tung hai xúc xắc công bằng và độc lập tạo 36 cặp có thứ tự đồng khả năng. Tổng bằng 7 ứng với (1,6),(2,5),...,(6,1), có sáu cặp nên xác suất 1/6. Nếu chọn “tổng” làm kết quả rồi cho 11 tổng từ 2..12 xác suất bằng nhau, ta đã đổi sang một phân bố sai: tổng 7 có nhiều cách tạo hơn tổng 2.

Một **biến cố** là tập các kết quả cơ bản. Khi chúng đồng khả năng, `P(A)=|A|/|Ω|`. Nếu không đồng khả năng, phải cộng trọng số xác suất của từng kết quả thuộc A. “Chọn ngẫu nhiên hoán vị” thường ngầm chỉ mọi hoán vị đồng khả năng; “mỗi phần tử độc lập xuất hiện” lại là mô hình khác và cần nêu xác suất xuất hiện.

```note-visualization
{"id":"probability-outcomes","preset":"normal"}
```

## Xung khắc và độc lập trả lời hai câu hỏi khác nhau

Hợp A∪B nghĩa là ít nhất một biến cố xảy ra. Cộng P(A)+P(B) đã đếm giao hai lần, nên `P(A∪B)=P(A)+P(B)−P(A∩B)`.

Hai biến cố xung khắc không thể cùng xảy ra. Hai biến cố độc lập thỏa `P(A∩B)=P(A)P(B)`: biết một biến cố xảy ra không thay xác suất biến cố kia khi các điều kiện xác suất có nghĩa. Trong một lần tung xúc xắc, A={ra 1}, B={ra 2} xung khắc; nhưng không độc lập, vì giao có xác suất 0 trong khi tích là 1/36. Với xác suất dương ở cả hai, xung khắc loại trừ độc lập.

## Điều kiện thay đổi tập kết quả đang xét

`P(A|B)=P(A∩B)/P(B)` khi P(B)>0. Ta chỉ giữ các kết quả trong B rồi chuẩn hóa lại tổng xác suất về 1. Vì giao có thể viết theo hai chiều, suy ra Bayes:

`P(A|B)=P(B|A)P(A)/P(B)`.

Nếu A và phần bù của A chia hết không gian mẫu, xác suất toàn phần cho biết cách tính mẫu số:

`P(B)=P(B|A)P(A)+P(B|¬A)P(¬A)`.

Giả sử một kiểm thử phát hiện một loại lỗi hiếm trong 10.000 trường hợp: có 100 trường hợp thật sự lỗi, phát hiện 90%; trong 9.900 trường hợp không lỗi, tỷ lệ báo nhầm 5%. Số dương tính kỳ vọng là 90 thật và 495 nhầm. Trong một kết quả dương, tỷ lệ thật sự lỗi là `90/(90+495)≈15,38%`, dù khả năng phát hiện khi đã có lỗi là 90%.

Cùng kết quả qua xác suất: `P(lỗi)=0,01`, `P(dương|lỗi)=0,9`, `P(dương|không lỗi)=0,05`. Vậy `P(dương)=0,9·0,01+0,05·0,99=0,0585` và `P(lỗi|dương)=0,009/0,0585≈0,1538`. Tử số chỉ là trường hợp vừa có lỗi vừa báo dương; mẫu số gồm cả dương tính thật lẫn báo nhầm.

```note-visualization
{"id":"conditional-probability","preset":"normal"}
```

Hai số ấy trả lời hai điều kiện ngược nhau. Base rate P(lỗi)=1% quyết định mạnh kết quả; bỏ nó rồi suy trực tiếp từ P(dương|lỗi) sang P(lỗi|dương) sẽ sai. Đây là ví dụ mô hình toán học cho kiểm thử, không phải số liệu thực nghiệm của một công cụ cụ thể.

## Kỳ vọng có thể cộng dù các phần phụ thuộc

Biến ngẫu nhiên gán một con số cho mỗi kết quả cơ bản. Với biến rời rạc X, `E[X]=Σ_x xP(X=x)`. Đây là trung bình có trọng số, có thể không bằng bất kỳ kết quả một lần chạy nào: số mặt ngửa kỳ vọng trong ba lần tung là 1,5, dù không lần nào có một nửa mặt ngửa.

Biến chỉ báo I_A nhận 1 khi A xảy ra, ngược lại 0. Vì `E[I_A]=P(A)`, nếu X là tổng các chỉ báo thì `E[X]=ΣP(A_i)`. Tính tuyến tính `E[X+Y]=E[X]+E[Y]` không cần X,Y độc lập: mỗi kết quả cơ bản góp tổng X+Y, phân phối phép cộng trong tổng kỳ vọng đã đủ chứng minh.

Với n lần tung đồng xu công bằng, mỗi chỉ báo “lần i là ngửa” có kỳ vọng 1/2, nên tổng là n/2. Ngay cả nếu các lần tung phụ thuộc nhưng từng lần vẫn có xác suất ngửa 1/2, kỳ vọng tổng vẫn n/2. Phân bố và mức dao động có thể thay đổi rất nhiều; tuyến tính kỳ vọng chưa cho phép nhân xác suất hoặc kết luận độ tập trung.

Đếm cặp va chạm trong hash table là một ứng dụng trực tiếp. Giả sử n khóa được băm độc lập và đều vào m bucket. Với mỗi cặp khóa `{i,j}`, đặt Iᵢⱼ=1 nếu chúng vào cùng bucket. Khi đó `P(Iᵢⱼ=1)=1/m`, nên số cặp va chạm C thỏa:

`E[C]=Σ E[Iᵢⱼ]=C(n,2)/m`.

Không cần giả sử các biến chỉ báo va chạm độc lập. Với n=m=100, số cặp va chạm kỳ vọng là `4950/100=49,5`. Đây là số cặp khóa cùng bucket; riêng con số ấy chưa cho biết chính xác chi phí tra cứu của một cấu trúc cụ thể.

```note-visualization
{"id":"expectation","preset":"normal"}
```

## Kỳ vọng cho một cận, không phải cả phân bố

Nếu X không âm và t>0, bất đẳng thức Markov cho `P(X≥t)≤E[X]/t`: phần của kỳ vọng trên biến cố X≥t đóng góp ít nhất `t·P(X≥t)`, còn phần ngoài biến cố không âm. Chẳng hạn, nếu chi phí không âm có kỳ vọng 20 thì xác suất nó từ 100 trở lên nhiều nhất là 0,2. Đó là một cận trên, không phải lời dự đoán xác suất đúng bằng 20%. Cận có thể lỏng; muốn kết luận mạnh hơn thường cần thêm thông tin như phương sai hoặc cấu trúc độc lập. [Ghi chú MIT về Markov và Chebyshev](https://ocw.mit.edu/courses/6-042j-mathematics-for-computer-science-fall-2010/93cad640cf3ed0b23ef70688f452d4d5_MIT6_042JF10_notes.pdf) phát triển thêm các cận sai lệch quanh kỳ vọng.

## Đọc đúng một cận kỳ vọng của thuật toán

Ba cách lấy trung bình thường bị gọi lẫn nhau:

| Cách phân tích | Điều gì được giữ cố định? | Lấy trung bình theo đâu? |
| --- | --- | --- |
| Worst-case | Không giả định phân phối | Chọn input tệ nhất |
| Average-case | Thuật toán thường cố định | Theo phân phối input đã nêu |
| Randomized expected | Input có thể cố định | Theo các lựa chọn ngẫu nhiên của thuật toán |

Hash table thường có chi phí kỳ vọng tốt dưới giả định về cách phân bố hash và tải bảng. Va chạm vẫn làm một lần tra lâu hơn; một hàm hash cố định với dữ liệu đối kháng có thể không thỏa mô hình dùng để phân tích.

Thuật toán Las Vegas luôn trả lời đúng nhưng thời gian chạy ngẫu nhiên; thuật toán Monte Carlo giữ cận thời gian đã nêu nhưng có thể trả lời sai với xác suất giới hạn. Quicksort pivot ngẫu nhiên là Las Vegas: trên mọi input cố định, thời gian kỳ vọng O(n log n), dù chuỗi pivot lệch vẫn có thể khiến một lần chạy tốn O(n²). Khi báo độ phức tạp, hãy nói rõ cả biến ngẫu nhiên lẫn loại cận.

## Biểu diễn xác suất trong chương trình

Nếu cần chính xác, giữ phân số tử/mẫu và rút gọn bằng gcd; tử/mẫu lớn còn cần big integer. Float64 tiện cho số gần đúng nhưng có sai số cộng dồn và so sánh. Kết quả hiển thị 0,1 không chứng minh quá trình tính đã dùng một phân số chính xác 1/10.

Đề bài đôi khi yêu cầu xác suất modulo prime p. Khi mẫu khả nghịch, thay phân số a/b bằng `a·b⁻¹ mod p`. Nếu b chia hết cho p, không áp công thức này trực tiếp. Một phần dư như p−1 là biểu diễn đại số, không phải xác suất thực lớn hơn 1 hay nhỏ hơn 0.

Mô phỏng Monte Carlo ước lượng qua nhiều lần thử theo đúng phân bố. Cần chọn bộ sinh và cách lấy mẫu phù hợp, đánh giá sai số theo số mẫu và mô hình; vài nghìn kết quả gần lý thuyết không thành chứng minh chính xác. Các giả định của phân tích phải khớp cách chương trình thực sự lấy mẫu.

## Tự kiểm tra

1. Vì sao tổng hai xúc xắc bằng 7 có xác suất 1/6 chứ không phải 1/11?
2. Ba lần tung công bằng có số mặt ngửa kỳ vọng bao nhiêu? Có cần liệt kê tám chuỗi không?
3. Nếu hai biến cố xung khắc và đều có xác suất dương, tại sao không độc lập?
4. Với 100 khóa băm độc lập đều vào 100 bucket, số cặp va chạm kỳ vọng là bao nhiêu? Có cần các cặp va chạm độc lập không?
5. Nếu chi phí không âm có kỳ vọng 20, Markov cho cận nào với sự kiện chi phí ≥100?
6. Quicksort pivot ngẫu nhiên là Las Vegas hay Monte Carlo? Kỳ vọng lấy trung bình theo gì?

**Đối chiếu:** (1) Có sáu trong 36 cặp đồng khả năng; các tổng không đồng khả năng. (2) 3/2, bằng tổng kỳ vọng của ba chỉ báo; không cần liệt kê. (3) Giao bằng 0 trong khi tích xác suất dương. (4) `C(100,2)/100=49,5`; tính tuyến tính không cần độc lập. (5) `P(X≥100)≤20/100=0,2`, chỉ là cận trên. (6) Las Vegas; input cố định, lấy trung bình trên các lần chọn pivot.

## Đọc tiếp

[MIT 6.006 — Hashing](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/ce9e94705b914598ce78a00a70a1f734_MIT6_006S20_lec4.pdf) đặt giả định phân phối và băm phổ quát trong phân tích hash table. [MIT 6.042J — Mathematics for Computer Science](https://ocw.mit.edu/courses/6-042j-mathematics-for-computer-science-fall-2010/93cad640cf3ed0b23ef70688f452d4d5_MIT6_042JF10_notes.pdf), chapters 14, 18 and 19, develops probability spaces, Bayes, expectation, indicators, Markov and Chebyshev. [MIT 6.046J — Randomized Algorithms](https://ocw.mit.edu/courses/6-046j-design-and-analysis-of-algorithms-spring-2015/cb55cb123a557eed0738a1187a452c24_MIT6_046JS15_lec06.pdf) separates Las Vegas and Monte Carlo algorithms and analyzes randomized quicksort. [VNOI — danh mục tổ hợp và xác suất](https://wiki.vnoi.info/vi/articles) cung cấp bài luyện. Bài [rolling hash](/vi/notes/data-structures-algorithms/rolling-hash/) là một trường hợp cần phân biệt chi phí tính nhanh với rủi ro va chạm và tính đúng của kết quả.

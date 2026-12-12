---
title: "Ba mẫu DP kinh điển: LIS, knapsack và edit distance"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/dp-classics"
series: "DSA nâng cao"
seriesOrder: 4
tags: ["dynamic-programming", "lis", "knapsack", "edit-distance"]
description: "Ba kiểu trạng thái khác nhau và cách tránh lỗi cập nhật bảng."
draft: false
updated: 2026-10-28
---

Ba bài trong chương này minh họa ba câu hỏi khác nhau: dãy tăng kết thúc ở đâu, chọn được giá trị nào với một mức sức chứa, và đổi hai tiền tố chuỗi bằng bao nhiêu thao tác. Chúng đều dùng DP nhưng trạng thái và thứ tự cập nhật phải được suy ra từ ràng buộc riêng. Hãy đọc [bài quy hoạch động](/vi/notes/data-structures-algorithms/dynamic-programming/) trước nếu chưa quen việc định nghĩa một ô bảng bằng lời.

## LIS: điều gì quan trọng ở phần tử cuối?

Một subsequence giữ thứ tự chỉ số nhưng không cần liên tiếp. Đặt `dp[i]` là độ dài dãy con tăng nghiêm ngặt kết thúc **đúng tại** `i`. Nếu phần tử ngay trước là `j`, ta cần `j<i` và `a[j]<a[i]`. Do đó lấy `1+max(dp[j])` trên các `j` hợp lệ, hoặc 1 khi chỉ lấy riêng `a[i]`. Đáp án là `max dp[i]`, không nhất thiết nằm ở ô cuối; đầu vào rỗng có độ dài LIS bằng 0.

Viết đầy đủ, khi không có tiền nhiệm hợp lệ thì giá trị lớn nhất trong tập rỗng được xem là 0:

`dp[i] = 1 + max({dp[j] | 0≤j<i, a[j]<a[i]} ∪ {0})`.

Mọi dãy tăng kết thúc tại `i` hoặc chỉ chứa `a[i]`, hoặc có một phần tử áp chót `a[j]` thỏa hai điều kiện trên. Xét hết các j vì thế cho nghiệm tốt nhất. Đây cũng là một lập luận quy nạp: khi tính ô i, mọi dãy có thể nối vào nó đã được giải ở các chỉ số nhỏ hơn.

Với `[3,1,2,2,4]`, bảng là `[1,1,2,2,3]`. Hai số 2 không nối nhau vì yêu cầu `<`; một nghiệm là `[1,2,4]`. Mỗi ô xét tối đa `i` tiền nhiệm nên thời gian `O(n²)`, bộ nhớ `O(n)`. Nếu muốn không giảm, dùng `<=` và đáp án ví dụ thành 4 với `[1,2,2,4]`.

Cách `O(n log n)` thay câu hỏi bằng `tails[len-1]`: giá trị kết thúc nhỏ nhất có thể của một dãy tăng độ dài `len` trong phần đã đọc. Sau mỗi tiền tố, `tails` giữ đúng giá trị nhỏ nhất ấy cho từng độ dài; nó không nhất thiết tự nó là một dãy con của input. Với `x`, tìm vị trí đầu `>=x` bằng lower bound, thay ô đó hoặc nối cuối nếu không có. Một đuôi nhỏ hơn không làm mất khả năng nối tiếp: bất kỳ số nào nối được sau đuôi cũ cũng nối được sau đuôi mới. Các giá trị `tails` tăng nghiêm ngặt, nên binary search áp dụng được.

Với `[3,1,2,2,4]`, các trạng thái sau từng phần tử là `[3]`, `[1]`, `[1,2]`, `[1,2]`, `[1,2,4]`. Số 2 thứ hai tìm đúng vị trí của 2 hiện có vì lower bound là `>=x`; thay bằng giá trị bằng nó không tăng độ dài. Nếu cần lấy một dãy con, phải giữ chỉ số của phần tử đại diện cho mỗi đuôi và chỉ số tiền nhiệm khi mỗi phần tử được nhận.

Ví dụ `[2,3,4,1]` cho `tails=[1,3,4]` ở cuối. Đây không phải một subsequence của đầu vào vì số 1 xuất hiện sau 3 và 4. Mỗi ô có thể đến từ một dãy khác nhau; chỉ độ dài bảng là đáp án. Muốn phục hồi dãy thật, lưu chỉ số cuối ứng với mỗi độ dài cùng chỉ số tiền nhiệm cho từng phần tử. Với biến thể không giảm, tìm vị trí đầu **lớn hơn** `x` thay vì `>=x` để các giá trị bằng nhau được nối.

```note-visualization
{"id":"lis-dp","preset":"normal"}
```

## 0/1 knapsack: một lượt tương ứng một vật

Cho vật `i` trọng lượng nguyên không âm `w_i`, giá trị `v_i`, sức chứa nguyên `W>=0`. Được lấy mỗi vật tối đa một lần và không vượt sức chứa. `dp[i][c]` là giá trị lớn nhất dùng `i` vật đầu với sức chứa tối đa `c`. Chọn bỏ vật hoặc lấy một lần nếu đủ chỗ:

`dp[i][c] = max(dp[i-1][c], dp[i-1][c-w_i]+v_i)`.

Khi được phép không chọn vật, hàng 0 bằng 0 cho mọi `c`. Công thức xét đủ hai trường hợp rời nhau theo quyết định với vật hiện tại. Nếu bài yêu cầu lấp **đúng** trọng lượng, cơ sở phải đánh dấu sức chứa chưa đạt được bằng trạng thái không khả thi, không khởi tạo tất cả thành 0 như bài “không quá”.

Bảng có `n(W+1)` ô, thời gian và bộ nhớ `O(n(W+1))`, thường viết `O(nW)` khi `W>=1`. Đây là pseudo-polynomial: mã hóa `W` chỉ cần `O(log(W+1))` bit (ít nhất một bit), nên tuyến tính theo giá trị `W` chưa phải đa thức theo độ dài mã hóa đầu vào.

Nén còn `dp[c]` đòi hỏi quét `c` giảm. Với một vật `(w,v)=(2,3)` và `W=4`, quét tăng đặt `dp[2]=3` rồi dùng chính ô vừa cập nhật để đặt `dp[4]=6`, như thể có hai bản sao của vật. Quét giảm tính `dp[4]` từ `dp[2]` của lượt trước, nên chỉ cho 3. Với unbounded knapsack, dùng nhiều lần là chủ đích nên quét tăng đúng với mô hình đó.

Với sức chứa tối đa, cho phép không lấy gì và các giá trị khởi đầu bằng 0, vòng lặp nén có thể viết:

```text
dp[0..W] = 0
for each item (w, v):
    for c = W down to w:
        dp[c] = max(dp[c], dp[c - w] + v)
```

Sau khi xử lý mỗi vật, `dp[c]` vẫn là giá trị tốt nhất từ các vật đã đi qua. Quét giảm bảo đảm vế phải còn thuộc trạng thái trước vật này. Nếu cần tổng trọng lượng **đúng bằng c**, khởi tạo `dp[0]=0`, các ô còn lại là không khả thi `−∞`; chỉ cộng giá trị vào một trạng thái khả thi. Khi `w=0`, mỗi vật 0/1 vẫn chỉ được xét một lần ở mỗi c; với bài cho phép lấy vô hạn, vật trọng lượng 0 và giá trị dương làm đáp án không bị chặn.

Vật trọng lượng 0 cần chú ý: trong 0/1 chỉ được cộng giá trị một lần cho mỗi vật; với unbounded và giá trị dương, giá trị tối ưu không bị chặn. Cần xác định biến thể trước khi dùng chung một vòng cập nhật.

```note-visualization
{"id":"knapsack-dp","preset":"normal"}
```

## Edit distance: nhìn thao tác cuối trên hai tiền tố

`dp[i][j]` là số thao tác ít nhất biến `i` ký tự đầu của A thành `j` ký tự đầu của B. Cho phép chèn, xóa, thay thế, mỗi thao tác giá 1. Với chuỗi đích rỗng cần xóa hết, nên `dp[i][0]=i`; nguồn rỗng cần chèn hết, nên `dp[0][j]=j`.

Nếu ký tự cuối bằng nhau, giữ chúng và dùng `dp[i-1][j-1]`. Nếu khác, thao tác cuối có ba khả năng: xóa ký tự A lấy `dp[i-1][j]`, chèn ký tự B lấy `dp[i][j-1]`, hoặc thay thế lấy `dp[i-1][j-1]`; cộng 1 vào phương án nhỏ nhất. Với `cat→cut`, tiền tố `c` khớp, thay `a` bằng `u`, rồi giữ `t`, nên khoảng cách bằng 1. Không thể bằng 0 vì hai chuỗi khác nhau.

Với chỉ số bắt đầu từ 1 cho độ dài tiền tố, công thức là:

`dp[i][j] = dp[i−1][j−1]` nếu `A[i−1]=B[j−1]`; ngược lại `1+min(dp[i−1][j], dp[i][j−1], dp[i−1][j−1])`.

Ba ô tương ứng xóa ký tự cuối của A, chèn ký tự cuối của B, và thay ký tự cuối của A bằng ký tự cuối của B. Đây là Levenshtein distance với chi phí đơn vị. Nếu thao tác có chi phí riêng, thay số 1 bằng chi phí tương ứng; nếu cho phép đổi chỗ hai ký tự kề nhau, truy hồi này chưa đủ cho mọi định nghĩa edit distance và phải bổ sung trạng thái/quy tắc chuyển.

| A / B | rỗng | c | u | t |
| --- | ---: | ---: | ---: | ---: |
| rỗng | 0 | 1 | 2 | 3 |
| c | 1 | 0 | 1 | 2 |
| a | 2 | 1 | 1 | 2 |
| t | 3 | 2 | 2 | 1 |

Mỗi ô dùng ô trên, trái và chéo trên trái nên tính theo hàng/cột tăng. Thời gian `O(mn)` và bộ nhớ `O(mn)`; chỉ cần khoảng cách thì giữ hai hàng, chọn chiều ngắn hơn làm hàng để dùng `O(min(m,n))`. Cần giữ đủ quyết định/bảng nếu muốn xuất chuỗi thao tác.

Với tiếng Việt, “ký tự” phải được định nghĩa: byte UTF-8, rune hay grapheme cho những bài toán khác nhau. Cắt theo byte không tương đương thao tác một ký tự hiển thị. Hãy quyết định đơn vị và chuẩn hóa dữ liệu theo hợp đồng trước khi tính bảng.

```note-visualization
{"id":"edit-distance","preset":"normal"}
```

**Tự kiểm tra:** LIS nghiêm ngặt và không giảm của `[3,1,2,2,4]` là bao nhiêu? Một vật nặng 2, giá trị 3 với `W=4` được giá trị 6 khi nào? Ô cuối bảng `cat→cut` chứng minh gì?

**Giải thích:** lần lượt 3 và 4 vì chỉ biến thể không giảm nối được hai số 2. Giá trị 6 đúng khi cho dùng hai bản sao, nhưng là lỗi nếu 0/1 chỉ có một vật; hướng quét quyết định có dùng lại lượt hiện tại hay không. Ô cuối là 1 vì truy hồi xét đầy đủ các thao tác cuối trên toàn bộ hai chuỗi; một đường thay thế cụ thể cung cấp nghiệm đạt giá trị đó.

## Tài liệu

[MIT 6.006, Lecture 16: Dynamic Programming Subproblems](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/28461a74f81101874a13d9679a40584d_MIT6_006S20_lec16.pdf), phần LIS, suy ra trạng thái kết thúc tại phần tử và chi phí `O(n²)`. [MIT 6.006, Lecture 21: Edit Distance and Knapsack](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-fall-2011/3484e876d81aba07911a1109f5b5e81e_MIT6_006F11_lec21.pdf), trình bày truy hồi theo thao tác cuối, trạng thái sức chứa và thứ tự tính. [MIT 6.006, Recitation 19: 0/1 Knapsack](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/7232b0ff982f501556118a8552654762_MIT6_006S20_r19.pdf), giải thích vì sao `O(nW)` là giả đa thức. Cách `tails` và cập nhật một hàng là các biến thể tối ưu triển khai được suy ra từ bất biến và phụ thuộc trạng thái ở trên.

---
title: "Quy hoạch động: trạng thái, chuyển tiếp và thứ tự tính"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "intermediate"
translationKey: "data-structures-algorithms/dynamic-programming"
series: "DSA nâng cao"
seriesOrder: 3
tags: ["dynamic-programming", "memoization", "tabulation", "invariant"]
description: "Thiết kế DP từ truy hồi, chứng minh trạng thái đủ thông tin và tối ưu bộ nhớ."
draft: false
updated: 2026-10-28
---

Muốn đếm số cách lên 5 bậc bằng bước dài 1 hoặc 2, ta có thể thử mọi chuỗi bước. Nhưng khi các nhánh cùng đi tới bậc 3, chúng gặp lại đúng bài toán còn 2 bậc. Việc nhiều nhánh cần cùng một bài toán con gọi là **bài toán con chồng lặp** (*overlapping subproblems*). Quy hoạch động lưu câu trả lời để dùng lại. Nó là cách tổ chức lời giải quanh các trạng thái và quan hệ phụ thuộc; không phải cứ tạo một bảng là có DP hiệu quả.

Để thiết kế DP, trước hết phải nói rõ trạng thái trả lời câu hỏi gì. Kích thước bảng đến sau. Một trạng thái thiếu thông tin sẽ ghép nhầm các lịch sử có khả năng tiếp tục khác nhau, dù bảng được tính rất nhanh. Với bài tối ưu, việc nghiệm tốt nhất của bài lớn có thể ghép từ nghiệm tốt nhất của các bài con phù hợp thường được gọi là **cấu trúc con tối ưu** (*optimal substructure*). Trạng thái phải giữ đủ điều kiện để phép ghép đó còn đúng.

## Đếm bằng bước cuối cùng

Gọi `dp[i]` là số cách đứng đúng ở bậc `i`, bắt đầu tại bậc 0. Mọi đường đến `i` kết thúc bằng bước 1 từ `i-1` hoặc bước 2 từ `i-2`. Hai nhóm rời nhau vì bước cuối khác nhau; bỏ bước cuối tạo phép tương ứng với cách đến bậc trước. Do đó `dp[i]=dp[i-1]+dp[i-2]` với `i>=2`.

Cơ sở `dp[0]=1` đếm một cách không đi bước nào. Đây không phải 0 cách: chính cách rỗng ấy tạo đường `[1]` và `[2]` khi thêm một bước. Với `n>=1`, `dp[1]=1`. Bảng đầu là:

| Bậc i | 0 | 1 | 2 | 3 | 4 | 5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Số cách | 1 | 1 | 2 | 3 | 5 | 8 |

Chẳng hạn 5 cách ở bậc 4 đi thêm 1 và 3 cách ở bậc 3 đi thêm 2 tạo đủ 8 cách ở bậc 5. Mỗi đường có đúng một bước cuối nên không bị đếm trùng.

```note-visualization
{"id":"stairs-bottom-up","preset":"normal"}
```

Mỗi ô cần số phép toán hằng số và có `n+1` ô: thời gian `O(n)`, bộ nhớ `O(n)`. Nếu chỉ cần kết quả cuối, giữ hai số liên tiếp thay cho cả bảng, giảm bộ nhớ `O(1)`. Đây là cận theo mô hình phép cộng số máy có chi phí hằng số. Số cách tăng nhanh: dùng kiểu đủ rộng, số nguyên lớn hoặc modulo theo yêu cầu; số nguyên lớn khiến chi phí một phép cộng phụ thuộc số chữ số.

## Cùng vị trí nhưng chưa chắc cùng trạng thái

Giả sử cấm hai bước dài 2 liên tiếp. Hai đường cùng ở bậc 4 nhưng một đường vừa đi 1, đường kia vừa đi 2, không có cùng lựa chọn tiếp theo. Chỉ giữ `i` sẽ làm mất thông tin cần thiết.

Có thể đặt `dp[i][last]`, với `last` cho biết bước cuối có phải 2 không. Bước 1 nhận từ cả hai loại ở `i-1`; bước 2 chỉ nhận từ loại không kết thúc bằng 2 ở `i-2`. Trạng thái gốc ở bậc 0 được coi là chưa có bước 2 trước đó. Việc thêm một chiều có lý do: nó giữ phần lịch sử ảnh hưởng tương lai, chứ không sao chép toàn bộ đường đi.

Một trạng thái phải giữ đủ phần quá khứ có thể làm thay đổi các lựa chọn hoặc điểm số về sau. Hai lịch sử được gộp vào cùng trạng thái khi chúng có cùng tập lựa chọn tiếp tục và mỗi lựa chọn tạo ra cùng ảnh hưởng tương lai. Với bài tối ưu, chỉ giữ lời giải tốt nhất của trạng thái khi một lời giải kém hơn không thể thắng sau cùng một cách tiếp tục. Với bài đếm, cộng số cách của các lịch sử tương ứng; không bỏ chúng chỉ vì trạng thái giống nhau.

Khi dựng trạng thái, hãy viết một câu có nghĩa đầy đủ, chẳng hạn “số cách đến bậc i” hoặc “độ dài LCS của hai hậu tố bắt đầu tại i và j”. Sau đó kiểm tra ba điều: mọi thông tin ảnh hưởng phần còn lại đã nằm trong trạng thái chưa; có thể mô tả các lựa chọn kế tiếp chỉ từ trạng thái đó chưa; và câu trả lời gốc được lấy từ trạng thái nào. Nếu chưa trả lời được một câu, hãy bổ sung hoặc đổi trạng thái trước khi viết vòng lặp.

## Chọn thời điểm tính một trạng thái

Top-down bắt đầu từ câu hỏi `ways(n)`, đệ quy theo công thức rồi ghi nhớ kết quả. Không lưu kết quả khiến các lời gọi như `ways(n-2)` xuất hiện nhiều lần. Memoization dùng lại câu trả lời đó, thường chỉ tính trạng thái được chạm tới nhưng vẫn dùng call stack. Phải phân biệt “chưa tính” với “kết quả bằng 0”; một mảng `seen` riêng là cách rõ ràng khi 0 có thể hợp lệ.

```note-visualization
{"id":"stairs-memo","preset":"normal"}
```

Bottom-up chọn thứ tự sao cho các phụ thuộc có sẵn trước. Với cầu thang, chỉ số tăng đáp ứng điều kiện vì `i-1,i-2<i`. Với trạng thái phức tạp hơn, hãy vẽ cạnh từ trạng thái phụ thuộc sang trạng thái sử dụng nó: nếu đồ thị là DAG, thứ tự topo là thứ tự tính hợp lệ. Top-down chỉ tính những trạng thái được chạm tới, nhưng độ sâu đệ quy có thể làm tràn call stack; bottom-up thường tính cả những trạng thái không cần tới nhưng tránh chi phí call stack.

Mỗi phép phụ thuộc phải tiến về một trạng thái đã giải hoặc làm giảm một đại lượng có cận dưới. Memoization không tự giải quyết chu trình: nếu `solve(x)` gọi lại `solve(x)` khi đáp án của `x` còn đang tính, ta chưa có giá trị để trả về. Có thể mở rộng trạng thái để quan hệ trở thành DAG. Ví dụ, `d[k][v]` là đường đi ngắn nhất tới `v` dùng nhiều nhất `k` cạnh. Khi đó `d[0][s]=0`, các đỉnh khác bắt đầu ở vô cực, và `d[k][v]=min(d[k-1][v], min_{(u,v)∈E}(d[k-1][u]+w(u,v)))`. Mọi trạng thái ở lớp `k` chỉ phụ thuộc lớp `k-1`, nên tính theo `k` tăng dần là hợp lệ. Đây là cách nhìn DP của Bellman–Ford; bài [Đường đi ngắn nhất](/vi/notes/data-structures-algorithms/shortest-paths/) trình bày thuật toán và điều kiện áp dụng.

## Đếm trạng thái trước khi đoán độ phức tạp

Nếu có `S` trạng thái và tại mỗi trạng thái phải thử `C` lựa chọn, thời gian thường là `O(S·C)`; chính xác hơn, cộng chi phí xử lý lựa chọn của từng trạng thái. LCS có `(m+1)(n+1)` trạng thái và mỗi trạng thái xét số lựa chọn hằng định nên chạy `O(mn)`. LIS theo truy hồi cơ bản có `n` trạng thái, nhưng mỗi trạng thái có thể xét tới `n` vị trí kế tiếp nên chạy `O(n²)`. Bảng đầy đủ thường cần `O(S)` bộ nhớ, ngoài chi phí lưu `parent` nếu phải dựng lại nghiệm. Số chiều của bảng chưa đủ để suy ra thời gian hay bộ nhớ; phải đếm trạng thái, số nhánh và dữ liệu cần giữ.

Subset sum cho thấy số trạng thái cũng có thể phụ thuộc vào giá trị dữ liệu. Đặt `can[i][t]` để hỏi có chọn một phần trong `i` số đầu sao cho tổng bằng `t` hay không. Với `n` số và mục tiêu `T`, cách trực tiếp có `O(nT)` trạng thái và thời gian. `T` được mã hóa bằng khoảng `log₂T` bit, nên `O(nT)` không luôn là đa thức theo độ dài đầu vào; đây là thời gian giả đa thức. Cách này hữu ích khi `T` vừa phải, nhưng có thể quá chậm khi `T` rất lớn dù đầu vào chỉ ghi T bằng ít chữ số. Bài [Ba mẫu DP](/vi/notes/data-structures-algorithms/dp-classics/) đi sâu vào cách cập nhật bảng subset sum và knapsack.

Khi tính min/max, đừng dùng `0` cho mọi trạng thái chưa tới nếu `0` cũng là một đáp án hợp lệ. Hãy biểu diễn rõ trạng thái không thể đạt, chẳng hạn `+∞` cho bài min hoặc một cờ `reachable`; trong bài đếm, `0` thường có nghĩa là không có cách. Cơ sở phải mô tả đúng bài toán con rỗng: `dp[0]=1` ở bài đếm cầu thang vì có đúng một cách không làm gì, còn tổng tối đa của một đoạn rỗng có thể cần cơ sở `0` tùy luật bài toán.

## Từ công thức đến chứng minh và truy vết

Chứng minh theo thứ tự tính: cơ sở đúng; giả sử các trạng thái trước đúng; phân loại đầy đủ các lựa chọn cho trạng thái hiện tại; dùng tổng, min hay max phù hợp. Với bài đếm cần chứng minh không trùng; với bài tối ưu cần chứng minh mỗi phương án tốt nhất được một chuyển tiếp xét tới và các chuyển tiếp không tạo nghiệm sai.

Nếu cần xuất một đường đi hay tập quyết định, giá trị tối ưu đơn thuần có thể chưa đủ. Lưu `parent`/lựa chọn tại mỗi trạng thái hoặc tái dựng từ bảng đầy đủ. Rolling array có thể xóa dữ liệu cần truy vết. Ngay cả khi chỉ cần giá trị, cập nhật tại chỗ cũng phải kiểm tra ô nào thuộc lượt cũ và ô nào thuộc lượt mới; [ba mẫu DP](/vi/notes/data-structures-algorithms/dp-classics/) cho thấy hướng duyệt làm thay đổi knapsack.

## Biến thể để tự xây lại trạng thái

**1.** Nếu được bước 1, 2 hoặc 3, công thức nào đúng? **2.** Nếu bậc 3 bị cấm đứng lên thì xử lý ra sao? **3.** Vì sao `dp[i]` thiếu thông tin khi cấm hai bước 2 liên tiếp?

**Giải thích:** cộng các `dp[i-d]` có `d∈{1,2,3}` và `i-d>=0`, vẫn giữ `dp[0]=1`. Với ô cấm, đặt `dp[3]=0` rồi tính các ô sau; bước dài 2 được phép nhảy qua bậc cấm nếu luật chỉ cấm điểm đáp, còn nếu cấm cả việc vượt qua thì chuyển tiếp phải đổi. Ràng buộc liên tiếp cần biết loại bước cuối, nên hai lịch sử cùng bậc chưa thể gộp vào một trạng thái duy nhất.

## Nguồn và đọc tiếp

MIT OpenCourseWare, [6.006 — Lecture Notes](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/pages/lecture-notes/): bài 15 trình bày cách định nghĩa bài toán con, truy hồi, thứ tự topo, cơ sở, kết quả gốc và phân tích thời gian; bài 16 dùng LCS/LIS để minh họa mở rộng trạng thái; bài 17 liên hệ thứ tự topo với Bellman–Ford và Floyd–Warshall; bài 18 giải thích subset sum và thời gian giả đa thức. Đọc thêm [Ba mẫu DP](/vi/notes/data-structures-algorithms/dp-classics/) để xem các quy tắc duyệt bảng trong bài cụ thể.

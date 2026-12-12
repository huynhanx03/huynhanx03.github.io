---
title: "Centroid decomposition: chia cây quanh một nút cân bằng"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/centroid-decomposition"
series: "DSA nâng cao"
seriesOrder: 25
tags: ["tree", "centroid-decomposition", "distance-query"]
description: "Xây cây trọng tâm và trả truy vấn khoảng cách tới nút được đánh dấu."
draft: false
updated: 2026-10-29
---

Một cây có nhiều lần bật/tắt nút đỏ và hỏi nút đỏ gần nhất. Chạy BFS từ điểm hỏi mỗi lần có thể duyệt cả cây. Centroid decomposition chuẩn bị một hệ thống những điểm trung chuyển cân bằng, để mỗi nút chỉ phải xét `O(log n)` điểm như vậy.

Bài này dùng cây không trọng số, khoảng cách là số cạnh; lập luận cũng mở rộng sang trọng số không âm với công thức khoảng cách phù hợp. Phần đầu dùng phép chỉ thêm màu đỏ để thấy rõ ý tưởng `best`; phần sau mở rộng sang bật/tắt bằng multiset.

## Tách tại một nút không để lại phần quá lớn

Centroid của một thành phần cây có `m` nút là nút mà sau khi bỏ nó, mọi thành phần còn lại có tối đa `m/2` nút. Tính size dưới một gốc tạm rồi tìm phía còn quá nửa; phía ấy có thể là một cây con hoặc phần chứa cha, nên phải tính cả `m-size[v]` khi kiểm tra một ứng viên.

Một cây có thể có hai centroid, nhưng khi đó chúng kề nhau; đường 4 nút `0–1–2–3` có centroid 1 và 2. Chọn một trong hai vẫn giữ nguyên điều kiện mỗi phần không quá một nửa, nên cách phân rã chỉ cần tìm một centroid hợp lệ.

Nếu có phía quá nửa, đi sang phía đó. Không thể có hai phía cùng quá nửa. Khi di chuyển, phần vừa bỏ lại không còn quá nửa theo hướng quay lại, và quá trình tiến vào phần lớn còn lại đến khi có nút không còn phía vi phạm. Điều này vừa cho cách tìm vừa giải thích vì sao centroid tồn tại.

Bỏ centroid, đệ quy trên từng thành phần và nối centroid của các phần với centroid hiện tại. Ta được **cây phân rã**, có quan hệ cha khác cây gốc. Mỗi thành phần con nhỏ ít nhất một nửa nên độ sâu cây phân rã là `O(log n)`.

Một đường 7 nút `0–1–2–3–4–5–6` có centroid 3. Bỏ 3 tạo hai đường ba nút, có centroid 1 và 5. Tầng sau là các nút 0,2,4,6. Khoảng cách giữa các nút vẫn đo trên đường gốc, không đếm cạnh trong cây phân rã.

```note-visualization
{"id":"centroid-build","preset":"normal"}
```

## Best chỉ cần theo dõi những cập nhật đi qua centroid ấy

Với mỗi centroid `c`, giữ `best[c]` là khoảng cách nhỏ nhất từ `c` tới một nút đỏ **đã cập nhật qua c**, tức nút có `c` trong dãy tổ tiên của nó ở cây phân rã. Ban đầu đặt vô cực. Khi tô `v`, đi từ `v` lên các centroid tổ tiên và cập nhật `best[c]=min(best[c],dist(v,c))`.

Không cần tuyên bố `best[c]` là khoảng cách tới mọi nút đỏ trên toàn cây: thuật toán không cập nhật `c` cho nút đỏ nằm ngoài nhánh phân rã chứa nó. Tập ứng viên hẹp hơn này vẫn đủ vì mỗi cặp nút có một centroid tổ tiên chung thích hợp.

Hỏi từ `u`: lấy min của `best[c]+dist(u,c)` trên dãy centroid tổ tiên của `u`, bỏ các `best[c]` vô cực. Nếu chưa có nút đỏ nào, trả trạng thái “chưa có”, không cộng sentinel rồi xem như khoảng cách thật.

## Vì sao luôn có một điểm trung chuyển cho đúng đường?

Xét nút đỏ tối ưu `v`. Lần đầu trong quá trình phân rã mà `u,v` thuộc hai thành phần khác nhau, centroid bị tách `c` nằm trên đường duy nhất giữa chúng. Nếu một đầu chính là centroid, cũng lấy `c` ấy. Nó là tổ tiên phân rã của cả hai, nên cập nhật từ `v` đã đóng góp vào `best[c]`. Vì `c` nằm trên đường, `dist(u,c)+dist(c,v)=dist(u,v)`, và query có một ứng viên không lớn hơn đáp án thật.

Ở chiều ngược, mỗi `best[c]` hữu hạn đến từ một nút đỏ thực sự `r`. Đi vòng qua `c` có độ dài `dist(u,c)+dist(c,r)` không nhỏ hơn đường ngắn nhất từ `u` đến `r` khi trọng số không âm. Vì vậy query không thể trả một giá trị nhỏ hơn khoảng cách nút đỏ gần nhất. Hai chiều chặn gặp nhau, chứng minh công thức đúng.

Cùng lập luận cho biết `LCA` của `u,v` trên cây phân rã chính là centroid tách chúng đầu tiên, và centroid ấy nằm trên đường gốc `u–v`. Đây là điểm nối hữu ích cho truy vấn đường đi khác: nếu đã lưu được giá trị có hướng từ mỗi nút tới từng centroid tổ tiên, có thể ghép hai nửa tại `c`. Với khoảng cách, phép ghép là phép cộng. Với chuỗi hoặc phép gộp không giao hoán, phải lưu đúng chiều của hai nửa và nối theo thứ tự `u→c→v`; không thể chỉ cộng hai giá trị vô hướng.

```note-visualization
{"id":"nearest-red","preset":"normal"}
```

Trên đường 7 nút, tô 0 cập nhật các centroid 0,1,3 bằng khoảng cách 0,1,3. Hỏi từ 6 có tổ tiên phân rã 6,5,3; qua 3 cho `3+3=6`, đúng khoảng cách tới 0. Tô thêm 4 làm `best[5]=1`; query 6 qua centroid 5 cho `1+1=2`, tốt hơn đường vòng qua 3. Không phải mọi centroid đều cho đường ngắn nhất, nhưng ít nhất một centroid phù hợp xuất hiện.

## Đếm đường đi qua centroid mà không đếm trùng

Một ứng dụng khác là đếm các cặp đỉnh có đường đi dài đúng `K` cạnh. Tại centroid `c`, mọi đường đi đi qua `c` có hai đầu ở hai thành phần khác nhau sau khi bỏ `c`, hoặc một đầu chính là `c`. Duyệt từng thành phần một và lưu `seen[d]`: có bao nhiêu đỉnh ở các thành phần đã xét trước đó cách `c` đúng `d` cạnh.

Khởi tạo `seen[0]=1` để coi `c` là một đầu mút. Với mỗi thành phần hiện tại, trước tiên lấy khoảng cách `d` từ `c` đến từng đỉnh và cộng `seen[K-d]` vào đáp án; sau khi hỏi xong cả thành phần, mới thêm các khoảng cách của nó vào `seen`. Thứ tự này không ghép hai đỉnh cùng một thành phần qua `c`: đường giữa chúng không đi qua `c`, nên sẽ được xét khi phân rã đệ quy thành phần ấy. Các tần suất trong `seen` tự đếm đủ mọi cặp khi nhiều đỉnh có cùng khoảng cách.

Ví dụ `K=3`, hai thành phần quanh `c` có khoảng cách `[1,2]` và `[1,3]`:

| Bước | Khoảng cách đang xét | Cần ghép `K-d` | Số cặp mới |
| --- | --- | --- | ---: |
| Khởi tạo | — | `seen[0]=1` (đỉnh `c`) | 0 |
| Thành phần 1 | `1`, `2` | `2`, `1`; chưa có trong `seen` | 0 |
| Thành phần 2 | `1`, `3` | `2`, `0`; mỗi giá trị đã có một lần | 2 |

Hai đường được tính là: đỉnh cách `c` hai cạnh ở thành phần thứ nhất tới đỉnh cách một cạnh ở thành phần thứ hai; và chính `c` tới đỉnh cách ba cạnh. Nếu hai đầu ở hai thành phần, cặp được tính tại centroid đầu tiên tách chúng; nếu một đầu là centroid, `seen[0]` tính cặp tại đó.

Với bảng tần suất băm, xử lý một centroid tốn kỳ vọng tuyến tính theo kích thước thành phần; qua `O(log n)` tầng, tổng thời gian kỳ vọng là `O(n log n)`. Cấu trúc có thứ tự có thể thêm hệ số `log n`; nếu cần đếm theo trọng số, lưu tổng trọng số đường tới centroid và không cắt nhánh chỉ dựa trên số cạnh.

## Chi phí nằm ở số tổ tiên và cách lấy khoảng cách

Nếu mỗi `dist(u,c)` được hỏi bằng LCA trong `O(log n)`, một update/query duyệt `O(log n)` tổ tiên mất `O(log² n)`. Có thể lưu trước khoảng cách từ mỗi nút tới từng centroid tổ tiên: tổng `O(n log n)` dữ liệu, update/query còn `O(log n)`. Khoảng cách có thể tính trong lúc xây các thành phần, không cần tìm lại qua cạnh cây phân rã.

Tính size và chọn centroid tốn tuyến tính theo kích thước thành phần. Ở cùng một tầng, các thành phần rời nhau có tổng size không quá `n`; có `O(log n)` tầng nên xây `O(n log n)`. Dùng đánh dấu centroid đã tách để giới hạn duyệt, giữ adjacency gốc cho các phép tính khoảng cách cần nó; không xóa bừa cạnh thật rồi mất dữ liệu cho truy vấn.

## Bật/tắt màu bằng multiset tại mỗi centroid

`best[c]` chỉ giữ một con số nhỏ nhất. Nếu nó bằng 2 vì nút đỏ `x` cách `c` hai cạnh, khi tắt `x`, con số ấy không cho biết còn nút đỏ nào khác hay không. Không thể đặt `best[c]=∞`: một nút khác có thể cũng đóng góp khoảng cách 2, hoặc có khoảng cách lớn hơn.

Thay `best[c]` bằng `bag[c]`, một multiset chứa cặp `(dist(v,c), v)` cho mỗi nút đỏ đang bật `v` mà `c` là tổ tiên của nó trong cây phân rã. Cặp gồm cả ID nút để hai ứng viên cùng khoảng cách vẫn là hai phần tử riêng.

- Bật `v`: với mỗi centroid tổ tiên `c` của `v`, chèn `(dist(v,c), v)` vào `bag[c]`.
- Tắt `v`: trên cùng dãy tổ tiên, xóa đúng cặp `(dist(v,c), v)`.
- Hỏi từ `u`: với mỗi centroid tổ tiên `c` của `u` có multiset không rỗng, thử `dist(u,c) + bag[c].min`; lấy giá trị nhỏ nhất. Nếu mọi multiset đều rỗng thì trả `-1`.

Ví dụ tại `c`, hai nút đỏ `x` và `y` đều cách 2: `bag[c]={(2,x),(2,y)}`. Tắt `x` phải xóa đúng `(2,x)`, để `(2,y)` tiếp tục làm ứng viên. Nếu chỉ lưu các khoảng cách, hãy tìm rồi xóa một iterator; thao tác xóa theo giá trị trong một số multiset có thể xóa hết các bản sao cùng bằng 2.

Chứng minh truy vấn không đổi. Với một nút đỏ tối ưu `v`, centroid tổ tiên chung đầu tiên tách `u` và `v` nằm trên đường gốc nên đưa ra đúng khoảng cách. Các centroid chung khác có thể tạo đường vòng; với trọng số không âm, đường vòng không ngắn hơn đường thật. Multiset chỉ thay cách giữ các ứng viên để cho phép xóa, không đổi tập centroid nào được xét.

Nếu đã lưu sẵn khoảng cách từ mỗi nút tới các centroid tổ tiên, cây phân rã có `O(log n)` tầng: một lần bật/tắt cần `O(log n)` lần chèn/xóa, mỗi lần `O(log n)`, nên tốn `O(log² n)`; truy vấn chỉ đọc min mỗi multiset nên tốn `O(log n)`. Nếu mỗi khoảng cách được tính lại bằng LCA trong `O(log n)`, cả update và query có thể tốn `O(log² n)`. Bảng khoảng cách cần `O(n log n)` bộ nhớ.

## Đường đi đối xứng dài nhất: kết hợp centroid và hash

Một bài nâng cao như [Lampice, COCI 2019/2020](https://oj.vnoi.info/problem/coci1920_r3_lampice) gán một ký tự cho mỗi nút và hỏi đường đi đơn dài nhất mà các ký tự của nó đọc xuôi và ngược như nhau. Ở đây độ dài `L` là số nút, cũng là số ký tự trên đường.

Nếu có palindrome dài `L`, bỏ hai đầu mút thì phần còn lại vẫn là palindrome dài `L−2`. Vì thế, trong nhóm độ dài lẻ và nhóm độ dài chẵn riêng, mệnh đề “tồn tại palindrome dài `L`” là đơn điệu khi `L` giảm. Ta tìm độ dài lẻ lớn nhất `2g+1` và độ dài chẵn lớn nhất `2g` bằng hai lần binary search. Độ dài 1 luôn có; không có palindrome chẵn thì kết quả nhóm chẵn là 0.

Để kiểm tra một `L` cố định, xét từng centroid `c`. Mọi đường qua `c` hoặc có hai đầu ở hai thành phần khác nhau khi bỏ `c`, hoặc có một đầu là `c`. Xử lý từng nhánh một: tìm đầu ghép trong các nhánh đã xử lý trước, rồi mới thêm các nút của nhánh hiện tại vào bảng. Như vậy không ghép nhầm hai đầu cùng một nhánh; đường nằm trọn trong nhánh đó sẽ được xét khi phân rã đệ quy. Khởi tạo bảng bằng chính `c` để cho phép `c` là một đầu mút. Bỏ qua nút có `h(u)>L` vì nó không thể nằm trên đường dài `L` tính theo số nút.

Với nút `u`, gọi `X_u` là dãy ký tự từ nút con của `c` tới `u` (không gồm `c`), `h(u)` là số nút trên đoạn `c…u`, và `H` là hash đa thức từ trái sang phải như trong bài [rolling hash](/vi/notes/data-structures-algorithms/rolling-hash/). Với độ dài đích `L`, đặt

`key_L(u) = (H(reverse(X_u) · label(c)) · B^(L−h(u)) − H(X_u)) mod M`.

Nếu hai đầu `u,v` cho đường dài `L`, thì `h(u)+h(v)−1=L`, hay `h(v)=L−h(u)+1`. Chuỗi đường đi là `reverse(X_u) · label(c) · X_v`; chuỗi đọc ngược là `reverse(X_v) · label(c) · X_u`. Khai triển hash của phép nối cho ta

`H(path(u,v)) − H(path(v,u)) ≡ key_L(u) − key_L(v) (mod M)`.

Vì vậy, hai key bằng nhau nghĩa là hai hướng có cùng hash. Tại mỗi nút `u`, tra key trong các nhánh trước ở độ sâu `L−h(u)+1`. Đây là phép thử bằng dấu vân tay: hash trùng không chứng minh hai chuỗi thật sự bằng nhau.

Ví dụ `c` mang `b`, còn hai đầu ở hai nhánh đều mang `a`; đường là `a-b-a`, `L=3`. Với mã hóa `a=1,b=2`, `B=10`, `M=1009`, mỗi đầu có `X=a`, `h=2`, nên `H(reverse(X)c)=H(ab)=12` và `key=12·10^(3−2)−1=119`. Độ sâu ghép là `3−2+1=2`; hai key khớp, đúng với palindrome `aba`.

Một lần kiểm tra `L` duyệt mỗi nút qua `O(log n)` tầng centroid, nên tốn kỳ vọng `O(n log n)` nếu tra bảng hash kỳ vọng `O(1)`. Hai binary search cho `O(n log² n)` kỳ vọng. Bài VNOI minh họa dùng một base và một modulus cố định; để giảm nguy cơ va chạm, có thể dùng nhiều hash với tham số ngẫu nhiên được chọn sau khi dữ liệu cố định, nhưng vẫn không có bảo đảm tuyệt đối. Muốn kết quả chắc chắn, khi key khớp phải so các ký tự của ứng viên trước khi kết luận `L` khả thi; bước xác minh có thể làm tăng thời gian xấu nhất. Xem thêm giới hạn của rolling hash ở note liên kết phía trên.

**Tự thử:** Trên đường 7 nút `0–1–2–3–4–5–6`, bật 0 và 6. Vì sao hỏi từ 3 trả 3? Nếu hai nút đỏ cùng cách một centroid 2 cạnh rồi tắt một nút, còn bao nhiêu ứng viên? Vì sao `LCA` của 0 và 6 trên cây phân rã nằm trên đường gốc giữa chúng?

**Giải thích:** khoảng cách từ 3 tới 0 hoặc 6 đều là 3; centroid chung ở đây là 3. Khi hai nút cùng cách 2 cạnh, tắt một nút xóa một cặp `(2, ID)`, nên một ứng viên vẫn còn. Nút phân rã đầu tiên tách hai đầu của một đường nằm trên đường ấy; với 0 và 6, nút đó là 3.

*Đọc thêm: [VNOI Wiki — Centroid decomposition](https://wiki.vnoi.info/vi/algo/graph-theory/centroid-decomposition), [bản Markdown đã rà](https://github.com/VNOI-Admin/vnoi_wiki/blob/a5c147541a4f5b6b7164203662e489f71d0fb504/algo/graph-theory/centroid-decomposition.md) trình bày ứng dụng multiset cho bật/tắt nút màu và bài Lampice kết hợp binary search với hash; [VNOJ — Giới thiệu về Centroid Decomposition](https://oj.vnoi.info/post/72-noobcpp) giải thích cây centroid, truy vấn nút đỏ gần nhất và bài IOI'11 Race.*

[USACO Guide — Centroid decomposition](https://usaco.guide/plat/centroid) — cách phân rã và lưu trước khoảng cách đến centroid tổ tiên. [CP-Algorithms — Centroid decomposition](https://cp-algorithms.com/graph/centroid_decomposition.html) trình bày thêm cách đếm đường có độ dài đúng `K`.

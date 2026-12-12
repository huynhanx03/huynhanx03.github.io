---
title: "Cây khung nhỏ nhất: Kruskal, Prim và tính chất lát cắt"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/minimum-spanning-trees"
series: "DSA nâng cao"
seriesOrder: 15
tags: ["mst", "kruskal", "prim", "cut-property"]
description: "Theo dõi Kruskal và Prim, chứng minh cạnh an toàn, rồi dùng MST cho đường đi và các bài toán về cạnh bắt buộc."
draft: false
updated: 2026-10-28
---

Muốn nối mọi địa điểm bằng một mạng cáp rẻ nhất, ta không nhất thiết cần đường giữa từng cặp ngắn nhất. Mục tiêu là tổng chi phí của toàn bộ mạng. Với đồ thị vô hướng liên thông có trọng số, cây khung gồm `V-1` cạnh nối mọi đỉnh và không có chu trình; cây khung nhỏ nhất (*minimum spanning tree*, MST) là cây khung có tổng trọng số nhỏ nhất.

Trọng số âm vẫn hợp lệ. Mỗi cây khung chỉ có `V−1` cạnh nên tổng của nó vẫn xác định; việc có cạnh âm không làm bài toán mất nghiệm. Nếu đồ thị không liên thông thì không tồn tại một cây khung cho toàn bộ đỉnh; ta có thể tìm rừng khung nhỏ nhất, gồm một MST cho từng thành phần.

## Co một cạnh đã biết để thu bài toán nhỏ hơn

Giả sử biết một cạnh `e` nằm trong một MST. Co hai đầu của `e` thành một đỉnh mới, rồi giải MST trên đồ thị đã co. Nếu `T'` là MST sau khi co, bung đỉnh mới ra và thêm lại `e` sẽ cho một MST của đồ thị ban đầu. Để thấy điều đó, lấy một MST `T*` có chứa `e`: sau khi co, `T*` vẫn là cây khung của đồ thị nhỏ hơn. Vì `T'` là cây nhẹ nhất ở đó, `weight(T') ≤ weight(T*/e)`. Thêm lại `e` vào hai vế cho thấy cây vừa dựng không nặng hơn `T*`, nên nó cũng tối ưu.

Sau khi co, nhiều cạnh có thể nối cùng một cặp đỉnh mới. Chỉ giữ cạnh nhẹ nhất trong số đó: nếu cây dùng cạnh nặng hơn, đổi sang cạnh nhẹ hơn vẫn nối đúng hai thành phần và giảm tổng. Bổ đề co cạnh cho ta cấu trúc con, nhưng chưa chỉ ra cạnh nào thuộc một MST. Nếu phải đoán một cạnh rồi thử lại cho nhiều lựa chọn, số nhánh vẫn tăng rất nhanh. Tính chất lát cắt dưới đây là điều giúp chọn được cạnh an toàn mà không phải đoán.

## Lát cắt cho một phép chọn có chứng minh

Một lát cắt chia đỉnh thành hai tập không rỗng `S` và `V\S`. Cạnh nhẹ nhất băng qua lát cắt có thể thuộc một MST. Lấy một MST chưa chứa cạnh đó `e`; thêm `e` tạo một chu trình. Đường cũ giữa hai đầu `e` phải qua một cạnh `f` cũng băng lát cắt. Vì `w(e)<=w(f)`, thay `f` bằng `e` cho cây khung không nặng hơn.

Khi đã có một tập cạnh đang xây, giữ bất biến rằng có một MST chứa toàn bộ các cạnh đã nhận. Chọn chính MST ấy cho phép đổi trên, và chọn lát cắt không cắt ngang các cạnh đã nhận. Khi ấy cạnh `f` bị bỏ không nằm trong tập đã cam kết, nên phép đổi giữ được mọi lựa chọn trước. MST sau phép đổi chứa cả tập cũ lẫn cạnh mới, duy trì bất biến. Đây là dạng “an toàn” mà Kruskal và Prim cần, thay vì chỉ nói một cạnh nhẹ xuất hiện trong một MST bất kỳ.

```note-visualization
{"id":"mst-cut","preset":"normal"}
```

## Kruskal gộp các thành phần chưa nối nhau

Sắp cạnh tăng theo trọng số. Với `(u,v)`, nếu hai đầu thuộc hai tập khác nhau trong [DSU (Disjoint Set Union)](/vi/notes/data-structures-algorithms/union-find/), nhận cạnh rồi hợp hai tập; nếu đã cùng tập, cạnh tạo chu trình nên bỏ. DSU mô tả chính xác các thành phần của rừng cạnh đã nhận.

Theo dõi cả trạng thái DSU sẽ cho thấy thuật toán đang bảo vệ điều gì. Xét đồ thị có các cạnh `A-B=1`, `B-C=2`, `A-C=3`, `C-D=4`, `B-D=5`, `D-E=6`, `C-E=7`. Các cạnh đã được sắp tăng dần:

| Cạnh đang xét | Các thành phần trước khi xét | Quyết định | Lý do |
| --- | --- | --- | --- |
| `A-B (1)` | `{A} {B} {C} {D} {E}` | Nhận | Nối hai thành phần khác nhau |
| `B-C (2)` | `{AB} {C} {D} {E}` | Nhận | Nối thành phần mới vào rừng |
| `A-C (3)` | `{ABC} {D} {E}` | Bỏ | `A` và `C` đã có đường nối; thêm cạnh sẽ tạo chu trình |
| `C-D (4)` | `{ABC} {D} {E}` | Nhận | Nối hai thành phần khác nhau |
| `B-D (5)` | `{ABCD} {E}` | Bỏ | Hai đầu đã nối qua các cạnh trước |
| `D-E (6)` | `{ABCD} {E}` | Nhận | Đưa `E` vào mạng |

Đến đây đã có `V−1 = 4` cạnh, nên thuật toán dừng; `C-E (7)` không thể cải thiện tổng. Cây thu được có trọng số `1+2+4+6=13`. Mỗi cạnh được nhận nối hai thành phần, nên không thể tạo chu trình. Khi đồ thị đầu vào liên thông, việc tiếp tục nhận cạnh nhẹ nhất còn nối được hai thành phần cuối cùng sẽ cho đủ `V−1` cạnh và nối mọi đỉnh.

Bỏ một cạnh trong một lượt Kruskal không đồng nghĩa cạnh đó không thể nằm trong bất kỳ MST nào. Khi nhiều cạnh đồng trọng số có thể thay thế nhau, một lượt chạy chọn một cách; phần phân loại phía dưới sẽ chỉ ra cách nhận biết mọi lựa chọn tối ưu.

Để giải thích vì sao mỗi cạnh được nhận vẫn an toàn, lấy một thành phần DSU hiện tại làm một phía của lát cắt. Các cạnh đã nhận đều nằm bên trong phía này hoặc bên kia. Cạnh Kruskal đang xét là cạnh nhẹ nhất chưa xử lý có thể băng qua lát cắt đó: cạnh nhẹ hơn nếu băng qua đã được xét trước và sẽ nối hai phía. Phép đổi cạnh trong lập luận lát cắt vì thế không loại bỏ lựa chọn đã cam kết.

Sắp `E` cạnh tốn `O(E log E)`. DSU với union by size/rank và path compression có tổng chi phí gần tuyến tính; lưu đồ thị và DSU cần `O(V+E)` bộ nhớ. Nếu kết thúc nhận ít hơn `V-1` cạnh trên đồ thị có nhiều thành phần, đó là rừng khung nhỏ nhất chứ không được báo là một cây nối toàn bộ.

```note-visualization
{"id":"kruskal","preset":"normal"}
```

## Prim mở rộng một cây qua biên hiện tại

Bắt đầu từ một đỉnh, giữ `S` là tập đã vào cây. Mỗi lần chọn cạnh nhẹ nhất từ `S` ra ngoài. Lát cắt `(S,V\S)` tôn trọng cây đang có, nên cạnh mới an toàn; cạnh đó thêm đúng một đỉnh ngoài, không tạo chu trình.

Prim trông giống Dijkstra vì cả hai thường dùng hàng đợi ưu tiên, nhưng giá trị được xếp khác nhau. Prim lưu **trọng số của một cạnh nối đỉnh đó với `S`**; Dijkstra lưu **tổng độ dài một đường đi từ nguồn**. Vì Prim chỉ so sánh cạnh băng qua lát cắt, cạnh âm vẫn hợp lệ. Dijkstra theo cách thông thường cần trọng số không âm; công thức cộng `dist[u] + w(u,v)` của nó không phải quy tắc cập nhật của Prim.

Với cùng đồ thị ở phần Kruskal, bắt đầu từ `A`. Phiên bản lazy lưu các cạnh biên trong heap; khi một cạnh bị lỗi thời, bỏ nó nếu cả hai đầu đã ở trong `S`:

| Cạnh lấy khỏi heap | Kết quả | `S` sau thao tác |
| --- | --- | --- |
| `A-B (1)` | Nhận `B`; thêm `B-C (2)` và `B-D (5)` | `{A,B}` |
| `B-C (2)` | Nhận `C`; thêm `C-D (4)` và `C-E (7)` | `{A,B,C}` |
| `A-C (3)` | Bỏ: hai đầu đã ở trong `S` | `{A,B,C}` |
| `C-D (4)` | Nhận `D`; thêm `D-E (6)` | `{A,B,C,D}` |
| `B-D (5)` | Bỏ: hai đầu đã ở trong `S` | `{A,B,C,D}` |
| `D-E (6)` | Nhận `E`; đã đủ mọi đỉnh | `{A,B,C,D,E}` |

Heap có thể vẫn còn bản ghi `C-E (7)`, nhưng thuật toán đã có cây với `V−1` cạnh nên không cần lấy tiếp. Ta nhận cùng cây trọng số 13 như Kruskal; thứ tự chọn khác nhau nhưng tiêu chí an toàn giống nhau.

Lazy Prim có thể lưu mọi cạnh biên trong min-heap. Một cạnh từng là biên có thể trở nên nội bộ khi đầu kia đã vào cây, nên phải bỏ bản ghi heap có đích đã nhận. Với đồ thị đơn, cận thường viết `O(E log V)`; heap cạnh tổng quát có `O(E)` bản ghi, nên với multigraph cận trực tiếp là `O(E log(E+1))`. Eager Prim giữ một khóa tốt nhất cho mỗi đỉnh: binary heap cho `O(E log V)`, còn Fibonacci heap cho `O(E + V log V)` amortized. Với ma trận kề, quét chọn đỉnh rẻ nhất mỗi lượt dùng `O(V²)`, có thể hợp đồ thị dày hơn việc quản lý heap.

```note-visualization
{"id":"prim","preset":"normal"}
```

Nếu không liên thông, muốn rừng phải khởi động lại Prim ở đỉnh chưa nhận. Việc heap rỗng trước khi lấy hết đỉnh là dấu hiệu thành phần hiện tại đã hết, không phải mọi đỉnh đều được nối.

## MST tối ưu tổng mạng, không tối ưu từng tuyến

Tam giác có cạnh `A-B=2,B-C=2,A-C=3`. MST lấy hai cạnh giá 2, tổng 4; đường A tới C trong cây dài 4, trong khi cạnh trực tiếp dài 3. MST tiết kiệm tổng mạng, còn shortest path tối ưu một tuyến: hai tiêu chí dẫn đến hai lựa chọn khác nhau.

Tuy vậy, MST có một bảo đảm hữu ích cho một loại câu hỏi khác: trong mọi cây khung nhỏ nhất, đường đi trên cây giữa `u` và `v` **tối thiểu hóa cạnh lớn nhất** so với mọi đường đi `u→v` trong đồ thị. Nếu `f` là cạnh nặng nhất trên đường cây đó, xóa `f` sẽ chia cây thành hai phía. Mọi đường đi thay thế từ `u` sang `v` phải băng qua lát cắt này. Nếu một đường thay thế chỉ dùng các cạnh nhẹ hơn `f`, ta có thể thêm một cạnh của đường đó vào cây và bỏ `f`, làm tổng cây giảm — trái với việc cây ban đầu là MST. Vì thế:

`maxEdgeOnTreePath(u,v) = min over all u-v paths P of maxEdge(P)`

Điều này giải bài toán kiểu “nối hai địa điểm sao cho tuyến tệ nhất có chi phí thấp nhất”. Nó **không** nói rằng tổng độ dài đường đi trên MST là nhỏ nhất. Đây là ứng dụng khác với Dijkstra hay Floyd–Warshall.

## Cạnh nào thuộc mọi, một số hay không MST?

Kruskal cũng giúp phân loại từng cạnh theo số cây khung nhỏ nhất có thể chứa nó. Với cạnh `e` có trọng số `w`, trước hết chỉ gộp các thành phần được nối bởi cạnh **nhẹ hơn `w`**. Co mỗi thành phần đó thành một đỉnh:

1. Nếu hai đầu `e` đã nằm trong cùng thành phần, có đường nối chỉ dùng cạnh nhẹ hơn. `e` không thể nằm trong MST nào.
2. Nếu hai đầu còn khác nhau, dựng đa đồ thị tạm từ toàn bộ các cạnh trọng số `w` nối các thành phần này. Phải dựng đủ cả nhóm trước khi gộp bất kỳ cạnh nào trong nhóm.
3. Trong đa đồ thị tạm, cầu phải xuất hiện trong mọi cách nối các thành phần, nên cạnh gốc tương ứng thuộc mọi MST. Cạnh không phải cầu có thể được chọn hoặc bỏ trong một số cây khác nhau, nên thuộc ít nhất một nhưng không phải mọi MST.
4. Sau khi phân loại cả nhóm, gộp tất cả cạnh của nhóm vào DSU rồi chuyển sang trọng số tiếp theo.

Xét các cạnh `A-B=1`, `A-C=2`, `B-C=2`, `B-D=4`, `C-D=4`, `A-D=7`:

| Trọng số | Đồ thị sau khi co các cạnh nhẹ hơn | Kết luận |
| --- | --- | --- |
| `1` | `A-B` là cầu | `A-B` thuộc mọi MST |
| `2` | `A-B` đã co thành `X`; `A-C` và `B-C` thành hai cạnh song song `X-C` | Mỗi cạnh trọng số 2 thuộc một số MST, không thuộc tất cả |
| `4` | `A,B,C` đã co thành `Y`; hai cạnh nối `Y-D` song song | Mỗi cạnh trọng số 4 thuộc một số MST, không thuộc tất cả |
| `7` | `A` và `D` đã cùng thành phần | `A-D` không thuộc MST nào |

Mỗi MST có trọng số `1+2+4=7`: nó phải lấy `A-B`, chọn một trong hai cạnh trọng số 2, và một trong hai cạnh trọng số 4. Khi tìm cầu trong đồ thị tạm có cạnh song song, phải bỏ qua đúng **cạnh cha theo ID**, không bỏ mọi cạnh nối về đỉnh cha; nếu không, một cạnh song song có thể bị nhầm là cầu. Xem [bài tìm cầu](/vi/notes/data-structures-algorithms/bridges-articulation/) để theo dõi quy tắc low-link.

Nếu một cạnh là cạnh nhẹ nhất duy nhất băng qua một lát cắt thì nó nằm trong mọi MST. Đây là trường hợp chặt hơn tính chất lát cắt ở trên, vốn chỉ bảo đảm có ít nhất một MST chứa cạnh nhẹ nhất khi bị hòa trọng số. Tương tự, trong một chu trình, cạnh duy nhất nặng nhất không thể nằm trong MST nào. Điều kiện “duy nhất” quan trọng: nếu nhiều cạnh đồng hạng lớn nhất thì tính chất chu trình chưa đủ để loại riêng từng cạnh. Tất cả trọng số khác nhau là điều kiện đủ cho MST duy nhất, nhưng không phải điều kiện cần; một đồ thị vốn đã là cây chỉ có một cây khung dù trọng số có trùng.

Sau khi sắp xếp, mỗi cạnh đi qua DSU số lần hằng; các đồ thị tạm có tổng số cạnh không vượt `E`, và số đỉnh được chạm cũng tỉ lệ với số đầu mút đó. Với DSU dùng union by size/rank cùng path compression, tổng thời gian là `O(V + E log E + E α(V))`; bộ nhớ là `O(V+E)`. Nếu không cần phân loại cạnh, Kruskal thông thường chỉ cần sắp xếp và một DSU.

## Khi buộc một cạnh phải nằm trong cây

Một bài toán khác hỏi: với mỗi cạnh `e`, cây khung nhỏ nhất **bắt buộc chứa `e`** có tổng trọng số bao nhiêu? Giả sử đồ thị liên thông, dựng một MST `T` có tổng `W` trước.

- Nếu `e` đã ở trong `T`, đáp án là `W`.
- Nếu `e=(u,v)` chưa ở trong `T`, thêm `e` vào `T` tạo đúng một chu trình: `e` cộng với đường `u→v` trên cây. Muốn trở lại thành cây, ta bỏ cạnh nặng nhất `f` trên đường cây ấy. Đáp án là `W + w(e) − w(f)`.

Vì sao bỏ cạnh nặng nhất? Bỏ bất kỳ cạnh nào trên chu trình cũng giữ được liên thông, nhưng bỏ cạnh nhẹ hơn sẽ làm tổng mới lớn hơn. Ta còn có thể chứng minh đây là cây rẻ nhất trong số các cây bắt buộc có `e`. Lấy một cây khác `T'` cũng chứa `e`; bỏ `e` khỏi `T'` sẽ chia nó thành hai phía. Đường `u→v` trong MST `T` phải có một cạnh `g` băng qua lát cắt đó. Thay `e` bằng `g` trong `T'` tạo lại một cây, nên tính tối ưu của `T` cho ta `W ≤ weight(T') − w(e) + w(g)`. Gọi `M` là cạnh nặng nhất trên đường cây trong `T`; vì `w(g) ≤ M`, suy ra `weight(T') ≥ W + w(e) − M`. Cây tạo bằng cách thêm `e` vào `T` rồi bỏ cạnh nặng nhất đạt đúng cận này.

Trong ví dụ vừa rồi, một MST có `W=7` với `A-B(1), B-C(2), C-D(4)`. Nếu buộc `A-C(2)`, đường cây `A-B-C` có cạnh lớn nhất 2, nên đáp án vẫn là `7`; phép đổi tạo ra một MST khác. Nếu buộc `A-D(7)`, cạnh lớn nhất trên đường `A-B-C-D` là 4, nên đáp án là `7+7−4=10`; do lớn hơn MST tự do, `A-D` không thuộc MST nào. Cạnh ngoài cây có trọng số bằng cạnh lớn nhất trên đường cây có thể thuộc một số MST; nếu nặng hơn thì không thuộc MST nào. Cạnh khuyên không thuộc cây khung nào.

Để trả lời nhiều truy vấn, tiền xử lý cạnh lớn nhất trên đường đi bằng LCA/binary lifting; mỗi truy vấn tốn `O(log V)`. [Bài LCA và binary lifting](/vi/notes/data-structures-algorithms/lca-binary-lifting/) giải thích cấu trúc truy vấn này. Khi trọng số có thể âm, giá trị lớn nhất ban đầu phải là `−∞`, không phải 0; biến lưu tổng cũng phải đủ rộng để không tràn số.

**Tự thử:** Trong đồ thị sáu cạnh ở bảng phân loại, cạnh nào có mặt trong mọi MST? Vì sao không được gộp `A-C(2)` vào DSU trước khi xét `B-C(2)`? Nếu bắt buộc chọn `A-D(7)`, tổng nhỏ nhất mới là bao nhiêu?

**Giải thích:** `A-B(1)` là cầu trong đồ thị sau khi co các thành phần từ cạnh nhẹ hơn nên nằm trong mọi MST. Hai cạnh trọng số 2 phải cùng được xét trên trạng thái DSU trước nhóm; gộp cạnh đầu tiên quá sớm sẽ khiến cạnh thứ hai trông như bị tạo chu trình và làm mất thông tin rằng cả hai lựa chọn đều có thể xuất hiện. Với `A-D(7)`, bỏ cạnh lớn nhất 4 trên đường cây hiện tại, nên tổng là `7+7−4=10`.

## Nguồn đọc thêm

- [VNOI Wiki — Bài toán tìm cây khung nhỏ nhất trong đồ thị](https://wiki.vnoi.info/algo/graph-theory/minimum-spanning-tree.md): tính chất chu trình, đường đi hẹp nhất, Kruskal, Prim và các ứng dụng phân loại/bắt buộc cạnh.
- [MIT 6.046J, Spring 2015, Lecture 12 notes](https://ocw.mit.edu/courses/6-046j-design-and-analysis-of-algorithms-spring-2015/4a7fdddff3bc419c70bb470106a1663a_MIT6_046JS15_lec12.pdf): chứng minh chọn tham lam theo lát cắt, bất biến của Prim/Kruskal và cách cấu trúc hàng đợi ảnh hưởng đến chi phí.

Lecture 12 cũng nhắc thuật toán MST ngẫu nhiên Karger–Klein–Tarjan với thời gian kỳ vọng tuyến tính `O(V+E)`, nhưng không trình bày các bước của thuật toán đó. Bài này không xem việc nhắc tên và cận thời gian là đã dạy xong phương pháp ấy.

---
title: "Đường đi ngắn nhất một nguồn: DAG, Dijkstra và Bellman–Ford"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/shortest-paths"
series: "DSA nâng cao"
seriesOrder: 13
tags: ["shortest-path", "dijkstra", "bellman-ford", "dag"]
description: "Chọn thuật toán theo cấu trúc cạnh và trọng số, hiểu relaxation và chu trình âm."
draft: false
updated: 2026-10-27
---

Một đường ít cạnh chưa chắc rẻ nhất: cạnh trực tiếp từ 0 đến 2 nặng 10, còn `0→1→2` nặng `2+2` chỉ bằng 4. Từ đây ta chuyển mục tiêu của BFS sang tối thiểu tổng trọng số. Việc chọn thuật toán phụ thuộc cấu trúc đồ thị và dấu của các trọng số.

Với nguồn `s`, khởi tạo `dist[s]=0`, còn lại vô cực. Giá trị hữu hạn đang giữ là trọng số của một đường đã tìm thấy, chưa nhất thiết tối ưu. Relax cạnh `u→v` trọng số `w` nghĩa là thử `dist[u]+w`, cập nhật `dist[v]` và `parent[v]=u` nếu tốt hơn. Chỉ cộng khi `u` tới được và kiểu số đủ chứa phép cộng; một sentinel vô cực không được tham gia như số bình thường.

## DAG cho sẵn thứ tự hoàn tất phụ thuộc

Nếu đồ thị có hướng không chu trình, xử lý đỉnh theo thứ tự topo rồi relax mọi cạnh đi ra. Khi đến `u`, mọi cạnh đi vào `u` đều đến từ đỉnh đã xử lý. Mọi đường tới `u` có tiền nhiệm cuối như vậy, nên không còn đường chưa xét có thể cải thiện `dist[u]`.

Với `0→1(4),0→2(5),1→2(-3)`, thứ tự `0,1,2` cho `dist[1]=4`, `dist[2]=5` sau 0; xử lý 1 giảm `dist[2]` thành 1. Cạnh âm không gây khó vì không có chu trình để một đường quay lại làm hỏng thứ tự phụ thuộc. Tính topo và duyệt cạnh đều `O(V+E)`, bộ nhớ phụ `O(V)` ngoài đồ thị.

```note-visualization
{"id":"dag-shortest-path","preset":"normal"}
```

## Dijkstra chốt khoảng cách nhờ tính không âm

Nếu đồ thị có chu trình nhưng mọi trọng số không âm, dùng min-heap chứa `(distance,vertex)`. Lấy cặp nhỏ nhất; nếu khoảng cách lưu trong cặp khác `dist[vertex]` hiện tại thì bản ghi đã cũ, bỏ qua. Nếu còn đúng, relax các cạnh đi ra và thêm bản ghi mới khi cải thiện.

Giả sử một đỉnh có nhãn nhỏ nhất `d` vừa lấy ra nhưng còn đường tốt hơn chưa được tìm. Trên đường ấy, xét điểm đầu tiên ra khỏi tập đã chốt. Phần đi tới biên không thể đắt hơn cả đường vì các cạnh còn lại không âm; relaxation từ phần đã chốt phải tạo một nhãn nhỏ hơn `d`, trái với việc heap vừa lấy nhãn nhỏ nhất. Đây là nơi giả định không âm được dùng; cạnh trọng số 0 vẫn hợp lệ.

Phản ví dụ cho việc chốt với cạnh âm: `s→a(2),s→b(5),b→a(-4)`. Chốt `a` ở 2 trước `b` là quá sớm vì đường qua `b` có giá trị 1. Một biến thể cho phép mở lại đỉnh có thể sửa vài đầu vào như vậy, nhưng không còn chứng minh và cận chuẩn của Dijkstra; không dùng điều ấy làm bảo đảm cho cạnh âm.

```note-visualization
{"id":"dijkstra","preset":"normal"}
```

Với heap nhị phân có decrease-key, cận chuẩn là `O((V+E)log V)`. Cách thêm bản ghi mới có thể giữ `O(E)` bản ghi, nên cận tổng quát là `O(V+E log(E+1))` và bộ nhớ `O(V+E)`. Với đồ thị đơn, `E<=V²`, cách viết thông dụng `O((V+E)log V)` vẫn phù hợp. Cạnh song song không bị chặn số lượng theo `V`, nên không nên bỏ điều kiện này khi giải thích lazy heap.

### Theo một lần chạy có bản ghi heap đã cũ

Xét đồ thị có hướng với các cạnh `s→A(7)`, `s→B(2)`, `B→A(1)`, `B→C(6)`, `A→C(2)`, `C→D(1)`. Không có cạnh nào khác. Heap ban đầu chỉ có `(0,s)`; bảng dùng thứ tự nhãn `[s,A,B,C,D]`:

| Bản ghi lấy ra | Việc thực hiện | Nhãn sau bước này |
| --- | --- | --- |
| `(0,s)` | Tìm được A qua s với giá 7, B với giá 2 | `[0,7,2,∞,∞]` |
| `(2,B)` | Cải thiện A thành 3; tìm được C với giá 8 | `[0,3,2,8,∞]` |
| `(3,A)` | Cải thiện C thành 5 | `[0,3,2,5,∞]` |
| `(5,C)` | Tìm được D với giá 6 | `[0,3,2,5,6]` |
| `(6,D)` | D không có cạnh đi ra | `[0,3,2,5,6]` |
| `(7,A)` | Bỏ qua: `7 != dist[A]`, hiện bằng 3 | Không đổi |
| `(8,C)` | Bỏ qua: `8 != dist[C]`, hiện bằng 5 | Không đổi |

Lần thêm `(3,A)` không bắt buộc phải tìm và xóa `(7,A)` khỏi heap. Cặp cũ vẫn có thể được lấy ra sau; phép so sánh với nhãn hiện tại giúp nhận ra nó không còn đại diện cho đường tốt nhất đã biết. Bỏ qua ngay còn tránh duyệt lại cạnh đi ra một cách không cần thiết.

Không đánh dấu một đỉnh là “đã xong” ngay khi **đưa vào heap**. C lần đầu được đưa vào với giá 8, rồi mới giảm xuống 5. Nếu chỉ cần đường tới C, có thể dừng khi **lấy ra bản ghi hợp lệ nhỏ nhất của C**, sau khi kiểm tra bản ghi cũ; dừng ở lần phát hiện đầu sẽ trả 8 và sai. Quy tắc này vẫn yêu cầu mọi trọng số không âm.

Lúc mỗi nhãn giảm, lưu tiền nhiệm tạo ra nhãn ấy: `parent[A]=B`, `parent[B]=s`, `parent[C]=A`, `parent[D]=C`. Từ D đi ngược được `D,C,A,B,s`, đảo lại thành `s→B→A→C→D`, tổng `2+1+2+1=6`. Chỉ phục dựng khi đích tới được. Với trọng số 0, cập nhật khi **nhỏ hơn thật sự** (`<`) giúp không liên tục đẩy các đường bằng giá qua chu trình 0 hoặc đổi parent qua lại mà không cải thiện gì.

## Bellman–Ford cho phép nhãn cải thiện nhiều lượt

Nếu không thể dùng thứ tự DAG hay trọng số không âm, relax toàn bộ cạnh trong `V-1` lượt. Mọi đường đơn có tối đa `V-1` cạnh. Sau lượt thứ `k`, ít nhất mọi khoảng cách tốt nhất dùng không quá `k` cạnh đã được bao phủ. Nếu cập nhật tại chỗ, một lượt có thể truyền xa hơn `k` cạnh tùy thứ tự cạnh; không nên hiểu phát biểu đó là nhãn chỉ chứa đường đúng `k` cạnh.

Với ví dụ `0→1(4),0→2(5),1→2(-3)`, thứ tự cạnh như viết cho kết quả `[0,4,1]` ngay lượt đầu. Nếu xét `1→2` trước, cần lượt sau để dùng nhãn 4 của đỉnh 1. Lặp đủ lượt làm kết quả không phụ thuộc sự thuận lợi ấy. Một lượt không đổi cho phép dừng sớm.

```note-visualization
{"id":"bellman-ford","preset":"normal"}
```

Sau `V-1` lượt, nếu lượt tiếp theo còn cải thiện từ một đỉnh **tới được từ nguồn**, có chu trình âm ảnh hưởng đến một phần khoảng cách. Đi quanh chu trình nhiều lần làm tổng giảm không giới hạn. Những đỉnh đi tiếp được từ chu trình cũng không có khoảng cách hữu hạn; các đỉnh không tới được chu trình hay không đi từ nó đến được có thể vẫn có đáp án bình thường. Muốn đánh dấu toàn bộ phần bị ảnh hưởng, lan từ các đỉnh còn được cải thiện theo cạnh đi ra.

Bellman–Ford dùng `O(VE)` thời gian và `O(V)` bộ nhớ phụ. Với đỉnh không tới được, giữ vô cực và không truy parent. Với đỉnh chịu chu trình âm, cũng không được coi parent hiện có là một đường ngắn nhất hữu hạn.

### Vì sao thứ tự cạnh làm một lượt truyền xa khác nhau?

Cho chuỗi `0→1→2→3`, mỗi cạnh nặng 1, nguồn 0. Cố tình duyệt cạnh ngược thứ tự đường đi: `2→3`, `1→2`, rồi `0→1`. Khởi đầu `[0,∞,∞,∞]`; lượt đầu chỉ cạnh cuối có đầu nguồn tới được, nên kết thúc `[0,1,∞,∞]`. Lượt hai cho `[0,1,2,∞]`; lượt ba mới cho `[0,1,2,3]`.

Nếu đổi thứ tự thành `0→1`, `1→2`, `2→3` và cập nhật tại chỗ, cả chuỗi đã được truyền trong lượt đầu. Cùng một thuật toán có thể hội tụ nhanh hơn vì cách sắp cạnh, nhưng bảo đảm `V-1` lượt phải đúng cả khi thứ tự bất lợi. Sau khi không có nhãn nào đổi trong một lượt đầy đủ, mọi cạnh đều đã không thể cải thiện dưới cùng các nhãn hiện tại, nên dừng sớm là hợp lệ.

Trong code, kiểm tra `dist[u] != INF` trước khi cộng. Nếu không, một cạnh âm từ đỉnh chưa tới được có thể biến sentinel `INF` thành số nhỏ hơn `INF`, khiến chương trình tưởng đã tìm được đường. Ngoài ra cần bảo đảm cả các phép cộng trong quá trình phát hiện chu trình âm không tràn kiểu số; đường cuối cùng nhỏ chưa đủ chứng minh mọi giá trị trung gian an toàn.

**Tự kiểm tra:** vì sao DAG nhận cạnh âm còn Dijkstra cần không âm? Bellman–Ford ở ví dụ ba cạnh trả gì? Một chu trình âm ở thành phần tách rời có làm mọi khoảng cách từ `s` vô nghĩa không?

**Giải thích:** DAG dựa vào thứ tự tiền nhiệm, Dijkstra dựa vào việc phần đường chưa đi không thể giảm chi phí. Ví dụ trả `[0,4,1]`. Chu trình âm không tới được từ nguồn không ảnh hưởng bài toán một nguồn; chỉ những đỉnh nằm sau chu trình âm tới được mới mất cận dưới hữu hạn.

**Thử đổi điều kiện:** Trong bảng Dijkstra, thêm cạnh `D→A(0)` có làm kết quả của A giảm không? Nếu chỉ cần tới D, có phải xử lý hai bản ghi cuối không?

**Lời giải:** Đường qua D tới A có giá `6+0=6`, lớn hơn nhãn 3, nên không cập nhật. Vì cạnh thêm vẫn không âm, khi lấy `(6,D)` hợp lệ ra khỏi heap, khoảng cách tới D đã được chốt; có thể trả kết quả lúc ấy. Hai bản ghi cũ chỉ cần được xử lý nếu tiếp tục vòng lặp để tính đủ bài toán một nguồn.

Đối chiếu lập luận và điều kiện thuật toán với MIT 6.006: [Dijkstra, bài giảng 13 năm 2020](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/d819e7f4568aced8d5b59e03db6c7b67_MIT6_006S20_lec13.pdf) và [Bellman–Ford, bài giảng 17 năm 2011](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-fall-2011/5edb13fb34cbe7f4cdccc13d131772e7_MIT6_006F11_lec17.pdf). Đồ thị và bảng chạy trong bài được dựng riêng để giải thích từng bước.

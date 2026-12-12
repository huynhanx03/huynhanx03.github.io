---
title: "Ghép cặp hai phía và bài toán phân công"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/bipartite-matching"
series: "DSA nâng cao"
seriesOrder: 17
tags: ["bipartite-matching", "augmenting-path", "assignment", "hopcroft-karp"]
description: "Từ đường tăng đến maximum matching, rồi phân biệt ghép cặp nhiều nhất với chi phí nhỏ nhất."
sources:
  - title: "Lecture Notes on Bipartite Matching — MIT 18.433"
    url: "https://math.mit.edu/~goemans/18433S15/matching-notes.pdf"
  - title: "An n^(5/2) Algorithm for Maximum Matchings in Bipartite Graphs"
    url: "https://doi.org/10.1137/0202019"
  - title: "The Hopcroft–Karp Algorithm — Cornell CS 6820"
    url: "https://www.cs.cornell.edu/courses/cs6820/2024fa/handouts/matchings.pdf"
draft: false
updated: 2026-10-28
---

Có hai người A, B và hai việc 1, 2. A làm được cả hai việc, B chỉ làm được việc 1. Nếu ghép A với 1 trước, việc 2 còn trống nhưng B không nhận trực tiếp được. Tuy vậy ta vẫn ghép đủ hai người bằng cách đổi A sang 2 rồi ghép B với 1. Khả năng đổi các cặp đã nhận là trọng tâm của thuật toán matching.

Đồ thị hai phía chia đỉnh thành `L,R`, chỉ có cạnh giữa hai phía. Matching là tập cạnh không chung đầu mút. **Maximum** matching có số cạnh lớn nhất; **maximal** matching chỉ có nghĩa không thêm trực tiếp được một cạnh nữa. Matching `{A-1}` trong ví dụ là maximal nhưng chưa maximum.

Hai phía có thể do bài toán đặt sẵn, như người và việc. Nếu đầu vào chỉ là một đồ thị vô hướng, BFS/DFS có thể tô hai màu cho từng thành phần; gặp cạnh nối hai đỉnh cùng màu thì đồ thị không hai phía và các thuật toán trong bài này không áp dụng trực tiếp. Với đồ thị tổng quát, thuật toán matching cần xử lý thêm cấu trúc blossom.

## Đường tăng mô tả chính xác chuỗi đổi chỗ

Đường `B→1→A→2` bắt đầu ở đỉnh trái tự do, kết thúc ở đỉnh phải tự do, luân phiên cạnh chưa ghép và cạnh đã ghép. Bỏ `A-1`, thêm `B-1,A-2` làm số cặp tăng từ 1 lên 2. Tổng quát, trên một đường tăng, số cạnh chưa ghép nhiều hơn số đã ghép đúng một; lật trạng thái mọi cạnh vẫn giữ mỗi đỉnh có tối đa một đối tác.

Nếu còn đường tăng thì matching chưa tối ưu. Chiều ngược là định lý Berge: nếu có matching lớn hơn, xét các cạnh thuộc đúng một trong hai matching; các thành phần là đường hoặc vòng luân phiên. Một thành phần phải chứa nhiều cạnh của matching lớn hơn hơn matching hiện tại, tạo đường tăng cho matching hiện tại. Vì thế không còn đường tăng là chứng chỉ maximum, mạnh hơn điều kiện không thêm trực tiếp cạnh được.

```note-visualization
{"id":"bipartite-augment","preset":"normal"}
```

## DFS tìm chỗ mới cho đối tác cũ

Giữ `matchR[v]` là đỉnh trái đang ghép với đỉnh phải `v`, hoặc một sentinel nếu rảnh. Với một đỉnh trái cần ghép, thử láng giềng phải. Nếu rảnh thì nhận; nếu bận, thử tìm chỗ khác cho đối tác đang chiếm nó. Chỉ cập nhật ghép khi nhánh đệ quy thành công, để chuỗi thay thế dẫn tới một đỉnh rảnh thật sự.

Trong cách cài đặt thường dùng, `seenR[v]` ngăn DFS đi lại vào cùng một đỉnh phải trong một lượt tìm đường tăng. Mỗi lần bắt đầu từ một đỉnh trái mới, phải mở một lượt thăm mới: matching vừa đổi nên một nhánh thất bại trước đó có thể thành công sau khi lật cặp khác. Giữ `seenR` toàn cục dễ khiến quy trình dừng ở maximal thay vì maximum. Có thể dùng số hiệu lượt thăm để tránh xóa cả mảng mỗi lần.

Mỗi lượt DFS xét tối đa `O(E)` cạnh và cách cài cơ bản thử tối đa `|L|` đỉnh trái, cho phần tìm kiếm `O(|L|E)`. Chi phí quản lý visited cũng cần được tính: xóa cả mảng dài V mỗi lượt có thể thêm `O(|L|V)`. Dùng số hiệu lượt thăm hoặc chỉ xóa các ô đã chạm, đồng thời bỏ qua đỉnh cô lập, tránh phần xóa toàn mảng ấy; vẫn có chi phí khởi tạo/đọc input `O(V+E)`.

Hopcroft–Karp dùng BFS tìm độ dài đường tăng ngắn nhất, rồi DFS lấy một tập **tối đại theo bao hàm** gồm các đường ngắn nhất đôi một không chung đỉnh. “Tối đại” nghĩa là không thể thêm đường ngắn nhất nào nữa mà vẫn giữ chúng không giao nhau; không cần tập này có số đường lớn nhất có thể. Một pha như vậy chặn mọi đường tăng ngắn nhất còn lại, nên pha sau phải xử lý đường dài hơn.

Vì sao số pha là `O(√V)`? Những pha đầu làm độ dài đường ngắn nhất tăng thêm ít nhất một, nên sau tối đa khoảng `√V` pha độ dài đã vượt `√V`. Khi đó, so với một matching tối ưu, mỗi đường tăng trong phần chênh lệch cần hơn `√V` đỉnh; các đường ấy đôi một không chung đỉnh, nên chỉ còn tối đa khoảng `√V` đường để bổ sung. Mỗi pha sau thêm ít nhất một đường. Bởi vậy toàn bộ thuật toán có `O(√V)` pha; sau khi bỏ qua đỉnh cô lập, tổng thời gian là `O(E√V)`, cộng `O(V)` để khởi tạo và xử lý đỉnh. [Cornell CS 6820](https://www.cs.cornell.edu/courses/cs6820/2024fa/handouts/matchings.pdf) phân tích cấu trúc pha; bài báo gốc của [Hopcroft và Karp](https://doi.org/10.1137/0202019) nêu cận `O((E+V)√V)`.

## Kiểm tra có ghép đủ và chứng minh kết quả tối ưu

Một matching cực đại tìm được không tự trả lời câu hỏi “có ghép được tất cả người ở bên trái không?”. Hall cho điều kiện cần và đủ: matching phủ mọi đỉnh trong `L` tồn tại khi và chỉ khi với mọi tập `S ⊆ L`, số láng giềng của nó thỏa `|N(S)| ≥ |S|`. Nếu `|L|=|R|`, matching phủ `L` cũng là perfect matching phủ cả hai phía.

Xét `L={A,B,C}`, `R={1,2,3}` với các cạnh `A:{1}`, `B:{1}`, `C:{2,3}`. Chọn `S={A,B}` thì `N(S)={1}`, nên `|N(S)|=1<2=|S|`. Hai người A và B cùng chỉ có một lựa chọn; vì thế không thể phân công đủ cả ba người, dù còn việc 2 và 3 chưa ai nhận.

Ta cũng có thể xuất một chứng chỉ ngắn rằng matching hiện tại là lớn nhất. **Vertex cover** là tập đỉnh chạm vào mọi cạnh. Mỗi cạnh của matching cần một đỉnh riêng trong cover, vì các cạnh matching không chung đầu mút; do đó kích thước matching không thể lớn hơn bất kỳ vertex cover nào. Kőnig chứng minh rằng trong đồ thị hai phía, luôn tìm được cover có kích thước đúng bằng maximum matching.

Với matching `{A-1,C-2}`, B là đỉnh trái chưa ghép. Bắt đầu từ mọi đỉnh trái chưa ghép, đi qua cạnh chưa ghép theo chiều `L→R`, rồi qua cạnh đang ghép theo chiều `R→L`. Đặt `Z_L,Z_R` là các đỉnh tới được. Vertex cover tối thiểu gồm mọi đỉnh bên trái không thuộc `Z_L`, hợp với `Z_R`:

| Bước tìm từ B | Tập tới được sau bước | Ý nghĩa |
| --- | --- | --- |
| Bắt đầu ở B | `Z_L={B}` | B đang chưa ghép |
| Đi cạnh chưa ghép `B-1` | `Z_R={1}` | Có thể thử chuyển sang đỉnh 1 |
| Đi cạnh đang ghép `1-A` | `Z_L={A,B}` | Muốn lấy 1 thì phải dời A |
| A chỉ nối với 1 | Không tới được R chưa ghép | Không có đường tăng bắt đầu từ B |

Các đỉnh bên trái chưa tới được là `{C}`; hợp với `Z_R={1}` ta được cover `{C,1}`. Tập này chạm các cạnh `A-1`, `B-1`, `C-2` và `C-3`; kích thước 2, bằng matching `{A-1,C-2}`. Matching size 2 và cover size 2 kẹp giá trị tối ưu từ hai phía, nên không cần so nó với mọi matching khác. Điều này cũng minh họa định lý Kőnig và cách lấy minimum vertex cover từ maximum matching.

## Chuyển bài toán về luồng nguyên

Thêm nguồn nối mỗi đỉnh trái capacity 1; chuyển cạnh hai phía thành cạnh `L→R` capacity 1; mỗi đỉnh phải nối đích capacity 1. Matching kích thước `k` tạo luồng `k` bằng các đường `s→left→right→t`.

Chiều ngược, luồng nguyên trên mạng này chọn tối đa một cạnh qua mỗi đỉnh trái và phải vì hai cạnh biên capacity 1. Các cạnh giữa hai phía chảy 1 tạo matching. Thuật toán đường tăng với capacity nguyên duy trì tính nguyên, nên max-flow cho maximum matching. Tăng capacity có thể mô hình hóa mỗi người/nhóm nhận nhiều việc, nhưng lúc đó kết quả là biến thể capacity, không còn matching một-một nguyên bản.

```note-visualization
{"id":"matching-as-flow","preset":"normal"}
```

## Số cặp và tổng phí là hai mục tiêu khác nhau

Cho ma trận phí: A-1 giá 1, A-2 giá 2, B-1 giá 2, B-2 giá 100. Cả hai cách ghép đủ đều có 2 cặp. `{A-1,B-2}` tốn 101, `{A-2,B-1}` tốn 4. Maximum matching không có thông tin để ưu tiên cách thứ hai nếu chỉ xét tồn tại cạnh.

Bài assignment thường yêu cầu ghép mỗi người đúng một việc và tối thiểu tổng chi phí. Hungarian có cài đặt `O(n³)` cho ma trận chi phí vuông `n×n`; với ma trận chữ nhật, thêm hàng/cột giả chỉ khi chúng thật sự biểu diễn lựa chọn “không nhận việc” với penalty phù hợp. Nếu cần matching có lực lượng lớn nhất rồi rẻ nhất trong số đó, trước hết tìm `k`, kích thước maximum matching, sau đó dùng min-cost flow để gửi đúng `k` đơn vị. Nếu đề bắt buộc ghép đủ, kiểm tra tính khả thi trước khi tối ưu phí; perfect matching không mặc nhiên tồn tại.

Cặp bị cấm nên biểu diễn bằng không có cạnh khi mô hình cho phép. Nếu dùng chi phí rất lớn trong ma trận, phải bảo đảm nó vượt mọi lời giải hợp lệ cần so và không làm tràn khi cộng; sau cùng vẫn kiểm tra có cặp cấm nào được nhận không. Một số lớn không biến phương án bất khả thi thành phương án hợp lệ.

```note-visualization
{"id":"min-cost-assignment","preset":"normal"}
```

**Tự kiểm tra:** đường nào sửa `{A-1}` thành hai cặp ở ví dụ đầu? Tập `S={A,B}` nói gì về việc ghép đủ ba người? Vì sao matching `{A-1,C-2}` đã được chứng minh là lớn nhất? Hai perfect matching trong ma trận phí chênh nhau bao nhiêu?

**Giải thích:** lật `B-1-A-2`, bỏ A-1 rồi thêm B-1 và A-2. Với `S={A,B}`, chỉ có láng giềng 1 nên Hall bị vi phạm và không thể ghép đủ cả ba người. Matching size 2 có vertex cover `{C,1}` cũng size 2, nên theo Kőnig matching đó là maximum. Hai tổng 101 và 4 chênh 97; kích thước matching bằng nhau không phản ánh chênh lệch phí. Khi thiết kế bài phân công, phải ghi cả yêu cầu về số người được ghép và tiêu chí chi phí.

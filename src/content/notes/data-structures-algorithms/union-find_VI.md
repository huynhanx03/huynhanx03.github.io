---
title: "Union-Find: quản lý thành phần liên thông khi cạnh được thêm"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/union-find"
series: "DSA nâng cao"
seriesOrder: 10
tags: ["disjoint-set", "union-find", "path-compression", "kruskal"]
description: "Find, union by size, nén đường đi và giới hạn của cấu trúc khi xóa cạnh."
draft: false
updated: 2026-10-28
---

Ban đầu mỗi người thuộc một nhóm riêng. Mỗi lần nhận tin hai người cùng nhóm, ta gộp hai nhóm; sau đó chỉ cần hỏi hai người đã thuộc cùng nhóm chưa. Nếu không có thao tác tách nhóm, giữ toàn bộ đường nối thường là thông tin dư. Disjoint-set union (DSU), hay Union-Find, chỉ giữ cách chia các phần tử thành các tập không giao nhau.

`Find(x)` trả một đại diện; `Union(a,b)` gộp tập chứa a và tập chứa b. Đại diện là nhãn nội bộ, không nhất thiết là phần tử nhỏ nhất hay xuất hiện sớm nhất. Mã đại diện chỉ dùng để so hai phần tử có cùng tập hay không; đừng xem nó là ID nghiệp vụ trừ khi API hứa giữ ý nghĩa đó.

Trước khi chọn cách biểu diễn, hãy nhìn hai cách ngây thơ. Quick-Find lưu mã tập ngay ở từng phần tử: hỏi rất nhanh, nhưng gộp hai tập phải đổi mã của mọi phần tử thuộc một tập. Quick-Union lưu cha của mỗi node: gộp hai tập chỉ nối hai gốc, nhưng nếu luôn nối theo một chiều tùy ý, cây có thể thành một dây dài. DSU dùng cây cha có cân bằng để không trả giá ở mỗi thao tác.

| Cách làm | `Find` | `Union` | Điều cần nhớ |
| --- | --- | --- | --- |
| Quick-Find | `O(1)` | `O(n)` | Gộp phải sửa nhãn của cả một tập. |
| Quick-Union không cân bằng | `O(h)` | `O(h)` | `h` là chiều cao; trường hợp xấu nhất `h=O(n)`. |
| Nối cây nhỏ vào cây lớn | `O(log n)` trong trường hợp xấu nhất | `O(log n)` | Chiều cao được chặn bởi cách chọn gốc. |
| Nối cây nhỏ vào cây lớn + nén đường | Chi phí khấu hao `O(α(n))` mỗi thao tác | Chi phí khấu hao `O(α(n))` mỗi thao tác | Cận áp dụng cho cả chuỗi; một lần riêng lẻ vẫn có thể tốn hơn hằng số. |

Ví dụ với Quick-Union luôn nối gốc của đối số thứ nhất vào gốc của đối số thứ hai: lần lượt gọi `Union(0,1)`, `Union(1,2)`, `Union(2,3)` sẽ tạo đường `0 → 1 → 2 → 3`. `Find(0)` phải đi qua cả đường đó. Quy tắc “gốc của cây ít phần tử hơn vào gốc của cây nhiều phần tử hơn” ngăn cây dài ra như vậy.

## Một rừng cây cha biểu diễn các tập

Mỗi phần tử có parent; gốc tự trỏ vào chính nó. Mọi node đi theo parent tới cùng gốc thuộc một tập. Các parent này chỉ là cách DSU mã hóa việc chia tập; chúng không nhất thiết là cạnh thật của đồ thị, nên đường parent không phải đường đi để xuất cho người dùng. `size` chỉ lưu kích thước đáng tin tại gốc; các ô size của node đã thành con có thể là giá trị cũ.

Khai báo Go sau dùng hai slice dài n và tạo đủ n phần tử ngay từ đầu. `NewDSU` yêu cầu n không âm; mọi x,a,b dùng sau đó phải thuộc `[0,n)`. Code không có `MakeSet` để thêm phần tử sau này, không thêm nhánh kiểm tra index ở từng method, và `Find` có sửa parent để nén đường.

```go
type DSU struct { parent, size []int }

func NewDSU(n int) *DSU {
    d := &DSU{make([]int, n), make([]int, n)}
    for i := 0; i < n; i++ { d.parent[i], d.size[i] = i, 1 }
    return d
}

func (d *DSU) Find(x int) int {
    if d.parent[x] != x { d.parent[x] = d.Find(d.parent[x]) }
    return d.parent[x]
}

func (d *DSU) Union(a, b int) bool {
    ra, rb := d.Find(a), d.Find(b)
    if ra == rb { return false }
    if d.size[ra] < d.size[rb] { ra, rb = rb, ra }
    d.parent[rb] = ra
    d.size[ra] += d.size[rb]
    return true
}
```

Khi khởi tạo, parent[i]=i,size[i]=1: mỗi tập có một phần tử. Union trước hết Find hai gốc. Nếu bằng nhau, không nối nữa và trả false; nối một gốc vào chính tập của nó bằng cách khác có thể tạo chu trình hoặc đếm size sai. Nếu khác, gắn gốc tập nhỏ vào gốc tập lớn, cộng size ở gốc sống và trả true.

## Theo dõi một lần gộp nhiều tầng

Với n=4:

| Thao tác | Parent sau thao tác | Size đáng tin ở gốc |
| --- | --- | --- |
| khởi tạo | `[0,1,2,3]` | mỗi gốc 1 |
| Union(0,1) | `[0,0,2,3]` | size[0]=2,size[2]=1,size[3]=1 |
| Union(2,3) | `[0,0,2,2]` | size[0]=2,size[2]=2 |
| Union(1,3) | `[0,0,0,2]` | size[0]=4 |

Ở lần gộp cuối, Find(1)=0,Find(3)=2. Hai tập bằng size; code giữ ra=0 và gắn 2 dưới 0. Node 3 vẫn trỏ vào 2, nên cây có đường 3→2→0. Tập đúng dù chưa làm phẳng toàn bộ.

```note-visualization
{"id":"union-by-size","preset":"normal"}
```

Không nén đường, union-by-size đã cho chiều cao O(log n): mỗi lần độ sâu một node tăng, cây chứa nó được gắn vào cây ít nhất lớn bằng, nên kích thước tập chứa nó tối thiểu gấp đôi. Kích thước không vượt n, do đó độ sâu chỉ tăng O(log n) lần.

Có thể dùng `rank` thay cho `size`. Rank bắt đầu từ 0; khi hai gốc cùng rank được nối, rank gốc mới tăng 1. Rank là cận trên cho chiều cao, không phải lúc nào cũng là chiều cao thật: nén đường có thể làm cây thấp hơn mà không cần sửa rank. Size và rank là hai quy tắc cân bằng khác nhau; không được dùng điều kiện cập nhật của quy tắc này cho mảng của quy tắc kia. Code bên trên dùng `size`.

## Find vừa trả đại diện vừa rút ngắn đường lần sau

Gọi Find(3) trên trạng thái cuối: đi đến 2, rồi 0; khi trả về, gán parent[2]=0 và parent[3]=0. Parent trở thành `[0,0,0,0]`. Không đổi phần tử thuộc tập nào, chỉ đổi đường để tới cùng gốc. Các Find sau từ 3 nhanh hơn nhờ việc đã làm.

```note-visualization
{"id":"path-compression","preset":"normal"}
```

Với nối cây nhỏ vào cây lớn cùng nén đường, tổng chi phí của m thao tác `Find`/`Union` sau khởi tạo là `O(m α(n))`, cộng `O(n)` để khởi tạo; một số cách phát biểu tính cả `MakeSet` vào m. α là nghịch đảo Ackermann: nó hỏi cần bao nhiêu tầng của một hàm tăng cực nhanh để chạm tới n, nên bản thân nó tăng cực chậm. α vẫn tăng không giới hạn về mặt toán học, vì vậy đây không phải `O(1)` tuyệt đối cho từng lần `Find`; một lần đầu vẫn có thể đi qua nhiều parent.

Chi phí khấu hao ở đây không phải trung bình theo dữ liệu ngẫu nhiên. Cận nói rằng tổng chi phí của cả chuỗi thao tác bị chặn; một `Find` có thể gặp đường dài, nhưng nén đường làm những lần sau rẻ hơn. Phân tích đầy đủ của `α(n)` cần phân tầng các mức rank và phức tạp hơn nhiều so với thao tác DSU; điều cần giữ khi dùng là cận này thuộc về cả chuỗi, không phải lời hứa từng lệnh chạy trong `O(1)`.

Bộ nhớ mảng O(n); bản Find đệ quy còn dùng stack theo đường đi, bị chặn O(log n) nhờ union-by-size trước nén trong cấu trúc này. Nếu tự sửa parent tùy ý, không thể tiếp tục mượn cận ấy. Path compression còn khiến một truy vấn tưởng như “chỉ hỏi” có ghi, nên không dùng đồng thời thiếu đồng bộ.

## Thêm cạnh kết nối được ánh xạ thành Union

Trong đồ thị vô hướng, ban đầu n thành phần. Thêm cạnh u–v thì Union(u,v). Nếu hai gốc khác, hai thành phần hợp nhất và số thành phần giảm một; nếu cùng gốc, đã có đường giữa hai đầu, thêm cạnh không giảm số thành phần. DSU chỉ cần biết quan hệ này, không giữ một đường cụ thể để xuất ra.

Kruskal sắp cạnh theo trọng số rồi thử Union. Nhận cạnh khi true vì nó nối hai thành phần hiện khác nhau; từ chối khi false để tránh chu trình. Lập luận chọn cạnh nhẹ để tối ưu thuộc thuật toán Kruskal; DSU đảm nhận kiểm tra thành phần/chu trình, không tự chứng minh tối ưu chỉ từ bool trả về. Nếu đồ thị không liên thông, các cạnh nhận tạo rừng bao trùm thay vì một cây bao trùm toàn bộ.

Có thể lưu thêm thông tin ở gốc đang đại diện cho tập: kích thước, tổng giá trị hoặc giá trị nhỏ nhất/lớn nhất. Khi `Union` thành công, gộp metadata vào gốc sống; khi thất bại thì không đổi gì. Với code này, `size[Find(x)]` cho số phần tử trong tập của x. Nếu cần biết tổng số thành phần, lưu một biến riêng và giảm nó mỗi khi `Union` trả về `true`. DSU không giữ danh sách có thứ tự các thành viên hay một đường đi cụ thể giữa hai đỉnh; nếu cần liệt kê chúng, phải lưu thêm cấu trúc khác.

## Xóa cạnh là một câu hỏi khác

Cho cạnh 0–1 và 1–2. Sau hai Union, cả ba chung tập. Nếu xóa 1–2, node 2 tách ra, nhưng parent DSU vẫn chỉ nói đã từng gộp chung; không có dữ liệu đủ để tự tách. Nếu còn cạnh 0–2 khác, xóa 1–2 lại chưa làm tách. Vì vậy “đảo ngược một Union gần đây” không tự mô phỏng được mọi thao tác xóa cạnh trực tuyến.

Dynamic connectivity cần kỹ thuật khác hoặc xử lý offline theo thời gian với rollback DSU. Rollback ghi những thay đổi để hoàn tác; path compression sửa nhiều parent trong Find nên thường không tiện kết hợp cách rollback đơn giản. Một thiết kế rollback thường giữ union-by-size mà bỏ nén để kiểm soát số thay đổi; không mặc định mang nguyên cận α(n) sang mọi biến thể ấy.

## Tự kiểm tra

**1.** Sau trace trên mà chưa Find(3) lần nữa, parent[1] và parent[3] khác nhau. Chúng có khác tập không? **2.** Union cùng tập có giảm số thành phần không? **3.** Xóa cạnh nào làm DSU cũ trả lời lỗi thời?

**Giải thích:** Parent trực tiếp 0 và 2 khác nhưng Find cả hai đều 0; phải so root, không so cha gần nhất. Union false không giảm thành phần và không cộng size. Trong chuỗi 0–1–2 không có cạnh khác, bỏ 1–2 khiến 2 tách khỏi 0 nhưng DSU cũ vẫn báo chung; đó là ranh giới của hợp đồng chỉ gộp.

Đọc thêm: [MIT 6.046J, Lecture 16: Disjoint-Set Data Structures](https://ocw.mit.edu/courses/6-046j-design-and-analysis-of-algorithms-spring-2012/dbbca5218779336114dcd3b3195e7783_MIT6_046JS12_lec16.pdf) phát triển từ danh sách liên kết đến union-by-rank, nén đường và cận khấu hao; [MIT 6.046J, Recitation 3: Union-Find and Amortization](https://ocw.mit.edu/courses/6-046j-design-and-analysis-of-algorithms-spring-2015/d25d9d3ba96321326601c8f6dd073e60_MIT6_046JS15_Recitation3.pdf) minh họa cách tính chi phí nối tập nhỏ vào tập lớn; [Tarjan, Efficiency of a Good but Not Linear Set Union Algorithm](https://www2.eecs.berkeley.edu/Pubs/TechRpts/1974/Archive/ERL-m-434.pdf) phân tích quy tắc nối theo kích thước cùng nén đường; [Princeton COS 226: Union-Find](https://www.cs.princeton.edu/courses/archive/spring21/cos226/lectures/15UnionFind.pdf) có các biến thể quick-find, quick-union và weighted quick-union.

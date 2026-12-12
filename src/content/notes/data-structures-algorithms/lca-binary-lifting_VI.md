---
title: "LCA và binary lifting: tìm tổ tiên chung gần nhất"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/lca-binary-lifting"
series: "DSA nâng cao"
seriesOrder: 23
tags: ["tree", "lca", "binary-lifting", "ancestor"]
description: "Tiền xử lý các tổ tiên cách 1, 2, 4 bước để trả truy vấn LCA và khoảng cách trên cây."
draft: false
updated: 2026-10-28
---

Hai file ở hai thư mục con có một thư mục chung gần nhất chứa cả hai. Trên cây có gốc, ý tưởng ấy là LCA của hai nút `u,v`: nút sâu nhất nằm trên cả hai đường từ gốc tới chúng. Lần theo cha từng bước trả được đáp án, nhưng trên cây dây dài `n`, một truy vấn có thể mất `O(n)`.

Binary lifting chuẩn bị những lần nhảy 1, 2, 4, 8 cạnh. Một khoảng cách nguyên là tổng các lũy thừa hai, nên không cần đi từng cạnh. Phần chính dùng cây cố định, gốc cố định và nhiều truy vấn. Cuối bài có một biến thể riêng cho trường hợp cây chỉ lớn thêm bằng cách gắn lá.

## Xây bảng từ cha trực tiếp

Duyệt BFS hoặc DFS từ `root`, tính `parent[v]` và `depth[v]` theo số cạnh. Đặt cha gốc bằng `-1`, độ sâu gốc bằng 0. Với danh sách cạnh vô hướng, bỏ cạnh trở về cha; nếu đầu vào chưa được bảo đảm là cây, còn phải kiểm tra hoặc dùng visited phù hợp.

`up[k][v]` là tổ tiên cách `2^k` cạnh, hoặc `-1` nếu không có. Hàng 0 là cha trực tiếp. Muốn đi `2^k` cạnh, đi hai lần `2^(k-1)`:

`up[k][v] = up[k-1][up[k-1][v]]`.

Nếu nút trung gian là `-1`, kết quả cũng là `-1`, không được dùng nó làm chỉ số. Chọn số tầng `K` đủ sao cho `2^K>n`. Tính các hàng tăng theo `k`, với `n` nút mỗi hàng: thời gian và bộ nhớ `O(n log n)`.

```note-visualization
{"id":"ancestor-table","preset":"normal"}
```

Với `0→{1,2}`, `1→{3,4}`, ta có `up[0]=[-1,0,0,1,1]`, `up[1]=[-1,-1,-1,0,0]`; hàng `up[2]` toàn -1. Hai lần đi cha từ 3 là 3→1→0, nên `up[1][3]=0`, không phải một nút chọn theo giá trị ID.

## Phân tích steps thành các bit

```go
func Jump(v, steps int, up [][]int) int {
    bit := 0
    for steps > 0 && v != -1 {
        if steps&1 == 1 { v = up[bit][v] }
        steps >>= 1
        bit++
    }
    return v
}
```

Đây là hàm Go nhận bảng đã xây; `steps>=0`, nút đầu hợp lệ và số tầng phải đủ cho các bit cần dùng. Sau mỗi vòng, các bit đã xử lý là số cạnh đã đi, các bit còn lại là phần chưa đi. Ví dụ nhảy 5 cạnh dùng bit 0 và 2, tức một bước 1 cạnh và một bước 4 cạnh từ vị trí đã cập nhật. Nếu tổ tiên không tồn tại, hàm dừng với -1 trước khi đọc bảng bằng chỉ số ấy.

LCA không tự gọi Jump với khoảng cách vượt miền: nó dùng hiệu hai độ sâu trong cùng cây. Nếu cung cấp Jump như API tổng quát, caller vẫn phải xử lý bước nhảy lớn hơn phạm vi bảng thay vì giả định hàm luôn trả -1 an toàn.

## Nâng hai nút mà không vượt qua đáp án

Trước tiên nâng nút sâu hơn bằng hiệu độ sâu. Nếu hai nút trùng nhau, nút đó là LCA, kể cả khi một nút ban đầu là tổ tiên của nút kia. Nếu còn khác nhau, xét tầng từ lớn xuống: chỉ nhảy cả hai khi hai tổ tiên ở tầng đó tồn tại và khác nhau.

```go
func LCA(u, v int, depth []int, up [][]int) int {
    if depth[u] < depth[v] { u, v = v, u }
    u = Jump(u, depth[u]-depth[v], up)
    if u == v { return u }
    for k := len(up)-1; k >= 0; k-- {
        pu, pv := up[k][u], up[k][v]
        if pu != -1 && pv != -1 && pu != pv {
            u, v = pu, pv
        }
    }
    return up[0][u]
}
```

Hàm giả sử hai nút hợp lệ cùng cây và bảng đầy đủ. Khi hai nút đang cùng độ sâu bên dưới LCA, nhảy đến hai tổ tiên khác nhau vẫn giữ chúng ở hai nhánh dưới đáp án. Nếu hai tổ tiên bằng nhau, nhảy sẽ đặt cả hai vào hoặc phía trên LCA và có thể bỏ qua nút chung sâu nhất. Bỏ bước ấy và thử bước nhỏ hơn giúp tiến gần mà không vượt. Khi hết tầng, hai nút khác nhau nhưng có cùng cha; cha đó là LCA.

Với cây ví dụ, `LCA(3,4)=1`. Với `LCA(3,2)`, nâng 3 lên 1 để cùng độ sâu với 2. Cha của 1 và 2 đều 0 nên không nhảy vào cùng cha trong vòng lặp; trả 0 ở cuối. `LCA(u,u)=u` dừng ngay sau cân bằng độ sâu.

```note-visualization
{"id":"lca-query","preset":"normal"}
```

Mỗi Jump và vòng xét tầng dùng `O(log n)`, nên mỗi LCA có cùng cận. Rừng cần thêm component ID: hai nút khác thành phần không có LCA. Không gọi hàm trên chúng rồi hy vọng một giá trị parent ngẫu nhiên có ý nghĩa.

## Từ tổ tiên chung đến khoảng cách

Đường duy nhất từ `u` tới `v` đi từ `u` lên `l=LCA(u,v)` rồi xuống `v`. Số cạnh là `(depth[u]-depth[l])+(depth[v]-depth[l])`, tức `depth[u]+depth[v]-2*depth[l]`.

Với trọng số, giữ thêm tổng trọng số từ gốc `rootDist`. Thay depth bằng rootDist trong công thức để tính tổng trọng số đường duy nhất; vẫn giữ depth theo số cạnh để nâng nút. Với trọng số âm, công thức vẫn là tổng trên đường cây duy nhất, nhưng không nên tự coi nó là metric thỏa các tính chất khoảng cách không âm.

```note-visualization
{"id":"tree-distance","preset":"normal"}
```

Thay gốc theo query làm câu trả lời LCA đổi; LCA theo gốc tiền xử lý không phải đáp án trực tiếp. Có kỹ thuật dùng ba LCA dưới gốc cũ để xử lý, nhưng bài này giữ phạm vi gốc cố định. Đặt cha gốc là chính gốc cũng là một quy ước cài đặt được, song phải điều chỉnh ý nghĩa của “không có tổ tiên” và Jump; không trộn nó với sentinel -1 trong code này.

DFS đệ quy trên cây rất sâu dùng nhiều stack; BFS/stack tường minh giúp kiểm soát việc duyệt. Nếu chỉ có vài query hoặc cây nhỏ, đi cha trực tiếp có thể đơn giản hơn chi phí xây bảng.

## Khi cây chỉ thêm lá: một con trỏ jump mỗi nút

Bảng `up[k][v]` lưu nhiều tổ tiên cho mỗi nút, nên cần `O(n log n)` bộ nhớ. Nếu cây được xây dần bằng cách thêm lá, có thể dùng một con trỏ `jump` cho mỗi nút. Cấu trúc này giữ `parent`, `depth` và `jump`; một lần thêm lá chỉ tạo một nút mới, không sửa các nút cũ. Đây là cấu trúc cho cây hiện tại, không lưu các phiên bản lịch sử như persistent data structure.

Gốc tự trỏ qua `jump`. Với nút mới `leaf` có cha `p`, so sánh độ dài hai bước nhảy liên tiếp của `p`:

Đoạn code giả định `p` khác `nil` và đã có `Parent`, `Depth`, `Jump` hợp lệ. Gốc được khởi tạo đúng như dưới đây; mọi lời gọi `AncestorAtDepth` phải nhận độ sâu đích trong `[0, u.Depth]`, còn hai nút của `LCAWithJumps` phải thuộc cùng một cây có gốc. Code bỏ qua kiểm tra hợp đồng để làm rõ quy tắc nhảy; API nhận dữ liệu ngoài nên kiểm tra các điều kiện này trước khi gọi.

```go
type Node struct {
	Depth  int
	Parent *Node
	Jump   *Node
}

func AddLeaf(p *Node) *Node {
	leaf := &Node{Depth: p.Depth + 1, Parent: p}
	if p.Depth-p.Jump.Depth == p.Jump.Depth-p.Jump.Jump.Depth {
		leaf.Jump = p.Jump.Jump
	} else {
		leaf.Jump = p
	}
	return leaf
}

func AncestorAtDepth(u *Node, targetDepth int) *Node {
	for u.Depth > targetDepth {
		if u.Jump.Depth < targetDepth {
			u = u.Parent
		} else {
			u = u.Jump
		}
	}
	return u
}

func LCAWithJumps(u, v *Node) *Node {
	if u.Depth < v.Depth {
		u, v = v, u
	}
	u = AncestorAtDepth(u, v.Depth)
	for u != v {
		if u.Jump == v.Jump {
			u, v = u.Parent, v.Parent
		} else {
			u, v = u.Jump, v.Jump
		}
	}
	return u
}
```

Khởi tạo gốc bằng `root.Parent=nil`, `root.Depth=0`, `root.Jump=root`. Với cây `0→{1,2}`, `1→{3,4}`, các nút 3 và 4 cùng có cha 1, cùng độ sâu 2, và cùng `jump=1`. Vì hai con trỏ jump trùng nhau, truy vấn `LCAWithJumps(3,4)` đi từng bước cha lên 1. Với `LCAWithJumps(3,2)`, trước hết nâng 3 về độ sâu 1, rồi hai nút cùng đi lên gốc 0.

Quy tắc cập nhật có thể nhìn qua độ dài bước nhảy. Đặt `d = depth[p] - depth[p.jump]`. Nếu bước nhảy trước đó cũng dài `d`, lá mới nhảy tới `p.jump.jump`, qua `2d+1` cạnh; nếu không, nó trỏ ngay tới `p`. Điều kiện này duy trì cách phân nhóm các đoạn đường theo biểu diễn skew-binary. Nhờ đó, khi tìm tổ tiên, ta đi theo `jump` nếu nó không vượt quá độ sâu đích; nếu nó đi quá, ta chỉ lùi một cạnh qua `parent`. Khi hai nút cùng độ sâu có `jump` khác nhau, cả hai có thể nhảy qua các đoạn riêng mà vẫn tiến dần tới LCA; khi `jump` bằng nhau, bước nhảy chung có thể đã nằm trên hoặc qua LCA, nên ta lùi mỗi nút một cạnh để không vượt qua điểm gặp đầu tiên. Bài của Myers chứng minh số bước tìm tổ tiên là `O(log n)`; VNOI cũng trình bày LCA theo các con trỏ này trong `O(log n)`.

Mỗi lần thêm một lá tốn `O(1)` thời gian và một nút bộ nhớ; truy vấn tổ tiên hoặc LCA tốn `O(log n)`. Bài VNOI cũng mô tả xóa lá bằng cách hoàn tác lần thêm gần nhất; đoạn code trên chỉ cài đặt thêm lá, không quản lý danh sách con hay thao tác xóa. Trong Go, bỏ liên kết có thể là `O(1)`, nhưng thời điểm thu hồi bộ nhớ do garbage collector quyết định. Cấu trúc không hỗ trợ đổi cha tùy ý, xóa nút trong, đổi gốc hoặc mọi kiểu cập nhật cạnh. Nếu cần duyệt danh sách con, phải lưu thông tin cạnh riêng. Quy tắc `jump` khó tự chứng minh hơn bảng `2^k`, nên với cây cố định, bảng chuẩn phía trên thường dễ triển khai và rà lỗi hơn.

**Tự kiểm tra:** hàng `up[1]` của cây ví dụ là gì? Vì sao không nhảy khi hai tổ tiên bằng nhau? Khoảng cách 3 tới 2 bằng bao nhiêu?

**Giải thích:** hàng đó là `[-1,-1,-1,0,0]`. Một tổ tiên chung ở bước lớn có thể nằm trên đáp án, nên cần giữ hai nhánh khác nhau và giảm bước. Khoảng cách bằng `2+1-2*0=3`, theo đường 3→1→0→2. Tách đường tại LCA vừa chứng minh công thức vừa chỉ ra vì sao trừ phần từ gốc đến LCA hai lần.

**Tự kiểm tra biến thể:** khi thêm lá có cha `p`, khi nào `leaf.Jump` trỏ tới `p`, khi nào trỏ tới `p.Jump.Jump`? Vì sao cách này không phù hợp nếu cần đổi cha của một nút cũ?

**Giải thích:** Nếu hai khoảng `p→p.Jump` và `p.Jump→p.Jump.Jump` dài khác nhau, `leaf.Jump=p`; nếu chúng bằng nhau, lá nhảy qua cả hai đoạn bằng `p.Jump.Jump`. Đổi cha làm thay đổi đường tổ tiên của nút cũ và có thể khiến nhiều con trỏ `jump` phía dưới không còn đúng; cấu trúc chỉ cập nhật lá mới, không xây lại chúng.

## Nguồn tham khảo

- [VNOI Wiki — Các phương pháp giải bài toán LCA](https://wiki.vnoi.info/vi/algo/data-structures/lca): phần binary lifting nêu bảng tổ tiên `2^k`, cân bằng độ sâu, nâng hai nút và cận `O(n log n)` tiền xử lý, `O(log n)` mỗi truy vấn.
- [USACO Guide — Binary Jumping](https://usaco.guide/plat/binary-jump): giải thích phân rã số bước theo bit, bảng tổ tiên, LCA và khoảng cách trên cây.
- [VNOI Magazine 2023, “Nhảy nhị phân với bộ nhớ O(n)”](https://oj.vnoi.info/pdf/vnoi-magazine-2023-compressed.pdf), trang 102–106: biến thể một con trỏ `jump` mỗi nút, thêm lá, truy vấn tổ tiên/LCA và các giới hạn của cách làm.
- Eugene W. Myers, [“An Applicative Random-Access Stack”](https://publications.mpi-cbg.de/Myers_1983_6328.pdf), *Information Processing Letters* 17(5), 1983, trang 241–248: biểu diễn skew-binary, phép cập nhật con trỏ, truy vấn phần tử ngẫu nhiên và chứng minh cận logarit. Biến thể trên cây dùng cùng ý tưởng để tìm một tổ tiên trong chuỗi cha.

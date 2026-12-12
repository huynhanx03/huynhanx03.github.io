---
title: "Cây tìm kiếm nhị phân: tìm, thêm, xóa mà vẫn giữ thứ tự"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "intermediate"
translationKey: "data-structures-algorithms/binary-search-trees"
series: "DSA cơ bản"
seriesOrder: 16
tags: ["bst", "search-tree", "deletion", "invariant"]
description: "Bất biến BST, ba trường hợp xóa và tác động của chiều cao lên mọi thao tác."
draft: false
updated: 2026-10-28
---

Một cây nhị phân chưa tự cho phép tìm kiếm nhanh. Để so một khóa với gốc rồi bỏ cả cây con, ta cần một quy tắc đúng với **mọi hậu duệ**: khóa bên trái nhỏ hơn khóa gốc, bên phải lớn hơn. Đó là bất biến của binary search tree, BST.

Bài này dùng khóa phân biệt. Nếu cho trùng, cần quyết định tăng bộ đếm, giữ một danh sách payload, đưa bằng nhau về một phía hoặc từ chối; quy tắc ấy sẽ ảnh hưởng tìm và xóa. Không trộn các chính sách giữa các thao tác.

## Mỗi bước tìm loại một miền khóa

Cho gốc 5, trái 3, phải 7; 7 có con 6 và 8. Tìm 6: so với 5 rồi sang phải vì mọi khóa trái nhỏ hơn 5; so với 7 rồi sang trái vì mọi khóa phải của 7 lớn hơn 7; gặp 6 thì thành công. Nếu đi đến nil, đường được bất biến cho phép đã hết nên khóa không tồn tại.

Hàm Go sau dùng kiểu `TreeNode` với Value, Left, Right đã định nghĩa trong [bài cây và phép duyệt](/vi/notes/data-structures-algorithms/trees-and-traversals/). Khai báo hàm ở phạm vi package, không cần import:

```go
func Contains(root *TreeNode, key int) bool {
    for root != nil {
        if key == root.Value { return true }
        if key < root.Value { root = root.Left } else { root = root.Right }
    }
    return false
}
```

Bất biến của vòng là nếu khóa có trong cây ban đầu, nó nằm trong cây con tại root hiện tại. So sánh chỉ chọn nhánh được phép theo miền khóa, nên không bỏ mất nó. Mỗi lượt xuống một tầng; thời gian O(h), phụ O(1) cho phiên bản lặp, với h là chiều cao theo bậc của đường đi.

```note-visualization
{"id":"bst-search","preset":"normal"}
```

Khi thêm, cũng đi theo đường tìm cho tới liên kết nil rồi gắn node mới. Miền hợp lệ của node mới là giao các điều kiện từ mọi tổ tiên. Chỉ kiểm tra quan hệ với cha chưa đủ: gốc 10, con trái 5, con phải của 5 là 12 vi phạm BST dù 12>5 đúng tại cạnh cuối.

```note-visualization
{"id":"bst-insert","preset":"normal"}
```

Chèn 1,2,3,4 theo thứ tự vào BST thường tạo dây nghiêng phải; h=n-1 và thao tác có thể Θ(n). Cây không tự cân bằng vì node có hai ô con. Khi tương đối cân bằng h=O(log n), cùng thuật toán tìm/thêm mới có chi phí logarithmic. Không chuyển kết luận có điều kiện ấy thành lời hứa của mọi BST.

## Thứ tự inorder đến từ toàn cây con

Duyệt cây trái, node, cây phải. Theo quy nạp, hai cây con đã được inorder theo thứ tự tăng. Mọi khóa trái nhỏ hơn node, mọi khóa phải lớn hơn node, nên nối ba phần cho dãy tăng toàn cục. Duyệt hết O(n), dù một thao tác tìm chỉ đi O(h) node.

Minimum đi trái đến hết, maximum đi phải đến hết. Successor của node có cây phải là minimum của cây phải. Nếu không có cây phải, cần tổ tiên gần nhất mà node nằm trong nhánh trái của tổ tiên đó; có thể giữ ứng viên trên đường tìm từ gốc. Predecessor đối xứng. Các cách này O(h), không nhất thiết phải inorder toàn cây để lấy một khóa kế tiếp.

Hãy dùng các hàng xóm này để xếp lịch hạ cánh. Giả sử các giờ đã đặt là `{41, 46, 49, 56}` phút và quy tắc từ chối giờ mới nếu nó cách một lịch cũ **ít hơn** `k=3` phút. Khi thử `t=44`, successor là 46, chỉ cách 2 phút nên phải từ chối. Với `t=53`, predecessor 49 cách 4 phút, successor 56 cách đúng 3 phút; không có giờ nào khác gần hơn, nên được nhận. Chỉ cần kiểm tra hai hàng xóm vì mọi khóa khác nằm xa hơn theo thứ tự.

Đây cũng là lý do chọn cấu trúc theo cả nhóm thao tác, không chỉ theo một thao tác:

| Cấu trúc | Tìm hai giờ kề | Thêm một giờ |
| --- | --- | --- |
| Mảng đã sắp xếp | O(log n) bằng tìm kiếm nhị phân | O(n) do phải dời phần tử |
| Min-heap | O(n) để tìm giờ gần nhất | O(log n) |
| Hash set | O(n) vì chỉ kiểm tra bằng nhau, không tìm hàng xóm | O(1) kỳ vọng |
| BST thường | O(h) | O(h) |

Nếu thời gian chỉ là số nguyên trong một miền nhỏ, có thể đánh chỉ số trực tiếp theo phút. Cách đó không hợp với độ chính xác tùy ý hoặc miền thời gian quá lớn. BST hỗ trợ tìm hàng xóm và chèn trên cùng đường đi, nhưng chỉ cây có `h=O(log n)` mới cho chi phí logarithmic.

## Lưu kích thước cây con để đếm theo hạng

Đôi khi ta cần biết có bao nhiêu khóa không vượt quá một mốc `t`, chứ không chỉ hỏi `t` có tồn tại hay không. Duyệt inorder rồi đếm sẽ tốn O(n). Ta có thể lưu thêm kích thước cây con ở mỗi node:

```text
49 (6)
├── 46 (2)
│   └── 43 (1)
└── 79 (3)
    ├── 64 (1)
    └── 83 (1)
```

Số trong ngoặc là số node của cả cây con tại node đó. Quy ước `size(nil)=0`; với node `v`, `size(v)=1+size(v.Left)+size(v.Right)`. Đây là một phần thông tin bổ sung (*augmentation*): thứ tự BST vẫn do các khóa quyết định, còn kích thước cây con giúp trả lời câu hỏi về vị trí.

Thêm field `SubtreeSize int` vào `TreeNode` từ bài trước; node lá bắt đầu với kích thước 1. Với khóa phân biệt như giả định của bài, `RankLE` đếm các khóa `≤ key`. Mỗi lần đi sang phải, toàn bộ cây con trái và node hiện tại chắc chắn không lớn hơn `key`, nên có thể cộng chúng ngay:

```go
func subtreeSize(node *TreeNode) int {
    if node == nil {
        return 0
    }
    return node.SubtreeSize
}

func RankLE(root *TreeNode, key int) int {
    rank := 0
    for root != nil {
        if key < root.Value {
            root = root.Left
        } else {
            rank += subtreeSize(root.Left) + 1
            root = root.Right
        }
    }
    return rank
}
```

Với `RankLE(root, 79)`, tại 49 ta cộng `size(46)+1=2+1=3` rồi đi phải; tại 79 ta cộng `size(64)+1=1+1=2` rồi đi phải tới nil. Kết quả là 5: dãy inorder là `43, 46, 49, 64, 79, 83`, trong đó đúng năm khóa không vượt quá 79.

Khi thêm node, kích thước tăng trên đường từ gốc tới node mới. Khi xóa, cần tính lại các node trên đường bị ảnh hưởng từ dưới lên; với node có hai con, đường từ vị trí cũ của successor đi lên cũng phải được cập nhật. Nếu quên một node, các truy vấn hạng phía trên nó có thể trả kết quả sai dù thứ tự BST vẫn đúng. Truy vấn `RankLE` tốn O(h), bộ nhớ phụ O(1); mỗi node lưu thêm một số nguyên, còn cây thường vẫn có thể cao n−1. Kích thước cây con không tự cân bằng cây.

**Nguồn đọc thêm:** [MIT 6.006 Fall 2011, Lecture 5](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-fall-2011/d9c745bbfb610e9e53f6aef4261f3805_MIT6_006F11_lec05.pdf), trang 6–7: truy vấn `Rank` và cách bổ sung kích thước cây con.

## Xóa lá hoặc node một con chỉ đổi đường vào

Lá không có hậu duệ, nên tháo liên kết từ cha là đủ. Node chỉ có một con được thay bởi chính cây con đó. Mọi khóa của cây con vẫn thuộc miền đã được node cũ cho phép từ tổ tiên, nên nối lên cha không phá thứ tự.

Nếu node là gốc, không có cha để sửa field. Hàm xóa phải trả gốc mới hoặc nhận cách truy cập biến gốc của caller. Với cây một node, kết quả là nil; sửa một tham số pointer cục bộ thành nil không tự đổi biến gốc ở caller.

## Hai con: thay bằng khóa sát nhất trong một phía

Xóa 7 trong cây ví dụ: successor là 8, minimum ở cây phải của 7. Thay bản ghi của 7 bằng bản ghi 8, rồi xóa node 8 cũ. Kết quả gốc 5, trái 3, phải 8 với con trái 6. Successor không thể có con trái; nếu có, nó chưa là minimum. Vì vậy lần xóa vị trí cũ chỉ rơi vào lá hoặc một con.

```note-visualization
{"id":"bst-delete","preset":"normal"}
```

Vì sao dùng 8 được? Mọi khóa trái của node cũ nhỏ hơn 7 nên cũng nhỏ hơn 8. Trong cây phải, 8 là minimum và được lấy đi ở vị trí cũ; mọi khóa còn lại lớn hơn 8. Hai phía do đó giữ đúng quan hệ với khóa thay thế. Dùng predecessor, maximum của cây trái, cho chứng minh đối xứng.

Nếu node lưu key cùng payload, phải di chuyển bản ghi tương ứng, không thay mỗi key rồi giữ payload của khóa khác. Nếu ứng dụng giữ handle tới node, “chép nội dung” và “chuyển node vật lý” có hệ quả khác: handle có thể vẫn trỏ cùng node nhưng nội dung đổi. API cần lựa chọn phù hợp với quyền sở hữu và cách định danh.

## Chi phí và lựa chọn có thứ tự

Tìm, thêm, xóa, min/max, predecessor/successor đều theo O(h) cho các thao tác đơn đã mô tả; duyệt toàn bộ O(n). Xóa hai con có thêm đường tìm successor nhưng tổng vẫn O(h), không nhân hai đường thành h².

Hash table phù hợp truy vấn equality kỳ vọng nhưng không cung cấp thứ tự khóa. BST có thứ tự để tìm hàng xóm/range, nhưng bản thường không bảo đảm h. Muốn worst-case O(log n), cần invariant AVL/red-black hoặc cấu trúc cân bằng phù hợp; [bài cây cân bằng](/vi/notes/data-structures-algorithms/balanced-search-trees/) phát triển bước này.

## Tự kiểm tra có lời giải

**1.** Xóa gốc của cây chỉ chứa 5 trả gì? **2.** Vì sao không chọn một khóa bất kỳ trong cây phải làm thay thế? **3.** Inorder tăng có cần cây cân bằng không?

**Giải thích:** Trả nil và caller phải giữ gốc mới. Một khóa bất kỳ không là minimum có thể còn khóa nhỏ hơn nó trong cây phải, phá bất biến tại node thay thế; successor tránh điều đó. Inorder tăng chỉ cần BST đúng, kể cả cây dây. Cân bằng quyết định chiều cao và chi phí đường đi, không quyết định tính đúng của thứ tự inorder.

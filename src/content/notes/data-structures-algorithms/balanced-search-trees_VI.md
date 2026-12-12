---
title: "Cây tìm kiếm cân bằng: AVL, red-black và splay"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/balanced-search-trees"
series: "DSA nâng cao"
seriesOrder: 6
tags: ["avl", "red-black-tree", "splay-tree", "rotation"]
description: "Ba cách kiểm soát chiều cao BST và vai trò của phép quay."
sources:
  - title: "Balanced Binary Trees — MIT 6.006 Spring 2020, Recitation 7"
    url: "https://live.ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/16d43dec3488717057d7daff2bac3400_MIT6_006S20_r07.pdf"
  - title: "Red-Black Trees — Open Data Structures, Chapter 9"
    url: "https://opendatastructures.org/newhtml/ods/latex/redblack.html"
  - title: "Red-Black Trees — University of the Witwatersrand, Chapter 7"
    url: "https://courses.ms.wits.ac.za/~steve/aaa/book/large/RedBlack.html"
  - title: "Red-Black Trees — Dartmouth CS 10, Lecture 22"
    url: "https://www.cs.dartmouth.edu/~thc/cs10/lectures/0519/0519.html"
  - title: "Self-Adjusting Binary Search Trees — Sleator and Tarjan"
    url: "https://www.cs.cmu.edu/~sleator/papers/self-adjusting.pdf"
  - title: "Splay Trees — Carnegie Mellon University"
    url: "https://www.cs.cmu.edu/afs/cs.cmu.edu/academic/class/15451-f97/www/splay.html"
draft: false
updated: 2026-10-28
---

Chèn 1,2,3 vào BST thường cho một dây đi sang phải. Tìm 3 phải đi qua mọi node trên dây; nếu tiếp tục chèn tăng, thời gian đường đi có thể tuyến tính. Cây tìm kiếm cân bằng bổ sung một cách kiểm soát hình cây hoặc chi phí của cả chuỗi thao tác, trong khi vẫn giữ thứ tự BST.

AVL, red-black và splay đều dùng phép quay, nhưng chúng không có cùng loại bảo đảm. AVL theo chênh lệch chiều cao, red-black theo màu và black-height, splay tự điều chỉnh sau truy cập với cận amortized.

## Phép quay giữ thứ tự khóa bằng cách chuyển cây con giữa

Cho x có con phải y; A là cây trái x, B là cây trái y, C là cây phải y. Theo BST, mọi khóa có thứ tự `A < x < B < y < C`. Quay trái tại x làm y thành gốc vùng, x thành con trái y, B chuyển thành con phải x; A và C giữ nguyên phía.

Inorder trước và sau đều là A,x,B,y,C. Vì B nằm giữa x và y, gắn B vào phải x vẫn đúng; bỏ qua bước chuyển B sẽ làm mất node hoặc phá liên kết. Quay phải đối xứng. Nếu vùng quay từng gắn với cha, phải cập nhật liên kết cha hoặc gốc toàn cây, cùng metadata chiều cao/kích thước nếu có.

Một phép quay sửa O(1) liên kết/metadata cục bộ; chọn **khi nào quay và quay ở đâu** mới là phần bất biến cân bằng phải giải thích.

## AVL giữ chênh lệch chiều cao ở mọi node

Balance factor `height(left)-height(right)` phải thuộc {-1,0,1}. Sau chèn hoặc xóa, chỉ các tổ tiên trên đường sửa có thể đổi chiều cao, nên đi ngược đường ấy cập nhật và kiểm tra. Cây con chưa bị chạm vẫn giữ invariant. Nếu lưu chiều cao trong node, hãy tính lại từ con sau mỗi phép quay, bắt đầu ở node thấp hơn rồi mới đến node cao hơn; nếu node còn lưu `size` hay tổng cây con thì cập nhật chúng theo thứ tự tương tự.

Với chèn 1,2,3: node 1 lệch phải hai tầng, thuộc phải–phải. Quay trái tại 1 tạo gốc 2 với hai con 1,3; chiều cao hai bên cân bằng và inorder vẫn 1,2,3. Với 3,1,2: tại 3 là trái–phải; quay trái tại con 1 để tạo quan hệ trái–trái, rồi quay phải tại 3, cũng được gốc 2.

```note-visualization
{"id":"avl-insert","preset":"normal"}
```

Bốn mẫu là trái–trái quay phải, phải–phải quay trái, trái–phải quay kép trái ở con rồi phải ở cha, phải–trái đối xứng. Khi xóa, hướng quay được quyết định bằng balance factor của node lệch và con nặng hơn, không chỉ theo hướng của khóa mới chèn. Với quy ước `BF=height(left)-height(right)`, nếu `BF(x)=+2` thì `BF(left)>=0` dùng một lần quay phải, còn `BF(left)<0` dùng trái ở con rồi phải ở x. Nếu `BF(x)=-2` thì `BF(right)<=0` dùng một lần quay trái, còn `BF(right)>0` dùng phải ở con rồi trái ở x. Trường hợp con có BF bằng 0 chỉ xuất hiện sau xóa: một lần quay vẫn cân bằng cây con nhưng chiều cao cây con không giảm thêm, nên có thể dừng đi ngược ở đó. Với các trường hợp khác, việc giảm chiều cao có thể tiếp tục làm lệch tổ tiên kế tiếp.

Vì sao invariant cục bộ giữ chiều cao logarithmic? Cây AVL cao h ít node nhất phải có hai cây con cao h-1 và h-2, cho truy hồi số node tối thiểu `N(h)=1+N(h-1)+N(h-2)`. Dãy này tăng theo hàm mũ của h, nên h=O(log n). Tìm, thêm, xóa đều worst-case O(log n); mỗi bước cập nhật metadata và mỗi phép quay hằng số.

## Red-black cho phép khác chiều cao nhưng chặn sự lệch

Quy ước lá nil đen; gốc đen; node đỏ không có con đỏ; từ một node, mọi đường xuống lá nil có cùng số node đen theo cùng cách đếm. Các node thật có màu đỏ/đen. Chỉ nói “cùng số đen” mà bỏ điều kiện không có đỏ kề đỏ sẽ cho phép kéo dài một đường bằng bao nhiêu node đỏ cũng được.

Khi không có hai đỏ liên tiếp, một đường có nhiều nhất khoảng một node đỏ giữa hai node đen. Cùng black-height khiến đường dài nhất không quá hai lần đường ngắn nhất. Để nối điều đó với số node, gọi b là số node đen trên đường xuống lá nil, không tính node bắt đầu nhưng tính lá nil. Cây con ấy chứa ít nhất `2^b−1` node thật: mỗi mức đen đòi hai nhánh đạt số đen còn lại. Vì vậy b không quá `log₂(n+1)`, và chiều cao cũng là O(log n). Đây là cân bằng theo bậc, không đòi trái/phải chênh chiều cao tối đa 1 như AVL. [Open Data Structures: Red-Black Trees](https://opendatastructures.org/newhtml/ods/latex/redblack.html) phát triển lập luận chiều cao này.

Có thể hình dung một node đỏ như đang “gộp” với cha đen thành một node nhiều khóa trong cây 2–4. Khi chèn làm một node nhiều khóa bị đầy, đổi màu đỏ–đen mô phỏng việc tách node; khi xóa làm một node thiếu khóa, mượn từ anh em hoặc gộp node giải thích vì sao phải đổi màu, quay, hoặc đẩy vấn đề lên cha. Mô hình này nối các quy tắc màu với một cây nhiều nhánh có lá cùng độ sâu, thay vì xem chúng như mẹo rời rạc.

```note-visualization
{"id":"red-black-insert","preset":"normal"}
```

Chèn node mới thường tô đỏ để chưa đổi số đen trên các đường. Nếu cha đen, không tạo vi phạm. Nếu cha đỏ và chú đỏ, tô cha/chú đen, tô ông đỏ rồi tiếp tục kiểm tra từ ông. Nếu chú đen, trước hết quay tại cha khi node và cha tạo góc gấp khúc; thao tác đó biến tình huống thành một đường thẳng. Sau đó tô cha đen, ông đỏ và quay tại ông. Cuối cùng giữ gốc đen. Nhánh đối xứng đổi trái với phải. Ví dụ chèn 1,2,3 trong một bản chuẩn: trước sửa có dây hai node đỏ dưới gốc 1; quay trái và đổi màu tạo gốc 2 đen, con 1/3 đỏ.

Khi xóa node có hai con, thay khóa của nó bằng successor (node nhỏ nhất ở cây con phải), rồi tháo successor; node thật sự bị tháo có tối đa một con. Màu của node bị tháo mới quyết định việc sửa: tháo đỏ thì không làm đổi black-height; tháo đen và thay bằng node đỏ thì tô node thay thế thành đen; nếu phần thay thế vẫn đen, xem vị trí đó tạm mang **thêm một đơn vị đen**. “Đen kép” là cách ghi sổ cho chỗ thiếu cân bằng, không phải màu node thứ ba. Phần dưới mô tả một thuật toán sửa bottom-up phổ biến; các bản cài khác có thể tổ chức lại các trường hợp.

Giả sử `x` là node đen kép ở con trái của cha `p`; anh em `w=p.right`, con gần là `w.left`, con xa là `w.right`. Mọi node nil được xem là đen. Nếu `x` nằm bên phải thì đổi trái/phải trong các thao tác:

| Trạng thái của `w` | Sửa | Kết quả |
| --- | --- | --- |
| `w` đỏ | Tô `w` đen, `p` đỏ, quay trái tại `p` | Đổi hình để anh em của `x` thành đen; tiếp tục xét các trường hợp dưới |
| `w` đen, cả hai con đen | Tô `w` đỏ, chuyển phần đen dư từ `x` lên `p` | Nếu `p` đỏ, tô đen và dừng; nếu `p` đen, tiếp tục sửa ở `p`; nếu đã tới gốc, bỏ phần đen dư ở gốc |
| `w` đen, con gần đỏ, con xa đen | Tô con gần đen, `w` đỏ; quay phải tại `w` | Biến thành trường hợp con xa đỏ |
| `w` đen, con xa đỏ | `w` nhận màu của `p`; tô `p` và con xa đen; quay trái tại `p` | Hấp thụ phần đen dư và kết thúc |

Trường hợp đầu và trường hợp con gần chỉ đổi cấu hình để đưa bài toán về trường hợp khác; chỉ tình huống hai con đen có thể đẩy phần thiếu lên cha. Phần sửa đi qua nhiều nhất chiều cao cây, nên vẫn O(log n). Cây đỏ–đen cho phép chênh chiều cao lớn hơn AVL. Trong thuật toán bottom-up chuẩn, chèn dùng tối đa hai phép quay, xóa tối đa ba; các lần đổi màu có thể đi lên O(log n) mức. Số phép quay và độ dài đường đi không tự quyết định bản cài nào nhanh hơn với tải thực tế.

Ví dụ ngắn cho trường hợp hai con đen: trước khi xóa, gốc `4(B)` có hai con lá `2(B)` và `6(B)`. Xóa lá 2 tạo vị trí `NIL` đen kép bên trái; anh em 6 và hai con nil đều đen. Tô 6 đỏ rồi đẩy phần đen dư lên gốc 4; gốc hấp thụ phần dư. Sau đó nhánh trái đi qua `4(B), NIL(B)`, nhánh phải đi qua `4(B), 6(R), NIL(B)` — mỗi đường vẫn có cùng số node đen.

## Splay trả chi phí theo chuỗi truy cập

Splay tree không giữ màu/chiều cao làm điều kiện bắt buộc. Sau truy cập, đưa node liên quan lên gốc bằng quay: zig khi cha là gốc; zig-zig khi node và cha cùng hướng; zig-zag khi hai hướng khác nhau. Zig-zig quay ở ông rồi cha theo mẫu chuẩn, còn zig-zag quay tại cha rồi ông; không thay chúng tùy tiện bằng một vòng quay đơn giống nhau mà vẫn mượn nguyên phân tích splay.

```note-visualization
{"id":"splay-access","preset":"normal"}
```

Tìm 3 trong dây 1→2→3 rồi splay bằng hai quay trái có thể cho gốc 3, dưới là 2 rồi 1. Truy cập 3 tiếp theo rất gần; truy cập một node sâu khác vẫn có thể tốn O(n). Khi tìm không có khóa, các cách cài chuẩn thường splay node cuối đã truy cập; khi chèn/xóa có quy trình splay và ghép tương ứng để giữ BST.

Bảo đảm cơ bản là amortized O(log n) cho các thao tác chuẩn trên chuỗi, có tính đến trạng thái ban đầu khi phát biểu cận tổng. Cách chứng minh gán tiềm năng `Φ=Σ log₂(size(v))`, với `size(v)` là số node trong cây con gốc v. Với khóa x đang được splay, bổ đề truy cập cho cận amortized `3(log₂ n−log₂ size(x))+1`, trong đó `size(x)` được đo trước khi splay. Chi phí amortized của một thao tác là chi phí thật cộng với mức thay đổi tiềm năng; cộng qua chuỗi thì các mức thay đổi nối tiếp triệt tiêu, nên thao tác tốn kém được bù bởi tiềm năng tích lũy ở những bước khác. Vì thế mỗi thao tác có cận O(log n) amortized, nhưng một lần riêng lẻ vẫn có thể có đường đi dài O(n). Node vừa truy cập được đưa lên gốc nên lần truy cập lặp lại trực tiếp rất rẻ, và cận amortized không cần giả định ngẫu nhiên về chuỗi đầu vào.

Ngay cả tìm kiếm có thể đổi liên kết, nên splay không phù hợp với giả định “mọi reader chỉ đọc, không sửa cây” nếu chưa có đồng bộ thích hợp.

| Cấu trúc | Bảo đảm | Cái giá cần nhớ |
| --- | --- | --- |
| AVL | worst-case O(log n) | Giữ chiều cao chặt; xóa có thể quay ở nhiều tổ tiên |
| Red-black | worst-case O(log n) | Ít phép quay trong thuật toán chuẩn, nhưng sửa màu có thể đi lên O(log n) mức |
| Splay | amortized O(log n), riêng lẻ có thể O(n) | Truy cập cũng ghi lại cây; thích ứng theo chuỗi truy cập |

## Tự kiểm tra

**1.** Vì sao quay trái không được bỏ B? **2.** Bằng black-height có buộc đường dài bằng đường ngắn không? **3.** Khi sửa AVL sau xóa, tại sao phải xét BF của con? **4.** Vì sao node đỏ bị tháo không tạo thiếu black-height? **5.** Cận amortized splay nói được gì về một request riêng lẻ?

**Giải thích:** B chứa các khóa nằm giữa x và y, cần chuyển sang phải x để bảo toàn cả node và thứ tự. Hai đường có cùng số đen vẫn có số đỏ khác nhau; điều kiện không đỏ kề đỏ mới chặn tỷ lệ chiều dài. Sau xóa, BF của con phân biệt quay đơn, quay kép và trường hợp BF=0 có thể dừng khi chiều cao không giảm thêm. Xóa node đỏ không làm mất một node đen trên các đường đi qua nó. Amortized chặn tổng chi phí theo chuỗi theo điều kiện phân tích, không giới hạn độ trễ của một lần truy cập sâu; deadline từng request cần bảo đảm khác.

Đọc thêm: [CMU: Splay Trees](https://www.cs.cmu.edu/afs/cs.cmu.edu/academic/class/15451-f97/www/splay.html) giải thích phép quay và loại cận của splay.

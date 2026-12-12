---
title: "B-tree và B+ tree: cây nhiều nhánh cho dữ liệu trên trang"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/b-trees"
series: "DSA nâng cao"
seriesOrder: 7
tags: ["b-tree", "b-plus-tree", "external-memory", "index"]
description: "Hiểu cách cây nhiều nhánh tìm kiếm theo trang, giữ độ cân bằng qua split, mượn và gộp, rồi quét hiệu quả một khoảng khóa."
draft: false
updated: 2026-10-28
---

Một BST cân bằng trong RAM cần khoảng `O(log n)` lần đi qua pointer để tìm khóa. Nếu mỗi node lại nằm trên một trang lưu trữ khác nhau, việc đi qua từng node có thể kéo theo nhiều lần đọc trang. B-tree giảm số tầng bằng cách để mỗi node chứa nhiều khóa và nhiều con. Một lần đọc trang nhờ vậy giúp loại bỏ nhiều miền khóa cùng lúc.

Ta sẽ đi từ mô hình trang đến quy tắc giữ cây cân bằng, rồi dùng B+ tree để thấy vì sao cấu trúc này hợp với truy vấn theo khoảng. Các con số về mức đầy dưới đây thuộc quy ước lý thuyết đã chọn; engine thực tế còn có header, slot directory, khóa biến độ dài, con trỏ bản ghi và quy tắc riêng.

## Trang lưu trữ quyết định số nhánh

Giả sử mỗi node chiếm một trang kích thước `P` byte. Một phần `H` byte dành cho metadata của trang. Nếu khóa dài trung bình `K` byte và mỗi con được chỉ bởi pointer dài `Q` byte, một node trong có thể giữ xấp xỉ:

`q_max ≈ floor((P - H - Q) / (K + Q))`

khóa phân cách và `q_max + 1` con. Đây là ước lượng cho khóa và pointer có kích thước cố định; metadata từng mục, khóa dài biến đổi và chỗ trống dành cho cập nhật làm sức chứa thật thấp hơn. Ví dụ với trang 4 KiB, header 256 byte, khóa 8 byte và pointer 8 byte, phép tính cho khoảng 239 khóa phân cách, tức khoảng 240 con. Mỗi tầng có thể chia tập dữ liệu thành rất nhiều miền.

Chiều cao thấp làm giảm số trang trên đường tìm, nhưng không xóa chi phí bên trong một trang. Ta vẫn phải tìm khóa phân cách để chọn con; tìm nhị phân dùng khoảng `O(log f)` phép so sánh khi có `f` con, còn chèn hoặc xóa có thể phải dời nhiều mục trong trang. B-tree đổi nhiều thao tác nhỏ trong RAM lấy ít lần đọc trang hơn.

Một đường tìm cao `h` cạnh chạm tối đa `h + 1` trang trong biểu diễn một node mỗi trang. Đây là số trang cần xem, không luôn bằng số lần đọc từ thiết bị: trang gốc và các tầng trên thường được buffer pool giữ trong RAM. Vì vậy nên phân biệt **page visit** với **physical I/O**. Nếu dữ liệu đã nằm trong cache, thuật toán vẫn đi qua các trang nhưng có thể không đọc đĩa.

## Chốt quy ước trước khi đếm khóa

Tài liệu dùng “order”, “degree” và “fanout” theo các quy ước khác nhau. Bài này dùng **minimum degree** `t ≥ 2`:

- Mỗi node không phải gốc chứa từ `t - 1` đến `2t - 1` khóa đã sắp thứ tự.
- Node trong có nhiều hơn số khóa đúng một con. Vì thế node trong không phải gốc có từ `t` đến `2t` con.
- Gốc lá có thể rỗng khi cây rỗng, hoặc chứa tối đa `2t - 1` khóa. Gốc trong có ít nhất một khóa và hai con.
- Mọi lá ở cùng một độ sâu.

Quy ước khóa trong bài là **khóa phân biệt** để các khoảng con dễ nhìn. Nếu dữ liệu cho phép trùng khóa, có thể sắp theo cặp như `(giá_trị, record_id)`, hoặc định nghĩa riêng cách giữ và tìm một nhóm khóa bằng nhau. Điều quan trọng là mọi phép tìm phải dùng cùng một thứ tự toàn phần.

Với node `[10 | 20 | 30]`, bốn con lần lượt chứa khóa nhỏ hơn 10, từ 10 đến dưới 20, từ 20 đến dưới 30, và từ 30 trở lên. Tìm 26 chỉ đi xuống con thứ ba. Trong B-tree cổ điển, nếu khóa 20 cùng bản ghi được lưu ngay trong node này thì có thể dừng tại đây. Trong B+ tree, khóa ở node trong chỉ dẫn đường; phải tiếp tục tới lá chứa dữ liệu.

Điều kiện lá cùng tầng ngăn cây bị lệch. Điều kiện mức đầy tối thiểu ngăn đường đi trở nên quá dài. Có thể thấy cận này bằng cách đếm số khóa nhỏ nhất: nếu chiều cao `h` tính bằng số cạnh từ gốc đến lá và gốc là node trong, số khóa tối thiểu thỏa `n ≥ 2t^h - 1`. Do đó `h ≤ log_t((n + 1) / 2)`. Chẳng hạn, với `t = 2` và `h = 4`, cây cần ít nhất 31 khóa. Dù cây có nhiều dữ liệu hơn, mỗi trang có nhiều nhánh nên số tầng tăng chậm.

## Tìm kiếm lần lượt thu hẹp miền khóa

Ở mỗi node, ta so khóa cần tìm với dãy khóa phân cách đã sắp xếp. Nếu tìm thấy một khóa chứa bản ghi thì trả về theo mô hình B-tree cổ điển; nếu không, chọn đúng một khoảng và đi xuống con tương ứng. Khi tới lá mà không có khóa, phép tìm thất bại.

Số tầng là `O(log_t n)` với quy ước degree ở trên. Nếu node tương ứng một trang, số page visit theo đường đi có cùng bậc. Với một page đã có trong bộ nhớ, việc định vị trong page còn tốn so sánh CPU; không nên trình bày B-tree như thể một lần đọc trang làm phần tìm trong trang miễn phí.

## Chèn: tách node đầy trước khi đi sâu

Một cách chèn từ trên xuống tách node đầy trước khi đi vào node đó. Với minimum degree `t`, node đầy có `2t - 1` khóa. Khóa giữa được đưa lên cha; hai node mới giữ `t - 1` khóa mỗi bên. Nếu node bị tách là node trong, các con cũng được chia theo những miền khóa mới.

Xét `t = 2`, nên một node có tối đa ba khóa. Sau khi chèn 1, 2, 3, gốc lá là `[1 | 2 | 3]`. Trước khi chèn 4, gốc đã đầy. Ta tạo gốc mới chứa 2; hai con là `[1]` và `[3]`. Đi xuống con phải rồi chèn 4, ta được:

```text
        [2]
       /   \
     [1]  [3 | 4]
```

Khóa giữa rời node cũ để trở thành khóa của cha, nên mỗi con mới có một khóa, đúng mức tối thiểu `t - 1`. Tách gốc làm toàn cây tăng một tầng; không có riêng một lá nào tự tăng độ sâu. Khi một node con đầy được tách, khóa giữa và con mới phải được chèn vào node cha. Nếu cha cũng đầy, việc tách có thể tiếp tục dọc đường lên; đây là cách chiều cao được tăng mà vẫn giữ mọi lá cùng tầng.

```note-visualization
{"id":"btree-insert","preset":"normal"}
```

## Xóa: giữ đủ chỗ trước khi tiếp tục xuống

Xóa khỏi lá chỉ cần bỏ khóa nếu lá vẫn còn ít nhất `t - 1` khóa. Khó hơn là một con đang ở mức tối thiểu: nếu xóa tiếp, node sẽ **underflow**. Một cách xóa từ trên xuống sửa con trước khi đi vào đó:

1. Nếu một anh em có nhiều hơn `t - 1` khóa, mượn qua node cha.
2. Nếu không anh em nào cho mượn được, gộp con với một anh em và khóa phân cách của cha.
3. Nếu thao tác làm node cha thiếu khóa, tiếp tục sửa ở tầng cha.

Với `t = 2`, xét gốc `[20]`, hai con `[10]` và `[25 | 30]`; ta cần xóa 10. Con trái chỉ có một khóa, nhưng con phải có khóa dư. Trước khi đi xuống, đưa 20 từ cha xuống con trái và đưa 25 từ con phải lên cha. Sau đó xóa 10:

| Thời điểm | Gốc | Con trái | Con phải |
| --- | --- | --- | --- |
| Ban đầu | `[20]` | `[10]` | `[25 | 30]` |
| Mượn qua cha | `[25]` | `[10 | 20]` | `[30]` |
| Xóa 10 | `[25]` | `[20]` | `[30]` |

Mượn không phải chỉ chuyển một khóa tùy ý giữa hai node. Separator trong cha đổi miền, nên cả ba nơi—node cho, node nhận và cha—phải được cập nhật nhất quán. Nếu các node là node trong, còn phải chuyển một con biên để pointer vẫn trỏ vào đúng miền.

Xóa khóa nằm trong node trong có ba tình huống quan trọng. Nếu cây con trái có ít nhất `t` khóa, thay khóa cần xóa bằng predecessor lớn nhất bên trái rồi xóa predecessor ở dưới. Nếu cây con phải có ít nhất `t` khóa, có thể dùng successor nhỏ nhất bên phải. Nếu cả hai cây con chỉ có `t - 1` khóa, gộp chúng qua khóa ở node hiện tại rồi tiếp tục xóa trong node đã gộp. Ví dụ `[10] | 20 | [25]` gộp thành `[10 | 20 | 25]`; xóa 20 còn `[10 | 25]`.

Nếu gộp làm gốc trong rỗng và gốc chỉ còn một con, con ấy trở thành gốc mới, khiến chiều cao giảm một. Nếu gốc lá hết khóa, biểu diễn chuyển thành cây rỗng. Hai ngoại lệ của gốc là cần thiết: các node thường phải giữ mức đầy tối thiểu, còn gốc có thể nhỏ hơn để cây bắt đầu hoặc co lại.

```note-visualization
{"id":"btree-delete","preset":"normal"}
```

## B+ tree: tách nơi định tuyến khỏi nơi giữ bản ghi

B-tree cổ điển có thể giữ bản ghi trong node trong lẫn lá. B+ tree giữ bản ghi hoặc pointer tới bản ghi ở **lá**; node trong chỉ giữ separator và pointer con. Vì node trong không phải dành chỗ cho payload, chúng thường chứa nhiều separator hơn trên cùng một trang. Mỗi tầng vì thế có thể có fanout lớn.

Khi tìm khóa trong B+ tree, dù separator khớp chính xác, ta vẫn đi đến lá. Nếu separator `8` là khóa nhỏ nhất của cây con bên phải, quy tắc tìm có thể là: khóa nhỏ hơn 8 đi trái, khóa từ 8 trở lên đi phải. Lá thường được nối theo thứ tự. Muốn đọc các khóa từ 42 đến 80, ta tìm lá chứa 42 một lần, rồi đi tiếp qua các lá cho tới khi vượt 80.

Để xem split lá, giả sử mỗi lá chứa tối đa ba record. Lá `[3 | 6 | 8]` đầy; chèn 9 tạo dãy tạm `[3 | 6 | 8 | 9]`. Ta chia thành `[3 | 6]` và `[8 | 9]`, rồi **copy** khóa đầu tiên của lá phải lên cha làm separator. Khóa 8 vẫn nằm ở lá phải vì đây mới là nơi giữ record:

```text
            [8]                 separator ở node trong
           /   \
      [3 | 6]  [8 | 9]          record 8 vẫn ở lá phải
```

Đây là khác biệt quan trọng với ví dụ B-tree cổ điển: khi split node trong, median được đưa ra khỏi node và nằm ở cha; khi split lá B+, bản ghi vẫn ở lá và separator thường được sao chép lên. Một số bản cài chọn separator và quy tắc biên khác; cần dùng cùng quy tắc khi tìm, chèn và xóa.

Xóa cũng có thể làm lá B+ underflow. Giả sử hai lá là `[3 | 6 | 8]` và `[10 | 12]`, separator của cha là 10, mỗi lá tối thiểu hai record. Xóa 12 làm lá phải còn `[10]`, thiếu một record. Lá trái có thể cho mượn khóa lớn nhất 8: lá trái thành `[3 | 6]`, lá phải thành `[8 | 10]`, và separator của cha đổi thành 8. Nếu anh em không thể cho mượn, gộp hai lá, bỏ pointer và separator tương ứng khỏi cha. Thiếu ở cha có thể truyền lên tới gốc.

Chi phí range scan phụ thuộc lượng dữ liệu trả về. Nếu `h` là chiều cao và `p` là số lá phải đọc, ta phải trả ít nhất một lần đi xuống và đọc các trang chứa kết quả: khoảng `O(h + p)` page visits, ngoài công việc so sánh và xuất `k` record. Vì thế chỉ nói “range scan là `O(log n)`” là thiếu: đó là chi phí tìm điểm bắt đầu, chưa tính các trang kết quả.

## B* tree và mức đầy của trang

B* tree là một biến thể của B+ tree. Trước khi tách một node, nó thử phân phối lại khóa với anh em. Nếu node kế bên cũng đầy, hai node có thể được chia thành ba. Các quy tắc này nâng mức đầy tối thiểu lý thuyết lên khoảng hai phần ba thay vì một nửa, nhưng làm cập nhật phức tạp hơn. Đây là một lựa chọn thiết kế, không phải điều kiện để một cây B+ đúng.

Mức đầy cao giúp chứa nhiều record trên ít trang hơn, nhưng ít khoảng trống hơn cho chèn mới. Với page engine, một lần chèn có thể làm trang đầy và gây split; split ở lá thêm pointer vào cha, và split có thể dây chuyền lên trên. Vì vậy thực tế phải cân bằng dung lượng, lượng cập nhật và chi phí di chuyển trang; không có một tỷ lệ đầy tối ưu cho mọi workload.

## Liên hệ với chỉ mục trong database

Tài liệu PostgreSQL 18 mô tả B-tree nhiều tầng theo trang: mỗi tầng có thể đi như danh sách trang liên kết hai chiều, lá chứa tuple trỏ tới dòng trong bảng, và split có thể lan từ lá lên tận gốc. InnoDB 8.4 cũng lưu record chỉ mục ở các lá của B-tree; kích thước trang mặc định là 16 KiB nhưng được xác định lúc khởi tạo instance. Đây là chi tiết của hai hệ cụ thể, không phải một bất biến của mọi thư viện B-tree.

Một cây giữ đúng thứ tự và mức đầy trong RAM vẫn chưa đủ để làm storage engine an toàn. Cập nhật đồng thời cần synchronization; crash cần recovery và thứ tự ghi; dữ liệu cần buffer manager và cơ chế lưu bền. Cây tìm đúng vị trí trả lời câu hỏi **đặt dữ liệu ở đâu**, còn WAL, latch và recovery trả lời các câu hỏi khác.

## Tự kiểm tra

**1.** Trang và khóa phân cách lớn hơn làm fanout tăng hay giảm? **2.** Với `t = 2`, node `[1 | 2 | 3]` được split ra sao trước khi chèn 4? **3.** Trong B+ tree, sau khi split lá `[3 | 6 | 8]` và `[8 | 9]`, record 8 nằm ở đâu? **4.** Nếu một truy vấn trả về nhiều trang lá, vì sao chi phí không chỉ là `O(log n)`?

**Giải thích:** Trang lớn hơn có thể tăng sức chứa, còn khóa và metadata lớn hơn chiếm chỗ nên giảm số con. Với `t = 2`, median 2 đi lên gốc mới, hai lá giữ `[1]` và `[3]`, rồi 4 được chèn vào lá phải. Trong B+ tree, 8 được copy lên cha để định tuyến nhưng record 8 vẫn ở lá phải. `O(log n)` chỉ mô tả đường tìm điểm đầu; đọc và xuất các trang kết quả vẫn tốn theo kích thước khoảng.

Đọc thêm: [OpenDSA `17.6 — B-trees](https://opendsa-server.cs.vt.edu/ODSA/Books/pubbook/odsa-all-0013bb43-a12f-4ab3-9b86-73b317f1e37e/fall-2017/Public_Access_0926b/html/BTree.html) giải thích split, mượn, gộp, B+ và B* tree; [MIT 6.830 Lecture 6 — Access Methods](https://ocw.mit.edu/courses/6-830-database-systems-fall-2010/1343b2699f7d4c76a768b8f45b1674b1_MIT6_830F10_lec06.pdf) đặt B+ tree trong mô hình page/record; [PostgreSQL 18 — B-tree indexes](https://www.postgresql.org/docs/18/btree.html) và [MySQL 8.4 — Physical structure of an InnoDB index](https://dev.mysql.com/doc/refman/8.4/en/innodb-physical-structure.html) cho ví dụ triển khai hiện hành.

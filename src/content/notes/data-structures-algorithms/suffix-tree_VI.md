---
title: "Suffix tree: trie nén của mọi hậu tố"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/suffix-tree"
series: "DSA nâng cao"
seriesOrder: 34
tags: ["string", "suffix-tree", "compressed-trie", "ukkonen"]
description: "Tự xây bản dễ hiểu trước, rồi hiểu vai trò của active point và suffix link trong bản tuyến tính."
draft: false
updated: 2026-10-29
---

Nếu đưa mọi suffix của banana vào trie, ta lưu lại nhiều đường chỉ có đúng một cách đi tiếp. Suffix tree nén những đường ấy thành cạnh mang cả một đoạn nhãn. Điều quan trọng là nhãn không được copy thành chuỗi riêng ở từng cạnh: nó tham chiếu vào văn bản gốc bằng chỉ số.

Ta sẽ tự xây một bản dễ theo dõi trước, rồi giải thích Ukkonen tránh công việc lặp như thế nào. Bài này giả định bạn đã biết trie và suffix array; phần Ukkonen là bản đồ cơ chế, chưa phải đầy đủ một implementation tuyến tính.

## Nén đường đi mà vẫn giữ mọi substring

Một đường từ gốc trong suffix trie biểu diễn tiền tố của một suffix, tức substring của văn bản. Trie thô có thể Θ(n²) nút/ký tự. Nén mọi đường có một con thành một cạnh lưu cặp [start,end) trong văn bản giúp giữ cùng chuỗi nhãn mà không giữ riêng từng nút trung gian.

Thêm sentinel # không xuất hiện trong s và xây cho `t=s+#`. Mọi suffix của t kết thúc ở một lá riêng, kể cả suffix chỉ gồm #. Không suffix nào là tiền tố hoàn chỉnh của một suffix khác vì # chỉ có ở cuối. Nếu bỏ sentinel, vẫn có cách biểu diễn điểm kết thúc ngầm, nhưng phải xử lý chúng chứ không mặc định mọi suffix kết thúc ở lá.

```note-visualization
{"id":"suffix-trie-compress","preset":"normal"}
```

Với N=|t|, có N lá. Mỗi nút trong khác gốc có ít nhất hai con sau nén, nên số nút trong/cạnh O(N). Mỗi nhãn chỉ giữ hai index O(1), cho bộ nhớ tuyến tính. Nếu copy toàn nhãn ở mỗi cạnh, tổng ký tự lưu có thể lớn hơn và lập luận O(n) ấy không còn áp nguyên vẹn.

## Chèn từng suffix để thấy thao tác tách cạnh

Bắt đầu ở gốc, chọn cạnh theo ký tự đầu của suffix cần chèn. Nếu không có, tạo lá với nhãn phần còn lại. Nếu có, so dọc nhãn cạnh. Khớp hết cạnh thì xuống nút và tiếp tục; sai giữa cạnh thì tạo nút phân nhánh tại chỗ sai, tách nhãn cũ thành hai phần và thêm một cạnh mới cho phần còn lại của suffix mới.

```text
banana#
  Hậu tố 5: a#
  Hậu tố 3: ana#  → cùng tiền tố a, tách cạnh tại a
  Hậu tố 1: anana# → tiếp tục chia sẻ nhánh ana
```

Đoạn text minh họa phần chia sẻ của các suffix kết thúc bằng #. Với a# và ana#, cùng chữ a được chia sẻ; sau nó # khác n nên phải phân nhánh. Khi thêm anana#, phần ana có thể được chia sẻ tiếp rồi tách ở ký tự kế. Index start/end của cạnh cần cập nhật theo điểm tách, còn mỗi lá phải giữ vị trí bắt đầu suffix để sau này trả vị trí xuất hiện.

Sau mỗi lần chèn, invariant là mọi suffix đã xử lý có một đường tới lá và các cạnh cùng xuất phát có ký tự đầu khác nhau. Tách cạnh giữ nguyên đường cũ, thêm đúng đường mới nên không làm mất suffix trước đó. Mỗi chèn có thể đọc O(n) ký tự, tổng O(n²) thời gian dù cây cuối chỉ O(n) kích thước. Cây nhỏ không tự chứng minh thuật toán xây nhanh.

## Ukkonen dồn nhiều suffix vào một phase

Thuật toán Ukkonen đọc chuỗi từ trái sang phải. Mỗi lần đọc ký tự mới là một **phase**: các cạnh lá đang mở tự dài thêm một ký tự, rồi thuật toán xử lý những suffix mới chưa có đường đi phù hợp. Ta không quay lại gốc và chèn lại toàn bộ suffix bằng cách đọc từng ký tự từ đầu.

Trong cách trình bày Ukkonen phổ biến, một phase áp dụng ba quy tắc:

1. **Rule 1 — kéo dài các lá:** ký tự mới nối tiếp mọi cạnh lá đang mở. Các cạnh ấy thường dùng chung biến `end`, nên tăng biến một lần là đủ, không phải cập nhật từng lá.
2. **Rule 2 — tạo nhánh còn thiếu:** nếu suffix hiện tại chưa có đường đi chứa ký tự mới, tạo lá mới. Khi endpoint đang nằm giữa cạnh, tách cạnh tại đó: phần đầu dẫn tới nút phân nhánh, phần cũ giữ nguyên hướng đi, phần ký tự mới dẫn tới lá. Sau đó đi theo suffix link để xét suffix kế tiếp còn chờ trong phase.
3. **Rule 3 — đường đi đã tồn tại:** nếu ký tự mới đã tiếp tục được từ active point, không đổi cấu trúc cho extension này; active point tiến thêm một ký tự và phase dừng. Các suffix còn lại đã có đường đi tương ứng, dù endpoint có thể vẫn nằm giữa cạnh.

Bài gốc mô tả các thao tác này bằng active point, endpoint và các transition mở; cách đánh số Rule 1/2/3 là cách gọi thường gặp trong phần giải thích và cài đặt.

Theo dõi ba phase với chuỗi `aba#`, trong đó `#` không xuất hiện trong nội dung:

| Prefix vừa đọc | Cập nhật và quy tắc | Cây sau phase |
| --- | --- | --- |
| `a` | Tạo cạnh mở từ gốc cho suffix `a`. | Gốc có cạnh `a` tới lá. |
| `ab` | Rule 1 kéo cạnh lá cũ dài thành `ab`; Rule 2 thêm lá `b` vì gốc chưa có cạnh bắt đầu bằng `b`. | Hai đường lá `ab` và `b`. |
| `aba` | Rule 1 kéo hai cạnh lá thành `aba` và `ba`. Tại active point, gốc đã có đường bắt đầu bằng `a`, nên Rule 3 dừng phase. Endpoint của suffix `a` nằm giữa cạnh, chưa phải lá riêng. | Hai đường lá `aba`, `ba`; suffix `a` vẫn được biểu diễn ngầm. |
| `aba#` | Rule 1 kéo cạnh cũ thành `aba#`, `ba#`. Từ điểm `a`, cạnh cũ tiếp tục bằng `b`, khác `#`; Rule 2 tách sau `a` và thêm lá cho `a#`. Suffix còn chờ `#` được thêm thành lá ở gốc. | Bốn suffix `aba#`, `ba#`, `a#`, `#` kết thúc ở bốn lá. |

Ở lần tách cuối, cạnh gốc–`a` dùng nhãn `[0,1)`, nhánh cũ tiếp tục bằng `[1,4)` (`ba#`), còn lá mới dùng `[3,4)` (`#`). Nút phân nhánh có đường gốc `a`; suffix link của nó trỏ về gốc, là nút của chuỗi sau khi bỏ ký tự đầu. Trace này cho thấy sentinel biến các điểm kết thúc còn ngầm thành các suffix kết thúc riêng.

**Active point** (*điểm hoạt động*) giữ endpoint hiện hành bằng một nút, ký tự đầu của cạnh kế tiếp và số ký tự đã đi trên cạnh. Cài đặt thường gọi chúng là `active_node`, `active_edge`, `active_length`; `active_edge` thường là chỉ số ký tự trong văn bản, không phải con trỏ tới một đối tượng cạnh. Một biến `remainder` là quy ước phổ biến khác: tăng theo ký tự mới, giảm mỗi lần Rule 2 thêm nhánh cho một suffix đang chờ. Nếu Rule 3 dừng phase, phần đếm còn lại được giữ sang phase sau; các suffix ấy đã có đường đi, nhưng endpoint có thể vẫn ngầm. Bài gốc của Ukkonen diễn tả trạng thái này qua active point và endpoint, không dùng tên biến `remainder`. Cách lưu endpoint giữa cạnh giúp ta không phải tạo nút cho từng suffix.

### Reference pair giúp định vị điểm giữa cạnh

Bài gốc biểu diễn một điểm bằng **reference pair**: một nút tường minh `s` cộng đoạn văn bản cần đọc tiếp từ nút đó. Ta viết cặp ấy là `(s, [k,p))`: `s` là nút neo, còn `[k,p)` là đoạn trong văn bản gốc; không cần chép nhãn cạnh vào một chuỗi mới. Bài gốc dùng hai chỉ số đầu-cuối cùng được tính; ở đây dùng đoạn nửa mở để khớp với các nhãn cạnh trong trace.

Trong cây `aba#` sau khi hoàn tất, gốc đi tới nút `a` qua `[0,1)`, rồi cạnh kế tiếp có nhãn `[1,4)` là `ba#`. Điểm sau `ab` có thể viết `(root, [0,2))`, nhưng đó chưa phải dạng **chính tắc** vì đoạn đã đi qua nút tường minh `a`. Dạng chính tắc là `(node_a, [1,2))`: neo tại nút tường minh gần nhất và chỉ giữ phần `b` còn phải đi trên cạnh. Cả hai cặp chỉ cùng một vị trí; dạng chính tắc làm rõ cạnh kế tiếp cần xét.

Để đưa một cặp về dạng chính tắc, khi đoạn còn lại phủ trọn nhãn cạnh kế tiếp, ta đi tới nút con và dời đầu trái qua đúng độ dài cạnh. Lặp lại đến khi đoạn dừng giữa một cạnh hoặc chạm đúng nút. Đây là thao tác **canonize** trong bài gốc, cũng là ý tưởng skip/count trong nhiều cài đặt: nhảy theo cả nhãn cạnh, không so lại từng ký tự. Khi theo suffix link từ nút `a` về gốc, phần `b` còn lại vẫn là `[1,2)`; ta chỉ đổi nút neo rồi chuẩn hóa lại nếu cần. Vì vậy suffix link bỏ ký tự đầu của đường đi, còn canonize xác định lại vị trí của phần đuôi trong cây.

Reference pair cũng giải thích phép thử trước khi tách cạnh. Ở phase cuối của `aba#`, điểm sau `a` còn nằm trên cạnh mở; ký tự cũ tiếp theo là `b`, còn ký tự mới là `#`. Hai ký tự khác nhau nên phải tách ngay tại điểm đó: nhánh cũ tiếp tục bằng `[1,4)` (`ba#`), nhánh mới dùng `[3,4)` (`#`). Nếu ký tự kế tiếp trên cạnh đã bằng ký tự mới thì đường đi đã tồn tại và phase dừng theo Rule 3; nếu điểm đang ở một nút tường minh, ta kiểm tra cạnh đi ra từ nút ấy. Bài gốc gọi thao tác kiểm tra và tách này là `test-and-split`.

Suffix link của nút có đường gốc là `cX` trỏ tới nút có đường gốc là `X`. Sau một lần tách, liên kết này cho phép chuyển sang suffix kế tiếp bằng cách bỏ ký tự đầu thay vì dò lại từ gốc. Nếu nhiều nút phân nhánh mới xuất hiện trong cùng phase, cài đặt ghi nhớ nút trước đó và nối link khi đã biết đích tương ứng.

Skip/count giúp tránh so từng ký tự trên cạnh. Nếu `active_length` đã đi qua hết nhãn cạnh hiện tại, ta nhảy thẳng tới nút con, trừ độ dài cạnh khỏi `active_length`, rồi tiếp tục; nhãn vẫn được kiểm tra đúng theo chỉ số, nhưng không phải so lại từng ký tự.

Các tối ưu này giải thích cận tuyến tính. Cây có O(n) lá và nút phân nhánh. Trên cả quá trình, suffix link làm độ sâu chuỗi tại active point giảm; ký tự mới chỉ làm độ sâu tăng một mỗi phase, nên tổng lượt lần theo link là O(n). Khi chuẩn hóa active point, mỗi lần skip loại bỏ một đoạn dương khỏi phần nhãn còn cần đi qua; phần này chỉ dài thêm theo các ký tự mới, tổng cộng O(n). Vì vậy có O(n) thao tác cấu trúc và tra cạnh. Cận O(n) yêu cầu tra cạnh O(1), thường nhờ bảng chữ cái cố định; với map cân bằng trên alphabet có σ ký hiệu, lookup làm thời gian thành O(n log σ).

Bản chèn suffix lần lượt vẫn hữu ích vì nó làm rõ cạnh split và đường gốc tới lá, nhưng tốn O(n²) trong trường hợp xấu nhất. Ukkonen tránh lặp bằng ba quy tắc, active point, suffix link, cạnh lá mở và skip/count; thiếu một trong các điều kiện amortized này thì chưa thể khẳng định cài đặt chạy tuyến tính.

## Tìm mẫu có thể dừng giữa cạnh

Từ gốc, theo nhãn tương ứng với p và so ký tự. Nếu sai hoặc không có cạnh, mẫu không xuất hiện. Nếu đã đọc hết p, kể cả đang ở giữa một cạnh, mọi lá dưới phần đường ấy cho một lần xuất hiện; không cần bắt mẫu kết thúc đúng một nút rõ ràng.

```note-visualization
{"id":"suffix-tree-search","preset":"normal"}
```

Với lookup cạnh O(1), tìm và xuất occ vị trí tốn O(|p|+occ). Mẫu rỗng và sentinel là các trường hợp API cần quy ước; thường người dùng tìm trong s gốc, không coi # là ký tự thật được hỏi. Nếu chỉ kiểm tra tồn tại thì không cần duyệt mọi lá.

Nút trong sâu nhất theo **tổng độ dài nhãn**, không theo số cạnh, cho substring lặp dài nhất. Mọi nút trong có ít nhất hai lá nên chuỗi đường tới nó xuất hiện ít nhất hai lần. Trong banana, hai suffix ở 1 và 3 cùng tiền tố ana; các lần này có thể chồng lấn, nên yêu cầu không chồng lấn cần thêm điều kiện vị trí.

## Hai nguồn dữ liệu trên cùng một cây

Với A#B$ và hai sentinel khác nhau không có trong dữ liệu, phân loại lá theo điểm bắt đầu thuộc A hay B. Nút sâu nhất có lá từ cả hai nguồn cho longest common substring. Độ sâu đo số ký hiệu trước sentinel; một đoạn đi qua ký tự phân cách không phải substring hợp lệ của cả hai nguồn. Hai sentinel riêng giúp các suffix có đường kết thúc phân biệt và ngăn chia sẻ giả qua ranh giới.

Suffix array thường gọn hơn và dễ triển khai cho văn bản tĩnh, còn tree diễn đạt trực tiếp các nhánh tiền tố và việc liệt kê dưới một điểm dừng. Chọn cấu trúc theo truy vấn và bộ nhớ, không chỉ vì suffix tree có cận xây tốt nhất tuyến tính. Byte/rune/grapheme cũng cần thống nhất như các cấu trúc chuỗi khác.

## Tự thử rồi đối chiếu

1. Các nhánh chính của trie nén cho aba# bắt đầu bằng gì? Nhánh a phân ra sao?
2. Vì sao sentinel cần vắng mặt trong dữ liệu?
3. Suffix nào của banana cùng bắt đầu ana, và vì sao cần độ sâu nhãn thay vì số cạnh để đo nó?
4. Khi từ prefix `ab` thêm `a`, vì sao suffix `a` chưa trở thành lá riêng? Quy tắc nào áp dụng?

**Đối chiếu:** (1) Gốc có a,b,#. Nhánh a chia sau a thành # cho suffix a# và ba# cho aba#; b dẫn ba#. (2) Nó xác định kết thúc riêng, không bị hiểu là ký hiệu nội dung ở giữa, để các suffix tương ứng lá đúng. (3) Vị trí 1 và 3; cạnh có thể dài nhiều ký tự sau nén, nên số cạnh không bằng độ dài chuỗi. (4) Khi đọc `ab`, gốc đã có đường bắt đầu bằng `a`; thêm `a` kích hoạt quy tắc 3, nên cây không đổi cấu trúc và suffix `a` vẫn là điểm kết thúc ngầm nằm trên cạnh.

## Tài liệu

[Ukkonen — *On-line construction of suffix trees*, §§3–4](https://www.cs.helsinki.fi/u/ukkonen/SuffixT1withFigs.pdf) giải thích active point, cạnh lá mở, quy tắc tách và phân tích amortized của thuật toán online. [Suffix array chuyên sâu](/vi/notes/data-structures-algorithms/suffix-array-construction/) là hướng thay thế khi ưu tiên một chỉ mục mảng trên văn bản tĩnh.

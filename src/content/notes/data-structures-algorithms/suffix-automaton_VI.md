---
title: "Suffix automaton: gom các đoạn con có cùng tập vị trí kết thúc"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/suffix-automaton"
series: "DSA nâng cao"
seriesOrder: 33
tags: ["string", "suffix-automaton", "substring", "endpos"]
description: "Xây automaton bằng trạng thái last, suffix link và clone; đếm đoạn con khác nhau."
draft: false
updated: 2026-10-29
---

Chuỗi ab có ba substring không rỗng khác nhau: a,b,ab. Với chuỗi dài n, số substring có thể Θ(n²), nhưng ta vẫn muốn kiểm tra mẫu hoặc đếm chúng mà không lưu từng chuỗi. Suffix automaton gộp những substring có cùng tập vị trí kết thúc, tạo một đồ thị nhỏ hơn nhiều.

Bài này giả định bạn biết automaton, suffix và đồ thị có cạnh mang ký hiệu. Ta tập trung vào ý nghĩa trạng thái, vì nếu chỉ nhớ các dòng clone mà chưa hiểu lớp đang bị tách, rất khó sửa một implementation sai.

## Các chuỗi khác nhau có thể cùng kết thúc ở một tập vị trí

Trong ab, b và ab đều chỉ kết thúc ở index 1. Chúng có thể cùng một trạng thái endpos={1}. A kết thúc ở 0 nên thuộc trạng thái khác. Một trạng thái vì thế không nhất thiết biểu diễn đúng một substring, mà biểu diễn một lớp có cùng **endpos**.

Từ gốc, đọc một dãy ký hiệu theo transitions; nếu đường đi tồn tại, dãy ấy là substring. Khi dùng SAM như máy nhận **suffix**, còn cần đánh dấu các trạng thái kết thúc suffix; khả năng đi được một đường từ gốc là phép kiểm substring và không đòi trạng thái cuối là suffix terminal. Không đồng nhất hai câu hỏi này hoặc gọi SAM là suffix tree dưới hình khác.

Mỗi v giữ len[v], độ dài lớn nhất trong lớp. link[v] trỏ tới lớp của hậu tố dài nhất nằm ngoài lớp ấy. Mọi độ dài từ `len[link[v]]+1` tới len[v] có đúng một substring trong lớp: chúng là các hậu tố lồng nhau của đại diện dài nhất. Bởi vậy số substring không rỗng khác nhau là

`Σ_{v≠root}(len[v]−len[link[v]])`.

Với ab, trạng thái a có khoảng độ dài 1, trạng thái b/ab có khoảng 1..2. Tổng 1+2=3. Các lớp endpos rời nhau và mỗi độ dài trong một lớp chỉ có một chuỗi nên công thức không đếm trùng, dù không liệt kê ba chuỗi ấy.

```note-visualization
{"id":"sam-substring-count","preset":"normal"}
```

## Thêm ký tự: cập nhật mọi suffix vừa được kéo dài

Ban đầu gốc có len=0,link=−1; last là trạng thái của toàn bộ tiền tố đã đọc. Khi thêm c, tạo cur có len=len[last]+1. Từ last đi ngược links, với mỗi trạng thái p chưa có cạnh c, thêm p —c→ cur. Những suffix ấy vừa có một cách kéo dài mới.

Khi gặp p đã có cạnh c tới q, có ba trường hợp:

1. Nếu không gặp p trước khi về −1, link[cur]=root.
2. Nếu len[p]+1=len[q], q có độ dài phù hợp cho suffix mới, nên link[cur]=q.
3. Nếu len[p]+1<len[q], đường mới tới q ngắn hơn độ dài lớn nhất q đang giữ; phải tách lớp bằng clone.

Clone sao chép transitions và link của q, nhưng len[clone]=len[p]+1. Đi ngược các tổ tiên còn có cạnh c trỏ q và đổi chúng sang clone, rồi đặt link[q]=link[cur]=clone. Cuối bước, last=cur. Sao chép map transitions trong code phải tạo bản sao độc lập nếu sau đó các trạng thái có thể đổi cạnh; gán chung một map rồi sửa sẽ phá việc tách trạng thái.

```note-visualization
{"id":"sam-extend","preset":"normal"}
```

## Vì sao clone cần thiết: một ví dụ nhỏ abb

Sau ab, b và ab cùng endpos={1}, nên ở chung q có len=2. Thêm b thứ hai tạo cur cho abb. Từ trạng thái ab chưa có cạnh b, ta thêm tới cur. Đi link về gốc, gốc đã có cạnh b tới q, nhưng len[root]+1=1 nhỏ hơn len[q]=2.

Giờ b kết thúc ở cả 1 và 2, còn ab vẫn chỉ kết thúc ở 1. Chúng không thể cùng một lớp nữa. Clone có len=1 đại diện b; q tiếp tục đại diện ab. Cạnh b từ gốc đổi sang clone, link của q và cur cùng trỏ clone. Clone nhận các đường nối tiếp cần từ q nhưng **không** là một vị trí kết thúc mới tự phát sinh.

Ví dụ này cho thấy clone không đơn thuần là tối ưu bộ nhớ. Nếu bỏ nó, len/link và lớp endpos sai, kéo theo công thức đếm và số lần xuất hiện sai. Tối đa mỗi ký tự tạo một cur và một clone nên số trạng thái O(n). Cận chuẩn 2n−1 áp dụng khi n≥2; với n=1 có gốc và một trạng thái, tức 2, còn chuỗi rỗng chỉ có gốc.

## Số lần xuất hiện: cộng dồn về suffix link

Mỗi cur tạo khi đọc một vị trí mới nhận count ban đầu 1; clone nhận 0 vì không thêm vị trí văn bản. Xử lý trạng thái theo len giảm dần, cộng count[v] vào count[link[v]]. Một lần kết thúc của chuỗi dài cũng là một lần kết thúc của suffix nó, nên propagation khôi phục endpos counts.

Sau khi đọc mẫu p từ gốc, count ở trạng thái đạt được chính là số vị trí kết thúc của p, dù p không phải đại diện dài nhất của trạng thái. Trong abb, b có count 2, ab có count 1. Phải propagation theo thứ tự giảm len; cộng trong thứ tự tạo tùy tiện có thể gửi số đếm chưa hoàn chỉnh lên tổ tiên. Mẫu rỗng có n+1 ranh giới và cần quy ước riêng, không lấy count[root] làm đáp án một cách máy móc.

## Tìm vị trí xuất hiện đầu tiên

`count` cho biết có bao nhiêu lần xuất hiện nhưng không cho vị trí. Nếu mỗi state giữ thêm `firstpos`, ta có thể lấy vị trí bắt đầu sớm nhất của một mẫu mà không lưu toàn bộ `endpos`:

- Khi tạo `cur` lúc đọc ký hiệu ở index `i`, gán `firstpos[cur]=i`.
- Khi tạo clone từ q, sao chép `firstpos[clone]=firstpos[q]`. Clone không tạo thêm một điểm kết thúc trong văn bản.
- Đọc mẫu P từ gốc theo transitions. Nếu đến state v, vị trí bắt đầu sớm nhất là `firstpos[v]-|P|+1`.

Với `S=abb` và index bắt đầu từ 0:

| Mẫu P | State đạt được | `firstpos` (index kết thúc) | Vị trí bắt đầu |
| --- | --- | ---: | ---: |
| `b` | clone (`len=1`) | 1 | 1 |
| `ab` | q (`len=2`) | 1 | 0 |
| `bb` | state (`len=3`) | 2 | 1 |

`b` cũng xuất hiện ở index 2, nhưng `firstpos` trả về lần sớm nhất ở index 1. Công thức dùng độ dài mẫu P, không dùng `len[v]`, vì state có thể đại diện cho nhiều độ dài. Nếu muốn liệt kê mọi vị trí, dựng các cạnh ngược của suffix link. Từ state v của P, duyệt các hậu duệ; với mỗi state không phải clone, xuất `firstpos[x]-|P|+1`. Bỏ clone vì nó sao chép vị trí đã được một state thường đại diện. Sau bước dựng cây ngược O(n), truy vấn tốn O(|P|+k), với k là số vị trí xuất ra. Không nên nhầm cách liệt kê này với `count`: một số đếm không chứa danh sách vị trí.

## Tìm đoạn con chung dài nhất bằng cách quét chuỗi thứ hai

Đoạn con chung dài nhất (*longest common substring*) là một đoạn liên tiếp xuất hiện trong cả hai chuỗi. Dựng SAM cho chuỗi `abb`, rồi quét chuỗi thứ hai `bba`. Mỗi bước giữ hai giá trị: `v` là trạng thái hiện tại và `l` là số ký tự đang khớp. Không thể chỉ giữ `v`, vì một trạng thái có thể đại diện cho nhiều độ dài.

Sau khi dựng SAM cho `abb`, các cạnh cần cho ví dụ này là: từ gốc đi `b` tới clone có `len=1`; từ clone đi `b` tới trạng thái có `len=3`; từ gốc đi `a` tới trạng thái có `len=1`. Suffix link của trạng thái `len=3` trỏ về clone, còn suffix link của clone trỏ về gốc. Trạng thái `len=3` đại diện `bb` và `abb`, vì khoảng độ dài của nó là `len[link]+1..len`, tức 2..3. Khi ta mới khớp `bb`, độ dài `l=2` nhỏ hơn `len` của trạng thái.

| Ký tự vừa đọc | Điều xảy ra | Trạng thái sau bước | Độ dài khớp `l` | Dài nhất đến đây |
| --- | --- | --- | ---: | --- |
| `b` | Gốc có cạnh `b` | clone (`len=1`) | 1 | `b`, dài 1 |
| `b` | Clone có cạnh `b` | trạng thái (`len=3`) | 2 | `bb`, dài 2 |
| `a` | Trạng thái hiện tại không có cạnh `a`; theo link về clone rồi về gốc, sau đó đi cạnh `a` | trạng thái của `a` | 1 | `bb`, dài 2 |

Ở bước cuối, `a` không thể nối tiếp `bb` trong chuỗi gốc `abb`. Ta thử hậu tố dài nhất còn có thể nối: theo suffix link từ trạng thái `len=3` sang clone nên `l=1`; clone cũng không có cạnh `a`, vì vậy theo tiếp về gốc và đặt `l=0`. Gốc có cạnh `a`, nên bắt đầu một đoạn khớp mới dài 1. Kết quả toàn lượt quét vẫn là `bb`, độ dài 2.

Vì sao nhiều lần đi suffix link không làm thuật toán thành O(m²)? Khi `v` là gốc thì `l=0`; ở trạng thái khác, độ dài `l` nằm trong khoảng `len[link[v]]+1..len[v]`. Mỗi ký tự mới chỉ tăng `l` tối đa một. Mỗi lần đi link đặt `l` xuống `len` của trạng thái cha, tức giảm ít nhất một. `l` không âm, nên tổng số lần giảm trong cả lượt quét không thể vượt tổng số lần tăng, nhiều nhất m. Với tra cạnh O(1), quét chuỗi thứ hai dài m tốn O(m); cộng với bước dựng SAM là O(n+m) theo giả định alphabet và cấu trúc transition đã nêu.

Nếu cần lấy chính đoạn con, lưu vị trí cuối của lần đạt `best` đầu tiên. Khi đó đoạn trong chuỗi thứ hai bắt đầu ở `bestEnd-best+1` và có độ dài `best`. Nếu không có ký tự chung, `best=0` và kết quả là chuỗi rỗng.

## Các truy vấn và điều kiện chi phí

Kiểm tra mẫu dài m mất O(m) transition khi mỗi lần tra cạnh tốn O(1). Ví dụ LCS ở trên cũng cần thao tác transition như vậy; nếu dùng cấu trúc tra cạnh chậm hơn thì phải nhân chi phí lookup vào cận thời gian.

Số trạng thái/cạnh là O(n); bản xây chuẩn có thời gian tuyến tính với alphabet cố định và thao tác chuyển phù hợp. Chỉ việc nói “mỗi ký tự tạo tối đa hai trạng thái” chưa chứng minh thời gian của mọi cách copy map hoặc tìm cạnh. Mảng transitions nhỏ cho hằng số ổn định nhưng tốn theo alphabet ở từng state; map thưa tiện với alphabet lớn nhưng lookup/bộ nhớ có chi phí thực và cận trung bình theo implementation.

Nếu chuỗi là UTF-8, quyết định dùng byte hay rune trước xây: n, len và vị trí endpos đều theo số ký hiệu đã chọn. Một SAM cho byte vẫn đúng với bài byte, nhưng không tự trả số ký tự hiển thị.

## Tự thử

1. Với ab, hai trạng thái khác gốc đóng góp bao nhiêu substring?
2. Khi thêm b vào ab, vì sao b và ab phải tách lớp? Clone nhận count ban đầu bao nhiêu?
3. Vì sao hai lớp không thể đếm trùng một substring trong công thức len−len[link]?
4. Giữ chuỗi gốc `abb` nhưng đổi chuỗi cần quét thành `baab`. Đoạn chung dài nhất là gì, và ở đâu suffix link giúp ta tiếp tục quét?
5. Với `S=abb`, lần xuất hiện sớm nhất của `b` bắt đầu ở đâu? Nếu cần cả hai vị trí của `b`, vì sao không xuất vị trí từ clone?

**Đối chiếu:** (1) 1 và 2, tổng 3: a,b,ab. (2) B có endpos {1,2}, ab chỉ {1}; clone nhận 0, cur mới nhận 1, rồi propagation tạo số đếm đúng. (3) Mỗi substring có một endpos xác định nên thuộc một lớp duy nhất; trong lớp, mỗi độ dài ứng với một chuỗi hậu tố xác định. Cần cả hai ý để chứng minh không trùng. (4) Kết quả là `ab`, dài 2. Ký tự đầu `b` đưa ta tới clone; ký tự `a` không nối tiếp được ở đó nên ta theo suffix link về gốc rồi bắt đầu lại bằng cạnh `a`. Hai ký tự cuối `ab` đi được qua các cạnh chuyển, nên độ dài khớp đạt 2. (5) `b` bắt đầu ở index 1; hai lần xuất hiện bắt đầu ở 1 và 2. Clone sao chép `firstpos` của q nên có thể lặp một vị trí đã được state thường ghi nhận; duyệt cây suffix link ngược nhưng chỉ xuất state không phải clone.

## Tài liệu

Đã đối chiếu mô hình `endpos`, cách dựng và clone, đếm số lần xuất hiện, cùng phép quét đoạn con chung dài nhất trong [*Algorithms: translations and community additions*, §13.2 “Suffix Automaton”, tr. 235–254](https://algmyr.se/upload/e-maxx.pdf) và [CP-Algorithms — Suffix Automaton](https://cp-algorithms.com/string/suffix-automaton.html). Bài [Suffix Automaton của VNOI](https://wiki.vnoi.info/algo/string/suffix-automaton) hiện tự ghi là chưa hoàn thiện; [bản Markdown trong kho VNOI](https://github.com/VNOI-Admin/vnoi_wiki/blob/a5c147541a4f5b6b7164203662e489f71d0fb504/algo/string/suffix-automaton.md) chỉ nêu đồ thị trạng thái và trạng thái terminal nhận suffix, rồi dẫn người đọc sang CP-Algorithms. Vì vậy, phần định nghĩa terminal ở trên được đối chiếu với nguồn VNOI, còn các cơ chế dựng, clone và ứng dụng dựa vào hai tài liệu đầy đủ hơn.

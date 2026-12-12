---
title: "Nén dữ liệu không mất mát: RLE, Huffman và LZ"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/data-compression"
series: "DSA nâng cao"
seriesOrder: 21
tags: ["compression", "rle", "huffman", "lz", "prefix-code"]
description: "Ba nguồn dư thừa khác nhau và những thông tin decoder bắt buộc phải có."
draft: false
updated: 2026-10-28
---

Dãy `AAAAABBC` chứa tám ký hiệu nhưng phần đầu có thể mô tả là “năm chữ A”. Một đoạn văn khác có thể ít run lặp, song một số ký hiệu xuất hiện rất thường xuyên; hoặc cả cụm từ lặp lại nhiều lần. Ba kiểu dư thừa ấy dẫn tới RLE, Huffman và họ Lempel–Ziv.

Mục tiêu nén không mất mát là giải mã ra **đúng dãy byte ban đầu**. Vì vậy cần nghĩ cả encoder và decoder. Một biểu diễn ngắn mà decoder không biết ranh giới bản ghi, bảng mã hoặc khi nào dừng chưa phải codec đầy đủ.

## Không thể làm mọi input ngắn hơn

Giả sử mỗi chuỗi n bit đều được gán một mã ngắn hơn n bit và giải mã duy nhất. Có 2^n input, nhưng tổng số chuỗi có độ dài từ 0 tới n−1 chỉ là 2^n−1. Không đủ mã khác nhau để gán một-một. Vì vậy codec có thể nén tốt một lớp dữ liệu nhưng sẽ có input không ngắn hơn, thậm chí dài hơn do header.

Lập luận đếm này giúp đọc đúng các tuyên bố tỷ lệ nén: cần biết dữ liệu nào, kích thước nào và có tính chi phí metadata không. Nó không ngăn nén tốt dữ liệu thực có cấu trúc dư thừa.

## Entropy đặt mốc cho mã theo tần suất

Gọi `p_i` là xác suất ký hiệu i. Entropy `H=Σ p_i log₂(1/p_i)` đo lượng thông tin trung bình theo mô hình xác suất ấy, tính bằng bit trên mỗi ký hiệu. Với A:5, B:2, C:1, ta ước lượng `p=(5/8,2/8,1/8)` và `H≈1.299` bit/ký hiệu.

Nếu mã riêng từng ký hiệu bằng một mã tiền tố nhị phân, độ dài trung bình `L=Σp_iℓ_i` không thể thấp hơn H. Huffman cho một mã tối ưu trong lớp mã tiền tố đó và, khi có ít nhất hai ký hiệu có xác suất dương, `H≤L<H+1`. Bảng A=0, B=11, C=10 có L=11/8=1.375 bit/ký hiệu: gần mốc H, nhưng đây mới là payload; bảng mã, độ dài và padding vẫn tốn chỗ.

Giả thiết mô hình rất quan trọng. Nếu ký hiệu kế tiếp phụ thuộc mạnh vào những ký hiệu trước, tần suất riêng lẻ bỏ lỡ thông tin ấy. Mã theo ngữ cảnh hoặc cụm ký hiệu có thể tận dụng phụ thuộc; LZ tìm các chuỗi con lặp mà không cần biết trước xác suất của từng chuỗi. Đây là lý do một codec thực tế thường ghép nhiều bước.

## RLE: mô tả một run thay vì từng ký hiệu

RLE ghi mỗi run bằng `(giá trị,số lần)`. Với `AAAAABBC`, các cặp là (A,5),(B,2),(C,1). Encoder đi từ trái sang phải, tăng đếm khi ký hiệu còn giống, gặp ký hiệu mới thì xuất run cũ; phải nhớ xuất run cuối khi hết input.

Nếu mỗi value và count đều một byte, tám byte gốc thành sáu byte cặp. Nhưng `ABABAB` có sáu run, thành mười hai byte. Nguồn lợi là run dài, không phải chỉ có ít loại ký hiệu.

```note-visualization
{"id":"rle-codec","preset":"normal"}
```

Decoder đọc từng cặp rồi xuất count bản sao. Định dạng phải nói count có bao nhiêu byte, byte nào là value và có cần escape hay không. Nếu count một byte và không cho 0, run dài 300 phải tách, ví dụ (A,255),(A,45). Nếu ghi dạng chữ như `A5`, còn phải phân biệt chữ số trong dữ liệu với chữ số biểu diễn count.

Encoder/decoder quét theo kích thước input/output tương ứng; encode O(n), decode phải tốn ít nhất số byte đầu ra. Một input nhỏ có count rất lớn cũng có thể yêu cầu output lớn, nên hệ thống nhận dữ liệu cần biết giới hạn dung lượng giải nén.

## Huffman: dùng độ dài mã theo tần suất ký hiệu

RLE không tận dụng được một nguồn xen kẽ nhưng có chữ A rất thường gặp. Huffman gán bitcode ngắn cho ký hiệu thường gặp, dài cho ký hiệu hiếm, trong lớp mã prefix-free: không mã nào là tiền tố của mã khác. Nhờ đó decoder đọc tới lá là xác định xong một ký hiệu, không cần dấu ngăn giữa từng mã.

Đếm tần suất rồi đưa các lá vào min-heap. Mỗi lần lấy hai nút nhỏ nhất, gộp thành cha có trọng số bằng tổng và đưa lại heap. Gán 0/1 cho hai cạnh con, đường từ gốc tới lá là mã.

Với A:5,B:2,C:1, gộp C và B thành nút 3, rồi gộp với A:5. Một bảng hợp lệ là A=0, B=11, C=10. Payload có `5·1+2·2+1·2=11` bit, thay vì 16 bit nếu dùng hai bit cố định cho ba loại ký hiệu. Các tie hoặc cách gán trái/phải có thể cho mã khác mà cùng chi phí.

```note-visualization
{"id":"huffman-codec","preset":"normal"}
```

Lập luận tham lam bắt đầu từ một cây tối ưu: có thể hoán đổi để hai ký hiệu hiếm nhất nằm ở một cặp lá sâu nhất mà không tăng tổng tần suất×độ dài. Gộp cặp ấy thành một ký hiệu giảm bài toán đi một lá; giải bài nhỏ tối ưu rồi tách lại giữ tối ưu. Huffman vì vậy tối ưu trong lớp mã tiền tố theo **tần suất từng ký hiệu riêng**, không nắm hết phụ thuộc giữa các chuỗi ký hiệu.

Đếm n byte tốn O(n); với σ ký hiệu, heap xây cây tốn O(σ log σ). Khi chỉ có một loại ký hiệu, phải định nghĩa rõ mã và độ dài output; không giả định cây một lá tự cho decoder biết có bao nhiêu bản sao.

### Decoder còn cần những gì ngoài payload?

Encoder phải chuyển cây hoặc bảng độ dài mã theo một quy ước như canonical Huffman. Với mã canonical, các mã cùng độ dài được xếp liên tiếp theo thứ tự ký hiệu; chẳng hạn độ dài A,B,C,D là (2,1,3,3) cho B=0, A=10, C=110, D=111. Chỉ gửi độ dài là đủ để hai phía dựng lại cùng bảng, nhưng vẫn phải mã hóa phần mô tả độ dài.

Decoder cũng cần biết khi nào dữ liệu kết thúc: có thể là số ký hiệu, số bit hợp lệ, hoặc ký hiệu kết thúc tùy định dạng. Nếu bit cuối được đệm cho đủ byte, thiếu thông tin này có thể khiến padding bị hiểu nhầm thành dữ liệu. Mười một bit ở ví dụ chưa bao gồm bảng mã và các trường độ dài; với file tám byte, header có thể khiến tổng file nén lớn hơn. Chi phí codec không dừng ở tổng độ dài các codeword.

## LZ: dùng lại một đoạn đã xuất

Họ Lempel–Ziv tìm dư thừa ở chuỗi con lặp. Trong LZ77, token có thể tham chiếu một đoạn đã giải mã bằng khoảng cách ngược và độ dài, còn ký hiệu chưa biểu diễn được xuất dạng literal. LZ78 và LZW dùng quy tắc từ điển/token khác; không dùng một mô tả cửa sổ để coi mọi biến thể có cùng định dạng.

Giả sử output hiện có `AB`, token “lùi 2, chép 6” có thể tạo `ABABABAB`. Sau hai byte đầu được chép, chính các byte mới này tiếp tục là nguồn cho các bước sau. Nguồn và đích chồng lấn có ý nghĩa hợp lệ, nên decoder phải copy tuần tự theo quy tắc token; không giả định một lần memcpy trên một vùng nguồn độc lập đã đầy đủ.

```note-visualization
{"id":"lz77-codec","preset":"normal"}
```

Decoder cần giữ phần cửa sổ quá khứ còn được phép tham chiếu. Encoder tìm match dài nhất bằng quét ngây thơ có thể đắt: thử nhiều vị trí cũ và so nhiều ký tự. Hash chain hoặc chỉ mục khác giảm công tìm kiếm trong triển khai thực, đổi lại bộ nhớ và giới hạn cửa sổ. Không có một độ phức tạp encoder duy nhất cho toàn bộ họ LZ nếu chưa chọn cách tìm match.

Nhiều định dạng dùng LZ tạo token rồi Huffman mã hóa token. Hai bước tận dụng hai kiểu dư thừa khác nhau, không cạnh tranh cho cùng một vai trò. Tỷ lệ cuối cần tính cả cửa sổ/từ điển, bảng mã và header, nhất là khi input nhỏ.

### DEFLATE cho thấy các bước ghép với nhau ra sao

DEFLATE chia luồng thành các block. Mỗi block bắt đầu bằng ba bit cho biết đây có phải block cuối và chọn một trong ba cách: lưu nguyên, dùng bảng Huffman cố định, hoặc gửi bảng Huffman động. Với block động, decoder đọc độ dài mã cho hai bảng: literal/length và distance; dãy độ dài này lại được nén bằng một bảng Huffman khác. Sau header, dữ liệu là literal hoặc cặp `(length,distance)`; ký hiệu 256 kết thúc block.

Một bản ghi `(length=5,distance=2)` sau output kết thúc bằng `XY` tạo `XYXYX`: distance là khoảng lùi từ vị trí đang ghi, nên các byte vừa sinh có thể lập tức trở thành nguồn cho byte kế tiếp. DEFLATE giới hạn khoảng lùi tối đa 32 KiB và chiều dài match tối đa 258 byte; block có thể tham chiếu dữ liệu trước đó trong cửa sổ, kể cả qua ranh giới block. Đây là chi tiết định dạng cụ thể, không phải giới hạn bắt buộc của mọi thuật toán LZ.

Ba kiểu block cho thấy encoder cần tính cả chi phí header: block nhỏ hoặc khó nén có thể rẻ hơn nếu lưu nguyên; bảng cố định bỏ qua chi phí gửi bảng; bảng động đáng giá khi phân bố token có thể bù chi phí mô tả bảng. RFC quy định cách decoder đọc chúng, còn thuật toán encoder có thể khác nhau. “Dùng Huffman và LZ77” chưa đủ để viết decoder tương thích; thứ tự bit, cách biểu diễn bảng, phạm vi distance/length và tín hiệu kết thúc đều thuộc hợp đồng định dạng.

Luồng nén cũng là đầu vào không đáng tin cậy. Decoder phải từ chối block hoặc distance sai định dạng, kiểm tra giới hạn bộ nhớ, và giới hạn tổng output để một đầu vào nhỏ không ép nó tạo lượng dữ liệu khổng lồ. Đây là điều kiện an toàn khi giải nén, không chỉ là tối ưu hiệu năng.

## Tự thử cùng góc nhìn decoder

1. RLE của `AAABCCCC` là gì, và nếu mỗi cặp hai byte thì có tiết kiệm không?
2. Với Huffman A:5,B:2,C:1, vì sao A nên ở độ sâu 1?
3. Nếu token lùi 2, dài 6 sau `AB`, vì sao chỉ sao chép hai byte đầu nguồn một lần là chưa đủ?
4. Với mã A=0, B=11, C=10 ở tần suất A:5,B:2,C:1, bao nhiêu bit trên mỗi ký hiệu là payload trung bình? Những chi phí nào còn thiếu?
5. Trong block DEFLATE động, decoder phải đọc bảng gì trước payload, và ký hiệu 256 báo điều gì?

**Đối chiếu:** (1) (A,3),(B,1),(C,4), sáu byte so với tám byte gốc, chưa tính header. (2) A có tần suất cao nhất; cây gộp hai loại hiếm thành nhánh sâu giúp tổng trọng số là 11 bit. (3) Token yêu cầu sáu byte, có phần nguồn xuất hiện trong lúc copy; decoder phải cho phép tái dùng byte vừa xuất. (4) `11/8=1.375` bit/ký hiệu; chưa tính mô tả bảng, header block, thông tin kết thúc và padding. (5) Block động gửi độ dài của hai bảng literal/length và distance; chúng được mã hóa bằng bảng độ dài mã thứ ba. Ký hiệu 256 kết thúc block hiện tại; cờ BFINAL cho biết block ấy có phải block cuối không. Cả năm đáp án đều dựa vào định dạng decoder thực sự biết.

## Tài liệu

[Claude Shannon, “A Mathematical Theory of Communication”](https://doi.org/10.1002/j.1538-7305.1948.tb01338.x), phần entropy và mã nguồn, đặt nền tảng cho giới hạn độ dài mã trung bình. [David Huffman, “A Method for the Construction of Minimum-Redundancy Codes”](https://doi.org/10.1109/JRPROC.1952.273898) trình bày phương pháp mã tiền tố tối thiểu theo tần suất. [Ziv và Lempel, “A Universal Algorithm for Sequential Data Compression”](https://doi.org/10.1109/TIT.1977.1055714) là bài báo gốc về mã hóa tuần tự Lempel–Ziv. [RFC 1951 — DEFLATE](https://www.rfc-editor.org/rfc/rfc1951) đặc tả một định dạng cụ thể kết hợp LZ77 và Huffman, gồm cấu trúc block, bảng mã, bit order và giới hạn token.

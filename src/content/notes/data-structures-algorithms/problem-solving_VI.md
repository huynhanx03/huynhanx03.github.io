---
title: "Bắt đầu giải một bài toán thuật toán"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "beginner"
translationKey: "data-structures-algorithms/problem-solving"
series: "DSA cơ bản"
seriesOrder: 1
tags: ["algorithm-design", "correctness", "invariant", "go"]
description: "Từ đề bài đến lời giải: làm rõ hợp đồng, thử ví dụ nhỏ, chọn cách biểu diễn, chứng minh đúng và kiểm tra ca biên."
draft: false
updated: 2026-10-28
---

Với dãy `[7, 2, 2, 5]`, “phần tử nhỏ thứ hai” là 2 hay 5? Nếu xếp mọi phần tử theo vị trí thì là 2; nếu cần **giá trị nhỏ thứ hai phân biệt** thì là 5. Một lời giải có thể chạy nhanh và không gặp lỗi cú pháp nhưng vẫn giải nhầm bài, vì hai cách hiểu này dẫn đến hai hợp đồng khác nhau.

Ta sẽ giải phiên bản có giá trị phân biệt, từ cách đọc đề đến trạng thái của thuật toán một lượt. Mục tiêu là tự giải thích được vì sao mỗi nhánh cập nhật đúng, thay vì nhớ một đoạn code để áp dụng cho mọi bài tìm cực trị.

## Hợp đồng cần bao gồm cả trường hợp không có đáp án

Đầu vào là một dãy số nguyên, có thể rỗng, trùng nhau hoặc chứa số âm. Nếu dãy có ít nhất hai giá trị phân biệt, đầu ra là giá trị nhỏ thứ hai trong số đó. Nếu không đủ, đầu ra phải biểu đạt sự vắng mặt.

| Đầu vào | Đáp án | Điều đang được kiểm tra |
| --- | --- | --- |
| `[]` | không có | chưa có phần tử |
| `[9]` | không có | mới một giá trị |
| `[2,2]` | không có | số lần xuất hiện không tạo thêm hạng |
| `[7,2,2,5]` | `5` | bỏ qua giá trị trùng |
| `[-8,-3,-8]` | `-3` | số âm vẫn là dữ liệu hợp lệ |

Một hàm Go có thể trả `(value, found)`. `found=false` cho biết không có đáp án; lúc đó không diễn giải `value` như một kết quả tìm được. Nếu dùng `-1` để báo vắng mặt, dãy `[-2,-1]` sẽ khiến tín hiệu ấy trùng với đáp án thật. Tương tự, không dùng `math.MaxInt` làm trạng thái “chưa có”, bởi `MaxInt` cũng có thể xuất hiện trong dãy.

Ràng buộc còn gồm quyền sửa dữ liệu. `sort.Ints(a)` thay đổi dãy mà caller giữ; sao chép rồi sắp không có tác động ấy nhưng thêm bộ nhớ. Vài chục phần tử cho phép nhiều lựa chọn, còn hàng triệu phần tử làm chi phí lưu bản sao và sắp xếp đáng cân nhắc. Nếu đề không bảo đảm dãy không rỗng, một API có trạng thái vắng mặt giúp xử lý biên rõ ràng.

## Một lời giải trực tiếp làm điểm đối chiếu

Sao chép dãy, sắp tăng, rồi tìm phần tử đầu tiên khác giá trị đầu. Với ví dụ, dãy sau sắp là `[2,2,5,7]`; bỏ qua hai số 2 thì gặp 5. Mọi phần tử đứng sau đều không nhỏ hơn 5, nên 5 chính là giá trị cần tìm. Nếu duyệt hết mà chưa gặp số khác, không có hạng hai.

Cách này tốn `O(n log n)` thời gian với thuật toán sắp xếp tương ứng, và `O(n)` bộ nhớ để giữ nguyên đầu vào. Nó có ích dù chưa tối ưu: logic ngắn giúp tạo một lời giải tham chiếu khi đối chiếu các đầu vào nhỏ. Khi cải tiến, ta cần giữ nguyên hợp đồng chứ không chỉ cho cùng kết quả trên một ví dụ.

## Khi chưa thấy hướng giải, hãy nhìn vào việc phải làm nhiều lần

Một gợi ý tốt thường bắt đầu từ câu hỏi cụ thể: chương trình đang lặp lại thao tác nào, và có cách nào giữ sẵn thông tin để không tính lại từ đầu?

- Nếu cần hỏi đi hỏi lại “đã gặp giá trị này chưa?”, thử một tập hợp hoặc bảng băm.
- Nếu nhiều lần cần lấy phần tử nhỏ nhất hoặc lớn nhất trong một tập hợp đang thay đổi, xem hàng đợi ưu tiên có phù hợp không.
- Nếu có nhiều truy vấn tổng trên đoạn tĩnh, tiền tố cộng dồn có thể tránh cộng lại từng phần tử; khi dữ liệu được cập nhật, cấu trúc khác có thể phù hợp hơn.
- Nếu nhiều lựa chọn dẫn về cùng những bài toán con, thử định nghĩa trạng thái và quan hệ giữa các trạng thái.
- Nếu sắp xếp làm một điều kiện trở nên đơn điệu, hãy xem hai con trỏ hoặc tìm kiếm nhị phân có thể tận dụng điều đó không.

Đây là cách tạo ứng viên, không phải quy tắc “thấy từ khóa là dùng cấu trúc”. Một heap không trả lời được mọi truy vấn đoạn; quy hoạch động cũng chỉ hữu ích khi trạng thái giữ đủ thông tin và các phụ thuộc có thứ tự tính được. Sau khi nảy ý tưởng, quay lại hợp đồng, ví dụ nhỏ và chứng minh để kiểm tra nó.

Muốn bỏ bước sắp xếp, hãy xác định thông tin thật sự cần giữ sau mỗi phần tử. Để biết hai giá trị nhỏ nhất phân biệt của tiền tố đã đọc, không cần nhớ thứ tự của mọi giá trị khác. Chỉ cần hai giá trị và trạng thái chúng đã tồn tại hay chưa.

```note-visualization
{"id":"scan-maximum","preset":"normal"}
```

Minh họa quét cực trị giúp theo dõi ý tưởng “đọc một phần tử, cập nhật trạng thái”. Bài toán dưới đây giữ hai cực trị phân biệt, nên còn phải xử lý sự trùng nhau và việc đẩy giá trị nhỏ nhất cũ xuống hạng hai.

## Từ bất biến đến các nhánh cập nhật

Sau khi đọc một tiền tố, giữ bất biến: nếu `hasFirst`, `first` là giá trị nhỏ nhất; nếu `hasSecond`, `second` là giá trị nhỏ thứ hai phân biệt và `first < second`. Cờ boolean mô tả sự hiện diện, nên giá trị số ban đầu của hai biến không bị nhầm với dữ liệu.

Với phần tử mới `x`, xét theo thứ tự:

1. Chưa có giá trị đầu hoặc `x < first`: nếu đã có `first`, nó trở thành hạng hai; sau đó đặt `first=x`.
2. `x == first`: không tạo giá trị phân biệt mới, giữ trạng thái.
3. `x > first`: chỉ cập nhật `second` nếu hạng hai chưa có hoặc `x < second`.

Vì sao ở trường hợp đầu được thay cả hạng hai cũ bằng `first` cũ? Trước đó, `first` cũ nhỏ hơn mọi giá trị khác phân biệt trong tiền tố. Sau khi thêm một `x` còn nhỏ hơn nó, hai giá trị nhỏ nhất mới đúng là `x` và `first` cũ. Không cần giữ hạng hai cũ nữa.

| Đã đọc thêm | `first` | `second` | Lý do |
| --- | ---: | ---: | --- |
| `7` | 7 | chưa có | phần tử đầu tiên |
| `2` | 2 | 7 | 7 từ hạng nhất thành hạng hai |
| `2` | 2 | 7 | không thêm giá trị phân biệt |
| `5` | 2 | 5 | 5 tốt hơn hạng hai cũ là 7 |

## Code thể hiện đúng trạng thái đã mô tả

Đây là khai báo hàm độc lập, không cần import. Hàm chỉ đọc slice đầu vào và không sắp xếp hay sửa phần tử:

```go
func SecondDistinctMin(values []int) (int, bool) {
    var first, second int
    hasFirst, hasSecond := false, false

    for _, x := range values {
        if !hasFirst || x < first {
            if hasFirst {
                second, hasSecond = first, true
            }
            first, hasFirst = x, true
            continue
        }

        if x == first {
            continue
        }

        if !hasSecond || x < second {
            second, hasSecond = x, true
        }
    }

    return second, hasSecond
}
```

Hai câu `continue` kết thúc xử lý phần tử ngay khi đã thuộc trường hợp đầu hoặc trường hợp trùng. Nhờ vậy, nhánh cập nhật `second` phía dưới chỉ nhận giá trị lớn hơn `first`. Thứ tự lưu `first` cũ trước khi gán `first=x` là cần thiết: đảo thứ tự sẽ làm mất ứng viên hạng hai.

Hãy kiểm tra bất biến bằng ba câu hỏi. **Khởi đầu:** tiền tố rỗng có cả hai cờ false, nên phát biểu đúng. **Mỗi lượt:** giả sử nó đúng trước `x`; ba trường hợp cập nhật bao phủ mọi khả năng và giữ đúng hai giá trị phân biệt nhỏ nhất của tiền tố mới. **Kết thúc:** vòng lặp đã đọc hết dãy, nên `second` là đáp án nếu `hasSecond=true`. Đây là chứng minh quy nạp theo độ dài tiền tố, viết theo đúng các bước mà vòng lặp thực hiện.

Mỗi phần tử cần một số phép kiểm tra bị chặn bởi hằng số. Thời gian là `O(n)`, bộ nhớ phụ `O(1)`. Có thể thấy vì sao không thể bảo đảm nhanh hơn tuyến tính trên mọi dãy chưa sắp xếp: nếu đã thấy `1, 2, ..., n−1` nhưng bỏ qua một vị trí, giá trị ở đó có thể là `−1` (đáp án thứ hai là 1) hoặc `n` (đáp án là 2). Thuật toán không thể phân biệt hai đầu vào ấy nếu không đọc vị trí đó. Do đó mọi thuật toán chính xác phải kiểm tra tất cả phần tử trong trường hợp xấu nhất. Đây là cận dưới cho mô hình đầu vào này, không phải lời khẳng định một cách cài đặt cụ thể luôn nhanh nhất trong thực tế.

## Chọn ca kiểm tra theo nhánh suy luận

Ngoài bảng đầu bài, xét giá trị nhỏ nhất ở cuối, nhiều số trùng xen kẽ và dữ liệu chứa `MaxInt`. Mỗi ca có mục đích: đi vào một nhánh cụ thể hoặc phát hiện một sentinel không hợp lệ. Ghi trạng thái sau mỗi lượt giúp tìm lỗi logic sớm hơn việc thêm điều kiện theo cảm giác. Đối chiếu với lời giải sắp xếp trên các dãy nhỏ cũng là cách tìm phản ví dụ.

Có thể dùng lại mạch suy nghĩ này ở bài khác: làm rõ hợp đồng và ca biên; dựng một lời giải dễ kiểm tra; tìm thao tác lặp lại để nảy ý tưởng; chọn trạng thái đủ thông tin; chứng minh từng bước; rồi tính thời gian, bộ nhớ và ảnh hưởng lên đầu vào. Khi phản ví dụ làm lộ giả định thiếu, quay lại sửa hợp đồng hoặc ý tưởng. Giải bài toán thường là quá trình qua lại như vậy, không phải một danh sách bước làm đúng một lần.

## Tự mở rộng và đối chiếu lập luận

**Bài tập:** đổi thành giá trị **lớn thứ ba phân biệt**. Khi đọc một giá trị lớn nhất mới, ba vị trí dịch chuyển thế nào? Có nên bỏ một giá trị bằng hạng hai không?

**Gợi ý giải thích:** giữ ba giá trị cùng cờ hiện diện, luôn có thứ tự giảm nghiêm ngặt ở các vị trí đã có. Giá trị lớn nhất mới đẩy hạng nhất cũ xuống hai, hạng hai cũ xuống ba; phải lưu theo thứ tự không làm mất giá trị cũ. Một giá trị bằng bất kỳ hạng đang giữ không tạo giá trị phân biệt mới, nên bỏ qua. Đáp án cần giải thích các vị trí sau cập nhật vẫn là ba giá trị lớn nhất của tiền tố; chỉ liệt kê ba biến chưa đủ chứng minh đúng.

Đọc tiếp [độ phức tạp](/vi/notes/data-structures-algorithms/complexity/) để phân biệt cận trên với cận chặt và worst-case với amortized.

## Nguồn đọc thêm

- [MIT 6.006, Lecture 1: Introduction](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/477c78e0af2df61fa205bcc6cb613ceb_MIT6_006S20_lec1.pdf): định nghĩa bài toán qua đầu vào và đầu ra đúng, chứng minh thuật toán bằng quy nạp, phân tích hiệu quả theo kích thước đầu vào, và các hướng giảm về bài quen thuộc hoặc thiết kế lời giải mới.
- [MIT 6.006, Lecture 20: Course Review](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/aa4f264093faf990054cc4820553bb46_MIT6_006S20_lec20.pdf): tóm lược cách nhận diện bài quen, brute force, chia để trị, quy hoạch động và greedy/incremental.

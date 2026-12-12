---
title: "SIMD và xử lý dữ liệu song song"
category: "Operating System"
tags: ["cpu", "simd", "vectorization", "performance"]
description: "Hiểu vector lanes, điều kiện để compiler vectorize và cách đo lợi ích trên CPU có SIMD hiện nay."
updated: 2026-10-30
sources:
  - title: "Inside the Machine, Chapter 8: The Vector Execution Units"
    url: "https://nostarch.com/insidemachine"
  - title: "Intel: Improve Performance with Vectorization"
    url: "https://www.intel.com/content/www/us/en/developer/articles/technical/improve-performance-with-vectorization.html"
  - title: "Arm: Coding for Neon"
    url: "https://developer.arm.com/-/media/Arm%20Developer%20Community/PDF/Neon%20Programmers%20Guide/102159_0104_01_CodingForNeon.pdf?revision=a3235e10-ded9-4ac8-a415-badcafdd56a6"
  - title: "Arm SVE programmer's guide"
    url: "https://developer.arm.com/documentation/102340/0100/Introducing-SVE2?lang=en"
translationKey: "operating-system/simd-data-parallelism"
---

Nếu mỗi phần tử trong một mảng cần cùng một phép toán, CPU có thể gom nhiều phần tử vào một vector và xử lý chúng trong các **lane** song song. Đây là SIMD: một lệnh mô tả cùng thao tác trên nhiều giá trị. Lợi ích chỉ xuất hiện khi dữ liệu và phép toán thật sự có thể chạy độc lập.

## Vector lane hoạt động ra sao?

Giả sử một vector chứa nhiều số thực. Một phép cộng vector lấy từng lane của vector A cộng với lane tương ứng của vector B rồi ghi kết quả vào vector đầu ra. Không cần một phép toán phụ thuộc kết quả của lane bên cạnh. Độ rộng vector và số lane khả dụng phụ thuộc ISA cùng implementation; không viết code theo một kích thước lane cố định nếu chương trình cần chạy trên nhiều máy.

Các ISA hiện nay có SIMD theo những cách khác nhau: x86 cung cấp các extension vector như AVX2 và AVX-512; Arm có NEON cùng các extension vector có độ dài khả biến như SVE/SVE2. Không phải mọi CPU đều hỗ trợ cùng extension. Binary cần kiểm tra feature hoặc dùng compiler/runtime dispatch để chọn đường mã phù hợp.

## Bốn kiểu thao tác vector trong sách

SIMD không chỉ là phép cộng nhiều số cùng lúc. Một phép toán **intra-element** (theo từng lane) ghép các phần tử cùng vị trí từ những vector nguồn rồi tính riêng từng cặp. Ví dụ, nếu A là [10, 20, 30, 40] và B là [1, 2, 3, 4], phép cộng tạo [11, 22, 33, 44]. Các lane không cần chờ kết quả của lane bên cạnh.

Một phép toán **inter-element** lấy các phần tử khác nhau bên trong vector để kết hợp hoặc sắp xếp lại. Bảng sau dùng bốn nhóm mà sách giới thiệu cho AltiVec; đây là cách phân loại dễ học, không có nghĩa mọi ISA đều đặt tên hoặc cung cấp chính xác cùng nhóm lệnh.

| Nhóm trong AltiVec | Tác động | Ví dụ dễ hình dung |
| --- | --- | --- |
| Intra-element arithmetic | Tính riêng giữa các lane tương ứng của các vector | Cộng, nhân hoặc so sánh số học theo từng phần tử |
| Intra-element non-arithmetic | Biến đổi từng lane mà không cộng/trừ số học | AND, OR, XOR, dịch hoặc kiểm tra từng lane |
| Inter-element arithmetic | Kết hợp nhiều lane trong cùng vector | Cộng ngang các lane thành một tổng từng phần |
| Inter-element non-arithmetic | Đổi vị trí hoặc cách đóng gói lane | Permute, merge, pack, unpack, splat |

Ví dụ ảnh âm bản trong sách cho thấy vì sao SIMD phù hợp với xử lý dữ liệu song song: mỗi pixel nhận cùng phép biến đổi, và xử lý pixel đầu tiên hay cuối cùng trước không đổi kết quả. Ngược lại, mã điều khiển tổng quát vẫn cần nhánh và phép toán scalar. Vì vậy SIMD thường là một phần của CPU thông dụng, được chương trình dùng ở đoạn phù hợp; nó không thay thế toàn bộ mô hình thực thi tổng quát.

## Một lát cắt lịch sử: AltiVec, MMX, SSE và SSE2

Sách dùng định dạng vector 128-bit của AltiVec để minh họa packed data: cùng một thanh ghi có thể được hiểu là 16 lane 8-bit, 8 lane 16-bit hoặc 4 lane 32-bit. Cách hiểu phụ thuộc lệnh và kiểu dữ liệu; độ rộng thanh ghi không tự nói rằng chương trình luôn xử lý cùng số phần tử.

Sách còn lần theo cách SIMD mở rộng trên x86. MMX ban đầu đóng gói số nguyên trong vector 64-bit, với các thanh ghi MMX alias lên register stack của x87; SSE đưa vào các register XMM riêng 128-bit để xử lý số thực đơn chính xác, còn SSE2 mở rộng hỗ trợ số nguyên 128-bit và số thực kép chính xác. Đây là mô tả các thế hệ trong phạm vi sách, không phải bảng đầy đủ về extension x86 hiện nay.

So sánh G4e và Pentium 4 cho thấy cùng hỗ trợ SIMD không có nghĩa là có cùng phần cứng. G4e có các đơn vị AltiVec riêng cho permute, số nguyên đơn giản/phức tạp và số thực; sách mô tả bốn đơn vị, khả năng phát tối đa hai lệnh AltiVec mỗi chu kỳ cùng register file vector lớn. Pentium 4 dùng lại các đường thực thi floating-point cho vector thay vì một cụm SIMD riêng tương tự; sách giải thích hiệu năng của nó dựa cả vào latency, clock và khả năng cấp dữ liệu của cache/bộ nhớ. Các con số và cấu trúc đó chỉ nói về hai thiết kế lịch sử này. Bài học còn dùng được hôm nay là phải xét cả ISA lẫn microarchitecture: vector rộng hơn không tự động có throughput cao hơn nếu CPU thiếu đơn vị thực thi, phụ thuộc dữ liệu hoặc băng thông.

## Khi nào compiler vectorize được?

Compiler dễ vectorize vòng lặp khi mỗi lượt đọc và ghi vùng dữ liệu rõ ràng, không phụ thuộc kết quả của lượt trước. Ví dụ, cộng hai mảng vào mảng thứ ba thường có thể tách thành các nhóm phần tử độc lập.

Compiler có thể không vectorize nếu hai pointer có khả năng alias, một phép toán phụ thuộc iteration trước, nhánh thay đổi mạnh theo từng phần tử, hoặc code có side effect không thể gom. Lời hứa restrict/alignment chỉ nên dùng khi chương trình thật sự đảm bảo điều kiện đó; khai báo sai có thể làm kết quả không đúng.

Một vòng lặp có số phần tử không chia hết cho số lane cần xử lý phần dư. CPU/Compiler có thể dùng mask, loop tail hoặc scalar remainder. Với vector length agnostic code, số lane được xác định khi chạy; vòng lặp tiến theo độ dài hiện tại thay vì giả định một số cố định.

## Theo dấu một vòng lặp có phần dư

Giả sử mỗi vector xử lý bốn số nguyên. Ta muốn cộng hai mảng có bảy phần tử:

| Chỉ số | 0 | 1 | 2 | 3 | 4 | 5 | 6 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 10 | 20 | 30 | 40 | 50 | 60 | 70 |
| B | 1 | 2 | 3 | 4 | 5 | 6 | 7 |

Lượt vector đầu xử lý chỉ số 0–3 cùng lúc, cho kết quả 11, 22, 33, 44. Lượt tiếp theo chỉ còn ba phần tử. Một implementation có thể dùng mask để bật ba lane hợp lệ và tắt lane thứ tư; cách khác là chạy vòng lặp scalar cho phần đuôi. Không được đọc thêm phần tử thứ tám chỉ để lấp đầy vector nếu vùng nhớ không chứa phần tử ấy. Mask giải quyết phần tử không hợp lệ khi ISA và compiler hỗ trợ; nó không biến mọi kiểu truy cập tùy ý thành an toàn.

Ví dụ này cho thấy độ rộng vector chỉ cho biết tối đa bao nhiêu phần tử cùng loại có thể nằm trong một vector, chứ không đảm bảo toàn bộ dữ liệu luôn vừa khít. Với vector-length-agnostic code, chương trình thường hỏi số lane hiện dùng được rồi tiến con trỏ theo con số đó; phần tử cuối vẫn cần được xử lý đúng.

## Phụ thuộc giữa các lượt và thứ tự phép toán

Vòng lặp cộng hai mảng độc lập vì kết quả ở chỉ số i không cần kết quả ở chỉ số i−1. Ngược lại, phép cộng dồn tuần tự có trạng thái phụ thuộc: tổng ở lượt sau cần tổng của lượt trước. Compiler không thể đơn giản thay mỗi lượt bằng một lane độc lập mà vẫn giữ nguyên thứ tự thực thi. Một số thuật toán có thể được biến đổi thành reduction song song, nhưng khi đó phải kết hợp các tổng từng phần.

Với số thực, cách nhóm phép cộng có thể đổi kết quả cuối do phép toán có làm tròn. Nếu phép cộng lần lượt cho kết quả trung gian a, rồi b, thì phép tính song song có thể cộng các cặp trước, sau đó cộng các tổng con. Hai cách tương đương về đại số trên số thực lý tưởng, nhưng không luôn cho cùng bit-pattern trong floating point. Compiler chỉ được phép thay đổi thứ tự trong phạm vi ngôn ngữ, tùy chọn biên dịch và yêu cầu chính xác cho phép. Vì vậy, khi bật tùy chọn relaxed floating-point, cần cân nhắc sai số số học chứ không chỉ tốc độ.

SIMD cũng khác với **instruction-level parallelism** và đa luồng. SIMD áp dụng cùng một lệnh lên nhiều lane; superscalar có thể phát nhiều lệnh độc lập trong cùng chu kỳ; đa luồng phân chia công việc giữa các luồng thực thi. Một CPU có thể kết hợp cả ba, nhưng mỗi dạng song song chịu giới hạn và chi phí riêng. Xem [độ trễ, thông lượng và hiệu năng](../performance-latency-throughput/) để nối số lane với khả năng thực thi và giới hạn bộ nhớ.

## Chi phí nằm ở đâu?

Vector instruction không giúp nhiều nếu bottleneck là băng thông RAM, cache miss hoặc dependency. Một phép reduction như tính tổng phải gộp các lane lại; việc gộp có latency và quy tắc làm tròn số thực có thể khác cách cộng tuần tự. Gather/scatter hỗ trợ dữ liệu rải rác nhưng thường đắt hơn load/store liên tục.

Alignment và layout vẫn quan trọng. Dữ liệu liên tục thường dễ nạp theo vector hơn dữ liệu phân tán; padding hoặc cấu trúc dữ liệu phù hợp có thể giảm số lần truy cập. Tuy nhiên, không nên tự giả định load không aligned luôn chậm: hiệu năng tùy ISA, địa chỉ và cache-line crossing; hãy đọc tài liệu CPU và đo.

## Chọn đường mã an toàn

Một thư viện có thể có đường scalar làm mặc định, rồi chọn implementation vector tương ứng với feature CPU khi khởi động. Compiler có thể tạo nhiều phiên bản hàm hoặc vectorize tự động; runtime dispatch tránh chạy instruction không được CPU hỗ trợ. Đường dự phòng giữ tính tương thích, còn đường vector tăng tốc trên phần cứng phù hợp.

Đo trên workload thật và ghi rõ CPU, compiler, flags, kích thước dữ liệu, độ căn chỉnh và throughput. So sánh scalar với vector cùng điều kiện; nếu dữ liệu nhỏ hoặc chi phí dispatch lớn, phiên bản vector có thể không thắng.

## Tự kiểm tra

**SIMD có nghĩa là nhiều thread?** Không. Một thread có thể phát một vector instruction xử lý nhiều lane.

**Vector rộng gấp đôi có chắc vòng lặp nhanh gấp đôi?** Không. Dependency, memory bandwidth, tail và throughput của execution unit giới hạn tốc độ.

**Có thể phát AVX-512 cho mọi máy x86-64 không?** Không. Phải kiểm tra feature hoặc để runtime/compiler chọn implementation phù hợp.

**Cộng A[i] với B[i] thuộc nhóm nào, còn cộng ngang các lane để ra tổng thì sao?** Phép đầu là intra-element arithmetic vì ghép các lane cùng chỉ số; phép sau là inter-element arithmetic vì kết hợp nhiều lane trong cùng vector.

## Nguồn đối chiếu

- *Inside the Machine*, Chương 8, bản in trang 169–177 / PDF trang 191–199: SIMD/SISD, packed vectors, bốn nhóm thao tác AltiVec, MMX/SSE/SSE2 và khác biệt phần cứng G4e/Pentium 4. Đây là ví dụ theo các sản phẩm sách phân tích, không phải mô tả CPU hiện hành.
- [Intel: Improve Performance with Vectorization](https://www.intel.com/content/www/us/en/developer/articles/technical/improve-performance-with-vectorization.html): hướng dẫn thực hành vectorization; latency và throughput phải đối chiếu theo CPU cụ thể.
- [Arm: Coding for Neon](https://developer.arm.com/-/media/Arm%20Developer%20Community/PDF/Neon%20Programmers%20Guide/102159_0104_01_CodingForNeon.pdf?revision=a3235e10-ded9-4ac8-a415-badcafdd56a6): hướng dẫn chính thức về cách viết SIMD code cho Neon.
- [Arm SVE programmer’s guide](https://developer.arm.com/documentation/102340/0100/Introducing-SVE2?lang=en): vector length, predicate và cách viết code cho SVE/SVE2.
- Xem thêm [cache và memory hierarchy](/vi/notes/operating-system/cache-memory-hierarchy/).

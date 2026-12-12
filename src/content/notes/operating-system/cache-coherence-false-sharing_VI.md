---
title: "Cache coherence và false sharing"
category: "Operating System"
tags: ["computer-architecture", "cache", "multiprocessor"]
description: "Theo dõi cache line qua các core, hiểu vì sao false sharing gây chậm và cách nhận diện nó."
sources:
  - title: "A Primer on Memory Consistency and Cache Coherence, 2nd edition"
    url: "https://pages.cs.wisc.edu/~markhill/papers/primer2020_2nd_edition.pdf"
  - title: "Linux kernel documentation: False Sharing"
    url: "https://docs.kernel.org/kernel-hacking/false-sharing.html"
updated: 2026-10-30
translationKey: "operating-system/cache-coherence-false-sharing"
---

## Vì sao cache cần một giao thức phối hợp?

Cache riêng giúp mỗi core đọc dữ liệu gần mình thay vì lần nào cũng đi tới RAM. Nhưng nếu hai core cùng giữ một bản sao rồi một core ghi, bản sao ở core kia có thể cũ. Hệ thống cần một quy tắc để biết core nào được quyền ghi và khi nào bản sao khác phải bị vô hiệu hóa.

Giao thức coherence thường quản lý **cache line** — một khối byte được chuyển giữa cache và bộ nhớ — chứ không quản lý từng biến theo ý nghĩa của chương trình. Kích thước line phụ thuộc bộ xử lý; ví dụ 64 byte thường gặp nhưng không phải quy tắc cho mọi máy.

Có thể hiểu coherence qua hai invariant bổ sung cho nhau:

- **Single-writer, multiple-readers (SWMR):** tại một thời điểm, hoặc một core được quyền đọc/ghi, hoặc nhiều core chỉ được quyền đọc. Không thể để một core ghi cùng lúc core khác đọc hay ghi cùng dữ liệu coherence.
- **Data-value invariant:** khi quyền chuyển từ một giai đoạn ghi sang giai đoạn đọc mới, các core đọc phải nhận giá trị của lần ghi gần nhất, không phải một bản cũ hơn.

Đây là invariant khái niệm, không phải tên một giao thức cụ thể. Tài liệu nền diễn đạt quyền theo từng địa chỉ nhớ, còn phần cứng thường phối hợp ở độ hạt cache block; kích thước line phụ thuộc bộ xử lý. Giao thức thực tế có state bổ sung, trạng thái chuyển tiếp và cách phối hợp riêng.

## Theo dấu một giao thức MSI giản lược

MSI là mô hình ba trạng thái để nhìn rõ luồng quyền sở hữu. Nó không khẳng định CPU cụ thể dùng đúng ba trạng thái này.

| State | Ý nghĩa trong mô hình |
| --- | --- |
| `M` — Modified | Core có bản hợp lệ duy nhất và được ghi; dữ liệu có thể mới hơn bản trong RAM. |
| `S` — Shared | Core có bản hợp lệ nhưng chỉ đọc; nhiều core có thể cùng ở trạng thái này. |
| `I` — Invalid | Bản sao không được dùng; lần đọc tiếp theo phải lấy line hợp lệ. |

Giả sử `x = 0`, và `x` nằm trên line `L`.

1. Core 0 đọc `x`. Nó lấy `L` và giữ bản đọc: `C0:S`, `C1:I`.
2. Core 1 cũng đọc `x`. Hai bản đọc cùng hợp lệ: `C0:S`, `C1:S`.
3. Core 0 muốn ghi `x = 1`. Chỉ có bản `S` là chưa đủ để ghi. Core 0 yêu cầu quyền ghi; giao thức vô hiệu hóa bản `S` của core 1. Sau khi quyền được cấp: `C0:M`, `C1:I`; core 0 mới có thể hoàn tất store theo mô hình.
4. Core 1 đọc `x` lần nữa. Bản của nó đang `I`, nên lần đọc bị cache miss. Core 1 yêu cầu line; core đang giữ bản mới cung cấp hoặc phối hợp chuyển dữ liệu. Trong mô hình MSI, sau khi cả hai cùng đọc, trạng thái lại là `C0:S`, `C1:S`, và core 1 đọc được `1`.

Nếu line ở `M`, RAM có thể vẫn chứa phiên bản cũ vì ghi-back chưa xảy ra. “Lấy giá trị mới” không đồng nghĩa mọi store lập tức ghi xuống RAM: dữ liệu mới có thể được chuyển trực tiếp giữa cache hoặc qua một điểm phối hợp trong hệ thống.

Giao thức thật có thể dùng snooping hoặc directory, nhiều trạng thái như `E`/`O`, và trạng thái tạm khi yêu cầu đang xử lý. Chi tiết khác nhau, nhưng quyền đọc/ghi và việc làm cho bản sao cũ không còn được dùng vẫn là ý chính. Xem bài [Cache coherence giữa nhiều lõi](/vi/notes/operating-system/cpu-cache-coherence-multiprocessor/) để nối invariant này với coherence và memory consistency.

## Vì sao hai biến riêng vẫn làm cache line chạy qua lại?

Giả sử `worker_a_count` và `worker_b_count` là hai biến độc lập, nhưng cùng nằm trên line `L`:

- Core 0 liên tục tăng `worker_a_count`.
- Core 1 liên tục tăng `worker_b_count`.
- Mỗi core đều cần quyền ghi lên **cả line**. Khi core 0 lấy quyền, bản line ở core 1 có thể bị vô hiệu hóa; khi core 1 ghi tiếp, line lại phải chuyển quyền.

Hai thread không truy cập cùng biến, nên đây không tự động là data race. Tuy vậy, chúng tạo traffic coherence như thể đang tranh chấp một khối dữ liệu chung. Đây là **false sharing**: chia sẻ ở mức cache line dù không có chia sẻ logic giữa các biến.

Phân biệt với **true sharing**: nếu cả hai core cập nhật cùng một counter, bản thân dữ liệu logic đã được chia sẻ. Tách hai biến ra hai line có thể chữa false sharing; nó không làm một counter toàn cục hết tranh chấp. Với counter toàn cục, atomic hoặc lock vẫn cần thiết để bảo đảm tính đúng, còn sharding theo core/thread có thể giảm điểm nóng rồi gộp kết quả.

False sharing làm giảm hiệu năng khi các điều kiện cùng xuất hiện: dữ liệu nằm trên cùng line, nhiều core truy cập đồng thời, và ít nhất một truy cập là ghi. Chỉ thấy hai trường gần nhau trong struct chưa đủ để kết luận chương trình bị chậm.

## Tìm và giảm false sharing

Trước tiên hãy đo một workload đại diện. Trên Linux, `perf c2c` giúp tìm line có nhiều truy cập truyền cache-to-cache; tài liệu kernel hướng dẫn ghi lại và xem báo cáo. `pahole` có thể cho thấy offset và cách các trường được bố trí trong struct. Kết quả cần được đọc cùng stack trace, loại workload và layout thật của binary.

Nếu đã xác nhận một line nóng do các biến độc lập, có thể:

- đặt các trường được ghi đồng thời vào các vùng hoặc line tách biệt;
- dùng padding/alignment phù hợp với nền tảng;
- giữ counter cục bộ theo thread/core rồi cộng gộp theo lô.

Các cách này đánh đổi bộ nhớ và cache footprint; cấu trúc lớn hơn có thể làm tăng số line cần nạp, TLB pressure, hoặc tạo false sharing ở vị trí mới. Vì vậy hãy đo trước và sau trên đúng workload. Atomic không loại bỏ traffic coherence: một atomic vẫn cần giao thức cấp quyền cho line chứa nó.

## Phần cứng cũng có thể giảm false sharing

Padding và tách field là biện pháp ở phần mềm. Ở mức phần cứng, tài liệu kiến trúc phân tích **sub-block coherence**: một cache block được chia thành các vùng nhỏ hơn, mỗi vùng có state quyền riêng. Hai core sửa các vùng khác nhau trong cùng block khi đó có thể ít làm mất quyền của nhau hơn; đổi lại, bộ xử lý phải lưu thêm state và xử lý protocol phức tạp hơn.

Một hướng khác là dự đoán rằng một invalidation chỉ xảy ra do false sharing rồi cho phép core dùng tạm dữ liệu đã có trong lúc chờ quyền. Nếu dự đoán đúng, cách này có thể che latency, nhưng không làm giảm traffic coherence trên interconnect; dự đoán sai còn cần cơ chế khôi phục. Đây là các lựa chọn thiết kế phần cứng được phân tích trong tài liệu nền, không phải tính năng mà chương trình có thể tự bật trên CPU bất kỳ.

## Coherence không phải memory ordering

Coherence giải quyết việc phối hợp các bản sao của cùng địa chỉ hoặc line. Memory consistency/ordering quy định thứ tự các thao tác ở những địa chỉ khác nhau được phép quan sát như thế nào. Một line coherent không tự biến nhiều lần ghi thành thao tác publish nguyên tử, cũng không bảo đảm mọi core thấy chúng theo thứ tự mong muốn.

Nếu cần producer công bố dữ liệu cho consumer, phải dùng synchronization có semantics phù hợp — chẳng hạn lock hoặc cặp release/acquire đúng cách. Coherence không thay thế luật của memory model; xem bài [Acquire/release và happens-before](/vi/notes/operating-system/memory-ordering-acquire-release/).

## Tự kiểm tra bằng tình huống mới

Hai worker ghi vào hai trường độc lập trong cùng một line. Sau đó ta căn chỉnh mỗi trường để chúng nằm ở line khác nhau. Điều gì có thể thay đổi, và điều gì không được suy ra?

**Lời giải:** Nếu false sharing là nguyên nhân, mỗi core ít phải giành quyền trên line do core kia sửa, nên cache-to-cache transfer có thể giảm. Phép tách này không bảo đảm tốc độ tăng: workload có thể bị giới hạn bởi nguyên nhân khác, footprint tăng, hoặc layout mới tạo điểm nóng khác. Nó cũng không làm thao tác trên một biến chung trở nên an toàn; correctness vẫn cần atomic/lock phù hợp. Đo lại cùng workload để kiểm tra giả thuyết.

## Nguồn và phạm vi

*A Primer on Memory Consistency and Cache Coherence*, second edition, §§2.4.1–2.4.2 trình bày SWMR, data-value invariant và độ hạt coherence; §9.2.2 phân tích hai hướng giảm false sharing ở phần cứng. Giao thức MSI trong bài là mô hình ba state để theo dõi quyền sở hữu, không được gán cho một CPU cụ thể. Tài liệu Linux được dùng cho quy trình thực tế với `perf c2c`/`pahole` và các lựa chọn sửa layout; cache-line size cùng kết quả đo phải lấy từ nền tảng đang chạy.

## Đọc tiếp

- [Cache coherence giữa nhiều lõi](/vi/notes/operating-system/cpu-cache-coherence-multiprocessor/): invariant coherence và khác biệt với consistency.
- [Acquire/release và happens-before](/vi/notes/operating-system/memory-ordering-acquire-release/): publish dữ liệu giữa thread.
- [Linux kernel: False Sharing](https://docs.kernel.org/kernel-hacking/false-sharing.html): điều kiện gây false sharing và công cụ `perf c2c`.
- [A Primer on Memory Consistency and Cache Coherence](https://pages.cs.wisc.edu/~markhill/papers/primer2020_2nd_edition.pdf), các phần Coherence Basics, Coherence Protocols và Snooping Coherence Protocols.

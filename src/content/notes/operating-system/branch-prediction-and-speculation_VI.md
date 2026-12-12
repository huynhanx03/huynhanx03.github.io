---
title: "Dự đoán nhánh và speculative execution"
category: "Operating System"
tags: ["cpu", "branch prediction", "speculation", "security"]
description: "Theo dõi cách CPU dự đoán đường đi, khôi phục sau dự đoán sai và giới hạn bảo mật của suy đoán."
updated: 2026-10-29
translationKey: "operating-system/branch-prediction-and-speculation"
---

Một lệnh rẽ nhánh có thể quyết định những lệnh tiếp theo cần chạy, nhưng điều kiện của nó đôi khi chưa sẵn sàng ngay. Nếu CPU dừng lại đợi, pipeline có thể để trống. Nếu CPU dự đoán đường đi và làm trước, nó giữ được việc trong pipeline khi dự đoán đúng. Đó là lý do có **branch prediction** và **speculative execution**.

## Predictor dự đoán điều gì?

Với nhánh có điều kiện, CPU cần dự đoán hướng: tiếp tục theo dòng lệnh hay nhảy tới nhánh. Với nhánh gián tiếp, CPU còn cần dự đoán địa chỉ đích. Predictor có thể dùng lịch sử gần đây của nhánh, lịch sử của các nhánh trước đó, hoặc cấu trúc chuyên theo dõi target và địa chỉ trả về. Thiết kế cụ thể phụ thuộc CPU và không phải hợp đồng mà chương trình có thể dựa vào.

Một vòng lặp có cùng điều kiện qua nhiều lượt thường dễ dự đoán hơn một nhánh phụ thuộc vào dữ liệu ngẫu nhiên. Tuy nhiên, hành vi có thể đổi khi dữ liệu hoặc luồng thực thi đổi. “Branch thường taken” không có nghĩa mọi lần đều taken; predictor học mẫu, không biết trước kết quả chương trình.

**Static prediction** chọn hướng mà không cần học lịch sử chạy của chính nhánh đó; một heuristic trong mô hình giảng dạy là đoán nhánh lùi sẽ taken (thường là cạnh quay lại vòng lặp), còn nhánh tiến sẽ not taken. Quy tắc này có thể hữu ích nhưng vẫn đoán sai khi dữ liệu làm vòng lặp thoát hoặc luồng điều khiển khác dự kiến. **Dynamic prediction** điều chỉnh ước lượng từ các lần chạy. CPU thật có thể kết hợp nhiều tín hiệu; heuristic nhánh lùi/nhánh tiến không phải quy tắc kiến trúc mà chương trình được phép dựa vào.

### Đoán hướng và tìm đích là hai việc khác nhau

Khi gặp một nhánh, front end cần trả lời hai câu hỏi: nhánh có **taken** không, và nếu taken thì lệnh kế tiếp nằm ở **địa chỉ nào**? Bảng lịch sử nhánh (**BHT**, branch history table) giúp dự đoán hướng dựa trên kết quả trước đó. Bộ đệm đích nhánh (**BTB**, branch target buffer) có thể cung cấp sớm địa chỉ đích của nhánh đã gặp trước đây. Tên gọi và cách ghép các cấu trúc này thay đổi theo CPU.

Vì hai câu hỏi tách biệt, “đoán taken” chưa chắc đã đủ để fetch đích ngay: BTB có thể không có đích dùng được, hoặc nhánh gián tiếp còn cần dự đoán địa chỉ phụ thuộc giá trị runtime. Một BTB miss không tự nó chứng minh hướng nhánh bị đoán sai; front end có thể phải chờ decode hoặc tính đích trước khi tiếp tục.

### Đoán đúng đường vẫn cần lấy được instruction

Dự đoán nhánh giải quyết câu hỏi **PC kế tiếp nên trỏ tới đâu**. Instruction cache giải quyết câu hỏi khác: **các byte của instruction ở địa chỉ đó đã sẵn sàng chưa**. Nếu predictor chọn đúng đích nhưng instruction cache bị miss, front end vẫn phải chờ dữ liệu đi từ tầng cache thấp hơn hoặc bộ nhớ. Nếu cache có sẵn byte nhưng predictor chọn nhầm đường, CPU vẫn có thể phải bỏ các instruction vừa lấy và fetch lại.

Theo một trace đơn giản: nhánh `B` được dự đoán tới `Q`, nên front end yêu cầu instruction ở `Q`. Cache hit giúp trả byte nhanh hơn; cache miss làm chậm việc cung cấp byte dù dự đoán `Q` là đúng. Sau đó, khi điều kiện nhánh được tính xong, nếu đích thật là `P`, CPU loại bỏ công việc trên đường `Q` và chuyển sang fetch `P`. Hai chi phí có thể xuất hiện cùng nhau nhưng không phải một lỗi: **branch miss** là chọn sai hướng/đích; **instruction-cache miss** là thiếu byte ở một địa chỉ cần đọc.

Nếu trang chứa instruction chưa nằm trong bộ nhớ vật lý, còn có thể phát sinh page fault; khi ấy kernel xử lý việc đưa trang vào theo backing tương ứng. Đây là tầng khác với cache miss thông thường. Vì vậy, branch prediction không làm instruction có sẵn trong cache, còn instruction cache không quyết định nhánh sẽ đi đâu. Cấu trúc cache cụ thể và thời gian chờ phụ thuộc vi kiến trúc và trạng thái bộ nhớ; không suy ra một mức penalty cố định từ mô hình này. Xem thêm [cache và phân cấp bộ nhớ](/vi/notes/operating-system/cache-memory-hierarchy/) và [ánh xạ file, page fault](/vi/notes/operating-system/virtual-memory-mmap-and-file-mapping/).

### Theo dõi một predictor một bit

Đây là mô hình học tập nhỏ: predictor nhớ kết quả gần nhất của cùng một nhánh. Với vòng lặp có kết quả `T, T, T, N` (ba lần lặp rồi thoát), giả sử trạng thái ban đầu là `N`:

| Lần gặp | Đã nhớ trước đó | Dự đoán | Kết quả thật | Sau lần này |
| ---: | --- | --- | --- | --- |
| 1 | N | N | T | T — sai |
| 2 | T | T | T | T — đúng |
| 3 | T | T | T | T — đúng |
| 4 | T | T | N | N — sai |

Mô hình này sai hai trong bốn lần: lần đầu vì chưa học mẫu vòng lặp, lần cuối vì lệnh thoát trái với ba lần trước. Nếu vòng lặp chạy lại ngay, predictor còn đang nhớ `N` nên lần `T` đầu tiên lại sai. Một mô hình giảng dạy phổ biến dùng bộ đếm bão hòa hai bit để một kết quả lẻ không lập tức đảo hướng dự đoán; predictor thật có thể dùng nhiều nguồn lịch sử và tổ chức phức tạp hơn. Bảng trên minh họa cách cập nhật trạng thái, không phải mô tả predictor cụ thể của mọi CPU.

Nếu cùng chuỗi này là một nhánh lùi và ta dùng heuristic static “nhánh lùi taken”, mô hình ấy đoán đúng ba lần lặp rồi sai một lần ở lối thoát. Trong ví dụ cụ thể, nó ít sai hơn predictor một bit khởi đầu bằng `N`; điều đó không chứng minh static prediction luôn tốt hơn. Hai kết quả dùng trạng thái khởi đầu và lượng thông tin khác nhau, còn workload khác có thể đảo ngược kết quả.

## Khi dự đoán sai, CPU khôi phục ra sao?

Giả sử CPU gặp nhánh B nhưng toán hạng để tính điều kiện chưa về. CPU đoán rằng chương trình sẽ đi theo đường P, rồi fetch và thực thi một số lệnh sau B. Khi điều kiện cuối cùng cho thấy đích đúng là Q, CPU loại bỏ kết quả đầu cơ chưa được commit, đặt lại luồng lệnh và tiếp tục từ Q.

Kết quả kiến trúc phải giống như CPU đã chạy đúng luồng chương trình. Vì vậy, instruction retirement thường giữ trạng thái nhìn thấy được theo thứ tự chương trình, dù phần cứng có thể thực thi nhiều lệnh trẻ hơn trước khi lệnh già hoàn tất. Một dự đoán sai gây mất thời gian khôi phục và nạp lại; số chu kỳ cụ thể phụ thuộc nhánh được giải quyết ở đâu, độ trễ front end, tài nguyên đang bận và microarchitecture.

Trong mô hình đơn giản có penalty cố định `P` chu kỳ cho mỗi lần chuyển hướng và không chồng lấp phần mất mát, `m` lần dự đoán sai thêm xấp xỉ `m×P` chu kỳ. CPU thật có thể chồng lấp hoặc che khuất một phần chi phí, nên công thức này chỉ giúp đọc mô hình; không dùng nó như số đo cho một vi xử lý cụ thể.

## Dự đoán sai ảnh hưởng hiệu năng thế nào?

Một nhánh khó đoán có thể làm CPU bỏ nhiều công việc đầu cơ rồi nạp lại lệnh. Nhưng xóa nhánh bằng phép toán không điều kiện chưa chắc nhanh hơn: cách đó có thể tính cả hai nhánh, tăng số instruction và tạo thêm truy cập bộ nhớ. Compiler cũng có thể biến đổi vòng lặp hoặc nhánh theo profile, nên tối ưu phải đo trên workload thật.

Khi profiling, xem tỷ lệ branch miss cùng cycles, instructions và cache misses. Một tỷ lệ miss cao chưa tự chứng minh predictor là nút thắt: nhánh có thể ít xuất hiện, hoặc thời gian mất do memory và dependency lớn hơn. So sánh phiên bản với dữ liệu đại diện, cùng compiler và điều kiện chạy.

## Suy đoán và bảo mật

Rollback khôi phục trạng thái kiến trúc, nhưng không nhất thiết xóa mọi dấu vết vi kiến trúc. Một lệnh trên đường suy đoán có thể làm thay đổi cache hoặc predictor; kẻ tấn công đo thời gian truy cập để suy ra thông tin. Các họ tấn công transient-execution khai thác sự khác nhau này.

Ranh giới bảo mật cần xét cách predictor được chia sẻ giữa thread, process và VM, cùng khả năng của CPU, microcode, OS và compiler. Cơ chế cô lập như predictor controls, fence hoặc compiler transformations có điều kiện cụ thể; không nên tự chèn barrier tùy tiện hay giả định một mẹo áp dụng cho mọi CPU. Dùng hướng dẫn bảo mật hiện hành của nhà cung cấp CPU và hệ điều hành đang triển khai.

## Tự kiểm tra

**Predictor biết chắc nhánh sẽ đi đâu không?** Không. Nó dự đoán từ mẫu; chương trình vẫn phải tính điều kiện thật.

**CPU đoán sai có thể để kết quả sai nhìn thấy như trạng thái chương trình không?** Không. Kết quả chưa commit bị loại bỏ, nhưng dấu vết cache/predictor có thể còn.

**BHT dự đoán taken nhưng BTB không có địa chỉ đích thì có phải đã đoán sai hướng không?** Chưa chắc. Hướng có thể đúng nhưng front end vẫn thiếu đích để fetch ngay.

**Xóa mọi nhánh bằng code branchless có luôn nhanh hơn không?** Không. Có thể phải tính thêm hoặc đọc thêm dữ liệu; hãy đo với workload thật.

## Nguồn đối chiếu

- [Intel 64 and IA-32 Architectures Optimization](https://www.intel.com/content/www/us/en/developer/articles/technical/intel64-and-ia-32-architectures-optimization.html): tối ưu nhánh và dữ liệu hiệu năng theo từng CPU.
- [Intel: Hardware Features and Behaviors Related to Speculative Execution](https://www.intel.com/content/www/us/en/developer/articles/technical/software-security-guidance/technical-documentation/hardware-behavior-related-to-speculative-execution.html): hành vi predictor và các điều kiện cô lập suy đoán trên phần cứng Intel.
- [Arm A-Profile Architecture Developments 2026](https://developer.arm.com/community/arm-community-blogs/b/architectures-and-processors-blog/posts/arm-a-profile-architecture-developments-2026): kiểm tra an toàn bộ nhớ và quan hệ của chúng với nhánh trên A-profile mới.
- *Inside the Machine*, Chapter 5, printed pp. 85–87: branch-history prediction, target lookup, static versus dynamic prediction, and recovery after a wrong guess. The one-bit loop table above is a constructed teaching trace, not the book's Pentium predictor.
- *Inside the Machine*, Chapter 4, printed pp. 77–78: control hazards, branch-resolution delay, and instruction-fetch latency. The book's hard-disk example is historical context, not a description of the normal instruction-fetch path in a current CPU.
- Xem thêm [superscalar, out-of-order execution](/vi/notes/operating-system/superscalar-out-of-order-execution/).

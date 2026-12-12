---
title: "Memory: không gian địa chỉ của một tiến trình"
category: "Operating System"
tags: ["memory", "address space", "operating system"]
description: "Hiểu vì sao mỗi tiến trình có thể thấy một vùng địa chỉ riêng và kernel biến địa chỉ đó thành truy cập an toàn."
updated: 2026-10-30
sources:
  - title: "Operating Systems: Three Easy Pieces, official site and Chapter 13"
    url: "https://pages.cs.wisc.edu/~remzi/OSTEP/"
  - title: "Linux man-pages: mmap(2)"
    url: "https://man7.org/linux/man-pages/man2/mmap.2.html"
  - title: "seL4 White Paper"
    url: "https://sel4.systems/About/whitepaper.html"
  - title: "seL4 FAQ"
    url: "https://sel4.net/About/FAQ.html"
translationKey: "operating-system/memory-address-space"
---

Trong mô hình bộ nhớ ảo của hệ điều hành, mọi địa chỉ bộ nhớ do chương trình user tạo ra đều là **địa chỉ ảo**; chương trình không trực tiếp chọn vị trí RAM vật lý. Nó vẫn có cảm giác mình sở hữu một vùng nhớ riêng: mã lệnh ở một nơi, dữ liệu toàn cục ở nơi khác, stack cho lời gọi hàm và heap cho dữ liệu cấp phát động. Nhưng RAM là tài nguyên hữu hạn được nhiều tiến trình cùng chia sẻ. Làm sao hai chương trình cùng dùng địa chỉ `0x1000` mà không ghi đè lên nhau?

Câu trả lời là **không gian địa chỉ ảo**. Mỗi tiến trình làm việc với một không gian địa chỉ do hệ điều hành và phần cứng quản lý. Địa chỉ mà lệnh của chương trình tạo ra không nhất thiết là vị trí vật lý trên RAM.

## Địa chỉ ảo và địa chỉ vật lý

- **Địa chỉ ảo (virtual address):** địa chỉ mà tiến trình sử dụng.
- **Địa chỉ vật lý (physical address):** vị trí trong hệ thống bộ nhớ vật lý.
- **MMU:** đơn vị phần cứng dịch địa chỉ theo cấu hình bảng trang hiện hành.

Khi tiến trình chạy, CPU tạo địa chỉ ảo. Kernel đã thiết lập các page table cho address space hiện hành; MMU thường kiểm tra TLB trước để dùng lại các bản dịch gần đây. Nếu TLB miss, một số kiến trúc tự đi qua page table bằng phần cứng, còn kiến trúc khác cần kernel xử lý lần dịch. Khi có ánh xạ hợp lệ và quyền phù hợp, truy cập tiếp tục tới vùng vật lý tương ứng. Nếu địa chỉ chưa được ánh xạ hoặc quyền không cho phép thao tác đó, CPU phát sinh page fault/exception để kernel quyết định nạp trang, bổ sung mapping hay báo lỗi. Kernel không cần tham gia lại ở mỗi lần truy cập có translation hit trong TLB.

```text
CPU tạo địa chỉ ảo
        ↓
       MMU ── tra bảng ánh xạ
        ↓                   ↘ không hợp lệ / chưa hiện diện
RAM vật lý                    trap vào kernel
```

Tiến trình A và B có thể cùng có địa chỉ ảo `0x1000`, nhưng bảng ánh xạ của chúng trỏ tới các trang vật lý khác nhau. Việc dịch này cũng cho phép hệ điều hành chuyển vị trí vật lý của một trang mà chương trình không cần thay mọi con trỏ trong code.

Ví dụ, bảng của A có thể ánh xạ `0x1000` tới frame 42, còn bảng của B ánh xạ cùng địa chỉ đó tới frame 91. Khi CPU chạy A, MMU dùng bảng của A; khi chạy B, MMU dùng bảng của B. Vì vậy, hai chương trình dùng cùng một địa chỉ ảo nhưng mỗi chương trình vẫn truy cập vùng RAM riêng.

## Cùng một số pointer có thể chỉ hai byte khác nhau

Cụ thể hóa ví dụ bằng page 4 KiB và byte ở địa chỉ ảo `0x1007`. VPN là 1, offset là 7. Giả sử A có ánh xạ VPN 1→frame 42, B có VPN 1→frame 91; cả hai được phép đọc/ghi và các page đều resident. Khi A ghi 99, byte thay đổi nằm tại địa chỉ vật lý `42 × 4096 + 7 = 172039`. B đọc cùng số pointer `0x1007` lại truy cập `91 × 4096 + 7 = 372743`, nên không tự thấy 99 của A. Việc hai chương trình in ra cùng số pointer không chứng minh chúng chia sẻ dữ liệu.

Đổi một điều kiện: kernel chủ ý ánh xạ VPN 1 của B tới frame 42 như A. Lúc này chúng chia sẻ byte vật lý ấy; quyền của từng ánh xạ vẫn quyết định ai được ghi. Nếu B chỉ có quyền đọc, nó đọc được dữ liệu dùng chung nhưng lệnh ghi phải bị chặn. Chia sẻ có kiểm soát là một lựa chọn của mapping, không phải cách ly đã tự biến mất vì hai pointer giống nhau. Với các luồng thực thi đồng thời, chia sẻ còn cần protocol đồng bộ; mapping chung không tự sắp thứ tự các lần đọc/ghi.

Một tiến trình không tự cài ánh xạ tới bất cứ frame nào nó đoán được. Kernel quản lý mapping và trạng thái dịch cần thiết; user mode phải chịu kiểm tra của phần cứng. Chính ranh giới đặc quyền này giúp biến “không gian riêng” thành bảo vệ thực sự, thay vì quy ước các chương trình hứa không đụng vào nhau.

**Thử chuyển byte:** Giữ hai mapping độc lập ban đầu, A ghi `0x1FFF`, B đọc `0x1FFF`. Chúng có gặp cùng byte không? **Không:** cả hai có VPN 1 và offset 4095, nhưng A dùng frame 42 còn B dùng frame 91. Offset giống nhau chỉ nói vị trí trong page; cần cùng frame và offset mới xác định cùng byte vật lý trong mô hình này.

## Một không gian địa chỉ điển hình

Sơ đồ khái niệm thường đặt vùng mã chương trình, dữ liệu toàn cục, heap và stack ở các vùng khác nhau. Vị trí, hướng tăng và số vùng cụ thể tùy kiến trúc, hệ điều hành, định dạng chương trình và cơ chế bảo mật. Không nên coi sơ đồ trong sách là bản đồ cố định của mọi tiến trình Linux.

**Text/code** thường chứa lệnh và có thể được ánh xạ chỉ đọc, chia sẻ giữa nhiều tiến trình chạy cùng chương trình. **Data** giữ biến toàn cục đã khởi tạo; **BSS** dành cho biến toàn cục bằng không theo quy ước định dạng thực thi. **Heap** phục vụ cấp phát có vòng đời động theo allocator. **Stack** lưu trạng thái lời gọi hàm theo quy ước runtime/ABI.

Heap và stack không phải hai vùng duy nhất; thư viện chia sẻ, memory mapping, vùng thread, bộ đệm runtime và ánh xạ file cũng có thể xuất hiện. Các vùng ảo có thể chưa chiếm RAM vật lý ngay khi được dành chỗ.

Trên các Linux ABI phổ biến, null pointer được biểu diễn bằng địa chỉ 0. Với `mmap()` để kernel tự chọn địa chỉ, Linux không đặt mapping tại 0 và tuân theo ngưỡng `mmap_min_addr` đã cấu hình; vì vậy dereference null thường gây fault. Cách này giúp lộ bug nhưng không thay thế việc kiểm tra pointer; yêu cầu địa chỉ cố định hoặc nền tảng khác có thể cho hành vi khác.

## Từ RAM vật lý chung đến address space riêng

Các hình 13.1–13.3 của OSTEP cho thấy address space giải quyết một vấn đề hình thành như thế nào. Ở mô hình ban đầu, RAM chứa OS ở vùng thấp và một chương trình ở phần còn lại; chương trình dùng địa chỉ vật lý trực tiếp, nên hệ thống chỉ dễ vận hành khi gần như chỉ có một chương trình cần quản lý.

Khi nhiều chương trình cùng nằm trong RAM, cách chia vùng trở nên phức tạp hơn. Hình 13.2 minh họa 512 KiB RAM: OS chiếm 0–64 KiB, C ở 128–192 KiB, B ở 192–256 KiB, A ở 320–384 KiB; các khoảng còn lại đang trống. CPU có thể chạy A trong khi B và C chờ. RAM vì vậy chứa đồng thời nhiều process, nhưng chúng vẫn đang được đặt ở những vùng vật lý khác nhau; hệ điều hành cần ngăn một process đọc hoặc ghi nhầm vùng của process khác.

Hình 13.3 đổi góc nhìn: thay vì mô tả toàn bộ RAM, nó vẽ address space 16 KiB mà một chương trình tưởng mình có. Ví dụ đặt code ở 0–1 KiB, heap ở 1–2 KiB, khoảng trống đến 15 KiB, rồi stack ở 15–16 KiB. Đây là bố cục ảo đơn giản để chương trình dễ dùng, không phải lời hứa rằng các byte đó nằm liên tiếp trong RAM. Kernel và phần cứng sẽ ánh xạ vùng ảo tới nơi lưu trữ vật lý; các chi tiết đó được học ở những phần sau.

Ba hình biểu diễn ba cấp độ khác nhau: RAM của một máy chạy một chương trình, RAM được chia cho nhiều chương trình, và góc nhìn địa chỉ riêng của một chương trình. Đừng đọc hai sơ đồ đầu như thể chúng đã có page table hay mapping ảo hiện đại.

## Ba mục tiêu của hệ thống bộ nhớ ảo

OSTEP gom mục tiêu của virtual memory thành ba ý:

- **Trong suốt (transparency):** chương trình làm việc như thể có một vùng địa chỉ riêng, lớn và liên tục; hệ điều hành cùng phần cứng lo việc nhiều process dùng chung RAM.
- **Hiệu quả (efficiency):** translation không nên làm mọi lệnh chậm đi quá nhiều, và page table/TLB cùng metadata không nên chiếm quá nhiều bộ nhớ. TLB là một cách giảm chi phí tra mapping thường xuyên.
- **Bảo vệ (protection):** một process không được đọc, ghi hay thực thi tùy tiện vùng của process khác hoặc của kernel.

Ba mục tiêu phải cùng tồn tại. Mapping riêng tạo cách ly; chia sẻ cần được cấp quyền rõ; translation hiệu quả phải giữ nguyên các giới hạn bảo vệ. “Trong suốt” không có nghĩa chương trình không thể quan sát mọi đặc tính của bộ nhớ: latency, page fault và giới hạn tài nguyên vẫn có thể lộ ra trong hiệu năng.

## Vì sao không dùng địa chỉ vật lý trực tiếp?

Nếu mọi chương trình tự chọn địa chỉ vật lý, hệ điều hành khó cách ly dữ liệu và nạp nhiều chương trình cùng lúc. Ánh xạ ảo cho phép:

- **Cách ly:** tiến trình không tự do đọc/ghi vùng của tiến trình khác.
- **Tái định vị:** chương trình có thể được nạp ở trang vật lý khác mà vẫn dùng địa chỉ ảo quen thuộc.
- **Chia sẻ có kiểm soát:** nhiều tiến trình có thể ánh xạ cùng vùng vật lý, chẳng hạn thư viện chỉ đọc hoặc vùng shared memory.
- **Bảo vệ theo quyền:** một trang có thể được đánh dấu đọc, ghi hoặc thực thi theo chính sách kiến trúc.
- **Nạp theo nhu cầu:** chỉ một phần dữ liệu cần thiết phải ở RAM tại một thời điểm.

Các khả năng trên cần phối hợp giữa kernel, MMU, định dạng chương trình và chính sách cấp phát. Địa chỉ ảo tự nó không bảo đảm cách ly nếu kernel cấu hình sai hoặc có lỗ hổng phần cứng/phần mềm.

## Cách ly có thể mở rộng vào bên trong hệ điều hành

Không gian địa chỉ tách quyền truy cập bộ nhớ giữa các process, nhưng tự nó không chia nhỏ kernel thành nhiều miền cách ly. Nếu driver hoặc dịch vụ chạy trong cùng miền đặc quyền với kernel, một lỗi ở đó có thể ảnh hưởng rộng hơn lỗi của một ứng dụng user.

Một số thiết kế áp dụng nguyên tắc cách ly thêm một bước: giữ phần cơ chế đặc quyền nhỏ, còn nhiều driver và dịch vụ chạy ở user mode trong các thành phần có quyền riêng, rồi giao tiếp qua IPC. Đây là hướng thiết kế của microkernel. Ranh giới địa chỉ và quyền có thể giới hạn nơi một lỗi ghi được; hệ thống chỉ tiếp tục hoạt động nếu các thành phần phụ thuộc và cơ chế giám sát/phục hồi cũng được thiết kế phù hợp. Thêm ranh giới không tự sửa lỗi hay tự khởi động lại dịch vụ.

seL4 là một ví dụ hiện đại: tài liệu dự án mô tả driver chạy ở user mode và capability kiểm soát quyền truy cập tài nguyên, giao tiếp giữa các thành phần. Bằng chứng hình thức của seL4 áp dụng theo cấu hình và giả định đã được xác minh; không nên suy rộng thành “mọi microkernel đều không lỗi” hoặc “mọi ứng dụng trên microkernel đã được chứng minh đúng”.

**Nếu driver mạng ở user mode bị crash, dữ liệu kernel có chắc vẫn nguyên vẹn và mạng có tiếp tục chạy không?** Ranh giới bộ nhớ có thể ngăn driver ghi tùy tiện vào kernel qua mapping thông thường, nhưng dịch vụ mạng vẫn có thể mất. Khả năng khởi động lại driver và khôi phục thiết bị phụ thuộc vào supervisor, driver, thiết bị và trạng thái giao thức.

## Bộ nhớ ảo không có nghĩa mỗi byte đều ở RAM

Tên “virtual memory” dễ làm ta nghĩ có một bản sao đầy đủ của toàn bộ không gian tiến trình trên đĩa. Thực tế, nhiều địa chỉ có thể chưa được ánh xạ, được ánh xạ vào file, đang ở RAM, hoặc tạm thời không resident. Kernel có thể cấp một vùng địa chỉ trước rồi chỉ cấp trang vật lý khi chương trình thật sự chạm vào nó.

Nếu truy cập một địa chỉ chưa có trang resident nhưng hợp lệ, page fault cho kernel cơ hội tạo hoặc nạp nội dung. Nếu truy cập vi phạm quyền hoặc không thuộc vùng hợp lệ, tiến trình có thể bị báo lỗi như segmentation fault. Tên lỗi không có nghĩa CPU nhất thiết dùng segmentation để dịch địa chỉ.

## Tóm tắt

- Tiến trình tạo địa chỉ ảo; MMU dịch nó qua bảng ánh xạ sang địa chỉ vật lý.
- Không gian địa chỉ giúp cách ly, tái định vị, chia sẻ có kiểm soát và đặt quyền.
- Các vùng code, data, heap, stack là mô hình hữu ích nhưng không phải toàn bộ bản đồ của tiến trình.
- Một vùng địa chỉ ảo không đồng nghĩa mọi trang đã chiếm RAM.
- Page fault là sự kiện kernel xử lý; nguyên nhân có thể hợp lệ hoặc là lỗi truy cập.

## Tự kiểm tra

**Hai tiến trình dùng cùng địa chỉ ảo thì có chắc ghi cùng byte RAM không?** Không. Mỗi tiến trình có thể có bảng ánh xạ khác nhau.

**Cấp phát địa chỉ ảo đồng nghĩa đã cấp đủ RAM vật lý chưa?** Không nhất thiết; trang có thể chỉ được cấp khi chạm tới hoặc được hỗ trợ bởi file.

**Segmentation fault chứng minh CPU đang dùng segmentation để dịch địa chỉ?** Không. Đây là tên lỗi phổ biến khi truy cập bộ nhớ không hợp lệ.

**Dereference null pointer luôn cho cùng kết quả ở mọi ngôn ngữ và OS?** Không. Cách biểu diễn pointer, quy tắc mapping và cách báo fault phụ thuộc ABI và nền tảng.

## Nguồn đối chiếu

Trong bản OSTEP PDF có trong thư viện sách, Chương 12, PDF pp. 130–131, là đối thoại mở đầu về memory virtualization; Chương 13, PDF pp. 132–138 (trang nội bộ 1–7), trình bày các hình về RAM, address space, cùng ba mục tiêu transparency, efficiency và protection. Bản online OSTEP v1.10 đăng riêng [Chapter 13: The Abstraction: Address Spaces](https://pages.cs.wisc.edu/~remzi/OSTEP/vm-intro.pdf); trang và số trang online không trùng hoàn toàn với bản PDF trong thư viện. Linux [`mmap(2)`](https://man7.org/linux/man-pages/man2/mmap.2.html) mô tả mapping do kernel chọn, gợi ý địa chỉ và ranh giới `mmap_min_addr`. Tài liệu dự án [seL4](https://sel4.systems/About/whitepaper.html) và [FAQ về driver](https://sel4.net/About/FAQ.html) là ví dụ về capability, giao tiếp có kiểm soát và driver user mode; tuyên bố verification phụ thuộc cấu hình/giả định. Các ví dụ số thêm ở đây là mô hình giảng dạy để suy luận, chưa được chạy hay đo trên phần cứng.

## Đọc tiếp

Tiếp theo: [Paging và page table](/vi/notes/operating-system/paging-page-tables/), cơ chế phổ biến để ánh xạ không gian địa chỉ.

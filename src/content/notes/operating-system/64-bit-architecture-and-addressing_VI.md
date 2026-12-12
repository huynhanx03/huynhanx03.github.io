---
title: "Kiến trúc 64-bit: register, địa chỉ và giới hạn bộ nhớ"
category: "Operating System"
tags: ["computer architecture", "64-bit", "memory", "abi"]
description: "Tách độ rộng số nguyên, địa chỉ ảo, địa chỉ vật lý và ABI để hiểu 64-bit thật sự thay đổi điều gì."
updated: 2026-10-29
translationKey: "operating-system/64-bit-architecture-and-addressing"
---

Khi nghe “CPU 64-bit”, ta thường hình dung mọi con số và địa chỉ đều dài đúng 64 bit. Thực tế, nhãn này gộp nhiều thuộc tính: ISA hỗ trợ phép toán rộng đến đâu, register có kích thước nào, phần cứng dịch bao nhiêu bit địa chỉ, và ABI biểu diễn kiểu dữ liệu ra sao. Tách chúng ra giúp ta hiểu đúng giới hạn bộ nhớ và tránh suy luận sai về hiệu năng.

## Bốn câu hỏi khác nhau

| Câu hỏi | Nó mô tả điều gì? | Giới hạn đến từ đâu? |
| --- | --- | --- |
| Phép toán số nguyên rộng bao nhiêu? | Độ rộng toán hạng và register tổng quát | ISA và chế độ thực thi |
| Tiến trình đặt tên được bao nhiêu địa chỉ ảo? | Không gian địa chỉ mà chương trình nhìn thấy | ISA, CPU, OS và cấu hình tiến trình |
| Máy ánh xạ được bao nhiêu RAM? | Không gian địa chỉ vật lý | CPU và nền tảng |
| Con trỏ chiếm bao nhiêu byte? | Cách kiểu dữ liệu được biểu diễn | ABI và data model |

Với số nguyên không dấu n bit, có 2^n mẫu từ 0 đến 2^n − 1. Số nguyên có dấu theo bù hai thường có miền từ −2^(n−1) đến 2^(n−1) − 1. Nhưng kiểu int của ngôn ngữ không tự đổi kích thước chỉ vì CPU có register 64 bit; compiler và ABI định nghĩa kích thước thực tế.

Chẳng hạn, số không dấu 32-bit lớn nhất là `2^32−1`, tức khoảng 4,29 tỷ; số 64-bit lớn nhất là `2^64−1`, lớn hơn rất nhiều. Nếu một chương trình cần biểu diễn offset 5 GiB bằng biến không dấu 32-bit, kiểu đó không chứa được giá trị này. Dùng số nguyên 64-bit mở rộng miền tính toán, nhưng không tự cấp thêm RAM hay bảo đảm filesystem hỗ trợ file lớn như vậy.

## Địa chỉ ảo không phải địa chỉ RAM

Ứng dụng thông thường đọc và ghi bằng **địa chỉ ảo**. MMU dùng page table do hệ điều hành thiết lập để ánh xạ địa chỉ đó tới **địa chỉ vật lý**. Hai tiến trình có thể dùng cùng địa chỉ ảo, chẳng hạn 0x400000, nhưng ánh xạ đến hai trang RAM khác nhau. Đây là nền tảng của cách ly bộ nhớ giữa tiến trình.

Register 64 bit không buộc CPU phải triển khai 2^64 địa chỉ ảo hay địa chỉ vật lý. Trên x86-64, địa chỉ tuyến tính hợp lệ phải tuân theo quy tắc canonical address. CPU có thể dùng paging bốn hoặc năm tầng; số bit địa chỉ được dịch phụ thuộc khả năng phần cứng và chế độ paging. Địa chỉ vật lý có giới hạn riêng, không suy ra từ kích thước RAX.

PAE trên một số hệ x86 32-bit là ví dụ rõ về hai giới hạn này: phần cứng và hệ điều hành có thể dùng page table để ánh xạ các địa chỉ ảo 32-bit tới frame RAM nằm trên mốc 4 GiB. Tiến trình vẫn chỉ có cửa sổ địa chỉ ảo 32-bit; hệ điều hành có thể phân phối các frame vật lý khác nhau cho nhiều tiến trình, nhưng một con trỏ 32-bit không thể đồng thời đặt tên toàn bộ RAM lớn hơn cửa sổ ấy. PAE là một cơ chế riêng của x86, không phải cách diễn giải chung cho máy hiện đại; số bit vật lý thực tế còn tùy CPU và hỗ trợ của hệ điều hành. Bài [page table nhiều cấp](/vi/notes/operating-system/page-table-size-and-multilevel/) giải thích cấu trúc bảng dùng cho việc ánh xạ.

Khi địa chỉ không hợp lệ hoặc không được ánh xạ, truy cập có thể gây page fault. Bài [dịch địa chỉ và TLB](/vi/notes/operating-system/tlb-address-translation/) giải thích page table, quyền truy cập, TLB và cách xử lý lỗi.

## x86-64 mở rộng register, nhưng hiệu năng còn tùy cách dùng

Trong x86-64, RAX là register 64 bit; EAX, AX và AL lần lượt chọn các phần thấp 32, 16 và 8 bit. Ghi vào EAX sẽ xóa 32 bit cao của RAX; ghi vào AX hoặc AL thì giữ nguyên phần cao. Ví dụ, sau khi RAX chứa toàn bit 1, lệnh ghi 1 vào EAX khiến cả RAX bằng 1.

Trong 64-bit mode, x86-64 có 16 general-purpose register: các tên quen thuộc `RAX`–`RDI` và `R8`–`R15`. Kiến trúc cũng cho mã 64-bit dùng 16 register `XMM`; chúng giữ dữ liệu SIMD và là một phần trạng thái khác với register số nguyên. Số register nhiều hơn có thể giúp compiler giữ nhiều giá trị đang dùng trong register, giảm lần spill ra stack khi có áp lực register; kết quả còn tùy workload và cách compiler phân bổ. Độ rộng SIMD cũng là thuộc tính riêng: XMM rộng 128 bit, còn YMM/ZMM phụ thuộc extension CPU, không suy ra từ pointer 64-bit. Xem bài [register và calling convention x86-64](/vi/notes/operating-system/x86-64-registers-calling-convention/) và [SIMD, xử lý dữ liệu theo vector](/vi/notes/operating-system/simd-data-parallelism/).

## Độ rộng register không làm mọi lệnh dài gấp đôi

Một instruction có thể xử lý toán hạng 8, 16, 32 hoặc 64 bit. Trong 64-bit mode, nhiều phép toán số nguyên vẫn mặc định dùng toán hạng 32-bit; tiền tố `REX.W` yêu cầu dạng 64-bit cho những instruction hỗ trợ nó. Ví dụ, `add eax, 1` cộng vào 32 bit thấp và xóa phần cao của RAX; `add rax, 1` cộng trên toàn register. `REX.W` thêm một byte vào encoding của instruction tương ứng, nhưng instruction vẫn có độ dài biến thiên chứ không biến thành instruction cố định dài 64 bit. Một số instruction có độ rộng cố định hoặc quy tắc mặc định riêng.

Độ rộng địa chỉ là một lựa chọn khác: trong 64-bit mode, địa chỉ thường mặc định 64-bit dù toán hạng phép tính có thể là 32-bit. Vì vậy, “CPU 64-bit” không có nghĩa mọi instruction dài 64 bit hay mọi phép toán đều xử lý dữ liệu 64 bit. Độ rộng toán hạng, register và địa chỉ liên quan nhưng không đồng nhất.

## Chạy mã 32-bit trên hệ điều hành 64-bit

x86-64 có long mode với hai cách thực thi mã: 64-bit mode cho mã x86-64 và compatibility mode cho một số mã 16/32-bit. Hệ điều hành 64-bit có thể chuyển giữa các mode này theo đoạn mã đang chạy, nếu hệ điều hành và môi trường cài đặt hỗ trợ ứng dụng đó. Ứng dụng 32-bit trong compatibility mode vẫn dùng các register và địa chỉ theo môi trường 32-bit; nó không tự nhận thêm `R8`–`R15` hay toàn bộ không gian địa chỉ ảo 64-bit. Mã 64-bit cần hệ điều hành chạy long mode.

Phân biệt mode giúp giải thích vì sao một máy có CPU 64-bit vẫn có thể chạy process 32-bit, nhưng giới hạn của process ấy không biến mất chỉ vì host có RAM lớn. Chi tiết hỗ trợ ứng dụng phụ thuộc hệ điều hành, thư viện và ABI; xem bài [register và calling convention x86-64](/vi/notes/operating-system/x86-64-registers-calling-convention/).

## ABI quyết định cách chương trình nhìn kiểu dữ liệu

Trên nhiều ABI 64-bit phổ biến, con trỏ chiếm 8 byte, nhưng kích thước long khác nhau giữa các data model. LP64 dùng long 64 bit; LLP64 giữ long 32 bit nhưng dùng con trỏ 64 bit. Mã nguồn không nên giả định layout chỉ từ nhãn CPU.

Mảng gồm 1.024 con trỏ chiếm 4 KiB nếu mỗi con trỏ 4 byte, hoặc 8 KiB nếu mỗi con trỏ 8 byte, chưa tính object, alignment hay metadata. Phần tăng thêm có thể làm cấu trúc nhiều con trỏ tốn cache và băng thông hơn; tác động thực tế phụ thuộc dữ liệu và workload. Đổi lại, con trỏ rộng hơn có thể biểu diễn địa chỉ trong không gian lớn hơn. Ứng dụng không tự nhiên nhanh gấp đôi chỉ vì chạy ở chế độ 64-bit.

## Tự kiểm tra

**CPU có RAX 64 bit thì địa chỉ vật lý cũng phải rộng 64 bit không?** Không. Register, địa chỉ ảo được dịch và địa chỉ vật lý là ba giới hạn riêng.

**Hai ứng dụng có thể dùng cùng một địa chỉ ảo không?** Có. Mỗi tiến trình có page table riêng, nên địa chỉ đó có thể trỏ tới hai trang vật lý khác nhau.

**PAE cho phép một process dùng mọi byte RAM trên máy có hơn 4 GiB không?** Không. PAE có thể giúp hệ điều hành x86 32-bit dùng các frame vật lý trên 4 GiB, nhưng một process vẫn phải ánh xạ chúng vào cửa sổ địa chỉ ảo 32-bit của mình.

**Ứng dụng 32-bit chạy trên hệ điều hành 64-bit có tự dùng được register `R8` không?** Không trong compatibility mode. Ứng dụng phải chạy trong 64-bit mode để dùng đầy đủ register mở rộng của x86-64.

**Mọi kiểu long trên hệ thống 64-bit đều rộng 64 bit không?** Không. ABI chọn data model; LP64 và LLP64 là hai quy ước phổ biến nhưng khác nhau.

## Nguồn đối chiếu

- *Inside the Machine*, chương 9, “64-Bit Computing and x86-64”: nền tảng về register, địa chỉ và kiểu dữ liệu.
- [Intel 64 and IA-32 Architectures Software Developer’s Manual, Volume 1, §§3.4.1.1 và 3.6.1](https://cdrdv2.intel.com/v1/dl/getContent/671436): register tổng quát, tên register theo độ rộng và operand/address size.
- [Intel Software Developer’s Manual, Volume 3A](https://cdrdv2-public.intel.com/874249/253668-090-sdm-vol-3a.pdf): PAE paging, canonical address và paging bốn/năm tầng.
- [AMD64 Architecture Programmer’s Manual, Volume 1, §§1.1.1, 2.2.2, 3.4, 4.2.1 và 5.4.2](https://docs.amd.com/api/khub/documents/sfvvekC9mDflu6vd3R0NXA/content): register được mở rộng, quy tắc địa chỉ, kích thước toán hạng/địa chỉ, `REX.W` và register SIMD trong 64-bit mode.
- [AMD64 Architecture Programmer’s Manual, Volume 2](https://docs.amd.com/api/khub/documents/sD1_QL~h4Afq2_tvzxqqSQ/content): long mode và compatibility mode.
- [Microsoft: Physical Address Extension](https://learn.microsoft.com/en-us/windows/win32/memory/physical-address-extension): ví dụ hệ điều hành 32-bit dùng PAE mà không mở rộng không gian địa chỉ ảo của từng process.
- Xem tiếp [dịch địa chỉ và TLB](/vi/notes/operating-system/tlb-address-translation/).

---
title: "Kiến trúc CPU hiện đại: ISA, microarchitecture và hiệu năng"
category: "Operating System"
tags: ["cpu", "isa", "microarchitecture", "performance"]
description: "Phân biệt ISA với cách CPU triển khai lệnh, rồi đọc hiệu năng qua latency, throughput, song song và workload."
updated: 2026-10-30
sources:
  - title: "Inside the Machine, Chapters 8 and 12: processor back ends and SIMD"
    url: "https://nostarch.com/insidemachine"
  - title: "Intel 64 and IA-32 Architectures Optimization"
    url: "https://www.intel.com/content/www/us/en/developer/articles/technical/intel64-and-ia32-architectures-optimization.html"
  - title: "AMD Software Optimization Guide for the Zen 5 Microarchitecture"
    url: "https://docs.amd.com/v/u/en-US/58455_1.00"
  - title: "Arm A-Profile Architecture Developments 2026"
    url: "https://developer.arm.com/community/arm-community-blogs/b/architectures-and-processors-blog/posts/arm-a-profile-architecture-developments-2026"
translationKey: "operating-system/cpu-architecture-evolution"
---

Một CPU không chỉ “nhanh” hay “chậm”. Phần mềm gửi yêu cầu qua ISA; phần cứng quyết định cách thực thi; còn workload quyết định tài nguyên nào trở thành nút thắt. Hiểu ba lớp này giúp ta chọn đúng cách đọc thông số và không nhầm xung nhịp với hiệu năng thực tế.

## ISA, microarchitecture và sản phẩm

**ISA** là hợp đồng mà phần mềm dựa vào: tập lệnh, register nhìn thấy được, quy tắc truy cập bộ nhớ, exception và các yêu cầu kiến trúc khác. **Microarchitecture** là thiết kế bên trong CPU để thực hiện hợp đồng đó: pipeline, bộ dự đoán, cache, execution unit và bộ lập lịch. **Product** là một cấu hình cụ thể, chẳng hạn số lõi, dung lượng cache, giới hạn công suất và tính năng được bật.

Một chương trình được biên dịch cho ISA có thể chạy trên nhiều CPU cùng hỗ trợ ISA ấy, nhưng tốc độ không giống nhau vì microarchitecture và cấu hình khác nhau. Ngược lại, chương trình có thể không chạy dù ISA tương đồng nếu ABI, định dạng executable, hệ điều hành hoặc thư viện không khớp.

## Ví dụ trong sách: cùng bài toán, kiến trúc khác nhau

*Inside the Machine* đối chiếu G4e dùng PowerPC/AltiVec với Pentium 4 dùng x86/SSE: sách mô tả G4e theo hướng “wide and shallow”, với nhiều đơn vị thực thi độc lập, còn Pentium 4 theo hướng “narrow and deep”, dựa nhiều hơn vào pipeline sâu, clock cao và cấp dữ liệu nhanh. Đây không phải phép thử để kết luận PowerPC hay x86 luôn nhanh hơn; hai bộ xử lý thực thi ISA khác nhau và kết quả phụ thuộc workload.

Ở các chương sau, sách còn cho thấy những CPU cùng thuộc hệ x86 có thể thay đổi đáng kể datapath vector và thông lượng nội bộ qua từng microarchitecture. Các ví dụ G4e, Pentium 4 và Core thuộc một giai đoạn lịch sử cụ thể. Giá trị của chúng là cho thấy ISA không quyết định toàn bộ thiết kế; không nên dùng số pipeline, latency hay benchmark trong sách như thông số cho CPU hiện tại.

## Latency không phải throughput

**Latency** là thời gian một thao tác cần để cho ra kết quả. **Throughput** là tốc độ hệ thống có thể tiếp nhận hoặc hoàn tất nhiều thao tác khi chúng độc lập. Một phép nhân có thể mất vài chu kỳ mới ra kết quả nhưng đơn vị vẫn nhận phép nhân mới mỗi chu kỳ.

Nếu A phải đợi B, rồi B phải đợi C, tốc độ của chuỗi bị giới hạn bởi latency. Nếu có nhiều phép tính độc lập, CPU có thể chồng lấp chúng để tận dụng throughput. Vì vậy, cùng một lệnh có thể phù hợp với workload xử lý nhiều phần tử độc lập nhưng không giúp nhiều cho một dependency chain tuần tự.

## CPU khai thác nhiều dạng song song

CPU hiện đại tìm việc ở nhiều cấp:

- **Instruction-level parallelism:** chạy các lệnh độc lập cùng lúc hoặc chồng lấp thời gian chờ.
- **Data-level parallelism:** áp dụng một phép toán lên nhiều phần tử bằng vector instruction.
- **Thread-level parallelism:** chạy các luồng trên nhiều core.

Các dạng này cần phần mềm cung cấp đủ việc độc lập. Dependency, nhánh khó đoán, cache miss, băng thông memory, synchronization và giới hạn công suất đều có thể làm core chờ. Thêm core hoặc mở rộng vector không làm một chuỗi phụ thuộc tự biến thành công việc song song.

Một số CPU kết hợp các loại core có đặc tính hiệu năng/điện năng khác nhau. Hệ điều hành và runtime phải đặt thread theo yêu cầu độ trễ, thông lượng và mức tiêu thụ điện; benchmark cần ghi rõ hệ thống và chính sách lập lịch đang dùng.

## ISA không phải bảng xếp hạng CPU

Tên như x86-64, AArch64 hay RISC-V mô tả hợp đồng lệnh, không cho biết trực tiếp một CPU có bao nhiêu pipeline hay chạy ứng dụng nhanh đến đâu. ISA có thể thêm extension; phần mềm phải kiểm tra tính năng CPU hoặc dùng runtime/compiler để chọn đường mã phù hợp. Các implementation khác nhau có thể thực hiện cùng lệnh với latency và throughput khác nhau.

Phân loại CISC/RISC có ích để hiểu cấu trúc ISA, nhưng không đủ để so sánh hiệu năng. Compiler, microarchitecture, bộ nhớ và workload đều góp phần quyết định kết quả.

## Đọc thông số và benchmark

Xung nhịp cao chỉ nói CPU hoàn thành nhiều chu kỳ hơn trong một giây; nó không cho biết mỗi chu kỳ hoàn tất bao nhiêu công việc. Một cách nhìn thô là:

**thời gian CPU ≈ số chu kỳ × thời gian mỗi chu kỳ**

Số chu kỳ phụ thuộc số lệnh, phụ thuộc dữ liệu, cache miss, nhánh và tài nguyên thực thi. Vì vậy, muốn so sánh cần chạy cùng workload và dữ liệu, cùng compiler và flags; kiểm tra nhiệt độ, power limit và chế độ boost; đo nhiều lần; và báo latency hoặc throughput đúng với mục tiêu.

## Tự kiểm tra

**Hai CPU hỗ trợ cùng ISA có chắc chạy ứng dụng nhanh như nhau không?** Không. Microarchitecture, cache, số core, công suất và workload khác nhau.

**Thông số throughput tốt có nghĩa một phép tính đơn lẻ cho kết quả nhanh không?** Không. Phải xem latency của dependency đó.

**Thêm core có làm chương trình đơn luồng tăng tốc không?** Thường không, trừ khi phần mềm hoặc runtime có thể chia công việc.

## Nguồn đối chiếu

Nguồn sách: *Inside the Machine*, Chương 8 và 12, dùng G4e, Pentium 4 và Core làm ví dụ về cách execution resources, độ sâu pipeline, vector datapath, clock và băng thông cùng ảnh hưởng hiệu năng. Đây là các vi kiến trúc lịch sử; bài giữ chúng để giải thích nguyên lý chứ không so sánh sản phẩm hiện tại. Hướng dẫn của Intel và AMD mô tả hành vi theo từng dòng CPU; bài viết của Arm minh họa rằng ISA tiếp tục mở rộng. Các tài liệu vendor không thể thay thế benchmark trên workload cụ thể.


- [Intel 64 and IA-32 Architectures Optimization](https://www.intel.com/content/www/us/en/developer/articles/technical/intel64-and-ia32-architectures-optimization.html): tài liệu tối ưu và số liệu latency/throughput theo CPU cụ thể.
- [AMD Software Optimization Guide for the Zen 5 Microarchitecture](https://docs.amd.com/v/u/en-US/58455_1.00): cách đọc hành vi và tối ưu theo một dòng CPU cụ thể.
- [Arm A-Profile Architecture Developments 2026](https://developer.arm.com/community/arm-community-blogs/b/architectures-and-processors-blog/posts/arm-a-profile-architecture-developments-2026): ISA tiếp tục phát triển theo workload, hiệu năng, hiệu quả và yêu cầu bảo mật.
- Xem thêm [CPU pipeline](/vi/notes/operating-system/cpu-pipeline/) và [superscalar, out-of-order execution](/vi/notes/operating-system/superscalar-out-of-order-execution/).

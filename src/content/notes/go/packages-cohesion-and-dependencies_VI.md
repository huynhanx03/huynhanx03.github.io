---
title: "Package theo trách nhiệm và hướng phụ thuộc"
category: "Go"
tags: ["golang", "packages", "architecture", "cohesion", "coupling"]
description: "Chọn ranh giới package Go theo trách nhiệm và thay đổi, hiểu import graph, vòng phụ thuộc, module và các nguyên tắc component ở đúng phạm vi."
updated: 2026-11-28
translationKey: "go/packages-cohesion-and-dependencies"
---

Một package đơn hàng ban đầu có thể vừa kiểm tra quy tắc nghiệp vụ, vừa gọi PostgreSQL. Khi cần đổi cơ sở dữ liệu, thêm một cách nhập đơn mới hoặc tách phần kiểm tra ra để dùng trong một chương trình khác, mọi phần bắt đầu kéo nhau đi. Ta thường phản ứng bằng cách tạo thêm thư mục. Nhưng một thư mục mới chỉ giúp khi nó tạo ra ranh giới có trách nhiệm rõ và hướng phụ thuộc hợp lý.

Bài này giúp ta chọn ranh giới ấy. Ta sẽ theo một đơn hàng qua package nghiệp vụ, adapter lưu trữ và điểm lắp ghép chương trình; sau đó thay một quy tắc nghiệp vụ và thay PostgreSQL bằng một client khác để xem phần nào thực sự cần đổi. Bạn cần biết [hàm và cách truyền dependency](/vi/notes/go/functions/), [error](/vi/notes/go/errors/) và [interface](/vi/notes/go/interfaces/). Các sơ đồ và đoạn code dưới đây là minh họa được suy luận từ hợp đồng ngôn ngữ và nguồn đã dẫn; chúng chưa được chạy.

## Package, module và component là ba ranh giới khác nhau

Một project có thể có nhiều loại ranh giới. Nếu gọi tất cả là “module” hoặc tưởng cứ có thư mục là có service riêng, ta sẽ chọn cấu trúc dựa trên tên gọi thay vì cơ chế.

| Ranh giới | Nó gom những gì? | Câu hỏi nó giúp trả lời |
| --- | --- | --- |
| **Go package** | Các file Go trong cùng một thư mục, được công cụ Go xây dựng như một package. Package name và import path có liên quan nhưng không phải cùng một thứ. | Phần code nào có thể gọi trực tiếp nhau, và package công khai tên nào cho caller? |
| **Go module** | Một nhóm package có chung file `go.mod`, đường dẫn module, phiên bản Go và dependency được khai báo. Module thường là đơn vị được version và phân phối cùng nhau. | Người dùng nhận và nâng cấp nhóm package nào như một phiên bản? |
| **Component triển khai** | Một phần hệ thống có thể được build, phát hành, cài đặt hoặc vận hành như một đơn vị theo kiến trúc cụ thể. | Phần nào được phát hành và thay đổi độc lập trong hệ thống đang chạy? |

Các file `.go` trong cùng thư mục thuộc một package và thường khai báo cùng package name. Vì vậy ta có thể chia package qua nhiều file theo mạch đọc mà không tạo thêm ranh giới import. Ngược lại, thư mục con là package riêng; nó không tự kế thừa tên hay phạm vi truy cập của package cha. Đường dẫn import hình thành từ module path cộng với đường dẫn thư mục, còn tên sau từ khóa `package` là tên caller thường dùng trong code.

Module là nhóm package được version và phát hành cùng nhau. Nó không mặc định là một binary hay một service. Một chương trình Go thường ghép các package vào command `main`; nhiều package bên trong cùng được build thành một ứng dụng vẫn chưa phải nhiều component triển khai độc lập.

### Component là hạt triển khai độc lập

Chương 20 gọi **component** là hạt triển khai nhỏ nhất của hệ thống: ví dụ JAR trong Java, gem trong Ruby hoặc DLL trong .NET. Với ngôn ngữ biên dịch, component có thể gom nhiều binary; với ngôn ngữ thông dịch, nó có thể gom source file. Trong mọi ngôn ngữ, đây vẫn là hạt triển khai. Các component có thể được link thành một executable, gom vào archive như `.war`, hoặc nạp riêng như plugin. Dù cuối cùng được đóng gói cùng nhau, một component được thiết kế tốt vẫn nên giữ khả năng phát triển và triển khai độc lập. Ở trang mở đầu, Martin nối hai tầng bằng hình ảnh: SOLID giúp xếp “viên gạch” thành phòng; các nguyên tắc component sắp phòng thành tòa nhà. Chương này là bản tổng quan; Martin dẫn người đọc tới *Principles, Patterns, and Practices* (PPP02) và *Clean Architecture* nếu muốn xem phần giải thích đầy đủ hơn. Ranh giới component nói về cách những phần lớn được phát triển và phát hành, chứ không phải tên một thư mục.

### Lịch sử: từ địa chỉ cố định đến plugin

Martin lần theo component từ những hạn chế cụ thể của máy tính đời đầu. Chương trình PDP-8 trong ví dụ đọc một dòng từ bàn phím vào buffer bằng routine `GETSTR` và có một chương trình unit test nhỏ để thử routine đó; dòng `*200` yêu cầu nạp chương trình tại địa chỉ cố định 200 theo hệ bát phân. Khi muốn dùng routine thư viện, lập trình viên thường nối source thư viện vào source ứng dụng rồi biên dịch toàn bộ. Martin nhớ những “deck” source thư viện được để trên kệ ở nơi làm việc đầu tiên của ông. Compiler phải đọc source nhiều lượt từ thiết bị chậm, trong khi bộ nhớ và vùng dành cho ứng dụng còn hạn chế; một lần compile lớn vì thế có thể kéo dài hàng giờ.

Biên dịch thư viện riêng thành binary rồi nạp ở địa chỉ đã biết—ví dụ 2000 theo hệ bát phân—giúp tránh biên dịch lại source; symbol table được ghép với ứng dụng để nó tra routine. Nhưng địa chỉ cố định tạo giới hạn mới: ứng dụng chỉ dùng được vùng từ 0000 đến 1777 trước thư viện; nếu lớn lên, nó phải bị chia thành nhiều đoạn và nhảy qua vùng thư viện. Khi chính thư viện tăng kích thước, người ta phải dành thêm vùng cho nó ở gần địa chỉ 7000, để lại khoảng trống và làm bố cục bị phân mảnh. Symbol table ghi tên routine để ứng dụng tìm phần đã biên dịch, nhưng vị trí vật lý vẫn phải được phối hợp. Một số máy dùng core memory giữ nội dung kể cả khi tắt nguồn; Martin kể rằng thư viện thường được để nguyên trong bộ nhớ nhiều ngày.

**Relocatable binary** nới giới hạn đó. Compiler tạo binary như thể nó bắt đầu ở địa chỉ zero; loader chọn vị trí thực rồi điều chỉnh các địa chỉ bên trong. Compiler cũng ghi lại external reference—routine được gọi nhưng chưa định nghĩa ở đây—và external definition—routine được định nghĩa để nơi khác dùng. Linking loader nối tham chiếu với định nghĩa khi đã biết vị trí từng đoạn, đồng thời chỉ đưa vào những phần thư viện thực sự được dùng. Các đoạn biên dịch riêng vì vậy có thể cùng tạo thành chương trình mà không phải dành trước một địa chỉ cố định cho từng thư viện.

Khi chương trình và thư viện lớn lên vào cuối thập niên 1960 và đầu 1970, linking lại chậm: tape và disk phải đọc hàng chục, thậm chí hàng trăm binary, rồi linker giải quyết external reference; chỉ nạp chương trình cũng có thể mất hơn một giờ. Khi linking loader quá chậm, người ta tách linker khỏi loader: phần nối binary được làm trước bằng linker, tạo executable relocatable để loader nạp nhanh lúc chạy. Cách này giảm thời gian nạp, nhưng chưa làm lần compile/link đầy đủ trở nên nhanh. Martin kể rằng trong thập niên 1980, biên dịch từng file `.c` thành `.o` khá nhanh còn link một hệ thống lớn có thể mất hàng giờ; ông đùa rằng chương trình thường lớn cho đến khi lấp hết thời gian compile/link sẵn có. Martin kể rằng cuối thập niên 1980 disk nhỏ và nhanh lên theo cấp số nhân, RAM rẻ tới mức cache được nhiều dữ liệu từ disk, còn clock rate tăng từ 1 MHz lên 100 MHz. Footnote gọi bối cảnh đó là Moore’s law: tốc độ máy, bộ nhớ và mật độ tăng gấp đôi mỗi 18 tháng; ông ghi nhịp này dừng hẳn vào khoảng năm 2000. Đây là bối cảnh lịch sử Martin mô tả, không phải dự báo hiệu năng hiện tại.

Đến giữa thập niên 1990, link đủ nhanh để shared library, ActiveX, JAR và DLL được nạp hoặc ghép lúc chạy; plugin trở thành cách dùng component quen thuộc. Martin lấy mod Minecraft và extension ReSharper làm ví dụ cho việc thêm chức năng mà không phải sửa phần lõi theo cùng một nhịp phát hành. Sau khoảng 50 năm, mạch lịch sử đi từ địa chỉ nạp, qua thư viện và linker, tới component có thể chọn và triển khai độc lập; Martin xem plugin là cách đóng gói có thể dùng thường ngày thay vì nỗ lực đặc biệt. Nó không yêu cầu project Go ngày nay sao chép layout cũ: package Go là đơn vị import/build, module thường được version cùng nhau, còn component triển khai do quy trình build, release và runtime thực tế quyết định.
## Gom code theo lý do nó thay đổi cùng nhau

**Cohesion** (độ gắn kết) mô tả mức độ các phần bên trong một package cùng phục vụ một trách nhiệm và có lý do thay đổi liên quan. **Coupling** (sự phụ thuộc) mô tả package phải biết hoặc bị ảnh hưởng bởi package nào khác. Chúng liên hệ với nhau: package càng trộn nhiều lý do thay đổi, caller càng dễ phụ thuộc vào những chi tiết không liên quan đến nhu cầu của mình. *Clean Code* gọi việc gom quanh một lý do thay đổi là **Single Responsibility Principle (SRP)**. Khi áp dụng ở cấp package, hãy tìm người sở hữu quyết định và thay đổi thật; đừng diễn giải thành “mỗi package chỉ được làm đúng một động từ” hay một class Go bắt buộc phải nằm trong một file riêng.

Ví dụ phòng hội nghị trong Chương 3 cho thấy quyết định nào có thể được nhóm lại. Sau khi `Statement.rent` lớn dần vì thêm giá, giảm giá, thuế và quà tặng, tác giả tách `getUnitPrice`, `calculatePrice`, `isEligibleForDiscount` và `getTax`. Ông cho rằng bên quan tâm đến thuế có khả năng đề nghị đổi `getTax`, còn thay đổi về ưu đãi có nhiều khả năng tập trung ở phần tính giá và eligibility. Đây là giả thuyết về các nhóm lý do thay đổi, không phải sơ đồ tổ chức đã được đo. Khi thiết kế package Go, hãy kiểm tra xem những thay đổi thực tế có đi theo các nhóm ấy không và tính cả chi phí gọi qua ranh giới, dữ liệu dùng chung và cách wiring. Phần ví dụ về OCP/DIP ở các trang sau được ghi riêng trong phạm vi nguồn của chương.

Hãy tưởng tượng `order` chứa kiểm tra trạng thái đơn, tính tổng tiền, đọc file cấu hình, tạo kết nối database và định dạng log. Tất cả cùng nằm trong thư mục không làm chúng trở nên gắn kết. Khi thay quy tắc hủy đơn, ta không nên phải sửa cách mở kết nối; khi thay database, ta không nên phải đổi cách tính đơn hàng. Ngược lại, cũng không cần biến mỗi hàm thành một package: nếu các hàm luôn cùng phục vụ một quy tắc, di chuyển cùng nhau và có chung caller, tách chúng ra chỉ làm người đọc phải lần qua nhiều import.

Một cách cụ thể để chọn ranh giới là xem hai thay đổi sắp tới:

1. **Thay đổi một khả năng nghiệp vụ:** thêm quy tắc không cho hủy đơn đã giao. Quy tắc trạng thái, lỗi miền và thao tác cập nhật đơn thường thuộc cùng capability `order`; tách chúng chỉ vì có thể viết thêm package sẽ làm một quyết định nghiệp vụ nằm rải rác.
2. **Thay đổi một client bên ngoài:** thay PostgreSQL bằng MySQL hoặc một fake lưu trong bộ nhớ. Câu hỏi là có phải đổi luật đơn hàng không. Nếu chỉ có adapter và điểm lắp ghép đổi, hướng phụ thuộc đang giữ được ranh giới. Nếu package nghiệp vụ phải sửa vì tên driver, kiểu connection hay SQL cụ thể, chi tiết triển khai đã lọt qua ranh giới.

Đây là một cách kiểm tra thay đổi, không phải dự đoán mọi thay đổi trong tương lai. *Clean Code* nhấn mạnh ranh giới nên được đánh giá qua các trách nhiệm và thay đổi thật. Đừng tạo cấu trúc chỉ để phòng một yêu cầu chưa xuất hiện; nhưng khi một kiểu thay đổi lặp lại buộc nhiều phần không liên quan cùng đổi, đó là bằng chứng package đang gom sai hoặc công khai quá nhiều chi tiết.

Sự lặp lại cũng cần được đọc theo lý do thay đổi. Hai đoạn code trông giống nhau có thể diễn tả hai chính sách khác nhau; gộp chúng vào một package chung sẽ khiến một thay đổi ở bên này vô tình đổi hành vi bên kia. Ngược lại, nếu hai nơi đang chép cùng một quy tắc nghiệp vụ, mỗi lần quy tắc đổi mà chỉ sửa được một nơi thì hệ thống đã có hai nguồn sự thật. Hãy hỏi liệu chúng có cùng ý nghĩa và cùng chủ sở hữu trước khi loại bỏ redundancy; số dòng giống nhau tự nó chưa đủ câu trả lời.

### Đánh giá ranh giới qua những lần thay đổi

Chương 13 của *Clean Code* chuyển từ cách tổ chức hàm sang lớp hoặc module. Tác giả thường khuyên đặt một class hoặc module trong một file, nhưng cũng thừa nhận ngoại lệ như record nhỏ hay exception gắn chặt với kiểu chính. Ông chủ động gác chuyện file sang một bên để tập trung vào việc những khái niệm nào nên được gom lại. Khi áp dụng vào Go, đừng biến lời khuyên “một class mỗi file” thành quy tắc cho package: nhiều file Go trong cùng thư mục vẫn thuộc một package; điều cần quyết định là trách nhiệm và API của package đó.

Martin lần lại nguồn gốc của cách chia nhỏ này. Năm 1947, John von Neumann và Herman Goldstine mô tả một *routine* là chuỗi lệnh của bài toán, còn *subroutine* là đoạn có thể thay vào routine khác. Mục tiêu thực tế là viết một lần các thao tác nhỏ, thường dùng rồi tái sử dụng, nhờ đó giảm lượng code và nguy cơ lỗi. Năm 1951, Maurice Wilkes và David Wheeler hiện thực hóa subroutine trên máy EDSAC. Họ tin modularization sẽ làm phát triển phần mềm ít tốn kém hơn; nghiên cứu về lợi ích ấy xuất hiện chậm qua các thập kỷ sau. Khi ý tưởng được mở rộng từ subroutine sang tập hợp hàm trong module và method trong class, câu hỏi mới không còn chỉ là mỗi phần có làm đúng việc hay không: các phần ghép với nhau và phụ thuộc lẫn nhau thế nào? Những heuristic tiếp theo giúp ta suy nghĩ về chính các ranh giới ấy.

Sách phân biệt **heuristic** với **characteristic**. Heuristic là gợi ý về việc nên làm hoặc tránh làm; Kent Beck nêu bốn gợi ý: giữ code có thể kiểm tra khi đang viết, bỏ lặp logic, đặt tên rõ và gọn, rồi giảm số phần tử không cần thiết. Heuristic tiêu cực như copy-paste programming nhắc ta đừng nhân bản code rồi sửa riêng từng bản. Characteristic giúp nhìn vào thiết kế đã có: SOLID là nhóm đặc điểm mong muốn, còn code smell như **shotgun surgery** chỉ tình huống một thay đổi nhỏ buộc sửa nhiều class. Tác giả nhận xét SOLID cũng có thể dùng để suy nghĩ về code functional, chứ không chỉ class hướng đối tượng. Các góc nhìn này có thể chồng lấn; tên nhóm hữu ích để suy nghĩ chứ không phải một bộ phân loại cứng.

Trong chương này, “clean” được dùng theo nghĩa thực tế: code đòi ít công hơn từ một lập trình viên bình thường để hiểu và bảo trì; đó không phải lời phán xét con người hay một chuẩn thẩm mỹ tuyệt đối. Gom khái niệm thiếu hợp lý thường khiến code khó tìm, logic bị lặp rồi hành vi giữa các nơi lệch nhau, độ phức tạp và lỗi tăng, còn việc viết test tự động tốn thêm nhiều công. Đây là những chi phí có xu hướng xuất hiện khi hệ thống lớn lên, không phải lời hứa rằng cứ chia class là tự động tránh được chúng.

Một class tốt thường nhỏ, có tên nói được nó gom những hành vi nào, và giữ các hành vi có liên quan với nhau. Theo SRP, tiêu chí quyết định là **một lý do thay đổi**, không phải một động từ hay một method. Ranh giới như vậy thường giúp tìm code, tái sử dụng, kiểm tra, mở rộng và linh hoạt hơn; đồng thời tăng khả năng giữ OCP, nhưng không tự bảo đảm các kết quả ấy. Beck còn yêu cầu giảm số phần tử: nếu tách class nhỏ không tạo ra khái niệm hay thay đổi độc lập, ta chỉ thêm file, tên, wiring và chỗ phải đọc qua lại. Future Bob nhắc đến lo ngại của John Ousterhout rằng áp dụng máy móc quy tắc “one thing” có thể tạo ra quá nhiều đơn vị vụn. Tạo class mới trong IDE vốn không tốn nhiều công; câu hỏi là nó có làm ranh giới dễ hiểu hơn không. Tránh cả module lớn làm mọi việc lẫn kiểu “ravioli” tách mỗi thao tác thành một class theo quota. Sách nhận xét nhiều hệ thống vốn đã quá lớn và lẫn trách nhiệm, nhưng vẫn yêu cầu cân đối mọi lựa chọn theo khả năng bảo trì.

### Thử ranh giới bằng các policy của HoldingService

Sơ đồ UML ở trang 310 cho thấy `HoldingService` thêm, chuyển, cho mượn và nhận lại sách; nó còn tra cứu vật phẩm, ngày đến hạn và trạng thái có thể mượn. Nhìn vào nhóm hành vi, ta có thể đoán trách nhiệm chung là quản lý các vật phẩm thư viện. Nhưng giao diện không kể hết mọi lý do thay đổi: SRP đòi ta xem implementation và hỏi từng policy thực sự đổi độc lập hay không.

Mỗi hành vi ở đây thực thi một policy của thư viện. Ví dụ, sách được mượn 21 ngày, DVD 7 ngày; khi trả, vật phẩm được đánh dấu sẵn sàng, còn người trả trễ có thể bị phạt với số tiền phụ thuộc loại vật phẩm và các điều kiện khác. Nếu thư viện quyết định tăng hạn mượn DVD từ 7 lên 14 ngày, ta cần hỏi policy nào sở hữu thay đổi ấy. Nếu quy định checkout và check-in thay đổi độc lập, ta có lý do để tách policy xử lý chúng rồi giữ `HoldingService` làm mặt tiền thống nhất. Đây là kết luận có điều kiện, không phải yêu cầu tạo `CheckOutService` và `CheckInService` ngay từ đầu.

Các đoạn mã của chương cho thấy lý do thay đổi có thể bị ẩn trong thân method. `dateDue` tìm vật phẩm rồi ủy quyền phép tính cho `Holding.dateDue`; vì vậy đổi thời hạn DVD tác động nơi sở hữu policy ngày đến hạn, không nhất thiết làm thay đổi service. Nếu thư viện bỏ tiền phạt hoàn toàn, trách nhiệm quản lý ngày đến hạn cũng có thể biến mất; khi đó service nên được che khỏi những thay đổi chính sách tương tự. Ngược lại, `checkIn` phối hợp tìm chi nhánh và vật phẩm, cập nhật lần trả, gỡ vật phẩm khỏi patron rồi tính tiền phạt. Điều kiện “ngày trả sau ngày đến hạn” có vẻ nhỏ nhưng là policy riêng: thư viện có thể thêm thời gian gia hạn hoặc miễn phạt cho nhóm patron nhất định. Comment “late?” không làm quyết định ấy rõ hơn bằng một tên có nghĩa, thậm chí comment có thể trở nên sai khi policy đổi. Tên như `isLate` giúp người đọc nhận ra quyết định ngay trong luồng xử lý thay vì phải ghép điều kiện từ nhiều lần gọi. Bước đầu trong sách là tách điều kiện thành khái niệm ấy; các bước tiếp theo nằm ở phần còn lại của chương.

Trong Go của repository này, ví dụ Java không có nghĩa là đặt các method nghiệp vụ lên struct `Holding`: model vẫn giữ dữ liệu thuần. Ta có thể diễn đạt policy bằng hàm private hoặc collaborator service/use case; chỉ tách collaborator độc lập khi quy định thật sự có chủ sở hữu hay nhịp thay đổi khác. Như vậy ý nghĩa của SRP được giữ lại mà không vi phạm ranh giới model/service.


### Feature envy chỉ ra policy đang dựa quá nhiều vào loại khác

Ở trang 314, tác giả tách điều kiện trả trễ khỏi `checkIn` thành `isLate(holding)`. Khi một method dài khó theo dõi, ông gợi ý lần theo các nhánh trước; những điều kiện ghép nhiều lời gọi và biến thường che mất lý do chọn nhánh. Comment `//late?` biến mất vì tên predicate nói rõ ý nghĩa của nhánh. Tên đó giúp người đọc hiểu luồng mà không phải tự ghép phép gọi, đồng thời làm lộ method đang hỏi dữ liệu của ai để quyết định. Đây là bước đầu để hiểu và đặt tên cho policy, chưa phải kết luận rằng policy nhất thiết phải chuyển vào model.

Điều đó làm lộ **feature envy**: `isLate` nằm trong `HoldingService` nhưng hỏi `Holding` ngày nhận lại và ngày đến hạn để tự tính kết quả. Trong ví dụ Java, tác giả chuyển method sang `Holding`, nên call site trở thành `holding.isLate()`. Đây là thay đổi hữu ích ở ví dụ ấy, nhưng không phải kết luận cuối: sau mỗi lần chuyển, hãy hỏi liệu class mới có nhận thêm một trách nhiệm riêng hay hành vi chỉ đổi chỗ.

`calculateLateFine` cho thấy giới hạn của việc chuyển method theo dữ liệu gần nhất. Chuyển nó từ service sang `Holding` vẫn chưa tạo ra cohesion, bởi nó hỏi `Holding` số ngày trễ nhưng phần lớn quyết định phụ thuộc vào `Material`. Policy có thể đổi khi thư viện thêm loại vật phẩm, muốn khuyến khích trả sớm món đang có nhu cầu cao, hoặc phải điều chỉnh biểu phí theo giá vật liệu. Feature envy là dấu hiệu để tìm chủ sở hữu của policy; nó không phải lệnh chuyển mọi method lên object đang giữ dữ liệu.

Trong Go của repository này, ta giữ `Holding` là model thuần dữ liệu. Hàm so sánh hai mốc thời gian có thể là helper thuần; use case/service hoặc collaborator policy chịu trách nhiệm chọn và áp dụng quy tắc phạt. Cách chuyển trách nhiệm trong ví dụ Java giúp ta nhận ra ranh giới cần xem xét, còn cách biểu diễn tuân theo quy ước model/service của hệ thống.

### OCP cần thay đổi thật để tìm điểm mở rộng

Chương dùng `calculateLateFine` để chỉ ra rủi ro khi cùng một switch phải thay đổi vì loại vật phẩm mới, chương trình khuyến khích mới và biểu phí mới. Tuy vậy, tác giả không khuyên tạo abstraction để dự phòng mọi khả năng. Đợi thay đổi cụ thể giúp ta biết chính xác điều gì cần ổn định và điều gì cần thay thế. Trong ví dụ, thư viện sắp cho mượn puzzle và board game, đồng thời muốn thử cách tính phí mới; lúc đó việc refactor có mục đích rõ ràng. Sách gọi việc chuẩn bị cho thay đổi đã nhìn thấy là `prefactoring`, phân biệt với mở rộng phỏng đoán.

Tác giả tách hai công thức sau hợp đồng `LateStrategy`: phí tuyến tính theo số ngày trễ và phí có khoản gốc cùng mức trần. Bản đầu vẫn có switch chọn Strategy; bản tiếp theo đưa Strategy vào cấu hình của từng loại `Material`, rồi để `Holding` ủy quyền việc tính. Điểm thay đổi đã tập trung hơn, nhưng loại vật phẩm mới vẫn cần được ánh xạ tới policy. Bảng nguồn, công thức và cách chuyển ý tưởng này sang Go nằm trong [bài Strategy bằng function và composition](/vi/notes/go/strategy-functions-and-composition/).

Trong Go, function value đủ cho một phép tính đơn; interface có ích khi caller cần một hợp đồng thay thế được hoặc policy giữ cấu hình/phụ thuộc riêng. Đặt abstraction ở phía service/caller, không gắn business method vào model hay tạo enum có hành vi. Để một thay đổi thật dẫn đường cho ranh giới, rồi kiểm tra xem loại mới có thể đăng ký policy ở một nơi hay vẫn phải sửa nhiều switch.

## Tên, API và visibility quyết định package bảo vệ điều gì

Tên package xuất hiện trong code của caller: `order.Service`, `postgres.Repository`, `strings.Builder`. Vì vậy tên ngắn, có nghĩa và không lặp vô ích với kiểu bên trong làm cách dùng dễ đọc. Go Code Review Comments và Google Go Style Guide đều khuyên tránh những tên chung chung như `util`, `common`, `misc`, `types` hoặc `interfaces`: chúng không cho caller biết package chịu trách nhiệm về điều gì và dễ khiến call site khó đọc. Đây là convention kỹ nghệ, không phải giới hạn cú pháp. Một package nhỏ có thể hợp lý nếu tên và API diễn tả một nhiệm vụ cụ thể; lỗi không nằm ở kích thước nhỏ mà ở việc gom các hàm chẳng liên quan vào một túi dùng chung.

Tên khai báo bắt đầu bằng chữ hoa có thể được tham chiếu từ package khác; tên bắt đầu bằng chữ thường chỉ dùng trong package. Đó là một phần của API, không chỉ là lựa chọn trình bày. Hãy xuất một tên khi caller thật sự cần dùng nó. Nếu chỉ `order.Service` cần helper, giữ helper trong package để không buộc toàn hệ thống xem nó là hợp đồng ổn định.

Thư mục `internal` thêm một giới hạn import ở cấp công cụ: package nằm dưới `internal` chỉ được import bởi package trong cây thư mục bắt đầu từ thư mục cha của `internal`. Chẳng hạn `shop/cmd/api` có thể import `shop/internal/order`, còn một ứng dụng độc lập bên ngoài cây `shop` thì không thể. Điều này hữu ích để giữ API nội bộ và cho phép tái cấu trúc mà không hứa hỗ trợ caller bên ngoài. Nó không phải cơ chế bảo mật khi chương trình đang chạy; dữ liệu và quyền truy cập vẫn cần được bảo vệ ở runtime.

### Các thư mục Go hay gặp: gợi ý để đọc, không phải bộ khung bắt buộc

Mục #12 trên trang 66 liệt kê một cây thư mục thường thấy trong dự án lớn. Hãy đọc tên đó như những gợi ý về vai trò, không phải như lệnh phải tạo tất cả thư mục. Go xác định package theo thư mục chứa mã Go; nhiều thư mục trong danh sách chỉ là quy ước để người trong nhóm tìm tài liệu, cấu hình hay tài nguyên.

| Đường dẫn | Thường dùng để làm gì | Go có ý nghĩa đặc biệt không? |
| --- | --- | --- |
| `cmd/` | Mỗi thư mục con chứa entry point cho một executable, chẳng hạn `cmd/api/main.go`. | Quy ước hữu ích, nhất là repo có cả command lẫn package import được; không bắt buộc. |
| `internal/` | Package chỉ dùng bên trong module hoặc một cây thư mục được phép. | Có: Go tool kiểm tra giới hạn import của `internal`. |
| `pkg/` | Một số layout đặt package muốn công bố ở đây. | Không. Tên này không tự làm package thành public; package ở root hoặc thư mục có tên cụ thể cũng có thể được import. |
| `test/` | Integration test, end-to-end test hoặc dữ liệu dùng chung cho test. | Không. Unit test Go thường ở cạnh code trong file `_test.go`; tên thư mục `test` không bật chế độ test. |
| `configs/`, `docs/`, `examples/`, `api/`, `web/` | Cấu hình mẫu, tài liệu, ví dụ, schema API hoặc tài nguyên giao diện. | Không có ngữ nghĩa package riêng; đây là tổ chức repository. |
| `build/`, `scripts/` | Công cụ đóng gói, tự động hóa và script bảo trì. | Không. Tác dụng đến từ công cụ hoặc quy trình gọi chúng. |
| `vendor/` | Bản phụ thuộc đã được vendoring. | Có quan hệ với module mode; Go tool có thể dùng nội dung này khi bật chế độ vendor. Không cần tạo nếu dự án không vendoring. |
| `src/` | Một số hệ sinh thái đặt source dưới đây. | Go module không yêu cầu thư mục này; package có thể bắt đầu ở module root hoặc thư mục con. |

`golang-standards/project-layout` là một mẫu cộng đồng, không phải chuẩn chính thức của nhóm Go; chính README và trao đổi của Russ Cox nói rõ điều đó. Tài liệu Go hiện tại cho ví dụ đơn giản bắt đầu package ở root, dùng `internal` để giới hạn package riêng tư, và gợi ý `cmd/` cho repo hỗn hợp có executable. Vì vậy, bắt đầu từ cấu trúc nhỏ nhất phản ánh dependency thật; chỉ thêm thư mục khi nó giúp người đọc hiểu ownership hoặc cách build.

Đừng nhầm số file với số package. Nếu nhiều file cùng thực hiện một trách nhiệm và dùng cùng API, chúng có thể ở chung thư mục. Nếu một caller chỉ cần một phần ổn định, hoặc một phần có lý do thay đổi và vòng đời riêng, tách package có thể làm dependency rõ hơn. Mỗi lần tách, hãy tính cả chi phí mới: thêm đường dẫn import, tên package, constructor/wiring, và bước điều hướng giữa các file.

Một khi project đã có ranh giới hợp lý, sự nhất quán giúp người đọc đoán được nơi tìm code tương tự. Nhưng đừng nhân bản cây thư mục chỉ để các feature nhìn đối xứng: `order` và `invoice` chỉ nên có cùng cấu trúc nếu trách nhiệm, caller và hướng phụ thuộc của chúng thực sự giống nhau. Tính nhất quán tốt giảm chi phí tìm hiểu; tính nhất quán hình thức có thể che những khác biệt quan trọng. Go Style Guide của Google cũng xếp clarity và simplicity cao hơn consistency: sự nhất quán không phải lý do giữ một cấu trúc khiến người đọc khó hiểu. Đây là hướng dẫn style cho các dự án Go của Google, không phải luật của compiler.

### Chia package theo phần việc có chung ý nghĩa

Phần tiếp theo của mục #12 trong *100 Go Mistakes* nhắc rằng các thư mục con tạo ra những package riêng, chứ không phải package con kế thừa package cha. `net/http` là package có import path riêng; nó không tự nhìn thấy tên unexported của `net`, cũng không tự kế thừa API từ `net`. Nếu cần cả hai API, code import từng package theo nhu cầu. Một thư mục chỉ nên trở thành package riêng khi ranh giới đó làm trách nhiệm, API hoặc hướng phụ thuộc dễ hiểu hơn.

Không có phép đếm file hay loại code để quyết định package. Gom mọi thứ vào một package lớn làm API và lý do thay đổi khó phân biệt; tách mỗi type hoặc một nhóm vài hàm thành package riêng lại thêm import, wiring và bước điều hướng. Hãy xem package nào thường cùng thay đổi, caller thực sự cần API nào, và việc tách có giảm phụ thuộc hay chỉ chuyển code sang thư mục khác. Tổ chức theo feature hay theo tầng đều có thể hợp lý; chọn dựa trên luồng phụ thuộc và giữ cách đó nhất quán khi nó giúp người đọc tìm code. Nhất quán không đòi các feature khác nhau phải có cùng cây thư mục.

### Một package tiện ích cần tên và hợp đồng cụ thể

Mục #13 dùng một tập hợp chuỗi làm ví dụ. Khi chỉ cần biết một chuỗi có trong tập hay không, `map[string]struct{}` diễn tả đúng dữ liệu: key là phần tử, còn value rỗng không mang thêm ý nghĩa. Nếu đặt các hàm vào package `util`, lời gọi `util.NewStringSet` và `util.SortStringSet` không cho biết `util` chịu trách nhiệm gì, đồng thời lặp lại “StringSet” ở mọi tên.

Package `stringset` cho caller ngữ cảnh cụ thể hơn: `stringset.New` hoặc `stringset.Sort` nói API làm việc với tập chuỗi. Có thể dùng type `Set` với method nếu hành vi và vòng đời của nó tạo thành abstraction hữu ích. Chọn API theo việc caller cần làm, không theo số lượng hàm. Package nhỏ vẫn tốt nếu nó có một trách nhiệm gắn kết và ranh giới thật; package `util` lớn dần với những hàm chỉ tình cờ được tái sử dụng thường là dấu hiệu các khái niệm cần được đặt lại theo chủ sở hữu của chúng.

Một dấu hiệu về nơi đặt hành vi là **feature envy**: một method liên tục hỏi object hoặc package khác nhiều dữ liệu, tự tính chính sách trên dữ liệu đó rồi mới gọi ngược để cập nhật. Khi đó ta nên xem phần quyết định có thuộc nơi sở hữu dữ liệu hoặc hợp đồng ấy không. Đây là tín hiệu để rà thiết kế, không phải lệnh chuyển mọi method về struct chứa field; có thể để logic ở service nếu quyết định đó phối hợp nhiều aggregate hoặc thuộc application policy.

Nếu một chính sách thật sự có lý do thay đổi riêng, ta có thể đặt nó trong một function hoặc strategy nhỏ để thay đổi và kiểm tra riêng. Đây là một cách dùng **Open/Closed Principle (OCP)** ở phạm vi vừa phải: giữ luồng ổn định trong khi thêm một policy thật sự mới, nếu yêu cầu đó xuất hiện. OCP không hứa chương trình có thể mở rộng mãi mà không sửa gì, cũng không biện minh cho interface dự đoán trước mọi biến thể. Không cần tạo interface, class hay package công khai cho mọi nhánh điều kiện. Hãy giữ abstraction bên trong package nếu chỉ là chi tiết triển khai; chỉ mở nó ra khi một caller khác có hợp đồng có ích để dùng. Một bài test cho hành vi con có thể làm nó dễ hiểu hơn, nhưng testability không tự chứng minh rằng cần thêm package.

Đoạn thuê phòng ở Chương 3 cho thấy các bước nhỏ trước khi đi đến interface. Ở trang 70, thêm `NotePads` có thể đòi sửa tới năm chỗ có cùng quyết định; chuyển giá và thuế ổn định vào dữ liệu Java `enum` giảm xuống hai chỗ, rồi tác giả chuyển `enum` ra khỏi module `Statement`. Cách này giảm nơi phải sửa, nhưng module `Statement` vẫn phụ thuộc vào `CatalogItem`; sách tiếp tục bàn riêng về hướng phụ thuộc và chi phí biên dịch ở [bài về interface phía caller](/vi/notes/go/consumer-interfaces-and-dependency-wiring/). Đến trang 74, cây thư mục được xem như bản đồ cho giả định rằng chương trình sẽ tiếp tục lớn lên, chứ không phải khuôn thư mục Go bắt buộc. Đây là ví dụ Java; quyết định package Go cần dựa vào dependency và thay đổi thực tế của project.

Trang 80 còn làm rõ cách sách dùng YAGNI: hãy hỏi “nếu ta không cần khả năng mở rộng này thì sao?” để cân chi phí đầu tư trước, chứ không xem YAGNI là lệnh cấm chuẩn bị cho tăng trưởng. Trong ví dụ, tác giả cho rằng kế hoạch thị trường của CEO là bằng chứng đủ để đầu tư vào ranh giới mới. Với project Go của mình, ta vẫn cần nêu giả định, khả năng thay đổi và chi phí duy trì các abstraction; một dự đoán mơ hồ về tương lai chưa đủ.

Chương 3 của *Clean Code* minh họa kiểu biến thiên này bằng hóa đơn thuê phòng: luồng `RentalReceipt` xử lý các mặt hàng qua hợp đồng `CatalogItem` và `Bonus`, còn giá, giảm giá và điều kiện quà tặng nằm ở từng loại hoặc chính sách tương ứng. Ở trang 87, tác giả gọi `RentalItem` là coupling còn lại vì cả hai component cùng hiểu record này; đổi cấu trúc có thể buộc cả hai biên dịch và triển khai lại. Ông để dành phương án `HashMap` vì nó vượt quá mục tiêu hiện tại là chừa chỗ cho tăng trưởng. Điểm mở rộng khoanh vùng loại biến thiên ta dự đoán được, chứ không xóa mọi phụ thuộc. Đây là trade-off trong ví dụ Java, không phải chi phí package Go.

## Tách policy khỏi chi tiết mà không tạo class cho mọi nhánh

### SRP và OCP là hướng thiết kế, không phải quota

Ở trang 324, sách phân biệt service điều phối policy với phần cài đặt chi tiết. Một service có thể điều phối các bước theo thứ tự của nghiệp vụ rồi ủy quyền tính toán, lưu trữ hoặc gọi dịch vụ ngoài cho collaborator; một thành phần khác có thể chỉ chứa một nhóm implementation liên quan. Trộn thứ tự policy với nhiều chi tiết không cùng lý do thay đổi khiến người đọc phải lần qua quá nhiều lớp trách nhiệm.

Sách cũng thử đẩy SRP/OCP tới cực hạn: mỗi route là một class, mỗi nhánh điều kiện thành các class riêng, mỗi bước workflow là một class và phần lớn lựa chọn được biểu diễn bằng polymorphism. Hệ thống như vậy có thể rất “đóng” trước thay đổi, nhưng navigation lúc đầu khó; tác giả nói đa số hệ thống thực tế kiểu này còn khó và rủi ro hơn. Hãy xem SRP/OCP là hướng để tiến gần dần, không phải yêu cầu đạt một mô hình plug-and-play tuyệt đối. Sau mỗi thay đổi, quan sát cần mở bao nhiêu class hiện có và liệu một policy mới có thể được thêm mà không sửa nhiều nơi.

Thay enum bằng class đọc cấu hình từ database là một phương án sách nêu để tránh sửa enum mỗi lần có policy mới. Đó không phải phần mở rộng miễn phí: nó chuyển điểm thay đổi sang schema/configuration, dữ liệu seed, validation và vận hành. Chọn nó khi số biến thể và tần suất thay đổi biện minh cho chi phí ấy; với ít policy ổn định, mapping tường minh thường dễ đọc hơn. Ví dụ mười loại vật phẩm và cách Strategy nhận cấu hình nằm trong [bài Strategy](/vi/notes/go/strategy-functions-and-composition/).

### Test hành vi nhỏ mà không công khai mọi helper

Trang 325–326 đưa ra hai cách hợp lệ: giữ test ở `HoldingService` để bảo vệ luồng lớn hơn, hoặc có test tập trung cho một fine policy khi policy ấy là khái niệm nhỏ, kín và có thể dùng lại. Test tốt mô tả kết quả hành vi mà caller thấy, không phụ thuộc vào chi tiết triển khai riêng. Sách xem test gọn, rõ và được cấu trúc tốt như tài liệu hành vi hữu ích hơn comment method dài.

“Có thể kiểm thử riêng” không đồng nghĩa “phải export”. Nếu policy chưa phải hợp đồng cho client khác, giữ nó private và kiểm tra gián tiếp qua service/use case. Chỉ kiểm tra chi tiết private trực tiếp như lựa chọn cuối khi khó quan sát hành vi qua boundary phù hợp. Điều này khớp với cách làm top-down của repository: bắt đầu ở lớp sở hữu hành vi; chỉ thêm test thấp hơn nếu logic khó hoặc không thể kiểm tra từ lớp đó. [Bài về test hành vi](/vi/notes/go/testing-behavior-boundaries-and-top-down/) giải thích cách chọn boundary.

Các test `DegradingFineStrategy` trong nguồn kiểm tra ngày đầu, ngày thứ hai và năm ngày; bảng kết quả cùng công thức nằm trong [bài Strategy](/vi/notes/go/strategy-functions-and-composition/). Kỳ vọng cần được tính từ yêu cầu hoặc ví dụ đã được xác nhận, không sao chép từ implementation để test và code cùng hiểu sai. Tác giả báo thời gian test-drive ví dụ mới chưa đến 20 phút; đó là trải nghiệm trong ví dụ, không phải cam kết về tốc độ phát triển.

## Test phụ thuộc production, không phải chiều ngược lại

Chương mở đầu bằng cách Dijkstra mô tả “separation of concerns” trong bài *On the Role of Scientific Thought*: tập trung chú ý vào một khía cạnh đang cần giải quyết và tạm xem các khía cạnh khác là không liên quan từ góc nhìn đó. Điều này không có nghĩa bỏ mặc chúng; ta xử lý các concern trên những đường riêng để không phải trộn mọi quyết định vào cùng một lúc.

*Learning Test-Driven Development* gọi code giải quyết bài toán tiền — `Money`, `Portfolio` và các hành vi của chúng — là production code; test code mô tả cách xác nhận bài toán đã được giải đúng. Hai phần được viết nối tiếp qua red–green–refactor, nhưng dependency chỉ nên đi một chiều: test biết production để kiểm tra hành vi, production không import hay gọi ngược test. Hình 4-1 làm hướng này hiển thị; khi cả hai còn nằm trong một file, dependency tồn tại nhưng bị ẩn.

Hình 4-2 cho thấy hậu quả bằng bộ điều khiển động cơ: khi nhận ra đang chạy kiểm tra khí thải, code chọn bộ tham số ít khí thải; ở chế độ vận hành bình thường, nó chọn bộ tham số hiệu năng cao. Nếu production cố tình hoặc vô tình đổi đường đi khi “biết” mình đang được test, test có thể xác nhận một nhánh sạch trong khi nhánh thực tế chưa được kiểm tra. Chú thích của sách dẫn vụ bê bối khí thải Volkswagen và công trình của Felix Domke để nhắc rằng đây không chỉ là một tình huống tưởng tượng. Bài học không phải là cấm test thay dependency bên ngoài; test có thể truyền fake hoặc stub ở ranh giới. Điều cần giữ là quy tắc production không được dò test để đổi hợp đồng.

Chương 7 của sách kiểm tra lại hướng cạnh này bằng Python: chuyển `Money` và `Portfolio` sang `money.py` và `portfolio.py` làm lộ `NameError` ở test cho tới khi `test_money.py` import cả hai; sau đó `portfolio.py` cũng cần import `Money`. Hình 7-1 thể hiện test dùng production và `Portfolio` dùng `Money`; không có cạnh ngược từ production về test. Cú pháp Python không phải mẫu Go, nhưng đồ thị phụ thuộc vẫn trả lời cùng câu hỏi kiến trúc.

Trong Go, “tách test” không có nghĩa phải tạo module hoặc thư mục package riêng cho mọi test. File có hậu tố `_test.go` bị loại khỏi build package bình thường và được `go test` đưa vào test binary. Nó có thể khai báo cùng package để kiểm tra cả tên unexported, hoặc dùng package name kết thúc bằng `_test` để kiểm tra qua API công khai như một caller bên ngoài. Hai kiểu test khác nhau về quyền nhìn thấy tên, nhưng production vẫn không phụ thuộc vào test. Test không phải một phần của binary production chỉ vì chúng ở cạnh file `.go` trong cùng thư mục.

Ý này có liên hệ với composition root: test hoặc `main` có thể tạo dependency rồi truyền nó vào service. Production giữ logic sử dụng hợp đồng, còn nơi lắp ghép chọn implementation. Tách test ra khỏi production artifact giúp release không phải kéo theo test runner; tách code thành nhiều module riêng lại là quyết định khác, thường chỉ cần khi chúng thực sự có phiên bản, dependency hoặc vòng đời phân phối độc lập.

Sách gọi việc tách phần tạo object khỏi nơi sử dụng là **dependency injection**. Đưa collaborator vào từ constructor hoặc hàm khởi tạo làm nơi dùng không phải tự tìm hay tự tạo một implementation cụ thể; ranh giới ấy giảm coupling và giúp mỗi phần tập trung hơn. DI chỉ hữu ích khi các đơn vị thật sự độc lập về trách nhiệm — bọc mọi hàm trong interface rồi truyền qua nhiều lớp vẫn có thể làm code khó theo dõi.

Hình 4-3 còn phân biệt source code với gói được build và nơi chạy: build server tạo test package và production package; test chạy ở môi trường không phải production, còn production package được đưa tới môi trường production. Chương 13 mới mô tả CI pipeline chi tiết. Với Go, file `_test.go` được đưa vào test binary nhưng không nằm trong binary production; quy ước này không đòi hỏi tách test sang một Go module riêng. Tách artifact, chọn môi trường và tách module là các quyết định liên quan nhưng không đồng nghĩa.

Khi đưa hướng dependency một chiều vào cấu trúc mã, sách gợi ý ba bước thực dụng: đặt test và production code ở các source file riêng để có thể đọc/chỉnh từng phần độc lập; dùng namespace/module/package để nhóm những gì thuộc cùng một mối quan tâm; và để `import`, `require` hay chỉ thị tương ứng thể hiện dependency đang đi theo hướng nào. Tên và thứ tự khai báo cũng nên giúp code tự giải thích ý định. Cách các ngôn ngữ triển khai các bước này khác nhau; phần Go nằm ở các chương tiếp theo, không nên suy syntax của JavaScript hoặc Python thành quy tắc Go.

Ở checkpoint cuối chương, sách thêm hai mục vào feature list: tách test khỏi production code và xem lại test trùng; yêu cầu cộng USD với EUR vẫn còn. Cách thực hiện bước tách được dành riêng cho ba chương kế tiếp: Go dùng package, JavaScript dùng module, Python dùng module theo quy ước từng ngôn ngữ. Tác giả khuyên đọc ba chương theo thứ tự phù hợp với ngôn ngữ ta muốn học, thay vì bắt buộc một lộ trình chung; sách dẫn lại phần “How to Read This Book” ở trang xii. Vì vậy, mục tiêu kiến trúc chung không đồng nghĩa với một cấu trúc thư mục hay cách chia package giống hệt nhau ở cả ba.

Chương này còn dùng hai bài test nhân tiền tệ — USD và EUR — để hỏi liệu cả hai có bảo vệ hành vi riêng không. Nếu xóa một bài mà line coverage vẫn giữ nguyên, không bài nào kiểm tra edge case đặc biệt, và biến thể dữ liệu không bổ sung tài liệu sống, bài còn lại có thể đã đủ. Coverage chỉ cho biết loại đường code được chạy theo metric đang đo; nó không chứng minh hai input tương đương về mọi hành vi. Nếu một loại tiền dùng ký hiệu Unicode hoặc có quy tắc làm tròn khác, bài test riêng có thể bảo vệ một điều kiện mà bài kia không thể hiện. Hãy xóa trùng lặp khi phần thông tin được bảo vệ thực sự trùng, không chỉ vì hai assertion giống nhau.

## Phá vòng phụ thuộc bằng cách đặt hợp đồng ở phía cần nó

Giả sử package nghiệp vụ tự tạo PostgreSQL repository, còn package PostgreSQL cần kiểu `order.Order` để lưu đơn. Nếu cả hai import nhau, ta có đồ thị:

```text
internal/order ─────> internal/postgres
      ^                       │
      └───────────────────────┘
```

Đây là vòng import thật. Go không cho package import trực tiếp hoặc gián tiếp chính nó, nên build dừng với lỗi import cycle. Di chuyển file qua lại nhưng giữ nguyên các cạnh import không giải quyết vấn đề.

Ta có thể đảo chiều bằng một hợp đồng nhỏ trong package nghiệp vụ. Phần dưới là các mảnh cấu trúc để thấy hướng import; chúng không phải chương trình hoàn chỉnh:

```go
// internal/order/service.go
package order

import "context"

type Order struct {
    ID string
}

type Repository interface {
    Save(context.Context, Order) error
}

type Service struct {
    repo Repository
}

func NewService(repo Repository) *Service {
    return &Service{repo: repo}
}
```

```go
// internal/postgres/order_repository.go
package postgres

import "example.com/shop/internal/order"

type OrderRepository struct {
    // db *sql.DB
}

// Phần khai báo method Save và phần thân ghi database được lược bỏ ở đây.
// Một adapter hoàn chỉnh phải có đúng method mà order.Repository yêu cầu.
```

Go không có từ khóa `implements`. Khi command lắp ghép một `*postgres.OrderRepository` vào `order.NewService`, compiler kiểm tra kiểu đó có các method cần thiết hay không. `postgres` biết kiểu nghiệp vụ để chuyển đổi dữ liệu; `order` chỉ biết hành vi lưu mà nó cần. Không cần tạo interface lớn bao phủ mọi method của database driver.

Đồ thị sau lắp ghép là:

```text
cmd/api ─────────────> internal/order
   │                          ^
   └──> internal/postgres ────┘
```

`cmd/api` là composition root: nơi tạo database connection, repository và service rồi nối chúng lại. Package nghiệp vụ không khởi tạo adapter mà nó muốn dùng. Dependency injection ở đây không đòi một framework; nó chỉ có nghĩa là truyền dependency vào thay vì để code nghiệp vụ tự tìm hoặc tự tạo một client cụ thể.

Interface không phải cách duy nhất phá mọi cycle. Khi hai package thật sự chia sẻ một kiểu nhỏ, có thể đặt kiểu đó trong package thứ ba có trách nhiệm đặt tên được. Nhưng package “shared” mới chỉ đáng tồn tại nếu có hợp đồng ổn định và caller thực sự cùng cần nó. Chuyển code tùy tiện sang `common` đôi khi chỉ biến một vòng cycle thành một điểm phụ thuộc ngược ở trung tâm.

## Theo dõi hai thay đổi trên cùng package graph

Theo một lần tạo đơn cụ thể. Giả sử database ban đầu chưa có `O-17`, caller gửi `Order{ID: "O-17"}`, và application đã lắp `order.Service` với PostgreSQL adapter lúc khởi động. Service gọi `Repository.Save(ctx, order)`; adapter chuyển order thành thao tác ghi database. Nếu ghi thành công, database có hàng `O-17`, `Save` trả `nil`, và handler có thể trả kết quả thành công cho caller. Nếu adapter trả lỗi, service chuyển lỗi theo hợp đồng của nó; package `order` vẫn không cần biết driver đã báo lỗi nào. Đây là trace kiến trúc theo giả định, chưa thực thi.

Với đồ thị đã tách, thay quy tắc hủy đơn diễn ra trong capability nghiệp vụ. Nếu quy tắc cần dữ liệu mới như thời điểm giao hàng, `order` có thể mở rộng hợp đồng repository bằng một thao tác có ý nghĩa miền. Đó là thay đổi có chủ đích: package implementation phải đáp ứng hợp đồng mới, còn `cmd/api` tiếp tục lắp ghép chúng. Nếu mỗi quy tắc mới đòi hỏi `order` biết thêm về SQL, driver hoặc transaction API, abstraction đang đặt sai chỗ hoặc hợp đồng còn thiếu thao tác nghiệp vụ phù hợp.

Ví dụ, nếu input là yêu cầu hủy một đơn đã có trạng thái `Shipped`, policy mới có thể trả `ErrAlreadyShipped` trước khi gọi `Repository.Save`. Kết quả đổi từ ghi trạng thái `Canceled` sang lỗi nghiệp vụ và không có lần ghi mới; đây là thay đổi capability nên thuộc `order`. Nếu input vẫn là đơn có thể hủy, luồng thành công gọi repository như trước.

Khi thay PostgreSQL bằng MySQL, đường import của phần lõi không đổi. Điểm lắp ghép chọn adapter mới:

```text
Trước: cmd/api → internal/postgres → internal/order
Sau:   cmd/api → internal/mysql   → internal/order
       cmd/api ─────────────────→ internal/order
```

Phần code SQL, driver, schema và kiểm tra tính tương thích vẫn phải đổi; interface không làm chi phí ấy biến mất. Nó chỉ ngăn sự thay đổi của client bên ngoài tự động buộc luật nghiệp vụ phụ thuộc vào cùng thư viện. Nếu hành vi transaction, lỗi hoặc kiểu dữ liệu của database khác nhau theo cách nghiệp vụ quan sát được, adapter và chính sách cần biểu diễn khác biệt ấy thay vì giả vờ hai client đồng nghĩa.

Go Mistakes đề nghị xem cấu trúc thư mục, package cohesion và cách đặt tên như quyết định ảnh hưởng khả năng hiểu project, đồng thời cảnh báo trước các túi `util`. Cấu trúc `cmd`, `internal` hay `pkg` có thể hữu ích theo nhu cầu, nhưng không phải mẫu bắt buộc mà mọi repository phải sao chép. Bắt đầu từ luồng import và caller thật; tên thư mục chỉ nên ghi lại ranh giới đã có lý do.

## Vì sao “component” cần thêm một tầng suy nghĩ

Trong chương về Component Principles, *Clean Code* nói về các phần được release và dùng như đơn vị triển khai. Chọn class nào thuộc component nào là quyết định quan trọng; Martin nhận xét rằng lâu nay quyết định này thường được đưa ra tùy hứng theo bối cảnh. Ba nguyên tắc cohesion giúp ta có căn cứ hơn, dù không biến việc chia component thành một công thức máy móc:

| Nguyên tắc | Câu hỏi | Xu hướng khi áp dụng |
| --- | --- | --- |
| **REP — Reuse/Release Equivalence** | Người tái sử dụng có nhận đúng một phiên bản ổn định cùng các phần đi kèm không? | Gom những phần thường được dùng và phát hành cùng nhau. |
| **CCP — Common Closure** | Những phần nào thường phải đổi cùng lúc vì cùng một lý do? | Đặt chúng trong cùng component để một lần thay đổi không ép nhiều nhóm release riêng. |
| **CRP — Common Reuse** | Caller có buộc phải phụ thuộc hoặc nhận phần mà nó không dùng không? | Tách phần chỉ một số caller cần, nếu việc tách tạo API/release hữu ích. |

REP và CCP thường đẩy về phía gom; CRP đẩy về phía tách. Không có kích thước đúng cho mọi giai đoạn: khi thư viện mới bắt đầu, khả năng đổi nhanh có thể quan trọng hơn số caller; khi nhiều nhóm dùng độc lập, ranh giới release và phần không cần dùng trở nên đáng kể. REP cũng nhắc người phát hành cần version và thông báo thay đổi để caller biết phiên bản nào tương thích, có gì mới và có nên nâng cấp lúc này không. Go module thường là nơi version và phát hành một nhóm package cùng nhau, còn package là đơn vị code được import. Vì thế câu hỏi của REP không tự động có đáp án “tạo một Go package”; hãy xác định release granule thực tế của project.
### REP: đơn vị tái sử dụng nên khớp đơn vị phát hành

REP viết tắt của **Reuse/Release Equivalence**: hạt tái sử dụng nên là hạt phát hành. Nếu một nhóm class hoặc module thường được dùng cùng nhau, người dùng nên nhận được một phiên bản đã phát hành, biết nó thay đổi ra sao và tự quyết định khi nào nâng cấp. Martin xem version, quy trình release và thông báo thay đổi là một phần của hợp đồng với người tái sử dụng; nếu người dùng không biết phiên bản nào tương thích hoặc bản mới ảnh hưởng gì, “có thể tái sử dụng” chỉ là khả năng trên giấy.

Martin đặt REP trong bối cảnh các công cụ quản lý module như Maven, Leiningen, `tools.deps` và RVM trở nên phổ biến: chúng giúp tạo, version và phát hành nhiều component có thể tái sử dụng. Với ông, đó là lúc lời hứa tái sử dụng trong lập trình hướng đối tượng bắt đầu thành thực tế rộng hơn, chứ không chỉ là mục tiêu trên giấy.

REP không có nghĩa cứ thấy code dùng chung là phải tách package. Những phần được gom cần phục vụ một chủ đề đủ mạch lạc để cùng được phát hành, mô tả và thay đổi. Martin thừa nhận lời khuyên “gom những thứ hợp lý với nhau” còn yếu và chủ quan vì khó mô tả chính xác điều gì gắn kết các phần. Dù vậy, vi phạm thường dễ nhận ra: một component phát hành chung các thứ không liên quan sẽ không “hợp lý” với người dùng, và họ khó đánh giá cao thiết kế đó. CCP và CRP giúp kiểm tra giới hạn của cách gom: xem lý do thay đổi, rồi hỏi caller có bị kéo theo phần họ không dùng không.


### CCP: gom những thứ đổi cùng lý do và cùng thời điểm

**Common Closure Principle (CCP)** nói rằng các class trong cùng component nên thay đổi cùng lúc vì cùng một lý do. Đây là SRP ở cấp component: nếu một quyết định nghiệp vụ buộc nhiều component phải release riêng dù chúng luôn đổi cùng nhau, ranh giới đã biến một lần sửa thành nhiều lần phối hợp. Chẳng hạn, nếu định dạng báo cáo và adapter của nó luôn đổi theo cùng một hợp đồng phát hành, chúng có thể thuộc cùng nhóm; phần không chia sẻ lý do thay đổi nên nằm ngoài.

CCP cũng giải thích vì sao cohesion giúp bảo trì. Khi một component đổi, người duy trì cần kiểm tra và phát hành phần chịu ảnh hưởng cùng các component phụ thuộc trực tiếp; component không phụ thuộc không nên phải kiểm tra lại hay triển khai lại chỉ vì bị gom chung gói release. Với phần lớn ứng dụng, Martin ưu tiên khả năng bảo trì hơn việc tối đa hóa tái sử dụng: component quá nhỏ khiến một thay đổi chung lan qua nhiều release, còn component quá lớn kéo theo phần không liên quan khi sửa cục bộ. REP, CCP và CRP giúp cân bằng theo nhịp thay đổi và cách caller dùng thật.

### CCP và OCP: chỉ đóng trước những thay đổi đáng dự đoán

CCP nối trực tiếp với **Open–Closed Principle (OCP)**. OCP nói rằng phần mềm nên đóng đối với việc sửa đổi nhưng mở cho mở rộng; trên thực tế không thể đóng trước mọi thay đổi có thể xảy ra. Ta phải chọn chiến lược: thiết kế trước những loại thay đổi thường gặp hoặc đã có bằng chứng sẽ đến. Ở cấp component, gom các lớp cùng “đóng cửa” trước một nhóm thay đổi dự kiến để một yêu cầu mới có cơ hội chỉ chạm vào ít component.

Điểm tương tự với SRP khá cụ thể: method đổi vì lý do khác nhau thì có thể thuộc các class khác nhau; class đổi vì lý do khác nhau thì nên được cân nhắc ở component khác nhau. Cụm “cùng thời điểm” cũng quan trọng. Hai lớp có thể cùng phục vụ một chủ đề nhưng biến động rất khác: một phần đổi liên tục theo yêu cầu gấp, phần kia hiếm khi đổi. Martin khuyên tránh gom các phần có tần suất hoặc mức ưu tiên thay đổi chênh lệch lớn, vì mỗi lần release sẽ kéo theo phần ổn định hơn mà người dùng không cần cập nhật.

### CRP: caller không nên nhận phần mình không dùng

**Common Reuse Principle (CRP)** nói: đừng bắt người dùng component phụ thuộc vào thứ họ không cần. Các class thường được dùng cùng nhau mới nên gom chung, vì class tái sử dụng hiếm khi đứng riêng—chúng thường cộng tác để tạo thành một abstraction. Ví dụ của Martin là container và các iterator đi kèm: chúng gắn chặt với nhau và thường được dùng như một bộ.

CRP cũng chỉ ra thứ không nên gom. Giả sử component `A` chỉ cần một module trong component `B`. `A` vẫn phụ thuộc vào phiên bản component `B` nói chung; nếu `B` đổi một phần khác, `A` có thể vẫn phải build, kiểm tra tương thích và phát hành lại dù không quan tâm đến thay đổi ấy. Vì vậy những class đặt chung nên “khó tách rời”: caller có xu hướng cần phần lớn chúng cùng nhau. Nếu caller thường chỉ cần một nửa, component đang gộp hai nhóm tái sử dụng khác nhau và tạo công việc phát hành thừa. CRP nói nhiều hơn về những class không nên ở cùng component hơn là đưa ra danh sách cứng những class phải ở cùng nhau.

CRP là phiên bản tổng quát của **Interface Segregation Principle (ISP)**: ISP tránh bắt caller phụ thuộc vào method không dùng; CRP tránh bắt component phụ thuộc vào module không dùng. Có thể nhớ gọn: **đừng phụ thuộc vào thứ mình không cần**. Với Go, áp dụng câu hỏi này ở API/package và module thật; không mặc định cứ có một importer là cần tách module hay component mới.

### Ba nguyên tắc tạo thành một vùng cân bằng

REP, CCP và CRP có thể kéo cấu trúc theo những hướng khác nhau. REP khuyến khích gom đơn vị được dùng và phát hành cùng nhau; CCP gom phần đổi cùng lý do để việc bảo trì không lan qua nhiều release; CRP tách những phần ít được dùng chung để caller không nhận dependency và lần phát hành thừa.

Hình tam giác ở trang 415 (ghi nhận ý tưởng của Tim Ottinger) gắn mỗi cạnh với chi phí khi bỏ qua đỉnh đối diện:

| Nếu xem nhẹ… | Chi phí dễ xuất hiện |
| --- | --- |
| **REP** | Component khó tái sử dụng như một đơn vị rõ ràng. |
| **CCP** | Một thay đổi nhỏ làm quá nhiều component cùng phải đổi. |
| **CRP** | Quá nhiều lần phát hành không cần thiết vì component chứa phần caller không dùng. |

Đây là cách đọc diagram của Martin; trang 414 có một câu tự mâu thuẫn khi vừa gọi REP và CCP là nguyên tắc gom, vừa gọi CCP là nguyên tắc tách. Định nghĩa ngay trước đó và hình ở trang 415 đều cho thấy nguyên tắc tách là CRP. Ta dùng cách đọc nhất quán với định nghĩa và diagram, đồng thời ghi nhận lỗi chữ trong nguồn.

Không có một điểm cân bằng dùng mãi. Lúc dự án còn nhỏ, nhóm thường ưu tiên khả năng phát triển và sửa nhanh (CCP), chấp nhận tái sử dụng kém hơn; sách đặt giai đoạn này về phía phải của tam giác, nơi nhóm tạm hy sinh khả năng tái sử dụng. Khi dự án trưởng thành và có dự án khác bắt đầu dùng component, cấu trúc dịch dần sang trái để phục vụ thêm các nhóm caller. Đây là cách mô tả áp lực thay đổi theo vòng đời, không phải vị trí chuẩn cho mọi dự án. Ranh giới vì thế cần đi theo cách nhóm phát triển và người dùng thật sự tiêu thụ phần mềm.

Ví dụ, một SDK giao dịch có package `order` và `invoice`. Nếu mỗi lần đổi API đơn hàng đều phải nâng phiên bản của invoice dù không thay đổi, cách release đang gom chúng quá chặt theo góc nhìn người dùng. Nếu hầu hết consumer luôn dùng và nâng hai phần cùng lúc, một module chung có thể hợp lý. Nếu consumer chỉ cần order nhưng phải import package có API invoice hoặc kéo theo dependency không dùng, CRP gợi ý xem lại ranh giới package hay cách chia component. Từng câu trả lời phụ thuộc cách người dùng thật sự dùng và nhận phiên bản; không thể suy ra chỉ từ tên thư mục.

## Khi các component bắt đầu phụ thuộc lẫn nhau

Phần về component coupling chuyển câu hỏi từ “những lớp nào nên ở cùng nhau?” sang “các component nên phụ thuộc nhau ra sao?”. Sách nhấn mạnh đây là thế giằng co giữa khả năng phát triển thuận lợi và thiết kế logic; các lực kỹ thuật, chính trị trong nhóm và mức độ biến động đều có thể làm đồ thị thay đổi. ADP là nguyên tắc đầu tiên để giữ quan hệ ấy có thể quản lý.

### ADP: tránh cảnh “sáng hôm sau mọi thứ đã hỏng”

**Acyclic Dependencies Principle (ADP)** yêu cầu đồ thị phụ thuộc giữa các component không có chu trình. Martin gọi tình huống một lập trình viên làm code chạy được rồi về nhà, sáng hôm sau thấy nó hỏng vì người khác đã sửa phần mình phụ thuộc là *morning-after syndrome*. Khi dự án và nhóm lớn lên, việc nhiều người sửa các source file chung có thể khiến nhiều tuần không có bản build ổn định.

Cách giảm phối hợp trực tiếp là chia môi trường phát triển thành các component có thể phát hành. Nhóm phụ trách component làm xong thì đánh số phiên bản và phát hành cho nhóm khác dùng; họ tiếp tục sửa ở nhánh/khu vực riêng. Consumer có thể giữ bản cũ cho tới khi sẵn sàng nhận bản mới. Tích hợp nhờ đó diễn ra theo từng bước nhỏ thay vì đợi một ngày mọi nhóm nhập toàn bộ thay đổi. Nhưng cách làm này chỉ giữ được độc lập nếu đồ thị component không có cycle.

Trong diagram p.418, component là node và dependency là cạnh có hướng; một **DAG** cho phép lần theo cạnh ngược để tìm ai bị ảnh hưởng khi một component release. Ví dụ, release của `Presenters` ảnh hưởng `View` và `Main`; các component không phụ thuộc vào nó không cần đổi lịch tích hợp. Nhóm `Presenters` có thể build và test component với các phiên bản `Interactors` và `Entities` mà họ đang dùng, không cần cả hệ thống. Khi release toàn hệ thống, thứ tự build theo dependency từ dưới lên: `Entities`, rồi `Database`/`Interactors`, tiếp `Presenters`, `View`, `Controllers`, `Authorizer`, cuối cùng là `Main`.

Một cycle làm các component liên quan thành một cụm phối hợp: không biết build từ đâu trước, khó test và khiến mỗi consumer phụ thuộc vào thay đổi ở cả nhóm. Ví dụ ở trang 419, `User` trong `Entities` cần `Permissions` thuộc `Authorizer`; trong khi `Authorizer` đã đi qua `Interactors` phụ thuộc ngược lại `Entities`. Ba component `Entities`, `Interactors` và `Authorizer` vì vậy bị kéo thành một nhóm có chung rủi ro.

### Phá cycle: đảo dependency hoặc đặt phần chung vào component mới

Sách nêu hai cách. Cách thứ nhất áp dụng DIP: `Entities` định nghĩa hợp đồng cho quyền mà `User` cần; `Authorizer` cung cấp implementation. Mũi tên source dependency quay về phía component cần policy, cắt cạnh làm phát sinh cycle. Trong Go, interface có thể được khai báo nhỏ ở package consumer và package adapter thỏa mãn ngầm—không cần kế thừa như ví dụ Java. Struct model vẫn chỉ chứa dữ liệu; policy và gọi collaborator thuộc service/use case.

Cách thứ hai là tạo component thứ ba mà `Entities` và `Authorizer` đều phụ thuộc; chuyển class/hợp đồng họ cùng cần vào đó. Cách này hợp lý khi phần chung thật sự có một trách nhiệm và vòng đời riêng. Nếu chỉ tạo một túi `common` để giấu các domain vào nhau, ta mới đổi hình dạng cycle chứ chưa đặt được ranh giới. Sau khi tách, hãy kiểm tra lại đồ thị: mỗi component phải phụ thuộc một chiều và toàn hệ thống phải có thứ tự build.

### Component graph là bản đồ build và bảo trì, không phải bản đồ chức năng

Martin gọi cấu trúc phụ thuộc thay đổi theo yêu cầu là *jitter*: có lúc phải tách component mới để phá cycle, có lúc cách dùng lại khiến ranh giới cần dịch chuyển. Vì vậy ông cho rằng ta khó thiết kế sẵn toàn bộ component graph từ trên xuống trước khi có class và module thật. Sơ đồ component chủ yếu trả lời “build và bảo trì phần mềm thế nào?”, không nhất thiết nói “hệ thống có những chức năng nghiệp vụ nào?”.

Khi code bắt đầu tích lũy, graph giúp quản lý build và giữ thay đổi cục bộ. CCP gom phần đổi cùng lý do; cấu trúc phụ thuộc cũng giúp che các policy ổn định, có giá trị cao khỏi phần dễ đổi. Martin đưa hai ví dụ: sửa giao diện cho đẹp không nên buộc đổi business rule; thêm hay chỉnh một báo cáo không nên tác động policy cấp cao. Lúc hệ thống bắt đầu có caller ngoài cần tái sử dụng, CRP ảnh hưởng rõ hơn; khi xuất hiện cycle, ADP buộc nhóm phá vòng và đôi khi thêm component. Graph vì vậy lớn dần cùng thiết kế logic, không phải bản phân cấp nghiệp vụ hoàn chỉnh được chốt ngay ngày đầu. Phần tổng kết cohesion còn nhấn mạnh rằng những lần chỉnh cấu trúc nhỏ nhưng thường xuyên là việc bình thường trong vòng lặp Agile: cấu trúc component cần tiến hóa cùng thay đổi của dự án, thay vì được xem là bản chia cố định.

### Stability là chi phí đổi, không phải tần suất đổi

**Stable** trong SDP không có nghĩa một component ít khi thay đổi. Martin minh họa bằng đồng xu dựng nghiêng: nếu không ai chạm vào thì nó có thể nằm yên lâu, nhưng chỉ cần một lực nhỏ là đổ. Độ ổn định nói về việc cần bao nhiêu công để thay đổi—một chiếc bàn khó lật hơn đồng xu—và là một dải liên tục chứ không phải nhãn có/không. Kích thước, độ phức tạp và độ rõ của code cũng ảnh hưởng; ở đây sách tập trung vào một yếu tố: số component khác phụ thuộc vào ta.

Nếu nhiều component dựa vào một component, đổi nó đòi hỏi xử lý tương thích ở nhiều nơi nên nó “khó di chuyển”. Martin gọi component `X` có ba component phụ thuộc nhưng bản thân không phụ thuộc nơi nào là vừa **responsible** (chịu trách nhiệm với caller) vừa **independent**—hình ảnh một người trưởng thành. Ngược lại, `Y` không có caller nhưng phụ thuộc ba nơi khác: nó không có lý do giữ API ổn định và còn nhận nhiều nguồn áp lực thay đổi, nên sách ví nó như một thiếu niên. Đây là ẩn dụ về cấu trúc dependency, không phải đánh giá đội ngũ hay chất lượng nghiệp vụ.

### Đo instability bằng fan-in và fan-out

Fan-in là số module bên ngoài component phụ thuộc vào module bên trong nó; fan-out là số module bên trong component phụ thuộc ra ngoài. Sách tính **instability** `I = fan-out / (fan-in + fan-out)`, nằm trong `[0, 1]`: `I=0` nghĩa component ổn định nhất theo đồ thị này, `I=1` nghĩa bất ổn nhất. Ví dụ `Cc` có ba class bên ngoài dùng class bên trong (`fan-in=3`) và class bên trong `Cc` phụ thuộc ra một class bên ngoài (`fan-out=1`), nên `I=1/4`.

`I` đo vị trí tương đối trong đồ thị, không đo tần suất code đổi, độ tốt của thiết kế hay số giờ công tuyệt đối. Nếu fan-in và fan-out đều bằng 0 thì công thức không xác định. Martin từng gọi hai chiều này là efferent/afferent coupling (`Ce`/`Ca`); footnote giải thích ông đổi sang tên dễ đọc hơn là fan-out/fan-in, và tự nhận cách gọi cũ hơi phô trương. Trong Go, importer và package dependency có thể giúp ước lượng graph, nhưng không nên chuyển cách đếm class-per-file trong ví dụ Java/C++ thành quy tắc cho package.

SDP đặt hướng: component nên phụ thuộc vào component có `I` thấp hơn nó. Nói cách khác, **I giảm dần theo chiều dependency**. Một hệ thống đúng SDP vẫn cần cả component dễ đổi lẫn component ổn định; nếu tất cả đều `I=0`, không chỗ nào có thể đổi thuận tiện. Sách thường vẽ phần dễ đổi ở trên, phần ổn định ở dưới; mũi tên đi lên là dấu hiệu vi phạm SDP (và nếu tạo vòng thì cả ADP).

### Đảo dependency để giữ component dễ đổi

Ví dụ `Stable` phụ thuộc `Flexible` minh họa cái giá ẩn của một cạnh: dù `Flexible` được thiết kế để đổi dễ, dependency từ phần ổn định khiến mọi thay đổi ở nó phải xử lý cả `Stable` và các caller của `Stable`. Nó không còn dễ đổi chỉ nhờ tên gọi hay ý định ban đầu. Martin dùng DIP để chặn cạnh đó: tạo hợp đồng `US` trong component ổn định `UServer`, khai báo đúng những method mà `U` cần; implementation `C` ở `Flexible` thỏa hợp đồng. `Stable` và `Flexible` cùng phụ thuộc vào `UServer`, có `I=0`, nên mũi tên đi về phía ổn định.

Trong Go, interface thường nên nằm ngay package consumer để mô tả đúng nhu cầu của `U`; implementation ở package kia tự thỏa interface. Hình `UServer` là giải pháp component của sách, không phải lệnh tạo package chỉ chứa interface cho mọi dependency. Martin lưu ý component chỉ chứa interface thường hữu ích trong ngôn ngữ static như Java/C#, nơi abstraction cần được khai báo tường minh; với Ruby/Python, ông xem dependency graph đơn giản hơn vì không cần khai báo và kế thừa interface. Go nằm ở phía có kiểu tĩnh nhưng dùng implicit satisfaction, nên package consumer có thể định nghĩa interface nhỏ ngay tại chỗ. Dùng ranh giới riêng khi nó có version, caller và lý do thay đổi độc lập; còn model vẫn là dữ liệu thuần.

### Component ổn định cần abstraction để còn mở rộng

SAP nối ổn định với **abstractness**. Policy nghiệp vụ và kiến trúc cấp cao nên ở component ổn định để phần dễ đổi không làm chúng lung lay; nhưng nếu component ổn định chỉ có implementation cứng, nó khó thích nghi. OCP gợi ý cách mở rộng mà không sửa policy: giữ abstraction ở ranh giới ổn định, để implementation thay đổi phía ngoài. Theo SAP, component càng ổn định thì cần có mức abstraction tương xứng; component rất dễ đổi thường nên cụ thể để code bên trong có thể đổi trực tiếp.

Martin xem SDP kết hợp SAP là DIP ở cấp component: dependency đi theo hướng ổn định (SDP), mà ổn định nên gắn với abstraction (SAP), nên dependency đi về phía abstraction. Sách mở đầu phép đo `A = Na / Nc`: `Na` là số interface và class trừu tượng, `Nc` là tổng số class trong component. Các miền giá trị và cách đọc hình học của `A`, `I` còn tiếp tục ở block sau; không biến tỷ lệ này thành quota interface Go.

Các nguyên tắc coupling của component cũng hữu ích nếu giữ đúng tầng:

- **ADP — Acyclic Dependencies Principle:** áp dụng vào đúng graph đang xét; phần trên đã lần theo một component DAG và cách phá cycle. Trong Go, package import cycle bị cấm ở tầng source, nhưng không phải mọi cạnh giữa module đều là lỗi. Nếu hai package cần gọi trực tiếp nhau, xem lại trách nhiệm hoặc đặt contract nhỏ ở phía cần nó.
- **SDP — Stable Dependencies Principle:** hướng phụ thuộc nên đi về phía thành phần khó đổi hơn. Số caller bên ngoài làm việc thay đổi API khó hơn; số dependency đi ra làm phần implementation dễ bị ảnh hưởng bởi thay đổi ở nơi khác hơn. Sách mô tả độ bất ổn tương đối bằng `I = Ce / (Ca + Ce)`, trong đó `Ce` là dependency đi ra (fan-out) và `Ca` là dependency đi vào (fan-in). `I` gần 0 diễn tả component có nhiều phụ thuộc vào nó; gần 1 diễn tả component phụ thuộc nhiều hơn vào nơi khác. Đây là thước đo cấu trúc tương đối của sách, không phải điểm chất lượng Go. Khi cả hai số bằng 0, công thức không xác định; không cần bịa một giá trị để xếp hạng package.
- **SAP — Stable Abstractions Principle:** một component rất ổn định nhưng chỉ có implementation cứng có thể khó mở rộng; một component trừu tượng nhưng không ai cần dùng có thể chỉ tạo thêm điều hướng. Sách dùng tỷ lệ class/interface trừu tượng và “main sequence” để suy nghĩ về vùng quá cứng hoặc trừu tượng vô ích. Go có interface và type composition, nhưng ta không nên chuyển các tỷ lệ hướng class sang package rồi lập quota interface. Hãy hỏi abstraction nào giữ hợp đồng ổn định khi một chi tiết thật sự có thể thay đổi.

### Hai vùng loại trừ: cứng khó đổi và trừu tượng không ai cần

Trên biểu đồ của Martin, `I` nằm trên trục ngang, còn `A` nằm trên trục dọc. Vì vậy điểm `(I,A)=(0,1)` là component vừa ổn định vừa trừu tượng; `(1,0)` là component rất dễ đổi và hoàn toàn cụ thể.

**Zone of Pain** nằm quanh `(0,0)`: component vừa khó đổi vì nhiều nơi phụ thuộc, vừa cụ thể nên không có điểm mở rộng. Schema database là ví dụ: nó cụ thể, được nhiều code phụ thuộc và lại thay đổi theo nhu cầu, nên đổi schema thường kéo theo nhiều công việc tương thích. Martin phân biệt độ ổn định cấu trúc `I` với **volatility**—khả năng một yêu cầu thực sự làm component thay đổi. Ông xem volatility như trục thứ ba: component cụ thể và ổn định nhưng hầu như không bao giờ đổi không gây nhiều đau; vùng này nguy hiểm nhất khi component cũng volatile.

Đoạn về `String` trong nguồn có một điểm không khớp: Martin viết một thư viện tiện ích cụ thể có `I=1`, rồi lấy `String` được nhiều nơi dùng làm ví dụ về thứ khó đổi vì sẽ gây hỗn loạn. Theo định nghĩa fan-in/fan-out ngay trước đó, được nhiều component phụ thuộc thường làm fan-in tăng và `I` giảm. Ta giữ lại ý quan trọng rằng volatility khác với `I`, nhưng không ghi con số `I=1` của ví dụ này như một kết luận nhất quán với công thức.

**Zone of Uselessness** nằm quanh `(1,1)`: component rất bất ổn nhưng lại nhiều abstraction mà không có caller cần giữ. Ví dụ là interface không có implementation, abstract class còn sót lại không ai dùng, hoặc interface có vài implementation nhưng không có code nào gọi. Component nằm sâu trong vùng này thường có một phần đáng kể kiểu abstraction thừa; đó là tín hiệu xem lại, không phải lý do xóa interface tự động.

### Main sequence và khoảng cách D: dấu hiệu để xem lại

Đường chéo nối `(I,A)=(1,0)` với `(0,1)` có phương trình `A + I = 1`; Martin gọi nó là **main sequence** (ông cũng tự nhận đang mượn một thuật ngữ lớn của thiên văn học). Trên đường này component được phụ thuộc tương ứng với mức trừu tượng của nó và phụ thuộc vào nơi khác tương ứng với mức cụ thể. Nó không quá trừu tượng so với độ ổn định, cũng không quá bất ổn so với độ cụ thể. Sách muốn phần lớn component nằm ở hai đầu hợp lý; trong hệ thống lớn, một phần nhỏ có thể nằm giữa hoặc gần đường này.

Khoảng cách đến đường là `D = |A + I - 1|`, từ 0 đến 1: `D=0` nghĩa nằm ngay trên main sequence; `D=1` xa nhất có thể. Footnote 9 cho biết Martin từng ký hiệu là `D'` rồi đổi tên thành `D`. Component có `D` xa 0 là lý do để xem lại cấu trúc và bối cảnh thay đổi, không phải lệnh refactor dựa trên một ngưỡng số cố định.

Kết luận Chương 20 đặt giới hạn thực tế cho mọi metric: biết lý thuyết có ích, nhưng Martin không thường xuyên thu thập số liệu, tính hết công thức rồi vẽ biểu đồ. Phần lớn lúc ông đánh giá component bằng cách hình dung mức ổn định và trừu tượng; ở vài trường hợp cực đoan, phép tính có thể hữu ích, và trong hệ thống lớn IDE có thể tính sẵn các con số để xem lại. Đây là lăng kính để đặt câu hỏi, không phải bài tập phải làm với mọi package Go. Footnote 8 cũng cho biết “main sequence” là cách mượn tên có chủ ý, không phải một định luật tự nhiên về code.

Không phải component nào cũng cần ổn định. Một adapter hoặc command ít caller có thể nằm ở phía dễ đổi; điều ta cố gắng tránh là để phần dễ đổi buộc phần ổn định hơn phải biết mọi chi tiết của nó. Chương này cũng lưu ý rằng component graph không nhất thiết là bản đồ phân cấp nghiệp vụ được vẽ từ trên xuống. Khi khả năng sản phẩm thay đổi, ranh giới component có thể “rung chuyển” rồi cần được điều chỉnh; kiến trúc cần tiến hóa cùng các yêu cầu thay vì khóa cứng vào sơ đồ đầu tiên.

Các nguyên tắc trên không có nghĩa package domain luôn đứng yên, cũng không yêu cầu tạo `interfaces` package trung tâm. Một package nhiều caller có thể vẫn phải đổi khi nghiệp vụ đổi; một package ổn định vẫn có thể cần implementation mới. Chúng là câu hỏi để phát hiện nơi thay đổi sẽ lan rộng, rồi cân bằng giữa cohesion và dependency cost.

## Khi package `util` trở thành đường phụ thuộc ngược

Lúc đầu, một nhóm đặt `NormalizeID`, `FormatOrder` và `LoadConfig` trong `internal/util` vì chúng đều “dùng chung”. Sau đó `order` gọi `util.NormalizeID`, còn `util` cần kiểu `order.Order` để `FormatOrder` biết các field của đơn hàng. Đồ thị biến thành `order → util → order`, hoặc buộc nhiều package nghiệp vụ import một túi chung có hiểu biết ngược về domain.

Hãy đặt hành vi gần dữ liệu và chính sách có quyền định nghĩa nó:

- Chuẩn hóa mã đơn thuộc domain `order` nếu quy tắc là một phần hợp đồng của mã đơn.
- Đọc cấu hình thuộc package có trách nhiệm diễn giải cấu hình; không trộn nó với định dạng order chỉ vì cả hai đều được gọi nhiều nơi.
- Hàm xử lý thật sự phổ quát, độc lập với domain và có caller đa dạng có thể xứng đáng là package riêng, với tên nói rõ nó làm gì.

Package chung không xấu chỉ vì có nhiều importer. Fan-in lớn có thể là dấu hiệu API hữu ích, nhưng cũng làm mọi thay đổi ở đó có phạm vi ảnh hưởng lớn. Trước khi tạo package “dùng chung”, hãy trả lời: ai sở hữu quy tắc này, caller nào cùng cần nó, và nếu hành vi đổi thì nhóm nào phải đổi theo? Nếu chỉ trả lời được “nhiều nơi gọi”, tên package chưa nói lên trách nhiệm.

## Tự kiểm tra: hai thay đổi, một ranh giới

`internal/order` xử lý quy tắc nghiệp vụ; `internal/postgres` và `internal/mysql` lưu đơn; `cmd/api` khởi tạo các thành phần. Hôm nay ta thêm khả năng hủy đơn đã giao. Tháng sau ta thay PostgreSQL bằng MySQL. Phần nào dự kiến đổi trong từng lần?

**Lời giải:** quy tắc hủy đơn cần đổi trong package nghiệp vụ và có thể cần một method repository mới nếu cập nhật dữ liệu đòi hỏi thao tác đó. Thay client cần đổi adapter cùng phần wiring trong `cmd/api`; `order` chỉ đổi nếu hợp đồng nghiệp vụ hoặc semantics quan sát được thực sự thay đổi. Nếu `order` phải import `postgres`, dependency đã đi sai chiều. Nếu `util` phải import `order` còn `order` cũng import `util`, package cycle và tên chung đang che một ranh giới chưa được đặt đúng.

**Câu hỏi chuyển giao:** một package `util` có hàm được ba package gọi. Điều đó có đủ chứng minh nó nên là package riêng không?

**Lời giải:** chưa. Ba caller cho ta biết có tái sử dụng, nhưng chưa biết các caller có cùng trách nhiệm, cùng cách hiểu hợp đồng hoặc cùng lý do thay đổi không. Nếu hàm thuộc một khái niệm miền, đặt nó trong package sở hữu khái niệm ấy. Nếu nó thật sự độc lập, đặt tên package theo hành vi và giữ dependency hướng ra các thư viện nền, không kéo domain của caller vào package chung.

## Nguồn và phạm vi

- Robert C. Martin, *Clean Code*, 2nd ed., Ch.13, PDF pp.314–321 (the closing UML figure begins on p.322): extract predicates, recognize feature envy, move behavior while reassessing responsibility, judge OCP by real changes, and use Strategy to isolate late-fine policies. This is a Java design example; Go packages and repository plain-data models retain their own boundaries. Full Go policy mapping is in [the Strategy note](/vi/notes/go/strategy-functions-and-composition/).
- Robert C. Martin, *Clean Code*, 2nd ed., Ch.13, PDF pp.306–313: class/module và file, heuristic/characteristic, bốn quy tắc thiết kế của Kent Beck, SRP, cân bằng kích thước đơn vị, cùng ví dụ HoldingService về policy checkout/check-in, ngày đến hạn và trả trễ. Các ví dụ Java được chuyển thành cách suy nghĩ về package và service Go; không dùng làm quota class/file hay lý do đặt business method vào model.
- *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, Ch.4, PDF pp.87–94, Ch.6 pp.105–107 và Ch.7 pp.121–124: tách test khỏi production code, làm rõ dependency qua module/package và giữ hướng phụ thuộc một chiều. Ví dụ JavaScript/Python chỉ củng cố nguyên tắc; không chuyển syntax import/export hay cách nạp module của chúng thành cơ chế Go, và không hiểu sách là yêu cầu phải tạo module test riêng.
- *Clean Code*, 2nd ed., Ch.13, PDF pp.306–327: phân biệt class/module với file, tổ chức hành vi theo trách nhiệm, chi phí abstraction và các giới hạn của việc tách đơn vị nhỏ. Phần trước tiêu đề “Enter AI” trên p.326 nói về sub-behavior có thể kiểm tra độc lập; bài này dùng nó trong giới hạn đó. Mục “Enter AI” và “It Will Be Wrong” trên pp.326–327 được chuyển sang bài refactor giữ hành vi. Các ví dụ class của sách không được đổi thành quota package Go.
- *Clean Code*, 2nd ed., Ch.3, PDF pp.65–69: tiến trình tăng yêu cầu của `Statement.rent` và lần tách đầu tiên thành các hàm giá/giảm giá/thuế minh họa việc nhóm quyết định theo lý do thay đổi; pp.70–75: dữ liệu Java `enum`, ranh giới module, cây thư mục và giả định tăng trưởng cho thấy một cách giảm các điểm phải sửa mà vẫn phải cân nhắc dependency, compile cost và chi phí điều hướng; p.80: YAGNI là câu hỏi để cân chi phí của đầu tư tương lai trong một bối cảnh tăng trưởng có bằng chứng, không phải lệnh cấm chuẩn bị; pp.82–95: `CatalogItem`, `Bonus` và `RentalReceipt` cho thấy điểm mở rộng quanh biến thiên mặt hàng/chính sách, đồng thời để lộ chi phí của dữ liệu chung và indirection. Đây là các thiết kế minh họa theo nhu cầu cụ thể, không phải quota package hay interface cho Go.
- *Clean Code*, 2nd ed., Ch.20, PDF pp.405–428: lịch sử component; REP/CCP/CRP, strategic closure, volatility và tension diagram; ADP, morning-after syndrome, component DAG, thứ tự build và hai cách phá cycle. Trang 414 có một câu gọi CCP là nguyên tắc exclusive ngay sau khi mô tả REP/CCP là inclusive; định nghĩa CRP cùng diagram p.415 làm rõ đây là lỗi chữ. Các nguyên tắc được áp dụng theo ranh giới package, module và deployment thật của Go. R0421 kiểm tra graph phát triển sau khi có code, độ ổn định là chi phí đổi, fan-in/fan-out, hướng I giảm và quan hệ giữa SDP/SAP. R0429 hoàn tất A/I, hai vùng loại trừ, main sequence, metric D, volatility và giới hạn thực hành của phép tính.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch.2, #12–#13, PDF pp.66–70: cấu trúc project/package, tổ chức package theo trách nhiệm và package tiện ích. Danh sách thư mục trên p.66 là một mẫu cộng đồng, không phải chuẩn Go; pp.67–68 bàn về cohesion, consistency và nguy cơ tạo package `util`; pp.69–70 đưa ra ví dụ tập chuỗi, tên package cụ thể và trade-off của việc chia nhỏ. #14 về package-name collisions được giải thích ở [bài tên gọi, hàm và comment](/vi/notes/go/clean-go-naming-functions-and-comments/); các mục còn lại trong chương được giao cho note tương ứng.
- [Go Modules Reference](https://go.dev/ref/mod), [Organizing a Go module](https://go.dev/doc/modules/layout), [vendoring](https://go.dev/ref/mod#vendoring), [Go language specification: packages](https://go.dev/ref/spec#Packages), [Go Blog: package names](https://go.dev/blog/package-names), [Effective Go: package names](https://go.dev/doc/effective_go#package-names), [Go Code Review Comments: package names](https://go.dev/wiki/CodeReviewComments#package-names), [Go FAQ: multifile packages and testing](https://go.dev/doc/faq#Packages_and_Testing), [package `testing`](https://pkg.go.dev/testing), [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html), [Google Go Best Practices: package size and utility names](https://google.github.io/styleguide/go/best-practices.html), and Russ Cox’s [“this is not a standard Go project layout”](https://github.com/golang-standards/project-layout/issues/117). These sources were checked on November 28, 2026.

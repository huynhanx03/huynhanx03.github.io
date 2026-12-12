---
title: "CI, chu kỳ thay đổi và an toàn phát hành"
category: "Go"
tags: ["golang", "ci", "continuous-delivery", "release", "feature-flags"]
description: "Theo dõi một thay đổi từ tích hợp và kiểm tra đến triển khai, mở tính năng, theo dõi và phục hồi khi có sự cố."
updated: 2026-11-27
translationKey: "go/continuous-delivery-ci-and-change-safety"
---

Một nhóm vừa thêm kiểm tra mới vào API chuyển tiền. Bộ test chạy xanh trên máy của người viết. Nhưng ứng dụng cũ vẫn gọi API với payload trước đây; nếu lần triển khai đầu tiên đột nhiên từ chối những request đó, một bản build xanh vẫn có thể làm khách hàng không chuyển được tiền.

Để hiểu chuyện này, ta cần theo dõi cả đường đi của thay đổi: nó được tích hợp với code của nhóm ra sao, những kiểm tra nào chạy, artifact nào được tạo, artifact đó được triển khai vào đâu, rồi tính năng được mở cho ai. CI, triển khai và phát hành là những bước liên quan nhau, nhưng mỗi bước trả lời một câu hỏi khác nhau.

## 1. Tích hợp liên tục giải quyết vấn đề gì?

Khi mỗi người giữ một thay đổi quá lâu, code của họ dần xa khỏi code của cả nhóm. Trong thời gian đó, API có thể đổi, file chung có thể được sửa và một quyết định thiết kế có thể đã được cập nhật. Đến lúc gộp lại, ta phải giải quyết nhiều khác biệt cùng lúc; nếu thiếu test đáng tin cậy, rất khó biết lỗi đến từ thay đổi nào.

**Tích hợp liên tục** (continuous integration, CI) là kỷ luật đưa thay đổi vào luồng chung thường xuyên và tự động kiểm tra phiên bản đã tích hợp. Máy chủ CI làm phần việc lặp lại, nhưng bản thân việc cài một công cụ CI không khiến nhóm tự nhiên tích hợp tốt hơn. Nhóm vẫn phải giữ thay đổi đủ nhỏ, tích hợp đủ thường xuyên và xử lý tín hiệu kiểm tra. Chương 13 lấy nhịp ít nhất mỗi ngày làm mốc thường gặp cho việc tích hợp; hãy hiểu đây là cadence mà sách đề xuất để giảm thời gian sống riêng của thay đổi, không phải lịch phù hợp cho mọi nhóm. Chương cũng nhấn mạnh rằng nếu thiếu kiểm thử tự động thì CI mất nền tảng phản hồi: nhóm không thể thường xuyên gộp thay đổi rồi nhanh chóng biết phiên bản kết hợp còn giữ hành vi đúng hay không.

Phần mở đầu gọi sự rối dần lên của phần mềm là **software entropy** và xem continuous delivery là một cách chống lại sự xuống cấp ấy. CI là thực hành liên quan, xuất hiện sớm hơn và là bước đầu trên lộ trình tới continuous delivery; hai thuật ngữ không đồng nghĩa. Sách ghi nhận Grady Booch đặt nền cho cách gọi CI, rồi Kent Beck, Martin Fowler, Jez Humble và David Farley tiếp tục phát triển nó. Chú thích của chương dẫn cách Fowler mô tả việc các thành viên tích hợp công việc thường xuyên, thường ít nhất mỗi ngày. Đây là phần lịch sử và cách định khung của tác giả; điều ta cần áp dụng là rút ngắn thời gian thay đổi sống tách biệt và giữ phản hồi kiểm thử đủ tin cậy.

## 2. CI không đồng nghĩa với “có workflow”

Một workflow có thể chạy lệnh build mỗi đêm mà nhóm vẫn để nhánh tách khỏi `main` hàng tuần. Khi ấy công cụ đang tự động hóa một đợt kiểm tra trễ; nó không rút ngắn khoảng thời gian hai dòng code sống riêng.

CI có ý nghĩa khi mỗi lần tích hợp cho ta phản hồi đủ sớm về phiên bản kết hợp. Việc đó thường gồm lấy đúng revision, chuẩn bị môi trường, build, chạy các kiểm tra phù hợp và công bố kết quả. Nếu có bước bị bỏ qua, bị tắt khi thất bại, hoặc chạy trên commit khác với commit dự định đưa lên môi trường thật, dấu xanh không trả lời được câu hỏi ta nghĩ nó trả lời. Với lập luận của chương, test tự động là điều kiện để vòng tích hợp thường xuyên có thể phản hồi đáng tin: một workflow chỉ biên dịch rồi báo xanh chưa cho biết hành vi có bị phá vỡ hay không.

## 3. Theo một thay đổi từ code đến người dùng

Một đường đi thường gặp có thể hình dung như sau:

```text
thay đổi nhỏ → tích hợp vào nhánh chung → CI kiểm tra → tạo artifact
            → triển khai artifact vào môi trường kiểm tra
            → triển khai production → mở tính năng → quan sát kết quả
```

Mỗi mũi tên chuyển giao một trạng thái. CI cho biết một tập kiểm tra đã chạy trên một revision và môi trường cụ thể. Artifact là thứ được tạo từ lần build ấy. Triển khai đưa artifact vào một môi trường. Phát hành là lúc hành vi mới được cung cấp cho người dùng. Nếu ta dùng cùng một từ “release” cho tất cả các bước này, ta sẽ khó tìm ra phần nào cần được phê duyệt, kiểm chứng hay hoàn tác.

Hình 13-1 trong *Learning Test-Driven Development* cũng vẽ CI, môi trường không production và production thành các tầng. Chương dùng tên continuous deployment và continuous delivery theo cách trình bày riêng của hình; ở đây ta tách rõ nghĩa của hai thuật ngữ ở mục 19. Hãy đọc hình như bản đồ tư duy về việc chuyển artifact qua các bước xác minh, không phải sơ đồ chuẩn bắt buộc cho mọi pipeline.

Có thể đọc các bước trong hình theo thứ tự sau:

| Chặng | Việc xảy ra | Điều cần theo dõi |
| --- | --- | --- |
| Theo dõi thay đổi | Máy chủ build phát hiện một cập nhật trong version control và phân việc cho agent | Agent phải lấy đúng revision cần kiểm tra |
| Build và CI | Agent lấy source, biên dịch, chạy test, tạo binary/tài liệu/dữ liệu cần thiết rồi báo thành công hoặc lỗi ở từng bước | Kết quả phải gắn với revision và môi trường đã chạy |
| Lưu artifact | Đầu ra được giữ lại trong repository phù hợp để các chặng sau lấy dùng | Không nhầm source với sản phẩm được build từ source |
| Triển khai không production | Kiểm tra môi trường và artifact, deploy, cập nhật dữ liệu nếu quy trình cần, chạy kiểm tra sau deploy và báo từng bước | Đạt ở runner chưa tự chứng minh môi trường đích đã sẵn sàng |
| Đưa tới production | Kiểm tra và phê duyệt môi trường/artifact, triển khai, cập nhật dữ liệu, chạy test tại production rồi chuyển người dùng theo kế hoạch như blue-green hoặc canary | Cần biết lúc nào artifact chỉ được deploy và lúc nào hành vi được release |

Tên chặng và mức tự động hóa thay đổi theo hệ thống. Hình giúp ta theo dõi việc chuyển revision, artifact và bằng chứng giữa các bước; nó không yêu cầu mọi tổ chức phải có đúng năm dịch vụ tách biệt.

## 4. Vòng phản hồi ngắn giúp thu nhỏ vùng cần tìm lỗi

Giả sử một thay đổi gồm 40 commit của nhiều tuần làm việc, chạm API, schema và quy trình deploy. Nếu kiểm tra đỏ, ta có một vùng tìm lỗi rộng. Nếu cùng công việc được chia thành vài thay đổi tự mô tả, mỗi lần tích hợp có kiểm tra phù hợp, ta thường biết lỗi xuất hiện quanh bước nào hơn.

Chu kỳ ngắn còn giúp người khác nhìn thấy hướng thay đổi sớm. Họ có thể phát hiện hợp đồng API đang lệch, yêu cầu còn thiếu hoặc hai nhóm đang sửa cùng một ranh giới trước khi phần việc phụ thuộc chồng lên nhau. CI rút ngắn vòng phản hồi; nó không thay thế trao đổi thiết kế khi nhóm chưa thống nhất điều cần xây.

Trong Chương 31, tác giả gọi việc tích hợp thường xuyên—có thời điểm ông mô tả là commit mỗi vài phút—là **continuous integration**. Nhịp này chỉ an toàn khi nhóm có bộ unit test đáng tin: nếu không, lỗi merge có thể làm hỏng code của người khác mà không bị phát hiện. Commit và tích hợp thường xuyên làm phần khác biệt cần xem xét nhỏ hơn; chúng không loại bỏ merge, lỗi hay nhu cầu kiểm thử. Tác giả mở rộng nguyên tắc “đừng cản trở tiến độ người khác” ra mọi chu kỳ: từ edit/compile/test, đến commit, iteration và sprint, chứ không chỉ lần phát hành production.

## 5. Lịch sử quản lý mã nguồn minh họa chi phí của chu kỳ dài

Chương 31 của *Clean Code, Second Edition* lần theo cách nhóm quản lý mã nguồn khi nhiều người dần cần sửa cùng một hệ thống. Đây là dòng thời gian khái quát của tác giả, không phải lịch sử kỹ thuật đầy đủ hay tài liệu khuyến nghị dùng một công cụ cụ thể.

Ở Chương 13, tác giả còn đưa ra một checklist để đánh giá version-control system. Bảy khả năng được xem là tối thiểu trong cách trình bày của sách: lưu và dựng lại một cây file tùy ý; cho cả nhóm dùng chung một repository; giữ được lịch sử file đã xóa, di chuyển hoặc đổi tên; tạo các phiên bản rời rạc theo thứ tự thời gian; quyết định nhất quán một lần push có được chấp nhận hay không; truy vấn các thay đổi mới; và cung cấp CLI cho thao tác push, pull, truy vấn. Bốn điều được xem là đáng mong muốn: nhánh độc lập; hỗ trợ xử lý conflict; mọi chức năng cốt lõi có thể gọi từ CLI để tự động hóa; và có GUI tùy chọn để người dùng dễ tiếp cận.

Đây là checklist thiết kế được nêu trong sách, không phải một chuẩn chứng nhận VCS hiện đại. Nó giúp nhóm đặt câu hỏi cụ thể: hệ thống có giữ được lịch sử và trạng thái chung không, có báo kết quả push rõ ràng không, và thao tác lặp lại có thể đưa vào script không? Một GUI có thể giúp người dùng bắt đầu, nhưng không thay được khả năng tự động hóa khi pipeline cần gọi cùng thao tác một cách lặp lại.

**Thẻ đục lỗ và băng từ.** Trong thập niên 1950–1960 theo lời kể của chương, mã nguồn nằm trong bộ thẻ mà một người đang cầm hoặc cất trong ngăn kéo/tủ. Hai người khó sửa cùng một module, nên cũng không có merge theo nghĩa hiện nay; đổi lại, một người có thể giữ cả bộ mã cho đến khi xong dự án. Ảnh p.561 cho thấy bộ thẻ trên tay người dùng. Khi mã chuyển sang băng từ trong thập niên 1970, nhóm dùng edit deck—các thẻ lệnh thêm, thay hoặc xóa dòng—để tạo cuộn băng mới. Bản cũ vẫn nằm trên giá, nên có thể bị người khác lấy làm master và áp thay đổi lên sai phiên bản. Cách phòng tránh ban đầu là người sửa giữ cuộn master bên mình đến khi hoàn tất chỉnh sửa và kiểm thử. Quản lý phiên bản lúc này dựa vào sự chiếm hữu và quy ước con người, chưa có phần mềm chuyên dụng.

**Bảng ghim và module.** Khi chương trình được chia thành nhiều file/module và nhiều lập trình viên cần làm song song, giữ cả cuộn master không còn tiện. Nhóm trong câu chuyện đặt nhãn từng module lên bảng và dùng màu ghim riêng để báo ai đang sửa phần nào. Một người lấy master, sao ra băng riêng, chỉ sửa module đã nhận, biên dịch và kiểm thử, rồi tạo một master mới thay module đó bằng phiên bản của mình và tháo ghim. Ảnh ở pp.563–564 cho thấy các nhãn module cùng những ghim màu xanh, đỏ, vàng và trắng. Cách này cho phép người khác làm ở module khác, nhưng chỉ hiệu quả vì cả nhóm làm cùng lab, thường xuyên nói chuyện và cùng biết trạng thái code; ghim chỉ là lời nhắc hỗ trợ sự phối hợp đó. Merge vẫn khó chịu, và nhóm có thể tránh một số merge nhờ báo nhau sớm. Khi xuất hiện đĩa luôn trực tuyến, PDP-11/VAX, trình soạn thảo màn hình và nhiều terminal cùng lúc, nhóm lên 20–30 người và có hàng trăm module; bảng không đủ màu ghim lẫn chỗ để theo dõi.

**Khóa file rồi đến merge đồng thời.** Theo mốc năm của chương, Marc Rochkind viết SCCS năm 1972, ban đầu bằng SNOBOL rồi viết lại bằng C; bản C trở thành một phần của Unix trên PDP-11. SCCS khóa từng file để người khác không sửa đến khi người giữ khóa xong. RCS của Walter Tichy xuất hiện năm 1982, vẫn làm việc theo từng file thay vì hiểu cả project; tác giả nói nó được xem là cải tiến và nhanh chóng trở thành hệ thống tiêu chuẩn thời đó. Cả hai thể hiện **pessimistic locking**: tránh sửa đồng thời bằng cách buộc người khác chờ. CVS năm 1986 mở rộng quản lý sang toàn project và đưa vào **optimistic locking**: nhiều người có thể checkout rồi sửa cùng file; hệ thống ghép những thay đổi không xung đột và báo khi không thể merge. Thời gian chờ giảm, nhưng xung đột thực sự vẫn cần người giải quyết. Sau đó có hàng trăm hệ thống, và lựa chọn locking đôi khi trở thành cuộc tranh luận như niềm tin. Footnote của sách gọi SNOBOL là ngôn ngữ xử lý chuỗi từ thập niên 1960; các mốc và đánh giá công cụ ở đây vẫn là bản tóm lược của tác giả.

**Kho tập trung và Git phân tán.** Tác giả kể Subversion, xuất hiện năm 2000, như một bước cải tiến CVS và một yếu tố đẩy ngành khỏi khóa bi quan; ông còn mô tả đây là hệ thống quản lý mã nguồn đầu tiên được dùng trên “cloud”, rồi nhắc SourceForge như một dấu mốc quen thuộc với độc giả thời ấy. Cần giữ đây là lời kể lịch sử của sách, không đọc nó như định nghĩa về dịch vụ SCM hiện nay. Mô hình tập trung vẫn có một kho master: checkout, commit, revert hay merge đều cần kết nối đến đó. Phần nói về Git đặt trong bối cảnh năm 2005; tác giả nhắc BitKeeper và Monotone là những công cụ đi trước Git. Git giữ toàn bộ lịch sử trên máy người dùng, cho phép commit, tạo nhánh và xem phiên bản cũ mà không cần kết nối server trung tâm. Git cũng không tự chọn nơi authoritative để phát hành production; nhóm quyết định kho nào là đích chính thức. Các peer có thể push thay đổi cho nhau hoặc pull thay đổi về, và kho chính thức chỉ là một peer mà nhóm đã chọn.

Trong ví dụ của tác giả, Git cho phép commit rất nhỏ—thậm chí mỗi khi một unit test vừa qua hoặc mỗi 30 giây—rồi push khi cần chia sẻ. Đây là minh họa khả năng của công cụ, không phải cadence bắt buộc. Commit nhỏ tạo mốc khôi phục; nhưng nếu chúng nằm lâu trên nhánh riêng, nhóm vẫn chưa tích hợp và người khác vẫn có thể phải chờ. Phần tiếp theo của chương nhìn lại chu kỳ từ lúc checkout đến lúc commit: với thẻ, chu kỳ có thể kéo dài cả dự án; khóa bi quan giữ người khác khỏi module; khóa lạc quan giảm chờ nhưng khiến merge tăng. Merge lớn tốn thời gian và dễ sai, nhất là khi thiếu unit test. Luận điểm xuyên suốt là giảm thời gian thay đổi nằm ngoài tầm nhìn chung, để nhóm phát hiện khác biệt khi phần tích hợp còn nhỏ.

## 6. Commit, push và tích hợp là các mốc khác nhau

**Commit** lưu một trạng thái trong lịch sử của repository. Với Git, commit có thể tồn tại trên máy cá nhân mà chưa được chia sẻ. **Push** chuyển commit tới remote. **Tích hợp** theo nghĩa làm việc của nhóm xảy ra khi thay đổi được đưa vào luồng chung mà các thành viên và pipeline dựa trên đó.

Vì vậy, “tôi commit liên tục” chưa chắc làm giảm thời gian nhóm chờ nếu commit vẫn nằm trên một nhánh cá nhân nhiều ngày. Ngược lại, không cần ép mọi dòng code phải thành một commit riêng. Ta quan tâm đến việc thay đổi được chia sẻ và kiểm tra theo nhịp nào, đồng thời vẫn giữ lịch sử đủ rõ để hiểu và phục hồi.

Ví dụ của chương—commit mỗi 30 giây hoặc sau mỗi unit test xanh—minh họa rằng Git tách việc ghi một mốc cục bộ khỏi việc gửi thay đổi tới người khác. Đó là ví dụ về khả năng của công cụ, không phải cadence bắt buộc. Một nhóm cần thống nhất khi nào commit đã đủ hoàn chỉnh để push, đưa vào nhánh chung, và kích hoạt những kiểm tra bảo vệ luồng chung.

Tác giả minh họa khác biệt đó bằng FitNesse, dự án mã nguồn mở ông quản lý với khoảng mười hai người. Sau khi chuyển repository từ Subversion trên SourceForge sang GitHub, ông thấy rất nhiều “branch” và tưởng nhóm đã bỏ continuous integration. Rồi ông nhận ra chúng phần lớn là chuỗi commit của mỗi lập trình viên giữa hai lần push, không phải các nhánh đặt tên sống biệt lập nhiều tuần. Git đang ghi lại việc của người phát triển giữa các chu kỳ tích hợp. Trong cách làm của nhóm ấy, ranh giới chia sẻ vì thế chuyển từ “commit về main ngay” sang “push về main thường xuyên”; đó là một quyết định workflow của tác giả, không phải Git tự định nghĩa push là tích hợp.

Khi repository ở GitHub còn trống và code đã có trong repository local, sách minh họa luồng thiết lập remote rồi push nhánh `main`:

```sh
git remote add origin <remote-url>
git branch -M main
git push -u origin main
```

`git remote add` đặt tên `origin` cho địa chỉ remote; nó chưa tải code lên. `git branch -M main` đổi tên nhánh local hiện tại thành `main`, nên chỉ dùng nếu đó là tên nhánh dự án muốn giữ. `git push -u origin main` gửi commit của nhánh đó lên remote và ghi nhận upstream để những lần push sau có thể dùng mặc định. Đây là mẫu cho local repository đã có lịch sử và remote mới còn trống. Nếu tạo remote kèm một commit README/license trong khi local đã có lịch sử riêng, hai đầu có thể không phải cùng một lịch sử; hãy xem trạng thái và tích hợp chúng có chủ ý thay vì lặp lại lệnh push rồi đoán.

Sau lần push đầu, kiểm tra remote có nhánh và file mong đợi giúp xác nhận code đã được chia sẻ. Việc đó mới chứng minh GitHub nhận được commit; nó chưa chứng minh workflow CI đã được tạo hoặc chạy.

## 7. Thay đổi nhỏ là nhỏ về ý nghĩa, không chỉ ít dòng

Một thay đổi dễ review thường giải quyết một mục tiêu có thể mô tả rõ: chẳng hạn thêm kiểm tra một trường mà không đồng thời đổi cấu trúc module, định dạng log và cách deploy. Cùng một số dòng code có thể dễ hoặc khó hiểu tùy số quyết định độc lập được trộn vào.

Không phải lúc nào cũng nên tách mọi thay đổi thành các mảnh có thể deploy riêng. Nếu một phần chỉ hoạt động khi ranh giới dữ liệu và nghiệp vụ được thay cùng lúc, chia nó thành các lần phát hành không an toàn có thể làm tăng rủi ro. Hãy tách khi mỗi bước vẫn giữ hệ thống ở trạng thái hợp lệ; khi không thể, thu nhỏ phạm vi xung quanh một thay đổi cần đi cùng nhau và làm rõ cách kiểm chứng nó.

Google mô tả một CL nhỏ là thay đổi tự chứa và tập trung trong quy trình của họ. Đó là hướng dẫn để reviewer tập trung vào điều quan trọng, không phải giới hạn dòng áp dụng cho mọi repository. [Google Engineering Practices: Small CLs](https://google.github.io/eng-practices/review/developer/small-cls.html)

## 8. Nhánh dài và nhánh tích hợp ngắn có đánh đổi khác nhau

Nhánh ngắn cho phép cô lập phần đang làm trong khi nhóm vẫn kiểm tra và tích hợp các thay đổi khác. Chi phí tăng khi nhánh ở xa nhánh chung lâu: hợp đồng có thể đổi, merge lớn hơn, test có thể không còn mô tả đúng môi trường hiện tại.

Nhánh dài vẫn có thể hợp lý khi phần việc thật sự cô lập và không thể chia thành những bước hợp lệ nhỏ hơn. Chương Clean Code nêu ví dụ viết lại parser: nhóm để phần việc biệt lập rồi mới gộp, và kết quả thuận lợi nhờ ranh giới ít chồng lấn cùng bộ test bao phủ tốt. Với phần lớn tính năng có thể chia nhỏ, đưa từng bước hợp lệ vào luồng chung và dùng toggle tạm thời để giữ hành vi mới chưa mở thường giảm khoảng cách tích hợp. Điều kiện cụ thể quan trọng hơn quy tắc tuyệt đối “không được tạo nhánh”.

Ví dụ parser không phải lời khuyên rằng nhánh dài luôn an toàn: tác giả nói phần viết lại mất vài tuần-người, không có cách chia nhỏ khả thi trong trường hợp đó, được cô lập tốt, và chỉ merge ổn vì có cả unit test lẫn acceptance test bao quát. Ông kể mình từng cấm nhánh theo kiểu giáo điều khi dùng CVS/Subversion; trải nghiệm với Git khiến ông phân biệt chuỗi commit giữa các lần push với một nhánh tính năng biệt lập. Câu chuyện giúp đặt câu hỏi đúng: phần việc có thể đưa lên mainline từng trạng thái hợp lệ không, và nếu chưa thể, ranh giới cô lập/test nào khiến lần merge sau vẫn kiểm soát được?

## 9. Toggle giúp triển khai code mà chưa mở hành vi

**Feature toggle** (còn gọi là feature flag) tách việc đưa code lên môi trường khỏi việc bật hành vi cho người dùng. Một release toggle có thể giữ đường xử lý mới ở trạng thái tắt trong khi artifact mới đã được triển khai. Nhóm có thể xác minh môi trường, cấu hình và đường đi mà chưa đưa tính năng tới toàn bộ người dùng.

Toggle chỉ hữu ích nếu cả hai trạng thái đều được thiết kế có nghĩa. Khi tắt, đường cũ phải còn dùng được theo hợp đồng đã chọn; khi bật, đường mới phải có thể quan sát và kiểm chứng. Toggle không làm code dở dang tự nhiên an toàn: phần chưa hoàn thành vẫn cần tránh ảnh hưởng tới request, dữ liệu và tài nguyên khi ở trạng thái tắt.

Chương nêu nhiều cách giấu phần chưa hoàn tất: cờ, Command pattern, Decorator pattern hoặc một biến thể Factory; một cách đơn giản hơn là chưa đặt nút tính năng lên giao diện. Nếu tính năng thường xong trong iteration hiện tại hoặc trước lần phát hành production tiếp theo, toggle có thể không cần. Nó trở nên cần thiết khi nhóm vẫn sẽ deploy trong lúc một số tính năng chưa hoàn thành. Cách tổ chức code phải bảo đảm đường chưa sẵn sàng không thể chạy ngoài ý muốn trong production; chỉ đặt boolean trước một nhánh không tự đáp ứng điều kiện đó.

## 10. Không phải mọi toggle có cùng mục đích hoặc tuổi thọ

Martin Fowler phân loại toggle theo mục đích và cách quyết định được đưa ra. Các nhóm thường gặp gồm:

| Loại | Dùng để làm gì? | Điều cần để ý |
| --- | --- | --- |
| Release | Giữ tính năng chưa mở cho đến lúc nhóm chọn phát hành | Thường là tạm thời; cần kế hoạch gỡ |
| Ops | Bật/tắt một hành vi để giảm tải hoặc ứng phó vận hành | Phải rõ ai được đổi, đổi ở đâu và hậu quả khi đổi |
| Experiment | Chia người dùng thành nhóm để so sánh hành vi | Cấu hình phải giữ đúng ý nghĩa của phép thử |
| Permissioning | Cấp tính năng cho nhóm người dùng được xác định | Quy tắc cấp quyền cần được bảo vệ như một ranh giới truy cập |

Đây là những cách dùng khác nhau, không phải bốn tên thay thế cho một boolean. Chọn sai loại có thể khiến flag sống quá lâu, phân tán quyết định trong code hoặc tạo một đường cấp quyền không được kiểm soát. [Martin Fowler: Feature Toggles](https://martinfowler.com/articles/feature-toggles.html)

## 11. Toggle làm tăng số trạng thái phải kiểm tra

Nếu một tính năng có hai trạng thái, bài kiểm tra phải xem ít nhất trạng thái dự kiến phát hành và đường quay về. Với nhiều toggle độc lập, số tổ hợp lý thuyết tăng theo cấp số nhân; không nhất thiết chạy mọi tổ hợp, nhưng phải kiểm tra cấu hình thật sự được dùng và các flag có tương tác.

Đặt mô tả, người phụ trách, ngày xem lại và điều kiện gỡ cho toggle tạm thời. Sau khi tính năng đã mở ổn định, giữ cả nhánh cũ và điều kiện bật/tắt sẽ khiến code khó đọc, mở rộng ma trận test và tạo nguy cơ một flag bị bật nhầm. Mỗi toggle cần có thời điểm kết thúc hoặc lý do được giữ lâu dài.

Không dùng release toggle để thay thế xác thực, phân quyền, kiểm tra số dư, giới hạn an toàn hay một invariant mà hệ thống luôn phải bảo vệ. Nếu tắt flag đồng nghĩa cho phép một giao dịch vốn phải bị chặn, thiết kế đang đặt một quy tắc an toàn vào một công tắc vận hành quá dễ đổi.

## 12. Máy chủ build và runner làm những phần việc nào?

Trong hình CI của *Learning Test-Driven Development*, máy chủ build liên tục theo dõi version-control server rồi phân mỗi build cho một build agent. Agent lấy source, chuẩn bị toolchain, chạy build/test, tạo artifact và báo kết quả; có thể dùng nhiều agent độc lập để chạy đồng thời trên các hệ điều hành hoặc bộ dependency khác nhau. Một nền tảng hosting Git có thể cung cấp remote tập trung, còn build server điều phối và agent thực thi; chúng có thể nằm trong cùng dịch vụ thương mại nhưng là các vai trò khác nhau.

Source repository và artifact repository giữ hai loại đầu vào khác nhau cho công việc:

| Kho | Nội dung chính | Vì sao giữ nó |
| --- | --- | --- |
| Source repository | File do nhóm viết và lịch sử revision | Xem, review, kết hợp và tái dựng thay đổi nguồn |
| Artifact repository | Đầu ra được sinh ra, như binary, thư viện, dữ liệu, tài liệu API, kết quả test hoặc source do transpiler tạo | Chuyển đúng sản phẩm của một lần build sang bước kiểm tra hay triển khai kế tiếp |

Không phải dự án nào cũng cần một dịch vụ artifact riêng. Bài thực hành trong sách không cần kho tách biệt vì chưa phải chia sẻ đầu ra giữa nhiều build; sách lưu ý GitHub cũng có thể giữ artifact ngay cạnh repository mã nguồn. Ý quan trọng là đừng xem source tree như chính binary đã kiểm tra: source mô tả đầu vào, còn artifact là đầu ra cụ thể cần nhận diện và chuyển tiếp. Artifact có thể là file máy đọc được hoặc tài liệu/source sinh ra cho con người; việc nó được tạo trong build mới quyết định vai trò của nó. Nếu các môi trường tạo lại artifact riêng từ source, ta phải chứng minh những lần build đó tương đương thay vì mặc nhiên cho rằng chúng giống nhau. Versioning, sao lưu để khôi phục và quyền đọc/ghi theo từng agent là các khả năng mà một artifact repository có thể cung cấp; chính sách lưu và truy cập có thể khác với source repository.

Tên cụ thể của sản phẩm có thể là server, runner, agent hay job. Điều cần hiểu là nơi điều phối và nơi thực thi có thể là hai phần khác nhau. Nếu runner thiếu tài nguyên, dùng toolchain khác hoặc có cấu hình đặc biệt so với production, kết quả của nó chỉ chứng minh điều xảy ra trong môi trường runner ấy. Ghi rõ phiên bản Go, hệ điều hành, biến môi trường và dịch vụ phụ thuộc giúp kết quả có thể giải thích lại.

## 13. Workflow chạy khi nào và trên phiên bản nào?

Workflow có thể chạy khi mở hoặc cập nhật pull request, khi có push, theo lịch hoặc theo sự kiện khác. Sự kiện trả lời “khi nào kiểm tra”; job trả lời “làm việc gì”; matrix nhân một job theo các giá trị như phiên bản Go hay hệ điều hành.

Hình 13-8 của sách minh họa ma trận hai compiler × ba hệ điều hành. Khi nhân ma trận, sáu ô đó thành sáu lượt kiểm tra. Ma trận giúp lộ lỗi phụ thuộc phiên bản hoặc hệ điều hành, nhưng cũng nhân thời gian và tài nguyên. Chọn các tổ hợp theo môi trường được hỗ trợ và các ranh giới rủi ro thực tế; không thêm mọi phiên bản có thể tồn tại chỉ để ma trận trông đầy đủ.

Trong workflow mẫu của chương, cấu hình được chia thành các phần có trách nhiệm khác nhau:

| Phần | Cách ví dụ trong sách dùng nó |
| --- | --- |
| File workflow | Đặt YAML dưới `.github/workflows`, trong repository gốc; có một file cho mỗi ngôn ngữ |
| Event | Chạy khi có `push` vào `main` trong ví dụ của sách |
| Job | Có một job tên `Build` trong mỗi file |
| Matrix | Nhân job theo phiên bản ngôn ngữ và hệ điều hành; `runs-on` lấy hệ điều hành từ mỗi ô |
| Steps | Cấu hình môi trường ngôn ngữ, checkout code bằng cùng action dùng chung, rồi chạy test bằng lệnh riêng của ngôn ngữ; ví dụ dùng Bash |

Tách các phần này giúp đọc được workflow như một chương trình: event tạo lượt chạy, matrix tạo các biến thể job, còn steps quy định từng runner làm gì. Tên action và phiên bản trong sách thuộc thời điểm xuất bản; giữ nguyên cấu trúc khái niệm nhưng kiểm tra phiên bản hiện hành và quyền của action trước khi dùng.

YAML (tên viết đệ quy của “YAML Ain’t Markup Language”) là định dạng tuần tự hóa dữ liệu thường dùng cho file cấu hình. Một mapping đơn giản có thể viết gọn trên một dòng bằng `{}`, hoặc trải ra nhiều dòng và dùng thụt lề; ví dụ trong sách dùng cách thứ hai. Trong workflow, thụt lề cho biết phần nào thuộc về `on`, `jobs`, `steps` và từng lệnh. Cấu trúc sai có thể khiến GitHub không đọc được workflow trước cả khi job chạy. Vì vậy, khi CI không xuất hiện hoặc không khởi động, hãy kiểm tra cú pháp và vị trí file trước khi điều tra test.

Workflow local chưa tự chạy trên GitHub. Các file YAML phải được commit và push lên repository trước; sau đó tab **Actions** hiển thị từng lần chạy và cho phép mở log của từng job. Sách minh họa `git add .` rồi commit và push; trong repository thật, hãy xem file nào được stage trước khi commit để tránh đưa nhầm thay đổi khác vào cùng lần gửi. Trong ví dụ, mỗi push tạo ba workflow—Go, JavaScript và Python—mỗi workflow có sáu ô matrix, tổng cộng 18 job. Số này là kết quả của cấu hình cụ thể, không phải số job mà CI luôn cần.

## 14. Xây chiến lược test theo loại bằng chứng

Một CI hữu ích không chạy một lệnh duy nhất rồi gọi mọi rủi ro đã được kiểm chứng. Các lớp kiểm tra trả lời các câu hỏi khác nhau:

| Kiểm tra | Điều nó có thể cho biết | Điều nó không tự chứng minh |
| --- | --- | --- |
| Unit test | Một quy tắc nhỏ phản ứng ra sao với input đã cho | Tích hợp database, queue hay cấu hình thật có hoạt động không |
| Integration test | Các thành phần đã nối với nhau có trao đổi đúng theo kịch bản không | Mọi dữ liệu production và mọi tải đều an toàn |
| Race detector | Có race nào xuất hiện trên các đường thực sự chạy trong lần kiểm tra không | Không tồn tại race ở mọi lịch chạy |
| Smoke/health check | Artifact mới khởi động và một đường cơ bản phản hồi được | Toàn bộ hành vi nghiệp vụ không có lỗi |
| Compatibility check | Một nhóm client, schema hoặc runtime được chọn còn tương thích không | Mọi client cũ đều giống nhau |

Ở dự án Go, `go test` thường là một phần của CI; có thể thêm `go vet`, build và race detector tùy mục tiêu. Race detector chỉ báo những race xảy ra trên đường code được thực thi, nên một lần chạy sạch không phải chứng minh tuyệt đối. [Go Data Race Detector](https://go.dev/doc/articles/race_detector)

## 15. Đọc kết quả xanh trong đúng phạm vi của nó

Một dấu xanh có nghĩa những job được cấu hình đã hoàn tất thành công trên revision và môi trường của chúng. Nó không chứng minh workflow có đủ kiểm tra, test có assertion đúng, dữ liệu production giống fixture, secrets đã hợp lệ, dịch vụ bên ngoài đang khỏe hay rollout sẽ không gây tải đột biến.

Khi một matrix cell đỏ, mở đúng run đó rồi xem từng step và log của nó. Tên phiên bản/nghiệp vụ của job giúp khoanh vùng khác biệt môi trường; log cho biết setup, checkout hay test là bước thất bại. Nếu chỉ nhìn dấu đỏ tổng hợp, ta biết một phần cấu hình đã hỏng nhưng chưa biết nguyên nhân nằm ở đâu.

Khi nói “test đủ tốt để deploy”, hãy hiểu đó là mục tiêu vận hành cần được nhóm xác định bằng rủi ro, lịch sử sự cố, mức độ quan trọng của hành vi và chất lượng quan sát sau deploy. Phạm vi kiểm chứng càng rõ, quyết định càng có căn cứ. Đừng dùng coverage phần trăm, số job hoặc chữ “CI” để thay thế lập luận về những gì có thể xảy ra với người dùng.

## 16. Artifact cần có danh tính xuyên suốt pipeline

Artifact là đầu ra cụ thể của một lần build: binary, image, package hoặc bundle. Hãy lưu nó cùng revision, phiên bản toolchain và thông tin build cần để truy lại nguồn gốc. Các môi trường sau nên kiểm tra rồi triển khai chính artifact đó thay vì build lại từ source với một tập phụ thuộc hoặc tham số khác.

Nếu staging chạy artifact A còn production build lại thành artifact B, kết quả staging không trực tiếp chứng minh B có cùng nội dung. Có thể hai artifact được tạo từ cùng commit nhưng khác compiler, dependency, cờ build hay dữ liệu sinh ra. Danh tính bất biến giúp trả lời “đang chạy đúng thứ gì?” và cho phép so sánh giữa môi trường.

## 17. Build đỏ cần được phân loại và xử lý

Clean Code khuyên khởi chạy build mỗi lần push vào luồng chung, xem build hỏng là tín hiệu khẩn, sửa sớm và không xóa test chỉ để đèn xanh trở lại. Ý chính đáng giữ: khi một kiểm tra mất độ tin cậy, cả nhóm mất tín hiệu để biết thay đổi sau có an toàn không.

Trong chương, tác giả còn yêu cầu làm build đủ nhanh, dùng continuous-build tool chạy sau mỗi push, và chạy build cùng mọi test ở môi trường local trước khi push. Theo cách ông lập luận, nếu mọi thứ xanh ở local nhưng đỏ sau push thì cần tìm vấn đề môi trường. Ông dùng hình ảnh email/tin nhắn cho cả nhóm, còi báo động và đèn đỏ trên bàn CEO để diễn tả mức khẩn; không nên biến hình ảnh ấy thành quy tắc paging mọi người cho mọi lỗi.

Không phải mọi lỗi đều giống nhau. Test có thể phát hiện hồi quy thật, bị flaky, runner hết dung lượng, credential hết hạn hoặc dịch vụ test tạm thời không đáp ứng. Hãy xác định job, revision, log và điều kiện môi trường trước; khôi phục mainline theo thứ tự ưu tiên. Tác giả cảnh báo nếu để build đỏ kéo dài, nhóm sẽ quen với cảnh báo, rồi dễ bỏ qua hoặc tắt test; khi đó một build xanh có thể nói dối. Nếu test cần bỏ qua tạm thời, nêu rõ phạm vi, thời hạn và người chịu trách nhiệm sửa; không âm thầm loại nó khỏi pipeline.

## 18. “Deploy” và “release” trả lời hai câu hỏi khác nhau

**Deploy** là đưa một phiên bản phần mềm hoặc cấu hình vào môi trường chạy. **Release** là làm hành vi hoặc năng lực đó sẵn có cho nhóm người dùng đã chọn. Hai việc có thể xảy ra cùng lúc, nhưng không bắt buộc.

Ví dụ, nhóm deploy một API mới nhưng chỉ bật nó cho tài khoản nội bộ. Artifact đã ở production; người dùng thông thường vẫn nhận hành vi cũ. Khi nhóm mở flag cho một cohort lớn hơn, đó là bước phát hành. Nếu nhóm gộp hai khái niệm này, việc “đã deploy” dễ bị hiểu nhầm là “đã mở cho toàn bộ khách hàng”.

## 19. Continuous delivery không nhất thiết tự deploy mỗi thay đổi

Các tài liệu dùng chữ CD cho cả **continuous delivery** và **continuous deployment**, nên cần nói rõ đang dùng nghĩa nào. Trong continuous delivery, pipeline giữ thay đổi ở trạng thái có thể phát hành; người hoặc quy trình có thể chọn thời điểm đưa nó lên production. Trong continuous deployment, thay đổi đủ điều kiện được tự động triển khai tới production. Nhóm phát triển có thể đặt mục tiêu luôn sẵn sàng deploy; doanh nghiệp vẫn có thể chưa chọn phát hành tại thời điểm đó.

Chương 31 đưa ra tham vọng của tác giả: deploy production nhiều lần mỗi ngày, thậm chí sau mỗi push nếu nhóm đủ tin vào kiểm thử tự động. Ông mô tả test lập trình viên viết để bao phủ dòng code và test do business analyst/QA viết để bao phủ hành vi mong muốn, rồi gọi bộ test đó bằng chứng khoa học cho việc hệ thống hoạt động như dự kiến. Đây là chuẩn mục tiêu và lập luận của tác giả, không phải bảo đảm rằng độ bao phủ dòng lệnh chứng minh mọi hành vi đúng. Trong note này, quyết định deploy vẫn dựa trên các rủi ro và tín hiệu tương ứng, không chỉ một lần chạy xanh.

Không có một cách duy nhất phù hợp cho mọi sản phẩm. Nghĩa vụ pháp lý, rủi ro tiền bạc hoặc dữ liệu, cửa sổ bảo trì, quy trình hỗ trợ và khả năng rollback có thể yêu cầu bước quyết định rõ ràng. Tự động hóa giúp giảm lỗi thao tác; nó không quyết định thay chủ sở hữu sản phẩm hay rủi ro.

## 20. Quy trình deploy cũng là phần mềm cần được kiểm chứng

Nếu deploy cần cập nhật biến môi trường, thay schema, khởi động process hoặc chuyển traffic, các bước ấy có điều kiện đầu vào và trạng thái lỗi như code ứng dụng. Chương Clean Code nhấn mạnh deploy script cũng thuộc hệ thống và nên được kiểm thử. Script có thể dừng giữa chừng; job có thể retry; health check có thể không phản ánh đúng readiness.

Ví dụ của chương nhắc tới cấu hình server và nạp database như những phần việc khiến deploy tốn công, rồi kết luận chúng nên được tự động hóa và kiểm thử cùng quy trình. Tác giả muốn business giảm ceremony để deploy trở thành một sự kiện gần như bình thường. Đó là hướng đi ông khuyến nghị; mỗi tổ chức vẫn cần cách kiểm soát thay đổi phù hợp với dữ liệu, vận hành và nghĩa vụ của mình.

Hãy kiểm tra các chuyển trạng thái quan trọng: chạy lại có an toàn không, failure ở bước giữa được nhận biết thế nào, service cũ và mới có cùng hoạt động trong lúc chuyển tiếp không, và ai có thể dừng rollout. Một quy trình tự động nhưng không quan sát được chỉ chuyển lỗi thủ công thành lỗi tự động khó gỡ hơn.

## 21. Môi trường production cần ranh giới rõ

Production thường có secrets, quyền ghi và dữ liệu thật mà job CI bình thường không cần. Tách job kiểm tra khỏi job deploy để quyền sản xuất không xuất hiện trong mọi lượt chạy. Với GitHub Actions, môi trường như `staging` hay `production` có thể đặt điều kiện bảo vệ, giới hạn branch, yêu cầu người duyệt và trì hoãn quyền truy cập environment secrets cho đến khi job được phép chạy. Khả năng cụ thể phụ thuộc cấu hình và gói dịch vụ. [GitHub Actions: Deployment environments](https://docs.github.com/en/actions/concepts/workflows-and-actions/deployment-environments)

Một lượt deploy production nên xác định artifact, commit, môi trường, người hoặc quy tắc phê duyệt, kết quả kiểm tra sau deploy và cách ngăn hai lượt deploy cạnh tranh. GitHub Actions có `concurrency` group để giới hạn các workflow/job cùng một đích. Nếu bật `cancel-in-progress`, lần chạy mới có thể hủy lần cũ đang chạy; chỉ dùng điều đó khi dừng giữa chừng không để hệ thống ở trạng thái khó phục hồi. Nếu cần xếp hàng deployment thay vì hủy các lượt đang chờ, workflow hiện có thể dùng `queue: max`: tối đa 100 job/run được chờ trong nhóm; khi hàng đợi đầy, lượt mới bị hủy. Tùy chọn này không kết hợp với `cancel-in-progress: true`. Quy trình manual cũng có thể được kiểm soát; quy trình tự động cũng có thể có cổng phê duyệt. [GitHub Actions: Workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)

## 22. Workflow CI có quyền hạn và rủi ro chuỗi cung ứng

Workflow là code có thể đọc source, dùng secret và đôi khi ghi ngược lên repository. Vì thế, chỉ cấp quyền `GITHUB_TOKEN` mà job thật sự cần. Tài liệu GitHub nêu rằng khi khai báo một số quyền cụ thể, các quyền không khai báo sẽ bị đặt thành `none`; đây là cách làm rõ ranh giới thay vì dựa vào mặc định rộng. [GitHub Actions: Workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)

Đừng để workflow có quyền cao checkout rồi thực thi code không đáng tin từ pull request. GitHub cảnh báo đặc biệt về `pull_request_target`: nếu job có secrets hoặc token đặc quyền mà chạy script từ nội dung PR, người đóng góp có thể biến build thành đường thực thi lệnh. Action bên thứ ba cũng là dependency; pin vào full commit SHA và kiểm tra nguồn giúp xác định chính xác code nào đang chạy. [GitHub Actions: Secure use reference](https://docs.github.com/en/actions/reference/security/secure-use)

## 23. Dùng phiên bản Go còn được hỗ trợ, không chép matrix cũ

Chương TDD đi qua việc tạo/xác minh tài khoản và repository, khuyến nghị bật xác thực hai yếu tố, thêm SSH key nếu chọn giao thức SSH, đánh dấu máy phát triển là thiết bị đáng tin cậy, push code, chuẩn bị build script, rồi cấu hình job cho Go, JavaScript và Python. Sách đặt workflow trong `.github/workflows`, đúng với vị trí GitHub yêu cầu hiện nay. Những bước tài khoản, giao diện, YAML và hành động `push` vào `main` mô tả cách sách dựng ví dụ khi được biên soạn; xác minh tài khoản hay cấu hình SSH chỉ giúp thiết lập quyền truy cập, tự chúng chưa tạo ra CI. Pipeline hiện có thể chạy thêm trên pull request, và quy tắc trigger cần khớp quy trình tích hợp của dự án. [GitHub Actions: Workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)

Các con số và phiên bản trong ví dụ cũng thuộc bối cảnh xuất bản: Go 1.16/1.17, Node 14/16, Python 3.9/3.10, các action `setup-*` và `checkout@v2`, `GO111MODULE=on`, `GOPATH` rỗng và `go test -v ./...`. Ba bộ lệnh trong sách cho thấy cấu trúc CI có thể giữ nguyên trong khi bước thiết lập và test thay theo ngôn ngữ:

| Runtime trong ví dụ | Phiên bản trong sách | Action thiết lập lúc đó | Lệnh test trong ví dụ |
| --- | --- | --- | --- |
| Go | `1.16.x`, `1.17.x` | `actions/setup-go@v2` | Từ thư mục `go/`: `go test -v ./...` |
| Node.js | `14.x`, `16.x` | `actions/setup-node@v2` | Từ root: `node js/test_money.js` |
| Python | `3.9.x`, `3.10.x` | `actions/setup-python@v2` | Từ root: `python py/test_money.py -v` |

Mỗi runtime kết hợp hai phiên bản với ba hệ điều hành (Ubuntu, macOS, Windows), nên mỗi workflow có sáu job. Fragment Python trong sách có một lỗi ở nhãn hiển thị bước setup: nó tham chiếu `matrix.node-version`, trong khi key của matrix là `python-version`; phần `with.python-version` phía dưới dùng đúng key. Nhãn này vì thế không thể hiện đúng phiên bản Python đang chọn, nhưng không đổi cấu hình phiên bản thực sự được cài. Khi đọc YAML, hãy đối chiếu mọi tham chiếu `matrix.*` với key đã khai báo.

Chú thích số 1 trong Figure 13-9 ở trang 218 gọi thư mục chứa workflow là `.github/actions`, dù các trang cấu hình trước đó đặt file trong `.github/workflows`, là đường dẫn GitHub đọc. Đây là lỗi trong chú thích hình, không phải hướng dẫn đổi thư mục.

Đây là cấu hình của ví dụ lúc đó, không phải danh sách nên sao chép nguyên trạng vào workflow mới; hãy kiểm tra lại action và xem toolchain hiện tại còn cần các biến môi trường Go ấy không. Sách khi ấy nêu 2.000 phút Actions mỗi tháng cho gói Free; ngày nay quyền lợi tính toán phụ thuộc plan và loại repository/runner, nên hãy tra bảng billing hiện hành thay vì dùng con số cũ. [GitHub Actions: Billing and usage](https://docs.github.com/en/actions/concepts/billing-and-usage)

Chương còn giới thiệu `act` để chạy workflow ở local trước khi commit, chẳng hạn khi mạng chậm hoặc muốn tiết kiệm phút runner hosted. Theo ví dụ, cài `act` rồi chạy ở thư mục gốc dự án; công cụ tải Docker images và dùng chúng để chạy workflow. Chú thích của sách mô tả Docker là bộ công cụ cung cấp container, giúp đóng gói ứng dụng cùng compiler và thư viện để kiểm soát khác biệt môi trường tốt hơn. Cuối năm 2021, `act` hỗ trợ `ubuntu-latest` nhưng chưa hỗ trợ `windows-latest` và `macos-latest`, nên chỉ chạy sáu job trong tổng số 18: hai phiên bản cho mỗi runtime trên Ubuntu. Đây là phản hồi nhanh cho một phần matrix, không phải bằng chứng rằng workflow sẽ giống hệt trên GitHub; runner local có thể khác về hệ điều hành, secrets, quyền và dịch vụ. Hãy kiểm tra hỗ trợ hiện thời trước khi dựa vào nó.

Với Go, matrix cần phản ánh phiên bản mà dự án tuyên bố hỗ trợ. Go hiện hỗ trợ một major release cho đến khi có hai major release mới hơn, rồi phát hành minor revisions cho một số lỗi nghiêm trọng và bảo mật. Vì phạm vi hỗ trợ thay đổi theo thời gian, hãy đọc chính sách và release history hiện hành khi cập nhật matrix. [Go Release History and Policy](https://go.dev/doc/devel/release)

Đồng thời, đọc `go` directive và toolchain mà module yêu cầu; kiểm tra môi trường deploy thực tế. Ma trận thử trên hệ điều hành chỉ có ý nghĩa khi sản phẩm thật sự hỗ trợ các hệ điều hành ấy. Ma trận không cần bắt chước hình trong sách để được xem là “đủ”.

## 24. Ví dụ: thêm validation nhưng vẫn phục vụ client cũ

Giả sử API phiên bản 1 hiện nhận request chuyển tiền từ client cũ:

```json
{
  "recipient_id": "acct-7",
  "amount": 80
}
```

Tài khoản gửi đang có 100 đơn vị. Hợp đồng v1 cho phép thiếu `reference_code`; nếu có, server lưu chuỗi tối đa 200 ký tự như metadata và không dùng nó để phân quyền hay quyết định số tiền. Nhóm chuẩn bị v2, trong đó trường này bắt buộc và phải dài 1–40 ký tự, chỉ gồm chữ, số hoặc dấu gạch ngang. Khi v2 còn ở giai đoạn pilot nội bộ, flag bật sẽ thực thi hợp đồng mới cho nhóm client được chọn; flag tắt giữ đường tương thích để kiểm thử trước khi công bố hợp đồng v2. Đây là kiểm tra định dạng, không thay thế xác thực người gửi, kiểm tra số dư hay quy tắc chống chi tiêu hai lần.

Nếu nhóm lập tức biến trường này thành bắt buộc trên endpoint v1, client chưa cập nhật sẽ gửi payload trước đây rồi nhận lỗi. Vì vậy v2 có route hoặc phiên bản hợp đồng được nhận diện rõ, còn v1 tiếp tục chạy theo quy tắc đã công bố. Cần tách ba việc: code hiểu quy tắc mới; client có thể gửi trường mới; sản phẩm quyết định khi nào hợp đồng v2 áp dụng. Trong ví dụ, khi v2 còn là pilot, flag tắt giữ đường tương thích để nhóm có thể so sánh và kiểm tra; trước khi công bố v2, flag phải được bật theo hợp đồng mới cho mọi client v2. Không suy đoán phiên bản từ header tùy ý do client tự khai báo.

## 25. Theo request qua CI, deploy và release

1. Nhóm thêm validator và test các trường hợp: thiếu trường ở client cũ; giá trị mới hợp lệ; giá trị rỗng; dài hơn giới hạn; ký tự không được phép. Các test của request cũ phải tiếp tục bảo vệ hợp đồng cũ.
2. Pull request chạy các job phù hợp trên revision cần tích hợp: test, build, kiểm tra tương thích và những phân tích tĩnh mà dự án chọn. Job Go chạy theo phiên bản được hỗ trợ; test race có thể nằm ở lượt chuyên biệt nếu chi phí lớn hơn vòng phản hồi ngắn.
3. Sau khi tích hợp, tạo artifact với revision và toolchain đã ghi nhận. Triển khai đúng artifact đó vào staging; kiểm tra client cũ, client mới và cấu hình flag.
4. Deploy production với `reference_validation_v2` tắt theo mặc định. Khi bật cho client v2 đã đăng ký, kiểm tra response, số request bị từ chối và log không chứa dữ liệu nhạy cảm.

Flag này chỉ điều khiển validator định dạng của trường mới. Các kiểm tra bảo vệ giao dịch vẫn chạy ở cả hai trạng thái. Bật flag cho client không được cấp quyền truy cập một chức năng mà họ không có quyền dùng.

## 26. Output nào dự kiến, và điều kiện nào làm nó đổi?

Với giả định code cũ chấp nhận `reference_code` vắng mặt, balance đủ, tài khoản hợp lệ và giao dịch được ghi nguyên tử:

| Request và cấu hình | Kết quả dự kiến | Trạng thái tiền |
| --- | --- | --- |
| Client v1 cũ, không có `reference_code` | Thành công theo hợp đồng v1 | Một giao dịch 80; còn 20 |
| Client pilot v2, `reference_code: "INV-2026"`, strict mode bật | Thành công; trường bắt buộc và giá trị vượt validator | Một giao dịch 80; còn 20 |
| Client pilot v2, reference dài 41 ký tự, strict mode bật | Từ chối trước khi ghi giao dịch | Số dư còn 100 |
| Client pilot v2, reference dài 41 ký tự, flag tắt trong giai đoạn thử nghiệm nội bộ | Đi qua đường tương thích cũ và lưu chuỗi dưới giới hạn 200 ký tự | Một giao dịch 80; còn 20 |

Dòng cuối chỉ có thể xảy ra khi v2 còn là pilot nội bộ và hợp đồng chưa được công bố. Nó làm lộ cái giá của giai đoạn chuyển tiếp: dữ liệu mới có thể còn định dạng cũ. Vì vậy nhóm phải kiểm tra nơi dùng metadata này, log mức độ gặp giá trị cũ, và có kế hoạch không khiến những giá trị ấy làm hỏng bước tiếp theo. Nếu không thể chứa dữ liệu cũ một cách an toàn, không bật flag theo cách này; hãy chuyển client sang hợp đồng mới hoặc dùng một cơ chế chuyển tiếp khác.

Điều kiện thay đổi: sau khi hợp đồng v2 được công bố, bật strict validation cho mọi request v2. Thiếu trường hoặc gửi reference 41 ký tự đều bị từ chối trước khi giao dịch được ghi; số dư giữ ở 100. Client v1 vẫn theo hợp đồng v1 trong giai đoạn hỗ trợ đã công bố. Không thể vừa tuyên bố endpoint cũ bắt buộc trường mới ngay lập tức, vừa kỳ vọng client cũ không đổi vẫn hoạt động.

## 27. Schema và dữ liệu không quay ngược cùng binary

Giả sử `reference_code` cần một cột mới. Khi database và ứng dụng cho phép, một trình tự có thể là thêm cột tương thích trước; deploy code đọc được cả trạng thái cũ và mới; bắt đầu ghi/backfill theo kế hoạch; chỉ áp ràng buộc mới sau khi mọi writer và dữ liệu đã đáp ứng điều kiện. Đây là một hướng triển khai, không phải recipe áp dụng cho mọi engine. Trong PostgreSQL 19, `NOT VALID` hiện dùng được với foreign key, CHECK và not-null: khi thêm ràng buộc, database bỏ lượt quét dữ liệu cũ nhưng vẫn áp ràng buộc cho các lần ghi mới; ta có thể kiểm tra dữ liệu cũ bằng bước validate sau. Lock và thời gian quét vẫn phụ thuộc dạng lệnh `ALTER TABLE`. Hãy kiểm tra engine, lock, kích thước dữ liệu, giá trị null và cách deploy trước khi chọn trình tự. [PostgreSQL 19: ALTER TABLE](https://www.postgresql.org/docs/19/sql-altertable.html)

Nếu rollback binary về phiên bản cũ nhưng schema đã bỏ cột cũ mà binary còn cần đọc, chương trình cũ có thể không khởi động hoặc request sẽ lỗi. Nếu một thao tác đã ghi dữ liệu không thể khôi phục chính xác, triển khai binary trước đó không thể làm dữ liệu biến mất khỏi người nhận hay hoàn lại side effect đã xảy ra. Phục hồi có thể cần migration tiến, thao tác bù, khôi phục backup hoặc quy trình reconciliation.

Vì vậy hãy nghĩ rollback như một kế hoạch có điều kiện: artifact nào có thể chạy với schema hiện tại, dữ liệu nào đã thay đổi, tác dụng phụ nào đã gửi ra ngoài, và điều gì xác nhận việc phục hồi thành công. [Xem thêm: Schema migration và tương thích phiên bản ứng dụng](/vi/notes/go/api-evolution-versioning-and-deprecation/)

## 28. Rollout an toàn cần tín hiệu sau deploy

Deploy thành công chỉ cho biết hệ thống đã nhận artifact và bước deploy hoàn tất theo tiêu chí của nó. Sau đó, health check, lỗi theo endpoint/client version, latency, saturation và metric nghiệp vụ giúp ta thấy hành vi đang đổi thế nào. Một canary hoặc rollout theo nhóm giảm số người có thể bị ảnh hưởng trước khi ta quyết định mở rộng.

Trước khi bắt đầu, đặt ngưỡng dừng và người chịu trách nhiệm. Nếu tỷ lệ `422` tăng ở client v2 hoặc balance/error metric thay đổi bất thường, có thể tắt release toggle nếu hành vi đó được thiết kế để tắt an toàn. Nếu sai sót nằm ở schema hay dữ liệu, flag có thể chỉ chặn đường code mới chứ không sửa dữ liệu đã ghi. Lúc đó phải chuyển sang kế hoạch phục hồi phù hợp.

## 29. Build xanh còn thiếu bằng chứng nào để phát hành an toàn?

Hãy bắt đầu bằng câu hỏi “dấu xanh thuộc về commit và artifact nào?” Sau đó kiểm tra các phần nằm ngoài những job đã chạy: hợp đồng với client cũ, schema và dữ liệu production, cấu hình/secret, quyền của workflow, khả năng chịu lỗi khi deploy dở, và tín hiệu cho biết người dùng đang gặp gì.

Trong ví dụ trên, build xanh chưa tự chứng minh client cũ vẫn dùng được, validator mới không loại nhầm request hợp lệ, migration tương thích với binary cũ, flag chỉ mở đúng cohort, hay việc rollback sẽ khôi phục cả dữ liệu. Mỗi điều cần bằng chứng tương ứng: test hợp đồng, test tích hợp, kiểm tra migration, kiểm soát quyền, smoke test và tín hiệu sau deploy. Không phải mọi thay đổi đều cần cùng một bộ cổng; mức kiểm tra phải theo hậu quả nếu điều kiện sai.

## 30. Tự kiểm tra: tắt flag có đủ để rollback không?

Một release toggle được bật cho một số request. Những request đó đã ghi `reference_code` vào database và gửi thông báo cho một dịch vụ khác. Sau đó nhóm tắt flag.

**Cách suy luận:** Tắt flag chỉ thay đổi các request đi qua điểm quyết định toggle từ đây về sau. Nó không tự xóa dữ liệu đã ghi, không thu hồi thông báo đã gửi và không đảm bảo phiên bản code cũ còn tương thích với schema mới. Ta phải xác định dữ liệu/side effect nào đã xảy ra, kiểm tra binary cũ với schema hiện tại, rồi chọn rollback, forward fix hoặc thao tác bù. Toggle là một nút điều khiển phát hành; nó không phải máy quay ngược toàn bộ trạng thái hệ thống.

## Nguồn đọc

- *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, Chương 13, “Continuous Integration”, PDF pp.199–224. Các màn hình và phiên bản GitHub Actions, Go, JavaScript, Python trong chương là ví dụ ở thời điểm sách được biên soạn; bài giữ nguyên cơ chế và cập nhật cách đọc theo tài liệu hiện hành.
- *Clean Code, Second Edition*, Chương 31, “Small Cycles”, PDF pp.560–570. Phần kể lịch sử quản lý mã nguồn được dùng để giải thích chi phí của chu kỳ tích hợp dài, không xem là tiêu chuẩn bắt buộc cho mọi nhóm.
- [GitHub Actions workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax), [deployment environments](https://docs.github.com/en/actions/concepts/workflows-and-actions/deployment-environments), [secure use](https://docs.github.com/en/actions/reference/security/secure-use).
- [Go Release History and Policy](https://go.dev/doc/devel/release), [Go Data Race Detector](https://go.dev/doc/articles/race_detector), [Martin Fowler: Feature Toggles](https://martinfowler.com/articles/feature-toggles.html), [Google Engineering Practices: Small CLs](https://google.github.io/eng-practices/review/developer/small-cls.html).

## Đọc tiếp

- [Kiểm thử hành vi từ đúng tầng sở hữu nó](/vi/notes/go/testing-behavior-boundaries-and-top-down/) — chọn kiểm tra bảo vệ đúng hành vi.
- [API: tiến hóa, phiên bản và ngừng hỗ trợ](/vi/notes/go/api-evolution-versioning-and-deprecation/) — thay hợp đồng mà client đang dùng.
- [Review và cộng tác có mục tiêu](/vi/notes/go/engineering-review-collaboration-and-feedback/) — giữ thay đổi tập trung và dễ kiểm tra.

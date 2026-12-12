---
title: "Rollout, canary và giới hạn rollback"
category: "System Design"
tags: ["system-design", "deployment", "microservices", "rollout", "rollback"]
description: "Theo dõi một thay đổi từ commit thành artifact, qua môi trường và traffic production; chọn cách triển khai, đọc tín hiệu canary, giữ tương thích khi nhiều phiên bản cùng chạy và biết rollback thực sự hoàn tác được gì."
updated: 2026-11-28
translationKey: "system-design/deployment-rollouts-and-rollback-boundaries"
draft: false
---

Một phiên bản mới của dịch vụ có thể chạy tốt trong máy của người viết nhưng hỏng ngay khi ra production. Có thể máy production thiếu runtime; cấu hình khác môi trường kiểm thử; một pod mới chưa sẵn sàng đã nhận request; hoặc service mới ghi một trạng thái mà phiên bản cũ không hiểu. Mỗi lỗi nằm ở một ranh giới khác nhau. Vì vậy, triển khai an toàn không chỉ là lệnh đưa binary lên máy.

Bài này lần theo cả hành trình đó: tạo artifact có thể truy ngược về mã nguồn, đưa cùng artifact qua các môi trường, chọn nơi và cách chạy dịch vụ, rồi tăng dần mức tiếp xúc với người dùng. Ta cũng sẽ tách ba việc dễ bị gọi chung là “rollback”: đổi traffic về phiên bản cũ, chạy lại binary cũ, và khôi phục schema hoặc dữ liệu. Hai việc đầu có thể nhanh; việc cuối thường cần một kế hoạch riêng.

Bạn có thể đọc trước [cách client giao tiếp với API](/vi/notes/network/api-communication/) và [ranh giới kiểm thử giữa các service](/vi/notes/system-design/distributed-testing-and-contract-confidence/). Bài này dùng các khái niệm ấy để trả lời một câu hỏi vận hành: phiên bản nào đang chạy, nhận traffic nào, đọc và ghi loại dữ liệu nào, và ta sẽ làm gì khi một tín hiệu xấu xuất hiện?

## 1. Triển khai gồm cả quy trình lẫn môi trường chạy

Triển khai (deployment) có hai phần gắn với nhau. **Quy trình triển khai** là các bước đưa phần mềm từ nơi phát triển vào production. **Kiến trúc triển khai** là môi trường cung cấp máy tính, mạng, lưu trữ, cấu hình, định tuyến và cơ chế giữ các instance hoạt động. Nếu chỉ tự động hóa lệnh copy binary mà không hiểu môi trường khởi động, health check và routing, ta mới tự động hóa được một mảnh nhỏ.

Khi hệ thống chỉ có một ứng dụng, một nhóm người vận hành có thể đăng nhập vào máy chủ, cài runtime, chép tệp và khởi động ứng dụng. Khi có hàng chục service độc lập, mỗi service có nhiều instance và dependency khác nhau, cách làm thủ công không mở rộng theo số phiên bản cần phát hành. Một quy trình tốt phải cho biết artifact nào đang được kiểm tra, artifact đang ở môi trường nào, instance nào đã sẵn sàng và traffic đang đi đâu.

Mục tiêu không phải là có nhiều công cụ hơn. Mục tiêu là một thay đổi có thể đi qua đường phát hành lặp lại được, với trạng thái và người chịu trách nhiệm rõ ràng. Khi lỗi xảy ra, đội biết dừng ở bước nào và phiên bản nào vẫn phục vụ được.

Figure 12.1 cho thấy vì sao cần nhìn cả hai phần. Ứng dụng từng được cài trên máy vật lý lâu dài; sau đó VM, container và serverless lần lượt che bớt những lớp hạ tầng mà đội phải tự quản lý. Sách minh họa sự chuyển dịch bằng các mốc lịch sử như AWS EC2, Docker và AWS Lambda. Ý chính không phải những mốc đó là quy luật cho mọi tổ chức, mà là môi trường chạy ngày càng được tự động hóa, nhẹ hơn và có thể tạo rồi bỏ đi nhanh hơn.

Figure 12.2 biến kiến trúc production thành bốn năng lực cần có: **service management interface** để tạo, cập nhật và cấu hình service; **runtime service management** để duy trì số instance mong muốn và khởi động lại instance gặp lỗi; **monitoring** để cung cấp log, metric và cảnh báo; **request routing** để đưa yêu cầu đến đúng service. Một pipeline chỉ gửi artifact đến máy chưa thay thế được các năng lực này. Khi đánh giá nền tảng, hãy hỏi ai cung cấp từng năng lực và lúc instance, node hoặc đường truyền hỏng thì cơ chế nào phản ứng.

## 2. CI là thực hành tích hợp thường xuyên, không chỉ là tên của máy chạy build

Continuous integration (CI) giúp các thay đổi được ghép với mã hiện có thường xuyên để lỗi tích hợp lộ ra sớm. Máy CI phát hiện commit, lấy đúng mã nguồn, biên dịch, chạy các kiểm tra đã chọn và tạo artifact. Máy CI chỉ là công cụ; nếu nhóm để các nhánh riêng kéo dài nhiều tuần, không có test hành vi, hoặc để build đỏ tồn tại nhiều ngày thì việc có một server CI chưa tạo nên thực hành CI.

Ba câu hỏi của Jez Humble giúp kiểm tra thực hành này: nhóm có đưa thay đổi vào mainline mỗi ngày không, có bộ test xác nhận hành vi không, và khi build hỏng thì sửa nó có phải ưu tiên số một không? Nhánh ngắn hạn vẫn có thể dùng, miễn là thay đổi được tích hợp thường xuyên thay vì dồn đến cuối. Khi build đỏ, tạm dừng các check-in không nhằm sửa lỗi cho tới khi build xanh lại; nếu cứ thêm thay đổi, sẽ khó tìm nguyên nhân và thời gian khôi phục thường dài hơn.

Ví dụ, một commit đổi kiểu field từ số nguyên sang chuỗi có thể vẫn biên dịch riêng trong service nhưng làm consumer parse thất bại. Nếu pipeline chỉ kiểm tra cú pháp, build xanh chưa trả lời được câu hỏi giao tiếp. Chọn các lớp kiểm tra theo ranh giới; [bài về kiểm thử phân tán](/vi/notes/system-design/distributed-testing-and-contract-confidence/) giải thích các bằng chứng khác nhau mà unit, integration, contract và canary cung cấp.

Artifact sau khi build nên được lưu trong một kho artifact để các bước sau dùng lại. Nếu đầu vào của build được quản lý bằng version control, đội có thể tạo lại artifact khi cần và lần từ artifact đã triển khai về commit, mã nguồn cùng các kiểm tra đã chạy. Nhờ vậy, ta có bằng chứng rõ hơn rằng thứ đang được xác nhận chính là thứ sẽ được đưa lên môi trường tiếp theo.

## 3. Ranh giới build nên cho phép service phát hành độc lập

Có thể đặt toàn bộ mã vào một kho và dùng một build lớn tạo artifact cho mọi service. Cách này chỉ hợp khi nhóm chấp nhận phát hành các service theo cùng nhịp; sách xem đó là lựa chọn có thể dùng trong thời gian ngắn lúc dự án còn rất sớm và một nhóm làm tất cả. Nhưng khi chỉ một dòng đổi ở Catalog mà build lại mọi service, pipeline kiểm tra nhiều thứ không liên quan, chu kỳ feedback dài hơn và khó biết artifact nào cần triển khai. Trong ví dụ của sách, các artifact còn mang cùng build number; nhìn commit message để đoán chính xác service nào thật sự đổi trở nên khó. Nhóm thường rơi vào thói quen phát hành mọi thứ cùng lúc. Nếu build chung đỏ, nó cũng chặn thay đổi ở các service khác, còn nhiều nhóm cùng dùng một build thì khó xác định ai chịu trách nhiệm.

Một kho duy nhất với nhiều build theo thư mục là một điểm giữa: code được tổ chức chung nhưng build có thể chạy riêng. Tác giả thích cách này hơn một build khổng lồ, nhưng một commit vẫn có thể chạm nhiều service và vô tình ghép thay đổi. Mô hình ông ưu tiên là mỗi service có repository và CI build riêng; test nằm cùng source để luôn biết bộ nào cần chạy, và build tạo artifact của service đó. Cách này làm ownership rõ hơn, còn thay đổi thật sự xuyên repository thì cần script hoặc workflow điều phối.

Độc lập phát hành là mục tiêu chứ không phải giáo điều. Trong dự án mới, domain và boundary còn churn, build chung có thể giảm chi phí đổi code qua service; đổi lại, đội phải chấp nhận phát hành cả cụm và coi đây là bước chuyển tiếp. Khi API ổn định, tách build riêng. Nếu sau vài tuần hoặc một vài tháng vẫn chưa tách được ranh giới ổn định, sách gợi ý gộp lại thành service lớn hơn nhưng giữ module bên trong, rồi chờ hiểu domain tốt hơn.

## 4. Pipeline đưa cùng một artifact qua các bước xác nhận

Một CI build có thể chia các phép kiểm tra nhanh và chậm thành từng stage: nếu unit test nhanh đã thất bại thì không cần đợi hết nhóm test dài mới nhận feedback. Build pipeline cho thấy một phiên bản đã qua bước nào và còn bước nào. Continuous delivery (CD) mở rộng pipeline để mô hình hóa toàn bộ đường từ commit tới production, gồm bước tự động lẫn bước thủ công. Một đường đi mẫu là biên dịch và test nhanh → test chậm → UAT → kiểm thử hiệu năng → production. Nếu UAT do người thực hiện, pipeline vẫn có thể giữ trạng thái chờ; sau khi người phụ trách xác nhận thành công thì phiên bản mới được đi tiếp. Mỗi check-in trở thành release candidate cần có bằng chứng về mức sẵn sàng phát hành.

Tạo artifact một lần và đưa nó qua từng stage, thay vì build lại một bản khác cho mỗi môi trường. Gắn artifact với commit và các check đã qua để truy lại đúng phiên bản khi có sự cố. Trong hệ microservice, mỗi service cần pipeline riêng nếu muốn release độc lập; artifact của service đó mới là đơn vị đi qua đường kiểm tra và phát hành.

CD nghĩa là từng thay đổi có thể được chuẩn bị để phát hành; nó không buộc mọi commit phải tự động nhận traffic production. **Triển khai** có thể đưa phiên bản vào môi trường production nhưng chưa mở traffic cho người dùng. **Phát hành** là cho phép người dùng hoặc một phần traffic sử dụng behavior đó. Tách hai thao tác giúp ta kiểm tra phiên bản ở production trước khi mở rộng ảnh hưởng.

## 5. Artifact có thể mang theo runtime hoặc chỉ mang phần ứng dụng

Gói theo ngôn ngữ như gem, JAR/WAR hoặc Python package có thể gọn và dùng tài nguyên hiệu quả, nhưng chưa chắc đủ để chạy service. Máy đích có thể cần runtime, thư viện và process manager như Apache/Nginx; Puppet hoặc Chef có thể cài đặt và cấu hình phần còn thiếu. Nếu nhiều service cùng dùng một process hoặc application container, chúng còn chia sẻ tài nguyên và vòng đời chạy. Khi các service dùng nhiều stack, đội triển khai phải hiểu các kiểu package và công cụ khác nhau. Tự động hóa như Chef, Puppet hoặc Ansible có thể che đi một phần khác biệt này, nhưng không làm chúng biến mất.

Trong pattern ở Chương 12, pipeline tạo một gói thực thi như JAR/WAR rồi giao gói đó cho môi trường production. Máy đích đã có JDK/JRE; runtime khởi chạy service thành một instance. **Instance không nhất thiết đồng nghĩa với một process của hệ điều hành**: Java thường chạy một service instance trong một JVM, còn một số runtime có thể tạo nhiều worker process. Figure 12.4 tách các instance thành các process riêng: chúng dùng chung máy và OS nhưng vẫn có ranh giới process. Figure 12.5 đặt nhiều instance trong cùng application container/process: cách này chia sẻ thêm overhead, song không cô lập chúng khỏi nhau ở cấp process. Lỗi hoặc tiêu thụ tài nguyên quá mức trong một instance vì vậy có thể ảnh hưởng các instance còn lại.

Đổi lại, package theo ngôn ngữ có thể phát hành nhanh: pipeline chỉ chuyển gói tương đối nhỏ và runtime thường khởi động service trực tiếp. Nhiều instance dùng chung máy, thậm chí cùng application container, cũng tiết kiệm tài nguyên. Cái giá là môi trường phải có đúng runtime và thư viện; vận hành cần hiểu từng stack; pattern này không tự cung cấp bộ điều khiển để giới hạn CPU/memory cho từng instance. Nếu nhiều instance còn chạy trong cùng process, việc chia tài nguyên và cô lập lỗi càng khó. Khi số instance tăng, việc xếp chúng lên máy sao cho không quá tải trở thành một bài toán riêng. VM cloud và container orchestrator có thể tự động hóa placement; deploy trực tiếp từng process thường buộc đội tự quyết định nhiều hơn. Pattern này chỉ hợp khi nền tảng runtime đồng nhất và lợi ích về tốc độ, mật độ chạy lớn hơn yêu cầu cô lập cùng các chi phí vận hành khác.

Gói theo hệ điều hành như RPM, deb hoặc MSI dùng công cụ cài đặt quen thuộc của máy đích. Package manager có thể cài, gỡ, tra thông tin, lấy package từ repository và cài dependency hệ điều hành; việc đó có thể thay một phần script cấu hình. Đổi lại, phải học và tạo package, rồi duy trì biến thể cho từng hệ điều hành. Nếu đội kiểm soát được máy triển khai, giảm số hệ điều hành có thể giảm khác biệt; nếu cần hỗ trợ nhiều nền tảng, chi phí đóng gói sẽ tăng. Để minh họa bước đóng gói, sách nêu fpm như một công cụ giúp tạo gói OS từ đầu vào khác như tarball. Với Windows, sách nhận xét MSI còn hạn chế ở thời điểm đó, nhắc NuGet cho thư viện phát triển và Chocolatey cho công cụ/dịch vụ; cách triển khai quen thuộc qua IIS cũng có thể khiến đội Windows không muốn dùng mô hình package này. Đây là ví dụ theo thời điểm xuất bản của sách, không phải khuyến nghị công cụ hiện hành.

Một VM image hoặc container image có thể đóng gói code cùng runtime và dependency, biến triển khai thành việc chọn artifact rồi khởi chạy. Nó giảm khác biệt do cài thủ công, nhưng image cần được build, quét, cập nhật và lưu trong registry. Artifact tự chứa không tự giải quyết secrets, dữ liệu bền vững, network policy hay tương thích schema.

## 6. Image bất biến giảm cấu hình trôi, nhưng state phải ở đúng nơi

Chạy script cấu hình trên từng máy vẫn mất thời gian, ngay cả khi công cụ bỏ qua package đã cài vì nó còn phải kiểm tra trạng thái. Trong ví dụ của sách, khởi tạo máy Ubuntu rồi cài JVM và các công cụ thu thập số liệu, log, monitoring có thể kéo dài thêm nhiều phút. Khi CI hoặc môi trường phát triển tạo máy mới nhiều lần trong ngày, ta lặp lại thời gian chờ này và feedback chậm đi. Trong production, nếu nền tảng chưa hỗ trợ deploy không gián đoạn, người dùng còn có thể phải chờ máy cài xong dependency trước khi ứng dụng mới chạy. Blue/green giảm cửa sổ đó bằng cách dựng phiên bản mới trước khi gỡ phiên bản cũ, nhưng không làm cho bước provision biến mất.

Custom VM image chuyển phần cài đặt dùng chung sang lúc chuẩn bị image: bắt đầu từ image nền, áp dụng cấu hình đã quản lý trong source control, rồi tạo image mới từ máy đã cấu hình. Khi deploy, khởi chạy image đó và chỉ cài phiên bản service mới nhất. Dependencies đã có sẵn nên những lần khởi tạo sau nhanh hơn; nếu chúng không đổi, các phiên bản service tiếp theo có thể dùng lại cùng base image.

Đổi lại, build image có thể mất lâu — ví dụ trong sách là phải chờ khoảng nửa giờ — và image có thể rất lớn; một image 20 GB khó di chuyển nhanh giữa các môi trường. Quy trình build còn khác nhau giữa VMware, AWS AMI, Vagrant hay các nền tảng khác. Packer là ví dụ theo thời điểm xuất bản của sách về cách dùng chung cấu hình để tạo image cho nhiều nền tảng; tên công cụ ở đây giải thích ý tưởng, không phải khuyến nghị công cụ hiện hành. Đội phát triển có thể cần một đường deploy nhanh hơn để không phải chờ build image cho mỗi lần thử.

Ta cũng có thể đóng gói cả service vào image, thay vì chỉ đóng gói dependency. Khi instance khởi động, service đã sẵn sàng; đội tập trung tự động hóa việc tạo và phát hành image. Artifact lúc này che đi khác biệt như service Ruby đóng gói kiểu nào hay service Java dùng JAR ra sao. Sách nêu Netflix như một ví dụ lịch sử về phát hành service dưới dạng AWS AMI.

Nếu mỗi máy được sửa trực tiếp sau khi tạo, cấu hình đang chạy có thể khác với code trong repository. Hiện tượng này gọi là configuration drift. Mô hình immutable server cấm thay đổi máy đang phục vụ: mọi thay đổi, dù nhỏ, đi qua pipeline để tạo máy mới rồi thay instance cũ. Có thể hạn chế cả đăng nhập SSH để tránh sửa tay. Mô hình này không bắt buộc phải dùng image, nhưng càng nhiều bước cài đặt lại thì cycle time vẫn càng dài.

Máy bất biến chỉ có ý nghĩa khi dữ liệu cần giữ không nằm duy nhất trên filesystem tạm của máy. Database, object, log và file cần sống qua lần thay instance phải được lưu ở hệ thống phù hợp. Cũng không nhúng password production vào image: image được phát hành và cache rộng hơn vòng đời secret, nên secret và cấu hình nhạy cảm cần được cung cấp ở runtime bằng cơ chế riêng.

## 7. Cùng artifact đi qua môi trường, cấu hình thay theo nơi chạy

Một pipeline có thể cần môi trường cho test chậm, acceptance/UAT, performance và production. Mỗi môi trường phục vụ một câu hỏi riêng. Service nên là cùng một bản phát hành ở mọi nơi, còn cấu hình và topology có thể khác: production có thể gồm nhiều host sau load balancer ở hai data center, trong khi test chỉ chạy trên một host. Môi trường production-like giúp phát hiện khác biệt về cluster, quyền, kết nối, tải hoặc topology sớm hơn; nhưng dựng hệ giống production đầy đủ có thể tốn kém và phản hồi chậm.

Một lỗi từng xảy ra khi production chạy WebLogic cluster còn test chỉ có một máy: một thay đổi khiến session không serialize được, nhưng test đơn máy không thể lộ lỗi replication giữa node. Bài học không phải là mọi test phải có 25 máy; hãy xem lỗi production tìm thấy và thời gian feedback để quyết định phần nào của topology cần tái hiện. Môi trường giống production nhất là môi trường trả lời câu hỏi đang quan tâm, không nhất thiết là bản sao tốn kém của toàn bộ hệ thống.

Đưa cùng artifact đã kiểm tra qua từng môi trường. Mức độ production-like không phải con số cố định: theo dõi lỗi chỉ xuất hiện ở môi trường downstream và thời gian feedback, rồi điều chỉnh phần topology cần tái hiện. Dùng cấu hình riêng để trỏ database, hostname, credentials, kích thước instance và số replica. Giữ số lượng biến cấu hình thấp: nếu một tham số có thể đổi hành vi cốt lõi theo môi trường, bug dễ xuất hiện chỉ ở một nơi và khó tái hiện. Với mỗi khác biệt, biết ai quản lý, phiên bản nào đọc nó và cách xác minh giá trị thực tế.

## 8. Cấu hình và định nghĩa môi trường là đầu vào có phiên bản

Chỉ giữ cấu hình thực sự khác theo môi trường, chẳng hạn địa chỉ database hoặc credentials; càng nhiều biến cấu hình có thể đổi hành vi cốt lõi, càng dễ có bug chỉ xuất hiện ở một môi trường. Tạo một artifact cho test và artifact khác cho production làm mờ bằng chứng: ví dụ, `Customer-Service-Test` qua kiểm thử không chứng minh `Customer-Service-Prod` an toàn để phát hành. Cách này còn tốn thời gian build, buộc ta biết trước các môi trường ở thời điểm build, và khiến việc giữ password production ngoài source control khó hơn.

Hãy tạo một artifact duy nhất rồi truyền cấu hình khi cài đặt hoặc tra cứu cấu hình ở runtime. Cấu hình có thể nằm trong file riêng cho từng môi trường, thành tham số cài đặt, hoặc được cung cấp bởi một hệ thống cấu hình chuyên dụng khi số service tăng. Secrets không nên lưu cùng source code hoặc gói phát hành; giới hạn quyền truy cập theo môi trường.

Định nghĩa môi trường có thể mô tả mapping từ service tới compute, network, storage, credentials và số instance. Định nghĩa này cần được version hóa để đội biết deployment đã yêu cầu điều gì. Ví dụ, môi trường phát triển có thể dùng instance nhỏ và một replica; production có nhiều replica, network segment và quyền truy cập khác nhau. Tên môi trường không làm cấu hình tự đúng: cần quan sát cấu hình đã áp dụng và có cách phát hiện drift.

Trong code, hãy tránh ép business rule vào model/DTO để phục vụ một cấu hình hay rollout cụ thể. Model giữ dữ liệu thuần; quy tắc kiểm tra input, trạng thái, tương thích và quyết định xử lý nằm trong service/use case/handler theo quy tắc repository.

Ví dụ ở chương 6 dùng cùng AMI `ami-e1e1234` cho hai môi trường: development chạy một node `t1.micro` ở `eu-west-1` với tham chiếu credentials `eu-west-ssh`; production dùng máy `m3.xlarge`, tham chiếu `prod-credentials` và năm node. Cỡ máy, số node, vùng chạy và danh tính credentials vì thế là dữ liệu cấu hình riêng theo môi trường, không cần tạo hai artifact ứng dụng. Tác giả đặt định nghĩa service ở nơi khác: `catalog-service` trỏ tới Puppet manifest `catalog.pp` và khai báo các cổng TCP 8080, 8081. Đội trong ví dụ tự đặt quy ước tạo load balancer khi service có hơn một node. Những giá trị này là quyết định vận hành cần ghi rõ. Mẫu cũ có `allowed: [WORLD]`, tức mở rộng ra toàn mạng; không sao chép cấu hình này vào production nếu chưa chủ ý, giới hạn truy cập và kiểm tra bảo mật. Ví dụ lưu credentials nhạy cảm trong repository riêng với quyền truy cập hạn chế; trong hệ thống hiện nay, hãy giữ secret ngoài source code và artifact, rồi cấp qua cơ chế quản lý secret phù hợp. Xây hệ thống tự động hóa kiểu này tốn công ban đầu nhưng có thể giảm thao tác lặp lại. Newman nêu Terraform như một công cụ còn mới vào thời điểm xuất bản cho bài toán mô tả hạ tầng trên nhiều nền tảng; giữ lại nguyên lý, còn đánh giá công cụ phải theo tình hình hiện tại.

## 9. Số service trên một host là quyết định về cô lập và chi phí

Ở đây, host là đơn vị cô lập có một hệ điều hành để cài và chạy service. Một máy vật lý có thể là một host; nếu dùng virtualization, cùng máy vật lý có thể chứa nhiều host là các VM riêng. Phân biệt hai lớp này giúp câu hỏi “bao nhiêu service trên một host?” không bị lẫn với “bao nhiêu host trên một máy vật lý?”.

Gom nhiều service vào một host có thể giảm số máy mà đội hạ tầng phải quản lý và giảm chi phí; virtualization cũng có overhead nên không phải lúc nào tạo thêm VM cũng miễn phí. Mô hình application container quen thuộc với đội chạy ứng dụng IIS hoặc Java servlet, và gần với cách developer chạy nhiều service trên máy local. Nhưng mức tiết kiệm phụ thuộc vào workload và cách đội vận hành, không chỉ vào số host.

Đổi lại, monitoring khó tách CPU của từng service khỏi CPU của cả host. Một service tải cao có thể chiếm tài nguyên của các service còn lại; sách kể trường hợp Gilt gặp ảnh hưởng dây chuyền khi workload giữa các service lệch nhau. Khi host hỏng, nhiều service cùng mất và phạm vi ảnh hưởng khó phân tích hơn. Nếu service có dữ liệu nhạy cảm hoặc cần network segment riêng, việc dùng chung host cũng có thể buộc các service khác chịu cùng cách cấu hình bảo mật.

Triển khai cũng dễ bị ghép đôi ngoài ý muốn. Các service có dependency mâu thuẫn có thể khó cùng cấu hình trên một máy. Nếu để đơn giản mà deploy nhiều service trong một lần, ta làm mất khả năng phát hành độc lập — một lợi ích cốt lõi của microservices. Dùng chung host không có nghĩa là phải dùng chung release: giữ từng service deploy riêng. Nếu host thuộc về nhiều team, câu hỏi ai có quyền đổi cấu hình thường kéo thêm nhóm trung tâm vào quy trình và giảm quyền tự chủ.

Mô hình nhiều service trên host cũng giới hạn artifact: image deployment hoặc immutable server khó áp dụng nếu phải gộp nhiều service thành một image và phát hành chúng cùng nhau. Scale riêng service cần thêm tài nguyên có thể bị vướng vào các service hàng xóm. Một service trên host riêng tăng số instance và chi phí quản lý, nhưng giúp ownership, scale, giám sát và blast radius rõ hơn.

Sự đánh đổi này thay đổi theo giá và thời gian cấp compute. Khi muốn thêm host phải mua máy vật lý với lead time dài và cam kết tiền nhiều năm, việc nhồi service để tiết kiệm tài nguyên có sức hấp dẫn lớn. Compute theo nhu cầu và virtualization đã làm việc thêm host linh hoạt hơn; vì vậy hãy đánh giá lại giả định về khan hiếm thay vì giữ cách bố trí chỉ vì nó từng tiết kiệm.

Vì vậy, sách xem một service trên một host là hướng ưu tiên khi chưa có PaaS phù hợp để gánh phần vận hành của mô hình này. Khi đi theo hướng đó, provisioning, triển khai và quan sát cần được tự động hóa để số host tăng mà công việc thủ công không tăng tương ứng.

Application container như IIS hoặc Java servlet container chạy nhiều ứng dụng trong cùng container và process, chia sẻ runtime cùng công cụ quản lý. Nó có thể cung cấp clustering và monitoring; ví dụ, năm Java service trong một servlet container chỉ chịu overhead của một JVM thay vì năm JVM độc lập. Đổi lại, các service chia sẻ process, thread, tài nguyên và vòng đời, đồng thời bị ràng buộc vào cùng stack. Những tiện ích này không tự giải quyết quan sát liên-service hay trạng thái phân tán; hãy xác định nhu cầu cụ thể trước khi chấp nhận sự ghép nối.

Application container còn có những chi phí khó thấy: nó khóa đội vào một stack, có thể kéo theo lựa chọn automation, và clustering dựa trên shared in-memory session state thường đi ngược mục tiêu scale service độc lập. Lifecycle nhiều ứng dụng trong cùng JVM, phân tích thread/resource và startup chậm cũng làm feedback khó hơn; một số container còn tốn license và tài nguyên. Công cụ monitoring bên trong container không thay được quan sát nối các service với nhau. Nếu gom nhiều service, hãy giữ chúng thành artifact tự chạy để vẫn có thể deploy riêng; sách nêu Nancy, embedded Jetty và Dropwizard như ví dụ theo thời điểm xuất bản.

## 10. PaaS và tự động hóa đổi cách ta trả chi phí vận hành

Platform as a Service (PaaS) cho đội triển khai ở abstraction cao hơn host: cung cấp artifact, cấu hình và số instance; nền tảng lo một phần provisioning, chạy, health và scaling. PaaS tốt giúp giảm việc vận hành lặp lại. Nếu abstraction che mất nhu cầu đặc thù hoặc heuristic scale không hợp workload, việc thiếu quyền sửa sâu trở thành giới hạn.

Tự động hóa là yêu cầu ở cả mô hình tự quản host lẫn PaaS. Khi số service tăng, nhóm phải triển khai, cập nhật cấu hình, thu log, quan sát health và hỗ trợ developer. Tự phục vụ cho phép developer triển khai vào môi trường dev/test bằng cùng toolchain về nguyên tắc với production, giảm công việc đợi một nhóm trung tâm chạy lệnh hộ.

Tự động hóa không đồng nghĩa giao mọi quyết định cho thuật toán. Người vận hành cần biết automation đang áp dụng phiên bản, cấu hình và target nào; cần có quyền dừng khi điều kiện vượt ngưỡng; và cần audit trail để hiểu ai/điều gì đã thay đổi. Quy trình tự động nhưng không quan sát được chỉ làm lỗi lặp nhanh hơn.

PaaS thường nhận artifact đặc thù stack như Java WAR hoặc Ruby gem rồi tự provision và chạy nó. Có nền tảng tự chọn scale, có nền tảng để đội chỉ định số node; lựa chọn thứ hai thường ít phụ thuộc heuristic chung hơn. Theo bối cảnh cuốn sách được viết, PaaS hosted trưởng thành hơn self-hosted và Heroku là ví dụ nổi bật; đây không phải đánh giá hiện tại. Khi abstraction xử lý kém workload khác thường, đội có ít khả năng vào bên trong để sửa.

Automation nên bao phủ cả thao tác host lẫn software: tạo/tắt VM, deploy code, áp dụng database change, xem process và thu log. Hai ví dụ trong sách cho thấy tooling được đầu tư ban đầu rồi tốc độ tăng: REA đưa hai service đầu vào production trong ba tháng đầu, khoảng 10–15 service ở ba tháng tiếp theo, rồi 60–70 service sau 18 tháng; Gilt tăng từ khoảng 10 service năm 2010 lên hơn 100 năm 2012 và hơn 450 năm 2014 — tương đương xấp xỉ ba service mỗi developer trong giai đoạn được mô tả. Sách xem automation và developer tooling là yếu tố hỗ trợ, không phải lời hứa rằng tự động hóa một mình sẽ tạo cùng kết quả.

## 11. Deployment interface tách yêu cầu của người dùng khỏi chi tiết từng nền tảng

Một interface triển khai nhất quán nên nhận biết ít nhất ba thứ: service/artifact nào, phiên bản nào, và môi trường nào. Ví dụ, developer muốn chạy Catalog ở local bằng code hiện tại; CI muốn cài build §b456§ vào môi trường kiểm thử; QA muốn lấy artifact đã được đánh dấu mới nhất vào môi trường tích hợp. Mọi trường hợp cần trả lời rõ version được chọn là gì.

Wrapper script, CLI hoặc API có thể chuyển yêu cầu ấy thành thao tác phù hợp trên VM, container hay PaaS. Topology khác nhau giữa môi trường nên được ẩn sau định nghĩa cấu hình, nhưng kết quả triển khai vẫn cần trả về trạng thái: instance nào được tạo, readiness ra sao, endpoint nào nhận traffic, và artifact digest nào đang chạy.

Environment definition là mapping từ service tới compute/network/storage, chứ không chỉ là file YAML. Số node, kích thước máy, credentials, port, load balancer và dependency phải có ý nghĩa nhất quán. Quy ước thuận tiện như tự tạo load balancer khi có nhiều node cũng là business rule vận hành; ghi rõ và kiểm tra nó thay vì để người dùng đoán.

Có thể biểu diễn cùng giao diện bằng ba lần gọi: “deploy artifact=catalog environment=local version=local” cho code đang phát triển; “deploy artifact=catalog environment=ci version=b456” cho build CI; và “deploy artifact=catalog environment=integrated_qa version=latest” cho QA. Nhờ vậy, dev, CI và QA dùng cùng giao diện dù topology bên dưới khác nhau. latest phải được định nghĩa rõ trong kho artifact; khi cần tái hiện sự cố hoặc phát hành có kiểm soát, hãy ghim build number hoặc digest cụ thể. Sách nêu Fabric kết hợp Boto, Capistrano và PowerShell như các cách triển khai giao diện này ở thời điểm xuất bản; đây là ví dụ lịch sử, không phải danh sách công cụ bắt buộc hiện nay.

## 12. Ảo hóa VM, Vagrant và container giải quyết những vấn đề khác nhau

VM mô phỏng máy có OS/kernel riêng và được hypervisor cấp CPU, memory, I/O. Nó tạo ranh giới cô lập mạnh hơn process/container nhưng có overhead và khởi động chậm hơn. Chia một máy vật lý thành thật nhiều VM không miễn phí: hypervisor và OS khách cũng tiêu thụ tài nguyên, nên mật độ quá cao có thể làm phần overhead tăng.

Trong cách phân loại của sách, Type 2 đặt hypervisor trên host OS; Type 1 chạy trực tiếp trên hardware. Hypervisor ánh xạ CPU/memory và điều khiển VM, nhưng chính host OS, guest OS và hypervisor đều tiêu thụ tài nguyên. Tác giả ví overhead như vách ngăn trong ngăn kéo: thêm VM giúp chia và quản lý host rõ hơn nhưng các lớp cách ly cũng chiếm chỗ. Các tên sản phẩm và cách nhóm hypervisor cần được hiểu trong bối cảnh xuất bản của sách.

Vagrant trong ví dụ sách tạo cụm máy ảo dùng cho dev/test trên laptop; định nghĩa máy, mạng và image có thể chia sẻ trong repository. Nó hữu ích khi cần dựng topology nhiều host hoặc thử một máy hỏng, nhưng laptop có giới hạn tài nguyên. Không dựng được toàn bộ hệ thống local có thể cần stub dependency; khi đó phải biết stub bỏ qua điều gì.

File Vagrant mô tả VM, network và image nền để team cùng dựng một topology local có thể lặp lại. Có thể tắt một VM để thử failure hoặc map thư mục code từ host để sửa nhanh. Sách dùng VirtualBox làm backend thường gặp ở thời điểm viết; môi trường Vagrant có thể dùng hệ virtualization khác. Tạo nhiều VM local nhanh hơn chờ cloud nhưng dễ vượt khả năng laptop, khi đó stub dependency có thể để lại khoảng trống kiểm thử.

Khi đưa service lên production bằng VM, Figure 12.6 chuyển code thành một VM image chứa service và toàn bộ runtime/dependency cần thiết. Pipeline tạo AMI; mỗi service instance chạy trong một EC2 VM; Auto Scaling group cố giữ số instance khỏe mạnh mong muốn; load balancer đưa request đến các VM. Như vậy, bước deploy chủ yếu yêu cầu nền tảng tạo VM từ image thay vì cài riêng từng runtime trên máy đang chạy. AWS và tên dịch vụ trong hình là ví dụ theo thời điểm sách xuất bản.

VM image che giấu khác biệt của stack: sau khi đóng gói, service có thể được deploy như một hộp đen qua API quản lý VM. Mỗi VM có CPU và memory được cấp riêng, nên instance khác không thể lấy tài nguyên đó trực tiếp. Cloud công cộng còn cung cấp scheduling, load balancing và autoscaling đã được tự động hóa. Đổi lại, mỗi service mang theo cả guest OS; các cỡ VM cố định có thể làm workload nhỏ dùng tài nguyên kém hiệu quả. Build, chuyển image qua mạng và boot OS làm deployment chậm hơn; đội vẫn phải vá OS/runtime và gánh quản trị hệ thống. Chọn VM khi ranh giới cô lập và tính tự chứa của image đáng với chi phí này.

Container thay guest OS riêng bằng ảo hóa ở cấp hệ điều hành. Một container chạy một hoặc nhiều process trong sandbox, có filesystem riêng và thường có địa chỉ IP riêng, nhưng các container trên cùng máy vẫn chia sẻ OS/kernel của host. Runtime dùng cơ chế của OS để cô lập process; vì thế container nhẹ hơn VM nhưng không phải một máy có kernel riêng. Figure 12.7 cho thấy cả container lẫn OS dùng chung trên một máy. Runtime có thể giới hạn CPU, memory và tùy cách cài đặt cả I/O; khai báo giới hạn giúp một container không chiếm hết tài nguyên host.

Trong workflow Docker ở Figures 12.8 và Listings 12.1–12.3, Dockerfile mô tả base image, cách cài phần mềm, chép ứng dụng vào image và lệnh khởi động; ví dụ sách còn gắn health check vào container. `docker build` tạo image từ Dockerfile cùng build context, rồi image được gắn tag phiên bản và đẩy lên registry. Ở production, host kéo image từ registry và tạo container; layered filesystem cho phép chỉ truyền những layer chưa có ở đích. `docker run` có thể đặt tên container, map port host sang port container và truyền cấu hình ngoài image qua environment variables. Các lệnh, base image và health-check endpoint trong listing là ví dụ theo thời điểm xuất bản, không nên chép nguyên xi cho stack hiện hành.

Container có thể cô lập instance và giới hạn tài nguyên, đồng thời đóng gói stack phía sau API quản lý container. Image thường build, truyền và khởi động nhanh vì không cần boot một guest OS cho mỗi instance. Nhưng khả năng quản lý của Docker engine trên một host không tự xử lý host bị hỏng. Docker Compose mô tả một nhóm container bằng YAML và phù hợp cho phát triển/test, nhưng vẫn giới hạn ở một máy; production nhiều máy cần orchestrator để xếp lịch và duy trì workload trên cả cụm. Container cũng không xóa công việc vận hành: đội vẫn phải rebuild và vá image cùng runtime/dependency; nếu không dùng nền tảng container được quản lý, họ còn phải quản trị container infrastructure và có thể cả VM host. Managed service giảm một phần công sức về host/cluster, chứ không tự chịu trách nhiệm cho cập nhật image ứng dụng.

Linux container tách process space và giới hạn tài nguyên qua kernel dùng chung, do đó tạo nhanh và dùng phần cứng dày đặc hơn VM. Chia sẻ kernel nghĩa là container không phải máy hoàn toàn độc lập; network, mount, quyền và cấu hình isolation cần hiểu rõ. Docker bổ sung image, registry, lifecycle và networking thuận tiện, nhưng Docker Engine chạy container trên một máy chưa phải scheduler chịu được máy hỏng.

Container là một nhánh trong cây process của Linux; kernel host áp dụng giới hạn tài nguyên và mọi container chia sẻ kernel đó. User space có thể khác distro — ví dụ Ubuntu host với CentOS container — nhưng kernel không tách riêng. Khởi động vì thế có thể chỉ vài giây thay vì vài phút như VM, và resource limit có thể chỉnh sát hơn. Đổi lại, LXC cần định tuyến traffic từ bên ngoài; port forwarding có thể tốn công. Shared kernel cũng có nghĩa container không phải ranh giới tin cậy hoàn chỉnh cho code độc hại; nếu cần cô lập mạnh hơn, cân nhắc VM và kiểm soát bảo mật bổ sung.

Docker cung cấp abstraction application image/container cùng registry để lưu và version artifact. Một workflow local có thể dùng một VM Vagrant chứa Docker thay vì một VM cho mỗi service. Sách còn nêu CoreOS như OS tối giản lấy Docker làm trung tâm và ví dụ chạy LXC trên EC2 để kết hợp máy ảo theo nhu cầu với container nhẹ; đây là ví dụ lịch sử. Ở cuối mục, Newman gọi Docker trên một máy là một PaaS đơn giản: nó giúp cấp container nhanh nhưng chưa điều phối nhiều Docker host. Theo bối cảnh lúc sách xuất bản, Docker đã được dùng ở production; Kubernetes và công nghệ cluster của CoreOS là những hướng scheduler được nhắc đến, còn Deis thử xây PaaS kiểu Heroku trên Docker. Đây đều là ví dụ lịch sử, không phải bảng xếp hạng công cụ hiện nay. Dù dùng kết hợp, một Docker host đơn lẻ vẫn cần một orchestrator khác để xếp lịch và phục hồi workload khi host hỏng.

Newman mô tả Docker kèm scheduler như một lớp “containers as a service” nằm giữa IaaS và PaaS: Docker Engine chạy container trên một máy, còn scheduler nhận yêu cầu, tìm host phù hợp và quản lý workload trên nhiều máy. Vì vậy, container runtime không tự thay thế bộ điều phối cụm.

## 13. Orchestrator quản lý nhiều instance như một cụm tài nguyên

Docker Compose mô tả nhiều container cùng chạy trên một máy, rất hữu ích cho môi trường phát triển hoặc test tích hợp. Nhưng nếu máy đó hỏng, Compose không tự chuyển workload sang máy khác. Production cần một lớp quản lý cụm có thể chọn node, theo dõi trạng thái mong muốn, khởi động lại instance và cập nhật nhiều phiên bản theo quy tắc.

Đừng gộp **resource limit** với **resource request**. Runtime dùng limit để chặn mức CPU/memory (và tùy implementation, I/O) mà container được phép dùng; scheduler dùng request để chọn máy có đủ capacity. Request thấp hơn nhu cầu thực có thể khiến các workload cạnh tranh trên node, còn request quá cao có thể làm pod không được xếp lịch dù vẫn còn phần tài nguyên không được khai báo. Limit bảo vệ host; request giúp scheduler dự đoán chỗ đặt workload.

Orchestrator như Kubernetes gom CPU, memory và storage của nhiều node thành pool, chọn vị trí chạy workload, giữ số instance mong muốn và cung cấp service discovery/load balancing. Tài nguyên request quan trọng: scheduler dùng nó để chọn node; nếu khai báo thấp hơn nhu cầu thực, workload có thể tranh chấp; nếu khai báo quá cao, cụm có thể từ chối xếp lịch dù máy còn tài nguyên thực tế.

Kubernetes có control plane nhận cấu hình và điều phối desired state, còn node chạy workload. API server là mặt quản lý; scheduler chọn node; controller liên tục so trạng thái thật với trạng thái khai báo; kubelet trên node giữ pod chạy. Đây là mô hình hội tụ: người dùng khai báo muốn hai replica, controller sửa sai lệch khi một replica mất. Nó không chứng minh ứng dụng đã xử lý đúng request.

Figure 12.9 chia việc của orchestrator thành ba nhóm: **resource management** gom CPU, memory và storage của nhiều máy; **scheduling** chọn node dựa trên request và các ràng buộc như affinity/anti-affinity; **service management** duy trì instance, đặt tên service, phân phối traffic và hỗ trợ cập nhật phiên bản. Chúng phối hợp với nhau nhưng không phải cùng một thao tác: scheduler quyết định đặt pod ở đâu, controller tiếp tục đưa số pod thực tế về số đã khai báo, còn Service đưa client tới những pod phù hợp.

Figure 12.10 cho thấy luồng điều khiển và luồng chạy. Developer hoặc deployment pipeline gửi khai báo qua Kubernetes API; API server xác nhận object, trạng thái cluster được lưu trong etcd, scheduler gán pod vào node và controller-manager chạy các vòng lặp sửa sai lệch. Trên node, kubelet đảm bảo container trong pod chạy; network component thực hiện routing tới các pod. Sách gọi control plane là “master” và vẽ kube-proxy trên mỗi node. Tên gọi hiện hành là control plane; kube-proxy là một cách triển khai Service networking, không bắt buộc nếu network plugin cung cấp chức năng tương đương. Cấu hình thật của cluster có thể phân tán các thành phần khác với hình.

## 14. Pod, Deployment và Service trả lời ba câu hỏi riêng

Pod là đơn vị chạy cơ bản, chứa một hoặc nhiều container chia sẻ network identity và volumes. Thường một pod chạy một service container; sidecar có thể hỗ trợ logging, proxy hay chức năng sát cạnh ứng dụng. Pod là đối tượng có thể bị thay mới; không nên coi IP pod hoặc filesystem tạm là danh tính và dữ liệu bền vững.

Deployment khai báo template pod, số replica và lịch sử rollout. Controller tạo ReplicaSet/Pod để đưa trạng thái thực về trạng thái mong muốn. Service cung cấp địa chỉ ổn định và phân phối traffic đến pod thỏa selector. Khi pod mới có IP khác, client dùng DNS/địa chỉ Service thay vì lưu IP của từng pod.

ConfigMap truyền cấu hình không bí mật; Secret là API object dành cho dữ liệu nhạy cảm, nhưng tên “Secret” không đồng nghĩa tự động có mọi chính sách bảo mật cần thiết. Cần phân quyền đọc, mã hóa/backup và tránh in giá trị ra log. Ví dụ trong sách dùng các API và manifest Kubernetes đời cũ; trong triển khai thật, hãy kiểm tra API version cùng hành vi hiện hành thay vì sao chép nguyên YAML.

Listing 12.4 nối những khái niệm này lại: Deployment khai báo hai replica và image; label trong template nối pod với Service; ConfigMap hoặc biến môi trường đưa endpoint dependency vào ứng dụng; database credential được lấy qua `secretKeyRef`. Đây là dữ liệu cấu hình, không phải business logic của image. Ví dụ tạo Secret bằng `--from-literal` chỉ minh họa object; không đưa mật khẩu thật vào command line hoặc lịch sử shell. Quyền đọc Secret phải hẹp, và nếu cần quản lý vòng đời/rotation thì phải có quy trình bên ngoài khai báo pod.

Service trong sách có ba cách phơi bày thường gặp. `ClusterIP` tạo địa chỉ nội bộ ổn định cho workload trong cluster; `NodePort` mở cùng một cổng qua địa chỉ các node để load balancer bên ngoài có thể gửi traffic vào; `LoadBalancer` yêu cầu cloud/provider tích hợp tạo load balancer bên ngoài. NodePort cho đội tự kiểm soát nhiều hơn nhưng phải vận hành lớp load balancing; LoadBalancer tiện hơn khi provider hỗ trợ, đổi lại các khả năng cấu hình phụ thuộc provider. Tên gọi “API gateway” trong mục này là service gateway của ứng dụng; Kubernetes Service chỉ đưa traffic tới pod, không tự thực hiện policy hay nghiệp vụ gateway.

## 15. Readiness, liveness và startup probe không thay thế nhau

**Readiness** trả lời “instance này có nên nhận traffic ngay lúc này không?”. Khi probe thất bại, Kubernetes đánh dấu pod không sẵn sàng và ngừng đưa pod đó vào endpoint của Service; tiến trình vẫn có thể tiếp tục chạy để hồi phục. Dùng nó cho thời gian khởi tạo, cache/config chưa tải xong hoặc trạng thái tạm thời không thể phục vụ.

**Liveness** trả lời “tiến trình bị kẹt đến mức nên khởi động lại không?”. Liveness thất bại liên tiếp khiến kubelet restart container. Nếu dùng liveness để kiểm tra một dependency ngoài đang chậm, sự cố dependency có thể khiến mọi pod restart liên tục, làm hệ thống tệ hơn. Chỉ kiểm tra điều mà restart thực sự có khả năng sửa.

**Startup probe** cho ứng dụng khởi động chậm đủ thời gian trước khi liveness/readiness bắt đầu. Nó tránh việc liveness giết ứng dụng đang khởi tạo hợp lệ. Các probe chỉ quan sát điều kiện đã cấu hình; endpoint luôn trả 200 nhưng nghiệp vụ ghi sai dữ liệu vẫn có thể được coi là ready. Vì vậy cần tách health của tiến trình khỏi tín hiệu correctness và SLO.

Listing 12.4 dùng health endpoint để cấu hình riêng readiness và liveness. Readiness quyết định pod có vào endpoints nhận traffic không; liveness quyết định kubelet có restart container không. Các khoảng chờ và số lần lỗi trong manifest là tham số của ví dụ, không phải giá trị dùng chung cho mọi service. Nếu readiness chỉ kiểm tra process mà không kiểm tra khả năng phục vụ, request vẫn có thể lỗi; nếu liveness restart pod vì dependency dùng chung đang chậm, nhiều replica có thể cùng restart và khuếch đại sự cố.

## 16. Rolling update thay phiên bản theo từng phần, với giới hạn availability cụ thể

Khi cập nhật Deployment, orchestrator có thể tạo pod phiên bản mới, đợi chúng sẵn sàng rồi giảm số pod cũ. Như vậy một số pod cũ vẫn nhận request trong lúc phiên bản mới lên. Rolling update hạn chế gián đoạn khi cấu hình phù hợp, nhưng “không downtime” không phải bảo đảm vô điều kiện: app phải khởi động được, probe đúng, còn đủ capacity, load balancer cập nhật endpoint đúng, và các version phải tương thích khi cùng nhận request.

Các ngưỡng như số pod có thể tạo dư (surge) và số pod cho phép tạm thiếu (unavailable) điều chỉnh tốc độ cùng mức capacity trong quá trình thay. Ví dụ, với 3 replica, nếu chiến lược đặt maxUnavailable=1, rollout cho phép tối đa một replica chưa available; request vẫn có thể lỗi nếu hai pod còn lại không gánh nổi tải. Cấu hình rollout nên dựa vào capacity và mức gián đoạn mà ứng dụng chịu được, không chỉ chọn phần trăm mặc định.

Kubernetes có thể báo rollout không tiến triển qua deadline và condition, nhưng controller không tự động quyết định bản phát hành xấu để rollback. Cần giám sát trạng thái, xem nguyên nhân như image pull, quota, readiness hoặc config, và định nghĩa automation/đội chịu trách nhiệm. Giữ revision history đủ để quay lại; xóa lịch sử có thể làm mất đường rollback binary.

Ví dụ trong §12.4.4 triển khai phiên bản mới theo ba thao tác: build và push image có tag mới, sửa manifest để trỏ tới tag đó, rồi `kubectl apply`. Controller tạo pod mới và dùng readiness để đợi chúng sẵn sàng trước khi bỏ pod cũ. Nếu pod mới không khởi động, đội có thể sửa manifest rồi apply lại hoặc đưa Deployment về revision trước. Nhưng “ready” chỉ là điều kiện traffic của probe; nếu lỗi chỉ xuất hiện khi xử lý request thật, người dùng vẫn có thể gặp lỗi trước khi nó được phát hiện. Rollout history phục hồi template/binary, không hoàn tác side effect đã xảy ra.

## 17. “Pod ready” chỉ có nghĩa là đã qua readiness đã khai báo

Một readiness probe thành công xác nhận tiêu chí cụ thể mà endpoint đó trả lời, không khẳng định mọi API, nghiệp vụ hay dependency đều đúng. Một pod có thể mở cổng và trả health trong khi query database chậm, một route mới trả schema sai hoặc một luồng ghi có side effect trùng.

Trong rollout, hãy phối hợp ba lớp tín hiệu: trạng thái runtime (replica sẵn sàng, restart, lỗi khởi động), tín hiệu dịch vụ (error rate, latency, saturation theo version) và kết quả nghiệp vụ liên quan (ví dụ thanh toán thành công, đơn được tạo đúng, hàng đợi không phình). Probe giúp điều phối chọn pod; metrics và kiểm tra sau deploy đánh giá behavior rộng hơn.

Nếu health check phụ thuộc mọi dependency, một database chập chờn có thể làm tất cả instance bị loại khỏi traffic cùng lúc. Nếu health check chỉ kiểm tra process, nó có thể không phát hiện một service không làm được việc. Chọn tín hiệu theo hành động mong muốn: readiness loại khỏi traffic tạm thời, liveness restart khi tiến trình không hồi phục, alert báo vấn đề cần xử lý.

## 18. Đưa code vào production chưa đồng nghĩa cho user dùng tính năng

Deployment là đưa phiên bản chạy trong production. Release là làm tính năng của phiên bản đó khả dụng cho người dùng. Nếu hai khái niệm bị gắn vào một thao tác, mọi lỗi chỉ xuất hiện dưới traffic thật có thể ảnh hưởng toàn bộ user trước khi đội kịp quan sát.

Tách chúng ra tạo một khoảng đệm: đưa version mới lên production nhưng ban đầu route test traffic hoặc không route user traffic; xác nhận startup, kết nối và hành vi an toàn; mở cho một nhóm nhỏ; sau đó tăng dần. Khi đã đủ bằng chứng, chuyển toàn traffic và gỡ version cũ theo thời gian lưu an toàn.

Staging hữu ích nhưng hiếm khi giống hoàn toàn production về kích thước, traffic, dữ liệu, topology và tương tác người dùng. Production test có thể phát hiện hành vi mà tải giả chưa tái hiện, nhưng cũng cần tránh tạo charge, email, mutation hoặc dữ liệu sai. “Test trong production” cần thao tác an toàn, định danh thử nghiệm và cách loại side effect khỏi người dùng thật.

## 19. Service mesh có thể tách deploy và release bằng routing theo version

Một bản `Deployment` mới có thể chạy trong production trong khi người dùng vẫn được phục vụ bởi version cũ. Đây là điểm tách quan trọng: **deployment** trả lời “version nào đang chạy?”, còn **release** trả lời “ai được phép dùng version đó?”. Tách hai việc giúp nhóm có cơ hội kiểm tra hành vi thật trước khi mở tính năng rộng.

Ví dụ trong sách làm rõ vì sao chỉ tạo hai `Deployment` là chưa đủ. Sau khi tạo các Pod v1 và v2, Kubernetes Service thông thường có thể gửi request tới cả hai nhóm. Nếu v2 còn đang thử nghiệm, ta cần định nghĩa hai subset bằng label `version: v1` và `version: v2`; `DestinationRule` đặt tên các subset đó, còn `VirtualService` quyết định request nào đi tới subset nào. Ban đầu, rule đưa toàn bộ request thông thường về v1. Một rule riêng có thể đưa request của tester tới v2. Nếu route không được khai báo đúng, traffic có thể chạm vào bản mới sớm hơn dự định.

Luồng phát hành trong ví dụ có năm bước: đưa v2 vào production nhưng chưa route request của người dùng cuối tới nó; kiểm tra v2; mở cho một nhóm nhỏ; tăng dần nhóm được phục vụ; rồi quay về bản cũ nếu phát hiện vấn đề, hoặc gỡ bản cũ sau khi đã đủ tin tưởng. Pipeline nên theo dõi lỗi của version mới trong từng bước. Phần tổng kết chương nhấn mạnh đúng ranh giới này: có thể deploy và kiểm tra service trong production trước, rồi mới route traffic production tới nó. Quy trình giảm phạm vi ảnh hưởng, nhưng không tự chọn được metric tốt và cũng không chứng minh nghiệp vụ đúng; phần chọn cohort, tín hiệu và tiêu chí dừng được giải thích ở §§20–24.

**Lớp proxy giải quyết phần routing như thế nào?** Service mesh đưa proxy vào đường đi của request. Trong cách triển khai ở sách, Envoy chạy cạnh mỗi service instance và chuyển tiếp traffic; các rule không cần được viết lại trong từng service. Figure 12.11 mô tả data plane gồm các Envoy và control plane cấu hình chúng. Bản Istio 0.8 trong sách gọi hai thành phần control plane là Pilot và Mixer: Pilot lấy thông tin service rồi đẩy cấu hình routing; Mixer thu telemetry và áp policy. Figure 12.12 cho thấy `VirtualService` route theo host/subset còn `DestinationRule` định nghĩa subset v1/v2.

Listing 12.7 còn cho thấy cách gắn proxy vào Pod: có thể sửa manifest thủ công hoặc để cơ chế injection thêm sidecar. Port được đặt tên theo protocol, còn label ứng dụng và version giúp mesh nhận diện service cũng như chọn đúng subset. Các lệnh và Kubernetes API version trong listing thuộc thời điểm sách được viết; hãy dùng docs tương ứng với phiên bản mesh đang cài thay vì sao chép nguyên xi.

Tài liệu Istio hiện hành mô tả control plane bằng **Istiod**, còn **Envoy** là proxy xử lý traffic trong data plane. Istio có sidecar mode và ambient mode; vì vậy “một Envoy sidecar trong mỗi Pod” là mô hình của ví dụ trong sách, không phải topology duy nhất hiện nay. `VirtualService` mô tả điều kiện và đích route; `DestinationRule` mô tả subset cùng policy cho đích. Docs hiện tại cũng hỗ trợ route theo header và chia traffic theo weight. Phần pp.437–444 dừng ở việc route tester tới v2; ví dụ traffic production 95/5 bắt đầu ở p445 nên thuộc block sau.

Sách chia năng lực của mesh thành bốn nhóm: **quản lý traffic** (service discovery, load balancing, routing rule và circuit breaker), **bảo mật** (TLS giữa các service), **telemetry** (metric và distributed tracing), **thực thi policy** (quota và rate limit). Đây là các chức năng dùng chung quanh nhiều service; chúng hỗ trợ vận hành và giao tiếp, không thay thế quy tắc nghiệp vụ trong ứng dụng. Các ví dụ Pilot/Mixer gắn với Istio 0.8; phiên bản hiện nay tổ chức những trách nhiệm này khác đi.

Trong ví dụ, Envoy xử lý TCP và HTTP/HTTPS, nhận biết thêm một số protocol như MongoDB, Redis và DynamoDB, đồng thời hỗ trợ retry và circuit breaker. Khả năng hiểu protocol phụ thuộc proxy và cấu hình nhận diện port/protocol; chỉ cài proxy không tự bật mọi policy cho mọi loại traffic.

Header tester phải đến từ nguồn đã được xác thực hoặc được gateway kiểm soát. Nếu bất kỳ người dùng nào cũng tự đặt được header để vào đường thử nghiệm, route nội bộ có thể trở thành lỗ hổng. Sau khi mở traffic, theo dõi metric theo version và business outcome; một route đúng chỉ chứng minh request đã tới đúng nhóm Pod.

Service mesh giảm lượng routing code tự viết, nhưng thêm proxy, tài nguyên CPU/memory, cấu hình, control plane và các điểm có thể lỗi. Nó không thay logic nghiệp vụ, không tự làm cho v2 tương thích với dữ liệu của v1, và không tự quyết định khi nào nên promote hay rollback. Chỉ nên thêm mesh khi lợi ích về traffic control, bảo mật hoặc telemetry xứng đáng với chi phí vận hành.

## 20. Canary là thử thay đổi trên một phần production và so với đối chứng

Canary (triển khai thử có giới hạn) đưa phiên bản hoặc thay đổi mới tới một phần nhỏ server, tenant, user hay request trong thời gian có chủ đích. Phần nhận thay đổi là nhóm canary; phần vẫn chạy phiên bản cũ là control. Ta so hành vi giữa hai nhóm để quyết định tiếp tục, dừng, rollback hoặc cần con người xem xét.

Canary không phải chỉ là “deploy 5% pod”. Nếu 5% pod nhận 40% traffic thì blast radius theo user gần 40%, không phải 5%. Nếu traffic không được phân phối đều, cần quan sát phần tải thật mà canary nhận. Cách chia có thể theo instance, tenant, request hoặc nhóm người dùng; mỗi cách ảnh hưởng việc so sánh khác nhau.

Canary kiểm tra dưới input và trạng thái production thật, nên có thể thấy lỗi test chưa từng gặp. Đổi lại, nó không deterministic, không bảo đảm mọi nhánh xuất hiện trong thời gian theo dõi, và bản canary có thể gây side effect thật. Giới hạn user và dữ liệu có nguy cơ là một phần của thiết kế, không phải bước sau khi lỗi đã xảy ra.

## 21. So canary với control để phân biệt lỗi release và biến động bên ngoài

Nếu chỉ nhìn metric tổng của toàn hệ, 5% canary lỗi nặng có thể bị 95% traffic cũ che khuất. Tách metric theo version/route/tenant cho phép nhìn đúng population chịu thay đổi. Cùng lúc, so canary với control giúp phân biệt regression do release với tải tăng, dependency chậm hoặc một yếu tố chung.

Metric tốt gắn với tác hại người dùng và có thể quy nguyên nhân cho thay đổi: tỷ lệ request lỗi, latency theo percentile, crash, saturation, tỉ lệ thanh toán/đơn thành công hoặc kết quả nghiệp vụ khác. Chọn metric trước rollout; ghi baseline, khoảng quan sát và ngưỡng dừng. Một metric dao động mạnh nhưng không ảnh hưởng service có thể gây false alarm; metric ổn định nhưng không phát hiện user mất tiền thì cũng không phải guardrail đủ tốt.

Control không hoàn hảo nếu nhóm hai phiên bản nhận loại traffic khác nhau, chạy trên phần cứng khác nhau, hoặc canary gây tải lên dependency dùng chung làm control cũng chậm. So sánh theo cùng điều kiện khi có thể, và giữ ngưỡng tuyệt đối như SLO bên cạnh chênh lệch tương đối. A/B không làm hai nhóm độc lập nếu chúng dùng chung database, cache hay quota.

## 22. Canary theo thời gian dễ nhầm thay đổi release với thay đổi của thế giới

Một số rollout thay hẳn version rồi so “trước và sau” trong hai khoảng thời gian. Đây là đối chứng theo thời gian, không phải canary song song. Giờ cao điểm và giờ thấp điểm, ngày thường và cuối tuần, chiến dịch marketing hay sự cố dependency đều có thể đổi metric mà không liên quan release.

Khi có thể, giữ control và canary cùng lúc để hai nhóm trải qua thời tiết production gần nhau. Nếu chỉ có before/after, điều chỉnh phân tích theo seasonality và traffic mix, đồng thời dùng ngưỡng SLO tuyệt đối. Quan sát lâu hơn không tự làm kết luận chắc hơn nếu thời gian kéo dài khiến hai giai đoạn có điều kiện khác nhau.

Đừng cho rằng so sánh tương đối đủ. Nếu cả control lẫn canary đều vượt error budget vì database outage chung, canary có thể “không xấu hơn control” nhưng sản phẩm vẫn đang lỗi. Cần cả câu hỏi “phiên bản mới có tệ hơn phiên bản cũ không?” lẫn “hệ thống có đang trong giới hạn đáng tin cậy không?”.

## 23. Chọn bước rollout để giới hạn tác động và thu đủ bằng chứng

Một kế hoạch có thể bắt đầu bằng một instance hoặc một nhóm user rất nhỏ, tăng lên một phần traffic, rồi mở dần tới toàn bộ. Các mức 5%, 25%, 50%, 100% chỉ là ví dụ; chọn increment theo dung lượng, rủi ro, tần suất request và thời gian đủ để metric ổn định. Release nhận traffic thấp có thể cần lâu hơn mới có đủ mẫu để phát hiện lỗi hiếm.

Ở bước đầu, ưu tiên tín hiệu rõ như crash, startup failure, error rate và latency nghiêm trọng. Khi confidence tăng, có thể xem thêm business outcome, capacity, chi phí hay phân đoạn user. Với thay đổi ảnh hưởng xử lý batch, một số phần dữ liệu hoặc đường hiếm chỉ chạy theo lịch, cần chờ đúng workload hoặc kiểm tra trước bằng replay an toàn.

Chương 12 đưa ra một ví dụ cụ thể: sau khi thử v2, hệ thống giữ 95% traffic ở v1 và chuyển 5% sang v2; nếu kết quả đạt yêu cầu thì tăng dần phần traffic của v2 đến 100%, rồi mới gỡ v1. Các tỷ lệ này minh họa cách chuyển traffic có kiểm soát, không phải công thức dùng cho mọi dịch vụ. Cần chờ đủ mẫu và kiểm tra sức chứa ở từng bước; một tỷ lệ nhỏ vẫn có thể tạo nhiều request nếu lưu lượng tổng lớn.

Mỗi bước nên quy định trước: điều kiện bắt đầu, tỷ lệ/tập user, thời gian tối thiểu, metric cần đạt, ai hoặc automation ra quyết định, điều kiện pause, và hành động nếu xấu. Không có bước này, “tăng dần” dễ biến thành tăng traffic theo cảm giác dù chưa có đủ dữ liệu.

## 24. Tự động hóa có thể pause và rollback, nhưng tiêu chí phải được kiểm tra

Tự động hóa release giúp giảm thao tác lặp lại và cho ta trạng thái hiện tại của rollout. Nó có thể giữ candidate ở một bước, đánh giá metrics, tăng phần trăm, hoặc dừng và route về version trước. Nhưng một rule tự động sai có thể rollback vì nhiễu, hoặc tiếp tục khi metric không quan sát đúng population.

Phân biệt ba kết quả: **promote** khi tín hiệu tốt và mẫu đủ; **pause** khi dữ liệu chưa đủ hoặc metric mâu thuẫn; **rollback/stop** khi guardrail bị vượt. Ghi lại quyết định cùng metric, version, traffic share và thời gian. Nếu báo động cần human judgment, automation nên chuyển cho người có quyền sở hữu thay vì tiếp tục theo lịch.

Khi rollout bị kẹt vì quota hoặc readiness, đó khác với rollout đã phục vụ user nhưng gây lỗi nghiệp vụ. Một Deployment controller có thể báo không tiến triển; nó không biết đơn thanh toán có sai hay không. Kết hợp trạng thái control plane với monitoring/service-level objectives và hành động điều phối có chủ đích.

## 25. Blue/green, rolling, canary và feature flag trả lời các bài toán khác nhau

| Cách | Hành động chính | Lợi ích | Điều cần chuẩn bị |
| --- | --- | --- | --- |
| Rolling | Thay từng instance cũ bằng instance mới | Tận dụng cụm hiện tại, không cần chuyển toàn bộ cùng lúc | Hai phiên bản cùng chạy; đủ capacity và tương thích |
| Blue/green | Dựng môi trường thứ hai rồi đổi điểm nhận traffic | Chuyển traffic nhanh, dễ giữ môi trường cũ tạm thời | Tốn tài nguyên; data phải đồng bộ và môi trường cũ phải theo kịp để rollback |
| Canary | Chia một phần traffic cho phiên bản mới rồi tăng dần | Hạn chế blast radius và quan sát hành vi production | Routing chính xác, metrics so sánh, đủ mẫu và điều kiện dừng |
| Feature flag | Bật/tắt behavior trong binary đã chạy | Tách phát hành binary khỏi bật tính năng, rollback behavior nhanh | Quản lý vòng đời flag, phân quyền, trạng thái và các tổ hợp |

Các cách có thể kết hợp. Ví dụ, rolling đưa code v2 vào production nhưng flag vẫn tắt; canary mở flag cho một cohort; blue/green chuyển endpoint sau khi kiểm tra. Flag chỉ tắt behavior trong phần code được thiết kế hỗ trợ; nó không xóa dữ liệu đã ghi hoặc hoàn tác side effect. Đừng dùng tên chiến lược như bằng chứng an toàn nếu routing, data và capacity chưa được xem xét.

Canary mô tả cách traffic được chia giữa các phiên bản; serverless mô tả cách function được đóng gói và chạy. Đây là hai quyết định ở hai lớp khác nhau. Ví dụ 95/5 trong sách là một bước rollout; phần serverless bắt đầu ngay sau đó và đổi sang câu hỏi khác: ai cấp runtime, cách nào gọi handler, và những giới hạn nào đi kèm.

## 26. Rollback binary không đảo side effect hay migration tự động

Rollback binary nghĩa là chạy lại một phiên bản ứng dụng cũ hoặc đổi traffic về nơi vẫn chạy bản cũ. Nó có thể phục hồi nhanh khi bug chỉ nằm trong code và trạng thái mới vẫn tương thích. Nó không tự động đưa database về schema trước, xóa message đã gửi, hoàn tiền, khôi phục file đã ghi hay đảo thao tác bên ngoài.

Trước khi chọn rollback, hỏi: side effect đã phát sinh chưa? Phiên bản cũ có đọc được dữ liệu hiện tại không? Có message đang nằm trong queue với format mới không? Người dùng đã nhìn thấy hay hành động theo kết quả mới chưa? Nếu rollback làm sai dữ liệu hoặc lặp side effect, hành động an toàn hơn có thể là dừng ghi mới, tắt feature, sửa tiến về phía trước hoặc dùng quy trình bù trừ.

Kubernetes giữ revision của Deployment để khôi phục template pod, với giới hạn lịch sử tùy cấu hình. Lệnh undo đổi version của workload; nó không hoàn tác thay đổi ngoài phạm vi Deployment. Tương tự, đổi load-balancer target không sửa message, row hay hành vi đã xảy ra. Tên thao tác “rollback” phải luôn đi kèm phạm vi thứ thật sự được quay lại.

## 27. Tương thích dữ liệu quyết định liệu phiên bản cũ còn an toàn để chạy

Trong một đợt rollout, v1 và v2 có thể cùng hoạt động vì instance mới lên trước khi instance cũ tắt. Database, queue và API có thể bị đọc/ghi bởi cả hai version. Nên thay đổi schema hay message phải tính tới tập reader và writer đang tồn tại, không chỉ binary vừa build.

Thêm một cột nullable hoặc field tùy chọn thường ít phá vỡ hơn xóa/đổi nghĩa field hiện có, nhưng chỉ khi reader cũ thật sự bỏ qua field chưa biết và writer cũ không ghi đè mất dữ liệu mới. Một enum mới cũng có thể phá client switch exhaustively dù cấu trúc JSON không đổi. Tương thích cần được kiểm tra ở ngữ nghĩa, serialization, database constraint, cách backfill và side effect.

Trước khi canary bắt đầu ghi format mới, xác định mọi reader có thể nhận record đó. Nếu còn worker cũ chỉ hiểu enum cũ, phần traffic nhỏ vẫn có thể ghi ra row mà worker cũ đọc trong toàn hệ thống. Tỷ lệ request của canary không giới hạn ai đọc dữ liệu mới; đó là lý do rollout dữ liệu đòi hỏi kế hoạch tương thích riêng.

## 28. Serverless thay đổi ranh giới vận hành và cách viết chương trình

Trong mô hình serverless, đội vẫn viết, đóng gói và phát hành mã; nhà cung cấp quản lý nhiều phần của host và cấp execution environment khi có invocation. “Không server” không có nghĩa là chương trình không chạy trên máy. Nó có nghĩa là đội ứng dụng ít trực tiếp quản máy hơn, trong khi vẫn phải thiết kế quyền, network, cấu hình, dependency, quota, log và cách phục hồi lỗi.

Sách cũng so sánh dịch vụ cloud công cộng với framework có thể tự chạy trên hạ tầng riêng. Tự host cho ta quyền kiểm soát nền tảng, nhưng đội lại phải vận hành máy và chính framework đó; vì vậy nhãn “serverless” không tự xóa phần việc vận hành. Hãy nhìn vào ranh giới trách nhiệm thực tế: nhà cung cấp hoặc đội của mình đang vá runtime, cấp capacity và xử lý lỗi nào?

Hãy tách đường đi của một request thành ba phần. **API Gateway** nhận giao thức HTTP và chuyển request thành event. **Handler** là adapter ở biên: đọc path/header/body, kiểm tra đầu vào, gọi lớp nghiệp vụ rồi đổi kết quả thành response mà gateway hiểu. **Service và repository** giữ xử lý nghiệp vụ và truy cập dữ liệu; chúng không cần bị viết lại chỉ vì adapter chạy trên Lambda. Tách như vậy giúp API handler không biến thành nơi chứa toàn bộ quy tắc của domain.

Ví dụ Restaurant Service trong sách minh họa cách phân chia đó. API Gateway route từng endpoint tới các handler như tìm nhà hàng; các handler dùng chung `RestaurantService` và repository. Trong Java, `RequestHandler<I,O>` nhận input có kiểu, `Context` của lần gọi rồi trả output có kiểu; kiểu input/output phụ thuộc nguồn gọi. Cây lớp đi từ interface này qua các lớp HTTP handler dùng chung và lớp hỗ trợ dependency injection tới handler cụ thể. Lớp nền có thể gom phần lặp như giải mã request, xử lý lỗi và nối dependency; handler cụ thể chỉ điều phối thao tác endpoint. Đây là lựa chọn cấu trúc của ví dụ Java trong sách, không phải quy tắc bắt buộc mọi ứng dụng Lambda phải dùng kế thừa.

Listing 12.10 cho thấy lớp hỗ trợ dependency injection hoạt động ra sao. Lần đầu handler cần cấu hình Spring, nó tạo `ApplicationContext` nếu context chưa tồn tại, rồi dùng context để autowire dependency vào handler trước khi xử lý request đầu tiên. Khóa đọc–ghi trong ví dụ bảo vệ bước khởi tạo dùng chung trong process; nó không tạo một context toàn cục cho mọi Lambda instance. Khi Lambda mở thêm execution environment, environment mới vẫn có vòng khởi tạo riêng.

Listing 12.11 đặt phần xử lý HTTP dùng chung ở `AbstractHttpHandler`: gọi hook trước request, chạy phần xử lý cụ thể, ghi log kèm request ID nếu có exception và trả HTTP `500`. Cách này tạo một đường xử lý lỗi bất ngờ nhất quán. Nó không có nghĩa mọi lỗi đều nên thành `500`: handler cụ thể vẫn cần chuyển lỗi request đã nhận diện thành trạng thái phù hợp, như `400` cho ID sai định dạng và `404` khi không tìm thấy nhà hàng ở Listing 12.9.

`FindRestaurantRequestHandler` minh họa ranh giới HTTP rất rõ: nó đọc `restaurantId` từ path; giá trị không hợp lệ được đổi thành `400`, còn ID hợp lệ nhưng không tìm thấy nhà hàng thành `404`. Hai trường hợp khác nhau vì lỗi đầu vào thuộc request, còn “không tồn tại” là kết quả tìm kiếm hợp lệ về mặt cú pháp. API Gateway proxy integration hiện chuyển headers, query parameters, path variables và body trong event cho function; function phải trả response đúng cấu trúc gateway yêu cầu, nếu không gateway có thể trả `502`. Vì vậy handler phải hiểu contract HTTP chứ không chỉ gọi service.

Trong ví dụ của sách, các handler Java implement `RequestHandler<I,O>` và được đóng gói thành ZIP/JAR cùng dependency. Ý cần giữ là runtime, dependency, entry point, cấu hình và artifact phải khớp nhau. AWS hiện hỗ trợ cả deployment package dạng ZIP lẫn container image; lựa chọn gói là ranh giới triển khai chứ không tự quyết định thiết kế domain. Manifest hay framework có thể tạo function/route, nhưng không thay cho việc kiểm tra quyền gọi, role của function, timeout, giới hạn payload, network và trạng thái deployment.

Listing 12.10–12.11 và mục đóng gói ở §12.6.2 nối các lớp đó thành một artifact: Gradle đưa class đã biên dịch và resource đã xử lý vào thư mục gốc của ZIP, còn các JAR dependency nằm trong `lib`. Vì vậy, deploy không chỉ là tải riêng class handler; runtime phải tìm được cả entry point lẫn thư viện cần thiết. ZIP vẫn là artifact của ví dụ sách, còn image container là một lựa chọn hiện hành khác.

§12.6.3 dùng Serverless Framework để mô tả service, provider AWS, runtime, timeout, region/stage, cấu hình kết nối dữ liệu, artifact ZIP, các function handler và route HTTP. Trong Listing 12.12, `POST /restaurants` trỏ tới handler tạo nhà hàng, còn `GET /restaurants/{restaurantId}` trỏ tới handler tra cứu. Lệnh `serverless deploy` đọc YAML, triển khai function và cấu hình API Gateway. Sau khi deploy, API có endpoint để nhận request; Lambda tự cấp số instance cần thiết theo tải. Khi code đổi, nhóm build lại ZIP rồi deploy lại artifact mới. Đây là framework bên thứ ba trong ví dụ của sách; các giá trị `java8` và timeout 35 giây là cấu hình theo thời điểm xuất bản, không phải mặc định nên chép vào dự án mới. Các giá trị mẫu cho username/password cũng không thay thế một quy trình quản lý secret an toàn.

## 29. Serverless hợp workload dạng request/event, không phải mọi process dài hạn

Điểm quyết định đầu tiên là **ai gọi function và có chờ response không**. Sách gom các nguồn gọi thành bốn nhóm dễ hình dung:

1. **HTTP request** qua API Gateway: client gửi request, handler xử lý và trả response.
2. **Event từ dịch vụ cloud**: chẳng hạn object mới ở S3, thay đổi item ở DynamoDB, record từ Kinesis hoặc email SES. Ví dụ trong sách nối các bước lại: ảnh mới vào S3 gọi function ghi thông tin ảnh vào bảng `IMAGES` của DynamoDB, rồi phát message lên Kinesis để kích hoạt xử lý ảnh.
3. **Lịch định kỳ**: một trigger tạo invocation vào thời điểm đã đặt.
4. **Gọi trực tiếp** qua API của Lambda: caller có thể chờ kết quả hoặc gửi invocation bất đồng bộ.

Đừng coi các nhóm này là cùng một kiểu giao tiếp. Với invocation đồng bộ, bên gọi chờ kết quả; với invocation bất đồng bộ, event được xếp để xử lý sau và caller không nhận response nghiệp vụ của function. Hành vi retry và nơi theo dõi lỗi còn phụ thuộc dịch vụ nguồn. Tài liệu AWS hiện tại phân biệt các trigger do dịch vụ phát ra với event source mapping, nơi Lambda đọc theo batch từ stream/queue rồi gọi handler. Vì thế, khi vẽ sơ đồ, hãy ghi rõ chiều dữ liệu, ai giữ checkpoint, ai retry và lỗi được trả về cho ai.

Sự co giãn theo invocation không xóa chi phí khởi động. Khi chưa có execution environment sẵn, Lambda phải tải mã, khởi tạo runtime và chạy phần khởi tạo trước handler; lần đầu này có thể tăng latency. Environment có thể được giữ lại và dùng cho invocation tiếp theo, nên biến/connection ngoài handler đôi khi được tái sử dụng, nhưng không được xem bộ nhớ đó là nơi lưu trạng thái bền vững: environment có thể bị dừng. Kích thước package và công việc khởi tạo vì thế ảnh hưởng cả cold start lẫn chi phí. Nếu latency đầu vào phải ổn định, cần đánh giá biện pháp như provisioned concurrency và đo p95/p99 thật, không chỉ nhìn latency trung bình.

Các giới hạn phải gắn với dịch vụ và chế độ cụ thể. Sách mô tả Lambda như một function ngắn theo request/event, không phải một process do đội tự giữ sống liên tục. Tài liệu AWS hiện tại cho phép một invocation của Lambda Event Function chạy tối đa 30 phút. Với Lambda Managed Instances, invocation bất đồng bộ có thể chạy tới 90 phút; event source mapping cũng có thể đạt mức đó, trừ Amazon MQ và Amazon DocumentDB vẫn giới hạn 15 phút. **Durable Functions** có thể kéo dài workflow tối đa một năm bằng checkpoint, wait và resume qua nhiều invocation; timeout của mỗi invocation vẫn là một giới hạn riêng. Đây là mô hình workflow có lưu trạng thái, không phải một handler thường được giữ sống liên tục. Tương tự, Lambda hiện có thể dùng event source mapping để đọc cả self-managed Kafka theo batch. Điều đó cho phép function phản ứng với stream mà không có nghĩa function của bạn tự duy trì một consumer process liên tục. Cần phân biệt “nền tảng poll event source” với “mã ứng dụng giữ kết nối dài hạn”.

Cuối cùng là kinh tế và vận hành. Trả phí theo invocation/thời lượng/bộ nhớ có thể hợp traffic gián đoạn, nhưng không mặc định rẻ hơn server luôn chạy. Tính thêm số lần gọi, cold start, thời gian chờ dịch vụ ngoài, retry, log, network, provisioned capacity và chi phí tích hợp. Chương sách ghi nhận AWS Lambda, API Gateway, các runtime và dịch vụ của thời điểm phát hành; tên dịch vụ và giới hạn có thể đổi. Hãy giữ lại mô hình handler, event và trade-off, rồi kiểm tra lại giới hạn, giá, retry và cách tích hợp trên tài liệu chính thức tại thời điểm triển khai.

## 30. Chọn deployment pattern theo ràng buộc, không theo độ mới

| Pattern | Đơn vị đưa lên production | Khi hợp | Chi phí cần tính |
| --- | --- | --- | --- |
| Language-specific package | JAR/WAR, gói runtime hoặc executable | Ít service, nền tảng runtime đồng nhất, cần cách triển khai đơn giản | Cài và patch runtime; phụ thuộc stack; resource/process isolation |
| VM image | Image có OS và service | Cần ranh giới VM, cloud automation sẵn và chấp nhận image/boot nặng hơn | Dung lượng, tốc độ build/boot, patch OS/runtime và tài nguyên |
| Container | Image filesystem chạy trong container, thường qua orchestrator | Cần đóng gói tương đối portable, khởi động nhanh, điều phối cụm | Patching image/host, registry, networking, scheduler và vận hành cụm |
| Serverless function | Gói handler được gọi theo request/event | Workload ngắn, invocation rõ, traffic co giãn và giới hạn phù hợp | Cold start, giới hạn execution, quyền/provider, quan sát chi phí và tích hợp |

Phần tổng kết chương 6 của Newman nối các lựa chọn triển khai với khả năng phát hành độc lập: một repository và một CI build cho mỗi microservice; nếu phù hợp, một service trên mỗi host hoặc container; tự động hóa thao tác và cho developer tự phục vụ deploy tới nhiều môi trường. Đây là một bộ nguyên tắc cần cân theo ảnh hưởng tới đội phát triển và độ phức tạp thực tế, không phải yêu cầu phải dùng một công nghệ cụ thể.

Microservices Patterns gợi ý xét cách nhẹ nhất vẫn đáp ứng yêu cầu: serverless, container, VM, rồi package theo ngôn ngữ. Đây là thứ tự đánh giá, không phải luật chọn mặc định. Nếu serverless không xử lý được kết nối dài hoặc latency yêu cầu, bỏ qua nó và tiếp tục so container/VM. Nếu chỉ có vài service đơn giản, dựng Kubernetes có thể tạo thêm gánh nặng mà pattern nhẹ hơn đã giải quyết.

Phần tổng kết chương làm rõ cái giá của từng bước trong thứ tự đó. Serverless giảm việc quản OS/runtime, tự co giãn theo invocation và có cơ chế tính phí theo request, nhưng độ trễ đuôi và mô hình lập trình theo request/event khiến nó không hợp mọi service. Container linh hoạt hơn serverless và thường cho latency dễ dự đoán hơn, đổi lại đội phải lo host, runtime và thường cả hệ điều phối. VM nặng hơn, khởi động chậm hơn và có thể dùng nhiều tài nguyên hơn; tuy nhiên, với một ứng dụng nhỏ, dịch vụ VM được quản lý đôi khi dễ vận hành hơn việc dựng một cụm Kubernetes. Package theo ngôn ngữ thường chỉ hợp khi số service ít hoặc đội đã có nền runtime thống nhất. Đây là các trade-off mà sách muốn người đọc cân nhắc, không phải lời đảm bảo rằng một lựa chọn luôn rẻ hơn; hãy đo workload và chi phí hiện tại của chính hệ thống.

Phần mở đầu của pattern VM trong sách cho thấy ranh giới đóng gói khác package theo ngôn ngữ: pipeline tạo VM image chứa service cùng phần mềm cần để chạy; cấu hình lúc boot khởi động ứng dụng bên trong image. Ví dụ AWS dùng Auto Scaling group để cố giữ số instance khỏe mạnh mong muốn. Nhờ image đóng gói runtime, máy mới không phải tự cài lại từng dependency theo cách thủ công. Đổi lại, image lớn hơn, build và boot thường nặng hơn, đồng thời đội vẫn phải vá OS/runtime và quản lý tài nguyên VM. Ở block này sách mới mở đầu cách làm; cơ chế và đánh đổi còn lại của VM sẽ được ghi nhận khi đọc các trang tiếp theo.

Chọn bằng câu hỏi đo được: thời gian khởi động, latency tail, tài nguyên, mức cô lập, workload dài hay ngắn, kỹ năng vận hành, quy mô cụm, yêu cầu compliance, recovery và giá. Ghi rõ điều kiện khiến lựa chọn không còn phù hợp để sau này biết lúc nào nên đổi.

## 31. Expand-and-contract đưa thay đổi schema qua thời gian nhiều phiên bản

Expand-and-contract (mở rộng rồi thu hẹp) chia thay đổi không tương thích thành những bước mà phiên bản cũ và mới cùng tồn tại được. **Expand** thêm cấu trúc mới theo cách cũ vẫn chạy: field/cột mới tùy chọn hoặc tương thích, reader hiểu dạng cũ lẫn mới, và cần thì backfill dữ liệu. Sau đó deploy reader mới trước, còn writer tạm thời chưa tạo format chỉ reader mới hiểu.

Khi mọi reader đang chạy đã hiểu dạng mới, bắt đầu cho writer mới phát dữ liệu mới, thường qua feature flag hoặc traffic rollout có giới hạn. Kiểm tra cả dữ liệu đọc, tỷ lệ lỗi parse, side effect và consumer tồn tại. Giữ khả năng đọc format cũ trong thời gian rollback còn quan trọng.

**Contract** là thu hẹp: chỉ sau khi xác nhận không còn binary, job, client hoặc dữ liệu cần field cũ, mới gỡ cột/field/nhánh tương thích. Xóa quá sớm làm binary cũ không thể phục hồi. Expand-and-contract không miễn phí: một thời gian phải duy trì hai cách đọc/ghi, backfill có thể tốn tài nguyên, và consistency cần được theo dõi.

## 32. Trình tự reader/writer phụ thuộc ai tạo dữ liệu mới

Giả sử worker đọc JSON từ queue. Worker cũ hiểu field `status` gồm `PENDING` và `DONE`; producer mới muốn thêm `RETRY_SCHEDULED`. Nếu đưa producer mới lên trước, nó có thể phát message mà worker cũ không parse được. Nếu đưa worker mới lên trước và worker mới hiểu cả enum cũ lẫn enum mới nhưng producer cũ vẫn chỉ phát enum cũ, hai version có thể cùng chạy.

Quy tắc thực dụng là mở reader tương thích trước, rồi mới mở writer tạo format mới. Khi rollback, việc khôi phục writer cũ không xóa message mới đã phát. Reader phiên bản cũ chỉ an toàn khi đã xử lý/di chuyển message mới, hoặc được giữ một lớp tương thích. AWS cũng lưu ý trong một số tình huống serialization, reader thường đi trước writer khi roll-forward; rollback đòi hỏi xem thứ tự writer/reader và khả năng đọc dữ liệu thực, không chỉ revert hai binary theo cùng một thứ tự.

Nếu hai service vừa đọc vừa ghi, vẽ riêng mỗi hướng: ai tạo format nào, ai tiêu thụ, và thời điểm consumer cũ dừng. Một mũi tên triển khai không đủ mô tả toàn bộ graph. Hãy kiểm thử trong môi trường với thứ tự deploy giống production và thử chính đường rollback định dùng.

## 33. Ví dụ theo dõi thay đổi trạng thái đơn hàng qua canary và rollback

**Tình huống ban đầu:** Order v1 và fulfillment worker v1 đều chỉ hiểu `PENDING`, `CONFIRMED` và `CANCELLED`. Order v2 cần ghi `READY_FOR_PICKUP` để phân biệt đơn đã được nhà hàng chuẩn bị, đồng thời phát event OrderStatusChanged chứa trạng thái đó lên queue của fulfillment. Worker v1 dùng enum exhaustively; gặp giá trị lạ thì chuyển message vào dead-letter queue. Một rolling update vẫn có thể chạy v1 và v2 cùng lúc.

**Cách triển khai nguy hiểm:** đưa writer v2 lên trước và để nó ghi `READY_FOR_PICKUP` cùng event mới. Một request nhỏ có thể tạo record; worker v1 còn hoạt động đọc event hoặc row ấy và gửi message vào dead-letter queue. Canary chỉ giới hạn request tới writer, nhưng worker cũ có thể đọc mọi record và message mới trong toàn hệ thống. Rollback binary Order về v1 không xóa record và không khôi phục message đã phát.

**Lộ trình an toàn hơn:**

1. Mở rộng reader: phát hành worker phiên bản mới có thể xử lý cả ba trạng thái cũ lẫn `READY_FOR_PICKUP`; writer vẫn chỉ ghi giá trị cũ.
2. Xác minh worker mới chạy hết các instance và đọc dữ liệu cũ bình thường. Nếu còn reader cũ ở batch job hoặc consumer khác, chưa mở writer mới.
3. Deploy Order v2 nhưng để tính năng ghi trạng thái mới tắt. Thử path an toàn bằng test user hoặc dữ liệu không tạo side effect cho khách.
4. Mở trạng thái mới cho một phần request. Theo dõi lỗi đọc/parse, dead-letter, tỉ lệ hoàn tất fulfillment, latency và các guardrail SLO theo version/cohort.
5. Khi mẫu đủ và kết quả ổn qua workload phù hợp, mở dần. Giữ reader tương thích và đường tắt writer đủ lâu cho quyết định rollback.
6. Chỉ sau khi không còn reader cũ, dữ liệu cũ được xử lý theo kế hoạch và rollback window đóng, mới bỏ nhánh tương thích hoặc gỡ field cũ.

**Kết quả:** người dùng nhận thay đổi mà reader cũ không bị bất ngờ; mỗi bước có tín hiệu kiểm tra; dữ liệu tạo ra không bị coi là đã quay lại chỉ vì binary đổi. Nếu không thể nâng cấp reader trước, phải chọn cách khác: giữ format ghi cũ, map giá trị mới qua adapter tương thích, hoặc bảo đảm toàn bộ reader cũ đã dừng trước khi ghi format mới.

## 34. Thay một điều kiện: v2 chưa ghi dữ liệu mới

Giữ nguyên tình huống trên, nhưng đổi điều kiện: v2 đã được deploy và chạy canary để kiểm tra latency, song feature flag chặn việc ghi `READY_FOR_PICKUP`. Nếu phát hiện memory leak, ta có thể tắt traffic/flag rồi chạy lại binary v1, vì chưa có dữ liệu mới nào được tạo. Tuy vậy vẫn cần xác nhận không có side effect khác, chẳng hạn event hoặc email đã phát.

Nếu v2 đã ghi trạng thái mới, cùng hành động rollback binary có thể làm v1 đọc không được dữ liệu hiện hữu. Khi đó, đầu tiên dừng thêm writer mới; rồi chọn một trong các đường đã chuẩn bị: giữ reader mới trong khi khôi phục phần khác, forward-fix để mọi reader hỗ trợ, chuyển đổi dữ liệu có thể kiểm chứng, hoặc chạy quy trình bù trừ. Không lấy “lệnh undo thành công” làm bằng chứng rằng business state đã quay về.

Sự khác biệt không nằm ở việc v2 có nhận traffic hay không. Nó nằm ở state và side effect được ghi trong thời gian canary. Bởi vậy rollout plan cần nêu rõ phiên bản mới có quyền ghi gì, đến đâu và trước điều kiện nào.

## 35. Tự kiểm tra: rollback binary có hoàn lại database và side effect không?

**Câu hỏi:** phiên bản v2 ghi field hoặc enum mới vào database, gửi message và tạo một số đơn. Deployment báo lỗi; nhóm chạy lại binary v1. Mọi thứ đã quay lại trạng thái trước deploy chưa?

**Lời giải:** Không thể kết luận như vậy. Binary cũ có thể không hiểu record hoặc message mới; đơn đã tạo và message đã gửi không biến mất; các side effect ngoài service không tự được đảo. Cần biết version v1 có đọc state mới không, message đã được xử lý tới đâu, có transaction/backup/replay hoặc hành động bù trừ nào, và điểm nào là mốc bắt đầu forward recovery. Nếu không có đường dữ liệu an toàn, ưu tiên dừng thay đổi mới và sửa tiến về phía trước có thể an toàn hơn việc khôi phục binary.

## 36. Checklist trước khi mở một rollout

- Artifact có digest/version, commit và kết quả xác nhận truy ngược được không?
- Cấu hình, secret, quyền, resource request và dependency của target đã đúng chưa?
- Phiên bản mới có thể cùng chạy với phiên bản cũ qua API, schema, message, cache và state không?
- Có thể deploy code nhưng chưa bật behavior hoặc chưa route user traffic không?
- Population canary là ai, nhận bao nhiêu request thật, có control phù hợp không?
- Metric có gắn với lỗi người dùng và được phân đoạn theo version không; baseline, mẫu và thời gian quan sát đã định trước chưa?
- Điều kiện promote, pause và stop/rollback là gì; ai hoặc automation quyết định?
- Nếu bản mới đã ghi dữ liệu hoặc gửi side effect, đường rollback/forward-fix là gì?
- Lịch sử artifact và revision còn đủ, quyền dừng đã rõ, alert và người sở hữu đã sẵn sàng chưa?

Checklist không thay được phân tích rủi ro. Một rollout cho thay đổi UI không có persistence khác rollout cho event schema, tiền và thao tác không thể đảo. Chọn mức canary, cách chia traffic và kế hoạch khôi phục theo phần state mà thay đổi có thể chạm tới.

## 37. Nguồn và phạm vi

- Sam Newman, *Building Microservices*, chương 6 “Deployment”, physical PDF pp.123–150. Đã đọc toàn bộ phần về CI/CD và mapping build/service; artifact theo stack/OS, custom image và immutable server; môi trường, cấu hình, service-to-host, application container, PaaS, automation, virtualization, Vagrant, Linux container/Docker; deployment interface và environment definition. Đã xem Figures 6-1–6-10 cùng chú thích. Các số liệu và công cụ được mô tả theo thời điểm xuất bản; bài giữ cơ chế và đánh đổi, không coi ví dụ lịch sử là khuyến nghị hiện hành.
- Chris Richardson, *Microservices Patterns*, chương 12 “Deploying microservices”, physical PDF pp.413–457, được audit theo các block R0413 trở đi. R0413 đọc pp.413–420: Figure 12.1 về chuyển dịch kiến trúc deployment; Figure 12.2 về bốn năng lực của production environment; Figures 12.3–12.5 về package theo ngôn ngữ, process boundary, lợi ích và giới hạn; p420 mở đầu VM image. P421 là boundary của R0413, chưa tính vào block này. Các block sau sẽ ghi rõ trang, hình và pattern đã kiểm tra; không suy từ trang mở đầu thành audit toàn chương. Các manifest và lệnh Kubernetes/Istio/AWS trong sách là ví dụ theo thời điểm xuất bản.
- Chris Richardson, *Microservices Patterns*, chương 12, R0421 đọc physical PDF pp.421–428: Figure 12.6 và lợi ích/đánh đổi của VM; Figures 12.7–12.8 về container isolation, resource boundaries và image deployment; Listings 12.1–12.3 về Dockerfile, build/tag/push, registry và runtime configuration; p428 tổng hợp lợi ích container. P429 là boundary của R0421; phần container drawbacks và Kubernetes thuộc block tiếp theo.
- Chris Richardson, *Microservices Patterns*, chương 12, R0437 đọc physical PDF pp.437–444: kết thúc ví dụ rolling update; §12.4.5 tách deployment khỏi release; Figures 12.11–12.12 về control/data plane, Envoy, VirtualService, DestinationRule; Listing 12.7 và route tester vào v2. P445 bắt đầu ví dụ 95/5 và mục serverless, là boundary.
- Chris Richardson, *Microservices Patterns*, chương 12, R0445 đọc physical PDF pp.445–452; p453 chỉ kiểm tra boundary. P445 kết thúc ví dụ chuyển traffic 95/5 rồi mở §12.5; pp.446–449 trình bày AWS Lambda, handler Java, nguồn invocation, lợi ích và giới hạn; pp.449–452 chuyển sang §12.6 với Figures 12.13–12.15, handler hierarchy và Listing 12.9. Đã ghi riêng 8 bookmark và 8 phát hiện thân trang. Listing 12.10 và phần tiếp theo ở p453 thuộc R0453.
- Chris Richardson, *Microservices Patterns*, chương 12, R0453 đọc physical PDF pp.453–457; p458 chỉ kiểm tra làm boundary mở Chương 13. P453 tiếp tục dependency injection và giới thiệu HTTP handler dùng chung; p454 có Listing 12.11 và bố cục ZIP ở §12.6.2; p455 có Listing 12.12 và cấu hình triển khai bằng Serverless Framework; P456 nêu Lambda cấp số instance theo tải và yêu cầu build lại ZIP/deploy sau khi đổi code; pp.456–457 so sánh serverless, container, VM và package theo ngôn ngữ, p457 nhắc lại lợi ích service mesh trong việc tách deploy khỏi release. Đã rà trực quan Listings 12.10–12.12 cùng chú thích và ghi riêng 3 bookmark, 5 body-only discovery. Runtime Java 8 và timeout 35 giây được giữ như cấu hình lịch sử của ví dụ.
- [Istio Architecture](https://istio.io/latest/docs/ops/deployment/architecture/) — vai trò hiện tại của Envoy và Istiod; phiên bản truy cập 19/11/2026.
- [Istio Sidecar Injection](https://istio.io/latest/docs/setup/additional-setup/sidecar-injection/) — injection tự động ở lúc tạo Pod và injection thủ công; truy cập 19/11/2026.
- [Istio Data Plane Modes](https://istio.io/latest/docs/overview/dataplane-modes/) — phân biệt sidecar và ambient; truy cập 19/11/2026.
- [Istio Traffic Management](https://istio.io/latest/docs/concepts/traffic-management/) — `VirtualService` định tuyến theo điều kiện/weight và `DestinationRule` mô tả subset, policy; truy cập 27/11/2026.
- [Istio Security](https://istio.io/latest/docs/concepts/security/) — phân biệt peer authentication, request authentication và mTLS giữa workload; truy cập 27/11/2026.
- Chris Richardson, *Microservices Patterns*, chương 12, R0429 đọc physical PDF pp.429–436: container drawbacks; Figures 12.9–12.10 về chức năng và kiến trúc Kubernetes; các object Pod/Deployment/Service/ConfigMap/Secret; Listings 12.4–12.6 về manifest, probe, Service exposure và cập nhật zero-downtime. P437 tiếp §12.4.5 về tách deployment khỏi release và thuộc R0437.
- Chris Richardson, *Microservices Patterns*, chương 11, physical PDF p412 trong R0410: service mesh có thể deploy version mới vào production trước rồi route traffic cho nhóm user được chọn; phần này là nguồn bổ sung cho mục deploy/release ở trên.
- [Istio Traffic Management](https://istio.io/latest/docs/concepts/traffic-management/) — tài liệu hiện hành về routing theo version và chuyển traffic theo tỷ lệ; truy cập 19/11/2026. Dùng để cập nhật bối cảnh triển khai, không biến cấu hình API sản phẩm thành định nghĩa duy nhất của canary.
- [Kubernetes: Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) — trạng thái tiến triển, rolling update, revision history, progress deadline và giới hạn tự động rollback.
- [Kubernetes: Probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/) — phân biệt readiness, liveness và startup probe.
- [Kubernetes: Cluster Architecture](https://kubernetes.io/docs/concepts/architecture/) và [Services](https://kubernetes.io/docs/concepts/services-networking/service/) — vai trò control plane/node, thành phần cluster, ClusterIP/NodePort/LoadBalancer và biến thể network plugin; truy cập 19/11/2026.
- [Kubernetes: Secrets](https://kubernetes.io/docs/concepts/configuration/secret/) và [Managing Secrets using kubectl](https://kubernetes.io/docs/tasks/configmap-secret/managing-secret-using-kubectl/) — quyền đọc, giới hạn của object Secret và nguy cơ lưu command có dữ liệu bí mật vào shell history; truy cập 19/11/2026.
- [AWS Lambda invocation methods](https://docs.aws.amazon.com/lambda/latest/dg/lambda-invocation.html) và [Invoking Lambda from AWS services](https://docs.aws.amazon.com/lambda/latest/dg/lambda-services.html) — phân biệt gọi trực tiếp, trigger, đồng bộ/bất đồng bộ và event source mapping; bảng hiện hành cũng ghi nhận API Gateway, S3, stream/queue và self-managed Kafka; truy cập 19/11/2026.
- [AWS Lambda execution environment lifecycle](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtime-environment.html) và [cấu hình timeout Lambda](https://docs.aws.amazon.com/lambda/latest/dg/configuration-timeout.html) — cold start, tái sử dụng environment, timeout tối đa 30 phút cho Event Function, tối đa 90 phút cho một số invocation bất đồng bộ/event-source mapping trên Managed Instances, và Durable execution tới một năm; truy cập 28/11/2026.
- [AWS Lambda Java deployment packages](https://docs.aws.amazon.com/lambda/latest/dg/java-package.html) — handler/context của Java và lựa chọn deployment package ZIP/JAR hoặc container image; truy cập 19/11/2026.
- [AWS Lambda pricing](https://aws.amazon.com/lambda/pricing/) — cách tính hiện hành phụ thuộc loại function và mode; event function mặc định có thành phần theo request và thời lượng, còn durable/managed modes có cấu phần riêng; truy cập 19/11/2026.
- [API Gateway Lambda proxy integration](https://docs.aws.amazon.com/apigateway/latest/developerguide/set-up-lambda-proxy-integrations.html) — request event, headers/path/query/body, response contract và lỗi `502` khi output sai định dạng; truy cập 19/11/2026.
- [Google SRE Workbook: Canarying Releases](https://sre.google/workbook/canarying-releases/) — canary/control, metric attributable/representative, so sánh trước-sau và giới hạn khi nhóm chia sẻ hạ tầng.
- [Google SRE: Deployment Strategies for Product Launches](https://sre.google/sre-book/reliable-product-launches/) — triển khai từng giai đoạn, quan sát và rollback khi không qua xác nhận.
- [Google Cloud Deploy: Canary strategy](https://docs.cloud.google.com/deploy/docs/deployment-strategies/canary) — cách một pipeline hiện đại biểu diễn các phase tỷ lệ traffic; dùng như ví dụ sản phẩm, không phải định nghĩa duy nhất của canary.
- [AWS Well-Architected DevOps Guidance: Ensure backwards compatibility for data store and schema changes](https://docs.aws.amazon.com/wellarchitected/latest/devops-guidance/dl.ads.5-ensure-backwards-compatibility-for-data-store-and-schema-changes.html) và [AWS Blue/Green Deployments: schema changes](https://docs.aws.amazon.com/whitepapers/latest/blue-green-deployments/best-practices-for-managing-data-synchronization-and-schema-changes.html) — cùng tồn tại giữa code/schema cũ mới, tách code khỏi schema, và giới hạn khi rollback dữ liệu.

Không một kiểu deploy nào tự bảo đảm phát hành an toàn. Độ an toàn đến từ việc artifact có thể truy nguồn, các phiên bản cùng tồn tại tương thích, traffic tăng có kiểm soát, metric phản ánh tác động thật và dữ liệu/side effect có kế hoạch riêng khi cần dừng hoặc quay lại.

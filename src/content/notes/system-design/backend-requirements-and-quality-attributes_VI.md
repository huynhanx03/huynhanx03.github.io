---
title: "Đặt yêu cầu cho backend trước khi chọn kiến trúc"
category: "System Design"
tags: ["system-design", "backend", "requirements", "workload", "reliability", "scalability"]
description: "Bắt đầu thiết kế backend từ workload, độ trễ, độ tin cậy, chi phí và khả năng thay đổi; hiểu vì sao mỗi lựa chọn kiến trúc đều có giới hạn."
updated: 2026-11-28
translationKey: "system-design/backend-requirements-and-quality-attributes"
draft: false
---

Khi một buổi bán vé vừa mở, hàng nghìn người có thể cùng chọn chỗ, thanh toán và chờ xác nhận. Nếu bắt đầu bằng câu hỏi “dùng microservice hay database nào?”, ta đã chọn thành phần trước khi biết hệ thống phải làm gì. Điều cần biết trước là thao tác nào phải luôn đúng, tải đến theo nhịp nào, người mua có thể chờ bao lâu, lỗi nào được chấp nhận và doanh nghiệp có thể vận hành hệ thống với chi phí nào.

Hai chương đầu của *Designing Data-Intensive Applications, 2nd Edition* đặt nền cho cách suy nghĩ đó. Chương 1 chỉ ra vì sao một backend thường ghép nhiều hệ thống dữ liệu và vì sao lựa chọn cloud, một máy hay nhiều máy đều có mặt được-mất. Chương 2 chuyển những mong muốn như “nhanh”, “đáng tin” và “mở rộng được” thành câu hỏi có thể đo: tải có dạng gì, thời gian phản hồi được tính từ đâu, lỗi nào cần chịu được và con người sẽ vận hành ra sao.

Đây là bài về cách đặt bài toán và nhìn trade-off. Các cơ chế sâu như replication, sharding, transaction xuyên dịch vụ hay stream processing sẽ được học ở những bài riêng; ở đây ta xác định vì sao chúng có thể cần đến.

## Data-intensive nói về thách thức chính, không chỉ kích thước dữ liệu

Một ứng dụng **data-intensive** là ứng dụng mà quản lý dữ liệu trở thành một trong những thách thức chính khi xây dựng. Điều đó không chỉ có nghĩa là database chứa rất nhiều dòng. Đội ngũ có thể phải xử lý lượng dữ liệu lớn, theo dõi thay đổi, giữ dữ liệu nhất quán khi có lỗi hoặc truy cập đồng thời, và duy trì khả năng phục vụ.

Ở hệ thống **compute-intensive**, phần khó thường là chia một phép tính rất lớn thành công việc song song. Đây là cách gọi theo thách thức đang chi phối thiết kế, không phải hai chiếc hộp loại trừ nhau: cùng một sản phẩm có thể vừa phải xử lý dữ liệu khó vừa chạy phép tính nặng. Hãy hỏi giới hạn thực tế nằm ở đâu trước khi chọn cách tối ưu.

## Frontend, backend và state giữa các request

**Frontend** là code phía client, chạy trong trình duyệt hoặc tạo giao diện cho ứng dụng di động. **Backend** là code phía server tiếp nhận request và làm việc thay cho nhiều người dùng. Frontend có thể giữ một phần dữ liệu ngay trên thiết bị; backend thường đọc hoặc ghi database và đôi khi dùng thêm cache hay hệ dữ liệu khác.

Một handler backend thường được gọi qua HTTP hoặc WebSocket. Nếu nó **stateless theo từng request**, khi xử lý xong request này nó không dựa vào bộ nhớ của handler để nhớ request trước. Thông tin cần dùng ở request sau phải được giữ ở client hoặc trong hạ tầng dữ liệu phía server. Vì vậy “stateless” không có nghĩa là ứng dụng không có state: state vẫn tồn tại, nhưng nằm ở nơi có thể được tìm lại thay vì chỉ ở bộ nhớ của lần gọi vừa kết thúc.

## Một backend thường ghép nhiều công việc dữ liệu

Một dịch vụ có thể cần lưu trạng thái đơn hàng, tìm sản phẩm theo từ khóa, trả dữ liệu nhanh từ cache, xử lý sự kiện ngay khi chúng đến và tổng hợp lịch sử theo tháng. Những việc này cùng liên quan đến dữ liệu, nhưng không nhất thiết phù hợp với cùng một cách lưu hay truy vấn.

Database lưu trạng thái để ứng dụng hoặc dịch vụ khác đọc lại. Cache giữ kết quả có thể tính lại để giảm thời gian đọc. Search index tổ chức dữ liệu theo cách hỗ trợ tìm từ khóa hoặc lọc. Stream processing phản ứng với thay đổi mới; batch processing tổng hợp lượng dữ liệu tích lũy theo đợt. Trong một ứng dụng, code nghiệp vụ thường nối những hệ thống ấy lại và quyết định dữ liệu nào được ghi trước, bản nào là chính thức, bản nào có thể dựng lại.

Điều này không có nghĩa backend nào cũng cần đủ các thành phần trên. Nếu mọi nhu cầu hiện tại chạy tốt trên một database, thêm cache, search service hay queue chỉ tạo thêm state và đường lỗi cần vận hành. Mục tiêu là nhận ra khi nào workload thật sự cần một khả năng khác.

## OLTP và OLAP phục vụ hai kiểu câu hỏi khác nhau

Hãy so sánh hai yêu cầu. Một người mua cần xem đơn `ord-42` đang ở trạng thái nào. Nhóm phân tích lại muốn tính doanh thu từng cửa hàng trong tháng và xem loại sản phẩm nào thường được mua cùng nhau. Câu đầu tra một số bản ghi cụ thể; câu sau quét và tổng hợp rất nhiều bản ghi.

| Đặc điểm thường gặp | OLTP — vận hành giao dịch | OLAP — phân tích |
| --- | --- | --- |
| Người dùng | Người dùng ứng dụng hoặc dịch vụ khác | Nhà phân tích, nhà khoa học dữ liệu, dashboard |
| Đọc | Nhiều truy vấn nhỏ, thường tìm theo key | Ít truy vấn hơn nhưng quét nhiều dòng và tính tổng hợp |
| Ghi | Tạo, sửa, xóa từng bản ghi theo hoạt động mới | Nạp theo lô hoặc nhận luồng sự kiện |
| Câu truy vấn | Phần lớn được ứng dụng định nghĩa trước | Thường cần truy vấn ad hoc để khám phá dữ liệu |
| Góc nhìn dữ liệu | Trạng thái mới nhất | Lịch sử và xu hướng theo thời gian |
| Ví dụ machine-to-machine | Kiểm tra một hành động có được phép không | Phát hiện mẫu gian lận hoặc lạm dụng |
| Quy mô minh họa trong Table 1-1 | Gigabyte đến terabyte | Terabyte đến petabyte |

Đây là các khuynh hướng, không phải ranh giới tuyệt đối. Mức dữ liệu trong bảng là ví dụ điển hình của sách, không phải ngưỡng để phân loại hệ thống. Từ “online” trong OLAP cũng không có một cách giải thích chắc chắn trong sách; có thể nó nhấn mạnh việc analyst tự khám phá dữ liệu theo kiểu tương tác, thay vì chỉ chạy báo cáo định sẵn.

Một hệ thống phân tích có thể phục vụ tính năng trực tiếp cho người dùng; một database có thể hỗ trợ cả giao dịch và truy vấn phân tích. Nhưng hai kiểu workload tạo áp lực khác nhau lên dữ liệu, schema, lưu trữ và độ trễ. Chạy một báo cáo quét lớn ngay trên database đang xử lý thanh toán có thể làm người mua phải chờ, dù cả hai câu truy vấn đều hợp lệ.

Trong phần này, sách dùng từ **transaction** theo nghĩa rộng là các thao tác đọc/ghi có độ trễ thấp; định nghĩa chính xác và các bảo đảm của transaction được bàn ở chương sau. OLTP thường tra một số record bằng key rồi tạo, sửa hoặc xóa record theo hành động của người dùng. OLAP thường quét nhiều record để đếm, tính tổng hoặc tìm xu hướng.

Trong hệ OLTP, ứng dụng thường cung cấp tập thao tác đã định nghĩa và kiểm soát quyền của chúng. Nếu để mọi người dùng chạy SQL tùy ý trên database vận hành, họ có thể đọc dữ liệu không được phép hoặc chạy truy vấn tốn tài nguyên ảnh hưởng người khác. Ngoài ra, analyst có thể bị chặn truy cập trực tiếp vào mạng vận hành vì lý do bảo mật hoặc tuân thủ. Hệ phân tích thường cần tự do truy vấn hơn vì người phân tích chưa biết trước mọi câu hỏi họ sẽ đặt.

Sự phân chia này cũng tạo ra các vai trò khác nhau. **Business analyst** lập báo cáo hỗ trợ quyết định; **data scientist** tìm insight hoặc tạo tính năng dựa trên dữ liệu. Họ thường đọc dữ liệu vận hành và có thể tạo tập dữ liệu dẫn xuất, thay vì sửa dữ liệu gốc. **Data engineer** nối hệ vận hành với hệ phân tích và phụ trách hạ tầng dữ liệu rộng hơn; **analytics engineer** mô hình hóa và biến đổi dữ liệu để analyst và data scientist dùng thuận tiện hơn.

## Warehouse, lake và HTAP giải các nhu cầu phân tích theo cách khác nhau

Một doanh nghiệp có thể có nhiều hệ vận hành: website, bán hàng tại cửa hàng, kho hàng, nhân sự, nhà cung cấp. Việc truy vấn trực tiếp tất cả những database đó để làm báo cáo gặp ba vấn đề: dữ liệu nằm rải rác thành silo, schema được tối ưu cho thao tác OLTP chứ không phải phân tích, và truy vấn phân tích có thể tranh CPU, bộ nhớ hoặc I/O với người dùng ứng dụng.

**Data warehouse** gom bản sao dữ liệu từ các hệ vận hành vào một nơi được tổ chức để phân tích. Dữ liệu có thể được extract, transform rồi load (**ETL**), hoặc load trước rồi transform trong warehouse (**ELT**). Quy trình chuẩn hóa và làm sạch giúp các báo cáo có cách hiểu nhất quán hơn. Warehouse thường phục vụ BI qua SQL.

Không phải nguồn nào cũng cho phép truy cập database trực tiếp. Nếu dữ liệu nằm trong một sản phẩm SaaS của nhà cung cấp, nhóm có thể chỉ được lấy dữ liệu qua API; khi đó pipeline dùng một data connector để gọi API và đưa bản sao vào warehouse. Sách nêu Fivetran, Singer và Airbyte làm ví dụ về connector tại thời điểm viết. Đây là ví dụ về cách nối nguồn, không phải đánh giá hay khuyến nghị công cụ hiện tại.

Với data scientist, kho quan hệ không phải lúc nào cũng thuận tiện. Họ có thể cần biến bảng thành các đặc trưng số cho mô hình, hoặc trích xuất chủ đề và cảm xúc từ văn bản, hình ảnh. Những phép biến đổi như vậy thường cần code riêng, không phải lúc nào cũng diễn tả thuận tiện bằng SQL.

**Data lake** là nơi tập trung bản sao của dữ liệu có thể hữu ích cho phân tích, thường được lấy từ hệ vận hành qua ETL. Lake lưu file mà không buộc mọi nguồn theo cùng format, model hay schema quan hệ: có thể là record trong Avro/Parquet, văn bản, ảnh, video, dữ liệu cảm biến, ma trận thưa, feature vector hoặc chuỗi gene. Sự linh hoạt này cho phép từng nhóm biến đổi dữ liệu theo câu hỏi của họ; lưu file trên object storage cũng có thể rẻ hơn kho quan hệ.

Trong một số kiến trúc, lake giữ dữ liệu thô rồi làm điểm trung gian trước khi nạp và chuyển đổi vào warehouse. “Raw data is better” có nghĩa giữ được bản đầu vào để áp dụng phép biến đổi phù hợp về sau; nó không có nghĩa dữ liệu thô đã sạch, dễ hiểu hay an toàn để mọi người dùng. Càng ít schema áp đặt ở đầu vào thì càng cần quản lý catalog, chất lượng, quyền truy cập và ý nghĩa của từng bản sao.

**HTAP** (hybrid transactional/analytical processing) nhằm để một hệ thống xử lý giao dịch và truy vấn phân tích. Nó hữu ích khi cùng một ứng dụng vừa cần cập nhật một record với độ trễ thấp, vừa cần tổng hợp nhiều dòng. Nhưng một số hệ HTAP vẫn có thành phần OLTP và phân tích riêng phía sau một giao diện chung; HTAP cũng không tự thay warehouse tổng hợp dữ liệu của nhiều hệ vận hành.

Sản phẩm analytics thời gian thực như Pinot, Druid hay ClickHouse là ví dụ về hệ phân tích có thể nhận dữ liệu liên tục và trả truy vấn nhanh cho sản phẩm. Warehouse truyền thống thường nạp theo lô và tối ưu thông lượng truy vấn. Hãy xem các tên này là ví dụ về nhóm workload trong sách, không phải bảng xếp hạng công cụ hiện hành.

Hồ dữ liệu cũng không phải điểm cuối duy nhất của phân tích. Nhóm vận hành phải quản lý pipeline, quyền truy cập, chất lượng và yêu cầu riêng tư của những bản sao đã tạo. Nguồn phân tích có thể là luồng sự kiện thay vì chỉ file và bảng: chạy lại file theo lịch có thể đủ cho báo cáo định kỳ, còn xử lý sự kiện có thể giúp hệ thống phản ứng trong vài giây với gian lận hoặc lạm dụng. Chiều dữ liệu cũng có thể quay về hệ vận hành (**reverse ETL**), chẳng hạn đưa kết quả mô hình vào tính năng gợi ý. Đây là các ranh giới luồng dữ liệu; cơ chế stream processing và triển khai ML được học ở bài chuyên sâu khác.

## Phân biệt nguồn sự thật với dữ liệu có thể dựng lại

Một **system of record** (nguồn sự thật) giữ phiên bản chính thức và có thẩm quyền của dữ liệu. Khi có dữ liệu mới, chẳng hạn thông tin do người dùng nhập, ứng dụng ghi nó vào đây trước. Mỗi sự thật thường chỉ được biểu diễn một lần; schema thường được chuẩn hóa để hạn chế việc sửa cùng một sự thật ở nhiều nơi. Nếu bản sao khác không khớp, system of record là nơi xác định giá trị đúng.

Một **derived data system** nhận dữ liệu từ nguồn rồi biến đổi hoặc xử lý để phục vụ cách đọc khác. Nếu mất bản dẫn xuất, ta chỉ có thể dựng lại khi nguồn và quy tắc biến đổi cần thiết vẫn còn. Cache là ví dụ dễ thấy: nếu cache không có giá trị, ứng dụng có thể đọc lại từ database nền. Search index, materialized view, giá trị denormalize, warehouse, các biểu diễn đã chuyển đổi và model được huấn luyện trên dữ liệu cũng có thể là dữ liệu dẫn xuất. Chúng có phần dư thừa, nhưng thường cần thiết để tăng tốc đọc hoặc nhìn cùng một nguồn từ nhiều góc độ.

Analytics thường tiêu thụ dữ liệu dẫn xuất; một service vận hành có thể đồng thời sở hữu database nguồn và dùng index/cache dẫn xuất để phục vụ các truy vấn thường gặp. Database, storage engine hay ngôn ngữ truy vấn không tự mang vai trò nguồn sự thật: vai trò ấy phụ thuộc cách ứng dụng sử dụng chúng. Khi nguồn đổi, phải có quy trình cập nhật bản dẫn xuất. Nhiều database được thiết kế với giả định ứng dụng chỉ dùng một database, nên việc nối nhiều hệ và truyền thay đổi qua chúng cần được thiết kế rõ.

## Chọn cloud hay tự vận hành theo workload và năng lực

Quyết định “tự làm hay thuê dịch vụ” là một phổ, không chỉ có hai lựa chọn. Tổ chức có thể tự viết và vận hành phần mềm; tải phần mềm mã nguồn mở hoặc thương mại để tự cài; thuê máy ảo nhưng vẫn tự quản database; hoặc dùng dịch vụ được nhà cung cấp vận hành qua API.

Cũng nên tách hai câu hỏi: ai xây phần mềm và ai triển khai, vận hành nó. Phần tạo lợi thế cạnh tranh có thể đáng để tự làm; việc phổ biến, không cốt lõi có thể phù hợp với nhà cung cấp.

| Lựa chọn | Đội ngũ tự chịu trách nhiệm | Đánh đổi thường gặp |
| --- | --- | --- |
| Tự viết và tự vận hành | Thiết kế, triển khai, cập nhật và vận hành | Kiểm soát cao; cần nhiều công sức và năng lực nội bộ |
| Mua phần mềm rồi self-host | Cài đặt, cấu hình, bảo trì và vận hành database | Không phải tự xây phần mềm, nhưng vẫn quản lý hạ tầng |
| Dùng managed service hoặc SaaS | Tích hợp, cấu hình, quyền truy cập, chi phí và lối thoát | Ít quản lý máy hơn; quyền kiểm soát phụ thuộc API và nhà cung cấp |

Cloud có thể tiết kiệm thời gian khi nhóm chưa có kinh nghiệm vận hành hệ thống đó, khi nhu cầu thay đổi mạnh theo thời gian hoặc khi tài nguyên cần tăng giảm nhanh. Nhà cung cấp có thể tích lũy chuyên môn vận hành từ nhiều khách hàng. Nhưng cloud không mặc nhiên rẻ hơn: với workload ổn định, đội ngũ đã biết vận hành và phần cứng dùng đều, tự host có thể kinh tế hơn và cho phép tuning sâu theo tải riêng. Cần tính cả nhân lực, thời gian phản ứng sự cố, lưu trữ, truyền dữ liệu, phí theo mức dùng, migration và chi phí rời nhà cung cấp.

Analytics là ví dụ dễ thấy về tải biến động: một query lớn cần nhiều compute chạy song song trong thời gian ngắn, rồi phần tài nguyên đó có thể nằm không cho tới query tiếp theo. Cloud giúp trả lại compute rảnh; report định sẵn có thể được xếp hàng theo lịch để làm phẳng tải, còn query tương tác khó dự đoán hơn. Với tập dữ liệu nhỏ, lợi ích kinh tế của việc co giãn có thể ít đáng kể.

Thuê dịch vụ cũng đổi quyền kiểm soát lấy sự tiện lợi. Có thể thiếu một tính năng hoặc mức tùy chỉnh cần thiết; khi dịch vụ gặp sự cố, ta phụ thuộc khả năng xử lý của vendor; log và thông tin hệ điều hành có thể không đủ để điều tra vấn đề hiệu năng. Nếu API không tương thích với nơi thay thế, vendor lock-in làm việc chuyển đổi tốn kém. Quy định nơi dữ liệu được lưu, việc nhà cung cấp đổi giá hoặc đóng dịch vụ cũng là ràng buộc kiến trúc.

Trong một dịch vụ được quản lý, đội ngũ thường không thể tự vá phần mềm hoặc giữ mãi một phiên bản cũ khi nhà cung cấp thay đổi sản phẩm. Quyền kiểm soát phần cứng có thể quan trọng với workload cực nhạy độ trễ, như giao dịch tần suất cao. Rủi ro còn phụ thuộc nơi nhà cung cấp hoạt động: xung đột giữa các quốc gia có thể ảnh hưởng khả năng truy cập dịch vụ; quy định bảo mật và riêng tư đòi hỏi phải tin cách provider bảo vệ dữ liệu.

Vì vậy, tổ chức có thể dùng hybrid: đặt phần workload phù hợp lên managed service nhưng vẫn tự vận hành phần cần tính năng, quyền kiểm soát hoặc độ trễ đặc biệt. Cloud là một lựa chọn triển khai, không bảo đảm mọi hệ thống cũ hay chuyên biệt đều nên chuyển sang dịch vụ công cộng.

Vì vậy, câu hỏi đúng không phải “cloud tốt hơn self-hosting không?” mà là: với tải dự kiến, kỹ năng hiện có, mức kiểm soát cần thiết, thời gian đội ngũ và phương án thoát, lựa chọn nào tạo trade-off chấp nhận được?

## Cloud-native thay đổi ranh giới của lưu trữ và vận hành

Trong hệ thống truyền thống, máy thường vừa chạy chương trình vừa gắn ổ đĩa chứa dữ liệu. Cloud-native có thể tách phần tính toán khỏi phần lưu trữ: máy tính toán được thay thế hoặc tăng giảm độc lập, còn dữ liệu nằm ở dịch vụ lưu trữ riêng. Đĩa cục bộ khi đó có thể chỉ là cache tạm; nếu VM bị thay thế, cache có thể biến mất mà dữ liệu gốc vẫn còn ở storage service.

Điểm khác của cloud-native không chỉ là chạy phần mềm trên máy ảo. Phần mềm self-host thường dùng CPU, RAM, filesystem và mạng IP; một số workload còn cần GPU hoặc RDMA. IaaS cấp một hay nhiều VM với CPU, memory, disk và bandwidth, thường provision nhanh và có nhiều cấu hình hơn máy vật lý, nhưng đội ngũ vẫn quản lý hệ điều hành và database. Cloud-native ghép các dịch vụ nền cấp thấp thành dịch vụ dữ liệu cấp cao hơn. Nếu abstraction sẵn có khớp nhu cầu, nó giảm việc tự dựng; nếu không, ghép các thành phần cấp thấp cho thêm quyền kiểm soát nhưng cũng tăng phần phải tự chịu trách nhiệm.

Thiết kế cloud-native hướng tới các lợi ích như phục hồi nhanh hơn, co giãn compute linh hoạt hơn, hỗ trợ tập dữ liệu lớn hơn hoặc chạy tốt hơn trên cùng phần cứng. Đây là mục tiêu phụ thuộc vào thiết kế và workload, không phải đặc tính tự có của mọi dịch vụ cloud.

Table 1-2 trong sách minh họa hai nhóm sản phẩm như sau. Đây là ảnh chụp ví dụ của ấn bản, không phải bảng xếp hạng hay khuyến nghị hiện tại.

| Workload | Tự host: ví dụ trong sách | Cloud-native: ví dụ trong sách |
| --- | --- | --- |
| OLTP | MySQL, PostgreSQL, MongoDB | AWS Aurora, Azure SQL DB Hyperscale, Google Cloud Spanner |
| OLAP | Teradata, ClickHouse, Spark | Snowflake, Google BigQuery, Azure Synapse Analytics |

Ổ đĩa truyền thống thường được xem là bền vững; RAID có thể duy trì bản sao qua một số đĩa gắn với cùng máy. Nhưng đĩa gắn với VM trên cloud có thể không truy cập được khi instance lỗi hoặc được thay bằng máy khác, nên hệ cloud-native thường coi đĩa cục bộ như cache ngắn hạn. Virtual disk bền vững là block device do dịch vụ từ xa cung cấp, có thể gắn sang instance khác; đổi lại, phần mềm đĩa truyền thống nhận thêm overhead và mỗi thao tác I/O trở thành lời gọi qua mạng. Sự cố hoặc độ trễ mạng vì vậy đi thẳng vào đường đọc/ghi của ứng dụng.

Object storage như S3 phù hợp với object/file lớn, từ hàng trăm kilobyte đến gigabyte; API của nó đơn giản hơn filesystem thông thường và không nên được hiểu như POSIX file có thể cập nhật tùy ý từng phần. Một dòng hay giá trị riêng lẻ trong database thường nhỏ hơn nhiều, nên database cloud có thể quản lý các giá trị nhỏ ở một tầng riêng rồi lưu block lớn chứa nhiều giá trị trong object storage. Cách chia tầng làm storage và compute có vòng đời, lỗi, độ trễ và chi phí riêng.

Cloud còn thường dùng **multitenancy**: nhiều khách hàng chia sẻ phần cứng do cùng dịch vụ quản lý. Điều đó có thể tăng mức sử dụng tài nguyên và giúp nhà cung cấp mở rộng, nhưng cần cách ly tenant để một khách hàng không đọc dữ liệu hoặc làm chậm khách hàng khác.

Khi compute và storage tách nhau, dữ liệu thường phải đi qua mạng tới nơi chạy phân tích. Vì vậy, quyết định đặt dữ liệu và compute cùng nơi hay ở hai dịch vụ riêng ảnh hưởng trực tiếp tới lượng truyền, độ trễ và chi phí.

Cloud giảm việc quản lý từng máy, chứ không xóa công việc vận hành. DevOps/SRE nhấn mạnh tự động hóa thao tác lặp lại, dùng VM hoặc dịch vụ có thể thay thế, cập nhật ứng dụng thường xuyên, học từ sự cố và giữ tri thức của tổ chức. Nhà cung cấp quản lý hạ tầng của họ; khách hàng vẫn phải chọn và nối dịch vụ, bảo mật ứng dụng cùng thư viện, theo dõi tải, xử lý sự cố và lên kế hoạch di chuyển. Một dịch vụ được quản lý có thể vẫn phục vụ khi một máy riêng lẻ hỏng, nhưng cần hiểu đúng cam kết và fault model của dịch vụ. Dự trù dung lượng vì thế chuyển một phần thành dự trù chi phí; tối ưu hiệu năng cũng gắn với tối ưu chi phí. Đội ngũ cần biết tài nguyên dùng vào đâu, quota nào sắp chạm giới hạn, hóa đơn tăng theo truy vấn, byte truyền hay thời gian compute thế nào. Việc nối nhiều dịch vụ thường thiếu chuẩn chung hoàn chỉnh nên có thể cần tích hợp thủ công.

## Phân tán giải một số giới hạn và tạo thêm vấn đề

Một distributed system gồm nhiều node giao tiếp qua mạng. Ta có thể cần phân tán vì client nằm trên nhiều thiết bị; dữ liệu và compute ở hai dịch vụ; cần tiếp tục hoạt động khi một máy, mạng hoặc trung tâm dữ liệu hỏng; tải vượt quá một máy; người dùng ở nhiều khu vực và cần phục vụ từ nơi gần họ; workload cần phần cứng khác nhau; hay quy định yêu cầu lưu và xử lý dữ liệu ở một địa điểm. Khi tải thay đổi mạnh, cloud có thể tăng hoặc trả lại tài nguyên thay vì luôn giữ một máy đủ lớn cho giờ cao điểm. Với batch job linh hoạt, thời gian và nơi có nguồn năng lượng sạch hơn cũng có thể ảnh hưởng thiết kế.

Ví dụ, object store có thể dùng máy nhiều đĩa nhưng ít CPU; phân tích dữ liệu cần nhiều CPU và RAM; huấn luyện mô hình có thể tận dụng GPU. Đây là lý do điều chỉnh compute theo workload, không phải khuyến nghị mọi hệ thống phải dùng nhiều loại máy.

Mỗi lý do ấy có giá.

Nếu mỗi service có database riêng, việc giữ nhất quán giữa các nguồn trở thành vấn đề của ứng dụng. Distributed transaction có thể là một kỹ thuật, nhưng ít được dùng trong microservice vì nhiều database không hỗ trợ và nó làm các service phụ thuộc nhau hơn.

Nhiều workload vẫn chạy tốt trên một máy hoặc một database đơn. Một node thường rẻ, dễ hiểu, backup và gỡ lỗi hơn một cụm; CPU, RAM và disk hiện đại đủ sức cho nhiều ứng dụng. Sách nêu một chương trình đơn luồng chạy nhanh hơn cả cụm có hơn 100 lõi CPU để nhắc rằng giao tiếp và điều phối đôi khi đắt hơn phần compute được chia nhỏ; con số đó là ví dụ trong sách, không phải quy tắc chọn máy. DuckDB, SQLite và KùzuDB là ví dụ về lựa chọn một node trong ấn bản này. Không nên thêm phân tán nếu chưa có giới hạn cụ thể mà nó giải quyết. Những chủ đề network failure, retry và transaction ở các bài [giao tiếp giữa dịch vụ](/vi/notes/network/api-communication/) và [ACID](/vi/notes/database/acid/) sẽ giúp tính phần chi phí này chính xác hơn.

Khi đã phân tán, observability giúp đội ngũ biết chậm ở đâu thay vì chỉ thấy request cuối cùng bị chậm. Metrics cho biết xu hướng chung; log và event mô tả sự kiện riêng; distributed trace nối một request xuyên qua nhiều service để thấy mỗi bước mất bao lâu. OpenTelemetry, Zipkin và Jaeger là các ví dụ công cụ tracing được sách nhắc tới; phần thực hành về chỉ số, log, trace và xử lý sự cố nằm trong [bài observability, SLO và điều tra incident](/vi/notes/system-design/observability-slos-and-incident-reasoning/).

## Microservices và serverless giải bài toán tổ chức theo cách riêng

Microservice phát triển từ cách tổ chức service-oriented architecture (SOA): ứng dụng được chia thành các service có mục đích rõ, API riêng và nhóm chịu trách nhiệm. Client thường gọi server qua mạng; HTTP là cách phổ biến. Bài [giao tiếp API](/vi/notes/network/api-communication/) giải thích sâu hơn về REST và RPC. Ranh giới tốt có thể giúp nhóm triển khai độc lập, chọn tài nguyên cho đúng workload và đổi implementation mà không buộc client đổi theo. Mỗi service thường sở hữu database của mình; nếu nhiều service cùng sửa một schema chung, schema đó trên thực tế trở thành một phần API và truy vấn của nhóm này có thể làm chậm nhóm khác. Cách chia này dùng được cả trên cloud lẫn trong trung tâm dữ liệu tự vận hành.

Nhưng nhiều service kéo theo deployment, quan sát, alert, test môi trường tích hợp, xác thực, versioning và tương thích API. Thay đổi contract có thể làm client cũ hỏng; lỗi đôi khi chỉ lộ ra khi bản cập nhật được triển khai tới staging hoặc production.

Để vận hành số lượng service lớn, mỗi service còn cần quy trình phát hành, cấp tài nguyên, thu log, theo dõi sức khỏe và báo động cho người trực. Kubernetes là một ví dụ về nền tảng điều phối các công việc này. Contract API cũng cần cách mô tả và quản lý thay đổi; OpenAPI và gRPC là ví dụ giúp client với server hiểu cùng một giao diện. Chúng giảm một phần rủi ro tích hợp, nhưng không tự làm contract an toàn nếu nhóm xóa hoặc đổi field mà client đang dùng. Các bài [ranh giới và triển khai service độc lập](/vi/notes/system-design/service-boundaries-and-independent-deployment/) và [vấn đề phát sinh khi vận hành microservice](/vi/notes/system-design/microservice-growing-pains-and-governance/) đi sâu hơn vào các trade-off này.

Serverless/FaaS chuyển thêm phần provision máy và co giãn theo request cho nhà cung cấp. Thay vì tự quyết định lúc bật/tắt từng VM, ứng dụng có thể trả phí theo thời gian code chạy hoặc mức sử dụng. Đổi lại, runtime có thể bị giới hạn thời gian, môi trường thực thi có giới hạn và cold start có thể xuất hiện; mỗi invocation vẫn chạy trên một server. Tên “serverless” cũng được dùng cho một số dịch vụ tự co giãn như BigQuery và các dịch vụ Kafka. Đây là cách tính phí và giao trách nhiệm vận hành, không phải bằng chứng rằng máy chủ đã biến mất. Bài [serverless event handlers](/vi/notes/system-design/serverless-event-handlers-and-boundaries/) trình bày sâu hơn về giới hạn của handler.

HPC/supercomputer là một điểm so sánh khác: nó thường tối ưu job khoa học cần nhiều compute, chẳng hạn dự báo thời tiết, mô phỏng khí hậu, động lực học phân tử, tối ưu hóa phức tạp hoặc giải phương trình vi phân. Các job chạy theo đợt và lưu checkpoint để tiếp tục từ điểm đã ghi khi node lỗi; đôi khi cả job dừng để sửa node rồi chạy lại. Dịch vụ cloud thường phải tiếp tục phục vụ người dùng, kể cả khi có lỗi. HPC có thể dùng shared memory và RDMA để đạt băng thông cao, độ trễ thấp trong một nhóm người dùng đáng tin cậy; cloud thường phục vụ nhiều tổ chức không tin nhau nên cần cách ly tài nguyên, mã hóa và xác thực. Mạng cloud thường dùng IP/Ethernet với topology Clos hướng tới băng thông bisection cao—lượng dữ liệu có thể đi qua lát cắt chia mạng thành hai nửa; supercomputer có thể dùng mạng mesh hoặc torus cho kiểu giao tiếp đã biết, và các node thường ở gần nhau. Khác biệt về độ tin cậy giữa người dùng, pattern giao tiếp, địa lý và mức liên tục cần đạt dẫn tới thiết kế mạng và xử lý lỗi khác nhau. Workload phân tích lớn có thể học từ HPC, nhưng ưu tiên của nó không giống hệ phục vụ request trực tuyến.

## Dữ liệu có tác động đến quyền và đời sống con người

Kiến trúc dữ liệu không chỉ ảnh hưởng doanh thu hay độ trễ. Nó có thể quyết định ai được chấm điểm vay tiền, ai được gọi phỏng vấn, một người có bị gắn cờ gian lận hay một hệ thống gợi ý đẩy nội dung nào tới họ. Mạng xã hội còn có thể tác động cách người dùng tiếp nhận tin tức và quan điểm chính trị, từ đó ảnh hưởng tới bầu cử. Sách lấy ví dụ hành vi bị hình sự hóa ở một số nơi; chuyến đi tới một phòng khám phá thai hoặc log địa chỉ IP theo thời gian có thể để lộ vị trí gần đúng của một người. Lưu loại dữ liệu ấy có thể gây nguy hiểm thật sự cho người dùng; dữ liệu bị lộ còn gây thiệt hại danh tiếng, trách nhiệm pháp lý và tiền phạt, trong khi chính quyền hoặc cảnh sát có thể buộc doanh nghiệp giao dữ liệu. Mỗi nhóm thiết kế và vận hành đều cần cân nhắc những tác động đó.

Luật và chính sách có thể đặt yêu cầu về mục đích sử dụng, quyền truy cập, thời gian lưu, nơi xử lý hoặc xóa dữ liệu. Ví dụ, GDPR có nguyên tắc giới hạn mục đích, giảm dữ liệu xuống mức cần thiết, giới hạn thời gian lưu và một quyền xóa dữ liệu trong những điều kiện cụ thể cùng các ngoại lệ. California và EU cũng có các văn bản riêng về quyền riêng tư và AI. Ở một số lĩnh vực, doanh nghiệp yêu cầu bên xử lý thanh toán tuân thủ PCI; processor được đánh giá thường xuyên bởi kiểm toán viên độc lập. Khách hàng doanh nghiệp có thể yêu cầu nhà cung cấp được kiểm toán bên thứ ba theo SOC 2. Các chuẩn và luật này có phạm vi khác nhau; tên một công nghệ hay giấy chứng nhận không tự chứng minh mọi khía cạnh của hệ thống đã tuân thủ.

Yêu cầu xóa làm lộ ra một vấn đề kiến trúc: bản ghi có thể đã được chép vào log append-only, backup, warehouse, cache hoặc tập huấn luyện model. Cần biết dữ liệu đã đi đến đâu và có thể xóa, giới hạn truy cập hay tái tạo lại ra sao. Lưu dữ liệu không chỉ tốn tiền storage; còn có rủi ro bị lộ, chi phí pháp lý, tổn hại danh tiếng và nguy cơ cho người dùng. Nguyên tắc **data minimization** đặt câu hỏi ngược với “cứ lưu hết, rồi sau này có thể cần”: chỉ nên thu thập và giữ dữ liệu có mục đích rõ ràng trong khoảng thời gian cần thiết.

Lợi ích của doanh nghiệp phải được cân nhắc cùng nhu cầu và sự an toàn của người có dữ liệu. Trách nhiệm này không chỉ nằm ở nhóm pháp lý hay bảo mật: mỗi người tham gia thiết kế, xây dựng và vận hành hệ thống cần nhận ra rằng quyết định về dữ liệu có thể ảnh hưởng trực tiếp tới cuộc sống của người khác.

Ví dụ, vụ Post Office Horizon cho thấy hậu quả khi con người và tổ chức xem kết quả của hệ thống như bằng chứng không thể sai. Một thiết kế có trách nhiệm cần hỏi ai có thể phản biện kết quả, bằng chứng được lưu bao lâu, việc sửa sai lan tới các bản sao thế nào và ai chịu thiệt hại khi hệ thống sai.

Các câu hỏi về thời hạn lưu, khả năng kiểm toán, xóa dữ liệu, nguồn gốc dữ liệu của model, quyền truy cập và sửa sai cần được tính trước khi dữ liệu lan qua nhiều bản sao. Các tài liệu pháp lý ở cuối bài là nguồn chính thức; bài này không kết luận một hệ thống cụ thể có tuân thủ luật hay không.

### Chương 1 khép lại bằng bốn trade-off xuyên suốt

Phần tổng kết của sách gom các lựa chọn trong chương thành bốn ý có liên hệ với nhau:

1. Hệ vận hành và hệ phân tích phục vụ kiểu truy cập, người dùng và câu hỏi khác nhau. Vì vậy, warehouse và lake nhận dữ liệu từ hệ vận hành qua ETL; cách lưu trữ bên trong cũng cần phù hợp với truy vấn mà chúng phục vụ.
2. Cloud và tự vận hành không có lựa chọn thắng trong mọi hoàn cảnh. Chi phí phụ thuộc tình huống; cloud-native đang làm thay đổi kiến trúc, chẳng hạn tách compute khỏi storage.
3. Cloud vốn có tính phân tán, nhưng phân tán đem theo chi phí riêng. Nếu một máy có thể đáp ứng yêu cầu, đừng thêm nhiều máy chỉ vì đó là bước tiếp theo có vẻ hiện đại; Chương 9 sẽ phân tích sâu các khó khăn này.
4. Kiến trúc dữ liệu chịu ảnh hưởng cả từ mục tiêu kinh doanh lẫn quy định bảo vệ quyền riêng tư. Cách chuyển yêu cầu pháp lý thành thiết kế kỹ thuật chưa có công thức chung, nên quyền và rủi ro của người có dữ liệu cần được tính vào các quyết định tiếp theo.

Đây là bản đồ các câu hỏi cần cân nhắc, không phải bốn quy tắc chọn công nghệ. Câu trả lời tùy tải, người dùng, chi phí, kỹ năng vận hành và hệ quả của việc lưu giữ dữ liệu.

## Chuyển mong muốn thành yêu cầu có thể kiểm tra

**Functional requirement** nói hệ thống làm việc gì: người mua chọn chỗ, giữ chỗ, thanh toán và nhận vé. **Nonfunctional requirement** nói hệ thống phải làm việc đó trong điều kiện nào: thời gian phản hồi, độ tin cậy, tải, an toàn, tuân thủ và khả năng bảo trì. “Nhanh” hay “chịu tải cao” chưa đủ để thiết kế; cần định nghĩa ai đang gửi request, request nào được tính, tải ra sao và kết quả nào được xem là đạt.

Một yêu cầu có thể được viết thành giả thuyết kiểm chứng: “Khi tải bằng `L` request/giây với tỷ lệ đọc/ghi `R`, p99 của thao tác đặt vé dưới `T`; trong một lỗi database thuộc fault model, không phát vé trùng và phục hồi trong khoảng `D`.” `L`, `R`, `T`, `D` phải do sản phẩm, dữ liệu vận hành và thỏa thuận dịch vụ xác định, không phải do kiến trúc sư tự đoán. Bảo mật cũng là yêu cầu quan trọng, dù bài này chỉ đặt nó vào danh sách để đánh giá chứ không thay thế audit bảo mật.

Mỗi mục tiêu có thể xung đột. Cache có thể giảm độ trễ đọc nhưng làm trạng thái tồn vé cũ hơn. Replication có thể tăng khả năng phục vụ khi máy hỏng nhưng phải xác định lúc nào một bản ghi được xem là đã commit. Thêm service có thể tách quyền sở hữu nhóm nhưng tăng số lần giao tiếp và failure mode. Trước khi chọn thành phần, ghi lại mục tiêu nào là bắt buộc, mục tiêu nào là mong muốn và điều gì không được phép xảy ra.

Một bộ mục tiêu chung vẫn cần được điều chỉnh theo từng dịch vụ. Newman lấy ví dụ hệ thống báo cáo chỉ chạy hai lần mỗi tháng: nó có thể chịu được một hoặc hai ngày gián đoạn; website thương mại điện tử có thể cần rollout blue/green để hạn chế downtime. Đây là ví dụ về cách cân nhắc, không phải cấu hình mặc định. Hãy hỏi người dùng việc gì xảy ra khi dịch vụ ngừng, mức dịch vụ nào thật sự cần thiết và họ chấp nhận chi phí nào để có mức đó. Nếu người dùng chưa nêu được con số, nhóm kỹ thuật cần giải thích lựa chọn và hệ quả để cùng xác định yêu cầu.

Sách minh họa latency bằng mục tiêu p90 không quá 2 giây khi có “200 kết nối đồng thời mỗi giây”. Cách ghi này trộn hai đại lượng: **số kết nối/request đang đồng thời hoạt động** và **tốc độ request mới đến mỗi giây**. Khi viết yêu cầu thực tế, hãy tách chúng ra và ghi cả hai nếu đều quan trọng. Cũng cần nêu thao tác được đo, percentile, điểm bắt đầu/kết thúc và điều kiện tải; một percentile tách rời workload chưa đủ để quyết định kiến trúc.

Availability và durability cũng cần được diễn đạt theo việc người dùng cần bảo vệ. Một hệ thống có thể dùng được trong một khoảng downtime nhất định, nhưng dịch vụ trực tuyến cần biết request hiện tại có được trả lời hay không; báo cáo số giờ downtime vẫn hữu ích cho phân tích vận hành về sau. Với dữ liệu, sách đối chiếu log phiên có thể chỉ cần giữ một năm hoặc ít hơn với hồ sơ giao dịch tài chính cần lưu nhiều năm. Thời hạn lưu giữ không tự nói lên dữ liệu đã xác nhận có sống sót qua sự cố hay không; hãy ghi riêng yêu cầu retention và mức mất dữ liệu được chấp nhận.

Mục tiêu không chỉ được kiểm tra trước phát hành. Sách đề nghị dùng performance test để đo hành vi dưới tải đại diện và tiếp tục theo dõi các chỉ số đó trong production; production mới cho thấy workload thật đang đáp ứng các điều kiện đã cam kết hay không.

## Mô hình hóa tải trước khi nói “scale”

Load không chỉ là tổng số request. Nó có thể được đo bằng request mỗi giây, GB dữ liệu mới mỗi ngày hoặc số lượt checkout mỗi giờ; với một đại lượng biến động, đỉnh như số user online đồng thời có thể quan trọng hơn trung bình. Ta cũng cần biết tỷ lệ đọc/ghi, cache hit rate, số item mỗi user và độ lệch giữa trường hợp phổ biến với một số trường hợp cực lớn. Cùng 100 MB/giây có thể là hàng trăm nghìn request nhỏ hoặc vài request rất lớn; cách xử lý và giới hạn khác nhau.

Để hiểu khả năng mở rộng, hãy hỏi hai câu:

1. Nếu tăng một loại tải nhưng giữ nguyên CPU, RAM, mạng và storage, hiệu năng thay đổi ra sao?
2. Nếu muốn giữ nguyên hiệu năng khi tải tăng, cần tăng tài nguyên và chi phí bao nhiêu?

Mục tiêu thường là giữ chất lượng trong yêu cầu dịch vụ với chi phí vận hành thấp nhất có thể. Nếu gấp đôi tài nguyên giúp xử lý gấp đôi tải mà performance không đổi, ta gọi đó là **scalability tuyến tính**. Đôi khi economies of scale hoặc phân bố lại peak giúp xử lý gấp đôi tải với ít hơn gấp đôi tài nguyên. Tuy vậy chi phí thường tăng nhanh hơn tuyến tính: khi dữ liệu lớn, cùng một write có thể phải làm nhiều việc hơn so với lúc dữ liệu còn nhỏ.

## Timeline mạng xã hội cho thấy đọc nhanh thường phải trả bằng ghi nhiều

Sách dùng một mạng xã hội đơn giản hóa để minh họa; ví dụ bỏ qua quảng cáo, gợi ý bài và các phần mở rộng khác. Mô hình có ba bảng:

| Bảng | Các trường trong ví dụ | Ý nghĩa |
| --- | --- | --- |
| `users` | `id`, `screen_name`, `profile_image` | Tài khoản và thông tin hiển thị |
| `posts` | `id`, `sender_id`, `text`, `timestamp` | Bài đăng, tác giả và thời điểm tạo |
| `follows` | `follower_id`, `followee_id` | Ai đang theo dõi ai |

Để dựng home timeline cho một user, hệ thống nối `follows` với `posts` theo tài khoản được theo dõi, nối thêm `users` để lấy thông tin tác giả, sắp bài mới nhất trước rồi lấy tối đa 1.000 bài:

```sql
SELECT posts.*, users.*
FROM posts
JOIN follows ON posts.sender_id = follows.followee_id
JOIN users ON posts.sender_id = users.id
WHERE follows.follower_id = :current_user
ORDER BY posts.timestamp DESC
LIMIT 1000;
```

`:current_user` là tham số minh họa; cú pháp bind thật tùy database driver. Query này phải tìm bài gần đây từ từng tài khoản được theo dõi rồi gộp các danh sách theo thời gian. Nó mô tả một cách làm dễ hiểu để bắt đầu, chưa phải thiết kế đủ nhanh cho tải lớn.

Các con số của ví dụ cũng là giả định để thấy hình dạng tải: 500 triệu bài mỗi ngày, trung bình khoảng 5.800 bài/giây và có thể tăng vọt tới 150.000 bài/giây. Trung bình một user theo dõi 200 người và có 200 follower, nhưng phân bố rất lệch: phần lớn chỉ theo dõi vài tài khoản, trong khi một số người nổi tiếng có hơn 100 triệu follower. Mục tiêu sản phẩm giả định là follower nhìn thấy bài mới trong vòng năm giây.

Một cách đơn giản là để client đang online chạy lại query mỗi năm giây (**polling**). Nếu 10 triệu user online cùng lúc, riêng việc kiểm tra này tạo `10,000,000 / 5 = 2,000,000` truy vấn timeline mỗi giây. Nếu mỗi timeline cần gom bài từ khoảng 200 tài khoản, ta phải thực hiện tới `2,000,000 × 200 = 400,000,000` lượt tra bài theo người gửi mỗi giây. User theo dõi hàng chục nghìn tài khoản còn làm query riêng của họ đắt hơn. Đây là phép tính minh họa trong kịch bản sách, không phải dự báo cho mọi mạng xã hội.

Thay vì hỏi client liên tục, server có thể đẩy bài mới tới follower đang online. Ta cũng có thể tính sẵn timeline cho từng người: khi có bài đăng, tìm các follower rồi thêm bài vào timeline của họ như bỏ thư vào từng hộp thư. Khi user mở ứng dụng, server trả timeline đã chuẩn bị; client có thể đăng ký nhận stream các bài mới được thêm vào đó.

Đổi lại, hệ thống làm thêm việc mỗi lần có bài đăng vì timeline là dữ liệu dẫn xuất cần cập nhật. **Fan-out** là số lần giao việc downstream sinh ra từ một bài đăng ban đầu. Với 5.800 bài/giây và 200 follower trung bình, fan-out tạo khoảng `5,800 × 200 = 1,160,000` lần ghi timeline mỗi giây—vẫn thấp hơn rất nhiều lượt tra cứu ở cách polling. Khi có sự kiện làm tải tăng vọt, có thể xếp hàng các lần giao bài và để timeline cập nhật chậm hơn tạm thời, nếu sản phẩm chấp nhận độ trễ đó.

Hai kiểu lệch tải cần cách xử lý khác nhau. Nếu một user theo dõi rất nhiều tài khoản, timeline của họ có thể nhận bài với tốc độ cao; sách nêu rằng hệ thống có thể bỏ bớt một số lần ghi và chỉ hiển thị một mẫu bài, vì user khó đọc hết mọi bài. Ngược lại, khi một tài khoản nổi tiếng có hàng triệu follower đăng bài, bỏ bài đó không chấp nhận được. Một cách là lưu bài nổi tiếng riêng và ghép nó vào timeline lúc đọc, thay vì ghi bản sao vào hàng triệu timeline. Cách này giảm fan-out nhưng làm đường đọc phức tạp hơn và vẫn cần hạ tầng đáng kể.

## Throughput và response time trả lời hai câu hỏi khác nhau

**Throughput** là lượng công việc hệ thống hoàn tất trong một đơn vị thời gian: request/giây, byte/giây, bài đăng/giây. Nó giúp ước lượng tài nguyên cần để xử lý workload. **Response time** là thời gian từ lúc client phát request tới khi nhận kết quả; nó gần hơn với điều người dùng cảm nhận.

Khi tải thấp, server thường xử lý request sớm. Khi request đến gần giới hạn CPU, database connection hay worker, chúng phải đợi trong queue. Tăng throughput một chút gần ngưỡng có thể làm response time tăng mạnh vì queueing. Do đó “server xử lý được trung bình 10.000 request/giây” không nói người dùng sẽ nhận câu trả lời nhanh nếu hệ thống thường xuyên bị dồn lên sát 10.000.

Quá tải còn có thể tự khuếch đại. Request xếp hàng lâu khiến client timeout; client retry làm thêm request; lượng request cao làm queue dài hơn. Đây có thể thành retry storm hoặc metastable failure, trong đó hệ thống không tự phục hồi ngay cả khi tải ban đầu đã giảm. Exponential backoff có jitter, circuit breaker, token bucket, load shedding và backpressure là các cách kiểm soát vòng lặp này; mỗi cách phải gắn với retry safety và mục tiêu của request. Bài [giao tiếp giữa dịch vụ](/vi/notes/network/api-communication/) bàn sâu hơn về timeout, retry và kết quả chưa biết.

## Đo response time từ client và nhìn cả phần đuôi

**Response time** là tổng thời gian client chờ: nó bao gồm mọi độ trễ trên đường đi, không chỉ code của handler. **Service time** là khoảng service đang thực sự xử lý; **queueing delay** là lúc request chưa được xử lý vì đang chờ tài nguyên. Sách dùng **latency** như tên gọi chung cho khoảng request không được xử lý tích cực; **network latency** là thời gian request và response di chuyển qua mạng. Vì vậy client có thể thấy response chậm dù handler chỉ chạy vài mili giây, chẳng hạn request phải chờ CPU hoặc packet phải đợi được gửi.

Thời gian phản hồi thay đổi giữa các lần gọi vì context switch, mất packet, garbage collection, page fault hoặc một request chậm giữ worker lâu hơn request tiếp theo. Vì thế một con số trung bình không đủ. Nếu 99 request trả trong 20 ms nhưng 1 request mất 5 giây, mean và median kể hai câu chuyện khác nhau.

Sắp response time từ nhanh đến chậm:

- `p50` là median: một nửa request nhanh hơn, một nửa chậm hơn. Nếu `p50 = 200 ms`, khoảng một nửa request xong trước mốc đó và một nửa mất lâu hơn.
- `p95` là ngưỡng mà 95% request hoàn tất không chậm hơn. Chẳng hạn `p95 = 1,5 giây` nghĩa là trong 100 request, khoảng 95 xong trước 1,5 giây và 5 request còn lại mất ít nhất chừng đó thời gian.
- `p99` và `p99.9` làm lộ phần đuôi chậm mà người dùng có nhiều dữ liệu hoặc trải qua đường xử lý phức tạp có thể gặp.

Khi một trang cần gọi nhiều backend song song, nó vẫn phải đợi call chậm nhất. Figure 2-6 minh họa bảy backend trả lời trong khoảng 76–143 ms, trừ một call mất 487 ms; dù các call khác đã xong, request phía người dùng vẫn phải đợi call chậm. Một tỷ lệ nhỏ call chậm có thể khiến tỷ lệ request cuối cùng bị chậm tăng lên; đây là **tail-latency amplification**. Vì vậy cần xác định đường request thực sự cần bao nhiêu dependency và đo từ phía client, không chỉ nhìn thời gian CPU của từng service.

Nếu cần gom latency từ nhiều máy, không lấy trung bình các percentile rồi gọi đó là percentile toàn hệ thống. Percentile không cộng tuyến tính theo cách ấy. Histogram hoặc cấu trúc phân phối phù hợp cần được gộp rồi mới tính percentile. Với cửa sổ thời gian, cần nói rõ cửa sổ đó và workload được đưa vào.

## SLO và SLA là mục tiêu đo được, không phải lời hứa “nhanh”

**SLO** mô tả mục tiêu chất lượng mà service hướng tới, chẳng hạn percentile response time hoặc tỷ lệ request hợp lệ thành công trong khoảng thời gian xác định. **SLA** là thỏa thuận nêu điều gì xảy ra nếu mục tiêu trong hợp đồng không đạt, ví dụ quyền bồi hoàn. SLO và SLA liên quan nhưng không đồng nghĩa.

Latency ảnh hưởng trải nghiệm, nhưng chuyển từ “chậm hơn” sang “người dùng bỏ đi hoặc doanh thu giảm bao nhiêu” khó đo hơn ta tưởng. Sách đặt cạnh nhau vài nghiên cứu lịch sử có kết quả rất khác; tại thời điểm viết sách, dữ liệu mới hơn từ các công ty đó dường như không được công bố:

| Nghiên cứu được sách nhắc tới | Kết quả được báo cáo | Điều cần dè chừng |
| --- | --- | --- |
| Google, 2006 và Google, 2009 | Một báo cáo liên hệ thời gian tìm kiếm tăng từ 400 lên 900 ms với mức giảm traffic/doanh thu 20%; nghiên cứu sau ghi nhận số lần tìm kiếm mỗi ngày giảm khoảng 0,6% khi latency tăng 400 ms | Hai kết quả khác nhau cho thấy không thể lấy một tỷ lệ làm quy luật chung |
| Bing, 2009 | Tải trang chậm thêm hai giây đi cùng mức giảm doanh thu quảng cáo 4,3% | Kết quả gắn với sản phẩm và thiết kế nghiên cứu cụ thể |
| Akamai | Nghiên cứu được trích dẫn báo mức tăng 100 ms có thể đi cùng tỷ lệ chuyển đổi giảm tới 7% | Cùng nghiên cứu cho thấy trang tải rất nhanh cũng đi cùng chuyển đổi thấp; trang lỗi 404 tải nhanh và nghiên cứu không tách ảnh hưởng nội dung khỏi latency, nên quan hệ nhân quả chưa được chứng minh |
| Yahoo | Khi kiểm soát chất lượng kết quả tìm kiếm, nhóm nghiên cứu ghi nhận thêm 20–30% click khi kết quả nhanh hơn ít nhất 1,25 giây | Đây vẫn là kết quả trong bối cảnh sản phẩm và phép thử đó |

Các số liệu trên là ví dụ lịch sử trong sách, không phải dự báo hay mục tiêu cho sản phẩm của ta. Muốn biết latency có làm thay đổi hành vi nào, cần đo chính hành vi đó trong workload của sản phẩm và thiết kế phép thử tránh lẫn ảnh hưởng của nội dung, lỗi hay nhóm người dùng.

Các con số `p50 < 200 ms`, `p99 < 1 s` hay `99.9%` success trong sách là ví dụ về cách ghi mục tiêu, không phải giá trị chuẩn cho mọi ứng dụng. Một SLO hữu ích xác định mẫu số là request nào, loại trừ ra sao, đo ở phía nào, cửa sổ thời gian nào và có tính timeout/error vào response time không. Metric mới giúp ra quyết định khi nó gắn với trải nghiệm người dùng hoặc chi phí vận hành.

## Reliability là tiếp tục làm đúng khi có thứ hỏng

Một hệ thống đáng tin không chỉ “đang chạy”. Nó phải thực hiện đúng chức năng người dùng mong đợi, xử lý được cách dùng sai hoặc bất ngờ, đáp ứng hiệu năng dưới tải/dữ liệu dự kiến và kiểm soát truy cập trái phép. Những kỳ vọng đó cần được gắn với từng use case, không chỉ với uptime của một process.

### Fault là lỗi ở một bộ phận; failure là dịch vụ không đáp ứng yêu cầu

**Fault** xảy ra khi một thành phần hoạt động sai, chẳng hạn một ổ đĩa hỏng, một máy dừng hoặc dịch vụ bên ngoài mất kết nối. **Failure** xảy ra khi cả hệ thống không còn cung cấp dịch vụ mà người dùng cần, tức không đạt yêu cầu hoặc SLO. Cùng một sự kiện có thể được gọi là failure ở một tầng và fault ở tầng lớn hơn: ổ đĩa đơn lẻ đã hỏng; nếu hệ thống có bản sao còn dùng được thì đó mới là fault mà dịch vụ có thể chịu đựng.

### Fault tolerance luôn gắn với một fault model cụ thể

Hệ thống **fault-tolerant** tiếp tục cung cấp dịch vụ đã cam kết dù một nhóm fault xác định xảy ra. Nếu hỏng một thành phần làm cả hệ thống ngừng đáp ứng, thành phần đó là **single point of failure (SPOF)**. Vì vậy yêu cầu cần nêu rõ loại fault, số fault có thể xảy ra đồng thời, dữ liệu cần giữ lại và mức suy giảm nào người dùng chấp nhận được. “Chịu lỗi” không có nghĩa là chịu được mọi thứ: một hệ thống có thể chịu hỏng hai ổ đĩa hoặc một trong ba node, nhưng không thể hoạt động khi tất cả node cùng dừng.

Ví dụ timeline mạng xã hội giúp thấy yêu cầu cụ thể: nếu máy đang fan-out bài đăng bị dừng giữa chừng, máy khác phải tiếp quản mà không bỏ sót bài cần giao và không giao trùng. Sách gọi đây là bài toán *exactly-once semantics* và dành phần sau để phân tích sâu; chỉ thêm máy dự phòng chưa tự bảo đảm được kết quả đó.

Đôi khi cần chủ động tạo fault để kiểm tra đường phục hồi. **Fault injection** có thể dừng bất ngờ một process để xác nhận hệ thống xử lý đúng; **chaos engineering** dùng những thử nghiệm có phạm vi nhằm tăng độ tin cậy vào cơ chế chịu lỗi. Việc này quan trọng vì nhiều lỗi nghiêm trọng nằm ở xử lý lỗi chưa tốt. Thử nghiệm phải có ranh giới và cách bảo vệ người dùng. Có lỗi cần ngăn chặn thay vì tìm cách chịu đựng: sau khi kẻ tấn công lấy được dữ liệu nhạy cảm, sự kiện đó không thể hoàn tác như việc thay một máy hỏng.

## Hardware, software và con người tạo ra kiểu lỗi khác nhau

### Phần cứng hỏng thường xuyên hơn khi cụm đủ lớn

Ổ đĩa, nguồn điện, RAM, CPU, máy chủ và cả datacenter đều có thể hỏng. Các tỷ lệ dưới đây là số liệu ước tính mà ấn bản sách trích dẫn để giải thích hình dạng rủi ro, không phải cam kết về thiết bị mới hay dự báo cho một cụm cụ thể:

- Sách nêu khoảng **2–5% ổ đĩa từ hỏng mỗi năm**. Trong cụm 10.000 ổ, phép tính đó tương đương trung bình xấp xỉ một ổ hỏng mỗi ngày. Tỷ lệ có thể cải thiện theo thế hệ thiết bị, nhưng ở quy mô lớn lỗi vẫn xuất hiện thường xuyên.
- Với **SSD**, sách trích khoảng **0,5–1% thiết bị hỏng mỗi năm**. Một số lỗi bit nhỏ được tự sửa, nhưng lỗi không thể sửa được vẫn có thể xuất hiện xấp xỉ mỗi năm một lần trên một ổ, kể cả ổ còn mới; sách lưu ý tỷ lệ này cao hơn lỗi tương ứng của ổ đĩa từ.
- Nguồn, bộ điều khiển RAID, module nhớ và linh kiện khác cũng hỏng, dù ít thường xuyên hơn ổ đĩa trong thống kê được dẫn.
- Sách nêu khoảng **1 trên 1.000 máy** có một lõi CPU đôi khi tính sai, và lỗi không phải lúc nào cũng làm process sập: chương trình có thể trả về kết quả sai. RAM có thể bị lật bit do sự kiện ngẫu nhiên hoặc hỏng vật lý. Ngay cả khi dùng ECC, hơn 1% máy trong một năm vẫn gặp lỗi bộ nhớ không sửa được theo số liệu được trích; một số kiểu truy cập bệnh lý còn có thể làm bit đổi trạng thái với xác suất cao.
- Cúp điện hoặc cấu hình mạng sai có thể làm cả datacenter mất kết nối; cháy, lũ hay động đất có thể phá hủy nó. Sách còn nhắc tới bão Mặt Trời như một rủi ro hiếm có thể làm hư hại lưới điện và cáp mạng đường dài.

Với một hệ nhỏ, thay phần cứng hỏng có thể đã đủ. Trong cụm lớn, xác suất gặp lỗi khiến chúng trở thành một phần của vận hành bình thường, nên cần quyết định lỗi nào được tự phục hồi và lỗi nào cần người can thiệp.

Newman kể lại một rack máy ở Google có ổ đĩa được gắn bằng Velcro để có thể tháo và thay nhanh. Đây là giai thoại minh họa cách nghĩ “thành phần sẽ hỏng, hãy làm cho việc phục hồi bình thường và nhanh”; nó không phải hướng dẫn lắp phần cứng cho mọi hệ thống.

### Redundancy hiệu quả nhất khi lỗi độc lập

Một cách bảo vệ phần cứng là thêm **redundancy**: RAID trải dữ liệu qua nhiều ổ để một ổ hỏng không làm mất dữ liệu; máy chủ có thể dùng hai bộ nguồn, CPU thay nóng; datacenter có pin và máy phát điện dự phòng. Những cách này có thể giữ một máy hoạt động liên tục, nhưng chỉ giúp khi các thành phần dự phòng không cùng hỏng vì một nguyên nhân chung.

Lỗi có tương quan vẫn xảy ra: nhiều ổ có thể cùng chịu một vấn đề; cả rack hoặc datacenter có thể mất điện hay mất mạng. Hai bản sao đặt gần nhau không độc lập như hai bản sao ở các vùng địa lý tách biệt. **Availability zone** là cách nhà cung cấp cloud nhóm tài nguyên cùng vị trí vật lý; các máy cùng zone có khả năng cùng bị ảnh hưởng cao hơn máy ở zone khác. Vì vậy hệ thống phân tán có thể chịu mất cả máy, rack hoặc zone, đổi lại nó phải biết chuyển việc sang nơi khác và giữ đúng dữ liệu.

Nhiều node còn cho phép **rolling upgrade**: vá hệ điều hành bằng cách khởi động lại từng node trong khi các node còn lại tiếp tục phục vụ. Máy đơn thường phải lên lịch downtime để reboot. Đổi lại, nhóm phải vận hành topology nhiều node và chứng minh đường chuyển giao thật sự hoạt động.

### Lỗi phần mềm thường tương quan giữa các bản sao

Lỗi phần cứng thường tương đối độc lập: một ổ đĩa hỏng chưa chắc làm các ổ khác hỏng ngay. Lỗi phần mềm thường **tương quan mạnh hơn**, vì nhiều node chạy cùng code và cùng phiên bản. Chúng khó dự đoán hơn và thường gây nhiều system failure hơn lỗi phần cứng không tương quan. Thêm các bản sao y hệt không giúp nếu cùng một điều kiện kích hoạt bug trên tất cả chúng. Sách nêu một số dạng lỗi:

- Một bug có thể làm nhiều node hỏng cùng lúc. Ngày 30/06/2012, leap second kích hoạt lỗi liên quan kernel Linux khiến nhiều ứng dụng Java treo, ảnh hưởng nhiều dịch vụ Internet. Một số mẫu SSD cũng có firmware bug làm ổ đột ngột hỏng sau đúng 32.768 giờ hoạt động.
- Một process có thể dùng hết tài nguyên hữu hạn dùng chung: CPU, RAM, dung lượng đĩa, băng thông mạng hoặc thread. Ví dụ một request lớn làm process ngốn bộ nhớ tới khi bị hệ điều hành dừng, hoặc bug trong client library khiến số request cao hơn dự kiến.
- Dependency có thể chậm, không phản hồi hoặc trả dữ liệu hỏng. Tương tác giữa các hệ thống cũng có thể sinh ra hành vi mới mà khi test từng hệ thống riêng lẻ không thấy.
- **Cascading failure** xảy ra khi một thành phần gặp vấn đề, thành phần gọi nó bị quá tải và chậm theo, rồi làm thành phần tiếp theo hỏng.

Các lỗi có thể nằm im lâu cho tới khi một tổ hợp điều kiện hiếm xuất hiện. Khi đó ta phát hiện hệ thống dựa vào một giả định về môi trường vốn thường đúng nhưng không còn đúng nữa. Không có một biện pháp duy nhất sửa được lỗi có tính hệ thống. Sách khuyến nghị xem kỹ giả định và tương tác, test kỹ, cô lập process, cho phép process lỗi rồi khởi động lại, tránh feedback loop như retry storm, và đo, giám sát, phân tích hành vi production.

### Con người và cách tổ chức vận hành là một phần của độ tin cậy

Con người thiết kế phần mềm và vận hành hệ thống. Khả năng thích nghi giúp họ xử lý tình huống mới, nhưng thao tác khó dự đoán cũng có thể gây lỗi dù ý định tốt. Một nghiên cứu về dịch vụ Internet lớn được sách trích dẫn cho thấy thay đổi cấu hình do người vận hành là nguyên nhân outage hàng đầu; lỗi phần cứng và mạng chỉ góp mặt trong 10–25% trường hợp được nghiên cứu. Đây là kết quả của nghiên cứu đó, không phải tỷ lệ áp dụng cho mọi đội.

Gọi incident là “lỗi con người” rồi đòi mọi người cẩn thận hơn bỏ qua hệ thống kỹ thuật–xã hội mà họ đang làm việc trong đó. Test thường xuyên—kể cả property testing trên nhiều input ngẫu nhiên—cùng rollback nhanh, rollout dần, monitoring rõ, công cụ observability và giao diện khuyến khích thao tác đúng đều giúp hạn chế hậu quả. Các biện pháp này cần thời gian và tiền; tổ chức thường ưu tiên tính năng tạo doanh thu. Nếu một lỗi có thể ngăn được xảy ra, đổ lỗi cho người cuối cùng đã chạm nút không giải quyết việc tổ chức đã thiếu đầu tư ở đâu.

**Blameless postmortem** khuyến khích người liên quan kể đủ điều đã xảy ra mà không sợ bị phạt. Nhờ đó nhóm có thể tìm ra quy trình, công cụ, ưu tiên, khuyến khích hay điều kiện vận hành cần thay đổi. Cần tránh cả lời giải đơn giản kiểu “Bob phải cẩn thận hơn” lẫn phản ứng cực đoan “viết lại backend bằng Haskell”; mục tiêu là hiểu cách hệ thống và tổ chức thực sự vận hành rồi cải thiện dựa trên bằng chứng.

### Reliability có thể bảo vệ tài sản và quyền lợi của người dùng

Lỗi trong ứng dụng doanh nghiệp có thể làm mất năng suất hoặc tạo rủi ro pháp lý; outage của thương mại điện tử làm mất doanh thu và uy tín. Với nhiều sản phẩm, outage vài phút hoặc vài giờ có thể chấp nhận được, trong khi mất hay làm hỏng dữ liệu vĩnh viễn là thảm họa. Nếu ứng dụng ảnh bị hỏng cơ sở dữ liệu, người dùng có khôi phục được ảnh gia đình từ backup không?

Sách dùng vụ bê bối **Post Office Horizon** ở Anh làm ví dụ về hậu quả xã hội: từ 1999 đến 2019, hàng trăm người quản lý chi nhánh bị kết tội trộm cắp hoặc gian lận vì phần mềm kế toán báo thiếu tiền; sau đó nhiều kết án bị đảo ngược khi lỗi phần mềm được làm rõ. Tác giả liên hệ thảm kịch này với giả định trong luật Anh rằng máy tính hoạt động đúng và bằng chứng do máy tạo ra đáng tin cậy nếu không có bằng chứng ngược lại. Kỹ sư phần mềm biết hệ thống luôn có thể có bug, nhưng hiểu điều đó không bù lại tổn hại cho người bị kết án oan, mất tự do hoặc phá sản. Vì vậy phần mềm có ảnh hưởng đến công việc, tiền bạc hay quyền lợi không thể được coi là đúng chỉ vì nó đã in ra một con số.

Đôi khi ta chủ động chấp nhận reliability thấp hơn để giảm chi phí phát triển, chẳng hạn prototype kiểm tra một thị trường chưa chắc tồn tại. Quyết định đó có thể hợp lý nếu nói rõ phần nào đang được giản lược, hậu quả nào có thể xảy ra và điều gì sẽ phải được nâng lên trước khi sản phẩm dùng thật.

## Scalability là khả năng đáp ứng một kiểu tăng trưởng cụ thể

Scalability mô tả khả năng hệ thống đối phó với tải tăng. Một hệ đang ổn vẫn có thể suy giảm khi số user đồng thời tăng từ 10.000 lên 100.000, từ một triệu lên mười triệu, hoặc khi phải xử lý nhiều dữ liệu hơn. Vì vậy “X có scale không?” là câu hỏi thiếu điều kiện. Cần chỉ ra kiểu tăng trưởng cụ thể, lựa chọn khi tải tăng, lượng tài nguyên cần thêm và thời điểm kiến trúc hiện tại chạm giới hạn theo dự báo.

Không phải sản phẩm nào cũng nên chuẩn bị ngay cho quy mô rất lớn. Sản phẩm mới ít user thường cần giữ code đơn giản và linh hoạt để đổi tính năng khi học thêm về nhu cầu khách hàng. Tối ưu cho mức tải giả định có thể lãng phí công sức; tệ hơn, nó có thể khóa đội vào một cấu trúc khó sửa trước khi biết hướng tăng trưởng. Khi sản phẩm được dùng nhiều hơn, số liệu vận hành sẽ cho thấy bottleneck nào thực sự đáng giải quyết.

Khi dữ liệu vận hành cho thấy bottleneck, ta có thể cân nhắc nhiều cách:

- **Scale up / vertical scaling:** chuyển sang máy mạnh hơn với nhiều CPU, RAM, disk. Tốc độ mỗi CPU core không còn tăng đáng kể, nên thường ta mua thêm core thay vì chờ một core nhanh gấp đôi. Cách này đơn giản khi workload nằm gọn trên một node, nhưng máy có gấp đôi phần cứng thường đắt hơn gấp đôi và bottleneck khiến nó xử lý ít hơn gấp đôi tải.
- **Shared-memory:** nhiều process hoặc thread trên cùng máy dùng chung RAM; các thread của một process có thể cùng truy cập vùng nhớ đó. Ta tránh giao tiếp mạng giữa node, nhưng phải chia bus, lock và tài nguyên nội bộ; chi phí cũng tăng nhanh hơn tuyến tính khi chuyển sang máy lớn.
- **Shared-disk:** nhiều máy có CPU/RAM riêng cùng truy cập dãy disk qua mạng nhanh, thường dùng NAS/SAN. Đây là kiểu từng dùng cho một số data warehouse; contention và coordination/locking có thể giới hạn scale.
- **Shared-nothing / scale out:** mỗi node có CPU, RAM và disk riêng; node phối hợp bằng phần mềm qua mạng thông thường. Cách này có tiềm năng scale gần tuyến tính, cho phép chọn phần cứng có giá/hiệu năng tốt, thêm hoặc bớt tài nguyên theo tải và tăng khả năng chịu lỗi bằng cách phân bố qua nhiều datacenter hoặc region. Đổi lại, nó thường cần **sharding** rõ ràng và phải xử lý độ phức tạp của hệ phân tán.

Database cloud tách compute và storage qua một storage service chuyên biệt có điểm giống shared-disk, nhưng không nhất thiết cung cấp filesystem hay block device như NAS/SAN. API chuyên dụng cho nhu cầu của database tránh một số giới hạn scale của hệ shared-disk truyền thống; giao diện và cơ chế lưu trữ quyết định cách nó hoạt động, không phải cái tên.

## Thiết kế để tăng trưởng mà không tự tạo phức tạp

Không có “sốt thần kỳ” để scale mọi workload. 100.000 request/giây, mỗi request 1 KB khác xa ba request mỗi phút nhưng mỗi request 2 GB, dù cả hai đều truyền khoảng 100 MB/giây. Kiểu truy cập, độ trễ cho phép, state, burst và phân bố dữ liệu mới quyết định đâu là nút thắt. Một kiến trúc hợp với mức tải hiện tại thường không tự nhiên chịu được tải gấp mười lần.

Một nguyên tắc hữu ích là chia thành những phần có thể làm việc tương đối độc lập, nhưng tìm ranh giới giữa phần nên đi cùng nhau và phần nên tách ra không hề dễ. Đây là nền tảng của microservice, sharding, stream processing và shared-nothing. Các thành phần nhỏ chỉ hữu ích khi mỗi phần có thể vận hành độc lập mà không làm luồng dữ liệu hoặc trách nhiệm trở nên khó hiểu hơn.

Ở dịch vụ tăng trưởng nhanh, có thể phải nghĩ lại kiến trúc sau mỗi bậc tăng tải gấp mười. Thường không đáng lên kế hoạch xa hơn một bậc nữa, vì nhu cầu sản phẩm cũng đổi theo thời gian. Nếu một database trên một máy đủ dùng, thường nên chọn giải pháp đó thay vì dựng cụm phân tán phức tạp. Autoscaling có ích khi demand khó dự đoán; với workload đều và dễ dự báo, lịch scale có kiểm soát đôi khi ít bất ngờ hơn. Một hệ năm service đơn giản hơn một hệ năm mươi service; kiến trúc thực tế thường phối hợp nhiều cách thay vì ép mọi thứ vào một mô hình.

## Maintainability gồm vận hành được, hiểu được và đổi được

Software không mòn như một chi tiết cơ khí, nhưng môi trường chạy, dependency và yêu cầu sản phẩm liên tục thay đổi; bug cũng cần được sửa. **Phần lớn chi phí phần mềm thường đến sau lần phát triển đầu**: sửa lỗi, giữ hệ thống vận hành, điều tra incident, thích nghi nền tảng, thêm use case, trả technical debt và phát triển tính năng.

Một hệ có giá trị đủ lâu sẽ thành hệ thống cũ cần người khác tiếp quản. Nó có thể dùng công nghệ ít kỹ sư còn biết, như mainframe hoặc COBOL; kiến thức nội bộ về lý do chọn thiết kế có thể mất khi người cũ rời đi. Việc sửa lỗi do người trước để lại là chuyện thường. Vì máy tính gắn với tổ chức con người mà chúng phục vụ, bảo trì cũng là vấn đề về người và cách tổ chức, không chỉ là công cụ kỹ thuật.

### Operability giúp đội vận hành hiểu và kiểm soát hệ thống

**Operability** là giúp tổ chức giữ hệ thống chạy ổn. Kỷ luật vận hành và quy trình của con người quan trọng không kém tool; người vận hành giỏi đôi khi xử lý được giới hạn của phần mềm chưa hoàn chỉnh, còn phần mềm tốt vẫn không thể chạy đáng tin trong một tổ chức vận hành kém.

Ở hệ có hàng nghìn máy, tự động hóa bảo trì là điều thiết yếu. Nhưng automation có hai mặt: luôn còn tình huống hiếm cần con người can thiệp, và đó thường là những ca phức tạp nhất. Càng tự động hóa nhiều, đội vận hành càng cần kỹ năng để xử lý những việc máy không hiểu. Một hệ automation bị lỗi có khi khó điều tra hơn hệ thống yêu cầu một số thao tác tay; vì vậy mức tự động hóa phù hợp tùy ứng dụng và tổ chức.

Vận hành tốt giúp việc lặp lại trở nên dễ dàng để đội ngũ dành thời gian cho công việc có giá trị hơn. Một data system nên cho phép:

- Monitoring theo dõi metric quan trọng; observability giúp hiểu hành vi lúc chạy.
- Tắt một máy để bảo trì mà không phải dừng cả hệ thống.
- Tài liệu rõ và mô hình vận hành dễ dự đoán: “làm X thì Y sẽ xảy ra”.
- Mặc định tốt nhưng vẫn cho admin quyền override khi cần.
- Tự hồi phục ở nơi phù hợp, đồng thời cho người vận hành kiểm soát state khi cần.
- Hành vi ổn định, hạn chế bất ngờ.

### Simplicity làm giảm chi phí hiểu và sửa phần mềm

Dự án nhỏ có thể rất gọn; khi lớn lên, chúng dễ thành một “mớ bùn” khó hiểu. Độ phức tạp làm chậm mọi người bảo trì, đội ngân sách và tiến độ, đồng thời tăng nguy cơ bug khi sửa vì hidden assumption, tác dụng phụ và tương tác bất ngờ khó nhận ra. Giảm complexity giúp hệ dễ reasoning hơn, nhưng không có thước đo khách quan duy nhất cho simplicity: một implementation phức tạp có thể có interface đơn giản, còn implementation nhỏ lại có thể phơi nhiều chi tiết nội bộ ra cho người dùng.

Có thể tách complexity thành hai loại: **essential** vốn nằm trong bài toán; **accidental** phát sinh vì giới hạn của tooling. Cách chia này cũng không cố định—tooling đổi thì ranh giới có thể dịch chuyển. Một abstraction tốt giấu phần implementation không cần thiết sau một giao diện dễ hiểu, có thể tái sử dụng và làm tăng chất lượng cho nhiều ứng dụng. Abstraction kém chỉ che state mà không giảm điều người đọc phải đoán.

Ngôn ngữ cấp cao giấu machine code, CPU register và system call. SQL giấu cấu trúc trên disk và trong memory, request đồng thời từ client khác, cùng những bất nhất có thể xuất hiện sau crash. Design pattern và domain-driven design tạo abstraction phù hợp cho application; DDIA chủ yếu bàn abstraction dùng chung như transaction, index và event log, trên đó ta có thể xây ứng dụng theo DDD.

### Evolvability giúp hệ thống đổi được khi yêu cầu thay đổi

Yêu cầu hiếm khi đứng yên: nhóm biết thêm dữ kiện, use case mới xuất hiện, ưu tiên kinh doanh đổi, user xin tính năng, nền tảng được thay thế, luật/quy định đổi hoặc quy mô buộc phải sửa kiến trúc. Agile cung cấp cách làm tổ chức để thích nghi; TDD và refactoring là các kỹ thuật hỗ trợ khi code thường xuyên thay đổi. DDIA tập trung vào việc giúp một hệ gồm nhiều ứng dụng hoặc service thay đổi linh hoạt.

**Evolvability** là mức dễ sửa data system để đáp ứng yêu cầu mới; nó liên quan chặt với simplicity và abstraction. Hệ đơn giản, coupling thấp thường dễ đổi hơn hệ phức tạp, dính chặt. Một rủi ro lớn là **irreversibility**: nếu migration sang database mới lỗi mà không thể quay lại database cũ, hậu quả nặng hơn nhiều so với thay đổi có đường rollback. Giảm tính không thể đảo ngược giúp nhóm giữ lựa chọn và thử nghiệm an toàn hơn.

## Theo một lần mở bán vé từ yêu cầu đến kiến trúc

Giả sử sản phẩm mở bán vé cho một sự kiện. Đây là các yêu cầu được đưa ra cho ví dụ, không phải con số hay kết luận của sách:

- Người mua có thể chọn chỗ, tạo reservation, thanh toán và nhận kết quả.
- Một chỗ không được bán thành công cho hai người.
- Tải đến theo burst lúc mở bán; kích thước đỉnh, tỷ lệ đọc/ghi và phân bố user phải được lấy từ dữ liệu thử nghiệm hoặc dự báo có căn cứ trước khi chọn dung lượng.
- Người mua cần biết rõ trạng thái cuối; chỉ báo “đã nhận request” không được trình bày như “đã có vé”.

Ta đi theo thứ tự sau:

1. **Định nghĩa invariant:** chỗ chỉ có một reservation hợp lệ; payment và trạng thái vé phải liên hệ được bằng request identity. Đây là correctness requirement, không chỉ là mục tiêu tốc độ.
2. **Định nghĩa workload:** đo tốc độ mở trang, xem ghế, giữ chỗ, thanh toán, retry và độ lệch giữa sự kiện phổ biến với sự kiện ít người xem. Trung bình không thay thế được peak.
3. **Định nghĩa trải nghiệm:** đặt ngưỡng response time ở phía client, tách thời gian chờ reservation khỏi email/xác nhận phụ, và chọn percentile phù hợp. Không tự lấy một con số từ ví dụ hệ thống khác.
4. **Chọn ranh giới dữ liệu:** database sở hữu trạng thái reservation là system of record. Cache có thể trả sơ đồ ghế nhanh, nhưng cần nói rõ dữ liệu đó có thể cũ và không được dùng một mình để khẳng định ghế còn trống.
5. **Tách phần có thể chạy sau:** nếu người mua chấp nhận trạng thái “đang xử lý”, gửi email, cập nhật báo cáo hay một số bước hậu xử lý có thể chạy bất đồng bộ. Việc giữ một chỗ vẫn phải có một quy tắc xác định ai sở hữu chỗ đó.
6. **Chọn quy mô vừa đủ:** bắt đầu từ số thành phần ít nhất có thể đáp ứng load test, fault model và năng lực vận hành. Chỉ tách service hoặc phân tán dữ liệu khi có nhu cầu độc lập về throughput, độ trễ, ownership hay lỗi.
7. **Xác định cách suy giảm:** khi payment provider chậm hoặc quá tải, không để retry không giới hạn tạo thêm tải. Trả trạng thái có nghĩa, giữ request identity để tra cứu và tránh phát vé từ kết quả chưa xác nhận.

Đầu ra của bài thiết kế ban đầu không phải sơ đồ thật nhiều hộp. Nó là một bộ giả định và mục tiêu mà nhóm có thể đo, một system of record rõ ràng, và những quyết định có lý do để thay đổi sau này.

## Nếu thời gian phản hồi thay đổi, quyết định đồng bộ cũng đổi

**Điều kiện ban đầu:** sản phẩm yêu cầu người mua nhận kết quả cuối của việc giữ chỗ ngay trong request. Luồng giữ chỗ phải chờ nơi có thẩm quyền quyết định trạng thái ghế; trả lời từ cache không đủ nếu nó có thể cũ. API cần thời hạn chờ rõ, nhưng timeout không tự chứng minh reservation đã rollback—client có thể chưa nhận response dù server đã hoàn tất. Cần tra cứu bằng request ID hoặc cơ chế idempotency.

**Thay đổi một điều kiện:** sản phẩm chấp nhận trả ngay `đã nhận yêu cầu`, còn kết quả cuối có thể đến sau. Khi đó ta có thể đưa một số bước vào hàng đợi để làm phẳng burst, rồi gửi trạng thái sau. Client cần nhận operation ID, biết cách hỏi kết quả và phân biệt “đang xử lý”, “đã có vé” với “không thành công”. Việc trì hoãn response không làm invariant giữ chỗ biến mất; nó chỉ đổi trải nghiệm và vị trí của công việc trong luồng.

Vì vậy, mục tiêu latency không đơn giản là “càng thấp càng tốt”. Nó quyết định bước nào phải chờ trong request, điều gì được phép chạy sau, và kết quả nào cần được bảo đảm trước khi trả lời người dùng.

## Tự kiểm tra quyết định

Chương này nối bốn thuộc tính chất lượng vào cùng một quyết định: đo performance theo response time và percentile; mô tả load trước khi tính scalability; định rõ fault mà hệ thống phải chịu để đạt reliability; rồi giữ cho phần mềm có thể vận hành, hiểu và thay đổi. Không có một kiến trúc đúng cho mọi workload—các building block quen thuộc giúp nhóm chọn giải pháp phù hợp rồi sửa khi bằng chứng mới xuất hiện.

- Báo cáo quét vài năm dữ liệu đang làm chậm thao tác mua hàng. Đây là dấu hiệu nên xem workload OLTP/OLAP và khả năng tách hệ phân tích, không phải lập tức thêm CPU mà chưa đo.
- Một handler quên dữ liệu sau khi trả HTTP response. Điều đó có làm mất đơn đã lưu không? Không, nếu state cần giữ đã được ghi ở client hoặc hạ tầng dữ liệu phía server; stateless chỉ mô tả cách handler xử lý request.
- Một hệ thống có nhiều dữ liệu nhưng phần khó nhất là chia phép tính khổng lồ cho nhiều máy. Chỉ vì có nhiều dữ liệu đã đủ gọi nó data-intensive chưa? Chưa; cần nhìn thách thức chính của thiết kế.
- Cache ghế trống trả về ghế đã có reservation. Bản nào là system of record và luồng ghi nào phải quyết định quyền sở hữu?
- Một request bị timeout sau khi gửi payment. Client có biết payment chưa chạy không? Không, trừ khi contract cho phép xác định; retry cần request identity/idempotency.
- Mọi node có cùng bug làm hỏng cùng loại request. Thêm replica giống hệt có tạo fault independence không? Không.
- Một service mới giúp nhóm khác triển khai độc lập nhưng thêm 3 hop mạng và database riêng. Cần cân nhắc lợi ích ownership với latency, consistency và công việc vận hành.
- Đổi database có thể quay lại bản cũ hay không? Nếu không, migration là hành động khó đảo ngược và cần kế hoạch bảo vệ dữ liệu trước khi chạy.

## Nguồn sách và phạm vi

Đã đọc toàn bộ thân Chương 1, *Designing Data-Intensive Applications, 2nd Edition*, physical PDF pp.25–55; p.56 trống. Đã đọc toàn bộ Chương 2 pp.57–80 và các trang tham khảo pp.81–88. Đã xem Figure 1-1, Figure 1-2, Table 1-1, Table 1-2, Figure 2-1 đến Figure 2-6. Các ví dụ, số liệu và tên sản phẩm được diễn giải lại trong bối cảnh của bài; số liệu Twitter là phép tính minh họa của sách. Bài tập trung vào workload và thuộc tính chất lượng; chi tiết implementation của database, transaction, replication, sharding, protocol và stream processing được chuyển tới các bài chuyên sâu tương ứng.

Các phần pháp lý được giữ ở mức đặt yêu cầu kiến trúc, không kết luận một thiết kế cụ thể tuân thủ luật. Đã đối chiếu nội dung privacy với văn bản chính thức; phạm vi áp dụng phụ thuộc tình huống thực tế.

## Tài liệu đối chiếu

- *Designing Data-Intensive Applications, 2nd Edition*, Chương 1 “Trade-Offs in Data Systems Architecture”, PDF pp.25–55; Chương 2 “Defining Nonfunctional Requirements”, PDF pp.57–80; references pp.81–88.
- Sam Newman, *Building Microservices*, Chương 11, “Microservices at Scale”, PDF vật lý pp.225–227: giả định thành phần có thể hỏng, đặt mục tiêu chất lượng theo từng dịch vụ, và đo chúng trong test lẫn production.
- [GDPR, Regulation (EU) 2016/679](https://eur-lex.europa.eu/eli/reg/2016/679/)
- [EU Artificial Intelligence Act, Regulation (EU) 2024/1689 (văn bản hợp nhất đến 27/7/2026)](https://eur-lex.europa.eu/eli/reg/2024/1689/2026-07-27/eng)
- [Quy định thi hành California Consumer Privacy Act (có hiệu lực từ 1/1/2026)](https://cppa.ca.gov/regulations/pdf/ccpa_statute_eff_20260101.pdf)
- Đọc tiếp: [Giao tiếp giữa dịch vụ: HTTP API, RPC và lỗi mạng](/vi/notes/network/api-communication/), [ACID: transaction bảo vệ dữ liệu đến đâu?](/vi/notes/database/acid/).

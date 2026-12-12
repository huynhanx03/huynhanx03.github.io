---
title: "Tách database từng bước: quyền sở hữu, đồng bộ và migration an toàn"
category: "System Design"
tags: ["system-design", "database", "data-migration", "microservices", "transactions"]
description: "Hiểu vì sao database dùng chung cản trở ranh giới service, chọn cách tách schema và dữ liệu, rồi backfill, đồng bộ, cutover và đối soát mà không tạo hai nguồn sự thật ngoài ý muốn."
updated: 2026-11-24
translationKey: "system-design/database-decomposition-and-data-migration"
draft: false
---

Một nhóm vừa tách Billing thành service nhưng vẫn để service mới đọc và ghi các bảng trong database cũ. Nhìn trên sơ đồ, process đã riêng; khi muốn đổi cột `Invoice.Status`, nhóm vẫn phải dò xem ứng dụng nào đang đọc nó, ai đang cập nhật trạng thái, và query nào đang join sang bảng khác. Ranh giới process đã đổi nhưng quyền sở hữu dữ liệu thì chưa.

Bài này đi từ việc nhận ra coupling trong database đến cách chuyển quyền sở hữu mà vẫn giữ hệ thống chạy. Ta sẽ phân biệt schema logic với database engine, cân nhắc các cách tạo một giao diện quanh dữ liệu cũ, rồi đi qua backfill, đồng bộ thay đổi, cutover và rollback. Trọng tâm không phải “mỗi service phải có một máy database”, mà là biết dữ liệu nào thuộc về ai và những bảo đảm nào ta đang đánh đổi.

Nếu cần nền về ACID và transaction đơn lẻ, đọc [ACID và giới hạn của transaction](/vi/notes/database/acid/). Bài [sở hữu dữ liệu giữa các service](/vi/notes/system-design/service-data-ownership-and-shared-databases/) giới thiệu ranh giới và coupling của shared database; bài [Strangler, facade và anti-corruption layer](/vi/notes/system-design/strangler-facades-and-anti-corruption-layers/) đào sâu cách chuyển dần hành vi và traffic. Ở đây ta tập trung vào dữ liệu đi cùng lần chuyển đó.

## 1. Tách service chưa đồng nghĩa đã tách quyền sở hữu dữ liệu

Một service không chỉ là một process có endpoint. Nó nên kiểm soát cả hành vi hợp lệ lẫn trạng thái mà hành vi đó thay đổi. Nếu `BillingService` chạy riêng nhưng ứng dụng khác vẫn cập nhật trực tiếp `Invoice.Status`, luật chuyển trạng thái vẫn nằm rải rác. Ta đã tách nơi chạy code nhưng chưa tạo được nơi duy nhất chịu trách nhiệm giữ invariant.

Vì vậy, migration dữ liệu thường là phần quyết định một ranh giới có thật hay chỉ là một lớp vỏ mới. Service có thể tạm dùng database cũ để chuyển từng bước, nhưng phải nói rõ dữ liệu nào còn do monolith quản lý, dữ liệu nào đang được sao chép, và khi nào service mới trở thành nguồn chuẩn.

## 2. Database dùng chung tạo coupling khó nhìn thấy

Nhiều ứng dụng cùng truy cập một database có thể cùng phụ thuộc vào tên bảng, kiểu cột, khóa, stored procedure và cách dữ liệu được diễn giải. Nếu một client bên ngoài sửa schema, đội sở hữu database có thể không biết client nào bị ảnh hưởng. Càng khó hơn khi nhiều ứng dụng dùng chung một tài khoản đăng nhập: log chỉ cho thấy một tài khoản, không cho biết caller nào đã đọc hay ghi dữ liệu.

Coupling còn nằm ở hành vi. Nếu ba service cùng cập nhật `Order`, chúng có thể áp dụng ba cách khác nhau cho cùng một state transition. Business rule bị phân tán nên không còn một nơi rõ ràng quản lý state machine. Khi một nhóm sửa rule, họ phải tìm và phối hợp với tất cả chỗ đang ghi.

Một schema chung cũng có thể làm lộ quá nhiều dữ liệu. View, quyền database riêng cho từng client, hoặc một API có thể giới hạn phần được phép thấy; nhưng chúng không tự động gom business behavior về một owner.

## 3. Khi nào truy cập database chung có thể chấp nhận được?

Mục tiêu dài hạn thường là để mỗi capability kiểm soát dữ liệu của mình. Sách chỉ xem việc nhiều service cùng truy cập trực tiếp một database là phù hợp trong hai trường hợp:

1. Dữ liệu tham chiếu tĩnh, chỉ đọc, ổn định và thường do một tác vụ quản trị cập nhật, như mã tiền tệ hoặc mã bưu chính.
2. Database được thiết kế và quản lý có chủ đích như một endpoint cho nhiều consumer, chẳng hạn schema chỉ đọc dành cho báo cáo.

Trong trường hợp thứ hai, schema, quyền truy cập, version và lịch cập nhật đều là một phần của contract; cần có owner chịu trách nhiệm như với một API. Đây không phải lý do để cho nhiều service cùng ghi tùy ý vào dữ liệu nghiệp vụ.

Với hệ thống cũ, tách schema vẫn là hướng nên ưu tiên nhưng có thể chưa khả thi nếu mất quá nhiều thời gian hoặc chạm vào vùng nhạy cảm. Khi đó, view hoặc database-wrapping service có thể là bậc chuyển tiếp để ngăn coupling tăng thêm và mở đường cho lần tách sau. Hãy ghi rõ điều kiện rời khỏi giải pháp tạm; nếu mỗi consumer mới lại được nối trực tiếp vào schema, chi phí tách sẽ tiếp tục tăng.

## 4. “Database” có thể là schema logic hoặc engine vật lý

Trong cuộc trao đổi, từ *database* có thể chỉ một nhóm bảng được cách ly logic, hoặc cả database engine đang chạy. Một engine quan hệ có thể host nhiều schema; hai schema riêng giúp giới hạn quyền và giảm việc vô tình dùng chung bảng, nhưng chúng vẫn chịu chung engine, dung lượng, lịch bảo trì và có thể chung điểm lỗi.

Tách logic và tách vật lý phục vụ hai mục tiêu khác nhau. Tách logic giúp mỗi nhóm thay đổi cấu trúc trong phạm vi rõ hơn. Tách engine có thể giảm tranh chấp tài nguyên và cô lập lỗi, nhưng kéo theo thêm chi phí vận hành, dự phòng và nâng cấp. Không cần tạo một cluster riêng chỉ để chứng minh rằng hai nhóm có ranh giới.

Một số dịch vụ database không có khái niệm schema giống hệ quan hệ. Có thể phải dựa vào bảng, namespace hoặc quyền truy cập theo role. Hãy định nghĩa “cách ly” theo khả năng thật của engine đang dùng.

## 5. View có thể giữ hợp đồng cũ trong khi schema bên dưới đổi

Nếu ứng dụng cũ cần tiếp tục đọc một cấu trúc đã trở thành hợp đồng, ta có thể giữ một schema hoặc view tương thích làm lớp trình bày. Client vẫn thấy các cột quen thuộc; đội sở hữu nguồn dữ liệu có thể đổi cấu trúc bên dưới miễn view tiếp tục đáp ứng hợp đồng đã hứa.

Ví dụ trong sách đến từ một hệ thống định giá sản phẩm tín dụng phái sinh của một ngân hàng đầu tư. Nhóm cần tăng thông lượng ghi để nhà giao dịch nhận phản hồi nhanh hơn; phân tích cho thấy ghi vào database là nút thắt và việc tổ chức lại schema có thể cải thiện hiệu năng. Nhưng nhóm chỉ ước tính có hơn 20 ứng dụng bên ngoài đang đọc database; một số còn có quyền ghi. Chúng dùng chung username và password nên nhóm không biết chính xác ứng dụng nào đang truy cập. Ước tính này dựa trên phân tích lưu lượng mạng — tác giả cảnh báo rằng nếu phải dùng cách đó mới tìm ra consumer của database thì khả năng quan sát đã có vấn đề.

Hãy cấp thông tin đăng nhập riêng cho từng ứng dụng. Nếu tất cả cùng dùng một username và password, ta khó thu hồi đúng quyền, khó biết ứng dụng nào đang gọi, và khó đổi thông tin đăng nhập mà không làm hỏng những ứng dụng khác.

Quản lý nhiều bộ thông tin đăng nhập có thể vất vả, nhất là khi mỗi service cần nhiều credential. Tác giả gợi ý dùng kho bí mật chuyên dụng; ông nêu HashiCorp Vault như một ví dụ có thể cấp credential database riêng cho từng actor, giới hạn phạm vi và thời hạn sử dụng.

Nhóm vẫn chưa biết chính xác những hệ thống nào đang dùng chung tài khoản. Họ liên hệ các bên rồi cuối cùng vô hiệu hóa tài khoản đó, chờ người dùng báo lỗi để lần ra consumer. Tác giả nói rõ đây không phải cách tốt; nó chỉ “mostly” thành công. Sau đó nhóm phát hiện phần lớn ứng dụng bên ngoài không còn được bảo trì, nên không thể trông chờ chúng đổi theo schema mới. Schema cũ vì thế đã trở thành một hợp đồng công khai khó thay đổi.

Để giữ đường đọc, nhóm trước hết xử lý các hệ thống bên ngoài đang ghi dữ liệu; trong ca này, việc đó tương đối dễ. Với consumer chỉ đọc, họ tạo một schema riêng gồm các view giữ hình dạng cũ rồi chuyển client sang đó. Schema nội bộ có thể đổi miễn các view còn giữ hợp đồng; đổi lại, nhóm phải duy trì nhiều view và stored procedure. Chú thích thứ hai kể theo lời đồn rằng một consumer là mạng nơ-ron Python không ai hiểu nhưng “just worked” — consumer ẩn có thể sống lâu hơn cả người viết nó.

View cũng có thể chỉ chiếu một phần dữ liệu. Trong ví dụ Loyalty, service chỉ cần ánh xạ `CustomerId` với số thẻ Loyalty; view không đưa địa chỉ, mật khẩu hay các bảng nội bộ khác của khách hàng ra ngoài. Cách chiếu này vừa giữ contract nhỏ, vừa giới hạn thông tin được chia sẻ.

## 6. View có giới hạn; ai sở hữu nó cũng phải rõ

View thường được tính từ một truy vấn nên phần lớn chỉ đọc; một số database quan hệ và NoSQL trưởng thành có hỗ trợ view, nhưng không phải engine nào cũng có tính năng này. Có trường hợp schema nguồn và view phải nằm trên cùng engine. Khi đó, dù consumer chỉ thấy view, hai vùng vẫn có thể cùng gặp sự cố vật lý và tạo một điểm lỗi chung.

`Materialized view` (view vật hóa) lưu sẵn kết quả đã tính. Vì lần đọc không cần chạy lại truy vấn trên schema nguồn nên nó có thể cải thiện hiệu năng, nhưng phải được làm mới định kỳ hoặc theo cơ chế đã chọn. Consumer có thể đọc một tập dữ liệu cũ trong khoảng giữa hai lần cập nhật; vì vậy, hợp đồng cần nói rõ dữ liệu có thể trễ bao lâu.

Thay đổi schema nguồn có thể làm view hỏng hoặc khiến ngữ nghĩa cũ không còn đúng. Vì vậy, view đã công bố nên được xem như một interface: đội sở hữu schema nguồn chịu trách nhiệm duy trì, version và thông báo thay đổi. Nếu consumer cần ghi dữ liệu, xử lý state transition hoặc dùng một projection phức tạp, một view đơn giản không còn đủ.

Dùng view như cầu tạm khi chưa thể tách schema có thể hợp lý. Đừng nhầm việc view làm client bớt thấy bảng với việc dữ liệu đã có owner độc lập.

## 7. Database-wrapping service đặt một API trước schema khó gỡ

Có lúc schema cũ quá rối hoặc nhạy cảm để chia ngay. Một database-wrapping service đứng trước schema, nhận request qua API và chuyển chúng thành thao tác được database hỗ trợ. Client chuyển từ truy cập bảng trực tiếp sang gọi interface do owner quản lý.

Wrapper có thể trình bày dữ liệu theo mô hình không khớp trực tiếp với bảng và có thể nhận lệnh ghi; vì vậy linh hoạt hơn view. Đổi lại, mỗi consumer phải được chuyển sang API, và wrapper phải có team sở hữu, kiểm thử, version cùng khả năng vận hành. Nếu wrapper chỉ chuyển tiếp từng query không có ranh giới nghiệp vụ, coupling chỉ chuyển từ SQL sang endpoint.

Mẫu này hữu ích để chặn việc schema tiếp tục phình ra và tạo thời gian gỡ dần phần dễ tách. Nó là bước đệm, không tự giải quyết cấu trúc database ở phía sau.

Hình 4-5 mô tả ba trạng thái: ban đầu nhiều ứng dụng gọi database trực tiếp; tiếp theo một service mỏng được đặt trước database nhưng các ứng dụng vẫn chưa chuyển hết; cuối cùng các ứng dụng gọi service thay cho gọi database. Hệ thống chuyển từ phụ thuộc trực tiếp vào database sang phụ thuộc vào service. Ranh giới mới chỉ có tác dụng khi consumer thật sự bỏ quyền truy cập trực tiếp.

Tác giả kể về một lần tư vấn cho ngân hàng lớn tại Australia. Hệ thống ngân hàng doanh nghiệp (*business banking*) đã tồn tại khoảng 30 năm và được xem là một trong những tài sản giá trị nhất của tổ chức. Ngay ngày đầu, quản trị viên database (DBA) phụ trách khu vực nhờ nhóm tìm cách ngăn các đội tiếp tục đưa thêm chức năng vào database. Câu chuyện đặt ra vấn đề mà wrapper cần giải quyết: nhiều ứng dụng đã phụ thuộc vào một database quan trọng, nên thay đổi trực tiếp có thể ảnh hưởng rộng.

Phần quan trọng của database đó là **entitlements**: các quy tắc quyết định nhân viên nào được truy cập tài khoản nào và được phép làm gì. Ví dụ, một nhân viên có thể xem tài khoản của công ty A, B và C; được chuyển tối đa 500 đô giữa các tài khoản của B; còn với C thì được chuyển không giới hạn nhưng chỉ được rút tối đa 250 đô. Hầu hết việc lưu và áp dụng các quyền này nằm trong stored procedure; mọi truy cập dữ liệu đều đi qua lớp logic đó.

Khi số người dùng, trạng thái và quy tắc tăng lên, database bắt đầu chịu tải. Ngân hàng đã đầu tư nhiều vào Oracle và phần cứng, nhưng nhóm vẫn lo nhu cầu có thể vượt khả năng database. Tách các bảng có vẻ giúp giảm tải, nhưng entitlements nằm đan xen trong schema. Một lỗi có thể chặn chủ tài khoản hợp lệ hoặc trao quyền truy cập tiền cho người không được phép. Vì chưa thể tách vùng nhạy cảm ngay, kế hoạch trước mắt là không làm tình hình nặng hơn: ngừng thêm dữ liệu và hành vi vào phần entitlements, rồi chỉ xem xét lấy ra những phần dễ tách nếu việc đó thực sự giảm tải.

Nhóm đề xuất một Entitlements service mới với rất ít logic ban đầu, vì các stored procedure vẫn đang thực hiện phần lớn hành vi. Mục tiêu trước mắt là để ứng dụng gọi interface này thay vì tiếp tục thêm dữ liệu vào schema tập trung; mỗi ứng dụng cũng được khuyến khích lưu dữ liệu riêng trong database của mình. Hình 4-6 cho thấy entitlements vẫn nằm trong database cũ, trong khi dữ liệu riêng của App A, App B và App C thuộc về từng ứng dụng. Wrapper vì thế tạo ranh giới truy cập và kìm việc database trung tâm tiếp tục phình ra, dù chưa chuyển quyền sở hữu entitlements.

Mẫu này phù hợp khi schema nền quá khó chia ngay. Ranh giới hữu ích hơn nếu cùng một đội chịu trách nhiệm cho schema và service, kiểm soát contract như một interface được quản lý, và chuyển các consumer khỏi quyền truy cập trực tiếp. API cũng giúp biết ứng dụng dùng dữ liệu ra sao và tạo điểm để thay bằng stub khi kiểm thử. Đổi lại, các ứng dụng phải thay đổi để gọi wrapper. So với view, wrapper có thể trình bày projection linh hoạt và nhận thao tác ghi; nhưng nó vẫn chỉ là bậc chuyển tiếp nếu vấn đề ownership bên dưới chưa được giải quyết.

## 8. Database-as-a-service là một interface đọc riêng cho consumer dữ liệu

Trong chương này, *database-as-a-service interface* không có nghĩa là thuê database được quản lý trên cloud. Nó là một database riêng, chỉ đọc, được một service công bố như endpoint cho consumer. Cách này hữu ích khi bên ngoài cần SQL, công cụ như Tableau, truy vấn ad hoc hoặc join một lượng dữ liệu lớn; gọi API nghiệp vụ cho từng hàng có thể vừa chậm vừa tạo nhiều tải cho service nguồn.

Figure 4-7 dùng Orders Service làm ví dụ: API của service tiếp tục nhận thao tác nghiệp vụ đọc/ghi, còn mapping engine cập nhật một database bên ngoài chỉ đọc. Database nội bộ không bị mở trực tiếp ra ngoài. Martin Fowler từng mô tả một cách dùng phổ biến là *reporting database*; Newman chọn tên database-as-a-service interface để nhấn mạnh rằng báo cáo không phải lý do duy nhất để công bố endpoint SQL.

Mapping engine là lớp trừu tượng giữa database nội bộ và endpoint công khai. Nó có thể bỏ qua một thay đổi, đưa nó ra gần như nguyên dạng, hoặc biến đổi dữ liệu ở giữa. Khi schema nội bộ đổi, mapping engine cũng phải đổi để endpoint bên ngoài vẫn giữ contract ổn định. Endpoint thường trễ hơn các lần ghi vào nguồn; consumer cần biết dữ liệu có thể cũ đến đâu, và service có thể công bố thời điểm database ngoài được cập nhật gần nhất.

Projection này không phải nơi ghi nghiệp vụ. Mọi lệnh thay đổi state vẫn phải đi qua service sở hữu state.

## 9. Mapping engine đổi tính linh hoạt lấy độ trễ và công vận hành

Có thể cập nhật endpoint bằng ba cách: dùng *change data capture* (CDC, ghi nhận thay đổi dữ liệu) từ transaction log, chạy batch copy, hoặc lắng nghe event do service phát. Theo kinh nghiệm được tác giả ghi lại trong sách, CDC thường cho dữ liệu mới hơn và đáng tin cậy hơn; batch có thể chạy chậm hoặc dừng mà không được phát hiện, đồng thời khó xác định chính xác phần dữ liệu nào cần chép. Tác giả nêu Debezium làm ví dụ cho CDC. Ông đặt lựa chọn này trong bối cảnh consumer muốn dữ liệu mới nhanh hơn và batch dần nhường chỗ cho cách cập nhật gần thời gian thực; đây là trải nghiệm của tác giả, không phải quy tắc rằng batch luôn sai.

Event có thể mang ý nghĩa nghiệp vụ tốt hơn vì producer nói rõ điều gì đã xảy ra; nhưng nếu chưa có hệ thống event, dựng thêm một hệ thống chỉ để cập nhật projection có thể tốn kém. Batch dễ bắt đầu hơn nhưng tạo khoảng trễ dài hơn và cần tìm được các thay đổi cần sao chép. Dù chọn cách nào, mapping engine vẫn phải theo dõi trạng thái xử lý và cập nhật database công khai sau database nguồn.

Projection gần như luôn trễ hơn nguồn ở một thời điểm nào đó. Consumer nên biết thời điểm dữ liệu được cập nhật gần nhất và chọn cách xử lý khi projection quá cũ. Mapping cũng là code tích hợp: phải được version, kiểm tra tương thích và thuộc về một team.

Khi một thao tác nghiệp vụ vừa cập nhật database vừa cần phát event để consumer cập nhật projection, hai việc đó phải được phối hợp. Sách nêu Eventuate Tram làm ví dụ framework transactional messaging giữa monolith và service; trường hợp đơn giản có thể gửi notification để phía kia cập nhật, còn workflow nhiều bước có thể cần saga. Một event phát sau commit mà không có cơ chế đáng tin cậy vẫn có thể bị mất nếu process dừng giữa hai việc.

So với view, endpoint database riêng có thể dùng công nghệ khác với nguồn. Ví dụ, service có thể lưu nội bộ bằng Cassandra nhưng công bố một database SQL để các công cụ quen thuộc truy vấn; view thường bị buộc vào cùng stack với schema nguồn. Endpoint riêng linh hoạt hơn nhưng tốn thêm hạ tầng và công đồng bộ. Nếu một view đáp ứng được nhu cầu hiện tại, bắt đầu bằng view thường ít việc hơn rồi mới chuyển sang reporting database khi cần.

Database công khai chỉ phù hợp với consumer chỉ đọc. Nó hữu ích cho báo cáo cần join nhiều dữ liệu, và có thể được nhập vào data warehouse để phân tích dữ liệu từ nhiều service. Đừng xem nhẹ việc giữ projection đúng và mới: tùy hệ thống hiện tại, đồng bộ database ngoài có thể trở thành một công việc phức tạp.

## 10. Phân biệt dữ liệu cần đọc với dữ liệu cần sở hữu

Một service mới đôi khi cần thông tin thuộc capability khác. Có thể gọi API, nhận event hoặc đọc projection; điều đó không có nghĩa service mới trở thành owner của dữ liệu kia. Câu hỏi cần trả lời là ai quyết định state hợp lệ và ai chấp nhận thay đổi.

Ngược lại, dữ liệu mà capability mới chịu trách nhiệm thay đổi nên dần chuyển theo capability đó. Nếu Invoice Service kiểm soát vòng đời invoice nhưng monolith vẫn là nơi duy nhất ghi invoice, service chưa thực sự sở hữu state. Hãy phân biệt “cần biết” với “có quyền quyết định”.

Dữ liệu tham chiếu, snapshot lịch sử, projection truy vấn và dữ liệu nghiệp vụ có lifecycle khác nhau. Không nên áp cùng một quy tắc đồng bộ cho tất cả.

Trong ví dụ Delivery Service, service cần vị trí và availability của Courier để xếp lịch. Việc nó cần đọc các field này không khiến nó thành owner: monolith vẫn là nơi cập nhật chúng, còn service nhận thay đổi qua event hoặc cơ chế đọc phù hợp. Cùng lúc, Courier plan và delivery schedule thuộc trách nhiệm service mới, dù monolith vẫn cần một bản sao để các caller cũ tiếp tục đọc.

## 11. Monolith có thể công bố aggregate mà nó vẫn sở hữu

Nếu service mới cần đọc hoặc đề nghị chuyển trạng thái một aggregate còn nằm trong monolith, monolith có thể cung cấp API hoặc event cho đúng thông tin và thao tác đó. Trong ví dụ của sách, Invoice Service cần dữ liệu Employee để vận hành quy trình phê duyệt. Monolith có thể công bố Employee API hoặc event thay vì cho Invoice đọc thẳng bảng nhân viên; interface nói rõ consumer thật sự cần dữ liệu nào. Chỉ công bố phần state cần thiết và những chuyển trạng thái mà consumer được phép đề nghị.

Interface nên thể hiện state transition hợp lệ, không chỉ mở một endpoint CRUD cho từng bảng. Monolith vẫn chịu trách nhiệm quyết định có cho phép thay đổi hay không. Khi nhiều consumer bắt đầu phụ thuộc vào Employee API, nhu cầu và ranh giới của một Employee Service có thể hiện ra rõ hơn.

Hình 4-8 giữ Employee state machine và database trong monolith, nhưng đặt Employee API cạnh chúng để Invoice Service hỏi đúng dữ liệu cần cho quy trình phê duyệt. Ranh giới API công bố cả thông tin đọc được lẫn các thao tác chuyển trạng thái mà consumer được yêu cầu; monolith vẫn áp dụng quy tắc và giữ quyền từ chối yêu cầu không hợp lệ.

Đây cũng có thể là con đường để nhận ra service tiếp theo. Khi Invoice Service dùng Employee API, nhóm bắt đầu thấy rõ dữ liệu và thao tác mà một Employee Service tương lai cần cung cấp. Hình 4-9 mô tả bước sau: khi tách Employee ra, cả monolith lẫn Catalog có thể trở thành consumer của endpoint mới. Nếu monolith vẫn cần Employee data, nó cũng phải được sửa để gọi Employee Service thay vì tiếp tục truy cập database cũ.

Trong ví dụ Delivery, chức năng cũ đang nằm trong `OrderService` và entity `Order`; không có entity `Delivery` riêng. Order commands, Courier commands và các query trạng thái/lịch sử đang đi qua monolith, nên nhóm phải xác định field và caller nào còn phụ thuộc vào nó trước khi vẽ service boundary. Monolith tiếp tục sở hữu dữ liệu chưa chuyển; service mới cần lấy đúng phần cần đọc và không được tự ý ghi vào state mà monolith còn quyết định.

Đây là lựa chọn tốt khi dữ liệu thật sự còn thuộc monolith. Lúc đầu, service mới gọi ngược monolith có thể chỉ tốn thêm chút công so với mở quyền đọc database, nhưng tạo interface rõ ràng, dễ theo dõi consumer và dễ stub khi kiểm thử. Nếu không thể sửa monolith để công bố endpoint, view database, CDC hoặc wrapping service là những lựa chọn khác; view chỉ nên được chọn khi các ràng buộc khiến endpoint service không thể làm được. Nếu capability mới nên là owner của dữ liệu đó, chỉ gọi ngược monolith sẽ kéo dài đường vòng.

## 12. Đổi data ownership nghĩa là đổi cả nơi quản lý state

Khi dữ liệu chuyển sang service mới, service đó phải là nơi xác định thay đổi nào hợp lệ. Caller cũ chuyển dần từ query trực tiếp sang API hoặc projection; lệnh ghi đi qua owner mới. Schema, transaction, consumer và báo cáo đều phải được kiểm tra vì chúng có thể đang dựa vào cấu trúc cũ.

Không nhất thiết chuyển toàn bộ entity có cùng tên. Một `Order` có thể chứa thông tin phục vụ nhiều capability. Tách field hoặc bảng theo hành vi đọc/ghi và invariant thường làm lộ đúng owner hơn là chuyển nguyên class theo package.

Quyền sở hữu được xác nhận bằng đường ghi và quyết định nghiệp vụ, không phải bằng tên service hay việc tạo một database mới.

Khác với việc để monolith công bố aggregate mà nó vẫn sở hữu, đổi data ownership nghĩa là chuyển dữ liệu invoice mà service mới chịu trách nhiệm vào schema của Invoice Service và để service đó trở thành nguồn chuẩn. Monolith cần đổi cách hoạt động: khi muốn đọc dữ liệu invoice hoặc yêu cầu một thay đổi, nó gọi endpoint của owner mới. Đây là thay đổi nơi state được quản lý, không chỉ là chép bảng sang một database khác.

Figure 13.18 làm rõ ranh giới ở mức field. Delivery Service đọc `Order.state`, địa chỉ giao, thời điểm giao đã hứa và thời gian nhà hàng chuẩn bị; nó cũng đọc vị trí, availability và plan của Courier. Service ghi `scheduledPickupTime` và `scheduledDeliveryTime`, trong khi monolith còn đọc hai field đó. Ban đầu, Courier location/availability vẫn được monolith ghi; service mới chỉ nhận bản đọc cần cho việc tính lịch. Trong domain model tách riêng, Delivery Service giữ `Delivery`, `Courier` và `Plan`; entity `Order` nhiều trách nhiệm không được chuyển nguyên khối.

Vì vậy, tách code và schema cần cùng một quyết định ownership. `Delivery` có database riêng và state plan/lịch giao thuộc service; Courier location/availability và các Order fields khác vẫn nằm ở monolith. Một số lịch giao được đồng bộ trở lại schema cũ để giữ caller hoạt động, nhưng bản sao đó không được biến thành một writer thứ hai.

Figures 13.20–13.21 cho thấy hai hướng đồng bộ chạy qua integration glue. Monolith phát `CourierLocationUpdated` và `CourierAvailabilityUpdated`; Delivery Service nhận các event này để cập nhật bản đọc Courier cục bộ, rồi có thể tính lại lịch. Ở chiều ngược lại, Delivery Service phát `CourierPlanUpdated` và `DeliveryScheduleUpdate`; monolith nhận chúng để cập nhật schema cũ mà caller hiện tại vẫn đọc. Hai hướng có mục đích khác nhau: monolith quyết định location/availability, còn Delivery Service quyết định plan/lịch giao. Các bản sao giữ đường đọc tương thích, không biến hai service thành writer cho cùng state.

Hình 13.2 và 13.4 trong *Microservices Patterns* minh họa service mới có database riêng nhưng vẫn cần integration glue để dùng dữ liệu và hành vi còn nằm trong monolith. Một vertical slice có thể gồm entity, adapter, business logic và schema; khi tách Delivery khỏi `Order`, bảng `ORDERS` có thể được chia để service nhận bảng `DELIVERY` của riêng mình. Việc chuyển code và dữ liệu vì thế phải đi cùng nhau.

Không nhất thiết sửa toàn bộ caller trong một lần. Hình 13.7 cho thấy service mới có thể giữ dữ liệu Delivery chuẩn, đồng thời sao chép các field cần đọc về `Order`/database cũ trong thời gian chuyển tiếp. Các field cũ chỉ đọc; client cũ tiếp tục hoạt động trong khi nhóm lần lượt chuyển caller sang service. Đây là một bản chiếu tương thích, không phải hai nơi cùng có quyền ghi. Cần biết bản sao cập nhật tới đâu và khi nào có thể gỡ nó.

Các hình này mô tả một cách cộng tác và một lộ trình khả thi, không tự chứng minh dữ liệu đã đổi owner. Trước cutover vẫn cần xác định bên nào có quyền ghi chuẩn cho từng dữ liệu và cách phát hiện hai bản bị lệch.

Ví dụ Delayed Delivery ở §§13.4.1–13.4.2 làm rõ service mới có thể cần dữ liệu mà không sở hữu dữ liệu gốc. Nó gọi query API lấy thông tin liên hệ khách khi cần vì nhu cầu này thưa; còn Order đang mở và giờ hoạt động của Restaurant được giữ thành projection nhỏ để timer truy vấn thường xuyên. Monolith phát Order/Restaurant event, subscriber dịch chúng vào mô hình của service. Service sở hữu `DelayedOrderNotification` do mình tạo, nhưng các bản ghi Order/Restaurant cục bộ chỉ là dữ liệu đọc được nhân bản, không phải nguồn ghi mới. Vì vậy cần chọn cách bắt thay đổi phù hợp, giữ rõ ai quyết định state, nạp projection ban đầu, và tính cả độ trễ lẫn công vận hành bản sao.

Feature toggle trong bước tích hợp DeliveryService chọn implementation cũ hoặc proxy gọi service mới; nó điều khiển đường chạy của code, không tự xác định dữ liệu nào là nguồn chuẩn và không đảo ngược những lần ghi đã được service mới nhận. Vì thế, cần tách hai quyết định: khi nào ngừng logic cũ sau cutover, và khi nào ngừng sao chép field về schema cũ. Vế thứ hai chỉ đến khi các caller cũ đã chuyển khỏi những field đó. Sách còn nêu một khả năng về thứ tự: sau khi tách Order History Service, Delivery Service có thể không còn cần replicate dữ liệu ngược về monolith. Đây là kết quả có thể đạt được nhờ thay đổi consumer, không phải tác dụng tự động của feature flag.

Ở Hình 4-10, trước khi chuyển, Invoice Service còn truy cập bảng invoice trong Monolith DB. Sau khi chuyển, bảng nằm trong Invoice DB do Invoice Service quản lý; monolith phải gọi endpoint của service mới để đọc dữ liệu hoặc yêu cầu thay đổi. Tách dữ liệu hóa đơn khỏi database cũ có thể chạm vào foreign-key constraint và ranh giới transaction, nên cần tìm hiểu các phụ thuộc này trước khi di chuyển.

Nếu monolith chỉ cần đọc invoice, Hình 4-11 gợi ý chiếu dữ liệu từ Invoice DB về một view trong database cũ để caller hiện tại tiếp tục hoạt động. View vẫn chịu các giới hạn đã nêu ở §6; tác giả ưu tiên cho monolith gọi thẳng Invoice Service thay vì duy trì đường vòng này.

## 13. Hai bản dữ liệu làm rollback phức tạp hơn tưởng tượng

Nếu service mới giữ state riêng, bật lại route cũ không tự đưa dữ liệu về trạng thái trước. Đường cũ có thể thiếu những lần ghi mà đường mới đã nhận; nếu cả hai tiếp tục nhận lệnh ghi, chúng có thể phân kỳ. Vì vậy rollback phần mềm và rollback dữ liệu là hai việc khác nhau.

Hình 13.7 trong *Microservices Patterns* minh họa một trường hợp có kiểm soát: Delivery Service là nơi giữ dữ liệu chuẩn, còn các field Delivery cũ trong `Order` được sao chép về để caller chưa chuyển vẫn đọc được. Bản sao cũ là read-only, nên đây không phải dual-write hai nguồn. Khi caller đã chuyển dần, nhóm có thể ngừng sao chép và gỡ field tương thích nếu không còn ai dùng.

Trước khi chuyển, quyết định mức nhất quán cần có giữa hai bản. Nếu mọi reader phải thấy cùng giá trị ngay lập tức, giữ một nơi duy nhất làm nguồn đọc/ghi thường dễ suy luận hơn. Database chung hoặc view có thể làm cầu ngắn hạn, nhưng phải có kế hoạch rời đi vì coupling của nó vẫn còn.

Nếu nghiệp vụ chịu được một khoảng trễ, có thể đồng bộ dần. Khi đó cần đo được độ trễ, phát hiện thiếu bản ghi và biết phải làm gì khi hệ thống không hội tụ.

Ví dụ DeliveryService ở Chương 13 cho thấy cờ chuyển traffic giữa implementation monolith và proxy tới service có thể giúp đổi đường xử lý, nhưng không phục hồi dữ liệu mà đường mới đã ghi. Nếu phải route lại implementation cũ, cần biết các thao tác nào đã commit ở service và xử lý state đó trước khi đường cũ tiếp tục ghi; rollback code và rollback data vẫn là hai việc riêng. Tương tự, việc gỡ logic quản lý giao hàng cũ không có nghĩa các field tương thích có thể bị xóa ngay: replica có thể còn cần cho reader cũ, cho tới khi consumer được chuyển và bản sao không còn mục đích.

Hình 4-12 đặt cùng invoice data ở cả monolith và Invoice Service trong lúc dùng strangler để chuyển traffic. Khi quay lại đường xử lý cũ, database cũ phải có những thay đổi đã được ghi ở service mới; đổi route không tự đưa state về. Sách cảnh báo việc chuyển code và toàn bộ dữ liệu trong một lần lớn: nếu service mới đã nhận ghi rồi ta quay về monolith mà không đồng bộ ngược, có thể mất những thay đổi đó.

## 14. Chuyển database bằng các trạng thái rõ ràng

Một migration an toàn không phải một lệnh copy rồi đổi connection string. Nó có các trạng thái khác nhau: sao chép dữ liệu ban đầu, bắt kịp thay đổi phát sinh trong lúc copy, kiểm tra hai bên, đổi nguồn đọc, đổi nguồn ghi, giữ cửa sổ quay lại, rồi loại bỏ bản cũ.

Mỗi trạng thái cần một nguồn ghi có thẩm quyền và điều kiện để chuyển bước. Ghi lại trạng thái hiện tại giúp trực on-call hiểu bên nào đang chuẩn, còn lệnh nào đang chạy, và liệu việc quay lại có an toàn không.

Nếu không thể phát biểu “ai là source of truth ngay lúc này?” bằng một câu, cutover chưa đủ rõ để bắt đầu.

Chương minh họa các trạng thái này bằng một hệ thống tổng hợp hồ sơ y tế của công dân Đan Mạch. Hệ thống ban đầu dùng MySQL, sau đó chọn Riak với kỳ vọng mở rộng tải và tăng khả năng phục hồi. Vì đây là dữ liệu y tế quan trọng, không thể tùy tiện ngừng hệ thống hoặc để mất dữ liệu. Ứng dụng giữ vai trò đồng bộ: MySQL tiếp tục là nguồn chuẩn lúc đầu; sau khi xác minh đường mới, Riak trở thành nguồn chuẩn và MySQL được gỡ bỏ.

## 15. Backfill cần snapshot và điểm bắt đầu cho catch-up

Giả sử database cũ tiếp tục nhận ghi trong khi nhóm copy hàng triệu invoice sang database mới. Nếu chỉ copy từng hàng mà không ghi nhận thời điểm bắt đầu, một hàng có thể đổi sau khi đã được copy; bản mới sẽ giữ dữ liệu cũ mà không biết mình bị tụt lại.

Hãy gắn backfill với snapshot hoặc watermark có thể xác định, như vị trí trong transaction log. Sau khi nạp snapshot, áp dụng tiếp những thay đổi phát sinh sau watermark. CDC là một cách phổ biến để catch-up; nếu dùng batch khác, cũng cần một cách xác định phần thay đổi chưa được chuyển.

Bản ghi nên có khóa ổn định, và quá trình nạp lại phải chịu được retry. Nếu cùng một thay đổi được xử lý hai lần, kết quả không được tạo thêm invoice hoặc ghi đè lên phiên bản mới hơn.

Ở bước nạp ban đầu, nhóm bulk-export dữ liệu từ MySQL rồi import vào Riak trong khi hệ thống cũ vẫn hoạt động (Hình 4-13). Các lần ghi mới có thể xảy ra trong lúc copy; khi import xong, một luồng CDC áp dụng những thay đổi phát sinh sau bản snapshot để Riak bắt kịp trước khi triển khai phiên bản ứng dụng mới. Chú thích 3 của sách dẫn tới bài nói chuyện của Kresten Krab Thorup, “Riak on Drugs (and the Other Way Around)”, để tìm hiểu thêm về ca chuyển đổi này.

## 16. Bắt đầu ghi hai nơi nhưng vẫn đọc nguồn cũ

Sau backfill và catch-up, ứng dụng có thể ghi vào database cũ và database mới trong khi vẫn đọc từ cũ. Mục tiêu lúc này là kiểm chứng đường ghi mới, mapping, hiệu năng và khả năng khôi phục mà chưa để kết quả mới ảnh hưởng người dùng.

Nếu một lần ghi thành công ở cũ nhưng thất bại ở mới, không nên coi toàn thao tác đã thành công một cách im lặng. Cần ghi nhận việc còn thiếu, retry an toàn và cảnh báo khi vượt thời gian cho phép. Outbox hoặc CDC có thể làm đường chuyển thay đổi đáng tin hơn so với hai lệnh ghi độc lập từ nhiều caller.

Ở giai đoạn này, database cũ vẫn là nguồn chuẩn; database mới là bản đang được xác minh. Ghi hai nơi không tự tạo tính atomic.

Ở bước 2, phiên bản ứng dụng mới ghi mỗi thay đổi vào cả MySQL lẫn Riak nhưng vẫn đọc từ MySQL (Hình 4-14). Mục tiêu là kiểm tra đường ghi kép và xem Riak có đáp ứng yêu cầu trước khi để dữ liệu mới ảnh hưởng tới người dùng. MySQL vẫn là nguồn chuẩn; nếu Riak gặp sự cố, ứng dụng còn đọc được dữ liệu từ hệ cũ.

## 17. Chuyển nguồn đọc trước, giữ đường khôi phục có kiểm soát

Khi kiểm tra cho thấy bản mới bắt kịp và query của nó đúng, chuyển một nhóm reader hoặc cohort sang đọc database mới. Tiếp tục giữ một bản sao ngược trong khoảng thời gian đã định để có dữ liệu khôi phục nếu có vấn đề.

Phải nói rõ hướng ghi. Sau cutover, database mới có thể là nguồn chuẩn, còn bản cũ chỉ nhận projection để phục vụ đường lui. Nếu hai ứng dụng vẫn được phép ghi độc lập ở cả hai nơi, chúng không còn là primary và replica có quy tắc đơn giản; ta đã bước sang bài toán conflict resolution hai chiều.

Một “rollback window” có ngày kết thúc giúp tránh việc bản mirror cũ tồn tại vô thời hạn và trở thành nguồn tiêu thụ mới.

Ở bước 3, sau khi tin cậy kết quả đọc từ Riak, ứng dụng chuyển nguồn đọc và quyền quyết định sang Riak nhưng vẫn ghi sang cả hai database trong thời gian dự phòng (Hình 4-15). Khi nhóm đã đủ tin tưởng, có thể gỡ schema MySQL cũ. Việc giữ hai nơi được ghi là một lựa chọn trong cửa sổ chuyển đổi; nó không có nghĩa hai bên cùng là nguồn chuẩn.

## 18. Tracer write chuyển ownership từng lát nhỏ

Không phải lúc nào cũng cần chuyển tất cả field của một domain cùng lúc. Tracer write cho phép chuyển dần một lát dữ liệu và consumer sang nguồn mới, quan sát kết quả, rồi mở rộng phần tiếp theo. Ví dụ, Invoice Service có thể nhận thông tin invoice cơ bản trước, sau đó contact information, rồi dữ liệu payment khi các hợp đồng và consumer đã sẵn sàng.

Trong giai đoạn đó, có thể tồn tại hai bản dữ liệu. Đổi lại, mỗi release nhỏ hơn và nhóm có thể kiểm chứng từng phần. Consumer chỉ chuyển sang nguồn mới khi dữ liệu và hành vi nó cần đã sẵn có; nếu nó vẫn cần một field chỉ có ở monolith, đừng giả vờ là migration đã hoàn tất.

Trước mỗi lát, xác định owner hiện tại, writer, reader, bản sao, metric và điều kiện dừng.

Hình 4-18 gọi đây là *tracer write*: hệ thống cũ vẫn giữ bản ghi và nguồn chuẩn hiện tại, nhưng mỗi thay đổi cũng được ghi qua interface của service mới. Trong giai đoạn chuyển, sách chấp nhận tạm thời có hai nơi được xem là nguồn sự thật; đổi lại, nhóm có thể chuyển từng phần thay vì một lần cutover lớn. Việc đồng bộ giữa hai phía phải được thiết kế cẩn thận.

Hình 4-19 chia invoice thành các lát: đồng bộ dữ liệu invoice cơ bản trước, rồi contact details, cuối cùng payment information. Consumer chỉ đổi sang nguồn mới khi dữ liệu và chức năng nó cần đã được chuyển; nếu còn field chỉ có ở monolith, nó tiếp tục dùng nguồn cũ. Mục tiêu là chuyển cả monolith và consumer ngoài sang Invoice Service. Hình 4-20 cho thấy có thể bỏ nguồn cũ theo từng lát; chỉ dừng đồng bộ sau khi consumer cuối cùng đã rời nguồn đó.

## 19. Ba cách đồng bộ không có cùng mức rủi ro

Có thể để một nguồn nhận mọi write rồi đồng bộ sang nguồn kia; gửi cùng một write đến cả hai; hoặc cho caller ghi vào bất kỳ nguồn nào rồi đồng bộ hai chiều. Cách thứ nhất giữ một điểm quyết định rõ nhưng cần reliable change stream. Cách thứ hai có thể để caller phải đối phó với partial success nếu hai request độc lập. Cách thứ ba phải giải quyết conflict, thứ tự cập nhật và vòng lặp đồng bộ.

Nếu có thể, tránh để mỗi caller tự quyết định ghi vào database nào. Chọn một authority theo từng giai đoạn, một đường ghi có thể truy vết, và một quy tắc chuyển owner. Nếu dùng dual write, xác định rõ khi một nhánh lỗi thì request trả gì và lần retry tiếp theo làm sao không nhân đôi tác dụng.

Hai database có cùng dữ liệu ở một thời điểm không chứng minh rằng quá trình đồng bộ luôn đúng.

Phần “Where to Use” phân biệt một ứng dụng duy nhất với hai hệ thống cùng ghi. Đồng bộ ở tầng ứng dụng phù hợp hơn khi muốn tách schema trước khi tách code và có thể điều khiển một đường chức năng đang hoạt động tại mỗi thời điểm. Hình 4-16 minh họa monolith giữ chức năng invoice, đọc/ghi database cũ và chép thay đổi sang Invoice DB. Nếu cả monolith lẫn microservice đều có thể nhận lệnh ghi invoice, mỗi bên phải duy trì đồng bộ đúng; lỗi ở một bên có thể làm lệch dữ liệu. Cách này đặc biệt khó khi canary gửi request đồng thời vào cả hai implementation. Hãy dùng nó khi có thể kiểm soát rõ bên nào được xử lý write trong từng giai đoạn.

Sách phân loại cụ thể ba cách: (1) gửi mọi write tới một nguồn rồi đồng bộ sang nguồn còn lại; (2) client hoặc một intermediary gửi cùng request tới cả hai; (3) cho client ghi vào bên nào cũng được rồi đồng bộ hai chiều. Cách thứ ba nên tránh vì xung đột và quy tắc “bản nào thắng” rất khó kiểm soát. Cả ba đều có khoảng thời gian hai bản chưa nhất quán: một batch chạy mỗi đêm có thể để dữ liệu cũ tới 24 giờ, còn CDC liên tục có thể rút khoảng này xuống vài giây hoặc ít hơn. Chọn mức trễ theo yêu cầu nghiệp vụ, không theo điều hệ thống hiện có sẵn.

Đồng bộ thành công không thể chỉ được suy ra từ việc job còn chạy. Sách yêu cầu có quy trình reconciliation—đôi khi chỉ cần một vài truy vấn SQL so hai database—và khuyên chạy nguồn mới một thời gian mà chưa có consumer dựa vào nó. Chỉ khi đủ tin tưởng dữ liệu mới cho caller chuyển sang.

Hình 4-17 vẽ rõ trường hợp khó hơn: cả monolith lẫn Invoice Microservice đều đọc và ghi dữ liệu invoice ở hai database. Khi cả hai có thể đổi cùng state, việc đồng bộ cần xử lý cả hai hướng và các lỗi giữa chừng; đây không còn là một nguồn chính với replica đơn giản.

Phần “Where to Use It” nhấn mạnh rằng phần khó nhất thường là tự xây và vận hành đồng bộ. Tránh đồng bộ hai chiều nếu có thể; nếu tổ chức đã có CDC pipeline hoặc hệ thống event thì ta có sẵn một số building block. Khoảng lệch chấp nhận được là quyết định nghiệp vụ: đòi bản sao gần như tức thời thì cơ chế đồng bộ và kiểm soát lỗi càng khó.

## 20. Reconciliation cho biết bản sao có thật sự hội tụ không

Metric lag cho biết pipeline chậm đến đâu, nhưng không cho biết có bản ghi nào bị mất hoặc mapping sai. Reconciliation có thể so sánh số lượng theo partition, checksum, version hoặc truy vấn nghiệp vụ có nghĩa. Cần chọn cách phù hợp với dữ liệu và không gây tải quá lớn lên primary.

Khi phát hiện lệch, đội cần biết cách phân loại: event chưa đến, consumer lỗi, dữ liệu nguồn bị sửa ngoài đường dự kiến, hay mapping sai. Sau đó cần một cách repair có thể lặp lại an toàn và tạo audit trail. Không nên tự động ghi đè bên này bằng bên kia nếu chưa xác định nguồn nào đang authoritative.

Chạy service mới không có traffic thật trong một khoảng quan sát hữu ích, nhưng không thay cho kiểm tra đối soát.

Trong mô tả của Newman, reconciliation có thể bắt đầu bằng vài truy vấn SQL chạy trên hai phía để phát hiện đồng bộ không như dự kiến. Đặt nguồn mới chạy trong production nhưng chưa có consumer thật giúp quan sát cách đồng bộ trước khi chuyển traffic; nó không thay thế kiểm tra đối chiếu. Thời gian quan sát cần đủ để phát hiện lỗi có thể chỉ xuất hiện theo tải hoặc theo loại cập nhật.

Sách khuyên có reconciliation để xác nhận đồng bộ thực sự hoạt động; đôi khi vài truy vấn SQL trên hai database đã đủ phát hiện chênh lệch. Một cách kiểm tra là để nguồn mới chạy trong production nhưng chưa có consumer phụ thuộc vào nó, quan sát đủ lâu rồi mới chuyển traffic. Thời gian này bổ trợ cho đối soát, không thay thế nó.

## 21. Case Square cho thấy tracer write cần hẹp đúng domain

Ví dụ Square bắt đầu với một khái niệm Order chứa cả việc khách mua, nhà hàng chuẩn bị và courier giao hàng. Fulfillments Service nhận phần dữ liệu phục vụ nhà hàng và giao hàng. Worker nền tạo dữ liệu mới qua API của service thay vì chèn thẳng vào database; có thể dừng worker bằng feature flag nếu phát sinh vấn đề.

Sau đó, các thay đổi liên quan đến fulfillment được đồng bộ vào cả hai hệ thống. Không phải mọi thay đổi Order đều cần copy: chỉ những field mà consumer nhà hàng hoặc giao hàng cần. Khi replica đủ tin cậy, consumer chuyển từng bước sang service mới. Square giữ một số dữ liệu trùng để vẫn xem được thông tin nếu Fulfillments không hoạt động, đồng nghĩa vẫn phải duy trì cơ chế đồng bộ.

Bài học không phải “luôn ghi hai nơi”. Bài học là chuyển đúng phần dữ liệu, biết consumer nào cần nó, và tính cả chi phí của bản sao được giữ lại.

Trong ca Square, một `Order` duy nhất gộp ba workflow khác nhau: khách đặt món và thanh toán, nhà hàng chuẩn bị, courier nhận và giao món. Các stakeholder cần ý nghĩa và nhịp thay đổi khác nhau; cùng sửa một khái niệm Order tạo ra *delivery contention*. Fulfillments Service nhận phần Order phục vụ nhà hàng và delivery, để nhóm phát triển và scale phần đó độc lập.

Hình 4-21 cho thấy bước đầu: Fulfillments chỉ cung cấp API tạo record cần thiết. Background worker lấy dữ liệu liên quan từ hệ thống cũ rồi gọi API, không chèn trực tiếp vào database mới. Feature flag có thể tắt worker nếu đồng bộ gây lỗi; nhóm để nó chạy ở production đủ lâu để tin cậy rồi mới gỡ cờ. Chỉ các thay đổi Order mà consumer nhà hàng hoặc delivery cần mới phải chuyển, không phải toàn bộ Order.

Hình 4-22 mô tả cách đồng bộ thay đổi về sau: code phía trên gọi API của cả hệ thống cũ lẫn Fulfillments. Hai request không atomic: một bên có thể nhận thay đổi trước bên kia, nên tồn tại một khoảng lệch eventual consistency. Trong ca này đồng bộ đủ nhanh để người dùng không bị ảnh hưởng. Hình 4-23 minh họa một event được broadcast để cả hệ thống cũ lẫn Fulfillments cùng nhận. Nếu hệ thống đã phát event cho Order, hai bên có thể nhận cùng event thay vì bắt mỗi client gọi hai API; nhưng thêm event architecture chỉ để phục vụ migration là nhiều việc, và hai consumer vẫn không xử lý cùng lúc. Chú thích 4 ghi Sangeeta Handa chia sẻ việc Netflix dùng tracer write cho migration dữ liệu tại QCon SF; Daniel Bryant sau đó viết một bài tổng kết. Đây là tham chiếu để đọc thêm, không phải bằng chứng rằng cơ chế này luôn phù hợp.

Khi Fulfillments đã có đủ dữ liệu, các consumer được chuyển dần sang service mới; nhóm có thể bổ sung chức năng dựa trên nhu cầu lộ ra khi từng consumer chuyển. Tác giả nói nhóm có thể tách sâu hơn thành service cho nhà hàng và cho delivery driver, nhưng lần migration vẫn thành công dù giữ chung Fulfillments. Square còn giữ bản sao Order liên quan trong hệ thống cũ để thông tin vẫn thấy được khi Fulfillments không khả dụng; điều đó đồng nghĩa phải giữ đồng bộ. Khi đã tin vào availability của service mới, nhóm có thể gỡ worker nền và các lệnh gọi ghi kép để giản lược hệ thống.

## 22. Tách logic trước khi quyết định tách engine

Hai service có thể có hai schema riêng trên cùng một engine. Như vậy quyền truy cập và cấu trúc được tách logic, còn engine vẫn là tài nguyên vật lý chung. Nếu một engine hỏng hoặc bị quá tải, cả hai schema có thể bị ảnh hưởng.

Tách sang engine riêng có thể giảm tranh chấp và giới hạn phạm vi sự cố, nhưng cũng nhân đôi backup, monitoring, capacity planning, failover và chi phí. Một cluster có HA không làm mọi rủi ro biến mất, nhưng có thể khiến thêm nhiều cluster chưa đem lại đủ lợi ích.

Trước khi chuyển vật lý, tách schema logic trước để biết dữ liệu nào thuộc từng owner. Engine riêng không thể sửa một schema mà mọi service vẫn đang dùng như hợp đồng chung.

Hình 4-24 minh họa hai schema logic tách biệt nhưng cùng chạy trên một database engine; Hình 4-25 chuyển mỗi schema sang một engine vật lý riêng. Tách logic và tách vật lý giải quyết hai mục tiêu khác nhau. Schema tách logic giúp mỗi đội thay đổi độc lập và ẩn chi tiết dữ liệu; engine riêng có thể giảm tranh chấp tài nguyên, cải thiện throughput/latency và cô lập một số lỗi. Nhưng nhiều schema cùng engine vẫn có thể cùng ngừng khi engine hỏng. HA, multi-primary hoặc warm failover có thể giảm rủi ro, còn dựng nhiều cluster làm tăng thời gian, công vận hành và phí license. Nếu cần tạo view qua schema, database nguồn và schema chứa view có thể phải nằm trên cùng engine; vì thế logical separation phải đi trước physical separation.

## 23. Tách database trước khi tách code

Tách schema khi code còn chạy chung giúp lộ query vượt ranh giới, join bị đẩy lên ứng dụng và transaction vốn được xem là cục bộ nhưng không còn như vậy. Nếu performance hoặc consistency là rủi ro lớn, phát hiện những ảnh hưởng này trước khi tách process có thể đáng giá.

Đổi lại, code vẫn phát hành cùng nhau nên lợi ích ngắn hạn về deployment có thể nhỏ. Nếu monolith là hộp đen không thể sửa, cách này còn có thể không khả thi. Chọn thứ tự này khi thông tin thu được về data path quan trọng hơn việc sớm có một service riêng.

Sau khi thử, nếu schema mới khiến use case quá chậm hoặc phá một invariant khó thay, ta có thể sửa ranh giới trước khi đưa thêm network hop vào.

Hình 4-26 cho thấy bước đầu chỉ tách schema, còn code monolith vẫn deploy cùng nhau. Sau khi chia, một thao tác có thể phải gọi nhiều database rồi join trong ứng dụng thay vì một `SELECT`; transaction từng atomic trong một schema cũng không còn tự bảo đảm tính toàn vẹn qua hai schema. Đổi lại, nhóm có thể revert hoặc điều chỉnh data split mà không đổi consumer. Tác giả xem cách này đáng cân nhắc khi đặc biệt lo performance hoặc consistency; nó đem lại ít lợi ích triển khai ngắn hạn và không áp dụng được nếu monolith là black box không sửa được.

## 24. Tách code trước: có tiến triển sớm, nhưng đừng để schema chung thành điểm dừng

Tách application tier trước giúp nhóm có một service deploy độc lập và nhìn rõ service đó thực sự cần dữ liệu nào. Hình 4-29 cho thấy bước đầu này: monolith và service mới cùng truy cập một schema chứa toàn bộ dữ liệu. Nhóm nhận được tiến triển sớm, nhưng quyền sở hữu dữ liệu vẫn chưa được tách.

Rủi ro là dừng ở giữa đường. Khi code chuyển sang service khác nhưng schema còn dùng chung, một join vốn chạy trong SQL có thể biến thành nhiều lời gọi hoặc phép ghép ở application tier. Nhóm có thể chỉ phát hiện chi phí hiệu năng và coupling này sau khi đã đầu tư vào application boundary. Newman kể JustSocial dùng cách này thành công trong migration microservices, nhưng điểm quan trọng là họ tiếp tục tách data thay vì coi database chung là trạng thái cuối.

Trước khi chọn thứ tự này, hãy tự hỏi liệu nhóm có thực sự hoàn tất việc tách dữ liệu mà service mới sở hữu hay không. Ghi rõ bước tiếp theo và người chịu trách nhiệm; nếu không, service độc lập lúc deploy có thể vẫn phụ thuộc vào schema chung trong thời gian dài.

Không có một thứ tự đúng cho mọi hệ thống. Nếu có thể sửa monolith và lo nhiều về hiệu năng hoặc nhất quán dữ liệu, tách schema trước sẽ sớm bộc lộ ảnh hưởng của query và transaction. Nếu không, tách code trước có thể giúp quan sát dữ liệu mà service mới cần. Hãy chọn theo mức độ trưởng thành của domain, khả năng sửa hệ thống và rủi ro của từng đường dữ liệu.

## 25. Đừng tách code và database trong một bước lớn

Tách đồng thời process, API và schema là thay đổi lớn hơn; nhóm phải đợi lâu hơn mới biết quyết định tách có đúng hay không. Hình 4-33 minh họa việc chuyển code và dữ liệu trong cùng một bước. Newman khuyên nên tránh cách này và tách application tier hoặc schema trước để có thể đánh giá ảnh hưởng của từng quyết định.

Nếu monolith sửa được và rủi ro chính là hiệu năng hoặc consistency của dữ liệu, bắt đầu bằng schema có thể giúp phát hiện sớm query và transaction bị ảnh hưởng. Nếu cần một service độc lập sớm hơn, bắt đầu bằng code giúp quan sát đường truy cập dữ liệu—nhưng phải có bước hoàn tất data ownership. Đây là lựa chọn theo tình huống, không phải quy tắc cứng.

## 26. Version hóa thay đổi schema như thay đổi code

Database có state, nên việc “refactor” schema không giống đổi một hàm thuần. Mỗi thay đổi nên được ghi thành migration script có thứ tự và lưu trong version control. Môi trường development, test và production có thể đang ở các phiên bản khác nhau; công cụ migration giúp biết script nào đã chạy trên schema nào.

Ưu tiên thay đổi có thể áp dụng theo từng bước: thêm cột hoặc cấu trúc mới, chuyển code, backfill, rồi mới xóa cấu trúc cũ sau khi không còn consumer. Một script chạy được ở local nhưng không biết production đã ở trạng thái nào thì chưa đủ để vận hành.

Công cụ chỉ giúp thực thi lịch sử thay đổi có kiểm soát. Nó không tự quyết định schema mới giữ invariant nào hoặc rollout theo thứ tự nào.

Sách dùng DBDeploy làm ví dụ về migration tool: mỗi thay đổi schema được ghi thành SQL script chạy xác định, còn một bảng trong từng schema theo dõi script nào đã áp dụng. Tác giả ghi rõ DBDeploy đã ngừng tồn tại ở thời điểm viết và dẫn FlywayDB hoặc công cụ tương tự. Bài học bền hơn tên sản phẩm là lưu từng delta script trong version control để có thể áp dụng đúng thứ tự ở development, test và production.

## 27. Repository theo bounded context làm lộ ai đọc bảng nào

Nếu mọi query nằm trong một repository chung, khó biết phần nào của code đang dùng bảng nào. Chia repository hoặc mapping layer theo domain context giúp nối code với schema: Catalog đọc bảng album nào, Finance ghi ledger ra sao, Warehouse cập nhật stock ở đâu.

Đây là bản đồ hữu ích để tìm seam, nhưng chưa phải toàn bộ dependency. Foreign key, trigger, view, stored procedure và job nền có thể nối các bảng dù code không gọi trực tiếp. Công cụ sinh sơ đồ schema như SchemaSpy có thể bổ sung phần cấu trúc database còn ẩn.

Kết hợp bản đồ code với bản đồ schema trước khi chọn bảng cần chuyển. Nếu chỉ nhìn package, ta có thể bỏ sót ràng buộc đang được engine giữ hộ.

Hình 4-27 chia repository/mapping layer theo bounded context; với Hibernate, mapping file của từng context giúp xác định code nào dùng bảng nào. Cách này chưa bộc lộ hết ràng buộc do database giữ: Finance có thể dùng bảng ledger còn Catalog dùng line item, nhưng foreign key nối hai bảng không hiện trong repository map. Sách nêu SchemaSpy như ví dụ công cụ tạo sơ đồ quan hệ bảng. Ghép bản đồ code với sơ đồ schema sẽ giúp thấy seam và coupling trước khi chọn bảng để chuyển.

## 28. Database per bounded context không bắt buộc đồng nghĩa microservice

Có thể tổ chức một ứng dụng thành các bounded context với schema riêng dù chúng vẫn deploy như một modular monolith. Ví dụ nhóm nhỏ triển khai một Revenue service nhưng giữ các schema cho ba context, để giảm việc dùng chung bảng và giữ khả năng tách sau này.

Cách này thêm công sức quản lý schema, nhưng có thể giúp nhiều người làm việc trên cùng ứng dụng mà ít vô tình truy cập dữ liệu của nhau. Nó cũng là một kiểu giữ lựa chọn mở nếu boundary còn cần kiểm chứng.

Nếu sau vài năm hệ thống vẫn là một process nhưng code và data boundaries rõ, đó không phải migration thất bại. Không nên tách thành process chỉ để hoàn thành một sơ đồ kiến trúc.

Ví dụ ThoughtWorks minh họa Revenue service có ba bounded context cho chức năng tính và dự báo doanh thu. Nhóm chỉ có ba người, nên tách thành ba microservice chưa đáng với phần vận hành tăng thêm; họ deploy một Revenue service nhưng giữ ba vùng dữ liệu/schema độc lập (Hình 4-28). Nhiều năm sau, hệ thống vẫn là modular monolith với nhiều database/schema đi kèm và chưa cần tách process. Ranh giới dữ liệu rõ có thể hữu ích ngay cả khi service boundary chưa cần tách.

Tác giả còn nói ông gần như luôn khuyên dùng sự tách biệt schema cho hệ thống hoàn toàn mới: ranh giới domain thường chưa đủ ổn định để bắt đầu bằng microservice, còn schema riêng tạo một bước trung gian giúp giảm coupling và giữ lựa chọn tách process sau này. Đây là cách bắt đầu có chủ đích, không phải lời khuyên để duy trì schema chung mãi mãi.


## 29. Monolith có thể là data-access layer cho dữ liệu nó còn quản lý

Nếu Employee vẫn do monolith quản lý state, service Invoice nên gọi Employee API thay vì tự truy cập bảng Employee. Monolith có thể trả một projection hoặc nhận yêu cầu chuyển state hợp lệ; interface này giúp service mới không phụ thuộc cấu trúc nội bộ.

Cách tiếp cận này có thể gần như không tốn thêm việc so với mở quyền đọc database, nhưng giảm implementation coupling và tạo một đường rõ để kiểm thử. Nó cũng giúp hiểu consumer cần gì trước khi quyết định tách Employee thành service riêng. Sách cho biết pattern này đặc biệt phù hợp nếu service mới gần như không giữ state; ngay cả khi service có state, nó vẫn hợp lý khi monolith còn quản lý các chuyển trạng thái của dữ liệu đó.

Dùng nó khi monolith thực sự còn là owner. Nếu Invoice Service mới là nơi phải quản lý state invoice, gọi vòng về monolith chỉ để tiếp tục ghi invoice sẽ trì hoãn lần chuyển cần thiết.

Hình 4-30 cho thấy Invoice service gọi Employee API đặt trong monolith thay vì truy cập trực tiếp vào bảng Employee. Nếu sau này Employee trở thành service riêng, Hình 4-31 minh họa việc chuyển API, logic chuyển trạng thái và dữ liệu cùng qua ranh giới mới. Cách này đặc biệt phù hợp khi service mới chủ yếu cần đọc dữ liệu hoặc vẫn để monolith giữ các quy tắc thay đổi state; nó cô lập consumer khỏi schema nội bộ mà chưa cần chuyển quyền sở hữu ngay.


## 30. Lưu dữ liệu mới ở schema mới ngay từ đầu

Trong migration dài, service mới có thể cần dữ liệu cũ mà nó chưa sở hữu; đồng thời nó có thể tạo một loại dữ liệu mới mà monolith chưa từng có. Đừng vì một số query cũ còn phải đọc database chung mà đưa luôn bảng mới vào đó.

Ví dụ, Invoice Service tạm đọc invoice cũ từ monolith nhưng lưu review mới trong schema của mình. Bảng reviewer ánh xạ employee ID sang Invoice ID; đây là dữ liệu mới của Invoice Service, không cần làm shared database lớn thêm. Khi từng nhóm dữ liệu cũ được tách, chuyển chúng theo từng bảng hoặc capability.

Nếu một foreign key của bảng mới trỏ vào database cũ, ghi lại rõ mối quan hệ đó và cách thay thế sau này; không giả vờ engine đang đảm bảo integrity xuyên hai schema vật lý.

Hình 4-32 minh họa Invoice Service đọc invoice cũ trực tiếp từ schema của monolith nhưng ghi dữ liệu review mới vào schema Invoice riêng. Như vậy, dữ liệu cũ có thể được chuyển dần từng bảng, còn tính năng mới không làm database chung lớn thêm. Nếu quan hệ như `review.invoice_id` trỏ sang dữ liệu còn ở monolith, đó là dependency xuyên ranh giới; sau khi chuyển sang engine riêng, một foreign key thông thường không thể được database hai bên cùng cưỡng chế.


## 31. Tách bảng theo owner khi một bảng trộn nhiều context

Phần lớn ví dụ trong chương dùng database quan hệ. Với một số database NoSQL, ràng buộc và thao tác tách schema có thể khác; cần điều chỉnh phần phụ thuộc vào foreign key, nhưng nguyên tắc xác định owner và tách theo ý nghĩa nghiệp vụ vẫn hữu ích.

Hình 4-34 bắt đầu từ bảng `Item` dùng chung cho Catalog và Warehouse: cùng một dòng chứa thông tin mặt hàng lẫn mức tồn kho. Có thể tách thành `CatalogItem` do Catalog quản lý và `StockItem` do Warehouse quản lý. Với migration từng bước, nhóm có thể tách hai bảng ngay trong schema hiện tại trước, rồi mới tách schema. Khi chúng còn chung một schema, foreign key từ SKU của `StockItem` sang `CatalogItem` vẫn có thể được database kiểm tra; nếu cuối cùng chuyển sang hai database riêng, không còn một engine duy nhất cưỡng chế được quan hệ đó. Đừng nhầm một khóa chỉ còn trong code với constraint do database bảo đảm.

Một trường hợp khó hơn là nhiều workflow cùng sửa một cột. Trong Hình 4-35, Customer Management đổi `Customer.Status` từ `NOT_VERIFIED` sang `VERIFIED` khi khách xác nhận email; Finance đổi từ `VERIFIED` sang `SUSPENDED` khi hóa đơn chưa thanh toán. Tuy Finance khởi phát yêu cầu đình chỉ, `Status` vẫn thuộc mô hình khách hàng. Customer service nên giữ state machine và kiểm tra chuyển trạng thái; Finance gửi yêu cầu qua API thay vì tự ghi cột.

Khi xác định owner, hãy nhìn vào ý nghĩa của dữ liệu và quy tắc hợp lệ, không chỉ nhìn package nào đang sửa bảng. Nếu hai trạng thái thực ra biểu diễn hai khái niệm khác nhau—chẳng hạn xác minh danh tính và hạn mức tín dụng—một cột `Status` có thể đang trộn chúng và cần được mô hình hóa lại. Hãy kiểm tra cả quan hệ dữ liệu và đường cập nhật trước khi chuyển bảng.

Hình 4-36 cho thấy Finance gửi yêu cầu suspend qua Customer Management thay vì tự cập nhật bảng. Khi quan hệ và state machine đi qua service boundary, database không còn bảo vệ toàn bộ thay đổi như transaction cũ; phần sau của chương đào sâu hệ quả này.


## 32. Bỏ foreign key chuyển trách nhiệm giữ quan hệ ra khỏi database

Sách mở đầu ví dụ ở physical PDF p190: Catalog lưu album trong `Albums`, còn `Ledger` ghi số tiền thu được từ mỗi đĩa CD cùng mã SKU nhận diện mặt hàng. Hình 4-37 ở trang kế tiếp cho thấy cột `Catalog ID` trong `Ledger` tham chiếu SKU của album. Block R0190 gồm cả bối cảnh này; các bước join và hệ quả về tính toàn vẹn được giải thích tiếp ở §§32–33.

Trong monolith, `Ledger.CatalogID` có thể trỏ tới album trong bảng `Albums`. Foreign key không chỉ từ chối một mã album không tồn tại; nó còn cho database biết quan hệ giữa hai bảng để kiểm tra tính nhất quán và tối ưu phép join. Khi Catalog và Finance chuyển sang hai database riêng, không còn một engine nào kiểm tra quan hệ này cho cả hai phía.

Một cách nghe có vẻ an toàn là trước khi Catalog xóa album, hỏi Finance xem Ledger còn tham chiếu tới nó không. Nhưng sau khi Finance trả lời “không”, một giao dịch mới vẫn có thể ghi `CatalogID` đó trước lúc Catalog xóa. Muốn đóng khoảng đua này, mọi đường tạo tham chiếu phải phối hợp với thao tác xóa—thường cần khóa hoặc coordination xuyên service. Catalog còn phải biết tất cả consumer để hỏi họ, tạo reverse dependency và thêm failure mode. Tác giả khuyên không chọn cách kiểm tra này như cơ chế bảo đảm chung.

Quan hệ nghiệp vụ không biến mất khi foreign key bị bỏ; chỉ có nơi kiểm tra thay đổi. Ta có thể giữ dữ liệu lịch sử, đánh dấu record không còn bán, để consumer xử lý tham chiếu thiếu, hoặc giữ hai phía trong cùng boundary nếu invariant đòi hỏi. Quyết định cần dựa vào ý nghĩa của quan hệ và cách người dùng tra cứu dữ liệu cũ.

## 33. Database join biến thành lời gọi có thể làm query đắt hơn

Hình 4-37 cho thấy báo cáo cuối tháng cần tìm các CD bán chạy nhất. Ví dụ của sách: thay vì chỉ báo “SKU 123 bán 400 bản, thu $1,596”, Finance muốn hiện tên *Born to Run* của Bruce Springsteen. Khi `Ledger` và `Albums` còn trong một database, Finance có thể chạy một `SELECT` để join `Ledger` với `Albums`; database giữ foreign key từ `Catalog ID` tới SKU và thực hiện phép ghép ở bên trong.

Sau khi tách service, Finance truy vấn `Ledger` để lấy `CatalogID`, giá và ngày bán trong tháng, rồi yêu cầu Catalog trả thông tin album tương ứng (Hình 4-38). Logic ghép vẫn cần thiết, nhưng không còn là một phép join cục bộ: Finance thực hiện một query, gọi qua network, rồi nhận kết quả từ Catalog. Ta đổi một lời gọi database thành nhiều bước với latency, timeout và khả năng lỗi riêng. Service boundary có thể đáng giá, nhưng không làm phép ghép miễn phí.

Nếu báo cáo chỉ chạy cuối tháng, kết quả có thể được bulk-load hoặc cache mạnh. Nếu đây là đường đọc thường xuyên, nhiều request cho từng SKU sẽ làm chi phí tăng; bulk endpoint hoặc bản tra cứu cục bộ có thể giảm round trip nhưng đổi freshness và cách vận hành. Sách nêu Jaeger làm ví dụ tracing thời gian của một thao tác đi qua nhiều service. Hãy đo latency thực tế và đặt nó cạnh lợi ích của việc để Catalog tự sở hữu dữ liệu, thay vì mặc định lời gọi service luôn đủ nhanh.

## 34. Xử lý dữ liệu bị xóa như một trường hợp bình thường

Khi Finance hỏi Catalog về một album mà Catalog không còn giữ, đừng mặc định coi đó là lỗi làm sập cả báo cáo. Một cách là để Finance hiển thị “không có thông tin album” cho SKU đó. Với HTTP, `404 Not Found` nói rằng hiện không tìm thấy tài nguyên; `410 Gone` có thể cho biết tài nguyên từng tồn tại nhưng đã bị gỡ. Sự khác biệt giúp điều tra inconsistency và lịch sử xóa.

Nếu consumer cần sao cục bộ, Catalog có thể phát event xóa để Finance cập nhật bản sao; nhưng một distributed state machine cho việc xóa dây chuyền dễ thành quá phức tạp. Một phương án khác là không xóa vật lý: đánh dấu album không còn khả dụng bằng status hoặc chuyển vào bảng lưu trữ (*graveyard*). Finance vẫn có thể đọc metadata lịch sử.

Tác giả đề xuất cân nhắc giữ album và làm cho Finance chịu được bản ghi thiếu—chẳng hạn khi Catalog phục hồi về trạng thái cũ sau corruption. Nếu hệ thống cần tái dựng có chương trình các phiên bản entity trong quá khứ, footnote 5 nói việc quản lý lịch sử trong database quan hệ có thể phức tạp và gợi ý tìm hiểu event sourcing; đó là hướng để nghiên cứu khi nhu cầu lịch sử đủ nặng, không phải yêu cầu cho mọi ứng dụng.

Quan hệ foreign key cũng cần được xét theo aggregate. `Album` và `LedgerEntry` có thể có vòng đời khác nhau nên giữ ledger dù album không còn bán. Ngược lại, `Order` và các `OrderLine` thường là một aggregate: chuyển dòng hàng sang owner riêng có thể phá invariant của order. Nếu hai phía phải đổi cùng nhau, hãy cân nhắc chuyển chúng cùng lúc thay vì giả vờ rằng API call thay thế được transaction.

## 35. Dữ liệu tham chiếu tĩnh có nhiều cách sở hữu

Country code là ví dụ về dữ liệu nhỏ, dùng ở nhiều nơi nhưng ít thay đổi. Hình 4-39 cho thấy Warehouse và Finance cùng đọc một bảng mã quốc gia trong monolith. Trước khi đưa dữ liệu này thành service hay schema chung, cần hỏi mỗi consumer dùng mã đó để làm gì và một bản thiếu hoặc cũ có làm sai nghiệp vụ hay không.

Có thể để mỗi service giữ bản riêng, đặt dữ liệu trong schema do nhiều service đọc, đóng gói thành library/config hoặc làm một reference-data service. Các lựa chọn này khác nhau về tần suất cập nhật, kích thước, cách join, nguồn có thẩm quyền và chi phí coupling. Sách nhấn mạnh việc nhìn vào cách sử dụng; chỉ thấy hai nơi có cùng bảng không có nghĩa chúng phải phụ thuộc chung một nguồn.

## 36. Bản sao cục bộ hợp lý khi lệch nhau không làm sai nghiệp vụ

Hình 4-40 cho thấy Warehouse và Finance có bản `Country Code` riêng. Ví dụ trong sách cho thấy vì sao hai bản có thể lệch mà chưa chắc có lỗi: Warehouse dùng mã quốc gia để ghi nơi sản xuất; nếu họ không nhập CD làm tại South Sudan, việc bản Warehouse chưa biết mã này không ảnh hưởng chức năng của họ. Finance lại cần mã để ghi nhận doanh số cho khách tại South Sudan, nên dữ liệu thiếu có thể cản trở nghiệp vụ của Finance. Cùng một giá trị nhưng mỗi bounded context dùng nó cho việc khác nhau.

Nếu dữ liệu chỉ được dùng bên trong từng service và không tham gia một quy tắc chung, chấp nhận một khoảng lệch có thể rẻ hơn tạo dependency runtime. Có thể chạy background job để rút ngắn khoảng lệch, nhưng job thường xuyên không bảo đảm mọi bản sao giống nhau tại cùng thời điểm. Khi các service phải dùng cùng mã để giao tiếp hoặc tuân thủ cùng invariant, bản sao không quản lý được trở thành rủi ro.

Tác giả khuyên dùng cách này hiếm thôi, chẳng hạn tập dữ liệu lớn mà nhiều service không cần nhìn chính xác cùng một giá trị; mapping postal code ở UK được nêu như ví dụ dữ liệu lớn, được cập nhật định kỳ. Nếu một khác biệt có thể làm sai nghĩa vụ pháp lý hoặc hợp đồng giữa hai service, đừng chọn duplicate chỉ vì đọc local nhanh hơn. Tại thời điểm cuốn sách được viết, tác giả cũng dùng việc South Sudan được công nhận năm 2011 để minh họa tần suất đổi thấp; đây là mốc trong ví dụ của sách, không phải cam kết rằng country-code data hiện nay không thay đổi.

## 37. Schema tham chiếu chung là hợp đồng có version

Nếu các service cần một nguồn chuẩn cho country code, có thể đặt dữ liệu trong một schema reference riêng thay vì tạo service. Hình 4-41 cho thấy Warehouse và Finance đọc cùng bảng `Country Code`, trong khi mỗi service vẫn giữ schema nghiệp vụ riêng. Cách này tránh bản sao lệch và hữu ích khi dữ liệu lớn hoặc consumer cần join trực tiếp.

Muốn join schema nghiệp vụ với schema reference, chúng thường phải ở cùng database engine vật lý. Điều đó giữ dependency vận hành và failure domain chung; ranh giới logic rõ hơn nhưng không có nghĩa các engine độc lập.

Vì nhiều service phụ thuộc vào cấu trúc này, hãy xem schema như một interface: có owner, quyền truy cập, version và quy trình thay đổi. Nếu đổi tên cột làm hỏng các query của nhiều service, schema đã là public contract dù không có HTTP endpoint. Chỉ chọn hướng này khi lợi ích của một nguồn đọc chung hoặc join đáng giá hơn coupling vật lý.

## 38. Library hoặc config phù hợp với dữ liệu nhỏ và ít thay đổi

Cuốn sách dùng country code làm ví dụ: tại thời điểm viết, danh sách theo ISO 3166-1 có 249 mục. Hình 4-42 cho thấy mỗi service dùng cùng một thư viện Java chứa `Country` enum. Với một tập nhỏ và hiếm thay đổi, thư viện giúp đọc local mà không thêm network request; Kief Morris được dẫn lại với tiêu chí phù hợp là dữ liệu nhỏ, ít đổi hoặc có đủ thông báo trước. Size quần áo và số đo inseam là ví dụ tương tự. Cách này còn giả định các service có thể dùng chung thư viện; nhiều tech stack khác nhau có thể khiến một library duy nhất không phù hợp.

Điểm khó xuất hiện khi các service phải nhận cùng một thay đổi ngay lập tức. Nếu country code mới yêu cầu mọi service dùng bản mới, ta phải redeploy tất cả cùng lúc—một lock-step release trái với mục tiêu deploy độc lập. Randy Shoup kể Stitch Fix từng thêm một màu mới vào dataset: mọi service dùng kiểu dữ liệu ấy phải cập nhật, nhưng thời gian báo trước đủ dài giúp các nhóm triển khai dần. South Sudan trở thành quốc gia độc lập vào tháng 7/2011, sáu tháng sau cuộc trưng cầu dân ý; sách dùng khoảng báo trước đó để minh họa cách phối hợp cập nhật country code. Hình 4-43 cho thấy Warehouse vẫn dùng `CountryCodes-v1.jar` thiếu South Sudan trong khi Finance đã dùng v2, nên production có thể chạy các phiên bản khác nhau. Dù có thời gian báo trước, ta vẫn không thể bảo đảm mọi consumer đã cập nhật cùng version.

Một biến thể đơn giản là lưu data trong file properties hoặc JSON thay vì code. Cả thư viện lẫn config đều cần chỉ rõ version/thời điểm dữ liệu để biết service nào đang dùng bản nào. Footnote 6 xác định chuẩn country code là ISO 3166-1; footnote 7 dẫn Kief Morris về phạm vi phù hợp của shared library.

## 39. Tạo reference-data service chỉ khi nó có trách nhiệm thật

Hình 4-44 gom country code vào một service. Cách này phù hợp khi có owner quản lý lifecycle và endpoint cập nhật; service có thể giữ 249 mục trong memory, không nhất thiết cần datastore. Nó còn có thể phát event khi mapping đổi để consumer làm mới cache (Hình 4-45). Với dữ liệu ít đổi, cache ở client và TTL có thể đã đủ; không phải mọi lần đọc đều cần gọi service thật.

Lợi ích phải được đặt cạnh chi phí: network dependency, latency, deployment, alert và công xin môi trường. Tác giả kể một dự án ở ngân hàng lớn tại Anh cần gần một năm và hơn mười nhóm phê duyệt trước release đầu tiên; trong môi trường như vậy, một service chỉ phục vụ country code có thể không đáng. Nếu service template hoặc nền tảng serverless giúp đưa API đơn giản lên production trong một ngày, chi phí sẽ khác nhiều. Footnote 7 dẫn Kief Morris, *Infrastructure as Code: Managing Servers in the Cloud* (2016), trong câu chuyện về công sức provisioning và phê duyệt.

Một reference-data service có lý do rõ hơn khi code của nó thật sự giữ state machine và quy tắc cập nhật, cung cấp API thay đổi, phát event, hoặc làm endpoint dễ stub khi test. Azure Cloud Functions và AWS Lambda được nêu như ví dụ nền tảng Function-as-a-Service cho API đơn giản; đây là ví dụ của sách, không phải yêu cầu phải dùng công nghệ đó. Trước khi tạo service, hỏi liệu local copies, library hay schema có giải quyết nhu cầu với ít coupling hơn không.

## 40. Chọn cách lưu reference data bằng nhu cầu thật

Các lựa chọn không tạo thành một thứ bậc cố định. Hãy bắt đầu bằng câu hỏi dữ liệu cần đồng nhất đến mức nào và consumer dùng nó ra sao:

| Nhu cầu chính | Hướng có thể bắt đầu | Điều phải chấp nhận |
| --- | --- | --- |
| Tập nhỏ, đổi hiếm, lệch version tạm thời không ảnh hưởng | Library hoặc config | Mỗi service có thể chạy version khác nhau; phải quan sát version |
| Tập lớn hoặc phức tạp, service cần đọc/join local | Bản riêng trong schema của từng service | Phải có cách cập nhật; một số bản có thể lệch |
| Nhiều service phải đọc cùng một cấu trúc hoặc cần SQL join | Schema reference chung | Schema là contract và thường cần chung database engine |
| Data có lifecycle, rule cập nhật, API hoặc event thuộc một owner | Reference-data service | Thêm network và chi phí vận hành; không nên tạo nếu lợi ích quá nhỏ |

Ở phần “What would I do?”, tác giả chọn library cho dữ liệu đơn giản, ít và không cần đồng nhất mọi service tại mọi thời điểm; với tập phức tạp hoặc lớn hơn, ông nghiêng về database local cho từng service. Nếu các service buộc phải nhất quán với nhau, ông nghiêng về một service sở hữu dữ liệu. Schema chung vẫn có thể là lựa chọn nếu một service riêng quá tốn kém để biện minh. Hãy để mức đồng nhất nghiệp vụ và chi phí triển khai quyết định, không để mong muốn “không có dữ liệu trùng” tự quyết định thay.

## 41. Transaction ACID vẫn còn, nhưng atomicity xuyên service không còn

Database transaction giúp thay đổi dữ liệu dễ lý luận hơn: các thao tác trong transaction cùng hoàn tất hoặc cùng bị hủy, giúp state không dừng giữa một thay đổi. ACID mô tả bốn thuộc tính:

- **Atomicity:** mọi thao tác cùng thành công hoặc không thao tác nào được áp dụng.
- **Consistency:** transaction đưa dữ liệu từ một trạng thái hợp lệ sang trạng thái hợp lệ khác, theo constraint và rule của ứng dụng.
- **Isolation:** transaction đồng thời không nhìn thấy các thay đổi trung gian chưa commit của nhau, theo isolation level được chọn.
- **Durability:** sau khi commit thành công, dữ liệu vẫn tồn tại qua sự cố hệ thống mà database cam kết chịu được.

Không phải database nào cũng cung cấp cùng phạm vi ACID. Đoạn sách mô tả bối cảnh khi viết: tác giả nói các relational database ông đã dùng có transaction ACID, còn một số NoSQL khi đó giới hạn atomicity ở một document. Footnote 8 ghi MongoDB 4.0 vừa bổ sung multi-document transactions; đó là chi tiết theo thời điểm xuất bản, không nên dùng làm bảng so sánh năng lực database hiện nay. Footnote 9 khuyên đọc *Designing Data-Intensive Applications* để học sâu hơn; sách này bàn transaction ở phạm vi riêng.

Ví dụ onboarding ở tr.205 đổi `Customer.Status` từ `PENDING` sang `VERIFIED` và xóa dòng tương ứng khỏi `PendingEnrollments`. Hình 4-46 đặt cả hai thay đổi trong một transactional boundary: hoặc cả hai commit hoặc không thay đổi nào được áp dụng. Hình 4-47 tách Customer và Enrollment thành hai boundary với hai transaction; lúc này một bên có thể commit còn bên kia lỗi. Chú thích tiếng Anh của Hình 4-47 ghi Invoice/Order, nhưng hình và đoạn văn xung quanh đều nói Customer/PendingEnrollments; đây là ví dụ đang được minh họa. Phần mất trước tiên khi tách là atomicity xuyên boundary; consistency, isolation và durability bên trong mỗi database không tự biến mất.

Hãy xác định trạng thái trung gian nào có thể xuất hiện và quy trình xử lý nó ra sao. Ranh giới transaction là một phần của ranh giới dữ liệu: nếu hai thay đổi luôn phải commit cùng nhau, có thể chúng chưa nên thuộc hai owner độc lập.

## 42. Two-phase commit xin phiếu trước rồi mới ra quyết định

2PC có hai pha. Hình 4-48 minh họa pha bỏ phiếu: coordinator hỏi từng participant xem nó có thể thực hiện thay đổi không. Participant chưa ghi thay đổi ngay; nó cam kết rằng mình vẫn có thể thực hiện sau. Để giữ lời hứa đó, Worker A có thể phải khóa đúng record Customer để thao tác khác không xóa record hoặc làm điều kiện đổi mất hiệu lực. Nếu có participant bỏ phiếu không đồng ý, coordinator gửi abort để các bên dọn trạng thái cục bộ và nhả lock. Nếu tất cả đồng ý, coordinator bước sang pha commit và gửi quyết định để participant áp dụng thay đổi; Hình 4-49 cho thấy pha này.

“Đồng ý” ở pha đầu không phải kết quả cuối cùng. Một participant phải còn giữ khả năng thực hiện lời hứa khi commit đến. Vì coordinator gửi commit riêng tới từng participant, các thay đổi không xuất hiện cùng một thời điểm: người đọc ngoài coordinator có thể thấy Customer đã đổi nhưng PendingEnrollments chưa bị xóa. Cửa sổ đó làm mất isolation mà ta thường mong đợi ở một transaction. Participant bỏ phiếu đồng ý nhưng không trả lời khi được yêu cầu commit cũng tạo ra trạng thái khó xử lý; một số lỗi có thể tự phục hồi, một số trường hợp phải tháo gỡ thủ công.

Đây là một thuật toán phối hợp có giả định và failure mode cụ thể, không phải một wrapper giúp transaction local tự nhiên chạy xuyên service.

## 43. 2PC giữ lời hứa bằng cách giữ tài nguyên và thời gian

Ở cốt lõi, 2PC điều phối các distributed lock giữa nhiều participant. Deadlock đã khó xử lý trong một process; khi lock nằm ở nhiều nơi, coordinator và participant còn phải trao đổi qua mạng. Nhiều participant hơn, latency cao hơn, phạm vi ghi lớn hơn hoặc operation kéo dài đều làm transaction chậm hơn và giữ tài nguyên lâu hơn. Vì vậy 2PC thường chỉ được dùng cho operation rất ngắn; participant im lặng sau khi đã vote còn có thể buộc đội vận hành khôi phục thủ công.

Hình 4-49 giúp thấy commit message có thể đến từng bên ở các thời điểm khác nhau; không nên mặc định người đọc ngoài coordinator không thấy trạng thái trung gian. Đây là vấn đề riêng với câu hỏi ai đã commit: nó chạm trực tiếp vào isolation và thời gian giữ lock, chứ không chỉ là thêm một round trip.

Trong chương này, tác giả khuyến nghị tránh dùng distributed transaction như 2PC để phối hợp thay đổi giữa các microservice. Nếu một nhóm state và invariant chỉ có thể được giữ đúng bằng transaction ACID, hãy để data cùng chức năng quản lý nó trong một database và một service (hoặc monolith); có thể tách một phần khác trước rồi quay lại bài toán khó sau. Đây là khuyến nghị của chương cho việc phân rã microservice, không phải khẳng định rằng mọi hệ thống hay giao thức đều không bao giờ dùng 2PC.

## 44. Saga tách quy trình dài thành các transaction cục bộ

Saga được đề xuất ban đầu để xử lý long-lived transaction (LLT): một quy trình kéo dài từ phút, giờ tới ngày nhưng vẫn cần cập nhật database. Footnote 10 dẫn bài gốc của Hector Garcia-Molina và Kenneth Salem, “Sagas,” *ACM SIGMOD Record* 16(3), 1987, tr.249–259. Nếu giữ một database transaction suốt vòng đời đó, nhiều row hoặc cả table có thể bị khóa trong thời gian dài. Tách quy trình thành các transaction ngắn, độc lập làm giảm phạm vi và thời gian giữ lock, từ đó giảm contention. Cùng mô hình này có thể phối hợp thay đổi qua nhiều service.

Một Saga mô hình hóa nghiệp vụ thành chuỗi bước rõ ràng. Mỗi service thay đổi state trong transaction local của nó, rồi quy trình tiến sang bước sau. Cách này tránh giữ lock xuyên nhiều service hoặc nhiều giờ, nhưng Saga không phải một transaction ACID khổng lồ: từng subtransaction có thể có atomicity cục bộ; toàn bộ Saga thì không. Saga cho ta đủ thông tin để biết quy trình đang ở đâu và suy luận cách xử lý trạng thái đó; đội ngũ vẫn phải quyết định ý nghĩa nghiệp vụ của bước tiếp theo.

Trong Hình 4-50, order fulfillment lần lượt kiểm tra và giữ hàng ở Warehouse, lấy tiền qua Payment Gateway, cộng điểm ở Loyalty, rồi đóng gói và gửi hàng qua Warehouse. Mỗi thao tác là một bước nghiệp vụ riêng; thay đổi trong từng service có thể được commit bằng transaction ACID cục bộ. Hình 4-51 cho thấy lỗi xảy ra ở bước đóng gói vì món hàng không tìm thấy, sau khi giữ hàng, thu tiền và cộng điểm đã thành công. Lúc này hệ thống đã có các hiệu ứng đã commit và không thể giả vờ toàn bộ quy trình chưa từng chạy.

Khi một bước lỗi sau khi các transaction trước đã commit, những hiệu ứng đó vẫn là state thật mà quy trình phải xử lý. [Bài Saga: compensation và business invariant](/vi/notes/system-design/sagas-compensation-and-business-invariants/) đi sâu vào cách mô hình hóa và phục hồi các quy trình như vậy.

Saga làm business process tường minh hơn. Đổi lại, ta phải lưu được tiến trình, xử lý lỗi và biết cách khôi phục từng trạng thái. Phần tiếp theo phân biệt phục hồi lùi bằng compensation với phục hồi tiến bằng retry; một workflow có thể kết hợp cả hai theo quy tắc nghiệp vụ.

Ví dụ FTGO trong *Microservices Patterns* bắt đầu từ một transaction `createOrder()` duy nhất trong monolith, rồi tách nó thành các local transaction: monolith tạo Order ở `APPROVAL_PENDING` và xác nhận consumer; Kitchen Service kiểm tra đơn và tạo Ticket ở `CREATE_PENDING`; monolith authorize thẻ và chuyển Order sang `APPROVED`; cuối cùng Kitchen Service chuyển Ticket sang `AWAITING_ACCEPTANCE`. Mỗi bước commit riêng, nên state trung gian là một phần thật của mô hình, không phải trạng thái ẩn bên trong một transaction toàn cục.

Các tên gọi giúp nói chính xác về lỗi: một *compensatable transaction* có thể cần một transaction bù; *pivot transaction* là điểm quyết định mà trước đó saga có thể hủy, còn sau khi thành công thì quy trình phải tiến tới hoàn tất; các *retriable transaction* theo sau pivot được thiết kế để retry cho tới khi thành công. *Countermeasure* xử lý việc các saga không có isolation đầy đủ; một *semantic lock* là cờ trên record báo rằng saga đang cập nhật nó. Các thuật ngữ này mô tả vai trò trong một workflow, không tự tạo ra bảo đảm khi hệ thống gặp lỗi.

## 45. Compensation là semantic rollback, không xóa được lịch sử

### Phục hồi Saga: đi lùi, đi tiếp hoặc kết hợp

Khi một bước lỗi, phục hồi lùi (backward recovery) chạy các giao dịch bù để xử lý những thay đổi đã commit trước đó. Phục hồi tiến (forward recovery) tiếp tục từ chỗ lỗi bằng cách retry bước chưa hoàn tất; muốn retry sau khi process dừng, hệ thống phải lưu đủ thông tin để biết cần tiếp tục từ đâu và với dữ liệu nào. Tùy ý nghĩa nghiệp vụ, ta có thể chọn một hướng hoặc kết hợp hai hướng. Trong ví dụ fulfillment, lỗi đóng gói có thể dẫn tới hủy đơn hoặc chuyển sang back order; đó là quyết định nghiệp vụ, không phải lựa chọn do Saga tự suy ra.

Compensation là transaction mới nhằm đưa hệ thống tới trạng thái nghiệp vụ chấp nhận được sau những bước đã commit. Nó không thể “unsend” email hoặc làm như khoản tiền chưa từng bị trừ; có thể phải gửi email sửa sai hoặc tạo giao dịch hoàn tiền riêng. Bản ghi của saga đã hủy vẫn có thể cần giữ cho audit và hỗ trợ khách hàng.

Trong ví dụ tạo Order, nếu bước tạo Ticket thất bại sau khi Order đã được ghi, saga có thể cần bù cho Order đầu tiên. Trạng thái `APPROVAL_PENDING` không phải compensation: đó là semantic lock cho biết Order chưa được duyệt và giúp những đoạn code khác tránh xử lý nó như đơn hoàn tất. Thêm trạng thái này vào monolith có thể đòi sửa nhiều command và nơi đọc Order. Đổi thứ tự extraction để transaction của monolith làm pivot có thể chuyển nhu cầu compensation sang service mới; quyết định đó cần dựa trên thứ tự lỗi và quy tắc nghiệp vụ, không phải chỉ để né thay đổi code cũ.

Trong Figure 4-52 của Newman, sau lỗi đóng gói, Warehouse nhả hàng đã giữ, Payment Gateway hoàn tiền và Loyalty thu hồi điểm. Đây là transaction mới có thể để lại lịch sử; email đã gửi cũng không thể thu hồi, nên hệ thống có thể phải gửi email sửa sai. Bản ghi order bị hủy vẫn có thể hữu ích cho audit và hỗ trợ khách hàng.

Figure 4-53 sắp lại fulfillment để chỉ cộng điểm sau khi gói hàng đã được gửi. Nếu bước đóng gói hoặc gửi thất bại, chưa có điểm nào được cộng nên không cần compensation cho Loyalty. Khi quy tắc nghiệp vụ cho phép, đưa bước dễ thất bại lên trước giúp quy trình dừng trước khi tạo thêm hiệu ứng cần bù; ngược lại, nếu một compensation khó thực hiện, ta có thể cân nhắc đưa bước tương ứng về sau để một số lỗi xảy ra trước khi bước đó chạy. Mọi thay đổi thứ tự vẫn phải giữ nguyên ý nghĩa nghiệp vụ.

Có lỗi nên đi tiếp thay vì hủy: nếu hãng vận chuyển chưa có chỗ hôm nay, hệ thống có thể retry dispatch rồi chuyển cho người xử lý khi retry không giải quyết được. Vì vậy, một Saga có thể phối hợp phục hồi lùi và phục hồi tiến theo từng lỗi.

Chỉ gọi compensation là rollback sau khi nói rõ cái gì được bù, cái gì không thể hoàn tác, và ai theo dõi phần bù thất bại.

## 46. Orchestration và choreography đặt kiến thức quy trình ở hai nơi khác nhau

Hai hình của Newman cho thấy cùng một order fulfillment nhưng tổ chức kiến thức khác nhau. Figure 4-54 đặt thứ tự bước trong `Order Processor`; Figure 4-55 để các service phản ứng với event của bước trước.

Trong **orchestration**, `Order Processor` gọi Warehouse, Payment Gateway và Loyalty bằng request/response, chọn bước kế tiếp, và quyết định cách xử lý khi một lời gọi thất bại — chẳng hạn có cần chạy compensation hay không. Nhìn vào orchestrator giúp ta hiểu quy trình đang chạy ra sao, nhưng nó phải biết các service tham gia nên tạo domain coupling. Nếu business rule bị dồn vào orchestrator, service sở hữu dữ liệu trở thành nơi thực thi thụ động. Mỗi service vẫn cần giữ state machine và hành vi cục bộ; các orchestrator riêng cho đặt hàng, trả hàng hoặc nhập kho có thể dùng lại năng lực của Warehouse mà không gom mọi luồng vào một chỗ.

Sách cũng đánh giá BPM tools một cách dè dặt: giả định người không viết code sẽ tự thiết kế flow thường không đúng với kinh nghiệm tác giả; một số công cụ dùng GUI, khó version control hoặc khó kiểm thử. Nếu developer triển khai quy trình, tác giả đề xuất quản lý flow bằng code, rồi dựng hình từ code nếu cần onboarding hoặc theo dõi vận hành. Sách ghi nhận phản hồi về các công cụ BPM thân thiện với developer còn trái chiều, dù chúng đã hữu ích với một số nhóm. Camunda và Zeebe là các ví dụ framework mã nguồn mở hướng tới developer microservice được nêu tại thời điểm xuất bản, không phải lựa chọn mặc định.

Trong **choreography**, service nhận event mà nó quan tâm và tự làm phần việc của mình. Figure 4-55 đi theo chuỗi event `Order Placed` → `Stock reserved` → `Payment taken` → `Points awarded` → `Order shipped`, do Warehouse, Payment Gateway, Loyalty rồi Warehouse phát ra. Nếu không đủ hàng, Warehouse có thể phát event `Insufficient Stock` để đưa order vào nhánh hủy. Event được broadcast thay vì gửi tới một service đã định trước. Một topic cho phép nhiều consumer nhận cùng loại event; Recommendation có thể nghe `Order Placed` để xây dữ liệu gợi ý nhạc mà không cần fulfillment biết service đó tồn tại. Các participant ít phụ thuộc trực tiếp hơn, nhưng luồng và state Saga bị phân tán, khó thấy một nơi đang bị kẹt hoặc cần compensation.

Có thể gắn cùng một correlation ID vào mọi event của Saga rồi dựng projection trạng thái bằng cách đọc event history. View này giúp người vận hành hoặc một quy trình tự động biết mỗi order đã đến đâu, thậm chí tự khởi chạy hành động xử lý khi participant không tự giải quyết được vấn đề. Trong mô hình của sách, message broker quản lý broadcast đáng tin cậy và delivery bền vững tới các subscriber; topic cho phép các bên quan tâm nhận event mà không cần biết event đến từ đâu. Projection vẫn là thành phần diễn giải lịch sử event thành trạng thái nghiệp vụ có thể tra cứu.

Hai kiểu có thể phối hợp trong cùng một Saga: chẳng hạn, fulfillment lớn dùng choreography giữa service nhưng riêng flow đóng gói và giao hàng bên trong Warehouse lại orchestration. Khi trộn, vẫn cần một cách rõ ràng để dựng lại các bước đã xảy ra và khôi phục lỗi. Newman nghiêng về choreography vì theo kinh nghiệm của ông, lợi ích giảm coupling thường xứng đáng với độ phức tạp theo dõi tăng thêm; đó là quan điểm của tác giả, không phải luật áp dụng cho mọi đội.

Newman còn xét ranh giới đội ngũ: nếu một team sở hữu toàn bộ Saga, ông khá thoải mái với orchestration vì phần coupling đó nằm trong cùng phạm vi quản lý. Nếu nhiều team cùng làm quy trình, ông ưu tiên choreography được phân rã để chia trách nhiệm và giúp các team làm việc độc lập hơn. Đây là kinh nghiệm của tác giả, không phải quy tắc chọn pattern cho mọi tổ chức.

Footnote 12 dẫn tới ý tưởng nested Saga để mô hình hóa quy trình phức tạp hơn, nhưng Newman nói phần này nằm ngoài phạm vi cuốn sách: Hector Garcia-Molina và cộng sự, “Modeling Long-Running Activities as Nested Sagas,” *Data Engineering* 14, số 1 (tháng 3/1991), tr.14–18. Ở đây chỉ ghi nhận đây là hướng đọc tiếp, không suy rộng cơ chế nested Saga từ đoạn giới thiệu.

## 47. Worked example: chuyển bảng Billing mà không để hai primary

Giả sử monolith sở hữu bảng `Invoice` với `invoice_id`, `customer_id`, `amount`, `status`, `updated_at`. Ta muốn chuyển invoice sang Billing Service nhưng vẫn cần xử lý giao dịch. Đặt phiên bản của invoice hoặc watermark theo thay đổi để phân biệt dữ liệu cũ/mới; quy trình dưới đây là một ví dụ thiết kế, không phải số liệu từ sách.

1. **Backfill:** chụp snapshot tại watermark `W0` và nạp các invoice sang database mới. Monolith vẫn nhận write và là authority.
2. **Catch-up:** áp dụng CDC/event sau `W0`, dedupe theo event ID và bỏ qua version cũ hơn. Đo lag, lỗi mapping và lượng record chưa đối soát.
3. **Write mirror:** monolith tiếp tục là writer có thẩm quyền; outbox hoặc CDC cập nhật bản mới. Service mới đọc shadow để so kết quả, nhưng chưa cho người dùng dựa vào nó.
4. **Cutover:** sau khi catch-up bằng 0 hoặc trong ngưỡng cho phép, chuyển một cohort đọc từ service mới. Sau đó chuyển quyền ghi theo một bước có fencing/version rõ. Database mới thành authority; database cũ chỉ nhận mirror trong cửa sổ rollback.
5. **Retire:** khi consumer, report và đối soát đều cho thấy không còn caller cũ, dừng mirror, thu hồi credential và xóa bảng cũ theo lịch có thể khôi phục.

Ở mỗi giai đoạn, chỉ một bên được quyền quyết định write có hiệu lực. Hai bản có thể tồn tại, nhưng không nên để hai writer độc lập cùng tin mình là nguồn chuẩn.

## 48. Đổi điều kiện: lag tăng thì không được cutover chỉ vì backfill đã xong

Giả sử snapshot đã copy đủ, nhưng CDC đang trễ 20 phút trong lúc invoice được cập nhật liên tục. Số hàng bằng nhau không chứng minh trạng thái bằng nhau; backfill có thể hoàn tất trong khi thay đổi mới chưa tới.

Dừng mở rộng cohort, giữ monolith làm authority, điều tra consumer lag và lỗi mapping, rồi catch-up và đối soát lại. Nếu ngưỡng freshness của Billing thấp hơn 20 phút, cutover chưa đáp ứng yêu cầu. Nếu đã cutover rồi, rollback cần dừng write mới, chờ hoặc đối soát mirror, xác nhận version cao nhất và chỉ chuyển writer sau khi dữ liệu an toàn.

Câu hỏi vận dụng: điều gì ngăn hai database cùng trở thành nguồn sự thật? Câu trả lời là một owner ghi duy nhất trong từng giai đoạn, quyền writer được fencing, version/idempotency có thể kiểm chứng, cùng điều kiện chuyển quyền và reconciliation. Một feature flag tự nó không tạo ra những bảo đảm ấy.

## 49. Đọc thêm và phạm vi nguồn

Ở góc nhìn dữ liệu, phần tổng kết Chương 13 nhấn mạnh rằng tách hành vi phải đi cùng một quyết định rõ về dữ liệu: service nào được ghi từng field, service nào cần bản đọc, và monolith cần giữ schema cũ trong bao lâu. Delivery Service có thể sở hữu lịch giao trong khi sao chép lịch về schema cũ để caller chưa chuyển vẫn đọc được. Theo dõi các reader và dừng replication khi chúng đã rời schema cũ; việc logic cũ không còn xử lý lệnh ghi chưa đủ để kết luận replica cũng có thể bỏ. Tách Order History Service về sau có thể loại bỏ nhu cầu sao chép ngược này. Thứ tự tách còn ảnh hưởng tới saga và compensation nếu một nghiệp vụ xuyên ranh giới vẫn buộc monolith tham gia; xem §§12–13 và §§41–46.

Phần kết Chương 4 quay lại cách làm tăng dần: tìm seam phù hợp, tách hệ thống thành các bước có thể quản lý rồi xử lý vấn đề mới nảy sinh ở ranh giới service. Tách hệ thống có thể tốn công và tạo thêm vấn đề phối hợp, nhưng chia nhỏ giúp đội ngũ kiểm soát từng bước thay vì xem migration như một lần thay đổi lớn. Liên hệ nguyên tắc này với §§12–25 về thứ tự và cách tách ownership, cùng §§41–46 về transaction và Saga.

- Sam Newman, *Monolith to Microservices: Evolutionary Patterns to Transform Your Monolith*, chương 4, PDF tr. 142–223: shared database, view, wrapper service, database-as-a-service interface, ownership, synchronization, tracer write, thứ tự tách, schema patterns, foreign key, static reference data, transaction và Saga. Tr.222 bàn ảnh hưởng của ranh giới team lên lựa chọn orchestration/choreography và đánh đổi giữa Saga với distributed transaction; tr.222–223 tóm tắt decomposition theo seam và từng bước.
- Chris Richardson, *Microservices Patterns*, chương 13, PDF tr. 458–502: service và monolith cộng tác, replica/query API, split entity/table, saga, Delivery Service và integration glue. W158 giải thích sâu hơn về strangler, facade, ACL và chuyển hành vi.

Các ví dụ Danish medical records, Square, MusicCorp và fulfillment giữ vai trò minh họa trong sách. Ví dụ Billing ở §47–48 là giả định giảng dạy để trace một migration; watermark, event ID, version và ngưỡng lag cần được chọn theo hệ thống thực tế.

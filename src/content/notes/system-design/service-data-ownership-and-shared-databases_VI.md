---
title: "Data ownership và database dùng chung"
category: "System Design"
tags: ["system-design", "microservices", "data-ownership", "shared-database", "database-decomposition"]
description: "Xác định service nào chịu trách nhiệm cho dữ liệu, hiểu database dùng chung tạo coupling ra sao, và chuyển quyền sở hữu mà không biến migration thành một lần cắt chuyển mù."
updated: 2026-11-28
translationKey: "system-design/service-data-ownership-and-shared-databases"
draft: false
---

`Checkout Service` và `Refund Service` cùng có quyền ghi vào bảng `payments`. Lúc đầu cách này tiện: Checkout tạo khoản thanh toán, còn Refund cập nhật trạng thái khi hoàn tiền. Nhưng hai đội đang cùng thay đổi một state machine. Nếu quy tắc “tổng tiền hoàn không vượt quá tiền đã thu” chỉ được kiểm tra ở một trong hai service, một luồng có thể làm điều mà luồng kia không biết là bất hợp lệ. Khi bảng `payments` đổi cấu trúc, cả hai bên còn phải được tìm thấy, kiểm tra và phát hành cùng lúc.

Database dùng chung thường bắt đầu bằng một nhu cầu hợp lý: nhiều phần của sản phẩm cần cùng dữ liệu. Câu hỏi kiến trúc không phải là có được phép đọc cùng một dữ liệu hay không. Câu hỏi là ai quyết định dữ liệu đó có ý nghĩa gì, ai được ghi sự thật chính thức, và consumer nhận dữ liệu qua một hợp đồng nào.

Bài này theo dấu một khoản payment từ lúc được tạo tới lúc hoàn tiền để phân biệt quyền sở hữu logic với nơi đặt máy chủ, shared schema với bản sao đọc, và giao dịch cục bộ với quy trình qua nhiều service. Ta cũng sẽ đi qua các bước để tách một database đang bị nhiều consumer truy cập. [Bounded context và quyền sở hữu dữ liệu](/vi/notes/system-design/bounded-contexts-and-domain-ownership/) giải thích cách tìm ranh giới nghiệp vụ; bài này tập trung vào hậu quả của ranh giới đó trong database và khi triển khai.

## 1. Quyền sở hữu dữ liệu nghĩa là ai giữ quy tắc cuối cùng

Một service **sở hữu** dữ liệu khi nó chịu trách nhiệm cho vòng đời và các chuyển trạng thái hợp lệ của dữ liệu ấy. Quyền sở hữu không chỉ là nơi có một bảng cùng tên. Nó bao gồm các quyết định như:

- Khi nào một payment được tạo, authorize, capture, refund hay đánh dấu disputed?
- Những trạng thái nào được phép đi tiếp, và điều kiện nào phải đúng trước khi ghi?
- Ai sửa schema, index, constraint và quy trình migration?
- Consumer nào có thể yêu cầu thay đổi, và kết quả nào họ được phép quan sát?

Trong ví dụ này, `Payment Service` là nơi quyết định các chuyển trạng thái payment. Checkout có thể yêu cầu authorize khoản tiền; Refund có thể yêu cầu hoàn tiền. Hai service sở hữu quy trình order và refund của riêng mình, nhưng không vì thế mà cùng sở hữu một bản ghi payment. Yêu cầu đi qua interface của Payment Service; Payment Service kiểm tra trạng thái hiện tại, áp dụng quy tắc của nó và ghi kết quả vào database của mình.

Interface đó nên nói bằng ngôn ngữ công việc của consumer, chẳng hạn “authorize khoản thanh toán” hoặc “hoàn một phần tiền”, chứ không yêu cầu consumer gửi tên bảng hay câu truy vấn để tự sửa database của owner. Nếu API chỉ giấu kết nối mạng nhưng vẫn phơi cấu trúc bảng và query engine, consumer vẫn phụ thuộc vào cách lưu trữ nội bộ. Contract theo capability giúp owner đổi database hoặc tổ chức lại schema mà không kéo theo mọi consumer; xem thêm [mô hình dữ liệu API và JSON Schema](/vi/notes/go/api-data-models-json-and-schemas/).

Quyền sở hữu không có nghĩa service phải giữ mọi dữ liệu mà consumer cần đọc. Checkout có thể lưu một **bản chiếu đọc** như `payment_status` để hiển thị màn hình đơn. Bản chiếu đó giúp query nhanh, nhưng nó không có quyền sửa trạng thái payment chính thức. Nếu bản chiếu đang chậm, Checkout phải thể hiện rằng kết quả đang chờ hoặc làm mới nó; tự ghi `CAPTURED` vào bản sao không thể thu tiền thật hay biến payment thành đã capture.

| Câu hỏi | Dữ liệu chính thức của owner | Bản sao/query model của consumer |
| --- | --- | --- |
| Ai quyết định chuyển trạng thái? | Service sở hữu state machine | Không quyết định trạng thái của owner |
| Ai được ghi? | Owner và những thao tác owner chấp nhận | Consumer cập nhật bản sao của chính nó |
| Dữ liệu có thể chậm không? | Theo cam kết của giao dịch owner | Có thể chậm nếu được cập nhật bất đồng bộ |
| Có thể xóa hay đổi schema tùy ý không? | Owner quản lý nhưng phải giữ contract đã công bố | Consumer thay đổi theo nhu cầu query của nó |

Một consumer có thể lưu `payment_id`, `amount` hoặc trạng thái cuối của khoản tiền nếu những trường đó cần cho lịch sử của chính nó. Điều đó tạo một mô hình dữ liệu thuộc consumer, không cấp quyền ghi vào bản gốc. Cần phân biệt “bản ghi này có trong database của tôi” với “tôi có quyền quyết định sự thật mà bản ghi đại diện”.

## 2. Database dùng chung kết nối cả schema lẫn hành vi

Hãy xem tình huống xấu hơn: Checkout, Refund và một job đối soát đều cập nhật cùng hàng `payments`. Ba bên có thể cùng gọi `UPDATE payments SET status = ...`, nhưng không nhất thiết hiểu cùng một điều về `status`. Refund có thể coi `AUTHORIZED` là có thể hoàn; đối soát có thể đổi nó sang `DISPUTED`; Checkout có thể ghi đè trạng thái dựa trên response cũ.

MusicCorp cho một ví dụ khác về coupling cấu trúc: Helpdesk, website đăng ký và Warehouse cùng truy cập Customer Database. Khi cấu trúc khách hàng đổi, cả ba consumer có thể phải sửa và chạy regression test; đội sở hữu database phải biết những ai đang phụ thuộc vào bảng đó. Nếu mỗi bên tự truy vấn và tự thực hiện quy tắc cập nhật khách hàng, dùng chung hàng dữ liệu cũng không khiến hành vi nghiệp vụ được dùng chung. Các consumer còn bị buộc vào cách biểu diễn và công nghệ database mà schema đó yêu cầu.

Rủi ro không chỉ là cột bị đổi tên. Những consumer truy cập database trực tiếp thường phụ thuộc đồng thời vào:

- Tên bảng, cột, kiểu dữ liệu, nullability, khóa chính, khóa ngoại và index.
- View, trigger, stored procedure, cascade delete và thứ tự cập nhật.
- Những giả định như “mỗi order có một payment”, “status này chỉ xuất hiện sau khi thu tiền”, hoặc “một lần refund không thể được gửi hai lần”.
- Engine, driver, isolation level và cách chạy migration.

Một schema bị nhiều bên sử dụng trở thành một API ngầm. API này thường kém rõ ràng hơn HTTP hay message contract: team owner khó biết ai đọc bảng nào, consumer khó biết phần nào được hứa ổn định, và schema không biểu đạt đầy đủ lý do nghiệp vụ của một thao tác. Một thay đổi nội bộ vì vậy có thể cần nhiều đội cùng sửa và kiểm thử. Lịch phát hành dần bị buộc phải đồng bộ; quyền thay đổi độc lập mà service được kỳ vọng có thể đạt được bị suy giảm.

| Loại coupling | Câu hỏi kiểm tra | Ví dụ ở bảng `payments` |
| --- | --- | --- |
| Coupling cấu trúc | Consumer biết chi tiết lưu trữ nào? | Refund giả định cột `captured_amount` nằm trong cùng bảng |
| Coupling ngữ nghĩa | Hai bên hiểu cùng một giá trị giống nhau không? | Checkout hiểu `SUCCEEDED` là đã authorize, Refund hiểu là đã capture |
| Coupling giao dịch | Những ghi nào phải cùng thành công hoặc thất bại? | Một service đổi payment, service khác đổi order trong một transaction ngầm |
| Coupling triển khai | Có thể đổi hay phát hành từng service riêng không? | Migration buộc Checkout và Refund phát hành cùng đợt |

Database dùng chung làm cho việc truy cập dữ liệu dễ hơn, nhưng không tự làm rõ trách nhiệm nghiệp vụ. Trước khi giữ nó, hãy trả lời được ai chịu trách nhiệm cho từng invariant, ai được phép ghi, schema được quản lý như contract nào và việc lỗi database sẽ ảnh hưởng tới những ai.

## 3. Cùng một máy database không nhất thiết là cùng một owner

“Database” có thể chỉ database engine, database logical, schema hoặc tập bảng—nghĩa của từ thay đổi theo sản phẩm và ngữ cảnh. Đây là khác biệt cần làm rõ trước khi chia hệ thống:

- **Tách schema logic:** mỗi context/service có vùng bảng, quyền truy cập và migration riêng. Hai schema vẫn có thể chạy trên cùng engine.
- **Tách engine vật lý:** mỗi service chạy database cluster hoặc instance riêng, do đó có thể có giới hạn tài nguyên, lỗi và lịch bảo trì riêng.

Tách logic giúp làm rõ ownership và giảm khả năng một team vô tình dựa vào bảng nội bộ của team khác. Nhưng nếu hai schema dùng chung một engine, chúng vẫn có thể tranh chấp CPU, I/O và connection pool; cùng bị ảnh hưởng khi engine mất kết nối hoặc phải nâng cấp; và có thể cùng chịu sự cố do cấu hình cluster. Tách vật lý có thể tạo thêm giới hạn vận hành, nhưng tăng chi phí hạ tầng, backup, quan sát, nâng cấp và trực xử lý.

Vì vậy “mỗi service một database” nên được hiểu trước hết là **mỗi service có vùng dữ liệu logic và quyền ghi do nó quản lý**. Nó không bắt buộc mỗi service phải mua một máy database. Có thể bắt đầu bằng các schema riêng trên một cluster do nền tảng quản lý, miễn là quyền truy cập và quy trình thay đổi giữ được ranh giới. Nếu yêu cầu về blast radius, tải hoặc compliance đòi hỏi, khi đó mới xét tách cluster.

Lựa chọn này có hai trục riêng:

| | Cùng engine vật lý | Engine vật lý riêng |
| --- | --- | --- |
| Ownership logic riêng | Có thể cô lập quyền ghi, schema và migration; vẫn chia sẻ tài nguyên và một phần rủi ro sự cố | Cô lập logic và có thể tách tài nguyên, lịch vận hành, blast radius |
| Ownership logic dùng chung | Nhiều service cùng phụ thuộc vào schema và hành vi | Nhiều service vẫn phụ thuộc logic dù database được copy hoặc truy cập qua mạng |

Chuyển sang engine riêng mà không tách quyền sở hữu chỉ biến một coupling trong cùng máy thành coupling qua network. Ngược lại, schema riêng là bước có giá trị dù chưa chuyển engine, vì nó cho phép ghi nhận ranh giới trước khi trả chi phí vật lý.

## 4. Bản chiếu đọc chia sẻ thông tin mà không chia quyền ghi

Có những query cần dữ liệu do service khác sở hữu. Với một thao tác ít gặp, consumer có thể gọi API của owner để lấy trạng thái mới nhất. Với query nhiều nguồn, owner có thể công bố event hoặc một read-only endpoint; consumer dựng bản chiếu riêng cho cách hiển thị và lọc của mình. Lựa chọn phụ thuộc vào độ mới cần thiết, số lượng lời gọi và hình dạng truy vấn.

Ví dụ, Checkout muốn hiển thị lịch sử payment cạnh lịch sử order. Nó có thể:

1. Gọi API của Payment Service khi mở trang.
2. Nhận `PaymentAuthorized`, `PaymentCaptured` và `PaymentRefunded`, rồi cập nhật `payment_history` của chính Checkout.
3. Đọc từ một database phục vụ báo cáo nếu cần query ad hoc qua nhiều nguồn.

Các cách này khác nhau về interface và độ mới, nhưng đều không đòi Checkout ghi vào bảng chính thức của Payment. Bản chiếu có thể thiếu event nếu publisher, relay hoặc consumer gặp lỗi; handler có thể chạy lại; thay đổi schema event cần tương thích. Do đó consumer cần lưu vị trí đã xử lý, chống trùng phù hợp, có thể rebuild hoặc đối soát, và biết view có thể cũ đến mức nào. [CQRS, projection và độ mới của query](/vi/notes/system-design/cqrs-projections-and-query-consistency/) đi sâu vào read model; [dual write và ranh giới phát message](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/) giải thích cách công bố thay đổi bền vững.

| Cách chia sẻ | Consumer làm gì? | Owner còn kiểm soát gì? | Đánh đổi thường gặp |
| --- | --- | --- | --- |
| API truy vấn | Gọi owner theo contract | Cấu trúc lưu trữ và quy tắc | Cần owner sẵn sàng; nhiều lần gọi có thể tăng latency |
| Event và read model | Nhận thay đổi rồi lưu hình dạng riêng | Quyết định event nào được công bố | View có thể cũ; cần chống trùng, rebuild và schema evolution |
| Database view | Đọc projection do database tạo | Nguồn dữ liệu và view đã công bố | Thường chỉ đọc; có thể buộc cùng engine hoặc cùng công nghệ |
| Database báo cáo | Query trên một endpoint read-only | Nội dung mapping và thời điểm đồng bộ | Có độ trễ, thêm storage và mapping cần bảo trì |

Không phải copy dữ liệu nào cũng là duplication xấu. Một bản sao có chủ sở hữu, mục đích query, lịch cập nhật và cách sửa sai rõ ràng có thể giảm coupling giữa reader và writer. Vấn đề xuất hiện khi mọi bên vừa giữ bản sao vừa tự nhận bản sao đó là nguồn chính thức.

## 5. Shared database có thể là bước chuyển tiếp có kiểm soát

Đôi khi database đang chứa logic cũ, stored procedure phức tạp, hay ràng buộc mà không thể tách ngay. Mục tiêu thực tế có thể là ngăn consumer mới truy cập sâu hơn và dần thay direct SQL bằng một interface rõ ràng.

### View: công bố một hình dạng đọc có giới hạn

Database view có thể chọn một số cột, đổi cách trình bày hoặc che bảng nội bộ. Một consumer chỉ nhìn thấy `customer_id` và `loyalty_id` thay vì toàn bộ customer record. View thông thường được query từ schema nguồn và chỉ đọc; nếu là materialized view, dữ liệu được tính sẵn để query nhanh nhưng có thể chậm hơn nguồn.

View giúp xác định phần nào là contract công khai. Tuy vậy, team owner vẫn phải cập nhật view khi cấu trúc nguồn đổi, còn consumer có thể bị gắn với cùng database engine hoặc deployment. Hãy quản lý view như một interface có owner và quy tắc tương thích, không coi nó là quyền truy cập “miễn phí” vào mọi bảng.

### Wrapper service: thay quyền truy cập bằng một interface do owner quản lý

Một service mỏng có thể đứng trước schema cũ. Consumer gửi API request; wrapper quyết định query hay stored procedure nào được gọi. Cách này cho phép kiểm soát hành vi và trình bày dữ liệu linh hoạt hơn view, đồng thời giúp consumer không cần biết engine hay bảng nào nằm phía sau.

Wrapper hữu ích khi database quá khó tách ngay hoặc ứng dụng cũ chưa thể thay thế. Nó trở thành một bước chuyển tiếp tốt nếu cùng team quản lý schema và service contract, các consumer bỏ quyền truy cập trực tiếp, và có kế hoạch tiến tới ownership rõ. Nếu wrapper chỉ bọc mọi câu SQL nhưng không gom quy tắc vào owner, coupling cũ vẫn còn—chỉ đổi giao thức.

### Endpoint database chỉ đọc: phục vụ query lớn hoặc ad hoc

Trong ngữ cảnh chương sách, `database-as-a-service` là mẫu owner công bố một endpoint database chỉ đọc cho consumer; không phải dịch vụ database được cloud provider quản lý. Một đội phân tích có thể cần SQL, join nhiều bảng hoặc query hàng loạt. Ép mỗi query như vậy đi qua một API nghiệp vụ có thể không phù hợp. Owner có thể công bố một database riêng chỉ đọc, được ánh xạ từ database nội bộ bằng CDC, event hoặc batch. Mapping engine trở thành lớp hợp đồng giữa internal schema và schema công khai.

Endpoint này thường cập nhật sau database nội bộ. Nếu mapping chạy theo batch ban đêm, consumer có thể đọc dữ liệu cũ nhiều giờ; CDC thường rút ngắn cửa sổ nhưng không làm nó bằng không. Hãy cho consumer biết thời điểm cập nhật gần nhất hoặc độ trễ được chấp nhận. Đừng để họ join trực tiếp internal schema vì “hiện đang tiện”.

Ba lựa chọn trên có thể phù hợp trong giai đoạn chuyển đổi, nhưng thường không thay thế việc xác định owner. Quyền ghi tùy tiện từ nhiều service là điều cần loại bỏ sớm nhất; read-only contract thường có thể chuyển đổi dần hơn.

## 6. Chọn nơi đặt reference data theo tần suất đổi và yêu cầu nhất quán

Country code, đơn vị đo hoặc danh sách ít đổi thường được nhiều service dùng. Không phải mọi tập dữ liệu dùng chung đều cần một database mà ai cũng query. Hãy hỏi dữ liệu có lớn không, ai được thay đổi, mọi service có cần cùng giá trị ngay lập tức không, và nó có tham gia invariant giữa các service hay không.

| Cách giữ reference data | Hợp khi | Chi phí hoặc rủi ro |
| --- | --- | --- |
| Copy cục bộ mỗi service | Tập nhỏ, hiếm đổi, mỗi service dùng nội bộ và chấp nhận lệch phiên bản | Bản sao có thể khác nhau; phải biết version nào đang dùng |
| Shared library hoặc config | Tập nhỏ, thay đổi có báo trước, môi trường triển khai chấp nhận version khác nhau tạm thời | Release đồng bộ có thể làm mất độc lập; mỗi service có thể chưa cập nhật |
| Schema reference được quản lý | Tập lớn, ổn định, hoặc query cần join trực tiếp | Schema trở thành contract chung; breaking change ảnh hưởng mọi consumer |
| Reference-data service | Có hành vi quản lý, cần audit/change events hoặc một endpoint rõ | Thêm service/network dependency và chi phí vận hành |

Nếu Warehouse chỉ dùng country code để ghi nơi sản xuất còn Finance dùng nó trong luật tính thuế, hai bên có thể không cần cùng một mức độ mới. Nếu cả hai cùng quyết định một nghĩa vụ pháp lý và không được phép dùng giá trị khác nhau, dữ liệu reference đã tham gia vào invariant quan trọng hơn; cách đồng bộ phải phản ánh yêu cầu đó. “Không trùng dữ liệu” không phải mục tiêu tự thân nếu giá phải trả là hai service bị buộc phát hành và vận hành cùng nhau.

Trong ví dụ country code của sách, Warehouse chỉ cần biết nơi sản xuất còn Finance cần ghi doanh số theo quốc gia; một mã thiếu có thể vô hại với service này nhưng chặn nghiệp vụ ở service kia. Xem [Database decomposition và data migration](/vi/notes/system-design/database-decomposition-and-data-migration/) để theo dõi ví dụ Country Code và trade-off của bản sao cục bộ.

Ví dụ của sách cho thấy cùng một country code có thể cần độ mới khác nhau ở Warehouse và Finance. Library dễ dùng nhưng cập nhật buộc các service phát hành lại theo phiên bản; schema chung cho một nguồn và join nhưng trở thành contract; service chỉ đáng tạo khi có lifecycle cập nhật hoặc yêu cầu đồng nhất đủ quan trọng. Phần [Database decomposition và data migration](/vi/notes/system-design/database-decomposition-and-data-migration/) phân tích lần lượt các lựa chọn bằng Country Code.


## 7. Query và join thay đổi khi ranh giới dữ liệu thay đổi

Trong một database, báo cáo best-seller có thể join `ledger` với `albums` trong một câu SQL. Sau khi `Finance Service` sở hữu ledger còn `Catalog Service` sở hữu album, Finance không thể dùng khóa ngoại và join cục bộ như trước. Logic ghép vẫn cần tồn tại, nhưng nơi thực hiện và đặc tính của nó thay đổi.

Một cách là Finance đọc các SKU bán chạy từ ledger rồi gọi Catalog để lấy album. Nếu gọi từng SKU một, 500 dòng có thể trở thành 500 network calls. Bulk lookup giảm số lần round trip; cache giảm việc đọc lặp nếu dữ liệu cho phép. Nếu báo cáo chạy hàng tháng, có thể chấp nhận latency dài hơn giao dịch online. Nếu query chạy trên mỗi request người dùng, cần đo p95/p99 và ảnh hưởng khi Catalog chậm hoặc không sẵn sàng.

Khi query cần join, filter hoặc sort thường xuyên qua nhiều service, có thể dựng projection dành cho truy vấn hoặc endpoint báo cáo riêng. Đổi lại, projection cần xử lý event đến trễ, cập nhật schema và đối soát. Một response ghép từ API cũng không tự là snapshot nhất quán: Finance có thể đọc ledger lúc t₁ và Catalog lúc t₂.

Foreign key cục bộ không thể giữ nếu hai phía thuộc hai database độc lập. Đừng thay nó bằng một lượt hỏi ngược cho mọi producer: Catalog kiểm tra với tất cả consumer xem SKU có đang được dùng trước khi xóa sẽ biến owner thành bên phải biết mọi dependency, và thao tác kiểm tra rồi xóa còn có race với một tham chiếu mới.

Thay vào đó, chọn theo nghiệp vụ:

- Giữ album như đã ngừng bán (*soft delete*) hoặc đưa vào vùng lưu trữ để báo cáo lịch sử còn tra được.
- Cho consumer xử lý trường hợp Catalog báo resource đã bị xóa; trả “không còn tồn tại” khác với “chưa từng biết đến” nếu contract cần phân biệt.
- Lưu một snapshot tối thiểu—chẳng hạn tên album và giá tại thời điểm bán—nếu báo cáo hoặc hóa đơn cần tái hiện điều khách đã mua.
- Giữ dữ liệu ở cùng owner nếu hai phía thực sự phải thay đổi nguyên tử và có một invariant chung.

Ranh giới service vì thế phải xét query lẫn write. Nếu một query buộc hai service gọi qua lại quá nhiều, có thể cần một read model; nếu hai entity phải cùng commit như một đơn vị và không thể chấp nhận trạng thái trung gian, có thể chúng chưa nên bị tách thành hai owner.

Tách code trước nhưng giữ schema chung có thể giúp deploy sớm, song ranh giới mới cũng có thể đẩy join từ SQL sang application tier hoặc API. Khi đánh giá service mới, hãy xem cả đường đọc: số lượt gọi, dữ liệu ghép từ thời điểm nào và điều gì xảy ra khi owner chậm. [Database decomposition và data migration](/vi/notes/system-design/database-decomposition-and-data-migration/) đi sâu hơn vào thứ tự tách và ví dụ cụ thể.

Hình 4-37 và 4-38 trong sách theo dõi báo cáo bán album: trước đây một SQL join `Ledger` với `Albums`; sau khi tách, Finance đọc các `CatalogID` đã bán rồi gọi Catalog để lấy album. Đây là cùng logic ghép nhưng có thêm network hop. Báo cáo cuối tháng có thể cache mạnh; đường đọc thường xuyên cần bulk lookup, đo latency xuyên service—sách nêu Jaeger làm ví dụ—và so chi phí đó với lợi ích ownership.


## 8. Tách bảng theo owner, không theo người đang cần đọc

Một bảng có thể trộn nhiều bounded context. `Item` vừa chứa tên và mô tả catalog, vừa chứa số lượng trong kho. Khi tách, Catalog có thể sở hữu `CatalogItem`, còn Warehouse sở hữu `StockItem`; `sku` nối hai mô hình nhưng không nhất thiết là một khóa ngoại xuyên database.

Khó hơn là một cột bị nhiều luồng nghiệp vụ sửa. Giả sử Customer cập nhật `status` từ `NOT_VERIFIED` sang `VERIFIED`, trong khi Finance đổi nó sang `SUSPENDED` khi nợ chưa thanh toán. Hãy hỏi trạng thái này thuộc state machine nào. Nếu Customer là owner, Finance gửi yêu cầu suspend qua contract của Customer; nó không cập nhật cột trực tiếp. Nếu có hai khái niệm nghiệp vụ—xác minh danh tính và trạng thái tín dụng—có thể cột `status` đang gộp chúng sai cách và nên được phân thành hai dữ liệu.

Để tìm những chỗ phải cắt, liệt kê repository hoặc lớp truy cập theo bounded context. Bên cạnh code, kiểm tra foreign key, trigger, stored procedure, cron job, công cụ báo cáo, ETL và credential database. Bảng có thể chỉ được một repository ghi nhưng vẫn bị một report ngoài hệ thống đọc trực tiếp. Ranh giới thật phải tính cả những người tiêu thụ không nằm trong application code chính.

Không tách những phần dữ liệu phải cùng giữ invariant như thể chúng độc lập. `Order` và `OrderLine` thường cùng thuộc vòng đời order; tách dòng hàng sang owner khác có thể phá các thao tác tạo, sửa hoặc hủy đơn. Ngược lại, `Album` và `LedgerEntry` có liên quan nhưng có vòng đời khác: ledger có thể giữ tham chiếu tới album đã ngừng bán. Xem xét aggregate và business transaction trước khi cắt foreign key. Ví dụ chi tiết về việc tách `Item` và xử lý cột `Customer.Status` nằm trong [Database decomposition và data migration](/vi/notes/system-design/database-decomposition-and-data-migration/).

## 9. Chuyển dần quyền sở hữu mà không giữ hai nguồn sự thật mãi mãi

Tách database là thay đổi một hệ thống đang có dữ liệu và traffic, không phải chỉ vẽ schema mới. Ta cần biết từng bước ai đang ghi, ai đang đọc và có thể quay lại đến đâu. Bài [Saga: bù trừ và invariant nghiệp vụ](/vi/notes/system-design/sagas-compensation-and-business-invariants/) bàn về thay đổi nghiệp vụ nhiều service; bài [Saga khi có concurrency và crash](/vi/notes/system-design/saga-concurrency-and-recovery/) đi sâu vào recovery và retry. Ở đây, migration tập trung vào việc đổi nơi quản lý dữ liệu.

Một trình tự có thể triển khai theo từng lát:

1. **Xác định owner và đường truy cập.** Chọn nghiệp vụ và invariant thuộc service nào. Tìm mọi reader/writer, query, khóa ngoại, job và contract đang dựa vào schema.
2. **Tạo vùng logic mới.** Đưa code truy cập và migration schema về một nơi quản lý. Dữ liệu mới của chức năng mới nên vào schema thuộc owner ngay từ đầu, dù dữ liệu cũ còn trong monolith.
3. **Chọn thứ tự tách code và data.** Tách schema trước có thể phát hiện vấn đề query, hiệu năng và transaction khi code vẫn cùng deploy; đổi lại chưa có lợi ích phát hành độc lập. Tách code trước giúp nhìn rõ dữ liệu service mới thực sự cần và đem lại deploy độc lập sớm; đổi lại rất dễ dừng luôn ở tình trạng service mới vẫn truy cập schema chung. Tách cả hai trong một lần làm tăng phạm vi thay đổi và khó tìm nguyên nhân khi có lỗi.
4. **Nạp dữ liệu ban đầu và bắt kịp thay đổi.** Tạo snapshot nhất quán, nạp sang schema mới, rồi áp dụng các thay đổi phát sinh trong lúc copy bằng CDC hoặc cơ chế đồng bộ có checkpoint. Không giả định copy xong là đã bắt kịp.
5. **Chọn một đường ghi chính thức trong từng giai đoạn.** Nếu tạm ghi sang hai nơi để so sánh hoặc rollback, biết rõ nơi nào là source of truth. Dual write từ hai service không phải một transaction nguyên tử; một nơi có thể ghi thành công còn nơi kia lỗi. Hãy có identity để retry an toàn, reconcile bản ghi, theo dõi lag và cách dừng đồng bộ.
6. **Chuyển consumer và xác nhận kết quả.** Có thể cho service mới đọc dữ liệu trong lúc hệ cũ còn là nguồn chính, đối chiếu kết quả, rồi mới chuyển quyền ghi và đường đọc. Theo dõi số lượng, checksum hoặc invariant phù hợp, dead letter, chênh lệch và lỗi query.
7. **Gỡ lối cũ khi đã ổn định.** Sau khi mọi consumer dùng contract mới và đủ thời gian kiểm chứng, thu hồi credential, xóa quyền truy cập trực tiếp và ngừng đồng bộ cũ. Nếu để hai nguồn sự thật và các writer cũ tồn tại vô thời hạn, bước chuyển chưa hoàn tất.

```mermaid
flowchart LR
    A[Schema cũ là nguồn sự thật] --> B[Nạp snapshot sang schema mới]
    B --> C[CDC hoặc đồng bộ bắt kịp thay đổi]
    C --> D[Đối chiếu dữ liệu và kiểm tra consumer]
    D --> E[Chuyển owner và đường ghi]
    E --> F[Theo dõi, reconcile, giữ rollback có giới hạn]
    F --> G[Thu hồi truy cập cũ, dừng đồng bộ]
```

Trong một lần di chuyển của một luồng nghiệp vụ, có thể xuất hiện hai bản sao đồng bộ tạm thời. Hãy đặt thời hạn, người chịu trách nhiệm, hướng đồng bộ, quy tắc xung đột và điều kiện kết thúc. Tránh tình huống lúc thì monolith ghi, lúc thì service mới ghi rồi cả hai đẩy ngược cho nhau; đồng bộ hai chiều làm cho việc xác định dữ liệu nào thắng trở nên khó hơn.

“Tracer write” là một cách chuyển dần: ban đầu chỉ một tập nhỏ dữ liệu được ghi sang service mới; khi đã kiểm tra đồng bộ, consumer lần lượt chuyển sang đọc nguồn mới, rồi mở rộng tập dữ liệu và cuối cùng gỡ nguồn cũ. Nó giảm kích thước mỗi lần cắt chuyển nhưng chấp nhận một giai đoạn có hai bản sao và cửa sổ eventual consistency. Vì vậy phải đo thời gian đồng bộ và xác định mức lệch nghiệp vụ chấp nhận được. Nếu payment không được phép ghi nhận hai lần, hãy đặt xử lý idempotent ở owner và không dựa vào hai câu `INSERT` thành công như một cam kết chung.

Quy trình migration chi tiết với backfill, dual-write, cutover và đối soát sẽ có bài riêng trong lộ trình chia database và data migration. Nguyên tắc ở đây là quyền sở hữu phải chuyển có chủ đích, rồi contract cũ phải được đóng lại.

## 10. Giao dịch cục bộ dừng ở database của owner

Trong một database, giao dịch ACID có thể làm cho nhiều ghi thành công cùng nhau hoặc cùng bị hủy, bảo vệ các ràng buộc trong phạm vi database và isolation đã chọn. Khi `Order Service` và `Payment Service` có hai database, một lần ghi ở mỗi nơi là hai giao dịch cục bộ. Commit ở Order không thể bị `ROLLBACK` SQL từ Payment thu hồi.

Giả sử Checkout đánh dấu order `CONFIRMED` trong database Order, rồi gọi Payment để capture tiền. Nếu process dừng sau khi order commit nhưng trước khi Payment capture, hệ thống có order đã xác nhận mà chưa thu tiền. Nếu đảo thứ tự, payment có thể đã capture nhưng response bị mất trước khi Order kịp lưu kết quả. Hai trạng thái này cần một quy trình nghiệp vụ để xử lý; database riêng không ghép chúng thành một transaction.

Two-phase commit (2PC) cố phối hợp participant bằng một coordinator. Trong prepare phase, mỗi participant hứa có thể commit và thường giữ tài nguyên hoặc khóa để lời hứa đó còn đúng. Coordinator gửi quyết định commit hoặc abort sau khi có phiếu. Cách này có thể hữu ích trong môi trường hỗ trợ và scope phù hợp, nhưng không làm các commit tới mọi nơi cùng đúng một thời điểm; participant có thể bị kẹt nếu coordinator mất liên lạc; lock kéo dài làm tăng latency và giảm khả năng tiếp tục. Đặc tính thực tế phụ thuộc database, transaction manager và giao thức; không nên mặc định mọi microservice API đều tham gia 2PC.

Trong chương phân rã database, Sam Newman khuyến nghị tránh 2PC để phối hợp thay đổi giữa các microservice vì thời gian giữ lock, latency và các trạng thái lỗi khó tháo gỡ. Nếu state phải đổi nguyên tử cùng nhau và chưa có cách an toàn để xử lý trạng thái trung gian, hãy giữ chúng trong một owner/database hoặc hoãn việc tách boundary đó; tách phần khác trước. Đây là khuyến nghị cho bài toán decomposition trong chương, không phải lệnh cấm 2PC cho mọi môi trường. Xem [phân rã database và data migration](/vi/notes/system-design/database-decomposition-and-data-migration/) để theo dõi hai pha và các failure mode; xem [Saga](/vi/notes/system-design/sagas-compensation-and-business-invariants/) khi quy trình nghiệp vụ cần nhiều bước cục bộ.

Nếu các thay đổi phải được nguyên tử và không thể chấp nhận intermediate state, cân nhắc giữ state cùng invariant trong một owner/database hoặc gom lại boundary. Nếu quy trình có nhiều bước nghiệp vụ và cho phép trạng thái chờ, Saga dùng local transaction cùng retry/compensation để đi đến kết quả được chấp nhận. Compensation là một giao dịch mới, không phải rollback vật lý của mọi side effect. [Bài Saga](/vi/notes/system-design/sagas-compensation-and-business-invariants/) trình bày cơ chế đó; [bài giao dịch phân tán](/vi/notes/database/distributed-transactions-and-partitioning/) đào sâu transaction protocol.

Foreign key là một phần của bảo đảm này: khi hai đầu quan hệ ở hai database, không còn một engine duy nhất vừa kiểm tra tham chiếu vừa commit hai phía. Nếu thay bằng API, hãy tính cả race, lỗi giữa chừng và cách consumer xử lý record không còn tồn tại; xem thêm ví dụ Album–Ledger ở [Database decomposition và data migration](/vi/notes/system-design/database-decomposition-and-data-migration/).

Ranh giới này cũng tạo ra một đơn vị thực tế để migration. Phần kết Chương 4 của Newman khuyên tìm seam rồi tách tăng dần: mỗi bước nhỏ làm lộ vấn đề kế tiếp trong khi giữ phạm vi thay đổi có thể kiểm soát. Xem [bài phân rã database và data migration](/vi/notes/system-design/database-decomposition-and-data-migration/) để áp dụng nguyên tắc đó cho quyền sở hữu dữ liệu.

Ví dụ onboarding trong sách làm rõ điều mất đi: monolith có thể đổi Customer sang `VERIFIED` và xóa `PendingEnrollment` trong cùng transaction; khi Customer và Enrollment tách database, mỗi transaction vẫn ACID cục bộ nhưng một bên có thể commit còn bên kia lỗi. Chi tiết nằm ở [Database decomposition và data migration](/vi/notes/system-design/database-decomposition-and-data-migration/).


## 11. Đọc lại ví dụ Payment: một owner, nhiều contract

Giả sử khách mua một khóa học giá 1.000.000 đồng. Payment Service đã capture khoản tiền; Checkout giữ `order_id = O-42`, `payment_id = P-91` và bản chiếu `CAPTURED`. Sau đó Refund Service nhận yêu cầu hoàn 700.000 đồng, trong khi một job đối soát cập nhật giao dịch thành `DISPUTED`.

| Thời điểm | Thành phần | Thao tác đúng theo ownership | Kết quả |
| --- | --- | --- | --- |
| t₀ | Checkout | Gửi yêu cầu authorize kèm idempotency key | Payment quyết định và ghi `AUTHORIZED` hoặc từ chối |
| t₁ | Payment | Capture 1.000.000 đồng trong giao dịch cục bộ | Payment trở thành owner của sự thật `CAPTURED` |
| t₂ | Refund | Gửi yêu cầu hoàn 700.000 đồng, không sửa bảng `payments` | Payment kiểm tra trạng thái và số tiền còn có thể hoàn |
| t₃ | Đối soát | Gửi thông tin dispute tới Payment contract | Payment áp dụng chuyển trạng thái hợp lệ hoặc trả lỗi nghiệp vụ |
| t₄ | Checkout | Đọc API hoặc cập nhật projection từ event | Có thể tạm thấy trạng thái cũ; không tự ghi đè Payment |

Giả sử hai yêu cầu tới t₂ và t₃ gần nhau. Nếu Refund tự đọc `CAPTURED`, tính còn 300.000 đồng rồi ghi hoàn; đồng thời job đổi sang `DISPUTED`, mỗi bên có thể commit một kết quả dựa trên snapshot khác nhau. Khi Payment Service là writer duy nhất, nó có thể tuần tự hóa hoặc dùng điều kiện cập nhật/version để kiểm tra state trong chính giao dịch của mình. Tùy quy tắc sản phẩm, yêu cầu refund có thể được chấp nhận trước, bị từ chối khi dispute đã ghi, hoặc chuyển sang `PENDING_REVIEW`; nhưng quyết định được ghi ở nơi duy nhất có đủ quyền và context.

Nếu Payment event tới Checkout muộn, Checkout có thể vẫn hiển thị `CAPTURED` sau khi refund đã được yêu cầu. Đây là độ trễ của read model, không phải lý do để Checkout “sửa” payment chính thức. Giao diện có thể hiển thị “đang xử lý hoàn tiền”, hỏi owner khi cần trạng thái mới nhất, hoặc cho projection bắt kịp theo SLA. Nếu retry `RefundRequested`, key ổn định giúp Payment nhận ra đó là cùng một yêu cầu thay vì tạo hai lần hoàn.

Điều kiện thay đổi làm thiết kế đổi khác: giả sử giao dịch thanh toán chỉ được ghi nhận khi order cũng đã commit, và nghiệp vụ đòi không thể có một bên thành công mà bên kia thất bại. Khi đó cần quyết định xem hai state có thực sự nên cùng thuộc một boundary hay không, hoặc quy trình có chấp nhận trạng thái trung gian và bù trừ không. Không có cách chọn một công nghệ database chỉ để tránh quyết định ownership này.

## 12. Bổ sung dữ liệu cho resource remote mà không nhập nhằng ownership

Một service có thể cần ghép dữ liệu của mình với một resource do service khác quản lý. Cookbook đưa ví dụ User Account Service chỉ lưu các thuộc tính tài khoản, còn ứng dụng mua sắm cần lưu lịch sử truy cập như `pageUrl`, `dwellTime` và `dateTime`. Đừng thêm các field này vào database của owner từ xa nếu service đó không sở hữu ý nghĩa hay vòng đời của chúng. Hãy lưu phần mở rộng ở hệ thống cục bộ, gắn với một khóa nhận diện resource remote, rồi ghép hai phần khi tạo response cho consumer.

Đây là một dạng mở rộng storage model, không phải cách buộc remote service thay schema. Xem bài [thay đổi contract và data model](/vi/notes/go/api-evolution-versioning-and-deprecation/) để phân biệt migration của storage với thay đổi API công khai.

Trong ví dụ, khóa ghép là URL của resource account. Ý quan trọng là hai phía có owner khác nhau: remote service vẫn là nguồn chính thức cho tên/email tài khoản; service mua sắm quyết định cách lưu lịch sử truy cập. URL có thể dùng làm khóa nếu contract bảo đảm nó ổn định. Nếu URL có thể đổi, hãy dùng ID ổn định do owner cấp hoặc lưu một mapping có thể cập nhật. Đừng dùng một tên field local trùng với field remote nếu chúng mang nghĩa khác nhau: `email` của account có thể là email cá nhân, còn service mua sắm cần `workEmail`.

Resource tổng hợp không tự tạo ra một transaction hay snapshot nhất quán giữa hai owner. Khi service từ xa không phản hồi, hệ thống có thể dùng bản cục bộ nếu nghiệp vụ chấp nhận độ cũ đó. Cần ghi rõ bản sao được cập nhật khi nào, giới hạn tuổi tối đa là bao nhiêu và khi nào phải báo cho consumer rằng một phần dữ liệu có thể cũ. Bài [cache HTTP và conditional request](/vi/notes/go/api-caching-conditional-requests-and-negotiation/) giải thích thêm cách đặt freshness và ranh giới phục vụ dữ liệu stale. Nếu remote trả `404`, đừng coi đó chắc chắn là đã xóa: HTTP định nghĩa 404 không cho biết tình trạng là tạm thời hay vĩnh viễn. Chỉ `410 Gone` mới biểu thị origin cho rằng resource không còn và tình trạng có khả năng là vĩnh viễn; ngay cả khi đó, chính sách dọn dữ liệu local vẫn cần tính đến retry, khôi phục và khả năng đối soát.

Khi association bị hỏng vì remote không tìm thấy resource hoặc đang lỗi, chọn hành vi theo mục đích của dữ liệu local. Có thể dùng bản sao/default nếu consumer chấp nhận; trả lỗi nếu operation không thể hoàn thành có ý nghĩa; hoặc giữ lịch sử local nhưng đánh dấu phần remote là unavailable. Một job dọn association chỉ phù hợp khi dữ liệu local thật sự không còn giá trị. Cookbook gợi ý một response nhóm 4xx cho trường hợp không thể cung cấp thông tin, nhưng không nên dùng `400 Bad Request` chỉ vì liên kết remote thiếu: status công khai phải mô tả đúng request hoặc resource theo contract, còn trạng thái 404/410 phụ thuộc ý nghĩa và mức độ lâu dài mà owner xác nhận. Đừng xóa bản local chỉ từ một lần timeout hay 404.

Tương tự, đừng đặt invariant cần kiểm tra đồng thời trên hai kho độc lập rồi giả định chúng có thể cùng bảo vệ nó. Ví dụ, không thể chắc rằng remote account có `email` thì local extension cũng luôn có `fullName` nếu hai service ghi và commit riêng. Chỉ owner nào kiểm soát đủ dữ liệu mới có thể bảo đảm invariant; nếu thật sự cần tính nguyên tử giữa hai phía, phải thiết kế lại boundary hoặc một quy trình nhất quán phù hợp, chứ không thể đạt được chỉ bằng cách ghép response.

Khi response lấy field từ nhiều nguồn hoặc cho client chọn field như OData/GraphQL, một schema đơn giản có thể khó mô tả toàn bộ tổ hợp. Hãy xem response ghép là contract riêng của service cung cấp nó; đừng để cấu trúc của remote database hay property bag cục bộ rò ra ngoài. Trước khi triển khai, hãy xác định owner của từng field, khóa liên kết ổn định, chính sách khi remote lỗi hoặc xóa resource, freshness của fallback và cách tránh áp constraint xuyên qua hai owner.

## 13. Proxy chuyển tiếp cập nhật một phần nhưng giữ nguyên record đầy đủ

Giả sử Person API sở hữu `PersonData` đầy đủ, còn consumer chỉ cần đọc và sửa địa chỉ qua Address API. Khi đọc, Address API gọi Person API, giữ cả body lẫn metadata của response gốc, rồi tạo một representation `AddressData` cho consumer. Khi cập nhật, Address API ghép địa chỉ mới vào record đầy đủ đã giữ và gửi record ấy về Person API. Address API là lớp chuyển đổi contract; Person API vẫn là owner kiểm tra và quyết định có ghi hay không.

```mermaid
sequenceDiagram
    participant C as Consumer
    participant A as Address API
    participant P as Person Service (owner)
    C->>A: GET địa chỉ
    A->>P: GET PersonData đầy đủ
    P-->>A: PersonData + ETag-P
    A->>A: Giữ body/header gốc; tạo AddressData + ETag-A
    A-->>C: AddressData + ETag-A
    C->>A: PUT AddressData, If-Match: ETag-A
    A->>A: Kiểm tra ETag-A; ghép subset vào PersonData
    A->>P: PUT PersonData đầy đủ, If-Match: ETag-P
    alt Bản nguồn vẫn mới
        P->>P: Kiểm tra quy tắc và ghi
        P-->>A: 2xx, ví dụ 204
        A-->>C: 2xx + validator AddressData mới
    else PersonData đã đổi
        P-->>A: 412 Precondition Failed
        A->>A: Phân loại conflict theo contract công khai
        A-->>C: 412 nếu ETag-A đã cũ; nếu không, conflict theo contract
    end
```

Hai ETag trong sơ đồ đại diện cho hai representation và hai ranh giới khác nhau. `ETag-A` xác thực representation `AddressData` mà Address API đã trả cho consumer; `ETag-P` xác thực `PersonData` đầy đủ mà Person API đã trả cho Address API. Vì body và contract khác nhau, đừng đưa nguyên ETag của Person API cho consumer rồi dùng nó như validator của Address API. Proxy cần giữ `ETag-P` cùng record gốc, phát validator của riêng representation công khai, rồi ánh xạ precondition của client sang precondition tương ứng khi gọi owner.

Khi client gửi `If-Match: ETag-A`, Address API trước hết kiểm tra client đang sửa đúng phiên bản `AddressData` mà nó đã nhận. Sau đó proxy gửi toàn bộ `PersonData` về owner kèm `If-Match: ETag-P` đã giữ. Hai bước này không thể thay thế nhau: precondition công khai ngăn client ghi trên bản địa chỉ cũ; precondition phía owner ngăn proxy ghi một record đầy đủ đã cũ lên thay đổi mới hơn. Nếu Person API trả `412` vì `ETag-P` đã cũ, điều đó chưa tự chứng minh precondition công khai `ETag-A` cũng sai. Nếu `ETag-A` chỉ xác thực representation địa chỉ và địa chỉ vẫn chưa đổi, đừng báo rằng client đã gửi validator sai; contract có thể trả một conflict, chẳng hạn `409`, để client đọc lại hoặc cho proxy đọc lại rồi ghép an toàn. Nếu `ETag-A` được thiết kế để thay đổi theo phiên bản `PersonData` liên quan, `412` có thể báo representation công khai đã cũ. Sau khi cập nhật thành công, Address API phát validator mới cho representation của chính nó. `If-Match` dùng so khớp strong theo RFC 9110; ETag là opaque, không nên tự phân tích hoặc so sánh bằng chuỗi con.

Giữ nguyên toàn bộ response gốc có nghĩa là giữ cả header có ý nghĩa cho lần ghi sau — đặc biệt là validator — chứ không chỉ giữ JSON body. Nếu chỉ lưu body rồi bỏ ETag, proxy không còn phiên bản nguồn để gửi `If-Match` đến owner; nếu dùng nhầm ETag-A thay cho ETag-P, điều kiện được kiểm tra ở sai resource. Nếu Address API cần tồn tại lâu hơn một request, bản record đầy đủ và validator phải được lưu gắn với đúng resource/phiên bản, không phải trong state tạm của một worker.

Hai API cũng không nhất thiết dùng cùng ID, URL hay tên field. Address API có thể phải ánh xạ định danh public sang URL của Person API, và dịch thuộc tính khi tên khác nhau hoặc khi một field public được ghép/tách từ nhiều field nội bộ. Ánh xạ này là một phần trách nhiệm của adapter; phải xác định cách xử lý nếu ID hoặc field nguồn không còn khớp hợp đồng. Client vẫn nên thấy contract ổn định của Address API khi backend đổi từ lưu dữ liệu riêng sang pass-through. Nếu Person API trả representation thiếu field bắt buộc hoặc sai hình dạng mà Address API không thể chuyển đổi, proxy có thể trả `502 Bad Gateway` vì gateway nhận response không hợp lệ; phản hồi public nên mô tả lỗi theo contract của Address API và không làm lộ tên service hay chi tiết topology phía sau.

“Giữ record đầy đủ” không có nghĩa Address API trở thành owner của Person data. Chỉ những field nó được phép sửa mới được thay; Person API vẫn kiểm tra quyền, invariant và quy tắc ghi. Cookbook cũng nhắc tới cách xử lý `Must Ignore` cho field không biết khi nhận một whole-record update (xem [API evolution và unknown fields](/vi/notes/go/api-evolution-versioning-and-deprecation/)). Đó là lựa chọn khác khi muốn giữ tương thích với field mở rộng; nó không tự thay thế proxy giữ representation và validator gốc nếu adapter phải gửi lại record đầy đủ.

Không phải service trung gian nào cũng nên giữ nguyên record đầy đủ. Cookbook cảnh báo chuỗi proxy có thể chồng tầng — “turtles all the way down” — làm tăng lượt mạng, latency và số nơi cần theo dõi khi lỗi. Một API chỉ quản lý subset cũng có thể không hỗ trợ tạo hoặc xóa resource; đừng suy ra quyền lifecycle từ quyền cập nhật một phần. Dùng mẫu này khi ranh giới contract thực sự cần một intermediary chuyển đổi subset sang representation owner yêu cầu, rồi đo chi phí và xác định rõ service nào giữ bản dữ liệu, kiểm tra update, và trả lỗi.

Phân biệt mẫu chuyển tiếp dữ liệu này với service discovery hoặc sidecar: ở đây vấn đề là bảo toàn record và quyền sở hữu khi một API sửa subset; topology, tìm địa chỉ service và proxy hạ tầng là chủ đề khác. Xem thêm [API evolution và conditional request](/vi/notes/go/api-evolution-versioning-and-deprecation/) và [cache HTTP, ETag cùng precondition](/vi/notes/go/api-caching-conditional-requests-and-negotiation/).

## 14. Tự kiểm tra

**1. Hai service chạy hai schema riêng trên cùng PostgreSQL cluster. Chúng đã tách ownership chưa?**  
Có thể đã tách ownership logic nếu mỗi schema có owner, quyền ghi và migration riêng. Chúng vẫn chia sẻ tài nguyên, failure domain, bảo trì engine và có thể cùng chịu ảnh hưởng nếu cluster gặp sự cố. Schema riêng không đồng nghĩa cluster riêng.

**2. Checkout cần hiển thị payment status. Nó có cần quyền `UPDATE payments` không?**  
Không. Nó có thể gọi Payment API hoặc xây projection riêng. Quyền hiển thị không phải quyền thay đổi state machine payment.

**3. Materialized view vừa được refresh cách đây 20 phút. Có thể coi nó là trạng thái mới nhất của owner không?**  
Không. Nó là bản sao đọc với thời điểm refresh xác định. Nếu quyết định phụ thuộc dữ liệu mới, hãy gọi owner hoặc có một cam kết freshness phù hợp.

**4. Team tạo schema `payment_v2` và chuyển sang một cluster mới. Vì sao vẫn có thể còn coupling?**  
Consumer có thể vẫn dựa vào cấu trúc và ngữ nghĩa cũ, hoặc hai bên vẫn cùng định nghĩa payment status. Tách máy không thay thế contract và quyền quyết định.

**5. Refund Service và reconciliation job cùng ghi một bảng payment. Rủi ro nào xuất hiện trước tiên?**  
Quy tắc chuyển trạng thái và invariant có thể được áp dụng khác nhau, còn hai lần ghi có thể cạnh tranh trên state cũ. Chuyển thao tác qua owner để owner kiểm tra và commit trong scope cục bộ.

**6. Tách `Order` và `OrderLine` thành hai owner chỉ để mỗi team deploy riêng. Cần kiểm tra điều gì?**  
Xem chúng có cần cùng tạo/sửa/hủy và cùng thỏa invariant hay không. Nếu order line là phần cấu thành order và phải cùng commit, boundary mới có thể làm mất bảo đảm dữ liệu quan trọng.

**7. Báo cáo lấy 500 SKU rồi gọi Catalog 500 lần. Hãy thay một điều kiện để giảm coupling runtime.**  
Dùng API bulk nếu Catalog hỗ trợ, cache nếu dữ liệu và freshness cho phép, hoặc dựng projection báo cáo. Sau đó đo latency, độ mới và chi phí đồng bộ thay vì chỉ đếm số service.

**8. Bản nạp snapshot sang schema mới hoàn tất. Có thể chuyển owner ngay không?**  
Chưa chắc. Nguồn cũ có thể đã nhận thêm ghi trong lúc snapshot đang nạp. Cần bắt kịp bằng checkpoint/CDC, đối chiếu dữ liệu và xác nhận consumer trước khi cutover.

**9. Hai database đã cùng nhận một lệnh nhưng chỉ một nơi commit. Điều đó có vi phạm kỳ vọng không?**  
Nếu kỳ vọng một thao tác nguyên tử trên cả hai, có: hai ghi riêng không cùng một ACID transaction. Cần chọn một owner/source of truth, thiết kế quy trình đồng bộ có thể retry và đối soát, hoặc đặt lại boundary nếu invariant đòi nguyên tử.

**10. Một bảng chứa `CountryCode` được nhiều service đọc. Khi nào giữ bản sao nhỏ trong từng service là hợp lý?**  
Khi dữ liệu ít đổi, mỗi service dùng cho mục đích riêng và chấp nhận một khoảng thời gian khác version. Nếu mọi service phải dùng đúng cùng giá trị để giữ invariant, cần một contract và cách cập nhật phù hợp hơn.

**11. Trả lời câu hỏi chuyển tiếp: phân quyền ghi giảm được kiểu coupling nào?**  
Nó giảm coupling triển khai và coupling ngữ nghĩa do nhiều service tự áp dụng quy tắc cho cùng state. Owner có thể giữ schema nội bộ, gom kiểm tra invariant và phát hành thay đổi mà không cần mọi consumer biết chi tiết database. Nó không xóa dependency nghiệp vụ, độ trễ của read model hay giới hạn availability của interface.

## Đọc tiếp

- [Bounded context và quyền sở hữu dữ liệu](/vi/notes/system-design/bounded-contexts-and-domain-ownership/) để tìm ranh giới từ ngôn ngữ, state và invariant.
- [CQRS, projection và độ mới của query](/vi/notes/system-design/cqrs-projections-and-query-consistency/) để chọn giữa API composition và read model.
- [Dual write và ranh giới phát message](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/) để hiểu cách đồng bộ source of truth sang consumer.
- [Saga: bù trừ và invariant nghiệp vụ](/vi/notes/system-design/sagas-compensation-and-business-invariants/) để xử lý quy trình cần nhiều transaction cục bộ.
- [Saga khi có concurrency và crash](/vi/notes/system-design/saga-concurrency-and-recovery/) để theo dõi retry, crash window và phục hồi.
- [Giao dịch phân tán và partitioning](/vi/notes/database/distributed-transactions-and-partitioning/) để học sâu hơn về 2PC/XA, phạm vi transaction và ranh giới phân vùng.

## Tài liệu tham khảo

- Sam Newman, *Building Microservices*, chương 4 “Integration”, PDF vật lý tr.59–66: shared database integration, schema/behavior coupling và lựa chọn contract giữa service.
- Sam Newman, *Building Microservices*, chương 11 “Microservices at Scale”, PDF vật lý pp.242–244: database availability khác durability; read replicas có thể tăng năng lực đọc nhưng cũng có thể trả dữ liệu cũ do replication lag; một database infrastructure dùng chung có thể trở thành failure domain chung cho nhiều service.
- Martin Kleppmann và Chris Riccomini, *Designing Data-Intensive Applications*, ấn bản 2, chương 6 “Replication”, PDF vật lý tr.221–274: mục đích replication, leader/follower, eventual consistency, read-your-writes và giới hạn của bản sao đọc. Những nội dung replication chuyên sâu được route sang bài về replica và load balancing.
- Sam Newman, *Monolith to Microservices: Evolutionary Patterns to Transform Your Monolith*, chương 4 “Decomposing the Database”, PDF vật lý tr.142–223: shared database, view, wrapper, database endpoint, ownership, synchronization, logical/physical separation, schema/query decomposition và transaction boundary. Bài migration chi tiết tiếp tục được phân công ở work order chuyên biệt.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.1 “Hiding Your Data Storage Internals,” physical PDF pp.269–274: thiết kế interface theo việc consumer cần làm và giữ công nghệ lưu trữ/truy vấn phía sau contract nghiệp vụ.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.11 “Extending Remote Data Stores,” physical PDF pp.321–324 (R0317): lưu thuộc tính bổ sung tại local store với associative key, ghép dữ liệu từ remote owner, xử lý fallback/404/410, tránh trùng tên field và không áp invariant xuyên hai nguồn độc lập.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.11 Discussion, physical PDF p.325 (R0325): khi association remote hỏng, lựa chọn gồm fallback/default, báo unavailable hoặc dọn local data nếu nó hết giá trị; status 4xx của sách cần được chọn lại theo semantics HTTP của contract.
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.13 “Using Pass-Through Proxies for Data Exchange,” physical PDF pp.331–337 (R0325, R0333): proxy giữ response đầy đủ cùng header/ETag nguồn, trả subset kèm validator riêng, ánh xạ ID/field và `If-Match`, chuyển 2xx/412, giữ contract ổn định và xử lý response upstream sai dạng.
- [RFC 9110, HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§13.1.1 and 15.6.3: `If-Match` dùng strong comparison để bảo vệ cập nhật khỏi lost update; 502 áp dụng khi gateway/proxy nhận response không hợp lệ từ upstream.
- [RFC 9110, HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§15.5.5 and 15.5.11: 404 không phân biệt chắc chắn tạm thời/vĩnh viễn; 410 dùng khi origin cho rằng resource không còn và tình trạng có khả năng vĩnh viễn.

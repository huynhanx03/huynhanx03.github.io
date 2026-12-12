---
title: "Data mesh: ai sở hữu và phục vụ dữ liệu?"
category: "Messaging"
tags: ["data-mesh", "data-product", "domain-ownership", "streaming", "governance"]
description: "Hiểu data mesh từ quyền sở hữu theo domain đến data product, nền tảng tự phục vụ, governance liên kết và lựa chọn streaming."
updated: 2026-11-22
translationKey: "messaging/data-mesh-domains-and-data-products"
---

Khi doanh nghiệp lớn lên, số ứng dụng và nguồn dữ liệu cũng tăng. Một nhóm trung tâm có thể phải nhận dữ liệu từ nhiều phòng ban, sửa từng pipeline và trả lời mọi câu hỏi phân tích. Lúc đầu, cách làm này giúp gom dữ liệu vào một nơi. Về sau, nhóm trung tâm trở thành hàng chờ: họ vừa phải giữ pipeline chạy đúng hạn, vừa phải giải thích ý nghĩa dữ liệu, xử lý quyền truy cập và sửa những bảng mà nhiều nhóm cùng dùng.

Data mesh bắt đầu từ câu hỏi về **quyền sở hữu và cách phục vụ dữ liệu**. Nhóm hiểu dữ liệu nhất chịu trách nhiệm tạo ra sản phẩm dữ liệu mà nhóm khác có thể khám phá, hiểu và tin cậy. Nền tảng tự phục vụ giúp nhóm đó làm việc mà không cần tự dựng mọi hạ tầng; governance liên kết giữ cho các sản phẩm vẫn dùng được cùng nhau.

Streaming data mesh là một cách triển khai các nguyên tắc ấy bằng luồng dữ liệu. Streaming là lựa chọn kiến trúc của cuốn sách, không phải điều kiện bắt buộc để một hệ thống trở thành data mesh.

## 1. Hồ dữ liệu tập trung gặp giới hạn tổ chức

Một doanh nghiệp thường có hai mặt phẳng dữ liệu. **Mặt phẳng vận hành** chứa database và hệ thống phục vụ giao dịch, ứng dụng và khách hàng. **Mặt phẳng phân tích** chứa lake, warehouse hoặc lakehouse, nơi dữ liệu từ nhiều hệ thống được kết hợp để tìm xu hướng và hỗ trợ quyết định.

Hai mặt phẳng có mục đích khác nhau. Chạy truy vấn phân tích lớn trực tiếp trên database giao dịch có thể lấy mất CPU, bộ nhớ và I/O mà ứng dụng cần để xử lý đơn hàng. Vì vậy, dữ liệu thường được sao chép sang môi trường phân tích bằng ETL. Insight từ đó có thể quay lại giúp cải thiện ứng dụng vận hành.

Vấn đề xuất hiện khi một nhóm phải sở hữu gần như mọi pipeline và bảng phân tích. Các nhóm nghiệp vụ biết dữ liệu của mình, nhưng phải chờ đội trung tâm tích hợp, đổi schema hoặc cấp quyền. Khi khối lượng tăng, nhóm trung tâm ưu tiên giữ SLA cho job; giải thích nguồn gốc, chất lượng và quyền sử dụng dễ bị đẩy xuống sau. Người dùng nhận được một bảng nhưng không biết nó được tạo lúc nào, ai chịu trách nhiệm hay liệu định nghĩa có còn đúng. Kết quả là họ mất niềm tin vào dữ liệu và cả phân tích được xây trên nó.

Data mesh không giải quyết bằng cách đặt thêm một cụm Kafka cạnh data lake. Nó thay đổi cách chia trách nhiệm: dữ liệu phân tích được tổ chức theo các miền nghiệp vụ có người hiểu và chăm sóc nó.

## 2. Bốn nguyên tắc cùng tạo nên data mesh

Data mesh gồm bốn nguyên tắc. Hai nguyên tắc đầu tạo ra sản phẩm và trách nhiệm; hai nguyên tắc sau giúp nhiều nhóm tự làm mà vẫn phối hợp được.

| Nguyên tắc | Câu hỏi cần trả lời | Điều nó không tự bảo đảm |
| --- | --- | --- |
| Quyền sở hữu theo domain | Ai hiểu và chịu trách nhiệm về dữ liệu này? | Không có nghĩa mỗi nhóm được tạo chuẩn riêng khiến dữ liệu không ghép được |
| Data như một sản phẩm | Người tiêu dùng cần gì để tìm, hiểu và dùng dữ liệu? | Không phải chỉ đổi tên topic hoặc bảng thành “product” |
| Nền tảng tự phục vụ | Nhóm domain có thể tạo, vận hành và công bố dữ liệu bằng công cụ nào? | Không có nghĩa mỗi nhóm tự dựng một nền tảng riêng |
| Governance liên kết bằng máy | Những chuẩn chung nào phải được thực thi xuyên các sản phẩm? | Không phải một nhóm trung tâm phê duyệt thủ công mọi thay đổi |

Chữ “mesh” mượn phép so sánh từ service mesh. Trong microservices, các proxy chạy cạnh ứng dụng (sidecar) có thể cung cấp discovery, security, observability và reliability ở tầng platform. Hình 1-1 cho thấy ứng dụng nguyên khối được tách thành các dịch vụ nhỏ mà vẫn phục vụ cùng mục tiêu nghiệp vụ; Hình 1-2 áp dụng ý tưởng phân rã đó vào dữ liệu bằng cách thay lake nguyên khối bằng các data product do domain sở hữu. Đây là phép so sánh về cách phân tán năng lực và trách nhiệm; data mesh không bắt buộc dùng sidecar hay sao chép nguyên cách triển khai của service mesh.

**Quyền sở hữu** đưa trách nhiệm đến gần người tạo và hiểu dữ liệu. **Data product** khiến trách nhiệm ấy nhìn thấy được qua một giao diện mà người khác có thể dùng. **Self-service** giúp domain tự triển khai quy trình phổ biến. **Federated computational governance** xác định các quy tắc chung — như danh tính, quyền, schema, metadata và cách trao đổi — rồi để nền tảng thực thi chúng tự động.

Vì thế, data mesh không hoàn toàn phi tập trung. Quyền xây và vận hành từng sản phẩm nằm ở domain; quy tắc giúp các sản phẩm tương tác vẫn cần thống nhất. Nếu domain chỉ tự quyết mà không dùng chung cách gọi, schema, quyền hay metadata, ta sẽ có nhiều silo nhỏ thay cho một silo lớn.

## 3. Domain là nhóm người và hệ thống cùng tạo ra một vùng dữ liệu

Một domain là vùng dữ liệu có liên hệ bởi một mục đích, đối tượng hoặc khái niệm chung, cùng nhóm người và hệ thống tạo ra hoặc duy trì dữ liệu đó. Ví dụ, một doanh nghiệp bán lẻ có thể có domain sản phẩm, khách hàng, giao dịch bán hàng và kho hàng.

Domain có **cổng vào** để tiêu thụ dữ liệu từ nơi khác và **cổng ra** để công bố data product của mình. Có domain chỉ tạo dữ liệu, domain chỉ tiêu thụ, và domain vừa tạo vừa tiêu thụ. Một domain tồn tại độc lập khi nó thực sự có ngữ cảnh nghiệp vụ và người chịu trách nhiệm; việc một nhóm dùng dữ liệu của domain khác không tự biến nó thành subdomain.

Quyền sở hữu không có nghĩa domain giữ dữ liệu kín. Domain sản xuất hiểu schema, kiểu dữ liệu, quy tắc biến đổi và giới hạn chất lượng của nguồn. Domain tiêu thụ nhận sản phẩm qua giao diện đã công bố thay vì dựa vào bảng nội bộ hoặc cách triển khai riêng của producer. Producer chịu trách nhiệm cung cấp điều đã hứa; consumer chịu trách nhiệm dùng nó đúng ngữ cảnh.

Trong streaming data mesh, các cổng này thường là các luồng dữ liệu. Nhưng luồng chỉ là cách chuyển dữ liệu. Nó không thay thế ranh giới nghiệp vụ, đội sở hữu hay thỏa thuận giữa producer và consumer.

## 4. Data product phải giúp người khác sử dụng dữ liệu

Một tập dữ liệu chỉ hữu ích khi người nhận có thể tìm ra nó, hiểu ý nghĩa, biết giới hạn và dùng được trong tình huống của họ. Vì vậy, data product cần được thiết kế ngược từ câu hỏi của consumer: họ đang quyết định điều gì, cần dữ liệu đến mức chi tiết nào, dữ liệu mới tới đâu và dùng qua giao diện nào?

Sách gợi ý sản phẩm phải dễ tiêu thụ: sạch theo quy tắc đã nêu, được chuẩn bị cho mục đích sử dụng, có thông lượng phù hợp và tương tác được với sản phẩm khác. Người xây sản phẩm cần công cụ không đòi hỏi mọi kỹ sư trở thành chuyên gia về từng hệ thống. Catalog giúp tìm kiếm sản phẩm, xem schema, bảo mật, cách sử dụng và lineage, rồi gửi yêu cầu truy cập.

Bảng 1-2 còn dùng SQL, YAML và JSON làm ví dụ về bộ kỹ năng tổng quát để kỹ sư domain tạo sản phẩm mà không phụ thuộc vào công cụ quá chuyên biệt. Đây là gợi ý về mức độ dễ tiếp cận mà nền tảng nên hướng tới, không phải danh sách kỹ năng đầy đủ hay điều kiện bắt buộc cho mọi data product.

Một contract tốt không chỉ liệt kê tên cột. Nó nói rõ ý nghĩa, đơn vị, khóa, thời điểm dữ liệu có hiệu lực, cách biểu diễn giá trị vắng mặt, chất lượng và độ mới được hứa, quyền truy cập, owner và vòng đời phiên bản. Consumer cần biết nếu SLA bị lỡ thì ai phản hồi; producer cần biết một thay đổi có phá cách đọc hiện tại không. Contract rõ giúp phát hiện bất đồng trước khi nó thành dashboard sai.

Data product không đồng nghĩa với một Kafka topic. Sản phẩm có thể được phục vụ dưới dạng event, stream, file, bảng quan hệ, graph hoặc API, miễn là giao diện và trách nhiệm được công bố. Trong mô hình kiến trúc của Zhamak Dehghani, data product còn được xem như một đơn vị triển khai gồm code, dữ liệu và metadata, cùng hạ tầng cần để vận hành. Cách nhìn này nhắc ta đừng tách pipeline khỏi dữ liệu nó tạo ra rồi để consumer tự đoán phần còn lại.

## 5. Tự phục vụ nhưng vẫn giữ chuẩn chung

Một nền tảng tự phục vụ cung cấp những đường đi đã được chuẩn hóa: lấy dữ liệu từ nguồn, biến đổi hoặc làm giàu, kiểm tra schema, khai báo metadata, cấp quyền và công bố sản phẩm. Nhờ vậy, kỹ sư domain không phải tự giải quyết mọi vấn đề hạ tầng trước khi tạo ra giá trị nghiệp vụ.

Mục tiêu không phải sao chép nguyên đội data engineering trung tâm sang từng domain. Nền tảng cung cấp khả năng dùng chung; domain vẫn quyết định dữ liệu của mình có nghĩa gì và ai cần dùng nó. Nếu công cụ quá chuyên biệt hoặc phải mở ticket cho mọi bước, self-service chỉ có trên sơ đồ.

Ở mức công việc, domain có thể lấy dữ liệu từ operational stores, rồi join, enrich, aggregate hoặc balance trước khi công bố. Tác giả hình dung self-service như những “easy buttons” và quy trình lặp lại bằng công cụ đơn giản, để kỹ sư tổng quát làm được nhiều tác vụ dữ liệu thường ngày mà không cần tự dựng một nền tảng riêng.

Governance liên kết thống nhất những điều cần để sản phẩm kết hợp được: xác thực và phân quyền, schema và serialization, metadata, cách sao chép dữ liệu/metadata, mã hóa hoặc token hóa dữ liệu nhạy cảm. Quyết định chung do đại diện domain và nhóm nền tảng cùng hình thành, sau đó được thực thi trong công cụ hoặc pipeline. Catalog và quy tắc tự động giúp domain giữ quyền tự chủ mà người tiêu dùng vẫn có thể khám phá và ghép dữ liệu.

Ở ví dụ của sách, bảo mật giữa các domain và data product gồm xác thực lẫn phân quyền; ACL hoặc role-based access control là những cách triển khai có thể dùng. Sách gọi việc tự phục vụ để cấp phát, triển khai sản phẩm và cấu hình bảo mật là **MeshOps**. Đây là cách tác giả đặt tên cho năng lực nền tảng trong mô hình của mình, không phải thuật ngữ bắt buộc của mọi data mesh.

Kỷ luật này giống một API contract: domain không cần dùng cùng database hay processor, nhưng phải công bố đủ ngữ nghĩa và hành vi mà consumer dựa vào. Xem thêm [contract của event và schema](/vi/notes/messaging/event-contracts-schemas-and-meaning/) và [lineage cùng khả năng quan sát dữ liệu](/vi/notes/messaging/data-observability-freshness-and-lineage/).

## 6. Data mesh không đồng nghĩa với mọi kiến trúc có chữ “data”

Các kiến trúc sau có thể chia sẻ một vài mục tiêu, nhưng giải quyết những phần khác nhau. Cuốn sách lưu ý ranh giới giữa data mesh và data fabric chưa có đồng thuận hoàn toàn; bảng dưới đây mô tả cách phân biệt của tác giả, không phải một chuẩn phân loại bắt buộc.

| Cách tiếp cận | Điểm tập trung | Khác biệt cần nhớ |
| --- | --- | --- |
| Data fabric | Kết nối dữ liệu phân tán bằng metadata và một lớp truy cập/virtual thống nhất | Có thể tập trung vào nền tảng công nghệ, kể cả trải nghiệm low-code; data mesh nhấn mạnh thêm quyền sở hữu, con người và quy trình của các domain |
| Data gateway | Cung cấp giao diện, bảo mật, federation và scaling cho dữ liệu | Là một cổng phục vụ; tự nó chưa tạo ra ownership và vòng đời sản phẩm |
| Data as a Service | Cung cấp dữ liệu như dịch vụ được quản lý, thường qua SaaS | Là cách cung cấp; data mesh có thể dùng SaaS nhưng không bắt buộc |
| Data democratization | Giúp nhiều người truy cập và hiểu dữ liệu | Mở quyền truy cập vẫn cần contract, chất lượng và giới hạn phù hợp |
| Data virtualization | Truy vấn dữ liệu tại nguồn mà không tạo bản sao mới | Giảm sao chép nhưng truy vấn xa có thể chậm và gây tải lên hệ thống vận hành |
| Data replication | Chuyển bản sao dữ liệu đến nơi consumer xử lý | Tốn dung lượng và cần quản lý lineage, quyền, độ mới và xóa bản sao |

Ở phần mở đầu về data fabric trên p22, sách mô tả hai cách tiếp cận cùng quan tâm đến governance và self-service, nhưng data fabric được trình bày như một cách kết nối nhiều tập dữ liệu và công cụ bằng metadata để tạo trải nghiệm truy cập thống nhất. Các trang tiếp theo mới triển khai so sánh này; ở đây nên giữ nó như cách diễn giải của tác giả, không phải ranh giới chuẩn hóa.

Trong hình dung của chương này, streaming data catalog gom sản phẩm, metadata, governance, security và self-service vào một góc nhìn chung. Tác giả cho rằng catalog như vậy vượt ra ngoài phạm vi data fabric mà họ đang mô tả. Đây là ranh giới theo cách phân loại của sách; chính sách cũng thừa nhận chưa có đồng thuận đầy đủ về data fabric, nên không nên xem câu này là định nghĩa chuẩn cho mọi sản phẩm catalog.

Các hình 1-5 và 1-6 làm rõ cách so sánh riêng của tác giả: data fabric dựng một lớp truy cập/ảo hóa chung trên các nguồn phân tán; data mesh trao quyền cho nhiều producer theo domain quản lý và công bố sản phẩm, thường qua API có code. Tác giả gọi data fabric là một phần nằm trong data mesh. Hãy đọc đó như mô hình giải thích của cuốn sách, không phải quan hệ tập hợp được mọi tài liệu hay nhà cung cấp thống nhất.

Data gateway trong sách tập trung vào trừu tượng hóa, bảo mật, mở rộng, federation và phát triển theo contract. DaaS bổ sung cách phục vụ dữ liệu được quản lý từ nguồn qua chuẩn mở, thường chạy trên SaaS; Figure 1-7 minh họa nhiều ứng dụng và kho dữ liệu cùng truy cập qua dịch vụ. Nếu nguồn ở trung tâm dữ liệu on-premises còn dịch vụ ở cloud, vẫn cần replication để đưa dữ liệu sang SaaS và phải giữ được nguồn gốc của bản sao. Vì vậy, gateway hoặc DaaS có thể là thành phần của một mesh nhưng không thay ownership theo domain.

Data democratization trong p25 nhấn mạnh giảm hàng chờ do gatekeeper và giúp người không chuyên vừa truy cập vừa hiểu dữ liệu. Chỉ mở quyền đọc là chưa đủ: người dùng cần mô tả, ngữ cảnh và cách sử dụng phù hợp. Trong môi trường thực, giới hạn quyền vẫn cần thiết; mục tiêu là làm cho đường truy cập được phép trở nên dễ tìm và dễ dùng.

Virtualization và replication giải quyết các đánh đổi khác nhau. Nếu nguồn và consumer ở xa nhau, truy vấn trực tiếp có thể tốn thời gian mạng và cạnh tranh tài nguyên với ứng dụng. Sao chép dữ liệu đem nó đến gần consumer, nhưng tạo thêm một nơi phải bảo vệ, cập nhật và xóa. Có thể kết hợp hai cách: nhân bản sang vùng địa lý phù hợp, rồi virtualize giữa các hệ thống trong vùng đó.

Sách dẫn một góc nhìn triển khai theo đó virtualization hợp với môi trường on-premises khi storage đắt và network rẻ, còn replication có lợi khi cloud khiến network đắt hơn storage. Đây là giả định kinh tế để giải thích lựa chọn, không phải quy luật giá cho mọi workload hoặc nhà cung cấp. Điều cần đo là phí truyền dữ liệu, độ trễ, tải lên nguồn, độ mới và chi phí giữ thêm bản sao.

Trong phạm vi tác giả gán cho mô hình của Zhamak Dehghani, data mesh ban đầu phục vụ use case phân tích và không bắt buộc streaming: data product có thể được cung cấp theo batch hoặc stream. Cuốn sách chủ động mở rộng ý tưởng sang data service/DaaS và chọn streaming để minh họa. Đây là lựa chọn của sách, không phải điều kiện định nghĩa data mesh.

Với lựa chọn đó, sách ưu tiên nền tảng giữ dữ liệu trong commit log, nêu Kafka, Redpanda và Amazon Kinesis như các khả năng, rồi tập trung ví dụ vào Kafka và AsyncAPI. AsyncAPI định nghĩa contract cho API bất đồng bộ; hệ sinh thái công cụ riêng có thể tạo tài liệu hoặc code từ mô tả. Bản mô tả không tự cung cấp catalog, quyền sở hữu, chất lượng hay governance của toàn mesh.

## 7. Streaming giảm độ trễ, nhưng không tự tạo ra “real-time”

Trong định nghĩa triển khai của cuốn sách, **streaming data mesh** là data mesh mà các sản phẩm dữ liệu được phục vụ bằng stream. Sau khi trích xuất, dữ liệu tiếp tục đi qua các bước biến đổi đến domain tiêu thụ mà không bị dừng ở một kho trung gian trong pipeline; sản phẩm nằm trong stream cho đến khi hết thời hạn retention. Điều này không có nghĩa hệ thống không lưu dữ liệu: commit log vẫn giữ record để consumer đọc và replay, còn consumer có thể ghi kết quả vào nơi lưu trữ của mình. Điểm sách nhấn mạnh là không bắt mọi consumer chờ một bước ghi–đọc theo lịch ở giữa đường.

Bốn nguyên tắc data mesh vì vậy phải hiện diện trong cả đường đi của stream:

| Nguyên tắc | Khi sản phẩm được phục vụ bằng stream |
| --- | --- |
| Quyền sở hữu theo domain | Domain đưa sản phẩm của mình vào luồng và chịu trách nhiệm về nó. |
| Data như một sản phẩm | Domain biến dữ liệu thành sản phẩm có thể khám phá, đáng tin và đủ chất lượng. |
| Nền tảng tự phục vụ | Công cụ giúp domain đưa dữ liệu từ nguồn đến consumer mà vẫn giữ quyền tự chủ. |
| Governance liên kết bằng máy | Chuẩn chung cho phép phân quyền, tương tác và dùng dữ liệu xuyên domain. |

Vì vậy, muốn luồng đi xuyên suốt thì cả ba đoạn ETL đều phải hỗ trợ streaming: bộ trích xuất phát dữ liệu vào luồng, engine biến đổi xử lý dữ liệu đang đi qua, và bước công bố cho phép domain tiêu thụ tích hợp sản phẩm. Gắn Kafka ở giữa một pipeline batch không tự biến toàn bộ kiến trúc thành streaming data mesh.

So với pipeline chờ đến lịch batch mới đọc dữ liệu, luồng liên tục có thể đưa thay đổi đến consumer sớm hơn. Sách lập luận rằng cùng một luồng có thể phục vụ cả trường hợp cần dữ liệu mới và trường hợp xử lý theo lô; thiết kế streaming ngay từ đầu có thể tránh phải ghép thêm một nhánh realtime khi nhu cầu phát sinh. Đây là lựa chọn kiến trúc của tác giả, không phải lý do để dùng streaming cho mọi workload. Lợi ích phụ thuộc vào cách consumer gom nhóm, giữ state và truy vấn lịch sử; stream không làm mọi phép tính tức thời hay tự thay thế mọi kho phân tích.

Điều đó hữu ích khi dữ liệu vận hành thay đổi nhanh, chẳng hạn trạng thái tồn kho theo cửa hàng hoặc giao dịch mới. Nếu dữ liệu huấn luyện mô hình đã cũ so với dữ liệu dùng lúc chấm điểm, **training-serving skew** có thể khiến dự đoán kém phù hợp. Luồng cập nhật liên tục có thể giảm độ trễ giữa hai tập dữ liệu; nó không tự bảo đảm hai phía dùng cùng quy tắc hay phiên bản mô hình.

“Streaming” cũng không đồng nghĩa mọi phép tính hoàn tất ngay lập tức. Độ trễ đầu-cuối còn phụ thuộc thời gian lấy nguồn, truyền mạng, cửa sổ gom nhóm, xử lý trạng thái, lưu đầu ra và khả năng consumer đọc. Một stream processor có thể ghi checkpoint hoặc state store để khôi phục; điều quan trọng là luồng xử lý không phải chờ một batch định kỳ mới bắt đầu.

Một sản phẩm stream vẫn cần retention. Nếu dữ liệu hết hạn trước khi consumer phục hồi, consumer có thể không dựng lại được state. Vì vậy, thiết kế cần chọn độ mới, retention, khả năng replay và cơ chế xử lý consumer chậm cùng nhau.

## 8. Đưa từng event vào lake có thể tạo một nút thắt mới

Trong lập luận của sách, stream platform đã tổ chức dữ liệu theo partition và có thể hỗ trợ các cách đọc hiệu quả như indexing. Cơ chế cụ thể tùy nền tảng; chẳng hạn, partition của Kafka không đồng nghĩa với một secondary index cho mọi truy vấn. Nếu lấy dữ liệu khỏi stream rồi ghi vào một kho trung gian trước khi pipeline xử lý xong, nhóm lại phải thiết kế cách partition, index, bucket hoặc compact dữ liệu để bước tiếp theo đọc hiệu quả. Nếu mỗi event được ghi thành một file riêng, data lake phải theo dõi thêm metadata cho từng file; điều đó có thể làm tăng bộ nhớ, request đến object storage và thời gian điều phối query. Các task song song cũng dễ lệch tải: chỉ vài task xử lý phần lớn dữ liệu.

Cuốn sách nêu khả năng chi phí cloud tăng gấp mười khi số request dữ liệu và metadata tăng mạnh. Hãy đọc con số này như cảnh báo của tác giả về một tình huống cụ thể, không phải hệ số cố định cho mọi lake hay workload. Mức ảnh hưởng thực tế phụ thuộc kích thước file, định dạng, catalog, query engine và cách lưu trữ.

Một giải pháp là compaction: gộp các file nhỏ thành file lớn hơn. Nhưng compaction cần thêm công việc và thường làm dữ liệu tới warehouse chậm hơn. Ta vừa giảm chi phí truy vấn về sau, vừa thêm một bước vào SLA hiện tại. Đó là đánh đổi giữa độ mới và hiệu quả đọc, không phải lý do để cấm lake trong kiến trúc streaming.

Thay vì ghi từng event thành một file cuối cùng, hệ thống có thể gom theo kích thước hoặc khoảng thời gian, rồi xuất bản một thế hệ dữ liệu đã kiểm tra. Nếu consumer cần truy vấn phân tích hoặc dữ liệu lịch sử, một bản lưu có tổ chức vẫn có giá trị; chỉ cần nói rõ bản stream hay bản lake là giao diện nào và độ trễ nào được hứa. Bài [batch và stream cùng phục vụ một phép tính](/vi/notes/messaging/batch-stream-models-and-data-integration/) đi sâu hơn vào cửa sổ, tính lại và dữ liệu đến muộn.

Reverse ETL — còn được gọi là **data activation** — đi chiều ngược lại: đưa dữ liệu hoặc kết quả phân tích từ mặt phẳng phân tích trở lại ứng dụng vận hành. Cách này hữu ích khi dữ liệu được làm giàu hoặc chuẩn hóa trong warehouse, nhưng các công cụ ETL và warehouse thường được tối ưu cho luồng đi xuống tới phân tích, không phải truy vấn nóng của ứng dụng khách hàng. Đặt warehouse giữa hai ứng dụng cấp một có thể tạo phụ thuộc vào một hệ thống không được thiết kế cho đường request đó. Mesh cho phép domain công bố dữ liệu theo giao diện để nhiều hướng tiêu thụ cùng tồn tại; ứng dụng chọn đường phù hợp thay vì buộc mọi thứ đi qua warehouse.

## 9. Lambda và Kappa trả lời hai cách tổ chức lịch sử

**Lambda architecture** có hai nhánh. Nhánh batch đọc toàn bộ lịch sử và tạo kết quả đầy đủ nhưng thường trễ. Nhánh streaming tạo một góc nhìn mới hơn, đôi khi chỉ giữ state trong một khoảng thời gian. Hai kết quả phải được đồng bộ hoặc hợp nhất; nếu cùng logic được cài hai lần, chúng có thể lệch nhau.

Ví dụ, kho batch đã tổng hợp tới ngày hôm qua, còn cửa sổ realtime giữ event mới nhất. Một khách hàng có thể xuất hiện ở nhánh realtime nhưng chưa có trong lịch sử, hoặc chỉ còn phiên bản mới nhất trong materialized view. Để trả lời truy vấn lịch sử mới nhất, pipeline phải ghép hai nguồn và quyết định phiên bản nào thắng.

**Kappa architecture** đơn giản hóa bằng cách dùng một log sự kiện làm nguồn để xử lý hiện tại và dựng lại lịch sử. Khi logic thay đổi, consumer có thể đọc lại log để tạo lại kết quả thay vì duy trì riêng một nhánh batch. Đổi lại, log phải giữ đủ dữ liệu, replay phải kịp hoàn thành, và hệ thống phải quản lý phiên bản logic cùng các đầu ra được dựng lại.

Sự khác nhau giữa hai nhánh Lambda thấy rõ khi chúng giữ dữ liệu trong những khoảng thời gian khác nhau. Ví dụ trong sách có thể đọc như sau:

| Góc nhìn | Trạng thái ví dụ |
| --- | --- |
| Lịch sử của nhánh batch | Khóa 1 từng có `foo`, rồi `bar`; khóa 2 có `streaming`; khóa 3 chưa được batch xử lý. |
| View realtime | Khóa 1 giữ giá trị mới nhất `bar`; khóa 3 vừa đến với giá trị `data mesh`; khóa 2 đã rời kho online sau thời hạn lưu 24 giờ. |
| Kết quả cần đồng bộ | Giữ phiên bản mới nhất của khóa 1, đồng thời lấy khóa 2 từ lịch sử và khóa 3 từ view realtime. |

Materialized view trong ví dụ này giữ giá trị mới nhất theo khóa; nó không tự chứa toàn bộ lịch sử. Muốn có góc nhìn lịch sử mới nhất, hệ thống phải hợp nhất view realtime với dữ liệu batch, xử lý khóa trùng và biết nguồn nào có phiên bản mới hơn. Đó là công việc đồng bộ bổ sung của Lambda, bên cạnh việc duy trì hai nhánh.

Cuốn sách dùng CAP để giải thích vì sao một nhánh lịch sử và một nhánh realtime có thể đưa ra state khác nhau. Cách diễn đạt “chọn hai trong ba” dễ gây hiểu nhầm: trong một mạng có thể bị phân vùng, hệ thống phải quyết định phản hồi mọi yêu cầu hay từ chối một số thao tác để giữ nhất quán mạnh. Partition tolerance không phải nút có thể tắt trong một hệ thống phân tán. Hãy xem CAP là một điều kiện khi mạng bị chia cắt, không phải nhãn cố định để xếp mọi database thành “CP” hoặc “AP”.

Hình CAP của sách đặt tên một số cơ sở dữ liệu vào các vùng của biểu đồ để minh họa. Không nên dùng vị trí trong hình làm phân loại hiện hành: hành vi còn phụ thuộc phiên bản, cấu hình, thao tác và kiểu lỗi mạng. Điều cần giữ lại là giới hạn khi partition xảy ra, cùng quyết định cụ thể hệ thống đưa ra giữa consistency và availability.

Sách cũng chỉ ra rằng Kappa cần cân bằng dữ liệu ngay từ đầu pipeline. Nếu partition và phân phối công việc hợp lý, các bước sau có thể tránh một phần thao tác compaction/optimization kéo dài; cân bằng muộn sau khi dữ liệu đã lệch sẽ khiến một vài task trở thành điểm nghẽn. Đây là hướng thiết kế để giảm công việc bổ sung trong pipeline của sách, chứ không bảo đảm rằng mọi sink như lake hoặc warehouse đều không còn cần tối ưu lưu trữ.

## 10. Log, event-driven và event sourcing không phải cùng một điều

Trong mô hình Kappa, log chỉ nhận bản ghi mới ở cuối và mỗi record có offset. Topic được chia thành partition để nhiều consumer xử lý song song; offset giúp consumer tiếp tục từ vị trí đã đọc hoặc bắt đầu replay từ một vị trí đã chọn. Log có thể giữ dữ liệu nóng ở broker và chuyển segment cũ sang tầng lưu trữ rẻ hơn.

Một commit log có thể giữ đủ dữ liệu để stream processor thực hiện join hoặc aggregate có state giữa nhiều luồng, rồi replay lại từ offset khi cần dựng lại kết quả. Đó là một trong những lý do Kappa cần nền tảng có khả năng trả lại lịch sử cho consumer. Nếu chỉ tăng dung lượng ngay trên broker, nhóm phải thêm broker và phân phối lại partition; cách đó cũng tăng nhu cầu tài nguyên ở tầng nóng. Tiered storage chuyển dữ liệu ít được đọc sang object storage, còn dữ liệu nóng gần broker để lấy nhanh. Khi dùng tầng lạnh, consumer phải có thể yêu cầu dữ liệu lịch sử từ lớp lưu trữ ấy — khác với hệ thống chỉ phục vụ message mới nhất.

**Event-driven architecture** thường dùng event để thông báo rằng trạng thái đã đổi, để subscriber thực hiện hành động. **Event sourcing** dùng chuỗi event làm lịch sử sự thật để dựng state. Một broker có retention dài và khả năng replay giúp xây hệ thống dựa trên lịch sử, nhưng chỉ replay được log không tự biến nghiệp vụ thành event sourced: đội cần xác định event nào là nguồn sự thật, cách sửa sai và cách dựng lại state.

Hình 2-5 của sách đặt event sourcing bên trong event-driven architecture. Đây là cách nhìn phù hợp để nhấn mạnh rằng event sourcing dùng event làm lịch sử có thẩm quyền, trong khi nhiều hệ thống event-driven chỉ phát thông báo để subscriber hành động rồi vẫn giữ trạng thái chính ở database khác. Dùng message broker hay phát event chưa đủ để biến một hệ thống thành event sourced.

Materialized view được cập nhật khi dữ liệu đến, còn view thông thường tính kết quả khi có truy vấn. Trong Lambda, materialized view có thể giữ phiên bản mới nhất của mỗi khóa, nhưng phải ghép với lịch sử batch khi cần kết quả đầy đủ. Join lịch sử trong cơ sở dữ liệu quan hệ có thể đọc/ghi nhiều lần xuống đĩa; stream có thể kết hợp sự kiện khi chúng đi qua, nhưng vẫn phải quản lý state, checkpoint và phục hồi. Tiered storage cũng không phải miễn phí hay luôn sẵn: Kafka 4.4 yêu cầu cấu hình và một triển khai RemoteStorageManager; tài liệu hiện hành còn liệt kê giới hạn với topic compacted. Kiểm tra phiên bản, nền tảng và kiểu topic trước khi dựa vào tiered storage để cam kết replay lịch sử.

## 11. Ranh giới domain phụ thuộc nguồn, địa lý và luật

Khi xác định domain, hãy nhìn trước hết vào phía tạo ra dữ liệu. Nhóm nào hiểu nghiệp vụ, ai duy trì ứng dụng, dữ liệu bắt nguồn ở đâu và hệ thống nằm ở đâu đều ảnh hưởng đến ranh giới. Các yếu tố tạo sản phẩm thường quyết định domain nhiều hơn nơi consumer dùng sản phẩm. Consumer cần được đảm bảo về chất lượng và độ tin cậy; producer chịu trách nhiệm làm ra bằng chứng cho cam kết đó. Sách ví việc này như chọn rau ở cửa hàng: người mua nhìn cách sản phẩm được bảo vệ và nhãn nguồn gốc để tin tưởng, còn người trồng và nhà phân phối phải bỏ công giữ chất lượng.

Có thể bắt đầu từ nơi dữ liệu được tạo — ứng dụng, database nguồn, nhóm nghiệp vụ — hoặc từ nhóm đang giải một bài toán kinh doanh. Những tín hiệu ấy không phải lúc nào cũng trùng nhau; cần xác định ai có đủ ngữ cảnh để chịu trách nhiệm. Khoảng cách địa lý lớn có thể làm trao đổi giữa nhóm khó hơn, kéo dài đường dữ liệu và khiến SLA trễ; nhiều công cụ xử lý cũng không được thiết kế để đặt hai đầu quá xa nhau. Khi đó có thể tạo domain ingestion gần nguồn, công bố sản phẩm qua mesh và để domain ban đầu tiêu thụ nó. Domain nguồn nhân bản sản phẩm qua khoảng cách rồi phục vụ một bản gần consumer; consumer không cần tự vận hành topology đó, còn dữ liệu vẫn đi qua sản phẩm đã công bố.

Vùng địa lý còn có ý nghĩa pháp lý. Data sovereignty quy định dữ liệu nào được lưu, truyền và sử dụng ở đâu. Vi phạm đôi khi ảnh hưởng tới toàn bộ tập dữ liệu liên quan chứ không chỉ bản ghi cụ thể bị lộ, nên ranh giới domain theo khu vực có thể giúp đặt governance trước khi chia sẻ dữ liệu. Metadata nên ghi nguồn gốc và đánh dấu thuộc tính nhạy cảm. Khi luật chỉ áp dụng cho một số trường, có thể mã hóa, token hóa, làm mờ hoặc lọc đúng các thuộc tính ấy thay vì chặn mọi dữ liệu. Quy tắc cần cấu hình và triển khai được độc lập để khi luật đổi, nhóm có thể cập nhật sớm mà không phải sửa lớn toàn bộ pipeline.

Hybrid cloud có thể giữ hệ thống on-premises và cloud trong cùng domain khi chính sách bảo mật khiến endpoint tại chỗ không thể mở cho domain khác. Domain nhân bản dữ liệu và metadata từ trung tâm dữ liệu lên cloud, làm giàu dữ liệu rồi công bố product; consumer chỉ thấy product và lineage, không phải topology được bảo vệ.

Multicloud có thể tăng khả năng chịu sự cố của một nhà cung cấp và cho phép phục vụ khách hàng từ nơi gần họ hơn, nhưng replication giữa cloud cũng có chi phí và độ trễ. Các bản sao có thể nằm trong một domain hoặc nhiều domain tùy mục đích. Với disaster recovery, active-passive giữ một phía dự phòng ít dùng và thường chuyển toàn bộ ứng dụng sang đó khi có sự cố; active-active khai thác cả hai phía và chỉ chuyển ứng dụng bị ảnh hưởng, nhưng cần replication hai chiều cùng cách xử lý state nhất quán. Trong mesh, domain có thể công bố sản phẩm từ database dự phòng để giảm tải lên database đang hoạt động, hoặc lấy từ một trong hai database active-active sau khi tính đến độ trễ sao chép. Analytics trên cloud khác có thể là domain riêng tiêu thụ sản phẩm từ domain vận hành. Không phải ứng dụng nào cũng cần disaster recovery đa cloud; hãy chọn theo mức sẵn sàng, thời gian khôi phục và chi phí đã hứa.

## 12. Domain, subdomain và bounded context có liên hệ nhưng không đồng nhất

Subdomain giúp mô tả một phần của vùng nghiệp vụ. Nó không nhất thiết phải trở thành một data mesh riêng lồng trong domain. Cấu trúc nhiều tầng có thể làm catalog và metadata khó quản lý; đôi khi cách đơn giản hơn là công bố quan hệ cha-con như metadata để consumer hiểu sản phẩm thuộc đâu.

Trong cách trình bày của sách, subdomain vẫn có thể xuất hiện như domain cấp cao nhất của mesh, còn quan hệ cha-con chỉ là metadata. Có thể dùng quan hệ kế thừa để làm công cụ self-service dễ quản lý hơn, nhưng sẽ tăng độ phức tạp triển khai. Một subdata mesh độc lập cũng có thể cần quá nhiều metadata và gây khó tìm kiếm; giữ catalog phẳng rồi mô tả quan hệ subdomain trong metadata thường dễ duy trì hơn.

Shared domain có thể chứa logic tích hợp hoặc dữ liệu nhiều nhóm cùng cần. Hãy giữ phạm vi đó nhỏ và tên gọi đủ chung để các nhóm hiểu. Nếu domain ranh giới mơ hồ, mọi người có thể tranh luận ai sở hữu dữ liệu hoặc cùng sửa một mô hình. Doanh nghiệp nên đặt ranh giới rõ theo mục đích, quy trình, dữ liệu và nhóm chịu trách nhiệm, rồi công bố integration point giữa chúng.

Ví dụ, một nhà bán lẻ có thể có domain sản phẩm và domain khách hàng do hai nhóm chuyên trách hiểu và duy trì. Domain bán hàng tiêu thụ sản phẩm của cả hai, kết hợp với giao dịch rồi công bố dữ liệu bán hàng cho phân tích. Mỗi domain cần có một nhóm Agile/DevOps chịu trách nhiệm và các điểm tích hợp đủ rõ để nhóm khác hiểu. Nếu cần domain dùng chung để chuẩn hóa dữ liệu, hãy giữ nó nhỏ và có mục đích cụ thể thay vì biến thành một đội trung tâm sở hữu mọi thứ.

**Domain-driven design (DDD)** giúp nói về mô hình và quy tắc của nghiệp vụ. Domain model gom ý tưởng, kiến thức, chỉ số, mục tiêu và từ vựng của bài toán, đồng thời nêu quan hệ giữa các khái niệm. Nó giúp nhóm thống nhất vấn đề trước khi vội chốt mục tiêu hay giải pháp bằng những thuật ngữ khác nhau. Domain logic giải thích vì sao domain tồn tại và gồm những quy tắc nghiệp vụ; các entity thể hiện quy tắc bằng dữ liệu cùng hành vi. **Bounded context** nhóm logic và độ phức tạp có liên quan vào một phạm vi nhất quán, có thể gợi ý domain hoặc subdomain nhưng không tự ánh xạ một-một sang data mesh. **Ubiquitous language** là bộ từ vựng mà chuyên gia nghiệp vụ và kỹ sư cùng dùng; nó giúp kỹ sư diễn đạt lỗi kỹ thuật theo ngữ cảnh nghiệp vụ và giúp chuyên gia mô tả quy tắc tới mức kỹ thuật có thể triển khai.

DDD còn nhấn mạnh ba việc: tập trung vào domain cốt lõi và logic của nó, để thiết kế phức tạp dựa trên mô hình domain, và cùng làm việc với chuyên gia nghiệp vụ. Khi các nhóm bất đồng về phần dữ liệu dùng chung, sách điểm qua bốn cách phối hợp: **Separate Ways** chấp nhận dữ liệu trùng lặp khi chi phí phối hợp lớn hơn lợi ích dùng chung; **Customer–Supplier** để producer ưu tiên nhu cầu consumer qua thỏa thuận; **Partnership** cùng thay đổi một mô hình theo quyết định chung; **Conformist** để consumer theo mô hình của producer khi họ không thể chi phối mô hình đó, chẳng hạn với gói của nhà cung cấp. Mỗi cách giải quyết một kiểu phụ thuộc; không có mẫu nào xóa nhu cầu thỏa thuận.

Chọn **Separate Ways** khi giữ hai mô hình riêng rẻ hơn việc phối hợp nhưng cần chấp nhận trùng lặp. **Customer–Supplier** phù hợp khi producer đồng ý tiếp nhận ưu tiên của consumer qua một thỏa thuận; hai bên vẫn có thể bất đồng về thứ tự công việc. **Partnership** đòi hỏi các nhóm cùng ra quyết định và cùng thay đổi phần tích hợp. **Conformist** thường xuất hiện khi consumer khó tác động tới producer, như khi phải dùng mô hình của một gói bên ngoài hoặc phần tích hợp quá phức tạp để tự chi phối. Đây là cách phối hợp giữa các nhóm, không phải bốn cấu trúc database.

Trong mô hình của sách, event và entity phát sinh từ ứng dụng theo DDD có thể trở thành dữ liệu rồi được công bố thành data product. Khi nhiều domain cùng cần account hoặc employee, DDD giúp làm rõ ngữ nghĩa trước khi chọn sản phẩm dùng chung, bản sao có quản lý hay contract giữa các mô hình riêng.

Các khái niệm này gợi ý nơi tìm ownership, nhưng không ánh xạ một-một. Domain, bounded context, team, service và data product có thể liên quan nhưng không phải cùng một đối tượng. Không nên vẽ sơ đồ tổ chức rồi biến mỗi ô thành một topic hay service. Trước hết cần hiểu quy tắc nghiệp vụ và thay đổi nào nên được giữ cùng nhau. Xem thêm [domain, bounded context và cấu trúc giao tiếp event-driven](/vi/notes/messaging/event-driven-topologies-and-data-ownership/).

## 13. Ai duy trì data product sau khi nó được công bố?

Cuốn sách tách hai vai trò, nhưng một người có thể đảm nhiệm cả hai.

**Data product engineer** đưa dữ liệu từ database vận hành vào nền tảng, chuẩn hóa kiểu theo data product model hoặc định dạng chung, làm sạch, join hoặc aggregate, rồi công bố sản phẩm. Engineer áp dụng tokenization/mã hóa khi quy định yêu cầu, giữ lineage kể cả lineage đệ quy từ product của domain khác, và duy trì governance kế thừa trên sản phẩm được tạo từ dữ liệu ấy. Khi consumer tăng, engineer mở rộng pipeline và serving layer để nhiều nhóm dùng được mà không làm giảm chất lượng.

**Data product owner** — đôi khi gọi là data steward — là vai trò bán kỹ thuật, hiểu ai đang dùng sản phẩm, cách họ dùng và họ có hài lòng không. Owner cấp quyền, bảo đảm authentication, authorization và governance phù hợp yêu cầu bảo mật; theo dõi throughput, hiệu năng, chất lượng và mức hài lòng; đưa usage metrics vào catalog và công cụ observability chung; đồng thời tham gia quyết định governance liên kết.

Owner cũng phối hợp cấp tài nguyên bằng công cụ self-service, bảo đảm sản phẩm có đủ tài nguyên để đạt độ sẵn sàng, SLA và bảo mật. Họ quản lý phiên bản, bug, yêu cầu tính năng, phát hành, kết thúc hỗ trợ, phản hồi người dùng, chi phí và chargeback. Đây không chỉ là người “đặt tên” sản phẩm; họ chịu trách nhiệm để product có người vận hành và một vòng đời rõ ràng.

Sản phẩm chỉ có owner trên catalog nhưng không ai trực vận hành thì chưa có ownership thật. Cần biết ai phát hiện lỗi, ai phản hồi consumer, ai duyệt thay đổi và ai có quyền công bố bản mới.

## 14. Công cụ là lựa chọn triển khai, không phải định nghĩa

Cuốn sách liệt kê các nhóm công cụ: streaming platform như Kafka, Redpanda, Pulsar hoặc Amazon Kinesis; integration như Kafka Connect; xử lý như ksqlDB, Flink hoặc dịch vụ managed; Schema Registry để quản lý schema; catalog như Apache Atlas hoặc Amundsen để tìm sản phẩm. Chương 1 nhấn mạnh nền tảng có commit log phù hợp với cách triển khai streaming của sách. Kafka và AsyncAPI là lựa chọn của ví dụ, không phải công nghệ bắt buộc của data mesh.

Mỗi công cụ chỉ giải quyết một phần. Broker vận chuyển và giữ record theo retention; schema registry quản lý schema; AsyncAPI mô tả contract của giao diện message; generator là công cụ riêng có thể tạo tài liệu hoặc code từ contract; catalog giúp khám phá metadata; processor biến đổi dữ liệu. Không một công cụ đơn lẻ nào tự xác định ngữ nghĩa nghiệp vụ, owner, SLA và cách giải quyết yêu cầu consumer.

Khi chọn công cụ, hãy bắt đầu từ những khả năng domain cần tự làm: onboard nguồn, kiểm tra contract, theo dõi lineage, cấp quyền, replay và quan sát chất lượng. Nền tảng chung đáng giá khi nó giảm công việc lặp lại mà không buộc mọi domain phải dùng cùng một mô hình dữ liệu nội bộ.

## 15. Chargeback cần đo đúng loại chi phí

Khi quyền sở hữu được phân tán, câu hỏi “ai trả tiền cho sản phẩm này?” cũng xuất hiện. Cuốn sách nêu vài cách phân bổ; không có cách nào đúng cho mọi tổ chức.

| Cách tính | Cách làm | Đánh đổi |
| --- | --- | --- |
| Gắn tài nguyên với consumer | Gán instance hoặc container cụ thể cho nhóm dùng | Dễ giới hạn dịch vụ theo nhóm, nhưng dễ over-provision; dịch vụ dùng chung có thể tiêu thụ tài nguyên chưa được tính tiền. Đặt giới hạn chặt cũng có thể làm SLA của product giảm. |
| Đo theo tác vụ | Đo network, vCPU và bộ nhớ cho request rồi quy chi phí tài nguyên đang chạy về product/tác vụ | Dùng được hạ tầng chung và có thể tính lại ở các thời điểm khác nhau, nhưng cần metering và phép quy đổi đáng tin. |
| Chia phần trăm chi phí | Các consumer thỏa thuận chia tổng chi phí vận hành theo tỷ lệ cố định | Dễ triển khai vì không cần đo từng request, nhưng spike khó dự đoán, phần trăm sai gây thu thiếu/thừa và không cho biết mức dùng thật của từng consumer. |
| Theo sản phẩm và tài nguyên | Công cụ monitoring của control plane đo usage và tài nguyên rồi phân bổ về từng product | Có thể hỗ trợ chargeback tự động, đổi lại cần thiết lập observability, đơn vị đo và cách tính chi phí rõ. |

Nếu chi phí sản phẩm được tính sai, owner có thể tối ưu cho số liệu chargeback thay vì trải nghiệm consumer. Hãy công bố đơn vị đo, thời điểm tính và cách xử lý chi phí dùng chung. Trước khi thu tiền, cần có số liệu đủ để consumer hiểu khoản phí đến từ đâu.

## 16. Ví dụ: domain Kho công bố sản phẩm tồn kho

Giả sử ứng dụng cửa hàng lưu từng thay đổi tồn kho trong database vận hành. Nhóm Kho hiểu ý nghĩa của SKU, địa điểm, số lượng khả dụng, hàng đang giữ cho đơn chưa thanh toán và thời điểm dữ liệu có hiệu lực. Nhóm Analytics muốn biết cửa hàng nào có thể giao sản phẩm ngay.

Nhóm Kho là producer. Họ trích xuất thay đổi, định nghĩa các trường, kiểm tra rằng số lượng không âm theo quy tắc nghiệp vụ, gắn timestamp và công bố product tồn kho. Catalog cho biết owner, ý nghĩa các trường, schema, cách xin quyền, độ mới và SLA. Analytics là consumer: nhóm đọc product qua contract, kết hợp với đơn hàng của mình, rồi chịu trách nhiệm về cách diễn giải metric báo cáo.

Nếu Analytics cần thông tin trong vài giây, một stream có thể phù hợp. Nếu báo cáo chỉ chạy mỗi đêm, batch hoặc một snapshot vẫn có thể là lựa chọn tốt hơn. Nếu database Kho nằm ở vùng địa lý khác, nhóm có thể công bố một sản phẩm tại vùng consumer thay vì để mọi truy vấn đi xuyên mạng. Nếu số lượng bị tính khác nhau giữa hai domain, cần giải quyết định nghĩa và lineage; đổi từ batch sang Kafka không sửa được khác biệt ngữ nghĩa.

### Điều kiện đổi

Giả sử owner chuyển từ nhóm Kho sang nhóm Nền tảng nhưng schema không đổi. Contract vẫn chưa đủ. Cần chuyển rõ trách nhiệm về chất lượng, SLA, on-call, quyền cấp truy cập, catalog, lineage, versioning, xử lý incident và ngân sách. Consumer cần biết ai quyết định khi định nghĩa “có thể giao ngay” đổi. Nếu chỉ đổi tên owner mà không chuyển quyền và trách nhiệm vận hành, product không có người chịu trách nhiệm thực sự.

## 17. Tự kiểm tra

1. Một topic Kafka đã có schema có đủ để gọi là data product chưa? Consumer còn cần biết gì?
2. Khi nào virtualization hợp lý hơn replication? Điều gì đổi nếu nguồn nằm ở vùng xa?
3. Vì sao data mesh vừa phân tán ownership vừa cần governance chung?
4. Lambda có hai nhánh batch và stream; Kappa đơn giản hóa điểm nào và đòi hỏi retention/replay gì?
5. Nếu owner đổi nhưng contract giữ nguyên, những trách nhiệm nào phải bàn giao?
6. Consumer muốn một SLA chặt hơn khả năng nguồn cung cấp. Domain cần sửa contract, pipeline hay cả hai?
7. Một nguồn dữ liệu ở xa domain tiêu thụ. Khi nào nên tách domain ingestion, và ai chịu trách nhiệm về sản phẩm đã nhân bản?
8. Khi nào quan hệ subdomain chỉ nên nằm trong metadata? Bốn mẫu Separate Ways, Customer–Supplier, Partnership và Conformist giúp giải quyết loại phụ thuộc nào?
9. Engineer và owner chia nhau việc gì trong lineage, quyền truy cập, SLA, observability và chargeback?

**Gợi ý trả lời:** hãy lần theo producer, contract, consumer, nguồn gốc dữ liệu và người vận hành. Một chuẩn schema không tự nói dữ liệu có đúng ngữ nghĩa hay đủ mới. Replication giảm đường truy vấn xa nhưng tạo bản sao cần governance. Kappa giảm hai đường tính toán, nhưng đòi hỏi log lịch sử và năng lực replay. Chuyển owner cần chuyển quyền quyết định và quy trình vận hành, không chỉ sửa catalog.

## 18. Đọc tiếp và phạm vi nguồn

Bài này dựa trên *Streaming Data Mesh: A Model for Optimizing Real-Time Data Services*, Chương 1–3, PDF pp.15–56. Các chương giới thiệu data mesh, streaming data mesh, Lambda/Kappa, event log, xác định domain theo nguồn và tổ chức, dữ liệu chủ quyền, hybrid/multicloud, DDD, vai trò domain, công cụ và chargeback.

Tài liệu bổ sung giúp phân biệt ý tưởng gốc với lựa chọn triển khai hiện tại:

- [Data Mesh Principles and Logical Architecture — Zhamak Dehghani](https://martinfowler.com/articles/data-mesh-principles.html): bốn nguyên tắc và data product trong data mesh; đây là phần trình bày của tác giả, không phải chuẩn kỹ thuật.
- [Apache Kafka 4.4: Tiered Storage](https://kafka.apache.org/44/operations/tiered-storage/): cấu hình tầng local/remote và giới hạn của triển khai hiện tại.
- [AsyncAPI 3.1.0 Specification](https://www.asyncapi.com/docs/reference/specification/v3.1.0): cấu trúc mô tả channel, message và operation; [AsyncAPI Generator](https://www.asyncapi.com/docs/tools/generator): công cụ riêng dùng tài liệu đó để tạo tài liệu hoặc code theo template.
- [Gilbert và Lynch: Brewer’s Conjecture and the Feasibility of Consistent, Available, Partition-Tolerant Web Services](https://groups.csail.mit.edu/tds/papers/Gilbert/Brewer2.pdf): điều kiện CAP khi xảy ra partition.

Bài không yêu cầu dùng Kafka, không khẳng định mọi workload cần streaming, và không quyết định domain hay team phải có ranh giới một-một. Các ngưỡng SLA, retention, chargeback và quy tắc dữ liệu phải xuất phát từ nhu cầu consumer, luật áp dụng và khả năng vận hành thực tế.

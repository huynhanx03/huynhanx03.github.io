---
title: "Feature store: từ dữ liệu lịch sử đến dự đoán online"
category: "Messaging"
tags: ["feature-store", "machine-learning", "point-in-time", "freshness", "data-products"]
description: "Theo một feature từ dữ liệu nguồn đến lịch sử huấn luyện và lần dự đoán online; phân biệt thời điểm sự kiện, thời điểm dữ liệu sẵn sàng và nơi lưu."
updated: 2026-11-03
translationKey: "messaging/feature-stores-online-offline-and-data-consistency"
draft: false
---

Một hệ thống phát hiện giao dịch đáng ngờ cần biết số lần mua gần đây của khách hàng. Khi mô hình được huấn luyện, ta cần dựng lại những gì hệ thống có thể biết tại thời điểm giao dịch cũ. Khi có giao dịch mới, dịch vụ lại cần lấy feature đủ nhanh để trả lời request hiện tại. Hai việc dùng cùng một ý nghĩa nghiệp vụ nhưng có thể đọc từ hai đường lưu trữ khác nhau.

Feature store giúp tổ chức các feature để dùng lại cho huấn luyện và phục vụ dự đoán. Nó không tự biến dữ liệu thô thành feature đúng, không đảm bảo dữ liệu luôn mới, và không tự ngăn mọi dạng rò rỉ dữ liệu. Muốn hiểu feature store, ta cần theo dõi dữ liệu, thời gian và hợp đồng qua cả hai đường đi.

Nếu cần ôn cách dữ liệu được công bố thành sản phẩm cho nhiều domain, xem [Kiến trúc và thực hành streaming data mesh](/vi/notes/messaging/streaming-data-mesh-architecture-and-practice/). Các ranh giới về transaction nằm trong [ACID: transaction bảo vệ dữ liệu đến đâu?](/vi/notes/database/acid/); giới hạn của lời gọi qua mạng được giải thích trong [Giao tiếp giữa dịch vụ](/vi/notes/network/api-communication/).

## 1. Vì sao feature store xuất hiện?

Một feature là một giá trị có thể đo hoặc tính từ dữ liệu, chẳng hạn tổng giá trị đơn hàng trong 30 ngày, số lần đăng nhập thất bại, hay số phút kể từ lần mua gần nhất. Mô hình không làm việc trực tiếp với toàn bộ lịch sử giao dịch; nó nhận một vector gồm các feature được sắp đúng tên, kiểu và ý nghĩa.

Trước khi có quy trình chung, mỗi nhóm khoa học dữ liệu thường tự tìm bảng, tự làm sạch và tự ghép lịch sử. Cùng một khái niệm như số lần mua có thể được tính ở nhiều nơi với cửa sổ thời gian khác nhau. Người xây mô hình có thể không biết dữ liệu mới đến lúc nào, được sửa bởi ai, hoặc có được phép dùng cho mục đích đó hay không.

Hình 9-1 trong sách trích một ước lượng khảo sát năm 2016: phần lớn thời gian được gán cho việc làm sạch và tổ chức dữ liệu, tiếp theo là thu thập tập dữ liệu, khai phá mẫu và các công việc khác. Đây là ví dụ lịch sử nhằm cho thấy dữ liệu chuẩn bị có thể chiếm nhiều công sức; tỷ lệ đó không phải định luật hay benchmark đúng cho mọi đội ngày nay.

Chú thích sách làm tròn hai phần chuẩn bị lớn nhất — 60% làm sạch/tổ chức và 19% thu thập — thành khoảng 80% thời gian. Các con số đến từ khảo sát được dẫn lại năm 2016, nên dùng để hiểu lập luận về ownership, không để dự báo effort hiện tại.

## 2. Feature engineering biến dữ liệu thành đầu vào có nghĩa

Feature engineering là việc chọn, làm sạch, kết hợp và biểu diễn dữ liệu sao cho phù hợp với câu hỏi của mô hình. “Ba lần mua gần nhất” chưa đủ rõ nếu ta chưa biết: tính theo giao dịch nào, theo cửa sổ nào, dùng thời gian sự kiện hay thời gian hệ thống nhận sự kiện, và xử lý giao dịch bị hủy ra sao.

Một feature cần có tên ổn định, kiểu dữ liệu, đơn vị, entity mà nó mô tả, quy tắc tính và thời gian hiệu lực. Nếu feature đổi từ “số đơn trong ngày UTC” sang “số đơn trong 24 giờ lăn”, kiểu vẫn có thể là số nguyên nhưng ý nghĩa đã đổi. Ghi rõ semantics giúp người huấn luyện và dịch vụ phục vụ hiểu cùng một dữ liệu.

Feature store tổ chức việc đăng ký, truy xuất, lịch sử và cấp feature cho các nhu cầu phân tích hoặc phục vụ mô hình. Phần tính feature có thể nằm trong pipeline khác. Không nên nghe từ “store” rồi mặc định rằng kho tự làm sạch, tính toán và xác minh mọi feature.

Data engineer có thể chuẩn bị feature một lần rồi công bố qua hợp đồng để nhiều thí nghiệm hoặc cửa sổ thời gian dùng lại, thay vì mỗi data scientist tự dựng một pipeline gần giống. “Write once” là mục tiêu giảm lặp và lệch logic; khi định nghĩa, nguồn hay dữ liệu quá khứ đổi, feature vẫn cần version, backfill và kiểm tra lại.

## 3. Tách phần chuẩn bị dữ liệu khỏi phần thử nghiệm mô hình

Sách đặt data engineer và data scientist vào hai vai trò bổ sung nhau. Data engineer chịu trách nhiệm tìm nguồn, làm sạch, chuẩn hóa, tạo lịch sử có thể lặp lại và làm cho feature sẵn có qua một giao diện ổn định. Data scientist dùng feature để thử giả thuyết, chọn biến, huấn luyện và đánh giá mô hình.

Việc tách vai trò không có nghĩa hai nhóm không cần trao đổi. Người xây mô hình phải định nghĩa nhu cầu, cách gắn nhãn và khoảng thời gian dự đoán; người xây dữ liệu phải xác nhận nguồn, độ mới, điều kiện thiếu dữ liệu và chi phí tạo feature. Feature store giảm việc hỏi nhau cho mỗi lần truy cập, nhưng không thể tự suy ra yêu cầu nghiệp vụ.

Figure 9-1 ước tính cleaning/organizing chiếm 60%, collecting datasets 19%, mining patterns 9%, refining algorithms 4%, building training sets 3% và other 5%. Đây là cách trình bày khảo sát được sách dẫn lại, không phải phép đo phổ quát. Bài học có giá trị là chuẩn bị dữ liệu cần ownership lặp lại; không nên áp các tỷ lệ cũ lên kế hoạch nhân sự hiện tại.

## 4. Metadata và lineage giúp tin feature vì biết nó đến từ đâu

Feature dùng cho quyết định kinh doanh cần có nguồn, mô tả, owner, thời gian cập nhật và những biến đổi đã tạo ra nó. Khi feature bắt nguồn từ data product, metadata của product có thể giúp người dùng hiểu schema, chất lượng, quyền sử dụng và lineage trước khi đưa feature vào mô hình.

Sách mô tả feature store nhận metadata, tài liệu và lineage đầy đủ đi cùng data product đã công bố. Trong hệ thống thật, cần đồng bộ thay đổi schema, owner hoặc transform; việc sao chép metadata một lần không làm nó luôn chính xác.

Lineage nối nguồn dữ liệu, connector hoặc job, phép biến đổi, feature view, kho lưu trữ và model/service tiêu thụ. Nó giúp điều tra khi số liệu đổi bất thường hoặc một nguồn bị sửa. Lineage chỉ mô tả các quan hệ được ghi nhận; có lineage không chứng minh transform đúng, dữ liệu sạch hay policy đã được thực thi.

## 5. Entity và feature view tạo hợp đồng tra cứu

Feature thường gắn với một đối tượng. Trong hệ thống phát hiện giao dịch, entity có thể là customer với join key customer_id. Mỗi hàng feature cần cho biết nó mô tả khách hàng nào và có hiệu lực ở thời gian nào; nếu khóa hoặc múi giờ khác giữa nguồn và request, phép tra cứu có thể trả giá trị sai dù tên feature giống nhau.

Trong Feast hiện hành, entity định danh đối tượng, còn feature view gom các feature có nguồn, schema và quy tắc thời gian liên quan. Một feature service có thể gom nhóm feature view mà một model hoặc endpoint cần. Các tên này tạo cấu trúc khai báo để đọc feature; chúng không tự chuẩn hóa cột nguồn cho ta.

Tài liệu Feast hiện tại mô tả Field trong feature view chủ yếu là schema gồm tên và kiểu. Feast không tự biến đổi nguồn thành feature chỉ vì ta khai báo một field. Cần kiểm tra hành vi theo đúng phiên bản và loại view; một số cách biến đổi on-demand có giới hạn hoặc trạng thái alpha.

## 6. Online và offline store trả lời hai câu hỏi khác nhau

Ta không chọn store theo tên sản phẩm; trước hết cần biết đang dựng lịch sử cho nhiều hàng hay trả lời một lookup hiện tại theo entity.

| Nơi lưu | Câu hỏi thường gặp | Dữ liệu thường được giữ | Đường đọc |
| --- | --- | --- | --- |
| Offline store | “Ở thời điểm của ví dụ huấn luyện, feature có giá trị nào?” | Lịch sử theo thời gian trong warehouse, lake hoặc backend được hỗ trợ | Truy vấn lớn, dựng tập huấn luyện hoặc batch scoring |
| Online store | “Giá trị mới nhất đã được nạp cho entity này là gì?” | Thường là trạng thái mới nhất theo khóa entity | Tra cứu có độ trễ thấp trong đường phục vụ |

Sách nhắc đến Redis, MongoDB và Cassandra như những ví dụ kho online, còn data lake, warehouse và query engine như ví dụ offline. Đây là nhóm hình ảnh để hiểu vai trò, không phải danh sách triển khai bắt buộc. Các backend được hỗ trợ, đặc tính giao dịch và khả năng truy vấn lịch sử phụ thuộc hệ thống cụ thể.

Trong Feast hiện tại, offline store là interface làm việc với lịch sử feature; nó phục vụ việc tạo tập huấn luyện và có thể làm nguồn để materialize dữ liệu lên online store. Online store hướng tới phục vụ nhanh và theo tài liệu hiện hành chỉ giữ giá trị mới nhất cho mỗi entity key; nó không mặc định giữ mọi phiên bản lịch sử.

## 7. Cùng một feature logic không có nghĩa hai bản lưu giống nhau

Offline và online có thể dùng cùng tên feature, entity và schema nhưng khác cách ghi, truy vấn, giữ lịch sử và cập nhật. Offline query có thể quét nhiều tháng dữ liệu để dựng một tập huấn luyện. Online lookup cần tìm một vài khóa trong giới hạn latency của request.

Vì vậy ta cần mô tả hợp đồng dùng chung, đồng thời ghi riêng hành vi của từng đường lưu: đơn vị và kiểu dữ liệu, khóa, timestamp, chính sách thiếu/null, thời hạn lịch sử, thời điểm nạp online và giới hạn backend. Tên giống nhau không bảo đảm nội dung hiện hành của hai nơi khớp nhau.

## 8. Huấn luyện lịch sử cần point-in-time correctness

Khi huấn luyện trên dữ liệu cũ, mỗi hàng thường có entity, thời điểm dự đoán giả định và nhãn kết quả. Ta muốn ghép vào đúng những feature đã liên quan tới entity đó tại thời điểm hàng xảy ra, không lấy trạng thái hiện tại rồi gắn ngược vào quá khứ.

Với mỗi hàng entity, point-in-time join tìm feature gần nhất có thời điểm sự kiện không vượt quá thời điểm dự đoán. Nếu feature có TTL hai giờ và hàng cần mô phỏng thời điểm 10:00, một giá trị hợp lệ phải nằm trong cửa sổ từ 08:00 đến 10:00. TTL được tính tương đối với timestamp của từng hàng, không phải giờ ta chạy truy vấn.

Giá trị trước mốc thời gian có thể không tồn tại hoặc nằm ngoài TTL; kết quả có thể thiếu feature. Trong Feast, TTL của feature view giới hạn khoảng lùi khi dựng historical dataset; đừng hiểu nó tự đặt SLO freshness hoặc xóa dữ liệu online. Hạn dùng vật lý trong backend phục vụ là cấu hình khác. Pipeline huấn luyện phải quyết định cách xử lý missing value rõ ràng. Không nên tự thay bằng giá trị mới hơn chỉ để dataset không có ô trống, vì như vậy có thể đưa thông tin tương lai vào dữ liệu huấn luyện.

## 9. Event time khác thời điểm feature được tạo hoặc sẵn sàng

Event time cho biết sự việc xảy ra lúc nào. Created time hoặc availability time cho biết hệ thống đã tạo hoặc có thể phục vụ giá trị lúc nào. Hai mốc khác nhau khi event đến trễ, job xử lý chậm, dữ liệu được backfill, hoặc một phép tính được sửa lại.

Point-in-time join chỉ ràng buộc event timestamp có thể vẫn chọn một giá trị ghi nhận sự kiện lúc 09:57, dù pipeline chỉ tính xong và đưa giá trị lên online lúc 10:07. Với dự đoán xảy ra lúc 10:00, mô hình khi chạy thực tế chưa thể thấy giá trị đó. Nếu huấn luyện lấy nó, đánh giá offline sẽ lạc quan hơn khả năng phục vụ thật.

Tài liệu Feast hiện hành có tùy chọn filter_by_created_timestamp để giới hạn cả thời điểm feature đã được tạo/sẵn có. Trường timestamp phải phản ánh đúng lúc giá trị có thể được dùng; nếu bật filter thì hàng có created timestamp NULL bị loại. Không phải offline store nào cũng hỗ trợ tùy chọn này; backend không hỗ trợ sẽ báo lỗi. Kiểm tra backend và phiên bản đang triển khai thay vì cho rằng chỉ cần point-in-time join là đã loại hết leakage.

## 10. Freshness có nhiều chiếc đồng hồ

Một nhãn “fresh” không nói đủ về đường đi. Để phát hiện chậm trễ, hãy phân biệt ít nhất ba mốc:

1. **Tuổi của sự kiện:** hiện tại trừ event time của dữ liệu nguồn.
2. **Độ trễ tới khả năng sử dụng:** lúc online store nhận được feature trừ event time.
3. **Độ trễ phục vụ:** lúc endpoint đọc được giá trị mới trừ lúc materialization hoặc cập nhật bắt đầu.

Giá trị vừa được materialize vẫn có thể cũ nếu event đã nằm trong hàng đợi lâu. Ngược lại, event có timestamp mới nhưng cập nhật chưa commit hoặc chưa replicate cũng chưa chắc sẵn sàng để request đọc. SLO cần đặt ngưỡng cho dữ liệu, pipeline và endpoint riêng; metric phải nói rõ đang đo timestamp nào.

## 11. Request online đọc trạng thái cho một entity

Khi dịch vụ nhận giao dịch của customer C17, nó lấy join key C17 rồi yêu cầu các feature cần cho model version đang chạy. Feature store tra online store và trả vector có tên, kiểu và trạng thái missing tương ứng. API giúp ứng dụng dùng cùng cách gọi thay vì tự biết từng backend.

Đường đọc vẫn có lỗi: key không có, feature chưa materialize, backend chậm, schema model đã đổi nhưng service chưa đổi cùng lúc, hoặc request bị timeout. Endpoint cần biết deadline, fallback được phép, chính sách khi thiếu feature và cách quan sát những trường hợp ấy. Timeout không chứng minh query phía sau đã không chạy; giao tiếp qua mạng vẫn cần xử lý đúng ranh giới request/response.

## 12. Materialization đưa dữ liệu lên đường phục vụ

Materialization là quá trình nạp feature từ source/offline path vào online store để endpoint đọc nhanh. Dữ liệu tồn tại trong warehouse không có nghĩa đã được materialize; materialization hoàn tất cũng không chứng minh mọi entity hoặc partition đều đã cập nhật.

Workflow cần ghi khoảng thời gian được nạp, watermark hoặc mốc cuối, số hàng được xử lý, lỗi theo partition và độ trễ từ event đến online visibility. Nếu một lượt nạp dừng giữa chừng, consumer cần biết phần nào cập nhật, phần nào còn cũ và retry sẽ xử lý trùng hay tiếp tục từ đâu.

Feast hiện có các lệnh materialize theo khoảng thời gian và đường ghi trực tiếp qua push source. Tên lệnh và lựa chọn timestamp phụ thuộc phiên bản. Không lấy một lệnh trong sách làm cam kết chung cho mọi feature store.

## 13. Cùng transformation chưa tự loại train-serving skew

Train-serving skew là chênh lệch khiến feature đưa vào lúc huấn luyện không giống giá trị hoặc semantics được dùng lúc phục vụ. Chia sẻ cùng định nghĩa transform có thể giảm khác biệt, nhưng các đường chạy vẫn có thể khác về timezone, cutoff cửa sổ, xử lý null, thứ tự event, late data, backfill, làm tròn, kiểu số hoặc phiên bản logic.

Ví dụ, offline job dùng dữ liệu đã sửa đầy đủ đến cuối tháng, còn online store chỉ nhận dữ liệu đã materialize đến 10:02. Hai bên gọi feature là purchases_30d nhưng một bên tính trên snapshot tương lai hơn. Cần lưu phiên bản feature definition, timestamp và watermark của training snapshot, cũng như trạng thái pipeline online khi tạo prediction.

Kiểm tra parity nên dùng các entity và thời điểm cụ thể, so sánh offline retrieval với giá trị thực sự sẵn sàng ở đường online. Nếu có phép biến đổi khác nhau theo môi trường, viết kiểm tra cho ranh giới đó; không suy ra parity từ việc hai nơi dùng chung một tên.

## 14. Lambda kết hợp batch history và luồng mới

Figure 9-2 mô tả dữ liệu batch và stream cùng đi vào bước transform, rồi phục vụ hai nhu cầu: online feature cho suy luận real-time và offline feature cho huấn luyện hoặc batch scoring. Hình ảnh đó tương tự Lambda: một đường xử lý lịch sử, một đường cập nhật mới, rồi kết hợp kết quả theo mục tiêu.

Trong sơ đồ Feast, khối feature store được tách thành **store**, **serve** và **register**: dữ liệu nguồn đi qua transform; phần đã chuẩn bị được đăng ký và lưu, rồi cấp ra online features cho real-time inference hoặc offline features cho training/batch scoring. Đây là cách hình minh họa các vai trò, không phải sơ đồ triển khai bắt buộc hay bảo đảm Feast tự điều phối mọi phép biến đổi.

Lợi ích là dữ liệu lịch sử có thể được tính lại trên kho lớn, còn cập nhật mới không phải chờ một batch dài. Chi phí là phải giữ hai đường logic hoặc phối hợp hai dạng đầu vào, đồng bộ schema, xử lý kết quả trùng và xác định đường nào được quyền sửa lại quá khứ.

Khi feature được backfill, ta cần biết bản nào là nguồn sự thật, backfill có cập nhật online hay không, và model huấn luyện theo ảnh chụp nào. “Hai store đã được lấp đầy” không có nghĩa chúng có cùng watermark hoặc cùng lịch sử.

## 15. Kappa dùng stream làm nguồn cho cả training lẫn serving

Figure 9-3 trong sách cho thấy nguồn stream được biến đổi một lần rồi ghi cả online và offline store. Kappa ở đây nghĩa là có một luồng làm nguồn chính thay vì duy trì một batch source độc lập để tính lại toàn bộ dữ liệu. Lịch sử vẫn được lưu ở offline path; serving vẫn cần trạng thái nhanh ở online path.

Cách này có thể giảm việc duy trì hai pipeline tính feature, nhưng cần lưu đủ event log, retention và khả năng replay để sửa sai hoặc dựng lịch sử. Nếu stream retention ngắn hơn thời gian mà mô hình cần huấn luyện, ta phải có data lake/warehouse khác hoặc chấp nhận không thể dựng lại lịch sử cũ.

Trong hình Kappa của sách, stream là input duy nhất nhưng kết quả vẫn được ghi vào cả online và offline store; Kappa không có nghĩa chỉ còn một kho.

## 16. Chỉ dùng online store phù hợp khi lịch sử có giới hạn rõ

Figure 9-4 đưa ra một phương án chỉ dùng kho online cho cả tra cứu real-time và lịch sử huấn luyện. Sách nêu lợi thế là bớt bước ghép hai kho và phù hợp khi chỉ cần một khoảng lịch sử ngắn, nhưng toàn bộ trách nhiệm giữ lịch sử chuyển sang kho online.

Cần đọc sơ đồ này như một lựa chọn của kiến trúc, không phải hành vi mặc định của Feast. Tài liệu Feast hiện tại mô tả online store chỉ giữ giá trị mới nhất mỗi entity; nếu cần lịch sử nhiều mốc, phải dùng backend hoặc storage khác có hỗ trợ đúng nhu cầu. Dữ liệu lịch sử lớn, truy vấn point-in-time và chi phí lưu trong kho độ trễ thấp có thể làm phương án này kém phù hợp.

Sách còn gợi ý dùng cùng hệ lưu trữ cho vai trò online và offline để khỏi ghép hai kho. Cùng một công nghệ hoặc database không tự làm hai vai trò có cùng semantics: cần xác minh khả năng ghi lịch sử, truy vấn point-in-time, cập nhật trạng thái phục vụ và tải đồng thời.

Trước khi bỏ offline store, hãy xác nhận có thể giữ và truy vấn mọi mốc cần cho training, xử lý được late correction, đáp ứng retention/compliance và tái tạo snapshot. Nếu không, sơ đồ gọn hơn chỉ đang đẩy complexity sang một nơi khó nhìn thấy.

## 17. Feast là ví dụ framework, không phải định nghĩa feature store

Sách dùng Feast để minh họa API: người dùng đăng ký feature, chỉ ra entity và yêu cầu các giá trị cho một danh sách entity. Example 9-1 cho thấy notebook lấy `click_users:views`, `click_users:url` và `click_users:duration` cho USERID 1004/1005. Nhờ đó, data scientist đọc vector đã được chuẩn bị mà không tự ghép từng bảng nguồn.

Trong API Feast hiện hành, get_online_features phục vụ tra cứu online theo entity, còn get_historical_features dựng dữ liệu lịch sử từ các feature view và entity dataframe có timestamp. Feature view cung cấp schema/nguồn để framework biết tìm dữ liệu ở đâu. Chi tiết trả về, kiểu view và store được hỗ trợ phải đọc theo phiên bản đang cài.

Một feature store có thể có registry, CLI, feature server và metadata, nhưng mức tự động hóa khác nhau. API truy xuất không đồng nghĩa một endpoint luôn sẵn sàng: còn cần deploy, quyền, network, materialization, latency budget và monitoring.

## 18. Provider trong sách minh họa điểm mở rộng, không phải API bất biến

Example 9-2 tạo một lớp kế thừa LocalProvider, giữ phần update_infra của lớp cha rồi tùy chỉnh materialize_single_feature_view. Trong biến thể Kappa, hook này thay đường đọc offline và batch bằng công việc streaming, lấy dữ liệu từ online path; phần `update_infra` vẫn nhận các lựa chọn giữ/xóa bảng và entity. Provider cho phép đổi cách materialize, storage backend, transformation và tối ưu việc đọc. Đoạn code là skeleton có chỗ ghi TODO, không phải connector chạy sẵn.

Ý chính của sách là framework có thể thay đổi compute và storage để kết nối với pipeline streaming; không phải mọi tổ chức phải viết provider như trong đoạn code đó.

Feast API đã phát triển kể từ phiên bản của ví dụ trong sách. Tài liệu hiện hành mô tả feature view, data source, offline/online store và các hình thức biến đổi riêng; khai báo Field chủ yếu là schema, còn on-demand transformation có phạm vi và trạng thái hỗ trợ riêng. Không chép nguyên provider class cũ vào dự án mới trước khi xác định phiên bản, interface và nơi transform thực sự chạy.

## 19. Real-time OLAP cũng có thể phục vụ feature

Sách nêu Apache Druid và Pinot như các ví dụ RTOLAP: kho có thể trả lời query phân tích nhanh và lưu nhiều dữ liệu hơn một key-value store online đơn giản. Nếu mô hình cần tổng hợp theo khoảng thời gian hoặc lát cắt, OLAP có thể phù hợp hơn lookup một key.

Sách đề xuất dùng cùng định nghĩa transformation trong RTOLAP để tạo feature lịch sử, rồi đồng bộ kết quả sang warehouse hoặc lake; mục đích là giảm chênh lệch giữa training và serving. Cách này chỉ giúp nếu logic, phiên bản và dữ liệu đầu vào thật sự tương ứng. Đồng bộ trễ, backfill, thay đổi window hoặc khác biệt kiểu dữ liệu vẫn có thể tạo skew.

Đổi lại, query trực tiếp vào OLAP có thể tăng latency, biến động hiệu năng hoặc độ phức tạp của endpoint. Cần kiểm tra concurrency, kích thước query, cache, data freshness, failure mode và cách biểu diễn cùng feature cho offline training. Tên “RTOLAP” không tự bảo đảm p99 thấp hay tương thích với mọi feature API.

## 20. Metadata, owner và lineage cần theo product tới model

Data mesh cho feature store một điểm bắt đầu tốt: feature lấy từ data product có thể kế thừa mô tả, schema và quan hệ lineage. Model team vẫn cần biết product version, owner, mục đích được phép, retention và quy trình phản ứng khi nguồn đổi.

Một chuỗi lineage hữu ích có thể là: topic/source → ingestion job → transform version → feature view → offline snapshot → online materialization → model service. Mỗi bước nên giữ identifier/version và thời gian chạy. Nếu metadata chỉ được sao chép một lần lúc đăng ký, nó có thể nhanh chóng lệch với pipeline thực tế.

Feature owner cũng không phải lúc nào là model owner. Domain nguồn giải thích semantics; data engineering duy trì cách tạo feature; ML team quyết định cách đưa nó vào mô hình; platform team vận hành API và store. Một thay đổi có thể cần nhiều owner cùng review.

## 21. Theo một feature từ dữ liệu đến prediction

Giả sử model cảnh báo gian lận cần purchases_1h của khách hàng C17. Feature view định nghĩa customer_id làm entity key, purchases_1h là số nguyên không âm, event timestamp là thời điểm giao dịch, created timestamp là lúc giá trị có thể được dùng, và TTL là 30 phút.

| Entity | Event time | Available/created time | purchases_1h |
| --- | --- | --- | ---: |
| C17 | 09:53 | 09:54 | 3 |
| C17 | 09:57 | 10:07 | 5 |

Một giao dịch mới của C17 đến lúc 10:00. Online store lúc đó chỉ có giá trị 3; hàng có event time 09:57 chưa được tạo và nạp lên. Endpoint đọc purchases_1h = 3, kèm trạng thái freshness và feature/model version cần ghi nhận.

Khi dựng training row cho prediction 10:00, chỉ lọc event time sẽ chọn 5 vì 09:57 đứng trước 10:00. Nhưng 5 chưa sẵn có lúc đó. Khi lọc cả created/available time, hàng mới hơn bị loại và kết quả là 3, giống dữ liệu mà online request có thể đã đọc. Giá trị 3 còn trong TTL 30 phút vì thời gian sự kiện của nó là 09:53.

Ở 10:10, online store có thể chứa giá trị 5 mới nhất. Điều đó không làm training row của 10:00 đổi thành 5; mỗi hàng quá khứ phải giữ mốc dự đoán riêng. Nếu hệ thống không lưu availability time thật, ta không thể khẳng định tập huấn luyện đã tái hiện chính xác những gì serving từng biết.

## 22. Thử đổi điều kiện: một correction đến muộn

Giả sử lúc 10:20 nguồn gửi backfill sửa giá trị purchases_1h của 09:57 từ 5 thành 4. Ghi đè lịch sử nguồn có thể làm lần huấn luyện mới cho kết quả khác với lần cũ, dù giao dịch và thời điểm dự đoán không đổi.

Ta cần quyết định có giữ phiên bản đã biết tại 10:00, ghi audit lịch sử sửa đổi, hay chỉ lưu giá trị chuẩn hóa cuối cùng. Nếu mục tiêu là tái tạo quyết định từng đưa ra, cần lưu khi giá trị trở nên khả dụng hoặc snapshot/version tương đương. Nếu mục tiêu là huấn luyện trên dữ liệu đã sửa để phản ánh sự thật tốt hơn, phải ghi rõ dataset mới sử dụng correction ấy.

Một chính sách duy nhất không phù hợp cho mọi use case. Fraud audit có thể cần lịch sử trạng thái từng phục vụ; một mô hình dự báo tổng hợp có thể ưu tiên số liệu đã được làm sạch sau correction. Chọn chính sách theo câu hỏi mà model và người kiểm toán cần trả lời.

## 23. Chọn kiến trúc theo lịch sử, latency và khả năng sửa lại

| Điều kiện | Hướng xem xét | Chi phí hoặc câu hỏi còn lại |
| --- | --- | --- |
| Request cần tra entity trong vài mili giây | Online store hoặc feature server phù hợp | freshness, miss, timeout, failover và materialization lag |
| Huấn luyện cần nhiều tháng dữ liệu | Offline store hoặc lake/warehouse | point-in-time join, snapshot reproducibility, scan cost |
| Có event stream liên tục và lịch sử đầy đủ | Kappa có thể ghi từ stream sang cả hai store | retention, replay, correction và schema evolution |
| Batch backfill vẫn là nguồn lịch sử chính | Lambda hoặc hybrid có thể hợp lý | đồng bộ logic, watermark và conflict giữa hai đường |
| Lịch sử ngắn và có thể giữ trong backend online | Xem xét biến thể online-only | dung lượng, query lịch sử, correction, retention và việc backend có hỗ trợ |
| Feature cần aggregate theo nhiều chiều | Thử RTOLAP với workload đo được | latency tail, concurrency, query budget và contract của model |

So sánh bằng cùng workload: số entity, tần suất update, lượng lịch sử, latency mục tiêu, correction rate, số model, retention và năng lực on-call. Chọn store sau khi xác định được semantics cần giữ; đừng để lựa chọn backend quyết định ngầm ý nghĩa của feature.

## 24. Tự kiểm tra

1. Vì sao một feature store thường cần cả offline và online path?
2. Với prediction lúc 10:00, tại sao event time 09:57 chưa đủ để kết luận feature đó đã dùng được?
3. TTL hai giờ của historical join được tính từ mốc nào?
4. Online store chỉ giữ giá trị mới nhất thì có thể tự dựng mọi training row trong quá khứ không?
5. Cùng tên feature và cùng công thức có chứng minh training-serving parity không?
6. Trước khi chọn Kappa hoặc online-only, cần kiểm tra những gì về lịch sử và replay?

**Lời giải vận dụng.** Lấy feature có event time 09:57 nhưng available time 10:07 và một prediction tại 10:00. Hàng đó chưa thể tham gia quyết định online lúc 10:00, dù timestamp sự kiện đứng trước mốc dự đoán. Nếu historical join chỉ ràng buộc event time, nó có thể đưa thông tin chưa có vào training. Cần lọc theo thời điểm khả dụng hoặc lưu snapshot đủ để dựng lại trạng thái đã phục vụ; sau đó mới kiểm tra TTL, null và backend hỗ trợ. Cùng transform không giải quyết được thiếu availability history.

**Nguồn chính:** *Streaming Data Mesh*, Chương 9, physical PDF pp.175–182; kiểm tra tài liệu Feast chính thức về [Feature View](https://docs.feast.dev/getting-started/concepts/feature-view), [Offline Store](https://docs.feast.dev/getting-started/components/offline-store), [Online Store](https://docs.feast.dev/getting-started/components/online-store) và [Point-in-Time Joins](https://docs.feast.dev/getting-started/concepts/point-in-time-joins) ngày 03/11/2026. Hành vi cụ thể có thể đổi theo phiên bản, offline store và data source; các sơ đồ Kappa/provider trong sách là ví dụ kiến trúc, không phải guarantee mặc định của Feast.

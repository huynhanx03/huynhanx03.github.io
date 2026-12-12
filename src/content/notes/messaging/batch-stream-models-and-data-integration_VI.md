---
title: "Batch, stream và tích hợp dữ liệu"
category: "Messaging"
tags: ["messaging", "batch-processing", "stream-processing", "data-integration", "derived-data"]
description: "Hiểu dữ liệu hữu hạn và liên tục, cách tính lại hoặc cập nhật dần các tập dữ liệu suy ra, cùng những đánh đổi khi ghép nhiều hệ thống lưu trữ."
updated: 2026-11-06
translationKey: "messaging/batch-stream-models-and-data-integration"
draft: false
---

Một cửa hàng muốn hiển thị doanh thu trong ngày. Ta có thể chờ đến cuối ngày, đọc toàn bộ sổ giao dịch rồi tính tổng. Ta cũng có thể cập nhật con số mỗi khi một giao dịch mới đến. Cả hai cách đều tạo ra một kết quả suy ra từ dữ liệu gốc, nhưng chúng nhận đầu vào khác nhau, cập nhật ở thời điểm khác nhau và cần cách khôi phục khác nhau.

Bài này xây dựng một mô hình chung cho **batch**, **stream** và việc ghép nhiều kho dữ liệu. Ta sẽ theo cùng một tập giao dịch qua hai cách tính, rồi xem vì sao hệ thống thường lưu thêm chỉ mục, cache, bảng tổng hợp hay mô hình tìm kiếm. Mục tiêu không phải chọn một công nghệ theo tên gọi; mục tiêu là biết dữ liệu nào là nguồn, dữ liệu nào được suy ra, phép tính chạy lại được từ đâu và mỗi ranh giới cần giữ đúng điều gì.

Nếu cần ôn transaction và ranh giới lời gọi, xem [ACID](/vi/notes/database/acid/) và [giao tiếp giữa dịch vụ](/vi/notes/network/api-communication/). Các bài [cách chạy batch job và DAG](/vi/notes/system-design/work-queues-batch-dags-and-coordination/), [stream và nền tảng xử lý sự kiện](/vi/notes/messaging/event-processing-frameworks-and-deployment-choices/) cùng [replay và dựng lại projection](/vi/notes/messaging/replay-backfill-and-projection-rebuilds/) cung cấp thêm nền tảng. Bài này tập trung vào mô hình dữ liệu và ranh giới tích hợp; nó không đi sâu vào API của một engine cụ thể.

## 1. Bắt đầu từ một câu hỏi có thể tính được

Giả sử cửa hàng muốn biết doanh thu thuần của ngày 11 tháng 10. Trong ví dụ, mỗi dòng sổ đã mang một số tiền có dấu: bán hàng ghi số dương, hoàn tiền ghi số âm. Ta tạm bỏ qua thuế, phí, đổi tiền tệ và quy tắc kế toán để chỉ tập trung vào phép tổng hợp.

| Mã giao dịch | Ngày nghiệp vụ | Loại | Số tiền |
| --- | --- | --- | ---: |
| e-101 | 11/10 | Bán hàng | +100 |
| e-102 | 11/10 | Bán hàng | +80 |
| e-103 | 11/10 | Hoàn tiền | -40 |

Kết quả mong muốn là `100 + 80 - 40 = 140`. Cùng một kết quả có thể được tính từ toàn bộ các dòng đã ghi hoặc được duy trì dần khi từng dòng đến. Sự khác nhau nằm ở cách hệ thống biết đầu vào đã đầy đủ đến đâu và cách nó sửa kết quả khi lịch sử thay đổi.

## 2. Đầu vào hữu hạn khác đầu vào liên tục

Một **batch** nhận một tập đầu vào có kích thước hữu hạn và đã biết điểm kết thúc: chẳng hạn một file giao dịch của ngày hôm qua. Job có thể đọc hết tập đó, tính kết quả, rồi kết thúc. Ta có thể chạy lại job trên cùng dữ liệu để tái tạo đầu ra.

Một **stream** là đầu vào chưa có điểm kết thúc cố định. Giao dịch mới có thể tiếp tục đến sau một giây, một ngày hay nhiều năm. Processor phải tiếp tục đọc và duy trì đủ state để xử lý dữ liệu mới mà không cần giữ toàn bộ đầu vào trong bộ nhớ.

Batch thường chia một nguồn liên tục thành các khoảng có kích thước cố định, chẳng hạn xử lý dữ liệu cuối mỗi ngày. Điều đó làm thay đổi trong input chỉ xuất hiện trong output sau khi cửa sổ batch hoàn tất; chạy hourly hoặc thường xuyên hơn giảm độ trễ nhưng tăng số lần scheduling và công việc lặp lại. Một số phép tính còn buộc phải đọc hết cửa sổ trước khi phát output: khi sort toàn cục, record có key nhỏ nhất có thể nằm cuối input, nên chưa thể biết record nào nên xuất đầu tiên cho đến khi đã đọc xong.

Đầu vào liên tục cũng đổi cách khôi phục lỗi. Một batch chạy vài phút có thể được chạy lại từ đầu; một stream đã xử lý nhiều năm không thể thực tế replay toàn bộ sau mỗi sự cố. Processor cần checkpoint hoặc snapshot gắn với vị trí input để quay lại một điểm đã biết, đồng thời giữ đủ log để khôi phục phần state còn thiếu. Bài [framework, state và checkpoint](/vi/notes/messaging/event-processing-frameworks-and-deployment-choices/) đi sâu vào thời gian khôi phục và giới hạn của side effect bên ngoài.

“Hữu hạn” ở đây nói về phạm vi đầu vào của một phép chạy, không phải kích thước nhỏ. Một batch có thể rất lớn. “Liên tục” cũng không có nghĩa một event tự nó không bao giờ kết thúc; ý là hệ thống không thể dựa vào việc đã đọc đến cuối toàn bộ nguồn.

## 3. Batch thường tính một đầu ra mới từ dữ liệu đã có

Batch processor đọc tập đầu vào, áp dụng phép biến đổi rồi ghi một tập đầu ra. Để lần chạy có thể giải thích và lặp lại, hãy xem input là bất biến trong phạm vi lần chạy, ghi rõ phép biến đổi và tạo output riêng thay vì sửa lẫn dữ liệu nguồn. Với ví dụ doanh thu, job đọc các dòng ngày 11/10 và nhóm theo ngày nghiệp vụ. Nếu sổ giao dịch là đầy đủ và phép tính đúng, job tạo ra tổng 140.

Vì đầu vào hữu hạn, batch có thể xử lý lại lịch sử. Nếu quy tắc đổi từ “tổng theo ngày” sang “tổng theo ngày và loại sản phẩm”, ta có thể viết phép biến đổi mới rồi chạy trên dữ liệu lịch sử để tạo một bảng suy ra khác. Điều này hữu ích khi sửa lỗi trong logic hoặc khi sản phẩm cần một cách nhìn mới.

Việc tính lại dễ an toàn hơn khi mỗi lần chạy giữ input bất biến và tạo một output phiên bản mới. Nếu kiểm tra thấy kết quả sai, ta có thể giữ bản đang phục vụ, chạy lại bằng logic đã sửa, so sánh hai kết quả rồi chỉ chuyển consumer sang bản mới khi nó hợp lệ. Một số object store và định dạng bảng hỗ trợ đọc phiên bản cũ theo thời gian; nhưng chạy lùi code không thể tự hoàn tác email, thanh toán hay lần ghi trực tiếp mà job đã gửi ra ngoài. Thiết kế output theo phiên bản và giảm side effect không đảo ngược giúp việc sửa lỗi ít rủi ro hơn.

Đổi lại, batch thường không đưa kết quả ra trước khi cả job kết thúc. Nếu input đổi dù chỉ một byte, một phép tính chạy lại toàn tập có thể phải đọc lại toàn bộ dữ liệu. Điều này khác cập nhật incremental, nơi processor áp dụng phần thay đổi mới lên state đã có. Lựa chọn giữa hai cách phụ thuộc vào độ trễ chấp nhận được, chi phí giữ lịch sử/state và nhu cầu dựng lại kết quả; chi tiết scheduler và disk spill nằm ở bài [work queue và batch DAG](/vi/notes/system-design/work-queues-batch-dags-and-coordination/).

Batch không mặc nhiên nhanh, rẻ hay đúng hơn. Nó có thể tốn thời gian trước khi có kết quả, cần tài nguyên lớn trong một khoảng thời gian và phải giữ đủ dữ liệu để chạy lại. Bài [work queue, batch DAG và coordination](/vi/notes/system-design/work-queues-batch-dags-and-coordination/) giải thích sâu hơn về phân rã job, dependency và lịch chạy.

## 4. Stream cập nhật state khi dữ liệu đến

Stream processor xem mỗi dòng giao dịch là một thay đổi cần áp dụng lên state được quản lý. Với tổng doanh thu ngày 11/10, state có thể được biểu diễn bằng một giá trị cho mỗi ngày:

| Event đến | State trước | Phép cập nhật | State sau |
| --- | ---: | ---: | ---: |
| e-101: +100 | 0 | 0 + 100 | 100 |
| e-102: +80 | 100 | 100 + 80 | 180 |
| e-103: -40 | 180 | 180 - 40 | 140 |

Người dùng có thể đọc 180 trước khi khoản hoàn tiền đến, rồi thấy 140 sau đó. Processor không đợi biết “đã đến event cuối cùng” vì nguồn chưa có cuối cùng. Nó duy trì state có thể cập nhật, khôi phục và phục vụ truy vấn.

Độ trễ thấp hơn đòi hỏi ta hiểu rõ state nằm ở đâu, checkpoint gắn với vị trí input ra sao, và một event được phát lại thì phép cập nhật có an toàn không. Bài [chọn framework xử lý stream](/vi/notes/messaging/event-processing-frameworks-and-deployment-choices/) có ví dụ về stateful operator, checkpoint và recovery; ở đây ta chỉ dùng chúng để xác định ranh giới đúng sai.

## 5. Hai cách có thể dùng cùng một phép biến đổi

Về mặt khái niệm, phép tính doanh thu là cộng các khoản tiền theo ngày nghiệp vụ. Batch áp dụng phép tính đó trên toàn bộ tập hữu hạn. Stream áp dụng một bước cập nhật tương ứng mỗi khi một dòng mới xuất hiện.

Ta chỉ kỳ vọng hai cách cho cùng kết quả khi đầu vào tương ứng, định nghĩa giao dịch, thứ tự hoặc quy tắc giao hoán, xử lý trùng lặp và cách biểu diễn sửa sai đều phù hợp. “Cùng công thức” chưa đủ nếu batch bỏ qua hoàn tiền còn stream nhận nó, hoặc nếu hai phép tính nhóm theo hai loại ngày khác nhau.

Các phép cộng số học đơn giản có thể không phụ thuộc thứ tự nếu mọi số được cộng đúng một lần. Nhiều phép tính khác thì có: chọn trạng thái mới nhất, tính số dư sau từng trạng thái, nối giao dịch với tỷ giá, hoặc phát tác dụng bên ngoài. Với chúng, thứ tự, thời điểm và lịch sử tham chiếu trở thành một phần của ý nghĩa.

## 6. Tính lại và cập nhật dần trả lời hai nhu cầu khác nhau

**Tính lại (recomputation)** bắt đầu từ dữ liệu lịch sử được giữ lại rồi dựng kết quả mới. Nó phù hợp khi cần sửa quy tắc, tái tạo một projection hoặc kiểm chứng kết quả hiện tại bằng một phép chạy độc lập.

**Cập nhật dần (incremental update)** lấy state đã có và áp dụng phần thay đổi mới. Nó tránh quét lại toàn bộ lịch sử cho mỗi event, nhờ đó có thể đưa kết quả ra sớm hơn. Đổi lại, hệ thống phụ thuộc vào state trước đó và phải có cách phục hồi nếu state hoặc tiến độ đọc không còn đồng bộ.

Hai cách thường bổ sung nhau. Batch có thể dựng state ban đầu từ một snapshot; stream tiếp tục áp dụng thay đổi đến sau snapshot. Hoặc stream phục vụ số liệu gần hiện tại, trong khi batch định kỳ tính lại để đối chiếu và sửa projection. Cần xác định snapshot khớp với vị trí log nào: nếu có khoảng trống giữa chúng, một thay đổi bị mất; nếu vùng giao nhau bị áp dụng hai lần mà không có quy tắc chống trùng, kết quả bị cộng lặp.

## 7. Lịch sử quyết định có dựng lại được kết quả hay không

Để chạy lại một phép tính, ta cần dữ liệu cần thiết và cách diễn giải dữ liệu đó. Một snapshot hiện tại cho biết state ở một thời điểm, nhưng không nhất thiết nói được chuỗi thay đổi nào đã tạo ra state ấy. Một log lịch sử có thể cho phép phát lại thay đổi, nhưng chỉ trong phạm vi log còn lưu và có đủ thông tin để tái tạo phép tính.

Nếu yêu cầu mới cần dữ liệu cũ hơn thời gian lưu log, ta cần archive, snapshot nền phù hợp hoặc nguồn lịch sử khác. Nếu phép tính dựa vào một giá trị thay đổi theo thời gian như tỷ giá, muốn tái tạo kết quả cũ thì phải biết giá trị đã dùng lúc đó; dùng tỷ giá hiện tại sẽ tạo ra kết quả khác dù giao dịch không đổi.

Vì vậy, “có replay” không đồng nghĩa “có thể tái dựng mọi thứ”. Hãy hỏi rõ input nào còn tồn tại, log bắt đầu từ đâu, snapshot tương ứng với mốc nào, và phép tính có phụ thuộc vào dữ liệu bên ngoài theo thời gian hay không.

## 8. Event đến muộn có thể sửa một ngày đã qua

Giả sử giao dịch bán hàng +100 và +80 đã đến trong buổi sáng. Processor hiển thị 180. Sáng hôm sau, hệ thống nhận được hoàn tiền -40 nhưng event mang ngày nghiệp vụ 11/10. Nếu nhóm theo ngày xử lý, processor sẽ cộng -40 vào ngày hôm sau và làm sai báo cáo ngày 11/10. Nếu nhóm theo ngày nghiệp vụ, state của ngày cũ thay đổi từ 180 thành 140.

Đó là lý do stream cần tách **thời điểm event có hiệu lực** khỏi **thời điểm processor nhận event**. Chính sách giữ cửa sổ, phát kết quả tạm, cập nhật kết quả cũ hay từ chối dữ liệu quá muộn phụ thuộc bài toán. Bài [chọn framework xử lý stream](/vi/notes/messaging/event-processing-frameworks-and-deployment-choices/) có ví dụ về cửa sổ; các quy tắc event-time cụ thể cần được xác định theo ngữ nghĩa của workload và engine.

Batch chạy sau khi nguồn đã nhận đủ các dòng có thể tự nhiên bao gồm khoản hoàn tiền. Nhưng nếu “đủ” chỉ là một giả định theo giờ chốt, cả batch vẫn có thể phải chạy lại khi dữ liệu đến trễ. Batch không loại bỏ khái niệm late data; nó chỉ có một ranh giới chạy hữu hạn do người vận hành hoặc lịch đặt ra.

## 9. Derived dataset là dữ liệu được tính để phục vụ một cách dùng

**Derived dataset** là tập dữ liệu được tạo từ một hay nhiều input để trả lời một câu hỏi hoặc phục vụ một cách truy cập cụ thể. Quá trình tích hợp có thể đọc input, biến đổi, nối, lọc, tổng hợp, huấn luyện hoặc đánh giá mô hình, rồi ghi kết quả vào đúng nơi tiêu thụ. Ví dụ đầu ra gồm chỉ mục tìm kiếm, cache hồ sơ, bảng tổng hợp doanh thu, danh sách đề xuất và mô hình dự đoán.

Dữ liệu suy ra không tự trở thành nguồn sự thật chỉ vì truy vấn nó nhanh. Hệ thống cần biết nó được tạo từ nguồn nào, bằng phép biến đổi nào, cập nhật đến đâu và dựng lại bằng cách nào. Nếu quy tắc biến đổi đổi, ta phải biết nên cập nhật dần, tạo thế hệ mới rồi chuyển người dùng sang, hay tính lại toàn bộ. Khi đổi hẳn mô hình dữ liệu, ta có thể giữ view cũ và view mới cùng tồn tại, đưa một nhóm nhỏ người dùng sang trước rồi tăng dần. Giữ đường quay lại giúp giảm rủi ro, nhưng tốn tài nguyên và buộc hai view cùng được cập nhật trong thời gian chuyển đổi.

Một ứng dụng có thể có nhiều derived dataset cho cùng dữ liệu gốc vì các câu hỏi khác nhau cần cấu trúc khác nhau. Database quan hệ phù hợp cho truy vấn theo khóa và transaction; search index phù hợp cho tìm từ; cache phục vụ một tập truy vấn thường gặp. Đây là những góc nhìn chuyên biệt, không nhất thiết là các bản sao có thể sửa độc lập.


Kết quả batch còn phải được đưa vào hệ phục vụ: database, key-value store hoặc search index. Ghi từng record bằng network request từ nhiều worker có thể vừa chậm vừa làm quá tải nơi đang phục vụ query. Nếu job chết giữa chừng, bên ngoài có thể đã thấy một phần output; retry có thể tạo dòng trùng. Vì vậy cần versioned generation và quy tắc publish rõ. Có thể bulk-load generation mới hoặc dùng stream làm buffer để consumer đọc theo năng lực của họ; stream tự nó không giấu dữ liệu dở dang. Consumer chỉ chuyển sang generation sau khi nhận completion marker và kiểm tra output. Chi tiết điều phối và fan-out nằm ở [work queue và batch DAG](/vi/notes/system-design/work-queues-batch-dags-and-coordination/).

## 10. Database đã làm một phần việc suy ra bên trong nó

Khi tạo secondary index, database đọc dữ liệu hiện có để xây chỉ mục, rồi duy trì chỉ mục đó khi bảng thay đổi. Về ý tưởng, nó đang dựng một view từ dữ liệu nền và giữ view ấy khớp với thay đổi mới. Materialized view và cache cũng đặt một phần công việc lên đường ghi để giảm việc phải làm khi đọc.

Với bảng lớn, quá trình này không thể chỉ quét một lần rồi coi như xong nếu các transaction vẫn tiếp tục ghi. Database bắt đầu từ một snapshot nhất quán, lấy giá trị cần index, sắp xếp và dựng cấu trúc index. Những write xảy ra sau snapshot phải được giữ lại, áp dụng bù sau lượt quét, rồi từ đó index được duy trì cùng các write mới. Khóa bảng đủ lâu có thể chặn ghi; cho ghi tiếp thì cần một điểm bắt đầu và đường catch-up không tạo khe hở. Đây là cùng một hình mẫu với bootstrap replica hoặc CDC: dựng baseline tại một vị trí xác định rồi tiếp tục từ change log. Chi tiết khóa và cách triển khai phụ thuộc database.

Các ví dụ điển hình gồm secondary index, materialized view, replication log giữ bản sao cập nhật, và full-text index để tìm theo từ khóa. Chúng là những cơ chế tạo hoặc duy trì một biểu diễn phục vụ cách truy cập cụ thể.

Đó cũng là hai nghĩa khác nhau của chữ “đơn giản”. Unix đưa ra abstraction mỏng—file và pipe như chuỗi byte—nên người viết cần ghép các công cụ mức thấp. Relational database có thể đơn giản hơn cho câu hỏi dữ liệu vì một query khai báo ngắn được thực thi bằng hạ tầng mạnh như query optimizer, index, join, concurrency control và replication. NoSQL có thể được xem như chọn thêm một số abstraction mức thấp kiểu Unix cho workload phân tán. Không có một mức abstraction luôn đơn giản hơn cho mọi người và mọi hệ.

Database tích hợp có thể đóng gói các cơ chế như transaction, index, recovery và query planning trong một sản phẩm. Khi workload và data model phù hợp, một hệ thống tích hợp thường ít thành phần để vận hành hơn. Ta không cần tách mọi index ra thành service riêng để chứng minh kiến trúc có khả năng mở rộng.

Khi một sản phẩm không phục vụ tốt một cách truy cập cụ thể, ta có thể duy trì thêm hệ thống chuyên dụng. Lúc đó, phần việc trước kia nằm bên trong một database được chia ra thành pipeline, processor và kho dữ liệu khác nhau. Đội ngũ phải tự quản lý ranh giới đồng bộ, schema, quyền sở hữu, lag và khôi phục.

## 11. Ghép các hệ thống có thể hợp nhất đường đọc

Một **federated query** đưa nhiều nguồn dữ liệu dưới một giao diện truy vấn chung. Người dùng có thể kết hợp dữ liệu từ các storage engine khác nhau mà không phải tự gọi riêng từng nơi trong mọi truy vấn. Một polystore có thể giữ mỗi loại dữ liệu trong hệ phù hợp rồi dùng query language bậc cao để đọc chung; ứng dụng chuyên biệt vẫn có thể truy cập storage engine trực tiếp. Đổi lại, lớp liên hợp phải ánh xạ data model và ngữ nghĩa query giữa các hệ—phần triển khai phức tạp hơn giao diện mà người dùng nhìn thấy.

Giao diện đọc chung không tự giải quyết việc cập nhật. Nó có thể ánh xạ mô hình dữ liệu và thực thi truy vấn qua nhiều nguồn, nhưng khi một giao dịch cần ghi vào database, search index và cache, ta vẫn phải bảo đảm các nơi đó cuối cùng nhận đúng thay đổi. Truy vấn chung và đồng bộ ghi là hai vấn đề khác nhau.

Sách minh họa điều này bằng hai nguồn vật lý khác nhau: lượt truy cập đọc từ file JSON và danh sách thiết bị đọc từ bảng PostgreSQL qua JDBC. Spark có thể đưa cả hai vào một plan rồi ghép chúng theo loại và phiên bản thiết bị; nguồn vẫn nằm ở hai nơi. Đây là hợp nhất đường đọc, không phải một giao dịch ghi chung cho cả hai kho.

Một hướng tương tự là **external table**: BigQuery lưu metadata bảng nhưng truy vấn dữ liệu đang nằm trong Cloud Storage mà không cần nạp chúng thành bảng native trước. Người dùng vẫn cần quyền trên cả bảng lẫn dữ liệu nguồn; truy vấn external data có thể chậm hơn, và thay đổi nguồn trong lúc query không được bảo đảm nhất quán như bảng native. Nếu phải phục vụ một workload lặp lại với độ trễ ổn định, materialize dữ liệu có thể hữu ích, nhưng khi ấy freshness, refresh và lỗi đồng bộ chuyển sang đường ghi ở §12.


## 12. Ghép các hệ thống cũng có thể phân tán đường ghi

**Unbundling** là tách các năng lực lưu trữ và xử lý thành thành phần chuyên biệt có thể phối hợp với nhau. Cách này hữu ích khi không một data model hay storage format nào phục vụ tốt mọi access pattern. Chẳng hạn, database chính giữ dữ liệu giao dịch; change stream đưa thay đổi sang search index; một processor cập nhật số liệu đọc; cache nhận projection cho một luồng truy vấn cụ thể.

Lợi ích là mỗi hệ thống có thể tập trung vào workload nó làm tốt, và các đội có thể phát triển một số thành phần độc lập hơn. Cái giá là ứng dụng phải tổ chức luồng dữ liệu giữa nhiều thành phần, theo dõi chúng và xử lý sai lệch khi một thành phần ngừng hoặc chậm.

Việc ghi đồng bộ bằng một distributed transaction qua nhiều sản phẩm khác nhau khó hơn transaction bên trong một hệ thống. Hợp đồng giao dịch, lỗi mạng và vòng đời deploy có thể không giống nhau. Bởi vậy, event log và consumer idempotent thường là một cách tích hợp thực tế hơn: producer ghi sự kiện bền vững, consumer chậm có thể bắt kịp khi trở lại, còn các hệ khác không phải chờ mọi participant hoàn tất cùng lúc.

## 13. Event log cô lập một số lỗi, nhưng không xóa việc đồng bộ

Nếu search index tạm dừng, log có thể giữ thay đổi để index đọc tiếp sau khi được khôi phục. Database chính và consumer khác có thể tiếp tục trong phạm vi hợp đồng của chúng. Đây là kiểu cô lập lỗi theo thành phần mà một lời gọi đồng bộ tới mọi hệ thống khó mang lại.

Nhưng consumer vẫn phải nhận đủ thay đổi, duy trì đúng thứ tự cần thiết và chống việc áp dụng trùng khi retry. Đội ngũ cần theo dõi lag, biết log giữ dữ liệu bao lâu và có quy trình dựng lại index nếu nó hỏng. Async không làm mất phụ thuộc dữ liệu; nó chuyển phụ thuộc từ thời gian của lời gọi sang lịch sử, schema, tiến độ và recovery.

Log cũng tạo độ tách rời ở cấp đội ngũ: nhóm nguồn có thể công bố một hợp đồng thay đổi, còn nhóm duy trì index hoặc analytics triển khai, nâng cấp và phục hồi theo nhịp riêng. Sự độc lập chỉ có thật nếu hợp đồng, thứ tự, retention và người chịu trách nhiệm được nói rõ. Log bền vững có thứ tự cung cấp một giao diện đồng bộ hóa hữu ích, nhưng không biến nhiều store thành một transaction nguyên tử.

Hai hệ thống vẫn có thể lệch dù cả hai lần ghi đều báo thành công. Giả sử hai client cùng đổi `X`: client A muốn đặt `X = A`, client B muốn đặt `X = B`. Database nhận A rồi B nên kết thúc ở B; search index lại nhận B rồi A nên kết thúc ở A. Mỗi kho đều ghi được giá trị, nhưng chúng biểu diễn kết quả khác nhau vì thấy thứ tự cập nhật khác nhau.

```text
Database:     X = A  →  X = B   → kết quả B
Search index: X = B  →  X = A   → kết quả A
```

Đây là race giữa hai đường ghi, không chỉ là “index cập nhật chậm”. Một lần ghi cũng có thể lỗi ở một nơi sau khi nơi kia đã commit; không có transaction đơn lẻ nào tự rollback cả hai hệ thống. Muốn các view hội tụ, cần xác định nguồn có thẩm quyền, thứ tự thay đổi mà mọi consumer phải theo, quy tắc retry/idempotency và cách phát hiện hoặc dựng lại một kho đã lệch. CDC và log change có thể cung cấp một đường truyền có thứ tự, nhưng cập nhật vẫn bất đồng bộ nên view có thể tạm thời cũ.

Chi tiết về CDC và cách database phát thay đổi nằm trong [outbox, CDC và publication](/vi/notes/messaging/outbox-cdc-and-event-publication/). Bài [delivery, ordering và xử lý message](/vi/notes/messaging/message-delivery-ordering-and-processing/) giải thích vì sao nhận message và hoàn tất tác dụng là hai ranh giới khác nhau.

Hình 12-5 trong DDIA cho thấy cách đổi đường đồng bộ: database ghi một lần và CDC phát các thay đổi đã commit theo thứ tự của nguồn tới log; search index, analytics hoặc warehouse đọc cùng đường thay đổi để cập nhật view riêng. Như vậy ứng dụng không phải tự gửi hai lần ghi có thể hoàn tất ngược thứ tự. Đổi lại, các view vẫn bắt kịp sau commit chứ không cùng commit nguyên tử với database. Nếu consumer dừng, log cần giữ đủ thay đổi để nó tiếp tục; nếu baseline và vị trí log không khớp, consumer có thể bỏ sót hoặc áp lại một thay đổi.

DDIA đặt cách duy trì view này cạnh distributed transaction. Cả hai hướng đều muốn các biểu diễn không mâu thuẫn, nhưng cơ chế khác nhau: distributed transaction phối hợp một lần commit nguyên tử giữa các participant; log-based derivation để mỗi consumer tính lại bằng phép biến đổi xác định và thao tác idempotent. Cách thứ hai cho phép hệ thống phục hồi từng phần, nhưng read model cập nhật bất đồng bộ nên người vừa ghi có thể chưa đọc thấy thay đổi của mình. Cách transaction có thể cho kết quả đồng bộ hơn trong phạm vi participant, đổi lại cần phối hợp và phụ thuộc giao thức chung. DDIA đánh giá XA có giới hạn về chịu lỗi và hiệu năng; đó là nhận định kiến trúc của tác giả trong bối cảnh sách, không phải định lý rằng mọi distributed transaction đều bất khả thi.

Vì vậy, đừng xem câu “eventual consistency là điều phải chịu” như một hợp đồng đủ dùng. Nếu người dùng cần read-your-own-writes, thiết kế phải nêu rõ cách đạt nó—chẳng hạn đọc từ nguồn ghi trong lúc view bắt kịp hoặc chờ consumer xác nhận đã áp dụng vị trí cần thiết—cùng giới hạn thời gian và hành vi khi vượt giới hạn.

Với nguồn chỉ có một leader, thứ tự commit có thể làm thứ tự chung để các projection cùng áp dụng. Với nguồn phân tán cho phép nhiều node ghi, cần một quy tắc hợp nhất/xung đột riêng; không thể mặc định mọi consumer nhìn thấy một thứ tự toàn cục. Phần snapshot, CDC theo offset và giới hạn compacted history được giải thích ở bài [outbox và CDC](/vi/notes/messaging/outbox-cdc-and-event-publication/).

Độ trễ này ảnh hưởng cả người vừa ghi dữ liệu: ứng dụng có thể append event thành công nhưng đọc ngay từ search index hoặc read model vẫn chưa thấy thay đổi của chính mình. Muốn bảo đảm read-your-own-writes, hệ thống có thể trả kết quả từ nguồn ghi, đợi view xác nhận đã áp dụng event, hoặc cập nhật view đồng bộ. Hai cách sau cần cơ chế chờ/transaction giữa các thành phần và thường không đáng đổi lấy độ phức tạp đó; nhiều hệ thống chấp nhận view nhất quán sau một khoảng trễ có thể quan sát.

Event sourcing có thể giảm một phần nhu cầu ghi nhiều object bằng cách mô tả trọn một hành động trong một event rồi append event đó làm một lần ghi. Nếu event và state dẫn xuất được partition cùng nhau, một consumer tuần tự có thể áp các event theo thứ tự. Khi một hành động chạm state ở nhiều shard, lợi ích này không còn miễn phí: cần phối hợp giữa shard hoặc một quy trình nhiều bước có recovery.

## 14. Không phải workload nào cũng cần unbundle

Mỗi thành phần mới có cấu hình, phiên bản, cảnh báo, quyền truy cập, nhân sự vận hành và failure mode riêng. Một database tích hợp có thể chạy workload quen thuộc với hiệu năng dễ dự đoán hơn một hệ thống ghép nhiều dịch vụ bằng code tự viết.

Nếu một sản phẩm đáp ứng yêu cầu về truy vấn, ghi, độ trễ và độ tin cậy, dùng nó thường là điểm xuất phát hợp lý. Composition có ích khi các yêu cầu thật sự khác nhau đến mức một storage engine không thể đáp ứng tốt, hoặc khi ranh giới đội ngũ và workload khiến việc tách thành phần đem lại lợi ích cụ thể.

Đừng tách chỉ vì tên “microservice”, “real-time” hay “event-driven” nghe phù hợp. So sánh giá trị của workload chuyên biệt với chi phí vận hành, độ phức tạp khi đổi schema và công sức bảo đảm các derived dataset không trôi khỏi nguồn.

Unbundling không nhằm thay database bằng một tập dịch vụ luôn tốt hơn. Database vẫn hữu ích cho state bền vững, transaction và query; search engine, warehouse hoặc mô hình khác có thể phục vụ workload riêng. Chỉ nên ghép nhiều công cụ khi một sản phẩm duy nhất không đáp ứng được các yêu cầu quan trọng. Nếu chưa có nhu cầu, thêm connector, schema và hạ tầng có thể là tối ưu hóa quá sớm. Mục tiêu là phục vụ được nhiều kiểu workload, không phải tự xây lại từng tính năng của một database tích hợp.

## 15. Write path và read path là hai phần của cùng một hành trình

**Write path** là phần dữ liệu đi qua trước khi sẵn sàng để truy vấn: nhận thay đổi, biến đổi, nối dữ liệu, tổng hợp và cập nhật index hoặc view. **Read path** là phần chạy khi người dùng đặt câu hỏi: truy vấn dataset đã chuẩn bị, lọc kết quả và tạo phản hồi.

Một chỉ mục làm write path tốn thêm công để thêm hoặc xóa entry mỗi khi tài liệu thay đổi, nhưng giúp read path không phải quét toàn bộ tài liệu. Cache một nhóm truy vấn thường gặp cũng chuyển công việc sang lúc dữ liệu thay đổi để trả lời một số truy vấn nhanh hơn.

Hình 13-1 trong DDIA minh họa full-text search index. Khi một tài liệu được cập nhật, application server gửi phiên bản mới qua bước phân tích ngôn ngữ; bước này tách tài liệu thành các term rồi ghi chúng vào chỉ mục. Ở read path, query executor phân tích truy vấn, lấy posting list của từng term và kết hợp chúng. Nếu truy vấn yêu cầu `blue AND fox`, kết quả là các tài liệu xuất hiện trong cả hai list; nếu hai từ là lựa chọn thay thế như `car OR automobile`, ta hợp các list tương ứng. Đây là ví dụ minh họa về cách một chỉ mục hỗ trợ tìm kiếm, không phải một cấu trúc cụ thể bắt buộc cho mọi engine.

Không có index, mỗi truy vấn có thể phải đọc toàn bộ tài liệu, giống `grep`; write path nhẹ hơn nhưng read path đắt khi corpus lớn. Ta có thể tính trước kết quả của mọi truy vấn để việc đọc chỉ còn tra kết quả, nhưng số tổ hợp term có thể tăng rất nhanh và tập truy vấn thực tế không bị chặn. Một điểm giữa là cache hoặc materialized view cho một tập truy vấn phổ biến, còn truy vấn ít gặp đi qua index. Khi tài liệu mới xuất hiện, hệ thống phải cập nhật index và những kết quả cache bị ảnh hưởng. Index, cache và materialized view vì thế là những vị trí khác nhau để đặt ranh giới giữa công việc chuẩn bị trước và công việc chỉ làm khi có yêu cầu.

Cập nhật index ngay khi dữ liệu thay đổi là một dạng **eager evaluation** của derived state; chạy phép tìm kiếm khi người dùng hỏi là **lazy evaluation**. Eager work làm mỗi lần ghi tốn hơn, kể cả khi chưa ai đọc kết quả; lazy work khiến truy vấn trả chậm hơn, nhưng chỉ tính điều thực sự được hỏi. Thiết kế chọn điểm cân bằng theo tần suất cập nhật, kiểu truy vấn, độ mới cần có và dung lượng có thể trả.

Không thể đẩy hết công việc sang một phía. Nếu tính mọi kết quả có thể có từ trước thì chi phí ghi và lưu trữ bùng lên; nếu không chuẩn bị gì, một truy vấn có thể phải quét quá nhiều dữ liệu. Thiết kế chọn ranh giới dựa vào tần suất ghi, dạng truy vấn, yêu cầu độ mới và dung lượng có thể trả.

Khi batch tạo dữ liệu suy ra để phục vụ query, nó chuyển một phần công việc từ lúc đọc sang lúc ghi/publish. Ghi mỗi dòng bằng request riêng từ nhiều worker có thể làm write path quá tải; consumer còn có thể nhìn thấy generation chưa đủ. Hãy nạp theo lô hoặc qua buffer và chỉ công bố sau khi tập output hoàn tất. Phần [điều phối batch và publish](/vi/notes/system-design/work-queues-batch-dags-and-coordination/) giải thích ranh giới này.

## 16. Dataflow xem ứng dụng như các phép biến đổi nối tiếp

Trong cách nhìn dataflow, mỗi thành phần nhận dữ liệu hoặc thay đổi state, áp dụng một phép biến đổi, rồi phát ra dữ liệu mới. Search index, cache hay bảng tổng hợp là kết quả của chuỗi derivation. Điều quan trọng là hiểu đầu ra phụ thuộc vào input nào và thay đổi từ nguồn sẽ đi qua những bước nào. Database vẫn hữu ích để lưu state bền vững, kiểm soát transaction và phục vụ truy vấn; application code chạy ngoài database có thể phản ứng với thay đổi rồi cập nhật các derived system khác. Thay vì chỉ polling state để hỏi có gì mới, consumer có thể nhận một luồng thay đổi và duy trì view của mình.
Hãy hình dung bảng tính: một ô chứa công thức, nên khi ô đầu vào đổi, các ô phụ thuộc được tính lại. Ứng dụng cũng có các phép suy ra như vậy. Secondary index lấy cột cần tra cứu rồi sắp theo key; full-text index tách từ, chuẩn hóa ngôn ngữ và tạo cấu trúc tra cứu; mô hình ML tạo feature từ dữ liệu huấn luyện; cache giữ đúng các trường mà giao diện cần. Khi nguồn đổi, hệ thống phải xác định những kết quả nào bị ảnh hưởng và cập nhật chúng.
 Như các chương trình Unix nối qua pipe, operator có thể ghép thành một dataflow lớn; mỗi khối làm một việc và phát output cho khối kế tiếp. Khác biệt là pipeline dữ liệu cần bảo đảm thay đổi bền vững, đúng thứ tự và có thể khôi phục nếu operator lỗi.

Ở quy mô tổ chức, các pipeline batch, stream và ETL có thể trông như một “database lớn” được ghép từ nhiều hệ. Mỗi operator biến input thành output để bước khác dùng. Cách nhìn này hữu ích để tìm đường đi và quan hệ phụ thuộc của dữ liệu; nó không xóa khác biệt giữa các storage engine, schema, đội sở hữu và công cụ vận hành.

Một số phép biến đổi phổ biến có thể được database đóng gói sẵn, như index, trigger hoặc stored procedure. Nhưng phép tính phụ thuộc ngôn ngữ, cách người dùng tương tác, thư viện ML hay dịch vụ bên ngoài thường cần code riêng. Câu hỏi thiết kế là nơi nào nên chạy phép đó và ai sở hữu nó: trong transaction của database, trong processor, hay trong ứng dụng. Chạy code tùy ý bên trong database có thể làm vướng dependency, version, deploy, monitoring và tích hợp network; đổi lại, logic trong database vẫn có thể phù hợp nếu nó cần transaction cục bộ và được quản lý đúng.

Đoạn “The Future” trong *Building Microservices* đưa ra một ví dụ khác về cùng ý tưởng: số đơn hàng là business event; response time, lỗi và mức dùng CPU là operational events. Nếu mỗi sự kiện nói rõ điều gì đã xảy ra và vào lúc nào, hệ thống có thể gom chúng vào một đường thu thập và phân tích chung rồi đưa dữ liệu đến dashboard gần thời gian thực, batch analysis hoặc log search. Dùng chung đường vận chuyển không làm các event có cùng ý nghĩa nghiệp vụ, quyền truy cập hay thời hạn lưu. Riemann và Suro là ví dụ thuộc thời điểm xuất bản của sách, không phải khuyến nghị sản phẩm hiện hành.

Động lực của đề xuất này là độ trễ giữa nơi giữ dữ liệu và nơi cần quyết định. Trong ví dụ của sách, metric nghiệp vụ đôi khi nằm trong hệ analytics riêng hoặc warehouse, nên người cần xem chỉ thấy chúng sau một ngày hay lâu hơn; metric vận hành thì thường đã sẵn sàng gần thời gian thực. Khi nhóm có thể phát hành nhiều lần trong ngày và muốn rút ngắn thời gian từ code tới production, dữ liệu nghiệp vụ đến muộn khó giúp họ đánh giá thay đổi kịp lúc. Gom các event có timestamp vào đường xử lý chung có thể làm báo cáo nhanh hơn, nhưng mỗi loại event vẫn cần schema, audience và cách lưu phù hợp. (*Building Microservices*, chương 8, p.166.)

Database thường được dùng như một state có thể đọc và sửa đồng bộ. Để thành phần khác biết state đã đổi, ứng dụng có thể polling hoặc phát thông báo. Dataflow làm sự thay đổi thành một đầu vào mà các consumer có thể xử lý, thay vì buộc mỗi consumer liên tục hỏi xem có gì mới.

Mô hình này gần với các phép tính trong spreadsheet, nhưng hệ thống phân tán còn phải chịu lỗi, lưu dữ liệu bền vững, xử lý thứ tự và tích hợp các thành phần do nhiều đội viết. Vì vậy, vẽ các mũi tên giữa services chưa đủ; cần chỉ rõ dữ liệu, contract và recovery tại từng ranh giới.

## 17. Phân biệt chủ sở hữu dữ liệu với người duy trì view

Nguồn dữ liệu chính chịu trách nhiệm về ý nghĩa và thay đổi nghiệp vụ. Search index hoặc bảng phân tích thường là view do consumer duy trì để phục vụ một cách đọc. Nếu consumer bị mất dữ liệu, ta cần biết nó có thể dựng lại từ nguồn nào, thay vì sửa tay projection như một nguồn thứ hai.

Nhiều bản sao có thể tồn tại với độ mới khác nhau. Một truy vấn dashboard đọc projection có thể thấy doanh thu chậm vài phút so với database giao dịch. Hợp đồng cần nói độ trễ nào được chấp nhận, điều gì được hiển thị trong lúc projection chưa bắt kịp và làm sao phát hiện consumer bị kẹt.

Đây là nơi [topology event-driven và quyền sở hữu dữ liệu](/vi/notes/messaging/event-driven-topologies-and-data-ownership/) bổ sung cho bài này: một dataflow hợp lý cần owner cho nguồn, consumer và schema, không chỉ một broker ở giữa.

## 18. Tính cùng một doanh thu bằng batch

Ta giả định sổ giao dịch đã chốt cho ngày 11/10 có đủ e-101, e-102 và e-103, mỗi event có ID ổn định, ngày nghiệp vụ và số tiền có dấu. Batch lọc ngày 11/10, nhóm các dòng theo ngày rồi cộng số tiền: 100 + 80 - 40 = 140.

Đầu ra có thể là một hàng: ngày 11/10, doanh thu thuần 140. Nếu ngày mai phát hiện thiếu một hoàn tiền, ta thêm dòng điều chỉnh vào nguồn rồi chạy lại batch cho ngày đó hoặc toàn bộ khoảng bị ảnh hưởng. Kết quả mới được thay thế theo một quy trình công bố rõ ràng; không nên để người đọc trộn nửa đầu ra cũ với nửa đầu ra mới.

Điều làm batch có thể tái tạo kết quả là tập input hoàn chỉnh, định nghĩa phép biến đổi và cách ghi output đã được xác định. Nếu một trong các điều đó đổi mà không được ghi nhận, hai lần chạy có thể khác nhau mà không ai biết lý do.

## 19. Tính cùng doanh thu bằng stream

Processor bắt đầu với state ngày 11/10 bằng 0. Khi e-101 đến, state thành 100; sau e-102 thành 180; khi e-103 đến thành 140. Consumer có thể ghi state sau từng bước để một dashboard đọc được kết quả tạm thời.

Để quy trình này an toàn khi restart, hệ thống phải phối hợp state với vị trí đã xử lý trong nguồn. Nếu state đã ghi 180 nhưng tiến độ đọc chưa ghi, e-102 có thể được nhận lại; nếu tiến độ đọc đã tiến qua e-102 mà state chưa được lưu, phần tăng 80 có thể mất. Một framework có thể cung cấp cơ chế checkpoint trong phạm vi của nó, nhưng lời gọi tới hệ thống ngoài vẫn cần hợp đồng riêng.

Nếu processor nhận sự kiện hoàn tiền cho ngày cũ, nó phải cập nhật đúng bucket cũ. Nếu event có thể đến hai lần, phép cộng trần sẽ tăng tổng hai lần. Consumer cần ID ổn định cùng một quy tắc khử trùng lặp hoặc phép cập nhật idempotent phù hợp.

## 20. Điều kiện đổi làm lộ giả định ẩn

Trong ví dụ cơ sở, stream nhận mỗi event đúng một lần và theo thứ tự đã nêu. Bây giờ giả sử e-103 được gửi lại sau khi consumer restart. Nếu processor cộng lại -40, tổng thành 100 thay vì 140. Điều kiện “cộng khoản tiền” chưa đủ; cần biết e-103 đã được áp dụng chưa.

Một thay đổi khác: event hoàn tiền đến sau vài ngày, khi archive đã xóa lịch sử và state store bị hỏng. Processor hiện tại có thể không dựng lại được tổng chính xác nếu không còn snapshot phù hợp hoặc nguồn giao dịch đầy đủ. Độ trễ thấp trong lúc hệ thống chạy không bù được việc thiếu đường recovery.

Đáp án phụ thuộc nguồn và quy tắc: nếu log/archive còn đủ lịch sử, ta có thể replay hoặc dựng lại bằng batch; nếu chỉ còn state sai mà không có đầu vào cần thiết, phải đối chiếu một nguồn khác. Vì thế, quyết định retention là một phần của khả năng sửa lỗi, không chỉ là chi phí lưu trữ.

## 21. Batch và stream có thể nằm trong một kiến trúc

Một hệ có thể xử lý event mới liên tục để phục vụ độ mới, rồi chạy batch trên dữ liệu lịch sử để dựng lại hoặc kiểm tra derived view. Muốn dùng cùng engine cho hai kiểu chạy, hệ thống cần đọc lại được lịch sử qua processor đó, xử lý lỗi sao cho output sau khôi phục tương đương một lần chạy không lỗi trong phạm vi guarantee đã công bố, và biểu diễn cửa sổ theo event time. Processing time hiện tại không có ý nghĩa khi ta phát lại dữ liệu cũ. Cơ chế cụ thể phụ thuộc engine và sink; đây không phải guarantee end-to-end mặc định.

Muốn so sánh kết quả, cần dùng cùng định nghĩa event, cùng phép biến đổi, cùng chính sách event time và cùng cách xử lý lỗi. Nếu replay dùng thời điểm xử lý thay cho thời điểm event, dữ liệu lịch sử có thể được nhóm khác đi. Nếu task lỗi đã ghi một phần output, lần chạy lại phải cô lập hoặc loại bỏ phần dở trước khi công bố kết quả để tránh vừa thiếu vừa trùng. Nếu event mới dùng quy tắc schema mới còn replay dùng code mới trên lịch sử cũ, kết quả cần được kiểm tra như một migration dữ liệu.

Các kiến trúc từng tách riêng đường tính lại và đường cập nhật có thể tạo ra hai bộ logic phải giữ tương đương. Dùng chung processor hoặc định nghĩa phép biến đổi có thể giảm sự lệch đó, nhưng vẫn phải giải quyết đầu vào lịch sử, state, event time và output có thể lặp. Tên kiến trúc không thay thế các điều kiện này.

DDIA gọi một đề xuất cũ là **Lambda architecture**: giữ đường batch để tính lại lịch sử và đường stream để xử lý sự kiện mới. Hai đường có thể viết cùng một nghiệp vụ theo cách khác nhau, nên theo thời gian dễ cho kết quả không khớp. **Kappa architecture** là tên đôi khi dùng cho cách chạy cả replay lịch sử lẫn dữ liệu mới qua cùng hệ stream. Theo chương này, muốn làm vậy cần ba năng lực cụ thể: đọc lại lịch sử bằng cùng processor; bỏ output dở dang của lần chạy lỗi để kết quả sau retry tương đương lần chạy không lỗi trong boundary đã nêu; và dùng event time để replay quá khứ không bị gom vào cửa sổ theo giờ máy hiện tại. Hai tên kiến trúc chỉ tóm tắt cách tổ chức; chúng không tự cung cấp các bảo đảm đó.

## 22. Một checklist chọn ranh giới hợp lý

Trước khi thêm batch job, stream processor hay kho dữ liệu thứ hai, hãy trả lời:

- Người dùng cần kết quả mới trong bao lâu: từng giây, vài phút, hay một báo cáo sau khi chốt?
- Nguồn nào sở hữu dữ liệu và có đủ lịch sử để sửa hoặc dựng lại view không?
- Kết quả có thể cập nhật tăng dần không, hay cần toàn bộ input để tính đúng?
- Event trùng, đến muộn, sai thứ tự hoặc bị sửa sẽ được xử lý thế nào?
- State, checkpoint, offset và output có khôi phục đồng bộ được không?
- Hệ thống mới phục vụ một workload cụ thể nào mà database hiện tại không đáp ứng tốt?
- Ai chịu trách nhiệm schema, freshness, lag, quyền truy cập, replay và vận hành khi consumer dừng?

Nếu chưa có câu trả lời cho câu hỏi về lịch sử và khôi phục, đừng bắt đầu bằng việc hứa hẹn số liệu gần real-time. Trước hết hãy định nghĩa cách kết quả sai được phát hiện và sửa.

## 23. Tự kiểm tra: thêm một giao dịch bị ghi trễ

Dashboard hiển thị 180 cho ngày 11/10. Sau đó một khoản hoàn tiền -40 đến vào sáng hôm sau, nhưng ngày nghiệp vụ vẫn là 11/10. Hệ thống cần làm gì để con số cuối cùng đúng, và điều gì quyết định khả năng sửa lại sau sự cố?

**Lời giải:** Processor phải gắn event với ngày nghiệp vụ thay vì ngày nhận, rồi cập nhật bucket 11/10 từ 180 thành 140. Nó phải chống việc áp dụng lại cùng event sau retry. Khi cần khôi phục, kết quả có thể được dựng từ log/archive hoặc một snapshot tương thích với vị trí log. Nếu lịch sử đã hết hạn và state hỏng, độ trễ thấp trước đó không đủ để khôi phục kết quả; cần một nguồn khác để đối chiếu.

## 24. Tóm lại: thiết kế theo nguồn, phép tính và cách phục hồi

Batch tính trên một đầu vào hữu hạn, thường thuận tiện khi cần xử lý lại lịch sử. Stream duy trì state khi đầu vào tiếp tục đến, đổi lấy kết quả sớm hơn cùng yêu cầu rõ ràng về state, thứ tự, duplicate, late data và recovery.

Cả hai đều có thể tạo derived dataset. Nhiều store chuyên biệt có thể phục vụ nhiều cách truy cập, nhưng composition làm lộ ranh giới đồng bộ, schema, owner và vận hành mà database tích hợp từng che đi. Chỉ tách khi workload cần điều đó và đội ngũ biết view sẽ được dựng, cập nhật, giám sát và sửa như thế nào.

## Nguồn đọc và phạm vi

- *Data Engineering Design Patterns*, chương 5, PDF tr. 303–305: ví dụ Spark đọc JSON và PostgreSQL JDBC, cùng external table trên GCS. Code bị cắt nên note chỉ giữ data flow nhìn thấy được.
- Apache Spark 4.3.0, [`DataFrame.explain`](https://spark.apache.org/docs/4.3.0/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.explain.html), để xác nhận API hiện hành được dẫn ở bài tổng hợp aggregation.
- Google Cloud, [external tables trên Cloud Storage](https://docs.cloud.google.com/bigquery/docs/external-data-cloud-storage) và [giới thiệu external tables](https://docs.cloud.google.com/bigquery/docs/external-tables): truy vấn dữ liệu ngoài BigQuery, quyền truy cập và giới hạn consistency/performance.

- *Designing Data-Intensive Applications*, 2nd edition, Chapter 11, “Batch Processing”, PDF tr. 475–510: mô hình batch, input/output suy ra và phục vụ dữ liệu suy ra. Chi tiết MapReduce, DAG, shuffle và phối hợp job được giải thích ở bài [work queue, batch DAG và coordination](/vi/notes/system-design/work-queues-batch-dags-and-coordination/).
- *Designing Data-Intensive Applications*, 2nd edition, Chapter 12, “Stream Processing”, PDF tr. 511–562: stream, messaging, database/change stream và xử lý stateful. R0511 hỗ trợ ranh giới input hữu hạn ở §2; R0519 pp.524–526 hỗ trợ replay, event log và race khi đồng bộ các view ở §13. Các chi tiết broker, CDC, event time, join, checkpoint và delivery được nối với các bài chuyên biệt trong topic Messaging.
- *Designing Data-Intensive Applications*, 2nd edition, Chapter 13, “A Philosophy of Streaming Systems”, PDF pp. 563–584: pp.563–566 introduce data integration, source-of-record ordering, derived data versus distributed transactions, and freshness; pp.568–570 explain derived-state maintenance, reprocessing, gradual migrations, batch/stream unification, and the opening of database unbundling. The note’s existing scope continues through p.584 for dataflow and read/write paths. Client updates, queries as events, and multishard queries connect to [request/response and event integration](/vi/notes/messaging/request-response-and-event-integration/), which explains communication boundaries and read-model freshness in more depth.
- *Building Microservices*, Chapter 8, “Monitoring”, “The Future”, PDF tr. 186: business metrics và operational metrics có thể được nhìn như các event có thời điểm để cùng đi qua pipeline thu thập, phân tích và routing. Các sản phẩm Riemann/Suro chỉ được giữ như ví dụ lịch sử của sách.
- Phạm vi ví dụ: bảng giao dịch và số tiền là dữ liệu minh họa; không mô tả quy tắc kế toán, transaction engine hay guarantee của một sản phẩm cụ thể.

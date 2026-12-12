---
title: "Tổ chức luồng dữ liệu và orchestration"
category: "Messaging"
tags: ["messaging", "data-pipelines", "orchestration", "fan-in", "fan-out"]
description: "Thiết kế thứ tự, nhánh song song, điểm hội tụ và mức concurrency của pipeline; theo dấu retry và quy tắc công bố dữ liệu đầy đủ hay một phần."
updated: 2026-11-04
translationKey: "messaging/data-flow-sequence-fan-in-fan-out-and-orchestration"
draft: false
---

Một báo cáo doanh thu ngày cần dữ liệu từ đơn hàng, thanh toán và hoàn tiền. Ba nhóm tạo dữ liệu ở các thời điểm khác nhau; một nhóm có thể giao trễ hoặc phải chạy lại. Nếu ta chỉ nối các job bằng lịch giờ, báo cáo có thể chạy khi một nguồn chưa hoàn tất. Nếu dồn tất cả xử lý vào một job, khi lỗi ta có thể phải tính lại phần đã thành công. Nếu cho mọi nhánh chạy đồng thời mà không định nghĩa hợp đồng đầu ra, consumer có thể đọc một bảng mới chỉ được ghi một nửa.

Bài này giúp ta thiết kế luồng ấy như một đồ thị công việc có điều kiện rõ ràng: bước nào phải chạy trước, nhánh nào độc lập, khi nào các nhánh được phép hội tụ, và bao nhiêu lần chạy có thể chồng lên nhau. Ta sẽ dùng **orchestration** để chỉ việc lập lịch, sắp thứ tự và phối hợp các bước; còn **processing** là công việc thực sự đọc, biến đổi hoặc ghi dữ liệu. Một bộ điều phối có thể biết task A phải xong trước task B, nhưng nó không tự biết một file đã đủ dữ liệu nghiệp vụ hay chưa.

Phần readiness và cách phát tín hiệu cho consumer đã được giới thiệu trong [Đưa dữ liệu vào hệ thống: full load, incremental load và readiness](/vi/notes/messaging/data-ingestion-full-incremental-and-readiness/). Khi retry có thể ghi lại cùng kết quả, cần thiết kế theo [Idempotency trong ghi và cập nhật dữ liệu](/vi/notes/messaging/pipeline-idempotency-updates-and-immutable-data/). Bài này tập trung vào việc nối các bước đó thành một luồng có thể hiểu, phục hồi và mở rộng.

## 1. Pipeline là đồ thị phụ thuộc của công việc

Hãy tưởng tượng pipeline gồm các task A, B và C. Nếu B cần output của A, ta có cạnh A → B. Nếu C cần cả A lẫn B, ta có A → C và B → C. Đồ thị này nói về quan hệ phụ thuộc: C không được bắt đầu cho đến khi điều kiện của các upstream task được thỏa. Nó không nhất thiết nói task chạy ở cùng một máy, cùng một tiến trình hay cùng một nhóm.

Trong một pipeline, task thường là đơn vị scheduler có thể lập lịch, retry và ghi trạng thái riêng. Bên trong task còn có thể là nhiều thao tác processing. Ngược lại, một chuỗi thao tác có thể nằm chung trong một job nếu chúng cần một transaction hoặc một state cục bộ. Vì vậy, khi vẽ đồ thị, hãy phân biệt hai lớp:

- **Orchestration graph**: các task hoặc pipeline, thứ tự, nhánh và điều kiện kích hoạt.
- **Processing flow**: phép đọc, biến đổi, join, ghi và cập nhật state bên trong job.

Ranh giới của hai lớp có thể khác nhau. Một cạnh trong sơ đồ scheduler không tự tạo transaction giữa hai task; một task thành công cũng không tự chứng minh dataset đầu ra đã đạt điều kiện công bố.

## 2. Chọn nơi đặt thứ tự

Ta có thể biểu diễn thứ tự ở orchestration hoặc bên trong processing. Ví dụ, kiểm tra file đầu vào rồi nạp vào bảng có thể là hai task riêng, hoặc hai bước trong cùng một chương trình. Hai cách cho cùng thứ tự logic nhưng khác khả năng retry, quan sát và vận hành.

Hãy đặt các bước thành task riêng khi ta cần nhìn thấy chúng riêng, chạy lại chúng riêng, hoặc dùng abstraction có sẵn như task SQL hay API. Hãy giữ thao tác trong một task/job khi chúng phải commit cùng nhau, phụ thuộc state trong bộ nhớ, hoặc tách ra sẽ khiến pipeline vụn đến mức scheduler phải phối hợp quá nhiều việc.

Nếu một task có cái tên dài đến mức phải liệt kê nhiều trách nhiệm, đó có thể là dấu hiệu nó đang làm quá nhiều việc. Nhưng chia mọi phép biến đổi thành task cũng không tốt: thời gian lập lịch, lưu metadata và độ phức tạp đồ thị tăng lên. Ranh giới tốt thường trùng với một điểm có thể phục hồi độc lập, một phép tính tốn kém, hoặc một ranh giới trách nhiệm rõ ràng.

Sách gợi ý cân nhắc ba điều: **tách ra có làm trách nhiệm và tên gọi rõ hơn không; bảo trì, backfill và retry có dễ hơn không; công cụ có sẵn kiểu task phù hợp không?** Ví dụ, nếu một job vừa gọi mười API thu phí để kiểm tra readiness vừa nạp dữ liệu, lỗi ở bước nạp có thể khiến retry gọi lại toàn bộ API dù kết quả kiểm tra chưa đổi. Tách thành hai task có thể tránh phần gọi lặp đó, nhưng đổi lại cần thêm trạng thái, metadata và một cạnh để điều phối.

Hình 6-1 đối chiếu hai cách đặt cùng chuỗi việc: một bên là hai task orchestration `Readiness Marker → Full Loader`; bên kia là hai thao tác nằm trong một task processing. Hình giải thích ranh giới nằm ở đâu, không nói rằng hai task có transaction chung hay dữ liệu tự động an toàn để công bố.

Điều phối cũng khác với một lịch **cron**. Cron có thể khởi chạy một công việc theo thời gian; orchestration còn biểu diễn bước nào phải chờ bước nào và xử lý nhánh ra sao. Nếu chỉ có một công việc độc lập, không có dependency, cron vẫn có thể là lựa chọn gọn hơn thay vì thêm một orchestrator.

## 3. Local Sequencer: chia một luồng thành các bước có thể phục hồi

**Local Sequencer** sắp các bước tuần tự trong cùng pipeline hoặc job. Giả sử job thực hiện ba việc: chờ dataset xuất hiện, nạp dữ liệu vào bảng nội bộ, rồi làm mới view cho người dùng. Vì việc nạp cần dataset, thứ tự là `readiness → load → expose`.

Ví dụ của sách gọi hai bước đầu là **Readiness Marker → Full Loader**: marker cho biết dữ liệu đầu vào đã sẵn sàng; loader mới đọc và nạp dữ liệu đó. Có thể biểu diễn chúng thành hai task riêng hoặc để chúng là các thao tác bên trong cùng một processing job. Trong Airflow, `readiness >> load` khai báo quan hệ upstream/downstream; với quy tắc chạy thông thường là chờ upstream thành công, task `load` đợi `readiness` hoàn tất. Cú pháp này chỉ mô tả dependency. Nó không tự kiểm tra file, partition hay manifest có đủ dữ liệu không — điều đó thuộc về logic readiness và hợp đồng dữ liệu.

Ở lớp processing như PySpark, dependency có thể được thể hiện qua giá trị: mỗi phép biến đổi nhận DataFrame do bước trước tạo ra, rồi kết quả cuối đi tới thao tác ghi. Không cần một toán tử nối task riêng, nhưng thứ tự dữ liệu vẫn hiện qua quan hệ input/output giữa các biến. Đoạn code của sách bị cắt nên ta chỉ giữ nguyên lý này, không tự dựng lại ví dụ.

Ví dụ Amazon EMR trong sách cũng nối các step tuần tự, nhưng đặt `ActionOnFailure=TERMINATE_CLUSTER` cho một step. Mục đích là tránh để bước sau công bố dữ liệu một phần rồi cả job trông như đã thành công. Đó là chính sách cụ thể khi step lỗi, không phải ý nghĩa chung của mũi tên dependency. API EMR hiện hành còn có `CANCEL_AND_WAIT` và `CONTINUE`; một số lựa chọn không hợp lệ hoặc có hành vi khác khi `StepConcurrencyLevel` lớn hơn 1. Vì vậy cần đọc riêng cả thứ tự lẫn cách công cụ phản ứng khi lỗi.

Tách bước chỉ hữu ích khi mỗi ranh giới tạo ra cách phục hồi thật sự độc lập. Khi loader lỗi, ta cần biết kết quả readiness trước đó còn đúng không. Phần tiếp theo chọn ranh giới retry dựa trên chính điều kiện đó; scheduler không thể tự bảo đảm rằng nguồn chưa đổi sau khi phát readiness.

## 4. Ranh giới task quyết định độ hạt của retry

Một task quá lớn có thể làm ta phải tính lại nhiều phần đã xong. Một task quá nhỏ lại làm đồ thị dài, tốn thời gian điều phối và khó đọc. Để chọn độ hạt, hãy hỏi: “Nếu bước này lỗi, phần nào đáng chạy lại?” và “Phần nào phải thành công cùng nhau?”

Các điểm thường đáng cân nhắc để tạo ranh giới là:

- Một thao tác nguồn tốn kém, ví dụ gọi nhiều API bên ngoài.
- Một kết quả trung gian tốn thời gian tạo và có thể được dùng lại. Nếu phép tính đó đắt, lưu một snapshot có version rõ ràng giúp retry phần downstream mà không phải tính lại từ đầu; đổi lại ta trả thêm chi phí lưu trữ và phải quản lý thời hạn dùng của snapshot.
- Một đơn vị dữ liệu có thể backfill riêng, như một partition hoặc một ngày.
- Một ranh giới trách nhiệm giữa producer và consumer.
- Một phần cần dùng tài nguyên khác, chẳng hạn CPU cao so với bộ nhớ cao.

Hãy hỏi thêm **nếu bước hiện tại lỗi thì những task thành công nào phải được giữ nguyên?** Nếu `Readiness Marker` đã xác nhận đúng batch và nguồn bất biến, ta có thể giữ marker thành công rồi retry `Full Loader`; chạy lại marker không đem lại thông tin mới. Đây là giả định quan trọng: chú thích cuối chương nói nếu producer có thể xóa dataset thì phải chạy `Readiness Marker` lại. Nếu nguồn có thể đổi sau đó, kết quả readiness phải gắn với version/manifest cụ thể hoặc được kiểm tra lại trước khi load. Đây là ranh giới khởi động lại, khác với việc chỉ chia task cho đồ thị dễ nhìn.

Các thao tác cần commit cùng nhau thường nên giữ trong một transaction. Sách minh họa điều này bằng **Dynamic Late Data Integrator**: nó vừa tích hợp phần dữ liệu đến muộn, vừa cập nhật version cuối cùng đã xử lý trong bảng state. Nếu version được ghi trước khi dữ liệu đầu ra bền vững, lần sau có thể bỏ qua dữ liệu chưa tích hợp; nếu đầu ra đã ghi nhưng version chưa cập nhật, retry có thể tích hợp trùng. Khi hai thay đổi nằm trong cùng cơ sở dữ liệu, có thể commit chúng trong một transaction. Nếu chúng đi qua nhiều hệ thống, cần một giao thức phục hồi bền vững tương đương — hai task nối bằng mũi tên không tạo ra atomicity.

## 5. Isolated Sequencer: nối hai pipeline độc lập

**Isolated Sequencer** mô tả phụ thuộc giữa hai pipeline tách biệt về triển khai hoặc ownership. Ví dụ, nhóm dữ liệu nền làm sạch và công bố bảng thiết bị; nhóm analytics dùng bảng đó để tạo báo cáo. Hai pipeline không nhất thiết phải bị ghép thành một DAG lớn chỉ vì consumer cần dữ liệu của producer.

Cùng nguyên tắc ấy áp dụng khi nhóm chuẩn bị dữ liệu cho dashboard nhưng nhóm visualization sở hữu phần dựng dashboard: provider giao dataset đã làm sạch; consumer tự quản lý phép biến đổi và lịch của mình. Ranh giới theo producer–consumer giúp hai nhóm triển khai độc lập, miễn là hợp đồng dữ liệu và thay đổi breaking được trao đổi rõ.

Ta có thể chia ranh giới theo producer–consumer hoặc theo nhóm sở hữu. Nếu gom hai trách nhiệm vào một nơi làm đồ thị khó hiểu, hoặc một nhóm phải triển khai thay đổi cho nhóm khác, tách pipeline giúp ownership rõ hơn. Nếu cùng một nhóm sở hữu cả hai phần và luồng nhỏ, giữ trong một pipeline có thể dễ vận hành hơn.

Tách pipeline không làm mất phụ thuộc. Nó chuyển phụ thuộc sang một hợp đồng giữa hai bên: dataset nào được giao, phiên bản nào đã sẵn sàng, ai báo thay đổi breaking, và consumer cần xử lý ra sao khi dữ liệu chưa đến.

## 6. Kích hoạt theo dữ liệu hay gọi trực tiếp task của bên kia?

Có hai cách thường gặp để nối pipeline độc lập.

| Cách nối | Cơ chế | Điểm mạnh | Chi phí hoặc rủi ro |
| --- | --- | --- | --- |
| Theo dữ liệu | Producer công bố dataset và readiness marker; consumer chờ đúng dataset, partition hoặc version | Ít phụ thuộc tên task; consumer có thể tự chọn thời điểm chạy | Cần hợp đồng marker chính xác, và xử lý marker thiếu, lặp hoặc cũ |
| Theo task | Producer gọi hoặc phát trigger trực tiếp cho pipeline/task consumer | Hữu ích khi không có dataset dùng chung, chẳng hạn consumer cần gửi thông báo | Ghép chặt vào tên task và lịch; đổi hoặc bỏ task có thể làm gãy chuỗi |

Hình 6-2 minh họa hai đường nối. Với cách theo dữ liệu, pipeline consumer chờ tín hiệu rồi đọc dataset đã được công bố. Với cách theo task, provider gọi một task của consumer; cách này hợp với một hành động downstream như gửi thông báo, kể cả khi consumer không đọc dataset provider vừa ghi.

**Ví dụ theo dữ liệu trong Airflow.** Example 6-4 dùng `FileSensor` để đợi file đầu vào. Sensor có thể xác nhận đường dẫn khớp đã xuất hiện, nhưng điều đó chưa chứng minh file đã ghi xong, partition đã đóng hay nội dung hợp lệ. Với một thư mục, `FileSensor` hiện hành có thể thỏa điều kiện khi tìm thấy file; vì vậy, readiness nên dựa vào manifest hoặc marker được công bố sau cùng, kèm batch/version và quy tắc kiểm tra mà consumer cần. Đường dẫn cố định có thể bị ghi đè, còn marker cũ có thể trỏ consumer tới phiên bản không mong muốn.

Airflow hiện đại còn có lịch chạy theo **Asset**: task producer khai báo asset đầu ra; khi task hoàn thành thành công, Airflow ghi nhận sự kiện và có thể lên lịch DAG consumer. Nếu consumer cần nhiều asset, lịch mặc định đợi mỗi asset được cập nhật ít nhất một lần kể từ lần chạy consumer trước. Sự kiện này vẫn là tín hiệu điều phối: Airflow không đọc byte của file để chứng minh dữ liệu đủ. Contract vẫn phải xác định batch/version nào đã hoàn tất và cách consumer tìm đúng dữ liệu. Tên `Dataset` trong tài liệu Airflow cũ được đổi thành `Asset` ở Airflow 3.

**Ví dụ theo task trong Airflow.** Example 6-5 ghép `ExternalTaskMarker` ở DAG provider với `ExternalTaskSensor` ở DAG consumer. Sensor đợi một DAG/task cụ thể cho logical date tương ứng; mặc định nó chờ trạng thái thành công. Ta có thể cấu hình trạng thái lỗi hoặc bỏ qua để sensor xử lý ngay, còn nếu không khai báo trạng thái lỗi thì việc provider lỗi có thể khiến consumer tiếp tục đợi tới timeout. Cách này tạo phụ thuộc rõ vào tên DAG/task và cách hai lịch ánh xạ logical date.

Sách mô tả marker như một cách tự động hóa backfill. Cần hiểu đúng phạm vi API hiện hành: `ExternalTaskMarker` cho phép Airflow lần theo phụ thuộc để xóa các task downstream khi người vận hành chọn **Recursive** lúc clear task. Marker không tự sửa dữ liệu, tự khởi chạy backfill hay bảo đảm hai DAG có cùng logic thời gian. Đây là hỗ trợ điều phối việc chạy lại; contract dữ liệu và cách ánh xạ logical date vẫn phải được thiết kế riêng.

Một marker dữ liệu tốt nói rõ dataset, partition, batch/version, trạng thái ghi hoàn tất và những đối tượng consumer được phép đọc. Nếu producer tạo marker trước khi ghi xong, consumer có thể làm đúng lịch nhưng vẫn đọc dữ liệu dở dang. Nếu producer ghi đè cùng một đường dẫn, marker cũ có thể khiến consumer nhầm phiên bản. Ngược lại, task trigger gắn consumer với cấu trúc provider: đổi hoặc xóa task đích có thể làm lời gọi hỏng. Hai pipeline vì thế vẫn cần hợp đồng input/output và thông báo thay đổi breaking, dù được nối bằng dữ liệu hay task.

Hai pipeline lý tưởng có tần suất tương thích. Nếu lịch khác nhau, provider có thể phải bỏ trigger ở một số lần chạy; hoặc consumer theo lịch provider nhưng chỉ xử lý khi đúng điều kiện dữ liệu. Cả hai cách thêm nhánh điều kiện và khiến backfill, vận hành phức tạp hơn. Kết nối sensor giữa các nhóm cũng có thể bị chính sách bảo mật chặn. Trong trường hợp đó, thêm một sensor không thay thế được quyền truy cập, đầu mối sở hữu hay quy trình thông báo.

Data lineage giúp nhìn thấy pipeline nào tạo và sử dụng dataset nào. Lineage hỗ trợ phân tích ảnh hưởng thay đổi và điều tra nguồn dữ liệu; bản thân đồ thị lineage không đợi task, xác nhận readiness hay điều phối lần chạy. Nó bổ sung góc nhìn dữ liệu cho orchestration graph, chứ không thay thế dependency và readiness contract.

## 7. Fan-in: nhiều nhánh cần hội tụ

**Fan-in** xuất hiện khi một bước downstream cần kết quả từ nhiều nhánh upstream. Ví dụ, báo cáo ngày cần các partial aggregate của từng giờ. Ta có thể chạy 24 nhánh riêng rồi tạo bảng ngày sau khi chúng hội tụ.

Tách nhánh giúp mỗi nhánh xử lý lượng nhỏ hơn và giới hạn việc phải chạy lại. Nhưng ta phải trả lời điều kiện hội tụ: cần mọi nhánh thành công, hay chấp nhận một phần? Hai chính sách này có ý nghĩa nghiệp vụ khác nhau, nên không nên để mặc định công cụ quyết định thay ta.

Ở tầng processing, “hội tụ” còn có nghĩa ghép dữ liệu. `UNION` xếp các hàng từ nhiều dataset cùng cấu trúc thành nhiều dòng hơn; `JOIN` nối các hàng theo khóa và thêm cột. `UNION` thường là ghép theo chiều dọc, `JOIN` theo chiều ngang. Kết quả thực tế phụ thuộc schema, khóa, quan hệ cardinality và loại join; join nhiều-nhiều có thể làm số hàng tăng chứ không mặc định ít hàng hơn. Với `UNION` theo vị trí cột, hai bảng có cột cùng kiểu nhưng khác ý nghĩa có thể bị ghép sai. Hãy dùng phép ghép theo tên nếu engine hỗ trợ và xác minh schema đầu vào.

## 8. Aligned Fan-In: chỉ chạy tiếp khi mọi nhánh đạt điều kiện

**Aligned Fan-In** chỉ cho task hội tụ chạy khi mọi nhánh upstream trực tiếp đã thành công. Figure 6-3 minh họa 24 nhánh theo giờ: mỗi readiness marker mở đường cho một partial aggregate; task cuối chờ đủ 24 kết quả rồi tạo aggregate ngày. Đồ thị orchestration quyết định lúc nào task cuối được phép bắt đầu; bước processing bên trong vẫn phải đọc và ghép đúng 24 phần dữ liệu.

Trong Example 6-6, sách khai báo mẫu task trong một vòng lặp để Airflow tạo một nhánh cho mỗi giờ, nối từng nhánh với bước `clear_context` chung. Nếu danh sách task đã cố định, có thể nối cả nhóm task cùng cấp với task tổng hợp; cách khai báo tường minh hơn nhưng dài hơn. Đoạn code trong PDF bị cắt nên ta giữ lại cấu trúc phụ thuộc, không đoán phần code bị thiếu.

Aligned Fan-In cũng có thể nằm ở tầng processing. Ví dụ, `UNION` ghép các tập dữ liệu cùng cấu trúc theo chiều hàng để một phép biến đổi tiếp theo xử lý chúng. Nhưng `UNION` theo vị trí cột có thể ghép sai ý nghĩa nếu hai đầu vào sắp cột khác nhau. Spark có `unionByName` để ghép theo tên cột; với SQL hoặc engine khác, cần kiểm tra schema và thứ tự cột thay vì giả định chúng khớp.

Giả sử giờ 01–23 đã xử lý xong nhưng giờ 24 lỗi. Task tổng hợp chưa được phép chạy. Sau khi sửa lỗi, ta có thể chạy lại riêng giờ 24 nếu các nhánh trước vẫn hợp lệ; khi giờ đó thành công, bước cuối mới đủ điều kiện. Các job nhỏ giúp phát hiện lỗi sớm và không phải tính lại 23 giờ tốt chỉ vì giờ cuối thất bại.

Đổi lại, task cuối phải chờ nhánh chậm nhất. Tách quá nhiều thao tác thành task nhỏ còn làm scheduler tốn công tạo, theo dõi và phối hợp; đồ thị dài cũng khó đọc. Không có một độ hạt đúng cho mọi pipeline. Hãy chọn ranh giới theo đơn vị cần retry/backfill, tính nguyên tử của thao tác, chi phí chạy lại, thời gian chờ và khả năng vận hành. Chạy 24 nhánh đồng thời có thể tạo đỉnh tải; giới hạn concurrency hoặc xử lý từng giờ rồi tổng hợp cuối ngày là các lựa chọn khác, đổi tải đồng thời lấy thêm điều phối hoặc thời gian chờ.

## 9. Unaligned Fan-In: cho phép kết quả một phần hoặc xử lý lỗi

Aligned Fan-In có thể gây thêm độ trễ, và có thể không phù hợp nếu nghiệp vụ cho phép báo cáo tạm khi thiếu một vài giờ. **Unaligned Fan-In** nới điều kiện hội tụ để task downstream chạy theo một trạng thái khác ngoài “mọi upstream thành công”. Đây là thay đổi về điều phối; nó không tự quyết định dữ liệu một phần có đủ tốt để công bố.

Example 6-9 giữ nguyên các nhánh theo giờ của Aligned Fan-In nhưng đổi trigger của task tổng hợp thành `ALL_DONE`. Điều đó có nghĩa task đợi mọi upstream kết thúc, bất kể thành công hay lỗi. Ví dụ này cho thấy một điều kiện đơn giản có thể mở luồng tạo kết quả partial, nhưng điều kiện lại nằm trong code nên không hiện rõ khi chỉ nhìn đồ thị. Example 6-10 thêm cột `is_approximate`: bảng được đánh dấu nếu số giờ đã xử lý khác 24. Đây là metadata cho biết đầu vào thiếu theo tiêu chí của ví dụ; nó không chứng minh mọi giờ có trọng số ngang nhau hay kết quả đáp ứng mọi mục đích nghiệp vụ.

Trước khi chọn trigger, hãy viết rõ các trường hợp cần xử lý. Nếu một vài nhánh thành công và phần thiếu được chấp nhận, downstream có thể tạo bản tạm. Nếu tất cả nhánh đều lỗi, hệ thống có thể chạy đường xử lý lỗi/fallback thay vì phép tổng hợp. Trong Airflow 3.3, `all_done` đợi mọi upstream kết thúc bất kể kết quả; nó không có nghĩa “có ít nhất một nhánh thành công” hay “dữ liệu đủ dùng”. Rule `all_done_min_one_success` yêu cầu các upstream không bị skip đều kết thúc và ít nhất một nhánh thành công; `one_failed` có thể kích hoạt ngay khi có lỗi mà không đợi các nhánh còn lại. Chọn rule theo outcome cần xử lý, rồi tự kiểm tra completeness trước khi tạo hoặc publish dữ liệu.

Sách cũng minh họa cách biểu diễn outcome tường minh bằng AWS Step Functions. Một hàm phát hiện partition trả về danh sách cần xử lý; một `Map` chạy processor cho từng phần tử và thu kết quả boolean; hàm cuối xem các kết quả, gắn `is_partial` nếu có nhánh xử lý thất bại. Cách này làm rõ bước kiểm tra các kết quả con, nhưng cờ boolean vẫn cần gắn với partition, batch và lý do lỗi nếu ta muốn retry đúng phần và giải thích dữ liệu cho consumer. Workflow đầy đủ không có trong các trang được đọc nên không dựng lại.

Figure 6-4 cho thấy vấn đề của hai task downstream cùng nối với các nhánh giờ: một task tạo aggregate đầy đủ, task kia tạo partial aggregate. Nếu trigger condition chỉ nằm trong code, người đọc không biết đường nào chạy. Hãy đặt tên outcome, vẽ riêng hoặc chú thích điều kiện trên từng đường. Airflow có `on_failure_callback` để phản ứng khi trạng thái task/DAG đổi; Step Functions `Catch` có thể chuyển lỗi sang state fallback. Những cơ chế này giúp xử lý trạng thái lỗi nhưng không định nghĩa dữ liệu consumer được phép nhận.

Nếu tạo dataset từ một phần upstream, hãy công bố trạng thái completeness cùng dữ liệu. Ví dụ, 12 trong 24 giờ tương ứng 50% số nhánh; 6 trong 24 là 25%. Tỷ lệ này đo độ phủ theo số giờ, không chứng minh giá trị nghiệp vụ bị thiếu theo đúng tỷ lệ đó. Có thể ghi completeness vào bảng companion, metadata object storage, cột như `is_partial`/`is_approximate`, hoặc thông báo consumer. Khi giờ thiếu tới, publish revision mới và quy định cách consumer thay bản tạm.

Nếu consumer không được thấy dữ liệu thiếu, giữ kết quả ở staging nội bộ cho đến khi đạt 100% hoặc ngưỡng đã thống nhất. Đừng để bảng có vẻ hoàn chỉnh trong khi phần thiếu chỉ được ghi trong log scheduler. Nếu chấp nhận bản tạm, contract cần nói rõ cách tính completeness, điều kiện publish, revision tiếp theo và việc consumer có phải đọc lại hay không.

## 10. Parallel Split: một đầu vào, nhiều nhánh độc lập

**Parallel Split** dùng một task/đầu vào chung làm tiền đề cho ít nhất hai nhánh downstream độc lập. Trong ví dụ của sách, nhóm thay một framework C# cũ bằng thư viện Python mới nhưng phải giữ pipeline cũ đến khi consumer chuyển đổi. Cùng kết quả xử lý vì thế được ghi tới hai nơi để consumer cũ và mới cùng hoạt động trong giai đoạn migration.

Example 6-12 thể hiện hình dạng này ở Airflow: một `FileSensor` chung chờ input; vòng lặp tạo hai nhánh, một cho Delta và một cho CSV; mỗi nhánh trigger job xử lý rồi chờ job hoàn thành. Không có task hội tụ chung ở cuối—điểm chung duy nhất nằm trước lúc tách. Code trong PDF bị cắt nên ta giữ topology này, không dựng lại phần thiếu.

Ở tầng processing, hai output thường dùng cùng một dataset đầu vào. Đọc lại và tính lại input cho mỗi output có thể phí I/O và compute. Sách dùng Spark `persist()` để giữ dataset dùng nhiều lần và nêu lựa chọn storage level chỉ trong memory hoặc memory kết hợp disk. Cần hiểu đúng thời điểm: `persist()` đặt storage level; Spark vẫn lazy và tính dataset khi một action chạy. Nếu cần chia sẻ giữa job hoặc cần checkpoint sống qua vòng đời ứng dụng, hãy ghi intermediate vào storage bền thay vì chỉ dựa vào cache.

Khi retry, cùng một batch có thể bị append hai lần. Ví dụ Delta Lake trong sách dùng `txnAppId` để nhận diện ứng dụng/luồng ghi và `txnVersion` tăng dần để nhận diện batch. Khi một lần ghi được thử lại với cùng cặp định danh và cùng dữ liệu, Delta nhận ra giao dịch trùng và bỏ qua lần ghi lặp. Mỗi batch mới cần version mới; nếu tái sử dụng cặp cũ cho nội dung đã đổi, lần ghi mới có thể bị coi là trùng và bị bỏ qua. Cơ chế này bảo vệ giao dịch ghi vào Delta table, không tự bảo vệ mọi side effect hay phối hợp nguyên tử giữa nhiều sink. Nếu sink không có cơ chế tương đương, dùng pattern idempotency phù hợp với sink đó.

Các nhánh không được làm hỏng state chung của nhau. Shared variable chỉ nên đọc, hoặc thay đổi theo cách tương thích khi có nhiều writer. Nếu hai nhánh cùng ghi một partition/bảng mà không có quyền sở hữu rõ, kết quả có thể phụ thuộc thứ tự thực thi. Tách song song cũng cần tài nguyên: phải có capacity phù hợp hoặc autoscaling nếu thời gian chạy quan trọng.

Figure 6-5 hoàn tất ở trang kế: một intermediate dataset generator tách từ pipeline trước đó thành hai job—một CPU-bound, một memory-bound. Nếu downstream jobs có nhu cầu compute khác nhau, ép chúng dùng cùng cấu hình phần cứng có thể lãng phí hoặc không đáp ứng job nặng hơn. Tạo intermediate rồi chạy từng nhánh trên loại compute phù hợp tốn thêm lưu trữ và I/O, nhưng cho phép tối ưu độc lập.

Trong pipeline phụ thuộc thời gian, lần chạy kế tiếp có thể phải chờ cả hai nhánh hiện tại. Nhánh chậm nhất sẽ giữ cả pipeline lại; lỗi ở nhánh có thể chặn các lần tiếp theo. Nếu một nhánh chậm cần lịch hoặc độ tin cậy riêng, có thể chuyển nó thành pipeline độc lập rồi nối qua dependency theo dataset hoặc task như Isolated Sequencer. Nhánh nhanh khi đó ít bị giữ lại hơn, đổi lại cần contract dữ liệu và cách phối hợp rõ ràng.

## 11. Exclusive Choice: chọn đúng một nhánh theo điều kiện

**Exclusive Choice** bắt đầu từ một điểm chung nhưng chỉ chạy một nhánh downstream theo điều kiện. Trong ví dụ của sách, pipeline mới bắt đầu áp dụng từ ngày 1/1/2024; khi backfill ngày cũ, phải chạy phiên bản trước. Ta muốn giữ một lịch sử pipeline liên tục thay vì tạo pipeline mới chỉ để tách phiên bản.

Trước khi viết nhánh, hãy nói rõ điều kiện lấy dữ liệu nào làm căn cứ: ngày nghiệp vụ trong manifest, schema đầu vào hay tham số như `output_type`. Vị trí đặt điều kiện phụ thuộc vào thứ nó chọn. Nếu điều kiện quyết định job, tài nguyên hoặc sink nào phải chạy, đặt router ở tầng orchestration để đồ thị cho thấy nhánh nào được chọn. Nếu chỉ chọn cách ghi dữ liệu bên trong cùng một job, có thể truyền tham số vào processing job và xử lý lựa chọn ở đó.

Figure 6-6 minh họa một Readiness Marker, sau đó là kiểm tra ngày nghiệp vụ rồi rẽ sang job cho phiên bản mới hoặc phiên bản trước. Trong ví dụ Airflow, router trả về task ID của nhánh cần chạy; nhánh còn lại bị bỏ qua. Azure Data Factory cũng có If Condition để chọn các activity theo điều kiện. Cách biểu diễn này hợp lý khi hai phiên bản có bước chạy, tài nguyên hoặc nơi ghi khác nhau, vì người trực có thể lần theo kết quả ngay trên đồ thị.

Điều kiện chọn phiên bản phải gắn với dữ liệu đang xử lý. Nếu một batch có `business_date = 2023-12-31` được chạy lại hôm nay, nó vẫn phải theo phiên bản áp dụng cho ngày 31/12, chứ không theo ngày hiện tại của máy chạy. Ví dụ trong sách dùng `execution_date` của Airflow đời cũ; với Airflow hiện hành, `data_interval_start` và `data_interval_end` mô tả khoảng dữ liệu của một lần chạy theo lịch. Với lần chạy thủ công, đừng mặc định ngày được nhập luôn bằng data interval; nếu nghiệp vụ có ngày riêng, hãy truyền rõ ngày đó trong manifest hoặc tham số batch.

Không phải điều kiện nào cũng cần tạo thêm nhánh trong đồ thị. Sách cũng cho một job PySpark nhận tham số `output_type` để chọn Delta hoặc CSV. Một factory có thể cung cấp writer phù hợp cho cùng luồng xử lý; như vậy, ta không phải nhân đôi cả pipeline chỉ vì định dạng đầu ra khác nhau. Nếu mỗi phương thức trong factory lặp lại cùng một loạt `if/else`, lựa chọn bị rải khắp nơi. Có thể để factory trả về các writer riêng dùng chung một giao diện, để mỗi writer giữ phần khác biệt của mình.

Nguồn của điều kiện cũng quyết định chi phí. Nếu chỉ cần biết schema có ít nhất ba cột hay không, ta thường có thể kiểm tra metadata rồi chọn vị trí ghi mà không quét toàn bộ giá trị trong dataset. Nếu điều kiện buộc phải đọc các hàng dữ liệu, thời gian job sẽ tăng. Khi không thể thay bằng metadata, hãy tránh đọc cùng dữ liệu nhiều lần và xem có thể xử lý tăng dần thay vì quét lại toàn bộ mỗi lần không. Ví dụ code trong sách cho các nhánh này bị cắt theo chiều ngang trong PDF, nên ở đây chỉ giải thích luồng quyết định, không dựng lại phần code bị khuất.

Mỗi branch bổ sung một outcome cần vận hành và backfill. Có thể đặt nhiều nhánh trong một pipeline nếu chúng dùng chung lịch và vòng đời; nếu các phiên bản có lịch, quyền sở hữu hoặc thời hạn hiệu lực riêng, tách pipeline theo `start_date`/`end_date` có thể dễ đọc hơn. Khi ấy, ta giảm số nhánh trong mỗi đồ thị nhưng phải quản lý thêm hợp đồng và phối hợp giữa các pipeline. Không có ngưỡng cố định cho số nhánh: hãy thử giải thích luồng cho một đồng nghiệp mới. Nếu họ không thể nói ngắn gọn điều kiện chọn nhánh nào, hoặc phải đọc sâu code mới biết dữ liệu được ghi đi đâu, cấu trúc đang che mất quyết định quan trọng.

## 12. Single Runner: chỉ cho phép một lần chạy cùng lúc

**Single Runner** giới hạn một pipeline tối đa một execution đang hoạt động. Cách này cần thiết khi lần chạy hiện tại phụ thuộc vào state do lần trước cập nhật, ví dụ xử lý tuần tự các delta hoặc tiến cursor qua một log.

Nếu orchestrator không có giới hạn concurrency tích hợp, ta có thể dùng **Readiness Marker** để chờ lần chạy trước kết thúc rồi mới xử lý dữ liệu. Marker là cổng cho bước sau; nó không nhất thiết ngăn scheduler nhận trigger mới. Nhiều lần chạy có thể chờ thành một hàng, nên “mỗi lúc chỉ xử lý một run” không đồng nghĩa “không có backlog”. Cần xác định thêm điều gì xảy ra khi run đứng lâu hoặc thất bại: các run đang chờ dừng lại, tiếp tục sau khi sửa lỗi hay bị bỏ qua?

Trong Airflow, hai cấu hình giải quyết hai câu hỏi khác nhau:

| Cấu hình | Giới hạn điều gì? | Nếu lần trước lỗi thì sao? |
| --- | --- | --- |
| `max_active_runs=1` | Số DAG run được hoạt động đồng thời. | Bản thân giới hạn này không nói task nào phải phụ thuộc task nào ở run trước. |
| `depends_on_past=True` | Một task instance phải thỏa điều kiện phụ thuộc vào instance của chính task đó ở run trước. | Nếu instance trước thất bại, instance kế tiếp không thể vượt qua phụ thuộc cho đến khi trạng thái trước được xử lý. |

Airflow mô tả đây là các cơ chế riêng. FAQ hiện hành liệt kê `success` hoặc `skipped` là trạng thái trước có thể thỏa điều kiện; phần DAG mô tả ngắn gọn là task trước đã thành công. Hãy xác minh hành vi theo phiên bản và trạng thái task thực tế. Dù chọn cơ chế nào, một cờ không thay thế cờ còn lại. Nếu chỉ một bước cần thứ tự, ta có thể đặt phụ thuộc ở bước đó thay vì buộc mọi phần của pipeline chạy nối đuôi.

Giới hạn tuần tự có thể làm dữ liệu ngày càng cũ nếu thời gian xử lý vượt quá khoảng cách giữa các lần đến. Giả sử lịch chạy mỗi giờ nhưng mỗi run mất 90 phút:

| Lịch của run | Bắt đầu xử lý | Kết thúc |
| --- | --- | --- |
| 09:00 | 09:00 | 10:30 |
| 10:00 | 10:30 | 12:00 |
| 11:00 | 12:00 | 13:30 |

Trong ví dụ này, mỗi giờ có thêm một run mới nhưng hệ thống chỉ hoàn tất được hai phần ba run mỗi giờ. Hàng đợi dài thêm khoảng 30 phút sau mỗi giờ, nếu scheduler giữ nguyên mọi lần chạy. Người dùng dữ liệu và các pipeline downstream đều nhận kết quả muộn hơn. Có thể cải thiện bằng cách cấp thêm compute hoặc giảm thời gian xử lý; trước khi tăng concurrency, vẫn phải kiểm tra dữ liệu có thật sự độc lập hay không.

Backfill cũng chậm vì các khoảng thời gian phải đi lần lượt khi state của khoảng sau phụ thuộc khoảng trước. Nếu thay đổi cấu hình chỉ đổi nơi lưu một dataset đã được tạo, ta có thể nạp lại dataset đó vào đích mới mà không chạy lại toàn bộ phép biến đổi. Điều này chỉ đúng khi dataset trung gian còn sẵn, đúng phiên bản và cấu hình mới không làm thay đổi kết quả xử lý; nếu thay đổi ảnh hưởng logic tạo dữ liệu, phải tính lại phần tương ứng.

Giới hạn concurrency có thể được đặt ở các lớp khác nhau. Trong ví dụ Airflow, `max_active_runs` áp dụng cho các lần chạy DAG; `depends_on_past` áp dụng cho từng task. Amazon EMR có `StepConcurrencyLevel` cho các step trên một cluster, nhưng số step được cấu hình không bảo đảm tất cả đều chạy song song: tài nguyên node hoặc cấu hình YARN có thể hạ mức song song thực tế. Các step đang chạy cũng có thể hoàn tất theo thứ tự khác thứ tự được gửi.

Azure Data Factory đặt concurrency cho cả pipeline. Sách mô tả các lần chạy mới được đưa vào hàng đợi tối đa 100 rồi có thể gặp `429` khi hàng đầy. Hãy xem đây là chi tiết theo thời điểm sách được viết, không phải giới hạn cố định cho mọi cấu hình hay phiên bản hiện nay. Tài liệu Microsoft hiện tại xác nhận run có thể ở trạng thái `Queued` khi chạm concurrency limit và khuyên kiểm tra những run cũ còn đang hoạt động. ADF cũng có phụ thuộc giữa các tumbling-window trigger; đó không phải cùng một cấu hình với `depends_on_past` cho một task của Airflow.

## 13. Concurrent Runner: chạy song song khi các lần chạy độc lập

**Concurrent Runner** nâng giới hạn concurrency lên lớn hơn một. Nó phù hợp khi các execution không phụ thuộc kết quả của nhau, chẳng hạn nạp các dataset độc lập hoặc chạy backfill cho các partition không chồng lấn.

“Partition không chồng lấn” là điều kiện hữu ích nhưng chưa đủ. Trước khi tăng concurrency, hãy kiểm tra mỗi run có đọc state của run khác không, có ghi cùng bảng điều khiển, cursor hoặc manifest không, và retry có thể tạo lại cùng side effect không. Ví dụ 6-22 của sách đặt `max_active_runs=5` cho DAG nạp thiết bị và để `depends_on_past=False`, vì các lần nạp độc lập không cần chờ cùng task ở run trước. Đoạn code trong PDF bị cắt nên ta giữ lại ý nghĩa của hai thiết lập, không dựng lại phần còn thiếu. Nếu chỉ vài task phụ thuộc tuần tự, ta có thể giới hạn chúng riêng; DAG vẫn có thể nhận nhiều run nhưng những task cụ thể sẽ chờ nhau.

Concurrency làm tăng thông lượng khi có đủ năng lực xử lý, nhưng cũng có thể khiến nhiều nhóm cùng tranh tài nguyên. Trong môi trường nhiều tenant, các đợt backfill đồng thời có thể chiếm scheduler hoặc compute và làm workload khác đói tài nguyên. Dùng workload management, queue, pool hoặc quota để chia sức chứa theo nhóm; trên EMR, cấu hình YARN cũng có thể giới hạn số ứng dụng chạy song song dù cluster cho phép nhiều step hơn.

Số concurrency lớn mà dịch vụ orchestration cho phép không đồng nghĩa với sức chứa an toàn của toàn hệ thống. AWS Step Functions Distributed Map có thể chạy tới 10.000 child workflow executions trong một Map Run khi không đặt giới hạn thấp hơn. Tài liệu AWS vẫn khuyên đặt `MaxConcurrency` theo khả năng của dịch vụ downstream, chẳng hạn Lambda, và theo quota của tài khoản/Region. Nếu đích chỉ chịu được 200 request đồng thời, đặt 10.000 có thể biến scheduler nhanh thành một đợt quá tải ở đích.

Shared state có thể làm sai kết quả ngay cả khi từng batch đầu vào khác nhau. Hãy xét Dynamic Late Data Integrator: hai run cùng đọc trạng thái “đã backfill đến ngày 10” rồi cùng quyết định xử lý ngày 11. Nếu cập nhật trạng thái và phát lệnh backfill không được đồng bộ, hệ thống có thể phát yêu cầu trùng; với một thứ tự đọc/cập nhật khác, một ngày có thể bị đánh dấu đã xử lý trước khi dữ liệu tương ứng được đưa vào. Trước khi chạy song song, hãy xác định ai sở hữu state, cách ghi nhận tiến độ, và dùng khóa, fencing token, compare-and-swap hoặc một giao thức idempotent phù hợp để các run không ghi đè nhau.

## 14. Retry một nhánh hay chạy lại cả pipeline?

Dependency graph cho biết phần downstream nào bị ảnh hưởng khi một task lỗi, nhưng nó không tự chọn đơn vị retry đúng. Ta cần xét:

1. Input của nhánh lỗi còn bất biến và có version xác định không?
2. Output của nhánh đã được ghi một phần chưa, và retry có thể ghi trùng không?
3. Các nhánh khác có side effect phụ thuộc thứ tự hoặc state chung không?
4. Bước hội tụ có thể chạy lại an toàn khi một nhánh được thay thế không?
5. Có task nào cần commit cùng nhánh lỗi để giữ invariant không?

Nếu input ổn định, output idempotent theo `batch_id`, và nhánh không dùng shared mutable state, thường có thể retry đúng nhánh lỗi rồi chạy lại điểm hội tụ. Nếu nhánh A đã publish bảng dùng chung mà nhánh B dựa vào snapshot đó, hoặc state không cho phép replay riêng, phải phục hồi từ boundary lớn hơn. “Retry toàn DAG” không an toàn hơn theo mặc định; “retry task” cũng không an toàn hơn nếu task có side effect không idempotent.

## 15. Ví dụ chính: ba nguồn và một bảng doanh thu ngày

Giả sử batch `sales-2026-11-01` cần đúng ba nguồn: `orders`, `payments` và `refunds`. Mỗi nguồn có một producer riêng. Consumer chỉ được thấy bảng tổng hợp khi output cho cùng business date đã qua bước kiểm tra. Ta dùng khóa batch ổn định và ghi kết quả vào vùng staging theo nguồn.

Luồng có dạng:

```text
orders ready   → process orders   ┐
payments ready → process payments ├→ validate all inputs → publish daily sales
refunds ready  → process refunds  ┘
```

Readiness contract yêu cầu producer công bố manifest chứa `batch_id`, business date, phiên bản/schema và danh sách object hoàn chỉnh. Consumer xác nhận manifest khớp batch, tất cả object đã đóng ghi, rồi mới bắt đầu load. Chỉ thấy file đầu tiên trong thư mục không đủ, vì producer có thể vẫn đang ghi các file còn lại.

Với **Aligned Fan-In**, nếu orders và payments thành công nhưng refunds lỗi, `validate all inputs` và `publish` chưa chạy. Ta sửa nguồn hoặc lỗi xử lý rồi retry nhánh refunds cho đúng batch. Vì output staging được ghi thay thế theo `batch_id` và `source_name`, retry không thêm một bản refund thứ hai. Khi refunds thành công, bước validate kiểm tra đủ ba manifest, schema và số lượng/điều kiện nghiệp vụ; sau đó publish một revision mới của bảng ngày. Nếu storage hỗ trợ atomic pointer/view switch, consumer thấy revision cũ hoặc mới. Nếu không, cần một giao thức publish khác để consumer không đọc staging dở dang.

Nếu nghiệp vụ cho phép báo cáo tạm, **Unaligned Fan-In** có thể publish khi ít nhất hai nguồn thành công. Manifest bảng phải ghi rõ `is_partial = true`, `available_sources = [orders, payments]`, `expected_sources = 3` và revision. Báo cáo tài chính không được phép coi revision này là cuối cùng. Khi refunds đến, pipeline tạo revision mới đủ ba nguồn và thông báo consumer rằng bản mới thay thế bản tạm. Đây là hai hợp đồng khác nhau; chỉ bật trigger permissive mà không sửa cách consumer hiểu output sẽ tạo dữ liệu sai về mặt nghiệp vụ.

## 16. Thay một điều kiện làm đổi chính sách hội tụ

Giả sử ban đầu chỉ bộ phận vận hành dùng báo cáo và chấp nhận thiếu nguồn tối đa một giờ. Ta có thể phát hành bản tạm, gắn completeness và cập nhật khi nguồn cuối đến. Nếu người nhận đổi thành bộ phận kế toán cần số liệu chốt, cùng tình huống 2/3 nguồn không còn đủ điều kiện publish. Ta chuyển sang aligned gate hoặc dùng ngưỡng nghiêm hơn, giữ staging riêng cho đến khi đủ ba nguồn.

Phần xử lý ba nhánh vẫn có thể giữ nguyên; điều đổi là contract tại điểm hội tụ và quyền nhìn thấy output. Đây là lý do nên tách “xử lý từng nguồn” khỏi “publish kết quả chung”. Nhờ vậy, thay đổi về chính sách đầy đủ dữ liệu không buộc phải viết lại logic đọc và biến đổi từng nguồn.

## 17. Quan sát đồ thị và lineage trả lời hai câu hỏi khác nhau

Đồ thị orchestration trả lời: task nào đã chạy, task nào đang chờ, điều kiện nào làm task tiếp theo được kích hoạt, và retry nào đã xảy ra? Data lineage trả lời: job nào đọc dataset nào và tạo ra dataset nào? Khi job chạy thành công nhưng consumer nhận sai bảng, chỉ xem DAG graph có thể không đủ; cần lần theo phiên bản đầu vào/đầu ra.

Lineage cũng có giới hạn. Nó chỉ hiển thị những quan hệ được công cụ thu thập hoặc khai báo. Nếu một task đọc bảng qua dynamic SQL mà không ghi nhận input thật, sơ đồ có thể thiếu cạnh. Hãy kết hợp graph, logs, run ID, manifest và metadata của dataset. Một sơ đồ đẹp không thay cho việc kiểm tra output thực tế.

## 18. Chọn pattern theo điều kiện đang cần

| Nhu cầu | Pattern thường phù hợp | Câu hỏi phải trả lời |
| --- | --- | --- |
| Chia một job lớn thành bước có thể retry riêng | Local Sequencer | Ranh giới nào tiết kiệm recompute mà không phá transaction? |
| Nối pipeline/nhóm độc lập | Isolated Sequencer | Trigger theo dataset hay task; ai sở hữu hợp đồng? |
| Chờ tất cả nhánh thành công | Aligned Fan-In | Nhánh chậm/lỗi được xử lý thế nào? |
| Cho phép dữ liệu một phần hoặc nhánh lỗi | Unaligned Fan-In | Consumer biết completeness và revision bằng cách nào? |
| Một kết quả cấp nhiều consumer/định dạng | Parallel Split | Tính toán chung, tài nguyên, state và retry có an toàn không? |
| Chọn một phiên bản xử lý | Exclusive Choice | Điều kiện dựa trên ngày dữ liệu hay đồng hồ chạy? |
| Các lần chạy phụ thuộc state tuần tự | Single Runner | Có cần chờ run trước hay chỉ task cụ thể? |
| Các lần chạy độc lập | Concurrent Runner | Tài nguyên và vùng ghi có thể bị tranh chấp không? |

Đây là các hình dạng để lập luận, không phải danh sách pattern cần dùng cho mọi pipeline. Một luồng tốt có thể chỉ cần vài task. Thêm một nhánh chỉ hợp lý khi nó làm rõ một phụ thuộc, cải thiện phục hồi hoặc tách tài nguyên/ownership có thật.

## 19. Tự kiểm tra: nguồn nào cần retry?

Ba nguồn orders, payments và refunds đã qua readiness. Orders và refunds xử lý thành công; payments thất bại trước khi publish. Output staging được ghi theo khóa `(batch_id, source_name)` bằng thao tác thay thế idempotent. Ba nhánh không dùng chung state; bước publish chỉ đọc staging sau khi validate đủ ba nguồn.

**Có cần chạy lại toàn pipeline không?**

Không nhất thiết. Ta có thể retry payments cho đúng `batch_id`, vì input có version và output của nhánh được thay thế theo khóa ổn định. Sau khi payments thành công, chạy lại validation và publish. Không retry mù bước publish nếu lần trước có thể đã cập nhật một phần trạng thái công khai; trước tiên kiểm tra revision/commit đã tồn tại chưa. Nếu output không idempotent, input đã thay đổi, hoặc nhánh có side effect chung chưa được đồng bộ, cần chọn recovery boundary lớn hơn.

**Điều gì đổi nếu nghiệp vụ chấp nhận bản 2/3 nguồn?**

Ta có thể publish một revision partial, nhưng phải ghi nguồn thiếu, mức hoàn chỉnh và trạng thái revision để consumer lựa chọn. Khi payments được nạp lại, publish revision mới thay cho bản partial. Nếu consumer vẫn coi mọi revision là đầy đủ, pipeline đúng theo scheduler nhưng sai theo contract dữ liệu.

**Khi nào có thể tăng giới hạn concurrency từ 1 lên 5?**

Chỉ khi năm execution không cần đọc kết quả tuần tự của nhau, vùng ghi không đụng nhau hoặc có giao thức điều phối an toàn, retry không nhân đôi side effect, và đích đủ sức nhận tải. “Mỗi run đọc một ngày khác nhau” chưa đủ nếu tất cả vẫn cập nhật cùng một high-watermark hoặc cùng tranh chấp tài nguyên ở database.

## 20. Ghi nhớ

Thiết kế luồng dữ liệu bắt đầu từ phụ thuộc thật của dataset và điều kiện nghiệp vụ, rồi mới chọn task, trigger và concurrency. Local Sequencer đặt ranh giới phục hồi; Isolated Sequencer nối ownership qua hợp đồng; fan-in quyết định cách hội tụ; fan-out tạo các nhánh; runner quy định số lần chạy chồng lấn.

Retry đúng phạm vi đòi hỏi input có thể nhận diện, output an toàn khi chạy lại, và shared state được kiểm soát. Aligned fan-in bảo vệ yêu cầu đủ mọi nhánh; unaligned fan-in chỉ có ý nghĩa khi consumer hiểu rõ dữ liệu một phần. Orchestrator quản lý thứ tự công việc, còn readiness và publication phải được định nghĩa bằng trạng thái dữ liệu có thể kiểm tra.

Nhìn toàn chương, mỗi nhóm pattern trả lời một câu hỏi khác nhau: sequence sắp thứ tự và ranh giới công việc; fan-in quyết định khi nào kết quả nhánh đủ điều kiện hội tụ; fan-out tạo các nhánh chạy đồng thời hoặc chọn đúng một nhánh; runner quyết định các lần chạy của pipeline có được chồng lấn hay không. Ta chọn theo dependency của dữ liệu và state, không theo mong muốn “chạy nhanh hơn” chung chung. Phần kế tiếp của sách chuyển từ cách tổ chức luồng sang bảo vệ dữ liệu; có thể đọc tiếp [Bảo vệ dữ liệu: quyền truy cập, xóa và kết nối an toàn](/vi/notes/messaging/data-security-access-deletion-and-connectivity/).

## Nguồn và phiên bản

- *Data Engineering Design Patterns*, Chương 6, “Data Flow Design Patterns”, PDF tr. 359–424. Bài diễn giải lại Local Sequencer, Isolated Sequencer, Aligned/Unaligned Fan-In, Parallel Split, Exclusive Choice, Single/Concurrent Runner, cùng ví dụ và hệ quả của chúng.
- Ví dụ code trong sách dùng các API orchestration/processing ở thời điểm sách xuất bản. Cách trình bày ở đây giữ lại nguyên lý và không tái dựng các đoạn code bị cắt trong bản PDF. Dependency `>>` của Airflow được đối chiếu với [Airflow 3.3.2: DAGs](https://airflow.apache.org/docs/apache-airflow/stable/concepts/dags.html) và [Airflow 101: setting up dependencies](https://airflow.apache.org/docs/apache-airflow/stable/tutorial/fundamentals.html). Chính sách lỗi của EMR được đối chiếu với [Amazon EMR Step API](https://docs.aws.amazon.com/emr/latest/APIReference/API_Step.html). Các tài liệu này được truy cập 04/11/2026.
- Khái niệm job, run, dataset và cạnh lineage được đối chiếu với tài liệu [OpenLineage: Job Facets](https://openlineage.io/docs/spec/facets/job-facets/) và [Lineage Job Facet](https://openlineage.io/docs/1.53.0/spec/facets/job-facets/lineage/), truy cập 02/11/2026.

- Các chi tiết Airflow hiện hành được đối chiếu với tài liệu chính thức: [Asset-Aware Scheduling — Airflow 3.3.2](https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/asset-scheduling.html), [`FileSensor` — Standard Provider 1.21.0](https://airflow.apache.org/docs/apache-airflow-providers-standard/stable/_api/airflow/providers/standard/sensors/filesystem/index.html), [`ExternalTaskSensor` và `ExternalTaskMarker` — Standard Provider 1.21.0](https://airflow.apache.org/docs/apache-airflow-providers-standard/stable/_api/airflow/providers/standard/sensors/external_task/index.html), và [ví dụ phụ thuộc liên DAG chính thức](https://airflow.apache.org/docs/apache-airflow-providers-standard/stable/_api/airflow/providers/standard/example_dags/example_external_task_marker_dag/index.html), truy cập 04/11/2026. Các trang này được dùng để phân biệt hành vi API hiện hành với cách mô tả trong ví dụ của sách.
- Hành vi trigger và callback hiện hành được đối chiếu với [DAGs và Trigger Rules — Airflow 3.3.2](https://airflow.apache.org/docs/apache-airflow/stable/concepts/dags.html) và [Callbacks — Airflow 3.3.2](https://airflow.apache.org/docs/apache-airflow/stable/administration-and-deployment/logging-monitoring/callbacks.html); `Catch` được đối chiếu với [AWS Step Functions: xử lý lỗi](https://docs.aws.amazon.com/step-functions/latest/dg/concepts-error-handling.html), truy cập 04/11/2026. Các ví dụ vòng lặp, `UNION`, trigger condition, `on_failure_callback` và `Catch` trong sách được giữ ở mức mẫu thiết kế; code bị cắt không được dựng lại.
- Tính lazy và storage level của Spark được đối chiếu với [PySpark 4.3.0 `DataFrame.persist`](https://spark.apache.org/docs/4.3.0/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.persist.html), truy cập 04/11/2026.
- Các chi tiết retry của Delta được đối chiếu với [Delta Lake: Idempotent Writes](https://docs.delta.io/delta-streaming/) và [Delta Lake: Batch Reads and Writes](https://docs.delta.io/delta-batch/), truy cập 04/11/2026. Branching hiện hành được đối chiếu với [DAGs — Airflow 3.3.2](https://airflow.apache.org/docs/apache-airflow/stable/concepts/dags.html) và [If Condition activity — Azure Data Factory](https://learn.microsoft.com/en-us/azure/data-factory/control-flow-if-condition-activity).
- API rẽ nhánh Python hiện hành được đối chiếu với [BranchPythonOperator và `@task.branch` — Airflow Standard Provider](https://airflow.apache.org/docs/apache-airflow-providers-standard/stable/operators/python.html), còn ngữ nghĩa ngày chạy được đối chiếu với [Airflow Templates Reference](https://airflow.apache.org/docs/apache-airflow/stable/templates-ref.html) và [chạy thủ công trong Airflow 3](https://airflow.apache.org/docs/apache-airflow/stable/installation/upgrading_to_airflow3.html). Giới hạn concurrency của Data Factory được đối chiếu với [Pipeline execution and triggers — Azure Data Factory](https://learn.microsoft.com/en-us/azure/data-factory/concepts-pipeline-execution-triggers), truy cập 04/11/2026.
- Phân biệt số DAG run đang hoạt động với phụ thuộc task qua các run được đối chiếu với [Airflow FAQ](https://airflow.apache.org/docs/apache-airflow/stable/faq.html) và [DAGs — Airflow 3.3.2](https://airflow.apache.org/docs/apache-airflow/stable/concepts/dags.html). Hàng đợi run của ADF được đối chiếu với [hướng dẫn xử lý pipeline bị queued](https://learn.microsoft.com/en-us/azure/data-factory/pipeline-trigger-troubleshoot-guide); dependencies giữa các activity trong cùng pipeline được đối chiếu với [Pipelines and activities — Azure Data Factory](https://learn.microsoft.com/en-us/azure/data-factory/concepts-pipelines-activities). Giới hạn step và tài nguyên trên cluster được đối chiếu với [Amazon EMR: chạy nhiều step song song](https://docs.aws.amazon.com/emr/latest/ManagementGuide/emr-concurrent-steps.html). Giới hạn child execution của Distributed Map và khuyến nghị đặt concurrency theo năng lực downstream được đối chiếu với [AWS Step Functions service quotas](https://docs.aws.amazon.com/step-functions/latest/dg/service-quotas.html) và [Distributed Map](https://docs.aws.amazon.com/step-functions/latest/dg/state-map-distributed.html), truy cập 04/11/2026.
- Chú thích cuối chương ở PDF tr.424 làm rõ giả định nguồn bất biến tại tr.365, chỉ tới trang OpenLineage cho lời dẫn ở tr.377, và gợi ý [Refactoring Guru: Design Patterns](https://refactoring.guru/design-patterns) cùng sách *Design Patterns: Elements of Reusable Object-Oriented Software* để đọc thêm về Factory ở tr.411. Phần Factory trong bài chỉ theo ví dụ và giới hạn mà sách trình bày, không khẳng định nó trùng khớp hoàn toàn với một pattern GoF cụ thể.

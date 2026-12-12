---
title: "Idempotency trong ghi và cập nhật dữ liệu"
category: "Messaging"
tags: ["messaging", "data-pipelines", "idempotency", "backfill", "data-lake"]
description: "So sánh overwrite, merge, khóa idempotency, transaction và công bố dataset bất biến; theo dõi một lần backfill từ đầu vào đến dữ liệu người đọc nhìn thấy."
updated: 2026-11-24
translationKey: "messaging/pipeline-idempotency-updates-and-immutable-data"
draft: false
---

Một job đọc dữ liệu bán hàng của ngày 20/5 rồi ghi kết quả vào partition tương ứng. Job hoàn tất việc ghi, nhưng worker mất kết nối trước khi nhận được xác nhận. Bộ điều phối chỉ biết lần chạy thất bại nên thử lại. Nếu lần ghi đầu đã có hiệu lực, lần hai có thể nhân đôi kết quả. Nếu ta xóa partition rồi ghi lại, một thay đổi mới vừa được ghi vào partition ấy cũng có thể biến mất.

Ta cần trả lời hai câu hỏi riêng: chạy lại cùng đầu vào có tạo cùng kết quả không, và người đọc có nhìn thấy một kết quả hoàn chỉnh hay một nửa kết quả? Câu đầu liên quan đến **idempotency**; câu sau liên quan đến **atomicity và publication**. Chương này đi qua bảy cách tổ chức ghi dữ liệu, từ thay thế cả dataset đến xuất bản một phiên bản bất biến. Mỗi cách đặt ranh giới an toàn ở một nơi khác nhau.

Nếu cần phân biệt retry với guarantee của cả pipeline, đọc [Correctness của pipeline và exactly-once](/vi/notes/messaging/stream-delivery-correctness-and-exactly-once/). Trạng thái, checkpoint và việc khôi phục tiến độ được trình bày trong [State store, checkpoint và khôi phục pipeline](/vi/notes/messaging/state-stores-checkpoints-and-recovery/).

## 1. Retry là hành động vận hành; idempotency là thuộc tính của kết quả

Một thao tác là idempotent trong một phạm vi đã nói rõ nếu áp dụng nó một lần hay nhiều lần đều để lại cùng một trạng thái có ý nghĩa. Hàm trị tuyệt đối cho thấy tính chất này: `abs(-1) = 1`, và gọi `abs` thêm lên kết quả vẫn là `1`. Với dữ liệu, câu hỏi tương ứng là: chạy lại cùng một job có đưa vùng output về cùng một kết quả hay tiếp tục cộng thêm tác động? Ví dụ, đặt `status = 'shipped'` cho đơn hàng có thể chạy lại mà vẫn cho cùng trạng thái. Ngược lại, cộng thêm 5 vào tổng doanh thu mỗi lần chạy sẽ tăng tổng sau mỗi retry.

Ta phải nói rõ “cùng trạng thái” là trạng thái nào: một dòng trong bảng, một partition của ngày, toàn bộ bảng đích, hay output mà consumer quan sát được. Ghi đè partition có thể idempotent đối với cùng một snapshot đầu vào nhưng vẫn ghi đè mất dữ liệu mới hơn. Vì vậy idempotency không đồng nghĩa “không có duplicate”, “mọi dữ liệu đều mới nhất”, hoặc “toàn pipeline exactly-once”.

## 2. Vì sao hệ thống cần idempotency

Worker có thể gửi lệnh ghi rồi mất kết nối trước khi nhận phản hồi. Database đã commit hay chưa? Nếu client không biết, nó có hai lựa chọn: không thử lại và có thể mất kết quả, hoặc thử lại và có thể lặp side effect. Đây là kết quả chưa biết, khác với một transaction đã được xác nhận rollback. Nếu dữ liệu lặp có một event ID ổn định, consumer có thể nhận ra hai bản ghi cùng đại diện cho một sự kiện. Nếu không có dấu hiệu nhận diện, consumer không thể biết nên loại bản nào; đây là trường hợp nguy hiểm hơn một duplicate có thể khử.

Idempotency giúp ta có thể retry khi kết quả chưa biết mà không làm output sai thêm, miễn là khóa, phạm vi và quy tắc ghi được thiết kế đúng. Nó không tự đảm bảo input được giao đúng một lần. Nếu hệ thống messaging không hỗ trợ transactional producer, retry vẫn có thể tạo nhiều entry cho cùng một sự kiện; consumer cần đủ thông tin ổn định để nhận diện chúng. Khi đó, ta có thể giữ một hiệu ứng cuối cùng ổn định dù đầu vào đã được giao lặp.

## 3. Chọn đúng phạm vi trước khi chọn kỹ thuật

Giả sử một bảng chứa một năm dữ liệu, được tách thành 52 bảng tuần. Nếu mỗi lần chạy chỉ làm lại một tuần, tuần là đơn vị idempotency tự nhiên. Nếu job xóa cả bảng năm để cập nhật một tuần, phạm vi ghi lớn hơn phạm vi tính toán và có thể làm mất 51 tuần còn lại.

Hãy ghi rõ ba phạm vi: **đầu vào được đọc lại**, **đơn vị dữ liệu được thay thế/cập nhật**, và **đơn vị kết quả được công bố**. Chúng có thể khác nhau. Chẳng hạn job đọc lại một ngày, ghi partition tháng, nhưng chỉ xuất bản bảng sau khi tháng được tái tạo xong. Nhiều lỗi backfill bắt đầu từ việc ba phạm vi này bị coi như một.

## 4. Fast Metadata Cleaner: dùng bảng hoặc partition làm ranh giới chạy lại

Một job hằng ngày xử lý từ 500 GB đến 1,5 TB sự kiện lượt truy cập. Để retry không nhân đôi dữ liệu, cách đầu tiên là xóa các dòng của lần chạy trước bằng `DELETE`, rồi chèn kết quả mới. Cách này chạy ổn trong vài tuần, nhưng khi bảng lớn dần, bước `DELETE` bắt đầu chậm. Trong mô hình file-backed mà sách mô tả, hệ thống phải tìm những dòng cần xóa rồi ghi lại các file chứa chúng. Đây là chi phí đáng kể khi vùng cần làm lại lớn.

Fast Metadata Cleaner giảm phạm vi xóa bằng cách chia dataset thành nhiều bảng vật lý, mỗi bảng đại diện cho một đơn vị có thể nạp lại. Ví dụ, 52 bảng `visits_week_01` đến `visits_week_52` cùng tạo thành dataset lượt truy cập của năm 2024. Một view như `visits_2024` hợp nhất chúng để người đọc truy vấn như một dataset duy nhất. Nhờ vậy, job tuần 12 chỉ cần chuẩn bị lại `visits_week_12`; 51 bảng còn lại không bị ghi lại.

Sách đặt `TRUNCATE TABLE` và `DROP TABLE` vào nhóm thao tác metadata vì chúng tránh cách xóa từng dòng trong mô hình ví dụ. Với `TRUNCATE`, bảng vẫn tồn tại nhưng các dòng bị xóa; với `DROP`, đối tượng bảng bị bỏ rồi phải tạo lại. Đây là cách mô tả pattern, không phải lời hứa rằng mọi database xử lý file hay catalog giống nhau. PostgreSQL 18 là ví dụ cụ thể: `TRUNCATE` xóa mọi dòng mà không quét bảng và thu hồi chỗ trống ngay, nhưng lấy khóa `ACCESS EXCLUSIVE`, chặn các thao tác đồng thời và không có hành vi MVCC giống `DELETE`. Trong PostgreSQL, `DELETE` để lại row version cũ cho đến khi `VACUUM` thu hồi hoặc tái sử dụng chỗ; nó không mặc nhiên viết lại toàn bộ file bảng như mô hình file-backed của ví dụ. Vì vậy, “metadata-based” không đồng nghĩa “không tốn I/O”, “không khóa” hay “xóa file vật lý ngay”.

Hình 4-2 biến ranh giới tuần thành nhánh orchestration. Nó kiểm tra “hôm nay có phải thứ Hai hoặc ngày 1 tháng 1 không?”; đó là ví dụ để nhận ra lúc bắt đầu một đơn vị mới, không phải quy tắc lịch bắt buộc cho mọi pipeline. Ngày thường bỏ qua bước khởi tạo, xử lý dữ liệu trong ngày rồi nạp vào bảng tuần. Khi bắt đầu đơn vị mới, hai cách dọn có thứ tự khác nhau:

| Cách dọn | Các bước ở nhánh khởi tạo | Sau khởi tạo |
| --- | --- | --- |
| `TRUNCATE` | Tạo bảng nếu chưa có → thêm bảng vào view → truncate bảng | Xử lý dữ liệu ngày → nạp vào bảng tuần |
| `DROP` | Gỡ bảng khỏi view → drop bảng → tạo bảng → thêm lại vào view | Xử lý dữ liệu ngày → nạp vào bảng tuần |

Thứ tự trong hình quan trọng. Nếu bảng đã được thêm vào view rồi mới truncate, một reader có thể thấy bảng rỗng trong thời gian nạp lại. Nếu từng bước là các task riêng, reader còn có thể thấy dữ liệu mới chỉ được nạp một phần. PostgreSQL cụ thể khóa các thao tác khác trong lúc transaction chứa `TRUNCATE` còn mở; nếu truncate và nạp dữ liệu nằm trong cùng transaction, reader chờ commit thay vì thấy bảng rỗng. `TRUNCATE` cũng rollback được cùng transaction: nếu transaction thất bại và bị hủy, các dòng cũ được khôi phục. Nhưng nếu bước truncate đã commit riêng, lỗi ở bước nạp sau đó không tự khôi phục bảng. Nếu các bước được commit riêng, trạng thái rỗng có thể lộ ra giữa hai bước. Với nhánh `DROP`, sách đề xuất gỡ bảng khỏi view trước khi xóa để tránh view trỏ tới một bảng không còn tồn tại. Cơ chế phụ thuộc database: PostgreSQL mặc định từ chối `DROP TABLE` khi view còn phụ thuộc; `CASCADE` có thể xóa luôn view phụ thuộc. Do đó, không thể coi việc đổi bảng trong view là atomic chỉ vì pipeline đã xếp các bước đúng thứ tự.

Muốn reader luôn thấy phiên bản cũ hoặc phiên bản mới hoàn chỉnh, cần một ranh giới publication mà engine hỗ trợ, chẳng hạn nạp bảng staging rồi đổi tham chiếu trong một thao tác atomic. Một transaction có thể gom nhiều thao tác trong PostgreSQL, nhưng `TRUNCATE` giữ khóa độc quyền và các bước orchestration ở hệ khác có thể không thuộc cùng transaction. Phải kiểm tra đúng storage, catalog, quyền đọc và cách view được cập nhật.

Pattern này cũng dùng được cho toàn bộ dataset thay vì dữ liệu tăng dần. Hình 4-3 chuyển Fast Metadata Cleaner sang một bảng được nạp đầy đủ mỗi lần chạy. Nhánh `TRUNCATE` tạo bảng nếu chưa có → xóa dữ liệu cũ bằng `TRUNCATE` → xử lý dữ liệu ngày → nạp kết quả vào bảng. Nhánh `DROP` xóa bảng → tạo lại bảng → xử lý dữ liệu ngày → nạp kết quả. Bảng là toàn bộ vùng thay thế trong cả hai cách; khác biệt là `TRUNCATE` giữ nguyên đối tượng bảng, còn `DROP` tạo lại nó. Hình mô tả thứ tự công việc, không đảm bảo reader luôn thấy dữ liệu cũ hoặc mới hoàn chỉnh giữa các bước. Nếu reader cần một lần chuyển phiên bản an toàn, pipeline còn cần một ranh giới publication phù hợp với engine.

## 5. Độ hạt của bảng quyết định backfill phải chạy lại đến đâu

Nếu một bảng tuần chứa nhiều ngày, sửa riêng dữ liệu thứ Ba vẫn buộc ta dựng lại partition của cả tuần. Tuy vậy, điều đó không có nghĩa phải chạy lại toàn bộ pipeline cho mọi ngày trong tuần: nếu chỉ output của thứ Ba sai, ta có thể tính lại phần đó rồi nạp lại các output ngày hợp lệ còn lại vào bảng tuần mới. Ranh giới backfill là bảng tuần; phạm vi xử lý lại ở từng bước vẫn có thể nhỏ hơn.

Ranh giới chạy lại phải bắt đầu từ task tạo đơn vị dữ liệu ấy. Chỉ chạy một transform downstream trên input cũ có thể tái tạo đúng lỗi cũ. Còn nếu muốn backfill tinh hơn theo một provider, user hay customer, Fast Metadata Cleaner thường không giúp được: `TRUNCATE` và `DROP` tác động lên cả bảng, không chọn vài entity bên trong bảng. Muốn thu hẹp đến entity cần một thao tác dữ liệu có điều kiện hoặc một thiết kế partition khác.

**Quota metadata thay đổi theo dịch vụ và cấu hình.** Sách nêu BigQuery 4.000 partition và Redshift 200.000 bảng như ví dụ về giới hạn có thể chạm tới khi tạo nhiều đơn vị vật lý. Không nên dùng những con số đó như quota hiện hành cho mọi deployment. Tài liệu BigQuery hiện tại cho phép tối đa 10.000 partition trong một bảng partitioned và một job được tác động tối đa 4.000 partition. Redshift hiện ghi 200.000 bảng cho Serverless và một số cỡ node lớn; một số node nhỏ có giới hạn 9.900 hoặc 20.000. Hãy kiểm tra đúng loại tài nguyên, phiên bản và quota tài khoản trước khi chọn độ hạt.

Khi một vùng đã qua thời gian có thể thay đổi, ta có thể **đóng băng** các bảng tuần rồi hợp nhất chúng thành bảng tháng hoặc năm. Cách này giảm số đối tượng đang hoạt động, nhưng một correction rất cũ sau đó có thể buộc ta mở lại vùng lớn hơn và xử lý lại nhiều dữ liệu hơn.

**Reader không nên phải biết cách chia vật lý.** Khi dataset trải trên nhiều bảng, một view hoặc cấu trúc logic tương tự có thể gom chúng thành một điểm truy cập. Lớp này che cách tổ chức bên trong; nó không tự đảm bảo quá trình đổi bảng, thêm bảng hay làm mới view là atomic. Hợp đồng publication vẫn phải phù hợp với database và cách reader truy vấn.

**Schema evolution cũng có chi phí riêng.** Trong ví dụ của sách, thêm một cột tùy chọn vào các bảng idempotent đã tồn tại cần một pipeline cập nhật schema riêng; dùng Fast Metadata Cleaner để làm việc đó sẽ kéo theo xử lý lại dữ liệu không cần thiết. Nếu thêm cột bắt buộc phải có giá trị cho dữ liệu lịch sử, replay các lần chạy cũ có thể tính và ghi giá trị đó trong lúc dựng lại bảng. Đây là lựa chọn giữa migration schema và backfill dữ liệu, không phải bảo đảm tự động của `TRUNCATE` hay `DROP`; cách thực hiện còn tùy database, format và quy tắc default/nullability.

**Ví dụ điều phối bằng Airflow.** Example 4-1 dùng `BranchPythonOperator` để rẽ nhánh theo execution date: một nhánh xử lý dữ liệu, nhánh kia quản lý bảng tuần khi bắt đầu một đơn vị mới. Example 4-2 tạo bảng PostgreSQL có hậu tố số tuần, rồi dùng `PostgresViewManagerOperator` tùy biến để cập nhật view `visits` cho reader. Sau khi hai nhánh gặp lại nhau, các task chung nạp input vào bảng tuần. Trình tự này làm rõ view là lớp gom các bảng vật lý, còn bước quản lý bảng phải hoàn tất trước bước nạp. Sách lược bớt phần task nạp và trỏ tới repository chứa ví dụ đầy đủ; đoạn code in trong PDF bị cuộn ngang nên ghi chú chỉ giữ hành vi giải thích được từ phần chữ, không tự dựng lại DAG.

## 6. Data Overwrite: thay vùng dữ liệu bằng một snapshot mới

Data Overwrite dành cho nơi không có metadata operation phù hợp — chẳng hạn object store chỉ lưu file — hoặc nơi dùng metadata layer quá bất tiện. Bài toán của sách là job hằng ngày ghi visits vào các vị trí được partition theo event time; khi backfill, cách ghi thêm file cũ làm cùng record xuất hiện nhiều lần. Thay vì chỉ thêm output, job phải thay vùng dữ liệu mà nó sở hữu bằng kết quả đầy đủ đã tính lại.

Vùng thay thế có thể là toàn bộ bảng, một partition hoặc các dòng khớp predicate. Ví dụ, `replaceWhere` có thể giới hạn thay thế vào `business_date = '2024-05-20'`. Predicate phải đúng với hợp đồng của job: quá rộng thì xóa cả vùng của job khác; quá hẹp thì dòng cũ không thuộc tập output mới vẫn còn; dữ liệu đầu vào không khớp điều kiện có thể khiến thao tác bị từ chối hoặc cho kết quả sai, tùy engine. Một lần ghi lại toàn partition phải chứa toàn bộ trạng thái đúng của partition ấy, không chỉ các dòng vừa thay đổi.

**Framework xử lý dữ liệu.** Sách đưa save mode của Spark và write mode của Flink làm ví dụ cấu hình writer. Tên `overwrite` tự nó không hứa hẹn commit atomic. Tài liệu Spark hiện tại nói generic `SaveMode.Overwrite` không dùng khóa, không atomic và xóa dữ liệu cũ trước khi ghi dữ liệu mới. Flink cũng phụ thuộc sink: FileSink hiện tại không ghi đè dữ liệu đã commit. Vì vậy, phải kiểm tra semantics của đúng connector hoặc table format; nếu cần reader chỉ thấy bản cũ hoặc bản mới hoàn chỉnh, dùng một cơ chế commit/publication có bảo đảm đó.

**Các lựa chọn với SQL.** Cách dễ hình dung là xóa vùng đích rồi chèn kết quả mới:

```sql
DELETE FROM visits
WHERE business_date = DATE '2024-05-20';

INSERT INTO visits (id, business_date, page)
SELECT id, business_date, page
FROM visits_rebuilt
WHERE business_date = DATE '2024-05-20';
```

Nếu hai câu lệnh chạy và commit tách nhau, reader có thể thấy vùng rỗng hoặc mới nạp một phần. Chỉ một transaction được database hỗ trợ và bao trùm cả hai bước mới có thể đặt chúng sau cùng một ranh giới commit; transaction không tự làm cho hai job hoặc hai hệ thống trở thành một transaction.

`INSERT` cũng có thể lấy dữ liệu từ một truy vấn thay vì từ danh sách `VALUES`. Trong ví dụ trên, `SELECT` đọc các dòng đã dựng sẵn từ bảng staging; danh sách cột đích và các cột do `SELECT` trả về phải khớp về số lượng, thứ tự và ý nghĩa. Truy vấn đó có thể lọc, nối bảng hoặc tổng hợp trước khi nạp.

`INSERT OVERWRITE` ngắn gọn hơn, nhưng trong semantics mà sách đang mô tả, nó thay bảng đích bằng kết quả của phần `INSERT` thay vì nhận một predicate để xóa riêng những dòng cũ cần thay. Một số engine cho phép giới hạn thao tác vào partition đã chỉ định; đó vẫn là ranh giới partition, không đồng nghĩa với chọn tùy ý từng dòng cũ bằng một predicate. Cú pháp và phạm vi khác nhau giữa engine, nên phải đọc đúng tài liệu sản phẩm.

Một lựa chọn khác là lệnh nạp dữ liệu riêng của kho. Sách dùng BigQuery `writeDisposition` và `bq load --replace=true` làm ví dụ; cờ replace tương ứng với `WRITE_TRUNCATE` trong ngữ cảnh đó. API BigQuery hiện phân biệt `WRITE_TRUNCATE`, vốn dùng schema của kết quả và có thể bỏ constraint, với `WRITE_TRUNCATE_DATA`, vốn giữ schema và constraint hiện tại. BigQuery cũng hỗ trợ `LOAD DATA OVERWRITE` cho toàn bảng; muốn ghi đè partition, cú pháp dùng `LOAD DATA INTO ... OVERWRITE PARTITIONS` và một câu lệnh chỉ thay một partition. Engine khác có thể yêu cầu `TRUNCATE TABLE` trước khi nạp. Như với `DELETE` rồi `INSERT`, cần kiểm tra transaction và visibility để biết reader có thể thấy khoảng trống giữa bước dọn và bước nạp hay không.

Riêng BigQuery, một load/query job dùng write disposition chỉ công bố thao tác thay thế khi job hoàn tất; thao tác của job là atomic. `LOAD DATA` thất bại cũng để nguyên bảng đích. Vì vậy, không nên áp dụng cảnh báo “có khoảng trống giữa dọn và nạp” cho một job BigQuery đơn lẻ; cảnh báo đó vẫn cần xét khi DELETE và INSERT là các statement/job tách biệt, hoặc khi engine không đưa ra guarantee tương tự.

Overwrite có mô hình dễ hiểu: output của partition là kết quả của lần tính, không phải phần tăng thêm ở mỗi lần retry. Guarantee này chỉ đúng trong phạm vi output đầy đủ được tính từ input snapshot phù hợp. Retry cùng snapshot có thể cho cùng trạng thái, nhưng overwrite không tự bảo vệ thay đổi mới của writer khác; xung đột và publication được xét riêng ở các mục tiếp theo.

## 7. Atomic write không tự giải quyết concurrent overwrite

Atomicity thường có nghĩa người đọc thấy commit cũ hoặc commit mới, không thấy nửa commit. Một số table format công bố một phiên bản mới bằng cách commit metadata; file data chưa được tham chiếu có thể tồn tại vật lý nhưng chưa thuộc dataset đang hoạt động. Cơ chế này ngăn reader thấy bảng nửa hoàn chỉnh trong phạm vi commit được hỗ trợ. Overwrite tạo snapshot mới cũng không nhất thiết xóa ngay file của snapshot cũ: time travel/rollback và retention có thể còn cần chúng; expire snapshot và dọn file là bước riêng.

Atomic commit không tự đảm bảo job của ta là người duy nhất sửa partition. Nếu backfill tính trên snapshot cũ trong khi writer khác thêm bản ghi mới, việc thay cả partition có thể ghi đè kết quả của writer kia. Hệ thống có thể từ chối commit do xung đột, serialize hai writer, hoặc cho phép một commit thắng; hành vi phụ thuộc engine, format và isolation. Khi retry sau conflict, phải tính lại trên snapshot thích hợp thay vì mù quáng gửi lại file cũ.

**Overwrite logic không đồng nghĩa với xóa byte cũ ngay.** BigQuery, Snowflake và table format có time travel có thể giữ phiên bản trước để khôi phục trong thời gian retention. Với file/table format, dọn snapshot cũ và file không còn được tham chiếu là bước bảo trì riêng. Với database quan hệ, một dòng đã biến mất khỏi kết quả `SELECT` vẫn có thể chiếm chỗ vật lý cho tới khi engine thu hồi hoặc tái sử dụng vùng đó. Chẳng hạn, PostgreSQL `VACUUM` thường làm chỗ trống dùng lại trong bảng; không nên mặc định rằng nó thu nhỏ file và trả dung lượng ngay cho hệ điều hành.

**Kích thước vùng thay thế quyết định chi phí.** Ghi đè một dataset lớn, không partition có thể phải xử lý ngày càng nhiều dữ liệu khi dataset tăng. Partition theo vùng correction thực tế giúp giới hạn lượng phải thay, nhưng chọn quá nhiều partition lại tăng số lượng metadata như mục 5 đã nêu. Partitioning là cách giảm phạm vi công việc; nó không tự bảo đảm đúng output hay commit atomic.

## 8. Merge cập nhật theo khóa ổn định

Overwrite phù hợp khi ta có thể tạo lại toàn bộ vùng đích từ một input snapshot đầy đủ. Nhưng nguồn incremental thường chỉ gửi những entity vừa thay đổi; thay cả bảng bằng batch nhỏ đó sẽ làm mất các entity không xuất hiện trong batch. Merger giải quyết trường hợp này bằng cách ghép change set mới vào trạng thái hiện có. Ví dụ trong sách là các thay đổi CDC đọc từ Kafka rồi áp dụng vào một bảng Delta Lake.

Merger so sánh dữ liệu đến với bảng đích qua một khóa duy nhất và ổn định. Nếu chưa có dòng ứng với khóa đó, chèn mới; nếu đã có, cập nhật. Một `user_id` dùng được nếu thực sự duy nhất trong toàn bộ phạm vi bảng; nếu không, cần khóa ghép như `visit_id` và `visit_time` của một sự kiện truy cập. Với `order_id` làm khóa, bản sửa mới của đơn hàng 42 cập nhật dòng của đơn 42 thay vì thêm bản sao thứ hai. Nếu thuộc tính nhận dạng có thể đổi, bản ghi đã đổi khóa có thể bị xem như entity mới trong khi dòng mang khóa cũ vẫn còn.

Điều kiện đầu tiên của Merger là nguồn phải có thuộc tính bất biến đủ để nhận diện an toàn từng bản ghi. Nếu backfill làm đổi thuộc tính dùng làm khóa, merge có thể chèn một dòng mới thay vì cập nhật dòng cũ, tạo duplicate. Merger cũng tốn I/O hơn Fast Metadata Cleaner vì phải tìm và xử lý các dòng trong data blocks. Table format hiện đại có thể dò metadata trước để bỏ qua file không chứa record bị ảnh hưởng; đó là tối ưu đọc, không thay thế yêu cầu về khóa ổn định.

Khóa phải biểu diễn danh tính của entity trong đúng phạm vi bảng. `customer_id` có thể phù hợp cho trạng thái khách hàng hiện tại nhưng không phù hợp để khử duplicate sự kiện thanh toán: một khách hàng có nhiều khoản thanh toán hợp lệ. Chương [Record lỗi, duplicate, dữ liệu muộn và filtering](/vi/notes/messaging/data-errors-duplicates-late-records-and-filtering/) phân biệt thêm entity key với event ID.

Trước khi merge, dữ liệu nguồn thường phải được rút về một ứng viên có thứ tự xác định cho mỗi khóa. Nếu cùng batch có hai phiên bản của một đơn và ta không quy định chọn `sequence` lớn nhất hoặc thời điểm cập nhật hợp lệ, kết quả có thể phụ thuộc thứ tự xử lý. `MERGE` không tự sửa nguồn mâu thuẫn.

Nếu nhà cung cấp phát hiện dữ liệu cũ sai, ta có thể yêu cầu họ gửi lại các dòng đã sửa như một increment mới thay vì phát lại toàn bộ pipeline. Merge sẽ thay giá trị sai bằng giá trị đúng khi khóa nhận diện vẫn giữ nguyên. Nếu bản sửa làm thay đổi chính khóa đó, đích có thể coi nó là entity mới và để lại dòng mang khóa cũ; khi ấy cần một quy tắc sửa danh tính riêng.

Ví dụ SQL trong sách nạp file vào bảng tạm `changed_devices` được tạo theo cấu trúc của bảng đích bằng `LIKE`. Bảng tạm tự mất khi transaction kết thúc. Dùng cấu trúc của bảng đích tránh khai báo schema lần thứ hai rồi để hai bản khai báo lệch nhau. Sau đó `MERGE` cập nhật dòng đã khớp và chèn dòng chưa có. Ví dụ không xử lý delete vì file incremental của nó chỉ chứa entity mới hoặc thay đổi; sự vắng mặt trong file không phải tín hiệu xóa.

## 9. Delete là một trạng thái dữ liệu cần được biểu diễn

Nếu nguồn nói “đơn 42 đã bị xóa”, một upsert chỉ xử lý insert và update sẽ giữ đơn ấy mãi. Ta có thể gửi tombstone hoặc cờ `is_deleted` để biểu diễn thay đổi xóa. Đây là tín hiệu tường minh từ nguồn; một entity không xuất hiện trong batch incremental không có nghĩa là đã bị xóa. Khi merge, cờ này phải tác động cả vào nhánh cập nhật lẫn nhánh chèn.

Tín hiệu xóa mềm ở nguồn và cách lưu ở đích là hai lựa chọn riêng. Với một dòng đã khớp, pipeline có thể dùng marker để xóa vật lý dòng đích, hoặc giữ dòng và đặt trạng thái đã xóa. Cách thứ hai giữ lịch sử nhưng buộc consumer lọc trạng thái đúng; cách thứ nhất làm bảng hiện tại gọn hơn nhưng mất dòng khỏi trạng thái active. Hợp đồng của bảng phải nói rõ consumer cần đọc trạng thái hiện tại hay lịch sử.

Có một lỗi kín ở lần chạy đầu: nguồn chỉ còn một tombstone cho đơn 42, nhưng đích chưa có đơn 42. Nếu nhánh `WHEN NOT MATCHED` chèn mọi dòng, ta lại tạo một dòng đơn đã xóa. Nhánh insert phải bỏ qua tombstone hoặc ghi trạng thái xóa theo hợp đồng của bảng. Cách chọn ảnh hưởng tới consumer: xóa vật lý làm mất lịch sử; soft delete giữ lịch sử nhưng truy vấn phải lọc đúng.

Hình 4-4 minh họa trường hợp bảng đích còn trống: batch đầu có record 1 đã xóa cùng record 2 và 3 còn hiệu lực. Nếu dùng `WHEN NOT MATCHED THEN INSERT` vô điều kiện, cả ba record đều được đưa vào đích vì chưa record nào khớp để nhánh update xử lý. Thêm điều kiện `input.is_deleted = false` vào nhánh chèn thì record 1 bị bỏ qua, còn record 2 và 3 được nạp. Đây là lý do cờ xóa phải được xét ngay cả ở lần khởi tạo bảng.

## 10. Stateless merge không biết trạng thái trước một backfill

Một merge tăng dần thường giả định nó nhận đúng đoạn thay đổi tiếp theo. Giả sử bảng đích đã áp dụng các thay đổi đến ngày 10/6. Sau đó ta chạy lại phần ngày 5/6 nhưng dùng bảng hiện tại làm nền. Những dòng được thêm sau 5/6 vẫn còn; dòng bị sửa hoặc xóa trong tương lai cũng có thể làm kết quả khác với trạng thái lịch sử đáng ra phải có tại 5/6.

Vì thế “merge lại dữ liệu cũ” không tự tái tạo trạng thái bảng ở thời điểm cũ. Cần xác định mục tiêu là sửa một vài entity hiện tại hay dựng lại đúng snapshot lịch sử. Trường hợp thứ nhất có thể merge theo version mới nhất; trường hợp thứ hai cần phục hồi trạng thái trước backfill rồi phát lại các thay đổi theo thứ tự.

Bảng 4-1 cho thấy chuỗi thay đổi: 07:00 nạp `A`; 08:00 cập nhật `A` và thêm `B`; 09:00 xóa mềm `B` rồi thêm `C`; 10:00 thêm `M`, `N`, `O`. Trạng thái cuối là `A–U, C, M, N, O`. Nếu phát lại từ 08:00 trên chính trạng thái cuối ấy, lần 08:00 tạo ra `A–U, B, C, M, N, O`: dữ liệu của những thời điểm sau vẫn còn, nhưng `B` vừa bị xóa lại xuất hiện. Lần 09:00 tiếp theo mới xóa `B` lần nữa. Bảng 4-2 cho thấy consumer có thể quan sát trạng thái pha trộn thay đổi trong lúc backfill, dù pipeline cuối cùng quay lại trạng thái nhất quán. Muốn mỗi bước phản ánh đúng lịch sử, cần khôi phục đích về version ngay trước execution đầu tiên được phát lại rồi mới chạy tiếp.

## 11. Stateful Merger ghi nhớ version gắn với lần thực thi

Stateless Merger chỉ nhận change set rồi ghép vào bảng hiện tại; nó không thể tự đưa bảng về trạng thái trước một backfill. Stateful Merger thêm một bảng state để ghi execution time nào đã tạo ra table version nào. Luồng trong Hình 4-5 là: khôi phục bảng nếu cần, chạy `MERGE`, rồi sau khi merge thành công đọc version mới và ghi nó vào state. Ghi state sau commit giúp bảng state không trỏ tới một version chưa được tạo.

Nếu orchestrator cho biết execution hiện tại là backfill hay chạy thường, hãy dùng metadata đó. Nếu không, sách đề xuất lấy version của execution trước đó từ bảng state rồi so với version mới nhất của bảng đích. Ví dụ ở Bảng 4-3: execution 08:00 tạo version 4, 09:00 tạo version 5, 10:00 tạo version 6. Khi chạy 11:00, version của execution trước đó là 6 và version mới nhất cũng là 6 nên không cần restore. Nếu chạy lại execution 09:00, version của execution trước đó (08:00) là 4 nhưng bảng đích đang ở version 6; chênh lệch báo rằng có backfill và cần khôi phục trước khi merge.

Bảng 4-4/4-5 làm rõ các nhánh. Chạy mới ngày 2024-10-09 so version của ngày 2024-10-08 với version mới nhất và đi thẳng tới merge khi cả hai là 4. Phát lại ngày 2024-10-05 không có execution trước đó để khôi phục, nên ví dụ truncate bảng rồi chạy merge. Phát lại ngày 2024-10-07 có version trước đó là 2 (từ ngày 10-06), trong khi bảng đang ở version 4; pipeline restore version 2, merge dữ liệu 10-07, rồi cập nhật state cho 10-07 thành version 5. Khi orchestrator tiếp tục phát lại ngày 10-08, version hiện tại 5 trùng với version của execution trước đó vừa chạy lại, nên luồng không restore lần nữa.

Quy tắc so version này giả định version mới nhất phản ánh đúng lần ghi của pipeline. Compaction có thể tạo version dù không đổi dữ liệu logic, nên khác biệt version cũng có thể do bảo trì; phần dưới giải thích giới hạn đó. Nếu không có version trước đó, sách xử lý như lần khởi tạo/điểm đầu của backfill: truncate bảng rồi chuyển sang merge.

Không nên đánh đồng version kế tiếp với `version hiện tại + 1`, vì thao tác quản trị có thể chen giữa hai lần merge. Khi triển khai phải xác định version nào thuộc lần merge nào và version nào là mốc cần khôi phục; ví dụ “version của execution hiện tại trừ một” chỉ đúng dưới giả định về cách đánh số version của kho dữ liệu.

Ví dụ triển khai trong sách dùng Delta Lake và Apache Airflow. Bảng state có `execution_time` và `delta_table_version`. Task restore đọc lịch sử bảng nhưng chỉ lấy version của thao tác `MERGE`, rồi đọc version state của execution trước đó. Nếu chưa có bản ghi trước, nó truncate bảng; nếu version trước đó nhỏ hơn version merge mới nhất, nó lấy version đã gắn với execution đang phát lại, trừ 1 và restore về mốc đó. Sau khi `MERGE` dữ liệu thành công, task kế tiếp đọc commit version vừa tạo và upsert vào bảng state theo `execution_time`: backfill cập nhật hàng đã có, còn execution bình thường chèn hàng mới. Cách lọc lịch sử theo thao tác `MERGE` giúp phân biệt commit nghiệp vụ với compaction. Code trong sách bị cắt ngang nên ở đây chỉ giữ thứ tự và nhánh logic đọc được, không chép thành truy vấn hoàn chỉnh.

## 12. Không có versioned storage thì giữ lịch sử đủ để dựng lại

Nếu kho dữ liệu không thể quay về table version cũ, Hình 4-6 thay thao tác restore bằng raw history có cột `execution_time`. Khi phát hiện các dòng thuộc execution tương lai trong raw table, pipeline xem đây là backfill. Nó xóa phần raw có `execution_time >=` thời điểm đang chạy lại; nhờ vậy lịch sử còn lại đúng tới execution hợp lệ ngay trước đó. Sau đó pipeline dựng lại bảng chính từ raw history qua [Windowed Deduplicator](/vi/notes/messaging/data-errors-duplicates-late-records-and-filtering/), nạp input hiện tại vào bảng raw, rồi merge input ấy vào bảng chính vừa khôi phục.

Sách minh họa phép phát hiện bằng `COUNT(*)` trên các dòng có `execution_time` lớn hơn thời điểm hiện tại, nhưng đoạn SQL bị cắt ngang nên không nên chép lại như một truy vấn hoàn chỉnh. Phần văn bản nêu rõ điều kiện xóa là `execution_time >= '{{ ts }}'`. Với lần chạy thường, nhánh cleanup/restore làm nothing; pipeline nạp input mới vào history rồi merge như bình thường. Cách này thay time travel bằng việc giữ dữ liệu thô và tính lại bảng chính.

Raw history chỉ hữu ích nếu nó đủ để khôi phục trạng thái: cần giữ cả tín hiệu xóa, thứ tự/version và schema để diễn giải thay đổi. Nếu chỉ giữ snapshot mới nhất, ta không suy ra được trạng thái cũ. Đổi lại, pipeline phải trả chi phí lưu raw history và rebuild bảng chính; cần cân nhắc dung lượng, thời gian tính lại, khả năng kiểm toán và khoảng thời gian backfill cần hỗ trợ.

## 13. Compaction và retention làm việc tìm version khó hơn

Compaction có thể tạo một table version mới dù nội dung logic không đổi. Do đó bảng state nên ghi version thực tế sau commit, không chỉ cộng một mỗi lần job chính chạy. Các thao tác “không có thay đổi nghiệp vụ” vẫn có thể làm thay đổi mốc version.

Snapshot cũng có thể hết hạn. Khi policy retention xóa file cần cho version cũ, pipeline không còn dữ liệu để quay lui dù bảng state vẫn giữ số version. Có thể tăng retention để giữ khả năng backfill lâu hơn, đổi lại chi phí lưu trữ tăng; hoặc đặt giới hạn thời gian backfill theo retention. Nếu version cần thiết đã biến mất, phải rebuild từ raw history hoặc báo không thể backfill an toàn. Dọn snapshot và dọn file chưa được tham chiếu là hai thao tác liên quan nhưng khác nhau.

Compaction là một thao tác bảo trì khác: nó gộp nhiều file nhỏ thành file lớn mà không đổi dữ liệu logic, nhưng vẫn tạo table version mới. Hình 4-7 đặt state table cạnh lịch sử bảng để thấy rõ hai loại mốc: `2024-10-05 → 5`, `2024-10-06 → 7`, `2024-10-07 → 9`, `2024-10-08 → 10`; trong lịch sử, version 5, 7, 9, 10 là `MERGE`, còn 6 và 8 là compaction. Khi phát lại execution 10-07, version gắn với execution đó là 9 nên sách khôi phục version 8, snapshot compaction ngay trước lần merge 10-07. Khi phát lại 10-08, mốc khôi phục là version 9, do lần merge 10-07 tạo ra.

Vì compaction tạo version nằm giữa hai lần merge, chỉ lấy “version của execution trước đó” có thể chọn sai mốc. Sách gợi ý lấy version gắn với execution đang được phát lại rồi trừ 1, với giả định version tăng tuần tự từng đơn vị. Đây là quy tắc phụ thuộc cách kho đánh số version; phải kiểm tra lịch sử thực tế trước khi dùng.

## 14. Keyed idempotency cần khóa ổn định qua các lần thử

Một cách khác là tạo khóa idempotency ổn định từ thuộc tính bất biến của lần phát sinh rồi dùng khóa đó để từ chối hoặc thay thế duplicate. Khóa có thể đến từ event ID của producer, source transaction ID, hoặc tổ hợp thuộc tính mà nghiệp vụ cam kết không đổi. Nếu mỗi retry tạo khóa mới, sink không nhận ra đó là cùng một lần phát sinh.

Đừng tạo khóa phiên từ event time nếu event time có thể đổi khi late data đến. Hình 4-8 cho thấy lúc 10:00, event sớm nhất có `event_time=09:56`, nên job ghi session key `user_1:09:56`. Sau khi job dừng và khởi động lại, một record đến muộn có `event_time=09:55` được thêm vào input. Nếu key dựa trên event time nhỏ nhất, lần chạy mới tạo `user_1:09:55` trong khi output cũ `user_1:09:56` vẫn còn: cùng phiên bị tách thành hai key. Nếu dùng append time bất biến, record mới không đổi mốc append của những record cũ nên key có thể giữ nguyên. Cách này ổn định identity qua retry, nhưng nó mô tả lúc hệ thống nhận record chứ không thay thế quy tắc nghiệp vụ theo event time; nếu cần sửa ranh giới phiên, pipeline vẫn phải định nghĩa cách cập nhật output cũ.

Sách gọi thời điểm broker ghi record là append time. Với Kafka, timestamp chỉ là broker append time khi topic đặt `message.timestamp.type=LogAppendTime`; mặc định `CreateTime` giữ timestamp do producer gửi (nếu producer không đặt, nó tự dùng đồng hồ của mình). Vì vậy `CreateTime` có thể phản ánh đồng hồ hoặc lựa chọn của producer, chứ không xác nhận lúc broker nhận record. Chú thích trang 239 khuyên dùng thời điểm do broker kiểm soát nếu cần mốc append; vẫn phải nhớ `LogAppendTime` là đồng hồ cục bộ của broker, không phải sequence tăng nghiêm ngặt. Amazon Kinesis cung cấp `ApproximateArrivalTimestamp` khi record được nhận/lưu, nhưng đây là thời gian xấp xỉ, không bảo đảm chính xác hoặc luôn tăng. Trong data-at-rest, mốc tương tự thường mang tên added time, ingestion time hoặc insertion time, đôi khi có default là thời điểm hiện tại.

Trong ví dụ 10:09 của sách, batch và stream dùng cùng record sớm nhất theo ingestion time để tạo session key; các partial result vì thế giữ cùng ID khi hợp nhất. Example 4-15 diễn đạt phép chọn bằng cửa sổ `PARTITION BY user_id ORDER BY ingestion_time` tăng dần, lấy hoạt động được ghi nhận đầu tiên. Record event-time cũ đến sau không đổi thứ tự ingestion của các record đã lưu. Tuy vậy, timestamp arrival có thể trùng hoặc không tạo thứ tự toàn cục; khóa ghép cần thêm thuộc tính bất biến đủ để phân biệt session, và sink phải cập nhật cùng key thay vì chỉ append thêm một dòng.

Khóa ổn định không chỉ dùng cho bảng key-value. Một batch chạy theo ngày có thể ghi vào file mang tên ngày thực thi; chạy lại cùng ngày thì nhắm vào cùng tên file. Cách này cũng có thể áp dụng cho partition hoặc bảng riêng, nếu chi phí tạo nhiều đơn vị dữ liệu chấp nhận được. Điều kiện là thời điểm thực thi phải xác định được một cách bất biến và nơi lưu trữ phải có cách thay thế hoặc hợp nhất đúng vào cùng đích. Với database quan hệ, `INSERT` lại cùng primary key thường báo xung đột thay vì tự ghi đè như một số key-value store; khi đó cần `MERGE`/upsert và phải xử lý xung đột theo semantics của engine.

Ví dụ 4-16 dùng Spark Structured Streaming đọc visit events từ Kafka, gom thành session rồi ghi sang ScyllaDB. Bảng `sessions` có `session_id`, `user_id`, danh sách `pages` và `ingestion_time`; khóa chính là cặp `(session_id, user_id)`. Như vậy hai session của cùng user không bị nhập làm một chỉ vì cùng `user_id`. Các ví dụ tiếp theo lấy append time của record Kafka làm mốc để tạo session ID từ thời điểm append nhỏ nhất trong state của user, rồi giữ lại mốc đó khi cộng thêm các trang đã truy cập.

Trong Example 4-18, đoạn code hiển thị cách tính `hash(str(min_append_time))`. Đây là chỗ cần cẩn thận khi biến ví dụ thành ID bền vững: Python mặc định ngẫu nhiên hóa hash của chuỗi giữa các lần chạy chương trình, nên `hash()` có thể cho giá trị khác sau khi process khởi động lại. Vì vậy không dùng built-in `hash()` làm khóa lưu lâu dài; hãy dùng phép băm có kết quả được định nghĩa ổn định, biểu diễn đầu vào chuẩn hóa, và vẫn xử lý khả năng va chạm. Đây là lưu ý khi triển khai, không phải guarantee mà sách đưa ra.

Timestamp cũng không phải sequence number. Kafka `LogAppendTime` lấy giờ cục bộ của broker lúc append; tài liệu mô tả timestamp đó nhưng không cam kết nó là bộ đếm tăng nghiêm ngặt hay duy nhất. Nhiều record có thể cùng timestamp độ phân giải millisecond, và đồng hồ không thay thế được thứ tự log. Nếu cần thứ tự xác định trong một partition, dùng offset làm tie-breaker; với Kinesis, `ApproximateArrivalTimestamp` còn chỉ là mốc xấp xỉ và có thể không chính xác hoặc không tăng tuần tự. Hãy tách câu hỏi “record nào đến trước trong log?” khỏi “event nào xảy ra trước theo nghiệp vụ?”.

## 15. Key trong log append-only không ngăn lần ghi lặp

Đặt cùng một key cho hai record trong log append-only không làm record thứ hai biến mất lúc ghi. Consumer vẫn có thể đọc cả hai; tác dụng của key phụ thuộc log compaction và thời điểm consumer đọc. Compaction thường diễn ra bất đồng bộ, giữ phiên bản mới nhất theo key sau khi xử lý log; đó không phải rào chắn đồng bộ cho từng write.

Nếu record cũ bị loại bởi compaction hoặc retention, consumer khởi động lại có thể không còn nhìn thấy lịch sử cần để suy ra khóa hay trạng thái. Cần thiết kế key, retention và bootstrap/replay cùng nhau. Log compaction hữu ích cho một số chủ đề changelog, nhưng không tương đương transaction ở database đích.

Việc mất lịch sử cũng có thể làm chính phép tạo key đổi kết quả. Ví dụ, pipeline lấy record cũ nhất trong log làm mốc session; nếu compaction đã xóa record ấy trước khi job khởi động lại, record kế tiếp trở thành mốc mới và session nhận ID khác. Khi đó replay không còn nhắm tới dòng cũ, dù logic chạy lại giống hệt. Muốn bảo đảm retry, hãy giữ một định danh nguồn ổn định hoặc lưu mốc session trong state bền vững; đừng phụ thuộc vào một record mà retention có thể xóa. Với relational database, cùng key nhưng chỉ `INSERT` sẽ thường dừng ở lỗi duplicate-key; cần upsert/`MERGE` để ghi lại vào cùng hàng. Với Kafka, key giúp compaction nhận ra các phiên bản cùng logical key nhưng không chặn consumer thấy chúng trước khi compaction chạy.

## 16. Transactional Writer gom ghi vào một ranh giới commit

Với job độc lập hoặc ELT chạy trực tiếp trong warehouse, transaction có thể được khai báo bằng SQL và do data store quản lý. Với một pipeline phân tán tự ghi qua nhiều bước, Transactional Writer cần giữ dữ liệu chưa xác nhận rồi mới công bố ở `commit`; nếu có lỗi thì `rollback` thay vì để reader thấy phần ghi dở. Trong cả hai cách, bảo đảm phụ thuộc transaction mà storage thật sự hỗ trợ và reader tuân thủ ranh giới đó.

Hình 4-9 mô tả ba nhịp của một lần ghi: mở transaction bằng `BEGIN`/`START TRANSACTION` hoặc để framework mở ngầm; ghi các thay đổi trong phạm vi chưa công bố; rồi `COMMIT` để cho reader thấy chúng. Nếu job lỗi trước commit, `ROLLBACK` hủy phần thay đổi thuộc transaction. “Chưa công bố” không nhất thiết có nghĩa chưa ghi byte nào xuống đĩa: table format có thể đã tạo data file nhưng reader bỏ qua file đó cho đến khi commit log hoặc metadata tương ứng xuất hiện.

Một transaction cho một task không đồng nghĩa toàn job có một transaction. Nếu job có 20 task và mỗi task commit riêng, 7 task đầu có thể đã thấy được khi task thứ 8 lỗi. Retry toàn job phải biết xử lý 7 task kia bằng cách nào: ghi đè lại, nhận diện chúng là hoàn tất, hoặc rollback chung nếu hệ thống thật sự hỗ trợ transaction rộng như vậy.

Sách tách hai cách triển khai. Một truy vấn ELT đơn lẻ thường để warehouse quản lý transaction phía sau câu lệnh. Trong ETL phân tán, mỗi task có thể tự commit một transaction cục bộ; cách này dễ ghép hơn nhưng không che giấu các task đã commit khi job chạy lại. Transaction cho toàn job mạnh hơn nhưng khó phối hợp vì nhiều task phải cùng chờ một kết quả commit. Với Spark và Delta Lake, sách mô tả việc công bố một phiên bản mới qua commit log; nếu bước ghi log thất bại, data file đã tạo có thể còn trên storage nhưng không thuộc snapshot reader nhìn thấy. Những file ấy không tự biến thành dữ liệu đã commit; chúng cần được xem là artifact chưa công bố và xử lý riêng theo quy tắc an toàn của table format, chẳng hạn [Delta Lake VACUUM](https://docs.delta.io/delta-utility/), thay vì đưa thẳng vào bảng hoặc xóa tùy tiện.

Đổi lại, mở và commit transaction thêm các bước phối hợp; xử lý xung đột ở cả hai thời điểm có thể làm tăng độ trễ. File JSON/CSV có thể được nhìn thấy ngay khi từng task ghi xong; với định dạng transactional, reader phải đợi commit metadata xác nhận dataset hoàn chỉnh, thường là đợi task chậm nhất. Example 4-21 minh họa hai lần `MERGE` trong cùng transaction: file thứ nhất hợp lệ, file thứ hai có giá trị quá dài nên thao tác lỗi. SQL runner không tới được `COMMIT`, vì vậy phần merge đầu cũng không trở thành kết quả một nửa mà consumer đọc được. Các dòng code trong ví dụ bị cắt nên chỉ giữ nguyên trình tự và kết quả mà phần văn bản xác nhận.

Ranh giới commit chỉ bảo vệ reader nào dùng semantics tương thích. Một số database có thể cho phép isolation `READ UNCOMMITTED` đọc dữ liệu chưa commit, nhưng hành vi cụ thể tùy engine. Với Kafka, consumer ở `read_uncommitted` có thể nhận cả record của transaction còn mở hoặc đã bị hủy; consumer `read_committed` nhận record không transactional và record transactional đã commit. Log Kafka ghi control marker `COMMIT` hoặc `ABORT` để chốt kết quả transaction. Consumer lọc marker khỏi dữ liệu ứng dụng nhưng marker vẫn chiếm offset, nên offset đọc được có thể có khoảng nhảy; `read_committed` cũng có thể phải chờ ở **Last Stable Offset** khi transaction phía trước còn mở. Vì vậy, producer ghi bằng transaction không tự buộc consumer chỉ đọc dữ liệu đã commit. [Kafka Message Format](https://kafka.apache.org/44/implementation/message-format/) mô tả control marker, còn [KafkaConsumer API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaConsumer.html) ghi rõ marker bị lọc khỏi kết quả đọc nhưng vẫn có offset.

Một ví dụ cụ thể là `KafkaSink` của Flink ở chế độ `EXACTLY_ONCE`: sink ghi trong Kafka transaction và commit khi checkpoint hoàn tất. Record chỉ trở nên nhìn thấy sau checkpoint đó; consumer cũng phải dùng `isolation.level=read_committed` để tránh thấy record chưa commit. Phần tiếp theo của Example 4-22 cảnh báo rằng timeout quá ngắn có thể khiến Kafka hết hạn transaction còn mở. Tài liệu Flink hiện hành khuyến nghị đặt `transaction.timeout.ms` lớn hơn thời gian checkpoint tối đa cộng thời gian restart tối đa; `transactionalIdPrefix` cũng cần duy nhất giữa các ứng dụng trên cùng cluster. Đây là yêu cầu của tích hợp Flink–Kafka hiện hành, không phải guarantee chung cho mọi Transactional Writer.

Khả năng này phụ thuộc connector và phiên bản. Cuốn sách mô tả giới hạn tích hợp Spark/Kafka theo bối cảnh phiên bản của sách; không nên biến câu đó thành quy tắc cho mọi bản hiện nay. Tài liệu Spark 4.3.0 ghi built-in Kafka sink là **at-least-once**, kể cả khi engine xử lý state exactly-once. Tài liệu Flink 2.3 mô tả đường ghi Kafka transactional gắn với checkpoint. Vì vậy phải kiểm tra guarantee của chính sink đang dùng: exactly-once trong state processor không tự biến một sink at-least-once thành exactly-once.

## 17. Commit nguyên tử không đồng nghĩa chạy lại ổn định

Transaction giúp phân biệt dữ liệu chưa commit và đã commit; nó không nhất thiết biết hai lần chạy là cùng một yêu cầu. Nếu lần đầu commit thành công nhưng phản hồi mất, gửi lại một lệnh `INSERT` có thể chèn thêm dòng lần nữa. Cần thêm unique key/constraint, transaction identity, write disposition, hoặc một quy tắc upsert để retry được nhận diện. Mỗi lần backfill cũng thường mở transaction mới; transaction mới có thể ghi lại cùng dữ liệu đã commit ở lần trước, nên atomicity của một lần chạy không tự khử trùng qua nhiều lần chạy.

Tương tự, transaction trong sink không tự bao trùm việc đọc nguồn, offset broker, side effect ở API khác và publication cho mọi consumer. Guarantee chỉ nằm trong phạm vi các tài nguyên tham gia cùng protocol. Phần đảm bảo xuyên qua các ranh giới được bàn trong [Correctness của pipeline và exactly-once](/vi/notes/messaging/stream-delivery-correctness-and-exactly-once/).

## 18. Proxy Pattern: giữ bản dữ liệu rồi đổi cổng truy cập

Có những dữ liệu cần giữ lại phiên bản cũ để đối chiếu, khôi phục hoặc đáp ứng chính sách lưu trữ. Nếu job sửa bảng đang được đọc tại chỗ, ta có thể mất bằng chứng về trạng thái trước đó hoặc để reader gặp khoảng trống giữa lúc xóa và nạp lại. Proxy Pattern tách **bản dữ liệu** khỏi **địa chỉ reader dùng**: mỗi lần chạy tạo output mới ở bảng hoặc đường dẫn riêng; sau khi hoàn tất, hệ thống chuyển một cổng ổn định sang bản mới. Reader đọc qua view, alias hoặc manifest thay vì tự đoán thư mục nào mới nhất.

Đặt tên mỗi output theo một run hoặc phiên bản giúp lần chạy mới không sửa nhầm bản đã công bố. Nhưng tên có timestamp chỉ giúp nhận diện; nó không khóa nội dung. Cần phân quyền để job có thể tạo bản mới nhưng không thể tùy tiện sửa hoặc xóa bản cũ. Khi có yêu cầu lưu trữ chặt hơn, storage có thể cung cấp WORM/object lock: S3 Object Lock bảo vệ một **object version**; Azure Blob có retention policy hoặc legal hold; Cloud Storage Bucket Lock có thể khóa chính sách retention. Mỗi dịch vụ có phạm vi và điều kiện riêng. Chẳng hạn S3 Object Lock không ngăn tạo một version mới cùng object key, còn Bucket Lock của Google Cloud không thể rút ngắn hoặc gỡ retention sau khi khóa. Vì vậy, hãy bảo vệ cả dữ liệu và quyền điều khiển cổng; kiểm tra retention, quyền xóa và quy trình khôi phục trước khi khóa chính sách không thể đảo ngược.

“Bất biến” ở đây là không sửa nội dung của một phiên bản đã công bố. Nó không có nghĩa dữ liệu phải được giữ mãi mãi, không thể có phiên bản mới, hay một chính sách object lock tự tạo ra hợp đồng publication đúng. Nếu cần đáp ứng nghĩa vụ lưu trữ pháp lý, thời hạn và cách khóa phải do người có trách nhiệm nghiệp vụ/pháp chế xác định; ví dụ về dịch vụ storage trong bài không thay thế đánh giá đó.

## 19. Chọn cách công bố theo loại storage

Hình 4-10 tóm tắt ba cách dựng dataset bất biến. Chúng cùng giữ output mới tách khỏi bản hiện tại, nhưng khác nơi lưu cổng truy cập:

| Cách | Nơi lưu output | Cách chuyển reader sang bản mới | Điểm cần để ý |
| --- | --- | --- | --- |
| View | Bảng nội bộ có tên theo lần chạy | Làm mới view trỏ tới bảng mới | Phải kiểm tra thao tác đổi view và quyền đọc theo database |
| Manifest | Các file của một phiên bản | Tạo manifest mới liệt kê đúng các file đã kiểm tra | Reader phải luôn đọc qua manifest; việc ghi manifest cần có semantics thay thế an toàn |
| Versioned table | Một bảng có lịch sử snapshot | Table format/database quản lý phiên bản | Thời gian khôi phục bị giới hạn bởi cấu hình retention và dịch vụ |

**View và bảng nội bộ.** Example 4-23 đến 4-25 dùng Airflow với PostgreSQL: nạp dữ liệu vào bảng nội bộ mới, sau đó cập nhật view ổn định để reader tiếp tục dùng cùng tên logic. Tên bảng được tạo từ `dag_run.start_date`, nên mỗi lần thực thi có vùng lưu riêng. Nếu chạy lại cùng DAG run, không ghi đè bảng đã tạo; hãy dùng một bảng khác cho lần thử mới rồi chỉ chuyển view sau khi dữ liệu đã được kiểm tra. Job được cấp quyền tạo bảng cần thiết, nhưng không có quyền sửa hoặc xóa các bảng lịch sử. Hai bước nạp và đổi view được tách ra để một lỗi ở bước công bố không buộc phải tính lại phần dữ liệu đắt tiền. Cú pháp và tính nguyên tử của `CREATE OR REPLACE VIEW` vẫn phụ thuộc database; ví dụ này không chứng minh mọi hệ thống đều đổi view giống nhau.

**Manifest.** Khi storage chỉ cung cấp file, manifest có thể liệt kê chính xác các file thuộc một snapshot. Tạo manifest ở một task riêng sau xử lý và kiểm tra dữ liệu: nếu task publication lỗi, ta chạy lại việc tạo manifest thay vì tính lại toàn bộ dataset. Reader phải coi manifest là nguồn xác định thành viên của snapshot, không tự quét toàn bucket. Manifest cũng là dữ liệu điều khiển; cần bảo vệ nó và thay thế nó theo cách reader không thể thấy một manifest ghi dở.

**Versioned table và time travel.** Một số database/table format giữ snapshot cũ bên dưới để khôi phục hoặc truy vấn quá khứ. Điều này có thể làm bước chuyển con trỏ do ứng dụng quản lý trở nên không cần thiết, nhưng thời gian khôi phục không vô hạn và không mặc nhiên đáp ứng retention dài hạn. Sách nêu BigQuery giữ lịch sử tối đa bảy ngày theo bối cảnh phiên bản sách. Tài liệu BigQuery hiện hành đặt mặc định bảy ngày và cho cấu hình cửa sổ từ hai đến bảy ngày; thời gian áp dụng ở cấp dataset hoặc project. Hãy kiểm tra đúng cửa sổ đang cấu hình trước khi dựa vào time travel cho backfill hoặc khôi phục. Snapshot hết hạn và dọn file vật lý cũng là thao tác riêng.

**Quyền ghi với bảng đã version hóa sẵn.** Khác với việc tạo riêng từng bảng nội bộ, table format như Delta Lake dùng transaction log để công bố snapshot mới; lần ghi tiếp theo tạo phiên bản hiện hành mới thay vì sửa snapshot cũ trực tiếp. Vì vậy, Proxy trên loại storage này không nhất thiết phải thu hồi quyền ghi sau mỗi lần tạo output như cách quản lý các bảng nội bộ. Nhưng quyền ghi vẫn cho phép tạo phiên bản mới, không ngăn mọi thay đổi lên bảng hiện hành và cũng không giữ lịch sử vô hạn. Hãy giới hạn ai được ghi và ai được đổi retention theo khả năng của engine. [Tài liệu kiểm soát đồng thời của Delta Lake](https://docs.delta.io/concurrency-control/) mô tả snapshot và commit; retention quyết định snapshot cũ còn khôi phục được bao lâu.

Dù dùng cách nào, thứ tự an toàn vẫn là **tạo bản mới → kiểm tra → công bố cổng → dọn bản cũ khi hết thời gian cần giữ**. Chỉ chuyển cổng sau khi output hoàn chỉnh; không thu hồi bản cũ khi reader còn dùng nó, rollback còn cần nó, hoặc thời hạn retention chưa kết thúc. Nếu reader có thể truy cập thẳng file hoặc bảng nội bộ, nó có thể bỏ qua cổng và thấy dữ liệu chưa công bố; quyền đọc cũng phải theo cùng ranh giới.

## 20. Bảng so sánh các pattern

| Cách ghi | Ranh giới chạy lại | Điểm mạnh | Điều phải bảo vệ |
| --- | --- | --- | --- |
| Fast Metadata Cleaner | Bảng/partition được truncate hoặc tạo lại | Reset nhanh một đơn vị đã định trước | Độ hạt, khoảng trống khi xóa/tạo, metadata và reader |
| Data Overwrite | Vùng hoặc partition được thay bằng snapshot | Kết quả chạy lại dễ xác định | Predicate chính xác, xung đột writer, snapshot đầu vào mới đủ |
| Merger | Dòng được nhận diện bằng khóa | Cập nhật entity mà không thay cả bảng | Khóa duy nhất, thứ tự phiên bản, tombstone và nguồn đã khử trùng |
| Stateful Merger | Bảng cùng state ánh xạ execution–version | Có thể phục hồi trước backfill rồi phát lại | Snapshot còn giữ, state cập nhật sau commit, version thực |
| Keyed Idempotency | Một lần phát sinh có khóa ổn định | Retry có thể nhận diện cùng hiệu ứng | Khóa bất biến và phạm vi giữ dedup |
| Transactional Writer | Một transaction hoặc task | Reader tránh thấy nửa commit | Phạm vi transaction và định danh retry |
| Proxy / immutable publication | Phiên bản dataset và pointer/manifest | Tạo riêng rồi công bố ở ranh giới rõ | Reader đi qua proxy, quyền bất biến, retention/rollback |

**Chọn nhóm pattern theo dữ liệu đầu vào.** Phần tổng kết chương gợi ý một lối đi ngắn. Nếu mỗi lần chạy đều có thể dựng lại toàn bộ dataset, overwrite có thể thay snapshot cũ bằng bản tính mới. Nếu input chỉ chứa phần tăng thêm, Merger cập nhật bản ghi theo khóa. Các pattern overwrite/update thường dựa vào orchestration để kiểm soát lần chạy; với job streaming hoặc không có orchestration layer, có thể dựa vào idempotency key hay transaction ở database. Nếu một phiên bản đã công bố phải giữ nguyên, Proxy tạo bản mới rồi chuyển cổng truy cập.

Đây là cách chọn nhóm kỹ thuật, không phải guarantee giống nhau ở mọi engine. **Fast Metadata Cleaner còn đòi hỏi storage hỗ trợ metadata operation cần dùng**, như `TRUNCATE` hoặc `DROP`; tên pattern không làm cho các thao tác ấy tự có sẵn. Nếu storage không hỗ trợ phù hợp, chọn cách ghi đè dữ liệu hoặc pattern khác. Các pattern xử lý lỗi giúp giảm tác động của sự cố lên processing layer; bản thân chúng không bảo đảm dataset đúng ý nghĩa nghiệp vụ. Idempotency cũng cần đi cùng những pattern thiết kế giá trị dữ liệu ở các chương tiếp theo để tạo ra dataset hữu ích.

Các pattern có thể kết hợp. Ví dụ, tạo partition mới (overwrite vào vùng version riêng), xác minh nó, rồi đổi view; hoặc merge trong một transaction và ghi idempotency key vào cùng ranh giới commit. Sự kết hợp chỉ hữu ích khi ta có thể chỉ ra state nào được commit cùng nhau.

## 21. Ví dụ: backfill ngày 20/5 và thay đổi mới đến giữa lúc chạy

Giả sử partition `orders_2024_05_20` có 100 dòng. Lần chạy đầu đã được công bố. Ta phát hiện một lỗi transform và bắt đầu backfill lúc 10:00, đọc snapshot nguồn được tạo lúc đó gồm 102 dòng. Trong khi job đang tính, một writer khác ghi thêm một đơn hàng mới cho ngày 20/5; partition hiện có lúc 10:04 đã chứa 103 dòng. Job backfill hoàn tất lúc 10:05 và thay cả partition bằng 102 dòng từ snapshot cũ.

Kết quả commit có thể nguyên tử: reader thấy partition 103 dòng trước commit và partition 102 dòng sau commit, không thấy 50 dòng ở giữa. Nhưng đơn mới biến mất vì output backfill dựa trên snapshot cũ. Nếu hệ thống từ chối commit khi phát hiện conflict, ta cần đọc snapshot mới và tính lại; nếu cho phép overwrite, ta phải serialize writer hoặc đổi sang merge theo khóa/version phù hợp.

Giả sử phản hồi commit bị mất sau khi output 102 dòng đã có hiệu lực. Retry cùng snapshot sẽ ghi lại 102 dòng, không tạo thành 204 dòng — đó là idempotency của overwrite trong phạm vi snapshot ấy. Nó vẫn không khôi phục đơn mới thứ 103. Như vậy “retry không nhân đôi” và “không làm mất thay đổi concurrent” là hai thuộc tính khác nhau.

Nếu thay đổi nghiệp vụ là sửa đơn 42 chứ không phải thêm đơn mới, merge theo `order_id` có thể cập nhật đúng một entity. Nhưng nếu nguồn backfill chứa phiên bản cũ của đơn 42, merge vẫn có thể ghi lùi trạng thái; khi đó cần so sánh version/sequence hoặc phục hồi snapshot lịch sử phù hợp.

## 22. Khi nào overwrite toàn partition làm mất thay đổi mới?

Điều đó có thể xảy ra khi job đọc một snapshot cũ, một writer khác commit thay đổi vào cùng partition sau thời điểm đọc, rồi job đầu tiên thay toàn partition bằng output cũ mà không kiểm tra conflict hoặc phối hợp quyền sở hữu. Atomic commit chỉ bảo vệ tính toàn vẹn của từng phiên bản được công bố; nó không tự hợp nhất hai ý định ghi.

Để tránh mất dữ liệu, có thể khóa/serialize người ghi theo partition; dùng optimistic concurrency và tính lại sau conflict; merge theo khóa với version đơn điệu; hoặc ghi vào version riêng rồi công bố sau khi kiểm tra các thay đổi mới. Chọn cách nào phụ thuộc vào việc thay đổi concurrent có được phép tồn tại, có thể dựng lại từ source, và business rule ưu tiên phiên bản nào.

## 23. Quy trình ra quyết định trước một job retryable

Trước khi triển khai, hãy trả lời lần lượt: đơn vị nào được tính lại; input snapshot có được cố định không; thay thế hay merge; khóa có ổn định và duy nhất không; delete được biểu diễn ra sao; hai writer có thể đụng cùng vùng không; commit bao trùm task hay cả job; reader thấy output qua ranh giới nào; retry sau phản hồi mất nhận diện cùng lần chạy bằng cách nào; và dữ liệu cũ còn đủ để backfill sau retention không?

Nếu chưa trả lời được một câu, đừng gọi thao tác là “idempotent” chung chung. Viết guarantee hẹp hơn, ví dụ: “retry cùng snapshot sẽ thay đúng partition một cách ổn định; các writer khác phải bị serialize”. Câu này có thể kiểm tra được và nêu rõ phần mà hệ thống phải đảm nhiệm.

## 24. Tự kiểm tra

Một partition ngày 20/5 đang chứa 103 dòng. Backfill bắt đầu từ snapshot có 102 dòng; giữa lúc backfill chạy, một writer thêm đơn hàng thứ 104 vào partition. Job backfill commit sau cùng. Hãy giải thích khi nào output cuối có thể là 102, khi nào commit có thể bị từ chối, và tại sao transaction atomic không tự giữ lại dòng thứ 104.

**Lời giải.** Nếu hệ thống cho phép overwrite snapshot cũ mà không phát hiện conflict, output thành 102 dòng và dòng 104 bị mất. Nếu table format kiểm tra xung đột giữa snapshot đọc và trạng thái mới, commit có thể thất bại; job phải đọc lại trạng thái thích hợp rồi tính lại hoặc phối hợp với writer. Atomicity đảm bảo reader không thấy một nửa phiên bản, không đảm bảo hai writer tự hòa giải ý định của nhau. Một thiết kế merge cũng cần khóa và quy tắc version để tránh ghi đè giá trị mới bằng giá trị cũ.

## 25. Nguồn và phạm vi

Bài này diễn giải Chương 4, “Idempotency Design Patterns”, trong *Data Engineering Design Patterns*, PDF trang 185–258; gồm ví dụ, các hình 4-1 đến 4-10, bảng version và phần trade-off của bảy pattern. Các lệnh và tên tính năng cụ thể phụ thuộc sản phẩm. Khi áp dụng, đối chiếu tài liệu phiên bản đang chạy: [Delta Lake batch writes](https://docs.delta.io/delta-batch/) mô tả overwrite và `replaceWhere`; [Delta Lake MERGE](https://docs.delta.io/delta-update/) giải thích nhánh insert/update/delete và lỗi khi nhiều dòng nguồn khớp một dòng đích; [Snowflake INSERT](https://docs.snowflake.com/en/sql-reference/sql/insert) và [Databricks INSERT](https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-dml-insert-into) cho thấy phạm vi `INSERT OVERWRITE` khác nhau theo engine; [Apache Spark 4.3.0 save modes](https://spark.apache.org/docs/4.3.0/sql-data-sources-load-save-functions.html#save-modes) nói rõ generic `Overwrite` không khóa và không atomic; [Apache Flink FileSystem connector](https://nightlies.apache.org/flink/flink-docs-stable/docs/connectors/datastream/filesystem/) mô tả giới hạn của `FileSink`; [BigQuery load statements](https://docs.cloud.google.com/bigquery/docs/reference/standard-sql/load-statements) mô tả ghi đè toàn bảng hoặc partition; [BigQuery Jobs API](https://docs.cloud.google.com/bigquery/docs/reference/rest/v2/Job) ghi rõ write disposition; [BigQuery quotas](https://docs.cloud.google.com/bigquery/quotas) và [Amazon Redshift quotas](https://docs.aws.amazon.com/redshift/latest/mgmt/amazon-redshift-limits.html) nêu giới hạn theo từng dịch vụ/tài nguyên; [BigQuery time travel](https://docs.cloud.google.com/bigquery/docs/time-travel) và [Snowflake Time Travel](https://docs.snowflake.com/en/user-guide/data-time-travel) giải thích việc giữ dữ liệu lịch sử sau khi thay đổi hoặc xóa; [Apache Iceberg maintenance](https://iceberg.apache.org/docs/latest/maintenance/) mô tả snapshot expiration và dọn file. Tài liệu PostgreSQL 18 về [`DELETE`](https://www.postgresql.org/docs/18/sql-delete.html), [`TRUNCATE`](https://www.postgresql.org/docs/18/sql-truncate.html), [`DROP TABLE`](https://www.postgresql.org/docs/18/sql-droptable.html) và [routine vacuuming](https://www.postgresql.org/docs/18/routine-vacuuming.html) cho thấy chi phí quét, khóa, phụ thuộc view, MVCC và thu hồi chỗ khác nhau theo lệnh; [PostgreSQL transaction isolation](https://www.postgresql.org/docs/18/transaction-iso.html) mô tả visibility trong transaction; [Apache Kafka consumer configs](https://kafka.apache.org/41/configuration/consumer-configs/) giải thích `read_committed`, `read_uncommitted` và Last Stable Offset; [Apache Flink Kafka connector](https://nightlies.apache.org/flink/flink-docs-stable/docs/connectors/datastream/kafka/) ghi rõ checkpoint commit, độ trễ visibility và giới hạn transaction timeout của `KafkaSink`.

Các pattern trong chương là cách tổ chức pipeline, không phải tên gọi cho một guarantee giống nhau ở mọi engine. Hãy xác minh khả năng atomic commit, concurrent write, snapshot retention và transaction scope trong storage thực tế trước khi dựa vào chúng. Với session key theo thời điểm nhận, [Kafka 4.4 topic configuration](https://kafka.apache.org/44/configuration/topic-configs/#message.timestamp.type) phân biệt `CreateTime` mặc định với `LogAppendTime`; [ProducerRecord API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/producer/ProducerRecord.html) mô tả broker thay timestamp bằng giờ cục bộ khi append; [Kinesis Record API](https://docs.aws.amazon.com/kinesis/latest/APIReference/API_Record.html) mô tả `ApproximateArrivalTimestamp`, còn [Kinesis GetRecords](https://docs.aws.amazon.com/kinesis/latest/APIReference/API_GetRecords.html) cảnh báo timestamp này có thể không chính xác hoặc tăng tuần tự. Với `hash()` trong ví dụ Python, [tài liệu command line](https://docs.python.org/3.15/using/cmdline.html#cmdoption-R) giải thích hash của chuỗi được ngẫu nhiên hóa mặc định và không ổn định giữa các lần chạy. Để phân biệt exactly-once của engine với delivery của sink, [Spark 4.3.0 Structured Streaming](https://spark.apache.org/docs/4.3.0/streaming/real-time-mode.html#fault-tolerance) nêu built-in Kafka sink at-least-once; [Flink 2.3 Kafka connector](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/connectors/datastream/kafka/) mô tả transactional sink gắn với checkpoint.

Với publication bất biến, [S3 Object Lock](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html) bảo vệ object version theo retention hoặc legal hold; [Azure immutable storage](https://learn.microsoft.com/en-us/azure/storage/blobs/immutable-storage-overview) mô tả WORM policy; [Cloud Storage Bucket Lock](https://cloud.google.com/storage/docs/bucket-lock) khóa chính sách retention; [BigQuery time travel](https://docs.cloud.google.com/bigquery/docs/time-travel) nêu cửa sổ khôi phục hiện hành từ hai đến bảy ngày.

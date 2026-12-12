---
title: "Bulk operation và công việc bất đồng bộ"
category: "Go"
tags: ["golang", "api-design", "bulk-operations", "async-jobs", "http"]
description: "Thiết kế API xử lý nhiều mục: kết quả từng phần, job chạy nền, theo dõi tiến độ, retry và hủy đúng nghĩa."
updated: 2026-11-27
translationKey: "go/api-bulk-operations-and-async-jobs"
---

Một cửa hàng cần nhập vài nghìn sản phẩm từ file CSV. Nếu client gửi một request cho mỗi dòng, mạng và server phải xử lý hàng nghìn lượt gọi. Nếu gom cả file vào một request rồi giữ kết nối cho đến khi xử lý xong, client có thể chờ rất lâu và mất kết nối giữa chừng. Nếu API trả “đã nhận” nhưng file chưa được lưu bền vững, một lần khởi động lại server có thể làm công việc biến mất.

Muốn thiết kế đúng, ta phải trả lời hai câu riêng: **một yêu cầu chứa bao nhiêu đơn vị dữ liệu**, và **kết quả có được tạo xong trong thời gian của request hay không**. Bulk xử lý nhiều mục trong cùng một yêu cầu. Async tách thời điểm chấp nhận khỏi thời điểm hoàn tất. Hai lựa chọn này thường đi cùng nhau, nhưng không đồng nghĩa.

## 1. Bulk và async giải quyết hai vấn đề khác nhau

Bulk giảm số lần gọi bằng cách gộp nhiều mục vào một thao tác: nhập 500 sản phẩm, cập nhật một nhóm tài khoản, hoặc xóa nhiều bản ghi đã chọn. Async giúp API trả lời sớm khi một công việc mất nhiều thời gian, cần retry, hoặc cần được theo dõi sau khi kết nối ban đầu đã đóng.

Một bulk nhỏ có thể xử lý đồng bộ. Một phép tính rất tốn thời gian trên một mục có thể cần chạy async dù nó không phải bulk. Cũng có thể nhận một file lớn bằng async job rồi chia thành từng batch bên trong worker. Hãy chọn từng chiều theo tải, thời gian và trải nghiệm caller thay vì mặc định “nhiều dữ liệu thì luôn trả 202”.

*Designing Web APIs* minh họa lý do tách hai chiều này bằng việc lập chỉ mục file tải lên: request nhận file có thể kết thúc trước, còn phần phân tích và indexing chạy sau. Cùng chương đó mô tả bulk endpoint như một cách gộp nhiều thao tác cùng loại để giảm số HTTP round trip. Ví dụ Slack trong sách thay các lần gọi mời từng người vào channel bằng một request mang `channel` và danh sách `users`. Một request ít hơn có thể giúp server gom công việc, nhưng không tự bảo đảm database chịu ít thao tác hơn, toàn batch atomic hay chi phí mỗi item biến mất. Vì vậy vẫn cần giới hạn batch, quy tắc lỗi từng item, quyền trên từng đối tượng và chính sách retry như các phần dưới đây mô tả.

Ở thời điểm sách xuất bản, tác giả nêu Amazon SQS, dịch vụ hàng đợi tác vụ của Google và Celery như ví dụ công cụ để chuyển việc ra khỏi request. Đây là các lựa chọn minh họa lịch sử; hãy quyết định theo độ bền, thứ tự, retry, vận hành và khả năng hiện có của hệ thống, rồi kiểm tra tài liệu phiên bản đang dùng.

## 2. Chọn hợp đồng cho lỗi từng mục

Với một batch có nhiều mục, một mục sai không tự quyết định kết quả của cả batch. Hai hợp đồng phổ biến là:

| Hợp đồng | Kết quả khi một mục không hợp lệ | Hợp khi |
| --- | --- | --- |
| Tất cả hoặc không có gì | Không áp dụng mục nào; toàn batch bị từ chối | Các mục phải cùng đúng trong một ranh giới transaction thực sự |
| Kết quả từng phần | Áp dụng mục hợp lệ, trả lỗi gắn với từng mục sai | Các mục tương đối độc lập và caller cần sửa riêng phần lỗi |

Đừng gọi một batch là “atomic” chỉ vì nó đi qua một endpoint. Transaction trong cùng database có thể bảo vệ một nhóm ghi cục bộ; nó không tự bao trùm file store, email, payment provider hay service khác. Nếu các mục độc lập, kết quả từng phần thường phản ánh thực tế tốt hơn một lời hứa rollback không thể thực hiện.

Hãy hình dung một batch có 100 application, trong đó 99 hợp lệ và một application thiếu dữ liệu bắt buộc. All-or-nothing sẽ từ chối cả 100; điều đó hợp lý nếu toàn bộ nhóm cùng giữ một invariant nghiệp vụ hoặc phải commit như một đơn vị. Nếu từng application độc lập, rollback 99 mục chỉ vì mục thứ 100 sai có thể làm caller phải gửi lại phần lớn công việc. Khi ấy, kết quả từng phần và một lỗi gắn đúng item thường dễ phục hồi hơn. Đây là lựa chọn của business contract, không phải hệ quả tự động của việc gom request.

Hình 13.12 trong *The Design of Web APIs* minh họa việc gom nhiều thao tác cùng loại: body có thể mang một danh sách item để tạo, các cặp ID và dữ liệu cần cập nhật, hoặc một tập ID/filter cho thao tác xóa. Đây là các hình dạng request có thể chọn theo use case, không phải một schema bulk duy nhất. Với xóa theo filter, giới hạn phạm vi và số lượng trước khi chạy; một filter rộng ngoài ý muốn có thể biến thao tác tiện lợi thành xóa hàng loạt. Dù kết quả giữ nguyên thứ tự đầu vào, client vẫn nên ghép từng outcome bằng ID ổn định thay vì tin index mảng là danh tính.

Với kết quả từng phần, response có thể giữ thứ tự yêu cầu và trả status, header cùng body riêng cho mỗi item. Nếu mọi item cùng thành công hoặc cùng thất bại, một status tổng hợp kèm danh sách kết quả có thể đơn giản hơn. `207 Multi-Status` thuộc WebDAV và format chuẩn của nó dùng cấu trúc `multistatus` theo WebDAV; nó không tự định nghĩa một JSON schema cho bulk API thông thường. Nếu API trả JSON item-level, hãy mô tả shape, status và cách retry của nó trong contract thay vì giả định client hiểu ngữ nghĩa chỉ từ mã `207`.

Với all-or-nothing, server có thể trả một kết quả thành công đơn giản hoặc một tập lỗi tổng hợp nếu caller không cần status/header của từng item. Nhưng một request HTTP không làm nhiều side effect trở thành transaction. Hãy hứa rollback chỉ khi hệ thống có đúng ranh giới transaction cần thiết; nếu có service hoặc tác dụng phụ bên ngoài, cần nêu kết quả từng bước và cách phục hồi.

Response thành công cũng có thể cho caller chọn mức dữ liệu: không có model, model tối thiểu hoặc model tóm tắt. `Prefer: return=minimal` là preference được RFC 7240 đăng ký; các token như `model=none` hay `model=summarized` phải được xem là quy ước riêng của API trừ khi được chuẩn hóa. Server có thể trả `Preference-Applied` để nói preference nào đã dùng. Đừng bỏ nội dung lỗi cần để sửa item chỉ vì caller yêu cầu response thành công tối giản.

## 3. Mỗi mục cần danh tính ổn định

Thứ tự trong mảng không phải danh tính đáng tin cậy. Client có thể sắp xếp lại file hoặc gửi lại một phần. Mỗi mục nên mang một khóa nghiệp vụ ổn định, chẳng hạn SKU do đối tác quản lý, hoặc server trả về một item ID khi nhận job.

Kết quả nên nêu rõ item nào được tạo, cập nhật, bỏ qua hay từ chối. Nếu cùng một sản phẩm xuất hiện hai lần trong file, API phải quy định kết quả: lỗi trùng, mục sau ghi đè mục trước, hay dùng phiên bản mới nhất. Không để thứ tự tình cờ của worker quyết định dữ liệu cuối cùng.

Lỗi cấp request—JSON không đọc được hoặc file vượt giới hạn—khác với lỗi của một hàng đã phân tích được. Lỗi đầu tiên có thể từ chối toàn request trước khi tạo job; lỗi thứ hai có thể được ghi vào kết quả của riêng mục đó.

## 4. Phân biệt kiểm tra hình dạng với kiểm tra nghiệp vụ

Schema có thể mô tả rằng mỗi item cần một SKU và số lượng phải là số nguyên dương. Nhưng việc SKU có thuộc tenant hiện tại hay sản phẩm còn được phép nhập phụ thuộc vào trạng thái nghiệp vụ lúc xử lý. Hai bước này không thay thế nhau.

API có thể kiểm tra file và toàn bộ cấu trúc trước khi nhận job, rồi kiểm tra điều kiện nghiệp vụ theo từng item trong worker. Hoặc, nếu xử lý từng dòng là độc lập, API có thể lưu một phần kết quả validation rồi tiếp tục các mục còn lại. Hợp đồng phải nói rõ lỗi nào làm request bị từ chối, lỗi nào trở thành kết quả item, và khi nào side effect bắt đầu.

## 5. Chọn xử lý đồng bộ hay tạo job

Xử lý đồng bộ phù hợp khi kích thước batch có giới hạn, thời gian thực hiện dự đoán được và client có thể nhận kết quả trong timeout của các lớp mạng đang dùng. Nếu thời lượng thay đổi nhiều, phải gọi hệ thống bên ngoài, hoặc cần theo dõi/tiếp tục sau khi client rời đi, resource job thường dễ vận hành hơn.

Không có một ngưỡng số dòng chung cho mọi API. Chọn giới hạn dựa trên kích thước body, chi phí mỗi mục, timeout, memory, tải downstream và SLA. Một giới hạn 500 mục có thể ổn với dữ liệu nhỏ nhưng quá lớn nếu mỗi mục gọi ba hệ thống khác.

## 6. Ý nghĩa chính xác của 202 Accepted

**202 Accepted** nghĩa là request đã được chấp nhận để xử lý nhưng xử lý chưa hoàn tất. Theo RFC 9110, công việc có thể chưa bắt đầu và cuối cùng cũng có thể không được thực hiện; HTTP không có cơ chế gửi status code cuối của thao tác async ngược về response ban đầu.

Vì vậy, 202 không tự nói rằng file đã xử lý xong, job chắc chắn thành công, hay server chắc chắn sẽ hoàn tất. Đó là status của lần gọi chấp nhận. API cần thêm hợp đồng cho trạng thái công việc và URL hoặc cơ chế để caller đọc trạng thái ấy.

## 7. Biến công việc thành resource có thể đọc lại

Sau khi nhận job, trả một định danh và địa chỉ tra cứu, cùng trạng thái đầu tiên. Ví dụ:

~~~http
HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "jobId": "imp-8f2",
  "status": "queued",
  "statusUrl": "/v1/import-jobs/imp-8f2"
}
~~~

Tên trường và format trên là hợp đồng API do ta thiết kế, không phải body chuẩn bắt buộc của HTTP. Client đọc **GET /v1/import-jobs/imp-8f2** để xem trạng thái. Resource job có thể trả trạng thái hiện tại, số mục, thời điểm cập nhật và link đến kết quả. Đây là resource theo dõi; hàng đợi nội bộ không cần bị lộ cho client.

Cookbook Chương 7 §7.7 gắn mỗi job với một progress resource; `jobID` thường cũng là giá trị `correlation-id`, còn resource này gom metadata của job và từng task khi chúng chạy. Đây là convention của recipe. Resource trả lời câu hỏi “job đang ở đâu”; nó không thay log, trace hay lịch sử audit. Xem [workflow qua resource và action](/vi/notes/go/api-hypermedia-workflows-and-progress/) để biết cách liên kết nó với action của job.

Client có thể **polling** URL này theo khoảng thời gian hợp lý; cách này đơn giản nhưng tạo thêm request và có thể trả trạng thái đã cũ giữa hai lần đọc. Callback giúp server báo khi có kết quả mà không cần client hỏi liên tục, nhưng delivery có thể trễ, lặp hoặc thất bại. Vì vậy hãy giữ resource job làm nơi tra cứu trạng thái chuẩn, còn callback chỉ nên đánh thức client để đọc lại; callback cần xác thực và xử lý trùng an toàn.

RFC 7240 còn định nghĩa `Prefer: respond-async` để client bày tỏ rằng nó muốn server xử lý bất đồng bộ, và `Prefer: wait=10` để nêu khoảng chờ tối đa client mong đợi trước khi server cân nhắc xử lý async. Đây là **preferences**, server có thể không áp dụng; chúng không thay hợp đồng của operation hay ý nghĩa 202. Nếu việc áp dụng preference không thể suy ra từ response, `Preference-Applied` có thể báo preference nào đã được dùng. OpenAPI có thể mô tả callback gắn với operation, nhưng mô tả đó không tự cung cấp cơ chế giao nhận đáng tin cậy.

## 8. Tách trạng thái job khỏi trạng thái từng item

Job tổng thể có thể đi qua **queued**, **running**, **succeeded**, **completed_with_errors**, **failed**, **cancel_requested** và **canceled**. Hãy định nghĩa chuyển trạng thái hợp lệ. Chẳng hạn, job chỉ chuyển sang **canceled** sau khi worker đã ngừng nhận mục mới và đã ghi lại phần kết quả hoàn thành.

Mỗi item có trạng thái riêng như **pending**, **processing**, **succeeded**, **rejected**, **retrying** hoặc **failed**. Job có thể kết thúc bình thường nhưng một vài item bị từ chối; điều đó khác việc worker chết giữa chừng và chưa biết trạng thái của một thao tác ngoài hệ thống. Trạng thái tổng hợp nên giữ lại sự khác biệt đó.

## 9. “Đã nhận” cần có ranh giới bền vững

Hãy xác định điều gì phải đúng trước khi API trả 202. Nếu server chỉ tạo goroutine trong bộ nhớ rồi trả lời, process restart có thể làm mất job. Với công việc cần tồn tại qua restart, API nên ghi một record có thể phục hồi—hoặc gửi vào hàng đợi bền vững—trước khi coi job đã được chấp nhận theo hợp đồng của mình.

Nếu job record và message queue được ghi ở hai nơi khác nhau, một bên có thể thành công còn bên kia thất bại. Transactional outbox, queue làm nguồn sự thật, hoặc cơ chế dispatch có thể phục hồi là các cách giải quyết cần cân nhắc. Cookbook minh họa queue giữa HTTP interface và service; queue không tự làm cho thao tác ghi ở nhiều nơi trở thành atomic.

Response 202 cũng có thể bị mất sau khi record đã commit. Caller không biết server đã nhận hay chưa. Hãy dùng cùng một request identity/idempotency contract để lần gửi lại tìm ra đúng job cũ thay vì tạo job nhập trùng. Công bố phạm vi, payload fingerprint và retention của identity; xem bài về idempotency và concurrent updates.

### Queue và cluster phân phối việc, không thay thế ranh giới bền vững

Trong mô hình của Cookbook, HTTP interface ghi nhận yêu cầu rồi đưa message vào queue; worker đọc backlog và thực hiện task sau đó. Queue cho handler trả lời sớm trong khi công việc còn đang chạy. Ví dụ trong sách dùng `202 Accepted`, nhưng status đó chỉ nói yêu cầu đã được chấp nhận xử lý, chưa nói task đã chạy xong. Muốn lời hứa “đã nhận” sống qua restart, job record hoặc message phải được lưu bền vững trước khi API trả response.

Hãy để message mang đủ identity và thông tin để worker khác có thể tiếp tục, thay vì trỏ tới trạng thái chỉ tồn tại trong RAM của một process. Shared state nên có vòng đời và địa chỉ riêng; nhiều worker có thể đọc phần cần thiết từ resource đó. Cách này cho phép phân phối task trong cluster, nhưng mỗi lần giao lại message vẫn có thể lặp. Handler và side effect vì vậy vẫn cần identity ổn định, cách phát hiện trùng và đường xử lý kết quả chưa rõ.

Queue còn làm công việc đợi lâu hơn. Nếu job hết `jobMaxTTL` hoặc task hết `taskMaxTTL` trước khi worker lấy nó, cần tăng năng lực xử lý hoặc điều chỉnh giới hạn theo hợp đồng và thời gian chờ thực tế. Chỉ tăng TTL có thể khiến caller chờ lâu hơn; hãy theo dõi backlog và xác định trạng thái nào được công bố khi job chờ quá lâu.

Một cluster có thể nhận request qua một địa chỉ ổn định hoặc load balancer, rồi phân phối tới nhiều processing engine. Hình minh họa của Cookbook đặt khoảng 250 request/giây cho một engine và 750 cho ba engine. Đây là ví dụ trong sách để cho thấy cách scale-out, không phải cam kết rằng thêm máy luôn tăng throughput tuyến tính. Worker cùng đọc queue và có thể xử lý độc lập khi message và shared state được thiết kế phù hợp.

Cloud autoscaling có thể bổ sung máy khi tải tăng đột biến, nhưng việc cấu hình và chi phí không đơn giản. Một hàng đợi file cục bộ như thư mục `/requests` có thể minh họa ý tưởng, song mỗi máy chỉ thấy file của mình nếu không có một cơ chế lưu trữ và điều phối dùng chung; vì vậy cách đó không tự trở thành queue cho cluster. Trong production, đo tuổi và độ dài backlog, tốc độ xử lý, lỗi worker và giới hạn của database/service phụ thuộc trước khi quyết định scale.

## 10. Request ban đầu không phải vòng đời của worker

Trong Go, context của incoming HTTP request bị hủy khi client đóng kết nối, hủy request, hoặc handler kết thúc. Nếu worker chạy nền tiếp tục dùng context đó, nó có thể bị hủy ngay sau khi handler trả 202.

Context của request phù hợp cho việc đọc body và tạo/ghi nhận job trước khi phản hồi. Sau khi công việc đã được bàn giao bền vững, worker cần context thuộc vòng đời của worker/process và deadline riêng cho từng bước. Endpoint hủy job ghi một yêu cầu hủy bền vững; nó không thể quay ngược để thay đổi context của request đã kết thúc.

## 11. Đặt trách nhiệm vào đúng lớp trong Go

Handler giải mã HTTP, giới hạn body, gọi use case và ánh xạ kết quả sang status/body. Use case quyết định quy tắc batch, identity, trạng thái job và khi nào được xem là đã nhận. Repository lưu job, item và kết quả. Worker điều phối xử lý, retry và dừng tại ranh giới an toàn.

Struct request, item và job chỉ giữ dữ liệu. Không đặt validation nghiệp vụ, chuyển trạng thái, truy vấn queue hay gọi service khác thành method trên DTO/model. Interface nên mô tả thao tác mà use case cần; không tạo framework tổng quát nếu một dependency nhỏ nói đủ ý.

~~~go
import "context"

type ImportItem struct {
    ExternalID string `json:"externalId"`
    Name       string `json:"name"`
    PriceCents int64  `json:"priceCents"`
}

type ImportRequest struct {
    Items []ImportItem `json:"items"`
}

type JobAccepted struct {
    JobID     string `json:"jobId"`
    Status    string `json:"status"`
    StatusURL string `json:"statusUrl"`
}

type ImportStarter interface {
    Start(ctx context.Context, requestKey string, input ImportRequest) (JobAccepted, error)
}
~~~

Các struct trên không tự thi hành quy tắc. JSON tags ánh xạ tên field Go sang tên field trong payload. Handler đọc request key từ hợp đồng đã công bố và truyền nó cùng context vào use case. Use case chỉ trả JobAccepted sau khi đã hoàn tất bước ghi nhận mà API coi là đủ để nhận công việc.

## 12. Worker xử lý từng mục ở ranh giới có thể phục hồi

Worker không nên giữ hàng nghìn mục trong một transaction dài nếu không cần thiết. Với mỗi nhóm hoặc item, lưu kết quả trước khi chuyển sang phần kế tiếp. Nếu process dừng, hệ thống cần biết mục nào đã commit, mục nào còn pending và mục nào đang ở trạng thái không chắc chắn.

Trình tự khái quát:

1. Claim job hoặc một batch bằng cơ chế có thể phục hồi.
2. Đọc các item chưa hoàn tất theo thứ tự đã công bố.
3. Kiểm tra yêu cầu hủy trước khi bắt đầu một item mới.
4. Xác thực nghiệp vụ và chạy side effect với identity ổn định.
5. Ghi kết quả item cùng checkpoint; cập nhật số liệu job.
6. Khi hết item, kết thúc ở succeeded, completed_with_errors hoặc trạng thái lỗi phù hợp.

Checkpoint không phải bằng chứng rằng mọi side effect bên ngoài đã thành công. Nếu worker mất kết nối sau khi provider đã thực hiện thao tác nhưng trước khi ghi kết quả, cần idempotency ở biên đó hoặc bước đối soát.

## 13. Giới hạn concurrency và xác định thứ tự

Tăng số worker có thể giảm thời gian chờ, nhưng cũng làm tăng áp lực lên database, file store và dịch vụ ngoài. Đặt giới hạn đồng thời toàn hệ thống và theo tenant/đối tác nếu cần. Nếu các mục có quan hệ phụ thuộc, xử lý song song có thể làm sai kết quả; thứ tự phải là một phần của contract hoặc được loại bỏ bằng thiết kế dữ liệu.

Giữ các goroutine có điểm dừng rõ ràng. Khi worker bị hủy hoặc hết deadline, các thao tác con phải tôn trọng context; gửi tín hiệu dừng không làm I/O tự dừng. Chỉ chạy song song các mục độc lập và có giới hạn, thay vì tạo một goroutine cho mỗi dòng trong file.

## 14. Retry phải xét side effect, không chỉ mã lỗi

Lỗi mạng hoặc timeout không chứng minh request downstream chưa tạo side effect. Retry an toàn cần thao tác idempotent hoặc request identity được downstream hiểu. Retry ở cấp job có thể chạy lại item đã thành công; vì vậy phải theo dõi trạng thái item và dedupe theo khóa ổn định.

Chỉ retry lỗi tạm thời, có giới hạn số lần và thời gian, giãn cách giữa các lần thử, và ghi nhận attempt cuối. Lỗi dữ liệu không hợp lệ thường cần caller sửa, không phải thử lại cùng input. Nếu quá giới hạn, lưu lỗi cuối và đưa item/job vào đường xử lý thủ công hoặc dead-letter đã định nghĩa.

Không nhập chung “số lần thử” với “số item”. Một item có thể được thử nhiều lần nhưng chỉ được tính là thành công một lần. Idempotency ở request ban đầu ngăn tạo job trùng; idempotency tại từng side-effect ngăn worker lặp lại tác dụng. Đây là hai ranh giới khác nhau.

### Recipe 7.16: chọn retry có giới hạn và hợp với operation

Một kết nối bị ngắt chỉ cho biết client chưa nhận được response; nó không cho biết server đã tạo side effect hay chưa. Vì thế, câu hỏi đầu tiên không phải “mã lỗi nào thì thử lại?” mà là “nếu request ban đầu đã thành công, gửi lại cùng ý định có gây tác dụng lần nữa không?”. GET, PUT và DELETE được HTTP định nghĩa là idempotent theo intended effect; POST thì không tự có bảo đảm này. Một endpoint vẫn có thể viết sai semantics của method, nên kiểm tra cách nó thật sự thay đổi dữ liệu. Với operation không idempotent, hãy dùng identity/dedup contract như idempotency key, hoặc bằng chứng đáng tin rằng request chưa được áp dụng.

Recipe chia retry thành các cách chờ có trade-off khác nhau:

| Cách retry | Cách chờ | Khi có thể phù hợp | Rủi ro cần kiểm soát |
| --- | --- | --- | --- |
| Exponential backoff (EBO) | Tăng khoảng chờ sau mỗi lần thất bại; ví dụ sách bắt đầu 2 giây rồi tăng lên 4 và 16 giây. | Tương tác máy–máy có thể chờ lâu hơn để hạ áp lực lên dependency. | Phải đặt trần tổng thời gian và số lần thử. |
| Incremental backoff (IBO) | Tăng khoảng chờ theo giá trị đã cấu hình; ví dụ minh họa là 4, 8 rồi 16 giây. | Khi muốn lịch chờ dễ cấu hình và dự đoán. | Tên gọi và ví dụ trong sách không đủ để xác định công thức cho mọi implementation; ghi rõ recurrence thật. |
| Regular interval retry (RIR) | Thử lại theo một khoảng cố định, chẳng hạn mỗi 3 giây. | Một policy đơn giản khi lưu lượng và số worker đã được kiểm soát. | Nhiều instance cùng thử một nhịp có thể tạo đợt tải đồng bộ. |
| Immediate retry (IR) | Thử lại ngay, nhưng chỉ vài lần. | Mất kết nối rất ngắn ở gateway hoặc cụm nhiều node. | Lặp ngay quá nhiều lần gần như không cho dependency thời gian phục hồi. |
| Randomized retry (RR) | Chọn ngẫu nhiên một thời gian chờ trong một khoảng có trần; ví dụ sách dùng tối đa 15 giây. | Phá nhịp đồng bộ giữa nhiều client/instance. | Có thể khiến một request chờ lâu hơn trường hợp lỗi chỉ kéo dài vài giây. |

Sách xem response ban đầu là một tín hiệu để quyết định: lỗi 4xx thường cần sửa request, còn một số 5xx hoặc mất kết nối có thể là tạm thời. Đây là heuristic của recipe, không phải quy tắc “mọi 5xx đều retry”: 501 chẳng hạn cho biết chức năng không được hỗ trợ, còn 503 mới mô tả tình trạng tạm thời và có thể kèm `Retry-After`. Hãy lập allowlist theo operation, lỗi và trạng thái side effect; với response 429 hoặc tín hiệu rate limit, chỉ retry theo contract của dependency. Không gửi lại payload lỗi y nguyên chỉ vì có giới hạn lần thử.

Cấu hình theo từng service interface hoặc workflow, thay vì bật một policy mạnh cho toàn hệ thống. Recipe gọi tên các trường `Method`, `Max-Retries`, `Max-Wait-Seconds`, `Starting-Value-Seconds` và `Increment-Value-Seconds`. Ghi rõ `Max-Retries` tính số lần thử lại sau request đầu hay tổng số attempts; đặt cả trần thời gian chờ, timeout mỗi attempt và deadline tổng của operation. Nếu dependency trả `Retry-After`, tính thời gian đó vào budget, không để nó vượt deadline đã hứa với caller.

Các lần retry nối tiếp cộng dồn độ trễ. Theo phép tính minh họa trong sách, ba request tuần tự qua gateway lỗi, mỗi request có ba lượt và mỗi lượt có thể chờ tới 10 giây, có thể cộng thành khoảng 90 giây chỉ riêng thời gian chờ; thời gian thực thi từng request còn cộng thêm. Các nhánh chạy song song thường bị giới hạn bởi nhánh chậm nhất, nhưng vẫn có thể cùng lúc gây tải cho dependency; ví dụ trong sách cho thấy độ trễ tối đa vẫn có thể lên tới 30 giây. Với giao diện cho người dùng, EBO có thể khiến thời gian chờ cảm nhận quá dài; Cookbook gợi ý IR để thử nhanh rồi dừng sớm, nhưng chỉ lặp vài lần. Workflow hỗ trợ `JobMaxTTL`/`taskMaxTTL` có thể dùng chúng để đặt ngân sách tổng; một timeout của từng request riêng lẻ không thay thế deadline toàn job.

Khi hết retry, báo HTTP status cuối và chi tiết request cần thiết theo contract; chỉ đưa ra phần an toàn, không trả token hay dữ liệu nhạy cảm. Ghi attempt/status/đích cần thiết vào log nội bộ để điều tra; không đưa header xác thực, body nhạy cảm hay log nội bộ vào progress resource cho consumer. Nếu log cho thấy một dependency luôn làm hệ thống retry, sửa kết nối hoặc thay dependency thay vì che lỗi bằng thêm lượt thử. Retry quá dày còn có thể bị service đích xem như hành vi gây quá tải.

HTTP định nghĩa điều kiện lặp an toàn cho method; lịch EBO/IBO/RIR/IR/RR trong recipe là policy của ứng dụng/workflow. RFC 9110 còn khuyên không tự động phát lại method không idempotent nếu client không thể chứng minh semantics an toàn hoặc request trước chưa được áp dụng, và cảnh báo về việc tự retry một lần retry đã thất bại. Vì vậy, đừng để browser, SDK, gateway, worker và job runner mỗi lớp tự retry không giới hạn: chọn một nơi sở hữu policy và đặt giới hạn tổng thể.

## 15. Hủy là yêu cầu dừng, không phải rollback

Client có thể yêu cầu dừng bằng một action riêng trên job. API có thể ghi **cancel_requested** và trả URL/trạng thái để theo dõi. Worker kiểm tra tín hiệu ở những ranh giới an toàn—chẳng hạn trước khi nhận batch tiếp theo—rồi chuyển job thành **canceled** khi đã ngừng.

Nếu 400 item đã được commit trước khi hủy được xử lý, hủy không tự xóa 400 thay đổi đó. Một item đang gọi payment provider có thể đã thành công dù client thấy timeout. Trả lại số mục đã xong, còn lại, lỗi và trạng thái đang đối soát. Chỉ cung cấp undo/compensation nếu nghiệp vụ có thao tác bù riêng; không gọi nó là rollback nguyên tử.

Hãy quyết định cách xử lý cuộc đua với hoàn tất: nếu job đã xong, hủy báo “đã quá muộn” cùng kết quả cuối; nếu vẫn đang chạy, hủy là yêu cầu đang chờ. Gửi nhiều lần yêu cầu hủy nên cho kết quả nhất quán, nhưng semantics đó là hợp đồng ứng dụng cần công bố.

### Recipe 7.17: hoàn tác trực tiếp hay trì hoãn trước khi ghi?

“Undo” là một operation mới nhằm đảo một tác dụng trước đó; nó không làm transaction đã commit quay ngược thời gian. Với CRUD đơn giản trong một service, Cookbook đề xuất ghi lịch sử thao tác vào vùng lưu trữ bền vững, gắn nó với `contextId`, rồi công bố action undo nhận identity đó. Lịch sử cần giữ đủ dữ liệu để khôi phục, có thời hạn hợp lệ, và chỉ người có quyền thực hiện các thao tác nền mới được gọi đường undo. Khôi phục một record sau DELETE còn cần lưu nội dung cũ; nếu resource đã bị sửa tiếp, validator như ETag/If-Match giúp tránh xóa thay đổi mới.

Cách thứ hai là chưa thực hiện write ngay: xếp operation vào lịch chạy sau một khoảng ngắn, rồi công bố action để caller hủy lịch đó trước khi side effect được commit. Ví dụ trong sách cập nhật customer, order và product sau năm giây; `cancelUpdate` xóa lịch chờ. Đây là “hủy trước khi chạy”, không phải rollback sau commit. Trong hệ thống production, lịch chạy cần được lưu bền vững để process restart không làm mất action hoặc chạy action hai lần; một timer trong RAM chỉ phù hợp với minh họa nhỏ.

Trì hoãn hữu ích khi nhiều service cần đổi cùng lúc hoặc không có thao tác đảo an toàn, vì caller có một khoảng ngắn để sửa quyết định. Đổi lại, mọi write có undo phải chịu thêm độ trễ, nên chỉ dùng khi business và SLO cho phép. Lời gọi undo phải kiểm tra quyền trên tất cả resource/service liên quan; hiển thị một nút undo không cấp thêm quyền và một service không hỗ trợ reverse thì có thể khiến toàn bộ workflow chỉ hoàn tác được một phần. Với các side effect đã commit ở nhiều hệ thống, cần workflow compensation có trạng thái và đường xử lý lỗi riêng.

Độ trễ cũng cộng dồn qua chuỗi service. Cookbook ước tính ví dụ nhiều bước phụ thuộc nhau có thể mất khoảng 15–30 giây nếu mỗi service thêm vài giây chờ trước khi ghi; đây là ước tính cho ví dụ, không phải số đo hay bảo đảm chung. Khoảng chờ đó thường không hợp với thao tác người dùng cần thấy ngay, nhưng có thể chấp nhận trong một batch chạy qua đêm. Hãy tính tổng thời gian chờ của cả workflow thay vì chỉ nhìn timeout của từng request riêng lẻ.

Ví dụ HTML của sách trả `202 Accepted` khi lệnh được lên lịch, nhưng `202` không bắt buộc cho mẫu delayed undo này. API có thể dùng status phù hợp với hợp đồng và biểu diễn được công việc đã lên lịch. Các action, field và thời hạn trong Cookbook là lựa chọn ứng dụng, không phải chuẩn HTTP.

## 16. Progress hữu ích nhưng không được giả chính xác

Resource tiến độ nên cho caller biết job đang ở đâu, gần nhất cập nhật lúc nào, bao nhiêu item hoàn tất và cách lấy kết quả. Nếu cung cấp phần trăm, định nghĩa mẫu số. Tốc độ xử lý hoặc thời điểm dự kiến kết thúc chỉ hữu ích khi cách tính và độ bất định được nói rõ; đừng tạo ETA chính xác giả khi các item có chi phí khác nhau hoặc hệ thống chưa đủ dữ liệu. Tỷ lệ số hàng đã xử lý không tự dự đoán đúng thời gian còn lại; đừng đưa 80% chỉ vì tám trong mười bước nội bộ đã chạy nếu khối lượng mỗi bước chênh lệch lớn.

Tách status job khỏi log debug. Chỉ trả thông tin đủ cho caller sửa hoặc quyết định bước tiếp theo. Không phát tán query, token, dữ liệu cá nhân, stack trace hoặc body request của service nội bộ. Cookbook đề xuất resource tiến độ riêng và cảnh báo không dùng nó thay trace log.


### Resource tiến độ giữ thông tin cần thiết để theo dõi

Recipe 7.7 minh họa metadata job như `jobID`, URL job, mô tả, trạng thái (`pending`, `working`, `completed`, `failed`), thời điểm tạo/cập nhật UTC và `jobMaxTTL`. Metadata task gồm `taskID`, URL, mô tả, trạng thái, thời điểm bắt đầu/dừng, `taskMaxTTL` và `taskMessage`. Một progress resource có thể cho caller biết task nào xong, task nào còn chạy và lần cập nhật gần nhất; khi job hoàn tất, sách khuyên archive các progress record nếu cần xem lại.

`taskMessage` có thể chứa các dòng tiến độ và attempt. Sách cũng nêu khả năng lưu HTTP URL, header, body cùng response status/header/body, nhưng nội dung đó có thể chứa token, dữ liệu cá nhân hoặc logic nội bộ. Response cho consumer nên giữ phần tóm tắt cần để quyết định bước tiếp theo; chi tiết chẩn đoán đặt trong hệ thống quan sát được bảo vệ và chỉ cấp cho người có quyền. Progress resource nên được tạo theo media type phù hợp, có link refresh và gợi ý freshness/cache. Ví dụ `Cache-Control: max-age=10000, public` trong sách là một lựa chọn minh họa; chỉ dùng cache công khai khi representation thực sự an toàn và không phụ thuộc danh tính caller.

Trong mẫu workflow, task là một bước như kiểm tra tín dụng; bulk item là một bản ghi đầu vào được xử lý. Hai cấp này có thể cùng xuất hiện trong một job, nên cần định nghĩa riêng trạng thái của job, workflow task và từng item thay vì ghép chúng thành một bộ đếm.

Cookbook khuyên giữ progress resource tập trung vào trạng thái và phản hồi cần thiết, tránh dùng nó làm nơi lưu trace/debug nội bộ. Cũng nên cân nhắc kỹ trước khi đặt link restart, rollback hoặc các action quản trị khác vào resource tiến độ: nếu workflow được điều khiển bằng code/DSL, các link bổ sung có thể tạo hai đường điều khiển không nhất quán.

Polling cũng cần một nhịp hợp lý. Nếu job thường mất vài phút, hỏi trạng thái liên tục mỗi giây tạo tải mà ít tăng độ hữu ích; dùng khoảng chờ có backoff và jitter, đồng thời cho client biết thời điểm cập nhật gần nhất. Sách gợi ý dùng `Retry-After` trên response đọc tiến độ để khuyên client chờ thêm. RFC 9110 §10.2.3 mô tả header này cho response `503` và redirect; nếu API dùng nó như một gợi ý riêng trên `200 OK`, phải ghi rõ hành vi mở rộng và kiểm tra client có hiểu hay không.

### Trace của Cookbook: 202 kèm progress resource

Recipe 7.15 minh họa một response trì hoãn bằng resource có thể đọc lại. Request ban đầu bắt đầu hoặc xếp công việc rồi nhận `202 Accepted`, kèm liên kết tới tài liệu đang theo dõi và, nếu có, action hủy. Trong ví dụ, `PUT /services/compute-results` trả `202` cùng `Link` tới `/services/compute-results/{id}` với gợi ý refresh 60.000 ms và link `cancel`. Đây là hợp đồng riêng của ví dụ; nếu thiết kế API thật, chọn `POST` tạo job hay `PUT` vào URI đã biết theo đúng semantics tạo/thay thế và bảo đảm retry không nhân đôi công việc.

Tài liệu theo dõi có thể chứa `identifier`, `acceptedURL`, `completedURL`, `failedURL`, `description`, khoảng `refresh` tính bằng milliseconds, `percentCompleted`, `status`, cùng `dateCreated`, `dateUpdated` và `dateEstimated` theo UTC. Đây là các field của recipe, không phải schema hay header chuẩn HTTP. Phần trăm là tín hiệu tiến độ; ngày dự kiến chỉ là ước lượng. API phải định nghĩa các trạng thái được phép chuyển và tránh báo một phần trăm chính xác giả.

Client dùng `GET` theo khoảng refresh được công bố để đọc representation mới. Khi `status` đổi từ `working` sang `completed` hoặc `failed`, response có thể công bố link tới resource kết quả hoặc lỗi tương ứng; response theo dõi vẫn có thể trả `200 OK` vì chính việc đọc status đã thành công. Tên action trong sơ đồ như `goAccepted`, `goCompleted`, `goFailed`, `goHome` và `doCancel` là affordance của ví dụ, không phải method HTTP, status code hay relation đã được đăng ký. Server chỉ nên đưa ra action hợp lệ cho trạng thái và quyền hiện tại.

Cancellation phù hợp hơn với phép tính có thể dừng an toàn. Nếu worker đã ghi side effect, hủy không tự hoàn tác chúng; cần phân biệt yêu cầu cancel, công việc đã dừng và compensation. Giữ metadata thay đổi thường xuyên như `status`, `percentCompleted` và `dateUpdated` trong representation thay vì nhồi vào header: dữ liệu động trong header làm cache phức tạp. Chỉ để các link ổn định trong `Link` khi hợp đồng cần và đặt freshness/revalidation phù hợp cho response poll.

### Chọn polling và chế độ đồng bộ/bất đồng bộ

`Prefer` cho phép client nêu cách xử lý mong muốn, không biến mong muốn thành cam kết. RFC 7240 đăng ký `respond-async` và `wait`; server có thể bỏ qua preference, còn `Preference-Applied` cho biết preference đã được áp dụng. `Prefer: respond-async` phù hợp khi client muốn server trả sớm thay vì giữ request chờ. `wait=n` đề nghị chờ tối đa số giây chỉ định, nhưng không bảo đảm job sẽ xong trong khoảng đó. Dù lựa chọn nào, client vẫn cần biết nơi đọc trạng thái và kết quả.

Ví dụ trong sách dùng `Prefer: response=synchronous` và `Prefer: response=asynchronous` để chọn giữa response hoàn tất với `201 Created` và job đang chạy với `202 Accepted`. Đây là vocabulary ứng dụng của ví dụ, không phải hai preference đã đăng ký trong IANA. Nếu API chọn cách này, cần công bố chính xác token, phạm vi client được dùng và fallback khi không thể xử lý đồng bộ; nếu mục tiêu là yêu cầu xử lý async, ưu tiên token chuẩn `respond-async` khi semantics phù hợp.

## 17. Kết quả cần đọc được sau khi worker kết thúc

Một job hoàn tất nên giữ tổng số item, số thành công, bị từ chối, thất bại và bỏ qua; thời gian bắt đầu/kết thúc; cùng link để đọc chi tiết lỗi. Nếu danh sách hàng nghìn lỗi quá lớn cho một response, phân trang hoặc tạo file kết quả có thời hạn.

GET resource job có thể trả HTTP 200 vì việc đọc trạng thái đã thành công, trong khi trường trạng thái cho biết job nghiệp vụ đã failed. Đừng biến kết quả của thao tác nền thành lỗi của lần GET kiểm tra tiến độ. Tách status HTTP của request hiện tại khỏi state của công việc được biểu diễn.

Quy định thời gian giữ job và kết quả, quyền truy cập, khả năng tải lại, và cách nhận biết kết quả đã hết hạn. Xóa resource kết quả không nên làm caller tưởng rằng công việc chưa từng chạy.

## 18. Giới hạn tài nguyên là một phần của hợp đồng

Batch lớn tạo chi phí cho cả server và hệ thống downstream. Đặt giới hạn rõ cho kích thước file/body, số item mỗi request, độ dài trường, số job đang chạy, concurrency, dung lượng lưu kết quả, thời gian chạy và tần suất tạo job. Giới hạn theo nhu cầu và chi phí; rate limit chung có thể chưa đủ nếu một item gọi nhiều provider.

Trong Go, **http.MaxBytesReader** giúp giới hạn body đang đọc. Giới hạn tại handler không thay thế kiểm tra số item, memory của parser, quota tenant hay giới hạn phía worker. OWASP API Security liệt kê upload size, số phép toán trong một request và số record trả về như các giới hạn cần cân nhắc để giảm cạn kiệt tài nguyên.

Đôi khi request tốt nhất là request không cần gửi. Nếu server đã sở hữu quy tắc vòng đời, chẳng hạn tự hết hạn một bản nháp bỏ dở sau khoảng thời gian công bố, đừng buộc client chạy tác vụ định kỳ chỉ để thông báo điều server có thể tự suy ra. Cách này chỉ đúng khi việc hết hạn thật sự là quy tắc sản phẩm, có thể audit và thông báo cho người dùng; nó không thay thế một thao tác xóa mà người dùng cần kiểm soát hoặc cần kết quả tức thời.

## 19. Nhận file lớn mà không giữ mọi byte trong RAM

Với file lớn, có thể tách upload ra thành bước staging: client tải file lên vùng lưu có giới hạn; API kiểm tra metadata/checksum rồi nhận request tạo job trỏ đến upload đó. Chỉ worker có quyền truy cập mới đọc file. Xóa file tạm theo thời hạn và xử lý lỗi giữa upload với submit.

Đây là một thiết kế mẫu, không phải yêu cầu HTTP. File nhỏ có thể đi thẳng trong request; nhưng parser phải dừng đúng giới hạn, và API phải nói rõ encoding, định dạng, quy tắc tiêu đề, cách xử lý dòng trùng và phiên bản schema. Nếu tạo job sau upload thất bại, client cần biết file vẫn tồn tại hay cần tải lại.

## 20. Ví dụ: nhập 1.000 sản phẩm

Giả sử file có 1.000 dòng. API cho phép nhiều nhất 10.000 dòng và 20 MB; mỗi item có ExternalID ổn định. Mặc định là kết quả từng phần. Trước khi tạo job, server xác minh caller, upload ownership, checksum, định dạng và giới hạn. Job được tạo dưới tenant đã xác thực, không theo tenant do body tự khai.

~~~http
POST /v1/import-jobs
Idempotency-Key: "catalog-import-2026-11-01-a7"
Content-Type: application/json

{
  "uploadId": "upl-4c9",
  "sha256": "…",
  "mode": "partial"
}
~~~

Server lưu job và thông tin dispatch bền vững. Khi đã thỏa hợp đồng tiếp nhận, server trả:

~~~http
HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "jobId": "imp-8f2",
  "status": "queued",
  "statusUrl": "/v1/import-jobs/imp-8f2",
  "acceptedItems": 1000
}
~~~

## 21. Theo dấu từ lúc nhận đến kết quả cuối

Worker đọc file theo nhóm có giới hạn, ví dụ 200 dòng. Nó xác thực từng mục, cập nhật sản phẩm hợp lệ và lưu kết quả theo ExternalID. Sau khi xử lý đủ, job có thể có 994 mục thành công và 6 mục bị từ chối. Resource trạng thái ghi **completed_with_errors**; endpoint kết quả trả 6 lý do có thể sửa, không cần gửi lại 994 mục đã hoàn tất.

| Giai đoạn | Trạng thái | Ý nghĩa |
| --- | --- | --- |
| API lưu được job | queued | Request đã được nhận theo contract; chưa nói worker đã chạy |
| Worker claim job | running | Đang xử lý item; tiến độ là quan sát tại thời điểm đọc |
| Hết file, có item lỗi | completed_with_errors | Công việc kết thúc; caller còn mục cần sửa |
| Client đọc status URL | HTTP 200 | Lần đọc status thành công; state nằm trong representation |

Nếu response 202 bị mất, caller gửi lại cùng idempotency key và cùng payload trong thời hạn đã công bố. API trả cùng job imp-8f2 hoặc trạng thái của nó, không tạo lần import thứ hai. Nếu key giống nhưng payload khác, API áp dụng quy tắc key reuse đã công bố và không âm thầm chạy công việc khác dưới identity cũ.

## 22. Điều kiện đổi: client hủy giữa chừng

Giả sử 620 sản phẩm đã được ghi, worker đang bắt đầu nhóm tiếp theo thì nhận cancellation request. Worker không lên lịch thêm nhóm mới và lưu 620 thành công, số lỗi hiện có cùng số dòng chưa chạy. Job kết thúc ở trạng thái hủy có kết quả một phần theo contract đã công bố.

Nếu một call tới provider đã gửi nhưng chưa nhận response, trạng thái của item có thể chưa rõ. Worker không nên đánh dấu item “chưa chạy” chỉ vì context bị hủy. Hãy tra cứu bằng identity, retry theo quy tắc idempotency hoặc đưa vào reconciliation. Hủy ngăn phần việc tương lai ở ranh giới hỗ trợ; nó không xóa side effect đã commit.

## 23. Mô tả cả đường thành công lẫn lỗi trong OpenAPI

OpenAPI mô tả các response có thể có của operation. Tài liệu nên khai báo rõ **202** lúc nhận job: body, schema, status URL, thời điểm job được tạo bền vững, có thể tạo trùng khi retry hay không, và các lỗi đồng bộ như file sai hoặc vượt giới hạn.

Tài liệu **GET job** riêng các state queued/running/succeeded/completed_with_errors/failed/canceled và schema kết quả. Tài liệu endpoint hủy nói rõ nó chỉ ghi nhận yêu cầu hay xác nhận job đã dừng. JSON Schema giúp mô tả cấu trúc payload và các ràng buộc hình dạng; nó không thay validation nghiệp vụ hoặc quy tắc transition của job.

## 24. Thiết kế cả flow, không chỉ từng endpoint

Một operation có thể dễ gọi nhưng chuỗi operation vẫn gây phiền cho client. Hãy nhìn từ use case hoàn chỉnh: caller phải gọi những bước nào, có phải gửi cùng dữ liệu nhiều lần không, có phải biến output của bước trước thành input phức tạp cho bước sau không, và có lỗi nào server có thể ngăn từ sớm không?

DWA khuyên tối ưu flow sau khi đã làm rõ data và operation. Flow tốt thường ít bước, cho caller bắt đầu ở bước phù hợp, cung cấp dữ liệu có ích cho bước kế tiếp và dùng mẫu nhất quán giữa các use case tương tự. Tối ưu không có nghĩa dồn mọi thứ vào một endpoint: một operation vẫn cần tên, input, output và ranh giới nghiệp vụ mà người dùng đoán được.

Có thể rà flow bằng cách đặt các bước nghiệp vụ cạnh các operation API rồi hỏi lần lượt:

| Dấu hiệu trong flow | Câu hỏi cần đặt ra | Hướng cải thiện có thể phù hợp |
| --- | --- | --- |
| Cùng một dữ liệu được đọc nhiều lần | Hai bước có đang trả cùng một tập dữ liệu không? | Dùng lại kết quả đã có hoặc bỏ lần đọc dư. |
| Client biến output thành input cho lần gọi kế | Caller phải lọc, ghép hay tính lại điều server đã biết không? | Trả dữ liệu có ích cho use case hoặc tạo operation theo use case. |
| Bước sau thường thất bại vì điều đã biết ở bước trước | Có thể lọc lựa chọn hoặc trả giới hạn ngay từ đầu không? | Đưa điều kiện liên quan vào bước tìm kiếm, giúp caller tránh thử-sai. |
| Giao diện buộc người dùng đi theo một thứ tự | Các bước có thực sự phụ thuộc nhau không? | Cho phép bước tùy chọn và để client bắt đầu tại điểm phù hợp. |
| Các flow giống nhau dùng quy ước khác nhau | Caller có thể đoán cách gọi tương tự không? | Chuẩn hóa mẫu phân trang, upload, xác thực và phản hồi. |
| Một operation chung chứa quy tắc của nhiều nghiệp vụ | Bộ lọc và dữ liệu trả về còn thuộc đúng khái niệm của resource không? | Giữ operation chung trong phạm vi domain hoặc tạo operation chuyên biệt có tên rõ. |

Ví dụ thuê xe trong Chương 10 bắt đầu bằng sáu bước: tạo yêu cầu thuê, tìm cửa hàng, thêm cửa hàng vào yêu cầu, tìm xe trong cửa hàng, thêm xe, rồi kiểm tra yêu cầu. Flow này vừa bắt caller gọi những bước chuẩn bị không phải lúc nào cũng cần, vừa buộc giao diện theo một thứ tự. Có thể rút gọn thành tìm xe phù hợp trên nhiều cửa hàng rồi thuê xe; caller đã biết cửa hàng hoặc xe có thể bỏ qua bước tìm kiếm. Operation tìm kiếm nên cung cấp giới hạn thuê tối đa và khả năng lọc xe còn trống trong khoảng ngày cần thiết. Nhờ vậy, lần thuê sau tránh một lỗi có thể dự đoán và caller không phải tự tính lại lịch còn trống từ nhiều kết quả.

Đây là tối ưu cho use case thuê xe, không có nghĩa mọi chức năng tìm xe phải chỉ phục vụ thuê. Nếu API cũng hỗ trợ mua xe, việc trộn xe cho thuê và xe bán trong cùng một operation có thể khiến tên, kết quả và lựa chọn trở nên khó hiểu. Mục tiêu là bỏ round trip, xử lý trùng và lỗi có thể ngăn; mỗi bước còn lại vẫn phải thể hiện đúng việc người dùng đang làm.

## 25. Ví dụ chuyển tiền: bớt xử lý ở client nhưng giữ đúng phạm vi

Flow ban đầu của ví dụ ngân hàng yêu cầu liệt kê tài khoản nguồn, liệt kê beneficiary, liệt kê tài khoản lần nữa để chọn đích, rồi chuyển tiền. Client phải loại tài khoản bị khóa, ghép danh sách, suy ra nguồn/đích có hợp lệ không và tính khoảng tiền cho phép. Gọi lại cùng một danh sách tài khoản làm thêm việc mà không thêm thông tin.

Hãy nhìn riêng vào dữ liệu mà từng bước cần. Một API có thể cung cấp `GET /transfer-sources` để lấy các nguồn đủ điều kiện và `GET /transfer-sources/{accountId}/destinations` để lấy đích phù hợp với một nguồn. `accountId` là danh tính ổn định, tái sử dụng được; client không phải gọi một endpoint đọc chi tiết nguồn nếu đã có đủ dữ liệu để chọn đích. Kết quả đích có thể là tài khoản hoặc beneficiary, nhưng phải là những lựa chọn hợp lệ với nguồn được chọn. Trả một danh sách gộp mọi tài khoản và mọi beneficiary rồi bắt client ghép lại sẽ đưa logic nghiệp vụ trở về phía caller.

Operation chuyên biệt cũng có thể trả dữ liệu đã tính theo use case. Ví dụ, khoảng tiền chuyển được phụ thuộc vào số dư nguồn, loại tài khoản đích, hồ sơ người dùng và tổng số tiền đã chuyển trong 30 ngày. Server có thể trả khoảng hợp lệ cho từng nguồn–đích thay vì buộc client tải số dư, hạn mức và dữ liệu nhạy cảm khác rồi tự tính. Đây là dữ liệu dẫn đường cho bước chuyển tiền, không phải lời hứa rằng trạng thái tài khoản sẽ không đổi trước lúc ghi.

Nhưng phải giữ operation trong đúng phạm vi domain. Thêm một bộ lọc chuyển tiền vào operation tài khoản chung có thể làm ranh giới khó hiểu; một operation riêng như danh sách nguồn chuyển tiền có thể rõ hơn. Ngược lại, đừng tạo một operation khổng lồ trả mọi thông tin về tài khoản, user, beneficiary và giao dịch nếu các khái niệm đó không cùng một nhiệm vụ. Aggregation hữu ích khi nó loại bỏ bước vô ích mà vẫn giữ contract dễ giải thích.

Có hai mục tiêu cần cân bằng. Chuỗi operation riêng có thể diễn đạt rõ từng bước nhưng ép giao diện chọn nguồn trước, đích sau, rồi mới nhập số tiền. Một operation tổng hợp có thể trả các cặp nguồn–đích hợp lệ và khoảng tiền để ứng dụng cho người dùng chọn theo thứ tự phù hợp. Cách tổng hợp này có ích khi các dữ liệu cùng phục vụ một use case và giúp tránh tổ hợp sai; nó không phải lý do để gom mọi tài khoản, beneficiary và giao dịch vào một response. Giảm bước gọi mà làm operation khó đoán hoặc buộc mọi consumer dùng chung một flow cứng nhắc thì chưa phải flow tốt.

## 26. Lưu dần dữ liệu không đồng nghĩa chạy job nền

Ví dụ mở tài khoản trong DWA ban đầu buộc client nhập dịch vụ, chi nhánh, thẻ rồi thông tin chủ tài khoản theo một thứ tự cố định. Người dùng bỏ ngang trước bước cuối thì ngân hàng có thể chưa có email để liên hệ. Một flow linh hoạt hơn tạo hồ sơ nháp với thông tin tối thiểu cần thiết, rồi cho phép cập nhật các phần còn lại theo thứ tự phù hợp với client.

Điểm bắt đầu cần thu thập dữ liệu thiết yếu để hệ thống tiếp tục được flow—ví dụ email để liên hệ nếu người dùng dừng giữa chừng. Sau khi tạo application và nhận ID, client có thể bổ sung dịch vụ, chi nhánh, thẻ và thông tin chủ tài khoản theo thứ tự phù hợp với UI. Tính linh hoạt vẫn phải tôn trọng phụ thuộc thật của nghiệp vụ: nếu một field cần một field khác để được diễn giải đúng, API phải công bố điều kiện đó. Thiết kế không nên tạo thứ tự giả chỉ vì các operation tình cờ được triển khai nối tiếp.

Dữ liệu lưu một phần vẫn phải hợp lệ ở từng field. **INCOMPLETE** nghĩa là còn thiếu dữ liệu cần cho bước hoàn tất; nó không cho phép lưu địa chỉ sai định dạng hay loại thẻ không được hỗ trợ. Đây là hai câu hỏi khác nhau: “giá trị đã gửi có hợp lệ không?” và “đã có đủ giá trị để hoàn thành chưa?”. Representation của application có thể trả trạng thái cùng danh sách dữ liệu còn thiếu để client hiển thị ngay, thay vì gọi một operation `Validate` sau mỗi lần cập nhật.

Chọn method theo ý nghĩa của representation và contract. `POST` có thể khởi tạo application; `PUT` thay thế representation đầy đủ của application tại URI đã biết; `PATCH` áp dụng một thay đổi từng phần theo định dạng patch đã thỏa thuận. Không nên gửi một body chỉ có vài field bằng `PUT` rồi ngầm hiểu rằng các field không có trong body được giữ lại—đó là semantics gần với `PATCH`, không phải thay thế đầy đủ. Việc dùng method nào không quyết định application đã đủ dữ liệu hay chưa.

Hãy gộp operation lưu dữ liệu khi chúng cùng quản lý một đối tượng nghiệp vụ. Một tập operation `Initiate`, `Update`, `Read` và `Validate` xoay quanh account application có thể giúp client thêm hoặc sửa dịch vụ, chi nhánh, thẻ và holder data mà không cần một endpoint riêng cho từng mảnh. Danh sách dịch vụ, chi nhánh và thẻ vẫn có thể là các operation riêng vì chúng là những catalog độc lập; gộp chúng vào một response không làm flow dễ hiểu hơn và còn khiến lọc dữ liệu phức tạp.

Tách việc lưu, kiểm tra tính đầy đủ và xác nhận hoàn tất. Người dùng có thể cần xem lại toàn bộ application trước khi gửi cuối. Nếu representation đã báo trạng thái cùng các field còn thiếu, client không cần chạy `Validate` sau mọi lần lưu; bước xác nhận cuối vẫn có thể kiểm tra lại điều kiện nghiệp vụ vì trạng thái có thể đổi. Thiếu field là trạng thái bình thường của một bản nháp; field sai vẫn bị từ chối.

Hỗ trợ đường một bước và đường nhiều bước khi consumer thật sự cần cả hai. Client đã có đủ dữ liệu có thể tạo application hoàn chỉnh bằng một request; UI dài có thể bắt đầu partial application rồi lưu dần. Contract có thể dùng một resource với cờ `completion`, hoặc tách resource nháp và resource chính thức. Nếu dùng cờ, phải giải thích rõ default, dữ liệu bắt buộc và kết quả của từng mode. Nếu dùng hai resource, thao tác hoàn tất có thể tạo application chính thức và trả `201 Created` cùng `Location`; một contract khác có thể trả `303 See Other` để hướng client đọc resource đích. Chọn một cách chuyển trạng thái rõ ràng, để client luôn biết ID nào cần tiếp tục dùng.

Các mẫu này là lựa chọn thiết kế của API, không phải yêu cầu bắt buộc phải dùng hai resource hay một cờ query. `201` xác nhận resource mới đã được tạo và `Location` nhận diện resource đó; `303` chỉ dẫn client truy xuất một resource khác để nhận kết quả gián tiếp. Nội dung response cho 3xx phụ thuộc contract; đừng dựa vào giả định rằng mọi redirect đều phải rỗng.

Việc lưu nháp giải quyết cách thu thập input. Async job giải quyết cách thực thi công việc đã được chấp nhận sau khi input sẵn sàng. Một hồ sơ đang điền dở không phải job đang chạy, và job đang xử lý cũng không phải màn hình draft để người dùng tiếp tục chỉnh dữ liệu.

## 27. Đừng nhầm ba kiểu công việc nhiều bước

| Mẫu | Câu hỏi nó giải quyết | Nhịp thời gian |
| --- | --- | --- |
| Thao tác theo lô | Làm sao gửi nhiều mục trong một thao tác? | Có thể ngắn hoặc dài |
| Job chạy nền | Làm sao nhận việc ngay và đọc kết quả sau? | Thường dài hơn request |
| Hồ sơ đang hoàn thiện / form lưu từng phần | Làm sao thu thập dữ liệu dần trước khi submit cuối? | Có thể kéo dài theo người dùng |

Cookbook phân biệt form lưu từng phần với WIP kéo dài qua nhiều bước hoặc nhiều người; cả hai khác job đã nhận để worker xử lý. DWA nhắc thiết kế cả flow: bỏ call lặp, tránh buộc client xử lý dữ liệu không cần thiết, nhưng không gộp những operation khác phạm vi nghiệp vụ. Bài workflow qua resource và action sẽ đi sâu vào shared state, mô tả workflow, tiến độ và compensation.

Cookbook Recipe 7.10 cụ thể hóa kiểu hồ sơ này thành một tài liệu WIP bền vững với các action tạo, đọc, cập nhật, chia sẻ, hủy và submit; mỗi bước có thể được biểu diễn bằng resource riêng cập nhật cùng work document. Việc nhiều người nhập dữ liệu hoặc chờ bên thứ ba vẫn là vòng đời thu thập input. Chỉ sau `submitWIP`, hệ thống mới chuyển sang khâu xem xét/xử lý; nếu khâu đó chạy nền thì nó tạo một job riêng. Vì thế, WIP là ví dụ phân biệt quan trọng, không phải một biến thể của bulk job.

Phần tiếp theo cho thấy WIP có thể được archive sau khi hoàn tất hoặc bỏ dở, được lọc theo người nhận việc/hạn xử lý, và được trình bày như một document duy nhất cho client máy hoặc nhiều tab cho người dùng. Archive không tự nói rằng dữ liệu đã bị xóa; API cần định nghĩa retention, quyền mở lại và khả năng reuse. Những chi tiết này mở rộng vòng đời của draft, không biến nó thành job.

Recipe 7.12 bổ sung một flow ngắn hơn: client lưu form theo từng phần rồi gửi `finalSubmit` khi đã điền xong. Form vẫn là dữ liệu đang thu thập, chưa phải công việc nền đã được nhận. Nếu lần submit cuối kích hoạt xử lý dài, API cần công bố job/progress riêng sau transition đó; không nên suy ra job chỉ từ việc form được lưu nhiều lần.

## 28. Trả lời câu hỏi vận dụng

**202 Accepted đã hứa hoàn tất phần việc nào?** Nó chỉ cho biết API đã nhận request để xử lý, trong khi việc xử lý chưa hoàn tất tại thời điểm phản hồi. HTTP không đảm bảo request cuối cùng sẽ được thực hiện. API phải công bố riêng điều kiện tiếp nhận bền vững, cách đọc trạng thái cuối, hành vi retry, thời hạn giữ kết quả và ý nghĩa của cancellation.

Trong thiết kế ví dụ, API chỉ trả 202 sau khi job cùng cơ chế dispatch đã được ghi bền vững. Caller có thể theo dõi URL của job. Đó là lời hứa trong hợp đồng của API cụ thể này, không phải bảo đảm mà RFC tự cung cấp. Nếu client timeout trước khi đọc response, nó vẫn cần một identity ổn định để tìm lại đúng job.

## 29. Tự kiểm tra thiết kế

- Hợp đồng đã nói rõ batch là tất cả-hoặc-không-gì hay có kết quả riêng từng mục chưa?
- Mỗi item có identity ổn định để sửa và retry riêng không?
- Server đã ghi bền vững công việc trước khi trả 202 chưa?
- Gửi lại request có thể tạo job hoặc side effect trùng không?
- Caller có thể đọc trạng thái, kết quả, lỗi và thời điểm hết hạn không?
- Context của request có bị dùng nhầm làm vòng đời worker không?
- Cancellation có hiệu lực tại ranh giới nào, và các mục đã commit được báo ra sao?
- Đã giới hạn byte, số mục, thời gian, concurrency, quota và tải downstream chưa?

### Bài tập 10.1: đặt lịch khám

Flow mẫu của bài tập liệt kê toàn bộ bác sĩ bằng `GET /doctors`, đọc cả slot trống lẫn slot đã bận bằng `GET /doctors/{doctorId}/slots`, rồi `PATCH` slot đã chọn với thông tin bệnh nhân. Hãy rà nó như một use case hoàn chỉnh: caller có cần mọi bác sĩ và mọi slot không, có thể lọc theo chuyên khoa/thời gian/khu vực không, và giao diện có nhất thiết phải bắt người dùng chọn bác sĩ trước khi xem lịch không?

Một thiết kế có thể tìm bác sĩ theo tiêu chí, chỉ trả slot còn trống trong khoảng ngày cần khám, rồi tạo appointment bằng một operation thể hiện hành động đặt lịch. Khi ghi, server phải kiểm tra lại slot vì kết quả tìm kiếm chỉ phản ánh trạng thái tại thời điểm đọc; người khác có thể vừa giữ slot đó. Nếu slot không còn hợp lệ, API trả kết quả có thể xử lý để client chọn lại. Đây là một cách phân tích bài tập, không phải một URI duy nhất cho mọi hệ thống đặt lịch. Nếu slot được xem là resource có vòng đời riêng thì contract có thể khác; điều quan trọng là operation cuối cùng phải bảo vệ invariant “mỗi slot chỉ được đặt theo quy tắc cho phép” ngay lúc ghi.

### Bài tập 10.2: báo giá cải tạo

Flow trong bài tập tạo quote rỗng, khai báo số phòng, rồi xử lý từng phòng theo chuỗi: thêm phòng, đặt kích thước, tình trạng hiện tại, khả năng tiếp cận và dịch vụ cần làm. Chỉ khi phòng trước đã điền xong mới được thêm phòng tiếp theo. Sau đó client mới có thể mô tả dự án; bước ước tính chi phí và thời gian lại thất bại nếu chưa có mô tả.

Vấn đề không chỉ là số request. Flow bắt người dùng đi theo thứ tự mà màn hình có thể không dùng: người dùng có thể biết dịch vụ cần làm trước khi đo xong mọi phòng, hoặc muốn bổ sung thông tin một phòng rồi quay lại phòng khác. Một phòng chưa hoàn chỉnh lại chặn việc tạo phòng kế tiếp. Số phòng đã khai báo tạo thêm một điều kiện phải đồng bộ với danh sách thực tế. Các lỗi vì thế thường xuất hiện muộn: vượt giới hạn phòng khi thêm, thiếu dữ liệu khiến không thêm được phòng tiếp, chưa đủ phòng hoặc chưa mô tả đủ khiến không lưu được mô tả dự án, rồi estimate mới báo thiếu mô tả.

Các operation kiểu “đặt trường này một lần” còn khiến việc lưu lại sau timeout hoặc sửa câu trả lời trở nên khó hiểu. Bài tập minh họa các thao tác kích thước, tình trạng và khả năng tiếp cận bằng `PUT`, nhưng lại nói request thất bại nếu giá trị đã được đặt. HTTP định nghĩa `PUT` theo ý định thay thế representation của resource; tính idempotent nói rằng gửi lặp lại cùng request không làm trạng thái cuối khác đi, chứ không bắt buộc mọi lần trả cùng status code. Vì vậy, phản hồi lỗi ở lần gọi sau không tự nó chứng minh API vi phạm idempotence, nhưng nó khiến caller khó phân biệt “lần trước đã lưu rồi nhưng response bị mất” với “giá trị thật sự xung đột”. Nếu nghiệp vụ cấm sửa sau khi chốt, hãy công bố trạng thái đã khóa và điều kiện chuyển trạng thái rõ ràng. Nếu còn cho sửa, hãy định nghĩa cách thay thế an toàn và cách client nhận biết kết quả khi retry.

Một cách thiết kế lại là xem quote như một bản nháp có thể đọc và sửa:

1. `POST /quotes` tạo bản nháp và trả về `quoteId`.
2. `POST /quotes/{quoteId}/rooms` thêm một phòng cùng những dữ liệu người dùng đã biết; nếu UI cần tạo phòng trước khi có chi tiết, resource phòng có thể bắt đầu ở trạng thái thiếu dữ liệu.
3. `PATCH /quotes/{quoteId}/rooms/{roomId}` bổ sung một phần thông tin phòng theo định dạng patch đã công bố. Nếu client có representation đầy đủ của phòng, `PUT` có thể thay thế representation đó.
4. `PATCH /quotes/{quoteId}` cập nhật mô tả hoặc số phòng dự kiến khi người dùng nhập được; API chỉ giữ trường “số phòng dự kiến” nếu nó mang ý nghĩa riêng, còn nếu chỉ lặp lại số phần tử thì có thể suy ra từ danh sách phòng.
5. `GET /quotes/{quoteId}` trả trạng thái bản nháp cùng các đường dẫn còn thiếu, chẳng hạn phòng nào thiếu kích thước hay mô tả dự án. Mỗi giá trị đã gửi vẫn phải hợp lệ; trạng thái chưa hoàn chỉnh không phải lý do để chấp nhận dữ liệu sai.
6. `POST /quotes/{quoteId}/estimate` kiểm tra các điều kiện cần cho việc ước tính và trả estimate hoặc danh sách thiếu sót có thể xử lý. Nếu phép tính đủ nhanh, đây vẫn là request thông thường. Chỉ biến nó thành job nền khi thời gian xử lý thực tế cần một vòng đời bất đồng bộ; bản nháp đang được người dùng điền không phải job.

Ranh giới phụ thuộc cần dựa trên nghiệp vụ: dịch vụ phải gắn với một phòng đã tồn tại, nhưng điều đó không tự buộc phòng trước phải hoàn tất mới được tạo phòng sau. Mô tả dự án có thể được nhập trước hoặc sau danh sách phòng nếu không có quy tắc thực tế ngăn cản. Estimate cần đủ dữ liệu để tính, nhưng client không nên phải đoán dữ liệu nào còn thiếu từ chuỗi lỗi rải qua từng endpoint. Bài tập không quy định một thiết kế URI duy nhất; hãy giữ lại các điều kiện thật, bỏ các cổng tuần tự không giúp bảo vệ chúng.

Khi hoàn thiện lời giải, tự hỏi: phần nào trong thứ tự hiện tại là phụ thuộc nghiệp vụ, phần nào chỉ là trình tự triển khai? Người dùng có thể sửa câu trả lời và gửi lại sau timeout không? Representation của quote có chỉ ra chính xác phòng hoặc trường nào còn thiếu không? Estimate có thực sự lâu đến mức cần theo dõi job không? Những câu trả lời này quyết định API nên lưu draft thế nào, thay vì chỉ đổi nhiều endpoint thành một endpoint lớn.

## 30. Bài tập chương 14.3: phân tích media nhiều bước

Đề bài mô tả một API nhận file âm thanh hoặc video, chạy một hay nhiều lượt phân tích, cho chọn nhiều loại tác vụ, rồi trả kết quả theo từng tác vụ. Một lượt xử lý có thể mất từ một giây đến một phút cho mỗi phút media. Một operation đồng bộ nhận file Base64 và danh sách task dễ gặp timeout, giữ request/response lớn trong bộ nhớ, phải gửi lại cùng file cho mỗi lượt, và khó biểu diễn kết quả từng phần nếu một tác vụ lỗi còn tác vụ khác đã xong. Base64 còn làm phần biểu diễn tăng xấp xỉ một phần ba trước overhead JSON.

Một phương án là tách ba vòng đời. Client tải media một lần vào upload resource hoặc storage được ủy quyền; API kiểm tra metadata, kích thước, quyền và checksum. Sau đó client tạo analysis job tham chiếu upload cùng các task đã chọn. Server trả `202 Accepted` và URL job sau khi request cùng trạng thái dispatch đã được lưu bền vững; retry tạo job cần identity hoặc idempotency key để tìm lại đúng yêu cầu. Job có trạng thái tổng thể và trạng thái riêng từng task, nên caller biết task nào đang chạy, hoàn tất, thất bại hoặc cần retry.

Mỗi task giữ kết quả có schema phù hợp; artifact lớn được trả qua resource/file riêng thay vì nhúng Base64 vào status response. Lượt phân tích tiếp theo trên cùng media có thể tham chiếu upload còn hiệu lực thay vì truyền byte lại. Callback hoặc event chỉ báo state có thể đã đổi; `GET` job vẫn là nguồn sự thật để kiểm tra trạng thái và lấy kết quả. Contract cần quy định retention/xóa media, giới hạn kích thước, quyền tải output và thời hạn kết quả.

Đây là lời giải suy luận từ yêu cầu bài tập, không phải đáp án chính thức của nhà xuất bản.

### Đối chiếu lời giải Appendix 18: tách file khỏi job phân tích

Lời giải Exercise 14.3 đề xuất tải file một lần thành file resource (`POST /files`), rồi tạo processing task riêng bằng `POST /processing-tasks` với `fileId` và các analysis được chọn. Service báo hoàn tất qua callback; consumer đọc kết quả ở `/processing-tasks/{processingId}/results` và lấy file đã sinh qua `/files/{fileId}`. Như vậy, upload, bắt đầu xử lý, thông báo hoàn tất, đọc kết quả và tải file là các khả năng riêng, có thể retry hoặc mở rộng độc lập. Nếu các loại phân tích thực sự là capability riêng, có thể thay operation tổng quát bằng operation có tên theo từng công việc. Callback chỉ là thông báo; resource kết quả vẫn là nơi lấy trạng thái và representation đáng tin cậy.

## 31. Nguồn đọc và phạm vi

- *RESTful Web API Patterns and Practices Cookbook*, chương 7, Recipes 7.16–7.17, PDF vật lý pp.411–418 (R0411): tính an toàn khi retry, các lịch retry có giới hạn, cấu hình theo service, ranh giới giữa log nội bộ và progress resource, ngân sách thời gian cộng dồn, cùng undo trực tiếp/trì hoãn. Tên chiến lược, field cấu hình và response `202` của ví dụ là pattern ứng dụng, không phải yêu cầu HTTP.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), §§9.2.2, 10.2.3, 15.6.1–15.6.5: idempotency của method và giới hạn retry, `Retry-After`, cùng sự khác nhau giữa các response lỗi server.


- RESTful Web API Patterns and Practices Cookbook, Chương 7 §7.10, PDF vật lý pp.374–378 (in pp.350–354; R0371): WIP là tài liệu thu thập input bền vững qua nhiều lần gọi/người tham gia; action share/cancel/submit và resource con được phân biệt với job bắt đầu chạy sau submit.
- RESTful Web API Patterns and Practices Cookbook, Chương 7 §7.10 tiếp nối, PDF vật lý pp.379–381 (R0379): archive, lọc theo assignedTo/dueDate và form nhiều tab là chi tiết vòng đời/trình bày WIP; ghi chú này chỉ dùng chúng để làm rõ ranh giới với job nền.
- RESTful Web API Patterns and Practices Cookbook, Chương 7, Recipe 7.12, PDF vật lý pp.387–390 (R0387): form lưu từng phần và `finalSubmit` là vòng đời thu thập dữ liệu; job/progress chỉ cần khi bước xử lý sau đó được nhận để chạy nền.

- *The Design of Web APIs, Second Edition*, Chương 14 §§14.7.1–14.7.4, physical PDF pp.391–394: polling/progress, callback để tránh polling, callback trong OpenAPI và lựa chọn cách xử lý với `Prefer`; token `response=synchronous/asynchronous` là ví dụ ứng dụng.
- *The Design of Web APIs, Second Edition*, Chương 14 §§14.8–14.8.2 và summary, physical PDF pp.394–397: chọn REST, event-driven, SSE, WebSocket, GraphQL hoặc gRPC theo luồng dữ liệu, consumer, môi trường và trade-off.
- *The Design of Web APIs, Second Edition*, Exercise 14.3, physical PDF pp.397–398: media analyzer nhiều loại task và nhiều lượt; phương án trên không phải lời giải chính thức.
- [IANA HTTP Preferences Registry](https://www.iana.org/assignments/http-parameters): kiểm tra `respond-async`, `wait` và token đã đăng ký; đối chiếu lại ngày 27/11/2026.
- [RFC 9110 §10.2.3 — Retry-After](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3): semantics cho response `503` và redirection; dùng trên response `200` cần được mô tả như quy ước API.

- RESTful Web API Patterns and Practices Cookbook, chương 7: workflow, shared state, resource tiến độ, WIP, partial form submit, 202 Accepted, retry, undo, queue/cluster và workflow proxy. Đây là các mẫu thiết kế; header, vocabulary và trạng thái trong ví dụ của sách không tự trở thành chuẩn HTTP.
- RESTful Web API Patterns and Practices Cookbook, chương 7, Recipe 7.7 mở đầu, PDF vật lý p.362 (in trong sách p.338; đọc ở R0355): mỗi job có thể gắn với resource tiến độ theo job ID, thường cùng giá trị correlation ID; trang này chỉ mở pattern, còn giải thích polling/progress/callback được tổng hợp từ các trang đã đọc tiếp theo.
- RESTful Web API Patterns and Practices Cookbook, chương 7, Recipe 7.7, PDF vật lý pp.363–366 (in pp.339–342; R0363): job/task metadata, task message và giới hạn bảo mật, representation/cache/freshness, archive progress, giới hạn của việc đưa log nội bộ hay action quản trị vào resource này.
- RESTful Web API Patterns and Practices Cookbook, chương 7, Recipe 7.15, PDF vật lý pp.405–410 (R0403): 202 cho work chưa xong, progress document, refresh interval, percent/status/timestamps, link hoàn tất/thất bại/hủy, trace polling và giới hạn cancellation/cache; tên action/field là vocabulary ví dụ, không phải chuẩn HTTP.
- The Design of Web APIs, ấn bản thứ hai, chương 10: operation flow gọn, linh hoạt, hạn chế lỗi và cách lưu dữ liệu từng phần. Ví dụ ngân hàng và thuê xe cho thấy cách cân bằng phạm vi operation với nhu cầu của caller.
- *The Design of Web APIs, Second Edition*, Chương 13 §§13.7.1–13.7.7, PDF pp.359–363, Hình 13.12–13.14: hình dạng request bulk, tránh call client không cần thiết, outcome từng phần hoặc all-or-nothing, response theo item, lựa chọn body và scope capability. Ví dụ response/token là pattern API trừ khi tiêu chuẩn HTTP định nghĩa riêng.
- *The Design of Web APIs, Second Edition*, Chapter 13 summary, PDF p.365: recap of `207 Multi-Status` and scoping bulk behavior; see RFC 4918 below for the narrower WebDAV meaning of 207.
- [RFC 4918 §11.1 — Multi-Status](https://www.rfc-editor.org/rfc/rfc4918.html#section-11.1): `207 Multi-Status` của WebDAV và semantics response `multistatus` hướng XML; RFC này không định nghĩa format JSON bulk dùng chung.
- *The Design of Web APIs, Second Edition*, §14.7: các cách bắt đầu và theo dõi công việc dài như polling, callback và preference cho xử lý bất đồng bộ. Locator này được đọc trong W069 và định tuyến sang bài này.
- *Designing Web APIs*, ấn bản thứ hai, chương 6, PDF pp.103, 109: indexing file tải lên như ví dụ cho công việc tốn thời gian chạy ngoài request; endpoint bulk Slack giảm round trip khi mời nhiều người. Đây là ví dụ của sách, không phải cam kết rằng bulk luôn giảm tải database.
- [RFC 9110 §15.3.3: 202 Accepted](https://www.rfc-editor.org/rfc/rfc9110.html#name-202-accepted): request đã được nhận nhưng chưa hoàn tất; HTTP không gửi trạng thái cuối của công việc async qua response ban đầu.
- [RFC 9110 §§9.2.2, 9.3.3–9.3.4, 15.3.2, 15.4.4](https://www.rfc-editor.org/rfc/rfc9110.html): tính idempotent của method, semantics của POST/PUT, resource được tạo với `201 Created`, và `303 See Other` để truy xuất kết quả ở resource khác.
- [RFC 5789 §§2–2.2: PATCH Method for HTTP](https://www.rfc-editor.org/rfc/rfc5789.html): PATCH áp dụng thay đổi từng phần; định dạng patch và cách xử lý lỗi phải được xác định rõ.
- [RFC 7240: Prefer Header for HTTP](https://www.rfc-editor.org/rfc/rfc7240.html): `respond-async`, `wait` và `Preference-Applied`; preference không phải bảo đảm server phải áp dụng.
- [Go 1.27.4 context package](https://pkg.go.dev/context@go1.27.4), [net/http Request.Context](https://pkg.go.dev/net/http@go1.27.4#Request.Context) và [http.MaxBytesReader](https://pkg.go.dev/net/http@go1.27.4#MaxBytesReader): vòng đời hủy của context và giới hạn kích thước body request; đã kiểm tra ngày 27/11/2026.
- [Go Code Review Comments: Contexts và Goroutine Lifetimes](https://go.dev/wiki/CodeReviewComments#contexts): truyền context tường minh và làm rõ thời điểm goroutine kết thúc.
- [OpenAPI Responses Object, version 3.2.1](https://spec.openapis.org/oas/v3.2.1.html#responses-object): mô tả status code thành công và lỗi đã biết cho operation; đã đối chiếu bản hiện hành ngày 27/11/2026.
- [OpenAPI Callback Object, version 3.2.1](https://spec.openapis.org/oas/v3.2.1.html#callback-object): mô tả request callback do API provider khởi tạo; đặc tả giao diện không tự đảm bảo delivery/retry; đã đối chiếu bản hiện hành ngày 27/11/2026.
- [JSON Schema Validation](https://json-schema.org/draft/2020-12/json-schema-validation): cấu trúc JSON và vocabulary validation; không định nghĩa tính hợp lệ nghiệp vụ của job.
- [OWASP API4:2023 — Unrestricted Resource Consumption](https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/): giới hạn upload, số thao tác mỗi request và số record trả về.

- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.541–542 (printed pp.503–504), Exercises 10.1–10.2: tìm slot theo bác sĩ/chuyên khoa và khoảng ngày trước khi đặt lịch; cho phép bản quote được tạo, đọc và cập nhật từng phần theo tiến trình thực tế.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.547 (printed p.509), Exercises 14.2–14.3: webhook có thể thay polling trạng thái lặp; lời giải 14.3 tách file resource, processing task, callback, kết quả và file đã sinh.

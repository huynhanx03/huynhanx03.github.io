---
title: "Workflow qua resource và action"
category: "Go"
tags: ["golang", "api-design", "http", "hypermedia", "workflow"]
description: "Thiết kế luồng API nhiều bước bằng resource, action, trạng thái tiến độ và ranh giới retry, hủy, bù side effect."
updated: 2026-11-22
translationKey: "go/api-hypermedia-workflows-and-progress"
---

Ở bài [Client hypermedia và kiểm tra runtime](/vi/notes/go/api-hypermedia-clients-and-runtime-validation/), ta đã theo một client tìm action được công bố trên tài nguyên. Bài này mở rộng góc nhìn: điều gì xảy ra khi một use case đi qua nhiều tài nguyên, nhiều service và nhiều phút chờ đợi?

Ta sẽ theo một đơn hàng cần giữ tồn kho rồi mới thanh toán. Luồng này giúp phân biệt dữ liệu nghiệp vụ, bản nháp người dùng đang hoàn thiện, công việc nền đã được nhận và tài nguyên cho biết công việc đang ở đâu. Khi tách đúng những thứ đó, client có thể tiếp tục sau khi mất kết nối mà không giả vờ rằng một thao tác hủy đã đảo được mọi side effect.

Chương 7 của Cookbook đi từ các pattern tương tác thường gặp — navigation, công việc đang tiến hành và form — sang cách ghép các bước thành workflow, rồi tới tối ưu và quản lý flow. Có thể đọc nó như bốn lớp bổ sung cho nhau: pattern cho từng thao tác, mô tả tiến trình chung, cách giữ công việc chạy thông suốt, và cách quan sát/điều phối khi nhiều service cùng tham gia.

## 1. Thiết kế cả use case, không chỉ từng endpoint

Một endpoint có thể có request và response rất rõ, nhưng cả hành trình vẫn buộc client gọi lặp, ghép dữ liệu hoặc tự đoán bước kế tiếp. Hãy bắt đầu từ việc người dùng muốn hoàn thành, rồi vẽ các lần trao đổi cần thiết: họ bắt đầu từ đâu, dữ liệu nào đã có, khi nào phải chờ, họ có thể quay lại sau không và lỗi nào cần được sửa trước khi đi tiếp.

Thiết kế flow sau khi đã hiểu từng operation và dữ liệu của chúng. Bỏ bước đọc lặp, tránh để client tự tính lại quy tắc chỉ server mới hiểu, nhưng cũng đừng gom các khái niệm không cùng phạm vi vào một endpoint khổng lồ. Một flow tốt giúp caller làm đúng việc với ít bước thừa hơn mà vẫn giữ mỗi operation có mục đích dễ giải thích.

Nếu giao diện cần cho người dùng chọn thứ tự linh hoạt, API có thể cung cấp những lựa chọn hợp lệ tại từng bước thay vì ép một đường đi cứng. Ngược lại, khi thứ tự bắt buộc để bảo vệ nghiệp vụ, contract phải thể hiện điều đó và server phải kiểm tra lại trạng thái tại thời điểm nhận action.

Recipe 5.4 của *RESTful Web API Patterns and Practices Cookbook* cho một ví dụ khác: nghiệp vụ onboarding có thể phải trao đổi với service người dùng, quan hệ khách hàng và sales. Consumer có thể thực hiện một action mang ý nghĩa như <code>sendOnboardingData</code>; API tự phối hợp các thao tác nội bộ thay vì bắt client gọi từng service phụ thuộc. Đây là lý do nên thiết kế từ use case đến các bước chạy bên trong. Action bên ngoài không cần trùng với một hàm nội bộ; xem thêm [thiết kế action hypermedia](/vi/notes/go/api-hypermedia-vocabularies-and-affordances/).

Phần tiếp theo của Recipe 5.4 cho thấy một action như <code>declineContract</code> có thể ghi log từ chối, cập nhật customer, contract, sales representative, reviewer và gửi thông tin tới cơ quan tín dụng bên ngoài. Đây là sáu hiệu ứng phối hợp sau một ý định công khai; nó không có nghĩa chúng tạo thành một transaction duy nhất. Sách nêu rõ ví dụ chưa xử lý lỗi hay cập nhật thất bại và dẫn sang phần workflow ở chương 7. Vì vậy, khi service thứ ba lỗi sau khi hai nơi đã cập nhật, contract cần cho biết việc nào đã được nhận, cách kiểm tra trạng thái, khi nào được thử lại và liệu có action bù nào có thể dùng. Đừng trả thành công như thể mọi hệ thống đã đồng nhất nếu chưa có bảo đảm đó.

Với hành trình nhập liệu dài, sách gợi ý Recipe 7.10: giữ thông tin đang hoàn thiện trong một WIP rồi submit khi đủ. Bản nháp có thể sửa trước khi submit; workflow đã nhận thì cần progress và quy tắc phục hồi riêng. Đây là lựa chọn về vòng đời tương tác, không tự giải quyết atomicity giữa các service.

Gom nhiều bước sau một action không tự tạo ra một transaction phân tán hay bảo đảm mọi bước cùng thành công. Nếu flow có thể kéo dài hoặc từng service có thể thất bại riêng, hãy công bố trạng thái, khả năng tiếp tục và quy tắc phục hồi trong contract.

## 2. Năm resource trả lời năm câu hỏi khác nhau

Trong workflow dài, một object duy nhất thường bị buộc gánh quá nhiều ý nghĩa. Hãy tách chúng theo câu hỏi mà client hoặc service cần trả lời:

| Resource | Nó mô tả gì? | Ví dụ với đơn hàng |
| --- | --- | --- |
| **Đơn hàng** | Dữ liệu nghiệp vụ được tạo ra | Sản phẩm, khách, địa chỉ giao hàng |
| **WIP / bản nháp** | Người dùng đã nhập gì và còn thiếu gì trước khi xác nhận | Giỏ hàng đang chờ xác nhận |
| **Job / workflow** | Công việc nào đã được yêu cầu thực thi và đang ở giai đoạn nào | Quy trình checkout đã được nhận |
| **Shared state** | Dữ liệu nghiệp vụ mà nhiều task cần đọc hoặc cập nhật theo contract chung | Reservation ID và payment attempt ID |
| **Progress** | Snapshot trạng thái hiện tại của job và từng task | Đang giữ hàng; bước thanh toán đang đối soát |

Shared state và progress không phải hai tên cho cùng một JSON. Shared state mang dữ liệu mà workflow cần để làm việc; progress giúp người quan sát biết workflow đang tới đâu. WIP còn chưa phải công việc đã được nhận để chạy. Tài nguyên đơn hàng cuối cùng cũng khác job điều phối việc tạo ra hoặc cập nhật đơn đó.

## 3. Bắt đầu từ một đơn hàng cụ thể

Giả sử khách xác nhận đơn `ORD-247` gồm hai mặt hàng. API cần lần lượt giữ số lượng trong kho, xin phép nhà cung cấp thanh toán, rồi xác nhận đơn. Mỗi bước có thể mất thời gian, thất bại riêng hoặc có kết quả chưa rõ nếu kết nối đứt.

Đầu vào tối thiểu của flow là identity đơn hàng và ý định checkout. Sau khi server nhận yêu cầu, nó tạo identity cho workflow và từng thao tác có side effect. Ví dụ:

| Identity | Vai trò | Vì sao cần ổn định? |
| --- | --- | --- |
| `ORD-247` | Resource nghiệp vụ của đơn | Client và các bước có thể cùng chỉ tới đơn này |
| `job-8f2` | Một lần chạy workflow checkout | Client đọc progress hoặc gửi lệnh lên workflow |
| `reserve-247-a1` | Lần yêu cầu giữ hàng | Dùng để tra cứu; chỉ chống tạo reservation trùng nếu contract bảo đảm idempotency |
| `pay-247-a1` | Lần thử ủy quyền thanh toán | Dùng để tra cứu; chỉ gửi lại an toàn nếu contract của provider cho phép |

Các giá trị trên là ví dụ về identity, không phải tên header hay cấu trúc bắt buộc. API phải nói rõ phạm vi duy nhất, thời hạn giữ, payload nào thuộc cùng một identity và cách xử lý khi cùng identity được dùng với nội dung khác.

## 4. Client theo action hiện tại thay vì tự dựng cả đường đi

Hypermedia cho phép representation công bố các link và action đang có ý nghĩa ở trạng thái hiện tại. Client đọc resource rồi quyết định có hiểu action nào; sau khi gửi request, nó đọc representation mới và tìm hành động tiếp theo. Khi đơn còn ở trạng thái nháp, action có thể là `submit-checkout`; sau khi job được tạo, representation có thể chỉ ra `progress`, `cancel` hoặc `refresh`.

Các tên và media type minh họa trong bài là contract do API chọn. Chúng không phải vocabulary hay action chuẩn chung của HTTP. Client chỉ nên tự động chạy action có ngữ nghĩa mà ứng dụng hiểu, và server vẫn phải xác thực quyền, trạng thái, version và input khi request tới. Link được công bố là hướng dẫn khám phá, không phải lời hứa rằng điều kiện nghiệp vụ sẽ đứng yên.

Relation của link nên có nghĩa nhất quán; action cần công bố method, input format và field cần thiết. Không ghép URL từ ID nếu API đã cung cấp target. Đồng thời phải kiểm tra origin, TLS, redirect và credential theo chính sách client. Xem lại [vocabulary và affordance](/vi/notes/go/api-hypermedia-vocabularies-and-affordances/) và [cách client đọc action an toàn](/vi/notes/go/api-hypermedia-clients-and-runtime-validation/).

## 5. Job, task và progress không phải lịch sử sự kiện

Job đại diện cho yêu cầu chạy một workflow; task là một bước có vai trò cụ thể trong job; progress là representation để client biết trạng thái hiện tại. Ví dụ `job-8f2` có các task `reserve-inventory`, `authorize-payment`, `confirm-order`.

Progress nên chứa identity, trạng thái tổng thể, task hiện tại hoặc task gần nhất, thời điểm cập nhật, liên kết được phép tiếp theo và phần thông báo đủ giúp caller hành động. Đừng biến response này thành trace dump hay kho log vô hạn. Log, trace và audit trail có mục đích, retention và quyền truy cập khác; nếu cần chúng, hãy liên kết qua cơ chế quan sát có kiểm soát.

Progress có thể thay đổi giữa hai lần đọc. Client cần biết dữ liệu có thể cũ đến mức nào, lúc nào nên đọc lại, cache được phép ra sao và identity hết hạn khi nào. Trạng thái tổng thể không nên che đi sự khác nhau giữa task thất bại, task đang retry và task có side effect chưa rõ.

Recipe 7.1 còn đề xuất một quy ước tương quan cho request: `correlation-id` trỏ tới job, còn `request-id` nhận diện task trong job. Nếu dùng header kiểu này, gửi identity cần thiết trên cả request lẫn response để log và service phía sau có thể ghép chúng với cùng một lần chạy. Đây là tên header trong pattern của Cookbook, không phải header chuẩn HTTP; tổ chức phải thống nhất tên, phạm vi duy nhất, cách tạo ID và thời hạn lưu.

## 6. Mô tả workflow: code, DSL hay tài liệu khai báo?

Không có một cách mô tả flow phù hợp cho mọi đội. Sách Cookbook nêu ba hướng; đây là lựa chọn kiến trúc của tác giả, không phải chuẩn API:

| Cách mô tả | Hợp khi | Đổi lại |
| --- | --- | --- |
| Code trong service điều phối | Flow ít, ổn định, cần logic phong phú | Dễ dùng ngôn ngữ thật nhưng đổi flow thường cần phát hành; copy flow có thể sinh biến thể khó bảo trì |
| DSL có giới hạn | Nhiều flow lặp lại hoặc cần cấu hình theo khách hàng | Có thể tách nội dung khỏi engine và giới hạn khả năng; phải thiết kế, kiểm tra, version và hỗ trợ thêm một ngôn ngữ |
| Tài liệu khai báo | Các service tuân một giao thức task chung, flow chủ yếu là ghép bước | Tách mô tả khỏi code; nhưng nếu thêm nhánh điều kiện tùy ý thì tài liệu dần biến thành một ngôn ngữ lập trình khó kiểm soát |

Chọn theo người sẽ sở hữu flow, tần suất thay đổi, mức tùy biến và khả năng kiểm tra trước khi chạy. Đừng dựng DSL chỉ vì muốn “workflow linh hoạt”; một tập use case nhỏ thường dễ hiểu hơn khi được biểu diễn trực tiếp bằng code có kiểm thử và version.

### Khi flow đơn giản: điều phối bằng source code

Recipe 7.3 của Cookbook đặt phần orchestration trong code phía sau một interface ổn định. Ví dụ onboarding nhân viên gom input một lần rồi gọi nhiều service độc lập để kiểm tra thông tin cá nhân, background check, bảo hiểm và lương. Các call có thể chạy song song nếu không phụ thuộc nhau; nếu bước B cần kết quả bước A, hãy mô tả chúng thành hai task có thứ tự thay vì dùng `Promise.all` cho cả cụm.

Client vẫn làm việc với một contract như đọc collection jobs để lấy form, gửi form đã điền, nhận `202 Accepted` với job ở trạng thái `pending` và link để refresh/truy vấn status. Code nội bộ có thể thay service hoặc thuật toán mà không đổi contract đó. Đổi lại, sửa workflow thường phải thiết kế, sửa code, test và deploy; nhiều flow viết riêng có thể thành các one-off khó dùng lại. Một số task có thể đã thành công khi task khác lỗi, nên cần xác định trạng thái từng bước và compensation; promise bị reject không tự đảo tác động của các call đã hoàn tất.

### Khi nhiều flow cần cấu hình: dùng DSL có giới hạn

Recipe 7.4 chuyển sang DSL khi số workflow tăng, cần tùy biến, hoặc việc chỉnh code/deploy mỗi lần trở nên chậm. Ví dụ Hyper-CLI trong sách nạp cấu hình job, đọc shared state, gọi form của từng service và ghi state lại sau khi các task chạy. DSL biết cách gửi HTTP/form và ánh xạ property nên người viết flow không phải dựng lại các chi tiết transport trong mỗi script. Workflow thay đổi theo cấu hình nhưng service contract vẫn được giữ ổn định.

Một DSL giới hạn có thể an toàn và dễ kiểm tra hơn một ngôn ngữ đầy đủ vì chỉ cho phép các action được định nghĩa; người quen lập trình tổng quát có thể thấy nó gò bó. Shell script hoặc tiện ích như `curl`, `jq` linh hoạt hơn, nhưng người viết phải tự lo nhiều bước HTTP/parse và có thể vô tình tạo một chương trình mạnh, khó kiểm soát hơn. Chọn theo số flow, mức tùy biến, năng lực vận hành và tốc độ muốn thử/test/deploy; DSL không miễn phí và cũng không tự giải quyết lỗi giữa các service.

Code thông thường thường mô tả **làm thế nào**: gọi bước này, kiểm tra điều kiện kia, rồi chuyển sang bước tiếp theo. Một tài liệu khai báo có thể mô tả **cần đạt điều gì** và những task nào được phép tham gia, để engine chọn cách thực thi. Nhờ vậy, từng service không phải công khai ngôn ngữ hay cấu trúc code bên trong. Nhưng nếu tài liệu bắt đầu chứa nhánh điều kiện và biểu thức tùy ý, nó đã tiến gần tới một ngôn ngữ lập trình; khi đó cần giới hạn và version nó như một DSL.

### Tài liệu khai báo mang theo hợp đồng của job và task

Recipe 7.5 minh họa một tài liệu workflow bằng HTML, nhưng điều đáng giữ là các phần thông tin chứ không phải thẻ HTML. Một job có identity, trạng thái, lúc tạo/cập nhật, giới hạn thời gian, mô tả, và link tới shared state, progress cùng các action. Mỗi task có identity, trạng thái, thời gian, giới hạn riêng, mô tả và link tới resource/action của chính nó.

| Phần tài liệu | Dữ liệu và action tiêu biểu | Câu hỏi nó trả lời |
| --- | --- | --- |
| Job | `jobID`, `jobStatus`, thời điểm tạo/cập nhật, `jobMaxTTL`, mô tả; link shared state/progress, thành công/thất bại, tiếp tục/khởi động lại/hủy | Workflow nào đang chạy, đang ở trạng thái nào, và caller có thể làm gì với cả job? |
| Task | `taskID`, `taskStatus`, thời điểm tạo/cập nhật, `taskMaxTTL`, mô tả; link bắt đầu/chạy lại/bù/hủy và dữ liệu cần cho task | Bước nào đang chạy, có kết quả ra sao, và action nào áp dụng riêng cho bước đó? |

Ví dụ của sách có job `working` với thời hạn tối đa 300 giây và task `Compute Taxes` đã `completed`, trong khi `Schedule Shipping` còn `pending`; mỗi task có thể có giới hạn 60 giây. Client không cần suy ra trạng thái từ thứ tự các link hay từ tên queue: nó đọc metadata và action mà tài liệu công bố. Tài liệu khai báo mô tả công việc và khả năng hiện có; nó không phải bản ghi log từng sự kiện, cũng không phải một script chứa trình tự tùy ý.

Cookbook nói tài liệu có thể được trao đổi như HTTP resource hoặc như message trong queue. Message có thể hợp khi job nhiều, đến theo đợt, bị nghẽn hoặc phải chờ lâu; đó là lựa chọn transport/triển khai, không làm thay đổi ý nghĩa của job và task. Các field, relation, tên action và cách biểu diễn HTML trong ví dụ là contract do tác giả đề xuất, không phải vocabulary hay format bắt buộc của HTTP.

### RESTful JCL quản lý job record và action chạy task

Recipe 7.6 gom những quy ước đó thành RESTful Job Control Language (JCL): một vocabulary để tạo, quan sát và điều khiển job qua resource/action. Trong hình, các action như `doJobContinue`, `doJobRestart`, `doJobCancel`, `doTaskStart`, `doTaskRerun` và `doTaskRollback` trỏ tới target riêng; các action trong mẫu được ghi là idempotent. Chữ “idempotent” ở đây là hợp đồng của pattern minh họa. API thật vẫn phải định nghĩa lại phạm vi an toàn khi gọi lặp, quyền gọi, điều kiện trạng thái và kết quả của từng action.

Mô hình của recipe giả định các task trong cùng một job có thể chạy song song. Nếu nghiệp vụ yêu cầu bước B chỉ chạy sau khi A xong, không nên lén mã hóa thứ tự bằng một document khai báo vốn chỉ mô tả công việc; hãy tách thành các job document nối tiếp hoặc chọn code/DSL có khả năng biểu diễn dependency tường minh. Tách job làm ranh giới rõ hơn nhưng cũng khiến engine phải truyền identity/state và xử lý lỗi giữa các job.

Khi nhận job document, workflow engine của ví dụ trả `202 Accepted` trong lúc task đang chạy; sau đó trả kết quả `200` hoặc lỗi `4xx/5xx`. Job đã xong có thể được archive, và link `jobSuccessURL` hoặc `jobFailedURL` phù hợp mới được kích hoạt. Engine cần xử lý status/action của job và task, theo dõi `jobMaxTTL`/`taskMaxTTL`, rồi yêu cầu hủy khi vượt hạn. Những bước này cần được định nghĩa sao cho kết quả chưa rõ và side effect đã xảy ra vẫn có thể được đối soát; lệnh cancel không tự đảm bảo tác động bên ngoài đã bị đảo.

JCL còn tách action thực thi khỏi action quản lý record: `jobList` liệt kê, `jobFilter` tìm, `jobRead` đọc một record, `jobCreate` tạo, `jobUpdate` sửa và `jobRemove` xóa. Trong cách nhìn của sách, `jobItem` là resource nhỏ nhất thường cần quản lý. Chỉ thêm thao tác CRUD cho từng task nếu người dùng thật sự cần sửa chúng riêng; thêm action đồng nghĩa thêm quyền, state transition và trường hợp lỗi phải vận hành.

Đây không phải nền tảng phải tự xây cho mọi hệ thống. Tác giả lưu ý một job-control engine tổng quát khá phức tạp; nếu các service chạy trên một nền tảng, tooling sẵn có có thể hợp hơn. Có thể tách dịch vụ soạn workflow khỏi engine thực thi để hai phần phát triển độc lập. Trước khi áp dụng JCL, các service tham gia vẫn cần tuân vocabulary và hợp đồng task chung; lớp điều phối không thể tự làm các service không tương thích trở nên an toàn.

Recipe 7.1 nêu năm action cụ thể và gắn chúng với đúng phạm vi: mỗi **task** có `Execute`, `Repeat` và `Revert`; toàn **job** có `Continue` và `Rerun`. `Execute` làm công việc của task; `Repeat` gửi lại task theo cách idempotent; `Revert` yêu cầu hoàn tác tác động đã làm; `Continue` tiếp tục job từ chỗ dừng; `Rerun` bắt đầu lại các task từ đầu. Trong pattern này, mỗi action có URL và FORM mô tả input. Cookbook cũng khuyến nghị service hỗ trợ vocabulary chung kể cả khi action không tạo thay đổi; ví dụ `Revert` của một task chưa chạy có thể hoàn tất như no-op. Đây là semantics do contract của workflow định nghĩa, không phải HTTP method chuẩn.

Recipe 7.7 bắt đầu từ cùng một nguyên tắc: mỗi job có thể gắn với một progress resource để client và người vận hành theo dõi job cùng các task. Cookbook thường dùng `jobID` làm identity của resource và cũng dùng nó làm `correlation-id`. Đây là một quy ước trong pattern, không phải yêu cầu của HTTP; [bài về bulk và async job](/vi/notes/go/api-bulk-operations-and-async-jobs/) đi sâu hơn vào trạng thái, polling và callback.

Các phần khác của chương còn dùng `Cancel`, `Restart` hay `success` trong những flow cụ thể. Đừng gộp chúng thành một bộ action bắt buộc hoặc tự suy ra rằng `Cancel` đảo được side effect. Hãy quy định action hợp lệ theo state, kết quả khi lặp, quyền gọi và trạng thái trả về. `Repeat` chỉ an toàn khi tác động idempotent; `Revert` có thể thất bại hoặc chỉ bù được một phần; `Continue` cần giữ đủ state; `Rerun` có nguy cơ gửi lại mọi side effect. Tác giả cảnh báo engine workflow tổng quát khó làm đúng, nên nếu cần nhiều nhánh hay điều phối phức tạp, hãy cân nhắc engine sẵn có thay vì biến vocabulary nhỏ này thành một runtime tùy biến.

`Continue` hữu ích khi job dừng giữa chừng — ví dụ một bước cần người xử lý — để tiếp tục từ điểm còn dang dở thay vì chạy lại toàn bộ. `Rerun` giải quyết tình huống khác: dữ liệu/state đã được sửa và muốn chạy lại các task từ đầu để tạo kết quả mới. Nếu nhiều job dùng cùng danh sách task nhưng khác dữ liệu, Cookbook gợi ý template job được điền cấu hình qua shared state. Template giảm lặp định nghĩa, nhưng vẫn cần version và kiểm tra input/state trước khi chạy.

Ở cấp phối hợp service, hãy phân biệt ba điểm nhìn. **Orchestration** đặt định nghĩa và tiến trình flow ở một coordinator; đường đi thường dễ kiểm tra và theo dõi hơn, nhưng coordinator trở thành một dependency quan trọng và flow có thể gắn chặt vào engine. **Choreography** để các service phản ứng theo tương tác hoặc sự kiện của chúng; các bước ít cần biết toàn bộ flow, nhưng trạng thái tổng thể khó quan sát và lỗi của một nhánh có thể khó truy ra. **Hypermedia workflow** diễn tả job, task, dữ liệu và action như tài liệu/resource có thể được đọc khi chạy; đây là pattern tác giả Cookbook đề xuất để kết hợp sự tự chủ với tiến trình nhìn thấy được, không phải một tiêu chuẩn HTTP hay lựa chọn đúng cho mọi hệ thống.

Dù nội bộ dùng coordinator, choreography hay engine, public API chỉ nên công bố job/progress/action mà consumer cần để tiếp tục, chờ hoặc xử lý kết quả. Không cần để lộ queue, tên worker hay từng bước triển khai nếu chúng không thuộc contract. Workflow vẫn cần vocabulary chung và quy tắc rõ cho thứ tự, task độc lập có thể chạy song song, retry, cancel và compensation.

Ví dụ checkout trong Cookbook nối các action tính tổng, tính thuế, thu xếp thanh toán, lên lịch giao hàng và gửi xác nhận. Một bước phụ thuộc kết quả trước phải đợi bước đó hoàn tất; các bước không phụ thuộc nhau chỉ nên chạy song song khi thứ tự và điều kiện của chúng đã được xác định. Đây là đồ thị phụ thuộc của nghiệp vụ, không phải một chuỗi HTTP cố định mà mọi client phải tự đoán.

Mỗi service vẫn là một tiến trình độc lập, có thể dùng storage, model dữ liệu và ngôn ngữ khác. Chúng không cần chia sẻ một database schema; chúng cần thống nhất vocabulary và ý nghĩa của contract trao đổi để biết một bước nhận gì, trả gì và được phép làm gì. Hypermedia workflow của tác giả diễn đạt quy trình đó bằng job/task resource và các action có sẵn khi chạy. Cách này nhằm để tiến trình có thể được mô tả và quan sát trong khi các service vẫn giữ quyền sở hữu dữ liệu của mình.

Trong ví dụ của Cookbook, checkout job đọc shared state từ URL, cho service giỏ hàng chạy form checkout, sau đó gọi service thuế; nếu tính thuế thất bại, job gọi form `revertCheckout` để bù bước checkout. Kết quả được ghi lại vào cùng shared state. Tác giả khuyến nghị mỗi thao tác ghi nên có một cách revert và lệnh revert nên xử lý được trường hợp tác động chưa xảy ra — chẳng hạn xóa một resource đã không còn thì không nhất thiết phải thành lỗi. Nếu một task lỗi hoặc hết thời gian, mẫu “Revert Them All” xem job là không còn hợp lệ và gọi bù các task của nó. Đây là đề xuất pattern của sách; trong hệ thống thật, compensation có thể thất bại, cần đối soát hoặc cần người xử lý, nên phải lưu từng kết quả thay vì coi một lệnh revert là rollback ACID.

### Năm khó khăn mà workflow phân tán cần giải quyết

Năm khó khăn mà tác giả liệt kê là những phần của cùng một hợp đồng workflow. Không nhất thiết mọi hệ thống phải dùng một engine, nhưng các service tham gia cần hiểu thống nhất ý nghĩa của state, action và kết quả:

| Khó khăn | Điều cần thống nhất | Vì sao cần thống nhất |
| --- | --- | --- |
| Chia sẻ state, không ép dùng chung data model | Các property nào được chuyển giữa task, ý nghĩa của chúng và nơi cập nhật chúng | Service có thể dùng storage, model nội bộ và ngôn ngữ khác nhau mà vẫn trao đổi được |
| Giới hạn workflow | Ý nghĩa và kết quả của Execute, Repeat, Revert, Continue hay Rerun trong từng trạng thái | Một action có cùng tên nhưng hành vi gửi lại, quyền tiếp tục và side effect khác nhau sẽ làm flow khó dự đoán |
| Quan sát workflow | Job/task nào đang chạy, trạng thái nào đã biết, bước nào cần xử lý tiếp | Người vận hành cần tìm được chỗ kẹt và can thiệp đúng job thay vì đoán từ log rời rạc |
| Thời gian | Thời lượng dự kiến, deadline hoặc giới hạn tuổi của job/task | Một workflow có thể chạy vài phút hay vài giờ; quá hạn cần có quyết định dừng, tiếp tục hoặc đối soát rõ |
| Lỗi workflow | Phân loại lỗi mạng và lỗi cục bộ, lỗi nào có thể tự xử lý, trường hợp nào cần người quyết định | Timeout có thể để lại kết quả chưa biết; retry tự động không phải lúc nào cũng an toàn |

Cookbook dùng `maxTTL` để gọi giới hạn thời gian tối đa được cấp cho công việc và đề xuất hủy khi vượt giới hạn. Đây là cách thiết kế trong sách, không phải quy tắc HTTP hay bảo đảm rằng một lệnh hủy sẽ dừng ngay mọi side effect. Nếu task đã gửi yêu cầu sang provider, hết deadline chỉ cho biết workflow vượt ngân sách thời gian; trạng thái bên ngoài vẫn có thể chưa rõ. Hệ thống cần giữ identity để đối soát trước khi quyết định retry, tiếp tục hay bù.

Workflow cũng cần được quan sát khi đang chạy, không chỉ sau khi có sự cố. Dashboard có thể cho biết job, task hiện tại, trạng thái gần nhất, thời điểm cập nhật và action hợp lệ cho operator. Quyền Continue, Restart hay Cancel nên có kiểm tra quyền và ghi nhận người thực hiện; restart không được mặc định là chạy lại mọi side effect. Khi hệ thống không thể suy ra an toàn nên làm gì, hãy chuyển một quyết định có đủ ngữ cảnh cho người vận hành thay vì biến mọi lỗi thành retry vô hạn.

### Tự kiểm tra: job hết hạn đúng lúc thanh toán timeout

Giả sử job đã gửi attempt `pay-247-a1`, quá deadline trước khi nhận được response, còn provider có thể đã ủy quyền thanh toán. Có nên đánh dấu job thất bại rồi chạy lại từ đầu không?

**Đáp án.** Chưa. Deadline cho biết workflow đã quá thời lượng cho phép, không chứng minh provider chưa xử lý attempt. Giữ kết quả ở trạng thái chưa xác định, tra cứu bằng `pay-247-a1`, rồi mới chọn tiếp tục, hủy phần còn lại hoặc thực hiện compensation. Dashboard nên làm lộ trạng thái đang chờ đối soát; nếu không có cách truy vấn đáng tin cậy, chuyển cho người có quyền quyết định. Không tạo một attempt thanh toán mới chỉ để làm biến mất trạng thái chưa rõ.

## 7. Shared state mang dữ liệu cho các bước tiếp theo

Các task thường cần chuyền dữ liệu: bước giữ hàng trả về reservation ID, bước thanh toán cần ID đó, bước xác nhận đơn cần cả hai kết quả. Có thể truyền output trực tiếp giữa task, hoặc ghi nó vào một resource shared state mà các bước được quyền truy cập.

Shared state nên là resource có owner, schema và quy tắc cập nhật rõ. Chỉ đưa vào những giá trị workflow cần; không sao chép nguyên hồ sơ thanh toán hoặc token nhạy cảm vào nơi mọi task đều đọc được. Nếu cập nhật có thể xung đột, áp dụng version, precondition hoặc cơ chế compare-and-set phù hợp. Tính idempotent của thao tác ghi phải được thiết kế; tên action “update” tự nó không đảm bảo gửi lại là an toàn.

Các service không cần chia sẻ cùng Go struct hay đọc chung bảng SQL để chuyển dữ liệu. Chúng có thể trao đổi một document theo media type đã thống nhất, với các property được profile hoặc vocabulary chung định nghĩa trước. Chẳng hạn, bước giữ hàng trả về `reservationId` và thời điểm hết hạn; bước thanh toán cần hiểu rằng ID này trỏ tới reservation nào, thời điểm nào làm nó mất hiệu lực và cách kiểm tra trạng thái của nó. Định dạng document giúp chuyển dữ liệu; nó không tự giải thích ý nghĩa domain. Xem thêm cách [vocabulary và profile tạo nghĩa chung cho biểu diễn](/vi/notes/go/api-hypermedia-vocabularies-and-affordances/).

Document đó có thể được gửi qua một FORM affordance, hoặc các bước có thể đọc/ghi một resource có địa chỉ chung. Nếu dùng resource chung, phải chỉ rõ owner, ai được đọc hay cập nhật, cách xử lý phiên bản cũ và cách tránh để các task ghi đè state của nhau. Mục tiêu là chia sẻ những property và quy tắc trao đổi cần cho workflow, không buộc các service dùng cùng mô hình lưu trữ.

Recipe 7.2 làm rõ đây nên là một **HTTP resource riêng**, được nhận diện bằng URL ổn định, thường tạo từ job ID. Job đưa URL đó cho các task để mỗi service biết nơi đọc và ghi state. Cookbook minh họa công bố URL bằng link relation `sharedState` trong representation của job hoặc bằng HTTP `Link` header; tài liệu cũng có thể được nạp sẵn dữ liệu trước khi job bắt đầu. Tên relation này thuộc vocabulary của API; contract vẫn phải nói rõ document nào có thể được đọc/sửa, ai được phép làm vậy và cách cập nhật idempotent để retry không làm hỏng state.

Ví dụ trong sách cho job checkout đọc state qua URL, chuyển document đó vào form của service giỏ hàng và thuế, rồi ghi document đã thay đổi trở lại cùng URL. Các form có thể dùng representation/media type khác nhau, nhưng các service vẫn cần hiểu property nào được chia sẻ và ý nghĩa của chúng. Vì shared state là điểm trao đổi cho nhiều task, chỉ đưa vào dữ liệu tối thiểu cần thiết; phân quyền và validate từng field theo owner, không biến nó thành một “túi JSON” ai cũng ghi được.

Cookbook gọi hai thao tác dùng chung là `ReadState` và `WriteState`: task đọc các property liên quan từ resource trước khi chạy, rồi ghi lại những property mà task tiếp theo trong cùng job cần dùng. Một adapter có thể ánh xạ property từ state document vào FORM của service, nhờ vậy service bổ sung field riêng mà không cần buộc mọi consumer biết model nội bộ. Chúng là action của workflow trên state resource; chúng không thay cho action nghiệp vụ như giữ hàng hay tính thuế.

Ví dụ cập nhật giá trong Recipe 7.2 nạp danh sách product ID và giá hiện tại vào shared state. Một job duyệt từng item, gửi `updatedPrice` tuyệt đối thay vì lệnh tương đối kiểu “tăng 10%”, rồi lưu document lại bằng một PUT idempotent. Tên field diễn tả kết quả mong muốn giúp Repeat/Revert dễ định nghĩa hơn; dùng phép thay đổi tương đối có thể cộng tăng nhiều lần khi request bị gửi lại. Cookbook cũng ghi `status` và `text` bên cạnh dữ liệu mỗi item để biết item đang chờ, đã xong hay có ghi chú. Những metadata đó giúp báo tiến độ, nhưng contract vẫn nên phân biệt trạng thái từng item với progress tổng thể của job.

Một cặp name/value đơn giản có thể đủ cho ví dụ nhỏ, nhưng khi workflow cần identity item, link, trạng thái, ghi chú hay metadata khác, hãy biểu diễn shared state thành HTTP resource đầy đủ thay vì một blob không có semantics. Property names phải có nghĩa chung đã thống nhất; nếu không, các service chỉ truyền được chuỗi mà không biết giá trị mô tả điều gì.

Shared state không phải progress resource. State giữ các giá trị nghiệp vụ mà task cần để chạy; progress cho biết job/task đã chạy tới đâu và action nào còn phù hợp. Một job thường cần cả hai. Khi job xong, resource state có thể được lưu trữ/archived để tham khảo hoặc đối soát theo retention đã định nghĩa; đừng giữ vô hạn chỉ vì các bước từng dùng nó. Nếu cần lịch sử thay đổi, giữ audit history riêng. Nếu task cần kết quả provider sau timeout, lưu identity đối soát và kết quả xác minh; đừng đánh dấu thành công chỉ vì shared state còn tồn tại.

```text
Checkout job
  READ sharedState FROM stateUrl
  EXECUTE shoppingCartService.checkOutForm WITH sharedState
  IF NOT OK: EXIT
  EXECUTE salesTaxService.applyTaxesForm WITH sharedState
  IF NOT OK: REVERT shoppingCartService.revertCheckoutForm WITH sharedState
  STORE sharedState TO stateUrl
  EXIT
```

Đây là DSL minh họa của Cookbook, không phải cú pháp chuẩn. Điều đáng học là mỗi bước dùng contract/action của service, state được truyền rõ qua URL, và lỗi ở bước sau có thể kích hoạt bước bù. Trong triển khai, ghi lại kết quả từng bước và xem `Revert` là compensation có thể thất bại, không phải rollback nguyên tử.

### Tách thời gian nhận yêu cầu khỏi thời gian chạy công việc

Một request kéo dài vài phút hoặc vài giờ không nên giữ connection HTTP mở cho tới khi xong. Connection và request context có thể hết timeout ở client, proxy hoặc server; khi đó caller chưa biết việc đã hoàn tất hay chưa. Nếu gửi lại chỉ vì không nhận được response, server có thể tốn công làm lại hoặc lặp side effect. Tạo một resource operation/job để caller tra cứu tách vòng đời của lần gọi HTTP khỏi vòng đời công việc.

```http
POST /simulations
Content-Type: application/json

{"scenarioId":"winter-demand-17"}
```

```http
HTTP/1.1 202 Accepted
Location: /simulations/12345
Content-Type: application/json

{"id":"12345","status":"queued","statusUrl":"/simulations/12345"}
```

Caller tiếp tục `GET /simulations/12345` để đọc trạng thái và kết quả. Ví dụ sách dùng `202 Accepted` cùng `Location` trỏ tới resource theo dõi. Theo RFC 9110, `202` chỉ nói yêu cầu đã được nhận để xử lý, chưa nói công việc chắc chắn sẽ thành công; representation nên mô tả trạng thái hiện tại và chỉ ra status monitor. `Location` là lựa chọn của contract trong ví dụ, không phải header bắt buộc duy nhất của mọi response `202`.

Polling giúp caller tự chọn nhịp đọc và hoạt động được khi caller không thể nhận callback, nhưng đọc quá dày tạo request không cần thiết và mọi lần đọc chỉ thấy snapshot tại thời điểm đó. Sách gợi ý thể hiện khoảng chờ bằng `Retry-After`; nếu API đặt header này trên response `200`, hãy mô tả rõ như một quy ước ứng dụng, vì RFC 9110 định nghĩa semantics chuẩn của nó cho response `503` và redirect. Callback có thể báo khi state đổi; preference như `respond-async` có thể diễn tả mong muốn xử lý bất đồng bộ. Dù dùng cách nào, resource operation vẫn là chỗ tra cứu trạng thái và kết quả; callback không tự thay thế nó.

### Callback là thông báo, không phải bản ghi trạng thái thứ hai

Sau khi nhận callback, consumer nên xác thực nguồn gửi, ghi bền vững thông báo hoặc đưa nó vào inbox, rồi phản hồi nhanh theo contract. Payload có thể mang job ID, event ID và link tới kết quả thay vì lặp lại toàn bộ output; consumer đọc operation resource để xác nhận trạng thái mới nhất. Callback có thể đến trễ, lặp lại hoặc thất bại, nên contract cần identity để khử trùng lặp, timeout/retry và đường khôi phục. Nếu notification thất lạc, job không được biến mất khỏi khả năng tra cứu.

Tên gọi trong sách phân biệt callback gắn với operation do consumer khởi tạo và webhook báo event provider phát độc lập với một operation cụ thể. Tài liệu thực tế đôi khi dùng hai từ thay nhau; hãy nói rõ ai khởi tạo request, nó gắn với operation nào, và event có thể xảy ra độc lập không. OpenAPI đặt callback trong operation khởi tạo, còn webhook độc lập trong `webhooks` cấp document. Xem [ví dụ OpenAPI](/vi/notes/go/api-openapi-design-and-reusable-schemas/).

Trong ví dụ mô phỏng ngân hàng của sách, consumer đăng ký URL trong developer portal và hai bên dùng mutual TLS; callback mang event `com.banking.simulation.end` cùng tham chiếu tới các resource kết quả, thay vì nhét toàn bộ kết quả lớn vào event. Đây là lựa chọn của ví dụ, không phải yêu cầu mọi callback phải dùng mTLS hoặc CloudEvents. Dù chọn cơ chế nào, chỉ cho provider gọi tới đích đã xác thực/được phép và không xem một event notification là bản ghi kết quả đầy đủ.

## 8. Work-in-progress là bản nháp người dùng còn có thể chỉnh

WIP phù hợp khi một người cần điền nhiều bước, quay lại sau, chia sẻ với người khác hoặc chờ thông tin trước khi gửi cuối cùng. WIP có thể chứa dữ liệu đang điền, phần còn thiếu, thời hạn và các action như tiếp tục, sửa, chia sẻ, hủy hoặc submit.

Không đồng nhất WIP với job chạy nền. Trước khi submit, người dùng còn đang hoàn thiện ý định; sau khi job được nhận, server chịu trách nhiệm thực thi theo contract. Tách hai vòng đời giúp API tránh chạy một side effect chỉ vì người dùng đã lưu một bước của form.

WIP cần quy định ai được đọc/sửa, xung đột khi nhiều người cùng cập nhật, lúc nào draft hết hạn, dữ liệu nào phải xóa và điều gì xảy ra khi submit hai lần. Có thể lưu từng phần nhưng mỗi field vẫn phải hợp lệ theo quy tắc của nó. “Chưa hoàn tất” khác “giá trị sai”. Bài [bulk và async job](/vi/notes/go/api-bulk-operations-and-async-jobs/) bàn kỹ hơn về draft, partial save và job.


Recipe 6.3 áp dụng cùng ý tưởng cho form có nhiều entity liên quan: một người có thể lưu dần thông tin person/address trong resource WIP, rồi submit khi phần cần thiết đã đủ. Với M2M, một payload phẳng lớn có thể thuận tiện; với người dùng, form quá dài thường khó theo dõi nên chia thành các bước có thể lưu và quay lại. Dù gom vào một request hay chia thành nhiều bước, draft chỉ là dữ liệu đang hoàn thiện; phải tách thời điểm submit khỏi lúc service bắt đầu các side effect. Xem *RESTful Web API Patterns and Practices Cookbook*, Chương 6, Recipe 6.3, PDF pp.282–284.


### WIP là tài liệu sống qua nhiều lần tương tác

Recipe 7.10 coi WIP như một tài liệu công việc bền vững: tạo một lần, nhận dữ liệu qua nhiều request, đọc lại được, rồi chỉ gửi xử lý khi người có trách nhiệm xác nhận đã thu thập đủ. Mẫu này hợp với onboarding, duyệt hồ sơ hoặc quy trình chờ dữ liệu từ nhiều bên. Một người có thể đồng thời mở vài WIP cho các việc khác nhau.

Bộ action của ví dụ tách theo việc người dùng cần làm: `listWIP`/`filterWIP` tìm các hồ sơ; `createWIP` tạo hồ sơ; `readWIP`/`updateWIP` đọc và sửa một hồ sơ; `cancelWIP` hủy; `shareWIP` chuyển việc cho người hoặc hệ thống khác; `submitWIP` gửi bản hoàn chỉnh để được xem xét. Figure 7-6 còn có `doStatusWIP` để đổi trạng thái riêng với cập nhật dữ liệu. Đây là từ vựng của recipe, không phải tên endpoint bắt buộc. Hãy đặt tên và trạng thái theo domain thật của API.

Ví dụ onboarding bắt đầu ở resource `/onboarding/`, đi tới danh sách WIP, rồi tạo hồ sơ cho một nhân viên. Resource WIP chứa các link tới từng phần như employee, interviews, background và contract; mỗi phần là một resource giúp cập nhật shared document. Client không cần bị khóa vào một wizard tuyến tính: có thể điền những phần đã có dữ liệu, quay lại, hoặc đợi bên thứ ba.

`shareWIP` là một quyết định về quyền và trách nhiệm, không chỉ là thêm một link. Hệ thống có thể đổi owner, gửi email có link cho người tiếp theo, hoặc tạo ticket/resource cho hệ thống khác rồi nối kết quả trở lại WIP. Contract phải chỉ rõ ai được xem/sửa, phần dữ liệu nào được chia sẻ và việc chuyển quyền có hiệu lực lúc nào. Các hồ sơ liên kết có thể tạo thành một workflow nhiều chặng do con người dẫn dắt; mỗi chặng vẫn cần identity và trạng thái riêng.

Trong Figure 7-6, tác giả đánh dấu một số lệnh ghi như create/update/share/submit/cancel là idempotent và các lệnh đọc/list là safe. Đó là nhãn của thiết kế mẫu, không tự sinh ra bảo đảm khi triển khai. Đặc biệt, lặp `createWIP` chỉ an toàn nếu contract có identity hoặc cách nhận diện lần tạo trước; lặp `submitWIP` phải trả cùng kết quả hoặc trạng thái có thể truy vấn, không tạo lần xử lý thứ hai ngoài ý muốn. Xem thêm phần [retry và identity ổn định](#11-retry-bắt-đầu-từ-câu-hỏi-request-trước-có-thể-đã-thành-công-không).

Đừng làm form thành một trạng thái khó đoán vì quá nhiều field phụ thuộc nhau. Recipe khuyên cho phép cập nhật một hay nhiều input ở mỗi lần gọi; từng field được kiểm tra về tính hợp lệ, còn `submitWIP` thể hiện người dùng đã hoàn tất phần nhập và cần bước xem xét. Sau đó hệ thống mới có thể xếp việc xử lý vào queue theo contract khác. Hủy WIP cũng chỉ hủy bản công việc đang chuẩn bị; nó không bù một side effect đã bắt đầu.

### Giữ WIP dễ quản lý khi có nhiều việc đang mở

Một WIP có thể còn hữu ích sau khi hoàn tất hoặc bị bỏ dở: hệ thống có thể archive nó thay vì xóa ngay, rồi cho phép bắt đầu một hồ sơ mới dựa trên công việc cũ nếu sản phẩm cần. Archive, cancel, delete và reuse là các chuyển trạng thái khác nhau; hãy định nghĩa hồ sơ nào còn nhìn thấy được, dữ liệu được giữ bao lâu, ai có thể mở lại, và liệu dữ liệu cũ có được sao chép hay không. Recipe 7.14 bàn tiếp về khả năng dùng lại WIP, nhưng đó vẫn là lựa chọn của contract chứ không phải hành vi mặc định.

Danh sách WIP có thể được lọc theo người được giao, hạn xử lý hoặc trạng thái để tạo inbox công việc mà không tải mọi hồ sơ về client rồi tự phân loại. Những trường như `assignedTo` hay `dueDate` chỉ có ý nghĩa khi được định nghĩa thống nhất và được index/giới hạn theo workload. Danh sách còn phải tôn trọng quyền của người gọi; biết một định danh hay một link không thay thế kiểm tra quyền ở từng lần đọc, sửa, chia sẻ hoặc submit.

Figure 7-7 minh họa một form nhiều tab: mỗi tab trình bày một nhóm field nhưng lưu thay đổi vào cùng WIP. Client máy có thể thích một document chứa toàn bộ dữ liệu; giao diện cho người dùng có thể chia thành tab hoặc bước để dễ theo dõi. Đây là hai cách trình bày cùng một vòng đời, không bắt buộc backend phải tạo một resource mới cho mỗi tab. Chỉ tách resource khi phần dữ liệu thật sự cần identity, quyền truy cập, cập nhật hoặc vòng đời độc lập. Với danh sách WIP dài, các link điều hướng nên phản ánh trang và trạng thái hiện tại; xem thêm [thiết kế phân trang và điều hướng danh sách](/vi/notes/go/api-pagination-filtering-sorting-and-limits/).

## 9. Shared state, WIP và progress: một flow, ba vòng đời

Hãy quay lại câu chuyện đơn hàng:

1. Khách chỉnh WIP `checkout-draft-247`; chưa có kho nào bị giữ và chưa có thanh toán nào được gửi.
2. Khách submit. Server kiểm tra dữ liệu, ghi nhận yêu cầu, rồi trả lời theo hợp đồng sync/async của API.
3. Job `job-8f2` được tạo; progress bắt đầu ở `queued`.
4. Task giữ hàng chạy và ghi `reservationId` vào shared state `checkout-state-247`.
5. Task thanh toán dùng reservation đó và identity `pay-247-a1`.
6. Khi các điều kiện hoàn tất, task cuối cập nhật đơn `ORD-247`; progress kết thúc.

WIP trả lời “người dùng còn điền gì?”. Job trả lời “server đã nhận công việc nào?”. Shared state trả lời “các bước cần dữ liệu nào?”. Progress trả lời “công việc hiện ở trạng thái nào?”. Nếu một response gom cả bốn, hãy chắc rằng mỗi field có owner, quyền đọc và retention rõ; nếu không, tách resource giúp contract dễ giữ đúng hơn.

## 10. Partial submit giải quyết flow nhập liệu ngắn

Hãy hình dung một hồ sơ có ba phần: thông tin cá nhân, địa chỉ và phương thức thanh toán. Người dùng có thể lưu phần địa chỉ rồi chuyển sang màn hình khác mà không cần gửi cả hồ sơ còn dang dở. API giữ những gì đã nhận, nói rõ phần nào còn thiếu và cho phép người dùng quay lại tiếp tục. Đây là **partial form submission**: thu thập một resource nghiệp vụ theo từng phần trong một flow tương đối ngắn.

Điều quan trọng là lưu một phần dữ liệu không đồng nghĩa với việc bắt đầu xử lý nghiệp vụ cuối cùng. Mỗi response nên phân biệt ít nhất ba tình huống: trường hợp lệ đã được lưu; hồ sơ còn chưa đầy đủ; và giá trị đã gửi nhưng không hợp lệ. `incomplete` không phải lỗi dữ liệu. Khi client gửi phần cuối, server vẫn phải kiểm tra các ràng buộc chỉ có thể đánh giá khi nhìn thấy nhiều field cùng lúc, rồi thực hiện transition rõ ràng từ bản nháp sang resource đã xác nhận.

Recipe 7.12 minh họa một nhóm action cho vòng đời form:

| Action trong ví dụ | Vai trò | Câu hỏi hợp đồng cần trả lời |
| --- | --- | --- |
| `partialSubmit` | Gửi và lưu những field người dùng đã điền | Field bị bỏ qua nghĩa là giữ nguyên, chưa biết hay xóa? |
| `refreshSubmit` | Nhận lại các giá trị hiện đang được lưu | Response có cho biết field còn thiếu và lỗi có thể sửa không? |
| `resetSubmit` | Xóa input đang thu thập để bắt đầu lại | Dữ liệu đã lưu trước đó có bị xóa ngay không? |
| `cancelSubmit` | Dừng form và bỏ phần input chưa hoàn tất | Hủy chỉ xóa draft hay còn đảo side effect nào khác? |
| `finalSubmit` | Báo rằng client đã điền xong và yêu cầu xử lý cuối | Transition thành công tạo resource nào; lỗi nào cho phép sửa rồi gửi lại? |

Đây là tên action của pattern trong sách, không phải các HTTP method hay link relation đã được chuẩn hóa. API nên mô tả rõ field nào được cập nhật, cách biểu diễn giá trị bị xóa, trạng thái draft sau mỗi lần gửi và lỗi nào có thể sửa. Nếu dùng `PATCH`, format của patch và cách xử lý lỗi vẫn cần contract riêng. Đừng lấy nhãn “safe” hoặc “idempotent” trong một hình minh họa làm bảo đảm tự động: phải đánh giá semantics của từng action. Theo HTTP, `GET` được định nghĩa là safe và chủ yếu để đọc; form tìm kiếm có thể dùng nó, còn lưu, reset hoặc submit dữ liệu cần một thao tác ghi phù hợp với contract.

Một client máy có thể gửi từng field và đọc validation sau mỗi lần. Cách này dễ xử lý khi field độc lập, nhưng các field phụ thuộc nhau — chẳng hạn lựa chọn sau chỉ hợp lệ theo lựa chọn trước — khiến automation khó biết nên gửi theo thứ tự nào. Hãy tránh tạo dependency không cần thiết. Server vẫn phải xác thực lần cuối; nếu phát hiện lỗi có thể sửa ở `finalSubmit`, response nên chỉ đúng field và lý do để client sửa rồi tiếp tục.

Partial form, WIP và job giải quyết ba thời điểm khác nhau: form lưu các phần của một resource; WIP giữ công việc nhập liệu dài hơn, có thể qua nhiều bước hoặc nhiều người; job chỉ xuất hiện khi server đã nhận yêu cầu xử lý. Nếu xử lý sau `finalSubmit` chạy nền, hãy tạo hoặc liên kết một job riêng thay vì đổi tên draft thành job.

## 11. Retry bắt đầu từ câu hỏi: request trước có thể đã thành công không?

Timeout không chứng minh server chưa nhận request. Client có thể mất response sau khi provider đã giữ hàng hoặc thu tiền. Trước khi gửi lại, hãy phân biệt lỗi trước khi request rời client, lỗi chắc chắn trước side effect, lỗi tạm thời và kết quả chưa xác định.

Thiết kế mỗi thao tác có side effect với identity ổn định, quy tắc idempotency và thời hạn retention. Nếu kết quả không rõ, tra cứu hoặc đối soát bằng identity đó; chỉ gửi lại theo chính sách an toàn. Retry cần giới hạn attempt/thời gian, backoff có jitter, timeout/deadline và phân loại lỗi. Không retry validation failure bằng cùng input, cũng không retry vô hạn một dependency đang quá tải.

`Prefer: wait` và `Prefer: respond-async` là preference được RFC 7240 định nghĩa; server có thể không áp dụng. `202 Accepted` chỉ nói request đã được nhận nhưng xử lý chưa xong. Nó không cam kết công việc cuối cùng chắc chắn được thực hiện. Contract API phải nói điều kiện chấp nhận bền vững, URL/status resource, retention và cách xử lý request gửi lại. Xem thêm bài [idempotency và cập nhật đồng thời](/vi/notes/go/api-idempotency-and-concurrent-updates/) và [async job](/vi/notes/go/api-bulk-operations-and-async-jobs/).

Cookbook xem queued replay là một cách fallback khi dependency vẫn lỗi sau khi retry hoặc đổi đích. Nhưng nếu workflow đã giữ hàng hay ghi dữ liệu ở một service khác, trả `202` có thể làm caller nghĩ một phần việc đã xong trong khi phần còn lại đang chờ. API phải cho biết job đã được lưu bền vững chưa, caller theo dõi ở đâu, các side effect đã hoàn tất được giữ hay bù thế nào, và request gửi lại có dùng lại cùng identity không.

## 12. Cancel, undo và compensation có phạm vi khác nhau

- **Cancel** yêu cầu hệ thống ngừng phần công việc chưa chạy hoặc chưa qua ranh giới commit. Nó không tự xóa những thay đổi đã hoàn tất.
- **Undo cục bộ** khôi phục một trạng thái mà cùng hệ thống còn kiểm soát, thường cần lưu thông tin trước thay đổi và có thể bị giới hạn thời gian.
- **Compensation** là một action nghiệp vụ mới nhằm giảm hoặc đảo hậu quả của action trước. Nó có thể thất bại, bị từ chối, cần retry hoặc tạo một trạng thái khác thay vì quay ngược thời gian.

Nếu kho đã giữ hàng, hệ thống có thể gửi action nhả reservation. Nếu cổng thanh toán đã ủy quyền, hệ thống có thể gửi void/refund tùy trạng thái và hợp đồng của nhà cung cấp. Hai việc đó không tạo ra một transaction nguyên tử xuyên qua các service. Phải lưu kết quả của từng bước bù, tiếp tục reconciliation khi còn chưa rõ và báo cho người dùng trạng thái chính xác.

Local undo của client chỉ sửa trạng thái ở client. Nó không đảo được side effect đã xảy ra tại server. Ngay cả một action server-side mang tên `undo` cũng chỉ làm đúng điều mà contract và implementation cam kết; tên link không tạo ra khả năng rollback phân tán.

## 13. Ví dụ theo dõi đến khi thanh toán timeout

Giả định API tạo job bền vững trước khi trả `202`, caller có thể GET progress, mỗi side effect có attempt ID ổn định và bước thanh toán hỗ trợ tra cứu theo attempt ID. Đây là contract của ví dụ, không phải điều RFC tự bảo đảm.

| Thời điểm | Task / state | Dữ liệu đã biết | Hành động an toàn tiếp theo |
| --- | --- | --- | --- |
| T0 | Job `queued` | `ORD-247`; chưa reservation | GET progress hoặc đợi action tiếp theo |
| T1 | `reserve-inventory: succeeded` | `reservationId=res-991` | Ghi/đọc shared state rồi tiếp tục |
| T2 | `authorize-payment: unknown` | Request `pay-247-a1` đã gửi, response timeout | Tra cứu trạng thái theo attempt ID; chưa tạo attempt mới |
| T3a | Provider xác nhận đã authorize | `paymentId=pay-801` | Không charge lại; tiếp tục xác nhận đơn |
| T3b | Provider xác nhận chưa nhận attempt | Không có payment | Retry cùng identity theo contract hoặc quyết định an toàn khác |
| T4 | Khách yêu cầu cancel sau khi đã authorize | Payment đã có side effect | Ngăn bước tương lai; thử void/refund nếu nghiệp vụ cho phép và theo dõi kết quả bù |

Nếu client đóng trang ở T2, job vẫn phải có owner và vòng đời riêng với request HTTP ban đầu. Khi client quay lại, nó GET progress và đọc state hiện tại; không suy ra “thất bại” từ việc trước đó không thấy response. Nếu API không hỗ trợ tra cứu hoặc idempotency đủ an toàn, thiết kế cần một reconciliation path và trạng thái `unknown` có thể hiển thị cho caller.

## 14. State-watch là lựa chọn của client, không phải server-defined job

Trong một tòa nhà, service quản lý có thể biết nhiệt độ, độ ẩm, trạng thái đèn và nhiều dữ liệu khác. Ứng dụng điều khiển đèn chỉ cần trạng thái đèn; màn hình môi trường lại cần nhiệt độ và độ ẩm. Nếu mỗi response luôn gửi toàn bộ trạng thái, client phải nhận dữ liệu dư thừa và service khó phục vụ những caller có nhu cầu khác nhau.

**State-watch** cho phép client chọn những phần trạng thái mà nó muốn thấy trong các lần tương tác tiếp theo. Service công bố danh sách field có thể theo dõi; client chọn một tập con; response sau đó có thể trình bày những giá trị đã chọn. Từ “watch” ở đây mô tả một lựa chọn dữ liệu trong workflow. Nó tự nó không tạo push notification, webhook hay một subscription luôn mở; nếu cần thông báo khi dữ liệu đổi, đó là một contract khác.

Recipe 7.13 nêu bốn nơi có thể mang lựa chọn đó:

| Cách truyền | Hợp khi | Cái giá cần cân nhắc |
| --- | --- | --- |
| Query string | Tập lựa chọn ngắn, dễ chia sẻ trong URL | URL dài khi chọn nhiều field; lựa chọn có thể phải lặp lại ở nhiều request |
| `Prefer` header | Client muốn biểu đạt một preference theo cơ chế header | RFC 7240 định nghĩa cơ chế chung, không định nghĩa sẵn ý nghĩa “hãy theo dõi các field này”; token riêng cần được mô tả và có cách xử lý khi server không hỗ trợ |
| Watch resource | Lựa chọn cần được lưu và dùng qua nhiều request | Tránh gửi lại danh sách mỗi lần, nhưng thêm resource, trạng thái, quyền truy cập và vòng đời cần quản lý |
| Request body | Tập lựa chọn phức tạp hoặc dài | Dễ mô tả cấu trúc hơn query, nhưng phải chọn method và semantics phù hợp; body không tự làm một request trở nên an toàn, cacheable hay retryable |

Tác giả đề xuất watch resource khi client cần duy trì lựa chọn qua nhiều bước. Mô hình tối thiểu có hai phần:

| Thành phần | Vai trò |
| --- | --- |
| `watchListResource` | Danh mục những field hoặc trạng thái service cho phép client theo dõi |
| `watchResource` | Lựa chọn hiện tại của một client hoặc một workflow |
| Mỗi watch element | Có thể mang `watchElementID`, URL, tên, giá trị và tag theo contract của API |
| Action ví dụ | `doWatchCreate`, `doWatchUpdate`, `doWatchClear`, `goWatchList`, `goWatchResource` |

Một lượt tương tác điển hình là: client theo liên kết `watch` để đọc danh mục; chọn một số field; tạo hoặc cập nhật watch resource; rồi dùng lựa chọn đó khi tiếp tục gọi service. Client có thể đổi lựa chọn hoặc xóa nó khi không cần nữa. Các relation và action ở đây là vocabulary của ví dụ trong sách; chúng không tự trở thành chuẩn HTTP.

Ví dụ HTTP/Siren ở Recipe 7.13 làm rõ luồng qua nhiều request:

1. `GET /building` trả representation của tòa nhà cùng hai liên kết: `watchList` để xem các phần tử có thể theo dõi và `watchSelected` để xem lựa chọn riêng của client. Sách minh họa cùng các liên kết đó trong `Link` header và trong body.
2. Client `GET` danh sách `watchList`. Mỗi phần tử có thể cho biết ID, URL, loại, tên và vị trí, chẳng hạn một cảm biến nhiệt hoặc bộ điều nhiệt ở tầng ba.
3. Client gọi action `select-elements` trên resource `watchSelected` bằng `PUT`, gửi các ID đã chọn. Sau đó `GET /building` có thể kèm trạng thái hiện tại của đúng các phần tử ấy.
4. Client có thể đọc riêng resource đã chọn, thay danh sách bằng `updateWatchList`, hoặc xóa nhanh bằng `clearWatchList`. Ví dụ của sách gửi danh sách dạng chuỗi phân tách bằng dấu phẩy; một API khác có thể chọn format khác, miễn client biết cách tạo và đọc nó.

Trong pattern này, mỗi API consumer có một resource lựa chọn riêng. Ví dụ của sách để client tạo identity/URL cho resource ấy, ghi nhớ rồi gửi lại khi cần; service nên trả URL đó trong các response tiếp theo để client không phải đoán. Đây là một quyết định thiết kế có chi phí: hai phía phải thống nhất cách tạo ID và URI, thời gian tồn tại, cách thay đổi resource và quyền sở hữu. Đừng coi một URI khó đoán là credential; kiểm tra quyền của consumer với từng field vẫn là bắt buộc.

Watch resource giảm việc lặp lại lựa chọn nhưng thêm trạng thái phía server. Hợp đồng cần quy định ai sở hữu và đọc được watch đó, từng field có nhạy cảm hay không, lựa chọn có hết hạn không, số field tối đa là bao nhiêu và chuyện gì xảy ra khi một field không còn khả dụng. Kiểm tra quyền phải áp dụng lên từng giá trị được trả về, không chỉ lên resource chứa danh sách. Nếu chỉ cần vài field cho một response, field selection đơn giản có thể đủ; state-watch đáng dùng khi lựa chọn cần tồn tại xuyên nhiều request hoặc bước workflow.

Đừng nhầm state-watch với job. Job là công việc server đã nhận và có tiến trình riêng; state-watch là lựa chọn của client về dữ liệu muốn quan sát. Cũng đừng mặc định nó là cơ chế realtime: polling, callback hoặc subscription cần được thiết kế riêng nếu use case yêu cầu cập nhật chủ động.

## 15. Workflow proxy không biến service cũ thành an toàn

Một workflow proxy có thể đặt trước một service không tuân giao thức task để cung cấp vài action tiện dụng. Nhưng proxy không thể tự biết thao tác cũ có thể lặp an toàn, hoàn tác được hay đang ở trạng thái nào sau timeout.

Chỉ bọc operation khi chủ service xác nhận semantics và có cách xác minh kết quả. Read-only operation thường dễ proxy hơn; operation tạo side effect cần identity, đối soát, retry policy và compensation đã thiết kế rõ. Proxy thêm một hop lỗi và một nơi cần bảo vệ. Nếu có thể, sửa contract của service gốc hoặc giữ orchestration ở lớp use case có hiểu biết domain thay vì giả vờ adapter tạo được bảo đảm còn thiếu.

### Proxy phải tự định nghĩa được `Execute`, `Repeat` và `Revert`

Một workflow proxy bọc API cũ bằng một giao diện task mà workflow engine hiểu. Trong pattern của Cookbook, nó cần các action tương ứng với thực thi (`Execute`), lặp lại an toàn (`Repeat`) và hoàn tác (`Revert`), cùng khả năng đọc/ghi shared state và chuyển tiếp correlation ID. Đây là hợp đồng do ứng dụng định nghĩa; tên action không tự tạo ra bảo đảm HTTP hay làm thao tác phía sau trở nên idempotent.

Trước hết hãy hỏi target service có làm thay đổi dữ liệu phía server không:

- Với thao tác chỉ đọc hoặc phép tính thuần, `Repeat` thường có thể chạy lại; `Revert` có thể không có ý nghĩa vì chưa tạo side effect.
- Nếu target ghi dữ liệu, proxy phải biết chính xác thao tác nào đã xảy ra và có cách lặp lại an toàn. `Revert` phải đảo đúng phần thay đổi mà action đó tạo ra, không xóa một cập nhật mới của người khác.
- Nếu service đích đã có action lặp/hoàn tác với semantics rõ ràng, proxy có thể nối tới action ấy. Nếu không, chỉ tự viết logic khi nhóm kiểm soát target và hiểu các side effect phụ thuộc phía sau.

Điều nguy hiểm là chỉ nhìn thấy một endpoint rồi giả định nó đã cho biết mọi thay đổi. Target có thể cập nhật thêm ticket, log nghiệp vụ hay resource khác; một thay đổi mới hoặc một service khác có thể xuất hiện sau đó. Khi không kiểm soát target, proxy không thể chứng minh `Revert` sẽ khôi phục đúng trạng thái. Vì vậy Cookbook khuyến nghị chỉ proxy service chỉ đọc, trừ khi bạn thật sự kiểm soát dịch vụ ghi và đã xác minh được `Repeat` lẫn `Revert`.

#### Ví dụ: bọc dịch vụ tính VAT

Giả sử `computeVAT` là service cũ chỉ thực hiện phép tính. Proxy `workflowVAT` có thể đọc shared state, điền form `inputVATData`, gọi `executeVATComputation`, rồi ghi kết quả trở lại shared state. Action `repeatVATComputation` đọc lại cùng dữ liệu và tính lại; `RevertVATComputation` xóa kết quả do lần tính đó tạo ra rồi ghi shared state về trạng thái trước action. Với một service thuần tính toán, “revert” ở đây chỉ dọn kết quả trung gian; không được mô tả nó như hoàn tác một khoản thuế đã ghi vào sổ cái.

Mỗi request/response qua proxy nên mang correlation ID của job và request ID của task để có thể nối trace giữa workflow engine, proxy và target. Dù vậy, proxy thêm một service và một network hop: giờ còn phải xử lý timeout, disconnect, lỗi ở proxy lẫn target, và trạng thái chưa rõ sau khi một phía đã thực hiện side effect.

Nếu có thể sửa hoặc thay service cũ để nó tuân cùng hợp đồng workflow, làm vậy thường đơn giản hơn việc duy trì adapter nặng. Khi chưa thể thay, proxy có thể là bước chuyển tiếp hữu ích để đưa workflow vào quy trình hiện tại; hãy xem đó là cách migration có chủ đích và xác định điều kiện bỏ proxy.

## 16. Action phụ và link thường dùng nên có ngữ cảnh

Khi một resource có rất nhiều action, có thể tách nhóm hành động liên quan thành resource riêng. Một danh sách thao tác thường dùng cũng có thể được tối ưu bằng liên kết riêng. Cookbook mô tả các pattern như related actions và most-recently-used link; đây là cách tổ chức affordance, không phải yêu cầu bắt buộc của hypermedia.

Nếu dùng action gần đây, cá nhân hóa theo identity và quyền truy cập. Không để link cũ cấp quyền vượt quá kiểm tra server; mọi action vẫn phải xác thực khi được gọi. Với danh sách lớn hay query có thể phát lại, xem riêng bài [pagination, filtering và sorting](/vi/notes/go/api-pagination-filtering-sorting-and-limits/) và [caching, conditional request](/vi/notes/go/api-caching-conditional-requests-and-negotiation/).


### Dời danh sách action dài sang resource `related`

Khi một trạng thái có hàng chục action hoặc form hợp lệ, gửi toàn bộ danh sách trong mọi response làm payload lớn và khiến service phải xây lại các lựa chọn ở mỗi lần gọi. Recipe 7.8 đề xuất giữ các link thiết yếu trong response chính, rồi thêm link `rel="related"` để caller lấy resource chứa những action còn lại. Request thứ hai chỉ phát sinh khi client cần danh sách đầy đủ.

Trong ví dụ Collection+JSON, resource liên quan có thể liệt kê `list`, `filter`, `create`, các bộ lọc như `needs-approval` và link quay về `home`. Danh sách có thể phụ thuộc dữ liệu hiện có, maintenance mode, trạng thái ứng dụng client hoặc danh tính người gọi; lần đọc khác có thể trả tập link khác. Client nên dùng relation để khám phá target thay vì tự ghép URL. Server vẫn kiểm tra quyền, dữ liệu và trạng thái khi action được gọi.

Luồng client có thể thử tìm `checkout` trong response ban đầu; nếu chưa có, theo link `related` rồi tìm lại. Đóng cách tìm này trong helper để màn hình nghiệp vụ không phải biết lúc nào cần thêm request. Nếu action vẫn vắng mặt, giao diện xử lý theo quy tắc nghiệp vụ thay vì giả định target sẽ tồn tại.

`related` là link relation đã đăng ký với ý nghĩa khái quát “chỉ tới một resource liên quan”. Dùng target đó như danh sách action là semantics của contract ứng dụng; tên relation tự nó không định nghĩa collection nào, cách phân trang hay quyền nào. Xem [IANA Link Relations](https://www.iana.org/assignments/link-relations/) và [RFC 8288: Web Linking](https://www.rfc-editor.org/rfc/rfc8288.html).

### Danh sách WIP cũng cần link theo trạng thái

`listWIP` và `filterWIP` giúp tìm hồ sơ; representation của collection nên cho biết client có thể đi đâu tiếp theo ở đúng trang và đúng trạng thái đó. Đừng để client tự đoán rằng trang nào cũng có `previous`, `next`, `submit` hay `cancel`. Cách chọn link `first`/`previous`/`next`/`last`, chọn một mục, thoát lượt duyệt hoặc về resource gốc được giải thích cùng trade-off truy vấn trong [ghi chú phân trang](/vi/notes/go/api-pagination-filtering-sorting-and-limits/).

### MRU: đưa một vài liên kết gần đây vào đúng ngữ cảnh

`MRU` (*most recently used*) là một lối tắt cho các resource hoặc action mà consumer thường mở gần nhau. Ý tưởng không phải nhét mọi lựa chọn vào từng response: giữ các action thiết yếu trong response chính, rồi thêm vài link gần đây để người dùng khỏi phải gọi `related` chỉ để tìm lại đường thường dùng. Link MRU là tiện ích điều hướng, không phải danh sách đầy đủ và cũng không phải tín hiệu về ý định chắc chắn của caller.

Có thể giữ lịch sử URL ngắn ở phạm vi service hoặc theo người dùng. Mỗi lần resource được dùng, ghi link (có thể kèm số lần dùng), đặt giới hạn độ dài và bỏ mục cũ khi vượt giới hạn. Cookbook gợi ý khoảng ba đến năm link thường đủ; số này là gợi ý cho ví dụ, không phải ngưỡng chuẩn. Đừng suy ra ý định bằng cách lưu header hay metadata request không liên quan. Nếu không muốn theo dõi lịch sử, vẫn có thể đưa các link ổn định, hay cần như `home` hoặc collection.

Danh sách theo user có thể phù hợp hơn khi các caller có vai trò khác nhau, nhưng phải lọc theo quyền và context hiện tại trước khi trả response. Link từng hợp lệ có thể hết hiệu lực khi trạng thái service đổi, và việc link xuất hiện không cấp quyền: server vẫn xác thực, phân quyền và kiểm tra state lúc caller dereference hoặc thực hiện action. Hãy giới hạn dữ liệu lịch sử và cân nhắc cho consumer tắt MRU hoặc chọn số link trả về; link nào từng được dùng cũng không đồng nghĩa link đó còn hợp lệ bây giờ.

Nếu chỉ trả một vài link, đặt chúng trong body của representation theo format API. Khi danh sách dài, response có thể chứa một link tới resource MRU riêng để client lấy khi cần; tránh dồn cả danh sách dài vào HTTP header. Cookbook dùng token `mru` trong ví dụ để minh họa relation này, nhưng registry IANA hiện không liệt kê `mru` là relation đã đăng ký (đã kiểm tra ngày 22/11/2026). Vì vậy, đừng quảng bá nó như relation chuẩn; nếu dùng trong format body, định nghĩa rõ trong profile/API contract. Với HTTP `Link` header theo RFC 8288, relation mở rộng cần URI tuyệt đối do bên định nghĩa kiểm soát, chẳng hạn `rel="https://api.example.org/rels/mru"`. Kiểm tra [IANA Link Relations](https://www.iana.org/assignments/link-relations/) và [RFC 8288 §2.1.2](https://www.rfc-editor.org/rfc/rfc8288.html#section-2.1.2).

MRU nên giúp tìm action quen thuộc mà không làm client bỏ qua khám phá trạng thái hiện tại. Dùng link thông thường trong response, cho caller chọn cách hiển thị nếu cần; một danh sách gần đây không thay thế `related` khi cần toàn bộ action, cũng không thay thế contract cho pagination hay filtering.

## 17. Khi lỗi cần con người, hãy giữ đủ ngữ cảnh nhưng giới hạn dữ liệu

Thông báo cần hỗ trợ nên đưa identity job/task, bước cuối đã biết, trạng thái chưa chắc chắn, thời điểm và lỗi có thể hành động. Người hỗ trợ cần tìm được progress, shared state phù hợp và liên kết quan sát nội bộ theo quyền được cấp.

Không gửi mọi header, payload thanh toán, token hay dữ liệu cá nhân qua email/chat cảnh báo. Tách thông tin chẩn đoán khỏi bí mật, che dữ liệu nhạy cảm, giới hạn retention và bảo vệ link quản trị. “Call for help” là một lối thoát vận hành; nó không thay trạng thái rõ ràng hay cơ chế reconciliation.

### Đóng gói sự cố để người trực có thể hành động

Một workflow bị kẹt không nên chỉ gửi dòng “job failed”. Người nhận cần biết workflow nào đang chạy, job/task nào gặp vấn đề, trạng thái hiện tại, bước đã hoàn thành, lỗi hoặc trace liên quan, cùng link tới progress và shared state. Cookbook minh họa việc lưu các thông tin đó thành incident record có thể đọc bằng máy; cùng record cũng có thể được trình bày thành trang cho người hỗ trợ.

```json
{
  "workflow": "checkout",
  "jobId": "job_8f31",
  "status": "blocked",
  "tasks": ["reserve-inventory: succeeded", "charge-payment: outcome-unknown"],
  "links": {
    "progress": "/jobs/job_8f31/progress",
    "sharedState": "/jobs/job_8f31/state",
    "errorReport": "/incidents/inc_24a"
  }
}
```

Đây là hình dạng minh họa của ứng dụng, không phải schema chuẩn. Khi lỗi không thể tự xử lý, hệ thống có thể gửi email, SMS hoặc kênh liên lạc phù hợp tới người phụ trách; tài liệu workflow nên có ít nhất một địa chỉ liên lạc còn hoạt động. Thông báo có thể đính kèm gói chẩn đoán hoặc gửi link tới incident record. Link thường dễ thu hồi và kiểm soát quyền hơn bản sao dữ liệu gửi qua nhiều hệ thống.

Trang sự cố nên giúp người trực xem lại trạng thái trước khi chọn tiếp tục, chạy lại hay hủy. Nếu chọn chạy lại, hãy kiểm tra side effect trước đó có kết quả chưa rõ hay không; thao tác tiếp tục phải tuân theo cùng identity và quy tắc chống trùng của workflow. Workflow được khai báo bằng code đôi khi cần đính kèm vị trí source hoặc thông tin trace đã sinh ra để người trực tìm đúng đoạn xử lý.

Incident record cũng là dữ liệu để cải thiện hệ thống: xem lỗi nào lặp lại, bước nào thường phải nhờ người xử lý và nguyên nhân đã được khắc phục chưa. Nếu tổ chức đã có hệ thống quản lý incident, hãy nối cảnh báo và việc phân tuyến vào đó. Tự xây dashboard hay bộ công cụ vận hành có thể hữu ích, nhưng khi ấy nhóm đang nhận thêm trách nhiệm duy trì một nền tảng hỗ trợ workflow.

## 18. Máy chủ có thể scale nội bộ mà không đổi hợp đồng công khai

Queue và cluster có thể giúp phân phối task, nhưng caller không cần biết tên queue, partition hay worker cụ thể nếu đó không thuộc contract. Điều API phải nói là lúc nào job được nhận, ai sở hữu vòng đời, đọc progress ở đâu, retry/cancel có nghĩa gì và kết quả lưu được bao lâu.

Khi một service không thể xử lý tải, giới hạn concurrency, quota, thời gian chờ, kích thước WIP và số job đang mở là một phần của thiết kế. OWASP API4:2023 cũng nêu timeout, kích thước upload, số operation trong một request và chi phí dịch vụ bên thứ ba là các giới hạn cần đặt phù hợp. Không hứa progress tức thì nếu hệ thống chỉ cập nhật theo chu kỳ; công bố freshness hoặc thời gian poll hợp lý. Queue không làm mất nhu cầu idempotency, theo dõi kết quả chưa rõ hay xác định ranh giới compensation.

Cookbook xem queue và cluster là cách triển khai phía trong: API bên ngoài vẫn giữ địa chỉ và cách theo dõi job ổn định. Điều này giúp thay đổi số worker mà không buộc caller phải biết job đang nằm ở máy nào. Nhưng nhiều worker không tự động biến thành nhiều năng lực xử lý nếu database hoặc service phía sau đã chạm giới hạn; hãy scale theo sức chịu tải của cả đường đi và theo dõi tuổi backlog, không chỉ số lượng máy.

## 19. Trả lời câu hỏi vận dụng

**Local undo của client có đảo được side effect ở server không?** Không. Undo trên client chỉ đổi dữ liệu cục bộ như form hoặc lựa chọn đang hiển thị. Nó không làm server nhả hàng, hủy authorization hay xóa một lần gửi đã được xử lý.

Để thay đổi server, client cần gọi action được contract công bố. Action đó có thể chỉ yêu cầu cancel phần chưa chạy; để bù side effect đã commit, server hoặc domain cần một compensation riêng như release reservation hay refund. Compensation cũng có thể lỗi và cần được theo dõi như công việc có trạng thái. Client phải GET resource/progress để biết kết quả; không được suy ra rollback thành công chỉ vì nút đã biến mất khỏi giao diện.

### Bài tập chương 14.1: đơn hàng cần người duyệt trong giờ làm việc

Giả sử dịch vụ bán gỗ chỉ xác minh đơn bằng người thật trong giờ hành chính. API cần phân biệt “đã tiếp nhận yêu cầu” với “đơn đã được duyệt”. Nếu hệ thống lưu yêu cầu bền vững ngay, có thể trả `202 Accepted` với resource ở trạng thái `awaiting_review`; sau đó công bố các trạng thái như `approved`, `rejected` hoặc `needs_information`, và chỉ bắt đầu giao hàng sau khi được duyệt. Người dùng có thể polling resource hoặc nhận callback nếu server của họ truy cập được; status resource vẫn là nơi xác nhận kết quả.

Nếu sản phẩm không được phép nhận yêu cầu ngoài giờ—chứ không chỉ chưa thể duyệt—đừng trả `202` rồi để request mơ hồ. Hãy công bố giờ tiếp nhận, thời điểm mở lại và cách retry; nếu server chưa lưu công việc, đừng khiến người dùng tưởng rằng yêu cầu đã được xếp hàng. Đây là phương án suy luận từ đề bài, không phải đáp án chính thức của nhà xuất bản.

Đáp án ở Appendix 18 bổ sung một bước kiểm tra trước khi dựng workflow cho người duyệt: việc cần người thật có thật sự cần thiết không? Nếu service đã biết loại gỗ, kích thước, tồn kho và khối lượng công việc, nó có thể xác minh đơn tự động. Chỉ giữ trạng thái `awaiting_review` khi còn quyết định mà hệ thống không thể đưa ra theo quy tắc đã công bố. Vì vậy `202` chỉ hợp lý khi request được nhận và lưu bền vững; `503` cũng không nên dùng để né một bước xác thực mà service có thể thực hiện. Đây là nhận xét thiết kế của bài tập, không phải quy tắc status cho mọi API.

### Đáp án Appendix 18 cho bài 14.2: thông báo thay cho polling liên tục

Bài tập nêu việc client liên tục hỏi trạng thái kiện hàng dù service đã có rate limit. Rate limit bảo vệ tài nguyên provider, nhưng không loại bỏ các request thừa và chi phí tích hợp của consumer. Lời giải gợi ý API đăng ký webhook để báo khi trạng thái shipment thay đổi. Consumer vẫn cần đọc resource trạng thái để xác nhận kết quả và đối soát callback có thể đến trễ hoặc lặp; webhook không nên trở thành nguồn trạng thái duy nhất.

## 20. Tự kiểm tra một workflow

- Mỗi resource có một vai trò và owner dễ giải thích không?
- WIP có thể chỉnh trước khi submit; job chỉ bắt đầu khi đã nhận request theo contract?
- Progress là snapshot có retention/freshness rõ, tách khỏi shared business state và audit log?
- Các task có identity để đối soát kết quả timeout và retry không?
- Client biết action nào đang có ở state hiện tại, nhưng server vẫn kiểm tra lại quyền và điều kiện?
- Cancel dừng ở ranh giới nào; side effect đã xong được giữ và báo ra sao?
- Compensation là operation mới, có thể thất bại và có progress riêng chưa?
- Nếu client mất kết nối rồi quay lại, nó có thể tiếp tục từ resource bền vững mà không chạy lặp side effect không?
- Status, retry, retention, quyền xem, quota và hỗ trợ vận hành đã được mô tả chưa?

## 21. Nguồn đọc và phạm vi

- RESTful Web API Patterns and Practices Cookbook, Chương 7 §7.10 tiếp nối, PDF vật lý pp.379–381 (R0379): lưu WIP sau từng bước, archive hồ sơ hoàn tất/bỏ dở, lọc danh sách theo người nhận việc/hạn xử lý, và dùng một document cho client máy hoặc các tab cho giao diện người dùng. Các cách này là lựa chọn thiết kế; quyền, retention và reuse cần được định nghĩa riêng.
- RESTful Web API Patterns and Practices Cookbook, Chương 7 §7.11, PDF vật lý pp.382–386 (R0379): cách WIP dùng link theo trạng thái để duyệt danh sách được triển khai chi tiết trong [ghi chú phân trang](/vi/notes/go/api-pagination-filtering-sorting-and-limits/).
- RESTful Web API Patterns and Practices Cookbook, Chương 7, Recipes 7.12–7.13, PDF vật lý pp.387–394 (R0387): partial form submit theo từng phần và state-watch do client lựa chọn; tên action/resource là vocabulary của pattern, không phải chuẩn HTTP. Trang 395 mở phần ví dụ HTTP chi tiết và thuộc R0395.
- RESTful Web API Patterns and Practices Cookbook, Chương 7, Recipe 7.13, PDF vật lý pp.395–398 (R0395): request/response Siren, `watchList` và `watchSelected`, danh mục element, chọn/sửa/xóa danh sách, URI riêng theo consumer, và lý do pattern chỉ hợp khi client cần đánh giá một tập giá trị nhỏ.

- RESTful Web API Patterns and Practices Cookbook, Ch. 2, “Empowering Extensibility with Hypermedia Workflow,” physical PDF pp.70–76: checkout task dependencies, independent service boundaries, orchestration/choreography, declarative workflow documents, shared state, agreed action semantics, runtime observation, time limits, and human escalation. The book’s `maxTTL` and workflow actions are proposals, not HTTP standards.
- RESTful Web API Patterns and Practices Cookbook, chương 7, *Hypermedia Workflow*, PDF vật lý pp.339–346 (R0339): nhóm pattern của chương; action và ranh giới task/job; `correlation-id`/`request-id`; checkout compensation; shared-state HTTP resource, URL/link, và khác biệt với progress.
- RESTful Web API Patterns and Practices Cookbook, chương 7, Recipes 7.2–7.4, PDF vật lý pp.347–354 (R0347): nạp state trước job, update item có thể lặp, mapping state vào form, điều phối đơn giản bằng source code và `202` job resource, giới hạn của parallel call/error handling, cùng trade-off của Hyper-CLI DSL với shell script. Các link/action/vocabulary của Cookbook là proposal/pattern của tác giả, không phải chuẩn HTTP.
- RESTful Web API Patterns and Practices Cookbook, chương 7, Recipes 7.5–7.7, PDF vật lý pp.355–362 (in trong sách pp.331–338; R0355): schema tài liệu khai báo cho job/task, action và quản lý record trong RESTful JCL, giới hạn chạy song song của recipe, TTL/archive và đầu mục về progress resource. Phần progress bắt đầu ở p362 và được mở rộng trong [bài bulk và async job](/vi/notes/go/api-bulk-operations-and-async-jobs/). Vocabulary này là pattern của tác giả, không phải chuẩn HTTP.
- RESTful Web API Patterns and Practices Cookbook, chương 7, Recipe 7.8 và phần mở đầu Recipe 7.9, PDF vật lý pp.366–370 (in pp.342–346; R0363): tách related actions thành resource riêng, thay đổi action theo trạng thái/ngữ cảnh, client khám phá action fallback và vấn đề response phải chọn giữa gọn với đủ lựa chọn. Link relation `related` có ý nghĩa chuẩn chung; danh sách action vẫn cần contract của API.
- RESTful Web API Patterns and Practices Cookbook, chương 7, Recipe 7.9 và §7.10, PDF vật lý pp.371–378 (in pp.347–354; R0371): cửa sổ link MRU có giới hạn, lịch sử theo service/người dùng, lọc theo context/quyền, lựa chọn link trong body hoặc resource MRU riêng; WIP bền vững, bộ action list/filter/create/read/update/cancel/share/submit, bước nhập liệu liên kết, handoff và submit để xem xét. `mru` là token ví dụ của sách, không có trong registry IANA ở lần kiểm tra 22/11/2026; dùng trong HTTP `Link` header cần tuân theo relation mở rộng của RFC 8288.
- [IANA Link Relations](https://www.iana.org/assignments/link-relations/) và [RFC 8288: Web Linking](https://www.rfc-editor.org/rfc/rfc8288.html): registry và framework của link relations.
- *RESTful Web API Patterns and Practices Cookbook*, Chapter 6, Recipe 6.3, physical PDF pp.282–284: an incremental WIP form can collect related entity data before a final submit; a large flattened payload may suit M2M better than human-facing forms.
- RESTful Web API Patterns and Practices Cookbook, Ch. 5, Recipe 5.16, PDF pp.256–261: queued replay là fallback có phối hợp với client, nhất là khi request đã đi cùng các side effect khác.
- RESTful Web API Patterns and Practices Cookbook, Ch. 5, Recipe 5.4, physical PDF pp.200–204: public action names and inputs can form a use-case boundary around internal functions; onboarding and `declineContract` can coordinate multiple services. The latter example does not specify error or partial-update handling and is not a distributed-transaction guarantee. Recipe 7.10 is the source pointer for a longer WIP flow.
- The Design of Web APIs, ấn bản thứ hai, chương 10, *Designing user-friendly, interoperable operation flows*: đánh giá flow từ đầu đến cuối, giảm bước lặp và client-side rule trong khi giữ đúng phạm vi domain. Chi tiết về job dài và 202 được tổng hợp ở [bulk và async job](/vi/notes/go/api-bulk-operations-and-async-jobs/).
- *The Design of Web APIs, Second Edition*, Chương 14 §§14.7–14.7.4, physical PDF pp.391–394: status resource, polling và progress, callback, OpenAPI callback contract, cùng cách chọn preference đồng bộ/bất đồng bộ. Các phần trang 392–394 được audit ở R0392 và định tuyến sang W076, W080, W085, W087.
- [RFC 9110 §15.3.3 — 202 Accepted](https://www.rfc-editor.org/rfc/rfc9110.html#name-202-accepted): request đã được chấp nhận nhưng chưa hoàn tất; response không thể báo status cuối của xử lý async.
- [RFC 9110 §9.2.1 — Safe Methods](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.1): `GET` được định nghĩa là safe; thao tác làm đổi trạng thái phải dùng semantics ghi phù hợp.
- [RFC 7240 — Prefer Header for HTTP](https://www.rfc-editor.org/rfc/rfc7240.html): `respond-async` và `wait` là preference; server có thể bỏ qua.
- [RFC 8288 — Web Linking](https://www.rfc-editor.org/rfc/rfc8288.html): mô hình link trong HTTP; relation/action domain vẫn cần vocabulary và contract của API.
- [OWASP API4:2023 — Unrestricted Resource Consumption](https://api-security.owasp.org/editions/2023/en/0xa4-unrestricted-resource-consumption/): timeout, kích thước upload, số operation mỗi request và chi phí provider cần có giới hạn phù hợp.
- [Go package context](https://pkg.go.dev/context) và [net/http Request.Context](https://pkg.go.dev/net/http#Request.Context): vòng đời context của request; worker chạy nền cần vòng đời riêng được quản lý.
- [Go Code Review Comments — Contexts](https://go.dev/wiki/CodeReviewComments#contexts): truyền context tường minh và làm rõ vòng đời goroutine.
- [Idempotency và cập nhật đồng thời](/vi/notes/go/api-idempotency-and-concurrent-updates/) cùng [bulk, partial result, async job](/vi/notes/go/api-bulk-operations-and-async-jobs/) đi sâu các hợp đồng liền kề.

- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.546 (printed p.508), Exercise 14.1: nếu hệ thống có thể tự xác thực loại gỗ, kích thước, tồn kho và workload, hãy xem lại việc bắt con người duyệt như một bước bắt buộc. Exercise 14.2 chỉ bắt đầu ở p.546; phần lời giải nằm ở block kế tiếp.

**Nguồn bổ sung:** *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF p.547 (printed p.509), Exercise 14.2: thay các lần poll lặp bằng webhook báo thay đổi shipment; giữ resource trạng thái làm nơi xác nhận kết quả.

---
title: "Serverless, FaaS và event handler"
category: "System Design"
tags: ["system-design", "serverless", "faas", "event-driven", "functions"]
description: "Theo dõi một sự kiện từ lúc được phát đến khi function gọi dịch vụ bên ngoài để hiểu FaaS, serverless, state bền, timeout, retry, cold start và ranh giới triển khai."
updated: 2026-11-28
translationKey: "system-design/serverless-event-handlers-and-boundaries"
draft: false
---

Một người vừa tạo tài khoản. Hệ thống cần gửi thư chào mừng, có thể đăng ký nhận bản tin và đôi khi cần chờ một nhân viên duyệt trước khi bật một quyền nào đó. Nếu nhét toàn bộ việc này vào request tạo tài khoản, thao tác chậm nhất sẽ giữ người dùng chờ. Nếu tách từng việc thành function, ta lại phải lo event bị gửi lại, function hết thời gian sau khi dịch vụ thư đã nhận yêu cầu, và trạng thái nào cho biết việc thật sự hoàn tất.

Bài này dùng luồng đăng ký đó để hiểu function-as-a-service (FaaS) và xử lý theo sự kiện. Ta sẽ phân biệt mô hình chạy với cách vận hành, chọn đúng ranh giới cho function, rồi theo dõi một lần timeout để thấy vì sao hệ thống vẫn cần state bền và quy tắc retry.

Bạn nên biết [giao tiếp qua API](/vi/notes/network/api-communication/), [timeout và retry](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/) và [transactional outbox](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/). Khi workflow có queue, batch hoặc fan-in, bài [work queue và batch DAG](/vi/notes/system-design/work-queues-batch-dags-and-coordination/) đi sâu vào scheduler và coordination.

## 1. Một hàm chạy theo sự kiện không làm biến mất máy chủ

Ứng dụng không cần luôn chạy để làm mọi việc. Một function có thể chỉ khởi chạy khi có request, một tệp mới, một event hoặc một lịch hẹn. Nhà cung cấp tạo môi trường thực thi, đưa dữ liệu vào handler, thu kết quả rồi quản lý vòng đời của môi trường đó.

“Không có máy chủ” mô tả điều đội phát triển không phải tự cấp phát và quản lý ở tầng thấp. Máy tính, hệ điều hành và mạng vẫn chạy ở đâu đó; chỉ là nhà cung cấp hoặc một nền tảng khác chịu trách nhiệm vận hành chúng. Vì vậy serverless là một cách tổ chức và vận hành dịch vụ, không phải khẳng định rằng hệ thống không còn compute.

## 2. Serverless và FaaS mô tả hai điều khác nhau

**FaaS** (function-as-a-service) là mô hình triển khai trong đó một handler được gọi để xử lý một đơn vị request hoặc event. **Serverless** rộng hơn: người dùng sử dụng dịch vụ mà không trực tiếp quản lý máy chủ bên dưới. Cơ sở dữ liệu được quản lý hay một nền tảng container được cung cấp như dịch vụ cũng có thể mang đặc tính serverless mà không chạy theo mô hình event-driven function.

Chiều ngược lại cũng có thể xảy ra. Một nhóm có thể cài nền tảng FaaS mã nguồn mở trên cụm máy họ tự vận hành. Cách chạy vẫn hướng sự kiện, nhưng đội đó vẫn chịu trách nhiệm về máy, bản vá, capacity và availability. Khi đánh giá một kiến trúc, hãy hỏi hai câu riêng: “Mã được gọi theo mô hình nào?” và “Ai vận hành compute cùng capacity?”

## 3. Một lần gọi đi qua những ranh giới nào

Một invocation thường đi qua các bước sau:

1. Trigger nhận một request hoặc event và quyết định gọi handler.
2. Runtime tạo hoặc lấy một execution environment phù hợp.
3. Handler đọc input, gọi các dịch vụ cần thiết và tạo kết quả.
4. Nền tảng hoặc invoker nhận kết quả, error hay timeout theo hợp đồng của trigger.
5. Môi trường có thể được tái sử dụng, đóng lại hoặc thay bằng môi trường mới.

Với HTTP đồng bộ, caller thường chờ response. Với event bất đồng bộ, người phát có thể nhận xác nhận đã đưa event vào hàng đợi mà chưa biết handler đã hoàn thành nghiệp vụ hay chưa. “Request được nhận”, “function kết thúc” và “thay đổi nghiệp vụ đã được xác nhận” là ba mốc khác nhau. Thiết kế phải nói rõ mốc nào cho phép bước kế tiếp bắt đầu.

## 4. Điều FaaS làm nhẹ cho đội phát triển

Một function nhỏ giúp đội đưa một thao tác hẹp vào chạy mà không phải tự quản lý toàn bộ web server hoặc worker pool. Nền tảng có thể tạo thêm môi trường khi tải tăng, thay môi trường bị lỗi và tắt những môi trường không cần thiết. Điều này giảm công việc triển khai và capacity planning do nhóm ứng dụng trực tiếp xử lý.

Đơn vị nhỏ cũng tạo một điểm mở rộng dễ hiểu: “khi có ảnh mới, chạy bước tạo thumbnail.” Nhóm có thể thêm handler cho một loại event mà không sửa mọi thành phần đang xử lý request chính. Đây là lợi ích về tốc độ thay đổi và ranh giới triển khai; nó không tự bảo đảm event được xử lý đúng một lần, state được giữ bền hay các function phối hợp đúng thứ tự.

Một số nền tảng vẫn yêu cầu package, image, cấu hình, quyền truy cập và pipeline triển khai. Ý của mô hình là giảm phần hạ tầng mà nhóm phải tự vận hành, không phải xóa bỏ quy trình build, release, security và vận hành ứng dụng.

## 5. Độ tách rời làm việc quan sát khó hơn

Các function độc lập thường chỉ trao đổi qua mạng. Điều đó làm chúng dễ triển khai riêng hơn, nhưng cũng làm một luồng nghiệp vụ bị phân tán qua nhiều handler, trigger, queue và kho dữ liệu. Nhìn một function chạy thành công chưa đủ để trả lời người dùng đăng ký có nhận thư hay không; ta cần ghép các lần gọi thành một workflow.

Ví dụ, A gọi B, B gọi C và C phát event kích hoạt lại A. Nếu điều kiện dừng không bao giờ đúng, một yêu cầu có thể tạo vòng lặp invocation. Thời gian chạy giới hạn từng lần không nhất thiết chặn vòng lặp toàn hệ thống: các lần gọi ngắn vẫn có thể tiếp tục tạo invocation và chi phí mới.

Mỗi event nên mang một workflow/correlation ID ổn định. Trace cần cho biết function nào phát event, function nào nhận, lần gọi nào retry và bước nào đã hoàn tất. Với workflow do cấu hình tạo ra, có thể kiểm tra chu trình trước khi triển khai; với luồng có feedback hợp lệ, cần điều kiện dừng, giới hạn số lần hoặc ngân sách thời gian/chi phí. Giám sát invocation riêng lẻ không thay thế quan sát end-to-end.

## 6. Khi nào một function là đơn vị phù hợp

FaaS thường phù hợp khi công việc có đầu vào rõ, kết thúc trong thời hạn nền tảng cho phép, có thể mở rộng theo số request/event và không cần giữ một tiến trình chạy liên tục. Ví dụ: chuẩn hóa một request, xử lý metadata của ảnh mới, phát một thông báo sau một thay đổi đã commit, hoặc chạy một phép kiểm tra nhỏ theo lịch.

Hãy kiểm tra cả phần quanh handler. Nếu mỗi function đều gọi database, broker, email provider và ba function kế tiếp, chi phí network, connection, quyền truy cập, retry và theo dõi có thể lớn hơn phần tính toán. Một handler nhỏ hợp lý khi nó có trách nhiệm rõ và ranh giới lỗi có ích; chia mọi vài dòng code thành một function riêng không tự tạo ra thiết kế tốt.

## 7. Công việc kéo dài cần worker bền

Video transcoding, nén hàng gigabyte log hoặc xử lý một batch có thể kéo dài lâu hơn giới hạn một invocation. Gọi function theo lịch không biến một phép tính dài thành một worker bền: nó chỉ tạo các lần chạy có thời hạn. Nếu mỗi lần xử lý không kịp số việc mới đến trước lần kế tiếp, backlog vẫn tăng; nếu công việc phải giữ một tiến trình, bộ nhớ hoặc file cục bộ lâu dài, function ngắn hạn có thể là đơn vị sai.

Giới hạn phụ thuộc nhà cung cấp và loại trigger. Tài liệu cấu hình AWS Lambda hiện ghi timeout của Event Function từ 1 đến 1.800 giây (30 phút), mặc định 3 giây. Lambda Managed Instances có ngoại lệ riêng: asynchronous invocation và event source mapping có thể đặt tối đa 5.400 giây, trừ Amazon MQ và Amazon DocumentDB. Đây là giới hạn theo compute mode và trigger của AWS, không phải hợp đồng chung của FaaS. AWS còn có Durable Functions: một execution workflow có thể sống qua nhiều invocation, checkpoint giữa các bước, tạm dừng rồi resume và được cấu hình tối đa một năm; đây là workflow có state do AWS cung cấp, không phải một invocation chạy liên tục một năm hay khả năng mặc định của FaaS. Với việc vượt giới hạn phù hợp, hãy dùng worker hoặc batch job chạy lâu hơn, hay workflow bền có thể chia việc và lưu checkpoint. Bài [batch DAG](/vi/notes/system-design/work-queues-batch-dags-and-coordination/) giải thích cách chọn ranh giới đó; [mô hình lập trình Lambda](https://docs.aws.amazon.com/lambda/latest/dg/foundation-progmodel.html) mô tả riêng Durable Functions.

Một lịch hẹn vẫn hữu ích cho sự kiện gắn với thời gian, như gửi lời nhắc vào 9 giờ sáng. Nhưng polling một danh sách lớn mỗi vài phút để phát hiện item mới có thể lặp lại nhiều lần, tạo tải và chậm hơn trigger theo sự kiện. Cần so sánh event trigger, queue và lịch hẹn theo độ trễ, backlog, khả năng retry và cách biết đã xử lý đủ dữ liệu.

## 8. Dữ liệu lớn và thời gian khởi tạo

Giả sử API cần tra một index tìm kiếm lớn. Một function mới có thể phải tải thư viện, mở kết nối và nạp index trước khi trả lời request đầu. Nếu phần khởi tạo lâu hơn mục tiêu latency, mô hình scale-on-demand làm người dùng cảm nhận lần khởi động đó.

Môi trường đã khởi tạo có thể được giữ lại và dùng cho invocation sau. AWS gọi lần đầu cần chuẩn bị môi trường là cold start và lần tái sử dụng là warm start; thời gian khởi tạo có thể được tính vào duration. Nhưng warm start là cơ hội tối ưu, không phải nơi lưu dữ liệu lâu dài. Function có thể được chuyển sang môi trường khác hoặc bị đóng bất cứ lúc nào.

Một index lớn có thể được chia nhỏ, lưu ngoài và truy cập theo nhu cầu; hoặc phục vụ trong một process chạy lâu để giữ dữ liệu thường dùng trong RAM. Cách nào tốt hơn phụ thuộc latency, kích thước dữ liệu, số request trên mỗi lần khởi tạo, chi phí bộ nhớ và khả năng cập nhật index.

## 9. Scale-to-zero và chi phí thực

Mô hình trả theo request/thời gian chạy hấp dẫn khi dịch vụ phần lớn thời gian không có việc. Khi request đến thưa, ta tránh trả tiền cho CPU luôn chờ. Nhưng khi tải liên tục, số invocation và thời gian chạy có thể tăng cùng lượng request; một service/container chạy liên tục có thể rẻ hơn theo giá cụ thể, hoặc có thể không. Cần đo trên workload thật thay vì suy ra từ chữ “serverless”.

Chi phí không chỉ nằm ở compute của handler. Hãy tính số request, duration, bộ nhớ/CPU, initialization, network/data transfer, queue, database, logging, retries, reserved/provisioned capacity và công sức vận hành. Scale-to-zero có thể giảm phần compute nhàn rỗi nhưng không làm database, storage, queue, log hay capacity dự phòng miễn phí; request kế tiếp còn có thể chịu cold-start latency.

Với AWS Lambda, Event Functions mặc định tính theo số request và thời gian chạy. Managed Instances có phí request, giá EC2 và phí quản lý; chúng vẫn chạy Lambda Event Functions nhưng theo mô hình tính compute khác. Lambda Web Functions tính request, CPU hoạt động và bộ nhớ môi trường thực thi. Durable Functions còn tính durable operations cùng dữ liệu được ghi và lưu giữ; lúc workflow chờ, compute on-demand được tạm dừng, nhưng các khoản state/operation và những invocation khi chạy lại vẫn cần tính. Vì vậy đừng so sánh chỉ theo tên sản phẩm: hãy chọn đúng compute mode, vùng, cấu hình và workload rồi tính cả chi phí vận hành.

## 10. Chọn ranh giới deploy

Một function có thể là một handler rất nhỏ hoặc một bộ xử lý nhiều nhánh. Câu hỏi không phải “càng nhỏ càng tốt” mà là một đơn vị nào có thể được thay đổi, kiểm thử, cấp quyền, quan sát và phục hồi độc lập với chi phí hợp lý.

| Cách đóng gói | Hợp khi | Chi phí cần tính |
| --- | --- | --- |
| Function theo event | Công việc ngắn, kích hoạt rõ, tải biến thiên | Cold start, giới hạn invocation, retry theo trigger, nhiều hop mạng |
| Service/container chạy lâu | Cần tiến trình liên tục, giữ working set hoặc phục vụ nhiều request ổn định | Capacity nhàn rỗi, scaling, patching và vận hành process |
| Worker/batch job | Công việc dài, dữ liệu lớn, cần checkpoint hoặc queue | Scheduler, lưu intermediate, backpressure và retry |
| Workflow orchestrator | Nhiều bước, branch, chờ lâu hoặc failure policy khác nhau | Lưu state workflow, định nghĩa retry/timeout/compensation và theo dõi toàn luồng |

Các lựa chọn có thể cùng xuất hiện trong một hệ thống. Function có thể nhận event rồi đẩy một job dài vào worker; service có thể phát event để function xử lý phần phụ; orchestrator có thể phối hợp nhiều bước. Không cần ép mọi công việc vào cùng một runtime.

## 11. Decorator thay đổi request hoặc response

Một function có thể đứng giữa caller và API hiện có để thêm hoặc chuyển đổi dữ liệu mà không sửa handler chính. Ví dụ trong sách đặt một function trước REST API: function nhận request, bổ sung giá trị mặc định rồi chuyển request đã chuẩn hóa tới API.

```mermaid
flowchart LR
  C[Caller] -->|request| D[Decorator function]
  D -->|request đã chuẩn hóa| A[API chính]
  A -->|response| D
  D -->|response đã biến đổi nếu cần| C
```

Đây là một lớp chuyển đổi request/response. Vì thường là phép biến đổi không giữ state, function có thể được thêm sau và scale theo tải riêng. Nhưng một hop mạng mới cũng tạo thêm latency, timeout và điểm lỗi. Nếu transformation gắn chặt với logic nghiệp vụ hoặc luôn phải release cùng API, middleware trong cùng service có thể dễ vận hành hơn.

## 12. Thêm default mà không giấu hợp đồng

Ví dụ defaulting nhận object JSON. Nếu `name` chưa có giá trị thì tạo tên ngẫu nhiên; nếu `color` chưa có giá trị thì đặt thành `blue`; sau đó gọi API. Cách nhìn hữu ích là tách ba bước: đọc request, chuẩn hóa trường, gọi service chính.

Sách dùng Kubeless trên Kubernetes và Python 2.7 để triển khai ví dụ. Phần code vẫn minh họa được ranh giới decorator, nhưng Kubeless hiện đã nằm trong kho chính thức dạng archive, chỉ đọc; các lệnh trong sách không phải hướng dẫn triển khai hiện tại. Hãy chuyển ý tưởng sang nền tảng và runtime còn được hỗ trợ.

Trong API thật, “không có trường”, `null` và `false` có thể mang ba ý nghĩa khác nhau. Đoạn minh họa của sách coi cả trường vắng mặt và `null` là cần mặc định. Ví dụ `marketingConsent` nên giữ `false` nếu người dùng chủ động từ chối; không được biến nó thành `true` chỉ vì function nhầm giá trị mặc định với giá trị vắng mặt.

Một giá trị ngẫu nhiên cũng cần được tạo tại ranh giới đúng. Nếu function tạo tên ngẫu nhiên rồi timeout trước khi trả kết quả, retry có thể tạo một tên khác. Nếu downstream cần giữ cùng giá trị qua nhiều lần thử, hãy đưa giá trị đó vào dữ liệu bền hoặc tạo nó từ một identity ổn định. Default không chỉ là tiện ích cú pháp; nó có thể làm thay đổi contract và kết quả nghiệp vụ.

## 13. Request trả lời ngay; event được xử lý sau

Một request thường là lời gọi trong một phiên tương tác: người dùng chọn một hành động rồi chờ response để tiếp tục. Một event thường ghi nhận một việc đã xảy ra, như tài khoản được tạo, tệp được tải lên hoặc máy sắp khởi động lại. Hệ thống có thể xử lý event sau khi request ban đầu đã kết thúc.

Đây là khác biệt về thời điểm và ý nghĩa, không chỉ về giao thức. Webhook có thể truyền event qua HTTP; queue cũng có thể chở command. Hãy hỏi message đang yêu cầu một hành động hay thông báo một sự thật, ai sở hữu retry, và caller sẽ biết điều gì khi nhận ACK.

Event nên có identity ổn định, loại/schemas có version và dữ liệu đủ để handler xác định việc cần làm. Nếu chỉ gửi một đường dẫn để handler tải thông tin, nguồn dữ liệu có thể thay đổi trước lúc handler chạy. Khi tính đúng phụ thuộc snapshot, hãy lưu version hoặc payload cần thiết thay vì ngầm coi reference là bất biến.

## 14. Event handler hai bước xác thực

Ví dụ trong sách tách việc gửi mã SMS khỏi request đăng nhập. Khi password được chấp nhận, service phát một yêu cầu tạo challenge. Handler tạo hoặc lấy mã, ghi trạng thái vào login service rồi gọi nhà cung cấp SMS. Giao diện có thể chuyển sang màn hình nhập mã ngay, thay vì chờ cuộc gọi SMS lâu. Người dùng vẫn chưa được đăng nhập hoàn tất cho tới khi challenge được xác minh.

Tách handler không tự giải quyết state. Hệ thống xác thực cần biết challenge thuộc user và phiên nào, mã nào còn hiệu lực, đã dùng chưa, thất bại bao nhiêu lần và request retry có đang tạo challenge mới hay không. Đoạn code trong sách tạo mã bằng `random.randint`; đây là minh họa luồng xử lý, không phải mẫu sinh secret để dùng nguyên xi trong đăng nhập thật. Mã xác thực cần được tạo từ bộ sinh ngẫu nhiên mật mã phù hợp, gắn với challenge cụ thể, có hạn dùng, chỉ chấp nhận một lần, giới hạn thử, không ghi mã hoặc thông tin nhạy cảm vào log, và quản lý bí mật của nhà cung cấp bên ngoài code. Với xác thực out-of-band, NIST yêu cầu giao dịch hoàn tất trong tối đa 10 phút; secret chỉ có hiệu lực một lần; mã ngắn phải được rate-limit, và tạo mã mới không được đặt lại bộ đếm thất bại.

SMS là ví dụ dễ hiểu về một tác vụ chậm bên ngoài, không phải lời khuyên rằng SMS là lựa chọn xác thực mạnh nhất. NIST SP 800-63B-4 nói xác thực out-of-band không chống phishing; việc dùng PSTN/SMS bị hạn chế trong hướng dẫn này, cần có phương thức thay thế và cân nhắc dấu hiệu rủi ro. Yêu cầu cụ thể còn phụ thuộc phạm vi pháp lý và assurance level của hệ thống.

## 15. Pipeline event khác service chạy lâu dài

Một **event pipeline** có thể hình dung như đồ thị có hướng: node là function hoặc webhook, còn cạnh là HTTP hay một lời gọi mạng khác. Các node không dùng chung bộ nhớ trong process; chúng có thể truyền context hoặc một reference để đọc dữ liệu bền ở nơi khác. Cách nối này tách vòng đời và ngôn ngữ triển khai, nhưng context vẫn là hợp đồng dữ liệu: nếu thiếu version, identity hay quyền truy cập phù hợp, node sau có thể đọc sai hoặc không đọc được dữ liệu.

Các node có thể làm việc rất khác nhau: build code, phân tích kết quả, chờ một người duyệt ticket, rồi phát hành. Function cuối không cần chạy hoặc giữ bộ nhớ trong suốt thời gian chờ người duyệt; khi ticket chuyển trạng thái, event mới kích hoạt bước tiếp theo.

```mermaid
flowchart LR
  S[Code được push] --> B[Build]
  B -->|thành công| A[Phân tích build]
  B -->|thất bại| X[Tạo bug rồi dừng]
  A --> T[Tạo ticket chờ duyệt]
  T -->|người duyệt đóng ticket| R[Phát hành]
```

Microservices thường là các service chạy lâu dài, sẵn sàng phục vụ request. Pipeline event hướng vào những sự kiện riêng, có thể đến cách nhau lâu và có thể chứa bước do con người thực hiện. Hai cách có thể kết hợp: service phục vụ request liên tục, function xử lý một event cụ thể. Không nên biến một workflow nhiều nhánh và chờ lâu thành chuỗi lời gọi tự quản lý state nếu một orchestrator bền đã phù hợp hơn.

Trong ví dụ build, event push code khởi chạy build; kết quả thành công tạo ticket chờ duyệt, đóng ticket mới phát lệnh deploy, còn build thất bại tạo bug rồi kết thúc pipeline. Mỗi chuyển trạng thái tạo bước tiếp theo, nên không cần giữ một process sống trong lúc chờ người duyệt.

## 16. Luồng đăng ký cần phân biệt hành động bắt buộc

Ví dụ signup trong sách cho function tạo user một danh sách hành động **required**, chẳng hạn thư chào mừng, và danh sách **optional**, chẳng hạn đăng ký nhận bản tin. Function tạo user không cần biết chi tiết gửi mail hay cập nhật mailing list: mỗi việc được đặt sau một webhook/function riêng. Khi có user mới, function gọi mọi handler bắt buộc; handler tùy chọn chỉ được gọi nếu input yêu cầu.

```mermaid
flowchart LR
  U[Tạo tài khoản] --> C[Function tạo user]
  C -->|required webhook| W[Handler gửi thư chào mừng]
  C -->|optional, nếu được yêu cầu| M[Handler đăng ký bản tin]
```

Việc tách này giúp nhóm thêm hành động mới mà không đưa mọi chi tiết vào server tạo user. Nhưng “required” và “optional” phải định nghĩa kết quả cụ thể. Nếu gửi thư là bắt buộc trước khi response signup báo thành công, lỗi thư có làm rollback user không? Thường user đã được commit thì rollback nghiệp vụ không tự xảy ra. Nếu optional handler thất bại, event có bị bỏ hay được retry? Ai theo dõi việc chưa hoàn tất?

Mỗi handler trong ví dụ chỉ làm một việc nhỏ. FaaS giúp chạy các đoạn xử lý nhỏ này mà không phải vận hành ba service luôn chạy chỉ để gửi mail, đăng ký bản tin và nhận thêm hành động mới. Nhưng function riêng vẫn có network hop, quyền truy cập, log và quy trình deploy riêng; nếu những ranh giới đó không đem lại khả năng thay đổi độc lập, chia module trong cùng service có thể đơn giản hơn. Context cũng nên chỉ mang dữ liệu handler cần, nhất là email và thông tin cá nhân.

Trong đoạn mã minh họa, handler bắt buộc được gọi lần lượt; handler tùy chọn chỉ chạy khi giá trị tương ứng trong `context.json` khác `None`. Vì thế, “không có trường”, `null` và `false` không nhất thiết giống nhau. Ví dụ, trường `newsletterConsent: false` phải có nghĩa là người dùng đã từ chối và tuyệt đối không được kích hoạt đăng ký; hợp đồng input cần nói rõ trường nào được bỏ qua và trường nào cần kiểm tra sự hiện diện.

Đoạn mã chỉ cho thấy các webhook được gọi, không định nghĩa queue, retry bền, rollback hay cách theo dõi trạng thái hoàn tất. Cụm từ “event pipeline” tự nó không chứng minh mỗi handler chạy bất đồng bộ. Ta phải kiểm tra lời gọi thực sự chờ response hay chỉ gửi event, và nơi nào sở hữu retry cùng trạng thái còn dang dở.

Hãy ghi yêu cầu tạo user và event cần phát trong cùng transaction cục bộ bằng outbox, rồi để consumer xử lý theo identity của event. Required action có thể được theo dõi như trạng thái `pending` cho tới khi đủ điều kiện hoàn tất; optional action có thể chạy độc lập nhưng vẫn cần retry hoặc dead-letter nếu không được bỏ qua. “Function nhận HTTP 200” không phải câu trả lời cho việc nghiệp vụ nào đã hoàn tất.

## 17. “Stateless” không có nghĩa hệ thống không giữ state

Một function có thể giữ biến trong bộ nhớ khi một invocation đang chạy. Điều cần tránh là coi bộ nhớ cục bộ đó như state bền giữa các lần gọi. Môi trường có thể bị hủy sau khi function trả kết quả; hoặc được tái sử dụng và giữ biến global hay file `/tmp` qua invocation khác. Cả hai hành vi đều phụ thuộc vòng đời của nền tảng.

Dùng môi trường được tái sử dụng để cache thư viện bất biến hoặc tái sử dụng connection nếu sản phẩm cho phép. Đừng dùng nó làm nguồn sự thật cho challenge đăng nhập, trạng thái thanh toán, user vừa tạo hay danh sách event đã xử lý. Hãy lưu state quan trọng vào database, object store, queue hoặc workflow store, gắn nó với identity và thời hạn cần thiết.

Vì vậy “stateless function” nói về việc invocation có thể chạy ở môi trường mới mà không cần bộ nhớ cũ để đúng; nó không nói toàn hệ thống không có state. Tách state bền ra ngoài làm handler dễ thay thế và retry, nhưng thêm network latency, lỗi dependency, chi phí lưu trữ và một consistency boundary cần thiết kế.

## 18. Timeout sau side effect tạo kết quả chưa biết

Theo một lần gửi thư chào mừng. Service tạo user `u-42` và event `evt-2048`. Handler dùng timeout 5 giây; con số này là giả định của ví dụ. Giả sử dịch vụ thư nhận và gửi thư ở giây thứ 4, nhưng response quay về chậm hơn một giây:

| Thời điểm | Điều xảy ra | Điều handler biết |
| --- | --- | --- |
| 0s | Handler nhận `evt-2048`, invocation `inv-A` | Chưa gửi thư |
| 3.8s | Provider nhận lệnh gửi và xếp thư | Provider biết lệnh đã được nhận |
| 5s | Handler hết timeout trước khi nhận ACK | Handler không biết thư đã được gửi chưa |
| Sau đó | Trigger bất đồng bộ có thể retry cùng event bằng invocation `inv-B` | Lần gọi mới không thể đọc trí nhớ của `inv-A` |

Đây là kết quả chưa biết, không đồng nghĩa với “provider chưa làm” hoặc “email chắc chắn đã gửi”. Ghi lỗi vào log cũng không làm trạng thái provider rõ hơn. Khi timeout cắt ngang một lời gọi mạng, caller thường chỉ biết phản hồi chưa tới trước deadline.

## 19. Retry cần identity và ranh giới idempotency

`evt-2048` là identity của event nghiệp vụ; `inv-A` và `inv-B` là identity của từng lần chạy. Retry nên xử lý cùng event identity nhưng có invocation mới. Nếu dùng request ID của nền tảng làm idempotency key, retry có thể tạo key mới và không được deduplicate.

Handler có thể gọi provider bằng khóa như `evt-2048:welcome`. Nếu provider thật sự hỗ trợ idempotency key trong khoảng thời gian bao phủ retry, lần gọi lại có thể trả cùng kết quả logic thay vì gửi thư lần hai. Sau đó handler lưu kết quả bền và xác nhận event hoàn tất.

Nếu provider không hỗ trợ dedupe, record cục bộ “đã gửi” không tự đóng khoảng trống:

- Ghi `sent=true` trước khi gọi provider: crash ở giữa có thể làm mất thư dù state nói đã gửi.
- Gọi provider trước rồi ghi `sent=true`: provider có thể đã gửi, nhưng crash trước lần ghi khiến retry gửi lần nữa.

Đây là lý do **exactly-once** không xuất hiện chỉ vì ta bật retry hoặc thêm một bảng. Ta cần hợp đồng idempotency ở hệ thống nhận side effect, một transaction chung thực sự, hoặc chấp nhận và nói rõ kết quả có thể lặp/mất. Nếu event được phát từ database, outbox giữ ý định phát cùng transaction; outbox vẫn không làm email provider tham gia cùng transaction. AWS Lambda Durable Functions minh họa rõ ranh giới này: execution name có thể chống tạo execution trùng, nhưng step vẫn có semantics at-least-once và có thể chạy lại nếu bị ngắt trước checkpoint hoàn tất. Vì vậy logic nghiệp vụ bên trong step vẫn cần idempotent; event source mapping cũng không tự bảo đảm idempotent start. Xem thêm [tài liệu idempotency của Durable Functions](https://docs.aws.amazon.com/lambda/latest/dg/durable-execution-idempotency.html), [timeout/retry](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/) và [outbox](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/).

Với AWS Lambda asynchronous invocation, timeout được tính là function error và mặc định có thể tạo hai lần retry bổ sung; tài liệu cũng cảnh báo cùng event đôi khi có thể được giao nhiều lần ngay cả khi function không trả lỗi. Các trigger đồng bộ hoặc event source mapping có retry, ACK và visibility rule riêng. Luôn kiểm tra chính xác trigger đang dùng, thay vì áp một con số retry của Lambda cho mọi function.

## 20. Theo dõi một luồng qua nhiều function

Tối thiểu cần quan sát được các identity và thời điểm sau:

| Dữ liệu | Nó giúp trả lời điều gì? |
| --- | --- |
| `workflow_id` hoặc correlation ID | Những bước nào cùng thuộc một hoạt động của người dùng? |
| `event_id` và loại/schema version | Event logic nào đang được xử lý, và bằng contract nào? |
| `invocation_id` / `attempt` | Đây là lần chạy nào của cùng công việc? |
| Tên/version function và trigger | Mã nào, cấu hình nào và nguồn nào đã gọi handler? |
| Thời gian, timeout, retry, queue age | Luồng chậm ở function, dependency hay backlog? |
| Trạng thái side effect bên ngoài | Có bằng chứng durable nào rằng email, SMS hoặc cập nhật đã được chấp nhận? |

Không đưa OTP, access token, secret hay nội dung nhạy cảm vào log chỉ để dễ debug. Alert cần đo cả lỗi và luồng bị kẹt: event tuổi cao, retry tăng, branch bắt buộc còn pending, hay function bị kích hoạt vòng lặp. Một dashboard chỉ đếm số invocation thành công có thể bỏ lỡ việc người dùng chưa nhận kết quả cuối.

## 21. So sánh FaaS, service, batch worker và orchestrator

| Câu hỏi | Thường nghiêng về | Vì sao |
| --- | --- | --- |
| Một event độc lập cần biến đổi nhỏ, tải đến thất thường? | FaaS | Handler ngắn và capacity có thể tăng giảm theo trigger |
| Cần process luôn sẵn hoặc giữ working set trong RAM? | Service/container | Không phải khởi tạo lại function cho mỗi đợt rời rạc; có thể dùng process/capacity ổn định |
| Một file/job cần xử lý lâu, chia partition và checkpoint? | Worker/batch | Có chỗ cho thời gian chạy dài, queue, retry và output trung gian |
| Nhiều bước có nhánh, chờ con người, timeout khác nhau và cần resume? | Orchestrator bền | State workflow và policy lỗi được lưu rõ thay vì ẩn trong chuỗi webhook |

Đây là điểm bắt đầu, không phải luật chọn nền tảng. Hãy đo latency đầu-cuối, tỷ lệ idle, startup, concurrency, chi phí dependency, khối lượng state và cách đội ngũ vận hành. Có thể bắt đầu bằng function rồi chuyển một nhánh sang worker hoặc service khi giới hạn thực tế xuất hiện.

## 22. Tự kiểm tra: state nằm ở đâu khi runtime bị hủy?

Một khách hàng tạo tài khoản với `evt-2048`. Handler gửi thư chào mừng, provider đã nhận lệnh nhưng function timeout trước ACK. Trigger giao lại cùng event cho lần gọi mới. Provider không hỗ trợ idempotency key. Ta nên kết luận gì?

**Lời giải:** Không thể kết luận thư chắc chắn chưa gửi chỉ từ timeout. Lần gọi mới không có bộ nhớ của runtime trước, nhưng nó có thể đọc event identity và trạng thái đã lưu ở hệ thống bền. Tuy nhiên, nếu provider không hỗ trợ dedupe thì ghi database trước hay sau lời gọi đều để lại một cửa sổ mất hoặc lặp side effect. Hệ thống phải làm rõ contract nhận việc, cân nhắc provider hỗ trợ idempotency, ghi nhận trạng thái có thể đối soát, và chấp nhận một guarantee cụ thể nếu không thể loại bỏ bất định. “Stateless” không xóa state; nó buộc ta đặt state ở đúng ranh giới.

## 23. Tóm tắt

- FaaS mô tả cách chạy handler; serverless mô tả mức hạ tầng mà đội sử dụng phải tự quản lý. Hai ý liên quan nhưng không đồng nghĩa.
- Function hợp với việc nhỏ, có trigger và thời gian thực thi giới hạn. Việc dài, cần data lớn trong RAM hoặc chạy liên tục có thể hợp với worker/service hơn.
- Function độc lập dễ thêm và scale riêng, nhưng thêm network hop, state bên ngoài và độ khó quan sát toàn workflow.
- Runtime có thể được tái sử dụng nhưng không phải kho state bền. Lưu identity, tiến độ và kết quả nghiệp vụ ở nơi durable.
- Timeout sau side effect là kết quả chưa biết. Event retry có thể lặp; exactly-once đòi hỏi ranh giới idempotency hoặc transaction phù hợp.
- Scale-to-zero giảm compute nhàn rỗi theo mô hình giá cụ thể, không làm cold start, dịch vụ phụ trợ hoặc workflow miễn phí.

## 24. Nguồn đọc thêm

- Tim Boring, *Designing Distributed Systems*, Chương 8 “Functions and Event-Driven Processing”, bản in pp.81–91; physical PDF pp.96–106. Hình 8-1 ở physical PDF p.100. R0096 audit pp.96–103; R0104 audit pp.104–106; p.107 trống và p.108 mở Chương 9. Các lệnh Kubeless và Python 2.7 là ví dụ lịch sử.
- [Kubeless: kho chính thức đã archive](https://github.com/vmware-archive/kubeless) — kiểm tra ngày 2026-11-07; repository ở trạng thái chỉ đọc.
- [AWS Lambda: xử lý lỗi và retry invocation bất đồng bộ](https://docs.aws.amazon.com/lambda/latest/dg/invocation-async-error-handling.html) — checked 2026-11-28. Phạm vi: asynchronous function invocation, không đại diện cho mọi trigger.
- [AWS Lambda: cấu hình timeout](https://docs.aws.amazon.com/lambda/latest/dg/configuration-timeout.html) — checked 2026-11-28; giới hạn chuẩn và ngoại lệ Managed Instances phụ thuộc compute mode/trigger.
- [AWS Lambda: vòng đời execution environment](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtime-environment.html) — checked 2026-11-28; initialization, cold start, warm reuse và `/tmp`.
- [AWS Lambda: thiết kế ứng dụng](https://docs.aws.amazon.com/lambda/latest/dg/concepts-application-design.html) — checked 2026-11-28; state bên ngoài, idempotency và workflow orchestration.
- [AWS Lambda: giá](https://aws.amazon.com/lambda/pricing/) và [Lambda Managed Instances](https://docs.aws.amazon.com/lambda/latest/dg/lambda-managed-instances.html) — checked 2026-11-28; mức giá/tùy chọn phụ thuộc compute mode, vùng và cấu hình.
- [AWS Lambda: mô hình lập trình và Durable Functions](https://docs.aws.amazon.com/lambda/latest/dg/foundation-progmodel.html) — checked 2026-11-28; workflow checkpoint, wait/resume và giới hạn thời lượng khác với một invocation thông thường.
- [AWS Lambda Durable Functions: idempotency](https://docs.aws.amazon.com/lambda/latest/dg/durable-execution-idempotency.html) — checked 2026-11-28; execution start có thể deduplicate theo tên, còn step mặc định vẫn at-least-once.
- [NIST SP 800-63B-4: yêu cầu authenticator](https://pages.nist.gov/800-63-4/sp800-63b/authenticators/) — checked 2026-11-28; bộ sinh ngẫu nhiên, hạn tối đa 10 phút, dùng một lần, rate limit, phishing resistance và PSTN trong phạm vi hướng dẫn danh tính số của NIST.
- Các ghi chú liên quan: [timeout/retry](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/), [outbox](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/), [work queue và batch DAG](/vi/notes/system-design/work-queues-batch-dags-and-coordination/).

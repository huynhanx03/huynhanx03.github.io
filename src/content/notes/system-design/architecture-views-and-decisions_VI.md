---
title: "Mô tả kiến trúc và ghi quyết định"
category: "System Design"
tags: ["system-design", "architecture", "architecture-views", "tradeoffs", "decision-record"]
description: "Dùng các góc nhìn runtime, dữ liệu và triển khai để hiểu một backend; so sánh phương án bằng ràng buộc, bằng chứng và hệ quả."
updated: 2026-11-07
translationKey: "system-design/architecture-views-and-decisions"
draft: false
---

Một nhóm đang làm dịch vụ tạo báo cáo doanh thu. Người dùng gửi yêu cầu, API nhận việc, dữ liệu được đọc, một worker tạo tệp và người dùng tải kết quả sau. Nhóm đã vẽ ba hộp “API”, “database”, “worker” cùng vài mũi tên. Sơ đồ ấy cho biết có những phần nào, nhưng chưa trả lời được ai sở hữu trạng thái của báo cáo, request có chờ worker không, worker chết thì việc được xử lý lại ra sao, hay API và worker được đặt ở đâu.

Đó là lý do ta cần nhiều góc nhìn cho cùng một hệ thống. Mỗi góc nhìn giữ lại những chi tiết cần cho một câu hỏi, còn những góc nhìn khác giúp kiểm tra xem các quyết định có khớp nhau không. Một sơ đồ không tự chứng minh hệ thống an toàn hay sẵn sàng chịu lỗi; điều đó còn phụ thuộc vào ràng buộc, cách triển khai và hành vi khi một thành phần hỏng.

## Một góc nhìn trả lời một câu hỏi cụ thể

Trong bài này, ta dùng ba góc nhìn chính. **Runtime view** kể chuyện gì xảy ra khi request đi qua hệ thống. **Data view** chỉ ra dữ liệu nào được lưu, ai có quyền thay đổi nó và nơi nào là nguồn sự thật. **Deployment view** đặt các tiến trình và dependency lên máy, vùng triển khai hoặc dịch vụ hạ tầng cụ thể.

Ta có thể bổ sung góc nhìn **context và ownership** để thấy người dùng, hệ thống bên ngoài, ranh giới nhóm và ai chịu trách nhiệm vận hành. Đây không phải một bộ phân loại duy nhất được mọi sách hoặc tổ chức dùng giống nhau. Tên gọi quan trọng ít hơn câu hỏi mà góc nhìn phải trả lời.

Ba góc nhìn cùng dùng một từ vựng—chẳng hạn API, job, queue, database và object storage—nhưng không lặp lại cùng một sơ đồ. Runtime tập trung vào thứ tự gọi và chờ; data tập trung vào quyền sở hữu và thay đổi; deployment tập trung vào vị trí, số bản chạy và ranh giới lỗi. Khi một lựa chọn xuất hiện ở nhiều góc nhìn, ta có thể lần theo hệ quả của nó.

### Mô hình 4+1 nhìn kiến trúc từ năm hướng khác nhau

*Microservices Patterns* giới thiệu mô hình 4+1: bốn góc nhìn mô tả cấu trúc, còn các kịch bản cho thấy những phần trong một góc nhìn phối hợp để xử lý yêu cầu.

| Góc nhìn | Điều nó mô tả | Ví dụ trong dịch vụ báo cáo |
| --- | --- | --- |
| Logical | Các phần mà người phát triển tạo ra và quan hệ giữa chúng | `ReportService`, `ReportJob` và các quan hệ giữa lớp hoặc package |
| Implementation | Kết quả được đóng gói từ hệ thống build: module và component có thể triển khai | Module chứa API, worker và phần dùng chung; các component được phát hành |
| Process | Các component khi đang chạy và cách chúng trao đổi | Tiến trình API gửi việc qua queue để worker xử lý |
| Deployment | Tiến trình được đặt lên máy nào và các máy nối mạng ra sao | API và worker chạy ở những máy hoặc vùng triển khai nào |
| Scenarios (+1) | Kịch bản làm rõ các phần trong một góc nhìn cộng tác để đáp ứng yêu cầu | Một request tạo báo cáo đi từ API tới worker, rồi trả trạng thái và tệp cho người dùng |

Mô hình này nhắc ta rằng “kiến trúc” không chỉ là sơ đồ lúc chương trình chạy. Trong note này, runtime view gần với process view; deployment view có phần tương ứng với deployment view; data view bổ sung câu hỏi về quyền sở hữu và vòng đời dữ liệu. Đây là cách chia góc nhìn theo mục tiêu học, không phải phép đổi tên một-một của 4+1. Một kịch bản cũng có thể chạy xuyên nhiều góc nhìn: request giống nhau được mô tả qua lớp mã, tiến trình và máy triển khai.

Ở mức khái quát, kiến trúc là các phần cấu thành và quan hệ giữa chúng. *Clean Code* cụ thể hóa “hình dạng” ấy thành cách chia hệ thống thành component, cách sắp xếp chúng và cách chúng giao tiếp. Mục đích là hỗ trợ việc phát triển, triển khai, vận hành và bảo trì sản phẩm. Sách cũng phân biệt giá trị hành vi—phần mềm làm điều người dùng cần—với giá trị cấu trúc—khả năng thay đổi điều đó dễ đến đâu. Tác giả cho rằng cấu trúc giữ phần mềm “mềm”; ở đây ta dùng ý này như một lăng kính thiết kế, không phải lý do để xem nhẹ hành vi đúng.

Một hệ thống vẫn có thể chạy đúng dù kiến trúc kém, nhưng thay đổi, triển khai và bảo trì nó có thể tốn kém hơn; kiến trúc hỗ trợ hành vi đúng chứ không tự tạo ra hay bảo đảm hành vi đó. Vì thế, chất lượng kiến trúc còn được nhìn qua chi phí vòng đời và năng suất của người phát triển.

Cách chia phần và cách các phần tương tác ảnh hưởng tới các **quality attributes**: scalability, reliability và security khi hệ thống chạy; maintainability, testability và deployability khi đội thay đổi, kiểm tra và phát hành phần mềm. Yêu cầu chức năng nói hệ thống làm gì; góc nhìn kiến trúc giúp ta suy luận cách tổ chức đó hỗ trợ các thuộc tính chất lượng cần thiết ra sao. Không có sơ đồ nào tự bảo đảm những thuộc tính ấy—cần ràng buộc cụ thể và bằng chứng từ triển khai.

## Bắt đầu từ người dùng, mục tiêu và giới hạn

Trước khi chọn component, hãy ghi điều người dùng cần quan sát. Ví dụ, người dùng gửi báo cáo cho một tháng; dữ liệu nguồn là các giao dịch đã chốt; báo cáo có thể mất vài chục giây; người dùng chấp nhận nhận mã công việc rồi tải kết quả sau. Đây là yêu cầu sản phẩm, không phải bằng chứng rằng cần queue, worker hay microservice.

Tách ba loại thông tin:

| Loại | Ví dụ trong dịch vụ báo cáo | Cách dùng |
| --- | --- | --- |
| Mục tiêu | Người dùng biết yêu cầu đã được nhận và xem được trạng thái | Định nghĩa hành vi cần giao |
| Ràng buộc | Báo cáo phải dùng giao dịch đã chốt; chỉ nhóm tài chính được tải | Giới hạn các phương án hợp lệ |
| Giả định cần kiểm tra | Báo cáo thường mất 20 giây; lượng yêu cầu có thể tăng vào cuối tháng | Đo hoặc hỏi lại trước khi biến thành sự thật |

Một ràng buộc có thể đến từ nghiệp vụ, dữ liệu, tổ chức hoặc vận hành: thời hạn phản hồi, quy định, kỹ năng của đội, hạ tầng sẵn có, quyền sở hữu dữ liệu. Ghi cả nguồn và mức chắc chắn. Một giả định chưa đo không nên được trình bày như một cam kết của hệ thống.

Bài [đặt yêu cầu và thuộc tính chất lượng cho backend](/vi/notes/system-design/backend-requirements-and-quality-attributes/) đi sâu vào cách biến mục tiêu thành tiêu chí. Bài này dùng những tiêu chí đó làm đầu vào cho các góc nhìn và quyết định kiến trúc.

## Runtime view: lần theo một request từ đầu đến kết quả

Hãy theo request tạo báo cáo có mã job-42. Client gửi yêu cầu đến API. API kiểm tra quyền và tham số, ghi một job đang chờ vào database, rồi trả về mã job. Một bộ phát việc đưa job tới queue; worker nhận nó, đọc các giao dịch phù hợp, tạo tệp và cập nhật trạng thái thành công. Client hỏi trạng thái bằng mã job, rồi tải tệp nếu việc đã xong.

Luồng dưới đây chỉ mô tả một lần tạo báo cáo. Mũi tên tới queue biểu thị điểm chuyển giao công việc cần thiết; sơ đồ chưa chọn giao thức hay cơ chế bền vững để bảo đảm lần chuyển giao đó.

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant API as Report API
    participant J as Job database
    participant D as Dispatcher
    participant Q as Queue
    participant W as Worker
    participant T as Transaction DB
    participant O as Object storage
    U->>API: Yêu cầu báo cáo
    API->>J: Ghi job queued
    API-->>U: 202 + status URL
    D->>J: Tìm job đang chờ chuyển
    J-->>D: Thông tin job-42
    D->>Q: Chuyển giao công việc
    Q-->>W: Giao job
    W->>T: Đọc giao dịch đã chốt
    T-->>W: Các dòng trong phạm vi
    W->>O: Lưu tệp báo cáo
    W->>J: Cập nhật succeeded + artifact key
    U->>API: Hỏi trạng thái / tải tệp
    API->>J: Đọc trạng thái và quyền
    API-->>U: Trạng thái hoặc file
```

Runtime view phải nói rõ bước nào đồng bộ và bước nào bất đồng bộ. Client chờ đến khi API lưu job hay chờ đến khi tệp hoàn tất? API trả kết quả cuối cùng hay chỉ xác nhận đã nhận yêu cầu? Worker có thể gọi dịch vụ nào khác? Mỗi lời gọi có timeout, retry hoặc deadline ra sao? Khi queue tạm thời không nhận việc, API còn có thể trả lời “đã nhận” một cách trung thực không?

HTTP `202 Accepted` có nghĩa yêu cầu đã được nhận để xử lý; nó không có nghĩa worker đã nhận job hay báo cáo đã hoàn tất. Trong ví dụ, API chỉ trả lời sau khi ghi job bền vững. Một dispatcher cần tìm lại và thử chuyển giao job nếu queue tạm thời không nhận được; cơ chế claim, retry và xử lý job trùng vẫn là các quyết định chưa chốt. Mã `202` tự nó không bảo đảm những điều đó.

Mũi tên cũng cần ngữ nghĩa. Một mũi tên có thể là lời gọi chờ response, sự kiện được phát bền vững, tín hiệu best-effort hoặc chỉ là quan hệ đọc dữ liệu. Nếu mọi mũi tên đều giống nhau, sơ đồ che mất thời gian chờ và bảo đảm giao nhận. Hãy ghi tên thao tác, chiều dữ liệu, điểm chờ và phản hồi quan trọng.

Runtime view thường thay đổi theo use case. Tạo báo cáo, hỏi trạng thái, tải tệp và hủy job có thể đi qua các thành phần khác nhau. Một sơ đồ cho một luồng không đại diện cho mọi hành vi của sản phẩm.

## Data view: xác định dữ liệu và quyền sở hữu

Trong ví dụ này, database giao dịch vẫn là nguồn sự thật cho các giao dịch đã chốt. Database tác vụ giữ trạng thái job-42, chủ thể yêu cầu, phạm vi thời gian, thời điểm bắt đầu và kết quả. Tệp báo cáo là dữ liệu dẫn xuất có thể tạo lại từ dữ liệu giao dịch cùng phiên bản logic tạo báo cáo—nếu tổ chức thực sự giữ đủ đầu vào và quy tắc để dựng lại.

Một data view hữu ích phân biệt:

| Dữ liệu | Nơi giữ | Ai được thay đổi? | Có thể dựng lại? |
| --- | --- | --- | --- |
| Giao dịch đã chốt | Database nghiệp vụ | Dịch vụ sở hữu giao dịch | Không nên coi báo cáo là nguồn thay thế |
| Trạng thái job | Database job | API và worker theo các chuyển trạng thái đã quy định | Có thể phục hồi tùy log và chính sách |
| Tệp báo cáo | Object storage | Worker tạo; quyền tải được kiểm tra | Có thể tạo lại nếu dữ liệu và phiên bản quy tắc còn đủ |

Sơ đồ cần phân biệt **ai có quyền ghi** với **ai có bản sao để đọc**. Nếu API và worker cùng tự do sửa mọi trường trạng thái, ta chưa có ownership rõ. Hãy nêu trạng thái hợp lệ và bên nào được chuyển job từ queued sang running, succeeded hay failed. Cũng ghi thời điểm dữ liệu được chụp: báo cáo đọc trạng thái hiện tại, snapshot nhất quán, hay dữ liệu có thể thay đổi trong lúc tạo?

Đừng gọi một bản sao là nguồn sự thật chỉ vì nó nằm trong database. Cache, index, projection hay tệp thường phục vụ cách đọc khác và cần biết nguồn gốc, quy tắc cập nhật cùng cách phục hồi. Bài [yêu cầu và kiến trúc dữ liệu backend](/vi/notes/system-design/backend-requirements-and-quality-attributes/) giới thiệu các vai trò system of record và derived data; các bài database đi sâu vào transaction và nhất quán.

## Deployment view: đặt các tiến trình vào nơi chúng chạy

Deployment view có thể cho biết API có ba replica qua hai vùng, worker có hai replica, queue là dịch vụ dùng chung, database nghiệp vụ được quản lý riêng và tệp đặt ở object storage. Nhưng số replica hoặc số vùng tự nó chưa nói rằng hệ thống chịu lỗi tốt. Ta cần hỏi replica có thật sự nằm ở miền lỗi độc lập không, queue và database có cơ chế dự phòng nào, quyền truy cập giữa vùng ra sao, và ai trực theo dõi.

Ở đây cần phân biệt hai nghĩa của “vùng”. Zoning trong kiến trúc là cách nhóm chức năng hoặc service thành ranh giới logic. Deployment zone là miền hạ tầng mà tiến trình được đặt vào, có thể là một vùng sẵn sàng hoặc khu vực mạng. Hai service thuộc hai zone logic vẫn có thể cùng chạy trên một máy; hai replica ở hai deployment zone vẫn có thể phụ thuộc vào cùng database hay control plane.

| Thành phần | Vị trí triển khai minh họa | Câu hỏi cần ghi |
| --- | --- | --- |
| API | Ba instance trong hai vùng | Load balancer có loại instance lỗi không? |
| Worker | Hai instance trên nhóm máy khác | Có giới hạn concurrency và cơ chế nhận lại job không? |
| Queue | Dịch vụ quản lý, nằm ngoài cụm ứng dụng | Message tồn tại bao lâu? Khi vùng lỗi, điều gì được bảo đảm? |
| Database job | Dịch vụ database được quản lý | Replica, backup, khôi phục và quyền sở hữu được thiết lập thế nào? |
| Object storage | Dịch vụ lưu tệp riêng | Tệp có chính sách hết hạn, quyền tải và phục hồi nào? |

Quan hệ sở hữu và đọc có thể phác nhanh như sau. Mũi tên có nhãn read chỉ luồng đọc từ nguồn; các mũi tên khác ghi thao tác tạo hoặc cập nhật trạng thái; nét đứt biểu thị tệp dẫn xuất. Đây là sơ đồ dữ liệu khái niệm, không nói transaction hay đồng bộ đã được bảo đảm.

```mermaid
flowchart LR
    TX[Settled transactions<br/>Business system of record] -->|read| W[Report worker]
    J[(Job state<br/>Job database)] -->|status and ownership| API[Report API]
    API -->|create queued job| J
    W -->|update state| J
    W -. creates .-> F[(Report artifact<br/>Object storage)]
    API -->|authorize and return| U[Client]
    F -->|download after authorization| U
```

Đặt worker khác máy với API có thể giới hạn tranh chấp CPU và cho phép scale riêng. Đổi lại, hệ thống có thêm queue, credential, deployable và trạng thái chờ. Nếu API và worker cùng chạy trong một container hoặc một nhóm máy, triển khai đơn giản hơn nhưng một sự cố tài nguyên có thể ảnh hưởng cả hai. Đây là lựa chọn cần căn cứ từ tải, failure domain và khả năng vận hành, không phải quy tắc “luôn tách”.

Deployment view nói vị trí và topology đã dự định; để khẳng định khả năng chịu lỗi, cần thêm giả định hỏng, hành vi dự phòng, phép thử và bằng chứng vận hành. Bài [capacity, latency và hàng đợi](/vi/notes/system-design/capacity-latency-and-queueing/) giải thích vì sao tăng số worker không tự giải quyết queue nếu một dependency vẫn giới hạn throughput.

Deployment view có thể được vẽ theo máy/vùng như dưới đây. Hai worker đặt ở hai miền minh họa không chứng minh rằng queue, database, quyền truy cập hoặc control plane cũng độc lập.

```mermaid
flowchart TB
    U[Client] --> LB[Load balancer]
    subgraph ZA[Deployment zone A]
        A1[API replica 1]
        W1[Worker replica 1]
    end
    subgraph ZB[Deployment zone B]
        A2[API replica 2]
        W2[Worker replica 2]
    end
    LB --> A1
    LB --> A2
    A1 --> JD[(Job database)]
    A2 --> JD
    A1 --> Q[(Queue)]
    A2 --> Q
    Q --> W1
    Q --> W2
    W1 --> TD[(Transaction database)]
    W2 --> TD
    W1 --> OS[(Object storage)]
    W2 --> OS
```

## Ba góc nhìn phải khớp nhau

Giả sử runtime view ghi rằng API xác nhận job ngay sau khi ghi vào database, còn deployment view lại đặt queue không bền vững là bước cần thiết trước khi API trả lời. Hai sơ đồ đang nói hai hợp đồng khác nhau. Nếu queue hoặc bộ phát việc hỏng sau khi API trả về, job có thể tồn tại trong database nhưng không bao giờ đến worker.

Tương tự, runtime có thể cho thấy worker cập nhật job thành succeeded sau khi tạo tệp. Data view cần chỉ ra tệp và trạng thái được ghi theo thứ tự nào, và nếu worker dừng giữa hai thao tác thì người dùng nhìn thấy gì. Deployment view cần nêu worker có thể khởi động lại ở đâu và dữ liệu nào còn sau sự cố. Một góc nhìn phát hiện điều góc nhìn khác chưa giải thích.

Hãy rà các quan hệ này bằng câu hỏi cụ thể:

- Runtime: ai gọi ai, request nào chờ, dữ liệu nào được gửi và kết quả nào trả về?
- Data: ai sở hữu mỗi sự thật, ai được ghi, phiên bản dữ liệu nào được đọc và bản nào có thể tạo lại?
- Deployment: tiến trình nào chạy cùng nhau, miền lỗi nào chúng dùng chung, dữ liệu nào còn sau khi node dừng?
- Ownership: đội nào vận hành từng phần và ai phản hồi khi một ranh giới hỏng?

Một sơ đồ boxes-and-arrows chỉ là bản tóm tắt. Nó không cho ta biết các câu trả lời này nếu nhãn và mô tả không ghi chúng.

## Từ mục tiêu đến nguyên tắc, thực hành và ràng buộc

*Building Microservices* phân biệt ba mức để nối hướng đi của tổ chức với quyết định kỹ thuật. **Mục tiêu chiến lược** nêu điều tổ chức muốn đạt; **nguyên tắc kiến trúc** là quy tắc giúp các quyết định bám mục tiêu; **thực hành** mô tả cách làm cụ thể. Ví dụ, mục tiêu là nhóm tài chính nhận báo cáo đáng tin cậy vào đầu ngày; nguyên tắc là báo cáo phải truy nguyên được tới dữ liệu và phiên bản quy tắc; thực hành là job lưu khoảng thời gian, snapshot/version và idempotency key.

Ranh giới giữa nguyên tắc và thực hành có thể thay đổi theo quy mô. Một nhóm nhỏ có thể dùng một bộ hướng dẫn chung. Một tổ chức lớn có thể giữ một nguyên tắc chung nhưng cho các đội dùng công cụ khác nhau để thực hiện. Tác giả gợi ý giữ số nguyên tắc nhỏ—ít hơn mười là một hướng dẫn trong sách, không phải tiêu chuẩn phổ quát—và tránh nguyên tắc chồng lấn hoặc mâu thuẫn.

Phân biệt nguyên tắc với **constraint**. “Mọi job phải có chủ sở hữu và đường quan sát” là một lựa chọn kiến trúc có lý do. “Chỉ được triển khai trên nền tảng X” có thể là constraint hiện hữu; ghi ai đặt ra, vì sao và liệu nó có thể thay đổi. Constraint khó đổi nhưng đôi khi cần được chất vấn. Đừng biến sở thích nhất thời thành quy tắc bất biến.

Hình 2-1 trong sách đặt ba lớp cạnh nhau để cho thấy hướng chuyển từ “vì sao” sang “làm thế nào”:

| Lớp | Các ví dụ trong hình | Câu hỏi cần trả lời |
| --- | --- | --- |
| Mục tiêu chiến lược | Mở rộng quy mô kinh doanh; vào thị trường mới; đổi mới sản phẩm hoặc cách làm | Tổ chức muốn thay đổi điều gì? |
| Nguyên tắc | Giảm lực cản và sự trì trệ; tránh độ phức tạp vô tình; giữ giao diện và luồng dữ liệu nhất quán; không có “viên đạn bạc” | Quyết định kỹ thuật nào giúp đi tới mục tiêu mà vẫn giữ hệ thống gắn kết? |
| Thực hành | Dùng HTTP/REST theo chuẩn chung; bọc hệ thống cũ sau ranh giới; tránh tích hợp trực tiếp qua database dùng chung; làm sạch và chuẩn hóa dữ liệu; công bố mô hình tích hợp; triển khai service nhỏ độc lập; duy trì continuous deployment; hạn chế tùy biến phần mềm COTS/SaaS | Đội sẽ làm gì hằng ngày để biến nguyên tắc thành hành vi? |

Đây là các ví dụ trong một sơ đồ định hướng, không phải những cặp nguyên nhân–kết quả một-một hay bộ nguyên tắc dùng được cho mọi công ty. Một mục tiêu có thể cần nhiều nguyên tắc; cùng một nguyên tắc có thể được thực hiện bằng nhiều cách. Chẳng hạn, giao diện tích hợp công bố rõ giúp consumer ít phải đoán, còn triển khai độc lập giảm thời gian chờ giữa các đội. Nếu một thực hành không còn phục vụ mục tiêu hoặc tạo chi phí lớn hơn lợi ích, hãy xem lại nguyên tắc thay vì bảo vệ nó chỉ vì đã thành quy định.

Nguyên tắc “không có viên đạn bạc” trong hình nhắc rằng giải pháp đóng gói sẵn có thể đem lại giá trị sớm, nhưng cũng tạo lực cản hoặc độ phức tạp ngoài ý muốn. Không nên biến câu này thành lệnh cấm COTS, SaaS hay framework; hãy so sánh thời gian có giá trị ban đầu với chi phí tùy biến, nâng cấp và phụ thuộc về sau.

COTS là phần mềm thương mại đóng gói sẵn; SaaS là phần mềm dùng qua dịch vụ do nhà cung cấp vận hành. Hạn chế tùy biến sâu hai loại này giúp đội tránh tạo ra một nhánh riêng khó nâng cấp, hỗ trợ và phối hợp với phần còn lại của hệ thống.

## Kiến trúc tiến hóa quanh ranh giới giữa các phần

Phần mềm tiếp tục được dùng và thay đổi sau khi đưa vào production; yêu cầu, công nghệ và cách tổ chức cũng thay đổi. Vì vậy vai trò kiến trúc phù hợp hơn với người giữ hướng đi và tạo điều kiện để hệ thống phát triển, thay vì người viết trước một bản thiết kế chi tiết rồi xem sai khác là lỗi của đội triển khai.

Mục “Inaccurate Comparisons” giải thích vì sao cần cẩn trọng khi mượn hình ảnh kiến trúc sư hay kỹ sư xây dựng. Phần mềm và ngành nghề của ta còn trẻ; yêu cầu có thể đổi sau khi phát hành, còn sản phẩm có thể được sửa để thích nghi. Những tòa nhà chịu các quy luật vật lý mà code không chịu theo cùng cách, nên bản vẽ hoàn hảo trước khi bắt tay làm không thể dự đoán hết điều sẽ xảy ra. Vai trò này vẫn quan trọng vì quyết định kiến trúc ảnh hưởng tới chất lượng hệ thống, điều kiện làm việc và khả năng thích ứng của tổ chức. Bài học không phải kiến trúc ít quan trọng, mà là người giữ kiến trúc cần giúp đội đưa ra lựa chọn tốt khi thông tin chưa đầy đủ và tiếp tục đổi hướng khi học được điều mới.

Newman dùng phép so sánh với quy hoạch thành phố: quy hoạch xác định khu vực và luồng kết nối, nhưng không quyết định từng viên gạch. Trong hệ microservices, “khu vực” là service hoặc nhóm service. Tác giả đề nghị chú ý đặc biệt tới điều xảy ra giữa ranh giới—giao thức, hợp đồng, monitoring—trong khi mức tự do bên trong phụ thuộc vào quy mô, kỹ năng và nhu cầu của đội. Đây là định hướng chứ không phải lý do bỏ qua chất lượng nội bộ.

Tự do chọn nhiều stack có thể giúp đội chọn công cụ phù hợp, nhưng làm tăng chi phí tuyển người, vận hành và tích hợp. Quá nhiều kiểu giao tiếp buộc mỗi consumer biết quá nhiều giao thức. Một vài hợp đồng chung giúp tạo hệ thống liền mạch; ép mọi đội vào cùng một framework có thể làm họ mất quyền lựa chọn mà không giải quyết được vấn đề thật.

Người đưa ra quyết định kiến trúc cần ở gần công việc thật. Newman khuyến nghị architect dành thời gian với đội và tham gia code hoặc pair trên story bình thường. Mục tiêu là hiểu những trở ngại và chi phí mà quy tắc đặt ra, không phải duyệt từng dòng hay áp một thiết kế từ xa. Bối cảnh tổ chức và số đội quyết định tần suất cần tham gia. Đây cũng là cách phát hiện khi nào constraint chỉ phản ánh thói quen của một nhóm thay vì nhu cầu của cả hệ thống.

Hộp “The Coding Architect” đưa một nhịp minh họa: nếu làm với bốn đội, architect có thể dành nửa ngày với mỗi đội mỗi bốn tuần. Đó là ví dụ để hình dung việc tham gia đều đặn, không phải lịch chuẩn cho mọi tổ chức; mục tiêu là hiểu công việc bình thường bằng cách cùng làm, thay vì chỉ xem báo cáo hay dự một cuộc họp.

## Dịch vụ cần một chuẩn chung để cả hệ phối hợp

Autonomy của service không có nghĩa mỗi service tự chọn mọi hợp đồng. Một “good citizen” cần có hành vi giúp toàn hệ quan sát và bảo vệ được:

| Phần cần thống nhất | Ví dụ | Vì sao cần |
| --- | --- | --- |
| Monitoring và health | Metric có tên/nhãn dùng được trên dashboard chung | Nhìn được tình trạng xuyên service |
| Logging | Log có cấu trúc và tập trung | Theo dấu luồng request và điều tra sự cố |
| Giao tiếp | Một số ít kiểu giao thức và quy tắc pagination/version | Consumer mới không phải hỗ trợ hàng chục biến thể |
| An toàn tích hợp | Pool riêng cho downstream, breaker khi cần | Một dependency lỗi không hút cạn mọi worker |
| Ngữ nghĩa kết quả | Tách thành công, request không hợp lệ và kết quả chưa biết | Client không retry nhầm hoặc coi lỗi là thành công |

Sách nêu push và scrape là những lựa chọn hợp lệ cho metric; quan trọng hơn là cả hệ có thể dùng chung cách thu thập mà không cần biết chi tiết bên trong từng service. Với HTTP/REST, “chọn HTTP” chưa đủ: cần quy ước tài nguyên, method, phân trang và version.

Tương tự, response phải phân biệt ba kết quả: thao tác đã xử lý; request sai nên không có tác dụng; hoặc service không biết thao tác đã thành công hay không do lỗi xảy ra giữa chừng. Nếu ép tình huống cuối thành “thất bại chắc chắn”, client có thể gửi lại thao tác đã thực hiện. Nếu gọi nó là “thành công”, dữ liệu có thể không tồn tại. Ngữ nghĩa hợp đồng bảo vệ client và các cơ chế chịu lỗi; chi tiết API được học ở [API communication](/vi/notes/network/api-communication/).

Mã trạng thái phải khớp với những kết quả đó. Trong ví dụ của sách, circuit breaker dựa vào HTTP status có thể mất tác dụng nếu một service trả `2xx` cho lỗi xử lý hoặc dùng `4xx` và `5xx` lẫn lộn. Vì vậy, hãy thống nhất ý nghĩa của từng lớp phản hồi trong hợp đồng: request được xử lý, request bị từ chối vì đầu vào, và lỗi phía server. Một `5xx` hay timeout vẫn chưa chứng minh thao tác đã được hoàn tác; nếu lỗi xảy ra sau khi ghi dữ liệu, caller vẫn có thể phải tra trạng thái thao tác hoặc retry theo một khóa idempotency. Circuit breaker cũng không thay thế hợp đồng đúng: nó chỉ có thể hành động dựa trên tín hiệu service gửi ra.

## Làm cho cách đúng trở nên dễ làm

Tài liệu giúp giải thích nguyên tắc, nhưng một ví dụ chạy được thường cho đội thấy nó áp dụng thế nào. *Building Microservices* khuyến nghị exemplar là service thật đang được sử dụng và có những phần làm tốt, thay vì một ứng dụng mẫu hoàn hảo nhưng chẳng có đội nào vận hành. Exemplar cũng là phép thử thực tế: nếu không đội nào dùng được, nguyên tắc hoặc cách triển khai có thể chưa phù hợp.

Service template có thể thiết lập sẵn health endpoint, metric, cấu hình log, HTTP client an toàn hoặc instrumentation để nhóm không phải làm lại từ đầu. Nhưng template tạo ra mặc định và đôi khi ràng buộc stack. Nếu chỉ hỗ trợ một ngôn ngữ, các đội chọn ngôn ngữ khác sẽ phải tự gánh thêm chi phí. Sidecar có thể chuyển một phần khả năng vận hành ra khỏi thư viện ngôn ngữ, song lại thêm tiến trình và giao tiếp.

Một nhóm nền tảng trung tâm có thể duy trì đường đi mặc định, nhưng framework bắt buộc phình to sẽ gắn kết các service với chu kỳ thay đổi của nó, giảm quyền chủ động và tạo thêm abstraction. Hãy quản lý template cùng các đội dùng nó, cập nhật khi nhu cầu đổi, và cho biết phần nào là bắt buộc vì rủi ro hệ thống, phần nào chỉ là mặc định thuận tiện.

Template nên đủ dễ dùng để đội không phải chống lại nó; sách xem việc bắt buộc dùng một framework cồng kềnh là nguy cơ làm giảm năng suất và tinh thần. Nếu tổ chức dùng nhiều ngôn ngữ, có thể cần template tương ứng cho từng stack, nhưng việc chỉ hỗ trợ một stack cũng âm thầm thu hẹp lựa chọn. Ví dụ Netflix trong sách đầu tư vào thư viện client theo JVM để chuẩn hóa hành vi chịu lỗi; sidecar là một cách chia sẻ năng lực đó qua ranh giới tiến trình, đổi lại thêm một tiến trình và đường giao tiếp cần vận hành. Nhóm sử dụng template nên cùng sở hữu và cập nhật nó. Chia sẻ code giúp giảm lặp lại nhưng cũng có thể tạo phụ thuộc phiên bản giữa service; sao chép mã template làm cập nhật chậm hơn nhưng giảm loại coupling đó. Không có một cách tái sử dụng luôn đúng cho mọi tổ chức.

Các tên Dropwizard, Karyon, Hystrix và Graphite là ví dụ công nghệ trong bối cảnh xuất bản của sách. Điều cần giữ lại là vai trò của một bộ mặc định chạy được—health, metrics, logging và hành vi client—còn lựa chọn thư viện cần được đánh giá theo hệ thống và phiên bản đang xây.

## Ghi quyết định bằng phương án, bằng chứng và hệ quả

Một quyết định dễ hiểu khi người đọc thấy câu hỏi cần giải, các lựa chọn thật sự, lý do chọn và chi phí chấp nhận. Ghi quyết định sau khi đã chọn mà không lưu phương án bị loại khiến người sau không biết điều gì đã được cân nhắc.

Với dịch vụ báo cáo, hai phương án có thể là tạo đồng bộ trong request, hoặc lưu job rồi xử lý nền. Tài liệu quyết định có thể ghi:

1. **Bối cảnh và mục tiêu:** người dùng cần báo cáo có thể mất vài chục giây; họ chấp nhận theo dõi job.
2. **Ràng buộc:** chỉ giao dịch đã chốt; quyền tải cần kiểm tra; có giới hạn giờ cao điểm.
3. **Phương án:** giữ request mở đến khi xong; hoặc trả mã job và hoàn tất sau.
4. **Bằng chứng và giả định:** đo thời gian báo cáo, timeout của các tầng, số worker, năng lực hỗ trợ queue; đánh dấu điều chưa đo.
5. **Lựa chọn và lý do:** chọn job nền vì thời gian xử lý vượt ngân sách request và người dùng chấp nhận trạng thái chờ.
6. **Hệ quả:** cần lưu trạng thái job, queue, retry, dọn tệp và trang hỏi trạng thái; API không thể hứa tệp đã sẵn sàng ngay.
7. **Tín hiệu xem xét lại:** thời gian xử lý giảm ổn định xuống dưới ngưỡng đã thống nhất, hoặc queue vận hành trở nên đắt hơn lợi ích.

Đây là một cấu trúc ghi chép tổng hợp để làm rõ suy luận; không phải một mẫu được các sách đã đọc cùng tuyên bố là chuẩn. Phần kết Chương 1 của *Designing Data-Intensive Applications* nhấn mạnh rằng nhiều câu hỏi kiến trúc có vài phương án, mỗi phương án có ưu và nhược điểm; khung ghi chép ở trên giúp lưu lại cách ta cân nhắc chúng, chứ không phải mẫu ADR do sách đưa ra. Có thể ghi thêm người chịu trách nhiệm, ngày xem xét và liên kết tới dashboard hoặc thí nghiệm. Bản ghi cần đủ ngắn để còn được cập nhật, nhưng không được giấu giả định hoặc hệ quả quan trọng.

## Ví dụ hoàn chỉnh: từ job báo cáo đến ba góc nhìn

Đầu vào minh họa: client gửi yêu cầu báo cáo doanh thu tháng 10 cho tài khoản org-7. API xác thực người gọi, kiểm tra quyền tài chính và khoảng ngày, rồi ghi job-42 với trạng thái queued. API trả 202 cùng URL trạng thái. Worker đọc các giao dịch đã chốt, tạo tệp và ghi trạng thái succeeded cùng khóa tệp. Client truy vấn job-42 rồi tải tệp nếu còn quyền.

### Runtime view

**Client → API: POST report request → database job: create queued job → queue: deliver job → worker: read committed transactions and render file → object storage: save artifact → database job: mark succeeded → client: poll status and download**

API trả lời sau khi job được ghi bền vững theo giả định thiết kế; nếu chỉ enqueue trong bộ nhớ rồi trả 202, process restart có thể làm mất việc. Worker có thể nhận lại job; vì vậy tạo cùng job hai lần không được tạo hai trạng thái nghiệp vụ khác nhau hoặc cấp nhầm tệp cho người khác. Cách bảo đảm handoff database-to-queue và idempotency là chủ đề riêng; ở đây ghi chúng như quyết định chưa được bỏ qua.

### Data view

Database giao dịch là nguồn sự thật cho các giao dịch đã chốt. Database job sở hữu trạng thái của yêu cầu. Object storage chứa tệp dẫn xuất. Job lưu owner, phạm vi thời gian, snapshot hoặc mốc dữ liệu, trạng thái, thời điểm hết hạn và artifact key. Tệp không thay thế các giao dịch nguồn. Nếu báo cáo phải tái lập chính xác, cần lưu phiên bản logic và đủ thông tin đầu vào để dựng lại.

### Deployment view

API chạy nhiều instance sau load balancer; worker chạy riêng để có thể scale và giới hạn concurrency độc lập; queue, database và object storage là các dependency ngoài tiến trình ứng dụng. Sơ đồ triển khai cần bổ sung vùng lỗi, chính sách backup/restore, quyền service account, health signal và nơi phát cảnh báo. Nếu API và worker cùng dùng một pool kết nối hoặc cùng cạn bộ nhớ, tách container chưa chắc đã tạo isolation cần thiết.

### Quyết định và giới hạn

Chọn xử lý nền dựa trên thời gian tạo báo cáo và việc người dùng chấp nhận chờ; không chọn chỉ vì “microservices dễ scale”. Quyết định giữ lại các câu hỏi cần xác minh: queue có bền qua lỗi vùng không, worker retry bao nhiêu lần, tệp hết hạn thế nào và dữ liệu được đọc tại thời điểm nào. Bản vẽ giúp thấy các câu hỏi ấy; nó không tự trả lời chúng.

## Điều kiện đổi thì lựa chọn có thể đổi

Nếu báo cáo thu nhỏ còn dưới 300 ms ở p99, tải thấp, và người dùng cần kết quả ngay trên cùng màn hình, xử lý đồng bộ có thể đơn giản hơn: bỏ queue và trạng thái job, giảm số dependency. Nhưng request sẽ giữ worker và connection trong suốt thời gian tạo báo cáo; nếu dữ liệu hoặc tải tăng, latency có thể vượt timeout của client hay proxy. Số 300 ms ở đây chỉ là giả định của ví dụ, không phải ngưỡng chung.

Nếu thay đổi tiếp theo khiến báo cáo mất 20 giây và người dùng vẫn chấp nhận theo dõi trạng thái, xử lý nền lại phù hợp hơn. Ta phải chấp nhận eventual completion, trạng thái lỗi và công việc vận hành queue. Câu trả lời phụ thuộc yêu cầu và bằng chứng workload, không phụ thuộc sơ đồ phổ biến nào đang thịnh hành.

## Sơ đồ thành phần chưa đủ để chọn khả năng chịu lỗi

Để quyết định hệ chịu được lỗi gì, cần biết ít nhất:

- **Failure model:** process, node, zone, network hay dependency nào có thể lỗi? Lỗi mất kết nối khác lỗi trả lời chậm hoặc trả kết quả không rõ.
- **Failure domain:** các replica có dùng chung nguồn điện, vùng, credential, quota hoặc control plane không?
- **State và durability:** dữ liệu nào đã ghi bền? Queue xác nhận khi nào? Backup có thể phục hồi tới mốc nào?
- **Recovery behavior:** timeout, retry, redelivery, deduplication, failover và rollback diễn ra thế nào?
- **User-visible target:** chấp nhận mất bao nhiêu request, chờ bao lâu, và khi degraded thì sản phẩm trả trạng thái gì?
- **Bằng chứng:** đo hoặc thử bằng cách nào để biết giả định đúng? Ai sẽ nhận cảnh báo và khôi phục?

Sơ đồ component cho biết thành phần và kết nối; nó không nhất thiết cho biết ranh giới lỗi, trạng thái bền, cách khôi phục hay mức dịch vụ. Câu hỏi vận dụng: sơ đồ có API, queue, worker, database và object storage thì còn thiếu gì để chọn cách chịu lỗi? Cần mô tả loại lỗi và miền lỗi, state nào sống qua restart, cách retry và xử lý job trùng, mục tiêu người dùng, cùng bằng chứng phục hồi. Nếu thiếu chúng, ta chưa so sánh được phương án dự phòng hay biết thêm replica có giúp trong tình huống đang xét.

## Giữ chính sách ổn định, để chi tiết có thể đổi

*Clean Code, 2nd Edition* phân biệt giá trị hành vi—phần mềm làm điều người dùng cần—với giá trị cấu trúc, tức khả năng thay đổi hệ thống mà không phá vỡ mục đích. Tác giả cho rằng giá trị cấu trúc còn lớn hơn vì nó giữ cho phần mềm “mềm”: ta có thể đổi hành vi nhanh khi cách sắp xếp component và các kết nối không khóa chặt ta vào một chi tiết. Chính sách nghiệp vụ là “báo cáo chỉ gồm giao dịch đã chốt”; database, giao thức, web framework và nơi lưu tệp là chi tiết giúp chính sách hoạt động. Kiến trúc tốt cố gắng không để chính sách phụ thuộc vô ích vào các chi tiết đó.

Điều này không có nghĩa phải trì hoãn mọi lựa chọn cho đến vô hạn hoặc dựng interface cho mọi dependency. Sách nêu database, web server, giao diện REST và framework như các chi tiết có thể chưa cần quyết định sớm nếu chính sách cấp cao không phụ thuộc chúng. Nếu quyết định đã bị chốt vì một constraint bên ngoài, ta vẫn có thể đặt boundary để chính sách nghiệp vụ không bị khóa vào cách triển khai ấy. Nhưng nếu hiện tại chỉ một database đáp ứng yêu cầu và đổi nó không nằm trong vùng rủi ro đáng kể, abstraction thêm có thể tăng số khái niệm mà đội phải hiểu. Nên giữ linh hoạt ở nơi một thay đổi có khả năng xảy ra hoặc chi phí thay đổi sẽ lớn, và ghi bằng chứng cho ranh giới đó.

Danh sách chi tiết trong sách còn gồm việc hệ thống có cần được giao qua web hay không, dùng cách nào để phân giải dependency, và có cần chọn sớm REST, microservices, SOA hay một framework giao diện hay không. Câu hỏi không phải “công nghệ nào luôn có thể hoãn?”; hãy hỏi chính sách nghiệp vụ có thật sự cần biết lựa chọn đó không. Với backend, consistency, latency, data model, bảo mật hoặc yêu cầu vận hành có thể ảnh hưởng trực tiếp tới kết quả; khi ấy phải đưa chúng thành yêu cầu và hợp đồng rõ, chứ không thể gọi chúng là chi tiết vô hại.

Hoãn lựa chọn có ích khi nó tạo thời gian thu thập bằng chứng. Nếu chính sách đã chạy qua một boundary nhỏ, ta có thể thử với vài database hoặc web system để kiểm tra tính phù hợp và hiệu năng trước khi quyết định. Nếu tổ chức đã chốt một database hay framework, hãy ghi nhận constraint đó; sau đó kiểm tra xem policy có thể vẫn không phụ thuộc sâu vào cách tích hợp cụ thể hay không. Có thể tóm tắt mục tiêu của sách là giảm số quyết định bị khóa cứng sớm, nhưng chỉ với những lựa chọn còn giá trị để thay đổi; không cần giữ một phương án mà yêu cầu đã loại bỏ.

Chương “Continuous Design” của cùng sách mô tả thiết kế diễn ra từ phân tích mục tiêu, phác họa thay đổi, chia nhỏ công việc, tới viết và sửa code dựa trên phản hồi. Ví dụ trong sách bắt đầu bằng lưu trữ trong bộ nhớ rồi tách logic nghiệp vụ khỏi chi tiết lưu trữ khi nhu cầu đổi. Ta có thể áp dụng tư duy đó ở cấp kiến trúc: vẽ hiện trạng, vẽ phần thay đổi cần thiết, dùng ước lượng và phản hồi để phát hiện ranh giới chưa hợp lý; sau đó đổi từng bước có kiểm chứng. Chi tiết refactor Go nằm ở bài [refactoring an toàn](/vi/notes/go/refactoring-behavior-and-change-safety/).

Tác giả dùng bốn tiêu chí để xem xét một thiết kế liên tục: **clarity** (người đọc có hiểu ý định không), **conciseness** (có cấu trúc thừa làm tăng việc phải học không), **confirmability** (hành vi và giả định có thể được kiểm tra không) và **cohesion** (các phần trong một module có cùng phục vụ một mục đích không). Chúng là những lăng kính có thể kéo theo hướng khác nhau, không phải điểm số chọn ra một kiến trúc duy nhất. Với bản vẽ, ta có thể hỏi: tên boundary có rõ không; có quá nhiều lớp trung gian không; failure path có thử được không; một component có đang trộn các trách nhiệm thay đổi vì những lý do khác nhau không?

Chương ấy cũng đưa ra một ví dụ từ ứng dụng học tiếng Czech: ban đầu lưu từ trong object trong bộ nhớ; sau đó tách phần quản lý từ khỏi cách lưu bằng một interface nhỏ để có thể đổi sang cấu trúc hoặc database khác. Điểm chuyển đổi không phải dự đoán mọi database tương lai. Nó là việc quan sát thay đổi cụ thể và đặt boundary ở nơi logic nghiệp vụ không cần biết cách lưu. Trong công việc, tác giả đi từ capability lớn, chia thành behavior nhỏ, dùng test làm ví dụ sống cho cách client tương tác, rồi chỉnh độ rõ, độ gọn và cohesion trước khi sang behavior tiếp theo. Đây là vòng phản hồi thiết kế; chi tiết TDD và refactoring thuộc các bài riêng.

## Pattern và container là điểm tựa để học, không phải công thức

*Designing Distributed Systems* giới thiệu pattern như một blueprint khái quát: nó chia sẻ lời giải và cấu trúc nhưng không bắt buộc ứng dụng, công nghệ hay lệnh triển khai cụ thể. Pattern giúp ta học từ quyết định của người khác, có ngôn ngữ chung để bàn luận và tạo component có thể tái sử dụng. Pattern vẫn cần được kiểm tra theo bối cảnh; tên pattern không chứng minh lựa chọn phù hợp.

Phần mở đầu đặt pattern trong lịch sử các cách tái sử dụng tri thức: từ thuật toán được hình thức hóa, qua đối tượng và thư viện (trong đó có các pattern hướng đối tượng được mô tả thành ngôn ngữ chung), tới cộng đồng mã nguồn mở. Mỗi bước giúp người sau không phải giải lại mọi vấn đề từ đầu, nhưng cũng chỉ có ích khi họ hiểu điều kiện của lời giải. Một pattern là điểm bắt đầu cho cuộc trao đổi—nó gợi ra cấu trúc, ý định và từ vựng chung—chứ không thay cho phân tích yêu cầu.

Chương 1 đặt sự tiến hóa của pattern cạnh sự thay đổi của hệ thống. Máy tính đi từ thiết bị chuyên dụng sang máy lập trình đa dụng; hệ điều hành cho phép nhiều chương trình chia sẻ một máy; mạng tạo ra cách tổ chức client–server. Khi Internet và các trung tâm dữ liệu kết nối hàng nghìn máy phổ thông, ứng dụng có thể gồm nhiều dịch vụ khác nhau hoặc nhiều bản sao cùng phối hợp. Dịch vụ luôn hoạt động và lượng truy cập có thể tăng nhanh khiến gần như mọi ứng dụng phải quan tâm đến khả năng sẵn sàng, độ tin cậy và mở rộng.

Phân tán có thể giúp đáp ứng các mục tiêu ấy nếu hệ thống được tổ chức đúng. Cái giá là thiết kế, xây dựng và gỡ lỗi khó hơn; đội ngũ cũng cần kỹ năng cao hơn so với một ứng dụng chạy trên một máy. Pattern, thực hành và component dùng lại giúp giảm phần phải tự phát minh, nhưng không xóa đi chi phí phối hợp giữa các thành phần.

Sách lấy *The Art of Computer Programming* của Donald Knuth làm ví dụ cho việc trình bày thuật toán như tri thức có thể học và áp dụng ngoài một máy cụ thể. Khi chương trình lớn dần và nhiều người cùng xây, thuật toán riêng lẻ không còn đủ để diễn tả cách tổ chức phần mềm. Lập trình hướng đối tượng đưa dữ liệu, khả năng tái sử dụng và khả năng mở rộng lên thành mối quan tâm trung tâm; *Design Patterns* của nhóm Gang of Four đặt tên cho các cách tổ chức lặp lại và tạo ngôn ngữ chung để trao đổi. Khi các pattern dựa trên interface, đội ngũ có thể hiện thực chúng thành thư viện tổng quát để nhiều chương trình cùng dùng.

Cộng đồng mã nguồn mở giúp phổ biến cách cùng phát triển và chia sẻ các component đó. Hệ điều hành, driver, database, container runtime và bộ điều phối đều dựa vào nhiều thư viện hoặc component dùng chung. Với pattern hệ phân tán, sách đề xuất đóng gói component thành container image có giao tiếp HTTP để nhiều ngôn ngữ có thể gọi lại. Việc dùng đủ rộng giúp phát hiện điểm yếu; có người theo dõi và sửa chúng thì chất lượng component mới tăng lên.

Một pattern còn tiết kiệm thời gian bằng cách cho mọi người cùng gọi tên một ý tưởng. Chẳng hạn, khi nhóm đã thống nhất “sidecar” là container hỗ trợ chạy cạnh ứng dụng chính, họ có thể đi thẳng vào việc xác định trách nhiệm, giao tiếp và cách triển khai. Nếu mỗi người dùng một tên khác cho cùng cấu trúc, cuộc trao đổi trước hết phải giải quyết chuyện “ta đang nói về cùng một thứ không?”. Tên pattern có ích khi người dùng hiểu cùng ý nghĩa và điều kiện của nó.

Lời nói đầu giải thích thêm lý do của cách tiếp cận này: nhiều hệ thống lặp lại những khả năng và đoạn logic gần giống nhau, nhưng đội ngũ thường phải xây lại từ đầu. Component tái sử dụng giúp dành công sức cho phần riêng của ứng dụng. Phạm vi sách gắn các component đó với container và bộ điều phối, đồng thời giả định người đọc đã quen với nền tảng này. Vì vậy, hãy xem đây là bộ pattern thực hành cho môi trường container, không phải giáo trình bao quát mọi nền tảng của hệ phân tán.

Ngày nay, gần như ứng dụng nào cũng chạy trên nhiều máy và phục vụ người dùng ở nhiều nơi. Developer vì thế thường gặp hệ phân tán khi tự xây dịch vụ hoặc tích hợp dịch vụ cloud qua API. Ngay cả ứng dụng mobile đơn giản cũng có thể gọi API cloud để dữ liệu xuất hiện trên các thiết bị của người dùng. Pattern và component dùng lại giúp đội ngũ bớt dựng lại những phần nền tảng giống nhau, để tập trung thời gian vào nhu cầu riêng của sản phẩm. Tái sử dụng làm cách làm dễ lặp lại và chia sẻ hơn; nó không tự bảo đảm thiết kế đúng.

Bản đồ của sách cũng cho biết phạm vi các pattern: Chương 1 giới thiệu cách nghĩ nền tảng; Phần I (Chương 2–4) nói về pattern trên một node; Phần II (Chương 5–9) tập trung vào các pattern phục vụ request; Phần III (Chương 10–12) nói về xử lý theo lô. Có thể đọc hai phần sau tương đối độc lập; các pattern một node có ích rộng hơn. Đây là sơ đồ định hướng để tìm chương, không phải danh sách mọi kiểu hệ phân tán.

Sách mô tả container như một đơn vị xây dựng có thể đóng gói ứng dụng và dependency; những nhóm container gắn chặt trên cùng node là một khối nền đơn lẻ để ghép thành hệ phân tán lớn hơn. Các pattern trên một node giả định các container phụ thuộc chặt vào nhau và bộ điều phối có thể lập lịch chúng cùng trên một máy. Nhóm này có thể chia sẻ volume, một phần filesystem, network namespace hoặc shared memory tùy môi trường. Kubernetes gọi nhóm được lập lịch cùng nhau là Pod; khái niệm nhóm có ở nhiều bộ điều phối, nhưng mức hỗ trợ khác nhau. Đây là điều kiện triển khai cần kiểm tra trước khi dùng pattern, không phải cam kết rằng mọi container tự động được cô lập hay chia sẻ tài nguyên.

### Vì sao tách các phần dù chúng vẫn chạy trên cùng một node?

Một container boundary có thể giải quyết ba nhu cầu khác nhau. Trước khi tách, hãy xác định nhu cầu nào đang thực sự tồn tại:

| Nhu cầu | Ví dụ | Điều boundary có thể giúp |
| --- | --- | --- |
| Phân bổ tài nguyên | API nhận request cần độ trễ thấp; một tiến trình đồng bộ cấu hình chạy nền có thể chờ | Đặt ngân sách và ưu tiên riêng. Tiến trình nền có thể dùng chu kỳ CPU còn rảnh; khi thiếu bộ nhớ, hệ thống có thể dừng phần ít quan trọng trước. |
| Quyền sở hữu và tái sử dụng | Công cụ đồng bộ Git có thể được dùng trong nhiều môi trường chạy web khác nhau | Đội nhỏ có thể phát triển component riêng, đóng gói giao tiếp qua một interface và cho nhiều ứng dụng sử dụng mà không buộc chúng cùng ngôn ngữ. |
| Tách trách nhiệm và phát hành | Máy chủ ứng dụng và công cụ đồng bộ có thay đổi theo nhịp khác nhau | Có thể kiểm tra, cập nhật hoặc phát hành từng phần với phạm vi nhỏ hơn; một thay đổi ở công cụ đồng bộ không nhất thiết kéo theo phát hành lại ứng dụng. |

Đây là các khả năng cần cấu hình và vận hành cụ thể. Tách image chưa tự tạo ra quyền sở hữu riêng, giới hạn tài nguyên hay phát hành độc lập; API, dữ liệu dùng chung, chính sách lịch và quy trình triển khai phải hỗ trợ điều đó. Mỗi boundary cũng thêm cấu hình, network, health check và việc gỡ lỗi. Nếu các container được nhóm chặt để lập lịch cùng nhau như Pod, chúng có chung vị trí node và có thể chia sẻ volume, filesystem, network namespace hoặc bộ nhớ khi môi trường cho phép; cách nhóm này không tạo ra một failure domain độc lập.

Hãy chọn boundary từ quyền sở hữu, yêu cầu tài nguyên, mức phụ thuộc và nhịp thay đổi. Tách phần có thể được kiểm tra, nâng cấp hoặc rollback riêng làm rollout nhỏ và dễ kiểm soát hơn; tách các phần thay đổi cùng nhau lại có thể tăng số cấu hình và điểm phối hợp mà đội phải duy trì.

## Nợ kỹ thuật và ngoại lệ cần có người theo dõi

Có lúc đội phải giao tính năng gấp nên không theo được nguyên tắc; cũng có lúc hướng kiến trúc đổi khiến thiết kế cũ không còn phù hợp. Newman xem cả shortcut lẫn lệch khỏi tầm nhìn mới là nguồn technical debt có chi phí liên tục. Ghi lại khoản nợ, lý do chấp nhận, rủi ro đang chịu và điều kiện cần xử lý. Nếu ngoại lệ lặp lại nhiều lần, có thể nguyên tắc hoặc template đang sai với thực tế.

Governance không cần biến thành nhóm trung tâm phê duyệt mọi thay đổi. Sách đề xuất đại diện từ các đội delivery cùng nhìn vào rủi ro kỹ thuật và lựa chọn chung; architect có thể điều phối nhưng tiếng nói từ người vận hành cần có mặt. Có thể chấp nhận quyết định tập thể dù một người không đồng ý. Can thiệp mạnh chỉ nên dành cho rủi ro hệ thống nghiêm trọng, vì override đội làm giảm autonomy và niềm tin. Đây là cân bằng giữa tính nhất quán và quyền sở hữu, không phải quyền phủ quyết cho mọi khác biệt.

Theo cách sách diễn giải governance từ COBIT 5, nhóm cần hiểu nhu cầu và điều kiện của các bên liên quan, chọn ưu tiên và hướng đi, rồi theo dõi tiến độ, hiệu quả và mức tuân thủ. Trong governance kỹ thuật, điều đó có nghĩa là kiểm tra hệ thống đang xây có còn phục vụ tầm nhìn hay không và sửa tầm nhìn khi bằng chứng đã đổi. Nhóm nên do người có năng lực kỹ thuật dẫn dắt, nhưng phần lớn thành viên nên là người đang thực hiện công việc được quản trị; nhóm cùng theo dõi rủi ro và cập nhật nguyên tắc. Architect cần giải thích quyết định, lắng nghe tác động với các đội, cập nhật công nghệ và đôi lúc tham gia trực tiếp vào công việc để hiểu hệ quả.

Newman còn nhấn mạnh việc xây đội ngũ: quyền sở hữu một service có thể là cơ hội để thành viên hiểu toàn bộ vòng đời và trưởng thành về nghề nghiệp. Nếu mọi quyết định và việc xử lý rủi ro đều bị rút về một nhóm kiến trúc trung tâm, đội delivery mất cơ hội học và không còn động lực chịu trách nhiệm với hệ thống của mình. Ngược lại, trao quyền mà không có hướng dẫn, quan sát hay hỗ trợ vận hành sẽ để các đội gánh rủi ro một mình. Governance hữu ích khi nó chia sẻ kinh nghiệm và làm rõ trách nhiệm thay vì chỉ kiểm tra tuân thủ.

Phần tổng kết của chương gom vai trò đó thành sáu trách nhiệm gắn với nhau: giữ một tầm nhìn kỹ thuật dễ hiểu và phù hợp mục tiêu; thấu hiểu tác động của quyết định lên người dùng và đồng nghiệp; cộng tác để nhiều người cùng định hình rồi thực hiện hướng đi; thay đổi tầm nhìn khi nhu cầu đổi; cân bằng chuẩn chung với quyền tự chủ của đội; và giúp hệ thống thực tế vẫn đi theo hướng đã thống nhất. Đây là việc liên tục cân bằng các lực kéo, không phải một bộ quy tắc cố định có thể đặt ra một lần rồi thôi.

## Tự kiểm tra bằng cách đổi một giả định

Một sơ đồ deployment cho biết có hai worker ở hai vùng. Điều đó có đủ chứng minh job sẽ tiếp tục khi một vùng mất kết nối không?

**Lời giải:** Chưa. Ta cần biết queue có durable và truy cập được từ vùng còn lại không, job đã được xác nhận ở thời điểm nào, database job còn ghi được không, worker còn lại có capacity hay credential không, và job đang chạy dở được retry ra sao. Hai worker chỉ cho biết số tiến trình và vị trí dự kiến; không chứng minh dependency, dữ liệu và control plane độc lập. Để có căn cứ, ta đặt failure scenario, xác định target người dùng và kiểm tra hành vi phục hồi bằng thử nghiệm hoặc dữ liệu vận hành.

## Nguồn sách và phạm vi

Bài diễn giải lại các phần đã đọc trực tiếp:

- Sam Newman, *Building Microservices*, Chapter 2, PDF pp.33–48: vai trò architect tiến hóa, zoning, mục tiêu/nguyên tắc/thực hành, chuẩn dịch vụ, an toàn tích hợp, exemplar/template, technical debt và governance.
- Brendan Burns, *Designing Distributed Systems*, Table of Contents, PDF pp.6–9; Preface, PDF pp.10–14; Chapter 1, PDF pp.16–25: bản đồ các phần của sách; phạm vi và động lực tái sử dụng pattern trong môi trường container; lịch sử và giá trị của pattern, từ vựng chung, component tái sử dụng, container và nhóm container trên một node.
- Martin, *Clean Code, 2nd Edition*, Chapter 21, PDF pp.433–469: thiết kế liên tục, phản hồi từ ví dụ/test và chỉnh cấu trúc theo nhu cầu; Part III mở đầu, PDF p.489, và Chapter 23, PDF pp.490–492: kiến trúc như hình dạng hệ thống và hỗ trợ vòng đời; giá trị cấu trúc, policy/detail và giữ lựa chọn mở.
- Martin Kleppmann et al., *Designing Data-Intensive Applications, 2nd Edition*, Chapter 1, PDF pp.25–56: dùng làm bối cảnh yêu cầu và trade-off; phần giải thích nền nằm ở [bài yêu cầu backend](/vi/notes/system-design/backend-requirements-and-quality-attributes/), không lặp toàn chương ở đây.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 2, PDF pp.64–67: định nghĩa kiến trúc phần mềm, mô hình góc nhìn 4+1 và vai trò của quality attributes. Bảng 4+1 được diễn giải cho dịch vụ báo cáo; runtime/data/deployment là cách chia phục vụ bài học, không được gán cho tác giả như một taxonomy duy nhất.

Ví dụ job báo cáo và cấu trúc bản ghi quyết định là tình huống giảng dạy được tổng hợp, không phải một kiến trúc hay mẫu ADR có sẵn trong sách. Các con số 300 ms và 20 giây là giả định để so sánh. Bài không khẳng định có một bộ góc nhìn duy nhất, một topology chịu lỗi mặc định, hoặc mọi hệ thống đều cần queue, container hay microservice.

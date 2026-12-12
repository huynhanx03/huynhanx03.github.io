---
title: "Lease hết hạn nhưng writer cũ vẫn tiếp tục ghi"
category: "Database"
description: "Theo dấu một writer bị tạm dừng để hiểu lease, fencing token, quyền sở hữu tài nguyên và nơi phải chặn lần ghi cũ."
updated: 2026-10-27
translationKey: "database/distributed-locks-leases-and-fencing"
---

Một shard database cần đúng một leader nhận ghi. Node A đang giữ lease 30 giây. A kiểm tra thấy lease còn hạn, rồi luồng xử lý bị dừng trong lúc hệ điều hành chuyển việc, máy ảo tạm ngưng hoặc ổ đĩa trả lời chậm. Trong khi A không chạy, lease hết hạn; hệ thống giao quyền cho node B. Khi A hoạt động lại, bộ nhớ của nó vẫn giữ câu trả lời cũ: “mình là leader”. Nếu A gửi tiếp một lệnh ghi, hai node có thể cùng tưởng mình đang sở hữu shard.

Vấn đề không nằm ở phép tính thời gian đơn thuần. Lease giúp hệ thống trao lại quyền khi một node không gia hạn đúng hạn, nhưng nó không thể quay ngược thời gian để thu hồi một request đã gửi, cũng không thể tự dừng tiến trình cũ. Muốn tránh ghi đè dữ liệu, nơi lưu dữ liệu phải tự nhận ra lệnh nào đến từ chủ sở hữu mới.

## Một tiến trình có thể dừng ở bất kỳ chỗ nào

Lease thường có thời hạn để hệ thống không phải giữ tài nguyên mãi mãi nếu chủ cũ biến mất. Chủ sở hữu gia hạn định kỳ; khi không gia hạn, dịch vụ khóa có thể cấp lease tiếp theo. Cách này hữu ích khi chỉ một node nên lãnh đạo shard hoặc chỉ một transaction nên sửa một tài nguyên tại một thời điểm.

Tuy nhiên, timeout là dấu hiệu “chưa nghe thấy phản hồi đúng lúc”, không phải bằng chứng rằng tiến trình đã chết. Một tiến trình còn sống có thể tạm ngừng thực thi lâu hơn thời hạn lease rồi tiếp tục từ chính dòng lệnh đang chạy. Những khoảng dừng thường đến từ:

| Nguồn tạm dừng | Điều có thể xảy ra với writer |
| --- | --- |
| Tranh chấp lock, queue hoặc CPU | Luồng chờ tài nguyên hay chờ được cấp lịch chạy lâu hơn dự kiến |
| Garbage collection | Runtime tạm dừng một số hoặc toàn bộ luồng; mức dừng phụ thuộc runtime và tải |
| Máy ảo bị suspend hoặc di chuyển | Các tiến trình ngừng chạy rồi tiếp tục với nguyên trạng bộ nhớ cũ |
| OS hoặc hypervisor đổi luồng/VM | Writer mất lượt CPU; máy quá tải có thể khiến thời gian chờ dài |
| Đọc ghi đồng bộ hoặc thiết bị lưu trữ qua mạng | Luồng chờ I/O; độ trễ thiết bị có thể cộng thêm độ trễ mạng |
| Page fault, swap hoặc thrashing | Một lần truy cập bộ nhớ có thể phải chờ đọc trang từ đĩa |
| Tín hiệu dừng tiến trình | Tiến trình có thể bị dừng rồi tiếp tục từ đúng điểm đang dang dở |

Vì vậy, kiểm tra lease còn hạn ngay trước lúc gọi hàm ghi vẫn chưa đủ. Luồng có thể bị dừng sau phép kiểm tra nhưng trước khi request tới storage. Dùng đồng hồ monotonic trong cùng một máy tránh một số lỗi do đồng hồ giữa hai máy lệch nhau, nhưng không khiến luồng đang ngủ thức dậy đúng lúc lease hết hạn.

Mutex và atomic counter giúp các luồng trong cùng process phối hợp vì chúng chia sẻ bộ nhớ. Các node database khác nhau chỉ trao đổi qua message trên mạng có độ trễ; lock local không thể báo cho node đang ngủ rằng quyền sở hữu ở nơi khác đã đổi. Tối ưu GC, tái sử dụng object, chuyển một số dữ liệu ra vùng nhớ ngoài heap, drain node trước một pause đã biết hoặc restart lần lượt từng node có thể giảm thời gian và xác suất bị dừng. Những biện pháp này giảm rủi ro vận hành, nhưng không chứng minh rằng sẽ không có một khoảng dừng bất ngờ.

Có thể xây một hệ thống hard real-time để bảo đảm deadline, nhưng phải kiểm soát toàn bộ tầng từ phần cứng, hệ điều hành đến runtime và đo kiểm mọi đường chạy. Với phần lớn database server, giả định “không writer nào bị dừng quá X giây” vừa đắt vừa khó bảo đảm trong mọi tình huống. Thiết kế an toàn nên chịu được việc luồng tạm dừng lâu hơn dự tính.

## Lease chuyển quyền; request cũ vẫn có thể đang trên đường đi

Dịch vụ lease biết node nào được cấp quyền theo trạng thái của chính nó. Trong database phân tán, dịch vụ này thường cần một cơ chế như consensus để các node cung cấp dịch vụ thống nhất trạng thái cấp quyền. Nhưng consensus chỉ giúp dịch vụ lease thống nhất với nhau; nó không tự thu hồi write đã gửi tới database hoặc storage. Storage vẫn có thể chưa biết lease đã đổi chủ. Hai hệ thống này không tự chia sẻ trí nhớ. Một request cũ cũng có thể đã rời khỏi máy nhưng bị mạng giữ lại.

| Thời điểm | Client A | Dịch vụ lease | Storage |
| --- | --- | --- | --- |
| 1 | Nhận lease rồi chuẩn bị ghi | A đang là chủ | Chưa nhận lệnh |
| 2 | Bị pause, hoặc gửi lệnh nhưng gói tin bị trễ | Không thấy A gia hạn đúng hạn | Chưa biết chuyện gì xảy ra |
| 3 | Chưa biết mình đã mất quyền | Cấp lease mới cho B | Chưa nhận token mới của B |
| 4 | A hoạt động lại; B bắt đầu ghi | B là chủ mới | Có thể nhận lệnh từ cả A lẫn B |

Cố tắt máy cũ sau khi phát hiện timeout không giải quyết hết vấn đề: request có thể đã nằm trong mạng, còn việc phát hiện và dừng tiến trình có thể xảy ra sau khi dữ liệu bị sửa. Quyết định cấp lease mới và quyết định chấp nhận một write là hai việc khác nhau.

Đây cũng không chỉ là tình huống giả định: sách nêu HBase từng gặp lỗi dạng writer cũ tiếp tục ghi sau khi lease hết hạn. Bài học nằm ở ranh giới thực thi: nơi nhận write phải kiểm tra quyền, thay vì tin rằng node cũ chắc chắn đã dừng.

## Fencing token làm cho storage từ chối writer cũ

Mỗi lần cấp lease, dịch vụ trả thêm một **fencing token** — số thế hệ tăng dần theo từng lần cấp quyền cho tài nguyên. Client phải đính token vào mọi lệnh ghi. Storage ghi nhớ token lớn nhất nó đã chấp nhận và từ chối lệnh mang token thấp hơn. Term hoặc ballot trong một consensus protocol có thể đóng vai trò số thế hệ tương tự, miễn là nó tăng đúng phạm vi và được nơi nhận write kiểm tra.

Thứ tự này phải còn đúng sau khi dịch vụ lease failover hoặc khởi động lại. Nếu bộ đếm quay về một giá trị cũ rồi cấp lại token 33, storage không thể phân biệt writer mới với một request cũ cùng thế hệ. Bộ cấp token cần giữ được tiến trình tăng đơn điệu và phạm vi tài nguyên mà token bảo vệ.

| Bước | Quyền sở hữu | Token | Storage làm gì? |
| --- | --- | --- | --- |
| A nhận lease | A là chủ | 33 | Chưa cần thay đổi dữ liệu |
| A bị dừng lâu, lease hết hạn | A vẫn tưởng mình là chủ | 33 | Chưa thể tự biết A đã hết quyền |
| B nhận lease tiếp theo | B là chủ mới | 34 | B gửi một write mang token 34 để storage ghi nhận thế hệ mới |
| A hoạt động lại và gửi write cũ | A là zombie writer | 33 | Storage thấy 33 nhỏ hơn token đã ghi nhận 34 nên từ chối |

Có một chi tiết dễ bỏ sót: token 34 chỉ chặn token 33 ở storage sau khi storage đã nhìn thấy và ghi nhận 34. Việc dịch vụ lease vừa cấp 34 chưa tự cập nhật mọi nơi lưu dữ liệu. Vì vậy chủ mới cần đưa token mới tới tài nguyên được bảo vệ trước khi dựa vào nó để loại writer cũ. Storage phải so token và ghi dữ liệu theo một thao tác nguyên tử; nếu tách kiểm tra token khỏi lần ghi, một request khác vẫn có thể chen vào giữa.

Fencing cũng không quay ngược lại để từ chối một write token 33 đã tới storage trước bước đăng ký token 34. Trong cửa sổ ấy, write cũ có thể được xử lý trước thế hệ mới; chủ mới cần đăng ký token một cách nguyên tử rồi làm việc tiếp trên trạng thái storage sau ranh giới đó. Fencing bảo đảm thứ tự sau khi ranh giới mới đã được cài đặt, chứ không xóa hiệu ứng đã xảy ra trước nó.

Điểm enforce nằm ở **tài nguyên được bảo vệ**, chẳng hạn database shard hoặc kho object, chứ không chỉ ở client. Client tự nhìn đồng hồ rồi kết luận “lease còn hạn” không thể ngăn một request cũ đã gửi đi. Dịch vụ cấp lease cũng không thể thu hồi một gói tin đang trễ trong mạng. Nếu storage không kiểm tra token hoặc revision, lease một mình không bảo đảm loại trừ an toàn.

Sau khi token mới đã được storage chấp nhận, token cũ bị loại vĩnh viễn khỏi thế hệ hiện hành; retry lệnh cũ với token cũ không làm nó hợp lệ trở lại. Điều này khác một xung đột optimistic concurrency control thông thường, nơi transaction có thể chạy lại với snapshot và kiểm tra mới. Fencing thu hồi quyền của cả một thế hệ writer, không chỉ báo rằng một lần ghi cụ thể bị conflict.

Một phép ghi có điều kiện như compare-and-set có thể làm hàng rào tương tự khi tài nguyên hỗ trợ: chỉ ghi nếu revision hiện tại vẫn đúng như giá trị client đã đọc. Với một storage duy nhất đã có điều kiện cập nhật nguyên tử, đôi khi có thể thực hiện việc chọn chủ ngay tại storage thay vì dựng thêm dịch vụ lease riêng.

## Token xử lý quyền cũ; khóa lặp xử lý request trùng

Fencing token trả lời câu hỏi: **“Writer này còn thuộc thế hệ được quyền ghi không?”** Nó không tự trả lời: **“Request này đã được xử lý trước đó chưa?”** Nếu client gửi token 34, storage thực hiện write nhưng response bị mất, client retry cùng lệnh với token 34 vẫn có thể tạo tác dụng hai lần nếu thao tác không idempotent.

| Tình huống retry | Điều cần kiểm tra |
| --- | --- |
| Writer A retry lệnh mang token 33 sau khi B đã đăng ký token 34 | Storage từ chối vì token cũ |
| Writer B retry một lệnh mang token 34 nhưng không biết lần trước đã thành công chưa | Dùng operation ID, ràng buộc duy nhất hoặc thao tác idempotent để tránh áp dụng lặp |

Fencing token và idempotency giải quyết hai lỗi khác nhau. Bài [retry và idempotency](../transaction-retries-and-idempotency/) phân tích trường hợp response bị mất và request được gửi lại.

## Nhiều replica cần so sánh token theo cùng một thứ tự

Nếu writer gửi trực tiếp tới nhiều replica độc lập, từng replica có thể chưa thấy token mới. Một cách tổ chức là đặt fencing token vào phần ưu tiên cao của giá trị thứ tự ghi, trước phần timestamp do client tạo. Token 34 khi đó lớn hơn mọi timestamp bắt đầu bằng 33, kể cả khi đồng hồ của writer cũ báo thời gian muộn hơn.

Trong ví dụ ba replica, B mang token 34 ghi được lên R1 và R2 nhưng chưa tới được R3. A cũ mang token 33 có thể vẫn ghi được vào R3 vì replica này chưa biết token 34. Khi quorum read sau đó thấy phiên bản token 34, nó chọn phiên bản mới hơn; read repair hoặc anti-entropy có thể sửa R3. Điều này không có nghĩa mọi replica lập tức từ chối write cũ. Bảo đảm dựa vào thứ tự token, cách đọc quorum và cơ chế sửa replica theo đúng mô hình.

Nếu một tài nguyên duy nhất đã hỗ trợ conditional write, có thể để chính nó kiểm tra revision. Khi có nhiều replica hoặc nhiều dịch vụ cần bảo vệ cùng quyền sở hữu, token thế hệ giúp các nơi nhận write nhận ra request cũ. Ở cả hai cách, token phải đi cùng lệnh và được nơi nhận kiểm tra; chỉ lưu token trong bộ nhớ của writer không tạo ra hàng rào.

## An toàn có thể yêu cầu hệ thống tạm ngừng ghi

Khi node không liên lạc được với dịch vụ lease hoặc không thể xác nhận rằng mình còn quyền, cách an toàn là ngừng nhận write cần quyền đó cho tới khi lấy lại được trạng thái hợp lệ. Điều này có thể làm giảm availability trong lúc lỗi mạng hoặc mất quorum. Nếu cứ cho writer cũ tiếp tục ghi để giữ dịch vụ luôn sẵn sàng, hai thế hệ có thể sửa cùng tài nguyên và phá invariant.

Lease giúp quyền có thể được cấp lại sau khi chủ cũ im lặng; fencing bảo vệ dữ liệu khi chủ cũ tỉnh lại hoặc request cũ đến trễ. Hai cơ chế phối hợp với nhau nhưng không thay thế nhau. [Failure detection và leader election](../distributed-failure-detection-and-election/) giải thích vì sao timeout chỉ tạo nghi ngờ, còn [transaction nhiều shard và consensus](../distributed-transactions-and-consensus/) đặt lease trong bức tranh phối hợp của database.

## Tự kiểm tra

**A đã kiểm tra đồng hồ và thấy lease còn hạn, vì sao vẫn có thể ghi sau khi hết quyền?** Vì tiến trình có thể bị dừng ngay sau phép kiểm tra. Trong lúc đó lease hết hạn, B nhận quyền mới, còn A tiếp tục từ trạng thái cũ.

**Token 34 vừa được dịch vụ lease cấp cho B. Từ thời điểm đó storage đã chắc chắn loại mọi write token 33 chưa?** Chưa. Storage phải nhận và ghi nhận token 34 trước; sau đó nó mới có căn cứ nguyên tử để từ chối token thấp hơn.

**B retry write token 34 vì response bị mất. Fencing token có ngăn tác dụng bị áp dụng hai lần không?** Không nhất thiết. Token xác nhận thế hệ quyền ghi; operation ID hoặc thiết kế idempotent xử lý trường hợp cùng một thao tác bị gửi lại.

Nguồn đọc: *Designing Data-Intensive Applications*, ấn bản 2, chương 9, PDF pp.390–400; các mục về process pauses, distributed locks and leases, fencing và replicated storage.

---
title: "Chọn owner, gia hạn lease và chặn writer cũ"
category: "System Design"
tags: ["system-design", "ownership", "lease", "leader-election", "fencing", "consensus"]
description: "Theo một worker qua lúc được giao quyền, bị pause, mất lease và gửi request cũ; hiểu vì sao election cần fencing tại tài nguyên được bảo vệ."
updated: 2026-11-27
translationKey: "system-design/ownership-leases-election-and-fencing"
draft: false
---

Một hệ thống có ba worker cùng chạy không có nghĩa cả ba đều nên làm cùng một việc. Nếu một job phải cập nhật đúng một báo cáo hoặc một shard chỉ nên có một leader nhận lệnh ghi, hệ thống cần chỉ định một worker làm owner. Hai worker cùng làm có thể gửi hai bản kết quả khác nhau; không worker nào làm thì công việc bị đứng.

Trên một máy, ta có thể dùng mutex trong bộ nhớ. Khi cần nhiều replica để chuyển việc sau lỗi, việc chọn owner trở thành một bài toán phân tán: các máy phải thống nhất ai được nhận việc, quyền đó còn hạn đến lúc nào, và tài nguyên sẽ làm gì nếu một worker cũ bất ngờ chạy lại.

## 1. Xác định việc nào thật sự cần một owner

Hãy xét một nhóm worker xử lý job tạo hóa đơn tháng cho tài khoản `acct-42`. Ta muốn chỉ một worker ghi kết quả cuối cùng. Các worker còn lại có thể chờ để tiếp quản nếu worker đang làm bị lỗi. Trong phạm vi một job, “owner” là replica được phép thực hiện một vai trò độc quyền; nó không nhất thiết là leader của toàn bộ service.

Một service chỉ có một process cũng có một owner ngầm định: process duy nhất đang chạy. Nếu vài giây hoặc vài phút gián đoạn là chấp nhận được, supervisor hay container orchestrator có thể khởi động lại process sau lỗi. Cách này ít thành phần phải phối hợp hơn. Đổi lại, trong lúc process chết, bị thay thế khi deploy, hoặc node được chuyển sang máy khác, không có replica dự phòng đang làm việc.

Election có ích khi thời gian gián đoạn của singleton không đáp ứng yêu cầu, và các replica dự phòng có thể tiếp quản cùng một đơn vị công việc. Nó không phải lựa chọn mặc định cho mọi tác vụ nền. Nếu job có thể chia thành nhiều phần độc lập, hàng đợi phân phối mỗi phần cho một worker có thể phù hợp hơn việc dựng một leader toàn cục.

Hình 9-1 trong sách minh họa một nhóm ba replica: replica số 1 đang là owner; khi nó lỗi, replica số 3 được bầu lên. Nếu số 1 khởi động lại, nó không tự lấy quyền lại chỉ vì đã khỏe; số 3 vẫn là owner cho đến khi một lần chuyển quyền hợp lệ khác xảy ra. Election chọn một chủ mới theo trạng thái phối hợp chung, chứ không đơn giản chọn process vừa chạy lại.

Sách dùng thời gian khôi phục để minh họa cái giá của singleton. Nếu một container lỗi và được khởi động lại trong khoảng 2 giây mỗi ngày, phép tính theo đúng giả định đó là `1 − 2/86.400`, tức khoảng **99,9977% availability**. Sách ghi xấp xỉ 99,99%; con số này không khớp với phép tính 2 giây/ngày (99,99% tương đương khoảng 8,64 giây downtime/ngày). Trường hợp máy hỏng, mất khoảng 5 phút mỗi ngày để phát hiện và bố trí lại workload, cho kết quả khoảng **99,6528%**. Đây là ví dụ số học để so sánh các khoảng gián đoạn, không phải SLA: thời gian phát hiện lỗi, deploy, thao tác bảo trì và hành vi của orchestrator ngoài thực tế có thể làm downtime dài hơn.

## 2. “Chỉ một owner” có ba nơi cần xem

Một lỗi dễ xảy ra khi ta chỉ nhìn vào bảng election. Cần tách ba sự thật:

| Nơi quan sát | Câu hỏi | Có thể biết gì? |
| --- | --- | --- |
| Dịch vụ điều phối | Ai đang được cấp lease theo trạng thái hiện tại? | A có thể đã hết lease và B vừa được cấp lease mới. |
| Bộ nhớ của worker | Worker đang tin rằng mình có quyền gì? | A có thể vẫn giữ biến `isOwner = true` sau khi bị pause. |
| Tài nguyên nhận tác động | Lệnh ghi nào nó chấp nhận? | Database hoặc storage có thể chưa nhận được thông tin quyền đã đổi. |

Muốn có quyền sở hữu an toàn, cả ba nơi phải được nối bằng một cơ chế có thể kiểm tra. Thông báo “B đã thành leader” chỉ cập nhật một phần trạng thái; nó không thu hồi một request A đã gửi qua mạng.

## 3. Election không thể chỉ dựa vào một biến trong từng process

Nếu mỗi replica tự đặt `leader = true` sau khi không nhận heartbeat, hai replica có thể cùng đi đến kết luận đó. Mạng chậm hoặc partition khiến “không trả lời” không phân biệt được process đã chết với process còn sống nhưng tạm thời không thể liên lạc.

Một dịch vụ điều phối như etcd, ZooKeeper hoặc Consul cung cấp trạng thái chung và các phép cập nhật nguyên tử. Các thuật toán consensus bên dưới dịch vụ giúp thành viên của chính dịch vụ thống nhất quyết định. Ứng dụng dùng các primitive đã có thay vì tự viết một consensus protocol.

Trong một phạm vi tài nguyên, yêu cầu cơ bản thường là: nếu A và B cùng tranh một quyền đang trống, tối đa một phép cấp quyền thành công tại thời điểm đó. Quy tắc này không tự bảo vệ dữ liệu mà worker sẽ ghi về sau; nó mới chỉ giải quyết việc ai giành được quyền trong dịch vụ điều phối.

## 4. Compare-and-swap tạo một điểm cấp quyền nguyên tử

Một phép **compare-and-swap (CAS)** nhận giá trị hiện tại mong đợi và giá trị mới. Storage chỉ ghi giá trị mới nếu giá trị hiện tại đúng bằng giá trị mong đợi, và kiểm tra cùng lần ghi như một thao tác nguyên tử.

Ví dụ khóa đầu tiên trong chương đặt giá trị ban đầu là `unlocked`. Alice và Bob cùng yêu cầu đổi đúng giá trị đó thành tên của mình; một lệnh thắng, lệnh kia lỗi vì giá trị hiện tại đã đổi. Alice cũng chỉ mở khóa bằng cách đổi từ đúng giá trị `alice` về `unlocked`. Đây là CAS trên **giá trị hiện tại**, nên thao tác mở khóa vô điều kiện có thể xóa quyền mà Bob vừa nhận.

Ví dụ key `owner/acct-42` đang trống. A và B cùng thử đổi “trống” thành tên của mình. Nếu CAS của A thắng trước, trạng thái trở thành `A`; CAS của B không còn thỏa điều kiện “đang trống”, nên thất bại. Cả hai không thể cùng nhận kết quả thành công từ cùng một trạng thái ban đầu.

Khi quyền đã có chủ, lần gia hạn cũng cần kiểm tra đúng revision hoặc giá trị mà chủ hiện tại nắm giữ. Nếu một client có thể ghi đè bất kỳ giá trị nào mà không kèm điều kiện, lệnh “gia hạn” của chủ cũ có thể ghi đè trạng thái vừa được cấp cho chủ mới.

Trong ví dụ trừu tượng, “trống” có nghĩa là chưa có owner. Ở một key-value store, cần phân biệt key **không tồn tại** với key tồn tại nhưng mang giá trị chuỗi rỗng: chuỗi rỗng vẫn có thể là dữ liệu hợp lệ. Điều kiện cấp quyền nên kiểm tra sự tồn tại hoặc revision mong đợi, thay vì giả định mọi giá trị rỗng đều tương đương với không có khóa. Khi lease của etcd hết hạn, key gắn với lease bị xóa; nó không được viết lại thành một giá trị rỗng.

Revision cũng cần có mặt trong lệnh mở khóa. A nhận lock ở revision `12`, bị pause đến khi TTL hết, rồi B lấy lock ở revision `13`. Nếu A tỉnh lại và gửi lệnh “đặt lock thành trống” mà không kiểm tra revision, A có thể xóa lock của B; C sẽ lấy lock trong lúc B vẫn đang làm việc. Lệnh unlock có điều kiện `revision = 12` phải thất bại sau khi key đã sang revision `13`. Cùng nguyên tắc áp dụng cho lệnh renew: quyền chỉ được gia hạn nếu nó vẫn là đúng lần cấp quyền mà worker đã nhận.

Worker đang chờ có thể theo dõi thay đổi của key thay vì ngủ cố định rồi polling liên tục. Khi được đánh thức, nó vẫn phải thử CAS lại; notification báo có thay đổi, không tự cấp quyền cho worker.

Sự khác nhau giữa hai cách chờ chủ yếu nằm ở việc phát hiện thay đổi: polling phải hỏi lại theo chu kỳ và có thể tạo nhiều request khi chưa có gì đổi; watch cho client nhận sự kiện khi key thay đổi. Watch vẫn chỉ là tín hiệu để client đọc lại trạng thái và thử phép ghi có điều kiện. Nếu notification đến trễ, luồng theo dõi bị ngắt hoặc một client khác giành quyền trước, CAS mới là bước quyết định ai thực sự lấy được khóa.

## 5. Lease thêm thời hạn để hệ thống có thể chuyển quyền

Một lock không có expiry có thể bị giữ mãi nếu process chết trước khi mở khóa. **Lease** là quyền sở hữu có thời hạn: worker nhận quyền đến một deadline theo cơ chế của dịch vụ điều phối và phải gia hạn để tiếp tục giữ quyền.

Nếu worker không gia hạn, dịch vụ điều phối có thể coi lease đã hết hạn và cấp lease mới. Nhờ vậy hệ thống có đường phục hồi khi owner thật sự chết. Nhưng expiry cũng cho phép một worker còn sống bị xem là mất quyền nếu nó pause hoặc mất kết nối lâu hơn ngưỡng.

Với API lease của etcd v3.5, key được gắn vào một lease sẽ bị xóa khi lease hết hạn hoặc bị thu hồi; việc xóa tạo ra sự kiện `DELETE`. Vì vậy, trong triển khai này, “không có owner” thường được biểu diễn bằng key không còn tồn tại, còn một key chứa chuỗi rỗng vẫn là một key đang tồn tại. Đây là chi tiết triển khai cụ thể; hãy kiểm tra API và phiên bản coordination service đang dùng. [Tài liệu API etcd v3.5](https://etcd.io/docs/v3.5/learning/api/) mô tả vòng đời lease và các key gắn với nó.

Kubernetes cũng biểu diễn lease thành object trong nhóm API `coordination.k8s.io`. Các field như `holderIdentity`, `renewTime` và `leaseDurationSeconds` mô tả owner cùng lần gia hạn; Kubernetes dùng Lease cho heartbeat của node và bầu leader giữa một số thành phần control plane. Object này lưu coordination state, nhưng không tự dừng process owner cũ và cũng không khiến database hay API bên ngoài từ chối write trễ. Nếu cần chặn request từ thế hệ cũ, tài nguyên nhận write vẫn phải kiểm tra fencing token hoặc một điều kiện tương đương. Xem [Kubernetes Leases](https://kubernetes.io/docs/concepts/architecture/leases/) và [Lease API v1](https://kubernetes.io/docs/reference/kubernetes-api/coordination/lease-v1/).

Phần thực hành tiếp theo dùng một biểu diễn khác: tạo khóa lease chỉ khi key chưa tồn tại; khi TTL hết, key biến mất và một contender khác có thể tạo lại. Nếu TTL là 10 giây, owner phải gia hạn trước khi hết hạn; lệnh gia hạn chỉ thành công khi giá trị vẫn là tên của chính owner đó. Hai cách biểu diễn — sentinel `unlocked` và key vắng mặt — đều có thể tạo điểm tranh quyền, nhưng câu điều kiện CAS phải khớp chính xác với cách biểu diễn đang dùng.

Deadline và cách tính thời hạn thuộc về dịch vụ lease. Không nên để mỗi worker tự dựa vào đồng hồ tường của nó rồi quyết định rằng mình chắc chắn còn quyền: đồng hồ hai máy có thể lệch, và worker có thể bị dừng ngay sau lần kiểm tra.

## 6. Gia hạn giảm đổi owner ngoài ý muốn, nhưng phải xử lý mất quyền

Worker thường gia hạn trước khi lease hết hạn, chẳng hạn theo chu kỳ ngắn hơn đáng kể so với thời hạn lease. Ví dụ trong sách cập nhật mỗi nửa TTL để có khoảng đệm. Con số thực tế cần tính theo độ trễ mạng, thời gian pause có thể chấp nhận, tải của dịch vụ điều phối và yêu cầu chuyển quyền; không có một tỷ lệ áp dụng cho mọi hệ thống.

Nếu gia hạn thất bại hoặc worker không thể xác nhận trạng thái, nó phải dừng việc cần quyền đó. Có thể hủy công việc đang chạy, ngừng nhận job mới, đóng tài nguyên, hoặc thoát để supervisor khởi động một process sạch. Việc thoát giúp giới hạn thời gian worker cũ còn hoạt động; nó vẫn không thể thu hồi request đã rời khỏi process.

Một watchdog có thể làm worker chết khi phát hiện lease không còn hợp lệ. Đây là biện pháp giảm thời gian hoạt động sai, không phải hàng rào correctness cuối cùng. An toàn vẫn cần được enforce tại nơi nhận side effect.

Trong phần thực hành, hàm `renew()` gia hạn bằng một CAS có điều kiện trên giá trị khóa và revision mà worker đã nhận. Luồng riêng thử gia hạn mỗi `TTL/2`; nếu gia hạn thất bại, `handleLockLost()` phải dừng toàn bộ hoạt động cần khóa. Sách gợi ý trong môi trường có container orchestrator, cách đơn giản là kết thúc ứng dụng để orchestrator khởi động lại process. Process mới không được tự coi mình là owner: nó phải chờ hoặc tranh lại khóa như một replica dự phòng.

Trong ví dụ mã của chương này, watchdog assert/panic nếu TTL hết trước khi chương trình mở khóa. Ý tưởng là fail fast để process không tiếp tục hành động khi quyền đã mơ hồ. Đó là cách minh họa trong sách, không phải quy tắc bắt buộc cho mọi ứng dụng: dù process có panic hay bị kill, request đã gửi đi vẫn có thể nằm trên mạng hoặc đã được nhận. Fencing ở tài nguyên đích mới là lớp ngăn request cũ làm thay đổi dữ liệu.

## 7. Vì sao kiểm tra lease trước khi ghi vẫn còn race?

Giả sử A kiểm tra và thấy lease còn hạn. Ngay sau đó, hệ điều hành không cấp CPU cho A trong 20 giây. Lease chỉ có thời hạn 10 giây. Trong lúc A bị pause, dịch vụ điều phối cấp quyền cho B. Khi A chạy tiếp, dòng lệnh tiếp theo vẫn có thể gửi write dựa trên trạng thái cũ trong bộ nhớ.

Một lần kiểm tra quyền và một lần ghi là hai thao tác, có khoảng thời gian ở giữa. Nếu A bị dừng trong khoảng đó, câu trả lời lúc kiểm tra không còn mô tả quyền hiện tại lúc storage nhận lệnh. Việc worker thường chạy nhanh hoặc timeout được chọn rộng không loại bỏ được trường hợp pause dài bất ngờ.

| Thứ tự | A | Dịch vụ lease | B / tài nguyên |
| --- | --- | --- | --- |
| 1 | Nhận lease và kiểm tra thấy còn hạn | A là owner | B chờ |
| 2 | Bị pause hoặc request bị trễ | Không thấy A gia hạn đúng hạn | Chưa biết A còn chạy hay không |
| 3 | Vẫn giữ trạng thái owner cũ trong RAM | Cấp lease tiếp theo cho B | B bắt đầu công việc |
| 4 | Tiếp tục và gửi request cũ | B là owner theo trạng thái mới | Tài nguyên có thể nhận cả hai request |

Timeout là dấu hiệu không nhận được phản hồi kịp hạn. Nó giúp hệ thống quyết định khi nào thử chuyển quyền; nó không chứng minh process cũ đã biến mất.

Trong ví dụ concurrent manipulation của sách, worker còn kiểm tra cục bộ rằng thời gian còn lại của lock lớn hơn một ngưỡng trước khi chạy đoạn code được bảo vệ. Kiểm tra này giảm khả năng dùng một lease sắp hết hạn, nhưng timeout vẫn có thể xảy ra ngay sau bước kiểm tra. Hình 9-2 bổ sung bước worker hỏi LockServer xem shard gửi request còn là owner không; bước đó loại request sau khi owner đã đổi. Tuy vậy, nếu cùng shard mất rồi lấy lại quyền, chỉ kiểm tra tên shard chưa đủ — request cần mang cả revision/generation của lần cấp quyền.

## 8. Fencing token gắn mỗi lần cấp quyền với một thế hệ

Mỗi lần cấp lease cho cùng một tài nguyên, dịch vụ điều phối có thể cấp một **fencing token** tăng dần: A nhận `70`, lần cấp tiếp theo cho B nhận `71`. Worker gắn token của mình vào mọi request có thể làm thay đổi tài nguyên được bảo vệ.

Token là số thế hệ, không phải bí mật và không phải “vé” mà worker tự có thể xác nhận. Tác dụng của nó đến từ việc nơi nhận lệnh so sánh token hiện tại với các token đã thấy. Bất kỳ request nào thuộc thế hệ thấp hơn thế hệ mới nhất đã được ghi nhận đều phải bị từ chối.

Token phải tăng trong đúng phạm vi quyền. Nếu `acct-42` và `acct-99` được cấp quyền độc lập, thiết kế phải xác định token được so sánh theo từng tài nguyên hay theo một dải chung; không được vô tình so sánh hai bộ đếm không cùng nghĩa. Sau restart hoặc failover của nơi cấp token, số thế hệ cũng không được quay lùi.

## 9. Chính tài nguyên phải ghi nhớ thế hệ mới

Việc dịch vụ lease cấp token `71` không tự cập nhật database, object store hay worker khác. Tài nguyên được bảo vệ cần ghi nhận token mới và kiểm tra token trên mỗi write. Nếu một dịch vụ trung gian nhận request thay database, nó phải enforce cùng một hàng rào trước khi chuyển side effect.

Có thể hình dung logic tại tài nguyên như sau:

```text
atomically:
    if request.token < highest_token[resource]:
        reject as stale owner
    highest_token[resource] = max(highest_token[resource], request.token)
    apply request
```

Trong thực tế, kiểm tra token, cập nhật token lớn nhất và thay đổi dữ liệu phải nằm trong cùng một vùng nguyên tử hoặc trong protocol có thứ tự tương đương. Nếu kiểm tra token xong rồi commit dữ liệu ở một transaction khác, một request mới có thể chen vào giữa và làm mất hàng rào.

Một điểm tinh tế: storage chỉ từ chối token `70` sau khi đã biết `71`. Vì vậy owner mới phải đăng ký thế hệ của mình tại tài nguyên trước khi dựa vào fencing để bảo vệ các thao tác tiếp theo. Nếu `71` mới chỉ tồn tại trong dịch vụ lease, storage chưa có thông tin để phân biệt request cũ.

## 10. Fencing không quay ngược thời gian

Nếu request token `70` tới storage và được áp dụng trước khi storage ghi nhận `71`, fencing chưa thể từ chối nó. Khi B đăng ký token `71`, B phải quan sát trạng thái tài nguyên sau ranh giới đó và tiếp tục từ trạng thái đã được chấp nhận. Fencing bảo vệ thứ tự về sau; nó không xóa hiệu ứng đã commit trước đó.

Nếu nhiều replica tự nhận write độc lập, mỗi replica phải kiểm tra thế hệ trong một thứ tự nhất quán. Một replica chưa từng thấy token `71` có thể vẫn chấp nhận token `70`. Việc dùng token cao hơn trong một version hoặc quorum protocol phải được phân tích theo cách dữ liệu được replicate và repair; không thể suy ra rằng mọi replica lập tức đã biết quyền mới.

Nếu side effect nằm trong một hệ thống bên ngoài không hỗ trợ điều kiện token, gửi token trong HTTP header không tự tạo fencing. Cần đưa quyết định vào nơi có thể kiểm tra nguyên tử, hoặc dùng một protocol ở phía nhận phù hợp với side effect. Idempotency key có thể ngăn cùng một operation bị áp dụng lặp, nhưng tự nó không chứng minh operation thuộc generation hiện tại; điều kiện version và thứ tự xử lý vẫn cần được giải quyết riêng. Inbox/outbox giúp giữ identity và đường chuyển giao bền vững, nhưng cũng không tự fencing một hệ thống không kiểm tra generation.

## 11. Kiểm tra tên owner không chặn được request cũ sau vòng đổi quyền

Sách dùng một tình huống dễ bị bỏ sót. Shard-1 có quyền và gửi `R1`, nhưng mạng giữ request lại. Lease của shard-1 hết hạn; shard-2 nhận quyền và gửi `R2`, storage áp dụng `R2`. Sau đó shard-2 mất quyền, shard-1 được cấp quyền lại. Khi `R1` đến muộn, một phép kiểm tra chỉ hỏi “shard-1 hiện có phải owner không?” sẽ trả lời có — nhưng `R1` thuộc lần sở hữu cũ và đến sau `R2`.

Hình 9-2 vẽ worker kiểm tra LockServer trước khi xử lý request để xác nhận sender vẫn là owner. Sách sau đó mở rộng kiểm tra này: nơi nhận lệnh phải đối chiếu cả owner hiện tại lẫn resource version đi cùng request. Nếu một trong hai không khớp, request bị từ chối. Bảng dưới theo dấu tình huống owner cũ giành lại quyền: tên shard giống nhau nhưng revision cũ vẫn khiến `R1` bị loại.

| Bước | Owner theo lease | Request | Điều storage đã thấy |
| --- | --- | --- | --- |
| 1 | Shard-1 | Gửi `R1`, token/revision 40 | Chưa nhận `R1` |
| 2 | Shard-2 | Gửi `R2`, revision 41 | Áp dụng `R2` |
| 3 | Shard-1 được cấp quyền lại | Request cũ `R1` vẫn đang trên mạng | Shard-1 lại là tên owner hiện tại |
| 4 | Shard-1 | `R1` đến muộn với revision 40 | Từ chối vì 40 nhỏ hơn 41 |

Tên process có thể lặp lại; thế hệ quyền không được lặp lại. Revision tăng dần giúp storage phân biệt “cùng shard-1 nhưng lần sở hữu mới” với request còn sót từ lần cũ. Đây là lý do fencing token mạnh hơn việc chỉ xác minh tên owner hiện tại.

## 12. Bầu leader không đồng nghĩa đã bảo vệ replicated log

Các thuật toán bầu leader đơn giản giúp hiểu cách các process tranh quyền. Nhưng chọn node có ID lớn nhất hoặc chọn leader trong một nhóm nhìn thấy nhau không tự giải quyết partition: hai nhóm có thể cùng chọn một coordinator theo membership cục bộ.

Trong Raft, leader gắn với một term và được bầu qua quorum. Candidate phải có log đủ mới theo quy tắc của protocol; điều đó bảo vệ các entry đã commit khi leader thay đổi. Term giúp các node nhận ra authority cũ, còn quy tắc quorum và log mới quyết định leader nào đủ điều kiện tiếp tục replicated log.

Việc được bầu chưa đồng nghĩa mọi entry mới đã được chấp nhận. Leader thường cần một quorum xác nhận riêng cho từng entry; quorum ghi phải giao với quorum bầu leader để một node có thể mang thông tin của election gần nhất sang quyết định ghi. Nhìn bề ngoài có hai lượt vote giống 2PC, nhưng ở consensus bất kỳ node nào cũng có thể khởi động election và quorum là đủ; 2PC cần coordinator cùng phiếu yes từ mọi participant. Candidate log cũ có thể làm mất entry đã xác nhận, nên từng protocol đặt quy tắc khôi phục riêng. Nếu cho phép election chọn replica chưa theo kịp để tăng availability, phải chấp nhận nguy cơ bỏ mất dữ liệu đã ghi nhận.

Ví dụ leader cũ đang ở term 7 nhưng bị partition khỏi đa số. Các node còn lại bầu leader term 8. Process cũ có thể vẫn chạy và chưa biết cuộc bầu đã xảy ra. Khi nó liên lạc lại với một node đã biết term 8, message term 7 không thể giành quyền điều phối log trở lại; node phải tuân theo term mới. Ranh giới này bảo vệ replicated log của Raft. Nếu process cũ đã gửi lệnh tới một object store không tham gia protocol, object store vẫn cần tự kiểm tra token hoặc revision.

Paxos dùng ballot và quorum khác với Raft, nhưng cũng phải mang theo những giá trị đã được chấp nhận khi chọn kết quả tiếp theo. Không thể thay các quy tắc này bằng “node có rank cao nhất thắng”. Bài [Hệ thống phân tán: lỗi, đồng hồ và các bảo đảm](/vi/notes/system-design/distributed-failures-clocks-and-guarantees/) đã giải thích kỹ hơn linearizability, consensus, quorum và log.

## 13. Election trong consensus khác với kiểm tra side effect bên ngoài

Khi database lưu mọi thay đổi của replicated state machine trong log consensus, protocol kiểm tra term, quorum và thứ tự log trước khi quyết định dữ liệu nào được commit. Đây là một ranh giới có thể cung cấp safety cho những thay đổi nằm bên trong state machine đó.

Nhưng database leader có thể gọi thêm object store, gửi lệnh tới thiết bị, phát hành thanh toán, hoặc nhờ một service khác làm việc. Consensus của database không tự làm các hệ thống ấy biết term hiện tại. Request đã gửi có thể tới sau khi leader đổi. Nếu side effect đó cần độc quyền, tài nguyên đích phải có conditional version/fencing hoặc một cơ chế riêng có cùng tính chất.

Vì thế hãy hỏi cụ thể: tài nguyên nào đang được bảo vệ? Nếu câu trả lời là “log của database”, dùng protocol bảo vệ log. Nếu là “một file trong object store”, kiểm tra conditional write tại object store. Nếu là một API bên ngoài, phải xác định bên nhận kiểm tra generation hay idempotency nào. Một lease không thể bảo vệ mọi side effect chỉ vì nó đã bầu được owner.

## 14. Coordination service giữ metadata nhỏ, chậm đổi

ZooKeeper, etcd hay Consul thường giữ thông tin như “node nào đang sở hữu shard 7”, lease nào còn sống, hoặc config/version nào vừa thay đổi. Client có thể theo dõi thông báo thay đổi thay vì liên tục polling. Các hệ này được thiết kế cho lượng dữ liệu điều phối nhỏ, thay đổi chậm; không phải nơi ghi mọi sự kiện nghiệp vụ với throughput cao.

Dịch vụ điều phối có thể giúp cấp lease, tạo revision và thông báo thành viên. Nó không tự biết request nào đã áp dụng ở storage, cũng không tự gộp hai lịch sử nghiệp vụ sau partition. Hãy giữ nơi điều phối và tài nguyên nghiệp vụ là hai ranh giới rõ, rồi nối chúng bằng token, conditional write hoặc protocol phù hợp.

Bảo đảm cũng tùy operation, không chỉ tùy tên sản phẩm. Trong ví dụ của DDIA 2e, ZooKeeper linearize các write nhưng một read có thể stale nếu không được phục vụ bởi leader hiện tại; etcd từ version 3 cung cấp linearizable read theo mặc định. Apache Curator thêm các recipe mức cao trên ZooKeeper, nhưng lớp recipe không tự biến một read stale thành linearizable. Khi triển khai thật, hãy kiểm tra semantics và cấu hình của đúng phiên bản cùng đúng API đang gọi.

Một ví dụ khác là Oracle RAC: nhiều node cùng truy cập shared disk storage system, và hệ thống dùng lock ở mức disk page. Các lock nằm trên critical path của transaction nên deployment thường dành riêng một cluster-interconnect network để node database trao đổi với nhau. Đây là một ví dụ chuyên biệt cho thấy granular coordination có thể trở thành chi phí đường nóng; nó không phải lý do để áp dụng RAC hay lock theo page cho mọi hệ thống.

Phần thực hành trong sách dùng các lệnh Helm và `etcdctl` để minh họa primitive ở thời điểm sách được viết. Bài này giữ lại ý nghĩa của CAS, TTL, gia hạn và revision; nó không dùng các lệnh đó như hướng dẫn cài đặt hiện hành.

Cụ thể, walkthrough dựa trên CoreOS etcd-operator và bộ lệnh `etcdctl` thời etcd 3.1.0. Repository etcd-operator hiện đã được lưu trữ ở chế độ chỉ đọc, nên các lệnh Helm trong sách không nên được xem là công thức triển khai mới. [Repository etcd-operator đã lưu trữ](https://github.com/coreos/etcd-operator).

Các thời gian kiểu “khởi động lại trong 2 giây” cũng không phải cam kết của Kubernetes. Startup/liveness probe có thể làm container được khởi động lại sau các ngưỡng cấu hình; readiness probe chỉ đánh dấu Pod chưa sẵn sàng nhận traffic, không tự khởi động lại container. Việc controller tạo Pod thay thế hoặc scheduler bố trí Pod sau khi node lỗi là cơ chế khác, với thời gian phụ thuộc cấu hình và trạng thái cluster. Vì vậy, hãy đo recovery trong cluster thật thay vì coi 2 giây hay 5 phút là bảo đảm sẵn có. [Kubernetes probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/) và [self-healing](https://kubernetes.io/docs/concepts/architecture/self-healing/) mô tả các cơ chế này.

## 15. Khi không thể xác nhận quyền, dừng hành động cần quyền đó

Nếu worker mất kết nối với dịch vụ lease, nó không thể suy ra “chắc mình vẫn là owner” chỉ từ dữ liệu cũ trong RAM. Với thao tác mà duplicate sẽ phá invariant, hệ thống phải ngừng nhận thêm việc hoặc ngừng side effect cho đến khi quyền được xác nhận lại.

Đây là đánh đổi thật: trong một partition, phía không thể xác nhận quyền có thể phải từ chối hoặc chờ, làm giảm availability. Cho cả hai phía ghi chỉ để giữ phản hồi nhanh có thể khiến hai owner sửa cùng tài nguyên. Chọn hành vi lỗi theo mức thiệt hại của thao tác; một batch tạo bản xem trước có thể được thử lại, còn phát lệnh trừ tiền không nên dựa trên “có lẽ lease chưa hết”.

## 16. Ví dụ: hai worker cùng xử lý báo cáo tháng

Giả sử job `invoice/acct-42/2026-10` cần cập nhật một bản ghi kết quả. Dịch vụ lease cấp token tăng dần theo job; storage giữ `highest_token` cùng kết quả hiện tại và kiểm tra cả hai trong thao tác nguyên tử. TTL là 10 giây. Đây là số giả định để lần theo trace, không phải khuyến nghị cấu hình.

1. Worker A nhận lease với token `70`, đọc dữ liệu đầu vào và bắt đầu tính hóa đơn.
2. Sau 8 giây, A bị pause 15 giây. A không gia hạn; lease hết hạn ở giây thứ 10.
3. Worker B được cấp token `71`. Trước khi ghi kết quả, B đăng ký token `71` tại storage và đọc trạng thái mới nhất.
4. B tính xong và cập nhật báo cáo với token `71`. Storage lưu kết quả cùng thế hệ cao nhất `71`.
5. A chạy lại, hoàn tất phép tính cũ và gửi write với token `70`.
6. Storage so `70` với `71` trong cùng ranh giới ghi và từ chối request của A.

Trong trace này, lease giúp B được phép tiếp quản sau khi A không gia hạn; fencing khiến storage không nhận write cũ sau khi B cài token mới. Hai cơ chế giải quyết hai phần khác nhau của sự cố.

## 17. Thay một điều kiện: B chưa đăng ký token mới

Nếu B nhận token `71` nhưng chưa gửi nó tới storage, storage vẫn chỉ biết token cao nhất là `69` hoặc `70`. Một write token `70` tới trước lúc `71` được đăng ký có thể vẫn được áp dụng. Lease service cấp quyền mới không gửi tín hiệu thần kỳ tới mọi tài nguyên.

Vì vậy B cần cài token mới tại ranh giới ghi trước khi thực hiện công việc cần được bảo vệ, rồi tiếp tục từ trạng thái storage sau lần cài đó. Nếu storage phân tán qua nhiều replica, giao thức replication phải bảo đảm hàng rào được nhìn thấy theo cùng thứ tự cần thiết. Nếu side effect là API bên ngoài và API đó không thể kiểm tra token, token một mình chưa đủ; cần đổi ranh giới thiết kế hoặc dùng bảo đảm mà API hỗ trợ.

Câu hỏi transfer: lock hết hạn có chứng minh worker cũ đã ngừng side effect không? **Không.** Expiry chỉ cho phép dịch vụ lease chuyển quyền theo timeout. Process cũ có thể resume và request cũ có thể còn trên mạng. Tài nguyên nhận side effect cần kiểm tra generation mới nhất; nếu không thể kiểm tra token, phải dùng một cách bảo vệ khác và nêu rõ giới hạn của nó.

## 18. Chọn mức điều phối theo yêu cầu

| Nhu cầu | Cách bắt đầu | Điều vẫn cần quyết định |
| --- | --- | --- |
| Chấp nhận downtime khi một job runner lỗi | Một replica và supervisor restart | Thời gian dừng, deploy và thời gian khôi phục có nằm trong SLA không? |
| Nhiều worker, một owner tại một thời điểm | Lease/CAS qua coordination service | Ai cấp token, ai enforce nó, điều gì xảy ra khi lease service không reachable? |
| Leader quản lý replicated database log | Consensus có term/ballot và quorum | Candidate phải mang log nào theo; điều kiện commit và linearizable read là gì? |
| Worker gọi một resource ngoài protocol | Token/revision được resource kiểm tra hoặc conditional operation | Resource có thể kiểm tra nguyên tử không; nếu không, side effect được làm idempotent ra sao? |

Đừng bắt đầu bằng câu “dùng distributed lock nào”. Hãy bắt đầu bằng invariant cần giữ, resource nơi invariant sống, và điều kiện mà resource có thể kiểm tra khi request đến.

## 19. Tự kiểm tra

**Nếu worker không gia hạn lease đúng hạn, ta biết chắc nó đã chết không?** Không. Ta chỉ biết dịch vụ điều phối chưa nhận được lần gia hạn trong hạn; worker có thể đang pause hoặc bị partition.

**Watchdog giết process có thay thế fencing được không?** Không. Request có thể đã rời process trước khi watchdog chạy hoặc đang bị trễ trên mạng.

**Nếu lease service đã cấp token `71`, storage có lập tức từ chối token `70` không?** Không nhất thiết. Storage chỉ từ chối sau khi chính nó ghi nhận thế hệ `71` trong thứ tự nguyên tử áp dụng cho các write.

**Vì sao kiểm tra hostname owner là chưa đủ sau khi A mất rồi nhận lại lease?** Request cũ của A có thể đến sau request mới; hostname giống nhau nhưng generation khác. Revision tăng dần phân biệt hai lần sở hữu.

**Raft term có thay token ở object store không?** Chỉ khi object store hoặc lớp nhận side effect kiểm tra term đó. Consensus trong một replicated log không tự áp đặt term lên mọi hệ thống bên ngoài.

**Một singleton được supervisor restart có luôn kém hơn election không?** Không. Nếu downtime và deploy window chấp nhận được, singleton giảm số cơ chế phải phối hợp. Election chỉ đáng thêm khi lợi ích chuyển owner bù được chi phí điều phối.

## Đọc tiếp

- [Hệ thống phân tán: lỗi, đồng hồ và các bảo đảm](/vi/notes/system-design/distributed-failures-clocks-and-guarantees/): timeout, linearizability, quorum và consensus.
- [Lease hết hạn nhưng writer cũ vẫn tiếp tục ghi](/vi/notes/database/distributed-locks-leases-and-fencing/): lớp database, request trễ và fencing tại storage.
- *Designing Distributed Systems*, Chương 9, PDF pp.108–120.
- *Designing Data-Intensive Applications*, 2nd ed., Chương 10, PDF pp.425–467; phần lock/leader election, consensus, epochs, quorum, coordination service và fencing.

---
title: "Scheduler: lọc worker, chấm điểm và đặt task"
category: "Go"
tags: ["golang", "orchestrator", "scheduler", "bin-packing", "resource-allocation"]
description: "Hiểu cách một scheduler biến yêu cầu task và số liệu worker thành một vị trí chạy; so sánh round-robin với E-PVM, resource vector, ràng buộc, fairness và giới hạn của heuristic."
updated: 2026-11-27
translationKey: "go/orchestrator-scheduling-and-bin-packing"
---

Ở bài [Health check và reconciliation](/vi/notes/go/orchestrator-health-checks-and-reconciliation/), manager đã biết cách hỏi worker và kiểm tra task. Bây giờ có ba worker cùng chờ việc. Task mới cần CPU, bộ nhớ và chỗ trống để tải image. Chọn worker kế tiếp theo vòng tròn có thể nhanh, nhưng không bảo đảm worker đó đủ RAM hay không bị quá tải.

Scheduler giải câu hỏi **task này nên được đặt ở đâu, theo mục tiêu nào và dựa trên dữ liệu nào?** Chương 10 xây một giao diện ba giai đoạn, chuyển round-robin vào giao diện đó, sửa lỗi khi task đã tồn tại, rồi minh họa E-PVM dùng chi phí cận biên của CPU và bộ nhớ. Ta sẽ theo cả ý tưởng lẫn listing: một heuristic có thể dễ hiểu nhưng mã cụ thể vẫn có thể sai hoặc thiếu dữ liệu để quyết định đúng.

## 1. Lập lịch không chỉ là chọn worker tiếp theo

Sách mở đầu bằng việc chia việc nhà cho một, hai hoặc nhiều người, rồi quay lại ví dụ nhà hàng đã dùng ở Chương 6. Nhà hàng có sáu nhân viên phục vụ. Một nhóm khách mới là gia đình bốn người; trong khi đó, khu của John đang có ba bàn, mỗi bàn bốn khách, khu của Jill có sáu bàn một khách, còn Willie đang phục vụ một bàn ba khách. Khách cũng có nhu cầu khác nhau: có người chỉ gọi đồ uống, có người ăn trọn bữa, có người cần món chay. Chỉ đếm bàn hoặc đếm khách chưa đủ để kết luận ai còn khả năng phục vụ tốt nhất.

Sách còn so sánh với công việc trong một nhóm: viết tài liệu cho tính năng mới, xử lý bug nghiêm trọng được báo cuối tuần, hoặc chuẩn bị mục tiêu cho quý tới. Các việc khác nhau về độ khẩn cấp và bản chất, cũng như các task khác nhau về tài nguyên và yêu cầu. Trong cluster, một task có thể chạy ở nhiều worker, nhưng mỗi worker khác nhau về tài nguyên, tải hiện tại, vị trí dữ liệu và vai trò. “Chọn node có tải thấp nhất” nghe đơn giản, nhưng tải CPU và RAM không cùng đơn vị; thêm disk, port, affinity hay độ sẵn sàng thì một con số duy nhất càng khó hiểu nếu không nói nó đại diện cho điều gì.

Vì vậy, scheduler không phải một công thức tối ưu cho mọi hệ thống. Nó là nơi biến mục tiêu vận hành thành các điều kiện lọc, điểm số và chính sách chọn một ứng viên.

## 2. Mục tiêu phải được nói rõ trước khi viết điểm số

Sách nêu ba mục tiêu qua ví dụ nhà hàng: xếp khách nhanh để giảm hàng chờ, chia khách đều giữa nhân viên để phục vụ tốt, hoặc xoay vòng bàn nhanh để tăng số lượt phục vụ. Khi chuyển sang cluster, câu hỏi tương ứng là task có chạy nhanh không, worker có đáp ứng đúng nhu cầu riêng của task không, và tải có được phân bổ đều không. Các mục tiêu này có thể xung đột. Một scheduler có thể ưu tiên:

| Mục tiêu | Điều muốn cải thiện | Đánh đổi có thể xuất hiện |
| --- | --- | --- |
| Chạy task nhanh | Giảm thời gian task nằm chờ | Có thể đặt vào node còn đủ chỗ nhưng đã nóng |
| Đáp ứng nhu cầu của task | Chọn node có CPU, RAM, disk hoặc capability phù hợp | Có thể để một số node rảnh lâu hơn |
| Tăng throughput | Hoàn tất nhiều task hơn trong một khoảng thời gian | Có thể ưu tiên task ngắn và khiến task lớn chờ lâu |
| Sử dụng hạ tầng hiệu quả | Đóng gói task vào ít node hơn, tăng mật độ | Tạo hotspot và tăng rủi ro lỗi tương quan |
| Chia tải/failure domain | Phân tán replica giữa node, rack hoặc vùng | Có thể làm tăng số node đang dùng và chi phí |
| Công bằng giữa workload | Tránh một nhóm task chiếm hết năng lực | Công bằng theo số task khác công bằng theo CPU, thời gian hay mức ưu tiên |

Ba mục tiêu đầu tương ứng với các câu hỏi trong Chương 10. Những hàng về đóng gói, failure domain và công bằng mở rộng cuộc thảo luận sang các chính sách vận hành khác; chúng không phải kết luận rằng có một mục tiêu duy nhất phù hợp cho mọi cluster.

Không thể tối đa hóa mọi mục tiêu cùng lúc. Ví dụ, **bin packing** thường ưu tiên đặt task vào node đã có tải để giữ node khác trống. **Spread** cố phân tán task qua các node hoặc vùng để giảm tập trung và lỗi tương quan. Hệ thống thực tế có thể phối hợp cả hai bằng constraints, anti-affinity, trọng số hoặc các profile khác nhau.

Round-robin chủ yếu chia đều *lượt gán*. Nếu một task dùng 100 MB RAM và task kế tiếp dùng 20 GB, chia đều số task không có nghĩa là chia đều tài nguyên. Ngược lại, điểm số dựa trên usage hiện tại có thể không đảm bảo thời gian chờ công bằng cho từng workload.

## 3. Mô tả task và worker bằng resource vector

Hãy mô tả nhu cầu của task bằng một vector: CPU, RAM, disk, số port, accelerator hoặc loại node bắt buộc. Worker cũng có vector capacity và một observation về phần đã dùng/được dành chỗ. So sánh các thành phần cùng đơn vị:

| Worker | CPU còn khả dụng | RAM còn khả dụng | Disk còn khả dụng |
| --- | ---: | ---: | ---: |
| A | 4 vCPU | 1 GiB | 20 GiB |
| B | 6 vCPU | 4 GiB | 2 GiB |
| C | 5 vCPU | 8 GiB | 8 GiB |

Nếu task cần 3 vCPU, 2 GiB RAM và 1 GiB disk, A không khả thi dù CPU và disk còn đủ: RAM chỉ còn 1 GiB. B và C vượt qua ba kiểm tra. Nếu image cần 3 GiB disk, B cũng bị loại, chỉ còn C.

Đây là lý do một resource vector quan trọng hơn một “điểm tải” duy nhất ở bước xác định khả năng chạy. CPU vừa đủ không thể bù cho RAM thiếu nếu ứng dụng bắt buộc có 2 GiB. Weighted score không nên làm mềm một yêu cầu cứng thành “node gần đủ cũng được”, trừ khi hệ thống có chính sách overcommit rõ ràng.

## 4. Tách điều kiện bắt buộc khỏi sở thích

Một **constraint** trả lời “node này có thể chạy task không?” Ví dụ: đủ memory request, còn disk để tải image, đúng architecture, thuộc node pool được phép, có port trống hoặc thỏa node selector. Nếu constraint bắt buộc không đạt, node nên bị loại trước khi tính mức độ hấp dẫn.

Một **preference** trả lời “trong các node đã dùng được, node nào phù hợp hơn?” Ví dụ: còn nhiều RAM hơn, có image sẵn, ở gần dữ liệu hoặc ít replica cùng nhóm hơn. Preference thường chuyển thành điểm số.

Nếu đưa yêu cầu RAM cứng vào điểm mềm, scheduler có thể chọn node thiếu RAM chỉ vì node đó có CPU đẹp. Nếu đưa mọi sở thích thành constraint, scheduler có thể không tìm được nơi chạy dù có lựa chọn gần tốt. Hãy nói rõ yêu cầu nào là bắt buộc và yêu cầu nào chấp nhận đánh đổi.

## 5. Ba pha trong sơ đồ của chương

Hình 10.1 chia quy trình thành ba pha. Hình 10.2, ở trang kế tiếp, đặt các pha đó vào luồng request:

1. **Select candidate nodes:** lọc danh sách worker theo các điều kiện task cần.
2. **Score candidates:** gán điểm cho từng worker còn lại theo thuật toán.
3. **Pick:** chọn một node từ điểm và danh sách ứng viên.

Sau đó manager gửi task sang worker đã chọn. Pha lọc trả lời câu hỏi khả thi; pha chấm điểm xếp hạng; pha chọn áp dụng quy ước như điểm lớn nhất hay nhỏ nhất và cách xử lý hòa điểm. Nếu trộn cả ba vào một hàm, ta khó biết task bị từ chối vì thiếu tài nguyên hay chỉ có điểm kém.

Trong Hình 10.1, nhiều node đi vào pha lọc, một nhóm ứng viên còn lại được chấm điểm, rồi pha cuối chọn một node — hình minh họa chọn Node2. Hình không gắn số đo hay định nghĩa “tốt nhất” cho mọi scheduler; quy tắc đó thuộc implementation cụ thể. Ví dụ lọc ở trang 281 dùng task cần 1 GB disk để tải Docker image: chỉ worker còn ít nhất 1 GB mới được đưa vào danh sách ứng viên. Qua được phép lọc này chỉ xác nhận điều kiện disk vừa nêu, không chứng minh task chắc chắn khởi chạy thành công.

Đây là một khung giảng dạy gọn. Scheduler hiện đại có thể có thêm pha sắp hàng, tiền lọc, hậu lọc, normalize score, reserve/unreserve, permit, bind và phản hồi khi kế hoạch không được chấp nhận. Không nên xem đúng ba method của Cube là danh sách đầy đủ của mọi scheduler.

## 6. Giao diện Scheduler trong Go

Listing 10.1 cuối cùng định nghĩa contract như sau:

<code>SelectCandidateNodes(t task.Task, nodes []*node.Node) []*node.Node</code><br>
<code>Score(t task.Task, nodes []*node.Node) map[string]float64</code><br>
<code>Pick(scores map[string]float64, candidates []*node.Node) *node.Node</code>

Manager có thể gọi cùng một giao diện mà không cần biết policy cụ thể bên trong. `SelectCandidateNodes` nhận task cùng worker list; `Score` tạo map từ tên node sang điểm; `Pick` trả một node. RoundRobin và Epvm là hai implementation khác nhau của contract đó.

Giao diện này cũng đặt ra trách nhiệm: tên node dùng làm key phải duy nhất; mọi ứng viên phải có điểm hợp lệ; người gọi phải thống nhất điểm lớn hay nhỏ là tốt; và `Pick` phải nói rõ điều gì xảy ra khi không có ứng viên. Trong listing hiện tại, các method không nhận context hoặc trả error, nên scheduler khó báo lỗi truy vấn metrics hay bị hủy khi request hết hạn.

Các struct `Task` và `Node` chỉ mang dữ liệu. Quy tắc “node này đủ điều kiện hay điểm nào tốt hơn” thuộc về scheduler/policy layer, không nên nhét vào entity như một workflow nghiệp vụ.

## 7. Manager nắm interface; constructor chọn implementation

Sau refactor, `Manager` có `WorkerNodes []*node.Node` và `Scheduler scheduler.Scheduler`. Trong `New`, code sách duyệt danh sách worker, khởi tạo danh sách task rỗng cho từng worker, ghép địa chỉ API dạng `http://<worker-address>`, tạo Node với tên worker và role "worker", rồi thêm Node vào `WorkerNodes`. Hàm nhận thêm `schedulerType`; switch tạo `RoundRobin` cho `roundrobin`, còn giá trị rỗng hoặc tên khác rơi vào nhánh mặc định và cũng tạo `RoundRobin`.

Việc phụ thuộc vào interface giảm ràng buộc giữa manager và thuật toán: manager dùng cùng luồng cho hai policy. Nhưng cấu hình chuỗi tùy ý rồi âm thầm chọn mặc định có thể che typo. Trong dịch vụ thật, khởi động nên validate policy, từ chối tên không hợp lệ hoặc ghi rõ fallback; lựa chọn scheduler cũng nên được kiểm tra khi service khởi tạo, không đợi request đầu tiên.

Hình 10.2 cho thấy developer gửi task tới manager; manager lần lượt gọi Filter/Score/Pick qua scheduler rồi POST task tới worker. Worker trả HTTP 201 trong sơ đồ: đó là phản hồi API, không tự chứng minh container đã chạy. Scheduler chỉ đề xuất placement; manager cập nhật state, worker nhận lệnh và runtime tạo container là các mốc riêng, như đã thấy trong [Manager và điều phối task](/vi/notes/go/orchestrator-manager-and-dispatch/).

## 8. Round-robin được chuyển thành filter–score–pick

`RoundRobin` lưu một tên mô tả trong `Name` và trạng thái vòng chọn trong `LastWorker`; sách chuyển counter này từ `Manager` vào implementation của scheduler. `SelectCandidateNodes` ở Listing 10.3 trả nguyên danh sách node nhận vào. Đây là bước cần có để thỏa interface, không phải một lần kiểm tra tài nguyên. `Score` chọn index kế tiếp bằng `LastWorker`, cho node đó điểm `0.1` và các node khác `1.0`. `Pick` tìm điểm nhỏ nhất, nên node có `0.1` thắng.

Ví dụ có ba node N1, N2, N3. Nếu điểm lần này là `{N1:1.0, N2:0.1, N3:1.0}`, Pick chọn N2. Lượt tiếp theo Score chuyển marker tới node sau. Như vậy cùng một giao diện có thể chứa một policy đếm lượt rất đơn giản.

Round-robin có chi phí chọn thấp và không cần đọc metrics. Nhưng nó không biết N2 đang thiếu RAM, node nào có image sẵn, task nào nặng hơn, hay một worker vừa mất liên lạc. Nó chỉ công bằng theo thứ tự gọi và state counter của một scheduler instance.

## 9. Counter nằm trong Score tạo ra biên trạng thái

Trong source, `LastWorker` khởi tạo bằng số 0. `Score` tăng lên rồi mới chọn index tiếp theo, vì vậy với ít nhất hai candidate, lượt đầu chọn index 1 chứ không phải index 0. Đây là chi tiết dễ bị bỏ qua nếu chỉ đọc tên “round robin”. Hãy kiểm tra trạng thái ban đầu, lần đầu tiên, lần cuối danh sách và khi số worker thay đổi.

Còn một vấn đề thiết kế: method tên `Score` vừa tính điểm vừa tăng counter. Nếu manager gọi Score nhưng sau đó không gửi được task, counter đã tiến dù không có placement nào được xác nhận. Gọi Score lặp lại cho cùng một task cũng có thể trả kết quả khác. Nếu mong muốn Score là phép đánh giá có thể lặp lại, state vòng tròn nên nằm ở Pick hoặc trong một policy có thao tác commit sau khi placement được xác nhận.

Chia lượt cũng không đồng nghĩa chia tài nguyên. Một round-robin scheduler có thể gửi task nặng liên tiếp tới cùng node khi node list thay đổi, hoặc làm các task khác nhau chiếm phần lớn capacity dù số task cân bằng.

## 10. Xử lý rỗng, điểm thiếu và hòa điểm

Manager trong sách báo lỗi khi `candidates == nil`. Nhưng một slice rỗng có thể khác `nil`: `len(candidates)==0` vẫn có thể đi tiếp qua Score, rồi Pick trả `nil`. `SelectWorker` lại trả `(selectedNode, nil)`, khiến caller tưởng đã chọn thành công. Khi code sau đó đọc `w.Name`, nó có thể panic.

Map điểm còn có thể thiếu key, chứa NaN hoặc có giá trị không cùng chiều. Trong Go, đọc key không tồn tại trả zero; nếu zero được xem là điểm thấp nhất thì node thiếu score có thể thắng. Hòa điểm trong Pick của sách giữ node đầu tiên vì chỉ thay khi tìm thấy score nhỏ hơn.

Contract vững hơn cần xác nhận có ít nhất một candidate, đảm bảo mỗi node có một score hợp lệ, định nghĩa hướng điểm và xử lý hòa điểm có chủ đích. Nếu tính score thất bại vì không lấy được metrics, trả lỗi/unknown rõ ràng tốt hơn gán một điểm giả.

## 11. Sửa lỗi chọn nhầm worker khi task đã tồn tại

Listings 10.9–10.12 nối `Scheduler` vào luồng gửi task. `SelectWorker(t)` lần lượt gọi `SelectCandidateNodes`, `Score` rồi `Pick`; node được chọn giờ là `*node.Node`, nên `SendWork` dùng `w.Name` để ghi `WorkerTaskMap` và `TaskWorkerMap`, đồng thời tạo URL worker từ tên node. Vì policy cần biết task, `SendWork` phải lấy event khỏi hàng đợi trước, lưu event vào `EventDb`, rồi mới gọi `SelectWorker(t)`.

Nhánh lỗi trong Listing 10.11 chỉ ghi log khi chọn worker thất bại mà không return hoặc đưa event trở lại hàng đợi. Nếu `SelectWorker` trả `nil, err`, code vẫn đi tiếp tới chỗ đọc `w.Name`; worker nil có thể gây panic. Event đã bị dequeue và `EventDb` đã đổi trước lỗi, nên listing cũng không cho thấy rollback hay retry an toàn.

Các chương trước chỉ chạy một worker, nên lỗi định tuyến trong `SendWork` khó lộ ra. Với event yêu cầu dừng task đang chạy, chọn một worker mới trước khi kiểm tra nơi task hiện hữu đang chạy có thể gửi lệnh stop tới worker không giữ container.

Với ba worker và lựa chọn đều nhau, sách tính xác suất chọn sai là 2/3: chỉ một trong ba lần chọn trúng worker ban đầu. Đây không phải xác suất phổ quát của mọi thuật toán; nó dựa trên giả định ba worker có khả năng được chọn như nhau.

Refactor trong Listing 10.14 kiểm tra `TaskWorkerMap`, lấy task đã lưu trong `TaskDb`, rồi chỉ xử lý khi event yêu cầu `Completed` và transition từ state hiện tại hợp lệ. Khi đó manager gọi `stopTask` với worker đã ghi nhận. Đây là quy tắc quan trọng: thao tác trên task hiện hữu phải bám vào identity và owner cũ, không chạy placement mới như task vừa tạo.

## 12. Đọc kỹ nhánh stopTask, không chỉ ý định của nó

`stopTask` tạo HTTP DELETE tới endpoint `/tasks/{taskID}` của worker cũ. Listing dùng `http.Client{}` mặc định, không đặt timeout hay gắn context cho request. HTTP 204 được xem là dấu hiệu API đã lên lịch dừng task; nó chưa chứng minh container đã dừng xong. Hãy chờ lần polling/runtime update tiếp theo để xác nhận trạng thái.

Listing có lỗi cần phân biệt với ý định: nếu status không phải 204, log dùng biến `err` dù request đã thành công nên `err` có thể là nil; response body không được đóng. Nhánh SendWork cũng ghi EventDb trước khi phát hiện event không hợp lệ, và lấy `persistedTask` sau khi tìm `TaskWorkerMap` nhưng không kiểm tra riêng giá trị trong TaskDb có tồn tại không. Đây là thứ tự state update có thể để lại dữ liệu dở dang.

Chương này tập trung vào scheduler, nhưng ví dụ cho thấy placement không thay thế validation và state transition. Manager phải giữ cùng task identity, worker owner, trạng thái đã xác nhận và kết quả của lệnh stop.

## 13. Ba worker trong cùng một tiến trình minh họa được gì?

Listings 10.15–10.16 khởi tạo ba worker cùng ba API trên các cổng liên tiếp (`wport`, `wport + 1`, `wport + 2`); ví dụ sau đó dùng 5556–5558. Chương trình gom các địa chỉ `host:port` thành danh sách, rồi gọi `manager.New(workers, "roundrobin")`. Cách dựng này cho thấy manager nhận nhiều endpoint và chọn policy ở constructor.

Trong trace trang 299–301, lệnh `curl` gửi task tới manager; JSON response ban đầu vẫn có `ContainerID` rỗng. Manager lấy event khỏi queue, gọi chuỗi filter–score–pick và worker được chọn nhận task; sau đó manager hỏi worker về task update. Khi gửi thêm hai task, RoundRobin chọn lần lượt hai worker còn lại. Response nhận task chưa chứng minh container đã chạy xong: runtime details chỉ xuất hiện qua luồng cập nhật sau đó. Đây là một lần chạy minh họa thứ tự phân phối và đường update; nó chưa đo tải dưới đồng thời hay độ tin cậy giữa các máy.

Ví dụ này cho ta nhìn thấy luồng lọc–điểm–chọn và thay đổi worker assignment. Nhưng ba API chạy trong một chương trình/local environment không tái tạo đầy đủ ba máy độc lập: không mô phỏng network partition, CPU scheduler của host, kernel failure hay fault domain thật. Đừng suy từ “ba cổng khác nhau” rằng đã kiểm chứng phân tán hay khả năng chịu lỗi.

## 14. E-PVM muốn giảm chi phí cận biên, không phải chọn node ít task nhất

RoundRobin chia lượt. E-PVM là viết tắt của **Enhanced PVM**, trong đó PVM là *Parallel Virtual Machine*. Sách mô tả mục tiêu là rải task qua cluster để hạ CPU load của từng máy và giữ chỗ cho các đợt tăng tải. Cách chọn cụ thể đi xa hơn việc đếm task: chọn máy mà việc thêm task làm tổng chi phí tài nguyên tăng ít nhất. Nếu chỉ nhìn CPU, node A có thể trông tốt nhưng gần hết RAM; node B có CPU cao hơn một chút nhưng còn nhiều RAM. E-PVM cố đưa CPU và memory về cùng một thang chi phí để so sánh.

Bài báo gốc mô hình hóa CPU và memory như hai nguồn lực có đơn vị khác nhau, rồi gán cost tăng nhanh theo utilization. **Marginal cost** là phần tăng thêm của tổng cost khi đặt job mới lên một máy. Bộ lập lịch tính phần tăng thêm cho từng máy đủ điều kiện rồi chọn máy có giá trị nhỏ nhất.

Đây là một heuristic trực tuyến dựa trên observation hiện tại. Nó không nhìn thấy tương lai, không bảo đảm tối ưu cho mọi mục tiêu vận hành, và implementation của sách giản lược mô hình bài báo. Phần bảo đảm toán học trong paper chỉ áp dụng dưới các giả định của mô hình paper; không thể gán bảo đảm đó cho listing Go.

## 15. Từ mức dùng tài nguyên sang cost chung

Gọi `u_cpu` là mức tải CPU đã chuẩn hóa, `u_mem` là phần bộ nhớ đang dùng. Một dạng giải thích dễ hiểu là gán hàm cost tăng lồi `g(u) = α^u`, rồi tính:

`ΔC(node) = [g(u_cpu + task_cpu) − g(u_cpu)] + [g(u_mem + task_mem) − g(u_mem)]`

Hạng đầu là chi phí tăng thêm về CPU; hạng sau là chi phí tăng thêm về RAM. Khi utilization còn thấp, thêm một task tạo mức tăng nhỏ. Khi node gần ngưỡng, cùng một phần tài nguyên có thể tạo mức tăng cost lớn hơn. Nhờ đó điểm không chỉ hỏi “node nào đang nhẹ nhất?” mà hỏi “thêm task này sẽ làm node nào tệ đi ít hơn?”.

Công thức trên là mô hình giải thích nguyên lý, không phải khẳng định rằng listing tính đúng công thức đó. Trong paper, cost cụ thể gắn với capacity/normalization và giả định riêng; trong sách có thêm hạng số task và các lựa chọn hiệu chỉnh. Ta phải tách ý tưởng cost cận biên khỏi công thức thực thi.

## 16. Chọn số mũ và max load là quyết định mô hình

Bài báo dùng hàm mũ của utilization để phạt tải tăng nhanh và cần giả định về capacity/maximum load. Listing sách đặt `LIEB = 1.53960071783900203869` (hằng số square ice) làm base, dùng `maxJobs := 4.0` và lấy `2^0.8` làm mức chuẩn một phần CPU. Tác giả nói giá trị 4 là ước lượng ban đầu từ cụm Raspberry Pi nhỏ, không phải giới hạn phổ quát; production cần hiệu chỉnh từ dữ liệu quan sát.

Nếu capacity quá thấp, một node có thể bị phạt quá sớm; nếu quá cao, score không cảnh báo hotspot kịp. Nếu node khác loại CPU/RAM, utilization phải chia cho capacity phù hợp, không chỉ so số tuyệt đối. Base exponent càng làm cost tăng nhanh thì quyết định càng nhạy với tải cao, nhưng cũng nhạy hơn với metrics nhiễu.

`maxJobs` trong pseudocode bài báo có cơ chế tăng khi số job vượt ngưỡng. Listing Go giữ 4.0 cố định. Vì vậy, dù tên thuật toán giống nhau, hành vi thích nghi theo cluster size của pseudocode không xuất hiện đầy đủ trong code sách.

## 17. Bước lọc của E-PVM trong sách chỉ xét disk

`SelectCandidateNodes` của Epvm tính `node.Disk - node.DiskAllocated` rồi giữ worker nếu dung lượng này đủ cho `task.Disk`. Mục tiêu là còn chỗ tải image. RoundRobin thì trả toàn bộ worker, không lọc gì.

Điều kiện này hữu ích nhưng hẹp. Nó không loại worker thiếu CPU hoặc memory request; không kiểm tra port, architecture, labels hay node health. Một task có thể qua disk filter rồi được gửi tới worker thiếu RAM. Nếu input disk/capacity âm hoặc unit không khớp, điều kiện `task.Disk <= diskAvailable` cũng cho kết quả không đáng tin.

Một scheduler thực tế thường gom các điều kiện khả thi trước khi chấm điểm: đủ requests, đúng capability, còn quota, trạng thái node chấp nhận được, thỏa placement constraints. Chỉ sau đó mới so các node còn lại.

## 18. Đọc listing E-PVM như mã nguồn cụ thể

Score của `Epvm` nhận task và các node ứng viên. Có thể lần theo Listing 10.19 theo tám bước:

1. Tạo map điểm theo tên node và đặt `maxJobs` thành `4.0`.
2. Lặp qua từng node ứng viên.
3. Đo CPU usage rồi chuẩn hóa thành CPU load bằng `calculateLoad` và mức capacity mà chương trình chọn.
4. Cộng memory đang dùng theo stats với memory đã reserve; chia cho `node.Memory` để có tỷ lệ hiện tại.
5. Cộng yêu cầu memory của task, tính tỷ lệ mới sau khi đặt task.
6. Tính `memCost` từ phần tăng của hàm mũ cho memory và số task trên node.
7. Tính `cpuCost` theo cách tương tự cho CPU và số task.
8. Ghi điểm theo `node.Name`, rồi trả map cho `Pick` chọn node có điểm thấp nhất.

Đây là trình tự code muốn thực hiện, không phải khẳng định rằng mọi phép tính đều đúng. Listing có các lỗi cần tách khỏi ý tưởng:

- Listing 10.20 bắt đầu ở trang 307. Bản đầu của `calculateCpuUsage` trả `*float64`, trong khi lời gọi ở phần Score cần một giá trị số để đưa vào `calculateLoad`; đây là chỗ chữ ký và cách dùng chưa khớp trong các listing được in. Đến §10.9, sách đổi hàm thành `(*float64, error)` và cập nhật phần lấy mẫu để truyền lỗi lên. Block này chưa cho thấy một lần đối chiếu đầy đủ lại lời gọi Score, nên hãy xem các listing như những bước chỉnh sửa nối tiếp, không phải một snapshot chắc chắn biên dịch được.
- Listing 10.19 tính `cpuCost` bằng cùng một hạng `math.Pow(LIEB, cpuLoad)` ở cả phía cộng lẫn phía trừ; hai hạng triệt tiêu. Task CPU request `t.Cpu` cũng không được dùng trong phần score được in.
- Sau khi gán `nodeScores[node.Name] = memCost + cpuCost`, code lại gán `nodeScores[node.Name] = marginalCost`, nhưng biến `marginalCost` không được khai báo trong listing.
- `memoryAllocated`, `Memory`, `MemUsedKb()` và `t.Memory/1000` phải cùng một hệ đơn vị; tên field không đủ để chứng minh điều đó.
- `float64(t.Memory/1000)` đổi sang `float64` sau phép chia. `Memory` là `int64` trong model, nên phần lẻ bị cắt trước khi chuyển kiểu; ép kiểu trước phép chia mới giữ được phần lẻ.
- Listing 10.22 chọn node có score nhỏ nhất: candidate đầu tiên đặt mốc ban đầu, rồi chỉ thay nó khi gặp score **nhỏ hơn**. Nếu hai score bằng nhau, candidate đứng trước trong slice thắng. Slice rỗng trả về `nil`. Nếu map thiếu score cho một node, phép đọc map trong Go cho giá trị zero; với chính sách “score thấp hơn thắng”, zero có thể khiến một candidate chưa được chấm trông như lựa chọn tốt.

Vì vậy, hãy học nguyên lý cost cận biên từ mô tả và paper, rồi xem code như một ví dụ cần audit. Không coi các listing trên là implementation đã được biên dịch hoặc một scheduler hoàn chỉnh.

## 19. CPU usage là hiệu của hai lần lấy mẫu

Listing 10.20 lấy một snapshot counter, đợi ba giây rồi lấy snapshot thứ hai. Nó cộng `Idle` và `IOWait` vào phần nhàn rỗi; cộng `User`, `Nice`, `System`, `IRQ`, `SoftIRQ` và `Steal` vào phần không nhàn rỗi. Sau đó lấy chênh lệch giữa hai tổng:

`cpuBusyFraction = (Δtotal − Δidle) / Δtotal`

Nếu cả `Δtotal` và `Δidle` bằng 0, listing đặt usage bằng 0. Guard này xử lý trường hợp hai snapshot giống hệt; nó không bảo vệ riêng mọi trường hợp `Δtotal = 0`, nên dữ liệu counter không nhất quán vẫn có thể làm phép chia không hợp lệ. Với counter tích lũy hợp lệ, tổng delta phải bao gồm idle delta.

Phần refactor ở §10.9 chuyển việc đọc snapshot sang `node.GetStats()`. Hàm lấy mẫu kiểm tra lỗi ở cả hai lần gọi, giữ khoảng nghỉ ba giây và trả lỗi lên caller thay vì tiếp tục tính từ stats lỗi. Giá trị cuối là mức bận trong khoảng quan sát; nó không phải CPU request của task mới. Reset/reboot giữa hai lần đo, stats sai hoặc counter không tăng đều cần được xử lý như dữ liệu không đáng tin.

## 20. Lấy metrics bên trong Score khiến scheduler chậm và phụ thuộc mạng

`getNodeStats` gọi `/stats` của từng worker. Score duyệt các node lần lượt; mỗi node cần hai lần lấy stats, cách nhau ba giây. Nếu có `N` ứng viên, riêng khoảng nghỉ đã cộng gần `3N` giây vào lượt scoring tuần tự, chưa tính độ trễ mạng. Vì thế node chấm sau có thể dựa trên observation mới hơn node chấm trước.

Listing cũ dùng `http.Get`, không đặt timeout tổng. Khi có lỗi, code chỉ log rồi vẫn đọc `resp.StatusCode`; nếu response là `nil`, nó có thể panic. Status khác 200 cũng chỉ được log: code vẫn đọc body và thử decode. Khi response tồn tại, body được `defer` đóng; lỗi đọc body và lỗi JSON decode đều bị bỏ qua. Vì scheduler cần hỏi từng worker để score, endpoint metrics trở thành dependency trực tiếp của placement.

Ở bước refactor sau, việc gọi endpoint được chuyển từ scheduler sang method `Node.GetStats`, còn worker mở route `/stats`. `HTTPWithRetry` gọi lại `http.Get` tối đa 10 lần nếu gặp lỗi transport và ngủ 5 giây sau mỗi lần lỗi; nếu cả 10 lần đều lỗi, listing vẫn ngủ sau lần cuối rồi trả response/error cuối. Khi nhận được HTTP response, helper dừng retry kể cả status không phải 200; caller mới kiểm tra status. Vì vậy HTTP 500 không được retry theo logic này.

Refactor có thêm lỗi vòng đời response cần nhận ra: `Node.GetStats` trả về ngay khi status khác 200 **trước** dòng `defer resp.Body.Close()`, nên body của response lỗi không được đóng trong listing. Thông báo lỗi ở nhánh đó in biến `err`, vốn thường là `nil` khi `http.Get` nhận được status lỗi; nó không đưa status code vào thông báo. Với status 200, body được defer đóng, nhưng lỗi `ioutil.ReadAll` vẫn bị bỏ qua; lỗi JSON decode thì được trả lên. Khi decode thành công, method cập nhật `Node.Memory` từ tổng RAM, `Node.Disk` từ tổng disk, lưu `Stats` rồi trả pointer tới stats.

Hai đoạn trên là hai phiên bản liên tiếp trong sách. Cả hai đều thiếu deadline/context cho request; retry transport không đặt giới hạn thời gian tổng, không có jitter và cũng không xử lý HTTP status như lỗi retryable. Một request chậm vẫn có thể kéo dài lượt scoring.

## 21. Observation không phải reservation

Giả sử hai manager thread cùng đọc worker B còn 2 GiB RAM; mỗi task cần 1.5 GiB. Cả hai phép tính độc lập đều thấy B đủ, rồi cùng chọn B. Sau khi cùng gửi task, tổng yêu cầu vượt capacity. Đây là race giữa **đọc trạng thái** và **commit placement**.

Số liệu `Node.Stats`, `MemoryAllocated` và `DiskAllocated` là observation/reservation cục bộ theo mẫu; chúng không tự khóa tài nguyên toàn cluster. Scheduler chỉ tính lựa chọn thì chưa giữ chỗ. Hệ thống cần một bước reservation/plan có kiểm tra xung đột, hoặc optimistic commit kèm kết quả accept/reject rồi thử candidate khác. Nomad hiện mô tả plan queue để xử lý scheduler chạy song song, có thể từ chối toàn bộ hay một phần plan khi có xung đột.

Cũng cần nhớ metrics có tuổi. Nếu một observation đã cũ 30 giây, task khác có thể đã được đặt sau đó. Score nên ghi thời điểm và nguồn dữ liệu; scheduler cần quyết định mức staleness tối đa được phép cho loại tài nguyên đang dùng.

## 22. Bin packing, spread và fairness trả lời câu hỏi khác nhau

Bin packing đặt workloads để tăng mật độ sử dụng, thường gom task vào ít node hơn. Điều đó có thể giúp scale down phần hạ tầng rảnh, nhưng làm một node hoặc failure domain mang nhiều replica. Spread phân tán để giảm việc một node/rack hỏng làm mất quá nhiều bản chạy; đổi lại có thể giữ nhiều máy hoạt động và tạo phân mảnh.

Fairness lại hỏi các tenant/workload có được chia cơ hội hay tài nguyên theo policy không. Round-robin phân phối lượt; E-PVM giảm cost marginal theo một mô hình tài nguyên; cả hai chưa tự định nghĩa quota, priority, preemption hoặc công bằng theo thời gian chờ. Anti-affinity và spread có thể giảm tập trung, nhưng cũng làm giảm số candidate và tăng thời gian scheduling.

Không có heuristic nào tối ưu mọi metric toàn cục cho mọi workload. Ta chọn mục tiêu, đo kết quả, đặt giới hạn và quan sát hotspot/fragmentation thay vì gắn nhãn “best fit” rồi mặc định thuật toán tốt ở mọi tình huống.

## 23. Worked example: lọc trước, chấm điểm sau

Giả sử task T7 cần thêm `0.10` phần capacity CPU, `0.15` phần capacity memory và `0.5 GiB` disk để kéo image. Tải hiện tại của ba worker là:

| Worker | CPU utilization | Memory utilization | Disk còn trống |
| --- | ---: | ---: | ---: |
| A | 0.35 | 0.80 | 1.0 GiB |
| B | 0.70 | 0.30 | 0.75 GiB |
| C | 0.45 | 0.50 | 2.0 GiB |

Cả ba qua điều kiện disk. Để minh họa ý tưởng mũ cận biên, dùng riêng hai tài nguyên CPU/RAM và `g(u)=1.5396^u`; chưa cộng hạng task-count trong code sách:

| Worker | `ΔCPU cost` | `ΔRAM cost` | Tổng minh họa |
| --- | ---: | ---: | ---: |
| A | 0.051286 | 0.094439 | 0.145725 |
| B | 0.059648 | 0.076111 | 0.135759 |
| C | 0.053548 | 0.082972 | 0.136519 |

Các thành phần và tổng được làm tròn đến sáu chữ số; tổng tính từ giá trị chưa làm tròn. Theo mô hình minh họa, B có cost thấp nhất một chút nên được chọn. A có CPU nhẹ nhưng RAM đã cao; riêng RAM cost làm tổng của A lớn. Các con số này được tính từ công thức đơn giản ở mục 15, không phải kết quả của listing lỗi trong sách.

## 24. Đổi một điều kiện: B hết disk thì placement đổi

Giữ nguyên tải CPU/RAM, nhưng giả sử B chỉ còn `0.25 GiB` disk trong khi image cần `0.5 GiB`. B không còn là candidate dù đang có marginal cost thấp nhất. Filter loại B trước khi scoring; C được chọn trong hai node còn lại vì cost minh họa thấp hơn A.

Điểm quan trọng nằm ở thứ tự: điểm số không được cứu một node vi phạm điều kiện bắt buộc. Nếu task tăng RAM request mà A không còn đủ memory, A phải bị loại trước khi so CPU. Nếu worker metrics cũ hoặc đang có placement chưa commit, cả danh sách candidate lẫn score có thể sai; scheduler cần xác nhận lại ở bước commit.

## 25. Từ scheduler đồ chơi tới policy có thể vận hành

Trước khi dùng một policy, hãy trả lời các câu hỏi sau:

- Task request và node capacity có đơn vị chuẩn, nguồn cập nhật và thời điểm rõ không?
- Constraint nào hard, preference nào soft? Node unhealthy hoặc bị cordon xử lý ở pha nào?
- Score lớn hay nhỏ là tốt? Các plugin/tiêu chí có scale tương thích và trọng số có ý nghĩa không?
- Khi không có node khả thi, task nằm chờ, báo lỗi, preempt hay mở rộng cluster?
- Khi score tie, chọn có chủ đích hay random để tránh một node luôn thắng do thứ tự list?
- Placement có bước reservation/commit không? Điều gì xảy ra khi commit bị từ chối?
- Scheduler đang tối ưu utilization, fairness, latency, failure-domain spread hay một tổ hợp có trọng số?
- Retry lấy metrics có timeout, backoff, jitter, concurrency limit và cancellation không?

Trong Kubernetes, lần thử đặt một Pod có scheduling cycle để chọn node và binding cycle để áp dụng lựa chọn; scheduling cycle chạy tuần tự còn binding cycles có thể chạy đồng thời. Framework có các extension point như QueueSort, PreFilter, Filter, PostFilter (khi không có node khả thi), PreScore, Score, NormalizeScore, Reserve, Permit, PreBind, Bind và PostBind. Nếu Reserve hoặc pha sau đó thất bại, Unreserve hoàn tác trạng thái đã giữ chỗ. PreEnqueue chạy trước khi Pod vào hàng đợi hoạt động; cơ chế PodGroup còn có extension point placement riêng. Không phải lần lập lịch nào cũng gọi mọi extension point. Nomad mô tả feasibility rồi ranking, sau đó tạo allocation plan; plan queue xử lý cạnh tranh giữa scheduler workers. Hai hệ thống này cho thấy giao diện ba hàm của chương là điểm khởi đầu học tập, không phải toàn bộ lifecycle.

## 26. Tự kiểm tra: CPU vừa đủ có nghĩa là worker phù hợp không?

Không. Nếu task cần 3 vCPU và 2 GiB RAM, worker còn 4 vCPU nhưng chỉ 1 GiB RAM phải bị loại khi RAM là yêu cầu cứng. CPU và RAM là hai chiều độc lập của vector; surplus ở một chiều không bù thiếu ở chiều khác.

Tiếp theo, nếu hai worker đều khả thi nhưng worker A có CPU nhẹ và RAM gần đầy, còn B có CPU cao hơn nhưng RAM trống, câu trả lời phụ thuộc mục tiêu và score. E-PVM cố đổi các mức sử dụng thành cost chung rồi chọn phần tăng cost nhỏ hơn; round-robin không biết tải đó. Nếu thông tin RAM quá cũ, score có thể dẫn tới overcommit, vì chọn node chưa giữ chỗ tài nguyên.

## 27. Chương này giải quyết gì và phần nào còn là bài toán mở?

Chương 10 giới thiệu lý do scheduler cần policy, đưa ba pha lọc–chấm–chọn vào interface, gắn RoundRobin vào manager, xử lý task đã tồn tại trên worker cũ, chạy ví dụ ba worker và xây E-PVM theo chi phí cận biên CPU/RAM. Cuối chương, `Manager.New` chọn E-PVM khi nhận chuỗi `"epvm"`; `"roundrobin"` và cả giá trị không nhận diện được đều rơi về RoundRobin. Đây là lựa chọn policy lúc dựng manager, không phải cơ chế tự đổi thuật toán theo từng task. Chương cũng dời việc lấy stats vào Node, thêm retry transport và dùng metrics trong score.

Ví dụ chưa tạo một planner production: disk là constraint chính trong E-PVM sample; score/listings có mâu thuẫn và lỗi; retry thiếu deadline; observations không reservation; fairness, anti-affinity và global optimization còn đơn giản. Ba worker trong cùng một tiến trình giúp nhìn thấy luồng gán task, nhưng chưa tương đương một hệ thống chạy trên nhiều máy thật hoặc máy ảo. Phần kết chương nhắc lại vì sao không có một policy phù hợp mọi workload: RoundRobin đơn giản, còn scoring có thể dùng CPU/RAM nhưng phải trả giá bằng đo đạc và tính toán.

`Manager.New(workers, "epvm")` là điểm chuyển policy cụ thể trong code. Nếu truyền nhầm tên khác, nhánh mặc định vẫn dựng RoundRobin; chương không biến lỗi cấu hình đó thành lỗi khởi động. Khi chuyển sang phần lưu trữ, câu hỏi kế tiếp là manager cần giữ trạng thái task nào để tiếp tục điều phối sau khi tiến trình khởi động lại.

## Nguồn và phạm vi

Cơ chế chính được diễn giải từ <em>Build an Orchestrator in Go</em>, Chương 10, PDF pp.275–317. Đã đọc đủ sáu block, các Listings 10.1–10.26, Figure 10.1 (ba pha) và Figure 10.2 (sequence manager–scheduler–worker). Chương không có bảng dữ liệu riêng. Listing được rà theo đúng source; các lỗi/giới hạn trong code được giữ rõ, không viết lại như thể đây là thuật toán đã chạy.

Ý tưởng E-PVM được đối chiếu với bài báo gốc Amir, Awerbuch, Barak, Borgstrom và Keren, “An Opportunity Cost Approach for Job Assignment in a Scalable Computing Cluster” (2000). Paper nghiên cứu mô hình CPU/RAM và các giả định online riêng; note không chuyển bảo đảm lý thuyết sang code sách.

- [Kubernetes Scheduling Framework](https://kubernetes.io/docs/concepts/scheduling-eviction/scheduling-framework/) và [Scheduler Configuration](https://kubernetes.io/docs/reference/scheduling/config/) — các extension point, score plugins, multiple profiles, reserve/unreserve và bind.
- [Nomad: How scheduling works](https://developer.hashicorp.com/nomad/docs/concepts/scheduling/how-scheduling-works) và [Advanced job scheduling](https://developer.hashicorp.com/nomad/docs/job-scheduling) — feasibility/ranking, bin packing, affinity/spread, plan queue và scheduling performance.
- [Bài báo E-PVM gốc](https://www.mosix.cs.huji.ac.il/pub/ocja.pdf) — marginal cost, CPU/RAM utilization, mô hình và phạm vi bảo đảm.
- [Go math](https://pkg.go.dev/math), [net/http](https://pkg.go.dev/net/http) và [context](https://pkg.go.dev/context) — hàm mũ, response lifecycle, timeout và cancellation.

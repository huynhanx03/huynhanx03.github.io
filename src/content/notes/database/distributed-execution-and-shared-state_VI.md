---
title: "Thực thi đồng thời và state dùng chung trong hệ phân tán"
category: "Database"
description: "Theo dõi cách các thứ tự xen kẽ làm thay đổi kết quả, rồi nối vấn đề concurrency ở một máy với state qua mạng."
updated: 2026-10-27
translationKey: "database/distributed-execution-and-shared-state"
---

Một chương trình chạy tuần tự có một lịch sử thực thi khá dễ đọc: đọc giá trị, tính toán, ghi kết quả. Hãy tưởng tượng bộ đếm đang bằng 0 và hai yêu cầu cùng gọi `increment()`. Nếu mỗi yêu cầu tự đọc giá trị, cộng 1 rồi ghi lại, cả hai có thể cùng ghi số 1. Không phép cộng nào sai; vấn đề là ta chưa quyết định những bước này có phải một thao tác nguyên tử hay không.

Vấn đề bắt đầu từ cách nhiều luồng hoặc process cùng quan sát và thay đổi state. Ở một máy, chúng có thể chia sẻ bộ nhớ; qua mạng, mỗi process có state riêng và gửi message cho process khác. Một database trung tâm có thể làm nơi lưu state chung, nhưng mỗi lời gọi vẫn đi qua mạng và vẫn cần một quy tắc cho các thao tác đồng thời.

Scale up tăng CPU, RAM hoặc storage của một máy; scale out chia dữ liệu hoặc công việc qua nhiều máy. Nhiều máy có thể tăng capacity, và bản sao dự phòng có thể giúp tiếp tục phục vụ khi một máy hỏng nếu protocol đồng bộ dữ liệu và chuyển vai trò an toàn. Chỉ thêm node chưa bảo đảm availability: mạng có thể chia cụm, các bản sao có thể bất đồng, và một node có thể không biết node kia còn sống hay chỉ đang chậm.

## Thành phần và lịch thực thi

| Thành phần | Ý nghĩa trong ví dụ database |
| --- | --- |
| **Process** | Chương trình hoặc tiến trình xử lý yêu cầu. Mỗi process có state cục bộ và chỉ biết điều mình đã quan sát. |
| **Message** | Request, response hoặc bản ghi thay đổi được gửi giữa client, server và replica. |
| **State** | Giá trị các thao tác muốn đọc hoặc cập nhật, chẳng hạn một hàng counter. |
| **Schedule** | Thứ tự các bước của nhiều process được xen kẽ. Thứ tự bên trong mỗi process được giữ; thứ tự giữa các process có thể thay đổi nếu không có đồng bộ. |

Participant là tên chung cho một process tham gia thuật toán. Replica là một trường hợp cụ thể giữ bản sao dữ liệu; hai từ này không đồng nghĩa. Khi phân tích thuật toán, hãy xác định process nào giữ dữ liệu có thẩm quyền, message nào đi qua mạng và mỗi bước có thể đổi state nào.

Schedule liệt kê bước nào xảy ra trước bước nào; nó không tự bảo đảm history đó đúng. Lịch sử thao tác (history) ghi các operation được gọi, kết quả chúng trả về và những thay đổi state quan sát được. Trong ví dụ này, register là mô hình trừu tượng của một biến có thể đọc/cập nhật, không phải thanh ghi CPU. Ta cần một hợp đồng cho operation, rồi kiểm tra schedule có giữ hợp đồng và invariant nghiệp vụ hay không.

## Hai increment cùng đọc một giá trị cũ

Giả sử counter bằng 0. Hai yêu cầu A và B cùng chạy một cách cài đặt ngây thơ gồm ba bước: đọc, tính giá trị cộng 1, rồi ghi; mỗi hàm trả về giá trị nó vừa ghi. Các bước có thể xen kẽ như sau:

| Bước | Yêu cầu A | Yêu cầu B | counter |
| --- | --- | --- | --- |
| 1 | Đọc 0 |  | 0 |
| 2 |  | Đọc 0 | 0 |
| 3 | Tính 0 + 1 = 1 |  | 0 |
| 4 |  | Tính 0 + 1 = 1 | 0 |
| 5 | Ghi 1 |  | 1 |
| 6 |  | Ghi 1 | 1 |

Cuối cùng bộ đếm bằng 1, dù hai yêu cầu đã hoàn tất. B không thấy giá trị 1 mà A vừa ghi; nó ghi kết quả tính từ lần đọc cũ. Đây là lost update. Lịch tuần tự A rồi B cho 0 → 1 → 2; lịch B rồi A cũng kết thúc ở 2. Kết quả 1 xuất hiện vì các bước đọc–sửa–ghi đã chồng lấn.

Ở mức lời gọi của ứng dụng, ta chỉ thấy hai thao tác `increment()` chồng lấn và cả hai trả về 1. Nếu hợp đồng nói mỗi increment là nguyên tử, không có thứ tự tuần tự hợp lệ nào tạo ra kết quả đó: thao tác thứ hai phải thấy 1 và đưa bộ đếm lên 2. History này không thể được giải thích như một lần thực thi đúng hợp đồng. History quan sát được là:

| Thời điểm | Sự kiện trong register history | counter |
| --- | --- | --- |
| 1 | A gọi increment() | 0 |
| 2 | B gọi increment() | 0 |
| 3 | A trả về 1 | 1 |
| 4 | B trả về 1 | 1 |

Hai lời gọi chồng lấn nên một history tuyến tính có thể đặt A trước B hoặc B trước A. Thứ tự A→B phải trả A=1, B=2; thứ tự B→A phải trả B=1, A=2. Không thứ tự nào tạo ra hai kết quả 1 như history quan sát được.

Một mô hình thứ tự thao tác quy định những history được phép. Với linearizability, mỗi operation được xem như có hiệu lực tại một điểm giữa lúc gọi và lúc trả kết quả; nếu hai operation chồng lấn, hệ thống có thể xếp chúng theo một trong hai thứ tự. Nếu A đã trả kết quả trước khi B bắt đầu, thứ tự thời gian thực buộc A đứng trước B. Đây là cách nối schedule nội bộ với lời gọi và kết quả client nhìn thấy.

Atomicity ở đây nghĩa operation được nhìn như một bước không thể chia nhỏ đối với thao tác cạnh tranh. Nó không có nghĩa một dòng code tự nhiên atomic vì chỉ chạy trên một thread, cũng không nhất thiết là một lệnh CPU. Trong database quan hệ, câu lệnh `UPDATE counters SET value = value + 1 WHERE id = 1` thực hiện phép tăng bên trong một statement của engine. Ví dụ cụ thể, PostgreSQL 18 ở mức Read Committed sẽ chờ nếu transaction khác đang cập nhật cùng hàng; sau đó nó áp dụng operation lên version mới nếu hàng vẫn khớp điều kiện `WHERE`. Bảo đảm này nói về hàng được cập nhật, không tự giữ invariant trải trên nhiều hàng. Ngược lại, `SELECT value`, cộng ở ứng dụng rồi `UPDATE value = kết_quả_đã_tính` là nhiều thao tác; nếu transaction hoặc cơ chế kiểm tra không bảo vệ chúng, cập nhật vẫn có thể bị mất.

Race condition nói về kết quả phụ thuộc vào lịch chạy. Trong lập trình, data race thường chỉ truy cập bộ nhớ xung đột nhưng thiếu đồng bộ; đó là khái niệm hẹp hơn. Concurrency không tự động sai: lỗi xuất hiện khi một schedule được phép nhưng làm hỏng invariant, chẳng hạn tổng số lượt tăng không bằng số yêu cầu đã hoàn tất. Khóa, atomic read-modify-write, kiểm tra version hoặc transaction có thể loại một số schedule; lựa chọn phù hợp phụ thuộc invariant và guarantee cần có.

## Concurrent không nhất thiết là parallel

Hai tác vụ **concurrent** khi khoảng thời gian thực hiện của chúng chồng lấn: tác vụ này chưa xong thì tác vụ kia đã bắt đầu. Trên một CPU, hệ điều hành có thể luân phiên từng bước giữa chúng; chúng vẫn concurrent dù tại một thời điểm chỉ có một bước thực sự chạy.

Hai tác vụ **parallel** khi bước của chúng thực sự chạy cùng lúc trên nhiều lõi hoặc bộ xử lý. Parallel execution luôn có concurrency, nhưng concurrency không đòi hỏi parallelism. Phân biệt này giúp ta không nhầm lỗi do thứ tự xen kẽ với lợi ích tốc độ do nhiều lõi.

## Mô hình consistency giới hạn những history nào được phép

Trong bài này, consistency model nói về thứ tự operation mà client được phép quan sát. Đây là hợp đồng cho history; đừng nhầm nó với consistency trong ACID, vốn nói transaction có giữ invariant nghiệp vụ của database hay không.

- **Linearizability** yêu cầu history giải thích được bằng một thứ tự tuần tự hợp lệ nằm trong khoảng gọi–trả lời của từng operation và giữ thứ tự thời gian thực giữa các operation không chồng lấn.
- **Sequential consistency** yêu cầu một thứ tự tuần tự chung giữ thứ tự operation của mỗi client, nhưng không nhất thiết giữ thứ tự thời gian thực giữa các client.
- Mô hình khác có thể cho phép read thấy version cũ hoặc replica tạm thời khác nhau. Hãy nêu rõ guarantee nào còn giữ, node nào có thể trả giá trị nào, và cách hệ thống phát hiện hoặc xử lý khác biệt.

Tên model chưa đủ để kết luận mọi thao tác đều an toàn. Hãy viết invariant cần giữ — chẳng hạn số ghế đã đặt không vượt quá sức chứa — rồi liệt kê history ứng dụng chấp nhận. Sau đó mới chọn constraint, khóa, isolation level hay protocol phối hợp để loại các history nguy hiểm.

## Database tập trung vẫn được gọi qua mạng

Đưa state vào một database chung không biến nó thành shared memory tức thời. Client gửi request qua mạng; request có thể chờ trong queue, server cần thời gian xử lý, rồi response phải quay về. Đường này lâu hơn truy cập bộ nhớ local và có nhiều điểm có thể chậm hoặc lỗi.

Theo dấu một request tăng bộ đếm:

| Bước | Client | Database |
| --- | --- | --- |
| 1 | Gửi yêu cầu tăng | Chưa nhận request |
| 2 | Chờ response | Nhận request và commit giá trị mới |
| 3 | Vẫn chờ | Gửi response, nhưng response bị mất |
| 4 | Timeout; không biết thao tác đã commit chưa | Bộ đếm đã tăng |

Timeout chỉ nói client chưa nhận response trong khoảng đã chờ. Nó không cho biết request chưa đến, server còn xử lý, server đã commit hay chỉ response bị mất. Nếu client gửi lại lệnh tăng thông thường, bộ đếm có thể tăng hai lần. Một operation idempotent có cùng hiệu ứng state khi được gửi lại; lệnh tăng counter không có tính chất này. Idempotency key chỉ giúp loại request trùng nếu database ghi nhận key cùng kết quả operation một cách nguyên tử với thay đổi dữ liệu, đồng thời giữ key đủ lâu để bao phủ các lần retry. Bài transaction retries sẽ đi sâu hơn.

Một server duy nhất có thẩm quyền cho state có thể đưa write qua cùng một điểm phối hợp, nhưng không loại bỏ uncertainty của mạng và cũng là một điểm lỗi. Replica dự phòng chỉ giúp tiếp tục hoạt động khi hệ thống có quy tắc đồng bộ, chọn vai trò và xử lý write chưa rõ kết quả. API remote cần làm lộ deadline, retry policy, idempotency và mức consistency cần có. Iterator local và query remote có thể trông giống nhau trong code, nhưng latency, chi phí serialization và failure behavior khác nhau.

## Giả định nào quyết định lời giải đúng?

Không có distributed algorithm đúng trong mọi môi trường. Khi đọc mô tả, hãy kiểm tra các giả định mà nó dựa vào:

- **Timing:** hệ asynchronous không đặt giới hạn trên đã biết cho thời gian process chạy hoặc message đến. Hệ synchronous dựa vào giới hạn thời gian cụ thể. Hệ partially synchronous chỉ đáp ứng giả định đồng bộ trong một số điều kiện hoặc sau một thời điểm. Các mô hình này khác nhau ở điều có thể kết luận từ timeout.
- **Links:** message có thể trễ, mất, lặp hoặc sai thứ tự. Nếu thuật toán giả định delivery có thứ tự hoặc retry, cần nêu protocol bảo đảm điều đó.
- **Failures:** process có thể crash rồi dừng, crash rồi phục hồi, bỏ sót message hoặc gửi giá trị sai. Chịu được một failure model không có nghĩa chịu được mọi loại lỗi.
- **Clocks:** đồng hồ vật lý giữa hai node có thể lệch; timestamp không tự chứng minh thứ tự nhân quả. Logical clock ghi nhận một phần thứ tự sự kiện nhưng không làm mạng trở nên synchronous.
- **Processing and queues:** request có thể nằm trong queue trước khi được xử lý. Queue lớn hấp thụ burst ngắn nhưng không làm server xử lý nhanh hơn; chờ lâu còn tăng latency. Giới hạn queue và backpressure giúp ngăn tải tích tụ thành lỗi dây chuyền.

Khi đánh giá thiết kế, hãy viết ra ai giữ state, operation gồm những bước nào, schedule nào gây lỗi, history nào được phép, và giả định nào về message, thời gian, clock, process failure đang được dùng. Nhiều thread hoặc node chỉ tạo thêm các bước có thể xen kẽ; chúng không tự làm thao tác nhiều bước thành atomic.

## Tự kiểm tra

**Hai yêu cầu cùng tăng bộ đếm từ 0 nhưng kết quả cuối là 1. Điều gì đã xảy ra?** Cả hai đã đọc 0 rồi cùng ghi 1. Nếu hợp đồng yêu cầu mỗi increment atomic, không thứ tự tuần tự nào của hai lần tăng cho kết quả cuối 1; một update đã mất.

**Hai increment chồng lấn có thể xếp theo thứ tự nào?** Có thể A rồi B hoặc B rồi A. Cả hai cho kết quả cuối 2; nếu A trả kết quả trước khi B bắt đầu thì history phải giữ A trước B.

**Client timeout sau khi gửi lệnh tăng có chứng minh database chưa tăng không?** Không. Database có thể đã commit nhưng response mất; retry mù có thể tăng hai lần.

**Concurrency có đòi hỏi hai bước chạy đồng thời trên hai core không?** Không. Khoảng thực hiện chỉ cần chồng lấn; một CPU vẫn có thể luân phiên các bước.

Nguồn đọc: *Database Internals*, chương 8; đối chiếu định nghĩa với [bài báo gốc về linearizability của Herlihy và Wing (1990)](https://www.cs.cmu.edu/~wing/publications/HerlihyWing90.pdf), và ví dụ cập nhật một hàng với [tài liệu PostgreSQL 18 về isolation level](https://www.postgresql.org/docs/18/transaction-iso.html).

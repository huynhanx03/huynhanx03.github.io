---
title: "HTTP client, deadline và retry an toàn"
category: "Go"
tags: ["golang", "http", "net/http", "context", "retry", "idempotency"]
description: "Theo một lệnh thanh toán qua nhiều lần gọi HTTP để phân biệt kết quả phía client quan sát được, trạng thái phía server và điều kiện cần có trước khi retry."
updated: 2026-11-27
translationKey: "go/http-clients-deadlines-and-retry-safety"
---

Một dịch vụ nhận lệnh thanh toán cho đơn hàng rồi gửi POST tới nhà cung cấp. Nhà cung cấp đã tạo khoản thu, nhưng kết nối bị ngắt trước khi response về tới ứng dụng. Client nhận timeout. Nếu gửi lại một POST mới, khách có thể bị thu tiền hai lần; nếu bỏ hẳn thao tác, đơn hàng có thể mãi ở trạng thái chưa rõ kết quả.

Muốn xử lý tình huống này, ta phải tách một **operation nghiệp vụ** khỏi các **HTTP attempt** dùng để trao đổi với nhà cung cấp. Deadline giới hạn thời gian client chờ. Nó không cho biết server đã làm gì. Retry chỉ an toàn khi cách lặp lại operation có ngữ nghĩa rõ ràng, request có thể được tạo lại, và dịch vụ phía kia thật sự thực hiện hợp đồng chống trùng lặp.

## 1. Một operation có thể cần nhiều HTTP attempt

Operation là ý định nghiệp vụ: “thu 120.000 đồng cho đơn ORD-17”. Attempt là một lần gửi request cụ thể. Nếu lần đầu không nhận được kết quả, lần tiếp theo vẫn phải đại diện cho đúng operation đó, chứ không được vô tình tạo một khoản thu mới.

Ta sẽ theo operation có định danh payment-op-17. Trong toàn bài, giả sử nhà cung cấp hỗ trợ idempotency key theo hợp đồng đã đọc: cùng key, cùng nội dung yêu cầu trong thời hạn lưu kết quả sẽ trả lại kết quả operation trước thay vì tạo effect mới. Đây là giả định của ví dụ, không phải một bảo đảm chung của HTTP hay Go.

Nếu nhà cung cấp không có hợp đồng như vậy, client phải tra cứu hoặc reconciliation trạng thái trước khi quyết định gửi một lệnh thu khác. Phần điều phối đơn hàng, lưu trạng thái và xử lý callback đã được mở rộng trong [bài về state transition và payment reconciliation](/vi/notes/go/state-pattern-and-service-transitions/).

## 2. Client và Transport là tài nguyên sống lâu

Một giá trị http.Client dùng để áp dụng chính sách cấp cao như timeout, cookie và redirect. Transport thực hiện trao đổi mạng và giữ kết nối để dùng lại. Cả hai an toàn khi nhiều goroutine dùng đồng thời; tài liệu Go khuyên tạo chúng một lần rồi tái sử dụng. Client mặc định dùng được, nhưng http.DefaultClient có Timeout bằng zero nên không đặt giới hạn tổng thời gian cho một lần gọi. Các hàm tiện ích như http.Get dùng client mặc định và không nhận context từ caller; với request outbound trong handler, hãy tạo request bằng context của operation rồi gọi Client.Do. Điều này cho phép hủy chờ khi caller hết hạn, nhưng như các phần sau sẽ thấy, không thể rollback effect ở server.

Tạo Client mới cho từng request dễ làm chính sách timeout, cookie và redirect bị phân tán. Nếu `Transport` là `nil`, Client dùng `http.DefaultTransport` dùng chung; nhưng nếu mỗi Client tạo một Transport riêng, các connection pool không được chia sẻ và cơ hội tái sử dụng kết nối giảm đi. Vì vậy thường tạo Client cùng Transport một lần cho dependency/service rồi tái sử dụng. Thay đổi cookie jar, redirect policy hay transport theo tenant là vấn đề riêng về phạm vi cấu hình; chia sẻ kết nối không có nghĩa phải chia sẻ token hoặc danh tính tenant.

Một client dùng chung không biến mọi lời gọi thành một operation chung. Mỗi request vẫn có context, URL, header và body riêng. Hãy đặt client ở vòng đời của dependency/service; đặt dữ liệu thay đổi theo request vào Request thay vì sửa các field dùng chung khi goroutine khác đang chạy.

Trước khi viết logic API riêng để giảm độ trễ, hãy kiểm tra đường truyền đã tận dụng connection reuse và compression hay chưa. Kết nối được dùng lại có thể tránh lặp việc mở TCP và TLS; nén có thể giảm byte truyền nhưng cũng tiêu tốn CPU ở hai đầu. Đây là tối ưu ở tầng HTTP/transport, không thay thế việc giảm các request tuần tự, dữ liệu thừa hoặc truy vấn quá đắt. Đo cả thời gian và byte thực tế trước khi chọn thêm một cơ chế.

### Pool giữ connection rảnh để request sau dùng lại

`Transport` giữ một số connection HTTP keep-alive sau khi request xong. Request tiếp theo tới cùng host có thể dùng lại connection đó, tránh mở TCP mới và làm lại TLS handshake. Các giới hạn “idle” chỉ quyết định giữ lại bao nhiêu connection rảnh; chúng không tự giới hạn số request đang chạy đồng thời.

| Trường | Nó giới hạn điều gì? | Mặc định của `http.DefaultTransport` trong Go 1.27.4 |
| --- | --- | --- |
| `MaxIdleConns` | Tổng connection idle được giữ lại trên mọi host | 100; giá trị zero của một Transport tự tạo nghĩa là không giới hạn |
| `MaxIdleConnsPerHost` | Số connection idle giữ lại cho mỗi host | Zero dùng `DefaultMaxIdleConnsPerHost`, hiện là 2 |
| `IdleConnTimeout` | Bao lâu một connection idle được giữ trước khi đóng | 90 giây; zero trên Transport tự tạo nghĩa là không tự đóng vì thời gian idle |
| `MaxConnsPerHost` | Tổng connection tới một host: đang dial, đang dùng và đang idle | Zero nghĩa là không đặt giới hạn; khi chạm giới hạn, dial mới phải chờ |

Vì vậy, giới hạn idle mặc định là 2 cho một host không có nghĩa chỉ hai request được xử lý cùng lúc. Khi một loạt 100 request song song kết thúc, Transport chỉ giữ tối đa hai connection rảnh cho host đó; những connection thừa có thể bị đóng, khiến loạt sau phải mở lại chúng. Số connection cần giữ phụ thuộc concurrency, thời gian xử lý, số host và ngân sách socket của service; tăng giới hạn có thể giảm dial/TLS lặp lại nhưng cũng giữ nhiều socket idle hơn.

Không bật `DisableKeepAlives` để “sửa timeout”: nó tắt việc dùng lại connection HTTP, không phải TCP keep-alive. `CloseIdleConnections` đóng connection rảnh đã mở trước đó nhưng không ngắt connection đang phục vụ request. Hãy cấu hình Transport một lần rồi tái sử dụng; mỗi Transport độc lập có pool riêng.

## 3. Đọc kết quả Do theo hai kênh khác nhau

Client.Do trả về response và error. Error nói rằng client gặp lỗi chính sách hoặc không hoàn thành được trao đổi HTTP, chẳng hạn lỗi kết nối hay deadline. Status code nằm trong response. Một status ngoài 2xx không tự làm Do trả error.

Vì vậy, chỉ kiểm tra err rồi coi response nhận được là thành công là sai. Nếu err khác nil, xử lý lỗi giao thức/vận chuyển theo chính sách. Nếu err là nil, kiểm tra status theo hợp đồng API, đọc phần body cần thiết và dọn tài nguyên. Status 503 là một response HTTP hoàn chỉnh; nó không giống trường hợp client không biết có response hay không.

~~~go
resp, err := client.Do(req)
if err != nil {
    return fmt.Errorf("call payment provider: %w", err)
}
defer resp.Body.Close()

if resp.StatusCode < 200 || resp.StatusCode >= 300 {
    // Phân loại theo hợp đồng của payment provider.
}
~~~

Đoạn code cho thấy cách tách error khỏi status, chưa phải chính sách retry hoàn chỉnh. Với lỗi transport sau khi gửi request, client thường không thể suy ra server chưa nhận hoặc chưa xử lý dữ liệu.

## 4. Client sở hữu response body sau khi nhận response

Khi Do trả response mà không có error, caller phải đóng resp.Body. Đọc tới EOF rồi đóng thường giúp Transport có thể tái sử dụng connection. Nếu chỉ cần một phần body, hãy đọc có giới hạn rồi đóng; đừng đọc vô hạn một response lỗi chỉ để giữ keep-alive.

Đóng khi chưa đọc hết có thể khiến connection hiện tại không dùng lại được. Trong một số trường hợp Transport thử đọc phần còn lại một cách giới hạn khi Close, nhưng ứng dụng không nên dựa vào việc nó luôn tiêu thụ toàn bộ body. Dọn đúng tài nguyên vẫn cần thiết ngay cả khi connection phải được bỏ đi.

Ngay cả khi chỉ cần status code, vẫn phải đóng body sau khi `Do` thành công; body có thể rỗng nhưng caller vẫn sở hữu nó. Nếu `Do` trả error, xử lý error trước và bỏ qua response: trường hợp response khác nil cùng error chỉ xảy ra khi `CheckRedirect` thất bại, và body trả về lúc đó đã được đóng.

Khi policy chủ động muốn đọc hết một body nhỏ mà không cần giữ nội dung, `io.Copy(io.Discard, resp.Body)` chuyển dữ liệu qua stream mà không tạo thêm một `[]byte` chứa toàn bộ body. Cách này vẫn đọc toàn bộ dữ liệu, nên với response lớn hoặc do bên ngoài kiểm soát, đặt giới hạn byte trước khi quyết định drain. Trong Go hiện tại, đóng body thường đã khiến Transport thử đọc phần dư bất đồng bộ tới EOF trong một giới hạn bảo thủ; tự đọc hết không phải yêu cầu chung cho mọi response.

Body đọc được một nửa rồi báo lỗi tạo thêm trạng thái không chắc chắn: server có thể đã hoàn tất thao tác và response chỉ bị cụt trên đường về. Lỗi đọc body không phải bằng chứng rằng payment bị rollback. Xem [bài về Reader, Writer và vòng đời resource](/vi/notes/go/io-readers-writers-and-resource-lifetimes/) để theo dõi ownership và giới hạn dữ liệu.

## 5. Phân loại kết quả trước khi chọn hành động

Một thao tác HTTP có thể cho client một trong ba kiểu bằng chứng:

| Điều client quan sát | Điều đã biết | Điều chưa thể kết luận |
| --- | --- | --- |
| Response 2xx đọc đủ | Server trả một kết quả thành công theo API | Các effect phụ ngoài hợp đồng API |
| Response 4xx/5xx | Server hoặc gateway trả status và có thể có error body | Status có đồng nghĩa operation chưa tạo effect hay không |
| Timeout, reset hoặc body bị cụt | Client không nhận được kết quả đầy đủ | Server có nhận, xử lý hoặc commit operation không |

Status chỉ cho biết ý nghĩa được giao thức/API gán cho response đó. Ví dụ, 503 diễn tả server tạm thời không thể xử lý request; một payment provider vẫn phải quy định có tình huống nào đã ghi nhận giao dịch trước khi trả lỗi hay không. Không suy “5xx thì chắc chưa làm” nếu hợp đồng nghiệp vụ không nói vậy.

Tạo bảng ánh xạ từ status/error sang hành động của client, dựa trên tài liệu provider. Một số lỗi cần sửa request hoặc credentials; một số cho phép chờ và thử lại; một số đòi tra cứu operation. Đây là quyết định của adapter/service, không phải việc Transport tự hiểu nghiệp vụ thanh toán.

## 6. Retry cần qua nhiều câu hỏi

Trước attempt kế tiếp, hãy lần lượt hỏi:

1. Thao tác có thể đã tới server hoặc tạo effect chưa?
2. Nếu gửi cùng operation lần nữa, server có bảo đảm nhận diện nó là cùng một operation không?
3. Client có tạo lại được request với cùng danh tính và nội dung không?
4. Attempt mới còn nằm trong ngân sách thời gian và số lần thử không?
5. Error/status cụ thể có được hợp đồng API cho phép thử lại không?

Nếu câu trả lời thứ hai hoặc thứ ba là không, request POST có khả năng tạo effect mới. Khi kết quả trước chưa rõ, tra cứu/reconcile thường an toàn hơn một lệnh mới. Nếu API xác nhận request chưa được áp dụng, có thể sửa nguyên nhân rồi gửi; bằng chứng đó phải đến từ protocol/provider, không chỉ từ việc client đã hết giờ chờ.

Retry cũng không sửa được lỗi nghiệp vụ. Một payment bị từ chối vì thẻ hết hạn không trở thành thành công khi lặp lại cùng dữ liệu. Một lỗi cấu hình endpoint không nên nhận thêm traffic chỉ vì vòng lặp có thể gọi lại.

## 7. Idempotent là ngữ nghĩa của effect dự định

RFC 9110 gọi một method là idempotent khi effect dự định trên server của nhiều request giống nhau bằng effect của một request. Theo HTTP, GET, HEAD, OPTIONS, TRACE, PUT và DELETE là các method idempotent. Idempotent không đồng nghĩa với “response giống từng byte”: lần lặp có thể trả representation hoặc status khác nhưng không tạo thêm effect dự định.

POST không được định nghĩa chung là idempotent. Tuy vậy, một API cụ thể có thể quy định một thao tác POST lặp cùng identity là cùng một operation. Khi đó độ an toàn đến từ hợp đồng và cách server thực thi nó, không đến từ việc client thêm một header bất kỳ.

RFC cũng khuyên client không tự retry request non-idempotent nếu không có cách biết operation thật sự idempotent hoặc request ban đầu chưa được áp dụng. Đây là lý do method, status và kết quả vận chuyển phải được đọc cùng ngữ nghĩa tài nguyên, thay vì dùng một danh sách lỗi mạng để quyết định retry mọi thứ.

## 8. Idempotency key cần được server thực thi

Với ví dụ này, client gắn key payment-op-17 vào cả hai attempt. Key nhận diện một ý định thu tiền, không phải một lần gửi. Retry cho cùng operation phải dùng lại key đó và cùng payload; operation mới phải có key mới.

Chỉ có header là chưa đủ. Provider cần quy định phạm vi key, thời hạn lưu, cách xử lý hai request đồng thời cùng key, hành vi khi payload khác nhau, và response nào được phát lại. Server thường phải ghi nhận key và kết quả theo cách chịu được crash/concurrency. Nếu provider không cam kết các điểm này, client không thể tự tạo “exactly once” bằng cách gửi header. Thiết kế lưu key, xử lý hai request đồng thời và phát lại kết quả ở phía API được phân tích sâu hơn trong [bài về idempotency và cập nhật đồng thời](/vi/notes/go/api-idempotency-and-concurrent-updates/).

Key nên được sinh và lưu ở tầng nghiệp vụ có thể giữ identity qua retry, không tạo mới mỗi lần gọi client. Tránh ghi key, token hoặc dữ liệu thanh toán nhạy cảm vào log; theo dõi một operation bằng ID nội bộ đã được phép log, attempt number, status/error đã lọc và thời gian còn lại.

## 9. Body phải có thể tạo lại đúng như cũ

Một lần gửi thường tiêu thụ request body. Nếu retry, không thể mặc định dùng lại reader đã đọc tới EOF. Hãy lưu payload cần gửi hoặc cung cấp factory tạo body mới từ cùng dữ liệu. Với stream quá lớn để buffer, cần một nguồn có thể mở lại hoặc không cho retry sau khi đã tiêu thụ.

http.NewRequestWithContext có thể thiết lập GetBody cho một số kiểu body thông dụng như bytes.Reader, bytes.Buffer và strings.Reader. Transport dùng GetBody khi phải phát lại body theo một số policy của nó, nhưng việc request có thể phát lại về mặt bytes không chứng minh operation an toàn về mặt nghiệp vụ.

~~~go
func newChargeRequest(
    ctx context.Context,
    endpoint string,
    key string,
    payload []byte,
) (*http.Request, error) {
    req, err := http.NewRequestWithContext(
        ctx,
        http.MethodPost,
        endpoint,
        bytes.NewReader(payload),
    )
    if err != nil {
        return nil, err
    }

    req.Header.Set("Content-Type", "application/json")
    req.Header.Set("Idempotency-Key", key)
    return req, nil
}
~~~

Caller gọi factory cho mỗi attempt để tạo Request và Body mới, nhưng vẫn truyền cùng key và payload của cùng operation. Ví dụ này chỉ thể hiện khả năng tạo lại request; provider phải thật sự hỗ trợ key thì việc gửi lại mới có thể chống trùng effect.

## 10. Retry ngầm của Go Transport có điều kiện hẹp

Theo tài liệu Go 1.27.4, Transport có thể retry khi gặp network error nếu connection đã được dùng thành công trước đó, request được coi là idempotent và request không có body hoặc có GetBody để tạo lại body. Transport coi GET, HEAD, OPTIONS, TRACE hoặc request có header Idempotency-Key/X-Idempotency-Key là idempotent cho mục đích retry nội bộ này.

Đây là tiêu chí của Go Transport, không phải kiểm tra xem payment provider có lưu key hay không. Thêm Idempotency-Key có thể khiến Transport xếp request vào nhóm có thể retry dưới các điều kiện trên, nhưng header đó không buộc server hỗ trợ idempotency. Trong ví dụ thanh toán, chỉ bật cách retry này sau khi xác minh hợp đồng provider; nếu không, cơ chế thấp hơn có thể lặp một POST mà ứng dụng tưởng rằng nó chỉ được gửi một lần.

Ngoài retry nội bộ, ứng dụng có thể chủ động gọi Do nhiều lần. Vì vậy, “một vòng lặp một lần” không luôn có nghĩa “chỉ có một lần gửi trên mạng”. Metrics và tracing nên phân biệt logical operation với số HTTP exchange; các chi tiết số lần thử phụ thuộc điều kiện Transport, redirect policy và lớp retry của ứng dụng.

## 11. Một operation cần một ngân sách tổng

Giả sử caller cho thao tác thanh toán 1,5 giây. Ngân sách đó bao gồm thời gian chờ connection, gửi request, chờ response, đọc body và cả khoảng nghỉ trước retry. Nếu mỗi attempt tự tạo timeout 1,5 giây thì hai lần thử cùng một khoảng backoff có thể kéo dài operation vượt quá thời gian caller cho phép.

Tạo context deadline ở biên operation, rồi cho từng attempt một deadline con ngắn hơn nếu cần. Deadline con không thể kéo dài deadline cha. Trước khi đợi backoff hoặc mở attempt khác, kiểm tra context tổng còn sống và còn đủ thời gian cho việc đó.

~~~text
Ngân sách operation: 1.500 ms, tính từ lúc use case bắt đầu
Mỗi attempt: tối đa 600 ms và không vượt deadline của operation
Gửi request; đọc/đóng response body trong lifetime của attempt
Kết thúc attempt: gọi cancel để giải phóng context con
Backoff: chỉ chờ nếu context operation còn hạn và policy cho retry
~~~

Ví dụ giới hạn 1,5 giây và 600 ms chỉ minh họa quan hệ giữa ngân sách tổng và từng attempt. Nó không phải cấu hình đề xuất cho mọi payment provider. Bài [time budget và retry](/vi/notes/go/timers-tickers-and-time-budgets/) giải thích cách tính thời gian chờ giữa các lần thử; bài này dùng nó để quyết định có còn đủ thời gian gửi request hay không.

## 12. Các loại timeout đặt giới hạn ở những đoạn khác nhau

Một request có thể đi qua năm pha: mở kết nối TCP, thực hiện TLS handshake nếu dùng HTTPS, gửi request, nhận response header rồi đọc response body. Timeout đúng phải khớp với pha cần giới hạn:

| Pha | Giới hạn liên quan | Ranh giới cần nhớ |
| --- | --- | --- |
| Mở TCP connection | `net.Dialer.Timeout` qua `Transport.DialContext` | Chỉ giới hạn việc dial; chờ connection đang bận trong pool cần deadline tổng |
| TLS handshake | `Transport.TLSHandshakeTimeout` | Chỉ áp dụng cho handshake TLS |
| Gửi request | Request context hoặc `Client.Timeout` | Không có field ở bảng này chỉ giới hạn riêng pha gửi |
| Chờ response header | `Transport.ResponseHeaderTimeout` | Bắt đầu sau khi toàn bộ request, kể cả body, đã được ghi; không bao gồm response body |
| Đọc response body | Request context hoặc `Client.Timeout` | `Client.Timeout` tiếp tục chạy sau khi `Do` trả về, trong lúc caller đọc body |
| Toàn bộ một lần gọi | Request context hoặc `Client.Timeout` | Bao trùm lấy connection, redirects và đọc body; `Client.Timeout` bằng zero nghĩa là không có giới hạn này |

Request context cho Transport biết toàn bộ request còn được caller cho phép sống bao lâu: từ việc lấy connection đến gửi request, nhận header và đọc response body. http.Client.Timeout giới hạn một lần gọi Client và bao gồm connection, redirects cùng việc đọc body; timer tiếp tục chạy sau khi Do trả response trong lúc caller đọc body.

Các field timeout trên Transport như TLS handshake hoặc ResponseHeaderTimeout chỉ giới hạn một pha. ResponseHeaderTimeout bắt đầu sau khi toàn bộ request đã được ghi và không bao gồm thời gian đọc response body. Một giới hạn pha không thể thay thế deadline tổng.

Hãy chọn rõ ngân sách operation và các giới hạn pha cần thiết. Nếu dùng cả Client.Timeout và request context, giá trị nào hết trước sẽ giới hạn call; cần cấu hình nhất quán để không tạo ra hai nguồn timeout bất ngờ. Zero Client.Timeout nghĩa là Client không đặt giới hạn đó; nó không phải lý do bỏ qua context deadline hoặc chính sách timeout của service.

Ví dụ cấu hình trong sách đặt `Client.Timeout` là 5 giây cho toàn lần gọi, còn timeout khi dial, TLS handshake và chờ response header mỗi loại là 1 giây. Ba giới hạn 1 giây chỉ bảo vệ các pha tương ứng; chúng không cộng thành một cam kết rằng request hoàn tất trong 3 giây. Trần tổng 5 giây vẫn bao gồm các pha, redirect và việc đọc body.

## 13. Chọn retry theo policy có trần

Một policy cần giới hạn số attempt, thời gian mỗi attempt, tổng thời gian, và trường hợp nào được lặp. Có thể dùng backoff tăng dần với jitter để nhiều client không cùng thức dậy và dồn tải lại vào server một lúc; đây là lựa chọn của hệ thống, không phải bảo đảm tự động của Go hay HTTP.

Nếu response 503 có Retry-After, RFC 9110 cho server chỉ ra thời điểm hoặc số giây cần chờ trước follow-up. Client cần parse đúng giá trị, vẫn áp dụng trần chờ và ngân sách tổng. Hint chờ không làm request non-idempotent trở nên an toàn; hãy kiểm tra operation contract trước.

| Tình huống | Hướng xử lý cần xét |
| --- | --- |
| Context operation đã bị hủy | Dừng; không mở attempt khác |
| Request sai hoặc thiếu quyền | Sửa dữ liệu/credentials theo hợp đồng; không lặp nguyên trạng vô hạn |
| 503 có Retry-After | Chỉ chờ và retry nếu operation an toàn, delay còn trong budget |
| Network error sau khi gửi POST thanh toán | Kết quả có thể chưa rõ; cùng key chỉ an toàn nếu provider cam kết |
| Response body bị cụt | Có thể cần tra cứu hoặc retry bằng cùng operation identity |
| Provider từ chối thẻ | Trả kết quả nghiệp vụ; retry không thay đổi nguyên nhân |

Bảng là cách đặt câu hỏi, không phải quy tắc phổ quát cho mọi API. Hợp đồng của provider quyết định cách phân loại status và lỗi cụ thể.

### Retry và fallback giải quyết hai việc khác nhau

Retry gửi lại operation tới cùng dependency; fallback chọn một cách khác để đáp ứng yêu cầu. Cookbook liệt kê các hướng: retry có giới hạn, chuyển sang host dự phòng đã cấu hình, tìm instance khác qua registry, nhận request bền vững vào queue rồi trả `202`, hoặc dừng và báo lỗi. Đây là các lựa chọn theo hợp đồng của từng operation, không phải một chuỗi mà service nên thử hết theo thứ tự.

Nhiều dependency tạo thêm điểm có thể lỗi. Nếu các dependency độc lập, xác suất cả operation thành công gần bằng tích xác suất thành công của từng dependency; mô hình này giúp thấy vì sao fan-out làm giảm độ tin cậy đầu-cuối. Sự cố thực tế thường có nguyên nhân chung, nên không thể mặc định các lỗi độc lập hoặc luôn suy ra một đường cong “tăng theo hàm mũ”. Hãy xác định dependency quan trọng và failure mode thay vì chỉ đếm số service.

Đổi host không tự tạo ra một bản thay thế tương đương. Với thao tác đọc, cache hoặc replica dự phòng chỉ phù hợp khi consumer chấp nhận độ cũ và API có cách nói rõ freshness. Với thao tác ghi, chỉ chuyển sang host khác nếu nó dùng cùng nguồn dữ liệu có thẩm quyền và thực thi cùng identity/idempotency contract; nếu không, hai host có thể nhận hai lần ghi rồi phân kỳ. Discovery chỉ tìm endpoint, không chứng minh endpoint giữ cùng state hay hỗ trợ cùng capability.

Dynamic fallback dùng registry để tìm instance thay thế, thay vì đổi sang một host cố định trong cấu hình. [Bài service discovery](/vi/notes/system-design/service-discovery-proxies-and-sidecars/) giải thích ai cập nhật registry và vì sao endpoint được tìm thấy vẫn có thể đã cũ hoặc không tương thích.

Queue cũng đổi hợp đồng: chỉ trả `202 Accepted` sau khi đã nhận yêu cầu theo điều kiện bền vững đã công bố, kèm resource theo dõi hoặc cách tiếp tục. Nếu operation đã tạo side effect ở service khác, phải quyết định giữ workflow chờ dependency, dừng phần chưa chạy hay thực hiện compensation; caller không nên hiểu `202` là kết quả cuối. Phần phối hợp nhiều bước nằm trong [bài workflow, progress và compensation](/vi/notes/go/api-hypermedia-workflows-and-progress/).

Recipe 5.16 nhấn mạnh rằng retry và fallback tĩnh/động thường có thể được giấu bên trong API đang xử lý request. Queue khác ở chỗ caller nhìn thấy operation chưa hoàn tất và cần biết cách theo dõi nó. Nếu các bước trước đã tạo side effect — chẳng hạn đã giữ tồn kho nhưng chưa đặt được giao hàng — workflow phải định nghĩa có chờ, hủy phần còn lại hay chạy hành động bù. Compensation là một operation mới có thể thất bại; nó không biến nhiều service thành một transaction nguyên tử. Hãy công bố trạng thái và cách tiếp tục thay vì để caller đoán.

Sách cũng khuyên không tự lặp request có method không idempotent như POST/PATCH. Đọc lời khuyên này cùng hợp đồng cụ thể: method idempotent theo HTTP là điểm khởi đầu, còn một operation POST chỉ retry an toàn khi API/provider thực thi identity chống trùng lặp; PATCH cũng không tự động idempotent. Tên method hay header không thay thế việc xác nhận contract phía upstream.

Giữ retry/fallback policy trong service đang sở hữu operation; một “dịch vụ mitigation” ở ngoài có thể trở thành dependency hỏng tiếp theo. Backoff, jitter, attempt cap, deadline tổng và quy tắc ngừng gọi khi upstream quá tải giới hạn việc nhiều caller cùng khuếch đại sự cố. Recipe 5.16 nêu 408 và một số 5xx như ứng viên để xem xét, nhưng status code tự nó không chứng minh request chưa tạo effect hoặc có thể đổi sang host khác. Hãy theo contract, idempotency, trạng thái dữ liệu và khả năng phục hồi cụ thể của provider.

Recipe 5.16 chủ động bỏ qua Circuit Breaker vì phạm vi sách tập trung vào M2M. Đó là giới hạn phạm vi, không phải kết luận pattern này không cần thiết. Xem [Circuit Breaker, bulkhead và fallback](/vi/notes/system-design/circuit-breakers-bulkheads-and-fallbacks/) khi cần ngăn caller liên tục gọi một dependency đang lỗi.

## 14. Đặt dữ liệu cho trace thanh toán

Giả sử operation payment-op-17 thu 120.000 đồng cho ORD-17. Ứng dụng cho tổng cộng 1.500 ms; mỗi attempt được phép chạy tối đa 600 ms; chính sách chỉ cho tối đa hai attempt. Provider cam kết key duy nhất trong phạm vi merchant, lưu kết quả trong 24 giờ và phát lại kết quả của request đầu tiên khi key cùng payload được gửi lại.

Ta giả định payload byte-for-byte không đổi, endpoint không chuyển request sang một provider khác, key không hết hạn trong trace, và provider thực hiện lưu key cùng effect theo hợp đồng của họ. Đây là điều kiện để ví dụ có kết quả; nếu thiếu một điều kiện, cần đổi cách suy luận.

| Mốc | Thời gian đã dùng | Sự kiện |
| --- | ---: | --- |
| Bắt đầu | 0 ms | Tạo operation và key payment-op-17 |
| Attempt 1 | tối đa 600 ms | Gửi POST với key và payload cố định |
| Backoff | 100 ms minh họa | Chỉ chờ nếu context tổng còn hạn |
| Attempt 2 | tối đa 600 ms | Tạo request/body mới nhưng giữ cùng key và payload |
| Kết thúc | trước 1.500 ms | Có kết quả hoặc trả trạng thái chưa xác định để reconciliation |

Mốc 100 ms cũng chỉ để theo dõi phép cộng. Nếu attempt đầu tốn đủ 600 ms, cộng 100 ms và attempt hai đủ 600 ms thì hết 1.300 ms, vẫn nằm trong tổng 1.500 ms; phần dư không được hiểu là quyền gửi attempt thứ ba vì chính sách đã đặt trần hai lần.

## 15. Attempt đầu có thể tạo effect dù client báo lỗi

Client gửi body. Provider nhận yêu cầu, xác thực key, tạo khoản thu và lưu kết quả theo hợp đồng. Trên đường trả response, kết nối bị ngắt. Client.Do trả lỗi network hoặc deadline; không có response status để client kiểm tra.

Ở phía client, ta biết attempt không cung cấp một response hoàn chỉnh. Ta không biết provider chưa nhận, đã nhận nhưng chưa chạy, hay đã tạo khoản thu rồi. Vì vậy trạng thái operation trong ứng dụng là “chưa xác định”, không phải “thất bại chắc chắn”.

Điểm này phân biệt timeout với rollback. Context hủy công việc chờ ở phía client và truyền tín hiệu hủy tới transport; nó không thể xóa một effect mà server đã hoàn thành. Tương tự, việc ứng dụng đóng request body hay connection không phải lệnh undo cho provider.

## 16. Attempt thứ hai chỉ lặp operation nếu giữ identity

Nếu policy cho retry và deadline còn đủ, ứng dụng tạo Request mới với cùng key và cùng body. Không dùng reader đã tiêu thụ, không sinh key mới. Provider tìm key đã lưu và trả lại kết quả payment-op-17 thay vì tạo khoản thu thứ hai.

Ứng dụng đọc và đóng response body, kiểm tra status theo hợp đồng, rồi cập nhật trạng thái order dựa trên kết quả đã nhận. Tổng số request gửi có thể lớn hơn một, nhưng số effect nghiệp vụ vẫn là một theo cam kết provider trong các giả định vừa nêu.

Nếu response thứ hai cũng mất, operation lại ở trạng thái chưa rõ đối với client. Cùng key giúp một lần gửi thêm có thể an toàn trong thời hạn hợp đồng, nhưng không cho phép retry không giới hạn. Hãy dừng theo policy, lưu identity và dùng endpoint tra cứu/reconciliation của provider.

## 17. Đổi một điều kiện: provider không thực thi key

Giữ nguyên client, timeout, payload và hai lần gửi, nhưng provider bỏ qua Idempotency-Key. Attempt đầu tạo khoản thu; response bị mất. Attempt hai được xem như POST mới và tạo khoản thu thứ hai.

Header giống nhau không ngăn được duplicate nếu server không diễn giải và lưu nó. Đây là lý do không thể tuyên bố retry an toàn chỉ bằng cách thêm header hoặc dựa trên HTTP method. Khi provider không hỗ trợ key, một lệnh POST có outcome chưa rõ cần được đối soát trước khi tạo operation thu mới.

Cũng đổi payload nhưng giữ key: nhiều provider sẽ từ chối vì cùng identity gắn với request khác; một số có thể có hành vi khác. Client phải theo hợp đồng về fingerprint/conflict, không giả định provider chọn payload mới hay phát lại cũ theo cùng một cách.

## 18. Redirect và thông tin xác thực cũng là một lần gửi khác

Client có thể tự theo redirect. Với 301/302/303, Go Client có thể chuyển request tiếp theo thành GET/HEAD không body; với 307/308, method/body được giữ lại nếu có GetBody. Vì vậy, endpoint thanh toán không nên vô tình dựa vào redirect như thể đó chỉ là đổi địa chỉ không ảnh hưởng semantics.

Redirect sang host khác còn ảnh hưởng nơi credential/header được gửi. Go có policy mặc định cho sensitive headers, nhưng endpoint payment vẫn nên xác định rõ host tin cậy và redirect behavior. Nếu provider yêu cầu redirect, kiểm tra URL đích, method, body, key và auth theo hợp đồng thay vì theo URL mới một cách mù quáng.

## 19. Tự kiểm tra: timeout sau khi gửi có cho phép tạo key mới không?

Một request thu tiền đã gửi body. Client chờ hết deadline rồi không nhận response. Bạn biết payload đã rời process nhưng chưa biết server đã xử lý. Hệ thống đang cân nhắc retry với một key ngẫu nhiên mới để “thử lại cho chắc”.

Không nên tạo key mới. Key mới biến attempt thứ hai thành một operation mới, nên provider có thể tạo thêm effect. Nếu provider hỗ trợ idempotency, hãy retry cùng key và cùng payload trong giới hạn hợp đồng. Nếu không, tra cứu hoặc reconciliation trước khi quyết định có tạo operation khác. Kết quả timeout chỉ mô tả góc nhìn của caller.

## 20. Tách policy ứng dụng khỏi cơ chế HTTP

Client/Transport biết cách trao đổi HTTP, tái sử dụng connection và áp dụng context. Adapter biết cấu trúc request/response của provider. Use case biết operation nào đang được thực hiện và key nào gắn với nó. Giữ những quyết định đó ở đúng nơi để một Do lỗi không bị biến thành lệnh retry mọi payment.

Có thể theo dõi một operation bằng operation ID, số attempt, thời gian còn lại, status hoặc loại lỗi đã được lọc, và quyết định retry/reconcile. Đừng ghi body thanh toán, access token hay key nhạy cảm chỉ để tìm một request trong log. Khi đo latency, tách thời gian operation tổng khỏi thời gian từng HTTP exchange; nếu không, retry có thể bị giấu trong một con số duy nhất.

Bài này tập trung vào HTTP client outbound. Chính sách timeout của server inbound nằm ở [bài về HTTP server và request lifecycle](/vi/notes/go/http-server-routing-and-middleware/). Ranh giới nghiệp vụ và transaction nội bộ nằm ở [bài về use case và transaction](/vi/notes/go/service-usecases-transactions-and-repositories/).

## Tài liệu đối chiếu

- [Go net/http package, Go 1.27.4: Client, Transport, Request và Response](https://pkg.go.dev/net/http@go1.27.4)
- [Go net package, Go 1.27.4: Dialer](https://pkg.go.dev/net@go1.27.4#Dialer): thời hạn mở kết nối TCP khi Transport dùng dialer này.
- [Go io package, Go 1.27.4: Copy và Discard](https://pkg.go.dev/io@go1.27.4#Copy): sao chép theo stream mà không cần giữ toàn bộ nội dung trong `[]byte`.
- [Go context package, Go 1.27.4](https://pkg.go.dev/context@go1.27.4)
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Chương 10: #79.1 “HTTP body”, #81.1 về timeout và connection pooling (PDF pp.270–278). Hành vi đóng body, ranh giới timeout và mặc định pool được đối chiếu với tài liệu Go 1.27.4.
- [RFC 9110 §9.2.2: Idempotent Methods](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.2)
- [RFC 9110 §10.2.3: Retry-After](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3)
- Mike Amundsen, *RESTful Web API Patterns and Practices Cookbook*, Ch. 5, Recipe 5.16: R0251 covers the failure model and fallback choices on PDF pp.256–258; R0259 reads pp.259–261 on static/dynamic fallback, queued replay, retry eligibility, caller coordination, and workflow compensation. Retry limits and outcome safety route here.
- *The Design of Web APIs, Second Edition*, Chapter 13 summary, PDF p.365: establish HTTP compression and persistent connection reuse before adding API-specific efficiency mechanisms.
- [RFC 9112 — HTTP/1.1](https://www.rfc-editor.org/rfc/rfc9112.html) and [RFC 9113 — HTTP/2](https://www.rfc-editor.org/rfc/rfc9113.html): protocol-level connection and message behavior; compression and reuse do not remove application query or response-shape costs.
- [Bài về time budget và retry](/vi/notes/go/timers-tickers-and-time-budgets/)
- [Bài về Reader, Writer và resource lifetime](/vi/notes/go/io-readers-writers-and-resource-lifetimes/)


---
title: "Webhook: xác thực chữ ký, retry và chống xử lý trùng"
category: "Go"
tags: ["golang", "api", "webhook", "security", "idempotency"]
description: "Theo một webhook thanh toán từ payload thô tới ghi nhận bền vững; phân biệt chữ ký, replay, retry, delivery ID và tác động nghiệp vụ."
updated: 2026-11-06
translationKey: "go/api-webhook-delivery-signatures-and-replay"
---

Cửa hàng ghi đơn `ord-482` đã thanh toán sau khi nhận sự kiện từ nhà cung cấp. Backend commit giao dịch, nhưng phản hồi HTTP trên đường về bị mất. Nhà cung cấp không biết ứng dụng đã xử lý đến đâu nên gửi lại webhook. Nếu endpoint thực hiện lại thao tác mỗi lần nhận request, cùng một sự kiện có thể tạo hai lần giao hàng.

Chữ ký hợp lệ không giải quyết tình huống đó. Chữ ký giúp kiểm tra payload có khớp với dữ liệu được ký bằng bí mật ta tin cậy hay không. Nó không cho biết event đã được xử lý chưa, request có cũ không, hay provider có giao lại không. Ta sẽ theo ba lớp — xác minh, nhận delivery và áp dụng tác động — bằng cùng một sự kiện.

Bài [Webhook là một lựa chọn tương tác do provider khởi tạo](/vi/notes/go/api-rest-rpc-graphql-webhooks-and-websockets/) giải thích hướng gọi. Bài này đi sâu vào xác minh, replay, retry và xử lý trùng. Với URL fetch và payload mỏng, xem [giới hạn dữ liệu đầu vào và SSRF](/vi/notes/go/api-validation-security-and-resource-budgets/).

## 1. Một event có thể tạo ra nhiều delivery

Một **event** là điều đã xảy ra trong hệ thống nguồn, như khoản thanh toán `pay-77` thành công. Một **delivery** là một lần hệ thống nguồn thử gửi event tới endpoint. Retry là delivery khác cho cùng event; lần redelivery do người vận hành yêu cầu cũng có thể gửi lại cùng identity.

Phân biệt hai khái niệm này giúp chọn khóa chống trùng. Nếu provider giao lại cùng event, ta muốn chỉ có một lần ghi nhận nghiệp vụ. Nhưng hai event khác nhau về cùng một khoản thanh toán có thể là hai thay đổi thật; không thể mặc định cùng `object_id` là trùng.

## 2. Mỗi lớp chứng minh một điều khác

Khi nhận `POST /webhooks/payments`, backend có thể kiểm tra:

| Lớp | Câu hỏi được trả lời | Điều chưa được chứng minh |
| --- | --- | --- |
| TLS server | Kết nối tới đúng hostname có chứng thư hợp lệ không? | Payload đúng hay event đã xử lý chưa |
| Chữ ký/HMAC | Request có khớp dữ liệu ký và secret tương ứng không? | Không có retry/replay; chỉ một máy nắm secret |
| Timestamp hoặc nonce theo protocol | Bản ký còn trong cửa sổ thời gian, hoặc nonce đã được dùng chưa? | Request chưa được xử lý nếu identity chưa lưu |
| Delivery/event ID bền vững | Identity này đã được tiếp nhận chưa? | Side effect bên ngoài chắc chắn hoàn tất |
| Rule nghiệp vụ | State hiện tại cho phép thay đổi này không? | Provider sẽ không gửi event cũ hơn |

Các lớp bổ sung cho nhau. Không dùng một lớp làm bằng chứng thay cho lớp khác.

## 3. Xác minh đúng bytes trước khi tin JSON

Giả sử provider ký chính xác payload bytes:

~~~text
{"id":"evt-77","amount":420000,"currency":"VND"}
~~~

Ta parse rồi serialize lại thành:

~~~text
{"amount":420000,"currency":"VND","id":"evt-77"}
~~~

JSON parser xem hai nội dung tương đương, nhưng bytes khác vì thứ tự field đổi. Whitespace, newline, encoding hoặc chuẩn hóa cũng có thể làm khác bytes. Vì vậy cần xác minh đúng raw body theo quy ước provider trước khi parse hay biến đổi nội dung.

Middleware parse rồi tạo lại body, giải nén hoặc normalize request có thể làm signature sai. Nếu có reverse proxy, cần biết nó có thay body không. Giữ raw bytes trong giới hạn kích thước, xác minh trước, sau đó mới decode JSON thành dữ liệu handler/use case dùng.

## 4. HMAC là MAC dùng secret chung, không phải mã hóa

HMAC dùng secret và hàm băm để tạo mã xác thực thông điệp (MAC). Sender và receiver cùng tính HMAC trên dữ liệu đã thỏa thuận; receiver so kết quả mới với chữ ký nhận được. Trong ví dụ GitHub, `X-Hub-Signature-256` chứa HMAC-SHA256 của payload, bắt đầu bằng `sha256=`.

HMAC không giấu body. Nếu TLS kết thúc ở một thành phần trung gian, thành phần đó vẫn có thể đọc nội dung. HMAC cũng không chứng minh chỉ một máy đã ký: mọi service giữ cùng secret đều có thể tạo chữ ký hợp lệ. Nó cho biết một bên nắm bí mật dùng chung đã tạo MAC phù hợp với bytes, trong phạm vi secret và protocol.

Không tự đặt tên header hoặc thứ tự nối chuỗi rồi cho rằng provider dùng giống nhau. Dùng SDK chính thức nếu có. Nếu tự xác minh định dạng đã công bố, phải theo đúng thuật toán, cách mã hóa, bytes được ký, timestamp, nhiều chữ ký lúc xoay khóa và cách so sánh.

**Verification token tĩnh** là khái niệm khác. Provider có thể yêu cầu token để xác minh endpoint lúc cấu hình, hoặc quy định một giá trị dùng chung trong request. So khớp giá trị tĩnh chỉ chứng minh bên gửi biết shared secret; nó không tự gắn chữ ký với từng body và không tạo freshness. Nếu token bị lộ, người khác có thể gửi lại nó. Đừng đặt token trong URL/query vì URL dễ xuất hiện trong access log và telemetry; dùng đúng header hoặc bước challenge mà provider quy định. Chữ ký trên raw body bảo vệ một thuộc tính khác: nó ràng buộc dữ liệu request với MAC đã tính.

Trong ví dụ Slack của *Designing Web APIs* (ấn bản đầu, 2018), mỗi ứng dụng có verification token riêng và so token nhận được với giá trị đã lưu. Sách gọi đây là token gửi “plain text”; điểm cần hiểu là request mang một giá trị bí mật tĩnh có thể dùng lại, chứ không phải MAC được tính riêng trên từng body. HTTPS vẫn mã hóa dữ liệu trên đường truyền, nhưng không bảo vệ token khỏi log, endpoint bị chiếm hoặc người đã lấy được token. Vì vậy, token tĩnh vẫn có thể bị phát lại; nếu lộ, cần thay hoặc thu hồi theo cơ chế của provider.

## 5. So sánh chữ ký bằng phép dành cho MAC

Nếu so byte rồi dừng ở byte đầu tiên khác nhau, thời gian chạy có thể tiết lộ độ dài tiền tố trùng trong một số môi trường. Tín hiệu này thường khó đo qua mạng, nhưng MAC là dữ liệu xác thực; hãy dùng phép so sánh dành cho MAC thay vì tự viết vòng lặp hoặc dùng `==`.

Ví dụ sau chỉ mô tả định dạng HMAC-SHA256 của GitHub, không phải validator chung cho Stripe hay mọi webhook:

~~~go
func verifyGitHubSignature(body []byte, header string, secret []byte) bool {
    const prefix = "sha256="

    if len(secret) == 0 || !strings.HasPrefix(header, prefix) {
        return false
    }

    got, err := hex.DecodeString(strings.TrimPrefix(header, prefix))
    if err != nil || len(got) != sha256.Size {
        return false
    }

    mac := hmac.New(sha256.New, secret)
    _, _ = mac.Write(body)
    return hmac.Equal(got, mac.Sum(nil))
}
~~~

`hmac.Equal` so sánh MAC mà không làm lộ vị trí byte khác nhau. SHA-256 có độ dài đã biết nên loại header sai độ dài trước bước so sánh không tiết lộ secret. Handler thật còn cần giới hạn body, chọn secret theo endpoint/môi trường và tuân theo lỗi trong hợp đồng provider. Không log secret, chữ ký đầy đủ hoặc payload nhạy cảm.

## 6. Timestamp hẹp replay window, nhưng không tạo idempotency

Một số protocol ký timestamp cùng body. Trong ví dụ 3-4, header `Stripe-Signature` có timestamp `t` cùng các trường chữ ký như `v1` và `v0`; đây là định dạng riêng của Stripe, không phải cú pháp webhook chung. Thư viện Stripe kiểm tra timestamp theo tolerance window. Request cũ có thể bị từ chối khi vượt cửa sổ cấu hình. Server cần đồng hồ được đồng bộ và không nên âm thầm tắt kiểm tra freshness trên đường nhận trực tuyến.

Nhưng request bị chụp vẫn có thể gửi nhiều lần trong cửa sổ đó. Nếu signature và timestamp đều hợp lệ, từng lần xác minh độc lập vẫn có thể thành công. Freshness loại request đủ cũ; lưu delivery identity mới ngăn xử lý lại cùng delivery.

**Nonce** hữu ích khi protocol thực sự cấp nonce, ký nó và yêu cầu chỉ nhận một lần. Server phải lưu nonce đã dùng đủ lâu. Nếu không có nơi lưu và kiểm tra, từ “nonce” chỉ là chuỗi ngẫu nhiên trong payload. Webhook bất đồng bộ thường dựa vào delivery/event ID do provider cấp; đừng tự thêm header nonce rồi mong sender tuân theo.

## 7. Xoay secret cần giai đoạn chồng lấp

Đổi secret đồng thời ở sender và receiver có thể làm rơi request đang trên đường. Cách chuyển an toàn thường là cài secret mới vào receiver, tạm chấp nhận cả cũ và mới theo quy trình provider, yêu cầu provider dùng secret mới, theo dõi secret nào xác minh thành công rồi bỏ secret cũ sau cửa sổ chuyển tiếp.

Chi tiết tùy provider. Stripe cho phép roll secret với giai đoạn hai secret cùng hoạt động; GitHub có quy trình đổi secret riêng. Secret trong ứng dụng nên tách theo endpoint, môi trường test/live và tenant/account khi cần. Request không được tự chọn secret; server quyết định tập secret hợp lệ. Không đưa secret vào source, URL, log, metric label hay lỗi gửi caller.

## 8. TLS, mTLS và IP allowlist bảo vệ ranh giới khác nhau

HTTPS bảo vệ transport và giúp sender xác minh endpoint. HMAC ký payload theo protocol webhook. **mTLS** bổ sung xác thực chứng thư client ở lớp kết nối; nó không ký từng payload và không thay dedup. Cách này phù hợp với một số tích hợp B2B cần xác thực hai đầu, nhưng đòi hỏi quy trình cấp, gia hạn, phân phối trust chain và thu hồi chứng thư. Nếu load balancer kết thúc TLS, backend chỉ tin header chứng thư chuyển tiếp khi proxy nằm trong trust boundary, xóa header giả từ client ngoài và tự đặt header đáng tin.

IP allowlist có thể giảm request giả nhưng danh sách địa chỉ provider có thể thay đổi và không thay chữ ký. Dùng như lớp phòng thủ bổ sung nếu duy trì được. Vẫn xác minh chữ ký khi IP nằm trong allowlist; `User-Agent` hay tên event không phải bằng chứng nguồn gốc.

## 9. Delivery ID khác event ID

Provider có thể gửi delivery ID cho một lần giao, event ID cho một event và object ID cho đối tượng nghiệp vụ. Mỗi ID có phạm vi khác nhau. GitHub ghi rõ `X-GitHub-Delivery` giữ nguyên khi redelivery. Stripe khuyến nghị lưu event ID để bỏ qua event nhận lại; một số trường hợp có hai Event object riêng cùng trỏ tới một object và event type.

CloudEvents định nghĩa cặp `source` + `id` là identity event trong phạm vi producer. Producer đảm bảo cặp này duy nhất cho các event khác nhau; consumer có thể xem cặp giống nhau là duplicate. Đây là hợp đồng CloudEvents, không tự áp dụng cho provider không dùng CloudEvents.

Chọn khóa theo identity và phạm vi thật, ví dụ `(provider, account, endpoint, delivery_id)` hoặc `(provider, account, event_id)`. Không dùng hash body làm identity chung: hai event hợp lệ có thể có body giống nhau, còn cùng event có thể được serialize khác khi provider đổi format.

## 10. Để database phân xử trùng lặp đồng thời

Giả sử hai delivery giống nhau tới cùng lúc. Mỗi request chạy `SELECT`, thấy chưa có hàng, rồi cả hai cùng update payment. Một lần đọc riêng không khóa cả luồng. Database phải áp đặt tính duy nhất ở bước ghi, chẳng hạn unique key trên provider/account/event ID.

Transaction tiếp nhận có thể chèn một hàng inbox trạng thái `accepted`. Request thắng unique constraint mới tạo việc xử lý; request trùng biết identity đã có và không tạo tác động thứ hai. Khi có race, ràng buộc duy nhất là điểm phân xử; code không dựa vào “thường chỉ có một request”.

Inbox có thể giữ identity, event type, thời điểm nhận, state, số lần thử và dữ liệu khôi phục. Chỉ lưu raw body khi có lý do vận hành/pháp lý cùng chính sách mã hóa, retention và quyền truy cập; payload có thể có dữ liệu cá nhân. Không lưu secret/chữ ký như thể chúng là khóa nghiệp vụ.

## 11. ACK là nhận trách nhiệm lưu, không phải hoàn tất nghiệp vụ

Khi handler trả `2xx`, provider thường hiểu delivery đã được chấp nhận. Nếu trả `2xx` trước khi body/inbox được ghi bền vững, process có thể crash và event biến mất: sender nghĩ đã giao xong nhưng receiver không còn bản để xử lý.

Nếu inbox commit thành công nhưng response bị mất, sender có thể retry. Request sau thấy unique key đã tồn tại, ACK lại mà không chạy side effect lần hai. Nếu provider cho phép xử lý bất đồng bộ, ACK nên nằm sau durable acceptance và trước việc dài.

Nếu DB/queue lỗi, chưa lưu bền vững được thì trả lỗi tạm thời theo policy provider để yêu cầu retry. Nhưng cần đọc policy: có dịch vụ không tự retry, cần redelivery thủ công hoặc vận hành riêng. Cùng một status HTTP không mang cùng hậu quả ở mọi provider.

## 12. Timeout khiến kết quả sender chưa biết

Theo timeline:

1. Provider gửi delivery `evt-77`.
2. Backend xác minh chữ ký, chèn inbox và commit.
3. Worker đánh dấu đơn `ord-482` đã thanh toán.
4. Backend gửi `204`; kết nối rớt trước khi provider nhận response.
5. Provider không biết bước 2–4 thành công chưa nên gửi lại.
6. Receiver thấy unique key `evt-77` đã tồn tại, không tạo job thứ hai và trả `2xx`.

Timeout ở bước 4 không chứng minh transaction receiver rollback; nó chỉ nói sender không nhận xác nhận. Đây là cùng ranh giới “kết quả chưa biết” trong [request và retry API](/vi/notes/go/api-errors-and-problem-details/): client cần identity ổn định, server cần xử lý idempotent.

Nếu gọi `markPaid(orderID)` trước khi lưu event ID, bước 5 có thể lặp side effect. Nếu ghi “processed” trước side effect rồi process crash, event bị coi xong dù đơn chưa đổi. Phải phối hợp inbox với transaction nghiệp vụ hoặc cơ chế khôi phục.

## 13. Retry là hợp đồng riêng của provider

Không suy ra “mọi webhook retry exponential backoff” hay “mọi 4xx sẽ dừng”. Stripe hiện mô tả retry tự động tới ba ngày ở live mode; sandbox và redelivery thủ công có thời hạn riêng. GitHub khuyến nghị trả `2xx` trong 10 giây và yêu cầu chủ động redeliver delivery bị lỡ; tài liệu nói delivery lỗi không tự redeliver. Đây là policy sản phẩm có thể đổi.

Backend cần ghi rõ status nào là ACK, lịch retry, redelivery thủ công, endpoint bị vô hiệu, thời gian lưu event và cách phát hiện delivery pending. Đọc lại policy khi đổi provider hoặc môi trường. Không lấy lịch Stripe làm giả định cho GitHub hoặc ngược lại.

## 14. Phản hồi nhanh bằng xử lý bất đồng bộ

Xử lý webhook có thể kéo theo truy vấn DB, gọi fulfillment, gửi email và cập nhật báo cáo. Nếu làm hết trước response, endpoint dễ quá hạn; retry có thể tới trong lúc request đầu còn chạy.

Một luồng thường gặp: đọc body có giới hạn → xác minh → parse envelope tối thiểu → ghi inbox/outbox bền vững → ACK → worker xử lý. Worker retry công việc nội bộ theo policy riêng. Nhưng queue trong RAM không phải durable acceptance: process crash sẽ mất job. Dùng DB/outbox hoặc broker có persistence, và chỉ rõ commit nào bảo đảm công việc còn sau restart.

## 15. Inbox không bảo đảm side effect ngoài “exactly once”

Nếu payment update và đánh dấu event processed nằm trong cùng transaction, chúng có thể commit/rollback cùng nhau trong phạm vi database đó. Nhưng gọi dịch vụ fulfillment không nằm trong transaction ấy. Process có thể giao hàng thành công rồi crash trước khi ghi `processed`.

Có thể giảm rủi ro bằng cách:

- Gửi cùng business idempotency key tới API downstream nếu nó hỗ trợ.
- Ghi ý định outbox cùng transaction update nội bộ, rồi worker chuyển tiếp.
- Dùng state machine `accepted → processing → completed/failed`, lease hoặc recovery job.
- Đối soát trạng thái có thẩm quyền nếu chưa biết side effect ngoài đã xảy ra chưa.

Không đánh dấu `processed` trước side effect, cũng không nghĩ đánh dấu sau đã đóng cửa sổ crash. “Exactly once” phải nói rõ phạm vi và thành phần bảo đảm; qua HTTP, DB và dịch vụ ngoài, thường phải kết hợp retry, idempotency và reconciliation.

## 16. Event có thể đến sai thứ tự

Giả sử provider gửi `payment.succeeded` rồi `payment.refunded`. Nếu refund đến trước do mạng hoặc worker chạy song song, handler ngây thơ có thể đặt state `paid` sau khi tiền đã hoàn.

Timestamp `created` có thể không đủ để sắp thứ tự: event khác nhau có thể cùng độ phân giải thời gian, semantics tùy provider, event cũ có thể redeliver trễ. Nếu contract có sequence/version trên aggregate, dùng nó để từ chối update cũ. Nếu không, dùng transition nghiệp vụ hợp lệ hoặc truy vấn trạng thái hiện tại từ API provider qua URL/API base đáng tin.

Đừng bỏ event chỉ vì timestamp cũ nếu cần giữ fact cho audit; có thể lưu nhưng không cho state quay lùi. Event history và current-state projection là hai việc khác nhau.

## 17. Payload mỏng giảm dữ liệu; URL lạ có thể tạo SSRF

Webhook có thể chỉ báo “resource `pay-77` đổi”, rồi receiver đọc chi tiết qua API có xác thực. Payload mỏng giảm dữ liệu nhạy cảm gửi qua callback nhưng thêm request, và không tự xác minh chữ ký hay chống replay.

Sách minh họa cách này bằng Gmail: thông báo mang địa chỉ mailbox cùng `historyId`, rồi client gọi `history.list` để lấy các thay đổi. Trong tài liệu Gmail API hiện nay, thông báo push đi qua Cloud Pub/Sub; trường `message.data` là JSON mã hóa base64url chứa `emailAddress` và `historyId`. Đây là con trỏ để đồng bộ, không phải toàn bộ nội dung email. Ứng dụng vẫn phải xác thực đường nhận Pub/Sub, gọi Gmail bằng OAuth phù hợp, lưu cursor sau khi xử lý và có đường đồng bộ dự phòng: thông báo có thể trễ hoặc rơi, còn `startHistoryId` hết hạn có thể buộc client full sync.

Nếu payload mang URL để truy vấn, server gọi URL bất kỳ có thể bị hướng tới `127.0.0.1`, private network, IPv6 link-local, cloud metadata hoặc endpoint nội bộ. Chữ ký hợp lệ chỉ chứng minh provider ký payload; nó không làm URL an toàn để fetch, nhất là khi upstream có thể phát nội dung do người dùng kiểm soát.

Ưu tiên nhận resource ID rồi dựng URL từ API base cố định của provider. Nếu bắt buộc nhận URL: allowlist scheme/host; kiểm tra IPv4/IPv6 sau DNS resolve; đảm bảo client nối tới IP đã kiểm tra để tránh DNS rebinding; tắt redirect hoặc áp policy lại mỗi lần redirect; chặn private/link-local/loopback/metadata; giới hạn timeout, body và egress; không chuyển cookie/API credential sang host khác. Xem [bài SSRF](/vi/notes/go/api-validation-security-and-resource-budgets/).

## 18. Giới hạn body và chỉ xử lý event đã hỗ trợ

Chữ ký hợp lệ không làm body nhỏ hay đúng schema. Endpoint cần byte limit trước khi đọc body vào RAM, request time limit, chỉ đăng ký event cần dùng, parse schema phù hợp và kiểm tra event type/action trước khi gọi use case.

Field JSON mới không nhất thiết là lỗi bảo mật; provider có thể mở rộng schema. Nhưng code không nên mặc định “xử lý” event lạ. Với event đã xác minh nhưng chưa hỗ trợ, có thể lưu/quarantine rồi ACK để tránh retry vô hạn nếu policy cho phép. JSON sai, thiếu/sai chữ ký hoặc envelope không nhận diện được thì fail closed và log an toàn. Status phụ thuộc provider: nơi retry `4xx`, nơi khác bỏ qua.

## 19. Ranh giới trong handler Go và service

Handler chịu trách nhiệm HTTP method, giới hạn raw body, xác minh chữ ký provider, decode envelope và chuyển delivery đã xác minh cho use case. Use case/service giữ rule state, unique key, update payment và phối hợp repository/outbox. Struct `VerifiedDelivery` chỉ mang dữ liệu; nó không tự quyết định state transition.

Đây là khung thứ tự, không phải adapter cho mọi provider. `verifyGitHubSignature` ở mục 5 minh họa HMAC GitHub; với Stripe nên dùng thư viện Stripe Go chính thức vì header, timestamp, tolerance và nhiều chữ ký khi roll secret thuộc protocol riêng. Đọc body có giới hạn trước verifier:

~~~go
r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
raw, err := io.ReadAll(r.Body)
if err != nil {
    var tooLarge *http.MaxBytesError
    if errors.As(err, &tooLarge) {
        http.Error(w, "payload too large", http.StatusRequestEntityTooLarge)
        return
    }
    http.Error(w, "cannot read payload", http.StatusBadRequest)
    return
}

if !verifyGitHubSignature(raw, r.Header.Get("X-Hub-Signature-256"), secret) {
    http.Error(w, "invalid signature", http.StatusBadRequest)
    return
}

var event ProviderEvent
if err := json.Unmarshal(raw, &event); err != nil {
    http.Error(w, "invalid event", http.StatusBadRequest)
    return
}

delivery := VerifiedDelivery{
    Provider:   "github",
    DeliveryID: r.Header.Get("X-GitHub-Delivery"),
    EventType:  r.Header.Get("X-GitHub-Event"),
    EventID:    event.ID,
    RawBody:    raw,
}
if err := receiver.Accept(r.Context(), delivery); err != nil {
    http.Error(w, "temporarily unavailable", http.StatusServiceUnavailable)
    return
}
w.WriteHeader(http.StatusNoContent)
~~~

Ví dụ rút gọn để thấy thứ tự; cần import `errors` để phân biệt `*http.MaxBytesError` với lỗi đọc body khác. Hệ thống thật cần kiểm header identity thiếu/sai, map body quá cỡ thành `413`, tách secret theo endpoint/môi trường, chỉ lưu raw body khi cần và để `Accept` tạo inbox bằng unique constraint. Nếu chưa lưu bền vững mà `Accept` lỗi, trả lỗi tạm thời theo policy provider. Nếu delivery đã có, `Accept` báo duplicate để handler ACK mà không lặp side effect.

## 20. Theo hết ví dụ đơn hàng

Giả sử cửa hàng nhận event `evt-77`, delivery ID `del-913`, account `merchant-4`, báo `pay-77` thành công. Invariant: mỗi event identity đã lưu tạo tối đa một transition thanh toán nội bộ; event sai thứ tự không đẩy state từ `refunded` về `paid`.

| Thời điểm | Request hoặc state | Hành động |
| --- | --- | --- |
| 10:00:00 | Provider gửi `evt-77` | Backend đọc bytes, giới hạn kích thước, xác minh chữ ký |
| 10:00:00.020 | Signature hợp lệ; chưa có `(stripe, merchant-4, evt-77)` | Transaction chèn inbox `accepted` và ghi việc cho worker |
| 10:00:00.050 | Commit thành công | Handler trả `204`; worker chạy sau |
| 10:00:00.051 | Response mất trên mạng | Provider không biết backend nhận bền vững |
| 10:00:03 | Cùng event được gửi lại | Signature hợp lệ; unique key đã có; không tạo job hai; trả `204` |
| 10:00:04 | Worker xử lý event đầu | Use case kiểm state và cập nhật payment trong transaction phù hợp |

Cả hai lần xác minh đều thành công. Chỉ lần đầu tạo inbox. Lần thứ hai không phải request xấu; đó là retry bình thường sau kết quả chưa biết của sender. Receiver hoàn tất bằng cách ACK duplicate đã lưu.

## 21. Đổi một điều kiện để thử mô hình

Attacker phát lại cùng request đã ký trước khi timestamp hết tolerance, nhưng receiver chưa lưu delivery ID. Chữ ký và freshness có thể hợp lệ; nếu receiver chỉ kiểm chữ ký rồi xử lý, event vẫn chạy. Khi ID nằm trong DB với unique constraint, request phát lại cùng identity trở thành duplicate.

Đổi delivery ID nhưng giữ body/event ID. Nếu provider cam kết event ID ổn định qua retry, dedup theo event ID vẫn chặn. Nếu chỉ dedup delivery ID mà provider tạo ID mới khi redelivery, duplicate nghiệp vụ có thể lọt. Phải biết semantics của từng ID. CloudEvents dùng `(source,id)`; Stripe dùng event ID; GitHub giữ delivery header khi redelivery. Không chép quy tắc provider này sang provider khác.

Cuối cùng, event mới `evt-78` báo refund nhưng đến trước `evt-77`. Unique constraint không sắp thứ tự nghiệp vụ. Use case cần transition hợp lệ hoặc đối chiếu state với provider; dedup và ordering là hai vấn đề riêng.

## 22. Theo dõi delivery mà không lộ dữ liệu

Log metadata đủ tra cứu: provider, endpoint ID nội bộ, delivery/event ID, event type, trạng thái xác minh, số lần xử lý, thời gian nhận, thời gian queue và kết quả. Không log signing secret, authorization header đầy đủ, signature, token hay payload có dữ liệu cá nhân. Nếu cần giữ payload để điều tra, mã hóa, hạn chế quyền và đặt thời hạn lưu.

Metric nên thể hiện signature failure, duplicate, lỗi chèn inbox, backlog age, retry nội bộ, event type chưa hỗ trợ, processing latency và side effect chưa đối soát. Alert backlog tăng hoặc event tồn quá lâu hữu ích hơn chỉ nhìn tỷ lệ `2xx`: endpoint có thể ACK nhanh trong khi worker chết.

Cần quy trình phục hồi: tìm delivery lỗi ở provider; xác định provider tự retry hay không; redeliver sau khi receiver sẵn sàng; biết ID có giữ nguyên không; rồi đối soát với payment state có thẩm quyền. Giới hạn quyền dùng công cụ redelivery vì nó có thể kích hoạt nghiệp vụ thật.

## 23. Tự kiểm tra: chữ ký hợp lệ có ngăn xử lý event hai lần?

Không. Chữ ký kiểm tra tính toàn vẹn và bằng chứng về secret theo protocol; nó không ghi nhận request đã chạy. Timestamp chỉ hẹp cửa sổ chấp nhận nếu provider ký timestamp và receiver kiểm freshness; request vẫn có thể bị phát lại trong cửa sổ.

Để không áp dụng cùng event nhiều lần, receiver cần identity ổn định theo hợp đồng provider, lưu identity bằng unique constraint trước ACK và làm side effect idempotent hoặc khôi phục được. Với side effect ngoài DB, cần downstream idempotency key, outbox hoặc reconciliation; inbox một mình không tạo “exactly once” cho lời gọi ngoài.

## 24. Nguồn và phạm vi

Nguồn trong *Designing Web APIs* (ấn bản đầu, 2018), Chương 3, “WebHooks Security”, “Verification Tokens”, “Request Signing and WebHook Signatures”, “Mutual Transport Layer Security”, “Thin Payloads and API Retrieval” và “WebHook Security Best Practices” (PDF pp.56–59), cùng *Designing Web APIs, Second Edition*: Chương 2, “Event-Driven APIs” và “WebHooks” (PDF pp.23–40); Chương 3, các mục bảo mật webhook tương ứng (PDF pp.41–60); và *The Design of Web APIs, Second Edition*, Chương 14 §§14.6.6–14.6.8 (PDF pp.388–390) về dữ liệu nhạy cảm, lựa chọn xác thực, ACK và redelivery. Phần REST, OAuth và streaming vẫn thuộc note chuyên biệt tương ứng; bài này chỉ nhận phần auth và delivery của webhook.

Chi tiết hiện hành được đối chiếu với [Stripe Webhooks](https://docs.stripe.com/webhooks), [thư viện webhook chính thức của stripe-go](https://github.com/stripe/stripe-go/blob/master/webhook/client.go), [GitHub signature validation](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries), [GitHub webhook best practices](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks), [Gmail push notifications](https://developers.google.com/workspace/gmail/api/guides/push), [Gmail history.list](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.history/list), [CloudEvents specification](https://github.com/cloudevents/spec/blob/main/cloudevents/spec.md), Go [`crypto/hmac`](https://pkg.go.dev/crypto/hmac) và [`net/http`](https://pkg.go.dev/net/http), cùng [OWASP SSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html). Retry policy, headers, tolerance, redelivery và event identity là hợp đồng riêng của mỗi provider; hãy xác minh lại khi tích hợp thay đổi.

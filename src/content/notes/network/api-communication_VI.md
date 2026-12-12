---
title: "Giao tiếp giữa dịch vụ: HTTP API, RPC và lỗi mạng"
category: "Network"
tags: ["grpc", "rest", "http2", "network", "performance"]
description: "So sánh theo schema, transport, browser, caching, deadline và ranh giới bảo đảm thay vì một kết luận nhanh hơn tuyệt đối."
updated: 2026-11-27
translationKey: "network/api-communication"
---

Một service cần hỏi service khác về đơn hàng. Ta có thể biểu diễn việc đó bằng tài nguyên HTTP như `GET /orders/42`, hoặc bằng lời gọi có hợp đồng như `GetOrder`. Hai cách đều có thể phục vụ cùng nghiệp vụ; điều cần chọn là hợp đồng, công cụ client, kiểu trao đổi và cách vận hành.

Bài này so sánh gRPC thông dụng với HTTP API theo phong cách REST dùng JSON. REST là một phong cách kiến trúc, không phải tên của HTTP/1.1 hay định dạng JSON. Giữ rõ các tầng này giúp tránh kết luận “gRPC luôn nhanh hơn REST” mà chưa biết đang so sánh gì.

Bài này nối [tổng quan về HTTP message, semantics và connection](/vi/notes/network/http-messages-semantics-and-connections/) với phần wire-level sâu hơn ở [HTTP/2 frame, stream và flow control](/vi/notes/network/http2-framing-streams-and-flow-control/). Hai bài đó giải thích HTTP; bài này tập trung vào lựa chọn contract và điều client thật sự biết khi một lời gọi từ xa lỗi.

## Cùng một yêu cầu, hai cách mô tả hợp đồng

```text
GET /orders/42
Accept: application/json

200 OK
{"id":"42","status":"paid"}
```

Với HTTP API, đường dẫn xác định tài nguyên, method và status code diễn đạt thao tác/kết quả theo hợp đồng API. JSON là lựa chọn biểu diễn phổ biến. API có thể dùng HTTP/2 hoặc HTTP/3; thiết kế REST không bắt buộc HTTP/1.1.

Với gRPC, ta thường mô tả service và message bằng Protocol Buffers rồi sinh mã client/server:

```protobuf
syntax = "proto3";

service OrderService {
  rpc GetOrder(GetOrderRequest) returns (Order);
}
message GetOrderRequest { string id = 1; }
message Order {
  string id = 1;
  string status = 2;
}
```

Đây là đoạn schema minh họa; project thật cần package, tùy chọn codegen và cấu hình build theo ngôn ngữ. Client làm việc qua stub được sinh thay vì tự ghép JSON/URL ở mỗi lời gọi. Schema giúp kiểm tra kiểu, nhưng không tự giải thích ý nghĩa “paid”, quyền truy cập hoặc chính sách retry: chúng vẫn thuộc hợp đồng cần tài liệu hóa.

Trong Protobuf, số field gắn với cách dữ liệu được nhận diện trên wire; không đổi hoặc tái sử dụng số đã phát hành chỉ để sắp xếp schema cho đẹp. Khi xóa field, cần reserve số đó để ngăn phiên bản sau vô tình gán nghĩa mới cho cùng byte. Code generation giúp hai bên có client/server code từ schema, nhưng chỉ chứng minh code được sinh từ một bản schema; nó không tự làm các bản triển khai đang rollout tương thích về semantics. [Hướng dẫn proto3 chính thức](https://protobuf.dev/programming-guides/proto3/) nêu các quy tắc field number và xóa field an toàn.

Chọn streaming khi có một luồng dữ liệu cần gửi dần; giao tiếp nội bộ tự nó chưa phải lý do để stream. Bốn hình thức unary, server streaming, client streaming và bidirectional streaming khác nhau ở hướng và số message, chứ không làm lời gọi trở thành một kết nối riêng cho từng message. Thứ tự message được bảo toàn trong từng RPC; hai chiều của bidirectional stream có thể tiến triển độc lập. [Khái niệm gRPC](https://grpc.io/docs/what-is-grpc/core-concepts/) mô tả rõ các kiểu này. Phần framing và cửa sổ truyền của stream nằm ở tầng HTTP/2, được giải thích trong [bài HTTP/2 riêng](/vi/notes/network/http2-framing-streams-and-flow-control/).

## Một lời gọi RPC đi qua những lớp nào?

Gọi hàm trên cùng máy có thể truyền con trỏ và nhận kết quả ngay trong cùng không gian tiến trình. Gọi một hàm ở máy khác phải biến dữ liệu thành thông điệp, gửi qua mạng, rồi chờ phản hồi. RPC (remote procedure call) che bớt bước này bằng client stub và server stub; nó làm cú pháp trông quen thuộc, nhưng không biến mạng thành lời gọi hàm cục bộ.

```text
Ứng dụng client
  → client stub: đóng gói tên thủ tục + đối số
  → RPC runtime / transport: gửi request
  → server stub: giải mã và gọi handler
  → handler xử lý, server stub đóng gói kết quả
  → reply quay về client stub và được giải mã
```

Stub có thể được sinh từ một schema. Client stub biến đối số thành một định dạng byte đã thống nhất (marshalling); server stub kiểm tra và giải mã chúng (unmarshalling). Một con trỏ như `char *` không thể gửi nguyên địa chỉ qua mạng vì địa chỉ đó chỉ có ý nghĩa trong không gian nhớ của tiến trình gửi. API phải mô tả dữ liệu bằng kiểu và kích thước rõ ràng. Định dạng wire cũng phải thống nhất thứ tự byte và cách biểu diễn kiểu số.

### Schema mô tả dữ liệu; địa chỉ chỉ tới nơi dữ liệu đang nằm

Hãy xét `write(fd, p, n)` trong một tiến trình C: `fd` là một file descriptor của tiến trình đó, `p` là địa chỉ trong không gian nhớ cục bộ, còn `n` cho biết số byte cần ghi. Nếu chỉ chép ba giá trị này vào request RPC, server sẽ nhận một con số `p` không trỏ tới buffer của client và một `fd` không đại diện cho file mà server mở. Stub không thể tự đoán ý nghĩa của hai giá trị ấy.

Hợp đồng từ xa phải nói rõ tài nguyên và dữ liệu nào đi qua mạng, chẳng hạn `WriteChunk(file_id, offset, bytes)`. Client gửi một handle/file ID mà server hiểu theo hợp đồng, vị trí ghi và chính các byte cùng độ dài của chúng. Server vẫn phải xác thực người gọi và kiểm tra quyền với `file_id`; việc mã hóa một handle thành bytes không cấp quyền truy cập. Với cấu trúc lồng nhau hoặc mảng độ dài thay đổi, schema cần mô tả kiểu, độ dài và cách giải mã. Nếu cần giữ quan hệ giữa các phần tử, phải gửi ID/tham chiếu theo quy ước của protocol; địa chỉ, alias hay vòng tham chiếu trong heap không tự được tái tạo.

Tên service cũng đi qua một lớp tra cứu khác với tên thủ tục. Ví dụ, tên logic `orders` có thể được resolver tra thành một endpoint như `orders-7.example:443`; sau khi kết nối tới endpoint, RPC mới chọn chương trình/service version và procedure, chẳng hạn `GetOrder`. Có thể hình dung đường đi là:

```text
tên service → resolver / service directory → host:port → kết nối → RPC program/version/procedure
```

DNS hoặc service directory giúp tìm endpoint; nó không tự xác thực server, cấp quyền gọi hay quyết định phiên bản tương thích. RFC 5531 để việc binding một client với service và tham số transport cho phần mềm ở tầng cao hơn, tách khỏi định dạng thông điệp RPC.

Sau khi kết nối, request còn phải chỉ rõ **RPC program, phiên bản của program, procedure và transaction ID**. Đây là các trường trong hợp đồng RPC; chúng không phải hostname hay port. Cũng cần phân biệt phiên bản của ONC RPC wire protocol với phiên bản của API service: server có thể hỗ trợ RPC protocol nhưng không hỗ trợ phiên bản service mà client yêu cầu. Khi procedure không tồn tại, version không khớp hoặc argument sai dạng, runtime có thể trả lỗi protocol trước khi handler chạy. Transaction ID giúp ghép reply với request; nó chỉ giúp chống chạy lặp nếu server chủ động dùng nó để nhận diện request gửi lại. [RFC 5531 §§8.1, 9](https://www.rfc-editor.org/rfc/rfc5531.html#section-8.1) quy định các trường nhận diện procedure và các trường hợp mismatch.

Ví dụ, số nguyên không dấu 32-bit `0x01020304` được XDR ghi thành bốn byte `01 02 03 04` theo thứ tự big-endian. Một máy little-endian có thể giữ cùng giá trị trong bộ nhớ theo thứ tự `04 03 02 01`; encoder phải đổi sang biểu diễn wire đã quy ước, còn decoder đổi lại cách máy nhận cần. Nhờ vậy hai máy không cần có cùng cách lưu số trong RAM. Đây là một lý do không thể gửi nguyên một struct C bằng cách chép vùng nhớ: ngoài thứ tự byte, padding và kích thước kiểu cũng có thể khác nhau. [RFC 4506](https://www.rfc-editor.org/rfc/rfc4506.html) quy định XDR dùng đơn vị bốn byte và thứ tự big-endian.

Quy tắc đó cũng chi phối dữ liệu có độ dài thay đổi. Một XDR `string` bắt đầu bằng số byte dưới dạng số nguyên không dấu 32-bit, tiếp theo là các byte ASCII; nếu phần dữ liệu chưa đủ bội số của bốn byte, encoder thêm 0–3 byte `00` để căn chỉnh. Vì vậy chuỗi `cat` có dạng `00 00 00 03 63 61 74 00`: độ dài là **3**, còn byte cuối là padding, không phải ký tự kết thúc kiểu C. `opaque` dùng cùng cách ghi độ dài và padding nhưng phần nội dung có thể là byte bất kỳ. Nếu ứng dụng cần văn bản Unicode, hợp đồng phải quy định cách chuyển văn bản sang byte; không nên mặc định XDR `string` tự định nghĩa cách mã hóa Unicode.

Mảng có độ dài thay đổi được mã hóa bằng số phần tử trước, rồi lần lượt mã hóa từng phần tử. Schema có thể đặt giới hạn như `string<255>`, `opaque<8192>` hoặc `Item items<100>`; RFC quy định giá trị vượt giới hạn đó là lỗi. Nếu bỏ giới hạn, giá trị mặc định biểu diễn được tới `2^32−1`, quá lớn để một dịch vụ nên cấp phát theo độ dài người gửi yêu cầu. Vì vậy decoder cần kiểm tra độ dài, giới hạn kích thước message và kiểm tra phép tính kích thước trước khi cấp phát bộ nhớ. Giới hạn số phần tử cũng chưa đủ nếu mỗi phần tử lại có kích thước thay đổi. [RFC 4506 §§3, 4.10–4.13](https://www.rfc-editor.org/rfc/rfc4506.html#section-4.10) mô tả padding, chuỗi, opaque và mảng đếm được.

### Ranh giới giữa message RPC, TCP segment và IP packet

Ứng dụng nhìn một lời gọi RPC như một message logic, nhưng message đó không nhất thiết trùng với một gói mạng. Với TCP, dữ liệu được gửi như một luồng byte: một lần ghi có thể bị chia qua nhiều TCP segment, còn nhiều lần ghi có thể được đọc chung trong một lần. TCP giữ thứ tự byte và ghép lại luồng; tầng RPC cần framing, chẳng hạn header cho biết độ dài message, để biết một lời gọi kết thúc ở đâu. Vì vậy server không được xem mỗi lần `read()` là trọn một request. [RFC 9293](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.7) nói ranh giới segment không được bảo đảm khớp với ranh giới lần đọc/ghi của ứng dụng.

Một đối số RPC lớn là một giá trị logic, không nhất thiết là một packet. TCP tự chia luồng thành segment và ghép byte ở đầu nhận; framing RPC vẫn phải nói đâu là cuối message và runtime cần giới hạn kích thước nó chấp nhận. Với transport theo datagram, tầng thấp có thể phân mảnh rồi ráp lại, nhưng nếu giới hạn transport không cho phép thì RPC runtime phải tự chia/ghép. Chia một argument thành nhiều chunk ở RPC khác với IP fragmentation: chunk có thể mang message ID, offset và độ dài để runtime nhận ra phần thiếu; đổi lại nó phải giữ state, đặt timeout, giới hạn bộ nhớ và định nghĩa cách retry. Không nên nhầm “gửi được nhiều byte” với “có thể nhận vô hạn mà an toàn”.

Với UDP, một lần gửi tạo một datagram. Datagram lớn có thể khiến IP phải phân mảnh; mất một mảnh có thể làm mất cả packet ban đầu, và một số NAT hoặc firewall loại bỏ mảnh. Vì thế ứng dụng nên tránh datagram vượt path MTU. Nếu ứng dụng chia message lớn thành nhiều UDP datagram, nên thiết kế từng datagram để có thể nhận và gửi lại độc lập. Nếu thao tác vẫn cần đủ mọi phần, ứng dụng phải nhận diện message và từng phần, phát hiện phần bị thiếu, đặt timeout, xử lý thứ tự và truyền lại; đồng thời kiểm soát tốc độ gửi. Không có một ngưỡng payload tối đa áp dụng cho mọi đường mạng. [RFC 8085 §3.2](https://www.rfc-editor.org/rfc/rfc8085.html#section-3.2) giải thích các giới hạn này.

### RPC bất đồng bộ: gửi rồi tiếp tục công việc khác

Ở lời gọi đồng bộ, luồng điều khiển của client đợi RPC hoàn tất trước khi đi tiếp. Với RPC bất đồng bộ, thư viện gửi request rồi trả quyền điều khiển ngay; client có thể làm tính toán khác hoặc phát thêm RPC. Khi cần kết quả, client đợi các RPC còn đang chạy hoàn tất rồi đọc dữ liệu trả về. Đây là luồng đơn giản:

```text
1. Gửi RPC A → nhận handle/future, chưa có kết quả
2. Tính toán khác hoặc gửi RPC B
3. RPC A hoàn tất; thư viện lưu kết quả
4. await(handle A) → lấy kết quả của A
```

Đây là cách chồng lấp thời gian chờ mạng với công việc hữu ích; nó không làm server xử lý nhanh hơn, không đảm bảo công việc sống sót qua server crash, và không xóa khả năng timeout hay kết quả mơ hồ. Nếu cần theo dõi một tác vụ lâu sau khi request ban đầu kết thúc, mẫu “đã nhận” kèm operation ID ở phần deadline bên dưới là một hợp đồng API khác với việc đợi một RPC bất đồng bộ. Mô tả RPC bất đồng bộ trong [OSTEP, chương 48.5](https://pages.cs.wisc.edu/~remzi/OSTEP/dist-intro.pdf) nêu rõ client có thể làm việc khác rồi quay lại đợi kết quả.

Server tuần tự xử lý từng request có thể bị một thao tác I/O chậm chặn các request khác. Thread pool cho phép nhiều handler chạy đồng thời, nhưng khi đó các handler dùng chung trạng thái cần đồng bộ; hàng đợi và số worker cũng cần giới hạn để overload không tích tụ vô hạn.

### DSM: page fault có thể thành lượt mạng

Một hướng từng được nghiên cứu là distributed shared memory (DSM): page fault có thể khiến OS lấy một trang nhớ từ máy khác, tạo cảm giác nhiều máy cùng chia sẻ một không gian địa chỉ. Nhưng “đọc như RAM” không có nghĩa mọi lần đọc đều rẻ. Hãy tưởng tượng một danh sách liên kết có mỗi node nằm trên một máy khác nhau. Để biết node kế tiếp ở đâu, chương trình phải đọc con trỏ next của node hiện tại; địa chỉ của lần truy cập sau chỉ có sau khi trang hiện tại về. Vì vậy các lần page fault mạng có thể nối tiếp nhau, mỗi bước phải chờ thêm một lượt truyền dữ liệu. Đây là ví dụ suy ra từ cơ chế page fault từ xa, không phải số đo hiệu năng.

Muốn DSM chạy tốt, người viết phải tổ chức dữ liệu và tính toán để hầu hết truy cập nằm trên trang đang ở máy cục bộ. Càng phải lập kế hoạch để tránh giao tiếp, chương trình càng ít giống một ứng dụng đa luồng dùng RAM chung trong suốt. Nếu máy đang giữ một trang hỏng, dữ liệu trên đó — cùng các con trỏ trỏ tới nó — có thể không truy cập được. OSTEP đánh giá DSM đã tạo ra nhiều nghiên cứu nhưng có ít ảnh hưởng thực tiễn trong bối cảnh của ấn bản; đây là nhận xét lịch sử của sách, không phải khẳng định rằng mọi dạng shared memory phân tán hiện nay đều vô dụng. Bài học thiết kế là API nên làm lộ chi phí truyền dữ liệu và điểm lỗi khi ứng dụng cần xử lý chúng.

## Mất gói, timeout và retry

Mạng có thể làm rơi gói vì đường truyền hỏng, thiết bị hết bộ đệm hoặc máy nhận quá tải. UDP cung cấp datagram nhưng không tự bảo đảm giao hàng, thứ tự hay gửi lại; checksum của UDP chỉ giúp phát hiện một số dạng hỏng dữ liệu, không báo cho sender biết ứng dụng đã xử lý message hay chưa.

Một giao thức tin cậy có thể ghép **ACK + timer + retry**: sender giữ request và đặt timer; nếu chưa nhận ACK khi timer hết hạn, sender gửi lại. Nhưng im lặng có ít nhất hai cách giải thích:

| Điều xảy ra | Client nhìn thấy gì? | Điều server có thể đã làm |
| --- | --- | --- |
| Request bị rơi | Không có reply | Chưa nhận request |
| Server xử lý xong nhưng reply bị rơi | Không có reply | Có thể đã hoàn tất tác dụng phụ |
| Server chậm hơn timeout | Client tưởng lỗi | Handler vẫn có thể đang chạy |

Vì vậy timeout chỉ nói rằng client chưa nhận phản hồi đúng hạn. Nó không chứng minh request chưa tới server và cũng không hoàn tác việc đã làm. Retry một request có thể tạo tác dụng phụ lần hai.

Sequence number hoặc request ID giúp server nhận ra một lần gửi lại. Nếu server lưu dấu request đã xử lý và trả lại kết quả cũ thay vì chạy handler lần nữa, client có thể có **at-most-once effect trong phạm vi trạng thái deduplication còn được giữ**. Nếu server crash, xóa dấu này quá sớm, hoặc tác dụng phụ và dấu request không được ghi bền vững cùng nhau, lời hứa đó có giới hạn. Do đó, “exactly once” không tự đến chỉ nhờ ACK, TCP hay một ID; ứng dụng vẫn phải định nghĩa idempotency, thời gian lưu ID và cách tra kết quả.

Khi nhiều client cùng retry một service đang quá tải, retry có thể làm tải nặng thêm. Exponential backoff tăng khoảng chờ sau mỗi lần thất bại; giới hạn tổng thời gian và số lần retry để request không tồn tại mãi. Chỉ retry thao tác có hợp đồng an toàn khi lặp, hoặc dùng request ID/idempotency key mà server thực sự kiểm tra.

Với gRPC, “có retry” không có nghĩa mọi lỗi đều tự được gửi lại. Runtime có thể retry trong một số trường hợp mà nó biết request chưa tới application; retry theo policy cần giới hạn số lần, mã status được retry và backoff phù hợp. Một attempt retry là một lần gọi mới ở tầng transport. Khi đã nhận response headers, gRPC xem RPC là committed cho mục đích retry và sẽ không retry tiếp; chữ committed ở đây nói về trạng thái retry của gRPC, không phải commit transaction nghiệp vụ. Kể cả khi policy cho phép thử lại, thao tác ghi vẫn cần idempotency do ứng dụng định nghĩa. [Hướng dẫn retry của gRPC](https://grpc.io/docs/guides/retry/) mô tả các ranh giới này.

### Theo dấu sequence counter khi ACK bị mất

Một mô hình đơn giản chỉ cho phép **một request chưa được xác nhận tại một thời điểm**. Client gửi số thứ tự 41 và giữ lại request cho tới khi nhận ACK. Server đang chờ 41; nếu xử lý đúng request này, nó chuyển sang chờ 42. Nhờ vậy, retry sau timeout không tự động chạy handler lần nữa:

| Bước | Client | Server | Tác dụng nghiệp vụ |
| --- | --- | --- | --- |
| 1 | Gửi request `seq=41`; request bị mất | Vẫn chờ 41 | Chưa chạy |
| 2 | Hết timeout, gửi lại `seq=41` | Nhận đúng số đang chờ, chuyển request cho handler rồi tăng expected lên 42 | Chạy một lần trong mô hình này |
| 3 | Chưa nhận ACK nên vẫn giữ request 41 | Gửi ACK cho 41, nhưng ACK bị mất | Không đổi |
| 4 | Hết timeout, gửi lại 41 | Thấy 41 cũ hơn số đang chờ 42; không gọi handler lần nữa, gửi lại ACK | Không chạy lần hai |
| 5 | Nhận ACK 41, bỏ bản sao đang giữ; request kế tiếp dùng 42 | Tiếp tục chờ 42 | Request 41 đã được xác nhận |

Đây là trace stop-and-wait: không có nhiều request đồng thời, sequence chưa wrap và server còn giữ được trạng thái. RPC có kết quả cần trả lại thường phải cache kết quả theo request ID hoặc cho client truy vấn trạng thái; chỉ gửi lại ACK có thể xác nhận đã nhận mà chưa cung cấp kết quả. Nếu server restart và mất cả counter/dedup record, request 41 có thể bị coi là mới rồi chạy lại. Hệ thống thực tế vì vậy cần định danh session/epoch, thời hạn giữ ID và cách lưu trạng thái nhất quán với tác dụng phụ. Sequence counter không tự tạo bảo đảm “exactly once” khi state bị mất.

### Counter hữu hạn có thể nhận nhầm bản cũ sau khi quay vòng

Trace `41` ở trên bỏ qua wrap có chủ ý. Một counter rộng `w` bit chỉ có `2^w` giá trị; sau giá trị lớn nhất, giá trị tiếp theo quay lại 0. Stop-and-wait giới hạn số request mới chưa được ACK, nhưng không chứng minh rằng mọi bản retry cũ đã biến mất khỏi mạng.

Thu nhỏ counter còn hai bit để nhìn thấy vấn đề: các giá trị là `0, 1, 2, 3`, rồi quay về `0`. Giả sử client đã gửi lại request `A` trước khi nhận ACK: một bản được server nhận, bản retry còn lại bị trễ. Sau khi client nhận ACK cho `A`, nó có thể gửi những request mới.

| Bước | Sự kiện | Counter server mong đợi | Kết quả |
| --- | --- | --- | --- |
| 1 | Server nhận `A, seq=0`; bản retry thứ hai vẫn đang trễ | `1` | Chạy `A` một lần và ACK `0` |
| 2 | Các request mới `seq=1`, `2`, `3` được xử lý; client đã nhận ACK tương ứng | Quay từ `3` về `0` | Counter đã dùng lại giá trị đầu |
| 3 | Bản retry cũ của `A, seq=0` tới nơi | `0` | Không phân biệt được nó với request mới; nếu nhận, `A` chạy lần hai |
| 4 | Request mới `E, seq=0` tới sau đó | `1` | Có thể bị xem là bản trùng và không chạy |

Giá trị sequence giống nhau không cho biết chúng thuộc cùng một **thế hệ** hay hai vòng khác nhau. Counter 32 hoặc 64 bit chỉ khiến thời điểm dùng lại xa hơn; nó không tạo định danh không bao giờ lặp. Giao thức phải giới hạn số thứ tự còn “sống” cùng lúc và thời gian một bản cũ có thể tới, hoặc ghép counter với session/epoch không bị dùng lại trong khoảng đó. RFC 1982 định nghĩa phép cộng modulo và giới hạn so sánh cho serial number của DNS; nếu cần quyết định số nào cũ hơn, cặp cách nhau đúng nửa không gian không có thứ tự xác định, nên giao thức phải giữ các serial đang so sánh trong một cửa sổ nhỏ hơn nửa không gian. Đây là ví dụ về số thứ tự hữu hạn, không phải đặc tả duplicate detection của RPC. Nếu server cũng cần giữ at-most-once effect qua restart, trạng thái dedup phải còn phù hợp với tác dụng phụ, và không được bỏ record khi bản cũ vẫn có thể đến.

### Một lời gọi đi qua nhiều lớp danh tính

Trong trace retry, “cùng request” có thể có nghĩa khác nhau tùy lớp. Các giá trị này không thể thay thế nhau:

| Danh tính | Phạm vi | Nó giúp trả lời điều gì? | Nó không chứng minh điều gì? |
| --- | --- | --- | --- |
| TCP sequence number | Một chiều của một TCP connection | Byte nào đã được gửi/ACK trong luồng byte? | Handler đã chạy hay nghiệp vụ đã commit chưa? |
| HTTP/2 stream ID | Một stream trên một connection | Các HEADERS/DATA thuộc lời gọi transport nào? | Một retry qua stream mới có phải cùng operation nghiệp vụ không? |
| Tên RPC, như `PaymentService/Charge` | Contract/service | Client đang yêu cầu thao tác loại nào? | Đây là lần gọi thứ mấy hay có thể khử trùng lặp không? |
| Operation ID/idempotency key | Contract ứng dụng | Các lần thử có cùng đại diện cho một tác dụng nghiệp vụ không? | Server đã bảo đảm nếu không lưu và kiểm tra key cùng kết quả/tác dụng phụ. |
| Trace ID | Một trace quan sát | Log/span ở các service nào thuộc cùng đường đi? | Request đã chạy đúng một lần hoặc dữ liệu đã bền vững chưa? |

Trong gRPC, metadata có thể mang thông tin tracing hoặc custom metadata qua HTTP/2 headers, nhưng bản thân metadata chỉ là kênh mang key/value; nó không gán sẵn ngữ nghĩa idempotency cho `request-id`. Nếu cần một key ổn định qua retry, contract phải nói nó được tạo ở đâu, giữ bao lâu, xử lý đồng thời ra sao, và kết quả được lưu nhất quán với tác dụng phụ thế nào. [Tài liệu metadata của gRPC](https://grpc.io/docs/guides/metadata/) phân biệt metadata dùng cho tracing/auth với semantics của lời gọi.

## Vì sao lời gọi từ xa không giống hàm local?

Lời gọi local thường trả về một kết quả hoặc lỗi trong cùng tiến trình. RPC có thể thất bại trước khi gửi, sau khi server đã xử lý, hoặc trong lúc server đang trả lời. Nó còn phải tìm service theo tên/địa chỉ, chuyển kiểu dữ liệu sang wire format, xác định ranh giới message trên transport và quyết định đồng bộ hay bất đồng bộ. Một message có thể đi qua nhiều TCP segment; cách xử lý message lớn trên UDP lại có giới hạn riêng.

TCP giúp một kết nối cung cấp luồng byte có thứ tự và truyền lại dữ liệu bị mất trong khi kết nối còn hoạt động. Nhưng TCP ACK xác nhận byte ở tầng transport, không xác nhận handler đã commit nghiệp vụ. Nếu kết nối đứt sau khi server xử lý một lệnh thanh toán, client vẫn có thể không biết kết quả. Cũng đừng hiểu ví dụ trong sách về “ACK thừa” thành số gói cố định: transport ACK có thể được gộp hoặc piggyback; phần cần thiết kế là ranh giới giữa xác nhận giao hàng và xác nhận tác dụng nghiệp vụ.

Khi đọc log, hãy phân biệt từng lời xác nhận: **TCP ACK** nói TCP phía kia đã nhận một dải byte; **ACK tiếp nhận của RPC** có thể chỉ nói runtime đã nhận hoặc xếp request vào hàng đợi; **RPC response** mang kết quả thủ tục; còn việc kết quả đã bền vững hay chưa phải nằm trong hợp đồng ứng dụng và storage. Nếu RPC chạy trên UDP, tầng RPC/ứng dụng phải tự quyết định timeout, gửi lại và phát hiện bản trùng. Trên TCP, truyền lại byte thường đã do transport xử lý, nhưng kết nối đứt vẫn để lại kết quả nghiệp vụ mơ hồ. Vì vậy, cảnh báo trong OSTEP về ACK dư là một trade-off khi nhiều tầng cùng xác nhận việc giao message; không có nghĩa có thể bỏ response chứa kết quả, hay TCP ACK chứng minh thao tác đã commit. [RFC 5531 §§5–6](https://www.rfc-editor.org/rfc/rfc5531.html#section-5) tách ngữ nghĩa transport khỏi việc binding service và nêu trách nhiệm retry/duplicate detection khi dùng UDP.

Dùng UDP hay TCP vì thế là quyết định của cả protocol: UDP để ứng dụng tự xây phần giao hàng cần thiết; TCP để có byte stream tin cậy trong một kết nối; RPC vẫn phải có deadline, mã lỗi, quy tắc retry và xử lý kết quả mơ hồ. Đặc tả ONC RPC cũng để timeout, retransmission và duplicate detection cho tầng RPC hoặc ứng dụng, thay vì tự cấp chúng như bảo đảm chung cho mọi remote procedure ([RFC 5531](https://www.rfc-editor.org/rfc/rfc5531.html)).

### Đọc Hình 1.1 như một call graph

Hình 1.1 của sách đặt năm capability nghiệp vụ quanh một luồng thương mại điện tử: **Product** tìm và đọc sản phẩm, **Cart** giữ các món trong giỏ, **Checkout** lấy giỏ và điều phối đơn, **Payment** gọi cổng thanh toán, còn **Shipping** nối với đơn vị vận chuyển. Checkout gọi các service cần thiết bằng client stub được sinh từ contract; API gateway nằm ở ranh giới công khai. CI/CD, container runtime và observability hỗ trợ việc build, chạy và lần theo các lời gọi đó.

Đây là một ví dụ để nhìn thấy các loại boundary cùng lúc, không phải công thức rằng mọi sản phẩm phải tách đúng năm service. Câu hỏi hữu ích là capability nào cần ownership, dữ liệu và vòng đời thay đổi riêng; mỗi network call thêm failure mode và chi phí vận hành. Phần dưới lần theo riêng cạnh Checkout → Payment để xem một response bị mất có thể để lại kết quả nghiệp vụ chưa rõ ra sao.

### Trace: TCP ACK không xác nhận thanh toán đã hoàn tất

Hình 1.1 trong sách theo một service Checkout gọi Payment trong sản phẩm thương mại điện tử. Hãy xem cùng một call khi response bị chậm hoặc mất:

| Bước | Điều xảy ra | Checkout biết gì? |
| --- | --- | --- |
| 1 | Checkout gọi `PaymentService/Charge` với deadline 2 giây, `operation_key=pay-731` và trace context. | Có một RPC attempt cho operation `pay-731`; tên RPC chỉ chọn thao tác. |
| 2 | TCP phía Payment ACK các byte; Payment nhận request, kiểm tra key, charge thành công và lưu kết quả cho key đó. | TCP ACK chỉ xác nhận byte ở tầng transport; nó không xác nhận handler hay transaction. |
| 3 | Response không tới trước deadline. Client nhận `DEADLINE_EXCEEDED`. | Không thể kết luận payment chưa chạy: gRPC cho phép trạng thái này ngay cả khi thao tác đổi dữ liệu đã hoàn tất thành công. |
| 4 | Ứng dụng tra operation `pay-731` hoặc thử lại đúng cùng key; Payment tìm kết quả đã lưu và không charge lần hai. | Có thể trả kết quả cũ nếu server thực sự thực thi hợp đồng idempotency. |

Nếu retry không mang cùng key, hoặc server không ghi kết quả dedup nhất quán với việc charge, một lần retry có thể tạo charge thứ hai. Tạo key mới cho lần thử cũng tạo một operation mới theo hợp đồng. `trace_id` hữu ích để tìm log, nhưng không thể thay idempotency key. `DEADLINE_EXCEEDED` là trạng thái lời gọi gRPC; nó không phải kết luận transaction đã rollback hay chưa. [Status code của gRPC](https://grpc.io/docs/guides/status-codes/) nêu rõ deadline có thể hết sau khi operation thay đổi state đã thành công.

## Kiểm tra từ đầu gửi đến kết quả cuối

Checksum ở UDP, TCP hoặc link layer có thể phát hiện một số lỗi truyền dữ liệu trong phạm vi của từng tầng. Chúng không chứng minh rằng file nguồn vốn đúng, buffer không bị sửa trước khi gửi, hay dữ liệu đã được ghi đúng xuống đĩa ở máy nhận. Nếu yêu cầu là “file đích có đúng nội dung file nguồn không?”, hai đầu phải kiểm tra sau khi truyền và sau khi ghi: tính digest trên nội dung nguồn, đọc lại nội dung đích, rồi so sánh với giá trị kỳ vọng được tin cậy.

Đây là lập luận end-to-end: tầng thấp có thể cải thiện hiệu năng và giảm lỗi, nhưng chỉ ứng dụng ở hai đầu mới kiểm tra được thuộc tính hoàn chỉnh mà ứng dụng thật sự cần. Checksum thông thường giúp phát hiện lỗi ngẫu nhiên; nếu cần chống sửa dữ liệu có chủ ý, giá trị kỳ vọng phải được xác thực hoặc dùng MAC/chữ ký phù hợp.

## Chi phí nằm ở tầng nào?

gRPC thông dụng chạy trên HTTP/2. Nhiều stream có thể dùng chung một connection, giúp tránh cần một connection riêng cho từng RPC. HTTP/1.1 cũng có connection reuse; không đúng nếu mô tả nó luôn đóng/mở TCP cho mỗi request. HTTP/2 multiplexing cũng không xóa mọi vấn đề nghẽn: mất gói TCP có thể ảnh hưởng nhiều stream dùng chung connection.

Protocol Buffers biểu diễn field bằng số hiệu cùng thông tin wire type và giá trị, thay vì lặp lại tên field như JSON. Có thể giảm kích thước payload và chi phí mã hóa trong một số workload, nhưng không có cam kết mọi dữ liệu đều nhỏ hơn hoặc mọi RPC đều nhanh hơn. HTTP/2 dùng HPACK cho header; nén header khác với nén nội dung message.

Nếu phần lớn thời gian nằm ở truy vấn database 200 ms, giảm một phần chi phí serialization không tự biến request thành nhanh. Khi so sánh, cần cùng dữ liệu, TLS, connection reuse, tải đồng thời, compression và công việc server; xem cả throughput lẫn latency ở các phân vị, không chỉ một con số trung bình.

## Browser, cache và công cụ vận hành ảnh hưởng lựa chọn

| Nhu cầu | Điều cần xét |
| --- | --- |
| Client chạy trong browser | Native gRPC không dùng trực tiếp như fetch thông thường; gRPC-Web và proxy/adapter là một hướng, với giới hạn tính năng riêng |
| API cho đối tác | Họ có thể dùng codegen, schema và công cụ gRPC không; HTTP/JSON thường dễ bắt đầu bằng công cụ HTTP phổ biến |
| Hệ thống còn rất nhỏ | Nếu chỉ có một vài service, chi phí duy trì `.proto`, code generation và phân phối client có thể lớn hơn lợi ích; đo nhu cầu thật trước khi thêm framework |
| Nhiều ngôn ngữ hoặc nhiều SDK | Schema và stub sinh tự động giảm việc viết tay, nhưng mọi consumer vẫn cần quy trình cập nhật và tương thích schema rõ ràng |
| Cache ở CDN/proxy | HTTP GET có thể dùng ngữ nghĩa cache khi response cho phép; xác thực, header và tính riêng tư vẫn phải được xét |
| gRPC caching | RPC thường đi qua POST; không tự tận dụng cache GET thông thường, nhưng vẫn có thể thiết kế cache ở ứng dụng hoặc lớp hiểu RPC |
| Quan sát payload | JSON có thể đọc bằng mắt; protobuf cần schema/công cụ giải mã, không phải dữ liệu “vô nghĩa” |
| Cần bridge | gRPC-Gateway tạo lớp HTTP/JSON dịch sang RPC; mapping, lỗi và vận hành vẫn cần thiết kế |

Đây là điều kiện chọn, không phải quy tắc “REST ngoài, gRPC trong”. Có thể có gRPC public hoặc HTTP nội bộ. Chọn theo người dùng API và những khả năng thực sự cần. Với consumer bên ngoài, hãy cung cấp schema/client SDK hoặc tài liệu gọi rõ ràng; nếu dùng gateway, cần kiểm tra mapping lỗi và semantics thay vì giả định proxy làm hai API tương đương hoàn toàn. Authentication, authorization và rate limit là chính sách riêng; chọn gRPC không tự cấu hình chúng.

Với API công khai theo resource, tên resource và endpoint ổn định, nhất quán giúp người dùng hiểu tài liệu và tìm đúng đường dẫn. SDK có thể gói phần tạo request và xử lý response để consumer không phải tự lắp mọi chi tiết, nhưng nó cũng là một artifact cần phát hành, version và hỗ trợ cùng hợp đồng API. SDK không thay thế tài liệu endpoint, quy tắc tương thích hay ý nghĩa của lỗi.

## Deadline không đồng nghĩa rollback

Không đặt thời hạn, caller có thể chờ lâu hơn thời gian còn có ích cho request. Với Go client, truyền context có deadline là một cách giới hạn thời gian chờ:

```go
ctx, cancel := context.WithTimeout(parent, 2*time.Second)
defer cancel()

response, err := client.GetOrder(ctx, request)
if err != nil {
    return err
}
_ = response
```

Đoạn trích giả định có parent context, stub client và request đúng kiểu; nằm trong hàm trả error, cần import context/time. Khi hết deadline, client có thể nhận `DEADLINE_EXCEEDED`; server runtime phát tín hiệu hủy, nhưng application phải kiểm tra context và dừng phần việc có thể dừng. Tác vụ đã commit không tự bị đảo ngược. Deadline là mốc tuyệt đối; timeout là khoảng thời gian tính từ lúc bắt đầu. Hướng dẫn gRPC nói deadline propagation được bật mặc định trong Go: khi Checkout gọi tiếp Payment bằng context đó, downstream call dùng phần thời gian còn lại thay vì được cấp thêm hai giây mới. Việc truyền budget như timeout còn tránh phụ thuộc đồng hồ các máy phải khớp chính xác. [Hướng dẫn deadline của gRPC](https://grpc.io/docs/guides/deadlines/) giải thích propagation và trách nhiệm hủy ở server.

Với thao tác dự kiến chạy lâu hơn một deadline ngắn, một API có thể ghi nhận request dưới một operation ID rồi trả trạng thái “đã nhận”; client dùng ID đó để hỏi tiếp trạng thái hoặc lấy kết quả. Đây là **xác nhận tiếp nhận**, không phải xác nhận hoàn tất. Khi retry request ban đầu, cùng một idempotency key phải trỏ về cùng operation thay vì tạo job thứ hai. Thiết kế vẫn cần nói rõ trạng thái cuối, thời gian lưu kết quả và điều gì xảy ra nếu server dừng giữa lúc chạy.

Nếu timeout sau một RPC tạo thanh toán, không thể dựa riêng vào lỗi đó để kết luận chưa trừ tiền. Trước khi retry, xét idempotency key, cách tra trạng thái và hợp đồng RPC. Một circuit breaker có thể hạn chế gọi liên tục vào dependency đang lỗi, nhưng không thay thế deadline hay tự hủy tác dụng phụ.

## Kết nối lâu, bảo mật và cân bằng tải

Một connection HTTP/2 có thể mang nhiều RPC. Cân bằng chỉ ở mức connection có thể dồn tải vào một backend; proxy L7 hiểu gRPC hoặc client-side balancing là những lựa chọn cần xét theo topology, không phải lúc nào cũng bắt buộc dùng Istio/Envoy.

TLS và danh tính client phải được cấu hình theo môi trường. gRPC hỗ trợ transport bảo mật lẫn chế độ không mã hóa; “dùng gRPC” không chứng minh TLS đã bật. Interceptor có thể thực hiện xác thực, phân quyền, logging hoặc chính sách gọi, nhưng phải được cài đặt đúng ở các đường unary/stream cần bảo vệ. [Tài liệu authentication](https://grpc.io/docs/guides/auth/) phân biệt channel credentials và call credentials.

Khi thiết kế API, ghi rõ schema evolution, deadline, mã lỗi, retry và observability bên cạnh kiểu dữ liệu. Đó là phần quyết định khả năng vận hành lâu dài, không chỉ lựa chọn JSON hay protobuf.

## Tự kiểm tra quyết định

**HTTP API dùng HTTP/2 thì tự trở thành gRPC không?** Không. HTTP version là tầng vận chuyển; gRPC còn có quy ước RPC, message, status và công cụ riêng.

**Resolve được tên `orders` là đã biết sẽ gọi thủ tục nào chưa?** Chưa. Resolver tìm endpoint; hợp đồng RPC còn phải chọn đúng service/program, version và procedure.

**Có thể gửi `char *` hay file descriptor nguyên dạng để server dùng không?** Không. Địa chỉ và descriptor thuộc tiến trình client; protocol phải mang dữ liệu hoặc handle có ý nghĩa với server, kèm độ dài và quyền truy cập cần thiết.

**Với XDR `string "cat"`, trường độ dài là 3 hay 4? Byte `00` cuối có được tính vào độ dài không?** Độ dài là 3 byte ASCII; byte `00` thứ tư chỉ là padding để tổng độ dài đạt bội số của bốn, không phải byte nội dung hay ký tự NUL kết thúc.

**Muốn phục vụ browser có bắt buộc bỏ gRPC backend không?** Không. Có thể dùng lớp chuyển đổi hoặc cung cấp HTTP API riêng, nhưng cần tính chi phí triển khai và giới hạn.

**TCP ACK có xác nhận thanh toán hoặc transaction đã hoàn tất không?** Không. Nó xác nhận byte ở tầng transport. RPC response và contract ứng dụng mô tả kết quả operation; sau timeout hoặc response bị mất, hãy tra operation key/status ổn định thay vì suy ra rollback.

**TCP sequence number, HTTP/2 stream ID, tên RPC, idempotency key và trace ID có phải cùng một request ID không?** Không. Chúng lần lượt nhận diện vị trí byte, một stream transport, loại thao tác, một tác vụ nghiệp vụ qua nhiều lần thử, và một trace phục vụ chẩn đoán. Chỉ key do ứng dụng định nghĩa mới mang nghĩa khử trùng lặp, và chỉ khi server thực thi quy tắc đó.

**Counter hai bit đã quay về `0`; vì sao bản `seq=0` cũ nguy hiểm?** Khi server mong `0`, chỉ nhìn counter thì bản cũ và request mới có cùng danh tính. Cần thêm thế hệ hoặc quy tắc về thời gian sống/cửa sổ sequence để không tái sử dụng ID khi bản cũ còn có thể tới.

## Nguồn

- [gRPC Microservices in Go, Chương 1: Introduction to Go gRPC microservices](https://www.manning.com/books/grpc-microservices-in-go), physical PDF trang 20–30; gồm Hình 1.1 và ví dụ Checkout gọi Payment. Sách giới thiệu tình huống dùng; các bảo đảm wire-level/implementation bên dưới được đối chiếu với tài liệu chính thức.
- [Khái niệm cốt lõi của gRPC](https://grpc.io/docs/what-is-grpc/core-concepts/): service definition, stub được sinh, bốn kiểu RPC và phạm vi bảo toàn thứ tự message.
- [Deadline](https://grpc.io/docs/guides/deadlines/), [retry](https://grpc.io/docs/guides/retry/), [mã status](https://grpc.io/docs/guides/status-codes/) và [metadata](https://grpc.io/docs/guides/metadata/) của gRPC: propagation deadline/cancellation, ranh giới retry, lỗi của operation và phạm vi metadata.
- [Hướng dẫn ngôn ngữ proto3 của Protocol Buffers](https://protobuf.dev/programming-guides/proto3/): schema, field identifier, code được sinh và ràng buộc tương thích.
- [RFC 9113 về HTTP/2](https://www.rfc-editor.org/rfc/rfc9113.html) và [mapping gRPC trên HTTP/2](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md): framing ở tầng dưới và mapping transport; xem thêm [bài HTTP/2](/vi/notes/network/http2-framing-streams-and-flow-control/).

## Đọc thêm

[OSTEP, “Distributed Systems”](https://pages.cs.wisc.edu/~remzi/OSTEP/dist-intro.pdf), §§48.3–48.5 ở bản online v1.10 (PDF v0.91 trong folder `book-os-network` gọi là chương 47, §§47.3–47.5); [ONC RPC RFC 5531 §§5–6](https://www.rfc-editor.org/rfc/rfc5531.html#section-5); [XDR RFC 4506](https://www.rfc-editor.org/rfc/rfc4506.html); [RFC 1982, §§2–5 về phép toán trên serial number](https://www.rfc-editor.org/rfc/rfc1982.html). RFC 1982 là ví dụ về serial number của DNS, không phải đặc tả RPC. Đối chiếu API: [gRPC-Web](https://github.com/grpc/grpc-web), [gRPC-Gateway](https://github.com/grpc-ecosystem/grpc-gateway), [HTTP/2 RFC 9113](https://www.rfc-editor.org/rfc/rfc9113).

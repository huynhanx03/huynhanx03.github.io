---
title: "Vòng đời một lời gọi gRPC: từ stub đến status"
category: "Network"
tags: ["grpc", "protobuf", "http2", "metadata", "status", "network"]
description: "Theo một unary RPC từ phương thức client được sinh, qua HTTP/2 và handler, đến headers, trailers và kết quả nghiệp vụ."
updated: 2026-11-27
translationKey: "network/grpc-call-lifecycle-metadata-and-status"
sources:
  - title: "gRPC Microservices in Go, Chương 1, trang PDF vật lý 20–30; Chương 2, trang PDF vật lý 44–45; Chương 3, trang PDF vật lý 48–63"
    url: "https://www.manning.com/books/grpc-microservices-in-go"
  - title: "gRPC Core Concepts: RPC lifecycle"
    url: "https://grpc.io/docs/what-is-grpc/core-concepts/"
  - title: "gRPC over HTTP/2 protocol"
    url: "https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md"
  - title: "gRPC Metadata guide"
    url: "https://grpc.io/docs/guides/metadata/"
  - title: "gRPC Status Codes"
    url: "https://grpc.io/docs/guides/status-codes/"
  - title: "gRPC-Go metadata package"
    url: "https://pkg.go.dev/google.golang.org/grpc/metadata"
  - title: "gRPC-Go API"
    url: "https://pkg.go.dev/google.golang.org/grpc"
  - title: "gRPC-Go status package"
    url: "https://pkg.go.dev/google.golang.org/grpc/status"
  - title: "gRPC Authentication guide"
    url: "https://grpc.io/docs/guides/auth/"
---

Trong ứng dụng Go, ta gọi một phương thức trông giống lời gọi hàm:

~~~go
reply, err := client.ConfirmOrder(ctx, request)
~~~

Nhưng client và server có thể ở hai máy khác nhau. Giữa hai dòng code là một lời gọi qua mạng: client chọn method, mã hóa request, gửi metadata và message; server nhận, tìm handler, chạy nghiệp vụ rồi gửi response cùng status. Muốn đọc log hoặc xử lý lỗi đúng, ta cần theo dõi từng lớp thay vì coi lời gọi này như một hàm trong cùng tiến trình.

Bài này đi trọn một unary RPC từ generated stub tới handler và trailers. Nó nối [luồng byte TCP](/vi/notes/network/tcp-service-byte-stream/), [các frame và stream HTTP/2](/vi/notes/network/http2-framing-streams-and-flow-control/), [ranh giới giữa HTTP API và RPC](/vi/notes/network/api-communication/) với [schema Protobuf và mã Go được sinh](/vi/notes/network/grpc-protobuf-schema-and-evolution/). Bài trước giải thích vì sao timeout không chứng minh thao tác nghiệp vụ chưa chạy; ở đây ta theo dõi nơi status và metadata xuất hiện trong chính vòng đời lời gọi.

## Một phương thức giống hàm local nhưng có thêm nhiều ranh giới

Giả sử Checkout gọi Order để xác nhận đơn có mã `ord-741`. Trong tiến trình Checkout, mã Go gọi một method trên client stub. Stub giúp chương trình gọi API bằng kiểu dữ liệu và tên phương thức quen thuộc; nó không biến lời gọi thành thao tác local. Request vẫn phải qua runtime gRPC, một HTTP/2 stream, mạng và handler ở server.

Có thể hình dung đường đi như sau:

~~~text
ứng dụng client
  → generated client stub
  → gRPC client runtime
  → HTTP/2 stream
  → gRPC server runtime
  → method dispatcher
  → handler nghiệp vụ
  → gRPC server runtime
  → HTTP/2 response và trailers
  → client runtime
  → ứng dụng client
~~~

Một lời gọi có thể thất bại ở nhiều điểm khác nhau: chưa kết nối được, deadline hết, server không tìm thấy method, xác thực bị từ chối, handler trả lỗi, hoặc response không đến được client. Mỗi lớp chỉ biết phần sự việc mà nó quan sát được. Vì thế, lỗi client nhận được là kết quả của RPC từ phía client; nó không luôn trả lời được database đã commit hay chưa.

## Hợp đồng chọn method nào ở server?

File `.proto` định nghĩa service và method. Ví dụ rút gọn:

~~~protobuf
syntax = "proto3";

package shop.order.v1;

service OrderService {
  rpc ConfirmOrder(ConfirmOrderRequest) returns (ConfirmOrderResponse);
}

message ConfirmOrderRequest {
  string order_id = 1;
}

message ConfirmOrderResponse {
  bool confirmed = 1;
}
~~~

Khi sinh mã Go, plugin tạo client API để gọi method và server API mà ứng dụng cần triển khai. Runtime gRPC dùng tên đầy đủ của service cùng method để định tuyến lời gọi. Với contract trên, HTTP/2 path thường là:

~~~text
/shop.order.v1.OrderService/ConfirmOrder
~~~

Client không gửi một lệnh SQL hay gọi thẳng hàm Go ở máy chủ. Nó gửi request cho method đã được định nghĩa trong contract. Server phải đăng ký implementation của service; runtime đọc path rồi chuyển request tới đúng method. Nếu service hoặc method không tồn tại ở server đang nhận request, lời gọi có thể kết thúc với status như `UNIMPLEMENTED`. Một tên method được sinh trong Go vì vậy vẫn phụ thuộc vào contract và server runtime ở đầu bên kia.

## Theo một unary RPC qua HTTP/2

Unary RPC có một request message và tối đa một response message. “Một message” ở tầng gRPC không đồng nghĩa “một HTTP/2 frame `DATA`”: một message có thể bị chia qua nhiều frame, hoặc một frame có thể chứa nhiều phần dữ liệu. Ranh giới message do lớp gRPC tạo; HTTP/2 cung cấp các frame và stream để chuyển byte.

| Bước | Điều xảy ra | Lớp đang quyết định điều gì? |
| --- | --- | --- |
| 1. Gọi stub | Ứng dụng gọi `ConfirmOrder(ctx, request)` và có thể truyền deadline, metadata, interceptor, call options. | API client bắt đầu một RPC có tên và dữ liệu xác định. |
| 2. Chuẩn bị request | Stub/runtime mã hóa message Protobuf và gắn thông tin call vào HTTP/2 headers. | Protobuf định dạng payload; runtime gRPC đóng gói lời gọi. |
| 3. Gửi request | Client mở hoặc dùng lại connection, tạo stream, gửi `HEADERS` rồi `DATA`. | HTTP/2 quản lý stream/frame; TCP chuyển byte có thứ tự trên connection. |
| 4. Dispatch | Server runtime đọc path, tạo context cho handler, giải mã request rồi gọi implementation đã đăng ký. | gRPC runtime chọn method; handler quyết định nghiệp vụ. |
| 5. Chạy nghiệp vụ | Handler xác thực, kiểm tra trạng thái đơn và gọi service/database cần thiết. | Ứng dụng quyết định có được xác nhận và tác dụng phụ nào được ghi. |
| 6. Hoàn tất RPC | Server gửi response message nếu có, rồi status cùng trailing metadata; lỗi tức thời có thể dùng trailers-only. | gRPC status mô tả kết quả lời gọi ở ranh giới RPC. |
| 7. Trả về client | Client runtime đọc response/trailers, chuyển status thành kết quả hoặc error trong Go. | Ứng dụng client diễn giải status và quyết định bước tiếp. |

HTTP/2 request thường mang `:method` = `POST`, path của method, content type gRPC và có thể có `grpc-timeout`. Sau đó `DATA` frames mang message đã được đóng khung: một byte cờ nén, bốn byte độ dài theo thứ tự big-endian, rồi payload. Cờ nén bằng 0 nghĩa là message không nén; nếu nén, runtime dùng encoding đã khai báo. Đây là envelope của gRPC; bên trong payload vẫn là wire format Protobuf. Xem [đặc tả gRPC over HTTP/2](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md) và bài về [frame, stream, flow control của HTTP/2](/vi/notes/network/http2-framing-streams-and-flow-control/).

Các HTTP/2 frame không nhất thiết trùng ranh giới message gRPC. Receiver phải ghép byte từ stream để đọc đủ envelope, rồi mới biết message kết thúc ở đâu. Điều này giống bài học từ TCP: ứng dụng nhận một luồng byte, không được giả định một lần đọc tương ứng đúng một request. Runtime gRPC lo việc ghép và phân tích frame/message; handler nhận message đã giải mã theo kiểu Go.

## Headers, messages và trailers mang những loại thông tin khác nhau

Trong một response thông thường, server gửi initial headers, có thể gửi response message trong `DATA`, rồi kết thúc bằng HTTP/2 `HEADERS` chứa gRPC trailers. Có thể có trailers-only nếu server từ chối hoặc kết thúc lời gọi trước khi gửi response headers/message.

~~~text
Client                                      Server
  |--- HEADERS: method, timeout, metadata --->|
  |--- DATA: request message ---------------->|
  |                                           | runtime dispatches method
  |                                           | handler runs
  |<-- HEADERS: initial response metadata ----|
  |<-- DATA: response message ----------------|
  |<-- HEADERS: grpc-status + trailers -------|
~~~

Ba phần này không thay thế cho nhau:

| Phần | Thường được gửi lúc nào? | Ví dụ thông tin |
| --- | --- | --- |
| Request headers | Trước message đầu tiên của client | Path method, deadline, token xác thực, trace context |
| Response headers | Trước response message đầu tiên | Request ID do server tạo, phiên bản xử lý |
| Response message | Sau khi handler tạo kết quả và runtime mã hóa | Trạng thái đơn, dữ liệu cần cho caller |
| Trailers | Khi server kết thúc RPC | `grpc-status`, mô tả lỗi, metadata kết thúc như vùng xử lý |

Theo binding gRPC over HTTP/2, server phải gửi status cuối trong trailers, kể cả khi mã là `OK`; lỗi xảy ra sớm có thể được trả dưới dạng trailers-only. HTTP/2 field `:status` thường mang giá trị 200 kể cả khi RPC thất bại; ứng dụng phải đọc `grpc-status` ở trailers để biết lời gọi thành công hay lỗi. `:status` = 200 không có nghĩa handler xác nhận thành công. Giá trị `grpc-status` trên wire là số thập phân: 0 là `OK`, 5 tương ứng `NOT_FOUND`. Các mã khác như `UNAUTHENTICATED` hoặc `UNAVAILABLE` biểu thị loại kết quả RPC tương ứng.

Nếu connection bị reset trước khi client đọc trailers, client không có status cuối do server gửi để xác nhận. Runtime có thể tạo status từ lỗi transport, nhưng ứng dụng vẫn không biết chắc handler đã bắt đầu hay đã commit tác dụng phụ chưa. Một response HTTP/2 không phải gRPC hợp lệ cũng có thể khiến runtime tổng hợp lỗi thay cho status gRPC. Do đó, hãy đọc status qua API gRPC; đừng suy luận từ việc socket đóng bình thường hay từ mã HTTP đơn lẻ.

## Metadata là kênh phụ của lời gọi

Metadata gắn với một RPC nhưng nằm ngoài protobuf request/response message. Nó thường mang thông tin điều khiển hoặc chẩn đoán như credential, trace context, request ID, hoặc một giá trị phục vụ policy. gRPC truyền metadata bằng HTTP/2 headers và trailers.

Tên metadata là chuỗi ASCII không phân biệt hoa thường và không được bắt đầu bằng tiền tố grpc- vì tiền tố đó dành cho gRPC. Giá trị thường là text; metadata nhị phân dùng key kết thúc bằng `-bin`. Một lời gọi có thể có nhiều giá trị cùng key. Metadata có giới hạn kích thước ở server/client; đừng dùng nó để chuyển payload lớn vốn nên nằm trong message.

Metadata giúp mang thông tin xuyên qua ranh giới RPC, nhưng không tự xác thực thông tin đó. Client có thể gửi `x-user-id: admin`; server không được coi đó là danh tính đã chứng minh. Hãy xác minh credential, rồi lấy principal từ kết quả xác thực. Trace ID giúp nối log/span nhưng không chứng minh request đáng tin, đã chạy đúng một lần hay đã commit. Với thông tin xác thực, dùng TLS và cơ chế credentials/interceptor phù hợp; không ghi token thô vào log.

## Gửi và đọc metadata trong Go

Client có thể thêm metadata vào context đi ra bằng gói `google.golang.org/grpc/metadata`; server đọc metadata đi vào từ context của handler. Hai đoạn trong ví dụ là hai phía của cùng RPC, không chạy tuần tự trên một `ctx` duy nhất. Import và phần khai báo biến xung quanh được lược bỏ:

~~~go
// Phía client.
clientCtx = metadata.AppendToOutgoingContext(
    clientCtx,
    "x-trace-id", traceID,
    "authorization", "Bearer "+token,
)

// Phía server: handler nhận serverCtx từ RPC đi vào.
incoming, hasMetadata := metadata.FromIncomingContext(serverCtx)
if !hasMetadata {
    // Nếu metadata là tùy chọn, tiếp tục như một metadata map rỗng.
}
traceIDs := incoming.Get("x-trace-id")
if len(traceIDs) == 0 {
    // Key thiếu có được chấp nhận hay không tùy contract của ứng dụng.
}
if len(traceIDs) > 1 {
    // Từ chối hoặc chọn giá trị theo contract của ứng dụng.
}
~~~

Đoạn server minh họa cách lấy metadata và kiểm tra đầu vào; việc xác thực token phải thực sự kiểm tra credential, không chỉ kiểm tra có key `authorization` hay không. Trong code thật, không nên ép lỗi thiếu trace ID thành `UNAUTHENTICATED` nếu trace ID không phải credential; chọn status theo ý nghĩa lỗi và contract API. Ví dụ này cố ý làm rõ hai việc riêng: dữ liệu metadata phải được đọc có kiểm tra, còn danh tính phải được xác thực bằng cơ chế dành cho xác thực. Bearer token trong đoạn code chỉ minh họa dữ liệu call; khi triển khai thật, hãy gửi credential qua kênh TLS bằng cơ chế credentials phù hợp thay vì tự quản lý token tùy tiện trong code ứng dụng.

`metadata.FromIncomingContext` trả về metadata cùng một boolean cho biết context có metadata hay không; điều đó chưa cho biết key `x-trace-id` có tồn tại. `Get` trả về một slice, có thể rỗng nếu key vắng mặt. Hãy kiểm tra cả việc metadata được gắn và từng giá trị theo contract ứng dụng.

Trong gRPC-Go, `metadata.AppendToOutgoingContext` thêm cặp key/value vào context; `metadata.FromIncomingContext` lấy metadata ở server. Với unary RPC, client có thể dùng `grpc.Header(&headers)` và `grpc.Trailer(&trailers)` để nhận hai nhóm metadata phản hồi. Server dùng `grpc.SetHeader` để đặt initial response headers và `grpc.SetTrailer` để thêm metadata cuối. Headers thường được gửi khi runtime gửi response đầu tiên hoặc khi server chủ động flush; trailers được gửi lúc RPC kết thúc. Nếu cần một header xuất hiện sớm để client xử lý trước message, server có thể chủ động gửi header. Các API này là kênh phụ, không thay đổi dữ liệu nghiệp vụ trong protobuf.

Đừng đặt cùng một dữ liệu bắt buộc một nửa trong protobuf và một nửa trong metadata nếu handler không thể xử lý hợp đồng một cách rõ ràng. Ví dụ, `order_id` dùng để xác định đơn nên nằm trong request message; trace ID phù hợp hơn với metadata. Tách như vậy làm schema dễ hiểu và giúp logging/interceptor xử lý thông tin xuyên suốt mà không phải sửa mọi message.

## Status mô tả lời gọi, không phải bản ghi nghiệp vụ

gRPC trả về status cho mỗi RPC. Server application có thể chọn status cho lỗi nghiệp vụ; thư viện cũng có thể tạo một số status khi gặp lỗi ở tầng gRPC hoặc transport. Bởi vậy, một error từ Go client thường mang status code, nhưng không phải mọi status đều có cùng nguyên nhân hay cách retry.

Trong Go, `status.Code(err)` lấy mã từ lỗi gRPC để client có thể rẽ nhánh theo contract. Hàm này trả về UNKNOWN khi lỗi không mang một gRPC status đã biết; đừng biến mọi lỗi thành cùng một lần retry. Giả sử log đã được import và err đã được trả về từ client stub. Đoạn dưới chỉ ghi mã để phân loại, không ghi message có thể chứa dữ liệu nhạy cảm:

~~~go
if err != nil {
    code := status.Code(err)
    log.Printf("ConfirmOrder RPC failed: %v", code)
}
~~~

| Một số status thường gặp | Có thể diễn giải như | Trước khi retry cần hỏi |
| --- | --- | --- |
| `INVALID_ARGUMENT` | Request không thỏa contract đầu vào | Client đã sửa dữ liệu chưa? |
| `NOT_FOUND` | Đối tượng được yêu cầu không tồn tại hoặc không được trả lộ | Có đúng ID và đúng tenant không? |
| `UNAUTHENTICATED` | Credential thiếu hoặc không hợp lệ | Client cần lấy credential hợp lệ nào? |
| `PERMISSION_DENIED` | Caller đã được nhận diện nhưng không được phép | Quyền có thay đổi không? |
| `FAILED_PRECONDITION` | Trạng thái hiện tại chưa cho phép thao tác | Điều kiện hệ thống đã được sửa chưa? |
| `UNAVAILABLE` | Dependency/service hiện không sẵn sàng | Lời gọi có an toàn để thử lại, và có backoff không? |
| `DEADLINE_EXCEEDED` | Thời gian chờ cho RPC đã hết | Tác dụng phụ có thể đã chạy trước lúc hết hạn không? |
| `INTERNAL` | Lỗi không mong đợi bên trong xử lý | Có cần log/correlation và tra operation state không? |

Không chọn status chỉ theo tên gần giống. Ví dụ, lỗi do tài nguyên cạn thường không nên dùng `PERMISSION_DENIED`; `UNAVAILABLE` có thể gợi ý thử lại sau, nhưng không bảo đảm thử lại là an toàn với thao tác ghi. [Bảng status chính thức](https://grpc.io/docs/guides/status-codes/) phân biệt `FAILED_PRECONDITION`, `ABORTED` và `UNAVAILABLE` theo cấp độ điều kiện và nơi caller cần thử lại. Nếu cần retry, kết hợp status với deadline, backoff và hợp đồng idempotency; bài [giao tiếp giữa các API và RPC](/vi/notes/network/api-communication/) theo sâu hơn cách phân biệt attempt, operation và kết quả đã commit.

## Theo dấu một lần ConfirmOrder đến trailers

Giả sử client muốn xác nhận đơn `ord-741`. Nó đặt deadline 800 ms và gửi metadata gồm trace ID `trace-91`. Server chỉ coi `authorization` là danh tính sau khi credential được xác minh. Handler kiểm tra đơn đang ở trạng thái pending.

| Thời điểm | Sự kiện | Client/server biết gì? |
| --- | --- | --- |
| 0 ms | Client gọi generated method `ConfirmOrder` với request chứa `ord-741`. | Client biết mình bắt đầu một RPC; tên method chưa nói operation sẽ commit. |
| 10 ms | Runtime tạo HTTP/2 stream, gửi `HEADERS` có path /shop.order.v1.`OrderService`/`ConfirmOrder`, deadline và metadata; `DATA` mang protobuf request. | HTTP/2 định danh stream; metadata và message là hai phần khác nhau. |
| 35 ms | Server runtime nhận headers và request, tra path trong service đã đăng ký, giải mã message rồi gọi handler. | Runtime đã dispatch đúng method; handler mới bắt đầu kiểm tra nghiệp vụ. |
| 120 ms | Handler xác thực caller, kiểm tra đơn pending, ghi trạng thái confirmed trong transaction và commit. | Tác dụng nghiệp vụ đã bền theo giả định transaction/database của ví dụ. |
| 150 ms | Handler tạo response confirmed=true. Runtime gửi response headers, `DATA` và trailers `grpc-status=0`. | Server đã kết thúc RPC thành công; client có thể nhận kết quả khi stream hoàn tất. |
| 180 ms | Client đọc response và trailers, method Go trả response cùng `err=nil`. | Client biết RPC thành công theo status và có response nghiệp vụ. |

Đây là đường thành công. Các bước 150–180 ms không làm commit; commit đã xảy ra ở bước 120. Nếu client đọc `grpc-status=0`, nó biết lời gọi hoàn tất thành công theo contract RPC. Muốn biết trạng thái đơn hiện tại sau này, hệ thống vẫn phải đọc nguồn dữ liệu nghiệp vụ hoặc có API truy vấn tương ứng.

### Thay một điều kiện: response đến sau deadline

Giữ nguyên request, quyền, handler và transaction; chỉ đổi điều kiện mạng: sau khi server commit ở 120 ms, response bị trì hoãn quá mốc 800 ms của client. Server và client có thể kết luận khác nhau: server hoàn thành handler và gửi status `OK`, còn client hết deadline trước khi nhận response/trailers và trả `DEADLINE_EXCEEDED`. Nếu trailers không đến client, client không quan sát được `grpc-status=0` mà server đã gửi hoặc định gửi.

| Phần được quan sát | Kết quả |
| --- | --- |
| Database/server | Đơn đã được commit thành confirmed. |
| Server-side RPC | Handler có thể kết thúc thành công và runtime gửi status `OK`. |
| Client-side call | Deadline cục bộ đã hết; ứng dụng nhận `DEADLINE_EXCEEDED`. |
| Kết luận an toàn | Không thể kết luận đơn chưa được xác nhận chỉ từ error của client. |

gRPC cho client và server đánh giá kết quả ở từng đầu; kết luận có thể khác nhau vì response đến trễ. Hủy RPC dừng công việc tiếp tục khi ứng dụng/runtime còn có thể dừng, nhưng không tự rollback dữ liệu đã commit. Cũng không phải mọi handler đều dừng ngay khi context bị hủy: code ứng dụng phải kiểm tra `ctx.Done()` và truyền context tới dependency hỗ trợ cancellation. Nếu cần retry thao tác ghi, dùng operation ID/idempotency key theo contract; đừng tạo key mới chỉ để thử lại. Bài [gRPC và ranh giới giữa transport ACK với kết quả nghiệp vụ](/vi/notes/network/api-communication/) có trace sâu hơn về retry sau kết quả chưa rõ.

## Metadata không phải nơi giấu kết quả nghiệp vụ

Metadata có thể mang request ID, trace context, credential, hoặc thông tin vận hành nhỏ gọn. Nó không phải nơi thích hợp để trả kết quả chính như confirmed=true, số lượng đã ghi, hay danh sách các dòng bị từ chối. Những giá trị đó nên nằm trong response message để contract rõ ràng, có kiểu dữ liệu, có mặt trong schema và có thể được kiểm tra tương thích.

Trailers có thể giúp thêm chẩn đoán như vùng xử lý hoặc mã theo dõi. Nhưng client có thể không nhận được trailers khi connection bị ngắt; do đó, không đặt một điều kiện nghiệp vụ bắt buộc vào trailer rồi coi thiếu nó là “không xảy ra”. Metadata cũng có thể đến từ client không đáng tin. Xác thực/ủy quyền phải dựa trên credential đã kiểm tra và chính sách server, không dựa trên một header tùy ý.

Metadata còn tiêu tốn header list trên HTTP/2. Header quá lớn hoặc quá nhiều giá trị có thể bị client/proxy/server giới hạn. Tránh chuyển bearer token dài, JSON lớn hay dữ liệu nhị phân tùy tiện qua metadata. Với binary metadata, key dùng hậu tố `-bin`; runtime xử lý biểu diễn cần thiết ở HTTP/2. Payload nghiệp vụ nên ở message, còn metadata chỉ giữ các thuộc tính call thật sự cần.

## Transport kết thúc bình thường vẫn có thể mang status lỗi?

Có. Một server có thể hoàn tất việc gửi response của HTTP/2 với HTTP status 200, rồi đặt `grpc-status=5`, tương ứng với mã ứng dụng `NOT_FOUND` trong trailers. HTTP/2 stream kết thúc đúng giao thức; nhưng ứng dụng gRPC nhận một RPC không thành công. Tầng HTTP xác nhận định dạng phản hồi HTTP, còn `grpc-status` nói kết quả lời gọi gRPC.

| Quan sát | Có thể kết luận | Chưa thể kết luận |
| --- | --- | --- |
| HTTP/2 response có `:status` 200 | HTTP response dùng status 200 | RPC thành công |
| Trailers có `grpc-status=0` và client nhận đủ response | RPC kết thúc `OK` ở client | Mọi tác dụng ngoài RPC đều bền vững mãi mãi |
| Trailers có `grpc-status` khác 0 | RPC kết thúc với lỗi tương ứng | Không có side effect nào đã xảy ra trước đó |
| Connection đóng trước khi trailers tới client | Client không nhận status cuối từ server | Handler chắc chắn chưa chạy |

Câu trả lời ngắn: **transport có thể kết thúc bình thường nhưng status RPC vẫn báo lỗi**. Ngược lại, connection có thể hỏng trước khi status cuối đến và để lại outcome chưa biết. Luôn phân biệt `:status`, gRPC trailers, Go error và trạng thái nghiệp vụ.

## Tự kiểm tra luồng và kết quả

Một client gọi unary RPC và đọc HTTP/2 `:status=200`. Trong trailers, nó nhận `grpc-status=7` (`PERMISSION_DENIED`). Handler đã ghi một bản audit trước khi phát hiện người gọi không được phép xác nhận đơn.

1. RPC thành công hay thất bại theo gRPC?
2. Có thể kết luận bản ghi audit không tồn tại không?
3. Client có thể coi metadata `x-user-id: admin` là bằng chứng quyền không?

**Lời giải.** RPC thất bại theo gRPC vì `grpc-status=7`, dù HTTP status là 200 và stream kết thúc bình thường. Không thể kết luận bản audit không tồn tại: handler đã ghi nó trước khi trả lỗi, và status không rollback tác dụng phụ. Header `x-user-id` do caller gửi không tự chứng minh danh tính; server phải xác minh credential, rồi tự quyết định quyền và thứ tự ghi audit. Nếu tác dụng phụ phải tuân theo điều kiện phân quyền, kiểm tra quyền trước khi commit thay đổi đó.

## Tài liệu đối chiếu

- [gRPC Core Concepts: lifecycle của unary và streaming RPC](https://grpc.io/docs/what-is-grpc/core-concepts/)
- [gRPC over HTTP/2 protocol](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md)
- [Metadata guide](https://grpc.io/docs/guides/metadata/)
- [Status codes](https://grpc.io/docs/guides/status-codes/)
- [Go metadata package](https://pkg.go.dev/google.golang.org/grpc/metadata)
- [gRPC-Go API](https://pkg.go.dev/google.golang.org/grpc)
- [gRPC-Go status package](https://pkg.go.dev/google.golang.org/grpc/status)
- [Authentication guide](https://grpc.io/docs/guides/auth/)


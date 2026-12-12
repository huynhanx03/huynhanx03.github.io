---
title: "Protobuf schema: đọc wire format và thay đổi hợp đồng an toàn"
category: "Network"
tags: ["grpc", "protobuf", "schema", "compatibility", "network"]
description: "Theo một message từ file .proto tới byte trên dây, mã Go được sinh ra và các phiên bản client-server đang chạy lệch nhau."
updated: 2026-11-27
translationKey: "network/grpc-protobuf-schema-and-evolution"
sources:
  - title: "gRPC Microservices in Go, Chương 2, trang PDF vật lý 31–47; Chương 3, trang PDF vật lý 48–63"
    url: "https://www.manning.com/books/grpc-microservices-in-go"
  - title: "Protocol Buffers: Language Guide (proto3)"
    url: "https://protobuf.dev/programming-guides/proto3/"
  - title: "Protocol Buffers: Encoding"
    url: "https://protobuf.dev/programming-guides/encoding/"
  - title: "Protocol Buffers: Field Presence"
    url: "https://protobuf.dev/programming-guides/field_presence/"
  - title: "Protocol Buffers: Proto Best Practices"
    url: "https://protobuf.dev/best-practices/dos-donts/"
  - title: "Protocol Buffers: ProtoJSON Format"
    url: "https://protobuf.dev/programming-guides/json/"
  - title: "Protocol Buffers: Go Generated Code Guide"
    url: "https://protobuf.dev/reference/go/go-generated/"
  - title: "Protocol Buffers: Style Guide"
    url: "https://protobuf.dev/programming-guides/style/"
  - title: "gRPC Go: Basics tutorial"
    url: "https://grpc.io/docs/languages/go/basics/"
  - title: "GitHub Actions workflow syntax"
    url: "https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax"
  - title: "GitHub Actions GITHUB_TOKEN"
    url: "https://docs.github.com/en/actions/concepts/security/github_token"
  - title: "GitHub Actions Secure Use"
    url: "https://docs.github.com/en/actions/reference/security/secure-use"
  - title: "Go Modules Reference"
    url: "https://go.dev/ref/mod"
---

Một API có thể có client đang chạy bản cũ trong khi server đã được cập nhật. Cả hai vẫn trao đổi được nếu hiểu cùng một cấu trúc dữ liệu, nhưng “đọc được byte” chưa chắc có nghĩa là cùng hiểu nghiệp vụ. Ta cần biết mỗi trường được nhận diện bằng gì, giá trị vắng mặt khác giá trị mặc định ra sao, và lúc nào một thay đổi chỉ tương thích ở wire format nhưng lại làm đổi hành vi ứng dụng.

Bài này theo một yêu cầu cập nhật đơn hàng từ file `.proto` đến byte được giải mã ở server. Nó nối [luồng byte TCP](/vi/notes/network/tcp-service-byte-stream/) với [cách gRPC dùng HTTP API và RPC](/vi/notes/network/api-communication/), rồi tập trung vào schema Protobuf, mã Go được sinh và tương thích giữa các phiên bản. Frame và stream HTTP/2 đã được giải thích trong bài [HTTP/2 framing, stream và flow control](/vi/notes/network/http2-framing-streams-and-flow-control/).

## Hợp đồng tồn tại lâu hơn một lần deploy

Giả sử dịch vụ Order nhận yêu cầu cập nhật đơn. Hôm nay client chỉ gửi mã đơn; tháng sau, sản phẩm muốn cho phép cập nhật lời nhắn giao hàng. Client và server không được nâng cấp cùng một thời điểm: client cũ có thể còn chạy sau khi server mới đã lên, còn một server cũ có thể vẫn nhận request trong lúc client mới đang được phát hành.

File `.proto` là bản mô tả chung để sinh kiểu dữ liệu và giao diện RPC. Nó không phải chính request đang chạy, không chứa logic kiểm tra nghiệp vụ, và cũng không làm mọi consumer tự cập nhật cùng lúc. Cần tách ba việc:

| Thành phần | Nó quyết định điều gì? | Nó không tự bảo đảm điều gì? |
| --- | --- | --- |
| Schema `.proto` | Tên message, field number, field type, presence và chữ ký RPC | Mọi phiên bản đã triển khai đều dùng schema giống nhau |
| Mã sinh từ schema | Kiểu Go, hàm marshal/unmarshal, client stub và server interface | Nghiệp vụ hợp lệ, quyền truy cập hay rollout tương thích |
| Ứng dụng đang chạy | Cách diễn giải request, kiểm tra dữ liệu và ghi thay đổi | Client đã nhận mã sinh mới chỉ vì server đã đổi |

Trong gRPC, tên package, service và method còn tạo nên định danh RPC đầy đủ. Vì vậy, schema không chỉ là danh sách field trong message. Bài này chủ yếu theo dõi field và message; đổi tên package, service hoặc method cũng cần quản lý phiên bản vì client có thể gọi một đường dẫn RPC khác.

Tên `v1` trong package giúp phân biệt một thế hệ contract, nhưng không phải lời giải cho mọi lần sửa schema. Field mới có default hợp lý thường có thể thêm vào v1; thay đổi thật sự phá cách parse hoặc ý nghĩa API có thể cần một contract v2. Khi đó, server thường phải phục vụ hai phiên bản trong thời gian client chuyển đổi, theo dõi consumer cũ và chỉ gỡ v1 sau khi có bằng chứng không còn người gọi. Chỉ thêm chữ `v2` mà không giữ lộ trình tương thích cũng không làm việc nâng cấp tự an toàn.

## Từ file .proto đến kiểu dữ liệu Go

Tên field thường viết `lower_snake_case`, chẳng hạn `user_id`. Đây là quy ước để schema nhất quán giữa nhiều ngôn ngữ, không phải yêu cầu rằng compiler chỉ chấp nhận kiểu chữ đó. Mã Go sinh chuyển tên sang kiểu Go, nên `user_id` trở thành `UserId`. Hãy chọn tên dễ đọc trong `.proto` và kiểm tra API mà từng ngôn ngữ tạo ra.

Một message có các field mang số riêng:

```protobuf
syntax = "proto3";

package shop.order.v1;

option go_package = "example.com/shop/order/v1;orderv1";

message UpdateOrderRequest {
  string order_id = 1;
}

message UpdateOrderResponse {
  bool updated = 1;
}

service OrderService {
  rpc UpdateOrder(UpdateOrderRequest) returns (UpdateOrderResponse);
}
```

`package shop.order.v1` đặt tên trong không gian Protobuf. `go_package` chỉ định import path và package Go dùng cho mã sinh. Hai tên này phục vụ hai mục đích khác nhau; đổi một tên không tự động đổi tên còn lại theo cách an toàn cho mọi client.

Trình biên dịch `protoc` đọc schema rồi gọi plugin để tạo mã theo ngôn ngữ. Trong Go, `protoc-gen-go` sinh phần message và `protoc-gen-go-grpc` sinh phần giao diện/client gRPC. Với `paths=source_relative`, hai lệnh ghi file theo thư mục tương đối của file `.proto` đầu vào:

```sh
protoc -I . \
  --go_out=. --go_opt=paths=source_relative \
  --go-grpc_out=. --go-grpc_opt=paths=source_relative \
  order/v1/order.proto
```

Thông thường ta nhận được `order.pb.go` cho message Protobuf và `order_grpc.pb.go` cho client/server gRPC. Hãy sửa `.proto` làm nguồn, rồi chạy lại bước sinh mã; sửa tay file sinh sẽ bị mất ở lần sinh tiếp theo và khiến mã không còn khớp hợp đồng.

Ví dụ này giả định Go module root là `example.com/shop` và file đầu vào nằm ở `order/v1/order.proto`; vì thế import path trong `go_package` khớp với thư mục mà `source_relative` tạo mã.

`.proto` → `protoc` và plugin → mã message cùng API client/server → ứng dụng biên dịch với một phiên bản contract → marshal/unmarshal theo wire format.

Mã sinh giúp hai phía gọi và đọc message nhất quán với một phiên bản schema. Nó không biết một client khác đang dùng bản nào, cũng không kiểm tra rằng field mới có cùng ý nghĩa ở hai dịch vụ.

## Một field trở thành byte như thế nào?

### Field đơn và field lặp

Field **singular** chứa tối đa một giá trị. Field **repeated** chứa từ không đến nhiều giá trị; thứ tự phần tử được giữ nguyên khi serialize và parse. Vì vậy `repeated Item items = 2` mô tả một danh sách sản phẩm, kể cả danh sách rỗng.

Đừng gọi field singular mặc định là “bắt buộc”. Proto3 đã bỏ `required`: một scalar không có `optional` có thể vắng mặt trên wire và khi đọc thường hiện ra giá trị mặc định như `0`, `false` hoặc chuỗi rỗng. Nếu nghiệp vụ cần phân biệt “không gửi” với “gửi giá trị mặc định”, dùng presence tường minh như `optional` và định nghĩa rõ cách xử lý ở API. `repeated` cũng không có trạng thái “danh sách được gửi nhưng rỗng” riêng.

Wire format của Protobuf không gửi tên field như `order_id`. Mỗi field hiện diện được mã hóa thành một tag cùng dữ liệu. Tag gộp field number với wire type:

```text
tag = (field_number << 3) | wire_type
```

Ba bit thấp biểu diễn wire type; các bit còn lại nhận diện field number. Với `string order_id = 1`, wire type là `2` vì chuỗi được mã hóa theo dạng length-delimited. Tag bằng `(1 << 3) | 2 = 10`, tức byte hex `0A`.

Nếu `order_id` bằng `"A7"`, phần dữ liệu gồm độ dài `02` rồi hai byte UTF-8 `41 37`. Toàn bộ field có thể viết là:

```text
0A 02 41 37
│  │  └──── hai byte "A7"
│  └─────── độ dài dữ liệu
└────────── field 1, wire type 2
```

Với `int32 number = 1` có giá trị 150, byte là `08 96 01`: `08` là tag của field 1 với wire type varint; `96 01` là varint biểu diễn 150. Mỗi byte varint dùng bảy bit làm payload và bit cao nhất báo còn byte kế tiếp hay không. Các nhóm bảy bit được đọc theo thứ tự little-endian.

Hình 3.1 cho `int64 user_id = 1` giá trị `65`. Tag là `(1 << 3) | 0 = 8`, tức `08`; varint của 65 vừa trong một byte là `41`. Toàn bộ field là `08 41`. Ví dụ này cho thấy tag và giá trị được mã hóa liền nhau, không có một khối metadata riêng ở đầu message.

Hình 3.2 dùng `user_id = 21567`, field số 2. Ta tính tag trước: `(2 << 3) | 0 = 16`, tức `10` trong hệ hex. Giá trị `21567` được tách từ nhóm 7 bit thấp đến cao: `0111111`, `0101000`, `0000001`. Hai nhóm đầu còn byte theo sau nên bật bit tiếp tục; varint thành `BF A8 01`. Toàn bộ field là `10 BF A8 01`. Đọc từng byte cho thấy ba việc tách biệt: tag xác định field và wire type, bit cao nhất nối các byte varint, bảy bit còn lại mang dữ liệu. Không đảo thứ tự các byte thành big-endian.

Các wire type thông dụng cho biết bộ giải mã nên đi qua dữ liệu thế nào:

| Wire type | Tên | Ví dụ thường gặp |
| --- | --- | --- |
| `0` | Varint | `int32`, `int64`, `uint32`, `uint64`, `sint32`, `sint64`, `bool`, enum |
| `1` | 64-bit | `fixed64`, `sfixed64`, `double` |
| `2` | Length-delimited | `string`, `bytes`, message lồng nhau, repeated scalar dạng packed |
| `5` | 32-bit | `fixed32`, `sfixed32`, `float` |

Wire type cho biết cách tìm hết giá trị field kế tiếp, chứ không đủ để biết ý nghĩa ứng dụng. `string`, message lồng nhau và dãy số packed cùng dùng wire type `2`; schema mới phải cung cấp kiểu và ý nghĩa mà wire format không mang theo.

Chọn kiểu số cũng ảnh hưởng kích thước. Varint thường gọn với số nhỏ, nhưng số âm của `int32`/`int64` có thể tốn nhiều byte vì được mở rộng dấu; `sint32`/`sint64` dùng ZigZag để các số âm gần 0 có dạng varint ngắn hơn. `fixed32`, `fixed64`, `float` và `double` có độ dài cố định. Không có lựa chọn nào luôn nhỏ nhất: cần xét miền giá trị, số lần field xuất hiện và chi phí thực tế.

Field number từ `1` đến `15` thường dùng một byte cho tag; từ `16` đến `2047` dùng hai byte. Số nhỏ giúp tiết kiệm một ít byte ở mỗi lần field được gửi, nên có thể dành các số đầu cho field xuất hiện thường xuyên. Đây không phải vùng số được Protobuf giữ sẵn cho ta. Số field hợp lệ tối đa là `536,870,911`; dải `19,000–19,999` được dành cho phần triển khai Protobuf.

Ví dụ hình trong sách gọi phần tag là “metadata”. Cách nhìn chính xác hơn là mỗi field trên wire có tag và payload của nó; message không có một khối metadata chung đứng trước tất cả dữ liệu.

## Field number là danh tính trên wire

Khi parser đọc tag `0A`, nó biết đây là field số 1, wire type 2. Nó không thấy chữ `order_id`. Tên field giúp người đọc, mã sinh và định dạng JSON; field number giúp hai bộ giải mã nhận ra giá trị nhị phân.

Vì vậy, không đổi số của field đang dùng để “sắp xếp schema cho đẹp”. Nếu `order_id = 1` đổi thành `order_id = 5`, client cũ vẫn gửi tag của field 1. Server mới chờ field 5 sẽ coi field 1 là field chưa biết; giá trị `order_id` vắng mặt trong message sau khi parse. Dữ liệu có thể bị bỏ qua mà không tạo lỗi cú pháp.

Nếu đổi số để thay một field, thực chất ta xóa một wire identity rồi tạo một identity khác. Những byte cũ vẫn có thể nằm trong queue, log, cache, file hoặc một consumer chưa nâng cấp. Nếu số cũ được dùng lại cho ý nghĩa mới, bộ giải mã có thể chấp nhận byte cũ như một giá trị hợp lệ nhưng gán cho sai khái niệm. Đây là lý do field number phải được xem như danh tính lâu dài.

## Vắng mặt khác với giá trị mặc định

Giá trị Protobuf không phải lúc nào cũng cho biết client có gửi field hay không. Với scalar proto3 không khai báo `optional`, API thường chỉ nhìn thấy giá trị: `0`, `false` hoặc chuỗi rỗng. Khi marshal, giá trị mặc định có thể bị lược khỏi wire. Sau khi parse, ta không phân biệt được “client cố ý gửi 0” với “client không có field này”.

`optional` theo dõi presence cho scalar:

```protobuf
message UpdateOrderRequest {
  string order_id = 1;
  optional string delivery_note = 2;
}
```

Compiler phải hỗ trợ explicit presence của proto3: hướng dẫn hiện hành yêu cầu `protoc` 3.15 trở lên; bản 3.12 cần bật cờ thử nghiệm. Hãy pin compiler/plugin và kiểm tra API presence thật sự được sinh ra, thay vì chỉ dựa vào cú pháp `.proto`.

Trong hợp đồng này, ứng dụng định nghĩa:

- Không gửi `delivery_note`: không sửa lời nhắn hiện tại.
- Gửi `delivery_note = ""`: xóa lời nhắn hiện tại.
- Gửi một chuỗi khác rỗng: thay lời nhắn bằng nội dung mới.

Về wire, absent không có field 2. Nếu cố ý gửi chuỗi rỗng, field hiện diện với tag `12` và độ dài `00`:

```text
Không có field 2:       ...các field trước đó...
Field 2 hiện diện rỗng: ... 12 00
```

Đây là khác biệt nghiệp vụ, không phải chi tiết giao diện. Nếu chỉ đọc getter trả về `""` rồi xóa lời nhắn trong mọi trường hợp, một client cũ không gửi field cũng vô tình xóa dữ liệu.

Message lồng nhau có presence; repeated và map thường chỉ cho biết danh sách/bản đồ rỗng hay có phần tử, không cho biết client có gửi một danh sách rỗng tường minh hay không. Khi thiết kế update/patch, hãy quyết định rõ từng field: bỏ qua, đặt về mặc định, hay xóa. Đừng suy ra ba hành động này từ cùng một giá trị mặc định.

## Gọi tên hai hướng tương thích

Trong bài này, “đọc” là parse một message đã được serialize:

- **Tương thích ngược (backward):** reader mới đọc được message do writer cũ tạo.
- **Tương thích xuôi (forward):** reader cũ đọc được message do writer mới tạo.
- **Tương thích wire:** parser nhận dạng cấu trúc byte đủ để parse; khái niệm này chưa nói ứng dụng hiểu đúng nghiệp vụ hay giữ được mọi field.
- **Tương thích ứng dụng:** code vẫn biên dịch/chạy đúng với hành vi và quy tắc validation mà consumer dựa vào.

Các tổ chức đôi khi dùng “backward/forward” theo chiều triển khai khác nhau. Bài này luôn nói rõ writer nào và reader nào để ta không phải đoán chiều từ tên gọi.

Thêm field mới thường cho phép parser cũ bỏ qua tag lạ và parser mới đọc message cũ thiếu field. Nhưng parser không báo lỗi không có nghĩa reader hiểu yêu cầu mới. Ví dụ sách ở pp.60–61 thêm `vat` vào `CreatePaymentRequest`: server mới phải xử lý client cũ không gửi field; client mới gọi server cũ có thể được parse bình thường trong khi server bỏ qua `vat` và vẫn dùng chính sách tính thuế cũ. Vì vậy, “parse thành công” không đồng nghĩa “tính năng mới đã được áp dụng”.

Ví dụ trong sách viết `float64`, nhưng `.proto` phải dùng `double`. Với proto3 scalar không có presence tường minh, `req.Vat == 0` có thể là field bị thiếu hoặc mức thuế 0 được gửi có chủ ý. Điều kiện `if req.Vat > 0` chỉ đúng nếu miền nghiệp vụ đảm bảo thuế luôn dương; nó không phải cách tổng quát để phát hiện field bị thiếu. Nếu server cần phân biệt hai trường hợp, khai báo `optional double vat = 2` và kiểm tra presence. Nếu thuế là quy tắc do server sở hữu, an toàn hơn là server tự tính thay vì tin một giá trị do client mới gửi.

Khi triển khai, cập nhật server để chấp nhận cả request cũ và mới trước. Sau đó mới bật client gửi field. Nếu phải giữ đồng thời nhiều thế hệ, định nghĩa default, xác thực miền giá trị, quyền quyết định giá/thuế và hành vi rollback như một phần của API; thay đổi schema một mình không chốt được các quy tắc đó.

## Ví dụ: thêm lời nhắn khi client cũ vẫn chạy

Bản v1 của hợp đồng update chỉ có mã đơn:

```protobuf
message UpdateOrderRequest {
  string order_id = 1;
}
```

Server giữ lời nhắn đã lưu. Ta muốn thêm một cách cập nhật lời nhắn giao hàng mà không buộc mọi client phải phát hành cùng ngày. Bản v2 bổ sung field số 2:

```protobuf
message UpdateOrderRequest {
  string order_id = 1;
  optional string delivery_note = 2;
}
```

Server mới xử lý field theo presence:

```text
Nếu delivery_note vắng mặt:
    giữ nguyên lời nhắn đang lưu
Nếu delivery_note hiện diện, kể cả chuỗi rỗng:
    thay giá trị đang lưu bằng giá trị client gửi
```

Trong Go, cách truy cập presence phụ thuộc API được sinh (Open hay Opaque API). Hãy dùng thao tác presence do mã sinh cung cấp, không chỉ gọi getter rồi suy luận từ `""`. Ý nghĩa nghiệp vụ trong ví dụ không phụ thuộc cách accessor được viết.

| Writer | Reader | Điều xảy ra với `delivery_note` | Kết quả |
| --- | --- | --- | --- |
| Client v1 | Server v2 | Client không thể gửi field 2 | Server thấy absent; theo quy tắc trên thì giữ lời nhắn cũ |
| Client v2 | Server v1 | Field 2 chưa có trong schema server | Server cũ có thể bỏ qua field lạ; lời nhắn mới không được áp dụng |
| Client v2 | Server v2 | Cả hai hiểu field 2 | Có thể giữ, thay hoặc xóa tùy presence và giá trị |

Bước rollout an toàn là đưa server có thể đọc v2 lên trước. Server phải giữ hành vi cũ khi field vắng mặt. Sau đó mới phát hành client gửi field 2. Nếu rollback client, server mới vẫn nhận request v1. Nếu rollback server trước khi client ngừng gửi field 2, request vẫn parse được nhưng tính năng cập nhật lời nhắn tạm thời không có hiệu lực.

### Nếu đổi một điều kiện thì sao?

Giả sử server mới luôn ghi `delivery_note` bằng giá trị getter mà không kiểm tra presence. Client v1 không gửi field nên getter trả về chuỗi rỗng; server xóa lời nhắn cũ dù client chỉ định cập nhật một trường khác. Wire vẫn parse thành công, nhưng cách hiểu ứng dụng sai.

Ta sửa bằng `optional` và quy tắc “absent là giữ nguyên”. Sau đó, nếu client mới gửi field rỗng, server phân biệt được ý định xóa với một request cũ không có field. Thay đổi nằm ở presence và logic update, chứ không nằm ở việc đổi byte transport.

## Đổi tên field khác với đổi số field

Giả sử `string order_id = 1` được đổi tên thành `string id = 1`.

- **Binary wire:** số 1 và wire type vẫn như cũ. Parser có thể đọc cùng byte vì tên không nằm trong tag nhị phân.
- **Go source:** tên field và accessor được sinh thay đổi; consumer đang dùng `OrderId` có thể không biên dịch với mã mới.
- **ProtoJSON:** tên mặc định trong JSON đổi từ `orderId` sang `id`, vì vậy client JSON có thể không còn khớp hợp đồng.
- **Tài liệu và ý nghĩa:** tên mới có thể làm người dùng hiểu field khác đi dù byte không đổi.

Ngược lại, nếu giữ tên `order_id` nhưng đổi số `1` thành `5`, mã nguồn có thể trông giống cũ nhưng byte cũ không còn đi vào field mới. Việc đổi tên và việc đổi số giải quyết hai vấn đề khác nhau; không thể dùng một điều để thay cho điều kia.

## Thay đổi nào cần đánh giá riêng?

Không có một nhãn “tương thích” đủ trả lời mọi trường hợp. Hãy hỏi dữ liệu cũ và mới đi qua loại parser nào, ứng dụng dùng giá trị ra sao, và consumer có dùng JSON hay mã sinh trực tiếp không.

| Thay đổi | Với binary wire | Rủi ro cần xét |
| --- | --- | --- |
| Thêm field mới | Thường đọc qua được theo hai hướng | Reader mới cần hành vi hợp lý khi thiếu field; reader cũ không áp dụng field mới |
| Xóa field | Parser mới thường bỏ qua byte cũ | Không dùng lại số; tính cả dữ liệu lưu trữ và consumer cũ |
| Đổi tên, giữ số | Byte nhị phân có thể parse như trước | Tên Go sinh ra, ProtoJSON, tài liệu và source consumer đổi |
| Đổi field number | Không tương thích | Reader mới không thấy dữ liệu ở số cũ; reader cũ không hiểu số mới |
| Đổi type | Có trường hợp vẫn parse được, nhưng không đồng nghĩa an toàn | Range, dấu, default hoặc wire type có thể làm mất/sai dữ liệu |
| Thêm enum value | Thường tương thích wire | Code consumer có thể có switch không xử lý giá trị mới; nên có nhánh mặc định |
| Đổi repeated thành scalar | Không nên coi là an toàn | Nhiều giá trị có thể bị gộp, bỏ hoặc parse khác dự kiến |
| Thêm/bớt thành viên `oneof` | Có thể làm reader cũ không nhận ra lựa chọn mới | “Không có nhánh nào biết” khác với “client không chọn”; đổi membership dễ mất dữ liệu |

`oneof` biểu diễn các lựa chọn loại trừ nhau trong API đã parse. Nếu nhiều tag thuộc cùng nhóm xuất hiện trên wire, parser dùng quy tắc đọc Protobuf: nhánh xuất hiện sau cùng trong luồng byte sẽ là nhánh đang hoạt động; với message con, dữ liệu có thể được merge theo quy tắc riêng. Không giả định thứ tự serialize cố định để giữ cả hai giá trị.

Một thay đổi `oneof` cần xem cả hai chiều deploy:

| Thay đổi schema | Cặp phiên bản có thể mất ý nghĩa | Điều reader quan sát được |
| --- | --- | --- |
| Thêm nhánh mới | Writer mới → reader cũ | Reader cũ có thể bỏ qua tag chưa biết và báo không có nhánh đã biết |
| Xóa nhánh cũ | Writer cũ → reader mới | Reader mới có thể bỏ qua tag đã xóa và báo không có nhánh đã biết |
| Chuyển field thường vào `oneof` | Writer cũ có thể gửi nhiều field → reader mới | Chỉ một nhánh sống; field kia có thể bị xóa khi parse |
| Chuyển field ra khỏi `oneof` | Writer mới gửi nó cùng một nhánh cũ → reader cũ | Reader cũ vẫn xem field là thành viên `oneof`; chỉ lựa chọn xuất hiện sau cùng còn hiệu lực |

“Không có nhánh đã biết” có thể nghĩa là writer thật sự không chọn gì, hoặc nó gửi một nhánh mà reader chưa biết. Protobuf không thêm dấu hiệu cho biết nhánh lạ thuộc `oneof` nào. Parser vẫn có thể hoàn tất thành công trong khi nghiệp vụ mất lựa chọn. Hãy giữ lại số field đã xóa, triển khai reader hiểu phiên bản mới trước writer mới, và kiểm tra message lưu từ các phiên bản cũ. Nếu cần đổi membership, một field/message/RPC mới thường dễ rollout hơn việc chuyển field đang dùng.

Ví dụ `int32` đổi thành `int64` có thể dùng cùng wire type varint, nhưng client cũ vẫn chỉ chứa được miền giá trị `int32`. Nếu server bắt đầu gửi số lớn hơn giới hạn đó trước khi mọi consumer được nâng cấp, reader cũ có thể mất phần bit cao. “Parse được” chưa phải “đọc đúng”.

Tương tự, `int32`, `bool` và enum đều có thể dùng varint nhưng gán nghĩa khác nhau. Parser có thể tạo ra giá trị hợp lệ về cú pháp nhưng sai nghiệp vụ. Thực hành an toàn là không đổi type của field đang dùng nếu chưa có kế hoạch rollout và kiểm tra dữ liệu cụ thể.

## Xóa field mà không để lại quả mìn

Khi field không còn dùng, hãy xóa nó và dành lại số cùng tên:

```protobuf
message UpdateOrderRequest {
  reserved 3, 8 to 10;
  reserved "retired_delivery_code";

  string order_id = 1;
  optional string delivery_note = 2;
}
```

`reserved` không xóa byte đã được ghi trước đây; nó làm compiler từ chối một định nghĩa mới vô tình tái sử dụng identity cũ. Đừng gỡ số khỏi danh sách reserved chỉ vì hiện tại không thấy consumer. Message cũ có thể vẫn nằm trong queue, log, file, backup hoặc một ứng dụng chưa cập nhật.

Parser có thể giữ field chưa biết khi đọc rồi ghi lại message, nhưng không nên dựa vào điều đó nếu chưa kiểm tra runtime, API và mọi bước trung gian. Chuyển qua JSON, dựng lại message bằng một kiểu ứng dụng riêng, hoặc dùng một thư viện bỏ field chưa biết có thể làm dữ liệu biến mất.

Tên field không thay thế số trên binary wire, nhưng dành tên giúp tránh người khác vô tình dùng lại tên cũ cho khái niệm khác và giúp schema dễ kiểm tra hơn. Với enum, cũng dành số và tên của giá trị đã xóa. Dùng số nhỏ cho field thường xuất hiện, nhưng đừng đánh đổi lịch sử schema chỉ để sắp lại thứ tự.

Ví dụ trong sách minh họa `protoc` và hai file đầu ra; bài này giữ mục tiêu đó nhưng sửa các chi tiết có thể làm ví dụ không biên dịch. Ở p.50, range `reserved 3 to 7` chứa field đang khai báo số 7. Hãy bảo đảm số reserved không giao với field còn dùng. Các kiểu scalar trong `.proto` gồm `int32`/`int64`, `float` và `double`; `int` và `float64` là tên kiểu Go, không phải kiểu Protobuf. Từ khóa method trong service là `rpc` viết thường.

Các listing khác cũng mang tính minh họa: p.49 thiếu dấu `;` sau `syntax = "proto3"`, còn p.53 in dấu ngoặc kép cong quanh `proto3`, dùng `int order_id`, và đặt dấu cách thừa đầu `go_package`. Import path trong `go_package` phải là đường dẫn đầy đủ, hợp lệ cho module Go; không sao chép chuỗi ví dụ có khoảng trắng hay path tùy ý. Hãy kiểm tra `.proto` theo Language Guide và Go Generated Code Guide trước khi đưa vào build.

## Binary wire, JSON và mã sinh là các bề mặt khác nhau

Một thay đổi có thể an toàn trên binary wire nhưng phá một bề mặt khác. Trước khi đổi schema, hãy liệt kê nơi message được sử dụng:

| Bề mặt | Thứ consumer dựa vào |
| --- | --- |
| Protobuf binary | Field number, wire type, presence và cách diễn giải payload |
| Go hoặc ngôn ngữ khác | Tên package, tên field, enum, interface và API mà plugin sinh |
| ProtoJSON hoặc HTTP gateway | Tên field, tên enum, quy tắc JSON và cách xử lý field lạ |
| Nghiệp vụ | Ý nghĩa, default, validation, thứ tự cập nhật và quyền thay đổi |
| Dữ liệu lưu lâu | Message đã ghi vào queue, log, file, backup hoặc database |

ProtoJSON không phải binary wire format được in đẹp ra. JSON dùng tên field và có quy tắc riêng cho enum, số lớn, default và field chưa biết. Vì vậy, đổi tên field dù giữ nguyên number có thể vẫn phá client JSON. Nếu schema được dùng trong binary lẫn JSON, hãy kiểm tra hai dạng riêng; đừng suy ra an toàn của JSON từ kết quả parse binary.

Tương tự, mã Go sinh là API source cho một phiên bản thư viện. Nâng version có thể làm consumer phải sửa code ngay cả khi message cũ và mới vẫn đọc được trên wire. Version module cho biết consumer đang lấy gói mã nào, không tự chứng minh hai schema tương thích.

## Sinh và phát hành contract có thể kiểm tra lại

Nếu mỗi service cần phát hành độc lập, repository có thể đặt schema cạnh nhau và để mã sinh theo từng ngôn ngữ trong các module con. Figure 3.3 của sách minh họa cách tách này: `.proto` là nguồn hợp đồng; `.pb.go` chứa message đã sinh; `_grpc.pb.go` chứa client/server gRPC; mỗi service có thể có `go.mod`/`go.sum` riêng. Một phiên bản rút gọn của cây thư mục là:

```text
proto-repo/
├── order/order.proto
├── payment/payment.proto
├── shipping/shipping.proto
└── golang/
    ├── order/
    │   ├── go.mod
    │   ├── go.sum
    │   ├── order.pb.go
    │   └── order_grpc.pb.go
    ├── payment/...
    └── shipping/...
```

`go.mod` xác định module và dependency của từng gói; `go.sum` giữ checksum cho nội dung module và file `go.mod` đã tải. Ví dụ: `order/order.proto` chứa contract; `golang/order/go.mod` định nghĩa module Go riêng cùng hai file sinh mã; mã Java có thể nằm ở thư mục ngôn ngữ riêng.

Nếu module Go nằm ở `golang/order`, `go.mod` tại đó khai báo import path riêng. Go Modules dùng phần thư mục con làm prefix cho tag: module phiên bản `v1.2.3` có thể phát hành bằng tag `golang/order/v1.2.3`. Từ major version 2, module path còn phải có hậu tố `/v2` để client phân biệt API không tương thích. Đây là quy tắc phân giải module, không chỉ là cách đặt tên tag. Mono repo cũng có thể dùng một module chung nếu các service cần cùng nhịp phát hành; hãy chọn theo quyền sở hữu và vòng đời consumer.

Chương 3 của sách minh họa để `.proto` trong repository riêng, sinh mã cho nhiều ngôn ngữ, rồi phát hành từng service bằng tag để consumer lấy dependency. Cách này hữu ích khi nhiều service và nhiều ngôn ngữ cần cùng nguồn hợp đồng. Monorepo cũng hợp lý nếu đội muốn cập nhật schema và mã sinh trong một thay đổi nguyên tử. Chọn nơi đặt dựa vào quyền sở hữu, nhịp phát hành và consumer; điều cần tránh là nhiều bản schema tự phát không có nguồn chuẩn.

Một pipeline nên làm các bước có thể lặp lại:

```text
Thay schema
  → kiểm tra cú pháp, lint và quy tắc breaking change
  → sinh mã bằng phiên bản compiler/plugin đã pin
  → kiểm tra diff sinh mã và biên dịch consumer liên quan
  → review thay đổi contract
  → phát hành gói/tag bất biến kèm ghi chú phiên bản
  → nâng server và client theo thứ tự rollout đã chọn
```

Figure 3.3, Listing 3.2 và workflow GitHub Actions ở p.59 minh họa luồng: thay đổi `.proto` → workflow tạo mã cho từng service bằng matrix → đóng gói module Go → phát hành tag để ứng dụng khác dùng. Ý tưởng tự động hóa hữu ích; các lệnh cụ thể trong sách là ví dụ lịch sử, không phải quy trình phát hành an toàn để chép nguyên trạng.

Listing 3.2 cài `protoc`/plugin không pin phiên bản, dùng `go install ...@latest`, bỏ qua mọi lỗi của `go mod init` bằng `|| true`, và force-update tag bằng `git tag -f`. Workflow GitHub Actions ở p.59 dùng action theo tag cũ, không khai báo rõ quyền token nên quyền thực tế phụ thuộc cấu hình repository/organization; để đẩy tag thì cần `contents: write` cho job phát hành. Workflow đẩy commit và tag mới. Mỗi điểm có hệ quả khác nhau: công cụ trôi phiên bản làm diff sinh mã khó tái tạo; `|| true` có thể che lỗi ngoài trường hợp module đã tồn tại; force-update làm cùng một version trỏ sang nội dung khác; token ghi quá rộng tăng hậu quả nếu một bước bị chiếm quyền.

Tách kiểm tra khỏi phát hành:

1. Với pull request, cài compiler/plugin theo phiên bản đã pin, sinh mã và kiểm tra diff hoặc build; job này chỉ cần đọc nội dung repo.
2. Sau khi contract được review, job phát hành dùng đúng commit đã kiểm tra, tạo artifact/tag version mới và ghi release note. Chỉ job này mới cần `contents: write`; action bên thứ ba nên pin bằng full commit SHA và job chỉ có quyền cần thiết.
3. Không sửa một tag đã phát hành. Nếu có lỗi, phát hành version mới và ghi rõ thay đổi; như vậy người dùng có thể tái tạo chính xác dependency cũ.

Có một chi tiết vận hành dễ bỏ sót: push được thực hiện bằng `GITHUB_TOKEN` thường không khởi chạy workflow `push` thứ hai. Điều này giúp chặn vòng lặp workflow, nhưng pipeline cũng không thể trông chờ event tag vừa đẩy sẽ tự khởi động job tiếp theo. Nếu chuỗi phát hành thực sự cần workflow khác, thiết kế rõ một bước `workflow_dispatch`/`repository_dispatch` hoặc danh tính GitHub App có quyền tối thiểu; không dùng token cá nhân rộng quyền chỉ để né quy tắc này. CI validation không cần tự commit mã vào `main`; có thể kiểm tra diff sinh mã trong job và để commit/release được review riêng.

Luồng này tách ba quyết định: schema nào được chấp thuận, mã nào được sinh, và version nào được consumer nhận. CI/CD tự động hóa thao tác; nó không tự chứng minh contract tương thích. Thiết kế workflow chi tiết thuộc bài riêng về build và triển khai.

Không sửa file sinh bằng tay. Không dùng branch `main` hay nhãn `latest` làm phiên bản dependency mà production cần tái tạo chính xác. Khi consumer nâng thư viện, cần biết schema nào sinh ra mã đó, release note ghi gì và lệnh sinh mã nào đã được dùng.

## Checklist trước khi chấp nhận thay schema

Trước khi merge một thay đổi `.proto`, đi lần lượt:

1. Field mới có hành vi hợp lý khi client cũ không gửi nó không?
2. Ta có cần phân biệt vắng mặt, `0`, `false` hoặc chuỗi rỗng không? Nếu có, schema có presence phù hợp chưa?
3. Có đổi, xóa hoặc tái sử dụng field number/name nào không? Số và tên đã được dành lại chưa?
4. Reader cũ sẽ làm gì khi writer mới gửi field, enum hay nhánh `oneof` mà nó chưa biết?
5. Reader mới sẽ làm gì khi message cũ thiếu field hoặc chứa giá trị trong range cũ?
6. Thay đổi có ảnh hưởng Go source, ProtoJSON, gateway, log, queue hoặc dữ liệu đã lưu không?
7. Thứ tự rollout và rollback có cho phép hai phiên bản cùng tồn tại không?
8. Compiler, plugin, mã sinh và dependency release có pin và tái tạo được không?
9. Kiểm tra nào chứng minh cặp reader/writer cũ–mới và quy tắc nghiệp vụ vẫn đúng?

## Tự kiểm tra: đổi tên hay đổi field number?

Ta đổi `string order_id = 1` thành `string id = 1`. Sau đó ta giữ tên `order_id` nhưng đổi thành `string order_id = 5`. Hai việc khác nhau thế nào?

**Gợi ý trả lời:** đổi tên nhưng giữ số có thể giữ cách parse binary vì tag vẫn nhận diện field 1. Tuy vậy, mã Go được sinh đổi tên và ProtoJSON mặc định có thể chuyển từ `orderId` sang `id`, nên consumer source/JSON vẫn cần kiểm tra. Đổi số từ 1 sang 5 làm thay tag trên wire: request cũ gửi field 1, server mới chờ field 5 và không đưa giá trị cũ vào `order_id`. Tên không thể bù cho field number đã đổi.

## Nguồn và bài đọc tiếp

- Huseyin Babal, *gRPC Microservices in Go*, Chương 2, trang PDF vật lý 31–47 và Chương 3, trang PDF vật lý 48–63. Bài dùng phần hợp đồng Protobuf, sinh mã, tổ chức repository, phát hành module và các tình huống client/server lệch phiên bản; ví dụ được đối chiếu với tài liệu hiện hành trước khi đưa vào đây.
- [Protobuf Language Guide (proto3)](https://protobuf.dev/programming-guides/proto3/): định nghĩa message, field number, presence và cập nhật message.
- [Protobuf Encoding](https://protobuf.dev/programming-guides/encoding/): tag, wire type, varint và độ dài dữ liệu.
- [Field Presence](https://protobuf.dev/programming-guides/field_presence/): implicit/explicit presence và ảnh hưởng khi serialize.
- [Proto Best Practices](https://protobuf.dev/best-practices/dos-donts/): dành lại field/enum, tránh đổi type và lưu ý client-server không deploy đồng thời.
- [Protobuf Style Guide](https://protobuf.dev/programming-guides/style/): quy ước tên field, message, service và enum; naming style không thay thế kiểm tra API mã sinh.
- [GitHub Actions workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax): matrix jobs and least-privilege `GITHUB_TOKEN` permissions.
- [GitHub Actions `GITHUB_TOKEN`](https://docs.github.com/en/actions/concepts/security/github_token): token scope, lifetime, and why token-generated pushes do not start another push workflow.
- [Secure use reference for GitHub Actions](https://docs.github.com/en/actions/reference/security/secure-use): pinning third-party actions and reducing workflow risk.
- [Go Modules Reference](https://go.dev/ref/mod): module con, prefix của version tag và hậu tố đường dẫn từ major version 2.
- [ProtoJSON Format](https://protobuf.dev/programming-guides/json/): ánh xạ message sang JSON và các khác biệt tương thích.
- [Go Generated Code Guide](https://protobuf.dev/reference/go/go-generated/) và [gRPC Go Basics](https://grpc.io/docs/languages/go/basics/): plugin, output và giao diện service.
- Đọc tiếp phần tầng truyền tải ở [HTTP/2 framing, stream và flow control](/vi/notes/network/http2-framing-streams-and-flow-control/) và quyết định giữa [HTTP API với RPC](/vi/notes/network/api-communication/).

Các trang tài liệu chính thức được đối chiếu lại ngày 27/11/2026. Bài tập trung vào binary wire format của Protobuf và API Go được sinh; thay đổi ProtoJSON, versioning policy cho public API và pipeline đa service cần đánh giá theo consumer cụ thể.

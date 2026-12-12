---
title: "Bốn kiểu lời gọi gRPC và backpressure"
category: "Network"
tags: ["grpc", "streaming", "flow-control", "backpressure", "network"]
description: "Phân biệt unary với ba kiểu streaming, rồi theo dõi flow control và hàng đợi ứng dụng khi bên nhận chậm."
updated: 2026-11-27
translationKey: "network/grpc-streaming-and-backpressure"
sources:
  - title: "gRPC Microservices in Go, Chương 2, trang PDF vật lý 43–44"
    url: "https://www.manning.com/books/grpc-microservices-in-go"
  - title: "gRPC Core Concepts: RPC forms and lifecycle"
    url: "https://grpc.io/docs/what-is-grpc/core-concepts/"
  - title: "gRPC Flow Control"
    url: "https://grpc.io/docs/guides/flow-control/"
  - title: "gRPC-Go API: streaming calls"
    url: "https://pkg.go.dev/google.golang.org/grpc"
  - title: "gRPC Go generated-code reference"
    url: "https://grpc.io/docs/languages/go/generated-code/"
  - title: "gRPC Performance Best Practices"
    url: "https://grpc.io/docs/guides/performance/"
  - title: "Go context package"
    url: "https://pkg.go.dev/context"
  - title: "Go x/sync/errgroup package API"
    url: "https://pkg.go.dev/golang.org/x/sync/errgroup"
---

Một dịch vụ tồn kho có thể gửi cho ứng dụng quản trị các thay đổi về số lượng hàng. Nếu mỗi thay đổi lại mở một lời gọi mới, hệ thống phải liên tục tạo RPC và lặp lại phần thiết lập lời gọi. Một server stream cho phép client gửi một yêu cầu theo dõi rồi đọc nhiều sự kiện trong cùng một RPC.

Nhưng mở stream chưa giải quyết câu hỏi quan trọng hơn: server tạo dữ liệu nhanh hơn client xử lý thì chuyện gì xảy ra? gRPC có flow control ở tầng truyền tải, còn ứng dụng có thể tự thêm channel hoặc hàng đợi riêng. Muốn tránh phình bộ nhớ hoặc mất dữ liệu, ta cần hiểu cả hai lớp và chọn rõ cách xử lý khi bên nhận chậm.

Bài này nối [các frame, stream và cửa sổ flow control của HTTP/2](/vi/notes/network/http2-framing-streams-and-flow-control/) với [vòng đời một lời gọi gRPC](/vi/notes/network/grpc-call-lifecycle-metadata-and-status/). HTTP/2 giải thích byte được phép đi qua connection thế nào; bài này tập trung vào cách ứng dụng gửi, đọc và kết thúc một chuỗi message.

## Một RPC có thể mang một message hoặc một chuỗi message

Service trong file `.proto` khai báo hình dạng mỗi method. Từ khóa `stream` cho biết một phía gửi nhiều message trong cùng lời gọi:

~~~protobuf
service InventoryService {
  rpc GetStock(GetStockRequest) returns (GetStockResponse);

  rpc WatchStock(WatchStockRequest)
      returns (stream StockEvent);

  rpc UploadAdjustments(stream StockAdjustment)
      returns (UploadSummary);

  rpc Synchronize(stream ClientChange)
      returns (stream ServerChange);
}
~~~

Từ khai báo này ta có bốn kiểu RPC:

| Kiểu | Client gửi | Server gửi | Ví dụ phù hợp |
|---|---|---|---|
| Unary | Một request | Một response | Đọc số lượng hiện tại của một SKU |
| Server streaming | Một request | Nhiều response | Theo dõi liên tục các thay đổi tồn kho |
| Client streaming | Nhiều request | Một response | Gửi một lô điều chỉnh rồi nhận tổng kết |
| Bidirectional streaming | Nhiều request | Nhiều response | Đồng bộ thay đổi hai chiều trong một phiên |

Điều thay đổi là số message ở mỗi chiều; mỗi kiểu vẫn là một RPC có điểm bắt đầu và kết thúc. Một stream không phải kết nối TCP riêng, cũng không tự biến thành hàng đợi bền vững. Nhiều RPC vẫn có thể dùng chung một HTTP/2 connection, như bài trước đã giải thích.

## Unary hợp với một yêu cầu và một kết quả

Với unary RPC, client gọi method, gửi một request và đợi một response hoặc lỗi. Đây là hình dạng gần với lời gọi hàm nhất, nên thường dễ đọc, dễ đo thời gian và dễ áp deadline cho từng thao tác.

Nếu ứng dụng cần hỏi “SKU A còn bao nhiêu ngay lúc này?”, một request `GetStockRequest` và một response `GetStockResponse` diễn tả đúng nhu cầu. Không cần mở một stream sống lâu nếu caller chỉ cần ảnh chụp tại một thời điểm.

Unary cũng có giới hạn: khi ứng dụng muốn nhận một chuỗi kết quả dài hoặc tải dữ liệu theo nhiều phần, gói tất cả vào một response có thể làm message quá lớn, tốn bộ nhớ hoặc buộc client phải đợi toàn bộ kết quả. Khi đó, streaming có thể diễn tả luồng dữ liệu tự nhiên hơn. “Có thể” không có nghĩa stream luôn nhanh hơn; stream dài cũng giữ tài nguyên và cần một chính sách kết thúc, hủy và tiếp tục rõ ràng.

## Server streaming: một yêu cầu, nhiều kết quả

Trong server streaming, client gửi một request ban đầu rồi đọc liên tục các response. Với ví dụ tồn kho, request có thể gồm kho cần theo dõi và mốc sự kiện cuối mà client đã lưu:

~~~text
Client                                  Server
  |--- WatchStock(request) ------------->|
  |<-- StockEvent #101 ------------------|
  |<-- StockEvent #102 ------------------|
  |<-- StockEvent #103 ------------------|
  |<-- kết thúc cùng status --------------|
~~~

Ở phía server, handler gọi `Send` cho từng sự kiện. Nếu mỗi lần gửi đều thành công thì message đã được gRPC chấp nhận để xử lý tiếp; điều đó chưa chứng minh client đã đọc, lưu hay áp dụng sự kiện. Ở phía client, vòng lặp `Recv` lấy từng message:

~~~go
for {
    event, err := stream.Recv()
    if err == io.EOF {
        // Server đã kết thúc stream với status OK.
        break
    }
    if err != nil {
        // Lỗi RPC; đọc status và áp dụng chính sách của ứng dụng.
        return err
    }

    if err := applyStockEvent(event); err != nil {
        return err
    }
}
~~~

Trong gRPC-Go, `Recv` trả `io.EOF` khi server kết thúc chuỗi message thành công. Một lỗi khác `io.EOF` báo stream kết thúc bất thường hoặc mang status lỗi. Ứng dụng nên phân biệt hai trường hợp; không được coi mọi lỗi đọc như “hết dữ liệu bình thường”.

Server có thể gửi message trước, giữa hoặc sau khi client đã bắt đầu đọc. Nếu client đọc chậm, dữ liệu không nhất thiết biến mất ngay: thư viện và transport có thể giữ một lượng dữ liệu đang chờ. Chính sách flow control sẽ hạn chế lượng dữ liệu được tiếp tục truyền khi receiver không tiêu thụ. Phần tiếp theo sẽ tách cơ chế đó khỏi hàng đợi mà ứng dụng tự tạo.

## Client streaming: nhiều yêu cầu, một kết quả tổng hợp

Trong client streaming, client gọi method một lần, gửi nhiều message rồi báo rằng nó đã gửi xong. Server đọc tới cuối luồng request, tổng hợp dữ liệu và trả một response duy nhất.

Ví dụ, một worker gửi lần lượt các điều chỉnh tồn kho. Mỗi message chứa SKU, số lượng thay đổi và mã nguồn của adjustment. Sau khi gửi hết, client đóng chiều gửi bằng API như `CloseAndRecv`; phía server nhận dấu kết thúc ở chiều đó, thường quan sát được dưới dạng `io.EOF`, rồi mới gửi `UploadSummary`.

~~~text
Client                                  Server
  |--- adjustment #1 ------------------->|
  |--- adjustment #2 ------------------->|
  |--- adjustment #3 ------------------->|
  |--- đóng chiều gửi ------------------>|  server đọc tới EOF
  |<-- UploadSummary --------------------|
  |<-- status cuối ----------------------|
~~~

Đóng chiều gửi là **half-close**: client nói rằng nó sẽ không gửi request message nào nữa. Nó không đồng nghĩa với việc server đã xử lý thành công; client vẫn phải nhận response và status cuối. Nếu client gọi `CloseSend` nhưng không đọc phần kết thúc, nó có thể bỏ qua status hoặc giữ tài nguyên của lời gọi lâu hơn dự kiến. Với client-streaming API do gRPC-Go sinh, `CloseAndRecv` đóng chiều gửi rồi chờ response duy nhất.

Client streaming hữu ích khi server cần một kết quả sau khi nhận đủ dữ liệu. Nếu mỗi message cần một phản hồi riêng ngay lập tức, hãy xem bidirectional streaming hoặc thiết kế nhiều RPC unary; đừng chọn client streaming chỉ vì muốn gửi nhiều request trong một kết nối.

## Bidirectional streaming: hai chiều độc lập

Trong bidi streaming, cả client lẫn server đều có thể gửi nhiều message. Hai chiều tồn tại trong cùng một RPC nhưng tiến triển độc lập. Client có thể gửi nhiều command trước khi đọc phản hồi; server có thể đọc một command rồi gửi một update, hoặc gom một nhóm command rồi mới phản hồi.

Ví dụ đồng bộ tồn kho, client gửi `Subscribe`, `Acknowledge` và các thay đổi do người dùng tạo; server gửi snapshot, thay đổi từ nơi khác và yêu cầu client làm mới. Thứ tự message được giữ trong từng chiều: các command từ client đến theo thứ tự của chiều client→server, và các update từ server đến theo thứ tự chiều server→client. Không có một thứ tự toàn cục đảm bảo rằng message thứ ba của client “xảy ra trước” message thứ ba của server.

Trong Go, ứng dụng thường cần một luồng thực thi gửi và một luồng thực thi nhận nếu hai chiều phải tiến triển đồng thời. gRPC-Go cho phép một goroutine gọi `Send` trong khi goroutine khác gọi `Recv` trên cùng stream; không nên để nhiều goroutine đồng thời gọi `Send` trên cùng stream hoặc nhiều goroutine đồng thời gọi `Recv`. Nếu chỉ đọc rồi mới gửi trong cùng một vòng lặp, đó vẫn là một lựa chọn hợp lệ khi giao thức thực sự yêu cầu kiểu ping-pong, nhưng nó có thể làm một chiều đứng chờ chiều kia.

Hai phía cũng có thể tự chặn nhau nếu mỗi bên gửi nhiều message theo kiểu đồng bộ mà không đọc. Cửa sổ flow control có giới hạn; khi cả hai bên đều chờ credit để gửi tiếp và không bên nào đọc để trả credit, stream có thể rơi vào deadlock. Một giao thức bidi cần xác định lúc nào mỗi bên đọc, lúc nào gửi; đôi khi cần một goroutine chuyên đọc và một goroutine chuyên gửi.

Khi client đã gửi hết command, nó có thể half-close chiều gửi rồi tiếp tục `Recv` update cho đến khi server kết thúc. Nếu cần dừng cả lời gọi ngay, hủy context. Half-close cho server biết “không còn input nữa”; cancel cho biết “lời gọi này không cần tiếp tục”. Hai tín hiệu có ý nghĩa khác nhau.

## Flow control điều tiết dữ liệu đang đi qua gRPC

Một sender có thể tạo message nhanh hơn mức receiver đọc được. Nếu không có cơ chế điều tiết, lượng dữ liệu đang chờ có thể chiếm bộ nhớ và receiver không theo kịp. Với streaming RPC, gRPC dùng flow control của transport để biết khi nào còn đủ khả năng nhận dữ liệu. Khi ứng dụng ở phía nhận đọc message, credit được trả lại để sender có thể gửi tiếp. Unary RPC không có chuỗi message dài cần cơ chế này.

Có thể theo dõi quan hệ như sau:

~~~text
Ứng dụng gửi
    → gRPC nhận message và chờ nếu chưa đủ credit
    → HTTP/2 chuyển dữ liệu trong cửa sổ của stream/connection
    → gRPC phía nhận giữ message chờ ứng dụng đọc
    → ứng dụng gọi Recv và nhận message
    → receiver trả thêm credit; sender có thể tiếp tục
~~~

Tên `Send` dễ khiến ta nghĩ message đã đến nơi. Trong gRPC-Go, một lần `Send` thành công không chờ peer nhận message; nó chỉ cho biết framework đã nhận message để lên lịch gửi theo khả năng transport. Stream có thể hỏng sau đó, khiến message chưa tới server. Muốn biết lời gọi kết thúc ra sao, ứng dụng phải hoàn tất giao thức nhận và đọc status; với thao tác cần đảm bảo không lặp, phải có thêm hợp đồng nghiệp vụ như mã operation ổn định hoặc xác nhận có thể truy vấn.

Khi hết credit, `Send` có thể chờ cho tới khi transport có chỗ, stream kết thúc hoặc có lỗi. Chờ ở đây là backpressure được truyền ngược: sender buộc phải chậm theo khả năng receiver. Nó không có nghĩa dữ liệu bị mất. Để hiểu hai cửa sổ HTTP/2 điều tiết byte ở cấp stream và connection, xem bài [frame và flow control HTTP/2](/vi/notes/network/http2-framing-streams-and-flow-control/).

## Hàng đợi ứng dụng là lớp khác với flow control

Flow control chỉ phản ứng với dữ liệu mà ứng dụng chưa đọc khỏi gRPC stream. Nhưng ứng dụng có thể gọi `Recv` liên tục, sau đó đưa mỗi message vào channel để worker xử lý sau. Lúc này gRPC thấy receiver vẫn đang đọc, nên transport có thể tiếp tục cấp credit; worker phía sau mới là nơi bị chậm.

Giả sử server tạo 80 sự kiện mỗi giây, còn worker xử lý được 20 sự kiện mỗi giây. Nếu client đọc hết message khỏi stream rồi đẩy vào một hàng đợi không giới hạn, chênh lệch là 60 sự kiện mỗi giây:

~~~text
số phần tử hàng đợi sau Δt
  = max(0, số hiện có + (tốc độ tạo - tốc độ xử lý) × Δt)
~~~

Nếu ban đầu hàng đợi rỗng thì sau 30 giây sẽ có khoảng `60 × 30 = 1.800` sự kiện đang chờ. Flow control của gRPC không tự đặt giới hạn 1.800 hay bất kỳ giới hạn nào lên channel Go đó; nó không biết worker đã xử lý đến đâu.

Một channel hữu hạn 100 phần tử đổi cách áp lực truyền đi. Sau khi tốc độ ròng thêm 60 sự kiện mỗi giây, queue đầy sau khoảng `100 / 60 ≈ 1,67` giây. Nếu vòng lặp đọc ghi vào channel và channel đầy, vòng lặp sẽ dừng trước lần `Recv` kế tiếp. Khi dữ liệu đệm sẵn trong thư viện và cửa sổ transport được tiêu thụ, server sẽ bị chặn ở `Send` hoặc phải giảm tốc. Áp lực đã đi từ worker → queue → vòng đọc → flow control → sender.

| Lớp | Ai sở hữu giới hạn? | Điều gì xảy ra khi đầy hoặc hết credit? |
|---|---|---|
| HTTP/2/gRPC flow control | Transport và runtime gRPC | Sender chờ khả năng truyền/nhận tiếp |
| Channel hữu hạn trong Go | Ứng dụng | Lệnh gửi vào channel chờ tới khi có chỗ, hoặc báo lỗi theo thiết kế |
| Hàng đợi ứng dụng không giới hạn | Không có giới hạn do queue áp đặt | Bộ nhớ tiếp tục tăng khi tốc độ tạo lớn hơn tốc độ xử lý |
| Lưu trữ bền vững | Hệ thống lưu trữ và chính sách retention | Có thể chậm, đầy quota hoặc cần cursor để phát lại |

Hạn mức theo số message chưa chắc giới hạn được bộ nhớ: một event 200 byte khác rất xa một event 2 MB. Khi kích thước message thay đổi nhiều, cần giới hạn kích thước payload, tổng byte đang chờ hoặc cả hai.

Đây là một dạng vòng đọc và worker dùng `errgroup` để truyền backpressure, lỗi và hủy theo cùng một ranh giới:

~~~go
callCtx, cancel := context.WithCancel(ctx)
defer cancel()

g, groupCtx := errgroup.WithContext(callCtx)
stream, err := client.WatchStock(groupCtx, request)
if err != nil {
    return err
}

events := make(chan *pb.StockEvent, 100)

g.Go(func() error {
    defer close(events)
    for {
        event, err := stream.Recv()
        if err == io.EOF {
            return nil
        }
        if err != nil {
            return err
        }

        select {
        case events <- event: // Blocks when the bounded queue is full.
        case <-groupCtx.Done():
            return groupCtx.Err()
        }
    }
})

g.Go(func() error {
    for event := range events {
        if err := applyStockEvent(groupCtx, event); err != nil {
            return err
        }
    }
    return nil
})

return g.Wait()
~~~

Khi channel đầy, goroutine nhận giữ tối đa event vừa đọc và dừng trước lần `Recv` tiếp theo. Khi worker lấy một event ra, channel có chỗ và vòng đọc tiếp tục. Nếu worker trả lỗi, `errgroup` hủy `groupCtx`; context này cũng là context của RPC nên lời gọi đang chờ có thể dừng. `callCtx` được hủy khi hàm thoát, kể cả khi việc mở stream lỗi. Ví dụ giới hạn queue ứng dụng ở 100 phần tử, không giới hạn tổng byte bên trong runtime, socket hoặc những queue khác. Nếu một event rất lớn, cần thêm giới hạn kích thước/byte. Xem thêm bài [nhóm goroutine và gom lỗi](/vi/notes/go/errgroup-and-concurrent-errors/) về cách điều phối goroutine có cùng vòng đời.

## Theo dấu một consumer chậm

Ta giữ cùng ví dụ `WatchStock`, với các giả định sau:

- Server phát 80 sự kiện/giây trong lúc có thay đổi.
- Worker phía client xử lý 20 sự kiện/giây.
- Một goroutine đọc stream và đưa sự kiện vào channel có capacity 100.
- Queue ban đầu rỗng; bỏ qua kích thước byte của từng sự kiện để chỉ theo dõi số message.

| Thời điểm | Tốc độ và queue | Điều gì đã xảy ra? |
|---|---|---|
| Bắt đầu | 80/giây tạo, 20/giây xử lý, queue = 0 | Reader đọc message rồi đưa vào channel; worker lấy ra chậm hơn server phát. |
| Sau 1 giây | Queue xấp xỉ 60 | 80 message mới đến, 20 đã được xử lý; còn 60 message ròng. |
| Khoảng 1,67 giây | Queue đạt gần 100 | Channel đầy. Reader bị chặn khi muốn đưa message tiếp theo vào queue và tạm ngừng gọi `Recv`. |
| Sau khi dữ liệu đang bay được dùng hết | Sender bắt đầu chờ hoặc báo lỗi | Receiver không đọc thêm nên không trả credit; flow control truyền áp lực ngược về server. |
| Worker xử lý thêm | Queue có chỗ trống | Reader tiếp tục, gRPC đọc tiếp và credit được trả; sender có thể gửi tiếp. |

Điểm quan trọng là queue không biến mất khi thêm streaming. Queue hữu hạn chỉ giới hạn lượng message đang đợi và tạo một điểm có thể truyền áp lực ngược. Nếu producer không thể bị chặn lâu, ứng dụng cần quyết định rõ nên từ chối, gộp, bỏ, ghi bền vững hay yêu cầu client kết nối lại từ một cursor.

## Chọn chính sách khi bên nhận chậm

Không có một cách xử lý đầy queue đúng cho mọi loại dữ liệu. Chính sách phải khớp ý nghĩa của message:

- **Chờ để tạo backpressure:** phù hợp khi sender được phép chậm lại và bên nhận cuối cùng sẽ theo kịp. Cần deadline, cancellation và quan sát thời gian chờ để một dependency đứng yên không giữ tài nguyên vô hạn.
- **Từ chối hoặc đóng stream:** dùng khi tiếp tục xử lý sẽ vượt giới hạn tài nguyên hoặc vi phạm hợp đồng. Client cần biết lỗi và cách tiếp tục.
- **Bỏ hoặc chỉ giữ giá trị mới nhất:** chỉ phù hợp nếu dữ liệu cũ thực sự không còn cần, ví dụ ảnh chụp trạng thái có thể thay thế; không phù hợp với sự kiện tài chính hay lệnh không được mất.
- **Ghi bền vững và đọc lại từ cursor:** phù hợp với event cần phát lại. Ứng dụng phải định nghĩa thứ tự, retention, xác nhận đã áp dụng đến đâu và hành vi trùng lặp khi phát lại.
- **Gộp hoặc batch:** giảm overhead khi các message có thể được gom mà vẫn giữ đúng ý nghĩa. Batch lớn hơn có thể tăng độ trễ và đỉnh bộ nhớ.

Nếu nhiều worker xử lý cùng lúc, chúng có thể hoàn tất sai thứ tự dù stream giữ thứ tự message lúc nhận. Khi thứ tự nghiệp vụ quan trọng, dùng một consumer tuần tự theo key, sequence number và bước sắp thứ tự, hoặc một cách phân vùng giữ thứ tự. Thứ tự truyền không tự bảo đảm thứ tự commit của nhiều goroutine hay database transaction.

## Kết thúc stream, half-close và hủy lời gọi

Một stream vẫn cần status cuối. Server streaming kết thúc khi server đóng handler; client đọc message cho tới `io.EOF` nếu lời gọi thành công hoặc nhận lỗi status nếu RPC thất bại. Client streaming đóng chiều request rồi nhận một response và status. Với bidi, mỗi phía có thể half-close chiều gửi của mình trong khi vẫn đọc chiều kia; RPC chỉ thực sự hoàn tất khi protocol kết thúc và status cuối được quan sát.

`CloseSend` có nghĩa client không gửi thêm request message. Nó không phải lệnh hủy response đang tới. Hủy context là tín hiệu dừng lời gọi; server nên truyền việc hủy xuống công việc bên trong và dừng khi có thể. Hủy RPC không rollback thay đổi đã commit trước đó. `Send` thành công cũng chưa phải acknowledgement nghiệp vụ. Các ranh giới này giống điểm đã thấy trong [vòng đời RPC và status gRPC](/vi/notes/network/grpc-call-lifecycle-metadata-and-status/).

Một stream dài sống càng lâu thì càng giữ lâu RPC, context và phần tài nguyên liên quan. Nó cũng có thể gắn với backend đã nhận lời gọi; gRPC không thể chuyển một stream đang chạy sang backend khác như cân bằng một RPC mới. Tài liệu hiệu năng gRPC khuyên dùng streaming khi luồng dữ liệu dài hạn làm logic ứng dụng đơn giản hoặc hiệu quả hơn, chứ không mặc định dùng streaming để “tăng tốc”. Bài [giao tiếp giữa các API](/vi/notes/network/api-communication/) giải thích thêm cách connection, proxy và cân bằng tải ảnh hưởng đến đường đi của một lời gọi.

## Tự kiểm tra

Một server phát 80 event/giây. Client đọc stream rồi cho vào channel không giới hạn, trong khi worker chỉ xử lý 20 event/giây. Flow control có ngăn channel lớn dần không?

**Không.** Reader vẫn gọi `Recv`, nên gRPC thấy dữ liệu được tiêu thụ ở tầng stream và có thể trả credit. Worker chậm ở sau channel, một hàng đợi ứng dụng mà flow control không kiểm soát. Queue tăng ròng khoảng 60 event/giây. Để chặn tăng bộ nhớ, dùng queue hữu hạn và chọn rõ cách xử lý khi đầy; nếu event không được mất, cần thêm lưu trữ/cursor và xác nhận ở tầng ứng dụng.

Nếu client gửi xong request trong một client-streaming RPC, `CloseSend` có chứng minh server đã xử lý hết dữ liệu không?

**Không.** Nó chỉ đóng chiều gửi của client. Client phải đọc response và status cuối; ngay cả khi RPC trả thành công, hợp đồng nghiệp vụ vẫn quyết định ý nghĩa “đã xử lý” và có cần xác nhận bền vững riêng hay không.

## Nguồn đối chiếu

- [gRPC Core Concepts: bốn kiểu RPC, thứ tự message và vòng đời](https://grpc.io/docs/what-is-grpc/core-concepts/)
- [gRPC Flow Control: credit, ghi message và nguy cơ hai phía cùng ghi mà không đọc](https://grpc.io/docs/guides/flow-control/)
- [gRPC-Go API: `Send`, `Recv`, `CloseSend`, `CloseAndRecv` và status cuối](https://pkg.go.dev/google.golang.org/grpc)
- [gRPC Go generated-code reference](https://grpc.io/docs/languages/go/generated-code/)
- [gRPC Performance Best Practices: lợi ích và chi phí của stream dài](https://grpc.io/docs/guides/performance/)
- [Go context package: cancellation và giải phóng tài nguyên](https://pkg.go.dev/context)
- [Go x/sync/errgroup API: hủy context khi goroutine trả lỗi](https://pkg.go.dev/golang.org/x/sync/errgroup)

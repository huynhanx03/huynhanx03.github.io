---
title: "HTTP/2 framing, stream và flow control"
category: "Network"
tags: ["network", "http2", "grpc", "frames", "streams", "flow-control"]
description: "Theo dấu một lời gọi qua frame, stream, hai cấp cửa sổ flow control và các phạm vi lỗi của HTTP/2."
updated: 2026-11-01
translationKey: "network/http2-framing-streams-and-flow-control"
sources:
  - title: "gRPC Microservices in Go, Chapter 2: gRPC meets microservices"
    url: "https://www.manning.com/books/grpc-microservices-in-go"
  - title: "HTTP/2 (RFC 9113)"
    url: "https://www.rfc-editor.org/rfc/rfc9113.html"
  - title: "gRPC over HTTP/2 protocol"
    url: "https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md"
---

Một lời gọi gRPC nhìn trong Go có thể giống một lời gọi hàm: tạo request, gọi client stub, nhận response hoặc lỗi. Trên mạng, lời gọi ấy phải được biểu diễn thành các đơn vị mà hai đầu có thể ghép lại. HTTP/2 dùng frame làm đơn vị truyền của giao thức, ghép các frame theo stream, rồi cho nhiều stream cùng chia sẻ một TCP connection. Flow control quyết định một đầu còn được phép gửi bao nhiêu dữ liệu; nó giúp giới hạn dữ liệu đang được chuyển tới receiver, nhưng không biến các stream thành những kết nối TCP riêng.

Bài [HTTP message, semantics và connection](/vi/notes/network/http-messages-semantics-and-connections/) đã giới thiệu HTTP/2 ở mức tổng quan. Bài này đi sâu vào frame, stream, cửa sổ flow control và phạm vi lỗi. Trước khi đọc, nên nắm [TCP như một luồng byte tin cậy](/vi/notes/network/tcp-service-byte-stream/): TCP giao byte theo thứ tự, còn HTTP/2 phải tự chỉ ra byte nào thuộc frame và stream nào.

## 1. Theo một lời gọi qua các lớp

Hãy gọi một phương thức gRPC tên **GetOrder**. Mã Go tạo một request có cấu trúc; thư viện gRPC mã hóa nó thành các byte theo định dạng message của gRPC; HTTP/2 đặt phần dữ liệu đó vào các frame thuộc một stream; TCP vận chuyển các byte frame qua connection.

    Mã ứng dụng gọi GetOrder
             ↓
    gRPC: metadata và các message đã mã hóa
             ↓
    HTTP/2: HEADERS, DATA và stream ID
             ↓
    TCP: một luồng byte có thứ tự trên connection

Mỗi lớp có ranh giới riêng. Struct Go không phải frame HTTP/2. Một message gRPC cũng không nhất thiết vừa khít trong đúng một DATA frame. TCP segment lại là cách TCP và IP chia dữ liệu để truyền, không phải ranh giới message mà ứng dụng nhìn thấy. Nhầm các ranh giới này khiến ta khó đọc packet capture và dễ gán nhầm lỗi cho sai lớp.

## 2. Frame là đơn vị nhỏ nhất trên đường truyền HTTP/2

Mỗi frame HTTP/2 bắt đầu bằng header cố định dài 9 byte, theo sau là payload có độ dài thay đổi. Header gồm độ dài payload 24 bit, loại frame 8 bit, flags 8 bit, một bit dành riêng và stream ID 31 bit. Tổng cộng là 72 bit, tức 9 byte. Độ dài trong header không tính 9 byte header.

| Trường | Nó cho receiver biết điều gì? |
|---|---|
| Length | Payload frame dài bao nhiêu byte |
| Type | Payload cần được diễn giải theo loại frame nào |
| Flags | Có trạng thái bổ sung nào áp dụng cho loại frame này |
| Stream ID | Frame thuộc một stream cụ thể hay thuộc connection |
| Payload | Nội dung thay đổi theo loại frame |

Stream ID bằng 0 dành cho frame áp dụng cho cả connection, chẳng hạn một số SETTINGS hoặc WINDOW_UPDATE. Frame có stream ID khác 0 gắn với một stream. Header frame không mang HTTP method hay nội dung business; ý nghĩa của payload phụ thuộc vào Type.

Kích thước payload mặc định tối đa là 16.384 byte; hai đầu có thể thương lượng giới hạn lớn hơn qua SETTINGS, nhưng không vượt 16.777.215 byte. Frame không phải TCP packet: TCP có thể gom hoặc chia byte frame theo cách riêng, còn receiver HTTP/2 vẫn phải đọc header để biết một frame kết thúc ở đâu.

## 3. Stream là cuộc trao đổi logic bên trong connection

Một stream là chuỗi frame hai chiều có thứ tự, trao đổi giữa client và server trong cùng connection HTTP/2. Một request/response HTTP thường gắn với một stream. Client mở stream bằng HEADERS; các frame tiếp theo có cùng stream ID tiếp tục đưa metadata hoặc content qua lại.

Stream có trạng thái riêng. Mỗi chiều có thể kết thúc độc lập: cờ END_STREAM kết thúc việc gửi ở một chiều, nhưng không có nghĩa cả HTTP/2 connection đã đóng. Khi cả hai phía kết thúc hoặc stream bị reset, stream đóng. Vì frame có thể đang trên đường truyền, hai đầu đôi lúc chưa quan sát trạng thái stream giống hệt nhau tại cùng một thời điểm.

Connection là quan hệ truyền tải giữa hai endpoint. Nó có thể mang nhiều stream cùng lúc. Vì vậy, “mở một stream mới” không đồng nghĩa “mở một TCP connection mới”; nhiều lời gọi RPC có thể dùng chung một connection.

## 4. HEADERS, DATA và các frame điều khiển

Các loại frame thường gặp trả lời những câu hỏi khác nhau:

- **HEADERS** mang các HTTP fields của request/response. Nếu khối header quá lớn, nó có thể tiếp tục trong CONTINUATION frame.
- **DATA** mang content của HTTP message.
- **SETTINGS** trao đổi giới hạn và lựa chọn của hai endpoint cho connection.
- **WINDOW_UPDATE** trả thêm credit flow control cho một stream hoặc cho toàn connection.
- **RST_STREAM** kết thúc một stream cụ thể.
- **GOAWAY** báo rằng endpoint đang ngừng nhận thêm stream trên connection.

Đừng đọc các loại frame như những từ đồng nghĩa. HEADERS mở hoặc bổ sung phần metadata; DATA mang byte content; WINDOW_UPDATE điều chỉnh lượng dữ liệu được phép gửi; RST_STREAM chấm dứt stream; GOAWAY liên quan tới việc ngừng connection. Các frame điều khiển giúp HTTP/2 vận hành nhiều trao đổi đồng thời mà không cần biến mỗi request thành một socket riêng.

## 5. Multiplexing cho phép đan frame của nhiều stream

Giả sử client gửi hai request. Nó có thể gửi HEADERS cho stream A, rồi HEADERS cho stream B. Khi hai server response sẵn sàng, server có thể lần lượt gửi DATA thuộc A và B. Receiver dựa vào stream ID để ráp byte đúng về từng trao đổi.

    Một TCP connection
      HEADERS stream A
      HEADERS stream B
      DATA stream B
      DATA stream A
      DATA stream B
      ...

Thứ tự frame vẫn có ý nghĩa trong từng stream: receiver phải xử lý HEADERS và DATA theo thứ tự nhận. Nhưng frame thuộc các stream khác nhau có thể xen kẽ nhau. Nhờ vậy, response dài hoặc đang chờ ở một stream không bắt buộc mọi response khác phải chờ phía sau nó ở tầng HTTP như cách HTTP/1.1 pipelining giữ thứ tự response.

Multiplexing là cách ghép nhiều luồng trao đổi logic lên cùng một connection. Nó không tạo ra nhiều TCP byte stream độc lập và cũng không cho một frame đang được truyền bị ngắt giữa chừng để chen frame khác vào.

## 6. HTTP/2 giảm một kiểu chờ, nhưng TCP vẫn giữ thứ tự byte

Có hai hiện tượng thường cùng được gọi là head-of-line blocking:

1. **Chờ ở tầng HTTP:** một response phải đợi response khác vì thứ tự xử lý hoặc thứ tự message của HTTP/1.1. HTTP/2 multiplexing giảm dạng chờ này bằng cách gắn frame với stream riêng.
2. **Chờ ở tầng TCP:** nhiều stream HTTP/2 cùng nằm trong một TCP byte stream. Nếu một đoạn byte TCP bị mất, TCP chưa thể giao các byte mới hơn cho HTTP/2 trước khi khôi phục đoạn thiếu. Những frame phía sau, kể cả frame của stream khác, có thể phải chờ.

Do đó, một stream có thể tiến triển độc lập với stream khác ở tầng HTTP/2 nhưng vẫn bị ảnh hưởng bởi mất gói trên TCP connection chung. Multiplexing loại bỏ việc phải chờ theo thứ tự response HTTP/1.1 trong nhiều trường hợp; nó không loại bỏ thứ tự giao byte của TCP.

## 7. Flow control là cơ chế credit do receiver cấp

Multiplexing khiến nhiều stream cùng cạnh tranh bộ đệm ở receiver. Nếu sender liên tục đẩy dữ liệu nhanh hơn mức một đầu có thể tiêu thụ, dữ liệu chờ sẽ chiếm tài nguyên. HTTP/2 dùng flow control để receiver nói rõ mình còn nhận được bao nhiêu DATA.

Hãy hình dung receiver cấp một hạn mức byte cho sender. Khi sender truyền DATA, hạn mức giảm. Khi receiver đọc và giải phóng dữ liệu, nó gửi WINDOW_UPDATE để cộng thêm credit. Đây là cơ chế theo hướng: mỗi đầu tự quảng bá lượng dữ liệu mà nó sẵn sàng nhận, và phải tôn trọng giới hạn mà peer áp cho chiều gửi về phía mình.

Flow control được tính riêng cho từng HTTP/2 hop. Nếu giữa client và server có proxy, client–proxy và proxy–server là hai connection khác nhau, mỗi bên quảng bá cửa sổ riêng trên từng connection. WINDOW_UPDATE không được chuyển tiếp như một thông điệp end-to-end; proxy có thể điều tiết ở một hop và tạo áp lực ngược gián tiếp lên hop trước.

## 8. Mỗi DATA phải vừa cửa sổ stream lẫn cửa sổ connection

HTTP/2 duy trì hai loại cửa sổ cho chiều gửi:

| Cửa sổ | Giới hạn điều gì? | Nếu hết credit thì sao? |
|---|---|---|
| Stream window | DATA của một stream cụ thể | Sender phải dừng DATA trên stream đó |
| Connection window | Tổng DATA trên connection | Sender phải dừng DATA trên mọi stream của connection đó |

Mỗi DATA frame trừ payload của nó khỏi cả hai cửa sổ. Sender chỉ được gửi khi lượng DATA sắp gửi không vượt phần còn lại của cửa sổ stream và cửa sổ connection. Nói cách khác, giới hạn thực tế là cửa sổ nào còn ít credit hơn. Header 9 byte của frame không bị trừ khỏi flow-control window; padding trong payload DATA thì có tính vào.

Khi connection mới được tạo, giá trị ban đầu cho mỗi stream và cho cả connection là 65.535 byte. SETTINGS có thể đổi cửa sổ ban đầu của các stream. Cửa sổ connection được điều chỉnh bằng WINDOW_UPDATE. Các con số thực tế có thể thay đổi theo cài đặt và lượng dữ liệu đã gửi/được tiêu thụ; đừng giả định một giá trị đã cấu hình là luôn còn nguyên.

## 9. WINDOW_UPDATE trả credit về cho đúng phạm vi

Receiver gửi WINDOW_UPDATE khi đã tiêu thụ một phần dữ liệu và muốn cho sender gửi thêm. Nếu frame có stream ID khác 0, credit được cộng cho stream đó. Nếu stream ID bằng 0, credit được cộng cho cửa sổ connection.

Hai cửa sổ này làm hai việc khác nhau. Chỉ tăng cửa sổ stream A không giúp A gửi thêm nếu cửa sổ connection đã cạn. Chỉ tăng cửa sổ connection cũng không giúp A nếu cửa sổ riêng của A vẫn bằng 0. Receiver thường cần trả credit ở cả cấp stream và connection khi ứng dụng đã giải phóng dung lượng tương ứng.

Flow control chỉ áp dụng cho DATA frame. HEADERS, SETTINGS, PING, WINDOW_UPDATE và RST_STREAM không trừ vào cửa sổ DATA. Nhờ đó, một endpoint vẫn có thể gửi tín hiệu điều khiển ngay cả khi credit DATA đang cạn.

## 10. Theo dõi hai stream và lượng credit đang dùng

Xét chiều server gửi response về client. Ở một thời điểm giữa connection, sender còn các credit như sau:

| Credit còn lại | Giá trị ban đầu trong ví dụ |
|---|---:|
| Stream A | 8 KiB |
| Stream B | 12 KiB |
| Toàn connection | 20 KiB |

Đây là trạng thái minh họa sau khi hai đầu đã trao đổi dữ liệu và cửa sổ được điều chỉnh; không phải giá trị bắt buộc của mọi connection. Client đang đọc stream B nhanh, nhưng ứng dụng chưa tiêu thụ thêm dữ liệu stream A.

1. Server gửi 8 KiB DATA trên A. Cửa sổ A xuống 0, connection còn 12 KiB. A tạm dừng vì credit riêng của nó đã hết.
2. Server gửi 12 KiB DATA trên B. Cửa sổ B và connection đều xuống 0. B cũng tạm dừng dù ứng dụng của nó đang đọc nhanh, vì credit chung của connection đã hết.
3. Client tiêu thụ 12 KiB của B và trả WINDOW_UPDATE cho B cùng connection. B có thể gửi tiếp. A vẫn dừng vì cửa sổ A chưa được tăng.
4. Client hoặc server reset A bằng RST_STREAM nếu lời gọi A không còn cần tiếp tục. Stream A đóng; việc đó không tự đóng stream B.

Trace này cho thấy mỗi giới hạn có phạm vi riêng. Một stream chậm trước hết làm cạn cửa sổ của chính nó. Nếu DATA của nó cũng dùng hết credit chung, nó có thể khiến các stream khác dừng theo. Khi receiver tiêu thụ dữ liệu của B, credit chung và cửa sổ B được trả lại; A vẫn cần credit riêng để hoạt động tiếp.

## 11. Điều gì đổi nếu stream B cũng chậm?

Ở trace trên, B tiếp tục chạy vì client tiêu thụ response B và trả credit. Nếu ứng dụng cũng ngừng đọc B, receiver sẽ không giải phóng dữ liệu B để gửi WINDOW_UPDATE. Sender dần dùng hết cửa sổ connection. Khi cửa sổ chung bằng 0, A cũng không thể gửi thêm DATA, kể cả khi cửa sổ riêng A còn credit.

Điều đó không có nghĩa flow control “lỗi”. Cửa sổ connection được thiết kế để giới hạn tổng lượng DATA nhận trên connection. Receiver đang báo rằng nó chưa sẵn sàng nhận thêm. Muốn B hồi phục, ứng dụng phải tiêu thụ dữ liệu để receiver có thể trả credit; muốn A hồi phục, cửa sổ A cũng phải có credit riêng.

## 12. Reset một stream khác với lỗi cả connection

Khi một lỗi chỉ thuộc về một stream, HTTP/2 có thể gửi RST_STREAM cùng stream ID và mã lỗi. Stream đó chuyển sang trạng thái đóng; các stream khác vẫn có thể tiếp tục. Ví dụ client hủy một lời gọi không còn cần thiết thì thư viện có thể reset stream tương ứng.

Lỗi connection là phạm vi rộng hơn: frame layer không thể tiếp tục an toàn hoặc trạng thái connection đã hỏng. Endpoint có thể gửi GOAWAY khi còn có thể, rồi đóng connection. Các stream đang mở trên connection đó bị ảnh hưởng. Một lần TCP connection bị đóng bất ngờ cũng khiến các stream chưa xong mất đường truyền. Reset stream chỉ đóng trao đổi ở HTTP/2; nó không tự rollback dữ liệu hay bảo đảm goroutine xử lý nghiệp vụ đã dừng. Hủy công việc ở ứng dụng cần được truyền qua API runtime và được handler xử lý.

GOAWAY cũng có thể được dùng để ngừng nhận stream mới một cách có trật tự; nó không đồng nghĩa mọi lời gọi đang mở đã thất bại ngay lập tức. Một số tín hiệu có thể bảo đảm server chưa xử lý request: REFUSED_STREAM có nghĩa stream bị từ chối trước xử lý, còn GOAWAY cho biết ID stream cao nhất có thể đã được xử lý. Request nằm trên stream có ID cao hơn mốc đó có thể retry an toàn theo RFC. Với một RST_STREAM bất kỳ hoặc connection bị đóng đột ngột, đừng tự suy ra server chưa bắt đầu xử lý. Transport không tự hoàn tác thay đổi nghiệp vụ. Khi không có bảo đảm request chưa được áp dụng, hãy xét kết quả operation và tính idempotent trước khi retry.

## 13. HTTP/2 frame không phải gRPC message

Sách gRPC minh họa unary RPC và các kiểu streaming client/server. Những khái niệm đó mô tả cách ứng dụng gửi và nhận một hay nhiều message qua một lời gọi. HTTP/2 là lớp vận chuyển các byte ấy: mỗi lời gọi gRPC được ánh xạ vào một HTTP/2 stream, còn các message gRPC được gửi trong DATA frame.

gRPC đặt một lớp framing riêng trước từng message: cờ nén, độ dài message và các byte message. Ranh giới đó không bắt buộc trùng ranh giới DATA frame. Một message gRPC có thể bị chia qua nhiều DATA frame, và một DATA frame cũng có thể chứa một phần hoặc nhiều message tùy luồng byte được chia ra sao. Receiver ghép đúng theo framing của gRPC bên trong stream; đừng coi một DATA frame là một response hoàn chỉnh.

Trong response gRPC, HTTP status và gRPC status cũng là hai lớp khác nhau. Một response có HTTP :status 200 vẫn có thể báo lời gọi gRPC thất bại qua grpc-status trong trailing headers. Còn RST_STREAM là tín hiệu đóng stream ở tầng HTTP/2. Thư viện gRPC ánh xạ những tín hiệu này thành kết quả lời gọi cho ứng dụng; chúng không nên bị gộp thành một loại “lỗi HTTP”.

## 14. Những gì flow control không giới hạn

Flow control bảo vệ receiver khỏi việc peer gửi DATA vượt quá credit đã cấp trên một hop. Nó không đặt giới hạn tự động lên mọi nơi dữ liệu có thể chờ:

- số request đang nằm trong hàng đợi ứng dụng;
- công việc đang chạy trong goroutine hoặc channel của Go;
- query đã gửi sang database;
- bộ đệm của một lớp sau khi HTTP/2 đã giao dữ liệu cho ứng dụng;
- độ trễ toàn tuyến hoặc lượng dữ liệu trên các connection khác.

TCP cũng có cơ chế flow control riêng ở cấp connection TCP, và còn có congestion control để thích ứng với năng lực của đường mạng. Cửa sổ HTTP/2 nằm ở tầng ứng dụng, lại chia theo stream lẫn connection. Chúng cùng ảnh hưởng đến việc dữ liệu có thể đi tiếp hay không, nhưng không thay thế nhau. Nếu một dịch vụ vẫn phình bộ nhớ dù HTTP/2 có flow control, cần lần theo hàng đợi và bộ đệm của ứng dụng thay vì chỉ tăng cửa sổ.

## 15. Khi quan sát một lời gọi bị chậm hoặc lỗi

Hãy lần theo từng ranh giới:

1. **Stream nào?** Dùng stream ID để ghép HEADERS, DATA, END_STREAM và RST_STREAM thuộc cùng lời gọi.
2. **Frame nào đang được chờ?** Phân biệt frame chưa đến do TCP đang khôi phục byte thiếu với DATA chưa gửi do cửa sổ flow control bằng 0.
3. **Cửa sổ nào cạn?** Kiểm tra credit của stream và của connection; một WINDOW_UPDATE trên phạm vi này không tự tăng phạm vi kia.
4. **Lỗi thuộc phạm vi nào?** RST_STREAM thường nhắm một stream; lỗi hoặc đóng connection có thể làm gián đoạn nhiều stream đang mở.
5. **Ứng dụng đã làm gì?** Xác định handler đã bắt đầu, dữ liệu đã được ghi hay chưa và operation có thể retry an toàn không. Ranh giới frame không cho biết transaction nghiệp vụ đã commit.

Packet capture thường chỉ thấy frame rõ khi dữ liệu không bị TLS mã hóa hoặc đã được giải mã. Khi không đọc được payload, log client/server, stream ID, deadline, mã gRPC và trạng thái connection vẫn giúp khoanh vùng. Một request “chậm” không tự nói được nó đang chờ TCP, chờ credit, chờ server xử lý hay chờ ứng dụng tiêu thụ response.

## 16. Tự kiểm tra: multiplexing có loại mọi head-of-line blocking không?

**Không.** HTTP/2 cho phép các stream độc lập ở tầng ứng dụng và đan frame của chúng, nên một response không nhất thiết phải chờ response trước hoàn tất như HTTP/1.1 pipelining. Nhưng nhiều stream vẫn đi qua một TCP byte stream có thứ tự. Mất một đoạn TCP có thể giữ các byte phía sau lại cho đến khi retransmission thành công.

Flow control thêm một nguồn chờ khác: stream window bằng 0 chỉ dừng stream đó, còn connection window bằng 0 dừng DATA trên mọi stream của connection. Vì vậy, khi trace một điểm nghẽn, hãy xác định nó nằm ở thứ tự response HTTP, byte ordering TCP, cửa sổ riêng của stream hay credit dùng chung của connection.

## Tóm tắt

HTTP/2 chia trao đổi thành frame; stream ID gắn frame với một request/response logic; nhiều stream có thể dùng chung một TCP connection. Cửa sổ flow control ở cấp stream bảo vệ từng luồng, còn cửa sổ connection giới hạn tổng DATA trên connection. WINDOW_UPDATE trả credit ở đúng phạm vi; RST_STREAM đóng một stream, trong khi lỗi connection có thể làm gián đoạn nhiều stream. Multiplexing giảm chờ ở tầng HTTP nhưng TCP vẫn giao byte theo thứ tự. Với gRPC, message framing nằm bên trong DATA payload và không nhất thiết trùng ranh giới frame. Flow control không giới hạn mọi queue của ứng dụng và cũng không thay thế retry an toàn.

## Nguồn

- [gRPC Microservices in Go, Chapter 2: gRPC meets microservices](https://www.manning.com/books/grpc-microservices-in-go), physical PDF pp. 31–47: microservice communication, protocol-buffer service definitions, unary and streaming RPCs, Go stubs, and client timeout example.
- [RFC 9113: HTTP/2](https://www.rfc-editor.org/rfc/rfc9113.html), §§2, 4–6.9, 7–8.7: frame format, streams and multiplexing, flow-control windows, WINDOW_UPDATE, reset and connection errors.
- [gRPC over HTTP/2 protocol](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md): gRPC message framing inside DATA, stream mapping, trailers, and transport error mapping.

## Đọc tiếp

- [HTTP message, semantics và connection](/vi/notes/network/http-messages-semantics-and-connections/)
- [TCP như một luồng byte tin cậy](/vi/notes/network/tcp-service-byte-stream/)

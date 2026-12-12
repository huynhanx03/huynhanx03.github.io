---
title: "TLS, danh tính dịch vụ và interceptor trong gRPC"
category: "Network"
tags: ["grpc", "tls", "mtls", "authentication", "authorization", "interceptor", "security"]
description: "Theo quá trình xác minh chứng thư hai chiều, phân biệt danh tính với quyền truy cập và đặt interceptor đúng thứ tự mà không tin metadata tùy tiện."
updated: 2026-11-28
translationKey: "network/grpc-security-and-interceptors"
sources:
  - title: "gRPC Microservices in Go, Chương 6, trang PDF vật lý 112–119"
    url: "https://www.manning.com/books/grpc-microservices-in-go"
  - title: "gRPC Authentication"
    url: "https://grpc.io/docs/guides/auth/"
  - title: "gRPC Interceptors"
    url: "https://grpc.io/docs/guides/interceptors/"
  - title: "gRPC-Go API"
    url: "https://pkg.go.dev/google.golang.org/grpc"
  - title: "gRPC-Go credentials package"
    url: "https://pkg.go.dev/google.golang.org/grpc/credentials"
  - title: "gRPC-Go peer package"
    url: "https://pkg.go.dev/google.golang.org/grpc/peer"
  - title: "gRPC-Go API: NewClient"
    url: "https://pkg.go.dev/google.golang.org/grpc#NewClient"
  - title: "Go crypto/tls"
    url: "https://pkg.go.dev/crypto/tls"
  - title: "Go crypto/x509"
    url: "https://pkg.go.dev/crypto/x509"
  - title: "Go io/ioutil"
    url: "https://pkg.go.dev/io/ioutil"
  - title: "Go os.ReadFile"
    url: "https://pkg.go.dev/os#ReadFile"
  - title: "OpenSSL req"
    url: "https://docs.openssl.org/master/man1/openssl-req/"
  - title: "OpenSSL x509"
    url: "https://docs.openssl.org/master/man1/openssl-x509/"
  - title: "gRPC-Go HTTP/2 binding"
    url: "https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md"
  - title: "gRPC Metadata"
    url: "https://grpc.io/docs/guides/metadata/"
---

Order chỉ cho người dùng đã đăng nhập xem đơn hàng của chính họ. Request qua kết nối gRPC có thể được mã hóa, server có thể xác thực client, interceptor có thể đọc metadata. Nhưng ba điều đó chưa tự chứng minh người gọi được phép xem một order cụ thể.

Ta đi qua ranh giới theo đúng thứ tự: TLS xác minh đầu bên kia và bảo vệ dữ liệu trên đường truyền; authentication xác định danh tính; authorization kiểm tra quyền trên method và tài nguyên; interceptor đặt các bước dùng chung quanh RPC. Bài trước giải thích [target và connection của gRPC](/vi/notes/network/grpc-channels-resolution-and-load-balancing/); bài này tập trung vào TLS, certificate, metadata và quyền truy cập.

## TLS bảo vệ connection, không tự cấp quyền nghiệp vụ

Trong TLS một chiều, client xác minh certificate server và hai bên mã hóa dữ liệu trên connection. Server không nhất thiết xác minh certificate client; ứng dụng có thể xác thực user bằng bearer token ở tầng RPC.

Trong mutual TLS (mTLS), client cũng gửi certificate và server xác minh nó theo trust roots đã cấu hình. Khi mTLS thành công, server có bằng chứng peer giữ private key tương ứng với certificate do CA tin cậy cấp. Certificate chưa nói client được gọi method nào hay đọc order thuộc tenant nào.

~~~text
TLS một chiều
client ── xác minh certificate server ──► server
client ◄════ dữ liệu mã hóa hai chiều ═══► server

mTLS
client ◄── hai bên gửi và xác minh certificate ──► server
client ◄════ dữ liệu mã hóa hai chiều ═══════════► server
          server có danh tính peer đã xác minh
~~~

TLS áp dụng cho connection; một HTTP/2 connection mang được nhiều RPC. Nếu TLS kết thúc ở proxy rồi proxy gọi service sau bằng connection không mã hóa, đoạn sau proxy không được TLS của đoạn trước bảo vệ. Lập bản đồ từng hop và chọn xác thực/mã hóa cho từng đoạn. Tên DNS nội bộ như `payment.internal` không thay cho các kiểm soát này.

## Handshake xác lập khóa và danh tính trước handler

Khi client mở TLS connection, nó bắt đầu handshake và báo tên server muốn gọi, thường qua SNI. Server chọn certificate phù hợp. Client kiểm tra certificate chain có dẫn tới root CA tin cậy không, certificate còn hạn và đúng mục đích không, rồi đối chiếu tên đích với SAN trong certificate. Chỉ sau handshake thành công, HTTP/2/gRPC mới trao đổi RPC trên connection an toàn.

~~~text
Client                         Server
  |--- ClientHello, SNI=order.internal --->|
  |<-- ServerHello + certificate chain -----|
  |    kiểm tra chain, thời hạn, SAN         |
  |--- kết thúc handshake ----------------->|
  |<========== HTTP/2 và gRPC =============>|
~~~

Với mTLS, server yêu cầu client gửi certificate rồi kiểm tra chain theo client CA roots, thời hạn và điều kiện xác minh. Danh tính peer đã được TLS runtime xác nhận có thể được dùng trong authentication/authorization. Certificate hết hạn, CA không được tin, SAN không khớp hoặc TLS/ALPN không thương lượng được đều khiến RPC chưa tới handler.

TLS bảo vệ transport; nó không tạo transaction, sửa request sai hay chứng minh caller được quyền trên object. Certificate hợp lệ cũng không ngăn client được tin cậy gửi dữ liệu sai hoặc quá nhiều request.

## SAN nối danh tính certificate với hostname đích

Certificate có thể chứa Subject Alternative Name (SAN) cho DNS name hoặc IP. Client gọi `order.internal` cần DNS SAN phù hợp; nếu gọi bằng IP, certificate cần IP SAN tương ứng. Common Name không nên thay SAN trong xác minh hostname hiện đại.

Hostname phải khớp đích mà client thực sự gọi. Wildcard quá rộng có thể khiến certificate hợp lệ cho nhiều hostname ngoài ý muốn; wildcard không thay thế thiết kế namespace. Override server name trong test có thể hữu ích, nhưng production cần authority/SNI/hostname đúng với service đang xác thực.

Go `crypto/tls` dùng `ServerName` để xác minh hostname và gửi SNI. Trong gRPC-Go, authority thường suy ra từ target; chỉ override khi có lý do triển khai rõ và vẫn giữ xác minh tên phù hợp. `InsecureSkipVerify` bỏ kiểm tra mặc định chain và hostname; nếu không tự thay thế đầy đủ xác minh, client có thể chấp nhận server giả. Đừng dùng `InsecureSkipVerify: true` để “sửa” lỗi certificate.

## CA và trust roots trả lời “ta tin chữ ký của ai?”

CA ký certificate; trust root là CA certificate được cấu hình làm điểm bắt đầu xác minh. Server có thể gửi leaf cùng intermediate certificates. Client dựng chain từ leaf qua intermediates đến root được tin. Thiếu intermediate, dùng nhầm CA bundle hoặc chưa triển khai root mới đều có thể làm handshake lỗi dù leaf có đúng tên.

~~~text
client trust store                         server presents
  trusted root CA  ◄── signs ── intermediate CA ◄── signs ── server leaf
                                                                    │
                                                            SAN=order.internal
~~~

Với public CA, client thường dùng trust store hệ điều hành. Với CA nội bộ, phân phối bundle tới đúng workload. Xoay CA cần overlap: đưa CA mới tới client trước khi server đổi leaf; giai đoạn chuyển tiếp có thể tin root cũ và mới; chỉ gỡ root cũ sau khi workload đã cập nhật certificate. Giữ private key trong secret manager hoặc hệ quản lý khóa phù hợp, không commit vào repository hay ghi vào log.

CA nội bộ cho tổ chức quyền quản lý danh tính, đồng thời tạo trách nhiệm cấp phát, xoay vòng, thu hồi, thời hạn và xác minh bundle. “Tự ký” không đồng nghĩa an toàn hay không an toàn; điểm quyết định là bên xác minh chủ động tin root nào và kiểm tra identity nào.

## mTLS xác thực peer; authorization là bước riêng

Server có thể yêu cầu certificate client qua TLS config. Ví dụ dùng client CA riêng và buộc xác minh chain:

~~~go
clientRoots := x509.NewCertPool()
if ok := clientRoots.AppendCertsFromPEM(clientCAPEM); !ok {
    return errors.New("client CA bundle is empty or invalid")
}

serverTLS := &tls.Config{
    Certificates: []tls.Certificate{serverCertificate},
    ClientAuth:   tls.RequireAndVerifyClientCert,
    ClientCAs:    clientRoots,
    MinVersion:   tls.VersionTLS12,
}

server := grpc.NewServer(
    grpc.Creds(credentials.NewTLS(serverTLS)),
    grpc.ChainUnaryInterceptor(
        requestIDInterceptor,
        metricsInterceptor,
        authenticationInterceptor,
        authorizationInterceptor,
    ),
)
~~~

`RequireAndVerifyClientCert` yêu cầu certificate client và xác minh chain theo client CA roots. Chỉ yêu cầu trình certificate mà không kiểm tra chain chưa đủ để tin identity. Ví dụ sách dùng `RequireAnyClientCert` không nên coi là mTLS an toàn: nó yêu cầu client gửi certificate nhưng không buộc server xác minh chain theo policy trên.

Authentication ánh xạ peer đã xác minh thành principal, chẳng hạn `payments-worker` của production. Authorization dùng principal và request context để quyết định quyền. Server cần kiểm tra method lẫn tài nguyên: service identity được gọi `GetOrder` không, và có được đọc `ord-741` của tenant này không? Certificate verification không trả lời câu đó.

Nếu workload dùng OAuth/JWT cho từng request, TLS vẫn bảo vệ token trên đường truyền. Server phải xác minh chữ ký, issuer, audience, expiry và scope/claim trước khi dùng token làm identity. Không gửi bearer token qua channel không mã hóa.

## Cấp certificate phải giữ đúng danh tính và ranh giới khóa

Mỗi workload giữ private key của chính nó và gửi một certificate signing request (CSR) chứa public key cùng danh tính cần cấp. CA ký CSR rồi trả certificate leaf; private key CA không đi theo certificate và certificate CA không “chứa” certificate của server/client. Bên nhận giữ certificate CA làm trust root để kiểm tra chữ ký trên leaf. Nếu dùng intermediate CA, chuỗi certificate cần đủ để verifier nối leaf tới root đã tin.

Danh tính server phải khớp nơi client thật sự kết nối. Ví dụ, nếu target là `payments.internal`, SAN của server certificate cần có DNS name đó và client phải xác minh đúng tên ấy. Địa chỉ `0.0.0.0` dùng để lắng nghe trên mọi interface, không phải danh tính dịch vụ để client xác minh. Có thể dùng wildcard SAN khi có chủ ý, nhưng cấu hình client không nên đặt `ServerName` thành chuỗi wildcard.

Ví dụ trong sách cần được đọc như một quy trình minh họa, không thể chạy nguyên trạng: SAN `DNS:*.microservices.dev` bị lặp; các bước tạo CA dùng `ca-key.pem`/`ca-cert.pem` nhưng lệnh ký client lại gọi `ca.key`/`ca.crt`; lệnh xuất `client.crt` trong khi bước kiểm tra tìm `client-cert.pem`; các đoạn tiếp theo còn dùng `server.crt`/`server.key`. Hãy thống nhất một manifest tên file xuyên suốt. Đoạn mô tả gọi client certificate là “self-signed” cũng mâu thuẫn với bước CA ký CSR: certificate do CA ký không phải certificate tự ký.

Lệnh OpenSSL dùng `-nodes` tạo private key không mã hóa. OpenSSL 3 đánh dấu tùy chọn này đã cũ và dùng `-noenc` cho cùng ý nghĩa; đổi tên tùy chọn không làm key được bảo vệ. Không đưa private key CA vào repository hay image; giữ nó trong hệ quản lý khóa phù hợp và giới hạn quyền ký. Với leaf key, chỉ workload cần dùng được phép đọc. Sau khi tạo certificate, kiểm tra SAN và issuer thay vì chỉ nhìn Common Name:

~~~sh
openssl x509 -in server-cert.pem -noout -subject -issuer -ext subjectAltName
~~~

## Client dùng transport credentials để xác minh server và trình client certificate

Client cần hai việc độc lập: `RootCAs` xác minh certificate server, còn `Certificates` gửi certificate client để server xác minh. Ví dụ giả định `serverCAPEM` là bundle CA nội bộ đã được phân phối tin cậy. Với CA công khai, client thường dùng trust store hệ điều hành bằng cách để `RootCAs` nil. `ServerName` phải là DNS name dịch vụ cụ thể, khớp SAN; ví dụ dưới đây dùng API gRPC-Go hiện hành. `grpc.NewClient` tạo channel theo kiểu lazy, nên TLS handshake diễn ra khi RPC thực sự được gọi, không phải ngay tại dòng tạo client.

~~~go
func newPaymentsClient(serverCAPEM []byte) (*grpc.ClientConn, error) {
    clientCertificate, err := tls.LoadX509KeyPair("client-cert.pem", "client-key.pem")
    if err != nil {
        return nil, fmt.Errorf("load client certificate: %w", err)
    }

    serverRoots := x509.NewCertPool()
    if ok := serverRoots.AppendCertsFromPEM(serverCAPEM); !ok {
        return nil, errors.New("server CA bundle is empty or invalid")
    }

    conn, err := grpc.NewClient(
        "dns:///payments.internal:443",
        grpc.WithTransportCredentials(credentials.NewTLS(&tls.Config{
            MinVersion:   tls.VersionTLS12,
            RootCAs:      serverRoots,
            ServerName:   "payments.internal",
            Certificates: []tls.Certificate{clientCertificate},
        })),
    )
    if err != nil {
        return nil, fmt.Errorf("create gRPC client: %w", err)
    }
    return conn, nil
}
~~~

Ở server, `ClientCAs` là tập CA dùng xác minh certificate client; `RootCAs` ở client là tập CA dùng xác minh server. Tên trường phản ánh hướng xác minh, vì vậy không nên đổi hai bundle cho nhau. Ví dụ trong sách dùng `ServerName: "*.microservices.dev"`, khiến client kiểm tra một tên wildcard thay vì service name cụ thể. Các đoạn đọc file bằng `ioutil.ReadFile` có thể chuyển sang `os.ReadFile`; API gRPC-Go hiện khuyến nghị `grpc.NewClient` thay cho `grpc.Dial`.

TLS là credential ở cấp channel/connection; bearer token thường là credential ở cấp từng RPC. gRPC-Go có `credentials.PerRPCCredentials` để cung cấp metadata như `authorization` cho lời gọi và cho phép kiểm soát liệu credential có bắt buộc transport bảo mật hay không. Với token, hãy yêu cầu transport security; gRPC khuyến nghị call credentials chuyên dụng thay vì tự gắn token bằng client interceptor. Ở phía server, interceptor vẫn phải xác minh token rồi mới tạo principal. Channel credentials và call credentials có thể được kết hợp, nhưng token không nên đi qua channel không mã hóa.

## TLS xác thực server khác mTLS

| Cấu hình | Client xác minh server | Server xác minh client certificate | Kết quả |
| --- | --- | --- | --- |
| TLS một chiều | Có | Không nhất thiết | Client biết đã tới server đúng; server có thể xác thực caller bằng token. |
| mTLS đã xác minh chain | Có | Có | Hai bên xác minh certificate peer theo trust roots tương ứng. |
| Chỉ yêu cầu client trình certificate, không verify | Client có thể xác minh server | Không đủ | Server không nên coi certificate bất kỳ là identity đã xác minh. |
| Bỏ kiểm tra chain/hostname | Không đáng tin | Tùy server | Kẻ trung gian có thể giả server hoặc lấy dữ liệu/token. |

mTLS hữu ích cho workload identity và service-to-service khi tổ chức quản lý được CA và vòng đời certificate. Certificate workload không thay token/session identity của user; server thường kết hợp chúng theo policy. Hãy ghép chúng trong authorization thay vì gộp thành “bật TLS là an toàn”.

## Interceptor bọc hành vi dùng chung quanh method

Interceptor xử lý logging, metrics, tracing, token authentication, kiểm tra quyền hay chuẩn hóa lỗi cho nhiều method. Unary server interceptor nhận context, thông tin method, request và handler tiếp theo; nó có thể từ chối trước handler hoặc gọi handler rồi quan sát kết quả. Nó dành cho policy dùng chung, không thay business logic riêng của từng loại order.

~~~text
HTTP/2 + gRPC
  → request ID / tracing
  → metrics / logging
  → authentication: lấy principal đã xác minh
  → authorization: kiểm tra method và resource
  → RPC handler
  ← status và response quay ngược qua interceptor
~~~

Trong gRPC-Go, `grpc.ChainUnaryInterceptor` chạy interceptor đầu tiên ở ngoài cùng; các interceptor sau lồng bên trong, handler ở giữa. Response/error quay lại qua wrapper theo chiều ngược. Thứ tự quyết định điều gì được log/đếm và quyền có được kiểm tra trước nghiệp vụ không.

Nếu metrics nằm ngoài authentication, request bị từ chối vẫn có thể được đếm. Nếu authentication bọc authorization, authorization nhận principal đã xác thực. Cache trước authorization mà không tách principal/tenant có thể làm lộ dữ liệu. Không có thứ tự chung cho mọi hệ thống; xác định invariant rồi kiểm tra cả đường request và response.

## Authentication lấy danh tính từ nguồn đã xác minh

Với mTLS, handshake tạo thông tin peer. Server interceptor có thể đọc peer từ context và lấy certificate TLS đã xác minh; nếu không có TLS peer hoặc peer không đạt policy, trả `UNAUTHENTICATED`. Không coi Subject hay `x-user-id` do client gửi là bằng chứng đã xác minh.

~~~go
func authenticationInterceptor(
    ctx context.Context,
    req any,
    info *grpc.UnaryServerInfo,
    handler grpc.UnaryHandler,
) (any, error) {
    p, ok := peer.FromContext(ctx)
    if !ok || p.AuthInfo == nil {
        return nil, status.Error(codes.Unauthenticated, "authenticated peer required")
    }

    tlsInfo, ok := p.AuthInfo.(credentials.TLSInfo)
    if !ok || len(tlsInfo.State.PeerCertificates) == 0 {
        return nil, status.Error(codes.Unauthenticated, "verified client certificate required")
    }

    principal, err := principalFromVerifiedCertificate(tlsInfo.State.PeerCertificates[0])
    if err != nil {
        return nil, status.Error(codes.Unauthenticated, "client identity is not accepted")
    }
    ctx = contextWithPrincipal(ctx, principal)
    return handler(ctx, req)
}
~~~

Đây là skeleton giải thích, không phải middleware dùng nguyên xi. `principalFromVerifiedCertificate` phải ánh xạ certificate theo quy tắc tổ chức, không chấp nhận bất kỳ Subject string nào. TLS xác minh trust chain; mapping sang identity ứng dụng là policy riêng. Với token, interceptor xác minh token rồi tạo principal từ claim tin cậy.

## Metadata là đầu vào cho tới khi được xác thực

gRPC metadata đi cùng headers/trailers. Client có thể gửi `authorization`, `x-request-id` hay `x-user-id`; điều đó chỉ chứng minh caller gửi chuỗi đó. Metadata mang credential, trace context và thông tin transport, nhưng header tên `authenticated-user` không tự thành identity.

Server xác minh credential rồi gắn principal vào context nội bộ. Nếu request qua gateway, chỉ tin metadata identity khi service xác thực gateway, gateway xóa/ghi đè header đầu vào trùng tên và policy ngăn client bỏ qua gateway gọi thẳng service. Network nội bộ không tự bảo vệ header khỏi giả mạo.

Trace ID không bí mật có thể truyền qua metadata sau khi giới hạn độ dài/ký tự. Token là credential nhạy cảm: truyền trên TLS, tránh ghi toàn token vào log, chọn audience/expiry phù hợp và không forward tới dependency không cần. Tài liệu gRPC gợi ý giới hạn mặc định 8 KiB cho Request-Headers; đây là khuyến nghị, không phải giới hạn giống nhau ở mọi server. Proxy và server có thể áp ngân sách khác nhau. Giữ token/metadata gọn và không dùng header làm kênh payload lớn.

## Authorization kiểm tra method và quyền trên object

Sau authentication, authorization áp policy cho principal. Role chung như `orders:read` có thể là bước đầu; nhiều hệ còn so sánh tenant/owner của order với principal. Nếu handler truy vấn theo `orderID`, phải kiểm tra quyền object trước khi trả dữ liệu. Có quyền gọi method không nghĩa được đọc mọi object.

~~~text
principal = payments-worker
method    = OrderService.GetOrder
resource  = order ord-741, tenant=acme
policy    = service identity được đọc order của tenant acme?
decision  = allow hoặc PERMISSION_DENIED
~~~

Dùng `UNAUTHENTICATED` khi thiếu hoặc không xác minh được identity. Dùng `PERMISSION_DENIED` khi identity đã biết nhưng policy từ chối. Status giúp client phân loại; không nên làm lộ việc order tồn tại nếu caller không được xem.

Authorization chạy ở server/resource owner; interceptor phía client chỉ tiện ích, không phải ranh giới tin cậy. Nếu có proxy, xác định policy thuộc gateway/service và service có tự kiểm tra quyền object quan trọng không.

## Thứ tự interceptor là một phần của policy

Giả sử RPC qua `requestID`, `metrics`, `authentication`, `authorization`, rồi handler. Request đi từ trái sang phải; response/error quay lại qua wrapper. Nếu authentication từ chối, metrics ở ngoài vẫn có thể ghi nhận; authorization và handler không chạy. Nếu authorization từ chối, principal đã có nhưng handler chưa chạy.

Để `authorization` trước `authentication` làm permission check thiếu principal tin cậy, trừ khi nó tự xác thực. Cache trước authorization có thể trả dữ liệu sai tenant. Error mapping ngoài cùng có thể chuẩn hóa response nhưng phải giữ gRPC status và không che lỗi bảo mật. Chọn thứ tự theo điều cần quan sát, không theo tên middleware.

Unary và streaming RPC dùng interceptor type khác nhau trong Go. Stream interceptor có thể bọc `ServerStream` để đọc context/metadata, nhưng message tới dần; authorization thường cần quyết định trước khi stream mở và đôi khi phải kiểm tra từng message/resource. Unary middleware không tự bao phủ streaming.

## Trace: caller đã xác thực nhưng không được xem đơn

Giả sử user `u-17` có token hợp lệ, được đọc order tenant `acme`, rồi gọi `GetOrder(ord-900)` thuộc tenant `beta`.

1. Client xác minh certificate chain server tới root tin cậy và SAN khớp `orders.internal`; TLS mã hóa connection.
2. Server lấy bearer token từ metadata qua TLS, xác minh chữ ký, issuer, audience, expiry; authentication tạo principal `u-17`.
3. Request-ID/metrics interceptor ghi nhận RPC; authentication thành công nên authorization kiểm tra quyền.
4. Authorization lấy tenant/owner của `ord-900`, so với `acme` rồi từ chối.
5. Handler không trả nội dung đơn; client nhận `PERMISSION_DENIED`.

Nếu chỉ đổi điều kiện cuối để `ord-900` thuộc `acme`, authorization có thể cho phép và handler trả order. Nếu certificate server sai SAN, handshake lỗi trước bước 2. Nếu token hết hạn, authentication từ chối trước khi kiểm tra tenant. Các lỗi dừng ở ranh giới khác nhau nên cần quan sát riêng.

## Tự kiểm tra: mTLS có cho service đọc mọi order không?

Không. mTLS có thể xác minh peer giữ private key của certificate do CA tin cậy cấp. Authentication ánh xạ certificate thành principal; authorization vẫn xét method, tenant và object. Nếu nhiều service dùng chung certificate workload, policy có thể cần thêm identity, token hoặc claim để phân quyền hẹp hơn.

## Xoay vòng certificate và kiểm soát vận hành

Certificate có hạn, key có thể lộ, CA có thể cần thay. Kế hoạch cấp phát/rotate phải ghi owner, hostname/SAN, CA chain, expiry, nơi lưu key, workload nào tin bundle nào, và cách thu hồi/xóa credential cũ. Deploy root mới trước certificate mới, xác nhận workload đã nạp bundle rồi mới gỡ root cũ.

Log lỗi handshake/authentication bằng loại lỗi và identity cần để điều tra, nhưng không ghi private key, bearer token hay toàn chain vào application log nếu không có nhu cầu rõ. Theo dõi riêng TLS handshake, credential validation, authentication và authorization; gộp thành “gRPC unavailable” sẽ khó biết request dừng ở lớp nào.

## Đối chiếu nguồn

Chương 6, *gRPC Microservices in Go*, được đọc theo hai block: R106 xem PDF vật lý pp.112–113, gồm phần mở đầu TLS và Figures 6.6–6.7 về xác minh server/client; R114 đọc pp.114–119 về tạo và ký certificate, transport credentials, mTLS và phần tổng kết. Hình 6.8 được giải thích theo trust root, leaf certificate và hướng xác minh của hai bên. Các lệnh tạo certificate trong sách có tên file không nhất quán, SAN lặp và dùng `0.0.0.0`/wildcard như danh tính đích; phần ghi chú nêu rõ các điểm đó, sự khác nhau giữa CSR được CA ký và certificate tự ký, cùng ý nghĩa key không mã hóa của `-nodes`. Ví dụ Go được cập nhật sang `grpc.NewClient`, `os.ReadFile` và hostname cụ thể; server cần `RequireAndVerifyClientCert`. `RequireAnyClientCert` trong listing của sách không được xem là xác minh chain. Authentication, authorization và thứ tự interceptor được bổ sung từ tài liệu gRPC/Go hiện hành.

## Tài liệu đối chiếu

- [gRPC Authentication](https://grpc.io/docs/guides/auth/)
- [gRPC Interceptors](https://grpc.io/docs/guides/interceptors/)
- [gRPC Metadata](https://grpc.io/docs/guides/metadata/)
- [gRPC-Go API](https://pkg.go.dev/google.golang.org/grpc)
- [gRPC-Go credentials](https://pkg.go.dev/google.golang.org/grpc/credentials)
- [gRPC-Go peer](https://pkg.go.dev/google.golang.org/grpc/peer)
- [gRPC-Go API: ChainUnaryInterceptor](https://pkg.go.dev/google.golang.org/grpc#ChainUnaryInterceptor)
- [Go crypto/tls](https://pkg.go.dev/crypto/tls)
- [Go crypto/x509](https://pkg.go.dev/crypto/x509)
- [Go io/ioutil](https://pkg.go.dev/io/ioutil)
- [Go os.ReadFile](https://pkg.go.dev/os#ReadFile)
- [OpenSSL req](https://docs.openssl.org/master/man1/openssl-req/)
- [OpenSSL x509](https://docs.openssl.org/master/man1/openssl-x509/)
- [gRPC-Go API: NewClient](https://pkg.go.dev/google.golang.org/grpc#NewClient)
- [gRPC HTTP/2 protocol](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md)

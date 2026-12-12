---
title: "Kiểm thử và vận hành service gRPC Go"
category: "Network"
tags: ["grpc", "go", "testing", "deployment", "kubernetes", "shutdown"]
description: "Chọn đúng ranh giới kiểm thử cho service gRPC, triển khai artifact có thể lặp lại, theo dõi readiness và dừng server mà không cắt ngang request đang chạy."
updated: 2026-11-28
translationKey: "network/grpc-go-testing-deployment-and-lifecycle"
draft: false
---

Một ứng dụng gọi `CreateOrder` qua gRPC. Hàm nghiệp vụ có thể đúng khi gọi trực tiếp trong unit test, nhưng request thật vẫn có thể hỏng vì server đăng ký sai service, protobuf không giải mã như dự kiến, interceptor từ chối metadata hoặc deployment đưa traffic vào Pod chưa sẵn sàng. Khi thay phiên bản, một RPC streaming còn chạy cũng có thể bị cắt giữa chừng.

Chương 7 mở đầu bằng sự khác nhau giữa kiểm tra thủ công và tự động. Kiểm tra thủ công thường phải khởi động các service phụ thuộc rồi tự đi hết luồng, nên tốn thời gian và làm chậm phản hồi khi code đổi. Test tự động cho kết quả sớm hơn, nhưng mỗi loại chỉ nhìn thấy một phần của hệ thống; vì vậy ta cần chọn đúng ranh giới thay vì cố dùng một bài test để chứng minh mọi thứ.

Ta cần nhiều lớp kiểm tra vì mỗi lớp nhìn thấy một phần khác nhau của hệ thống. Unit test xác nhận quy tắc nghiệp vụ nhanh. RPC test đi qua generated client và server để kiểm tra biên giao thức. Integration test nối adapter với database thật. End-to-end test kiểm tra cấu hình và luồng qua nhiều service. Khi triển khai, readiness quyết định Pod có nhận request mới hay không; graceful shutdown cho request đang chạy cơ hội kết thúc trong một khoảng thời gian có giới hạn.

Bài này đi theo một luồng xuyên suốt: kiểm tra service Đơn hàng, đưa image vào cụm, rồi thay một replica trong lúc có RPC đang hoạt động. Các khái niệm chung về [kiểm thử từ lớp sở hữu hành vi](/vi/notes/go/testing-behavior-boundaries-and-top-down/) và [gắn dependency tại composition root](/vi/notes/go/service-usecases-transactions-and-repositories/) đã có bài riêng; ở đây ta tập trung vào biên gRPC và quá trình vận hành.

## Một test chỉ chứng minh điều mà nó thật sự đi qua

Giả sử test gọi thẳng `orderServer.CreateOrder(ctx, request)`. Test có thể kiểm tra handler trả đúng status và response cho dữ liệu đã cho. Nhưng lời gọi trực tiếp bỏ qua serialization protobuf, generated client, đăng ký service, network transport và interceptor chain. Nếu interceptor xác thực token bị cấu hình sai, test đó vẫn xanh.

Ngược lại, một end-to-end test chỉ biết cả luồng có chạy được hay không. Khi thất bại, nguyên nhân có thể nằm ở logic đặt hàng, cấu hình gRPC, database, DNS, image hoặc môi trường CI. Không có một loại test nào vừa nhanh, vừa cô lập lỗi tốt, vừa chứng minh toàn bộ deployment thật.

| Lớp kiểm thử | Đường đi chính | Lỗi nào nó giúp phát hiện? | Chi phí và điểm mù |
| --- | --- | --- | --- |
| Unit test | Use case/service với fake cho port bên ngoài | Nhánh nghiệp vụ, validation, trạng thái và cách xử lý lỗi | Không chứng minh adapter, protobuf hay cấu hình server đúng. |
| RPC test | Generated client → gRPC server → adapter/handler | Serialization, status mapping, đăng ký service, interceptor và metadata | Có thể chạy trong bộ nhớ nên không kiểm tra TCP, TLS hay mạng giữa máy. |
| Integration test | Adapter và dependency thật, thường là database | SQL, migration, transaction, driver và cách adapter tương tác với hệ thật | Khởi động chậm hơn; cần dữ liệu và tài nguyên được cô lập. |
| End-to-end test | Client đi qua nhiều service trong một stack | Cấu hình, DNS, routing, credentials và luồng nghiệp vụ tích hợp | Chậm, khó chẩn đoán hơn; nên giữ cho các luồng rủi ro cao. |

“Kim tự tháp kiểm thử” diễn tả xu hướng: nhiều kiểm tra nhỏ, tập trung; ít kiểm tra toàn hệ thống hơn. Nó không quy định một tỷ lệ phần trăm cố định cho mọi nhóm. Nếu một rủi ro chỉ xuất hiện ở giao thức, thêm unit test cho cùng một hàm không thay thế được RPC test.

Trong chương này, **system under test** (SUT) là phần mềm đang được kiểm tra; tùy câu hỏi, nó có thể là một class, một module hoặc cả ứng dụng. Một **test suite** gom những scenario liên quan để kiểm tra cùng SUT. Ví dụ với `CreateOrder`, ta có thể kiểm tra tạo đơn thành công, user không hợp lệ, sản phẩm không hợp lệ và lỗi mạng. Các ca này kiểm tra những kết quả khác nhau của một hành vi, thay vì đếm số hàm trong một file.

## Kiểm tra quy tắc nghiệp vụ qua service, không qua generated code

Với một đơn hàng, use case có thể kiểm tra giỏ hàng, gọi `PaymentPort` và lưu đơn qua `DBPort`. Unit test cần bảo vệ contract quan sát được: đầu vào nào được chấp nhận, lỗi dependency biến thành kết quả gì và side effect nào được phép xảy ra. Thứ tự gọi hay việc đơn đã được lưu khi thanh toán lỗi phải theo contract thật; không thể suy ra chỉ từ tên hàm.

Fake là một implementation nhỏ do test kiểm soát. Nó có thể trả “thanh toán bị từ chối” hoặc ghi lại mã đơn được lưu. Dùng fake khi điều ta cần biết là kết quả của quy tắc. Mock có thể hữu ích khi số lần gọi hoặc thứ tự tương tác là một phần của contract, nhưng nếu test bắt buộc mọi lời gọi nội bộ theo đúng chuỗi hiện tại, một refactor vô hại cũng làm test vỡ.

Nếu test hỏi use case tạo đơn ra sao, SUT là use case; repository và payment port là dependency. Quy trình có bốn bước: chuẩn bị SUT cùng dependency, gọi hành động, so kết quả thực tế với điều mong đợi, rồi dọn tài nguyên đã tạo. Ví dụ sách dùng `Fibonacci(3) = 2`: với hàm thuần này, ta có thể bỏ bước chuẩn bị dependency và dọn dẹp, chỉ cần gọi hàm rồi so kết quả. Khi SUT là service có database hoặc container, setup và teardown trở thành một phần của fixture. Tên test nên nói scenario và kết quả quan sát được, để khi nó hỏng ta biết contract nào bị phá.

Ta có thể tự viết fake khi nó chỉ cần giữ trạng thái đơn giản, hoặc dùng mock để điều khiển dependency theo từng scenario. Ví dụ xuyên suốt sách dùng `DBPort` và `PaymentPort`: mock thủ công nhúng `mock.Mock` của `testify`, để method gọi `Called` và test đặt kết quả bằng `On(...).Return(...)`. Cho happy path, cả `Save` và `Charge` thành công; các ca riêng làm `Save` trả lỗi kết nối hoặc `Charge` báo lỗi thanh toán. Khi interface nhiều, sách dùng `mockery` để sinh các method lặp lại. Lệnh `mockery --all --keeptree` trong sách thuộc phiên bản công cụ của ví dụ; Mockery v3 hiện tổ chức phạm vi sinh qua `.mockery.yml` (có thể khởi tạo bằng `mockery init`) rồi chạy `mockery`. Hãy ghim phiên bản, chỉ định package/interface, review file được sinh và chạy lại generator khi interface đổi; không sửa file sinh như thể nó là nguồn chân lý. Generator tiết kiệm boilerplate, không quyết định port nào là ranh giới tốt hay scenario nào cần assertion. Mock vẫn có thể khóa test vào lời gọi nội bộ không thuộc contract, nên chỉ kỳ vọng tương tác cần thiết. Nếu mock phức tạp hơn hành vi cần kiểm tra, fake nhỏ thường dễ đọc hơn.

Đừng viết test chỉ để xác nhận getter do `protoc` sinh ra trả lại field vừa gán. Code đó thuộc generator và đã có contract riêng. Trong `PlaceOrder` của sách, thứ tự thực thi là `db.Save(&order)` rồi mới `payment.Charge(&order)`. Nếu `Save` lỗi, lỗi đó được trả về ngay. Nếu lưu thành công nhưng `Charge` báo `insufficient balance`, use case đổi lỗi thành status `INVALID_ARGUMENT`, message `order creation failed` và detail `BadRequest.FieldViolation` có field `payment` cùng mô tả lỗi; response trả về một `Order` rỗng. Vì `Save` đã chạy trước, ca thanh toán thất bại này không tự chứng minh đơn chưa được ghi. Đoạn code không cho thấy rollback hay bước bù trừ nào, nên nếu ứng dụng cần bảo đảm khác thì phải định nghĩa và test side effect đó riêng.

Trong sách, test payment failure kiểm tra cả status code, message và field detail; test database failure kiểm tra thông báo `connection error`. Đây là lý do chỉ kiểm tra `err != nil` chưa đủ: caller có thể cần phân biệt lỗi nào xảy ra và trường nào không hợp lệ. Đồng thời, không nên sao chép thứ tự `Save` rồi `Charge` thành quy tắc chung cho mọi hệ thống; đó là hành vi của ví dụ cụ thể và cần được đánh giá theo contract nghiệp vụ.

## Một unit test đi theo bốn bước của SUT

“Unit” không nhất thiết là một hàm nhỏ. SUT là phần có hành vi ta muốn kiểm tra: có thể là hàm thuần, use case, adapter hoặc cả ứng dụng. Figure 7.2 gom nhiều scenario thành một test suite cho cùng SUT: một đường thành công và các ca như user không hợp lệ, sản phẩm không hợp lệ hay lỗi mạng. Mỗi ca cần một đầu vào, điều kiện chạy và kết quả mong đợi rõ ràng.

Một test tự động thường đi qua bốn bước:

1. **Setup:** tạo SUT và chuẩn bị dependency cần thiết.
2. **Invoke:** gọi hành động cần kiểm tra.
3. **Verify:** đối chiếu kết quả quan sát được với contract mong đợi.
4. **Teardown:** giải phóng tài nguyên test đã tạo.

Hàm thuần như ví dụ Fibonacci không cần database hay fixture nên có thể bỏ setup/teardown. Khi test tạo server, file, container hoặc connection, hãy dọn tài nguyên ngay cả khi assertion thất bại; trong Go, `t.Cleanup` gắn cleanup với vòng đời test. Tên test nên nêu scenario và kết quả, không chỉ tên method.

~~~go
func TestFibonacci(t *testing.T) {
    got := Fibonacci(3)
    const want = 2
    if got != want {
        t.Fatalf("Fibonacci(3) = %d, want %d", got, want)
    }
}
~~~

Sách minh họa thêm bằng `testify/assert`. Với thư viện này, thứ tự đúng là `assert.Equal(t, expected, actual)`. Listing trong sách truyền `actual` trước `expected`; phép so sánh vẫn đúng/sai như nhau, nhưng thông tin expected/actual khi báo lỗi bị đảo. Ví dụ Fibonacci chỉ minh họa cách viết test: cách đệ quy đó tính lại nhiều nhánh nên thời gian tăng theo cấp số mũ, còn nhánh `n <= 1` trả thẳng cả đầu vào âm. Một test tại `n = 3` không chứng minh hiệu năng hay hành vi cho toàn bộ miền đầu vào.

## Mock cho ta điều khiển dependency; assertion phải bảo vệ contract

Mock hữu ích khi test cần điều khiển chính xác kết quả của dependency hoặc xác nhận một tương tác thuộc contract. Trong ví dụ `PlaceOrder`, `DBPort` và `PaymentPort` là interface nên có thể thay bằng mock; đây là unit test cho use case, không phải bài kiểm tra MySQL hay kết nối tới Payment service. Muốn xác nhận SQL, transaction hoặc giao thức giữa hai service, hãy dùng integration/E2E test ở ranh giới tương ứng.

Testify mock ghi lại lời gọi qua `Called` và trả các giá trị đã cấu hình bằng `On(...).Return(...)`. Lời gọi bất ngờ có thể làm mock panic; chiều ngược lại, chỉ khai báo kỳ vọng mà không xác nhận chúng đã được gọi chưa thì chưa chứng minh nhánh code thực sự dùng dependency đó. Hãy gọi `AssertExpectations` cho những tương tác bắt buộc và `AssertNotCalled` khi một nhánh phải dừng trước dependency sau:

~~~go
db.On("Save", mock.Anything).Return(dbErr)

_, err := app.PlaceOrder(order)
if !errors.Is(err, dbErr) {
    t.Fatalf("PlaceOrder() error = %v, want %v", err, dbErr)
}

db.AssertExpectations(t)
payment.AssertNotCalled(t, "Charge", mock.Anything)
~~~

Trong nhánh database lỗi, use case phải trả lỗi lưu và không gọi Payment. Happy path nên kiểm tra cả kết quả trả về lẫn những lời gọi bắt buộc, thay vì chỉ khẳng định `err == nil`. Chỉ ràng buộc thứ tự gọi khi thứ tự đó ảnh hưởng kết quả nghiệp vụ; nếu không, mock sẽ khiến test vỡ vì một refactor nội bộ vô hại.

Trong listing `PlaceOrder` của sách, `Save` chạy trước `Charge`. Nếu `Save` lỗi, use case trả ngay. Nếu `Charge` lỗi, dữ liệu có thể đã được lưu trước đó; đổi lỗi thành `INVALID_ARGUMENT` không tự rollback row. Test cần thể hiện chính sách đã chọn: database transaction, trạng thái pending, xóa/bù trừ, hay chấp nhận một order chưa thanh toán. Code minh họa không cho thấy rollback hay bước bù trừ, nên không thể kết luận side effect đã được hoàn tác.

Hai chỗ trong listing cần được đọc cẩn thận. `status.FromError` trả thêm cờ `ok`; với `errors.New(...)` thông thường, status chuyển đổi có code `Unknown` và `ok == false`. Nếu chỉ lấy message để gắn vào field detail, đừng coi status đó là mã lỗi gRPC đáng tin. `status.WithDetails` cũng trả error thứ hai; code thực tế nên xử lý nó thay vì bỏ qua.

## RPC test cần đi qua generated client

Ta có thể chạy gRPC server và client trong cùng process bằng `bufconn`. Listener này tạo một `net.Conn` trong bộ nhớ, nhưng vẫn để generated client đóng gói message, server giải mã, interceptor chạy và status quay về client. Nó kiểm tra lớp RPC thật mà không cần mở port TCP.

Ví dụ dưới đây là khung minh họa; tên package và method phải khớp với `.proto` của ứng dụng. Test nên đăng ký implementation thật của adapter gRPC và gọi bằng client được sinh từ cùng contract:

```go
listener := bufconn.Listen(1 << 20)
server := grpc.NewServer()
pb.RegisterOrderServiceServer(server, orderAdapter)

serveDone := make(chan error, 1)
go func() { serveDone <- server.Serve(listener) }()
t.Cleanup(func() {
    server.Stop()
    _ = listener.Close()
    <-serveDone
})

ctx, cancel := context.WithTimeout(context.Background(), time.Second)
defer cancel()
conn, err := grpc.NewClient(
    "passthrough:///bufnet",
    grpc.WithContextDialer(func(ctx context.Context, _ string) (net.Conn, error) {
        return listener.DialContext(ctx)
    }),
    grpc.WithTransportCredentials(insecure.NewCredentials()),
)
if err != nil {
    t.Fatal(err)
}
defer conn.Close()

client := pb.NewOrderServiceClient(conn)
got, err := client.CreateOrder(ctx, &pb.CreateOrderRequest{CustomerId: "c-17"})
```

Sau lời gọi, kiểm tra response, status và side effect mà contract hứa. Ví dụ, nếu `CreateOrder` trả về `INVALID_ARGUMENT` khi thiếu `customer_id`, hãy xác nhận client nhận đúng code đó; không chỉ so chuỗi mô tả lỗi. Một test khác có thể gửi metadata giả để xác nhận interceptor từ chối request, rồi gửi credentials hợp lệ để xác nhận call đi tiếp.

Nếu `protoc` sinh interface server mới, phần code tự viết phải triển khai interface đó; test nên đăng ký implementation qua hàm `Register...Server` do generator tạo. CI có thể chạy bước sinh code rồi kiểm tra diff để phát hiện `.proto` và generated source không khớp. Đây là kiểm tra tính tái lập của contract; nó không thay test hành vi RPC.

`bufconn` không phải mạng TCP thu nhỏ. Nó không kiểm tra handshake TLS, DNS, load balancer, NetworkPolicy, socket timeout hay cách proxy xử lý HTTP/2. Nếu các điều đó thuộc rủi ro cần bảo vệ, chạy thêm integration test với listener TCP hoặc môi trường tương ứng. Không cần đưa mọi test lên TCP: chọn biên nhỏ nhất vẫn quan sát được lỗi đang lo.

Test qua RPC cũng không nhất thiết cần database thật. Adapter có thể nhận service thật, còn service dùng fake cho port database. Như vậy một test kiểm tra request decode, interceptor, handler, service và response encode mà vẫn giữ dữ liệu nghiệp vụ có thể dự đoán.

Khi cần dò tay một endpoint, `grpcurl` có thể dùng server reflection để khám phá service và message schema; nếu server không bật reflection, hãy cung cấp file `.proto` hoặc descriptor set. Reflection là tùy chọn và không tự bật trên gRPC server. Ví dụ của sách chỉ đăng ký reflection trong môi trường development. Trước khi mở nó trên endpoint công khai, hãy cân nhắc việc client có thể liệt kê các service và method được expose. Dò tay giúp xem server đang công bố gì, nhưng không thay RPC test dùng generated client để kiểm tra contract và hành vi.

### Một lần gọi tay nối service đang chạy với hợp đồng Protobuf

Ví dụ của sách khởi động MySQL bằng container, rồi chạy Order service với `DATA_SOURCE_URL`, `APPLICATION_PORT` và `ENV`. Đây là một smoke test local tối giản để có endpoint thật mà gọi; lệnh `docker run -p 3306:3306` publish cổng database ra host, dùng tài khoản root và mật khẩu mẫu, nhưng không khai báo volume hay bước chờ database sẵn sàng. Vì không có `-d`, Docker giữ terminal gắn với container; chạy service ở terminal khác hoặc chủ động chọn cách chạy nền phù hợp. Không dùng mật khẩu mẫu hay cấu hình này trên môi trường công khai.

Sách gợi ý `go mod tidy` khi gặp lỗi dependency. Lệnh đó đồng bộ `go.mod` và `go.sum` với package/test trong module; nó không sửa mọi lỗi mạng, API hay compile. Hãy đọc diff sau khi chạy và xem [ghi chú về module và dependency trong Go](/vi/notes/go/modules-dependencies-and-workspaces/).

Lời gọi trong sách dùng `grpcurl -d` để gửi JSON tới `Order/Create` ở `localhost:3000`; response trả `orderId`. JSON giúp người đọc nhìn request dễ hơn, còn grpcurl vẫn cần schema từ reflection hoặc file `.proto`/descriptor để ánh xạ JSON sang Protobuf. Cờ `-plaintext` chủ động bỏ TLS, vì vậy ví dụ chỉ phù hợp với server local/dev được cấu hình tương ứng. Một response thành công xác nhận đường gọi cơ bản, không thay cho RPC test các lỗi, status, interceptor và hành vi nghiệp vụ.

### Một endpoint công khai có thể gọi dependency chỉ nằm trong mạng dịch vụ

Ở phần chạy thử cuối Chương 5, sách khởi động Payment với database riêng trên cổng `3001`, rồi chạy Order trên `3000` với `PAYMENT_SERVICE_URL=localhost:3001`. Client chỉ gọi `Order/Create`; Order gọi Payment khi use case cần thu tiền. Đây là topology local của hai process trên cùng máy, không phải địa chỉ có thể chép nguyên vào mọi deployment. Khi hai process nằm trong container riêng, `localhost` trỏ vào chính container; cấu hình Order phải dùng tên service/địa chỉ phân giải được trong network mà cả hai container tham gia.

Sách nói Payment không mở endpoint cho người dùng cuối, còn Order nhận request bên ngoài. “Private endpoint” ở đây mô tả đường định tuyến trong mạng; nó không tự xác thực service gọi, cấp quyền lên đơn hàng hay mã hóa RPC. Hãy ghép ranh giới network với TLS/mTLS và authorization theo [bài bảo mật gRPC](/vi/notes/network/grpc-security-and-interceptors/), đồng thời đọc cách target được lắp tại startup trong [bài về channel và service discovery](/vi/notes/network/grpc-channels-resolution-and-load-balancing/).

Order trong listing được lưu `PENDING` trước khi gọi Payment. Nếu Payment trả lỗi, ví dụ trả lỗi ra RPC nhưng không cho thấy bước rollback hoặc bù trừ nào cho row vừa lưu. Đây là một tình huống cần test qua service contract; xem [Saga, compensation và business invariants](/vi/notes/system-design/sagas-compensation-and-business-invariants/) khi thiết kế trạng thái tiếp theo. Cấu hình `ENV=development`, MySQL với tài khoản/mật khẩu mẫu và plaintext chỉ phù hợp cho luồng thử trên máy local; không dùng chúng làm cấu hình công khai.


## Bản cũ và mới phải cùng sống được trong lúc rollout

Rolling update thường để replica cũ và mới cùng phục vụ trong một thời gian. Client cũng không cập nhật đồng thời: một client mới có thể gọi server cũ; một client cũ có thể gọi server mới. Vì vậy cần xét hai chiều, không chỉ chạy client và server cùng build.

| Client | Server | Câu hỏi cần kiểm tra |
| --- | --- | --- |
| Cũ | Mới | Request cũ có còn được server mới hiểu? Client cũ có bỏ qua field mới trong response? |
| Mới | Cũ | Server cũ xử lý field mới theo quy tắc protobuf ra sao? Client mới có xử lý field vắng mặt hoặc giá trị mặc định không? |

Các test này phải dùng artifact contract được tạo từ hai phiên bản schema khác nhau. Nếu cả hai phía được generate từ cùng file mới nhất, test không mô phỏng được rollout hỗn hợp. Khi schema thay đổi, tạo ma trận phiên bản cho những cặp thực sự có thể gặp trong production. Tính tương thích chi tiết của field number, presence và xóa field nằm trong [bài về schema và evolution của Protobuf](/vi/notes/network/grpc-protobuf-schema-and-evolution/); ở đây mục tiêu là xác nhận đường nâng cấp thực tế.

Ví dụ, phiên bản mới thêm `delivery_note`. Server mới phải xử lý request từ client cũ vốn không gửi field này. Client mới gọi server cũ và cần biết response không có ghi chú nghĩa là gì. Nếu nghiệp vụ bắt buộc ghi chú, không nên dùng giá trị mặc định để âm thầm biến request cũ thành hợp lệ; phải có quy tắc chuyển tiếp hoặc tách bước rollout.

## Integration test cần dependency thật và dữ liệu cô lập

Unit test không biết câu SQL có chạy trên engine thật hay migration có tạo đúng constraint. Integration test khởi động database thật, chạy migration, gọi adapter/repository và kiểm tra kết quả qua ranh giới đó. Công cụ như Testcontainers có thể tạo dependency theo test rồi dọn chúng sau khi test kết thúc.

Một test suite nên có quyền sở hữu rõ ràng với container, connection pool, schema và dữ liệu. Sách minh họa `OrderDatabaseTestSuite`: `SetupSuite` khởi động MySQL bằng Testcontainers, dùng SQL wait với câu truy vấn như `SELECT 1` để xác nhận database nhận truy vấn, rồi đưa endpoint cho adapter. Các test gọi `Save` và `Get`, sau đó kiểm tra dữ liệu đọc lại, chẳng hạn `CustomerID`. Mẫu này chứng minh adapter nói chuyện được với engine thật, không chỉ với mock. Ví dụ ghim image `mysql:8.0.30`; đó là phiên bản của ví dụ, không phải khuyến nghị hiện tại. Sách dùng tài khoản `root` cho container thử nghiệm và tự nhắc rằng môi trường thực tế nên dùng user ít quyền hơn. Nếu nhiều test dùng chung database trong suite, hãy cô lập row/schema hoặc xóa dữ liệu đúng cách; chạy song song mà dùng chung state có thể làm kết quả phụ thuộc thứ tự. Dùng deadline và wait strategy cụ thể thay vì ngủ cố định.

Testify suite có hook cho từng test và cho cả suite. Trong API hiện tại, `SetupSuite`/`TearDownSuite` chạy quanh cả suite; `SetupTest`/`TearDownTest` chạy quanh từng test. Phần mô tả hook theo từng test trong sách ghi tên không nhất quán, nên khi viết code hãy dựa vào API của phiên bản Testify đang cài. Container dùng chung có thể được tạo một lần ở cấp suite, còn row hoặc fixture riêng vẫn phải được làm sạch theo từng test.

Danh sách vòng đời trong sách dùng tên `TestSetupTest` và `TestTearDownSuite`; Testify không nhận các tên đó làm hook. Tên hook hiện hành là `SetupTest`, `TearDownTest`, `SetupSuite` và `TearDownSuite`. Hình 7.5 cũng nên được đọc như ý tưởng “một lần cho cả suite, một lần quanh từng test”, không phải danh sách tên API để chép nguyên. Testify suite không hỗ trợ chạy các test song song; nếu muốn dùng `t.Parallel`, hãy chọn cấu trúc test khác hoặc xác nhận rõ phiên bản và giới hạn của thư viện.

Listing `Test_Should_Get_Order` còn bỏ qua lỗi khi tạo adapter, lưu đơn và đọc đơn; nó chỉ so sánh `CustomerID`. Nếu bước lưu thất bại, bài test có thể tiếp tục với dữ liệu không tồn tại; nếu truy vấn lỗi, kết quả trả về có thể không phải đơn hợp lệ. Một bản test đáng tin cần dừng ngay khi khởi tạo hoặc thao tác lỗi, rồi so sánh những thuộc tính thuộc contract của phép round-trip. Vì test dùng chung một database trong suite, mỗi ca cũng phải xóa dữ liệu do mình tạo hoặc dùng schema/database cô lập để kết quả không phụ thuộc thứ tự chạy.

Với API Testcontainers Go hiện hành, module MySQL cung cấp `mysql.Run`, connection string và hàm kết thúc container. Ví dụ rút gọn dưới đây giữ container trong vòng đời của test; code thật cần thêm import, driver SQL và cấu hình theo phiên bản đã ghim:

~~~go
container, err := mysql.Run(ctx, "mysql:8.0.36",
	mysql.WithDatabase("orders_test"),
	mysql.WithUsername("test"),
	mysql.WithPassword(testPassword),
)
if err != nil {
	t.Fatal(err)
}
t.Cleanup(func() {
	if err := testcontainers.TerminateContainer(container); err != nil {
		t.Errorf("terminate MySQL: %v", err)
	}
})
dsn, err := container.ConnectionString(ctx)
if err != nil {
	t.Fatal(err)
}
~~~

`mysql.Run` chỉ trả về sau khi container vượt qua readiness strategy của module; câu SQL như `SELECT 1` là một cách kiểm tra cụ thể khi tự cấu hình SQL wait. Sau khi tạo pool, hãy đóng pool trước khi xóa container. `t.Cleanup` giúp dọn fixture kể cả khi test kết thúc sớm bằng `t.Fatal`; không dùng `log.Fatal` trong hook vì nó thoát process thay vì trả lỗi cho test runner. Tài khoản thử nghiệm nên có quyền tối thiểu cần thiết, còn mật khẩu chỉ dùng trong môi trường disposable.

Nếu mỗi test suite dùng một database chung, khởi tạo migration một lần có thể tiết kiệm thời gian, nhưng mỗi test vẫn phải dọn row mà nó tạo. `t.Cleanup` phù hợp để đóng resource theo vòng đời test. Không chia sẻ mutable global state giữa package tests chỉ để tiết kiệm vài giây: một test lỗi giữa chừng có thể làm các test khác nhận dữ liệu cũ.

Không phải lúc nào cũng cần container cho mọi test. Test business rule nên chạy bằng fake. Test adapter cần database thật. Nếu chỉ cần kiểm tra HTTP hoặc gRPC entrypoint, khởi động server cục bộ có thể nhanh và dễ điều khiển hơn. Phân loại test theo dependency mà nó cần xác minh, rồi tách nhóm chạy nhanh và nhóm cần Docker trong CI.

## End-to-end test xác nhận stack được ghép đúng

Một stack đặt hàng có thể gồm client test, service Đơn hàng, service Thanh toán và database. End-to-end test khởi động các service, gọi RPC từ ngoài biên hệ thống rồi kiểm tra đơn được tạo hoặc bị từ chối theo tình huống. Nó có thể phát hiện service name sai, biến môi trường thiếu, certificate không khớp hoặc thứ tự khởi động khiến ứng dụng chưa sẵn sàng.

`docker compose` mô tả các service, network, port, volume và cấu hình khởi động. Nhưng “container đang chạy” không đồng nghĩa “service sẵn sàng xử lý RPC”. `depends_on` dạng ngắn sắp thứ tự khởi động; để chờ dependency healthy, cấu hình dạng dài với `condition: service_healthy` và health check tương ứng. Điều kiện này chỉ chứng minh check đã qua, không chứng minh cả luồng RPC dùng được. Test cần deadline tổng thể và log khi setup lỗi. Nếu test timeout ở bước `CreateOrder`, cần biết container nào chưa healthy, không chỉ thấy một timeout chung.

Chương 7 đi từ phần database và Payment/Order service đến test cả stack. Ví dụ tổ chức E2E thành một Go module riêng, đặt `docker-compose.yml` và `init.sql` dưới `e2e/resources/`; SQL khởi tạo tạo hai database là `orders` và `payments`. Compose ghép MySQL, Payment và Order bằng `build`, `environment`, `depends_on`, health check, port và volume. Testcontainers dựng stack ở `SetupSuite`; generated gRPC client gọi `Create` rồi `Get` ở Order service và so user/customer cùng các field sản phẩm như mã, số lượng và đơn giá. `TearDownSuite` chạy `docker compose down` sau suite để giải phóng tài nguyên, kể cả khi test thất bại. Lệnh trong sách chỉ chạy suite E2E là `go test -run "^TestCreateOrderTestSuite$"` từ module `e2e`. Nhờ vậy ta tách được ba câu hỏi: adapter có lưu/đọc trên MySQL không, service xử lý Payment ra sao, và đường Order→Payment→database có được nối đúng không. Cấu hình và API Testcontainers trong sách phụ thuộc phiên bản; khi áp dụng phải theo tài liệu hiện hành. Tránh `log.Fatal` trong test setup vì nó thoát process thay vì báo lỗi qua test runner; fixture cần báo lỗi rõ và dọn cả stack đã khởi động dở.

Một điểm cần sửa khi đọc phần Docker Compose của sách là ý nghĩa của `version` và `depends_on`. Compose hiện hành đã hợp nhất các định dạng 2.x/3.x vào Compose Specification; trường `version` trên cùng là thông tin cũ, không còn chọn schema. Lệnh hiện dùng là `docker compose`. Dạng `depends_on` ngắn sắp thứ tự tạo/chạy service nhưng không chờ ứng dụng trong dependency nhận kết nối. Muốn chờ health check, khai báo dạng dài với `condition: service_healthy`; khi đó Compose chờ đúng check ấy qua, chứ không chứng minh Payment hoặc Order đã xử lý được RPC nghiệp vụ.

Phân biệt `ports` với địa chỉ nội bộ: cổng được publish phục vụ test client chạy trên host; các container trong cùng Compose network gọi nhau qua service name và cổng container, chẳng hạn `mysql:3306`. Không cần publish database và Payment chỉ để Order gọi chúng. `healthcheck` MySQL phải kiểm tra bằng đúng thông tin đăng nhập; trong listing của sách, `-ps3cr3t` là cách viết liền option `-p` với mật khẩu `s3cr3t`, không phải mật khẩu khác. `init.sql` qua `/docker-entrypoint-initdb.d` tạo hai database cho container thử nghiệm; nó không phải migration đầy đủ cho mọi schema, và cần môi trường dữ liệu mới để việc khởi tạo lặp lại theo cùng cách.

Listing Order trên trang 137 đặt `PAYMENT_SERVICE_URL` thành `localhost:8081`. Địa chỉ này sai khi Order chạy trong container riêng: `localhost` trỏ về chính container Order. Trên network chung của Compose, Order phải gọi `payment:8081` nếu service có tên `payment` và lắng nghe cổng `8081`. Test client chạy trên host vẫn gọi Order qua `localhost:8080` nhờ ánh xạ `8080:8080`. Hai địa chỉ khác nhau vì chúng nằm ở hai phía của ranh giới container.

Module `e2e` có `go.mod` riêng nên lệnh Go cần được chạy từ module đó, hoặc từ workspace khai báo module ấy; chạy `go test ./...` ở module gốc không tự động đi xuyên qua module con. Giữ stack E2E cho một vài luồng cần kiểm tra việc lắp ghép thật. Khi lỗi xảy ra, lưu log từng service và phân biệt lỗi setup, readiness, RPC và assertion để biết test đã chứng minh điều gì.

Ví dụ test còn có các điểm cần gia cố trước khi dùng thật. `c.Nil(errCreate)` chỉ ghi nhận assertion; nếu RPC lỗi, code vẫn đọc `createOrderResponse.OrderId` và có thể panic. Hãy dừng ca test khi lỗi, kiểm tra response trước khi dùng và đặt deadline cho từng RPC thay vì dùng `context.Background()` không giới hạn. Tạo được `ClientConn` cũng chưa chứng minh Order đã sẵn sàng nhận request; lời gọi RPC có deadline mới kiểm tra đường đi thực tế. Ví dụ dùng `insecure.NewCredentials()` cho môi trường test cục bộ, không phải cấu hình TLS để đưa vào môi trường production.

UUID trong tên Compose project giúp các lần chạy ít đụng tên container và network hơn, nhưng không thay thế việc cô lập dữ liệu giữa các ca test. Suite phải thu dọn stack sau khi test kết thúc và vẫn xử lý được trường hợp khởi động dở dang. Đừng dùng `log.Fatalf` trong setup hoặc teardown: lệnh này thoát cả process, khiến test runner không thể báo lỗi theo cách thông thường và có thể bỏ qua bước dọn dẹp. Ghi lỗi qua test runner, lưu log container và dọn mọi tài nguyên đã tạo.

Code trong sách dùng `testcontainers.LocalDockerCompose`. Khi kiểm tra lại ngày 28/11/2026, tài liệu Testcontainers Go vẫn đánh dấu API này đã deprecated và chỉ rõ `ComposeStack` là lựa chọn thay thế; tài liệu hiện hành yêu cầu Go 1.26 cho module Compose đó. Vì vậy, hãy chọn API theo phiên bản Go của dự án và ghim phiên bản thư viện, thay vì chép nguyên listing của sách.

Giữ E2E cho vài luồng quan trọng và những tích hợp mà test nhỏ không thể mô phỏng đáng tin. Nếu mỗi field đều chỉ được xác nhận qua toàn stack, feedback chậm và nguyên nhân lỗi mơ hồ. Nếu chỉ có unit test, cấu hình Compose, network và service discovery có thể hỏng mà CI vẫn xanh.

## Coverage là tín hiệu về nơi code đã chạy

Go coverage tích hợp báo tỷ lệ **statement** được chạy. Nó không chứng minh assertion bắt được lỗi, test đi qua boundary quan trọng hay contract thật được kiểm tra. Một test gọi handler trực tiếp vẫn có thể tăng coverage của handler nhưng bỏ qua serialization và interceptor.

Có thể bắt đầu bằng các lệnh sau để xem tỷ lệ theo package và mở profile trong trình duyệt:

```sh
go test -cover ./...
go test ./... -coverprofile=coverage.out
go tool cover -func=coverage.out
go tool cover -html=coverage.out
```

`-cover` báo statement coverage; profile giúp tìm package hoặc đoạn code chưa được chạy. Sách minh họa việc đưa kết quả test và coverage vào CI để kiểm tra pull request; một ngưỡng có thể làm check thất bại khi coverage tụt, nhưng tỷ lệ không cho biết assertion có hữu ích hay không. Đừng biến một con số trong ví dụ sách thành mục tiêu chung cho mọi service.

Go 1.20 trở lên còn cho phép biên dịch binary ứng dụng bằng `go build -cover` để thu coverage từ một kịch bản integration chạy qua tiến trình thật. Test harness đặt `GOCOVERDIR`, khởi chạy binary, gửi các request cần đo rồi để tiến trình kết thúc bình thường; `go tool covdata` đọc hoặc gộp dữ liệu thu được. Mặc định, các package trong module chính được đưa vào phép đo; muốn tính thêm dependency thì phải chọn rõ bằng `-coverpkg`. Cách này mở rộng phạm vi quan sát từ test của từng package sang luồng qua nhiều package, nhưng vẫn chỉ đếm statement đã chạy. Nếu tiến trình bị kill đột ngột hoặc panic không được xử lý, profile của lần chạy đó có thể không được ghi đầy đủ.

Hình CI cuối chương mô tả một pull request đi qua test có coverage, static code analysis và vulnerability analysis. Nếu một check thất bại, thay đổi được sửa trước khi merge; sau khi merge vào `main`, pipeline mới build Docker image, có thể gắn version theo Git tag. Đây là một flow minh họa chứ không phải cấu hình bắt buộc cho mọi repository. Trong CI có thể chạy unit test ở mỗi thay đổi, integration test khi dependency sẵn có, rồi E2E cho luồng trọng yếu hoặc trước rollout. Cache và chạy song song chỉ giúp khi fixture độc lập. Nếu test cần database hoặc Compose, báo rõ nhóm đó và giữ log khởi động để lỗi môi trường không bị nhầm thành lỗi nghiệp vụ.

## Từ Dockerfile đến image có thể chạy

Docker image đóng gói binary và những file runtime cần thiết. Multi-stage build tách môi trường biên dịch khỏi image chạy: builder có compiler và dependency build; stage cuối chỉ giữ binary, CA certificates hoặc dữ liệu runtime cần thiết. Cách chia stage làm image gọn hơn, nhưng không tự bảo đảm binary tương thích kiến trúc, chạy với user an toàn hay có đủ certificate.

Hai Dockerfile Payment và Order ở trang 136 minh họa cùng một cấu trúc: build binary Linux trong stage Go rồi chỉ chép binary sang image `scratch`. Đây là ví dụ về ranh giới build/runtime, không phải bảo đảm rằng `scratch` luôn đủ cho ứng dụng. Image này không có sẵn shell, CA bundle hay timezone database; nếu service gọi dependency qua TLS, đọc múi giờ hoặc cần file runtime khác, phải đưa đúng tài nguyên vào image. Tag Go 1.18 và các cờ build trong sách là chi tiết của thời điểm xuất bản, nên cần đối chiếu toolchain và dependency hiện hành trước khi dùng.

Trong ví dụ build từ máy local, các file nguồn được chép từ host phải nằm trong build context. Ở lệnh `docker build -t order:1.0.0 .`, dấu `.` cuối chọn thư mục hiện tại làm context; nó không phải một phần của tên image. Sách in `docker build -t order.` — lệnh đó thiếu dấu cách và thiếu tham số context. Nếu Dockerfile ở thư mục `order` và module Go cũng nằm trong đó, có thể build từ thư mục ấy:

```sh
cd order
docker build -t order:1.0.0 .
```

`COPY . .` chỉ nhìn thấy file trong context, không thể lấy `go.mod` nằm ngoài thư mục được gửi cho builder. Với một monorepo có module ở thư mục gốc, cần chọn context phù hợp, chỉ rõ Dockerfile bằng `-f` và viết lại đường dẫn `COPY`. `.dockerignore` giúp loại `node_modules`, `.git`, file cấu hình cục bộ hoặc dữ liệu không cần build khỏi context; đừng đưa credential vào image hay build argument.

Đẩy image theo digest, hoặc dùng tag mà registry cưỡng chế bất biến, giúp rollout tái lập đúng artifact đã kiểm tra. Tag thông thường có thể bị ghi đè; digest nhận diện nội dung cụ thể. TLS và certificate client-side cần được cấu hình ở đúng trust boundary; xem [bài bảo vệ giao tiếp gRPC](/vi/notes/network/grpc-security-and-interceptors/).

## Kubernetes đưa manifest tới trạng thái chạy

Kubernetes không nhận Dockerfile để chạy trực tiếp. Ta khai báo một object qua API; object đó mô tả loại tài nguyên và trạng thái mong muốn. Manifest thông thường có bốn trường nền tảng: `apiVersion`, `kind`, `metadata` và `spec`. Sách nêu thiếu `metadata` trong danh sách ba trường bắt buộc, đồng thời gọi `spec` là nơi chứa metadata; cách phân biệt đúng là `metadata` nhận diện object, còn `spec` mô tả điều ta muốn hệ thống duy trì. Trạng thái quan sát được thường xuất hiện dưới `status` do Kubernetes cập nhật.

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: order
  labels:
    app: order
spec:
  containers:
    - name: order
      image: registry.example/order:1.0.0
      env:
        - name: PAYMENT_SERVICE_URL
          value: "payment:8081"
      resources:
        requests:
          cpu: "250m"
          memory: "256Mi"
        limits:
          cpu: "500m"
          memory: "512Mi"
```

Khi chạy `kubectl apply -f order.yaml`, kubectl gửi object tới API server. API server xác thực và kiểm tra yêu cầu rồi lưu trạng thái mong muốn vào kho dữ liệu của control plane, thường là etcd. Scheduler chọn node cho Pod chưa được gán node; controller theo dõi các object thuộc trách nhiệm của nó và tạo hoặc điều chỉnh tài nguyên cần thiết. Trên node đã nhận Pod, kubelet dùng Container Runtime Interface (CRI) để yêu cầu runtime tương thích — chẳng hạn containerd hoặc CRI-O — tải image và khởi chạy sandbox cùng container. Kubelet tiếp tục đối chiếu Pod spec với trạng thái đang chạy rồi báo trạng thái quan sát lại cho API server.

Đây là các vòng lặp phối hợp, không phải một lệnh đồng bộ chờ tất cả thành phần hoàn tất. Vì vậy, `kubectl apply` thành công chỉ cho biết API đã chấp nhận object; nó không chứng minh Pod đã được xếp lịch, image tải được hay ứng dụng đã sẵn sàng. Kubernetes 1.24 trở lên cũng không còn tích hợp `dockershim`; Docker vẫn dùng được để build image, nhưng node cần runtime nói chuyện với kubelet qua CRI.

Khi Pod chưa chạy, hãy kiểm tra trạng thái ở từng ranh giới thay vì chỉ đọc kết quả `apply`:

```sh
kubectl get pods,services
kubectl describe pod order
kubectl logs order
kubectl get events --sort-by=.metadata.creationTimestamp
```

`Pending` thường dẫn ta xem scheduler và yêu cầu tài nguyên; `ImagePullBackOff` dẫn tới tên image, registry hoặc pull secret; `CrashLoopBackOff` cần xem log và lần khởi động trước. Những trạng thái này là manh mối chẩn đoán, không phải lời giải tự động.

## Pod là nơi container cùng chạy

Pod là đơn vị nhỏ nhất Kubernetes lập lịch và triển khai. Pod có thể chứa một hoặc nhiều container cần được đặt cùng nhau; chúng dùng chung network namespace nên có cùng địa chỉ IP và có thể gọi nhau qua `localhost`, đồng thời có thể mount cùng volume. Đừng xem mỗi container trong Pod như một replica độc lập. Pod có vòng đời riêng và có thể bị thay bằng Pod mới với IP khác, nên ứng dụng khác không nên giữ Pod IP làm địa chỉ lâu dài.

Trong manifest trên, `requests` và `limits` giải quyết hai câu hỏi khác nhau. Scheduler dùng request để quyết định node nào còn đủ ngân sách; request không phải mức trần tuyệt đối cho lượng dùng thực tế. Limit được runtime thực thi: CPU có thể bị throttle khi chạm limit, còn vượt memory limit có thể khiến container bị hệ điều hành kết thúc với trạng thái như `OOMKilled`. Một workload không đặt ngân sách có thể được xếp lịch dựa trên thông tin quá lạc quan và tranh chấp tài nguyên với workload khác.

Pod chỉ cho ta một đơn vị chạy. Resource cấp cao hơn mới chịu trách nhiệm giữ số replica và thay Pod khi cần. Vì thế khi kiểm tra một ứng dụng, hãy phân biệt “container process đang chạy” với “đúng số Pod đang tồn tại” và “Pod đủ điều kiện nhận traffic”.

## Deployment giữ số replica và điều phối phiên bản

Deployment là resource ta thường sửa để triển khai một phiên bản ứng dụng. Deployment controller theo dõi trạng thái mong muốn trong `spec`, tạo ReplicaSet để giữ số Pod tương ứng, rồi điều chỉnh các ReplicaSet khi template Pod thay đổi. ReplicaSet giữ số lượng Pod phù hợp; Deployment quản lý lịch sử và quá trình chuyển giữa các template. Ta khai báo Deployment thay vì tự tạo từng Pod hoặc tự điều khiển ReplicaSet.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: payment
  labels:
    app: payment
spec:
  replicas: 2
  selector:
    matchLabels:
      app: payment
  template:
    metadata:
      labels:
        app: payment
    spec:
      containers:
        - name: payment
          image: registry.example/payment:1.0.2
          env:
            - name: APPLICATION_PORT
              value: "8081"
            - name: DATA_SOURCE_URL
              valueFrom:
                secretKeyRef:
                  name: payment-db
                  key: dsn
```

`replicas: 2` là trạng thái mong muốn, không phải lời hứa rằng hai Pod luôn khỏe. Bộ chọn `spec.selector` phải khớp với label trong `spec.template.metadata.labels`; nếu không, API từ chối manifest. Trong `apps/v1`, selector không thể đổi sau khi tạo Deployment, nên hãy chọn label ổn định ngay từ đầu. Tránh để nhiều controller có selector chồng lấn, vì chúng có thể cùng nghĩ rằng mình quản lý một Pod.

Khi đổi image trong template, Deployment tạo ReplicaSet mới rồi tăng replica của bản mới và giảm bản cũ theo chiến lược rollout. Hai phiên bản có thể cùng tồn tại trong lúc chuyển; cách điều chỉnh số Pod và điều kiện hoàn tất được giải thích ở phần rollout bên dưới. Có thể theo dõi bằng `kubectl rollout status deployment/payment`; nếu phiên bản mới lỗi, `kubectl rollout undo deployment/payment` khôi phục template trước đó khi lịch sử còn được giữ.

Rollback chỉ quay lại template của workload. Nó không hoàn tác migration database, dữ liệu đã ghi, thay đổi bên ngoài hay side effect mà bản mới đã tạo. Vì vậy, rollout cần đi cùng thay đổi tương thích ngược ở giao thức và dữ liệu. Ví dụ trong sách đặt `root:changeit` thẳng vào biến môi trường DSN; đó là thông tin đăng nhập mẫu, không nên chép vào manifest production. Dùng Secret hoặc bộ quản lý secret phù hợp và giữ nguyên nguyên tắc rằng Secret cần được bảo vệ bằng quyền truy cập và mã hóa lưu trữ.

## Service giữ địa chỉ ổn định cho nhóm Pod

Pod có thể đổi IP sau khi bị thay thế. Service kiểu ClusterIP — loại mặc định thường dùng — tạo một địa chỉ ổn định cho nhóm backend; selector so khớp label trên Pod, còn EndpointSlice ghi lại endpoint và trạng thái sẵn sàng để data plane chọn đích. Headless Service và `ExternalName` là các biến thể có hành vi địa chỉ khác. Ví dụ, Service tên `payment` có thể chọn Pod mang label `app: payment` và cho Order gọi `payment:8081` trong cùng namespace. `localhost:8081` bên trong Order lại trỏ về chính Pod Order, không phải Payment.

```yaml
apiVersion: v1
kind: Service
metadata:
  name: payment
spec:
  selector:
    app: payment
  ports:
    - name: grpc
      port: 8081
      targetPort: 8081
```

Thông thường, kube-proxy theo dõi Service và EndpointSlice rồi cấu hình luật chuyển tiếp trên node. Một số network plugin thay kube-proxy bằng data plane riêng. Dù cách triển khai nào, kube-proxy không phải thành phần mặc định đứng trước Internet để nhận mọi request; nó thực hiện phần service proxy trong mạng cluster. Nếu selector sai, Service vẫn có thể tồn tại nhưng không có endpoint backend phù hợp.

Service giữ tên và điểm đến ổn định khi các Pod được thay thế. Bốn kiểu thường gặp khác nhau ở nơi client có thể tiếp cận:

| Kiểu | Đường vào | Dùng khi |
| --- | --- | --- |
| `ClusterIP` | Địa chỉ nội bộ của cluster; đây là mặc định | Service được workload trong cluster gọi |
| `NodePort` | Một cổng tĩnh trên node, chuyển tiếp tới cùng nhóm backend | Cần đường vào ở tầng node hoặc đang dựng môi trường đơn giản; phải quản lý IP node và firewall |
| `LoadBalancer` | Load balancer bên ngoài do cloud provider hoặc controller cung cấp | Cần địa chỉ ngoài trực tiếp cho Service và cluster có tích hợp tương ứng |
| `ExternalName` | DNS trả về CNAME tới hostname khác | Chỉ ánh xạ tên DNS; kiểu này không proxy tới Pod |

`port` là cổng Service công bố; `targetPort` là cổng ứng dụng trong Pod. Ví dụ, `port: 80` và `targetPort: 8081` cho phép client gọi cổng 80 trong khi container nghe 8081. Với gRPC, Service chủ yếu chuyển tiếp kết nối TCP tới backend; nó không hiểu RPC method, tự mã hóa TLS hay tự cấp certificate. NodePort mặc định được cấp từ dải 30000–32767 nhưng cluster có thể cấu hình dải khác. LoadBalancer cũng không đồng nghĩa Kubernetes luôn tự tạo một thiết bị: việc provision diễn ra bất đồng bộ và cần provider/controller hỗ trợ; địa chỉ được công bố trong `status.loadBalancer`.

Một Ingress controller hoặc Gateway có thể gom nhiều route sau một điểm vào, như Figure 8.8 minh họa, nhưng số load balancer và topology thực tế tùy controller, cloud và cấu hình. Đừng suy ra rằng mỗi Service `LoadBalancer` luôn cần đúng một thiết bị riêng hoặc rằng mọi Ingress chắc chắn dùng chung một thiết bị.

Nếu Service tồn tại nhưng client vẫn không kết nối được, lần lượt kiểm tra DNS/địa chỉ Service, selector và EndpointSlice, cổng `port`–`targetPort`, rồi mới kiểm tra Gateway/Ingress controller và TLS. Cách đi từng hop này cho biết traffic mất trước hay sau khi tới Pod.

## Ingress là rule; controller mới thực thi routing

Ingress resource mô tả host, path và backend cho traffic HTTP(S); chính controller theo dõi các resource đó rồi lập trình proxy hoặc load balancer. Một cluster không có Ingress controller thì object Ingress chỉ nằm trong API, không tự tạo đường truyền. Kubernetes giữ Ingress API ổn định nhưng đã đóng băng việc phát triển tính năng mới và khuyến nghị Gateway API cho nhu cầu mới.

Manifest sách dùng annotation `kubernetes.io/ingress.class: nginx`, annotation `nginx.ingress.kubernetes.io/backend-protocol: GRPC`, redirect HTTPS và một path ví dụ. Annotation `kubernetes.io/ingress.class` đã deprecated từ Kubernetes 1.18; manifest mới nên tham chiếu `IngressClass` qua `spec.ingressClassName`. Annotation backend protocol thuộc NGINX controller, không phải trường chuẩn mà mọi controller phải hiểu; cú pháp Helm và cấu hình proxy trong sách cũng gắn với phiên bản triển khai cụ thể. Gateway API có `GRPCRoute` để khai báo routing theo gRPC service/method và yêu cầu implementation hỗ trợ HTTP/2 trực tiếp, nhưng vẫn cần cài một Gateway implementation. Chart trong sách cài dự án cộng đồng `kubernetes/ingress-nginx`; dự án controller cụ thể này đã được retire ngày 24/03/2026. Các sản phẩm NGINX khác là dự án riêng. Khi đọc ví dụ, giữ lại mô hình “client → điểm vào → rule → Service”, rồi chọn controller được hỗ trợ cho môi trường đang dùng.

## Cấu hình và certificate ở đúng ranh giới

ConfigMap dành cho cấu hình không bí mật. Kubernetes Secret tách dữ liệu nhạy cảm khỏi cấu hình thường, nhưng giá trị trong trường `data` được Base64 encode chứ không mã hóa; trường `stringData` nhận chuỗi thường rồi Kubernetes chuyển đổi khi lưu. Secret mặc định không được mã hóa trong etcd. Cần cấu hình encryption at rest, giới hạn quyền RBAC và workload nào được đọc hoặc mount Secret, đồng thời không ghi giá trị ra log. Tạo object Secret không tự tạo confidentiality.

cert-manager được cài như một hệ thống trong cluster, gồm các CRD để Kubernetes nhận biết resource như `Certificate`, `Issuer` và `ClusterIssuer`, cùng các controller/webhook vận hành vòng đời của chúng. Cài một lần theo phiên bản và phương thức được tài liệu chính thức hỗ trợ; các lệnh trong sách ghim cert-manager v1.10.0 nên không còn là hướng dẫn phiên bản hiện hành. Khi nâng cấp, cần đồng bộ phiên bản CRD với controller. Nếu xóa CRD, Kubernetes cũng xóa các object thuộc CRD đó, gồm các Certificate đang khai báo.

`Issuer` có phạm vi một namespace; `ClusterIssuer` là resource cấp cluster có thể được tham chiếu từ nhiều namespace. Cả hai chỉ mô tả nguồn hoặc cơ chế ký; chúng chưa phải certificate ứng dụng. Một `Certificate` khai báo tên Secret đích, hostname/SAN và issuer tham chiếu. Controller tạo yêu cầu ký, ghi certificate cùng private key vào Secret, rồi theo dõi hạn dùng để gia hạn. Gắn certificate vào Ingress hoặc Gateway là workflow cấp phát và gia hạn, không phải chính giao thức TLS.

Trang 159 dùng `selfSigned: {}` để tạo `ClusterIssuer`. Cấu hình này phù hợp để thử nghiệm cục bộ hoặc bootstrap một CA riêng; certificate tự ký không tự được client tin cậy. Nếu client không có certificate hoặc CA trong trust store, TLS verification vẫn thất bại. Dịch vụ công khai cần một issuer phù hợp và một cách phân phối trust chain đáng tin cậy; không thể chữa thiếu trust bằng cách tắt kiểm tra certificate. Client vẫn phải xác minh hostname, SAN và trust chain; phần bắt tay và xác minh nằm trong [bài bảo vệ giao tiếp gRPC](/vi/notes/network/grpc-security-and-interceptors/).

### Ingress dùng certificate ở đâu, client tin certificate bằng cách nào?

Ở p.160, sách gắn issuer vào Ingress bằng annotation và khai báo hostname trong `spec.tls`. Với cert-manager hiện nay, `ingress-shim` còn cần `spec.tls[].secretName`: từ annotation và TLS host, nó tạo `Certificate` cùng namespace, rồi lưu certificate và private key vào Secret đó. Nếu tự khai báo `Certificate`, hãy bảo đảm `secretName` của nó khớp với Secret mà Ingress tham chiếu.

Đây là phần cấu hình liên quan, không phải manifest đầy đủ:

```yaml
metadata:
  annotations:
    cert-manager.io/cluster-issuer: public-issuer
spec:
  ingressClassName: public-controller
  tls:
    - hosts: [orders.example.com]
      secretName: orders-edge-tls
```

Hostname trong TLS phải khớp với host mà client gọi và với SAN trên certificate. Ingress controller thường kết thúc TLS ở điểm vào; kết nối từ đó đến Service/Pod có thể là plaintext nếu ta không cấu hình TLS hoặc mTLS riêng cho hop bên trong. Vì thế, “client gọi HTTPS/gRPC có TLS” chưa đủ để kết luận toàn tuyến đã mã hóa.

Ví dụ local trong sách thêm `ingress.local → 127.0.0.1` vào `/etc/hosts`, mở `minikube tunnel`, rồi cài certificate vào trust store để client xác minh được certificate tự ký. Chỉ làm việc đó trong môi trường phát triển và chỉ tin certificate/CA mà ta vừa tạo. Khi gọi bằng `grpcurl`, có thể nạp `.proto` bằng `-import-path` và `-proto` nếu server không bật reflection; ứng dụng Go thông thường dùng generated client và descriptor đã được biên dịch nên không cần mang file `.proto` theo lúc chạy. Cả hai cách vẫn phải xác minh đúng hostname và trust chain.

cert-manager có thể nối với CA công khai như Let’s Encrypt hoặc hệ thống PKI như Vault; tích hợp Cloudflare còn phụ thuộc issuer, DNS challenge và cách đặt TLS termination. External Secrets Operator đọc secret từ kho bên ngoài rồi đồng bộ thành Kubernetes Secret. Điều đó giúp quản lý vòng đời secret ở một nơi, nhưng workload và cluster vẫn có Secret cần được bảo vệ bằng quyền truy cập tối thiểu và encryption at rest.

## Rollout là lúc hai phiên bản gặp nhau

RollingUpdate là chiến lược mặc định của Deployment: khi Pod template đổi, Deployment tạo ReplicaSet mới, tăng dần Pod mới và giảm dần ReplicaSet cũ. Trong lúc chuyển tiếp, cả hai phiên bản có thể cùng phục vụ request. `maxSurge` giới hạn số Pod được tạo vượt quá số replica mong muốn; `maxUnavailable` giới hạn số Pod có thể chưa sẵn sàng. Mặc định hiện hành của cả hai là 25%; phần trăm được làm tròn theo hướng khác nhau để tránh vượt ngân sách. Nếu có hai replica, mặc định cho phép tạo thêm một Pod và không cho phép mất replica khả dụng nào. Readiness quyết định Pod mới có được tính là khả dụng; `kubectl rollout status` giúp theo dõi tiến độ, còn `rollout undo` chỉ quay lại Pod template đã lưu.

Trong sơ đồ ở Figures 8.9, Service dần chuyển từ endpoint cũ sang tập Pod mới. Nếu Pod mới không sẵn sàng, rollout có thể dừng ở trạng thái chưa hoàn tất thay vì tự chứng minh ứng dụng đúng. Một số Deployment còn dùng chiến lược `Recreate`, dừng Pod cũ trước khi tạo Pod mới và thường gây gián đoạn; rolling update tránh việc thay toàn bộ cùng lúc nhưng vẫn không tự bảo đảm zero downtime.

Điểm khó là hai phiên bản thường cùng tồn tại trong một khoảng thời gian. Client cũ có thể gọi server mới, hoặc client mới có thể gặp server cũ; code mới có thể đọc dữ liệu do code cũ ghi và ngược lại. Vì vậy, schema RPC và schema database cần tương thích theo cả hai chiều cần thiết trong cửa sổ rollout. Với database, thường phải mở rộng trước rồi mới thu hẹp: thêm trường/bảng mà code cũ bỏ qua được, triển khai code mới đọc/ghi an toàn, chuyển dữ liệu hoặc traffic, rồi chỉ xóa cấu trúc cũ khi không còn phiên bản nào phụ thuộc. Rollback image không thể phục hồi dữ liệu đã bị migration phá hủy.

Blue-green giữ hai môi trường: một bản đang nhận traffic, bản mới được dựng và kiểm tra ở phía còn lại. Khi đạt điều kiện, Gateway, load balancer hoặc DNS chuyển người dùng sang bản mới; bản cũ có thể được giữ tạm để quay lại nhanh. Hình 8.10 minh họa hai Ingress/load balancer và việc đổi đường vào, nhưng cách chuyển có thể khác theo hạ tầng. Đổi DNS không nhất thiết có hiệu lực tức thời vì resolver có thể cache; giữ môi trường cũ cũng không khôi phục trạng thái database đã bị thay đổi. Đổi lại, trong lúc chuẩn bị cần gần gấp đôi tài nguyên của phần hệ thống được nhân đôi.

Canary cho một phần traffic gặp bản mới trước, đo lỗi/độ trễ và hành vi thực tế, rồi mới tăng dần phần traffic đó. Hình 8.11 cho thấy hai Deployment cùng chọn bởi một Service selector; cách này đưa endpoint của cả hai bản vào cùng nhóm, nhưng Service đơn thuần không khai báo tỷ lệ canary có trọng số. Replica nhiều hơn chỉ có thể làm tỷ lệ kết nối gần đúng trong một số điều kiện; nó không bảo đảm đúng phần trăm request. Với gRPC, một kết nối HTTP/2 lâu dài có thể mang nhiều RPC tới cùng một Pod, nên chia connection không đồng nghĩa chia đều từng RPC hay người dùng. Muốn chia có trọng số, cần lớp routing hỗ trợ như Gateway API `GRPCRoute` với `backendRefs.weight` và một controller hỗ trợ tính năng đó. Canary cũng cần metric tách theo phiên bản, nhóm người dùng có ý nghĩa và tiêu chí dừng/tăng rõ ràng; nếu không, ta chỉ đang đưa bản mới vào production mà thiếu kiểm soát.

Không có chiến lược nào tự biến một migration phá tương thích thành an toàn. Một thay đổi thường cần nhiều bước: thêm cấu trúc mới nhưng vẫn giữ đường cũ, deploy code biết cả hai dạng, chuyển traffic/dữ liệu, rồi mới gỡ cấu trúc cũ khi không còn client nào phụ thuộc. Cách deploy và schema change phải được thiết kế cùng nhau.

GitOps mô tả trạng thái muốn chạy trong Git rồi để controller lấy revision đã cấu hình, so sánh với trạng thái trong cluster và reconcile phần chênh lệch. Argo CD có thể báo `OutOfSync` và đồng bộ thủ công hoặc tự động; Flux dùng các source và reconciliation resource để áp dụng cấu hình. Push vào repository chỉ dẫn đến deploy khi controller theo dõi đúng nhánh/tag/commit và chính sách sync cho phép. Tùy cấu hình, thay đổi trực tiếp trong cluster có thể chỉ được báo lệch hoặc bị tự sửa; xóa resource không còn trong Git cũng cần bật prune. GitOps tạo đường thay đổi có thể review và truy vết, nhưng không chứng minh manifest đúng, image an toàn hay workload đã sẵn sàng.

Một pipeline thường có hai việc nối nhau: CI kiểm tra/build/push image bất biến, rồi một thay đổi được review cập nhật image tag hoặc digest trong repository cấu hình; GitOps controller mới áp dụng trạng thái đó. Tách mã ứng dụng khỏi repository triển khai không phải điều kiện bắt buộc, nhưng image và cấu hình triển khai cần có phiên bản xác định. Nếu deploy bằng GitOps, rollback thường là revert hoặc chọn lại revision cấu hình trong Git để controller reconcile; sửa tay trong cluster có thể bị ghi đè.

Phần này dùng certificate ở ingress, client trust, rolling update, blue-green, canary, GitOps và External Secrets theo pp.160–166. Các trang này không giải thích probes, gRPC health checking hay graceful drain; những phần đó trong bài được tổng hợp từ tài liệu Kubernetes/gRPC riêng, không được tính là nội dung sách ở R160. p.167 là trang trắng; p.168 mở Phần 3 và chỉ được dùng làm ranh giới cho block đọc kế tiếp.

## Startup, liveness và readiness trả lời ba câu hỏi

Startup probe hỏi ứng dụng đã hoàn tất khởi động chưa. Liveness hỏi process có đang tiến triển hay bị kẹt đến mức cần restart không. Readiness hỏi Pod có thể nhận traffic mới vào lúc này không. Dùng cùng một endpoint cho mọi câu hỏi dễ gây sự cố: một dependency tạm chậm có thể khiến liveness restart cả nhóm Pod, làm tải dồn lên những replica còn lại.

gRPC có health service chuẩn với `Check` cho truy vấn một lần và `Watch` cho cập nhật trạng thái. Ứng dụng chịu trách nhiệm đổi `SERVING`/`NOT_SERVING`; thư viện không tự biết dependency nào là bắt buộc. Nếu client-side health checking được bật và load-balancing policy hỗ trợ, client có thể tránh backend không serving. Kubernetes readiness là tín hiệu riêng để loại Pod khỏi traffic Service. Cần cấu hình mỗi bên; health `NOT_SERVING` không tự đồng nghĩa EndpointSlice đã đổi, và probe Kubernetes không tự thay client-side health watch.

Chọn readiness theo contract phục vụ. Nếu service không thể nhận đơn khi database chính không truy cập được, readiness có thể phản ánh điều đó. Nếu một service phụ tùy chọn hỏng nhưng service vẫn xử lý các request khác, đánh dấu cả Pod không ready có thể loại quá nhiều năng lực. Liveness nên phát hiện trạng thái process không tự hồi phục; đừng dùng nó để restart service mỗi khi downstream có một lỗi ngắn.

## Dừng server phải có hạn chót

Khi Pod bị xóa, Kubernetes bắt đầu một grace period. `preStop`, nếu có, tiêu tốn chính khoảng thời gian này; sau đó runtime gửi tín hiệu dừng, thường là `SIGTERM`, tới process chính. EndpointSlice đồng thời đánh dấu endpoint đang kết thúc; endpoint chưa bị xóa ngay, nhưng `ready=false` khiến load balancer không dùng nó cho traffic thông thường. Trường `serving` có thể cho biết endpoint còn phục vụ trong lúc drain; nó không tự đóng các kết nối đang mở, và proxy phải xử lý tín hiệu này theo cách triển khai của nó. Việc cập nhật endpoint và gửi signal process diễn ra qua các thành phần khác nhau. Không nên dựa vào một khoảng `sleep` cố định để đoán mọi client đã ngừng gọi.

Ở ứng dụng, một trình tự có thể là:

1. Nhận tín hiệu shutdown và ngừng nhận công việc mới ở các ingress của ứng dụng.
2. Đặt health service thành `NOT_SERVING` để client dùng `Watch` có thể bỏ backend khỏi lựa chọn.
3. Gọi `GracefulStop` để gRPC ngừng nhận RPC mới và chờ RPC đang chạy kết thúc.
4. Nếu hết ngân sách thời gian, gọi `Stop` để đóng connection còn lại; tiếp tục dọn các goroutine và dependency do ứng dụng sở hữu.

`GracefulStop` trong gRPC-Go chờ các RPC đang hoạt động và không nhận một context deadline. Nếu server có stream dài không kết thúc, lời gọi có thể đợi mãi. Cần đặt timer ngoài để sau một khoảng drain hữu hạn gọi `Stop`. `Stop` đóng kết nối và làm RPC đang chạy thất bại; client chỉ nên thử lại nếu thao tác có thể lặp an toàn hoặc có cursor/idempotency phù hợp.

Ngân sách của ứng dụng phải nhỏ hơn grace period còn lại của Pod. Ví dụ, Pod có tổng 30 giây và `preStop` dùng 5 giây thì process không còn 30 giây cho `GracefulStop`; còn thời gian thu dọn sau khi drain cũng cần được tính. Đây chỉ là ví dụ số học, không phải cấu hình chung. Chọn hạn chót từ thời lượng RPC hợp lệ, thời gian rollout và độ trễ cập nhật endpoint. Khi hết hạn, ưu tiên thoát có kiểm soát hơn là giữ Pod mãi.

Stream dài cần một contract riêng. Có thể giới hạn tuổi thọ stream, cho client nhận thông báo ngừng, ghi checkpoint rồi mở stream mới từ offset cuối đã xác nhận. Nếu stream chuyển tiền hoặc tạo đơn nhưng không có khóa idempotency, tự reconnect và gửi lại message có thể tạo side effect lặp. Graceful shutdown bảo vệ cơ hội hoàn tất; nó không bảo đảm stream sống lâu hơn deadline của nền tảng.

## Theo một lần rollout có stream đang mở

Giả sử service Đơn hàng đang chạy ba Pod phiên bản `v1`. Một client giữ server-stream để theo dõi `ord-742`; stream đã mở được 18 giây. Deployment tạo Pod `v2`, chờ readiness thành công rồi bắt đầu kết thúc một Pod `v1`.

Pod `v1` nhận `SIGTERM`. Ứng dụng đặt gRPC health thành `NOT_SERVING`; client có health watch không chọn nó cho RPC mới. Kubernetes đánh dấu endpoint đang terminate và không dùng nó cho traffic mới theo trạng thái readiness. Server bắt đầu graceful stop: stream đang mở được giữ lại, còn RPC mới không được nhận qua server đang dừng. Những call khác có thể đi tới các Pod còn lại, tùy client channel và proxy.

Giờ thay đổi một điều kiện: stream dự kiến kéo dài 25 giây nhưng ngân sách drain còn 20 giây. Sau 20 giây, timer gọi `Stop`; stream bị ngắt trước khi server gửi kết thúc bình thường. Client nhận lỗi thay vì một response cuối. Nếu protocol có sequence number đã xác nhận, client mở stream mới từ sequence tiếp theo; nếu không, client không thể biết chắc message cuối đã được xử lý chưa. Cách xử lý phải nằm trong contract của stream chứ không thể dựa vào Kubernetes tự khôi phục message.

Scenario này cần hai nhóm kiểm tra khác nhau: RPC test xác nhận status và interceptor/serialization; shutdown test giữ một RPC mở trong khi bắt đầu drain để quan sát RPC nào được nhận và RPC cũ kết thúc ra sao. Một test chỉ gọi handler sẽ không phát hiện server chưa phát tín hiệu shutdown đúng hoặc client mới vẫn được nhận.

## Tự kiểm tra: gọi thẳng handler có đủ không?

Không. Nó kiểm tra implementation của method, nhưng không đi qua generated client, protobuf serialization, service registration, transport status hay interceptor. Dùng unit test cho quy tắc của service; dùng RPC test cho contract gRPC; dùng integration/E2E khi rủi ro nằm ở database, network, cấu hình hoặc nhiều service.

Nếu một client mới có thể gặp server cũ trong rollout, hãy tạo một cặp test với hai artifact schema khác nhau. Nếu một stream có thể kéo dài lâu hơn grace period, hãy xác định client biết cách resume từ trạng thái nào. Những câu hỏi đó cho biết test cần đi qua đâu và điều kiện nào còn thiếu.

## Nguồn sách và phạm vi

Chương 4, *gRPC Microservices in Go*, PDF pp.64–81 và phần chạy hai service ở Chương 5, pp.90–91, 97 đã được đọc và dùng để giữ ranh giới giữa application core, ports/adapters, composition root, endpoint và địa chỉ Payment nội bộ. Chương 8, PDF pp.144–167 cùng phần tổng kết p.166 đã được đọc, gồm image/Docker, resource Kubernetes, Pod/Deployment/Service/Ingress, certificate workflow, GitOps và RollingUpdate/Blue-Green/Canary. Các lệnh và phiên bản manifest trong sách là ví dụ theo thời điểm xuất bản; phần giải thích ở đây tập trung vào cơ chế và đối chiếu contract hiện hành.

Thân Chương 7, PDF pp.120–143 (sách in pp.103–126), đã được đọc; việc đối chiếu ngữ nghĩa được ghi theo từng block, không suy ra từ trạng thái đã đọc thân sách. Phạm vi gồm testing pyramid; SUT và test suite; setup–invoke–verify–teardown; mock thủ công và sinh mock; integration test với MySQL/Testcontainers; vòng đời suite; E2E với Compose, MySQL, Payment và Order; coverage và CI. Các hình 7.1–7.8 đã được kiểm tra trực quan ở những block tương ứng. Ví dụ `mysql:8.0.30`, tài khoản thử nghiệm, cờ `mockery` và API Testcontainers là chi tiết theo thời điểm xuất bản, không phải khuyến nghị hiện hành. Code minh họa trong bài chưa được chạy.

R120 đối chiếu riêng PDF vật lý pp.120–127: động cơ kiểm thử tự động, trade-off trong Figure 7.1, SUT/test suite ở Figure 7.2, bốn pha của test, lựa chọn mock hay dependency thật ở Figure 7.3, và nhánh lỗi trong `PlaceOrder`. Ghi chú sửa thứ tự expected/actual trong `assert.Equal`, chỉ ra happy-path mẫu chưa xác minh kết quả và kỳ vọng mock, đồng thời lưu ý `status.FromError` có cờ `ok` và `WithDetails` trả lỗi. Payment-failure test tiếp tục ở p.128; R120 chỉ ghi p.128 làm ranh giới.
R128 đối chiếu PDF vật lý pp.128–135, gồm Figure 7.4 về coverage, generation mock, Figure 7.5 về suite lifecycle, integration test MySQL/Testcontainers, Figure 7.6 về E2E stack, Compose service fields, module E2E và cấu hình database/Payment. Bản ghi bổ sung phân biệt hook Testify thật với tên hook ghi sai trong sách, chỉ ra lỗi setup/assertion bị bỏ qua ở ví dụ `Get`, cập nhật API Testcontainers/Mockery/Compose theo tài liệu chính thức và ghi riêng điều kiện mà health check chứng minh.

R136 đối chiếu PDF vật lý pp.136–143: Dockerfile của Payment và Order, địa chỉ Compose và host port của Order, lifecycle khởi động/dọn stack, luồng generated-client `Create`/`Get`, profile coverage, Figure 7.8 về kiểm tra PR và build image, cùng phần tổng kết chương. Ghi chú sửa địa chỉ container-local `localhost:8081` thành service discovery của Compose, nêu lỗi thiếu deadline và tiếp tục dùng response lỗi trong listing E2E, đối chiếu API Compose hiện hành của Testcontainers, và bổ sung cách thu coverage từ binary được instrument bằng Go. Figure 7.8 là một ví dụ CI; tỷ lệ trong test pyramid chỉ là heuristic, không phải phần trăm bắt buộc. p.144 được đọc làm ranh giới R136 và được audit riêng trong R144.

R144 audit PDF vật lý pp.144–151, xem trực tiếp Figures 8.2–8.3, manifest Pod và phần mô tả `kubectl apply`. Ghi chú sửa dấu cách và build-context argument bị thiếu trong `docker build -t order.`, phân biệt `metadata` với `spec` mong muốn và `status` quan sát được, rồi giải thích cách API server, controller, scheduler, kubelet và runtime CRI phối hợp để đưa Pod tới trạng thái chạy. Bài cũng tách `requests` khỏi `limits`, nối selector của Service với EndpointSlice và sửa mô hình định tuyến giản lược trong hình: kube-proxy thực hiện service forwarding trong cluster (hoặc được network plugin thay thế), còn Gateway/Ingress controller quản lý điểm vào bên ngoài. Ingress API đã đóng băng; tài liệu Kubernetes hiện khuyến nghị Gateway API, trong đó `GRPCRoute` có thể diễn tả routing theo method khi controller hỗ trợ. p.152 bắt đầu phần Deployment; hình luồng `kubectl apply` cũng nằm ở trang ranh giới này. R144 không tính nội dung hoặc hình ở p.152, cũng không tính cơ chế ReplicaSet. Phần mở đầu chương có nhắc tới certificate và deployment strategy, nhưng cơ chế chi tiết thuộc các block trang sau.

R152 audit PDF vật lý pp.152–159, xem Figure 8.4 về luồng apply, Figure 8.5 về Deployment–ReplicaSet–Pod, manifest Deployment, Figures 8.6–8.8 về Service/NodePort/Ingress và các listing cert-manager. Bản ghi giải thích selector phải khớp label của Pod template và bất biến sau khi tạo, Deployment tạo ReplicaSet mới khi template đổi, rolling update thay phiên bản theo ngân sách `maxSurge`/`maxUnavailable`, cùng giới hạn rollback khi migration đã thay đổi dữ liệu. Bài phân biệt ClusterIP, NodePort, LoadBalancer và ExternalName; sửa kỳ vọng rằng Kubernetes luôn tự cung cấp load balancer hoặc rằng mỗi microservice buộc phải có một thiết bị riêng. Phần Ingress làm rõ controller/annotation NGINX là implementation-specific và gRPC cần hỗ trợ HTTP/2; ví dụ `selfSigned` ở p.159 được ghi là phục vụ local/bootstrap, không tạo trust cho client. DSN có mật khẩu in thẳng trong manifest sách được giữ như ví dụ cần sửa, chuyển sang Secret. p.160 chỉ được đọc làm ranh giới cho phần dùng certificate trong Ingress, không tính vào R152.

## Tài liệu đối chiếu

- [Manning liveBook: Chapter 7 overview](https://livebook.manning.com/learn/grpc-microservices-in-go)
- [Manning liveBook: unit tests and SUT](https://livebook.manning.com/learn/concepts/test-case--domain-concept/grpc-microservices-in-go)
- [Manning liveBook: mocks](https://livebook.manning.com/learn/concepts/mocking--technique/grpc-microservices-in-go)
- [Manning liveBook: Testcontainers and test suites](https://livebook.manning.com/learn/concepts/test-suite--technique/grpc-microservices-in-go)
- [Manning liveBook: Docker Compose E2E](https://livebook.manning.com/learn/concepts/docker-compose--tool/grpc-microservices-in-go)
- [Manning liveBook: end-to-end testing](https://livebook.manning.com/learn/concepts/end-to-end-testing--technique/grpc-microservices-in-go)
- [Manning liveBook: code coverage](https://livebook.manning.com/learn/concepts/code-coverage--metric/grpc-microservices-in-go)
- [Author’s example repository](https://github.com/huseyinbabal/microservices)
- [Mockery project and current documentation](https://github.com/vektra/mockery)
- [Mockery v3 configuration](https://vektra.github.io/mockery/latest-v3/configuration/)
- [Go: Coverage profiling](https://go.dev/doc/build-cover)

- [Go: Add a test](https://go.dev/doc/tutorial/add-a-test)
- [Go package `testing`](https://pkg.go.dev/testing)
- [Testify assertions](https://pkg.go.dev/github.com/stretchr/testify/assert)
- [Testify mocks](https://pkg.go.dev/github.com/stretchr/testify/mock)
- [gRPC-Go status package](https://pkg.go.dev/google.golang.org/grpc/status)
- [gRPC-Go API](https://pkg.go.dev/google.golang.org/grpc)
- [gRPC-Go `bufconn`](https://pkg.go.dev/google.golang.org/grpc/test/bufconn)
- [gRPC Health Checking](https://grpc.io/docs/guides/health-checking/)
- [gRPC-Go health package](https://pkg.go.dev/google.golang.org/grpc/health)
- [gRPC reflection](https://grpc.io/docs/guides/reflection/) và [gRPC-Go server-reflection tutorial](https://github.com/grpc/grpc-go/blob/master/Documentation/server-reflection-tutorial.md)
- [gRPC Graceful Shutdown](https://grpc.io/docs/guides/server-graceful-stop/)
- [Testcontainers for Go: Docker Compose](https://golang.testcontainers.org/features/docker_compose/)
- [Testcontainers for Go: SQL wait strategy](https://golang.testcontainers.org/features/wait/sql/)
- [Testcontainers for Go: MySQL module](https://golang.testcontainers.org/modules/mysql/)
- [Testify suite lifecycle API](https://pkg.go.dev/github.com/stretchr/testify/suite)
- [Docker Compose startup and shutdown order](https://docs.docker.com/compose/how-tos/startup-order/)
- [Docker Compose version and name fields](https://docs.docker.com/reference/compose-file/version-and-name/)
- [cert-manager: Issuer](https://cert-manager.io/docs/concepts/issuer/)
- [cert-manager: Certificate](https://cert-manager.io/docs/usage/certificate/)
- [cert-manager: Gateway](https://cert-manager.io/docs/usage/gateway/)
- [cert-manager installation](https://cert-manager.io/docs/installation/): cài đặt và quản lý CRD.
- [cert-manager: SelfSigned issuer](https://cert-manager.io/docs/configuration/selfsigned/): bootstrap và giới hạn trust của certificate tự ký.
- [cert-manager: annotated Ingress](https://cert-manager.io/docs/usage/ingress/): cách ingress-shim tạo Certificate từ annotation và TLS Secret.
- [Kubernetes Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)
- [Kubernetes: update Deployment without downtime](https://kubernetes.io/docs/tasks/run-application/update-deployment-rolling/): default RollingUpdate budgets and `Recreate` behavior.
- [Kubernetes Service types](https://kubernetes.io/docs/concepts/services-networking/service/): ClusterIP, NodePort, LoadBalancer, ExternalName, `port`/`targetPort`, và điều kiện provider/controller.
- [Kubernetes Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/): phạm vi API, giới hạn HTTP(S), và khuyến nghị Gateway API.
- [Kubernetes: Ingress NGINX retirement](https://kubernetes.io/blog/2026/03/30/kubernetes-v1-36-sneak-peek/)
- [Kubernetes probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/)
- [Kubernetes Pod lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/)
- [Kubernetes Pod termination](https://kubernetes.io/docs/concepts/workloads/pods/pod-termination/): EndpointSlice termination, readiness, and serving conditions during drain.
- [Kubernetes container lifecycle hooks](https://kubernetes.io/docs/concepts/containers/container-lifecycle-hooks/): thời điểm bắt đầu grace period và `preStop` dùng chung ngân sách dừng.
- [Kubernetes Secret good practices](https://kubernetes.io/docs/concepts/security/secrets-good-practices/)
- [Kubernetes encryption at rest](https://kubernetes.io/docs/tasks/administer-cluster/encrypt-data/)
- [grpcurl official project guide](https://github.com/fullstorydev/grpcurl): JSON request translation, descriptor sources, and plaintext mode.
- [Docker `run` reference](https://docs.docker.com/reference/cli/docker/container/run/): port publishing and attached/detached container execution.
- [Docker Compose networking](https://docs.docker.com/compose/how-tos/networking/): service-name discovery on a shared Compose network and the difference between host and container ports.
- [Docker build context](https://docs.docker.com/build/concepts/context/): the files available to `COPY` and the meaning of the positional context argument.
- [Kubernetes components](https://kubernetes.io/docs/concepts/overview/components/): control plane and node responsibilities.
- [Kubernetes objects](https://kubernetes.io/docs/concepts/overview/working-with-objects/): `apiVersion`, `kind`, `metadata`, `spec`, and observed `status`.
- [Kubernetes kubelet sync loop](https://kubernetes.io/docs/reference/node/kubelet-sync-loop/): reconciliation of Pod spec through the Container Runtime Interface.
- [Kubernetes container runtimes](https://kubernetes.io/docs/setup/production-environment/container-runtimes/): CRI-compatible runtimes and dockershim removal.
- [Kubernetes Pods](https://kubernetes.io/docs/concepts/workloads/pods/): Pod container, network, and volume boundaries.
- [Kubernetes resource management](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/): how requests affect scheduling and limits are enforced.
- [Kubernetes Services](https://kubernetes.io/docs/concepts/services-networking/service/): selectors, stable service addresses, and EndpointSlices.
- [Kubernetes virtual IPs and service proxies](https://kubernetes.io/docs/reference/networking/virtual-ips/): kube-proxy’s role and alternative implementations.
- [Kubernetes Ingress controllers](https://kubernetes.io/docs/concepts/services-networking/ingress-controllers/): the Ingress API is frozen and Gateway is recommended for new capabilities.
- [Kubernetes Gateway API](https://kubernetes.io/docs/concepts/services-networking/gateway/): Gateway, HTTPRoute, and GRPCRoute behavior.
- [Gateway API GRPCRoute](https://gateway-api.sigs.k8s.io/reference/api-types/grpcroute/): gRPC request routing and weighted backend references; support depends on the Gateway implementation.
- [Gateway API traffic splitting](https://gateway-api.sigs.k8s.io/guides/user-guides/traffic-splitting/): weighted backends for staged traffic shifts.
- [Argo CD automated sync](https://argo-cd.readthedocs.io/en/stable/user-guide/auto_sync/): opt-in automatic sync, self-heal, prune, and retry behavior.
- [Flux core concepts](https://fluxcd.io/flux/concepts/): Git sources and reconciliation against desired state.
- [External Secrets Operator](https://external-secrets.io/latest/): synchronizing values from external secret stores into Kubernetes Secrets.
- [Kubernetes Ingress TLS](https://kubernetes.io/docs/concepts/services-networking/ingress/): TLS Secret, SNI/host behavior, and the usual termination boundary.
- [Go Modules Reference: `go mod tidy`](https://go.dev/ref/mod#go-mod-tidy): what tidy synchronizes in go.mod/go.sum.

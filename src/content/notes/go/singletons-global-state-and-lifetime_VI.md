---
title: "Singleton, global state và vòng đời"
category: "Go"
tags: ["golang", "singleton", "global-state", "dependency-injection", "testing"]
description: "Hiểu Singleton kiểm soát số instance ra sao, vì sao khởi tạo đồng thời có thể tạo bản sao, và khi nào Go nên dùng sync.Once hoặc dependency tường minh."
updated: 2026-11-28
translationKey: "go/singletons-global-state-and-lifetime"
---

Một ứng dụng gọi API cho nhiều khách hàng thường muốn tái sử dụng kết nối HTTP. Tạo một client mới cho từng request vừa lãng phí connection pool, vừa làm cấu hình khó thống nhất. Nhưng nếu ta dùng một biến toàn cục để đổi token theo tenant trước mỗi request, hai request chạy đồng thời có thể lấy nhầm token của nhau.

Hai nhu cầu này không giống nhau: **client và transport có thể được dùng chung**, còn **cấu hình nhận diện tenant phải thuộc đúng request hoặc đúng tenant**. Từ đây ta có thể hiểu Singleton hữu ích ở đâu, và vì sao “chỉ có một instance” không đồng nghĩa với “mọi thứ đều an toàn khi dùng chung”.

Bài này đi từ Singleton trong *Head First Design Patterns* đến các lựa chọn phù hợp trong Go. Ta sẽ theo dõi một race khi tạo instance, dùng **sync.Once** đúng phạm vi, tách client dùng chung khỏi cấu hình từng tenant, rồi xem cách dependency tường minh giúp test độc lập. Các ví dụ là đoạn thiết kế để suy luận, chưa được chạy. Nếu cần ôn nền, đọc thêm [hàm](/vi/notes/go/functions/), [lỗi](/vi/notes/go/errors/) và [interface](/vi/notes/go/interfaces/).

## Một ứng dụng có thể cần một đối tượng dùng chung

Một cache trong bộ nhớ, logger, cấu hình đã nạp, hoặc HTTP transport có thể được nhiều thành phần sử dụng. Việc dùng chung đôi khi hợp lý: chẳng hạn **http.Transport** giữ các kết nối đã mở để request sau tái sử dụng, còn **http.Client** cung cấp hành vi cấp cao như cookie và redirect. Tài liệu Go khuyên tái sử dụng Client và Transport; cả hai an toàn khi nhiều goroutine đồng thời gọi chúng ([net/http](https://pkg.go.dev/net/http@go1.27.4#Client), Go 1.27.4, truy cập 27/11/2026).

Điều đó chưa nói rằng **mọi trường cấu hình** trên client có thể bị thay đổi tùy ý trong lúc các goroutine đang dùng nó. Ta nên dựng cấu hình trước khi chia sẻ client, rồi coi cấu hình đó là bất biến. Hơn nữa, an toàn đồng thời chỉ nói về việc dùng API mà không làm hỏng cấu trúc dữ liệu bên trong; nó không chứng minh rằng cookie hay token của hai tenant thuộc cùng một danh tính nghiệp vụ.

Trong ví dụ chocolate boiler của sách, nhiều nồi có thể làm nhà máy đưa nguyên liệu vào nồi này nhưng lại kiểm tra hoặc xả nồi khác. Ý định của Singleton là giới hạn số đối tượng được tạo và cung cấp một điểm truy cập chung. Những nơi khác nhau trong chương nêu thread pool, cache, hộp thoại, registry/cấu hình, logger và driver thiết bị như các ứng viên có thể cần một phiên bản dùng chung.

Câu hỏi trước khi áp dụng không phải “có thể viết một accessor toàn cục không?” mà là: **đối tượng nào thật sự cần dùng chung, trong phạm vi nào, và trạng thái nào không được dùng chung?**

## “Một instance” luôn cần một ranh giới rõ

Singleton chỉ có nghĩa khi ta nói rõ chữ “một” tính trong phạm vi nào:

| Phạm vi | Ví dụ | Điều Singleton bảo đảm được |
| --- | --- | --- |
| Một instance trong một package của một tiến trình | Một cấu hình bất biến đã nạp | Các caller trong phạm vi đó cùng nhận một instance |
| Một instance cho mỗi tenant | Client có endpoint, token hoặc cookie riêng | Cần tạo một instance cho từng tenant, không phải một instance toàn cục |
| Một instance cho mỗi tiến trình hoặc replica | Service chạy bốn pod | Có thể có bốn instance, mỗi tiến trình một instance |
| Một instance trên toàn cụm | Chỉ một worker được phép chạy tác vụ | Cần giao thức phối hợp giữa các tiến trình, không phải Go Singleton |

Một con trỏ toàn cục trong một tiến trình không thể tự điều phối các pod. Nếu hệ thống cần một leader trên toàn cụm, phải thiết kế lease/lock phân tán, cơ chế fencing và cách xử lý khi lease hết hạn. Đổi tên một biến thành Singleton không tạo ra bảo đảm đó.

Singleton cũng không đồng nghĩa với biến toàn cục. Trong mô tả kinh điển của sách, lớp có constructor riêng, trường static giữ instance và phương thức static làm điểm truy cập. Biến toàn cục có thể trỏ đến object nhưng không tự giới hạn số object được tạo. Ngược lại, một lớp chỉ gồm hàm và dữ liệu static có thể phù hợp nếu nó thật sự là tiện ích không có trạng thái và không cần khởi tạo phức tạp; khi đó không nhất thiết phải giả lập một object Singleton.

Trong bài tập Java của sách, chỉ khai báo class không `public` sẽ giới hạn ai truy cập được class, nhưng các class trong cùng package vẫn có thể gọi constructor và tạo nhiều instance. Ngược lại, constructor `private` chỉ cho code trong chính class tạo object. Class vẫn phải giữ lại và trả về instance đã tạo; nếu không, các method bên trong cũng có thể tạo bản sao. Giới hạn quyền truy cập constructor chưa tự bảo đảm tính duy nhất: quy tắc tạo và giữ instance phải đi cùng nhau.

## Mẫu trong sách giải quyết việc tạo instance, không phải mọi bài toán chia sẻ

Mục tiêu của mẫu là **tối đa một instance trong phạm vi được chọn** và một điểm truy cập tới instance đó. Lối cài đặt kinh điển trong Java dùng constructor private, trường static và accessor static. Từ “tối đa” quan trọng: nếu instance được tạo trễ (lazy), trước lần gọi đầu tiên có thể chưa có object nào.

Ở phần “Little Singleton”, sách chỉ ra rằng constructor riêng chưa đủ. Một phương thức tạo instance bên trong class vẫn có thể được gọi nhiều lần. Ta cần giữ instance đã tạo và trả lại nó ở các lần sau.

Luồng gọi trong ví dụ kinh điển là: caller gọi `Singleton.getInstance()` bằng tên class; method static kiểm tra `uniqueInstance`; nếu chưa có thì nó gọi private constructor, lưu instance vào biến static rồi trả về; nếu đã có thì trả lại instance đang giữ. Vì accessor không cần một object có sẵn để gọi, nó giải được bài toán “constructor riêng thì ai tạo object đầu tiên?”. Những field và method nghiệp vụ khác vẫn là thành viên instance bình thường; Singleton không có nghĩa cả class chỉ chứa hàm static. Việc tạo trễ cũng có nghĩa chương trình không tạo object tốn tài nguyên nếu chưa ai yêu cầu nó.

Tuy vậy, mẫu không tự khiến đối tượng được truy cập toàn cục trở nên dễ thay thế. Mọi nơi gọi accessor đều có thể bị gắn chặt với đúng object đó. Khi object quản lý state nghiệp vụ, đổi implementation hoặc tạo hai biến thể cho hai test sẽ khó hơn so với khi dependency được truyền rõ ràng.

## ChocolateBoiler: giữ đúng một instance chưa đủ

Nồi chocolate của sách có hai cờ: empty và boiled. Constructor bắt đầu ở trạng thái `empty=true`, `boiled=false`; mỗi thao tác chỉ được đổi trạng thái khi điều kiện của nó đúng:

| Thao tác | Điều kiện | Thay đổi trạng thái |
| --- | --- | --- |
| fill | empty=true | empty=false, boiled=false |
| boil | empty=false và boiled=false | boiled=true |
| drain | empty=false và boiled=true | empty=true, boiled=false |

Phần bài tập ngay sau ví dụ hỏi hai điều: điều gì hỏng nếu ứng dụng có nhiều `ChocolateBoiler`, và cần đổi lớp ra sao để chỉ còn một instance. Đây là yêu cầu áp dụng; lời giải code chưa xuất hiện ở trang này. Nhiều instance có thể khiến một thao tác đổ nguyên liệu lên nồi A nhưng bước kiểm tra hoặc xả lại chạy trên nồi B, nên mỗi nồi giữ một nửa sự thật về cùng quy trình.

Chương sau đó mô tả sự cố 500 gallon chocolate bị tràn khi controller bắt đầu chạy nhiều thread. Đây là race lúc tạo Singleton: nếu hai thread cùng thấy `uniqueInstance == null`, mỗi thread có thể tạo một nồi và trả nồi đó cho caller; biến static cuối cùng chỉ giữ một con trỏ, nhưng thread đã nhận nồi còn lại vẫn có thể tiếp tục dùng nó. Bài code magnet yêu cầu lần theo thứ tự `getInstance()`, `fill()`, `boil()` và `drain()` của hai thread; lời giải được để ở phần sau. Điều này khác với race trên các method khi tất cả caller đã dùng cùng một instance.

Giả sử fill kiểm tra isEmpty() rồi mới đặt empty=false. Nếu hai goroutine cùng gọi fill, cả hai có thể cùng thấy nồi rỗng trước khi goroutine nào cập nhật cờ. Singleton chỉ làm cho cả hai cùng gọi trên **một nồi**; nó không tuần tự hóa hai lần kiểm tra và cập nhật đó.

Tình huống còn phức tạp hơn nếu fill và drain chạy cùng lúc. Một phép khóa phải bảo vệ các chuyển trạng thái liên quan, chứ không chỉ bảo vệ thao tác lấy pointer từ accessor. Nếu việc đun hoặc bơm nguyên liệu mất nhiều thời gian, giữ mutex trong suốt thao tác vật lý có thể gây chặn lâu; thiết kế cần tách việc quyết định trạng thái khỏi phần I/O và xác định ai sở hữu quy trình.

Vì vậy, có hai câu hỏi độc lập:

1. Có bao nhiêu instance được tạo?
2. Các thao tác nào trên instance đó được phép chạy đồng thời?

Singleton trả lời câu đầu. Mutex, actor, transaction hoặc một giao thức nghiệp vụ có thể cần để trả lời câu sau. Không có cơ chế nào trong số đó tự thay thế cho phần còn lại.

## Khởi tạo lazy có thể tạo hai instance

Bản đầu trong sách kiểm tra biến uniqueInstance; nếu nó là null, code tạo object rồi lưu lại. Lời giải đầu tiên cho ChocolateBoiler cũng dùng đúng đường này: biến `uniqueInstance` là static, constructor là private, và `getInstance()` tạo instance nếu chưa có rồi trả về. Cách này xử lý các lần gọi tuần tự, nhưng chưa đồng bộ bước kiểm tra-và-tạo. Khi chỉ có một luồng thực thi, lối nghĩ này có vẻ đúng; nếu hai luồng cùng chạy, chuỗi sự kiện có thể là:

| Bước | Thread 1 | Thread 2 | uniqueInstance |
| --- | --- | --- | --- |
| 1 | Kiểm tra và thấy nil |  | nil |
| 2 |  | Kiểm tra trước khi Thread 1 ghi, cũng thấy nil | nil |
| 3 | Tạo object A và lưu A |  | A |
| 4 |  | Tạo object B và ghi đè bằng B | B |
| 5 | Trả về A | Trả về B | B |

Thread 1 đang giữ A, còn thread 2 giữ B. Sau đó accessor thường trả B, nhưng việc đó không thu hồi A khỏi caller đã nhận nó. Đây là cách lỗi tạo instance làm hỏng giả định rằng toàn bộ controller đang dùng cùng một nồi. Chỉ kiểm tra con trỏ hai lần không làm cho thao tác “kiểm tra rồi tạo rồi ghi” trở thành nguyên tử.

Đây là lời giải thích cho sự cố nồi chocolate ở đầu phần này: hai thread có thể lấy hai nồi khi cùng chạy `getInstance()`, rồi mỗi thread gọi `fill()`, `boil()` và `drain()` trên nồi riêng. Biến `uniqueInstance` cuối cùng chỉ trỏ tới một nồi, nhưng không thể thu hồi nồi mà thread kia đã nhận. Code magnet yêu cầu tự xếp thứ tự các lời gọi của hai thread; phần đáp án xuất hiện sau chương này. Khi mọi caller thật sự đã nhận cùng một instance, race trong các method vẫn là một bài toán riêng.

Trong Go, đoạn tương tự không khóa còn có data race giữa các lần đọc và ghi biến package-level:

~~~go
var shared *Cache

func CacheInstance() *Cache {
    if shared == nil {
        shared = new(Cache)
    }
    return shared
}
~~~

Thêm mutex chỉ quanh phép đọc hoặc chỉ quanh phép ghi cũng chưa đủ; toàn bộ quyết định “nếu chưa có thì tạo và lưu” phải nằm trong cùng một cơ chế đồng bộ. Nếu một goroutine ghi vào dữ liệu trong lúc goroutine khác có thể đọc hoặc ghi dữ liệu đó, các thao tác phải được đồng bộ; nhiều goroutine chỉ đọc dữ liệu bất biến thì không cần khóa ([Go memory model](https://go.dev/ref/mem), phần Data-race-free programs và Once).

## Go có vài cách khởi tạo; hãy chọn theo chi phí và lỗi

Trong Go, package được khởi tạo theo thứ tự phụ thuộc; việc khởi tạo biến package và gọi init diễn ra tuần tự trong một goroutine trước khi main bắt đầu ([Go specification về package initialization](https://go.dev/ref/spec#Package_initialization)). Memory model ghi rõ hoàn tất các hàm init được đồng bộ trước main.main ([Initialization](https://go.dev/ref/mem#Initialization)). Đây là bảo đảm khởi động của package, không phải mutex bảo vệ object sau khi chương trình bắt đầu phục vụ request.

Một hàm init vẫn có thể khởi chạy goroutine; goroutine đó có thể chạy đồng thời với phần khởi tạo tiếp theo. Vì vậy “init chạy tuần tự” không có nghĩa mọi side effect do init khởi động đều nằm ngoài concurrency. Import một package cũng kéo theo quá trình khởi tạo của package đó, nên khởi tạo mạng hoặc state ẩn trong init dễ làm thứ tự startup khó nhìn thấy.

Ta có thể chọn ba cách phổ biến:

| Cách | Khi phù hợp | Giới hạn cần nhớ |
| --- | --- | --- |
| Khởi tạo sẵn ở composition root | Dependency nhẹ, cấu hình có sẵn, vòng đời thuộc ứng dụng | App luôn trả chi phí tạo, kể cả khi không dùng |
| Biến package khởi tạo sẵn | Giá trị rẻ, bất biến, không cần lỗi khởi tạo | Phụ thuộc import sẽ kéo theo initialization và side effect |
| sync.Once hoặc sync.OnceValue | Khởi tạo lazy đúng một lần trong một tiến trình | Không tự retry, reset, cleanup hay khóa các method của object |

Khởi tạo trong init hoặc initializer package-level có thể chạy trước khi ứng dụng đọc cấu hình từ file, nhận context hay thiết lập logging. Các hàm init không trả error theo cách một caller có thể xử lý như constructor thông thường. Vì vậy, với tài nguyên phụ thuộc môi trường hoặc có khả năng thất bại như mở kết nối từ xa, thường dễ kiểm soát hơn khi composition root gọi constructor có trả lỗi.

Sách trình bày accessor đồng bộ, khởi tạo eager và double-checked locking cho Java. Với bài nồi chocolate, đáp án chọn accessor synchronized vì chưa có vấn đề hiệu năng; eager cũng hợp lý vì nồi chắc chắn được dùng; double-checked locking là quá phức tạp cho trường hợp đó. Đừng chép nguyên cơ chế Java sang Go. Go có sync.Once cho trường hợp cần lazy initialization; còn lựa chọn ít ẩn nhất thường là tạo dependency ở điểm khởi tạo ứng dụng rồi truyền cho caller.

Method `synchronized getInstance()` khóa trên class khi kiểm tra và tạo instance, nên hai thread không thể cùng đi qua nhánh tạo. Vì đây là method synchronized, mỗi lần gọi vẫn phải lấy khóa; sau khi instance đã tồn tại thì khóa đó không còn cần thiết cho việc tạo nữa. Sách cảnh báo đồng bộ một method trong đường gọi có lưu lượng cao có thể làm giảm hiệu năng theo hệ số 100. Hãy hiểu con số đó là cảnh báo trong sách, không phải benchmark áp dụng cho mọi runtime; chỉ tối ưu khi phép đo trên ứng dụng cho thấy khóa thật sự là nút thắt. Eager initialization bỏ kiểm tra lazy và dựa vào việc JVM hoàn tất khởi tạo class trước khi các thread dùng static field; đổi lại object được tạo dù có thể không bao giờ được dùng.

Khóa của `getInstance()` bảo vệ **điểm truy cập và tạo instance**; sau khi trả về, nó không giữ khóa trong lúc caller gọi `fill()`, `boil()` hay `drain()`. Vì vậy nó ngăn hai instance do race khởi tạo, chứ không tự bảo vệ mọi chuyển trạng thái của nồi.

Double-checked locking trong sách kiểm tra instance trước khi lấy khóa, lấy khóa nếu chưa có, rồi kiểm tra lại bên trong khóa trước khi tạo. Lần kiểm tra thứ hai ngăn hai thread lần lượt tạo hai instance sau khi cùng chờ khóa. Ví dụ Java còn cần volatile để công bố instance đúng cách từ Java 5; cách này không an toàn trong các phiên bản Java cũ mà sách nêu. Bài đánh giá ở cuối chương kết luận cách này là thừa khi boiler không có vấn đề hiệu năng và yêu cầu Java 5 trở lên. Đây là bài học về một thao tác kiểm tra-và-tạo cần đồng bộ, không phải công thức nên chuyển sang Go. Trong Go, dùng cơ chế chuẩn như sync.Once hoặc tạo dependency rõ ràng; chỉ tối ưu sau khi đo được chi phí thực tế.

Trong lời giải bài tập, sách lần lượt thêm `private static ChocolateBoiler uniqueInstance`, constructor `private` và `public static getInstance()` để tạo object khi giá trị còn null rồi trả lại nó. Đáp án trace hai thread cho thấy cả hai có thể đọc null, lần lượt gán `object1` và `object2`, rồi trả về hai reference khác nhau. Sau đó sách đánh giá ba cách: synchronized accessor là lựa chọn đơn giản khi chưa có lo ngại hiệu năng; khởi tạo eager hợp lý vì boiler chắc chắn được dùng; double-checked locking là quá phức tạp cho ví dụ này và cần ít nhất Java 5.

## sync.Once chỉ chạy initializer một lần

sync.Once giải quyết đúng đoạn “nhiều goroutine cùng yêu cầu khởi tạo”. Mỗi instance Once gọi body tối đa một lần; các lời gọi Do khác đợi body đó hoàn tất. Việc body hoàn tất được đồng bộ trước khi một lời gọi Do khác trở về. Một Once không được copy sau lần dùng đầu tiên ([sync.Once](https://pkg.go.dev/sync@go1.27.4#Once), Go 1.27.4).

~~~go
var (
    clientOnce sync.Once
    sharedHTTP *http.Client
)

func SharedHTTPClient() *http.Client {
    clientOnce.Do(func() {
        sharedHTTP = &http.Client{Timeout: 5 * time.Second}
    })
    return sharedHTTP
}
~~~

Lần đầu, một goroutine chạy hàm tạo client. Những goroutine khác không chạy hàm tạo lần nữa và chỉ tiếp tục sau khi hàm đầu kết thúc. Các lần gọi sau nhận cùng con trỏ.

Điều đó chỉ bảo vệ **việc khởi tạo một lần**. Nếu sharedHTTP trỏ tới object có field mutable riêng, các lần gọi Do không tự khóa những field đó. Cũng không nên thay Timeout, Transport hay cấu hình khác sau khi client đã được chia sẻ.

Có hai trường hợp cần quyết định trước:

- Nếu initializer panic, Once coi lần chạy đó đã kết thúc; lời gọi sau không thử lại body. Nếu OnceValue hoặc OnceValues panic, hàm được trả về sẽ panic lại với cùng giá trị.
- Nếu initializer trả lỗi nhưng ta lưu lỗi vào biến package, những lời gọi sau vẫn nhận lỗi đó. sync.OnceValues (có từ Go 1.21) cũng ghi nhớ cặp kết quả, bao gồm error; nó không phải cơ chế retry.

Nếu cần thử lại sau lỗi tạm thời, hãy thiết kế chính sách retry ở owner có thể quan sát context, thời gian, số lần thử và trạng thái cleanup. Đừng mong sync.Once tự đoán khi nào được phép mở lại.

## Một HTTP client dùng chung, cấu hình tenant tách riêng

Ta muốn dùng lại connection pool nhưng mỗi tenant có URL và token khác nhau. Chia sẻ http.Client là hợp lý vì client/transport được thiết kế để dùng đồng thời; chia sẻ một biến currentToken rồi đổi trước mỗi request thì không.

Ví dụ dưới đây giữ cấu hình tenant trong một service object riêng. TenantConfig chỉ chứa dữ liệu; việc kiểm tra URL và tạo request thuộc constructor/service. Giả định BaseURL là URL gốc không có query hoặc fragment; mã chỉ minh họa luồng chính, chưa chạy và lược import:

~~~go
type TenantConfig struct {
    BaseURL string
    Token   string
}

type TenantAPI struct {
    client *http.Client
    config TenantConfig
}

func NewTenantAPI(client *http.Client, config TenantConfig) (*TenantAPI, error) {
    if client == nil {
        return nil, errors.New("HTTP client is required")
    }
    base, err := url.Parse(config.BaseURL)
    if err != nil || base.Host == "" ||
        (base.Scheme != "https" && base.Scheme != "http") ||
        base.RawQuery != "" || base.Fragment != "" {
        return nil, fmt.Errorf("invalid tenant base URL %q", config.BaseURL)
    }
    if config.Token == "" {
        return nil, errors.New("tenant token is required")
    }

    config.BaseURL = strings.TrimRight(config.BaseURL, "/")
    return &TenantAPI{client: client, config: config}, nil
}

func (api *TenantAPI) GetInvoice(
    ctx context.Context,
    invoiceID string,
) (*http.Response, error) {
    target := api.config.BaseURL +
        "/v1/invoices/" + url.PathEscape(invoiceID)
    req, err := http.NewRequestWithContext(
        ctx, http.MethodGet, target, nil,
    )
    if err != nil {
        return nil, err
    }

    req.Header.Set("Authorization", "Bearer "+api.config.Token)
    return api.client.Do(req)
}
~~~

Ứng dụng dựng client một lần rồi tạo hai wrapper có dữ liệu riêng:

~~~go
sharedHTTP := &http.Client{Timeout: 5 * time.Second}

tenantA, err := NewTenantAPI(sharedHTTP, TenantConfig{
    BaseURL: "https://api.example.test/tenant-a",
    Token:   tokenA,
})
if err != nil {
    return err
}

tenantB, err := NewTenantAPI(sharedHTTP, TenantConfig{
    BaseURL: "https://api.example.test/tenant-b",
    Token:   tokenB,
})
if err != nil {
    return err
}
~~~

Request của A được tạo bằng URL và token của A; request của B dùng URL và token của B. Hai wrapper chia sẻ client, nhưng không chia sẻ cấu hình nhận diện tenant. Khi gọi GetInvoice, caller vẫn phải đọc và đóng resp.Body; client dùng chung không chuyển quyền sở hữu response body đi nơi khác.

Trong production, nếu cookie jar, redirect policy, TLS settings hoặc transport config khác nhau theo tenant, một http.Client chung có thể không còn đúng ranh giới. Có thể tạo client riêng theo tenant nhưng tái sử dụng cùng Transport an toàn đồng thời, nếu chính sách của transport thật sự chung. Cookie jar có thể an toàn về concurrency mà vẫn sai về ngữ nghĩa nếu cookie của tenant này được dùng cho tenant khác; concurrency safety không phải bảo đảm cách ly danh tính.

## Composition root làm dependency hiện ra

Một package global accessor cho phép bất kỳ package nào âm thầm lấy client hoặc config. Khi đọc handler, ta không biết nó phụ thuộc tenant nào, ai tạo dependency, ai có quyền thay cấu hình hay ai chịu trách nhiệm đóng resource.

Ở composition root — nơi đọc cấu hình và dựng ứng dụng — ta có thể tạo sharedHTTP, tenantA, tenantB, rồi truyền đúng wrapper vào service xử lý từng tenant. Dependency xuất hiện ngay trong constructor hoặc field của service. Mỗi service nhận thứ nó cần, thay vì tự tìm trạng thái toàn cục.

Nếu một ứng dụng chỉ có một tenant, root vẫn có thể tạo đúng một TenantAPI và truyền nó cho các handler. Khi thêm tenant thứ hai, ta thêm instance và routing dựa trên tenant ID; không đổi currentTenant trong object global. Nếu số tenant thay đổi theo thời gian, một registry có khóa và quy tắc tạo/xóa rõ ràng phù hợp hơn một Singleton cố định.

Đây là một lựa chọn kiến trúc, không phải cú pháp bắt buộc của Go. Hướng dẫn code review Go khuyên interface thường thuộc package dùng giá trị đó; hướng dẫn này là kinh nghiệm thiết kế, không phải quy tắc ngôn ngữ ([Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces)). Google Go Style Guide cũng khuyên bắt đầu bằng cơ chế chuẩn và đơn giản nhất, chỉ thêm abstraction khi có lý do ([Least mechanism](https://google.github.io/styleguide/go/guide.html#least-mechanism)). Khi một dependency rẻ, bất biến và không cần thay thế, truyền nó qua vài tầng có thể tạo boilerplate vô ích. Hãy dùng explicit wiring khi nó làm rõ sở hữu, cấu hình, test hoặc lựa chọn implementation.

## Test song song làm lộ trạng thái toàn cục

Xét hai test chạy song song. Test A cần tenant A, test B cần tenant B:

| Thời điểm | Test A | Test B | Biến toàn cục |
| --- | --- | --- | --- |
| 1 | Gán currentTenant = A |  | A |
| 2 | Tạm dừng trước khi gọi API | Gán currentTenant = B | B |
| 3 | Tiếp tục và gửi request |  | B |

Test A gửi token B. Nếu hai test cùng đọc/ghi biến không đồng bộ, còn có data race; nếu thêm mutex chỉ cho từng lần đọc/ghi, lỗi logic vẫn có thể còn vì giá trị bị đổi giữa lúc chuẩn bị và lúc dùng. Khóa toàn bộ request có thể serialize test nhưng không làm thiết kế dễ hiểu hơn, và cũng giảm khả năng chạy đồng thời.

testing.T.Parallel() cho phép test chạy đồng thời với những test parallel khác sau khi phần non-parallel kết thúc. t.Cleanup giúp đóng server hoặc trả lại tài nguyên sau khi test/subtest kết thúc, theo thứ tự LIFO; nó không tạo bản copy riêng cho global state ([testing.T.Parallel](https://pkg.go.dev/testing@go1.27.4#T.Parallel), [testing.T.Cleanup](https://pkg.go.dev/testing@go1.27.4#T.Cleanup), Go 1.27.4).

Với dependency được truyền rõ, mỗi test tạo TenantAPI từ config riêng và có thể dùng một server giả riêng. Test A không cần đặt lại token toàn cục để test B dùng giá trị khác. Nếu muốn thay HTTP behavior, một http.RoundTripper nhỏ do test sở hữu cũng có thể được truyền vào client; interface nên thuộc package tiêu thụ và chỉ chứa operation mà nó cần.

Không nên thêm hàm ResetSingletonForTest rồi gọi trước mỗi test như cách mặc định. Reset giữa lúc test khác đang chạy có thể tạo race hoặc làm một test đổi dependency của test khác. Tạo object mới theo scope của test thường rõ ràng hơn; Cleanup chỉ đóng tài nguyên mà test đó sở hữu.

## Singleton không tự quản lý vòng đời

Tạo đúng một instance không trả lời ai sẽ đóng nó, khi nào nó ngừng nhận request, hoặc lỗi khởi động có được thử lại không. Một Singleton của cache cục bộ có thể không cần Close; một HTTP client có thể yêu cầu owner đóng các kết nối idle khi ứng dụng dừng. CloseIdleConnections đóng các kết nối keep-alive đang idle nhưng không ngắt các kết nối còn đang được dùng ([http.Client.CloseIdleConnections](https://pkg.go.dev/net/http@go1.27.4#Client.CloseIdleConnections)). Việc đó thuộc về đối tượng sở hữu vòng đời ứng dụng, không tự xuất hiện vì ta dùng accessor.

Nếu khởi tạo tài nguyên thất bại một phần, initializer phải nói rõ ai đóng những phần đã mở. Nếu sync.Once dùng để ghi nhớ error, lần khởi tạo sau không tự tạo cơ hội retry. Nếu ứng dụng cần shutdown có thứ tự, composition root có thể lưu các resource trong application object và đóng chúng ở một điểm có thể kiểm tra error.

Cũng cần tránh copy struct chứa sync.Once sau khi đã dùng nó. Nếu Singleton giữ mutex hoặc state mutable, các method vẫn phải tuân thủ hợp đồng đồng bộ. Khi object trở nên khó thay thế, phải reset trong test, hoặc bắt đầu có nhiều trách nhiệm, đó là dấu hiệu nên tách quản lý vòng đời khỏi nghiệp vụ.

## Những giới hạn của Singleton cần giữ đúng phạm vi

Chương sách nêu một số vấn đề trong Java; ta giữ lại bài học thiết kế nhưng không áp nguyên chi tiết runtime đó sang Go:

- **Class loader:** trong Java, mỗi class loader có namespace riêng nên cùng class có thể tạo hơn một Singleton. Điều này minh họa rằng “một” bị ràng buộc bởi cơ chế nạp code. Với Go, package được khởi tạo một lần trong một chương trình liên kết; một tiến trình khác hoặc replica khác vẫn có instance riêng.
- **Static-only class:** sách lưu ý static initialization qua nhiều Java class có thể tạo lỗi thứ tự khởi tạo khó tìm. Go có quy tắc phụ thuộc package rõ ràng, nhưng init side effect vẫn làm dependency ẩn; đừng chuyển phần khởi tạo phức tạp sang package initializer chỉ để tránh một object.
- **Reflection và serialization:** tùy cơ chế/runtime, reflection có thể gọi constructor riêng và deserialization có thể dựng object từ dữ liệu mà không đi qua đường tạo instance thông thường; cả hai có thể tạo thêm bản sao. Enum Singleton trong Java tránh được một số vấn đề này bằng một constant `UNIQUE_INSTANCE`; caller truy cập `Singleton.UNIQUE_INSTANCE` thay vì gọi constructor. Bảo đảm vẫn nằm trong phạm vi enum type đã được nạp, không tạo một instance xuyên class loader hay xuyên tiến trình. Go không có Java enum-object theo đúng hình thức đó, nên đừng chép giải pháp này sang Go.
- **Subclassing:** constructor riêng gây khó mở rộng; mở constructor lại khiến caller có thể tạo thêm instance. Một static slot ở class cha cũng không tự tạo quy tắc “mỗi subtype một instance”; muốn vậy cần một registry theo subtype. Registry này thêm độ phức tạp và chỉ hợp lý khi thực sự cần.
- **Coupling và Single Responsibility:** class vừa quản lý instance vừa làm nghiệp vụ có hai lý do thay đổi. Các caller tìm trực tiếp một global object còn bị gắn với implementation cụ thể.
- **Global variable:** nó cung cấp đường truy cập nhưng không tự giới hạn số object; dùng rộng rãi dễ tạo nhiều nguồn state và side effect khó lần theo. Singleton cũng có thể bị lạm dụng, nên sách khuyên dùng dè dặt.

Những điểm này không có nghĩa là mọi biến package-level đều xấu. Một hằng số hoặc một cấu hình đã tạo xong và không thay đổi khác với một biến toàn cục mà request ghi đè. Điều cần xem là ai đọc/ghi, trong bao lâu, theo danh tính nào, và làm sao cô lập được nó khi test.

## Chọn giải pháp theo nhu cầu thật

| Nhu cầu | Cách thường dễ kiểm soát |
| --- | --- |
| Dùng lại connection pool, không có cấu hình theo tenant | Tạo client/transport một lần ở composition root và chia sẻ |
| Khởi tạo lazy, không lỗi và thật sự chỉ cần một lần | sync.Once hoặc sync.OnceValue |
| Khởi tạo rẻ, cần trước khi chạy | Tạo ở composition root; package variable chỉ khi giá trị đơn giản và bất biến |
| Cần lỗi khởi tạo, retry hoặc hủy theo thứ tự | Constructor và owner tường minh trả error |
| Mỗi tenant có token/endpoint riêng | Một wrapper/config cho mỗi tenant; không thay state global |
| Một worker trên nhiều replica | Phối hợp phân tán với lease/fencing; không dùng Singleton trong tiến trình |

Design Toolbox nhắc lại Singleton có tối đa một instance trong ứng dụng và một global access point. Java dùng private constructor cùng static field/method; khi chọn cách cho ứng dụng đa luồng cần xem cả hiệu năng lẫn tài nguyên, và sách nhắc ta nên tính đến khả năng đa luồng ở mọi ứng dụng. Phần tóm tắt cũng cảnh báo double-checked locking ở Java cũ, nhiều class loader và giới thiệu enum. Ngay trước đó, bài Brain Power yêu cầu thử chuyển ChocolateBoiler thành enum; đây là bài tập Java, không phải công thức triển khai Singleton trong Go. Trong Go, bài học thực dụng là kiểm soát scope và lifecycle trước khi chọn cơ chế; sync.Once không phải phiên bản “tối ưu hơn” cho mọi singleton.

Ô chữ cuối chương ôn các đáp án: **Choc-O-Holic**, **Milk**, **Boiler**, **Double-Checked**, **Class**, **One-of-a-Kind**, **Private**, **Class Loader**, **Statically**, **Lazy**, **Hershey**, **Instance**, **Multithreading**, **Global Access Point**, **Enum**, **Constructor** và **Itself**. Đây là gợi nhớ thuật ngữ của chương, không phải danh sách khuyến nghị để thiết kế Go.

## Tự kiểm tra

Hai handler cho tenant A và B đang chạy đồng thời. Chúng dùng chung một http.Client, nhưng mỗi handler giữ TenantAPI được tạo từ config riêng. Trong lúc request chạy, một đoạn code đổi sharedClient.Timeout hoặc thay token trong biến package-level. Điều gì được giữ an toàn, và điều gì không?

**Lời giải:** Tài liệu Go cho phép nhiều goroutine đồng thời dùng http.Client; dùng chung transport để tái sử dụng kết nối là hợp lý nếu chính sách kết nối giống nhau. Nhưng việc đó không làm cho token toàn cục trở thành token theo request, cũng không biến thao tác thay cấu hình client sau khi đã chia sẻ thành một thiết kế an toàn. Token phải nằm trong wrapper tenant hoặc request riêng. Cấu hình client nên hoàn tất trước khi chia sẻ. Nếu tenant cần timeout, cookie jar hoặc redirect behavior khác nhau, tạo client/wrapper theo scope đó và có owner rõ ràng.

Tiếp câu hỏi lớn hơn: nếu cần đúng một worker chạy trên tất cả replica, thay sync.Once bằng gì? sync.Once chỉ phối hợp goroutine trong một tiến trình; thiết kế cần coordination giữa tiến trình và cách chống worker cũ tiếp tục ghi sau khi mất lease.

## Nguồn và phạm vi áp dụng

Phần pattern được diễn giải từ *Head First Design Patterns*, ấn bản 2, chương 5 “The Singleton Pattern: One-of-a-Kind Objects”, PDF trang 207–228. Bài bao phủ mục đích one-of-a-kind/global access, Little Singleton, ChocolateBoiler, lỗi khởi tạo đồng thời, ba lựa chọn đồng bộ hóa trong ví dụ Java, bài tập đa luồng và cách chọn lời giải, Q&A về static-only class/class loader/reflection/serialization/subclassing/SRP/global variables, enum Singleton Java, toolbox và crossword. Các chi tiết class loader, reflection, serialization và enum được giữ ở phạm vi Java.

Các khẳng định Go được đối chiếu với [Go specification về package initialization](https://go.dev/ref/spec#Package_initialization), [Go memory model về initialization và sync.Once](https://go.dev/ref/mem#Once), [sync.Once](https://pkg.go.dev/sync@go1.27.4#Once), [sync.OnceValue](https://pkg.go.dev/sync@go1.27.4#OnceValue), [sync.OnceValues](https://pkg.go.dev/sync@go1.27.4#OnceValues), [tài liệu net/http về Client/Transport dùng đồng thời](https://pkg.go.dev/net/http@go1.27.4#Client), [đóng kết nối HTTP đang idle](https://pkg.go.dev/net/http@go1.27.4#Client.CloseIdleConnections), và [testing.T.Parallel/testing.T.Cleanup](https://pkg.go.dev/testing@go1.27.4#T.Parallel). Hướng dẫn thiết kế được đối chiếu với [Go Code Review Comments về interface phía consumer](https://go.dev/wiki/CodeReviewComments#interfaces) và [Google Go Style Guide về least mechanism](https://google.github.io/styleguide/go/guide.html#least-mechanism); đây là hướng dẫn phong cách, không phải ngữ nghĩa ngôn ngữ. Tài liệu package Go được truy cập 28/11/2026, phiên bản go1.27.4 ([lịch sử phát hành Go](https://go.dev/doc/devel/release)). Các ví dụ tenant là adaptation để phân biệt connection reuse với identity/configuration; chúng không được chạy.


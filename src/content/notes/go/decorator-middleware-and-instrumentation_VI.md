---
title: "Decorator và middleware: bọc hành vi mà vẫn giữ hợp đồng"
category: "Go"
tags: ["golang", "design-patterns", "decorator", "middleware", "instrumentation"]
description: "Theo dõi một request qua auth, log, metrics và retry để hiểu decorator, thứ tự gọi, lỗi, tác dụng phụ và những hợp đồng wrapper phải giữ."
updated: 2026-11-28
translationKey: "go/decorator-middleware-and-instrumentation"
---

Một API cần xác thực người gọi, ghi log và đo thời gian xử lý. Nếu chép cả ba việc vào từng handler, các route sẽ lặp lại cùng một đoạn mã. Nếu tạo kiểu handler riêng cho từng tổ hợp, số kiểu lại tăng theo số cách kết hợp. Ta cần thêm hành vi quanh handler mà vẫn để phần xử lý chính giữ nguyên vai trò của nó.

Ý tưởng này có cùng cấu trúc với cách Starbuzz Coffee thêm sữa, mocha hay kem lên một cốc cà phê: mỗi lớp bọc gọi thành phần bên trong, rồi bổ sung hành vi của mình. Trong Go, ta có thể dùng object, function hoặc http.Handler tùy hợp đồng cần bọc. Bài này lần theo một request tra cứu tồn kho qua xác thực, log, metrics và retry để thấy thứ tự lớp bọc ảnh hưởng đầu ra thế nào. Bạn nên biết [function](/vi/notes/go/functions/), [interface](/vi/notes/go/interfaces/) và [xử lý lỗi](/vi/notes/go/errors/) trong Go.

Chương định nghĩa Decorator là cách gắn thêm trách nhiệm cho một object lúc chương trình đang chạy bằng cách bọc object đó mà không cần sửa lớp gốc. Starbuzz bắt đầu với lớp trừu tượng `Beverage`: lớp giữ mô tả, cung cấp `getDescription()` và khai báo `cost()`; `HouseBlend`, `DarkRoast`, `Decaf` và `Espresso` cung cấp mô tả cùng chi phí của từng loại. Mô hình này còn gọn khi mỗi đồ uống chỉ khác loại nền. Khó khăn xuất hiện khi khách có thể chọn độc lập nhiều món thêm.

Các đoạn Go dưới đây là những mảnh code suy luận để giải thích thiết kế; import được lược bỏ và code chưa được chạy. Request chính chỉ đọc tồn kho, không ghi dữ liệu. Lần gọi đầu tiên gặp lỗi tạm thời trước khi trả kết quả, lần gọi thứ hai thành công. Giả định này cho phép ta phân tích retry mà không lẫn với việc lặp side effect ghi.

## Thêm một trách nhiệm mới có thể tạo ra quá nhiều tổ hợp

Starbuzz ban đầu có một lớp cho mỗi loại đồ uống. Khi khách có thể chọn thêm sữa, đậu nành, mocha hoặc kem, cách làm đầu tiên là tạo subclass cho từng tổ hợp: HouseBlendWithMocha, DarkRoastWithWhipAndSoy, EspressoWithSteamedMilkAndMocha... Số tổ hợp tăng nhanh. Mỗi lần đổi giá phải sửa nhiều lớp; thêm một topping lại nhân số biến thể mới với các đồ uống hiện có.

Cách thứ hai đưa các cờ hasMilk, hasSoy, hasMocha và hasWhip vào lớp cha Beverage. Cách đó giảm số lớp, nhưng mỗi loại đồ uống lại mang những trạng thái không phải lúc nào cũng hợp nghĩa. Một món trà có thể thừa kế thao tác hasWhip; thêm topping vẫn buộc lớp nền và cách tính giá biết về topping mới. Cờ boolean còn chỉ diễn tả có hoặc không, trong khi khách có thể yêu cầu double mocha.

Sách dừng lại để người đọc nhận diện hai nguyên tắc thiết kế mà cách dùng cờ này vi phạm, rồi yêu cầu viết `cost()` cho `Beverage` và `DarkRoast` theo đúng thiết kế hiện tại. Câu hỏi ở đây tách hai việc: tính tiền có đúng không, và trách nhiệm có nằm đúng chỗ không. Lớp nền vẫn phải biết giá từng topping; lớp đồ uống không có topping vẫn mang các cờ không phù hợp.

Vấn đề không phải inheritance luôn sai. Vấn đề là ta dùng nó để biểu diễn mọi tổ hợp có thể thay đổi độc lập. Khi mỗi tổ hợp mới buộc ta thêm kiểu hoặc sửa lớp nền, hành vi dễ thay đổi đang bị gắn chặt vào cấu trúc tĩnh.

Trang lời giải cuối chương còn viết `cost()` cho chính thiết kế dùng cờ. `Beverage` khai báo các giá trị `milkCost`, `soyCost`, `mochaCost`, `whipCost` cùng getter/setter tương ứng. Method bắt đầu `condimentCost` bằng 0, rồi cộng từng giá trị khi cờ topping tương ứng đang bật. `DarkRoast.cost()` trả `1.99 + super.cost()`; constructor đặt mô tả thành `Most Excellent Dark Roast`. Con số 1.99 thuộc lời giải bài tập này; ví dụ test drive trước đó dùng giá nền khác, nên đừng gộp hai phép tính thành cùng một menu.

Lời giải cho thấy thiết kế cũ vẫn tính được tiền, nhưng không xóa các vấn đề vừa thấy: lớp nền vẫn biết từng topping, đồ uống không phù hợp vẫn mang những cờ ấy, và muốn double mocha vẫn phải mở rộng cách biểu diễn trạng thái. Đây là lời giải cho bài tập của thiết kế cũ, không phải lời giải Decorator.

## Decorator mở rộng ở nơi có khả năng thay đổi

Trong đối thoại ở chương 3, sách phân biệt hai cách mở rộng. Subclassing chọn hành vi tại thời điểm thiết kế kiểu; các object của cùng một subclass nhận cùng bộ hành vi. Composition cho phép ghép một object với những object khác lúc chạy, nên hai instance cùng loại có thể có trách nhiệm khác nhau.

Composition còn cho phép bổ sung nhiều trách nhiệm mà tác giả lớp ban đầu chưa dự tính, bằng cách viết lớp bọc mới thay vì sửa lớp ổn định. Điều này giảm cơ hội gây lỗi hồi quy hoặc tác dụng phụ ở code cũ; nó làm rủi ro thấp hơn chứ không bảo đảm không có lỗi.

Open–Closed Principle diễn đạt mục tiêu: một phần thiết kế nên có thể mở rộng mà không phải sửa đi sửa lại phần đã ổn định. Đây là hướng dẫn để giảm rủi ro thay đổi, không phải yêu cầu đóng băng mọi dòng code. Biết vùng nào có khả năng đổi cần cả kinh nghiệm thiết kế lẫn hiểu domain; xem thêm ví dụ giúp ta nhận ra các trục thay đổi tốt hơn. Nhiều design pattern cung cấp cách mở rộng đã được kiểm chứng. Nhưng thêm abstraction vào mọi nơi làm chương trình phức tạp hơn, nên hãy đặt điểm mở rộng ở nơi thực sự có khả năng đổi — như cách tính thêm phí hay chính sách quanh request.

Chương cũng nối nguyên tắc này với [Observer](/vi/notes/go/observer-events-and-local-notification/): thêm observer mới mở rộng tập người nhận mà không buộc Subject biết tên từng người. Đây là điểm chung giữa hai pattern; Observer tách tập người nghe, còn Decorator bọc một thành phần để thêm hành vi.

Decorator là một cách tạo điểm mở rộng như vậy. Thay vì sửa DarkRoast mỗi lần có topping mới, ta bọc nó bằng decorator đại diện cho topping. Thay vì thêm xác thực, log và metrics vào từng endpoint, ta bọc handler bằng các middleware tương ứng. Cả hai trường hợp đều thêm hành vi quanh một thành phần có hợp đồng đã biết.

## Lớp bọc giữ hợp đồng rồi ủy quyền vào bên trong

Decorator có hai phần cấu trúc. Nó giữ tham chiếu tới component mà nó bọc — quan hệ has-a — và nó có cùng kiểu hợp đồng để client có thể dùng lớp bọc ở chỗ đang chờ component. Khi client gọi method, decorator có thể làm việc trước, ủy quyền cho object bên trong, rồi làm việc sau; đôi khi nó có thể thay một phần hành vi.

Trong sơ đồ Starbuzz, Beverage là component; DarkRoast là concrete component; CondimentDecorator là lớp decorator; Milk, Mocha, Soy và Whip là decorator cụ thể. Decorator giữ tham chiếu đến component theo kiểu Beverage, nên có thể bọc nhiều loại đồ uống và một component cũng có thể được dùng riêng hoặc được bọc. Trong Java của sách, decorator kế thừa abstract class Beverage để có cùng kiểu; đó là thừa kế để khớp hợp đồng, không phải để lấy sẵn hành vi. Hành vi mới đến từ composition và delegation. Các decorator của đồ uống cần cả `cost()` lẫn `getDescription()`, vì giá và mô tả đều được ghép qua các lớp bọc; bài tập ngay dưới sơ đồ yêu cầu người đọc tự thiết kế cả hai method này. Sơ đồ tổng quát còn cho thấy decorator cụ thể có thể giữ state hoặc thêm method riêng; thường thì hành vi mới được thêm bằng phép tính trước hoặc sau một method đã có. Có thể dùng interface làm component nếu hệ thống cho phép; ví dụ giữ abstract class vì Starbuzz đã có lớp đó.

Code Java của Starbuzz giữ nguyên `Beverage`: mô tả mặc định là `Unknown Beverage`, `getDescription()` trả về mô tả, còn `cost()` để abstract cho từng loại đồ uống. `CondimentDecorator` kế thừa `Beverage`, giữ field `Beverage beverage` cho object được bọc và yêu cầu decorator cụ thể tự viết `getDescription()`. `Espresso` đặt mô tả rồi trả $1.99; `HouseBlend` làm tương tự với mô tả House Blend Coffee và giá $0.89. `Mocha` nhận một `Beverage` trong constructor, lưu reference đó, nối `, Mocha` sau mô tả bên trong và trả `beverage.cost() + $0.20`. Soy và Whip theo cùng cấu trúc. Đây là cách triển khai bằng lớp của Java; Go không có class inheritance như ví dụ này.

Decorator chỉ trong suốt với code dùng hợp đồng chung. Nếu client kiểm tra kiểu concrete như HouseBlend sau khi đồ uống đã được bọc, phép kiểm tra có thể không còn đúng; nếu code giữ nhầm reference tới Soy thay vì decorator ngoài cùng Whip, Whip sẽ không góp vào kết quả. Việc quản lý nhiều object làm tăng cơ hội mắc lỗi lúc dựng chuỗi, nên Factory hoặc Builder thường được dùng để gom phần khởi tạo. Decorator ngoài cùng nhận lệnh gọi từ client; đọc sâu nhiều lớp để đổi “Mocha, Whip, Mocha” thành “Whip, Double Mocha” vượt khỏi vai trò thông thường của pattern. Sách nêu hai cách có thể làm nếu đó là yêu cầu thật: một formatter riêng phân tích mô tả cuối, hoặc trả danh sách mô tả có cấu trúc thay vì chuỗi. Hợp đồng chung giúp thay thế trong những thao tác nó mô tả, nhưng không làm mất mọi thông tin về các lớp bọc.

## Theo một cốc cà phê từ lớp ngoài vào lớp trong

Hãy dựng đơn hàng Dark Roast + Mocha + Whip. Ta bắt đầu với DarkRoast, bọc nó bằng Mocha, rồi bọc kết quả bằng Whip. Client chỉ gọi cost() trên lớp ngoài cùng. Lời gọi đi từ Whip vào Mocha, rồi đến DarkRoast; khi kết quả quay ra, từng lớp cộng phần phí của mình:

| Bước | Object nhận lời gọi | Việc xảy ra | Tổng đang trả về |
| --- | --- | --- | ---: |
| 1 | Whip | Ủy quyền cost() cho Mocha. | Chưa có |
| 2 | Mocha | Ủy quyền cho DarkRoast. | Chưa có |
| 3 | DarkRoast | Trả giá nền. | $0.99 |
| 4 | Mocha | Cộng $0.20. | $1.19 |
| 5 | Whip | Cộng $0.10. | $1.29 |

Sách tính Dark Roast giá $0.99, mocha $0.20 và whip $0.10; kết quả là $1.29. Lớp ngoài không cần biết phép tính bên trong hoạt động thế nào. Nó biết một Beverage có cost() và nó thêm phần của mình sau khi object được bọc trả về.

Cốc “double mocha soy latte with whip” ở phần bài tập giúp kiểm tra việc bọc nhiều lớp. Hint và đáp án ghép HouseBlend giá $0.89, Soy $0.15, hai lớp Mocha mỗi lớp $0.20 và Whip $0.10. Chuỗi được dựng từ trong ra ngoài: HouseBlend → Soy → Mocha → Mocha → Whip. Khi client gọi `cost()` trên Whip, lời gọi đi ngược vào trong theo thứ tự Whip → Mocha ngoài → Mocha trong → Soy → HouseBlend. Lúc trả kết quả, HouseBlend trả $0.89; Soy cộng $0.15 thành $1.04; hai Mocha lần lượt cộng $0.20 thành $1.24 rồi $1.44; Whip cộng $0.10 thành $1.54. Tên trong đề ghi latte nhưng hint và đáp án dùng HouseBlend; vì vậy phép tính bám theo object thật sự được dựng trong lời giải.

Test drive cuối chương còn cho thấy mô tả và giá cùng được ghép qua chuỗi: Espresso $1.99, Dark Roast Coffee, Mocha, Mocha, Whip giá $1.49, và House Blend Coffee, Soy, Mocha, Whip giá $1.34. Mỗi topping vừa ủy quyền lấy description/cost của object bọc, vừa nối hoặc cộng phần của mình.

## Thay đổi hợp đồng bên trong có thể lan tới các lớp bọc

Bài tập kích thước thêm enum `Size` vào `Beverage` với `TALL`, `GRANDE`, `VENTI`; mặc định là `TALL`, còn `setSize()` và `getSize()` cho phép đọc/đổi kích thước. Giá Soy lần lượt là $0.10, $0.15 và $0.20. Cách giải của sách yêu cầu `CondimentDecorator.getSize()` trả về `beverage.getSize()`, để kích thước đi xuyên qua từng lớp bọc tới đồ uống nền. `Soy.cost()` lấy giá nền trước, đọc kích thước của đồ uống được bọc, rồi cộng đúng $0.10 cho Tall, $0.15 cho Grande hoặc $0.20 cho Venti. Đây là ví dụ về việc hợp đồng component đổi có thể buộc các lớp bọc cập nhật theo.

Bài tập cũng để lộ giới hạn của composition: khi hợp đồng component đổi, decorator có thể cần thay đổi theo. Nếu mọi decorator phải chuyển tiếp thêm nhiều method mới, ta nên xem lại component có đang phơi bày quá nhiều chi tiết hay cần API khác. Decorator giảm sửa đổi ở một số điểm; nó không khiến mọi thay đổi tự lan truyền miễn phí.

Chương nêu thêm ba chi phí. Có thể phát sinh nhiều lớp nhỏ; thứ tự hoặc reference tới lớp bọc nhầm làm mất hành vi ngoài cùng; và việc khởi tạo một object rồi lồng nhiều decorator làm nơi tạo object dài hơn. Factory hoặc Builder có thể gom việc dựng chuỗi, nhưng pattern tạo object đó là chủ đề riêng. Chỉ thêm lớp bọc khi nó tách được một hành vi có lý do tồn tại và client còn hiểu được luồng gọi.

## I/O cho thấy lớp bọc cũng có thể biến đổi dữ liệu

Trong Java I/O, `InputStream` là component trừu tượng, `FilterInputStream` là decorator trừu tượng, còn `FileInputStream`, `StringBufferInputStream` và `ByteArrayInputStream` là một số concrete component. `BufferedInputStream` bọc input để tạo buffer cải thiện hiệu năng; `ZipInputStream` thêm khả năng đọc các entry trong file ZIP. Sơ đồ còn liệt kê `PushbackInputStream`, `DataInputStream`, `InflaterInputStream` và các decorator khác. Output streams dùng cấu trúc tương tự; `Reader`/`Writer` cũng gần như phản chiếu mô hình này nhưng có một số khác biệt. Ví dụ cho thấy pattern giúp hiểu một thư viện có nhiều lớp nhỏ, đồng thời số lớp ấy có thể khiến API khó dùng nếu không hiểu chúng ghép với nhau ra sao. Chương còn tự viết `LowerCaseInputStream`, bọc luồng đọc và chuyển chữ hoa thành chữ thường.

Ví dụ đó minh họa tốt cấu trúc wrapper, nhưng cách chuyển từng byte thành char là ví dụ Java đơn giản. Trong UTF-8, một ký tự có thể chiếm nhiều byte; không thể biến đổi chữ Unicode chính xác bằng cách coi từng byte là một ký tự độc lập. Khi xử lý text trong Go, hãy giải mã theo encoding phù hợp hoặc dùng hàm thao tác chuỗi đã biết UTF-8, thay vì áp dụng phép biến đổi lên byte tùy ý.

LowerCaseInputStream ghi đè cả `read()` cho một byte và `read(byte[], offset, length)` cho một mảng byte, để chuyển chữ thường dù client đọc từng byte hay đọc theo lô. Method đơn giữ nguyên `-1` báo EOF; method đọc theo lô chỉ biến đổi đoạn byte bắt đầu ở `offset` mà reader trả về. Sách yêu cầu tự viết decorator này nhưng lược import/package khỏi listing.

### Ghép các stream rồi kiểm tra output

Test drive ở trang kế tiếp tạo chuỗi `FileInputStream("test.txt")` → `BufferedInputStream` → `LowerCaseInputStream`. Client chỉ làm việc với stream ngoài cùng: đọc từng giá trị cho tới khi nhận `-1`, in nó ra, rồi đóng stream. File bắt đầu bằng `I know the Decorator Pattern therefore I RULE!`; output là `i know the decorator pattern therefore i rule!`. Nhìn theo đường đi của một byte, file cung cấp dữ liệu, buffer bọc thêm cách đọc có đệm, còn decorator ngoài cùng đổi chữ hoa trước khi client nhận dữ liệu.

Ví dụ coi mỗi byte như ký tự để minh họa cấu trúc; trong UTF-8, một ký tự có thể chiếm nhiều byte, nên không thể biến đổi Unicode đúng bằng cách coi từng byte là một ký tự độc lập. Khi xử lý text trong Go, hãy giải mã theo encoding phù hợp hoặc dùng hàm thao tác chuỗi đã biết UTF-8, thay vì áp dụng phép biến đổi lên byte tùy ý.

Go có hợp đồng nhỏ tương tự ở [io.Reader](https://pkg.go.dev/io@go1.27.4#Reader): một kiểu đọc bằng method Read. gzip.NewReader nhận một io.Reader và trả về reader giải nén, nhưng hợp đồng còn thêm Close; nó không đóng reader nền, và checksum chỉ được xác minh khi đọc đến io.EOF. Ví dụ này nhắc rằng hai lớp có thể chia sẻ method cốt lõi nhưng có thêm nghĩa vụ về tài nguyên hoặc trạng thái. Client phải biết hợp đồng thực tế mà nó cần, không chỉ nhìn thấy tên wrapper.

## Middleware là một decorator quanh handler

Trong server Go, middleware thường nhận một handler và trả về handler khác bao quanh nó. Với net/http, hợp đồng là http.Handler có method ServeHTTP; http.HandlerFunc giúp dùng một function có đúng chữ ký như handler. ServeHTTP không trả error: handler ghi response qua http.ResponseWriter, rồi return để báo request đã hoàn tất. Vì vậy lỗi của service thường được xử lý ở tầng adapter: đổi nó thành status/body theo chính sách HTTP, thay vì mong middleware lấy được một error return từ ServeHTTP.

Khi cần biểu diễn rõ retry và error propagation trong service, ta có thể dùng một hợp đồng function nhỏ. Request và Response dưới đây chỉ là dữ liệu; hành vi nằm trong handler và middleware. Middleware trả về handler mới và giữ chữ ký giống handler gốc:

~~~go
type Request struct {
    Token  string
    Path   string
    UserID string
}

type Response struct {
    Available int
}

type Handler func(context.Context, Request) (Response, error)
type Middleware func(Handler) Handler

func Chain(next Handler, middleware ...Middleware) Handler {
    for i := len(middleware) - 1; i >= 0; i-- {
        next = middleware[i](next)
    }
    return next
}
~~~

Chain(endpoint, auth, log, metrics, retry) tạo cấu trúc ngoài vào trong là auth → log → metrics → retry → endpoint. Vòng lặp đi ngược danh sách để lần gọi đầu tiên đi vào middleware đầu tiên được truyền. Khi endpoint trả về, kết quả đi ngược ra ngoài theo thứ tự đảo lại. Nhiều thư viện viết chain theo cách nhận đối số khác; luôn kiểm tra quy ước cụ thể của hàm chain trước khi đọc hoặc sắp middleware.

## Xác thực, log và metrics quan sát những phần khác nhau

Xác thực thường quyết định có được gọi handler tiếp hay không. Nếu từ chối, middleware trả lỗi mà không gọi next. Ở đây Authenticate chỉ là kiểu function mô tả phép xác thực; nó không mang trạng thái nghiệp vụ bên trong:

Hai hàm authenticate và record trong ví dụ được giả định là đã cấu hình và khác nil. Nếu constructor nhận chúng từ cấu hình hoặc dependency wiring, hãy kiểm tra điều kiện bắt buộc ở lúc dựng pipeline để lỗi xuất hiện sớm, thay vì đợi request đầu tiên gọi một function nil.

~~~go
type Authenticate func(context.Context, string) (string, error)

func WithAuth(authenticate Authenticate) Middleware {
    return func(next Handler) Handler {
        return func(ctx context.Context, request Request) (Response, error) {
            userID, err := authenticate(ctx, request.Token)
            if err != nil {
                return Response{}, fmt.Errorf("authenticate request: %w", err)
            }
            request.UserID = userID
            return next(ctx, request)
        }
    }
}

type Record func(path string, elapsed time.Duration, err error)

func WithRecord(record Record) Middleware {
    return func(next Handler) Handler {
        return func(ctx context.Context, request Request) (Response, error) {
            started := time.Now()
            response, err := next(ctx, request)
            record(request.Path, time.Since(started), err)
            return response, err
        }
    }
}
~~~

WithRecord có thể nối vào logger để ghi thời lượng/lỗi, hoặc vào bộ đo để đếm request thành công và thất bại. Nó không ghi token; token là bí mật xác thực chứ không phải trường log tiện dụng. Callback chạy đồng bộ trong ví dụ này. Nếu việc gửi telemetry chặn request hoặc có thể panic, chính sách đó cần được xử lý tường minh; một lớp đo lường không nên âm thầm làm thay đổi kết quả nghiệp vụ.

Vị trí của lớp quyết định phạm vi quan sát. Nếu Log bao ngoài Retry, nó thấy toàn bộ thời gian và kết quả cuối cùng của request. Nếu Log nằm bên trong Retry, nó được gọi cho từng lần thử. Metrics cũng vậy: đặt ngoài retry thì đếm request; đặt trong retry thì đếm attempt. Cả hai phép đo đều có ích, nhưng chúng trả lời câu hỏi khác nhau.

Vị trí của auth cũng tạo khác biệt. Log → Auth → Handler cho phép log ghi nhận cả request bị từ chối; Auth → Log → Handler thì xác thực có thể trả lỗi trước khi log được chạy. Nếu đặt retry tổng quát ngoài auth, lỗi xác thực có thể bị thử lại nhiều lần. Hãy chọn thứ tự theo câu hỏi quan sát và loại lỗi có thể lặp, không sắp theo thứ tự nhìn gọn nhất.

Giữ cùng một request có token sai, maxAttempts bằng 2 và một predicate retry sai đang chấp nhận mọi error. Với Auth → Retry → Handler, xác thực trả ErrUnauthenticated trước khi đi tới Retry: auth chạy một lần, Retry và handler không chạy. Đổi thành Retry → Auth → Handler, Retry gọi auth hai lần rồi trả lỗi; handler vẫn không chạy. Nếu Log nằm trong Retry, log cũng thấy hai lần từ chối. Điều kiện duy nhất vừa đổi là vị trí Auth so với Retry; predicate rộng chỉ làm hậu quả dễ thấy hơn. Chính sách đúng cần loại lỗi xác thực ra khỏi nhóm retryable, và thường đặt Auth trước retry phần backend.

## Retry làm rõ vì sao thứ tự và tác dụng phụ quan trọng

Giả sử client đã được xác thực, và request GET /stock/SKU-7 chỉ đọc dữ liệu. Lần đọc đầu endpoint trả ErrTemporarilyUnavailable trước khi có response; lần hai trả Available: 12. Không có ghi database, gửi email hay tính phí trong handler. Một retry có giới hạn chỉ thử lỗi tạm thời và chờ theo chính sách có thể hủy:

~~~go
func WithRetry(
    maxAttempts int,
    retryable func(error) bool,
    wait func(context.Context, int) error,
) (Middleware, error) {
    if maxAttempts < 1 || retryable == nil || wait == nil {
        return nil, errors.New("invalid retry policy")
    }

    return func(next Handler) Handler {
        return func(ctx context.Context, request Request) (Response, error) {
            var lastErr error

            for attempt := 1; attempt <= maxAttempts; attempt++ {
                if err := ctx.Err(); err != nil {
                    if lastErr == nil {
                        return Response{}, err
                    }
                    return Response{}, errors.Join(lastErr, err)
                }

                response, err := next(ctx, request)
                if err == nil {
                    return response, nil
                }
                lastErr = err

                if attempt == maxAttempts || !retryable(err) {
                    return Response{}, err
                }
                if err := wait(ctx, attempt); err != nil {
                    return Response{}, errors.Join(lastErr, err)
                }
            }
            return Response{}, lastErr
        }
    }, nil
}
~~~

Giả định của đoạn này là handler khi trả error không đồng thời trả response dở dang cần giữ lại; maxAttempts bao gồm lần gọi đầu. retryable phải phân loại có chọn lọc, thường qua errors.Is, và wait chịu trách nhiệm backoff/jitter phù hợp với ứng dụng. errors.Join có từ Go 1.20. Kiểm tra ctx.Err() giúp ngừng trước một attempt mới nếu caller đã hủy; wait cũng phải tôn trọng [context](/vi/notes/go/context/). Đây là khung giải thích, chưa phải chính sách retry hoàn chỉnh cho mọi API.

Với thứ tự Auth → Log → Metrics → Retry → Endpoint, timeline là:

| Thời điểm | Lớp | Việc nhìn thấy |
| --- | --- | --- |
| 1 | Auth | Xác thực một lần; token hợp lệ. |
| 2 | Log | Bắt đầu một request. |
| 3 | Metrics | Bắt đầu một mẫu thời lượng request. |
| 4 | Retry | Gọi endpoint lần 1; endpoint trả lỗi tạm thời. |
| 5 | Retry | Chờ rồi gọi endpoint lần 2; nhận Available: 12. |
| 6 | Metrics, rồi Log | Mỗi lớp ghi một kết quả thành công; thời lượng gồm hai attempt và thời gian chờ. |

Nếu đổi thành Auth → Retry → Log → Metrics → Endpoint, xác thực vẫn chạy một lần, nhưng Log và Metrics nằm trong lớp retry: lần đầu ghi lỗi, lần hai ghi thành công. Số lời gọi endpoint vẫn là hai; số bản ghi chuyển từ một request thành hai attempt. Đây là thay đổi quan sát được chỉ do thứ tự lớp bọc, không phải do lỗi tạm thời biến mất.

Retry an toàn trong trace vì handler là phép đọc và lần thất bại chưa tạo tác dụng phụ. Nếu handler gửi email, trừ tiền hoặc tạo đơn rồi mới trả lỗi do response bị mất, attempt thứ hai có thể lặp tác dụng đã xảy ra. Khi kết quả của một lệnh ghi không rõ ràng, không retry chỉ vì thấy error; cần idempotency key hoặc giao thức khử trùng lặp ở đúng ranh giới lưu trạng thái.

## Giữ nguyên lỗi và đừng che giấu lời gọi lặp

Một wrapper nên giữ hành vi cốt lõi của hợp đồng. Logger có thể ghi lại lỗi rồi trả đúng lỗi đó; nếu thêm ngữ cảnh, dùng %w để caller còn truy vấn lỗi gốc. Middleware retry chỉ nên lặp khi predicate xác nhận lỗi có thể thử lại; lỗi xác thực, dữ liệu sai hoặc lỗi nghiệp vụ thường cần trả ngay. context.Context truyền deadline và tín hiệu hủy; nó không tự thu hồi một request đã chạy hay đảo ngược side effect.

Trong net/http, handler viết response trực tiếp. Sau khi đã ghi header/body, middleware không thể giả vờ rằng chưa có response và chạy lại toàn bộ handler an toàn. Nếu bọc `http.ResponseWriter` để đo status, hãy giữ capability theo cách caller dùng: phép ép kiểu trực tiếp sang `http.Flusher` hoặc `http.Hijacker` cần wrapper cũng expose interface đó; `http.NewResponseController` (Go 1.20+) có thể đi qua wrapper implement `Unwrap() http.ResponseWriter` để gọi các capability được hỗ trợ trên writer bên trong. Khác biệt này giải thích vì sao retry thường nằm quanh lời gọi service có hợp đồng error rõ ràng, chứ không phải một lớp tùy tiện gọi lại cả `ServeHTTP`.

Một request bình thường thường được gọi đúng một lần qua mỗi middleware. Retry là ngoại lệ có chủ ý: middleware đó gọi next tối đa maxAttempts lần. Nếu logger hoặc handler tự gọi next thêm lần nữa do lỗi thiết kế, có thể tạo duplicate response hoặc side effect. Panic cũng khác error return: lớp bọc không nên recover rồi biến panic thành thành công hoặc lỗi retry thông thường. Chỉ recover ở ranh giới có chính sách cụ thể, ghi nhận panic và quyết định rõ response; nếu không, để panic tiếp tục lan theo cơ chế của server/runtime.

## Dùng decorator khi phần mở rộng có ranh giới rõ

Decorator hợp khi ta muốn thêm một trách nhiệm có thể ghép, chẳng hạn buffer quanh reader hoặc auth/log/metrics quanh handler; hợp đồng giữa hai lớp vẫn rõ và thứ tự có ý nghĩa. Nó kém phù hợp nếu client phụ thuộc kiểu concrete, các decorator cần đọc sâu thông tin của nhau, việc tạo chuỗi trở nên khó hiểu, hoặc mỗi wrapper phải chuyển tiếp quá nhiều trạng thái và method.

Design Toolbox gom lại bốn nền tảng hướng đối tượng — trừu tượng hóa, đóng gói, đa hình và kế thừa — rồi nhắc các nguyên tắc đã gặp: đóng gói điều hay thay đổi, ưu tiên composition hơn inheritance, lập trình theo interface thay vì implementation cụ thể, giữ coupling giữa các object ở mức thấp và thiết kế phần cần mở rộng sao cho có thể thêm hành vi mà ít phải sửa phần ổn định. Các pattern ở những chương đầu minh họa những điểm này: Strategy gói các thuật toán có thể thay thế, Observer tạo quan hệ một-nhiều giữa Subject và Observer, còn Decorator gắn trách nhiệm mới bằng cách bọc object. Có thể đọc thêm [Strategy](/vi/notes/go/strategy-functions-and-composition/), [Observer](/vi/notes/go/observer-events-and-local-notification/) và [SOLID](/vi/notes/fundamentals/solid/).

Phần recap cũng nhấn mạnh các điều kiện cụ thể của Decorator: mỗi decorator giữ cùng hợp đồng với component mà nó bọc; nhiều decorator có thể xếp quanh một component; lớp bọc thêm hành vi trước, sau hoặc thay một phần lời gọi bên trong; và client thường không cần biết có decorator nếu chỉ phụ thuộc abstraction chung. Sự trong suốt này mất đi khi client kiểm tra concrete type. Kế thừa là một cách mở rộng nhưng không mặc nhiên là cách tạo linh hoạt tốt nhất; composition và delegation thường cho phép ghép hành vi lúc chạy. Đổi lại, một thiết kế có thể có nhiều object nhỏ và trở nên khó hiểu nếu số lớp bọc tăng quá mức. Quy tắc mở rộng mà không sửa phần cũ là mục tiêu để kiểm soát thay đổi, không phải lời hứa rằng mọi interface hay API đều miễn nhiễm với thay đổi.

Catalog GoF xếp Decorator vào nhóm **Structural** dù lớp bọc làm xuất hiện hành vi mới. Lý do là cách phân loại nhìn vào trọng tâm: ghép object thành cấu trúc linh hoạt hơn. Behavioral thường tập trung vào cách các object giao tiếp và chia trách nhiệm. Vì một pattern có thể trông phù hợp với hơn một nhóm và catalog khác có thể phân nhóm khác, hãy dùng nhãn để tìm hiểu chứ đừng suy ra cơ chế chỉ từ tên nhóm.

**Tự kiểm tra:** endpoint đầu tiên trả timeout sau khi đã tạo đơn hàng nhưng trước khi client nhận response. Middleware retry đúng một lần và lần thứ hai tạo thêm một đơn. Ta có thể kết luận đơn hàng đầu chưa được tạo không?

**Không.** Error chỉ cho biết lần gọi không trả kết quả thành công về cho caller; nó không chứng minh side effect chưa xảy ra. Thêm idempotency key để hai attempt đại diện cho cùng một lệnh, hoặc không tự retry cho tới khi có cách xác định trạng thái. Đổi bài toán từ GET tồn kho sang tạo đơn làm điều kiện an toàn của retry thay đổi, dù stack middleware giữ nguyên.

## Nguồn và phạm vi áp dụng

Phần nền tảng được diễn giải từ *Head First Design Patterns*, ấn bản 2, chương 3 “The Decorator Pattern: Decorating Objects”, PDF trang 117–146 (trang sách in 79–108). Bài đã theo toàn bộ câu chuyện Starbuzz: bùng nổ subclass, cờ topping và lời giải, Open–Closed Principle cùng giới hạn, composition/delegation, component và decorator cùng hợp đồng, chuỗi tính giá và mô tả, bài tập double mocha/soy/whip cùng thứ tự gọi/trả, thay đổi kích cỡ, Java I/O decorator và output test, phỏng vấn về kiểu concrete/độ phức tạp khởi tạo, Design Toolbox và recap cuối chương. Ví dụ byte được giữ đúng vai trò minh họa trong Java; không dùng byte-cast làm hướng dẫn xử lý Unicode trong Go. Chương 13, PDF trang 609–616, bổ sung căn cứ cho việc xếp Decorator vào Structural và giải thích taxonomy theo mục đích; cơ chế wrapper vẫn dựa trên chương 3.

Cách viết middleware Go được đối chiếu với [package net/http](https://pkg.go.dev/net/http@go1.27.4#Handler): Handler dùng ServeHTTP, HandlerFunc là adapter, response được ghi qua ResponseWriter, và handler kết thúc khi ServeHTTP return. Với capability tùy chọn, [ResponseController](https://pkg.go.dev/net/http@go1.27.4#ResponseController) có thể đi qua wrapper cung cấp `Unwrap()`. Hành vi wrapper trong service được trình bày bằng function type riêng có error return; không gán chữ ký đó cho http.Handler.

Các quy tắc ngôn ngữ liên quan tới function type, method và interface được đối chiếu với [Go specification](https://go.dev/ref/spec). Hủy request và deadline được đối chiếu với [package context](https://pkg.go.dev/context); retry phân loại lỗi và error tree được đối chiếu với [package errors](https://pkg.go.dev/errors). Phần xử lý lỗi/panic và khuyến nghị giữ abstraction đơn giản được đọc cùng [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) và [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html). Đây là tài liệu về hợp đồng và khuyến nghị áp dụng; chúng không khẳng định mọi handler đều nên có decorator hay mọi request đều an toàn để retry.


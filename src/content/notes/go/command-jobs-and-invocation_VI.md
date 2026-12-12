---
title: "Command, job và yêu cầu thực thi"
category: "Go"
tags: ["golang", "command-pattern", "jobs", "queues", "idempotency", "backend"]
description: "Hiểu cách tách yêu cầu khỏi nơi thực thi, rồi áp dụng Command vào job, worker, undo và retry trong dịch vụ Go."
updated: 2026-11-28
translationKey: "go/command-jobs-and-invocation"
---

Một trang quản trị có nút “Gửi lại thông báo”. Nếu nút phải biết từng nhà cung cấp email, cách họ xác thực, cách retry và cách ghi log, giao diện sẽ nhanh chóng chứa quá nhiều chi tiết. Ta muốn giao diện chỉ phát biểu ý định: gửi thông báo cho đơn hàng này. Một thành phần khác nhận yêu cầu và quyết định cách thực hiện.

Đó là điểm bắt đầu của **Command**: biểu diễn một yêu cầu thực thi thành một đối tượng có thể truyền đi, lưu lại, trì hoãn hoặc gọi sau. Trong *Head First Design Patterns*, command đóng gói lời gọi phương thức và receiver cần lời gọi ấy. Bên gọi chỉ kích hoạt đối tượng đã được giao việc, không cần biết các bước tính toán bên trong. Có thể giữ những lời gọi đã được đóng gói để ghi log, dùng lại hoặc làm nền cho undo; để undo thật sự khôi phục được trạng thái, command còn phải biết thông tin cần thiết để đảo thao tác. Với backend Go, ta cần phân biệt thêm command sống trong bộ nhớ với **job** là dữ liệu có thể được lưu hoặc đưa qua hàng đợi. Một job được giao lại không tự nhiên trở nên an toàn; retry, undo và side effect bên ngoài đều cần hợp đồng riêng.

Các ví dụ trong bài được suy luận để giải thích thiết kế, chưa được chạy. Nếu cần ôn nền, đọc thêm [hàm](/vi/notes/go/functions/), [lỗi](/vi/notes/go/errors/) và [interface](/vi/notes/go/interfaces/).

## Khi nơi gọi biết quá nhiều

Trong bài toán của sách, một remote có **7 khe lập trình**. Mỗi khe gắn với một thiết bị trong nhà và có cặp nút **ON/OFF**; remote còn có một nút **undo chung** để đảo thao tác vừa thực hiện. API phải điều khiển được thiết bị đang có lẫn những thiết bị nhà cung cấp có thể bổ sung sau này.

Sơ đồ vendor cho thấy vì sao một giao diện kiểu `on()`/`off()` không đủ để mô tả mọi thiết bị. Đây là các API trong hình của sách:

| Lớp thiết bị | Các thao tác trong sơ đồ |
| --- | --- |
| `OutdoorLight`, `Light`, `ApplianceControl` | `on()`, `off()` |
| `CeilingLight` | `on()`, `off()`, `dim()` |
| `CeilingFan` | `high()`, `medium()`, `low()`, `off()`, `getSpeed()` |
| `GardenLight` | `setDuskTime()`, `setDawnTime()`, `manualOn()`, `manualOff()` |
| `TV` | `on()`, `off()`, `setInputChannel()`, `setVolume()` |
| `Stereo` | `on()`, `off()`, `setCd()`, `setDvd()`, `setRadio()`, `setVolume()` |
| `FaucetControl` | `openValve()`, `closeValve()` |
| `HotTub` | `circulate()`, `jetsOn()`, `jetsOff()`, `setTemperature()` |
| `GarageDoor` | `up()`, `down()`, `stop()`, `lightOn()`, `lightOff()` |
| `Sprinkler` | `waterOn()`, `waterOff()` |
| `Thermostat` | `setTemperature()` |
| `SecurityControl` | `arm()`, `disarm()` |

Một số lớp chỉ có bật/tắt, nhưng các lớp khác không có thao tác tương ứng hoặc cần nhiều bước. Vendor còn có thể thêm lớp mới với API khác.

Nếu remote gọi trực tiếp từng lớp vendor, nó phải biết khe nào đang gắn với loại thiết bị nào rồi rẽ nhánh theo từng API. Mỗi vendor mới lại buộc ta sửa remote, dù công việc của remote chỉ nên là kích hoạt yêu cầu đã được gán cho nút đó.

Thiết kế cần tách hai mối quan tâm: remote hiểu thao tác nút bấm, còn đối tượng được gán cho nút hiểu cách điều khiển thiết bị cụ thể. Một command đóng gói yêu cầu trên một receiver cụ thể; khi bấm nút, remote gọi command đó mà không phải biết command sẽ bật đèn hay mở cửa gara. Command chuyển lời gọi chung thành những thao tác đúng với API của receiver. Nhờ vậy, thêm vendor thường cần một command/cấu hình tương ứng, không cần thêm nhánh vendor vào remote. Lời gọi chung không làm cho ý nghĩa các API vendor trở nên giống nhau.

Tài liệu API mẫu trong sách nêu đây là lợi ích thiết kế dự kiến: giữ remote đơn giản khi có thêm vendor class, đồng thời giảm chi phí tạo sản phẩm và bảo trì lâu dài. Hãy hiểu đó là mục tiêu của cách tách trách nhiệm, không phải số liệu hiệu năng hay cam kết chi phí đã được đo.

Điều đó không có nghĩa mọi lời gọi hàm đều cần một command class. Nếu một hàm gọi dịch vụ ngay tại chỗ, không cần lưu, trì hoãn, xếp hàng hay thay thế hành động, một lời gọi trực tiếp thường dễ đọc hơn. Command hữu ích khi ta cần tách **ai yêu cầu** khỏi **ai thực hiện**, hoặc cần giữ yêu cầu để chạy ở thời điểm khác.

## Bữa tối giúp nhìn ra bốn vai trò

Trong ví dụ nhà hàng, khách chọn món và tạo một tờ **Order** ghi các món cần làm; hình minh họa một burger phô mai và một malt shake. Sơ đồ gọi `createOrder()` để tạo Order; nhân viên phục vụ nhận nó bằng `takeOrder()` rồi đặt lên quầy. Khi bếp có thể bắt đầu, nhân viên gọi `orderUp()` trên Order. Order chứa chỉ dẫn và gọi đầu bếp ngắn hạn bằng `makeBurger()` hoặc `makeShake()` tùy món. Đầu bếp biết cách chuẩn bị; nhân viên chỉ cần biết mọi Order đều có thể nhận `orderUp()`, không cần biết món sẽ được ai nấu hay nấu thế nào. Vì thế Order là command nằm giữa người yêu cầu và người thực hiện, chứ không chỉ là mảnh giấy nhân viên chuyển thẳng cho đầu bếp.

Có bốn vai trò:

| Vai trò | Trong ví dụ | Trong backend |
| --- | --- | --- |
| Client | Khách tạo Order | Handler giao diện/API tạo yêu cầu |
| Command | Order chứa danh sách món và biết gọi đầu bếp | Giá trị biểu diễn ý định và dữ liệu cần thiết |
| Invoker | Nhân viên giữ Order rồi gọi `orderUp()` | Queue, scheduler, nút hoặc worker gọi hành động |
| Receiver | Đầu bếp nhận `makeBurger()` hoặc `makeShake()` | Service sở hữu quy tắc và side effect |

Command không phải nơi để nhét toàn bộ nghiệp vụ vào một DTO. Client tạo dữ liệu yêu cầu; invoker quyết định lúc gọi; receiver/service thực hiện quy tắc. Cách phân vai này giúp ta đổi thời điểm hoặc nơi thực thi mà không buộc nguồn phát yêu cầu phải biết chi tiết nội bộ.

Ở mức lời gọi, `takeOrder()` tương ứng với việc invoker gắn command bằng `setCommand()`, còn `orderUp()` tương ứng với `execute()`. Các lời gọi `makeBurger()` và `makeShake()` là thao tác trên receiver; chúng không phải lời gọi mà người bấm nút phải biết.

## Lệnh được gọi ngay trong một tiến trình

Khi chỉ cần trì hoãn một lời gọi trong cùng tiến trình, có thể dùng interface nhỏ. Đây là hình dạng gần với Command trong sách:

~~~go
type Command interface {
    Execute(context.Context) error
}

type CommandFunc func(context.Context) error

func (f CommandFunc) Execute(ctx context.Context) error {
    return f(ctx)
}

type Invoker struct {
    command Command
}

func (i *Invoker) SetCommand(command Command) {
    i.command = command
}

func (i Invoker) Press(ctx context.Context) error {
    return i.command.Execute(ctx)
}

type Light interface {
    On()
}

type LightOnCommand struct {
    light Light
}

func (c LightOnCommand) Execute(context.Context) error {
    c.light.On()
    return nil
}
~~~

Đây là adaptation từ ví dụ `LightOnCommand` của sách: client tạo command cùng receiver `Light`, rồi gắn nó vào invoker bằng `SetCommand`. Khi bấm nút, `Press` chỉ gọi `Execute`; command mới là nơi gọi `On()` trên chiếc đèn cụ thể. Vì thế có thể thay lệnh bật đèn bằng lệnh mở cửa gara mà không đổi cách nút gọi. Sách minh họa một khe có thể nhận command khác nhau; command có thể được dùng rồi bỏ đi hoặc được giữ lại và gọi nhiều lần.

Invoker biết đúng một điều: nó có thể gọi Execute. Một command cụ thể giữ receiver hoặc closure cần thiết rồi chuyển lời gọi đến receiver. Với giao diện nút bấm, Invoker có thể là một nút; với lịch chạy, nó có thể là scheduler. Bài test trong sách tạo remote, đèn và `LightOnCommand`, gắn command vào remote rồi bấm nút; đầu ra là `Light is On`. Đó là kết quả của ví dụ Java trong sách, không phải kết quả chạy đoạn Go minh họa ở đây.

Định nghĩa chính thức ở cuối block gọi Command là một yêu cầu được đóng gói thành object để truyền các yêu cầu khác nhau cho object khác. Cùng cơ chế này có thể xếp hàng hoặc ghi log lời gọi và hỗ trợ undo. Đây là các khả năng của Command; chúng không tự đảm bảo queue bền vững hay undo đúng. Queue cần hợp đồng lưu trữ/giao nhận riêng, còn undo cần đủ trạng thái để khôi phục.

Sơ đồ lớp của sách đặt các trách nhiệm cạnh nhau: **Client** tạo ConcreteCommand cùng Receiver; **Invoker** giữ Command và gọi `execute()` khi cần; ConcreteCommand ghép các hành động với Receiver; Receiver biết cách thực hiện công việc. Sơ đồ đầy đủ có cả `execute()` và `undo()` trong giao diện Command vì chương sẽ thêm hoàn tác. Đoạn Go ở trên cố ý chỉ trình bày hợp đồng gọi lệnh tối thiểu; không phải mọi lệnh đều tự nhiên có thể undo.

Một command có thể gom nhiều lời gọi trên cùng receiver. Ví dụ `StereoOnWithCDCommand` trong sách gọi lần lượt `on()`, `setCD()` và `setVolume(11)`. `LightOffCommand` giữ receiver `Light` như `LightOnCommand` nhưng gọi `off()`. Remote vẫn gọi một `execute()`; trình tự riêng của dàn stereo nằm bên trong command cụ thể.

Ví dụ `RemoteLoader` mở rộng từ một nút lên bảy khe, mỗi khe có một command bật và một command tắt. Loader tạo thiết bị và command giữ đúng receiver, rồi gọi `setCommand(slot, on, off)`. Khi người dùng bấm, remote chỉ chọn command trong mảng tương ứng và gọi `execute()`; nó không cần biết lệnh thuộc vendor nào. Hình trong sách đặt tên các khe theo một cấu hình: đèn phòng khách, đèn bếp, quạt trần phòng khách, cửa gara, stereo, tất cả đèn và chế độ tiệc. Bài test cấu hình lại: khe 0 cho đèn phòng khách, 1 cho đèn bếp, 2 cho quạt trần và 3 cho stereo; các khe 4–6 chưa gắn thiết bị. Loader còn tạo command lên/xuống cửa gara nhưng không gắn chúng vào khe nào trong lần chạy này. Vì vậy, khe 3 là cửa gara ở hình minh họa nhưng là stereo trong bài test. Đây là các cấu hình có thể thay đổi, không phải loại thiết bị cố định theo số khe. `toString()` của remote in tên class command ở từng khe để ta kiểm tra cách gắn lệnh.

| Khe trong bài test | Command bật | Command tắt / kết quả |
| --- | --- | --- |
| 0 | Đèn phòng khách | `Living Room light is on`; `Living Room light is off` |
| 1 | Đèn bếp | `Kitchen light is on`; `Kitchen light is off` |
| 2 | Quạt trần ở mức cao | `Living Room ceiling fan is on high`; `Living Room ceiling fan is off` |
| 3 | Bật stereo, chọn CD, đặt âm lượng 11 | `Living Room stereo is on`; `Living Room stereo is set for CD input`; `Living Room stereo volume set to 11`; `Living Room stereo is off` |
| 4–6 | `NoCommand` | Không có thao tác trên thiết bị |

Đây là output của chương trình Java trong sách. Chi tiết như “âm lượng 11” thuộc ví dụ; điều cần giữ là một command có thể chuyển một lần bấm thành chuỗi thao tác trên receiver.

Trang 254 của sách dùng **lambda expression** để thay các lớp `LightOnCommand` và `LightOffCommand` chỉ làm một việc. Thay vì tạo object command cụ thể, `RemoteLoader` truyền trực tiếp hai lời gọi cho khe số 0: `() -> livingRoomLight.on()` và `() -> livingRoomLight.off()`. Lambda vẫn là một function object được gọi khi người dùng nhấn nút; nó không làm remote biết thêm về vendor hay thiết bị.

Rút gọn này chỉ hợp lệ khi `Command` có đúng **một phương thức trừu tượng** (`execute()`). Interface như vậy được Java gọi là functional interface. Khi chương thêm `undo()` thành phương thức trừu tượng thứ hai, một lambda không còn đủ để cung cấp cả thực thi lẫn hoàn tác. Đây là lý do `CommandFunc` trong Go chỉ minh họa cách bọc một hành động vào hợp đồng gọi lệnh tối thiểu; command cần giữ trạng thái undo nên dùng kiểu có tên, chẳng hạn `CeilingFanHighCommand`.

Trong ví dụ Java của sách, thay thêm các lớp lệnh như `HottubOnCommand` và `HottubOffCommand` bằng lambda làm tổng số lớp trong ứng dụng remote giảm từ 22 xuống 9. Đây là con số của ví dụ cụ thể, không phải mức giảm cố định cho mọi thiết kế; điểm chính là lambda hợp với command chỉ có một hành động và không cần lưu trạng thái riêng.

Function và closure còn giữ receiver trong bộ nhớ của tiến trình. Điều đó không biến chúng thành job có thể lưu bền vững hay khôi phục sau khi ứng dụng khởi động lại.

## NoCommand làm rỗng một khe cấu hình

Remote trong sách có bảy khe lệnh. Lúc đầu, một khe chưa gắn thiết bị. Nếu mỗi lần bấm phải kiểm tra nil, logic đó xuất hiện ở mọi nút. **NoCommand** là một command rỗng để khe chưa cấu hình vẫn có hành vi hợp lệ: gọi nó không làm gì.

Remote khởi tạo cả hai mảng lệnh bật/tắt với `NoCommand`, nên mỗi nút luôn gọi được một Command thay vì phải kiểm tra `nil`. Bản Go tối thiểu của command rỗng có thể viết như sau:

~~~go
type NoCommand struct{}

func (NoCommand) Execute(context.Context) error {
    return nil
}
~~~

`NoCommand` hợp lệ cho khe chưa được cấu hình; nó không phải cách xử lý dữ liệu job có `Type` không được worker hỗ trợ. Lỗi loại job lạ cần được báo ra hoặc đưa vào luồng xử lý lỗi, không được âm thầm biến thành no-op.

Đây là ứng dụng của **Null Object**. Nó hữu ích khi “không có hành động” là một lựa chọn hợp lệ và tránh được nhiều nhánh lặp lại. Nhưng không nên dùng command rỗng để che lỗi cấu hình nghiêm trọng. Một worker không biết xử lý loại job mới cần báo lỗi, đưa vào hàng chờ xử lý lỗi hoặc cảnh báo; âm thầm bỏ qua sẽ biến lỗi thành mất việc.

## Hành vi trong bộ nhớ khác dữ liệu của job

Command hướng đối tượng có thể giữ hàm, interface và receiver. Những thứ đó giúp gọi hành vi trong tiến trình, nhưng không thể được khôi phục an toàn chỉ từ JSON. Job bền vững nên là **dữ liệu thuần**: loại yêu cầu, phiên bản schema, ID ổn định và các giá trị cần thiết để receiver xử lý.

~~~go
type SendNoticeJob struct {
    JobID      string
    Version    int
    TenantID   string
    OrderID    string
    Recipient  string
    TemplateID string
}
~~~

Kiểu này chỉ chứa dữ liệu, không có phương thức thực hiện nghiệp vụ. Một worker giải mã job, kiểm tra phiên bản và gửi tới handler phù hợp:

~~~go
type SendNoticeHandler struct {
    sender NoticeSender
}

func (h SendNoticeHandler) Handle(
    ctx context.Context,
    job SendNoticeJob,
) error {
    return h.sender.Send(ctx, job.TenantID, job.Recipient, job.TemplateID, job.OrderID)
}
~~~

Ở đây handler và service thực hiện hành vi; struct job chỉ mô tả yêu cầu. Nếu schema thay đổi, field version giúp ta biết cần giải mã hoặc chuyển đổi theo quy tắc nào. Với payload được lưu lâu, cần quyết định cách tương thích khi field đổi tên, bị xóa hoặc mang nghĩa mới. Không nên nhầm “JSON marshal được” với “định dạng này sẽ tương thích mãi”.

## Dispatch phải xử lý loại và phiên bản không biết

Worker thường nhận một envelope có loại và phiên bản, rồi chọn handler. Mỗi loại job cần một lộ trình rõ: decode, validate, gọi handler, phân loại lỗi và xác nhận đã xử lý. Dữ liệu hỏng hoặc phiên bản không được hỗ trợ không nên bị ép sang một handler gần giống.

Giả sử worker mới đã xử lý SendNoticeJob version 2 nhưng queue còn job version 1. Có thể giữ decoder cho version 1 và chuyển nó sang kiểu nội bộ hiện tại; cũng có thể từ chối có kiểm soát và chuyển job sang dead-letter queue để điều tra. Lựa chọn phụ thuộc vào thời gian lưu job, chính sách nâng cấp và khả năng khôi phục. Dispatch có vẻ như chỉ là switch theo tên, nhưng quyết định này là một phần của hợp đồng lưu trữ.

## Undo cần nhớ trạng thái cần khôi phục

Một command có Undo nếu nó biết cách khôi phục trạng thái trước hành động. Ở trang 255, sách thêm `undo()` vào interface `Command`. Với đèn hai trạng thái, `LightOnCommand.undo()` gọi `light.off()`, còn `LightOffCommand.undo()` gọi `light.on()`. Cách đảo ngược này đúng với ví dụ khi lệnh bật/tắt thực sự là cặp trạng thái đối nhau.

Remote cần nhớ command nào vừa chạy. Ở trang 257, `RemoteControlWithUndo` thêm một field `undoCommand`, ban đầu trỏ tới `NoCommand`. Sau khi nút ON hoặc OFF gọi `execute()`, handler gán chính command đó vào `undoCommand`. Nút Undo gọi `undo()` trên command đang lưu. Vì cả ON lẫn OFF đều thay field này, remote chỉ hoàn tác **lần bấm cuối cùng**; đây chưa phải lịch sử nhiều bước. Nếu chưa có lệnh nào, `NoCommand.undo()` không làm gì.

Bài kiểm tra ở trang 258 cho thấy thứ tự đó. Bật rồi tắt đèn làm `LightOffCommand` trở thành command cần hoàn tác; nhấn Undo gọi hành động bật lại. Sau đó tắt rồi bật đèn làm `LightOnCommand` trở thành command cuối; Undo tắt đèn lại. Lệnh được lưu không phải một nhãn “đảo ngược” chung chung: mỗi command tự biết cách khôi phục hành động của nó.

Đèn chỉ có hai trạng thái nên có thể gọi hành động đối nghịch. Quạt trần trong các trang 259–260 có nhiều trạng thái: `HIGH = 3`, `MEDIUM = 2`, `LOW = 1`, `OFF = 0`; receiver còn cung cấp `getSpeed()` để đọc mức hiện tại. Trước khi command đổi tốc độ, nó phải lưu mức cũ. Ví dụ `CeilingFanHighCommand.execute()` đọc `getSpeed()` vào `prevSpeed` rồi mới gọi `high()`. `undo()` chọn `high()`, `medium()`, `low()` hoặc `off()` theo giá trị đã lưu. Như vậy undo khôi phục **giá trị trước**, thay vì đoán một thao tác ngược.

Bài test ở trang 261 gắn command medium vào slot 0 và command high vào slot 1; cả hai nút OFF gọi command tắt quạt. Bật quạt ở mức medium, tắt rồi undo phải trở lại medium. Tiếp đó chuyển lên high rồi undo cũng phải trở lại medium. Trang 262 xác nhận lần lượt các dòng `Living Room ceiling fan is on medium`, `... is off`, rồi `... is on medium`; lần undo thứ hai khôi phục medium sau khi quạt vừa lên high. Bảng remote cũng cho thấy lệnh undo đang giữ là `CeilingFanOffCommand` trước lần undo đầu và `CeilingFanHighCommand` trước lần sau. Đây là khôi phục đúng khi snapshot vẫn là trạng thái cần trả về. Nếu một người hoặc tiến trình khác đổi quạt xen giữa, `prevSpeed` cũ có thể ghi đè thay đổi mới; backend cần version, quyền sở hữu hoặc quy tắc xung đột thay vì giả định snapshot luôn còn hiệu lực.

Khi chỉ cần một lần undo, invoker có thể giữ command gần nhất. Để hoàn tác nhiều thao tác, ta giữ một stack theo thứ tự thực thi rồi lấy thao tác mới nhất ra trước; dữ liệu cần khôi phục phải đi cùng entry. Stack không giải quyết nhánh lịch sử hoặc xung đột nếu trạng thái đã bị người khác thay đổi.

Undo trong ứng dụng backend thường là hành động bù trừ, không phải quay ngược thời gian. Gửi email không thể bị thu hồi khỏi hộp thư người nhận. Hoàn tiền là một giao dịch mới, có ID và kiểm soát riêng; nó không xóa lịch sử lần thu tiền. Ta nên gọi đó là **compensation** khi hành động mới khắc phục hậu quả của hành động trước nhưng không xóa được side effect đã xảy ra.

## Macro chạy nhiều lệnh và có thể dừng giữa chừng

MacroCommand gom nhiều command để invoker gọi như một hành động. Trong ví dụ **Party Mode** (trang 263–265), một nút bật đèn, stereo, TV và hot tub; nút tắt gọi các command tắt tương ứng. `partyOn` chứa `LightOnCommand`, `StereoOnCommand`, `TVOnCommand`, `HottubOnCommand` theo đúng thứ tự này; `partyOff` chứa các command tắt. Loader bọc mỗi mảng trong một `MacroCommand` rồi gắn cặp đó vào slot 0. Khi chạy, `execute()` duyệt mảng từ đầu đến cuối. Một lần bấm nút vì thế điều khiển nhiều receiver mà remote không cần thêm một nhánh riêng cho từng thiết bị.

Đáp án ở trang 274 tạo `LightOffCommand`, `StereoOffCommand`, `TVOffCommand` và `HottubOffCommand`, mỗi command được nối với receiver tương ứng. Vì vậy nút tắt là một macro riêng có thứ tự đã định; nó không tự động đảo ngược macro bật.

Đây là output Java in trong sách, không phải output của ví dụ Go:

| Macro | Output theo đúng thứ tự |
| --- | --- |
| ON | `Light is on` → `Living Room stereo is on` → `Living Room TV is on` → `Living Room TV channel is set for DVD` → `Hottub is heating to a steaming 104 degrees` → `Hottub is bubbling!` |
| OFF | `Light is off` → `Living Room stereo is off` → `Living Room TV is off` → `Hottub is cooling to 98 degrees` |

Bài tập kế tiếp hỏi cách thêm `undo()` cho macro và cung cấp lời giải ở phần sau; với nhiều lệnh, ta hoàn tác theo thứ tự ngược để lệnh chạy sau được khôi phục trước. Phần hỏi đáp cũng so sánh một lớp `PartyModeCommand` viết riêng với `MacroCommand`: gom các command có sẵn thường linh hoạt hơn và cần ít mã hơn.

Phần hỏi đáp còn nhắc rằng không phải command nào cũng cần một receiver riêng. Một command đơn giản có thể tự thực hiện phần lớn công việc; ta chỉ tách receiver khi ranh giới đó giúp trách nhiệm rõ hơn hoặc cho phép dùng lại hành vi. Trong backend Go, cần phân biệt sự linh hoạt này của pattern với DTO của job: DTO giữ dữ liệu yêu cầu, còn service/usecase giữ quy tắc nghiệp vụ.

Dù vậy, nhiều thao tác không tự biến thành một transaction. Nếu bật đèn và stereo thành công nhưng TV lỗi, hệ thống đang ở trạng thái dở dang. Ta phải quyết định: dừng tại lỗi đầu tiên, thử tiếp bước độc lập, ghi từng bước để tiếp tục, hoặc chạy các hành động bù. Mỗi lựa chọn có hệ quả khác nhau; không nên trả về “macro thất bại” mà bỏ mất thông tin bước nào đã thành công. Chỉ khi tất cả receiver cùng tham gia một transaction có hợp đồng rollback phù hợp thì ta mới có thể hứa “tất cả hoặc không có gì”; nhiều dịch vụ và thiết bị bên ngoài không chia sẻ transaction đó.

## Queue và worker kéo dài thời điểm thực thi

Invoker không cần gọi command ngay. Nó có thể đưa job vào queue để một worker xử lý sau. Lúc đó người gửi chỉ xác nhận yêu cầu đã được nhận theo hợp đồng của API; điều đó chưa chắc có nghĩa email đã đến nơi.

Sơ đồ ở trang 267 đưa ý tưởng này về một job queue: phía gửi đặt các command vào queue; một nhóm thread lấy từng command, gọi `execute()`, bỏ command đã chạy rồi quay lại lấy lệnh tiếp theo. Command có thể được tạo ở một thread nhưng được thread khác gọi; queue không cần biết phép tính bên trong, miễn object tuân theo giao diện Command. Nhờ số thread hữu hạn, hệ thống có thể giới hạn số tác vụ chạy đồng thời. Sách nêu scheduler, thread pool và job queue như các nơi có thể dùng cùng cách đóng gói này. Nếu command giữ receiver hoặc trạng thái có thể thay đổi, ứng dụng phải tự xác định quyền sở hữu và bảo vệ truy cập đồng thời; pattern không tự tạo thread-safety. Đây là mô hình command object trong chương; nó chưa tự nói rằng hàng đợi bền vững sau restart hay có retry/ack.

Trong backend, worker thường đọc job, gọi handler, rồi xác nhận message theo hợp đồng của queue. Worker có thể chạy trên goroutine riêng hoặc trong một pool giới hạn; nhờ vậy request ban đầu không phải chờ toàn bộ công việc. Nếu handler lỗi tạm thời, queue có thể giao lại. Nếu worker chết sau side effect nhưng trước khi xác nhận, queue có thể giao lại dù công việc đã xảy ra. Đây là một cửa sổ lỗi quan trọng: hàng đợi và email provider không cùng nằm trong một transaction.

Queue, retry và dead-letter queue là các cơ chế có cấu hình cụ thể. Không phải hệ thống nào cũng giao ít nhất một lần hoặc dùng cùng một hạn chế visibility. Amazon SQS standard queues bảo đảm giao ít nhất một lần, nên message có thể bị giao trùng; chúng cũng có thể đến sai thứ tự. Nếu thứ tự công việc quan trọng, ta phải dựa vào một hợp đồng ordering phù hợp hoặc tự kiểm tra sequence. Chọn Command chỉ đóng gói yêu cầu thực thi, không tạo bảo đảm về thứ tự end-to-end hay về mọi queue.

## Job bền vững cần định danh ổn định

Nếu worker có thể thấy cùng một yêu cầu hơn một lần, job cần một identity ổn định cho **một ý định nghiệp vụ**. Không tạo ID mới mỗi lần retry. Worker hoặc dịch vụ đích dùng ID đó để nhận ra việc đã làm, nếu hệ thống hỗ trợ deduplication hoặc idempotency key.

~~~go
type JobEnvelope struct {
    ID        string
    Type      string
    Version   int
    CreatedAt time.Time
    Payload   json.RawMessage
}
~~~

Envelope chứa metadata phục vụ định tuyến và phiên bản; Payload chứa dữ liệu riêng của loại job. Một ID job ổn định không tự bảo đảm side effect chỉ xảy ra một lần. Bộ nhận phải lưu dấu hiệu đã xử lý trong phạm vi thích hợp; với dịch vụ ngoài, cần xem họ có hỗ trợ idempotency key hay tra cứu trạng thái để đối soát hay không.

Nếu gửi email thành công rồi tiến trình chết trước khi lưu dấu đã xử lý, lần giao lại có thể gửi email lần nữa. Nếu lưu dấu trước khi gửi, tiến trình có thể chết giữa hai thao tác và email không bao giờ được gửi. Không có thứ tự đơn giản nào biến hai hệ thống độc lập thành một transaction nguyên tử. Outbox, idempotency phía provider, khóa duy nhất và đối soát giải quyết các phần khác nhau của bài toán; chúng không tạo bảo đảm “exactly once” phổ quát.

## Retry là chính sách, không phải vòng lặp vô hạn

Retry hữu ích khi lỗi có khả năng tạm thời, chẳng hạn timeout hoặc giới hạn tốc độ. Nó gây hại khi lặp lại một thao tác không an toàn, làm tăng tải lên dịch vụ đang gặp sự cố, hoặc chạy mãi trên dữ liệu độc hại. Worker cần giới hạn số lần thử, thời gian chờ tăng dần, jitter khi phù hợp, phân loại lỗi có thể retry và đường xử lý cuối cùng.

RFC 9110 giải thích tính idempotent theo hiệu ứng dự kiến của request. Điều đó giúp hiểu vì sao có thể lặp lại một số thao tác theo semantics của giao thức; nó không tự làm cho mọi lời gọi thanh toán, gửi thư hay tạo đơn trở nên an toàn. Với POST hoặc side effect tùy biến, retry chỉ phù hợp khi API cung cấp hợp đồng idempotency hoặc ta biết lần thử trước chưa được áp dụng.

Retry identity phải bám theo ý định, không bám theo lần chạy. Nếu cùng một yêu cầu được giao lại, cùng key nhận diện giúp handler phát hiện lặp. Nếu người dùng tạo yêu cầu mới với cùng nội dung, việc có dùng lại key hay không là quyết định nghiệp vụ. Dedupe quá rộng có thể bỏ mất hành động hợp lệ; dedupe quá hẹp không ngăn được bản sao.

## Context điều khiển lần chạy, không phải payload

Context mang deadline, hủy và metadata gắn với lần thực thi hiện tại. Worker truyền context vào handler để truy vấn database hoặc gọi service có thể dừng khi deadline hết. Nhưng không lưu context trong job: nó gắn với goroutine/request cụ thể, không phải dữ liệu cần khôi phục sau restart.

Hủy context cũng không chứng minh side effect bên ngoài chưa xảy ra. Client có thể timeout sau khi server đã ghi dữ liệu nhưng trước khi response về. Khi kết quả chưa rõ, cần tra cứu bằng ID nghiệp vụ hoặc idempotency key rồi mới quyết định thử lại. Cancel là tín hiệu dừng công việc có thể dừng, không phải rollback xuyên dịch vụ.

## Ghi log và phát lại có thể lặp side effect

Trang 268 thêm `store()` và `load()` vào Command để lưu và nạp lịch sử lời gọi. Sách gợi ý Java serialization có thể hỗ trợ hai phương thức này, đồng thời nhắc rằng các caveat thông thường của serialization để lưu trữ vẫn còn nguyên. Trong ví dụ, mỗi command được ghi xuống đĩa; sau crash, ứng dụng nạp các command rồi gọi lại `execute()` theo thứ tự. Đây là replay **yêu cầu thực thi**, không phải cam kết rằng mọi side effect sẽ chạy an toàn lần thứ hai. Đây là cơ chế Java trong sách; với job Go, ta lưu payload dữ liệu có schema/ID rồi dispatch tới handler, không serialize function và receiver tùy ý.

Với cấu trúc dữ liệu lớn như spreadsheet, ghi lại toàn bộ dữ liệu sau mỗi thay đổi có thể tốn kém. Một cách khác là lưu checkpoint của dữ liệu rồi ghi các thao tác phát sinh kể từ checkpoint. Khi lỗi, nạp checkpoint và áp dụng các thao tác theo đúng thứ tự để khôi phục trạng thái. Sách lưu ý ứng dụng nâng cao có thể cần nhóm các thao tác theo transaction để chúng hoàn tất cùng nhau hoặc không thao tác nào được xem là hoàn tất. Thêm `store()`/`load()` tự nó không làm các bước trở nên nguyên tử.

Command log có thể ghi lại những yêu cầu đã thực hiện để điều tra hoặc phục hồi. Khi replay, một lệnh chỉ an toàn nếu handler có semantics phù hợp: có thể tính lại thuần túy, ghi kết quả có version, hoặc nhận ra ID đã xử lý. Phát lại lệnh gửi email mà không có dedupe có thể gửi thư lần nữa.

Checkpoint giúp giới hạn lượng lịch sử cần phát lại, nhưng phải biết checkpoint bao phủ trạng thái nào và log đã commit đến đâu. Nếu command ghi vào database rồi log bị ghi trước hoặc ngược lại, crash có thể tạo khe hở. Transactional outbox là một cách để ghi thay đổi nghiệp vụ và sự kiện cần phát trong cùng transaction database; publisher vẫn có thể gửi lặp nên consumer cần xử lý điều đó.

Command log không tự biến thành event sourcing. Event mô tả một sự kiện đã xảy ra; command mô tả điều đang được yêu cầu. Sự phân biệt này quan trọng: một command bị từ chối không phải sự kiện thành công, còn replay một event thường tái dựng trạng thái theo hợp đồng khác với chạy lại side effect.

## Command và Observer có thể cùng xuất hiện

Ví dụ Swing ở trang 269–270 cho thấy một object có thể đồng thời mang hai vai. `JButton` phát sự kiện; `AngelListener` và `DevilListener` nhận sự kiện đó như Observer, rồi chạy hành động của mình như ConcreteCommand. `ActionListener` là interface Command trong ví dụ này, với `actionPerformed()` tương ứng vai trò gọi `execute()`.

Lời giải phân vai cụ thể: `SwingObserverExample` là Client vì nó tạo button và gắn listener; `JButton` là Invoker vì sự kiện click gọi `actionPerformed()`; `ActionListener` là Command; `AngelListener` và `DevilListener` là ConcreteCommand; còn `System` là Receiver trong ví dụ giản lược vì lệnh in thông điệp. Một giao diện Swing thật thường tác động lên component khác thay vì chỉ in ra console. Khi bấm nút, output Java trong sách là `Come on, do it!` rồi `Don't do it, you might regret it!`. Điều cần rút ra không phải “Observer và Command giống nhau”: Observer mô tả việc nhận thông báo; Command mô tả hành động được đóng gói để invoker gọi.

Trong ứng dụng Go, một HTTP handler có thể nhận request, tạo job, rồi gửi qua queue. Handler/API đóng vai trò client; queue hoặc scheduler là invoker; job là dữ liệu command; service là receiver. Tùy kiến trúc, thành phần có thể mang nhiều vai trò, nhưng gọi tên từng vai giúp ta nhìn ra nơi chứa dữ liệu, nơi quyết định thời điểm và nơi sở hữu quy tắc.

## Theo dõi một job gửi thông báo

Giả sử người dùng xác nhận một đơn hàng và hệ thống cần gửi email xác nhận. API kiểm tra quyền và tính hợp lệ, rồi ghi đơn hàng cùng một job có ID **notice-7842**. Worker đọc job và gọi SendNoticeHandler; handler dựng nội dung và gửi đến provider với idempotency key tương ứng nếu provider hỗ trợ.

| Thời điểm | Điều xảy ra | Điều ta biết |
| --- | --- | --- |
| 1 | API ghi đơn hàng và job trong một transaction outbox | Đơn hàng và ý định phát thông báo cùng được lưu |
| 2 | Publisher gửi job vào queue | Queue có thể nhận message một lần hoặc nhiều lần tùy semantics |
| 3 | Worker gọi provider; provider trả thành công | Email có thể đã được chấp nhận để gửi |
| 4 | Worker chết trước khi ack queue | Queue có thể giao lại; thành công trước đó chưa chắc worker kịp ghi nhận |
| 5 | Worker xử lý lại cùng ID | Dedupe phía provider hoặc dấu xử lý có thể ngăn gửi lặp; nếu không, email có thể trùng |

Nếu provider hỗ trợ idempotency key và giữ key trong thời gian đủ dài, cùng ID có thể giúp provider trả lại kết quả của lần trước thay vì tạo lần gửi thứ hai. Nếu không có hỗ trợ đó, ta cần lựa chọn chấp nhận khả năng trùng, tra cứu trạng thái hoặc thiết kế bước đối soát. Cùng một job ID là điều kiện hữu ích, không phải bằng chứng rằng side effect exactly once.

Nếu thay điều kiện và email được gửi đồng bộ ngay trong request, timeout vẫn có thể xảy ra sau khi provider nhận yêu cầu. Việc bỏ queue không loại bỏ tính mơ hồ; nó chỉ đổi nơi giữ retry và cách báo kết quả cho người dùng.

## Tự kiểm tra bằng tình huống mới

Một API thanh toán timeout sau khi gửi yêu cầu đến nhà cung cấp. Trước khi retry, ta cần biết provider đã nhận giao dịch chưa, request có idempotency key ổn định không, và key còn nằm trong thời hạn dedupe không. Nếu chưa biết kết quả, tra cứu bằng mã giao dịch hoặc gửi lại cùng key theo hợp đồng của provider. Chỉ tăng số lần retry không làm thao tác an toàn hơn.

Với macro khóa cửa, tắt đèn, giảm nhiệt độ mà bước thứ ba thất bại, ta cần lưu trạng thái từng bước và quyết định chạy bù, tiếp tục lại hoặc yêu cầu can thiệp. Gọi Undo cho hai bước đầu chỉ hợp lệ nếu còn biết trạng thái trước và không có thay đổi xen giữa. Các hành động vật lý hoặc bên ngoài có thể cần quy trình khắc phục thay vì rollback.

## Giới hạn của chương và điều cần giữ lại

Chương 6 xây dựng Command qua điều khiển từ xa, Order của nhà hàng, nhiều khe lệnh, Null Object, undo, macro command, queue, ghi log, phát lại, Swing và phần toolbox/crossword. Phần **Design Toolbox** ở trang 271 gom lại những điểm cần nhớ:

- Command tách object đưa ra yêu cầu khỏi object biết cách thực hiện; command đứng giữa và gắn receiver với một hoặc nhiều hành động.
- Invoker gọi `execute()` và có thể được gắn các command khác nhau ngay lúc chạy.
- Undo cần `undo()` cùng dữ liệu đủ để khôi phục trạng thái trước lệnh; MacroCommand có thể ghép nhiều command và hỗ trợ undo.
- Không phải command nào cũng phải ủy quyền cho một receiver riêng. Sách ghi nhận các “smart command” đôi khi tự thực hiện yêu cầu.
- Command cũng có thể là nền tảng cho logging và hệ thống transactional, nhưng pattern tự nó không cung cấp tính bền vững hay tính nguyên tử.

Bài giữ các mạch đó nhưng chuyển trọng tâm backend sang ranh giới giữa dữ liệu job và hành vi của handler.

Các bài tập thân chương cũng được đưa vào mạch giải thích. `GarageDoorOpenCommand` giữ `GarageDoor` làm receiver rồi gọi `up()`. Trong Java test, remote bật đèn trước nên output là `Light is on`, sau đó command mở cửa in `Garage Door is Open`; remote chỉ gọi Command chung. Đáp án Party Mode ở trang 274 tạo các lệnh tắt cho light, stereo, TV và hot tub. Lời giải `MacroCommand.undo()` duyệt mảng từ cuối về đầu rồi gọi `undo()` từng lệnh, để khôi phục theo thứ tự ngược với lúc thực thi.

Lời giải ghép vai Swing được giải thích ở trên. Crossword cuối chương không thêm cơ chế mới; nó kiểm tra lại từ vựng như `request`, `vendor classes`, `Client`, `Command`, `Invoker`, `Receiver`, `execute`, `decoupled` và `undo`. Phần diner nhắc lại Customer → Client, Order → Command, Waitress → Invoker, Cook → Receiver; `takeOrder()` gần với việc gắn command, còn `orderUp()` là lúc invoker gọi yêu cầu.

Các cơ chế Java như lambda, serialization và Swing được giữ trong đúng bối cảnh của sách; Go không có cùng mô hình interface/lambda. Bài không coi việc marshal thành JSON là cách lưu một closure, không hứa queue giao đúng một lần, và không dùng Undo như lời hứa đảo ngược side effect ngoài hệ thống.

Điều quan trọng là giữ ba câu hỏi riêng: **ai tạo ý định**, **ai quyết định lúc thực hiện**, và **thành phần nào sở hữu quy tắc cùng side effect**. Khi command được lưu hoặc giao lại, ta còn phải trả lời thêm: **định danh nào giữ nguyên qua retry, và hệ thống xác định một yêu cầu đã xảy ra bằng cách nào?**
## Nguồn đọc và tài liệu đối chiếu

Phần Command, remote control, Order của nhà hàng, undo, macro, queue, logging, replay, Swing, toolbox và crossword được diễn giải từ *Head First Design Patterns*, ấn bản 2, chương 6, “The Command Pattern: Encapsulating Invocation”, PDF trang 229–274. Các ví dụ Java được chuyển thành câu hỏi thiết kế cho Go, không coi cú pháp hoặc cơ chế Java là đặc tính của Go.

Các điểm về retry và giao thức được đối chiếu với [RFC 9110, mục 9.2.2 về tính idempotent](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.2). Ranh giới của context được đối chiếu với [tài liệu package context của Go](https://pkg.go.dev/context@go1.27.4). Payload và giới hạn encode được đối chiếu với [encoding/json.Marshal](https://pkg.go.dev/encoding/json@go1.27.4#Marshal). Ví dụ về giao lại message chỉ mô tả đúng phạm vi của [Amazon SQS standard queues](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/standard-queues.html) và [visibility timeout của SQS](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html); không suy rộng bảo đảm đó cho mọi queue. Mẫu outbox và cảnh báo message trùng được đối chiếu thêm với [AWS Prescriptive Guidance về transactional outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html). Các liên kết được kiểm tra lại ngày 27/11/2026; tài liệu package Go đang ở phiên bản go1.27.4.

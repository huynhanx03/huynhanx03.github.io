---
title: "State pattern và chuyển trạng thái trong service Go"
category: "Go"
tags: ["golang", "state-pattern", "state-machine", "backend-design"]
description: "Dùng bảng chuyển trạng thái để đặt guard đúng chỗ, giữ model thuần dữ liệu và tách quyết định nghiệp vụ khỏi tác dụng phụ, lưu trữ và retry."
updated: 2026-11-27
translationKey: "go/state-pattern-and-service-transitions"
---

Một đơn hàng đang `pending`. Trong lúc đó, hệ thống nhận yêu cầu xác nhận thanh toán và yêu cầu hủy. Cả hai thao tác đều có vẻ hợp lệ nếu nhìn riêng: đơn chưa thanh toán thì có thể thanh toán, đơn chưa giao thì có thể hủy. Nhưng nếu chúng cùng đọc một trạng thái cũ rồi cùng ghi kết quả, ta có thể vừa đánh dấu đơn `paid` vừa đánh dấu nó `canceled`.

Vấn đề này có hai lớp. Trước hết, trạng thái hiện tại quyết định hành động nào hợp lệ và trạng thái kế tiếp là gì. Sau đó, hệ thống phải lưu thay đổi và xử lý những việc bên ngoài như thông báo, hoàn tiền hoặc gọi cổng thanh toán. **State pattern** giúp tổ chức hành vi thay đổi theo trạng thái; nó không tự làm database update, gửi email và thanh toán thành một thao tác nguyên tử.

Chương 10 của *Head First Design Patterns* dùng máy bán kẹo để giải thích từ state machine dạng `if/else` đến các state object. Bài này giữ mạch đó, rồi chuyển sang `OrderService` trong Go: lập bảng chuyển trạng thái, kiểm tra guard, ghi rõ event, và theo một cuộc đua giữa thanh toán với hủy đơn. Bạn nên biết [function](/vi/notes/go/functions/), [xử lý lỗi](/vi/notes/go/errors/) và [interface](/vi/notes/go/interfaces/). Ví dụ là phần minh họa được suy luận, chưa chạy.

## Trạng thái là điều hệ thống đang ở, command là điều caller muốn làm

Ta cần phân biệt ba thứ thường bị gộp chung:

| Khái niệm | Ví dụ | Câu hỏi nó trả lời |
| --- | --- | --- |
| Trạng thái (*state*) | `pending`, `paid`, `canceled` | Đối tượng đang ở tình trạng nào? |
| Command/action | `ConfirmPayment`, `Cancel` | Caller muốn thực hiện điều gì? |
| Transition | `pending + ConfirmPayment → paid` | Hành động này đổi trạng thái ra sao? |

Trạng thái mô tả dữ liệu hiện tại; command diễn tả yêu cầu. Cùng một command có thể hợp lệ ở trạng thái này nhưng bị từ chối ở trạng thái khác. Chẳng hạn, `Cancel` có thể hợp lệ khi đơn còn `pending`, nhưng không thể tự biến một đơn `paid` thành `canceled`; trường hợp sau thường cần một quy trình hoàn tiền riêng.

Trong sơ đồ state machine của sách, hình tròn biểu diễn state, mũi tên biểu diễn transition, và nhãn trên mũi tên cho biết action làm máy chuyển state. Máy còn phải nhớ số lượng gumball, vì sau khi bán viên cuối cùng, kết quả kế tiếp là `SoldOut`, không phải `NoQuarter`. Action cũng có thể không làm đổi state: bấm `ejectQuarter` khi chưa có quarter thì máy báo không có tiền để trả.

Một transition vì vậy thường có bốn phần: state hiện tại, command, điều kiện bổ sung (*guard*), và kết quả gồm state tiếp theo cùng hiệu ứng cần phát sinh. Khi chỉ lưu một enum rồi sửa nó ở nhiều method, quan hệ này dễ bị phân tán.

## Máy bán kẹo: biến sơ đồ trạng thái thành hành vi cụ thể

Sách bắt đầu bằng yêu cầu từ hãng Mighty Gumball: máy sẽ có bộ điều khiển, kết nối mạng, theo dõi lượng kẹo và đo mức hài lòng của khách. Trước khi thêm tính năng giám sát, ta cần mô tả chính xác máy phản ứng thế nào với ba thao tác bên ngoài: nhét quarter, lấy quarter lại và quay cần. Sơ đồ dùng bốn state: `NoQuarter`, `HasQuarter`, `Sold` và `SoldOut`; biến `count` vẫn theo dõi tồn kho riêng.

| State hiện tại | Thao tác | Hành vi và state tiếp theo |
| --- | --- | --- |
| `NoQuarter` | `insertQuarter` | Nhận quarter, chuyển sang `HasQuarter`. |
| `NoQuarter` | `ejectQuarter` | Báo chưa có quarter để trả; giữ nguyên state. |
| `NoQuarter` | `turnCrank` | Báo cần nhét quarter trước; giữ nguyên state. |
| `HasQuarter` | `insertQuarter` | Từ chối quarter thứ hai; giữ nguyên state. |
| `HasQuarter` | `ejectQuarter` | Trả quarter, chuyển về `NoQuarter`. |
| `HasQuarter` | `turnCrank` | Chuyển tạm sang `Sold`, rồi gọi bước nội bộ `dispense`. |
| `Sold` | `dispense` nội bộ | Giảm `count`; còn kẹo thì về `NoQuarter`, hết kẹo thì sang `SoldOut`. |
| `Sold` | Thao tác của khách | Không nhận thêm tiền, không hoàn tiền sau khi quay cần, không bán thêm viên thứ hai. |
| `SoldOut` | `insertQuarter`, `ejectQuarter` hoặc `turnCrank` | Báo máy hết kẹo hoặc không có quarter; vẫn ở `SoldOut`. |

`Sold` là bước trung gian trong một lần bán: `turnCrank` chỉ gọi `dispense` sau khi chấp nhận thao tác ở `HasQuarter`. Bởi vậy, `dispense` là hành động nội bộ của máy chứ không phải nút mà khách có thể gọi độc lập. Khi `dispense` giảm viên cuối cùng, điều kiện `count == 0` chọn `SoldOut`; nếu còn viên, máy trở lại `NoQuarter`. Khởi tạo cũng dựa trên tồn kho: số lượng dương bắt đầu ở `NoQuarter`, còn số lượng bằng không bắt đầu ở `SoldOut`.

Bản đầu cài bốn state thành các hằng số số nguyên và để mỗi method chứa một chuỗi nhánh kiểm tra state. `insertQuarter`, `ejectQuarter`, `turnCrank` và `dispense` vì thế phải cùng biết nhiều quy tắc. Một yêu cầu như `insertQuarter` khi máy `Sold` cần được từ chối, nhưng `ejectQuarter` trong `HasQuarter` phải chuyển về `NoQuarter`. Nếu thêm state mà quên cập nhật một method, máy có thể xử lý cùng state không nhất quán.

Test drive trên trang 388 khởi tạo máy có năm viên, rồi đi qua bán thành công, trả quarter, quay cần khi chưa trả tiền, quay hai lần, nhét hai quarter và bán hết kho. Output ở trang 389 cho thấy tồn kho sau từng nhóm thao tác:

| Nhóm thao tác | Kết quả trong output | Tồn kho sau nhóm |
| --- | --- | --- |
| Bán một viên thành công | Máy quay về `NoQuarter`; còn có thể bắt đầu giao dịch mới. | `5 → 4` |
| Nhét rồi trả quarter; sau đó quay cần khi không có quarter | Quarter được trả, lệnh quay bị từ chối; không có viên nào được nhả. | Vẫn là `4` |
| Bán hai viên liên tiếp; thử quay thêm lần nữa mà không trả tiền | Hai lượt bán hợp lệ giảm kho; lượt quay thứ ba bị từ chối vì chưa có quarter. | `4 → 2` |
| Nhét quarter, thử nhét quarter thứ hai, bán một viên, rồi nhét quarter mới để bán viên cuối | Quarter thứ hai bị từ chối; mỗi lần quay hợp lệ bán một viên; sau viên cuối, máy từ chối cả việc nhận quarter lẫn quay cần. | `2 → 1 → 0`, `SoldOut` |

Các snapshot cho thấy output và state nhất quán với nhau: thao tác bị từ chối không làm giảm `count`, còn lượt bán cuối chuyển máy sang `SoldOut`. Đây là kiểm tra hành vi của ví dụ đơn luồng trong sách; nó không nói gì về an toàn khi nhiều request cùng lúc.

## Bảng transition biến quy tắc thành thứ có thể đọc và rà

Trước khi viết code, ta ghi các trường hợp quan trọng thành bảng. Trong ví dụ, `PaymentConfirmed` chỉ được gửi vào use-case sau khi thành phần thanh toán xác nhận đã thu tiền; service này không tự gọi cổng thanh toán.

| State hiện tại | Command | Guard | State tiếp theo | Kết quả |
| --- | --- | --- | --- | --- |
| `pending` | `PaymentConfirmed` | Provider xác nhận capture hợp lệ | `paid` | Tạo `StatusChanged` (`pending → paid`) |
| `pending` | `Cancel` | Chính sách cho phép hủy ở snapshot này | `canceled` | Tạo `StatusChanged` (`pending → canceled`) |
| `paid` | `Cancel` | Không áp dụng | Không đổi | Từ chối; refund là quy trình khác |
| `canceled` | `PaymentConfirmed` | Không áp dụng | Không đổi | Từ chối hoặc chuyển sang reconciliation theo chính sách |
| State không nhận biết | Bất kỳ | Trạng thái dữ liệu không hợp lệ | Không đổi | Trả lỗi để sửa dữ liệu hoặc điều tra |

Bảng này buộc ta nói rõ guard. Nếu hệ thống cho phép hủy trong lúc đang gọi payment provider, `pending` có thể chưa đủ chi tiết: cần thêm state như `payment_processing`, hoặc định nghĩa cách xử lý khi provider xác nhận muộn. Không nên dùng một giá trị `paid` để ngụ ý cả “đã yêu cầu thanh toán” lẫn “provider đã thu tiền”.

Code minh họa rút gọn bên dưới giả định `pending` là trạng thái nội bộ vẫn cho phép hủy; nó không khẳng định rằng service có thể biết chắc provider chưa capture chỉ từ enum này. Trong hệ thống thật, cần lưu riêng tiến trình thanh toán hoặc yêu cầu hủy có kiểm tra với provider theo một giao thức rõ ràng. Nếu provider đã capture nhưng callback chưa tới, ghi `canceled` không thể hoàn tác giao dịch đó; phải reconcile hoặc hoàn tiền.

Guard là điều kiện để transition xảy ra, không phải lời giải cho tính đồng thời. Kiểm tra “chưa có capture” trong bộ nhớ có thể đã cũ ngay khi code gọi database hoặc payment provider. Ta sẽ tách hai vấn đề đó ở phần lưu trạng thái.

## Cách sách bắt đầu: một biến state và các nhánh điều kiện

Máy bán kẹo ban đầu giữ state bằng các hằng số số nguyên như `SOLD_OUT`, `NO_QUARTER`, `HAS_QUARTER`, `SOLD`. Mỗi action — nhét quarter, lấy lại quarter, quay cần — có một chuỗi `if/else` để kiểm tra biến `state`, in kết quả rồi có thể gán state khác. Biến `count` theo dõi lượng kẹo còn lại.

Với bốn state và ít action, code vẫn chạy được. Rắc rối lộ ra khi hãng dán sticker khuyến mãi: một trên mười lượt quay sẽ nhả hai viên kẹo thay vì một. Máy cần thêm `WINNER`; state này làm thay đổi kết quả của lần bán và phải phối hợp với lượng tồn kho. Trong bản `if/else`, ta phải thêm hằng số state rồi kiểm tra Winner trong từng method, nhất là `turnCrank` và `dispense`, đồng thời quyết định `ejectQuarter` hay `insertQuarter` hoạt động thế nào trong state đó. Bỏ sót một nhánh có thể khiến cùng một state phản ứng không nhất quán.

Đây là phần sách nối với nguyên tắc “encapsulate what varies”. Hành vi thay đổi theo state, nên mỗi state trở thành một đơn vị có thể đọc riêng. Ta không biến việc có nhiều `if` thành lỗi tự thân: một state machine nhỏ, ổn định vẫn có thể rõ hơn nhiều class. Câu hỏi là mức độ phân nhánh có khiến mỗi thay đổi phải chạm quá nhiều nơi hay chưa.

Bài tập thiết kế ở trang 391 yêu cầu vẽ lại sơ đồ cho khuyến mãi một trên mười. Sau `turnCrank` ở `HasQuarter`, đường đi phải phân biệt một lượt bán thường với một lượt `Winner`; phần sau của chương mới cài state này. Bài tự kiểm tra kế tiếp hỏi vì sao bản nhiều nhánh khó mở rộng: transition nằm giữa các điều kiện, hành vi thay đổi chưa được gom lại, và mỗi state mới làm tăng nguy cơ sửa thiếu code đang chạy.

## State pattern chuyển hành vi cho object đại diện state hiện tại

Trong phiên bản Java, `State` định nghĩa các action mà state phải xử lý. Mỗi state như `NoQuarterState`, `HasQuarterState`, `SoldState` và `SoldOutState` cài hành vi riêng. `GumballMachine` là **Context**: nó giữ state hiện tại, còn các method bên ngoài chuyển tiếp yêu cầu đến state đó.

Khi đang ở `NoQuarterState`, `insertQuarter()` nhận tiền rồi yêu cầu Context chuyển sang `HasQuarterState`. Ở `HasQuarterState`, cùng action bị từ chối vì máy đã có quarter. Caller vẫn gọi `gumballMachine.insertQuarter()`; caller không tự chọn hay thay state object. State object thể hiện trạng thái nội bộ của Context, không phải một API để client tùy ý điều khiển.

State pattern được sách định nghĩa là cho phép object đổi hành vi khi state nội bộ đổi, khiến object “trông như đổi class”. Thực chất Context vẫn là cùng một object; nó composition với state object khác và delegate action đến object ấy. Client nhìn thấy hành vi đổi, không phải một object mới có kiểu khác.

Thiết kế mới được giới thiệu theo ba bước: định nghĩa interface `State` có method cho mọi action của máy; tạo một class cho từng state và đặt hành vi tương ứng vào đó; sau cùng bỏ chuỗi điều kiện khỏi `GumballMachine` và để Context gọi method trên state hiện tại. Sách dùng **encapsulation** để gom hành vi theo state và **composition** để Context ủy quyền cho state object. Thay đổi vẫn cần sửa code, nhưng hành vi của state mới có thể được đặt chủ yếu trong class riêng.

Sơ đồ class ở trang 395 cho thấy `State` với bốn method `insertQuarter`, `ejectQuarter`, `turnCrank`, `dispense`; các lớp `NoQuarterState`, `HasQuarterState`, `SoldState`, `SoldOutState` và `WinnerState` cùng thực hiện hợp đồng đó. `WinnerState` đã xuất hiện trong sơ đồ để nhắc rằng state khuyến mãi cần được thiết kế, dù sách sẽ cài nó sau. Bài tập trang 396 yêu cầu gán hành vi cho từng method: `NoQuarterState` nhận quarter rồi chuyển sang `HasQuarterState`, còn eject/crank báo chưa có tiền; `HasQuarterState` có thể trả quarter về `NoQuarterState` hoặc đổi sang `SoldState` khi quay cần; `SoldState` không cho bắt đầu giao dịch mới và bước `dispense` giảm tồn kho, chọn `NoQuarterState` nếu còn kẹo hoặc `SoldOutState` nếu vừa bán viên cuối; `SoldOutState` báo hết hàng. Các hàng của `WinnerState` được để lại cho phần triển khai tiếp theo.

Ở giai đoạn này, sơ đồ vẫn nhắc lại `state` và `count` trên Context để nối thiết kế cũ với thiết kế mới. Đừng hiểu rằng sách đã chuyển toàn bộ tồn kho vào state object: trọng tâm là chuyển **hành vi phụ thuộc state** ra các lớp riêng, còn dữ liệu dùng chung như số lượng kẹo vẫn thuộc máy.

Sơ đồ sách đặt method cho mọi action trên interface State. Điều đó làm các state có cùng điểm vào, nhưng cũng yêu cầu state xử lý cả action không có ý nghĩa. Trong sách, `SoldOutState.ejectQuarter()` có thể chỉ in thông báo không có quarter. Trong Go, hành vi như vậy có thể là trả lỗi nghiệp vụ từ service; không nên để model tự in ra terminal.

### Khi nào state object được chia sẻ, và vì sao code dùng interface?

Phần hỏi đáp ở trang 408 phân biệt sơ đồ với code: sơ đồ minh họa `State` như abstract class, còn ví dụ Java dùng interface vì các state chưa có field hay method chung để kế thừa. Nếu sau này muốn đặt hành vi mặc định vào một lớp cơ sở, abstract class có thể cung cấp method đó; thay đổi này có thể ảnh hưởng hợp đồng của toàn bộ concrete state. Dù chọn loại nào, client vẫn chỉ gửi yêu cầu qua Context.

Sách cũng nói có thể share state object giữa nhiều Context nếu object đó không giữ Context riêng bên trong. Ví dụ hiện tại truyền `GumballMachine` vào constructor và lưu nó trong field, nên mỗi máy cần các state instance riêng. Câu hỏi “có quá nhiều class không?” là một đánh đổi: state class làm từng hành vi rõ và giảm một khối điều kiện lớn, nhưng tăng số class; có thể để các class nội bộ ở mức package thay vì công khai chúng cho client.

### Context giữ state hiện tại; mỗi state xử lý các action của nó

Khi chuyển sang object, `GumballMachine` giữ bốn instance `State` tương ứng với `SoldOutState`, `NoQuarterState`, `HasQuarterState` và `SoldState`, đồng thời có một field `state` trỏ tới instance hiện hành. Constructor tạo các state object gắn với chính máy đó, lưu `count`, rồi chọn state đầu: còn gumball thì `NoQuarterState`, hết thì `SoldOutState`. State object giữ tham chiếu về Context để yêu cầu Context đổi state; số lượng kẹo vẫn nằm trong máy vì đó là dữ liệu dùng chung.

| Thành phần Java | Việc nó giữ hoặc làm |
| --- | --- |
| `GumballMachine` (Context) | Giữ `state`, các instance state và `count`; nhận action từ bên ngoài, delegate cho state hiện tại, cho state truy cập state khác qua getter, và cung cấp `setState`/`releaseBall`. |
| `NoQuarterState` | Nhận quarter thì đổi Context sang `HasQuarterState`; các thao tác khác báo chưa có quarter hoặc chưa thể dispense. |
| `HasQuarterState` | Trả quarter thì về `NoQuarterState`; quay cần thì chuyển sang `SoldState`; từ chối quarter thứ hai và dispense trực tiếp. |
| `SoldState` | Từ chối giao dịch mới trong lúc bán; `dispense` gọi `releaseBall`, đọc lại `count`, rồi chọn `NoQuarterState` hoặc `SoldOutState`. |
| `SoldOutState` | Không nhận quarter, không có quarter để trả và không thể bán; bài tập yêu cầu điền các phản hồi này. |

Một lần bán cho thấy các lớp phối hợp thế nào. `turnCrank()` bên ngoài gọi method trên state hiện hành. Nếu đó là `HasQuarterState`, state đổi Context sang `SoldState`. Sau lời gọi quay cần, Context gọi `dispense()` trên state hiện hành mới; `SoldState` nhả một viên qua `releaseBall()`, rồi chọn state kế tiếp dựa trên tồn kho. Đây là dispatch động: cùng một method `dispense()` có kết quả khác tùy state đang được Context trỏ tới.

Helper `releaseBall()` của máy in thông báo nhả kẹo rồi chỉ giảm `count` nếu giá trị hiện tại lớn hơn 0. Sau khi gọi helper, `SoldState` đọc số lượng mới để quyết định về `NoQuarterState` hay sang `SoldOutState`.

Thiết kế này tạo thêm lớp và liên kết hai chiều giữa state object với Context. Trong code của sách, mỗi máy có bộ state instance riêng vì state object giữ tham chiếu đến `GumballMachine` cụ thể. Có thể chia sẻ một state object nếu nó không lưu dữ liệu riêng của Context và nhận Context qua từng lần gọi; nếu giữ một Context trong field như ví dụ, dùng chung sẽ khiến state đổi nhầm máy. Client gọi API của `GumballMachine`, không gọi trực tiếp các lớp state; khi không cần public, implementation class có thể được giấu trong package. Đổi lại, quy tắc của từng state nằm cạnh nhau thay vì rải trong nhiều nhánh của Context. Việc thêm state vẫn cần khai báo instance, khởi tạo và cách Context truy cập nó; lợi ích là không phải sửa từng class state hiện có để thêm nhánh mới.

Phần tổng kết ở trang 403 nhấn mạnh rằng với bốn state ban đầu, hành vi quan sát được vẫn như trước; thay đổi là cấu trúc. Hành vi đã được gom theo state, các nhánh điều kiện trong Context biến mất, và class diagram phản ánh rõ hơn sơ đồ máy. Sách gọi đây là đóng các state hiện có để sửa đổi và mở `GumballMachine` cho state mới. Cụ thể, ta vẫn phải thêm lớp mới và nối nó vào Context; ý ở đây là không phải cài thêm một nhánh Winner bên trong mọi state class cũ.

### Bài tập về `SoldOutState` và sơ đồ ủy quyền

Trang 402 để `SoldOutState` làm bài tập: lớp này cũng thực hiện `State`, nhận Context qua constructor và phản hồi từng action theo tình trạng hết hàng. Đây là cách sách nhấn mạnh hợp đồng chung: mọi state có cùng method, nhưng method chỉ làm việc phù hợp với state ấy. Không có quarter để trả; không có gumball để nhả; quarter mới và lần quay cần đều phải bị từ chối.

Ở trang 404, sơ đồ theo dõi đúng hai bước: client gọi Context; Context delegate `turnCrank()` cho `HasQuarterState`, state đổi sang `SoldState`; sau đó `dispense()` đi vào `SoldState`, giảm tồn kho và chọn `NoQuarterState` hoặc `SoldOutState`. Sơ đồ làm rõ rằng state quyết định hành vi, còn Context giữ vòng đời, trạng thái hiện tại và dữ liệu tồn kho.

## Một lỗi trong luồng điều phối cho thấy vì sao action nội bộ phải rõ

Bài “Brain Power” ở trang 401 chỉ ra lỗi trong code sách: `GumballMachine.turnCrank()` gọi `state.turnCrank()` rồi gọi tiếp `state.dispense()`, kể cả khi state đầu tiên từ chối quay cần. Với `HasQuarterState`, `turnCrank()` đổi state thành `SoldState`, nên lần gọi sau xử lý bán kẹo. Nhưng nếu máy ở `NoQuarterState`, `turnCrank()` chỉ báo chưa có tiền và không đổi state; lời gọi `dispense()` vẫn xảy ra trên `NoQuarterState`, tạo thêm một thông báo “cần trả tiền trước”.

Sách đặt câu hỏi làm sao bỏ lần `dispense()` thừa. Một cách xử lý có thể là cho `turnCrank()` trả boolean để Context chỉ dispense khi quay cần được chấp nhận, hoặc trả lỗi để dừng flow. Đây là cách giải thích thiết kế cho câu hỏi, không phải lời giải được in ngay tại đây. Điểm khái quát là `dispense` là bước nội bộ của thao tác bán, không phải command mà người dùng được gọi độc lập. Luồng điều phối cần biết action có thành công hay không trước khi chạy bước tiếp theo.

Với use-case Go, ta thường trả `(result, error)` từ service. Khi transition bị từ chối, service trả lỗi và không tạo event thành công. Không nên vừa trả “không hợp lệ” vừa chạy tiếp side effect giống như command đã thành công.

## Đưa luật vào service, để Order chỉ giữ dữ liệu

Go không cần mô phỏng mỗi state Java thành một class. Với ba state và hai command, một transition table hoặc `switch` trong service có thể rõ hơn. Struct `Order` bên dưới chỉ chứa fields; `OrderService` sở hữu quy tắc chuyển trạng thái, guard và tạo event. Cách này giữ model thuần dữ liệu đúng quy ước của repository.

```go
package orders

import (
	"errors"
	"fmt"
)

var ErrInvalidTransition = errors.New("invalid order transition")

type Status string

const (
	Pending  Status = "pending"
	Paid     Status = "paid"
	Canceled Status = "canceled"
)

type Command string

const (
	PaymentConfirmed Command = "payment_confirmed"
	Cancel           Command = "cancel"
)

// Order is data; transition rules live in OrderService.
type Order struct {
	ID      string
	Status  Status
	Version uint64
}

type StatusChanged struct {
	OrderID string
	From    Status
	To      Status
	Version uint64
}

type OrderService struct{}

func (OrderService) Apply(order Order, command Command) (Order, StatusChanged, error) {
	var next Status
	switch {
	case order.Status == Pending && command == PaymentConfirmed:
		next = Paid
	case order.Status == Pending && command == Cancel:
		next = Canceled
	default:
		return order, StatusChanged{}, fmt.Errorf(
			"%w: status=%s command=%s",
			ErrInvalidTransition,
			order.Status,
			command,
		)
	}

	updated := order
	updated.Status = next
	updated.Version++
	event := StatusChanged{
		OrderID: updated.ID,
		From:    order.Status,
		To:      updated.Status,
		Version: updated.Version,
	}
	return updated, event, nil
}
```

`Apply` là bước quyết định: nó nhận snapshot order cùng command, kiểm tra cặp state/command, rồi trả order mới và event. Nó không thay đổi biến `order` của caller, không gọi database, không gửi email và không gọi payment provider. Vì `Order` là value, code sao chép nó trước khi đổi `Status` và `Version`.

Lỗi được wrap bằng `%w`, nên caller có thể nhận diện `ErrInvalidTransition` bằng `errors.Is` mà không phân tích chuỗi. Khi lỗi, hàm trả lại order cũ và event rỗng. Một API bên ngoài có thể chuyển lỗi nghiệp vụ này thành HTTP 409; đó là trách nhiệm của transport layer, không phải model.

## Theo một transition thành công và một command bị từ chối

Giả sử database trả order `ORD-42` ở `pending`, version 7. Thành phần xử lý payment xác nhận capture thành công và gửi `PaymentConfirmed`.

| Trước lệnh | Command | Guard/kết quả | Sau lệnh |
| --- | --- | --- | --- |
| `ORD-42`, `pending`, v7 | `PaymentConfirmed` | Cặp này hợp lệ | `paid`, v8; tạo `pending → paid` |

Giờ thay command thành `Cancel`, vẫn trên snapshot `pending`, v7. Service trả `canceled`, v8, và event `pending → canceled`. Đây là một nhánh khác của cùng transition table, không phải một lần thanh toán thất bại.

Nếu thử `PaymentConfirmed` trên order `paid`, cặp đó không có transition trong bảng. `Apply` trả `ErrInvalidTransition`, không tăng version, không đổi status và không tạo `StatusChanged`. Đây là hành vi có chủ đích: thanh toán lặp không tự phát một event paid mới. Hệ thống có thể cần xử lý callback provider lặp theo idempotency key trước khi gọi `Apply`; quy tắc đó phải dựa trên identity của payment event, không chỉ so status.

## Lưu transition và event là một ranh giới riêng

`Apply` mới tạo ra kết quả dự kiến; nó chưa commit dữ liệu. Trong service thật, bước sau cần lưu trạng thái với điều kiện snapshot vẫn còn mới. Một hợp đồng ở tầng persistence có thể trông như sau:

```go
type TransitionStore interface {
	Commit(
		ctx context.Context,
		expectedVersion uint64,
		next Order,
		event StatusChanged,
	) error
}
```

Tên method và chữ ký interface không tự đảm bảo atomicity. Implementation phải bảo đảm một thay đổi chỉ thắng nếu version trong storage vẫn là `expectedVersion`; khi thành công, nó lưu order mới và event một cách nhất quán. Nếu dùng event/outbox, việc ghi order và outbox record cần ở cùng transaction database. Worker gửi notification sau đó; giao nhận có thể lặp, nên consumer hoặc notifier phải idempotent.

Nếu chỉ lưu order rồi gọi email, tiến trình có thể dừng giữa hai bước. Khi đó status đã đổi nhưng email chưa gửi. Nếu gửi email trước rồi lưu order, database có thể từ chối ghi sau khi khách đã nhận email. Không có cách sắp xếp hai lời gọi bình thường nào tự biến database và mail provider thành một transaction chung.

Với cổng thanh toán, ranh giới còn nhạy cảm hơn: database rollback không thể tự hoàn tác một capture đã thành công. Dùng idempotency key khi gọi provider, trạng thái trung gian khi cần, và quy trình reconcile/refund cho kết quả không chắc chắn. Đừng retry cả use-case một cách mù quáng chỉ vì caller không nhận được response.

## Hai lệnh hợp lệ riêng lẻ vẫn có thể xung đột khi chạy đồng thời

Giả sử hai request cùng tải `ORD-42` ở `pending`, version 7. Request A tính transition thanh toán thành `paid`, version 8. Request B tính transition hủy thành `canceled`, cũng version 8. Cả hai phép tính riêng lẻ đều đúng với snapshot mà chúng đọc.

Nếu storage ghi cả hai theo kiểu “đọc rồi ghi” không điều kiện, lần ghi sau có thể ghi đè kết quả trước. Database cần kiểm tra version/state hiện hành trong cùng thao tác commit. Một request thắng; request kia nhận conflict, tải lại order và tính lại. Nếu nó thấy `paid`, lệnh hủy phải bị từ chối hoặc chạy quy trình refund riêng. Nếu `Cancel` thắng trong khi payment provider vẫn đang xử lý, callback thanh toán đến muộn cần reconciliation; state machine nội bộ không thể buộc provider quên giao dịch.

Version trong struct chỉ là dữ liệu để tạo điều kiện compare-and-set. Tăng `updated.Version` trong bộ nhớ chưa tạo đồng bộ hóa. Cơ chế bảo vệ nằm ở nơi lưu trạng thái: transaction/lock hoặc conditional update theo version, tùy database và thiết kế. Khi gặp conflict, không phát lại side effect bên ngoài trước khi xác định transition nào đã được commit.

## Khi nào tách mỗi state thành handler riêng?

State pattern trở nên đáng cân nhắc khi nhiều hành vi phụ thuộc state và mỗi nhánh có logic riêng. Khi đó package service có thể định nghĩa interface nhỏ cho hành vi, rồi có `pendingState`, `paidState`, `canceledState` hoặc các handler tương ứng. Context/use-case gọi handler hiện tại; handler trả transition plan hoặc yêu cầu service chuyển sang state khác.

Các handler ấy là behavior object ở tầng service, không phải model Order. Nếu handler giữ reference cứng đến một Order cụ thể, nó khó chia sẻ giữa nhiều order. Có thể truyền dữ liệu/context vào mỗi lần xử lý hoặc giữ handler stateless. Chỉ share object khi nó không lưu state riêng cho một order; nếu không, hai order có thể vô tình dùng chung dữ liệu thay đổi.

Nếu transition gần như cố định và chỉ có vài trạng thái, bảng hoặc `switch` trong `OrderService` thường làm flow dễ đọc. Nếu mỗi state có nhiều quy tắc, nhiều command và cần thay đổi độc lập, handler riêng có thể giúp cô lập thay đổi. Dù chọn cách nào, hãy giữ entry point của use-case ở service để việc tải dữ liệu, kiểm tra transition và commit có một thứ tự nhìn thấy được.

Sách cũng chỉ ra hai nơi có thể sở hữu transition: Context hoặc các state object. Khi transition cố định, Context có thể điều phối; khi transition phụ thuộc dữ liệu runtime — ví dụ `count == 0` sau khi nhả viên kẹo — state handler có thể chọn đích. Để state object gọi trực tiếp class cụ thể của nhau làm tăng phụ thuộc; getters trên Context hoặc transition plan giúp kiểm soát mối nối. Chọn nơi sở hữu theo ai có đủ dữ kiện và ai nên đổi khi quy tắc thay đổi.

## State khác Strategy ở mục đích sử dụng

State và Strategy có sơ đồ class gần giống: Context giữ một interface và delegate hành vi cho object composition. Ý định khác nhau:

| | State | Strategy |
| --- | --- | --- |
| Thay đổi được chọn bởi | Diễn tiến state machine và command | Cấu hình hoặc lựa chọn thuật toán của client/context |
| Quan hệ giữa các hành vi | State hiện tại chi phối transition tiếp theo | Các thuật toán là lựa chọn thay thế cho cùng một nhiệm vụ |
| Ví dụ | Order chuyển từ `pending` sang `paid` | Chọn cách tính phí vận chuyển |
| Client thường biết gì? | Thường chỉ gửi command đến Context | Có thể chọn chiến lược phù hợp khi tạo hoặc cấu hình Context |

Strategy có thể được thay runtime, nhưng điều đó không làm nó thành State. Ví dụ ở chương trước làm rõ lựa chọn này: Mallard dùng hành vi bay bình thường, còn Rubber Duck được cấu hình để không bay như một con vịt mồi. Client chọn hành vi phù hợp; với State, command và tiến trình bên trong quyết định state kế tiếp. Điểm phân biệt không phải object có đổi hay không; đó là ai quyết định đổi, quyết định dựa trên gì, và các lựa chọn có tạo thành transition được giới hạn hay không.

Bài ghép mẫu thiết kế ở cuối chương đặt cạnh ba cấu trúc dễ lẫn:

| Mẫu | Hành vi được đóng gói | Ai chọn hành vi kế tiếp? |
| --- | --- | --- |
| State | Hành vi ứng với state nội bộ hiện tại | State machine tiến theo command và transition hợp lệ |
| Strategy | Các thuật toán thay thế cho cùng một mục tiêu | Client hoặc cấu hình chọn thuật toán |
| Template Method | Bộ khung thuật toán; một số bước được để cho subclass cài đặt | Lớp cơ sở quyết định thứ tự các bước, subclass cung cấp chi tiết |

Vì vậy, “có nhiều object hành vi” chưa đủ để gọi là State. Hãy nhìn vào luồng điều khiển: State phản ánh một tiến trình có các trạng thái và đường chuyển; Strategy thay một cách giải cùng bài toán; Template Method giữ nguyên bộ khung nhưng cho phép thay một số bước.

## Thêm state mới cũng phải kiểm tra các đường chuyển khác

Trong chương, chương trình một trên mười thêm `WinnerState`. `GumballMachine` lưu instance này và cung cấp getter để `HasQuarterState` có thể chọn nó. `HasQuarterState` lấy số ngẫu nhiên từ 0 đến 9; chỉ khi kết quả là 0 **và còn ít nhất hai gumball** thì lượt quay mới chuyển sang Winner. Nếu chỉ còn một viên, máy chuyển sang `SoldState` dù con số random trúng, vì không thể phát đủ phần thưởng.

`WinnerState` xử lý insert/eject/crank giống `SoldState`: một lượt bán đang diễn ra, không thể bắt đầu giao dịch khác hay lấy lại quarter. Khi `dispense`, nó gọi `releaseBall()` cho viên đầu; nếu máy hết hàng thì chuyển sang `SoldOutState`. Nếu vẫn còn kẹo, nó nhả viên thứ hai, báo người dùng thắng, rồi chọn `NoQuarterState` nếu còn hàng hoặc `SoldOutState` nếu vừa hết. Guard `count > 1` trước lúc vào Winner bảo đảm viên thứ hai có sẵn.

Demo CEO khởi tạo năm viên và gọi lặp `insertQuarter`/`turnCrank`. Trong output mẫu, lượt đầu trúng Winner nên kho giảm `5 → 3`; lượt kế tiếp bán một viên thường, còn `2`; lượt cuối lại trúng Winner, nhả hai viên và kết thúc ở `0`/`SoldOut`.

Đây là một đường chạy cụ thể để kiểm tra các nhánh, không phải bằng chứng thống kê rằng tỷ lệ thắng thực tế là một trên mười.

Tách `WinnerState` khỏi `SoldState` tạo thêm class và có đoạn dispense gần giống nhau. Sách hỏi có thể để `SoldState` quyết định lúc nào nhả hai viên không: làm vậy giảm class nhưng một lớp sẽ đại diện cho hai state và nhận thêm trách nhiệm. Tách riêng thì hành vi khuyến mãi có tên, dễ gỡ khi chương trình kết thúc; gộp lại thì ít lớp hơn nhưng state khó nhìn rõ. Bài học không phải “mỗi biến thể luôn cần class riêng”, mà là cân nhắc độ rõ của state với chi phí lặp code.

Bài refill ở cuối chương yêu cầu thêm `refill(count)`, trong đó `count` là số gumball được nạp thêm. Sau thao tác, máy phải cập nhật tồn kho và reset state cho nhất quán. Sơ đồ bài tập cho thấy đường ra khỏi `SoldOut`: nạp hàng đưa máy về `NoQuarter`, rồi khách mới có thể bắt đầu giao dịch. Một phần quan trọng ở đây là invariant: state nói “có thể nhận quarter” không được đi cùng `count == 0`.

Đề bài chưa quy định cách xử lý mọi trường hợp biên như nạp số âm hoặc nạp khi máy vẫn còn hàng; đó là quy tắc cần được quyết định khi hoàn thiện API. Trong service Go, use-case `Refill` nên xác thực lượng nạp, cập nhật inventory, rồi chọn state dựa trên tồn kho sau cập nhật. Không để model tự thực hiện transition nghiệp vụ.

## Lời giải cuối chương: kiểm tra hành vi từng state và refill

Lời giải ở các trang in 421–424 biến các bài tập thành một bảng kiểm hành vi cụ thể. Bài sanity check đánh dấu cả sáu nhận xét: thiết kế vi phạm Open–Closed, chưa thực sự hướng đối tượng, transition bị giấu trong các nhánh điều kiện, chưa đóng gói phần thay đổi, và thêm tính năng dễ gây lỗi hồi quy. Nhận xét “làm một lập trình viên FORTRAN tự hào” là lời châm biếm cho cấu trúc thủ tục; không có nghĩa đoạn Java là chương trình FORTRAN.

`SoldOutState` cũng phải triển khai đủ hợp đồng `State`: nhét quarter báo máy đã bán hết; eject báo khách chưa nhét quarter; quay cần báo không còn gumball; `dispense` báo không có viên nào được nhả. Một state có đủ method không có nghĩa mọi method đều làm thay đổi state.

| State hiện tại | `insertQuarter` / `ejectQuarter` / `turnCrank` | `dispense` |
| --- | --- | --- |
| `NoQuarterState` | Nhận quarter và chuyển sang `HasQuarter`; eject/crank báo chưa có quarter | Báo khách cần trả tiền trước |
| `HasQuarterState` | Từ chối quarter thứ hai; eject trả quarter và về `NoQuarter`; crank chuyển `Sold` | Báo không có gumball được nhả |
| `SoldState` | Báo đang bán, không hoàn quarter và không bán thêm bằng lần quay thứ hai | Nhả một viên; còn hàng thì `NoQuarter`, hết hàng thì `SoldOut` |
| `SoldOutState` | Báo hết hàng hoặc không có quarter để trả | Báo không có gumball được nhả |
| `WinnerState` | Giống `SoldState` trong lúc phần thưởng đang được giao | Nhả hai viên; còn hàng thì `NoQuarter`, nếu hết thì `SoldOut` |

Self-guided tour có bốn bước và giả định máy còn hàng: (1) khách nhét quarter; `GumballMachine` delegate cho `NoQuarterState`, state đổi sang `HasQuarter`; (2) khách quay cần, Context delegate tới state mới và state đổi sang `Sold`; (3) Context gọi `dispense` trên `SoldState`, máy nhả một viên; (4) state kiểm tra inventory rồi chuyển về `NoQuarter` nếu còn hàng. Đây là một trace cho một lượt bán thường, không phải lượt Winner.

Bài ghép mẫu thiết kế có đáp án: State đóng gói hành vi theo state và delegate cho state hiện tại; Strategy đóng gói các hành vi có thể thay thế để Context chọn; Template Method để subclass quyết định cách cài các bước trong thuật toán. Cấu trúc class gần nhau, nhưng nơi quyết định hành vi và luồng điều khiển khác nhau.

Lời giải refill bổ sung `refill()` vào interface `State`. Hầu hết state để method này không làm gì; riêng `SoldOutState.refill()` chuyển Context sang `NoQuarterState`. `GumballMachine.refill(count)` cộng `count` vào tồn kho, in số lượng mới, rồi gọi `state.refill()`. Vì vậy chỉ máy đang `SoldOut` đổi state; nếu máy đang `HasQuarter` hoặc `Sold`, state hiện hành không bị thay thế giữa giao dịch.

Đoạn code sách không kiểm tra `count` có dương hay không. Nó giả định caller nạp một số lượng hợp lệ: nếu gọi refill với 0 ở máy `SoldOut`, state vẫn đổi thành `NoQuarter` dù máy không có kẹo. Đây là giới hạn của ví dụ. Trong service thật, cần xác thực số lượng trước khi cộng và chỉ cho phép state biểu thị “sẵn sàng bán” khi inventory dương. Chi tiết này nối hợp đồng bài tập với invariant đã nêu ở trên.

## Những điều checklist và bài tập của chương muốn ta tự rà

Chương hỏi cách implement `SoldOutState`, vẽ state diagram cho game một trên mười, trace thao tác trong self-guided tour, thêm refill, và phân biệt State/Strategy/Template Method. Tour ở trang 405 bảo bắt đầu từ `NoQuarterState`, giả định còn đủ kẹo, rồi ghi action và output cho từng bước trên sơ đồ. Nó giúp kiểm tra đường đi giữa Context và state object; đây là trace bằng tay, không phải một bảo đảm về phân bố ngẫu nhiên.

Trang tổng kết cuối chương gom các ý cần nhớ: State cho phép hành vi phụ thuộc state nội bộ; mỗi state được biểu diễn bằng class; Context delegate tới state hiện hành; gom hành vi theo state giúp giới hạn nơi phải sửa; Context hoặc state có thể sở hữu transition; và thiết kế này thường tăng số class. State object có thể chia sẻ giữa nhiều Context chỉ khi việc chia sẻ không làm rò dữ liệu riêng của từng Context. Đây là các đặc điểm và đánh đổi của mẫu, không phải yêu cầu phải dùng State cho mọi nhóm `if/else`.

Lời giải sơ đồ Winner ở trang in 420 cũng xác nhận đường đi đã phân tích: sau khi quay cần, `HasQuarter` chọn `Winner` khi lượt ngẫu nhiên trúng và còn đủ hai viên; `Winner` nhả hai viên rồi kết thúc ở `NoQuarter` hoặc `SoldOut` theo số lượng còn lại. Phần refill ở trang in 416–417 nêu hợp đồng và bài tập; lời giải ở trang in 424 được giải thích trong mục đáp án cuối chương bên dưới.

Phần sanity check nêu thêm các câu hỏi thiết kế đáng giữ lại:

- Code có state object nào chứa hành vi trùng đáng gom chung không? Nếu dùng default behavior, nó có áp dụng đúng mọi state không?
- `dispense` có đang chạy sau command quay cần không hợp lệ không? Nên dùng kết quả rõ ràng hay lỗi để dừng flow?
- Transition nên ở Context hay state handler? Ai có dữ kiện runtime cần cho quyết định?
- Có thể share state object giữa nhiều Context không? Chỉ khi object không giữ Context riêng bên trong.
- Refill có guard cho số lượng hợp lệ và chỉ chuyển state sau khi inventory cập nhật không?

Những câu hỏi này là review material không có bookmark riêng trong PDF. Chúng được gộp vào bài tự kiểm tra và mapping nguồn, không bị bỏ qua chỉ vì không nằm trong bookmark list.

## Tự kiểm tra transition và side effect

1. Vì sao `Order` chỉ có fields còn `OrderService` giữ bảng transition?
2. `PaymentConfirmed` trên `paid` có nên tạo thêm event `OrderPaid`/`StatusChanged` không? Cần thêm identity nào nếu provider có thể gửi lại callback?
3. Hai request cùng đọc version 7 rồi tính `paid` và `canceled`; nơi nào quyết định request thắng?
4. Nếu database đã commit status nhưng email gửi lỗi, có nên chạy lại transition từ đầu không?
5. Khi nào State pattern với handler riêng đáng thêm class, và khi nào `switch` trong service dễ đọc hơn?
6. Vì sao state handler dùng chung giữa order khác nhau không nên giữ reference mutable tới một Order cụ thể?

Đáp án: model giữ dữ liệu, service giữ quy tắc nghiệp vụ; callback trùng phải được nhận biết bằng idempotency key hoặc event identity; persistence phải commit theo version/state kỳ vọng; notification cần retry độc lập qua durable event/outbox thay vì làm lại transition mù quáng; chọn handler khi hành vi theo state đủ phức tạp để cô lập; handler stateless hoặc nhận context mỗi lần để tránh rò dữ liệu giữa các order.

## Tài liệu đối chiếu

- *Head First Design Patterns*, 2nd ed., chương 10, “The State Pattern: The State of Things”, PDF trang 419–462. Đã đọc thân chương, sơ đồ, code, change request, state/Strategy chat, bài tập, toolbox và đáp án; các mục không có bookmark được route riêng.
- [Go specification: method declarations](https://go.dev/ref/spec#Method_declarations) và [struct types](https://go.dev/ref/spec#Struct_types): xác nhận method/struct là cơ chế ngôn ngữ, không áp đặt nơi đặt business rule.
- [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces): hướng dẫn thiết kế interface ở phía consumer; đây là guidance, không phải luật compiler.
- [Gói `errors`](https://pkg.go.dev/errors) và [`fmt.Errorf`](https://pkg.go.dev/fmt#Errorf): `%w` tạo wrapped error để caller dùng `errors.Is` nhận diện lỗi gốc.
- [Go Style Guide: Simplicity](https://google.github.io/styleguide/go/guide.html#simplicity): chọn cơ chế đơn giản đủ dùng; đây là hướng dẫn phong cách, không phải ngữ nghĩa của ngôn ngữ.
- [Go release history](https://go.dev/doc/devel/release): method/struct và error-wrapping được kiểm tra lại theo tài liệu Go 1.27.4 ngày 27/11/2026.
- Các đoạn Go là minh họa được suy luận, chưa chạy. Transaction, conditional update, outbox, payment idempotency và notification retry là ranh giới cần hiện thực ở tầng lưu trữ/tích hợp phù hợp; `OrderService.Apply` một mình không bảo đảm chúng.

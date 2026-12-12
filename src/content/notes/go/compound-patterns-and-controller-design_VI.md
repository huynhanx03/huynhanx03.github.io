---
title: "Ghép pattern và vai trò controller"
category: "Go"
tags: ["golang", "design-patterns", "mvc", "backend-architecture"]
description: "Theo dõi cách nhiều pattern phối hợp, hiểu luồng MVC, rồi chuyển controller sang handler, service và dữ liệu thuần trong Go."
updated: 2026-11-27
translationKey: "go/compound-patterns-and-controller-design"
---

Một màn hình quản lý đơn hàng có thể vừa nhận thao tác của người dùng, vừa kiểm tra tồn kho, tính tiền, ghi dữ liệu và dựng JSON trả về. Nếu gom tất cả vào một handler, mỗi thay đổi nhỏ sẽ chạm vào nhiều việc không liên quan. Nếu tách lớp theo tên pattern trước khi hiểu luồng, ta lại tạo thêm chỗ chuyển tiếp mà không rõ chúng giải quyết vấn đề nào.

Chương 12 của *Head First Design Patterns, Second Edition* đi từ mô phỏng đàn vịt đến Model–View–Controller (MVC). Nửa đầu cho thấy các pattern phối hợp quanh một bài toán; nửa sau giải thích MVC như một cách phối hợp có mục đích rõ ràng. Bài này giữ cả hai phần, rồi ánh xạ chúng sang request tạo đơn hàng trong Go.

Bạn nên biết [hàm và giá trị trả về](/vi/notes/go/functions/), [xử lý lỗi](/vi/notes/go/errors/) và [interface](/vi/notes/go/interfaces/). Các ví dụ Go dưới đây được giải thích theo luồng dữ liệu; chúng chưa được chạy.

## Nhiều pattern chỉ có ích khi chúng cùng giải một vấn đề

Trong mô phỏng của sách, mọi vật tạo ra tiếng kêu đều được biểu diễn bằng cùng một contract, `Quackable`. Vịt thật, vịt cao su và dụng cụ gọi vịt có thể phát ra âm thanh khác nhau, nhưng simulator chỉ cần gọi hành vi chung. Từ điểm bắt đầu đó, nhu cầu mới xuất hiện lần lượt:

| Nhu cầu | Pattern được thêm | Việc nó làm trong mô phỏng |
| --- | --- | --- |
| Cho ngỗng tham gia dù ngỗng kêu “honk”, không có `quack` | Adapter | Chuyển lời gọi `Quackable` thành lời gọi `Goose.honk` |
| Đếm tiếng kêu mà không sửa từng loài | Decorator | Bọc một `Quackable`, chuyển tiếp `quack`, rồi tăng bộ đếm |
| Đảm bảo vịt nào cần đếm cũng được bọc | Abstract Factory | Tạo một họ đối tượng đã hoặc chưa có decorator |
| Quản lý một đàn và các đàn con như một nhóm | Composite và Iterator | Một `Flock` cũng hành xử như `Quackable`; nó lần lượt gọi từng phần tử |
| Theo dõi lúc một con hoặc cả đàn phát tiếng | Observer | Observer đăng ký nhận thông báo khi hành vi quack xảy ra |

Simulator bắt đầu bằng interface `Quackable` chỉ có `quack()`. `MallardDuck` và `RedheadDuck` in `Quack`, `DuckCall` in `Kwak`, còn `RubberDuck` in `Squeak`. Hàm `simulate(Quackable)` chỉ gọi `duck.quack()`; nó không cần rẽ nhánh theo lớp cụ thể. Kết quả đầu tiên là `Quack`, `Quack`, `Kwak`, `Squeak`. Đây là polymorphism làm cho simulator làm việc với nhiều cách phát tiếng qua cùng contract.

Ngỗng có `honk()` chứ không có `quack()`, nên không thể truyền thẳng vào simulator. `GooseAdapter` triển khai contract đích `Quackable`, giữ một `Goose`, rồi chuyển lời gọi `quack()` thành `goose.honk()`. Simulator thêm một `gooseDuck` có kiểu `Quackable`; hàm `simulate()` không đổi nhưng lượt chạy mới có thêm `Honk`. Adapter làm hai API tương thích ở ranh giới này; nó không biến tiếng honk thành tiếng quack.

Ở trang 538, `QuackCounter` bắt đầu phần Decorator: lớp này cũng triển khai `Quackable`, giữ duck được bọc và khi nhận `quack()` thì gọi duck trước rồi tăng bộ đếm tĩnh. Getter tĩnh đọc tổng số tiếng. Trang kế tiếp bọc thủ công từng loại vịt trong simulator; lượt đó đếm được 4 tiếng. `GooseAdapter` vẫn được tạo riêng nên tiếng `Honk` không được tính. Cách này cho thấy decorator hoạt động, nhưng mọi nơi tạo vịt đều phải nhớ bọc nó.

Sách gom việc tạo và bọc vào `AbstractDuckFactory`, với một phương thức tạo cho mỗi loại duck. `DuckFactory` trả về các đối tượng thường; `CountingDuckFactory` trả về mỗi đối tượng đã bọc trong `QuackCounter`. `DuckSimulator` nhận factory qua tham số, gọi các phương thức tạo rồi vẫn đưa kết quả vào `simulate(Quackable)`. Nhờ vậy simulator không biết mình đang dùng họ sản phẩm nào, còn factory bảo đảm các duck đi qua nó đều được đếm. Goose vẫn được dựng trực tiếp bằng adapter, nên factory này không đếm tiếng honk. Phần đáp án cuối chương nêu hai cách mở rộng: thêm `createGooseDuck()` vào factory hiện có, hoặc tạo một factory riêng cho họ Goose. Cách chọn phụ thuộc vào việc Goose có thực sự thuộc cùng một họ sản phẩm và cần cùng chính sách tạo hay không.

Khi quản lý từng con riêng lẻ trở nên khó, `Flock` gom nhiều `Quackable` vào một danh sách. `Flock` cũng triển khai `Quackable`; `add()` thêm một con hoặc một flock con, còn `quack()` dùng `Iterator` để gọi từng phần tử. Vì thế simulator tiếp tục gọi `simulate(Quackable)` mà không cần phân biệt một con với cả nhóm. Test drive tạo flock chính gồm Redhead, duck call, rubber duck và GooseAdapter; tạo thêm flock Mallard gồm bốn con rồi thêm nhóm đó vào flock chính. Chạy flock chính tạo bảy tiếng quack được đếm; sau đó chạy riêng flock Mallard tạo thêm bốn tiếng. Tổng là 11 lời gọi được đếm, không phải 11 con vịt duy nhất. Goose phát `Honk` nhưng không tăng bộ đếm.

Để theo dõi từng tiếng kêu mà không để simulator biết observer cụ thể, sách thêm `QuackObservable` với hai thao tác `registerObserver(...)` và `notifyObservers()`. `Quackable` mở rộng contract này, nên một đối tượng vừa có thể kêu vừa cho client đăng ký theo dõi. Helper `Observable` giữ danh sách observer và đối tượng `QuackObservable` đang phát sự kiện. Khi được gọi, helper lần lượt gửi đối tượng đó vào `observer.update(subject)`. Mỗi kiểu duck tạo helper với chính nó rồi ủy quyền hai thao tác cho helper; danh sách và vòng lặp thông báo vì vậy chỉ cần viết một lần.

`Quackologist` triển khai `Observer`; `update(duck)` nhận đối tượng vừa phát tiếng để ghi lại tên của nó. `DuckSimulator` tạo quackologist rồi đăng ký với flock gốc. `Flock.registerObserver` đi qua từng phần tử và đăng ký tiếp; nếu phần tử là flock con, việc đăng ký lại đi xuống các thành viên của nhóm đó. `QuackCounter` chuyển tiếp đăng ký và thông báo tới duck được bọc. Khi mô phỏng, từng duck tự gửi thông báo sau khi phát tiếng; flock chỉ điều phối lời gọi nên không phát sự kiện lần thứ hai thay cho con. Kết quả ở trang 554 ghi nhận các duck và cả GooseAdapter (được in là ngỗng đang giả làm vịt); bộ đếm là 7 tiếng quack vì tiếng honk của ngỗng không được decorator đếm.

Trang 552 đặt bài tập yêu cầu đăng ký observer trên một flock phải lan tới các flock con; phần test drive sau đó minh họa đúng luồng đăng ký này. Observer ghi nhận sự kiện và nguồn phát, còn `QuackCounter` chỉ đếm lời gọi quack: hai trách nhiệm này phối hợp nhưng không thay thế nhau.

Sơ đồ lớp ở trang 556–557 gom các quan hệ lại để ta đọc theo trách nhiệm. `DuckSimulator` phụ thuộc vào `AbstractDuckFactory`; `DuckFactory` và `CountingDuckFactory` tạo cùng nhóm sản phẩm nhưng chỉ factory thứ hai bọc từng duck bằng `QuackCounter`. `Quackable` yêu cầu hành vi `quack()`, còn `QuackObservable` bổ sung khả năng đăng ký và gửi thông báo. Các duck, `GooseAdapter`, `Flock` và `QuackCounter` đều giữ contract `Quackable`: adapter bọc `Goose`, flock bọc danh sách con, decorator bọc một duck. `Observable` gom danh sách observer; `Quackologist` là một observer cụ thể. Sơ đồ cũng cho thấy `GooseAdapter`, `Flock` và `QuackCounter` vẫn cung cấp các thao tác observer để giữ contract mở rộng của `Quackable`, dù mỗi loại nối hành vi đó khác nhau. Hãy đọc hình để lần theo chỗ tạo, bọc và chuyển tiếp hành vi; đây không phải danh sách lớp cần sao chép vào mọi hệ thống.

Các pattern không được xếp cạnh nhau cho đẹp. Mỗi pattern xử lý một trở ngại mà thiết kế trước đó vừa bộc lộ. Decorator khiến ta có thể quên bọc một con vịt, nên factory gom việc tạo và bọc vào một nơi. Khi đàn chứa đàn con, `Flock.quack` dùng iterator để duyệt từng phần tử; observer đăng ký với một đàn được chuyển tiếp tới các phần tử bên trong. Cùng một contract giúp caller gọi một con và cả đàn qua cùng một điểm.

Kết quả có nhiều pattern phối hợp, nhưng phần hỏi đáp ở trang 554 nói rõ đây vẫn chỉ là các pattern cùng làm việc, chưa phải compound pattern. **Compound pattern** kết hợp từ hai pattern trở lên thành lời giải tổng quát có thể dùng lại cho một vấn đề lặp lại; sách lấy MVC làm ví dụ về compound pattern được dùng lặp lại. Duck Simulator chủ yếu là bài tập để ta nhìn thấy cách ghép nối. Đừng thêm pattern chỉ để có pattern: nếu bài toán không cần các lớp trung gian đó, thiết kế có thể trở nên quá tay.

## Composite cho thấy độ an toàn và độ trong suốt có thể đổi chỗ

`Flock` triển khai cùng contract với từng con vịt, nên client có thể gọi `quack` mà không cần biết đang cầm một con hay một đàn. Đó là độ trong suốt của Composite. Nhưng sách chỉ đặt phương thức `add` trên `Flock`, không đặt nó trên mọi `Quackable`. Vì thế, ta không thể vô tình yêu cầu một con vịt lá thêm con khác vào bên trong.

Đổi lại, nơi tạo đàn phải biết nó đang có `Flock` để gọi `add`. Nếu đặt thao tác quản lý con lên contract chung, client dùng cùng bề mặt với mọi node nhưng có thể gọi thao tác vô nghĩa trên node lá. Nếu tách thao tác đó khỏi contract chung, thiết kế an toàn hơn nhưng caller phải biết đâu là composite. Không có lựa chọn nào miễn phí: hãy quyết định call site cần đối xử đồng nhất tới đâu và sai lầm nào nên bị ngăn từ lúc biên dịch.

Trong Go, bài học này thường dẫn tới các interface nhỏ theo hành vi mà consumer cần. Interface mà service tiêu thụ nên nêu đúng thao tác service dùng. Đừng thêm `AddChild` vào contract chung chỉ để mọi thành phần có cùng bề mặt. Go xác định interface qua method set, nhưng việc dùng interface vẫn là quyết định thiết kế: nó tạo thêm hợp đồng mà người đọc phải hiểu.

## MVC tách nơi nhận thao tác khỏi nơi quyết định dữ liệu

Sách dùng trình phát nhạc để giới thiệu ba vai trò:

- **Model** giữ state, dữ liệu và logic ứng dụng; nó cung cấp cách đọc hoặc thay đổi state.
- **View** trình bày state cho người dùng và chuyển tiếp thao tác của họ.
- **Controller** hiểu thao tác đó có nghĩa gì đối với ứng dụng, gọi model tương ứng và có thể yêu cầu view đổi trạng thái giao diện.

Sách đặt MVC trong bối cảnh giao diện đồ họa: view thường là các control để hiển thị hoặc sửa dữ liệu, còn model giữ dữ liệu và logic để có thể dùng với nhiều cách trình bày. Controller nối hành động của người dùng với model và view; nếu mọi màn hình phải tự viết lại phần đồng bộ dữ liệu, lớp nối này dễ thành nhiều mã lặp và gắn chặt với giao diện. Data binding có thể nối một thuộc tính của model với thuộc tính của view để giảm phần dây nối thủ công. Nó tự động hóa một phần việc đồng bộ, chứ không làm mất ranh giới trách nhiệm giữa ba vai trò.

Ví dụ của sách là trình phát nhạc: người dùng có thể thêm bài, quản lý playlist, đổi tên track và phát nhạc; model giữ danh mục cùng trạng thái phát như bài hiện tại và thời lượng, còn giao diện hiển thị thông tin đó. Sơ đồ kế tiếp rút gọn tương tác thành năm mũi tên để ta theo dõi hành động qua view, controller và model rồi quay lại phần trình bày.

Hãy lần theo nút Play. Người dùng nhấn nút trên view; view chuyển thao tác cho controller; controller diễn giải đó là yêu cầu phát bài hát; model bắt đầu phát và đổi state; model thông báo state đã thay đổi; view đọc state cần hiển thị rồi cập nhật màn hình. Controller có thể yêu cầu view bật hoặc tắt một nút, nhưng không thay model làm chủ dữ liệu.

Mỗi mũi tên trong luồng này trả lời một câu hỏi cụ thể:

| Bước | Ai gọi ai? | Vì sao? |
| --- | --- | --- |
| 1 | Người dùng tác động lên view | View là nơi nhận thao tác hiển thị |
| 2 | View báo thao tác cho controller | View không tự quyết định quy tắc của hành động |
| 3 | Controller yêu cầu model thay đổi | Controller đổi input thành một lệnh có ý nghĩa |
| 4 | Model thông báo state đã đổi | Observer giúp model không phụ thuộc vào một view cụ thể |
| 5 | View đọc state từ model và trình bày | View lấy đúng dữ liệu cần để hiển thị |

### Câu hỏi thường gặp giúp nhìn rõ ranh giới của MVC

Controller xử lý **hành vi gắn với view**: nó diễn giải thao tác của người dùng rồi chọn lệnh phù hợp trên model. Nó không thay model nắm dữ liệu và logic ứng dụng. Trong ví dụ DJ, controller có thể hiểu nút “tăng BPM” là đọc giá trị hiện tại rồi đặt giá trị mới; quy tắc nào làm một mức BPM hợp lệ vẫn thuộc logic ứng dụng. Từ “state” ở đây chỉ trạng thái nói chung, không đồng nghĩa với State Pattern.

Sách cũng thừa nhận chữ **Model** trong tên MVC khá rộng và dễ gây khó hiểu. Tên gọi được giữ lại vì mô hình cần một vai trò bắt đầu bằng chữ M để chỉ nơi nắm dữ liệu, trạng thái và logic ứng dụng.

Controller có thể trông giống một Mediator ở chỗ nó điều phối view với model, nhưng sách chỉ dùng đây như một cách nhìn gần đúng: view không tự ghi state mà gửi thao tác qua controller; khi cần đọc, nó vẫn có thể hỏi model. Thông thường mỗi view có một controller instance, còn cùng một lớp controller có thể phục vụ nhiều view. Ví dụ DJ cho view tham chiếu rộng tới model để đơn giản hóa; trong thiết kế thật, có thể cấp một contract chỉ đọc hoặc một adapter chỉ bộc lộ phần API view cần.

Composite cũng dễ nhận ra hơn trong giao diện desktop, nơi panel, frame và button tạo thành cây thành phần. Sách lưu ý GUI toolkit như Swing có thể che cấu trúc nội bộ đó; trên web, trình duyệt cũng dựng giao diện từ markup nhưng framework phân chia MVC khác nhau giữa browser/server. Vì vậy không nên ép mọi ứng dụng web phải có cùng một sơ đồ MVC.

Giao diện DJ tách thành hai cửa sổ: một cửa sổ xem BPM hiện tại và thanh nhịp đập, cửa sổ kia chứa ô nhập BPM, nút Set, nút tăng/giảm và menu Start/Stop/Quit. Trong listing đầy đủ, hai cửa sổ vẫn thuộc cùng một lớp `DJView`; sách tách phần tạo view và phần tạo controls ra hai đoạn để dễ đọc. Ban đầu nhãn hiển thị `offline`, thanh nhịp ở mức 0, Start bật và Stop tắt. Các lựa chọn Start/Stop cùng nút BPM chuyển thao tác tới controller; Quit kết thúc tiến trình. Cách chia này giúp phân biệt phần quan sát state với phần gửi lệnh thay đổi state.

Trong ví dụ nhịp điệu của sách, BPM hiện là 119 và người dùng bấm tăng một nhịp để lên 120. View gọi controller. Controller đọc BPM hiện tại, yêu cầu model đặt 120. Model phát thông báo BPM mới; view đọc lại BPM và cập nhật nhãn. Một observer riêng nhận thông báo mỗi nhịp để làm thanh nhịp đập; ở 120 BPM, thanh này nhận nhịp mỗi nửa giây. Hai luồng thông báo khác nhau vì một view quan tâm đến nhịp vừa xảy ra, còn view kia quan tâm đến giá trị BPM. Bối cảnh DJ rộng hơn có thể đưa nhịp từ 95 lên 140 rồi hạ về 80; lượt 119→120 chỉ cô lập một thao tác để thấy luồng MVC.

Model có thể thông báo thay đổi tới view mà không biết view nào đang lắng nghe. View thường đọc state sau thông báo (mô hình pull); model cũng có thể gửi phần state mà observer quan tâm ngay trong thông báo (mô hình push). Push tránh một lần đọc bổ sung nhưng đòi hỏi chọn payload và xử lý việc các view quan tâm dữ liệu khác nhau; pull giữ notification gọn nhưng view cần đọc thêm và có thể nhìn thấy state mới hơn sự kiện đã kích hoạt nó. Chương nhắc lại rằng môi trường web có nhiều biến thể, nên đây là lựa chọn theo hợp đồng sự kiện và cách ứng dụng xử lý nhiều thay đổi, không có một quy tắc đúng cho mọi hệ thống.

### BeatModel tách lệnh điều khiển, truy vấn và hai loại sự kiện

Contract `BeatModelInterface` cho controller các lệnh `initialize()`, `on()`, `off()` và `setBPM(int)`. View hoặc controller có thể đọc state bằng `getBPM()`. Hai nhóm đăng ký riêng—`BeatObserver.updateBeat()` và `BPMObserver.updateBPM()`—phản ánh hai loại thay đổi khác nhau: observer thứ nhất nhận từng nhịp, observer thứ hai chỉ nhận khi BPM đổi. Nhờ vậy thanh nhịp không phải đoán thời điểm từ nhãn tốc độ, còn nhãn không phải cập nhật ở mọi xung âm thanh.

`BeatModel` triển khai contract này và `Runnable`. Nó giữ hai danh sách observer, BPM mặc định 90, clip âm thanh, một thread và cờ `stop`. `initialize()` mở file `clap.wav` theo thư mục làm việc hiện tại; nếu nạp clip lỗi, listing chỉ in lỗi rồi tiếp tục. `on()` đặt BPM về 90, báo observer BPM, tạo thread mới, xóa cờ dừng và chạy thread. Mỗi vòng `run()` phát clip từ đầu, báo `BeatObserver`, rồi ngủ khoảng `60.000 / BPM` mili giây. `setBPM()` lưu số được truyền vào và báo observer BPM; nó không kiểm tra giá trị. `off()` đưa clip về đầu, dừng âm thanh rồi đặt cờ để vòng lặp thoát. `getBPM()` chỉ trả field `bpm`.

Đăng ký observer chỉ thêm vào `ArrayList`; gỡ observer tìm phần tử bằng `indexOf()` rồi xóa một phần tử nếu tìm thấy. Vì danh sách cho phép trùng, đăng ký cùng observer nhiều lần có thể khiến nó nhận nhiều lần cập nhật; gọi remove một lần chỉ gỡ một lần đăng ký. Model phát thông báo bằng cách duyệt lần lượt từng danh sách, nên callback chạy đồng bộ ngay trong lời gọi thông báo.

Có một mâu thuẫn trong chính ví dụ: ghi chú cạnh `BeatModelInterface` ở trang 569 nói `getBPM()` trả 0 khi generator tắt, nhưng code đầy đủ ở trang 589 chỉ `return bpm`, còn `off()` không gán 0. Theo listing chạy được, BPM cuối cùng vẫn được trả sau khi dừng; nhánh “offline” của view vì thế không được kích hoạt bằng `off()` thông thường. Nên xem đây là sai khác giữa lời giải thích và code trong sách, không tự chọn một hành vi rồi coi cả hai đoạn đều khớp.

### Đọc code mẫu như ví dụ về vai trò, không như worker production

Code không đặt giới hạn cho BPM. Nếu nhập chuỗi không rỗng nhưng không phải số, `Integer.parseInt` làm listener lỗi; ô trống thì view tự chọn 90. Nếu model nhận BPM bằng 0, phép chia trong `60.000 / BPM` phát sinh exception; `catch (Exception)` rỗng nuốt lỗi rồi vòng lặp tiếp tục. BPM âm cũng không tạo thời gian ngủ hợp lệ. Đây là lý do phải xác thực input và giữ invariant BPM ở model/use-case, thay vì trông chờ giao diện.

Thread đọc cờ `stop` trong `run()`, còn thread giao diện ghi cờ trong `off()`; listing không dùng `volatile`, lock, interrupt hay join để đồng bộ và chờ worker kết thúc. `ArrayList` observer cũng không có bảo vệ đồng thời. Beat callback được gọi từ worker rồi cập nhật Swing component trực tiếp, thay vì đưa cập nhật về event-dispatch thread. Nếu nạp `clap.wav` thất bại, code chỉ in thông báo rồi có thể tiếp tục tới `playBeat()` với clip chưa sẵn sàng. Những chi tiết này không làm mất giá trị minh họa MVC/Observer, nhưng chúng có nghĩa đây là code dạy pattern chứ không phải cam kết an toàn về concurrency, lỗi hay vòng đời tài nguyên.

### View quan sát state rồi chuyển thao tác cho controller

`DJView` giữ tham chiếu tới cả model lẫn controller, đồng thời triển khai `ActionListener`, `BeatObserver` và `BPMObserver`. Khi BPM đổi, `updateBPM()` đọc lại `model.getBPM()` rồi cập nhật nhãn; khi có beat, `updateBeat()` đặt thanh nhịp về mức 100 để animation tự tạo xung. Đây là kiểu **pull**: model báo rằng state liên quan đã đổi, rồi view đọc giá trị cần trình bày. View không cần tự tạo nhịp hay tính BPM.

Hai cửa sổ trong hình không phải hai lớp view riêng. Sách chia code thành hai phần để dễ đọc, nhưng cả phần hiển thị BPM/thanh nhịp lẫn phần control vẫn nằm trong cùng lớp `DJView`.

Trong listing đầy đủ, `createView()` dựng cửa sổ hiển thị thanh nhịp và nhãn BPM; `createControls()` dựng cửa sổ điều khiển với ô nhập, Set, tăng/giảm và menu Start/Stop/Quit. Các listener chuyển thao tác sang controller, còn đóng một trong hai cửa sổ sẽ kết thúc tiến trình theo cấu hình `EXIT_ON_CLOSE`.

Phần controls cũng nằm trong `DJView`. Khi người dùng bấm Set, chuỗi số được phân tích rồi gửi qua `controller.setBPM(bpm)`; ô trống được quy về BPM 90. Chuỗi không rỗng nhưng sai định dạng không được bắt lỗi, và không có kiểm tra BPM nhỏ nhất/lớn nhất. Hai nút tăng/giảm lần lượt gửi `increaseBPM()` và `decreaseBPM()`. Các method bật/tắt menu chỉ đổi trạng thái control. Controller mới quyết định khi nào gọi chúng, dựa trên việc beat đang chạy hay đã dừng.

### Controller nối lệnh giao diện với thay đổi state

`ControllerInterface` khai báo năm lệnh mà view có thể gửi: `start()`, `stop()`, `increaseBPM()`, `decreaseBPM()` và `setBPM(int)`. `BeatController` triển khai contract này, giữ model và view, tạo hai phần giao diện, vô hiệu hóa Stop, bật Start rồi gọi `model.initialize()`. Khi Start được gọi, controller bật model và đổi trạng thái hai menu; khi Stop được gọi, nó tắt model rồi đảo lại trạng thái menu. Với nút tăng hoặc giảm, controller đọc BPM hiện tại, cộng hoặc trừ một rồi yêu cầu model đặt giá trị mới. Nút Set chuyển giá trị được nhập thẳng tới model.

Điểm quan trọng là view chỉ biết contract điều khiển, còn controller phối hợp model với trạng thái control. Trong ví dụ, controller là Strategy mà view gọi qua interface; đổi controller có thể đổi cách xử lý thao tác mà không phải viết lại phần hiển thị. Trình chạy thử chỉ tạo `BeatModel` rồi truyền nó vào `BeatController`; controller tự dựng view. Ví dụ cần file âm thanh `clap.wav` ở thư mục gốc của code để phát nhịp. Listing không đặt giới hạn tối thiểu/tối đa cho BPM, vì vậy không nên tự gán quy tắc đó cho controller.

Lượt chạy thử trong sách kiểm tra cả đường đi của sự kiện: bấm Start để model chạy và thấy controller khóa Start, mở Stop; nhập BPM hoặc tăng/giảm rồi quan sát nhãn đổi; theo dõi thanh nhịp do `BeatObserver` cập nhật; thử chỉnh tempo theo một bài nhạc; cuối cùng bấm Stop và xác nhận hai menu đổi trạng thái ngược lại. Đây là cách quan sát View, Controller, Model và Observer phối hợp, không phải một bài kiểm tra giới hạn BPM.

## Observer, Strategy và Composite phối hợp thành MVC

Sách giải thích MVC như một compound pattern gồm ba pattern quen thuộc:

1. **Observer** nối model với các đối tượng quan tâm tới thay đổi. Model phát thông báo nhưng không giữ phụ thuộc cụ thể vào từng view.
2. **Strategy** nối view với controller. View giao việc diễn giải thao tác cho controller; có thể thay controller để đổi hành vi điều khiển mà không viết lại phần trình bày.
3. **Composite** tổ chức cây thành phần giao diện. View trên cùng cập nhật một nhóm panel, button và label như một cấu trúc; caller không phải tự duyệt từng widget.

Đây là lý do MVC có thể tái sử dụng một model với nhiều cách trình bày. Model không cần biết một view là cửa sổ, biểu đồ hay giao diện khác. Controller phân định thao tác của mỗi view; Observer báo state thay đổi; mỗi view lấy state nó cần.

Trang 571 gợi ý hai view khác dùng chung BeatModel: một màn trình diễn ánh sáng phản ứng với từng nhịp, và một nhãn chữ suy ra thể loại nhạc từ BPM như ambient, downbeat hoặc techno. View thứ nhất quan tâm BeatObserver; view thứ hai có thể đọc BPM khi nhận thông báo BPMObserver. Model phát sự kiện theo contract, còn mỗi view tự chọn cách trình bày phù hợp.

### Adapter giúp tái dùng view, nhưng không tạo thao tác model không hỗ trợ

Adapter có thể xuất hiện cạnh MVC khi model mới có contract khác. `HeartModel` đọc nhịp qua `getHeartRate()`, còn `DJView` mong `getBPM()`. `HeartAdapter` triển khai `BeatModelInterface`, giữ `HeartModel`, đổi lời gọi `getBPM()` thành `getHeartRate()` và chuyển tiếp đăng ký/gỡ đăng ký hai loại observer. `HeartController` sau đó truyền adapter cho view cũ. View có thể được tái dùng vì contract mà nó nhìn thấy vẫn là contract về beat; adapter không làm cho hai model trở thành cùng một loại.

Nhịp tim không có các thao tác bật/tắt hay đặt BPM như máy phát beat. Vì vậy adapter để `initialize()`, `on()`, `off()` và `setBPM()` thành no-op; các method tương ứng của `HeartController` cũng không làm gì. `HeartModel` vẫn phát cả thông báo BPM lẫn beat khi nhịp tim thay đổi tự nhiên, nên view có thể hiển thị khoảng 68 BPM và làm thanh nhịp đập theo observer. Start/Stop bị vô hiệu hóa, nhưng Set và tăng/giảm vẫn hiện dù bấm vào không đổi gì. Sách dùng chính điểm này để chỉ ra view có thể chỉnh lại. Đây là giới hạn được cố ý để minh họa khả năng tái sử dụng view, không phải hành vi tốt cho sản phẩm: hãy ẩn/vô hiệu hóa thao tác không hợp lệ hoặc trả kết quả lỗi rõ ràng, thay vì để người dùng tưởng yêu cầu đã chạy.

### HeartModel tự tạo biến thiên; adapter không thêm năng lực điều khiển

`HeartTestDrive` tạo `HeartModel` rồi truyền nó vào `HeartController`. Contract của mô hình tim chỉ có `getHeartRate()` cùng các thao tác đăng ký và gỡ hai loại observer. Constructor đặt `time=1000` mili giây, khởi tạo bộ sinh số ngẫu nhiên, tạo thread và chạy thread ngay. Listing cũng khai báo `bpm=90`, nhưng getter không đọc field này: `getHeartRate()` tính `60000 / time`. Vì vậy, nếu đọc trước khi vòng lặp thay đổi `time`, giá trị là 60 BPM; không nên coi field `bpm=90` là giá trị getter trả về.

Mỗi vòng lặp chọn độ lệch thời gian từ 0 đến 9 mili giây rồi chọn dấu cộng hoặc trừ. Mô hình đổi độ lệch đó thành BPM nguyên bằng `60000 / (time + change)`, chỉ chấp nhận kết quả lớn hơn 50 và nhỏ hơn 120, rồi mới cập nhật `time`. Mỗi lần chấp nhận, nó báo `BeatObserver`; chỉ khi BPM nguyên khác lần thông báo trước, nó cập nhật `lastRate` và báo `BPMObserver`. Vì thế “có nhịp” và “tốc độ hiển thị đổi” là hai sự kiện khác nhau. Con số khoảng 68 BPM trong demo là trạng thái của bộ mô phỏng đang chạy, không phải giá trị được bảo đảm.

Thread bắt đầu ngay trong constructor và vòng lặp không có điều kiện dừng. Do đó mô hình có thể phát sự kiện trước khi view kịp đăng ký observer; đây là hệ quả có thể xảy ra từ thứ tự lắp ráp, không phải một bảo đảm của sách. Hai danh sách observer là `ArrayList` không đồng bộ; thread còn ngủ theo `time` và nuốt exception bằng `catch` rỗng. Mã mẫu không có cơ chế dừng hoặc giải phóng thread. Đây là các giới hạn suy ra từ listing, nên một ứng dụng thật cần có vòng đời rõ ràng, cách hủy thread, đồng bộ state và chuyển cập nhật Swing về event-dispatch thread.

Listing `HeartController` ở trang kế tiếp làm rõ giới hạn của adapter: constructor lắp view, nhưng `start()`, `stop()`, tăng/giảm BPM và `setBPM()` đều để trống. Vì vậy các nút Set và tăng/giảm còn nhìn thấy không chỉ không được hỗ trợ bởi `HeartModel`; controller của demo cũng không thực hiện chúng. Adapter làm hai contract giao tiếp được ở phần đọc và đăng ký sự kiện, chứ không thể biến một mô hình chỉ đọc thành nguồn có thể điều khiển.

## “Model” của MVC không có nghĩa là struct Go phải chứa nghiệp vụ

Từ **model** dễ gây nhầm vì mỗi kiến trúc dùng nó với phạm vi khác nhau. Trong mô tả MVC của sách, model là phần giữ state và logic ứng dụng. Nhưng trong codebase Go, package `model`, `entity` hoặc struct request/response có thể chỉ là dữ liệu. Quy tắc của repository này yêu cầu model/entity/DTO struct giữ field, tag và accessor tầm thường; validation, chuyển trạng thái, tính toán và gọi service nằm ở service/use-case/handler.

Vì vậy, ta không cần chép nguyên sơ đồ lớp Java để tuyên bố đã có MVC. Hãy ánh xạ **vai trò** theo trách nhiệm:

| Ý niệm trong MVC | Một cách ánh xạ vào backend Go | Trách nhiệm |
| --- | --- | --- |
| Controller | HTTP handler hoặc transport adapter | Đọc path, query, body; chuyển input thành lời gọi use-case; đổi kết quả thành status và response |
| Model theo nghĩa ứng dụng | Use-case/service cùng các phụ thuộc nghiệp vụ | Áp dụng quy tắc, quyết định kết quả và phối hợp repository/client |
| Model data | Struct dữ liệu thuần | Mang giá trị giữa các ranh giới; không tự điều phối nghiệp vụ |
| View | HTML renderer hoặc bộ dựng response JSON | Chọn representation trả cho caller |
| Observer | Cơ chế thông báo khi thật sự có nhiều consumer cần theo dõi state | Cập nhật view/consumer cần nhận thay đổi; không bắt buộc trong request-response đơn giản |

Đây là ánh xạ tư duy, không phải tiêu chuẩn buộc mọi framework phải dùng đúng tên package trong bảng. HTTP handler có thể được gọi là controller trong một framework và route handler trong framework khác. Điều quan trọng là biết đoạn nào dịch giao thức, đoạn nào quyết định nghiệp vụ và đoạn nào tạo representation.

## Theo một request qua handler, service và dữ liệu thuần

Giả sử client gửi:

~~~http
POST /orders
Content-Type: application/json

{"customer_id":"cus-17","items":[{"product_id":"tea-4","quantity":2}]}
~~~

Ta muốn tạo đơn hàng, yêu cầu ít nhất một mặt hàng, mã sản phẩm có giá trị và số lượng dương. Dữ liệu đi qua các ranh giới sau:

~~~text
HTTP request
  -> OrderHandler: decode và ánh xạ request
  -> OrderService: kiểm tra quy tắc tạo đơn
  -> OrderStore: lưu đơn
  <- OrderService trả dữ liệu Order
  <- OrderHandler dựng JSON và HTTP status
HTTP response
~~~

Ví dụ Go tập trung vào luồng. `Order` và `CreateOrderInput` là dữ liệu thuần; quy tắc nằm ở `OrderService`. Interface lưu trữ được định nghĩa tại nơi service sử dụng nó.

~~~go
package orders

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
)

var ErrInvalidOrder = errors.New("invalid order")

type OrderItemRequest struct {
	ProductID string `json:"product_id"`
	Quantity  int    `json:"quantity"`
}

type OrderItem struct {
	ProductID string
	Quantity  int
}

type CreateOrderRequest struct {
	CustomerID string             `json:"customer_id"`
	Items      []OrderItemRequest `json:"items"`
}

type CreateOrderInput struct {
	CustomerID string
	Items      []OrderItem
}

type Order struct {
	ID         string      `json:"id"`
	CustomerID string      `json:"customer_id"`
	Items      []OrderItem `json:"items"`
}

type OrderStore interface {
	Create(context.Context, CreateOrderInput) (Order, error)
}

type OrderService struct {
	store OrderStore
}

func NewOrderService(store OrderStore) *OrderService {
	return &OrderService{store: store}
}

func (s *OrderService) Create(
	ctx context.Context,
	input CreateOrderInput,
) (Order, error) {
	if input.CustomerID == "" || len(input.Items) == 0 {
		return Order{}, ErrInvalidOrder
	}
	for _, item := range input.Items {
		if item.ProductID == "" || item.Quantity <= 0 {
			return Order{}, ErrInvalidOrder
		}
	}
	return s.store.Create(ctx, input)
}

type OrderHandler struct {
	service *OrderService
}

func NewOrderHandler(service *OrderService) OrderHandler {
	return OrderHandler{service: service}
}

func (h OrderHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	var request CreateOrderRequest
	if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
		http.Error(w, "invalid JSON body", http.StatusBadRequest)
		return
	}

	items := make([]OrderItem, len(request.Items))
	for i, item := range request.Items {
		items[i] = OrderItem{
			ProductID: item.ProductID,
			Quantity:  item.Quantity,
		}
	}
	input := CreateOrderInput{
		CustomerID: request.CustomerID,
		Items:      items,
	}
	order, err := h.service.Create(r.Context(), input)
	if errors.Is(err, ErrInvalidOrder) {
		http.Error(w, "order must contain valid items", http.StatusBadRequest)
		return
	}
	if err != nil {
		http.Error(w, "could not create order", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	if err := json.NewEncoder(w).Encode(order); err != nil {
		log.Printf("encode order response: %v", err)
	}
}
~~~

Khi khởi động ứng dụng, composition root tạo implementation của `OrderStore`, truyền nó cho `OrderService`, rồi gắn service vào `OrderHandler` và đăng ký handler với router. Quyết định dùng PostgreSQL hay implementation khác nằm ở điểm lắp ráp đó. Ví dụ để handler giữ con trỏ tới service cụ thể vì hiện chỉ có một service ổn định; thêm interface giữa handler và service chỉ để thay bằng fake có thể làm luồng khó lần hơn mà chưa mang lại lợi ích rõ.

Ví dụ này tập trung vào ranh giới MVC nên chưa phải handler production hoàn chỉnh. Một API thật còn cần quyết định giới hạn kích thước body, có từ chối field JSON lạ hoặc dữ liệu theo sau không, trả lỗi theo hợp đồng công khai nào, và có cần xác thực, phân quyền, idempotency hay ràng buộc giao dịch hay không. Những quyết định đó phụ thuộc API và nghiệp vụ; chúng không tự xuất hiện chỉ vì ta chia code thành handler, service và store.

Truy vết request hợp lệ:

1. Handler nhận HTTP request và giải mã JSON. JSON sai cú pháp nhận trạng thái 400 Bad Request; service chưa được gọi.
2. Handler ánh xạ DTO giao thức sang input mà use-case hiểu. Nó không quyết định đơn hợp lệ hay không.
3. Service kiểm tra mã khách hàng, danh sách hàng và số lượng. Nếu điều kiện sai, service trả ErrInvalidOrder trước khi gọi store.
4. Nếu hợp lệ, service truyền context và input sang store. Store tạo bản ghi rồi trả Order.
5. Handler đổi kết quả thành response 201 Created với JSON.

Thay quantity bằng 0 thay vì 2. JSON vẫn hợp lệ, nên handler vẫn gọi service. Service phát hiện số lượng không dương, trả lỗi domain; store không được gọi và client nhận trạng thái 400. Nếu đặt điều kiện này trong `OrderHandler`, một transport khác như gRPC hoặc job nền có thể bỏ sót nó. Nếu đặt nó trong method của struct `Order`, ta trộn quy tắc/use-case với kiểu dữ liệu, trái với cách tổ chức của repository này.

Code ghi log lỗi encode vì status đã được gửi thì handler không thể biến response thành một mã lỗi HTTP mới. Ứng dụng có thể ghi nhận lỗi ghi response qua log hoặc metric; một response DTO riêng cũng hữu ích nếu dữ liệu nội bộ không nên xuất hiện công khai. Những việc đó thuộc ranh giới representation; chúng không biến handler thành nơi đặt quy tắc đơn hàng.

## Luồng HTTP không phải lúc nào cũng là MVC desktop

Trong giao diện desktop, view tồn tại lâu và có thể đăng ký observer để nhận nhiều thay đổi theo thời gian. Một request HTTP thường sống trong một lượt gọi: handler nhận input, use-case thực hiện công việc, server gửi response rồi kết thúc request. Không cần thêm Observer nếu một caller chỉ chờ kết quả đó. Nếu nhiều consumer thật sự cần phản ứng sau khi request kết thúc, đó là cơ chế sự kiện riêng, không phải thứ phải nhét vào mọi handler.

Chương sách cũng nói cách đặt Model, View và Controller trên web thay đổi theo kiến trúc. Với server-rendered hoặc thin client, phần lớn việc điều khiển và tạo view có thể ở server; với single-page app, nhiều phần view/controller nằm trong browser; mô hình lai chia trách nhiệm giữa client và server. Tên MVC trong framework không đảm bảo mọi framework có cùng luồng hay cùng quyền truy cập giữa các thành phần.

Để minh họa sự đa dạng đó, ấn bản này nêu Spring Web MVC, Django, ASP.NET MVC, AngularJS, EmberJS, JavaScriptMVC và Backbone. Đây là các ví dụ được sách nhắc tới, không phải bảng xếp hạng hay khuyến nghị framework hiện nay.

Controller cũng không phải nơi chứa toàn bộ nghiệp vụ. Nó có thể hiểu rằng nút “tăng một BPM” cần đọc BPM hiện tại rồi yêu cầu model đặt giá trị mới; nhưng quy tắc ứng dụng quyết định BPM nào hợp lệ thuộc về model/application logic. Trong backend Go, handler có thể đổi POST thành lệnh CreateOrder, nhưng service mới quyết định đơn nào được tạo. Middleware xác thực có thể xác định caller là ai; quyền trên đơn cụ thể vẫn cần kiểm tra tại policy/use-case đáng tin cậy.

Controller có thể quan sát model nếu cần phản ứng với state ảnh hưởng giao diện. View có thể đọc state qua API chỉ đọc, trong khi quyền sửa được giới hạn ở controller hoặc API khác. Chương thừa nhận ví dụ DJ trao cho view một reference model rộng để đơn giản hóa. Trong hệ thống thật, hãy cấp cho mỗi bên đúng contract nó cần; nếu view gọi được mọi method làm đổi state thì sự tách trách nhiệm chỉ còn trên sơ đồ.

## MVC nằm trong một bộ công cụ thiết kế rộng hơn

Phần tổng kết đặt MVC cạnh những nguyên tắc đã xuất hiện xuyên suốt sách. MVC được gọi là **compound pattern** vì ghép nhiều pattern thành lời giải có thể dùng lại cho vấn đề lặp lại: Observer giúp model báo thay đổi mà không phụ thuộc view; Strategy cho phép thay cách controller xử lý thao tác; Composite tổ chức giao diện thành cây thành phần. Khi model khác contract, Adapter giúp view và controller hiện có tiếp tục dùng được contract mong đợi.

Trang toolbox nhắc lại các nguyên tắc thiết kế: đóng gói phần hay thay đổi; ưu tiên composition hơn inheritance; lập trình theo interface thay vì implementation; giữ các đối tượng tương tác ít phụ thuộc nhau; mở rộng được mà hạn chế sửa đổi; phụ thuộc abstraction thay vì lớp cụ thể; chỉ trò chuyện với những đối tượng mình thực sự cần; để thành phần cấp cao gọi lại thành phần cấp thấp khi phù hợp; và cho mỗi lớp một lý do chính để thay đổi. Đây là các câu hỏi để đánh giá ranh giới và chi phí của thiết kế, không phải checklist bắt buộc phải áp dụng máy móc.

Trang này cũng gom bốn nền tảng hướng đối tượng—abstraction, encapsulation, polymorphism và inheritance—thành nhóm kiến thức cần nhận ra khi đọc các pattern. MVC không thay thế những nền tảng đó; nó phối hợp chúng với Observer, Strategy, Composite và đôi khi Adapter để tạo một luồng hoàn chỉnh.

## Nhận ra khi pattern làm thiết kế nặng hơn

Một cấu trúc đang gánh quá nhiều pattern thường lộ ra qua chi phí lần theo:

- Một thao tác đơn giản phải đi qua nhiều wrapper mà mỗi lớp chỉ chuyển tiếp một lời gọi.
- Một thay đổi nhỏ buộc sửa hàng loạt adapter, factory, interface và handler không còn vai trò độc lập.
- Client phải hiểu nhiều kiểu cụ thể để gọi các thao tác thuộc cùng contract.
- Mỗi bài kiểm tra phải dựng cả một mạng object chỉ để kiểm tra một quy tắc.
- Có method no-op, method không có ý nghĩa ở một số implementation, hoặc tên pattern che việc chưa rõ ai sở hữu quyết định.

Đây là tín hiệu để hỏi lại: pattern nào bảo vệ một invariant? Trách nhiệm nào đổi vì lý do khác? Có nhiều implementation thật sự cần thay thế không? Nếu bỏ một abstraction mà luồng dễ đọc hơn và ranh giới vẫn đúng, abstraction đó chưa trả được chi phí của nó. Một hàm cụ thể gọi service có thể tốt hơn framework MVC tự chế.

Sách cố ý phóng đại bài đàn vịt để ta nhìn thấy sự phối hợp. Sách không khuyên lắp Adapter, Decorator, Factory, Composite và Observer vào mọi ứng dụng. Bắt đầu từ yêu cầu và thay đổi dự kiến, chọn ranh giới phù hợp, rồi chỉ thêm pattern khi nó giải một vấn đề lặp lại mà code hiện tại thực sự có.

## Tự kiểm tra: một lớp đang gánh quá nhiều pattern có dấu hiệu gì?

Hãy nghĩ về handler tạo đơn hàng ở trên. Nếu handler tự decode JSON, kiểm tra tồn kho, tính giảm giá, lưu DB, gửi email, phát sự kiện và dựng response, có thể thấy các dấu hiệu: nó đổi vì nhiều lý do, nhánh nghiệp vụ khó gọi từ transport khác, bài kiểm tra phải thay nhiều phụ thuộc và thứ tự side effect khó nhìn ra. Cách sửa không phải thêm pattern theo danh sách. Trước hết, đưa quy tắc tạo đơn và việc phối hợp repository vào service/use-case, giữ handler làm cầu nối HTTP, và chỉ thêm event hoặc adapter khi có nhu cầu thật.

Nếu một lớp có một controller, ba factory, bốn decorator và năm interface nhưng mọi request đều dùng một implementation, điều đó chưa tự động là sai. So chi phí đọc, thay đổi và kiểm tra với lợi ích nhận được. Câu hỏi quyết định là ranh giới có làm thay đổi dễ hiểu hơn hay chỉ thêm chỗ phải lần theo.

## Đọc tiếp

- [Interface trong Go](/vi/notes/go/interfaces/)
- [Xử lý lỗi trong Go](/vi/notes/go/errors/)
- [Lắp interface consumer và nối dependency](/vi/notes/go/consumer-interfaces-and-dependency-wiring/)

### Nguồn

- *Head First Design Patterns, Second Edition*, chương 12, PDF tr. 531–600.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments): interface thường thuộc package tiêu thụ nó; context được truyền tường minh; lỗi phải được xử lý hoặc trả về.
- [Go language specification](https://go.dev/ref/spec): việc implement interface được xác định qua method set.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html): ưu tiên rõ ràng, đơn giản và tránh abstraction không cần thiết. Đây là hướng dẫn phong cách, không phải quy tắc ngôn ngữ.
- [Go release history](https://go.dev/doc/devel/release): kiểm tra lại interface/method-set claims theo đặc tả Go 1.27.4 ngày 27/11/2026.

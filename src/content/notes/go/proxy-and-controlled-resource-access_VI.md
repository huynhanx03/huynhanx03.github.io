---
title: "Proxy và kiểm soát truy cập tài nguyên"
category: "Go"
tags: ["golang", "proxy-pattern", "authorization", "caching", "remote-access"]
description: "Tìm hiểu remote, virtual, protection và caching proxy; theo dõi lời gọi qua proxy, rồi thiết kế đường đọc tài liệu trong Go sao cho quyền, cache và lỗi từ mạng có ranh giới rõ."
updated: 2026-11-27
translationKey: "go/proxy-and-controlled-resource-access"
---

Một thư viện ảnh có thể có hàng nghìn ảnh, nhưng người đọc chỉ mở vài ảnh trong một phiên. Nếu tải toàn bộ ngay khi mở trang, ứng dụng tốn băng thông và phải chờ cả những ảnh có thể không bao giờ được xem. Cùng lúc đó, một dịch vụ tài liệu có thể giữ bản nội dung ở máy khác và phải kiểm tra mỗi người dùng chỉ được đọc tài liệu họ có quyền xem. Hai bài toán trông khác nhau, nhưng đều đặt ra một câu hỏi: ta muốn caller chạm đến tài nguyên thật vào lúc nào, qua con đường nào và với quyền gì?

Chương 11 của *Head First Design Patterns* trả lời bằng Proxy. Sách đi từ máy bán kẹo được gọi qua mạng, qua ảnh chỉ tải khi cần, rồi tới đối tượng có setter được giới hạn theo vai trò. Bài này theo cùng mạch, sau đó chuyển sang Go và một dịch vụ đọc tài liệu. Ví dụ Go là phần minh họa được suy luận, chưa chạy. Bạn nên biết [function](/vi/notes/go/functions/), [xử lý lỗi](/vi/notes/go/errors/) và [interface](/vi/notes/go/interfaces/).

## Bắt đầu từ câu hỏi ai được chạm vào tài nguyên và khi nào

Giả sử client cần gọi `Read` trên một tài liệu. Tài liệu có thể đã nằm trong bộ nhớ, đang ở database, cần tải qua mạng, hoặc người gọi không có quyền đọc. Nếu client phụ thuộc trực tiếp vào cách tạo và nơi lưu tài liệu, mỗi thay đổi ở những chi tiết đó sẽ lan ra client. Ta muốn giữ cách client yêu cầu một thao tác ổn định, nhưng có một đối tượng trung gian quyết định việc truy cập tiếp diễn thế nào.

Sách gọi đối tượng trung gian đó là **Proxy**: một đại diện hoặc placeholder đứng trước một subject để kiểm soát quyền truy cập tới nó. Trong sơ đồ chung, `Subject` là contract mà client gọi; `RealSubject` thực hiện công việc chính; `Proxy` cũng đáp ứng contract đó và quyết định chuyển tiếp, trì hoãn, từ chối hoặc phục vụ yêu cầu theo cách khác. Proxy đôi khi giữ tham chiếu tới subject thật; đôi khi subject còn chưa được tạo, hoặc ở một máy khác.

Điều khiến proxy hữu ích không phải là nó bọc một object theo nghĩa vật lý. Điểm chung của các biến thể trong sách là proxy chặn lời gọi mà client định gửi tới subject. Nhờ có một điểm trung gian, client không cần tự xử lý kết nối mạng, quá trình tạo tài nguyên tốn kém, hay quy tắc ai được gọi phương thức nào.

Định nghĩa ngắn gọn của sách là: **Proxy cung cấp một đại diện hoặc placeholder cho object khác để kiểm soát quyền truy cập tới object đó.** Sơ đồ lớp tổng quát có ba vai trò:

| Vai trò | Trách nhiệm |
| --- | --- |
| `Subject` | Hợp đồng mà client gọi; cả proxy lẫn object thật cùng đáp ứng hợp đồng này. |
| `RealSubject` | Object thực hiện công việc chính. |
| `Proxy` | Nhận lời gọi thay mặt object thật, rồi quyết định chuyển tiếp, trì hoãn, từ chối hoặc xử lý truy cập theo cách khác. Proxy thường giữ tham chiếu tới `Subject`; trong một số biến thể, nó còn chịu trách nhiệm tạo hoặc quản lý vòng đời object thật. |

Vì cùng đáp ứng `Subject`, client có thể dùng proxy ở nơi trước đó dùng `RealSubject` mà không cần biết lớp cụ thể. Remote proxy kiểm soát đường đi tới object ở xa; virtual proxy kiểm soát thời điểm tạo tài nguyên đắt; protection proxy kiểm soát quyền gọi. Điểm giống nhau là **mục đích kiểm soát truy cập**, không phải việc mọi proxy đều phải có cùng cơ chế bên trong.

## Remote proxy đại diện cho đối tượng đang ở một tiến trình khác

Trong ví dụ máy bán kẹo, CEO muốn một `GumballMonitor` xem vị trí, số kẹo và trạng thái của nhiều máy. Bản đầu tiên gọi trực tiếp `getLocation`, `getCount` và `getState` trên object máy bán kẹo. Điều đó chỉ có nghĩa khi monitor chạy cùng tiến trình với các máy. Khi máy nằm ở nhiều thành phố, monitor cần một cách nói chuyện qua mạng.

Sách trước hết làm một monitor **local** để có đường cơ sở. `GumballMachine` nhận thêm `location` trong constructor, lưu field đó và cung cấp `getLocation()`. `GumballMonitor` giữ tham chiếu tới một máy, còn `report()` in vị trí, số kẹo qua `getCount()` và state qua `getState()`. Test driver nhận location cùng inventory từ command line, tạo máy rồi tạo monitor. Ví dụ chạy với `Austin 112` in ra Austin, 112 gumball và `waiting for quarter`. Mọi thứ vẫn nằm cùng JVM; bước này chỉ chứng minh report có thể đọc ba thông tin cần thiết.

CEO sau đó yêu cầu xem các máy từ xa. Nếu monitor vẫn giữ tham chiếu trực tiếp tới object máy, nó chỉ làm việc trong cùng heap. Ý tưởng của remote proxy là đặt một object thay mặt máy ngay cạnh monitor: monitor tiếp tục gọi method trên đại diện local, còn đại diện đó chuyển request tới máy thật ở một JVM hoặc địa chỉ khác.

Sách dùng Java RMI để làm rõ các bộ phận trong một remote call. Client helper được gọi là **stub**; phần server trong sơ đồ được gọi là **skeleton**. Khi monitor gọi `getState`, stub đóng gói tên method cùng tham số rồi gửi qua mạng. Phía server nhận request, tìm method và object đích, gọi máy thật; kết quả được đóng gói và gửi ngược để stub trả lại cho monitor. Phần hỏi đáp ở PDF p.478, trong work order R0471, làm rõ đây là mô hình giải thích: phiên bản RMI mà sách trình bày không dùng một skeleton riêng; runtime dispatch trực tiếp tới remote service bằng reflection, còn client stub được tạo động bằng Java Dynamic Proxy.

Monitor đổi kiểu field từ `GumballMachine` cụ thể sang `GumballMachineRemote` và lấy proxy qua lookup. Phần báo cáo gần như giữ cách gọi cũ, nhưng giờ phải xử lý `RemoteException`. Khi chương trình server khởi động, ví dụ phải mở registry, tạo service, export service rồi đăng ký tên để client lookup. Các kiểu đi qua RMI cần biểu diễn được qua ranh giới mạng; sách phải đánh dấu trạng thái `Serializable`, và tránh serialize ngược tham chiếu tới toàn bộ máy bằng cách đánh dấu field phù hợp là `transient`.

RMI detour trình bày bốn bước phía service. Trước hết, định nghĩa remote interface kế thừa `java.rmi.Remote`; mỗi method remote khai báo `RemoteException`, vì lời gọi có thể lỗi do mạng hoặc I/O. Tham số và kết quả phải là kiểu nguyên thủy hoặc có thể serialize. Tiếp theo, lớp implementation vừa implement interface đó vừa kế thừa `UnicastRemoteObject`; ví dụ khai báo `serialVersionUID`, constructor không tham số khai báo `RemoteException`, rồi `Naming.rebind` đăng ký service dưới một tên trong registry. Registry phải chạy trước khi service đăng ký; sách khuyên khởi động `rmiregistry` trong terminal từ thư mục chứa class, rồi chạy service implementation ở một terminal khác. RMI đăng ký stub đã export để client tra cứu, không đưa reference tới object server local qua mạng. Đây là chi tiết của ví dụ Java RMI, không phải khuôn bắt buộc cho một client Go dùng HTTP/gRPC.

Bản RMI nhỏ đầu tiên dùng `MyRemote extends Remote` với method `sayHello() throws RemoteException`; `MyRemoteImpl` kế thừa `UnicastRemoteObject`, implement interface và trả lời `Server says, 'Hey!'`. Server tạo implementation rồi đăng ký tên `RemoteHello` bằng `Naming.rebind`; `main` bắt `Exception` và in stack trace nếu khởi tạo hoặc đăng ký lỗi. Client tra cứu `rmi://127.0.0.1/RemoteHello`, ép kiểu stub về `MyRemote` rồi gọi `sayHello()`. Ví dụ client cũng bắt `Exception` và in stack trace để minh họa điểm phát sinh lỗi; đó chưa phải chính sách xử lý lỗi phù hợp cho giao diện người dùng hay production.

### Server: expose một remote contract rồi đăng ký stub

`GumballMachineRemote` chỉ công bố các thao tác monitor cần: `getCount()`, `getLocation()` và `getState()`. Vì `State` là kiểu do chương trình định nghĩa, sách cho `State` kế thừa `Serializable`; mọi state object vì thế có thể đi qua ranh giới RMI. Nhưng mỗi state đang giữ reference về `GumballMachine` để yêu cầu Context đổi state. Nếu serialize reference đó, Java có thể đi theo cả object graph của máy. Ví dụ đánh dấu field này là `transient`, đồng thời khai báo `serialVersionUID` cho các lớp cần serialize. Reference bị bỏ khỏi bản sao truyền qua mạng; state nhận ở client chỉ nên được dùng như giá trị để hiển thị, không như state object còn gắn với máy gốc.

`GumballMachine` tự trở thành remote service: lớp kế thừa `UnicastRemoteObject`, implement `GumballMachineRemote`, và khai báo `serialVersionUID`. Constructor khai báo `RemoteException` vì constructor của superclass có thể ném lỗi. Các getter giữ logic trả field như cũ; thay đổi chính là object có thể được export và truy cập qua remote interface. Test driver yêu cầu ít nhất hai đối số: hostname và inventory. Nếu thiếu, nó in cách dùng rồi thoát với mã 1; nếu đủ, nó parse inventory bằng `Integer.parseInt`, tạo máy và gọi `Naming.rebind` với tên dạng `//<host>/gumballmachine`. Parse, khởi tạo hoặc đăng ký lỗi đều đi vào `catch (Exception)` và được in ra bằng stack trace. Sau khi mở registry, ví dụ chạy `java GumballMachineTestDrive austin.mightygumball.com 100`.

### Client: tra cứu stub bằng remote interface

Client gọi `Naming.lookup` với địa chỉ và tên đã đăng ký, ví dụ `rmi://127.0.0.1/RemoteHello`, rồi ép kiểu kết quả `Object` về remote interface. Client không cần biết tên lớp implementation của service; nó chỉ compile dựa vào interface mà hai phía cùng chia sẻ. Trong máy bán kẹo, `GumballMonitor` vì thế giữ `GumballMachineRemote` thay vì `GumballMachine` cụ thể. Khi gọi các getter, nó vẫn phải xử lý `RemoteException`.

Lookup trả stub đã export từ registry; RMI giải mã stub cho client. Sau đó client gọi method trên stub như gọi service thật. “Như gọi method local” mô tả bề mặt API; phía dưới vẫn có lookup, serialization, mạng và các điểm lỗi. Code mẫu cũng nêu hai lỗi cấu hình dễ gặp: quên chạy `rmiregistry` trước service, hoặc truyền argument/return type không serialize được. Lỗi thứ hai có thể chỉ xuất hiện lúc chạy, không nhất thiết bị compiler phát hiện.

Ở sơ đồ gắn với máy bán kẹo trên p.483, CEO và `GumballMonitor` nằm ở client heap; monitor gọi `GumballStub`, còn máy `GumballMachine` thật nằm ở server heap. Helper phía server nhận request và chuyển nó tới máy thật; tên skeleton trong hình là vai trò giải thích, không bắt buộc có một skeleton riêng trong phiên bản RMI mà sách mô tả. Bài tập ở trang này yêu cầu so sánh bản local với bản remote: service phải có remote interface, implementation được export và đăng ký; monitor tra cứu stub theo interface rồi xử lý lỗi remote. Cách report vị trí, số lượng và trạng thái vẫn giữ nguyên.

Đây là **remote proxy**: với client, nó là đại diện local cho remote object; phía sau, nó chuyển request tới subject ở máy khác. Hình ở trang in 430 tách rõ hai heap: `GumballMonitor` là client object trong client heap; proxy cũng nằm ở đó; `GumballMachine` thật nằm trong remote heap. Proxy xử lý chi tiết giao tiếp mà monitor không tự làm. Sách nêu lộ trình ba bước: ôn RMI, biến máy bán kẹo thành service có thể gọi từ xa, rồi tạo proxy để monitor có thể theo dõi nhiều máy. Sự thay đổi ở contract và lỗi mạng là dấu vết cho thấy proxy không biến subject ở xa thành object local thật sự.

Câu hỏi “có nên làm remote call hoàn toàn trong suốt không?” có một mặt tiện và một mặt nguy hiểm. Giữ method-call syntax giúp caller ít phải biết chi tiết vận chuyển, nhưng có thể che latency, timeout và lỗi mạng như thể đây chỉ là lời gọi hàm local. Vì thế giữ giao diện quen thuộc không đồng nghĩa giữ nguyên ngữ nghĩa, độ tin cậy hay chi phí của lời gọi.

## Một lời gọi qua mạng vẫn khác lời gọi trong cùng tiến trình

Sơ đồ remote call chia đường đi thành sáu bước: client object gọi method trên client helper; helper đóng gói tên method và arguments; server helper/runtime mở gói và dispatch tới remote service thật; service trả kết quả; server gửi kết quả đã đóng gói qua mạng; client helper mở gói rồi trả về như kết quả method. Với client, luồng trông gần như trong suốt. Nhưng việc đóng gói, registry, socket và remote execution vẫn diễn ra ở giữa. “Skeleton” trong sơ đồ không nên bị hiểu thành một object server riêng bắt buộc phải tự viết trong phiên bản RMI mà sách giải thích.

Ở ví dụ demo, ba máy trả về ba vị trí, số lượng và trạng thái khác nhau. Monitor lặp qua các proxy; mỗi getter lại tạo một request riêng. Nếu một máy không phản hồi, client phải biểu diễn lỗi đó. Nếu máy phản hồi chậm, tổng thời gian báo cáo tăng theo các request; nếu kết nối đứt giữa request, kết quả có thể chưa tới dù server đã làm việc.

Code test drive tạo một danh sách endpoint RMI cho Santa Fe, Boulder và Austin, rồi cấp phát một mảng `GumballMonitor` có cùng số phần tử. Với mỗi endpoint, client gọi `Naming.lookup`, ép kiểu stub về `GumballMachineRemote` và truyền proxy đó vào một monitor. Sau vòng lookup, chương trình duyệt mảng monitor và gọi `report()` cho từng máy. Mỗi server được chạy riêng: mở `rmiregistry`, sau đó chạy `GumballMachineTestDrive` với hostname cùng số kẹo ban đầu. Ví dụ chạy tạo máy với 100, 100 và 250 viên; tới lúc CEO xem báo cáo, kết quả minh họa lần lượt là Santa Fe có 99 viên ở trạng thái chờ quarter, Boulder có 44 viên ở trạng thái chờ quay tay, và Austin có 187 viên ở trạng thái chờ quarter. Đây là ảnh chụp trạng thái sau khi các máy đã được sử dụng, không phải số khởi tạo.

Sơ đồ phía sau kết quả đó đi theo một đường cụ thể: monitor tra cứu tên `austin` ở registry và nhận stub; gọi `getState()` trên stub; phía server chuyển lời gọi tới `GumballMachine`; state được serialize qua mạng; stub giải mã rồi trả object state cho monitor. `getCount()` và `getLocation()` đi qua cùng ranh giới. Ví dụ gom bước lookup vào registry của từng host; một ứng dụng mở rộng qua Internet vẫn cần một dịch vụ định vị để client biết tìm service ở đâu. Mẫu test drive bắt exception trong lúc lookup, nhưng vòng report sau đó giả định mỗi ô monitor đã được tạo. Ứng dụng thật nên lưu kết quả hoặc lỗi riêng cho từng máy để một endpoint hỏng không làm hỏng toàn bộ báo cáo.

Vì vậy, cùng một tên method không có nghĩa là cùng chi phí hay cùng cách thất bại. Một lời gọi local thường không cần chờ socket, DNS, timeout hoặc serialization. Remote proxy có thể giữ phần lớn hình dạng của interface, nhưng nó không xóa latency, timeout, lỗi một phần hoặc sự không chắc chắn về kết quả. Nên thiết kế interface và cách gọi để thể hiện đó là I/O: nhận `context.Context`, trả lỗi, đặt deadline theo request, và không giấu retry nếu retry có thể lặp side effect.

Trong Go, ta thường viết client transport tường minh: một adapter gọi HTTP hoặc gRPC có thể thực hiện interface mà use-case cần. Consumer có thể định nghĩa interface hẹp ở nơi sử dụng; Go xác nhận việc implement ngầm qua method set, không cần khai báo `implements`. Đây là lựa chọn thiết kế idiomatic, không phải điều kiện của Proxy pattern. Một `DocumentReader` cục bộ có thể trỏ tới implementation remote, nhưng chữ ký nên làm rõ lỗi và thời gian chờ thay vì giả rằng mạng luôn giống bộ nhớ.

## Virtual proxy trì hoãn việc tạo hoặc tải tài nguyên đắt

Album Viewer trong sách tải ảnh từ URL. Nếu tạo ảnh ngay lúc chọn album và đợi constructor tải xong, giao diện có thể đứng trong thời gian mạng đang truyền dữ liệu. `ImageProxy` giữ URL thay vì tạo ngay `ImageIcon`. Lần đầu client cần vẽ, proxy hiện thông báo đang tải và khởi chạy việc lấy ảnh ở luồng khác. Khi ảnh đã được tạo, proxy yêu cầu vẽ lại; những lần gọi sau được chuyển tới `ImageIcon` thật.

Đây là **virtual proxy**. Nó đại diện cho object đắt hoặc chưa tồn tại, rồi tạo/lấy object khi có nhu cầu. Trước khi ảnh sẵn sàng, proxy còn phải trả kích thước mặc định cho component bố trí cửa sổ. Khi người dùng chọn album khác, sách tạo proxy mới với URL mới và bắt đầu một chu kỳ tải mới.

Trong sơ đồ Album Viewer, `Icon` là contract gồm `getIconWidth()`, `getIconHeight()` và `paintIcon()`. Cả `ImageIcon` thật lẫn `ImageProxy` đều implement contract này, nên `ImageComponent` có thể nhận proxy ở nơi nó cần một icon. Proxy chỉ cần giữ URL lúc đầu. Khi ảnh chưa có, nó trả kích thước mặc định 800 × 600 để cửa sổ vẫn bố trí được, đồng thời vẽ dòng “Loading album cover, please wait...”. Khi ảnh có rồi, cả kích thước lẫn thao tác vẽ được chuyển tiếp cho `ImageIcon`.

Test drive tạo `ImageProxy` với URL ban đầu, bọc nó trong `ImageComponent`, rồi thêm component vào cửa sổ. Menu album tạo proxy mới cho mỗi lựa chọn, nên mỗi ảnh có URL và chu kỳ tải riêng. Hàm lấy URL bắt `MalformedURLException`, in stack trace rồi trả `null`; code mẫu không đổi lỗi này thành thông báo thân thiện hay ảnh thay thế. Khi chạy chương trình, người đọc có thể đổi album để thấy thông báo tải, đổi kích thước cửa sổ trong lúc chờ để quan sát giao diện vẫn phản hồi, hoặc thêm album mình thích vào menu. Mục tiêu của ví dụ là trì hoãn việc tải ảnh cho tới khi giao diện cần vẽ, chứ không tải mọi ảnh ngay khi khởi động.

Lần theo code sẽ thấy hai lần yêu cầu vẽ có hai vai trò. Khi người dùng chọn menu, listener thay icon hiện tại bằng `new ImageProxy(url)` rồi gọi `frame.repaint()`. `ImageComponent.paintComponent()` hỏi icon chiều rộng và chiều cao, tính tọa độ bằng các hằng số 800 × 600, rồi gọi `paintIcon()`. Proxy chưa có ảnh nên trả kích thước giữ chỗ, vẽ thông báo và chỉ khởi chạy `retrievalThread` nếu chưa có lần tải nào đang chạy. Thread nền tạo `ImageIcon(imageURL, "Album Cover")`, công bố ảnh bằng setter `synchronized`, rồi gọi `c.repaint()`; lần vẽ tiếp theo mới delegate cho ảnh thật. Nếu người dùng đổi album khi thread cũ vẫn chạy, thread cũ chỉ yêu cầu vẽ lại component; nó không gán ảnh cũ vào icon đang được component giữ. Tuy vậy, request cũ vẫn chạy vì ví dụ không hủy thread. Tọa độ vẽ dựa trên canvas cố định 800 × 600, nên thao tác resize trong bài chứng minh giao diện không bị chặn, chứ không chứng minh nội dung tự căn giữa theo mọi kích thước.

Ta có thể áp dụng cùng ý tưởng cho lazy loading tài liệu, ảnh hoặc metadata: khởi tạo client nhẹ trước, chỉ gọi nguồn dữ liệu khi thao tác thực sự cần nội dung. Nhưng “lazy” chỉ nói thời điểm tải. Nó không tự giải quyết việc request bị hủy, hai caller cùng kích hoạt tải, lỗi tải, dữ liệu cũ, hay nội dung có được phép trả cho caller hay không.

## Tải bất đồng bộ cần state rõ, không chỉ một cờ `loading`

Trong code sách, `ImageProxy` implement `Icon` và giữ URL, một `ImageIcon` có thể chưa được gán, thread tải ảnh và cờ `retrieving`. Có thể đọc trạng thái của nó thành chưa tải/đang tải và đã tải. Khi `paintIcon()` chạy mà chưa có `ImageIcon`, proxy vẽ thông báo; nếu chưa có lần tải nào đang chạy, nó bật `retrieving` rồi khởi chạy thread nền. Thread đó tạo `ImageIcon` từ URL, gán ảnh vào proxy, sau đó gọi `repaint()` trên component. Lần vẽ tiếp theo thấy ảnh đã có và delegate sang `ImageIcon`. Constructor của `ImageIcon` chờ việc tải hoàn tất, nhưng nó chạy trong thread nền; thread giao diện không phải đứng chờ mạng. Lời giải thiết kế cuối chương đề xuất tách hai nhánh vẽ thành `ImageNotLoaded` và `ImageLoaded`: bắt đầu ở trạng thái chưa tải rồi chuyển sang đã tải sau khi lấy được `ImageIcon`. State pattern giúp gom hành vi theo trạng thái; nó không tự bổ sung trạng thái lỗi, retry hay hủy mà ví dụ chưa định nghĩa.

Mẫu Java bắt exception trong thread tải rồi in stack trace, nhưng không định nghĩa state `failed`, thông báo lỗi cho người dùng hoặc cách thử lại. Cờ `retrieving` cũng không được đặt lại trong nhánh lỗi; ví dụ không đưa ra chính sách phục hồi. Một implementation Go cần quyết định cụ thể hơn: khi tải lỗi thì trạng thái có trở lại “chưa tải” để thử lại không, hay giữ lỗi để caller nhìn thấy? Nếu chọn ảnh mới trong lúc ảnh cũ đang tải, response cũ có được phép ghi đè ảnh mới không? Nếu nhiều goroutine gọi đồng thời, có tạo nhiều request giống nhau không? Cờ boolean đơn lẻ không trả lời được các câu hỏi này.

Sách đánh dấu tham chiếu `imageIcon` là `volatile` và dùng setter `synchronized` để công bố ảnh đã tải giữa thread nền với thread giao diện. Tác giả nói chỉ có một thread gọi `paint`, nên việc kiểm tra rồi đặt `retrieving` không bị hai luồng paint tranh nhau trong ví dụ. Đây là giả định hẹp của chương trình Swing mẫu; nó không bảo vệ một loader dùng từ nhiều thread gọi đồng thời. Trong Go, dùng mutex, channel, hoặc cơ chế đồng bộ phù hợp để bảo vệ state chia sẻ, và giữ lifetime của goroutine trong một ranh giới có thể hủy. Có thể chọn một state machine tường minh (`idle`, `loading`, `ready`, `failed`) nếu mỗi state có hành vi khác nhau; nếu chỉ có một request đơn giản, một hàm đọc tường minh có thể dễ hiểu hơn nhiều object State.

## Protection proxy cho phép hoặc từ chối thao tác theo quyền

Trong dịch vụ matchmaking, `Person` có getter cho tên, giới tính, sở thích và điểm geek; nó cũng có setter cho các giá trị đó. Ví dụ ghi điểm geek theo thang 1–10, nhưng `PersonImpl` chỉ cộng điểm được truyền vào tổng và tăng bộ đếm; code không kiểm tra đầu vào nằm trong thang này. Quy tắc phụ thuộc vào người gọi: chủ tài khoản được sửa hồ sơ của mình nhưng không tự chấm điểm; người khác được xem hồ sơ và chấm điểm nhưng không sửa dữ liệu cá nhân. Nếu mọi client gọi thẳng object, cùng một interface cho phép những thao tác quá rộng.

Sách tạo hai protection proxy: owner và non-owner. Cả hai nhận cùng `Person`, nhưng cho phép tập method khác nhau:

| Thao tác | Owner proxy | Non-owner proxy |
| --- | --- | --- |
| Đọc tên, giới tính, sở thích, điểm | Cho phép | Cho phép |
| Sửa tên, giới tính, sở thích | Cho phép | Từ chối |
| Gửi điểm geek | Từ chối | Cho phép |

`PersonImpl` giữ tổng điểm và số lượt chấm; `setGeekRating` cộng điểm mới vào tổng rồi tăng số lượt. `getGeekRating` trả 0 nếu chưa ai chấm, nếu không thì chia tổng cho số lượt để lấy trung bình nguyên. Trong test drive, hai lượt chấm 7 và 3 cho kết quả trung bình 5; gọi setter bị cấm thì proxy từ chối bằng exception. Object thật vẫn cung cấp đầy đủ method; proxy là nơi chọn method caller nào được đi qua.

Đây là **protection proxy**: quyết định có cho một caller thực hiện thao tác trên subject hay không. Ví dụ nhân viên, quản lý và nhân sự trong sách cho thấy quyền có thể khác theo vai trò và theo method. Quyền phải dựa trên danh tính đã xác thực, chủ thể đang truy cập và hành động cụ thể; không nên lấy một `userID` tùy ý trong body request làm bằng chứng rằng người đó là chủ tài khoản.

## Dynamic proxy của Java giải quyết dispatch, không tự tạo chính sách đúng

Java có thể tạo proxy class lúc chạy từ một tập interface. Proxy chuyển mọi lời gọi tới `InvocationHandler.invoke`. Handler nhận method và arguments, xem tên method rồi quyết định gọi tiếp vào `Person` thật hay từ chối. Ví dụ tách handler owner và non-owner, sau đó factory bọc object với handler tương ứng. Test drive cho thấy kết quả khác nhau theo loại proxy.

Class proxy được tạo tại runtime, thay vì được viết sẵn trong mã nguồn. `Proxy.isProxyClass(SomeType.class)` cho biết một `Class` có phải proxy class do Java tạo bằng cơ chế này hay không. Nhận diện được class proxy chỉ cho ta biết cách object được tạo; điều đó chưa chứng minh handler có policy an toàn.

### Một lời gọi chạy qua `InvocationHandler` như thế nào?

Khi client gọi `ownerProxy.setInterests(...)`, client đang gọi vào proxy được sinh lúc chạy. Proxy không tự thực hiện thay đổi; nó chuyển thông tin lời gọi tới handler:

1. `proxy` là instance proxy vừa nhận lời gọi.
2. `method` là metadata của method được gọi, chẳng hạn `setInterests`; handler có thể đọc `method.getName()` để chọn nhánh.
3. `args` chứa các đối số ban đầu, chẳng hạn chuỗi sở thích mới.
4. Nếu policy cho phép, handler gọi `method.invoke(person, args)` trên `Person` thật và trả kết quả về cho client. Nếu policy từ chối, nó ném lỗi thay vì chuyển tiếp.

Có thể hình dung đường đi như sau: `client → proxy → handler → (deny | Person thật)`. Bên trong handler phải gọi method trên `person` thật. Gọi lại method trên chính `proxy` sẽ quay về handler lần nữa và có thể tạo vòng lặp đệ quy.

`OwnerInvocationHandler` trong sách minh họa policy theo tên method: getter bắt đầu bằng `get` được chuyển tiếp; `setGeekRating` bị từ chối; setter khác bắt đầu bằng `set` được chuyển tiếp. Handler bắt `InvocationTargetException` nếu method của subject phát sinh lỗi, in stack trace, rồi cuối cùng trả `null`. Với method không khớp các nhánh trên, ví dụ cũng rơi xuống `null`. Đây là mã minh họa ngắn, không phải hợp đồng lỗi nên dùng trong backend: lỗi thật bị che thành log, method mới có thể vô tình đi vào nhánh mặc định, và `null` không hợp lệ nếu kiểu trả về là primitive. Một implementation thực tế nên dùng allowlist rõ ràng, từ chối method chưa biết và trả lỗi có kiểu/ý nghĩa cho caller.

Trong handler owner của sách, nhánh cấm `setGeekRating` ném `IllegalAccessException` thay vì gọi method trên `Person` thật.

### Test drive chứng minh hai vai trò có policy khác nhau

| Lời gọi | Kết quả trong sách | Vì sao |
| --- | --- | --- |
| Owner đọc tên và sửa sở thích | Được phép | Owner được xem và cập nhật hồ sơ của mình |
| Owner gọi `setGeekRating(10)` | Bị từ chối; điểm vẫn là 7 | Chủ tài khoản không được tự chấm điểm |
| Non-owner đọc tên | Được phép | Người khác được xem phần hồ sơ công khai trong ví dụ |
| Non-owner sửa sở thích | Bị từ chối | Người khác không được sửa hồ sơ |
| Non-owner gọi `setGeekRating(3)` | Được phép; điểm trung bình thành 5 | Điểm ban đầu 7 và điểm mới 3 cho `(7 + 3) / 2` |

Test drive không chỉ cho thấy handler có thể chặn một method. Nó cho thấy cùng một `Person` và cùng một interface có hành vi khác nhau tùy proxy được gắn với vai trò nào. Quyền vẫn phải gắn với caller đã xác thực; client không được tự chọn role rồi yêu cầu factory cấp proxy tương ứng.

Lời giải `NonOwnerInvocationHandler` cho thấy quyết định ngược lại ở setter: chuyển tiếp getter, cho phép `setGeekRating`, và từ chối mọi setter khác. Người ngoài không được sửa sở thích chỉ vì method đó cũng có tên bắt đầu bằng `set`.

### Factory tạo proxy để client giữ cùng interface

`getOwnerProxy(person)` và `getNonOwnerProxy(person)` đều gọi `Proxy.newProxyInstance` với class loader, danh sách interface mà `Person` implement, và handler tương ứng. Kết quả được ép về `Person`, nên client tiếp tục gọi cùng contract mà không cần biết lớp proxy cụ thể. Bài tập tiếp theo yêu cầu gom phần tạo proxy chung thành helper nhận handler và `Person`; lời giải sau đó cho thấy `getNonOwnerProxy` dùng cùng class loader và interface list, chỉ thay handler.

Factory giúp đặt việc chọn handler ở một nơi và làm cho đường dùng thông thường nhận proxy thay vì `PersonImpl`. Nhưng factory chỉ có ý nghĩa khi client không thể lấy object thật từ một đường khác. Nếu code gọi `PersonImpl` trực tiếp hoặc lấy raw subject từ registry, nó có thể bỏ qua handler. Vì vậy trong service/backend, factory không thay thế authorization ở use-case hoặc service boundary.

Java SE hiện hành cũng làm rõ một số giới hạn mà ví dụ chương sách chỉ điểm qua: `newProxyInstance` nhận interface (không phải class), các interface phải nhìn thấy được qua class loader; interface không `public` phải cùng package và module; và các method trùng chữ ký phải có kiểu trả về tương thích. Nếu nhiều interface có method trùng nhau, thứ tự interface còn ảnh hưởng `Method` mà handler nhận. Các chi tiết này quan trọng khi ghép API lớn; với một interface `Person` nhỏ, bài học chính vẫn là proxy giữ contract còn handler quyết định dispatch.

Đây là API reflection của Java, không phải một khả năng `InvocationHandler` có sẵn trong Go. Với service Go, thường viết struct implement interface mà use-case tiêu thụ, hoặc đặt middleware ở ranh giới HTTP/gRPC. Dùng `reflect` để suy quyền từ tên method thường khó kiểm tra và dễ bỏ lọt method mới.

Đây là cơ chế của Java reflection, không phải tính năng tự có trong Go. Go không có dynamic proxy chuẩn cùng dạng `InvocationHandler`. Với service Go, thường viết một struct rõ ràng implement interface mà use-case tiêu thụ, hoặc đặt middleware ở ranh giới HTTP/gRPC. Dùng `reflect` chỉ để bắt mọi method rồi suy quyền từ tên chuỗi thường làm hợp đồng khó dò và dễ bỏ lọt method mới.

Quan trọng hơn, proxy chỉ bảo vệ object nếu mọi đường tới object thật đều đi qua nó. Nếu handler còn có thể lấy real subject từ một registry khác và gọi trực tiếp, lớp bảo vệ đã bị bỏ qua. Trong backend, enforce authorization tại server-side use-case/service hoặc policy boundary đáng tin cậy. Middleware có thể xác thực danh tính; service kiểm tra quyền cho resource cụ thể; cache hay remote client chỉ chạy sau quyết định đó.

## Cache proxy lưu kết quả, nhưng cache hit không phải là quyền truy cập

Sách mô tả **caching proxy** như một dạng virtual proxy: nó giữ tạm kết quả của thao tác đắt để request sau có thể nhận lại, giảm tính toán hoặc latency mạng. Trước đó, `ImageProxy` luôn tạo ảnh mới khi URL thay đổi; câu hỏi trong phần hỏi đáp gợi ý lưu các ảnh đã tải để tái sử dụng.

Cache và quyền là hai câu hỏi khác nhau. Cache trả lời “ta có kết quả nào đã tính/lấy trước đây không?” Authorization trả lời “caller này có quyền nhận kết quả này ngay bây giờ không?”. Nếu cache đứng trước authorization và trả hit ngay, permission bị thu hồi có thể không được xem xét. Nếu cache key chỉ là `documentID`, dữ liệu tenant A còn có thể bị trả cho tenant B khi cùng ID tồn tại ở cả hai nơi.

Với dữ liệu nhạy cảm, kiểm tra quyền ở mỗi request trước khi đọc cache. Cache key phải tách các scope dữ liệu khác nhau, ví dụ `(tenantID, documentID)`; nếu nội dung còn phụ thuộc quyền hoặc cá nhân, key phải chứa scope hiển thị phù hợp hoặc không chia sẻ representation đó. Freshness của nội dung lại là vấn đề thứ ba: TTL, invalidation, version check hoặc read-through policy quyết định nội dung cũ được dùng bao lâu. Cache hit không chứng minh permission còn mới, và permission mới cũng không đảm bảo nội dung vừa được cập nhật.

## Một luồng Go giữ policy trong service và dùng proxy cho I/O

Ví dụ dưới đây tách hai trách nhiệm. `DocumentService` kiểm tra quyền ở mỗi lần đọc; `CachedReader` thực hiện cache-aside rồi delegate tới `DocumentReader` tiếp theo. Implementation `RemoteDocumentReader` có thể gọi HTTP hoặc gRPC, nhưng chỉ khi cache miss. Các interface nằm ở phía dùng chúng; struct `Document` chỉ mang dữ liệu.

```go
package documents

import (
	"context"
	"errors"
	"fmt"
)

type DocumentKey struct {
	TenantID string
	ID       string
}

type Document struct {
	TenantID string
	ID       string
	Body     []byte
}

type DocumentReader interface {
	Read(context.Context, DocumentKey) (Document, error)
}

type Authorizer interface {
	CanRead(context.Context, string, DocumentKey) error
}

type DocumentCache interface {
	Get(context.Context, DocumentKey) (Document, bool, error)
	Put(context.Context, DocumentKey, Document) error
}

type DocumentService struct {
	authorizer Authorizer
	reader     DocumentReader
}

func (s *DocumentService) Read(
	ctx context.Context,
	principalID string,
	key DocumentKey,
) (Document, error) {
	if err := s.authorizer.CanRead(ctx, principalID, key); err != nil {
		return Document{}, fmt.Errorf("authorize document read: %w", err)
	}
	return s.reader.Read(ctx, key)
}

type CachedReader struct {
	cache DocumentCache
	next  DocumentReader
}

func (p *CachedReader) Read(
	ctx context.Context,
	key DocumentKey,
) (Document, error) {
	doc, found, err := p.cache.Get(ctx, key)
	if err != nil {
		return Document{}, fmt.Errorf("read document cache: %w", err)
	}
	if found {
		if doc.TenantID != key.TenantID || doc.ID != key.ID {
			return Document{}, errors.New("document cache returned a different key")
		}
		return doc, nil
	}

	doc, err = p.next.Read(ctx, key)
	if err != nil {
		return Document{}, fmt.Errorf("fetch document: %w", err)
	}
	if doc.TenantID != key.TenantID || doc.ID != key.ID {
		return Document{}, errors.New("document source returned a different key")
	}
	if err := p.cache.Put(ctx, key, doc); err != nil {
		return Document{}, fmt.Errorf("write document cache: %w", err)
	}
	return doc, nil
}
```

Giả sử request mang principal `user-17` và key `(tenant-4, doc-9)`. `DocumentService` gọi authorizer trước. Nếu bị từ chối, hàm trả lỗi và không gọi cache. Nếu được phép, `CachedReader` tìm đúng key. Cache miss mới gọi `next.Read`; nếu nguồn remote lỗi hoặc trả sai tenant/ID, dữ liệu không được ghi cache. Nếu thành công, cache giữ kết quả cho lần sau.

Ví dụ chọn chính sách nghiêm: lỗi đọc hoặc ghi cache được trả lại thay vì âm thầm bỏ qua. Một hệ thống có thể chọn fallback về nguồn khi cache lỗi, nhưng khi đó cần log/metric và xác định rõ đọc remote có còn an toàn, đủ nhanh hay không. Không có lựa chọn nào tự phù hợp với mọi availability target.

Implementation HTTP cần truyền `ctx` qua adapter đến request đi ra, để deadline hoặc cancel của caller có thể dừng phần I/O còn đang thực hiện. Nhưng cancellation không đảo ngược công việc server đã hoàn tất. Remote call cũng phải kiểm tra status, đóng response body và giới hạn lượng dữ liệu đọc; proxy không làm các nghĩa vụ này biến mất.

## Truy vết permission bị thu hồi sau khi cache đã có dữ liệu

Ta có một tài liệu được user đọc hợp lệ lúc 10:00. Lần đó cache miss, service lấy từ nguồn và lưu body dưới key `(tenant-4, doc-9)`. Lúc 10:05, quản trị viên thu hồi quyền. Lúc 10:06, user gọi lại:

| Bước | Đường xử lý đúng | Đường xử lý gây rò rỉ |
| --- | --- | --- |
| Caller gọi `Read` | Service xác thực quyền hiện tại | Proxy kiểm tra cache trước |
| Quyền đã bị thu hồi | Authorizer trả deny; flow dừng | Cache hit trả body cũ |
| Kết quả | Không đọc cache, không gửi nội dung | User vẫn nhận nội dung dù policy đổi |

Trong code, `DocumentService` nằm trước `CachedReader`, nên cache hit chỉ xảy ra sau khi authorizer cho phép request. Tuy nhiên, nếu authorizer tự đọc một bản permission cache đã cũ, request vẫn có thể được cho phép. Muốn thu hồi quyền có hiệu lực gần như ngay lập tức, cần một nguồn quyết định quyền có freshness phù hợp, hoặc cơ chế version/invalidation được đồng bộ với request; TTL của body cache không giải quyết độ mới của policy.

Ngay cả khi policy được đọc từ nguồn đủ mới, một request đã qua bước authorization trước thời điểm thu hồi vẫn có thể đang tải dữ liệu khi quyền thay đổi. Hệ thống phải định nghĩa rõ mốc kiểm tra: nhiều dịch vụ quyết định quyền tại lúc bắt đầu request; yêu cầu thu hồi có hiệu lực tuyến tính ngay cả với request đang chạy cần giao thức đồng bộ mạnh hơn, không chỉ một lần gọi `CanRead`.

Nếu hai user cùng tenant không có cùng quyền đối với từng phần nội dung, key tenant/document chỉ an toàn khi cache lưu representation chung không phụ thuộc người đọc và service luôn authorize trước khi trả. Nếu server tạo nội dung khác theo user, phải cache theo visibility scope thích hợp hoặc không chia sẻ kết quả. Đây là ranh giới giữa **identity**, **authorization freshness** và **content freshness**.

## Những biến thể khác trong Proxy Zoo

Ở cuối chương, sách liệt kê một số họ hàng để ta nhận ra mục đích kiểm soát truy cập có thể khác nhau:

| Biến thể | Việc nó làm | Nơi sách gợi ý thường gặp | Điều cần xác định khi dùng |
| --- | --- | --- | --- |
| Firewall proxy | Lọc truy cập tới một nhóm tài nguyên mạng, bảo vệ subject khỏi client xấu | Hệ thống firewall doanh nghiệp | Chính sách nào được phép, log từ chối ở đâu? |
| Smart reference proxy | Chạy thao tác phụ khi subject được tham chiếu, chẳng hạn đếm số reference | Sách không gắn với một nơi cụ thể | Ai cập nhật bộ đếm và vòng đời tham chiếu ra sao? |
| Caching proxy | Giữ tạm kết quả của thao tác đắt để nhiều client dùng lại, giảm tính toán hoặc latency mạng | Proxy web, quản lý nội dung và xuất bản | TTL, invalidation, scope key và quyền được kiểm tra thế nào? |
| Synchronization proxy | Cấp quyền truy cập an toàn tới subject từ nhiều thread | Collection đồng bộ | Phần state nào được bảo vệ; vùng khóa rộng tới đâu? |
| Copy-on-write proxy | Trì hoãn sao chép object cho tới khi client cần thay đổi nó; là một dạng Virtual Proxy | Sách liên hệ với `CopyOnWriteArrayList` của Java | Lúc nào tạo bản sao và ai sở hữu bản đó? |
| Complexity-hiding proxy | Che một tập lớp phức tạp và kiểm soát đường vào; đôi khi gọi là Facade Proxy | Sách không nêu một nơi triển khai cụ thể | Nó có đang thật sự kiểm soát truy cập hay chỉ cung cấp interface thay thế kiểu Facade? |

Nơi thường gặp giúp ta hình dung bối cảnh, nhưng không phải định nghĩa của biến thể. Ví dụ, synchronization proxy hữu ích khi nhiều thread truy cập cùng subject; điều đó vẫn đòi hỏi xác định chính xác state nào được khóa và cách giữ vùng khóa đủ hẹp. Copy-on-write hoãn chi phí sao chép, còn caching proxy giữ kết quả đã tính/lấy; hai ý tưởng đều trì hoãn chi phí nhưng giải quyết việc khác nhau.

Các biến thể này không phải danh sách phải cài cùng nhau. Sách nhắc rằng bất kỳ wrapper nào cũng làm tăng số class và object trong thiết kế. Thêm Proxy khi điểm kiểm soát đó giải quyết một yêu cầu có thật; nếu chỉ cần một interface dễ gọi hơn, một Facade thông thường có thể đủ.

## Phân biệt mục đích của Proxy với Decorator, Adapter và Facade

Các pattern này đều có thể đứng giữa client và object khác, nên nhìn cấu trúc chưa đủ để phân loại. Hãy hỏi lớp trung gian đang thay đổi điều gì:

| Pattern | Mục đích chính | Quan hệ với contract của subject |
| --- | --- | --- |
| Proxy | Kiểm soát khi nào/ai được truy cập subject | Thường giữ contract để caller dùng như đại diện |
| Decorator | Thêm hành vi quanh lời gọi | Thường giữ contract để có thể kết hợp nhiều lớp |
| Adapter | Làm hai interface không khớp nói chuyện được | Chuyển interface mà client nhìn thấy |
| Facade | Cho một interface gọn hơn trước một subsystem | Tạo lối vào thay thế, không nhất thiết thay thế từng subject |

Chẳng hạn, adapter chuyển `LegacyStore.Load(id)` sang contract `DocumentReader.Read(ctx, key)`. Decorator có thể đo thời gian hoặc retry theo policy quanh reader. Proxy có thể trì hoãn remote call, kiểm tra quyền hoặc cache kết quả. Một factory thường được dùng để trả proxy thay vì subject thật, nhờ vậy client không tự vô tình bỏ qua lớp trung gian.

Sách cũng lưu ý Protection Proxy có thể chỉ cung cấp một phần interface cho một caller. Trong Go, thường thiết kế các interface theo đúng use-case cần dùng thay vì xây interface lớn rồi dựa vào reflection để ẩn method. Dù có proxy hay không, quy tắc bảo mật vẫn phải nằm tại boundary mà mọi request tin cậy đều đi qua.

Q&A trong sách giải thích vì sao `ImageProxy` trông giống Decorator nhưng vẫn là Proxy: dòng “đang tải” có vẻ như hành vi được thêm vào, song mục đích chính là đại diện cho `ImageIcon` chưa sẵn sàng và kiểm soát lúc caller được truy cập ảnh thật. Remote Proxy cũng đại diện cho subject ở xa; Virtual Proxy có thể tạo subject; Protection Proxy quyết định quyền. Factory thường trả proxy cho client để client không cầm sẵn `RealSubject` rồi đi vòng qua điểm kiểm soát. Cấu trúc của Proxy và Decorator có thể giống nhau, nhưng chúng được chọn vì mục đích khác nhau. Decorator thường được xếp nhiều lớp để thêm hành vi; nếu một thiết kế lồng rất nhiều Proxy, sách khuyên xem lại đường truy cập và thiết kế thay vì xem việc lồng lớp là mục tiêu.

## Đặt Proxy vào hộp công cụ thiết kế

Phần toolbox nhắc rằng chương này không đưa ra nguyên tắc thiết kế chung mới. Nó ôn lại các nguyên tắc đã gặp: đóng gói điều hay thay đổi; ưu tiên composition hơn inheritance; lập trình theo interface thay vì implementation; giữ các object tương tác lỏng khớp; cho phép mở rộng mà hạn chế sửa đổi; phụ thuộc vào abstraction; chỉ gọi những người bạn trực tiếp; để framework gọi lại mình theo Hollywood Principle; và cho mỗi class một lý do thay đổi. Proxy nối các nguyên tắc đó bằng một đại diện có cùng contract để đặt quyền kiểm soát giữa client và subject.

Thẻ Proxy trong chồng pattern mô tả nó như representative, surrogate hoặc placeholder cho object khác để quản lý quyền truy cập. Các loại remote, virtual và protection là ba ví dụ chính; Proxy Zoo bổ sung các biến thể khác. Trang crossword và đáp án sau đó dùng lại thuật ngữ, tên pattern và ví dụ của chương để tự kiểm tra trí nhớ, chứ không giới thiệu thêm cơ chế mới.

## Tự kiểm tra

Một người dùng được quyền đọc `tenant-4/doc-9` lúc 10:00. Cache đã lưu nội dung. Lúc 10:05 quyền bị thu hồi. Lúc 10:06, request đến một instance ứng dụng khác. Instance đó có cùng cache dùng chung, nhưng authorizer đang gặp lỗi timeout. Ta nên trả nội dung cache, trả lỗi, hay thử nguồn remote?

Không nên suy ra “cache hit thì được trả”. Cache chỉ xác nhận có bản nội dung, không xác nhận quyền. Với chính sách nghiêm, service không lấy được quyết định authorization mới thì không đọc cache và trả lỗi phù hợp; đây là lựa chọn fail-closed nhưng giảm khả dụng. Nếu sản phẩm cho phép dùng một quyết định quyền gần đây, cần nêu rõ khoảng stale tối đa, cách invalidation và rủi ro còn lại. Gọi nguồn remote không tự sửa được vì nguồn đó cũng phải áp dụng cùng chính sách truy cập.

## Nguồn và tài liệu đối chiếu

Phần pattern, remote proxy/RMI, virtual proxy, protection proxy, dynamic proxy Java, Proxy Zoo, exercises và code Album Viewer được đọc từ *Head First Design Patterns*, 2nd edition, Chapter 11, PDF pp.463–530. Các ví dụ Go là chuyển ý tưởng sang service/backend; chúng không phải code trong sách.

- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments): context tường minh và cách xử lý lỗi.
- [Go language specification: interfaces](https://go.dev/ref/spec#Interface_types): cách Go xác định interface implementation.
- [Go `context` package](https://pkg.go.dev/context): deadline/cancellation qua ranh giới API.
- [Go `net/http`](https://pkg.go.dev/net/http#NewRequestWithContext): context của outgoing request điều khiển vòng đời request và response.
- [Go Style Guide at Google](https://google.github.io/styleguide/go/guide.html): clarity, simplicity và least mechanism; đây là hướng dẫn phong cách, không phải quy tắc ngôn ngữ.
- [Oracle Java SE 26 `Proxy` API](https://docs.oracle.com/en/java/javase/26/docs/api/java.base/java/lang/reflect/Proxy.html): cách tạo proxy lúc chạy và các giới hạn với interface/class loader.
- [Oracle Java SE 26 `InvocationHandler` API](https://docs.oracle.com/en/java/javase/26/docs/api/java.base/java/lang/reflect/InvocationHandler.html): dữ liệu đi vào `invoke` và kết quả handler phải trả.
- [Go release history](https://go.dev/doc/devel/release): interface, context và HTTP request contracts được kiểm tra lại theo Go 1.27.4 ngày 27/11/2026.

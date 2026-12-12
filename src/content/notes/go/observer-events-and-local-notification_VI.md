---
title: "Observer và thông báo trong một tiến trình"
category: "Go"
tags: ["golang", "design-patterns", "observer", "callbacks", "events"]
description: "Theo dõi một thay đổi cấu hình từ lúc đăng ký worker đến khi callback chạy, trả lỗi và hủy đăng ký; phân biệt Observer trong bộ nhớ với Pub/Sub qua broker."
updated: 2026-11-10
translationKey: "go/observer-events-and-local-notification"
---

Một tiến trình có thể chạy nhiều worker. Khi cấu hình đổi từ 8 worker tối đa lên 12, mỗi worker đang hoạt động cần biết để điều chỉnh. Nếu service cấu hình gọi thẳng `workerA.Reload`, `workerB.Reload`, `workerC.Reload`, lần thêm worker tiếp theo lại buộc sửa service. Service vừa lưu cấu hình, vừa phải biết danh sách worker cụ thể.

Ta muốn nơi phát thay đổi chỉ nói “cấu hình này đã đổi”; những thành phần quan tâm tự đăng ký nhận thông báo. Bài này đi từ ví dụ trạm thời tiết trong *Head First Design Patterns* đến một notifier Go chạy đồng bộ trong cùng tiến trình. Ta sẽ theo dõi đăng ký, phát sự kiện, callback lỗi, hủy đăng ký và một thay đổi điều kiện. Bạn nên biết [function](/vi/notes/go/functions/), [xử lý lỗi](/vi/notes/go/errors/) và [interface](/vi/notes/go/interfaces/) trong Go.

Các đoạn Go nối tiếp nhau để giải thích thiết kế; chúng được suy luận nhưng chưa chạy. Ví dụ giả định cấu hình đã được kiểm tra và lưu thành công trước khi notifier phát sự kiện. `ConfigChange` chỉ mang các giá trị đơn giản để callback nhận cùng một snapshot. Lỗi phát thông báo được báo riêng với lỗi lưu cấu hình, vì một callback hỏng không thể tự làm giao dịch lưu trước đó biến mất.

## Một thay đổi có thể cần nhiều thành phần phản ứng

Trong chương 2, Weather-O-Rama giao cho nhóm xây ứng dụng cho một trạm thời tiết. Bài toán có ba phần: trạm vật lý đọc nhiệt độ, độ ẩm và áp suất; đối tượng `WeatherData` do Weather-O-Rama cung cấp, nói chuyện với trạm và giữ các số đo mới nhất; cùng những màn hình hiển thị dữ liệu cho người dùng. Nhóm không phải viết lại phần giao tiếp với cảm biến. Việc cần làm là nối `WeatherData` với các màn hình.

Phiên bản đầu có ba màn hình: điều kiện hiện tại hiển thị cả nhiệt độ, độ ẩm và áp suất; thống kê theo dõi các giá trị trung bình, thấp nhất và cao nhất; dự báo đưa ra nhận định đơn giản. `WeatherData` có getter cho ba số đo. Mỗi khi nhận số liệu mới, nó gọi `measurementsChanged()`. Nhóm được yêu cầu hoàn thiện điểm gọi này để cập nhật màn hình, chứ không quyết định cách trạm vật lý lấy mẫu.

Đề bài còn đặt ra yêu cầu mở rộng: nhà phát triển khác có thể viết màn hình riêng rồi cắm vào ứng dụng; người dùng có thể thêm hoặc bỏ tùy ý nhiều màn hình khi chạy. Ý tưởng thu phí theo màn hình giải thích động lực kinh doanh của Weather-O-Rama, còn yêu cầu thiết kế có ý nghĩa kỹ thuật là danh sách nơi nhận thông báo không được cố định trong `WeatherData`.

Cách làm đầu tiên đọc ba getter rồi gọi `update(temp, humidity, pressure)` trên từng biến màn hình cụ thể: `currentConditionsDisplay`, `statisticsDisplay` và `forecastDisplay`. Cách này chạy được khi chỉ có đúng ba màn hình ban đầu. Nhưng thêm màn hình mới vẫn cần thêm một biến và một dòng gọi; bỏ màn hình hoặc cho người dùng thay danh sách khi ứng dụng đang chạy cũng không thể làm chỉ bằng cách đăng ký/gỡ một người nghe. Các lời gọi có cùng hình dạng chưa tạo thành một tập observer có thể thay đổi. Phần biến động cần được đóng gói là **danh sách thành phần nhận thông báo và cách phát dữ liệu tới danh sách đó**.

Điểm cốt lõi không chỉ là các dòng gọi có cùng chữ ký hay không. Nếu `WeatherData` vẫn nêu tên từng màn hình, nó vẫn sở hữu một danh sách nơi nhận cố định. Muốn cắm observer mới mà không sửa subject, cần tách **tập thành phần quan tâm có thể thay đổi** khỏi **cách subject phát thông báo**.

Trong ví dụ Go, service cấu hình giữ quy trình lưu cấu hình. Các worker đăng ký callback với một notifier. Khi lưu xong phiên bản mới, service đưa một snapshot vào notifier; notifier gọi những callback đã đăng ký. Service không cần import hay gọi trực tiếp từng loại worker.

## Observer mô tả quan hệ một-nhiều

*Head First Design Patterns* dùng phép so sánh với nhà xuất bản báo và người đăng ký: một nhà xuất bản có nhiều người nhận; mỗi người nhận có thể đăng ký hoặc hủy đăng ký khi nhà xuất bản vẫn tiếp tục phát hành. Người còn đăng ký sẽ nhận các số báo mới. Trong chương này, `Subject` là đối tượng giữ trạng thái và phát thông báo; `Observer` là thành phần phụ thuộc vào thay đổi đó.

**Observer** định nghĩa quan hệ một-nhiều: khi trạng thái của một subject đổi, các observer phụ thuộc được thông báo. Subject thường giữ một tập observer, cung cấp thao tác đăng ký và gỡ bỏ, rồi thông báo qua một hợp đồng chung. Subject không cần biết observer thuộc lớp cụ thể nào; observer tự đăng ký và thực hiện phần phản ứng của mình. Catalog GoF xếp Observer vào nhóm **Behavioral**, vì trọng tâm là cách subject và các observer tương tác, đồng thời chia việc phản ứng với thay đổi. Nhãn này giúp định vị pattern; nó không hứa callback chạy bền vững, đồng thời hay qua broker.

Sơ đồ lớp trong sách làm rõ từng vai trò. `Subject` cung cấp `registerObserver`, `removeObserver` và `notifyObservers`; `ConcreteSubject` thực hiện các thao tác đó, giữ danh sách observer, đồng thời sở hữu trạng thái cùng các thao tác đọc/đổi trạng thái như `getState` và `setState`. Khi trạng thái thay đổi, subject gọi `notifyObservers`. `Observer` có hợp đồng `update`; mỗi `ConcreteObserver` thực hiện hợp đồng này rồi đăng ký với subject cụ thể. Một subject có thể có nhiều observer. Observer dùng và phụ thuộc vào dữ liệu của subject, nhưng không cùng sở hữu dữ liệu ấy.

Trong ví dụ Go của bài này, callback `ConfigObserver` đóng vai trò hợp đồng `update`, còn `Subscribe`, `Unsubscribe` và `Notify` tương ứng với các thao tác quản lý người nghe. Ranh giới được chuyển thể có chủ ý: `ConfigService` là nơi lưu và quyết định phiên bản cấu hình; `Notifier` chỉ quản lý callback, không trở thành nơi sở hữu cấu hình. Sau khi phiên bản mới đã lưu, service phát snapshot cho các worker.

Phần Design Toolbox và câu hỏi cuối chương nhắc lại các nguyên tắc rộng hơn: đóng gói điều hay thay đổi, ưu tiên composition hơn inheritance, lập trình theo hợp đồng và giữ các đối tượng liên kết lỏng. Toolbox cũng đặt Observer cạnh các nền tảng OO đã học—abstraction, encapsulation, polymorphism và inheritance. Bài [Strategy](/vi/notes/go/strategy-functions-and-composition/) và [SOLID](/vi/notes/fundamentals/solid/) giải thích các nguyên tắc chung trong bối cảnh khác; ở đây ta tập trung vào cách Observer giảm phụ thuộc giữa nơi phát thay đổi và tập người nghe.

Trong ví dụ sách, `WeatherData` là subject, còn các display là observer. Thêm `HeatIndexDisplay` không buộc `WeatherData` phải có thêm một lệnh gọi riêng. Bài test drive cho thấy ba màn hình cũ và màn hình mới cùng phản ứng với các lần đo 80°F/65%, 82°F/70% và 78°F/90%. Bài tập không phải lý do để chép công thức heat index vào một bài Go về callback; điều cần giữ là một observer mới tham gia mà không sửa vòng phát thông báo.

Các màn hình còn giữ những phép nhìn khác nhau trên cùng chuỗi số đo: thống kê trung bình/cao nhất/thấp nhất lần lượt là `80/80/80`, `81/82/80`, rồi `80/82/78`; dự báo chuyển từ trời cải thiện, sang mát và mưa, rồi “không đổi”. Bài tập heat-index kết hợp nhiệt độ với độ ẩm để ước tính mức nóng cơ thể cảm nhận. Sách đưa sẵn công thức dài trong tệp `heatindex.txt`, không yêu cầu người đọc tự suy ra công thức khí tượng; đầu ra mẫu lần lượt là `82.95535`, `86.90124` và `83.64967`. Phần tính toán thuộc observer mới; subject chỉ phát số đo. Điều quan trọng với thiết kế là có thể thêm màn hình này mà không viết thêm một nhánh riêng trong `WeatherData`.

Màn kịch “headhunter” ở đầu chương diễn lại vòng đời đó bằng con người: nhà tuyển dụng giữ danh sách, thêm Lori và Jill, rồi báo cả hai khi có vị trí Java. Jill tự tìm được việc nên yêu cầu bỏ tên khỏi danh sách; các lần báo sau không gửi tới cô. Hai tuần sau, Lori vẫn là observer của nhà tuyển dụng nhưng lập danh sách riêng để gửi tin cho những người khác. Vì vậy `Subject` và `Observer` là vai trò trong từng mối quan hệ, không phải hai loại đối tượng loại trừ nhau: cùng một đối tượng có thể theo dõi một subject và đồng thời phát thay đổi cho observer của chính nó.

Chương cũng tách hợp đồng `Observer.update` khỏi `DisplayElement.display`. Một observer nhận thông báo và cập nhật trạng thái riêng; một display biết cách trình bày trạng thái. Hai vai trò có thể nằm trên cùng object trong ví dụ giao diện, nhưng không đồng nghĩa. Worker nhận cấu hình không cần giả vờ là màn hình; callback `ApplyConfig` là hành vi của nó.

Trong thiết kế Weather Station, `WeatherData` triển khai `Subject`; các màn hình triển khai `Observer` để nhận số đo và `DisplayElement` để trình bày kết quả. Một màn hình bên thứ ba cũng có thể thực hiện hai hợp đồng đó mà không cần sửa `WeatherData`. Lớp `CurrentConditionsDisplay` giữ tham chiếu tới `WeatherData` và tự đăng ký trong constructor. Khi `update()` nhận nhiệt độ, độ ẩm và áp suất, nó lưu các giá trị cần cho màn hình rồi gọi `display()`. Ví dụ đơn giản gọi `display()` ngay khi dữ liệu đổi; sách lưu ý MVC sẽ cho cách điều khiển việc trình bày tốt hơn. Tham chiếu tới subject có ích khi màn hình cần tự hủy đăng ký sau này.

Mã Java của sách hiện thực subject bằng một `List<Observer>`: đăng ký thêm observer vào cuối danh sách, hủy đăng ký xóa nó, còn `notifyObservers()` duyệt danh sách và gửi bộ nhiệt độ/độ ẩm/áp suất hiện tại qua `update()`. `measurementsChanged()` chỉ ủy quyền sang `notifyObservers()`. `setMeasurements()` ghi ba field rồi gọi hook này; đây là điểm bơm số đo để thử màn hình vì listing không đọc thiết bị thật. Có thể thay nguồn thử bằng dữ liệu lấy từ web. Bản Go ở bài này dùng registry có khóa và gom lỗi callback; đó là lựa chọn triển khai cho bài toán worker, không phải phần được mã Java nguồn bảo đảm.

Bài tập trước sơ đồ yêu cầu người đọc tự vẽ `WeatherData`, các màn hình và đường nối tới một màn hình do nhà phát triển bên ngoài viết. Mục tiêu là thử diễn đạt ai là subject, ai là observer và hợp đồng nào cho phép mở rộng trước khi xem thiết kế mẫu.

Ở đây, “tự động được thông báo và cập nhật” nghĩa là subject gọi các observer phụ thuộc khi trạng thái đổi; cụm từ đó không tự bảo đảm callback hoàn tất, chạy đồng thời hay được lưu bền. Sách phân biệt Observer với **Publish-Subscribe**: hai ý tưởng có liên quan, nhưng Pub/Sub phức tạp hơn vì có thể phối hợp nhiều subject và/hoặc nhiều loại thông điệp, subscriber chọn loại chúng quan tâm và publisher được tách xa hơn khỏi subscriber; mô hình này thường xuất hiện trong middleware. Observer trong bài này là registry trong bộ nhớ, nơi publisher gọi callback trực tiếp. Broker, topic, lưu giữ hoặc phát lại thông điệp và ranh giới tiến trình là những lựa chọn bổ sung; từng bảo đảm giao nhận phải được chọn và xác minh riêng.

## Loose coupling giảm kiến thức phải chia sẻ

Subject vẫn biết mình cần phát một loại thay đổi và cần một cách gọi observer. Nó không biết worker cụ thể được dựng bằng struct nào, nằm ở package nào hay phản ứng bằng công thức gì. Đây là **loose coupling**: hai bên biết hợp đồng đủ để phối hợp, nhưng không phải phụ thuộc vào toàn bộ chi tiết của nhau.

Sự tách rời này có điều kiện. Nếu đổi nội dung hoặc ý nghĩa của `ConfigChange`, callback vẫn có thể cần cập nhật. Nếu callback bị treo, notifier đồng bộ cũng bị giữ lại. Nếu worker hỏng, subject không thể làm cho worker thành công. Pattern giảm một kiểu phụ thuộc; nó không xóa hợp đồng, độ trễ, lỗi hoặc quyền sở hữu vòng đời.

Trong ví dụ Observer của sách, lợi ích của ranh giới chung hiện ra ở bốn thay đổi: subject chỉ phụ thuộc vào hợp đồng observer chứ không vào lớp cụ thể; có thể thêm, thay hoặc gỡ observer lúc chạy mà không sửa subject; có thể tái sử dụng subject và observer độc lập; và có thể đổi một bên mà không buộc bên kia đổi, miễn là bên đó vẫn đáp ứng hợp đồng. Đây là nguyên tắc thiết kế mà chương gọi là **strive for loosely coupled designs between objects that interact**. “Ít phụ thuộc” không có nghĩa là không phụ thuộc: hai bên vẫn phải thống nhất hợp đồng `update`/event.

Đoạn hội thoại ở trang 91 dùng chiếc giỏ đan chặt và giỏ linh hoạt để gợi ý: các đối tượng vẫn phụ thuộc nhau, nhưng một đối tượng ít kết dính không cần biết quá nhiều chi tiết của đối tượng kia. Bớt phụ thuộc vào chi tiết giúp thiết kế thích ứng với thay đổi; nó không đồng nghĩa với “biết càng ít càng tốt” trong mọi tình huống.

Thử thách nguyên tắc ở cuối chương yêu cầu áp dụng ba nguyên tắc vào chính Observer. Đáp án xác định hai thứ có thể thay đổi là trạng thái của subject và số lượng/loại observer; nhờ vậy có thể đổi tập đối tượng phụ thuộc mà không sửa subject. Subject theo dõi các đối tượng qua hợp đồng `Observer`, còn observer đăng ký và nhận thông báo qua hợp đồng `Subject`. Nhiều observer được ghép với subject lúc chạy bằng composition, không cần dựng một cây kế thừa. Bài tự kiểm tra về cách gọi display cố định chọn A, B, C và E: gọi lớp cụ thể, phải sửa mã khi thêm display, không thể thêm lúc chạy và chưa tách tập recipient hay thay đổi khỏi subject. Đáp án không chọn D hoặc F: sơ đồ vẫn có hợp đồng display chung và `WeatherData` không bị xem là làm lộ các phép đo theo cách các lựa chọn đó mô tả.

Phần “Observer in the wild” khuyến khích nhận ra động cơ thiết kế đằng sau API quen thuộc: sách nêu JavaBeans và Swing, sự kiện trong JavaScript, cùng Key-Value Observing của Cocoa/Swift. Trong Swing, `AbstractButton` cho phép thêm và gỡ listener; `ActionListener` nghe hành động như một lần bấm nút. Một nút có thể báo nhiều listener, và mỗi listener xử lý sự kiện qua `actionPerformed()`—tên method cụ thể của API thay cho `update()` tổng quát trong sơ đồ Observer.

Ví dụ “Should I do it?” đăng ký hai listener độc lập, Angel và Devil; một lần bấm làm cả hai đưa ra câu trả lời. Sách dùng inner class trước, rồi dùng lambda của Java 8 để tạo function object có chữ ký khớp với method duy nhất trong `ActionListener`. Cách viết ngắn hơn nhưng không đổi quan hệ một-nhiều. Đây là phép so sánh hữu ích với callback Go; cơ chế ngôn ngữ Java và Go vẫn khác nhau.

Phần hỏi đáp ghi rằng `java.util.Observable`/`Observer` bị deprecated trong Java 9: nhóm API đó làm mẫu Observer cơ bản có thể tự viết, còn chương trình cần cơ chế mạnh hơn có thể chọn giải pháp khác. Sách nêu `PropertyChangeEvent`/`PropertyChangeListener` của JavaBeans cho thay đổi thuộc tính và Flow API cho stream bất đồng bộ. Sách cũng lưu ý không dựa vào thứ tự thông báo observer cụ thể trong các triển khai Java. Đây là thông tin thư viện Java theo phạm vi chương sách; Flow không có cùng hợp đồng với callback đồng bộ trong ví dụ Go.

Design Toolbox cuối chương mở rộng danh sách ví dụ sang RxJava, JavaBeans, RMI và nhiều GUI framework; sách cũng nhắc lại Cocoa, Swift, JavaScript events, rồi báo trước sẽ gặp Observer trong MVC. Đây là các ví dụ giúp nhận ra pattern trong thư viện, không phải khẳng định rằng từng framework hiện đại đều có cùng API hay bảo đảm.

Một callback Go phù hợp khi observer chỉ cần một hành động. Function value có chữ ký phù hợp có thể được gọi trực tiếp; ta không cần tạo một interface chỉ để có một method `Update`. Nếu observer cần nhiều thao tác có tên, giữ state/lifecycle riêng hoặc được dùng qua nhiều method, một interface nhỏ có thể truyền đạt ranh giới rõ hơn. Chữ ký giúp compiler kiểm tra kiểu, nhưng không chứng minh callback xử lý đúng mọi phiên bản hay không gây tác dụng phụ ngoài ý muốn. [Go specification](https://go.dev/ref/spec#Function_types) mô tả function type; [phần interface](https://go.dev/ref/spec#Interface_types) mô tả method set và việc một kiểu thỏa interface.

## Chọn push hay pull theo dữ liệu observer cần

Với **push**, subject đưa dữ liệu của lần thay đổi vào lời gọi callback. WeatherData ban đầu gửi nhiệt độ, độ ẩm và áp suất cho mọi display. Callback nhận một sự kiện cấu hình cũng là cách push:

```go
package confignotify

import (
	"errors"
	"fmt"
	"sync"
)

type ConfigChange struct {
    Version    uint64
    MaxWorkers int
}

type ConfigObserver func(ConfigChange) error

var ErrCapacity = errors.New("requested worker count exceeds local capacity")
```

`ConfigChange` là dữ liệu thuần. Callback nhận một bản sao của struct, nên các field số ở trên không bị observer khác sửa thông qua cùng một con trỏ. Nếu sau này event có map, slice hoặc con trỏ, truyền struct bằng value vẫn chỉ sao chép các tham chiếu đó; cần quy định dữ liệu bất biến hoặc tạo bản sao sâu.

Với **pull**, subject chỉ nói “có thay đổi”; observer gọi getter để lấy trạng thái nó cần. Cuộc đối thoại ở trang 101–102 làm rõ hai phía của lựa chọn: push tiện vì một thông báo mang sẵn mọi giá trị cần thiết, nhưng có thể buộc mọi observer nhận cả dữ liệu họ không dùng; pull cho phép mỗi loại observer chỉ lấy phần nó cần. Nếu thêm một giá trị mới, pull có thể chỉ cần thêm getter thay vì đổi chữ ký `update()` của mọi observer. Đổi lại, subject phải công khai thêm đường đọc trạng thái, observer có thể cần nhiều lần gọi getter, và dữ liệu nội bộ được mở ra cho nhiều loại người nghe hơn.

Nếu trạng thái đổi lần nữa trước khi observer đọc, observer còn có thể lấy phiên bản mới hơn sự kiện vừa khiến nó được thông báo. Vì vậy pull không tự động “đóng gói tốt hơn”: nó giảm dữ liệu truyền trong lời gọi nhưng có thể tăng bề mặt API và kiến thức observer có về subject.

Khi chuyển Weather Station sang pull, sách đổi `notifyObservers()` để gọi `update()` không tham số và đổi hợp đồng `Observer.update()` tương ứng. Mỗi display tự gọi getter trên `WeatherData` sau khi nhận tín hiệu. Chẳng hạn, `CurrentConditionsDisplay.update()` đọc nhiệt độ và độ ẩm rồi trình bày chúng; thông báo giờ chỉ báo “có thay đổi”, còn giá trị đến từ subject.

`ForecastDisplay` là ví dụ cho observer cần trạng thái riêng: nó triển khai cả `Observer` và `DisplayElement`, giữ tham chiếu tới `WeatherData`, có `currentPressure` ban đầu là `29.92` cùng `lastPressure`, rồi tự đăng ký trong constructor. Khi được báo, `update()` chuyển áp suất hiện tại sang biến “lần trước”, lấy áp suất mới qua getter và gọi `display()`. Vì vậy phép so sánh đầu tiên dùng giá trị khởi tạo `29.92` làm mốc. Bài Code Magnets ở trang 108 yêu cầu xếp các mảnh của lớp này; lời giải trang 114 xác nhận thứ tự field, đăng ký, cập nhật và trình bày.

Push và pull đổi nơi chịu trách nhiệm cung cấp dữ liệu; chúng không tự quyết định toàn bộ độ kết dính.

Sau khi chuyển `Avg/Min/Max` sang pull, test drive ở trang 109 cho cùng ba chuỗi số đo và kết quả hiển thị như trước. Bức thư của Weather-O-Rama ghi nhận thiết kế tạo đủ ba display, cho phép bên thứ ba tự làm display mới và cho người dùng thêm/gỡ display lúc chạy. Đây là lời xác nhận cho mục tiêu mở rộng mà phần mở đầu đặt ra, không phải cam kết về giao nhận bền vững.

Sách nhận xét pull thường được xem là cách đúng hơn, nhưng đó là lựa chọn theo ngữ cảnh chứ không phải luật. Với worker áp dụng cấu hình, push một snapshot có `Version` giúp callback biết chính xác phiên bản nào vừa được công bố. Trong Go, gói field vào một kiểu `ConfigChange` cũng tránh phải thêm một tham số vào chữ ký mỗi khi có field mới. Dù vậy, event vẫn là hợp đồng dữ liệu: đổi nghĩa hoặc thêm field quan trọng cần được đánh giá như thay đổi API.

## Đăng ký callback và gỡ nó theo vòng đời

Worker cần một định danh để service có thể hủy đúng đăng ký của nó. Ví dụ dưới đây dùng tên ổn định của worker làm khóa và từ chối callback rỗng hoặc đăng ký trùng:

```go
var (
    ErrInvalidObserver  = errors.New("observer name and callback are required")
    ErrObserverExists   = errors.New("observer is already registered")
)

type ObserverName string

type observerEntry struct {
    name     ObserverName
    callback ConfigObserver
}

type Notifier struct {
    mu        sync.Mutex
    observers map[ObserverName]ConfigObserver
}

func (n *Notifier) Subscribe(name ObserverName, callback ConfigObserver) error {
    if name == "" || callback == nil {
        return ErrInvalidObserver
    }

    n.mu.Lock()
    defer n.mu.Unlock()

    if _, exists := n.observers[name]; exists {
        return fmt.Errorf("%q: %w", name, ErrObserverExists)
    }
    if n.observers == nil {
        n.observers = make(map[ObserverName]ConfigObserver)
    }
    n.observers[name] = callback
    return nil
}

func (n *Notifier) Unsubscribe(name ObserverName) bool {
    n.mu.Lock()
    defer n.mu.Unlock()

    if _, exists := n.observers[name]; !exists {
        return false
    }
    delete(n.observers, name)
    return true
}
```

`Subscribe` khởi tạo map khi cần, vì vậy zero value của notifier dùng được. Tên worker trùng bị từ chối thay vì âm thầm thay callback cũ. `Unsubscribe` trả `true` khi xóa một đăng ký đang có; gọi lại vẫn để registry ở trạng thái không đăng ký và trả `false`. Registry giữ callback cho tới khi gỡ bỏ, nên chủ sở hữu worker phải hủy đăng ký khi worker dừng. Nếu bỏ quên bước đó, notifier vẫn giữ function value và những giá trị mà closure nắm giữ.

`sync.Mutex` bảo vệ map nhỏ có cả thao tác đọc và ghi. Không nên copy `Notifier` sau khi mutex đã được dùng; hãy truyền con trỏ tới cùng một notifier. Khóa chỉ bảo vệ registry, không biến callback thành an toàn đồng thời.

## Chụp người nghe rồi mới gọi callback

Nếu gọi callback khi đang giữ mutex, callback gọi `Unsubscribe` sẽ chờ chính mutex mà lời gọi `Notify` chưa nhả. Hai bước chờ nhau và chương trình mắc kẹt. Callback cũng có thể đăng ký người nghe mới; vì vậy notifier nên sao chép danh sách hiện tại dưới khóa, nhả khóa, rồi mới gọi code bên ngoài:

```go
func (n *Notifier) Notify(change ConfigChange) error {
    n.mu.Lock()
    snapshot := make([]observerEntry, 0, len(n.observers))
    for name, callback := range n.observers {
        snapshot = append(snapshot, observerEntry{
            name:     name,
            callback: callback,
        })
    }
    n.mu.Unlock()

    var failures []error
    for _, observer := range snapshot {
        if err := observer.callback(change); err != nil {
            failures = append(failures,
                fmt.Errorf("observer %q: %w", observer.name, err))
        }
    }
    return errors.Join(failures...)
}
```

Thứ tự duyệt map không được bảo đảm. Worker không nên phụ thuộc observer nào chạy trước; nếu thứ tự xử lý là một phần nghiệp vụ, hãy biểu diễn thứ tự đó bằng một cơ chế chuyên biệt thay vì trông chờ vào registry. `errors.Join` có từ Go 1.20: mỗi lỗi callback được bọc kèm tên observer, các callback còn lại vẫn chạy, và caller có thể dùng `errors.Is`/`errors.As` để kiểm tra lỗi bên trong.

Khóa được nhả trước vòng gọi callback nên observer có thể đăng ký hoặc tự gỡ bỏ mà không deadlock. Việc đó chỉ tác động tới lần chụp tiếp theo: nếu callback đã nằm trong snapshot, hủy đăng ký giữa lúc phát không rút callback ấy khỏi lần phát đang chạy. Một callback panic không phải error trả về; panic sẽ thoát khỏi `Notify` và có thể khiến những callback phía sau chưa được gọi. Ví dụ không recover panic âm thầm vì như vậy sẽ che một lỗi lập trình.

Mutex cũng giải quyết một việc khác: nếu `Subscribe`, `Unsubscribe` và `Notify` có thể chạy ở các goroutine khác nhau, mọi truy cập map phải được đồng bộ. Nhưng hai lời gọi `Notify` đồng thời vẫn có thể gọi cùng observer đồng thời, vì callback chạy ngoài khóa. Observer phải an toàn với tình huống đó; nếu các thay đổi cấu hình cần đúng thứ tự, service phát sự kiện phải tuần tự hóa chúng hoặc worker phải xử lý version một cách an toàn. `Version` giúp nhận diện snapshot, tự nó không khóa hay sắp thứ tự các callback. [Tài liệu `sync.Mutex`](https://pkg.go.dev/sync#Mutex) và [Go Memory Model](https://go.dev/ref/mem) mô tả khóa và quan hệ đồng bộ; code này dùng khóa cho registry, không tuyên bố toàn bộ công việc callback đã được tuần tự hóa.

## Theo dõi một lần đổi cấu hình và một lần callback lỗi

Giả sử cấu hình hiện tại là phiên bản `17`, tối đa `8` worker. Ba worker đã đăng ký:

| Worker | Giới hạn cục bộ | Kết quả khi nhận tối đa 12 worker |
| --- | ---: | --- |
| `worker-a` | 20 | Áp dụng phiên bản mới. |
| `worker-b` | 10 | Từ chối vì 12 vượt giới hạn cục bộ. |
| `worker-c` | 24 | Áp dụng phiên bản mới. |

Service đã kiểm tra cấu hình mới `{Version: 18, MaxWorkers: 12}` và lưu nó thành công. Sau đó nó gọi `Notify` với snapshot này. Vì thứ tự map không ổn định, ta không dựa vào thứ tự A, B, C. Dù callback nào được gọi trước, cả ba đều có trong snapshot: A và C áp dụng; B trả `ErrCapacity`. `Notify` tiếp tục gọi những callback còn lại và trả lỗi tổng hợp có nguyên nhân của B.

Kết quả có hai phần khác nhau: cấu hình phiên bản 18 đã lưu; một worker chưa áp dụng được. Callback lỗi không làm thay đổi ngược dữ liệu trong kho, cũng không hoàn tác tác dụng phụ mà A hoặc C đã thực hiện. Nếu API chỉ trả về một lỗi chung rồi caller hiểu “cập nhật thất bại, hãy gửi lại từ đầu”, caller có thể lặp một thao tác đã lưu. Service nên báo rõ phiên bản nào đã lưu và lỗi nào thuộc khâu thông báo; retry phải được thiết kế riêng, chẳng hạn worker bỏ qua version đã áp dụng.

Thay đổi đúng một điều kiện: nâng giới hạn của `worker-b` từ `10` lên `12`, giữ quy tắc và các subscriber khác nguyên trạng. Với lần cập nhật kế tiếp lên `MaxWorkers: 12`, B không còn trả `ErrCapacity`; cả ba callback đều thành công và `Notify` trả `nil`. Kết quả này đến từ điều kiện cục bộ của B đã đổi, không phải do notifier tự sửa lỗi.

## Hủy đăng ký và gọi lại có ranh giới rõ

Khi `worker-b` dừng, service gọi `notifier.Unsubscribe("worker-b")`. Nếu việc gỡ xảy ra trước khi `Notify` chụp registry, B không có trong snapshot và không nhận lần phát mới. Nếu gỡ xảy ra sau khi nó đã được chụp, callback đang bay vẫn có thể được gọi một lần; việc gỡ ngăn các snapshot tương lai, không thu hồi code đã được lấy ra để chạy.

Callback có thể gọi `Subscribe` hoặc `Unsubscribe` vì notifier không giữ khóa khi thực thi nó. Callback cũng có thể gọi `Notify` lồng nhau vì không có khóa phát sự kiện; nhưng lần phát lồng sẽ chạy ngay bên trong callback hiện tại, có thể tạo đệ quy hoặc thứ tự khó hiểu. Nếu nghiệp vụ cần hàng đợi có thứ tự, backpressure hay retry, hãy thiết kế hàng đợi riêng thay vì lồng callback.

Không có goroutine nào được tạo trong `Notify`; callback chạy đồng bộ trên goroutine gọi nó. Vì vậy một callback chậm làm chậm người gọi. Nếu nhiều `Notify` chạy đồng thời, cùng một callback có thể được gọi từ nhiều goroutine và cần tự đồng bộ trạng thái của nó. Khi worker dừng, hủy đăng ký là một phần của vòng đời. Nếu callback tự khởi chạy goroutine, trách nhiệm dừng và chờ goroutine đó thuộc về worker; notifier không thể tự biết chúng tồn tại.

## Callback trong bộ nhớ không phải thông điệp bền vững

Observer trong bài này có phạm vi một tiến trình đang sống. Nó không lưu thông điệp, không phát lại cho worker mới đăng ký, không giao tiếp qua mạng, và không tự tiếp tục sau khi process chết. `Notify` trả về chỉ nói vòng gọi đồng bộ đã hoàn thành theo quy tắc callback đang dùng; nó không chứng minh mọi worker ở hệ thống đã áp dụng cấu hình.

Nếu service lưu cấu hình vào database rồi process chết ngay trước `Notify`, database có phiên bản mới nhưng các callback trong process chưa chạy. Nếu cần chuyển thay đổi qua nhiều process, lưu lại để đọc sau khi khởi động lại, phát lại hoặc retry có kiểm soát, cần một giao thức bền vững như transactional outbox kết hợp broker và quy tắc idempotency. Những bảo đảm ấy thuộc thiết kế của broker, outbox và consumer; không tự có chỉ vì ta gọi nó là Observer hay Pub/Sub.

## Tự kiểm tra: callback lỗi có nên rollback cấu hình không?

**Tình huống:** phiên bản cấu hình 18 đã lưu; A và C áp dụng; B trả lỗi do giới hạn cục bộ. Có nên hoàn tác phiên bản 18 vì một callback thất bại?

**Không nên xem rollback là hệ quả tự động của Observer.** Lưu và gọi callback là hai bước; notifier không sở hữu một giao dịch nguyên tử bao trùm database cùng mọi tác dụng phụ của worker. Rollback có thể làm kho chứa phiên bản 17 trong khi A và C vẫn đang chạy phiên bản 18. Hãy trả kết quả thể hiện rõ “đã lưu” và lỗi subscriber, sau đó dùng chính sách sửa cấu hình, thử lại có kiểm soát hoặc cơ chế bền vững phù hợp. Nếu muốn cập nhật tất cả worker như một giao dịch, Observer đơn thuần không cung cấp bảo đảm đó.

## Nguồn và phạm vi áp dụng

Phần nền tảng được diễn giải từ *Head First Design Patterns*, ấn bản 2, chương 2, PDF trang 75–116. Bài đã đọc ví dụ Weather-O-Rama, quan hệ Subject/Observer, loose coupling, push/pull, ví dụ Swing `ActionListener` và lambda, bài tập heat-index, test drive, phần Design Toolbox, challenge, code magnets cùng trang đáp án. Chương recap lại các nguyên tắc chung từ chương Strategy; chi tiết về encapsulation/composition được đặt ở [Strategy](/vi/notes/go/strategy-functions-and-composition/) và [SOLID](/vi/notes/fundamentals/solid/), còn Observer-specific contract và tradeoff được giải thích ở đây. Các ví dụ Java được chuyển thành function callback và registry trong Go; chi tiết framework Java không được xem là quy tắc của Go. Chương 13, PDF trang 609–616, được dùng riêng cho cách catalog xếp Observer vào nhóm Behavioral và mô tả taxonomy; không mở rộng nguồn chương 2 về cơ chế Observer. PDF trang 116 để trống.

Crossword ở trang 112 và đáp án trang 115 là bài ôn từ vựng, không thêm cơ chế mới. Đáp án nhắc lại các từ đã dùng trong chương như `many`, `push`, `heat`, `Observer`, `Swing`, `Publisher`, `notified`, `Subject`, `interface`, `loose`, `listening`, `update` và `order`; trang 116 để trống.

Các quy tắc ngôn ngữ và thư viện Go được đối chiếu với [function types trong Go specification](https://go.dev/ref/spec#Function_types), [package `sync`](https://pkg.go.dev/sync#Mutex), [package `errors`](https://pkg.go.dev/errors#Join), [Go Memory Model](https://go.dev/ref/mem) và [Go Code Review Comments về xử lý lỗi](https://go.dev/wiki/CodeReviewComments#handle-errors). Những tài liệu này xác nhận hành vi của function value, khóa, tổng hợp lỗi và đồng bộ; chúng không biến thiết kế callback trong ví dụ thành một pattern bắt buộc cho mọi ứng dụng.

---
title: "Factory trong Go: tạo đúng dependency và đóng đúng tài nguyên"
category: "Go"
tags: ["golang", "design-patterns", "factory", "functional-options", "resource-lifecycle"]
description: "Phân biệt Simple Factory, Factory Method và Abstract Factory; chọn cấu hình rõ ràng; dựng resource theo thứ tự, dọn phần đã mở khi lỗi và chuyển quyền sở hữu khi khởi tạo thành công."
updated: 2026-11-28
translationKey: "go/factories-and-resource-construction"
---

Khi service bắt đầu chạy, nó có thể phải chọn driver database, tạo repository, mở object store và cache. Endpoint cần dùng những dependency đó, nhưng không nên tự quyết định đang chạy PostgreSQL hay bộ nhớ giả, cũng không nên tự mở rồi đóng connection cho mỗi lần xử lý request. Nếu lựa chọn concrete type nằm rải rác trong chương trình, thêm một backend mới sẽ buộc ta sửa nhiều nơi và dễ tạo ra các tổ hợp cấu hình không nhất quán.

Các factory giúp đưa quyết định tạo object về một ranh giới có chủ đích. Chúng không xóa việc phải tạo concrete type; chúng gom việc đó vào nơi chịu trách nhiệm. Trong Go, ranh giới ấy có thể chỉ là một hàm, một factory object hoặc một tập constructor được chọn tại composition root. Khi resource được mở, ta còn phải trả lời câu hỏi thứ hai: ai sở hữu nó và ai đóng nó nếu lần khởi tạo tiếp theo thất bại?

Bài này đi từ ba dạng factory trong *Head First Design Patterns* sang API cấu hình trong Go, rồi lần theo một storage adapter mở ba dependency. Ta sẽ xác định chính xác ai đang giữ quyền sở hữu trước và sau mỗi bước. Bài giả định bạn đã biết [function](/vi/notes/go/functions/), [interface](/vi/notes/go/interfaces/) và [xử lý lỗi](/vi/notes/go/errors/) trong Go.

Các mảnh code bên dưới là ví dụ thiết kế đã suy luận, chưa được chạy; phần import được lược bỏ. Các kiểu resource được rút gọn để làm rõ hợp đồng mở/đóng, không phải một driver database hoàn chỉnh.

## Khi chương trình có nhiều chỗ biết concrete type

Từ khóa **new** không tự làm thiết kế xấu. Chương 4 bắt đầu bằng một câu hỏi thực tế: tại một thời điểm nào đó, chương trình phải tạo object cụ thể. Vấn đề xuất hiện khi nhiều nơi cùng chứa quyết định kiểu như “nếu chọn món A thì tạo lớp A, nếu chọn B thì tạo lớp B”. Khi danh sách loại thay đổi, từng nhánh điều kiện trở thành một điểm phải nhớ cập nhật.

Ví dụ trong sách là một cửa hàng pizza. Phần xử lý ổn định luôn chuẩn bị bột và sốt, nướng, cắt rồi đóng hộp. Phần thay đổi là danh sách pizza có thể bán. Nếu cả hai việc nằm trong một phương thức, thêm pizza mới buộc ta sửa đúng nơi đang giữ cả quy trình ổn định. Trang bài tập đếm được tám concrete pizza class mà cửa hàng phụ thuộc trực tiếp; thêm cả nhóm California làm số đó thành mười hai.

Ta muốn giữ quy trình chung mà tách quyết định tạo sản phẩm ra khỏi nó. Factory không khiến concrete class biến mất. Nó đặt knowledge về concrete class ở một nơi dễ tìm và dễ thay đổi hơn, còn client phụ thuộc vào hợp đồng mà nó thật sự cần.

Điều này khác với “mọi chỗ đều phải dùng interface”. Từ khóa Java `new` tạo một instance, nhưng điều đáng chú ý trong chương là nó buộc code nêu tên concrete class nào sẽ được tạo. Ví dụ `Duck duck = new MallardDuck()` dùng kiểu Duck ở bên trái nhưng vẫn phụ thuộc trực tiếp vào MallardDuck ở bên phải. Nếu một nhánh điều kiện chọn MallardDuck, DecoyDuck hay RubberDuck tùy tình huống, thêm hoặc bỏ loại vịt sẽ làm nhánh đó phải đổi.

Factory không có nghĩa là ta không bao giờ viết `new`. Một nơi nào đó vẫn phải khởi tạo concrete object. Câu hỏi thiết kế là nơi nào nên biết quyết định đó và những phần nào không nên bị kéo theo mỗi khi danh sách implementation thay đổi. Chương không bảo phải giấu mọi lần khởi tạo; nó cảnh báo rằng để client tự chọn concrete class có thể ghép client với chi tiết dễ đổi. Nếu kiểu ổn định, được tạo tại một composition root duy nhất và không cần thay thế trong kiểm thử hay cấu hình, thêm factory chỉ để tránh viết từ khóa `new` sẽ làm code vòng vèo. Cần tìm một điểm thay đổi thật sự trước khi đưa thêm abstraction.

Ví dụ con vịt trên trang tiếp theo cho thấy nhánh lựa chọn cụ thể:

| Tình huống | Kiểu được khởi tạo |
| --- | --- |
| Đi picnic | `MallardDuck` |
| Đi săn | `DecoyDuck` |
| Chơi trong bồn tắm | `RubberDuck` |

Biến có thể được khai báo theo kiểu chung `Duck`, nhưng câu lệnh tạo object vẫn phải gọi tên một trong ba concrete class. Khi quyết định đó nằm ở nhiều client, đổi điều kiện hoặc thêm loại vịt đòi phải sửa từng client.

## Simple Factory gom một quyết định tạo object

Simple Factory nhận một yêu cầu, chọn concrete type phù hợp và trả sản phẩm theo hợp đồng chung. Sau đó client dùng sản phẩm mà không phải tự viết lại nhánh lựa chọn. Một factory như vậy có thể phục vụ nhiều client: nơi đặt hàng, menu hiển thị loại pizza và luồng giao hàng đều có thể hỏi cùng một factory.

Sách gọi Simple Factory là một idiom hữu ích, không phải một GoF design pattern chính thức. Một số codebase viết hàm tạo dưới dạng static method; cách đó tiện nếu không cần tạo factory object, nhưng không cho phép thay hành vi bằng cách thay instance hay subclass. Trong Go, một hàm thường đủ cho một quyết định cục bộ:

~~~go
type BackendKind string

const (
    BackendPostgres BackendKind = "postgres"
    BackendMemory   BackendKind = "memory"
)

type StorageAdapter interface {
    io.Closer
}

type BackendConstructor func(StorageConfig) (StorageAdapter, error)

func newStorageAdapter(kind BackendKind, cfg StorageConfig) (StorageAdapter, error) {
    var constructor BackendConstructor
    switch kind {
    case BackendPostgres:
        constructor = newPostgresStorage
    case BackendMemory:
        constructor = newMemoryStorage
    default:
        return nil, fmt.Errorf("unsupported storage backend %q", kind)
    }
    return constructor(cfg)
}
~~~

Đây là một minh họa cho nơi chọn và tạo concrete backend, không phải yêu cầu phải tạo đúng những kiểu trên. Factory trả sản phẩm theo hợp đồng chung; nhánh không hợp lệ trả lỗi có ý nghĩa thay vì trả nil rồi để lỗi xuất hiện muộn ở lần dùng đầu tiên. Factory vẫn biết các constructor concrete, nhưng client của nó không phải lặp lại cùng nhánh lựa chọn.

Trong ví dụ pizza, lần đầu `orderPizza` vừa chọn loại pizza vừa giữ quy trình `prepare → bake → cut → box`. Sách thử viết `new Pizza()`, nhưng Pizza được định làm lớp trừu tượng nên không thể khởi tạo trực tiếp. Chuyển sang các nhánh tạo CheesePizza, GreekPizza hay PepperoniPizza giải quyết việc có sản phẩm cụ thể, nhưng mỗi thay đổi menu lại buộc mở cùng method. Khi Greek ít được gọi, cửa hàng bỏ nó; khi đối thủ thêm Clam và Veggie, cửa hàng lại thêm hai nhánh. Cái thay đổi là quyết định chọn sản phẩm, còn thứ tự chuẩn bị và phục vụ vẫn vậy.

SimplePizzaFactory kéo các nhánh tạo pizza ra khỏi `PizzaStore.orderPizza`. Factory có một trách nhiệm: tạo pizza phù hợp với yêu cầu. Store giữ factory, truyền loại pizza cho `createPizza`, nhận về một object theo hợp đồng `Pizza`, rồi tiếp tục gọi `prepare`, `bake`, `cut`, `box`. Như vậy một factory có thể phục vụ nhiều client và thay đổi mapping sản phẩm tập trung ở một chỗ.

Sơ đồ ở trang 155 đặt PizzaStore ở vai trò client: store gọi SimplePizzaFactory.createPizza(), rồi nhận lại sản phẩm theo kiểu Pizza. Factory là nơi trong ứng dụng biết các lớp pizza cụ thể; Pizza là hợp đồng/lớp trừu tượng mà sản phẩm dùng để cung cấp prepare(), bake(), cut() và box(). Các loại CheesePizza, VeggiePizza, ClamPizza và PepperoniPizza triển khai hợp đồng đó. Ghi chú của sách cũng nhắc rằng “implement an interface” đôi khi được dùng theo nghĩa rộng: lớp cụ thể thực hiện hợp đồng của lớp cha trừu tượng, không nhất thiết phải dùng đúng từ khóa Java `implements`.

Các franchise cần phong cách vùng miền khác nhau nhưng muốn dùng chung PizzaStore. New York chuộng đế mỏng, sốt đậm vị và ít cheese; Chicago dùng đế dày, sốt nhiều và nhiều cheese; California có phong cách riêng, đôi khi dùng đế mỏng giòn và topping như trái cây hoặc hạt. Ta có thể truyền SimplePizzaFactory phù hợp khi dựng từng store. Composition đổi nơi tạo pizza mà không phải viết lại quy trình chung.

Nhưng Simple Factory chỉ kiểm soát việc tạo pizza. Một franchisee vẫn có thể tự đổi cách nướng, quên cắt pizza hoặc dùng hộp của bên thứ ba. Nếu yêu cầu là mọi cửa hàng giữ cùng quy trình mà vẫn tạo pizza đúng vùng, factory cần nằm trong một framework do PizzaStore kiểm soát. Đây là vấn đề dẫn tới Factory Method. Static factory method tránh tạo instance nhưng cũng không thể thay implementation bằng cách đổi factory object; câu hỏi về việc đổi factory qua composition là gợi ý, không phải một hệ thống plugin tự động.

## Factory Method giữ quy trình và giao việc tạo sản phẩm cho creator

Factory Method đóng gói việc tạo object trong một method của creator và giao cho subclass quyết định concrete product nào cần tạo. Creator giữ quy trình ổn định, gọi factory method rồi làm việc với kết quả qua kiểu trừu tượng. Với pizza, `PizzaStore` giữ `orderPizza`; `NYPizzaStore` và `ChicagoPizzaStore` triển khai `createPizza` để chọn sản phẩm vùng miền. Factory method có thể nhận loại pizza hoặc không cần tham số nếu creator luôn tạo một loại.

Điểm quan trọng là subclass không tự thức dậy rồi quyết định trong lúc chạy. Ứng dụng đã chọn một concrete creator, chẳng hạn NYPizzaStore, trước khi gọi orderPizza. Từ góc nhìn của quy trình chung, factory method cung cấp product đúng hợp đồng mà không buộc orderPizza biết lớp cụ thể nào được tạo.

Luồng gọi trong ví dụ sách là:

1. Client chọn và tạo `NYPizzaStore` hoặc `ChicagoPizzaStore` trước. Ethan chọn cửa hàng New York; Joel chọn cửa hàng Chicago.
2. Mỗi người gọi cùng method `orderPizza("cheese")` trên store mình đã chọn.
3. `orderPizza` gọi `createPizza`; Java dispatch tới implementation của subclass store tương ứng và nhận lại pizza vùng đó.
4. Store giữ kết quả theo kiểu `Pizza`, rồi chạy cùng thứ tự `prepare`, `bake`, `cut`, `box`. `orderPizza` không cần biết concrete pizza vừa được tạo là lớp nào.

Các lớp sản phẩm cho thấy phần chung và phần thay đổi nằm ở đâu. Lớp trừu tượng `Pizza` giữ tên, loại bột, sốt và danh sách topping; `prepare` đưa nguyên liệu vào theo thứ tự, còn `bake` mặc định nướng 25 phút ở 350 độ và `box` dùng hộp chính thức của cửa hàng. Lát cắt mặc định là đường chéo. `NYStyleCheesePizza` đặt bột mỏng, sốt marinara và topping phô mai Reggiano bào; `ChicagoStyleCheesePizza` dùng bột đế dày, sốt plum tomato và mozzarella bào sợi, đồng thời override `cut` để chia miếng vuông. Cùng một lệnh đặt cheese vì thế vẫn chạy qua một quy trình chung nhưng tạo recipe và cách cắt theo đúng store.

| Vai trò | Lớp trong ví dụ | Trách nhiệm |
| --- | --- | --- |
| Creator | `PizzaStore` | Giữ `orderPizza` và khai báo điểm tạo `createPizza`. |
| Concrete creator | `NYPizzaStore`, `ChicagoPizzaStore` | Chọn các concrete pizza thuộc vùng của mình. |
| Product | `Pizza` | Hợp đồng chung mà quy trình đặt hàng sử dụng. |
| Concrete product | `NYStyle...Pizza`, `ChicagoStyle...Pizza` | Cung cấp recipe và hành vi riêng, như cách cắt pizza Chicago. |

Test drive trên trang 168 tạo cả hai store và đặt cùng loại cheese. Phần log trước đó cho thấy trình tự chuẩn bị, nướng, cắt, đóng hộp giống nhau; tên kết quả xác nhận mỗi store trả sản phẩm riêng:

~~~text
Ethan ordered a NY Style Sauce and Cheese Pizza
Joel ordered a Chicago Style Deep Dish Cheese Pizza
~~~

Sơ đồ ở cuối đoạn đặt creator hierarchy và product hierarchy cạnh nhau: mỗi concrete creator biết cách tạo một nhóm sản phẩm vùng miền, còn creator cấp cao chỉ phụ thuộc vào `Pizza`. Đây là hai cây lớp song song vì mỗi cửa hàng cụ thể tương ứng với các sản phẩm mà nó có thể làm; factory method giữ mapping ấy tại subclass. Method có thể nhận tham số để chọn trong nhiều product hoặc không nhận tham số nếu chỉ tạo một loại. Nếu truyền chuỗi tùy ý như “CalmPizza”, lỗi chỉ được phát hiện khi chạy; enum, hằng số có kiểu hoặc kiểu dữ liệu riêng giúp biểu diễn lựa chọn hợp lệ rõ hơn.

Listing của NYPizzaStore trong chương xử lý bốn lựa chọn cheese, veggie, clam và pepperoni; nhánh mặc định trả `null`. Nếu loại pizza không hợp lệ mà orderPizza vẫn gọi `prepare()`, chương trình có thể lỗi vì đang gọi method trên giá trị rỗng. Khi chuyển sang Go, nên để createPizza trả `(Pizza, error)` để caller xử lý rõ lựa chọn không được hỗ trợ thay vì truyền nil xuống quy trình.

Go không có class inheritance như Java, vì vậy không cần ép Factory Method thành một cây subclass. Có thể diễn đạt cùng mục tiêu bằng một interface do client tiêu thụ, một function được truyền vào, hoặc một constructor cụ thể được chọn ở composition root. Thứ cần giữ là ranh giới: nơi chứa quy trình chỉ dùng product contract; nơi được giao quyền tạo product mới biết implementation cụ thể.

Phần hỏi đáp của chương làm rõ thêm ba điểm. Factory Method vẫn có ích với một concrete creator nếu ta muốn thay implementation của product mà không sửa quy trình dùng nó; creator cũng có thể cung cấp một factory method mặc định thay vì luôn bắt buộc subclass. Method có thể nhận loại product hoặc không nhận tham số. Nếu dùng chuỗi như `"CalmPizza"`, lỗi chính tả chỉ lộ ra lúc chạy; kiểu liệt kê, hằng số có kiểu hay một kiểu riêng giúp giới hạn lựa chọn hợp lệ. Điểm phân biệt Simple Factory không nằm ở hình dạng của một nhánh `switch`: Simple Factory là object được compose vào client, còn Factory Method là điểm tạo được đặt trong creator có quy trình chung và được concrete creator đã chọn cung cấp.

Đáp án bài tập vùng miền áp dụng cùng cấu trúc: `ChicagoPizzaStore` và `CaliforniaPizzaStore` có creator riêng; mỗi `createPizza` ánh xạ cheese, veggie, clam và pepperoni sang concrete pizza của vùng đó, rồi trả `null` nếu nhận loại không hỗ trợ. Bài vẽ California yêu cầu thêm một bộ creator/product song song. Phần gợi ý topping vui nhộn gồm khoai tây nghiền với tỏi nướng, sốt BBQ, artichoke, kẹo M&M và đậu phộng; đây là ví dụ cho bài tập sáng tạo, không phải công thức pizza chuẩn.

Bài đếm dependency dùng `DependentPizzaStore` để cho thấy cái giá của việc tạo trực tiếp: bốn loại pizza New York cộng bốn loại Chicago khiến store biết tám concrete class; thêm bốn loại California nâng con số lên mười hai. Các nhánh vùng miền cùng nằm trong một method, nên thêm một vùng làm phần điều phối phình ra. Với style không được nhận diện, code in lỗi rồi trả `null`. Với type không được nhận diện bên trong một style hợp lệ, biến `pizza` vẫn rỗng nhưng code tiếp tục gọi `prepare()`; đây là lỗi do hợp đồng tạo sản phẩm chưa biểu diễn trường hợp thất bại an toàn.

Lời giải `ChicagoPizzaIngredientFactory` giữ nguyên một family tương thích: `ThickCrustDough`, `PlumTomatoSauce`, `MozzarellaCheese`, nhóm rau gồm `BlackOlives`, `Spinach`, `EggPlant`, cùng `SlicedPepperoni` và `FrozenClams`. Ô chữ cuối chương gom lại từ vựng đã học: **Concrete Creator**, **Object Composition**, **Family**, **Subclass**, **Simple Factory**, **Creator**, **Reggiano**, **Concrete Factory**, **Implementation**, **NY Style**, **Factory Method**, **Chicago Style**, **Pizza**, **Dependent** và **Encapsulate**. Đây là phần ôn khái niệm, không phải một pattern mới.

## Dependency Inversion là hướng dẫn về mũi tên phụ thuộc

Trong ví dụ “very dependent”, PizzaStore khởi tạo trực tiếp mọi kiểu pizza. Store là phần điều phối quy trình, nhưng lại phải biết từng concrete product. Thay đổi sản phẩm vì thế lan lên nơi không cần quan tâm đến công thức cụ thể.

Nguyên tắc trong sách được tóm gọn là phụ thuộc vào abstraction thay vì concrete class. Nó gần với lời khuyên “program to an interface”, nhưng đi xa hơn: module cấp cao không nên phụ thuộc module cấp thấp; cả hai cùng phụ thuộc vào một abstraction. Sau khi áp dụng Factory Method, `PizzaStore` dùng hợp đồng `Pizza`, còn concrete pizza cũng thực hiện hợp đồng đó. Mũi tên phụ thuộc đổi từ một store biết từng lớp pizza sang hai phía cùng biết kiểu `Pizza`:

~~~text
Trước: PizzaStore → các concrete pizza
Sau:  PizzaStore → Pizza ← các concrete pizza
~~~

Factory Method tách các nhánh tạo object khỏi `orderPizza`; Dependency Inversion giải thích hướng của các mũi tên còn lại. Factory Method là một cách áp dụng nguyên tắc này, không phải cách duy nhất. Store không còn phải import từng lớp product để điều phối quy trình.

Phần “đảo chiều suy nghĩ” trong sách bắt đầu từ các sản phẩm: `CheesePizza`, `VeggiePizza` và `ClamPizza` đều là pizza, vậy chúng có thể chia sẻ abstraction `Pizza` nào? Sau khi xác định hợp đồng chung, ta thiết kế store dựa trên hợp đồng đó thay vì bắt đầu bằng một store biết trước mọi concrete class. Factory vẫn phải khởi tạo sản phẩm thật; nó chỉ gom quyết định ấy ở nơi có trách nhiệm tạo object.

Đây là nguyên tắc để xem xét coupling, không phải luật cấm mọi concrete type. Nếu một kiểu ổn định và gần như chắc chắn không đổi, khởi tạo nó trực tiếp có thể đơn giản hơn. Câu hỏi hữu ích là: khi thêm một loại mới, ta muốn sửa đúng điểm nào? Nếu phải mở nhiều client để cập nhật cùng một nhánh, quyết định tạo object đang nằm sai ranh giới.

Các guideline trong sách như “đừng giữ reference tới concrete class” được trình bày như lời nhắc để giảm phụ thuộc, không thể hiểu theo nghĩa đen cho mọi chương trình. Factory cũng vẫn phải gọi constructor concrete. Nó chỉ gom và cô lập quyết định đó, chứ không làm chương trình miễn nhiễm với thay đổi hay xóa bỏ mọi dependency.

Ba lời nhắc cụ thể trong chương là: tránh để biến giữ reference trực tiếp tới concrete class; tránh derive từ concrete class; và tránh override một method đã có implementation ở base class nếu base class được định làm abstraction chung. Đây là guideline có điều kiện, không phải phép kiểm tra máy móc: chương lấy `String` làm ví dụ về kiểu ổn định có thể khởi tạo trực tiếp. Khi một loại thường xuyên đổi, factory giúp khoanh vùng thay đổi; khi nó gần như cố định, abstraction thêm vào có thể chỉ tăng độ phức tạp.

## Abstract Factory tạo một họ sản phẩm khớp nhau

Một pizza vùng New York dùng bột mỏng, sốt marinara, cheese Reggiano và clams tươi; Chicago dùng bột dày, sốt cà chua kiểu khác, mozzarella và clams đông lạnh. Câu chuyện còn là kiểm soát chất lượng: một số franchisee thay nguyên liệu bằng loại rẻ hơn để tăng lợi nhuận, làm sản phẩm và uy tín thương hiệu suy giảm. Ta cần đưa đúng một nhóm ingredient cho từng vùng, không chỉ tạo một product đơn lẻ hay vô tình ghép bột New York với sốt Chicago.

Abstract Factory định nghĩa một interface tạo một họ product liên quan mà không buộc client biết concrete class. Mỗi concrete factory tạo phiên bản của cùng nhóm sản phẩm cho một bối cảnh. `PizzaIngredientFactory` trong sách có method tạo dough, sauce, cheese, vegetables, pepperoni và clam. `NYPizzaIngredientFactory` cùng `ChicagoPizzaIngredientFactory` trả những phiên bản khác nhau của các product đó.

Sách đưa ra thứ tự triển khai rõ ràng: tạo một factory con cho mỗi vùng và cài đặt từng method; tạo các lớp ingredient concrete, dùng chung lớp nào nếu vùng khác nhau có cùng nguyên liệu; cuối cùng nối factory theo vùng vào code PizzaStore hiện có. Mỗi factory cung cấp trọn family mà pizza vùng đó cần, nên quyết định chọn vùng phải xảy ra trước khi nấu.

Khi refactor, lớp trừu tượng `Pizza` giữ các ingredient của từng instance thành field và chuyển `prepare` thành method trừu tượng: mỗi loại pizza tự xin đúng nguyên liệu. Các method chung như `bake`, `cut`, `box` và lấy tên vẫn nằm ở lớp Pizza.

Client nhận factory qua composition. Cụ thể, `PizzaStore.createPizza` chọn ingredient factory vùng và tạo `CheesePizza(factory)`; `CheesePizza` lưu factory trong field rồi hỏi nó dough, sauce và cheese khi `prepare` chạy. `ClamPizza` cũng hỏi factory để lấy clam. Pizza chỉ biết mình cần những ingredient nào, không biết đang dùng factory vùng nào. Việc này gom khác biệt NY/Chicago vào family factory, nên không cần duy trì riêng `NYStyleCheesePizza` và `ChicagoStyleCheesePizza` khi phần chuẩn bị chung giống nhau.

Hai pattern phối hợp nhưng giữ hai trách nhiệm khác nhau: Factory Method trong `PizzaStore` chọn loại pizza và vùng; Abstract Factory bên trong pizza tạo các ingredient của vùng đó. Sau `prepare`, `orderPizza` vẫn chạy chung `bake`, `cut`, `box`. Vì vậy ta có thể đổi family ingredient mà không viết lại luồng đặt hàng hay thuật toán chuẩn bị pizza.

Trong sơ đồ tổng quát, ConcreteFactory cung cấp các product thuộc cùng một family; ví dụ một factory trả ProductA và ProductB theo cùng bối cảnh. Client viết theo AbstractFactory và abstraction của từng product; lúc chạy, composition cung cấp ConcreteFactory phù hợp. Trong ví dụ pizza, `PizzaIngredientFactory` là AbstractFactory, các factory vùng là ConcreteFactory, còn dough, sauce, cheese và clam là các product. `Pizza` gọi factory để lấy chúng; `PizzaStore` chọn factory vùng và truyền vào pizza.

Sơ đồ tiếp theo mở rộng lên ba family. New York dùng bột mỏng, marinara, Reggiano và clams tươi; Chicago dùng bột dày, sốt plum tomato, mozzarella và clams đông lạnh. California được phác họa với bột rất mỏng, sốt bruschetta, goat cheese và clams tươi. Sách ghi còn các ingredient khác như rau và gia vị nhưng chưa nêu hết ở sơ đồ này, nên không nên tự điền giá trị chưa được xác nhận.

Tính nhất quán là lý do để gom các factory method vào một Abstract Factory. Không phải cứ constructor có nhiều dependency là ta nên tạo một factory interface lớn. Nếu cache, database và object store được triển khai, cấu hình và thay đổi độc lập, gộp chúng vào một “family” chỉ để giảm số dòng sẽ tạo abstraction sai. Chỉ gom thành họ khi chúng thực sự phải được chọn cùng nhau hoặc phải tương thích với nhau.

Các implementation trong chương cho thấy “cùng một họ” vẫn có thể cụ thể đến mức nào:

| Thành phần | New York | Chicago |
| --- | --- | --- |
| Bột | Thin crust | Thick crust |
| Sốt | Marinara | Plum tomato |
| Cheese chính | Reggiano | Mozzarella |
| Rau ví dụ | Garlic, onion, mushroom, red pepper | Eggplant, spinach, black olives |
| Pepperoni | Sliced pepperoni | Sliced pepperoni dùng chung |
| Clam | Fresh clams | Frozen clams |

Mỗi factory triển khai method tạo dough, sauce, cheese, vegetables, pepperoni và clam. Bản New York trả `ThinCrustDough`, `MarinaraSauce`, `ReggianoCheese`, một danh sách rau gồm garlic, onion, mushroom và red pepper, `SlicedPepperoni` dùng chung, cùng `FreshClams`. Method tạo vegetables trả về một danh sách; factory theo vùng vẫn có thể dùng chung một concrete ingredient class như pepperoni khi sản phẩm giống nhau. Pizza store chọn factory vùng rồi truyền nó vào pizza; từng pizza hỏi đúng factory khi chuẩn bị nguyên liệu. Vì thế chất lượng và nguồn cung được gom cùng một nơi, trong khi quy trình nướng vẫn ở store. Bài tập cuối block yêu cầu tự viết `ChicagoPizzaIngredientFactory`; đáp án trong sách giữ family Chicago gồm bột dày, sốt plum tomato, mozzarella, eggplant, spinach, black olives, sliced pepperoni và frozen clams.

Abstract Factory có một chi phí dễ bỏ sót: thêm một loại product mới thường phải thêm method vào factory interface và triển khai method đó ở mọi concrete factory. Sách minh họa việc thêm ingredient làm thay đổi cả hợp đồng lẫn các factory vùng. Sự nhất quán đổi lại số điểm phải sửa khi cấu trúc của họ product thay đổi.

## Ba kiểu factory khác nhau ở điều chúng đóng gói

| Cách làm | Quyết định được gom ở đâu? | Hợp khi | Chi phí cần nhớ |
| --- | --- | --- | --- |
| Simple Factory | Một hàm hoặc object ánh xạ yêu cầu thành một concrete product. | Có một nhánh tạo object dùng chung ở vài client. | Thay đổi sản phẩm vẫn sửa factory; factory chưa áp đặt workflow. |
| Factory Method | Concrete creator ghi đè/triển khai điểm tạo trong workflow chung. | Quy trình phải ổn định, còn product thay đổi theo creator đã chọn. | Tạo thêm creator/product có thể làm cây kiểu lớn; Go không cần mô phỏng inheritance. |
| Abstract Factory | Một object factory tạo nhiều product cùng một họ. | Product phải tương thích theo vùng, provider hoặc môi trường. | Thêm loại product làm rộng interface và mọi concrete factory. |

Factory Method thường dựa vào inheritance để chọn hành vi tạo product; Abstract Factory thường dựa vào composition để truyền một object có nhiều method tạo product. Một Abstract Factory có thể tự cài từng method bằng Factory Method; hai ý tưởng có thể cùng xuất hiện trong một thiết kế nhưng ý định của chúng khác nhau.

Factory Method thường nói “ai tạo product mà workflow này dùng”; Abstract Factory nói “hãy tạo đủ một họ product tương thích”. Simple Factory chỉ nói “hãy gom lựa chọn concrete type vào một nơi”. Dùng đúng tên giúp thảo luận trade-off; không cần đặt tên pattern cho một hàm constructor bình thường.

Design Toolbox của chương gom lại cùng một ý: các factory đều đóng gói object creation và giúp client ít phụ thuộc concrete class hơn. Simple Factory là idiom gọn để tách một nhánh chọn kiểu. Factory Method dựa vào inheritance và giao điểm tạo object cho subclass. Abstract Factory dựa vào composition và interface có nhiều method để tạo một family liên quan. Cả hai pattern chính thức đều hỗ trợ loose coupling và hướng phụ thuộc vào abstraction; đó là mục tiêu thiết kế, không phải lời hứa rằng sẽ không còn concrete dependency nào.

Crossword cuối chương nhắc lại cùng bộ từ vựng: concrete creator, subclass, creator, Reggiano, concrete factory, implementation, Factory Method, Chicago style, Pizza abstraction, dependent, encapsulate, object composition, product family, Simple Factory và NY style. Đây là phần ôn vai trò và khái niệm vừa học, không phải một pattern mới.

## Ở Go, lựa chọn thường thuộc composition root

Composition root là nơi chương trình nối các dependency ở lúc khởi động: đọc cấu hình, chọn implementation, mở resource và truyền adapter đã sẵn sàng vào service. Đây là vị trí phù hợp để chứa một switch chọn PostgreSQL hay memory adapter, hoặc để chọn concrete factory cho một product family.

Không cần để service đọc environment variable rồi tự tạo connection trong mỗi method. Service nên nhận hợp đồng mà nó dùng; composition root chịu trách nhiệm chọn cách triển khai. Nếu chỉ có một triển khai ổn định, có thể truyền thẳng concrete constructor hoặc function. Khi có nhiều biến thể phải được chọn cùng nhau, một factory interface có thể làm lựa chọn đó rõ ràng.

Tạo object và sở hữu resource là hai việc liên quan nhưng không giống nhau. Factory quyết định object nào sẽ được tạo. Resource owner chịu trách nhiệm đóng handle đã mở. Nếu một factory chỉ trả io.Closer mà không nói ai sở hữu, client có thể đóng nhầm resource dùng chung hoặc không ai đóng nó cả. Hợp đồng constructor phải nói rõ resource thuộc về ai sau thành công và ai dọn phần đã mở khi thất bại.

## Chọn Config struct, Builder hay functional options

Một API tạo server hoặc storage adapter cần tách tham số bắt buộc khỏi các tùy chọn bổ sung. Address hay driver cần thiết để biết tạo gì nên thường nằm trong tham số bắt buộc. Timeout, pool size hay một chính sách phụ có thể là optional configuration.

Config struct phù hợp khi số tùy chọn còn ít và zero value có ý nghĩa rõ. Nó giữ API gọn và cho phép thêm field mà caller không phải đổi danh sách tham số. Nhưng struct không tự phân biệt “caller không cung cấp” với “caller cố tình chọn zero”. Trong ví dụ port của *100 Go Mistakes*, port vắng mặt dùng giá trị mặc định, còn port bằng 0 yêu cầu hệ thống cấp port ngẫu nhiên. Hai trạng thái đó không thể biểu diễn bằng một int đơn giản; cần pointer, cờ đã-set hoặc option function để giữ sự khác biệt.

Builder tách việc thiết lập cấu hình khỏi struct kết quả. Nó hữu ích khi có nhiều bước, có quan hệ giữa các bước hoặc muốn gom một quá trình dựng có trạng thái. Đổi lại, nó thêm kiểu và method. Nếu method builder không thể trả error vì caller muốn chain method, validation có thể bị đẩy sang Build; khi đó lỗi xuất hiện muộn hơn và nhiều lỗi tùy chọn cần được gom lại.

Functional options cho caller truyền các function mô tả phần thay đổi. Constructor giữ default, áp dụng option, kiểm tra cấu hình rồi mới tạo resource. *100 Go Mistakes* dùng kiểu Option là function nhận con trỏ tới cấu hình nội bộ và trả error. Kiểu function hợp lệ theo Go; function literal có thể giữ giá trị truyền vào qua closure. Variadic parameter cho phép caller không truyền option nào nếu muốn cấu hình mặc định.

### Ví dụ port: không truyền và truyền `0` mang hai ý nghĩa

Giả sử API công bố port mặc định là `8080`. Khi caller không truyền option, constructor dùng port đó. Khi caller truyền `WithPort(0)`, đây không phải “bỏ qua cấu hình”: nó yêu cầu hệ điều hành chọn một port khả dụng. Port dương yêu cầu bind đúng port đó; port âm phải bị từ chối trước khi mở listener.

| Lời gọi | Cấu hình sau khi áp dụng option | Kết quả mong đợi |
| --- | --- | --- |
| `NewServer()` | Port mặc định, ví dụ `8080` | Lắng nghe ở port đã công bố làm mặc định |
| `NewServer(WithPort(0))` | `0` được giữ nguyên | Hệ điều hành chọn port khả dụng; đọc port thực tế từ `listener.Addr()` |
| `NewServer(WithPort(9000))` | `9000` | Bind vào port `9000`, hoặc trả lỗi nếu không bind được |
| `NewServer(WithPort(-1))` | Không tạo cấu hình hợp lệ | Trả lỗi trước khi tạo listener |

Sơ đồ của Hình 2.10 trên trang 63 diễn tả đúng cơ chế: option là function đóng trên giá trị caller đưa vào; khi constructor gọi function đó, nó sửa cấu hình nội bộ. Luồng vì thế là `default → áp dụng lần lượt từng option → xác thực → mở listener`. Chẳng hạn `net.Listen("tcp", ":0")` trả về một `net.Listener`; `listener.Addr()` cho biết port hệ điều hành đã chọn. `8080` trong bảng chỉ là giá trị minh họa, còn default cụ thể là một phần hợp đồng của API.

Thứ tự option cũng là một phần hành vi. Trong ví dụ của sách, nếu truyền `WithPort(8000)` rồi `WithPort(9000)`, lần áp dụng sau ghi đè giá trị trước. Đoạn parser `maxOpen` bên dưới chọn chính sách khác: từ chối khai báo trùng. Cả hai đều có thể hợp lý; API cần chọn và nói rõ một quy tắc, vì caller có thể vô tình truyền hai option cùng chỉnh một trường.

~~~go
type options struct {
    maxOpen    int
    maxOpenSet bool
}

type Option func(*options) error

func WithMaxOpenConnections(n int) Option {
    return func(o *options) error {
        if n < 1 {
            return fmt.Errorf("max open connections must be positive")
        }
        if o.maxOpenSet {
            return fmt.Errorf("max open connections specified more than once")
        }

        o.maxOpen = n
        o.maxOpenSet = true
        return nil
    }
}

func parseOptions(opts []Option) (options, error) {
    result := options{maxOpen: 20}
    for i, opt := range opts {
        if opt == nil {
            return options{}, fmt.Errorf("option %d is nil", i+1)
        }
        if err := opt(&result); err != nil {
            return options{}, fmt.Errorf("apply option %d: %w", i+1, err)
        }
    }
    return result, nil
}
~~~

Option cụ thể ở đây chỉ để minh họa: không cho pool size bằng 0 và từ chối khai báo lặp. Một API khác có thể chọn quy tắc “giá trị cuối thắng”, nhưng phải nói rõ quy tắc đó. Nếu 0 là một lựa chọn hợp lệ, như port ngẫu nhiên trong ví dụ sách, cờ maxOpenSet cho thấy sự hiện diện; một pointer cũng biểu diễn được nhưng làm caller phải tạo biến và truyền địa chỉ.

Functional options không phải đáp án mặc định cho mọi constructor. Một Config struct đơn giản dễ đọc hơn khi có vài trường và zero value không mơ hồ. Builder hợp khi có quá trình dựng nhiều bước. Functional options hữu ích khi muốn giữ lời gọi mặc định ngắn, mở rộng dần optional setting và cần mỗi option xác thực đầu vào. Google Go Style Guide nhấn mạnh clarity, simplicity và least mechanism; cách tạo API nên làm lời gọi dễ hiểu, không phải chỉ làm chữ ký trông linh hoạt.

## Xác thực hết cấu hình trước khi mở resource

Trước khi mở database, cache hay file, constructor nên áp dụng option và kiểm tra những gì có thể biết ngay: driver có được hỗ trợ không, DSN có thiếu không, pool size có hợp lệ không, hai option có xung đột không. Nếu config sai, trả lỗi khi chưa sở hữu resource nào; lúc đó không cần rollback.

Config có thể giữ dữ liệu thuần:

~~~go
type StorageConfig struct {
    Backend            BackendKind
    Database           string
    Bucket             string
    CacheURL           string
    MaxOpenConnections int
}
~~~

Validation là quy tắc của luồng khởi tạo, nên đặt trong hàm của service/composition layer thay vì biến struct cấu hình thành nơi chứa nghiệp vụ:

~~~go
func validateStorageConfig(cfg StorageConfig) error {
    if cfg.Database == "" {
        return errors.New("database connection is required")
    }
    if cfg.Bucket == "" {
        return errors.New("object bucket is required")
    }
    if cfg.CacheURL == "" {
        return errors.New("cache endpoint is required")
    }
    if cfg.MaxOpenConnections < 1 {
        return errors.New("max open connections must be positive")
    }
    return nil
}
~~~

Luồng khởi tạo nối hai phần lại: parse option, đưa giá trị đã giải quyết vào Config, validate, rồi mới gọi factory đã được composition root chọn. Ba bước đầu không sở hữu resource nào; chỉ openStorage bắt đầu nhận ownership:

~~~go
func NewStorage(
    ctx context.Context,
    cfg StorageConfig,
    factory StorageFactory,
    opts ...Option,
) (*Storage, error) {
    configured, err := parseOptions(opts)
    if err != nil {
        return nil, err
    }

    if configured.maxOpenSet {
        cfg.MaxOpenConnections = configured.maxOpen
    } else if cfg.MaxOpenConnections == 0 {
        cfg.MaxOpenConnections = configured.maxOpen // default is 20
    }
    if err := validateStorageConfig(cfg); err != nil {
        return nil, err
    }
    if factory == nil {
        return nil, errors.New("storage factory is required")
    }
    return openStorage(ctx, cfg, factory)
}
~~~

Trong luồng này, `MaxOpenConnections` trong Config là giá trị caller chọn; option chỉ ghi đè nó khi được truyền. Nếu cả hai đều vắng mặt, default 20 từ `parseOptions` được dùng. Vì vậy `0` trong Config có nghĩa là “để constructor dùng default”; nếu caller cần biểu diễn một giá trị zero có nghĩa riêng, API phải dùng một pointer, cờ presence hoặc option rõ ràng như phần trên.

Điều kiện `factory == nil` chỉ phát hiện một interface nil. Nó không phát hiện interface đang chứa một con trỏ concrete nil. Composition root cần bảo đảm không đưa typed-nil factory vào; nếu API phải nhận đầu vào không tin cậy, hãy xác thực giá trị concrete theo hợp đồng cụ thể thay vì cho rằng so sánh interface nil đã đủ.

Một số lỗi chỉ lộ ra khi thật sự kết nối tới provider. Ta không thể giả vờ rằng validation tĩnh đã chứng minh database hoạt động. Constructor cần kiểm tra resource ở ranh giới phù hợp, trả lỗi có ngữ cảnh và đóng những resource đã mở nếu một bước sau thất bại.

Context được truyền tường minh vào thao tác có thể chờ network hoặc I/O. Context truyền deadline/cancel xuống dependency; nó không tự đóng resource mà constructor đã mở. Nếu context hết hạn ở bước thứ ba, chính constructor vẫn phải dọn hai bước trước. Không giữ Context bên trong Config struct; hãy truyền nó vào function đang thực hiện thao tác.

## Trong lúc dựng, constructor tạm thời sở hữu các resource đã mở

Giả sử StorageFactory tạo database, object store và cache. Mỗi lần một bước thành công, constructor nhận quyền chịu trách nhiệm với handle đó. Trước khi Storage hoàn chỉnh được trả về, quyền này vẫn nằm ở constructor; nếu bước tiếp theo lỗi, không có caller nào nhận được Storage để tự dọn.

Ta ghi lại resource theo thứ tự mở:

~~~go
type namedCloser struct {
    name   string
    closer io.Closer
}

type StorageFactory interface {
    OpenDatabase(context.Context, StorageConfig) (io.Closer, error)
    OpenObjectStore(context.Context, StorageConfig) (io.Closer, error)
    OpenCache(context.Context, StorageConfig) (io.Closer, error)
}

func closeReverse(opened []namedCloser) error {
    var closeErrors []error
    for i := len(opened) - 1; i >= 0; i-- {
        if err := opened[i].closer.Close(); err != nil {
            closeErrors = append(
                closeErrors,
                fmt.Errorf("close %s: %w", opened[i].name, err),
            )
        }
    }
    return errors.Join(closeErrors...)
}
~~~

Đóng theo chiều ngược lại thường phù hợp với cách dependency được dựng: cache dùng database, adapter dùng object store, hoặc lớp ngoài giữ reference tới lớp trong. Nhưng đây không phải quy tắc thần kỳ cho mọi resource; factory phải biết resource nào phụ thuộc resource nào. Với các bước độc lập, thứ tự vẫn nên cố định và được ghi rõ để lúc đọc lỗi ta biết thứ gì đã đóng.

io.Closer chỉ quy định method Close trả error. Tài liệu Go nói hành vi sau lần Close đầu tiên không được xác định chung; từng implementation có thể ghi riêng. Vì vậy không nên để nhiều owner gọi Close tùy ý. Storage sẽ là owner duy nhất sau khi constructor hoàn tất.

## Nếu dependency thứ ba lỗi, dọn cả phần vừa trả về

Trong ví dụ chính, ta mở database, object store rồi cache. Nếu OpenCache trả error cùng một closer từng tạo dở, contract quy định closer đó cũng được chuyển lại cho constructor để dọn. Sau đó constructor đóng cache dở, object store rồi database. Nếu OpenCache trả nil,nil, đó là vi phạm hợp đồng và constructor biến nó thành lỗi rõ ràng.

~~~go
func rollback(cause error, opened []namedCloser) error {
    closeErr := closeReverse(opened)
    return errors.Join(cause, closeErr)
}

func openStorage(
    ctx context.Context,
    cfg StorageConfig,
    factory StorageFactory,
) (*Storage, error) {
    opened := make([]namedCloser, 0, 3)

    database, err := factory.OpenDatabase(ctx, cfg)
    if database != nil {
        opened = append(opened, namedCloser{"database", database})
    }
    if err != nil {
        return nil, rollback(fmt.Errorf("open database: %w", err), opened)
    }
    if database == nil {
        return nil, rollback(errors.New("database factory returned nil"), opened)
    }

    objectStore, err := factory.OpenObjectStore(ctx, cfg)
    if objectStore != nil {
        opened = append(opened, namedCloser{"object store", objectStore})
    }
    if err != nil {
        return nil, rollback(fmt.Errorf("open object store: %w", err), opened)
    }
    if objectStore == nil {
        return nil, rollback(errors.New("object store factory returned nil"), opened)
    }

    cache, err := factory.OpenCache(ctx, cfg)
    if cache != nil {
        opened = append(opened, namedCloser{"cache", cache})
    }
    if err != nil {
        return nil, rollback(fmt.Errorf("open cache: %w", err), opened)
    }
    if cache == nil {
        return nil, rollback(errors.New("cache factory returned nil"), opened)
    }

    return &Storage{resources: opened}, nil
}
~~~

Với input database hợp lệ, object store hợp lệ và cache trả ErrDial, constructor không trả Storage. Nó giữ quyền sở hữu hai resource đầu, đóng chúng theo thứ tự object store → database rồi trả lỗi. Nếu cache tạo ra handle dở dang trước khi báo lỗi, handle ấy được thêm cuối danh sách và đóng trước cả hai.

Điều kiện thay đổi duy nhất trong trace là OpenCache lần này trả một handle đã mở cùng ErrDial. Kết quả không phải “đã có một Storage nhưng thiếu cache”; constructor trả nil Storage và một error tree chứa lỗi mở cache cùng lỗi cleanup nếu có. errors.Join giữ lại cả lỗi chính lẫn lỗi đóng để caller vẫn có thể kiểm tra chúng bằng errors.Is/errors.As. Hàm này cần Go 1.20 trở lên. Nếu module còn hỗ trợ Go cũ hơn, cần một chính sách tương thích khác để không làm rơi cleanup error.

Hợp đồng factory cần nói rõ tình huống resource trả cùng error. Ví dụ này quy định: nếu closer khác nil dù có error, quyền sở hữu handle đó được chuyển cho constructor để đóng; typed-nil closer không được trả về. Nếu API bên thứ ba tự dọn partial resource, đừng đóng lần thứ hai. Dọn tài nguyên cũng không hoàn tác side effect từ xa như migration, tạo bucket hoặc ghi bản ghi; nếu quá trình mở có side effect không thể đảo ngược, phải thiết kế quy trình bù trừ riêng.

## Khi constructor thành công, quyền sở hữu chuyển sang Storage

Nếu cả ba bước thành công, Storage nhận danh sách closer và constructor chuyển quyền sở hữu cho object được trả về. Composition root là owner tiếp theo: nó giữ Storage trong suốt vòng đời ứng dụng và gọi Close khi shutdown. Handler hoặc repository dùng adapter qua hợp đồng công việc; chúng không tự đóng một phần connection pool mà nhiều thành phần đang dùng chung.

~~~go
type Storage struct {
    resources []namedCloser
    closeOnce sync.Once
    closeErr  error
}

func (s *Storage) Close() error {
    s.closeOnce.Do(func() {
        s.closeErr = closeReverse(s.resources)
    })
    return s.closeErr
}
~~~

sync.Once làm cho Close chỉ gọi từng closer một lần, kể cả khi nhiều đường shutdown cùng gọi method này. Đổi lại, nếu một closer trả lỗi, lần gọi sau không thử đóng lại; Storage trả lại lỗi đã ghi nhận. Nếu ứng dụng cần retry một thao tác đóng thất bại, semantics đó phải được thiết kế riêng thay vì mặc định gọi Close nhiều lần, vì io.Closer không hứa rằng lần hai an toàn.

Vì `sync.Once` không được copy sau lần dùng đầu tiên, cũng không copy giá trị `Storage` sau khi shutdown bắt đầu. Trả và truyền `*Storage` như trong ví dụ giúp giữ một owner có identity ổn định; nó không làm cho nhiều owner cùng gọi Close trở thành một thiết kế tốt.

Thứ tự shutdown đảo ngược thứ tự mở: cache, object store, database. Nếu nhiều adapter dùng chung một database pool, chỉ pool owner đóng pool; từng repository không được giữ cùng closer rồi đóng lặp. Một resource được mượn từ caller cũng không tự động chuyển quyền sở hữu: constructor phải nói rõ nó mượn hay nhận quyền quản lý. “Ai giữ reference?” và “ai phải đóng?” là hai câu hỏi cần câu trả lời cụ thể.

## Chọn cơ chế nhỏ nhất trả lời đúng câu hỏi

Dùng Simple Factory khi có một lựa chọn concrete cần gom lại. Dùng Factory Method khi quy trình chung phải giữ nguyên còn product được defer cho implementation đã chọn. Dùng Abstract Factory khi nhiều product phải được tạo thành một họ nhất quán. Dùng Config struct, Builder hay functional options theo số lượng, trạng thái và validation của cấu hình thực tế.

Đừng dựng cả factory hierarchy chỉ vì dự kiến “sau này có thể thêm backend”. Nếu hôm nay chỉ có một implementation, một hàm constructor rõ ràng có thể là thiết kế tốt hơn. Khi có implementation thứ hai, hãy chỉ ra điểm nào thực sự thay đổi và chọn factory theo điểm ấy. Google Go Style Guide khuyến khích clarity, simplicity và ít cơ chế thừa; đó là hướng dẫn thiết kế, không phải luật ngôn ngữ.

Một constructor có ý nghĩa nên được đánh giá qua hành vi của luồng khởi tạo, không phải chỉ kiểm tra rằng field nhận đúng input. Những trường hợp đáng kiểm tra ở tầng gọi constructor là: cấu hình sai không mở resource; option hợp lệ tạo đủ dependency; dependency thứ ba lỗi thì hai resource trước đóng ngược thứ tự; lỗi cleanup không che lỗi mở; thành công chuyển quyền sở hữu sang Storage; và shutdown đóng từng resource theo chính sách đã công bố.

## Tự kiểm tra: lỗi thứ ba thuộc về ai?

Constructor đã mở database và object store. Lần mở cache thứ ba trả ErrDial; trong lúc dọn, object store cũng trả ErrClose. Database đóng bình thường. Storage có được trả về không, resource nào được đóng trước, và error trả cho caller cần giữ thông tin nào?

**Storage không được trả về.** Constructor vẫn là owner tạm thời vì chưa chuyển giao một object hoàn chỉnh. Nó đóng object store rồi database theo thứ tự ngược; nếu cache trả thêm closer chưa hoàn chỉnh thì đóng closer đó trước. Error cuối giữ cả ErrDial lẫn ErrClose, để caller nhìn thấy lần dựng thất bại và cleanup cũng có vấn đề. Dọn resource không khẳng định một side effect từ xa đã được rollback.

## Nguồn và phạm vi áp dụng

Phần factory được diễn giải từ *Head First Design Patterns*, ấn bản 2, chương 4 “The Factory Pattern: Baking with OO Goodness”, PDF trang 147–206 (trang sách in 109–168). Bài giữ đầy đủ tuyến nội dung của chương: concrete instantiation và change; Simple Factory cùng giới hạn static factory; franchise và lý do cần workflow chung; Factory Method, creator/product, parameterized method, test drive và hai hierarchy song song; Dependency Inversion Principle cùng các guideline có phạm vi; ingredient families và Abstract Factory; phần so sánh hai pattern; toolbox, các bài tập Chicago/California, bài đếm dependency từ 8 lên 12, lời giải Chicago ingredient factory và crossword recap.

So sánh Config struct, Builder và functional options dựa trên *100 Go Mistakes and How to Avoid Them*, chương 2, mục #11, PDF trang 60–66. Nguồn gốc phân biệt port không được đặt với port bằng 0, các chi phí của pointer và Builder, việc functional option là function áp dụng lên cấu hình nội bộ, validation trong option, thứ tự áp dụng, Figure 2.10 và default call không cần truyền empty config. Sơ đồ embedding ở trang 59 và sơ đồ port ở trang 60 đều mang nhãn Figure 2.9; bài phân biệt chúng theo trang và chủ đề. Ví dụ port giải thích `0` như yêu cầu bind port do hệ điều hành chọn; hành vi `net.Listen` và cách lấy địa chỉ được đối chiếu với [net.Listen](https://pkg.go.dev/net@go1.27.4#Listen). Bài chuyển cơ chế đó sang pool configuration nhưng không coi functional options là lựa chọn bắt buộc cho mọi constructor.

Các quy tắc ngôn ngữ về function type, function literal, variadic arguments, nil function và zero value được đối chiếu với [Go specification 1.27](https://go.dev/ref/spec). Quy tắc Close và giới hạn hợp đồng của resource được đối chiếu với [io.Closer](https://pkg.go.dev/io@go1.27.4#Closer); gộp lỗi cleanup được đối chiếu với [errors.Join](https://pkg.go.dev/errors@go1.27.4#Join), có từ Go 1.20; và hành vi `sync.Once` được đối chiếu với [sync.Once](https://pkg.go.dev/sync@go1.27.4#Once). Context deadline/cancellation được đối chiếu với [package context](https://pkg.go.dev/context@go1.27.4). Phần xử lý lỗi và panic được đối chiếu với [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments); clarity, simplicity và least mechanism là hướng dẫn phong cách của [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html), không phải quy tắc của ngôn ngữ.

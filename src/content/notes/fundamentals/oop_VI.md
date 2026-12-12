---
title: "OOP: tổ chức trạng thái, hành vi và hợp đồng"
category: "Fundamentals"
tags: ["oop", "programming", "fundamentals", "design-patterns"]
description: "Hiểu đóng gói, kế thừa, trừu tượng và đa hình, rồi đối chiếu mô hình object trong Java với interface, composition và quy ước plain model trong Go."
updated: 2026-11-28
translationKey: "fundamentals/oop"
---

Một tài khoản ngân hàng có số dư. Nếu mọi nơi trong chương trình đều được gán lại số dư, quy tắc “chỉ nạp số tiền hợp lệ” sẽ phải được nhớ và kiểm tra ở từng nơi. Chỉ một chỗ quên kiểm tra cũng có thể làm đối tượng rơi vào trạng thái sai.

Lập trình hướng đối tượng (OOP) tổ chức dữ liệu cùng những hành vi có trách nhiệm giữ dữ liệu hợp lệ. Trước hết, ta dùng các ví dụ Java để hiểu cách object che giấu dữ liệu và công khai hành vi. Sau đó ta đối chiếu cách Go biểu đạt hợp đồng và composition. Quy ước của repository này yêu cầu model/entity/DTO chỉ giữ dữ liệu; business rule nằm ở service/use case. Đó là lựa chọn kiến trúc của dự án, không phải điều Go bắt buộc.

Các đoạn Java và Go là những ví dụ riêng, chỉ giữ phần cần cho quyết định đang giải thích. Với Java, đặt khai báo class/interface ở cấp ngoài cùng, method trong class chứa nó và câu lệnh như `vehicle.honk()` trong `main`. Với Go, các fragment giả sử được đặt trong package ứng dụng phù hợp; chúng minh họa cơ chế, chưa được chạy.

## Đối tượng chịu trách nhiệm cho trạng thái của mình

Đối tượng có trạng thái, như số dư hiện tại, và hành vi, như nạp tiền. **Class** mô tả một kiểu đối tượng; **instance** là một đối tượng cụ thể được tạo từ class đó. Hai instance có thể cùng cách xử lý nhưng giữ trạng thái khác nhau.

OOP vẫn sử dụng câu lệnh và các bước xử lý. Điểm khác nằm ở cách phân chia trách nhiệm: thay vì để caller tự sửa mọi dữ liệu, một đối tượng cung cấp những thao tác có ý nghĩa trong miền bài toán.

```java
final class BankAccount {
    private long balance;

    public void deposit(long amount) {
        if (amount <= 0) {
            throw new IllegalArgumentException("amount must be positive");
        }
        balance = Math.addExact(balance, amount);
    }

    public long getBalance() {
        return balance;
    }
}
```

Ví dụ dùng số nguyên theo một đơn vị tiền đã thống nhất, không dùng `double` để minh họa tiền. `deposit(100)` đưa số dư từ 0 lên 100; `deposit(-5)` ném lỗi trước khi sửa trạng thái. `Math.addExact` cũng từ chối phép cộng vượt miền của `long`. Đây là đoạn class minh họa, chưa có đồng bộ cho nhiều thread hay lưu trữ giao dịch ngân hàng.

Field `private` giúp caller không thể tùy ý gán số dư. Quan trọng hơn, method giữ **invariant**: tính chất cần đúng ở các trạng thái hợp lệ của đối tượng. Với đơn hàng có `total = price * quantity`, việc đổi giá hoặc số lượng cũng phải giữ quan hệ ấy.

Đó là **đóng gói**: giữ dữ liệu và trách nhiệm cập nhật bên trong một ranh giới. Getter/setter không tự tạo ra thiết kế tốt; một setter cho phép gán bất kỳ số dư nào vẫn phá ý nghĩa của ranh giới này. Method nghiệp vụ như `deposit` diễn đạt ý định rõ hơn. Giảm phụ thuộc vào field nội bộ cũng giúp thay biểu diễn mà ít ảnh hưởng caller, nếu hợp đồng công khai được giữ.

## Kế thừa cần một hợp đồng thay thế hợp lý

```java
class Vehicle {
    public void honk() {
        System.out.println("Beep");
    }
}

class Car extends Vehicle {}

Vehicle vehicle = new Car();
vehicle.honk(); // Beep
```

`Car` kế thừa method `honk`, nên không cần viết lại cùng phần triển khai. Java cũng cho phép giữ `Car` qua biến kiểu `Vehicle`. **Kế thừa** vừa tạo quan hệ kiểu, vừa có thể chia sẻ phần triển khai; lợi ích tái sử dụng đi cùng sự phụ thuộc vào class cha.

Một quan hệ “is-a” trong đời sống chưa đủ chứng minh hợp đồng phần mềm phù hợp. Nếu class `Bird` hứa mọi instance đều bay được, `Ostrich` không thể thực hiện lời hứa đó. Tách khả năng bay thành một hợp đồng riêng có thể hợp lý hơn. Nếu mục tiêu chỉ là dùng lại một thành phần, hãy cân nhắc composition: giữ thành phần trong field và gọi nó, thay vì trở thành subtype của nó.

## Trừu tượng xác định điều caller cần biết

```java
interface Flyable {
    void fly();
}

abstract class Bird {
    abstract void sing();
}
```

**Trừu tượng** chọn những đặc điểm có ích cho mục đích đang xét và che phần triển khai chưa cần biết. Caller của `Flyable` cần một hành vi bay; nó không phải biết đối tượng là chim hay máy bay.

Interface và abstract class là hai công cụ biểu đạt, không phải định nghĩa duy nhất của trừu tượng. Abstract class có thể chia sẻ trạng thái và phần triển khai với subclass; interface thường diễn đạt một hợp đồng chung. Không nên quyết định chỉ bằng công thức “abstract class là nguồn gốc, interface là kỹ năng”: hãy xét hợp đồng, quan hệ kiểu và mức phụ thuộc. Khái niệm trừu tượng còn xuất hiện trong hàm, module và API, không chỉ trong OOP.

## Đa hình cho phép cùng lời gọi có triển khai khác nhau

```java
interface Animal {
    void makeSound();
}
class Dog implements Animal {
    public void makeSound() { System.out.println("Woof"); }
}
class Cat implements Animal {
    public void makeSound() { System.out.println("Meow"); }
}

static void performSound(Animal animal) {
    animal.makeSound();
}
```

Khai báo method `performSound` bên trong một class. Khi gọi nó với `new Dog()`, kết quả dự kiến là `Woof`; với `new Cat()`, là `Meow`. Caller dùng cùng hợp đồng `Animal`, còn triển khai method được chọn theo đối tượng thực tế.

Đây là đa hình qua subtype và lời gọi method instance trong Java. Trừu tượng giải thích vì sao caller chỉ cần biết hợp đồng; đa hình giải thích cách các triển khai khác nhau đáp ứng cùng lời gọi. Phân biệt này không có nghĩa mọi hình thức đa hình đều xảy ra ở runtime; thuật ngữ đa hình còn có phạm vi rộng hơn ví dụ đang xét. [Oracle mô tả cơ chế gọi method này](https://docs.oracle.com/javase/tutorial/java/IandI/polymorphism.html).

Một **hợp đồng hành vi** còn rộng hơn danh sách method. Caller có thể dựa vào việc method nhận loại input nào, trả kết quả gì, báo lỗi ra sao và có side effect nào. Khai báo `Animal.makeSound()` cho biết chữ ký, nhưng không tự chứng minh một class mới tuân theo mọi giả định của caller. Khi thêm subtype, phải kiểm tra nó có thực sự thay thế được nơi đang nhận kiểu cha theo hợp đồng đã hứa; chữ “is-a” không đủ.

## Object hay data structure: hướng thay đổi nào thường đến?

Chương mở bằng nhan đề *Algorithms + Data Structures = Programs* của Niklaus Wirth (footnote 1 ghi gọn thành `[A+DS=P]`), rồi xem mối liên hệ giữa function và dữ liệu mà nó thao tác là nền tảng của OOP. Martin phác lịch sử qua Simula: Ole-Johan Dahl và Kristen Nygaard dần phát triển ngôn ngữ này tới Simula 67; Bjarne Stroustrup và Alan Kay dùng Simula 67 đầu thập niên 1970 rồi mở rộng ý tưởng lần lượt trong C++ và Smalltalk. Footnote 2 dẫn tới *We Programmers* để đọc câu chuyện đầy đủ hơn. Sách tiếp tục phác hai nhánh ảnh hưởng—C++ tới Java, C# và Go; Smalltalk tới Objective-C, Ruby và Python—cùng sự vay mượn chéo giữa chúng. Martin kết lại rằng hầu hết ngôn ngữ hiện nay đều hướng đối tượng theo một nghĩa nào đó; đó là nhận xét bao quát của chương, không phải taxonomy chính thức hay toàn bộ lịch sử các ngôn ngữ.

Một object thường giấu representation và cho caller gọi hành vi. Data structure thì để lộ dữ liệu để các function hoặc service xử lý. *Clean Code* Ch.12 dùng ví dụ hình học để chỉ ra hai cách này làm hai loại thay đổi dễ hơn theo hai hướng ngược nhau:

Martin mô tả object là một khối dữ liệu được thao tác qua những function dành riêng cho nó; từ bên ngoài, caller chỉ thấy function công khai, còn cấu trúc bên trong được giấu đi. Footnote 3 lưu ý rằng có ngôn ngữ buộc phạm vi truy cập bằng keyword như `public`/`protected`, còn ngôn ngữ khác dựa vào quy ước. Trong hình ảnh tế bào sinh học của Alan Kay, các tế bào phát “thông điệp” để tế bào khác nhận và phản hồi mà không cần biết chính xác tế bào nào sẽ nhận; chúng không hỏi nhau câu hỏi và không trông đợi câu trả lời. Nếu chỉ ra lệnh cho object làm việc, dữ liệu nội bộ của nó ít liên quan hơn với caller. Phần mềm không thể tránh hoàn toàn việc hỏi giá trị, nhưng có thể hạn chế truy vấn để thiết kế tập trung hơn vào hành vi và ít phụ thuộc vào representation. Đây là hướng tổ chức giảm coupling, không phải luật cấm mọi query.

Chương đối chiếu với mô hình quan hệ mà Edgar Codd công bố năm 1970 và các ý tưởng được Codd, Raymond Boyce, Chris Date phát triển: schema của database là cấu trúc dữ liệu nhìn thấy được, còn các chương trình sử dụng phải tuân theo nó và xoay quanh schema đó, vì chương trình được định nghĩa dựa trên cấu trúc ấy. Theo cách đối chiếu của Martin, object có function công khai với dữ liệu ẩn bên trong; database là tập cấu trúc dữ liệu được công bố, không có function nội tại, còn chương trình đứng quanh để thao tác lên dữ liệu ấy. Đây là phép tương phản giúp thấy hai trọng tâm—hành vi với object, cấu trúc với database—chứ không phải khẳng định rằng mọi chương trình OOP đều giấu hết dữ liệu hoặc database không có behavior.

| Cách tổ chức | Thêm kiểu dữ liệu mới | Thêm hành vi mới lên các kiểu hiện có |
| --- | --- | --- |
| Object đa hình | Thường thêm một implementation mới cho hợp đồng chung mà không sửa các hành vi cũ | Có thể phải thêm operation vào từng loại object |
| Data structure và procedure | Có thể phải cập nhật từng procedure đang phân nhánh theo loại dữ liệu | Thường thêm một procedure mới mà không sửa dữ liệu hiện có |

Đây là trade-off, không phải kết luận “OOP luôn tốt hơn `switch`”. Nếu một chương trình thường thêm loại dữ liệu nhưng giữ tập hành vi ổn định, object/interface có thể gom cách mỗi loại thực hiện hợp đồng. Nếu tập loại dữ liệu ổn định nhưng nghiệp vụ liên tục thêm phép xử lý, data cùng các function có thể làm thay đổi mới cục bộ hơn. Hãy nhìn vào lý do các phần đổi; một abstraction hôm nay có thể trở thành chi phí nếu hướng biến động dự kiến sai.

### Ví dụ hình học cho thấy hai hướng thay đổi

Trong thiết kế thủ tục của chương, `Square`, `Rectangle` và `Circle` là các cấu trúc dữ liệu; một lớp `Geometry` tính `area` bằng cách kiểm tra kiểu từng hình. Khi thêm `perimeter`, ta có thể thêm phép tính vào `Geometry` mà không sửa cấu trúc dữ liệu. Nhưng thêm một loại hình mới buộc các function đang phân nhánh phải biết loại đó. Trong thiết kế hướng đối tượng, mỗi hình triển khai `area`: thêm một hình mới không làm đổi các hình cũ, còn thêm `perimeter` đòi hỏi bổ sung hành vi cho từng lớp hình.

Visitor hoặc double dispatch có thể gom một số thao tác để giảm sửa nhiều lớp, nhưng thêm cơ chế đó cũng có chi phí và có thể đưa cấu trúc trở lại gần kiểu thủ tục. Bài học không phải “xóa mọi `switch`”; hãy dự đoán loại thay đổi nào sẽ đến thường xuyên hơn và chọn nơi đặt hành vi theo trục đó.

### Độ biến động quyết định thứ cần che giấu

Martin đưa thêm hai ví dụ để biến trade-off thành câu hỏi về thay đổi thực tế. Schema của database doanh nghiệp thường đổi chậm, trong khi các business rule dùng nó thay đổi thường xuyên; bản ghi vẫn được thêm, cập nhật và xóa, nhưng cấu trúc dữ liệu tương đối ổn định. Giữ schema ổn định và để procedure/service thay đổi có thể hợp lý. Ngược lại, hành vi cốt lõi của IDE—biên tập text—có thể ổn định, còn cấu trúc của từng ngôn ngữ mới liên tục được thêm; người dùng mong IDE cư xử nhất quán dù viết Ruby, Python, Java hay Clojure. Một abstraction ổn định có thể để các kiểu dữ liệu/ngôn ngữ mới thực hiện hợp đồng đó. Nguyên tắc của tác giả là che phần biến động để thay đổi không làm lan sang phần ổn định. Đây là ví dụ của tác giả, không phải quy luật rằng mọi database đều ổn định hay mọi IDE phải dùng class.

Một hệ thống lớn có thể có cả hai vùng: nơi cấu trúc ổn định và behavior đổi nhiều, lẫn nơi behavior ổn định và data type đổi nhiều. Đừng chọn kiến trúc cho toàn hệ thống bằng một nhãn OOP hay procedural; chọn ranh giới theo từng phần và theo điều dự kiến biến động.

### Switch có thể làm một thay đổi lan qua nhiều module

Ví dụ tiếp theo dùng `ShapeType` và `ShapeManager.renderShapes`: `ShapeManager` đọc type tag rồi gọi `renderCircle` hoặc `renderSquare`. Martin lưu ý listing này có thể trông lạ với người quen Java nhưng quen thuộc với người viết C. Thêm `Triangle` không chỉ thêm struct; còn phải mở enum và thêm nhánh. Nếu `drag`, `erase`, `rotate` hay `scale` cũng phân nhánh theo hình, cùng yêu cầu lan sang nhiều procedure. Một số nhánh có thể khác nhau vì tối ưu logic—chẳng hạn không cần xử lý phép quay của hình tròn—nên việc tìm và sửa đầy đủ càng dễ sót. Tác giả gọi kiểu phụ thuộc này rigid và fragile: thay đổi nhỏ buộc sửa nhiều nơi, nên khó đổi và dễ bỏ quên một nhánh.

Trong câu chuyện ShapeManager, việc muốn phát hành manager tách khỏi Circle/Square cũng bộc lộ coupling deploy: các type đã bị dệt vào nhiều switch nên khó phân phối riêng. Martin chuyển sang giải pháp OO bằng đoạn châm biếm consultant bay đến, làm ầm ĩ rồi bay đi; footnote 10 gọi kiểu này là “seagull consultant.” Cách OO chuyển `render()` thành hợp đồng của `Shape`; mỗi hình tự triển khai, còn manager chỉ gọi `shape.render()`. Một loại hình mới có thể được thêm mà không sửa `Shape`, các hình cũ hoặc `ShapeManager`; nhiều nhất, chương trình chính có thể cần cập nhật. Ví dụ còn cho phép đặt `ShapeManager`, `Circle` và `Square` trong các JAR riêng để phân phối độc lập—đây là hệ quả của các module ít phụ thuộc, không phải bảo đảm tự động từ việc khai báo interface. Nhưng thêm hành vi mới như `renderDropShadow()` lại buộc bổ sung method cho từng hình và cập nhật caller; với switch, một procedure mới có thể tập trung mà không sửa các cấu trúc hình.

OCP/SRP/DIP ở đây mô tả hệ quả của ranh giới trong ví dụ: việc thêm `Triangle` làm nhiều module phải đổi, còn việc triển khai shape riêng bị cản vì type phụ thuộc vào nhau. Không nên suy ra mọi switch đều phá nguyên tắc hay mọi interface tự tạo ra khả năng deploy độc lập. Martin nói sở thích của ông là, khi có thể, diễn giải thay đổi thành type mới và dùng OO. Ông liên hệ điều này với việc ứng dụng doanh nghiệp thường chạy các chương trình mới trên schema đã có, còn khả năng mới của một ứng dụng thường được đóng gói thành type mới. Theo ông, switch nên ở rìa hệ thống, tối đa một switch cho mỗi loại cần dispatch, và mỗi case nên tạo object đa hình mà phần còn lại sử dụng. Đây là sở thích mặc định, không phải luật: khi behavior biến động nhiều hơn data, procedure/switch có thể phù hợp hơn; đừng ép OO hay procedural vào nơi chúng không khớp.

### Hiệu năng là đánh đổi cục bộ cần đo

Ở phần cuối chương, Martin nói compiler có thể tận dụng tính cục bộ của `switch` và kiến trúc CPU để tạo mã chạy nhanh hơn một chút so với polymorphic dispatch; vì thế OO có thể có một khoản chi phí dispatch nhỏ. Đây là nhận xét tổng quát của tác giả dựa trên ví dụ Java, không phải số đo cho Go hay lời khuyên đổi mọi interface thành `switch`. Phần lớn chương trình không cần lo từng nanosecond; nếu một vòng lặp thật sự nhạy với độ trễ, ông khuyên tập trung tối ưu ở nơi đó thay vì bỏ OOP trên toàn hệ thống. Ông chấp nhận bỏ OCP/DIP cục bộ ở vòng lặp nóng và dùng `switch`, còn phần còn lại vẫn giữ thiết kế OO. Hãy tối ưu đúng nơi phép đo cho thấy cần thiết.

Với Go, hãy giữ trade-off đó trong phạm vi giả thuyết cho đến khi benchmark trên workload và compiler mà ứng dụng thật sự chạy. Nếu phép đo xác nhận một dispatch nằm trong hot path và switch cải thiện đáng kể, tối ưu cục bộ ở đó; nếu không, giữ abstraction nào làm thay đổi dễ hiểu và an toàn hơn.

### Kết luận: chọn theo thay đổi của từng phần

Chương kết lại bằng đúng hai hướng: object giấu data và mở behavior, nên dễ thêm loại object nhưng khó thêm behavior mới cho mọi object; data structure mở data và để procedure xử lý, nên dễ thêm behavior nhưng khó thêm type mà các procedure biết đến. Một hệ thống có thể cần object ở vùng thường thêm type và procedure ở vùng thường thêm operation. Người thiết kế cần chọn theo việc cụ thể, không đứng về một paradigm vì định kiến.

### Trừu tượng hóa phải giấu cách biểu diễn

Ví dụ `Point` phân biệt ba ý tưởng dễ bị gộp làm một. Nếu `x` và `y` là field công khai, caller thấy rõ điểm được lưu bằng tọa độ Descartes và có thể đổi riêng từng tọa độ. Một interface kín hơn có thể cung cấp `getX`, `getY`, `getR`, `getTheta`, cùng `setCartesian(x, y)` và `setPolar(r, theta)`: caller không biết tọa độ thật được lưu theo hệ Descartes, cực hay cách khác; mỗi setter còn đổi một cặp giá trị bằng một thao tác. Tuy nhiên, field private hoặc getter/setter một biến không tự tạo abstraction—`getX()`/`setX()` vẫn buộc caller nghĩ bằng cách biểu diễn Descartes.

Ví dụ `Vehicle` đối chiếu hai interface: một interface trả số gallon trong bình và sức chứa bình; interface kia trả phần trăm nhiên liệu còn lại. Cách thứ hai nói điều caller cần biết mà không buộc caller phụ thuộc vào đơn vị hay cách lưu. Đó mới là câu hỏi để thiết kế abstraction: caller cần làm gì hoặc biết điều gì, thay vì ta có thể thêm bao nhiêu getter.

### Law of Demeter: kiểm tra loại liên kết trước khi sửa chuỗi

Law of Demeter là heuristic về việc một module biết quá nhiều cấu trúc bên trong của các object nó dùng. Theo cách diễn đạt của chương, method của `C` nên gọi method trên: chính `C`; object do method tạo; object được truyền vào làm argument; hoặc object được `C` giữ trong field. Không nên tiếp tục gọi method trên object vừa nhận được từ một lời gọi khác.

Ví dụ `ctxt.getOptions().getScratchDir().getAbsolutePath()` nối qua ba object và cho caller biết context chứa options, options chứa thư mục scratch, thư mục đó có đường dẫn tuyệt đối. Tách thành ba biến cục bộ giúp nhìn từng bước rõ hơn, nhưng không xóa hiểu biết về cấu trúc ấy. Nếu các liên kết là object có hành vi và cần che nội bộ, chuỗi cho thấy caller có thể đang phụ thuộc vào quá nhiều chi tiết. Nếu chúng chỉ là data structure/DTO không có hành vi, đọc `ctxt.options.scratchDir.absolutePath` là duyệt dữ liệu; Law of Demeter không tự động áp dụng. Accessor khiến hai trường hợp trông giống nhau, nên phải xét hợp đồng và quyền sở hữu chứ không chỉ đếm dấu chấm. Footnote 7 nói đoạn ví dụ được tìm thấy đâu đó trong Apache framework, nhưng không ghi component hay phiên bản cụ thể.

Tên “train wreck” là tín hiệu để hỏi thêm, không phải bằng chứng độc lập rằng đoạn code sai. Đừng thêm getter hoặc method chuyển tiếp cho từng mắt xích theo phản xạ. Nếu một collaborator thực sự nên sở hữu hành vi, hãy cung cấp một hợp đồng có ý nghĩa tại đúng ranh giới. Trong codebase này, hợp đồng đó thuộc service/use case hoặc collaborator; không dùng Law of Demeter để đưa quy tắc nghiệp vụ vào model Go. [Bài về model và quy tắc nghiệp vụ](/vi/notes/go/plain-models-and-service-rules/) áp dụng phân biệt này cho DTO và service.

### Hãy để đúng object thực hiện hành động

Chương sách không chỉ khuyên rút ngắn chuỗi gọi. Nếu `ctxt`, `options` và `scratchDir` là object có hành vi, phương án gọi `ctxt.getAbsolutePathOfScratchDirectoryOption()` có thể làm API của `ctxt` phình ra; phương án `ctx.getScratchDirectoryOption().getAbsolutePath()` lại giả định giá trị trả về là data structure, không phải object. Hãy hỏi caller thật sự cần gì. Ở ví dụ sau đó, nó cần tạo một file scratch từ tên class, nhưng lại tự ghép thư mục, dấu `/`, phần mở rộng `.class` rồi mở các stream. Giao hành động cho object giữ trách nhiệm ấy—chẳng hạn `ctxt.createScratchFileStream(classFileName)`—để object che cách tạo file, còn caller chỉ nói mình muốn làm gì.

Martin gọi hướng này là **Tell the Other Guy**: gửi yêu cầu cho nơi sở hữu hành vi thay vì đi qua các object để gom dữ liệu rồi tự làm. Ông đặt cụm này cạnh “DRY, Shy, Tell the Other Guy”: DRY là tránh lặp lại; “Shy” gợi lại Law of Demeter; còn “Tell the Other Guy” nối với message passing và command/query separation. Footnote 9 dẫn bài của Dave Thomas và Andy Hunt, “OO in One Sentence: Keep it DRY, Shy, and Tell the Other Guy,” đăng trên *IEEE Software* 21, số 3 (tháng 5–6/2004), trang 101–103. Đây là cách nhớ mối liên hệ giữa các ý, không phải lệnh biến mọi chuỗi truy cập thành method chuyển tiếp. Với quy ước Go của repository này, hành động nghiệp vụ thuộc service/use case hoặc collaborator; model vẫn là plain data.

**Hybrid** là tình huống đáng xem kỹ: một kiểu vừa tuyên bố method sẽ giữ state đúng, vừa để caller đọc/sửa cùng state qua field hoặc accessor công khai. Khi đó caller có thể bypass method, còn thiết kế lại khiến cả việc thêm operation lẫn thêm loại dữ liệu đều khó. Điều này khác với plain DTO có field công khai nhưng không hứa tự giữ business invariant; bài model/service phân biệt hai trường hợp bằng ví dụ.

Chú thích 8 của chương nói kiểu hybrid này đôi khi được gọi là **feature envy** trong *Refactoring*. Hãy xem đó là một dấu hiệu để kiểm tra ownership và nơi đặt hành vi; tên gọi không biến mọi DTO có field công khai thành thiết kế sai.

## Catalog pattern là bản đồ thiết kế, không phải luật phân loại

Catalog GoF gom các pattern theo mục đích để người đọc dễ tìm, so sánh và gọi tên cùng một cách giải quyết. Ba nhóm chính và các ví dụ trong catalog là:

| Nhóm | Bài toán nhóm tập trung | Ví dụ GoF |
| --- | --- | --- |
| Creational | Tạo object và tránh để client phụ thuộc class cụ thể được tạo. | Abstract Factory, Builder, Factory Method, Prototype, Singleton |
| Behavioral | Cách object tương tác và chia trách nhiệm. | Chain of Responsibility, Command, Interpreter, Iterator, Mediator, Memento, Observer, State, Strategy, Template Method, Visitor |
| Structural | Ghép class hoặc object thành cấu trúc lớn hơn. | Adapter, Bridge, Composite, Decorator, Facade, Flyweight, Proxy |

Sơ đồ ở PDF trang 614 tô xám một số pattern sẽ được giới thiệu trong phần Appendix; màu xám đánh dấu lộ trình đọc, không phải một nhóm phân loại mới.

Ba nhóm này phân loại theo mục đích; pattern không phải lúc nào cũng nằm gọn trong một ô. Một catalog có thể dùng hệ thống khác hoặc thêm nhóm con. Nếu một nhãn không giúp ta hiểu hay tìm pattern nhanh hơn, đừng ép ví dụ vào đó. Chẳng hạn **Decorator** được xếp vào Structural dù nó thêm hành vi: trọng tâm là composition giữa các object để tạo cấu trúc mở rộng; Behavioral thường nói về cách các object tương tác và phân chia trách nhiệm. Hãy phân loại theo ý định và cơ chế chính, không theo một hiệu ứng dễ nhìn thấy.

Catalog còn có một trục khác: **class patterns** dựa vào quan hệ kế thừa, được cố định lúc biên dịch; **object patterns** chủ yếu dùng composition lúc chạy nên linh hoạt hơn. GoF có nhiều object pattern hơn class pattern. Ví dụ class pattern trong phần phân loại này gồm Template Method, Factory Method, Adapter và Interpreter. Đây là mô tả cách pattern tổ chức quan hệ trong mô hình hướng đối tượng, không phải một yêu cầu rằng Go phải có class hoặc phải dựng đúng sơ đồ Java. GoF là một catalog, không phải toàn bộ thế giới pattern: Chương 13 còn nhắc kiến trúc ứng dụng như MVC, pattern theo miền, quy trình nghiệp vụ, tổ chức và giao diện người dùng. [Bài về cách chọn pattern](/vi/notes/go/refactoring-behavior-and-change-safety/) giải thích cách xét context, nhu cầu và chi phí trước khi áp dụng. Phần tiếp theo sẽ chuyển các trách nhiệm đó sang method, interface và composition của Go.

### Đáp án bài ghép pattern ở cuối chương

Trang 612 yêu cầu ghép tên pattern với mô tả; tại trang đó chỉ có đường nối cho Decorator. Đáp án đầy đủ xuất hiện ở trang 634. Bảng dưới ghi lại từng cặp để người đọc tự kiểm tra. Đây là mô tả nhận diện nhanh của bài tập, chưa thay cho việc học context, cách hoạt động, trade-off và giới hạn của từng pattern.

| Pattern | Mô tả trong bài tập |
| --- | --- |
| Adapter | Bọc một object để cung cấp interface khác cho nó. |
| Abstract Factory | Cho phép client tạo các họ object mà không chỉ định class cụ thể. |
| Command | Đóng gói một request thành object. |
| Composite | Cho phép client xử lý collection và object đơn lẻ theo cùng một cách. |
| Decorator | Bọc một object để bổ sung hành vi. |
| Facade | Đơn giản hóa interface của một nhóm class. |
| Factory Method | Để subclass quyết định sẽ tạo class cụ thể nào. |
| Iterator | Duyệt collection mà không để lộ cách collection được cài đặt. |
| Observer | Cho các object liên quan được thông báo khi trạng thái thay đổi. |
| Proxy | Bọc một object để kiểm soát quyền truy cập vào nó. |
| Singleton | Bảo đảm chỉ có một object được tạo. |
| State | Đóng gói hành vi theo trạng thái và dùng delegation để chuyển giữa các hành vi. |
| Strategy | Đóng gói các hành vi có thể thay thế và dùng delegation để chọn hành vi cần chạy. |
| Template Method | Để subclass quyết định cách cài đặt các bước trong một thuật toán. |

Các câu này giúp nhận ra ý định chính, không phải checklist đủ để chọn pattern trong ứng dụng Go. Chẳng hạn, “bọc object” có thể gợi Adapter, Decorator hoặc Proxy; cần nhìn xem mục tiêu là đổi interface, thêm hành vi hay kiểm soát truy cập. Những chi tiết đó nằm trong bài chuyên biệt của từng pattern.

## Go dùng method, interface và composition ra sao?

Go không có class inheritance theo kiểu Java. Package có thể khai báo method trên defined type do chính package đó sở hữu; một interface được thỏa mãn ngầm khi method set của kiểu đáp ứng các method interface yêu cầu. Interface vì thế thường mô tả một capability mà caller cần, chứ không phải danh sách class phải kế thừa:

```go
type Sounder interface {
	Sound() string
}

type Dog struct{}

func (Dog) Sound() string { return "woof" }

func describe(sounder Sounder) string {
	return sounder.Sound()
}
```

`Dog` không cần khai báo `implements Sounder`; nơi truyền `Dog{}` vào tham số `Sounder` là nơi compiler kiểm tra method set có phù hợp không. Tuy nhiên compiler chỉ kiểm tra chữ ký. Nó không chứng minh rằng `Sound` có side effect phù hợp, xử lý mọi input caller cho phép, hay đáp ứng kỳ vọng nghiệp vụ. Những điều đó thuộc contract được mô tả và xác nhận ở cấp ứng dụng.

Receiver ảnh hưởng tới kiểu nào thỏa interface. Trong ví dụ này, `Sound` có value receiver, nên method set của cả `Dog` và `*Dog` đều có `Sound`. Nếu đổi receiver thành `*Dog`, method set của `Dog` không còn `Sound`, còn method set của `*Dog` vẫn có. Vì vậy chỉ `*Dog` thỏa `Sounder`:

| Cách khai báo method | `Dog` có `Sound` trong method set? | `*Dog` có `Sound` trong method set? | Kiểu thỏa `Sounder` |
| --- | --- | --- | --- |
| `func (Dog) Sound() string` | Có | Có | `Dog` và `*Dog` |
| `func (*Dog) Sound() string` | Không | Có | Chỉ `*Dog` |

Một biến `dog` có thể gọi `dog.Sound()` với pointer receiver nếu biến đó có thể lấy địa chỉ; Go có thể rút gọn lời gọi thành `(&dog).Sound()`. Tiện ích ở biểu thức gọi không thay đổi method set: truyền giá trị `dog` vào `Sounder` vẫn cần chính kiểu `Dog` thỏa interface.

**Composition** ghép các capability bằng cách giữ dependency trong field và gọi nó. Có thể embedding một struct để promote method, nhưng embedding không biến kiểu ngoài thành subtype Java. Method được promote vẫn nhận receiver của kiểu đã khai báo method ban đầu; embedding còn có thể phơi thêm API mà người dùng kiểu ngoài không cần. Dùng field có tên khi nó làm rõ quan hệ cộng tác; chỉ dùng embedding khi method được expose thật sự thuộc hợp đồng kiểu ngoài. [Effective Go giải thích khác biệt giữa embedding và subclassing](https://go.dev/doc/effective_go#embedding); [Go specification định nghĩa method set và interface](https://go.dev/ref/spec#Interface_types).

Một field có tên thể hiện composition trực tiếp:

Giả sử `Order` và `CreateOrderInput` đã được khai báo như các kiểu hợp đồng của ứng dụng; fragment dưới đây chỉ cho thấy handler giữ một capability qua field có tên.

```go
type OrderCreator interface {
	Execute(context.Context, CreateOrderInput) (Order, error)
}

type OrderHandler struct {
	createOrder OrderCreator
}
```

`OrderHandler` giữ capability tạo đơn và có thể gọi nó khi nhận request. Nó không trở thành một `OrderCreator` chỉ vì giữ dependency đó; chỉ khi `OrderHandler` tự có đúng method set thì nó mới thỏa interface. Tách rõ hai quan hệ giúp tránh nhầm “có một dependency” với “là một subtype”.

### Giữ invariant trong service theo quy ước của repo

Ví dụ Java `BankAccount.deposit` phía trên thể hiện một object tự giữ invariant của mình. Không nên chép nguyên vị trí đặt rule ấy vào model Go trong codebase này. Cùng quy tắc “chỉ xác nhận đơn đang pending” có thể được service/use case thực thi trên struct dữ liệu thuần:

```go
package orders

import "errors"

type OrderStatus string

const (
	OrderPending   OrderStatus = "pending"
	OrderConfirmed OrderStatus = "confirmed"
	OrderCancelled OrderStatus = "cancelled"
)

type Order struct {
	ID     string
	Status OrderStatus
}

var ErrInvalidTransition = errors.New("order is not pending")

// This function belongs to the service/use-case package; Order remains data only.
func ConfirmOrder(order *Order) error {
	if order.Status != OrderPending {
		return ErrInvalidTransition
	}
	order.Status = OrderConfirmed
	return nil
}
```

Với `Order{ID: "O-17", Status: OrderPending}`, gọi `ConfirmOrder` đổi trạng thái thành `confirmed`. Với cùng mã đơn nhưng trạng thái `cancelled`, hàm trả `ErrInvalidTransition` trước khi sửa dữ liệu. Quy tắc là giống nhau trong cả hai mô hình; điều khác là nơi chịu trách nhiệm giữ nó. Đây là một fragment để thấy ranh giới, không phải service đầy đủ: ứng dụng thật còn tải/lưu qua repository, ánh xạ lỗi và bảo vệ ghi cạnh tranh bằng transaction hoặc conditional update thích hợp. Giao thức HTTP, worker và command handler cần gọi cùng use case thay vì mỗi nơi tự sửa field.

Go cho phép method trên defined type và cho phép model struct có method; quy ước repository mới là lý do business method không đặt trên `Order`. Do đó “encapsulation” ở đây là ranh giới của luồng gọi: các adapter không tự thay trạng thái mà bỏ qua service. Một struct thuần không thể tự ngăn mọi code khác gán field, nên review, package visibility và kiến trúc lời gọi cũng quan trọng. Chi tiết invariant, validation và cập nhật cạnh tranh thuộc [bài model và service](/vi/notes/go/plain-models-and-service-rules/).

Lựa chọn giữa dispatch qua interface và `switch` cũng không nên dựa vào suy đoán rằng một cách luôn nhanh hơn. Chương sách bàn chi phí dispatch trong ví dụ Java; đó không phải phép đo Go. Nếu hiệu năng thật sự quyết định ranh giới thiết kế, trước hết xác định hot path và workload, đo đúng chương trình Go rồi mới cân nhắc đánh đổi; đừng làm toàn hệ thống phức tạp hơn vì vài nanosecond giả định.

## Tự kiểm tra bằng một thay đổi thiết kế

Ban đầu, đơn `O-17` có trạng thái `pending`. Sau đó một request hủy đơn cập nhật nó thành `cancelled`. Khi request xác nhận đến, invariant nào phải giữ và kết quả ra sao?

Use case chỉ xác nhận khi trạng thái hiện tại vẫn là `pending`. Sau khi tải đúng trạng thái mới nhất, nó trả `ErrInvalidTransition` và không lưu chuyển trạng thái sang `confirmed`. Nếu hai request cùng đọc `pending` trước khi một request lưu, kiểm tra trong bộ nhớ chưa đủ; repository cần transaction, version hoặc câu lệnh cập nhật có điều kiện để chỉ một chuyển trạng thái hợp lệ thắng. Đây là điều kiện đồng thời bổ sung, không được giải quyết chỉ bằng method trên object hay một interface.

Đọc tiếp [SOLID](/vi/notes/fundamentals/solid/) để xem các ranh giới này ảnh hưởng thay đổi phần mềm ra sao. [Bài model/service](/vi/notes/go/plain-models-and-service-rules/) có ví dụ transaction và invariant đầy đủ hơn; bài này tập trung vào mô hình OOP và cách Go biểu đạt nó.

## Tài liệu đối chiếu

- Robert C. Martin, *Clean Code, Second Edition*, chương 12, “Objects and Data Structures”, PDF trang 288–305. Bài giữ nguyên trade-off object/data, abstraction, Law of Demeter, hybrid và chi phí thêm kiểu/hành vi; phần DTO, ORM và service rule được giải thích kỹ hơn ở bài model/service.
- [Oracle Java: Interfaces and Inheritance](https://docs.oracle.com/javase/tutorial/java/IandI/index.html) và [Polymorphism](https://docs.oracle.com/javase/tutorial/java/IandI/polymorphism.html): đối chiếu cú pháp và dispatch của các ví dụ Java. Oracle ghi rõ bộ tutorial này thuộc JDK 8; bài chỉ dùng để đối chiếu cú pháp và ngữ nghĩa ổn định, không dùng làm hướng dẫn phiên bản Java hiện hành.
- Eric Freeman và Elisabeth Robson, *Head First Design Patterns*, ấn bản 2, Chương 13, PDF trang 609–616: các trường trong catalog, ba nhóm Creational/Behavioral/Structural và trục phân loại class pattern/object pattern. Nhãn pattern ở đây giúp tra cứu và so sánh, không phải quy tắc phân loại phổ quát.
- Eric Freeman và Elisabeth Robson, *Head First Design Patterns*, ấn bản 2, Chương 13, PDF trang 625–632: lịch sử catalog GoF, các họ pattern ngoài catalog, Pattern Zoo, anti-pattern và phần Design Toolbox.
- Eric Freeman và Elisabeth Robson, *Head First Design Patterns*, ấn bản 2, Chương 13, PDF trang 633–634: kết thúc chương và đáp án đầy đủ cho bài ghép tên pattern với mô tả ở trang 612.
- [Go specification: interface types](https://go.dev/ref/spec#Interface_types) và [method sets](https://go.dev/ref/spec#Method_sets): quy tắc ngôn ngữ về interface, method set và method.
- [Effective Go: Interfaces and methods](https://go.dev/doc/effective_go#interfaces_and_methods) và [Embedding](https://go.dev/doc/effective_go#embedding): interface như capability, method promotion và khác biệt embedding/subclassing. Tài liệu này được viết cho bản phát hành Go năm 2009 và hiện không được cập nhật thường xuyên; bài chỉ dùng nó làm ngữ cảnh về idiom. Các bảo đảm ngôn ngữ dựa trên specification.
- Quy tắc repository áp dụng cho ví dụ Go: model/entity/DTO giữ dữ liệu thuần; business rules và state transitions nằm ở service/use case.

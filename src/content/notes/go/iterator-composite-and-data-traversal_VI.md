---
title: "Iterator và Composite: duyệt dữ liệu phẳng lẫn cấu trúc cây"
category: "Go"
tags: ["golang", "iterators", "composite", "design-patterns"]
description: "Tách cách duyệt khỏi cách lưu trữ, biểu diễn cấu trúc lồng nhau, rồi theo dõi dừng sớm, lỗi, cancellation và chi phí của một lượt duyệt."
updated: 2026-11-27
translationKey: "go/iterator-composite-and-data-traversal"
---

Một ứng dụng hiển thị thực đơn bữa sáng lưu món ăn trong array; thực đơn bữa trưa dùng `ArrayList`; quán cà phê mới lại lưu món trong `HashMap`. Người phục vụ cần in tất cả món. Nếu mỗi loại thực đơn buộc người gọi tự lấy phần tử theo cách riêng, cùng một vòng lặp sẽ bị viết lại nhiều lần và phải biết chi tiết bên trong từng thực đơn.

Chương 9 của *Head First Design Patterns* bắt đầu bằng vấn đề đó, rồi gặp một vấn đề khác: thực đơn món tráng miệng có thể chứa cả một thực đơn con. Một cấu trúc lồng nhau cần cách biểu diễn khác với một danh sách phẳng. Hai pattern trong chương giải quyết hai trục khác nhau: **Iterator** tách việc đi qua các phần tử khỏi cách collection lưu chúng; **Composite** biểu diễn một cấu trúc part–whole để thao tác có thể áp dụng đệ quy từ gốc xuống lá.

Bài này đi từ các vòng lặp trùng nhau đến iterator, từ danh sách đến cây, rồi dùng một cây cấu hình làm ví dụ Go. Ta sẽ theo từng giá trị được phát ra, đổi một node để thấy lỗi xuất hiện giữa lượt duyệt, và xác định chính xác khi nào `break`, lỗi hoặc cancellation kết thúc công việc. Bạn nên biết [function](/vi/notes/go/functions/), [error](/vi/notes/go/errors/) và [interface](/vi/notes/go/interfaces/). Ví dụ Go dùng API iterator có từ Go 1.23; các đoạn code là minh họa được suy luận, chưa chạy.

## Ba cách lưu trữ, một nhu cầu duyệt

Trong sách, hai thực đơn đầu dùng hai kiểu collection khác nhau. Một bên giữ `MenuItem[]`, bên kia giữ `ArrayList<MenuItem>`. Vòng lặp của người phục vụ phải biết nên đọc `length` hay gọi `size()`, và truy cập theo index có thể hợp với array nhưng không phải cách tự nhiên cho mọi collection.

Vấn đề không chỉ là khác tên method. Nếu một hàm nghiệp vụ tự duyệt qua collection cụ thể, nó phụ thuộc vào cách collection đó tổ chức dữ liệu. Khi quán thêm thực đơn thứ ba, người ta phải sửa người phục vụ hoặc thêm một vòng lặp nữa. Đến khi thực đơn quán cà phê dùng `HashMap`, không có một dãy index liên tiếp để dùng lại vòng lặp cũ.

Ta muốn người gọi phát biểu nhu cầu ở mức “đưa cho tôi lần lượt từng món”. Collection nên tự chịu trách nhiệm đi tới phần tử kế tiếp, bất kể bên trong là array, list hay map. Đó là ranh giới Iterator bắt đầu giải quyết.


Ở phần mở đầu, sách nhắc rằng array, stack, list và hash map đều là cách lưu collection, mỗi cách có trade-off riêng. Vấn đề sau vụ sáp nhập tập trung trước hết vào hai quán: Pancake House giữ món bằng `ArrayList<MenuItem>`, còn Diner dùng array có dung lượng cố định. Cả hai cùng lưu một kiểu `MenuItem` gồm tên, mô tả, cờ món chay và giá; điều khác nhau nằm ở collection bao quanh các món.

| Thực đơn | Cách lưu trong sách | Cách lấy món mà client phải biết |
| --- | --- | --- |
| Pancake House | `ArrayList<MenuItem>` | `size()` rồi `get(i)`; getter trả trực tiếp `ArrayList<MenuItem>` |
| Diner | `MenuItem[6]` và `numberOfItems` | `length` rồi truy cập `menuItems[i]`; getter trả trực tiếp array |

`PancakeHouseMenu` thêm bốn món sáng vào `ArrayList` trong constructor. `DinerMenu` đặt `MAX_ITEMS = 6`, tăng `numberOfItems` khi thêm món, và từ chối thêm khi đủ chỗ. Giới hạn này là quyết định của representation, không phải yêu cầu của thực đơn. Nhưng vì `getMenuItems()` phơi kiểu collection cụ thể, code gọi cũng bị kéo vào quyết định đó.

Yêu cầu cho Java-enabled waitress gồm in cả hai menu, chỉ in bữa sáng, chỉ in bữa trưa, in các món chay và trả lời một món có chay hay không theo tên. Bản `printMenu()` đầu tiên lấy `ArrayList` từ `PancakeHouseMenu` và array từ `DinerMenu`, rồi viết hai vòng lặp khác cú pháp. Hai vòng đều in tên, giá và mô tả món:

```java
for (int i = 0; i < breakfastItems.size(); i++) {
    MenuItem item = breakfastItems.get(i);
    // print the item's name, price, and description
}
for (int i = 0; i < lunchItems.length; i++) {
    MenuItem item = lunchItems[i];
    // print the item's name, price, and description
}
```

Đây là phiên bản rút gọn của hai vòng ở trang 361. Nếu đổi cách lưu của một quán, waitress phải sửa theo; thêm quán thứ ba lại tạo vòng lặp thứ ba. Câu hỏi ở trang 362 gợi người đọc nhận ra các hệ quả ấy: phụ thuộc vào lớp cụ thể, lộ representation và lặp logic duyệt (A, C, D, E). Những lựa chọn về một Java API chuẩn hoặc XML không được chứng minh bởi đoạn code. “What now?” kết thúc bằng mục tiêu, chưa phải lời giải: cho hai menu một cách duyệt chung để client bớt biết chi tiết và bớt vòng lặp.

## Iterator nhận quyền điều khiển việc đi qua phần tử

Trong Java, `Iterator` tạo một hợp đồng nhỏ: `hasNext()` cho biết còn phần tử không, còn `next()` trả phần tử kế tiếp. Pattern cho client truy cập aggregate tuần tự mà không phải nhìn cách aggregate lưu dữ liệu. Trong ví dụ, `DinerMenuIterator` giữ tham chiếu tới array và một `position` bắt đầu từ 0. `hasNext()` trả false khi position tới cuối array hoặc ô hiện tại là `null`; `next()` trả ô hiện tại rồi tăng position. Đoạn cài đặt dựa vào quy ước client gọi `hasNext()` trước `next()`; iterator là nơi giữ trạng thái duyệt thay cho vòng lặp của client.

Để đưa nó vào `DinerMenu`, sách bỏ getter trả thẳng `MenuItem[]` và thêm `createIterator()`. `PancakeHouseMenu` cũng cần một iterator riêng; đó là bài tập trong block này. `Waitress` tạo iterator từ từng menu rồi chuyển chúng cho một method `printMenu(Iterator)` duy nhất. Method này hỏi `hasNext()`, lấy `next()` và in món, nên cùng một vòng lặp dùng được cho list và array; test drive in ra các món sáng rồi bữa trưa như trước.

Có một giới hạn còn sót lại trong bước cải tiến đó: `Waitress` giờ không biết representation bên trong mỗi menu, nhưng constructor của nó vẫn nhận `PancakeHouseMenu` và `DinerMenu` cụ thể. Iterator đã loại bỏ hai kiểu vòng lặp và việc trả collection thô; nó chưa tạo ra một interface chung cho chính các menu. Chương chỉ ra đây vẫn là một phụ thuộc cần xử lý tiếp.

Sơ đồ tiếp theo chốt đúng phạm vi của lần cải tiến đầu: mỗi menu tự tạo iterator phù hợp với representation của mình; `Waitress` chỉ dùng `Iterator` để đi qua phần tử. Tuy vậy, ở bước này `Waitress` vẫn còn giữ hai field kiểu `PancakeHouseMenu` và `DinerMenu`. Tách iterator đã gỡ phụ thuộc vào array/list và hai vòng lặp, nhưng chưa gỡ phụ thuộc vào hai lớp menu cụ thể.

Sách sau đó hoàn thiện ranh giới ấy bằng interface `Menu` rất nhỏ:

```java
public interface Menu {
    Iterator<MenuItem> createIterator();
}
```

Cả hai menu implement `Menu`, còn field và constructor của `Waitress` nhận kiểu `Menu`. Người gọi chỉ yêu cầu một iterator; menu cụ thể quyết định iterator nào phù hợp. Đây cũng là lý do `PancakeHouseMenu` có thể bỏ iterator tự viết và trả `menuItems.iterator()` của `ArrayList`, trong khi `DinerMenu` vẫn cần `DinerMenuIterator` cho array. Sách bắt đầu bằng interface tự định nghĩa để người đọc thấy cơ chế, rồi chuyển sang `java.util.Iterator` để dùng hợp đồng chuẩn và tái sử dụng iterator thư viện.

`Iterator.remove()` là method tùy chọn của Java. Nếu thiết kế không cho phép xóa qua iterator, implementation có thể ném `UnsupportedOperationException`; ví dụ waitress không nên xóa món khỏi menu nên DinerMenuIterator làm đúng vậy. Sách cũng cảnh báo rằng nếu collection bị thay đổi trong khi nhiều iterator đang dùng nó, hành vi của `remove()` không được đặc tả; đây không phải cơ chế đồng bộ thread.

Định nghĩa của pattern nhấn mạnh hai việc: truy cập các phần tử của aggregate theo thứ tự mà không phơi representation, và giao trách nhiệm duyệt cho iterator thay vì aggregate. Aggregate vì thế giữ API gọn và tập trung vào dữ liệu/nhiệm vụ chính; iterator giữ vị trí hiện tại cùng logic bước tiếp theo. Đây là một ứng dụng của **Single Responsibility Principle**: một lớp nên có một lý do chính để thay đổi. Khái niệm gần với cohesion—các thao tác trong một lớp nên cùng phục vụ một mục đích—nhưng không đồng nghĩa hoàn toàn.

Trong sơ đồ pattern, `Aggregate` khai báo `createIterator()`, `ConcreteAggregate` tạo iterator tương ứng, `Iterator` định nghĩa thao tác duyệt, còn `ConcreteIterator` quản lý vị trí. `createIterator()` cũng là một factory method: implementation cụ thể chọn loại iterator cần trả về. Chọn một object hay lớp con cụ thể được quyết định bởi aggregate đang biết cấu trúc bên trong của nó.

Bài tập về **Single Responsibility Principle** yêu cầu soi dấu hiệu nhiều lý do thay đổi trong các lớp `Game`, `Person`, `Phone`, `GumballMachine`, `DeckOfCards` và `ShoppingCart`; ví dụ, một lớp vừa quản lý dữ liệu vừa tự xử lý việc lưu/đọc hoặc vừa quản lý bộ sưu tập vừa tự gánh logic duyệt có thể đang trộn trách nhiệm. Bài tiếp theo hỏi nhóm method nào hỗ trợ cùng một mục đích để so sánh cohesion: `GameSession` cho đăng nhập/đăng ký, `PlayerActions` cho di chuyển/bắn/nghỉ và `Player` cho tên/điểm số được tách ra để thảo luận. Đây là bài nhận diện thiết kế, không phải kết luận rằng mọi danh sách method phải được chia thành lớp riêng.

Khi thêm thực đơn quán cà phê, `Waitress` nhận `CafeMenu` như một `Menu`, tạo iterator từ `createIterator()` rồi gọi cùng helper `printMenu(Iterator)` đã dùng cho hai quán trước. Test drive in bốn món bữa sáng, sáu món bữa trưa và ba món bữa tối của quán cà phê; mỗi món vẫn được in theo cùng định dạng tên, giá và mô tả. Sơ đồ tổng kết nhấn mạnh điểm đạt được: mỗi collection giữ cách lấy phần tử riêng, còn `Waitress` không còn phải biết array, `ArrayList` hay `HashMap` lưu món ra sao.

Java Collections Framework còn có `Vector`, `LinkedList`, `Stack` và `PriorityQueue`. Phần lớn collection cung cấp iterator; nếu một kiểu không có cách duyệt phù hợp, ta có thể bọc nó bằng một iterator riêng. Hợp đồng chung không làm các collection có cùng semantics hay cùng thứ tự. `HashMap` không cung cấp iterator trực tiếp như một `Collection`: muốn duyệt món, `CafeMenu` lấy collection các value trước rồi gọi iterator của collection đó.

Trong Java, `Iterator.remove()` là thao tác tùy chọn; iterator của một representation có thể không hỗ trợ và ném `UnsupportedOperationException`. Hợp đồng duyệt thống nhất không có nghĩa mọi kiểu đều hỗ trợ mọi biến đổi. Chương còn đặt `Enumeration` cạnh `Iterator`: chúng có cặp thao tác duyệt khác tên (`hasMoreElements`/`nextElement` so với `hasNext`/`next`), nên adapter có thể nối API cũ với giao diện mới khi cần. Go `range` iterator chỉ phát giá trị; mutation nên là thao tác rõ ràng trên collection.

Iterator chuyển trách nhiệm duyệt về gần nơi hiểu cấu trúc collection nhất. Điều đó tăng cohesion: mã lấy phần tử kế tiếp nằm cùng thiết kế với cách phần tử được lưu. Người gọi được cách ly khỏi representation, nhưng iterator không làm collection biến mất. Nó chỉ tạo một hợp đồng đi qua phần tử.

Iterator cũng không tự giải quyết một cây hay gom nhiều collection thành một cấu trúc logic. Một iterator có thể duyệt danh sách phẳng rất tốt, nhưng nó chưa nói thực đơn nào chứa thực đơn nào. Phần đó cần Composite.

## Iterator của Java trong sách và iterator của Go

Sách dựa trên `Iterator` và `Iterable` của Java. Phần hỏi đáp phân biệt iterator **external**—client gọi `next()` để kiểm soát từng bước như ví dụ của chương—với iterator **internal**, nơi collection gọi một callback cho từng phần tử. Sơ đồ cổ điển dùng `first()`, `currentItem()`, `next()` và `isDone()`. Java gộp việc lấy phần tử hiện tại với bước tiến vào `next()`, dùng `hasNext()` để hỏi còn phần tử hay không, và không cần `first()` vì mỗi lượt duyệt thường bắt đầu bằng một iterator mới. `remove()` là phần mở rộng tùy chọn. `ListIterator` mở rộng khả năng đi lùi bằng các thao tác như `previous()`. Iterator tự nó không hứa một thứ tự; thứ tự phụ thuộc vào collection bên dưới và iterator mà collection cung cấp. Một hàm nhận tham số `Iterator` có thể xử lý nhiều aggregate theo cùng cách mà không cần biết từng kiểu lưu trữ.

`Iterable` là interface khác với `Iterator`: `iterator()` tạo iterator, còn `forEach(...)` và `spliterator()` cung cấp cách duyệt khác; `Collection` kế thừa `Iterable`, nên `ArrayList` thực hiện hợp đồng đó. Sơ đồ `Collection` còn liệt kê các thao tác thêm/xóa (`add`, `addAll`, `remove`, `removeAll`, `retainAll`, `clear`), kiểm tra thành viên (`contains`, `containsAll`), xem kích thước/chuyển thành array (`isEmpty`, `size`, `toArray`) và hợp đồng đối tượng (`equals`, `hashCode`). Những thao tác này không thay đổi ranh giới duyệt mà `Iterator` cung cấp. Enhanced `for` trên một collection dùng iterator ngầm, còn `ArrayList.forEach(...)` cho phép collection thực hiện lượt duyệt và gọi callback. Java cũng hỗ trợ cú pháp enhanced `for` trực tiếp trên array, nhưng array **không phải** `Iterable`; vì vậy một `printMenu(Iterable<MenuItem>)` vẫn không nhận được `MenuItem[]`. Nếu đổi waitress sang method này, Pancake House chạy được còn Diner thì không. Hai vòng lặp chỉ được gom khi cả hai nguồn thỏa cùng abstraction.

Café Menu cho thấy thêm một representation: `HashMap<String, MenuItem>` dùng tên món làm key và `MenuItem` làm value. `addItem` nhận tên, mô tả, cờ món chay và giá; nó tạo `MenuItem` rồi lưu bằng `menuItems.put(name, menuItem)`. Constructor ban đầu thêm ba món sau:

| Key trong map | Mô tả | Món chay | Giá |
| --- | --- | --- | ---: |
| `Veggie Burger and Air Fries` | Burger rau trên bánh mì nguyên cám, rau diếp, cà chua và khoai tây chiên | Có | 3.99 |
| `Soup of the day` | Một bát súp trong ngày, dùng kèm salad nhỏ | Không | 3.69 |
| `Burrito` | Burrito lớn với đậu pinto nguyên hạt, salsa và guacamole | Có | 4.29 |

Ở lần đầu, `CafeMenu` còn lộ map qua getter; khi đưa vào framework, nó implement `Menu`, bỏ getter và trả iterator trên các value:

```java
public Iterator<MenuItem> createIterator() {
    return menuItems.values().iterator();
}
```

Ta duyệt `values()` vì client cần `MenuItem`, không phải tên key. Câu hỏi về **Principle of Least Knowledge** nhắm vào chuỗi gọi trên. Cách hiểu hữu ích ở đây là `Waitress` chỉ gọi `createIterator()` trên `Menu`; chi tiết `values().iterator()` nằm trong `CafeMenu`, lớp sở hữu map. Nếu chuỗi này bị đẩy ra caller, ranh giới abstraction sẽ yếu đi. Đây là cách đọc thiết kế từ ví dụ, không phải một quy tắc cấm mọi method chain.

Đến câu hỏi “Waitress đã sẵn sàng chưa?”, ba field và ba lời gọi riêng vẫn khiến lớp phải sửa mỗi lần có thêm menu—một dấu hiệu chưa đáp ứng tốt Open–Closed Principle. Bản thiết kế đầu tiên chuyển các menu thành `List<Menu>`; `Waitress` lặp qua danh sách và gọi `printMenu(menu.createIterator())` cho từng menu. Nhờ vậy, thêm một menu mới có thể chỉ cần đưa nó vào danh sách thay vì thêm field và một nhánh gọi riêng. Đổi lại, tên từng menu không còn hiện ra trừ khi tên được lưu cùng menu; và đây vẫn là hai tầng duyệt: một iterator qua các menu, rồi một iterator món cho từng menu. Nó gom danh sách menu để mở rộng dễ hơn, nhưng chưa tạo một iterator duy nhất phát mọi món của mọi menu.

Đây là chi tiết của Java, không phải quy tắc chung cho mọi ngôn ngữ.

Go đã có `range` trên array, slice, map, string và channel từ lâu. Nhưng các kiểu do người dùng định nghĩa chưa thể tự cung cấp một cách duyệt cho `range` chỉ bằng việc cài một interface. Từ Go 1.23, `range` hỗ trợ một số kiểu hàm iterator; package chuẩn `iter` đặt tên cho hai hợp đồng thường dùng: [`iter.Seq`](https://pkg.go.dev/iter) và [`iter.Seq2`](https://pkg.go.dev/iter).

`Seq[V]` phát một giá trị mỗi lượt. `Seq2[K, V]` phát một cặp, thường dùng cho key–value hoặc index–value. Hai kiểu này là hàm nhận một callback `yield`; iterator gọi `yield` khi có giá trị tiếp theo. Nếu callback trả `false`, người nhận không muốn thêm phần tử và iterator phải dừng. Quy tắc cú pháp `range` trên hàm được mô tả trong [Go language specification](https://go.dev/ref/spec#For_statements); ghi chú phát hành Go 1.23 giới thiệu tính năng trong mục [range over function types](https://go.dev/doc/go1.23#iterators).

```go
type Seq[V any] func(yield func(V) bool)
type Seq2[K, V any] func(yield func(K, V) bool)
```

Ta có thể phân biệt hai chiều trao đổi. Với iterator **external/pull**, caller gọi `next` để xin từng giá trị — Java `hasNext`/`next` là kiểu quen thuộc, còn Go `iter.Pull` cung cấp dạng này. Với iterator **internal/push**, iterator gọi callback `yield` để đưa giá trị cho caller; `iter.Seq` theo kiểu này và `range` trình bày nó bằng cú pháp vòng lặp. Caller vẫn điều khiển thân loop và có thể dừng; `yield(false)` gửi ý định đó ngược về iterator.

Đừng nhầm `Seq2` với một iterator “trả value và error” được Go định nghĩa sẵn. `Seq2` chỉ hứa phát hai giá trị ghép cặp. Ta có thể chọn quy ước ở một API cụ thể rằng cặp đó là `(Entry, error)`, nhưng phải nói rõ: `nil` error nghĩa là entry hợp lệ; error khác `nil` là sự kiện lỗi cuối cùng và iterator sẽ kết thúc. Đây là hợp đồng của API ứng dụng, không phải ý nghĩa bắt buộc của `Seq2`.

## `range` dừng sớm như thế nào?

Với iterator kiểu push, iterator gọi `yield` để đẩy từng giá trị sang vòng `range`. Nếu vòng lặp kết thúc bằng `break`, `return` hoặc một cách thoát sớm khác, Go làm cho `yield` trả `false`; iterator nhận tín hiệu đó và phải trả về, thay vì tiếp tục đi sâu vào cây.

Khi cần lấy từng giá trị theo nhịp của caller, package `iter` có `Pull` và `Pull2`. Chúng trả về hàm `next` cùng hàm `stop`. Nếu caller chưa đọc đến cuối mà không cần thêm giá trị, caller phải gọi `stop()`; cách thông thường là `defer stop()`. Không gọi `next` hoặc `stop` đồng thời từ nhiều goroutine trên cùng pull iterator.

```go
next, stop := iter.Pull(values)
defer stop()

for {
	value, ok := next()
	if !ok {
		break
	}
	if shouldStop(value) {
		break
	}
	use(value)
}
```

`range` và `Pull` đều có thể dừng sớm, nhưng quyền dọn dẹp được biểu đạt khác nhau. Với `range`, luồng thoát được chuyển thành `yield(false)`. Với `Pull`, người gọi phải giữ và gọi `stop`. Đoạn code sau là phần thân của một function, giả sử package đã import `iter`. Nếu iterator mở file, giữ lock hoặc tạo tài nguyên tạm, việc dừng luồng phải dẫn đến cleanup ở đúng nơi sở hữu tài nguyên.

## Luân phiên hai iterator cần giữ state

Code magnets của chương yêu cầu phát luân phiên phần tử từ hai iterator. Điều này không phải một thuộc tính tự động của `Iterator`: một adapter phải giữ trạng thái về lượt nào đang được đọc, rồi yêu cầu giá trị tiếp theo từ iterator tương ứng. Khi một iterator hết, adapter phải có quy tắc rõ: dừng cả luồng, hoặc tiếp tục phần còn lại của iterator kia.

Lời giải Java trong code magnets cụ thể hóa trạng thái ấy bằng `AlternatingDinerMenuIterator`. `hasNext()` dừng khi vị trí ra ngoài array hoặc ô hiện tại là `null`; `next()` lấy món ở vị trí hiện tại rồi tăng vị trí thêm 2; `remove()` không được hỗ trợ nên ném `UnsupportedOperationException`. Lời giải giả định caller gọi `hasNext()` trước `next()`, vì `next()` không tự xử lý lúc hết dữ liệu.

Phần khởi tạo trong đáp án in là `Calendar.DAY_OF_WEEK % 2`, nhưng hằng `Calendar.DAY_OF_WEEK` chỉ là mã trường lịch, có giá trị 7; nó không đọc ngày hiện tại. Vì vậy biểu thức này luôn cho `position = 1`, thay vì chọn nhóm theo thứ trong tuần. Ngay cả khi đọc giá trị ngày thật, phép dư sẽ cho vị trí 0 vào thứ Hai/Tư/Sáu, còn vị trí 1 vào Chủ nhật/Ba/Bốn/Bảy; đề bài lại ghép Chủ nhật với thứ Hai/Tư/Sáu. Đáp án do đó minh họa được iterator luân phiên các index, nhưng biểu thức lịch được in ra không thực hiện đúng lịch mô tả. Muốn triển khai lịch đó, cần đọc ngày hiện tại rồi ánh xạ rõ từng ngày vào nhóm; không thể suy ra nhóm đúng chỉ từ `% 2`. Các giá trị hằng được đối chiếu với [Calendar API Java SE 8](https://docs.oracle.com/javase/8/docs/api/java/util/Calendar.html) và [bảng giá trị hằng Java SE 8](https://docs.oracle.com/javase/8/docs/api/constant-values.html#java.util.Calendar.DAY_OF_WEEK).

Đây là lời giải theo Iterator Java của sách; phần Go bên dưới là một cách chuyển ý tưởng luân phiên sang adapter `iter.Pull`, không phải code của sách.

Với Go, một cách tổng quát là dùng `iter.Pull` cho từng `Seq`, gọi `nextA` rồi `nextB` theo lượt và `defer stopA(); defer stopB()`. Nếu một bên hết trước, nhánh xử lý quyết định có còn phát giá trị của bên kia không. Chỉ gọi `next` một lần cho mỗi lượt không đủ để “luân phiên” nếu adapter quên giữ lượt hiện tại; trạng thái đó là một phần của thuật toán. Nếu chỉ cần nối hai dãy thay vì đan xen, thuật toán khác: phát hết A rồi mới phát B.

## Cây cấu hình là một Composite

Sau khi ba quán hợp nhất trong câu chuyện, Diner cần đặt thêm menu tráng miệng bên trong menu thường. `MenuItem[]` không thể nhận một `Menu` làm phần tử: kiểu phần tử chỉ cho phép món ăn, trong khi menu con lại chứa món. Đây không còn là khác biệt giữa array, list hay map; cấu trúc hiện tại không biểu diễn được việc lồng menu.

Sách đặt ra ba yêu cầu cho lần thiết kế lại: biểu diễn menu, menu con và món ăn thành cấu trúc hình cây; giữ cách duyệt ít nhất thuận tiện như iterator đang có; và cho phép chọn phạm vi duyệt—chỉ menu tráng miệng hoặc toàn bộ menu Diner gồm cả menu con. Giải pháp cần mô tả được cả quan hệ chứa nhau lẫn cách đi qua cây.

Composite tổ chức một cây part–whole: menu gốc và menu con là những nhóm hợp thành; món ăn là phần tử đơn lẻ. Theo định nghĩa của sách, pattern ghép object thành cây để biểu diễn quan hệ toàn thể–bộ phận, rồi cho client xử lý object riêng lẻ và nhóm object theo cách thống nhất. Trong code Java của sách, `MenuComponent` là **abstract class** dùng làm kiểu chung; `MenuItem` là **leaf** vì không có con; `Menu` là **composite** vì chứa các component con. `print()` có thể đi từ menu cha xuống từng con; nếu con cũng là menu thì tiếp tục đệ quy.

```text
Thực đơn gốc (composite)
├── Bữa sáng (composite)
│   ├── Pancake (leaf)
│   └── Waffle (leaf)
└── Tráng miệng (composite)
    └── Apple pie (leaf)
```

Client gọi thao tác trên gốc thay vì tự viết một vòng lặp cho từng cấp; cùng thao tác có thể áp dụng lên leaf hoặc cả composite. Cây có thể sâu nhiều cấp, và ta có thể xem các menu con như những phần của một toàn thể. Composite xử lý **hình dạng và quan hệ chứa nhau**; Iterator vẫn xử lý việc lấy lần lượt các phần tử. Chúng không tự biến đổi lẫn nhau: khi cài Composite, mỗi menu vẫn cần cách đi qua component con; khi thao tác trên toàn cây, menu có thể đệ quy qua các con bằng iterator.

## Biểu diễn cây bằng dữ liệu thuần trong Go

Go không có lớp cơ sở để `Menu` và `MenuItem` kế thừa từ `MenuComponent`. Với cấu hình, ta có thể biểu diễn cả node trong một struct đệ quy: mỗi node có tên, các giá trị cục bộ và danh sách node con. Node không chứa method xác thực hoặc điều phối. Hàm ở package dùng cây chịu trách nhiệm duyệt; điều này giữ model là dữ liệu thuần và đặt hành vi ở service/use-case theo quy ước của dự án.

Ví dụ dưới đây duyệt theo preorder: xử lý node hiện tại trước các node con; thứ tự con giữ nguyên như slice. Map không có thứ tự ổn định, nên hàm sắp xếp key trước khi phát giá trị. Nếu gặp context đã hủy, root rỗng tên hoặc node nil, iterator phát một lỗi rồi kết thúc. Ví dụ minh họa các lỗi cấu trúc này; quy tắc nghiệp vụ trên key/value cần được thêm tại service sở hữu quy tắc đó.

```go
package configtree

import (
	"context"
	"errors"
	"fmt"
	"iter"
	"sort"
)

var (
	ErrNilContext = errors.New("nil context")
	ErrNilRoot    = errors.New("nil root or empty root name")
)

type Node struct {
	Name     string
	Values   map[string]string
	Children []*Node
}

type Entry struct {
	Path  string
	Value string
}

type frame struct {
	node *Node
	path string
}

// Entries duyệt cây theo preorder và phát một entry hoặc một lỗi.
// Tên node cùng cấp cần duy nhất để Path không bị trùng.
func Entries(ctx context.Context, root *Node) iter.Seq2[Entry, error] {
	return func(yield func(Entry, error) bool) {
		if ctx == nil {
			_ = yield(Entry{}, ErrNilContext)
			return
		}
		if root == nil || root.Name == "" {
			_ = yield(Entry{}, ErrNilRoot)
			return
		}

		stack := []frame{{node: root, path: root.Name}}
		for len(stack) > 0 {
			if err := ctx.Err(); err != nil {
				_ = yield(Entry{}, err)
				return
			}

			current := stack[len(stack)-1]
			stack = stack[:len(stack)-1]
			if current.node == nil {
				_ = yield(Entry{}, fmt.Errorf("nil child at %s", current.path))
				return
			}
			if current.node.Name == "" {
				_ = yield(Entry{}, fmt.Errorf("empty node name at %s", current.path))
				return
			}

			keys := make([]string, 0, len(current.node.Values))
			for key := range current.node.Values {
				keys = append(keys, key)
			}
			sort.Strings(keys)
			for _, key := range keys {
				if err := ctx.Err(); err != nil {
					_ = yield(Entry{}, err)
					return
				}
				entry := Entry{
					Path:  current.path + "." + key,
					Value: current.node.Values[key],
				}
				if !yield(entry, nil) {
					return
				}
			}

			for i := len(current.node.Children) - 1; i >= 0; i-- {
				child := current.node.Children[i]
				childName := "<nil>"
				if child != nil {
					childName = child.Name
					if childName == "" {
						childName = "<unnamed>"
					}
				}
				stack = append(stack, frame{
					node: child,
					path: current.path + "/" + childName,
				})
			}
		}
	}
}
```

Hàm không dựng slice chứa toàn bộ kết quả rồi mới trả về. Nó giữ một stack các node còn phải thăm, phát từng entry, rồi chờ caller xin lượt tiếp theo. Caller có thể dừng sau khi tìm thấy giá trị cần; vì `yield` trả `false`, walker dừng luôn và không xử lý các node còn lại.

Ở đây iterator dùng `Seq2[Entry, error]` theo quy ước đã nêu. Lỗi được gửi dưới dạng cặp `Entry{}` và error khác nil; sau lần phát đó iterator `return`. Consumer phải kiểm tra error ở mỗi lượt, không được coi giá trị thứ nhất luôn hợp lệ.

```go
func PrintEntries(ctx context.Context, root *Node) error {
	for entry, err := range Entries(ctx, root) {
		if err != nil {
			return fmt.Errorf("walk configuration: %w", err)
		}
		fmt.Printf("%s = %s\n", entry.Path, entry.Value)
	}
	return nil
}
```

`PrintEntries` dừng khi iterator hết cây hoặc trả lỗi. Caller có thể thay phần in bằng kiểm tra, stream ra network hoặc ghi vào một nơi khác. Iterator không tự quyết định các tác dụng phụ đó.

## Theo một lượt duyệt từ root đến leaf

Giả sử cây đầu vào là:

```go
root := &Node{
	Name:   "app",
	Values: map[string]string{"region": "ap-southeast-1"},
	Children: []*Node{
		&Node{
			Name:   "api",
			Values: map[string]string{"port": "8080", "tls": "true"},
		},
		&Node{
			Name:   "worker",
			Values: map[string]string{"queue": "jobs"},
		},
	},
}
```

```text
app:      region = ap-southeast-1
├── api:  port = 8080, tls = true
└── worker: queue = jobs
```

Khi gọi `PrintEntries`, diễn tiến như sau:

| Bước | Node hoặc thao tác | Kết quả |
| --- | --- | --- |
| 1 | Đưa `app` vào stack | Stack có root |
| 2 | Lấy `app`, sắp key `region` | Phát `app.region` |
| 3 | Đưa `worker` rồi `api` vào stack | LIFO khiến `api` được lấy trước |
| 4 | Lấy `api`, sắp key | Phát `app/api.port`, rồi `app/api.tls` |
| 5 | Lấy `worker` | Phát `app/worker.queue` |
| 6 | Stack rỗng | Lượt duyệt kết thúc bình thường |

Output tương ứng:

```text
app.region = ap-southeast-1
app/api.port = 8080
app/api.tls = true
app/worker.queue = jobs
```

Thứ tự này không đến từ map. Ta tự sắp key, còn thứ tự node con đến từ slice `Children`. Đó là hai quyết định riêng. Nếu bỏ `sort.Strings`, thứ tự key của map không được đảm bảo giữa các lần duyệt; không nên dựa vào nó để tạo cấu hình có thứ tự, snapshot ổn định hoặc output kiểm tra được.

## Thay một node để thấy lỗi giữa lượt duyệt

Bây giờ đổi tên node `worker` thành chuỗi rỗng bằng `root.Children[1].Name = ""`. Node gốc và `api` vẫn hợp lệ, nên các entry trước đó đã được phát. Khi walker lấy frame của `worker`, nó phát lỗi `empty node name at app/worker` rồi kết thúc. Caller nhận được các giá trị trước lỗi, sau đó nhận error; nó không được giả định rằng một lượt duyệt lỗi là giao dịch đã bị rollback.

Điều này là phù hợp với stream: một phần kết quả có thể đã được caller quan sát hoặc ghi đi trước khi lỗi xuất hiện. Nếu consumer ghi từng entry ra database hay gửi ra network, cần có chính sách riêng như validate toàn bộ trước khi ghi, transaction, staging hoặc idempotency. Iterator chỉ mô tả cách truyền giá trị, không tạo tính nguyên tử cho side effect.

Nếu caller `break` sau `app.region`, lượt duyệt kết thúc trước `api` và `worker`. Nếu `ctx` bị hủy giữa các lần phát, lần kiểm tra `ctx.Err()` kế tiếp gửi lỗi cancellation rồi dừng. Đây là cancellation hợp tác: kiểm tra chỉ xảy ra tại các điểm của code; một thao tác blocking ở giữa sẽ không tự bị ngắt nếu nó không nhận hoặc không kiểm tra context. [`context.Context`](https://pkg.go.dev/context) cung cấp tín hiệu `Done`/`Err`; nó không tự hoàn tác tác dụng phụ đã xảy ra.

## Composite: cùng một thao tác đi xuyên nhiều cấp

Iterator cho biết cách lấy phần tử tiếp theo, nhưng cấu trúc cây mới quyết định một menu chứa những menu con nào. Composite cho client gọi thao tác trên cùng loại cấu trúc từ root đến leaf. Thao tác đi xuống children; gặp composite thì tiếp tục; gặp leaf thì làm công việc của leaf rồi quay lại cha.

Ví dụ Java trong sách dùng abstract class `MenuComponent` làm kiểu chung cho menu và món. `MenuItem` là leaf, giữ tên, mô tả, cờ món chay và giá; getter trả các trường này, còn `print()` in tên, đánh dấu `(v)` nếu là món chay, rồi in giá và mô tả. `Menu` là composite, giữ tên/mô tả cùng một `List<MenuComponent>` có thể chứa món hoặc menu con. Cả hai ghi đè `print()`: món in một mục; menu in tiêu đề của mình rồi lặp qua children và gọi `print()` trên từng con.

Trong `Menu`, `add(component)`, `remove(component)` và `getChild(index)` thao tác trên danh sách con. Một menu không có giá hay trạng thái món chay, nên các method đó không có ý nghĩa với nó; nếu caller gọi nhầm, mặc định ở `MenuComponent` báo `UnsupportedOperationException`. Để in đúng toàn cây, `Menu.print()` không dừng ở tên/mô tả của chính menu: nó phải lặp qua các con và gọi `print()` trên từng component. Khi con là `MenuItem`, món được in; khi con là `Menu`, lời gọi lại đi sâu một cấp. Đệ quy này là phần làm cho một lệnh trên root in được cả cây.

## Một kiểu component chung: tiện dụng và rủi ro

Thiết kế trong sách dùng abstract class `MenuComponent` làm kiểu chung, với các thao tác lấy tên, mô tả, giá, trạng thái món chay và `print()`, cùng các thao tác cấu trúc `add`, `remove`, `getChild`. `MenuItem` và `Menu` ghi đè những method có ý nghĩa với chúng. Các method mặc định trong lớp cơ sở ném `UnsupportedOperationException`; nhờ vậy leaf không phải giả vờ hỗ trợ thêm/xóa/lấy con, còn composite không phải hỗ trợ thao tác chỉ dành cho món ăn. Ưu điểm là client làm việc qua một kiểu thống nhất. Rủi ro là gọi nhầm method vẫn chỉ bị phát hiện lúc chạy.

Test drive dựng `allMenus` làm gốc, rồi thêm Pancake House, Diner và Cafe theo thứ tự đó. Diner chứa các món trưa, thêm Pasta, rồi đến `dessertMenu`; menu tráng miệng lần lượt chứa Apple Pie, Cheesecake và Sorbet. Waitress chỉ nhận gốc với kiểu `MenuComponent`, và `printMenu()` gọi `allMenus.print()` đúng một lần.

Output đi theo thứ tự các component trong danh sách con: tiêu đề gốc, 4 món Pancake House, 6 món trực tiếp của Diner, tiêu đề menu tráng miệng cùng 3 món, rồi 3 món Cafe. Tổng cộng có 16 dòng món. Khi `Diner.print()` gặp `dessertMenu`, nó gọi `print()` trên menu con; menu con tự in tiêu đề và các món của nó, rồi lời gọi quay lại để lượt duyệt tiếp tục ở menu cha. Nhờ mỗi `Menu` xử lý danh sách con của chính nó, client không cần biết cây sâu mấy cấp hoặc viết vòng lặp cho từng nhà hàng.

Sách cũng nhìn thiết kế này như một đánh đổi với **Single Responsibility Principle**: `MenuComponent` gom thao tác trên menu và thao tác quản lý cây để đổi lại **transparency**—client gọi cùng một kiểu mà không cần hỏi node đó là leaf hay composite. Một kiểu chung rộng giúp xử lý đồng nhất nhưng cho phép nhiều lời gọi không có nghĩa. Các interface nhỏ riêng cho khả năng chứa con an toàn hơn về kiểu; caller có thể dùng kiểu kiểm tra/cast trước khi gọi, nhưng phải biết loại component và xử lý thêm nhánh.

Với method không được một loại node hỗ trợ, có thể chọn hành vi mặc định như không làm gì, trả `null`/`false`, hoặc ném exception—miễn hợp đồng rõ và caller biết cách xử lý. Ném `UnsupportedOperationException` khiến lời gọi sai dễ lộ, nhưng chỉ lúc chạy. Trong Go, ta có thể định nghĩa interface theo hành vi mà package sử dụng thực sự cần; không cần gom mọi hành vi vào một interface lớn chỉ để sơ đồ Go giống lớp Java.

Phần hỏi đáp của chương làm rõ thuật ngữ: composite chứa các component; mỗi con của nó lại là composite hoặc leaf. Khi vẽ cây từ trên xuống, composite nằm ở gốc và các nhánh dẫn tới leaf. Iterator không tự chuyển nhiều menu thành Composite; sách thiết kế lại cây, rồi vẫn dùng iterator để đi qua component trong từng menu. Một số quyết định khác cũng ảnh hưởng đến cấu trúc: có cần con trỏ cha để xóa node từ phía con không; thứ tự children có mang ý nghĩa không; có nên cache kết quả tổng hợp nếu duyệt lặp lại tốn kém không. Parent pointer làm xóa ngược thuận tiện nhưng tạo thêm liên kết cần giữ nhất quán. Cache giúp lần đọc sau nhanh hơn nhưng phải invalidation khi cây đổi. Hãy thêm chúng theo nhu cầu cụ thể, không mặc định mọi Composite đều cần.

## Iterator và Composite có thể đi cùng nhau

Chọn Iterator khi client cần đi qua phần tử mà không phụ thuộc collection lưu array, list hay map. Chọn Composite khi dữ liệu có quan hệ chứa nhau và thao tác cần đi từ cha xuống con. Nếu client cần một luồng phẳng của mọi leaf trong cây, walker có thể duyệt Composite và phát từng leaf qua iterator.

Hai pattern không thay thế nhau:

| Câu hỏi thiết kế | Iterator | Composite |
| --- | --- | --- |
| Ai biết cách lấy phần tử kế tiếp? | Iterator/collection | Không phải mục tiêu chính |
| Làm sao biểu diễn menu chứa menu con? | Không giải quyết | Cây composite và children |
| Làm sao client duyệt nhiều representation giống nhau? | Iterator thống nhất cách duyệt | Chỉ khi cây cũng cần được duyệt |
| Làm sao gọi thao tác đệ quy từ root đến leaf? | Không tự làm | Component/composite phối hợp đệ quy |

Nếu mọi dữ liệu đã nằm trong một slice và chỉ có một consumer, vòng lặp thường dễ đọc hơn abstraction iterator riêng. Nếu tree chỉ được truy vấn theo một nhánh, không cần ép mọi thao tác thành “duyệt toàn bộ”. Pattern hữu ích khi nó tách được một biến thiên thật, không phải vì tên pattern nghe tổng quát.

## Chi phí, thứ tự và vòng đời của lượt duyệt

Gọi `V` là số node, `E` là số cạnh cha–con, `k_v` là số key trong map của node `v`, và `P` là tổng số byte của các path node/entry được tạo trong lượt duyệt. Walker thăm mỗi node/cạnh một lần. Vì mỗi map được sắp key, tổng thời gian là:

```text
O(V + E + sum(k_v log k_v) + P)
```

Không sắp key thì phần duyệt là `O(V + E + sum(k_v) + P)`, nhưng thứ tự map không ổn định. Độ nhớ phụ gồm frame đang chờ, tổng độ dài path trong các frame đó, và danh sách key của node hiện tại: xấp xỉ `O(W + P_pending + max(k_v))`, với `W` là số frame đang chờ lớn nhất và `P_pending` là tổng byte path của các frame ấy. Vì kết quả được stream, code không giữ một slice có toàn bộ entry. Nếu dùng đệ quy thay stack, call stack tỷ lệ với độ sâu; cây sâu bất thường có thể làm lựa chọn đó không phù hợp.

Một iterator không đồng nghĩa với kết quả đã snapshot hoặc đã cache. Gọi `Entries` rồi range lại lần nữa sẽ tạo một lượt duyệt mới. Trong lúc duyệt, nếu goroutine khác sửa `Values` hoặc `Children`, ví dụ này không cung cấp snapshot hay đồng bộ hóa. Hãy dùng dữ liệu bất biến trong khoảng duyệt, sao chép snapshot trước đó, hoặc bảo vệ bằng cơ chế đồng bộ phù hợp. Việc range qua map đồng thời với ghi cũng cần tuân thủ quy tắc an toàn dữ liệu của Go.

Với cây lớn, stream giúp caller xử lý entry trước khi walker đi hết cây; caller vẫn có thể tự tích lũy toàn bộ, khi đó lợi ích bộ nhớ không còn. Nếu nhiều consumer cần cùng một snapshot nhất quán, có thể cần tạo snapshot rõ ràng thay vì tạo một iterator lười trên cấu trúc đang thay đổi.

## Error, cancellation và cleanup phải có chủ sở hữu

Trong ví dụ, lỗi được phát như phần tử cuối của iterator. Consumer chịu trách nhiệm kiểm tra nó. Nếu bỏ qua `err`, caller có thể xử lý `Entry{}` như dữ liệu dù lần phát đó chỉ mang lỗi. Nếu consumer return khi thấy lỗi, `range` kết thúc và iterator không phát tiếp.

`break` khác lỗi. Khi consumer chủ động ngừng vì đã tìm thấy điều cần, `yield(false)` chỉ có nghĩa là “không cần thêm giá trị”. Nó không tự biến thành `context.Canceled`, và cũng không bảo đảm caller đã xử lý một lỗi phát sinh sau thời điểm dừng. Vì vậy, đừng dùng `break` để che một lỗi mà caller cần biết.

Với iterator mở tài nguyên bên trong, đặt `defer Close` trong phạm vi sở hữu file/lock để generator trả về khi `yield` false. `range` bảo đảm tín hiệu dừng đến iterator khi loop thoát sớm; generator có thể cleanup trong lúc unwind. Nhưng giao thức `Seq`/`Seq2` không có một kênh riêng để báo lỗi `Close` phát sinh đúng lúc caller đã break và không nhận thêm giá trị. Nếu lỗi cleanup phải trở về caller kể cả khi dừng sớm, dùng một API traversal đồng bộ như `Walk(ctx, root, visit) error`, trong đó `Walk` giữ quyền đóng tài nguyên và trả cả lỗi thăm lẫn lỗi cleanup. Hoặc để caller mở tài nguyên và `defer Close` trước khi bắt đầu range.

Tương tự, `iter.Pull` phải được dừng bằng `stop` nếu chưa đọc hết. Khi làm I/O có thể block, kiểm tra context giữa các phần việc chưa đủ; phải truyền context tới thao tác I/O hỗ trợ nó hoặc có một cách đóng/hủy thao tác đang block. Context là tín hiệu cho code hợp tác, không phải lệnh buộc mọi goroutine hoặc resource tự kết thúc.

## Tự kiểm tra cách chọn pattern

1. Ba collection dùng ba representation khác nhau; phần nào nên biết cách đi tới phần tử kế tiếp?
2. Dữ liệu có node chứa các node con; pattern nào biểu diễn quan hệ part–whole?
3. Vì sao `Seq2[Entry, error]` trong ví dụ không có nghĩa mọi `Seq2` đều trả lỗi?
4. Khi caller gọi `break`, tín hiệu nào khiến iterator dừng? Nếu dùng `iter.Pull`, hàm nào phải được gọi?
5. Nếu `Close` có thể lỗi nhưng caller đã thoát khỏi range, API nào có thể trả lỗi cleanup một cách rõ ràng?
6. Nếu map key cần thứ tự ổn định, chi phí và quyết định nào cần thêm?

Đáp án: collection/iterator chịu trách nhiệm traversal; Composite biểu diễn cây; ý nghĩa cặp `Seq2` do hợp đồng API cụ thể định nghĩa; `break` khiến `yield` trả false còn pull iterator cần `stop()`; API `Walk` có thể giữ quyền cleanup và trả error; sắp key tạo thứ tự xác định nhưng thêm chi phí `sum(k_v log k_v)`.

## Ôn tập cuối chương

Bảng cuối chương đặt Iterator và Composite cạnh các pattern đã học để tránh nhầm chúng với nhau:

| Pattern | Vấn đề pattern giải quyết |
| --- | --- |
| Strategy | Đóng gói các hành vi có thể thay thế và ủy quyền cho hành vi được chọn. |
| Adapter | Chuyển interface của một hay nhiều lớp để client hiện tại dùng được. |
| Iterator | Duyệt collection mà không để lộ cách collection lưu dữ liệu. |
| Facade | Đưa ra interface đơn giản hơn cho một nhóm lớp. |
| Composite | Cho client xử lý object đơn lẻ và nhóm object theo cùng một cách. |
| Observer | Báo cho nhiều bên theo dõi khi trạng thái thay đổi. |

Tủ nguyên tắc OO nhắc lại: đóng gói phần hay thay đổi; ưu tiên composition hơn kế thừa; lập trình theo interface thay vì implementation; giữ các object tương tác lỏng lẻo; mở rộng mà hạn chế sửa đổi; phụ thuộc abstraction; chỉ nói chuyện với các đối tượng gần mình; để framework gọi lại mình; và cho mỗi class một lý do chính để thay đổi. Bốn khái niệm nền được nhắc cùng là abstraction, encapsulation, polymorphism và inheritance.

Các phần ôn tập cũng khép lại những bài tập trước. Với bản Waitress ban đầu, các lựa chọn đúng là A, C, D và E: code phụ thuộc lớp cụ thể, collection bị phơi ra, các vòng lặp trùng lặp, và thêm menu buộc sửa client. Khi thêm CafeMenu, checklist là implement `Menu`, bỏ getter trả collection thô, rồi cung cấp `createIterator()` duyệt `HashMap` values. Lời giải code magnets tăng `position` thêm 2, dừng ở cuối array hoặc ô `null`, và từ chối `remove()`. Tuy nhiên, biểu thức khởi tạo `Calendar.DAY_OF_WEEK % 2` trong đáp án dùng mã trường 7 chứ không phải ngày hiện tại, nên luôn chọn index 1; đề còn xếp Chủ nhật vào nhóm ngày khác với parity của hằng này. Xem phần phân tích ở trên trước khi dùng nó làm quy tắc lịch.

Đáp án ô chữ cuối chương, theo thứ tự Across rồi Down, là: `java.util`, `HashMap`, `Factory Method`, `change`, `iteration`, `Composite`, `Single Responsibility`, `dessert`; `leaf`, `Pancake House`, `implementation`, `Iterator`, `Collection`, `Waitress`, `leaf`, `components`, `Cafe`, `ArrayList`. Đây là bộ từ khóa tự kiểm tra lại Iterator, Composite, Java Collections và các nguyên tắc thiết kế của chương.

## Tài liệu đối chiếu

- *Head First Design Patterns*, 2nd ed., chương 9, “The Iterator and Composite Patterns: Well-Managed Collections”, PDF trang 355–418. Phần thân bài, code, sơ đồ, câu hỏi cuối chương, code magnets, design toolbox, crossword và đáp án đã được đọc; bài tập và trang đáp án không có bookmark được route vào hồ sơ nguồn.
- [Package `iter`](https://pkg.go.dev/iter): `Seq`, `Seq2`, `Pull`, `Pull2`, dừng sớm và trách nhiệm gọi `stop`.
- [Range Over Function Types](https://go.dev/blog/range-functions): cách `range` tương tác với `yield`, `break`, iterator push/pull và cleanup.
- [Go 1.23 release notes](https://go.dev/doc/go1.23#iterators) và [Go specification: for statements](https://go.dev/ref/spec#For_statements): phiên bản và chữ ký hàm mà `range` chấp nhận.
- [Package `context`](https://pkg.go.dev/context): tín hiệu cancellation/deadline và `Err`.
- [Package `io/fs`: `WalkDir`](https://pkg.go.dev/io/fs#WalkDir): một API traversal callback trả error và quy tắc dừng/skip.
- [Go release history](https://go.dev/doc/devel/release): kiểm tra lại hợp đồng language spec và standard library theo Go 1.27.4 vào ngày 27/11/2026; `range` trên iterator function được giới thiệu từ Go 1.23 như ghi ở trên.
- [Calendar API Java SE 8](https://docs.oracle.com/javase/8/docs/api/java/util/Calendar.html) và [bảng giá trị hằng Java SE 8](https://docs.oracle.com/javase/8/docs/api/constant-values.html#java.util.Calendar.DAY_OF_WEEK): ý nghĩa mã trường `DAY_OF_WEEK` và các giá trị ngày trong tuần.

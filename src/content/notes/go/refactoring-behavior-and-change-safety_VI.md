---
title: "Refactor giữ hành vi và thay từng bước"
category: "Go"
tags: ["golang", "refactoring", "software-design", "testing"]
description: "Ghi lại hành vi cần giữ, tách use case khỏi HTTP handler và thay cấu trúc từng bước mà không âm thầm đổi API, side effect hay thứ tự xử lý."
updated: 2026-11-25
translationKey: "go/refactoring-behavior-and-change-safety"
---

Một handler tạo đơn hàng thường bắt đầu khá gọn: đọc JSON, kiểm tra dữ liệu, lưu đơn rồi trả `201 Created`. Qua vài lần bổ sung, cùng một hàm có thể còn kiểm tra quyền, tính quy tắc đặt hàng, ghi database, phát sự kiện và đổi lỗi thành HTTP response. Ta muốn tách phần nghiệp vụ ra khỏi HTTP để dễ thay đổi, nhưng nếu lúc tách ta đổi luôn thứ tự lưu và phát sự kiện, client có thể thấy kết quả khác dù yêu cầu chưa hề đổi.

Refactor là thay đổi cấu trúc bên trong để code dễ đọc hoặc dễ thay đổi hơn trong khi giữ hành vi mà ta đã chọn làm hợp đồng. Trước khi sửa, cần biết hợp đồng đó gồm những gì; sau đó thay từng phần nhỏ và kiểm tra điều vừa thay. Đây là bài về cách làm an toàn, không phải danh sách thao tác đổi tên hay quy tắc mỗi hàm phải ngắn bao nhiêu dòng. Bạn cần biết cách viết hàm, trả lỗi và dùng interface ở phía gọi; có thể xem lại [hàm trong Go](/vi/notes/go/functions/), [xử lý lỗi](/vi/notes/go/errors/) và [interface phía dùng](/vi/notes/go/interfaces/). Các đoạn code dưới đây là ví dụ suy luận, chưa được chạy.

Chương 1 của *Clean Code* mô tả nghịch lý của deadline: viết vội để có vẻ nhanh có thể tạo mớ code khiến mỗi thay đổi sau này tốn thêm công; chi phí ấy tích lũy qua nhiều lần sửa và ảnh hưởng cả người đến sau. Tác giả kể một ứng dụng từng nổi tiếng rồi suy giảm qua các đợt phát hành dài, bug tồn đọng, thời gian tải và crash tăng; ông nói rõ câu chuyện mười năm này là một tình huống tổng hợp. Vì vậy, hãy dùng nó để hình dung vòng xoáy trì hoãn và chi phí bảo trì, không xem như dữ liệu chứng minh mọi sản phẩm thất bại vì code xấu. Câu “đi nhanh bằng cách làm tốt” là luận điểm kinh nghiệm, không phải benchmark bảo đảm mọi nhóm giao nhanh hơn. Sách cũng nhắc ta làm cho hành vi chạy đúng rồi mới chỉnh cấu trúc cho rõ; điều đó không cho phép cố ý phát hành lỗi đã biết, mà giúp tách thay đổi hành vi khỏi refactor và giữ hợp đồng trong từng bước.

Tác giả còn chỉ ra một khó khăn của hệ thống đã chạy lâu: cách chương trình thực sự hoạt động có thể trở thành yêu cầu duy nhất còn lại, dù không ai viết nó thành tài liệu. Khi sửa hoặc thay một ứng dụng Go cũ, hãy lần theo caller, trạng thái và kết quả quan sát được trước khi kết luận đâu là hành vi cần giữ. Có thể dùng kiểm thử đặc trưng hoặc so sánh kết quả cũ–mới để ghi lại điều đã xác nhận; đó là cách áp dụng kỹ thuật cho luận điểm của sách, không phải lời khuyên rằng phải giữ mọi hành vi lỗi hay coi code hiện tại là đặc tả đúng.

## Hành vi nào cần được giữ?

“Cùng hành vi” không có nghĩa là mọi dòng code vẫn giống cũ. Nó có nghĩa người gọi và các hệ thống liên quan vẫn quan sát được những kết quả đã thống nhất. Với một endpoint tạo đơn, ta thường phải ghi ít nhất:

- Request hợp lệ trông ra sao; dữ liệu sai được từ chối thế nào.
- Method, path, status code, header và body mà API trả về.
- Dữ liệu nào được ghi hoặc gửi ra ngoài, và thứ tự các side effect có ý nghĩa.
- Khi một bước lỗi, bước sau có chạy không và lỗi được ánh xạ ra sao.
- Những giới hạn có ý nghĩa với hợp đồng, như deadline, thứ tự xử lý hoặc mục tiêu hiệu năng đã cam kết.

Một phần hành vi hiện tại có thể là bug. Vì vậy, hãy phân biệt **điều hệ thống đang làm** với **điều sản phẩm muốn cam kết**. Bài kiểm tra đặc trưng hóa (characterization test) giúp ghi lại điều đang xảy ra, nhưng bản thân nó không chứng minh hành vi ấy là đúng. Nếu ta biết phản hồi lỗi hiện tại sai, hãy ghi nhận đó là thay đổi yêu cầu hoặc bug fix và xác định kết quả mong muốn; đừng lén sửa nó dưới tên “refactor giữ nguyên hành vi”.

Giả sử endpoint `POST /orders` hiện thực hiện theo thứ tự sau:

| Bước | Điều xảy ra | Điều bên ngoài có thể quan sát |
| --- | --- | --- |
| 1 | Handler đọc JSON và từ chối body sai định dạng | `400 Bad Request`, không gọi nghiệp vụ |
| 2 | Use case kiểm tra quy tắc đặt hàng | Đầu vào không hợp lệ không được lưu hoặc phát sự kiện |
| 3 | Kho lưu đơn thành công | Đơn có mã `O-17` được ghi |
| 4 | Publisher gửi `OrderCreated` | Sự kiện mang đúng mã `O-17` được phát sau khi lưu |
| 5 | Handler trả kết quả thành công | `201 Created`, `Location: /orders/O-17` và body theo API hiện tại |

Bảng này là hợp đồng của ví dụ, không phải khuyến nghị rằng mọi hệ thống phải phát sự kiện sau khi ghi database theo cách đồng bộ. Nó cũng làm lộ một câu hỏi chưa thể giải quyết bằng refactor: nếu lưu thành công nhưng phát sự kiện lỗi, đơn đã tồn tại mà client nhận lỗi. Ta phải giữ hành vi đó trong lần chỉ đổi cấu trúc, hoặc định nghĩa riêng một thay đổi để giải quyết vấn đề nhất quán; không nên tự đổi thứ tự rồi giả định mọi thứ vẫn tương đương.

## Tách use case mà giữ API

Ban đầu, handler có thể làm cả việc đọc giao thức HTTP lẫn điều phối nghiệp vụ:

```go
// Fragment minh họa cấu trúc hiện tại; các kiểu và phần xử lý lỗi đã lược bớt.
func (h *Handler) CreateOrder(w http.ResponseWriter, r *http.Request) {
	var req CreateOrderRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return
	}

	if err := h.validate(req); err != nil {
		http.Error(w, "invalid order", http.StatusBadRequest)
		return
	}
	order := h.newOrder(req)
	if err := h.store.Save(r.Context(), order); err != nil {
		http.Error(w, "could not create order", http.StatusInternalServerError)
		return
	}
	if err := h.publisher.Publish(r.Context(), OrderCreated{OrderID: order.ID}); err != nil {
		http.Error(w, "could not create order", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Location", "/orders/"+order.ID)
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(order)
}
```

Đây là fragment để thấy trách nhiệm đang dính vào nhau, không phải handler production đầy đủ. Ta có thể chuyển quyết định nghiệp vụ và thứ tự lưu/phát sang một use case. Struct đơn vẫn chỉ giữ dữ liệu; quy tắc và lời gọi dependency nằm trong service:

```go
type CreateOrderInput struct {
	CustomerID string
}

type OrderIDs interface {
	New() string
}

type OrderCreated struct {
	OrderID string
}

type Order struct {
	ID         string
	CustomerID string
}

type OrderStore interface {
	Save(context.Context, Order) error
}

type OrderPublisher interface {
	Publish(context.Context, OrderCreated) error
}

type CreateOrder struct {
	store     OrderStore
	publisher OrderPublisher
	ids       OrderIDs
}

func (uc *CreateOrder) Execute(ctx context.Context, req CreateOrderInput) (Order, error) {
	if err := validateOrder(req); err != nil {
		return Order{}, err
	}

	order := Order{ID: uc.ids.New(), CustomerID: req.CustomerID}
	if err := uc.store.Save(ctx, order); err != nil {
		return Order{}, err
	}
	if err := uc.publisher.Publish(ctx, OrderCreated{OrderID: order.ID}); err != nil {
		return Order{}, err
	}
	return order, nil
}
```

`Order`, `CreateOrderInput` và `OrderCreated` là dữ liệu. `CreateOrder.Execute` sở hữu thứ tự nghiệp vụ; handler vẫn chịu trách nhiệm giải mã request và ánh xạ kết quả sang HTTP. Các interface nhỏ ở đây thuộc phía use case đang cần chúng. Nếu codebase đã có contract phù hợp, dùng contract ấy thay vì tạo thêm interface chỉ để “cho sạch”. Quy tắc của repo yêu cầu model/DTO giữ dữ liệu thuần, vì vậy không đưa `validateOrder`, `Save` hay state transition thành method trên `Order`.

Sau khi chuyển phần điều phối, handler có thể giữ nguyên giao thức công khai:

```go
order, err := h.createOrder.Execute(r.Context(), toInput(req))
if err != nil {
	writeCreateOrderError(w, err) // giữ nguyên ánh xạ lỗi đã được chấp nhận
	return
}

w.Header().Set("Location", "/orders/"+order.ID)
w.WriteHeader(http.StatusCreated)
_ = json.NewEncoder(w).Encode(order)
```

Trong ví dụ, “giữ API” có nghĩa là vẫn cùng method/path, status thành công, `Location`, dạng body và cách xử lý body sai. “Giữ điều phối” có nghĩa là vẫn kiểm tra trước khi ghi, lưu trước khi phát, và không phát khi lưu thất bại. Nếu API có timeout, retry hoặc side effect khác được caller dựa vào, chúng cũng cần được đưa vào acceptance criteria phù hợp.

## Thay từng bước để biết điều gì vừa đổi

### Bản đầu chạy được chưa phải bản cuối

Chương 2 xem việc làm sạch như một phần của quá trình viết code. Khi tập trung giải một bài toán, ta thường dành phần lớn sức nghĩ cho việc làm cho nó chạy; sau đó mới nhìn lại cách chia bước, tên gọi và cấu trúc kiểm tra. Điều này không có nghĩa là bỏ yêu cầu hay test đến cuối. Nó nhắc ta tách hai câu hỏi: hành vi mong muốn đã đúng chưa, và cách diễn đạt hành vi ấy đã đủ rõ để người khác sửa tiếp chưa?

Chương 9 mô tả hai vòng lặp lồng nhau. Vòng nhỏ giúp một thay đổi hoạt động: viết một phần code, có thể nhờ AI, biên dịch và kiểm tra, rồi lặp lại. Trang 216 ước tính vòng IDE hiện đại có thể kéo dài từ năm giây đến một giờ tùy kỷ luật của người viết; trang 217 đối chiếu quy trình cũ: viết nhiều code bằng tay, tự desk-check, chờ nhập thành dạng máy đọc được, rồi biên dịch và kiểm tra — một lượt có thể mất một đến ba ngày. Đây là so sánh lịch sử của tác giả, không phải số đo hiện hành. Ông nối chi phí ấy với cách làm việc: mỗi vòng càng đắt thì càng muốn lên kế hoạch trước để tránh lãng phí; vòng rẻ hơn cho phép thử một thay đổi nhỏ rồi học từ kết quả. Trước IDE, xóa, cắt và dán những trang code viết tay rất bất tiện; công cụ refactor khiến việc dọn dễ hơn, nhưng vòng làm việc nhanh cũng khiến ta tưởng rằng dừng lại để dọn là phí thời gian. IDE hay vòng lặp nhanh không tự khiến code sạch: ta vẫn cần chủ động làm code dễ đổi.

Martin ghi nhận Kent Beck là người đưa ra quy tắc “làm cho chạy được, rồi làm cho đúng cấu trúc”. Quy tắc này không có nghĩa là tạm chấp nhận kết quả sai với người dùng; nó tách việc đạt hành vi cần có khỏi việc sắp xếp code để người sau hiểu và sửa được. Martin mượn định nghĩa của Martin Fowler: refactor là đổi cấu trúc bên trong để code dễ hiểu và ít tốn công sửa hơn trong khi hành vi quan sát được vẫn giữ nguyên. Một refactor cần bộ test nhanh, tiện chạy và bao phủ đủ các hành vi quan trọng mà nhóm đang bảo vệ. Test không chứng minh hợp đồng đã đầy đủ; nhưng nếu vòng kiểm tra chậm hoặc ta không tin kết quả, ta sẽ ít dám dọn code.

Vòng refactor trong sách là: dọn một việc nhỏ, chạy test, hoàn tác nếu test hỏng, rồi lặp lại; tác giả ước tính mỗi lượt mất khoảng năm giây đến hai phút. Ông khuyên chuyển qua lại giữa vòng viết và vòng dọn thường xuyên; cả vòng ngoài thường kéo dài từ vài phút đến khoảng một giờ. Các con số mô tả nhịp làm việc của tác giả, không phải mục tiêu thời gian. Ông ví cách làm này với người đầu bếp sushi vừa liên tục chuẩn bị món vừa lau dụng cụ và khu vực làm việc, để việc dọn không bị dồn thành một đống khó xử lý.

Martin minh họa bằng một bộ chuyển số La Mã: ông cùng GitHub Copilot ghép một phiên bản trong một hàm và viết một số test mà chính ông chưa chắc đã phủ hết trường hợp. Ông kể thời gian dọn code xấp xỉ thời gian viết bản đầu; việc sắp xếp lại cách nghĩ, code và test giúp ông nhận ra một hoặc hai lỗi nhỏ. Hãy xem đây là trải nghiệm của tác giả, không phải tỷ lệ thời gian phổ quát hay bằng chứng rằng công cụ AI luôn giúp nhiều ở bước này hơn bước khác. Ví dụ là Java, nên bài này dùng nó để nói về vòng lặp chỉnh sửa, không bê nguyên cách tổ chức class sang Go.

Ở bản dọn đầu tiên, tác giả tách việc kiểm tra cú pháp ban đầu, đổi ký tự sang số và kiểm tra thứ tự giảm dần thành các hàm riêng. Nhìn tên lời gọi, ta có thể theo được luồng chuyển đổi mà không phải đọc hết các điều kiện một lượt. Đây là một bước trung gian trong quá trình làm sạch, không phải khẳng định rằng mọi logic nên thành method hoặc mọi helper đều hữu ích. Bản Java này còn giữ dữ liệu ở các field có thể thay đổi; khi áp dụng sang Go, hãy chọn hàm thuần hoặc state cục bộ nếu chúng làm dữ liệu đi qua rõ hơn.

Đến phần mô tả quy trình, Martin kể ông đã thử một hướng state machine rồi bỏ khi thấy nó không tiến triển. Sau đó, ông làm từng cải thiện nhỏ: tách kiểm tra tổ hợp tiền tố sai, tách kiểm tra ký tự lặp, rồi tách thay cặp ký tự, chuyển ký tự và kiểm tra thứ tự. Ông giữ bộ test chạy qua sau mỗi bước. Ta không cần chọn đúng thuật toán hay cấu trúc cuối cùng ngay lần đầu; điều quan trọng là thử nghiệm đủ nhỏ để có thể nhận ra một ý tưởng không giúp ích và quay lại.

Ở các bước tiếp theo, ông bỏ cách mã hóa cặp ký tự thành những chữ lạ như `49FNGO` vì nó quá “khéo” nhưng khó hiểu, rồi ghép việc xử lý cặp với việc đổi ký tự sang số, từng trường hợp một và giữ test chạy qua. Khi rà lại bộ test, ông nhận thấy nó được thêm khá tùy hứng và tìm ra một số tổ hợp không hợp lệ còn thiếu. Có một lỗi đáng ghi rõ trong listing của sách: ở PDF trang 56, nhánh `M` cộng 100, trong khi test ở trang 47, bảng giá trị ở trang 52 và test ở trang 60 đều yêu cầu `M` trả 1000. Listing này vì vậy mâu thuẫn với chính các test và với lời kể rằng bộ test vẫn qua; hãy xem đó là lỗi có vẻ như đánh máy trong ví dụ, không sao chép thành thuật toán đúng.

Với một tính năng Go, ta có thể làm theo vòng ngắn: xác định đầu vào và kết quả mong muốn; viết kiểm tra từ yêu cầu đã thống nhất; làm cho một đường đi nhỏ hoạt động; rồi đọc lại và tách phần đang che khuất ý định. Sau mỗi lần đổi cấu trúc, chạy kiểm tra liên quan và xem liệu hành vi quan sát được có đổi không. Nếu test do cùng một lần sinh code tạo ra, hãy kiểm tra giả định và thêm ca đối chứng độc lập—test chạy qua chỉ cho biết chương trình hợp với những assertion đang có, không tự chứng minh assertion bao quát yêu cầu. Cách làm này nối với [bài về kiểm chứng code có AI hỗ trợ](/vi/notes/go/ai-assisted-coding-and-verification/).

### Fixture giúp test tập trung vào quy tắc đang kiểm tra

Ví dụ thuế ở đầu Chương 9 cho thấy bộ test có thể cùng phát triển với cách ta hiểu bài toán. Chương giới thiệu một lượt làm mẫu kết hợp TDD, refactoring, nguyên tắc thiết kế và design pattern; pp.219–223 mới bắt đầu bài toán thuế và chưa trình bày trọn các kỹ thuật sau. Bobolia là một bang hư cấu với mức thuế cơ bản 15%; hồ sơ ban đầu là map lồng `income.salary`. Test đầu tiên nói một người có thu nhập 50.000 bobble phải nộp 7.500; tác giả cố ý cho test thất bại bằng kết quả 0 trước, rồi trả cứng 7.500 để làm nó xanh. Đó là bước TDD tối thiểu để xác nhận test thực sự chạy; Martin nói nhịp red–green đơn giản này đã giúp ông tiết kiệm thời gian debug, một kinh nghiệm của tác giả chứ không phải bảo đảm cho mọi dự án. Đây chưa phải một bộ tính thuế tổng quát. Các test sau đưa vào miễn thuế đến 30.000 và giới hạn thu nhập sau thuế không thấp hơn 30.000: thu nhập 30.001 chịu 1, còn 35.000 chịu 5.000. Cùng lúc, tác giả chuyển `tax_return` từ constructor sang đối số của `get_tax` và đổi tên class theo PEP 8; test name cũng được làm rõ khi các quy tắc miền lộ ra. Đây là những lựa chọn thiết kế xảy ra trong ví dụ, không phải yêu cầu Go phải tổ chức calculator như Python.

Khi bài toán thêm `badbobs`, nhiều test phải thay đổi chỉ vì hình dạng của dữ liệu đầu vào được mở rộng. Tác giả nhận ra việc này làm test phụ thuộc quá sát vào cấu trúc đầy đủ của production input, nên tạo `make_return`: helper đặt các trường mặc định rồi để từng test ghi đè phần nó quan tâm. Khi thêm badbob loại 1, sách giả định mỗi bobble chi cho whiskey tạo một điểm phạt; loại 1 cộng thuế ở mức 50%. Test mới đưa tuple `(100,)` vào `badbobs.class1` và kỳ vọng thuế tăng 50, từ 7.500 lên 7.550. Ví dụ cũng buộc helper phải khai báo đúng cấu trúc lồng `badbobs.class1` với tuple rỗng làm mặc định. Helper giảm phần lặp và cách ly thay đổi cấu trúc không liên quan, nhưng không thể đoán thay mọi yêu cầu mới: khi cấu trúc miền thật sự đổi, fixture chung vẫn phải được cập nhật. Sau khi bổ sung phép tính này, tác giả nhận xét hàm `get_tax` bắt đầu rối và chuyển sang bước tách hàm ở trang 224; phần tách đó thuộc block tiếp theo. Nhận xét của Martin rằng phải sửa nhiều test có thể báo thiết kế test có vấn đề là một heuristic để xem lại phần dựng dữ liệu; đó không phải luật rằng mỗi thay đổi hợp đồng hoặc schema đáng kể đều phải để test bất biến.

Trong Go, có thể làm điều tương tự bằng helper có kiểu rõ ràng, khởi tạo một hồ sơ hợp lệ tối thiểu rồi nhận các giá trị mà ca test cần. Hãy để test nêu bật quy tắc đang được kiểm tra, nhưng đừng dùng mặc định rộng đến mức che mất trường bắt buộc hoặc làm một input sai trông có vẻ hợp lệ. Helper tốt giảm nhiễu; nó không nên biến test thành một API cấu hình riêng khó đọc. Các đoạn ví dụ ở chương này viết bằng Python, nên đây là cách chuyển ý tưởng sang Go chứ không phải bản dịch nguyên xi. Bài [TDD với chu kỳ nhỏ](/vi/notes/go/tdd-small-cycles-and-service-design/) đi sâu hơn vào nhịp red–green–refactor; bài [fixture, cô lập và thứ tự test](/vi/notes/go/testing-fixtures-isolation-and-order/) bàn cách dựng và dọn dữ liệu test trong Go.

### Dữ liệu qua đối số hay state của object?

Khi tính thuế bắt đầu có nhiều bước, Martin tách thuế cơ bản khỏi phần điều chỉnh do badbob. Bản đầu truyền `tax_return` và `total_income` qua đối số. Ông thấy lớp `TaxCalculator` khiến mọi method phải nhận `self`, nên thử bỏ lớp; rồi lại thử giữ dữ liệu trên instance để các method trao đổi qua field thay vì truyền tiếp đối số. Ở trang 225, ông quyết định giữ lớp vì ít nhất nó tạo namespace cho phần tính thuế.

Đây là thử nghiệm thiết kế của tác giả, không phải kết luận rằng state ẩn luôn tốt hơn nhiều tham số. Đọc bản dùng instance field phải lần theo thứ tự `get_tax` gán `tax_return`, `determine_base_tax` cập nhật `total_income`, rồi hàm khác đọc lại các giá trị đó. Trong Go, có thể chọn hàm thuần nhận dữ liệu cần thiết, một biến cục bộ trong lời gọi, hoặc một service giữ dependency lâu dài; đừng đưa dữ liệu từng request vào một calculator dùng chung nếu nhiều goroutine có thể gọi đồng thời. Khi tách `BadBobAdjuster`, truyền cả `TaxCalculator` giúp nó đọc field nhưng cũng làm nó phụ thuộc vào calculator rộng hơn; nếu chuyển ý tưởng này sang Go, hãy đưa qua ranh giới đúng phần dữ liệu nó thật sự cần và giữ model thuần dữ liệu.

### Test cụ thể hơn, luật sản xuất tổng quát hơn

Luật tiếp theo chia badbob loại 2 theo tổng điểm nhận được khi mua xe chạy xăng; mỗi bobble chi cho xe tạo một badbob. Mức phần trăm áp dụng lên **tổng thu nhập**, không phải chỉ phần badbob vượt ngưỡng:

| Tổng badbob loại 2 | Điều chỉnh trên thu nhập |
| --- | --- |
| Dưới 1.001 | 0% |
| 1.001–10.000 | 5% |
| 10.001–50.000 | 10% |
| Trên 50.000 | 15% |

Với thu nhập 50.000 và thuế cơ bản 7.500, tác giả kiểm tra bốn phía của ngưỡng: 400+600 điểm vẫn không cộng thuế; 10.000 cộng 2.500; 10.000+40.000 cộng 5.000; thêm 1.000 thành 51.000 thì cộng 7.500. Ông đưa từng test qua từng bước. Fixture `make_return` cũng được chỉnh: thay vì thay cả map `badbobs` khi chỉ đưa `class2`, nó cập nhật map con, giữ mặc định `class1` và thêm mặc định `class2`. Nhờ vậy từng test chỉ nêu nhóm điểm đang kiểm tra mà không vô tình xóa trường còn lại. Sau đó, production code chuyển các ngưỡng thành bảng `(ngưỡng, tỷ lệ)` và duyệt để chọn mức đầu tiên vượt tổng badbob. Như vậy test nói rõ input và kết quả ở các ranh giới, còn code không phải giữ một nhánh riêng cho từng bộ test.

Martin nhận xét bộ test ngày càng cụ thể trong khi code tính toán khái quát hơn: test cần biết điều khoản nào áp dụng, nhưng không cần khóa chặt vào việc production dùng một chuỗi `if`, một bảng hay helper nào. Đây là hướng thiết kế của ví dụ, không phải luật rằng mọi test luôn phải ít đổi hơn code. Khi chính sách đổi, expected result cũng có thể phải đổi. Hơn nữa, `BadBobAdjuster` trong listing giữ tham chiếu tới toàn `TaxCalculator` rồi đọc `tax_return` và `total_income`; việc tách class có tạo một ranh giới tên gọi, nhưng chưa làm dependency nhỏ lại. Trong Go, hãy cân nhắc một hàm nhận một input rõ ràng thay vì sao chép nguyên class và state của Python.

### Test vẫn có thể bỏ sót bug; yêu cầu mới cần đổi test

Một luật mới giới hạn mức phạt sao cho badbob không làm thu nhập sau thuế thấp hơn 20.000. Test tại trang 229 dùng lương 20.000 và 10.000 điểm badbob loại 2, rồi kỳ vọng thuế bằng 0. Nhưng code trả về **thuế âm 9.000**: nhánh thuế cơ bản lấy `20.000 - 30.000 = -10.000`, sau đó phần badbob cộng lại 1.000. Tác giả phát hiện lỗi, thêm guard cho trường hợp thu nhập không vượt 30.000, rồi nhận thấy các guard kiểm tra thu nhập sau thuế còn xấu. Ông thay chúng bằng giới hạn `max(0, income - 20.000)`; thuế cơ bản cũng dùng max tương tự ở ngưỡng 30.000 để không tạo ra giá trị âm.

Ca này cho thấy test là feedback chứ không phải lá chắn phép thuật: test mới phát hiện tương tác mà các ca cũ chưa nêu. Nó cũng cho thấy vì sao cần kiểm tra bất biến miền—ở đây là thuế không âm và thu nhập sau thuế không dưới mức sàn—thay vì chỉ xác nhận công thức ở một mức lương quen thuộc. Khi thêm guard rồi thay bằng `max`, đó là hai bước refactor sau khi đã thấy behavior cần giữ; lỗi âm thuế là bug cần sửa có test riêng.

Cuối trang 231, chính sách thuế lại đổi: mức thuế suất biên tăng theo thu nhập. Bảng mới dùng số thuế tích lũy ở ngưỡng dưới cộng với tỷ lệ trên **phần vượt ngưỡng**:

| Thu nhập | Thuế cơ bản theo bảng mới |
| --- | --- |
| 0–30.000 | 0% |
| 30.001–100.000 | 15% phần vượt 30.000 |
| 100.001–250.000 | 10.500 + 20% phần vượt 100.000 |
| 250.001–500.000 | 40.500 + 30% phần vượt 250.000 |
| Trên 500.000 | 115.500 + 40% phần vượt 500.000 |

Đây là thay đổi yêu cầu, không phải refactor: ở mức lương 50.000, bảng mới cho thuế cơ bản 3.000 thay vì 7.500, nên test nào khẳng định quy tắc thuế cũ cần được xem lại. Tác giả nhận ra nhiều test đang dùng cùng mức lương 50.000 và đặt hằng `tax_50K` cho expected value. R0232 tiếp tục thay setup lặp bằng helper và cập nhật bộ test theo quy tắc mới. Không nên giữ test cũ xanh bằng cách chỉ đổi tên hoặc giấu expected value: phải xác định test nào còn diễn đạt hợp đồng hiện tại.

### Helper làm test gọn hơn; kết quả mong đợi vẫn phải độc lập

Sau khi quy tắc thuế thay đổi, `tax_50K = 3000` ghi một lần kết quả được nhiều test dùng. Trong lớp test, `make_return`, `make_simple_return` và `get_tax` gom phần dựng hồ sơ và gọi calculator. Ở p.232, `get_tax()` đọc `tax_return` đã được lưu trên test object, nên mỗi ca gọi helper trước rồi tính thuế mà không truyền lại hồ sơ. Cách này bớt tham số lặp nhưng tạo state ngầm trong test; khi chuyển sang Go, helper trả về một giá trị `TaxReturn` rồi truyền rõ vào calculator thường dễ lần theo hơn. Sau đó, tác giả ghép các helper vào `assert_tax_with_badbobs` cho ca có badbob và `assert_tax_for` cho ca chỉ có thu nhập. Test ngắn đi vì phần setup lặp đã được đặt tên; tên test, dữ liệu đầu vào và kết quả mong đợi vẫn nói rõ quy tắc nào đang được kiểm tra.

Đây là hướng tốt khi helper loại bớt nhiễu mà không giấu điều kiện quan trọng. Trong Go, dùng helper có kiểu rõ và dữ liệu riêng cho từng test; tránh một fixture quá tổng quát khiến trường bắt buộc biến mất khỏi câu chuyện của test. Nếu test chạy song song, đừng để các ca cùng sửa một hồ sơ hoặc calculator dùng chung. Go yêu cầu đồng bộ hóa truy cập đồng thời khi có ghi; trong hầu hết test, tạo giá trị mới cho mỗi ca đơn giản và an toàn hơn.

### Test không cần dùng chung bảng với code

Các test ghi lại expected value theo từng ranh giới của thuế lũy tiến. Một mức thuế mới chỉ áp dụng lên phần thu nhập vượt ngưỡng; thuế đã tích lũy ở các bậc dưới được giữ trong tổng:

| Thu nhập được kiểm tra | Thuế cơ bản mong đợi |
| ---: | ---: |
| 15.000 hoặc 30.000 | 0 |
| 30.001 | 0 |
| 50.000 | 3.000 |
| 100.000 hoặc 100.001 | 10.500 |
| 200.000 | 30.500 |
| 250.000 hoặc 250.001 | 40.500 |
| 500.000 hoặc 500.001 | 115.500 |
| 1.000.000 | 315.500 |

Con số 0 tại 30.001 đến từ listing Python: phần thu nhập vượt ngưỡng là 1, nhân 15% được 0,15, rồi `round` làm tròn về bobble nguyên nên kết quả là 0. Đây là chính sách số học của ví dụ, không phải quy tắc làm tròn tiền nên mang thẳng vào ứng dụng thật. Với tiền thật, hãy xác định độ chính xác, cách biểu diễn số và quy tắc làm tròn theo hợp đồng trước khi viết test.

Trong test, tác giả giữ các ca và kết quả mong đợi được tính thủ công; ông nói chúng có thể chuyển thành test dạng bảng sau này nhưng hiện chưa cần vì cấu trúc hiện tại vẫn dễ đọc. Ở p.235, code production trước hết dùng một chuỗi `if/elif`, tính công thức cho từng khoảng rồi làm tròn kết quả về bobble nguyên. Khi tác giả dự đoán sẽ còn nhiều bậc thuế, ông chuyển phần này thành bảng `(ngưỡng tối đa, thuế suất)` cùng vòng lặp. Biến `previous_maximum` đánh dấu đầu bậc hiện tại; `offset` cộng phần thuế đã tích lũy từ các bậc trước. Khi tìm được bậc chứa thu nhập, hàm cộng `offset` với thuế suất nhân phần vượt ngưỡng dưới của bậc đó. Vì thế 40% chỉ áp dụng phần vượt 500.000, không áp lên toàn bộ thu nhập.

Hai dạng này giải quyết hai việc khác nhau: bảng làm phần tính thuế dễ mở rộng khi thêm bậc, còn kết quả mong đợi viết riêng giúp test trở thành một phát biểu độc lập về chính sách. Nếu test đọc bảng mà code tính thuế dùng để tự tính kết quả, cùng một sai ngưỡng hoặc sai tỷ lệ có thể nằm ở cả code lẫn test và cả hai vẫn “đồng ý”. Test dạng bảng vẫn hữu ích khi nhiều ca cùng một dạng; điều quan trọng là dữ liệu kỳ vọng phải độc lập và dễ đối chiếu với yêu cầu.

### Ranh giới mới chỉ tốt khi giảm phụ thuộc

Ở hình trang 238, `TaxCalculator` và `BadBobAdjuster` phụ thuộc ngược lại nhau. Tác giả chỉ ra nguyên nhân cụ thể: adjuster đọc field `tax_return` của calculator. Hình đề xuất ở trang 239 đặt `TaxCalculator` làm nơi điều phối, tách `TaxBracketer` và `BadBobAdjuster`, rồi cho các phần làm việc với `TaxReturn`. Tác giả nhận xét test chỉ cần sửa ít, dấu hiệu cho thấy test chưa bị khóa chặt vào cách cài đặt cũ.

Bài học không phải cứ thấy nhiều trách nhiệm là tạo thêm class. Hãy xem dependency thực tế: ai điều phối, ai cần dữ liệu nào, và liệu một phần có phải biết quá nhiều về implementation của phần khác không. Khi chuyển ý tưởng sang Go, `TaxReturn` nên là struct dữ liệu thuần; công thức và quyết định nghiệp vụ ở hàm hoặc service/use case. Có thể dùng các hàm chuyên trách cùng một nơi điều phối nếu vậy đã đủ rõ; không cần tạo một bộ class tương ứng chỉ để giống sơ đồ Python. Nếu có interface, hãy đặt nó theo nhu cầu của bên gọi và giữ input tường minh.

### Tách các hướng thay đổi và để dependency hướng vào policy

Ở trang 242, tác giả nhận ra hệ thống có ít nhất hai hướng thay đổi: công thức thuế cơ bản và cách tính điểm phạt xã hội. Ông gom chúng vào `TaxBracketter` và `BadBobAdjuster`, còn `TaxCalculator` phối hợp hai kết quả với quy tắc giữ mức thu nhập sau thuế tối thiểu. Lớp `TaxReturn` che cấu trúc dictionary lồng nhau khỏi phần tính toán: các module cần biết “thu nhập là bao nhiêu” hoặc “tổng badbob là bao nhiêu”, không cần tự lần vào từng key. Tác giả thừa nhận lo ngại “classitis” nhưng lập luận rằng các class đặt tên cho độ phức tạp vốn đã có; số class tự nó chưa cho biết thiết kế tốt hay xấu.

Hình trang 243 vẽ ranh giới quanh các hợp đồng trung tâm. Mọi mũi tên vượt qua ranh giới đều hướng vào policy ổn định hơn; phần `main` tạo các bản cài đặt cụ thể của `TaxBracketter` và `BadBobAdjuster`, rồi đưa chúng cho calculator trước khi tính thuế. `TaxCalculator` dùng Strategy để giao hai phép tính cho đối tượng tương ứng. Python dựa vào duck typing nên sách không cần khai báo interface riêng; hợp đồng là các method mà calculator gọi. Ở trang 244, test dựng các collaborator rồi đưa chúng vào calculator, tức test đảm nhiệm vai trò composition root của ví dụ. Đây là cùng một cách nghĩ với việc lắp adapter ở `main` trong ứng dụng, còn test có thể lắp fake hoặc bản cài đặt phù hợp với hành vi đang kiểm tra.

Các listing cho thấy ranh giới này hình thành từng bước. Ở p.240, `get_tax` vẫn tự tạo `TaxBracketter` và `BadBobAdjuster`; việc tách class đã đặt tên trách nhiệm nhưng calculator vẫn tự chọn implementation. Đến p.244, constructor nhận hai collaborator từ bên ngoài. Khi đó `main` hoặc test có thể quyết định dùng bản cài đặt nào rồi truyền chúng vào. Đây là bước làm điểm thay thế thật sự rõ hơn, chứ không chỉ đổi vị trí của code.

Ranh giới tốt hơn không tự xóa mọi state. Ở pp.245–246, `BadBobAdjuster` vẫn gán `tax_return` và `total_income` vào field mỗi khi được gọi, rồi các method khác đọc lại chúng. Nếu cùng instance được nhiều goroutine dùng đồng thời, đây là state dùng chung có ghi và cần được xem xét riêng; tiêm dependency không tự làm object thread-safe. Trong Go, truyền hồ sơ vào lời gọi và giữ giá trị trung gian cục bộ thường làm luồng dữ liệu dễ thấy hơn. Nếu thực sự cần giữ state dùng chung, phải đồng bộ hóa việc truy cập theo đúng hợp đồng.

Trong Go, interface tồn tại rõ trong kiểu của chương trình, nhưng vẫn nên được khai báo nhỏ theo nhu cầu caller thay vì dựng sơ đồ class thành nhiều interface mặc định. Có thể tách phần tính thuế cơ bản và điều chỉnh thành hàm hoặc service riêng, rồi để use case điều phối chúng. `TaxReturn` trong sách che biểu diễn bên trong bằng getter; theo quy ước repo này, model/DTO vẫn giữ field và tag thuần. Nếu muốn che dictionary, JSON hoặc schema bên ngoài, đặt việc chuyển đổi ở mapper/adapter và truyền kiểu input rõ vào service. Bài [ports, adapter và ranh giới dữ liệu](/vi/notes/go/architecture-ports-adapters-and-data-boundaries/) giải thích sâu hơn hướng dependency và composition root; bài [Strategy trong Go](/vi/notes/go/strategy-functions-and-composition/) bàn cách chọn hàm hay interface cho một điểm thay thế.

### Kết luận chương là nhận định của tác giả, không phải bảo đảm

Ở phần kết luận pp.246–247, Martin tự đánh giá ví dụ đã tách `main`, `TaxCalculator`, `TaxBracketter` và `BadBobAdjuster` qua các ranh giới kiến trúc; bộ test và các thuật toán đã chịu được nhiều lần đổi, còn bảng giúp thuật toán linh hoạt khi thêm bậc. Ông cũng nhắc rằng test cụ thể dần trong khi code tính toán tổng quát dần. Đây là mục tiêu thiết kế đáng thử: mỗi phần có thể đổi theo chính sách của nó. Nhưng lời kết không chứng minh mọi thay đổi sẽ độc lập hay test hiện tại đã bao phủ đủ quy tắc; ta vẫn cần test expected value độc lập, kiểm tra hướng phụ thuộc và rà lại hợp đồng sau mỗi thay đổi.

Tác giả nói thẳng mình không phải lập trình viên Python nên có thể đã vi phạm convention hoặc chưa dùng cách hiệu quả nhất. Ông cũng ghi rõ `TaxBracketter` là lỗi chính tả, vì vậy không cần giữ tên đó khi áp dụng. Cuối cùng, ông khen tốc độ phản hồi của test và kể IntelliJ cùng Copilot giúp ông làm việc với Python sau hơn 20 năm ít dùng ngôn ngữ này. Đó là trải nghiệm cá nhân, không phải benchmark hay bằng chứng AI luôn tạo code đúng. Bài học thực tế là feedback nhanh làm vòng thử nghiệm nhẹ hơn; độ đúng vẫn phụ thuộc vào yêu cầu rõ, assertion có oracle độc lập và người đọc kiểm tra kết quả.

Từ đầu Chương 9 đến đây, ví dụ cũng cho thấy một cách đọc kiến trúc: đừng chỉ đếm số class hay interface, hãy hỏi phần nào thay đổi vì lý do gì, boundary nào bảo vệ policy đó, và mũi tên phụ thuộc có hướng vào policy hay không. Xem tiếp [bài về Strategy trong Go](/vi/notes/go/strategy-functions-and-composition/) nếu cần đi sâu cách thay một thuật toán; bài này chỉ dùng Strategy để giải thích vai trò của các collaborator trong ví dụ thuế.

### Để vùng code sạch hơn lúc mình nhận

*Clean Code* gọi lời nhắc này là **Boy Scout Rule**: khi rời một khu vực code, hãy để nó dễ đọc hơn một chút so với lúc ta bước vào. Việc dọn dẹp không cần thành một đợt refactor lớn. Có thể đổi một tên biến gây hiểu nhầm, tách một hàm đang ôm hai việc, bỏ một đoạn lặp nhỏ, hoặc làm rõ một điều kiện ghép.

Hãy giữ thay đổi nhỏ và bảo toàn hành vi đã chọn làm hợp đồng. Sau khi xác định contract và kiểm tra liên quan, chọn một cải thiện có thể giải thích, xem diff rồi kiểm tra lại. Đừng nhân dịp sửa một bug hay thêm feature để tiện tay thay cấu trúc ở những chỗ không liên quan; như vậy sẽ khó biết khác biệt nào gây ra kết quả mới. Nếu không tìm được cải thiện an toàn, không cần bịa thêm việc dọn dẹp.

Một refactor an toàn không cần biến mọi thay đổi thành một dự án kiểm thử lớn. Chia nó thành bước có thể giải thích:

1. Ghi acceptance criteria và các đường lỗi quan trọng trước khi đổi cấu trúc.
2. Tạo hoặc sửa kiểm tra ở lớp sở hữu hành vi: handler cho hợp đồng HTTP; use case cho quyết định và thứ tự nghiệp vụ.
3. Chạy các kiểm tra liên quan để xác nhận baseline trước khi đổi cấu trúc.
4. Thực hiện một thay đổi cấu trúc có phạm vi hẹp, chẳng hạn chuyển phần điều phối sang use case mà chưa thay API.
5. Kiểm tra lại hành vi ngay sau bước đó. Nếu kết quả khác, tìm nguyên nhân hoặc quay lại bước vừa làm trước khi thêm thay đổi khác.
6. Khi cấu trúc đã ổn định, thêm yêu cầu mới như một thay đổi hành vi có acceptance criteria riêng.

Việc chạy kiểm tra ở bước ba không phải bằng chứng duy nhất cho tính đúng đắn, nhưng giúp biết thay đổi nào làm kết quả lệch. Ở bài này không có lệnh build hay test nào được chạy; code minh họa và trace dưới đây được suy luận từ giả định đã ghi.

Một kiểm tra qua HTTP handler có thể xác nhận response và thứ tự side effect bằng fake dependency có trace:

```go
// Pseudocode kiểm thử; chưa được chạy.
got := requestCreateOrder(`{"customerId":"C-9"}`)

wantTrace := []string{"save:O-17", "publish:O-17"}
if !reflect.DeepEqual(trace, wantTrace) {
	t.Fatalf("trace = %v, want %v", trace, wantTrace)
}
if got.Code != http.StatusCreated || got.Header().Get("Location") != "/orders/O-17" {
	t.Fatalf("response = %d %q", got.Code, got.Header().Get("Location"))
}
```

Một kiểm tra như vậy hữu ích vì nó đi qua hợp đồng handler và quan sát thứ tự đã được xác nhận là quan trọng. Thêm trường hợp lưu thất bại để chắc publisher không chạy. Nếu thứ tự không phải cam kết nghiệp vụ và không ảnh hưởng hệ thống khác, đừng khóa cứng lời gọi nội bộ chỉ vì mock có thể ghi lại chúng. Ngược lại, khi thứ tự có thể tạo ra hoặc ngăn side effect, kiểm tra chỉ status/body là chưa đủ.

## Kiểm tra bảo vệ hành vi đến đâu?

Một test có giá trị mô tả điều người gọi được phép dựa vào. Test nên thất bại khi một hành vi yêu cầu bị phá vỡ, nhưng vẫn qua khi ta đổi tên hàm, thay cấu trúc private hoặc tách helper. Điều đó cần test vừa đủ độc lập với cách cài đặt, nhưng vẫn quan sát được đầu ra, thay đổi dữ liệu và side effect quan trọng.

Coverage trả lời phần code nào đã được thực thi trong một lượt đo. Nó không chứng minh assertion đã phát hiện mọi kết quả sai. Mutation testing cố ý thay đổi code để xem bộ test có bắt được các biến thể hay không; biến thể sống sót là manh mối có thể thiếu kiểm tra, nhưng bị bắt hết cũng không chứng minh chương trình đúng. Hãy dùng các con số này để tìm vùng mù, không biến chúng thành thước đo chất lượng duy nhất hoặc chỉ tiêu phạt nhóm.

Ví dụ số La Mã trong *Clean Code* cho thấy vì sao bộ test ban đầu cần được xem lại: tác giả nói thẳng rằng các ca đầu chưa đủ, rồi bổ sung trường hợp hợp lệ và không hợp lệ khi dọn code. Ông cũng nhận xét một số ca hợp lệ có thể trùng lặp. Đừng lấy số lượng test trong ví dụ làm bằng chứng bao phủ hoàn toàn; hãy suy ra ca kiểm tra từ quy tắc miền, ranh giới và dạng sai đầu vào, rồi xem test có phân biệt được kết quả mong muốn với lỗi hay không.

### Video Store: một test định dạng, các test còn lại cho biết quy tắc nào đang chạy

Robert Martin lấy ví dụ Video Store trong ấn bản đầu của *Refactoring* của Martin Fowler: Fowler viết ví dụ bằng Java năm 1999, còn chương này trình bày lại bằng Go và bổ sung các test mà Fowler không đưa vào sách. Method `Customer.statement()` duyệt từng rental, chọn giá theo loại phim, cộng điểm, ghép từng dòng vào chuỗi, cộng tổng và định dạng phần kết. Trong cùng một method, phim mới tính `3 × số ngày`; phim thường có giá cơ bản 2 rồi cộng 1.5 cho mỗi ngày sau ngày thứ hai; phim thiếu nhi có giá cơ bản 1.5 rồi cộng 1.5 cho mỗi ngày sau ngày thứ ba. Mỗi rental được một điểm; rental phim mới trên một ngày được thêm một điểm. Listing này làm lộ nhiều lý do thay đổi trong một luồng: chính sách giá/điểm và cách trình bày hóa đơn cùng nằm trong `statement()`. Đây là mã minh họa extraction của sách; các con số dùng `float64` và format một chữ số thập phân không phải chính sách tiền tệ nên sao chép vào sản phẩm.

Các test đầu đều gọi `Customer.statement()` rồi so sánh cả chuỗi hóa đơn. Martin gọi chuỗi đó là UI của ví dụ: nếu marketing đổi “Rental Record” thành “Rental Statement”, mọi test sẽ đỏ dù tiền thuê vẫn đúng. Ông tách hai câu hỏi: giữ một test kiểm tra định dạng đầy đủ, còn các test khác kiểm tra tổng tiền và điểm thuê. Những ca minh họa gồm phim mới thuê ba ngày: 9.0 và 2 điểm; hai phim mới: 18.0 và 4 điểm; phim thiếu nhi ba ngày: 1.5 và 1 điểm; ba phim thường thuê 1, 2, 3 ngày: 7.5 và 3 điểm. Đây là cách giảm việc lặp lại cùng một hợp đồng định dạng, không phải luật rằng mọi API chỉ cần một test đầu ra; nếu format là hợp đồng của caller, hãy kiểm tra những phần ổn định mà caller thực sự dựa vào.

Martin cũng đổi tên fixture từ những giá trị như `Fred` và `The Cell` sang `Customer Name`, `New Release 1`, `Regular 1`… để tên dữ liệu cho biết ca đang nói về loại quy tắc nào, thay vì trông giống dữ liệu thật. Các test như `TestTotalsForOneNewRelease` và `TestTotalsForManyRegularMovies` cũng nêu điều kiện cần đọc. Biến dùng lại cho phim và một assertion ghép giúp test bớt dài. Nhưng ví dụ của sách dùng biến package toàn cục cho test và assertion ghép `assertOwedAndPoints` gọi `statement()` rồi đọc `customer.totalAmount` cùng `customer.frequentRenterPoints`—chi tiết private của `Customer`. Trang 263 nói chính những thay đổi test này đã khiến tác giả chuyển hai biến tính toán cục bộ thành field của `Customer`. Đây là dấu hiệu test có thể kéo implementation theo cách kiểm tra của nó: một assertion gọn chưa chắc là một hợp đồng tốt nếu nó buộc code sản xuất phơi bày hoặc giữ thêm state dẫn xuất.

Trong Go, giữ một test cho format chỉ khi chuỗi ấy thật sự là contract cần bảo vệ; các test quy tắc nên đi qua API của tầng sở hữu hành vi và xác nhận kết quả có ý nghĩa, không đọc field private hay buộc model lưu tổng tiền chỉ để assertion thuận tiện. Giữ fixture riêng cho từng test; đừng sao chép biến package toàn cục trong ví dụ cũ, nhất là khi test có thể chạy song song. Cách chọn tầng, assertion và fixture được triển khai kỹ hơn ở [bài về test hành vi và kiểm thử top-down](/vi/notes/go/testing-behavior-boundaries-and-top-down/).

Test đặc trưng hóa cũng cần phán đoán. Nếu test ghi lại API trả `500` sau khi đơn đã được lưu nhưng sự kết hợp ấy là bug đã biết, test ấy không nên biến bug thành hợp đồng dài hạn. Ghi rõ phần nào ta đang bảo toàn để hoàn tất refactor, phần nào sẽ đổi theo yêu cầu mới, và kết quả mong muốn của thay đổi sau. Test là công cụ xác nhận một hợp đồng đã chọn, không thay ta chọn hợp đồng.

## Tách hàm mà không tạo thêm lớp rối

Tách hàm hữu ích khi tên mới diễn đạt được một trách nhiệm hoặc khái niệm mà người đọc cần thấy. Ví dụ, `writeCreateOrderResponse` có thể gom status, header và body thành bước HTTP dễ nhận ra. Nhưng nếu hàm mới chỉ bọc một dòng bằng tên chung như `doStep`, người đọc phải đi thêm một lần để hiểu cùng một việc.

### “Một việc” là câu hỏi về extraction có ý nghĩa

Trong Chương 10, Martin chất vấn khẩu hiệu “một hàm làm một việc”: chỉ nhìn tên `gi` (“graphic interpreter”) thì có thể nói hàm ấy diễn giải đồ họa, nhưng ví dụ của ông dài 3.000 dòng và rõ ràng che giấu nhiều phần việc. Ông đưa ra một tiêu chí thực dụng: một hàm làm một việc khi ta không thể tách thêm hàm nào một cách có ý nghĩa. Từ “có ý nghĩa” rất quan trọng, và tác giả để phần phán đoán này cho người đọc chứ không đưa ra phép thử máy móc. Bọc nguyên thân `addRental` vào `doTheAdd` chỉ để lại một hàm chuyển tiếp—trừ khi delegator đó cố ý làm điểm nối để chuyển implementation sang module khác; tách hai phép gán trong `clearTotals` thành `clearAmount` và `clearPoints` cũng không tạo ra khái niệm mới nếu tên chỉ nhắc lại từng dòng lệnh. Theo Stepdown Rule mà sách nhắc ở đây, tên hàm nên đưa người đọc lên một mức khái quát hữu ích hơn phần cài đặt.

“Tách đến khi hết chỗ tách” là cách nói khuyến khích ta cân nhắc nhiều ranh giới—không nhất thiết phải chọn tất cả—chứ không phải mệnh lệnh biến mỗi dòng thành một hàm. Sách dự đoán nhiều hàm sẽ ngắn, thường chỉ vài dòng, nhưng thừa nhận switch, định dạng và khác biệt giữa ngôn ngữ có thể cần cấu trúc khác. Tách phần thân `if`/vòng lặp hoặc đặt predicate thành tên có thể khiến luồng cấp cao đọc gần như câu văn; lợi ích mất đi nếu tên mới chỉ lặp lại cú pháp hoặc che mất điều kiện và thứ tự mà người đọc cần thấy.

Martin gom phản đối thường gặp thành năm câu hỏi: có bị chìm trong biển hàm nhỏ không, ý định có bị giấu không, lời gọi có làm chậm chương trình không, người đọc có phải nhảy khắp mã nguồn không, và hàm mới có bị rối với hàm gọi nó không? Ông trả lời bằng cấu trúc có tên và thứ tự: nhóm hàm theo namespace/lớp/module giúp tạo bối cảnh, tên tốt là biển chỉ đường, còn đặt helper cạnh nơi gọi theo thứ tự luồng có thể giúp đọc từ mức cao xuống mức thấp. Lịch sử ngắn ông kể đi từ Fortran đời đầu—một chương trình, chưa có hàm hay module theo nghĩa sau này—qua các paragraph COBOL nối bằng `goto`, rồi đến hàm và module biên dịch riêng trong Algol và C. Khi tên va chạm, class và namespace tạo những vùng có tên, sau đó được xếp thành hệ phân cấp để người đọc tìm hàm cùng ngữ cảnh. Đây là cách Martin giải thích vai trò của cấu trúc đặt tên, không phải lịch sử ngôn ngữ đầy đủ. Ông kể mình từng nhớ hàm `gi` theo “địa hình” thụt lề; người mới không có bản đồ ấy, nên một đường đi như `Axis.setScalingOnX` có thể nói rõ cả ý định lẫn nơi tìm. Đây là lập luận của tác giả về khả năng điều hướng, không phải bảo đảm rằng mọi hệ phân cấp tên đều tốt.

Chi phí hiệu năng không nên bị gạt đi. Tác giả xem đây là nỗi lo thực sự trong game bắn súng góc nhìn thứ nhất, giao dịch tốc độ cao hay hệ thống dẫn đường siêu thanh, nơi từng nanosecond có thể quan trọng; ông nêu website du lịch, hệ thống tính lương và cả autopilot máy bay nhỏ như ví dụ ít bị giới hạn bởi chi phí một lần gọi. Đây là minh họa của Martin về thời gian gọi hàm, không phải kết luận rằng những hệ thống ấy không có yêu cầu latency, an toàn hay hiệu năng khác.  nhắc rằng lời gọi hàm từng đắt hơn trên máy cũ và compiler hiện đại đôi khi inline lời gọi. Những nhận xét về thời gian là bối cảnh của sách, không phải dự đoán cho mọi chương trình hay Go runtime. Nếu extraction nằm trên đường nóng, đo bằng workload đại diện và giữ cấu trúc phù hợp với mục tiêu latency/throughput; chỉ inline lại khi số đo cho thấy cần. Với điều hướng mã, ông đề xuất xếp helper theo thứ tự được gọi (A rồi B rồi C; chú thích của sách nêu một ngoại lệ ngôn ngữ như Clojure). Các chú thích khác cũng là giai thoại, không phải quy tắc: trang 249 đùa về sự khác biệt giữa IDE có Extract Method và thời điểm năm 1974; trang 251 kể chuyện áp giới hạn module 500 byte đến mức người viết phải nối module bằng `goto`. Quy tắc sắp xếp chỉ hữu ích khi giữ được mạch đọc, và không thay thế cách chia file/package theo trách nhiệm.

Tác giả xem “entanglement” là phản đối đáng cân nhắc nhất: hàm con có thể phụ thuộc vào nhiều sự kiện mà hàm cha đã thiết lập, khiến người đọc phải giữ cả hai ngữ cảnh trong đầu. Nếu các sự kiện phụ thuộc nhiều và khó nhìn thấy, extraction có thể làm việc hiểu code tốn hơn; nếu phụ thuộc ít, tên mô tả tốt và vị trí sát caller có thể giúp. Đây là quyết định theo lượng thông tin phải mang qua ranh giới, không phải phép đếm số dòng.

Phần “hàm lớn đang chứa gì?” minh họa một rủi ro khác. Trong ví dụ Java, công cụ Extract Method không thể xử lý trực tiếp thân `if` cùng cập nhật hai biến cục bộ `i` và `j`; tác giả đưa chúng thành field của object để method mới còn thấy chúng. Các lần tách tiếp theo tạo nhiều method cùng thao tác trên bộ field ấy—một dấu hiệu rằng bên trong hàm lớn có thể đang ẩn một đối tượng/trách nhiệm. Nhưng chuyển local state thành state dùng chung chỉ để IDE cho phép extraction cũng tạo coupling và trạng thái ngầm; sách dùng nó để chỉ ra cấu trúc đang lộ ra, không nên áp dụng máy móc vào Go. Trong Go, ưu tiên truyền input và trả output rõ ràng, giữ dữ liệu theo từng lời gọi ở local; chỉ đặt state lâu dài vào service khi service thật sự sở hữu lifecycle đó. Model/DTO vẫn là dữ liệu thuần theo quy tắc repo. Trang 255 mới đặt câu hỏi “một nhóm hàm thao tác lên một bộ biến gọi là gì?”; lời giải và ví dụ Video Store tiếp tục từ trang 256, thuộc block R0256.

### Video Store: tách theo nơi hiểu hành vi

Ở lượt tách đầu, `makeStatement` xóa tổng cũ rồi ghép `makeHeader`, `makeDetails` và `makeFooter`. `makeDetails` duyệt rentals; `makeDetail` tính giá, điểm, cộng tổng rồi định dạng một dòng. Tên hàm làm lộ đường đi của báo cáo thay vì để loop, switch, phép cộng và format cùng đan trong `statement()`. Martin gọi đây là code “polite”: người đọc thấy quy trình cấp cao và biết tìm phần footer ở đâu. Đó là đánh giá của tác giả; một chuỗi lời gọi chỉ tốt khi ranh giới thực sự làm rõ luồng và không giấu side effect.

Tiếp theo, `determineAmount` và `determinePoints` vẫn nhận receiver `Customer` dù phần thân chỉ dùng `Rental`. Tác giả chuyển hai quy tắc sang `Rental`, rồi đổi tên `Customer` thành `RentalStatement` vì trách nhiệm còn lại chủ yếu là dựng hóa đơn. Ông chủ động để `formatDetail` lại xử lý sau: hàm này cũng không đọc trạng thái `Customer`, nhưng lượt đầu chỉ chuyển hai phép tính giá và điểm. Ông báo rằng các test trước đó vẫn qua nguyên trạng—bằng chứng của ví dụ rằng việc chuyển trách nhiệm không nhất thiết đổi đầu ra, không phải kết quả kiểm thử độc lập của repo này. Với repository này, không chuyển business method lên struct `Rental`: hãy để `Rental` giữ dữ liệu thuần và đặt phép tính vào service/use case hoặc policy nhận `Rental` làm input. Khi trách nhiệm thay đổi, đổi tên giúp caller hiểu đối tượng đang sở hữu việc gì.

Ví dụ cũng đổi nơi giữ `movieType`. Test cũ dùng “The Tigger Movie” vừa như phim mới vừa như phim thiếu nhi; tác giả suy ra thể loại tính giá thuộc lần rental chứ không cố định với tựa phim, nên chuyển field và hằng loại sang `Rental`. Constructor đổi theo, vì vậy phần setup test cần cập nhật dù các kết quả kinh doanh cần giữ. Đây là suy luận từ bộ case của ví dụ, không phải quy tắc rằng mọi thuộc tính đều thuộc giao dịch: trong hệ thống thật, hãy tìm xem chính sách sản phẩm được quyết định tại catalog, thời điểm thuê hay hợp đồng nào.

Cuối block, tác giả cảnh báo switch theo mã loại có thể lan rộng và bắt đầu thay thế dispatch bằng `RentalType`, có các hành vi tính giá và điểm; `Rental` ủy quyền vào policy tương ứng, và `NewReleaseRental` mở đầu cho nhánh cụ thể. Đây là hướng Strategy/polymorphic dispatch mà bài [Strategy trong Go](/vi/notes/go/strategy-functions-and-composition/) giải thích riêng. Một switch đơn, tập trung vẫn có thể rõ hơn; hãy cân nhắc dispatch đa hình khi cùng một lựa chọn loại bắt đầu lặp lại hoặc mỗi biến thể cần đổi độc lập. Trang 271 mới bắt đầu type hierarchy, phần còn lại tiếp tục ở R0272. Chú thích trang 266 cũng tự trêu rằng người Go lâu năm có thể phản đối cách viết và trỏ tới “Future Bob” ở phần sau; vì vậy không nên coi listing này là mẫu idiomatic Go. Bản in còn tách `return` khỏi biểu thức trả về và tách phần khai báo receiver khỏi tên method; quy tắc chèn dấu chấm phẩy của Go ([đặc tả ngôn ngữ](https://go.dev/ref/spec#Semicolons)) khiến đoạn mã hiển thị cần sửa trước khi biên dịch.

Hai hướng dẫn nổi tiếng không hoàn toàn đồng ý về độ dài hàm. *Clean Code* khuyến khích hàm ngắn, tên có nghĩa và luồng cấp cao dễ đọc; phần tranh luận phụ lục cũng nêu phản biện rằng tách quá nhiều hàm nông có thể làm người đọc phải nhảy qua lại và làm quan hệ side effect kém rõ. Không có con số dòng nào tự quyết định hàm tốt. [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments#line-length) cũng không đặt giới hạn độ dài cố định: hàm quá dài và các hàm rất nhỏ nhưng lặp lại đều có thể là vấn đề; hãy xem ranh giới và độ lặp cụ thể.

Ví dụ số La Mã làm sự khác biệt giữa hai kiểu đọc dễ thấy. Tên helper và thứ tự lời gọi giúp người mới nhìn được câu chuyện của thuật toán; nhưng khi tác giả quay lại sau hai tháng, ông thấy việc phải cuộn lên xem kiểu field và các hàm bị chia nhỏ gây phiền. Ông tự nhận ra rằng cảm giác ấy một phần đến từ việc mình đã hiểu thuật toán qua bản cũ. Vì thế, hãy tự hỏi bài toán này sẽ được đọc ra sao khi người tiếp theo chưa có sẵn mô hình trong đầu. Một tên chỉ “rõ” với người viết vì họ đã biết ý định thì chưa làm tốt việc giao tiếp.

Khi cân nhắc extraction, hỏi: hàm mới có tên nói được mục đích không? Người đọc có thể thấy thứ tự quan trọng từ luồng chính không? Hàm có gom việc thường thay đổi cùng nhau không? Nó có che side effect, error path hoặc dependency mà caller cần biết không? Một helper ngắn nhưng khiến người đọc phải mở thêm nhiều file để tái dựng chuỗi ghi dữ liệu có thể làm code khó hơn. Refactor cũng có thể vô tình thêm một lượt quét dữ liệu, allocation hoặc lời gọi I/O; nếu latency/throughput là một phần hợp đồng, cần theo dõi nó riêng thay vì giả định cấu trúc mới miễn phí.

Martin cũng nhắc rõ rằng object allocation và lời gọi method có thể tốn thời gian; ở bộ chuyển số La Mã của ông, ông chấp nhận khoản đó vì ưu tiên dễ đọc, nhưng nói lựa chọn có thể khác trong code real-time hoặc nơi tốc độ là điều kiện quan trọng. Đây là một đánh đổi phụ thuộc workload và hợp đồng, không phải quy luật rằng code rõ luôn chậm hoặc luôn đáng để đổi lấy hiệu năng. Nếu chi phí thời gian có ý nghĩa, đo trên workload đại diện trước khi kết luận.

Ông không tuyên bố có một chuẩn sạch đúng cho mọi người: mỗi người cần hình thành chuẩn có kỷ luật, còn một nhóm nên thống nhất và hỗ trợ cùng một chuẩn. Ông muốn chuẩn ấy thể hiện ngay trong code; tài liệu bên ngoài chỉ cần khi code chưa phản ánh được điều nhóm đã thống nhất. Với Go, điều này giúp review nhất quán mà không biến một sở thích cá nhân—chẳng hạn giới hạn độ dài hàm—thành luật ngôn ngữ.

APP19 mở rộng câu hỏi từ “comment có tốt không” sang một vấn đề thực tế hơn: code có cung cấp đủ thông tin cho người sẽ sửa nó không? Phần dưới giữ nguyên bất đồng của Martin và Ousterhout; cách áp dụng vào tên và tài liệu Go được triển khai ở [bài về tên, hàm và comment](/vi/notes/go/clean-go-naming-functions-and-comments/).

Ousterhout lo rằng câu chữ mạnh ở Chương 4—đặc biệt cách gọi comment là dấu hiệu thất bại—có thể khiến người mới ngại viết comment. Martin đáp rằng chương cũng nói comment đặt đúng chỗ rất hữu ích, đưa ví dụ tốt lẫn xấu, và ông muốn sửa lại quan niệm cũ rằng comment luôn tốt; trải nghiệm Assembly và FORTRAN trong thập niên 1970–1980 giải thích mục tiêu biên soạn ấy. Đây là hai cách nhìn về cách dạy và trải nghiệm nghề nghiệp, không phải bằng chứng thực nghiệm. Hai người vẫn đồng ý comment có thể nói phần code khó diễn đạt: lý do, ý tưởng tổng thể hay tính chất định tính. Họ khác nhau về rủi ro: Ousterhout kể thiếu tài liệu khiến ông phải lần qua code rất lâu, còn Martin nêu những comment sai, đặt nhầm chỗ hoặc thừa từng làm ông phân tâm. Các ước tính của Ousterhout rằng đọc code để tìm thông tin có thể chiếm 50–80% thời gian và comment thiếu gây tốn kém gấp 10–100 lần comment sai là nhận định cá nhân trong cuộc tranh luận, không phải số liệu nghiên cứu.

PrimeGenerator không có comment vì Martin dùng listing đó cho mục đích sư phạm: cho thấy cách chia một phương thức lớn thành lớp và hàm. Ousterhout vẫn cho rằng code dùng thật cần giải thích một số quyết định; hai người cũng bất đồng về mức comment trong listing PrimeGenerator khác ở cuối Chương 4. Cuộc tranh luận không bảo ta chú thích mọi hàm hay xóa hết comment. Với Go, comment nên ghi phần người gọi chưa thể biết từ tên, chữ ký và luồng code, như lý do hoặc ràng buộc; phải đặt cạnh điều nó giải thích và giữ cho đúng. Comment không thể thay cho hành vi hay bảo đảm mà code chưa thực hiện.

### APP19: comment có thể bổ sung điều code chưa nói

Ousterhout lo rằng giọng điệu mạnh trong Chương 4 của *Clean Code*—nhấn nhiều vào mặt có hại và câu chữ dễ nhớ rằng comment là dấu hiệu thất bại—có thể khiến người mới nghĩ viết comment đồng nghĩa với kém năng lực. Ông đối chiếu bốn trang nói về comment tốt với mười lăm trang nói về comment xấu, rồi dẫn *Agile Principles, Patterns, and Practices in C#* như một cách thảo luận mang tính xây dựng hơn. Martin trả lời rằng chương mở đầu bằng việc thừa nhận comment đặt đúng chỗ rất hữu ích, có ví dụ tốt lẫn xấu, và số trang lệch nhau vì cách viết comment tệ nhiều hơn cách viết tốt. Ông không phản đối mọi comment; ông phản đối thói quen xem comment là tốt mặc định, một quan niệm ông gắn với trải nghiệm viết Assembly và FORTRAN trong thập niên 1970–1980. Đây là giải thích về mục tiêu biên soạn chương, không phải dữ liệu cho thấy một cách dạy comment hiệu quả hơn.

Hai bên đồng ý rằng có thông tin quan trọng mà code không thể tự biểu đạt gọn: lý do chọn một thứ tự, ý tưởng tổng thể, hay một tính chất định tính. Ousterhout cho rằng tiếng Anh có thể diễn đạt những điều ấy; Martin xem việc phải dùng ngôn ngữ tự nhiên là hạn chế của ngôn ngữ lập trình, nhưng thừa nhận tiếng Anh thường diễn đạt phần “vì sao” và ý tưởng tổng thể tốt hơn. Họ cũng bất đồng về chi phí: Ousterhout kể rằng mình mất rất nhiều thời gian vì thiếu tài liệu và ước tính phần thời gian đọc code đó có thể lên tới 50–80%; ông ước tính chi phí comment thiếu cao hơn 10–100 lần comment sai. Martin kể mình từng bị comment sai, đặt nhầm chỗ hoặc thừa làm phân tâm. Các con số và so sánh này là trải nghiệm cá nhân trong cuộc tranh luận, không phải nghiên cứu đo thời gian hay quan hệ nhân quả. Điểm thực hành đáng giữ là cả hai dạng lỗi đều có thật: thiếu thông tin làm người đọc phải tự suy luận; comment sai khiến họ tin vào hợp đồng không đúng.

Ví dụ PrimeGenerator không có comment vì Martin dùng nó để minh họa việc tách một phương thức lớn thành lớp và hàm nhỏ, không phải để dạy thuật toán sản xuất. Ousterhout vẫn cho rằng nếu dùng code ấy thật, một số quyết định cần được giải thích; ông cũng đánh giá listing PrimeGenerator khác ở cuối Chương 4 là chưa có đủ comment, dù Martin gọi cách chú thích ở đó phù hợp hơn. Cuộc tranh luận không kết luận rằng cần chú thích mọi helper hay nên cấm comment. Hãy thêm comment khi nó ghi được lý do, ràng buộc hoặc cách dùng mà tên, chữ ký và luồng code chưa cho người đọc biết; giữ nó đúng và cạnh đoạn liên quan. Đừng dùng câu chữ để thay hành vi cần có trong code.

### Tên dài hay tên ngắn kèm comment?

Ở cuối block, Ousterhout phản đối tên như **isLeastRelevantMultipleOfLargerPrimeFactor**: mỗi lời gọi bắt người viết lặp lại phần giải thích, tên chiếm chiều ngang, dễ làm code xuống dòng và khiến mắt phải đọc từng âm tiết. Ông kể sinh viên thường vướng các tên dài như vậy; riêng “least relevant” hay “larger factor” cũng mơ hồ ngay cả khi đã hiểu code. Martin thích tên hàm dạng mảnh câu có thể đọc cùng điều kiện hoặc phép gán; ông đề xuất tên ngắn hơn ở phạm vi rộng và tên dài hơn cho helper private, hẹp và thường chỉ được gọi tại một chỗ. Ousterhout đồng ý rằng tên như **isTooHot** tự nhiên, nhưng xem tên PrimeGenerator nói trên là một giao diện khó hiểu và cho rằng nhu cầu dùng quá nhiều từ có thể báo hiệu helper quá nông. Martin trả lời rằng phạm vi của hàm mới hẹp hơn chứ bản thân hàm không nhất thiết nhỏ hơn; khi phạm vi giảm, chi tiết tình huống tăng, nên tên hoặc comment có thể cần dài hơn. Ông cũng cho rằng việc đọc tên dài có thể quen theo thời gian. Đây là bất đồng về cách đưa chi tiết vào code, không phải quy tắc Go về số từ trong tên. Trong Go, chọn tên ngắn nhất vẫn nói đúng trách nhiệm; nếu tên phải nhồi cả một đoạn giải thích, hãy kiểm tra lại mức trừu tượng và xem một comment ngắn có bổ sung được lý do còn thiếu không.



### Người đọc chưa quen không phải là một lỗi của người đọc

Ousterhout bác cách giải thích rằng tên dài rồi sẽ dễ đọc sau khi luyện tập. Theo ông, nếu người đọc thấy code phức tạp thì đó là phản hồi cần xem xét; không nên mặc định đổ cho người đọc thiếu kinh nghiệm. Martin thừa nhận người viết có thể quá thân thuộc với lời giải nên không nhận ra leastRelevant còn mơ hồ với người chưa hiểu bài toán. Điểm chung hữu ích ở đây là phải thử tên và cấu trúc với góc nhìn của người chưa có sẵn “bản đồ” trong đầu. Sự quen thuộc của tác giả không chứng minh rằng giao diện đã tự giải thích.

### Hợp đồng API có thể vượt khỏi chữ ký

Ousterhout xem comment đầu hàm như một phần của abstraction: người gọi nên biết đủ để dùng hàm mà không cần đọc toàn bộ implementation. Martin đồng ý comment đặt đúng chỗ có thể giúp, nhưng không cho rằng comment luôn là cách duy nhất hay tốt nhất; đôi khi tên và chữ ký đã đủ.

Ví dụ addSongToLibrary(title, authors, durationInSeconds) trông gọn, nhưng Martin hỏi những điều chữ ký chưa trả lời: format của tên tác giả, thứ tự tác giả có ý nghĩa không, trùng tiêu đề thì ghi đè hay giữ nhiều bản, và thư viện lưu trong bộ nhớ hay trên đĩa. Thông tin cuối không cần lặp lại nếu tài liệu lớp hoặc package đã nói rõ. Với API công khai hoặc dành cho nhóm khác, Ousterhout cho rằng hợp đồng bằng comment đặc biệt cần thiết. Martin thường tin rằng nhóm cùng làm sẽ hiểu API nội bộ qua tên method và argument. Ousterhout phản đối việc phải giữ toàn bộ code trong đầu hoặc hỏi lại tác giả: người viết cũng quên code, nên buộc người khác lần lại implementation để suy ra hợp đồng làm tăng tải nhận thức và nguy cơ hiểu sai. Martin nhượng bộ rằng một số interface nội bộ vẫn cần comment, dù ông cho rằng tên và argument thường đủ hơn trong một nhóm đã hiểu hệ thống.

Trong Go, hãy ghi những điều caller có thể quan sát và cần dựa vào: định dạng đầu vào, ý nghĩa thứ tự, cách xử lý trùng, lỗi, side effect hoặc giới hạn sử dụng. Nếu thông tin đã có ở tài liệu package hay một hợp đồng chung, dẫn tới nơi đó thay vì sao chép để rồi các bản mô tả lệch nhau. Comment API giải thích hợp đồng; nó không cần kể lại toàn bộ thân hàm.

### Comment có thể ghi precondition và side effect mà tên chưa nói

Tranh luận quay lại isMultipleOfNthPrimeFactor. Ousterhout đề xuất comment ghi rõ phép kiểm tra dùng primes[n], có thể sửa multiplesOfPrimeFactors[n], candidate phải không nhỏ hơn giá trị đã truyền trước đó, và n phải nằm trong giới hạn danh sách. Martin thấy comment chính xác và giữ lại cảnh báo side effect, nhưng cho rằng câu đầu lặp lại tên hàm và không cần định dạng Javadoc. Ousterhout đồng ý câu đầu có phần thừa, song muốn rút ngắn tên hàm để comment có thể nói chính xác “primes[n]”—điều tên không thể diễn đạt gọn. Martin chấp nhận rằng đôi lúc comment diễn đạt chính xác hơn tên. Hai người không thống nhất nên đặt chi tiết ở đâu; ví dụ cho thấy một chữ ký có thể chưa bộc lộ precondition hay mutation mà caller phải biết.

Ousterhout đọc comment như thông tin cần đối chiếu với code. Comment tốt, theo ông, nói điều bất ngờ nhưng có thể kiểm chứng; comment tệ lặp điều hiển nhiên hoặc sai. Ông không nói niềm tin là nhị phân: mức tin cậy tùy độ thừa, độ chính xác và việc comment có giúp cross-check hay không; ông kể mình từng bị dẫn vào các rabbit hole bởi comment kém. Martin đáp rằng nếu mọi hợp đồng phải được xác minh bằng cách lần đệ quy qua implementation, người đọc tốn công và vẫn khó phân biệt phần nào của code là hợp đồng ổn định, phần nào là chi tiết được phép đổi. Đây là bất đồng về mức kiểm chứng cần thiết, không phải kết luận rằng comment luôn đáng tin hay luôn vô dụng.

### Comment cho lý do mà code không làm lộ ra

Trong lượt xem lại comment, Ousterhout còn hỏi tại sao phải tránh phép chia: ông quen với tối ưu inner loop kiểu cũ nhưng không chắc giả định ấy còn đúng. Ông nhận xét sàng Eratosthenes dễ hiểu và giải thích hơn, đồng thời phỏng đoán thuật toán của Knuth dùng ít bộ nhớ hơn—một đánh đổi đáng quan tâm vào năm 1982. Đây là phỏng đoán lịch sử của Ousterhout, không phải lời xác nhận từ Knuth; nó nhắc rằng cấu trúc tiết kiệm bộ nhớ có thể làm cơ chế khó hiểu hơn. Các bội lẻ nằm giữa đã có ước nguyên tố nhỏ hơn và được đánh dấu khi xử lý prime nhỏ hơn, nên bắt đầu ở p² bỏ được những lần kiểm tra trùng. Martin nói lựa chọn này tạo khác biệt rất lớn trong ví dụ và kéo theo chỉ cần xét prime đến căn bậc hai của candidate. Đây là giải thích cho thuật toán minh họa và bối cảnh lịch sử mà John nêu, không phải lời khuyên rằng code Go ngày nay cần tránh phép chia hoặc tự viết prime generator để tối ưu.

Martin thử biểu diễn ý tưởng bằng sơ đồ ký hiệu ở p.622. Ông giữ rằng hình đúng và có thể giúp người đọc dùng nó để cross-check, nhưng thừa nhận nó không dễ hiểu và đòi hỏi người đọc phải làm việc để giải mã. John thấy ký hiệu khó đọc, muốn giải thích bằng chữ rõ ràng để người đọc không phải đoán các bước quan trọng; theo ông, ngay cả người đang vội cũng nên có khả năng hiểu đúng đường đi cơ bản. Martin đồng ý rằng code sạch nên dễ hiểu nhất có thể, nhưng vẫn bảo vệ sơ đồ như một manh mối cho người sẵn sàng đối chiếu với code. Bất đồng nằm ở mức trợ giúp cần cung cấp, không phải ở mục tiêu làm code dễ hiểu.

### Tóm tắt bất đồng về comment

Trong phần tổng kết p.623–624, John tóm lược rằng ông coi comment có vai trò thiết yếu và có lẽ viết nhiều hơn Martin 5–10 lần; ông cho rằng comment thiếu thường gây mất năng suất hơn comment sai, tiếng Anh có thể truyền đạt điều code không nói, interface cần tài liệu, và comment nói đúng giúp tránh đọc sâu toàn bộ call chain. Martin thường nhìn thấy nhiều comment không hữu ích hơn; ông muốn đưa thông tin vào code nếu có thể, ít cần tài liệu cho interface nội bộ của nhóm, và đối chiếu comment với implementation trước khi tin. Họ cùng cho rằng phần triển khai chỉ cần comment khi logic không hiển nhiên. Martin nói cách nhìn của mỗi người phần lớn phản ánh trải nghiệm khác nhau của họ; đây là cuộc trao đổi giữa hai practitioner, không phải nghiên cứu so sánh tỷ lệ comment hay cách làm tốt nhất cho mọi nhóm.

Trang 624 mở đầu bản viết lại PrimeGenerator mà John đã soạn trước cuộc thảo luận. Ông nói mình sẽ đổi một số comment sau khi trao đổi nhưng giữ nguyên bản cũ để người đọc thấy ví dụ ban đầu; vì vậy, listing tiếp theo không phải kết luận đã được hai tác giả thống nhất. Mã còn tiếp ở R-clean-code-2-0625; block này chưa đủ để đánh giá toàn bộ bản viết lại.

### Bản viết lại: tên và comment đều có thể thất bại với người ngoài cuộc

John Ousterhout trình bày PrimeGenerator2 như một bản viết lại hoàn chỉnh. Ông chủ động giữ một hàm vì cho rằng các đoạn trong đó đã chia thành những bước tự nhiên; sinh viên thường tách thành hai hoặc ba hàm và cách ấy cũng có thể ổn. Ông đếm bản mới có 65 dòng so với 70 dòng của bản cũ. Ông hiếm khi viết dày comment trong thân hàm đến vậy, nhưng cho rằng thuật toán tinh vi cần giải thích; độ dài vài comment cũng là dấu hiệu ông đã khó tìm một lời giải thích gọn. Robert C. Martin (UB) đánh giá bản của John tốt hơn cả bản Knuth lẫn lần refactor của chính mình, nhưng kể rằng tên, cấu trúc và comment vẫn không giúp ông hiểu các bộ phận tạo ra dãy prime. Martin phải tự dựng lại mô hình thuật toán.

### Một từ sai có thể làm comment và code thành hai câu chuyện

Martin chất vấn comment mô tả hàm generate: chữ ký cho biết n đầu vào và kiểu trả về là mảng số nguyên; lời giải thích “n prime đầu tiên theo thứ tự tăng” lặp điều ông xem là hiển nhiên từ tên tốt hơn như generateNPrimeNumbers. Ông không cấm Javadoc, nhưng chỉ viết khi nó thêm thông tin cần thiết. Với Go, quy tắc tài liệu cho API exported vẫn áp dụng; bài học ở đây là đừng biến doc comment thành bản chép lại chữ ký.

Martin phát hiện comment nói mọi entry là bội lẻ trong khi `multiples[0] = 4`; ban đầu ông còn nghĩ có thể từ `odd` bị viết nhầm thành `even`, vì code cộng số chẵn. Khi lần theo phần tử bình phương, ông nhận ra mảng chứa bội lẻ trừ ô đầu gắn với 2. Martin đề nghị rút comment còn “bội của prime tương ứng” hoặc đổi tên thành `primeMultiples`. John đáp rằng cách rút gọn bỏ mất lý do tránh phép chia và invariant giá trị tăng đơn điệu; ông sửa comment để nêu ngoại lệ ô đầu không được dùng cùng các thông tin hữu ích còn lại. Đây là sửa lỗi câu chữ và giải thích lý do, không phải Martin tự sửa implementation.

Martin phản đối comment nói vòng lặp kiểm tra candidate với một “prime factor”: code thật sự so candidate với các bội hiện tại trong `multiples`, chứ không thử phép chia với factor. John giải thích ông muốn nói vai trò logic thay vì nhắc lại từng thao tác. Ông vẫn công nhận comment gây hiểu nhầm là comment kém và viết lại: mỗi lượt xét một prime đã có, loại candidate nếu nó là bội của prime đó. Một comment ở mức trừu tượng vẫn phải khớp chính xác với vai trò của code.

### Vì sao comment về bình phương khó hiểu dù từng câu đều đúng

Martin thắc mắc vì sao vòng trong tránh phép chia và vì sao mảng bắt đầu bội tại `candidate²`; khi tạm đổi thành `candidate`, chương trình vẫn có vẻ chạy nên ông đoán đây là tối ưu. Ông còn suy đoán Knuth chọn thuật toán này để tiết kiệm bộ nhớ—điều quan trọng hơn vào năm 1982—nhưng đó là giả thuyết của Martin, không phải lời giải thích được Knuth xác nhận. Comment của John giải thích các prime nhỏ hơn đã loại những bội xen giữa: với 7, các giá trị 21 và 35 bị loại bởi 3 và 5, nên 49 là bội đầu tiên còn lại. Martin kể rằng phải suy nghĩ, hình dung và đi xe đạp thì mới hiểu trạng thái của mảng.

Cách nhìn của Martin: multiples không tương đương nguyên xi với mảng boolean của sàng Eratosthenes; mỗi vị trí giữ bội kế tiếp cần xét của một prime. Trên bảng, ta có thể xóa các số nhỏ hơn candidate và chỉ đánh dấu bội kế tiếp của từng prime đã có. Vì thế, giá trị ở một vị trí có thể là bội của một số lớn hơn prime mà vị trí ấy đại diện—chẳng hạn vị trí của 2 lần lượt đi qua 2×3 và 2×5. Điểm khó không nằm trong phép nhân riêng lẻ mà ở việc nhìn ra trạng thái giữa các lần lặp. Sơ đồ, comment và tên mảng có thể cung cấp manh mối, nhưng nếu thiếu quan hệ giữa state, prime và candidate thì người đọc vẫn phải tự dựng cơ chế.

John cho rằng phần giải thích không hiển nhiên không nên bị bỏ lại cho người đọc tự khám phá; người viết có trách nhiệm làm tốt nhất có thể để truyền đạt kiến thức. Martin không nói comment chẳng bao giờ giúp: ông tin comment khi code xác nhận được nó, và đôi lúc comment làm việc kiểm tra dễ hơn. Tuy nhiên, hai người thừa nhận ví dụ cụ thể đã khó hiểu với cả người viết và người đọc. Đây là lời kể về một thuật toán và hai trải nghiệm, không phải chứng minh rằng comment dài hay nhiều luôn tốt hơn.

### Hãy sửa comment bằng phản hồi của người đọc

John đề nghị một quy trình hợp tác: hỏi cụ thể từ nào gây hiểu lầm, thông tin nào giúp người đọc cuối cùng hiểu phần bình phương, rồi thử bản sửa với vài người khác. Giữ comment nếu nó không đánh lạc hướng và ít nhất một số độc giả thấy hữu ích. Ông sửa “odd multiple” để nói rõ ngoại lệ phần tử đầu; đồng thời đề nghị đổi “prime factor” thành mô tả đúng vai trò logic của loop. Martin đồng ý rằng code lẫn comment đều nên được người khác review và nhận góp ý.

Đây là điểm thực hành có sức nặng hơn việc tranh luận trừu tượng xem comment nên nhiều hay ít: đặt câu chữ cạnh code, hỏi một người chưa thân thuộc với thuật toán đã hiểu được gì, ghi lại chỗ họ phải đoán, rồi kiểm tra lại comment sau khi chỉnh implementation. Nếu người đọc hiểu nhầm, đừng đáp rằng họ cần quen code hơn; xem cả tên, trạng thái và lời giải thích có đang bỏ sót mắt xích nào không. Một người thấy comment hữu ích chưa chứng minh nó đúng cho mọi nhóm, nhưng phản hồi của người đọc là bằng chứng cần được xem xét.

### Bob tiếp tục bằng một kiểu tổ chức khác

Ở p.632, Martin (UB/Bob) giới thiệu PrimeGenerator3 sau khi đã hiểu bản của John. Ông nói mình mở code trong IDE, viết vài test đơn giản, tách một số hàm, bỏ labeled `continue`, thêm 3 vào danh sách prime để dùng giá trị -1 đánh dấu ô đầu không liên quan. Ông thích cách `generateFirstNPrimes` gợi ra các bộ phận chuyển động, nhưng chưa chắc comment giúp thêm. Đây mới là lời giới thiệu; listing tiếp tục trong R-clean-code-2-0633. Block này không nêu test case hay assertion, nên không đủ căn cứ gọi đây là TDD hoặc kết luận về coverage.

### Tách hàm là quyết định về đường chạy, không phải mục tiêu tự thân

Bản PrimeGenerator3 đầu tiên tách luồng thành năm hàm có tên, nhưng vẫn giữ `primes`, `primeMultiples`, `candidate`, `primesFound` và `lastRelevantMultiple` ở các `static` field của Java class. Martin đặt giá trị -1 ở ô đầu để đánh dấu nó không liên quan; đây là lựa chọn của ví dụ Java, không phải gợi ý đưa state request vào biến package trong Go. Tên hàm khiến luồng tổng thể dễ kể hơn, nhưng cách chia ban đầu có một hệ quả mà chỉ nhìn tên chưa thấy.

Trong bản đầu, `increaseEachPrimeMultipleToOrBeyondCandidate` quét và cập nhật mọi prime multiple đang liên quan. Sau đó `candidateIsNotOneOfThePrimeMultiples` lại quét chúng lần nữa để quyết định candidate có phải hợp số không. Với đa số candidate, vòng kiểm tra có thể dừng ngay ở bội đầu tiên trùng; vòng cập nhật trước đó thì không thể dừng sớm như vậy. John Ousterhout báo cáo bản tách hai loop chậm hơn 3–4 lần so với hai bản trước, vì số lượt lặp tăng 5–10 lần. Đây là phép đo ông thuật lại, không có máy, runtime hay workload kèm theo.

Martin nhận lỗi và gộp việc cập nhật bội với kiểm tra candidate vào `candidateIsPrime`: tăng bội khi còn nhỏ hơn candidate, rồi trả `false` ngay khi gặp bội bằng candidate. Vẫn có các hàm tên theo việc khởi tạo, kiểm tra và đăng ký prime, nhưng đường loại candidate có thể thoát sớm. Martin báo cáo một triệu prime mất 440 ms ở bản mới so với 561 ms ở bản John; John xác nhận cách gộp đã sửa vấn đề và ghi nhận bản này có bốn hàm thay vì tám hàm trong phiên bản `Clean Code` cũ. Các con số là kết quả riêng được hai tác giả báo lại, không đủ điều kiện so sánh benchmark có kiểm soát hay khẳng định một cách chia hàm luôn nhanh hơn.

Bài học không phải “tránh extraction”. John nói bản Martin dễ đọc hơn phiên bản cũ, các interface gọn hơn, còn các hàm bổ sung trong bản đầu không giúp nhiều nhưng cũng không gây hại cho khả năng đọc. Điều ông phản đối là biến số lượng hàm thành đích: thuật toán này tồn tại để tìm prime nhanh, nên phải chú ý cả đến lượng công việc lặp mà abstraction mới tạo ra. Khi refactor code nóng, đọc lại luồng thuật toán và đo workload đại diện; tên rõ không thay thế việc kiểm tra đường chạy.

Bất đồng về comment vẫn tiếp tục. John cho rằng câu “dự đoán composite tiếp theo rồi bỏ qua nó” quá bí hiểm, câu “prime the pump” chỉ là trò đùa, và lời giải thích vì sao bắt đầu tại bình phương vẫn cần được diễn đạt. Martin từng gọi labeled `continue` là tệ; John bảo vệ nó như một lối thoát rõ ràng khỏi vòng lặp lồng nhau, thay cho cờ trạng thái và nhiều tầng kiểm tra. Đây là khác biệt về trải nghiệm đọc và cấu trúc, không phải kết luận rằng comment hay `continue` luôn nên dùng hoặc luôn nên bỏ. Bài [tên và comment trong Go](/vi/notes/go/clean-go-naming-functions-and-comments/) chuyển phần thực hành sang hợp đồng và cách đọc của Go.



### Unit test không đồng nghĩa với việc ủng hộ TDD

Sau cuộc sửa PrimeGenerator, John nói ông rất coi trọng unit test nhưng không ủng hộ TDD. Martin sửa lại định nghĩa TDD mà John từng viết chưa chính xác, rồi mô tả ba luật và vòng Red–Green–Refactor. John nhận lỗi về định nghĩa nhưng vẫn giữ nguyên hoài nghi về các hệ quả thiết kế của nhịp test trước. Phần tranh luận tiếp tục sau block này: hai người đều coi kiểm thử đơn vị là quan trọng, nhưng khác nhau về lợi ích riêng của TDD và mức thiết kế nên có trước khi code. [Bài TDD qua những bước thay đổi nhỏ](/vi/notes/go/tdd-small-cycles-and-service-design/) ghi lại đầy đủ các lập luận và giới hạn nguồn.

### Hoàn tất Strategy và một ví dụ khác về extraction: lớp, state và closure

Các lượt tách tiếp theo hoàn thành ba cách tính `NewReleaseRental`, `ChildrensRental` và `RegularRental`. Mỗi loại tự triển khai giá thuê và điểm khách hàng: phim mới tính `3 × số ngày` và cho 2 điểm khi thuê hơn một ngày (nếu không thì 1); phim thiếu nhi bắt đầu ở 1.5 rồi cộng 1.5 mỗi ngày sau ngày thứ ba, luôn cho 1 điểm; phim thường bắt đầu ở 2 rồi cộng 1.5 mỗi ngày sau ngày thứ hai, cũng cho 1 điểm. Test được cập nhật để truyền implementation tương ứng vào `NewRental`; tác giả nói thay đổi khá nhỏ và chỉ cho xem một test: phim mới thuê ba ngày cho tổng 9.0 và 2 điểm. `Movie` lúc này gần như chỉ còn giữ tên. `RentalStatement` lo định dạng báo cáo; `formatDetail` vẫn ở đó dù không đọc field của statement, vì nó thuộc trách nhiệm trình bày. Hình trước/sau ở trang 274 cho thấy hướng chuyển đổi: ban đầu `Customer` giữ cả tính tiền, điểm và báo cáo; sau cùng `RentalStatement` và `Rental` phối hợp với các kiểu chính sách bên dưới `RentalType`. Trong listing Go ở trang 272, khai báo method của `ChildrensRental` bị ngắt giữa receiver và tên method; quy tắc chèn dấu chấm phẩy của Go ([đặc tả ngôn ngữ](https://go.dev/ref/spec#Semicolons)) khiến đoạn code như in cần sửa trước khi biên dịch.

Martin mô tả một ranh giới kiến trúc ngay dưới `RentalType`, nhưng nói rằng ông không vẽ nó vào sơ đồ; người đọc phải suy ra ranh giới từ việc các chi tiết chính sách nằm dưới luồng cấp cao của `RentalStatement` và `Rental`. Nếu thêm loại thuê mới mà nó đáp ứng cùng hợp đồng, hai phần cấp cao ấy có thể không cần sửa—đó là OCP theo ví dụ này. Điều kiện quan trọng là yêu cầu mới thật sự chỉ là một biến thể của chính sách đã mô hình hóa. Nếu nó đổi hợp đồng, thêm trạng thái hoặc kéo theo quy tắc khác ở nơi khác, interface không tự làm thay đổi ấy khép kín. Sách cũng nói thẳng ví dụ Go ban đầu còn vụng; mục “Future Bob” ghi nhận Robert Laszczak đã góp ý và liên kết một bản cải thiện theo phong cách Go phổ biến hơn, trong khi Martin giữ cách đặt tên dài và tiền tố `get` theo sở thích của mình. Hãy xem đoạn này như quá trình học và chỉnh code, không phải mẫu Go chuẩn.

**Ví dụ công thức bậc hai thử ranh giới khác.** Trang 275 mở một lớp Java mà `QuadraticFormula` chỉ làm namespace cho `solve(a, b, c)`. Nếu `a = 0`, bài toán giảm thành tuyến tính: khi `b = 0`, listing trả danh sách rỗng; nếu không, nó trả nghiệm `−c/b`. Khi `a ≠ 0`, discriminant `b² − 4ac` quyết định trả hai nghiệm thực, một nghiệm kép hay danh sách rỗng khi discriminant âm. Trong bài toán đầy đủ, trường hợp `a = b = 0` còn phụ thuộc `c`: có vô số nghiệm nếu `c = 0`, không có nghiệm nếu `c ≠ 0`; listing gộp cả hai thành `[]`, nên đây là ví dụ đơn giản hóa cho extraction chứ không phải solver đầy đủ. Tác giả giả định bài toán sẽ phức tạp hơn rồi tách các nhánh thành `linearSolution`, `quadraticSolution`, `singleQuadraticSolution`, `twoQuadraticSolutions` và `complexSolution`. Các hàm tách vẫn nhận các tham số cần dùng; `complexSolution` của listing trả danh sách rỗng, không tính nghiệm phức.

Sau đó sách thử đưa `a`, `b`, `c` và discriminant vào các `static` field để helper đọc trực tiếp thay vì truyền tham số. Martin thấy code gọn hơn, nhưng cũng chỉ rõ các field dùng chung có thể bị ghi đè giữa hai phép giải chạy đồng thời. Ông nói có thể đổi sang field và method của instance, rồi tạm bỏ qua rủi ro cho ví dụ. Bài học không phải “đưa biến thành field để helper ngắn hơn”: đó là đổi dữ liệu cục bộ thành state có phạm vi rộng hơn, nên quyền sở hữu, vòng đời và truy cập đồng thời trở thành một phần của thiết kế. Trong Go, giữ `a`, `b`, `c` và discriminant trong lần gọi; truyền giá trị cần thiết cho helper hoặc trả kết quả rõ ràng. Đừng cất dữ liệu riêng của request vào biến package hoặc service dùng chung. Bài [global state và vòng đời](/vi/notes/go/singletons-global-state-and-lifetime/) giải thích sâu hơn khi nào state chia sẻ tạo race hay rò rỉ giữa request.

**Clojure cho thấy state theo lexical scope.** Một hàm `quad` duy nhất dùng `let` để tính discriminant và `cond` để chọn nhánh; Martin thấy phiên bản ngắn ấy đã rõ nên không muốn tách thêm. Khi giả định hàm lớn hơn, ông bắt đầu tạo các hàm cục bộ `linear-solution` và `single-solution` bên trong `let`. Chúng có thể dùng tham số và giá trị của đúng lần gọi nhờ closure, thay vì ghi chúng vào biến static dùng chung. Trang 279 mới mở cách làm này; phần tiếp tục ở R0280. Trong Go, closure cũng có thể giúp giữ một helper sát nơi dùng, nhưng nếu nó sửa dữ liệu đã capture, thoát khỏi lần gọi hoặc được chia sẻ giữa goroutine, ta vẫn phải xét ownership và đồng bộ.

### Closure khép lại ví dụ: tách trước, rồi mới cân nhắc gộp

Trang 280 hoàn tất các hàm cục bộ trong `quad`: `linear-solution`, `single-solution` và `two-solutions` nằm trong cùng `let`, rồi `cond` chọn một hàm theo trường hợp. Chúng không nhận lại `a`, `b`, `c` hay discriminant vì closure giữ được các binding ở đúng lần gọi. Martin nhận xét điều đó làm luồng cuối gọn và tránh kiểu biến `static` dùng chung vừa thử ở Java. Đây là giải thích của ông về ví dụ; trong Go, closure giữ các biến mà nó capture, nhưng an toàn đồng thời còn tùy chúng có thực sự riêng cho lần gọi hay bị chia sẻ và sửa từ nhiều goroutine. Scope hẹp giúp thấy quyền sở hữu; nó không thay thế phân tích aliasing và đồng bộ.

Ở phần kết, câu “Extract Till You Drop” không thành luật số dòng. Martin nói độ dài phù hợp có yếu tố phong cách—ông nêu 20 hay 25 dòng như ví dụ về sở thích—nhưng nhắc rằng việc tách trong Video Store mới làm lộ phần tính tiền không thuộc trách nhiệm của `Customer`. Vì thế, nếu giữ một hàm lớn hơn, vẫn phải tìm xem nó có đang che giấu trách nhiệm khác không. Có thể tách trước để nhận ra nơi code thực sự thuộc về, rồi inline có chọn lọc để giảm bước nhảy sau khi đã hiểu ranh giới. Nhưng inline cũng xóa tên có thể đang diễn đạt một khái niệm hữu ích. Hãy quyết định theo mức độ người đọc hiểu được luồng và quyền sở hữu, không theo số hàm hay số dòng.

## Thiết kế đơn giản theo Kent Beck: gỡ rối để dễ thay đổi

Chương 18 ghi Kent Beck là tác giả của phần trích đã được biên tập, rút gọn từ *Clean Craftsmanship*. Câu hỏi mở đầu là: thiết kế tốt nhất là thiết kế đơn giản nhất vẫn hỗ trợ đủ tính năng cần có và cho phép thay đổi về sau. “Đơn giản” ở đây không có nghĩa là dễ viết hay ít dòng; nó là không bị rối, mà gỡ các mối rối thường khó. Footnote giới thiệu bài nói chuyện “Simplicity Made Easy” của Rich Hickey năm 2012.

Mối rối tốn kém nhất xuất hiện khi chính sách cấp cao dính vào chi tiết cấp thấp: ghép SQL với HTML, framework với giá trị cốt lõi, hoặc format báo cáo với quy tắc nghiệp vụ tính ra con số. Những cặp ấy dễ viết chung một chỗ nhưng khiến đổi giao diện, framework hay lưu trữ có thể buộc ta chạm vào chính sách nghiệp vụ. Thiết kế đơn giản giữ policy cấp cao không biết chi tiết thực thi; thay chi tiết không làm policy đổi theo.

Abstraction giúp đạt sự tách biệt đó bằng cách làm nổi bật phần quan trọng ở một mức và giấu phần không liên quan ở mức ấy. Polymorphism là một phương tiện: policy gọi qua interface; adapter hoặc implementation cấp thấp thực hiện interface đó. Khi interface thuộc phía policy sử dụng nó, dependency trong source code hướng từ chi tiết về abstraction cấp cao. Đây là cách chương giải thích DIP; footnote của sách trỏ sang *Clean Architecture*. Với Go trong repository này, hãy giữ model/DTO là dữ liệu thuần; use case/service sở hữu quy tắc và interface cần dùng; adapter cụ thể ẩn database, HTTP client hoặc framework.

### YAGNI: tính chi phí của hook trước khi thêm

Trong một lớp Extreme Programming năm 1999, người ta ghi “You Aren’t Gonna Need It”. Kent Beck sửa cách hiểu thành câu hỏi: “What if you aren’t going to need it?” Mỗi khi muốn thêm hook để tương lai dễ mở rộng, hãy tính cái giá của việc bỏ hook ấy. Nếu bỏ nó gây bất tiện chấp nhận được, còn giữ nó khiến mọi người phải mang và bảo trì qua nhiều năm trong khi khả năng cần dùng thấp, thường nên chờ tới lúc có yêu cầu thật.

Đây không phải lệnh bỏ qua tương lai. Tác giả nói có lúc hook đáng thêm; hãy cân cả chi phí lẫn lợi ích hai phía. Một bộ test đáng tin và kỹ năng refactor tốt thường làm chi phí thêm tính năng rồi chỉnh thiết kế sau thấp hơn chi phí triển khai, đọc và bảo trì mọi điểm mở rộng có thể cần một ngày nào đó. Quyết định dựa trên xác suất thay đổi và chi phí thay đổi, không dựa vào cảm giác “có thể cần”.

### “Covered by tests”: testability là một dạng decoupling

Kent Beck nêu bốn nguyên tắc thiết kế đơn giản: được test bao phủ, bộc lộ ý định, giảm duplication và giảm kích thước. Martin nhấn mạnh nguyên tắc đầu. Ông bác các mục tiêu 80% hay 90% như mức “đủ tốt” và cho rằng đích hợp lý duy nhất là 100% line và branch coverage. Đồng thời, ông thừa nhận 100% có thể khó đạt hoặc không thực tế trong một số hoàn cảnh; ông gọi đó là mục tiêu tiệm cận: tiếp tục cải thiện độ bao phủ qua các lần check-in. Chuyện các dự án của ông giữ coverage ở mức rất cao 90% trên hàng chục nghìn dòng là trải nghiệm cá nhân, không phải kết quả phổ quát.

Lý do ông xem testability là một vấn đề thiết kế: muốn gọi riêng từng phần code trong test thì phần đó phải tách đủ khỏi phần còn lại để có thể dựng và chạy độc lập. Khi viết isolated tests, ta vừa kiểm tra hành vi vừa kiểm tra mức decoupling; code phải được thiết kế sao cho có thể kiểm tra. Một suite đáng tin và chạy nhanh giúp giảm nỗi sợ thay đổi, nên ta có thể refactor để thiết kế theo kịp yêu cầu mới. Martin gọi đây là nguyên tắc đầu vì ba nguyên tắc còn lại chủ yếu được áp dụng bằng refactor sau khi code tồn tại; nếu thiếu suite kiểm tra đủ rộng, việc refactor ấy trở nên rất khó.

Hãy giữ rõ hai tầng phát biểu. “Martin đề nghị tiến dần về 100% line/branch coverage” là quan điểm của ông; coverage cao tự nó không chứng minh assertion đúng hay mọi hành vi cần thiết đã được kiểm tra. Trong thực tế, hãy dùng coverage để thấy phần nào chưa chạy, rồi xem assertion và kịch bản có kiểm tra đúng contract không. Bài [kiểm tra test bảo vệ hành vi đến đâu](#kiểm-tra-bảo-vệ-hành-vi-đến-đâu) phân tích riêng các giới hạn đó.

### Bộc lộ ý định bằng tên gọi và cấu trúc

Martin đối chiếu listing assembly từ thập niên 1960, nơi comment gần như phải giải thích từng dòng vì code không nói rõ chương trình định làm gì, với ngôn ngữ hiện đại đủ biểu đạt để code có thể đọc như văn xuôi được viết tốt. Ví dụ Java của ông là <code>RentalCalculator</code>: tên kiểu, biến và hàm cho biết nó nhận các lần thuê, cộng phí và điểm người thuê. Người ngoài dự án có thể chưa hiểu mọi quy tắc, nhưng có thể nhận ra ý định và trình tự thuật toán sau một lượt nhìn. Tên hay có ích, nhưng không phải toàn bộ tiêu chí của tính biểu đạt.

Code còn cần phơi bày abstraction nền: mỗi dòng, hàm và module nên nằm ở một mức rõ ràng, trong một partition thể hiện trách nhiệm của nó. Ví dụ payroll có nhiều quy tắc: nhân viên theo giờ nhận lương mỗi thứ Sáu và 1.5 lần cho giờ vượt 40; nhân viên hoa hồng nhận vào thứ Sáu đầu và thứ ba mỗi tháng, gồm lương cơ bản và hoa hồng; nhân viên hưởng lương cố định nhận tiền cuối tháng. Một chuỗi switch/if chứa hết các chi tiết có thể che mất điều hệ thống thực sự phải làm: trả lương cho tất cả nhân viên đúng ngày nhận lương. Luồng cấp cao nên kể việc xác định ngày hiện tại, duyệt nhân viên và xử lý những người đến kỳ; chi tiết lịch, cách tính và nguồn dữ liệu nằm phía sau ranh giới thích hợp.

Đó là ví dụ Java trong sách. Khi chuyển sang Go theo quy ước ở đây, đừng đặt <code>IsPayDay</code> hay <code>CalculatePay</code> chứa business logic lên struct model. Hãy giữ dữ liệu nhân viên thuần; service/use case điều phối kỳ trả lương, policy phù hợp tính từng loại lương, còn clock/repository là dependency cụ thể được gọi qua abstraction mà phía use case sở hữu.

Trang 377 trích cách Kent Beck diễn đạt nguyên tắc thứ hai: hệ thống phải truyền đạt điều ta muốn nói qua cả code lẫn test. Trang 378 hoàn tất ý này: một test tốt, nhất là test cô lập và ít phụ thuộc, là ví dụ chạy được về cách sử dụng phần code nó kiểm tra. Nhìn cùng nhau, code và test cho người đọc biết từng phần làm gì và nên được gọi trong ngữ cảnh nào. Vì vậy test vừa kiểm tra hành vi, vừa giải thích cách dùng abstraction; điều này giúp người khác hiểu, cải thiện và nâng cấp hệ thống.

## Giữ duplication ở nơi nó có ý nghĩa

Martin kể rằng trước khi chương trình có thể gọi lại subroutine, người ta chép các đoạn lệnh vào sổ tay để dùng ở nhiều nơi. Subroutine giảm nhu cầu ấy, dù lời gọi tốn chu kỳ CPU và việc tránh bản sao khi đó giúp tiết kiệm bộ nhớ. Về sau, editor làm thao tác copy/paste quá dễ còn bộ nhớ rẻ hơn; theo lời kể của ông, nhiều hệ thống vì thế tích lũy nhiều đoạn lặp. Đây là cách Martin đặt vấn đề, không phải một phép đo về lượng duplication trong mọi thời kỳ.

Khi hai đoạn diễn đạt cùng một quy tắc và thường phải được sửa cùng nhau, giữ hai bản khiến ta dễ cập nhật thiếu một nơi. Nếu khác biệt chỉ nằm ở ngữ cảnh, có thể tách phần chung thành một hàm và truyền khác biệt qua tham số có tên rõ nghĩa. Ví dụ trong sách là nhiều nơi cùng duyệt một cấu trúc dữ liệu phức tạp: có thể giữ một bộ duyệt và truyền thao tác cần làm bằng lambda, Command, Strategy hoặc Template Method; footnote dẫn *Design Patterns* (GoF, 1995). Trong Go, một callback hay interface nhỏ có thể đủ; chỉ đưa pattern vào khi nó giải quyết một thay đổi lặp lại thật sự.

Không phải đoạn giống nhau nào cũng biểu diễn cùng một ý định. Martin gọi những đoạn gần như giống hệt nhưng sẽ đổi vì các lý do khác nhau là duplication tình cờ: hãy để chúng phát triển riêng để chúng dần khác nhau theo yêu cầu. Footnote của ông nối lập luận này với SRP ở Chương 19. Duplication thật có ý định hội tụ; duplication tình cờ có ý định phân kỳ. Nhận ra ranh giới này cần hiểu người sở hữu quy tắc và lý do đổi, chứ không chỉ so sánh văn bản. Tác giả vì vậy xếp giảm duplication thứ ba, sau test và khả năng diễn đạt; giảm kích thước đứng sau cùng. Refactor để hợp nhất phần lặp thật cần một suite test vững để phát hiện hành vi bị đổi.

### Tìm bản sao của cùng một khái niệm

Langr nhấn mạnh rằng cần loại bỏ các bản triển khai trùng lặp của cùng một khái niệm, chứ không phải cứ thấy hai dòng giống nhau là tạo abstraction. Thay chi tiết cụ thể bằng một hàm hoặc module chung có thể đồng thời làm code gọn, rõ, dễ xác nhận và gắn kết hơn; nhưng nếu hai đoạn chỉ tình cờ có vài dòng giống nhau, ép chúng dùng chung có thể làm hai chính sách độc lập bị buộc phải đổi cùng nhau.

Duplication khiến người đọc phải đọc và tìm qua nhiều code hơn, tăng công viết test, buộc người sửa tìm mọi điểm cần cập nhật và tạo rủi ro bỏ sót một điểm. Khi các bản sao bắt đầu khác nhau, ta còn phải xác định khác biệt là có chủ đích hay là lỗi; một lỗi trong phần chung cũng lan ra mọi nơi dùng nó. Langr kể một hệ thống xếp lịch phòng mổ lặp cùng năm dòng xử lý ngày tháng Java ở hơn 50 nơi, khiến việc chuyển sang thư viện hiện đại trở nên đắt đỏ. Ông cũng ước lượng hệ thống có thể lớn gấp hai hoặc ba lần vì duplication tràn lan; đây là kinh nghiệm và giai thoại của tác giả, không phải phép đo áp dụng cho mọi codebase.

Quy trình ông đề xuất là tìm một cụm chi tiết đang biểu diễn một ý niệm, tách nó thành hàm, xem riêng hàm mới có một trách nhiệm rõ không, rồi chuyển sang module khác nếu việc đó làm tăng cohesion. Khi module mới đã có tên và người đọc nhận ra nó tồn tại, các hành vi liên quan thường dễ được nhận diện để gom đúng chỗ. Trong Go, bắt đầu bằng một hàm riêng có tên miền; chỉ tạo package hoặc interface khi ranh giới ấy thật sự có người sở hữu và giúp các thay đổi liên quan đi cùng nhau.

Nguyên tắc cuối là giảm kích thước: sau khi test chạy, code đã bộc lộ ý định và duplication thật đã được xử lý, hãy xem có thể giảm số module, lớp, hàm hoặc dòng hay không. Beck và Martin đặt thứ tự là test trước, biểu đạt ý định kế tiếp, giảm duplication thứ ba, rồi mới thu gọn kích thước. Nhưng kích thước chỉ được giảm nếu không làm mất khả năng kiểm tra hay tính biểu đạt. Ít dòng hơn tự nó không chứng minh thiết kế đơn giản hơn.

## Thiết kế liên tục: giữ cho lần thay đổi tiếp theo vẫn dễ hiểu

Chương 21, do Jeff Langr viết, xem thiết kế vừa là kế hoạch xây dựng phần mềm, vừa là hình dạng và chức năng mà hệ thống đang có. Điều người dùng cần được chuyển thành hành vi; code và cấu hình là phần hiện thực hóa những quyết định đó. Vì vậy, thiết kế không kết thúc sau một buổi vẽ sơ đồ ở đầu dự án. Mỗi hành vi mới, mỗi lần sửa code đều làm thiết kế hiện tại đổi đi, dù đôi khi chỉ một chút.

Ví dụ bộ thẻ học tiếng Czech bắt đầu bằng mục tiêu “đưa ra ngẫu nhiên các thẻ danh từ”. Nhóm phải quyết định cách lấy từ, đặt câu hỏi, nhận câu trả lời và xử lý câu sai; cùng mục tiêu ấy vẫn có nhiều luồng sản phẩm hợp lý. Có thể lặp lại câu hỏi đến khi người học trả lời đúng, đưa gợi ý sau mỗi lần sai, hoặc đổi câu hỏi trắc nghiệm thành điền từ khi kỹ năng tăng lên. Mỗi cách vẫn phục vụ mục tiêu chung nhưng tạo ra hành vi khác nhau. Còn cách tổ chức module, hàm, biến và biểu thức để tạo ra luồng ấy có nhiều lựa chọn hơn nữa. Tổng hợp các lựa chọn đã làm thành thiết kế hiện tại. Một thay đổi có thể chạy đúng hôm nay nhưng khiến lần sau khó tìm code, khó biết cần sửa ở đâu, dễ làm hỏng hành vi cũ hoặc khó viết test. Mục tiêu không phải đoán trước mọi yêu cầu; đó là tránh làm chi phí thay đổi ngày mai tăng lên một cách không cần thiết.

### Bốn chữ C là các câu hỏi, không phải điểm số

Langr đề xuất bốn lăng kính để xem lại một thay đổi. **Clarity** hỏi ý định của người viết có được nói rõ không. **Conciseness** hỏi ý định ấy có được diễn đạt bằng lượng code tối thiểu hợp lý không. **Confirmability** hỏi từng hành vi có thể được kiểm tra dễ dàng, với test vừa xác nhận vừa ghi lại lựa chọn hành vi hay không. **Cohesion** hỏi các phần trong một module có thực sự liên quan với nhau không. Đây là cách ghi nhớ do tác giả đề xuất, bên cạnh SOLID, code smells, pattern và các nguyên tắc khác.

Langr gọi bộ tiêu chí này là **YADP — Yet Another Design Perspective**, một góc nhìn bổ sung bên cạnh SOLID, code smell và pattern. Bốn tiêu chí hỗ trợ nhau nhưng đôi khi kéo ngược chiều. Tách một phép biến đổi thành hàm có tên có thể thêm vài dòng mà giúp luồng chính dễ đọc; rút gọn quá mạnh lại có thể che mất ý định. Một helper bé xíu cũng chưa chắc có ích nếu người đọc phải nhảy qua nhiều nơi để nối lại luồng. Hãy dùng chúng như câu hỏi để cân nhắc trade-off của thay đổi đang làm, không cộng điểm hay cố tối đa hóa riêng một tiêu chí.

### Biên tập sau khi code đã chạy được

Tác giả xem làm cho code chạy là bước đầu, chưa phải lúc kết thúc. Ta sẽ quay lại để sửa quy tắc, trả lời câu hỏi của đồng đội hoặc thêm hành vi liên quan. Langr phản đối câu “nếu chưa hỏng thì đừng sửa”: code vẫn chạy nhưng đồng đội không thể hiểu nhanh thì đã hỏng theo nghĩa nó cản trở lần thay đổi tiếp theo. Sợ sửa code là một dấu hiệu chất lượng đáng xem lại. Nỗi sợ ấy không có nghĩa phải dọn dẹp mù quáng; test hành vi giúp ta biết thay đổi nhỏ vừa rồi có làm sai điều đang chạy hay không. Nếu đoạn code chỉ hiểu được sau khi lần theo từng chi tiết, mỗi lượt quay lại đều mất thời gian. Langr ví việc này với viết: sau khi ghi ý tưởng xuống, ta biên tập để người khác đọc nhanh hơn.

Ví dụ `retrieveWords` ban đầu trộn nhiều việc: chọn `word` hay `words`, đặt dấu nháy và nối danh sách từ bằng vòng lặp, dựng prompt, gửi prompt, cắt phần JSON khỏi câu trả lời rồi parse. Bản sau đưa các phép biến đổi có ý nghĩa riêng vào `pluralizeIfMany`, `joinQuoted` và `sliceJSONArrayFrom`; `retrieveWords` còn lại luồng chính: dựng prompt, gọi dịch vụ, lấy JSON và parse. Tác giả cho rằng luồng này có thể hiểu nhanh hơn vì tên hàm nói phần chi tiết đang làm gì, còn hàm chính trình bày chính sách ở mức cao. Ông ước lượng khoảng 15 giây để hiểu bản mới so với nửa phút đến vài phút cho bản cũ; đó là minh họa chủ quan của tác giả, không phải phép đo hiệu năng hay nghiên cứu người dùng.

Cách áp dụng trong Go là tách khi một phép biến đổi có tên miền rõ và tên đó giúp người đọc hiểu mục đích; giữ hàm ở cùng module nếu trách nhiệm vẫn thuộc về nhau, chỉ chuyển nơi khi việc đó tăng cohesion và giúp tìm code. Dùng `strings.Join` khi dữ liệu đã là chuỗi; nếu phải biến đổi từng phần tử, `range` cùng một lát kết quả hoặc builder có thể rõ hơn. Đừng dịch nguyên xi `map`/`join` của JavaScript nếu cách Go quen thuộc hơn làm luồng dễ đọc. Hàm ngắn tự nó không phải mục tiêu: quá nhiều hàm không tên nghĩa và bước nhảy cũng làm người đọc mệt.

Langr gợi ý lấy chi tiết triển khai ra khỏi hàm đa nhiệm và đặt tên ngắn, chuyển hàm sang module khác khi việc đó tăng cohesion, dùng khai báo rõ thay cho comment chỉ nhắc lại code, và viết test như tài liệu chạy được cho ý định hành vi. Trong thực tế, tên không thay được comment giải thích lý do, giới hạn hay hợp đồng khó suy ra từ code; điều cần tránh là comment lặp lại điều tên tốt đã nói rồi để nhanh chóng lỗi thời.

Tác giả cũng cảnh báo đừng nhầm một câu lệnh trông quen với câu lệnh đúng. Vòng lặp JavaScript `for (let i = 0; i <= words.length; i++)` có khả năng là lỗi vì chỉ số `words.length` nằm ngoài mảng; điều kiện cần là `<`, không phải `<=`. Trong Go, `range` thường tránh được kiểu sai lệch biên này; nếu cần chỉ số, giữ điều kiện `i < len(words)` và kiểm tra cả lát rỗng lẫn phần tử cuối. Ví dụ pipeline `map(...).join(...)` trong sách mô tả kết quả cần tạo trực tiếp; bản lặp thủ công phải quản lý chỉ số, dấu phân cách và chuỗi tạm. Dùng dạng khai báo khi nó thật sự làm ý định rõ hơn, còn dùng vòng lặp tường minh khi logic biến đổi cần được nhìn thấy. Cả hai đều cần test hành vi, nhất là biên và đầu vào rỗng.

### Giữ pipeline dễ đọc, không tối ưu số token

Một pipeline có nhiều lambda ngắn vẫn có thể khiến mắt phải đọc từng phép biến đổi để hiểu toàn bộ luồng. Langr đổi chúng thành các hàm tên hasTitle, highlyRated, byPrice và categoryAndTitle; phần chính lúc này lần lượt lọc sách có tên, lọc điểm cao, sắp theo giá, chiếu ra dữ liệu cần thiết rồi lấy kết quả đầu mỗi thể loại. Tên rõ nghĩa giúp người đọc lướt qua chi tiết khi chưa cần sửa chúng. Nếu phải mở từng helper mới hiểu nó làm gì, việc tách chưa tạo được clarity. Langr cũng nói một vài helper của pipeline có thể thuộc về module book thay vì ở cạnh caller; hãy chọn package theo cohesion và nơi người đọc kỳ vọng tìm trách nhiệm ấy.

Ở đây tác giả cân nhắc slice(0, 1) như cách giữ kết quả rỗng khi không có sách phù hợp, rồi nói có thể tạo firstOrDefault nếu idiom gây vướng. Có một chi tiết cần đọc chính xác: JavaScript slice(0, 1) trả về một mảng mới chứa tối đa một phần tử, không trả về phần tử đơn lẻ. Nếu chuyển sang hàm trả một cuốn sách hoặc giá trị mặc định, kiểu kết quả và ý nghĩa của trường hợp không có kết quả phải được nêu rõ; đó là một thay đổi hợp đồng chứ không chỉ đổi tên idiom.

Conciseness không có nghĩa là viết ít token nhất. Code siêu ngắn có thể che bước suy luận; ngược lại, dòng lệnh, biến trung gian và comment lặp lại từng phép tính cũng kéo dài đường đọc. Tác giả nêu ngoại lệ cho việc cố ý làm code khó đọc sau phát triển để nén hoặc phục vụ mục đích bảo mật, hay trong thử thách/giải trí như IOCCC; đây là danh sách của ông, không phải khuyến nghị viết Go khó hiểu. Ví dụ generateCard ban đầu đặt cách chọn tính từ, danh từ, số ít/nhiều, cách ngữ pháp, cách tra dạng từ và dựng prompt vào một chuỗi tuần tự. Tên biến khá rõ, nhưng người đọc vẫn phải tự nhóm các dòng thành những hành vi lớn hơn. Bản sau đặt các bước vào generateRandomCardData, selectNoun, selectAdjective và formatCard, nên hàm chính kể được chính sách: chọn dữ liệu, tìm đáp án, định dạng thẻ. Tác giả đề nghị quan sát đồng đội đọc code để tìm chỗ cân bằng giữa clarity và conciseness; đây là phản hồi định tính, không phải quy tắc tối ưu theo số dòng.

Lượt chỉnh tiếp theo nhóm dữ liệu có liên quan thành phrase (tính từ và danh từ được chọn) cùng caseAgreement (số và cách ngữ pháp). Nhờ đó, generateCard truyền ít tham số hơn và không còn một đám biến cục bộ rời rạc. selectAdjective nhận trực tiếp gender vì giới tính của danh từ là dữ liệu nó cần để tra tính từ; truyền cả object noun tạo ra phụ thuộc rộng hơn mức cần thiết. Trong Go, một struct dữ liệu thuần có thể nhóm các giá trị như vậy khi chúng cùng tạo nên một khái niệm; đừng tạo struct chỉ để che một chữ ký hàm dài, và không chuyển business method lên model. Ví dụ sách giả định danh sách tính từ và danh từ không rỗng: randomInt(0) rồi truy cập phần tử đầu không tạo được dữ liệu hợp lệ. Bản Go phải định nghĩa trước trường hợp slice rỗng, chẳng hạn trả lỗi, thay vì để lỗi ẩn trong random selection.

Tác giả cho rằng các câu lệnh riêng ở bản generateCard đã đủ rõ để bỏ comment giải thích chúng. Hãy hiểu đây là quyết định cho listing ấy: comment chỉ lặp lại randomInt hay pluralizeIf không giúp nhiều, nhưng comment về lý do nghiệp vụ, bất biến hoặc giới hạn khó suy ra vẫn có ích. Tương tự, test có thể làm ví dụ chạy được cho hành vi và minh họa input; chúng không phải nơi duy nhất ghi cấu trúc dữ liệu. Trong Go, type khai báo hình dạng dữ liệu, còn test nên kiểm tra hành vi và các trường hợp biên mà contract yêu cầu.

### Dùng idiom để bớt rườm rà mà không che ý định

Ở các trang 450–451, Langr đề nghị viết thẳng biểu thức boolean thay cho một chuỗi `if/else` chỉ để trả `true` hoặc `false`, và bỏ `else` sau một nhánh đã `return`. Ông xem ternary là idiom có thể trở nên quen thuộc sau vài lần đọc, nhưng cũng thừa nhận lựa chọn này có thể phụ thuộc thẩm mỹ. Đây là lời khuyên về ví dụ JavaScript của ông, không phải luật rằng code càng ít dòng càng tốt. Trong Go không có ternary; cấu trúc `if` luôn có ngoặc nhọn và `gofmt` giữ định dạng thống nhất. Có thể viết hàm boolean trực tiếp và dùng early return để tránh `else`, miễn là luồng vẫn dễ hiểu:

```go
func hasTitle(book Book) bool {
    return book.Title != ""
}

func pluralizeIf(word string, plural bool) string {
    if plural {
        return word + "s"
    }
    return word
}
```

`book.Title != ""` chỉ đúng nếu hợp đồng định nghĩa chuỗi rỗng là “không có tiêu đề”; nó không tương đương với JavaScript kiểm tra `null`. Nếu cần phân biệt “không có giá trị” với “có chuỗi rỗng”, kiểu dữ liệu và contract phải biểu diễn được hai trạng thái đó. Tương tự, một idiom không tự nhiên rõ ngay lần đầu: nhóm cần chọn cách viết đủ quen thuộc để người đọc hiểu mà không phải giải mã.

### Test nhanh để thay đổi mà không phải đoán

Langr gọi khả năng xác nhận hành vi là điều kiện cho thiết kế liên tục. Một tập unit test nhỏ, chạy nhanh, có thể báo ngay khi refactor làm hỏng một quyết định đã được ghi lại; nhưng nó không thay thế kiểm thử ở phạm vi lớn hơn. End-to-end, performance, load và contract tests trả lời những câu hỏi khác nhau, thường tốn công hơn và cho feedback chậm hơn. Unit test cũng không đảm bảo đã xét mọi trường hợp: cần chọn hành vi và biên thực sự thuộc contract.

Tác giả kể về một hệ thống C++ hiệu năng cao, nơi việc phát hành biến thể lỗi của hành vi hiện có có thể gây thiệt hại hàng triệu đô la mỗi phút. Vì sợ chạm vào code đang chạy, người phát triển sao chép nguyên các hàm thành viên dài hơn 100 dòng rồi sửa bản sao, thay vì chỉnh bản gốc; kết quả là duplication và chi phí tăng. Đây là một tình huống do tác giả thuật lại để chỉ ra cơ chế mà nỗi sợ thay đổi có thể tạo ra, không phải chứng cứ rằng mọi thiếu test đều dẫn đến cùng mức thiệt hại.

### Chia trách nhiệm để làm test và sửa code dễ hơn

Ví dụ `postCheckoutTotal` ở trang 452–455 nhận request/response, lấy checkout, quyết định giảm giá theo tư cách member và mặt hàng miễn trừ, tính tổng tiền và số tiền tiết kiệm, làm tròn, dựng từng dòng biên lai, rồi gửi response. Một thay đổi nhỏ vào quy tắc có thể đụng đồng thời logic tính tiền, định dạng, trạng thái HTTP và thứ tự side effect; vì vậy khó liệt kê test đầy đủ và khó biết lỗi nằm ở đâu. Tác giả nói việc bao phủ mọi nuance có thể mất vài giờ và vẫn có thể bỏ sót tình huống—đó là ước lượng trong ví dụ này, không phải công thức đo effort.

Bản refactor được giới thiệu như công việc đang tiếp diễn: handler tìm checkout, xử lý trường hợp không có, gọi `createReceipt`, rồi gửi kết quả. Các helper response gom việc đặt status và gửi body; module `receipt.js` chứa các phép định dạng và tính toán được tách tên để test riêng. Langr đề xuất một vài end-to-end tests cho luồng chính, còn các unit nhỏ cho hành vi receipt. Trong Go, có thể giữ handler/use case ở lớp điều phối, đưa quy tắc vào service hoặc policy phù hợp, và giữ model là dữ liệu thuần. Hãy bắt đầu test từ hành vi ở lớp sở hữu contract rồi thêm test nhỏ cho thuật toán phức tạp khó tiếp cận từ trên; không cần tạo test cho từng helper chỉ vì nó đã được tách.

Các listing dùng số thực JavaScript rồi nhân và làm tròn theo hai chữ số; đừng sao chép phép tính tiền đó nguyên trạng sang Go. Hãy chọn biểu diễn tiền và thời điểm làm tròn theo contract nghiệp vụ—chẳng hạn đơn vị tiền nhỏ nhất dạng số nguyên hoặc decimal có chủ đích—rồi kiểm tra các biên như tổng nhiều dòng, chiết khấu, mục miễn trừ và làm tròn. Comment “send total saved instead” ở trang 455 cũng không khớp hoàn toàn với body đang gửi cả `total` lẫn `totalSaved`; hãy xem đây là listing đang được chỉnh, không phải hợp đồng cuối cùng. Ví dụ module receipt tiếp tục sau trang 456 và sẽ được đối chiếu ở block kế tiếp.

### Tách tính toán khỏi việc dựng biên lai

Trang 457 hoàn tất `createReceiptMessages` và `createReceipt`: module `receipt.js` nhận checkout cùng các tổng đã tính, dựng từng dòng hàng, dòng chiết khấu, tổng cộng và tiền tiết kiệm. Sang trang 458, tác giả nói handler `postCheckoutTotal` nay chủ yếu điều phối response; receipt chịu trách nhiệm ghép biên lai và các tổng, còn `checkout-model.js` chứa những phép tính. Đây là cohesion theo trách nhiệm: người sửa cách tính tiền không cần lần theo cách căn lề chuỗi; người đổi định dạng không phải sửa luồng HTTP. Langr cũng nhận ra `round2` và `formatAmount` còn có thể tách thêm để test riêng. Đừng hiểu đó là yêu cầu biến mọi helper thành package; hãy dừng khi ranh giới đã làm thay đổi dễ tìm và code dễ xác nhận hơn.

Listing trang 458 in `Else` viết hoa trong JavaScript; cú pháp đúng phải là `else`. Vì vậy không thể sao chép đoạn này nguyên trạng và coi đó là code chạy được. Đây cũng là ví dụ cho yêu cầu đọc listing như tài liệu cần kiểm chứng, thay vì suy ra nó đúng chỉ vì xuất hiện trong sách.

### Test hành vi rồi mới tinh chỉnh cấu trúc

Các test `calculateTotal` ở trang 459–461 lần lượt xét giỏ rỗng, một món không giảm giá, thành viên mua món không miễn giảm, món được miễn giảm, nhiều món miễn và không miễn giảm. Có một test tên “does not discount item when no member attached”, nhưng fixture của nó đặt `exempt: true`. Vì món ấy vốn không đủ điều kiện nhận discount, kết quả 100 không xác nhận nhánh “không có member thì không giảm giá”. Muốn kiểm tra đúng điều test nói, hãy dùng món `exempt: false` và để `member` vắng mặt; tên test và input phải cùng chỉ về một behavior.

Sau khi có test, listing trích `memberDiscountPct`, `shouldApplyDiscount` và `calculateDiscountedPrice`, rồi cộng riêng phần được giảm và không được giảm. Luồng mới bộc lộ ý định hơn, nhưng `calculateTotal` duyệt/lọc tập mặt hàng hai lần. Chính tác giả nói số dòng trong hàm tăng, còn toàn module giảm vài dòng sau khi áp dụng cách làm tương tự cho các phép tính khác. Đây là ví dụ không thể quyết bằng line count: cân nhắc cohesion, khả năng hiểu, test, số lần duyệt và chi phí thật của collection. Nếu hiệu năng là contract, đo trên workload phù hợp trước khi chọn dạng nhiều pass hay một pass.

Trang 462–463 tiếp tục tranh luận về coverage. Langr phản đối mandate kiểu “ít nhất 75%” hay “80%” vì nhóm có thể tối ưu con số thay vì kiểm tra quyết định có ý nghĩa. Ông lập luận test viết sau thường khó hơn khi code thiếu clarity, cohesion, concision hoặc có dependency chain sâu; test viết cùng behavior có thể đặt tên theo behavior và làm ví dụ cho cách dùng. Tuy nhiên, câu “75% coverage nghĩa là một phần tư hệ thống thiếu unit test” là cách ông diễn giải để nhấn mạnh rủi ro, không phải phép suy ra toán học: line coverage đo dòng code được chạy, không đếm số behavior đã được kiểm tra. Cũng cần giữ nguyên sự khác nhau trong sách: Martin ở Chương 18 xem coverage rất cao như mục tiêu thiết kế, còn Langr ở đây bác bỏ mandate và cho rằng con số không phải đích. Cách áp dụng an toàn là dùng coverage như tín hiệu tìm vùng chưa chạy, còn chất lượng đánh giá bằng test có kiểm tra behavior và biên trong contract hay không.

### Cohesion gom những việc thay đổi vì cùng một lý do

Ở trang 463, Langr mở ví dụ `words.js` cho ứng dụng thẻ học tiếng Czech. Module giữ một kho từ vựng cục bộ và các thao tác đọc, xóa, nạp định nghĩa; `addWord` bỏ qua từ đã có, nếu chưa có thì gọi dịch vụ bên ngoài để lấy định nghĩa rồi lưu lại. `definition` và `allDefinitions` đọc dữ liệu đã lưu. Điểm cần quan sát là module này vừa sở hữu kho định nghĩa vừa điều phối việc tìm từ từ xa; cohesion phụ thuộc câu hỏi hai việc đó có thuộc cùng một khả năng “quản lý từ vựng” và có thay đổi cùng nhau không. Test bắt đầu ở trang 464 được viết tiếp ở pp.465–466: thêm từ mới sẽ gọi dịch vụ và lưu định nghĩa; từ đã có thì không gọi dịch vụ lần nữa; thêm nhiều từ thì cả hai xuất hiện trong kho. Fixture dùng các dạng tiếng Czech của “orange” và “dog”. Đây là những hành vi cụ thể mà test cho thấy, chưa phải bằng chứng cho mọi trường hợp lỗi hoặc mọi tình huống đồng thời.

Khi chuyển ý tưởng sang Go, giữ model định nghĩa là dữ liệu thuần; service/use case xử lý việc lấy từ, và dependency gọi nguồn ngoài được truyền qua ranh giới phù hợp. Nếu kho trong package được nhiều goroutine đọc/ghi, cần đồng bộ hoặc thiết kế ownership rõ; ví dụ JavaScript đơn luồng trong sách không tự giải quyết concurrency của bản Go.



### Chương 11: tỷ giá cho thấy `Portfolio` đang ôm quá nhiều việc

Trong Chương 3, `Portfolio` ra đời để giữ nhiều khoản `Money` và tính tổng. Qua các chương đổi tiền, nó dần phải biết cả bảng tỷ giá, cách dựng khóa như `EUR->USD`, cách nhân tiền và cách báo khi thiếu tỷ giá. Chương 11 xem sự phát triển ấy là thông tin mới về miền nghiệp vụ: việc chuyển đổi không thuộc cùng trách nhiệm với việc gom các khoản tiền. Sách chọn `Bank` làm tên cho thực thể mới; ngoài đời có thể là ngân hàng, sàn đổi tiền hoặc một nguồn báo giá, tùy miền thực tế.

Đây là cách tư duy của domain-driven design: hiểu biết mới về nghiệp vụ có thể làm lộ ra một thực thể hoặc ranh giới còn thiếu, rồi thiết kế được chỉnh để phản ánh hiểu biết ấy. Sách nhắc đến công trình của Eric Evans như tài liệu nền tảng cho cách tiếp cận này. Dấu hiệu cụ thể ở đây là `Portfolio` phải tự ghép `from` và `to` thành khóa tỷ giá ở nhiều nơi. Khi người dùng phải biết chi tiết biểu diễn nội bộ như vậy, abstraction đang để lộ một phần mà nó nên quản lý; chương gọi đây là *leaky abstraction*. Đưa map, cách tạo khóa và phép đổi vào `Bank` làm cho `Portfolio` chỉ cần yêu cầu một phép chuyển đổi.

Trong Hình 11-1, `Portfolio` giữ danh sách `Money`, còn `Bank` giữ các tỷ giá có hướng, đổi một `Money` sang loại đích và báo lỗi nếu cặp đó chưa có. `Bank` cũng là nơi duy nhất tạo khóa từ hai loại tiền, nên `Portfolio` không phải biết chi tiết `EUR->USD`. Việc gom cả dữ liệu tỷ giá lẫn phép đổi vào một ranh giới làm lộ rõ ai chịu trách nhiệm cho chính sách ấy; nó không có nghĩa mọi ứng dụng đều phải đặt tên là `Bank` hay cần một class theo đúng sơ đồ sách.

Mũi tên phụ thuộc trong hình được hiện thực bằng method injection: `Evaluate` nhận `Bank` như một tham số. Dependency injection tách nơi khởi tạo hoặc chọn dependency khỏi nơi sử dụng nó; ngoài method injection, sách còn nêu constructor injection và property injection. Ở ví dụ này caller đưa `Bank` vào đúng lời gọi cần nó, không cần container hay framework DI. Trong Go của repo này, giữ `Money`, `Portfolio` và dữ liệu `ExchangeRate` là struct thuần. Quy tắc cộng và đổi tiền nằm ở service/use case; dependency có thể đi vào qua tham số hàm hoặc một interface nhỏ do caller sở hữu. Chọn cách truyền theo vòng đời và số nơi dùng thật sự, không tạo interface hay framework chỉ để làm ví dụ giống sơ đồ.

#### Test mới cho thấy hợp đồng dependency

Test mới trong sách tạo `Bank`, thêm tỷ giá `EUR->USD = 1.2`, rồi yêu cầu đổi `10 EUR` thành `12 USD`. Lúc đầu, test gọi những tên chưa có như `NewBank`, `AddExchangeRate` và `Convert`; lỗi biên dịch cho thấy bề mặt cần dựng, còn lần chạy sau kiểm tra hành vi. `Convert` trả về `Money` cùng `error`, vì nghiệp vụ là đổi một giá trị tiền thành một giá trị tiền khác và lỗi cần nói rõ phép đổi thất bại; đây là hợp đồng miền, không chỉ là một phép nhân số. Implementation dùng map với khóa có thứ tự `from->to`, giữ nguyên amount nếu hai loại tiền giống nhau, nhân amount với tỷ giá nếu tìm thấy cặp và trả lỗi nếu thiếu. Tỷ giá thuận không tự suy ra tỷ giá ngược: dữ liệu `EUR->USD` không chứng minh `USD->EUR` là nghịch đảo chính xác, nhất là khi có làm tròn hoặc phí.

Một test tiếp theo yêu cầu thiếu `EUR->Kalganid` phải trả lỗi nêu đúng cặp và không trả ra `Money` có thể bị hiểu nhầm là kết quả. Sách đổi kết quả đầu từ `Money` thành `*Money`, nên test chuyển đổi thành công cũ cũng phải dereference pointer. Đây là phản hồi quan trọng về hợp đồng trả về và mọi caller hiện hữu. Trong Go, pointer không phải cách duy nhất: hàm có thể trả `(Money, error)` và quy ước caller chỉ dùng `Money` khi `err == nil`. Giá trị zero `Money{}` có thể là dữ liệu hợp lệ, nên không dùng riêng nó để nhận biết thất bại; cũng không đọc kết quả nếu có lỗi.

#### Interface chứa typed nil không bằng nil

Listing còn cho thấy một lỗi tinh vi khi test helper nhận `interface{}`. Nếu truyền `(*Money)(nil)` vào interface, interface giữ kiểu động `*Money` dù giá trị pointer bên trong là nil:

```go
var converted *Money
var result any = converted

fmt.Println(converted == nil) // true
fmt.Println(result == nil)    // false
```

Vì thế `assertNil(t, any)` không thể chỉ kiểm tra `actual == nil` để nhận ra mọi typed nil. Sách dùng `reflect.ValueOf(actual).IsNil()`; cách tổng quát ấy còn phải bảo đảm kiểu động là loại cho phép `IsNil`, nếu không reflection có thể panic. Với bài test Go thông thường, hãy kiểm tra pointer có kiểu trực tiếp hoặc dùng assertion phù hợp với kiểu kết quả; đừng thêm reflection chỉ để tổng quát hóa một helper nhỏ. Bài [interface trong Go](/vi/notes/go/interfaces/) giải thích đầy đủ cặp kiểu–giá trị của interface; [bài xử lý lỗi](/vi/notes/go/errors/) áp dụng cùng cơ chế cho `error` chứa typed nil.

#### Tách Bank cũng gom nơi tạo khóa và báo lỗi

Phần tiếp theo của chương triển khai ý tưởng Bank bằng JavaScript. `addExchangeRate` tạo khóa có thứ tự từ tiền nguồn và tiền đích; `convert` dùng đúng cặp đó, trả `Money` mới kể cả khi hai loại tiền giống nhau, và ném lỗi mang khóa bị thiếu. Trả object mới tránh sửa object đầu vào ngoài ý muốn—điều đáng chú ý trong ví dụ JavaScript vì object được truyền theo tham chiếu. Khi chuyển sang Go, đừng bê nguyên lời giải thích ngôn ngữ: struct `Money` truyền theo giá trị nếu không dùng pointer, nhưng map, slice và pointer vẫn có thể chia sẻ trạng thái. Hợp đồng nên nói rõ service có sửa dữ liệu đầu vào hay không; phép chuyển đổi trong ví dụ không cần sửa khoản tiền gốc.

Ở listing Go trên p170, `Portfolio.Evaluate` nhận `Bank`, cộng amount của các phép đổi thành công và gom thông điệp lỗi của từng khoản thất bại. Nếu danh sách lỗi rỗng, hàm trả `*Money` cùng `nil`; nếu thiếu một hay nhiều cặp, nó trả pointer nil cùng một lỗi tổng hợp liệt kê chúng. Test trên p172 kiểm tra cả ba tỷ giá còn thiếu và khẳng định không có kết quả tiền. Phần JavaScript sau đó thể hiện cùng ý định: chỉ trả tổng khi không có lỗi, còn nếu thiếu rate thì báo tất cả cặp trong một lần. Nhờ vậy người gọi có thể sửa mọi tỷ giá còn thiếu thay vì phát hiện từng lỗi qua nhiều lượt. Đây là ngữ nghĩa của phép tính thuần trong ví dụ; nếu chuyển cách gom lỗi sang use case có side effect, phải xác định riêng liệu các thao tác trước đó có được giữ lại hay hoàn tác.

Đổi chữ ký từ `evaluate(currency)` sang `evaluate(bank, currency)` cũng buộc mọi caller cung cấp dependency mới. Hình 11-2 cho thấy JavaScript không kiểm tra số đối số: lời gọi cũ có thể gán chuỗi tiền tệ vào tham số `bank`, để tham số `currency` thành `undefined`, rồi chỉ lỗi khi code gọi `bank.convert`. Go cho phản hồi khác: chữ ký hàm có kiểu khiến lời gọi thiếu tham số hoặc truyền sai kiểu không biên dịch. Đó là phản hồi hữu ích khi thay hợp đồng, nhưng vẫn cần cập nhật có chủ đích từng caller và kiểm tra hành vi của chúng; biên dịch thành công không chứng minh phép tính đúng. Phần này tiếp tục bảo vệ cùng một nguyên tắc: thay đổi dependency và cấu trúc cần làm lộ rõ chỗ bị ảnh hưởng, còn test phải xác nhận kết quả mà caller quan sát được.

#### Cùng hợp đồng qua JavaScript và Python, khác cách ngôn ngữ báo lỗi

Ở bài test JavaScript trên p177, callback thường của `assert.throws` làm `this` trỏ tới object gần nhất của callback thay vì test case đang giữ `bank`. Tác giả cho thấy có thể chép `this.bank` vào biến cục bộ, nhưng chọn arrow function vì arrow giữ `this` từ phạm vi bao quanh; test lại xanh và hàm `convert` cũ trong `Portfolio` được xóa. Đây là quy tắc receiver của JavaScript trong ví dụ, không phải cú pháp Go cần mô phỏng.

Phần Python lặp lại hợp đồng theo ngôn ngữ khác. Test đầu tiên gọi Bank chưa tồn tại để đổi `10 EUR` thành `12 USD`; implementation tạo dictionary tỷ giá theo cặp có hướng, trả `Money` mới nếu cùng đơn vị hoặc có rate, và ban đầu ném lỗi chung nếu thiếu cặp. Test mới đòi thông báo nêu `EUR->Kalganid`; sau lần đỏ vì chỉ nhận `Failed`, Bank dùng khóa đã tạo để báo đúng cặp. `Portfolio.evaluate(self, bank, currency)` sau đó ủy quyền từng phép đổi, cộng khoản thành công và gom lỗi. Nếu có thiếu rate thì nó báo tất cả cặp, còn nếu không thì trả tổng. Khi chữ ký đổi nhưng test cũ vẫn gọi `evaluate(currency)`, Python gán đối số theo vị trí: chuỗi tiền tệ đi vào `bank`, còn `currency` bị thiếu. Hình 11-3 minh họa quy tắc gán từ trái sang phải; Go sẽ báo call site thiếu đối số khi biên dịch.

Để không dựng Bank lặp lại trong từng test Python, sách đặt nó trong `setUp()` của test case, nạp EUR → USD = 1.2 và USD → KRW = 1100, rồi cập nhật caller dùng `self.bank`. Sau khi test xanh, implementation `__convert` cũ được bỏ. Lát cắt này cho thấy dependency injection buộc mọi caller khai báo nguồn tỷ giá, còn fixture dùng chung chỉ có ích khi mỗi test nhận state độc lập. Cơ chế `setUp()` của Python không phải lựa chọn tổ chức test trong Go; W060 nêu cách chuyển ý tưởng sang helper tạo fixture Go mới.

#### Chốt Chương 11: còn yêu cầu thay đổi tỷ giá

Ở phần “Where We Are” p183, sách xem việc tách Bank khỏi Portfolio và cải thiện cách xử lý tỷ giá là đã hoàn tất. Checklist vẫn để mở một hành vi: **cho phép thay đổi tỷ giá đã có**. Bank hiện minh họa việc thêm rate và dùng rate khi tính, nhưng cách cập nhật rate là việc kế tiếp, không được xem như đã giải quyết chỉ vì đã tách abstraction. Trang này cũng nêu lệnh commit cục bộ và nhánh `chap11` của repository ví dụ; đó là thông tin về code của tác giả, không phải chỉ dẫn chạy lệnh trên repository này.

Điểm thiết kế ở đây là tách trách nhiệm dựa trên hiểu biết miền mới, rồi giữ test quan sát được chạy qua mỗi lần đổi cấu trúc. Test bảo vệ các hành vi đã nêu—đổi được cặp có rate, giữ nguyên cùng loại tiền, báo thiếu rate và không trả kết quả dùng được khi lỗi—chứ chưa chứng minh mọi tỷ giá, chiều ngược, làm tròn, tràn số hay cập nhật rate đều đúng. W060 theo dõi kỹ hơn nhịp TDD và việc thay đổi chữ ký; đoạn này tập trung vào ranh giới trách nhiệm và chi phí dependency.

### Cohesion fail chỉ ra ranh giới cần tách

Trang 466 tổng kết ví dụ đầu tiên bằng report card: clarity, confirmability và concision đều “pass”, cohesion “fail”. Lý do không nằm ở độ dài hàm: `words.js` vừa quản lý định nghĩa từ, vừa chứa cách lưu định nghĩa bằng object JavaScript. Khi thay object bằng persistence thật, nhóm sẽ phải sửa nhiều thao tác bên trong module. Tác giả liên hệ điều này với SRP: cohesion hỏi các phần trong module có cùng một mục đích không; SRP hỏi một module có một lý do chính để đổi không. Hai ý gần nhau nhưng cohesion mô tả mức độ các phần khớp với nhau, còn SRP nhấn vào lực thay đổi và người chịu trách nhiệm.

Bước refactor trên pp.466–467 chuyển thao tác lưu trữ sang abstraction `Data`: `words.js` gọi `containsKey`, `add`, `get`, `allValues` và `deleteAll`; chi tiết object nằm trong module `database.js`. Nhờ vậy, thay cách lưu từ object sang list hoặc database có thể chỉ cần sửa implementation nếu contract vẫn giữ nguyên. Câu “words module sẽ không bị ảnh hưởng” phụ thuộc vào giả định ấy: nếu persistence mới có lỗi, latency, transaction hoặc yêu cầu consistency khác, interface và cách caller xử lý lỗi có thể phải đổi. Ngoài ra `containsKey` trong listing trả về `data[key]`, tức dựa vào truthiness; điều đó phù hợp với các object definition trong ví dụ, nhưng chưa phải hợp đồng tổng quát để phân biệt key vắng mặt với một giá trị falsy. Interface thật nên biểu diễn rõ phép kiểm tra tồn tại và lỗi của storage.

Trong Go, có thể để use case sở hữu interface tối thiểu như `DefinitionStore`, còn adapter lưu map, file hoặc database hiện thực nó. Model định nghĩa vẫn chỉ là dữ liệu; `AddWord` thuộc service/use case và nhận client tra cứu qua dependency. Nếu nhiều goroutine có thể gọi cùng lúc, map dùng chung cần đồng bộ; hai lời gọi `AddWord` cùng kiểm tra trước khi lookup có thể cùng gọi dịch vụ. Thiết kế cần chọn ownership, khóa hoặc cơ chế chống yêu cầu trùng theo mức bảo đảm thật sự cần. Database và API client còn có thể trả lỗi, nhận context và hủy công việc, nên đừng bê chữ ký đồng bộ đơn giản trong ví dụ sang production mà không nêu các hợp đồng đó.

### Thiết kế tiếp tục từ kế hoạch đến lúc giao hàng

Mục “When Else Do We Design?” bắt đầu ở trang 467; mục lục 0086 vì thế trỏ đúng trang này. Langr trả lời rằng ngoài lúc viết code, ta còn thiết kế khi định hình sản phẩm, ước lượng, chuẩn bị công việc và chia nhỏ hành vi.

Ở bước đầu, nhóm xác định năng lực mới cho người dùng, xem các sơ đồ tóm tắt thiết kế hiện tại và phác thảo những gì có thể cần thay đổi. Ước lượng vài tuần hoặc vài tháng phụ thuộc cả độ lớn feature lẫn mức độ thiết kế hiện tại cản trở nó. Nếu estimate cho thấy chi phí cao, nhóm có thể giảm phạm vi rồi cập nhật thiết kế và estimate; khi chuẩn bị thực hiện, các việc lớn lại được chia thành lát mỏng có thể giao trong vài giờ hoặc vài ngày. Đây là estimate để ra quyết định và lập kế hoạch, không phải cam kết chính xác của kiến trúc.

Khi sẵn sàng bắt tay vào việc, hãy hỏi thêm về chi tiết sản phẩm và kiểm tra lại giả định trong code hiện tại. Người dùng có thể xem một “bell or whistle” là nhỏ nhưng nó có thể khó ghép vào thiết kế; hệ thống cũng có thể đã đổi từ lúc estimate. Ví dụ thêm trạng từ vào Czecher được chia trước thành thêm một trạng từ, tải hàng loạt CSV và tạo thẻ mẫu; sau đó lát đầu lại chia thành prompt, persistence và sửa logic dựng thẻ. Việc chia như vậy đồng thời kiểm tra xem các lát có khớp với ranh giới thiết kế hiện hữu không.

Trong lúc làm, mỗi test mô tả một behavior và ví dụ cách client dùng hệ thống; ta viết code để hiện thực behavior, chạy test, sửa code hoặc thiết kế cho đến khi test qua, rồi biên tập cho clarity, concision và cohesion trước khi chuyển sang behavior kế tiếp. Langr mô tả việc giao hàng sau khi mọi behavior đã có test và toàn bộ test pass. Đây là quy trình thiết kế liên tục mà chương đề xuất; test vẫn cần đúng contract, còn kiểm thử bảo mật, tích hợp hay vận hành có thể cần bổ sung ngoài ví dụ unit-test này. Chương kết ở p.469 với ý “design is omnipresent”; Chương 22 bắt đầu riêng ở p.470.

## Dùng tiêu chí thiết kế như lăng kính, không như công thức

Chương 18 của *Clean Code* dùng test, khả năng bộc lộ ý định, duplication và kích thước như bốn nguyên tắc của thiết kế đơn giản. Chương 21 bổ sung rõ ràng, ngắn gọn, dễ xác nhận và gắn kết để giúp ta xem xét code trong lúc thay đổi. Hai góc nhìn bổ sung cho nhau: test và duplication giúp đánh giá cách thiết kế hoạt động và đổi ra sao; bốn chữ C giúp nhìn cụ thể hơn vào khả năng hiểu, xác nhận và nhóm trách nhiệm. Không bộ tiêu chí nào thay thế hiểu biết về yêu cầu và nguyên tắc kiến trúc.


Ở cuối chương, Martin không khẳng định bốn tiêu chí ấy bảo đảm chương trình sẽ thỏa OCP hay SRP; ông nói mình không chắc. Điều ông khẳng định là hiểu và học các nguyên tắc thiết kế như SOLID giúp tạo ra thiết kế được phân chia tốt và đơn giản hơn. Vì vậy, bốn tiêu chí là một bộ hướng dẫn thực hành, không phải phép chứng minh thay cho việc hiểu các nguyên tắc kiến trúc.

Đầu ví dụ phòng hội nghị ở Chương 3, `Statement.rent` xử lý nhiều quyết định ngay trong một hàm. Tác giả kể các yêu cầu xuất hiện dần: từ một phòng nhỏ sang nhiều loại phòng, thêm máy chiếu, cà phê không chịu thuế, giảm giá thuê đủ tuần, rồi bánh quy miễn phí theo điều kiện. Mỗi lần thêm quy tắc, hàm phải biết thêm về đơn giá, điều kiện ưu đãi, thuế và món quà. Ở lượt dọn đầu tiên, ông tách việc lấy đơn giá, tính giá và thuế thành các hàm có tên; đường `rent` vì thế kể được thứ tự các bước thay vì tự chứa mọi công thức. Trang 69 nói cấu trúc thêm vào là tên gọi và chỗ đặt trách nhiệm, không phải thêm lệnh thực thi cho luồng đó; nó tạo chỗ cho quy tắc dự kiến phát triển. Đây là ví dụ Java về một lần tách có chủ đích, không phải chỉ dẫn tạo package hay interface cho từng hàm Go. Cách nhóm trách nhiệm theo người sở hữu thay đổi được triển khai ở [bài về cohesion và package](/vi/notes/go/packages-cohesion-and-dependencies/). Cuối trang 69, Martin bắt đầu một thử nghiệm khác với Grok 3 và nói lời giải ban đầu gần giống bản của ông; phần so sánh tiếp tục ngoài block này.

Ở trang 94, Martin nói bộ test thuê phòng đã được viết trước refactor và vẫn chạy qua từng bước. Một số đổi cấu trúc production buộc test phải chỉnh, nhưng ông giảm phần chỉnh bằng cách giữ chi tiết test tách khỏi chi tiết production. Đây là ví dụ cho việc dùng test như feedback trong refactor mà không khóa test quá sâu vào cách dựng implementation. Test xanh chỉ xác nhận các assertion hiện có vẫn qua; nó không chứng minh bộ test đầy đủ hay thay thế việc đối chiếu hành vi với yêu cầu.

Heuristic YAGNI nhắc ta không thêm abstraction cho yêu cầu tương lai chưa có bằng chứng. Ngược lại, nếu thay đổi hiện tại đã lặp lại một quyết định ở nhiều nơi, abstraction nhỏ có thể giảm rủi ro thật. Một pattern cũng là giải pháp từng được dùng cho một vấn đề trong bối cảnh và tập lực cụ thể; nó không phải luật cần áp vào mọi handler. Trước khi đưa Strategy, Factory hay pattern khác vào, hãy chỉ ra thay đổi lặp lại mà nó làm dễ hơn và chi phí mới mà nó mang tới. Nếu một nhánh `switch` rõ ràng hơn, cứ giữ nó.

### Dùng catalog để kiểm tra độ phù hợp của pattern

“Giải pháp cho một vấn đề trong một bối cảnh” là cách nhớ nhanh, nhưng ba từ đó chưa đủ để nhận diện một pattern. Bối cảnh phải là tình huống có khả năng lặp lại; vấn đề gồm mục tiêu và các ràng buộc; giải pháp phải là một cách thiết kế có thể áp dụng lại để cân bằng chúng. Chương minh họa bằng việc khóa chìa khóa trong xe: mục tiêu là đi làm đúng giờ, còn thời gian, khoảng cách và chi phí là các ràng buộc. Đập kính có thể giải quyết một lần, nhưng vừa khó áp dụng lặp lại vừa có thể khiến chi phí vượt xa mục tiêu. Một câu chuyện có đủ “bối cảnh–vấn đề–giải pháp” chưa tự động trở thành pattern thiết kế.

Người viết pattern thường gọi các mục tiêu và ràng buộc đang kéo thiết kế theo những hướng khác nhau là **forces**. Pattern hữu ích khi nó cân bằng được các lực ấy; nó không xóa bỏ chúng. Khi đọc catalog, hãy dùng từng phần để kiểm tra giả thuyết thay vì chọn pattern theo tên nghe quen:

| Phần trong mô tả pattern | Câu hỏi khi cân nhắc áp dụng |
| --- | --- |
| Tên và phân loại | Nhóm phát triển đang nói về cùng một cách giải quyết nào? Pattern liên quan nằm ở đâu? |
| Intent, motivation và applicability | Pattern giải quyết mục tiêu gì, trong tình huống nào, và nó có khớp với vấn đề lặp lại của mình không? |
| Structure, participants và collaborations | Những vai trò nào cùng tham gia, phụ thuộc ra sao, và quyết định nào được tách ra? |
| Consequences | Ta nhận được lợi ích gì và phải trả thêm chi phí, ràng buộc hay độ phức tạp nào? |
| Implementation, sample code, known uses và related patterns | Cách cài đặt có bẫy gì, hệ thống nào đã dùng, và lựa chọn gần nhất khác nhau ở đâu? |

Catalog GoF tập hợp 23 pattern hướng đối tượng nền tảng; ngoài ra còn có catalog cho các miền như hệ thống doanh nghiệp, tính toán phân tán và hệ thống nghiệp vụ. Catalog là bản đồ để tìm hiểu và so sánh, không phải bộ chọn tự động. Hãy hiểu trước quan hệ giữa các pattern, rồi với nhu cầu cụ thể hãy đọc intent, motivation và applicability; kiểm tra consequences để thấy mặt trái; xem cấu trúc và vai trò trước khi cân nhắc chi tiết cài đặt; cuối cùng đối chiếu known uses và related patterns. Đi từ “vì sao dùng” tới “cài thế nào” giúp tránh chọn pattern chỉ vì sơ đồ hoặc đoạn code trông quen.

Catalog cũng gợi ý cách ghi lại kinh nghiệm của chính nhóm. Pattern được nhận ra từ trải nghiệm, không phải một abstraction tùy ý được nghĩ ra trước khi gặp vấn đề. Trước khi đề xuất tên mới, hãy học các catalog hiện có vì nhiều cách giải tưởng mới thực ra là biến thể của pattern quen thuộc. Khi một giải pháp cho vấn đề lặp lại có đủ bằng chứng, mô tả nó bằng tên, ý định, động lực, bối cảnh áp dụng, vai trò, cách phối hợp, hệ quả, hướng triển khai, ví dụ sử dụng và các pattern liên quan. Để người khác thử, nhận phản hồi và chỉnh mô tả cho đến khi họ có thể hiểu, áp dụng và nhận ra giới hạn của nó.

Chương gọi **Rule of Three** là điều kiện nên nhớ: một giải pháp cần được dùng thành công trong ba tình huống thực tế trước khi được xem là pattern. Hãy đọc đây như bộ lọc giúp tránh đặt tên cho một trường hợp đơn lẻ, không phải phép chứng minh toán học hay luật phổ quát cho mọi miền. Một pattern có phạm vi hẹp có thể vẫn hữu ích trong miền chuyên biệt; điều cần kiểm tra là nó có thật sự lặp lại và mô tả đủ rõ để người khác dùng hay không.

Các catalog thường dùng ba nhóm theo mục đích: **Creational** xoay quanh việc tạo object và tách client khỏi class cụ thể; **Behavioral** tập trung cách object tương tác và chia trách nhiệm; **Structural** nói về ghép class/object thành cấu trúc lớn hơn. Đây là bản đồ để thu hẹp tìm kiếm, không phải ba ngăn kín: một pattern có thể trông phù hợp với hơn một nhóm, và catalog khác có thể thêm nhóm con. Còn một trục khác là class pattern, dựa vào quan hệ kế thừa được xác định lúc biên dịch, và object pattern, chủ yếu ghép object lúc chạy để linh hoạt hơn. [Bài OOP](/vi/notes/fundamentals/oop/) ghi lại hai cách phân loại và ví dụ GoF; khi chọn pattern, hãy xem mục đích và cơ chế cụ thể thay vì áp nhãn như một quy tắc cứng.

Khi chuyển pattern hướng đối tượng sang Go, hãy giữ lại vấn đề, forces và trách nhiệm, rồi biểu diễn chúng bằng hàm, kiểu dữ liệu và interface đúng nơi cần. Đừng tạo một class GoF cho mỗi struct hoặc thêm interface chỉ để khớp sơ đồ. Nếu cách làm của nhóm là một biến thể, hãy ghi rõ khác biệt so với mô tả quen thuộc để người đọc không suy ra các bảo đảm vốn không có. Sau đó so sánh với phương án đơn giản hơn: nếu pattern không làm thay đổi lặp lại dễ hiểu hơn hoặc không tạo được ngôn ngữ chung có ích, đừng giữ nó chỉ vì catalog có tên cho nó.


### Để pattern xuất hiện từ nhu cầu thật

Bắt đầu từ mục tiêu và cách giải quyết đơn giản nhất. Đúng như lời nhắc ở trang 625, pattern là kinh nghiệm tích lũy cho vấn đề lặp lại, không phải khuôn bắt buộc: hãy mở rộng khi thực tế cần, tránh tính tổng quát giả định, ưu tiên đơn giản và tùy biến pattern theo bài toán. Một `switch` rõ ràng có thể là cách tốt nhất khi chỉ có vài nhánh ổn định. Nếu yêu cầu thực tế khiến nhiều nơi phải cùng đổi một chính sách, hoặc lúc refactor ta thấy các nhánh phụ thuộc trạng thái đang lặp lại và dễ lệch nhau, đó là tín hiệu để mở catalog và kiểm tra Strategy, State hay Factory. Tín hiệu vẫn chưa phải kết luận: phải đối chiếu context, constraints, applicability và consequences.

Pattern cũng có thể xuất hiện trong lúc refactor, khi ta thay đổi cấu trúc nhưng giữ nguyên hành vi. Một bộ `if` đang xử lý các chuyển trạng thái có thể gợi ý State; nhiều lớp phụ thuộc nhau để tạo một sản phẩm có thể gợi ý Factory. Nhưng nếu thay đổi mới chỉ nằm trong roadmap giả định, hãy chờ tới khi nhu cầu đủ thật. Nếu pattern hiện tại tạo thêm lớp, object, tầng gọi hoặc chi phí mà bài toán không cần, ta có thể gỡ nó và giữ lại giải pháp đơn giản hơn. Tăng số class để “đúng pattern” không tự làm thiết kế tốt hơn.

Chương dùng ba hình ảnh để nhắc về cách học pattern: người mới có thể áp dụng nhiều để luyện nhận diện; người đã biết thêm pattern đôi khi nhìn thấy chúng ở mọi nơi và cố ép bài toán vào khuôn; người có kinh nghiệm hơn bắt đầu từ nguyên tắc, chọn lời giải đơn giản rồi nhận ra pattern khi nó thực sự phù hợp. Đây là ẩn dụ dạy cách suy nghĩ, không phải các giai đoạn nghề nghiệp bắt buộc. Điểm cần giữ là đừng để việc biết tên pattern thay thế cho việc hiểu bài toán.

**Tự kiểm tra:** nhóm đang xây endpoint đơn giản có hai trạng thái và một `switch` ngắn. Lộ trình sản phẩm nói rằng có thể sẽ thêm nhiều trạng thái vào năm sau. Có nên dựng State pattern ngay hôm nay?

**Chưa.** Khả năng trong tương lai chưa cho biết transitions sẽ ra sao hay abstraction nào sẽ giúp ích. Hãy giữ `switch` nếu nó diễn tả đúng quy tắc hiện tại. Khi thay đổi thật làm nhiều nơi phải cập nhật hoặc các trạng thái có hành vi/chuyển tiếp riêng, hãy quay lại catalog, so sánh chi phí và refactor sao cho kết quả hiện có không đổi.

### Dùng pattern như ngôn ngữ chung của nhóm

Tên pattern giúp nhóm nói về một cách tổ chức thiết kế mà không phải kể lại toàn bộ cấu trúc mỗi lần. Giá trị ấy không đến từ việc rải tên pattern vào mọi cuộc họp; người nghe vẫn cần biết vấn đề và lý do lựa chọn. Khi một pattern thật sự giúp giải thích thiết kế, ta có thể dùng nó trong buổi review, trao đổi giữa developer, tài liệu kiến trúc, tên gọi/comment trong code hoặc cộng đồng kỹ thuật. Năm nơi này là cách mở rộng vốn từ chung để người khác hiểu ý định, so sánh phương án và tiếp tục trao đổi.

Một class tên `Observer` chưa đủ để chứng minh code có đúng hợp đồng Observer; cũng vậy, comment gọi một struct là `Factory` không thay thế cách nó hoạt động. Hãy dùng tên pattern để mở đầu cuộc giải thích, rồi nói cụ thể context, participants, collaboration và trade-off của phiên bản đang dùng. Nhờ vậy nhóm nhận được lợi ích của vốn từ chung mà không nhầm tên gọi với bảo đảm kỹ thuật.


### Pattern có nhiều “habitat” ngoài catalog GoF

GoF là một catalog quan trọng, không phải toàn bộ thế giới pattern. Chương nhắc rằng tư duy pattern bắt đầu trong kiến trúc công trình: Christopher Alexander tìm các cách giải lặp lại cho nhà ở, thị trấn và thành phố; công trình ấy truyền cảm hứng cho việc nhận diện những cách giải tương tự trong phần mềm. GoF—Erich Gamma, Richard Helm, Ralph Johnson và John Vlissides—đưa một catalog nền tảng vào phần mềm hướng đối tượng; chương không nói họ phát minh mọi pattern. Sách còn nhắc Ward Cunningham, Kent Beck, Jim Coplien, Grady Booch, Bruce Anderson, Richard Gabriel, Doug Lea, Peter Coad và Doug Schmidt là những người tiếp tục đóng góp cho cộng đồng. Chú thích ở trang này cũng tưởng niệm John Vlissides, qua đời năm 2005.

Trong “Pattern Zoo”, sách gom các pattern theo miền và quy mô khác nhau. Những nhóm này trả lời “pattern áp dụng ở habitat nào?”, khác với Creational/Behavioral/Structural vốn phân nhóm theo mục đích của một pattern:

| Habitat | Vấn đề thường gặp | Ví dụ hoặc bối cảnh trong chương |
| --- | --- | --- |
| Kiến trúc công trình | Tổ chức cấu trúc nhà ở, công trình và thành phố. | Đây là điểm khởi đầu của tư duy pattern trước khi sang phần mềm. |
| Kiến trúc ứng dụng | Tổ chức kiến trúc cấp hệ thống. | Hệ thống nhiều tầng; chương gọi MVC là application pattern. |
| Miền chuyên biệt | Vấn đề phụ thuộc vào một loại hệ thống cụ thể. | Hệ thống đồng thời, real-time và enterprise computing. |
| Quy trình nghiệp vụ | Cách doanh nghiệp, khách hàng và dữ liệu tương tác để đưa ra quyết định. | Quy trình liên tổ chức và trao đổi quyết định. |
| Tổ chức | Cấu trúc và thực hành trong nhóm người làm phần mềm. | Nhóm phát triển hoặc nhóm hỗ trợ khách hàng. |
| Giao diện người dùng | Cách thiết kế chương trình có tương tác. | Trò chơi, builder và nhà sản xuất giao diện đồ họa. |

Đừng hiểu các habitat là một cây phân cấp hoàn chỉnh hay các ngăn loại trừ nhau. Một pattern có thể giải quyết vấn đề ở nhiều tầng; điểm quan trọng là mô tả đúng context, forces và quy mô nó nhắm tới. Chương giới thiệu hai tác phẩm của Christopher Alexander—*The Timeless Way of Building* và *A Pattern Language*—rồi tách riêng *Design Patterns* (1995) của GoF, cuốn sách trình bày catalog nền tảng mà *Head First Design Patterns* dựa vào. Trang 627 gợi ý Portland Patterns Repository, wiki về pattern do Ward Cunningham vận hành; Hillside Group, nơi tập hợp tài liệu, sách, mailing list và công cụ; cùng O’Reilly Online Learning với sách, khóa học và lớp học trực tiếp. Trang này cũng nêu hội thảo PLoP, OOPSLA (ấn bản cho biết khi đó đã thuộc SPLASH), và các nguồn tìm kiếm/trao đổi như Google, Stack Overflow, Quora. Đây là ảnh chụp tài nguyên theo thời điểm xuất bản, không bảo đảm mọi trang hay sự kiện còn hoạt động; hãy kiểm tra tình trạng và chất lượng hiện tại trước khi dựa vào chúng.

Bài ghép tên pattern ở trang 612 có đáp án đầy đủ ở trang 634. Bảng đối chiếu và các mô tả ngắn nằm trong [bài OOP](/vi/notes/fundamentals/oop/); các bài pattern riêng giải thích cơ chế và giới hạn sâu hơn.

### Ghi anti-pattern để người khác tránh lặp lại

Một **anti-pattern** ghi lại cách giải quyết trông hấp dẫn lúc đầu nhưng thường dẫn tới kết quả tệ khi áp dụng. Việc mô tả nó có ích vì một lựa chọn sai có thể lặp lại ở nhiều nhóm; viết ra nguyên nhân giúp người sau nhận ra cám dỗ đó trước khi đầu tư. Một mô tả tốt giải thích vì sao cách làm hấp dẫn, vì sao nó gây hại về lâu dài và có thể thay bằng hướng nào. Catalog anti-pattern cũng có thể được phân theo phát triển phần mềm, hướng đối tượng, tổ chức hoặc miền chuyên biệt.

**Golden Hammer** (“cái búa vàng”) minh họa cách một công cụ quen thuộc lấn át câu hỏi về độ phù hợp. Nhóm phải chọn công nghệ cho hệ thống mới; họ tin một công nghệ nên chi phối toàn bộ kiến trúc, trong khi nhóm chỉ biết rõ công nghệ hiện tại. Công nghệ lạ có vẻ rủi ro, còn cách cũ dễ lên kế hoạch và ước tính. Lời giải hấp dẫn là dùng công cụ quen thuộc cho mọi bài toán, kể cả chỗ nó không hợp. Theo ví dụ trong sách, một hướng sửa là giúp đội ngũ tiếp xúc với lựa chọn khác qua đào tạo, đọc sách và nhóm học tập trước khi so sánh với nhu cầu thật. Sách nêu các công ty tiếp tục tự duy trì hệ thống cache nội bộ dù đã có lựa chọn mã nguồn mở như một ví dụ được quan sát; đây là ví dụ của ấn bản, không phải kết luận về mọi hệ thống cache.

| Phần mô tả | Điều cần viết rõ |
| --- | --- |
| Name | Tên ngắn để nhóm nhận diện và cùng nói về anti-pattern này. |
| Problem và context | Nhóm đang cần giải quyết việc gì, trong tình huống nào? |
| Forces | Điều gì làm lựa chọn sai có vẻ an toàn hoặc tiện lợi? |
| Supposed solution | Cách làm hấp dẫn nhưng tạo ra vấn đề nào? |
| Refactored solution | Nhóm có thể đổi kiến thức, quyết định hoặc cấu trúc ra sao? |
| Examples | Cách làm đã được quan sát ở đâu, với giới hạn nào? |

**Tự kiểm tra:** đội ngũ chọn một nền tảng vì ai cũng đã dùng nó, rồi muốn áp vào mọi dịch vụ mới. Chỉ riêng việc nền tảng đó quen thuộc có chứng minh đây là lựa chọn phù hợp không?

**Không.** Sự quen thuộc giải thích vì sao Golden Hammer hấp dẫn, nhưng không chứng minh nó khớp với workload. Hãy nêu forces, kiểm tra nhu cầu và lựa chọn khác, rồi đánh giá hậu quả dài hạn trước khi chuẩn hóa công nghệ.

Trang cuối của phần toolbox gom lại các nguyên tắc vừa học: để pattern xuất hiện theo nhu cầu; tùy biến pattern thay vì xem mô tả là bất biến; chọn lời giải đơn giản nhất đáp ứng yêu cầu; học catalog và dùng phân loại khi nó giúp; kiên nhẫn khi ghi lại pattern mới; nhớ rằng nhiều pattern là biến thể của kinh nghiệm trước; và xây vocabulary chung để chia sẻ thiết kế. Trang này còn nhắc tới các thẻ pattern và phần Appendix như điểm bắt đầu để tiếp tục học, chứ không phải danh sách đóng của mọi giải pháp. Sách cũng nhắc jargon trong cộng đồng pattern có thể lạ, nhưng không nên vì thế mà ngại tham gia: đọc đến đây, ta đã biết phần lớn vốn từ ấy.

### Độ dài hàm: đo lượng hiểu biết cần giữ, không đếm dòng

Trong phần mở đầu cuộc tranh luận ở APP19, Ousterhout đồng ý rằng chia code thành đơn vị nhỏ có thể giảm lượng thông tin người đọc phải giữ trong đầu. Một hàm “sâu” che được nhiều chi tiết sau một giao diện đơn giản: người gọi dùng được hành vi mà không cần đọc toàn bộ cách cài đặt. Nhưng chia nhỏ mãi sẽ làm mỗi lời gọi che đi ít hành vi hơn, trong khi người đọc phải lần qua nhiều tên và giao diện nông. Tệ hơn, hai hàm có thể bị rối với nhau đến mức muốn hiểu bên trong hàm này phải đọc tiếp phần cài đặt của hàm kia. Việc phải qua lại giữa hai nơi là dấu hiệu cần xem lại ranh giới; đôi khi gộp chúng sẽ giúp thấy trọn một hành vi hơn. “Sâu” ở đây nói về lượng phức tạp được giấu sau giao diện, không phải lời khen cho hàm dài.

Martin vẫn chủ trương viết hàm ngắn, nhưng phản bác rằng lời khuyên hai đến bốn dòng là một hạn mức bắt buộc. Ông giải thích con số đó xuất phát từ applet Sparkle viết cùng Kent Beck năm 1999 trong một bài tập học TDD: đa số hàm trong ví dụ Swing tình cờ có độ dài ấy. Ông dẫn lại lời mở đầu sách rằng các đề xuất đã hiệu quả với nhóm tác giả nhưng có thể không hợp mọi người; chúng được đưa ra để cân nhắc, không phải khẳng định đúng tuyệt đối. Khi trích xuất hàm Go, vì vậy, hãy hỏi liệu tên và giao diện mới có làm lộ một quyết định hay che được một phần việc có ý nghĩa không. Nếu caller vẫn phải ghép nhiều hàm nông, theo dõi chung state hoặc side effect, hoặc liên tục mở qua lại các phần cài đặt liên quan, số dòng ít hơn chưa chắc làm code dễ hiểu hơn.

#### “One Thing” không tự quyết định ranh giới trích xuất

Ousterhout hỏi liệu “một việc” có đủ rõ để làm tiêu chuẩn hay không: gần như bất cứ đoạn code nào cũng có thể được đặt tên. Một hàm hai dòng vẫn có thể chứa hai ý; ngược lại, hai thao tác nhỏ đôi khi tạo thành một bước khởi tạo có nghĩa khi đứng cùng nhau. Martin bảo vệ tiêu chí của mình bằng câu hỏi cụ thể hơn: có thể tách một phần thành hàm nhỏ, có tên, mà tên đó diễn tả một hành vi có ý nghĩa không? Ví dụ `clearTotals` có thể gom hai phép gán vì người đọc cần hiểu chúng như một bước khởi tạo. Ousterhout vẫn hoài nghi nếu chưa biết hai giá trị có cùng trách nhiệm trong bối cảnh rộng hơn hay chỉ tình cờ nằm cạnh nhau. Vì thế, tên gọi tốt là một dấu hiệu hữu ích nhưng chưa đủ chứng minh hai việc nên được ghép hay tách.

Ví dụ lock cho thấy ranh giới còn phụ thuộc vào cách hành vi được dùng. Martin cho rằng đôi khi nên tách phần xử lý vùng tới hạn khỏi thao tác lấy lock để có thể dùng hành vi đó trong chế độ đơn luồng hoặc khi lock đã được giữ. Điều này không có nghĩa ta được bỏ đồng bộ hóa khỏi state dùng chung: trong Go, nếu goroutine khác có thể đọc hoặc ghi cùng dữ liệu, quyền sở hữu lock và điều kiện đồng bộ phải vẫn rõ, đúng với mọi đường gọi. Hãy đánh giá hợp đồng của helper và các caller thực tế, không chỉ độ dài hàm.

Martin thừa nhận lần xuất bản đầu chưa hướng dẫn đủ về nguy cơ chia nhỏ quá mức. Bối cảnh khi đó là các phương thức web rất lớn, và ông muốn chỉ ra cách phân rã chúng; ở ấn bản thứ hai, ông cố cân bằng hơn. Nếu phải nghiêng về phía nào, ông vẫn thiên về trích xuất vì một hàm bị tách quá xa có thể được gộp lại. Nhưng khả năng gộp sau này không làm cho mọi lần trích xuất ban đầu trở nên có ích; người đọc vẫn phải trả chi phí học tên, lần theo luồng điều khiển và hiểu state chung.

#### PrimeGenerator: một cái tên nhỏ có thể che một đường đi dài

Ousterhout đề nghị xem Listing 10-8 trong *Clean Code*: lớp Java `PrimeGenerator` tạo ra N số nguyên tố đầu tiên. Listing chia thuật toán thành nhiều hàm nhỏ. Khi đọc một quyết định như “candidate có phải số nguyên tố không?”, người đọc phải lần qua chuỗi `isPrime` → `isNotMultipleOfAnyPreviousPrimeFactor` → `isMultipleOfNthPrimeFactor` → `smallestOddNthMultipleNotLessThanCandidate`. Phần kiểm tra còn cập nhật danh sách `multiplesOfPrimeFactors`; tác động này không hiện rõ ở tên hàm ngoài cùng. Muốn hiểu một lời gọi, ta phải mở nhiều phần cài đặt và theo dõi state bị thay đổi dọc chuỗi. Đây là ví dụ về các helper có thể ngắn và có tên mà vẫn nông, entangled và che đi thông tin cần thiết để hiểu hành vi.

Martin bổ sung bối cảnh quan trọng trước khi biến listing thành chuẩn mẫu. Thuật toán bắt nguồn từ chương trình Pascal trong bài Donald Knuth viết năm 1982 về literate programming; hệ WEB đã sinh chương trình một phương thức lớn, rồi Martin dịch nó sang Java. Ông nói rõ code này không dành cho production: trong chương “Classes”, mục tiêu là cho thấy một phương thức rất lớn có thể chứa các phần đủ độc lập để tách thành `PrimePrinter`, `RowColumnPagePrinter` và `PrimeGenerator`, chứ không dạy thuật toán sinh số nguyên tố. Listing nhiều helper trên trang APP19 là phần Martin tự dọn thêm sau đó; ông nói tên biến và cấu trúc tổng thể vẫn theo Knuth. Vì vậy, không nên trích listing này làm bằng chứng rằng đây là cách triển khai Java hay Go mà ta nên sao chép.

Martin kể rằng sau vài ngày quay lại, chính ông cũng mất thời gian mới hiểu lại code vì đã quên thuật toán. Ousterhout đáp rằng việc cuối cùng hiểu được sau khi lần theo nhiều helper không làm cấu trúc bớt entangled: người thiết kế phải dự đoán việc đọc lại, thay vì dùng nỗi vất vả của một người ở một thời điểm làm thước đo. Martin phản biện rằng ông cũng khó đọc bản viết lại của Ousterhout; trải nghiệm đó nhắc ta rằng một phương pháp hay một kiểu tách hàm không tự động tạo ra code dễ đọc cho mọi người. Đến p.608 cuộc tranh luận vẫn tiếp tục, nên chưa có “người thắng” trong block này. Với Go, hãy thử đọc một luồng từ caller đến helper mà không cần lần theo nhiều hàm để khôi phục state và ý nghĩa; nếu ranh giới chỉ thay dòng lệnh bằng một tên nhưng không giảm phần người đọc phải nhớ, hãy cân nhắc gộp lại hoặc làm rõ state và hợp đồng của nó.

#### Khi ranh giới hàm che điều kiện gọi

Ở phần tiếp theo của listing, Ousterhout chỉ ra rằng isMultipleOfNthPrimeFactor nghe như một predicate thuần túy, nhưng bên dưới nó sửa danh sách multiplesOfPrimeFactors. Thay đổi ấy tạo tiền điều kiện cho caller: candidate phải tăng đều, không giảm giữa các lần gọi. isNotMultipleOfAnyPreviousPrimeFactor vì thế phụ thuộc cả các hàm con lẫn vòng lặp gọi nó; để xác nhận thuật toán, người đọc phải tìm đường từ checkOddNumbersForSubsequentPrimes qua nhiều helper đến nơi danh sách được cập nhật. Martin cho rằng thứ tự các hàm giúp người đọc đã thấy vòng lặp tăng candidate thêm hai; Ousterhout đáp rằng thứ tự không xóa quan hệ ẩn, nhất là khi phần tạo ra tiền điều kiện nằm cách xa caller. Hai người còn bất đồng liệu các concern nên nằm trong những hàm riêng hay trong các đoạn liền nhau có comment. Điểm thiết kế cụ thể là tên dạng câu hỏi thường gợi một phép kiểm tra không side effect; nếu hàm còn cập nhật state hoặc chỉ chạy đúng khi caller giữ một invariant, tên và giao diện phải làm mối quan hệ đó đủ rõ, hoặc ranh giới cần đổi.

Ở phần tiếp theo của listing, Ousterhout chỉ ra rằng isMultipleOfNthPrimeFactor nghe như một predicate thuần túy, nhưng bên dưới nó sửa danh sách multiplesOfPrimeFactors. Thay đổi ấy tạo tiền điều kiện cho caller: candidate phải tăng đều, không giảm giữa các lần gọi. isNotMultipleOfAnyPreviousPrimeFactor vì thế phụ thuộc cả các hàm con lẫn vòng lặp gọi nó; để xác nhận thuật toán, người đọc phải tìm đường từ checkOddNumbersForSubsequentPrimes qua nhiều helper đến nơi danh sách được cập nhật. Martin cho rằng thứ tự các hàm giúp người đọc đã thấy vòng lặp tăng candidate thêm hai; Ousterhout đáp rằng thứ tự không xóa quan hệ ẩn, nhất là khi phần tạo ra tiền điều kiện nằm cách xa caller. Hai người còn bất đồng liệu các concern nên nằm trong những hàm riêng hay trong các đoạn liền nhau có comment. Điểm thiết kế cụ thể là tên dạng câu hỏi thường gợi một phép kiểm tra không side effect; nếu hàm còn cập nhật state hoặc chỉ chạy đúng khi caller giữ một invariant, tên và giao diện phải làm mối quan hệ đó đủ rõ, hoặc ranh giới cần đổi.

#### Khi các concern được tách thành hàm hay comment

Khi Ousterhout hỏi liệu việc tách PrimeGenerator có thực sự hữu ích hay không, Martin trả lời rằng ông muốn làm lộ ba mối quan tâm—duyệt số lẻ, kiểm tra tính nguyên tố và đánh dấu bội số—bằng các hàm nhỏ có tên. Ousterhout cho rằng việc đặt các mối quan tâm đó thành những phần code gần nhau với comment cũng buộc người đọc nối ngữ cảnh, nhưng tránh phải lần qua nhiều helper. Martin nói các phần vừa trên cùng màn hình của ông và tên làm mốc đọc rõ; Ousterhout cho rằng số dòng di chuyển không quan trọng bằng việc người đọc có phải tái dựng toàn bộ quan hệ hay không.

Ở phần tổng kết trang 612, họ cùng xem thiết kế mô-đun là tốt, cùng thừa nhận có thể chia quá nhỏ và ấn bản đầu chưa hướng dẫn đủ cách nhận ra điều đó. Họ bất đồng về mức phân rã: Martin cho rằng hàm nhỏ, tên rõ có thể làm lộ cách bài toán được chia và có thể gộp lại nếu đi quá xa; Ousterhout cho rằng One Thing thiếu guardrail, còn các hàm đã entangled khiến người đọc phải giữ quá nhiều thông tin, dù có sắp thứ tự định nghĩa để giúp họ. Cả hai cũng đồng ý rằng phần bên trong PrimeGenerator bị chia quá mức; Martin nhắc mục tiêu ban đầu là chỉ ra cách tách lớp khỏi phương thức rất lớn, không đề xuất chính cách chia helper ở listing sau. Họ cùng coi trọng modularity và tránh entanglement, nhưng cân hai giá trị khác nhau. Đây là kết luận của hai người tham gia, không phải phép đo chọn được kích thước hàm tối ưu.


Các sách nguồn đưa ra hai quan điểm về TDD và phương pháp “gom thiết kế lớn hơn rồi mới hoàn thiện test”; tác giả khác nhau về nhịp làm việc và nguy cơ thiết kế bị bỏ quên. Họ vẫn cùng xem test là quan trọng và thừa nhận cả hai cách có thể tạo thiết kế tốt khi người làm giữ kỷ luật. Không có kết luận rằng một nhịp duy nhất đúng cho mọi nhóm. Dù viết test trước hay trong một đợt thiết kế lớn hơn, ta vẫn cần feedback đủ nhanh và một cách độc lập để xác nhận hành vi.

Đoạn kết của APP19 (pp.641–646) làm rõ giới hạn của tranh luận: John Ousterhout thừa nhận cần dữ liệu thực nghiệm để so sánh kết quả, nhưng nói ông không biết có dữ liệu như vậy; những cảnh báo của ông về thiết kế chiến thuật vì thế vẫn là lập luận và kinh nghiệm được kể lại. Martin đồng ý với các biện pháp John khuyên—đặt thiết kế sạch làm mục tiêu, refactor liên tục, xem lại cấu trúc và sẵn sàng viết lại—nhưng không đồng ý rằng TDD là nguyên nhân gây code tệ. Bản tổng kết của họ xác nhận unit test quan trọng và cả TDD lẫn bundling đều có thể tạo thiết kế tốt; phần họ chưa thống nhất là mức rủi ro, độ bao phủ và kết quả trung bình hoặc tệ nhất. Ở lời kết, Ousterhout yêu cầu cân bằng các hướng dẫn: tách hàm, tránh comment và viết test trước đều có thể trở thành quá mức nếu làm người viết quên mục tiêu thiết kế. Đây là cơ sở để dùng các gợi ý như câu hỏi review, không biến chúng thành hạn mức hay phán quyết về một quy trình.

## Khi AI góp code vào lần refactor

Code được sinh ra có thể trông gọn và test do AI viết có thể chạy qua, nhưng điều đó chưa xác nhận nó giữ hợp đồng. Test có thể chỉ lặp lại cùng giả định sai với phần code. Hãy đọc thay đổi cùng các tiêu chí đầu vào/đầu ra, lỗi, side effect và thứ tự; thêm tình huống đối chứng mà code mới phải xử lý. Người đưa thay đổi vào hệ thống vẫn chịu trách nhiệm hiểu và xác nhận hành vi. Phần dùng AI trong quy trình Go được bàn sâu hơn trong bài [AI hỗ trợ lập trình Go](/vi/notes/go/ai-assisted-coding-and-verification/).

Ở cuối Chương 13, tác giả mở rộng ý này từ việc AI sửa từng đoạn sang khả năng sinh một module cùng test từ các ví dụ đã được người viết cung cấp. Điều đó chỉ có ích khi ví dụ thực sự mô tả contract: trước khi tái sinh code, người duyệt cần xác nhận từng expected result; test do cùng mô hình tạo ra không phải oracle độc lập. Martin cũng đề xuất module và hàm nhỏ, ít state/side effect, rõ trách nhiệm để việc thay thế cục bộ dễ xem xét. Đây là hướng thiết kế được tác giả đề xuất, không bảo đảm rằng AI hiện tại luôn tạo module đúng. Phần bối cảnh và nhận định tương lai được tách rõ trong [bài AI hỗ trợ Go](/vi/notes/go/ai-assisted-coding-and-verification/).

Ở postscript của Chương 2, Martin kể ông đưa bản “sạch” cho Grok 3 để xin cải thiện; ông nói kết quả biên dịch được và qua bộ test lúc đó. Ông thích thuật toán dùng regex để nhận dạng số La Mã rồi cộng/trừ theo từng ký tự, nhưng không thích các comment được thêm vào và sau đó còn yêu cầu AI cải thiện bộ test. Đây là lời kể và đánh giá của tác giả, không phải xác nhận độc lập rằng regex bao phủ mọi yêu cầu hay bộ test đủ mạnh. Ở trang 60, các test hợp lệ được chia thành trường hợp biên, ký tự đơn, ký hiệu trừ và số phức hợp; test không hợp lệ được nhóm theo lặp quá nhiều, trừ sai và cấu trúc sai. Martin khen cách sắp xếp này nhưng lưu ý bộ test vẫn dựa nhiều vào regex và bỏ sót đầu vào sai như `IM`. Vì vậy, nhìn test có phân loại rõ chưa đủ: ta còn phải đối chiếu từng nhóm với quy tắc hợp lệ, bất hợp lệ và các ngoại lệ trong contract.

Kết luận của tác giả ở trang 61 đặt trách nhiệm cuối cùng ở người duyệt: AI có thể giảm công sức như chế độ lái tự động, nhưng người lái phải theo dõi nó và duy trì kỹ năng để nhận ra khi nó sai. Đây là phép so sánh của Martin trong postscript; áp dụng vào code, người nhận patch phải hiểu contract đủ sâu để đánh giá cả code lẫn test do cùng công cụ sinh ra. Phần bàn về cách xây test oracle và quy trình review AI được mở rộng trong [ghi chú về AI hỗ trợ lập trình Go](/vi/notes/go/ai-assisted-coding-and-verification/).

Lời bạt của Justin Michael Martin bổ sung một lập luận cùng hướng nhưng phải được giữ đúng tư cách nguồn: ông ví code AI tạo ra với nguyên liệu còn thô, cho rằng ý định cần nằm sẵn trong code nếu muốn người khác hoặc công cụ tiếp tục hiểu nó, và dự đoán nguyên tắc Clean Code vẫn quan trọng khi AI thay đổi. Tên công cụ trong lời bạt phản ánh thời điểm sách được viết; đây là quan điểm và dự báo của tác giả, không phải phép so sánh năng lực các mô hình hiện nay. Justin cũng kể từ trải nghiệm ở nhiều startup rằng các nhóm chú trọng test, triển khai liên tục, review và code sạch thường có tốc độ sản phẩm cao nhất. Đoạn kể không tách được tác động của từng thực hành hay chứng minh quan hệ nhân quả; nên xem nó là kinh nghiệm được thuật lại, không phải bảo đảm rằng thêm test hoặc review luôn làm mọi dự án giao hàng nhanh hơn.



Chương 21 đưa ra ví dụ cụ thể trong postItem: khi không tìm thấy mã UPC hoặc giỏ hàng, cả hai nhánh đều đặt HTTP 400, ghi log rồi gửi lỗi. Việc gom các thao tác lặp vào sendRequestError làm lộ luồng chính: lấy mặt hàng, kiểm tra giỏ hàng, thêm mặt hàng và trả thành công; đồng thời giữ chung thứ tự xử lý lỗi. Nhưng listing p.448 có vẻ sai: helper nhận tham số message mà lại gọi logError(errorMessage), trong khi đoạn được in không khai báo errorMessage. Trừ khi có binding bên ngoài không được trình bày, đây là lỗi tham chiếu trong ví dụ, nên không nên sao chép nguyên code. Helper cũng gọi response.send nhưng không trả giá trị đó; caller vẫn gửi response qua side effect, song kết quả return sendRequestError(...) là undefined. Cần xác nhận contract trước khi dựa vào giá trị trả về. Bài học là loại bỏ duplication mà vẫn giữ status, log, body, thứ tự và hành vi return có liên quan—rồi kiểm tra helper sau khi trích xuất.
## Tự kiểm tra: thứ tự side effect đã bị đổi chưa?

Sau khi tách use case, response vẫn là `201` với cùng body, nhưng trace cho thấy `publish:O-17` chạy trước `save:O-17`. Có thể gọi đây là refactor giữ hành vi không?

Không nếu thứ tự ấy nằm trong hợp đồng hoặc có hệ thống khác phụ thuộc vào nó. Response giống nhau chỉ xác nhận một phần quan sát; event có thể được consumer xử lý trước khi đơn tồn tại. Kiểm tra qua handler với fake store và publisher có thể ghi trace, rồi so với acceptance criteria đã thống nhất: `save` phải thành công trước `publish`. Nếu thứ tự cũ là bug và ta muốn đổi, hãy ghi yêu cầu mới cùng trạng thái khi bước đầu thất bại; đừng chỉ sửa test để chấp nhận thứ tự mới mà không giải thích hậu quả.

## Tài liệu đối chiếu

- [ECMAScript specification: Array.prototype.slice](https://tc39.es/ecma262/#sec-array.prototype.slice): xác định slice trả về một mảng mới chứa phần tử nằm trong khoảng được chọn.

- [The Go Programming Language Specification: if statements](https://go.dev/ref/spec#If_statements): syntax and control flow for Go conditionals.
- [How to Write Go Code: tests](https://go.dev/doc/tutorial/add-a-test): official starting point for Go tests.
- *Clean Code, Second Edition*: chương 1, “Bad Code”, “Attitude” và “The Primal Conundrum” (PDF trang 22–25), cùng “The Boy Scout Rule” (28–35); chương 2, “Clean That Code!” (36–61); chương 3, “First Principles” (62–69) về chia hàm và lần tách đầu tiên trong ví dụ phòng hội nghị; chương 9, “The Clean Method” (216–247); chương 10, “One Thing” (248–280); chương 18, “Simple Design” (370–380); chương 21, “Continuous Design” (433–469); chương 32, “Relentless Improvement” (571–573); chương 13, phần “Enter AI; It Will Be Wrong” (326–327); phụ lục APP19, “The Clean Code Debate” (597–646), gồm tranh luận One Thing/PrimeGenerator và phần tổng kết độ dài hàm (601–612), rồi tranh luận về comment/tên hàm và các bản viết lại PrimeGenerator (612–636), cùng tranh luận TDD/bundling (636–644), rồi bản tổng kết hai phía và lời kết về comment cùng cân bằng trade-off (645–646).
- Justin Michael Martin, *Clean Code*, 2nd ed., Afterword, PDF trang 593–596: câu chuyện pair programming với Ward Cunningham, quan sát về năng suất startup và góc nhìn AI tại thời điểm 2025. Đây là trải nghiệm, dự báo và ý kiến được gán rõ cho tác giả, không phải bằng chứng thực nghiệm có kiểm soát hay khuyến nghị công cụ hiện tại.
- *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, chương 11, “Banking on Redesign” (PDF trang 161–186). R0161 đối chiếu pp.161–168 về ranh giới Portfolio/Bank, method injection, chữ ký kết quả và typed nil; R0169 đối chiếu pp.169–176 về tổng hợp lỗi và thay chữ ký; R0177 đối chiếu pp.177–184 về callback JavaScript, Bank/Python, lỗi đối số theo vị trí, fixture và checkpoint cuối chương. R0185 xác nhận pp.185–186 là divider Part IV và trang trắng; p187 mở Chương 12. Toàn bộ Chương 11 đã được audit. Cơ chế JavaScript/Python chỉ là đối chiếu, không bê nguyên sang Go.
- *Head First Design Patterns, Second Edition*, chương 13, “Patterns in the Real World” (PDF trang 601–634). Bài này giải thích cách chọn/loại bỏ pattern, các habitat ngoài catalog GoF, cách ghi anti-pattern và phần Design Toolbox; taxonomy GoF chi tiết nằm ở bài OOP, cơ chế từng pattern nằm trong các bài chuyên biệt.
- [Go Code Review Comments: Line Length](https://go.dev/wiki/CodeReviewComments#line-length): không có giới hạn số dòng cố định; cân nhắc cả hàm quá dài lẫn nhiều hàm nhỏ lặp lại.
- [The Go Memory Model](https://go.dev/ref/mem): dữ liệu được nhiều goroutine truy cập mà có ghi phải được đồng bộ; đây là căn cứ cho cảnh báo không dùng chung calculator có state request thay đổi.
- [Google Go Style Guide: Clarity and simplicity](https://google.github.io/styleguide/go/guide.html): dùng clarity và simplicity để rà cách code diễn đạt và mức abstraction.

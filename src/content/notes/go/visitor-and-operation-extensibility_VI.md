---
title: "Visitor và thêm phép xử lý cấu trúc"
category: "Go"
tags: ["golang", "design-patterns", "visitor", "type-switch", "traversal"]
description: "Theo một cây cấu hình từ lúc kiểm tra đến lúc `render` để hiểu Visitor tách thao tác khỏi các loại dữ liệu ra sao, và vì sao thêm một loại node vẫn cần sửa nhiều nơi."
updated: 2026-11-27
translationKey: "go/visitor-and-operation-extensibility"
---

Một cây cấu hình có thể chứa nhiều phần: thông tin báo cáo, định dạng đầu ra, thời gian chờ và vùng triển khai. Khi hệ thống cần thêm thao tác như kiểm tra hợp lệ, `render` ra văn bản, tạo bản tóm tắt hoặc kiểm tra chính sách, ta có thể thêm một phương thức vào từng loại node. Nhưng khi số thao tác tăng, mỗi lần thêm một thao tác lại buộc ta sửa nhiều kiểu dữ liệu.

**Visitor** giải quyết tình huống các loại node tương đối ổn định nhưng ta thường thêm phép xử lý lên chúng. Một bộ duyệt biết cách đi qua cây; mỗi Visitor gom một thao tác vào một chỗ. Bài này dùng cây cấu hình để kiểm tra trước rồi mới `render`, đồng thời theo dõi điều gì đổi khi ta thêm một loại node mới.

Bạn nên biết [hàm](/vi/notes/go/functions/), [xử lý lỗi](/vi/notes/go/errors/) và [interface](/vi/notes/go/interfaces/). Trong ví dụ, các node chỉ giữ dữ liệu; kiểm tra, duyệt và `render` là logic của package/service.

## Hai hướng thay đổi không có cùng chi phí

Giả sử mỗi node tự có phương thức Validate và Render:

~~~go
type Section struct {
    Name     string
    Children []Node
}

type Setting struct {
    Key   string
    Value string
}
~~~

Thoạt nhìn, mỗi kiểu tự xử lý dữ liệu của nó có vẻ rõ ràng. Khó khăn xuất hiện khi có thêm phép xử lý. Nếu ta thêm `ExportJSON`, `Search`, `EstimateCost` và `Redact`, các phương thức đó phải xuất hiện ở `Section` và `Setting`; nếu cấu trúc có thêm `Recipe` hay một kiểu node khác, những nơi ấy cũng phải được cập nhật. Số loại node và số thao tác bắt đầu kéo nhau vào cùng một tập struct.

Ta có thể nhìn thiết kế qua hai câu hỏi riêng:

| Điều sắp thay đổi | Câu hỏi cần đặt |
| --- | --- |
| Thêm một thao tác lên các node hiện có | Ta muốn đặt phần xử lý ở từng node hay gom theo từng công việc? |
| Thêm một loại node mới | Bao nhiêu đường duyệt và phép xử lý cần biết loại mới? |

Visitor ưu tiên câu hỏi thứ nhất. Nó giúp thêm một thao tác mà không nhét thêm một phương thức nghiệp vụ vào mọi kiểu node. Đổi lại, khi cấu trúc node thay đổi, hợp đồng Visitor và các thao tác liên quan cần được cập nhật.

## Bộ duyệt và Visitor làm hai việc khác nhau

Sách giới thiệu Visitor khi cần thêm thao tác lên một Composite và việc giữ nguyên encapsulation không phải ưu tiên cao nhất; đó là điều kiện đánh đổi vì Visitor cần đọc state của các phần tử. Phần phụ lục dùng Composite nhà hàng gồm Menu, MenuItem và Ingredient. Khách muốn biết lượng calo, protein, carbohydrate và đánh giá sức khỏe của cả món ăn lẫn từng nguyên liệu. Đề xuất ban đầu là thêm các phương thức đó vào mỗi lớp Composite. Một lớp `Recipe` mới lại làm số nơi cần sửa tăng thêm.

Trong sơ đồ Visitor, Traverser biết cấu trúc Composite và đường đi qua nó. Client yêu cầu Visitor thực hiện một việc; Traverser đưa Visitor tới từng phần tử, còn Visitor thu thập state cần thiết để trả lời. Muốn thêm một thao tác mới, sách tập trung mã thao tác vào Visitor mới thay vì thêm các phép tính tương tự vào từng lớp.

Cách này có một cái giá cụ thể. Để Visitor đọc dữ liệu, các node phải cung cấp state, chẳng hạn qua `getState()`. Điều đó mở thêm bề mặt dữ liệu cho Visitor và làm tính đóng gói yếu đi. Nếu cách duyệt Composite đổi, Traverser và các Visitor cũng phải hiểu cấu trúc mới. Sách nêu ba lợi ích: thêm phép xử lý mà không sửa cấu trúc, việc thêm thao tác tương đối dễ, và mã thao tác tập trung. Hai nhược điểm là lộ state và làm cấu trúc khó đổi hơn.

Trong Go, ta giữ nguyên ý định nhưng không cần bê nguyên cơ chế `double dispatch` của Java. Một interface có thể mô tả loại node mà package cho phép; `type switch` phân biệt từng loại cụ thể ở một chỗ; Visitor nhận từng node và thực hiện một thao tác. Đặc tả Go định nghĩa `type switch` là cách so dynamic type của một giá trị interface với các kiểu trong từng case. Go không tự kiểm tra một switch đã bao phủ mọi kiểu hay chưa, nên nhánh default và review hợp đồng vẫn quan trọng. Sách mô tả Visitor thu thập state trong khi được Traverser dẫn qua Composite, rồi Client có thể yêu cầu Visitor xử lý state ấy. Ví dụ Go bên dưới chọn cách trực tiếp hơn: mỗi Visitor xử lý node ngay khi walker đưa node tới, nên không giữ thêm bản chụp toàn cây. Nếu một thao tác cần so sánh toàn bộ cây ở nhiều lượt hoặc cần trạng thái nhất quán qua thời gian, ta phải thiết kế bước thu thập riêng thay vì giả định traversal đã tạo snapshot.

## Một cây cấu hình đi qua validate rồi `render`

Cây ví dụ có ba cài đặt theo thứ tự: timeout của báo cáo, định dạng đầu ra và vùng triển khai. Cấu trúc node là tập kiểu đóng trong cùng package. Trường của node là dữ liệu; marker method chỉ đánh dấu kiểu thuộc tập node. Visitor nhận một node cùng đường dẫn của nó.

~~~mermaid
flowchart TD
    A[Client đưa cây cấu hình] --> B[Traverser chạy Validator]
    B -->|không hợp lệ| C[Trả lỗi; không render]
    B -->|hợp lệ| D[Traverser chạy Renderer]
    D --> E[Trả văn bản đã kiểm tra]
~~~

~~~go
package configtree

import (
	"errors"
	"fmt"
	"strings"
)

const maxDepth = 64

type node interface {
	isNode()
}

type section struct {
	name     string
	children []node
}

func (*section) isNode() {}

type setting struct {
	key   string
	value string
}

func (*setting) isNode() {}

type visitor interface {
	visitSection(*section, string) error
	visitSetting(*setting, string) error
}

func walk(root node, v visitor) error {
	if v == nil {
		return errors.New("visitor is required")
	}
	return walkAt(root, v, "", 0, make(map[*section]bool))
}

func walkAt(n node, v visitor, parentPath string, depth int, active map[*section]bool) error {
	if n == nil {
		return errors.New("config tree contains a nil node")
	}
	if depth > maxDepth {
		return fmt.Errorf("config tree exceeds maximum depth %d", maxDepth)
	}

	switch current := n.(type) {
	case *section:
		if current == nil {
			return errors.New("config tree contains a nil section")
		}
		if active[current] {
			return fmt.Errorf("config tree contains a cycle at section %q", current.name)
		}
		active[current] = true
		defer delete(active, current)

		path := childPath(parentPath, current.name)
		if err := v.visitSection(current, path); err != nil {
			return err
		}
		for _, child := range current.children {
			if err := walkAt(child, v, path, depth+1, active); err != nil {
				return err
			}
		}
		return nil

	case *setting:
		if current == nil {
			return errors.New("config tree contains a nil setting")
		}
		return v.visitSetting(current, childPath(parentPath, current.key))

	default:
		return fmt.Errorf("unsupported config node type %T", n)
	}
}

func childPath(parent, name string) string {
	if parent == "" {
		return name
	}
	if name == "" {
		return parent
	}
	return parent + "." + name
}

type validator struct{}

func (validator) visitSection(s *section, _ string) error {
	if strings.TrimSpace(s.name) == "" {
		return errors.New("section name must not be blank")
	}
	return nil
}

func (validator) visitSetting(s *setting, path string) error {
	if strings.TrimSpace(s.key) == "" {
		return fmt.Errorf("%s: setting key must not be blank", path)
	}
	if strings.TrimSpace(s.value) == "" {
		return fmt.Errorf("%s: setting value must not be blank", path)
	}
	return nil
}

type renderer struct {
	lines []string
}

func (*renderer) visitSection(*section, string) error {
	return nil
}

func (r *renderer) visitSetting(s *setting, path string) error {
	r.lines = append(r.lines, fmt.Sprintf("%s = %q", path, s.value))
	return nil
}

func render(root node) (string, error) {
	if err := walk(root, validator{}); err != nil {
		return "", err
	}

	var output renderer
	if err := walk(root, &output); err != nil {
		return "", err
	}
	return strings.Join(output.lines, "\n"), nil
}

func example() (string, error) {
	root := &section{
		name: "report",
		children: []node{
			&setting{key: "timeout", value: "5s"},
			&section{
				name: "output",
				children: []node{
					&setting{key: "format", value: "json"},
					&setting{key: "region", value: "apac"},
				},
			},
		},
	}
	return render(root)
}
~~~

Hai Visitor trong ví dụ làm hai công việc khác nhau. `validator` kiểm tra tên phần và cặp key/value có bị bỏ trống không. `renderer` chỉ định cách biểu diễn một `setting` thành dòng văn bản; nó không quyết định dữ liệu có hợp lệ hay không. Các quy tắc thuộc Visitor/service, còn `section` và `setting` chỉ giữ trường dữ liệu cùng dấu nhận dạng node.

Hàm `walk` là Traverser. Nó gặp `section` thì báo cho Visitor biết `section` đó, sau đó duyệt các con theo đúng thứ tự trong slice. Nó gặp `setting` thì gửi `setting` và đường dẫn đầy đủ, ví dụ `report.output.region`. Như vậy thứ tự duyệt có thể dự đoán được: `section` report, `setting` timeout, `section` output, `setting` format, `setting` region. Đây là duyệt tiền thứ tự: xử lý node cha trước các node con.

## Theo một lần chạy từ đầu đến kết quả

Với cây hợp lệ ở trên, `render` thực hiện hai lượt:

| Lượt | `Node` được thăm | Việc xảy ra |
| --- | --- | --- |
| Validate | report, timeout, output, format, region | Mỗi tên `section`, key và value được kiểm tra. |
| Render | report, timeout, output, format, region | Visitor `render` bỏ qua `section` và nối ba `setting` theo thứ tự duyệt. |

Kết quả là:

~~~text
report.timeout = "5s"
report.output.format = "json"
report.output.region = "apac"
~~~

Điểm quan trọng là `render` chỉ bắt đầu sau khi lượt validate thành công. Giả sử vùng apac bị sửa thành chuỗi rỗng. Lượt đầu đi tới `report.output.region`, `validator` trả lỗi ở đường dẫn đó, `walk` dừng và `render` không được gọi. Kết quả trả về là chuỗi rỗng kèm lỗi; ta không trả ra hai dòng đầu rồi để người gọi tưởng phần cấu hình dở dang đã hợp lệ.

Đây là quyết định của ứng dụng, không phải bảo đảm tự có từ Visitor. Nếu Visitor vừa duyệt vừa gửi email, ghi database hoặc sửa cấu hình, thao tác đó có thể tạo side effect trước khi gặp node lỗi. Validate toàn bộ rồi mới `render` giúp ví dụ không tạo văn bản từng phần; với side effect, cần kiểm tra hết trước, gom kết quả trước khi commit, hoặc dùng một ranh giới giao dịch phù hợp. Hai lượt còn giả định cây không đổi giữa lúc validate và render. Nếu goroutine khác đổi region sau lượt đầu, lượt render có thể đọc dữ liệu chưa được kiểm tra. Dữ liệu bất biến hoặc một khóa đọc giữ xuyên suốt cả hai lượt sẽ làm ranh giới này rõ hơn; chỉ đặt một khóa riêng trong mỗi lần walk sẽ chưa đủ.

## Thêm thao tác mới dễ hơn thêm loại node mới

Hãy thêm thao tác `Audit` để đếm settings. Ta viết Visitor mới có state riêng; node và `walk` không đổi. Mã đếm nằm cùng một chỗ, còn thứ tự duyệt vẫn thuộc Traverser. Nếu sau này cần `YAML`, ta thêm YAML renderer thay vì sửa quy tắc validate.

| Thay đổi | Nơi cần xem trong thiết kế này | Vì sao |
| --- | --- | --- |
| Thêm `Audit` hoặc `YAML` | Tạo một Visitor mới | Walker đã biết đường đi qua các node hiện có. |
| Thêm node mới như `Include` | Thêm kiểu node; mở rộng interface visitor; thêm case vào `walk`; cập nhật từng Visitor | Cây đóng phải khai báo node mới, Traverser phải biết con của nó và từng thao tác phải quyết định cách xử lý. |

Go `type switch` không exhaustive: nếu ta tạo include nhưng quên case, nhánh default sẽ phát hiện nó lúc chạy thay vì compiler tự chứng minh switch đầy đủ. Ngược lại, khi ta thêm `visitInclude` vào interface, mọi Visitor trong cùng package phải bổ sung phương thức đó trước khi kiểu của nó thỏa mãn interface. Hai cơ chế này cho ta một phần bảo vệ, nhưng không thay thế review và hành vi kiểm tra.

Visitor vì thế phù hợp khi tập node ít đổi còn phép xử lý liên tục tăng. Nếu node đổi thường xuyên nhưng thao tác ít, mỗi lần thêm node buộc phải chạm vào nhiều Visitor. Với vài kiểu node và một thao tác duy nhất, một `type switch` nhỏ ngay ở service có thể dễ đọc hơn cả hệ Visitor. Google Go Style khuyến khích ưu tiên sự rõ ràng, đơn giản và tránh tầng trừu tượng không cần thiết; tên pattern không phải lý do tự thân để tạo thêm interface.

## Giới hạn của cây và chi phí duyệt

Với cây có n node, mỗi lượt gọi Visitor cho từng node một lần. Nếu chỉ đếm lượt thăm và giả sử mỗi callback O(1), một lượt duyệt là O(n). Nhưng code còn nối chuỗi đường dẫn cho mỗi node, nên thời gian thực tế phụ thuộc tổng độ dài các đường dẫn; trong cây sâu, phần nối chuỗi có thể tốn O(nh), với h là chiều cao cây. Ví dụ chặn h theo 64 nên hệ số đường dẫn bị giới hạn ở đây; nếu bỏ giới hạn, cây dạng một nhánh dài có thể làm chi phí nối chuỗi tăng theo chiều sâu. `render` chạy hai lượt, validate rồi `renderer`, nên số lần thăm là 2n. Bộ nhớ đầu ra tăng theo số byte cần `render`; đệ quy giữ O(h) frame và có thể giữ tổng cộng O(h²) ký tự đường dẫn đang hoạt động trong cây sâu vì mỗi frame nhận một chuỗi prefix đã nối.

Ví dụ giới hạn độ sâu ở 64 và phát hiện `section` tạo chu trình để tránh đệ quy vô hạn. Đây vẫn là một cây trong bộ nhớ, không phải bộ phân tích `YAML`/JSON an toàn cho đầu vào lớn. Nó không giới hạn số node hay số byte đầu ra. Nếu node hoặc cấu hình đến từ người dùng, service còn cần giới hạn kích thước, quy tắc tên, trùng khóa và thời gian xử lý theo yêu cầu sản phẩm. Cấu hình chứa shared subtree cũng sẽ duyệt subtree ấy cho mỗi đường đi tới nó; nếu muốn mô hình đồ thị với định danh node duy nhất, phải định nghĩa rõ quy tắc thăm trước.

Visitor cần đọc dữ liệu của node. Trong code trên, các kiểu node và Visitor nằm cùng package, nên Visitor có thể đọc trường nội bộ. Điều đó giữ trường khỏi package khác, nhưng không tạo encapsulation giữa các kiểu trong cùng package; interface node cũng đóng tập loại node trong package này. Nếu muốn caller bên ngoài tự viết Visitor, ta phải xuất hợp đồng Visitor và hàm duyệt, đồng thời cung cấp cách đọc state; đổi lại, ta cam kết duy trì API ấy. Không nên xuất mọi trường chỉ để pattern có thể truy cập.

## Tự kiểm tra

Nếu cần thêm một loại node có điều kiện tên include, hãy liệt kê nơi nào phải đổi. Hãy thử cả hai điều kiện: cấu trúc ổn định và phép xử lý tăng; hoặc cấu trúc thay đổi thường xuyên và chỉ có validate.

**Lời giải:** Với include, ta thêm kiểu node và marker, thêm quy tắc con trong Traverser, thêm phương thức Visitor, rồi cập nhật `validator` và `renderer` để xử lý hoặc từ chối node. Thêm một phép xử lý mới như `Audit` thì chỉ thêm Visitor nếu tập node không đổi. Vì vậy Visitor hợp với cấu trúc ổn định, nhiều thao tác; `type switch`/service đơn giản thường hợp hơn với cấu trúc hay đổi, ít thao tác. Nếu hệ thống chỉ cần validate, cân nhắc liệu interface Visitor và lớp Traverser riêng có làm đường đi khó hiểu hơn một hàm duyệt duy nhất hay không.

## Nguồn

- *Head First Design Patterns*, 2nd Edition, Appendix “Leftover Patterns”, Visitor, PDF tr.652–653 (số in 614–615): câu chuyện thông tin dinh dưỡng, Traverser, Visitor, sơ đồ getState, lợi ích và đánh đổi encapsulation/cấu trúc.
- [Go Language Specification — Type switches](https://go.dev/ref/spec#Type_switches): `type switch` so sánh dynamic type của giá trị interface với các kiểu trong từng case.
- [Effective Go — Type switch](https://go.dev/doc/effective_go#type-switch): ví dụ kiểm tra kiểu cụ thể và kiểu interface.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html): ưu tiên clarity, simplicity và abstraction có chủ đích.
- [interface](/vi/notes/go/interfaces/), [xử lý lỗi](/vi/notes/go/errors/) và [hàm](/vi/notes/go/functions/) là các bài nền liên quan.

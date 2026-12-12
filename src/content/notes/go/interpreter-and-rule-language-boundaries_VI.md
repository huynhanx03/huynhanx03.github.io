---
title: "Interpreter và giới hạn của ngôn ngữ rule"
category: "Go"
tags: ["golang", "design-patterns", "interpreter", "rule-language", "validation"]
description: "Theo dõi một rule từ grammar đến kết quả, phân biệt lỗi cú pháp với lỗi ngữ nghĩa và giới hạn chi phí khi đánh giá."
updated: 2026-11-27
translationKey: "go/interpreter-and-rule-language-boundaries"
---

Một dịch vụ nhận nhiều event có thể cần lọc theo điều kiện do người vận hành cấu hình: chỉ giữ cảnh báo của khu vực APAC, chẳng hạn. Nếu viết riêng một nhánh `if` cho mỗi bộ lọc, mỗi thay đổi lại đòi hỏi sửa và triển khai code. Cho phép người dùng nhập biểu thức linh hoạt hơn, nhưng `eval` bất kỳ chuỗi nào lại mở ra một ngôn ngữ lớn hơn ta cần và một ranh giới thực thi khó kiểm soát.

Ta có thể thay vào đó định nghĩa một ngôn ngữ rule nhỏ, chỉ diễn đạt đúng các điều kiện sản phẩm cần. Bài này theo dõi một biểu thức từ grammar, qua parse và kiểm tra ý nghĩa, đến lúc so sánh với event. Giới hạn cú pháp và tài nguyên là một phần của thiết kế ngôn ngữ, không phải việc bổ sung sau khi parser đã chạy.

Bạn nên biết [hàm](/vi/notes/go/functions/), [interface](/vi/notes/go/interfaces/) và [xử lý lỗi](/vi/notes/go/errors/). Trong ví dụ, type chỉ giữ dữ liệu; các bước compile và evaluate nằm trong các hàm của package/service.

## Bắt đầu từ điều người vận hành cần diễn đạt

Giả sử hệ thống nhận event có mức độ nghiêm trọng và khu vực. Người vận hành muốn lấy event mức `warn` thuộc `apac`, nên viết:

~~~text
severity == warn && region == apac
~~~

Ký hiệu `&&` có nghĩa là cả hai điều kiện đều phải đúng. Ngôn ngữ này chưa cho phép ngoặc, phép `OR`, lời gọi hàm, truy cập field lồng nhau hay vòng lặp. Giữ tập cú pháp hẹp giúp người đọc biết biểu thức có thể làm gì, còn service có thể kiểm tra từng field và giá trị thay vì thực thi code tùy ý.

Trước khi parse, ta cần mô tả chính xác chuỗi hợp lệ. **Grammar** là tập quy tắc cho biết token nào được ghép thành biểu thức. Với ngôn ngữ hiện tại, có thể viết grammar giản lược như sau:

~~~text
Rule       = Comparison { "&&" Comparison }
Comparison = Identifier "==" Identifier
Identifier = lowercase-letter { lowercase-letter | digit | "_" }
~~~

Một `Rule` có ít nhất một `Comparison`; sau đó có thể có thêm các comparison được nối bằng `&&`. Mỗi comparison gồm một tên field, toán tử bằng nhau và một literal. Dấu ngoặc nhọn trong ký hiệu grammar có nghĩa là phần bên trong có thể lặp lại, không phải ký tự người dùng gõ. Ví dụ có hai comparison nên thỏa quy tắc lặp; biểu thức thiếu literal hoặc kết thúc ngay sau `&&` thì không thỏa.

*Head First Design Patterns* dùng ngôn ngữ của Duck Simulator làm ví dụ khác. Một chương trình có thể chứa lệnh `right`, `quack` và `fly`, nối biểu thức bằng dấu chấm phẩy, hoặc lặp một biểu thức bằng `while`. Một phần grammar trong sách được viết như sau:

~~~text
expression ::= command | sequence | repetition
sequence   ::= expression ";" expression
command    ::= right | quack | fly
repetition ::= while "(" variable ")" expression
variable   ::= [A-Z,a-z]+
~~~

Ví dụ `right; while(daylight) fly; quack` kết hợp một lệnh, câu lặp và lệnh cuối. Grammar này cho biết cấu trúc nào được phép ghép với nhau; nó chưa mô tả mọi chi tiết của bộ phân tích hay ý nghĩa của từng lệnh.

Ở trang tiếp theo, sách ánh xạ quy tắc thành các kiểu `Expression`, `Sequence`, `Repetition`, `Variable`, `RightCommand`, `QuackCommand` và `FlyCommand`. Mỗi expression có `interpret(context)`; context giữ luồng input mà quá trình diễn giải đọc và đánh giá. Khi thêm một quy tắc, ta có thể thêm kiểu expression tương ứng; cùng cấu trúc đó còn có thể hỗ trợ hành vi khác như in lại chương trình hoặc validation. Sách nhắc Interpreter cần một chút kiến thức về ngữ pháp hình thức; phần grammar ở trên cung cấp những khái niệm cần thiết để theo dõi ví dụ. Pattern hợp với grammar nhỏ, nơi sự đơn giản quan trọng hơn hiệu năng; sách nêu scripting và programming language là các ứng dụng. Khi số quy tắc tăng, hệ lớp trở nên cồng kềnh nên parser/compiler generator có thể phù hợp hơn. Grammar lọc event trong bài này là một phiên bản Go riêng, không phải grammar Duck của sách.

## Parse cú pháp trước, kiểm tra ý nghĩa sau

Hai loại câu hỏi cần được tách riêng. Parser hỏi: “Các token có đúng vị trí và đúng hình dạng không?” Validator hỏi: “Field và giá trị đó có được ứng dụng hỗ trợ không?”

Ví dụ `severity warn` sai cú pháp vì thiếu toán tử `==`. Còn `tenant == north` đúng hình thức grammar nhưng sai ý nghĩa trong ngôn ngữ này: không có field `tenant` được cho phép. Tương tự, `severity == urgent` dùng field hợp lệ nhưng giá trị `urgent` chưa nằm trong tập giá trị được hỗ trợ. Phân biệt hai lỗi giúp API báo đúng tầng cần sửa; nó cũng giữ validator khỏi phải đoán xem một chuỗi sai cấu trúc định có nghĩa gì.

Trong Go, ta có thể parse grammar phẳng này bằng cách tách token theo khoảng trắng rồi đọc từng nhóm ba token. Cách tokenize đó là một phần của hợp đồng: `severity==warn` chưa hợp lệ; người dùng phải đặt khoảng trắng như ví dụ. Giới hạn chiều dài được kiểm tra trước khi cấp các cấu trúc parse phụ thuộc đầu vào.

~~~go
package rules

import (
	"errors"
	"fmt"
	"strings"
)

const (
	maxRuleBytes   = 256
	maxRuleClauses = 8
)

var (
	// ErrRuleTooLong reports input that exceeds the byte limit.
	ErrRuleTooLong = errors.New("rule is too long")
	// ErrTooManyClauses reports a rule that exceeds the clause limit.
	ErrTooManyClauses = errors.New("rule has too many clauses")
	// ErrRuleSyntax reports tokens that do not follow the rule grammar.
	ErrRuleSyntax = errors.New("invalid rule syntax")
	// ErrUnknownField reports a field that the rule language does not expose.
	ErrUnknownField = errors.New("unknown rule field")
	// ErrUnsupportedValue reports a value outside a field's allowed set.
	ErrUnsupportedValue = errors.New("unsupported rule value")
	// ErrRuleNotCompiled reports an attempt to evaluate an empty Rule.
	ErrRuleNotCompiled = errors.New("rule is not compiled")
)

type clause struct {
	field string
	value string
}

// Rule is a validated expression. Its clauses stay private after compilation.
type Rule struct {
	clauses []clause
}

// Event contains the fields exposed to the filter language.
type Event struct {
	Severity string
	Region   string
}

// CompileRule parses and validates one bounded rule expression.
func CompileRule(input string) (Rule, error) {
	if len(input) > maxRuleBytes {
		return Rule{}, ErrRuleTooLong
	}

	tokens := strings.Fields(input)
	if len(tokens) == 0 {
		return Rule{}, ErrRuleSyntax
	}

	clauses := make([]clause, 0, maxRuleClauses)
	for i := 0; i < len(tokens); {
		if len(clauses) == maxRuleClauses {
			return Rule{}, ErrTooManyClauses
		}
		if i+2 >= len(tokens) ||
			!isIdentifier(tokens[i]) ||
			tokens[i+1] != "==" ||
			!isIdentifier(tokens[i+2]) {
			return Rule{}, fmt.Errorf("%w near token %d", ErrRuleSyntax, i)
		}

		clauses = append(clauses, clause{
			field: tokens[i],
			value: tokens[i+2],
		})
		i += 3
		if i == len(tokens) {
			break
		}
		if tokens[i] != "&&" {
			return Rule{}, fmt.Errorf("%w near token %d", ErrRuleSyntax, i)
		}
		i++
		if i == len(tokens) {
			return Rule{}, fmt.Errorf("%w at end of input", ErrRuleSyntax)
		}
	}

	if err := validateClauses(clauses); err != nil {
		return Rule{}, err
	}
	return Rule{clauses: clauses}, nil
}

func isIdentifier(token string) bool {
	if token == "" || token[0] < 'a' || token[0] > 'z' {
		return false
	}
	for i := 1; i < len(token); i++ {
		c := token[i]
		if (c < 'a' || c > 'z') && (c < '0' || c > '9') && c != '_' {
			return false
		}
	}
	return true
}

func validateClauses(clauses []clause) error {
	for _, part := range clauses {
		switch part.field {
		case "severity":
			switch part.value {
			case "info", "warn", "error":
			default:
				return fmt.Errorf("%w %q for field %q", ErrUnsupportedValue, part.value, part.field)
			}
		case "region":
			switch part.value {
			case "apac", "emea", "amer":
			default:
				return fmt.Errorf("%w %q for field %q", ErrUnsupportedValue, part.value, part.field)
			}
		default:
			return fmt.Errorf("%w %q", ErrUnknownField, part.field)
		}
	}
	return nil
}

// Matches evaluates a compiled rule against one event.
func Matches(rule Rule, event Event) (bool, error) {
	if len(rule.clauses) == 0 {
		return false, ErrRuleNotCompiled
	}

	for _, part := range rule.clauses {
		var actual string
		switch part.field {
		case "severity":
			actual = event.Severity
		case "region":
			actual = event.Region
		}
		if actual != part.value {
			return false, nil
		}
	}
	return true, nil
}
~~~

`strings.Fields` gom các token được ngăn bởi khoảng trắng; parser sau đó chỉ chấp nhận đúng ba token của comparison và token `&&` giữa hai nhóm. Cả cú pháp lẫn tập field/giá trị đều đóng. `Rule` không cho caller sửa danh sách clause sau compile; zero value không được coi là rule khớp tất cả. Struct `Event` chỉ là dữ liệu. Parse, kiểm tra whitelist và quyết định match nằm trong các hàm của package.

Trong luồng dịch vụ, ta thường compile khi rule được tạo hoặc cập nhật cấu hình, rồi giữ Rule đã kiểm tra để lọc nhiều event. Như vậy không cần parse lại cùng chuỗi trên mỗi event. `CompileRule` chỉ kiểm tra cú pháp và miền field/value; dữ liệu `Event` vẫn cần được xác thực tại ranh giới nhận event theo hợp đồng riêng. Rule hợp lệ không chứng minh payload event đã hợp lệ.

Parser chạy tuyến tính trên token, nhưng chặn đầu vào 256 byte trước khi tokenize và giới hạn tối đa tám clause. Trong Go, `len` của string đếm byte, không đếm ký tự Unicode; ở đây giới hạn byte là chủ ý vì grammar chỉ nhận identifier ASCII. Giới hạn byte cũng đặt trần cho lượng input mà bước tokenize phải đọc. Ngôn ngữ phẳng này không có ngoặc hay đệ quy nên không thể tạo cây lồng sâu. Nếu sau này thêm nhóm lồng nhau, giới hạn độ sâu phải được kiểm tra trong lúc parse trước khi gọi đệ quy; giới hạn byte riêng lẻ không thay thế được giới hạn độ sâu. Đây là giới hạn của ví dụ, không phải hạn mức phù hợp cho mọi rule engine.

## Theo dấu một lần compile và một lần evaluate

Với input `severity == warn && region == apac`, CompileRule đọc lần lượt:

| Vị trí | Token | Diễn giải |
| --- | --- | --- |
| 0–2 | `severity`, `==`, `warn` | Một comparison: field severity bằng warn |
| 3 | `&&` | Muốn rule đúng thì phải kiểm tra tiếp |
| 4–6 | `region`, `==`, `apac` | Comparison thứ hai: field region bằng apac |

Sau parse, validator xác nhận `severity` và `region` nằm trong whitelist, còn `warn` và `apac` là giá trị được phép. Chỉ khi hai bước này thành công mới trả về Rule có thể đánh giá. `severity == warn &&` không thành Rule vì thiếu comparison sau dấu nối. `tenant == north` không thành Rule dù ba token đầu có đúng hình thức: field đó chưa được hỗ trợ.

Với event `{Severity: "warn", Region: "apac"}`, Matches so sánh clause đầu rồi clause thứ hai; cả hai đều đúng nên trả `true, nil`. Nếu chỉ đổi Severity thành `info`, clause đầu sai và hàm trả `false, nil` ngay. False là kết quả lọc bình thường, không phải lỗi. Nếu Rule là zero value, không có clause đã compile, hàm trả ErrRuleNotCompiled thay vì vô tình hiểu nó thành “chấp nhận mọi event”.

Ở đây ngôn ngữ định nghĩa AND từ trái sang phải và dừng ngay khi gặp điều kiện sai. Khi evaluator không có hàm gọi, lookup I/O, biến đổi state hay toán tử OR, ta có thể đọc hết các phép toán có thể xảy ra: tối đa tám lần so sánh chuỗi cho một event. Khi whitelist thay đổi, đó là thay đổi contract cần rà soát, không phải thêm field do chuỗi input tự yêu cầu.

## Rule hợp lệ vẫn cần ngân sách ở nơi thực thi

Giới hạn 256 byte và tám clause chặn một biểu thức đơn lẻ phình lớn. Chúng không giới hạn số event mà service nhận trong một batch. Một rule nhỏ vẫn có thể tạo tổng công việc lớn nếu worker đánh giá nó trên hàng triệu event, hoặc nếu mỗi lần match còn gọi thao tác đắt tiền. Ví dụ này không có các thao tác đắt đó, nhưng hệ thống sử dụng thật vẫn cần giới hạn batch/concurrency, deadline hoặc cancellation ở ranh giới xử lý phù hợp và giới hạn tốc độ nhận việc.

Ngôn ngữ này không chạy câu lệnh Go, không gọi hàm và không truy cập filesystem, database hay network. Vì vậy input rule chỉ chọn trong một tập field/value đã định trước. Đó là lý do không truyền input vào một cơ chế thực thi code tổng quát. Nếu sản phẩm cần regex, toán học, ngoặc hoặc DSL lớn, cần đánh giá grammar, parser, chi phí tính toán và giới hạn riêng trước khi mở rộng; thêm một token mới cũng thay đổi bề mặt mà người dùng có thể yêu cầu hệ thống thực hiện.

### Tự kiểm tra

Một rule có 8 comparison hợp lệ nhưng được áp dụng cho 2 triệu event. Hạn mức của bài này cho biết điều gì, và điều gì vẫn chưa được giới hạn?

**Gợi ý trả lời:** Rule nằm trong giới hạn clause của mỗi lần compile, và evaluator làm tối đa tám phép so sánh cho một event. Nhưng giới hạn đó không chặn 2 triệu lần gọi Matches: tổng số phép so sánh vẫn có thể lên tới 16 triệu. Worker hoặc lớp nhận batch phải giới hạn số event, concurrency hay tổng ngân sách xử lý; giới hạn cú pháp không tự giới hạn khối lượng dữ liệu được đánh giá.

## Khi nào nên dùng cách này?

Interpreter giúp biểu diễn và đánh giá một ngôn ngữ nhỏ mà ứng dụng cần; grammar có thể được mở rộng theo ý định của sản phẩm. Đổi lại, ứng dụng phải sở hữu parser, validator, quy tắc lỗi, compatibility của grammar và giới hạn tài nguyên. Nếu vài rule cố định đủ giải quyết vấn đề, các hàm policy rõ ràng có thể dễ đọc hơn một DSL. Nếu grammar đã lớn, đừng tiếp tục thêm nhánh vào parser thủ công chỉ vì nó đã tồn tại.

Rule là ngôn ngữ khai báo trong phạm vi nhỏ, không phải nơi chuyển business rule khỏi service để mọi chuỗi đều thành hợp lệ. Service vẫn quyết định caller nào được lưu/sử dụng rule, sự kiện nào được đánh giá và mỗi lần chạy có ngân sách bao nhiêu. Một biểu thức đúng cú pháp chỉ nói rằng nó được viết bằng grammar; nó chưa chứng minh người gửi có quyền dùng rule đó, event đã được xác thực hay cả batch sẽ chạy trong thời hạn mong muốn.

## Nguồn và bài tiếp theo

- *Head First Design Patterns*, 2nd Edition, Appendix “Leftover Patterns”, Interpreter, PDF pp.644–645.
- [Go language specification](https://go.dev/ref/spec) — cú pháp Go, EBNF và việc `len` của string đếm byte; grammar trong bài là grammar riêng của ví dụ, không phải grammar Go. Đặc tả hiện hành ghi phiên bản ngôn ngữ Go 1.27 tại ngày 27/11/2026.
- [`strings.Fields`](https://pkg.go.dev/strings#Fields) — tài liệu Go 1.27.4 xác nhận chuỗi được tách theo các dãy ký tự khoảng trắng.
- [Go release history](https://go.dev/doc/devel/release) — Go 1.27.4, phát hành ngày 10/11/2026, là bản ổn định hiện hành khi rà soát ngày 27/11/2026.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) và [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) — cách trình bày và rà code Go.
- Tiếp theo: [Mediator và nơi điều phối thành phần](/vi/notes/go/mediator-and-component-coordination/).

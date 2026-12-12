---
title: "**Template Method** và các bước biến đổi"
category: "Go"
tags: ["golang", "design-patterns", "template-method", "pipelines"]
description: "Giữ một quy trình quan trọng trong tầm kiểm soát, thay đúng những bước cần biến đổi bằng function và interface Go."
updated: 2026-11-27
translationKey: "go/template-method-and-function-pipelines"
---

Một đợt nhập dữ liệu cần đi qua ba bước: đọc tệp, kiểm tra từng dòng rồi lưu vào cơ sở dữ liệu. Thứ tự này có ý nghĩa: dòng chưa qua kiểm tra không được tới bước lưu. Nếu mỗi loại tệp tự viết cả ba bước, hai quy trình dễ lệch nhau. Nếu biến toàn bộ quy trình thành một callback tùy ý, người gọi có thể vô tình bỏ kiểm tra hoặc lưu trước khi parse xong.

Bài này dùng ý tưởng **Template Method** trong *Head First Design Patterns*, rồi chuyển nó sang cách tổ chức Go không cần kế thừa lớp. Ta sẽ lần theo công thức cà phê và trà của sách, xem một lớp cơ sở giữ thứ tự ra sao, rồi dựng pipeline parse → validate → persist bằng các function được truyền vào. Cuối bài, ta đổi một dòng dữ liệu để suy ra bước nào chạy và dữ liệu nào có thể đã thay đổi. Bạn nên biết [function](/vi/notes/go/functions/), [xử lý lỗi](/vi/notes/go/errors/) và [interface](/vi/notes/go/interfaces/).

Các đoạn Go là phần minh họa được suy luận, chưa chạy. Giả định là pipeline nhận một reader do caller mở; pipeline không đóng reader đó. Callback parse đọc reader, callback validate kiểm tra toàn bộ batch, callback persist là nơi duy nhất ghi dữ liệu. Ví dụ không tự tạo transaction hay bảo đảm thao tác lưu nguyên tử.

## Hai công thức khác tên bước nhưng cùng một khung

Sách nhắc cả hai đều có caffeine, rồi dùng công thức pha chế để tìm điểm chung trong thiết kế. Công thức cà phê là đun nước, pha cà phê, rót ra cốc, thêm đường và sữa. Công thức trà là đun nước, ngâm trà, rót ra cốc, thêm chanh. Hai lớp ban đầu tự điều khiển công thức riêng, nên `boilWater` và `pourInCup` bị lặp. Khi một quy trình chung đổi, phải tìm và sửa nhiều nơi.

| Vị trí trong công thức | Coffee | Tea | Có thể chia sẻ? |
| --- | --- | --- | --- |
| 1 | Đun nước | Đun nước | Có: `boilWater()` |
| 2 | Pha bột cà phê | Ngâm túi trà | Không: mỗi loại cần một cách pha |
| 3 | Rót vào cốc | Rót vào cốc | Có: `pourInCup()` |
| 4 | Thêm đường và sữa | Thêm chanh | Không: gia vị khác nhau |

Trong các class ban đầu, mỗi `prepareRecipe()` tự gọi bốn bước theo thứ tự của nó. Vì thế duplication không chỉ nằm ở hai method dùng chung; cả **quyền quyết định trình tự** cũng được sao chép giữa Coffee và Tea.

Lần trừu tượng đầu tiên đưa hai bước dùng chung lên lớp `CaffeineBeverage`, nhưng vẫn để `Coffee.prepareRecipe` và `Tea.prepareRecipe` tự xếp thứ tự. Cách này mới gom được vài thao tác; kiến thức về toàn bộ công thức vẫn bị chia đôi. Điểm mấu chốt là hai đồ uống không chỉ dùng vài hàm giống nhau: chúng dùng cùng một **thuật toán**, trong đó một số vị trí có cách thực hiện khác nhau.

Sách chuẩn hóa tên các bước biến đổi thành brew và `addCondiments`, rồi đặt cả trình tự vào `prepareRecipe` của lớp cơ sở:

~~~text
boilWater → brew → pourInCup → addCondiments
              ↑                    ↑
       do từng đồ uống       do từng đồ uống
~~~

`prepareRecipe` là **template method**: một method định nghĩa khung và thứ tự của thuật toán. brew và `addCondiments` là các bước trừu tượng mà lớp con bắt buộc cung cấp. `boilWater` và `pourInCup` là bước dùng chung do lớp cơ sở thực hiện. Lớp cơ sở gọi các bước con đúng thời điểm; lớp con không tự gọi ngược để dựng một công thức khác.

Đoạn Java sau cho thấy chính xác method nào là template và đâu là các điểm mở rộng:

~~~java
final void prepareRecipe() {
    boilWater();
    brew();
    pourInCup();
    addCondiments();
}

abstract void brew();
abstract void addCondiments();
~~~

Đây là trích đoạn các method, không phải một file Java độc lập. Trong sách, chúng nằm trong lớp `CaffeineBeverage`: lớp này cũng cài đặt `boilWater()` và `pourInCup()`, còn `Tea` và `Coffee` cài hai method biến đổi.

Trong sơ đồ pattern, các bước được template gọi thường được gọi là **primitive operations**. Chúng là đơn vị mà thuật toán cấp cao dùng để hoàn thành công việc; không có nghĩa mỗi bước phải là một thao tác máy móc nhỏ. brew và `addCondiments` là primitive operations trừu tượng. `boilWater` và `pourInCup` là concrete operations có cài đặt chung. Một template có thể trộn bước trừu tượng, bước cụ thể và hook.

Trong ví dụ Java, `prepareRecipe` được khai báo final, để lớp con không thể ghi đè và đổi thứ tự. Từ khóa đó bảo vệ một invariant của công thức, chứ không chỉ là cách viết. Khi đổi sang Go, ta không giả lập final hay lớp cơ sở. Ta giữ ý định tương đương bằng cách chỉ để một hàm điều phối sở hữu thứ tự; các bước thay đổi được truyền vào.

Một thao tác cụ thể trong lớp cơ sở vẫn có thể được lớp con ghi đè nếu cần biến thể; khai báo nó `final` sẽ khóa riêng bước đó. Vì vậy, `final` trên template bảo vệ thứ tự toàn quy trình, còn `final` trên thao tác cụ thể bảo vệ cách thực hiện của bước dùng chung.

## Vì sao gom toàn bộ thuật toán vào một nơi?

Khi mỗi subclass tự viết công thức, thêm đồ uống mới đồng nghĩa chép và duy trì cả quy trình. Khi thuật toán nằm trong một chỗ, thay thứ tự bước chỉ cần sửa nơi có quyền điều phối. Cùng lúc đó, subclass chỉ phải cung cấp các thao tác mà nó thực sự biết làm.

Gọi `prepareRecipe()` trên một đối tượng `Tea` cho thấy lớp chung và lớp con phối hợp thế nào:

| Bước trong template | Method được gọi | Phần cài đặt chạy | Việc xảy ra |
| --- | --- | --- | --- |
| 1 | `boilWater()` | `CaffeineBeverage` | Đun nước |
| 2 | `brew()` | `Tea` | Ngâm túi trà |
| 3 | `pourInCup()` | `CaffeineBeverage` | Rót trà vào cốc |
| 4 | `addCondiments()` | `Tea` | Thêm chanh |

Đối tượng vẫn là `Tea`, nên khi template gọi `brew()` hoặc `addCondiments()`, Java chọn phần cài đặt của `Tea`. Còn thứ tự gọi vẫn do `prepareRecipe()` ở lớp chung giữ. Đây là điểm quan trọng của lần chạy thử trong sách: template không tự biết cách ngâm trà, nhưng nó biết chính xác khi nào phải gọi bước đó.

Đổi lại, lớp cơ sở hiểu rõ thuật toán và phụ thuộc vào các điểm mở rộng. Đây không phải một chiều “không có phụ thuộc”; nó là cách đặt quyền kiểm soát: thành phần cấp cao quyết định **khi nào** gọi bước, còn implementation cấp thấp cung cấp **làm gì tại bước ấy**. Nếu các biến thể thật ra có thứ tự hoặc quy tắc khác nhau, ép chúng vào một template có thể che khuất khác biệt thay vì tái sử dụng đúng.

Sách khuyên phân biệt bước bắt buộc với bước tùy chọn. Một lớp con phải cài mọi method trừu tượng; vì vậy càng nhiều method trừu tượng, càng nhiều công việc cho mỗi biến thể. Gộp quá nhiều việc vào một bước lại làm mất khả năng thay riêng một phần. Chọn ranh giới theo những thay đổi có ý nghĩa, không theo từng dòng code.

## Hook mở một điểm tùy chọn, không trao quyền viết lại quy trình

Sách thêm `customerWantsCondiments` vào công thức. Hook có cài đặt mặc định và lớp con được chọn ghi đè hoặc giữ nguyên. Template gọi hook để quyết định có chạy bước thêm gia vị hay không. Trong phần trả lời câu hỏi cuối chương, sách nêu ba vai trò của hook: cho phép bỏ qua phần tùy chọn; cho biết một bước sắp hoặc vừa xảy ra để implementation phản ứng; hoặc trả một quyết định cho template.

Trong code Java của sách, hook mặc định trả về `true`, nên template thêm gia vị nếu lớp con không đổi quyết định. `CoffeeWithHook` ghi đè hook để hỏi người dùng; phần brew và condiments vẫn do lớp cà phê cài đặt như trước.

Hook khác bước trừu tượng ở nghĩa vụ. Bước trừu tượng là bắt buộc để thuật toán hoàn chỉnh. Hook có mặc định nên biến thể không phải tham gia. Cũng có thể khóa một method dùng chung để subclass không thay đổi nó; trong Java, sách minh họa method final cho cả template lẫn một thao tác cụ thể.

Hook có quyền càng lớn thì càng dễ làm lu mờ invariant. Nếu hook quyết định “bỏ validate”, nó không còn là một tùy chọn trang trí; nó đang sửa chính sách an toàn của quy trình. Một hook quan sát có thể chỉ nhận sự kiện như {Stage: "validated", Rows: 2} và ghi metric. Nó không nên nhận slice dữ liệu rồi được mô tả là “chỉ đọc”: slice trong Go vẫn có thể chia sẻ array nền và bị sửa. Khi cần callback can thiệp vào quyết định, hãy nêu rõ nó được phép đổi điều gì và ai chịu trách nhiệm nếu đổi đó làm hỏng invariant.

Trong ví dụ nhập dữ liệu bên dưới, parse, validate và persist đều là các bước bắt buộc. Không nên đặt validate thành hook mặc định no-op: khi một cấu hình quên đăng ký hook, dữ liệu không được kiểm tra nhưng vẫn có thể tới database.

Ví dụ hook đồ uống đọc câu trả lời từ terminal; khi đọc thất bại hoặc gặp EOF, code sách chọn mặc định “không thêm gia vị”. Đó là quyết định riêng của ví dụ, không phải quy tắc chung rằng lỗi input luôn đồng nghĩa với câu trả lời “không”. Trong service Go, nếu lỗi đọc câu trả lời làm thay đổi kết quả nghiệp vụ, hãy biểu diễn bằng (bool, error) thay vì âm thầm gộp “không” với “không đọc được”.

Test drive của chương cho người dùng trả lời “có” với trà nên chương trình thêm chanh; với cà phê, người dùng trả lời “không” nên template bỏ bước gia vị. Các bước còn lại vẫn chạy theo thứ tự ban đầu. Hook chỉ đổi nhánh tùy chọn đã được template chừa ra, không dựng lại toàn bộ quy trình.

## Dựng cùng một khung bằng callback trong Go

Go không có class kế thừa. Thay vì tạo một base type với các method abstract, service có thể giữ thứ tự trong method `Run` và nhận implementation của từng bước qua function value. Ta gọi các function này là **callback** vì pipeline gọi lại chúng tại đúng điểm của quy trình.

~~~go
package importer

import (
	"context"
	"errors"
	"fmt"
	"io"
)

var (
	ErrNilContext = errors.New("nil context")
	ErrNilSource  = errors.New("nil source")
	ErrMissingStep = errors.New("import step is not configured")
)

type Row struct {
	SKU      string
	Quantity int
}

type Batch struct {
	Rows []Row
}

type ValidatedBatch struct {
	Rows []Row
}

type Result struct {
	Inserted int
}

type ParseFunc func(context.Context, io.Reader) (Batch, error)
type ValidateFunc func(context.Context, Batch) (ValidatedBatch, error)
type PersistFunc func(context.Context, ValidatedBatch) (Result, error)

type ImportPipeline struct {
	parse    ParseFunc
	validate ValidateFunc
	persist  PersistFunc
}

func NewImportPipeline(parse ParseFunc, validate ValidateFunc, persist PersistFunc) ImportPipeline {
	return ImportPipeline{parse: parse, validate: validate, persist: persist}
}

func (p ImportPipeline) Run(ctx context.Context, source io.Reader) (Result, error) {
	if ctx == nil {
		return Result{}, ErrNilContext
	}
	if source == nil {
		return Result{}, ErrNilSource
	}
	if p.parse == nil || p.validate == nil || p.persist == nil {
		return Result{}, ErrMissingStep
	}
	if err := ctx.Err(); err != nil {
		return Result{}, err
	}

	batch, err := p.parse(ctx, source)
	if err != nil {
		return Result{}, fmt.Errorf("parse import: %w", err)
	}
	if err := ctx.Err(); err != nil {
		return Result{}, err
	}

	validated, err := p.validate(ctx, batch)
	if err != nil {
		return Result{}, fmt.Errorf("validate import: %w", err)
	}
	if err := ctx.Err(); err != nil {
		return Result{}, err
	}

	result, err := p.persist(ctx, validated)
	if err != nil {
		return Result{}, fmt.Errorf("persist import: %w", err)
	}
	return result, nil
}
~~~

`ImportPipeline` là service điều phối, không phải entity chứa nghiệp vụ. `Run` sở hữu thứ tự cố định. Function parse, validate và persist là điểm mở rộng bắt buộc; kiểu dữ liệu riêng `Batch` và `ValidatedBatch` làm rõ trạng thái tại ranh giới từng bước. Việc tạo hai kiểu không tự chứng minh batch hợp lệ: code trong cùng package vẫn có thể dựng `ValidatedBatch`, và field Rows vẫn có thể sửa. Invariant được giữ nhờ nơi lắp ghép đáng tin, validation thực sự, và không để những bước sau lách qua `Run`.

Hàm kiểm tra dependency trước khi đọc nguồn, nên cấu hình thiếu không tạo tác dụng phụ. Sau parse và validate, nó kiểm tra context trước khi sang bước tiếp. Lỗi được bọc bằng %w, giữ nguyên lỗi gốc cho caller dùng `errors.Is` hoặc `errors.As`. Nếu validate trả lỗi, dòng persist chưa được gọi; điều đó không nói gì về một lần lưu trước đó hoặc tác dụng phụ do callback khác tự tạo.

Kiểm tra source == nil bắt được interface nil thông thường. Một `io.Reader` có giá trị concrete là con trỏ nil vẫn có thể tạo ra interface khác nil; nếu caller truyền giá trị đó, callback parse có thể lỗi hoặc panic tùy implementation. Hợp đồng caller vẫn phải cấm đầu vào kiểu nil ấy, hoặc parser cụ thể phải xử lý nó. Tương tự, mọi dependency được truyền phải là implementation sử dụng được, không chỉ qua được phép so sánh nil.

Trong hệ thống thực, thường tạo pipeline ở composition root rồi giữ các dependency bất biến. Không thêm setter thay callback trên service dùng chung khi request đang chạy: một request có thể vô tình đi qua nửa quy trình bằng cấu hình cũ và nửa sau bằng cấu hình mới. Nếu cần nhiều kiểu import, tạo nhiều pipeline hoặc chọn một cấu hình hoàn chỉnh theo request trước khi bắt đầu `Run`.

## Theo dõi batch cụ thể qua ba bước

Giả sử file chứa:

~~~text
SKU,Quantity
BOOK-42,3
MUG-08,2
~~~

Parser chuyển hai dòng thành `Batch{Rows: []Row{{SKU: "BOOK-42", Quantity: 3}, {SKU: "MUG-08", Quantity: 2}}}`. Validator kiểm tra SKU không rỗng, SKU nằm trong danh mục được phép, và quantity lớn hơn 0. Nếu cả hai dòng hợp lệ, nó trả `ValidatedBatch` với cùng hai hàng. Persister nhận batch đó trong đúng lần gọi thứ ba và trả `Result{Inserted: 2}`. Quy trình này không đòi caller tự nhớ thứ tự ba lời gọi; `Run` điều khiển nó.

Giờ chỉ đổi quantity của MUG-08 từ 2 thành -2. Parser vẫn có thể đọc được cú pháp nên bước parse thành công. Validator phát hiện điều kiện quantity > 0 sai và trả lỗi ở hàng MUG-08. `Run` bọc lỗi thành validate import; đường điều khiển trả về trước khi gọi persist. Kết luận chính xác là callback persist của lần chạy này không được gọi. Ta chưa thể kết luận database hoàn toàn không đổi nếu parse/validate có side effect, hoặc nếu hệ thống có lần ghi trước đó. Thiết kế tốt giữ parse và validate thuần hoặc chỉ đọc; transaction/atomicity thuộc hợp đồng persistence.

Nếu thay điều kiện thành “chỉ BOOK-42 được phép”, cả file lại thất bại ở hàng MUG-08 dù quantity dương. Điều này cho thấy validation có nhiều quy tắc nhưng vẫn phải hoàn thành trước điểm persist. Nếu nghiệp vụ muốn bỏ qua từng hàng sai thay vì từ chối cả batch, đó là một thuật toán khác cần định nghĩa rõ output: tập hàng được chấp nhận, lỗi theo từng hàng và liệu một phần batch có được lưu hay không.

## Ai điều khiển, ai sở hữu tài nguyên và lỗi?

**Hollywood Principle** trong chương diễn đạt điều này như “đừng gọi chúng tôi, chúng tôi sẽ gọi bạn”. Thành phần cấp cao giữ luồng chính; thành phần cấp thấp tham gia tại các điểm được gọi. Trong pipeline, `Run` quyết định lúc nào gọi parser, validator, persister và lúc nào dừng. Callback không nên gọi ngược vào pipeline để điều khiển thứ tự mới.

Điều đó liên hệ với Dependency Inversion Principle nhưng không đồng nghĩa với nó. **Template Method** là kỹ thuật tổ chức một thuật toán quanh các bước thay thế. **Hollywood Principle** mô tả hướng gọi và quyền điều khiển trong framework. DIP là nguyên tắc tổng quát hơn về hướng phụ thuộc vào abstraction. Dùng function callback không tự động làm kiến trúc tuân thủ DIP: abstraction cần thuộc về phía đang cần capability, và dependency cụ thể phải được lắp đúng ranh giới.

Sơ đồ Java trong chương minh họa một lựa chọn dependency cụ thể: client làm việc với kiểu `CaffeineBeverage`, thay vì phụ thuộc vào từng lớp `Tea` hoặc `Coffee`. Lớp con cung cấp chi tiết, còn lớp chung gọi chúng khi cần. Đây là cách giảm các phụ thuộc trực tiếp trong ví dụ đó; chỉ thêm callback vào Go chưa đủ để chứng minh một thiết kế tuân theo DIP.

Chương không biến Hollywood thành lệnh cấm thành phần cấp thấp gọi bất cứ method nào thuộc tầng cao. Trong kế thừa, một method được thừa hưởng vẫn có thể gọi override như một phần template. Điều cần tránh là tạo phụ thuộc vòng tường minh khiến các tầng rối vào nhau và khó lần theo.

Ownership cần được nêu riêng. Caller mở source và vẫn sở hữu việc đóng nó; pipeline chỉ đọc. Parser có thể tạo tài nguyên tạm của nó thì parser phải đóng tài nguyên ấy. Persister quản lý transaction/database resource theo hợp đồng repository của nó. Pipeline giữ context để truyền deadline và cancellation, nhưng mỗi callback cũng phải tôn trọng context trong I/O của chính mình. Việc truyền context không tự hủy một lệnh database nếu driver hoặc callback bỏ qua nó.

Pipeline dừng khi một bước trả lỗi. Nó không tự retry: retry parse có thể không an toàn với reader đã tiêu thụ, retry validation thường vô ích nếu input không đổi, và retry persist có thể nhân đôi ghi nếu thao tác không idempotent. Muốn retry phải xác định operation identity, trạng thái đã biết và bảo đảm của persistence. Đây là quyết định riêng, không phải hệ quả tự động của **Template Method**.

Lỗi từ persister còn có thể để lại kết quả chưa biết. Database có thể đã commit nhưng response bị mất; caller chỉ thấy timeout không thể kết luận dữ liệu chưa ghi. Persister cần công bố cách dùng transaction, idempotency key hoặc truy vấn trạng thái nếu nghiệp vụ cần biết kết quả sau timeout. `Run` chỉ giữ thứ tự và truyền lỗi; nó không thể tự hoàn tác một tác dụng phụ đã xảy ra.

## Khi nào dùng function, interface hay một pipeline khác?

Function hợp lý khi một bước chỉ cần một lời gọi, đầu vào/đầu ra đủ mô tả hợp đồng và không cần vòng đời riêng. Một named function type như `ValidateFunc` giúp chữ ký có tên và truyền callback dễ dàng. Nếu implementation cần cấu hình hoặc state, closure có thể capture dependency, nhưng nên đặt nó ở nơi lắp ghép chứ không giấu một service dài hạn bên trong closure khó tìm.

Interface hợp lý khi capability có ý nghĩa ở ranh giới, có nhiều method liên quan hoặc cần implementation mang state với contract được đặt tên. Go thỏa interface ngầm qua method set. Đừng tạo interface chỉ để mỗi function có thêm một method wrapper; cũng đừng tạo một function cho việc cần một nhóm hành vi có vòng đời.

Nếu mỗi workflow chỉ khác một chính sách thay thế được lúc chạy và toàn bộ thuật toán nằm trong từng strategy, composition/**Strategy** có thể rõ hơn. Nếu thứ tự chung phải được giữ nhưng một số bước khác nhau, pipeline điều phối với callback gần ý định **Template Method** hơn. Nếu mỗi loại nhập có thứ tự, trạng thái trung gian và lỗi khác hẳn nhau, một interface workflow hoặc nhiều use case tách biệt có thể trung thực hơn việc nhồi mọi loại vào cùng template.

Sách cũng phân biệt hai pattern qua ví dụ sorting: **Strategy** chứa một thuật toán thay thế được; **Template Method** giữ thuật toán chính nhưng nhờ một thao tác bên ngoài hoàn thiện bước còn thiếu. Với Java `Arrays.sort`, sách giải thích ràng buộc của array khiến thuật toán dùng một static method và yêu cầu phần tử cung cấp compareTo; tác giả xem đó là biến thể “trong tinh thần” **Template Method**, không phải cấu trúc lớp con nguyên mẫu. Nó cũng gợi nhớ **Strategy** vì dùng đối tượng được compose, nên nhãn pattern không phải phép phân loại tuyệt đối.

Cuộc đối thoại trong chương làm rõ đánh đổi: **Template Method** giữ thuật toán và phần code chung ở một nơi, thường cần ít đối tượng hơn, nhưng buộc biến thể phụ thuộc vào các bước lớp cha gọi và chủ yếu mở rộng qua kế thừa. **Strategy** để mỗi implementation có thể chứa cả thuật toán, cho client thay lựa chọn lúc chạy và tách các thuật toán bằng composition; đổi lại, caller/dependency phải chọn implementation, thường có thêm object và delegation. Nếu chỉ một bước trong thuật toán cần thay, **Template Method** tránh chép các bước còn lại. Nếu toàn bộ cách giải quyết thay đổi hoặc cần đổi độc lập, **Strategy** thường đúng ý hơn.

## Ý tưởng “trong tự nhiên” và bản dịch sang Go

Sách dùng `InputStream.read(byte[], off, len)` để cho thấy một method cấp cao có thể dựa vào bước primitive `read()` do subclass hiện thực. Với `AbstractList`, `subList()` dựa trên `get()` và `size()` mà custom list cung cấp; sơ đồ còn chỉ ra các hành vi như `iterator` và `hashCode` có thể được xây từ những thao tác nền ấy. `JFrame` đi qua `update()` rồi gọi `paint()` trong quy trình hiển thị; subclass có thể vẽ thêm trong hook và gọi `super.paint(graphics)` để giữ phần vẽ sẵn của framework. Những ví dụ này khác nhau về cấu trúc nhưng cùng một ý: framework chọn thời điểm gọi, implementation cung cấp một phần công việc.

Trang 347 làm ví dụ `AbstractList` cụ thể hơn. `MyStringList` kế thừa `AbstractList<String>` nhưng giữ dữ liệu trong `String[] myList`; lớp tự cài `get(index)` và `size()`, đồng thời có `set(index, item)` để thay phần tử và trả lại giá trị cũ. Với danh sách `["Mallard Duck", "Redhead Duck", "Rubber Duck", "Decoy Duck"]`, lời gọi `subList(2, 3)` lấy đúng một phần tử bắt đầu ở chỉ mục 2: `Rubber Duck`. Chỉ mục đầu được lấy, chỉ mục cuối không được lấy. `AbstractList` dùng các thao tác nền để cung cấp hành vi chung, nên code gọi `List` không phải phụ thuộc vào cách lưu bằng mảng.

Ví dụ Java cụ thể trong chương tạo `MyFrame` bằng cách kế thừa `JFrame`. `paint(Graphics)` gọi `super.paint(graphics)` rồi vẽ dòng `I rule!!` tại tọa độ `(100, 100)`. Mã khởi tạo đặt khung 300 × 300 và hiện nó lên màn hình; còn việc khi nào gọi `paint` vẫn thuộc luồng cập nhật của Swing.

Go có các API diễn đạt điểm mở rộng mà không kế thừa lớp. `sort.Interface` yêu cầu `Len`, `Less`, `Swap`; package sort điều khiển sắp xếp và gọi các phép so sánh/hoán đổi đó. `slices.SortFunc` nhận comparator function và áp dụng cho slice; từ Go 1.21 có package `slices`. Comparator phải xác định thứ tự yếu nghiêm ngặt; nếu nó mâu thuẫn, kết quả không có ý nghĩa đúng đắn. `http.HandlerFunc` là một kiểu function có method `ServeHTTP`, nên function có thể thỏa một interface mà không tạo struct adapter riêng.

Ở ví dụ Java, `Arrays.sort` tạo bản sao phụ, rồi helper merge sort sắp xếp và hỏi từng phần tử qua `Comparable.compareTo`. Array không thể được subclass như một class thông thường, nên static method giúp gọi thuật toán trên nhiều array khác nhau; các phần tử cung cấp phép so sánh. Điều này đổi inheritance lấy composition/contract bên ngoài: tiện khi dùng với nhiều kiểu, nhưng so sánh trở thành trách nhiệm của kiểu phần tử. Trong Go, `sort.Interface` tách phép so sánh và hoán đổi khỏi thuật toán; `slices.SortFunc` nhận comparator ngay tại call site. Comparator cần một thứ tự nhất quán; API `slices.SortFunc` không ổn định, nên nếu các phần tử bằng nhau phải giữ nguyên thứ tự đầu vào, dùng `slices.SortStableFunc`.

Đàn vịt minh họa cách quy tắc so sánh tạo ra thứ tự: sáu con có cân nặng lần lượt 8, 2, 7, 2, 10 và 2 pound. Mỗi `Duck` triển khai `Comparable<Duck>` và dùng `compareTo` để so sánh cân nặng, trả số âm, 0 hoặc số dương khi con vịt hiện tại nhẹ hơn, bằng hoặc nặng hơn con kia. Sau `Arrays.sort`, sách in thứ tự cân nặng 2, 2, 2, 7, 8, 10; ba con cùng cân nặng xuất hiện theo thứ tự Dewey, Louie, Huey trong lần chạy minh họa. Thuật toán gọi so sánh giữa các phần tử rồi tự quyết định khi nào đổi vị trí; vịt chỉ cung cấp quy tắc so sánh.

Trang mô phỏng sorting bắt đầu từ cặp đầu tiên trong mảng:

| Bước | Thao tác | Kết quả |
| --- | --- | --- |
| 1 | `Daffy.compareTo(Dewey)` so sánh 8 với 2 | Trả số dương vì Daffy nặng hơn |
| 2 | Thuật toán sort dùng kết quả để quyết định đổi vị trí hai phần tử | Logic sắp xếp quyết định vị trí; Duck chỉ trả kết quả so sánh |

Đây là một lát cắt để thấy ai làm gì, không phải trace đầy đủ của mọi lần so sánh. Trang trước trình bày `Arrays.sort` tạo mảng phụ rồi gọi `mergeSort`, nhưng cố ý lược phần lớn code; sơ đồ sau rút gọn việc so sánh và đổi vị trí để làm rõ ranh giới giữa quy tắc so sánh và thuật toán. Không thể suy ra toàn bộ thứ tự merge chỉ từ sơ đồ ngắn đó.

~~~go
package sorting

import (
	"cmp"
	"slices"
)

type Job struct {
	Name     string
	Priority int
}

func sortJobs() {
	jobs := []Job{
		{Name: "low", Priority: 1},
		{Name: "urgent", Priority: 9},
		{Name: "normal", Priority: 4},
	}

	slices.SortFunc(jobs, func(a, b Job) int {
		return cmp.Compare(a.Priority, b.Priority)
	})
}
~~~

Kết quả là low, normal, urgent: comparator định nghĩa thứ tự ưu tiên tăng dần và hàm sửa slice tại chỗ. Nếu hai công việc cùng độ ưu tiên, phép sắp xếp không ổn định này không hứa giữ nguyên thứ tự tương đối ban đầu. Ví dụ cần Go 1.21 trở lên.

Đây là các ví dụ giống về quyền điều khiển, không phải cùng một cấu trúc kế thừa của sách. Trong Go, hãy tìm xem ai giữ vòng lặp/thuật toán, callback hoặc interface nào được gọi ở đâu, và lời hứa nào phải luôn đúng. Cấu trúc gọi đó quan trọng hơn việc gắn nhãn pattern.

## Bài tập chương và những gì cần rút ra

Ở phần thiết kế đầu chương, người đọc được yêu cầu tự vẽ sơ đồ lớp sau lần trừu tượng đầu tiên và sau khi đưa `prepareRecipe` lên lớp chung. Lời giải sau cùng có `CaffeineBeverage` giữ `prepareRecipe`, `boilWater`, `pourInCup`; `Coffee` và `Tea` cung cấp brew, `addCondiments`. Quan trọng là biết vì sao lần vẽ đầu chưa đủ: nó gom method giống nhau nhưng chưa gom trình tự thuật toán.

Phần ghép pattern hỏi ai làm gì: **Template Method** để subclass cài các bước; **Strategy** bọc các thuật toán thay thế và delegate tới lựa chọn; **Factory Method** để subclass quyết định lớp cụ thể được tạo. Sách gọi **Factory Method** là một specialization của **Template Method** vì primitive operation được chuyên biệt hóa để tạo object; khi dùng Go, composition root hoặc factory function thường biểu đạt lựa chọn tạo object mà không cần ép quan hệ kế thừa. Chương cũng nhắc **Observer** như một pattern khác có thể thể hiện “Hollywood”: framework phát sự kiện rồi gọi subscriber, còn subscriber không cần điều khiển vòng đời phát sự kiện.

Test drive sorting đưa sáu con vịt `{Daffy: 8, Dewey: 2, Howard: 7, Louie: 2, Donald: 10, Huey: 2}` vào `Arrays.sort`; mỗi vịt triển khai `Comparable` để định nghĩa thứ tự theo cân nặng, còn vòng sort thực hiện so sánh và đổi chỗ. Câu hỏi kèm theo yêu cầu cân nhắc static method, composition với `Comparable`, giới hạn không thể subclass array, và lý do ví dụ chỉ “theo tinh thần” **Template Method**. Lời giải của sách: pattern không nhất thiết giữ nguyên sơ đồ kinh điển khi ràng buộc ngôn ngữ khác; thuật toán chính vẫn còn ở `Arrays.sort`, trong khi phần so sánh được hoãn sang đối tượng phần tử.

Các câu ôn tập còn nhấn mạnh: method trừu tượng là bắt buộc, hook là tùy chọn; ít bước mịn hơn nghĩa là ít điểm extension hơn; hook có thể báo trước/sau một bước hoặc đưa một quyết định cho template; pattern thực tế không nhất thiết giống sơ đồ sách. Lời giải câu hỏi về **Template Method** so với **Strategy** dùng hai tiêu chí: ai giữ toàn thuật toán và implementation thay đổi qua inheritance hay composition. Khi Java array không thể được subclass, `Arrays.sort` nhận `Comparable` ở phần tử thay cho yêu cầu lớp con. Prompt tìm pattern chuyên biệt tạo object có đáp án **Factory Method**.

Ô chữ cuối chương gom các thuật ngữ và câu trả lời sau: Huey, Louie và Dewey nặng **two** pounds; template method thường ở abstract class; chương cho thêm caffeine; subclass phải cài bước abstract; hook Swing là `paint`; `AbstractList` có template `subList`; Java sort được mô tả là merge sort; **Template Method** dùng inheritance để trì hoãn bước; “don’t call us, we’ll call you” là **Hollywood Principle**; **Strategy** dùng composition. Phần dọc nhắc `Coffee` and `Tea`, **Factory Method** là specialization, template mô tả algorithm, **Strategy** là pattern “big-headed”, hook điều khiển bước optional, Starbuzz là quán cà phê trong sách, Java `Arrays.sort` là static method và một method trống/có mặc định là hook. Toolbox đặt các ý này cạnh thẻ OO Basics (abstraction, encapsulation, polymorphism, inheritance) và các nguyên tắc thiết kế đã học (đóng gói phần biến đổi, ưu tiên composition, dùng interface, giảm coupling, mở rộng mà hạn chế sửa, phụ thuộc vào abstraction, chỉ gọi các cộng sự trực tiếp và để framework điều phối) cùng nhóm pattern trước đó như **Observer**, Decorator, Abstract Factory, Singleton, Command, Adapter và Facade. Bài tập chương còn hỏi về **Factory Method**, **Observer** và các pattern khác; **Observer** là một ví dụ về callback do framework điều khiển. Hiểu mối quan hệ giữa các ý quan trọng hơn nhớ đáp án ô chữ.

## Tự kiểm tra

Một pipeline nhập bắt buộc parse, kiểm tra quyền truy cập, validate dữ liệu rồi persist. Nhóm muốn cho từng importer tự cấu hình hook skipAuthorization() trả về true để bỏ kiểm tra quyền. Hook đó còn là điểm mở rộng an toàn không? Nếu `ValidateFunc` trả lỗi ở dòng 4, liệu ta được khẳng định database không đổi? Trả lời hai câu này bằng cách chỉ ra ai điều khiển bước, invariant nào được bảo vệ và nơi nào thực sự chịu trách nhiệm ghi.

**Giải thích:** Không nên biến kiểm tra quyền thành hook no-op hoặc hook tùy chọn nếu pipeline dựa vào nó để bảo đảm người gọi có quyền nhập. Quyền truy cập là bước bắt buộc và cần fail closed; nếu use case khác được miễn quyền, hãy tạo policy rõ tên, có chủ thể được phép và được kiểm soát ở ranh giới tin cậy. Khi validate trả lỗi trước persist, ta biết persist callback của lần chạy đó chưa được gọi. Nhưng chỉ từ đó không suy ra database không đổi tuyệt đối: callback khác có thể có side effect hoặc lần chạy trước có thể đã ghi. Với thiết kế trên, parse/validate nên không ghi và transaction/persistence phải công bố phạm vi atomicity riêng.

## Tài liệu đối chiếu

- *Head First Design Patterns*, 2nd Edition, Chương 8, PDF pp.315–353: coffee/tea, lần trừu tượng đầu, template method, primitive operations, hooks, **Hollywood Principle**, DIP, sorting, Swing, `AbstractList`, so sánh **Strategy**, **Factory Method**, exercises, crossword và toolbox. PDF p.354 trống.
- [Go specification: Function types](https://go.dev/ref/spec#Function_types) — chữ ký và giá trị function.
- [Effective Go: interfaces and other types](https://go.dev/doc/effective_go#interfaces-and-other-types) — interface ngầm và HandlerFunc.
- [Go Code Review Comments: Contexts](https://go.dev/wiki/CodeReviewComments#contexts) — truyền context rõ qua lời gọi.
- [Google Go Style Guide: Interfaces](https://google.github.io/styleguide/go/decisions.html#interfaces) — đặt interface theo capability cần dùng.
- [sort.Interface](https://pkg.go.dev/sort#Interface) — hợp đồng so sánh và hoán đổi của package sort.
- [slices.SortFunc](https://pkg.go.dev/slices#SortFunc) và [Go 1.21 release notes](https://go.dev/doc/go1.21#slices) — comparator, quy tắc thứ tự và phiên bản có package `slices`.

Tài liệu package Go và hợp đồng sort được kiểm tra lại ngày 27/11/2026 trên Go 1.27.4; các API `slices` trong ví dụ cần Go 1.21 trở lên.


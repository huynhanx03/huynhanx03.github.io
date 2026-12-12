---
title: "Bridge và hai chiều thay đổi độc lập"
category: "Go"
tags: ["golang", "design-patterns", "bridge", "composition"]
description: "Hiểu Bridge qua hai trục báo cáo và nơi lưu, cách ghép chúng bằng composition trong Go, và khi nào chi phí của pattern không đáng bỏ ra."
updated: 2026-11-27
translationKey: "go/bridge-and-implementation-variation"
---

Một hệ thống cần xuất báo cáo doanh thu và báo cáo tồn kho. Hôm nay cả hai được ghi thành file; sau này một khách hàng muốn lưu lên object storage, còn hệ thống nội bộ cần ghi vào kho khác. Nếu ta tạo riêng một lớp cho từng cặp — `SalesReportToDisk`, `SalesReportToObjectStore`, `InventoryReportToDisk`, `InventoryReportToObjectStore` — số kiểu sẽ tăng theo từng loại báo cáo nhân với từng nơi lưu.

Đây là tình huống mà Bridge có thể hữu ích. Chương phụ lục của *Head First Design Patterns, Second Edition* giới thiệu Bridge qua remote control và TV: giao diện remote có thể đổi độc lập với các mẫu TV mà nó điều khiển. Trong Go, ta thường diễn tả quan hệ đó bằng interface và composition thay vì hai cây lớp kế thừa.

Phụ lục gọi đây là các pattern GoF chính thức nhưng ít được dùng hơn những pattern đã học trước đó; chúng vẫn hữu ích khi tình huống thật sự phù hợp. Đây là chuyến nhìn tổng quan, không phải lời mời lắp pattern vào mọi hệ thống: nhận ra một pattern không có nghĩa là phải áp dụng nó ở mọi nơi.

Bạn nên biết [interface trong Go](/vi/notes/go/interfaces/), [composition](/vi/notes/go/composition/) và [cách nối dependency qua interface consumer](/vi/notes/go/consumer-interfaces-and-dependency-wiring/). Bridge cũng nối tiếp cách các pattern phối hợp trong bài [Ghép pattern và vai trò controller](/vi/notes/go/compound-patterns-and-controller-design/).

## Vấn đề không nằm ở số implementation, mà ở hai trục cùng thay đổi

Hãy tách yêu cầu thành hai câu hỏi:

1. **Ta đang tạo loại báo cáo nào?** Ví dụ: tổng kết doanh thu hoặc ảnh chụp tồn kho.
2. **Ta lưu báo cáo ở đâu?** Ví dụ: file cục bộ hoặc object storage.

Nếu mỗi loại báo cáo phải biết cách ghi vào từng backend, hai quyết định bị dính vào nhau. Khi thêm một báo cáo hoặc backend, ta phải thêm lớp cho từng cặp. Bridge giữ hai chiều này thành hai hợp đồng riêng rồi ghép chúng tại nơi sử dụng.

| Trục | Ví dụ implementation | Việc nó quyết định |
| --- | --- | --- |
| Loại báo cáo | `SalesSummaryPlan`, `InventorySnapshotPlan` | Dữ liệu nào cần lấy và nội dung báo cáo được tạo ra sao |
| Nơi lưu | `FileReportStore`, `ObjectReportStore` | Báo cáo đã tạo được ghi đi đâu và bằng cách nào |

Hai trục có thể tạo ra nhiều cặp hợp lệ. Với hai loại báo cáo và hai nơi lưu, ta có bốn cách kết hợp. Bridge hướng tới việc thêm một loại báo cáo mà không phải viết lại mọi backend, hoặc thêm backend mà không sửa từng loại báo cáo.

## Bridge trong sách: remote và TV có hai họ implementation

Trong ví dụ của sách, `RemoteControl` là **abstraction**: nó đưa ra các thao tác như bật, tắt và đổi kênh. Các remote cụ thể có thể thêm cách điều khiển khác, chẳng hạn next/previous channel. Nhưng giao diện remote còn đang được cải tiến theo phản hồi người dùng.

`TV` là **implementor**: nó cung cấp các thao tác nền tảng mà remote cần để điều khiển thiết bị. Sony, RCA và các mẫu khác có thể thực hiện contract này theo cách riêng. Remote giữ một tham chiếu tới TV — quan hệ *has-a* tạo nên cây cầu. Mỗi phương thức trên abstraction được triển khai bằng cách gọi implementor thích hợp.

Cấu trúc có hai chiều:

~~~text
RemoteControl                  TV
  ├── BasicRemote                ├── SonyTV
  └── AdvancedRemote             └── RCATV
          │                           ▲
          └──── giữ một tham chiếu ───┘
~~~

Nếu chỉ tạo một lớp remote cho mỗi model TV, thay đổi giao diện remote sẽ phải lặp lại ở nhiều lớp. Nếu chỉ tạo một `RemoteControl` chung rồi nhồi điều kiện `if Sony`, `if RCA` vào từng thao tác, abstraction lại phụ thuộc vào chi tiết của mọi thiết bị. Bridge đặt điểm nối ở một contract: remote gọi hành vi TV cần dùng, không cần biết model cụ thể.

“Abstraction” và “implementor” ở đây là tên hai vai trò trong pattern. Implementor không có nghĩa là một lớp con cụ thể; contract của nó nằm giữa các concrete implementation và abstraction.

## Chuyển cấu trúc đó sang Go bằng composition

Go không có kế thừa lớp. Ta có thể biểu diễn hai trục báo cáo bằng một contract tạo nội dung và một contract lưu nội dung. `ReportExporter` là phần ghép chúng lại: nó giữ loại báo cáo cần tạo cùng backend cần ghi.

~~~go
package reports

import (
	"context"
	"fmt"
)

type ReportDocument struct {
	Name string
	Body []byte
}

type ReportPlan interface {
	Build(context.Context) (ReportDocument, error)
}

type ReportStore interface {
	Save(context.Context, ReportDocument) error
}

type ReportExporter struct {
	plan  ReportPlan
	store ReportStore
}

func NewReportExporter(plan ReportPlan, store ReportStore) ReportExporter {
	return ReportExporter{plan: plan, store: store}
}

func (e ReportExporter) Export(ctx context.Context) error {
	document, err := e.plan.Build(ctx)
	if err != nil {
		return fmt.Errorf("build report: %w", err)
	}
	if err := e.store.Save(ctx, document); err != nil {
		return fmt.Errorf("save report: %w", err)
	}
	return nil
}
~~~

`ReportDocument` chỉ mang dữ liệu. Những implementation của `ReportPlan` nằm trong phần ứng dụng tạo báo cáo; chúng quyết định nội dung cần tạo. `FileReportStore` và `ObjectReportStore` thực hiện contract lưu trữ. `ReportExporter` điều phối hai phía mà không tự biết cách truy vấn từng báo cáo hay cách ghi từng backend.

Ở composition root, ta chọn một cặp:

~~~text
ReportExporter(
    plan  = SalesSummaryPlan,
    store = FileReportStore,
)
~~~

Khi đổi sang `ObjectReportStore`, `SalesSummaryPlan` vẫn tạo cùng `ReportDocument`; chỉ dependency lưu trữ thay đổi. Khi thêm `InventorySnapshotPlan`, backend hiện có vẫn nhận cùng contract. Đây là điểm quan trọng: kế hoạch tạo báo cáo không cần biết nơi lưu, còn nơi lưu không cần biết cách tính báo cáo.

Trong dự án thật, `SalesSummaryPlan` nên đặt ở package application/service nếu nó đọc dữ liệu và áp dụng quy tắc tạo báo cáo. Không đặt truy vấn, tính toán hay điều phối vào `ReportDocument` chỉ để có một object theo sơ đồ pattern. Interface `ReportStore` được khai báo tại nơi `ReportExporter` tiêu thụ hành vi đó; Go cho phép implementation đáp ứng interface ngầm thông qua method set.

## Truy vết một lần xuất và một thay đổi

Giả sử hệ thống cần tạo tổng kết doanh thu tháng 10. Khi gọi `Export(ctx)`:

1. `ReportExporter` gọi `Build(ctx)` trên kế hoạch doanh thu.
2. Nếu việc đọc hoặc dựng dữ liệu lỗi, lỗi được bọc với ngữ cảnh `build report` và backend lưu trữ chưa được gọi.
3. Nếu tạo thành công, `ReportPlan` trả một `ReportDocument` có tên và nội dung.
4. `ReportExporter` truyền document và cùng `context` sang `ReportStore.Save`.
5. Nếu nơi lưu lỗi, lỗi được bọc là `save report` rồi trả cho caller; method không báo thành công giả.

Thay đổi điều kiện: trước đây báo cáo được ghi vào file trên máy chạy ứng dụng; nay cần ghi vào object storage. Ở composition root, thay `FileReportStore` bằng `ObjectReportStore`. Luồng tạo dữ liệu và nội dung báo cáo không đổi. Ngược lại, nếu thêm báo cáo tồn kho, chỉ chọn `InventorySnapshotPlan`; implementation lưu trữ không cần biết báo cáo nào đang dùng nó.

Sự độc lập này có điều kiện. Cả hai phía phải thống nhất về contract `ReportDocument`. Nếu mỗi backend đòi hỏi một cấu trúc hoặc định dạng khác nhau, hoặc một báo cáo chỉ có nghĩa khi dùng đúng một backend, thì chúng chưa thực sự biến đổi độc lập. Bridge không xóa phụ thuộc; nó đặt phụ thuộc vào một seam chung để ta thấy và quản lý nó.

## Phân biệt Bridge với Adapter, Strategy và Factory

| Pattern | Câu hỏi nó trả lời | Khác Bridge ở điểm nào? |
| --- | --- | --- |
| **Adapter** | Làm sao dùng một API có sẵn với contract mà client đang cần? | Adapter khớp hai API không tương thích, thường sau khi cả hai phía đã tồn tại. Bridge tạo ranh giới cho hai chiều thay đổi độc lập ngay trong thiết kế. |
| **Strategy** | Có thể thay thuật toán nào trong một ngữ cảnh ổn định? | Strategy thường thay một hành vi — ví dụ cách định dạng — mà không nhất thiết phải có hai họ abstraction và implementation cùng mở rộng. |
| **Abstract Factory** | Làm sao tạo các đối tượng tương thích thuộc cùng một họ? | Factory chọn và tạo implementation; Bridge giữ hai contract tách biệt trong lúc sử dụng. Factory vẫn có thể tạo cặp Bridge phù hợp. |
| **Bridge** | Làm sao để hai chiều thay đổi không tạo thành tích Descartes các lớp? | Abstraction nắm implementor qua contract; hai bên được phát triển và kết hợp độc lập. |

Một interface `ReportStore` đơn lẻ chưa tự động biến thiết kế thành Bridge. Nếu chỉ có một loại báo cáo và duy nhất thứ có thể thay đổi là backend, dependency đó có thể chỉ là một interface consumer hoặc một Strategy đủ dùng. Bridge có giá trị khi cả hai phía thật sự có nhiều implementation và chúng cần kết hợp linh hoạt.

## Chi phí và giới hạn của chiếc cầu

Bridge thường thêm ít nhất một contract, một điểm ghép và nhiều kiểu cần hiểu. Lợi ích là tránh lặp lại tích các lớp khi cả hai chiều đều biến đổi. Phụ lục nêu hệ thống đồ họa và cửa sổ chạy trên nhiều nền tảng như một bối cảnh phù hợp: cùng một abstraction cần làm việc với các implementation theo nền tảng. Đây là ví dụ về hai trục thay đổi, không phải lý do tự động đưa Bridge vào mọi ứng dụng đa nền tảng. Hãy nhìn vào ma trận thay đổi dự kiến, không chỉ đếm số interface:

- Nếu có nhiều loại báo cáo và nhiều backend độc lập, các cặp được ghép tại composition root giúp giảm sửa chéo.
- Nếu số cặp rất ít, ổn định và mỗi cặp có hành vi riêng, một vài kiểu cụ thể có thể dễ đọc hơn.
- Nếu một backend cần dữ liệu mà `ReportDocument` không biểu đạt được, hãy mở rộng hoặc tách contract có chủ đích; đừng nhét nhánh kiểm tra backend vào mọi báo cáo.
- Nếu loại báo cáo quyết định transaction, retention hoặc permission riêng của backend, hai trục có thể không độc lập. Khi đó cần chỉ rõ quy tắc chung và điểm tích hợp, không giả vờ rằng một interface đã giải quyết coupling.

Một dấu hiệu tốt của Bridge là thêm một implementation ở một phía không buộc ta sửa toàn bộ phía kia. Một dấu hiệu xấu là mỗi cặp vẫn cần một nhánh đặc biệt ở mọi bước; contract chung khi đó chưa đủ biểu đạt sự khác nhau.

## Các pattern khác trong phụ lục có bài riêng

Bridge là pattern được giải sâu trong bài này. Phụ lục giới thiệu các pattern GoF chính thức được dùng ít thường xuyên hơn những pattern đã học, ở mức tổng quan; chúng vẫn đáng dùng khi bối cảnh phù hợp. Phần còn lại đã được chia tới các bài tương ứng để mỗi bài giữ trọng tâm riêng:

| Pattern | Vấn đề chính trong ví dụ của sách | Bài trong lộ trình |
| --- | --- | --- |
| Builder | Tạo sản phẩm phức tạp qua nhiều bước có thể thay đổi | [Builder, Prototype và cấu hình phức tạp](/vi/notes/go/builder-and-prototype-data-construction/) |
| Chain of Responsibility | Cho nhiều handler cơ hội xử lý request theo thứ tự | Chain of Responsibility trong xử lý yêu cầu |
| Flyweight | Chia sẻ phần state chung khi có rất nhiều đối tượng logic | Flyweight và dữ liệu bất biến dùng chung |
| Interpreter | Biểu diễn và thực thi một grammar nhỏ | Interpreter và giới hạn ngôn ngữ rule |
| Mediator | Gom quan hệ điều phối giữa nhiều thành phần liên quan | Mediator và nơi điều phối thành phần |
| Memento | Lưu và khôi phục state mà không mở dữ liệu nội bộ cho client | Memento và snapshot có phạm vi |
| Prototype | Tạo đối tượng bằng cách sao chép prototype phù hợp | [Builder, Prototype và cấu hình phức tạp](/vi/notes/go/builder-and-prototype-data-construction/) |
| Visitor | Thêm phép xử lý lên cấu trúc composite thông qua traverser | Visitor và thêm phép xử lý cấu trúc |

Đây là bản đồ định hướng, không phải phần thay thế cho các bài chuyên sâu đó. Phụ lục mô tả mỗi pattern ở mức khái quát và nêu cả chi phí: Chain có thể kết thúc mà không handler nào xử lý; Flyweight khiến các instance logic không còn hành xử độc lập; Mediator có thể phình thành nơi chứa mọi quy tắc; Memento có thể tốn thời gian lưu/khôi phục; Visitor làm lộ state và khiến thay đổi cấu trúc khó hơn.

## Tự kiểm tra: khi nào Bridge là thừa?

Chỉ có một loại báo cáo, nhưng có thể ghi ra file hoặc object storage. Nếu chỉ backend lưu thay đổi, hãy bắt đầu bằng contract `ReportStore` mà `ReportExporter` tiêu thụ. Chưa cần tạo nhiều abstraction báo cáo hay một hệ phân cấp Bridge. Khi loại báo cáo và cách lưu đều có nhiều biến thể thực tế, kiểm tra xem hai phía có thể kết hợp bằng cùng contract mà không phải thêm điều kiện theo từng cặp hay không. Nếu có, Bridge-like composition có thể đáng chi phí; nếu không, tên pattern không giúp hai trục độc lập hơn.

## Đọc tiếp

- [Ghép pattern và vai trò controller](/vi/notes/go/compound-patterns-and-controller-design/)
- [Interface trong Go](/vi/notes/go/interfaces/)
- [Composition trong Go](/vi/notes/go/composition/)
- [Lắp interface consumer và nối dependency](/vi/notes/go/consumer-interfaces-and-dependency-wiring/)

### Nguồn

- *Head First Design Patterns, Second Edition*, Phụ lục, “Bridge”, PDF tr. 635–637; phần còn lại của phụ lục, PDF tr. 638–654, được phân tuyến sang các bài W052–W058.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments): context truyền tường minh, lỗi được xử lý hoặc trả về, và interface thường nằm tại package tiêu thụ nó.
- [Go language specification](https://go.dev/ref/spec): Go xác định việc thực hiện interface qua method set, không qua khai báo `implements`; tại ngày 27/11/2026, trang đặc tả ghi phiên bản ngôn ngữ là Go 1.27.
- [Go release history](https://go.dev/doc/devel/release): Go 1.27.4, phát hành ngày 10/11/2026, là bản ổn định hiện hành khi rà soát ngày 27/11/2026.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html): ưu tiên rõ ràng và tránh abstraction không cần thiết; đây là hướng dẫn phong cách, không phải quy tắc ngôn ngữ.

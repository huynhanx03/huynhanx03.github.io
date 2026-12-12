---
title: "Flyweight và dữ liệu bất biến dùng chung"
category: "Go"
tags: ["golang", "design-patterns", "flyweight", "memory", "concurrency"]
description: "Tách dữ liệu ổn định có thể chia sẻ khỏi state riêng của từng job, rồi cân nhắc bộ nhớ, quyền sở hữu và đồng thời."
updated: 2026-11-27
translationKey: "go/flyweight-and-shared-immutable-data"
---

Một hệ thống chạy hàng nghìn job có thể dùng cùng một mẫu báo cáo lớn: danh sách cột, quy tắc định dạng và cấu trúc đầu ra. Nếu mỗi job giữ một bản sao của toàn bộ mẫu, bộ nhớ tăng theo số job dù phần lớn dữ liệu không đổi. Nhưng nếu đưa TenantID, giá trị đầu vào hay tiến độ chạy vào cùng object rồi chia sẻ nó, job của tenant này có thể nhìn thấy state của tenant khác.

Flyweight giúp giảm phần dữ liệu bị lặp bằng cách cho nhiều đối tượng logic dùng chung một số dữ liệu ổn định. Điều kiện để cách này an toàn là phải chỉ ra dữ liệu nào thật sự chung, dữ liệu nào thuộc riêng từng job, ai được phép thay đổi chúng và object dùng chung sống bao lâu.

## Một object có thể đại diện cho nhiều đối tượng logic

*Head First Design Patterns* đặt tình huống trong ứng dụng thiết kế cảnh quan. Người dùng có thể đặt rất nhiều cây lên một bản đồ lớn; mỗi object Tree ban đầu giữ tọa độ và tuổi cây, rồi tự vẽ theo các giá trị đó. Khi một khách hàng thiết kế khu dân cư rộng, số lượng cây làm ứng dụng chậm lại.

Sách đề xuất chỉ giữ một Tree không có state riêng. TreeManager lưu state của từng cây ảo trong một mảng hai chiều, rồi gọi Tree để vẽ lần lượt từng vị trí bằng tọa độ và tuổi được truyền vào. Như vậy hàng nghìn cây logic không cần hàng nghìn object Tree giống nhau. Điều kiện phù hợp là chúng dùng chung cách vẽ và không cần Tree riêng để hành xử khác nhau. Lợi ích được nêu là giảm số instance và gom state ở một nơi; mặt trái là các cây logic không còn tự mang hành vi/state độc lập bên trong object Tree đó.

Trong cách nói phổ biến về Flyweight, dữ liệu ổn định có thể chia sẻ thường được gọi là intrinsic state; dữ liệu thay đổi theo từng lần dùng là extrinsic state. Ví dụ Tree của sách còn đẩy toàn bộ state của từng cây ra TreeManager, nên Tree thực sự state-free. Khi áp dụng vào backend, ta có thể giữ phần schema của template trong object dùng chung, còn tenant, giá trị chạy và kết quả nằm trên từng job. Đây là một cách chuyển nguyên lý, không phải chi tiết triển khai bắt buộc của sách.

## Chọn đúng state trước khi chia sẻ

Giả sử 4.000 job cần cùng một template gồm tên cột, định dạng số và bố cục. Template này không phụ thuộc dữ liệu đầu vào. Mỗi job lại có tenant, giá trị cần đưa vào báo cáo, giới hạn số dòng và trạng thái chạy riêng.

| Dữ liệu | Ví dụ | Nơi lưu phù hợp |
| --- | --- | --- |
| Schema ổn định | Tên cột và format chung | Template dùng chung |
| Identity riêng | TenantID, JobID | Job hoặc context riêng của lần chạy |
| Input riêng | Map giá trị của job | Job; không đưa vào Template |
| Tiến độ/kết quả | Số dòng đã đọc, lỗi, output path | State riêng của job |
| Quyền và credentials | Ai được đọc dữ liệu nào | Authorization/use case và credential boundary |

Template chỉ được chia sẻ nếu các job thật sự cần cùng một phiên bản schema. Nếu một tenant có mẫu riêng, đừng lấy template chỉ theo tên chung rồi trộn cấu hình tenant vào trong cùng object. Có thể giữ snapshot bất biến theo tenant/version và tra bằng khóa có đủ phạm vi; bước kiểm tra quyền vẫn do service/use case quyết định.

Một hợp đồng hữu ích là “template được tạo xong trước khi đưa vào catalog; sau khi worker có thể đọc nó thì không sửa các field bên trong”. Job có thể tham chiếu template đó, nhưng không được dùng chung map chứa giá trị riêng. Trong Go, phép gán pointer hay struct không tự làm dữ liệu mà nó trỏ tới bất biến. Ta phải thiết kế API và quy trình ownership sao cho không có đường ghi sau khi object được chia sẻ.

## Catalog giữ template chung; mỗi job giữ dữ liệu riêng

Ví dụ sau giữ slice cột phía trong Template. Constructor sao chép slice đầu vào để caller không còn cách đổi các phần tử bằng cách sửa slice ban đầu. Fields bên trong không được xuất ra ngoài; các accessor chỉ trả về giá trị. Catalog sao chép map tra cứu một lần khi tạo, rồi được dùng như dữ liệu chỉ đọc. Job giữ pointer đến template chung nhưng có map runtime riêng.

~~~go
package reports

type ColumnSpec struct {
	Name   string
	Format string
}

type Template struct {
	id      string
	columns []ColumnSpec
}

func NewTemplate(id string, columns []ColumnSpec) *Template {
	copied := append([]ColumnSpec(nil), columns...)
	return &Template{id: id, columns: copied}
}

func (t *Template) ID() string {
	return t.id
}

func (t *Template) ColumnCount() int {
	return len(t.columns)
}

func (t *Template) ColumnAt(index int) ColumnSpec {
	return t.columns[index]
}

type TemplateCatalog struct {
	templates map[string]*Template
}

func NewTemplateCatalog(templates map[string]*Template) *TemplateCatalog {
	copied := make(map[string]*Template, len(templates))
	for id, template := range templates {
		copied[id] = template
	}
	return &TemplateCatalog{templates: copied}
}

func (c *TemplateCatalog) Lookup(id string) (*Template, bool) {
	template, ok := c.templates[id]
	return template, ok
}

type Job struct {
	TenantID      string
	Template      *Template
	RuntimeValues map[string]string
	RowLimit      int
}
~~~

ColumnSpec hiện chỉ có string, nên copy từng phần tử struct cũng đủ tách dữ liệu trong slice này; string là immutable. Nếu sau này ColumnSpec chứa slice, map hoặc pointer, constructor phải đặt lại ownership cho những field đó. Không thể suy ra “đã copy slice ngoài” nghĩa là đã clone sâu mọi dữ liệu bên trong.

Catalog chỉ an toàn như ví dụ khi được dựng hoàn chỉnh rồi dùng để đọc. Map của Go không an toàn nếu có goroutine ghi đồng thời với goroutine khác đang truy cập. Nếu hệ thống cần cập nhật mẫu khi service đang chạy, hãy tạo phiên bản mới rồi công bố qua mutex hoặc atomic, hoặc bảo vệ cả đọc và ghi bằng một quy tắc đồng bộ rõ ràng. Atomic pointer chỉ công bố con trỏ mới; nó không làm object cũ trở nên an toàn nếu ai đó tiếp tục sửa object đó.

Job là state riêng. Tạo map RuntimeValues mới cho mỗi job; nếu request tiếp tục được dùng ở goroutine khác, quy định ai sở hữu map sau khi enqueue hoặc tạo bản sao tại ranh giới chuyển quyền. Đừng đưa RuntimeValues, TenantID hay tiến độ chạy vào Template rồi đổi chúng trước mỗi lần xử lý.

## Ước lượng phần tiết kiệm và phần còn lại

Giả sử phần schema thực sự dùng chung chiếm khoảng 80 KB và 4.000 job cần schema đó. Giữ một bản cho từng job sẽ cần khoảng 320 MB chỉ cho phần schema trước khi tính overhead của object, map, allocator và garbage collector. Dùng một template chung giữ một bản schema cùng các reference, còn dữ liệu thực sự riêng như input và output vẫn cần bộ nhớ theo số job.

Đây là phép tính minh họa theo kích thước giả định, không phải benchmark Go. Thực tế còn phụ thuộc cấu trúc dữ liệu và thời gian sống: catalog có thể giữ template trong heap lâu hơn các job; pointer thêm chi phí truy cập; map tra cứu cần duy trì; bản sao cho state riêng vẫn chiếm chỗ. Nếu chỉ có vài job hoặc template nhỏ, chi phí quản lý catalog có thể lớn hơn phần tiết kiệm.

Flyweight đáng cân nhắc khi có nhiều instance lặp lại phần state lớn, chúng có thể dùng chung behavior, phần chung ít thay đổi, và việc chia sẻ không buộc từng instance phải hành xử độc lập. Nếu mỗi job sửa một cột, format hoặc state nội bộ của template, ta sẽ phải clone hay tạo version; lúc đó lợi ích giảm và rủi ro alias tăng.

## Chia sẻ bất biến không tự giải quyết concurrency

Nhiều goroutine có thể đọc cùng một object sau khi nó được khởi tạo đầy đủ và được công bố qua một ranh giới đồng bộ. Điều kiện quan trọng là sau đó không có ghi vào vùng dữ liệu chung. Nếu một goroutine sửa slice, map hoặc field trong Template trong khi goroutine khác đọc, chương trình có data race; gọi object đó là Flyweight không thay đổi quy tắc này.

Có hai hướng cập nhật thường gặp:

- **Giữ version bất biến:** tạo Template mới, kiểm tra xong rồi công bố version mới. Job đang dùng version cũ tiếp tục thấy cùng snapshot; job mới tra được version mới.
- **Cho phép sửa tại chỗ:** dùng mutex hoặc cơ chế đồng bộ phù hợp quanh mọi access có xung đột. Chi phí lock và ảnh hưởng tới throughput phải được đo theo workload.

Không nên chỉ khóa map trong Catalog rồi mặc định các Template trả ra đã an toàn. Lock bảo vệ đúng các truy cập nằm trong vùng bảo vệ; nó không tự bảo vệ những field khác của object sau khi pointer rời khỏi Lookup. Race detector có thể tìm race trong các đường chạy được thực thi, nhưng một lần chạy không chứng minh mọi đường chạy đều an toàn.

## Khi nào nên dùng shared object?

| Tình huống | Chọn cách nào |
| --- | --- |
| Nhiều job dùng schema lớn giống nhau và chỉ đọc | Giữ một Template bất biến trong Catalog, mỗi job giữ input riêng |
| Từng tenant có schema khác nhau | Dùng version/khóa có tenant scope và kiểm tra quyền trước khi dùng |
| Job cần tự sửa cấu hình của template | Clone đúng độ sâu cần thiết hoặc tạo version riêng trước khi sửa |
| State nhỏ, instance ít hoặc đo đạc chưa cho thấy áp lực memory | Giữ dữ liệu đơn giản theo job; chưa cần Flyweight |
| Template được cập nhật liên tục | Thiết kế publication/versioning hoặc đồng bộ trước khi chia sẻ |

Điểm cần quan sát không chỉ là số object. Hãy xem heap, allocation, tần suất garbage collection, thời gian sống của catalog và số lần tra cứu trong workload đại diện. Nếu chia sẻ làm state khó hiểu, tăng lock contention hoặc buộc clone lại ở mọi request, thiết kế có thể không còn đạt mục tiêu ban đầu.

## Tự kiểm tra: field nào có thể gây lẫn tenant?

Không đưa TenantID, thông tin khách hàng, credentials, RuntimeValues, progress hay output path riêng vào Template dùng chung. Nếu job của tenant A ghi TenantID hoặc RuntimeValues của mình vào Template rồi job tenant B đọc sau đó, B có thể dùng nhầm dữ liệu của A. Nếu hai job làm việc đồng thời, việc ghi/đọc chung còn có thể tạo data race. Cách sửa không phải thêm mutex quanh mọi field riêng; hãy đặt state đó vào Job, còn Template giữ cấu trúc thật sự bất biến. Nếu bản thân schema phụ thuộc tenant, chọn template bằng khóa tenant/version và kiểm tra quyền ở service.

## Đọc tiếp

- [Builder, Prototype và cấu hình phức tạp](/vi/notes/go/builder-and-prototype-data-construction/)
- [Slice trong Go](/vi/notes/go/slices/)
- [Map trong Go](/vi/notes/go/maps/)
- [Mutex, RWMutex và state dùng chung](/vi/notes/go/mutexes-rwmutex-and-shared-state/)
- [Goroutine và vòng đời tác vụ](/vi/notes/go/goroutines/)

### Nguồn

- *Head First Design Patterns, Second Edition*, Phụ lục: “Flyweight”, PDF tr. 642–643. Bài giữ ví dụ Tree, TreeManager, state của các cây ảo, lợi ích giảm số instance và giới hạn mất tính độc lập; phần template Go là ứng dụng riêng.
- [Go Memory Model](https://go.dev/ref/mem): dữ liệu bị nhiều goroutine truy cập đồng thời cần được đồng bộ; chương trình không có data race có hành vi tuần tự nhất quán theo mô hình Go.
- [Data Race Detector](https://go.dev/doc/articles/race_detector): công cụ phát hiện race chỉ quan sát được những đường chạy thực thi.
- [sync/atomic package](https://pkg.go.dev/sync/atomic): tài liệu Go 1.27.4 về các thao tác atomic với pointer; load/store con trỏ không làm object được trỏ tới trở nên bất biến.
- [Go language specification](https://go.dev/ref/spec): slice là descriptor tới array nền; phép sao chép field không đồng nghĩa với clone đệ quy. Đặc tả hiện hành ghi phiên bản ngôn ngữ Go 1.27 tại ngày 27/11/2026.
- [Go release history](https://go.dev/doc/devel/release): Go 1.27.4, phát hành ngày 10/11/2026, là bản ổn định hiện hành khi rà soát ngày 27/11/2026.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) và [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html): truyền Context tường minh, xử lý lỗi và chọn biểu diễn rõ ràng, đơn giản.


---
title: "Ranh giới kiến trúc và hướng phụ thuộc"
category: "System Design"
tags: ["system-design", "architecture", "dependency-inversion", "ports-and-adapters"]
description: "Tách chính sách nghiệp vụ khỏi framework và database bằng hợp đồng có chủ đích; phân biệt hướng import, luồng gọi lúc chạy và ranh giới triển khai."
updated: 2026-11-18
translationKey: "system-design/architecture-boundaries-and-dependency-direction"
draft: false
---

Một hệ thống đặt hàng có thể lưu dữ liệu vào PostgreSQL hôm nay rồi chuyển sang MySQL sau này. Nếu quy tắc tạo đơn gọi thẳng thư viện PostgreSQL, lựa chọn database đã len vào phần quyết định đơn hàng hợp lệ hay không. Khi đó đổi database buộc ta sửa cả cách lưu lẫn nơi chứa chính sách. Một ranh giới kiến trúc có ích giữ cho use case chỉ biết hợp đồng nó cần; adapter ở phía ngoài chịu trách nhiệm biến hợp đồng ấy thành lệnh của database.

Bài này theo một lần tạo đơn để giải thích vì sao ta vẽ ranh giới, đặt hợp đồng ở đâu và hướng phụ thuộc nên đi thế nào. Ta cũng phân biệt ba điều hay bị gộp làm một: package import package nào, lời gọi chạy qua những thành phần nào, và chương trình được triển khai thành những tiến trình nào. Ví dụ giả định một ứng dụng Go đơn tiến trình, handler HTTP đã xác thực request, và chính sách của bài chỉ kiểm tra mã đơn, khách hàng, mặt hàng và số lượng. Định giá, tồn kho, quyền truy cập và xử lý trùng request cần hợp đồng riêng, nên không được ngầm xem như đã giải quyết ở đây.

Bạn nên biết [cách các thành phần trao đổi qua API](/vi/notes/network/api-communication/) và [giao dịch cùng các thuộc tính ACID](/vi/notes/database/acid/). Bài [Ports, adapter và ranh giới dữ liệu trong Go](/vi/notes/go/architecture-ports-adapters-and-data-boundaries/) lần theo nhiều loại dữ liệu qua các lớp Go; ở đây ta tập trung vào lý do chọn đường biên và điều nó bảo vệ.

## Ranh giới giữ quyết định thay đổi ở gần nơi nó thuộc về

Ranh giới là một đường quy định phần nào được biết phần nào. Nó có thể nằm giữa chính sách tạo đơn và chi tiết SQL, giữa HTTP và use case, hoặc giữa một thành phần được phát hành độc lập với phần còn lại. Một đường ranh giới hữu ích ngăn chi tiết thay đổi vì lý do riêng buộc chính sách nghiệp vụ phải thay đổi theo.

Chương 25 gọi kiến trúc phần mềm là nghệ thuật vẽ những đường ranh giới như vậy. Có đường được vẽ trước khi viết code để giữ quyết định về framework, database, web server, thư viện tiện ích hay dependency injection ở ngoài phần logic nghiệp vụ. Có đường chỉ xuất hiện khi yêu cầu đã rõ hơn. Mục tiêu của tác giả là giảm công sức cần để xây và bảo trì hệ thống; coupling, nhất là coupling vào một quyết định kỹ thuật chưa cần chốt, làm công sức ấy tăng lên. Một lựa chọn có thể trì hoãn nên không buộc use case đổi theo nó và có thể được chốt muộn hơn mà không gây xáo trộn lớn.

Hãy nhìn vào hai câu hỏi khác nhau:

- “Đơn có được tạo khi khách hàng chưa có mặt hàng nào không?” là câu hỏi về chính sách của use case.
- “PostgreSQL cần câu lệnh nào để ghi đơn và các dòng hàng?” là câu hỏi về adapter lưu trữ.

Hai phần vẫn phối hợp. Nhưng use case không cần biết schema, ngôn ngữ truy vấn, tên bảng, cú pháp placeholder hay package driver để áp dụng quy tắc của nó. Nó cần một hợp đồng gồm những thao tác có nghĩa với policy, chẳng hạn “tìm đơn” hoặc “lưu đơn này”. Database là công cụ mà business rules dùng gián tiếp qua các thao tác lấy và lưu dữ liệu; đó là lý do hợp đồng được đặt sau một interface.

Điều này không có nghĩa database và nghiệp vụ không bao giờ ảnh hưởng lẫn nhau. Interface chỉ tách mã nguồn khỏi cách truy vấn cụ thể; ứng dụng vẫn phải định nghĩa ý nghĩa của lưu thành công, tính nguyên tử, constraint, thứ tự và các hành vi dữ liệu mà policy dựa vào. Vì vậy, ta tách chi tiết hạ tầng nhưng vẫn nêu rõ semantics của nó trong hợp đồng.

Chương sách còn đề xuất đường biên giữa GUI và business rules, cũng như giữa GUI và database: phần giao diện không cần import chi tiết lưu trữ, còn quy tắc nghiệp vụ không nên phụ thuộc cách vẽ màn hình. Đây là cách chia mã nguồn, không phải khẳng định rằng màn hình có thể bỏ qua dữ liệu hay hành vi người dùng nhìn thấy. GUI, business rules và database vẫn cần phối hợp qua hợp đồng phù hợp.

Ranh giới đáng làm khi nó giảm một loại coupling thật: thay framework không làm đổi luật nghiệp vụ, thay cách lưu không làm đổi HTTP contract, hoặc một nhóm có thể sửa phần của mình mà không buộc consumer nâng phiên bản cùng lúc. Nó không làm mọi thay đổi miễn phí. Ta vẫn phải viết adapter, chuyển đổi dữ liệu và chứng minh implementation mới giữ đúng hành vi cần thiết.

## Hãy phân biệt ba đồ thị trước khi nói “hướng phụ thuộc”

Từ “mũi tên” có thể chỉ ba quan hệ khác nhau. Nếu không gọi tên đồ thị, sơ đồ dễ làm ta kết luận nhầm rằng runtime phải đi cùng chiều với import.

### Đồ thị import cho biết mã nguồn nào cần mã nguồn nào

Trong ví dụ Go, composition root lắp ghép các phần. HTTP adapter và PostgreSQL adapter đều dùng kiểu/hợp đồng của package use case. Use case không import handler, driver SQL hay PostgreSQL adapter.

```mermaid
flowchart LR
  CMD[cmd/api<br/>composition root] --> HTTP[HTTP adapter]
  CMD --> PG[PostgreSQL adapter]
  CMD --> APP[order use case]
  HTTP --> APP
  PG --> APP
```

Mũi tên ở sơ đồ này là dependency khi biên dịch: gói ở đầu mũi tên import hoặc cần kiểu do gói ở cuối cung cấp. Nó không mô tả thứ tự lời gọi khi request chạy. Package Go cũng chưa đồng nghĩa với component được phát hành hay một tiến trình riêng; xem [cách tổ chức package và dependency trong Go](/vi/notes/go/packages-cohesion-and-dependencies/) để xét cohesion và chu trình ở đúng tầng.

Kết luận Chương 25 gọi hướng này là **Dependency Rule of Architecture**: dependency đi qua ranh giới phải hướng về phía policy/business rules cấp cao hơn. Hợp đồng database thuộc phía business rules; implementation và chuyển đổi sang ngôn ngữ truy vấn nằm phía adapter. Sách liên hệ quy tắc đó với Dependency Inversion Principle (DIP) và Stable Abstractions Principle (SAP). Trong ví dụ Go, đây là hướng của import graph; lời gọi lúc chạy vẫn đi từ use case qua interface tới adapter, còn cách đóng gói và deploy là một quyết định khác. [Bài về SOLID](/vi/notes/fundamentals/solid/) giải thích DIP; [bài về cohesion của package](/vi/notes/go/packages-cohesion-and-dependencies/) đi sâu vào SAP. Hai nguyên tắc hỗ trợ cách tổ chức dependency, nhưng không tự quyết định schema, transaction hay topology triển khai.

Trong hình của sách, “Database component” gom database cùng các lớp truy cập và chuyển đổi; nó là một nhóm logic, không bắt buộc trùng với một process. Khi tác giả nói component này cần business rules để hoạt động, ý là code adapter phải biết contract phía tiêu dùng để dịch lời gọi. Database server vật lý vẫn có thể chạy như một tiến trình riêng. Nhờ vậy ta không đọc nhầm mũi tên giữa component trong import graph thành hướng gọi lúc chạy hay ranh giới deploy.

### Đồ thị lời gọi cho biết request đi qua đâu lúc chạy

Một request tạo đơn thường đi từ bên ngoài vào use case, rồi use case gọi port lưu trữ. Interface dispatch đưa lời gọi tới adapter PostgreSQL đã được lắp vào lúc khởi động.

```text
HTTP request → handler → PlaceOrder → OrderStore.Save → PostgresStore → PostgreSQL
```

Ở đây lời gọi lúc chạy đi từ use case ra adapter. Điều đó không mâu thuẫn với đồ thị import ở trên: adapter import kiểu interface của use case, còn use case gọi một giá trị đang thỏa interface ấy. Đảo hướng import giúp chính sách không phải import chi tiết; nó không xóa nhu cầu gọi chi tiết khi cần thực hiện I/O.

### Ranh giới triển khai cho biết thứ gì được đóng gói và vận hành cùng nhau

Trong ví dụ, `cmd/api`, handler, use case và PostgreSQL adapter có thể cùng nằm trong một binary `api`; PostgreSQL vẫn là một server riêng. Ta đã tạo ranh giới mã nguồn mà chưa tách ứng dụng thành nhiều tiến trình.

```text
trình duyệt ──HTTP──> binary api [handler + use case + adapter] ──SQL──> PostgreSQL server
```

Một package riêng không tự tạo ra một service. Một interface cũng không tự tạo ra khả năng deploy độc lập. Muốn tách tiến trình còn phải có giao thức, cấu hình, quản lý vòng đời, quan sát, triển khai và cách xử lý lỗi qua mạng. Phần [modular monolith và ranh giới nghiệp vụ](/vi/notes/system-design/modular-monolith-and-business-boundaries/) phân tích sâu hơn mối quan hệ giữa module và service.

## Layered và hexagonal tổ chức logical view theo cách khác nhau

Một architectural style đặt ra từ vựng các component, connector và giới hạn về cách ghép chúng. **Layered architecture** xếp trách nhiệm thành tầng; trong mô hình ba tầng quen thuộc, presentation gọi business logic, còn business logic gọi persistence. Cách vẽ ấy dễ đọc, nhưng có thể khiến ta tưởng rằng luật nghiệp vụ phải phụ thuộc vào database. Với một thiết kế đảo phụ thuộc, business logic định nghĩa port mà nó cần; adapter persistence ở ngoài triển khai port đó.

Richardson chỉ ra ba giới hạn của hình ba tầng đơn giản: một tầng presentation có thể che mất việc nhiều client cùng gọi ứng dụng; một tầng persistence có thể che mất việc ứng dụng dùng nhiều loại database; và mũi tên từ business logic xuống persistence khiến ta tưởng business rules cần database mới chạy được. Trong một thiết kế có thể test policy độc lập, business logic định nghĩa hợp đồng truy cập dữ liệu, còn adapter persistence triển khai hợp đồng. Vì vậy, sơ đồ tầng chỉ hữu ích nếu nó thể hiện đúng các dependency thật; không nên suy từ cách vẽ rằng code phải import theo đúng chiều mũi tên.

**Hexagonal architecture** mô tả logical view quanh business logic. Inbound adapter nhận yêu cầu và gọi inbound port; outbound port diễn tả khả năng mà logic cần ở bên ngoài; outbound adapter triển khai port rồi gọi database, broker hoặc service khác. Có thể có nhiều adapter cho một port. Điều này giúp kiểm tra policy mà không cần khởi động database, nhưng không loại bỏ việc phải kiểm tra adapter, transaction và semantics thật trên hạ tầng.

| Cách nhìn | Sắp xếp | Cần kiểm tra |
| --- | --- | --- |
| Layered ba tầng | Presentation → business logic → persistence | Mũi tên tầng có phản ánh đúng import và dependency của code không? |
| Hexagonal | Business logic ở giữa; adapter bao quanh các port | Interface có diễn tả capability thực sự cần, và adapter có giữ contract không? |

Layered và hexagonal là các style cho cấu trúc bên trong; monolith và microservices mô tả cách tổ chức component triển khai ở một góc nhìn khác. Một service có thể dùng hexagonal, và một monolith cũng vậy. Hexagonal không bắt buộc phải có đúng sáu adapter hay hình lục giác trong code. Bài [mô tả kiến trúc và ghi quyết định](/vi/notes/system-design/architecture-views-and-decisions/) giải thích các góc nhìn khác nhau để tránh nhầm cấu trúc mã với topology lúc chạy.

## Đặt hợp đồng gần phần đang cần khả năng đó

Use case cần một cách lưu một đơn. Nó không cần một interface bao trùm mọi bảng, transaction và truy vấn của database. Hợp đồng nên mô tả thao tác mà use case cần, cùng ý nghĩa mà use case dựa vào.

```go
package order

import (
	"context"
	"errors"
)

var ErrInvalidOrder = errors.New("invalid order")
var ErrAlreadyExists = errors.New("order already exists")

type Item struct {
	SKU      string
	Quantity int
}

// Order chỉ mang dữ liệu; quy tắc nằm trong service.
type Order struct {
	ID         string
	CustomerID string
	Items      []Item
}

type OrderStore interface {
	Save(ctx context.Context, order Order) error
}

type PlaceOrderInput struct {
	ID         string
	CustomerID string
	Items      []Item
}

type Service struct {
	store OrderStore
}

func NewService(store OrderStore) *Service {
	return &Service{store: store}
}

func (s *Service) Place(ctx context.Context, in PlaceOrderInput) error {
	if in.ID == "" || in.CustomerID == "" || len(in.Items) == 0 {
		return ErrInvalidOrder
	}
	for _, item := range in.Items {
		if item.SKU == "" || item.Quantity <= 0 {
			return ErrInvalidOrder
		}
	}
	return s.store.Save(ctx, Order{
		ID: in.ID, CustomerID: in.CustomerID, Items: in.Items,
	})
}
```

Đoạn mã tập trung vào hình dạng ranh giới; phần tạo HTTP response được lược bỏ. `Order` và `Item` là dữ liệu thuần. Service sở hữu kiểm tra nghiệp vụ theo quy ước repository: model/entity/DTO không chứa business logic. Ở một hệ thống thật, dữ liệu đầu vào và invariant phải khớp quy tắc domain; ví dụ này không thay thế việc kiểm tra quyền, giá, tồn kho hay chống lặp request.

Interface nằm trong package `order` vì đó là consumer cần khả năng lưu. Adapter PostgreSQL phụ thuộc vào package `order` để thỏa hợp đồng. Nếu khai báo một interface khổng lồ trong package `database` rồi bắt mọi consumer dùng chung, nó có thể kéo theo thao tác mà use case không cần và làm thay đổi ở database tác động tới nhiều nơi hơn.

Trong ví dụ này, hợp đồng được hiểu như sau: `Save` trả `nil` chỉ khi cả đơn và các dòng hàng đã được commit; đơn trùng mã trả `ErrAlreadyExists`; lỗi khác phải đủ thông tin để caller xử lý nhưng không làm `order` phụ thuộc kiểu lỗi của driver. Nếu commit xảy ra nhưng response bị mất, caller vẫn có thể chưa biết kết quả; contract hiện tại chưa giải quyết sự không chắc chắn đó.

## Composition root nối các phần mà không chuyển chính sách ra ngoài

Một nơi khởi động chương trình đọc cấu hình, tạo database connection, dựng adapter, tạo service và gắn service vào handler. Đây là nơi được phép nhìn thấy cả policy lẫn chi tiết để nối chúng với nhau.

```go
store := postgres.NewOrderStore(db)
orders := order.NewService(store)
handler := httpapi.NewOrderHandler(orders)
```

Thứ tự này cho thấy dependency injection không nhất thiết cần framework. Composition root chủ động tạo các implementation rồi đưa chúng vào consumer. Nếu wiring chỉ nằm trong `cmd/api`, đổi adapter không buộc package `order` biết cấu hình PostgreSQL hay tên driver. Nếu việc khởi động rải khắp code nghiệp vụ, ranh giới tồn tại trên sơ đồ nhưng khó kiểm soát trong repository.

Ranh giới cũng cần giữ ý nghĩa dữ liệu. Handler đổi JSON thành input của use case; adapter đổi `Order` thành các câu lệnh phù hợp với schema. Không nên đưa `*sql.Rows`, kiểu lỗi của một driver hay DTO HTTP vào lõi chỉ để tiết kiệm vài dòng mapping. Ngược lại, cũng không cần tạo một struct mới cho mỗi hàm nếu dữ liệu và ý nghĩa thật sự giống nhau.

## Adapter thực hiện hợp đồng bằng ngôn ngữ của hạ tầng

`PostgresStore` có thể bắt đầu transaction, ghi hàng đơn, ghi các dòng hàng, commit và ánh xạ lỗi từ driver về lỗi mà hợp đồng cho phép. Nó import `order` để dùng kiểu `Order` và thực hiện `OrderStore`; `order` không cần import package PostgreSQL. Nếu hai đơn trùng ID không được phép, package `order` có thể định nghĩa `ErrAlreadyExists`; adapter ánh xạ vi phạm unique constraint của engine về lỗi đó. Database vẫn phải cưỡng chế uniqueness để hai request đồng thời không cùng vượt qua một lần kiểm tra trước khi ghi.

```go
// Hình dạng minh họa; tên bảng, schema, migration và xử lý lỗi
// phải khớp với database thực của ứng dụng.
func (p *PostgresStore) Save(ctx context.Context, o order.Order) error {
	tx, err := p.db.BeginTx(ctx, nil)
	if err != nil {
		return mapPostgresError(err)
	}
	defer tx.Rollback()

	if err := insertOrder(ctx, tx, o); err != nil {
		return mapPostgresError(err)
	}
	for _, item := range o.Items {
		if err := insertItem(ctx, tx, o.ID, item); err != nil {
			return mapPostgresError(err)
		}
	}
	if err := tx.Commit(); err != nil {
		return mapPostgresError(err)
	}
	return nil
}
```

`insertOrder`, `insertItem` và `mapPostgresError` đại diện cho phần triển khai theo schema và driver, không phải hàm có sẵn trong thư viện. Hàm ánh xạ cần nhận diện đúng vi phạm unique constraint của mã đơn, không gộp mọi lỗi uniqueness thành `ErrAlreadyExists`. `defer tx.Rollback()` dọn transaction nếu đường chạy thoát trước commit; sau commit, rollback không quay lại dữ liệu đã commit. Đoạn mã chưa được chạy và không tự chứng minh transaction, schema, hoặc ánh xạ lỗi đúng trên hệ thống nào.

Nếu một đơn gồm header và nhiều item, hợp đồng có thể nói `Save` chỉ thành công khi cả nhóm được commit cùng nhau. Adapter dùng transaction để đáp ứng điều đó. Chính sách nghiệp vụ không cần biết câu lệnh SQL, nhưng hệ thống vẫn cần quyết định nơi bảo vệ invariant: một số quy tắc cần được kiểm tra trong service, còn uniqueness hoặc ràng buộc dữ liệu nên được database cưỡng chế để chống các request đồng thời.

## Đổi database là kiểm tra hợp đồng, không phải thay một tên driver

Input của use case là đơn O-42, khách hàng C-17, item SKU-A với số lượng 1 và SKU-B với số lượng 2. Trước khi lưu, service kiểm tra mã đơn và khách hàng có mặt, danh sách item không rỗng, SKU không trống và mỗi số lượng lớn hơn 0. Input này qua được kiểm tra, nên service gửi một `Order` cho `OrderStore.Save`.

| Bước | Thành phần | Trạng thái / kết quả |
| --- | --- | --- |
| 1 | HTTP handler | Ánh xạ JSON của request thành `PlaceOrderInput` |
| 2 | `Service.Place` | Kiểm tra các điều kiện nghiệp vụ nêu trên; input hợp lệ nên tạo `Order` |
| 3 | `OrderStore.Save` | Nhận đơn SKU-A × 1 và SKU-B × 2; hợp đồng yêu cầu ghi cả đơn như một đơn vị |
| 4 | `PostgresStore` | Ghi header và items trong transaction rồi commit |
| 5 | Handler | Chỉ trả thành công khi use case nhận `nil`; lỗi được ánh xạ theo HTTP contract |

Đổi đúng một điều kiện: SKU-B có số lượng 0. Service trả `ErrInvalidOrder` trước khi gọi `OrderStore.Save`, nên adapter không gửi lệnh ghi cho database. Kết quả này không phụ thuộc PostgreSQL hay MySQL; đó là policy do service thực thi. Nếu adapter vẫn bị gọi, đường đi đã đặt validation sai chỗ hoặc ví dụ triển khai không còn khớp với luồng trên.

Khi thay PostgreSQL bằng MySQL, phần dự kiến đổi là adapter, driver, SQL, migration và composition root. `Service.Place` chỉ cần đổi nếu hợp đồng hoặc hành vi mà người dùng quan sát được cũng đổi. Nhưng ta vẫn phải kiểm tra các điểm sau thay vì giả định hai database giống nhau:

- kiểu dữ liệu, giá trị mặc định, ràng buộc và migration của schema;
- transaction có giữ được ranh giới ghi đơn cùng toàn bộ item hay không;
- lỗi khóa duy nhất được chuyển thành cùng kết quả nghiệp vụ hay không;
- truy vấn, thứ tự kết quả, locking và isolation có khác ở chỗ ứng dụng đang dựa vào không;
- thời điểm một lần ghi được xem là thành công, backup/restore và cách phục hồi sau lỗi.

Hợp đồng `Save` giúp ta nêu điều phải giữ. Nó không đảm bảo implementation mới thỏa điều đó. Các kiểm tra phù hợp có thể gồm test use case với một store giả để kiểm tra policy, contract test trên các adapter và integration test với database thật để kiểm tra transaction/migration. Bài này chỉ nêu các kiểm tra nên có; code và tests trong ví dụ chưa chạy.

Nếu client mất kết nối đúng lúc commit, adapter có thể không biết database đã commit hay chưa; caller càng không nên suy ra kết quả chỉ từ timeout. Đổi chiều phụ thuộc không giải quyết trường hợp kết quả chưa biết, idempotency hay retry. Các cơ chế ấy cần thiết kế riêng theo hợp đồng request và database.

## “Plug-in” nghĩa là có thể thay sau khi làm phần việc cần thiết

Ch.25 dùng FitNesse làm case study để cho thấy một boundary có thể giữ lựa chọn mở qua nhiều giai đoạn phát triển.

Quy tắc “Download and Go” yêu cầu người dùng chỉ cần tải một JAR. Vì một web server bare-bones đủ đơn giản để tự viết, nhóm làm server tối giản riêng thay vì chọn framework sớm. Với dữ liệu, họ định nghĩa `WikiPage` cho việc tìm, đọc và lưu trang. Ban đầu họ chưa cài các thao tác đó; trong ba tháng đầu nhóm chỉ dịch nội dung wiki thành HTML và dùng `MockWikiPage` với các thao tác lưu dạng stub. Khi cần giữ trạng thái trong lúc chạy, `InMemoryPage` dùng hash table. Nhóm phát triển thêm tính năng khoảng một năm theo cách này và hoàn thành phiên bản đầu, dù vẫn chưa thể lưu công việc ra ngoài bộ nhớ. Sau đó `FileSystemWikiPage` đưa dữ liệu ra file. Nhóm từng cân nhắc MySQL nhưng trì hoãn lựa chọn; sau khoảng 18 tháng không vận hành database, họ kết luận file là đủ và bỏ hẳn nhu cầu MySQL. Một khách hàng vẫn cần MySQL nên tự viết implementation dựa trên `WikiPage` và đưa hệ thống chạy được vào ngày hôm sau. Nhóm từng phân phối tùy chọn đó rồi bỏ vì không ai khác cần; cuối cùng chính khách hàng cũng ngừng dùng nó. Case study cho thấy một boundary giữ lựa chọn khả thi mà không buộc nhóm duy trì mọi adapter mãi mãi.

Trong 18 tháng chưa chạy database, nhóm không phải xử lý schema, query, database server, password hay connection timeout; các tests cũng chạy nhanh hơn vì không phải khởi động database. Đổi lại, phần phụ thuộc persistence chưa thể hoàn thiện cho tới khi có implementation. Đây là kết quả của quy mô và yêu cầu cụ thể của FitNesse, không phải mục tiêu hay khuyến nghị chung cho mọi dự án.

Plugin không chỉ áp dụng cho database. GUI có thể là web, client/server, SOA, console hoặc một kiểu giao diện khác. Database adapter cũng có thể dùng Oracle, MySQL, Couch, Datomic, file hoặc một công nghệ khác; đây là các lựa chọn sách nêu để minh họa khả năng trì hoãn quyết định, không phải lời hứa chúng có cùng semantics hay chi phí. Nhưng thay giao diện web bằng client/server vẫn có thể buộc phải sửa cách giao tiếp với business rules; boundary làm thay đổi đó thực tế hơn, không cam kết nó nhỏ hay không cần điều chỉnh. Chú thích của sách cho biết FitNesse nhiều năm sau còn đưa Velocity vào hệ thống, cho thấy trì hoãn framework không đồng nghĩa cấm bổ sung framework về sau.

Một contract nên mô tả capability policy cần hôm nay, không đoán sẵn mọi implementation tương lai. Khi thay database, ta vẫn phải chuyển contract sang schema và engine mới; khác biệt về transaction, kiểu dữ liệu hay truy vấn có thể cần đổi adapter hoặc làm rõ yêu cầu của use case. Chỉ trì hoãn chi tiết khi performance, consistency, security, cost và vận hành chưa buộc ta phải quyết định. Boundary giảm phạm vi ảnh hưởng; nó không làm quyết định hay chi phí biến mất.

## Chọn component theo cohesion và lý do thay đổi

Chương về component principles bàn về nhiều áp lực khi gom/tách phần mềm: các phần thường đổi vì cùng một lý do có thể ở gần nhau; phần được dùng và phát hành cùng nhau thường có thể được đóng chung; nhưng caller không nên bị buộc kéo theo những phần nó không sử dụng. Câu trả lời phụ thuộc vào ai dùng code, ai phát hành và phần nào phải đổi cùng nhau.

Trong ví dụ, chính sách nhận đơn và kiểm tra item tạo thành phần nghiệp vụ có cùng lý do thay đổi. Chi tiết SQL và ánh xạ lỗi database cùng thuộc adapter vì chúng đổi theo schema, driver hoặc engine. Handler HTTP thuộc ranh giới transport. Những package này có thể nằm chung một Go module và một binary; không nên biến mỗi phần thành service chỉ để sơ đồ có nhiều hộp.

Trong Go, package là đơn vị source import, module thường là đơn vị version/release, còn binary/process là đơn vị chạy và deploy trong nhiều dự án. Chúng có thể tương ứng nhưng không bắt buộc. Vì vậy, hãy chọn boundary ở đúng graph đang cần kiểm soát. [Bài về package cohesion và dependency trong Go](/vi/notes/go/packages-cohesion-and-dependencies/) giải thích các nguyên tắc component của sách sâu hơn và vì sao không nên áp thước đo class/module thành quota interface cho Go.

## Những dấu hiệu một abstraction đang che vấn đề

Một interface đáng giữ khi nó đặt tên cho capability, policy dùng nó và implementation có thể đổi mà vẫn phải giữ cùng hợp đồng. Nếu `OrderStore` có 60 phương thức mà mỗi use case chỉ dùng hai, nó không còn thể hiện rõ khả năng cần thiết. Nếu interface được tạo trước khi có caller hoặc lý do thay đổi cụ thể, nó có thể là cấu trúc phải duy trì mà chưa bảo vệ được điều gì.

Một adapter cũng không nên giả vờ database không ảnh hưởng. Nếu use case cần atomicity giữa order và lines, hợp đồng phải nói rõ operation nào là một đơn vị. Nếu yêu cầu nghiệp vụ bắt buộc một phép truy vấn cụ thể, ta phải xét liệu nó là chi tiết hay thực chất là thuộc tính chất lượng/semantics của use case. Tách SQL khỏi policy không đồng nghĩa tách sự thật khỏi nơi có thể cưỡng chế nó.

| Dấu hiệu | Câu hỏi cần hỏi |
| --- | --- |
| Use case import driver hoặc kiểu HTTP | Chi tiết này có thể được adapter ánh xạ ở biên không? |
| Nhiều package đổi cùng lúc dù contract không đổi | Ranh giới có gom/tách đúng theo lý do thay đổi không? |
| Interface chỉ lặp lại một implementation mà chưa có nhu cầu độc lập | Chi phí indirection hiện có đang bảo vệ điều gì? |
| Đổi database đòi sửa policy | Hợp đồng có thiếu một hành vi mà policy thật sự dựa vào không? |
| Cùng một rule được kiểm tra khác nhau trong handler và worker | Các transport đã gọi cùng use case chưa? |
| Một service tách riêng chỉ vì có package/interface | Có nhu cầu deploy, scale, ownership hoặc fault boundary độc lập nào không? |

Một ranh giới tốt làm lộ nơi phải chuyển đổi và ai chịu trách nhiệm. Nó không che sự thật rằng hai phần vẫn cần thống nhất contract, dữ liệu và thời điểm thay đổi.

## Tự kiểm tra: thay database nhưng giữ hành vi đặt đơn

Service nhận đơn O-42, chứa C-17 và hai dòng hàng. Hệ thống đổi từ PostgreSQL sang MySQL. Contract hiện tại yêu cầu một lần lưu thành công chỉ sau khi header cùng tất cả item được commit; mã đơn đã tồn tại phải trả cùng lỗi nghiệp vụ cho caller. Những phần nào cần kiểm tra?

**Lời giải:** Giữ nguyên policy kiểm tra customer ID, item và số lượng trong `Service.Place`; nó không cần biết engine. Viết adapter MySQL để thực hiện atomic write, map lỗi khóa duy nhất về cùng lỗi contract, và nối adapter ở composition root. Chuyển đổi schema/migration, kiểm tra kiểu dữ liệu và semantics transaction trên MySQL; chạy các kiểm tra use case, adapter contract và integration phù hợp. Nếu MySQL khiến một guarantee nghiệp vụ không thể giữ với thiết kế hiện tại, ta phải sửa contract hoặc cách thực hiện trước khi chuyển traffic. Interface chỉ cho biết điểm nối, không xác nhận tương đương.

**Câu hỏi chuyển giao:** Một nhóm đề xuất chuyển `OrderStore` thành microservice độc lập vì “đã có interface”. Interface hiện đang được gọi trong cùng binary. Điều gì còn phải đúng để deployment boundary đó có ích?

**Lời giải:** Phải có lý do vận hành/ownership độc lập; một giao thức ổn định cho thao tác lưu đơn; cách xác thực, timeout, retry và xử lý kết quả chưa biết; quan sát, cấu hình, deploy và phục hồi riêng; cùng quyết định dữ liệu và transaction khi lời gọi chuyển qua mạng. Khi còn trong một binary, lỗi là lời gọi nội bộ; sau khi tách, network failure và partial availability trở thành một phần của behavior. Interface Go không tự tạo ra những hợp đồng mạng này.

## Đọc tiếp

- [Ports, adapter và ranh giới dữ liệu trong Go](/vi/notes/go/architecture-ports-adapters-and-data-boundaries/) — theo dõi đầy đủ DTO, use case, port, adapter và dữ liệu qua một request.
- [SOLID và dependency inversion](/vi/notes/fundamentals/solid/) — giải thích hướng phụ thuộc và giới hạn của DIP.
- [Modular monolith và ranh giới nghiệp vụ](/vi/notes/system-design/modular-monolith-and-business-boundaries/) — phân biệt module, context và service.
- [Bounded context và quyền sở hữu dữ liệu](/vi/notes/system-design/bounded-contexts-and-domain-ownership/) — xác định ai sở hữu quy tắc, mô hình và dữ liệu.

## Nguồn và phạm vi

- Robert C. Martin, *Clean Code, Second Edition*, Ch.20, “Component Principles”, PDF pp.405–432: lịch sử component, deployment granule, cohesion/coupling và cách các nguyên tắc ảnh hưởng việc gom/tách. Bài Go về package cohesion là nơi giải thích chính các nguyên tắc REP, CCP, CRP, ADP, SDP và SAP; bài này dùng lại phần cần để cân nhắc boundary ở tầng hệ thống. Package, module và binary Go không được xem là cùng một đơn vị.
- Robert C. Martin, *Clean Code, Second Edition*, Ch.25, “Architectural Boundaries”, PDF pp.496–502: mục tiêu và thời điểm vẽ boundary; đường biên business rules–GUI–database; interface ở phía business rules, implementation ở phía adapter; plugin architecture; case study FitNesse và Dependency Rule of Architecture. Đã đối chiếu trực quan các sơ đồ pp.497–500 và footnote p.501.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chapter 2, PDF pp.67–70: architectural style là vocabulary của component/connector cùng constraint; layered architecture, giới hạn khi mô tả dependency theo ba tầng, và hexagonal architecture với port/adapter. Phần này bổ sung nền cho so sánh logical view; không thay các nội dung Clean Code về dependency inversion.
- Quy ước repository `AGENTS.md`: model/entity/DTO giữ dữ liệu thuần; validation, chuyển trạng thái và business rules nằm trong service/usecase. Đây là cách áp dụng cho repository này, không phải quy tắc Go hay diễn giải nguyên văn Clean Code.


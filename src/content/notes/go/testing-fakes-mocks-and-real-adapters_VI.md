---
title: "Chọn fake, mock và dependency thật"
category: "Go"
tags: ["golang", "testing", "fake", "mock", "integration-tests"]
description: "Theo một lần giữ hàng để hiểu hợp đồng của dependency, phân biệt fake, stub, mock và adapter thật, rồi xem mỗi loại test chứng minh được điều gì."
updated: 2026-11-27
translationKey: "go/testing-fakes-mocks-and-real-adapters"
---

Một cửa hàng còn 5 chiếc áo xanh. Use case nhận yêu cầu giữ 3 chiếc. Nếu yêu cầu tiếp theo cũng giữ 3 chiếc, nó phải nhận lỗi hết hàng và không được làm số lượng âm. Ta muốn kiểm tra luật này nhanh mà không cần mở database cho từng lần chạy. Nhưng một fake trong bộ nhớ không thể chứng minh câu SQL và database thật cùng làm đúng.

Vì vậy, ta cần chọn dependency theo câu hỏi mà test đang trả lời. Fake giúp kiểm soát hành vi ở ranh giới của use case. Adapter thật cho biết code có làm việc đúng với driver, schema và database đã chọn hay không. Mock có thể quan sát tương tác, nhưng chỉ nên khóa những tương tác thuộc hợp đồng.

Bạn nên biết [interface trong Go](/vi/notes/go/interfaces/), [xử lý lỗi](/vi/notes/go/errors/) và [kiểm thử theo hành vi và tầng sở hữu](/vi/notes/go/testing-behavior-boundaries-and-top-down/). Ví dụ bên dưới giả định mã hàng đã tồn tại. Mỗi phép giữ hàng là một thao tác: thành công trừ đúng số lượng một lần; thiếu hàng thì không đổi số lượng. Hệ thống thật cần định nghĩa riêng kết quả khi lỗi kết nối khiến ta chưa biết thao tác đã được ghi nhận hay chưa.

## 1. Viết hợp đồng trước khi chọn dependency

Hợp đồng không chỉ là chữ ký method. Với thao tác giữ hàng, caller cần biết đầu vào nào được chấp nhận, kết quả nào có nghĩa gì và trạng thái nào được phép thay đổi.

| Tình huống | Kết quả use case | Trạng thái tồn kho theo hợp đồng |
| --- | --- | --- |
| Số lượng lớn hơn 0 và đủ hàng | Không có lỗi | Giảm đúng số lượng yêu cầu |
| Số lượng lớn hơn 0 nhưng không đủ | `ErrStockUnavailable` | Không đổi |
| Số lượng bằng 0 hoặc âm | `ErrInvalidQuantity` | Dependency lưu kho chưa được gọi |
| Lỗi vận hành ở adapter | Lỗi được trả về có giữ nguyên nguyên nhân | Không được tự suy ra là thao tác chắc chắn chưa xảy ra |

Ca cuối cùng cần một điều kiện rõ ràng. Nếu database báo timeout sau khi đã xử lý lệnh nhưng trước khi client nhận kết quả, caller có thể không biết hàng đã bị trừ chưa. Một lỗi kỹ thuật không tự động có nghĩa là “chưa giữ hàng”. Với thao tác qua mạng hoặc cần retry, hợp đồng phải mô tả trạng thái chưa rõ, cách đối soát hoặc khóa idempotency; ví dụ trong bài chưa xử lý quy trình đó.

Interface nên diễn đạt capability mà use case cần, không phải toàn bộ API của database. Ví dụ này đặt interface ở package dùng nó; adapter production có thể là kiểu cụ thể như `SQLStock`. Quy tắc nghiệp vụ và validation thuộc service/use case; model chỉ giữ dữ liệu.

~~~go
type Stock interface {
	Reserve(ctx context.Context, sku string, quantity int) error
}

type ReservationService struct {
	stock Stock
}

func (s ReservationService) Reserve(ctx context.Context, sku string, quantity int) error {
	if quantity <= 0 {
		return ErrInvalidQuantity
	}

	if err := s.stock.Reserve(ctx, sku, quantity); err != nil {
		return fmt.Errorf("reserve stock: %w", err)
	}
	return nil
}
~~~

Đoạn code là phần minh họa, đã lược import, khai báo lỗi và constructor. `Stock` chỉ có một method vì đây là điều service cần để giữ hàng. Khi wire ứng dụng, điểm khởi động truyền adapter thật vào service; test có thể truyền một implementation khác. Số lượng implementation hiện tại không phải lý do duy nhất để thêm interface: ranh giới cần diễn tả capability và có ích cho caller.

## 2. Fake, stub, mock và adapter thật trả lời câu hỏi khác nhau

Tên gọi có thể hơi khác giữa đội ngũ và thư viện. Trong bài này, ta dùng cách phân biệt sau:

| Lựa chọn | Nó làm gì? | Test có thể kết luận gì? |
| --- | --- | --- |
| **Stub** | Trả một kết quả đã cấu hình, chẳng hạn luôn trả lỗi `ErrDatabaseUnavailable`. | Caller phản ứng ra sao với kết quả đó. Stub không mô phỏng đầy đủ trạng thái kho. |
| **Fake** | Cung cấp một implementation đơn giản có trạng thái, chẳng hạn map mã hàng sang số lượng. | Use case xử lý các nhánh mà fake đã cài đặt ra sao. |
| **Mock** | Ghi nhận và kiểm tra kỳ vọng về lời gọi, đối số hoặc thứ tự tương tác. | Một tương tác cụ thể có xảy ra như hợp đồng yêu cầu hay không. |
| **Adapter thật** | Gọi driver và database đã chọn, dùng schema và cấu hình của chúng. | Code adapter thực sự phát lệnh và đọc kết quả như thế nào trong môi trường kiểm tra. |

Một fake có thể rất nhỏ nhưng vẫn có trạng thái: giữ 5, trừ 3, rồi còn 2. Stub hợp với lỗi phụ thuộc bên ngoài mà ta muốn đưa vào có chủ đích, chẳng hạn lỗi tạm thời. Mock hữu ích khi chính tương tác là lời hứa quan sát được, như “input không hợp lệ không gọi kho” hoặc “chỉ phát sự kiện sau khi lưu thành công”.

Đừng dùng mock để kiểm tra mọi lời gọi nội bộ chỉ vì nó ghi được trace. Nếu refactor đổi tên helper hoặc gộp hai hàm mà hành vi caller không đổi, test không nên buộc phải viết lại. Ngược lại, khi thứ tự tạo side effect thuộc hợp đồng, chẳng hạn lưu đơn phải thành công trước khi phát sự kiện, ta cần kiểm tra thứ tự ấy ở ranh giới sở hữu hành vi.

## 3. Dùng fake để theo dõi quyết định của use case

Fake dưới đây lưu số lượng theo mã hàng. Khi đủ hàng, nó trừ số lượng; nếu thiếu hoặc không có mã hàng, nó trả `ErrStockUnavailable` và không đổi map. Đây là mô hình đủ cho các nhánh của use case trong bài, không phải bản sao của database.

~~~go
type memoryStock struct {
	available map[string]int
	calls     int
}

func (f *memoryStock) Reserve(_ context.Context, sku string, quantity int) error {
	f.calls++

	available, ok := f.available[sku]
	if !ok || available < quantity {
		return ErrStockUnavailable
	}

	f.available[sku] = available - quantity
	return nil
}
~~~

Hãy theo dõi một lượt mua: từ 5 chiếc, giữ 3 thì còn 2; yêu cầu giữ thêm 3 phải bị từ chối và giữ nguyên 2. Trong suite, mỗi subtest tạo kho mới thay vì dùng chung trạng thái: ca thiếu hàng bắt đầu ở 2, đúng bằng trạng thái sau lần giữ đầu; ca “exact amount” bắt đầu ở 3 để kiểm tra ranh giới vừa đủ. Mỗi subtest gọi service đúng một lần rồi kiểm tra kết quả và fake:

~~~go
func TestReserveStock(t *testing.T) {
	cases := []struct {
		name           string
		available      int
		quantity       int
		wantErr        error
		wantAvailable  int
		wantStorageUse int
	}{
		{name: "enough stock", available: 5, quantity: 3, wantAvailable: 2, wantStorageUse: 1},
		{name: "exact amount", available: 3, quantity: 3, wantAvailable: 0, wantStorageUse: 1},
		{name: "insufficient stock", available: 2, quantity: 3, wantErr: ErrStockUnavailable, wantAvailable: 2, wantStorageUse: 1},
		{name: "zero quantity", available: 5, quantity: 0, wantErr: ErrInvalidQuantity, wantAvailable: 5, wantStorageUse: 0},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			stock := &memoryStock{
				available: map[string]int{"shirt-blue": tc.available},
			}
			service := ReservationService{stock: stock}

			err := service.Reserve(context.Background(), "shirt-blue", tc.quantity)
			if tc.wantErr == nil {
				if err != nil {
					t.Fatalf("Reserve() error = %v, want nil", err)
				}
			} else if !errors.Is(err, tc.wantErr) {
				t.Fatalf("Reserve() error = %v, want %v", err, tc.wantErr)
			}

			if got := stock.available["shirt-blue"]; got != tc.wantAvailable {
				t.Fatalf("available after Reserve() = %d, want %d", got, tc.wantAvailable)
			}
			if stock.calls != tc.wantStorageUse {
				t.Fatalf("storage calls = %d, want %d", stock.calls, tc.wantStorageUse)
			}
		})
	}
}
~~~

Ở đây, việc kiểm tra không gọi kho khi quantity không hợp lệ có ý nghĩa vì đó là ranh giới đã cam kết. Bộ đếm không nhằm buộc service phải gọi một helper nội bộ theo thứ tự cụ thể. Fake được tạo mới cho test này; nếu chia sẻ một map giữa test, trạng thái của ca trước có thể làm ca sau phụ thuộc thứ tự. Fake này cũng không an toàn cho lời gọi đồng thời; test song song phải dùng instance riêng hoặc thêm đồng bộ nếu muốn kiểm tra chính hành vi đồng thời.

Chạy cùng các ca với fake chỉ chứng minh use case phản ứng đúng với implementation của fake. Nếu fake tự trừ sai số lượng, test có thể xanh trong khi adapter thật có bug khác. Do đó, fake cần giữ đúng hợp đồng mà test đang dùng, và adapter thật cần một lớp kiểm tra riêng.

## 4. Đưa adapter và database thật vào bài kiểm tra phù hợp

Service chỉ gọi cổng giữ hàng sau khi đã kiểm tra quantity lớn hơn 0. Nếu adapter có caller khác, adapter cũng phải xác thực điều kiện đầu vào đó. Một adapter SQL có thể gộp điều kiện còn đủ hàng và phép trừ vào cùng câu lệnh. Ví dụ dưới đây dùng placeholder kiểu PostgreSQL; MySQL và một số driver dùng cú pháp khác.

~~~sql
UPDATE inventory
SET available = available - $2
WHERE sku = $1 AND available >= $2;
~~~

Giả sử `sku` là duy nhất. Nếu database báo một dòng được cập nhật, adapter có thể trả thành công. Nếu không có dòng nào phù hợp, mã hàng không tồn tại hoặc số lượng không đủ; hợp đồng mẫu gom hai trường hợp này thành `ErrStockUnavailable`. Adapter phải kiểm tra lỗi thực thi và cách driver báo số dòng bị ảnh hưởng. Theo API `database/sql`, `RowsAffected` không được mọi driver hỗ trợ.

Việc đặt điều kiện và phép trừ trong một statement tránh mẫu dễ lỗi “đọc số lượng, so sánh ở Go, rồi ghi một giá trị mới” bằng nhiều bước riêng. Tuy vậy, SQL dialect, engine, transaction và isolation level ảnh hưởng cách thao tác tranh chấp được xử lý. Không lấy câu lệnh trên làm bằng chứng phổ quát về mọi database; kiểm tra nó trên engine mà hệ thống thật sử dụng.

Một integration test hữu ích chạy adapter với database thật hoặc instance cô lập dùng đúng engine/dialect và migration. Mỗi ca bắt đầu từ một hàng được seed riêng, để một test không kế thừa trạng thái test trước:

1. Seed `shirt-blue` với 5 chiếc, giữ 3; kỳ vọng không lỗi và đọc lại thấy 2.
2. Seed 2 chiếc, giữ 3; kỳ vọng `ErrStockUnavailable` và đọc lại vẫn là 2. Đây chính là trạng thái còn lại sau ca thứ nhất, nhưng được dựng độc lập.
3. Seed đúng 3 chiếc, giữ 3; kỳ vọng thành công và đọc lại thấy 0.

Ca thứ ba chỉ đổi lượng ban đầu từ 2 thành 3 so với ca thiếu hàng; cùng một yêu cầu 3 chiếc chuyển từ thất bại sang thành công. Nó giúp phát hiện adapter nhầm `>` với `>=`. Các ca này cung cấp bằng chứng cho schema, câu SQL, driver và engine cụ thể; chúng chưa chứng minh mọi mức tải, mọi isolation level, transaction dài hay lịch chạy đồng thời. Nếu hệ thống cam kết xử lý hai yêu cầu tranh chấp cùng lúc, cần thêm ca integration kiểm tra cam kết đó trên database thật.

Handle `*sql.DB` quản lý pool kết nối và có thể được chia sẻ giữa goroutine; nó không phải một connection riêng. `PingContext` có thể xác nhận kết nối tới database, nhưng ping thành công chưa chứng minh migration, truy vấn hay transaction trong adapter hoạt động đúng. Những điều ấy cần được kiểm tra bằng chính thao tác mà adapter cung cấp.

## 5. Chọn bằng chứng theo câu hỏi, không theo tên test

| Điều cần biết | Dependency phù hợp | Giới hạn cần nhớ |
| --- | --- | --- |
| Use case từ chối quantity sai, giữ lỗi và xử lý thiếu hàng thế nào? | Fake stateful | Chỉ bao phủ hành vi fake đã mô hình hóa. |
| Caller phản ứng ra sao với một lỗi đã biết? | Stub trả lỗi đã cấu hình | Không chứng minh storage thật trả cùng lỗi trong mọi tình huống. |
| Input không hợp lệ có gọi kho không? | Fake có bộ đếm hoặc mock tại ranh giới | Chỉ assert tương tác khi nó thuộc hợp đồng. |
| Câu SQL, migration, driver và kết quả đọc/ghi có khớp nhau không? | Adapter thật với database integration test | Chỉ chứng minh các tình huống đã chạy trên cấu hình đó. |
| Luồng người dùng quan trọng có nối các tầng không? | Một số end-to-end test | Bằng chứng rộng hơn nhưng thường chậm và khó định vị lỗi. |

Mỗi tầng có chi phí khác nhau. Fake chạy nhanh và giúp cô lập quyết định của use case, nhưng có nguy cơ lặp lại sai giả định của production. Database thật tốn thời gian tạo và cô lập trạng thái, nhưng cần thiết khi câu hỏi liên quan SQL, schema, driver hoặc transaction. Mock giúp kiểm tra một tương tác có ý nghĩa, nhưng kỳ vọng quá chi tiết làm test giòn và buộc refactor vô hại phải sửa theo.

Clean Code Chương 15 giúp ta giữ test dễ đọc, tập trung vào một hành động và giảm coupling với cấu trúc bên trong. Tác giả chấp nhận thêm CPU hoặc bộ nhớ để làm test dễ đọc hơn, nhưng không nới yêu cầu về code sạch. FIRST là **Fast, Isolated, Repeatable, Self-Validating, Timely**; chương còn liệt kê “designed” riêng, ngoài chữ viết tắt này. Trong note về fixture, ta dùng các phẩm chất đó để giải thích rõ tốc độ, tính độc lập, khả năng chạy lặp lại, kết quả tự xác nhận và thời điểm viết test. Single Act không có nghĩa là đúng một câu assert: một hành động có thể cần vài kiểm tra; điều cần tránh là ghép nhiều hành động vào cùng test. Fake giảm chi phí chạy, còn integration test dùng tài nguyên thật khi câu hỏi cần bằng chứng từ adapter. Ví dụ trong chương dùng thao tác có tên để test gần ngôn ngữ miền nghiệp vụ; các composed assertion của FitNesse được hình thành qua refactor, không phải DSL dựng sẵn. Đây là hướng dẫn về cách trình bày và độ coupling; chương không định nghĩa fake, stub hay mock. Go Test Comments cảnh báo assertion library có thể tạo ngôn ngữ phụ, vì vậy ví dụ giữ điều kiện tường minh và lỗi nêu rõ kết quả nhận được/mong đợi. Tài liệu Go cũng khuyến nghị tên subtest dễ đọc, còn Code Review Comments khuyên interface thường thuộc package sử dụng nó. Đây là hướng dẫn thực hành, không phải luật của ngôn ngữ.

## 6. Tự kiểm tra: fake nào bảo đảm điều database thật không bảo đảm?

Điều fake mang lại mà test với database thật khó giữ ổn định là quyền kiểm soát: ta đặt được trạng thái đầu, ép đúng nhánh lỗi và lặp lại ca đó nhanh. Nhưng fake không bảo đảm semantics lưu trữ nào mạnh hơn database thật; nó chỉ thể hiện quy tắc mà implementation của fake đã viết.

Ngược lại, fake không chứng minh câu SQL hợp lệ, migration đã tạo ràng buộc, driver đọc đúng `RowsAffected`, hoặc engine giữ invariant dưới tranh chấp. Integration test cung cấp bằng chứng hẹp hơn nhưng gắn với database thật: trong cấu hình được thử, giữ 3 từ 5 để lại 2 và lần giữ vượt số lượng không đổi trạng thái. Bằng chứng đó có giới hạn theo engine, schema, driver và ca đã chạy.

## Nguồn đọc và phạm vi

- *Clean Code*, 2nd ed., Ch.15, PDF pp.340–349: ngôn ngữ test dễ đọc, Arrange–Act–Assert, composed test operations/results, dual standard, Single Act, FIRST và coupling bảo trì. Các trang này không trình bày taxonomy fake/stub/mock; bài dùng chúng cho cách trình bày và mức coupling của test.
- [Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces): interface thường được định nghĩa phía consumer và implementation nên thường trả concrete type; đây là khuyến nghị thiết kế, không phải yêu cầu của compiler.
- [Go Test Comments](https://go.dev/wiki/TestComments): khuyến nghị tên subtest và failure dễ đọc, đồng thời cảnh báo assertion library có thể che mất điều kiện test.
- [Package testing, Go 1.27.4](https://pkg.go.dev/testing@go1.27.4): API `T.Run` và `T.Fatalf` dùng trong ví dụ; đây là tài liệu API, không phải bằng chứng đoạn code đã chạy.
- [Package database/sql, Go 1.27.4](https://pkg.go.dev/database/sql@go1.27.4): `DB` là handle quản lý pool; `PingContext` kiểm tra kết nối; `RowsAffected` có thể không được driver hỗ trợ. API Go 1.27.4 được đối chiếu ngày 27/11/2026.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html): ưu tiên rõ ràng, đơn giản và tránh abstraction không cần thiết. Đây là style guide của Google-originated Go projects, không phải ngữ nghĩa Go.

Các đoạn Go và SQL là mảnh minh họa; đã lược import, khai báo lỗi, wiring, schema, migration và driver. Chúng chưa được biên dịch hay chạy. Hợp đồng `ErrStockUnavailable` gộp mã hàng không tồn tại với hàng không đủ; một hệ thống có nhu cầu phân biệt phải đổi hợp đồng và test theo đó.


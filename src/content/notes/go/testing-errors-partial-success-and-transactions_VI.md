---
title: "Kiểm thử lỗi và thành công một phần"
category: "Go"
tags: ["golang", "testing", "transactions", "errors", "outbox"]
description: "Theo dõi một đơn hàng qua transaction, commit và gửi sự kiện để biết test cần kiểm tra trạng thái nào khi lỗi xảy ra ở từng ranh giới."
updated: 2026-11-27
translationKey: "go/testing-errors-partial-success-and-transactions"
---

Một đơn hàng chuyển từ `pending` sang `paid`, rồi hệ thống gửi `OrderPaid` cho dịch vụ khác. Nếu database ghi đơn hàng xong nhưng lời gọi gửi sự kiện trả lỗi, câu trả lời không thể chỉ là “hàm có lỗi”. Đơn hàng đã được thanh toán chưa? Sự kiện đã tới broker chưa? Nếu chạy lại thao tác, ta có thể ghi nhận hai lần không?

Muốn trả lời, ta cần theo dõi trạng thái ở hai nơi và thứ tự các ranh giới: database bắt đầu transaction, các câu lệnh thay đổi dữ liệu, `Commit`, rồi lời gọi ra hệ thống bên ngoài. Bài này dùng tình huống ấy để thiết kế lỗi có thể kiểm tra được, chủ động đưa lỗi vào từng bước và phân biệt rollback với một kết quả commit chưa rõ. Bạn nên biết [cách phân loại và bọc lỗi trong Go](/vi/notes/go/errors/), [interface](/vi/notes/go/interfaces/) và [cách chọn fake, mock hay adapter thật](/vi/notes/go/testing-fakes-mocks-and-real-adapters/).

## 1. Error cho biết lời gọi thất bại; nó chưa kể trạng thái đã lưu

Giả sử trạng thái đầu là:

| Nơi lưu | Trạng thái ban đầu |
| --- | --- |
| Bảng `orders` | Đơn `A17` đang `pending` |
| Bảng `outbox_events` | Chưa có sự kiện `evt-42` |
| Broker | Chưa nhận `evt-42` |

Phiên bản đầu tiên của use case có thể làm hai việc tuần tự: cập nhật đơn trong database, sau đó gọi publisher. Nếu lệnh `UPDATE` thành công và transaction được commit, nhưng publisher thất bại, trạng thái có thể là `orders(A17)=paid` trong khi broker chưa nhận sự kiện. Use case trả một error, nhưng error đó không đảo ngược commit đã xảy ra.

Đây là thành công một phần: một bước của quy trình đã bền vững, bước sau chưa hoàn thành. `error` là kết quả mà caller nhận được; nó không phải bản sao của trạng thái trong database hoặc broker. Test chỉ viết `if err == nil` hay chỉ so thông điệp lỗi sẽ bỏ lỡ điều quan trọng nhất.

## 2. Transaction chỉ bao phủ các thao tác nằm trong transaction đó

Một transaction gom nhiều thao tác database thành một thay đổi nguyên tử trong phạm vi database và engine đang dùng. Trước khi commit, lỗi ở một câu lệnh có thể khiến ta rollback phần đã làm trong transaction. Sau khi `Commit` thành công, `Rollback` không thu hồi được dữ liệu đã commit.

Với `database/sql`, các câu lệnh cần thuộc transaction phải được gọi qua `sql.Tx`. Gọi `db.ExecContext` ở giữa luồng thay vì `tx.ExecContext` sẽ chạy ngoài transaction. Khi `Commit` trả `nil`, tài liệu Go xác nhận các thay đổi trong transaction được áp dụng như một thay đổi nguyên tử. Khi `Commit` trả lỗi, kết quả truy vấn và thực thi trước đó qua `Tx` phải được xem là không hợp lệ; không dùng chúng như bằng chứng rằng commit đã thành công.

Database transaction không bao gồm lời gọi HTTP, gửi email hay publish lên broker. Nếu ta commit đơn hàng rồi mới publish, có một khoảng mà process có thể dừng giữa hai bước. Nếu ta publish trước rồi transaction rollback, dịch vụ khác có thể nhận sự kiện về thay đổi chưa từng được commit. Đổi thứ tự chỉ đổi phía có thể sai; hai hệ thống không tự trở thành một transaction chung.

## 3. Đặt lỗi vào từng ranh giới rồi kiểm tra trạng thái bền vững

Fault injection là cách chủ động làm một dependency hoặc một bước cụ thể trả lỗi. Ta không chọn lỗi ngẫu nhiên; ta chọn đúng ranh giới để xem state trước và sau ranh giới ấy có khớp hợp đồng không.

Với ví dụ `A17`, trước hết hãy định nghĩa các điểm có thể thất bại:

| Điểm đưa lỗi vào | Hành động đã xảy ra | Điều cần kiểm tra |
| --- | --- | --- |
| Cập nhật đơn thất bại trước commit | Transaction chưa commit | Đơn vẫn `pending`; không có lời gọi publisher |
| Ghi event vào outbox thất bại | Cập nhật đơn có thể đã chạy bên trong transaction | Rollback giữ đơn `pending`; outbox không có `evt-42` |
| `Commit` bị database từ chối một cách xác định | Transaction không được commit theo lỗi đã mô phỏng | Đơn vẫn `pending`; không publish |
| `Commit` trả lỗi do mất kết nối quanh thời điểm xác nhận | Client không biết trạng thái thật nếu database/driver không xác định rõ | Không khẳng định đã rollback; đối soát bằng `A17` hoặc khóa thao tác ổn định |
| Commit thành công, publisher từ chối trước khi nhận event | Đơn đã `paid`; broker chưa nhận event | Với cách gửi trực tiếp, test phải phát hiện trạng thái lệch này |
| Publisher timeout sau khi có thể đã nhận event | Đơn đã `paid`; broker có thể đã nhận hoặc chưa | Kết quả publish chưa rõ; không giả định retry là vô hại |

Fake có thể cung cấp các lỗi có tên như `failUpdate`, `failOutboxInsert` hoặc `failPublishBeforeAccept`. Hãy để fake ghi state tạm trong transaction và chỉ chép sang state bền khi commit; rollback bỏ phần tạm đó. Cách này giúp test use case đi qua từng nhánh lặp lại được. Nhưng fake chỉ chứng minh mô hình mà nó cài đặt: nó không chứng minh SQL, driver hoặc engine thật thực hiện transaction đúng như fake.

Một integration test dùng adapter và database thật nên kiểm tra các câu hỏi về transaction thật: seed đơn `A17` ở trạng thái `pending`, gây lỗi ở câu lệnh ghi outbox, rồi đọc lại từ database và xác nhận đơn vẫn `pending`. Ca này kiểm tra được cả migration, câu lệnh, driver và engine đã chọn trong cấu hình đó. Nó không tự chứng minh mọi lịch chạy đồng thời hay mọi kiểu lỗi mạng.

## 4. Đọc ví dụ chính: commit xong nhưng gửi event thất bại

Cho trạng thái đầu như bảng ở mục 1. Luồng gửi trực tiếp thực hiện:

1. Mở transaction.
2. Cập nhật `A17` từ `pending` sang `paid`.
3. Commit transaction và nhận xác nhận thành công.
4. Gọi `Publish(evt-42)`.
5. Publisher trả `ErrBrokerUnavailable` trước khi nhận sự kiện.

Kết quả theo giả định cụ thể này là `orders(A17)=paid`, broker chưa có `evt-42`, và lời gọi use case trả lỗi publish. Việc thay đổi đúng một điều kiện cho thấy ranh giới quan trọng: nếu lỗi xảy ra ở bước 2 hoặc 3 và transaction thực sự rollback, đơn vẫn `pending`; nếu commit đã thành công trước khi lỗi xuất hiện, rollback không thể làm đơn quay lại `pending`.

Test hữu ích cần quan sát điều có thể tồn tại sau khi hàm trả về:

- Đọc lại đơn từ database: trạng thái có phải `paid` không?
- Hỏi publisher fake xem event có được nhận không, hoặc đọc trạng thái durable của hàng đợi/outbox nếu đó là hợp đồng của ứng dụng.
- Kiểm tra error theo loại hoặc nguyên nhân mà caller cam kết nhận diện, chẳng hạn `errors.Is(err, ErrBrokerUnavailable)`, thay vì ghim test vào cả câu chữ.

Nếu test chỉ mong một error, nó vẫn xanh dù database đã đánh dấu đơn `paid` và không có cách nào gửi lại event. Nếu test chỉ mong chuỗi `broker unavailable`, nó cũng không phát hiện được lỗi mất event khi message được đổi. Trạng thái đã lưu và trạng thái giao nhận mới cho biết bước nào thực sự xảy ra.

## 5. Outbox giữ ý định gửi cùng transaction với thay đổi dữ liệu

Khi đơn hàng và event phải cùng được ghi nhận, một hướng xử lý là transactional outbox. Thay vì gọi broker trong luồng transaction, ứng dụng cập nhật đơn và chèn một hàng event vào cùng database transaction:

~~~go
func markPaid(ctx context.Context, db *sql.DB, orderID int64, eventID string) (err error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin payment transaction: %w", err)
	}
	defer func() {
		rollbackErr := tx.Rollback()
		if rollbackErr != nil && !errors.Is(rollbackErr, sql.ErrTxDone) {
			err = errors.Join(err, fmt.Errorf("rollback payment: %w", rollbackErr))
		}
	}()

	result, err := tx.ExecContext(ctx,
		"UPDATE orders SET status = ? WHERE id = ? AND status = ?",
		"paid", orderID, "pending")
	if err != nil {
		return fmt.Errorf("mark order paid: %w", err)
	}
	changed, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("check order transition: %w", err)
	}
	if changed != 1 {
		return ErrOrderNotPending
	}

	if _, err := tx.ExecContext(ctx,
		"INSERT INTO outbox_events (id, kind, aggregate_id) VALUES (?, ?, ?)",
		eventID, "OrderPaid", orderID); err != nil {
		return fmt.Errorf("record OrderPaid event: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit payment and event intent: %w", err)
	}
	return nil
}
~~~

Đây là đoạn minh họa chưa chạy; placeholder `?`, tên bảng, cách lấy số dòng được cập nhật và cấu trúc lỗi cần khớp driver/schema thật. Một số driver không hỗ trợ `RowsAffected`; adapter phải dùng cách tương đương của engine đã chọn. `ErrOrderNotPending` là lỗi nghiệp vụ được khai báo ở package dùng use case, không phải method trên model. Ví dụ giả định `eventID` ổn định cho một ý định gửi và có ràng buộc duy nhất phù hợp. Hàm đặt tên `err` để defer có thể giữ cả lỗi nghiệp vụ lẫn lỗi rollback bằng `errors.Join` (Go 1.20 trở lên), đồng thời bỏ qua `sql.ErrTxDone` khi transaction đã kết thúc; nếu dự án hỗ trợ bản Go thấp hơn, cần cách ghép lỗi phù hợp baseline đó.

Giờ trạng thái `paid` và ý định phát `evt-42` cùng nằm trong một commit database. Một dispatcher riêng đọc hàng outbox rồi gửi event. Nếu broker tạm lỗi trước khi nhận, hàng vẫn còn để retry. Điều test có thể khẳng định sau lỗi ấy là “event intent đã được lưu và còn pending”, chứ chưa phải “broker đã nhận event”.

Outbox không tạo ra đúng-một-lần qua database và broker. Nếu broker nhận event nhưng dispatcher mất kết nối trước khi đánh dấu hàng đã gửi, dispatcher có thể gửi lại. Vì vậy event cần định danh ổn định; consumer có thể ghi nhận định danh đã xử lý để phát hiện lần giao lặp. Nếu muốn việc ghi nhận đó ngăn tác động nghiệp vụ bị lặp, lưu dấu đã xử lý phải nhất quán với thay đổi nghiệp vụ trong kho của consumer — thường là cùng transaction ở kho ấy. Retry chỉ an toàn khi cả phía phát và phía nhận có hợp đồng xử lý lặp phù hợp.

[Bài về job và invocation](/vi/notes/go/command-jobs-and-invocation/) đi sâu hơn vào log thao tác, phát lại và nguy cơ lặp side effect; ở đây ta chỉ cần hiểu vì sao test phải phân biệt ý định đã lưu với event đã được broker nhận.

## 6. Commit chưa rõ không đồng nghĩa với rollback

Hãy tách hai điều: điều database đã làm và điều client biết. Database có thể xử lý `COMMIT`, nhưng kết nối bị đứt trước khi client nhận xác nhận. Ở phía client, một lỗi khi gọi `Commit` không tự cho biết chắc transaction đã rollback. Hướng dẫn `database/sql` yêu cầu bỏ kết quả của các lệnh trước đó trên transaction nếu `Commit` lỗi; nó không cho phép ta dùng chúng để kết luận trạng thái cuối. Gọi `Rollback` sau lần gọi `Commit` lỗi cũng không phải cách đối soát: transaction `sql.Tx` đã kết thúc ở phía API và thao tác tiếp theo không thể cho client biết server đã lưu gì.

Context timeout cũng chỉ báo rằng caller không còn chờ được theo thời hạn đã đặt. Nó không tự chứng minh lệnh bên ngoài chưa chạy. Cách nhận biết commit cuối cùng phụ thuộc database, driver và giao thức. PostgreSQL nêu rõ trong tài liệu riêng về **libpq pipeline mode** rằng client chỉ nên coi `COMMIT` đã xác nhận khi nhận được kết quả tương ứng; đây là lưu ý về chế độ pipeline của libpq, không phải quy tắc riêng cho mọi driver Go.

Một test kiểm soát được kết quả “server chắc chắn từ chối commit” không thay cho test lỗi mất phản hồi quanh commit. Với thao tác cần retry, ứng dụng thường cần khóa idempotency hoặc mã operation ổn định để tra lại kết quả trước khi tạo thao tác mới. Ví dụ: tra cứu `A17` theo operation `pay-42`, xem trạng thái đơn và event intent, rồi quyết định tiếp tục, trả kết quả cũ hay báo cần đối soát. Nếu database không cung cấp đủ dữ liệu để phân biệt, trạng thái phải được giữ là chưa xác định cho đến khi đối soát; không đổi tên nó thành “đã rollback” để caller dễ xử lý hơn.

## 7. Giữ cả lỗi thao tác và lỗi dọn dẹp khi cả hai đều có ý nghĩa

Một transaction thường được mở với `defer tx.Rollback()` để mọi nhánh lỗi trước commit đều dọn transaction. Khi commit thành công, transaction đã kết thúc; rollback trì hoãn không hoàn tác gì. Với `database/sql`, thao tác trên transaction đã kết thúc có thể trả `sql.ErrTxDone`; đây không phải bằng chứng commit bị đảo ngược. Tài liệu Go cũng nói rằng ngay cả khi rollback trả lỗi, transaction không còn dùng được và không được commit.

Nếu một thao tác chính đã lỗi rồi việc rollback/dọn dẹp cũng lỗi, đừng âm thầm thay lỗi chính bằng lỗi cleanup hoặc vứt cả hai nếu chúng cần cho chẩn đoán. Ở Go 1.20 trở lên, `errors.Join` có thể giữ nhiều nguyên nhân để caller kiểm tra; nếu dự án hỗ trợ bản thấp hơn, dùng cách biểu diễn tương thích với baseline của dự án. Chỉ gộp những lỗi mà hợp đồng hoặc vận hành cần biết, và tránh báo rollback là lỗi mới khi transaction đã được commit thành công.

Mức kiểm tra phù hợp phụ thuộc điều cần bảo đảm. Fake nhanh và điều khiển được từng nhánh; integration test xác nhận hành vi của adapter trên database cụ thể; một bài kiểm tra có broker thật hoặc môi trường hợp đồng riêng mới cung cấp bằng chứng cho kết nối publisher. Không một test đơn lẻ nào chứng minh mọi lỗi, mọi lịch chạy hoặc việc giao event đúng một lần.

## 8. Tự kiểm tra: assertion nào bắt được event bị mất?

Đơn `A17` đã được chuyển sang `paid`, nhưng lời gọi gửi event báo lỗi. Chỉ assertion `errors.Is(err, ErrBrokerUnavailable)` có đủ chứng minh event sẽ được gửi không?

**Giải thích:** Không. Assertion đó chỉ xác nhận loại lỗi mà caller nhận được. Với cách gửi trực tiếp, hãy đọc lại trạng thái đơn và kiểm tra publisher/broker theo hợp đồng: nếu đơn đã `paid` nhưng event chưa được nhận, test đã bộc lộ một trạng thái thành công một phần. Với outbox, hãy kiểm tra đơn đã `paid` và hàng `evt-42` còn `pending`; test dispatcher riêng để kiểm tra retry, rồi kiểm tra consumer xử lý lặp theo event ID. Các assertion này theo dõi state và tác động bền vững, không phụ thuộc câu thông báo lỗi.

Đừng dùng lại chính hàm production để tự tính expected state rồi so với kết quả của nó; cùng một bug có thể nằm ở cả hai phía. Một expected state nhỏ và được nêu độc lập — `pending` trước commit, `paid` sau commit, `evt-42` đang chờ giao — là oracle dễ kiểm tra hơn. Điều đó không cấm test dùng chung fixture hoặc dữ liệu; nó nhắc ta giữ cách xác nhận độc lập với logic đang kiểm tra.

*Learning Test-Driven Development* minh họa trade-off này bằng hai assertion cho `factorial(5)`: so với phép tính viết riêng `5 * 4 * 3 * 2`, hoặc so với `5 * factorial(4)`. Cách thứ hai gọi hàm đang kiểm tra để tạo một phần kết quả mong đợi; nếu cùng một lỗi ảnh hưởng cả hai lần gọi, actual và expected có thể lệch theo cùng cách. Cách đầu lặp phép nhân nhưng dùng phép tính độc lập, nên có thể bắt được một số lỗi mà cách thứ hai bỏ qua. Đây không phải quy tắc xóa mọi phép lặp: oracle cần độc lập với lỗi đang tìm nhưng vẫn phải dễ đọc và đúng. Trong bài này, đọc lại trạng thái đơn hàng và outbox sau commit tạo bằng chứng độc lập hơn việc gọi use case để tự tính expected state.

## Tài liệu đối chiếu

- *Learning Test-Driven Development*, Chương 10, PDF trang 147–160: hợp đồng lỗi trong Error Wish List và ví dụ Go; đoạn Code Smell ở trang 159 cảnh báo việc test tự lặp lại logic implementation có thể che cùng một sai lầm, nhưng không cấm mọi sự trùng lặp.
- [Executing transactions — Go](https://go.dev/doc/database/execute-transactions): phạm vi `sql.Tx`, kết quả commit và cách dùng rollback trì hoãn.
- [Canceling in-progress operations — Go](https://go.dev/doc/database/cancel-operations): hủy thao tác database qua context.
- [Package `database/sql`](https://pkg.go.dev/database/sql): API transaction `Commit`, `Rollback` và trạng thái transaction đã kết thúc.
- [Package `errors`](https://pkg.go.dev/errors#Join): ghép nhiều lỗi mà caller vẫn có thể kiểm tra các nguyên nhân bên dưới.
- [PostgreSQL libpq Pipeline Mode](https://www.postgresql.org/docs/18/libpq-pipeline-mode.html): lưu ý xác nhận commit trong riêng chế độ pipeline.
- [Transactional outbox pattern — AWS Prescriptive Guidance](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html): lỗi dual-write, giao lặp và consumer idempotent.
- [Go Test Comments](https://go.dev/wiki/TestComments): giữ assertion tập trung vào hành vi, không phụ thuộc thông điệp lỗi mong manh.

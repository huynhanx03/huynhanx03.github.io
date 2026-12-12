---
title: "Kiểm thử thời gian, concurrency và cancellation"
category: "Go"
tags: ["golang", "testing", "concurrency", "time", "cancellation"]
description: "Theo dõi worker bằng tín hiệu đồng bộ thật, kiểm soát thời gian trong test và hiểu race detector phát hiện được gì."
updated: 2026-11-27
translationKey: "go/testing-time-concurrency-and-cancellation"
---

Một request gọi worker để lấy dữ liệu từ dịch vụ khác. Worker đang chờ phản hồi thì người dùng hủy request. Ta muốn chắc rằng worker nhận được tín hiệu hủy, trả về đúng trạng thái và không tiếp tục chạy ngầm.

Nếu test chỉ gọi `cancel()`, nó mới chứng minh caller đã gửi tín hiệu. Nếu test chờ `time.Sleep(10 * time.Millisecond)` rồi kiểm tra, nó chỉ đoán worker đã có đủ thời gian chạy. Hai điều đó chưa chứng minh worker đã kết thúc. Muốn kiểm tra concurrency đáng tin cậy, ta cần điều khiển thứ tự bằng đồng bộ hóa và quan sát một tín hiệu hoàn tất có ý nghĩa.

## 1. Tách tín hiệu hủy khỏi việc worker đã dừng

`context.CancelFunc` yêu cầu operation dừng bằng cách hủy context; việc đóng `ctx.Done()` có thể xảy ra không đồng bộ sau khi hàm cancel trả về. Cancel không chờ worker kết thúc, không cưỡng bức goroutine thoát, cũng không tự đóng connection hay hoàn tác công việc bên ngoài. Worker phải truyền context xuống dependency và chủ động chọn nhánh cancellation khi chờ; xem thêm [vòng đời của context](/vi/notes/go/context/).

Trong ví dụ này, dependency chưa trả dữ liệu. Trạng thái mong muốn là:

| Thời điểm | Dependency | Context | Worker |
| --- | --- | --- | --- |
| Trước khi test hủy | Chưa có kết quả | Còn hiệu lực | Đang chờ |
| Sau khi gọi `cancel()` | Vẫn chưa có kết quả | Việc hủy được yêu cầu; `Done` sẽ đóng để báo tín hiệu | Có thể thức dậy khi tín hiệu tới và tự chọn nhánh hủy |
| Sau tín hiệu hoàn tất | Vẫn chưa có kết quả | Đã hủy | Đã chạy xong phần cleanup và thoát |

`ctx.Done()` là tín hiệu yêu cầu dừng. Một channel `done` do worker đóng khi sắp thoát là bằng chứng worker đã đi tới ranh giới kết thúc. Trong code thật, các dependency cũng phải hợp tác với context; nếu một thư viện bị kẹt trong thao tác không thể hủy, caller không thể biến cancellation thành một lệnh cưỡng bức dừng.

## 2. Vì sao `time.Sleep` không phải tín hiệu hoàn tất

Giả sử test gọi một hàm khởi chạy goroutine rồi ngủ 10 ms trước khi đọc mock. Con số 10 ms không tạo ra quan hệ thứ tự giữa goroutine và test. Máy nhanh có thể làm worker xong sớm; máy bận, scheduler hoặc CI khác có thể khiến worker chưa được chạy khi thời gian ấy hết. Tăng lên 100 ms chỉ làm test chậm hơn và giảm xác suất lỗi, chứ không biến phỏng đoán thành bảo đảm.

Mistake #86 minh họa bằng một mock publisher. `getBestFoo` trả về phần tử đầu tiên ngay, trong khi goroutine nền gọi `Publish` với một slice kết quả. Test ngủ 10 ms rồi mới đọc slice mà mock ghi lại. Mutex có thể bảo vệ field slice của mock khi ghi và đọc, nhưng không báo cho test biết `Publish` đã chạy hay chưa. Test có thể đọc an toàn giá trị rỗng hoặc cũ rồi thất bại; an toàn truy cập bộ nhớ và đúng thứ tự sự kiện là hai câu hỏi khác nhau.

Sách đưa ra retry có giới hạn như bước cải thiện đầu tiên: kiểm tra assertion, đợi một khoảng ngắn rồi kiểm tra lại tối đa một số lần. Nếu điều kiện xuất hiện sớm, helper trả về ngay nên test không phải chờ hết một khoảng cố định; số lần thử vẫn giới hạn thời gian và cho phép test thất bại rõ ràng. Cách này tốt hơn một lần `Sleep` thụ động khi chưa có tín hiệu để chờ, nhưng vẫn là polling dựa trên thời gian: worker đến sau deadline thì test vẫn đỏ. Tránh vòng lặp bận không có khoảng nghỉ và chọn deadline đủ cho môi trường mà suite cần hỗ trợ.

Nếu mock có thể gửi slice đã publish qua channel, test nhận đúng sự kiện rồi kiểm tra số phần tử hoặc nội dung. Có thể dùng `select` với `time.After` để đặt giới hạn chờ, tránh việc publisher hỏng làm treo cả suite. Việc nhận channel là điều kiện thành công; timeout chỉ là watchdog. Ưu tiên đồng bộ khi thiết kế có tín hiệu hoàn tất tự nhiên. Nếu chưa có tín hiệu đó, xem lại API hoặc vòng đời trước; chỉ dùng retry khi thật sự khó đồng bộ trực tiếp.

## 3. Đồng bộ theo sự kiện và đặt ranh giới hoàn tất

Với channel, test có thể đợi đúng kết quả mà worker gửi. Một lần gửi và lần nhận tương ứng tạo quan hệ đồng bộ theo memory model của Go, nên test không phải đoán worker đã chạy qua tới đâu. Nếu chỉ cần xác nhận một tác vụ đã trả về, channel `done` có thể được đóng bằng `defer` ngay trong worker.

Vị trí đóng `done` rất quan trọng. Nếu worker đóng channel ngay khi bắt đầu nhưng vẫn còn xử lý sau đó, test sẽ nhận tín hiệu quá sớm. Đặt `defer close(done)` ở đầu goroutine để nó chạy khi goroutine sắp return; các cleanup được đăng ký sau đó sẽ chạy trước theo thứ tự LIFO.

`sync.WaitGroup` phù hợp khi test sở hữu một nhóm tác vụ đã đăng ký và chỉ cần đợi tất cả chúng hoàn thành. Nó không tự theo dõi goroutine con mà worker tự tạo nhưng không thêm vào nhóm. Xem thêm [cách dùng WaitGroup để quản lý vòng đời tác vụ](/vi/notes/go/waitgroups-conditions-and-lifecycles/). Chọn một tín hiệu khớp với hợp đồng: kết quả đã xuất hiện, một công việc đã hoàn tất, hay toàn bộ nhóm đã kết thúc. Ba điều này không phải lúc nào cũng giống nhau.

## 4. Kiểm soát thời gian theo loại quyết định

Nếu hàm chỉ cần biết một cutoff để tính toán, truyền `time.Time` vào như dữ liệu đầu vào thường là cách ngắn nhất. Ví dụ, `trimBefore(cutoff)` có thể được test với sự kiện lúc 09:59, 10:00 và 10:01 khi cutoff là 10:00. Test xác định rõ sự kiện đúng tại ranh giới được giữ hay bị loại, thay vì phụ thuộc lúc nó tình cờ gọi `time.Now()`. Nếu test dùng package `_test` bên ngoài, một clock private trong struct cũng không thể được gán trực tiếp; một tham số thời gian công khai có thể là API tự nhiên hơn khi cutoff vốn do caller cung cấp.

Nếu một đối tượng phải đọc giờ nhiều lần hoặc tạo timer, clock có thể là dependency của đối tượng. Test thay dependency đó bằng clock kiểm soát được; code production dùng `time.Now` và timer thật. Chỉ thêm abstraction khi hành vi phụ thuộc nhiều lần đọc thời gian hoặc timer. Một biến global có thể thay `time.Now` nhưng khiến các test chia sẻ trạng thái, khó cô lập và khó chạy song song.

Giả sử cache loại sự kiện cũ hơn một khoảng thời gian tính từ hiện tại. Nếu phép tính gọi `time.Now()` bên trong, sự kiện nằm sát cutoff có thể rơi vào hai phía khác nhau khi máy bị tải hoặc goroutine được lên lịch trễ. Nếu chỉ cần tính một cutoff, truyền thời điểm đó vào hàm. Nếu đối tượng tự đọc giờ nhiều lần, có thể truyền một hàm nhỏ như `now func() time.Time`; code production gán `time.Now`, còn test trả về một thời điểm cố định. Đừng thay `time.Now` bằng biến global có thể sửa trong test: test song song sẽ tranh nhau cùng một trạng thái. Nếu package test nằm ngoài package production, nó cũng không thể gán trực tiếp field clock không export; khi ấy tham số đầu vào hoặc constructor dành cho dependency thường rõ ràng hơn. Nếu logic còn dùng `time.After`, seam cần điều khiển cả timer liên quan, không chỉ đồng hồ đọc giờ.

Khi kiểm tra logic dùng API thời gian thật của Go như `time.After` hoặc `context.WithTimeout`, `testing/synctest` có thể điều khiển thời gian trong một bubble thay vì phải chờ ngoài đời. Với phép so sánh một mốc thời gian, truyền mốc cố định vẫn đơn giản hơn dựng cả một clock.

## 5. `testing/synctest`: thời gian ảo và trạng thái quiescent

`testing/synctest` có trong thư viện chuẩn và ổn định từ Go 1.25. `synctest.Test` chạy test trong một bubble cô lập; các goroutine được tạo bên trong bubble thuộc cùng phạm vi và package `time` dùng clock ảo. Thời gian chỉ tiến khi các goroutine trong bubble đều bị chặn theo cách bubble có thể xác định. Nếu bubble không thể tiến và không còn cách đánh thức goroutine, `Test` báo deadlock thay vì để test treo vô hạn.

`synctest.Wait()` chờ tới khi các goroutine khác trong bubble đều **durably blocked**: chúng đang chờ một sự kiện chỉ có thể đến từ goroutine trong cùng bubble. Điều đó giúp test biết hệ thống đã tạm ổn định để quan sát. Nhưng “đang bị chặn” không đồng nghĩa “đã thoát”. Một worker bị chặn vĩnh viễn trên dependency vẫn durably blocked; test cần thêm tín hiệu completion để chứng minh worker đã return.

Bubble là một ranh giới cô lập. Network và process bên ngoài không trở thành sự kiện thời gian ảo chỉ vì test gọi `synctest.Test`; tài liệu Go khuyên tránh I/O bên ngoài trong bubble hoặc dùng fake phù hợp, chẳng hạn `net.Pipe` cho một số test network. Dùng `synctest` khi cần kiểm soát timer hoặc điểm ổn định giữa các goroutine; channel và `WaitGroup` vẫn đủ cho nhiều test không phụ thuộc thời gian.

Trong Go 1.27, `synctest.Sleep(d)` có thể đợi thời gian trong bubble tiến thêm `d` và chờ các goroutine còn lại ổn định. Bài này dùng `Test` và `Wait`, có từ Go 1.25, để ví dụ không phụ thuộc API mới hơn.

## 6. Ví dụ: hủy request khi worker đang chờ dependency

Hàm dưới đây đợi một kết quả hoặc cancellation. Dependency trong test là một channel chưa gửi dữ liệu, vì vậy worker không thể hoàn thành bằng nhánh thành công.

```go
func awaitDependency(ctx context.Context, dependency <-chan string) (string, error) {
	select {
	case value, ok := <-dependency:
		if !ok {
			return "", errors.New("dependency closed")
		}
		return value, nil
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

func TestWorkerStopsWhenRequestIsCanceled(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		dependency := make(chan string)
		defer close(dependency)

		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()

		result := make(chan error, 1)
		done := make(chan struct{})
		go func() {
			defer close(done)
			_, err := awaitDependency(ctx, dependency)
			result <- err
		}()

		// The worker must be waiting on the dependency or context before the test continues.
		synctest.Wait()
		cancel()

		select {
		case err := <-result:
			if !errors.Is(err, context.Canceled) {
				t.Fatalf("worker error = %v, want context.Canceled", err)
			}
		case <-time.After(time.Second):
			t.Fatal("worker did not report cancellation")
		}

		select {
		case <-done:
		case <-time.After(time.Second):
			t.Fatal("worker did not terminate")
		}
		synctest.Wait()
	})
}
```

Trình tự test có ba mốc. Đầu tiên, `synctest.Wait` chờ tới khi worker bị chặn trong `select`, nên test không hủy request trước cả khi worker bắt đầu chờ. Tiếp theo, `cancel()` đánh thức nhánh `ctx.Done`; test kiểm tra lỗi là `context.Canceled`, chứ không chỉ kiểm tra rằng hàm cancel đã được gọi. Cuối cùng, worker gửi kết quả rồi return; `defer close(done)` chỉ đóng `done` khi goroutine sắp thoát. Test chờ cả kết quả lẫn channel này.

`time.After` ở đây là watchdog: nếu worker không phản ứng, test thất bại. Vì code chạy trong bubble, timer dùng thời gian ảo. Test còn sở hữu `dependency` và đóng nó khi thoát để dọn worker nếu một lỗi khiến nhánh timeout xảy ra. Đoạn code minh họa contract và chưa được biên dịch hay chạy trong repository này.

Nếu thay đổi thứ tự để dependency trả kết quả và worker nhận kết quả xong trước khi gọi `cancel`, test phải nhận kết quả thành công. Nếu dependency đã sẵn sàng đúng lúc `ctx.Done` cũng đóng, `select` có thể chọn bất kỳ case nào; Go không ưu tiên cancellation. Nếu nghiệp vụ bắt buộc cancellation phải thắng trong tình huống đồng thời, cần thể hiện chính sách ưu tiên trong code và kiểm tra chính sách ấy riêng.

## 7. Race detector bổ sung bằng chứng, nhưng không chứng minh tính đúng đắn

Lệnh `go test -race ./...` biên dịch và chạy test với race detector. Detector instrument các truy cập bộ nhớ để báo data race mà chương trình thực sự chạm tới trong lần chạy đó. Báo cáo chỉ ra các truy cập xung đột, vị trí file/dòng và stack trace của các goroutine; stack nơi goroutine được tạo giúp lần theo công việc bắt nguồn từ đâu. Khi đọc báo cáo, hãy tìm access cụ thể, so sánh hai stack trace rồi lần lên nơi tạo goroutine và nơi lịch chạy được thiết lập. Sách xem cảnh báo là một data race đã quan sát được, không phải thông báo suy đoán; hãy điều tra hai access và quan hệ đồng bộ thay vì bỏ qua cảnh báo. Ngược lại, không có báo cáo chỉ cho biết lần chạy đó chưa bắt gặp race.

Detector chỉ thấy đường đi thực sự được thực thi. Nếu test không tạo ra lịch chạy làm hai goroutine cùng chạm vào đoạn lỗi, detector không có bằng chứng để báo. Chạy test nhiều lần hoặc dùng workload thực tế có thể làm tăng cơ hội bắt gặp một lịch chạy khác, nhưng không bảo đảm mọi lịch đã được thử. Sách giải thích cơ chế theo dõi quan hệ xảy ra-trước bằng vector clock: nó mô hình hóa thứ tự do đồng bộ hóa tạo ra, không so sánh timestamp trên đồng hồ. Đây là lời giải thích cơ chế; kết luận thực hành vẫn là báo cáo chỉ nói về truy cập đã quan sát, còn một lần chạy sạch không chứng minh mọi đường đi đều không có race.

Data race xảy ra khi nhiều goroutine truy cập đồng thời cùng một biến, có ít nhất một lần ghi, và các thao tác xung đột không được đồng bộ đúng cách. Đây chỉ là một loại lỗi concurrency. Detector không chứng minh worker sẽ kết thúc, không tìm mọi deadlock hoặc starvation, và không xác nhận quy tắc nghiệp vụ được giữ khi thứ tự sự kiện thay đổi. Test vẫn cần kiểm tra kết quả, trạng thái và tín hiệu dừng phù hợp. `-race` có yêu cầu về cgo và chỉ hỗ trợ một số nền tảng; chi phí thời gian và bộ nhớ có thể tăng đáng kể. Tài liệu Go đưa mức thường gặp khoảng 2–20 lần thời gian và 5–10 lần bộ nhớ, nhưng con số thực tế phụ thuộc chương trình và môi trường. Vì chi phí đó, sách khuyên đưa detector vào vòng phát triển cục bộ và CI thay vì bật đại trà trong production; chạy bản có instrument dưới workload thật là một phép chẩn đoán có mục đích, cần cân nhắc chi phí và phạm vi.

Nếu dùng build constraint `!race`, file bị loại khỏi bản build có race detector. Đừng đặt chính logic cần kiểm tra trong nhánh chỉ chạy khi tắt `-race`, nếu không test sẽ không quan sát được nó. Chọn test hoặc workload có khả năng đi qua các tương tác đồng thời quan trọng, rồi xem detector như một công cụ bổ sung cho assertion và thiết kế vòng đời goroutine.

## 8. Tự kiểm tra: chứng minh điều gì đã xảy ra?

Một worker ghi kết quả vào mock sau một network call. Test gọi hàm, đợi `time.Sleep(20 * time.Millisecond)`, rồi đọc mock. Trên máy phát triển test luôn xanh, còn CI thỉnh thoảng đọc được mock rỗng.

Hãy thay thời gian đoán bằng tín hiệu completion: cho worker gửi kết quả qua channel hoặc đóng `done` sau khi xử lý và cleanup xong; test nhận tín hiệu đó rồi kiểm tra kết quả. Nếu muốn bảo đảm worker đang ở trạng thái chờ trước khi test thay đổi input, đồng bộ tới đúng trạng thái ấy bằng channel hoặc `synctest.Wait`. Đặt timeout làm watchdog để lỗi không treo test. Nếu hành vi còn phụ thuộc timer, điều khiển giờ bằng thời điểm đầu vào, clock dependency hoặc bubble `synctest`. Chạy `-race` để tìm data race trên những lịch chạy thực sự được thực thi; không dùng kết quả sạch thay cho bằng chứng worker đã kết thúc.

### Nguồn đọc

- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Ch.11: #83, PDF pp.286–288; #86, PDF pp.294–297; #87, PDF pp.298–301.
- [Go data race detector](https://go.dev/doc/articles/race_detector) — phạm vi phát hiện, yêu cầu nền tảng và chi phí thường gặp.
- [Package `testing/synctest`](https://pkg.go.dev/testing/synctest) và [Testing Time](https://go.dev/blog/testing-time) — bubble, clock ảo, `Test`, `Wait` và API ổn định từ Go 1.25.
- [Go 1.27.4 package documentation for `testing/synctest`](https://pkg.go.dev/testing/synctest@go1.27.4) — `synctest.Sleep` có từ Go 1.27.
- [Package `context`](https://pkg.go.dev/context) — cancellation là tín hiệu hợp tác qua `Done`/`Err`.
- [Go memory model](https://go.dev/ref/mem) — quan hệ đồng bộ giữa channel send và receive.
- [Package `sync`](https://pkg.go.dev/sync) — vòng đời và semantics của `WaitGroup`.

---
title: "errgroup: gom kết quả, lỗi và vòng đời tác vụ"
category: "Go"
tags: ["golang", "concurrency", "errgroup", "errors", "context"]
description: "Dùng errgroup khi nhiều goroutine cùng phục vụ một thao tác; hiểu lỗi đầu tiên, cancellation hợp tác, giới hạn concurrency và những gì group không thể hoàn tác."
updated: 2026-11-28
translationKey: "go/errgroup-and-concurrent-errors"
---

Một trang hồ sơ cần dữ liệu từ ba nơi: thông tin người dùng, quyền truy cập và tùy chọn hiển thị. Gọi lần lượt thì nguồn chậm nhất quyết định gần như toàn bộ thời gian chờ. Gọi song song có thể rút ngắn thời gian, nhưng ta cần một điểm thống nhất để biết tất cả phần việc đã kết thúc và trả lỗi nếu một phần thất bại.

`errgroup` ghép hai việc thường phải tự phối hợp: chạy một nhóm hàm trả `error`, rồi chờ cả nhóm. Khi tạo group cùng một context, lỗi của một hàm còn gửi tín hiệu hủy tới các hàm còn lại. Tín hiệu đó là lời yêu cầu hợp tác; group không thể cưỡng bức goroutine dừng và không hoàn tác thay đổi đã xảy ra.

## Từ WaitGroup tới một nhóm có lỗi

`sync.WaitGroup` trả lời câu hỏi “những việc đã đăng ký xong chưa?”. Nó không có chỗ chuẩn để hàm thành viên trả lỗi cho caller. Ta có thể tự tạo error channel, thu kết quả rồi đóng channel đúng lúc, nhưng khi các việc cùng thuộc một thao tác, `errgroup.Group` gói phần chờ và chọn lỗi vào một API.

Mỗi lời gọi `g.Go` bắt đầu một hàm `func() error`. `g.Wait()` chờ tất cả các hàm đã được thêm vào group trả về, rồi trả một lỗi khác nil đầu tiên mà group ghi nhận. Nếu không hàm nào trả lỗi, `Wait` trả nil. Có thể wrap lỗi tại nơi phát sinh để caller biết phần nào thất bại; bài [xử lý lỗi trong Go](/vi/notes/go/errors/) giải thích `%w`, `errors.Is` và `errors.As`.

Hãy thêm các hàm trước khi gọi `Wait`; lần gọi `Go` đầu tiên phải xảy ra trước `Wait`. `errgroup` chỉ thu các giá trị lỗi được trả về. Nó không biến panic thành error hay tự recover panic.

Group zero-value dùng được: không giới hạn số goroutine và không có context để hủy khi lỗi. Một group thuộc về một nhóm công việc; không tái sử dụng nó cho batch khác sau khi `Wait` kết thúc. Khi lỗi của một thành viên phải yêu cầu các thành viên cùng thao tác dừng, thường ta tạo group bằng `errgroup.WithContext`.

## Ba nguồn dữ liệu, ba kết quả riêng

Trong ví dụ, mỗi lời gọi chỉ ghi vào biến kết quả riêng của mình. Caller chỉ ghép response sau `Wait`, vì vậy nó không đọc dữ liệu khi các hàm còn đang ghi:

```go
func loadPage(ctx context.Context, userID string) (Page, error) {
	group, groupCtx := errgroup.WithContext(ctx)

	var profile Profile
	var permissions Permissions
	var preferences Preferences

	group.Go(func() error {
		value, err := loadProfile(groupCtx, userID)
		if err != nil {
			return fmt.Errorf("load profile: %w", err)
		}
		profile = value
		return nil
	})

	group.Go(func() error {
		value, err := loadPermissions(groupCtx, userID)
		if err != nil {
			return fmt.Errorf("load permissions: %w", err)
		}
		permissions = value
		return nil
	})

	group.Go(func() error {
		value, err := loadPreferences(groupCtx, userID)
		if err != nil {
			return fmt.Errorf("load preferences: %w", err)
		}
		preferences = value
		return nil
	})

	if err := group.Wait(); err != nil {
		return Page{}, err
	}

	return Page{
		Profile:     profile,
		Permissions: permissions,
		Preferences: preferences,
	}, nil
}
```

Đoạn trích cần `context`, `fmt` và `golang.org/x/sync/errgroup`; các kiểu cùng hàm `loadProfile`, `loadPermissions`, `loadPreferences` là API của ứng dụng. Giả định `ctx` khác nil và ba hàm con nhận rồi tôn trọng context. Ba biến được ghi bởi ba goroutine khác nhau; caller chỉ đọc chúng sau khi `Wait` trả. Nếu nhiều goroutine cùng append vào một slice hoặc cùng sửa một map, đổi sang `errgroup` không tự làm truy cập đó an toàn: vẫn cần ownership, khóa hoặc một collector.

Ví dụ có thể trả response chỉ khi cả ba nguồn thành công. Nếu quyền truy cập lỗi sớm, `errgroup` hủy `groupCtx`; hai lời gọi còn lại có thể dừng nếu API của chúng quan sát context. `Wait` vẫn đợi cả hai hàm ấy trả về trước khi `loadPage` trở lại. Hợp đồng completion này giống ranh giới chờ đã học ở [WaitGroup và vòng đời tác vụ](/vi/notes/go/waitgroups-conditions-and-lifecycles/), còn tín hiệu yêu cầu dừng được giải thích trong [Context](/vi/notes/go/context/).

## Lỗi đầu tiên được ghi nhận không phải lỗi xảy ra sớm nhất theo đồng hồ

Giả sử profile trả lỗi sau 80 ms, còn permissions bắt gặp lỗi sau 30 ms. Nếu scheduling làm goroutine profile ghi lỗi vào group trước, `Wait` có thể trả lỗi profile, dù lỗi permissions xuất hiện trước theo thời gian thực. Thứ tự bắt đầu, thứ tự lỗi trong hệ thống bên ngoài và thứ tự group quan sát các lần trả về là ba thứ khác nhau.

Vì vậy, “lỗi đầu tiên” nghĩa là lỗi khác nil đầu tiên group ghi nhận. Nó không phải tập hợp mọi lỗi, không phải lỗi nghiêm trọng nhất và cũng không phải cam kết chọn lỗi có timestamp nhỏ nhất. Nếu caller cần tất cả lỗi độc lập, hãy thiết kế một kết quả tập hợp riêng thay vì trông chờ `errgroup` lưu chúng.

Các hàm thành viên nên trả lỗi có ngữ cảnh, chẳng hạn `fmt.Errorf("load profile: %w", err)`. `Wait` chuyển một lỗi đó về caller; caller có thể quyết định trả lỗi, ghi log ở ranh giới cuối hoặc chuyển nó sang lỗi thuộc API của mình.

## WithContext phát tín hiệu hủy nhưng không ép dừng

`groupCtx` là context con của `ctx`. Nó bị hủy khi một hàm trong group trả lỗi khác nil, hoặc khi `Wait` trả về—tùy điều kiện nào đến trước. Trường hợp thứ hai cũng xảy ra khi mọi việc thành công. Vì vậy không dùng `groupCtx` cho công việc bắt đầu sau `Wait`; context ấy đã hết vòng đời.

Một hàm con phải truyền context xuống database, HTTP client hoặc vòng lặp do nó sở hữu, rồi xử lý `ctx.Done()` tại điểm có thể chờ. Nếu API nền không hỗ trợ context, hoặc CPU loop không kiểm tra nó, tín hiệu hủy không thể cắt ngang lời gọi. `Wait` tiếp tục chờ cho tới khi hàm trả về. Chính sách của group cũng không đổi context mà caller đưa vào: `WithContext` tạo context con để hủy các thành viên trong nhóm.

Hủy context cũng không tự khiến `Wait` trả `context.Canceled`. `Wait` trả lỗi mà một hàm thành viên thực sự trả về. Nếu mọi hàm bỏ qua context rồi trả nil, `Wait` có thể trả nil ngay cả khi context cha đã bị hủy. Hãy để các tác vụ trả lỗi hủy phù hợp khi hợp đồng của thao tác yêu cầu caller nhận biết việc đó.

Khi `Wait` trả, tất cả hàm đã thêm vào group đều đã kết thúc. Điều đó không có nghĩa chúng đều làm xong việc nghiệp vụ thành công: một số có thể đã thoát vì cancellation. Cũng không có nghĩa goroutine không được đăng ký ở nơi khác đã kết thúc. Phạm vi chờ chỉ gồm các hàm được thêm vào group này.

## Giới hạn số việc đang chạy

Group không giới hạn concurrency theo mặc định. Nếu ta thêm một hàm cho từng triệu bản ghi, có thể tạo ra quá nhiều goroutine và lời gọi đồng thời tới dependency. `SetLimit(n)` đặt giới hạn số hàm group đang hoạt động. Khi đã đủ `n`, lời gọi `Go` tiếp theo chặn goroutine đang thêm việc cho tới khi có chỗ. Đây là backpressure khi dispatch; nó không phải giới hạn tốc độ theo giây, giới hạn bộ nhớ của toàn pipeline hay giới hạn của group khác.

```go
group.SetLimit(8)
for _, task := range tasks {
	task := task
	group.Go(func() error {
		return process(groupCtx, task)
	})
}
if err := group.Wait(); err != nil {
	return err
}
```

Ví dụ dùng `groupCtx` đã được tạo từ `errgroup.WithContext`. `SetLimit(8)` giữ tối đa tám hàm của group hoạt động cùng lúc, nhưng caller vẫn có thể giữ toàn bộ `tasks` trong bộ nhớ. Lời gọi `Go` đang chờ chỗ cũng không tự nhận context; nếu muốn dừng vòng dispatch khi đã thấy cancellation, kiểm tra context trong vòng lặp, đồng thời vẫn chấp nhận rằng cancellation có thể đua với lần kiểm tra và lần thêm kế tiếp.

Giới hạn âm nghĩa là không giới hạn; giới hạn 0 ngăn mọi lời gọi `Go` bắt đầu. Không thay giới hạn khi còn hàm của group hoạt động. `TryGo` chỉ bắt đầu hàm nếu hiện còn chỗ và trả `false` nếu không; caller phải chọn rõ khi nào thử lại, đưa việc vào queue hay từ chối nó. `TryGo` không xếp việc chờ giúp ta.

## Một giới hạn nhỏ vẫn có thể gây deadlock

`SetLimit` giới hạn goroutine của group, không phân tích quan hệ phụ thuộc giữa chúng. Nếu đặt limit 1, hàm đang chiếm slot gọi tiếp `g.Go` để thêm việc con vào chính group ấy, lời gọi `Go` bên trong sẽ chờ một slot trống. Slot chỉ trống khi hàm hiện tại trả về, nhưng hàm hiện tại đang chờ `Go`; không bên nào tiến triển.

Thiết kế thường dễ theo dõi hơn là đăng ký các đơn vị công việc ở một nơi, hoặc dùng worker pool có queue và vòng đời rõ. Nếu một tác vụ thật sự phải đẻ thêm tác vụ, cần tính cả slot cha/con, chỗ queue, người thu kết quả và việc gì giải phóng mỗi điểm chờ. `SetLimit` đơn lẻ không giải quyết vòng chờ.

## Cancellation không rollback side effect

Quay lại câu hỏi ba nguồn. Nếu hàm ghi preference đã commit thay đổi trước khi hàm profile trả lỗi, `errgroup` không tự hoàn tác preference. Một worker khác có thể đã gửi email, ghi file hoặc gọi API ngoài trước khi quan sát `groupCtx.Done()`. Cancellation chỉ giúp các bước còn có thể dừng tránh tiếp tục việc không cần thiết; nó không đưa hệ thống bên ngoài về trạng thái trước đó.

Nếu yêu cầu là “hoặc cả ba thay đổi cùng thành công, hoặc không thay đổi gì”, phải có giao thức đảm bảo tính nguyên tử phù hợp: một transaction trong phạm vi database, thao tác idempotent kèm bù trừ được thiết kế cẩn thận, hoặc workflow có trạng thái phục hồi. Chạy ba lời gọi song song rồi dùng `errgroup` chỉ giải quyết phối hợp lỗi và chờ; nó không biến nhiều dịch vụ độc lập thành một transaction.

## Tự kiểm tra

Một trong ba lời gọi trong ví dụ trả lỗi. Điều đó có bảo đảm hai side effect còn lại chưa xảy ra không?

**Không.** Group phát cancellation khi ghi nhận lỗi, nhưng hai hàm kia có thể đã hoàn thành side effect, có thể đang ở API không hỗ trợ context, hoặc có thể bỏ qua tín hiệu dừng. Sau đó `Wait` vẫn đợi chúng trả về. Caller nhận một lỗi đại diện từ group, không nhận rollback. Nếu tính nguyên tử là yêu cầu, cần đặt nó vào hợp đồng của các thao tác và cơ chế transaction/compensation riêng.

## Nguồn đọc và phạm vi áp dụng

- *100 Go Mistakes*, chương 9, #73 “Not using errgroup”, PDF pp.248–250: gom kết quả song song, chờ nhóm, truyền lỗi và hủy hợp tác qua context.
- [`errgroup` package, `golang.org/x/sync` v0.25.0](https://pkg.go.dev/golang.org/x/sync@v0.25.0/errgroup) — đối chiếu `Go`, `Wait`, `WithContext`, `SetLimit` và `TryGo` ngày 28/11/2026; chọn phiên bản phù hợp với `go.mod` của dự án.
- [Kho chính thức `golang.org/x/sync`](https://go.googlesource.com/sync/) — mã nguồn và lịch sử phiên bản của module.
- [Go Code Review Comments: Contexts và Handle Errors](https://go.dev/wiki/CodeReviewComments) — truyền context tường minh và xử lý lỗi trả về.
- [Go Style Guide: Synchronous Functions](https://google.github.io/styleguide/go/decisions.html#synchronous-functions) — giữ vòng đời công việc đồng thời trong phạm vi dễ theo dõi.
- [sync.WaitGroup](https://pkg.go.dev/sync#WaitGroup) — hàm ghi kết quả kết thúc trước khi caller đọc sau `Wait`; xem hợp đồng hoàn tất và đồng bộ hóa; đối chiếu ngày 28/11/2026.

Các ví dụ được suy luận từ trang sách và hợp đồng API, không được chạy trong lượt viết này. `errgroup` thuộc module ngoài chuẩn; hãy chọn phiên bản module phù hợp với `go.mod` của dự án thay vì cho rằng thư viện được cài sẵn cùng Go.

---
title: "Dữ liệu test, isolation và thứ tự chạy"
category: "Go"
tags: ["golang", "testing", "fixtures", "isolation"]
description: "Dựng fixture riêng cho từng test, dùng table case đúng chỗ, dọn tài nguyên theo lifetime và kiểm tra an toàn trước khi chạy song song."
updated: 2026-11-27
translationKey: "go/testing-fixtures-isolation-and-order"
---

Một test cập nhật trạng thái session trong database test và đồng hồ giả; test kế tiếp đọc cùng session nhưng tin rằng nó vẫn ở trạng thái ban đầu. Chạy riêng từng test thì cả hai đều có vẻ đúng. Chạy chung hoặc đổi thứ tự, test thứ hai có thể thất bại vì test thứ nhất đã để lại state.

Vấn đề nằm ở cách dựng và chia sẻ fixture, không phải ở việc test viết thành bảng hay chạy nhanh chậm. Ta sẽ đi từ một database test và clock dùng chung đến fixture riêng cho từng scenario, rồi mới xem lúc nào có thể chạy song song. Nếu cần ôn cách chọn tầng test và các công cụ Go, xem [bài về kiểm thử hành vi theo đúng tầng](/vi/notes/go/testing-behavior-boundaries-and-top-down/). Quy tắc bên dưới cũng theo ranh giới của repository: struct model giữ dữ liệu, còn service giữ quyết định nghiệp vụ.

## Hai test dùng chung database và clock

Giả sử service đánh dấu session hết hạn khi thời điểm hiện tại không còn đứng trước `ExpiresAt`. `sharedEnv` được tạo một lần ở cấp package: nó mở một database test, ghi vào đó session còn hạn và tạo fake clock ở `baseTime`. Test A kiểm tra session còn hạn; test B đẩy clock qua hạn rồi service cập nhật chính hàng đó. Helper mở database và các kiểu phụ trợ được lược để tập trung vào vòng đời fixture; các code block trong bài là mảnh ghép, không phải một file độc lập có đủ imports.

~~~go
var (
	baseTime  = time.Date(2026, 10, 31, 9, 0, 0, 0, time.UTC)
	sharedEnv = newSessionEnvironment(baseTime, baseTime.Add(time.Hour))
)

func TestA_UnexpiredSessionIsActive(t *testing.T) {
	if err := sharedEnv.service.ExpireDue(context.Background(), "session-1"); err != nil {
		t.Fatalf("ExpireDue(%q): %v", "session-1", err)
	}
	got := sharedEnv.store.Get("session-1")
	if got.Status != "active" {
		t.Fatalf("ExpireDue(%q) status = %q, want %q", "session-1", got.Status, "active")
	}
}

func TestB_ExpiredSessionIsMarked(t *testing.T) {
	sharedEnv.clock.Set(baseTime.Add(2 * time.Hour))
	if err := sharedEnv.service.ExpireDue(context.Background(), "session-1"); err != nil {
		t.Fatalf("ExpireDue(%q): %v", "session-1", err)
	}
	got := sharedEnv.store.Get("session-1")
	if got.Status != "expired" {
		t.Fatalf("ExpireDue(%q) status = %q, want %q", "session-1", got.Status, "expired")
	}
}
~~~

Hai test cùng giữ tham chiếu tới `sharedEnv`, nên cùng dùng một database, một hàng session và một clock. Test B thay đổi clock rồi service ghi trạng thái vào database. Nếu A chạy trước B, nó thấy session còn hạn và cả hai đều xanh. Nếu B chạy trước A, clock đã tiến hai giờ và hàng session đã thành `expired`; A đọc state của B rồi thất bại. Mỗi test đúng khi chạy riêng không có nghĩa chúng độc lập khi cùng chạy trong một tiến trình.

### Một bài test vẫn có giá trị khi tính năng đã tồn tại

Đầu Chương 12, khả năng thay đổi tỷ giá đã nằm trong `Bank`; việc còn thiếu là cho phép kiểm tra hành vi ấy một cách rõ ràng. Test cũ đổi 10 EUR sang USD với tỷ giá 1.2. Test được mở rộng bằng cách đổi cùng cặp tiền sang tỷ giá 1.3 rồi chuyển đổi lại:

| Thời điểm trong test | Tỷ giá EUR → USD | Kết quả đổi `10 EUR` |
| --- | ---: | ---: |
| Trước khi sửa tỷ giá | 1.2 | `12 USD` |
| Sau `AddExchangeRate("EUR", "USD", 1.3)` | 1.3 | `13 USD` |

Test xanh ngay lần đầu mà không cần thêm code sản xuất. Nó có ích vì xác nhận độ tin cậy vào một hành vi đã có, ghi lại cách dùng hành vi ấy như tài liệu chạy được, và có thể làm lộ tác động ngoài ý muốn lên các test khác. Đổi tên test thành `TestConversionWithDifferentRatesBetweenTwoCurrencies` cũng nói đúng hơn điều test đang xác nhận.

### Test thăm dò làm lộ state bị để lại

Tác giả thêm một test bên dưới để hỏi một điều khác: sau test vừa đổi tỷ giá, cặp EUR → USD còn là 1.2 không? Test thăm dò vẫn mong `10 EUR` thành `12 USD`, nhưng kết quả thực tế là `13 USD` vì test trước đã đổi tỷ giá trong cùng một `Bank` dùng chung.

| Bước | Tỷ giá trong `Bank` | Kết quả của phép đổi `10 EUR` |
| --- | ---: | ---: |
| `init()` chuẩn bị fixture cho test binary | 1.2 | `12 USD` |
| Test đổi tỷ giá đặt lại cặp EUR → USD | 1.3 | `13 USD` |
| Test thăm dò chạy sau và vẫn mong giá trị cũ | vẫn là 1.3 | Nhận `13 USD`, test thất bại |

Trong ví dụ của sách, hai test nằm theo thứ tự đó trong file test. `init()` chạy khi package được khởi tạo, một lần cho chương trình test; nó không chạy lại trước mỗi hàm `Test...`. Vì vậy, khởi tạo fixture ở đó chỉ tạo trạng thái đầu cho cả test binary. Phép chuyển đổi đang làm đúng theo tỷ giá hiện tại; chính test thăm dò đã dựa vào một trạng thái mà nó không tự dựng.

### `-shuffle` tìm phụ thuộc, không sửa fixture

Đảo thứ tự giúp tìm dấu hiệu nhưng không khôi phục state. Go thêm cờ `-shuffle` ở phiên bản 1.17. `go test -shuffle=on ./...` yêu cầu các test được xáo trộn và ghi seed; nếu một test binary báo seed `123456`, dùng `go test -shuffle=123456 ./...` để tái hiện lần chạy đó. Seed mới lấy một thứ tự thử khác. Một lần chạy xanh chỉ cho biết thứ tự đã chọn không làm lộ lỗi; nó không chứng minh mọi thứ tự đều độc lập.

### Các cách xử lý khác nhau ở đâu?

Sách đưa ra năm cách để ngăn test đổi tỷ giá làm hỏng test kế tiếp. Chúng không có cùng chi phí:

| Cách làm | Điều cần cân nhắc |
| --- | --- |
| Trả EUR → USD về 1.2 sau test | Giữ fixture dùng chung; phải khôi phục cả khi test dừng sớm vì lỗi. |
| Thêm `removeExchangeRate` rồi xóa tỷ giá test | Hợp lý nếu miền nghiệp vụ thật sự cần thao tác này; nếu chỉ để dọn test, ta đang mở rộng code sản xuất để bù cho fixture dùng chung. |
| Dùng một `Bank` mới ngay trong test đổi tỷ giá | Phạm vi state rõ ràng; test không chạm vào Bank của test khác. |
| Tạo `setUp` chạy trước từng test | Cả bộ test nhận lại dữ liệu ban đầu; đây là cách sách chọn cho ví dụ. |
| Chọn tỷ giá mà test khác chưa dùng | Có thể né va chạm hiện tại, nhưng một test mới dùng cùng giá trị sẽ làm phụ thuộc quay lại. |

Trong phần Go, sách đổi `init` thành helper `initExchangeRates` và gọi helper trước mỗi test cần các tỷ giá mặc định. Cách chuyển phù hợp với code hiện nay là để từng test sở hữu fixture của nó, chẳng hạn tạo `Bank` cục bộ bằng một helper; tránh gán lại một biến `Bank` toàn package. Reset một biến global vẫn là chia sẻ state, và càng khó kiểm soát khi test chạy song song.

### Cùng một lỗi state, khác cách mỗi ngôn ngữ chuẩn bị test

Chương dùng JavaScript và Python để cho thấy đây là vấn đề về quyền sở hữu state, không phải lỗi riêng của Go. Cơ chế phụ thuộc chuyển được giữa ngôn ngữ; API setup và cách sắp lịch dưới đây chỉ mô tả các test harness trong ví dụ của sách.

| Ví dụ trong sách | Cách fixture được chuẩn bị | Điều cần rút ra |
| --- | --- | --- |
| Go | `init()` nạp tỷ giá một lần; helper được gọi lại trước test cần fixture mặc định. `-shuffle` giúp thử thứ tự khác. | `init()` không thay thế setup theo từng test. |
| JavaScript | Test sửa `this.bank`; runner tự viết gọi `setUp` trước từng test. Sách thêm hàm trộn Fisher–Yates dùng `Math.random()` để dò tương tác còn sót. | Setup tạo lại Bank mới; trộn thứ tự chỉ tìm lỗi. |
| Python | Ví dụ `unittest` chạy các method theo thứ tự alphabet trong cấu hình sách; `setUp()` tạo Bank trước mỗi test. Phần sau dùng plugin `pytest-random-order` để thử thứ tự ngẫu nhiên. | `setUp()` cô lập state; plugin chỉ là một cách tìm phụ thuộc. |

Sau khi setup được chuyển vào trước từng test, test thăm dò đã làm xong việc chẩn đoán và sách xóa nó. Trong code thật, hãy kiểm tra test ấy có giữ lại một hợp đồng hữu ích hay không trước khi xóa; test không tự trở nên dư chỉ vì nó không buộc ta viết thêm production code. Kết luận chương là test, nhất là unit test, không nên phụ thuộc vào thành công, thất bại hoặc side effect của test khác.

Trang cuối chương còn mở sang một câu hỏi khác: làm sao liên tục xác nhận code vẫn hoạt động khi nhóm tiếp tục thay đổi nó. Đó là phần dẫn vào CI ở chương sau, không phải một cách cô lập fixture hay xáo thứ tự test. Hệ thống kiểm tra và tích hợp thay đổi được trình bày riêng trong [note về CI và an toàn thay đổi](/vi/notes/go/continuous-delivery-ci-and-change-safety/).

## Mỗi test tự dựng trạng thái mà nó cần

Cách sửa bền hơn là để mỗi test tạo database test hoặc namespace riêng và clock riêng. Khi test A kết thúc, test B không thể tiếp tục từ state A. Đoạn code tiếp theo dùng fake store để tập trung vào logic service; nếu cần kiểm tra persistence thật, mỗi test phải có database riêng như phần dọn tài nguyên bên dưới. `Session` chỉ chứa dữ liệu; `SessionService` là nơi áp dụng chính sách hết hạn.

~~~go
type Session struct {
	ID        string
	ExpiresAt time.Time
	Status    string
}

type testEnvironment struct {
	service *SessionService
	store   *fakeSessionStore
	clock   *fakeClock
}

func newTestEnvironment(
	t *testing.T,
	now time.Time,
	expiresAt time.Time,
) testEnvironment {
	t.Helper()
	store := newFakeSessionStore(Session{
		ID:        "session-1",
		ExpiresAt: expiresAt,
		Status:    "active",
	})
	clock := &fakeClock{now: now}

	return testEnvironment{
		service: NewSessionService(store, clock),
		store:   store,
		clock:   clock,
	}
}
~~~

Fake store và clock là hai dependency của service, nhưng được tạo mới trong mỗi lần gọi helper. Fixture không cần “reset” vì không ai khác đang giữ state của nó. Gọi `t.Helper()` giúp lỗi setup được báo tại test gọi helper, thay vì dừng ở dòng bên trong helper.

Ta có thể gom các trường hợp có cùng hình dạng vào table-driven test. Mỗi subtest nhận input riêng, tự dựng fixture rồi gọi cùng một hành vi:

~~~go
func TestExpireDueSession(t *testing.T) {
	cases := []struct {
		name      string
		now       time.Time
		expiresAt time.Time
		want      string
	}{
		{
			name:      "before deadline",
			now:       baseTime,
			expiresAt: baseTime.Add(time.Hour),
			want:      "active",
		},
		{
			name:      "at deadline",
			now:       baseTime.Add(time.Hour),
			expiresAt: baseTime.Add(time.Hour),
			want:      "expired",
		},
	}

	for _, tc := range cases {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			env := newTestEnvironment(t, tc.now, tc.expiresAt)

			if err := env.service.ExpireDue(context.Background(), "session-1"); err != nil {
				t.Fatal(err)
			}
			got := env.store.Get("session-1")
			if got.Status != tc.want {
				t.Fatalf("ExpireDue(%q) status = %q, want %q", "session-1", got.Status, tc.want)
			}
		})
	}
}
~~~

Table làm rõ các input khác nhau; nó không tự tạo isolation. Nếu `newTestEnvironment` trả cùng global store cho mọi lần gọi, hai dòng trong bảng vẫn đụng vào một state chung. Trong ví dụ, `tc := tc` giữ bản sao của từng case trước khi subtest chạy song song. Trên module khai báo Go 1.22 trở lên, biến vòng lặp có semantics theo từng iteration và dòng sao chép này không còn cần thiết; nếu module đặt version thấp hơn, việc capture cần được xử lý theo semantics của version đó.

Bảng cũng không phải lựa chọn mặc định cho mọi test. Dùng nó khi các case cùng gọi một hành vi với cùng cấu trúc input/action/assertion, như “trước hạn” và “đúng hạn” ở trên. Nếu mỗi scenario có một câu chuyện hoặc setup rất khác, hai hàm test riêng thường giúp người đọc hiểu rõ hơn. Chương 11 của *100 Go Mistakes* và [bài về kiểm thử theo đúng tầng](/vi/notes/go/testing-behavior-boundaries-and-top-down/) đi sâu hơn vào subtest và cách tổ chức test.

### Một test độc lập vẫn có thể dư

Isolation và dư thừa trả lời hai câu hỏi khác nhau: test có để lại state làm test khác đổi kết quả không, và test có bổ sung bằng chứng riêng không? Trong Chương 5 của *Learning Test-Driven Development*, bộ test có hai test nhân và một test cho mỗi phép chia, phép cộng. Áp dụng checklist Chương 4, tác giả xóa `TestMultiplicationInDollars`, giữ ba test cho ba đơn vị tiền khác nhau và đổi tên test nhân còn lại thành `TestMultiplication`. Đây là quyết định về phạm vi mà các test cùng chứng minh, không phải mẹo giảm số lượng test. Trong dự án thật, hãy hỏi test sắp xóa có bảo vệ input, nhánh, invariant hoặc cách hiểu hợp đồng nào chưa được test còn lại thể hiện hay không. Độ phủ giống nhau không tự chứng minh hai test tương đương; test độc lập cũng không tự chứng minh một test là dư.

Ví dụ #85 trong sách gom các ca của `removeNewLineSuffixes` theo tên, input và kết quả mong đợi: chuỗi rỗng; chuỗi kết thúc bằng LF; chuỗi kết thúc bằng CRLF; nhiều LF ở cuối; và không có newline. Mỗi dòng trả lời cùng một câu hỏi—hàm có bỏ đúng phần newline cuối không—nên phần gọi hàm và so sánh chỉ cần viết một lần. `t.Run` giữ tên từng ca trong output và cho phép chạy riêng một nhánh. Sách biểu diễn tên ca bằng key của map; nếu thứ tự hiển thị hoặc chạy cần ổn định, dùng slice có trường `name` như ví dụ phía trên, vì [Go specification không xác định thứ tự duyệt map và không bảo đảm thứ tự ấy lặp lại](https://go.dev/ref/spec#For_statements).

## Dọn tài nguyên theo đúng lifetime

Fixture trong bộ nhớ không cần teardown chỉ để xóa map trước khi test kế tiếp: mỗi test đã sở hữu map của riêng mình. Nhưng file tạm, kết nối database, server, goroutine hoặc process phụ cần được đóng theo lifetime test đã tạo chúng.

~~~go
func registerDBCleanup(t *testing.T, db io.Closer) {
	t.Helper()
	t.Cleanup(func() {
		if err := db.Close(); err != nil {
			t.Errorf("close test database: %v", err)
		}
	})
}

func TestQueryUsesItsOwnDatabaseFile(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "sessions.db")
	db, err := openTestDatabase(t, dbPath)
	if err != nil {
		t.Fatal(err)
	}
	registerDBCleanup(t, db)

	// Arrange data, call the service, then check the result.
}
~~~

`openTestDatabase` ở đây là adapter mở database bằng driver của dự án; mỗi lần gọi phải tạo database hoặc namespace test riêng nếu hai test có thể chạy đồng thời. `t.TempDir()` tạo thư mục riêng cho test và tự xóa sau khi test cùng các subtest kết thúc. `t.Cleanup` chạy callback sau lifetime của test, gồm cả subtest; nhiều callback chạy theo thứ tự ngược với thứ tự đăng ký. Vì vậy, nếu tạo database trước rồi tạo server phụ thuộc vào database, đăng ký đóng database trước và đóng server sau để server được đóng trước.

Đặt `defer db.Close()` trong helper thường sai lifetime: `defer` chạy khi helper trả về, có thể đóng DB trước khi test bắt đầu dùng nó. `t.Cleanup` gắn việc dọn dẹp vào lifetime của test. Với dữ liệu bất biến và tốn kém thật sự để tạo chung, setup cấp package như `TestMain` có thể hợp lý; dữ liệu có thể bị test sửa nên được tạo lại hoặc cô lập theo test. `TestMain` chỉ chạy quanh cả package, không phải một hook chạy trước mỗi test.

Biến môi trường và thư mục làm việc cũng là state toàn tiến trình. `t.Setenv` khôi phục giá trị sau test nhưng không dùng được trong test song song hoặc test có ancestor chạy song song. Tách test data không làm một thao tác toàn tiến trình trở nên an toàn đồng thời.

## Chạy song song chỉ sau khi tách quyền sở hữu

Trong Go, `t.Parallel()` đưa test vào lịch chạy song song; nó không sao chép database, clock, biến global, file hay port. Nếu hai test cùng sửa một fake store, thêm mutex có thể ngăn data race nhưng không trả state về trạng thái ban đầu. Thứ tự chạy vẫn có thể làm test sai dù không có hai thao tác đồng thời.

Một test song song an toàn thường có ba đặc điểm: nó dựng state riêng, không phụ thuộc test khác đã chạy trước, và dọn tài nguyên trước khi tài nguyên đó được test khác dùng. Nếu cần cùng truy cập một dịch vụ ngoài, hãy cấp cho mỗi test namespace/schema/file/port riêng hoặc dùng một cơ chế transaction/reset có đảm bảo rõ ràng. Một kết nối `*sql.DB` riêng không tự đảm bảo dữ liệu phía server là riêng.

Khi một test gọi `t.Parallel()`, nó tạm dừng tại lời gọi đó. Test cha phải trả về trước khi subtest tiếp tục; các test top-level không song song chạy xong trước khi bộ điều phối tiếp tục các test song song. Sau đó, scheduler có thể cho nhiều test đã gọi `t.Parallel()` chạy đồng thời, nhưng vẫn tuân theo giới hạn cấu hình. Vì thế, dòng `t.Parallel()` không làm phần setup phía sau nó chạy đồng thời ngay lập tức.

`go test -parallel=N` đặt số test song song tối đa trong **một test binary**; giá trị mặc định hiện tại là `GOMAXPROCS`. Cờ này chỉ giới hạn các test đã gọi `t.Parallel()`; nó không tự đánh dấu test nào là parallel. Ví dụ, `go test -parallel 16 .` cho phép tối đa 16 test song song trong binary của package đó, nếu các test tương ứng đã gọi `t.Parallel()`. Giá trị `GOMAXPROCS` có thể phụ thuộc môi trường chạy, nên đừng xem một mức song song cụ thể là cố định trên mọi máy.

`go test -shuffle` và `-race` cũng trả lời những câu hỏi khác nhau: shuffle tìm phụ thuộc vào thứ tự, còn race detector tìm một số truy cập bộ nhớ không đồng bộ hóa trên các đường chạy thực tế. Cả hai đều không thay thế fixture riêng. Xem [T.Parallel](https://pkg.go.dev/testing@go1.27.4#T.Parallel) và [cờ `-parallel`](https://pkg.go.dev/cmd/go@go1.27.4#hdr-Testing_flags) để kiểm tra semantics hiện hành.

## Test cần đọc nhanh và kiểm tra một hành vi

*Clean Code* mở đầu bằng bảy phẩm chất của test sạch: dễ đọc, nhanh, cô lập, lặp lại được, tự xác minh, đúng lúc và được thiết kế có chủ đích. “Designed” là phẩm chất riêng, không nằm trong chữ FIRST; tác giả gắn khả năng đọc với sự rõ ràng, đơn giản và diễn đạt cô đọng. FIRST là chữ viết tắt của **Fast, Isolated, Repeatable, Self-Validating, Timely**: chạy đủ nhanh để dùng thường xuyên; không phụ thuộc test khác và chạy được riêng hoặc theo thứ tự bất kỳ; nếu test này dựng điều kiện cho test sau, lỗi đầu có thể gây chuỗi lỗi, làm chẩn đoán khó hơn và che khiếm khuyết phía sau; cho kết quả ổn định ở production, QA và cả trên laptop không có mạng; tự trả về pass/fail thay vì bắt người đọc dò log hay so sánh file; và được viết cùng code sản xuất để thiết kế vẫn dễ kiểm thử. Trang mở đầu dùng “self-verifying”, còn phần FIRST gọi phẩm chất này là “self-validating”. Arrange–Act–Assert làm ba phần chuẩn bị, hành động và kiểm tra dễ nhìn thấy. Test chậm khiến đội ít chạy hơn, lỗi lộ ra muộn và khó sửa; khi thiếu phản hồi nhanh, người viết cũng ngại dọn code nên code dễ mục. Vì vậy Fast là yêu cầu thiết kế của bộ test, không chỉ là mục tiêu tối ưu runtime.

Chương minh họa AAA bằng việc refactor test FitNesse: bỏ các chi tiết như chuyển chuỗi thành `PagePath`, dựng request và lấy response khi chúng che khuất điều đang được kiểm tra. Martin nói đây là code ông từng góp sức viết khoảng 20 năm trước, rồi tự phê bình cách test ấy vì bắt người đọc nuốt quá nhiều chi tiết. Các thao tác được đặt tên `makePages`, `submitRequest`, `assertResponseIsXML` và `assertResponseContains`, giúp test diễn đạt ý định qua một API nhỏ. Hai hàm assert là composed assertions. Tác giả nhấn mạnh API test không nên được thiết kế sẵn từ đầu; nó nên hình thành khi refactor lặp lại đã loại được chi tiết gây nhiễu. Ví dụ bộ điều khiển nhiệt độ ban đầu gọi `controller.tic()` rồi kiểm tra từng trạng thái; helper `wayTooCold()` giấu chi tiết tick để người đọc tập trung vào kết quả cuối. Sách đưa ra 14 test tương tự và cho rằng chuỗi trạng thái giúp quét kết quả nhanh hơn. Năm trạng thái bật/tắt được gom vào `HBchL`: thứ tự luôn là heater, blower, cooler, cảnh báo nhiệt độ cao, cảnh báo nhiệt độ thấp; chữ hoa là bật, chữ thường là tắt. Nhờ biết quy ước đó, ta đọc nhanh trạng thái cuối. Nếu bỏ bảng ý nghĩa hoặc dùng ký hiệu không quen thuộc, chuỗi sẽ trở thành một chi tiết khó hiểu mới.

Tác giả cũng nêu “dual standard”. Ví dụ của sách là một bộ điều khiển nhúng thời gian thực, nơi CPU và bộ nhớ có thể bị giới hạn, nhưng test lại chạy trên laptop không bị ràng buộc như vậy. Vì thế test có thể dùng cách nối chuỗi chưa tối ưu để kết quả dễ đọc hơn. Nhưng sự nới lỏng chỉ dành cho hiệu năng; test vẫn phải sạch. “Single Assert Rule” ban đầu nói mỗi test nên khẳng định một điều. Tác giả xem loại response và nội dung cần có như một **logical fact** về response, dù thừa nhận ranh giới này có phần chủ quan. Ông cho rằng tên quy tắc dễ gây hiểu lầm và đề xuất gọi nó là “Single Act Rule”: một test tập trung vào một hành động cần kiểm tra, chứ không phải đếm số câu lệnh assert. Một hành động có thể cần nhiều assert để xác nhận hợp đồng đầu ra. Điều cần tránh là cho test thực hiện nhiều hành động hoặc nối các chuỗi Arrange–Act–Assert; hành động trước có thể làm thay đổi trạng thái khiến assertion sau bị sai lệch. Đây là nguyên tắc thiết kế, không phải giới hạn cú pháp.

Nếu nhiều test lặp cùng thao tác tạo session, có thể trích `newTestEnvironment`; tên và tham số của helper vẫn phải để lộ thời điểm, dữ liệu và kỳ vọng quan trọng. Clean Code gọi nhóm hàm setup/kiểm tra dễ đọc này là một ngôn ngữ riêng cho test. Nó nên hình thành khi việc refactor lặp lại thật sự làm test rõ hơn, không phải thành một framework tổng quát dựng trước.

Hướng dẫn kiểm thử của Go bổ sung một ranh giới hữu ích cho ý tưởng helper của Clean Code: tránh dựng assertion library riêng khiến người đọc phải học một ngôn ngữ mới. Hãy giữ phép so sánh ngay trong test khi nó giúp thấy rõ điều kiện; thông báo lỗi nên nêu hàm, input cùng `got` và `want`. `t.Helper()` giúp lỗi trong helper setup trỏ về dòng gọi, nhưng không biến helper thành nơi giấu hành vi cần kiểm tra. Với bảng test, đặt tên từng subtest theo hành vi; nếu một bảng chứa các case cần logic kiểm tra khác nhau, tách chúng thành các hàm test riêng thường dễ đọc hơn.

Test cũng không nên khóa chặt vào cấu trúc implementation. Nếu đổi chữ ký một hàm nội bộ mà hành vi bên gọi không đổi, hàng trăm test không nên phải sửa theo. Hãy kiểm tra kết quả hoặc lỗi qua contract mà tầng đó sở hữu; mục tiêu là để thay đổi yêu cầu tác động tới ít test nhất có thể. Martin so sánh với code sản xuất: nếu một thay đổi buộc đội sửa phần lớn trong hàng trăm module, thiết kế hệ thống đã kém; nếu một thay đổi tương tự làm hỏng hàng trăm test trong một hệ thống vốn được thiết kế tốt, chính bộ test cũng có coupling quá mức. Martin nói chương này mới chỉ phác bề mặt vấn đề và dẫn người đọc tới *Clean Craftsmanship* để tìm hiểu sâu hơn. Ông xem test quan trọng ngang, thậm chí có thể hơn code sản xuất, vì test bảo vệ và tăng tính linh hoạt, khả năng bảo trì cùng khả năng tái sử dụng. Đây là đánh giá kỹ nghệ của tác giả. Hãy giữ test sạch, có thiết kế tốt, diễn đạt rõ và gọn; nếu test mục nát, code cũng mục nát theo. Một test xanh vẫn chỉ xác nhận các điều kiện của nó với input đã chạy, không chứng minh database production, clock thật, mọi thứ tự chạy hay mọi cách chia sẻ state đều đúng. `-shuffle` và `-parallel` là công cụ làm lộ lỗi; chính việc mỗi test sở hữu đúng fixture mới loại bỏ sự phụ thuộc.

## Tự kiểm tra: vì sao đổi thứ tự làm lộ state bị rò?

Hai test đều xanh khi chạy riêng. Test nào đổi clock và store? Test kia đang giả định điều gì? Vì sao thêm mutex không phải cách sửa đủ?

**Lời giải:** Test hết hạn đẩy clock qua deadline và ghi `expired` vào store dùng chung. Test kiểm tra session còn hạn giả định rằng clock vẫn ở `baseTime` và session vẫn là `active`; đó là trạng thái khởi tạo của suite, không phải state mà test tự dựng. Nếu test hết hạn chạy trước, test còn hạn nhận dữ liệu đã bị sửa. Mutex chỉ điều phối truy cập đồng thời; nó không dựng lại dữ liệu ban đầu và không loại bỏ phụ thuộc theo thứ tự. Mỗi test cần tạo clock/store hoặc database namespace riêng rồi kiểm tra hành vi qua service.

## Thử dự đoán với ví dụ đổi tỷ giá

`Bank` bắt đầu với tỷ giá EUR → USD là 1.2. Test A đổi nó thành 1.3; test B vẫn mong `10 EUR` đổi thành `12 USD`. Nếu A chạy trước B, B nhận kết quả nào? Một lần chạy xanh với `-shuffle` chứng minh được điều gì?

**Lời giải:** B nhận `13 USD`, vì A đã để tỷ giá 1.3 trong Bank dùng chung. Nếu một seed chạy xanh, ta chỉ biết thứ tự do seed đó chọn không làm lộ lỗi; một thứ tự khác vẫn có thể thất bại. Cách sửa là cho mỗi test Bank/fixture riêng, còn shuffle chỉ giúp phát hiện thứ tự có vấn đề.

## Nguồn và phạm vi

- Saleem Siddiqui, *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, Ch.12, PDF pp.187–198: R0187 đối chiếu test đổi tỷ giá 1.2 → 1.3, test thăm dò nhận `13 USD` thay vì `12 USD`, fixture Go khởi tạo một lần, các phương án reset và randomize; R0195 đối chiếu `setUp()` của Python, plugin random-order, kết luận về test độc lập và commit minh họa. p199 mở Chương 13 nên không được tính vào hai work order này. Cách `init` và lịch chạy trong ví dụ được đặt trong phạm vi sách; chi tiết hiện hành của Go lấy từ tài liệu chính thức.
- Saleem Siddiqui, *Learning Test-Driven Development*, Ch.5, PDF pp.101–102: áp dụng checklist dư thừa của Ch.4 vào hai test nhân; tác giả xóa `TestMultiplicationInDollars` và đổi tên test còn lại. Đây là ví dụ đánh giá giá trị của scenario, không phải quy tắc xóa test theo tên đơn vị tiền hay số coverage.
- Robert C. Martin, *Clean Code*, 2nd ed., Ch.15, PDF pp.340–349: readability, Arrange–Act–Assert, domain-specific test language, composed assertions/results, dual standard, Single Act Rule, FIRST và giảm coupling giữa test với implementation.
- *100 Go Mistakes*, Ch.11 #84, #85 và #90, PDF pp.288–293, 314–317: `-parallel`, `-shuffle`, table-driven subtests, utility helpers và setup/teardown. Các nội dung khác trong chương—race detector, time, `httptest`/`iotest`, benchmark, coverage và external-package tests—được giải thích ở [bài về kiểm thử hành vi theo đúng tầng](/vi/notes/go/testing-behavior-boundaries-and-top-down/).
- Tài liệu chính thức [Go 1.27.4 `testing`](https://pkg.go.dev/testing@go1.27.4#T.Run), [cờ `go test`](https://pkg.go.dev/cmd/go@go1.27.4#hdr-Testing_flags), [Go language specification về khởi tạo chương trình](https://go.dev/ref/spec#Program_initialization_and_execution), [Go 1.17 Release Notes](https://go.dev/doc/go1.17) và [Go 1.22 Release Notes](https://go.dev/doc/go1.22) được dùng để đối chiếu subtest, `init`, `T.Parallel`, `T.Cleanup`, `T.TempDir`, `T.Setenv`, `-parallel`, `-shuffle` và semantics biến vòng lặp. [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) trỏ tới hướng dẫn riêng [Go Test Comments](https://go.dev/wiki/TestComments) về tên subtest, bảng test, thông báo lỗi, helper và assertion library; [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) được dùng như hướng dẫn về clarity, simplicity và giới hạn abstraction. Đây là hướng dẫn/API, không phải bằng chứng rằng các ví dụ test đã được chạy.

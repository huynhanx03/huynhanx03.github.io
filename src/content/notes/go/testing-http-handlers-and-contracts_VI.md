---
title: "Test HTTP qua hành vi nhìn thấy được"
category: "Go"
tags: ["golang", "testing", "http", "api", "httptest"]
description: "Dùng httptest để kiểm tra hợp đồng HTTP từ request đến side effect, phân biệt lỗi xác thực, JSON, quy tắc nghiệp vụ và retry."
updated: 2026-11-27
translationKey: "go/testing-http-handlers-and-contracts"
---

Một khách gửi `POST /orders` để mua một cuốn sách. Nếu JSON sai, máy chủ phải nói rõ request không hợp lệ và không tạo đơn. Nếu thiếu thông tin xác thực, máy chủ phải từ chối trước khi chạy use case. Nếu request hợp lệ, máy chủ trả về đơn mới. Nhưng nếu response đầu tiên bị mất trên đường truyền và khách gửi lại cùng request, ta không muốn tạo hai đơn.

Các trường hợp ấy là một hợp đồng giữa API và người gọi: cùng một request, trạng thái hệ thống và response phải tuân theo những điều đã công bố. Một test HTTP có ích vì nó gửi request qua handler thật, rồi kiểm tra cả điều người gọi nhìn thấy lẫn thay đổi quan trọng trong hệ thống. Chỉ kiểm tra một status code chưa đủ nếu handler gọi sai use case, ghi sai dữ liệu hoặc tạo thêm đơn khi retry.

Bạn nên biết [hàm](/vi/notes/go/functions/), [xử lý lỗi](/vi/notes/go/errors/), [interface](/vi/notes/go/interfaces/) và [cách đặt test theo hành vi](/vi/notes/go/testing-behavior-boundaries-and-top-down/). Trong ví dụ, request và response là dữ liệu; handler chuyển đổi giao thức HTTP; quy tắc xác thực đơn và chống tạo trùng nằm ở use case/service. Struct dữ liệu không tự thực hiện các quy tắc đó.

## 1. Viết hợp đồng trước khi viết assertion

Một yêu cầu có thể viết thành ba câu:

- **Given:** khách đã đăng nhập và muốn mua một cuốn `book-7`.
- **When:** khách gửi `POST /orders` với số lượng `1` và một khóa retry.
- **Then:** API trả `201 Created`, có `Location` trỏ tới đơn vừa tạo; hệ thống lưu đúng một đơn. Gửi lại đúng khóa và nội dung ấy vẫn trả về cùng đơn, không lưu thêm bản thứ hai.

Đây là cách diễn đạt hành vi, không phải danh sách hàm nội bộ cần gọi. Trong test, ta thường tổ chức cùng suy luận theo **Arrange–Act–Assert**: dựng trạng thái ban đầu, gửi request, rồi so sánh kết quả. Chia thành ba bước giúp người đọc thấy điều kiện nào dẫn tới kết quả nào; không cần ép mỗi test phải có ba dòng chú thích.

Clean Code xem acceptance test là tiêu chí có thể chạy để xác nhận yêu cầu đã được đáp ứng. Chương này nhấn mạnh sự cộng tác: BA/QA diễn đạt yêu cầu và kết quả mong đợi, lập trình viên tự động hóa kịch bản, rồi chứng minh test thực sự kiểm tra điều người viết đã định nghĩa. Mô hình nghiêm ngặt của sách giao BA phần luồng thành công, QA phần tìm lỗi; vai trò thực tế có thể khác. FitNesse minh họa một yêu cầu “widget should render” bằng wiki text đầu vào, hành động render và HTML đầu ra; cùng kịch bản có thể viết thành Given–When–Then hoặc bảng nếu người liên quan hiểu được. Với API, ta áp dụng cùng cách nghĩ cho `POST /orders`: ai gửi request, dữ liệu nào được gửi, response và side effect nào xác nhận yêu cầu đã đạt. Acceptance suite chỉ là tiêu chí “done” khi các kịch bản mô tả đủ yêu cầu và còn được cập nhật khi yêu cầu đổi.

## 2. Tách lỗi ở ranh giới HTTP khỏi quy tắc nghiệp vụ

Một handler thường thực hiện một chuỗi chuyển đổi dễ lần theo:

1. Nhận method, path, header và body.
2. Xác thực người gọi trước khi cho phép thao tác.
3. Giải mã JSON và kiểm tra định dạng request.
4. Chuyển dữ liệu thành input của use case.
5. Đổi kết quả hoặc lỗi nghiệp vụ thành status, header và body HTTP.

Các lớp lỗi khác nhau cần để lại bằng chứng khác nhau:

| Điều kiện | Kết quả HTTP trong hợp đồng ví dụ | Bằng chứng cần kiểm tra |
| --- | --- | --- |
| JSON thiếu dấu ngoặc hoặc sai cú pháp | `400 Bad Request` | Mã lỗi ổn định như `invalid_json`; use case chưa được gọi; không có đơn mới. |
| Thiếu hoặc sai thông tin xác thực | `401 Unauthorized` | Có `WWW-Authenticate`; use case chưa được gọi. |
| Đã xác thực nhưng không có quyền thực hiện thao tác | `403 Forbidden` | Request bị từ chối; không tạo đơn. |
| JSON hợp lệ nhưng số lượng không hợp lệ | Ví dụ này chọn `422 Unprocessable Content` | Mã lỗi nghiệp vụ; không ghi đơn. API có thể chọn cách ánh xạ khác và phải ghi rõ. |
| Đơn được tạo | `201 Created` | Có `Location`, representation của đơn và đúng một bản ghi được lưu. |

`401` và `403` không thay thế cho nhau: `401` nói rằng thông tin xác thực cần thiết không có hoặc không hợp lệ; `403` nói người gọi đã được nhận diện nhưng không được phép thực hiện hành động. Theo HTTP, response `401` phải có `WWW-Authenticate` để cho biết cơ chế xác thực được yêu cầu. `400` hợp với cú pháp request hỏng. `422` là một lựa chọn cho nội dung đọc được nhưng không xử lý được theo quy tắc của API; status cho lỗi miền vẫn là một phần của hợp đồng do API công bố, không phải mọi ứng dụng đều bắt buộc chọn `422`.

Với `POST` tạo tài nguyên, `201 Created` thường đi cùng `Location` và representation mô tả tài nguyên mới. Test nên kiểm tra những phần client cần dựa vào: status, header bắt buộc, `Content-Type`, và các trường JSON ổn định. Không cần so nguyên văn toàn bộ body nếu câu chữ thông báo không phải một phần cam kết. Mã lỗi như `invalid_json` có thể là phần ổn định; câu giải thích cho con người có thể được viết lại hoặc dịch.

## 3. Chọn `httptest` theo điều muốn biết

Nếu câu hỏi là “handler trả gì khi nhận request này?”, `httptest.NewRequest` và `httptest.NewRecorder` cho phép gọi handler trực tiếp. Cách này gọn, nhanh, phù hợp để kiểm tra nhánh xử lý header, giải mã body, status và response. Nó không đi qua listener, HTTP client hay transport, vì vậy không chứng minh những lớp đó hoạt động.

Nếu câu hỏi liên quan tới cách client gửi request hoặc đọc response, tạo server bằng `httptest` rồi dùng client thật gửi request tới URL của server. `httptest.NewTestServer(t, handler)`, có từ Go 1.27, là lựa chọn gọn cho test mới: nó dùng mạng trong bộ nhớ, tự đăng ký cleanup và làm test thất bại nếu handler panic. Cách này đi qua HTTP client và server test nhưng không đi qua TCP loopback của hệ điều hành. Nếu cần kiểm tra loopback hoặc TLS, dùng `NewServer` hoặc `NewTLSServer`; nếu cần cấu hình server trước khi chạy, dùng `NewUnstartedServer` rồi gọi `Start` hoặc `StartTLS`. Với các server loopback, tự đăng ký `t.Cleanup(server.Close)` hoặc `defer`; server tạo bằng `NewTestServer` đã tự đăng ký cleanup. `server.Client()` đã tin chứng chỉ test khi server dùng TLS. Khi đọc response, luôn đóng `Body`; status 4xx/5xx vẫn là một HTTP response, không phải lỗi truyền tải. `Client.Do` trả lỗi cho lỗi ở phía gửi/nhận như không kết nối được; hãy tự kiểm tra status để biết server đã trả gì.

Với recorder, gọi handler xong rồi lấy response qua `ResponseRecorder.Result()`. Response này là snapshot của kết quả; không dựa vào `HeaderMap` nội bộ đã deprecated. `Code` có thể là `0` nếu handler chưa ghi response, nên dùng `Result().StatusCode` để kiểm tra response cuối cùng.

Thứ tự ghi status và body cũng là một phần của hợp đồng. Lần `Write` đầu tiên tự gửi status `200 OK` nếu handler chưa gọi `WriteHeader`; lời gọi `WriteHeader(201)` sau đó không đổi status đã gửi. Ví dụ ở trang 281 của sách ghi body trước rồi mới đặt `201`, nên thứ tự trong ví dụ đó không tạo ra response `201` như lời giải thích mong muốn. Hãy đặt header và status trước body:

~~~go
w.Header().Set("Content-Type", "application/json")
w.WriteHeader(http.StatusCreated)
_, _ = w.Write(body)
~~~

Trong test recorder, gọi `Result()` sau khi handler hoàn tất; đừng so sánh sâu toàn bộ `http.Response`, vì thư viện có thể bổ sung field về sau. Xem [`ResponseRecorder.Result`](https://pkg.go.dev/net/http/httptest@go1.27.4#ResponseRecorder.Result) và hợp đồng [`http.ResponseWriter`](https://pkg.go.dev/net/http@go1.27.4#ResponseWriter).

## 4. Một test bao phủ cả response lẫn side effect

Giả sử ứng dụng có fixture `newOrderFixture` dựng handler thật, use case thật và một kho lưu trữ trong bộ nhớ dành cho test. Fixture cho ta xem số lần use case được gọi và số đơn được lưu. Kho trong bộ nhớ chỉ là phương tiện quan sát và setup; nó không thay cho kiểm tra constraint, transaction hay tính nguyên tử của database thật.

Hợp đồng của bài ví dụ chọn: body sai trả `400`; thiếu bearer token trả `401`; số lượng bằng `0` trả `422`; tạo đơn mới trả `201`; retry với cùng khóa và cùng body trả lại cùng đơn và không tạo bản ghi thứ hai. Test gửi request qua `httptest.NewTestServer`, nên nó kiểm tra handler và HTTP client cùng lúc:

~~~go
package orders_test

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type orderResponse struct {
	Code     string `json:"code"`
	ID       string `json:"id"`
	SKU      string `json:"sku"`
	Quantity int    `json:"quantity"`
}

func TestCreateOrderHTTPContract(t *testing.T) {
	app := newOrderFixture(t) // Real handler and use case; the in-memory store is for observation.
	server := httptest.NewTestServer(t, app.Handler)
	client := server.Client()

	status, _, body := postOrder(t, client, server.URL, "valid-token", `"bad-json"`, `{"sku":`)
	if status != http.StatusBadRequest || body.Code != "invalid_json" {
		t.Fatalf("malformed request = (%d, %q), want (400, invalid_json)", status, body.Code)
	}
	if app.CreateCalls() != 0 || app.OrderCount() != 0 {
		t.Fatal("malformed JSON reached the use case or created an order")
	}

	status, headers, body := postOrder(t, client, server.URL, "", `"missing-auth"`, `{"sku":"book-7","quantity":1}`)
	if status != http.StatusUnauthorized || body.Code != "authentication_required" {
		t.Fatalf("unauthenticated request = (%d, %q), want (401, authentication_required)", status, body.Code)
	}
	if headers.Get("WWW-Authenticate") == "" || app.CreateCalls() != 0 || app.OrderCount() != 0 {
		t.Fatal("missing credentials were not rejected before the use case")
	}

	status, _, body = postOrder(t, client, server.URL, "valid-token", `"quantity-zero"`, `{"sku":"book-7","quantity":0}`)
	if status != http.StatusUnprocessableEntity || body.Code != "invalid_quantity" {
		t.Fatalf("invalid quantity = (%d, %q), want (422, invalid_quantity)", status, body.Code)
	}
	if app.OrderCount() != 0 {
		t.Fatal("invalid quantity created an order")
	}

	const payload = `{"sku":"book-7","quantity":1}`
	const key = `"req-17"` // A fixed value used only by this test.
	status, headers, first := postOrder(t, client, server.URL, "valid-token", key, payload)
	if status != http.StatusCreated || first.ID == "" || first.SKU != "book-7" || first.Quantity != 1 {
		t.Fatalf("create response = (%d, %+v), want a representation of the new order", status, first)
	}
	if headers.Get("Location") != "/orders/"+first.ID || app.OrderCount() != 1 {
		t.Fatal("created response did not identify exactly one stored order")
	}

	status, headers, retry := postOrder(t, client, server.URL, "valid-token", key, payload)
	if status != http.StatusCreated || retry.ID != first.ID || headers.Get("Location") != "/orders/"+first.ID {
		t.Fatalf("retry response = (%d, %+v), want the original order", status, retry)
	}
	if app.OrderCount() != 1 {
		t.Fatalf("retry stored %d orders, want exactly one", app.OrderCount())
	}
}

func postOrder(t *testing.T, client *http.Client, baseURL, token, key, payload string) (int, http.Header, orderResponse) {
	t.Helper()
	request, err := http.NewRequest(http.MethodPost, baseURL+"/orders", strings.NewReader(payload))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Idempotency-Key", key)
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}

	response, err := client.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()

	data, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	var body orderResponse
	if err := json.Unmarshal(data, &body); err != nil {
		t.Fatalf("decode response body: %v", err)
	}
	return response.StatusCode, response.Header, body
}
~~~

`newOrderFixture` là phần nối với ứng dụng cụ thể, không phải hàm có sẵn trong thư viện Go. Nó phải dựng handler và use case thật; nếu thay use case bằng fake tự chống tạo trùng, test chỉ chứng minh fake làm đúng. Kho test có thể giữ các bản ghi để ta quan sát side effect, nhưng cần kiểm tra thêm với database thật rằng khóa duy nhất và transaction bảo vệ retry khi hai request tới đồng thời.

Các assertion trả lời từng câu hỏi riêng. JSON lỗi và thiếu quyền không được chạm tới use case. Lỗi số lượng được use case nhận nhưng không tạo đơn. Request hợp lệ trả về representation có ID và `Location`. Retry giữ nguyên ID và chỉ có một bản ghi. Nếu bỏ bước xác thực hoặc handler gọi nhầm use case, test quan sát được thay đổi ở ranh giới phù hợp thay vì chỉ báo “status sai”.

## 5. Retry không tự biến `POST` thành idempotent

Theo HTTP, `POST` không mặc định idempotent: gửi lại một request có thể tạo thêm tài nguyên. Vì vậy client thường không thể tự động retry `POST` sau timeout nếu không biết server đã xử lý tới đâu. **Idempotency key** là một hợp đồng bổ sung giữa client và API: client tạo khóa riêng cho thao tác; server lưu mối liên hệ giữa khóa, request và kết quả; retry cùng thao tác nhận kết quả tương ứng mà không lặp side effect.

Khóa không phải phép màu ở tầng handler. Để bảo đảm retry sau khi response bị mất hoặc tiến trình khởi động lại, hệ thống cần lưu khóa, dấu vết request và kết quả đủ bền vững, đồng bộ với việc tạo đơn. Hai request đồng thời cùng khóa cũng phải được phối hợp. Nếu dùng database, unique constraint và transaction thường là một phần của thiết kế; map trong bộ nhớ chỉ phù hợp làm fixture đơn tiến trình, không bảo vệ nhiều instance hoặc khởi động lại. Hợp đồng cũng cần công bố thời hạn giữ khóa: sau khi hết hạn và bị xóa, cùng khóa có thể được xem như một thao tác mới.

Trong test, thay đổi đúng một điều kiện làm rõ tác dụng của hợp đồng: request đầu và retry có cùng khóa, cùng payload; ví dụ API này chọn trả lại cùng ID và representation, còn số đơn lưu không đổi từ `1`. Đó là lựa chọn của hợp đồng API trong ví dụ, không phải yêu cầu phải phát lại nguyên xi status và body cho mọi API.

Internet-Draft IETF bản `-09` (21/11/2026) định nghĩa giá trị `Idempotency-Key` là Structured Field kiểu string, nên ví dụ gửi nó trên dây dưới dạng chuỗi có dấu ngoặc kép; tài liệu khuyến nghị khóa ngẫu nhiên như UUID. Draft nói khóa không được dùng lại cho payload khác. Server **có thể** tính fingerprint để phát hiện khác biệt; nếu không tính, nó không thể nhận ra payload đã đổi và sẽ xem request đó như bản trùng. Theo các khuyến nghị trong bản dự thảo, khóa thiếu ở thao tác đã công bố là bắt buộc có thể nhận `400`; tái sử dụng khóa với payload khác có thể nhận `422`; request trùng khi bản đầu vẫn đang xử lý có thể nhận `409`. Khi request trùng đến sau khi bản đầu hoàn tất, server nên trả kết quả nhất quán với ý định đã hoàn tất. API nên công bố thời hạn khóa và hành vi retry của mình. Đây vẫn là **Internet-Draft**, chưa phải RFC; các từ MUST/SHOULD/MAY ở đây thuộc chính bản dự thảo và quy tắc có thể đổi trước khi thành chuẩn.

## 6. Biết test chứng minh được điều gì

`httptest.NewRecorder` cho bằng chứng về handler. `httptest.NewTestServer` cho thêm bằng chứng về request/response qua HTTP client và server trên mạng trong bộ nhớ; `NewServer` và `NewTLSServer` còn đi qua loopback của hệ điều hành. Các lựa chọn này không chứng minh reverse proxy, cấu hình TLS production, database thật hay dịch vụ của bên thứ ba được vận hành đúng. Hãy thêm integration test ở nơi cần bằng chứng đó; không cần biến mọi test handler thành một hệ thống triển khai hoàn chỉnh.

`http.Client.Do` có thể trả về `err == nil` cùng status `500`: server đã trả response hợp lệ về giao thức, dù thao tác API thất bại. Ngược lại, lỗi kết nối có thể trả lỗi mà không có response. Vì thế test cần tách **transport error** khỏi **HTTP result**. Nếu test helper chỉ kiểm tra `err == nil`, nó bỏ sót toàn bộ hợp đồng 4xx/5xx.

Giữ assertion gắn với nhu cầu của client: status, header thiết yếu, kiểu nội dung, trường response ổn định và side effect quan trọng. Tránh so nguyên văn cả JSON, kiểm tra thứ tự object, hoặc xác nhận mọi hàm helper được gọi. Câu chữ không ổn định khiến test gãy khi chỉ sửa thông báo; assertion quá rộng che khuất điều thực sự cần giữ.

## 7. Tự kiểm tra

**Trả status đúng đã đủ nếu service vẫn bị gọi sai chưa?** Chưa. Status chỉ là một phần response. Với JSON sai hoặc thiếu quyền, ta còn cần chứng minh use case không chạy. Với request hợp lệ, cần kiểm tra response định danh đúng đơn và hệ thống có đúng một side effect. Với retry, điều cần giữ là cùng một kết quả nghiệp vụ mà không lặp thao tác tạo đơn.

Nếu tất cả assertion chỉ so status, handler có thể trả `201` nhưng lưu nhầm sản phẩm, thiếu `Location`, hoặc tạo hai đơn. Hãy chọn các trường và side effect mà client hoặc nghiệp vụ thực sự dựa vào; đó mới là hợp đồng đáng bảo vệ.

**Nguồn đã đọc:** *Clean Code, Second Edition*, chương 16 “Acceptance Testing”, PDF trang 350–354; *100 Go Mistakes and How to Avoid Them*, chương 11, mục #88 “Not using testing utility packages” và phần `httptest`, PDF trang 301–303. Tài liệu hiện hành được kiểm tra lại ngày 27/11/2026: [`net/http/httptest` trong Go 1.27.4](https://pkg.go.dev/net/http/httptest@go1.27.4), [mã nguồn `NewTestServer`](https://go.googlesource.com/go.git/+/42d178985de65fbaa31be70dec5b53cda834933e/src/net/http/httptest/server.go), [`net/http.ResponseWriter` trong Go 1.27.4](https://pkg.go.dev/net/http@go1.27.4#ResponseWriter), [`net/http` trong Go 1.27.4](https://pkg.go.dev/net/http@go1.27.4), [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html), và [IETF Internet-Draft Idempotency-Key bản -09](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-idempotency-key-09) (cập nhật 21/11/2026; vẫn là dự thảo, chưa phải RFC).

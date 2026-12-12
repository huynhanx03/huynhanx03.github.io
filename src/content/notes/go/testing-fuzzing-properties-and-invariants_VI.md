---
title: "Fuzzing và thuộc tính của nghiệp vụ"
category: "Go"
tags: ["golang", "testing", "fuzzing", "property-testing", "validation"]
description: "Dùng fuzzing trong Go để khám phá input lạ, kiểm tra invariant nghiệp vụ bằng oracle rõ ràng và biến lỗi đã rút gọn thành regression test."
updated: 2026-11-27
translationKey: "go/testing-fuzzing-properties-and-invariants"
---

Một endpoint tạo khoản thu nhận JSON có trường `amount_cents`. Các test ví dụ thường thử `100`, `0` và một chuỗi sai định dạng. Chúng trả lời những câu hỏi ta đã nghĩ tới. Nhưng parser còn phải đối mặt với số thập phân, số nguyên tràn `int64`, object có field thừa, hai object nối liền nhau và body rất lớn.

Fuzzing để Go tự tạo và biến đổi input nhằm tìm trường hợp làm chương trình panic, treo hoặc vi phạm điều kiện ta đã nêu. Nó hữu ích khi ta biết điều gì luôn phải đúng, nhưng không biết mọi input nào có thể đưa chương trình tới ranh giới đó. Bài này dùng một decoder JSON và quy tắc số tiền từ 1 đến 1.000.000 cent để xây invariant có thể kiểm tra được.

Nếu chưa quen với cách đặt logic trong hàm và use case, có thể đọc trước [hàm và kết quả](/vi/notes/go/functions/), [xử lý lỗi](/vi/notes/go/errors/) và [interface](/vi/notes/go/interfaces/). Các ý đó giúp ta giữ decoder, dữ liệu request và quy tắc nghiệp vụ ở đúng ranh giới.

## 1. Fuzzing không thay câu hỏi bằng input ngẫu nhiên

Một fuzz target nhận input rồi thực hiện các assertion giống test thường. Điểm khác biệt là thay vì tự liệt kê từng input, ta cho fuzz engine bắt đầu từ một số seed, biến đổi chúng và dùng coverage feedback để ưu tiên những input đi tới đường code mới.

Ví dụ, một test thường có thể nói: “Với `amount_cents = 100`, decoder đọc được 100.” Fuzzing cần một câu hỏi rộng hơn: “Với mọi request decoder chấp nhận, bước kiểm tra nghiệp vụ có chỉ chấp nhận số tiền trong khoảng hợp lệ không?” Câu thứ hai là một **property** hay **invariant**: mệnh đề phải đúng cho mọi giá trị được sinh ra trong lần fuzz đó.

Fuzzing không tự biết kết quả đúng. Nếu target chỉ gọi decoder rồi kết thúc, một chương trình luôn trả dữ liệu sai vẫn có thể vượt qua. Sức mạnh nằm ở assertion mà ta viết; fuzz engine giúp tìm input mới để thử assertion ấy.

## 2. Fuzzing nằm ở đâu trong bộ test?

Go hỗ trợ fuzzing trong toolchain từ Go 1.18. Mỗi `FuzzXxx` khai báo một target bằng `f.Fuzz`; các đối số fuzz phải thuộc một nhóm kiểu nguyên thủy được Go hỗ trợ. Bài này nhận `[]byte`, vì ranh giới cần kiểm tra là body HTTP trước khi giải mã JSON. Ví dụ decoder dùng `encoding/json/v2`, được bổ sung vào thư viện chuẩn ở Go 1.27; hãy dùng toolchain Go 1.27 trở lên cho phần JSON này.

Khi chạy `go test` bình thường, các seed đã khai báo vẫn được đưa qua target. Khi chạy với `-fuzz`, Go tiếp tục tạo input mới và ưu tiên input mở rộng coverage. Đây là cách nối test có ví dụ xác định với việc dò tìm tự động: seed bảo vệ trường hợp ta đã biết, còn fuzzing tìm thêm trường hợp ta chưa nghĩ ra.

Trong *100 Go Mistakes*, chương 11 nhắc dùng code coverage để thấy phần code nào đã được chạy, đồng thời cảnh báo 100% coverage không đồng nghĩa chương trình không có bug. Tài liệu đó không mô tả native fuzzing của Go. Cơ chế fuzz target, corpus và cách chạy trong bài này dựa trên tài liệu Go hiện hành; coverage feedback chỉ giúp engine chọn input, không thay cho oracle nghiệp vụ.

## 3. Viết invariant trước khi gọi fuzz engine

Ta đặt hợp đồng cho khoản thu như sau: body phải là một JSON object có đúng một trường `amount_cents` kiểu số nguyên, không thiếu và không nhận `null`; request tối đa 1 MiB; số tiền hợp lệ là từ 1 đến 1.000.000 cent, tính cả hai đầu mút. Decoder chịu trách nhiệm về cú pháp và kích thước. Use case chịu trách nhiệm về quy tắc số tiền. V2 mặc định phân biệt chữ hoa chữ thường và từ chối tên trùng; ta bật thêm tùy chọn để từ chối field không biết.

Invariant cần kiểm tra là:

> Nếu decoder chấp nhận request, kết quả kiểm tra nghiệp vụ chấp nhận số tiền khi và chỉ khi số tiền nằm trong khoảng 1–1.000.000 cent.

Vế “nếu và chỉ nếu” quan trọng. Chỉ kiểm tra “giá trị được chấp nhận phải nằm trong khoảng” có thể để lọt một hàm luôn từ chối mọi request. Ta còn cần seed cho giá trị hợp lệ và biên để xác nhận decoder không từ chối nhầm các input đã biết.

| Input đã biết | Decoder | Kiểm tra số tiền |
| --- | --- | --- |
| `1` cent | Đọc được | Chấp nhận |
| `1.000.000` cent | Đọc được | Chấp nhận |
| `0` cent | Đọc được | Từ chối theo nghiệp vụ |
| `1.000.001` cent | Đọc được | Từ chối theo nghiệp vụ |
| `1.5`, số tràn, field thiếu/null, field lạ, tên sai chữ hoa thường, tên trùng hoặc JSON nối tiếp | Từ chối | Không chạy tiếp quy tắc nghiệp vụ |

Test dùng một oracle độc lập, viết trực tiếp điều kiện của hợp đồng (`amount >= 1 && amount <= 1_000_000`). Đừng gọi chính hàm production để tính expected result; nếu dùng cùng một logic ở hai phía, cùng một bug có thể làm cả implementation lẫn test đồng ý với nhau.

## 4. Tách giải mã khỏi quy tắc use case

`ChargeRequest` chỉ chứa dữ liệu. `DecodeChargeRequest` xử lý kích thước và cú pháp JSON. Struct trung gian dùng con trỏ để phân biệt field bị thiếu hoặc `null` với số 0; v2 từ chối field trùng, còn `RejectUnknownMembers` từ chối field không thuộc hợp đồng. `ValidateChargeAmount` giữ điều kiện nghiệp vụ ở package use case; nó không được giấu trong model.

~~~go
package billing

import (
	"encoding/json/v2"
	"errors"
	"fmt"
)

const maxRequestBytes = 1 << 20

type ChargeRequest struct {
	AmountCents int64 `json:"amount_cents"`
}

type chargeRequestJSON struct {
	AmountCents *int64 `json:"amount_cents"`
}

var (
	ErrInvalidJSON     = errors.New("invalid JSON request")
	ErrRequestTooLarge = errors.New("request body is too large")
	ErrInvalidAmount   = errors.New("charge amount is outside the allowed range")
)

// DecodeChargeRequest parses one bounded JSON object into a plain request value.
func DecodeChargeRequest(body []byte) (ChargeRequest, error) {
	if len(body) > maxRequestBytes {
		return ChargeRequest{}, ErrRequestTooLarge
	}

	var wire chargeRequestJSON
	if err := json.Unmarshal(body, &wire, json.RejectUnknownMembers(true)); err != nil {
		return ChargeRequest{}, fmt.Errorf("%w: %v", ErrInvalidJSON, err)
	}
	if wire.AmountCents == nil {
		return ChargeRequest{}, ErrInvalidJSON
	}
	return ChargeRequest{AmountCents: *wire.AmountCents}, nil
}

// ValidateChargeAmount applies the use-case limit after decoding.
func ValidateChargeAmount(amountCents int64) error {
	if amountCents < 1 || amountCents > 1_000_000 {
		return ErrInvalidAmount
	}
	return nil
}
~~~

Body có kích thước đúng 1 MiB vẫn qua được giới hạn; chỉ body lớn hơn mới bị từ chối. `json.Unmarshal` nhận đúng một giá trị JSON nên từ chối hai object nối tiếp; v2 mặc định từ chối tên trùng và so khớp tên field phân biệt chữ hoa chữ thường. Tùy chọn đã bật từ chối field không biết. Con trỏ làm field thiếu và `null` đều bị từ chối thay vì âm thầm thành số 0. Kiểm tra `len(body)` giới hạn dữ liệu decoder chấp nhận sau khi đã có `[]byte`; HTTP handler vẫn phải bọc `r.Body` bằng `http.MaxBytesReader` trước khi đọc để giới hạn lượng dữ liệu được nạp vào bộ nhớ.

## 5. Cho fuzz target một oracle có thể giải thích

Fuzz target dưới đây sống trong package test bên ngoài để chỉ dùng API công khai. Các seed giữ lại input ở hai biên, ngoài biên và một số lỗi cú pháp thường gặp. Bản đồ `expectations` chỉ đọc sau khi được tạo xong; target không ghi trạng thái dùng chung giữa các lần gọi.

~~~go
package billing_test

import (
	"errors"
	"testing"

	billing "example.com/your-module/billing" // Replace with the application's module path.
)

func FuzzDecodeChargeRequestKeepsAmountInRange(f *testing.F) {
	type seedExpectation struct {
		decoded bool
		amount  int64
	}

	seeds := []struct {
		body string
		want seedExpectation
	}{
		{`{"amount_cents":1}`, seedExpectation{decoded: true, amount: 1}},
		{`{"amount_cents":1000000}`, seedExpectation{decoded: true, amount: 1_000_000}},
		{`{"amount_cents":0}`, seedExpectation{decoded: true, amount: 0}},
		{`{"amount_cents":1000001}`, seedExpectation{decoded: true, amount: 1_000_001}},
		{`{"amount_cents":1.5}`, seedExpectation{}},
		{`{"amount_cents":9223372036854775808}`, seedExpectation{}},
		{`{}`, seedExpectation{}},
		{`{"amount_cents":null}`, seedExpectation{}},
		{`{"Amount_Cents":1}`, seedExpectation{}},
		{`{"amount_cents":1,"amount_cents":2}`, seedExpectation{}},
		{`{"amount_cents":1,"debug":true}`, seedExpectation{}},
		{`{"amount_cents":1} {"amount_cents":2}`, seedExpectation{}},
	}

	expectations := make(map[string]seedExpectation, len(seeds))
	for _, seed := range seeds {
		f.Add([]byte(seed.body))
		expectations[seed.body] = seed.want
	}

	f.Fuzz(func(t *testing.T, body []byte) {
		request, err := billing.DecodeChargeRequest(body)
		want, isKnownSeed := expectations[string(body)]
		if isKnownSeed && (err == nil) != want.decoded {
			t.Fatalf("DecodeChargeRequest(%q) success = %t, want %t", body, err == nil, want.decoded)
		}
		if err != nil {
			return
		}
		if isKnownSeed && request.AmountCents != want.amount {
			t.Fatalf("decoded amount = %d, want %d", request.AmountCents, want.amount)
		}

		validationErr := billing.ValidateChargeAmount(request.AmountCents)
		gotValid := validationErr == nil
		wantValid := request.AmountCents >= 1 && request.AmountCents <= 1_000_000
		if gotValid != wantValid {
			t.Fatalf("amount %d validity = %t, want %t", request.AmountCents, gotValid, wantValid)
		}
		if !wantValid && !errors.Is(validationErr, billing.ErrInvalidAmount) {
			t.Fatalf("amount %d error = %v, want ErrInvalidAmount", request.AmountCents, validationErr)
		}
	})
}
~~~

Known seeds assert more than “no panic”: valid JSON must decode to its expected amount, malformed samples must be rejected, and the use case must agree with the explicit range oracle. An out-of-range amount must specifically produce `ErrInvalidAmount`, not just any error. For every other input, a decode error is acceptable; if decoding succeeds, the invariant is checked. In a production suite, keep ordinary table tests for the named boundary contract too. Fuzzing broadens those tests; it does not make examples unnecessary.

## 6. Từ seed đến lỗi được rút gọn

Go chạy seed corpus khi fuzz test được gọi như test thường. Khi bật fuzz mode, engine biến đổi seed, gọi target trên nhiều worker và dùng coverage để lưu những input thú vị mở thêm nhánh code. Vì các lần gọi có thể diễn ra song song và theo thứ tự không xác định, target phải nhanh, xác định, không phụ thuộc global state và không để trạng thái của lần gọi trước ảnh hưởng lần sau.

Một lỗi có thể là panic, assertion thất bại hoặc target chạy quá lâu. Go cố rút input lỗi thành dạng nhỏ hơn mà vẫn tái hiện được lỗi. Input thất bại được lưu dưới `testdata/fuzz/<TênFuzzTest>`; sau khi sửa bug, giữ file đó trong mã nguồn để `go test` chạy lại nó như regression seed.

~~~sh
go test ./...
go test -fuzz='^FuzzDecodeChargeRequestKeepsAmountInRange$' -fuzztime=30s .
~~~

Lệnh đầu chạy test thông thường cùng corpus đã lưu. Lệnh thứ hai chọn một fuzz target; mặc định, các test thường trong package cũng chạy trước khi fuzzing bắt đầu. `-fuzztime=30s` giới hạn phiên khám phá. Nếu bỏ cờ này, fuzzing tiếp tục đến khi tìm lỗi hoặc người chạy dừng nó. Go hiện hỗ trợ coverage instrumentation để corpus phát triển có ý nghĩa trên amd64 và arm64; hãy kiểm tra nền tảng mục tiêu trước khi dựa vào coverage-guided exploration trong CI. Khi tìm thấy lỗi, giữ input đã rút gọn làm regression thay vì chỉ tăng thời lượng.

## 7. Coverage giúp tìm đường đi, không quyết định đúng sai

Fuzz coverage và code coverage trả lời câu hỏi “input đã đi qua những đoạn code nào?”. Chúng không trả lời “kết quả có đúng hợp đồng không?”. Một input có thể chạy qua mọi nhánh rồi vẫn nhận số tiền vượt giới hạn nếu target không kiểm tra invariant. Ngược lại, một property rõ có thể phát hiện lỗi ngay cả khi báo cáo coverage chưa đạt 100%.

Target cũng không nên gọi database, gửi email hoặc tạo khoản thu thật. Fuzzer chạy cùng input nhiều lần trên các worker khác nhau; side effect sẽ vừa làm dữ liệu bẩn, vừa khiến kết quả phụ thuộc thứ tự. Hãy fuzz phần giải mã và quy tắc thuần có output xác định. Để kiểm tra transaction hoặc side effect, dùng các test use case và database ở [bài trước](/vi/notes/go/testing-database-and-external-boundaries/).

Go có thể chạy fuzz test như test thường từ Go 1.18. Nếu project dùng toolchain cũ hơn, cần nâng toolchain hoặc chọn một công cụ khác; không thể lấy ví dụ native fuzzing này làm bằng chứng rằng lệnh fuzz có sẵn ở mọi phiên bản Go.

## 8. Tự kiểm tra: không panic đã chứng minh kết quả đúng chưa?

**Chưa.** “Không panic” chỉ nói những input đã chạy không làm chương trình panic. Decoder vẫn có thể nhận `1.000.001` cent, trả nhầm số tiền hoặc bỏ qua dữ liệu thừa mà không panic. Ta cần một oracle nghiệp vụ độc lập và các assertion về giá trị trả về; fuzz engine chỉ tìm thêm input để thử các assertion đó.

Thử đổi input từ `1.000.000` sang `1.000.001` cent. Request vẫn là JSON hợp lệ nên decoder phải đọc được; kết quả use case phải đổi từ chấp nhận sang `ErrInvalidAmount`. Chỉ một đơn vị thay đổi quanh biên làm kết quả kỳ vọng đổi. Seed và oracle đặt điều kiện này thành regression rõ ràng, còn fuzzing dò thêm biểu diễn và input lạ quanh parser.

**Nguồn:** *100 Go Mistakes and How to Avoid Them*, chương 11, mục #90, phần code coverage, trang sách 294–295 (PDF pp.314–315); phần này cảnh báo coverage cao không đồng nghĩa không có bug và giới thiệu thêm testing features, nhưng không mô tả native Go fuzzing. Cơ chế fuzz target, kiểu input, seed corpus, coverage guidance, tính xác định, chạy và lưu input lỗi được đối chiếu với [Go Fuzzing](https://go.dev/doc/security/fuzz/), [`testing` trong Go 1.27.4](https://pkg.go.dev/testing@go1.27.4), [Go 1.27 Release Notes](https://go.dev/doc/go1.27), [`net/http.MaxBytesReader`](https://pkg.go.dev/net/http@go1.27.4#MaxBytesReader), [cờ kiểm thử của lệnh `go`](https://pkg.go.dev/cmd/go@go1.27.4#hdr-Testing_flags) và [`encoding/json/v2`](https://pkg.go.dev/encoding/json/v2@go1.27.4). [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) và [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) là hướng dẫn hành văn, không phải ngữ nghĩa fuzzing.

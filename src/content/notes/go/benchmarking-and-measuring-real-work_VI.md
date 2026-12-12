---
title: "Benchmark đúng công việc cần đo"
category: "Go"
tags: ["golang", "benchmark", "testing", "performance", "profiling"]
description: "Xác định workload và ranh giới đo, đọc đúng allocation và nhiễu, rồi kiểm tra benchmark có thực sự đại diện cho công việc cần tối ưu hay không."
updated: 2026-11-27
translationKey: "go/benchmarking-and-measuring-real-work"
---

Một endpoint nhận JSON rồi kiểm tra số tiền. Ta muốn biết nên giải mã từ byte đã đọc sẵn hay từ một reader. Nếu chỉ nhìn một lần chạy, kết quả có thể đổi theo thứ tự benchmark, CPU đang tăng giảm xung, dữ liệu còn nóng trong cache hoặc compiler đã bỏ phần tính toán không tạo ra kết quả quan sát được.

Benchmark chỉ trả lời câu hỏi đã được mã hóa trong workload của nó. Vì vậy, trước khi tin vào con số nanosecond, ta cần chỉ rõ dữ liệu nào được dùng, phần nào nằm trong vùng đo, điều kiện nào giống nhau và số liệu đó đại diện cho môi trường nào. Bài này xây một benchmark nhỏ để đo giải mã cùng một payload trong bộ nhớ; nó không đo request qua mạng.

Nếu cần xem cách test bảo vệ hành vi ở các tầng khác nhau, đọc [Kiểm thử hành vi: chọn đúng tầng và bằng chứng](/vi/notes/go/testing-behavior-boundaries-and-top-down/). Bài này tập trung vào một câu hỏi khác: làm sao đo để kết quả có ý nghĩa.

## 1. Viết câu hỏi trước khi viết benchmark

Ta muốn so sánh hai đường giải mã cho cùng payload: đưa trực tiếp một byte slice vào decoder, hoặc tạo một reader trong bộ nhớ rồi đọc payload từ đó. Cả hai đường đều phải tạo cùng request và kiểm tra cùng quy tắc số tiền. Như vậy, phần khác nhau chủ yếu nằm ở cách cung cấp input cho decoder.

| Phần việc | Nằm trong phép đo? | Lý do |
| --- | --- | --- |
| Tạo payload JSON cố định | Không | Đây là dữ liệu có sẵn trước khi một request được xử lý. |
| Tạo reader mới cho mỗi lần đọc | Có, ở nhánh reader | Nếu ứng dụng tạo reader theo từng request, chi phí đó thuộc đường đi cần đo. |
| Giải mã JSON và kiểm tra số tiền | Có | Đây là phần công việc ta muốn so sánh. |
| Mở socket, DNS, TLS hoặc chờ server | Không | Ví dụ không thực hiện I/O mạng và không thể nói tốc độ request thật. |

Câu hỏi đã rõ hơn: với payload cố định đã nằm trong bộ nhớ, hai API giải mã này có khác nhau về thời gian hoặc allocation không? Nếu mục tiêu là đo toàn bộ request, ta phải chọn một workload khác thay vì diễn giải quá mức benchmark này.

## 2. Chốt ranh giới giữa setup và công việc

Payload được tạo một lần trước vòng lặp. Mỗi vòng lặp tạo request mới, giải mã payload và gọi cùng một hàm kiểm tra nghiệp vụ. Ở nhánh reader, reader mới cũng được tạo bên trong vòng lặp, nên chi phí tạo nó được tính. Nếu ta chuyển dòng đó ra ngoài, reader sẽ bị tiêu thụ sau lần đầu; khi đó các vòng sau không còn làm cùng công việc.

Cách đo chỉ công bằng khi hai nhánh giữ nguyên các điều kiện không cần so sánh: nội dung và kích thước input, kiểu request, tùy chọn từ chối field không biết, quy tắc nghiệp vụ, compiler, phiên bản Go và máy chạy. Nếu một nhánh bỏ kiểm tra lỗi hoặc dùng payload khác, số đo không còn cô lập được lựa chọn decoder.

Benchmark không thay test đúng sai. Nó kiểm tra đường chạy thành công bằng input hợp lệ; test hành vi riêng vẫn cần chứng minh decoder và use case xử lý input lỗi, biên số tiền và field không hợp lệ như hợp đồng yêu cầu.

## 3. Đo hai cách đọc cùng một payload

Ví dụ dùng package `encoding/json/v2`, được thêm vào standard library trong Go 1.27. Vì vậy, cần Go 1.27 trở lên cho đoạn mã này; xem [Go 1.27 Release Notes](https://go.dev/doc/go1.27) và tài liệu [encoding/json/v2](https://pkg.go.dev/encoding/json/v2@go1.27.4). Hàm ValidateChargeAmount là hàm use case của ứng dụng; thay import path minh họa bằng module path thực tế.

~~~go
package billing_test

import (
	"bytes"
	json "encoding/json/v2"
	"testing"

	billing "example.com/your-module/billing" // Replace with the application's module path.
)

type ChargeRequest struct {
	AmountCents int64 `json:"amount_cents"`
}

func BenchmarkDecodeChargePayload(b *testing.B) {
	// The same payload is reused. Building it is outside the measurement.
	body := []byte(`{"amount_cents":7250}`)

	b.Run("decoder=bytes", func(b *testing.B) {
		b.ReportAllocs()

		for b.Loop() {
			var request ChargeRequest
			if err := json.Unmarshal(body, &request, json.RejectUnknownMembers(true)); err != nil {
				b.Fatal(err)
			}
			if err := billing.ValidateChargeAmount(request.AmountCents); err != nil {
				b.Fatal(err)
			}
		}
	})

	b.Run("decoder=reader", func(b *testing.B) {
		b.ReportAllocs()

		for b.Loop() {
			var request ChargeRequest
			reader := bytes.NewReader(body)
			if err := json.UnmarshalRead(reader, &request, json.RejectUnknownMembers(true)); err != nil {
				b.Fatal(err)
			}
			if err := billing.ValidateChargeAmount(request.AmountCents); err != nil {
				b.Fatal(err)
			}
		}
	})
}
~~~

Hai nhánh đọc cùng byte và áp dụng cùng tùy chọn decoder. Nhánh thứ hai tạo bytes.Reader mỗi lần vì ta muốn đưa chi phí của wrapper vào phép đo đó. Reader này vẫn chỉ đọc bộ nhớ. Nó không mô phỏng socket, độ trễ mạng hay hành vi của một server.

B.Loop có từ Go 1.24. Lần gọi đầu tiên bắt đầu timer sau setup; khi vòng lặp kết thúc, timer dừng trước cleanup. Với đúng cú pháp `for b.Loop() { ... }`, các lời gọi hàm, đối số, giá trị trả về và biến được gán bên trong thân vòng lặp được giữ sống, nên ví dụ này không cần sink chỉ để ngăn compiler xóa cả công việc trong vòng lặp. Quy tắc giữ sống này chỉ áp dụng cho câu lệnh nằm bên trong thân vòng lặp viết đúng cú pháp đó. Mã dùng B.Loop và không dùng thêm một vòng lặp `b.N`.

## 4. Đặt setup đúng phía timer

Trong mẫu hiện hành, setup một lần nằm trước B.Loop. Công việc bên trong B.Loop được tính, còn phần setup và cleanup ngoài vòng lặp được loại khỏi thời gian đo theo hợp đồng của B.Loop. Hãy đặt dữ liệu ở đúng phía ranh giới dựa trên câu hỏi: nếu tạo payload là việc ứng dụng làm một lần khi khởi động, để ngoài; nếu ứng dụng dựng payload cho từng request và ta muốn tính cả bước đó, đưa nó vào workload.

Nhiều ví dụ trong sách dùng `b.N`. Go tự điều chỉnh `b.N` để benchmark tiến gần thời lượng mục tiêu; mặc định `-benchtime` là một giây, có thể đổi thành `-benchtime=2s` hoặc số lần chạy cố định như `-benchtime=100x`. Vì vậy `b.N` là số vòng do harness chọn, không phải con số ta cần đoán trước. Sau setup một lần, `ResetTimer` đặt lại thời gian đã trôi và các bộ đếm cấp phát bộ nhớ; nếu có metric do benchmark tự báo cáo, chúng cũng bị xóa. `ResetTimer` không tự bật hay dừng timer.

Nếu phải chuẩn bị lại dữ liệu cho từng lần lặp nhưng muốn loại phần chuẩn bị khỏi thời gian, dùng `StopTimer` và `StartTimer` quanh đúng đoạn setup. Timer dừng không có nghĩa vòng lặp dừng: setup vẫn chạy ở mỗi vòng và thời gian thực của benchmark có thể vượt xa `-benchtime` nếu setup lâu hơn thao tác đang đo. Hãy chỉ loại setup khi đó cũng là việc production không tính vào mỗi thao tác cần so sánh.

Đừng tách một bước ra ngoài chỉ để có con số đẹp hơn nếu bước ấy thực sự là một phần của thao tác người dùng chờ. Ngược lại, đừng tính việc khởi động server hoặc tạo corpus dữ liệu một lần vào mỗi thao tác nếu production không làm thế. Ranh giới timer là một quyết định về ý nghĩa của phép đo, không phải thủ thuật để giảm số.

## 5. Đọc cả thời gian lẫn allocation

Chạy benchmark với số lần lặp và allocation được báo cáo:

~~~sh
go test -run='^$' -bench='^BenchmarkDecodeChargePayload$' -benchmem -benchtime=2s -count=10 ./internal/billing > decode.txt
~~~

Đường dẫn package ở cuối chỉ là ví dụ. Lệnh yêu cầu chạy benchmark, bật báo cáo allocation, dùng thời lượng mục tiêu hai giây và lặp lại mười lần. B.Loop chọn số vòng phù hợp với thời lượng; mỗi lần lặp benchmark không phải đúng hai giây.

Các cột thường gặp trả lời những câu hỏi khác nhau:

- **ns/op**: thời gian trung bình của một thao tác benchmark theo workload này.
- **B/op**: số byte cấp phát trung bình cho một thao tác.
- **allocs/op**: số lần cấp phát trung bình cho một thao tác.

Nếu thời gian giảm nhưng allocations tăng, thiết kế mới có thể đang đổi CPU lấy áp lực lên bộ cấp phát và garbage collector. Nếu mục tiêu là độ trễ, hãy kiểm tra phân phối độ trễ ở cấp ứng dụng; ns/op của microbenchmark không phải p95/p99 của request. Nếu muốn so sánh hai phiên bản code, lưu output của mỗi phiên bản trong điều kiện như nhau rồi dùng benchstat để xem trung vị, khoảng biến thiên và mức khác biệt.

## 6. Một lần chạy không đủ để kết luận

Benchmark nhỏ rất nhạy với môi trường. Tải nền, lịch CPU, mức tăng giảm xung, nhiệt độ, chế độ nguồn, runtime và thứ tự chạy đều có thể làm lệch vài nanosecond. Sách minh họa điều này bằng hai benchmark atomic store: khi đảo thứ tự chạy, ứng viên thắng cũng đảo; sau mười mẫu và dùng benchstat, cả hai nằm quanh 5,10 ns với sai số khoảng một phần trăm trên máy của tác giả. Con số đó mô tả máy và cách đo trong ví dụ ấy, không xếp hạng atomic store trên mọi máy.

Khi so sánh, dùng cùng máy, phiên bản Go, cờ build và dữ liệu; để máy rảnh và ghi lại điều kiện quan trọng. Sách cũng nêu perflock như một cách giới hạn benchmark dùng một phần CPU, chẳng hạn 70%, để chừa tài nguyên cho hệ điều hành và tiến trình khác. Cách giới hạn này không xóa được ảnh hưởng của nhiệt độ, xung nhịp, cache hay lịch chạy; hãy ghi lại cấu hình đó như một phần của môi trường đo.

Với hai nhánh cùng một executable như ví dụ này, hãy đảo thứ tự sub-benchmark và xem kết luận có đổi không. Nếu so bản trước và sau, xen kẽ các lần chạy hai bản thay vì đo hết bản cũ rồi mới đo bản mới; cách này phân tán biến động môi trường đều hơn. Chạy nhiều mẫu thay vì chạy lại cho đến khi thấy kết quả mình muốn. Nếu hai kết quả chồng lấn nhiều, hoặc khác biệt nhỏ hơn mức biến động tự nhiên, dữ liệu chưa đủ để chọn một thiết kế chỉ vì một con số trung bình.

benchstat giúp tóm tắt các lần chạy và so sánh hai tập kết quả. Ý nghĩa thống kê không đồng nghĩa cải thiện có ích trong production: một khác biệt rất nhỏ có thể lặp lại ổn định nhưng chẳng thay đổi độ trễ người dùng hay chi phí máy. Cần xét độ lớn, workload thật và chi phí bảo trì của thay đổi.

## 7. Compiler và cache cũng nằm trong câu chuyện

Compiler có thể bỏ công việc mà benchmark không quan sát kết quả. Sách gọi hàm đếm bit nhưng bỏ kết quả; compiler có thể inline hàm rồi rút vòng lặp thành gần như rỗng. Trên máy tác giả, benchmark sai báo khoảng 0,2858 ns/op; bản giữ kết quả đo khoảng 1,993 ns/op. Đây là dấu hiệu cho thấy bản đầu không đo phép tính ta tưởng, không phải chuẩn tốc độ cho máy khác. Với kiểu `b.N`, sách giữ mỗi kết quả trong biến cục bộ rồi ghi kết quả cuối vào một biến global sau vòng lặp; ghi global ở mọi vòng sẽ tự thêm chi phí vào phép đo. Từ Go 1.24, `B.Loop` tránh việc compiler xóa toàn bộ phần thân benchmark khi viết đúng dạng `for b.Loop() { ... }`: lời gọi hàm, đối số, giá trị trả về và biến được gán bên trong thân vòng lặp được giữ sống. Đây là bảo đảm cụ thể của vòng lặp, không phải lời hứa mọi lệnh đều được thực thi nguyên trạng hay benchmark đại diện cho production. Nó cũng không chứng minh hàm đúng.

Dữ liệu và cách truy cập cũng làm thay đổi cache. Trong ví dụ của sách, xử lý 8 cột đầu trên ma trận 1.000 hàng với 512 cột và 513 cột tạo ra kết quả khác nhau khi tái sử dụng cùng ma trận; khi tạo ma trận mới cho mỗi lần gọi, chênh lệch gần như biến mất. Trên máy tác giả, phiên bản 513 cột nhanh hơn khoảng 50% trong trường hợp tái sử dụng. Đây là kết quả của workload cụ thể. Thay đổi stride có thể đổi mẫu truy cập bộ nhớ và hành vi cache; nó không chứng minh rằng mảng 513 cột nói chung nhanh hơn mảng 512 cột.

Ta gọi đây là hiệu ứng người quan sát vì chính cách chuẩn bị và quan sát công việc làm đổi thứ mà benchmark đo. Nếu production tái sử dụng dữ liệu, benchmark nên thể hiện việc tái sử dụng. Nếu production tạo mới, hãy tạo mới trong đúng ranh giới. Đừng trộn hai mô hình rồi xem một con số là tính chất cố hữu của hàm.

## 8. Benchmark tìm nơi đo; profile tìm nơi tốn thời gian

Benchmark cô lập một workload để so sánh. Nó hữu ích khi ta đã có giả thuyết cụ thể, chẳng hạn reader mới làm tăng allocation. Nhưng nó không tự trả lời hệ thống thật dành thời gian ở parser, chờ database, network hay tranh chấp lock.

Khi ứng dụng chậm trong môi trường thật, trước tiên thu profile phù hợp với câu hỏi: CPU profile chỉ ra nơi tiêu tốn CPU; heap/allocation profile giúp lần theo bộ nhớ; execution trace giúp xem goroutine và lịch thực thi. Sau khi profile xác định một vùng đáng chú ý, hãy viết benchmark nhỏ mô phỏng phần việc đó, thay đổi một điều kiện, rồi đo lại. Benchmark trước/sau cần giữ cùng compiler flags và môi trường; đừng dùng số có race detector như thể đó là hiệu năng production, vì instrumenting làm thay đổi chi phí chạy.

## 9. Tự kiểm tra: benchmark này có đo I/O thật không?

**Không.** Cả byte slice lẫn bytes.Reader đều lấy dữ liệu đã có trong bộ nhớ. Không có socket, DNS, TLS, chờ server hoặc tranh chấp tài nguyên bên ngoài. Benchmark chỉ so đường giải mã và kiểm tra một payload trong tiến trình.

Hãy đổi điều kiện: thay payload cố định bằng corpus đã chuẩn bị gồm JSON nhỏ, lớn và có độ dài khác nhau. Giữ nguyên các phần còn lại rồi đo từng nhóm kích thước. Ta có thể phát hiện decoder nào nhạy với input lớn hoặc có allocation tăng theo payload, nhưng vẫn chưa biết request mạng thật có nhanh hơn không. Để trả lời câu đó, cần đo ở ranh giới có I/O với server và môi trường được kiểm soát, hoặc quan sát profile của ứng dụng dưới tải đại diện.

**Nguồn:** *100 Go Mistakes and How to Avoid Them*, chương 11, lời mở đầu cảnh báo của mục #89 (PDF p.305) và các phần về timer, benchmark vi mô, tối ưu hóa compiler và observer effect, trang sách 286–293 (PDF pp.306–313). Ví dụ số liệu trong sách được giữ nguyên phạm vi là máy của tác giả. API benchmark hiện hành được đối chiếu với [Go 1.24 Release Notes](https://go.dev/doc/go1.24), [Go blog: More predictable benchmarking with testing.B.Loop](https://go.dev/blog/testing-b-loop), [testing.B.Loop](https://pkg.go.dev/testing@go1.27.4#B.Loop), [testing.B.ResetTimer](https://pkg.go.dev/testing@go1.27.4#B.ResetTimer), [go test flags](https://pkg.go.dev/cmd/go@go1.27.4#hdr-Testing_flags), [benchstat](https://pkg.go.dev/golang.org/x/perf/cmd/benchstat) và [Go Diagnostics](https://go.dev/doc/diagnostics).

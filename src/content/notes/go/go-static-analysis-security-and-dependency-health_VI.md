---
title: "Phân tích tĩnh, race detector và sức khỏe dependency"
category: "Go"
tags: ["golang", "static-analysis", "security", "dependencies", "race-detector"]
description: "Chọn đúng công cụ để tìm lỗi, đọc cảnh báo theo phạm vi của nó và quản lý dependency từ bằng chứng thay vì coi một lần quét sạch là bằng chứng an toàn."
updated: 2026-11-27
translationKey: "go/go-static-analysis-security-and-dependency-health"
---

Một service Go sắp phát hành. Có lỗi định dạng trong một thông báo log, một nhánh chạy đồng thời đôi khi đọc nhầm cache, và thư viện parser trong dependency tree vừa có advisory bảo mật. Ba vấn đề cùng xuất hiện trong một lần rà soát, nhưng không công cụ nào tìm được tất cả: <code>go vet</code> đọc cấu trúc chương trình, race detector quan sát các lần chạy, còn <code>govulncheck</code> so mã và build với cơ sở dữ liệu lỗ hổng đã biết.

Muốn dùng các công cụ này có ích, ta cần biết mỗi kết quả nói gì, nó chưa nói gì, và ai sẽ xử lý bước tiếp theo. Một dòng cảnh báo không tự động chứng minh hệ thống bị khai thác; một lần chạy sạch cũng không chứng minh mọi lịch chạy, cấu hình hay đường gọi đều an toàn.

Bài [test theo hành vi và ranh giới](/vi/notes/go/testing-behavior-boundaries-and-top-down/) giải thích cách chọn điều cần bảo vệ bằng test. Bài [concurrency và data race](/vi/notes/fundamentals/concurrency_race/) đi sâu vào happens-before. Bài [module và dependency](/vi/notes/go/modules-dependencies-and-workspaces/) giải thích cách Go chọn phiên bản. Bài này nối các nền tảng đó thành quy trình phân tích, rà soát bảo mật và theo dõi dependency.

## 1. Trước tiên hãy hỏi công cụ đang quan sát điều gì

Một báo cáo chỉ có ý nghĩa trong phạm vi mà công cụ đã quan sát. <code>go vet</code> không chạy mọi đường code; race detector không suy luận mọi lịch chạy; vulnerability scanner không biết threat model của nhóm; còn <code>go mod verify</code> không xem dependency có lỗ hổng hay không.

| Công cụ hoặc bằng chứng | Quan sát chính | Không thể tự kết luận |
| --- | --- | --- |
| <code>gofmt</code> | Cách trình bày cú pháp Go có thống nhất không? | Code có đúng logic hay an toàn không? |
| <code>go vet</code> | Có cấu trúc đáng ngờ theo analyzer đang bật không? | Chương trình không còn bug không? |
| Race detector | Có data race xảy ra trên các lần chạy được instrument không? | Không có race trên đường chạy chưa thực thi không? |
| <code>govulncheck</code> | Lỗ hổng đã biết có liên quan symbol/package trong build đang quét không? | Dependency không có lỗ hổng chưa được công bố hoặc ghi nhận không? |
| Lệnh quản lý module | Phiên bản và import graph nào tạo nên build; cache có bị sửa sau khi tải không? | Mã dependency đáng tin, an toàn hay phù hợp nghiệp vụ không? |
| Review và threat model | Đường dữ liệu, quyền hạn và tác động nếu lỗi xảy ra | Chúng thay thế được phân tích kỹ thuật hay bằng chứng chạy không? |

Hãy chọn phép kiểm tra theo câu hỏi, rồi đọc kết quả trong bối cảnh phiên bản Go, build tag, entry point và workload. Đừng gom tất cả thành một nhãn “đã lint”.

## 2. Formatter, analyzer và test giải quyết ba việc khác nhau

<code>gofmt</code> biến cú pháp Go thành một kiểu trình bày nhất quán. Nó giảm tranh luận về format và giúp diff tập trung vào thay đổi logic. Nó không xác minh logic. Một hàm trả nhầm đơn hàng vẫn có thể được format hoàn hảo.

Static analyzer đọc mã mà không cần thực thi mọi request. <code>go vet</code> chạy tập analyzer được duy trì cùng toolchain; analyzer tìm cấu trúc có khả năng là lỗi, chẳng hạn format string và đối số không khớp. Analyzer có thể bỏ sót vấn đề, và heuristic đôi khi báo điều cần người đọc xác minh.

Test thực thi tình huống cụ thể và so kết quả với contract. Test có thể phát hiện lỗi mà analyzer không hiểu, nhưng chỉ nếu tình huống đó được viết và chạy. Race detector instrument lần chạy test hoặc chương trình; nó bổ sung bằng chứng về đồng bộ hóa chứ không thay assertion của test.

Analyzer bên ngoài có thể mở rộng phạm vi, nhưng tập rule, hỗ trợ phiên bản Go và cấu hình thay đổi. Ghim phiên bản tool trong quy trình của nhóm, xem diff khi nâng cấp, và đọc cảnh báo theo analyzer đã phát ra. Đừng sao chép lệnh cài đặt hoặc danh sách rule từ sách cũ mà chưa kiểm tra tool còn được duy trì và phù hợp Go version của dự án.

## 3. <code>go vet</code> tìm cấu trúc đáng ngờ, không chứng nhận chương trình

<code>go vet ./...</code> yêu cầu Go phân tích các package khớp mẫu. Nó kiểm tra source và type information bằng analyzer đang bật. Ví dụ, nếu log gọi <code>fmt.Printf("order=%d", orderID)</code> trong khi <code>orderID</code> là string, analyzer về format có thể chỉ ra chỗ không khớp trước khi request thật chạy.

Đọc kết quả như một gợi ý có căn cứ. Mở đúng vị trí, hiểu giá trị và kiểu tham gia, rồi xác định đó là bug, code khó đọc hay một trường hợp analyzer chưa hiểu. Không sửa bằng cách xóa analyzer, thêm suppression rộng hoặc ép kiểu cho hết cảnh báo nếu chưa biết contract cần giữ.

<code>go vet</code> không mô phỏng input, scheduler, network hay quyền truy cập. Nó không thể biết endpoint đang lộ dữ liệu chỉ vì route hợp lệ về cú pháp. Exit code 0 có nghĩa invocation hoàn tất mà không có vấn đề nào trong phạm vi analyzer hiện tại được báo; không có nghĩa mọi vấn đề trong code đã được loại trừ.

Khi có staticcheck hoặc analyzer bên thứ ba, hãy xác định analyzer nào chạy và vì sao nhóm bật chúng. Mỗi tool có mục tiêu, độ bao phủ, chi phí và khả năng báo sai khác nhau. Nhiều tool có thể tăng tín hiệu, nhưng danh sách dài không có nghĩa bằng chứng mạnh hơn nếu không ai duy trì rule hoặc xử lý cảnh báo.

### Chọn bộ kiểm tra nhỏ, có chủ sở hữu

Mục #16 trong *100 Go Mistakes* đưa ra các ví dụ có tuổi đời khác nhau: `go vet` và analyzer `shadow` để tìm một biến che khuất tên ngoài; `errcheck` tìm lỗi bị bỏ qua; `gocyclo` đo độ phức tạp nhánh; `goconst` phát hiện chuỗi lặp. Các công cụ ấy không thay nhau trả lời cùng một câu hỏi. `go vet` chạy các analyzer tiêu chuẩn được chọn trong Go command/toolchain, còn analyzer bên thứ ba phải được cài và bật theo cấu hình. Đặc biệt, đừng giả định `go vet` luôn chạy analyzer `shadow`; nếu nhóm muốn kiểm tra kiểu đó, hãy thêm rõ analyzer tương ứng vào workflow và xem các cảnh báo trong codebase thật.

`gofmt` chuẩn hóa cú pháp; `goimports` bổ sung/xóa import không dùng và format code, nhưng là command trong `golang.org/x/tools`, không phải lệnh built-in của `go`. `golangci-lint` có thể chạy nhiều analyzer và formatter trong cùng một workflow. Nó giúp gom lệnh và cấu hình, chứ không biến các rule thành một điểm số chất lượng. Danh sách trong sách in năm 2022 là ảnh chụp của hệ sinh thái lúc đó: trước khi chọn một linter, hãy kiểm tra nó còn được duy trì, hỗ trợ Go version của dự án và có cảnh báo mà nhóm sẵn sàng xử lý.

Một cấu hình hữu ích thường bắt đầu từ vài lỗi có hậu quả rõ trong project — chẳng hạn format mismatch, lỗi không được xử lý hoặc API dễ bị gọi sai — rồi chạy cùng phiên bản tool và cùng config trong CI. Có thể thêm bước pre-commit nếu nó giúp phản hồi nhanh, nhưng CI mới là nơi kiểm tra lặp lại cho mọi nhánh. Hãy để một người hoặc nhóm sở hữu việc xem lại cấu hình, nâng version và quyết định ngoại lệ; nếu không, linter dễ trở thành nguồn nhiễu hoặc bị tắt sau một loạt cảnh báo không ai xử lý.

## 4. Race detector là phép đo động

Data race xảy ra khi hai goroutine truy cập cùng biến đồng thời, có ít nhất một thao tác ghi, và hai thao tác không được sắp thứ tự bằng cơ chế đồng bộ phù hợp. Mutex, channel hoặc atomic có thể thiết lập quan hệ đồng bộ, nhưng cơ chế đúng phụ thuộc invariant cần bảo vệ. Bài [data race và race condition](/vi/notes/fundamentals/concurrency_race/) phân biệt lỗi truy cập bộ nhớ với lỗi nghiệp vụ do thứ tự sự kiện.

Trong Go, ta có thể instrument các lệnh phù hợp bằng cờ <code>-race</code>. Các lệnh sau minh họa phép kiểm tra có thể đặt trong CI; chúng chưa được chạy cho note này:

~~~sh
go vet ./...
go test -race ./...
~~~

Race detector báo xung đột nó quan sát được lúc chương trình thực sự chạy. Nếu test không gọi nhánh refresh cache, race ở nhánh đó có thể không xuất hiện. Workload staging hoặc integration đại diện có thể mở thêm đường đi, nhưng cũng không bao phủ mọi lịch chạy.

Report thường cho stack của hai truy cập xung đột và nơi goroutine được tạo. Hãy dựng lại quan hệ: goroutine nào sở hữu state, thao tác ghi nào cần đi cùng thao tác đọc, và đồng bộ hóa nào tạo được happens-before cần thiết. Sửa quyền sở hữu hoặc ranh giới đồng bộ phù hợp; đừng thêm mutex quanh cả hệ thống chỉ để report biến mất.

Instrument có chi phí. Tài liệu Go hiện ghi với chương trình điển hình, bộ nhớ có thể tăng khoảng 5–10 lần và thời gian chạy khoảng 2–20 lần, nhưng mức thực tế tùy chương trình. Đây là chế độ tìm lỗi, không phải phép đo hiệu năng bình thường. Kiểm tra hỗ trợ OS/architecture của toolchain mục tiêu; build tag <code>race</code> cũng có thể loại một số file hoặc test khỏi lần chạy có instrument.

## 5. Một lần chạy sạch chỉ nói về những đường đã chạy

Giả sử test package vượt qua <code>go test -race</code>. Ta biết các lịch chạy phát sinh trong test đó không tạo ra race mà detector báo. Ta chưa biết cron job chạy lúc nửa đêm, cấu hình feature mới, request hiếm hoặc retry song song có cùng kết quả hay không.

Hãy tăng khả năng quan sát có chủ đích:

1. Liệt kê đường chạy chia sẻ state: refresh, shutdown, retry, cache miss và xử lý lỗi.
2. Viết test có nhiều goroutine cùng chạm invariant quan trọng.
3. Chạy với dữ liệu, concurrency và build tag gần môi trường triển khai.
4. Đọc cả report lẫn phạm vi tình huống đã chạy.
5. Nếu cấu hình hoặc kiến trúc đổi, chạy detector lại trong cấu hình mới.

Coverage cao không tự chứng minh race-free; coverage chỉ mô tả phần code được thực thi theo một thước đo. Race detector cũng không phát hiện mọi deadlock, starvation, lỗi nghiệp vụ khi nhiều request hợp lệ cùng tranh tài nguyên hay false sharing. Với mỗi tool, hãy gọi tên câu hỏi nó trả lời trước khi diễn giải kết quả.

## 6. Lỗ hổng đã biết cần được nối với code đang chạy

Advisory cho biết một sản phẩm, phiên bản hoặc API có điểm yếu trong điều kiện cụ thể. Nó chưa cho biết ứng dụng của ta có gọi đúng API đó, nhận input có thể kích hoạt điều kiện ấy, hay đặt thành phần ở ranh giới đối thủ tiếp cận được không.

<code>govulncheck</code> dùng Go vulnerability database cùng phân tích source hoặc symbol trong binary để thu hẹp finding tới code có thể ảnh hưởng ứng dụng. Source mode có thể kèm đường gọi từ package của ta tới hàm bị ảnh hưởng. Đây là bằng chứng hữu ích về reachability; nó không thay threat model, kiểm tra cấu hình hay đánh giá tác động.

Dependency có thể có mặt trong module graph trong khi hàm dễ tổn thương không nằm trên đường gọi của executable đang xét. Điều đó làm giảm khả năng ảnh hưởng trong build cụ thể, nhưng không xóa advisory, không bảo đảm binary khác cũng an toàn và không làm dependency biến mất khỏi sản phẩm. Cần biết scanner đã xét entry point, build tag, test file, Go version và binary nào.

## 7. Theo một bản phát hành qua ba lượt kiểm tra

Giả sử bản phát hành có lỗi format trong log, một cache được đọc trong lúc goroutine khác refresh, và thư viện <code>example.org/markup</code> trong dependency tree có advisory cho hàm <code>DecodeArchiveInput</code>. Service có hai entry point: catalog API dùng <code>ParseRecord</code>; công cụ import cũ mới gọi <code>DecodeArchiveInput</code>. Ta chạy ba phép kiểm tra trên đúng package và build:

~~~sh
go vet ./...
go test -race ./...
govulncheck ./cmd/catalog
govulncheck ./cmd/importer
go list -m all
go mod why -m example.org/markup
~~~

<code>go vet</code> có thể chỉ ra đối số không khớp format string. Race detector chỉ có thể tìm xung đột cache nếu lần chạy instrument thực sự gọi reader và writer đồng thời; nếu test chỉ đọc cache, lần chạy sạch không loại được race của refresh. Source scan cho catalog có thể không hiện call path tới hàm bị ảnh hưởng; scanner cho importer có thể chỉ ra đường đi nếu build configuration và call graph thật sự nối tới <code>DecodeArchiveInput</code>. <code>go list -m all</code> cho biết phiên bản trong build list; <code>go mod why -m</code> giúp lần package path đưa module vào dependency graph. Các output là giả định để minh họa cách suy luận; lệnh chưa được chạy.

Nhóm vẫn phải mở advisory và xác nhận phiên bản bị ảnh hưởng, hàm, điều kiện, nguồn input, build tag, entry point và khả năng production config gọi nó. Nếu endpoint import đang tắt nhưng có thể bật bằng config, code path đó chưa biến mất khỏi rủi ro tổ chức. Chủ sở hữu importer cần quyết định nâng phiên bản, thay API, tắt feature hoặc dùng biện pháp giảm thiểu có ngày hết hạn. Cùng lúc, maintainer sửa format mismatch và chủ sở hữu cache sửa ranh giới đồng bộ; mỗi finding có owner và bằng chứng riêng.

## 8. Phân tích tĩnh và động có giới hạn khác nhau

Static call graph phải ước lượng một số lời gọi gián tiếp. Function pointer và interface dispatch có thể được phân tích bảo thủ, đôi khi tạo report dư hoặc call stack không chính xác. <code>reflect</code> có thể gọi code mà phân tích source không nhìn thấy; <code>unsafe</code> có thể làm kết luận thiếu. Build tag, test file, Go flag và binary khác nhau cũng thay đổi tập mã cần xét.

Khi quét binary, scanner dựa vào symbol information; binary thiếu thông tin phù hợp có thể dẫn tới kết quả rộng hơn. Report binary cũng không có call stack chi tiết như source scan. Vì vậy “không có finding” nghĩa là database hiện tại và cách scan hiện tại không báo lỗ hổng trong phạm vi build đó; không có nghĩa dependency tree đã được chứng nhận an toàn.

Một chi tiết có thể làm CI sai: khi xuất JSON/SARIF/OpenVEX, một số định dạng khiến <code>govulncheck</code> trả exit code thành công dù có finding. Pipeline dùng output có cấu trúc phải parse findings và đặt policy riêng, không chỉ dựa vào mã thoát. Request tra cứu chỉ chứa module path của lỗ hổng đã có trong database, không gửi source code hay đặc tính khác của chương trình. Dịch vụ vẫn nhận thông tin HTTP thông thường như thời điểm request, IP và URL đầy đủ; chính sách privacy nói dữ liệu định danh như IP không được lưu quá 30 ngày. Khi quét môi trường nhạy cảm, hãy tính cả đường request và metadata này vào đánh giá riêng tư.

## 9. Đọc module graph thay vì chỉ nhìn tên trong <code>go.mod</code>

Trong Go module, <code>go.mod</code> mô tả requirement và directive ảnh hưởng build list. Go chọn phiên bản theo Minimal Version Selection; một module có thể được chọn phiên bản cao hơn dòng <code>require</code> trực tiếp do dependency khác yêu cầu. <code>go list -m all</code> giúp xem phiên bản thực sự được chọn; <code>go mod graph</code> và <code>go mod why -m</code> trả lời những câu hỏi khác nhau về cạnh phụ thuộc và đường import.

<code>go.sum</code> lưu checksum của module content và các file <code>go.mod</code> mà module-aware Go commands đã xác minh. Khi cần checksum mới, Go thường đối chiếu với checksum database; các lệnh module-aware cũng so checksum trong <code>go.sum</code> với giá trị đã xác minh cho module đã tải. Nhưng <code>go mod verify</code> trả lời một câu hỏi hẹp hơn: nội dung trong module cache có bị sửa sau khi tải không? Nó hash file zip và thư mục đã giải nén rồi so với hash lưu trong cache lúc tải. Lệnh này không dùng <code>go.sum</code> để kiểm tra module content, không tự tải module còn thiếu trong cache và không đánh giá dependency có lỗ hổng hay không. Vì vậy checksum, cache integrity và vulnerability scan là ba loại bằng chứng khác nhau.

<code>go mod tidy</code> đồng bộ <code>go.mod</code> và <code>go.sum</code> với package được dùng trong module, gồm dependency thiếu hoặc không còn cần. Lệnh có thể đổi file. Hãy xem diff, hiểu từng dòng thêm/bỏ và chạy lại các bước xác minh phù hợp trước khi nhận thay đổi. Nếu dùng <code>replace</code>, workspace, tool dependency hoặc build tag, ghi rõ chúng ảnh hưởng build nào.

## 10. Nâng cấp có chủ đích

Khi có phiên bản mới hoặc advisory:

1. Xác định module, phiên bản được chọn và đường source đưa nó vào graph.
2. Đọc advisory: khoảng phiên bản, symbol/package, điều kiện kích hoạt và phiên bản đã sửa.
3. Chạy <code>govulncheck</code> đúng source package hoặc binary; đối chiếu call path với build tag và runtime config.
4. Đánh giá mức nguy hiểm theo khả năng input đến được code, quyền process, dữ liệu có thể đọc/sửa và tác động người dùng.
5. Tìm phiên bản sửa lỗi hoặc biện pháp giảm thiểu. Kiểm tra tương thích, API và dependency bắc cầu.
6. Sau nâng cấp, xem <code>go.mod</code>/<code>go.sum</code>, chạy analyzer và race-aware test, rồi kiểm tra hành vi có thể bị ảnh hưởng.
7. Ghi người chịu trách nhiệm, quyết định, bằng chứng, ngày xem lại và điều kiện đóng finding.

Đừng nâng mọi dependency lên <code>latest</code> trong một thay đổi khó truy nguyên. Nhưng cũng đừng dùng “đường code chưa chạy trong test” để giữ lỗ hổng vô thời hạn. Trì hoãn cần người sở hữu và căn cứ; ưu tiên cân bằng khả năng ảnh hưởng, mức nghiêm trọng, exposure và chi phí xử lý.

## 11. Cảnh báo cần người chịu trách nhiệm

Kết quả tool chỉ trở thành cải thiện khi có người phân loại và hành động. Với <code>go vet</code>, maintainer package xác nhận bug hay ngoại lệ. Với race report, chủ sở hữu state xác định invariant và cách đồng bộ. Với advisory, security owner cùng maintainer chuyển finding thành nâng cấp, giảm thiểu, chấp nhận rủi ro có thời hạn hoặc bằng chứng build cụ thể không bị ảnh hưởng.

Tránh hai cực: chặn mọi cảnh báo không phân biệt mức độ, hoặc bỏ qua tất cả vì từng có report sai. Có thể đặt severity gate và cách xử lý ngoại lệ, nhưng mỗi ngoại lệ cần lý do cụ thể, phạm vi, ngày xem lại và người chịu trách nhiệm. Scanner không thể quyết định thay nhóm.

## 12. Đổi một điều kiện để xem kết luận có đổi không

Quay lại thư viện parser. Trong catalog build hiện tại, source scan không thấy call path tới <code>DecodeArchiveInput</code>; importer vẫn là executable riêng có maintainer. Nhóm xác nhận feature import không chạy trong catalog binary, scan importer riêng, và advisory không ảnh hưởng hàm catalog đang gọi. Finding có thể được phân loại là không reach được trong build catalog này, nhưng dependency vẫn được theo dõi để nâng cấp và importer binary vẫn cần quyết định riêng.

**Đổi điều kiện:** cấu hình mới nối importer vào service binary và cho khách hàng tải file lên. Bây giờ <code>DecodeArchiveInput</code> nằm trên đường gọi từ entry point nhận input không tin cậy. Kết luận trước không còn đúng. Chủ sở hữu phải chặn rollout, nâng thư viện hoặc tắt đường import cho đến khi precondition được xử lý, rồi scan và kiểm tra lại đúng binary/configuration.

Ví dụ cho thấy “không bị ảnh hưởng” luôn có phạm vi: phiên bản, binary, build tag, entry point, input và thời điểm đánh giá. Đổi điều kiện quan trọng thì phải đánh giá lại.

## 13. Tự kiểm tra

Scanner báo advisory cho dependency nhưng không thấy đường gọi từ executable sắp phát hành tới hàm bị ảnh hưởng. Có nên bỏ finding ngay không?

**Không.** Trước tiên xác nhận scanner xét đúng source/binary, Go version, build tag, entry point và test file cần thiết. Đọc advisory để biết hàm và điều kiện kích hoạt; kiểm tra reflection, interface dispatch, <code>unsafe</code>, plugin hoặc config có thể mở đường khác. Nếu xác nhận code không reachable trong binary hiện tại, ghi bằng chứng và owner, nhưng vẫn theo dõi dependency, cấu hình khác và phiên bản đã sửa. Nếu call path hoặc input có thể đổi, hãy nâng cấp hay giảm thiểu trước khi phát hành.

## 14. Nguồn và phạm vi

- *100 Go Mistakes and How to Avoid Them*, Chương 2, #16 “Not using linters”, PDF pp.73–75. Ý cốt lõi còn dùng được là chọn analyzer phù hợp và chạy lặp lại; tên tool, rule, lệnh cài và hỗ trợ phiên bản từ ấn bản 2022 cần kiểm tra lại.
- [cmd/vet](https://pkg.go.dev/cmd/vet) — analyzer, heuristic, chọn package và giới hạn của <code>go vet</code>.
- [shadow analyzer](https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/shadow) — analyzer bổ sung; tài liệu nêu rõ chưa bật mặc định vì có thể báo nhầm.
- [goimports](https://pkg.go.dev/golang.org/x/tools/cmd/goimports) — cập nhật import và format Go source.
- [golangci-lint: Quick Start](https://golangci-lint.run/docs/welcome/quick-start/) và [linters](https://golangci-lint.run/docs/linters/) — cách xem các linter hiện được hỗ trợ/bật; danh sách và mặc định thay đổi theo phiên bản.
- [Go Data Race Detector](https://go.dev/doc/articles/race_detector) — cách bật, report, đường đã thực thi, build tag và chi phí.
- [Go Vulnerability Management](https://go.dev/doc/security/vuln/), [govulncheck](https://pkg.go.dev/golang.org/x/vuln/cmd/govulncheck), và [privacy của Go vulnerability database](https://vuln.go.dev/privacy) — database, call-path analysis, source/binary mode, build configuration, dữ liệu trong request và giới hạn.
- [Security Best Practices for Go Developers](https://go.dev/doc/security/best-practices) — quét lỗ hổng và cân bằng nâng cấp dependency với review.
- [Managing dependencies](https://go.dev/doc/modules/managing-dependencies) và [Go Modules Reference](https://go.dev/ref/mod) — <code>go.mod</code>, <code>go.sum</code>, build list, <code>go mod tidy</code>, <code>go mod verify</code> và dependency graph.
- Các bài [test theo hành vi](/vi/notes/go/testing-behavior-boundaries-and-top-down/), [module và dependency](/vi/notes/go/modules-dependencies-and-workspaces/) và [data race](/vi/notes/fundamentals/concurrency_race/) giữ phần cơ chế sâu hơn để bài này tập trung vào chọn và diễn giải bằng chứng.

Các lệnh trong bài chỉ minh họa quy trình, chưa được chạy. Cấu hình scan không thay thế CI của dự án; hãy ghi phiên bản tool, phạm vi package/binary và cách xử lý findings.

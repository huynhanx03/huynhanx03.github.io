---
title: "Go: từ chương trình đến package, module và bộ công cụ"
category: "Go"
tags: ["golang", "fundamentals", "intro"]
description: "Theo dấu một chương trình Go từ file nguồn qua package và module đến executable; phân biệt điều compiler kiểm tra với điều chỉ biết được khi chạy."
updated: 2026-11-26
translationKey: "go/intro"
---

Bạn có thể viết một chương trình Go nhỏ chỉ trong vài phút. Nhưng viết được vài dòng và hiểu vì sao chương trình đó chạy, các phần phụ thuộc nhau thế nào, hay điều gì sẽ xảy ra khi dữ liệu đổi là những kỹ năng khác nhau.

*100 Go Mistakes* mở đầu bằng ý này: Go dễ bắt đầu không có nghĩa là dễ làm chủ. Ngôn ngữ có bề mặt tương đối gọn, kiểu dữ liệu được kiểm tra khi biên dịch, và công cụ chuẩn hóa nhiều công việc lặp lại. Những điều đó giúp ta đọc và xây dựng phần mềm, nhưng không tự quyết định chương trình có đúng nghiệp vụ, dễ bảo trì hay an toàn khi chạy đồng thời hay không.

Chương 1 phân biệt **đơn giản** với **dễ**. Một công nghệ đơn giản thì không quá phức tạp để học hoặc hiểu; một việc dễ thì có thể làm được mà không cần nhiều nỗ lực. Vì vậy, cú pháp dễ đọc và vài khái niệm cốt lõi giúp Go dễ bắt đầu, nhưng chưa đủ để xử lý đúng mọi tình huống trong một hệ thống lớn. Thành thạo vẫn cần thời gian, thực hành và hiểu những điều kiện khiến từng lựa chọn phù hợp.

Sách nhóm các lỗi thường gặp thành bảy loại. Chúng có thể chồng lấn: một lựa chọn thiết kế vừa làm API khó dùng, vừa khiến code phức tạp và khó bảo trì.

- **Bug:** kết quả sai, data race (các thao tác đồng thời trên cùng dữ liệu không được đồng bộ phù hợp, trong đó ít nhất một thao tác ghi), rò rỉ tài nguyên hoặc lỗi logic. Để nhắc rằng hậu quả có thể vượt xa chi phí sửa code, sách dẫn trường hợp thiết bị xạ trị Therac-25, nơi race condition khiến máy phát liều xạ trị cao hơn dự kiến hàng trăm lần và làm ba bệnh nhân tử vong. Chương này cũng dẫn một báo cáo Synopsys năm 2020 ước tính chất lượng phần mềm kém gây thiệt hại hơn 2 nghìn tỷ USD tại Mỹ; đó là ước tính theo phạm vi và thời điểm của báo cáo, không phải số liệu hiện tại hay toàn cầu.
- **Độ phức tạp không cần thiết:** thêm abstraction để phục vụ một tương lai còn giả định, chẳng hạn dùng interface hay generics khi chưa có nhu cầu rõ.
- **Khả năng đọc kém:** code lồng nhau hoặc cách biểu diễn dữ liệu khiến người đến sau khó theo dõi. Code thường được đọc và sửa qua nhiều năm, không chỉ viết một lần. Chương dẫn nhận xét của Robert C. Martin rằng thời gian đọc code có thể nhiều hơn thời gian viết trên mười lần; nên hiểu đây là lời nhấn mạnh của một tác giả thực hành, không phải tỷ lệ đúng cho mọi nhóm hay mọi dự án.
- **Tổ chức code không phù hợp:** đặt package và thư mục thiếu ranh giới, tạo utility package chung chung hoặc lạm dụng hàm `init`.
- **API bất tiện:** dùng `any` làm mất thông tin cần thiết, chọn cách cấu hình khó gọi hoặc áp dụng máy móc mẫu hướng đối tượng khiến caller phải làm nhiều việc hơn.
- **Tối ưu chưa tốt:** có thể là tốc độ, nhưng cũng có thể là độ chính xác; sách nêu số thực, cấp phát bộ nhớ, cách chạy song song và bố trí dữ liệu.
- **Năng suất thấp:** không tận dụng test, công cụ profiling/linting và các tiện ích của thư viện chuẩn khiến công việc tốn công hơn.

Go không đặt mục tiêu có mọi tính năng của các ngôn ngữ khác. Sách nêu các ví dụ như kế thừa kiểu lớp, cơ chế exception, macro, hàm một phần, lazy evaluation, cơ chế bất biến, operator overloading và pattern matching. Theo phần giải thích về thiết kế mà sách dẫn lại, một tính năng có thể bị bỏ nếu làm chậm biên dịch, làm thiết kế kém rõ ràng hoặc khiến mô hình nền tảng khó hiểu hơn. Go bắt đầu được thiết kế tại Google năm 2007 và trở thành dự án công khai năm 2009; cú pháp có ảnh hưởng từ họ C, cách khai báo và package gợi nhớ họ Pascal/Modula/Oberon, còn concurrency có liên hệ với CSP. Người ta dùng Go cho API, tự động hóa, database, công cụ dòng lệnh và hạ tầng cloud. Những nguồn ảnh hưởng và mục đích đó giúp hiểu bối cảnh, nhưng không thay cho việc học quy tắc Go cụ thể.

Phụ lục B của *Learning Test-Driven Development* cho một lát cắt lịch sử rõ hơn: bản sách dùng Go 1.17 và mô tả các ưu tiên thiết kế là đơn giản, an toàn, dễ đọc và tối giản. Sách mô tả Go được thiết kế tại Google, ra mắt năm 2009 để cải thiện những điểm yếu của C/C++, và là ngôn ngữ trẻ nhất trong ba ngôn ngữ của sách. Sách cũng mô tả Go là mã nguồn mở và cho biết khi xuất bản có bộ nhị phân cho Windows, macOS và Unix. Ở thời điểm ấy, sách liệt kê generics cùng các cách viết vòng lặp khác, lớp, kế thừa, chuyển kiểu ngầm và phép toán con trỏ như những thứ Go chưa có; đồng thời nêu concurrency, quản lý package, `go fmt`, `go vet` và unit test như các khả năng hữu ích. Tác giả còn chú thích rằng generics đang phát triển nhanh. Đây là ảnh chụp của Go 1.17, không phải danh sách hiện hành: Go 1.18 đã thêm type parameters. Tác giả dùng tên chính thức **Go**; “Golang” là cách gọi không chính thức nhưng thường gặp khi tìm kiếm. Bài học bền hơn là mỗi lựa chọn thiết kế cân bằng khả năng biểu đạt với độ rõ ràng, an toàn và độ phức tạp của ngôn ngữ; khi cần biết một tính năng có trong phiên bản mục tiêu hay không, hãy tra tài liệu của đúng phiên bản đó.

## Một cú pháp gọn vẫn cần được hiểu đến nơi

Go được thiết kế cho công việc nhóm, nơi code cần dễ đọc, dễ sửa và đủ bền để phát triển qua nhiều năm; các tổ chức còn quan tâm đến năng suất và thời gian đưa sản phẩm ra thị trường. Khi đánh giá ngôn ngữ, chương này không đếm số tính năng mà nhấn vào bốn ưu tiên: **tính ổn định**, dù ngôn ngữ vẫn nhận bản cập nhật; **khả năng biểu đạt**, để viết và đọc lời giải tự nhiên; **tốc độ biên dịch**, giúp rút ngắn vòng lặp sửa–build; và **an toàn kiểu**, nhờ kiểu tĩnh cùng quy tắc kiểm tra nghiêm ngặt ở thời điểm biên dịch. Đây là các đặc tính hỗ trợ năng suất ở quy mô tổ chức, không phải bảo đảm rằng logic nghiệp vụ đúng hay chương trình không thể lỗi lúc chạy. Go còn đưa goroutine và channel vào ngôn ngữ để concurrency dễ tiếp cận hơn, nhưng người viết vẫn phải hiểu mô hình đó.

Dễ gọi một channel không có nghĩa là mọi cách dùng channel đều đúng. Sách dẫn một nghiên cứu về 171 lỗi đồng thời trong sáu dự án Go thực tế. Trong tập lỗi đó, khoảng 58% lỗi thuộc nhóm blocking được phân loại là do message passing. Con số này mô tả những dự án và lỗi mà nhóm nghiên cứu khảo sát, không phải tỷ lệ trong mọi chương trình Go. Nó nhắc ta về phạm vi của một công cụ: channel giúp truyền dữ liệu và đồng bộ theo quy tắc của nó, nhưng người viết vẫn phải biết ai gửi, ai nhận, lúc nào một goroutine có thể bị chặn và ai chịu trách nhiệm kết thúc luồng công việc. Nghiên cứu không chứng minh channel luôn nguy hiểm hơn chia sẻ bộ nhớ; nó cho thấy chọn đúng cơ chế không thay thế việc hiểu cơ chế.

Chương này giải thích vì sao học từ lỗi có thể hiệu quả: ta không chỉ nhớ điều gì sai mà còn nhớ hoàn cảnh xung quanh lỗi, nhờ đó dễ nhận ra tình huống tương tự về sau. Sách dẫn các nghiên cứu về việc học từ lỗi, rồi đi cùng mỗi nhóm lỗi bằng ví dụ thực tế và lý do đằng sau cách sửa. Lỗi tự nó không làm ta tiến bộ; điều hữu ích là xem lại nguyên nhân, hậu quả và điều kiện đã dẫn đến quyết định đó. Lời tựa cho biết ví dụ được tổng hợp từ dự án chuyên nghiệp, mã nguồn mở, sách, bài viết, nghiên cứu và trao đổi trong cộng đồng Go. Mỗi cách sửa gắn với một hoàn cảnh cụ thể nên không nên biến nó thành luật áp dụng trong mọi codebase. Ta sẽ dùng cách học đó trong loạt bài: gặp một tình huống, theo dữ liệu và trạng thái qua từng bước, rồi thay một điều kiện để xem kết quả đổi ra sao. Mục tiêu là hiểu vì sao lỗi xảy ra và khi nào một lựa chọn phù hợp.

Phần giới thiệu định vị sách cho người đã biết Go, tập trung vào ngôn ngữ và thư viện chuẩn thay vì bao quát mọi framework bên ngoài. Đây là phạm vi của cuốn sách, không phải lý do để bỏ qua nền tảng: loạt note vẫn xây khái niệm từ đầu để người đọc theo được các cơ chế trước khi học cách tránh lỗi tinh vi.

## Điểm bắt đầu của chương trình

Tạo file `main.go`:

```go
package main

import "fmt"

func main() {
    fmt.Println("Hello, Go")
}
```

`package main` khai báo package dành cho chương trình thực thi. `func main()` là điểm chương trình bắt đầu sau khi các package được khởi tạo. Tên file `main.go` chỉ là quy ước dễ nhận ra; file khác trong cùng package vẫn có thể chứa hàm `main`.

`import "fmt"` khai báo rằng file này dùng package `fmt`. Lệnh `fmt.Println` gọi hàm `Println` của package ấy. Kết quả dự kiến là một dòng `Hello, Go`.

Go là ngôn ngữ biên dịch và định kiểu tĩnh. Trước khi chạy, compiler kiểm tra cú pháp, tên được khai báo, cách dùng package và các quy tắc kiểu. Lệnh `go run .` gom nhiều bước thành một lệnh tiện dụng: nó build package được chọn rồi chạy chương trình; nó không giữ lại executable để ta phân phối. Lệnh `go build .` build package. Khi package được build là chương trình `main`, lệnh này tạo executable để chạy sau đó.

Lệnh `go` là bộ công cụ điều phối các bước như chọn package, tìm dependency, biên dịch và liên kết chúng. Có thể hình dung compiler biến code thành phần chương trình có thể chạy, còn linker nối các package cần thiết thành executable. Khi có lỗi cú pháp, thiếu tên hoặc sai kiểu, chương trình chưa vượt qua bước build. Khi build thành công, chương trình vẫn có thể tính sai, gặp dữ liệu không hợp lệ hoặc không truy cập được file lúc chạy.

## Một thư mục có thể là package; module gom nhiều package

Để thấy mối quan hệ giữa các phần, ta mở rộng ví dụ thành một chương trình cộng chi tiêu:

```text
expense/
├── go.mod
├── main.go
└── total/
    └── total.go
```

Dòng `module` trong `go.mod` khai báo danh tính module:

```go
module example.com/expense
```

Trong `main.go`:

```go
package main

import (
    "fmt"

    "example.com/expense/total"
)

func main() {
    expenses := []int{120, 80, 50}
    fmt.Println(total.Sum(expenses))
}
```

Trong `total/total.go`:

```go
package total

func Sum(expenses []int) int {
    sum := 0
    for _, amount := range expenses {
        sum += amount
    }
    return sum
}
```

Lần theo chương trình từ `main`: hàm `main` tạo ba khoản chi, gọi `total.Sum`, rồi in kết quả. `total.Sum` cộng 120, 80 và 50 theo thứ tự, trả 250; `fmt.Println` in `250` và xuống dòng. Ví dụ giả định cả ba số dùng cùng một đơn vị và tổng vẫn nằm trong miền giá trị của `int`; nó không chuyển đổi tiền tệ hay kiểm tra dữ liệu đầu vào.

Mỗi package thông thường được tạo từ các file Go trong cùng một thư mục và được biên dịch cùng nhau. Vì `main.go` ở thư mục gốc còn `total.go` ở thư mục `total`, chúng thuộc hai package khác nhau. Package `main` dùng package `total` bằng một đường dẫn import; nó không import file `total.go`. Tên `Sum` viết hoa để package khác có thể sử dụng hàm đó.

Một **module** là đơn vị gom các package được quản lý và phát hành cùng nhau. Thư mục chứa `go.mod` là gốc module. Trong ví dụ, `example.com/expense` là module path; ghép nó với thư mục con `total` tạo thành import path `example.com/expense/total`. Module quản lý các module bên ngoài mà code cần dùng. Package `fmt` thuộc bộ cài Go, còn package `total` nằm ngay trong module này, nên cả hai không cần dòng `require` riêng trong `go.mod`.

Sau khi cài Go, mở terminal tại thư mục `expense`:

```sh
go mod init example.com/expense
go run .
go build -o expense .
```

`go mod init` tạo file `go.mod` ở thư mục hiện tại; làm việc này một lần để bắt đầu module. Công cụ cũng ghi chỉ thị phiên bản Go phù hợp với toolchain đang dùng. `example.com/expense` là tên minh họa hợp lệ cho project cục bộ, không đòi repository phải tồn tại trên Internet. `go run .` chọn package trong thư mục hiện tại, build các package mà nó import rồi chạy chương trình. Kết quả là `250`. `go build -o expense .` ghi executable theo đường dẫn `expense` ở thư mục hiện tại; lệnh này chưa chạy chương trình. Trên Windows, nếu muốn đặt tên có phần mở rộng `.exe`, hãy chỉ rõ `-o expense.exe`. Khi import một module bên ngoài, Go sẽ quản lý phiên bản dependency trong `go.mod` và checksum trong `go.sum`.

Điều này giúp phân biệt ba khái niệm thường bị gọi lẫn:

| Thành phần | Phạm vi | Ví dụ |
| --- | --- | --- |
| File | Một file mã nguồn | `main.go` |
| Package | Các file được biên dịch cùng nhau trong một thư mục | `package main`, `package total` |
| Module | Một nhóm package có gốc là thư mục chứa `go.mod` | `example.com/expense` |

Thêm thư mục `total/` có file Go tạo thêm package trong module hiện tại; tự nó không tạo module mới. Module mới chỉ bắt đầu ở thư mục có `go.mod` riêng. Nếu cố ý thêm `total/go.mod`, Go coi thư mục `total` là gốc của module khác; package bên dưới ranh giới ấy không còn thuộc module cha. Đa số chương trình nhỏ chỉ cần một module ở gốc repository; tạo thêm module khi thật sự cần quản lý hoặc phát hành một phần độc lập.

## Build thành công nói được gì?

Có thể thử hai thay đổi nhỏ để thấy ranh giới của compiler.

Nếu viết `fmt.Println(unknownValue)` nhưng không khai báo `unknownValue`, compiler báo lỗi khi build: tên đó không tồn tại trong phạm vi đang dùng. Chương trình chưa bắt đầu chạy.

Ngược lại, chương trình hoàn chỉnh dưới đây có thể vượt qua build nhưng chỉ biết index có hợp lệ hay không khi chạy:

```go
package main

import "fmt"

func main() {
    values := []int{10, 20, 30}
    fmt.Println(values[3])
}
```

Slice có ba phần tử với index 0, 1 và 2. Code có thể vượt qua kiểm tra kiểu, nhưng khi truy cập index 3, runtime phát hiện index nằm ngoài độ dài và chương trình panic. Nếu đổi thành `values[2]`, chương trình in `30`. Cùng một kiểu dữ liệu, chỉ đổi index đã làm kết quả khác; compiler không thể kết luận index lấy từ dữ liệu lúc chạy luôn nằm trong giới hạn.

Không phải lỗi nào khi chạy cũng là panic. Đọc file có thể thất bại vì file không tồn tại hoặc tiến trình không có quyền truy cập. Hàm `os.ReadFile` trả dữ liệu cùng một giá trị `error`; caller phải kiểm tra lỗi trước khi dùng dữ liệu:

```go
data, err := os.ReadFile("config.json")
if err != nil {
    return fmt.Errorf("read config: %w", err)
}
// Chỉ xử lý data sau khi đã xác nhận không có lỗi.
_ = data
```

Đây là đoạn trích đặt trong hàm trả về `error` và cần import `os` cùng `fmt`. `os.ReadFile` trả dữ liệu và lỗi; `fmt.Errorf` với `%w` thêm ngữ cảnh mà vẫn giữ lỗi gốc trong chuỗi lỗi để caller tiếp tục kiểm tra. Bản thân việc hàm trả về lỗi không làm chương trình panic; caller nhận lỗi và quyết định trả tiếp, xử lý, hoặc dừng có chủ đích. [Bài hàm](/vi/notes/go/functions/) giải thích nhiều giá trị trả về; [bài xử lý lỗi](/vi/notes/go/errors/) đi sâu vào cách phân loại và truyền lỗi.

Vì vậy, `go build` thành công có nghĩa là code vượt qua các bước biên dịch và liên kết áp dụng cho package đó. Nó không chứng minh tổng chi tiêu đúng đơn vị, file cấu hình tồn tại, API phản hồi đúng hay goroutine nào cũng kết thúc. Build là bằng chứng hữu ích về một lớp lỗi, không phải giấy chứng nhận toàn bộ hành vi.

## Runtime hỗ trợ chương trình đang chạy

Từ “runtime” có thể chỉ phần hỗ trợ chương trình trong lúc chạy; ở đây nó không có nghĩa là một máy ảo như JVM. Với bộ công cụ Go chuẩn, executable mang theo runtime hỗ trợ những khả năng như quản lý goroutine, stack và garbage collection. Chương trình vẫn chạy trực tiếp trên hệ điều hành; runtime không thay hệ điều hành bằng một máy ảo riêng.

Điều đó cũng không có nghĩa mọi executable Go đều độc lập tuyệt đối với môi trường. Việc dùng cgo hoặc một số tùy chọn build có thể cần thư viện hệ thống. Nếu cần phân phối chương trình qua nhiều môi trường, phải kiểm tra nền tảng đích và cấu hình build thay vì kết luận chỉ từ việc chương trình được viết bằng Go.

## Dùng công cụ để trả lời câu hỏi phù hợp

| Lệnh | Câu hỏi mà lệnh giúp trả lời |
| --- | --- |
| `go fmt ./...` | Code đã được định dạng theo quy tắc chuẩn chưa? |
| `go build ./...` | Các package được chọn có biên dịch được không? |
| `go run .` | Package ứng dụng hiện tại chạy với đầu vào này ra sao? |
| `go test ./...` | Các hành vi mà test mô tả có đang đúng không? |
| `go vet ./...` | Có mẫu code đáng ngờ mà phân tích tĩnh nhận ra được không? |
| `go mod tidy` | Các yêu cầu module và checksum có khớp với dependency đang dùng không? |

`./...` chọn các package phù hợp bên dưới thư mục hiện tại. Định dạng làm code nhất quán; build kiểm tra một phần tính hợp lệ tĩnh; chạy chương trình cho thấy một đường đi cụ thể; test kiểm tra những trường hợp được mô tả; `vet` tìm thêm một số mẫu đáng chú ý. Không lệnh đơn lẻ nào chứng minh chương trình đúng với mọi dữ liệu và mọi môi trường.

## Dùng REPL để học nhanh, rồi chuyển sang môi trường local

**REPL** là vòng lặp đọc một đoạn code, phân tích rồi biên dịch hoặc thông dịch tùy ngôn ngữ, thực thi, in kết quả và chờ ta nhập tiếp. Vì phản hồi thường đến nhanh, REPL hợp để thử cú pháp, một hàm nhỏ hoặc một tính năng ngôn ngữ mới. Online REPL đưa vòng lặp đó lên trình duyệt nên có thể bắt đầu với trình duyệt và kết nối Internet mà chưa cần cài toolchain; nó rất hữu ích cho ví dụ ngắn và việc chia sẻ một đoạn code có thể chạy lại.

REPL không đồng nghĩa với một môi trường phát triển đầy đủ. Khi code lớn lên, dịch vụ online có thể khó sắp xếp thư mục, đặt tên file, import package bên ngoài hoặc chạy test theo cách dự án thật đang dùng. Một số dịch vụ giới hạn dung lượng lưu trữ hay lượng code. Code gửi lên được lưu trên máy chủ của dịch vụ; bản miễn phí có thể yêu cầu project công khai. Không nhập secret, dữ liệu khách hàng hoặc code độc quyền vào một môi trường khi chưa hiểu rõ quyền riêng tư và quyền truy cập. Trình duyệt cũng có thể lỗi trước khi thay đổi được lưu. Hãy giữ bản nguồn trong repository có version control và backup phù hợp.

Phụ lục A của *Learning Test-Driven Development* minh họa các công cụ theo bối cảnh giữa năm 2021. Repl.it khi đó có gói miễn phí để thử nhiều ngôn ngữ; ví dụ Go giữ file dựng sẵn `main.go`, đặt test theo hậu tố `_test.go` rồi chạy `go test -v <name_of_test_file>.go` từ shell thay vì nút Run. Ví dụ JavaScript và Python lần lượt chạy `node <name_of_test_file>.js` và `python <name_of_test_file>.py`. LeetCode Playground phù hợp với bài tập, cuộc thi và thảo luận; sách ghi nhận gói miễn phí khi đó giới hạn ở 10 playground, còn gói trả phí có thêm debug và autocomplete. CoderPad nhấn vào pair/mob programming và phỏng vấn. Sách mô tả LeetCode và CoderPad là khó dùng package Go bên ngoài thư viện chuẩn; thao tác test Go hoặc Python cũng không thuận tiện như trong project local. Go Playground được sách dùng để chia sẻ permalink, chia nhiều file, viết unit test và import package từ repository công khai. Các hình minh họa cho thấy output test Go/Python và cố ý làm fail test JavaScript ở một số giao diện để người học nhận ra lỗi được trình bày thế nào. Các tính năng, giới hạn, quota, gói trả phí và cách thao tác của từng dịch vụ thay đổi theo thời gian; những nhận xét và lệnh trong sách là ảnh chụp lịch sử, không phải hướng dẫn vận hành hiện hành. Phụ lục cũng dẫn tới danh sách REPL do Joël Franusic duy trì và khuyến khích người đọc chia sẻ công cụ mình đã thử; đó là danh mục để tự khám phá, không phải xác nhận tác giả đã kiểm tra từng dịch vụ. Tác giả nói appendix chỉ phác thảo cách thiết lập vì hướng dẫn cài đặt chi tiết cho tool thay đổi quá nhanh; ông khuyên dùng cách mới hơn nếu có.

Có thể bắt đầu một ví dụ nhỏ trên online REPL, nhưng không nên viết toàn bộ dự án lớn ở đó. Khi cần nhiều file, package bên ngoài, test lặp lại, quyền riêng tư hoặc lưu trữ đáng tin cậy, hãy chuyển code vào repository và môi trường local. IDE không thay thế runtime: mỗi ngôn ngữ vẫn cần runtime hoặc toolchain tương ứng được cài đặt và IDE phải được cấu hình để gọi chúng. Sách khuyên chọn một IDE rồi làm quen kỹ, bao gồm phím tắt, thay vì biết sơ qua nhiều IDE. Danh sách sản phẩm trong phụ lục cũng là bối cảnh giữa năm 2021: tác giả chọn VS Code vì hỗ trợ nhiều ngôn ngữ, hệ extension cộng đồng, khả năng chạy trên Windows/macOS/Unix và giấy phép MIT; ông còn dẫn khảo sát về độ phổ biến của nó. Phụ lục nói IntelliJ IDEA Ultimate hỗ trợ Go, JavaScript và Python; Community Edition hỗ trợ một số ngôn ngữ nhưng chưa hỗ trợ Go/JavaScript sẵn; PyCharm Community hướng tới Python; lúc đó GoLand là sản phẩm thương mại. Phụ lục còn nhắc Eclipse, IDE mã nguồn mở chạy trên JDK, cùng các plugin được sách liệt kê khi đó: GoClipse cho Go, Enide cho JavaScript và PyDev cho Python. Những nhận xét về giấy phép, lựa chọn edition, hỗ trợ ngôn ngữ và mức phổ biến đều gắn với thời điểm xuất bản; hãy xem tài liệu chính thức hiện tại trước khi chọn, đừng xem phần so sánh trong sách như lời khuyên mới nhất.

## Tự kiểm tra

**1.** Ta thêm thư mục `report/` có file `report.go` vào project nhưng không thêm `go.mod`. Đây là package hay module mới?

**2.** `go build .` thành công nhưng chương trình panic khi truy cập `values[3]`. Hai kết quả này có mâu thuẫn nhau không?

**Giải thích:** Nếu `report.go` khai báo package hợp lệ, thư mục `report/` tạo một package con. Nó vẫn thuộc module gần nhất có `go.mod`, ở đây là module gốc. Muốn bắt đầu module riêng phải tạo `go.mod` tại `report/`; làm vậy cũng tạo ranh giới với module cha. Build thành công và panic không mâu thuẫn: compiler có thể xác nhận kiểu của `values`, còn index 3 chỉ được kiểm tra khi thực thi với slice có độ dài 3.

## Đọc tiếp

Tiếp theo là [biến và kiểu](/vi/notes/go/variables/), rồi đến luồng điều khiển và hàm. Sau khi biết cách giá trị đi qua chương trình, ta sẽ học pointer, slice, map, struct, method và interface. Goroutine, channel, context và quản lý bộ nhớ sẽ đến khi đã có đủ nền để theo dõi trạng thái và vòng đời của chúng.

## Tài liệu đối chiếu

- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, chương 1, tr. 1–6 của sách (PDF 21–26).
- Robert C. Martin, *Clean Code: A Handbook of Agile Software Craftsmanship* (2008), nhận xét về thời gian đọc và viết code như được chương 1 trích dẫn (PDF p.25).
- J. S. Moser, H. S. Schroder và cộng sự, “Mind Your Errors: Evidence for a Neural Mechanism Linking Growth Mindset to Adaptive Posterior Adjustments,” *Psychological Science* 22(12), 1484–1489 (2011), và Janet Metcalfe, “Learning from Errors,” *Annual Review of Psychology* 68, 465–489 (2017), theo chú thích chương 1 (PDF p.24).
- Synopsys, báo cáo năm 2020 về chi phí của chất lượng phần mềm kém tại Hoa Kỳ, như được chương 1 dẫn (PDF p.24); con số trong note chỉ phản ánh ước tính lịch sử ấy.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, Preface và About this Book, PDF pp.14–16: nguồn ví dụ, đối tượng đọc, phạm vi ngôn ngữ/thư viện chuẩn và nguyên tắc trình bày giải pháp theo ngữ cảnh.
- Saleem Siddiqui, *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, Appendix A “Development Environment Setup,” PDF pp.249–256: vòng REPL, giới hạn khi dùng dịch vụ online, ví dụ công cụ theo thời điểm giữa năm 2021 và lý do chuyển sang môi trường local khi dự án cần thêm khả năng.
- Saleem Siddiqui, *Learning Test-Driven Development*, Appendix A, PDF pp.257–258, về cài toolchain riêng với IDE; Appendix B, mục Go, PDF pp.259–260, về các ưu tiên thiết kế và lát cắt Go 1.17.
- [Go 1.18 Release Notes](https://go.dev/doc/go1.18) — bản phát hành bổ sung type parameters (generics), giúp phân biệt nhận xét lịch sử trong Appendix B với Go hiện đại.
- [Go Language Specification](https://go.dev/ref/spec) — package, khởi tạo chương trình và điểm bắt đầu `main`.
- [Go Modules Reference](https://go.dev/ref/mod) — module, package path và ranh giới module.
- [Organizing a Go module](https://go.dev/doc/modules/layout) — cách đặt package và chương trình trong module.
- [Go FAQ: Does Go have a runtime?](https://go.dev/doc/faq#Does_Go_have_a_runtime) — runtime của Go và vì sao nó không phải máy ảo.
- [Compile and install the application](https://go.dev/doc/tutorial/compile-install) — khác nhau giữa `go run`, `go build` và `go install`.
- [os.ReadFile](https://pkg.go.dev/os#ReadFile) và [fmt.Errorf](https://pkg.go.dev/fmt#Errorf) — kết quả đọc file và cách bọc lỗi bằng `%w`.
- Tengfei Tu, Xiaoyu Liu, Linhai Song và Yiying Zhang, [Understanding Real-World Concurrency Bugs in Go](https://doi.org/10.1145/3297858.3304069), ASPLOS 2019 — nghiên cứu được chương mở đầu dẫn làm ví dụ về lỗi đồng thời.

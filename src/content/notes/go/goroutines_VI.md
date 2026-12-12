---
title: "Goroutine: chạy đồng thời, scheduler và quản lý vòng đời"
category: "Go"
tags: ["golang", "concurrency", "goroutines", "fundamentals"]
description: "Goroutine là một luồng thực thi do Go runtime quản lý. Từ khóa go giúp bắt đầu công việc đồng thời, nhưng phần quan trọng hơn là biết ai chờ kết quả, ai yêu cầu dừng và công việc dọn dẹp lúc nào."
updated: 2026-11-28
translationKey: "go/goroutines"
---

Một hàm có thể mất nhiều thời gian mà không cần caller luôn chờ bên cạnh. Thêm `go` trước lời gọi giúp hàm chạy đồng thời, cho caller tiếp tục. Nhưng ngay lúc ấy xuất hiện một câu hỏi mới: khi caller trả về, ai biết công việc đã xong chưa?

Bài này đi từ một chương trình nhỏ tới scheduler và cách chẩn đoán vòng đời trong service. Bạn cần biết hàm và khái niệm dữ liệu dùng chung. Các ví dụ là đoạn trích độc lập; đặt câu lệnh trong `main` và import package tương ứng. Thứ tự lập lịch bên dưới là khả năng có thể xảy ra hoặc chi tiết triển khai, không phải lời hứa về thứ tự output.

## Khởi chạy công việc rồi chờ nó hoàn tất

```go
func hello(name string) { fmt.Println("Hello,", name) }

func main() {
    var wg sync.WaitGroup
    wg.Add(1)
    go func() {
        defer wg.Done()
        hello("An")
    }()
    fmt.Println("main continues")
    wg.Wait()
}
```

Thêm `package main` và import `fmt`, `sync` để có chương trình hoàn chỉnh. `go` khởi chạy một **goroutine**, tức luồng thực thi do Go runtime quản lý. Caller tiếp tục mà không chờ `hello` trả về. Dòng nào trong hai dòng in ra cũng có thể xuất hiện trước; code chỉ bảo đảm worker hoàn thành trước khi `main` trả về, không áp đặt thứ tự giữa hai lệnh in.

`WaitGroup` đếm công việc chưa xong. `Add(1)` ghi nhận task trước khi chạy, `Done` giảm đếm lúc worker thoát, còn `Wait` chờ đếm về 0. Nếu Add bên trong worker, Wait có thể nhìn thấy 0 trước khi worker kịp đăng ký. Mỗi task phải có đúng một Done, và không copy WaitGroup sau lần sử dụng đầu.

Khi `main` trả về, chương trình kết thúc mà không tự join goroutine khác. `time.Sleep` chỉ đợi thời gian trôi qua: máy chậm hoặc dependency bị chặn có thể khiến task chạy lâu hơn. Cơ chế báo hoàn tất mới diễn đạt đúng điều kiện cần chờ.

Go 1.25 thêm `WaitGroup.Go` để khởi chạy task có theo dõi; hàm truyền vào không được panic. Dạng Add/Done vẫn phù hợp khi hỗ trợ toolchain cũ. Cả hai cách đều không truyền error, không yêu cầu hủy và không bảo vệ object dùng chung khỏi sửa đồng thời.

Khi thiết kế API, hãy để hàm chạy đồng bộ và trả kết quả/error trước, rồi để caller thêm `go` nếu cần chồng lấp công việc. Cách này giữ việc tạo, chờ và báo lỗi ở nơi biết rõ vòng đời. Một API tự sinh goroutine bên trong có thể hợp lý, nhưng phải chỉ rõ ai nhận kết quả, ai yêu cầu dừng và làm sao biết việc đã kết thúc.

## Công việc chồng lấp chưa chắc chạy cùng lúc

Concurrency tổ chức nhiều công việc có tiến trình chồng lấp. Parallelism nghĩa là chúng thực sự thực thi cùng lúc trên nhiều tài nguyên xử lý. Một logical CPU vẫn có concurrency nhờ chuyển giữa các task, nhất là khi có task chờ I/O. Công việc CPU muốn chạy song song cần năng lực xử lý sẵn có.

Quán cà phê trong ví dụ của sách giúp thấy sự khác nhau. Ban đầu một nhân viên nhận đơn rồi chuẩn bị cà phê bằng một máy. Có thể nhân đôi cả quán để hai luồng khách được phục vụ cùng lúc; cũng có thể đổi cấu trúc thành một người nhận đơn, một người xay hạt và một hàng chờ chuyển đơn sang bước sau. Cách thứ hai tổ chức các vai trò và quan hệ phụ thuộc; nếu máy xay thành nút thắt, thêm người xay hoặc máy ở đúng công đoạn mới tăng khả năng xử lý bước đó.

| Cách tổ chức | Điều thay đổi | Bài học |
| --- | --- | --- |
| Một người nhận đơn và chuẩn bị cà phê | Một luồng công việc đi qua các bước | Có cấu trúc đơn giản nhưng mọi việc chờ cùng một người và một máy. |
| Tách người nhận đơn khỏi người xay hạt, thêm hàng chờ đơn | Công việc được chia thành vai trò có thể phối hợp | Đây là concurrency: tổ chức nhiều phần việc và quan hệ giữa chúng. |
| Thêm người hoặc máy vào công đoạn đang nghẽn | Nhiều đơn có thể đi qua cùng công đoạn đồng thời | Đây là nơi có thể khai thác parallelism nếu phần việc đủ độc lập và tài nguyên thật sự sẵn có. |

Đây là mô hình để suy nghĩ, không phải định nghĩa vật lý chính xác: parallelism trong máy tính là nhiều công việc thực sự chạy đồng thời, không nhất thiết phải là hai bản sao giống hệt nhau. Ý chính vẫn là concurrency mô tả cấu trúc; parallelism mô tả cách công việc được thực thi. Hàng chờ trong quán cũng không bắt buộc phải là Go channel.

Thời gian chạy cũng có thể bị giới hạn bởi bộ nhớ. Khi nút thắt nằm ở dung lượng, băng thông hoặc độ trễ truy cập bộ nhớ, thêm worker có thể tăng lượng dữ liệu và áp lực lên GC mà không làm phần việc hữu ích nhanh hơn. Chương trong sách chủ yếu so sánh CPU-bound với I/O-bound; cần nhận ra memory-bound để không mặc định hai loại đó bao phủ mọi workload.

Cần phân biệt logical CPU với core vật lý: SMT, chẳng hạn Intel Hyper-Threading, cho phép nhiều hardware thread chia sẻ tài nguyên thực thi của một core. Vì thế số logical CPU không đồng nghĩa số core độc lập hay mức tăng tốc tương ứng. [Intel giải thích quan hệ giữa core và logical processor](https://www.intel.com/content/www/us/en/developer/articles/guide/hyper-thread-tuning-guide-for-video-ai-workload.html).

Thêm goroutine không tăng khả năng phục vụ của database và không loại bỏ mutex đang bị tranh chấp. Khi dependency đã bão hòa, việc mới có thể chỉ xếp hàng, giữ thêm stack, buffer và connection. Worker pool hữu hạn hoặc semaphore đặt giới hạn chủ động cho việc đang chạy. Giới hạn phù hợp phụ thuộc CPU, năng lực dependency và thời gian chờ chấp nhận được.

### Chọn số worker bằng cách nhìn vào nơi công việc đang chờ

Xét bốn job độc lập A, B, C, D. Để nhìn rõ cơ chế, ta dùng mô hình lý tưởng: mỗi job CPU cần đúng một đơn vị thời gian xử lý; mỗi request mạng chờ dịch vụ đúng một giây; chưa tính overhead, biến động thời gian và hàng đợi. Đây là phép tính để dự đoán, không phải benchmark.

| Loại việc và giả định | Giới hạn 2 worker | Giới hạn 4 worker | Điều gì quyết định kết quả? |
| --- | --- | --- | --- |
| CPU-bound, `GOMAXPROCS=2` | A và B chạy trong lượt đầu; C và D chạy trong lượt sau. Tổng cộng hai đơn vị CPU. | Cả bốn job có thể runnable, nhưng chỉ hai job thực thi đồng thời; vẫn cần hai lượt trong mô hình lý tưởng. | Thêm worker không tạo thêm P hay CPU. Nếu có bốn năng lực xử lý hữu dụng, giới hạn thực thi mới đổi; overhead và tranh chấp vẫn có thể làm kết quả khác. |
| I/O-bound, dịch vụ nhận tối đa bốn request cùng lúc | A và B chờ dịch vụ từ giây 0 đến khoảng giây 1; sau đó C và D chờ tới khoảng giây 2. | A–D cùng chờ từ giây 0 và có thể hoàn tất gần giây 1. | Lúc G chờ I/O mạng qua poller, nó thường nhường quyền thực thi để Go chạy G khác. Dịch vụ bên kia cũng phải đủ sức xử lý bốn request. |

Với CPU-bound, sách xem số worker gần số P/giới hạn `GOMAXPROCS` là điểm xuất phát, không phải công thức đúng cho mọi chương trình. `runtime.GOMAXPROCS(0)` cho biết giới hạn số luồng Go có thể thực thi đồng thời; `runtime.NumCPU()` cho biết số logical CPU process nhìn thấy lúc khởi chạy. Hai giá trị có thể khác, nhất là khi process chạy trong container hoặc CPU allocation thay đổi sau lúc khởi động. Runtime không cấm tạo nhiều worker hơn `GOMAXPROCS`; worker dư có thể hữu ích khi chúng thường chờ I/O, nhưng CPU-bound thuần thường không nhanh hơn chỉ nhờ tăng số goroutine. Đọc cấu hình runtime hiện tại rồi đo workload thay vì suy số worker từ số CPU của máy host. [Tài liệu `GOMAXPROCS`](https://pkg.go.dev/runtime#GOMAXPROCS) và [`NumCPU`](https://pkg.go.dev/runtime#NumCPU) nêu rõ hai đại lượng này khác nhau.

Thay một điều kiện: nếu dịch vụ chỉ xử lý hai request cùng lúc, giới hạn bốn worker không làm dịch vụ hoàn thành nhanh hơn. Hai request còn lại đợi ở hàng đợi phía dưới; ứng dụng vẫn giữ thêm công việc đang chờ, có thể làm latency và lượng tài nguyên bị giữ tăng. Pool chỉ giúp khi giới hạn của ứng dụng khớp với năng lực và chính sách chờ của dependency.

Đây là một pool nhỏ với hai worker và một bộ đếm kết quả dùng chung:

```go
package main

import (
    "errors"
    "fmt"
    "sync"
    "sync/atomic"
)

func sumTasks(tasks [][]byte, workers int, task func([]byte) int64) (int64, error) {
    if workers <= 0 {
        return 0, errors.New("workers must be positive")
    }

    jobs := make(chan []byte, workers)
    var total atomic.Int64
    var wg sync.WaitGroup

    for i := 0; i < workers; i++ {
        wg.Add(1)
        go func() {
            defer wg.Done()
            for job := range jobs {
                total.Add(task(job))
            }
        }()
    }

    for _, job := range tasks {
        jobs <- job
    }
    close(jobs)
    wg.Wait()
    return total.Load(), nil
}

func main() {
    tasks := [][]byte{[]byte("A"), []byte("B"), []byte("C"), []byte("D")}
    total, err := sumTasks(tasks, 2, func(job []byte) int64 {
        return int64(len(job))
    })
    if err != nil {
        panic(err)
    }
    fmt.Println(total) // 4
}
```

Pool tạo hai goroutine dùng lại để nhận việc; vì vậy nhiều nhất hai lời gọi `task` chạy cùng lúc. Channel giữ tối đa hai job đang chờ, còn `close` báo rằng producer đã gửi xong. `Wait` đợi worker thoát trước khi đọc tổng. Hai worker cùng cập nhật `total`, nên phép cộng phải atomic; giới hạn worker và an toàn của bộ đếm giải quyết hai vấn đề khác nhau. Callback `task` cũng phải an toàn khi được gọi đồng thời; caller không được sửa các byte mà worker đang đọc. Nếu callback gọi dịch vụ chỉ chịu được hai request, tăng pool lên bốn không giúp dịch vụ xử lý nhanh hơn. Ví dụ này chỉ minh họa giới hạn đồng thời; hủy công việc và truyền lỗi từ worker cần thêm giao thức, sẽ được học ở các bài Context và worker pool.

### Đọc stream tuần tự, xử lý các chunk song song

Phần tiếp theo của sách lấy dữ liệu từ `io.Reader`: goroutine cha đọc từng chunk, gửi chunk vào channel có giới hạn, còn một số worker cố định xử lý độc lập rồi cộng kết quả vào bộ đếm atomic. Ví dụ chọn `n = 10` worker, buffer channel cũng có sức chứa `n`; mỗi worker nhận việc bằng `range`, chạy `task` rồi cộng kết quả `int64`. Producer cấp buffer 1.024 byte mới cho mỗi lần đọc, gửi chunk, sau đó `close` channel và `Wait` cho cả mười worker trước khi trả tổng.

```text
io.Reader → producer đọc chunk → bounded jobs channel → N workers → atomic total
                                      close jobs → Wait → trả kết quả
```

Producer giữ quyền đọc stream; các worker nhận từng chunk riêng. Cách chia này giữ thao tác đọc ở một nơi, giới hạn số chunk đang chờ và cho phép phần xử lý chồng lấp. Nếu kết quả cần giữ đúng thứ tự đầu vào, mỗi chunk còn cần số thứ tự và bước ghép kết quả; phép cộng trong ví dụ không phụ thuộc thứ tự hoàn thành.

Vòng đọc trong sách là sơ đồ để giải thích pool, chưa phải cách đọc tổng quát. `io.Reader.Read` có thể trả ít byte hơn độ dài buffer mà không báo EOF, và cũng có thể trả `n > 0` cùng một lỗi. Chỉ xử lý phần `buf[:n]` rồi mới xử lý `err`; không giả định một lần `Read` lấp đầy 1.024 byte. Mỗi buffer đã gửi cho worker phải còn nguyên trong lúc worker dùng nó. Sách cấp buffer mới cho từng lần đọc; nếu tái sử dụng buffer trong chương trình thật, cần chuyển quyền sở hữu lại sau khi xử lý xong hoặc sao chép dữ liệu. [Hợp đồng của `io.Reader`](https://pkg.go.dev/io#Reader) mô tả các trường hợp này.

Trong chương trình thật, thời gian CPU, I/O và mức tải đều biến động. Hãy so sánh throughput, latency ở các phân vị, độ sâu hàng đợi, CPU và mức bão hòa của dependency khi thay giới hạn worker. Ngưỡng có ích cho một máy, runtime và workload không tự chuyển sang môi trường khác. Ví dụ merge sort song song trong sách minh họa vì sao phải đo ngưỡng chia việc; con số benchmark của sách không phải hằng số của Go.

### Merge sort cho thấy phần việc nào độc lập

Merge sort bắt đầu bằng cách chia dãy thành các nửa, tiếp tục chia đến khi mỗi phần chỉ còn một phần tử, rồi ghép các phần đã sắp xếp. Hình trong sách dùng dãy `[6, 5, 12, 10, 9, 1]`:

```text
[6, 5, 12, 10, 9, 1]
      /                 \
 [6, 5, 12]            [10, 9, 1]
       ...                  ...
 [5, 6, 12]            [1, 9, 10]
      \                 /
       [1, 5, 6, 9, 10, 12]
```

Hai nửa có thể được sắp xếp độc lập; bước ghép cần chờ cả hai nửa đã sắp xếp. Chạy hai nhánh bằng goroutine chỉ đổi lịch thực thi, không bỏ đi sự phụ thuộc ở bước ghép. Với đoạn nhỏ, tạo task, lập lịch và chờ có thể tốn hơn phần sắp xếp. Cấu trúc thuật toán cho thấy cơ hội chạy chồng lấp; đo trên workload thật mới biết nó có nhanh hơn hay không.

Phiên bản song song trong sách chạy mỗi nửa bằng một goroutine, chờ cả hai xong bằng `sync.WaitGroup`, rồi mới ghép. Nếu tiếp tục tách đến từng phần tử, số goroutine sinh ra tăng theo kích thước dữ liệu trong khi các nhánh nhỏ gần như không còn việc để làm. Tác giả thêm ngưỡng: khi một đoạn có không quá 2.048 phần tử thì dùng phiên bản tuần tự; chỉ chia tiếp đoạn lớn hơn. Số 2.048 là kết quả đo trên workload của ví dụ, không phải ngưỡng chuẩn cho mọi máy.

Trong benchmark mà sách báo cáo với 10.000 phần tử trên máy bốn lõi, bản song song không có ngưỡng chậm hơn bản tuần tự; bản có ngưỡng 2.048 nhanh hơn 40% trong phép đo đó. Bài học quan trọng là so sánh các biến thể bằng benchmark trên workload gần với môi trường chạy thật. Tạo goroutine, lập lịch, đồng bộ và ghép kết quả đều có chi phí; khi phần việc mỗi goroutine quá nhỏ, những chi phí ấy lấn át phần tính toán. Không lấy thời gian của benchmark trong sách làm dự đoán cho máy hoặc runtime hiện tại.

| Biến thể trong sách | Cách chia việc | Kết quả được báo cáo |
| --- | --- | --- |
| Tuần tự | Sắp xếp cả dãy theo thứ tự đệ quy thông thường | `2.278.993.555 ns/op`, mốc so sánh của ví dụ. |
| Song song V1 | Tạo goroutine cho từng nửa ở mọi mức chia | `17.525.998.709 ns/op`, chậm hơn bản tuần tự trong benchmark được báo cáo. |
| Song song V2 | Dùng bản tuần tự khi đoạn có tối đa 2.048 phần tử | `1.313.010.260 ns/op`, nhanh hơn bản tuần tự hơn 40% trong cùng benchmark. |

Các con số trên được giữ theo kết quả in trong sách; đó là kết quả của workload cụ thể, không phải phép đo có thể so trực tiếp với máy hiện tại. Ngưỡng có ý nghĩa vì nó giảm số task nhỏ chứ không đổi tính đúng của phép sắp xếp. Mỗi lần ghép vẫn phải đợi hai nửa hoàn tất; `WaitGroup` chỉ giúp chờ hai nhánh, không bảo vệ dữ liệu dùng chung tùy ý. Ở ví dụ này, mỗi nhánh thao tác trên một nửa slice riêng, nên chúng không ghi đè cùng phần tử; bước ghép chạy sau khi cả hai nhánh đã xong.

### Không có data race vẫn có thể tranh chấp cache

Hai goroutine có thể cập nhật hai biến khác nhau mà không có data race, nhưng hai biến vẫn nằm cạnh nhau trong cùng cache line. Khi hai CPU liên tục ghi các phần khác nhau của line đó, giao thức coherence có thể phải chuyển quyền sở hữu line qua lại giữa các cache. Hiện tượng **false sharing** làm giảm thông lượng dù chương trình không có xung đột ở mức biến.

Ví dụ, bộ đếm `left` và `right` không được dùng chung về mặt logic, nhưng nếu nằm sát nhau trong cấu trúc thì hai worker cập nhật chúng có thể làm cache line luân phiên đổi chủ. Giữ bộ đếm riêng theo worker rồi gộp sau khi các worker kết thúc có thể giảm việc ghi chung. Đệm hoặc căn chỉnh dữ liệu phụ thuộc kiến trúc; chỉ cân nhắc sau khi profile/benchmark cho thấy đây là nút thắt. “Không có race” không đồng nghĩa “không có chi phí đồng bộ ở phần cứng”. Bài [data race và race condition](/vi/notes/fundamentals/concurrency_race/) giải thích ranh giới về tính đúng; bài [profiling và cache locality](/vi/notes/go/profiling-cpu-memory-contention-and-traces/) phân tích sâu cache-line invalidation, dấu hiệu đo và giới hạn của padding.

Một ví dụ nhỏ giúp theo dõi rõ các lần ghi dùng chung:

```go
func squares(input []int) []int {
    output := make([]int, len(input))
    var wg sync.WaitGroup
    for i, value := range input {
        wg.Add(1)
        go func(index, n int) {
            defer wg.Done()
            output[index] = n * n
        }(i, value)
    }
    wg.Wait()
    return output
}

fmt.Println(squares([]int{3, 1, 2})) // [9 1 4]
```

Mỗi task nhận index và số riêng rồi ghi một phần tử khác nhau. Không task nào append hoặc thay `output`. Wait bảo đảm mọi lần ghi xong trước khi caller đọc kết quả. Task có thể hoàn thành theo thứ tự bất kỳ, còn kết quả vẫn theo index đầu vào. Caller cũng không được sửa input đồng thời khi `squares` đang đọc.

Ví dụ này giải thích vòng đời và quyền ghi dữ liệu, chưa phải cách hiệu quả để bình phương số. Phép nhân nhỏ có thể rẻ hơn overhead goroutine; đầu vào rất lớn lại tạo quá nhiều công việc. Giả định bình phương các số nằm trong miền `int`; tràn số là vấn đề riêng.

## Goroutine không ánh xạ một–một với OS thread

| Đơn vị | Quan hệ bộ nhớ | Ai lập lịch? | Hệ quả về tài nguyên |
| --- | --- | --- | --- |
| Process | Thường cách ly với process khác | OS | Có tài nguyên riêng; giao tiếp thường cần IPC |
| OS thread | Chia sẻ address space trong process | OS | Có stack riêng; chi phí chuyển tùy OS |
| Goroutine | Chia sẻ bộ nhớ process với goroutine khác | Go runtime trên OS threads | Stack nhỏ có thể điều chỉnh; không cần một thread riêng |

Stack riêng không làm heap object thành dữ liệu riêng. Hai goroutine vẫn có thể cùng giữ một map hoặc user object rồi race trên đó.

Con số stack 2 KiB thường được nhắc đến là minimum trong runtime, không phải bảo đảm mỗi goroutine luôn chiếm đúng từng ấy. Kích thước ban đầu có thể được điều chỉnh; stack có thể tăng hoặc giảm. Khi tăng, runtime có thể cấp vùng mới và copy stack. Chuyển goroutine thông thường lưu/khôi phục trạng thái như SP, PC; không cần copy toàn stack ở mỗi lần chuyển.

Không có chi phí chuyển cố định theo nano giây hay một số lượng goroutine luôn an toàn. Hàng trăm nghìn goroutine có thể hợp lý với workload phù hợp, nhưng stack, object giữ lại, socket, GC và CPU giới hạn số hữu ích. OS vẫn lập lịch các thread nằm dưới scheduler Go.

## G, M và P chia trách nhiệm thế nào?

```text
G: goroutine state + stack
             executes on
M: OS thread + P: resources/right to execute ordinary Go code
                 ├─ local runnable queue
                 ├─ runnext
                 └─ allocation/runtime caches

shared global queue ↔ scheduler ↔ network poller
```

G giữ công việc và trạng thái thực thi. M là OS thread chạy instruction. P là tài nguyên lập lịch logic mà M cần để chạy Go code thông thường. P không phải core; mô hình này cũng không pin G hay M vào core cố định.

`GOMAXPROCS` điều khiển số P. Nó không giới hạn tổng goroutine hay tổng OS thread: syscall bị chặn hoặc cgo có thể cần nhiều M hơn P. Vì thế đặt bằng 2 không có nghĩa process chỉ có hai thread.

Khi đọc source, bạn thường gặp local queue 256 entry trên mỗi P và slot ưu tiên riêng `runnext`. Thread bootstrap gọi là M0, nhưng điều này không hứa `main` luôn chạy ở đó. Mỗi M có `g0` dùng system stack cho một số công việc runtime; g0 không phải goroutine nghiệp vụ tạo bằng `go`. Tên và kích thước ấy thuộc implementation runtime.

### Vì sao cấu hình CPU trong container quan trọng?

Từ Go 1.25, mặc định mới xét số logical CPU, CPU affinity và, trên Linux, quota CPU trung bình của cgroup. Hành vi này phụ thuộc phiên bản ngôn ngữ mà module chính khai báo: module dùng ngữ nghĩa Go 1.24 trở xuống giữ mặc định tương thích cũ, trừ khi cấu hình khác. CPU request của Kubernetes không phải CPU limit nên runtime không dùng request để tính giá trị này. Quota lẻ được làm tròn lên vì `GOMAXPROCS` là số nguyên; runtime thường không đặt nó thấp hơn 2 trừ khi số CPU/affinity khả dụng dưới 2. Giá trị mặc định có thể được cập nhật tối đa khoảng mỗi giây khi quota hoặc CPU khả dụng đổi, trừ lúc ứng dụng idle.

Đặt biến môi trường `GOMAXPROCS` hoặc gọi `runtime.GOMAXPROCS` thủ công sẽ tắt cập nhật tự động. Với module có `go` directive từ 1.24 trở xuống, runtime mặc định giữ tương thích cũ qua `GODEBUG=containermaxprocs=0` (không xét quota cgroup) và `GODEBUG=updatemaxprocs=0` (không tự cập nhật định kỳ). Module mới hơn dùng mặc định container-aware nếu không đặt các tùy chọn này. Vì thế “Go tự đọc container” không có nghĩa mọi ứng dụng Go đang chạy đều tự dùng quota hiện tại. Giá trị này giới hạn số Go code chạy đồng thời; nó không giới hạn số G, số request đang chờ, hay lượng CPU quota mà container được cấp.

Trước khi dùng số core của host để giải thích hiệu năng container, hãy xem phiên bản Go và cấu hình ứng dụng. `runtime.GOMAXPROCS(0)` đọc giá trị hiện tại mà không thay nó. Từ Go 1.25, `runtime.SetDefaultGOMAXPROCS()` khôi phục mặc định runtime chọn và việc cập nhật tự động.

## Theo dõi lúc công việc không còn runnable

G runnable có thể được M đang giữ P chọn để chạy. Khi phải chờ channel hoặc lock, G có thể **park**: G chờ còn M/P chạy việc khác. G đang park thường không tiêu CPU liên tục, nhưng stack và object reachable vẫn giữ bộ nhớ.

Blocking syscall khác ở chỗ OS có thể giữ chính M. Runtime có cơ chế nhả hoặc retake P để M khác chạy Go code. Khi syscall xong, G có thể lấy lại P hoặc thành runnable để chờ lượt. Không có một đường quay lại duy nhất áp dụng cho mọi tình huống.

Với I/O mạng được hỗ trợ, network poller chờ readiness qua cơ chế OS như epoll, kqueue hoặc IOCP. Nhờ đó G chờ có thể nhả tài nguyên thực thi. Không phải mọi file operation hay cgo đều đi đường này, nên khẳng định “I/O chỉ block goroutine” cần nêu điều kiện.

P thiếu việc có thể lấy runnable G từ P khác, thường lấy một phần queue để giảm tranh chấp. Global runnable queue giữ việc dùng chung; các lần kiểm tra fairness giúp tránh bỏ đói nó. Một số đường scheduler kiểm tra mỗi 61 scheduling ticks; tick không phải millisecond hay giới hạn thời gian chờ.

Batch từ global queue trong runtime lịch sử lấy xấp xỉ `len(global queue)/P + 1`, còn bị chặn bởi số G có sẵn, giới hạn caller yêu cầu và khoảng nửa local queue. Công thức kiểu `min(..., 128)` chỉ là cách nhìn rút gọn. Scheduler còn xét timer, network readiness, GC và trạng thái thread; không có thứ tự local → global → steal → poller cố định cho mọi lần tìm việc.

Go 1.14 đưa asynchronous preemption vào các nền tảng được hỗ trợ, bổ sung cho safe point hợp tác. Vì thế không nên mô tả Go hiện đại là scheduler hoàn toàn cooperative. Preemption cho việc khác cơ hội chạy; nó không tạo đồng bộ mà chương trình cần. `runtime.Gosched` cũng nhường lượt mà không thiết lập giao thức truy cập bộ nhớ chung.

## Mỗi goroutine cần chủ sở hữu và lối thoát

Giả sử worker đã có kết quả nhưng caller bỏ nhận. Send vô điều kiện có thể chờ mãi. Cho phép hủy send tạo thêm một lối thoát:

```go
func forward(ctx context.Context, out chan<- int, value int) error {
    select {
    case out <- value:
        return nil
    case <-ctx.Done():
        return ctx.Err()
    }
}
```

Hàm cần import `context`. Nếu send chưa thực hiện được và có cancellation, hàm trả error. Nếu cả hai case sẵn sàng thì case nào cũng có thể thắng; vị trí case không tạo ưu tiên cho cancellation. CPU loop trước send vẫn cần điểm kiểm tra hủy; I/O trước đó cần API hỗ trợ context hoặc deadline.

Cancellation là yêu cầu dừng có hợp tác. Nó không join worker. Chủ sở hữu cần WaitGroup hoặc completion channel khi phải biết việc dọn dẹp đã xong; bài [Context](/vi/notes/go/context/) có ví dụ hủy rồi join. Bài [Channels](/vi/notes/go/channels/) giải thích cách coordinator đóng output sau khi mọi sender hoàn tất.

### Nhiều vấn đề khác nhau thường cùng được gọi là leak

| Thứ bị giữ lại | Một nguyên nhân có thể có | Quyết định về vòng đời |
| --- | --- | --- |
| Goroutine | Send không có receiver, receive hết sender, thiếu báo hoàn tất | Điều kiện thoát và join |
| Tài nguyên context | Bỏ qua hàm cancel | Cancel ở các đường trả về phù hợp |
| Timer | Tạo liên tục hoặc giữ timer | Vòng đời và semantics theo phiên bản |
| Tài nguyên bên ngoài | Không đóng body/file/rows | Chủ sở hữu gọi `Close` |
| Heap object | Slice nhỏ giữ array lớn | Copy phần cần giữ hoặc bỏ alias |

Mutex không reentrant: lấy cùng lock hai lần có thể deadlock, cũng như vòng phụ thuộc khóa hoặc quên Unlock. I/O thiếu timeout hiệu lực có thể giữ công việc vô hạn. HTTP response body chưa đóng có thể cản connection reuse và giữ tài nguyên, nhưng không đồng nghĩa mỗi body leak đúng một goroutine. GC không thực hiện giao thức shutdown thay ứng dụng.

Lời khuyên về timer phải gắn phiên bản. Go 1.23 giới thiệu semantics mới cho module chính có `go` directive từ 1.23: timer/ticker không còn được tham chiếu có thể được GC thu hồi dù chưa gọi `Stop`, và timer channel là synchronous. Trong Go 1.23–1.26, `go` directive cùng `GODEBUG=asynctimerchan` có thể chọn semantics tương thích cũ. Từ Go 1.27, `time` luôn dùng timer channel synchronous và setting này đã bị gỡ, bất kể `go` directive. Lặp `time.After` vẫn có thể tạo allocation churn hoặc vô tình khởi động lại timeout mỗi vòng; điều đó khác với khẳng định mọi vòng lặp đều giữ timer tới khi nó fire.

### Recover panic tại ranh giới được chọn có chủ đích

Panic chưa recover ở bất kỳ goroutine nào có thể kết thúc process. Deferred recovery phải chạy trong cùng goroutine gây panic; recover ở caller không bắt panic của worker mới.

```go
go func() {
    defer func() {
        if value := recover(); value != nil {
            log.Printf("worker panic: %v\n%s", value, debug.Stack())
            // Báo lỗi qua cơ chế trả kết quả của ứng dụng.
        }
    }()
    doWork()
}()
```

Đoạn trích giả định đã có `doWork` và import `log`, `runtime/debug`. Nó minh họa vị trí recover có hiệu lực, chưa phải giao thức trả kết quả đầy đủ. Nếu service chủ ý recover ở một boundary, hãy ghi stack và báo thất bại; chỉ log không được khiến task lỗi trông như thành công. Không cần mặc định bọc mọi câu lệnh go bằng recover.

## Khảo sát vòng đời trước khi đổi cấu hình scheduler

Theo dõi `runtime.NumGoroutine` theo thời gian cùng số request đang hoạt động. Tăng khi tải tăng có thể bình thường; tăng sau khi tải đã hết cần thêm bằng chứng. Goroutine profile cho biết worker còn park ở đâu, còn pprof và execution trace giúp thấy contention, scheduler delay và CPU.

`GODEBUG=schedtrace=1000` in tóm tắt trạng thái scheduler khoảng mỗi 1.000 millisecond; `scheddetail=1` bổ sung trạng thái chi tiết. Đây là dữ liệu thô để điều tra, không phải cách tự sửa hiệu năng. Goroutine profile cho biết stack hiện tại của các goroutine; execution trace giúp lần theo lịch chạy, syscall, GC và các khoảng chờ. CPU profile trả lời code đang tiêu CPU ở đâu, còn block/mutex profile phù hợp khi nghi ngờ thời gian chờ đồng bộ. Những profiler này có thể gây overhead hoặc ảnh hưởng lẫn nhau; chỉ thu từng loại cần thiết. Không expose debug HTTP endpoint ra Internet công khai.

Go 1.27 bổ sung profile `goroutineleak` trong `runtime/pprof` và endpoint tương ứng của `net/http/pprof`. Runtime dò một nhóm goroutine đang kẹt trên primitive đồng thời tích hợp của Go: channel send/receive, `select` đang chặn, `Mutex`, `RWMutex`, `WaitGroup` và `Cond`. Profile không xem file/network I/O, syscall trực tiếp hay primitive tự viết là leak theo cơ chế này. Cách phát hiện dựa trên reachability nên có thể bỏ sót nếu một đối tượng đồng bộ còn được giữ qua biến global hoặc goroutine runnable; nó cũng chỉ báo sau khi leak đã xảy ra, không dự đoán leak trước. Phân tích này chạy cùng chu kỳ GC và có thể làm GC tốn thêm công, nhất là với chuỗi phụ thuộc goroutine dài. Hãy dùng profile như một nguồn bằng chứng bổ sung, rồi đối chiếu với chủ sở hữu và lối thoát dự kiến.

Race detector tìm truy cập bộ nhớ không đồng bộ trên đường đã chạy, không tìm hết lost update, deadlock hay lỗi vòng đời. Tool như `go.uber.org/goleak` hỗ trợ tìm goroutine còn dư trong test, nhưng phải tính đến background work hợp lệ. Đọc kết quả tool cùng quy tắc sở hữu và shutdown dự kiến.

## Thử dự đoán trước khi xem đáp án

1. `WaitGroup.Wait` có thay mutex khi nhiều worker tăng cùng một số nguyên không?
2. Caller cancel lúc worker đang send bị chặn. Điều gì cho worker thoát, và điều gì báo caller rằng worker đã thoát?
3. Một nghìn G park có đồng nghĩa một nghìn OS thread bị chặn không? Số G tăng có đủ chứng minh leak không?
4. Với hai P và bốn request, điều gì đổi khi tăng worker từ 2 lên 4 nếu dịch vụ nhận được bốn request cùng lúc? Còn nếu dịch vụ chỉ nhận hai?

**Giải thích:**

1. Không. Chờ chỉ phối hợp hoàn tất, không ngăn các worker race trong lúc chạy. Bảo vệ cập nhật chung hoặc chia dữ liệu độc lập như `squares`.
2. Select giữa send và ctx.Done tạo lối thoát. Completion channel hoặc WaitGroup tạo bước join riêng. Những thao tác chặn trước send cũng cần chính sách dừng.
3. Cả hai đều không. Nhiều G park có thể dùng rất ít M. Cần so số lượng với tải, tài nguyên giữ lại, stack và việc G có biến mất sau khi chủ sở hữu kết thúc hay không.
4. Nếu dịch vụ chịu được bốn request, I/O có thể chồng lấp và bốn request hoàn tất gần cùng lúc; CPU-bound vẫn chỉ có tối đa hai job chạy đồng thời vì có hai P. Nếu dịch vụ chỉ xử lý hai, hai request còn lại xếp hàng phía dưới, không tăng throughput nhưng vẫn giữ công việc và có thể tăng latency. Phải đo với giới hạn thật của dependency.

## Tài liệu đối chiếu

- *100 Go Mistakes and How to Avoid Them*, chương 8, #55–56, PDF tr.183–192 — ví dụ quán cà phê, scheduler và benchmark merge sort song song; các con số trong sách chỉ thuộc workload được báo cáo.
- *100 Go Mistakes and How to Avoid Them*, chương 8, #58.4.2–#59, PDF tr.198–206 — happens-before, phân loại CPU/I/O/memory-bound, worker pool đọc stream và phần phân biệt `GOMAXPROCS` với `runtime.NumCPU`; vòng đọc trong sách là sơ đồ, cần tuân theo hợp đồng `io.Reader` trong code thật.
- [io.Reader](https://pkg.go.dev/io#Reader) — short read, dữ liệu trả về cùng lỗi và thứ tự xử lý `n` byte trước `err`.
- [sync.WaitGroup](https://pkg.go.dev/sync#WaitGroup) — hợp đồng completion và `Go`.
- [Google Go Style: synchronous functions](https://google.github.io/styleguide/go/decisions.html) — lý do nên để caller chủ động tạo concurrency.
- [Runtime package: GOMAXPROCS](https://pkg.go.dev/runtime#GOMAXPROCS) — mặc định, quota, affinity và cập nhật.
- [Runtime package: NumCPU](https://pkg.go.dev/runtime#NumCPU) — số logical CPU tại thời điểm process khởi chạy; thay đổi phân bổ CPU sau đó không được phản ánh.
- [Runtime HACKING](https://go.dev/src/runtime/HACKING) — mô hình G, M, P trong tài liệu runtime.
- [Runtime data structures](https://go.dev/src/runtime/runtime2.go), [scheduler source](https://go.dev/src/runtime/proc.go) và [stack implementation](https://go.dev/src/runtime/stack.go) — các chi tiết scheduler được kiểm tra lại ngày 2026-11-28; queue và cấu trúc này vẫn là implementation, không phải hợp đồng ngôn ngữ.
- [Go 1.25 runtime changes](https://go.dev/doc/go1.25#runtime), [Go 1.14 runtime changes](https://go.dev/doc/go1.14#runtime), và [Go 1.27 release notes](https://go.dev/doc/go1.27) — thay đổi hành vi theo phiên bản.
- [Go 1.23 timer changes](https://go.dev/wiki/Go123Timer) — thay đổi ban đầu về thu gom timer và timer channel.
- [Go 1.27 goroutine leak profile](https://go.dev/doc/go1.27#goroutine-leak-profile) — phạm vi phát hiện và endpoint `goroutineleak`.
- [runtime/pprof](https://pkg.go.dev/runtime/pprof) — các profile dựng sẵn.
- [Diagnostics](https://go.dev/doc/diagnostics) — profile, trace và các công cụ quan sát.

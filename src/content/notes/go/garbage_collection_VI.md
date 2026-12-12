---
title: "Garbage collector: reachable memory, nhịp GC và hiệu năng"
category: "Go"
tags: ["golang", "garbage-collection", "runtime"]
description: "GC thu hồi bộ nhớ không còn reachable từ chương trình. Hiểu reachability, allocation rate và live heap giúp giải thích vì sao RAM tăng, vì sao GC dùng CPU và vì sao pause ngắn vẫn chưa đủ để bảo đảm request nhanh."
updated: 2026-11-27
translationKey: "go/garbage_collection"
---

Service xử lý xong một packet lớn nhưng chỉ giữ header sáu byte. Bộ nhớ vẫn cao. GC chưa chạy kịp, hay chương trình vẫn đang giữ packet? Trước khi đổi cấu hình GC, hãy lần theo object nào còn reachable.

Runtime Go chuẩn tự quản lý heap. Nó có thể thu hồi object chương trình không còn truy cập được, nhưng không tự biết entry cache nào đã hết ích lợi về nghiệp vụ. Bài này dùng khác biệt ấy để xây mô hình chi phí collection và latency. Bạn cần biết pointer, slice và goroutine cơ bản. Thuật toán GC và cấu hình ở đây mô tả runtime Go chuẩn, không phải yêu cầu specification áp lên mọi implementation của Go.

## Theo tham chiếu đang giữ object sống

```go
func retainedHeader() []byte {
    packet := make([]byte, 8<<20)
    copy(packet, "HEADER")
    return packet[:6]
}

func copiedHeader() []byte {
    packet := make([]byte, 8<<20)
    copy(packet, "HEADER")
    header := make([]byte, 6)
    copy(header, packet[:6])
    return header
}
```

Đây là các khai báo hàm độc lập, không cần import. Trong retainedHeader, slice trả về vẫn tham chiếu cùng array 8 MiB. Độ dài nhìn thấy là sáu nhưng backing array còn reachable qua slice ấy. Collector không được giải phóng array khi tham chiếu vẫn phải dùng được.

Trong copiedHeader, kết quả trỏ tới array riêng. Sau khi hàm trả, chính kết quả này không còn giữ packet lớn sống. Nếu có tham chiếu khác thì chúng vẫn ảnh hưởng. Đây là quyết định về ownership và vòng đời: copy có thể đáng giá khi giữ hàng nghìn header lâu dài, còn dùng ngay thì chưa chắc bù được chi phí.

| Giá trị trả về | Dữ liệu nhìn thấy | Object nền được kết quả giữ lại |
| --- | --- | --- |
| `packet[:6]` | Sáu byte | Array 8 MiB |
| Header đã copy | Sáu byte | Array riêng sáu byte |

`packet[:6:6]` giới hạn capacity nhưng không tách array. Copy cũng không hứa RSS giảm ngay hay allocator tốn đúng sáu byte. Quyết định compiler, kích thước cấp phát, collection và trả page đều ảnh hưởng số đo. Bài [Slices](/vi/notes/go/slices/) giải thích quy tắc chia sẻ đứng sau ví dụ này.

Cùng cách suy luận ấy áp dụng cho cache map giữ entry cũ hoặc goroutine chờ mãi với tham chiếu trên stack. “Không còn hữu ích” là hiểu biết của ứng dụng; **unreachable** nghĩa là không còn đường tham chiếu sống từ chương trình tới object. GC giảm lỗi heap thủ công như double free và dangling pointer trong Go code thông thường, nhưng không hủy goroutine hay đóng file/socket thay owner.

## Từ roots tới live heap

Tracing collector bắt đầu từ **roots**: tham chiếu trên goroutine stack, biến global và vùng lưu trữ runtime liên quan. Nó lần theo pointer qua nhiều bước để tìm heap object còn sống.

```text
roots → A → B
         ↘ C

unreachable: D → E

white: not yet discovered
grey:  discovered, references need scanning
black: references scanned
```

A, B và C phải được giữ vì roots tới được chúng. D và E không thành live chỉ vì chúng trỏ tới nhau; không root nào tới được chu trình ấy. Mark tìm object reachable. Sweep làm storage chưa được mark sẵn sàng cho cấp phát sau.

Ba màu là mô hình lập luận, không yêu cầu mỗi object phải có một field màu thật. Tham chiếu của object grey còn cần được xử lý; xử lý xong thì nó thành black. Object white lúc bắt đầu chưa phải đã được chứng minh là rác: nó có thể được phát hiện sau đó.

Lượng heap giữ lại sau tracing gọi là **live heap**. **Allocation rate** là lượng heap mới ứng dụng tạo trong một đơn vị thời gian. Hai service có cùng live heap vẫn có chi phí GC CPU khác nếu một bên liên tục tạo rồi bỏ nhiều object tạm hơn. Cần xét cả vòng đời lẫn tốc độ thay mới.

## Stack, heap và escape analysis

Mỗi goroutine có một stack chứa các frame của những lời gọi đang hoạt động. Stack có thể lớn dần khi lời gọi lồng sâu hơn; runtime quản lý nó cùng goroutine. Heap chứa object có vòng đời không gói gọn trong frame hiện tại hoặc cần được chia sẻ theo cách compiler không thể giữ an toàn trong stack. GC cũng quét pointer trên stack, vì một biến local có thể giữ một heap object còn sống.

Trong tài liệu implementation hiện tại, runtime mô tả stack goroutine ban đầu là nhỏ, chẳng hạn 2 KiB, rồi có thể tăng hoặc giảm khi cần. Con số này giúp hình dung cách runtime tiết kiệm bộ nhớ cho nhiều goroutine; nó không phải kích thước cố định do ngôn ngữ Go bảo đảm. Stack có thể được di chuyển khi tăng trưởng, còn các tham chiếu Go được runtime cập nhật phù hợp.

Xem hai tình huống:

```go
func returnedPointer() *int {
	n := 42
	return &n
}

func readDuringCall(p *int) int {
	return *p
}

func callerOwnsValue() int {
	n := 42
	return readDuringCall(&n)
}
```

`returnedPointer` trả địa chỉ của `n`; giá trị phải còn hợp lệ sau khi frame của hàm kết thúc. Compiler có thể đặt `n` ở heap để đáp ứng vòng đời đó. Trong `callerOwnsValue`, hàm được gọi chỉ đọc pointer rồi trả về; không có yêu cầu giữ `n` sau khi caller kết thúc. Truyền pointer xuống một hàm vì thế không tự động buộc biến phải lên heap. Nếu hàm con lưu pointer vào biến global, trả nó ra ngoài hoặc chuyển nó sang một goroutine sống lâu hơn, kết luận có thể đổi.

Khi hàm trả về, frame đó không còn là một lời gọi đang hoạt động; runtime có thể dùng lại vùng stack cho lời gọi sau. Chương trình không được dựa vào các byte cũ còn nguyên hay đã được xóa. Nếu một giá trị phải tiếp tục hợp lệ qua ranh giới lời gọi, compiler phải chọn cách bố trí đáp ứng lifetime đó; khái niệm “biến local” tự nó không nói vùng nhớ sẽ bị hủy ngay khi tên biến ra khỏi scope.

Đây là kết quả của **escape analysis**: compiler phân tích đường đi và vòng đời có thể quan sát của giá trị, rồi quyết định vị trí lưu phù hợp. Ngôn ngữ Go không hứa một biến cụ thể luôn nằm trên stack hay heap; cách viết, khả năng inline, kích thước và phiên bản compiler đều có thể đổi quyết định. Dùng `go build -gcflags=-m=2 ./...` để xem lý do của một lần build cụ thể. Đó là chẩn đoán của compiler, không phải hợp đồng để code phụ thuộc vào vị trí ấy. Đo allocation và latency trên workload đại diện trước khi thay đổi thiết kế; pointer không mặc nhiên chậm hơn value.

Một số tình huống có thể khiến giá trị cần sống lâu hơn frame: địa chỉ được lưu vào biến global, pointer đi qua channel tới nơi có thể giữ nó lâu hơn, hoặc một struct chứa pointer được gửi theo cách tương tự. Local object quá lớn hoặc có kích thước runtime không biết trước cũng có thể không phù hợp với stack. Slice có thể cần backing array mới khi `append` vượt capacity; compiler phải xét lifetime của vùng dữ liệu đó cùng cách nó được dùng. Đây là các trường hợp cần điều tra, không phải luật cơ học cho từng dòng code. Biến global có storage riêng; điều thường làm một local value escape là đường tham chiếu từ global tới chính giá trị ấy.

Stack goroutine cũng không phải một mảng cố định có kích thước lớn cấp sẵn cho mọi goroutine. Runtime có thể mở rộng và di chuyển stack, đồng thời cập nhật các tham chiếu của Go. Điều đó tách biệt với heap object: GC heap của runtime hiện tại không di chuyển object, nhưng stack vẫn có quy tắc tăng trưởng riêng.

## Mark vẫn đúng thế nào khi ứng dụng tiếp tục sửa pointer?

Application code, thường gọi là mutator khi nói về GC, tiếp tục chạy trong phần lớn collection. Nó có thể đổi một pointer sau khi collector đã quét object chứa pointer ấy. Nếu thiếu phối hợp, collector có thể bỏ sót object vừa trở nên reachable.

Write barrier phối hợp cập nhật tham chiếu với marking để những thay đổi đó không phá invariant của tracing. Vì thế “GC chạy nền” chưa có nghĩa ứng dụng không chịu chi phí trong lúc chạy. Ngược lại, không phải mọi phép gán số nguyên đều cần cùng barrier: công việc phụ thuộc cập nhật tham chiếu và trạng thái collector.

Runtime chuẩn dùng concurrent tracing/mark–sweep. Phần lớn công việc chồng lấp với ứng dụng, nhưng chuyển phase toàn cục như chuẩn bị mark và mark termination có khoảng stop-the-world. Sweep có thể diễn ra cùng allocation và application work; không phải toàn heap đều được sweep trong lúc ứng dụng dừng.

Runtime đang xét không phân thế hệ: nó không chia heap theo tuổi rồi chỉ thu gom thế hệ trẻ. Heap collector cũng không moving/compacting. Stack goroutine vẫn có thể di chuyển khi resize, nên điều này không chứng minh địa chỉ luôn ổn định hay cho phép C giữ Go pointer tùy ý. Đó là những quy tắc runtime/cgo riêng.

## Heap target đánh đổi bộ nhớ với số lần làm lại công việc

Nếu live heap quanh 20 MiB, cho phép thêm 20 MiB allocation giữa các chu kỳ có thể giảm số collection so với chỉ cho thêm 5 MiB. GOGC điều khiển mức tăng được cho phép này. Giá trị mặc định thông thường là 100.

Mô hình target gần đúng từ Go 1.18 tính cả GC roots:

```text
heap target = live heap + (live heap + GC roots) × GOGC / 100

live heap = 20 MiB, roots = 5 MiB, GOGC = 100
heap target ≈ 20 + (20 + 5) × 1 = 45 MiB
```

Công thức là mô hình trước những ràng buộc khác, không hứa phép đo chạm đúng 45 MiB. Pacer khởi động mark trước target để collector có thời gian hoàn thành. Nó không đợi heap tới target rồi mới bắt đầu nghĩ đến GC.

Ví dụ đơn giản của sách bắt đầu ở heap 128 MiB: với `GOGC=100`, tác giả minh họa chu kỳ kế tiếp khi heap chạm khoảng 256 MiB. Cùng trang này cũng nhắc runtime có thể khởi chạy GC nếu đã hai phút không có chu kỳ; đây là trigger theo thời gian của runtime, không phải bộ hẹn giờ để ứng dụng dùng thay scheduler. Cả hai con số cần được đọc cùng công thức có roots và chi tiết phiên bản ở trên.

GOGC cao thường đổi nhiều bộ nhớ hơn lấy ít chu kỳ hơn; giá trị thấp thường đổi thêm GC CPU lấy heap nhỏ hơn. Lựa chọn phù hợp phụ thuộc live set và allocation rate. Cache lớn còn reachable sẽ không biến mất chỉ vì hạ GOGC.

### Cùng số người dùng chưa chắc tạo cùng nhịp GC

Trong ví dụ của sách, dịch vụ tăng dần tới một triệu người dùng với `GOGC=100` có nhịp collection tương đối đều. Khi số người dùng tăng nhanh trong chưa đầy một giờ, GC có một quãng chạy dồn dập hơn và latency tăng; một đợt nhảy từ gần 0 lên một triệu trong vài giây còn có thể gây quá tải. Điểm cần giữ lại không phải “một triệu người dùng sẽ làm GC chậm”, mà là **tốc độ tạo object và kích thước live heap thay đổi theo hình dạng tải**.

Hai đồ thị của sách đặt cùng đỉnh trung bình heap khoảng **1 GB** cạnh ngưỡng GC minh họa khoảng **2 GB**: tải tăng đều giữ nhịp GC ở mức vừa phải, còn cùng đỉnh đạt tới trong khoảng một giờ làm tần suất GC tăng vọt trong đoạn ngắn. Đây là mô hình tải, không phải phép dự báo cho một triệu kết nối bất kỳ. Câu “GOGC=100 làm heap tăng gấp đôi” trong hình cũng là cách đơn giản hóa; công thức runtime hiện nay tính GC roots và pacer như phần trên đã nêu.

Concurrent marking cho collector làm việc song song với ứng dụng, nhưng không xóa chi phí: goroutine cấp phát có thể phải assist, GC worker cần CPU, còn heap tăng nhanh làm các chu kỳ tới sát nhau hơn. Tăng `GOGC` có thể giảm nhịp collection bằng cách chấp nhận heap lớn hơn; nó không tạo CPU hay bộ nhớ miễn phí và không thay cho việc đo allocation rate, live heap cùng latency ở đúng đợt burst.

### Giới hạn bộ nhớ mềm thêm một ràng buộc

GOMEMLIMIT và debug.SetMemoryLimit, có từ Go 1.19, đặt giới hạn mềm cho bộ nhớ runtime quản lý. Chúng không phải hard limit của toàn RSS và không tính mọi allocation do C hay OS thực hiện.

Nếu chính live data đã tới gần limit, collector không thu hồi được nó. Runtime có thể collection liên tục mà ít lợi ích, và bộ nhớ vẫn có thể vượt limit. Cần chừa chỗ cho live set thật của ứng dụng cùng phần nằm ngoài runtime accounting. Hãy xem cấu hình như chính sách tài nguyên dựa trên số đo, không phải thuốc chữa retention.

Giới hạn này được tính gần với `runtime.MemStats.Sys - runtime.MemStats.HeapReleased`, không phải tổng RSS mà container nhìn thấy. Ví dụ, memory do C quản lý hoặc vùng `mmap` bên ngoài runtime không nằm trong phép tính đó. Nếu đặt GOMEMLIMIT bằng toàn bộ memory limit của container, các phần bị loại khỏi accounting vẫn có thể đẩy process vượt ngưỡng của container.

### Vì sao không giữ một buffer giả để nâng ngưỡng GC?

Sách nêu một mẹo cũ: giữ một slice lớn ở biến global để live heap luôn có một nền cao, từ đó GOGC cho phép ứng dụng cấp phát thêm nhiều byte trước chu kỳ tiếp theo. Ý tưởng này khai thác công thức heap target, nhưng nó biến bộ nhớ giả thành dữ liệu thật mà chương trình cố ý giữ sống:

```go
var artificialLiveSet = make([]byte, 1_000_000_000)
```

Một mảng byte không chứa pointer nên không tạo ra một tỷ byte công việc quét pointer, nhưng vẫn chiếm vùng heap runtime quản lý và làm tăng bộ nhớ sống. Số page thực sự resident phụ thuộc allocator, cách page được chạm và hệ điều hành; không thể coi vùng đó là miễn phí chỉ vì chưa đọc từng byte. Nó cũng tiêu thụ ngân sách của GOMEMLIMIT và có thể đẩy process gần giới hạn container. Nếu live heap thật đã sát giới hạn, memory limit có thể khiến GC chạy thường xuyên và làm tiến độ chậm đi.

Hãy xử lý mục tiêu trực tiếp: đo allocation rate và live heap, rồi cân nhắc GOGC cùng GOMEMLIMIT trên cùng workload. Đừng thêm một object giả để làm đẹp con số heap target. Giới hạn runtime là mềm; trong áp lực không thể đáp ứng, runtime có thể vượt giới hạn thay vì quay vòng GC mãi không tiến triển.

Sách dùng buffer toàn cục khoảng **1 GB** để nâng live heap nền. Với `GOGC=100`, mô hình đơn giản khiến ngưỡng heap kế tiếp tiến gần **2 GB**, nên một đợt tăng tải có thể đi qua lâu hơn trước khi cần chu kỳ tiếp theo. Đây là phép tính minh họa: roots, allocation trong lúc mark, pacer và `GOMEMLIMIT` làm thời điểm thực tế khác đi. Trên Linux, chỉ cấp phát vùng địa chỉ chưa chắc làm toàn bộ vùng thành RAM resident ngay; page thường chỉ được tính vào resident memory khi được chạm. Nhưng đó vẫn là vùng runtime phải quản lý, có thể thành bộ nhớ resident khi được dùng và vẫn tiêu thụ headroom của container. Đừng xem thủ thuật này là khuyến nghị triển khai chung.

## Vì sao pause ngắn mà request vẫn chậm?

Background worker thực hiện mark, nhưng goroutine cấp phát có thể tích lũy **assist debt**. Chúng phải hỗ trợ mark để heap không tăng nhanh hơn tiến độ collection. Assist thuộc cơ chế pacing, không chỉ là phanh khẩn cấp khi sắp hết bộ nhớ.

Request cấp phát nhiều có thể tốn thời gian assist dù stop-the-world pause được báo rất ngắn. GC worker còn cạnh tranh CPU và memory bandwidth. Latency request vì thế phụ thuộc assist, CPU sẵn có, contention và allocation behavior, ngoài thời gian pause.

Sách nêu các con số như GC dùng khoảng 25% CPU sẵn có hoặc 20–30% CPU trong một số workload nhiều dữ liệu, cùng các khoảng dừng tính bằng mili giây. Đó là ước lượng trong bối cảnh và thời điểm của sách, không phải tỷ lệ cố định của Go. Go GC guide công khai ghi rõ mô hình trong tài liệu mô tả collector tính đến Go 1.19; khi chẩn đoán phiên bản mới hơn, cần đối chiếu release notes và đo trên binary, workload, cấu hình tài nguyên thực tế.

Có thể hình dung thứ tự phase tổng quát: hoàn thành sweep cần thiết → chuẩn bị mark → concurrent mark → mark termination → sweep tiếp. Việc phối hợp phase có ý nghĩa, nhưng tối ưu ứng dụng nên bắt đầu từ chi phí đã đo thay vì học thuộc tên phase.

## Bộ nhớ Go tái dùng được khác bộ nhớ OS đã thu lại

Sweep làm storage không dùng sẵn sàng cho Go tái sử dụng. **Scavenger** trả các page trống phù hợp về OS, qua cơ chế tùy nền tảng như madvise. Vùng đã rảnh để Go dùng lại chưa nhất thiết ngừng resident ngay.

Sách nhắc `runtime/debug.FreeOSMemory` như nút ép trả memory nếu chờ scavenger nền chưa đủ nhanh. API hiện hành chạy một GC rồi cố trả nhiều memory nhất có thể về OS; runtime vốn đã trả dần trong nền. Đây là thao tác chẩn đoán/điều khiển tường minh, không phải điều kiện để GC hoạt động và không nên thêm vào mỗi request chỉ để làm RSS giảm.

Cần phân biệt live/allocated heap, memory runtime giữ hoặc quản lý và RSS — những page vật lý resident của process. Live heap giảm nhưng RSS đứng yên tự nó chưa mâu thuẫn hay chứng minh GC thất bại. Runtime có thể giữ page để dùng lại, còn OS có cách accounting và reclamation riêng.

## Green Tea đổi công việc mark, không đổi reachability

Green Tea xuất hiện dạng experiment ở Go 1.25 và thành mặc định ở Go 1.26. Nó cải thiện locality và cách phân chia công việc mark/scan object nhỏ. Gom việc theo span giúp xử lý object gần nhau thay vì liên tục nhảy giữa vùng nhớ rời rạc. Vector instruction hỗ trợ trên những nền tảng phù hợp.

Một runtime page trong implementation liên quan thường là 8 KiB, nhưng span có thể gồm nhiều page. Không thể nói mọi span là object 8 KB. Những thay đổi này vẫn thuộc tracing collection; chúng không tạo heap phân thế hệ mới và không đổi việc header trong ví dụ giữ array.

Release notes Go 1.26 báo giảm 10–40% **GC overhead** trên chương trình dùng GC nhiều. Đây không phải lời hứa giảm 10–40% toàn bộ thời gian service. Nếu GC chỉ chiếm phần nhỏ, cải thiện lớn ở collector vẫn có thể chỉ tạo thay đổi nhỏ ở đầu cuối. Các phiên bản trên là mốc thay đổi cụ thể, không phải khẳng định 1.26 là bản mới nhất.

### Chi tiết GC còn thay đổi theo phiên bản

Go 1.27.4 là bản stable mới nhất tại lần rà soát 27/11/2026. Trong runtime Go 1.27, ngoài trigger theo heap target còn có trigger theo thời gian: khi GC đang bật và không có chu kỳ nào chạy trong khoảng hai phút, runtime có thể yêu cầu một chu kỳ. Sách cũng nhắc mốc này; mã nguồn runtime Go 1.27.4 xác nhận nó, nhưng đây vẫn là chi tiết triển khai chứ không phải API để ứng dụng lên lịch dọn cache hay tác vụ định kỳ. Hãy kiểm tra source của đúng phiên bản nếu hành vi này liên quan đến chẩn đoán.

## So collector bằng cùng câu hỏi và workload

| Câu hỏi | Runtime Go chuẩn đang xét | JVM |
| --- | --- | --- |
| Heap có phân thế hệ không? | Không | Tùy collector và phiên bản |
| Heap object có bị di chuyển/compact không? | Không do heap GC này | Nhiều collector có relocation/compaction |
| Điều gì điều khiển chính sách? | GOGC, memory limit, workload | Collector, heap và mục tiêu latency/throughput |
| Cần đo latency nào? | Cả request, gồm assist và CPU | Cả request bên cạnh collector pause |

Không gộp mọi Java collector vào một thiết kế. Khi relocation, JVM cập nhật managed reference; reference ứng dụng không tự trở nên sai. So sánh hữu ích cần nêu collector/phiên bản và dùng cùng workload, giới hạn tài nguyên. Bảng trên đưa câu hỏi để khảo sát, không xếp hạng chung giữa hai ngôn ngữ.

## Pinner và Pool giải quyết hai vấn đề khác nhau

`runtime.Pinner`, có từ Go 1.21, hỗ trợ tình huống cgo cần Go memory được pin theo đúng quy tắc pointer. Pin một object không pin đệ quy mọi object nó tham chiếu. Owner phải quản lý thời hạn và gọi Unpin sau khi C ngừng giữ các pointer ấy. Heap GC non-moving không loại bỏ hạn chế cgo về giữ pointer. Pinner không chữa cache giữ lâu và không phải tối ưu allocation Go thông thường.

`sync.Pool` cho phép dùng lại object tạm. Entry có thể biến mất bất cứ lúc nào nên caller phải tạo được object thay thế. Pool không phải cache bền hay nơi giữ connection cần Close. Sau khi Put object, không tiếp tục dùng nó: caller khác có thể đã lấy lại.

Reset state liên quan trước khi dùng lại, và đặt chính sách cho buffer nhạy cảm hoặc quá lớn. Giữ lại một buffer lớn bất thường có thể tốn nhiều bộ nhớ hơn lợi ích giảm allocation. Đo allocation rate và CPU trước/sau khi dùng pool; ít allocation chưa tự chứng minh service tốt hơn.

Khi pool chứa `[]byte`, cần theo dõi cả **vùng nhớ** lẫn **slice header**. `buffer = buffer[:0]` đặt độ dài về 0 để lần ghi mới bắt đầu từ đầu, nhưng không xóa byte cũ khỏi array nền. Nếu helper dùng `append`, helper phải trả slice header mới và caller phải nhận lại nó, chẳng hạn `buffer = buildResponse(buffer)`. Slice được truyền vào hàm bằng giá trị; việc append có thể đổi pointer, length và capacity trong header cục bộ mà không tự cập nhật header của caller.

Ví dụ pool ở trang 334 của sách gọi helper sau khi reslice buffer về độ dài 0, nhưng không nhận lại slice do helper trả về. Nếu helper tạo response bằng `append`, lệnh `Write` phía sau vẫn nhận slice có độ dài 0; hơn nữa `defer pool.Put(buffer)` đã ghi nhận header tại thời điểm defer được đăng ký. Vì vậy, hãy đọc hình như minh họa ý tưởng reuse, không chép nguyên xi làm mẫu hoạt động: giữ lại header mới, ghi xong rồi mới đưa đúng buffer về pool. Hợp đồng `io.Writer.Write` nói implementation không được giữ slice sau khi trả về, nên buffer có thể được tái sử dụng sau ranh giới đó. Nếu buffer có thể lớn hơn ngưỡng dự kiến, hãy bỏ buffer quá lớn thay vì giữ nó trong pool.

## Giảm allocation mà vẫn giữ ownership rõ

Một cách giảm cấp phát là để caller tạo và tái dùng buffer, còn hàm nhận buffer chỉ mượn nó trong thời gian gọi. `io.Reader.Read(p []byte)` là ví dụ chuẩn: caller đưa vùng nhớ vào, reader ghi dữ liệu vào đó và implementation không được giữ `p` sau khi trả về.

Giả sử caller dùng một buffer 32 KiB cho nhiều lần đọc. Nếu một lần đọc trả `n = 6`, dữ liệu mới nằm trong `buf[:6]`; phần còn lại vẫn có thể chứa byte cũ. Caller phải xử lý dữ liệu cần giữ trước lần đọc tiếp theo, vì lần sau sẽ ghi đè buffer. Nếu muốn gửi `buf[:6]` sang goroutine chạy lâu hơn hoặc lưu vào cache, hãy copy sang vùng nhớ có vòng đời riêng. API dùng buffer chung tiết kiệm allocation bằng cách làm rõ quyền mượn và thời điểm buffer được tái sử dụng.

Một tối ưu khác phụ thuộc compiler là tra map string bằng slice byte:

```go
value := counts[string(keyBytes)]
```

Compiler Go có thể tránh tạo bản copy string tạm trong dạng tra cứu này; tài liệu tối ưu compiler liệt kê đây là optimization của compiler, không phải bảo đảm của ngôn ngữ. Không suy rộng điều đó sang mọi conversion `[]byte` → `string`: nếu string cần được lưu lại hoặc trả ra như dữ liệu độc lập, ownership và copy vẫn có ý nghĩa. Bài [Maps](/vi/notes/go/maps/) giải thích vì sao hình thức biểu thức tra cứu quan trọng; hãy kiểm tra đúng toolchain và profile trước khi dựa vào khác biệt allocation.

## Biến triệu chứng bộ nhớ thành giả thuyết có thể đo

Bắt đầu với heap/alloc profile, allocation rate, live heap, GC CPU và p95/p99 request latency. Hai hàm header gợi những giả thuyết khác nhau: hàm đầu có thể giữ storage quá lâu; lặp copy độc lập lại có thể tạo turnover quá lớn. Chọn bằng chứng phân biệt được chúng.

Tìm allocation không cần thiết ở hot path, slice giữ array lớn, cache thiếu eviction và goroutine không kết thúc. Preallocate khi biết kích thước hữu ích; cân nhắc biểu diễn ít pointer nếu vẫn giữ semantics. Escape analysis giúp giải thích quyết định đặt dữ liệu; mục tiêu không phải ép mọi thứ lên stack, và pointer trên stack vẫn phải được scan.

```sh
GODEBUG=gctrace=1 ./app
GODEBUG=gctrace=1 go test -bench=.
go tool pprof ./app heap.pprof
```

Đây là ví dụ lệnh chẩn đoán, không phải lệnh đã chạy cho bài này. Gctrace cho thấy chu kỳ collection; pprof đọc profile đã thu. Đừng ép runtime.GC ở mỗi request hoặc thêm pool trước khi tìm ra chi phí. Mỗi lần đổi một yếu tố và so workload đại diện với cùng phiên bản Go, CPU limit và memory limit.

## Thử dự đoán trước khi xem đáp án

1. Entry cache không bao giờ được đọc nữa nhưng vẫn nằm trong map global. GC thu hồi object của nó được không? Chu trình object không còn reachable có giữ nhau sống không?
2. Slice sáu byte có cap sáu sau full slice expression. Nó đã nhả array lớn ban đầu chưa?
3. Vì sao live heap giảm mà RSS chưa giảm? Vì sao p99 tăng trong khi STW vẫn thấp?

**Giải thích:**

1. Map giữ entry reachable nên object còn live. Chu trình không có đường từ root vẫn unreachable và tracing thu gom được; tham chiếu lẫn nhau chưa đủ giữ sống.
2. Chưa. Capacity giới hạn khả năng mở rộng, không đổi backing array. Copy sang storage độc lập mới loại đường giữ array ấy.
3. Sweep cho phép dùng lại bộ nhớ; scavenger và OS quyết định trả page/residency. Allocation assist cùng CPU/bandwidth của GC tác động request ngoài STW pause. Cần đo các chi phí riêng.

## Tài liệu đối chiếu

- *100 Go Mistakes and How to Avoid Them*, chương 12, #99, PDF pp.367–371 — hai hình dạng tải, nhịp GC và ví dụ buffer nền 1 GB; các con số và cách triển khai trong sách được giữ như tình huống minh họa theo phiên bản.
- [Go GC guide](https://go.dev/doc/gc-guide) — mô hình chi phí/pacing, GOGC gồm roots từ Go 1.18, memory limit từ Go 1.19 và escape-analysis diagnostics; xem release notes cho các thay đổi runtime về sau.
- [Green Tea GC](https://go.dev/blog/greenteagc) và [Go 1.26 runtime changes](https://go.dev/doc/go1.26#runtime) — thay đổi locality theo phiên bản và phạm vi số liệu hiệu năng.
- [runtime/debug.SetMemoryLimit](https://pkg.go.dev/runtime/debug@go1.27.4#SetMemoryLimit) — định nghĩa chính xác phần bộ nhớ được tính và cảnh báo giới hạn mềm; [runtime/debug.FreeOSMemory](https://pkg.go.dev/runtime/debug@go1.27.4#FreeOSMemory) — hành vi GC và cố trả memory về OS.
- [io.Reader](https://pkg.go.dev/io@go1.27.4#Reader) và [io.Writer](https://pkg.go.dev/io@go1.27.4#Writer) — ownership buffer caller cấp, số byte trả về và quy tắc implementation không giữ slice.
- [Compiler and runtime optimizations](https://go.dev/wiki/CompilerOptimizations) — ví dụ conversion tối ưu hóa cụ thể và tuyên bố rằng optimization không được ngôn ngữ bảo đảm.
- [Go 1.27 release notes](https://go.dev/doc/go1.27), [Go release history](https://go.dev/doc/devel/release), [Go 1.27.4 runtime source](https://github.com/golang/go/blob/go1.27.4/src/runtime/proc.go), [runtime.Pinner](https://pkg.go.dev/runtime@go1.27.4#Pinner), [cgo pointer rules](https://pkg.go.dev/cmd/cgo#hdr-Passing_pointers) và [sync.Pool](https://pkg.go.dev/sync@go1.27.4#Pool) — mốc phiên bản, chi tiết runtime và hợp đồng API/quyền sở hữu.
- [Runtime implementation notes on stacks](https://github.com/golang/go/blob/go1.27.4/src/runtime/HACKING) and [runtime stack implementation](https://github.com/golang/go/blob/go1.27.4/src/runtime/stack.go) — current implementation details about small, growable goroutine stacks and stack copying; not language-level size guarantees.

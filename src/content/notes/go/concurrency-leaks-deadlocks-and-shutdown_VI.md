---
title: "Theo dấu goroutine bị kẹt, deadlock và shutdown"
category: "Go"
tags: ["golang", "concurrency", "goroutine", "deadlock", "shutdown"]
description: "Lần theo nơi một goroutine đang chờ, ai sở hữu vòng đời của nó và cách dừng HTTP server cùng worker mà không nhầm tín hiệu hủy với việc đã hoàn tất."
updated: 2026-11-28
translationKey: "go/concurrency-leaks-deadlocks-and-shutdown"
---

Một dịch vụ có thể xử lý request rất nhanh khi đang chạy nhưng vẫn thất bại lúc cần dừng. HTTP server ngừng nhận kết nối mới, còn một worker vẫn chờ phản hồi từ dịch vụ khác. Nếu chương trình trả về ngay, công việc và tài nguyên bị bỏ dở. Nếu cứ chờ vô hạn, quá trình triển khai mới cũng không thể bắt đầu.

Muốn phân tích tình huống này, ta cần theo dõi ba việc riêng: goroutine đang chờ điều gì, ai có quyền yêu cầu nó dừng, và ai xác nhận nó đã dừng. Bài này dùng một worker gọi HTTP upstream để nối các ý ấy với cách shutdown của Go.

## Một goroutine sống theo hàm của nó

Lệnh `go f()` bắt đầu một goroutine chạy f. Khi hàm tạo goroutine trả về, goroutine con không tự kết thúc. Nó tiếp tục cho đến khi chính hàm của nó trả về hoặc tiến trình kết thúc.

Điều này làm một goroutine bị kẹt khác với một goroutine đang nghỉ bình thường. Worker đợi job trên channel có thể đang rảnh vì nó còn khả năng nhận job sau này. Worker mắc ở channel mà không còn producer nào có thể gửi thì không còn đường tiến triển. Go không tự kết thúc goroutine chỉ vì channel nó đợi không còn được dùng; bộ thu gom rác chỉ thu hồi những đối tượng không còn được tham chiếu, không thay vai trò của một bộ điều phối vòng đời.

Vì vậy, trước khi tạo goroutine, hãy chỉ ra ai sở hữu vòng đời của nó. Owner là thành phần bắt đầu công việc và chịu trách nhiệm đưa tín hiệu dừng, chờ hoàn tất, rồi thu dọn tài nguyên. Đây là cách biến lời khuyên “biết khi nào goroutine thoát” trong [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments#Goroutine_Lifetimes) thành một câu hỏi có thể trả lời bằng code.

Bài [goroutine](/vi/notes/go/goroutines/) giải thích cách bắt đầu công việc đồng thời; [context](/vi/notes/go/context/) giải thích tín hiệu hủy. Ở đây ta theo dõi phần còn lại của vòng đời: điểm chờ, tài nguyên và trình tự thu dọn.

## Vẽ điểm chờ trước khi đoán nguyên nhân

Một wait-for graph (đồ thị chờ) ghi mỗi goroutine hoặc tài nguyên thành nút, rồi vẽ mũi tên từ bên đang chờ tới điều nó cần. Ta không cần công cụ đặc biệt; một bản ghi ngắn theo thời điểm xảy ra thường đã đủ để tìm vòng chờ.

Giả sử có hai goroutine và hai mutex:

| Goroutine | Đang giữ | Đang chờ |
| --- | --- | --- |
| G1 | `muA` | `muB` |
| G2 | `muB` | `muA` |

G1 chỉ tiếp tục khi G2 nhả `muB`; G2 chỉ tiếp tục khi G1 nhả `muA`. Mỗi bên giữ khóa mà bên kia cần, nên không bên nào tới được lệnh `Unlock`. Đồ thị có chu trình: G1 → `muB` → G2 → `muA` → G1. Đây là deadlock.

Một quy tắc thứ tự toàn cục có thể cắt chu trình: mọi đường code đều lấy `muA` trước `muB`. Nếu một thao tác đã lấy `muB`, nó không được đòi thêm `muA`. Quy tắc ấy chỉ có tác dụng khi mọi đường đi giữ nhiều khóa cùng tuân theo nó. Chi tiết về phạm vi khóa, invariant dữ liệu và chọn mutex hay channel nằm trong [mutex và shared state](/vi/notes/go/mutexes-rwmutex-and-shared-state/).

Channel tạo ra điểm chờ tương tự. Với `jobs <- job`, goroutine gửi chờ cho đến khi có receiver hoặc buffer còn chỗ. Hãy hỏi “ai sẽ nhận?”, “receiver còn chạy không?” và “điều gì đánh thức sender khi hệ thống đóng?”. Nếu không còn receiver, send có thể chờ mãi. Có thể thêm nhánh `ctx.Done()` để sender bỏ việc khi hủy, nhưng nhánh ấy chỉ giúp nếu code thật sự quan sát context.

Wait-for graph cũng làm rõ một vòng chờ do channel tạo ra:

| Goroutine | Thứ tự đang thực hiện | Đang chờ |
| --- | --- | --- |
| Producer | Gửi job vào channel không buffer rồi mới đóng sent. | Worker nhận job. |
| Worker | Chờ sent đóng rồi mới nhận job. | Producer đóng sent. |

Producer cần Worker nhận để send xong; Worker cần Producer đóng sent để bắt đầu receive. Đồ thị Producer → Worker → Producer có chu trình. Cách sửa là bỏ thứ tự phụ thuộc vòng này, chẳng hạn để Worker nhận trước rồi mới đợi tín hiệu khác; thêm buffer chỉ che được vòng chờ khi dung lượng buffer đủ cho mọi lần gửi và không giải quyết giao thức tổng quát.

## Không phải mọi trạng thái đứng yên đều là deadlock

Bốn trạng thái thường bị gọi chung là “kẹt”, nhưng chúng đòi hỏi cách chẩn đoán khác nhau:

| Trạng thái | Dấu hiệu | Câu hỏi tiếp theo |
| --- | --- | --- |
| Chờ hợp lệ | Goroutine đợi một sự kiện có owner và điều kiện hoàn thành rõ. | Sự kiện ấy có thể đến trong chính sách hiện tại không? |
| Deadlock | Một nhóm phụ thuộc vòng tròn; không nút nào có thể nhả tài nguyên. | Chu trình nào trong wait-for graph cần bị phá? |
| Starvation | Hệ thống vẫn tiến triển, nhưng một goroutine liên tục không được phục vụ. | Chính sách chọn việc có công bằng không? |
| Livelock | Các bên vẫn thay đổi trạng thái hoặc retry, nhưng không hoàn thành mục tiêu. | Chuyển động này có đưa state gần kết quả hơn không? |

Deadlock và starvation không giống nhau: trong starvation, một công việc khác có thể vẫn hoàn tất. Livelock cũng không phải “không chạy”; các goroutine có thể hoạt động liên tục nhưng cứ nhường nhau hoặc thử lại mà không giải quyết được tranh chấp. Câu đố Dining Philosophers trong *Clean Code, Second Edition*, Ch.22 dùng nhiều tài nguyên dùng chung để làm lộ nguy cơ deadlock, livelock, starvation và giảm throughput. Bài học là kiểm tra protocol lấy tài nguyên, không phải bê nguyên một cách cài đặt triết gia vào mọi ứng dụng.

Concurrency cũng không tự làm chương trình nhanh hơn. Nó có thể cho I/O độc lập chạy chồng lấn, nhưng thêm chi phí điều phối, bộ nhớ và nhiều lịch thực thi cần phân tích. Một framework hiện đại có thể phục vụ nhiều request đồng thời; điều đó không tự bảo vệ dữ liệu dùng chung hay thứ tự cập nhật.

## Giao cho mỗi tài nguyên một owner

Tín hiệu dừng, việc chờ hoàn tất và thu dọn tài nguyên là ba trách nhiệm khác nhau. Ghi rõ chúng giúp tránh đóng channel từ nhầm phía hoặc giải phóng dependency khi worker vẫn đang dùng:

| Đối tượng | Owner nên được chỉ rõ | Việc khi dừng |
| --- | --- | --- |
| Goroutine worker | Thành phần tạo worker | Gửi tín hiệu hủy; chờ tín hiệu hoàn tất hoặc `WaitGroup`. |
| Channel job | Thành phần điều phối producer | Ngừng nhận job mới; chỉ đóng khi không producer nào còn gửi. |
| HTTP server | Thành phần khởi động server | Dừng listener; chờ request đang hoạt động trong ngân sách đã định. |
| Request HTTP đi ra | Worker tạo request | Dùng context hoặc deadline; đóng body nếu có response. |
| Connection tự quản | Thành phần mở connection | Đặt deadline hoặc đóng connection để đánh thức I/O đang chờ. |
| Mutex | Protocol bảo vệ invariant | Lấy khóa theo cùng thứ tự và giữ khóa trong phạm vi nhỏ cần thiết. |

Một context không tự đóng channel, giải phóng connection hay đợi goroutine. Tương tự, đóng channel báo cho receiver rằng không còn giá trị mới; nó không hủy một network call mà receiver đang thực hiện. Cần có owner và hành động tương ứng cho từng loại tài nguyên.

Kết luận của Ch.22 khuyên giữ phần code phụ thuộc concurrency đủ nhỏ để dễ rà. Trong Go, một hàm đồng bộ thường dễ theo dõi vì caller biết lúc nào nó hoàn tất; đặt việc tạo goroutine, truyền cancellation và chờ completion ở một boundary rõ, thay vì rải chúng qua nhiều tầng. Điều này không cấm hàm đồng thời; nó làm người gọi nhìn thấy ai chịu trách nhiệm cho vòng đời.

Khởi động cũng cần thứ tự rõ như lúc dừng: nếu một child cần icon, connection pool hay cấu hình của parent, hãy chỉ cho child bắt đầu khi dependency ấy đã sẵn sàng. Đừng để lịch chạy quyết định ngẫu nhiên resource có tồn tại hay chưa. Ví dụ cụ thể về parent và icon nằm ở phần tiếp theo của chương sách; ở đây nguyên tắc là đặt điều kiện readiness ngay tại ranh giới khởi chạy.

## Dừng server là một protocol nhiều bước

`http.Server.Shutdown(ctx)` đóng listener đang mở, đóng các kết nối idle rồi đợi kết nối hoạt động trở về idle. Nếu context hết hạn trước, phương thức trả lỗi của context. Đây là dừng êm (graceful shutdown), không phải lệnh ngắt mọi handler đang chạy. Sau lỗi timeout, ứng dụng có thể chọn `Server.Close()` để đóng cưỡng bức listener và kết nối do server quản lý.

Có hai giới hạn quan trọng:

- Request context phía server bị hủy khi client đóng kết nối, request bị hủy theo HTTP/2, hoặc `ServeHTTP` trả về. Hợp đồng này không nói rằng chỉ gọi `Shutdown` sẽ hủy request context của mọi handler đang hoạt động.
- `Shutdown` không theo dõi connection đã hijack, như WebSocket. Ứng dụng cần báo dừng và chờ chúng riêng nếu muốn đóng chúng có trật tự.

Chờ parent cũng có thể kẹt mãi nếu một child deadlock trước khi gửi xong. Một producer/consumer pair còn có lỗi khác: producer nhận tín hiệu rồi thoát, còn consumer vẫn chờ message và không quan sát được tín hiệu dừng ở điểm đang block. Tín hiệu cancellation chỉ hữu ích khi mọi điểm chờ liên quan có đường thoát; sau đó owner mới chờ completion và giải phóng tài nguyên.

Vì thế, dừng server và vòng đời worker của ứng dụng là hai nhánh cần điều phối. Nếu worker độc lập với request đang drain, một trình tự phù hợp là: nhận yêu cầu dừng; hủy worker thuộc ứng dụng; gọi `Server.Shutdown` với ngân sách hữu hạn; nếu dừng êm hết hạn thì áp dụng chính sách đóng cưỡng bức; chờ worker; chỉ sau đó mới giải phóng client, pool hoặc dependency mà worker dùng. Nếu handler còn gửi job tới worker, hãy dừng nhận job mới và chọn drain hay bỏ queue theo protocol của ứng dụng trước khi hủy worker.

Context của tín hiệu hệ điều hành đã bị hủy khi ta nhận tín hiệu. Không truyền chính context đã hủy ấy vào `Shutdown`, nếu không ngân sách dừng êm sẽ hết ngay. Hãy tạo context mới có deadline rõ cho giai đoạn thu dọn.

## Theo dấu worker đang chờ HTTP upstream

Giả sử ứng dụng có một worker riêng nhận URL từ channel job. Worker gọi một dịch vụ cấu hình. Tại thời điểm nhận tín hiệu dừng, đầu vào cụ thể là:

- Worker đang xử lý https://config.example/current.
- Upstream chưa trả header.
- Worker dùng context cấp ứng dụng; request gửi đi được tạo từ context đó.
- HTTP server vẫn có thể đang xử lý request khác.
- Chính sách ví dụ: ngừng xử lý worker khi hủy; sau khi đóng admission và producer đã dừng, owner bỏ queue chưa xử lý. Nếu hệ thống phải xử lý hết queue, cần một quy trình drain riêng.

Đoạn trích cần context, io, log và net/http. Một wrapper khi khởi chạy worker có thể đóng channel `workerDone` sau khi `runWorker` trả về; coordinator giữ hàm cancel và channel hoàn tất. Owner phải nhận từ channel ấy trước khi giải phóng dependency. Việc đóng channel và receive báo channel đã đóng cũng tạo cạnh đồng bộ hóa cho dữ liệu worker ghi trước khi thoát. Queue producer không nằm trong đoạn này vì chính sách nhận job mới phụ thuộc ứng dụng.

```go
func fetch(ctx context.Context, client *http.Client, target string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return err
	}

	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	_, err = io.Copy(io.Discard, resp.Body)
	return err
}

func runWorker(ctx context.Context, jobs <-chan string, client *http.Client) {
	for {
		select {
		case <-ctx.Done():
			return
		case target, ok := <-jobs:
			if !ok {
				return
			}
			if err := fetch(ctx, client, target); err != nil {
				if ctx.Err() != nil {
					return
				}
				log.Printf("fetch %s: %v", target, err)
			}
		}
	}
}
```

Trình tự thời gian khi nhận tín hiệu dừng:

| Bước | Hành động | Bằng chứng tiến triển |
| --- | --- | --- |
| 1 | Gọi `cancelWorker()`. | `workerCtx.Done()` đóng; đây là yêu cầu dừng, chưa phải bằng chứng worker đã thoát. |
| 2 | Context của request đi ra bị hủy. | Contract của `http.Client` cho phép dừng việc lấy connection, gửi request hoặc đọc response; `client.Do` có thể trả lỗi. |
| 3 | Worker đóng response body nếu đã nhận response rồi trả về. | Wrapper đóng `workerDone`; lúc này coordinator có tín hiệu completion của worker. |
| 4 | Gọi `srv.Shutdown(shutdownCtx)`. | Listener ngừng nhận kết nối; server chờ request đang hoạt động trong ngân sách. |
| 5 | Chờ `workerDone`, rồi giải phóng dependency. | Không đóng dependency khi worker còn có thể dùng nó. |

Có thể chạy bước cancel worker và server shutdown gần nhau trong một bộ điều phối. Mã ví dụ ở đây nhấn mạnh quan hệ: cancellation phải tới được lời gọi mạng; completion signal phải tới được owner. `Shutdown` đóng kết nối HTTP phía server, không phải kết nối outbound mà worker đang dùng.

Trong lịch này, nếu request HTTP tôn trọng context, `client.Do` trả lỗi sau khi bị hủy, worker trả về và wrapper đóng `workerDone`; coordinator chỉ giải phóng dependency sau khi nhận tín hiệu đó. Nếu `workerDone` chưa đóng khi ngân sách hết hạn, kết quả là shutdown chưa hoàn tất: báo lỗi, giữ dependency còn được worker dùng và kích hoạt chính sách xử lý resource của ứng dụng. Force-close HTTP server không thay cho bước này.

Các API blocking khác cần hợp đồng riêng. Với `net.Conn`, deadline áp dụng cho I/O đang chờ và I/O tương lai; Close đánh thức `Read` hoặc `Write` bị chặn. Nếu worker dùng API tùy biến không nhận context, owner phải có cách đặt deadline hoặc đóng resource mà worker đang chờ.

## Khi điều kiện đổi, deadline handler chưa đủ

Câu hỏi vận dụng là: **deadline chỉ ở handler có đủ để shutdown kết thúc không?**

Không, nếu worker sống ngoài vòng đời của handler. Deadline handler giới hạn operation dùng request context. Nó không tự hủy context độc lập của worker, cũng không chờ worker thoát. Ngay cả khi handler kết thúc, worker có thể vẫn bị kẹt trong I/O.

Trong ví dụ, request outbound dùng `workerCtx`, nên cancelWorker truyền tín hiệu đến `http.Client`; owner chờ `workerDone` để biết worker đã thoát. Nếu đổi request thành `http.NewRequestWithContext(context.Background(), ...)`, nó không còn nhận cancellation của worker. Server có thể hoàn tất `Shutdown`, còn worker vẫn chờ upstream. Nếu call đó dùng `net.Conn` do ứng dụng tự quản, cần một deadline hữu hạn hoặc đóng connection; đóng HTTP server không đóng connection outbound.

Nếu handler gửi việc vào queue và còn phụ thuộc worker để trả response, cancellation thứ tự nào cũng cần xét cùng protocol queue. Phải quyết định dừng nhận job mới ra sao, job đang nằm trong queue được xử lý hay bỏ, và handler nào cần nhận lỗi “đang đóng”. Một `select` giữa `jobs <- job` và `ctx.Done()` không ưu tiên context nếu cả hai nhánh cùng sẵn sàng; nếu cần cấm tuyệt đối việc nhận job sau thời điểm shutdown, phải đồng bộ admission gate thay vì trông đợi thứ tự may rủi của `select`.

## Chọn cách khôi phục theo invariant

Các ca thực tế trong Ch.22 của *Clean Code, Second Edition* không dẫn tới một lời giải concurrency duy nhất:

| Tình huống | Lựa chọn trong ca sách | Điều kiện và giới hạn |
| --- | --- | --- |
| Người chơi đăng nhập đồng thời nhưng gán vai trò qua DynamoDB eventual consistency đôi khi tạo role trùng hoặc game quá sáu người. | Tách đăng nhập khỏi bước ghép game: cho người chơi vào waiting room, rồi admin tạo game và phát một yêu cầu gán nhóm. | Workflow mới làm phần compound không an toàn chạy tuần tự và đơn giản hóa UX. Nó giảm race trong đường đi đó; nếu nhiều process vẫn cùng ghi, storage vẫn cần consistency/isolation thích hợp. |
| Ít hơn năm người thường sửa các phần khác nhau của một design có nhiều element. | Dùng cờ trên element đang chọn: lần lock thứ hai thất bại; bỏ chọn thì nhả lock. | Đây là reservation ở application layer để tránh transaction dài. Sách xem nó an toàn với transaction isolation phù hợp; cờ đơn lẻ không tự là distributed lock hay lease bền vững. |
| Nhóm tối đa bốn người cùng tạo một deck; card trùng có thể được phát hiện, bị instructor từ chối và nhóm gửi lại. | Cố ý chấp nhận khả năng duplicate thay vì ngăn nó. | Đây là anti-case vì sửa rẻ và việc xử lý trùng tạo giá trị cho bài học cộng tác. Chỉ phù hợp khi domain có phát hiện và phục hồi rõ; không dùng làm quy tắc cho dữ liệu không thể mất hoặc charge tiền. |
| React Native và Skia cùng render nhưng không đồng bộ; tải design bất đồng bộ có thể khiến Skia xóa cùng resource hai lần khi view render lại. | Chỉ render Skia sau khi tải xong; trong lúc đổi design, tắt Skia trước, nạp state mới, rồi bật render lại. | Lỗi nằm ở thứ tự lifecycle giữa hai rendering engine, không phải lỗi riêng của Skia. Không render khi chưa cần và dọn engine phụ trước khi thay resource giúp tránh dùng/xóa resource sai thời điểm. |
| Design có thể được nạp trước khi code tải icon bắt đầu; các view con khi đó thiếu icon. | Đặt phần tải icon ở provider cha và chỉ cho consumer chạy dưới provider đã khởi tạo. | Quan hệ parent–child đảm bảo thứ tự khởi tạo trong boundary ấy; gom resource và nơi dùng chúng lại còn giảm logic trùng. |

Các ca này cho thấy hệ thống có thể serialize một thao tác, khóa một phần dữ liệu, chấp nhận xung đột có thể sửa, chặn một engine thứ hai hoặc làm rõ thứ tự khởi tạo. Chọn theo invariant và chi phí phục hồi. Đừng port synchronized, Java thread hay giả định framework trong sách thành contract của Go.

## Kiểm tra giúp tìm lỗi, không chứng minh mọi lịch đều đúng

Hãy làm phần logic đồng bộ chạy đúng trước, rồi mới thêm goroutine. Tách phần điều phối khỏi phần tính toán giúp test nghiệp vụ không phải phụ thuộc lịch chạy. Ở ranh giới cần thiết, cho phép thay dependency thật bằng fake hoặc test double có thể chạy nhanh, chậm hoặc biến thiên; chạy cùng logic ở cấu hình một worker và nhiều worker, lặp nhiều lần, rồi đổi tải và cấu hình scheduler.

Trong Go, goroutine không đồng nghĩa với một OS thread. Vì vậy, lời khuyên “chạy nhiều thread hơn số processor” nên được chuyển thành: thử nhiều mức worker/goroutine và, khi phù hợp, vài mức `GOMAXPROCS` cùng các hệ điều hành/kiến trúc triển khai. Ví dụ OS X/Windows XP và footnote về JVM trong sách là tư liệu Java lịch sử, không phải mô tả runtime Go hiện nay; bài học có thể chuyển là kiểm tra ở mọi môi trường triển khai thật. Việc đổi số worker để đo throughput cũng là bài toán cấu hình và benchmark; đừng tự tăng/giảm concurrency khi chưa có mục tiêu, metric và giới hạn tài nguyên rõ.

Một test concurrency có thể cho lỗi xuất hiện thường xuyên hơn khi đổi tải, cấu hình, nền tảng hoặc thứ tự chạy. Ta cũng có thể đặt channel barrier ở các điểm cụ thể để tạo lịch cần kiểm tra, rồi ép một nhánh lỗi như worker dừng trong khi producer đang gửi.

Những cách đó mở rộng số lịch được quan sát; chúng không liệt kê hết mọi interleaving. Race detector tìm data race trên các đường chạy đã thực thi, nhưng không chứng minh không có deadlock, starvation hay goroutine leak. `time.Sleep` và `runtime.Gosched` chỉ làm đổi lịch theo heuristic; chúng không chứng minh một goroutine đã dừng. Đừng giữ các delay không giải thích được trong code production.

Khi một interleaving khó tái hiện, có thể đặt test hook nhỏ ở ranh giới giữa các bước quan trọng: bản production làm no-op, còn test thay bằng hook có thể chờ barrier hoặc thỉnh thoảng yield để đổi lịch. Nếu có nhiều điểm cần thử, một test-only jiggle hook có thể chọn ngẫu nhiên giữa block ngắn, yield hoặc đi tiếp; đây là một cách mở rộng lịch đã thử, không phải bộ kiểm chứng mọi thứ tự. Chạy nhiều lần và thay cấu hình làm tăng cơ hội bắt lỗi; nếu test fail một lần, hãy giữ lại trace và điều tra thay vì bỏ qua vì lần sau pass.

Chương sách phân biệt việc chèn điểm gây nhiễu thủ công với một jiggle hook tự động. Cách thủ công—đặt `sleep`, `yield` hoặc thay đổi ưu tiên luồng ở những điểm đã đoán—có thể ép một lịch cụ thể, nhưng khó biết phải chèn ở đâu và dễ bỏ sót điểm chuyển giao khác. Bật chúng trong chương trình thật còn làm chậm đường chạy; rải quá nhiều điểm sẽ tạo “shotgun debugging”, khiến trace nhiễu và khó quy nguyên nhân. Ví dụ này dùng API Java của sách: Go không có hợp đồng ưu tiên goroutine tương ứng, nên hãy dùng barrier, hook kiểm thử và cấu hình worker phù hợp. Hook tự động có thể thử nhiều điểm với hành vi ngẫu nhiên; nó giảm công chèn tay, nhưng mỗi lần chạy vẫn chỉ khảo sát một số lịch hữu hạn.

Khi điều tra, ghi lại goroutine nào đang chạy, đang giữ resource nào, đang đợi nút nào, và owner nào có thể làm điều kiện chờ thay đổi. Một dump goroutine hoặc trace có giá trị vì nó bổ sung dữ kiện vào wait-for graph, không phải vì từ “blocked” tự nói lên nguyên nhân.

## Rút ra sau khi viết concurrency

Chương khép lại bằng một nhóm nguyên tắc có thể dùng trước khi đưa concurrency vào một tính năng:

- Tách module cần hiểu lịch chạy khỏi logic nghiệp vụ có thể kiểm tra độc lập; giữ phần concurrency nhỏ và tập trung.
- Tìm cả dữ liệu dùng chung lẫn pool tài nguyên dùng chung. Xử lý cẩn thận các ranh giới như startup, shutdown và lần cuối của một vòng lặp.
- Chỉ khóa vùng cần bảo vệ, giữ phạm vi chia sẻ hẹp và tránh gọi một vùng đã khóa từ vùng khóa khác. Khi thiết kế cho phép, để owner cung cấp thao tác tổng hợp thay vì bắt caller tự phối hợp state.
- Biết contract của thư viện và thuật toán đang dùng. Testability thường cần dependency có thể thay thế để chạy nhiều worker, tải và môi trường lặp lại.
- Thêm instrumentation sớm và chạy thường xuyên trước khi production; đó là cách tăng cơ hội thấy lỗi hiếm, không phải bằng chứng rằng mọi lịch đều đúng.

## Tự kiểm tra

Một worker vẫn đang đọc response body từ upstream. `Server.Shutdown` đã trả nil. Ta có thể đóng HTTP client hoặc dependency dùng chung ngay không?

**Chưa.** Kết quả `Shutdown` chỉ xác nhận phần kết nối HTTP mà server quản lý đã trở về trạng thái idle và server shutdown hoàn tất. Nó không chứng minh worker outbound đã dừng. Hãy hủy context worker, chờ completion signal của worker, rồi mới giải phóng dependency. Với WebSocket đã hijack, cần một owner và tín hiệu đóng riêng.

## Nguồn đọc và phạm vi

- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, #62, PDF pp.217–218: goroutine cần điểm thoát; owner phải biết cách dừng và thu dọn.
- Robert C. Martin, *Clean Code, Second Edition*, Ch.22, PDF pp.472–488: chi phí concurrency, startup/shutdown, kiểm thử đa cấu hình, instrument lịch chạy, năm ca thực tế, tổng kết về sharing data và các nguyên tắc cuối chương.
- [Go Code Review Comments: Goroutine Lifetimes](https://go.dev/wiki/CodeReviewComments#Goroutine_Lifetimes) — goroutine bị leak khi chờ send/receive mà không có đường thoát.
- [context package Go 1.27.4](https://pkg.go.dev/context@go1.27.4) — cancellation là tín hiệu mà operation phải hợp tác quan sát.
- [Go memory model](https://go.dev/ref/mem) — cạnh đồng bộ hóa giữa channel close và receive, cũng như các giới hạn của dữ liệu chia sẻ không được đồng bộ.
- [Go specification: Select statements](https://go.dev/ref/spec#Select_statements) — khi nhiều case communication cùng sẵn sàng, select không ưu tiên nhánh cancellation.
- [net/http Server.Shutdown Go 1.27.4](https://pkg.go.dev/net/http@go1.27.4#Server.Shutdown), [Server.Close](https://pkg.go.dev/net/http@go1.27.4#Server.Close) và [Request.Context](https://pkg.go.dev/net/http@go1.27.4#Request.Context) — phạm vi graceful shutdown, force close và vòng đời request context.
- [net.Conn Go 1.27.4](https://pkg.go.dev/net@go1.27.4#Conn) — deadline và đóng connection để đánh thức network I/O.
- [sync.WaitGroup Go 1.27.4](https://pkg.go.dev/sync@go1.27.4#WaitGroup) — cơ chế chờ task đã đăng ký kết thúc; xem thêm [WaitGroup và vòng đời tác vụ](/vi/notes/go/waitgroups-conditions-and-lifecycles/).
- [Go Style Guide: Synchronous Functions](https://google.github.io/styleguide/go/decisions.html#synchronous-functions) — ưu tiên để hàm hoàn tất công việc của nó trước khi trả về, khi boundary đó phù hợp.
- [Go data race detector](https://go.dev/doc/articles/race_detector) — phạm vi phát hiện race lúc chạy.

Mô hình chuyển từ ví dụ Java và renderer trong sách sang goroutine, context, worker và net/http của Go. Các ca domain được giữ như những lựa chọn thiết kế; contract ngôn ngữ và API được lấy từ tài liệu chính thức Go. Mã được phân tích theo các hợp đồng này, không được chạy trong lượt viết.
